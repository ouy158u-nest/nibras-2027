// نبراس — منطق الموقع العام (الواجهة بس؛ التصحيح والذكاء الاصطناعي على السيرفر)
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const LETTERS = ["أ", "ب", "ج", "د"];
const store = {
  get(k, d) { try { const v = localStorage.getItem("nbrs_" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("nbrs_" + k, JSON.stringify(v)); } catch {} }
};
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.style.display = "block"; setTimeout(() => t.style.display = "none", 2600); }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

let QUESTIONS = [];
let MODELS = null;

function goTab(name) {
  $$("nav.tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  $$("section.tab").forEach(s => s.classList.toggle("active", s.id === "tab-" + name));
  window.scrollTo({ top: 0 });
  if (name === "analytics") renderAnalytics();
  if (name === "plan") renderPlan();
  if (name === "registry") renderRegistry();
  if (name === "settings") renderSettings();
}
$("#nav").addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (b) goTab(b.dataset.tab); });

// ---------- بيانات ----------
async function loadQuestions() {
  try {
    const r = await fetch("/questions.json");
    const d = await r.json();
    QUESTIONS = Array.isArray(d.questions) ? d.questions : [];
  } catch { QUESTIONS = []; }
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
    return;
  }
  const last = at[at.length - 1];
  const avg = Math.round(at.reduce((s, a) => s + a.percentage, 0) / at.length * 10) / 10;
  const right = at.reduce((s, a) => s + a.correctCount, 0);
  el.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">
    <div class="stat"><b>${at.length}</b><span>امتحان اتحل</span></div>
    <div class="stat"><b>${avg}%</b><span>متوسط الدقة</span></div>
    <div class="stat"><b>${right}</b><span>سؤال اتجاوب صح</span></div>
    <div class="stat"><b>${last.percentage}%</b><span>آخر نتيجة</span></div></div>
    <p class="muted">آخر امتحان: ${esc(last.kind)} — ${last.correctCount}/${last.totalQuestions} صح (${last.percentage}%).</p>`;
}

// ---------- المواد ----------
const SUBJECTS = {
  "علمي علوم": ["كيمياء", "فيزياء", "أحياء", "جيولوجيا", "لغة عربية", "لغة إنجليزية", "لغة أجنبية ثانية"],
  "علمي رياضة": ["كيمياء", "فيزياء", "رياضيات بحتة", "رياضيات تطبيقية", "لغة عربية", "لغة إنجليزية", "لغة أجنبية ثانية"],
  "أدبي": ["تاريخ", "جغرافيا", "علم نفس واجتماع", "فلسفة ومنطق", "لغة عربية", "لغة إنجليزية", "لغة أجنبية ثانية"]
};
const CHEM_CHAPTERS = ["الباب الأول: العناصر الانتقالية", "الباب الثاني: التحليل الكيميائي", "الباب الثالث: الاتزان الكيميائي", "الباب الرابع: الكيمياء الكهربية", "الباب الخامس: الكيمياء العضوية"];
function renderSubjects() {
  const branch = store.get("branch", null);
  $("#branchNow").innerHTML = branch ? `شعبتك الحالية: <b>${esc(branch)}</b>` : "لسه مخترتش شعبة — اختار واحدة فوق.";
  $$("#branchBtns button").forEach(b => b.className = "btn " + (b.dataset.branch === branch ? "" : "ghost"));
  const grid = $("#subjectsGrid");
  if (!branch) { grid.innerHTML = `<div class="card"><p>اختار شعبتك الأول عشان نعرض موادك.</p></div>`; return; }
  grid.innerHTML = SUBJECTS[branch].map(s => {
    if (s === "كيمياء") return `<div class="card"><h3>كيمياء</h3>
      <p><span class="pill">فيها محتوى حقيقي</span></p>
      <p class="muted">الباب الثاني: التحليل الكيميائي — امتحان 60 سؤال + ملخص سرعة التفاعل.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" onclick="startExam('full')">ابدأ امتحان الباب الثاني</button><button class="btn small ghost" onclick="goTab('bank')">بنك الأسئلة</button></div></div>`;
    return `<div class="card"><h3>${esc(s)}</h3><p><span class="pill grey">لسه مفيش أسئلة هنا</span></p><p class="muted">ارفع ملف للمادة دي من مكتبتك وهنحوّله لأسئلة وامتحانات.</p><button class="btn small ghost" onclick="goTab('library')">ارفع ملف</button></div>`;
  }).join("");
}
$("#branchBtns").addEventListener("click", e => {
  const b = e.target.closest("button[data-branch]"); if (!b) return;
  store.set("branch", b.dataset.branch); renderSubjects(); renderSettings(); toast("تمام، شعبتك بقت " + b.dataset.branch);
});

// ---------- بنك الأسئلة ----------
function renderBank() {
  const q = ($("#bankSearch").value || "").trim();
  const topic = $("#bankTopic").value, type = $("#bankType").value;
  const topics = [...new Set(QUESTIONS.map(x => x.topic))];
  const sel = $("#bankTopic");
  if (sel.options.length <= 1) topics.forEach(t => { const o = document.createElement("option"); o.textContent = t; sel.appendChild(o); });
  const list = QUESTIONS.filter(x =>
    (!topic || x.topic === topic) && (!type || x.type === type) &&
    (!q || x.q.includes(q) || x.choices.some(c => c.includes(q))));
  $("#bankList").innerHTML = list.length ? list.map(x => `<div class="card">
    <p><b>س${x.id}</b> <span class="pill">${esc(x.topic)}</span> <span class="pill amber">${esc(x.type)}</span> <span class="muted">— ص ${x.page} من الملف</span></p>
    <p>${esc(x.q)}</p>
    <ol style="margin:4px 0;padding-inline-start:20px">${x.choices.map(c => `<li>${esc(c)}</li>`).join("")}</ol>
    <p class="muted" style="font-size:13px">الإجابة الصح هتظهر بعد ما تسلّم الامتحان.</p></div>`).join("")
    : `<div class="card"><p>مفيش سؤال مطابق — جرّب كلمة تانية.</p></div>`;
}
["bankSearch", "bankTopic", "bankType"].forEach(id => $("#" + id).addEventListener("input", renderBank));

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
function startExam(kind, count) {
  if (!QUESTIONS.length) { toast("لسه الأسئلة بتتحمل — استنى ثواني وجرّب تاني."); return; }
  let ids, minutes, label;
  if (kind === "full") { ids = QUESTIONS.map(q => q.id); minutes = 90; label = "امتحان كامل — الباب الثاني"; }
  else if (kind === "mistakes") {
    ids = wrongIds();
    if (!ids.length) { toast("لسه مفيش غلطات — حل امتحان الأول وبعدين نراجع غلطاتك."); return; }
    minutes = Math.max(10, ids.length); label = "امتحان من غلطاتي";
  } else {
    ids = [...QUESTIONS.map(q => q.id)].sort(() => Math.random() - 0.5).slice(0, count || 10);
    minutes = Math.max(10, ids.length); label = "امتحان سريع — " + ids.length + " سؤال";
  }
  ids = NebrasGrading.validIdList(ids, QUESTIONS.map(q => q.id));
  if (!ids.length) { toast("مفيش أسئلة صالحة للامتحان ده."); return; }
  const attemptId = NebrasGrading.makeAttemptId();
  exam = { attemptId, examId: kind, kind, label, ids, answers: {}, idx: 0, marked: new Set(), endAt: Date.now() + minutes * 60000, startedAt: Date.now() };
  store.set("exam_progress", { attemptId, examId: kind, kind, label, ids, answers: {}, idx: 0, marked: [], endAt: exam.endAt, startedAt: exam.startedAt });
  $("#resultArea").innerHTML = "";
  renderExam();
  goTab("exams");
  document.getElementById("examArea").scrollIntoView({ behavior: "smooth" });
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
    <h3>سؤال ${exam.idx + 1} من ${total} <span class="pill">${esc(q.topic)}</span> <span class="pill amber">${esc(q.type)}</span> <span class="muted">— ص ${q.page}</span></h3>
    <p style="font-size:18px">${esc(q.q)}</p>
    ${q.choices.map((c, i) => `<button class="choice ${exam.answers[q.id] === i ? "sel" : ""}" onclick="answerQ(${q.id},${i})">${LETTERS[i]}) ${esc(c)}</button>`).join("")}
    <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap">
      <button class="btn ghost" ${exam.idx === 0 ? "disabled" : ""} onclick="examGo(${exam.idx - 1})">السابق</button>
      <button class="btn" ${exam.idx === total - 1 ? "disabled" : ""} onclick="examGo(${exam.idx + 1})">التالي</button>
      <button class="btn amber" style="margin-inline-start:auto" onclick="confirmSubmit()">سلّم الامتحان</button>
    </div>
    <div class="progress" style="margin-top:14px"><i style="width:${Math.round(answered / total * 100)}%"></i></div>
  </div>`;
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
function examGo(i) { if (!exam) return; exam.idx = Math.max(0, Math.min(exam.ids.length - 1, i)); saveProgress(); renderExam(); }
function answerQ(id, i) { exam.answers[id] = i; saveProgress(); renderExam(); }
function toggleMark() { const id = exam.ids[exam.idx]; exam.marked.has(id) ? exam.marked.delete(id) : exam.marked.add(id); saveProgress(); renderExam(); }
function confirmSubmit() {
  const total = exam.ids.length, answered = Object.keys(exam.answers).length;
  if (!confirm(`هتسلّم الامتحان؟ جاوبت ${answered} من ${total} سؤال.`)) return;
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
    renderResult(res, auto);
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
function renderResult(res, auto) {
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
  const mins = Math.floor(durSec / 60);
  $("#resultArea").innerHTML = `<div class="card">
    <h2>نتيجتك ${auto ? "(اتسلّم تلقائي عشان الوقت خلص)" : ""}</h2>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(120px,1fr))">
      <div class="stat"><b>${score}/${total}</b><span>الدرجة</span></div>
      <div class="stat"><b>${percent}%</b><span>النسبة</span></div>
      <div class="stat"><b>${correct}</b><span>صح</span></div>
      <div class="stat"><b>${wrong}</b><span>غلط</span></div>
      <div class="stat"><b>${blank}</b><span>من غير إجابة</span></div>
      <div class="stat"><b>${mins} د</b><span>الوقت</span></div>
    </div>
    <p class="muted">${percent >= 85 ? "ممتاز يا بطل، كمّل كده!" : percent >= 60 ? "كويس، راجع غلطاتك تحت وهتفرق معاك." : "متزعلش — راجع الشرح تحت كل سؤال وارجع جرّب تاني."}</p>
    <h3>مراجعة سؤال سؤال</h3>
    ${review.map(x => `<div class="ans-card" style="border-inline-start:5px solid ${x.state === "correct" ? "var(--green)" : x.state === "wrong" ? "var(--red)" : "#C9C2B4"}">
      <p><b>س${x.id}</b> <span class="pill">${esc(x.topic)}</span> <span class="pill ${x.state === "correct" ? "" : x.state === "wrong" ? "red" : "grey"}">${x.state === "correct" ? "صح" : x.state === "wrong" ? "غلط" : "من غير إجابة"}</span></p>
      <p>${esc(x.q)}</p>
      ${(Array.isArray(x.choices) ? x.choices : []).map((c, i) => `<button class="choice ${i === x.correct ? "right" : i === x.yourAnswer ? "wrong" : ""}" disabled>${LETTERS[i]}) ${esc(c)}</button>`).join("")}
      <p><b>الشرح:</b> ${esc(x.explanation)}</p></div>`).join("")}
  </div>`;
  document.getElementById("resultArea").scrollIntoView({ behavior: "smooth" });
}
function renderAttempts() {
  const at = attempts();
  const el = $("#attemptsList");
  if (!el) return;
  el.innerHTML = at.length ? at.slice().reverse().map(a => `<p>📝 ${esc(a.kind)} — <b>${a.correctCount}/${a.totalQuestions}</b> (${a.percentage}%) — ${fmtDate(a.date || a.submittedAt)}</p>`).join("") : "<p class=\"muted\">لسه ممتحنتش ولا امتحان.</p>";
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
    <div class="who">✅ الإجابة الرسمية — من نموذج الإجابة (سؤال ${o.id} — ص ${o.page})</div>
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
$("#photoInput").addEventListener("change", async e => {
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
  try {
    const r = await fetch("/demo-photo.jpg");
    const blob = await r.blob();
    const dataUrl = await fileToDataURLLocal(blob);
    const res = await readPhotoText(blob, dataUrl);
    extracted = res.text; readNote = res.note;
  } catch { readNote = "مقدرناش نقرا صورة المثال — هنتأكد من الحل المكتوب تحت الصورة."; }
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
$("#libInput").addEventListener("change", async e => {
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
    <p style="font-size:18px">${esc(q.q)}</p>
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
    ${review.map(x => `<div class="ans-card"><p><b>${esc(x.q)}</b> — ${x.ok ? "صح" : "غلط"}</p>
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
    ${at.map((a, i) => `<p>محاولة ${i + 1}: ${a.percentage}% (${a.correctCount}/${a.totalQuestions}) — ${fmtDate(a.date || a.submittedAt)}</p>`).join("")}`;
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
  const items = [
    ...weak.map(t => ({ id: "w:" + t, text: "راجع موضوع «" + t + "» من الباب الثاني وحل أسئلته تاني" })),
    ...CHEM_CHAPTERS.filter(c => !c.includes("الثاني")).map(c => ({ id: "c:" + c, text: "ابدأ مذاكرة " + c + " (لسه مفيش أسئلة جاهزة — ارفع ملف)" })),
    { id: "exam", text: "حل امتحان الباب الثاني الكامل (60 سؤال)" },
    { id: "photo", text: "جرّب حل سؤال من صورة" }
  ];
  if (!at.length) items.unshift({ id: "first", text: "حل أول امتحان — 10 أسئلة سريعة عشان نعرف مستواك" });
  el.innerHTML = items.length ? items.map(it => `<label style="display:block;padding:10px 0;border-bottom:1px solid var(--line)"><input type="checkbox" ${done[it.id] ? "checked" : ""} onchange="togglePlan('${esc(it.id)}',this.checked)" style="width:auto"> ${esc(it.text)}</label>`).join("")
    : "<p>مفيش عناصر — انت خلصت كل حاجة!</p>";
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
  if (!confirm("هتمسح كل بياناتك من جهازك (محاولاتك وخطتك)؟")) return;
  Object.keys(localStorage).filter(k => k.startsWith("nbrs_")).forEach(k => localStorage.removeItem(k));
  renderHome(); renderSubjects(); renderAttempts(); toast("تمام، مسحنا بياناتك من جهازك.");
}

// ---------- تشغيل ----------
if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
(async function init() {
  await loadQuestions();
  // Migrate-on-read write-back: legacy attempts are normalized once (wrong
  // number -> wrongCount, etc.) so every later read is already canonical.
  try { store.set("attempts", attempts()); } catch {}
  renderHome(); renderSubjects(); renderBank(); renderAttempts(); resumeExam();
  loadModels();
})();
