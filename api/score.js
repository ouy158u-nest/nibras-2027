// POST /api/score — تصحيح امتحان من نموذج الإجابة الرسمي بس (مفيش ذكاء اصطناعي).
// Body: { answers: { "1": 0, ... }, ids: [1,2,...], durationSec, attemptId, examId }
//   answers: choice index (0..3 for MCQ, 0=صح / 1=خطأ for صح/خطأ). Missing/invalid = blank.
//   ids: the questions actually in this exam. Omitted = full 60-question bank.
// The correct answers live ONLY on the server — the client never sees them
// before submitting, and the review only covers the questions in THIS exam.
// All grading logic lives in ./_grade.js (single deterministic engine).
//
// KV wiring: questions + key are read through ./_store.js, so a bank/key edit
// saved to KV by the admin panel is what gets graded on Cloudflare. When no
// KV binding is present (Netlify, local dev, tests) the static bank is used
// and grading stays fully synchronous — the exact pre-existing behavior.
// The handler therefore stays a plain (non-async) function: the KV branch
// returns a promise the adapters await; the static branch answers inline.
import { gradeExam } from "./_grade.js";
import { getQuestions, getKey, kvBinding } from "./_store.js";

export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST بس." });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  if (!body || typeof body !== "object" || Array.isArray(body)) body = {};
  const env = typeof process !== "undefined" ? process.env : undefined;
  if (!kvBinding(env)) {
    try {
      const result = gradeExam(body);
      return res.status(200).json(result);
    } catch (e) {
      return res.status(400).json({ ok: false, error: e.message || "تعذر التصحيح." });
    }
  }
  return Promise.all([getQuestions(env), getKey(env)]).then(
    ([questions, key]) => {
      try {
        const result = gradeExam(body, { questions, answerKey: key });
        return res.status(200).json(result);
      } catch (e) {
        return res.status(400).json({ ok: false, error: e.message || "تعذر التصحيح." });
      }
    },
    () => {
      // KV read failed outright (getQuestions/getKey already fall back to
      // static on a single-key failure, so this is near-unreachable) — grade
      // from the static bank rather than failing the exam.
      try {
        const result = gradeExam(body);
        return res.status(200).json(result);
      } catch (e) {
        return res.status(400).json({ ok: false, error: e.message || "تعذر التصحيح." });
      }
    }
  );
}
