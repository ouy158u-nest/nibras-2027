// NEBRAS assistant-scope tests — run with plain node:  node --test tests/assistant-scope.test.mjs
// (or: npm test). No framework, only node:test + node:assert. MOCKED fetch only —
// no live provider calls, no real network.
//
// Scope change (user, 2026-12-05 23:08 EET): "انا عاوز الذكاء الاصطناعي شغال
// لكل المواد وكل حاجة تخص الدراسة مش كيميا بس" — the assistant must work for
// ALL Thanaweya Amma 2027 subjects, not chemistry only. Before this change the
// system prompt defined the assistant as a chemistry assistant, and Qwen /
// GPT-OSS 20B REFUSED the Arabic grammar question "اشرح الاسم الممدود" with
// "خارج منهج الكيمياء". These tests lock the removal of that refusal:
//   - no chemistry-only restriction phrase in any system prompt (main, every
//     mode, synthesis, vision-read),
//   - a mocked multi-model run on a grammar question and on a physics question
//     returns real answers with no refusal text,
//   - the chemistry-bank path is preserved: /api/official still matches a
//     bank question and returns the official answer (api/official.js and the
//     bank are NOT modified by the scope change),
//   - error/availability messages leak no key material.
//
// LIVE verification (a real non-chemistry question answered on the DEPLOYED
// site with no refusal) is PENDING deploy — it is NOT covered by these mocked
// tests and must be run live after the next deploy, never reported as passed
// from this file.
import test from "node:test";
import assert from "node:assert/strict";
import askHandler from "../api/ask.js";
import modelsHandler from "../api/models.js";
import officialHandler from "../api/official.js";
import {
  SYSTEM_PROMPTS,
  MODES,
  VISION_READ_PROMPT,
  buildSynthesisPrompt,
  askModelsParallel
} from "../api/_providers.js";

// Phrases that define the assistant as chemistry-only or refuse non-chemistry
// questions. None of them may appear in any prompt the server sends a model.
// (The word "كيمياء" itself is allowed — chemistry is one subject among all;
// the bank note in the main prompt names it as such.)
const BANNED = [
  "كيمياء فقط",
  "خارج منهج الكيمياء",
  "chemistry only",
  "مساعد كيمياء",
  "مدرس كيمياء",
  "حلّال امتحانات كيمياء",
  "محكّم خبير في كيمياء",
  "مش سؤال كيمياء",
  "بره تخصصك",
  "مش من تخصصك"
];

// Refusal-flavoured text a model answer must never contain for a
// non-chemistry question (the exact refusal the user hit on 2026-12-05).
const REFUSAL = [
  "خارج منهج الكيمياء",
  "كيمياء فقط",
  "بره منهج الكيمياء",
  "مش من تخصصي",
  "بره تخصصي",
  "لا أستطيع الإجابة",
  "لا يمكنني الإجابة"
];

function assertNoBanned(text, where) {
  for (const phrase of BANNED) {
    assert.ok(!text.includes(phrase), `${where} must not contain ${JSON.stringify(phrase)}`);
  }
}

function assertNoRefusal(text, where) {
  for (const phrase of REFUSAL) {
    assert.ok(!text.includes(phrase), `${where} must not refuse with ${JSON.stringify(phrase)}`);
  }
}

// ---------- mock req/res (same shape the Cloudflare adapter uses) ----------
function callHandler(handler, body, method = "POST") {
  let statusCode = 200, payload = null;
  const res = {
    setHeader() {},
    status(code) {
      statusCode = code;
      return { json(o) { payload = o; }, end(d) { payload = d; } };
    }
  };
  const req = { method, body: typeof body === "string" ? body : JSON.stringify(body ?? {}) };
  return Promise.resolve(handler(req, res)).then(() => ({ status: statusCode, payload }));
}

// ---------- env + fetch sandboxing ----------
const savedEnv = { GROQ_API_KEY: process.env.GROQ_API_KEY, GEMINI_API_KEY: process.env.GEMINI_API_KEY, HF_TOKEN: process.env.HF_TOKEN };
const realFetch = globalThis.fetch;

function restoreEnv() {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  globalThis.fetch = realFetch;
}

// Stubbed fetch: returns canned real answers per provider and records the
// system prompt each request actually carried, so the test checks what the
// model was really instructed — not just what the endpoint returned.
function stubProviders({ groqAnswer, geminiAnswer }) {
  const systemPrompts = [];
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    if (String(url).includes("api.groq.com")) {
      systemPrompts.push({ provider: "groq", system: body.messages[0].content });
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: groqAnswer } }] }) };
    }
    if (String(url).includes("generativelanguage.googleapis.com")) {
      const text = body.contents[0].parts.map(p => p.text || "").join("");
      systemPrompts.push({ provider: "gemini", system: text });
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: geminiAnswer }] } }] }) };
    }
    throw new Error("unexpected fetch: " + url);
  };
  return systemPrompts;
}

// ---------- 1. No chemistry-only restriction in any prompt ----------
test("scope: main prompt + every mode prompt has no chemistry-only restriction", () => {
  assert.deepEqual([...MODES].sort(), ["default", "examgen", "image", "revision", "socratic", "solver", "steps", "teacher"]);
  for (const mode of MODES) {
    assertNoBanned(SYSTEM_PROMPTS[mode], `SYSTEM_PROMPTS.${mode}`);
    assert.ok(SYSTEM_PROMPTS[mode].includes("تالتة ثانوي"), `${mode} stays scoped to Thanaweya 2027`);
    assert.ok(
      SYSTEM_PROMPTS[mode].includes("لكل المواد") || SYSTEM_PROMPTS[mode].includes("أي مادة"),
      `${mode} must say it covers all subjects`
    );
  }
});

test("scope: main prompt names all subjects and keeps the final-answer + bank rules", () => {
  const p = SYSTEM_PROMPTS.default;
  for (const subject of ["عربي", "إنجليزي", "فيزياء", "كيمياء", "أحياء", "رياضيات"]) {
    assert.ok(p.includes(subject), `default prompt must list ${subject} as a covered subject`);
  }
  assert.match(p, /الإجابة النهائية/);
  assert.ok(p.includes("بنك أسئلة الكيمياء الرسمي"), "bank rule kept for matching chemistry questions");
  assert.ok(p.includes("مش متأكد"), "uncertainty rule kept: never present an uncertain answer as certain");
  assert.ok(p.includes("متخترعش مراجع"), "no-fabricated-references rule kept");
});

test("scope: examgen covers any subject/topic, revision covers wrong answers from any subject", () => {
  assert.ok(SYSTEM_PROMPTS.examgen.includes("أي مادة أو موضوع"), "examgen must generate for any subject/topic");
  assert.ok(SYSTEM_PROMPTS.examgen.includes("للمادة والموضوع المطلوبين"), "examgen must follow the requested subject/topic");
  assert.ok(SYSTEM_PROMPTS.revision.includes("من أي مادة"), "revision must handle wrong answers from any subject");
  assert.ok(SYSTEM_PROMPTS.image.includes("من أي مادة"), "image mode must read questions from any subject");
});

test("scope: synthesis prompt has no chemistry-only restriction, keeps contradiction flagging", () => {
  const responses = [
    { model: "groq:qwen/qwen3.8-27b", answer: "الاسم الممدود هو اسم آخره همزة قبلها ألف زائدة مثل صحراء وسماء." },
    { model: "gemini:gemini-3.5-flash-lite", answer: "الاسم الممدود ينتهي بهمزة بعد ألف زائدة، مثل صحراء." }
  ];
  const prompt = buildSynthesisPrompt("اشرح الاسم الممدود", responses);
  assertNoBanned(prompt, "synthesis prompt");
  assert.ok(prompt.includes("الاسم الممدود هو اسم آخره همزة قبلها ألف زائدة"), "synthesis prompt carries the real responses verbatim");
  assert.match(prompt, /تناقض|اختلفوا/, "synthesis still flags agreement/contradiction");
  assert.match(prompt, /مش متأكد/, "synthesis still says 'not sure' honestly when unsure");
  assert.match(prompt, /الإجابة النهائية/);
});

test("scope: vision-read prompt is transcription-only, no chemistry-only restriction", () => {
  assertNoBanned(VISION_READ_PROMPT, "VISION_READ_PROMPT");
  assert.match(VISION_READ_PROMPT, /حرفيًا/);
  assert.match(VISION_READ_PROMPT, /متحلّش/);
  assert.ok(!VISION_READ_PROMPT.includes("حل السؤال"), "transcription prompt must not ask for a solution");
});

// ---------- 2. Mocked multi-model run: grammar question is answered, not refused ----------
test("scope: mocked multi-model run on 'اشرح الاسم الممدود' returns real answers, no refusal", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  const grammarGroq = "الاسم الممدود هو اسم معرب آخره همزة قبلها ألف زائدة، مثل: صحراء وسماء وبناء.\nالإجابة النهائية: اسم آخره همزة قبلها ألف زائدة";
  const grammarGemini = "الاسم الممدود: اسم ينتهي بهمزة مسبوقة بألف زائدة، مثل صحراء وسماء.\nالإجابة النهائية: اسم آخره همزة قبلها ألف زائدة";
  const seen = stubProviders({ groqAnswer: grammarGroq, geminiAnswer: grammarGemini });
  try {
    const { status, payload } = await callHandler(askHandler, {
      level: "fast", question: "اشرح الاسم الممدود", synthesis: false
    });
    assert.equal(status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.results.length, 2);
    for (const r of payload.results) {
      assert.equal(r.ok, true, `${r.model} must answer the grammar question`);
      assertNoRefusal(r.answer, `${r.model} answer`);
      assert.ok(r.answer.includes("الممدود"), "answer must actually be about the asked topic");
    }
    assert.equal(seen.length, 2, "both providers were asked with a system prompt");
    for (const s of seen) assertNoBanned(s.system, `${s.provider} system prompt sent for a grammar question`);
  } finally { restoreEnv(); }
});

// ---------- 3. Mocked multi-model run: physics question is answered, not refused ----------
test("scope: mocked multi-model run on 'اشرح قانون أوم' returns real answers, no refusal", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  const ohmGroq = "قانون أوم: فرق الجهد = شدة التيار × المقاومة، أي V = I × R.\nالإجابة النهائية: V = I × R";
  const ohmGemini = "قانون أوم يربط بين الجهد والتيار والمقاومة: V = IR.\nالإجابة النهائية: V = I × R";
  const seen = stubProviders({ groqAnswer: ohmGroq, geminiAnswer: ohmGemini });
  try {
    const results = await askModelsParallel(
      ["groq:qwen/qwen3.8-27b", "gemini:gemini-3.5-flash-lite"],
      "اشرح قانون أوم"
    );
    assert.equal(results.length, 2);
    for (const r of results) {
      assert.equal(r.ok, true, `${r.model} must answer the physics question`);
      assertNoRefusal(r.answer, `${r.model} answer`);
      assert.ok(r.answer.includes("أوم"), "answer must actually be about Ohm's law");
    }
    for (const s of seen) assertNoBanned(s.system, `${s.provider} system prompt sent for a physics question`);
  } finally { restoreEnv(); }
});

// ---------- 4. Chemistry-bank path preserved: /api/official still matches ----------
test("scope: /api/official still matches a bank chemistry question (bank untouched)", async () => {
  const q1 = "أُضيف حمض الهيدروكلوريك المخفف لملح صلب فلم يتصاعد غاز، أُضيف محلول هيدروكسيد الصوديوم لمحلول الملح فلم يتكون راسب، الملح الصلب هو ...........";
  const { status, payload } = await callHandler(officialHandler, { question: q1 });
  assert.equal(status, 200);
  assert.equal(payload.matched, true);
  assert.equal(payload.id, 1);
  assert.equal(payload.correctText, "كلوريد الكالسيوم");
  assert.equal(payload.correctIndex, 0);
  // A non-chemistry question must NOT match the bank — it goes to the models, not the bank.
  const noMatch = await callHandler(officialHandler, { question: "اشرح الاسم الممدود" });
  assert.equal(noMatch.status, 200);
  assert.equal(noMatch.payload.matched, false);
});

// ---------- 5. Error/availability messages leak no key material ----------
test("scope: provider errors on a non-chemistry question never echo key material", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY1234567890";
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY1234567890";
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: "invalid key gsk_FAKEKEY1234567890 / AIzaFAKEKEY1234567890" } })
  });
  try {
    const results = await askModelsParallel(
      ["groq:qwen/qwen3.8-27b", "gemini:gemini-3.5-flash-lite"],
      "اشرح الاسم الممدود"
    );
    for (const out of results) {
      assert.equal(out.ok, false);
      assert.ok(!/gsk_|AIza|sk-/.test(out.error), "error must not contain key-like material: " + out.error);
      assert.ok(!out.error.includes("FAKEKEY"));
    }
  } finally { restoreEnv(); }
});

test("scope: models endpoint reports statuses/counts only, no key material", async () => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  const { status, payload } = await callHandler(modelsHandler, null, "GET");
  assert.equal(status, 200);
  assert.equal(payload.working.length, 5);
  assert.equal(payload.levels.fast.asked, 2);
  assert.ok(!JSON.stringify(payload).match(/gsk_|AIza|sk-/), "models payload leaks no key-like material");
});
