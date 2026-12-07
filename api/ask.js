import {
  askModel,
  askModelsParallel,
  synthesize,
  visionRead,
  validateExamQuestions,
  WORKING,
  WORKING_IDS,
  LEVELS,
  MODES,
  IMAGE_ONLY_TEXT_ERROR,
  MAX_IMAGE_BYTES
} from "./_providers.js";

const MAX_QUESTION = 3000;

function parseBody(req) {
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  return body && typeof body === "object" ? body : {};
}

// Validate an image payload {mime, data}. Returns {ok, image?} or {ok:false, error}.
function validateImage(image) {
  if (image === undefined || image === null) return { ok: true, image: null };
  if (typeof image !== "object" || typeof image.mime !== "string" || typeof image.data !== "string") {
    return { ok: false, error: "الصورة مش مظبوطة — ابعت صورة بصيغة صحيحة." };
  }
  if (!image.mime.toLowerCase().startsWith("image/")) {
    return { ok: false, error: "الملف ده مش صورة — ابعت صورة بس." };
  }
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(image.data)) {
    return { ok: false, error: "بيانات الصورة مش مظبوطة." };
  }
  const decodedBytes = Math.floor(image.data.replace(/[\r\n]/g, "").length * 3 / 4);
  if (decodedBytes > MAX_IMAGE_BYTES) {
    return { ok: false, error: "الصورة كبيرة أوي — لازم تكون أقل من 4 ميجا." };
  }
  return { ok: true, image: { mime: image.mime, data: image.data } };
}

// Examgen: pull the JSON array out of a model's answer and keep only valid questions.
// Returns {questions, valid} — valid=false when nothing usable came back.
function extractExamQuestions(answer) {
  const start = answer.indexOf("[");
  const end = answer.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return { questions: [], valid: false };
  let parsed;
  try { parsed = JSON.parse(answer.slice(start, end + 1)); } catch { return { questions: [], valid: false }; }
  const questions = validateExamQuestions(parsed);
  return { questions, valid: questions.length > 0 };
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST بس." });
  const body = parseBody(req);

  const question = body && typeof body.question === "string" ? body.question.trim() : "";

  // ---- Vision-read path: transcription only, Gemini vision only ----
  // POST {mode:"image", image:{mime, data}, readOnly:true}
  // → {ok:true, mode:"vision-read", extractedText, model, ms}
  // No server-side fallback: if Gemini is unavailable the client falls back
  // to Tesseract and labels it as such.
  if (body && body.mode === "image" && body.readOnly === true) {
    if (!body.image) return res.status(400).json({ ok: false, error: "ابعت صورة عشان أقراها." });
    const img = validateImage(body.image);
    if (!img.ok) return res.status(400).json({ ok: false, error: img.error });
    let modelRef = "gemini:gemini-3.5-flash-lite";
    if (typeof body.model === "string" && body.model) {
      if (body.model.startsWith("groq:")) {
        return res.status(400).json({ ok: false, error: IMAGE_ONLY_TEXT_ERROR });
      }
      if (!body.model.startsWith("gemini:")) {
        return res.status(400).json({ ok: false, error: "موديل مش معروف أو مش شغال في المساعد: " + body.model + " — قراءة الصور بتتم بنموذج Gemini بس." });
      }
      modelRef = body.model;
    }
    const out = await visionRead(img.image, { model: modelRef });
    if (!out.ok) return res.status(200).json({ ok: false, error: out.error, model: out.model, ms: out.ms });
    return res.status(200).json({ ok: true, mode: "vision-read", extractedText: out.extractedText, model: out.model, ms: out.ms });
  }

  // ---- Single-model path (existing behavior, kept backward compatible) ----
  if (body && typeof body.model === "string" && body.model) {
    if (!question) return res.status(400).json({ ok: false, error: "ناقص الموديل أو السؤال." });
    if (!WORKING_IDS.has(body.model)) {
      return res.status(400).json({ ok: false, error: "موديل مش معروف أو مش شغال في المساعد: " + body.model + " — اختار من الموديلات الشغالة بس." });
    }
    if (question.length > MAX_QUESTION) return res.status(400).json({ ok: false, error: "السؤال طويل أوي — اختصره شوية." });
    const mode = typeof body.mode === "string" && MODES.includes(body.mode) ? body.mode : "default";
    const img = validateImage(body.image);
    if (!img.ok) return res.status(400).json({ ok: false, error: img.error });
    const out = await askModel(body.model, question, { mode, image: img.image || undefined });
    return res.status(200).json(out);
  }

  // ---- Multi-model path ----
  const hasModels = Array.isArray(body.models);
  const hasLevel = typeof body.level === "string" && body.level;
  if (!hasModels && !hasLevel) {
    return res.status(400).json({ ok: false, error: "حدّد موديل أو مستوى (سريع / مقارنة / خبراء / تحقق شامل / تحقق موسّع)." });
  }
  if (question.length > MAX_QUESTION) return res.status(400).json({ ok: false, error: "السؤال طويل أوي — اختصره شوية." });

  const mode = typeof body.mode === "string" ? body.mode : "default";
  if (!MODES.includes(mode)) {
    return res.status(400).json({ ok: false, error: "الوضع ده مش معروف — اختار وضع من القايمة." });
  }
  const levelName = hasLevel ? body.level : null;
  if (levelName && !LEVELS[levelName]) {
    return res.status(400).json({ ok: false, error: "المستوى ده مش معروف." });
  }
  const levelCfg = levelName ? LEVELS[levelName] : null;

  const img = validateImage(body.image);
  if (!img.ok) return res.status(400).json({ ok: false, error: img.error });
  if (mode === "image" && !img.image) {
    return res.status(400).json({ ok: false, error: "وضع الصور محتاج صورة مع السؤال — ابعت صورة." });
  }
  // In image mode the photo itself is the question, so typed text is optional.
  if (!question && !(mode === "image" && img.image)) {
    return res.status(400).json({ ok: false, error: "اكتب السؤال الأول." });
  }

  // Resolve the model list: explicit list wins; otherwise the level's working seats.
  let models;
  if (hasModels) {
    if (body.models.length === 0) {
      return res.status(400).json({ ok: false, error: "قايمة الموديلات فاضية." });
    }
    const unknown = body.models.find(m => typeof m !== "string" || !WORKING_IDS.has(m));
    if (unknown !== undefined) {
      return res.status(400).json({ ok: false, error: "موديل مش معروف أو مش شغال في المساعد: " + String(unknown) + " — اختار من الموديلات الشغالة بس." });
    }
    models = [...new Set(body.models)];
  } else {
    models = levelCfg.models.map(m => m.id);
  }

  const maxTokens = levelCfg ? levelCfg.maxTokens : 900;
  const cap = levelCfg ? levelCfg.cap : models.length;
  const wantSynthesis = typeof body.synthesis === "boolean"
    ? body.synthesis
    : (levelCfg ? levelCfg.synthesis : models.length >= 2);

  const t0 = Date.now();

  // Image mode (read+solve): vision-read the photo FIRST with Gemini, then solve
  // using the extracted text — so even text-only models can solve from what was read.
  // If the read fails but the user typed a question, still solve from the typed
  // question and report the vision failure; if there is no typed question, fail honestly.
  let extractedText = null;
  let visionError = null;
  let solveQuestion = question;
  let solveImage = img.image;
  if (mode === "image" && img.image) {
    const read = await visionRead(img.image);
    if (read.ok) {
      extractedText = read.extractedText;
      solveQuestion = (question ? question + "\n\n" : "اقرأ السؤال اللي في الصورة وحلّه.\n\n") +
        "النص اللي اتقرا من الصورة:\n" + extractedText;
      solveImage = null; // image already consumed by the read step; solve from text
    } else {
      visionError = read.error;
      solveImage = null; // unread image must not block text models from solving the typed question
      if (!question) {
        return res.status(200).json({ ok: false, error: read.error, mode: "vision-read", extractedText: null, model: read.model, ms: read.ms });
      }
    }
  }

  let results = await askModelsParallel(models, solveQuestion, { mode, maxTokens, image: solveImage || undefined });

  // Examgen: reject invalid generated questions before returning.
  if (mode === "examgen") {
    results = results.map(r => {
      if (!r.ok) return r;
      const { questions, valid } = extractExamQuestions(r.answer);
      if (!valid) return { model: r.model, ok: false, error: "الموديل رجّع أسئلة مش مظبوطة — جرّب تاني.", ms: r.ms };
      return { model: r.model, ok: true, answer: JSON.stringify(questions), ms: r.ms };
    });
  }

  let synthesis = null;
  if (wantSynthesis) {
    const okResponses = results.filter(r => r.ok);
    if (okResponses.length >= 1) {
      synthesis = await synthesize(question, okResponses, { mode });
    }
  }

  return res.status(200).json({
    ok: true,
    mode: "parallel",
    level: levelName,
    asked: models.length,
    cap,
    elapsedSec: Math.round((Date.now() - t0) / 100) / 10,
    results,
    synthesis,
    ...(mode === "image" ? { extractedText, visionError } : {})
  });
}
