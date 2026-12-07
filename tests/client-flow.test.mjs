// NEBRAS end-to-end client flow test — run with plain node:  node --test tests/
// Loads the REAL public/grading.js + public/app.js in a vm context with a
// minimal DOM/localStorage/fetch shim, then drives the actual exam workflow:
// start -> answer -> refresh mid-exam -> submit -> review -> history ->
// mistakes exam. The /api/score calls go through the REAL api/score.js
// handler (same code the Cloudflare/Netlify adapters wrap).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import scoreHandler from "../api/score.js";
import { ANSWER_KEY } from "../api/_key.js";
import { QUESTIONS } from "../api/_questions.js";

const QUESTIONS_JSON = JSON.parse(fs.readFileSync(new URL("../public/questions.json", import.meta.url), "utf8"));
const GRADING_SRC = fs.readFileSync(new URL("../public/grading.js", import.meta.url), "utf8");
const APP_SRC = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

// ---------- minimal DOM shim (only what app.js touches) ----------
class El {
  constructor() {
    this.children = [];
    this.style = {};
    this.dataset = {};
    this._html = "";
    this._text = "";
    this.value = "";
    this.options = [];
    this.disabled = false;
    this.classList = {
      _s: new Set(),
      add: (...c) => c.forEach(x => this.classList._s.add(x)),
      remove: (...c) => c.forEach(x => this.classList._s.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) this.classList._s.has(c) ? this.classList._s.delete(c) : this.classList._s.add(c);
        else force ? this.classList._s.add(c) : this.classList._s.delete(c);
      },
      contains: c => this.classList._s.has(c)
    };
  }
  // Keep innerHTML/textContent in sync like a real DOM node (app.js uses both).
  set innerHTML(v) { this._html = String(v); this._text = String(v); }
  get innerHTML() { return this._html; }
  set textContent(v) { this._text = String(v); this._html = String(v); }
  get textContent() { return this._text; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
  scrollIntoView() {}
  closest() { return null; }
}

function makeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    _dump: () => Object.fromEntries(m)
  };
}

// Calls the real /api/score handler and records every request/response so the
// test can prove the review never leaks questions outside the exam.
function makeFetch(scoreLog) {
  return async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("/questions.json")) return { json: async () => QUESTIONS_JSON };
    if (u.includes("/api/score")) {
      const body = JSON.parse(opts.body || "{}");
      let statusCode = 200, payload = null;
      const res = {
        setHeader() {},
        status(code) { statusCode = code; return { json(o) { payload = o; }, end(d) { payload = d; } }; }
      };
      scoreHandler({ method: "POST", body: JSON.stringify(body) }, res);
      scoreLog.push({ request: body, response: payload, status: statusCode });
      return { json: async () => payload };
    }
    if (u.includes("/api/models")) throw new Error("no models in test");
    throw new Error("unexpected fetch: " + u);
  };
}

function loadApp(storage, scoreLog) {
  const els = new Map();
  const elFor = key => { if (!els.has(key)) els.set(key, new El()); return els.get(key); };
  const document = {
    // "#id" selectors and getElementById must hit the SAME element.
    querySelector: s => elFor(s.startsWith("#") ? "id:" + s.slice(1) : "q:" + s),
    querySelectorAll: () => [],
    getElementById: id => elFor("id:" + id),
    createElement: () => new El()
  };
  const sandbox = {
    console, setTimeout, clearTimeout,
    setInterval: (fn, ms) => { const h = setInterval(fn, ms); if (h.unref) h.unref(); return h; },
    clearInterval, Date, JSON, Math, Object, Array, Number, String, Set, Map, Promise,
    localStorage: storage, fetch: makeFetch(scoreLog),
    confirm: () => true,
    scrollTo: () => {},
    document,
    URL: { createObjectURL: () => "" }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(GRADING_SRC, sandbox, { filename: "grading.js" });
  vm.runInContext(APP_SRC, sandbox, { filename: "app.js" });
  return { sandbox, document, elFor };
}

const tick = (ms = 50) => new Promise(r => setTimeout(r, ms));
function run(ctx, code) { return vm.runInContext(code, ctx.sandbox); }
function runJSON(ctx, code) { return JSON.parse(vm.runInContext(`JSON.stringify(${code})`, ctx.sandbox)); }
function attemptsOf(storage) { return JSON.parse(storage.getItem("nbrs_attempts") || "[]"); }

const LEGACY_ATTEMPT = {
  date: "2026-12-05T10:00:00.000Z", kind: "امتحان سريع — 10 سؤال",
  score: 7, total: 10, correct: 7, wrong: 3, blank: 0, percent: 70, durationSec: 300,
  wrongIds: [2, 5, 7],
  topics: [{ topic: "كاتيونات", state: "correct" }, { topic: "أنيونات", state: "wrong" }]
};

test("full exam workflow: start -> answer -> refresh -> submit -> review -> history -> mistakes exam", async () => {
  const storage = makeStorage();
  const scoreLog = [];

  // 1) Fresh load, no attempts: home shows the honest empty state.
  let ctx = loadApp(storage, scoreLog);
  await tick();
  assert.match(ctx.elFor("id:homeStats").innerHTML, /لسه ممتحنتش/);
  assert.equal(runJSON(ctx, "QUESTIONS.length"), 60);

  // 2) Regression: a LEGACY attempt (wrong stored as a NUMBER) is already in
  // localStorage. Before the fix, init crashed here on (a.wrong||[]).forEach.
  storage.setItem("nbrs_attempts", JSON.stringify([LEGACY_ATTEMPT]));
  ctx = loadApp(storage, scoreLog);
  await tick();
  assert.deepEqual(runJSON(ctx, "wrongIds()"), [2, 5, 7]);
  assert.match(ctx.elFor("id:attemptsList").innerHTML, /7\/10/);
  assert.match(ctx.elFor("id:mistakesNote").innerHTML, /3 سؤال/);

  // 3) Start a quick 10-question exam and answer 5 (3 right, 2 wrong).
  run(ctx, "startExam('custom', 10)");
  const ids = runJSON(ctx, "exam.ids");
  assert.equal(ids.length, 10);
  const correctPick = ids.slice(0, 3), wrongPick = ids.slice(3, 5);
  for (const id of correctPick) run(ctx, `answerQ(${id}, ${ANSWER_KEY[id].a})`);
  for (const id of wrongPick) {
    const q = QUESTIONS.find(x => x.id === id);
    run(ctx, `answerQ(${id}, ${(ANSWER_KEY[id].a + 1) % q.choices.length})`);
  }
  run(ctx, "examGo(3)");
  const savedProgress = JSON.parse(storage.getItem("nbrs_exam_progress"));
  assert.equal(Object.keys(savedProgress.answers).length, 5, "answers persisted");
  assert.equal(savedProgress.idx, 3, "position persisted");
  assert.ok(savedProgress.attemptId, "attemptId assigned at start");
  const endAtBefore = savedProgress.endAt;

  // 4) Refresh mid-exam: reload the app in a fresh context, same storage.
  // Answers, position AND the timer deadline must survive.
  ctx = loadApp(storage, scoreLog);
  await tick();
  assert.deepEqual(runJSON(ctx, "exam.ids"), ids);
  assert.deepEqual(runJSON(ctx, "exam.answers"), savedProgress.answers);
  assert.equal(runJSON(ctx, "exam.idx"), 3);
  assert.equal(runJSON(ctx, "exam.endAt"), endAtBefore, "timer must not reset on refresh");
  assert.equal(runJSON(ctx, "exam.attemptId"), savedProgress.attemptId);

  // 5) Submit twice concurrently (double-click / timer race) — exactly ONE
  // attempt must be recorded.
  await run(ctx, "Promise.all([submitExam(false), submitExam(false)])");
  await tick();
  const attempts = attemptsOf(storage);
  assert.equal(attempts.length, 2, "legacy + exactly one new attempt");
  const mine = attempts[attempts.length - 1];
  assert.equal(mine.totalQuestions, 10);
  assert.equal(mine.correctCount, 3);
  assert.equal(mine.wrongCount, 2);
  assert.equal(mine.unansweredCount, 5);
  assert.equal(mine.score, 3);
  assert.equal(mine.percentage, 30);
  assert.equal(mine.correctCount + mine.wrongCount + mine.unansweredCount, mine.totalQuestions);
  assert.deepEqual([...mine.wrongIds].sort((a, b) => a - b), [...wrongPick].sort((a, b) => a - b));
  assert.equal(mine.attemptId, savedProgress.attemptId, "same attemptId through the whole flow");
  assert.equal(storage.getItem("nbrs_exam_progress"), "null", "progress cleared after submit");

  // 6) Result page shows score + per-question review (correct answer, mine, explanation).
  const resultHTML = ctx.elFor("id:resultArea").innerHTML;
  assert.match(resultHTML, /3\/10/);
  assert.match(resultHTML, /30%/);
  assert.match(resultHTML, /الشرح:/);

  // 7) No pre-submission leak: the score response reviewed ONLY the 10 exam
  // questions — never the other 50 answers.
  assert.equal(scoreLog.length, 1);
  assert.deepEqual(scoreLog[0].response.review.map(x => x.id).sort((a, b) => a - b), [...ids].sort((a, b) => a - b));
  assert.equal(scoreLog[0].response.totalQuestions, 10);

  // 8) History + analytics stay consistent with the result page.
  assert.match(ctx.elFor("id:attemptsList").innerHTML, /3\/10/);
  run(ctx, "renderAnalytics()");
  assert.match(ctx.elFor("id:analyticsBody").innerHTML, /30%/);

  // 9) Mistakes exam uses only valid wrong ids (legacy 2,5,7 + the 2 new ones).
  run(ctx, "startExam('mistakes')");
  const mistakeIds = runJSON(ctx, "exam.ids");
  const expected = [...new Set([2, 5, 7, ...wrongPick])].sort((a, b) => a - b);
  assert.deepEqual([...mistakeIds].sort((a, b) => a - b), expected);
  assert.ok(mistakeIds.every(id => QUESTIONS.some(q => q.id === id)), "no invalid ids");
  assert.equal(new Set(mistakeIds).size, mistakeIds.length, "no duplicate questions");
});

test("client bank contains no answer key", () => {
  const raw = fs.readFileSync(new URL("../public/questions.json", import.meta.url), "utf8");
  assert.ok(!raw.includes('"correct"'), "questions.json must not contain a correct field");
  assert.ok(!raw.includes('"answer"'), "questions.json must not contain an answer field");
  for (const q of QUESTIONS_JSON.questions) {
    assert.deepEqual(Object.keys(q).sort(), ["choices", "id", "page", "q", "topic", "type"]);
  }
});

test("full 60-question exam grades 60/60 when all answers are correct", async () => {
  const storage = makeStorage();
  const scoreLog = [];
  const ctx = loadApp(storage, scoreLog);
  await tick();
  run(ctx, "startExam('full')");
  const ids = runJSON(ctx, "exam.ids");
  assert.equal(ids.length, 60);
  for (const id of ids) run(ctx, `answerQ(${id}, ${ANSWER_KEY[id].a})`);
  await run(ctx, "submitExam(false)");
  await tick();
  const mine = attemptsOf(storage)[0];
  assert.equal(mine.correctCount, 60);
  assert.equal(mine.wrongCount, 0);
  assert.equal(mine.percentage, 100);
  assert.deepEqual(mine.wrongIds, []);
  assert.equal(scoreLog[0].response.totalQuestions, 60);
  // Mistakes exam with zero wrong answers refuses honestly.
  run(ctx, "startExam('mistakes')");
  assert.equal(run(ctx, "exam"), null, "no exam started when there are no mistakes");
});

test("submit still renders a result when persistence fails (localStorage throws)", async () => {
  const good = makeStorage();
  const failing = makeStorage();
  failing.setItem = () => { throw new Error("quota exceeded"); };
  const scoreLog = [];
  const ctx = loadApp(failing, scoreLog);
  await tick();
  run(ctx, "startExam('custom', 10)");
  const ids = runJSON(ctx, "exam.ids");
  run(ctx, `answerQ(${ids[0]}, ${ANSWER_KEY[ids[0]].a})`);
  await run(ctx, "submitExam(false)");
  await tick();
  assert.match(ctx.elFor("id:resultArea").innerHTML, /نتيجتك/);
  assert.equal(scoreLog.length, 1, "grading itself still happened");
  void good;
});

test("corrupted saved progress is discarded instead of crashing resume", async () => {
  const storage = makeStorage({
    nbrs_exam_progress: JSON.stringify({ ids: [999, "x"], answers: { 1: "bad" }, marked: "nope", endAt: "soon" })
  });
  const ctx = loadApp(storage, []);
  await tick();
  assert.equal(run(ctx, "exam"), null);
  assert.equal(storage.getItem("nbrs_exam_progress"), "null");
});
