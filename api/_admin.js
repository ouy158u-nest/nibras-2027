// api/_admin.js — NEBRAS admin panel core (platform-agnostic, zero JavaScript).
//
// Server-rendered HTML forms only. No <script> is ever emitted. The core never
// parses raw HTTP: wrappers pass parsed { method, headers, fields, files, env,
// url, query, basePath } and get back { status, headers, body } where body is a
// full HTML string (UTF-8) or a Uint8Array for binary downloads.
// Persistence goes ONLY through api/_store.js (KV when bound, static fallback).
// Secrets are NEVER printed, logged, or written anywhere: the passcode is read
// from env.ADMIN_PASSCODE only, compared constant-time, and used as the HMAC
// key for the session cookie. No lockout is implemented (known limitation).
import {
  getQuestions, getKey, saveQuestions, saveKey,
  getLibraryIndex, saveLibraryIndex, getLibraryFile, saveLibraryFile,
  deleteLibraryFile, kvBinding,
  getStructureDraft, saveStructureDraft,
  getStructurePublishRequest, saveStructurePublishRequest
} from "./_store.js";
import { REGISTRY } from "./_registry.js";
import { WORKING, LEVELS } from "./_providers.js";

export const COOKIE_NAME = "nibras_admin";
export const SESSION_SECONDS = 12 * 60 * 60; // 12h
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_YEARS = ["2024", "2025", "2026", "2027"];
export const CONTENT_RULE = "أي ملف أو ملخص أو امتحان يترفع على المنصة لازم يكون من منهج تالتة ثانوي بتاع سنين 24 و25 و26 و27 بس (2023/2024 لحد 2026/2027)، ومفيش حاجة برّه المنهج ده.";
export const LIVE_SITE_URL = "https://nibras-2027.pages.dev/index.html";

// ---------------------------------------------------------------------------
// Site structure — the REAL tabs/sections, enumerated from
// public/index.html (<nav id="nav"> buttons + <section id="tab-*">) and
// public/app.js (goTab). Nothing here is invented: 11 tabs, in site order.
// ---------------------------------------------------------------------------
export const SITE_SECTIONS = [
  { id: "home", label: "الرئيسية" },
  { id: "subjects", label: "المواد" },
  { id: "bank", label: "بنك الأسئلة" },
  { id: "exams", label: "امتحاناتي" },
  { id: "ai", label: "المساعد الذكي" },
  { id: "photo", label: "حل من صورة" },
  { id: "library", label: "مكتبتي" },
  { id: "analytics", label: "تحليلي" },
  { id: "plan", label: "خطتي" },
  { id: "registry", label: "سجل النماذج" },
  { id: "settings", label: "الإعدادات" }
];
export const SITE_SECTION_IDS = new Set(SITE_SECTIONS.map(s => s.id));
export const BACKUP_PROCEDURE = "قبل تطبيق أي تغيير بنيوي معتمد، المنسق بينسخ شجرة ~/workspace/nibras-cloudflare/ كلها لمجلد نسخة احتياطية باسم فيه التاريخ والوقت (مثال: ~/workspace/nibras-backup-YYYY-MM-DD-HHMM/)، وبعدين بيطبّق التعديل على ملفات الريبو ويعيد النشر ويتأكد. لو التعديل طلع غلط، الرجوع بيكون باستعادة الملفات من مجلد النسخة الاحتياطية وإعادة النشر.";

// Basic sanitizer for custom-section HTML. LIMITS (honest): this strips
// <script>/<iframe> blocks, on* event attributes and javascript: URLs, but
// it is NOT a full HTML sanitizer — it does not parse the DOM, so exotic
// encodings / nested tricks could slip past it. Custom HTML is only ever
// shown inside a draft preview or after coordinator review, never applied
// live by the admin itself.
export function sanitizeCustomHtml(html) {
  let out = String(html ?? "");
  out = out.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  out = out.replace(/<script\b[^>]*\/?>/gi, "");
  out = out.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, "");
  out = out.replace(/<iframe\b[^>]*\/?>/gi, "");
  out = out.replace(/<object\b[^>]*>[\s\S]*?<\/object\s*>/gi, "");
  out = out.replace(/<embed\b[^>]*\/?>/gi, "");
  // on* event attributes: onload="...", onclick='...', onerror=... etc.
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // javascript: URLs in href/src/action etc.
  out = out.replace(/(\s+(?:href|src|action)\s*=\s*["']?)\s*javascript:[^"'\s>]*/gi, "$1#");
  return out;
}

function draftOrderOf(draft, id, fallback) {
  const ov = draft && draft.overrides ? draft.overrides[id] : null;
  return ov && Number.isInteger(ov.order) ? ov.order : fallback;
}

// Pure string surgery on index.html: applies a structure draft to a copy of
// the live HTML. Never touches the live site — callers decide what to do
// with the returned string (preview response or downloadable file).
// Handles: nav-button title, hide (hidden attr on nav button + section),
// reorder (nav buttons + sections), custom sections (nav button + section).
export function applyStructureDraft(html, draft) {
  let out = String(html ?? "");
  const d = draft && typeof draft === "object" ? draft : {};
  const overrides = (d.overrides && typeof d.overrides === "object") ? d.overrides : {};
  const customs = Array.isArray(d.customSections) ? [...d.customSections] : [];

  // 1) Titles: replace the nav button label for each overridden section.
  for (const sec of SITE_SECTIONS) {
    const ov = overrides[sec.id];
    if (!ov || !ov.title) continue;
    const re = new RegExp(`(<button[^>]*data-tab="${sec.id}"[^>]*>)([^<]*)(</button>)`);
    out = out.replace(re, "$1" + esc(String(ov.title)) + "$3");
  }

  // 2) Visibility: hidden attribute on the nav button and on the section.
  for (const sec of SITE_SECTIONS) {
    const ov = overrides[sec.id];
    if (!ov || ov.visible !== false) continue;
    out = out.replace(
      new RegExp(`<button([^>]*data-tab="${sec.id}"[^>]*)>`),
      (m, attrs) => attrs.includes("hidden") ? m : `<button${attrs} hidden>`
    );
    out = out.replace(
      new RegExp(`<section([^>]*id="tab-${sec.id}"[^>]*)>`),
      (m, attrs) => attrs.includes("hidden") ? m : `<section${attrs} hidden>`
    );
  }

  // 3) Order: reorder nav buttons, then reorder sections, by `order`.
  const navMatch = out.match(/<nav class="tabs" id="nav">([\s\S]*?)<\/nav>/);
  if (navMatch) {
    const buttons = [...navMatch[1].matchAll(/<button[^>]*data-tab="([^"]+)"[^>]*>[\s\S]*?<\/button>/g)];
    if (buttons.length > 1) {
      const sorted = [...buttons].sort((a, b) => {
        const ai = SITE_SECTIONS.findIndex(s => s.id === a[1]);
        const bi = SITE_SECTIONS.findIndex(s => s.id === b[1]);
        const ao = ai >= 0 ? draftOrderOf(d, a[1], ai) : 9999;
        const bo = bi >= 0 ? draftOrderOf(d, b[1], bi) : 9999;
        return ao - bo || ai - bi;
      });
      out = out.replace(navMatch[0],
        `<nav class="tabs" id="nav">\n    ` + sorted.map(b => b[0]).join("\n    ") + `\n  </nav>`);
    }
  }
  const sectionRe = /<section class="tab[^"]*"[^>]*id="tab-([^"]+)"[^>]*>[\s\S]*?<\/section>/g;
  const sections = [...out.matchAll(sectionRe)];
  if (sections.length > 1) {
    const sorted = [...sections].sort((a, b) => {
      const ai = SITE_SECTIONS.findIndex(s => s.id === a[1]);
      const bi = SITE_SECTIONS.findIndex(s => s.id === b[1]);
      const ao = ai >= 0 ? draftOrderOf(d, a[1], ai) : 9999;
      const bo = bi >= 0 ? draftOrderOf(d, b[1], bi) : 9999;
      return ao - bo || ai - bi;
    });
    // Replace in place, one at a time, so identical blocks stay distinct.
    let idx = 0;
    out = out.replace(sectionRe, () => sorted[idx++][0]);
  }

  // 4) Custom sections: a nav button + a section each, sorted by order.
  const sortedCustoms = customs
    .filter(c => c && c.id && c.title)
    .sort((a, b) => (Number.isInteger(a.order) ? a.order : 9999) - (Number.isInteger(b.order) ? b.order : 9999));
  for (const c of sortedCustoms) {
    const safeId = String(c.id).replace(/[^a-zA-Z0-9_-]/g, "");
    if (!safeId) continue;
    const navBtn = `<button data-tab="custom-${safeId}">${esc(c.title)}</button>`;
    out = out.replace("</nav>", "    " + navBtn + "\n  </nav>");
    const sectionHtml = `<section class="tab" id="tab-custom-${safeId}">\n  <div class="card"><h2>${esc(c.title)}</h2>\n${sanitizeCustomHtml(c.html || "")}\n  </div>\n</section>`;
    const footerIdx = out.indexOf("<footer>");
    if (footerIdx >= 0) {
      const closeIdx = out.lastIndexOf("</div>", footerIdx);
      if (closeIdx >= 0) out = out.slice(0, closeIdx) + sectionHtml + "\n" + out.slice(closeIdx);
      else out = out.slice(0, footerIdx) + sectionHtml + "\n" + out.slice(footerIdx);
    } else {
      out += "\n" + sectionHtml;
    }
  }
  return out;
}

export function emptyStructureDraft() {
  return { overrides: {}, customSections: [], updatedAt: new Date().toISOString() };
}

async function fetchLiveIndexHtml() {
  const res = await fetch(LIVE_SITE_URL);
  if (!res || !res.ok) throw new Error("live fetch failed: " + (res ? res.status : "no response"));
  return await res.text();
}

// ---------------------------------------------------------------------------
// Pending human-review edits (NOT applied to the static files — they live
// here as an approval list; each is applied only when an admin approves it).
// old values = current pre-review bank state; status is computed LIVE.
// ---------------------------------------------------------------------------
export const PENDING_EDITS = [
  {
    id: "q26-stem", qid: 26, kind: "stem", title: "سؤال 26 — تعديل نص السؤال",
    note: "نص السؤال كان بيقول «كما بالشكل» من غير ما يوصف الأوربيتالات.",
    next: "أيون حديد أوربيتالاته كما بالشكل (dxy↑↓ ، dxz↑ ، dyz↑ ، dx²-y²↑ ، dz²↑)، فقد إلكترون الأوربيتال dxy ويتفاعل محلول الكاتيون الحديد مع محلول NaOH يتكون راسب ..........."
  },
  {
    id: "q26-expl", qid: 26, kind: "expl", title: "سؤال 26 — تعديل الشرح",
    note: "الشرح القديم مختصر ومش موضّح ليه الحديد بقى Fe³⁺.",
    next: "الأوربيتالات فيها 6 إلكترونات (3d⁶) يعني Fe²⁺، وبعد فقد إلكترون بقى Fe³⁺ وهيدروكسيده راسب بني محمر."
  },
  {
    id: "q31-note", qid: 31, kind: "expl", title: "سؤال 31 — إضافة ملحوظة على الشرح",
    note: "السؤال فيه لبس كيميائي؛ الملحوظة بتوضّحه من غير ما تغيّر الإجابة الرسمية.",
    next: "الإجابة حسب نموذج الإجابة الرسمي (ج). ملحوظة: السؤال فيه لبس — ZnCl₂ شديد الذوبان في الماء، والزوج المتسق كيميائياً هو Cu⁺ (المجموعة 1B) مع Cl⁻ لكنه غير موجود كاختيار."
  },
  {
    id: "q54-stem", qid: 54, kind: "stem", title: "سؤال 54 — تصحيح خطأ مطبعي في السؤال",
    note: "المطبوع «البيرروز» والصح «النيتروز».",
    next: "يتفكك حمض النيتروز لينتج حمض أكثر منه ثباتاً."
  },
  {
    id: "q54-expl", qid: 54, kind: "expl", title: "سؤال 54 — تعديل الشرح",
    note: "الشرح القديم كان «حسب نموذج الإجابة الرسمي.» بس.",
    next: "حمض النيتروز HNO₂ غير ثابت ويتفكك إلى حمض النيتريك HNO₃ الأكثر ثباتاً (3HNO₂ ← HNO₃ + 2NO + H₂O). (المطبوع «البيرروز» خطأ مطبعي.)"
  },
  {
    id: "q34-note", qid: 34, kind: "expl", title: "سؤال 34 — إضافة ملحوظة على الشرح (عنصر لم يُحسم بعد)",
    note: "ده العنصر اللي المستخدم لسه محسمش قراره فيه.",
    warning: "تحذير: ده العنصر اللي المستخدم لسه محسمش قراره فيه. الموافقة هنا معناها إبقاء المفتاح الرسمي (ج) زي ما هو، مع إضافة ملحوظة التناقض للشرح بس — المفتاح نفسه مش هيتغيّر.",
    next: "الاتنين بيذوبوا في النشادر المركزة، وكلوريد الفضة أسرع في الذوبان من بروميد الفضة. ملحوظة: الرسم يظهر A يختفي أولاً، والشرح يقول AgCl أسرع — أي A=AgCl وB=AgBr، وهذا الاختيار غير موجود؛ والمفتاح الرسمي (ج) يقول العكس (AgBr ثم AgCl). أُبقي المفتاح الرسمي لأنه المرجع المعتمد للتصحيح."
  }
];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function getHeader(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") return headers.get(name) || headers.get(name.toLowerCase()) || "";
  const lower = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lower) return String(headers[k] ?? "");
  }
  return "";
}

function parseCookies(headers) {
  const out = {};
  const raw = getHeader(headers, "cookie");
  for (const part of String(raw || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// Constant-time string compare: accumulate XOR over the full length, never
// early-return on a mismatch.
function ctEqual(a, b) {
  const x = String(a ?? ""), y = String(b ?? "");
  const n = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < n; i++) {
    diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function hexEncode(bytes) {
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(key, msg) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return hexEncode(sig);
}

async function makeSessionCookie(passcode) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const hex = await hmacHex(passcode, String(exp));
  const value = exp + "." + hex;
  return COOKIE_NAME + "=" + value + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" + SESSION_SECONDS;
}

async function verifySession(headers, passcode) {
  const token = parseCookies(headers)[COOKIE_NAME];
  if (!token || typeof token !== "string") return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const exp = token.slice(0, dot), hex = token.slice(dot + 1);
  const expNum = Number(exp);
  if (!Number.isInteger(expNum) || expNum <= Math.floor(Date.now() / 1000)) return false;
  const expected = await hmacHex(passcode, exp);
  return ctEqual(hex, expected);
}

function clearSessionCookie() {
  return COOKIE_NAME + "=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0";
}

function field(fields, name) {
  const v = fields ? fields[name] : undefined;
  if (Array.isArray(v)) return v.length ? String(v[0]) : "";
  return v === undefined || v === null ? "" : String(v);
}

// Repeated form values: supports both `name` (array) and `name[]` keys.
function fieldAll(fields, name) {
  if (!fields) return [];
  const out = [];
  for (const key of [name, name + "[]"]) {
    const v = fields[key];
    if (Array.isArray(v)) out.push(...v.map(String));
    else if (v !== undefined && v !== null && v !== "") out.push(String(v));
  }
  return out;
}

function fmtBytes(n) {
  const num = Number(n) || 0;
  if (num >= 1024 * 1024) return (num / (1024 * 1024)).toFixed(1) + " ميجا";
  if (num >= 1024) return (num / 1024).toFixed(1) + " كيلو";
  return num + " بايت";
}

function fmtDate(iso) {
  try { return new Date(iso).toLocaleDateString("ar-EG", { year: "numeric", month: "short", day: "numeric" }); }
  catch { return String(iso || ""); }
}

function randomHex(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return hexEncode(b);
}

// Portable base64 → bytes (no Buffer: must also run in Workers).
function b64ToBytes(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// ---------------------------------------------------------------------------
// HTML shell (no <script> anywhere)
// ---------------------------------------------------------------------------
function page({ title, basePath, view, flash, error, body, authed }) {
  const nav = authed ? `
    <nav class="tabs" aria-label="أقسام لوحة الإدارة">
      <a href="${esc(basePath)}?view=dashboard" class="${view === "dashboard" ? "active" : ""}">الرئيسية</a>
      <a href="${esc(basePath)}?view=bank" class="${view === "bank" ? "active" : ""}">بنك الأسئلة</a>
      <a href="${esc(basePath)}?view=review" class="${view === "review" ? "active" : ""}">المراجعة البشرية</a>
      <a href="${esc(basePath)}?view=library" class="${view === "library" ? "active" : ""}">المكتبة</a>
      <a href="${esc(basePath)}?view=structure" class="${view === "structure" || view === "structure_preview" ? "active" : ""}">بنية الموقع</a>
      <a href="${esc(basePath)}?view=settings" class="${view === "settings" ? "active" : ""}">الإعدادات</a>
    </nav>
    <form method="POST" action="${esc(basePath)}" class="logout-form">
      <input type="hidden" name="action" value="logout">
      <button type="submit" class="btn ghost small">تسجيل الخروج</button>
    </form>` : "";
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)} — لوحة إدارة نبراس</title>
<link rel="stylesheet" href="/admin.css">
</head>
<body>
<header class="top">
  <div class="wrap">
    <div class="brand"><span class="logo">ن</span><div><h1>لوحة إدارة نبراس</h1><small>تالتة ثانوي 2027 — نماذج عادية بس، من غير جافاسكربت</small></div></div>
    ${nav}
  </div>
</header>
<main class="wrap">
  ${flash ? `<p class="flash ok" role="status">${esc(flash)}</p>` : ""}
  ${error ? `<p class="flash err" role="alert">${esc(error)}</p>` : ""}
  ${body}
</main>
<footer class="wrap foot"><p>لوحة الإدارة دي للاستخدام الداخلي بس — متشاركش رابطها ولا كلمة السر مع حد.</p></footer>
</body>
</html>`;
}

function htmlResult(body, status = 200, extraHeaders = {}) {
  return {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
    body
  };
}

function redirect(basePath, view, params = {}) {
  const qs = new URLSearchParams({ view, ...params }).toString();
  return { status: 303, headers: { Location: basePath + "?" + qs, "Cache-Control": "no-store" }, body: "" };
}

function errRedirect(basePath, view, message) {
  return redirect(basePath, view, { error: message });
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------
function loginView(basePath, error) {
  const body = `
  <section class="card">
    <h2>تسجيل الدخول</h2>
    <p>دخّل كلمة سر الإدارة عشان تفتح اللوحة. كلمة السر بتتفحص على السيرفر بس ومبتتخزنش في الصفحة.</p>
    <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data">
      <input type="hidden" name="action" value="login">
      <label for="passcode">كلمة سر الإدارة</label>
      <input type="password" id="passcode" name="passcode" autocomplete="current-password" required>
      <button type="submit" class="btn">دخول لوحة الإدارة</button>
    </form>
  </section>`;
  return htmlResult(page({ title: "تسجيل الدخول", basePath, view: "login", error, body, authed: false }));
}

function configErrorView(basePath) {
  const body = `
  <section class="card">
    <h2>خطأ في إعدادات السيرفر</h2>
    <p>كلمة سر الإدارة مش متظبطة على السيرفر (ADMIN_PASSCODE). لازم صاحب الموقع يظبطها من إعدادات المشروع الأول، وبعدين جرّب تاني.</p>
    <p><a href="${esc(basePath)}">إعادة المحاولة</a></p>
  </section>`;
  return htmlResult(page({ title: "خطأ في الإعدادات", basePath, view: "login", error: "", body, authed: false }), 500);
}

function errorPage(basePath, message, authed) {
  const body = `
  <section class="card">
    <h2>حصل خطأ</h2>
    <p>${esc(message)}</p>
    <p><a href="${esc(basePath)}?view=dashboard">رجوع للرئيسية</a></p>
  </section>`;
  return htmlResult(page({ title: "خطأ", basePath, view: "dashboard", error: "", body, authed }), 500);
}

async function dashboardView(basePath, env, flash, error) {
  const [questions, key, library] = await Promise.all([getQuestions(env), getKey(env), getLibraryIndex(env)]);
  const byTopic = {}, byType = {};
  for (const q of questions) {
    byTopic[q.topic || "من غير موضوع"] = (byTopic[q.topic || "من غير موضوع"] || 0) + 1;
    byType[q.type || "؟"] = (byType[q.type || "؟"] || 0) + 1;
  }
  const working = REGISTRY.filter(m => m.status === "شغال في المساعد");
  const kv = kvBinding(env);
  const rows = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join("");
  const body = `
  <section class="card">
    <h2>نظرة عامة</h2>
    <div class="stats">
      <div class="stat"><strong>${questions.length}</strong><span>سؤال في البنك</span></div>
      <div class="stat"><strong>${Object.keys(key).length}</strong><span>سؤال ليهم إجابة رسمية</span></div>
      <div class="stat"><strong>${WORKING.length}</strong><span>موديل شغال في المساعد</span></div>
      <div class="stat"><strong>${REGISTRY.length}</strong><span>موديل في السجل الكامل</span></div>
      <div class="stat"><strong>${library.length}</strong><span>ملف في المكتبة</span></div>
      <div class="stat"><strong>${kv ? "مربوط" : "مش مربوط"}</strong><span>التخزين (KV)</span></div>
    </div>
    ${kv ? "" : `<p class="warn">التخزين (KV) مش مربوط — القراءة شغالة من الملفات الثابتة، لكن أي تعديل أو رفع هيفشل برسالة «التخزين غير مربوط».</p>`}
  </section>
  <section class="card">
    <h2>الأسئلة حسب الموضوع</h2>
    <div class="table-wrap"><table><thead><tr><th>الموضوع</th><th>العدد</th></tr></thead><tbody>${rows(byTopic)}</tbody></table></div>
  </section>
  <section class="card">
    <h2>الأسئلة حسب النوع</h2>
    <div class="table-wrap"><table><thead><tr><th>النوع</th><th>العدد</th></tr></thead><tbody>${rows(byType)}</tbody></table></div>
  </section>
  <section class="card">
    <h2>الموديلات الشغالة في المساعد (${WORKING.length})</h2>
    <ul>${WORKING.map(m => `<li>${esc(m.name)} — ${esc(m.provider)}${m.vision ? " — بيقرأ صور" : ""}</li>`).join("")}</ul>
    <p class="muted">في السجل الكامل: ${working.length} شغالين فعلياً من أصل ${REGISTRY.length} موديل.</p>
  </section>
  <section class="card">
    <h2>أقسام اللوحة</h2>
    <ul class="links">
      <li><a href="${esc(basePath)}?view=bank">بنك الأسئلة</a> — تعديل وإضافة وحذف الأسئلة والإجابات.</li>
      <li><a href="${esc(basePath)}?view=review">المراجعة البشرية</a> — قائمة التعديلات المقترحة اللي مستنية موافقة.</li>
      <li><a href="${esc(basePath)}?view=library">المكتبة</a> — رفع ملخصات وامتحانات (منهج 2024–2027 بس).</li>
      <li><a href="${esc(basePath)}?view=structure">بنية الموقع</a> — تعديل عناوين الأقسام وظهورها وترتيبها وأقسام مخصصة (مسودة أولاً، وبعدين طلب نشر).</li>
      <li><a href="${esc(basePath)}?view=settings">الإعدادات</a> — حالة المزودين والموديلات والتخزين.</li>
    </ul>
  </section>`;
  return htmlResult(page({ title: "الرئيسية", basePath, view: "dashboard", flash, error, body, authed: true }));
}

const LETTERS = ["أ", "ب", "ج", "د"];

async function bankView(basePath, env, flash, error) {
  const [questions, key] = await Promise.all([getQuestions(env), getKey(env)]);
  const sorted = [...questions].sort((a, b) => a.id - b.id);
  const cards = sorted.map(q => {
    const k = key[q.id] || {};
    const a = typeof k.a === "number" ? k.a : -1;
    const correct = a >= 0 && a < (q.choices || []).length ? LETTERS[a] : "؟";
    const choiceInputs = [0, 1, 2, 3].map(i => `
      <label>اختيار ${LETTERS[i]}
        <input type="text" name="choices[]" value="${esc((q.choices || [])[i] ?? "")}">
      </label>`).join("");
    const aOptions = [0, 1, 2, 3].map(i =>
      `<option value="${i}"${a === i ? " selected" : ""}>${LETTERS[i]}${(q.choices || [])[i] ? " — " + esc((q.choices || [])[i]) : ""}</option>`).join("");
    return `
    <details class="qcard">
      <summary><strong>سؤال ${q.id}</strong> — ${esc(q.type || "")} — ${esc(q.topic || "")} — الإجابة: ${correct}<br>
      <span class="stem-preview">${esc(String(q.q || "").slice(0, 120))}${String(q.q || "").length > 120 ? "…" : ""}</span></summary>
      <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="qform">
        <input type="hidden" name="action" value="bank_update">
        <input type="hidden" name="id" value="${q.id}">
        <label>نص السؤال
          <textarea name="q" rows="3" required>${esc(q.q || "")}</textarea>
        </label>
        <div class="row2">
          <label>الموضوع <input type="text" name="topic" value="${esc(q.topic || "")}" required></label>
          <label>النوع
            <select name="type">
              <option value="اختيار"${q.type === "اختيار" ? " selected" : ""}>اختيار من متعدد</option>
              <option value="صح/خطأ"${q.type === "صح/خطأ" ? " selected" : ""}>صح / خطأ</option>
            </select>
          </label>
        </div>
        <p class="muted">لأسئلة الاختيار املأ الأربع اختيارات. لأسئلة صح/خطأ املأ أول اختيارين بس وسيب الباقي فاضي.</p>
        ${choiceInputs}
        <div class="row2">
          <label>الإجابة الصحيحة
            <select name="a">${aOptions}</select>
          </label>
          <label>الشرح (ممكن يتساب فاضي)
            <textarea name="e" rows="2">${esc(k.e || "")}</textarea>
          </label>
        </div>
        <button type="submit" class="btn">حفظ تعديل سؤال ${q.id}</button>
      </form>
      <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="del-form">
        <input type="hidden" name="action" value="bank_delete">
        <input type="hidden" name="id" value="${q.id}">
        <label class="inline"><input type="checkbox" name="confirm" value="yes"> أنا متأكد إني عايز أحذف سؤال ${q.id} نهائياً</label>
        <button type="submit" class="btn danger">حذف سؤال ${q.id}</button>
      </form>
    </details>`;
  }).join("");
  const body = `
  <section class="card">
    <h2>بنك الأسئلة (${questions.length} سؤال)</h2>
    <p>دوس على أي سؤال عشان تفتح نموذج تعديله. الحفظ بيروح للتخزين (KV) فوراً وبيظهر لكل الزوار.</p>
    ${cards}
  </section>
  <section class="card">
    <h2>إضافة سؤال جديد</h2>
    <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="qform">
      <input type="hidden" name="action" value="bank_add">
      <label>نص السؤال <textarea name="q" rows="3" required></textarea></label>
      <div class="row2">
        <label>الموضوع <input type="text" name="topic" required></label>
        <label>النوع
          <select name="type">
            <option value="اختيار">اختيار من متعدد</option>
            <option value="صح/خطأ">صح / خطأ</option>
          </select>
        </label>
      </div>
      <p class="muted">لأسئلة الاختيار املأ الأربع اختيارات. لأسئلة صح/خطأ املأ أول اختيارين بس وسيب الباقي فاضي.</p>
      ${[0, 1, 2, 3].map(i => `<label>اختيار ${LETTERS[i]} <input type="text" name="choices[]"></label>`).join("")}
      <div class="row2">
        <label>الإجابة الصحيحة
          <select name="a">
            <option value="0">أ</option><option value="1">ب</option>
            <option value="2">ج</option><option value="3">د</option>
          </select>
        </label>
        <label>الشرح (ممكن يتساب فاضي) <textarea name="e" rows="2"></textarea></label>
      </div>
      <button type="submit" class="btn">إضافة السؤال الجديد</button>
    </form>
  </section>`;
  return htmlResult(page({ title: "بنك الأسئلة", basePath, view: "bank", flash, error, body, authed: true }));
}

async function reviewView(basePath, env, flash, error) {
  const [questions, key] = await Promise.all([getQuestions(env), getKey(env)]);
  const byId = new Map(questions.map(q => [q.id, q]));
  const cards = PENDING_EDITS.map(edit => {
    const q = byId.get(edit.qid);
    const k = key[edit.qid] || {};
    const current = edit.kind === "stem" ? (q ? q.q : "") : (k.e ?? "");
    const applied = current === edit.next;
    const status = applied
      ? `<span class="badge done">مطبّق ✓</span>`
      : `<span class="badge pending">منتظر الموافقة</span>`;
    const oldLabel = edit.kind === "stem" ? "النص الحالي في البنك" : "الشرح الحالي في المفتاح";
    return `
    <section class="card review-card">
      <h3>${esc(edit.title)} ${status}</h3>
      <p class="muted">${esc(edit.note || "")}</p>
      ${edit.warning ? `<p class="warn"><strong>${esc(edit.warning)}</strong></p>` : ""}
      <div class="compare">
        <div><h4>${oldLabel}</h4><p class="old">${esc(current || "(مش موجود)")}</p></div>
        <div><h4>المقترح الجديد</h4><p class="new">${esc(edit.next)}</p></div>
      </div>
      ${applied
        ? `<p class="muted">التعديل ده اتطبّق خلاص — القيمة الحالية مطابقة للمقترح.</p>`
        : `<form method="POST" action="${esc(basePath)}" enctype="multipart/form-data">
            <input type="hidden" name="action" value="apply_pending">
            <input type="hidden" name="pendingId" value="${esc(edit.id)}">
            <button type="submit" class="btn">${edit.id === "q34-note" ? "الموافقة على إبقاء المفتاح الرسمي (ج) مع إضافة ملحوظة التناقض" : "تطبيق التعديل ده"}</button>
          </form>`}
    </section>`;
  }).join("");
  const body = `
  <section class="card">
    <h2>المراجعة البشرية — التعديلات المقترحة (${PENDING_EDITS.length})</h2>
    <p>دي التعديلات اللي اقترحتها المراجعة البشرية على بنك الأسئلة ولسه متطبّقتش على الملفات الثابتة. الحالة بتتحسب لحظياً من البنك الحالي: لو القيمة الحالية مطابقة للمقترح يبقى «مطبّق»، غير كده يبقى «منتظر». كل تعديل بيتطبّق لوحده بزراره.</p>
    ${cards}
  </section>`;
  return htmlResult(page({ title: "المراجعة البشرية", basePath, view: "review", flash, error, body, authed: true }));
}

async function libraryView(basePath, env, flash, error) {
  const items = await getLibraryIndex(env);
  const rows = items.length ? items.map(it => `
    <section class="card lib-item">
      <h3>${esc(it.title || "")}</h3>
      <p class="muted">${esc(it.subject || "")} — ${esc(it.chapter || "")} — سنة ${esc(it.year || "")} — ${esc(it.filename || "")} — ${fmtBytes(it.size)} — ${fmtDate(it.createdAt)}</p>
      <p><a class="btn small" href="${esc(basePath)}?view=download&amp;id=${esc(it.id)}">تنزيل الملف</a></p>
      <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="inline-form">
        <input type="hidden" name="action" value="library_rename">
        <input type="hidden" name="id" value="${esc(it.id)}">
        <label>عنوان جديد <input type="text" name="title" value="${esc(it.title || "")}" required></label>
        <button type="submit" class="btn small">تغيير العنوان</button>
      </form>
      <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="inline-form">
        <input type="hidden" name="action" value="library_delete">
        <input type="hidden" name="id" value="${esc(it.id)}">
        <label class="inline"><input type="checkbox" name="confirm" value="yes"> تأكيد الحذف</label>
        <button type="submit" class="btn danger small">حذف الملف</button>
      </form>
    </section>`).join("") : `<p class="muted">المكتبة لسه فاضية — مفيش ملفات مرفوعة.</p>`;
  const body = `
  <section class="card">
    <h2>رفع ملف جديد للمكتبة</h2>
    <p>${esc(CONTENT_RULE)}</p>
    <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="qform">
      <input type="hidden" name="action" value="library_upload">
      <label>عنوان الملف <input type="text" name="title" required></label>
      <div class="row2">
        <label>المادة <input type="text" name="subject" required></label>
        <label>الباب / الجزء <input type="text" name="chapter" required></label>
      </div>
      <label>السنة الدراسية
        <select name="year" required>
          <option value="">— اختار السنة —</option>
          ${ALLOWED_YEARS.map(y => `<option value="${y}">${y}</option>`).join("")}
        </select>
      </label>
      <label>الملف (PDF أو صورة — لحد 10 ميجا)
        <input type="file" name="file" accept="application/pdf,image/*" required>
      </label>
      <button type="submit" class="btn">رفع الملف</button>
    </form>
  </section>
  <section class="card">
    <h2>ملفات المكتبة (${items.length})</h2>
    ${rows}
  </section>`;
  return htmlResult(page({ title: "المكتبة", basePath, view: "library", flash, error, body, authed: true }));
}

async function settingsView(basePath, env, flash, error) {
  const kv = kvBinding(env);
  const keyPresence = (name) => {
    const v = env ? env[name] : undefined;
    return v ? "موجود" : "غير موجود";
  };
  const levelRows = Object.entries(LEVELS).map(([id, lv]) => `
    <tr><td>${esc(lv.label)}</td><td>${lv.cap}</td><td>${lv.budgetSec} ثانية</td><td>${(lv.models || []).length} موديل بيتسألوا فعلياً</td><td>${lv.maxTokens}</td></tr>`).join("");
  const body = `
  <section class="card">
    <h2>حالة المزودين والموديلات</h2>
    <p>الموديلات الشغالة في المساعد (${WORKING.length}):</p>
    <ul>${WORKING.map(m => `<li>${esc(m.name)} — ${esc(m.provider)}${m.vision ? " — بيقرأ صور" : ""}</li>`).join("")}</ul>
    <p>إجمالي السجل: ${REGISTRY.length} موديل — منهم ${REGISTRY.filter(m => m.status === "شغال في المساعد").length} شغالين فعلياً، و${REGISTRY.filter(m => m.status === "متصل في السجل").length} متصلين في السجل، والباقي محتاج مفتاح أو في الكتالوج بس.</p>
    <h3>وجود المفاتيح على السيرفر (القيمة نفسها مش بتظهر أبداً)</h3>
    <ul>
      <li>مفتاح Gemini: ${keyPresence("GEMINI_API_KEY")}</li>
      <li>مفتاح Groq: ${keyPresence("GROQ_API_KEY")}</li>
      <li>توكن Hugging Face: ${keyPresence("HF_TOKEN")}</li>
    </ul>
  </section>
  <section class="card">
    <h2>حدود المستويات (لكل طلب)</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>المستوى</th><th>السقف المعلن</th><th>المهلة</th><th>موديلات بتتسأل فعلياً</th><th>أقصى توكنات للرد</th></tr></thead>
      <tbody>${levelRows}</tbody>
    </table></div>
    <p class="muted">السقف المعلن (مثلاً 100 أو 300) هو الحد الأقصى النظري؛ اللي بيتسأل فعلياً هو الموديلات الشغالة بس، والرد دايماً بيوضّح العددين بصراحة.</p>
  </section>
  <section class="card">
    <h2>التخزين وقاعدة المحتوى</h2>
    <ul>
      <li>التخزين (KV): ${kv ? "مربوط — التعديلات بتتحفظ فوراً" : "مش مربوط — القراءة من الملفات الثابتة بس، والتعديلات هتفشل"}</li>
      <li>قاعدة المحتوى: ${esc(CONTENT_RULE)}</li>
    </ul>
  </section>`;
  return htmlResult(page({ title: "الإعدادات", basePath, view: "settings", flash, error, body, authed: true }));
}

// ---------------------------------------------------------------------------
// Structure editing (staged — NEVER applied live by the admin itself)
// ---------------------------------------------------------------------------
async function structureView(basePath, env, flash, error) {
  const draft = (await getStructureDraft(env)) || emptyStructureDraft();
  const pubReq = await getStructurePublishRequest(env);
  const overrides = draft.overrides || {};
  const customs = Array.isArray(draft.customSections) ? draft.customSections : [];
  const pubBox = pubReq
    ? `<p class="warn"><strong>حالة طلب النشر: ${pubReq.status === "pending" ? "بانتظار النشر من لوحة التحكم" : esc(pubReq.status)}</strong><br>اتطلب يوم ${fmtDate(pubReq.requestedAt)} — المسودة لسه مش منشورة على الموقع الحي لحد ما المنسق يطبّقها على ملفات الريبو ويعيد النشر ويتأكد.</p>`
    : `<p class="muted">مفيش طلب نشر معلّق دلوقتي.</p>`;
  const rows = SITE_SECTIONS.map((sec, i) => {
    const ov = overrides[sec.id] || {};
    const title = ov.title !== undefined ? ov.title : sec.label;
    const visible = ov.visible !== false;
    const order = Number.isInteger(ov.order) ? ov.order : i;
    return `
    <details class="qcard">
      <summary><strong>${esc(title)}</strong> <span class="muted">(${esc(sec.id)})</span> — ${visible ? "ظاهر" : "مخفي"} — الترتيب ${order}</summary>
      <div class="row2">
        <label>العنوان الظاهر
          <input type="text" name="title_${esc(sec.id)}" value="${esc(title)}" required>
        </label>
        <label>الترتيب (رقم صحيح — الأصغر يظهر الأول)
          <input type="text" name="order_${esc(sec.id)}" value="${order}" required inputmode="numeric">
        </label>
      </div>
      <label class="inline"><input type="checkbox" name="visible_${esc(sec.id)}" value="yes"${visible ? " checked" : ""}> القسم ده ظاهر على الموقع (شيل العلامة عشان تخفيه)</label>
    </details>`;
  }).join("");
  const customCards = customs.length ? customs.map(c => `
    <details class="qcard">
      <summary><strong>${esc(c.title)}</strong> <span class="muted">(قسم مخصص — ${esc(c.id)})</span> — الترتيب ${Number.isInteger(c.order) ? c.order : "—"}</summary>
      <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="qform">
        <input type="hidden" name="action" value="structure_custom_save">
        <input type="hidden" name="id" value="${esc(c.id)}">
        <label>العنوان <input type="text" name="title" value="${esc(c.title)}" required></label>
        <label>الترتيب (رقم صحيح) <input type="text" name="order" value="${Number.isInteger(c.order) ? c.order : ""}" required inputmode="numeric"></label>
        <label>محتوى HTML (من غير سكربتات) <textarea name="html" rows="4" required>${esc(c.html || "")}</textarea></label>
        <button type="submit" class="btn">حفظ تعديل القسم المخصص ده</button>
      </form>
      <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="del-form">
        <input type="hidden" name="action" value="structure_custom_delete">
        <input type="hidden" name="id" value="${esc(c.id)}">
        <label class="inline"><input type="checkbox" name="confirm" value="yes"> أنا متأكد إني عايز أحذف القسم المخصص ده نهائياً</label>
        <button type="submit" class="btn danger">حذف القسم المخصص ده</button>
      </form>
    </details>`).join("") : `<p class="muted">مفيش أقسام مخصصة في المسودة دلوقتي.</p>`;
  const body = `
  <section class="card">
    <h2>بنية الموقع — الأقسام الحقيقية (${SITE_SECTIONS.length} قسم)</h2>
    <p>دي أقسام الموقع الحقيقية زي ما هي في الصفحة الرئيسية (التبويبات). تقدر تغيّر عنوان كل قسم، وتخفيه أو تظهره، وتغيّر ترتيبه — وكمان تضيف أقسام مخصصة بمحتوى HTML.</p>
    <p class="warn"><strong>مهم — الحفظ هنا مش بينشر حاجة:</strong> أي تعديل بتحفظه بيروح مسودة بس، والموقع الحي بيفضل زي ما هو لحد ما يتطلب النشر ويطبّقه المنسق. اللوحة اللي شغالة على السيرفر <strong>مش بتقدر تكتب في الريبو ولا تعيد النشر بنفسها</strong> (مفيش توكن نشر واصلها، وده مقصود — التوكن مينفعش يوصل للمتصفح أو للووركر). النشر = المنسق بيطبّق المسودة المعتمدة على ملفات الريبو، بعد ما ياخد نسخة احتياطية، وبعدين يعيد النشر ويتأكد. متصدّقش أي حالة «منشور» من اللوحة دي — الحالة الصح هي «بانتظار النشر من لوحة التحكم» لحد ما المنسق يأكد.</p>
    <p><strong>إجراء النسخة الاحتياطية:</strong> ${esc(BACKUP_PROCEDURE)}</p>
    <p class="muted">التعديلات الكاملة على مستوى الكود بتتم من مستودع GitHub (اللينك هيتضاف أول ما المستودع يتعمل)، أما العرض ده فبيغطي تعديلات مستوى الأقسام بس (العنوان / الظهور / الترتيب / أقسام مخصصة) — مش تعديل كود عشوائي ولا نشر مباشر.</p>
    ${pubBox}
    <p><a class="btn ghost small" href="${esc(basePath)}?view=structure_preview">معاينة المسودة على نسخة من الموقع الحي</a>
    <a class="btn ghost small" href="${esc(basePath)}?view=structure_download">تنزيل نسخة index.html المعدّلة بالمسودة</a></p>
    ${draft.updatedAt ? `<p class="muted">آخر حفظ للمسودة: ${fmtDate(draft.updatedAt)}</p>` : ""}
  </section>
  <section class="card">
    <h2>أقسام الموقع</h2>
    <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data">
      <input type="hidden" name="action" value="structure_save">
      ${rows}
      <button type="submit" class="btn">حفظ المسودة (مش نشر)</button>
    </form>
    <p class="muted">الحفظ بيخزّن مسودة في التخزين (KV) بس — الموقع الحي مش بيتغيّر.</p>
  </section>
  <section class="card">
    <h2>أقسام مخصصة (${customs.length})</h2>
    ${customCards}
    <h3>إضافة قسم مخصص جديد</h3>
    <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data" class="qform">
      <input type="hidden" name="action" value="structure_custom_add">
      <label>عنوان القسم <input type="text" name="title" required></label>
      <label>الترتيب (رقم صحيح — الأصغر يظهر الأول) <input type="text" name="order" value="${SITE_SECTIONS.length + customs.length}" required inputmode="numeric"></label>
      <label>محتوى HTML (نص وصور وروابط — من غير سكربتات) <textarea name="html" rows="4" required></textarea></label>
      <p class="muted">للأمان: أي &lt;script&gt; أو &lt;iframe&gt; أو خاصية on* أو رابط javascript: هيتشال من المحتوى قبل الحفظ. دي حماية أساسية مش معقّم HTML كامل.</p>
      <button type="submit" class="btn">إضافة القسم المخصص للمسودة</button>
    </form>
  </section>
  <section class="card">
    <h2>طلب نشر المسودة</h2>
    <p>لما المسودة تبقى جاهزة، اطلب نشرها — الطلب بيتخزن وبيظهر هنا «بانتظار النشر من لوحة التحكم» لحد ما المنسق يطبّقه على الريبو ويعيد النشر ويأكد. اللوحة نفسها مش بتنشر.</p>
    <form method="POST" action="${esc(basePath)}" enctype="multipart/form-data">
      <input type="hidden" name="action" value="structure_publish_request">
      <button type="submit" class="btn">طلب نشر المسودة الحالية</button>
    </form>
  </section>`;
  return htmlResult(page({ title: "بنية الموقع", basePath, view: "structure", flash, error, body, authed: true }));
}

async function structurePreviewView(basePath, env) {
  const draft = (await getStructureDraft(env)) || emptyStructureDraft();
  let live;
  try {
    live = await fetchLiveIndexHtml();
  } catch {
    const body = `
    <section class="card">
      <h2>المعاينة غير متاحة دلوقتي</h2>
      <p>مقدرناش نجيب نسخة الموقع الحي عشان نطبّق عليها المسودة — اتأكد من الاتصال وجرّب تاني بعد شوية. المسودة نفسها محفوظة ومتأثرتش.</p>
      <p><a href="${esc(basePath)}?view=structure">رجوع لبنية الموقع</a></p>
    </section>`;
    return htmlResult(page({ title: "بنية الموقع", basePath, view: "structure", flash: "", error: "", body, authed: true }));
  }
  const patched = applyStructureDraft(live, draft);
  const banner = `<div style="background:#E8A020;color:#3A2A00;font-weight:700;text-align:center;padding:12px 16px;font-family:sans-serif" dir="rtl">معاينة — مسودة غير منشورة — دي نسخة للمعاينة بس، والموقع الحي لسه زي ما هو</div>`;
  const out = patched.replace(/<body[^>]*>/i, (m) => m + "\n" + banner);
  return {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    body: out.includes(banner) ? out : banner + "\n" + out
  };
}

async function structureDownloadView(basePath, env) {
  const draft = (await getStructureDraft(env)) || emptyStructureDraft();
  let live;
  try {
    live = await fetchLiveIndexHtml();
  } catch {
    return errorPage(basePath, "التنزيل غير متاح دلوقتي — مقدرناش نجيب نسخة الموقع الحي. جرّب تاني بعد شوية.", true);
  }
  const patched = applyStructureDraft(live, draft);
  return {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": 'attachment; filename="index.html"',
      "Cache-Control": "no-store"
    },
    body: new TextEncoder().encode(patched)
  };
}

function validateStructureOrder(raw) {
  const t = String(raw ?? "").trim();
  if (!/^-?\d+$/.test(t)) return { ok: false, error: "الترتيب لازم يكون رقم صحيح." };
  const n = Number(t);
  if (n < 0) return { ok: false, error: "الترتيب لازم يكون رقم صحيح مش سالب." };
  return { ok: true, value: n };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
function validateQuestionInput(fields) {
  const q = field(fields, "q").trim();
  const topic = field(fields, "topic").trim();
  const type = field(fields, "type").trim();
  const e = field(fields, "e").trim();
  const aRaw = field(fields, "a").trim();
  if (!q) return { ok: false, error: "نص السؤال مينفعش يبقى فاضي." };
  if (!topic) return { ok: false, error: "الموضوع مينفعش يبقى فاضي." };
  if (type !== "اختيار" && type !== "صح/خطأ") return { ok: false, error: "نوع السؤال لازم يكون «اختيار» أو «صح/خطأ»." };
  const choices = fieldAll(fields, "choices").map(c => c.trim()).filter(c => c !== "");
  const need = type === "اختيار" ? 4 : 2;
  if (choices.length !== need) {
    return { ok: false, error: type === "اختيار"
      ? "سؤال الاختيار لازم يكون ليه 4 اختيارات مش فاضية بالظبط."
      : "سؤال صح/خطأ لازم يكون ليه اختيارين مش فاضيين بالظبط (املأ أول اختيارين بس وسيب الباقي فاضي)." };
  }
  const a = Number(aRaw);
  if (!Number.isInteger(a) || a < 0 || a >= choices.length) {
    return { ok: false, error: "الإجابة الصحيحة مش صحيحة — لازم تكون واحدة من الاختيارات الموجودة." };
  }
  return { ok: true, q, topic, type, choices, a, e };
}

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------
export async function handleAdmin(opts) {
  const {
    method = "GET", headers = {}, fields = {}, files = [],
    env = {}, url = "", query = {}, basePath = "/admin"
  } = opts || {};
  try {
    const passcode = env.ADMIN_PASSCODE;
    if (!passcode) return configErrorView(basePath);

    // View comes from ?view= (GET) — wrappers pass `query`; fall back to parsing `url`.
    let view = query.view || field(fields, "view") || "";
    if (!view && url) {
      try { view = new URL(url, "http://localhost").searchParams.get("view") || ""; } catch { /* ignore */ }
    }
    if (!view) view = "dashboard";
    const saved = query.saved || "";
    const qError = query.error || "";
    const flash = saved ? "تم الحفظ بنجاح." : "";

    const authed = await verifySession(headers, passcode);

    // ---- POST: login (no session needed) ----
    if (method === "POST" && field(fields, "action") === "login") {
      const attempt = field(fields, "passcode");
      if (attempt && ctEqual(attempt, passcode)) {
        const cookie = await makeSessionCookie(passcode);
        const r = redirect(basePath, "dashboard", { saved: "1" });
        r.headers["Set-Cookie"] = cookie;
        return r;
      }
      return loginView(basePath, "كلمة السر غلط — جرّب تاني.");
    }

    // ---- Everything else needs a session ----
    if (!authed) return loginView(basePath, qError || "");

    // ---- POST: logout ----
    if (method === "POST" && field(fields, "action") === "logout") {
      const r = redirect(basePath, "dashboard", {});
      r.headers["Set-Cookie"] = clearSessionCookie();
      return r;
    }

    // ---- GET: file download (binary) ----
    if (method === "GET" && view === "download") {
      const id = query.id || "";
      if (!id) return errorPage(basePath, "مفيش ملف محدد للتنزيل.", true);
      const index = await getLibraryIndex(env);
      const item = index.find(x => x.id === id);
      if (!item) return errorPage(basePath, "الملف ده مش موجود في المكتبة.", true);
      const b64 = await getLibraryFile(env, id);
      if (!b64) return errorPage(basePath, "محتوى الملف مش متاح دلوقتي.", true);
      let bytes;
      try { bytes = b64ToBytes(b64); }
      catch { return errorPage(basePath, "محتوى الملف تالف ومش قابل للتنزيل.", true); }
      const safeName = String(item.filename || "file").replace(/["\r\n]/g, "");
      return {
        status: 200,
        headers: {
          "Content-Type": item.mime || "application/octet-stream",
          "Content-Disposition": 'attachment; filename="' + safeName + '"',
          "Cache-Control": "no-store"
        },
        body: bytes
      };
    }

    // ---- POST actions ----
    if (method === "POST") {
      const action = field(fields, "action");
      try {
        if (action === "bank_update") {
          const id = Number(field(fields, "id"));
          const v = validateQuestionInput(fields);
          if (!v.ok) return errRedirect(basePath, "bank", v.error);
          const questions = await getQuestions(env);
          const key = await getKey(env);
          const qi = questions.findIndex(x => x.id === id);
          if (qi < 0) return errRedirect(basePath, "bank", "السؤال ده مش موجود.");
          questions[qi] = { ...questions[qi], q: v.q, topic: v.topic, type: v.type, choices: v.choices };
          key[id] = { a: v.a, e: v.e };
          await saveQuestions(env, questions);
          await saveKey(env, key);
          return redirect(basePath, "bank", { saved: "1" });
        }
        if (action === "bank_add") {
          const v = validateQuestionInput(fields);
          if (!v.ok) return errRedirect(basePath, "bank", v.error);
          const questions = await getQuestions(env);
          const key = await getKey(env);
          const newId = questions.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
          questions.push({ id: newId, type: v.type, topic: v.topic, q: v.q, choices: v.choices });
          key[newId] = { a: v.a, e: v.e };
          await saveQuestions(env, questions);
          await saveKey(env, key);
          return redirect(basePath, "bank", { saved: "1" });
        }
        if (action === "bank_delete") {
          if (field(fields, "confirm") !== "yes") {
            return errRedirect(basePath, "bank", "علّم على تأكيد الحذف الأول قبل ما تحذف السؤال.");
          }
          const id = Number(field(fields, "id"));
          const questions = await getQuestions(env);
          const key = await getKey(env);
          const next = questions.filter(x => x.id !== id);
          if (next.length === questions.length) return errRedirect(basePath, "bank", "السؤال ده مش موجود.");
          delete key[id];
          await saveQuestions(env, next);
          await saveKey(env, key);
          return redirect(basePath, "bank", { saved: "1" });
        }
        if (action === "apply_pending") {
          const pendingId = field(fields, "pendingId");
          const edit = PENDING_EDITS.find(x => x.id === pendingId);
          if (!edit) return errRedirect(basePath, "review", "التعديل ده مش موجود.");
          const questions = await getQuestions(env);
          const key = await getKey(env);
          const current = edit.kind === "stem"
            ? (questions.find(x => x.id === edit.qid) || {}).q
            : (key[edit.qid] || {}).e;
          if (current === edit.next) return errRedirect(basePath, "review", "التعديل ده مطبّق بالفعل.");
          if (edit.kind === "stem") {
            const qi = questions.findIndex(x => x.id === edit.qid);
            if (qi < 0) return errRedirect(basePath, "review", "السؤال ده مش موجود في البنك.");
            questions[qi] = { ...questions[qi], q: edit.next };
            await saveQuestions(env, questions);
          } else {
            // Explanation-only change: the official key letter (a) stays as-is.
            const prev = key[edit.qid] || {};
            key[edit.qid] = { ...prev, e: edit.next };
            await saveKey(env, key);
          }
          return redirect(basePath, "review", { saved: "1" });
        }
        if (action === "library_upload") {
          const title = field(fields, "title").trim();
          const subject = field(fields, "subject").trim();
          const chapter = field(fields, "chapter").trim();
          const year = field(fields, "year").trim();
          if (!title) return errRedirect(basePath, "library", "عنوان الملف مينفعش يبقى فاضي.");
          if (!subject) return errRedirect(basePath, "library", "المادة مينفعش تبقى فاضية.");
          if (!chapter) return errRedirect(basePath, "library", "الباب / الجزء مينفعش يبقى فاضي.");
          if (!ALLOWED_YEARS.includes(year)) {
            return errRedirect(basePath, "library", "السنة الدراسية لازم تكون 2024 أو 2025 أو 2026 أو 2027 بس — أي سنة تانية مرفوضة حسب قاعدة المحتوى.");
          }
          const file = (files || []).find(f => f && f.name === "file") || (files || [])[0];
          if (!file || !file.base64) return errRedirect(basePath, "library", "لازم تختار ملف ترفعه.");
          const mime = String(file.mime || "");
          if (mime !== "application/pdf" && !mime.startsWith("image/")) {
            return errRedirect(basePath, "library", "نوع الملف مش مسموح — لازم PDF أو صورة بس.");
          }
          if (Number(file.size) > MAX_UPLOAD_BYTES) {
            return errRedirect(basePath, "library", "الملف أكبر من 10 ميجا — صغّر الملف وجرّب تاني.");
          }
          const id = "lib_" + randomHex(6);
          const meta = {
            id, title, subject, chapter, year,
            filename: file.filename || "file",
            mime, size: Number(file.size) || 0,
            createdAt: new Date().toISOString()
          };
          await saveLibraryFile(env, id, file.base64);
          const index = await getLibraryIndex(env);
          index.push(meta);
          await saveLibraryIndex(env, index);
          return redirect(basePath, "library", { saved: "1" });
        }
        if (action === "library_rename") {
          const id = field(fields, "id");
          const title = field(fields, "title").trim();
          if (!title) return errRedirect(basePath, "library", "العنوان الجديد مينفعش يبقى فاضي.");
          const index = await getLibraryIndex(env);
          const it = index.find(x => x.id === id);
          if (!it) return errRedirect(basePath, "library", "الملف ده مش موجود في المكتبة.");
          it.title = title;
          await saveLibraryIndex(env, index);
          return redirect(basePath, "library", { saved: "1" });
        }
        if (action === "library_delete") {
          if (field(fields, "confirm") !== "yes") {
            return errRedirect(basePath, "library", "علّم على تأكيد الحذف الأول قبل ما تحذف الملف.");
          }
          const id = field(fields, "id");
          const index = await getLibraryIndex(env);
          const next = index.filter(x => x.id !== id);
          if (next.length === index.length) return errRedirect(basePath, "library", "الملف ده مش موجود في المكتبة.");
          await saveLibraryIndex(env, next);
          await deleteLibraryFile(env, id);
          return redirect(basePath, "library", { saved: "1" });
        }
        if (action === "structure_save") {
          // Reject unknown section ids in any structure_* field.
          for (const k of Object.keys(fields || {})) {
            const m = /^(title|order|visible)_(.+)$/.exec(k);
            if (m && !SITE_SECTION_IDS.has(m[2])) {
              return errRedirect(basePath, "structure", "قسم مش معروف: " + m[2] + " — التعديل مرفوض.");
            }
          }
          const draft = (await getStructureDraft(env)) || emptyStructureDraft();
          const overrides = {};
          for (const sec of SITE_SECTIONS) {
            const title = field(fields, "title_" + sec.id).trim();
            if (!title) return errRedirect(basePath, "structure", "عنوان قسم «" + sec.label + "» مينفعش يبقى فاضي.");
            const ord = validateStructureOrder(field(fields, "order_" + sec.id));
            if (!ord.ok) return errRedirect(basePath, "structure", "ترتيب قسم «" + sec.label + "»: " + ord.error);
            overrides[sec.id] = {
              title,
              visible: field(fields, "visible_" + sec.id) === "yes",
              order: ord.value
            };
          }
          draft.overrides = overrides;
          draft.updatedAt = new Date().toISOString();
          await saveStructureDraft(env, draft);
          return redirect(basePath, "structure", { saved: "1" });
        }
        if (action === "structure_custom_add") {
          const title = field(fields, "title").trim();
          const htmlRaw = field(fields, "html").trim();
          if (!title) return errRedirect(basePath, "structure", "عنوان القسم المخصص مينفعش يبقى فاضي.");
          if (!htmlRaw) return errRedirect(basePath, "structure", "محتوى القسم المخصص مينفعش يبقى فاضي.");
          const ord = validateStructureOrder(field(fields, "order"));
          if (!ord.ok) return errRedirect(basePath, "structure", "ترتيب القسم المخصص: " + ord.error);
          const draft = (await getStructureDraft(env)) || emptyStructureDraft();
          const customs = Array.isArray(draft.customSections) ? draft.customSections : [];
          const id = "c" + Date.now().toString(36) + randomHex(3);
          customs.push({ id, title, html: sanitizeCustomHtml(htmlRaw), order: ord.value });
          draft.customSections = customs;
          draft.updatedAt = new Date().toISOString();
          await saveStructureDraft(env, draft);
          return redirect(basePath, "structure", { saved: "1" });
        }
        if (action === "structure_custom_save") {
          const id = field(fields, "id");
          const title = field(fields, "title").trim();
          const htmlRaw = field(fields, "html").trim();
          if (!title) return errRedirect(basePath, "structure", "عنوان القسم المخصص مينفعش يبقى فاضي.");
          if (!htmlRaw) return errRedirect(basePath, "structure", "محتوى القسم المخصص مينفعش يبقى فاضي.");
          const ord = validateStructureOrder(field(fields, "order"));
          if (!ord.ok) return errRedirect(basePath, "structure", "ترتيب القسم المخصص: " + ord.error);
          const draft = (await getStructureDraft(env)) || emptyStructureDraft();
          const customs = Array.isArray(draft.customSections) ? draft.customSections : [];
          const it = customs.find(c => c.id === id);
          if (!it) return errRedirect(basePath, "structure", "القسم المخصص ده مش موجود.");
          it.title = title;
          it.html = sanitizeCustomHtml(htmlRaw);
          it.order = ord.value;
          draft.customSections = customs;
          draft.updatedAt = new Date().toISOString();
          await saveStructureDraft(env, draft);
          return redirect(basePath, "structure", { saved: "1" });
        }
        if (action === "structure_custom_delete") {
          if (field(fields, "confirm") !== "yes") {
            return errRedirect(basePath, "structure", "علّم على تأكيد الحذف الأول قبل ما تحذف القسم المخصص.");
          }
          const id = field(fields, "id");
          const draft = (await getStructureDraft(env)) || emptyStructureDraft();
          const customs = Array.isArray(draft.customSections) ? draft.customSections : [];
          const next = customs.filter(c => c.id !== id);
          if (next.length === customs.length) return errRedirect(basePath, "structure", "القسم المخصص ده مش موجود.");
          draft.customSections = next;
          draft.updatedAt = new Date().toISOString();
          await saveStructureDraft(env, draft);
          return redirect(basePath, "structure", { saved: "1" });
        }
        if (action === "structure_publish_request") {
          const draft = await getStructureDraft(env);
          if (!draft) return errRedirect(basePath, "structure", "مفيش مسودة محفوظة لسه — احفظ تعديلات البنية الأول وبعدين اطلب النشر.");
          await saveStructurePublishRequest(env, {
            draft,
            requestedAt: new Date().toISOString(),
            status: "pending"
          });
          return redirect(basePath, "structure", { saved: "1" });
        }
        if (action) return errRedirect(basePath, view === "login" ? "dashboard" : view, "إجراء مش معروف.");
      } catch (e) {
        const msg = String((e && e.message) || "");
        if (msg.includes("غير مربوط")) return errRedirect(basePath, view === "login" ? "dashboard" : view, "التخزين غير مربوط — مينفعش الحفظ أو الرفع لحد ما يتظبط الربط على السيرفر.");
        return errRedirect(basePath, view === "login" ? "dashboard" : view, "العملية فشلت — جرّب تاني. لو المشكلة فضلت، بلّغ صاحب الموقع.");
      }
    }

    // ---- GET views ----
    switch (view) {
      case "dashboard": return dashboardView(basePath, env, flash, qError);
      case "bank": return bankView(basePath, env, flash, qError);
      case "review": return reviewView(basePath, env, flash, qError);
      case "library": return libraryView(basePath, env, flash, qError);
      case "structure": return structureView(basePath, env, flash, qError);
      case "structure_preview": return structurePreviewView(basePath, env);
      case "structure_download": return structureDownloadView(basePath, env);
      case "settings": return settingsView(basePath, env, flash, qError);
      default: return dashboardView(basePath, env, flash, qError);
    }
  } catch (e) {
    // Never leak a stack trace or a secret — generic Arabic error page.
    return errorPage(basePath, "حصل خطأ غير متوقع — جرّب تاني. لو المشكلة فضلت، بلّغ صاحب الموقع.", false);
  }
}
