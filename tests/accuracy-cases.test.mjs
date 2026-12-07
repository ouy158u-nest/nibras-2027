// NEBRAS accuracy regression cases — run with plain node:  node --test tests/accuracy-cases.test.mjs
// (or: npm test). No framework, only node:test + node:assert. Mocked data only —
// NO live provider calls, no network, no keys.
//
// ============ PENDING LIVE CHECK (NOT yet run — do not claim it passed) ============
// Case 1 below (2026-12-05, user phone): question "اشرح الاسم الممدود".
// Live run still pending because the new multi endpoint is not deployed yet and
// Gemini is unset on Cloudflare. When it runs, the expected outcome is:
//   * the two models contradict each other on what "الاسم الممدود" means, and
//   * the synthesis must flag the contradiction + the terminology errors and
//     present the disputed claims as UNCERTAIN — never present either model's
//     answer as settled.
// This file only proves, offline, that (a) the final-answer verdict on the two
// bad answers is DISAGREEMENT, and (b) the synthesis prompt carries the
// contradiction / terminology-error / uncertainty instructions.
// ==================================================================================

import test from "node:test";
import assert from "node:assert/strict";
import { buildSynthesisPrompt, extractFinalAnswer } from "../api/_providers.js";

// ---------- Case 1: "اشرح الاسم الممدود" (organic nomenclature) ----------
// Real user case, 2026-12-05 23:05 EET. The user asked the assistant
// "اشرح الاسم الممدود". The two models answered badly and contradictorily.
// Fixtures below are the bad answers as given (verbatim substance), kept
// exactly so a future regression is visible, not smoothed over.

export const CASE_1 = {
  question: "اشرح الاسم الممدود",
  askedAt: "2026-12-05T23:05:00+02:00",
  responses: [
    {
      model: "groq:openai/gpt-oss-120b",
      // Error 1: claims "الاسم الممدود" IS the IUPAC systematic name.
      // Error 2: repeats "ألكين" twice in the hydrocarbon list
      // (correct list: ألكان، ألكين، ألكاين — ألكاين is missing entirely).
      answer:
        "الاسم الممدود هو الاسم النظامي (IUPAC) للمركب العضوي، وهو الاسم الكامل اللي بيوصف تركيب المركب وسلسلته وتفرعاته. " +
        "الهيدروكربونات بتتقسم لتلات أنواع: ألكان، ألكين، ألكين. " +
        "فالاسم الممدود هو الاسم النظامي للمركب.\n" +
        "الإجابة النهائية: الاسم الممدود هو الاسم النظامي (IUPAC)"
    },
    {
      model: "gemini:gemini-3.5-flash-lite",
      // Error 1: contradicts the first model — here "الاسم الممدود" is the
      // COMMON name, not the systematic one.
      // Error 2: calls "إيثانول" a common/trade name. WRONG: ethanol IS the
      // IUPAC systematic name; the common name is الكحول الإيثيلي.
      answer:
        "الاسم الممدود هو الاسم الشائع للمركب العضوي، وهو الاسم اللي الناس بتستخدمه في حياتها اليومية. " +
        "مثال على كده: إيثانول هو الاسم الشائع (التجاري) للكحول، والاسم النظامي بتاعه هو الكحول الإيثيلي.\n" +
        "الإجابة النهائية: الاسم الممدود هو الاسم الشائع"
    }
  ],
  // Correct teaching (verified): the curriculum has TWO naming systems,
  // الشائع and النظامي (IUPAC). "الممدود" properly belongs to FORMULAS —
  // الصيغة البنائية الممدودة (expanded: every bond shown) vs المكثفة vs
  // الهيكلية — and if a book uses "الاسم الممدود" it means the full
  // systematic name spelling out chain + branches + positions + functional
  // group (e.g. 2-ميثيل بروبان-1-أول).
  expectedReference:
    "المنهج فيه نظامين للتسمية: الاسم الشائع والاسم النظامي (IUPAC). " +
    "«الممدود» في الأصل وصف للصيغ مش للأسماء: الصيغة البنائية الممدودة هي اللي بتوضّح كل الروابط، " +
    "مقابل الصيغة المكثفة والصيغة الهيكلية. " +
    "ولو كتاب استخدم «الاسم الممدود» فقصده الاسم النظامي الكامل اللي بيوضّح السلسلة والتفرعات والمواقع والمجموعة الوظيفية، " +
    "زي 2-ميثيل بروبان-1-أول. " +
    "إيثانول هو الاسم النظامي (IUPAC) نفسه، والاسم الشائع بتاعه هو الكحول الإيثيلي. " +
    "عائلات الهيدروكربونات: ألكان، ألكين، ألكاين."
};

// ---------- Verdict helper (final-answer consensus logic) ----------
// Mirrors the rule the platform relies on: a question is SETTLED only when the
// models' extracted final answers are unanimous, or one answer holds a strict
// majority (> half). Anything else is DISAGREEMENT / not-settled — the UI must
// never present either side as the agreed answer.
// NOTE: this is the final-answer verdict (server-side, extractFinalAnswer).
// The frontend text-similarity display (public/assistant.js consensusInfo) is
// a separate heuristic and is NOT asserted here.
function finalAnswerVerdict(responses) {
  const finals = responses.map(r => extractFinalAnswer(r.answer));
  const groups = new Map();
  for (const f of finals) if (f) groups.set(f, (groups.get(f) || 0) + 1);
  const unanimous = finals.length > 0 && finals.every(Boolean) && groups.size === 1;
  const majoritySettled = [...groups.values()].some(c => c > finals.length / 2);
  const settled = unanimous || majoritySettled;
  return { finals, unanimous, majoritySettled, settled, verdict: settled ? "SETTLED" : "DISAGREEMENT" };
}

// ---------- (a) The two bad answers must yield DISAGREEMENT, never settled ----------
test("case 1: final-answer verdict on the two bad answers is DISAGREEMENT (not settled)", () => {
  const v = finalAnswerVerdict(CASE_1.responses);
  assert.notEqual(v.finals[0], v.finals[1], "the two extracted final answers must differ");
  assert.equal(v.unanimous, false, "must never be unanimous");
  assert.equal(v.majoritySettled, false, "must never be majority-settled");
  assert.equal(v.settled, false);
  assert.equal(v.verdict, "DISAGREEMENT");
});

test("case 1: fixtures really contain the reported errors (guard against silent fixture edits)", () => {
  const [gpt, gemini] = CASE_1.responses;
  // GPT-OSS: "الاسم الممدود هو الاسم النظامي (IUPAC)" + "ألكين" twice, no "ألكاين".
  assert.ok(gpt.answer.includes("الاسم الممدود هو الاسم النظامي (IUPAC)"));
  assert.equal((gpt.answer.match(/ألكين/g) || []).length, 2, "ألكين must appear twice (the reported repeat)");
  assert.ok(!gpt.answer.includes("ألكاين"), "ألكاين must be missing (the reported omission)");
  // Other model: calls إيثانول a common/trade name + contradicts model 1.
  assert.ok(gemini.answer.includes("إيثانول هو الاسم الشائع"));
  assert.ok(gemini.answer.includes("الاسم الممدود هو الاسم الشائع"));
  // The expected reference corrects both errors.
  assert.ok(CASE_1.expectedReference.includes("إيثانول هو الاسم النظامي (IUPAC)"));
  assert.ok(CASE_1.expectedReference.includes("الكحول الإيثيلي"));
  assert.ok(CASE_1.expectedReference.includes("الصيغة البنائية الممدودة"));
  assert.ok(CASE_1.expectedReference.includes("2-ميثيل بروبان-1-أول"));
  assert.ok(CASE_1.expectedReference.includes("ألكان، ألكين، ألكاين"));
});

test("case 1: the two answers disagree on the term itself, not just on wording", () => {
  const [gpt, gemini] = CASE_1.responses;
  assert.ok(gpt.answer.includes("الاسم النظامي"));
  assert.ok(gemini.answer.includes("الاسم الشائع"));
  assert.notEqual(extractFinalAnswer(gpt.answer), extractFinalAnswer(gemini.answer));
});

// ---------- (b) Synthesis prompt carries both answers + contradiction/terminology instructions ----------
test("case 1: synthesis prompt includes BOTH bad answers verbatim", () => {
  const prompt = buildSynthesisPrompt(CASE_1.question, CASE_1.responses);
  for (const r of CASE_1.responses) {
    assert.ok(prompt.includes(r.answer), "prompt must carry the full verbatim answer of " + r.model);
    assert.ok(prompt.includes(r.model), "prompt must name " + r.model);
  }
  assert.ok(prompt.includes(CASE_1.question));
});

test("case 1: synthesis prompt instructs flagging contradictions and terminology errors", () => {
  const prompt = buildSynthesisPrompt(CASE_1.question, CASE_1.responses);
  // Contradiction flagging (pre-existing rule, must stay).
  assert.match(prompt, /تناقض/);
  assert.match(prompt, /اتفقوا على إيه\؟ واختلفوا في إيه\؟/);
  // Terminology-error flagging (hardened 2026-12-05): wrong term mapping,
  // repeated term, common-vs-systematic confusion.
  assert.match(prompt, /الاسم الشائع والاسم النظامي/);
  assert.match(prompt, /كرّر مصطلح/);
  assert.match(prompt, /عرّف مصطلح تعريف غلط|تعريف غلط/);
  // Disputed claims must be marked uncertain, not presented as settled;
  // for term-definition questions: state what is certain vs disputed,
  // do not pick one side.
  assert.match(prompt, /المؤكد.*المتنازع عليه/);
  assert.match(prompt, /متختارش طرف/);
  assert.match(prompt, /محل خلاف|متقدمهاش على إنها محسومة/);
  assert.match(prompt, /مش متأكد/);
  // Existing accuracy rules are kept: final-answer line + curriculum scope.
  assert.match(prompt, /الإجابة النهائية/);
  assert.match(prompt, /تالتة ثانوي 2027/);
});

// ---------- (c) No standalone terminology-error detector exists — the prompt is the guard ----------
test("case 1: no terminology-error detector exists in the provider layer; the synthesis prompt is the guard", async () => {
  const mod = await import("../api/_providers.js");
  assert.equal("detectTerminologyErrors" in mod, false,
    "no detectTerminologyErrors export exists — do not invent a fake detector; the prompt instruction is the guard");
  assert.equal("flagTerminologyError" in mod, false);
  // So the prompt itself must carry the contradiction/uncertainty instruction.
  const prompt = buildSynthesisPrompt(CASE_1.question, CASE_1.responses);
  assert.match(prompt, /تناقض/);
  assert.match(prompt, /المؤكد.*المتنازع عليه/);
  assert.match(prompt, /متختارش طرف/);
});
