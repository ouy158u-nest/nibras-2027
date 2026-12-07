# NEBRAS — Audit Report: Examination System, Grading Engine & Chemistry Bank

Date: 2026-12-05. Scope: `nibras-cloudflare/` (live) + `nibras-public/` (Netlify mirror).
Live site: https://nibras-2027.pages.dev (redeployed 2026-12-05 with all fixes below).
Per-question detail: `QUESTION_AUDIT.md`. Machine-readable corrections:
`question-corrections.json`. Numeric expectations: `chemistry-test-cases.json`.

## 1. Root causes of the technical bugs

**R1 — The reported crash (confirmed).** `public/app.js:117` `wrongIds()` did
`(a.wrong || []).forEach(...)`, but `submitExam` saved `wrong: res.wrong` — a
**number** (count from `api/score.js`) — on the same attempt object that also
carried `wrongIds: <array>`. `(5 || []).forEach` throws `TypeError`; `0` is
falsy, so it crashed only when `wrong > 0`. Blast radius was larger than the
report: `wrongIds()` is called by `renderAttempts()`, which runs in `init()`
and after every submit — so one wrong answer in any stored attempt crashed the
attempts list, the mistakes-exam button, the home stats chain, and `loadModels()`
(init aborted first). On submit the throw landed inside `submitExam`'s
try-block *after* the attempt was saved, showing a false "التصحيح فشل" for a
grading that had succeeded.

**R2 — Server graded all 60 questions for every exam (real grading bug).**
`api/score.js` mapped over the whole bank and hardcoded `total = 60`,
ignoring which questions were in the exam. A 10-question quick exam or a
mistakes exam got `total: 60`, a deflated percentage, 50 blank questions
counted, **and a review that leaked the correct answers + explanations for 50
questions the student never saw**.

**R3 — No double-submit protection.** `submitExam` had no in-flight guard; a
double-click, or a timer auto-submit racing a manual submit, created duplicate
attempts.

**R4 — No validation of persisted data anywhere.** `attempts()` returned raw
`localStorage` JSON; a non-array value, a string `percent`, a missing `total`,
or a corrupted `exam_progress` (`marked` not an array → `new Set()` throws;
stale question ids → `QUESTIONS.find()` returns `undefined` → `q.topic`
throws in `renderExam`) could crash rendering, analytics, or resume. No schema
version, no migration.

**R5 — Inconsistent naming everywhere.** Counts and id-arrays shared names
(`wrong` = count vs array), `blank` vs `unansweredCount`, `percent` vs
`percentage`, `durationSec` vs `durationSeconds`, `date` vs `submittedAt`.

**Answer-key exposure check: NO leak in the exam flow.** `questions.json`
fields are only `id,type,topic,page,q,choices` (60 questions, zero `correct` /
`answer` fields). The key lives only in server-only `api/_key.js`, imported
only by `api/` handlers, never served (only `public/` + `functions/` deploy).
One by-design exposure, documented not fixed: `/api/official` intentionally
returns the official answer for a pasted bank question — the spec'd AI-Hub
feature (official-answer card), not part of the exam flow, which never calls
it pre-submission.

## 2. Modified files (identical in both trees — `diff -rq` on public/, api/, tests/ clean)

| File | Change |
|---|---|
| `api/_grade.js` (new) | Single deterministic server grading engine: `gradeExam()`, `toIdList()`, `sanitizeAnswers()`. Enforces `correctCount + wrongCount + unansweredCount === totalQuestions`, `score = correctCount`, `maxScore = totalQuestions`; only integer in-range answers count (string/float/negative/out-of-range/null/object = blank); answers for ids outside the exam ignored; ids deduped/validated; questions with a missing key go to `skippedIds`, never scored; explicit `ids` with zero valid questions throws (no silent full-bank fallback); never mutates input. Returns the canonical schema (`totalQuestions, answeredCount, correctCount, wrongCount, unansweredCount, score, maxScore, percentage, durationSeconds, correctIds, wrongIds, unansweredIds, status, submittedAt, attemptId, examId, review`) plus legacy aliases for old clients. |
| `api/score.js` (rewritten) | Thin wrapper delegating to `gradeExam()`; accepts `{answers, ids, durationSec, attemptId, examId}`; `ids` omitted = full 60-question bank; 400 on ungradeable exams; 405/OPTIONS preserved. `functions/api/score.js` and `netlify/functions/score.mjs` needed no changes (same handler, both import `../../api/score.js`). |
| `public/grading.js` (new) | Shared client normalizer (UMD: classic `<script>` in browser, importable in Node): `normalizeAttempt` (migrate-on-read: legacy `wrong:<number>` → `wrongCount`, `correct/total/blank/percent/durationSec/date` → canonical names; missing id-arrays → `[]` + `wrongIdsComplete:false`; invariant re-established, counts clamped, percent recomputed, garbage → `null`), `normalizeAttempts` (drops garbage, dedupes by `attemptId`), `recordAttempt` (idempotent by `attemptId`), `buildAttemptFromResult` (canonical + legacy-only responses), `normalizeAnswers`, `normalizeExamProgress`, `validIdList`, `makeAttemptId`. |
| `public/app.js` (edited) | `attempts()` always reads through the normalizer; `wrongIds()` reads `wrongIds` arrays only + filters to live bank ids; `startExam` guards empty bank, validates ids, assigns `attemptId`/`examId`; `submitExam` sends `ids + attemptId + examId`, has an in-flight `submitting` guard, records via `recordAttempt` (dedupe), validates response shape; `retrySubmit`/`resumeExam` use `normalizeExamProgress`; `renderExam` drops stale question ids instead of crashing; `renderResult` uses canonical fields with legacy fallbacks and guards `review`/`choices`; `renderHome`/`renderAttempts`/`renderAnalytics` use canonical fields + safe date formatting; `loadQuestions` no longer throws init on fetch failure; init does a migrate-on-read write-back so legacy attempts are normalized once. |
| `public/index.html` | Loads `/grading.js` before `/app.js`. |
| `public/questions.json` + `api/_questions.js` (regenerated) | Content corrections only (see §4): Q5, Q10, Q20 (×2), Q23, Q33 (×3) wording. `_questions.js` is auto-generated from `questions.json` (byte-identical regeneration verified). |
| `api/_key.js` | Key corrections only (see §4): Q45 `a: 2 → 1`, Q58 `a: 1 → 0`, both explanations rewritten. |
| `tests/grading.test.mjs`, `tests/client-flow.test.mjs` (new) | Plain `node --test`, no framework. Server engine + handler + client normalizer + real-app E2E (vm + DOM shim) + HTTP smoke test via the real adapter. |
| `tests/chemistry-bank.test.mjs` (new) | Locks the independently verified 60-question key to `api/_key.js` + choice texts; numeric-choice checks for the 8 calculation questions; regression guards for Q45/Q58 and the wording fixes. |
| `package.json` (both trees) | Minimal: `type: module` + `test` script (`node --test tests/...`). |
| `QUESTION_AUDIT.md`, `question-corrections.json`, `chemistry-test-cases.json` | Chemistry audit records (copied to both trees). |

## 3. Corrected functions

- `gradeExam()` (new, `api/_grade.js`) — the only place grading happens.
- `toIdList()`, `sanitizeAnswers()` (new, `api/_grade.js`).
- `score handler` (`api/score.js`) — now a validating wrapper.
- `normalizeAttempt()`, `normalizeAttempts()`, `recordAttempt()`, `buildAttemptFromResult()`, `normalizeAnswers()`, `normalizeExamProgress()`, `validIdList()`, `makeAttemptId()` (new, `public/grading.js`).
- `wrongIds()`, `attempts()`, `startExam()`, `submitExam()`, `retrySubmit()`, `resumeExam()`, `renderExam()`, `renderResult()`, `renderHome()`, `renderAttempts()`, `renderAnalytics()`, `loadQuestions()`, `init()` (`public/app.js`) — hardened as listed above.

## 4. Chemistry questions corrected (7 questions, 12 edits — all verified, see QUESTION_AUDIT.md)

| Q | Change | Why |
|---|---|---|
| 45 | Key البرتقالي (a:2) → **الأصفر (a:1)**; explanation rewritten | Exact neutralisation (9 mmol OH⁻ = 9 mmol H⁺) gives neutral Na₂SO₄, pH 7; methyl orange changes colour over pH 3.1–4.4 and is fully yellow above pH 4.4 (orange only near pH ≈ 3.7). |
| 58 | Key خطأ (a:1) → **صح (a:0)**; explanation rewritten | HI is a strong reducing agent, oxidised essentially completely by conc. H₂SO₄ to I₂ (violet vapours; no HI gas observed). Textbook contrast with HBr, which is only partially oxidised. The stored key had it backwards. |
| 23 | Stem «البيروكبريتات» → **«الثيوكبريتات»** | The ion that decolourises iodine is thiosulfate S₂O₃²⁻; the official explanation itself says so. Key unchanged. |
| 5 | Stem «أملاً» → **«أملاح»** | Typo; key unchanged (Na⁺). |
| 10 | Stem «محصورة» → **«مصحوبة»** | Reactions are "accompanied by" precipitate formation; key unchanged. |
| 20 | Two garbled choices fixed («يلون ماء لهب بدون» → «يلوّن لهب بنزن باللون الأحمر الطوبي»; «يكوّن لانه» → «يكوّن أملاحاً شحيحة الذوبان في الماء») | Evident intended wording; key unchanged. |
| 33 | «التخمير» → **«التحضير»** in stem + two choices | Freshly *prepared* FeSO₄ is the standard brown-ring phrase; key unchanged. |

Q45/Q58 corrections rest on standard chemistry and the auditor recommends a
chemistry teacher's sign-off, since the source exam itself contradicts the
curriculum there. Q43's option 7.28% (exact value 7.27%) comes from intermediate
rounding and was left as-is.

## 5. Ambiguous / unverified questions (NOT changed — flagged for human review)

- **Ambiguous — Q6:** both (a) heating FeCO₃ (→ FeO + CO₂, no oxidation-state change without air) and (c) H₂CO₃ decomposition are non-redox; the intended (c) assumes heating in air. Needs rewording.
- **Ambiguous — Q49:** both (a) Cu(OH)₂ (dissolves in NH₄OH as deep-blue [Cu(NH₃)₄]²⁺, not in NaOH) and (c) Al(OH)₃ distinguish NaOH from NH₄OH. Needs rewording.
- **Needs human review — Q26:** orbital diagram referenced in the stem is missing from the bank; the answer depends on it (key's Fe²⁺→Fe³⁺ logic is consistent *if* the diagram shows Fe²⁺).
- **Needs human review — Q31:** stem incoherent (missing electron count, undefined «المجموعة الرابعة») and no option is chemically consistent; the stored key (2B + Cl⁻) is likely wrong since ZnCl₂ is highly soluble, not a precipitate. The element that fits is Cu (1B + Cl⁻ → CuCl), which is not an option.
- **Needs human review — Q34:** graph missing; the pair (AgBr, AgCl) is right but the A/B order can't be verified from text.
- **Needs human review — Q54:** «حمض البيرروز» is not an identifiable acid name (probably garbled «حمض النيتروز», which would make the key «صح» — but that is a guess, so unverified).

Counts: **VERIFIED 47 · CORRECTED 7 · AMBIGUOUS 2 · NEEDS-HUMAN-REVIEW 4** (total 60).

## 6. Independently verified correct answer key (all 60)

MCQ: أ=0, ب=1, ج=2, د=3. صح/خطأ: صح=0, خطأ=1. (★ = corrected by this audit; ⚠ = ambiguous; ! = unverified — see §5.)

| Q | Key | Q | Key | Q | Key |
|---|---|---|---|---|---|
| 1 | أ (CaCl₂) | 21 | أ (Cu) | 41 | أ (H₂) |
| 2 | د (Al(OH)₃) | 22 | د | 42 | د (0.85 L) |
| 3 | ب (0.25M) | 23 | د | 43 | أ (7.28%) |
| 4 | ب (9) | 24 | أ | 44 | أ (11.11%) |
| 5 | ب (Na⁺) | 25 | ب (BaCl₂) | 45 | **ب (الأصفر) ★** |
| 6 | ج ⚠ | 26 | ب ! | 46 | د (0.7 L) |
| 7 | ج | 27 | ج | 47 | د |
| 8 | ب | 28 | ب (10) | 48 | ب |
| 9 | د | 29 | ج (8) | 49 | ج ⚠ |
| 10 | ب | 30 | د | 50 | ج |
| 11 | أ | 31 | ج ! | 51 | أ (0.344 g) |
| 12 | ج | 32 | أ | 52 | أ (HCl) |
| 13 | ب | 33 | د | 53 | صح |
| 14 | ج (SCN⁻/Na⁺) | 34 | ج ! | 54 | صح ! |
| 15 | ب (Ni) | 35 | ج | 55 | خطأ |
| 16 | د (Cr³⁺) | 36 | ب (HNO₃) | 56 | صح |
| 17 | د | 37 | ج | 57 | صح |
| 18 | ب | 38 | ج (OH⁻) | 58 | **صح ★** |
| 19 | د (2B) | 39 | ب (H⁺) | 59 | صح |
| 20 | د | 40 | ج | 60 | صح |

Q1 (previously disputed): the official key is independently correct — CaCl₂.
Carbonates evolve CO₂ with dilute HCl and nitrite evolves NO/NO₂; the «NaCl»
answer from two AI models isn't even an option. Q4's «9» verified against the
Egyptian syllabus (6 cation groups + 3 anion groups).

## 7. Automated test results

Command: `npm test` (plain `node --test`, no framework) in each tree.

- **Cloudflare tree: 43 pass, 0 fail.** (37 grading/client-flow + 6 chemistry-bank.)
- **Netlify tree: 42 pass, 0 fail, 1 skipped** (the Cloudflare-adapter test, which correctly skips where no adapter exists).

Coverage: all-correct / all-wrong / all-unanswered / mixed (vs independently
computed expectations) / malformed answers / unknown ids / answers outside exam
ids / quick 10-20-30 / mistakes subset / duplicate-string-invalid ids / missing
answer key / no-gradeable-question throws / 25 randomized exams invariant / no
input mutation / handler 200 + canonical + legacy fields, 405/OPTIONS, malformed
JSON → all-blank, invalid ids → 400 / adapter path / the exact legacy-crash
regression (`(3 || []).forEach` throws; normalizer repairs it) / `wrong`=null /
object / string / corrupted attempt lists / string percent / invariant clamping /
idempotent `recordAttempt` / `buildAttemptFromResult` canonical + legacy-only /
progress restore + corrupt-progress rejection / random-garbage fuzz / full
verified 60-question key lock / numeric-choice checks for the 8 calculation
questions / Q45+Q58 regression guards / wording-fix presence.

**End-to-end (real `app.js` + real `api/score.js` in a vm with a DOM shim):**
start → answer 5 (3 right, 2 wrong) → refresh mid-exam (answers, position, and
`endAt` all survive — timer does not reset) → concurrent double-submit records
exactly one attempt → result page 3/10, 30%, per-question review →
history/analytics consistent → mistakes exam contains exactly the union of
wrong ids, no duplicates, all valid. A legacy attempt with `wrong: 3` pre-seeded
no longer crashes init. Submit still renders a result when
`localStorage.setItem` throws. Corrupted progress is discarded, not crashed on.

## 8. Live verification (https://nibras-2027.pages.dev, after redeploy 2026-12-05)

Deployment: `DEPLOYED: https://d8fc070e.nibras-2027.pages.dev` (5 files, 140 KiB;
bundle 255,836 bytes, incl. the new `_grade.js`).

| Check | Result |
|---|---|
| Homepage | 200, loads `/grading.js` |
| `/grading.js` served | 200, contains `normalizeAttempt` |
| `POST /api/score {}` (blank, no ids) | total 60, correct 0, wrong 0, unanswered 60, score 0, max 60, pct 0, invariant holds |
| `POST /api/score` mixed 10-Q exam (3 right, 2 wrong, 5 blank) | total 10, correct 3, wrong 2, unanswered 5, score 3, pct 30, review length 10, review ids exactly [1..10] — **R2 leak fixed: no other 50 questions in the review** |
| `POST /api/score` all-correct 10-Q | total 10, correct 10, score 10, pct 100 |
| Corrected keys live: Q45=1 (yellow), Q58=0 (true) | correct 2, wrong 0; review shows correct idx 1 / 0 with the new explanations |
| Old wrong keys must now score wrong: Q45=2, Q58=1 | correct 0, wrong 2 |
| Invalid answers never score: Q1="x", Q2=-1, Q3=99 | correct 0, wrong 0, unanswered 3, score 0 |
| `POST /api/official` Q1 exact text | matched: true, id 1 |
| `POST /api/models` | total 745, working 6 |
| Deployed `/app.js` | contains `wrongIds` handling + `NebrasGrading` |

## 9. Confirmation

**The exam submission + grading workflow was tested successfully end to end:**
unit tests (43/43 Cloudflare, 42/43 Netlify + 1 adapter skip), the real-app
E2E flow above (start → answer → refresh → double-submit → result → history →
mistakes exam), and the live checks in §8 against independently computed
expectations. The invariant `correctCount + wrongCount + unansweredCount =
totalQuestions` holds in every tested case, including randomized and fuzzed
inputs; unanswered/invalid answers never score; the review covers only the
questions in the exam; legacy attempts with `wrong` as a number no longer crash
anything.

## 10. Remaining issues and limitations

- **Not verified in a real browser.** E2E used a minimal DOM shim + the real
  adapter over HTTP. A live-browser pass (RTL rendering, timer display, tap
  flow on Android) is still worth doing before release.
- **`/api/official` by design returns official answers** for any pasted bank
  question (AI-Hub feature). If that is ever deemed a leak, it needs a product
  decision, not a code fix.
- **Library-generated exams** (`genExam` in `app.js`) still grade client-side
  from generated data and are not recorded in attempts — left as-is (stats
  come only from real bank exams).
- **No server-side attempt store:** idempotency is by `attemptId` in the
  student's own `localStorage`. A retry after a lost response with a *new*
  `attemptId` (e.g. localStorage wiped mid-flow) could still double-count;
  fully solving that needs a server-side store, out of scope for this
  architecture.
- Old attempts whose `wrongIds` array was never saved keep their counts but get
  `wrongIdsComplete: false` — the mistakes exam skips those unknown ids rather
  than guessing.
- **Ambiguous/unverified questions (§5: Q6, Q49, Q26, Q31, Q34, Q54)** still
  need a chemistry teacher / the source-exam owner to reword or supply the
  missing diagram/graph. Q31's stored key is likely wrong.
- **Q45/Q58 corrections** contradict the source exam's own key; a chemistry
  teacher's sign-off is recommended (see §4).
- **`/api/ask` (AI assistant) is out of scope for this audit:** GROQ/GEMINI
  keys are not yet set on the Cloudflare project, so it returns honest no-key
  errors. Exam/score/official/models need no keys and are verified above.
- **In-app artifact (slug `mns-tlt-thnwy-2027`) was NOT touched.** It is a
  separate build and needs the same fixes rebuilt from these corrected files
  (`api/_grade.js`, `api/score.js`, `api/_key.js`, `public/app.js`,
  `public/grading.js`, `public/questions.json`, tests).
- **Deploy-environment note:** the `make-cloudflare`/`blake3` Python packages
  needed for `deploy.py` were missing at deploy time (VM-side install lost)
  and were reinstalled with `pip install --break-system-packages`. If a future
  deploy fails with `ModuleNotFoundError: No module named 'make_cloudflare'`,
  reinstall them first.
