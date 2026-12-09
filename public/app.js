// نبراس — منطق الموقع العام (الواجهة بس؛ التصحيح والذكاء الاصطناعي على السيرفر)
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
// ربط آمن: لو العنصر مش موجود في الصفحة ما نكسرش السكربت كله
const on = (sel, ev, fn, opts) => { const el = typeof sel === "string" ? $(sel) : sel; if (el) el.addEventListener(ev, fn, opts); return el; };
const LETTERS = ["أ", "ب", "ج", "د"];
const store = {
  get(k, d) { try { const v = localStorage.getItem("nbrs_" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("nbrs_" + k, JSON.stringify(v)); } catch {} }
};
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.style.display = "block"; setTimeout(() => t.style.display = "none", 2600); }
const AR_RE = /[\u0600-\u06FF]/;
const dirOf = t => (AR_RE.test(String(t || "")) ? "" : ' dir="ltr"');
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

let QUESTIONS = [];
// شجرة المحتوى (tree.js) بتضيف أسئلة الدرس هنا أول ما يتحمّل، عشان محرك الامتحانات
// يتحقق من المعرّفات وياخد نص السؤال من غير ما يحمّل البنك كله من الأول.
window.NebrasBank = {
  all: QUESTIONS,
  add(list) {
    if (!Array.isArray(list)) return 0;
    const have = new Set(QUESTIONS.map(q => q.id));
    let n = 0;
    for (const q of list) { if (q && Number.isInteger(q.id) && !have.has(q.id)) { QUESTIONS.push(q); have.add(q.id); n++; } }
    return n;
  },
  has(id) { return QUESTIONS.some(q => q.id === id); }
};
let PRESET_EXAMS = [];
let MODELS = null;
let qTimes = {};          // ثواني كل سؤال في الامتحان الحالي
let drill = null;         // تدريب السرعة

function goTab(name) {
  $$("nav.tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  $$("section.tab").forEach(s => s.classList.toggle("active", s.id === "tab-" + name));
  window.scrollTo({ top: 0 });
  if (document.body && document.body.classList) document.body.classList.toggle("chat-open", name === "ai");   // الشات بيبقى شاشة كاملة
  if (name === "bank") renderBank();
  if (name === "subjects") renderSubjects();
  if (name === "exams") renderPresetExams();
  if (name === "analytics") renderAnalytics();
  if (name === "mistakes") renderMistakes();
  if (name === "cards" && window.renderCards) window.renderCards();
  try { paintMistakeBadge(); } catch (e) {}
  if (name === "focus" && window.renderFocus) window.renderFocus();
  if (name === "plan") { renderPlan(); renderStudyNow(); }
  if (name === "registry") renderRegistry();
  if (name === "settings") renderSettings();
}
on("#nav", "click", e => { const b = e.target.closest("button[data-tab]"); if (b) goTab(b.dataset.tab); });

// ---------- بيانات ----------
async function loadQuestions() {
  try {
    const r = await fetch("/questions.json");
    const d = await r.json();
    QUESTIONS = Array.isArray(d.questions) ? d.questions : [];
    window.BANK_SUBJECT = d.subject || "";   // المادة اللي بنك الأسئلة بيخصها (من الملف نفسه)
  } catch { QUESTIONS = []; }
  try {
    const rp = await fetch("/exams-presets.json");
    const dp = await rp.json();
    PRESET_EXAMS = Array.isArray(dp.exams) ? dp.exams : [];
  } catch { PRESET_EXAMS = []; }
  renderPresetExams();
}
async function loadModels() {
  try {
    const r = await fetch("/api/models");
    MODELS = await r.json();
    renderLevels();
    renderRegTiles();
    renderRegistry();
    renderSettings();
  } catch { MODELS = null; }
}

// ---------- الرئيسية ----------
// Attempts are ALWAYS read through the normalizer (public/grading.js):
// legacy attempts (wrong stored as a NUMBER) are migrated on read, garbage
// is dropped, and every field has one predictable shape. Never read the raw
// stored array directly.
function attempts() { return NebrasGrading.normalizeAttempts(store.get("attempts", []), QUESTIONS.map(q => q.id)); }
function fmtDate(d) { const t = new Date(d); return isNaN(t) ? "" : t.toLocaleString("ar-EG"); }
function renderHome() {
  const at = attempts();
  const el = $("#homeStats");
  if (!at.length) {
    el.innerHTML = `<p><b>لسه ممتحنتش ولا امتحان.</b> أول ما تحل امتحان هنحسب لك نتيجتك ومواضيعك الضعيفة هنا — مفيش أرقام وهمية.</p>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">
      <div class="stat"><b>0</b><span>امتحان اتحل</span></div>
      <div class="stat"><b>0%</b><span>متوسط الدقة</span></div>
      <div class="stat"><b>0</b><span>سؤال اتجاوب صح</span></div>
    </div>`;
    renderStudyNow();
    if (window.NibrasXP) window.NibrasXP.paint();
    return;
  }
  const last = at[at.length - 1];
  const avg = Math.round(at.reduce((s, a) => s + a.percentage, 0) / at.length * 10) / 10;
  const right = at.reduce((s, a) => s + a.correctCount, 0);
  el.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">
    <div class="stat"><b>${at.length}</b><span>امتحان اتحل</span></div>
    <div class="stat"><b>${avg}%</b><span>متوسط الدقة</span></div>
    <div class="stat"><b>${right}</b><span>سؤال اتجاوب صح</span></div>
    <div class="stat"><b><bdi dir="ltr">${last.percentage}%</bdi></b><span>آخر نتيجة</span></div></div>
    <p class="muted">آخر امتحان: ${esc(last.kind)} — <bdi dir="ltr">${last.correctCount}/${last.totalQuestions}</bdi> صح (<bdi dir="ltr">${last.percentage}%</bdi>).</p>`;
  renderStudyNow();
  if (window.NibrasXP) window.NibrasXP.paint();
}

/* ---------- أذاكر إيه دلوقتي؟ ---------- */
function planExamDate() { return store.get("exam_date", ""); }
function planRecommendation() {
  if (!window.NibrasPlanner) return null;
  return window.NibrasPlanner.recommend({ attempts: attempts(), questions: QUESTIONS, examDate: planExamDate() || null });
}
const STUDY_SUBJECTS = ["كيمياء", "فيزياء", "عربي", "إنجليزي", "أحياء", "رياضيات"];
const STUDY_DURS = [5, 10, 15, 20, 25, 30, 60, 120, 300];
function durText(m) {
  if (m < 60) return m + " دقيقة";
  return m === 60 ? "ساعة" : m === 120 ? "ساعتين" : (m / 60) + " ساعات";
}
function renderStudyNow() {
  const boxes = ["#planArea", "#planAreaTab"].map(sel => $(sel)).filter(Boolean);
  if (!boxes.length) return;
  const subject = store.get("study_subject", "");
  const dur = store.get("study_dur", 25);
  const lesson = store.get("study_lesson", "");
  const html = `<div class="sn">
    <p class="muted">اختار المادة والمدة، واكتب اسم الدرس أو الفصل اللي هتذاكره — وبعدها ابدأ على طول.</p>
    <div class="sn-block"><span class="sn-label">المادة</span>
      <div class="sn-chips" data-role="subjects">${STUDY_SUBJECTS.map(s => `<button type="button" class="sn-chip${s === subject ? " active" : ""}" data-subject="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    </div>
    <div class="sn-block"><span class="sn-label">المدة</span>
      <div class="sn-chips" data-role="durs">${STUDY_DURS.map(m => `<button type="button" class="sn-chip${m === dur ? " active" : ""}" data-min="${m}">${durText(m)}</button>`).join("")}</div>
    </div>
    <div class="sn-block"><label class="sn-label" for="snLesson">الدرس أو الفصل</label>
      <input id="snLesson" class="sn-input" type="text" value="${esc(lesson)}" placeholder="اكتب اسم الدرس أو الفصل هنا...">
    </div>
    <button class="btn" type="button" data-role="start">ابدأ المذاكرة</button>
  </div>`;
  boxes.forEach(box => {
    box.innerHTML = html;
    box.onclick = e => {
      const sBtn = e.target.closest("button[data-subject]");
      const dBtn = e.target.closest("button[data-min]");
      if (sBtn) {
        store.set("study_subject", sBtn.dataset.subject);
        box.querySelectorAll("button[data-subject]").forEach(b => b.classList.toggle("active", b === sBtn));
        return;
      }
      if (dBtn) {
        const m = parseInt(dBtn.dataset.min, 10);
        store.set("study_dur", m);
        boxes.forEach(b2 => b2.querySelectorAll("button[data-min]").forEach(b => b.classList.toggle("active", parseInt(b.dataset.min, 10) === m)));
        if (window.NibrasFocus && window.NibrasFocus.setDur) window.NibrasFocus.setDur(m);
        return;
      }
      if (e.target.closest('button[data-role="start"]')) startStudyNow();
    };
    box.addEventListener("input", e => {
      if (e.target && e.target.id === "snLesson") store.set("study_lesson", e.target.value.trim());
    });
  });
}
function startStudyNow() {
  const subject = store.get("study_subject", "");
  const lesson = store.get("study_lesson", "");
  const dur = store.get("study_dur", 25);
  if (!subject) { toast("اختار المادة الأول."); return; }
  if (!lesson) { toast("اكتب اسم الدرس أو الفصل اللي هتذاكره."); return; }
  try { localStorage.setItem("nbrs_focus_topic_v2", subject + " — " + lesson); } catch {}
  if (window.NibrasFocus && window.NibrasFocus.setDur) window.NibrasFocus.setDur(dur);
  goTab("focus");
  setTimeout(() => { const b = $("#focusStart"); if (b && !b.hidden) b.click(); }, 120);
}

// ---------- المواد ----------
const SUBJECTS = {
  "علمي علوم": ["كيمياء", "فيزياء", "أحياء", "جيولوجيا", "لغة عربية", "لغة إنجليزية", "لغة أجنبية ثانية"],
  "علمي رياضة": ["كيمياء", "فيزياء", "رياضيات بحتة", "رياضيات تطبيقية", "لغة عربية", "لغة إنجليزية", "لغة أجنبية ثانية"],
  "أدبي": ["تاريخ", "جغرافيا", "علم نفس واجتماع", "فلسفة ومنطق", "لغة عربية", "لغة إنجليزية", "لغة أجنبية ثانية"]
};
function renderSubjects() {
  if (window.NibrasTree) { try { return window.NibrasTree.renderSubjects(); } catch (e) { console.error(e); } }
  const branch = store.get("branch", null);
  $("#branchNow").innerHTML = branch ? `شعبتك الحالية: <b>${esc(branch)}</b>` : "لسه مخترتش شعبة — اختار واحدة فوق.";
  $$("#branchBtns button").forEach(b => b.className = "btn " + (b.dataset.branch === branch ? "" : "ghost"));
  const grid = $("#subjectsGrid");
  if (!branch) { grid.innerHTML = ""; return; }   // الكارت اللي فوق بيقول اختار شعبة — مش هنكرر نفس الرسالة
  const searchBlock = (name, idx) => `<div class="subj-search">
      <label class="subj-search-label" for="subjQ-${idx}">دوّر في ${esc(name)}</label>
      <input class="subj-q" id="subjQ-${idx}" data-subject="${esc(name)}" data-idx="${idx}" type="search" placeholder="كلمة أو جزء من اسم ملف...">
      <div class="subj-results" id="subjRes-${idx}">${window.NibrasSubjectSearch ? window.NibrasSubjectSearch.html(name, "", idx) : ""}</div>
    </div>`;
  grid.innerHTML = SUBJECTS[branch].map((s, idx) => {
    return `<div class="card"><h3>${esc(s)}</h3><p><span class="pill grey">لسه مفيش أسئلة هنا</span></p><p class="muted">ارفع ملف للمادة دي من مكتبتك وهنحوّله لأسئلة وامتحانات.</p><button class="btn small ghost" onclick="goTab('library')">ارفع ملف</button>
      ${searchBlock(s, idx)}</div>`;
  }).join("");
}
on("#subjectsGrid", "input", e => {
  const inp = e.target.closest("input.subj-q"); if (!inp) return;
  const box = document.getElementById("subjRes-" + inp.dataset.idx);
  if (!box || !window.NibrasSubjectSearch) return;
  box.innerHTML = window.NibrasSubjectSearch.html(inp.dataset.subject, inp.value, inp.dataset.idx);
});
on("#branchBtns", "click", e => {
  const b = e.target.closest("button[data-branch]"); if (!b) return;
  store.set("branch", b.dataset.branch); renderSubjects(); renderSettings(); toast("تمام، شعبتك بقت " + b.dataset.branch);
});

// ---------- بنك الأسئلة ----------
function bankGroup(x) {
  if (x.subject && x.chapter) return x.subject + " > " + x.chapter + " > " + (x.lesson || "");
  return x.topic || "";
}
function renderBank() {
  if (window.NibrasTree) { try { return window.NibrasTree.renderBank(); } catch (e) { console.error(e); } }
  const searchEl = $("#bankSearch");
  if (!searchEl || !$("#bankTopic") || !$("#bankList")) return;   // القسم مش موجود في الصفحة دي
  const q = (searchEl.value || "").trim();
  const group = $("#bankTopic").value, type = $("#bankType").value;
  const sel = $("#bankTopic");
  if (sel.options.length <= 1) {
    const groups = [], seen = new Set();
    QUESTIONS.forEach(x => { const g = bankGroup(x); if (g && !seen.has(g)) { seen.add(g); groups.push(g); } });
    let currentSubject = "", og = null;
    groups.forEach(g => {
      const parts = g.split(" > ");
      const subj = parts.length > 1 ? parts[0] : (window.BANK_SUBJECT || "أسئلة");
      if (subj !== currentSubject) {
        currentSubject = subj;
        og = document.createElement("optgroup");
        og.label = subj;
        sel.appendChild(og);
      }
      const o = document.createElement("option");
      o.value = g;
      o.textContent = parts.length > 1 ? parts.slice(1).join(" — ") : g;
      (og || sel).appendChild(o);
    });
  }
  const typeSel = $("#bankType");
  if (typeSel && typeSel.options.length <= 1) {
    [...new Set(QUESTIONS.map(x => x.type))].forEach(t => { const o = document.createElement("option"); o.value = t; o.textContent = t; typeSel.appendChild(o); });
  }
  const list = QUESTIONS.filter(x =>
    (!group || bankGroup(x) === group) && (!type || x.type === type) &&
    (!q || x.q.includes(q) || x.choices.some(c => c.includes(q))));
  const countEl = $("#bankCount");
  if (countEl) countEl.textContent = list.length + " سؤال مطابق من " + QUESTIONS.length;
  $("#bankList").innerHTML = list.length ? list.map(x => `<div class="card">
    <p><b>س${x.id}</b> <span class="pill">${esc(bankGroup(x))}</span> <span class="pill amber">${esc(x.type)}</span>${x.page ? ` <span class="muted">— ص ${x.page} من الملف</span>` : ""}</p>
    <p>${esc(x.q)}</p>
    <ol style="margin:4px 0;padding-inline-start:20px">${x.choices.map(c => `<li>${esc(c)}</li>`).join("")}</ol>
    <p class="muted" style="font-size:13px">الإجابة الصح هتظهر بعد ما تسلّم الامتحان.</p></div>`).join("")
    : `<div class="card"><p>مفيش سؤال مطابق — جرّب كلمة تانية.</p></div>`;
}
["bankSearch", "bankTopic", "bankType"].forEach(id => { const el = $("#" + id); if (el) el.addEventListener("input", renderBank); });

// ---------- الامتحانات ----------
let exam = null, timerInt = null;
// All wrong-question ids ever recorded (normalized attempts only —
// wrongIds is always an array here; the old `wrong` count is never read
// as an array). Filtered to questions still in the bank.
function wrongIds() {
  const ids = new Set();
  attempts().forEach(a => (a.wrongIds || []).forEach(id => ids.add(id)));
  return [...ids].filter(id => QUESTIONS.some(q => q.id === id));
}
/* ---------- تحميل أسئلة البنك عند الحاجة (الامتحانات) ---------- */
let IDMAP = null;
async function loadIdMap() {
  if (IDMAP) return IDMAP;
  try { IDMAP = await (await fetch("/bank/idmap.json")).json(); } catch { IDMAP = { r: [] }; }
  return IDMAP;
}
function filesForIds(ids, map) {
  const out = new Set();
  (ids || []).forEach(id => {
    for (const r of (map.r || [])) { if (id >= r[0] && id <= r[1]) { out.add(r[2]); break; } }
  });
  return [...out];
}
async function ensureQuestionsForIds(ids) {
  const have = new Set(QUESTIONS.map(q => q.id));
  const missing = (ids || []).filter(id => !have.has(id));
  if (!missing.length) return true;
  const map = await loadIdMap();
  const files = filesForIds(missing, map);
  if (!files.length) return false;
  const docs = await Promise.all(files.map(f => fetch("/bank/" + f).then(r => (r.ok ? r.json() : null)).catch(() => null)));
  docs.forEach(d => {
    if (!d) return;
    (d.m || []).forEach(x => {
      if (!x || !Number.isInteger(x.id) || have.has(x.id)) return;
      QUESTIONS.push({ id: x.id, q: x.t || "", choices: Array.isArray(x.c) ? x.c : [], topic: d.lesson || "", chapter: "" });
      have.add(x.id);
    });
  });
  return (ids || []).every(id => have.has(id));
}
async function bankExamIds(count) {
  try {
    const man = await (await fetch("/bank/index.json")).json();
    const branch = store.get("branch", "");
    const keys = (window.NibrasTree && window.NibrasTree.subjectKeysFor) ? (window.NibrasTree.subjectKeysFor(branch) || []) : [];
    const subs = (man.subjects || []).filter(x => ((x.counts && x.counts.m) || 0) > 0 && (!keys.length || keys.includes(x.key)));
    // بنجمع ملفات الدروس مجموعة بالمادة، وبعدين بنلف على المواد بالتناوب
    // عشان الامتحان مايطلعش من مادة واحدة أو من 3 دروس بس (خصوصًا الامتحان الكامل).
    const bySub = new Map();
    subs.forEach(x => (x.chapters || []).forEach(c => (c.lessons || []).forEach(l => {
      if (l.m > 0 && l.f) { if (!bySub.has(x.key)) bySub.set(x.key, []); bySub.get(x.key).push(x.key + "/" + l.f); }
    })));
    if (!bySub.size) return [];
    const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; };
    const queues = [...bySub.values()].map(shuffle);
    const nSub = queues.length;
    // كام درس نلمس: امتحان صغير = مادة على الأقل من كل مادة (بحد أدنى 3 دروس)،
    // امتحان كبير (الكامل) = درسين من كل مادة عشان يغطي المنهج كله.
    const want = Math.min(count, count <= 30 ? Math.max(3, nSub) : nSub * 2);
    const perFile = Math.max(1, Math.ceil(count / want));
    const pool = [];
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const q of queues) { if (q.length) { pool.push(q.shift()); progressed = true; } }
    }
    const ids = [];
    for (const f of pool) {
      const d = await fetch("/bank/" + f).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (!d) continue;
      const qs = (d.m || []).filter(x => x && Number.isInteger(x.id));
      for (let i = qs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = qs[i]; qs[i] = qs[j]; qs[j] = t; }
      qs.slice(0, perFile).forEach(x => ids.push(x.id));
      if (ids.length >= count) break;
    }
    return ids.slice(0, count);
  } catch { return []; }
}
function startExamLegacy(kind, count) {
  if (!QUESTIONS.length) { toast("لسه الأسئلة بتتحمل — استنى ثواني وجرّب تاني."); return; }
  let ids, minutes, label;
  if (kind === "full") {
    const core = QUESTIONS.filter(q => !q.chapter).map(q => q.id);
    ids = core.length ? core : QUESTIONS.map(q => q.id);
    minutes = 90; label = "امتحان كامل — " + ids.length + " سؤال";
  } else if (kind === "mistakes") {
    ids = wrongIds();
    if (!ids.length) { toast("لسه مفيش غلطات — حل امتحان الأول وبعدين نراجع غلطاتك."); return; }
    minutes = Math.max(10, ids.length); label = "امتحان من غلطاتي";
  } else {
    ids = [...QUESTIONS.map(q => q.id)].sort(() => Math.random() - 0.5).slice(0, count || 10);
    minutes = Math.max(10, ids.length); label = "امتحان سريع — " + ids.length + " سؤال";
  }
  beginExam(ids, minutes, label, kind, kind);
}
function startExam(kind, count) {
  if (!(window.NibrasTree && typeof window.NibrasTree.subjectKeysFor === "function")) {
    return startExamLegacy(kind, count);
  }
  return startExamAsync(kind, count);
}
async function startExamAsync(kind, count) {
  let ids, minutes, label;
  if (kind === "mistakes") {
    ids = wrongIds();
    if (!ids.length) { toast("لسه مفيش غلطات — حل امتحان الأول وبعدين نراجع غلطاتك."); return; }
    minutes = Math.max(10, ids.length); label = "امتحان من غلطاتي";
  } else if (kind === "full") {
    toast("بنجهز الامتحان من البنك...");
    ids = await bankExamIds(60);
    if (!ids.length) ids = QUESTIONS.map(q => q.id).slice(0, 60);
    minutes = 90; label = "امتحان كامل — " + ids.length + " سؤال";
  } else {
    toast("بنجهز الامتحان...");
    ids = await bankExamIds(count || 10);
    if (!ids.length) ids = QUESTIONS.map(q => q.id).slice(0, count || 10);
    minutes = Math.max(10, ids.length); label = "امتحان سريع — " + ids.length + " سؤال";
  }
  await ensureQuestionsForIds(ids);
  beginExam(ids, minutes, label, kind, kind);
}
function beginExam(ids, minutes, label, examId, kind) {
  ids = NebrasGrading.validIdList(ids, QUESTIONS.map(q => q.id));
  if (!ids.length) { toast("مفيش أسئلة صالحة للامتحان ده."); return; }
  const attemptId = NebrasGrading.makeAttemptId();
  qTimes = {};
  exam = { attemptId, examId: examId || kind, kind, label, ids, answers: {}, idx: 0, marked: new Set(), endAt: Date.now() + minutes * 60000, startedAt: Date.now(), qShownAt: Date.now() };
  store.set("exam_progress", { attemptId, examId: exam.examId, kind, label, ids, answers: {}, idx: 0, marked: [], endAt: exam.endAt, startedAt: exam.startedAt });
  $("#resultArea").innerHTML = "";
  renderExam();
  goTab("exams");
  document.getElementById("examArea").scrollIntoView({ behavior: "smooth" });
}
// امتحانات جاهزة من المنهج: كل امتحان بمجموعة أسئلته الثابتة
async function startExamPreset(id) {
  const p = (PRESET_EXAMS || []).find(x => x.id === id);
  if (!p) { toast("الامتحان ده مش موجود."); return; }
  toast("بنجهز الامتحان...");
  await ensureQuestionsForIds(p.ids);
  beginExam(p.ids.slice(), p.minutes || Math.max(10, p.ids.length), p.title, p.id, "preset");
}
// ---------- الامتحانات: نفس تقسيمة المذاكرة (شعبة ← مادة ← باب ← درس) ----------
// حالة التنقل جوه قسم الامتحانات (محفوظة عشان الرجوع يرجّعك مكان ما كنت)
let EXAM_NAV = store.get("exam_nav", { branch: "", subj: "", ci: -1, lang: "" });
function examNavSave() { store.set("exam_nav", EXAM_NAV); }
function examNavReset() {
  const b = store.get("branch", "");
  if (EXAM_NAV.branch !== b) EXAM_NAV = { branch: b, subj: "", ci: -1, lang: "" };
  examNavSave();
}
function examManifest() {
  return (window.NibrasTree && window.NibrasTree.state && window.NibrasTree.state.manifest) || null;
}
function examSubjects() {
  const man = examManifest(); if (!man) return [];
  const keys = (window.NibrasTree && window.NibrasTree.subjectKeysFor(store.get("branch", ""))) || null;
  return (man.subjects || []).filter(s => (!keys || keys.includes(s.key)) && ((s.counts && s.counts.m) || 0) > 0);
}
function examSubject(key) {
  const man = examManifest(); if (!man) return null;
  return (man.subjects || []).find(s => s.key === key) || null;
}
function examPresetFor(subKey, chapterTitle) {
  return (PRESET_EXAMS || []).find(p => p.subjectKey === subKey && p.chapter === chapterTitle) || null;
}
function examLangOf(sub) {
  const langs = sub.langs || ["ar"];
  if (!EXAM_NAV.lang || !langs.includes(EXAM_NAV.lang)) EXAM_NAV.lang = langs.includes("ar") ? "ar" : langs[0];
  return EXAM_NAV.lang;
}
// تحميل ملفات الدروس (بكاش بسيط) — كل امتحان بيتبني من أسئلة حقيقية في البنك بس
const EXAM_LESSON_CACHE = {};
async function examLessonFile(subKey, file) {
  const k = subKey + "/" + file;
  if (EXAM_LESSON_CACHE[k]) return EXAM_LESSON_CACHE[k];
  const d = await fetch("/bank/" + k).then(r => (r.ok ? r.json() : null)).catch(() => null);
  if (d) EXAM_LESSON_CACHE[k] = d;
  return d;
}
function examShuffle(ids) {
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = ids[i]; ids[i] = ids[j]; ids[j] = t; }
  return ids;
}
async function examIdsForLessons(subKey, lessons, count) {
  const files = (lessons || []).filter(l => (l.m || 0) > 0 && l.f).map(l => l.f);
  const docs = await Promise.all(files.map(f => examLessonFile(subKey, f)));
  const ids = docs.flatMap(d => ((d && d.m) || []).map(x => x.id));
  return examShuffle(ids).slice(0, count);
}
async function examIdsForChapter(subKey, chapter, count) {
  return examIdsForLessons(subKey, chapter.lessons, count);
}
async function examIdsForSubject(subKey, count) {
  const sub = examSubject(subKey); if (!sub) return [];
  return examIdsForLessons(subKey, (sub.chapters || []).flatMap(c => c.lessons || []), count);
}
async function startExamLesson(subKey, subName, lesson) {
  toast("بنجهّز امتحان الدرس...");
  const ids = await examIdsForLessons(subKey, [lesson], 10);
  if (!ids.length) { toast("الدرس ده مفيهوش أسئلة اختيار."); return; }
  await ensureQuestionsForIds(ids);
  beginExam(ids, Math.max(10, ids.length), subName + " — " + lesson.title, subKey + "-" + lesson.f, "lesson");
}
async function startExamChapterGen(subKey, subName, chapter, ci, comprehensive) {
  const count = comprehensive ? 30 : 20;
  toast("بنجهّز امتحان الفصل...");
  const ids = await examIdsForChapter(subKey, chapter, count);
  if (!ids.length) { toast("الباب ده مفيهوش أسئلة اختيار."); return; }
  await ensureQuestionsForIds(ids);
  beginExam(ids, Math.max(10, ids.length), subName + " — " + chapter.title + (comprehensive ? " (شامل)" : ""), subKey + "-c" + ci + (comprehensive ? "-full" : ""), "chapter");
}
async function startExamSubjectFull(subKey, subName) {
  toast("بنجهّز الامتحان الشامل...");
  const ids = await examIdsForSubject(subKey, 25);
  if (!ids.length) { toast("المادة دي مفيهاش أسئلة اختيار."); return; }
  await ensureQuestionsForIds(ids);
  beginExam(ids, Math.max(10, ids.length), subName + " — امتحان شامل", subKey + "-all", "subject");
}
function examCrumbs() {
  const sub = EXAM_NAV.subj ? examSubject(EXAM_NAV.subj) : null;
  const parts = [`<button class="crumb" data-exam-nav="root">الامتحانات</button>`];
  if (sub) parts.push(`<button class="crumb" data-exam-nav="subject">${esc(sub.name)}</button>`);
  if (sub && EXAM_NAV.ci >= 0) { const c = sub.chapters[EXAM_NAV.ci]; if (c) parts.push(`<span class="crumb-static"${dirOf(c.title)}>${esc(c.title)}</span>`); }
  return `<div class="crumbs">${parts.join(`<span class="crumb-sep">‹</span>`)}</div>`;
}
function examRenderSubjects(box) {
  const subs = examSubjects();
  const man = examManifest();
  const keys = (window.NibrasTree && window.NibrasTree.subjectKeysFor(store.get("branch", ""))) || null;
  const empty = (man.subjects || []).filter(s => (!keys || keys.includes(s.key)) && ((s.counts && s.counts.m) || 0) === 0);
  box.innerHTML = (subs.length ? subs.map(s => {
    const chaps = s.chapters.slice(0, 3).map(c => `<li${dirOf(c.title)}>${esc(c.title)} <span class="muted">(${c.counts.m + c.counts.e})</span></li>`).join("");
    const more = s.chapters.length > 3 ? `<li class="muted">+ ${s.chapters.length - 3} باب كمان</li>` : "";
    return `<div class="card tree-subj">
      <h3>${esc(s.name)}</h3>
      <p><span class="pill">${s.counts.m} اختيار</span>${s.counts.e ? ` <span class="pill amber">${s.counts.e} مقالي</span>` : ""} <span class="pill grey">${s.chapters.length} باب</span></p>
      <ul class="subj-chaps">${chaps}${more}</ul>
      <button class="btn small" data-exam-subj="${esc(s.key)}">افتح امتحانات المادة</button>
    </div>`;
  }).join("") : `<div class="card"><p class="muted">مفيش مواد جاهزة في الشعبة دي لسه.</p></div>`)
  + (empty.length ? `<p class="muted">لسه مفيش أسئلة اختيار في: ${empty.map(s => esc(s.name)).join("، ")} — فمفيش امتحانات ليهم لسه.</p>` : "");
}
function examRenderSubject(box) {
  const sub = examSubject(EXAM_NAV.subj);
  if (!sub) { EXAM_NAV.subj = ""; EXAM_NAV.ci = -1; examNavSave(); examRenderSubjects(box); return; }
  const lang = examLangOf(sub);
  const chapters = sub.chapters.map((c, i) => ({ c, i })).filter(x => (x.c.lang || "ar") === lang);
  const langs = sub.langs || ["ar"];
  box.innerHTML = examCrumbs()
    + (langs.length > 1 ? `<div class="branch-chips">${langs.map(l => `<button class="btn ${EXAM_NAV.lang === l ? "" : "ghost"}" data-exam-lang="${l}">${l === "ar" ? "عربي" : "English"}</button>`).join("")}</div>` : "")
    + `<div class="card"><h3>${esc(sub.name)} — امتحان شامل</h3>
      <p class="muted">٢٥ سؤال من كل أبواب المادة، موزّعة على الأبواب.</p>
      <button class="btn" data-exam-subject="${esc(sub.key)}">ابدأ امتحان شامل على المادة</button></div>`
    + (chapters.length ? chapters.map(({ c, i }) => `<div class="card tree-row" data-exam-chapter="${i}">
        <div class="tr-main"><b${dirOf(c.title)}>${esc(c.title)}</b>
        <div class="tr-sub">${c.counts.m} سؤال اختيار${c.counts.e ? ` · ${c.counts.e} مقالي` : ""} · ${c.lessons.length} درس</div></div>
        <span class="tr-go">›</span></div>`).join("")
      : `<div class="card"><p class="muted">لسه مفيش أبواب في ${esc(sub.name)} باللغة دي.</p></div>`);
}
function examRenderChapter(box) {
  const sub = examSubject(EXAM_NAV.subj);
  const c = sub && sub.chapters[EXAM_NAV.ci];
  if (!sub || !c) { EXAM_NAV.ci = -1; examNavSave(); examRenderSubject(box); return; }
  const preset = examPresetFor(sub.key, c.title);
  const lessons = c.lessons || [];
  let labeled = false;
  const lessonRows = lessons.map(l => {
    const n = (l.m || 0) + (l.e || 0);
    const label = (l.src === "amin" && !labeled) ? (labeled = true, `<p class="group-label">مراجعات وامتحانات الأمين</p>`) : "";
    const count = Math.min(10, l.m || 0);
    return label + `<div class="lesson-row" style="cursor:default">
      <span class="lr-title"${dirOf(l.title)}>${esc(l.title)}</span>
      <span class="lr-count">${n ? `${l.m}${l.e ? ` + ${l.e} مقالي` : ""}` : "لسه مفيش أسئلة"}</span>
      ${l.m > 0 ? `<button class="btn small" data-exam-lesson="${esc(l.f)}">امتحان — ${count} أسئلة</button>` : ""}
    </div>`;
  }).join("");
  box.innerHTML = examCrumbs()
    + `<div class="card"><h3${dirOf(c.title)}>${esc(c.title)}</h3>
      <p class="muted">${c.counts.m} سؤال اختيار${c.counts.e ? ` · ${c.counts.e} سؤال مقالي` : ""} في ${lessons.length} درس.</p></div>`
    + `<div class="sec-head">١. امتحان على الفصل</div>`
    + (preset
      ? `<div class="card"><p class="muted">امتحان جاهز على الفصل — ${preset.ids.length} سؤال في ${preset.minutes || Math.max(10, preset.ids.length)} دقيقة.</p><button class="btn" data-exam-preset="${esc(preset.id)}">ابدأ امتحان الفصل</button></div>`
      : `<div class="card"><p class="muted">امتحان من أسئلة الفصل — ٢٠ سؤال موزّعة على دروسه.</p><button class="btn" data-exam-chapter-gen="0">ابدأ امتحان الفصل</button></div>`)
    + `<div class="sec-head">٢. امتحان شامل على الفصل</div>`
    + `<div class="card"><p class="muted">٣٠ سؤال من كل دروس الفصل — مراجعة شاملة على الباب كله.</p><button class="btn" data-exam-chapter-gen="1">ابدأ الامتحان الشامل</button></div>`
    + `<div class="sec-head">٣. امتحانات على الدروس</div>`
    + `<div class="ch-group"><div class="lesson-rows">${lessonRows || `<p class="muted">لسه مفيش دروس في الفصل ده.</p>`}</div></div>`;
}
function examNavClick(e) {
  const t = e.target.closest("[data-exam-subj],[data-exam-nav],[data-exam-lang],[data-exam-chapter],[data-exam-preset],[data-exam-chapter-gen],[data-exam-lesson],[data-exam-subject]");
  if (!t) return;
  const sub = EXAM_NAV.subj ? examSubject(EXAM_NAV.subj) : null;
  if (t.dataset.examSubj) { EXAM_NAV.subj = t.dataset.examSubj; EXAM_NAV.ci = -1; EXAM_NAV.lang = ""; examNavSave(); renderPresetExams(); return; }
  if (t.dataset.examNav === "root") { EXAM_NAV.subj = ""; EXAM_NAV.ci = -1; examNavSave(); renderPresetExams(); return; }
  if (t.dataset.examNav === "subject") { EXAM_NAV.ci = -1; examNavSave(); renderPresetExams(); return; }
  if (t.dataset.examLang) { EXAM_NAV.lang = t.dataset.examLang; examNavSave(); renderPresetExams(); return; }
  if (t.dataset.examChapter !== undefined) { EXAM_NAV.ci = Number(t.dataset.examChapter); examNavSave(); renderPresetExams(); return; }
  if (t.dataset.examPreset) { startExamPreset(t.dataset.examPreset); return; }
  if (t.dataset.examChapterGen !== undefined && sub) { const c = sub.chapters[EXAM_NAV.ci]; if (c) startExamChapterGen(sub.key, sub.name, c, EXAM_NAV.ci, t.dataset.examChapterGen === "1"); return; }
  if (t.dataset.examLesson && sub) { const c = sub.chapters[EXAM_NAV.ci]; const l = c && (c.lessons || []).find(x => x.f === t.dataset.examLesson); if (l) startExamLesson(sub.key, sub.name, l); return; }
  if (t.dataset.examSubject && sub) { startExamSubjectFull(sub.key, sub.name); return; }
}
function renderPresetExams() {
  const box = $("#presetExams"); if (!box) return;
  examNavReset();
  const branch = store.get("branch", "");
  if (!branch) { box.innerHTML = `<p class="muted">اختار شعبتك فوق الأول — الامتحانات متقسمة زي المذاكرة بالظبط: شعبة ← مادة ← باب ← درس.</p>`; return; }
  const man = examManifest();
  if (!man) {
    box.innerHTML = `<div class="card"><p class="muted">بنحمّل شجرة الامتحانات...</p></div>`;
    if (window.NibrasTree && window.NibrasTree.load) window.NibrasTree.load().then(() => { try { renderPresetExams(); } catch {} });
    return;
  }
  if (EXAM_NAV.subj && EXAM_NAV.ci >= 0) examRenderChapter(box);
  else if (EXAM_NAV.subj) examRenderSubject(box);
  else examRenderSubjects(box);
  if (!box.dataset.examBound) {
    box.dataset.examBound = "1";
    box.addEventListener("click", examNavClick);
  }
}
function saveProgress() {
  if (!exam) return;
  store.set("exam_progress", { attemptId: exam.attemptId, examId: exam.examId || exam.kind, kind: exam.kind, label: exam.label, ids: exam.ids, answers: exam.answers, idx: exam.idx, marked: [...exam.marked], endAt: exam.endAt, startedAt: exam.startedAt });
}
function renderExam() {
  if (!exam) return;
  // A question id may have vanished from the bank (or a saved progress may
  // hold a stale id) — drop it instead of crashing on undefined.
  let q = QUESTIONS.find(x => x.id === exam.ids[exam.idx]);
  if (!q) {
    exam.ids = exam.ids.filter(id => QUESTIONS.some(x => x.id === id));
    if (!exam.ids.length) {
      exam = null; store.set("exam_progress", null);
      $("#examArea").innerHTML = `<div class="card"><p>الامتحان ده مبقاش فيه أسئلة صالحة.</p></div>`;
      return;
    }
    exam.idx = Math.min(exam.idx, exam.ids.length - 1);
    saveProgress(); renderExam(); return;
  }
  const total = exam.ids.length;
  const answered = Object.keys(exam.answers).length;
  $("#examArea").innerHTML = `<div class="card">
    <div class="exam-bar"><b>${esc(exam.label)}</b><span class="timer" id="examTimer"></span>
    <span class="muted">${answered}/${total} اتجاوبوا</span>
    <button class="btn small ghost" style="margin-inline-start:auto" onclick="toggleMark()">${exam.marked.has(q.id) ? "★ متعلّم للمراجعة" : "☆ علّم للمراجعة"}</button></div>
    <div class="palette" style="margin:10px 0">${exam.ids.map((id, i) => {
      const qq = QUESTIONS.find(x => x.id === id);
      const cls = [exam.answers[id] !== undefined ? "done" : "", exam.marked.has(id) ? "marked" : "", i === exam.idx ? "cur" : ""].join(" ");
      return `<button class="${cls}" onclick="examGo(${i})" title="س${id}${qq ? " — " + esc(qq.topic) : ""}">${i + 1}</button>`;
    }).join("")}</div>
    <h3>سؤال ${exam.idx + 1} من ${total}${q.topic ? ` <span class="pill">${esc(q.topic)}</span>` : ""}${q.type ? ` <span class="pill amber">${esc(q.type)}</span>` : ""}${q.page ? ` <span class="muted">— ص ${q.page}</span>` : ""}</h3>
    <p style="font-size:18px"${dirOf(q.q)}>${esc(q.q)}</p>
    ${q.choices.map((c, i) => `<button class="choice ${exam.answers[q.id] === i ? "sel" : ""}" onclick="answerQ(${q.id},${i})">${LETTERS[i]}) <span${dirOf(c)}>${esc(c)}</span></button>`).join("")}
    <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap">
      <button class="btn ghost" ${exam.idx === 0 ? "disabled" : ""} onclick="examGo(${exam.idx - 1})">السابق</button>
      <button class="btn" ${exam.idx === total - 1 ? "disabled" : ""} onclick="examGo(${exam.idx + 1})">التالي</button>
      <button class="btn amber" style="margin-inline-start:auto" onclick="confirmSubmit()">سلّم الامتحان</button>
    </div>
    <div class="progress" style="margin-top:14px"><i style="width:${Math.round(answered / total * 100)}%"></i></div>
  </div>`;
  exam.qShownAt = exam.qShownAt || Date.now();
  clearInterval(timerInt);
  timerInt = setInterval(tickTimer, 1000); tickTimer();
}
function tickTimer() {
  if (!exam) return;
  const left = exam.endAt - Date.now();
  const el = $("#examTimer"); if (!el) return;
  if (left <= 0) { clearInterval(timerInt); submitExam(true); return; }
  const m = Math.floor(left / 60000), s = Math.floor(left % 60000 / 1000);
  el.textContent = "⏱ " + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  el.classList.toggle("low", left < 5 * 60000);
}
/* الوقت اللي اتاخد في السؤال المعروض دلوقتي بيتحسب على السؤال ده */
function noteTimeOut() {
  if (!exam) return;
  const id = exam.ids[exam.idx];
  const since = exam.qShownAt || exam.startedAt;
  const sec = (Date.now() - since) / 1000;
  if (id !== undefined && sec > 0 && sec < 1800) qTimes[id] = Math.round((qTimes[id] || 0) + sec);
  exam.qShownAt = Date.now();
}
function examGo(i) { if (!exam) return; noteTimeOut(); exam.idx = Math.max(0, Math.min(exam.ids.length - 1, i)); saveProgress(); renderExam(); }
function answerQ(id, i) { noteTimeOut(); exam.answers[id] = i; saveProgress(); renderExam(); }
function toggleMark() { const id = exam.ids[exam.idx]; exam.marked.has(id) ? exam.marked.delete(id) : exam.marked.add(id); saveProgress(); renderExam(); }
function confirmSubmit() {
  const total = exam.ids.length, answered = Object.keys(exam.answers).length;
  const msg = `هتسلّم الامتحان؟ جاوبت ${answered} من ${total} سؤال.`;
  if (window.NibrasUI) {
    NibrasUI.confirm(msg, { title: "تسليم الامتحان", ok: "سلّم الامتحان" }).then(ok => { if (ok) submitExam(false); });
    return;
  }
  if (!confirm(msg)) return;
  submitExam(false);
}
// In-flight guard: double-clicking submit, or the timer auto-submit racing a
// manual submit, must never create a second attempt. The attemptId also
// dedupes on record (idempotent re-submission).
let submitting = false;
async function submitExam(auto) {
  if (!exam) return;
  if (submitting) return;
  submitting = true;
  clearInterval(timerInt);
  noteTimeOut();
  const times = Object.assign({}, qTimes);
  const durationSec = Math.round((Date.now() - exam.startedAt) / 1000);
  const area = $("#examArea");
  area.innerHTML = `<div class="card"><p>بنصحّح امتحانك دلوقتي...</p></div>`;
  try {
    const r = await fetch("/api/score", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers: exam.answers, ids: exam.ids, durationSec, attemptId: exam.attemptId, examId: exam.examId || exam.kind }) });
    const res = await r.json();
    if (res.error) throw new Error(res.error);
    if (!Array.isArray(res.review)) throw new Error("نتيجة التصحيح مش مظبوطة.");
    const attempt = NebrasGrading.buildAttemptFromResult(res, { label: exam.label, date: new Date().toISOString(), attemptId: exam.attemptId, examId: exam.examId });
    if (!attempt) throw new Error("نتيجة التصحيح مش مظبوطة.");
    const rec = NebrasGrading.recordAttempt(attempts(), attempt);
    store.set("attempts", rec.list);
    store.set("exam_progress", null);
    exam = null;
    renderResult(res, auto, times);
    renderHome(); renderAttempts(); renderAnalytics();
  } catch (e) {
    area.innerHTML = `<div class="card"><p>التصحيح فشل دلوقتي (${esc(e.message || "خطأ")}) — إجاباتك محفوظة على جهازك، جرّب تسلّم تاني.</p><button class="btn" onclick="retrySubmit()">جرّب تسلّم تاني</button></div>`;
  } finally {
    submitting = false;
  }
}
function retrySubmit() {
  if (submitting) return;
  const norm = NebrasGrading.normalizeExamProgress(store.get("exam_progress", null), QUESTIONS);
  if (!norm) { toast("مفيش امتحان محفوظ."); return; }
  exam = { ...norm, marked: new Set(norm.marked || []) };
  submitExam(false);
}
/* ---------- صح بس بطيء ---------- */
function speedReport(review, times) {
  const F = window.NibrasFluency;
  if (!F) return { answered: 0, slowCorrect: [], fastCorrect: [], slowWrong: [], medianSec: 0, slowShare: 0 };
  const byId = {};
  (QUESTIONS || []).forEach(q => { byId[q.id] = q; });
  const entries = (review || []).map(x => ({
    id: x.id, sec: times && times[x.id], state: x.state, topic: x.topic, q: byId[x.id] || { q: x.q, choices: x.choices }
  })).filter(e => typeof e.sec === "number" && e.sec > 0);
  return F.classify(entries);
}
function fluencyCardHTML(speed) {
  const slow = speed.slowCorrect || [];
  if (!slow.length) return "";
  const F = window.NibrasFluency;
  const topic = F.slowTopic(speed) || (slow[0] && slow[0].topic) || "";
  const avg = Math.round(slow.reduce((s, r) => s + r.sec, 0) / slow.length);
  const exp = Math.round(slow.reduce((s, r) => s + r.expected, 0) / slow.length);
  const topics = [...new Set(slow.map(r => r.topic).filter(Boolean))];
  return `<div class="card" style="margin-top:14px;border-inline-start:5px solid var(--amber,#d97706);background:#fffbeb">
    <h3 style="margin-top:0">صح بس بطيء</h3>
    <p>جبت ${slow.length} سؤال صح، بس خدت وقت أطول من اللازم: متوسط ${avg} ثانية للسؤال، والمتوقع حوالي ${exp}.</p>
    <p class="muted">المواضيع: ${topics.map(x => `<span class="pill">${esc(x)}</span>`).join(" ")}</p>
    ${topic ? `<button class="btn" id="fluencyStart" data-topic="${esc(topic)}">تدريب سرعة — ٥ أسئلة على «${esc(topic)}»</button>` : ""}
    <div id="fluencyDrill" style="margin-top:12px"></div>
  </div>`;
}
function startFluencyDrill(topic) {
  const F = window.NibrasFluency;
  if (!F) return;
  const qs = F.pickDrill(QUESTIONS, topic, 5);
  if (!qs.length) { toast("مفيش أسئلة كفاية في الموضوع ده."); return; }
  drill = { topic, qs, idx: 0, answers: {}, times: {}, shownAt: Date.now(), result: null };
  renderDrill();
}
function drillAnswer(id, i) {
  if (!drill) return;
  const sec = Math.round((Date.now() - drill.shownAt) / 1000);
  drill.times[id] = sec;
  drill.answers[id] = i;
  if (drill.idx < drill.qs.length - 1) { drill.idx++; drill.shownAt = Date.now(); renderDrill(); }
  else scoreDrill();
}
async function scoreDrill() {
  if (!drill) return;
  const area = $("#fluencyDrill");
  if (area) area.innerHTML = `<p class="muted">بنتحقق من إجاباتك...</p>`;
  const ids = drill.qs.map(q => q.id);
  try {
    const r = await fetch("/api/score", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers: drill.answers, ids }) });
    const res = await r.json();
    const review = Array.isArray(res.review) ? res.review : [];
    if (!review.length) throw new Error("مفيش تصحيح");
    drill.result = review.map(x => ({ id: x.id, state: x.state, sec: drill.times[x.id] || 0 }));
    renderDrill();
  } catch (e) {
    if (area) area.innerHTML = `<p class="muted">التدريب محتاج نت عشان يتصحح — جرّب تاني بعد شوية.</p>`;
  }
}
function renderDrill() {
  const area = $("#fluencyDrill");
  if (!area || !drill) return;
  const F = window.NibrasFluency;
  if (drill.result) {
    const right = drill.result.filter(x => x.state === "correct").length;
    const total = drill.result.length;
    const secs = drill.result.map(x => x.sec).filter(Boolean);
    const avg = secs.length ? Math.round(secs.reduce((s, n) => s + n, 0) / secs.length) : 0;
    const target = Math.round(F.targetSeconds(drill.qs[0]));
    area.innerHTML = `<div class="card" style="background:#f0fdf4">
      <h3 style="margin-top:0">نتيجة التدريب</h3>
      <p><b>${right}/${total}</b> صح — متوسط ${avg} ثانية للسؤال (الهدف ${target}).</p>
      <p class="muted">${right === total && avg <= target ? "سرعة ودقة مع بعض — كمّل على كده." : right === total ? "الدقة تمام، محتاج بس تجرّب أسرع شوية المرة الجاية." : "راجع الغلط الأول، وبعدين كرر التدريب على السرعة."}</p>
      <button class="btn ghost small" id="fluencyAgain">كرر التدريب</button>
    </div>`;
    on("#fluencyAgain", "click", () => startFluencyDrill(drill.topic));
    return;
  }
  const q = drill.qs[drill.idx];
  const sec = Math.round((Date.now() - drill.shownAt) / 1000);
  const target = F.targetSeconds(q);
  area.innerHTML = `<div class="card">
    <p class="muted">سؤال ${drill.idx + 1} من ${drill.qs.length} <span class="plan-chip">الهدف ${target} ثانية</span> <span class="muted">— عدّى ${sec} ثانية</span></p>
    <p style="font-size:17px">${esc(q.q)}</p>
    ${q.choices.map((c, i) => `<button class="choice" onclick="drillAnswer(${q.id},${i})">${LETTERS[i]}) <span${dirOf(c)}>${esc(c)}</span></button>`).join("")}
  </div>`;
}
function renderResult(res, auto, times) {
  $("#examArea").innerHTML = "";
  // Canonical fields first, legacy aliases as fallback — never trust a raw
  // server number without a fallback.
  const total = Number(res.totalQuestions ?? res.total) || 0;
  const correct = Number(res.correctCount ?? res.correct) || 0;
  const wrong = Number(res.wrongCount ?? res.wrong) || 0;
  const blank = Number(res.unansweredCount ?? res.blank) || 0;
  const percent = Number(res.percentage ?? res.percent) || 0;
  const score = Number(res.score ?? correct) || 0;
  const durSec = Number(res.durationSeconds ?? res.durationSec) || 0;
  const review = Array.isArray(res.review) ? res.review : [];
  recordMistakes(review, auto ? "امتحان (الوقت خلص)" : "امتحان");
  const speed = speedReport(review, times || qTimes);
  const mins = Math.floor(durSec / 60);
  $("#resultArea").innerHTML = `<div class="card">
    <h2>نتيجتك ${auto ? "(اتسلّم تلقائي عشان الوقت خلص)" : ""}</h2>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(120px,1fr))">
      <div class="stat"><b>${score}/${total}</b><span>الدرجة</span></div>
      <div class="stat"><b><bdi dir="ltr">${percent}%</bdi></b><span>النسبة</span></div>
      <div class="stat"><b>${correct}</b><span>صح</span></div>
      <div class="stat"><b>${wrong}</b><span>غلط</span></div>
      <div class="stat"><b>${blank}</b><span>من غير إجابة</span></div>
      <div class="stat"><b>${mins} د</b><span>الوقت</span></div>
      ${speed.medianSec ? `<div class="stat"><b>${speed.medianSec} ث</b><span>متوسط وقت السؤال</span></div>` : ""}
    </div>
    <p class="muted">${percent >= 85 ? "ممتاز يا بطل، كمّل كده!" : percent >= 60 ? "كويس، راجع غلطاتك تحت وهتفرق معاك." : "متزعلش — راجع الشرح تحت كل سؤال وارجع جرّب تاني."}</p>
    <div id="fluencyArea">${fluencyCardHTML(speed)}</div>
    <h3>مراجعة سؤال سؤال</h3>
    ${review.map(x => `<div class="ans-card" style="border-inline-start:5px solid ${x.state === "correct" ? "var(--green)" : x.state === "wrong" ? "var(--red)" : "#C9C2B4"}">
      <p><b>س${x.id}</b> <span class="pill">${esc(x.topic)}</span> <span class="pill ${x.state === "correct" ? "" : x.state === "wrong" ? "red" : "grey"}">${x.state === "correct" ? "صح" : x.state === "wrong" ? "غلط" : "من غير إجابة"}</span></p>
      <p>${esc(x.q)}</p>
      ${(Array.isArray(x.choices) ? x.choices : []).map((c, i) => `<button class="choice ${i === x.correct ? "right" : i === x.yourAnswer ? "wrong" : ""}" disabled>${LETTERS[i]}) ${esc(c)}</button>`).join("")}
      <p><b>الشرح:</b> ${esc(x.explanation)}</p></div>`).join("")}
  </div>`;
  const fs = $("#fluencyStart");
  if (fs) fs.addEventListener("click", () => startFluencyDrill(fs.dataset.topic || ""));
  if (window.NibrasXP) {
    const R = window.NibrasXP.RULES;
    window.NibrasXP.award(R.examFinish + correct * R.examCorrect, "امتحان: " + correct + " صح من " + total);
  }
  document.getElementById("resultArea").scrollIntoView({ behavior: "smooth" });
}
/* ---------- دفتر الأخطاء: كل سؤال غلط بيتحفظ لوحده، ويتشال لما يحله صح ---------- */
function recordMistakes(review, source) {
  const M = window.NibrasMistakes;
  if (!M) return;
  const items = (review || [])
    .filter(x => x && x.state === "wrong")
    .map(x => ({ q: x.q, choices: x.choices, correct: x.correct, yourAnswer: x.yourAnswer, explanation: x.explanation, topic: x.topic, source: source || "امتحان" }));
  if (items.length) M.addMany(items);
}

function paintMistakeBadge() {
  const btn = document.querySelector('nav.tabs button[data-tab="mistakes"]');
  if (!btn) return;
  const n = window.NibrasMistakes ? window.NibrasMistakes.read().length : 0;
  btn.innerHTML = "دفتر أخطائي" + (n ? ` <b class="nav-badge">${n}</b>` : "");
}

function renderMistakes() {
  paintMistakeBadge();
  const el = $("#mistakesArea");
  if (!el) return;
  const M = window.NibrasMistakes;
  const list = M ? M.read() : [];
  const note = $("#mistakesNoteTop");
  if (note) {
    note.textContent = list.length
      ? `عندك ${list.length} سؤال محتاج مراجعة — حلّه صح ويتشال من الدفتر لوحده.`
      : "الدفتر فاضي — أول ما تغلط في سؤال في أي امتحان هيتحفظ هنا لوحده.";
  }
  if (!list.length) { el.innerHTML = ""; return; }
  const topics = M ? Object.keys(M.stats().byTopic).length : 0;
  el.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr))">
      <div class="stat"><b>${list.length}</b><span>سؤال غلط</span></div>
      <div class="stat"><b>${topics}</b><span>موضوع</span></div>
    </div>` +
    list.map(m => `<div class="card" data-mid="${esc(m.id)}">
      <p><span class="pill">${esc(m.topic || "غير محدد")}</span> <span class="pill grey">${esc(fmtDate(m.ts))}</span>${m.tries > 1 ? ` <span class="pill red">غلطتها ${m.tries} مرات</span>` : ""}</p>
      <p>${esc(m.q)}</p>
      <div>${(m.choices || []).map((c, i) => `<button class="choice" data-i="${i}">${LETTERS[i]}) ${esc(c)}</button>`).join("")}</div>
      <p class="muted" hidden><b>الشرح:</b> ${esc(m.explanation || "راجع الدرس ده تاني.")}</p>
      <p style="margin-top:8px"><button class="btn small ghost" data-act="del">شيله من الدفتر</button></p>
    </div>`).join("");

  el.querySelectorAll("[data-mid]").forEach(card => {
    const id = card.dataset.mid;
    const m = list.filter(x => x.id === id)[0];
    if (!m) return;
    card.querySelectorAll(".choice").forEach(btn => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.i);
        card.querySelectorAll(".choice").forEach(b => { b.disabled = true; });
        card.querySelector("p.muted").hidden = false;
        if (i === m.correct) {
          btn.classList.add("right");
          if (window.NibrasMistakes) window.NibrasMistakes.remove(id);
          if (window.NibrasXP) window.NibrasXP.award(window.NibrasXP.RULES.mistakeFixed, "غلطة اتحلت");
          toast("صح! اتشال من الدفتر ✓");
          setTimeout(renderMistakes, 1000);
        } else {
          btn.classList.add("wrong");
          card.querySelectorAll(".choice").forEach(b => { if (Number(b.dataset.i) === m.correct) b.classList.add("right"); });
          toast("لسه غلط — اقرا الشرح تحت السؤال.");
        }
      });
    });
    const del = card.querySelector('[data-act="del"]');
    if (del) del.addEventListener("click", () => { if (window.NibrasMistakes) window.NibrasMistakes.remove(id); renderMistakes(); });
  });
}

function renderAttempts() {
  const at = attempts();
  const el = $("#attemptsList");
  if (!el) return;
  el.innerHTML = at.length ? at.slice().reverse().map(a => `<p>📝 ${esc(a.kind)} — <b><bdi dir="ltr">${a.correctCount}/${a.totalQuestions}</bdi></b> (<bdi dir="ltr">${a.percentage}%</bdi>) — ${fmtDate(a.date || a.submittedAt)}</p>`).join("") : "<p class=\"muted\">لسه ممتحنتش ولا امتحان.</p>";
  const mn = $("#mistakesNote");
  if (mn) { const w = wrongIds().length; mn.textContent = w ? `عندك ${w} سؤال غلطان فيهم قبل كده — امتحان الغلطات هيجيبهم لك تاني.` : "لسه مفيش غلطات مسجلة."; }
}
function resumeExam() {
  const norm = NebrasGrading.normalizeExamProgress(store.get("exam_progress", null), QUESTIONS);
  if (!norm) { store.set("exam_progress", null); return; }
  if (norm.endAt - Date.now() <= 0) { store.set("exam_progress", null); return; }
  exam = { ...norm, marked: new Set(norm.marked || []) };
  renderExam();
  toast("كمّلنا امتحانك من مكان ما وقفت.");
}

// ---------- المساعد الذكي ----------
let selectedLevel = "fast";
function renderLevels() {
  if (!MODELS) return;
  const order = ["fast", "compare", "expert", "deep100", "deep300"];
  const box = $("#levelBtns");
  if (!box) return; // مساحة المساعد الجديدة (assistant.js) شالت العنصر القديم
  box.innerHTML = order.map(k => {
    const L = MODELS.levels[k];
    const name = { fast: "سريع", compare: "مقارنة", expert: "خبراء", deep100: "تحقق شامل", deep300: "تحقق موسّع" }[k];
    const sub = k === "fast" ? "نموذجين" : k === "compare" ? "3 نماذج" : k === "expert" ? "لحد 7" : k === "deep100" ? "لحد 100 — أقل من دقيقتين" : "لحد 300 — أقل من 4 دقايق";
    return `<button class="btn ${selectedLevel === k ? "" : "ghost"}" data-level="${k}">${name}<br><small style="font-weight:400">${sub}</small></button>`;
  }).join("");
  const L = MODELS.levels[selectedLevel];
  const note = $("#levelNote");
  if (note) note.textContent = `المستوى ده هيسأل ${L.asked} نموذج من أصل ${L.cap} — دول الشغالين فعلاً دلوقتي (${MODELS.working.map(w => w.name).join("، ")}). الباقي محتاج مفاتيح لسه متركبتش.`;
}
const _levelBtns = $("#levelBtns");
if (_levelBtns) _levelBtns.addEventListener("click", e => {
  const b = e.target.closest("button[data-level]"); if (!b) return;
  selectedLevel = b.dataset.level; renderLevels();
});
function wordSet(t) {
  return new Set(String(t).replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 2));
}
function jaccard(a, b) {
  const A = wordSet(a), B = wordSet(b);
  let inter = 0; A.forEach(w => { if (B.has(w)) inter++; });
  return inter / Math.max(1, A.size + B.size - inter);
}
async function askModels(question, levelKey) {
  const L = MODELS.levels[levelKey];
  const models = L.models;
  const budgetMs = L.budgetSec * 1000;
  const started = Date.now();
  const results = [];
  let done = 0;
  const update = () => { const el = $("#aiProgress"); if (el) el.textContent = `جاوب ${done} من ${models.length} نموذج...`; };
  update();
  const calls = models.map(async m => {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 25000);
    try {
      const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: m, question }), signal: ctl.signal });
      const j = await r.json();
      return { model: m, ...j, ms: Date.now() - started };
    } catch { return { model: m, ok: false, error: "الوقت خلص أو الاتصال انقطع." }; }
    finally { clearTimeout(to); done++; update(); }
  });
  const timeout = new Promise(res => setTimeout(() => res("budget"), budgetMs));
  const settled = await Promise.race([Promise.allSettled(calls).then(r => r.map(x => x.value || x.reason)), timeout]);
  const out = Array.isArray(settled) ? settled : await Promise.allSettled(calls).then(r => r.map(x => x.value || x.reason));
  return { level: L, asked: models.length, cap: L.cap, results: out, elapsedSec: Math.round((Date.now() - started) / 1000) };
}
function modelName(id) {
  const w = (MODELS && MODELS.working || []).find(x => x.id === id);
  return w ? w.name + " (" + w.provider + ")" : id;
}
function renderAIResult(question, res, official) {
  const ok = res.results.filter(r => r.ok);
  const fail = res.results.filter(r => !r.ok);
  let best = 0;
  if (ok.length >= 2) {
    for (let i = 0; i < ok.length; i++) for (let j = i + 1; j < ok.length; j++) best = Math.max(best, jaccard(ok[i].answer, ok[j].answer));
  }
  const modelsAgree = ok.length >= 2 && best >= 0.45;
  const disagreeBanner = ok.length >= 2 && !modelsAgree
    ? `<p style="background:var(--redbg);border-radius:10px;padding:10px"><b>⚠️ النماذج اختلفت في الإجابة — مفيش إجابة مؤكدة هنا.</b> متعتمدش على رد واحد؛ راجع كتابك أو اسأل مدرسك.</p>` : "";
  const singleNote = ok.length === 1
    ? `<p style="background:#FDF3D7;border-radius:10px;padding:10px"><b>نموذج واحد بس اللي جاوب</b> — الإجابة دي مش متأكدة، لأن مفيش نموذج تاني يأكدها.</p>` : "";
  const agreeNote = modelsAgree
    ? `<p>النماذج اللي جاوبت متفقة على أغلب المضمون (تشابه نصي ${Math.round(best * 100)}%).</p>` : "";
  const officialDisagree = official ? ok.filter(r => !agreesWithOfficial(r.answer, official)) : [];
  const officialWarn = official && officialDisagree.length
    ? `<p style="background:var(--redbg);border-radius:10px;padding:10px"><b>⚠️ ${officialDisagree.length} من النماذج قال إجابة مختلفة عن نموذج الإجابة الرسمي</b> — اعتمد الإجابة الرسمية اللي فوق، ومتعتمدش على ردودهم دي.</p>` : "";
  $("#aiOut").innerHTML = `<div class="card">
    <h3>الخلاصة من مجلس الخبراء</h3>
    ${official ? officialCardHTML(official) : ""}
    <p>سألنا <b>${res.asked}</b> نموذج من أصل <b>${res.cap}</b> في المستوى ده — جاوب فعلاً <b>${ok.length}</b> في ${res.elapsedSec} ثانية. الباقي من الـ ${res.cap} محتاج مفاتيح لسه متركبتش.</p>
    ${disagreeBanner}${singleNote}${agreeNote}${officialWarn}
    <p class="muted">الاتفاق لوحده مش دليل صحة — راجع كتابك أو اسأل مدرسك لو شاكك.</p>
    ${ok.map(r => {
      const badge = official ? (agreesWithOfficial(r.answer, official) ? `<span class="pill">متفق مع الإجابة الرسمية</span>` : `<span class="pill red">مختلف عن الإجابة الرسمية</span>`) : (!modelsAgree && ok.length >= 2 ? `<span class="pill amber">غير مؤكدة</span>` : "");
      return `<div class="ans-card"><div class="who">${esc(modelName(r.model))} — ${(r.ms / 1000).toFixed(1)} ث ${badge}</div><div style="white-space:pre-wrap">${esc(r.answer)}</div></div>`;
    }).join("")}
    ${fail.map(r => `<div class="ans-card"><div class="who">${esc(modelName(r.model))}</div><p class="muted">الموديل ده مش متاح دلوقتي: ${esc(r.error || "جرّب تاني")}</p></div>`).join("")}
  </div>`;
  $("#aiProgress").textContent = "";
}
// الإجابة الرسمية من بنك الأسئلة (لو السؤال موجود فيه) — من السيرفر، من نموذج الإجابة الرسمي بس.
async function getOfficial(question) {
  try {
    const r = await fetch("/api/official", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question }) });
    const j = await r.json();
    return j.matched ? j : null;
  } catch { return null; }
}
function officialCardHTML(o) {
  return `<div class="ans-card" style="border:2px solid var(--green);background:var(--greenbg)">
    <div class="who">✅ الإجابة الرسمية — من نموذج الإجابة (سؤال ${o.id}${o.page ? ` — ص ${o.page}` : ""})</div>
    <p><b>السؤال:</b> ${esc(o.question)}</p>
    <p><b>الإجابة الصح:</b> ${LETTERS[o.correctIndex]}) ${esc(o.correctText)}</p>
    <p><b>الشرح:</b> ${esc(o.explanation)}</p>
    <p class="muted" style="font-size:13px">المصدر: ${esc(o.source)} — دي الإجابة المعتمدة، وأي رد مختلف عنها من النماذج متعتمدش عليه.</p>
  </div>`;
}
function normAr(s) {
  return String(s || "")
    .replace(/[ًٌٍَُِّْٰٕٖٜٟٓٔٗ٘ٙٚٛٝٞـ]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ").trim();
}
function agreesWithOfficial(answerText, official) {
  const na = normAr(answerText), nc = normAr(official.correctText);
  if (!na || !nc) return false;
  if (nc.length >= 3 && na.includes(nc)) return true;
  const cw = wordSet(official.correctText);
  if (!cw.size) return false;
  const aw = wordSet(answerText);
  let hit = 0; cw.forEach(w => { if (aw.has(w)) hit++; });
  return hit / cw.size >= 0.6;
}
async function askAI() {
  const q = $("#aiQ").value.trim();
  if (!q) { toast("اكتب سؤالك الأول."); return; }
  if (!MODELS) { toast("لسه بنجهز النماذج... جرّب تاني بعد ثواني."); return; }
  const btn = $("#askBtn"); btn.disabled = true;
  $("#aiOut").innerHTML = `<div class="card"><p>بنسأل النماذج كلها في نفس اللحظة...</p></div>`;
  try {
    const [res, official] = await Promise.all([askModels(q, selectedLevel), getOfficial(q)]);
    renderAIResult(q, res, official);
  } catch (e) { $("#aiOut").innerHTML = `<div class="card"><p>حصلت مشكلة: ${esc(e.message || "")} — جرّب تاني.</p></div>`; }
  btn.disabled = false;
}

// ---------- حل من صورة ----------
// قراءة نص صورة: vision أولاً (Gemini من السيرفر)، وبعدين OCR احتياطي من
// الجهاز موسوم بصراحة إنه مش دقيق. نفس التدفق اللي في assistant.js —
// بنستخدم NebrasAI.readImageText لو موجود، وإلا نسخة محلية بنفس السلوك.
async function visionReadLocal(dataUrl) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(String(dataUrl || ""));
  if (!m) return { ok: false, error: "الصورة مش بصيغة مظبوطة." };
  try {
    const r = await fetch("/api/ask", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "image", model: "gemini:gemini-3.5-flash-lite", image: { mime: m[1], data: m[2] }, readOnly: true })
    });
    const j = await r.json().catch(() => ({}));
    if (j && j.ok && j.mode === "vision-read" && typeof j.extractedText === "string" && j.extractedText.trim())
      return { ok: true, text: j.extractedText.trim() };
    return { ok: false, error: (j && j.error) || "خدمة قراءة الصور مش متاحة دلوقتي." };
  } catch { return { ok: false, error: "الاتصال انقطع أثناء قراءة الصورة." }; }
}
async function readPhotoText(file, dataUrl) {
  if (window.NebrasAI && typeof NebrasAI.readImageText === "function") {
    return NebrasAI.readImageText(file, dataUrl);
  }
  const v = await visionReadLocal(dataUrl);
  if (v.ok) return { text: v.text, source: "vision", note: "النص اتقرا من الصورة بالذكاء الاصطناعي — راجعه وصحّحه لو فيه غلط قبل ما تسأل النماذج." };
  try {
    const { data } = await Tesseract.recognize(file, "ara+eng");
    const text = (data.text || "").trim();
    if (text) return { text, source: "ocr", note: "قراءة احتياطية من جهازك — ممكن تكون مش دقيقة، راجعها كويس قبل الإرسال. (قراءة الصور بالذكاء الاصطناعي مش متاحة دلوقتي: " + v.error + ")" };
  } catch {}
  return { text: "", source: "none", note: "مقدرناش نقرا الصورة — " + v.error + " والقارئ الاحتياطي فشل كمان. اكتب نص السؤال يدوياً." };
}
function fileToDataURLLocal(file) {
  return new Promise((res, rej) => {
    const rd = new FileReader();
    rd.onload = () => res(rd.result);
    rd.onerror = () => rej(new Error("read"));
    rd.readAsDataURL(file);
  });
}
function setOcrSource(note) { const el = $("#ocrSource"); if (el) el.textContent = note || ""; }
on("#photoInput", "change", async e => {
  const f = e.target.files[0]; if (!f) return;
  let dataUrl = "";
  try { dataUrl = await fileToDataURLLocal(f); } catch { dataUrl = URL.createObjectURL(f); }
  $("#photoPreview").innerHTML = `<img class="demo" src="${dataUrl}" alt="صورة السؤال"><p class="muted">بنقرا النص من الصورة...</p>`;
  $("#ocrBox").style.display = "none";
  setOcrSource("");
  const res = await readPhotoText(f, dataUrl);
  $("#ocrText").value = res.text;
  if (res.text) $("#ocrBox").style.display = "block";
  const note = $("#photoPreview").querySelector(".muted");
  if (note) note.textContent = res.note;
  setOcrSource(res.text ? res.note : "");
});
async function solvePhoto(level) {
  const text = $("#ocrText").value.trim();
  if (!text) { toast("مفيش نص — ارفع صورة الأول أو اكتب السؤال."); return; }
  if (!MODELS) { toast("لسه بنجهز النماذج..."); return; }
  $("#photoOut").innerHTML = `<div class="card"><p>بنسأل النماذج عن السؤال ده...</p></div>`;
  const [res, official] = await Promise.all([
    askModels("حل السؤال ده خطوة بخطوة بالعربي المصري، واشرح كل خطوة ليه: " + text, level),
    getOfficial(text)
  ]);
  const ok = res.results.filter(r => r.ok);
  $("#photoOut").innerHTML = `<div class="card"><h3>الحل من النماذج</h3>
    ${official ? officialCardHTML(official) : ""}
    <p class="muted">سألنا ${res.asked} نموذج — جاوب ${ok.length}.</p>
    ${ok.map(r => {
      const badge = official ? (agreesWithOfficial(r.answer, official) ? `<span class="pill">متفق مع الإجابة الرسمية</span>` : `<span class="pill red">مختلف عن الإجابة الرسمية</span>`) : "";
      return `<div class="ans-card"><div class="who">${esc(modelName(r.model))} ${badge}</div><div style="white-space:pre-wrap">${esc(r.answer)}</div></div>`;
    }).join("") || "<p>مفيش نموذج جاوب دلوقتي — جرّب تاني.</p>"}</div>`;
}
async function verifyDemo() {
  if (!MODELS) { toast("لسه بنجهز النماذج..."); return; }
  $("#demoOut").innerHTML = `<p class="muted">بنقرا المثال من الصورة الأول...</p>`;
  let extracted = "", readNote = "";
  readNote = "المثال مكتوب كنص تحت — مفيش صورة نقراها.";
  const head = extracted
    ? `<div class="ans-card"><div class="who">النص اللي اتقرا من صورة المثال</div><div style="white-space:pre-wrap">${esc(extracted)}</div><p class="muted" style="font-size:13px">${esc(readNote)}</p></div>`
    : `<p class="muted">${esc(readNote)}</p>`;
  const q = "اتأكد من الحل ده خطوة بخطوة وقول صح ولا فيه غلط، بالأرقام: سرعة تفاعل أولية r=5 عند 20 درجة. القاعدة: كل زيادة 10 درجات بتضاعف السرعة. الحل بيقول: عند 30 درجة السرعة 10، وعند 60 درجة السرعة 80، ولو رجعت 20 درجة السرعة 5. صح ولا غلط؟ وليه؟"
    + (extracted ? "\nالنص المقروء من صورة المثال: " + extracted : "");
  $("#demoOut").innerHTML = head + `<p class="muted">بنتأكد من الحل مع النماذج...</p>`;
  const res = await askModels(q, "compare");
  const ok = res.results.filter(r => r.ok);
  $("#demoOut").innerHTML = head + (ok.map(r => `<div class="ans-card"><div class="who">${esc(modelName(r.model))}</div><div style="white-space:pre-wrap">${esc(r.answer)}</div></div>`).join("") || "<p>مفيش نموذج جاوب دلوقتي.</p>");
}

// ---------- مكتبتي ----------
on("#libInput", "change", async e => {
  const f = e.target.files[0]; if (!f) return;
  const out = $("#libOut");
  out.innerHTML = `<div class="card"><p>بنستخرج النص من الملف على جهازك...</p></div>`;
  let text = "";
  try {
    if (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")) {
      const buf = await f.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
      const parts = [];
      for (let i = 1; i <= Math.min(pdf.numPages, 6); i++) {
        const page = await pdf.getPage(i);
        const tc = await page.getTextContent();
        parts.push(tc.items.map(it => it.str).join(" "));
      }
      text = parts.join("\n").slice(0, 15000);
    } else {
      const { data } = await Tesseract.recognize(f, "ara+eng");
      text = (data.text || "").trim().slice(0, 15000);
    }
  } catch { out.innerHTML = `<div class="card"><p>مقدرناش نقرا الملف ده — جرّب ملف تاني.</p></div>`; return; }
  if (!text.trim()) { out.innerHTML = `<div class="card"><p>الملف مفيهوش نص واضح نقدر نقراه.</p></div>`; return; }
  store.set("lib_text", text);
  out.innerHTML = `<div class="card"><h3>النص المستخرج من «${esc(f.name)}»</h3>
    <div style="max-height:220px;overflow:auto;background:var(--bg);border-radius:12px;padding:12px;white-space:pre-wrap">${esc(text.slice(0, 3000))}</div>
    <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap"><button class="btn" onclick="generateExamFromText()">حوّل الملف لامتحان</button></div>
    <div id="genOut" style="margin-top:12px"></div></div>`;
});
async function generateExamFromText() {
  const text = store.get("lib_text", "");
  if (!text) { toast("ارفع ملف الأول."); return; }
  const go = $("#genOut");
  go.innerHTML = `<p class="muted">بنولّد أسئلة من الملف...</p>`;
  try {
    const prompt = "من النص ده ولّد 8 أسئلة اختيار من متعدد بالعربي المصري لتالتة ثانوي. رد بـ JSON بس، من غير أي كلام تاني: [{\"q\":\"...\",\"choices\":[\"...\",\"...\",\"...\",\"...\"],\"correct\":0,\"explanation\":\"...\"}] — النص: " + text.slice(0, 6000);
    const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "groq:qwen/qwen3.8-27b", question: prompt }) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || "الموديل مش متاح");
    const m = j.answer.match(/\[[\s\S]*\]/);
    const qs = JSON.parse(m ? m[0] : j.answer);
    const valid = qs.filter(x => x.q && Array.isArray(x.choices) && x.choices.length === 4 && typeof x.correct === "number");
    if (!valid.length) throw new Error("الموديل رجّع صيغة مش مظبوطة");
    const set = valid.map((x, i) => ({ id: "g" + (i + 1), type: "اختيار", topic: "من ملفك", page: 0, q: x.q, choices: x.choices, correct: x.correct, explanation: x.explanation || "" }));
    store.set("gen_exam", set);
    go.innerHTML = `<p>تمام! ولّدنا ${set.length} أسئلة من الملف.</p><button class="btn" onclick="startGeneratedExam()">ابدأ امتحان الملف ده</button>`;
  } catch (e) { go.innerHTML = `<p>مقدرناش نولّد أسئلة دلوقتي (${esc(e.message || "")}) — جرّب تاني بعد شوية.</p>`; }
}
let genExam = null;
function startGeneratedExam() {
  const set = store.get("gen_exam", []);
  if (!set.length) { toast("مفيش امتحان مولّد — حوّل ملف الأول."); return; }
  genExam = { qs: set, answers: {}, idx: 0, startedAt: Date.now() };
  renderGenExam();
  document.getElementById("libOut").scrollIntoView({ behavior: "smooth" });
}
function renderGenExam() {
  const q = genExam.qs[genExam.idx], total = genExam.qs.length;
  $("#libOut").innerHTML = `<div class="card"><h3>امتحان من ملفك — سؤال ${genExam.idx + 1} من ${total}</h3>
    <p style="font-size:18px"${dirOf(q.q)}>${esc(q.q)}</p>
    ${q.choices.map((c, i) => `<button class="choice ${genExam.answers[q.id] === i ? "sel" : ""}" onclick="genAnswer('${q.id}',${i})">${LETTERS[i]}) ${esc(c)}</button>`).join("")}
    <div style="display:flex;gap:10px;margin-top:12px"><button class="btn ghost" ${genExam.idx === 0 ? "disabled" : ""} onclick="genGo(-1)">السابق</button>
    <button class="btn" ${genExam.idx === total - 1 ? "disabled" : ""} onclick="genGo(1)">التالي</button>
    <button class="btn amber" style="margin-inline-start:auto" onclick="genSubmit()">سلّم</button></div></div>`;
}
function genAnswer(id, i) { genExam.answers[id] = i; renderGenExam(); }
function genGo(d) { genExam.idx = Math.max(0, Math.min(genExam.qs.length - 1, genExam.idx + d)); renderGenExam(); }
function genSubmit() {
  let right = 0;
  const review = genExam.qs.map(q => {
    const mine = genExam.answers[q.id];
    const ok = mine === q.correct; if (ok) right++;
    return { ...q, yourAnswer: mine ?? null, ok };
  });
  $("#libOut").innerHTML = `<div class="card"><h3>نتيجتك: ${right}/${genExam.qs.length}</h3>
    ${review.map(x => `<div class="ans-card"><p><b${dirOf(x.q)}>${esc(x.q)}</b> — ${x.ok ? "صح" : "غلط"}</p>
    ${x.choices.map((c, i) => `<button class="choice ${i === x.correct ? "right" : i === x.yourAnswer ? "wrong" : ""}" disabled>${LETTERS[i]}) ${esc(c)}</button>`).join("")}
    <p><b>الشرح:</b> ${esc(x.explanation || "")}</p></div>`).join("")}</div>`;
  genExam = null;
}

// ---------- تحليلي وخطتي ----------
function renderAnalytics() {
  const at = attempts();
  const el = $("#analyticsBody");
  if (!at.length) { el.innerHTML = `<p><b>لسه ممتحنتش ولا امتحان.</b> أول ما تحل امتحان هنعرض لك دقتك في كل موضوع وغلطاتك المتكررة هنا.</p>`; return; }
  const topics = {};
  at.forEach(a => (a.topics || []).forEach(t => {
    topics[t.topic] = topics[t.topic] || { c: 0, t: 0 };
    topics[t.topic].t++; if (t.state === "correct") topics[t.topic].c++;
  }));
  const wrongCount = {};
  at.forEach(a => (a.wrongIds || []).forEach(id => wrongCount[id] = (wrongCount[id] || 0) + 1));
  const repeated = Object.entries(wrongCount).filter(([, n]) => n >= 2).map(([id]) => Number(id));
  el.innerHTML = `<h3>دقتك في كل موضوع</h3>
    ${Object.entries(topics).map(([t, v]) => { const p = Math.round(v.c / v.t * 100); return `<p>${esc(t)} — ${v.c}/${v.t} (${p}%)</p><div class="progress"><i style="width:${p}%"></i></div>`; }).join("")}
    <h3 style="margin-top:16px">غلطاتك المتكررة</h3>
    ${repeated.length ? repeated.map(id => { const q = QUESTIONS.find(x => x.id === id); return `<p>س${id} — ${esc(q ? q.q.slice(0, 80) : "")}... (غلطت فيه ${wrongCount[id]} مرات)</p>`; }).join("") : "<p>مفيش غلطة اتكررت — كويس!</p>"}
    <h3 style="margin-top:16px">تطورك</h3>
    ${at.map((a, i) => `<p>محاولة ${i + 1}: <bdi dir="ltr">${a.percentage}%</bdi> (<bdi dir="ltr">${a.correctCount}/${a.totalQuestions}</bdi>) — ${fmtDate(a.date || a.submittedAt)}</p>`).join("")}`;
}
function renderPlan() {
  const at = attempts();
  const el = $("#planBody");
  const topics = {};
  at.forEach(a => (a.topics || []).forEach(t => {
    topics[t.topic] = topics[t.topic] || { c: 0, t: 0 };
    topics[t.topic].t++; if (t.state === "correct") topics[t.topic].c++;
  }));
  const weak = Object.entries(topics).filter(([, v]) => v.c / v.t < 0.6).map(([t]) => t);
  const done = store.get("plan_done", {});
  const groups = [
    {
      id: "start", title: "١ · ابدأ من هنا", items: at.length ? [] : [{ id: "first", text: "حل أول امتحان — 10 أسئلة سريعة عشان نعرف مستواك" }]
    },
    {
      id: "weak", title: "٢ · راجع ضعفك",
      items: weak.map(t => ({ id: "w:" + t, text: "راجع موضوع «" + t + "» وحل أسئلته تاني" }))
    },
    {
      id: "curriculum", title: "٣ · كمّل المنهج",
      // مفيش أبواب مكتوبة بالإيد: بنعرض بس اللي عنده أسئلة فعلاً في البنك
      items: [...new Set(QUESTIONS.map(q => q.topic).filter(Boolean))]
        .filter(t => !Object.keys(topics).includes(t))
        .slice(0, 6)
        .map(t => ({ id: "t:" + t, text: "ذاكر «" + t + "» — فيه " + QUESTIONS.filter(q => q.topic === t).length + " سؤال في البنك" }))
    },
    {
      id: "practice", title: "٤ · امتحانات وتدريب",
      items: [
        { id: "exam", text: "حل امتحان كامل من امتحانات المنهج" },
        { id: "photo", text: "جرّب حل سؤال من صورة" }
      ]
    }
  ];
  const shown = groups.filter(g => g.items.length);
  el.innerHTML = shown.length ? shown.map(g => `<div class="card plan-group"><h3>${esc(g.title)}</h3>` +
    g.items.map(it => `<label><input type="checkbox" ${done[it.id] ? "checked" : ""} onchange="togglePlan('${esc(it.id)}',this.checked)"> <span>${esc(it.text)}</span></label>`).join("") +
    `</div>`).join("") : "<p>مفيش عناصر — انت خلصت كل حاجة!</p>";
}
function togglePlan(id, v) { const d = store.get("plan_done", {}); d[id] = v; store.set("plan_done", d); }

// ---------- سجل النماذج ----------
let regShown = 50;
function renderRegTiles() {
  if (!MODELS) return;
  const c = MODELS.counts;
  $("#regTiles").innerHTML = `
    <div class="stat"><b>${MODELS.total}</b><span>إجمالي النماذج</span></div>
    <div class="stat"><b>${c["شغال في المساعد"] || 0}</b><span>شغال في المساعد</span></div>
    <div class="stat"><b>${c["متصل في السجل"] || 0}</b><span>متصل في السجل</span></div>
    <div class="stat"><b>${c["محتاج مفتاح"] || 0}</b><span>محتاج مفتاح</span></div>
    <div class="stat"><b>${c["في الكتالوج"] || 0}</b><span>في الكتالوج</span></div>`;
  const prov = $("#regProvider");
  if (prov.options.length <= 1) [...new Set(MODELS.models.map(m => m.provider))].forEach(p => { const o = document.createElement("option"); o.textContent = p; prov.appendChild(o); });
}
function filteredModels() {
  if (!MODELS) return [];
  const q = ($("#regSearch").value || "").trim().toLowerCase();
  const p = $("#regProvider").value, s = $("#regStatus").value;
  return MODELS.models.filter(m => (!p || m.provider === p) && (!s || m.status === s) && (!q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)));
}
function renderRegistry() {
  const list = filteredModels();
  const show = list.slice(0, regShown);
  $("#regTable").innerHTML = `<p class="muted">عارض ${show.length} من ${list.length} نموذج (الإجمالي في السجل: ${MODELS ? MODELS.total : "—"}).</p>
  <table><tr><th>#</th><th>الموديل</th><th>الشركة</th><th>الحالة</th></tr>
  ${show.map((m, i) => `<tr><td>${i + 1}</td><td style="direction:ltr;text-align:left">${esc(m.id)}</td><td>${esc(m.provider)}</td><td><span class="pill ${m.status === "شغال في المساعد" ? "" : m.status === "محتاج مفتاح" ? "amber" : "grey"}">${esc(m.status)}</span></td></tr>`).join("")}</table>`;
  $("#regMore").style.display = list.length > regShown ? "" : "none";
}
function regShowMore() { regShown += 50; renderRegistry(); }
function regShowAll() { regShown = filteredModels().length; renderRegistry(); }
["regSearch", "regProvider", "regStatus"].forEach(id => $("#" + id).addEventListener("input", () => { regShown = 50; renderRegistry(); }));

// ---------- الإعدادات ----------
function renderSettings() {
  const b = store.get("branch", null);
  $("#setBranch").textContent = b || "لسه مخترتش";
  $("#setModels").innerHTML = MODELS
    ? `النماذج الشغالة فعلاً دلوقتي (${MODELS.working.length}): ${MODELS.working.map(w => esc(w.name)).join("، ")}.`
    : "لسه بنجيب حالة النماذج...";
}
function clearMyData() {
  const msg = "هتمسح كل بياناتك من جهازك (محاولاتك وخطتك)؟";
  const wipe = () => {
    Object.keys(localStorage).filter(k => k.startsWith("nbrs_")).forEach(k => localStorage.removeItem(k));
    renderHome(); renderSubjects(); renderAttempts(); toast("تمام، مسحنا بياناتك من جهازك.");
  };
  if (window.NibrasUI) {
    NibrasUI.confirm(msg, { title: "مسح بياناتك", ok: "امسح" }).then(ok => { if (ok) wipe(); });
    return;
  }
  if (confirm(msg)) wipe();
}

// ---------- تشغيل ----------
if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
(async function init() {
  await loadQuestions();
  // Migrate-on-read write-back: legacy attempts are normalized once (wrong
  // number -> wrongCount, etc.) so every later read is already canonical.
  try { store.set("attempts", attempts()); } catch {}
  // كل رسمة لوحدها: قسم ناقص ما يكسرش الصفحة كلها
  [renderHome, renderSubjects, renderBank, renderAttempts, resumeExam].forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
  loadModels();
})();

// أول تحميل: خريطة «أذاكر إيه دلوقتي» ووضعك لازم يترسموا على طول
(function bootHomeCards() {
  const run = () => { try { renderHome(); renderStudyNow(); } catch (e) { /* الشاشة بتترسم عند فتح التاب */ } };
  if (typeof document === "undefined") return;
  if (document.readyState === "loading" && typeof document.addEventListener === "function") document.addEventListener("DOMContentLoaded", run);
  else run();
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("load", run);
})();
