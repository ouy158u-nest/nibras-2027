// NEBRAS — محرك التصحيح المركزي (سيرفر فقط).
// One deterministic grading engine used by /api/score. No AI, no guessing:
// every mark comes from the official answer key in _key.js.
//
// Canonical result schema (counts are NEVER named like arrays):
//   totalQuestions, answeredCount, correctCount, wrongCount, unansweredCount,
//   score, maxScore, percentage, durationSeconds,
//   correctIds / wrongIds / unansweredIds (arrays of question ids),
//   status, submittedAt, attemptId, examId, review
// Legacy aliases (total/correct/wrong/blank/percent/durationSec) are kept so
// older clients keep working; new code must use the canonical names.
//
// Invariants enforced here, not in callers:
//   correctCount + wrongCount + unansweredCount === totalQuestions
//   score = correctCount * 1 (weight 1 per question), maxScore = totalQuestions
//   an answer only counts when it is an integer inside that question's choices;
//   anything else (string, float, out of range, null, missing) = unanswered.
//   answers for question ids outside the exam are ignored.
//   question ids that are not in the bank, or have no answer key, are dropped
//   from grading and listed in skippedIds — never silently scored.
import { ANSWER_KEY } from "./_key.js";
import { QUESTIONS } from "./_questions.js";

// Dedupe + validate an id list against the bank. Returns null when the input
// is not an array (caller then falls back to the full bank).
export function toIdList(ids, bank = QUESTIONS) {
  if (!Array.isArray(ids)) return null;
  const valid = new Set(bank.map(q => q.id));
  const out = [];
  const seen = new Set();
  for (const raw of ids) {
    let id = null;
    if (typeof raw === "number" && Number.isInteger(raw)) id = raw;
    else if (typeof raw === "string" && raw.trim() !== "" && Number.isInteger(Number(raw))) id = Number(raw);
    if (id === null || !valid.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

// Keep only answers that are usable: known question id + integer choice index
// inside that question's choices. Everything else is dropped (counts as blank).
export function sanitizeAnswers(answers, bank = QUESTIONS) {
  const out = {};
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return out;
  const byId = new Map(bank.map(q => [q.id, q]));
  for (const [k, v] of Object.entries(answers)) {
    const id = Number(k);
    if (!Number.isInteger(id)) continue;
    const q = byId.get(id);
    if (!q || !Array.isArray(q.choices)) continue;
    if (typeof v !== "number" || !Number.isInteger(v)) continue;
    if (v < 0 || v >= q.choices.length) continue;
    out[id] = v;
  }
  return out;
}

// Grade one exam. input: { answers, ids, durationSec, attemptId, examId }.
// deps: { questions, answerKey } — injectable so tests can use a small bank
// (including a question with a missing key) without touching the real bank.
// Throws when the exam has no gradeable question at all.
export function gradeExam(input = {}, deps = {}) {
  const questions = deps.questions || QUESTIONS;
  const answerKey = deps.answerKey || ANSWER_KEY;
  const byId = new Map(questions.map(q => [q.id, q]));

  // ids omitted / not an array -> full bank. ids given but nothing in them
  // is a real bank question -> throw (grading the full bank instead would
  // silently score the wrong exam).
  let ids = toIdList(input && input.ids, questions);
  if (ids === null) ids = questions.map(q => q.id);
  else if (!ids.length) throw new Error("لا توجد أسئلة صالحة للتصحيح في هذا الامتحان.");

  const skippedIds = [];
  const examQs = [];
  for (const id of ids) {
    const q = byId.get(id);
    if (!q) continue;
    const key = answerKey[q.id];
    if (!key || typeof key.a !== "number" || !Number.isInteger(key.a) || key.a < 0 || key.a >= (q.choices || []).length) {
      skippedIds.push(id);
      continue;
    }
    examQs.push(q);
  }
  if (!examQs.length) throw new Error("لا توجد أسئلة صالحة للتصحيح في هذا الامتحان.");

  const answers = sanitizeAnswers(input && input.answers, questions);
  const durationSeconds = Math.max(0, Math.floor(Number(input && input.durationSec) || 0));

  let correctCount = 0, wrongCount = 0;
  const correctIds = [], wrongIds = [], unansweredIds = [];
  const review = examQs.map(q => {
    const key = answerKey[q.id];
    const mine = Object.prototype.hasOwnProperty.call(answers, q.id) ? answers[q.id] : null;
    let state = "blank";
    if (mine !== null) {
      if (mine === key.a) { state = "correct"; correctCount++; correctIds.push(q.id); }
      else { state = "wrong"; wrongCount++; wrongIds.push(q.id); }
    } else {
      unansweredIds.push(q.id);
    }
    return {
      id: q.id, type: q.type, topic: q.topic, page: q.page, q: q.q, choices: q.choices,
      yourAnswer: mine, correct: key.a, explanation: key.e, state
    };
  });

  const totalQuestions = examQs.length;
  const unansweredCount = totalQuestions - correctCount - wrongCount;
  const answeredCount = correctCount + wrongCount;
  const score = correctCount; // weight 1 per question
  const maxScore = totalQuestions;
  const percentage = Math.round((correctCount / totalQuestions) * 1000) / 10;

  return {
    ok: true,
    attemptId: input && typeof input.attemptId === "string" && input.attemptId ? input.attemptId : null,
    examId: input && typeof input.examId === "string" && input.examId ? input.examId : null,
    status: "submitted",
    submittedAt: new Date().toISOString(),
    totalQuestions,
    answeredCount,
    correctCount,
    wrongCount,
    unansweredCount,
    score,
    maxScore,
    percentage,
    durationSeconds,
    correctIds,
    wrongIds,
    unansweredIds,
    skippedIds,
    answers,
    // Legacy aliases — kept for older clients; new code uses the canonical names above.
    total: totalQuestions,
    correct: correctCount,
    wrong: wrongCount,
    blank: unansweredCount,
    percent: percentage,
    durationSec: durationSeconds,
    review
  };
}
