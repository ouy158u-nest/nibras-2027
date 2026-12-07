// NEBRAS chemistry-bank tests — run with plain node:  node --test tests/
// (or: npm test). No framework, only node:test + node:assert.
//
// Locks the INDEPENDENTLY VERIFIED answer key (see QUESTION_AUDIT.md) to the
// server key (api/_key.js) and to the choice texts in the bank, so a future
// edit that changes a key or a choice text fails loudly instead of silently
// re-grading students against a wrong key.
//
// Key notation: MCQ أ=0 ب=1 ج=2 د=3 ; صح/خطأ صح=0 خطأ=1.
// Flags (asserted at their CURRENT stored values — the audit, not this test,
// is where they are disputed):
//   Q6, Q49  — AMBIGUOUS (more than one scientifically valid answer).
//   Q34 — NEEDS-HUMAN-REVIEW (missing graph; A/B order unverified).
//   Q26, Q31, Q34, Q54 — NEEDS-HUMAN-REVIEW (see HUMAN_REVIEW_RESOLVED.md
//   for the proposed fixes, pending approval in the admin panel).
// Corrected by this audit (do not regress): Q45 ب (الأصفر, was البرتقالي),
// Q58 صح (was خطأ).
import test from "node:test";
import assert from "node:assert/strict";
import { QUESTIONS } from "../api/_questions.js";
import { ANSWER_KEY } from "../api/_key.js";

const byId = new Map(QUESTIONS.map(q => [q.id, q]));

// Independently verified key (QUESTION_AUDIT.md), as choice indices.
const VERIFIED_KEY = {
  1: 0, 2: 3, 3: 1, 4: 1, 5: 1, 6: 2, 7: 2, 8: 1, 9: 3, 10: 1,
  11: 0, 12: 2, 13: 1, 14: 2, 15: 1, 16: 3, 17: 3, 18: 1, 19: 3, 20: 3,
  21: 0, 22: 3, 23: 3, 24: 0, 25: 1, 26: 1, 27: 2, 28: 1, 29: 2, 30: 3,
  31: 2, 32: 0, 33: 3, 34: 2, 35: 2, 36: 1, 37: 2, 38: 2, 39: 1, 40: 2,
  41: 0, 42: 3, 43: 0, 44: 0, 45: 1, 46: 3, 47: 3, 48: 1, 49: 2, 50: 2,
  51: 0, 52: 0, 53: 0, 54: 0, 55: 1, 56: 0, 57: 0, 58: 0, 59: 0, 60: 0,
};

// Calculation questions: the keyed choice must equal the independently
// recomputed value (chemistry-test-cases.json). Compared after removing
// whitespace so "0.25M" matches "0.25 M".
const NUMERIC_EXPECTED = {
  3: "0.25M",
  28: "10",
  29: "8",
  42: "0.85",
  43: "7.28%",
  44: "11.11%",
  46: "0.7L",
  51: "0.344g",
};
const norm = s => String(s).replace(/\s+/g, "");

test("bank: 60 questions, ids 1..60, choices present, no answer key in client data", () => {
  assert.equal(QUESTIONS.length, 60);
  assert.deepEqual(QUESTIONS.map(q => q.id).sort((a, b) => a - b),
    Array.from({ length: 60 }, (_, i) => i + 1));
  for (const q of QUESTIONS) {
    assert.ok(Array.isArray(q.choices) && q.choices.length >= 2, `Q${q.id} choices`);
    assert.equal("answer" in q, false, `Q${q.id} must not carry an answer`);
    assert.equal("correct" in q, false, `Q${q.id} must not carry a correct field`);
    assert.equal(typeof q.q, "string");
    assert.ok(q.q.length > 0, `Q${q.id} stem`);
  }
});

test("key: every question has an in-range key index and a non-empty explanation", () => {
  for (const q of QUESTIONS) {
    const key = ANSWER_KEY[q.id];
    assert.ok(key, `Q${q.id} missing from ANSWER_KEY`);
    assert.ok(Number.isInteger(key.a) && key.a >= 0 && key.a < q.choices.length,
      `Q${q.id} key ${key.a} out of range for ${q.choices.length} choices`);
    assert.equal(typeof key.e, "string");
    assert.ok(key.e.length > 0, `Q${q.id} explanation`);
  }
});

test("key: stored key matches the independently verified key for all 60", () => {
  const mismatches = [];
  for (const [id, expected] of Object.entries(VERIFIED_KEY)) {
    const stored = ANSWER_KEY[Number(id)];
    if (!stored || stored.a !== expected) {
      mismatches.push(`Q${id}: stored ${stored ? stored.a : "missing"}, verified ${expected}`);
    }
  }
  assert.deepEqual(mismatches, []);
});

test("corrected keys do not regress: Q45 yellow, Q58 true", () => {
  assert.equal(byId.get(45).choices[ANSWER_KEY[45].a], "الأصفر");
  assert.notEqual(byId.get(45).choices[ANSWER_KEY[45].a], "البرتقالي");
  assert.equal(byId.get(58).choices[ANSWER_KEY[58].a], "صح");
  assert.ok(ANSWER_KEY[45].e.includes("pH = 7") || ANSWER_KEY[45].e.includes("pH=7"),
    "Q45 explanation must state the neutral pH");
  assert.ok(ANSWER_KEY[58].e.includes("كلي"), "Q58 explanation must state complete oxidation");
});

test("calculation questions: keyed choice equals the recomputed value", () => {
  for (const [id, expected] of Object.entries(NUMERIC_EXPECTED)) {
    const q = byId.get(Number(id));
    const keyed = q.choices[ANSWER_KEY[q.id].a];
    assert.equal(norm(keyed), norm(expected), `Q${id}: keyed ${JSON.stringify(keyed)} != ${JSON.stringify(expected)}`);
  }
});

test("wording fixes present in stems and choices", () => {
  assert.ok(byId.get(5).q.includes("أملاح"), "Q5 stem: أملاح");
  assert.ok(byId.get(10).q.includes("مصحوبة"), "Q10 stem: مصحوبة");
  assert.ok(byId.get(23).q.includes("الثيوكبريتات"), "Q23 stem: الثيوكبريتات");
  assert.ok(byId.get(33).q.includes("التحضير"), "Q33 stem: التحضير");
  assert.ok(byId.get(20).choices.join(" ").includes("بنزن"), "Q20 choice: بنزن");
  const allText = QUESTIONS.map(q => q.q + " " + q.choices.join(" ")).join(" ");
  assert.equal(allText.includes("التخمير"), false, "no 'التخمير' transcription error remains");
  assert.equal(allText.includes("البيروكبريتات"), false, "no 'البيروكبريتات' remains");
});
