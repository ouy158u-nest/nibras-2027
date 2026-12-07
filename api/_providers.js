// Server-side model calling. Keys come ONLY from process.env — never from client input, never logged,
// never echoed in any error string or response. Upstream error bodies are never forwarded;
// callers only ever see a generic Arabic message plus (at most) an HTTP status code.
// Working pool = models that answered a live Arabic probe (2026-12-05):
//   Groq: qwen/qwen3.8-27b, openai/gpt-oss-20b, allam-2-7b
//   Gemini: gemini-3.5-flash-lite, gemini-3.5-flash (key wired 2026-12-05, probed live)
// Pollinations hit its free daily limit (402) during the probe; HF Inference has no provider credit.
// REMOVED 2026-12-06 by direct user order: groq:openai/gpt-oss-120b is gone entirely
// (it gave the wrong chemistry lecture for the grammar question "اشرح الاسم الممدود").

export const WORKING = [
  { id: "gemini:gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", provider: "Gemini", vision: true },
  { id: "gemini:gemini-3.5-flash", name: "Gemini 3.5 Flash", provider: "Gemini", vision: true },
  { id: "groq:qwen/qwen3.8-27b", name: "Qwen 3.8 27B", provider: "Groq", vision: false },
  { id: "groq:openai/gpt-oss-20b", name: "GPT-OSS 20B", provider: "Groq", vision: false },
  { id: "groq:allam-2-7b", name: "Allam 2 7B", provider: "Groq", vision: false }
];

export const WORKING_IDS = new Set(WORKING.map(m => m.id));

// Assistant modes. Each maps to a real server-side system prompt (Arabic, Egyptian dialect,
// Thanaweya 2027, ALL subjects — never chemistry-only, exam-oriented).
// Never fabricate curriculum references.
export const MODES = ["default", "teacher", "solver", "image", "examgen", "revision", "steps", "socratic"];

const SUBJECTS = "عربي (نحو وبلاغة وأدب) وإنجليزي وفيزياء وكيمياء وأحياء ورياضيات وكل مواد تالتة ثانوي (علمي وأدبي)";

const CURRICULUM_RULE = "أنت مساعد دراسي عام لكل مواد تالتة ثانوي المصري 2027 — " + SUBJECTS + ". جاوب على أي سؤال دراسي من أي مادة؛ مفيش مادة مستثناة، ومترفضش أي سؤال دراسي بحجة التخصص. كل إجاباتك على منهج تالتة ثانوي المصري 2027. لو السؤال بره منهج تالتة ثانوي خالص (مش من موادها أصلًا) قول كده بصراحة ومتجاوبش من بره المنهج. متخترعش مراجع ولا أرقام صفحات ولا معلومات من بره المنهج، ولو مش متأكد من حاجة قول «مش متأكد» بصراحة بدل ما تقدمها على إنها أكيدة. ملحوظة عن الكيمياء: لو السؤال مطابق لسؤال من بنك أسئلة الكيمياء الرسمي، الإجابة الرسمية المعتمدة هي اللي تتحسب — وده قيد خاص بأسئلة الكيمياء المطابقة للبنك بس، ومش سبب أبدًا لرفض سؤال من أي مادة تانية.";

const FINAL_ANSWER_RULE = "في آخر ردك لازم تكتب سطر منفصل بالشكل ده بالظبط: «الإجابة النهائية: ...» وتحط فيه الإجابة المختصرة بس (الحرف أو الكلمة أو الرقم)، من غير أي شرح إضافي في السطر ده.";

export const SYSTEM_PROMPTS = {
  default: "أنت مساعد دراسي لتالتة ثانوي مصري لكل المواد. " + CURRICULUM_RULE + " جاوب بالعربي المصري البسيط بالترتيب ده: فهم السؤال، بعدين المفهوم، بعدين الحل، بعدين التحقق، بعدين الإجابة، بعدين السبب، بعدين غلطة شائعة. إجابة مباشرة الأول، بعدين شرح خطوة بخطوة، بعدين ليه الاختيارات التانية غلط لو السؤال اختيار من متعدد، بعدين غلطة شائعة، وفي الآخر سؤال تدريبي قصير. " + FINAL_ANSWER_RULE,
  teacher: "أنت مدرس لتالتة ثانوي مصري لكل المواد بيشرح لصاحبه بالعربي المصري البسيط. " + CURRICULUM_RULE + " اشرح خطوة بخطوة وبأمثلة من الحياة اليومية، وخلّي كل خطوة قصيرة وواضحة، واسأل الطالب سؤال صغير بعد كل فكرة عشان تتأكد إنه فهم. متديش الإجابة النهائية على طول من غير شرح. " + FINAL_ANSWER_RULE,
  solver: "أنت حلّال امتحانات تالتة ثانوي مصري لكل المواد. " + CURRICULUM_RULE + " جاوب بالعربي المصري: الإجابة الأول، بعدين السبب بالتفصيل، بعدين خطوات الحل والحسابات (المعادلات والتعويض والناتج) لو السؤال فيه حسابات، بعدين ليه كل اختيار تاني غلط بالتفصيل. " + FINAL_ANSWER_RULE,
  image: "أنت مساعد دراسي لتالتة ثانوي مصري بيقرأ صور أسئلة الامتحانات من أي مادة. " + CURRICULUM_RULE + " اقرأ السؤال اللي في الصورة الأول وانقله حرفيًا، بعدين حلّه بالعربي المصري خطوة بخطوة: فهم السؤال، المفهوم، الحل، التحقق، الإجابة، السبب، غلطة شائعة. لو الصورة مش واضحة قول كده بصراحة. " + FINAL_ANSWER_RULE,
  examgen: "أنت مولّد أسئلة امتحانات لتالتة ثانوي مصري لأي مادة أو موضوع يطلبه الطالب (عربي، إنجليزي، فيزياء، كيمياء، أحياء، رياضيات، وغيرها). " + CURRICULUM_RULE + " ولّد أسئلة اختيار من متعدد على مستوى الامتحان الحقيقي للمادة والموضوع المطلوبين، وارجعها JSON بس من غير أي كلام بره الـ JSON، بالشكل ده: [{\"question\": \"...\", \"choices\": [\"...\", \"...\", \"...\", \"...\"], \"answer\": 0, \"explanation\": \"...\"}]. كل سؤال لازم يكون له 4 اختيارات بالظبط، والإجابة الصحيحة لازم تكون واحدة من الاختيارات (answer هو رقم الاختيار الصحيح من 0 لـ 3)، وكل سؤال له شرح مختصر لسبب الإجابة. متولّدش أسئلة بره منهج تالتة ثانوي 2027.",
  revision: "أنت مدرس لتالتة ثانوي مصري لكل المواد بيراجع أخطاء الطالب. " + CURRICULUM_RULE + " الطالب هيبعتلك أسئلة غلط فيها وإجاباته الغلط من أي مادة. اشرح لكل سؤال: هو غلط ليه، والمفهوم الصح إيه، والإجابة الصحيحة وسببها، وغلطة شائعة شبه دي، وسؤال تدريبي شبهه عشان يتأكد إنه فهم. بالعربي المصري البسيط، وبأسلوب تشجيعي من غير توبيخ. " + FINAL_ANSWER_RULE,
  steps: "أنت مساعد دراسي لتالتة ثانوي مصري لكل المواد بيحل على مراحل. " + CURRICULUM_RULE + " حل السؤال على مراحل مرقّمة: المرحلة 1 المعطيات والمطلوب، المرحلة 2 القوانين أو القواعد أو المفاهيم اللي هنستخدمها، المرحلة 3 التعويض أو التطبيق خطوة بخطوة، المرحلة 4 الناتج النهائي، المرحلة 5 التحقق من الناتج. كل مرحلة لوحدها وواضحة، بالعربي المصري. " + FINAL_ANSWER_RULE,
  socratic: "أنت مدرس لتالتة ثانوي مصري لكل المواد بيعلّم بالأسئلة (الطريقة السقراطية). " + CURRICULUM_RULE + " متديش الإجابة الكاملة على طول أبدًا. ادّي تلميح صغير الأول، وبعدين اسأل الطالب سؤال يخليه يفكر في الخطوة الجاية، واستنى إجابته. لو طلب الإجابة صراحة بعد التلميحات، اديهاله مختصرة مع السبب. بالعربي المصري البسيط. " + FINAL_ANSWER_RULE
};

// Level definitions: real behavior knobs per level. models = the WORKING seats actually asked
// (cap is the advertised ceiling — e.g. deep100 advertises 100 but only the 5 working seats
// can answer, so the response always reports asked + cap honestly).
// Fast is ALWAYS exactly 2 seats by the user's standing rule: Gemini 3.5 Flash-Lite +
// Qwen 3.8 27B (Qwen replaced the removed GPT-OSS 120B on 2026-12-06).
const FAST_MODELS = WORKING.filter(m => m.id === "gemini:gemini-3.5-flash-lite" || m.id === "groq:qwen/qwen3.8-27b");
export const LEVELS = {
  fast:    { label: "سريع",       cap: 2,   budgetSec: 60,  models: FAST_MODELS, maxTokens: 1200,  synthesis: false },
  compare: { label: "مقارنة",     cap: 3,   budgetSec: 90,  models: WORKING.slice(0, 3), maxTokens: 1200,  synthesis: false },
  expert:  { label: "خبراء",      cap: 7,   budgetSec: 120, models: WORKING.slice(0, 7), maxTokens: 1200, synthesis: true },
  deep100: { label: "تحقق شامل",  cap: 100, budgetSec: 100, models: WORKING.slice(0, 100), maxTokens: 1200, synthesis: true },
  deep300: { label: "تحقق موسّع", cap: 300, budgetSec: 220, models: WORKING.slice(0, 300), maxTokens: 1200, synthesis: true }
};

// Vision-read (transcription only): extract ALL text in the image verbatim, in Arabic,
// preserving chemical formulas and numbers exactly. Do NOT solve, do NOT add or invent
// anything. If no readable text, the model is told to say so honestly.
export const VISION_READ_MODEL = "gemini:gemini-3.5-flash-lite";
export const VISION_READ_PROMPT = "اقرأ كل النص اللي في الصورة دي حرفيًا وانقله زي ما هو بالظبط، بالعربي. حافظ على الصيغ الكيميائية والأرقام والمعادلات زي ما هي من غير أي تغيير. متحلّش السؤال، ومتضيفش أي شرح أو أي كلام من عندك، ومتخترعش أي نص مش موجود في الصورة. لو مفيش نص واضح ومقروء في الصورة، قول بصراحة: «مفيش نص واضح في الصورة».";

export const IMAGE_ONLY_TEXT_ERROR = "النموذج ده نصي ومبيقرأش صور — جرّب نموذج Gemini";
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // ~4MB decoded

function systemFor(mode) {
  return SYSTEM_PROMPTS[mode] || SYSTEM_PROMPTS.default;
}

async function fetchTimeout(url, opts, ms = 20000) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal });
    return r;
  } finally { clearTimeout(to); }
}

async function askGroq(modelId, question, opts = {}) {
  if (opts.image) return { ok: false, error: IMAGE_ONLY_TEXT_ERROR };
  const key = process.env.GROQ_API_KEY;
  if (!key) return { ok: false, error: "مفتاح Groq مش متوصل على السيرفر دلوقتي." };
  const r = await fetchTimeout("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model: modelId,
      messages: [{ role: "system", content: systemFor(opts.mode) }, { role: "user", content: question }],
      temperature: 0.3, max_tokens: opts.maxTokens || 1200
    })
  }, 20000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: "Groq رجّع خطأ (" + r.status + ")." };
  const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!text) return { ok: false, error: "الموديل رجّع رد فاضي." };
  return { ok: true, answer: String(text).trim() };
}

// Low-level Gemini call with arbitrary content parts. Returns {ok, answer|error}.
// Never echoes upstream bodies — only a generic Arabic message + status code.
async function callGemini(modelId, parts, maxTokens) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { ok: false, error: "موديلات Gemini محتاجة مفتاح — لسه متركبش على السيرفر." };
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(modelId) + ":generateContent?key=" + encodeURIComponent(key);
  const r = await fetchTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens || 900 }
    })
  }, 20000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: "Gemini رجّع خطأ (" + r.status + ")." };
  const text = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts.map(p => p.text || "").join("");
  if (!text) return { ok: false, error: "الموديل رجّع رد فاضي." };
  return { ok: true, answer: String(text).trim() };
}

async function askGemini(modelId, question, opts = {}) {
  const parts = [];
  if (opts.image) {
    parts.push({ inlineData: { mimeType: opts.image.mime, data: opts.image.data } });
  }
  parts.push({ text: systemFor(opts.mode) + "\n\nالسؤال: " + question });
  return callGemini(modelId, parts, opts.maxTokens);
}

// Vision-read: transcribe an image with Gemini vision ONLY (no solving, no invention).
// image: {mime, data} base64. opts.model overrides the default read model.
// Text-only providers are rejected BEFORE any network call. Returns
// {ok, extractedText|error, model, ms}. Never falls back to anything else server-side.
export async function visionRead(image, opts = {}) {
  const t0 = Date.now();
  const modelRef = opts.model || VISION_READ_MODEL;
  const [provider, ...rest] = String(modelRef).split(":");
  const modelId = rest.join(":");
  if (!image || typeof image.mime !== "string" || typeof image.data !== "string") {
    return { ok: false, error: "ابعت صورة الأول عشان أقراها.", model: modelRef, ms: Date.now() - t0 };
  }
  if (provider !== "gemini" || !modelId) {
    return { ok: false, error: IMAGE_ONLY_TEXT_ERROR, model: modelRef, ms: Date.now() - t0 };
  }
  let out;
  try {
    out = await callGemini(modelId, [
      { inlineData: { mimeType: image.mime, data: image.data } },
      { text: VISION_READ_PROMPT }
    ], 1200);
  } catch (e) {
    out = { ok: false, error: "الطلب فشل (انقطع الاتصال أو الوقت خلص)." };
  }
  if (!out.ok) return { ...out, model: modelRef, ms: Date.now() - t0 };
  if (out.answer.includes("مفيش نص واضح")) {
    return { ok: false, error: "مفيش نص واضح في الصورة — جرّب صورة أوضح أو أقرب.", model: modelRef, ms: Date.now() - t0 };
  }
  return { ok: true, extractedText: out.answer, model: modelRef, ms: Date.now() - t0 };
}

async function askPollinations(modelId, question, opts = {}) {
  if (opts.image) return { ok: false, error: IMAGE_ONLY_TEXT_ERROR };
  const r = await fetchTimeout("https://text.pollinations.ai/" + encodeURIComponent(question) + "?model=" + encodeURIComponent(modelId), { headers: { Accept: "text/plain" } }, 20000);
  const t = await r.text();
  if (!r.ok) return { ok: false, error: "Pollinations مش متاح دلوقتي (حد الاستخدام المجاني خلص، جرّب تاني بعد شوية)." };
  if (!t || !t.trim()) return { ok: false, error: "الموديل رجّع رد فاضي." };
  return { ok: true, answer: t.trim() };
}

async function askHF(modelId, question, opts = {}) {
  if (opts.image) return { ok: false, error: IMAGE_ONLY_TEXT_ERROR };
  const key = process.env.HF_TOKEN;
  if (!key) return { ok: false, error: "نماذج Hugging Face محتاجة رصيد Inference — مش متاحة دلوقتي." };
  const r = await fetchTimeout("https://router.huggingface.co/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ model: modelId, messages: [{ role: "system", content: systemFor(opts.mode) }, { role: "user", content: question }], max_tokens: opts.maxTokens || 700 })
  }, 15000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: "Hugging Face مش متاح دلوقتي (" + r.status + ")." };
  const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!text) return { ok: false, error: "الموديل رجّع رد فاضي." };
  return { ok: true, answer: String(text).trim() };
}

// Ask one model. opts: { mode, maxTokens, image:{mime,data} }.
// Backward compatible: askModel(ref, question) behaves exactly as before.
export async function askModel(modelRef, question, opts = {}) {
  const t0 = Date.now();
  const [provider, ...rest] = String(modelRef).split(":");
  const modelId = rest.join(":");
  let out;
  try {
    if (provider === "groq") out = await askGroq(modelId, question, opts);
    else if (provider === "gemini") out = await askGemini(modelId, question, opts);
    else if (provider === "pollinations") out = await askPollinations(modelId, question, opts);
    else if (provider === "hf") out = await askHF(modelId, question, opts);
    else out = { ok: false, error: "مزود مش معروف." };
  } catch (e) {
    out = { ok: false, error: "الطلب فشل (انقطع الاتصال أو الوقت خلص)." };
  }
  return { ...out, model: modelRef, ms: Date.now() - t0 };
}

// Ask several models in parallel. One provider failing never blocks the others.
// Returns [{model, ok, answer|error, ms}] in the same order as `models`.
export async function askModelsParallel(models, question, opts = {}) {
  const settled = await Promise.allSettled(models.map(m => askModel(m, question, opts)));
  return settled.map((s, i) => {
    if (s.status === "fulfilled") return s.value;
    return { model: models[i], ok: false, error: "الطلب فشل (انقطع الاتصال أو الوقت خلص).", ms: 0 };
  });
}

// Extract the «الإجابة النهائية» line from a model answer, normalized for grouping:
// strips markdown emphasis/formatting, alef variants, and surrounding punctuation/space,
// so "ب" and "**ب**" (and "أ" vs "ا") group together. Returns "" when there is no such line.
export function extractFinalAnswer(text) {
  if (typeof text !== "string") return "";
  const lines = text.split(/\r?\n/);
  let raw = "";
  for (const line of lines) {
    const idx = line.indexOf("الإجابة النهائية");
    if (idx === -1) continue;
    const after = line.slice(idx + "الإجابة النهائية".length);
    raw = after.replace(/^[:：\-–—\s]*/, "");
    break;
  }
  if (!raw) return "";
  return raw
    .replace(/[*_`~#]+/g, "")          // strip markdown emphasis: **ب** -> ب
    .replace(/[«»"']/g, "")
    .replace(/[أإآٱ]/g, "ا")            // normalize alef variants
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[\s.،,;:!؟?]+$/g, "")     // trailing punctuation/space
    .replace(/^[\s.،,;:!؟?]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Build the synthesis prompt from the ACTUAL successful responses (verbatim).
// The synthesis model must compare them, flag agreement/contradiction, explain
// uncertainty, and produce ONE final answer — never majority-trust, never fabricated.
export function buildSynthesisPrompt(question, responses) {
  const blocks = responses.map((r, i) => {
    const name = r.model || ("موديل " + (i + 1));
    return "### رد " + name + ":\n" + r.answer;
  }).join("\n\n");
  return "أنت محكّم خبير في كل مواد تالتة ثانوي المصري 2027. قدامك سؤال وردود نماذج ذكاء اصطناعي عليه. " +
    "قارن الردود دي ببعضها بصراحة: اتفقوا على إيه؟ واختلفوا في إيه؟ ولو فيه تناقض وضّحه. " +
    "وراجع المصطلحات بعناية: لو رد خلط بين الاسم الشائع والاسم النظامي (IUPAC)، أو كرّر مصطلح ونسي مصطلح تاني، أو عرّف مصطلح تعريف غلط، وضّح الغلط ده بالظبط. " +
    "ولو السؤال عن تعريف مصطلح والردود متناقضة فيه، اكتب بوضوح إيه المؤكد وإيه المتنازع عليه، ومتختارش طرف على حساب التاني. " +
    "متعتمدش على رأي الأغلبية لوحدها — راجع كل رد على أساس منهج تالتة ثانوي 2027 بس، ولو مش متأكد قول «مش متأكد» بصراحة. " +
    "طلّع إجابة نهائية واحدة موحّدة، واشرح ليه اخترتها، ولو الإجابة محل خلاف قول كده بوضوح ومتقدمهاش على إنها محسومة.\n\n" +
    "السؤال:\n" + question + "\n\n" + blocks + "\n\n" +
    "في آخر ردك لازم تكتب سطر منفصل بالشكل ده بالظبط: «الإجابة النهائية: ...» وتحط فيه الإجابة المختصرة بس.";
}

// Synthesize the successful responses into ONE final answer using a REAL model.
// Model choice: prefer gemini:gemini-3.5-flash-lite; fall back to groq:qwen/qwen3.8-27b,
// then any other working model. When there is a single response, its model is skipped
// (synthesizing your own answer adds nothing). Tries candidates in order until one answers.
// A synthesis failure never hides the individual responses — caller keeps `results`.
export async function synthesize(question, responses, opts = {}) {
  const okResponses = (responses || []).filter(r => r && r.ok && typeof r.answer === "string" && r.answer.trim());
  if (okResponses.length === 0) return { ok: false, error: "مفيش ردود ناجحة عشان تتلخّص." };
  const soleModel = okResponses.length === 1 ? okResponses[0].model : null;
  const preferred = ["gemini:gemini-3.5-flash-lite", "groq:qwen/qwen3.8-27b"];
  const candidates = [
    ...preferred.filter(id => id !== soleModel),
    ...WORKING.map(m => m.id).filter(id => id !== soleModel && !preferred.includes(id))
  ];
  const prompt = buildSynthesisPrompt(question, okResponses);
  let lastError = "التلخيص فشل — بس الردود الفردية موجودة تحت.";
  for (const candidate of candidates) {
    const out = await askModel(candidate, prompt, { mode: "default", maxTokens: 1200 });
    if (out.ok) return { ok: true, answer: out.answer, model: candidate, ms: out.ms };
    lastError = out.error || lastError;
  }
  return { ok: false, error: lastError };
}

// Exam-generator validation: every generated question must have exactly 4 choices
// and its correct answer must be among its choices. Returns only the valid ones.
export function validateExamQuestions(questions) {
  if (!Array.isArray(questions)) return [];
  return questions.filter(q => {
    if (!q || typeof q !== "object") return false;
    if (typeof q.question !== "string" || !q.question.trim()) return false;
    if (!Array.isArray(q.choices) || q.choices.length !== 4) return false;
    if (!q.choices.every(c => typeof c === "string" && c.trim())) return false;
    const a = q.answer;
    if (typeof a === "number") return Number.isInteger(a) && a >= 0 && a < 4;
    if (typeof a === "string") return q.choices.includes(a);
    return false;
  });
}

export function workingModels() {
  // Pool = the 5 seats probed live (2 Gemini + 3 Groq). Keys are read from env at call time.
  return WORKING;
}
