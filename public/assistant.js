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
  { key: "teacher", label: "👨‍🏫 معلم",        prefix: "اشرح الدرس ده بالعربي المصري البسيط خطوة بخطوة، مع مثال من الحياة، وبعدين اسألني سؤال تدريبي قصير. الدرس/السؤال: " },
  { key: "solver",  label: "✏️ حلّال امتحانات", prefix: "حل السؤال ده خطوة بخطوة بالعربي المصري، واشرح كل خطوة ليه، وفي الآخر قول الإجابة النهائية بوضوح. السؤال: " },
  { key: "image",   label: "🖼 حل من صورة",     prefix: "" },
  { key: "examgen", label: "📝 ولّد امتحان",    prefix: "" },
  { key: "revision",label: "🔁 مراجعة غلطاتي",  prefix: "" },
  { key: "steps",   label: "🪜 خطوة بخطوة",    prefix: "حل خطوة بخطوة بالتفصيل، كل خطوة في سطر لوحدها مع سببها. السؤال: " },
  { key: "socratic",label: "❓ سقراطي",        prefix: "متجاوبش على طول — اسألني سؤال واحد في كل مرة يقودني للإجابة بنفسي، واستنى ردي قبل السؤال اللي بعده. السؤال: " }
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
const modelDisplay = id => {
  const w = workingList().find(x => x.id === id);
  return w ? w.name + " (" + w.provider + ")" : id;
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
    <span class="t" title="${esc(c.title)}">${c.pinned ? "📌 " : ""}${esc(c.title)}</span>
    <button class="mini" data-act="pin" title="${c.pinned ? "إلغاء التثبيت" : "تثبيت"}">${c.pinned ? "📌" : "📍"}</button>
    <button class="mini" data-act="rename" title="تغيير الاسم">✏️</button>
    <button class="mini" data-act="del" title="حذف">🗑</button>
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
  "اشرح لي الفرق بين الكشف عن الكاتيونات والأنيونات",
  "ليه زيادة الحرارة بتسرّع التفاعل؟",
  "اشرح قاعدة لوشاتلييه بمثال"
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
      <button class="ai-action" data-act="solve">✏️ حل سؤال</button>
      <button class="ai-action" data-act="image">🖼 حل من صورة</button>
      <button class="ai-action" data-act="examgen">📝 ولّد لي امتحان</button>
      <button class="ai-action" data-act="revision">🔁 راجع غلطاتي</button>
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
  else if (act === "examgen") { setMode("examgen"); c.value = "الكشف عن الكاتيونات"; }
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
    else box.appendChild(renderAssistantBlock(m));
  });
  box.scrollTop = box.scrollHeight;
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
  copyBtn.className = "ai-mini-btn"; copyBtn.textContent = "📋 نسخ";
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
    rb.className = "ai-mini-btn"; rb.textContent = "↻ إعادة المحاولة";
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
    body.textContent = r.answer;
  } else {
    body.className = "ai-model-err";
    body.textContent = "الموديل ده مش متاح دلوقتي: " + friendlyError(r.error);
  }
  d.appendChild(body);
  return d;
}
function renderAssistantBlock(m) {
  const wrap = document.createElement("div");
  wrap.className = "ai-msg assistant";
  const ok = (m.results || []).filter(r => r.ok);
  const fail = (m.results || []).filter(r => !r.ok);
  const cons = consensusInfo(m.results || []);
  const meta = `<div class="ai-msg-meta">
    <span>سألنا <b>${esc(m.asked ?? (m.results || []).length)}</b> نموذج من أصل <b>${esc(m.cap ?? m.asked ?? "?")}</b>${m.cap && m.asked != null && m.cap > m.asked ? " — الباقي محتاج مفاتيح لسه متركبتش" : ""}</span>
    ${m.elapsedSec != null ? `<span>⏱ ${esc(m.elapsedSec)} ث</span>` : ""}
    <span>المستوى: ${esc(levelOf(m.level).label)} • الوضع: ${esc(modeOf(m.mode).label)}</span>
  </div>`;
  let html = meta;
  if (m.official) html += officialCard(m.official);
  // الخلاصة: من السيرفر لو موجودة، وإلا أقرب رد لاتفاق النماذج (موسوم بصراحة)
  if (m.synthesis && m.synthesis.ok && m.synthesis.answer) {
    html += `<div class="ai-best"><h3>⭐ الخلاصة (من السيرفر)</h3><div class="ai-answer">${esc(m.synthesis.answer)}</div>
      <p class="ai-msg-meta">بموديل ${esc(modelDisplay(m.synthesis.model || ""))} — الخلاصة دي مبنية على ردود النماذج اللي تحت.</p></div>`;
  } else if (m.synthesis && m.synthesis.ok === false) {
    html += `<p class="ai-note">⚠️ الخلاصة فشلت (${esc(friendlyError(m.synthesis.error))}) — دي ردود النماذج زي ما هي من غير خلاصة.</p>`;
  } else if (cons && cons.agree && cons.best) {
    html += `<div class="ai-best"><h3>⭐ الإجابة الأقرب لاتفاق النماذج</h3><div class="ai-answer">${esc(cons.best.answer)}</div>
      <p class="ai-msg-meta">دي مش خلاصة مولّدة — ده رد ${esc(modelDisplay(cons.best.model))}، وباقي النماذج متفقة معاه أكتر من غيره (تشابه نصي ${Math.round(cons.maxPair * 100)}%).</p></div>`;
  }
  if (cons) {
    html += `<div class="ai-consensus"><h4>⚖️ إيه اللي النماذج متفقة عليه وإيه المختلف فيه؟</h4>
      <p><span class="supported">✅ مدعوم من أكتر من نموذج:</span></p>
      <ul>${cons.supported.map(id => `<li>${esc(modelDisplay(id))}</li>`).join("")}</ul>
      ${cons.disputed.length ? `<p><span class="disputed">⚠️ مختلف عن الأغلبية:</span></p><ul>${cons.disputed.map(id => `<li>${esc(modelDisplay(id))}</li>`).join("")}</ul>` : "<p>مفيش اختلاف واضح بين النماذج في الرد ده.</p>"}
      <p class="fine">الاتفاق لوحده مش دليل صحة — لو السؤال من بنك الأسئلة، الإجابة الرسمية اللي فوق هي المرجع. ولو النماذج اختلفت، متعتمدش على رد واحد.</p></div>`;
  } else if (ok.length === 1) {
    html += `<p class="ai-note"><b>نموذج واحد بس اللي جاوب</b> — الإجابة دي مش متأكدة، لأن مفيش نموذج تاني يأكدها.</p>`;
  }
  if (m.official) {
    const disagreeing = ok.filter(r => !agreesLocal(r.answer, m.official));
    if (disagreeing.length) html += `<p class="ai-warn"><b>⚠️ ${disagreeing.length} من النماذج قال إجابة مختلفة عن نموذج الإجابة الرسمي</b> — اعتمد الإجابة الرسمية اللي فوق، ومتعتمدش على ردودهم دي.</p>`;
  }
  if (m.genQuestions && m.genQuestions.length) {
    html += `<div class="ai-models">${m.genQuestions.map((g, i) => `<div class="ai-gen-q">
      <p>س${i + 1}: ${esc(g.q)}</p>
      ${g.choices.map((c, ci) => `<span class="choice ${ci === g.correct ? "right" : ""}">${["أ", "ب", "ج", "د"][ci]}) ${esc(c)}</span>`).join("")}
      ${g.explanation ? `<p class="ai-msg-meta"><b>الشرح:</b> ${esc(g.explanation)}</p>` : ""}
    </div>`).join("")}</div>
    ${m.genDropped ? `<p class="ai-note">اترفض ${esc(m.genDropped)} سؤال من اللي رجّعهم الموديل عشان إجابتهم مش من ضمن الاختيارات أو الصيغة مش مظبوطة.</p>` : ""}`;
  }
  if (!ok.length && !m.genQuestions) {
    html += `<p class="ai-warn">مفيش نموذج جاوب دلوقتي — جرّب تاني بعد شوية، أو جرّب مستوى تاني.</p>`;
  }
  wrap.innerHTML = html;
  const modelsBox = document.createElement("div");
  modelsBox.className = "ai-models";
  (m.results || []).forEach(r => modelsBox.appendChild(modelCard(r, m.official, (modelId) => retryModel(m, modelId, wrap))));
  wrap.appendChild(modelsBox);
  const actions = document.createElement("div");
  actions.className = "ai-msg-actions";
  const retryBtn = document.createElement("button");
  retryBtn.className = "ai-mini-btn"; retryBtn.textContent = "↻ إعادة السؤال";
  retryBtn.addEventListener("click", () => { if (!sending) sendCurrent(m.question, { mode: m.mode, level: m.level, built: true, displayText: m.displayQuestion }); });
  const copyAll = document.createElement("button");
  copyAll.className = "ai-mini-btn"; copyAll.textContent = "📋 نسخ كل الردود";
  copyAll.addEventListener("click", () => copyText(ok.map(r => modelDisplay(r.model) + ":\n" + r.answer).join("\n\n")));
  actions.appendChild(retryBtn); actions.appendChild(copyAll);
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

/* ---------- توليد امتحان: تحقق من الأسئلة ---------- */
function extractGenQuestions(answerText) {
  const m = String(answerText || "").match(/\[[\s\S]*\]/);
  if (!m) return { valid: [], dropped: 0 };
  let arr;
  try { arr = JSON.parse(m[0]); } catch { return { valid: [], dropped: 0 }; }
  if (!Array.isArray(arr)) return { valid: [], dropped: 0 };
  const valid = [], dropped = { n: 0 };
  arr.forEach(x => {
    // يقبل شكل السيرفر (question/answer) وشكل العميل القديم (q/correct).
    // answer ممكن تبقى رقم 0-3 أو نص الإجابة نفسه — لازم تبقى من ضمن الاختيارات.
    const qText = x && (typeof x.question === "string" ? x.question : x.q);
    const choices = x && x.choices;
    const ans = x ? (x.answer !== undefined ? x.answer : x.correct) : undefined;
    let correct = -1;
    if (typeof ans === "number" && Number.isInteger(ans) && ans >= 0 && ans < 4) correct = ans;
    else if (typeof ans === "string" && Array.isArray(choices) && choices.includes(ans)) correct = choices.indexOf(ans);
    const okQ = x && typeof qText === "string" && qText.trim()
      && Array.isArray(choices) && choices.length === 4
      && choices.every(c => typeof c === "string" && c.trim())
      && correct >= 0;
    if (okQ) valid.push({ q: qText.trim(), choices: choices.map(c => c.trim()), correct, explanation: typeof x.explanation === "string" ? x.explanation : "" });
    else dropped.n++;
  });
  return { valid, dropped: dropped.n };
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
    const topic = question || "الباب الثاني: التحليل الكيميائي";
    const count = ($("#aiGenCount") ? $("#aiGenCount").value : "5");
    const diff = ($("#aiGenDiff") ? $("#aiGenDiff").value : "متوسط");
    genMeta = { topic, count, diff };
    question = `ولّد ${count} أسئلة اختيار من متعدد بالعربي المصري لتالتة ثانوي 2027 عن موضوع «${topic}» (مستوى الصعوبة: ${diff}). رد بـ JSON بس، من غير أي كلام تاني: [{"question":"...","choices":["...","...","...","..."],"answer":0,"explanation":"..."}] — لازم كل سؤال فيه 4 اختيارات والإجابة الصحيحة (answer) تبقى رقم الاختيار الصحيح من 0 لـ 3.`;
  }
  if (!question) { toast(modeKey === "image" ? "ارفع صورة سؤال الأول أو اكتب سؤالك." : "اكتب سؤالك الأول."); return; }
  if (!REG) { toast("لسه بنجهز النماذج... جرّب تاني بعد ثواني."); return; }

  // وضع الصورة: لازم نص مقروء من الصورة (اتقرا واتصحح في صندوق الإرفاق)
  let models = effectiveModels();
  if (builtMode && modeKey === "image") {
    // إعادة سؤال من صورة: الصور بصرية — Gemini بس.
    models = models.filter(modelIsVision);
    if (!models.length) models = ["gemini:gemini-3.5-flash-lite"];
  }
  if (!builtMode && modeKey === "image") {
    if (!state.image || !state.image.extractedText) {
      toast("ارفع صورة سؤال الأول — هنقرا النص منها وتراجعه قبل ما نسأل.");
      $("#aiImgInput").click();
      return;
    }
    // الصور بصرية: Gemini بس — Groq نماذج نصية ومبتقراش صور.
    models = models.filter(modelIsVision);
    if (!models.length) models = ["gemini:gemini-3.5-flash-lite"];
    question = "حل السؤال ده خطوة بخطوة بالعربي المصري، واشرح كل خطوة ليه (النص اتقرا من صورة السؤال): " + state.image.extractedText + (question !== state.image.extractedText ? "\nملاحظة من الطالب: " + question : "");
  }
  const displayQuestion = builtMode
    ? ((presetOpts && presetOpts.displayText) || question)
    : modeKey === "revision" ? "🔁 مراجعة غلطاتي في الامتحانات"
    : modeKey === "examgen" ? ("📝 ولّد امتحان عن: " + (genMeta ? genMeta.topic : question))
    : (presetQuestion != null ? presetQuestion : (composer ? composer.value.trim() : question));
  const prefixed = builtMode ? question
    : (mode.prefix && modeKey !== "examgen" && modeKey !== "revision" && modeKey !== "image" ? mode.prefix + question : question);

  let chat = currentChat();
  if (!chat) chat = newChat(false);
  if (!chat.messages.length || chat.title === "محادثة جديدة") chat.title = chatTitleFrom(displayQuestion);
  const userMsg = { role: "user", text: modeKey === "image" ? ("🖼 سؤال من صورة: " + (state.image && state.image.extractedText ? state.image.extractedText : displayQuestion)) : displayQuestion, ts: Date.now() };
  chat.messages.push(userMsg);
  const asstMsg = {
    role: "assistant", question: prefixed, displayQuestion, mode: modeKey, level: levelKey,
    asked: models.length, cap: (REG.levels && REG.levels[levelKey]) ? REG.levels[levelKey].cap : models.length,
    results: models.map(id => ({ model: id, ok: false, pending: true })), synthesis: null, official: null,
    elapsedSec: null, ts: Date.now(), genQuestions: null, genDropped: 0, genMeta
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

  // الإجابة الرسمية بالتوازي (على السؤال الأصلي من غير بادئة الوضع)
  const officialP = getOfficialLocal(displayQuestion).then(o => {
    asstMsg.official = o || null;
    if (o) refreshLive();
  }).catch(() => {});

  try {
    // وضع الصورة اتقرا على مستوى العميل أصلاً (vision-read → نص)، فالحل
    // بيتبعت كسؤال نصي عادي بوضع solver — مش بوضع image (اللي بيطلب صورة).
    const multi = await askMulti({ question: prefixed, models, level: levelKey, mode: modeKey === "image" ? "solver" : modeKey, synthesis: true }, signal);
    if (multi.multi) {
      const d = multi.data;
      asstMsg.asked = d.asked ?? models.length;
      asstMsg.cap = d.cap ?? asstMsg.cap;
      asstMsg.elapsedSec = d.elapsedSec ?? Math.round((Date.now() - started) / 1000);
      asstMsg.results = (d.results || []).map(r => ({ model: r.model, ok: !!r.ok, answer: r.answer, error: r.error, ms: r.ms }));
      asstMsg.synthesis = d.synthesis || null;
      asstMsg.results.forEach(r => { recordLatency(r.model, r.ms || 0, r.ok); if (!r.ok) lastErrors[r.model] = r.error || ""; });
    } else {
      // توزيع على مستوى العميل — البطاقات بتتحدث وهي بتوصل
      const fan = await askSingleFanout(models, prefixed, signal);
      fan.jobs.forEach(j => j.then(() => {
        asstMsg.results = fan.results.map((r, i) => r || { model: models[i], ok: false, pending: true });
        refreshLive();
      }));
      await Promise.allSettled(fan.jobs);
      asstMsg.elapsedSec = Math.round((Date.now() - started) / 1000);
      asstMsg.results = fan.results.map((r, i) => r || { model: models[i], ok: false, error: "الوقت خلص أو الاتصال انقطع." });
    }
  } catch (e) {
    if (e && e.name === "AbortError") {
      asstMsg.results = asstMsg.results.map(r => (r && r.pending) ? { model: r.model, ok: false, error: "اتوقف الطلب." } : r);
      asstMsg.elapsedSec = Math.round((Date.now() - started) / 1000);
    } else {
      asstMsg.results = asstMsg.results.map(r => (r && r.pending) ? { model: r.model, ok: false, error: String((e && e.message) || "حصلت مشكلة.") } : r);
    }
  }
  await officialP.catch(() => {});
  // توليد امتحان: تحقق من كل سؤال — الإجابة لازم تبقى من ضمن الاختيارات
  if (modeKey === "examgen") {
    const all = [];
    let dropped = 0;
    (asstMsg.results || []).filter(r => r.ok && r.answer).forEach(r => {
      const ex = extractGenQuestions(r.answer);
      ex.valid.forEach(q => { if (!all.some(a => a.q === q.q)) all.push(q); });
      dropped += ex.dropped;
    });
    asstMsg.genQuestions = all.slice(0, Number((genMeta && genMeta.count) || (asstMsg.genMeta && asstMsg.genMeta.count) || 5));
    asstMsg.genDropped = dropped;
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
  const res = await readImageText(file, dataUrl);
  if (!state.image) return; // المستخدم شال الصورة أثناء القراءة
  if (res.text) {
    state.image.extractedText = res.text;
    state.image.source = res.source;
    state.image.error = null;
    const c = $("#aiComposer");
    if (c && !c.value.trim()) { c.value = res.text; autosizeComposer(); }
    toast(res.source === "vision" ? "النص اتقرا من الصورة — راجعه قبل الإرسال." : "دي قراءة احتياطية من جهازك — راجعها كويس، ممكن تكون مش دقيقة.");
  } else {
    state.image.error = res.note;
    toast("مقدرناش نقرا الصورة — اكتب نص السؤال يدوياً.");
  }
  renderAttachPreview();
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
