/* tree.js — شجرة المحتوى: الشعبة ← المادة ← الباب/الوحدة ← الدرس ← الأسئلة
   المصدر: /bank/index.json (شجرة + أعداد) وملفات الدروس /bank/<key>/c<i>-l<j>.json
   التحميل كسول: ملف الدرس بيتحمّل أول ما تفتحه بس. */
(function () {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const BRANCHES = [["sci-bio", "علمي علوم"], ["sci-math", "علمي رياضة"], ["arts", "أدبي"]];
  const B2K = Object.fromEntries(BRANCHES.map(([k, n]) => [n, k]));
  const PAGE = 20;
  const AR_RE = /[\u0600-\u06FF]/;
  // عنوان أو نص إنجليزي جوه صفحة عربية بيتلخبط في الـbidi — نثبته LTR
  const dirOf = t => (AR_RE.test(String(t || "")) ? "" : ' dir="ltr"');

  const st = {
    manifest: null, err: "", subj: "", ci: -1, li: -1, page: 1, q: "",
    cache: {}, loading: "", search: "", searching: false, hits: null, lang: "",
    ov: null, _ov: null, _extraDone: false
  };
  const norm = t => String(t ?? "").replace(/\s+/g, " ").trim();

  function branchName() { try { return JSON.parse(localStorage.getItem("nbrs_branch") || '""') || ""; } catch { return ""; } }
  function branchId() { return B2K[branchName()] || ""; }

  function setBranch(name) {
    try { localStorage.setItem("nbrs_branch", JSON.stringify(name)); } catch {}
    st.subj = ""; st.ci = -1; st.li = -1; st.page = 1; st.q = ""; st.hits = null; st.lang = "";
    renderSubjects(); renderBank(); renderExamBranch();
    if (window.renderPresetExams) { try { window.renderPresetExams(); } catch {} }
    if (window.renderSettings) { try { window.renderSettings(); } catch {} }
  }

  /* ---------------- data ---------------- */
  function load() {
    if (st.manifest) return Promise.resolve(st.manifest);
    if (st._p) return st._p;
    st._p = fetch("/bank/index.json").then(r => r.json()).then(m => {
      st.manifest = m;
      buildExtraLessons();
      paintHomeLines(m);
      renderSubjects(); renderBank(); renderExamBranch();
      if (window.renderPresetExams) { try { window.renderPresetExams(); } catch {} }
      // تعديلات اللوحة بتيجي بعد الشجرة، فبنعيد الرسم أول ما توصل (من غير ما نعطّل التحميل)
      loadOverrides().then(ov => {
        if (!ov || !Object.keys(ov).length) return;
        st.cache = {};
        buildExtraLessons();
        renderSubjects(); renderBank(); renderExamBranch();
        if (window.renderPresetExams) { try { window.renderPresetExams(); } catch {} }
      });
      return m;
    }).catch(() => { st.err = "تعذر تحميل فهرس الأسئلة. جرّب تحديث الصفحة."; renderBank(); return null; });
    return st._p;
  }

  const subs = () => (st.manifest ? st.manifest.subjects : []);
  const subject = key => subs().find(s => s.key === key) || null;

  function subjectKeysFor(branch) {
    if (!branch) return null;
    const id = B2K[branch] || branch;
    return subs().filter(s => s.branches.includes(id)).map(s => s.key);
  }

  /* ---------------- تعديلات لوحة الإدارة (override layer) ----------------
     /api/overrides بترجّع {id: {q,choices,topic,type,a,e} | {del:1} | {add:1,sub,lesson,chapter,...}}
     بنطبّقها فوق ملف الدرس وقت التحميل، فالتعديل بيظهر فوراً من غير إعادة بناء البنك. */
  /* ---------------- أرقام الرئيسية الحقيقية (بدل أرقام ثابتة قديمة) ---------------- */
  const fmtNum = n => Number(n || 0).toLocaleString("ar-EG");

  function paintHomeLines(m) {
    const subs = (m && m.subjects) || [];
    let total = 0, essay = 0, ready = 0;
    subs.forEach(s => {
      const mm = (s.counts && s.counts.m) || 0, ee = (s.counts && s.counts.e) || 0;
      total += mm + ee; essay += ee; if (mm + ee > 0) ready++;
    });
    const bankEl = document.getElementById("bankHomeLine");
    if (bankEl) bankEl.textContent = total
      ? `${fmtNum(total)} سؤال في ${fmtNum(ready)} مادة — ${fmtNum(total - essay)} اختيار و${fmtNum(essay)} مقالي، مقسومين شعبة ← مادة ← باب ← درس، والتحميل على قد ما تفتح بس.`
      : "الأسئلة بتتحمّل من الملفات — أول ما تفتح مادة هتلاقي أبوابها ودروسها.";
    const readyEl = document.getElementById("readyHomeLine");
    if (readyEl) {
      const top = subs.filter(s => ((s.counts && s.counts.m) || 0) + ((s.counts && s.counts.e) || 0) > 0)
        .sort((a, b) => ((b.counts.m + b.counts.e) - (a.counts.m + a.counts.e))).slice(0, 3);
      readyEl.innerHTML = top.length
        ? `أكبر المواد جاهزية دلوقتي: ${top.map(s => `<b>${esc(s.name)}</b> (${fmtNum(s.counts.m + s.counts.e)})`).join("، ")}. وأي مادة لسه مفيهاش أسئلة بنقول عليها بصراحة «لسه مفيش أسئلة».`
        : "لسه مفيش أسئلة محمّلة.";
    }
  }

  function loadOverrides() {
    if (st._ov) return st._ov;
    st._ov = fetch("/api/overrides").then(r => r.json())
      .then(d => (d && d.items && typeof d.items === "object") ? d.items : {})
      .catch(() => ({}))
      .then(items => { st.ov = items; return items; });
    return st._ov;
  }

  // التعديلات مالهاش لازمة تعطّل الدرس: لو اتأخرت أكتر من ٢.٥ ثانية بنرسم باللي عندنا.
  function overridesReady() {
    if (st.ov) return Promise.resolve(st.ov);
    return Promise.race([
      loadOverrides(),
      new Promise(r => setTimeout(() => r(st.ov || {}), 2500))
    ]);
  }

  function applyLesson(subKey, d) {
    const ov = st.ov || {};
    if (!Object.keys(ov).length) return d;
    const m = [], e = [], seen = new Set();
    (d.m || []).forEach(x => {
      seen.add(x.id);
      const o = ov[x.id];
      if (!o) { m.push(x); return; }
      if (o.del || o.add) return;
      m.push({ ...x, t: typeof o.q === "string" ? o.q : x.t, c: Array.isArray(o.choices) && o.choices.length ? o.choices : x.c });
    });
    (d.e || []).forEach(x => {
      seen.add(x.id);
      const o = ov[x.id];
      if (!o) { e.push(x); return; }
      if (o.del || o.add) return;
      e.push({ ...x, t: typeof o.q === "string" ? o.q : x.t, a: typeof o.e === "string" ? o.e : x.a });
    });
    Object.entries(ov).forEach(([id, o]) => {
      if (!o || !o.add || (o.sub || "") !== subKey) return;
      if (norm(o.lesson || "أسئلة مضافة") !== norm(d.lesson)) return;
      const n = Number(id);
      if (seen.has(n)) return;
      m.push({ id: n, t: o.q || "", c: Array.isArray(o.choices) ? o.choices : [] });
    });
    m.sort((a, b) => a.id - b.id);
    e.sort((a, b) => a.id - b.id);
    return { ...d, m, e };
  }

  function extraLesson(subKey, title) {
    const ov = st.ov || {};
    const m = Object.entries(ov)
      .filter(([, o]) => o && o.add && (o.sub || "") === subKey && norm(o.lesson || "أسئلة مضافة") === norm(title))
      .map(([id, o]) => ({ id: Number(id), t: o.q || "", c: Array.isArray(o.choices) ? o.choices : [] }))
      .sort((a, b) => a.id - b.id);
    return { lesson: title, m, e: [], added: 1 };
  }

  // أسئلة اتضافت من اللوحة في درس مش موجود في الشجرة: بنعمل درس (وباب لو لازم) عشان تظهر.
  function buildExtraLessons() {
    if (!st.manifest) return;
    if (!st._manifest0) st._manifest0 = JSON.stringify(st.manifest);
    const ov = st.ov;
    if (!ov || !Object.keys(ov).length) return;
    // بنبدأ من نسخة نضيفة من الفهرس كل مرة عشان الأعداد ما تتكررش
    st.manifest = JSON.parse(st._manifest0);
    subs().forEach(sub => {
      const known = new Set();
      sub.chapters.forEach(c => c.lessons.forEach(l => known.add(norm(l.title))));
      Object.entries(ov).forEach(([id, o]) => {
        if (!o || !o.add || (o.sub || "") !== sub.key) return;
        const title = norm(o.lesson || "أسئلة مضافة");
        if (known.has(title)) return;
        const chName = norm(o.chapter || "");
        let ch = chName ? sub.chapters.find(c => norm(c.title) === chName) : null;
        if (!ch) {
          ch = sub.chapters.find(c => norm(c.title) === "أسئلة مضافة" && (c.lang || "ar") === "ar");
          if (!ch) {
            ch = { title: "أسئلة مضافة", lang: "ar", counts: { m: 0, e: 0 }, lessons: [] };
            sub.chapters.push(ch);
          }
        }
        let les = ch.lessons.find(l => norm(l.title) === title);
        if (!les) {
          les = { title, f: "__extra__" + sub.key + "::" + title, m: 0, e: 0, extra: 1, src: "added" };
          ch.lessons.push(les);
        }
        les.m += 1;
        ch.counts = ch.counts || { m: 0, e: 0 };
        ch.counts.m += 1;
        sub.counts.m += 1;
      });
    });
  }

  function registerItems(d, subKey) {
    if (!window.NebrasBank || !window.NebrasBank.add) return;
    const sub = subject(subKey);
    window.NebrasBank.add(d.m.map(q => ({ id: q.id, type: "اختيار", topic: d.lesson, page: 0, q: q.t, choices: q.c, subject: sub ? sub.name : "", chapter: "", lesson: d.lesson })));
  }

  function loadLesson(subKey, file) {
    const ck = subKey + "/" + file;
    if (st.cache[ck]) return Promise.resolve(st.cache[ck]);
    const title = String(file).startsWith("__extra__") ? String(file).split("::")[1] : "";
    const p = title
      ? overridesReady().then(() => extraLesson(subKey, title))
      : fetch("/bank/" + ck).then(r => r.json())
          .then(d0 => overridesReady().then(() => applyLesson(subKey, d0)));
    return p.then(d => {
      st.cache[ck] = d;
      // خلّي محرك الامتحانات يشوف الأسئلة اللي اتحمّلت (تحقق المعرّفات والتصحيح)
      registerItems(d, subKey);
      return d;
    });
  }

  function loadChapter(subKey, ci) {
    const sub = subject(subKey); if (!sub) return Promise.resolve([]);
    const ch = sub.chapters[ci]; if (!ch) return Promise.resolve([]);
    return Promise.all(ch.lessons.map(l => loadLesson(subKey, l.f).catch(() => ({ m: [], e: [], lesson: l.title }))));
  }

  /* ---------------- branch chips ---------------- */
  function chips(active, attrs) {
    return BRANCHES.map(([id, name]) =>
      `<button class="btn ${active === id ? "" : "ghost"} chip-branch" ${attrs} data-branch-id="${id}" data-branch-name="${esc(name)}">${esc(name)}</button>`
    ).join("");
  }

  function bindChips(root) {
    if (!root) return;
    root.querySelectorAll("[data-branch-id]").forEach(b => b.addEventListener("click", () => setBranch(b.dataset.branchName)));
  }

  /* ---------------- breadcrumb ---------------- */
  function crumbs() {
    const sub = subject(st.subj);
    const parts = [`<span class="crumb-static">${esc(branchName() || "اختار الشعبة")}</span>`];
    if (sub) parts.push(`<button class="crumb" data-crumb="subj">${esc(sub.name)}</button>`);
    if (sub && st.ci >= 0 && sub.chapters[st.ci]) {
      parts.push(`<button class="crumb" data-crumb="ch">${esc(sub.chapters[st.ci].title)}</button>`);
    }
    if (sub && st.ci >= 0 && st.li >= 0 && sub.chapters[st.ci].lessons[st.li]) {
      parts.push(`<span class="crumb-static">${esc(sub.chapters[st.ci].lessons[st.li].title)}</span>`);
    }
    return `<nav class="crumbs" aria-label="مسار التصفح">${parts.join('<span class="crumb-sep">›</span>')}</nav>`;
  }

  function bindCrumbs(root) {
    if (!root) return;
    root.querySelectorAll("[data-crumb]").forEach(b => b.addEventListener("click", () => {
      const w = b.dataset.crumb;
      if (w === "subj") { st.ci = -1; st.li = -1; st.hits = null; }
      if (w === "ch") { st.li = -1; }
      st.page = 1; renderBank();
    }));
  }

  /* ---------------- subjects tab ---------------- */
  function renderSubjects() {
    const grid = $("#subjectsGrid"); if (!grid) return;
    const bname = branchName();
    const nowEl = $("#branchNow");
    if (nowEl) nowEl.innerHTML = bname
      ? `شعبتك الحالية: <b>${esc(bname)}</b> — كل مادة بتفتح على أبوابها ودروسها وأسئلتها.`
      : "لسه مخترتش شعبة — اختار واحدة فوق، وهتظهر موادها بس.";
    const btns = $("#branchBtns");
    if (btns) { btns.innerHTML = chips(B2K[bname] || "", ""); bindChips(btns); }
    if (!bname) { grid.innerHTML = ""; return; }
    if (!st.manifest) { grid.innerHTML = `<div class="card"><p class="muted">${st.err || "بنحمّل شجرة المواد..."}</p></div>`; return; }

    const keys = subjectKeysFor(bname);
    // المواد اللي لسه مفيش فيها ولا سؤال مبتظهرش في شبكة المواد خالص:
    // مادة فاضية جنب مواد شغالة بتوحي إن فيه حاجة ناقصة، وهي مش ناقصة — لسه متضافتش.
    const list = subs().filter(s => keys.includes(s.key) && (s.counts.m + s.counts.e) > 0);
    grid.innerHTML = list.length ? list.map((s, idx) => {
      const total = s.counts.m + s.counts.e;
      // مادة عددها قليل (تحت ٢٠٠ سؤال) بتاخد شارة «بداية» بدل ما تبان كأنها كاملة
      const early = total > 0 && total < 200 ? ' <span class="pill amber">بداية</span>' : "";
      const chaps = s.chapters.slice(0, 3).map(c => `<li>${esc(c.title)} <span class="muted">(${c.counts.m + c.counts.e})</span></li>`).join("");
      const more = s.chapters.length > 3 ? `<li class="muted">+ ${s.chapters.length - 3} باب كمان</li>` : "";
      return `<div class="card tree-subj">
        <h3>${esc(s.name)}</h3>
        <p>${total ? `<span class="pill">${s.counts.m} اختيار</span>${s.counts.e ? ` <span class="pill amber">${s.counts.e} مقالي</span>` : ""} <span class="pill grey">${s.chapters.length} باب</span>` : `<span class="pill grey">لسه مفيش أسئلة</span>`}${early}</p>
        ${total ? `<ul class="subj-chaps">${chaps}${more}</ul>
        <button class="btn small" data-open-subj="${s.key}">افتح الشجرة</button>` : `<p class="muted">المادة موجودة في مكانها، وأول ما نضيف أسئلتها هتظهر هنا.</p>`}
        ${window.NibrasSubjectSearch ? `<div class="subj-search">
          <label class="subj-search-label" for="subjQ-${idx}">دوّر في ملفات ${esc(s.name)}</label>
          <input class="subj-q" id="subjQ-${idx}" data-subject="${esc(s.name)}" data-idx="${idx}" type="search" placeholder="كلمة أو جزء من اسم ملف...">
          <div class="subj-results" id="subjRes-${idx}">${window.NibrasSubjectSearch.html(s.name, "", idx)}</div>
        </div>` : ""}
      </div>`;
    }).join("") : `<div class="card"><p class="muted">مفيش مواد جاهزة في الشعبة دي لسه — أول ما نضيف أسئلتها هتظهر هنا.</p></div>`;
    grid.querySelectorAll("[data-open-subj]").forEach(b => b.addEventListener("click", () => {
      st.subj = b.dataset.openSubj; st.ci = -1; st.li = -1; st.hits = null; st.page = 1; st.lang = "";
      if (window.goTab) window.goTab("bank"); else renderBank();
      renderBank();
    }));
  }

  /* ---------------- bank tab ---------------- */
  function renderBank() {
    const host = $("#bkTree"); if (!host) return;
    const crumbBox = $("#bkCrumbs");
    const chipBox = $("#bkBranches");
    if (chipBox) { chipBox.innerHTML = chips(branchId(), ""); bindChips(chipBox); }
    if (crumbBox) { crumbBox.innerHTML = crumbs(); bindCrumbs(crumbBox); }

    if (st.err) { host.innerHTML = `<div class="card"><p>${esc(st.err)}</p></div>`; return; }
    if (!st.manifest) { host.innerHTML = `<div class="card"><p class="muted">بنحمّل شجرة الأسئلة...</p></div>`; return; }
    if (!branchName()) { host.innerHTML = `<div class="card"><p class="muted">اختار شعبتك فوق الأول، وبعدها تختار المادة والباب والدرس.</p></div>`; return; }

    if (st.hits) { host.innerHTML = hitsView(); bindHits(host); return; }
    if (!st.subj) { host.innerHTML = subjectList(); bindSubjectList(host); return; }
    const sub = subject(st.subj);
    if (!sub) { st.subj = ""; host.innerHTML = subjectList(); bindSubjectList(host); return; }
    if (!st.lang) st.lang = (sub.langs || ["ar"]).includes("ar") ? "ar" : (sub.langs || ["ar"])[0];
    if (st.ci >= 0 && st.li >= 0) { host.innerHTML = lessonView(sub); bindLesson(host, sub); return; }
    if (st.ci >= 0) { host.innerHTML = chapterView(sub); bindChapter(host, sub); return; }
    host.innerHTML = subjectTree(sub); bindTree(host, sub);
  }

  function subjectList() {
    const keys = subjectKeysFor(branchName());
    const list = subs().filter(s => keys.includes(s.key));
    if (!list.length) return `<div class="card"><p class="muted">مفيش مواد للشعبة دي.</p></div>`;
    return list.map(s => {
      const total = s.counts.m + s.counts.e;
      return `<div class="card tree-row" ${total ? `data-open-subj="${s.key}"` : ""}>
        <div class="tr-main">
          <b>${esc(s.name)}</b>
          <div class="tr-sub">${total ? `${s.chapters.length} باب · ${s.counts.m} سؤال اختيار${s.counts.e ? ` · ${s.counts.e} مقالي` : ""}` : "لسه مفيش أسئلة"}</div>
        </div>
        ${total ? `<span class="tr-go">›</span>` : `<span class="pill grey">لسه مفيش أسئلة</span>`}
      </div>`;
    }).join("");
  }

  function bindSubjectList(host) {
    host.querySelectorAll("[data-open-subj]").forEach(el => el.addEventListener("click", () => {
      st.subj = el.dataset.openSubj; st.ci = -1; st.li = -1; st.page = 1; st.lang = ""; renderBank();
    }));
  }

  function langChips(sub) {
    const langs = sub.langs || ["ar"];
    if (langs.length < 2) return "";
    return `<div class="branch-chips">${langs.map(l =>
      `<button class="btn ${st.lang === l ? "" : "ghost"} chip-branch" data-lang="${l}">${l === "ar" ? "عربي" : "English"}</button>`).join("")}</div>`;
  }

  function subjectTree(sub) {
    const items = sub.chapters.map((c, i) => ({ c, i })).filter(x => x.c.lang === st.lang);
    if (!items.length) return `${langChips(sub)}<div class="card"><p class="muted">لسه مفيش أسئلة في ${esc(sub.name)}.</p></div>`;
    // الترتيب المطلوب: الدروس الأول ← الأبواب ← الامتحانات الشاملة على الأبواب
    const lessonsBlock = items.map(({ c, i: ci }) => {
      const rows = lessonRows(c.lessons, ci);
      if (!rows) return "";
      return `<div class="ch-group"><div class="ch-group-title"${dirOf(c.title)}>${esc(c.title)}</div><div class="lesson-rows">${rows}</div></div>`;
    }).join("");
    const chaptersBlock = items.map(({ c, i: ci }) => `<div class="card chapter-card">
      <div class="chapter-head">
        <h3${dirOf(c.title)}>${esc(c.title)}</h3>
        <div class="chapter-meta"><span class="pill">${c.counts.m} اختيار</span>${c.counts.e ? ` <span class="pill amber">${c.counts.e} مقالي</span>` : ""}</div>
      </div>
      <div class="chapter-actions">
        <button class="btn small ghost" data-exam-ch="${ci}">امتحان من الباب</button>
      </div>
    </div>`).join("");
    const mcTotal = items.reduce((a, x) => a + (x.c.counts.m || 0), 0);
    const compBlock = `<div class="card">
      <p class="muted">امتحان شامل على ${items.length} باب في ${esc(sub.name)} — أسئلة موزّعة على الأبواب (${mcTotal} سؤال اختيار متاح).</p>
      <button class="btn" data-exam-sub="1">ابدأ امتحان شامل على المادة</button>
    </div>`;
    return langChips(sub)
      + `<div class="sec-head">١. الدروس</div>` + lessonsBlock
      + `<div class="sec-head">٢. الأبواب — امتحان على كل باب</div>` + chaptersBlock
      + `<div class="sec-head">٣. امتحانات شاملة على الأبواب</div>` + compBlock;
  }

  function bindTree(host, sub) {
    host.querySelectorAll("[data-lang]").forEach(b => b.addEventListener("click", () => {
      st.lang = b.dataset.lang; st.ci = -1; st.li = -1; st.page = 1; renderBank();
    }));
    host.querySelectorAll("[data-lesson]").forEach(b => b.addEventListener("click", () => {
      const [ci, li] = b.dataset.lesson.split(":").map(Number);
      st.ci = ci; st.li = li; st.page = 1; st.q = ""; renderBank();
    }));
    host.querySelectorAll("[data-exam-ch]").forEach(b => b.addEventListener("click", () => examFromChapter(sub, Number(b.dataset.examCh))));
    host.querySelectorAll("[data-exam-sub]").forEach(b => b.addEventListener("click", () => examFromSubject(sub)));
  }

  function lessonRows(lessons, ci) {
    let out = "", labeled = false;
    lessons.forEach((l, li) => {
      const n = l.m + l.e;
      if (l.src === "amin" && !labeled) {
        labeled = true;
        out += `<p class="group-label">مراجعات وامتحانات الأمين</p>`;
      }
      out += `<button class="lesson-row" ${n ? `data-lesson="${ci}:${li}"` : "disabled"}>
        <span class="lr-title"${dirOf(l.title)}>${esc(l.title)}</span>
        <span class="lr-count">${n ? `${l.m}${l.e ? ` + ${l.e} مقالي` : ""}` : "لسه مفيش أسئلة"}</span>
      </button>`;
    });
    return out;
  }

  function chapterView(sub) {
    const c = sub.chapters[st.ci];
    return `<div class="card"><h3${dirOf(c.title)}>${esc(c.title)}</h3>
      <p class="muted">${c.counts.m} سؤال اختيار${c.counts.e ? ` · ${c.counts.e} سؤال مقالي` : ""} في ${c.lessons.length} درس.</p>
      <div class="lesson-rows">${lessonRows(c.lessons, st.ci)}</div>
      <button class="btn small ghost" data-exam-ch="${st.ci}">امتحان من الباب</button></div>`;
  }

  function bindChapter(host, sub) {
    host.querySelectorAll("[data-lesson]").forEach(b => b.addEventListener("click", () => {
      const [ci, li] = b.dataset.lesson.split(":").map(Number);
      st.ci = ci; st.li = li; st.page = 1; st.q = ""; renderBank();
    }));
    host.querySelectorAll("[data-exam-ch]").forEach(b => b.addEventListener("click", () => examFromChapter(sub, Number(b.dataset.examCh))));
  }

  /* ---------- تدريب الدرس: الطالب يختار، والسيرفر هو اللي يقول صح ولا غلط ---------- */
  var ANS_KEY = "nbrs_lessonans_v1";

  function arNum(v) { try { return Number(v).toLocaleString("ar-EG"); } catch (e) { return String(v); } }
  function letterOf(i) { return "أبجد"[i] || String(i + 1); }

  function allAns() {
    try {
      var raw = JSON.parse(localStorage.getItem(ANS_KEY) || "{}");
      return raw && typeof raw === "object" ? raw : {};
    } catch (e) { return {}; }
  }
  function lessonAns(key) { var a = allAns(); return a[key] || {}; }
  function saveLessonAns(key, map) {
    var all = allAns();
    all[key] = map;
    try { localStorage.setItem(ANS_KEY, JSON.stringify(all)); } catch (e) {}
  }
  function scoreText(map, total) {
    var done = 0, right = 0;
    Object.keys(map || {}).forEach(function (id) { done++; if (map[id] && map[id].ok) right++; });
    return "جاوبت " + arNum(done) + " من " + arNum(total) + " · " + arNum(right) + " صح";
  }

  /* سطر اختيار: دايرة راديو + الحرف + النص. قبل الإجابة مفيش أي دلالة على الصح. */
  function optRow(x, k, ch, state) {
    var cls = "q-opt";
    if (state) {
      if (k === state.a) cls += " right";
      else if (k === state.c) cls += " wrong";
    }
    var checked = state && state.c === k ? " checked" : "";
    var locked = state ? " disabled" : "";
    return '<label class="' + cls + '"><input type="radio" name="q' + x.id + '" value="' + k + '" data-q="' + x.id + '"' + checked + locked + '><b>' + letterOf(k) + '</b><span' + dirOf(ch) + '>' + esc(ch) + '</span></label>';
  }

  function feedbackHtml(x, state) {
    if (!state) return "";
    var right = "";
    if (typeof state.a === "number" && x.c && x.c[state.a] != null) {
      right = '<p class="fb-right">الإجابة الصح: <b>' + letterOf(state.a) + ')</b> ' + esc(x.c[state.a]) + '</p>';
    }
    var exp = state.e
      ? '<p class="fb-exp">' + esc(state.e) + '</p>'
      : '<p class="muted">مفيش شرح محفوظ للسؤال ده في البنك.</p>';
    return '<div class="q-feedback ' + (state.ok ? "ok" : "bad") + '"><p class="fb-title">' + (state.ok ? "إجابة صح ✓" : "إجابة غلط ✗") + '</p>' + right + exp + '</div>';
  }

  function lessonView(sub) {
    const c = sub.chapters[st.ci], l = c.lessons[st.li];
    const key = sub.key, file = l.f;
    const cacheKey = key + "/" + file;
    const cached = st.cache[cacheKey];
    if (!cached) {
      if (st.loading !== file) {
        st.loading = file;
        loadLesson(key, file).then(() => { st.loading = ""; renderBank(); }).catch(() => { st.loading = ""; toast("تعذر تحميل أسئلة الدرس — جرّب تاني."); });
      }
      return `<div class="card"><h3${dirOf(l.title)}>${esc(l.title)}</h3><p class="muted">بنحمّل ${l.m + l.e} سؤال...</p><div class="spinner"></div></div>`;
    }
    const q = st.q.trim();
    const list = q ? cached.m.filter(x => x.t.includes(q) || (x.c || []).some(ch => ch.includes(q))) : cached.m;
    const shown = list.slice(0, st.page * PAGE);
    const ans = lessonAns(cacheKey);
    return `<div class="card lesson-head">
        <h3${dirOf(l.title)}>${esc(l.title)}</h3>
        <p class="muted">${cached.m.length} سؤال اختيار${cached.e.length ? ` · ${cached.e.length} مقالي` : ""}</p>
        <div class="lesson-tools">
          <input type="search" id="bkQ" placeholder="دوّر جوه الدرس..." value="${esc(st.q)}">
        </div>
        <button class="btn lesson-exam" data-exam-lesson>امتحان من الدرس${cached.m.length ? ` — ${Math.min(20, cached.m.length)} سؤال` : ""}</button>
      </div>
      <div class="bk-scorebar"><b id="bkScore">${scoreText(ans, cached.m.length)}</b><span class="muted">اختار إجابتك وشوف التصحيح والشرح على طول</span></div>
      ${q ? `<p class="muted" id="bkCount">${list.length} سؤال مطابق</p>` : ""}
      <div id="bkQs">${shown.map((x, i) => {
        const state = ans[x.id] || null;
        return `<div class="card q-card" data-qid="${x.id}">
        <p class="q-meta"><b>س${i + 1}</b> <span class="pill grey">${esc(l.title)}</span></p>
        <p class="q-text"${dirOf(x.t)}>${esc(x.t)}</p>
        <div class="q-opts">${(x.c || []).map((ch, k) => optRow(x, k, ch, state)).join("")}</div>
        <div class="q-fb-host">${feedbackHtml(x, state)}</div>
      </div>`;}).join("") || `<div class="card"><p class="muted">مفيش سؤال مطابق للبحث.</p></div>`}</div>
      ${shown.length < list.length ? `<button class="btn ghost more-btn" data-more>عرض ${Math.min(PAGE, list.length - shown.length)} سؤال كمان (${list.length - shown.length} متبقي)</button>` : ""}
      ${cached.e.length ? `<div class="essay-block"><h3>أسئلة مقالية (${cached.e.length})</h3>
        ${cached.e.map(x => `<div class="card essay-card"><p class="q-text"${dirOf(x.t)}>${esc(x.t)}</p>
          ${x.a ? `<details><summary>الإجابة النموذجية</summary><p${dirOf(x.a)}>${esc(x.a)}</p></details>` : `<p class="muted">مفيش إجابة نموذجية محفوظة للسؤال ده.</p>`}</div>`).join("")}
        <p class="muted">المقالي مش بيتصحح إلكتروني — بنعرضه للمراجعة بس.</p></div>` : ""}`;
  }

  function bindLesson(host, sub) {
    const inp = host.querySelector("#bkQ");
    if (inp) {
      let t = null;
      inp.addEventListener("input", () => {
        clearTimeout(t);
        t = setTimeout(() => { st.q = inp.value; st.page = 1; renderBank(); const el = host.querySelector("#bkQ"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 220);
      });
    }
    const more = host.querySelector("[data-more]");
    if (more) more.addEventListener("click", () => { st.page++; renderBank(); });
    const ex = host.querySelector("[data-exam-lesson]");
    if (ex) ex.addEventListener("click", () => examFromLesson(sub));

    /* الاختيار: يتقفل على طول، والسيرفر بيرجّع صح/غلط + الإجابة + الشرح */
    const ch = sub.chapters[st.ci], les = ch.lessons[st.li];
    const cacheKey = sub.key + "/" + les.f;
    const cached = st.cache[cacheKey];
    const totalQ = cached ? cached.m.length : 0;
    const qs = host.querySelector("#bkQs");
    if (!qs || !cached) return;
    qs.addEventListener("change", (e) => {
      const radio = e.target && e.target.matches && e.target.matches('input[type="radio"][data-q]') ? e.target : null;
      if (!radio) return;
      const card = radio.closest(".q-card");
      if (!card || card.dataset.locked === "1") return;
      const id = Number(radio.dataset.q);
      const choice = Number(radio.value);
      const qx = (cached.m || []).filter(x => x.id === id)[0];
      if (!qx) return;
      card.dataset.locked = "1";
      card.querySelectorAll('input[type="radio"]').forEach(r => { r.disabled = true; });
      fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: id, choice: choice })
      }).then(r => r.json()).then(j => {
        if (!j || j.ok === false) throw new Error((j && j.error) || "تعذر التصحيح.");
        const state = { c: choice, ok: !!j.correct, a: j.answer, e: j.explanation || "" };
        const map = lessonAns(cacheKey);
        map[id] = state;
        saveLessonAns(cacheKey, map);
        card.querySelector(".q-opts").innerHTML = (qx.c || []).map((c2, k) => optRow(qx, k, c2, state)).join("");
        card.querySelector(".q-fb-host").innerHTML = feedbackHtml(qx, state);
        const sb = host.querySelector("#bkScore");
        if (sb) sb.textContent = scoreText(map, totalQ);
        if (state.ok) {
          if (window.NibrasXP) window.NibrasXP.award((window.NibrasXP.RULES && window.NibrasXP.RULES.lessonCorrect) || 3, "إجابة صح في درس");
        } else if (window.NibrasMistakes) {
          window.NibrasMistakes.add({ q: qx.t, choices: qx.c || [], correct: state.a, yourAnswer: choice, explanation: state.e, topic: les.title, source: "درس" });
        }
      }).catch(() => {
        delete card.dataset.locked;
        card.querySelectorAll('input[type="radio"]').forEach(r => { r.disabled = false; });
        toast("مش قادرين نصحح دلوقتي — جرّب تاني.");
      });
    });
  }

  /* ---------------- exams from the tree ---------------- */
  function startWith(ids, minutes, label, examId) {
    if (!ids.length) { toast("مفيش أسئلة صالحة للامتحان ده."); return; }
    if (window.beginExam) window.beginExam(ids, minutes, label, examId, "tree");
    else toast("محرك الامتحانات لسه بيحمّل — جرّب تاني.");
  }

  function examFromLesson(sub) {
    const l = sub.chapters[st.ci].lessons[st.li];
    loadLesson(sub.key, l.f).then(d => {
      const ids = d.m.map(x => x.id);
      const pick = ids.length <= 20 ? ids : ids.slice(0, 20);
      startWith(pick, Math.max(5, pick.length), sub.name + " — " + l.title, sub.key + "-" + l.f);
    }).catch(() => toast("تعذر تحميل أسئلة الدرس."));
  }

  function examFromChapter(sub, ci) {
    toast("بنجهّز امتحان الباب...");
    loadChapter(sub.key, ci).then(all => {
      const ids = all.flatMap(d => d.m.map(x => x.id));
      if (!ids.length) { toast("الباب ده مفيهوش أسئلة اختيار."); return; }
      // عيّنة موزّعة على الدروس
      const step = Math.max(1, Math.floor(ids.length / 20));
      const pick = ids.length <= 20 ? ids : ids.filter((_, i) => i % step === 0).slice(0, 20);
      startWith(pick, Math.max(10, pick.length), sub.name + " — " + sub.chapters[ci].title, sub.key + "-c" + ci);
    }).catch(() => toast("تعذر تحميل أسئلة الباب."));
  }

  /* امتحان شامل على أبواب المادة كلها */
  function examFromSubject(sub) {
    toast("بنجهّز امتحان شامل...");
    Promise.all(sub.chapters.map((c, ci) => loadChapter(sub.key, ci).catch(() => [])))
      .then(parts => {
        const ids = parts.flatMap(ds => ds.flatMap(d => (d.m || []).map(x => x.id)));
        if (!ids.length) { toast("المادة دي مفيهاش أسئلة اختيار."); return; }
        const step = Math.max(1, Math.floor(ids.length / 25));
        const pick = ids.length <= 25 ? ids : ids.filter((_, i) => i % step === 0).slice(0, 25);
        startWith(pick, Math.max(10, pick.length), sub.name + " — امتحان شامل", sub.key + "-all");
      }).catch(() => toast("تعذر تحميل أسئلة المادة."));
  }

  /* ---------------- search across a subject ---------------- */
  function searchSubject() {
    const sub = subject(st.subj); if (!sub) return;
    const q = st.search.trim();
    if (q.length < 3) { st.hits = null; renderBank(); return; }
    st.searching = true; renderBank();
    Promise.all(sub.chapters.map((c, ci) => loadChapter(sub.key, ci).then(ds => ds.map((d, li) => ({ ci, li, d })))))
      .then(rows => {
        const hits = [];
        rows.flat().forEach(({ ci, li, d }) => {
          const title = sub.chapters[ci].lessons[li].title;
          d.m.forEach(x => { if (x.t.includes(q) || (x.c || []).some(c => c.includes(q))) hits.push({ id: x.id, t: x.t, c: x.c, ci, li, title }); });
        });
        st.hits = { q, list: hits.slice(0, 100), total: hits.length };
        st.searching = false; renderBank();
      }).catch(() => { st.searching = false; toast("تعذر البحث — جرّب تاني."); renderBank(); });
  }

  function hitsView() {
    const h = st.hits;
    return `<div class="card"><p>${h.total} نتيجة عن «${esc(h.q)}»${h.total > h.list.length ? ` — بنعرض أول ${h.list.length}` : ""}.</p>
      <button class="btn small ghost" data-clear-search>رجوع للشجرة</button></div>` +
      h.list.map(x => `<div class="card q-card">
        <p class="q-meta"><b>س${x.id}</b> <span class="pill grey">${esc(x.title)}</span></p>
        <p class="q-text"${dirOf(x.t)}>${esc(x.t)}</p>
        <ol class="q-choices">${(x.c || []).map((c, k) => `<li><b>${"أبجد"[k] || (k + 1)}</b> <span${dirOf(c)}>${esc(c)}</span></li>`).join("")}</ol>
      </div>`).join("");
  }

  function bindHits(host) {
    const b = host.querySelector("[data-clear-search]");
    if (b) b.addEventListener("click", () => { st.hits = null; st.search = ""; const inp = $("#bkSearch"); if (inp) inp.value = ""; renderBank(); });
  }

  /* ---------------- exams tab branch row ---------------- */
  function renderExamBranch() {
    const box = $("#examBranchBtns"); if (!box) return;
    box.innerHTML = chips(branchId(), "");
    bindChips(box);
  }

  /* ---------------- boot ---------------- */
  function boot() {
    load();
    const inp = $("#bkSearch");
    if (inp) {
      let t = null;
      inp.addEventListener("input", () => {
        clearTimeout(t);
        t = setTimeout(() => {
          st.search = inp.value;
          if (!st.subj) { if (inp.value.trim().length >= 3) toast("اختار مادة الأول وبعدها نبحث جواها."); return; }
          searchSubject();
        }, 400);
      });
    }
    renderSubjects(); renderBank(); renderExamBranch();
  }

  window.NibrasTree = { renderSubjects, renderBank, renderExamBranch, setBranch, subjectKeysFor, load, boot, state: st };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
