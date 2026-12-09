/* تحليل الأسئلة اللي بترجع جوه رد المساعد (JSON) والتحقق منها قبل العرض.
   الدوال دي نقية (من غير DOM) عشان تتختبر لوحدها، وبترجع نفس الشكل دايمًا. */
(function (root) {
  "use strict";

function normChoice(s) {
  return String(s || "")
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[\s\u00A0]+/g, " ")
    .trim().toLowerCase();
}

/* بيلمّ أي JSON في الرد: بلوكات ```json، أو أي كائن/مصفوفة متوازنة */
function balancedBlocks(t) {
  const out = [];
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch !== "[" && ch !== "{") continue;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < t.length; j++) {
      const c = t[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") {
        depth--;
        if (depth === 0) { out.push(t.slice(i, j + 1)); i = j; break; }
      }
    }
  }
  return out;
}

function jsonCandidates(text) {
  const t = String(text || "");
  const out = [];
  const fence = /```[ \t]*(?:json|JSON)?[ \t]*\r?\n?([\s\S]*?)```/g;
  let m;
  while ((m = fence.exec(t))) {
    const body = String(m[1] || "").trim();
    if (/[\[{]/.test(body)) out.push(body);
  }
  balancedBlocks(t).forEach(b => { if (out.indexOf(b) < 0) out.push(b); });
  return out;
}

function normalizeGenQuestion(x) {
  if (!x || typeof x !== "object") return null;
  const qText = [x.question, x.q, x.text, x.stem].find(v => typeof v === "string" && v.trim());
  let choices = x.choices || x.options || x.c || x.answers;
  if (!Array.isArray(choices)) return null;
  choices = choices.map(c => (typeof c === "string" ? c : (c && typeof c.text === "string" ? c.text : ""))).map(c => c.trim());
  const ans = (x.answer !== undefined ? x.answer : (x.correct !== undefined ? x.correct : x.answerIndex));
  let correct = -1;
  if (typeof ans === "number" && Number.isInteger(ans) && ans >= 0 && ans < choices.length) correct = ans;
  else if (typeof ans === "string") {
    const n = normChoice(ans);
    const i = choices.findIndex(c => normChoice(c) === n);
    if (i >= 0) correct = i;
    else {
      const bare = ans.trim().replace(/^[أ-ي]\s*[\)\.\-]\s*/, "");
      const j = choices.findIndex(c => normChoice(c) === normChoice(bare));
      if (j >= 0) correct = j;
    }
  }
  const explanation = [x.explanation, x.why, x.reason].find(v => typeof v === "string" && v.trim()) || "";
  return { q: qText ? qText.trim() : "", choices, correct, explanation: String(explanation).trim() };
}

/* التحقق قبل العرض: ٣ اختيارات مختلفة على الأقل، مفيش تكرار، والإجابة من ضمن الاختيارات */
function checkGenQuestion(g) {
  if (!g.q) return "السؤال فاضي";
  if (!Array.isArray(g.choices) || g.choices.length < 3) return "أقل من ٣ اختيارات";
  if (g.choices.some(c => !c)) return "اختيار فاضي";
  const seen = {};
  for (const c of g.choices) {
    const k = normChoice(c);
    if (seen[k]) return "اختيارات مكررة";
    seen[k] = 1;
  }
  if (!(g.correct >= 0 && g.correct < g.choices.length)) return "الإجابة الصح مش من ضمن الاختيارات";
  return "";
}

function extractGenQuestions(answerText) {
  const out = { valid: [], dropped: 0, sawJson: false };
  const cands = jsonCandidates(answerText);
  if (!cands.length) {
    out.sawJson = /"(question|choices|answer|correct)"\s*:/.test(String(answerText || ""));
    return out;
  }
  const items = [];
  for (const c of cands) {
    let parsed;
    try { parsed = JSON.parse(c); } catch { continue; }
    if (Array.isArray(parsed)) parsed.forEach(x => items.push(x));
    else if (parsed && typeof parsed === "object") {
      const inner = parsed.questions || parsed.items || parsed.exam;
      if (Array.isArray(inner)) inner.forEach(x => items.push(x));
      else items.push(parsed);
    }
  }
  if (!items.length) {
    // فيه JSON في الرد بس مش سليم — لازم نتصرف (مش نعرضه خام)
    out.sawJson = /"(question|choices|answer|correct)"\s*:/.test(String(answerText || ""));
    return out;
  }
  out.sawJson = true;
  items.forEach(x => {
    const g = normalizeGenQuestion(x);
    if (g && !checkGenQuestion(g)) out.valid.push(g);
    else out.dropped++;
  });
  return out;
}

/* نشيل بلوكات الأسئلة من نص الرد عشان ميتعرضش JSON خام */
function stripQuestionJson(text) {
  let t = String(text || "");
  t = t.replace(/```[ \t]*(?:json|JSON)?[ \t]*\r?\n?[\s\S]*?```/g, m => (/"(question|q|choices)"\s*:/.test(m) ? "" : m));
  t = t.replace(/\[[\s\S]*\]/g, m => (/"(question|q|choices)"\s*:/.test(m) ? "" : m));
  t = t.replace(/\{[\s\S]*?\}/g, m => (/"(question|q|choices)"\s*:/.test(m) ? "" : m));
  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}


  var api = {
    normChoice: normChoice,
    jsonCandidates: jsonCandidates,
    normalizeGenQuestion: normalizeGenQuestion,
    checkGenQuestion: checkGenQuestion,
    extractGenQuestions: extractGenQuestions,
    stripQuestionJson: stripQuestionJson
  };
  root.NibrasQParse = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
