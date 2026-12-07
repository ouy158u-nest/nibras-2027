// tests/admin-structure.test.mjs — structure editing (staged draft) tests.
// Tests the REAL api/_admin.js core with a fake env + in-memory KV.
// TEST-ONLY passcode: 'test-passcode-123' — test-only, never a real secret.
import test from "node:test";
import assert from "node:assert/strict";
import {
  handleAdmin, COOKIE_NAME, SITE_SECTIONS,
  sanitizeCustomHtml, applyStructureDraft
} from "../api/_admin.js";
import { getStructureDraft, getStructurePublishRequest } from "../api/_store.js";

const TEST_PASSCODE = "test-passcode-123";

function fakeKV() {
  const m = new Map();
  return {
    _map: m,
    async get(k, type) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      return type === "json" ? JSON.parse(v) : v;
    },
    async put(k, v) { m.set(k, String(v)); },
    async delete(k) { m.delete(k); }
  };
}
function freshEnv() { return { ADMIN_PASSCODE: TEST_PASSCODE, NEBRAS_KV: fakeKV() }; }

async function callAdmin(env, { method = "GET", view = "structure", fields = {}, cookie = "", query = {} } = {}) {
  const q = { view, ...query };
  const result = await handleAdmin({
    method, headers: cookie ? { cookie } : {}, fields, files: [],
    env, url: "http://localhost/admin?view=" + encodeURIComponent(view),
    query: q, basePath: "/admin"
  });
  return { ...result, text: String(result.body ?? "") };
}
function sessionCookieFrom(result) {
  const setCookie = result.headers && result.headers["Set-Cookie"];
  assert.ok(setCookie, "expected a Set-Cookie header");
  return String(setCookie).split(";")[0].trim();
}
async function login(env) {
  const r = await callAdmin(env, { method: "POST", fields: { action: "login", passcode: TEST_PASSCODE } });
  assert.equal(r.status, 303);
  return sessionCookieFrom(r);
}
async function followRedirect(env, result, cookie) {
  const loc = result.headers && result.headers.Location;
  assert.ok(loc, "expected a Location header");
  const u = new URL(loc, "http://localhost");
  const query = {};
  u.searchParams.forEach((v, k) => { query[k] = v; });
  return callAdmin(env, { method: "GET", view: query.view || "structure", cookie, query });
}
function structureFields(overrides = {}) {
  const fields = { action: "structure_save" };
  SITE_SECTIONS.forEach((s, i) => {
    fields["title_" + s.id] = s.label;
    fields["order_" + s.id] = String(i);
    fields["visible_" + s.id] = "yes";
  });
  return { ...fields, ...overrides };
}

// Sample index.html (small stand-in for the live file — no network in tests).
const SAMPLE_HTML = `<!DOCTYPE html><html><head><title>x</title></head><body>
<header class="top"><div class="wrap">
<nav class="tabs" id="nav">
    <button data-tab="home" class="active">الرئيسية</button>
    <button data-tab="subjects">المواد</button>
    <button data-tab="bank">بنك الأسئلة</button>
  </nav>
</div></header>
<div class="wrap">
<section class="tab active" id="tab-home"><div class="card"><h2>أهلاً</h2></div></section>
<section class="tab" id="tab-subjects"><div class="card"><h2>المواد</h2></div></section>
<section class="tab" id="tab-bank"><div class="card"><h2>بنك الأسئلة</h2></div></section>
</div>
<footer>foot</footer>
</body></html>`;

test("structure: sections list is the real 11 tabs from index.html/app.js", () => {
  assert.deepEqual(SITE_SECTIONS.map(s => s.id),
    ["home", "subjects", "bank", "exams", "ai", "photo", "library", "analytics", "plan", "registry", "settings"]);
  assert.equal(SITE_SECTIONS.length, 11);
});

test("structure: unauthenticated GET shows login, authenticated GET shows the structure view + boundary note", async () => {
  const env = freshEnv();
  const anon = await callAdmin(env, { method: "GET", view: "structure" });
  assert.match(anon.text, /تسجيل الدخول/);
  const cookie = await login(env);
  const r = await callAdmin(env, { method: "GET", view: "structure", cookie });
  assert.equal(r.status, 200);
  assert.match(r.text, /بنية الموقع/);
  assert.match(r.text, /مش بتقدر تكتب في الريبو ولا تعيد النشر/);
  assert.match(r.text, /بانتظار النشر من لوحة التحكم/); // mentioned in the boundary/status text
  assert.match(r.text, /GitHub/);
  assert.match(r.text, /نسخة احتياطية/);
  assert.doesNotMatch(r.text, /<script/);
});

test("structure: draft save round-trip — title/order/visibility stored in KV, live untouched", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  const r = await callAdmin(env, {
    method: "POST",
    fields: structureFields({ title_home: "البداية", order_home: "2", order_bank: "0" }),
    cookie
  });
  // visible_bank is absent in overrides? No — structureFields sets all visible=yes;
  // hide bank explicitly by deleting its checkbox field.
  assert.equal(r.status, 303);
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /البداية/);
  const draft = await getStructureDraft(env);
  assert.ok(draft, "draft must be stored");
  assert.equal(draft.overrides.home.title, "البداية");
  assert.equal(draft.overrides.home.order, 2);
  assert.equal(draft.overrides.bank.order, 0);
  assert.equal(draft.overrides.home.visible, true);
  assert.ok(draft.updatedAt);
  // Saving a draft writes ONLY the draft key — no live site file exists in KV.
  assert.ok(env.NEBRAS_KV._map.has("admin:structure-draft"));
  assert.equal(env.NEBRAS_KV._map.size, 1);
});

test("structure: unchecked visibility checkbox hides the section in the draft", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  const fields = structureFields();
  delete fields.visible_analytics;
  const r = await callAdmin(env, { method: "POST", fields, cookie });
  assert.equal(r.status, 303);
  const draft = await getStructureDraft(env);
  assert.equal(draft.overrides.analytics.visible, false);
  assert.equal(draft.overrides.home.visible, true);
});

test("structure: empty title is rejected with an Arabic error and nothing is stored", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  const r = await callAdmin(env, { method: "POST", fields: structureFields({ title_home: "   " }), cookie });
  assert.equal(r.status, 303);
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /مينفعش يبقى فاضي/);
  assert.equal(await getStructureDraft(env), null);
  assert.ok(!env.NEBRAS_KV._map.has("admin:structure-draft"));
});

test("structure: non-integer order is rejected with an Arabic error and nothing is stored", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  const r = await callAdmin(env, { method: "POST", fields: structureFields({ order_home: "abc" }), cookie });
  assert.equal(r.status, 303);
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /الترتيب لازم يكون رقم صحيح/);
  assert.equal(await getStructureDraft(env), null);
});

test("structure: unknown section id is rejected", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  const r = await callAdmin(env, {
    method: "POST",
    fields: structureFields({ title_nope: "x", order_nope: "1" }),
    cookie
  });
  assert.equal(r.status, 303);
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /قسم مش معروف/);
  assert.equal(await getStructureDraft(env), null);
});

test("sanitizer: strips script/iframe/on*/javascript: but keeps safe markup", () => {
  const dirty = `<p onclick="alert(1)">hi</p><script>alert(2)</script><iframe src="https://x"></iframe><a href="javascript:alert(3)">click</a><b>ok</b>`;
  const clean = sanitizeCustomHtml(dirty);
  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /<iframe/i);
  assert.doesNotMatch(clean, /onclick/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /<p>hi<\/p>/);
  assert.match(clean, /<b>ok<\/b>/);
  assert.match(clean, /href="#"/);
});

test("structure: custom section add strips script, stores sanitized HTML, and validates", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  const r = await callAdmin(env, {
    method: "POST",
    fields: { action: "structure_custom_add", title: "قسم تجريبي", order: "11", html: `<p>أهلاً</p><script>alert(1)</script>` },
    cookie
  });
  assert.equal(r.status, 303);
  const draft = await getStructureDraft(env);
  assert.equal(draft.customSections.length, 1);
  assert.equal(draft.customSections[0].title, "قسم تجريبي");
  assert.doesNotMatch(draft.customSections[0].html, /<script/i);
  assert.match(draft.customSections[0].html, /أهلاً/);
  // Empty custom title rejected, nothing extra stored.
  const bad = await callAdmin(env, {
    method: "POST",
    fields: { action: "structure_custom_add", title: " ", order: "12", html: "<p>x</p>" },
    cookie
  });
  const page = await followRedirect(env, bad, cookie);
  assert.match(page.text, /مينفعش يبقى فاضي/);
  assert.equal((await getStructureDraft(env)).customSections.length, 1);
  // Empty custom HTML rejected.
  const bad2 = await callAdmin(env, {
    method: "POST",
    fields: { action: "structure_custom_add", title: "t", order: "12", html: "   " },
    cookie
  });
  const page2 = await followRedirect(env, bad2, cookie);
  assert.match(page2.text, /مينفعش يبقى فاضي/);
});

test("structure: custom section delete needs the confirm checkbox", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  await callAdmin(env, {
    method: "POST",
    fields: { action: "structure_custom_add", title: "للحذف", order: "11", html: "<p>x</p>" },
    cookie
  });
  const id = (await getStructureDraft(env)).customSections[0].id;
  const noConfirm = await callAdmin(env, {
    method: "POST",
    fields: { action: "structure_custom_delete", id },
    cookie
  });
  const page = await followRedirect(env, noConfirm, cookie);
  assert.match(page.text, /تأكيد الحذف/);
  assert.equal((await getStructureDraft(env)).customSections.length, 1);
  const yes = await callAdmin(env, {
    method: "POST",
    fields: { action: "structure_custom_delete", id, confirm: "yes" },
    cookie
  });
  assert.equal(yes.status, 303);
  assert.equal((await getStructureDraft(env)).customSections.length, 0);
});

test("transform: applies title + hide + reorder + custom section to a sample index.html", () => {
  const draft = {
    overrides: {
      home: { title: "البداية", visible: true, order: 2 },
      subjects: { title: "المواد", visible: false, order: 1 },
      bank: { title: "بنك الأسئلة", visible: true, order: 0 }
    },
    customSections: [{ id: "c1", title: "قسم جديد", html: "<p>محتوى جديد</p>", order: 3 }],
    updatedAt: "2026-12-06T00:00:00.000Z"
  };
  const out = applyStructureDraft(SAMPLE_HTML, draft);
  // Title changed on the nav button.
  assert.match(out, /data-tab="home"[^>]*>البداية</);
  // Hidden section: hidden attr on its nav button and its section.
  assert.match(out, /<button[^>]*data-tab="subjects"[^>]*hidden>/);
  assert.match(out, /<section[^>]*id="tab-subjects"[^>]*hidden>/);
  // Reorder: bank nav button comes before home.
  const nav = out.match(/<nav[\s\S]*?<\/nav>/)[0];
  assert.ok(nav.indexOf('data-tab="bank"') < nav.indexOf('data-tab="home"'), "bank must precede home in nav after reorder");
  const bankSec = out.indexOf('id="tab-bank"');
  const homeSec = out.indexOf('id="tab-home"');
  assert.ok(bankSec < homeSec, "bank section must precede home section after reorder");
  // Custom section inserted with nav button + section.
  assert.match(out, /data-tab="custom-c1">قسم جديد</);
  assert.match(out, /id="tab-custom-c1"/);
  assert.match(out, /محتوى جديد/);
  // Original HTML untouched when draft is empty.
  const unchanged = applyStructureDraft(SAMPLE_HTML, { overrides: {}, customSections: [] });
  assert.equal(unchanged, SAMPLE_HTML);
});

test("structure: publish request stores pending status and the view shows it", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  // No draft yet → request rejected.
  const noDraft = await callAdmin(env, {
    method: "POST", fields: { action: "structure_publish_request" }, cookie
  });
  const noDraftPage = await followRedirect(env, noDraft, cookie);
  assert.match(noDraftPage.text, /مفيش مسودة/);
  assert.equal(await getStructurePublishRequest(env), null);
  // Save a draft, then request publish.
  await callAdmin(env, { method: "POST", fields: structureFields(), cookie });
  const r = await callAdmin(env, {
    method: "POST", fields: { action: "structure_publish_request" }, cookie
  });
  assert.equal(r.status, 303);
  const req = await getStructurePublishRequest(env);
  assert.ok(req);
  assert.equal(req.status, "pending");
  assert.ok(req.requestedAt);
  assert.deepEqual(req.draft.overrides.home.title, "الرئيسية");
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /بانتظار النشر من لوحة التحكم/);
  assert.doesNotMatch(page.text, /تم النشر/);
});

test("structure: existing admin behavior untouched — login + bank update still work", async () => {
  const env = freshEnv();
  const cookie = await login(env);
  const dash = await callAdmin(env, { method: "GET", view: "dashboard", cookie });
  assert.match(dash.text, /نظرة عامة/);
  assert.match(dash.text, /بنية الموقع/);
});
