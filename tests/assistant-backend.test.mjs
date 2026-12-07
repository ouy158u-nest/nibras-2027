// NEBRAS assistant-backend tests — run with plain node:  node --test tests/assistant-backend.test.mjs
// (or: npm test). No framework, only node:test + node:assert. No real network:
// provider calls are either rejected before any fetch (image on a text model,
// missing key) or run against a stubbed global fetch.
// Covers the REAL multi-mode /api/ask contract (api/ask.js) and the REAL
// provider layer (api/_providers.js): level knobs, validation 400s, synthesis
// prompt, final-answer extraction, Groq image rejection, and key hygiene.
import test from "node:test";
import assert from "node:assert/strict";
import askHandler from "../api/ask.js";
import modelsHandler from "../api/models.js";
import {
  WORKING,
  WORKING_IDS,
  LEVELS,
  MODES,
  SYSTEM_PROMPTS,
  IMAGE_ONLY_TEXT_ERROR,
  VISION_READ_PROMPT,
  VISION_READ_MODEL,
  askModel,
  askModelsParallel,
  buildSynthesisPrompt,
  extractFinalAnswer,
  synthesize,
  visionRead,
  validateExamQuestions
} from "../api/_providers.js";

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

function stubFetch(fn) {
  globalThis.fetch = fn;
}

function groqOkFetch(answer = "الإجابة النهائية: ب") {
  return async (url) => {
    if (String(url).includes("api.groq.com")) {
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: answer } }] }) };
    }
    throw new Error("unexpected fetch: " + url);
  };
}

// ---------- 1. Level config maps to real tiers ----------
test("levels: fast/compare/expert/deep100/deep300 map to real working tiers", () => {
  assert.equal(LEVELS.fast.models.length, 2);
  assert.equal(LEVELS.compare.models.length, 3);
  assert.equal(LEVELS.expert.models.length, 5);
  assert.equal(LEVELS.deep100.models.length, 5); // only 5 seats can actually answer
  assert.equal(LEVELS.deep300.models.length, 5);
  assert.equal(LEVELS.deep100.cap, 100);
  assert.equal(LEVELS.deep300.cap, 300);
  assert.equal(LEVELS.deep100.budgetSec, 100);
  assert.equal(LEVELS.deep300.budgetSec, 220);
  assert.equal(LEVELS.fast.maxTokens, 1200);
  assert.equal(LEVELS.compare.maxTokens, 1200);
  assert.equal(LEVELS.expert.maxTokens, 1200);
  assert.equal(LEVELS.fast.synthesis, false);
  assert.equal(LEVELS.compare.synthesis, false);
  assert.equal(LEVELS.expert.synthesis, true);
  assert.equal(LEVELS.deep100.synthesis, true);
  for (const [name, level] of Object.entries(LEVELS)) {
    for (const m of level.models) assert.ok(WORKING_IDS.has(m.id), m.id + " must be a working model");
    if (name === "fast") {
      // Fast is the explicit pair by user rule (flash-lite + qwen), NOT the first 2 working seats.
      assert.deepEqual(level.models.map(m => m.id), ["gemini:gemini-3.5-flash-lite", "groq:qwen/qwen3.8-27b"]);
    } else {
      assert.deepEqual(level.models, WORKING.slice(0, level.models.length), "level models are the first N working seats");
    }
  }
});

test("modes: all 8 modes have a real Arabic system prompt", () => {
  assert.deepEqual([...MODES].sort(), ["default", "examgen", "image", "revision", "socratic", "solver", "steps", "teacher"]);
  for (const mode of MODES) {
    assert.equal(typeof SYSTEM_PROMPTS[mode], "string");
    assert.ok(SYSTEM_PROMPTS[mode].length > 50, mode + " prompt is real text");
    assert.ok(SYSTEM_PROMPTS[mode].includes("تالتة ثانوي"), mode + " prompt is scoped to the curriculum");
  }
});

// ---------- 2. Validation rejects bad input with Arabic 400s ----------
test("multi: rejects empty question", async () => {
  const { status, payload } = await callHandler(askHandler, { models: ["groq:qwen/qwen3.8-27b"], question: "   " });
  assert.equal(status, 400);
  assert.equal(payload.ok, false);
  assert.match(payload.error, /السؤال/);
});

test("multi: rejects question over 3000 chars", async () => {
  const { status, payload } = await callHandler(askHandler, { models: ["groq:qwen/qwen3.8-27b"], question: "س".repeat(3001) });
  assert.equal(status, 400);
  assert.match(payload.error, /طويل/);
});

test("multi: rejects unknown model id", async () => {
  const { status, payload } = await callHandler(askHandler, { models: ["groq:not-a-real-model"], question: "ما هو الحمض؟" });
  assert.equal(status, 400);
  assert.match(payload.error, /مش معروف/);
});

test("multi: rejects a model that is in the registry but not working", async () => {
  const { status, payload } = await callHandler(askHandler, { models: ["openai:gpt-4o"], question: "ما هو الحمض؟" });
  assert.equal(status, 400);
  assert.match(payload.error, /مش معروف أو مش شغال/);
});

test("multi: rejects bad mode and bad level", async () => {
  const badMode = await callHandler(askHandler, { models: ["groq:qwen/qwen3.8-27b"], question: "س؟", mode: "dance" });
  assert.equal(badMode.status, 400);
  assert.match(badMode.payload.error, /الوضع/);
  const badLevel = await callHandler(askHandler, { level: "mega", question: "س؟" });
  assert.equal(badLevel.status, 400);
  assert.match(badLevel.payload.error, /المستوى/);
});

test("multi: rejects missing models and level", async () => {
  const { status, payload } = await callHandler(askHandler, { question: "س؟" });
  assert.equal(status, 400);
  assert.match(payload.error, /موديل أو مستوى/);
});

test("multi: rejects oversized image and non-image mime", async () => {
  const big = await callHandler(askHandler, {
    models: ["gemini:gemini-3.5-flash-lite"], question: "اقرأ السؤال ده",
    image: { mime: "image/png", data: "A".repeat(6_000_000) }
  });
  assert.equal(big.status, 400);
  assert.match(big.payload.error, /كبيرة/);
  const notImage = await callHandler(askHandler, {
    models: ["gemini:gemini-3.5-flash-lite"], question: "س؟",
    image: { mime: "application/pdf", data: "AAAA" }
  });
  assert.equal(notImage.status, 400);
  assert.match(notImage.payload.error, /مش صورة/);
});

test("multi: image mode without an image is rejected", async () => {
  const { status, payload } = await callHandler(askHandler, {
    models: ["gemini:gemini-3.5-flash-lite"], question: "اقرأ دي", mode: "image"
  });
  assert.equal(status, 400);
  assert.match(payload.error, /صورة/);
});

// ---------- 3. Synthesis prompt contains the actual responses verbatim ----------
test("synthesis prompt includes the actual response texts verbatim", () => {
  const responses = [
    { model: "groq:qwen/qwen3.8-27b", answer: "الكلوريد هو الإجابة الصحيحة لأن التفاعل كذا وكذا." },
    { model: "gemini:gemini-3.5-flash-lite", answer: "لأ، الكبريتات هي الصح لأن المعادلة بتقول غير كده." }
  ];
  const prompt = buildSynthesisPrompt("أي ملح يتكون؟", responses);
  assert.ok(prompt.includes("الكلوريد هو الإجابة الصحيحة لأن التفاعل كذا وكذا."));
  assert.ok(prompt.includes("لأ، الكبريتات هي الصح لأن المعادلة بتقول غير كده."));
  assert.ok(prompt.includes("groq:qwen/qwen3.8-27b"));
  assert.ok(prompt.includes("gemini:gemini-3.5-flash-lite"));
  assert.ok(prompt.includes("أي ملح يتكون؟"));
  assert.match(prompt, /تناقض|اختلفوا/);
  assert.match(prompt, /الإجابة النهائية/);
});

// ---------- 4. Final-answer extraction strips emphasis ----------
test("extractFinalAnswer: 'ب' and '**ب**' group together", () => {
  assert.equal(extractFinalAnswer("شرح طويل\nالإجابة النهائية: ب"), "ب");
  assert.equal(extractFinalAnswer("شرح طويل\nالإجابة النهائية: **ب**"), "ب");
  assert.equal(extractFinalAnswer("الإجابة النهائية: *ب*"), "ب");
  assert.equal(extractFinalAnswer("الإجابة النهائية: `ب`"), "ب");
  assert.equal(extractFinalAnswer("الإجابة النهائية: ب."), "ب");
  assert.equal(extractFinalAnswer("الإجابة النهائية: ب،"), "ب");
});

test("extractFinalAnswer: alef variants normalize, missing line returns empty", () => {
  assert.equal(extractFinalAnswer("الإجابة النهائية: أحمد"), extractFinalAnswer("الإجابة النهائية: احمد"));
  assert.equal(extractFinalAnswer("مفيش سطر إجابة هنا"), "");
  assert.equal(extractFinalAnswer(""), "");
  assert.equal(extractFinalAnswer(null), "");
});

// ---------- 5. Groq image request rejected before any network call ----------
test("groq + image is rejected before any network call", async () => {
  let fetched = 0;
  stubFetch(async () => { fetched++; throw new Error("network should not happen"); });
  try {
    const out = await askModel("groq:qwen/qwen3.8-27b", "اقرأ الصورة", {
      image: { mime: "image/png", data: "iVBORw0KGgo=" }
    });
    assert.equal(out.ok, false);
    assert.equal(out.error, IMAGE_ONLY_TEXT_ERROR);
    assert.equal(fetched, 0, "no fetch may happen for a text-only model asked with an image");
  } finally { restoreEnv(); }
});

// ---------- 6. Error paths never leak key-like material ----------
test("provider errors never echo key material (stubbed 401 bodies containing the key)", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY1234567890";
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY1234567890";
  stubFetch(async (url) => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: "invalid key gsk_FAKEKEY1234567890 / AIzaFAKEKEY1234567890 / sk-FAKEKEY" } })
  }));
  try {
    const groq = await askModel("groq:qwen/qwen3.8-27b", "س؟");
    const gemini = await askModel("gemini:gemini-3.5-flash-lite", "س؟");
    for (const out of [groq, gemini]) {
      assert.equal(out.ok, false);
      assert.ok(!/gsk_|AIza|sk-/.test(out.error), "error must not contain key-like material: " + out.error);
      assert.ok(!out.error.includes("FAKEKEY"), "error must not contain the key value");
    }
  } finally { restoreEnv(); }
});

// ---------- 7. Parallelism: one failure must not block others ----------
test("askModelsParallel: one provider failing does not block the others", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  stubFetch(async (url) => {
    if (String(url).includes("api.groq.com")) {
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "الإجابة النهائية: أ" } }] }) };
    }
    throw new Error("gemini down");
  });
  try {
    const results = await askModelsParallel(
      ["groq:qwen/qwen3.8-27b", "gemini:gemini-3.5-flash-lite"],
      "س؟"
    );
    assert.equal(results.length, 2);
    assert.equal(results[0].model, "groq:qwen/qwen3.8-27b");
    assert.equal(results[0].ok, true);
    assert.equal(results[0].answer, "الإجابة النهائية: أ");
    assert.equal(results[1].model, "gemini:gemini-3.5-flash-lite");
    assert.equal(results[1].ok, false);
  } finally { restoreEnv(); }
});

// ---------- 8. Synthesis uses a real model and skips the sole responder ----------
test("synthesize: skips the sole responder, prefers Gemini flash-lite", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  const seen = [];
  stubFetch(async (url, opts) => {
    seen.push(String(url));
    if (String(url).includes("generativelanguage.googleapis.com")) {
      const body = JSON.parse(opts.body);
      const text = body.contents[0].parts.map(p => p.text || "").join("");
      assert.ok(text.includes("رد فعلي من النموذج الأول"), "synthesis request carries the real response");
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "الخلاصة: اتفقوا.\nالإجابة النهائية: ب" }] } }] }) };
    }
    throw new Error("unexpected fetch: " + url);
  });
  try {
    const out = await synthesize("س؟", [
      { model: "groq:qwen/qwen3.8-27b", ok: true, answer: "رد فعلي من النموذج الأول" }
    ]);
    assert.equal(out.ok, true);
    assert.equal(out.model, "gemini:gemini-3.5-flash-lite");
    assert.match(out.answer, /الإجابة النهائية: ب/);
    assert.ok(!seen.some(u => u.includes("api.groq.com")), "sole responder must not be asked to synthesize itself");
  } finally { restoreEnv(); }
});

test("synthesize: failure does not hide individual responses (returns ok:false)", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  stubFetch(async () => { throw new Error("all down"); });
  try {
    const out = await synthesize("س؟", [{ model: "groq:qwen/qwen3.8-27b", ok: true, answer: "رد" }]);
    assert.equal(out.ok, false);
    assert.equal(typeof out.error, "string");
  } finally { restoreEnv(); }
});

// ---------- 9. Examgen validation ----------
test("validateExamQuestions: 4 choices + answer among them, nothing else", () => {
  const good = { question: "ما لون؟", choices: ["أ", "ب", "ج", "د"], answer: 1, explanation: "لأن" };
  const goodStr = { question: "ما لون؟", choices: ["أ", "ب", "ج", "د"], answer: "ب" };
  const three = { question: "س؟", choices: ["أ", "ب", "ج"], answer: 0 };
  const badIndex = { question: "س؟", choices: ["أ", "ب", "ج", "د"], answer: 4 };
  const badStr = { question: "س؟", choices: ["أ", "ب", "ج", "د"], answer: "هـ" };
  const noQ = { choices: ["أ", "ب", "ج", "د"], answer: 0 };
  assert.deepEqual(validateExamQuestions([good, goodStr, three, badIndex, badStr, noQ]), [good, goodStr]);
  assert.deepEqual(validateExamQuestions("not an array"), []);
  assert.deepEqual(validateExamQuestions([null, 42]), []);
});

// ---------- 10. Multi endpoint happy path (stubbed Groq) + level resolution ----------
test("multi endpoint: level fast asks 2, returns parallel shape with asked + cap", async () => {
  delete process.env.GEMINI_API_KEY; // Gemini fails honestly, no network
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  stubFetch(groqOkFetch("الإجابة النهائية: ب"));
  try {
    const { status, payload } = await callHandler(askHandler, {
      level: "fast", question: "ما هو الحمض؟", synthesis: false
    });
    assert.equal(status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.mode, "parallel");
    assert.equal(payload.level, "fast");
    assert.equal(payload.asked, 2);
    assert.equal(payload.cap, 2);
    assert.equal(payload.results.length, 2);
    assert.equal(payload.results[0].model, "gemini:gemini-3.5-flash-lite");
    assert.equal(payload.results[0].ok, false); // no Gemini key locally
    assert.equal(payload.results[1].model, "groq:qwen/qwen3.8-27b");
    assert.equal(payload.results[1].ok, true);
    assert.equal(payload.synthesis, null);
    assert.equal(typeof payload.elapsedSec, "number");
  } finally { restoreEnv(); }
});

test("multi endpoint: deep100 reports asked 5 of cap 100 honestly", async () => {
  delete process.env.GEMINI_API_KEY;
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  stubFetch(groqOkFetch());
  try {
    const { status, payload } = await callHandler(askHandler, {
      level: "deep100", question: "س؟", synthesis: false
    });
    assert.equal(status, 200);
    assert.equal(payload.asked, 5);
    assert.equal(payload.cap, 100);
    assert.equal(payload.results.length, 5);
  } finally { restoreEnv(); }
});

test("multi endpoint: examgen rejects invalid generated questions", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  const badJson = JSON.stringify([
    { question: "س1؟", choices: ["أ", "ب", "ج", "د"], answer: 0 },
    { question: "س2؟", choices: ["أ", "ب", "ج"], answer: 0 },
    { question: "س3؟", choices: ["أ", "ب", "ج", "د"], answer: 9 }
  ]);
  stubFetch(groqOkFetch("دول الأسئلة:\n" + badJson));
  try {
    const { status, payload } = await callHandler(askHandler, {
      models: ["groq:qwen/qwen3.8-27b"], question: "ولّد 3 أسئلة", mode: "examgen", synthesis: false
    });
    assert.equal(status, 200);
    assert.equal(payload.results[0].ok, true);
    const kept = JSON.parse(payload.results[0].answer);
    assert.equal(kept.length, 1);
    assert.equal(kept[0].question, "س1؟");
  } finally { restoreEnv(); }
});

test("single-model path still works (backward compatible)", async () => {
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  stubFetch(groqOkFetch("الإجابة النهائية: ج"));
  try {
    const { status, payload } = await callHandler(askHandler, {
      model: "groq:qwen/qwen3.8-27b", question: "س؟"
    });
    assert.equal(status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.answer, "الإجابة النهائية: ج");
    assert.equal(payload.model, "groq:qwen/qwen3.8-27b");
    assert.equal(typeof payload.ms, "number");
  } finally { restoreEnv(); }
});

// ---------- 11. models.js additive fields ----------
test("models endpoint: keeps old fields, adds capabilities + providers summary", async () => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  const { status, payload } = await callHandler(modelsHandler, null, "GET");
  assert.equal(status, 200);
  assert.equal(payload.total, 741);
  assert.equal(payload.working.length, 5);
  assert.equal(payload.levels.fast.asked, 2);
  assert.equal(payload.capabilities.length, 5);
  const gem = payload.capabilities.find(c => c.id === "gemini:gemini-3.5-flash-lite");
  const groq = payload.capabilities.find(c => c.id === "groq:qwen/qwen3.8-27b");
  assert.equal(gem.vision, true);
  assert.equal(groq.vision, false);
  const byId = Object.fromEntries(payload.providers.map(p => [p.id, p]));
  assert.equal(byId.gemini.status, "needs-key");
  assert.equal(byId.groq.status, "needs-key");
  assert.equal(byId.openai.status, "not-configured");
  assert.equal(byId.anthropic.status, "not-configured");
  assert.equal(byId.openrouter.status, "needs-key");
  assert.equal(byId.hf.status, "catalog");
  assert.ok(!JSON.stringify(payload).match(/gsk_|AIza|sk-/), "models payload leaks no key-like material");
});

// ==================== 12. Vision-read (follow-up 2026-12-05) ====================
// The demo-photo bug: client-side Tesseract OCR garbles chemistry text, so the
// server now offers a Gemini vision transcription path. All provider calls here
// run against a STUBBED fetch — no live Gemini (key not set on Cloudflare yet).

const DEMO_IMAGE = { mime: "image/jpeg", data: "AAAA" }; // tiny stand-in; content never reaches a real model in tests
const EXTRACTED_DEMO = "كل زيادة 10 درجات مئوية في درجة الحرارة تضاعف سرعة التفاعل الكيميائي.";

function geminiOkFetch(answer) {
  return async (url) => {
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: answer }] } }] }) };
    }
    throw new Error("unexpected fetch: " + url);
  };
}

test("vision-read prompt: verbatim transcription, no solving, no invention", () => {
  assert.match(VISION_READ_PROMPT, /حرفيًا/);
  assert.match(VISION_READ_PROMPT, /الصيغ الكيميائية/);
  assert.match(VISION_READ_PROMPT, /الأرقام/);
  assert.match(VISION_READ_PROMPT, /متحلّش/);
  assert.match(VISION_READ_PROMPT, /متضيفش|متخترعش/);
  assert.match(VISION_READ_PROMPT, /مفيش نص واضح/);
  assert.equal(VISION_READ_MODEL, "gemini:gemini-3.5-flash-lite");
});

test("visionRead: sends inlineData + transcription prompt, parses extracted text", async () => {
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  const seen = [];
  stubFetch(async (url, opts) => {
    seen.push({ url: String(url), body: JSON.parse(opts.body) });
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: EXTRACTED_DEMO }] } }] }) };
  });
  try {
    const out = await visionRead(DEMO_IMAGE);
    assert.equal(out.ok, true);
    assert.equal(out.extractedText, EXTRACTED_DEMO);
    assert.equal(out.model, "gemini:gemini-3.5-flash-lite");
    assert.equal(typeof out.ms, "number");
    assert.equal(seen.length, 1);
    assert.ok(seen[0].url.includes("generativelanguage.googleapis.com"));
    assert.ok(seen[0].url.includes("gemini-3.5-flash-lite"));
    const parts = seen[0].body.contents[0].parts;
    const inline = parts.find(p => p.inlineData);
    assert.equal(inline.inlineData.mimeType, "image/jpeg");
    assert.equal(inline.inlineData.data, "AAAA");
    const textPart = parts.find(p => typeof p.text === "string");
    assert.ok(textPart.text.includes("حرفيًا"), "request carries the transcription prompt");
    assert.ok(!textPart.text.includes("حل السؤال"), "transcription prompt must not ask for a solution");
  } finally { restoreEnv(); }
});

test("visionRead: missing Gemini key fails honestly with no network call", async () => {
  delete process.env.GEMINI_API_KEY;
  let fetched = 0;
  stubFetch(async () => { fetched++; throw new Error("network should not happen"); });
  try {
    const out = await visionRead(DEMO_IMAGE);
    assert.equal(out.ok, false);
    assert.match(out.error, /مفتاح/);
    assert.equal(fetched, 0);
  } finally { restoreEnv(); }
});

test("visionRead: 'no readable text' answer becomes an honest error", async () => {
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  stubFetch(geminiOkFetch("مفيش نص واضح في الصورة"));
  try {
    const out = await visionRead(DEMO_IMAGE);
    assert.equal(out.ok, false);
    assert.match(out.error, /مفيش نص واضح/);
  } finally { restoreEnv(); }
});

test("visionRead: Groq model rejected before any network call", async () => {
  let fetched = 0;
  stubFetch(async () => { fetched++; throw new Error("network should not happen"); });
  try {
    const out = await visionRead(DEMO_IMAGE, { model: "groq:qwen/qwen3.8-27b" });
    assert.equal(out.ok, false);
    assert.equal(out.error, IMAGE_ONLY_TEXT_ERROR);
    assert.equal(fetched, 0);
  } finally { restoreEnv(); }
});

test("visionRead: error paths never echo key-like material", async () => {
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY1234567890";
  stubFetch(async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: "invalid key AIzaFAKEKEY1234567890" } })
  }));
  try {
    const out = await visionRead(DEMO_IMAGE);
    assert.equal(out.ok, false);
    assert.ok(!/AIza|sk-|gsk_/.test(out.error), "error must not contain key-like material: " + out.error);
    assert.ok(!out.error.includes("FAKEKEY"));
  } finally { restoreEnv(); }
});

test("endpoint readOnly: returns vision-read shape with extracted text", async () => {
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  stubFetch(geminiOkFetch(EXTRACTED_DEMO));
  try {
    const { status, payload } = await callHandler(askHandler, {
      mode: "image", image: DEMO_IMAGE, readOnly: true
    });
    assert.equal(status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.mode, "vision-read");
    assert.equal(payload.extractedText, EXTRACTED_DEMO);
    assert.equal(payload.model, "gemini:gemini-3.5-flash-lite");
    assert.equal(typeof payload.ms, "number");
  } finally { restoreEnv(); }
});

test("endpoint readOnly: Groq model rejected with 400 before any network call", async () => {
  let fetched = 0;
  stubFetch(async () => { fetched++; throw new Error("network should not happen"); });
  try {
    const { status, payload } = await callHandler(askHandler, {
      mode: "image", image: DEMO_IMAGE, readOnly: true, model: "groq:qwen/qwen3.8-27b"
    });
    assert.equal(status, 400);
    assert.equal(payload.error, IMAGE_ONLY_TEXT_ERROR);
    assert.equal(fetched, 0);
  } finally { restoreEnv(); }
});

test("endpoint readOnly: missing image and unknown model are 400s", async () => {
  const noImage = await callHandler(askHandler, { mode: "image", readOnly: true });
  assert.equal(noImage.status, 400);
  assert.match(noImage.payload.error, /صورة/);
  const badModel = await callHandler(askHandler, {
    mode: "image", image: DEMO_IMAGE, readOnly: true, model: "openai:gpt-4o"
  });
  assert.equal(badModel.status, 400);
  assert.match(badModel.payload.error, /Gemini/);
});

test("endpoint read+solve: vision-read first, then solve from extracted text, extractedText in response", async () => {
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  const seen = [];
  stubFetch(async (url, opts) => {
    const body = JSON.parse(opts.body);
    seen.push({ url: String(url), body });
    if (String(url).includes("generativelanguage.googleapis.com")) {
      const text = body.contents[0].parts.map(p => p.text || "").join("");
      if (text.includes("حرفيًا")) {
        return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: EXTRACTED_DEMO }] } }] }) };
      }
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "الحل: السرعة تتضاعف.\nالإجابة النهائية: تتضاعف" }] } }] }) };
    }
    if (String(url).includes("api.groq.com")) {
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "الحل: السرعة تتضاعف.\nالإجابة النهائية: تتضاعف" } }] }) };
    }
    throw new Error("unexpected fetch: " + url);
  });
  try {
    const { status, payload } = await callHandler(askHandler, {
      mode: "image", image: DEMO_IMAGE, question: "حل السؤال ده",
      models: ["gemini:gemini-3.5-flash-lite", "groq:qwen/qwen3.8-27b"], synthesis: false
    });
    assert.equal(status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.mode, "parallel");
    assert.equal(payload.extractedText, EXTRACTED_DEMO);
    assert.equal(payload.visionError, null);
    assert.equal(payload.results.length, 2);
    assert.equal(payload.results[0].ok, true);
    assert.equal(payload.results[1].ok, true);
    const geminiCalls = seen.filter(s => s.url.includes("generativelanguage.googleapis.com"));
    assert.equal(geminiCalls.length, 2, "Gemini is called once to read and once to solve");
    const groqCall = seen.find(s => s.url.includes("api.groq.com"));
    const groqQuestion = groqCall.body.messages[1].content;
    assert.ok(groqQuestion.includes(EXTRACTED_DEMO), "Groq solves from the extracted text, not the raw image");
    assert.ok(groqQuestion.includes("حل السؤال ده"));
  } finally { restoreEnv(); }
});

test("endpoint read+solve: typed question is optional when a photo is sent", async () => {
  process.env.GEMINI_API_KEY = "AIzaFAKEKEY";
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  stubFetch(async (url, opts) => {
    const body = JSON.parse(opts.body);
    if (String(url).includes("generativelanguage.googleapis.com")) {
      const text = body.contents[0].parts.map(p => p.text || "").join("");
      if (text.includes("حرفيًا")) {
        return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: EXTRACTED_DEMO }] } }] }) };
      }
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "الإجابة النهائية: تتضاعف" }] } }] }) };
    }
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "الإجابة النهائية: تتضاعف" } }] }) };
  });
  try {
    const { status, payload } = await callHandler(askHandler, {
      mode: "image", image: DEMO_IMAGE,
      models: ["groq:qwen/qwen3.8-27b"], synthesis: false
    });
    assert.equal(status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.extractedText, EXTRACTED_DEMO);
    assert.equal(payload.results[0].ok, true);
  } finally { restoreEnv(); }
});

test("endpoint read+solve: vision failure + typed question still solves, visionError reported", async () => {
  delete process.env.GEMINI_API_KEY; // vision-read fails honestly, no network
  process.env.GROQ_API_KEY = "gsk_FAKEKEY";
  stubFetch(groqOkFetch("الإجابة النهائية: ب"));
  try {
    const { status, payload } = await callHandler(askHandler, {
      mode: "image", image: DEMO_IMAGE, question: "ما العامل المؤثر؟",
      models: ["groq:qwen/qwen3.8-27b"], synthesis: false
    });
    assert.equal(status, 200);
    assert.equal(payload.ok, true);
    assert.equal(payload.extractedText, null);
    assert.match(payload.visionError, /مفتاح/);
    assert.equal(payload.results[0].ok, true);
  } finally { restoreEnv(); }
});

test("endpoint read+solve: vision failure + no typed question fails honestly", async () => {
  delete process.env.GEMINI_API_KEY;
  let fetched = 0;
  stubFetch(async () => { fetched++; throw new Error("network should not happen"); });
  try {
    const { status, payload } = await callHandler(askHandler, {
      mode: "image", image: DEMO_IMAGE, models: ["groq:qwen/qwen3.8-27b"], synthesis: false
    });
    assert.equal(status, 200);
    assert.equal(payload.ok, false);
    assert.match(payload.error, /مفتاح/);
    assert.equal(payload.extractedText, null);
  } finally { restoreEnv(); }
});

// ---------- Removal of groq:openai/gpt-oss-120b (user order, 2026-12-06) ----------
test("removal: Fast is exactly [gemini flash-lite, groq qwen3.8-27b], never gpt-oss-120b", () => {
  assert.deepEqual(
    LEVELS.fast.models.map(m => m.id),
    ["gemini:gemini-3.5-flash-lite", "groq:qwen/qwen3.8-27b"]
  );
  assert.ok(!WORKING_IDS.has("groq:openai/gpt-oss-120b"), "removed model must not be in WORKING_IDS");
  assert.ok(!WORKING.some(m => m.id === "groq:openai/gpt-oss-120b"), "removed model must not be in WORKING");
});

test("removal: groq:openai/gpt-oss-120b is rejected in single and multi paths", async () => {
  const single = await callHandler(askHandler, { model: "groq:openai/gpt-oss-120b", question: "س؟" });
  assert.equal(single.status, 400);
  assert.match(single.payload.error, /مش شغال في المساعد/);
  const multi = await callHandler(askHandler, { models: ["groq:openai/gpt-oss-120b"], question: "س؟" });
  assert.equal(multi.status, 400);
  assert.match(multi.payload.error, /مش شغال في المساعد/);
});
