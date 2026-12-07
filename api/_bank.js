// SERVER-ONLY: matches a user's question against the official question bank.
// If it matches, the answer MUST come from the official answer key — never from model guesses.
// Deterministic text matching only (no AI). Conservative threshold: a wrong "official"
// answer would be worse than no match, so paraphrases that don't match fall back to
// multi-model verification with disagreement shown.
import { QUESTIONS } from "./_questions.js";
import { ANSWER_KEY } from "./_key.js";
import { getQuestions, getKey } from "./_store.js";

export function norm(s) {
  return String(s || "")
    .replace(/[ًٌٍَُِّْٰٕٖٜٟٓٔٗ٘ٙٚٛٝٞـ]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ").trim();
}

const STOP = new Set(("ما من في على الى ان إن كان كانت يكون تكون هو هي هم هن هذا هذه ذلك تلك الذي التي الذين وما لا لم لن ثم او و ف ب ك ل عن مع بعد قبل عند بين غير كل اي ايه ازاي ليه كام ده دي دول بس كده يعني عشان لو ايه هو اي").split(" "));
function contentWords(s) {
  return norm(s).split(" ").filter(w => w.length > 1 && !STOP.has(w));
}
export function jaccardText(a, b) {
  const A = new Set(contentWords(a)), B = new Set(contentWords(b));
  if (!A.size || !B.size) return 0;
  let inter = 0; A.forEach(w => { if (B.has(w)) inter++; });
  return inter / (A.size + B.size - inter);
}

const MATCH_THRESHOLD = 0.5;
const CONTAIN_CHARS = 25;

// Core matcher over an injected bank + key (pure, no I/O). findOfficial below
// is this over the static bank; findOfficialAsync is this over the KV-backed
// bank (admin edits in KV are visible to /api/official immediately).
export function findOfficialIn(questions, answerKey, questionText) {
  const nq = norm(questionText);
  if (nq.length < 10) return null;
  let best = null, bestScore = 0;
  for (const q of questions) {
    const nqq = norm(q.q);
    let score = jaccardText(questionText, q.q);
    // Long distinctive substring in either direction = the question was pasted/copied.
    if (nq.length >= CONTAIN_CHARS && nqq.includes(nq.slice(0, 40))) score = Math.max(score, 0.9);
    if (nqq.length >= CONTAIN_CHARS && nq.includes(nqq.slice(0, 40))) score = Math.max(score, 0.9);
    if (score > bestScore) { bestScore = score; best = q; }
  }
  if (!best || bestScore < MATCH_THRESHOLD) return null;
  const key = answerKey[best.id];
  if (!key || typeof key.a !== "number") return null;
  return {
    matched: true,
    id: best.id,
    score: Math.round(bestScore * 100) / 100,
    type: best.type,
    topic: best.topic,
    page: best.page,
    question: best.q,
    choices: best.choices,
    correctIndex: key.a,
    correctText: best.choices[key.a],
    explanation: key.e,
    source: "نموذج الإجابة الرسمي — امتحان الباب الثاني: التحليل الكيميائي"
  };
}

export function findOfficial(questionText) {
  return findOfficialIn(QUESTIONS, ANSWER_KEY, questionText);
}

// Async variant: reads questions + key through api/_store.js, so a bank/key
// edit saved to KV by the admin panel is what gets matched. Falls back to
// the static bank when KV is absent/empty (same as the sync version).
export async function findOfficialAsync(questionText, env) {
  const [questions, key] = await Promise.all([getQuestions(env), getKey(env)]);
  return findOfficialIn(questions, key, questionText);
}

// Does a model's free-text answer agree with the official correct choice?
// Conservative: the correct choice's normalized text (or most of its words) must appear.
export function agreesWithOfficial(answerText, official) {
  const na = norm(answerText);
  const nc = norm(official.correctText);
  if (!na || !nc) return false;
  if (nc.length >= 3 && na.includes(nc)) return true;
  const cw = contentWords(official.correctText);
  if (!cw.length) return false;
  const aw = new Set(contentWords(answerText));
  const hit = cw.filter(w => aw.has(w)).length;
  return hit / cw.length >= 0.6;
}
