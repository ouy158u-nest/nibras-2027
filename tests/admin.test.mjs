// tests/admin.test.mjs — NEBRAS admin panel tests (node:test, no framework).
// Tests the REAL api/_admin.js core (handleAdmin) with a fake env and an
// in-memory Map-backed KV that implements the same get/put/delete signatures
// api/_store.js expects. No live server, no real secrets.
//
// TEST-ONLY passcode: 'test-passcode-123' — used only inside this file to
// exercise login/session logic. It is NOT the real ADMIN_PASSCODE and must
// never be copied to a server, a secret store, or any other file.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { handleAdmin, PENDING_EDITS, COOKIE_NAME, SESSION_SECONDS } from "../api/_admin.js";
import { getQuestions, getKey, getLibraryIndex } from "../api/_store.js";
import { QUESTIONS } from "../api/_questions.js";
import { ANSWER_KEY } from "../api/_key.js";

const TEST_PASSCODE = "test-passcode-123";

// ---------- fake KV + fake env ---------------------------------------------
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

function freshEnv() {
  return { ADMIN_PASSCODE: TEST_PASSCODE, NEBRAS_KV: fakeKV() };
}

// ---------- call harness ----------------------------------------------------
// opts mirror what the Cloudflare/Netlify wrappers pass to handleAdmin.
async function callAdmin(env, { method = "GET", view = "dashboard", fields = {}, files = [], cookie = "", query = {} } = {}) {
  const q = { view, ...query };
  const result = await handleAdmin({
    method,
    headers: cookie ? { cookie } : {},
    fields,
    files,
    env,
    url: "http://localhost/admin?view=" + encodeURIComponent(view),
    query: q,
    basePath: "/admin"
  });
  return { ...result, text: String(result.body ?? "") };
}

function sessionCookieFrom(result) {
  const setCookie = result.headers && result.headers["Set-Cookie"];
  assert.ok(setCookie, "expected a Set-Cookie header");
  const value = String(setCookie).split(";")[0].trim();
  assert.ok(value.startsWith(COOKIE_NAME + "="), `cookie must be ${COOKIE_NAME}, got ${value.slice(0, 40)}`);
  return value;
}

async function login(env, passcode = TEST_PASSCODE) {
  const r = await callAdmin(env, { method: "POST", fields: { action: "login", passcode } });
  return r;
}

// Follow a 303 the way a browser would: GET the Location with the session.
async function followRedirect(env, result, cookie) {
  const loc = result.headers && result.headers.Location;
  assert.ok(loc, "expected a Location header on the redirect");
  const u = new URL(loc, "http://localhost");
  const query = {};
  u.searchParams.forEach((v, k) => { query[k] = v; });
  return callAdmin(env, { method: "GET", view: query.view || "dashboard", cookie, query });
}

const SAMPLE_FILE = {
  name: "file",
  filename: "ملخص-اختبار.pdf",
  mime: "application/pdf",
  size: 42,
  base64: Buffer.from("fake-pdf-bytes").toString("base64")
};

function uploadFields(year, extra = {}) {
  return {
    action: "library_upload",
    title: "ملخص اختبار " + year,
    subject: "كيمياء",
    chapter: "الباب الثاني",
    year: String(year),
    ...extra
  };
}

// Craft a correctly HMAC-signed session cookie that is already expired
// (same construction as makeSessionCookie: exp + "." + HMAC-SHA256(passcode, exp)).
function expiredCookie() {
  const exp = Math.floor(Date.now() / 1000) - 3600;
  const hex = crypto.createHmac("sha256", TEST_PASSCODE).update(String(exp)).digest("hex");
  return COOKIE_NAME + "=" + exp + "." + hex;
}

function tamperedCookie(validCookie) {
  const value = validCookie.slice(COOKIE_NAME.length + 1);
  const last = value.slice(-1);
  const flipped = last === "0" ? "1" : "0";
  return COOKIE_NAME + "=" + value.slice(0, -1) + flipped;
}

// ============================ LOGIN / SESSION ===============================
test("admin login: wrong passcode shows the login page with an error and no session cookie", async () => {
  const env = freshEnv();
  const r = await login(env, "wrong-passcode");
  assert.equal(r.status, 200);
  assert.match(r.text, /تسجيل الدخول/);
  assert.match(r.text, /كلمة السر غلط/);
  assert.ok(!r.headers["Set-Cookie"], "wrong passcode must not set a session cookie");
});

test("admin login: right passcode redirects (303) and sets a session cookie", async () => {
  const env = freshEnv();
  const r = await login(env);
  assert.equal(r.status, 303);
  assert.match(String(r.headers.Location || ""), /view=dashboard/);
  const cookie = sessionCookieFrom(r);
  assert.ok(cookie.length > COOKIE_NAME.length + 10);
  // The issued cookie actually authenticates a dashboard view.
  const dash = await callAdmin(env, { method: "GET", view: "dashboard", cookie });
  assert.equal(dash.status, 200);
  assert.match(dash.text, /نظرة عامة/);
});

test("admin session: forged/tampered cookie shows the login page", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  const forged = tamperedCookie(cookie);
  assert.notEqual(forged, cookie);
  const r = await callAdmin(env, { method: "GET", view: "dashboard", cookie: forged });
  assert.equal(r.status, 200);
  assert.match(r.text, /تسجيل الدخول/);
  assert.doesNotMatch(r.text, /نظرة عامة/);
});

test("admin session: cookie signed with a different passcode shows the login page", async () => {
  const env = freshEnv();
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const hex = crypto.createHmac("sha256", "someone-elses-passcode").update(String(exp)).digest("hex");
  const r = await callAdmin(env, { method: "GET", view: "dashboard", cookie: COOKIE_NAME + "=" + exp + "." + hex });
  assert.match(r.text, /تسجيل الدخول/);
  assert.doesNotMatch(r.text, /نظرة عامة/);
});

test("admin session: expired cookie shows the login page", async () => {
  const env = freshEnv();
  const r = await callAdmin(env, { method: "GET", view: "dashboard", cookie: expiredCookie() });
  assert.equal(r.status, 200);
  assert.match(r.text, /تسجيل الدخول/);
  assert.doesNotMatch(r.text, /نظرة عامة/);
});

// ============================ LIBRARY: YEAR RULE ============================
test("admin library: year 2023 is rejected with an Arabic error and nothing is stored", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  const r = await callAdmin(env, { method: "POST", fields: uploadFields(2023), files: [SAMPLE_FILE], cookie });
  assert.equal(r.status, 303);
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /السنة الدراسية لازم تكون 2024 أو 2025 أو 2026 أو 2027/);
  assert.deepEqual(await getLibraryIndex(env), []);
  assert.ok(!env.NEBRAS_KV._map.has("library:index"), "no library index may be written on rejection");
  assert.ok(!env.NEBRAS_KV._map.has("library:file:lib_"), "no file may be written on rejection");
});

test("admin library: year 2028 is rejected with an Arabic error and nothing is stored", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  const r = await callAdmin(env, { method: "POST", fields: uploadFields(2028), files: [SAMPLE_FILE], cookie });
  assert.equal(r.status, 303);
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /السنة الدراسية لازم تكون 2024 أو 2025 أو 2026 أو 2027/);
  assert.deepEqual(await getLibraryIndex(env), []);
});

test("admin library: years 2024/2025/2026/2027 are accepted and stored", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  for (const year of [2024, 2025, 2026, 2027]) {
    const r = await callAdmin(env, { method: "POST", fields: uploadFields(year), files: [SAMPLE_FILE], cookie });
    assert.equal(r.status, 303, `year ${year} must redirect, not error`);
    assert.match(String(r.headers.Location || ""), /saved=1/, `year ${year} must save`);
  }
  const index = await getLibraryIndex(env);
  assert.equal(index.length, 4);
  assert.deepEqual(index.map(x => x.year).sort(), ["2024", "2025", "2026", "2027"]);
  for (const item of index) {
    assert.ok(item.id, "stored item needs an id");
    assert.equal(await env.NEBRAS_KV.get("library:file:" + item.id, "text"), SAMPLE_FILE.base64);
  }
});

// ============================ BANK: VALIDATION ==============================
function q1UpdateFields(overrides = {}) {
  const q = QUESTIONS.find(x => x.id === 1);
  return {
    action: "bank_update",
    id: "1",
    q: q.q,
    topic: q.topic,
    type: q.type,
    choices: [...q.choices],
    a: String(ANSWER_KEY[1].a),
    e: ANSWER_KEY[1].e || "",
    ...overrides
  };
}

test("admin bank: update with a correct index outside the choices is rejected and the bank is unchanged", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  const r = await callAdmin(env, { method: "POST", fields: q1UpdateFields({ a: "9" }), cookie });
  assert.equal(r.status, 303);
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /الإجابة الصحيحة مش صحيحة/);
  // Nothing was written to KV: reads still come from the static bank.
  assert.ok(!env.NEBRAS_KV._map.has("bank:questions"), "rejected update must not write questions to KV");
  assert.ok(!env.NEBRAS_KV._map.has("bank:key"), "rejected update must not write the key to KV");
  assert.deepEqual(await getQuestions(env), QUESTIONS);
  assert.deepEqual(await getKey(env), ANSWER_KEY);
});

test("admin bank: valid update is saved to KV and visible on the next bank view", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  const newStem = "نص سؤال معدل للاختبار — أي مما يلي صحيح؟";
  const r = await callAdmin(env, { method: "POST", fields: q1UpdateFields({ q: newStem }), cookie });
  assert.equal(r.status, 303);
  assert.match(String(r.headers.Location || ""), /saved=1/);
  const stored = await getQuestions(env);
  assert.equal(stored.find(x => x.id === 1).q, newStem);
  const view = await callAdmin(env, { method: "GET", view: "bank", cookie });
  assert.equal(view.status, 200);
  assert.ok(view.text.includes(newStem), "updated stem must appear in the bank view");
});

test("admin bank: add with an answer not among the choices is rejected", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  const r = await callAdmin(env, {
    method: "POST",
    fields: {
      action: "bank_add",
      q: "سؤال جديد للاختبار؟",
      topic: "كاتيونات",
      type: "اختيار",
      choices: ["أول", "تاني", "تالت", "رابع"],
      a: "7",
      e: ""
    },
    cookie
  });
  assert.equal(r.status, 303);
  const page = await followRedirect(env, r, cookie);
  assert.match(page.text, /الإجابة الصحيحة مش صحيحة/);
  assert.equal((await getQuestions(env)).length, 60);
  assert.ok(!env.NEBRAS_KV._map.has("bank:questions"), "rejected add must not write to KV");
});

// ============================ REVIEW: APPLY PENDING =========================
test("admin review: applying q54-stem changes the stored Q54 stem to the النيتروز text and shows it applied", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  const edit = PENDING_EDITS.find(x => x.id === "q54-stem");
  assert.ok(edit, "q54-stem must exist in PENDING_EDITS");
  assert.ok(edit.next.includes("النيتروز"), "pending q54-stem text must mention النيتروز");
  assert.notEqual(
    QUESTIONS.find(x => x.id === 54).q, edit.next,
    "precondition: the static Q54 stem must still be the pre-review text"
  );
  const r = await callAdmin(env, { method: "POST", fields: { action: "apply_pending", pendingId: "q54-stem" }, cookie });
  assert.equal(r.status, 303);
  assert.match(String(r.headers.Location || ""), /saved=1/);
  const stored = await getQuestions(env);
  const q54 = stored.find(x => x.id === 54);
  assert.equal(q54.q, edit.next);
  assert.ok(q54.q.includes("النيتروز"));
  assert.ok(!q54.q.includes("البيرروز"), "the typo must be gone from the stored stem");
  const view = await callAdmin(env, { method: "GET", view: "review", cookie });
  assert.equal(view.status, 200);
  assert.ok(view.text.includes("النيتروز"), "review view must show the applied النيتروز text");
  assert.match(view.text, /مطبّق/);
});

test("admin review: applying q34-note does NOT change the key (a stays 2)", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  assert.equal(ANSWER_KEY[34].a, 2, "precondition: static Q34 key is 2 (ج)");
  const edit = PENDING_EDITS.find(x => x.id === "q34-note");
  assert.ok(edit, "q34-note must exist in PENDING_EDITS");
  const r = await callAdmin(env, { method: "POST", fields: { action: "apply_pending", pendingId: "q34-note" }, cookie });
  assert.equal(r.status, 303);
  assert.match(String(r.headers.Location || ""), /saved=1/);
  const key = await getKey(env);
  assert.equal(key[34].a, 2, "applying the note must leave the official key letter unchanged");
  assert.equal(key[34].e, edit.next, "only the explanation changes");
  const view = await callAdmin(env, { method: "GET", view: "review", cookie });
  assert.match(view.text, /مطبّق/);
});

// ============================ ADMIN PATHS / AUTH GATE =======================
const VIEWS = [
  ["dashboard", /نظرة عامة/],
  ["bank", /بنك الأسئلة/],
  ["review", /المراجعة البشرية/],
  ["library", /ملفات المكتبة/]
];

test("admin paths: unauthenticated GET /admin (all views) shows the login page", async () => {
  const env = freshEnv();
  for (const [view] of VIEWS) {
    const r = await callAdmin(env, { method: "GET", view });
    assert.equal(r.status, 200, `GET ${view} must render, not redirect`);
    assert.match(r.text, /تسجيل الدخول/, `GET ${view} without a session must show the login page`);
  }
});

test("admin paths: authenticated GET /admin views return 200 HTML with the expected Arabic headings", async () => {
  const env = freshEnv();
  const cookie = sessionCookieFrom(await login(env));
  for (const [view, heading] of VIEWS) {
    const r = await callAdmin(env, { method: "GET", view, cookie });
    assert.equal(r.status, 200, `GET ${view} must be 200`);
    assert.match(r.text, /<!DOCTYPE html>/, `GET ${view} must be a full HTML page`);
    assert.match(r.text, heading, `GET ${view} must contain its Arabic heading`);
    assert.match(r.text, /لوحة إدارة نبراس/, `GET ${view} must carry the admin chrome`);
  }
});
