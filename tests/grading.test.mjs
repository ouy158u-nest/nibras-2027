// NEBRAS grading tests — run with plain node:  node --test tests/
// (or: npm test). No framework, only node:test + node:assert.
// Covers the REAL server grading engine (api/_grade.js + api/score.js) and
// the REAL client normalizer (public/grading.js), plus the deployed
// Cloudflare adapter path when it exists in the tree.
import test from "node:test";
import assert from "node:assert/strict";
import { gradeExam, toIdList, sanitizeAnswers } from "../api/_grade.js";
import scoreHandler from "../api/score.js";
import { QUESTIONS } from "../api/_questions.js";
import { ANSWER_KEY } from "../api/_key.js";
import "../public/grading.js";

const G = globalThis.NebrasGrading;
const ALL_IDS = QUESTIONS.map(q => q.id);
const keyOf = id => ANSWER_KEY[id].a;
const allCorrectAnswers = () => Object.fromEntries(ALL_IDS.map(id => [id, keyOf(id)]));

// Independently computed expectation for a given answer map (uses only the
// public bank + the key, recomputed here rather than trusting the engine).
function expectedFor(answers, ids = ALL_IDS) {
  let correct = 0, wrong = 0, blank = 0;
  const wrongIds = [];
  for (const id of ids) {
    const q = QUESTIONS.find(x => x.id === id);
    const mine = answers[String(id)];
    const ok = typeof mine === "number" && Number.isInteger(mine) && mine >= 0 && mine < q.choices.length;
    if (!ok) blank++;
    else if (mine === ANSWER_KEY[id].a) correct++;
    else { wrong++; wrongIds.push(id); }
  }
  return { correct, wrong, blank, wrongIds, total: ids.length, percent: Math.round((correct / ids.length) * 1000) / 10 };
}

function assertInvariant(r) {
  assert.equal(r.correctCount + r.wrongCount + r.unansweredCount, r.totalQuestions,
    "correct + wrong + unanswered must equal total");
  assert.equal(r.score, r.correctCount, "score = correctCount (weight 1)");
  assert.equal(r.maxScore, r.totalQuestions);
  assert.equal(r.answeredCount, r.correctCount + r.wrongCount);
  assert.equal(r.wrongIds.length, r.wrongCount);
  assert.equal(r.correctIds.length, r.correctCount);
  assert.equal(r.unansweredIds.length, r.unansweredCount);
  assert.equal(r.percentage, Math.round((r.correctCount / r.totalQuestions) * 1000) / 10);
}

// --- mock req/res for the Vercel-style handler -------------------------------
function callScore(body, method = "POST") {
  let statusCode = 200, payload = null, ended = false;
  const res = {
    setHeader() {},
    status(code) {
      statusCode = code;
      return {
        json(obj) { payload = obj; ended = true; },
        end(d) { payload = d; ended = true; }
      };
    }
  };
  scoreHandler({ method, body: typeof body === "string" ? body : JSON.stringify(body) }, res);
  assert.ok(ended, "handler must end the response");
  return { status: statusCode, body: payload };
}

// ============================ SERVER GRADING ================================
test("server: all-correct full exam (60) scores 60/60, 100%", () => {
  const r = gradeExam({ answers: allCorrectAnswers() });
  assert.equal(r.totalQuestions, 60);
  assert.equal(r.correctCount, 60);
  assert.equal(r.wrongCount, 0);
  assert.equal(r.unansweredCount, 0);
  assert.equal(r.score, 60);
  assert.equal(r.percentage, 100);
  assert.deepEqual(r.wrongIds, []);
  assert.equal(r.review.length, 60);
  assert.ok(r.review.every(x => x.state === "correct"));
  assertInvariant(r);
});

test("server: all-wrong full exam scores 0, every id in wrongIds", () => {
  const answers = {};
  for (const id of ALL_IDS) {
    const q = QUESTIONS.find(x => x.id === id);
    answers[id] = (keyOf(id) + 1) % q.choices.length;
  }
  const r = gradeExam({ answers });
  assert.equal(r.correctCount, 0);
  assert.equal(r.wrongCount, 60);
  assert.equal(r.unansweredCount, 0);
  assert.equal(r.score, 0);
  assert.equal(r.percentage, 0);
  assert.deepEqual([...r.wrongIds].sort((a, b) => a - b), ALL_IDS);
  assertInvariant(r);
});

test("server: all-unanswered scores 0 with 60 blank", () => {
  const r = gradeExam({ answers: {} });
  assert.equal(r.correctCount, 0);
  assert.equal(r.wrongCount, 0);
  assert.equal(r.unansweredCount, 60);
  assert.equal(r.score, 0);
  assert.equal(r.percentage, 0);
  assertInvariant(r);
});

test("server: mixed exam matches independently computed expectation", () => {
  const answers = {};
  ALL_IDS.slice(0, 30).forEach(id => { answers[id] = keyOf(id); }); // 30 right
  ALL_IDS.slice(30, 40).forEach(id => { const q = QUESTIONS.find(x => x.id === id); answers[id] = (keyOf(id) + 1) % q.choices.length; }); // 10 wrong
  // last 20 left blank
  const r = gradeExam({ answers });
  const e = expectedFor(answers);
  assert.equal(r.correctCount, e.correct);
  assert.equal(r.wrongCount, e.wrong);
  assert.equal(r.unansweredCount, e.blank);
  assert.equal(r.percentage, e.percent);
  assert.deepEqual([...r.wrongIds].sort((a, b) => a - b), e.wrongIds);
  assertInvariant(r);
});

test("server: malformed answers never score and never crash (string/float/negative/out-of-range/null/object/array)", () => {
  const answers = allCorrectAnswers();
  answers[1] = "0";        // string, not a number
  answers[2] = 1.5;        // float
  answers[3] = -1;         // negative
  answers[4] = 4;          // out of range for a 4-choice question
  answers[5] = null;
  answers[6] = { a: 0 };   // object
  answers[7] = [0];        // array
  answers[53] = 2;         // out of range for a صح/خطأ question (2 choices)
  const r = gradeExam({ answers });
  // 8 malformed answers become blank; the other 52 stay correct.
  assert.equal(r.correctCount, 52);
  assert.equal(r.wrongCount, 0);
  assert.equal(r.unansweredCount, 8);
  for (const id of [1, 2, 3, 4, 5, 6, 7, 53]) {
    assert.equal(r.review.find(x => x.id === id).state, "blank", `Q${id} must be blank`);
    assert.equal(r.review.find(x => x.id === id).yourAnswer, null);
  }
  assertInvariant(r);
});

test("server: answers for unknown question ids are ignored", () => {
  const answers = allCorrectAnswers();
  answers[999] = 0; answers[12345] = 3; answers["abc"] = 0;
  const r = gradeExam({ answers });
  assert.equal(r.correctCount, 60);
  assert.equal(r.unansweredCount, 0);
  assertInvariant(r);
});

test("server: answers for questions outside the exam ids are ignored", () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const answers = allCorrectAnswers(); // answers for all 60, exam is only 10
  const r = gradeExam({ answers, ids });
  assert.equal(r.totalQuestions, 10);
  assert.equal(r.correctCount, 10);
  assert.equal(r.review.length, 10);
  assert.deepEqual(r.review.map(x => x.id), ids);
  assertInvariant(r);
});

test("server: quick exams 10/20/30 grade only their questions", () => {
  for (const n of [10, 20, 30]) {
    const ids = ALL_IDS.slice(0, n);
    const answers = {};
    ids.forEach((id, i) => { answers[id] = i % 2 === 0 ? keyOf(id) : (keyOf(id) + 1) % 4; });
    const r = gradeExam({ answers, ids });
    const e = expectedFor(answers, ids);
    assert.equal(r.totalQuestions, n, `quick exam ${n}`);
    assert.equal(r.correctCount, e.correct);
    assert.equal(r.wrongCount, e.wrong);
    assert.equal(r.unansweredCount, e.blank);
    assert.equal(r.maxScore, n);
    assertInvariant(r);
  }
});

test("server: mistakes exam (arbitrary subset) grades only those ids", () => {
  const ids = [2, 5, 7, 55];
  const answers = { 2: keyOf(2), 5: (keyOf(5) + 1) % 4, 7: keyOf(7) }; // 55 blank
  const r = gradeExam({ answers, ids });
  assert.equal(r.totalQuestions, 4);
  assert.equal(r.correctCount, 2);
  assert.equal(r.wrongCount, 1);
  assert.equal(r.unansweredCount, 1);
  assert.deepEqual(r.wrongIds, [5]);
  assertInvariant(r);
});

test("server: duplicate / string / invalid ids in the exam list are deduped and dropped", () => {
  const r = gradeExam({ answers: allCorrectAnswers(), ids: [1, 1, "2", 999, null, 3, "abc", 3] });
  assert.deepEqual(r.review.map(x => x.id), [1, 2, 3]);
  assert.equal(r.totalQuestions, 3);
  assertInvariant(r);
});

test("server: question with a missing answer key is skipped, never scored", () => {
  const questions = [
    { id: 1, type: "اختيار", topic: "t", page: 1, q: "q1", choices: ["a", "b", "c", "d"] },
    { id: 2, type: "اختيار", topic: "t", page: 1, q: "q2", choices: ["a", "b", "c", "d"] },
    { id: 3, type: "اختيار", topic: "t", page: 1, q: "q3", choices: ["a", "b", "c", "d"] }
  ];
  const answerKey = { 1: { a: 0, e: "" }, 3: { a: 2, e: "" } }; // Q2 has NO key
  const r = gradeExam({ answers: { 1: 0, 2: 1, 3: 2 }, ids: [1, 2, 3] }, { questions, answerKey });
  assert.deepEqual(r.skippedIds, [2]);
  assert.equal(r.totalQuestions, 2);
  assert.equal(r.correctCount, 2);
  assert.equal(r.wrongCount, 0);
  assertInvariant(r);
});

test("server: exam with no gradeable question at all throws (no silent 60/60)", () => {
  assert.throws(() => gradeExam({ answers: {}, ids: [999] }));
  assert.throws(() => gradeExam({ answers: {} }, { questions: [], answerKey: {} }));
});

test("server: randomized exams always satisfy the invariant", () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let trial = 0; trial < 25; trial++) {
    const n = 5 + Math.floor(rnd() * 56);
    const ids = [...ALL_IDS].sort(() => rnd() - 0.5).slice(0, n);
    const answers = {};
    for (const id of ids) {
      const roll = rnd();
      const q = QUESTIONS.find(x => x.id === id);
      if (roll < 0.4) answers[id] = keyOf(id);
      else if (roll < 0.7) answers[id] = Math.floor(rnd() * q.choices.length);
      else if (roll < 0.8) answers[id] = "bad"; // malformed -> blank
      // else blank
    }
    const r = gradeExam({ answers, ids });
    const e = expectedFor(answers, ids);
    assert.equal(r.correctCount, e.correct, `trial ${trial}`);
    assert.equal(r.wrongCount, e.wrong, `trial ${trial}`);
    assert.equal(r.unansweredCount, e.blank, `trial ${trial}`);
    assertInvariant(r);
  }
});

test("server: gradeExam does not mutate its input", () => {
  const input = { answers: { 1: 0 }, ids: [1, 2, 1], durationSec: 5 };
  const snap = JSON.stringify(input);
  gradeExam(input);
  assert.equal(JSON.stringify(input), snap);
});

// ============================ /api/score HANDLER ============================
test("handler: POST full exam returns canonical + legacy fields", () => {
  const { status, body } = callScore({ answers: allCorrectAnswers() });
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.status, "submitted");
  assert.equal(body.totalQuestions, 60);
  assert.equal(body.total, 60); // legacy alias kept
  assert.equal(body.correctCount, 60);
  assert.equal(body.correct, 60);
  assert.equal(body.wrongCount, 0);
  assert.equal(body.wrong, 0);
  assert.equal(body.unansweredCount, 0);
  assert.equal(body.blank, 0);
  assert.equal(body.percentage, 100);
  assert.equal(body.percent, 100);
  assertInvariant(body);
});

test("handler: POST quick exam returns the subset total, not 60", () => {
  const ids = ALL_IDS.slice(0, 10);
  const { status, body } = callScore({ answers: allCorrectAnswers(), ids });
  assert.equal(status, 200);
  assert.equal(body.totalQuestions, 10);
  assert.equal(body.review.length, 10);
  assert.deepEqual(body.review.map(x => x.id), ids);
  assertInvariant(body);
});

test("handler: attemptId/examId are echoed back", () => {
  const { body } = callScore({ answers: {}, attemptId: "att-test-1", examId: "custom" });
  assert.equal(body.attemptId, "att-test-1");
  assert.equal(body.examId, "custom");
});

test("handler: GET is rejected, OPTIONS ok, malformed JSON body grades as all-blank (old behaviour kept)", () => {
  assert.equal(callScore({}, "GET").status, 405);
  assert.equal(callScore({}, "OPTIONS").status, 200);
  const bad = callScore("{not json");
  assert.equal(bad.status, 200);
  assert.equal(bad.body.unansweredCount, 60);
});

test("handler: exam with only invalid ids returns 400, not a fake score", () => {
  const { status, body } = callScore({ answers: {}, ids: [999, 1000] });
  assert.equal(status, 400);
  assert.equal(body.ok, false);
});

test("handler via Cloudflare adapter (when present in this tree)", async t => {
  let adapt;
  try {
    ({ adapt } = await import("../functions/api/_adapter.js"));
  } catch {
    t.skip("no Cloudflare adapter in this tree (Netlify tree)");
    return;
  }
  const handle = adapt(scoreHandler);
  const req = new Request("http://localhost/api/score", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ answers: allCorrectAnswers(), ids: ALL_IDS.slice(0, 10) })
  });
  const res = await handle({ request: req, env: {} });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.totalQuestions, 10);
  assert.equal(body.correctCount, 10);
  assertInvariant(body);
});

// ============================ CLIENT NORMALIZER =============================
const LEGACY_ATTEMPT = {
  date: "2026-12-05T10:00:00.000Z",
  kind: "امتحان سريع — 10 سؤال",
  score: 7, total: 10, correct: 7,
  wrong: 3, // <- the old bug: a NUMBER stored under a name the code read as an array
  blank: 0, percent: 70, durationSec: 300,
  wrongIds: [2, 5, 7],
  topics: [{ topic: "كاتيونات", state: "correct" }, { topic: "أنيونات", state: "wrong" }]
};

test("client: the reported crash — (a.wrong || []).forEach throws on legacy attempts", () => {
  // This is exactly what app.js:117 did before the fix.
  assert.throws(() => (LEGACY_ATTEMPT.wrong || []).forEach(() => {}), TypeError);
  // And the fix: the normalizer migrates wrong:number -> wrongCount, keeps wrongIds.
  const a = G.normalizeAttempt(LEGACY_ATTEMPT, ALL_IDS);
  assert.ok(a);
  assert.equal(a.wrongCount, 3);
  assert.equal(a.wrong, 3);
  assert.deepEqual(a.wrongIds, [2, 5, 7]);
  assert.equal(a.correctCount, 7);
  assert.equal(a.totalQuestions, 10);
  assert.equal(a.unansweredCount, 0);
  assert.equal(a.percentage, 70);
  assert.equal(a.correctCount + a.wrongCount + a.unansweredCount, a.totalQuestions);
});

test("client: wrong=null / wrong=object / wrong=string never crash; count derived from wrongIds", () => {
  for (const badWrong of [null, {}, [], "3", undefined]) {
    const a = G.normalizeAttempt({ ...LEGACY_ATTEMPT, wrong: badWrong }, ALL_IDS);
    assert.ok(a, `wrong=${JSON.stringify(badWrong)}`);
    assert.equal(a.wrongCount, 3, `wrong=${JSON.stringify(badWrong)}`);
    assert.deepEqual(a.wrongIds, [2, 5, 7]);
  }
  // No wrongIds at all: count survives, array is an explicit empty list.
  const a = G.normalizeAttempt({ ...LEGACY_ATTEMPT, wrongIds: undefined }, ALL_IDS);
  assert.equal(a.wrongCount, 3);
  assert.deepEqual(a.wrongIds, []);
  assert.equal(a.wrongIdsComplete, false);
});

test("client: wrongIds with duplicates, numeric strings, invalid ids are cleaned", () => {
  const a = G.normalizeAttempt({ ...LEGACY_ATTEMPT, wrongIds: [2, "5", 5, 999, null, 7, 2] }, ALL_IDS);
  assert.deepEqual(a.wrongIds, [2, 5, 7]);
});

test("client: corrupted stored attempts list is repaired, garbage dropped", () => {
  assert.deepEqual(G.normalizeAttempts("not an array", ALL_IDS), []);
  assert.deepEqual(G.normalizeAttempts(null, ALL_IDS), []);
  assert.deepEqual(G.normalizeAttempts([null, "x", 42, {}, { total: 0 }], ALL_IDS), []);
  const list = G.normalizeAttempts([null, LEGACY_ATTEMPT, { ...LEGACY_ATTEMPT, attemptId: "a1" }, { ...LEGACY_ATTEMPT, attemptId: "a1" }], ALL_IDS);
  assert.equal(list.length, 2, "one legacy (no id) + one deduped a1");
  assert.ok(list.every(x => x.correctCount + x.wrongCount + x.unansweredCount === x.totalQuestions));
});

test("client: string percent / missing fields are recomputed, not trusted", () => {
  const a = G.normalizeAttempt({ date: "2026-12-05T00:00:00.000Z", kind: "x", total: 10, correct: 4, wrong: 1, percent: "not a number", wrongIds: [9] }, ALL_IDS);
  assert.equal(a.percentage, 40);
  assert.equal(a.unansweredCount, 5);
  assert.equal(a.score, 4);
  assert.equal(a.maxScore, 10);
  assert.equal(a.durationSeconds, 0);
});

test("client: counts that break the invariant are clamped back to it", () => {
  const a = G.normalizeAttempt({ total: 10, correct: 8, wrong: 5, blank: 4, wrongIds: [1, 2, 3, 4, 5] }, ALL_IDS);
  assert.ok(a);
  assert.equal(a.correctCount + a.wrongCount + a.unansweredCount, a.totalQuestions);
  assert.equal(a.wrongCount, 2, "wrong clamped to total - correct");
  assert.equal(a.unansweredCount, 0);
});

test("client: recordAttempt is idempotent by attemptId", () => {
  const attempt = { attemptId: "att-1", kind: "امتحان", totalQuestions: 10, correctCount: 6, wrongCount: 2, unansweredCount: 2, wrongIds: [3, 4] };
  const first = G.recordAttempt([], attempt);
  assert.equal(first.added, true);
  assert.equal(first.list.length, 1);
  const second = G.recordAttempt(first.list, attempt);
  assert.equal(second.added, false, "re-submitting the same attemptId must not duplicate");
  assert.equal(second.list.length, 1);
  const third = G.recordAttempt(second.list, { ...attempt, attemptId: "att-2" });
  assert.equal(third.added, true);
  assert.equal(third.list.length, 2);
});

test("client: buildAttemptFromResult works with canonical and legacy-only responses", () => {
  const res = gradeExam({ answers: { 1: keyOf(1), 2: (keyOf(2) + 1) % 4 }, ids: [1, 2, 3] });
  const a = G.buildAttemptFromResult(res, { label: "امتحان سريع", date: "2026-12-05T00:00:00.000Z", attemptId: "att-9" });
  assert.ok(a);
  assert.equal(a.attemptId, "att-9");
  assert.equal(a.totalQuestions, 3);
  assert.equal(a.correctCount, 1);
  assert.equal(a.wrongCount, 1);
  assert.equal(a.unansweredCount, 1);
  assert.deepEqual(a.wrongIds, [2]);
  assert.equal(a.topics.length, 3);

  // Legacy-only server response (no canonical fields, no id arrays).
  const legacyRes = { score: 1, total: 3, correct: 1, wrong: 1, blank: 1, percent: 33.3, durationSec: 60, review: res.review };
  const b = G.buildAttemptFromResult(legacyRes, { label: "x" });
  assert.ok(b);
  assert.equal(b.correctCount, 1);
  assert.equal(b.wrongCount, 1);
  assert.equal(b.unansweredCount, 1);
  assert.equal(b.totalQuestions, 3);
  assert.equal(b.wrongIds.length, 1);

  assert.equal(G.buildAttemptFromResult({ score: 1 }, {}), null, "no review -> null");
  assert.equal(G.buildAttemptFromResult(null, {}), null);
});

test("client: normalizeExamProgress restores a mid-exam state, rejects corrupt ones", () => {
  const good = {
    attemptId: "att-1", kind: "custom", label: "امتحان سريع", ids: [1, 2, 3],
    answers: { 1: 0, 2: 3, 3: 99, 999: 0, 2.5: 0 }, idx: 1, marked: [2, 999],
    endAt: Date.now() + 600000, startedAt: Date.now()
  };
  const p = G.normalizeExamProgress(good, QUESTIONS);
  assert.ok(p);
  assert.deepEqual(p.ids, [1, 2, 3]);
  assert.deepEqual(p.answers, { 1: 0, 2: 3 }, "out-of-range + unknown ids dropped");
  assert.equal(p.idx, 1);
  assert.deepEqual(p.marked, [2]);
  assert.equal(p.attemptId, "att-1");

  assert.equal(G.normalizeExamProgress(null, QUESTIONS), null);
  assert.equal(G.normalizeExamProgress({ ids: [] }, QUESTIONS), null);
  assert.equal(G.normalizeExamProgress({ ids: [999] }, QUESTIONS), null, "no valid ids");
  assert.equal(G.normalizeExamProgress({ ids: [1], endAt: "soon" }, QUESTIONS), null, "no endAt");
  assert.equal(G.normalizeExamProgress({ ids: [1], endAt: Date.now() + 1000, marked: "not-array" }, QUESTIONS).marked.length, 0);
  assert.equal(G.normalizeExamProgress({ ids: [1, 2], endAt: Date.now() + 1000, idx: 99 }, QUESTIONS).idx, 1, "idx clamped");
});

test("client: normalizeAnswers drops bad values and unknown ids", () => {
  const out = G.normalizeAnswers({ 1: 0, 2: "1", 3: 4, 4: -1, 53: 1, 999: 0 }, QUESTIONS);
  assert.deepEqual(out, { 1: 0, 53: 1 });
});

test("client: validIdList dedupes and validates", () => {
  assert.deepEqual(G.validIdList([1, 1, "2", 999, null, 3], ALL_IDS), [1, 2, 3]);
  assert.deepEqual(G.validIdList("nope", ALL_IDS), []);
  assert.deepEqual(G.validIdList([1, 2], []), [1, 2], "empty bank list = no filtering");
});

test("client: random garbage never throws and always satisfies the invariant", () => {
  const junk = [null, undefined, 0, "", [], {}, { wrong: "x" }, { total: -5 }, { total: 10, correct: "a", wrong: [], wrongIds: "x" }, { totalQuestions: 60, correctCount: 999, wrongCount: 999, unansweredCount: 999 }];
  for (const j of junk) {
    const a = G.normalizeAttempt(j, ALL_IDS);
    if (a) {
      assert.equal(a.correctCount + a.wrongCount + a.unansweredCount, a.totalQuestions);
      assert.ok(Number.isFinite(a.percentage));
      assert.ok(Array.isArray(a.wrongIds));
    }
  }
  assert.doesNotThrow(() => G.normalizeAttempts(junk, ALL_IDS));
  assert.doesNotThrow(() => G.normalizeExamProgress({ ids: [1], endAt: "x" }, QUESTIONS));
});
