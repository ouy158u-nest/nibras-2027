/* نبراس — المساعد الذكي: مساحة عمل متعددة النماذج (assistant.js)
   - بيتكلم مع /api/models و /api/ask (متعدد النماذج لو متاح، وإلا توزيع على
     مستوى العميل على نفس /api/ask الأحادي — زي askModels في app.js).
   - مفيش أي إجابة متخزنة هنا، ومفيش أي مفتاح: كل النداءات بتروح للسيرفر.
   - بيشتغل حتى لو app.js مش موجود (helpers محلية + فحص دفاعي للـ globals).
   - قراءة الصور (vision-read) مشتركة مع تبويب "حل من صورة" عبر NebrasAI.visionRead. */
(function () {
"use strict";

/* ---------- helpers محلية (مش معتمدة على app.js) ---------- */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const aiStore = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const CHATS_KEY = "nbrs_ai_chats_v1";
const PREFS_KEY = "nbrs_ai_prefs_v1";
const LAT_KEY = "nbrs_ai_latency_v1";
const uid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function toast(msg) {
  if (typeof window.toast === "function") { window.toast(msg); return; }
  const t = $("#toast"); if (!t) return;
  t.textContent = msg; t.style.display = "block";
  setTimeout(() => { t.style.display = "none"; }, 2600);
}
/* تشابه نصي (نسخة محلية؛ بنستخدم نسخة app.js لو موجودة) */
function wordSetLocal(t) {
  return new Set(String(t).replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 2));
}
function jaccardLocal(a, b) {
  const A = wordSetLocal(a), B = wordSetLocal(b);
  let inter = 0; A.forEach(w => { if (B.has(w)) inter++; });
  return inter / Math.max(1, A.size + B.size - inter);
}
const wordSet = (typeof window.wordSet === "function") ? window.wordSet : wordSetLocal;
const jaccard = (typeof window.jaccard === "function") ? window.jaccard : jaccardLocal;

/* ---------- الحالة ---------- */
let REG = null;                 // رد /api/models
// الموديل الأساسي اللي بيرد على الطالب. أقوى موديل متوصل فعلاً على السيرفر
// (Gemini 3.5 Flash). باقي نماذج المستوى بتراجع وراه وبتظهر في تاب «مراجعة النماذج».
const PRIMARY_ID = "gemini:gemini-3.5-flash-lite";
// لو الأساسي فشل، بنجرّب اللي بعده بالترتيب (اتأكدنا منهم حيّاً: ٢.٤ ث و٠.٦ ث و٠.٧ ث)
const PRIMARY_FALLBACKS = ["groq:qwen/qwen3.8-27b", "groq:openai/gpt-oss-20b"];
// توجيه السرعة: سؤال قصير ومباشر → الموديل الأسرع (Qwen، اتقاس ٠.٦ ث)،
// وسؤال محتاج شرح/خطوات → الموديل الأدق (Gemini Flash-Lite، ٢.٤ ث).
function primaryChain() {
  // الجودة قبل السرعة: الموديل الأدق الأول دايمًا، والبدائل بترتيب ثابت.
  return [PRIMARY_ID, ...PRIMARY_FALLBACKS];
}
let currentChatId = null;
let sending = false;
let masterCtl = null;
let lastErrors = {};            // modelId -> آخر رسالة خطأ (في الذاكرة بس)
const state = {
  image: null,                  // {mime, data(base64), dataUrl, name, extractedText, source:"vision"|"ocr"|null}
  listening: false
};
const prefs = Object.assign(
  { level: "compare", mode: "default", theme: "light", selectedModels: null },
  aiStore.get(PREFS_KEY, {})
);
const savePrefs = () => aiStore.set(PREFS_KEY, prefs);

/* ---------- المستويات والأوضاع ---------- */
const UI_LEVELS = [
  { key: "fast",    label: "سريع",   desc: "نموذجين — أسرع إجابة مختصرة" },
  { key: "compare", label: "متوازن", desc: "3 نماذج — مقارنة سريعة (الافتراضي)" },
  { key: "expert",  label: "عميق",   desc: "لحد 7 نماذج + تحقق" },
  { key: "deep100", label: "شامل",   desc: "لحد 100 نموذج — أقل من دقيقتين" },
  { key: "deep300", label: "موسّع",  desc: "لحد 300 نموذج — أقل من 4 دقايق" }
];
const MODES = [
  { key: "default", label: "عادي",             prefix: "" },
  { key: "teacher", label: "معلم",        prefix: "اشرح الدرس ده بالعربي المصري البسيط خطوة بخطوة، مع مثال من الحياة، وبعدين اسألني سؤال تدريبي قصير. الدرس/السؤال: " },
  { key: "solver",  label: "حلّال امتحانات", prefix: "حل السؤال ده خطوة بخطوة بالعربي المصري، واشرح كل خطوة ليه، وفي الآخر قول الإجابة النهائية بوضوح. السؤال: " },
  { key: "image",   label: "حل من صورة",     prefix: "" },
  { key: "examgen", label: "ولّد امتحان",    prefix: "" },
  { key: "revision",label: "مراجعة غلطاتي",  prefix: "" },
  { key: "steps",   label: "خطوة بخطوة",    prefix: "حل خطوة بخطوة بالتفصيل، كل خطوة في سطر لوحدها مع سببها. السؤال: " },
  { key: "socratic",label: "سقراطي",        prefix: "متجاوبش على طول — اسألني سؤال واحد في كل مرة يقودني للإجابة بنفسي، واستنى ردي قبل السؤال اللي بعده. السؤال: " },
  { key: "summary", label: "لخّص",           serverKey: "default", prefix: "لخّص الكلام اللي جاي في ٥ نقاط قصيرة مرقّمة، كل نقطة سطر واحد، وفي الآخر سطر «الإجابة النهائية:» فيه أهم فكرة. النص: " },
  { key: "simpler", label: "اشرح أبسط",      serverKey: "teacher", prefix: "اشرح الفكرة دي أبسط ما يمكن، بجملة واحدة الأول، وبعدين مثال من الحياة اليومية، من غير أي مصطلحات معقدة. الفكرة: " }
];
const modeOf = k => MODES.find(m => m.key === k) || MODES[0];
const levelOf = k => UI_LEVELS.find(l => l.key === k) || UI_LEVELS[1];

/* ---------- قراءة الصور (vision-first) — مشتركة مع تبويب الصور ---------- */
function dataUrlParts(dataUrl) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(String(dataUrl || ""));
  return m ? { mime: m[1], data: m[2] } : null;
}
async function visionRead(image, signal) {
  // image: {mime, data} — data base64 من غير بادئة data:
  // أو dataUrl كاملة. بيرجع {ok, text, model} أو {ok:false, error}.
  let payload = image;
  if (typeof image === "string") {
    const p = dataUrlParts(image);
    if (!p) return { ok: false, error: "الصورة مش بصيغة مظبوطة." };
    payload = p;
  }
  try {
    const r = await fetch("/api/ask", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "image", model: "gemini:gemini-3.5-flash-lite", image: payload, readOnly: true }),
      signal
    });
    const j = await r.json().catch(() => ({}));
    if (j && j.ok && j.mode === "vision-read" && typeof j.extractedText === "string" && j.extractedText.trim()) {
      return { ok: true, text: j.extractedText.trim(), model: j.model || "gemini:gemini-3.5-flash-lite" };
    }
    return { ok: false, error: (j && j.error) || "خدمة قراءة الصور مش متاحة دلوقتي." };
  } catch (e) {
    if (e && e.name === "AbortError") return { ok: false, error: "اتوقف الطلب." };
    return { ok: false, error: "الاتصال انقطع أثناء قراءة الصورة." };
  }
}
async function ocrFallback(file) {
  // Tesseract على الجهاز — احتياطي بس، ولازم يتوسم إنه مش دقيق.
  if (typeof window.Tesseract === "undefined") return { ok: false, error: "مفيش قارئ احتياطي متاح على جهازك." };
  try {
    const { data } = await window.Tesseract.recognize(file, "ara+eng");
    const text = (data.text || "").trim();
    if (!text) return { ok: false, error: "القارئ الاحتياطي مطلّعش نص واضح من الصورة." };
    return { ok: true, text };
  } catch {
    return { ok: false, error: "القارئ الاحتياطي فشل في قراءة الصورة." };
  }
}
/* قراءة نص صورة بأي طريقة متاحة: vision أولاً، وبعدين OCR احتياطي موسوم.
   بيرجع {text, source:"vision"|"ocr", note} — ولو فشل الاتنين text فاضي. */
async function readImageText(file, dataUrl, signal) {
  const v = await visionRead(dataUrl, signal);
  if (v.ok) return {
    text: v.text, source: "vision",
    note: "النص اتقرا من الصورة بالذكاء الاصطناعي — راجعه وصحّحه لو فيه غلط قبل ما تسأل النماذج."
  };
  const o = await ocrFallback(file);
  if (o.ok) return {
    text: o.text, source: "ocr",
    note: "قراءة احتياطية من جهازك — ممكن تكون مش دقيقة، راجعها كويس قبل الإرسال. (قراءة الصور بالذكاء الاصطناعي مش متاحة دلوقتي: " + v.error + ")"
  };
  return { text: "", source: "none", note: "مقدرناش نقرا الصورة — " + v.error + " والقارئ الاحتياطي فشل كمان. اكتب نص السؤال يدوياً." };
}
function fileToDataURL(file) {
  return new Promise((res, rej) => {
    const rd = new FileReader();
    rd.onload = () => res(rd.result);
    rd.onerror = () => rej(new Error("مقدرناش نقرا الملف."));
    rd.readAsDataURL(file);
  });
}

/* ---------- النماذج والسجل ---------- */
async function loadModels() {
  try {
    const r = await fetch("/api/models");
    REG = await r.json();
  } catch { REG = null; }
  renderStatus(); renderModelPicker(); renderLevelPicker(); renderCountNote(); renderAdmin();
}
const workingList = () => (REG && Array.isArray(REG.working)) ? REG.working : [];
// أسماء مقروءة للموديلات الشغالة — بتشتغل حتى لو /api/models لسه مجاش.
const MODEL_NAMES = {
  "gemini:gemini-3.5-flash": "Gemini 3.5 Flash",
  "gemini:gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
  "groq:qwen/qwen3.8-27b": "Qwen 3.8 27B",
  "groq:openai/gpt-oss-20b": "GPT-OSS 20B",
  "groq:allam-2-7b": "Allam 2 7B"
};
const modelShort = id => {
  const w = workingList().find(x => x.id === id);
  return w ? w.name : (MODEL_NAMES[id] || String(id || ""));
};
const modelDisplay = id => {
  const w = workingList().find(x => x.id === id);
  return w ? w.name + " (" + w.provider + ")" : (MODEL_NAMES[id] || id);
};
const modelIsVision = id => {
  // قدرة الرؤية من السجل الحقيقي (capabilities) لو متاح، وإلا من حقل vision
  // في قايمة الشغالين، وإلا من بادئة المزود كتخمين أخير.
  if (REG && Array.isArray(REG.capabilities)) {
    const c = REG.capabilities.find(x => x.id === id);
    if (c) return !!c.vision;
  }
  const w = workingList().find(x => x.id === id);
  if (w && typeof w.vision === "boolean") return w.vision;
  return String(id).indexOf("gemini:") === 0;
};
function levelModels(levelKey) {
  if (REG && REG.levels && REG.levels[levelKey] && Array.isArray(REG.levels[levelKey].models)) {
    return REG.levels[levelKey].models.slice(0, 6);
  }
  return workingList().slice(0, levelKey === "fast" ? 2 : levelKey === "compare" ? 3 : 6).map(w => w.id);
}
function effectiveModels() {
  const sel = Array.isArray(prefs.selectedModels) ? prefs.selectedModels : null;
  if (sel && sel.length) return sel.filter(id => workingList().some(w => w.id === id)).slice(0, 6);
  return levelModels(prefs.level);
}
function latencyMap() { return aiStore.get(LAT_KEY, {}); }
function recordLatency(id, ms, ok) {
  const m = latencyMap(); m[id] = { ms, ok: !!ok, at: Date.now() };
  aiStore.set(LAT_KEY, m);
}
function friendlyError(err) {
  const e = String(err || "");
  if (/abort|اتوقف/i.test(e)) return "اتوقف الطلب.";
  if (/429|ضغط|كوتا|quota|rate/i.test(e)) return "ضغط على السيرفر دلوقتي — استنى شوية وجرّب تاني.";
  if (/الوقت خلص|timeout|timed out/i.test(e)) return "الموديل اتأخر أكتر من اللازم — جرّب تاني.";
  if (/انقطع|network|fetch|Failed to fetch/i.test(e)) return "الاتصال انقطع — اتأكد من النت وجرّب تاني.";
  if (/فاضي|empty/i.test(e)) return "الموديل رجّع رد فاضي — جرّب تاني.";
  if (/مفتاح|key/i.test(e)) return e; // رسالة السيرفر الصريحة عن المفتاح
  return e || "حصلت مشكلة — جرّب تاني.";
}

/* ---------- الإجابة الرسمية (إعادة استخدام app.js لو موجود) ---------- */
async function getOfficialLocal(question) {
  if (typeof window.getOfficial === "function") {
    try { return await window.getOfficial(question); } catch { return null; }
  }
  try {
    const r = await fetch("/api/official", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question }) });
    const j = await r.json();
    return j.matched ? j : null;
  } catch { return null; }
}
function officialCard(o) {
  if (typeof window.officialCardHTML === "function") return window.officialCardHTML(o);
  const L = ["أ", "ب", "ج", "د"];
  return `<div class="ai-official"><div class="who">✅ الإجابة الرسمية — من نموذج الإجابة (سؤال ${esc(o.id)} — ص ${esc(o.page)})</div>
    <p><b>السؤال:</b> ${esc(o.question)}</p>
    <p><b>الإجابة الصح:</b> ${L[o.correctIndex] || ""}) ${esc(o.correctText)}</p>
    <p><b>الشرح:</b> ${esc(o.explanation)}</p>
    <p class="muted" style="font-size:13px">المصدر: ${esc(o.source)} — دي الإجابة المعتمدة، وأي رد مختلف عنها من النماذج متعتمدش عليه.</p></div>`;
}
function agreesLocal(answerText, official) {
  if (typeof window.agreesWithOfficial === "function") {
    try { return window.agreesWithOfficial(answerText, official); } catch { return false; }
  }
  const norm = s => String(s || "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const na = norm(answerText), nc = norm(official.correctText);
  if (!na || !nc) return false;
  if (nc.length >= 3 && na.includes(nc)) return true;
  const cw = wordSet(official.correctText), aw = wordSet(answerText);
  if (!cw.size) return false;
  let hit = 0; cw.forEach(w => { if (aw.has(w)) hit++; });
  return hit / cw.size >= 0.6;
}

/* ---------- المحادثات (localStorage — على جهازك بس) ---------- */
function loadChats() { const c = aiStore.get(CHATS_KEY, []); return Array.isArray(c) ? c : []; }
function saveChats(list) { aiStore.set(CHATS_KEY, list.slice(0, 20)); }
function currentChat() {
  const list = loadChats();
  return list.find(c => c.id === currentChatId) || null;
}
function newChat(selectIt) {
  const list = loadChats();
  const chat = { id: uid(), title: "محادثة جديدة", pinned: false, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
  list.unshift(chat);
  saveChats(list);
  currentChatId = chat.id;
  if (selectIt !== false) { renderChatList(); renderMessages(); }
  return chat;
}
function touchChat(chat) {
  chat.updatedAt = Date.now();
  const list = loadChats();
  const i = list.findIndex(c => c.id === chat.id);
  if (i >= 0) { list[i] = chat; saveChats(list); }
}
// تاريخ مختصر للمحادثة: النهاردة / إمبارح / يوم-شهر
function relDay(ts) {
  const d = new Date(Number(ts) || Date.now());
  const now = new Date();
  const day = 24 * 60 * 60 * 1000;
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (a === b) return "النهاردة";
  if (b - a === day) return "إمبارح";
  const months = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
  return d.getDate() + " " + months[d.getMonth()];
}
function chatTitleFrom(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  return t ? (t.length > 42 ? t.slice(0, 42) + "…" : t) : "محادثة جديدة";
}

/* ---------- العرض: الشريط الجانبي ---------- */
function renderChatList() {
  const box = $("#aiChatList"); if (!box) return;
  const q = ($("#aiChatSearch").value || "").trim();
  let list = loadChats();
  if (q) list = list.filter(c => (c.title || "").includes(q) || c.messages.some(m => (m.question || m.text || "").includes(q)));
  list = list.slice().sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));
  if (!list.length) { box.innerHTML = `<p class="ai-empty">${q ? "مفيش محادثة مطابقة." : "لسه مفيش محادثات — اسأل أول سؤال."}</p>`; return; }
  box.innerHTML = list.map(c => `<div class="ai-chat-item ${c.id === currentChatId ? "active" : ""}" data-id="${esc(c.id)}">
    <div class="row1"><span class="t" title="${esc(c.title)}">${c.pinned ? "★ " : ""}${esc(c.title)}</span></div>
    <div class="row2">
      <span class="d">${esc(relDay(c.updatedAt))}</span>
      <button class="mini" data-act="pin" title="${c.pinned ? "إلغاء التثبيت" : "تثبيت"}">${c.pinned ? "شيل" : "ثبّت"}</button>
      <button class="mini" data-act="rename" title="تغيير الاسم">اسم</button>
      <button class="mini" data-act="del" title="حذف">حذف</button>
    </div>
  </div>`).join("");
  box.querySelectorAll(".ai-chat-item").forEach(el => {
    el.addEventListener("click", e => {
      const actBtn = e.target.closest("button[data-act]");
      const id = el.dataset.id;
      const list2 = loadChats();
      const chat = list2.find(c => c.id === id);
      if (!chat) return;
      if (actBtn) {
        e.stopPropagation();
        const act = actBtn.dataset.act;
        if (act === "del") {
          if (!confirm("هتحذف المحادثة دي نهائياً من جهازك؟")) return;
          saveChats(list2.filter(c => c.id !== id));
          if (currentChatId === id) { currentChatId = null; }
          if (!loadChats().length) newChat(false);
          else if (!currentChat()) currentChatId = loadChats()[0].id;
          renderChatList(); renderMessages();
        } else if (act === "rename") {
          const name = prompt("اسم جديد للمحادثة:", chat.title);
          if (name && name.trim()) { chat.title = name.trim().slice(0, 60); touchChat(chat); renderChatList(); }
        } else if (act === "pin") {
          chat.pinned = !chat.pinned; touchChat(chat); renderChatList();
        }
        return;
      }
      currentChatId = id;
      renderChatList(); renderMessages();
      $("#aiSidebar").classList.remove("open");
    });
  });
}

/* ---------- العرض: منطقة الرسائل ---------- */
const SUBJECTS = ["كيمياء", "فيزياء", "أحياء", "لغة عربية", "لغة إنجليزية", "رياضيات"];
const SUGGESTED = [
  "اشرح لي درس من المنهج بأبسط شكل",
  "لخّص لي فصل في ٥ نقط",
  "حلّ سؤال من الكتاب خطوة بخطوة"
];
function renderWelcome(into) {
  into.innerHTML = `<div class="ai-welcome">
    <h2>أهلاً بيك 👋 اسألني أي حاجة في المنهج</h2>
    <p>بنسأل كذا نموذج في نفس اللحظة وبنقارن إجاباتهم — ولو سؤالك من بنك الأسئلة، الإجابة الرسمية هي المرجع. محادثاتك محفوظة على جهازك ده بس.</p>
    <h4>جرّب تسأل:</h4>
    <div class="ai-chips">${SUGGESTED.map(s => `<button class="ai-chip" data-q="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <h4>اختار المادة:</h4>
    <div class="ai-subjects">${SUBJECTS.map(s => `<button class="ai-subj" data-subj="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <h4>أوامر سريعة:</h4>
    <div class="ai-actions">
      <button class="ai-action" data-act="explain">📖 اشرح لي درس</button>
      <button class="ai-action" data-act="solve">حل سؤال</button>
      <button class="ai-action" data-act="image">حل من صورة</button>
      <button class="ai-action" data-act="examgen">ولّد لي امتحان</button>
      <button class="ai-action" data-act="revision">راجع غلطاتي</button>
      <button class="ai-action" data-act="compare">⚖️ قارن بين النماذج</button>
      <button class="ai-action" data-act="plan">🗓 اعمل لي خطة مذاكرة</button>
    </div>
  </div>`;
  into.querySelectorAll("[data-q]").forEach(b => b.addEventListener("click", () => {
    $("#aiComposer").value = b.dataset.q; $("#aiComposer").focus(); autosizeComposer();
  }));
  into.querySelectorAll("[data-subj]").forEach(b => b.addEventListener("click", () => {
    const c = $("#aiComposer");
    c.value = "في مادة " + b.dataset.subj + ": ";
    c.focus(); autosizeComposer();
  }));
  into.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => quickAction(b.dataset.act)));
}
function quickAction(act) {
  const c = $("#aiComposer");
  if (act === "explain") { setMode("teacher"); c.value = "اشرح لي درس: "; }
  else if (act === "solve") { setMode("solver"); c.value = ""; }
  else if (act === "image") { setMode("image"); $("#aiImgInput").click(); return; }
  else if (act === "examgen") { setMode("examgen"); c.value = ""; toast("اكتب الموضوع اللي عايز امتحان فيه."); }
  else if (act === "revision") { setMode("revision"); sendCurrent(); return; }
  else if (act === "compare") { setLevel("expert"); c.value = ""; toast("المستوى بقى «عميق» — اكتب سؤالك وهنقارن بين النماذج."); }
  else if (act === "plan") { setMode("default"); c.value = "اعمل لي خطة مذاكرة أسبوعية لتالتة ثانوي على حسب مستواي، بالعربي المصري."; }
  c.focus(); autosizeComposer();
}
function renderMessages() {
  const box = $("#aiMessages"); if (!box) return;
  const chat = currentChat();
  box.innerHTML = "";
  if (!chat || !chat.messages.length) { renderWelcome(box); return; }
  chat.messages.forEach(m => {
    if (m.role === "user") box.appendChild(userBubble(m.text));
    else if (m.genImage) box.appendChild(imageBubble(m.genImage));
    else box.appendChild(renderAssistantBlock(m));
  });
  box.scrollTop = box.scrollHeight;
}
function imageBubble(img) {
  const d = document.createElement("div");
  d.className = "ai-msg assistant";
  if (!img || img.pending) {
    d.innerHTML = `<div class="ai-answer-card ai-answer-wait"><div class="ai-typing"><i></i><i></i><i></i></div><p>بجهّز الصورة...</p></div>`;
    return d;
  }
  d.innerHTML = `<div class="ai-answer-card"><img class="ai-gen-img" src="${esc(img.src)}" alt="${esc(img.caption || "صورة")}">
    <div class="ai-answer-foot">${esc(img.caption || "")}</div></div>`;
  const dl = document.createElement("a");
  dl.className = "ai-mini-btn";
  dl.textContent = "تنزيل الصورة";
  dl.href = img.src; dl.download = "nibras-image.jpg";
  if (navigator.canShare && window.File) {
    try {
      const sh = document.createElement("button");
      sh.className = "ai-mini-btn"; sh.textContent = "مشاركة";
      sh.addEventListener("click", async () => {
        try {
          const blob = await (await fetch(img.src)).blob();
          const file = new File([blob], "nibras-solution.jpg", { type: blob.type || "image/jpeg" });
          if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: "حل من نِبراس" });
          else toast("المشاركة مش مدعومة هنا — نزّل الصورة.");
        } catch (e) { /* المستخدم قفل المشاركة */ }
      });
      acts.appendChild(sh);
    } catch (e) {}
  }
  const acts = document.createElement("div");
  acts.className = "ai-msg-actions"; acts.appendChild(dl);
  d.appendChild(acts);
  return d;
}


/* ختم الاسم: بنحط «Ibrahim Mohammed» بالكود تحت الصورة (مش بنسيبه للموديل) */
async function signImage(src) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  return await new Promise(function (resolve) {
    var img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = function () {
      try {
        var W = img.naturalWidth || 1024, H = img.naturalHeight || 1024;
        var band = Math.max(64, Math.round(H * 0.11));
        var c = document.createElement("canvas");
        c.width = W; c.height = H + band;
        var x = c.getContext("2d");
        x.drawImage(img, 0, 0, W, H);
        x.fillStyle = "#FAF7F0"; x.fillRect(0, H, W, band);
        x.fillStyle = "#0A6146"; x.fillRect(0, H, W, Math.max(2, Math.round(band * 0.045)));
        var fs = Math.round(band * 0.42);
        x.textAlign = "center"; x.textBaseline = "middle";
        x.fillStyle = "#0A6146";
        x.font = "600 " + fs + 'px "Playfair Display", Georgia, serif';
        x.fillText("Ibrahim Mohammed", W / 2, H + band * 0.56);
        resolve(c.toDataURL("image/png"));
      } catch (e) { resolve(src); }
    };
    img.onerror = function () { resolve(src); };
    img.src = src;
  });
}

// توليد صورة للموضوع اللي في الخانة (بدون نص جوه الصورة — النص العربي بنكتبه إحنا)
async function generateImageFrom(text) {
  const topic = String(text || "").trim();
  if (!topic) { toast("اكتب الموضوع اللي عايز صورة له الأول، وبعدين اضغط «اعمل صورة»."); return; }
  let chat = currentChat(); if (!chat) chat = newChat(false);
  chat.messages.push({ role: "user", text: "اعمل صورة عن: " + topic, ts: Date.now() });
  const ph = { role: "assistant", genImage: { pending: true }, ts: Date.now() };
  chat.messages.push(ph);
  renderMessages();
  // ١) موديل صور (لو الحصة متاحة) ٢) مكتبة نبراس المحلية (شغالة دايمًا) — وفي الحالتين الاسم بيتختم بالكود
  var src = "", caption = "";
  var prompt = "clean minimal educational illustration of the topic below. flat vector style, white background, no text, no letters, no words, no numbers, no labels. topic: " + topic;
  try {
    var r = await fetch("/api/image", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: topic }) });
    var j = await r.json().catch(function () { return {}; });
    if (j && j.ok && j.data) { src = "data:" + (j.mime || "image/png") + ";base64," + j.data; caption = "صورة عن: " + topic; }
    else if (j && j.error) caption = "";
  } catch (e) {}
  if (!src) {
    var svgUrl = (window.NibrasIllustrations && window.NibrasIllustrations.sceneDataUrl) ? window.NibrasIllustrations.sceneDataUrl(topic) : "";
    if (svgUrl) { src = svgUrl; caption = "رسمة نبراس — " + topic; }
  }
  if (src) {
    ph.genImage = { src: await signImage(src), caption: caption };
    touchChat(chat); renderMessages();
    if (typeof renderChatList === "function") renderChatList();
    return;
  }
  ph.genImage = null;
  ph.primary = { ok: true, text: "مفيش صورة المرة دي — جرّب صياغة تانية للموضوع، أو استخدم «صوّر الحل» بعد ما أشرح." };
  touchChat(chat);
  renderMessages();
  if (typeof renderChatList === "function") renderChatList();
}

/* «حل في صورة»: flux بيرسم الرسمة من غير نص، والعربي بنركّبه إحنا في الكارت (solution-card.js) */
async function answerToImage(text, title) {
  const body = String(text || "").trim();
  if (!body) { toast("مفيش إجابة أحوّلها لصورة."); return; }
  if (typeof window.buildSolutionCard !== "function") { toast("كارت الحل مش محمّل — حدّث الصفحة."); return; }
  let chat = currentChat(); if (!chat) chat = newChat(false);
  const ph = { role: "assistant", genImage: { pending: true }, ts: Date.now() };
  chat.messages.push(ph); renderMessages();

  const topic = String(title || "").trim();
  const prompt = "";   // السيرفر بيبني وصف الرسمة من الموضوع (ترجمة ل عناصر مرئية)
  // ترتيب الصورة: مكتبة SVG المحلية ← Workers AI flux (لو الحصة متاحة) ← من غير صورة
  let imageSrc = (window.NibrasIllustrations && window.NibrasIllustrations.dataUrl((topic || "") + " " + body)) || "";
  // بنجرب مرتين: flux عشوائي، ولو أول رسمة طلعت مش مناسبة للموضوع بنجرب تاني
  for (let attempt = 0; attempt < 2 && !imageSrc; attempt++) {
    try {
      const r = await fetch("/api/image", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: topic || body.slice(0, 300), checkTopic: topic || body.slice(0, 200) })
      });
      const j = await r.json().catch(() => ({}));
      if (j && j.ok && j.data) imageSrc = "data:" + (j.mime || "image/jpeg") + ";base64," + j.data;
      else if (!j || !j.rejected) break;   // مش مشكلة مناسبة → مفيش فايدة من التكرار
    } catch (e) { break; }
  }

  try {
    const card = await window.buildSolutionCard({ question: topic, answer: body, imageSrc, font: "iphone" });
    ph.genImage = { src: card, caption: "حل في صورة" + (imageSrc ? "" : " (من غير رسمة المرة دي)") };
  } catch (e) {
    ph.genImage = null;
    ph.primary = { ok: false, error: String((e && e.message) || e) };
  }
  touchChat(chat); renderMessages();
  if (typeof renderChatList === "function") renderChatList();
}

function userBubble(text) {
  const d = document.createElement("div");
  d.className = "ai-msg user";
  d.innerHTML = `<div class="ai-bubble">${esc(text)}</div>`;
  return d;
}

/* ---------- العرض: بلوك رد المساعد ---------- */
function consensusInfo(results) {
  const ok = results.filter(r => r.ok && r.answer);
  if (ok.length < 2) return null;
  let best = null, bestAvg = -1;
  ok.forEach(a => {
    let sum = 0, n = 0;
    ok.forEach(b => { if (a !== b) { sum += jaccard(a.answer, b.answer); n++; } });
    const avg = n ? sum / n : 0;
    if (avg > bestAvg) { bestAvg = avg; best = a; }
  });
  let maxPair = 0;
  for (let i = 0; i < ok.length; i++) for (let j = i + 1; j < ok.length; j++) maxPair = Math.max(maxPair, jaccard(ok[i].answer, ok[j].answer));
  const supported = ok.filter(r => r === best || jaccard(r.answer, best.answer) >= 0.45).map(r => r.model);
  const disputed = ok.filter(r => supported.indexOf(r.model) === -1).map(r => r.model);
  return { best, bestAvg, maxPair, supported, disputed, agree: maxPair >= 0.45 };
}
function modelCard(r, official, onRetry) {
  const d = document.createElement("div");
  d.className = "ai-model-card" + (r.ok ? "" : " failed");
  d.dataset.model = r.model;
  const head = document.createElement("div");
  head.className = "ai-model-head";
  const who = `<span class="who">${esc(modelDisplay(r.model))}</span>`;
  const ms = r.ms ? `<span class="ms">${(r.ms / 1000).toFixed(1)} ث</span>` : "";
  let badge = "";
  if (r.ok && official) badge = agreesLocal(r.answer, official)
    ? `<span class="pill">متفق مع الإجابة الرسمية</span>`
    : `<span class="pill red">مختلف عن الإجابة الرسمية</span>`;
  else if (r.ok === false && r.pending) badge = `<span class="pill grey">بيفكر...</span>`;
  else if (r.ok === false) badge = `<span class="pill red">فشل</span>`;
  head.innerHTML = `${who}${ms}${badge}<span class="spacer"></span>`;
  const copyBtn = document.createElement("button");
  copyBtn.className = "ai-mini-btn"; copyBtn.textContent = "نسخ";
  copyBtn.addEventListener("click", () => copyText(r.ok ? r.answer : (r.error || "")));
  head.appendChild(copyBtn);
  if (r.ok) {
    const tgl = document.createElement("button");
    tgl.className = "ai-mini-btn"; tgl.textContent = "طيّ / فرد";
    tgl.addEventListener("click", () => body.classList.toggle("collapsed"));
    head.appendChild(tgl);
  }
  if (r.ok === false && !r.pending && typeof onRetry === "function") {
    const rb = document.createElement("button");
    rb.className = "ai-mini-btn"; rb.textContent = "إعادة المحاولة";
    rb.addEventListener("click", () => onRetry(r.model));
    head.appendChild(rb);
  }
  d.appendChild(head);
  const body = document.createElement("div");
  if (r.pending) {
    body.className = "ai-loading";
    body.innerHTML = `بيفكر<span class="dots"></span>`;
  } else if (r.ok) {
    body.className = "ai-model-body";
    body.innerHTML = mdToHtml(r.answer);
  } else {
    body.className = "ai-model-err";
    body.textContent = "الموديل ده مش متاح دلوقتي: " + friendlyError(r.error);
  }
  d.appendChild(body);
  return d;
}

// ---- عرض الردود منسّق (مسودة) ----
function mdToHtml(t){
  if (!t) return "";
  const esc2 = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let h = esc2(t).replace(/\r\n/g, "\n");
  h = h.replace(/^#{2,4}\s*(.+)$/gm, "<h4>$1</h4>");
  h = h.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
  h = h.replace(/\*\*/g, "");
  h = h.replace(/^\s*[-•*]\s+(.+)$/gm, "<li>$1</li>");
  h = h.replace(/(?:<li>[\s\S]*?<\/li>\s*)+/g, m => "<ul>" + m + "</ul>");
  h = h.replace(/\n{2,}/g, "</p><p>");
  h = h.replace(/\n/g, "<br>");
  h = "<p>" + h + "</p>";
  h = h.replace(/<br>\s*(?=<li>)/g, "").replace(/(<\/li>)\s*<br>/g, "$1");
  h = h.replace(/<p><\/p>/g, "");
  h = h.replace(/<ul>([\s\S]*?)<\/ul>/g, (m, inner) => "<ul>" + inner.replace(/<\/?p>/g, "").replace(/<br>/g, "") + "</ul>");
  return h;
}

// الرد اللي بيتعرض فوق: رد الموديل الأساسي، وإلا الخلاصة القديمة، وإلا أقرب رد متفق عليه.
function primaryAnswer(m) {
  if (!m) return null;
  if (m.primary && m.primary.ok && m.primary.answer) return m.primary;
  if (m.synthesis && m.synthesis.ok && m.synthesis.answer) return { model: m.synthesis.model || "", answer: m.synthesis.answer, ms: m.synthesis.ms };
  const cons = consensusInfo(m.results || []);
  if (cons && cons.best) return { model: cons.best.model, answer: cons.best.answer, ms: cons.best.ms, fallback: true };
  return null;
}
// سطر واحد صغير تحت الإجابة: النماذج اللي راجعت واتفقت ولا اختلفت.
function crossCheckLine(m, primary) {
  const others = ((m && m.results) || []).filter(r => r && r.ok && r.answer);
  if (!others.length) return "";
  if (!primary || !primary.answer) return others.length + " نموذج راجع السؤال";
  let agree = 0, diff = 0;
  others.forEach(r => { if (jaccardLocal(r.answer, primary.answer) >= 0.45) agree++; else diff++; });
  const bits = [others.length + " نموذج راجعوا الإجابة"];
  if (agree) bits.push(agree + " متفق");
  if (diff) bits.push(diff + " مختلف");
  return bits.join(" • ");
}

/* إجابة من مكتبة نبراس لما كل الموديلات تفشل — أحسن من رسالة ميتة */
function fbNorm(x) {
  return String(x || "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function localFallbackAnswer(question) {
  var res = { items: [], refs: [] };
  var words = fbNorm(question).split(" ").filter(function (w) { return w.length > 3; });
  try {
    var raw = window.QUESTIONS || (typeof QUESTIONS !== "undefined" ? QUESTIONS : []);
    var qs = (Array.isArray(raw) ? raw : (raw && Array.isArray(raw.questions) ? raw.questions : [])).slice();
    var scored = qs.map(function (item) {
      var txt = fbNorm([item.q, item.topic, item.subject, item.type].join(" "));
      var sc = 0;
      words.forEach(function (w) { if (txt.indexOf(w) >= 0) sc++; });
      return { item: item, s: sc };
    }).filter(function (o) { return o.s >= 2; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 2);
    scored.forEach(function (o) { res.items.push(o.item); });
  } catch (e) {}
  try {
    if (window.NibrasSummaries && window.NibrasSummaries.references) {
      res.refs = (window.NibrasSummaries.references(String(question || "")) || []).slice(0, 2);
    }
  } catch (e) {}
  return res;
}
function localFallbackHTML(question) {
  var fb = localFallbackAnswer(question);
  if (!fb.items.length && !fb.refs.length) return "";
  var html = '<div class="ai-answer-card"><div class="ai-answer">';
  if (fb.items.length) {
    html += '<p><b>لقيت ده في بنك الأسئلة عندك:</b></p>';
    fb.items.forEach(function (it) {
      var ans = it.answer;
      if (ans == null && typeof it.correct === "number" && it.choices) ans = it.choices[it.correct];
      html += '<p>' + esc(it.q || "") + (ans ? '<br><b>الإجابة:</b> ' + esc(ans) : "")
        + (it.explanation ? '<br><span class="ai-msg-meta">' + esc(it.explanation) + '</span>' : "") + '</p>';
    });
  }
  if (fb.refs.length) {
    html += '<p><b>مراجع من مكتبتك:</b></p><ul>' + fb.refs.map(function (r) {
      return '<li>' + esc(typeof r === "string" ? r : (r.line || r.title || r.text || "")) + '</li>';
    }).join("") + '</ul>';
  }
  html += '</div><div class="ai-answer-foot">إجابة من مكتبتك — من غير موديل</div></div>';
  return html;
}

function renderAssistantBlock(m) {
  const wrap = document.createElement("div");
  wrap.className = "ai-msg assistant";
  const results = m.results || [];
  const ok = results.filter(r => r.ok && r.answer);
  const primary = primaryAnswer(m);
  // إجابة نهائية مجمّعة من كل النماذج (من السيرفر) بتحل مكان رد الموديل الواحد لما توصل
  const synth = (m.synthesis && m.synthesis.ok && m.synthesis.answer) ? m.synthesis : null;
  const answer = synth || primary;
  const primaryPending = !!(m.primary && m.primary.pending) && !primary;
  let html = "";

  if (m.official) html += officialCard(m.official);

  // الإجابة نفسها — الأول والوحيد اللي بياخد مساحة
  // أي أسئلة في الرد بتتعرض ككروت — والـJSON بيتشال من النص
  const parsed = answer ? extractGenQuestions(answer.answer) : { valid: [], dropped: 0, sawJson: false };
  const genList = (m.genQuestions && m.genQuestions.length) ? m.genQuestions : parsed.valid;
  const genBroken = !!(parsed.sawJson && !parsed.valid.length && !(m.genQuestions && m.genQuestions.length));
  if (answer) {
    const secs = answer.ms ? (answer.ms / 1000).toFixed(1) + " ث" : (m.elapsedSec != null ? m.elapsedSec + " ث" : "");
    const foot = synth
      ? ("إجابة نهائية مجمّعة من " + (ok.length || 1) + " نماذج" + (secs ? " • " + secs : ""))
      : (modelShort(answer.model || "") + (secs ? " • " + secs : ""));
    const prose = genList.length ? stripQuestionJson(answer.answer) : (genBroken ? "" : answer.answer);
    html += `<div class="ai-answer-card">${prose ? `<div class="ai-answer">${mdToHtml(prose)}</div>` : ""}${genCardsHtml(genList)}
      ${genBroken ? `<p class="ai-warn">الرد فيه أسئلة مش مظبوطة (اختيارات مكررة أو الإجابة الصح مش من ضمنها) — بعتّ السؤال تاني للموديل. لو لسه، اضغط «إعادة السؤال».</p>` : ""}
      <div class="ai-answer-foot">${esc(foot)}</div></div>`;
    if (m.official && !agreesLocal(answer.answer, m.official)) {
      html += `<p class="ai-warn">الإجابة دي مختلفة عن نموذج الإجابة الرسمي — اعتمد الرسمي اللي فوق.</p>`;
    }
  } else if (primaryPending) {
    html += `<div class="ai-answer-card ai-answer-wait"><div class="ai-typing"><i></i><i></i><i></i></div><p>بفكر في سؤالك...</p></div>`;
  } else if (!m.genQuestions || !m.genQuestions.length) {
    let why = (m.primary && m.primary.error) ? friendlyError(m.primary.error) : "مفيش نموذج جاوب";
    if (!/جرّب|استنى|اتأكد/.test(why)) why += " — جرّب تاني بعد شوية.";
    html += `<p class="ai-warn">${esc(why)}</p>`;
    html += localFallbackHTML(m.question || m.displayQuestion || "");
  }

  wrap.innerHTML = html;

  // مراجعة النماذج: مقفولة، ومش بتاخد مساحة من الإجابة
  const modelsBox = document.createElement("div");
  modelsBox.className = "ai-models";
  results.forEach(r => modelsBox.appendChild(modelCard(r, m.official, (modelId) => retryModel(m, modelId, wrap))));
  if (results.length) {
    const modelsWrap = document.createElement("details");
    modelsWrap.className = "ai-models-wrap";
    const modelsSum = document.createElement("summary");
    modelsSum.textContent = crossCheckLine(m, primary) || "مراجعة النماذج";
    modelsWrap.appendChild(modelsSum);
    modelsWrap.appendChild(modelsBox);
    wrap.appendChild(modelsWrap);
  }

  const actions = document.createElement("div");
  actions.className = "ai-msg-actions";
  const retryBtn = document.createElement("button");
  retryBtn.className = "ai-mini-btn"; retryBtn.textContent = "إعادة السؤال";
  retryBtn.addEventListener("click", () => { if (!sending) sendCurrent(m.question, { mode: m.mode, level: m.level, built: true, displayText: m.displayQuestion }); });
  actions.appendChild(retryBtn);
  if (ok.length) {
    const shot = document.createElement("button");
    shot.className = "ai-mini-btn"; shot.textContent = "صوّر الحل";
    shot.title = "حوّل الإجابة لصورة تنزّلها أو تبعتها";
    shot.addEventListener("click", () => {
      const txt = answer && answer.answer ? answer.answer : ok.map(r => r.answer).join("\n\n");
      answerToImage(txt, m.displayQuestion || m.question);
    });
    actions.appendChild(shot);
    const copyAll = document.createElement("button");
    copyAll.className = "ai-mini-btn"; copyAll.textContent = "نسخ";
    copyAll.addEventListener("click", () => copyText(answer && answer.answer ? answer.answer : ok.map(r => modelDisplay(r.model) + ":\n" + r.answer).join("\n\n")));
    actions.appendChild(copyAll);
  }
  wrap.appendChild(actions);
  return wrap;
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t || ""); toast("اتنسخ ✓"); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = t || ""; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("اتنسخ ✓"); } catch { toast("مقدرناش ننسخ — حدّد النص يدوياً."); }
    ta.remove();
  }
}
async function retryModel(msgData, modelId, wrapEl) {
  const card = wrapEl.querySelector(`.ai-model-card[data-model="${CSS.escape(modelId)}"]`);
  if (card) {
    card.classList.remove("failed");
    card.querySelector(".ai-model-body, .ai-model-err, .ai-loading").outerHTML = `<div class="ai-loading">بيفكر<span class="dots"></span></div>`;
  }
  const started = Date.now();
  try {
    const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: modelId, question: msgData.question }) });
    const j = await r.json().catch(() => ({}));
    const res = { model: modelId, ok: !!j.ok, answer: j.answer, error: j.error, ms: Date.now() - started };
    recordLatency(modelId, res.ms, res.ok);
    const i = msgData.results.findIndex(x => x.model === modelId);
    if (i >= 0) msgData.results[i] = res; else msgData.results.push(res);
    const chat = currentChat(); if (chat) touchChat(chat);
    const fresh = renderAssistantBlock(msgData);
    wrapEl.replaceWith(fresh);
    renderAdmin();
  } catch {
    toast("إعادة المحاولة فشلت — جرّب تاني.");
    renderMessages();
  }
}

/* تحليل الأسئلة بقى في qparse.js (من غير DOM، وليه اختبار لوحده) */
const QP = (typeof window !== "undefined" && window.NibrasQParse) ? window.NibrasQParse : {};
const extractGenQuestions = QP.extractGenQuestions || (() => ({ valid: [], dropped: 0, sawJson: false }));
const stripQuestionJson = QP.stripQuestionJson || ((t) => String(t || ""));

/* كروت الأسئلة: نفس شكل باقي الموقع */
function genCardsHtml(list) {
  if (!list || !list.length) return "";
  return `<div class="ai-gen-list">${list.map((g, i) => `<div class="ai-gen-q">
      <p class="ai-gen-stem"><b>س${i + 1}.</b> ${esc(g.q)}</p>
      ${g.choices.map((c, ci) => `<span class="choice ${ci === g.correct ? "right" : ""}">${["أ", "ب", "ج", "د"][ci] || (ci + 1)}) ${esc(c)}${ci === g.correct ? ' <b class="tick">✓</b>' : ""}</span>`).join("")}
      <p class="ai-gen-ans"><b>الإجابة الصح:</b> ${["أ", "ب", "ج", "د"][g.correct] || (g.correct + 1)}</p>
      ${g.explanation ? `<p class="ai-gen-exp"><b>الشرح:</b> ${esc(g.explanation)}</p>` : ""}
    </div>`).join("")}</div>`;
}

/* ---------- مراجعة الغلطات: من محاولات حقيقية بس ---------- */
function buildRevision() {
  let at = [];
  try { if (typeof window.attempts === "function") at = window.attempts(); } catch { at = []; }
  if (!Array.isArray(at) || !at.length) return { error: "لسه ممتحنتش ولا امتحان — حل امتحان الأول وبعدين نراجع غلطاتك." };
  const ids = new Set();
  let wrongCountTotal = 0;
  at.forEach(a => {
    if (!a) return;
    // wrongIds لازم تبقى مصفوفة؛ لو رقم فهو عدد بس مش قايمة أسئلة.
    const w = a.wrongIds;
    if (Array.isArray(w)) w.forEach(id => ids.add(id));
    else if (typeof a.wrong === "number") wrongCountTotal += a.wrong;
    else if (typeof a.wrongCount === "number") wrongCountTotal += a.wrongCount;
  });
  const Q = (typeof QUESTIONS !== "undefined" && Array.isArray(QUESTIONS)) ? QUESTIONS : [];
  const lines = [...ids].slice(0, 10).map(id => {
    const q = Q.find(x => x.id === id);
    return q ? `س${id} (${q.topic}): ${q.q}` : `س${id}`;
  });
  const weak = {};
  at.forEach(a => (a.topics || []).forEach(t => {
    weak[t.topic] = weak[t.topic] || { c: 0, t: 0 };
    weak[t.topic].t++; if (t.state === "correct") weak[t.topic].c++;
  }));
  const weakTopics = Object.entries(weak).filter(([, v]) => v.t > 0 && v.c / v.t < 0.6).map(([t]) => t);
  if (!lines.length && !weakTopics.length) {
    return { error: wrongCountTotal > 0
      ? "غلطاتك متسجلة كعدد بس من غير تفاصيل الأسئلة (محاولات قديمة) — حل امتحان جديد أو افتح «امتحان من غلطاتي» من تبويب امتحاناتي."
      : "مفيش غلطات مسجلة — انت حالل كل حاجة صح لحد دلوقتي 🎉" };
  }
  const prompt = "دي غلطاتي الحقيقية في امتحاناتي (تالتة ثانوي 2027) — اشرح كل غلطة: إيه الصح وليه، وإيه الغلطة الشائعة اللي وقعت فيها، وركّز على مواضيعي الضعيفة."
    + (weakTopics.length ? "\nمواضيعي الضعيفة: " + weakTopics.join("، ") + "." : "")
    + (lines.length ? "\nالأسئلة اللي غلطت فيها:\n" + lines.join("\n") : "");
  return { prompt, count: ids.size, weakTopics };
}

/* ---------- الإرسال ---------- */
// ذاكرة المحادثة: آخر ٦ رسائل (سؤال/إجابة) بتتبعت مع السؤال الجديد، عشان
// «طب ليه؟» و«وضّح أكتر» يبقوا مفهومين. من غيرها المساعد بيرد على كل سؤال لوحده.
function buildHistory(chat, limit = 6) {
  const out = [];
  const msgs = (chat && chat.messages) || [];
  for (let i = msgs.length - 1; i >= 0 && out.length < limit; i--) {
    const m = msgs[i];
    if (!m) continue;
    if (m.role === "user" && m.text) {
      out.unshift({ role: "user", text: String(m.text).slice(0, 1200) });
    } else if (m.role === "assistant") {
      const p = (m.synthesis && m.synthesis.ok && m.synthesis.answer) ? m.synthesis : primaryAnswer(m);
      if (p && p.answer) out.unshift({ role: "assistant", text: String(p.answer).slice(0, 1500) });
    }
  }
  return out;
}
// الرد الأساسي: نموذج واحد قوي، مع ذاكرة المحادثة، من غير انتظار باقي النماذج.
async function askPrimary(modelId, question, history, mode, signal, image) {
  const t0 = Date.now();
  // الصورة ليها برومبت خاص (حل مباشر من غير نقل نص) — لازم تروح للباك إند كـ image مش solver.
  const sendMode = image ? "image" : ((modeOf(mode).serverKey) || mode);
  try {
    const r = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: modelId, question, mode: sendMode, history, ...(image ? { image } : {}) }),
      signal
    });
    const j = await r.json().catch(() => ({}));
    return { model: modelId, ok: !!j.ok, answer: j.answer, error: j.error, ms: Date.now() - t0 };
  } catch (e) {
    if (e && e.name === "AbortError") return { model: modelId, ok: false, error: "اتوقف الطلب.", ms: Date.now() - t0 };
    return { model: modelId, ok: false, error: "الوقت خلص أو الاتصال انقطع.", ms: Date.now() - t0 };
  }
}
function setSending(on) {
  sending = on;
  const send = $("#aiSendBtn"), stop = $("#aiStopBtn");
  if (send) send.disabled = on;
  if (stop) stop.hidden = !on;
}
async function askMulti(payload, signal) {
  // بيجرب الـ endpoint المتعدد الجديد؛ لو مش موجود بيرجع {multi:false}
  try {
    const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal });
    const j = await r.json().catch(() => null);
    if (j && Array.isArray(j.results)) return { multi: true, data: j };
    return { multi: false, data: j };
  } catch (e) {
    if (e && e.name === "AbortError") throw e;
    return { multi: false };
  }
}
async function askSingleFanout(models, question, signal) {
  // توزيع على مستوى العميل على /api/ask الأحادي (زي askModels في app.js)
  const started = Date.now();
  const results = models.map(() => null);
  const jobs = models.map((modelId, i) => (async () => {
    const t0 = Date.now();
    const timeout = new Promise(res => setTimeout(() => res({ model: modelId, ok: false, error: "الوقت خلص أو الاتصال انقطع.", ms: Date.now() - t0 }), 25000));
    const call = (async () => {
      try {
        const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: modelId, question }), signal });
        const j = await r.json().catch(() => ({}));
        return { model: modelId, ok: !!j.ok, answer: j.answer, error: j.error, ms: Date.now() - t0 };
      } catch (e) {
        if (e && e.name === "AbortError") return { model: modelId, ok: false, error: "اتوقف الطلب.", ms: Date.now() - t0 };
        return { model: modelId, ok: false, error: "الوقت خلص أو الاتصال انقطع.", ms: Date.now() - t0 };
      }
    })();
    const res = await Promise.race([call, timeout]);
    results[i] = res;
    recordLatency(modelId, res.ms, res.ok);
    if (!res.ok) lastErrors[modelId] = res.error || "";
    return res;
  })());
  return { results, jobs, started };
}
async function sendCurrent(presetQuestion, presetOpts) {
  if (sending) return;
  const composer = $("#aiComposer");
  let question = (presetQuestion != null ? presetQuestion : (composer ? composer.value : "")).trim();
  const modeKey = (presetOpts && presetOpts.mode) || prefs.mode;
  const levelKey = (presetOpts && presetOpts.level) || prefs.level;
  const mode = modeOf(modeKey);
  const builtMode = !!(presetOpts && presetOpts.built);

  // وضع المراجعة: السؤال بيتبني من الغلطات الحقيقية
  if (!builtMode && modeKey === "revision" && !presetQuestion) {
    const rev = buildRevision();
    if (rev.error) { toast(rev.error); return; }
    question = rev.prompt;
  }
  // وضع توليد امتحان: بيتبني من الموضوع + العدد + الصعوبة
  let genMeta = null;
  if (!builtMode && modeKey === "examgen") {
    const topic = String(question || "").trim();
    if (!topic) { toast("اكتب الموضوع اللي عايز امتحان فيه الأول."); return; }
    const count = ($("#aiGenCount") ? $("#aiGenCount").value : "5");
    const diff = ($("#aiGenDiff") ? $("#aiGenDiff").value : "متوسط");
    genMeta = { topic, count, diff };
    question = `ولّد ${count} أسئلة اختيار من متعدد بالعربي المصري لتالتة ثانوي 2027 عن موضوع «${topic}» (مستوى الصعوبة: ${diff}). رد بـ JSON بس، من غير أي كلام تاني: [{"question":"...","choices":["...","...","...","..."],"answer":0,"explanation":"..."}] — لازم كل سؤال فيه 4 اختيارات والإجابة الصحيحة (answer) تبقى رقم الاختيار الصحيح من 0 لـ 3.`;
  }
  if (!question) { toast(modeKey === "image" ? "ارفع صورة سؤال الأول أو اكتب سؤالك." : "اكتب سؤالك الأول."); return; }
  if (!REG) { toast("لسه بنجهز النماذج... جرّب تاني بعد ثواني."); return; }

  // صورة مرفقة → حل على طول: يرفع صورة ويكتب «حل» (أو أي كلام) وخلاص.
  let models = effectiveModels();
  // الصورة بتروح للموديل نفسه (Gemini بيقراها ويحلها في نفس الطلب) — مفيش
  // «استخرج النص» ولا «ابعت تاني»: المستخدم يرفع ويكتب «حل» وخلاص.
  const imgObj = (!builtMode && modeKey !== "examgen" && state.image && state.image.data)
    ? { mime: state.image.mime, data: state.image.data } : null;
  const imgText = imgObj ? (state.image.extractedText || "") : "";
  let effMode = modeKey;
  let imgMode = false;
  if (builtMode && modeKey === "image") {
    // إعادة سؤال من صورة: الصور بصرية — Gemini بس.
    models = models.filter(modelIsVision);
    if (!models.length) models = ["gemini:gemini-3.5-flash-lite"];
  } else if (modeKey === "image" || imgObj) {
    if (!imgObj) {
      toast("ارفع صورة سؤال الأول وأنا هقراها وأحلها.");
      $("#aiImgInput").click();
      return;
    }
    imgMode = true;
    effMode = "image";
    question = (question && question !== imgText) ? question
      : "حل السؤال اللي في الصورة ده: اقراه وحلّه، واشرح الخطوات، وفي الآخر اكتب الإجابة النهائية.";
  }
  const displayQuestion = builtMode
    ? ((presetOpts && presetOpts.displayText) || question)
    : modeKey === "revision" ? "مراجعة غلطاتي في الامتحانات"
    : modeKey === "examgen" ? ("ولّد امتحان عن: " + (genMeta ? genMeta.topic : question))
    : (imgMode || modeKey === "image") ? ("سؤال من صورة: " + String(question || "").slice(0, 90))
    : (presetQuestion != null ? presetQuestion : (composer ? composer.value.trim() : question));
  let prefixed = builtMode ? question
    : (mode.prefix && effMode !== "examgen" && effMode !== "revision" && effMode !== "image" ? mode.prefix + question : question);
  // مراجع من مكتبة الموقع: لو السؤال ليه ملف/ملخص، الموديل بياخد مقتطف منه ويشاور عليه
  let libRefs = [];
  try {
    if (window.NibrasSummaries && typeof window.NibrasSummaries.references === "function") {
      libRefs = window.NibrasSummaries.references(displayQuestion).slice(0, 2);
      if (libRefs.length) {
        const block = libRefs.map(r => {
          const when = window.NibrasSummaries.monthLabel(r.addedAt);
          return "- «" + r.title + "» — " + r.subject + " / " + r.branch + (when ? " — " + when : "") +
            (r.file ? "" : " (الملف لسه ما اترفعش)") + (r.text ? "\n  مقتطف: " + r.text.slice(0, 1200) : "");
        }).join("\n");
        prefixed += "\n\nمراجع من المكتبة (قسم الملخصات والملفات في الموقع):\n" + block;
      }
    }
  } catch (e) {}

  let chat = currentChat();
  if (!chat) chat = newChat(false);
  if (!chat.messages.length || chat.title === "محادثة جديدة") chat.title = chatTitleFrom(displayQuestion);
  const userMsg = { role: "user", text: (imgMode || modeKey === "image") ? ("سؤال من صورة: " + (imgText || displayQuestion)) : displayQuestion, ts: Date.now() };
  chat.messages.push(userMsg);
  const asstMsg = {
    role: "assistant", question: prefixed, displayQuestion, mode: effMode, level: levelKey,
    asked: models.length, cap: (REG.levels && REG.levels[levelKey]) ? REG.levels[levelKey].cap : models.length,
    results: [], primary: { model: PRIMARY_ID, ok: false, pending: true }, synthesis: null, official: null,
    elapsedSec: null, ts: Date.now(), genQuestions: null, genDropped: 0, genMeta, library: libRefs
  };
  chat.messages.push(asstMsg);
  touchChat(chat);
  if (composer) composer.value = "";
  state.image = null; renderAttachPreview();
  autosizeComposer();
  renderChatList(); renderMessages();
  setSending(true);
  masterCtl = new AbortController();
  const signal = masterCtl.signal;
  const started = Date.now();
  const box = $("#aiMessages");
  let liveEl = box ? box.lastElementChild : null; // بلوك المساعد الحي
  const refreshLive = () => {
    if (!box) return;
    if (!liveEl || !liveEl.isConnected) {
      const blocks = box.querySelectorAll(".ai-msg.assistant");
      liveEl = blocks.length ? blocks[blocks.length - 1] : null;
      if (!liveEl) return;
    }
    const fresh = renderAssistantBlock(asstMsg);
    liveEl.replaceWith(fresh);
    liveEl = fresh;
    box.scrollTop = box.scrollHeight;
  };

  // ذاكرة المحادثة بتتبني قبل ما السؤال الجديد يتضاف
  const history = buildHistory({ messages: chat.messages.slice(0, -2) });
  // الصف الأساسي: نموذج قوي واحد يرد الأول، وباقي النماذج بتراجع وراه
  // كل نماذج المستوى بتراجع مع بعض — عشان الإجابة الموحدة تطلع من الكل مش من واحد.
  const crossModels = models.slice();

  // الإجابة الرسمية بالتوازي (على السؤال الأصلي من غير بادئة الوضع)
  const officialP = getOfficialLocal(displayQuestion).then(o => {
    asstMsg.official = o || null;
    if (o) refreshLive();
  }).catch(() => {});

  try {
    // 1) الرد الأساسي — بيظهر لوحده أول ما يوصل، من غير انتظار حد،
    // ولو الموديل الأساسي وقع بنجرّب اللي بعده على طول.
    const primaryP = (async () => {
      let last = null;
      const chain = imgMode ? ["gemini:gemini-3.5-flash-lite", "gemini:gemini-3.5-flash"] : primaryChain();
      for (const id of chain) {
        const p = await askPrimary(id, prefixed, history, effMode, signal, imgMode ? imgObj : null);
        recordLatency(p.model, p.ms, p.ok);
        if (p.ok) { asstMsg.primary = p; refreshLive(); return p; }
        last = p;
        asstMsg.primary = { model: id, ok: false, pending: true };
        refreshLive();
      }
      asstMsg.primary = last || { model: PRIMARY_ID, ok: false, error: "مفيش نموذج رد." };
      refreshLive();
      return asstMsg.primary;
    })();

    // 2) المراجعة: باقي نماذج المستوى، من غير خلاصة مولّدة
    let crossP = Promise.resolve();
    if (crossModels.length && !imgMode) {
      asstMsg.results = crossModels.map(id => ({ model: id, ok: false, pending: true }));
      crossP = askMulti({ question: prefixed, models: crossModels, level: levelKey, mode: (modeOf(effMode).serverKey) || effMode, synthesis: true, history }, signal)
        .then(async multi => {
          if (multi.multi) {
            const d = multi.data;
            asstMsg.asked = d.asked ?? crossModels.length;
            asstMsg.cap = d.cap ?? asstMsg.cap;
            asstMsg.elapsedSec = d.elapsedSec ?? null;
            asstMsg.results = (d.results || []).map(r => ({ model: r.model, ok: !!r.ok, answer: r.answer, error: r.error, ms: r.ms }));
            asstMsg.results.forEach(r => { recordLatency(r.model, r.ms || 0, r.ok); if (!r.ok) lastErrors[r.model] = r.error || ""; });
            // الإجابة الموحدة من السيرفر هي اللي تتحط في الكارت، والنماذج تفضل مقفولة تحت
            if (d.synthesis && d.synthesis.ok && d.synthesis.answer) asstMsg.synthesis = d.synthesis;
            refreshLive();
          } else {
            const fan = await askSingleFanout(crossModels, prefixed, signal);
            fan.jobs.forEach(j => j.then(() => {
              asstMsg.results = fan.results.map((r, i) => r || { model: crossModels[i], ok: false, pending: true });
              refreshLive();
            }));
            await Promise.allSettled(fan.jobs);
            asstMsg.results = fan.results.map((r, i) => r || { model: crossModels[i], ok: false, error: "الوقت خلص أو الاتصال انقطع." });
            refreshLive();
          }
        })
        .catch(e => {
          if (e && e.name === "AbortError") return;
          asstMsg.results = (asstMsg.results || []).map(r => (r && r.pending) ? { model: r.model, ok: false, error: String((e && e.message) || "حصلت مشكلة.") } : r);
        });
    }

    const primary = await primaryP;
    await crossP.catch(() => {});
    // لو الأساسي فشل، نعرض أحسن رد من المراجعة بدل ما نسيب الطالب من غير إجابة
    if (!primary.ok) {
      const best = (asstMsg.results || []).filter(r => r.ok && r.answer)[0];
      if (best) asstMsg.primary = best;
    }
    asstMsg.elapsedSec = Math.round((Date.now() - started) / 1000);
  } catch (e) {
    asstMsg.primary = { model: PRIMARY_ID, ok: false, error: (e && e.name === "AbortError") ? "اتوقف الطلب." : String((e && e.message) || "حصلت مشكلة.") };
  }
  await officialP.catch(() => {});
  // أي رد فيه أسئلة (امتحان مولّد أو غيره): تحقق، ولو كله بايظ نطلب من الموديل يعيد مرة واحدة
  {
    const want = Number((genMeta && genMeta.count) || (asstMsg.genMeta && asstMsg.genMeta.count) || 5);
    const okAns = (asstMsg.results || []).filter(r => r.ok && r.answer);
    const collect = (list) => {
      const all = []; let dropped = 0; let saw = false;
      list.forEach(r => {
        const ex = extractGenQuestions(r.answer);
        saw = saw || ex.sawJson;
        ex.valid.forEach(q => { if (!all.some(a => a.q === q.q)) all.push(q); });
        dropped += ex.dropped;
      });
      return { all, dropped, saw };
    };
    let got = collect(okAns);
    if (got.saw && !got.all.length && okAns.length) {
      const fix = "\n\n(الرد اللي فات كان فيه اختيارات مكررة أو الإجابة الصح مش من ضمن الاختيارات. رجّع JSON نضيف بس — مصفوفة من الأسئلة، كل سؤال 4 اختيارات مختلفة فعلًا، والإجابة الصح رقم من 0 لـ3، ومعاها الشرح.)";
      try {
        const again = await askPrimary(okAns[0].model, prefixed + fix, [], effMode, signal);
        if (again && again.ok && again.answer) {
          asstMsg.results.push(again);
          const g2 = collect([again]);
          if (g2.all.length) got = { all: g2.all, dropped: got.dropped + g2.dropped, saw: true };
        }
      } catch (e) {}
    }
    asstMsg.genQuestions = got.all.slice(0, want);
    asstMsg.genDropped = got.dropped;
    asstMsg.genBroken = got.saw && !got.all.length;
  }
  touchChat(chat);
  setSending(false);
  masterCtl = null;
  renderMessages(); renderChatList(); renderAdmin();
}

/* ---------- العرض: المحددات والحالة ---------- */
function renderStatus() {
  const el = $("#aiStatusLine"); if (!el) return;
  if (!REG) { el.textContent = "لسه بنجيب حالة النماذج..."; return; }
  const w = workingList().length;
  el.textContent = `شغال دلوقتي: ${w} نموذج بيجاوب فعلاً — والباقي من الـ ${REG.total} محتاج مفاتيح. البحث على الويب مش متاح.`;
}
function renderCountNote() {
  const el = $("#aiCountNote"); if (!el) return;
  if (!REG) { el.textContent = ""; return; }
  const models = effectiveModels();
  const L = REG.levels && REG.levels[prefs.level];
  el.textContent = `هيسأل ${models.length} نموذج من أصل ${L ? L.cap : models.length} في المستوى ده${L && L.cap > models.length ? " — الباقي محتاج مفاتيح" : ""}.`;
}
function renderModelPicker() {
  const box = $("#aiModelPicker"); if (!box) return;
  if (!REG) { box.innerHTML = "<p class='ai-empty'>لسه بنجيب النماذج...</p>"; return; }
  const lat = latencyMap();
  const sel = effectiveModels();
  const working = workingList();
  const needsKey = (REG.models || []).filter(m => m.status === "محتاج مفتاح").slice(0, 12);
  box.innerHTML = `<input type="search" id="aiModelSearch" placeholder="دوّر على موديل...">
    <p class="ai-hint" style="margin:0 0 6px">الشغالين الأول — اختار لحد 5 نماذج. لو مخترتش حاجة، المستوى هو اللي بيختار.</p>
    ${working.map(w => {
      const l = lat[w.id];
      return `<div class="ai-model-row" data-name="${esc((w.name + " " + w.id + " " + w.provider).toLowerCase())}">
        <input type="checkbox" data-model="${esc(w.id)}" ${sel.includes(w.id) ? "checked" : ""}>
        <label><span class="mname">${esc(w.name)}</span><span class="msub">${esc(w.provider)} • ${esc(w.id)}${l ? ` • آخر رد: ${(l.ms / 1000).toFixed(1)} ث${l.ok ? "" : " (فشل)"}` : " • لسه متجربش"}</span></label>
      </div>`;
    }).join("")}
    ${needsKey.length ? `<p class="ai-hint" style="margin:10px 0 4px">محتاج مفتاح — مش هيشتغل لحد ما يتركب مفتاحه:</p>
    ${needsKey.map(m => `<div class="ai-model-row disabled" data-name="${esc((m.name + " " + m.id + " " + m.provider).toLowerCase())}">
      <input type="checkbox" disabled>
      <label><span class="mname">${esc(m.name || m.id)}</span><span class="msub">${esc(m.provider)} • محتاج مفتاح</span></label>
    </div>`).join("")}` : ""}
    <p class="ai-hint" style="margin:8px 0 0">إجمالي السجل: ${esc(REG.total)} نموذج — ${esc((REG.counts && REG.counts["شغال في المساعد"]) || 0)} شغال، ${esc((REG.counts && REG.counts["محتاج مفتاح"]) || 0)} محتاج مفتاح، ${esc((REG.counts && REG.counts["في الكتالوج"]) || 0)} في الكتالوج.</p>`;
  const search = $("#aiModelSearch");
  if (search) search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    box.querySelectorAll(".ai-model-row").forEach(row => {
      row.style.display = !q || (row.dataset.name || "").includes(q) ? "" : "none";
    });
  });
  box.querySelectorAll("input[type=checkbox][data-model]").forEach(cb => cb.addEventListener("change", () => {
    const checked = Array.from(box.querySelectorAll("input[type=checkbox][data-model]:checked")).map(x => x.dataset.model);
    if (checked.length > 5) { cb.checked = false; toast("أقصى عدد 5 نماذج في نفس الوقت."); return; }
    prefs.selectedModels = checked.length ? checked : null;
    savePrefs(); renderCountNote();
  }));
}
function renderLevelPicker() {
  const box = $("#aiLevelPicker"); if (!box) return;
  box.innerHTML = UI_LEVELS.map(l => {
    const L = REG && REG.levels && REG.levels[l.key];
    const sub = L ? `هيسأل ${L.asked} نموذج من أصل ${L.cap} — ميزانية ${L.budgetSec} ثانية` : l.desc;
    return `<button class="ai-level-row ${prefs.level === l.key ? "on" : ""}" data-level="${esc(l.key)}"><b>${esc(l.label)}</b><small>${esc(sub)}</small></button>`;
  }).join("");
  box.querySelectorAll("[data-level]").forEach(b => b.addEventListener("click", () => {
    setLevel(b.dataset.level);
    box.hidden = true;
  }));
}
function setLevel(k) {
  prefs.level = k; prefs.selectedModels = null; // المستوى هو اللي بيختار النماذج
  savePrefs(); renderLevelPicker(); renderModelPicker(); renderCountNote();
  const btn = $("#aiLevelBtn"); if (btn) btn.textContent = "المستوى: " + levelOf(k).label + " ▾";
}
function setMode(k) {
  prefs.mode = k; savePrefs();
  $$("#aiModeRow .ai-mode-chip").forEach(c => c.classList.toggle("on", c.dataset.mode === k));
  const genRow = $("#aiExamGenRow"); if (genRow) genRow.hidden = k !== "examgen";
  if (k === "image") toast("ارفع صورة سؤال — هنقرا النص منها بالذكاء الاصطناعي وتراجعه قبل ما نسأل. Groq مبيقراش صور، فهنسأل Gemini بس.");
}
function renderModes() {
  const row = $("#aiModeRow"); if (!row) return;
  row.innerHTML = MODES.map(m => `<button class="ai-mode-chip ${prefs.mode === m.key ? "on" : ""}" data-mode="${esc(m.key)}">${esc(m.label)}</button>`).join("");
  row.querySelectorAll(".ai-mode-chip").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  const genRow = $("#aiExamGenRow"); if (genRow) genRow.hidden = prefs.mode !== "examgen";
}
function renderAdmin() {
  const el = $("#aiAdmin"); if (!el) return;
  if (!REG) {
    el.innerHTML = `<h3>حالة المساعد الذكي</h3><p class="muted">لسه بنجيب حالة النماذج...</p>`;
    return;
  }
  const provs = {};
  workingList().forEach(w => { (provs[w.provider] = provs[w.provider] || []).push(w.name); });
  const provStatusLabel = { working: "شغال", "needs-key": "محتاج مفتاح", "not-configured": "مش مهيأ", catalog: "في الكتالوج" };
  const provName = { gemini: "Gemini", groq: "Groq", openai: "OpenAI", anthropic: "Anthropic", openrouter: "OpenRouter", hf: "Hugging Face" };
  const providerRows = Array.isArray(REG.providers) && REG.providers.length
    ? REG.providers.map(p => {
        const names = workingList().filter(w => w.provider.toLowerCase() === String(p.id).toLowerCase()).map(w => w.name);
        return `<tr><td>${esc(provName[p.id] || p.id)}</td><td>${names.length ? names.map(esc).join("، ") : "—"}</td><td>${esc(provStatusLabel[p.status] || p.status)}</td></tr>`;
      }).join("")
    : Object.entries(provs).map(([p, names]) => `<tr><td>${esc(p)}</td><td>${names.map(esc).join("، ")}</td><td>شغال</td></tr>`).join("");
  const lat = latencyMap();
  const levelsRows = Object.entries(REG.levels || {}).map(([k, L]) =>
    `<tr><td>${esc(levelOf(k).label)}</td><td>${esc(L.asked)} من أصل ${esc(L.cap)}</td><td>${esc(L.budgetSec)} ث</td></tr>`).join("");
  const latRows = workingList().map(w => {
    const l = lat[w.id];
    const err = lastErrors[w.id];
    return `<tr><td>${esc(w.name)}</td><td>${esc(w.provider)}</td><td>${l ? ((l.ms / 1000).toFixed(1) + " ث" + (l.ok ? "" : " — آخر محاولة فشلت")) : "لسه متجربش"}</td><td>${err ? esc(friendlyError(err)) : "—"}</td></tr>`;
  }).join("");
  el.innerHTML = `<h3>حالة المساعد الذكي</h3>
    <p class="muted">البيانات دي من السجل الحقيقي — ومفيش أي مفتاح بيظهر هنا أبداً.</p>
    <table><tr><th>الشركة</th><th>النماذج الشغالة</th><th>الحالة</th></tr>
    ${providerRows}
    <tr><td>البحث على الويب</td><td>—</td><td>مش متاح</td></tr></table>
    <p class="muted" style="margin-top:10px">إجمالي السجل: ${esc(REG.total)} نموذج — شغال: ${esc((REG.counts && REG.counts["شغال في المساعد"]) || 0)}، متصل في السجل: ${esc((REG.counts && REG.counts["متصل في السجل"]) || 0)}، محتاج مفتاح: ${esc((REG.counts && REG.counts["محتاج مفتاح"]) || 0)}، في الكتالوج: ${esc((REG.counts && REG.counts["في الكتالوج"]) || 0)}.</p>
    <h3 style="margin-top:14px">حدود كل مستوى</h3>
    <table><tr><th>المستوى</th><th>بيسأل</th><th>الميزانية</th></tr>${levelsRows}</table>
    <p class="muted">إعدادات العميل: مهلة كل نموذج 25 ثانية — أقصى 5 نماذج في نفس الوقت.</p>
    <h3 style="margin-top:14px">آخر زمن استجابة وفشل</h3>
    <table><tr><th>الموديل</th><th>الشركة</th><th>آخر رد</th><th>آخر خطأ</th></tr>${latRows}</table>`;
}

/* ---------- الإرفاق: صورة + PDF ---------- */
function renderAttachPreview() {
  const box = $("#aiAttachPreview"); if (!box) return;
  const img = state.image;
  if (!img) { box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  box.innerHTML = `${img.dataUrl ? `<img src="${img.dataUrl}" alt="صورة السؤال">` : ""}
    <div class="txt">
      <b>${esc(img.name || "صورة")}</b><br>
      ${img.extractedText
        ? `<span>${img.source === "vision" ? "✅ النص اتقرا بالذكاء الاصطناعي — راجعه في الرسالة قبل الإرسال." : "⚠️ قراءة احتياطية من جهازك — ممكن تكون مش دقيقة، راجعها كويس قبل الإرسال."}</span>`
        : `<span>بنقرا النص من الصورة...</span>`}
      ${img.error ? `<br><span style="color:var(--ai-red)">${esc(img.error)}</span>` : ""}
    </div>
    <button class="ai-mini-btn" id="aiAttachRemove">✕ إزالة</button>`;
  const rm = $("#aiAttachRemove");
  if (rm) rm.addEventListener("click", () => { state.image = null; renderAttachPreview(); });
}
async function handleImageFile(file) {
  if (!file || !file.type || file.type.indexOf("image/") !== 0) { toast("ارفع صورة (JPG أو PNG)."); return; }
  setMode("image");
  let dataUrl;
  try { dataUrl = await fileToDataURL(file); }
  catch { toast("مقدرناش نقرا الصورة."); return; }
  state.image = { mime: file.type, data: dataUrlParts(dataUrl).data, dataUrl, name: file.name, extractedText: null, source: null, error: null };
  renderAttachPreview();
  // من غير «استخرج النص»: الصورة بتروح للموديل وهو بيقراها ويحلها في نفس الطلب.
  toast("الصورة اترفعت — ابعت على طول وأنا هحلها من الصورة نفسها.");
  const ta = $("#aiComposer");
  if (ta && !ta.value.trim()) { ta.value = "حل السؤال اللي في الصورة"; autosizeComposer(); }
}
async function handlePdfFile(file) {
  if (typeof window.pdfjsLib === "undefined") { toast("قارئ الـ PDF مش متاح دلوقتي — جرّب تاني."); return; }
  toast("بنستخرج النص من الـ PDF على جهازك...");
  try {
    const buf = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
    const parts = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 6); i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      parts.push(tc.items.map(it => it.str).join(" "));
    }
    const text = parts.join("\n").slice(0, 12000).trim();
    if (!text) { toast("الملف مفيهوش نص واضح نقدر نقراه."); return; }
    const c = $("#aiComposer");
    c.value = (c.value ? c.value + "\n\n" : "") + "من الملف «" + file.name + "»:\n" + text;
    autosizeComposer();
    toast("النص اتحط في الرسالة — راجعه وعدّله قبل الإرسال (مش هيتبعت لوحده).");
  } catch {
    toast("مقدرناش نقرا الملف ده — جرّب ملف تاني.");
  }
}

/* ---------- الإملاء الصوتي (Web Speech API بس — لو موجود فعلاً) ---------- */
let recog = null;
function setupVoice() {
  const btn = $("#aiMicBtn"); if (!btn) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { btn.hidden = true; return; } // مش موجود = الزرار مخفي، ومبنفبركش حاجة
  btn.hidden = false;
  btn.addEventListener("click", () => {
    if (state.listening && recog) { try { recog.stop(); } catch {} return; }
    try {
      recog = new SR();
      recog.lang = "ar-EG";
      recog.interimResults = false;
      recog.maxAlternatives = 1;
      recog.onresult = e => {
        const t = e.results && e.results[0] && e.results[0][0] ? e.results[0][0].transcript : "";
        if (t) {
          const c = $("#aiComposer");
          c.value = (c.value ? c.value + " " : "") + t;
          autosizeComposer(); c.focus();
        }
      };
      recog.onerror = () => { state.listening = false; btn.classList.remove("ai-mic-on"); btn.textContent = "🎙"; };
      recog.onend = () => { state.listening = false; btn.classList.remove("ai-mic-on"); btn.textContent = "🎙"; };
      recog.start();
      state.listening = true;
      btn.classList.add("ai-mic-on"); btn.textContent = "⏹";
      toast("بنسمعك... اتكلم دلوقتي.");
    } catch { toast("الإملاء الصوتي مش متاح على جهازك."); }
  });
}

/* ---------- أدوات واجهة ---------- */
function autosizeComposer() {
  const c = $("#aiComposer"); if (!c) return;
  c.style.height = "auto";
  c.style.height = Math.min(c.scrollHeight, 160) + "px";
}
function applyTheme() {
  const ws = $("#aiWorkspace"); if (!ws) return;
  ws.dataset.theme = prefs.theme || "light";
  const btn = $("#aiThemeBtn");
  if (btn) btn.textContent = prefs.theme === "dark" ? "☀️" : "🌙";
}

/* ---------- تشغيل ---------- */
function init() {
  const ws = $("#aiWorkspace");
  if (!ws) return; // مش في صفحة المساعد
  applyTheme();
  renderModes();
  renderModelPicker();
  renderLevelPicker();
  renderCountNote();
  renderStatus();
  renderAdmin();
  const chats = loadChats();
  if (!chats.length) newChat(false);
  else currentChatId = chats.slice().sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt))[0].id;
  renderChatList();
  renderMessages();

  const lvlBtn = $("#aiLevelBtn");
  if (lvlBtn) lvlBtn.textContent = "المستوى: " + levelOf(prefs.level).label + " ▾";
  const modelBtn = $("#aiModelBtn");
  if (modelBtn) modelBtn.textContent = "النماذج ▾";

  $("#aiThemeBtn").addEventListener("click", () => {
    prefs.theme = prefs.theme === "dark" ? "light" : "dark";
    savePrefs(); applyTheme();
  });
  $("#aiNewChatBtn").addEventListener("click", () => { newChat(true); $("#aiComposer").focus(); });
const aiPlusBtn = $("#aiPlusBtn"), aiActions = $("#aiActions");
if (aiPlusBtn && aiActions) {
  aiPlusBtn.addEventListener("click", () => {
    const open = aiActions.hidden;
    aiActions.hidden = !open;
    aiPlusBtn.classList.toggle("on", open);
    aiPlusBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });
}
const aiOptionsBtn = $("#aiOptionsBtn");
if (aiOptionsBtn) aiOptionsBtn.addEventListener("click", () => {
  $("#aiModeRow").classList.toggle("open");
  const gen = $("#aiExamGenRow"); if (gen) gen.classList.toggle("open");
  const ctl = $(".ai-controls-row"); if (ctl) ctl.classList.toggle("open");
});
  $("#aiSideToggle").addEventListener("click", () => $("#aiSidebar").classList.toggle("open"));
  $("#aiChatSearch").addEventListener("input", renderChatList);
  $("#aiExportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(loadChats(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "nebras-chats.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $("#aiModelBtn").addEventListener("click", () => {
    const p = $("#aiModelPicker");
    $("#aiLevelPicker").hidden = true;
    p.hidden = !p.hidden;
    if (!p.hidden) renderModelPicker();
  });
  $("#aiLevelBtn").addEventListener("click", () => {
    const p = $("#aiLevelPicker");
    $("#aiModelPicker").hidden = true;
    p.hidden = !p.hidden;
    if (!p.hidden) renderLevelPicker();
  });
  const composer = $("#aiComposer");
  composer.addEventListener("input", autosizeComposer);
  composer.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendCurrent(); }
  });
  composer.addEventListener("dragover", e => { e.preventDefault(); });
  composer.addEventListener("drop", e => {
    e.preventDefault();
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) handleImageFile(f);
  });
  $("#aiSendBtn").addEventListener("click", () => sendCurrent());
  $("#aiStopBtn").addEventListener("click", () => {
    if (masterCtl) masterCtl.abort();
  });
  $("#aiImgBtn").addEventListener("click", () => $("#aiImgInput").click());
  const genBtn = $("#aiGenBtn");
  if (genBtn) genBtn.addEventListener("click", () => {
    const c = $("#aiComposer");
    generateImageFrom(c ? c.value : "");
  });
  $("#aiImgInput").addEventListener("change", e => {
    const f = e.target.files[0];
    if (f) handleImageFile(f);
    e.target.value = "";
  });
  $("#aiPdfBtn").addEventListener("click", () => $("#aiPdfInput").click());
  $("#aiPdfInput").addEventListener("change", e => {
    const f = e.target.files[0];
    if (f) handlePdfFile(f);
    e.target.value = "";
  });
  setupVoice();
  loadModels();
  // إعادة تحميل حالة النماذج كل 5 دقايق عشان الأرقام تفضل صادقة
  setInterval(loadModels, 5 * 60 * 1000);
}

window.NebrasAI = {
  init, send: sendCurrent, setMode, setLevel, newChat,
  visionRead, readImageText, ocrFallback, fileToDataURL,
  get models() { return REG; },
  get working() { return workingList(); }
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
})();
