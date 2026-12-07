// NEBRAS — تطبيع بيانات الامتحانات على جهاز الطالب (مشترك بين المتصفح والاختبارات).
// Loaded as a classic <script> before app.js (sets window.NebrasGrading),
// and importable from Node tests (sets globalThis.NebrasGrading).
//
// The bug this fixes: attempts were saved with `wrong` as a NUMBER (count)
// while other code treated `wrong` as an ARRAY of ids — `(5 || []).forEach`
// throws, and it only crashed when wrong > 0. From now on ONE shape per field:
//   *Count fields end in "Count": correctCount, wrongCount, unansweredCount.
//   *Array fields end in "Ids": correctIds, wrongIds, unansweredIds.
//   A count is NEVER named like an array anywhere in the new code.
//
// normalizeAttempt() migrates old saved attempts on read (never wipes
// localStorage): legacy `wrong: <number>` becomes wrongCount, legacy
// `correct/total/blank/percent/durationSec/date` map to the canonical names,
// missing id-arrays become [] (flagged via wrongIdsComplete), and the
// invariant correctCount + wrongCount + unansweredCount === totalQuestions
// is re-established from the most trustworthy values. Garbage that cannot
// be repaired returns null and is dropped — the student's answers are never
// silently rewritten, only repaired or dropped when unusable.
(function (factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.NebrasGrading = api;
})(function () {
  "use strict";

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function intIn(v, min, max, dflt) {
    var n = Number(v);
    if (!Number.isInteger(n)) return dflt;
    if (min !== undefined && n < min) return dflt;
    if (max !== undefined && n > max) return dflt;
    return n;
  }
  function str(v) { return typeof v === "string" && v ? v : null; }

  // Dedupe + validate a list of question ids. When validIds is null/undefined
  // or empty (bank not loaded yet), only numeric dedupe is applied.
  function validIdList(ids, validIds) {
    if (!Array.isArray(ids)) return [];
    var valid = null;
    if (Array.isArray(validIds) && validIds.length) valid = new Set(validIds);
    var seen = new Set(), out = [];
    for (var i = 0; i < ids.length; i++) {
      var raw = ids[i], id = null;
      if (typeof raw === "number" && Number.isInteger(raw)) id = raw;
      else if (typeof raw === "string" && raw.trim() !== "" && Number.isInteger(Number(raw))) id = Number(raw);
      if (id === null || seen.has(id)) continue;
      if (valid && !valid.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }

  var STATES = ["correct", "wrong", "blank"];

  // Canonical attempt. Returns null when the record is unusable.
  function normalizeAttempt(raw, validIds) {
    if (!isObj(raw)) return null;

    var total = intIn(raw.totalQuestions !== undefined ? raw.totalQuestions : raw.total, 1, 100000, null);
    var correct = intIn(raw.correctCount !== undefined ? raw.correctCount : raw.correct, 0, undefined, 0);
    // Legacy migration: old attempts stored `wrong` as a NUMBER (the count).
    var wrongCount = intIn(
      raw.wrongCount !== undefined ? raw.wrongCount
        : (typeof raw.wrong === "number" ? raw.wrong : undefined),
      0, undefined, null);
    var unanswered = intIn(
      raw.unansweredCount !== undefined ? raw.unansweredCount : raw.blank,
      0, undefined, null);

    var wrongIds = validIdList(raw.wrongIds, validIds);
    var correctIds = validIdList(raw.correctIds, validIds);
    var unansweredIds = validIdList(raw.unansweredIds, validIds);

    if (wrongCount === null) wrongCount = wrongIds.length;
    if (total === null) total = correct + wrongCount + (unanswered === null ? 0 : unanswered);
    if (total <= 0) return null; // nothing salvageable

    // Re-establish the invariant from the most trustworthy values (counts win
    // over id-arrays, which may be incomplete for old attempts).
    if (correct > total) correct = total;
    if (wrongCount > total - correct) wrongCount = total - correct;
    if (unanswered === null || correct + wrongCount + unanswered !== total) {
      unanswered = Math.max(0, total - correct - wrongCount);
    }

    var percentage = Math.round((correct / total) * 1000) / 10;
    var durationSeconds = intIn(
      raw.durationSeconds !== undefined ? raw.durationSeconds : raw.durationSec,
      0, undefined, 0);
    var date = str(raw.date) || str(raw.submittedAt);
    var topics = [];
    if (Array.isArray(raw.topics)) {
      topics = raw.topics.filter(isObj).map(function (t) {
        return { topic: String(t.topic || ""), state: STATES.indexOf(t.state) >= 0 ? t.state : "blank" };
      }).filter(function (t) { return t.topic; });
    }

    return {
      attemptId: str(raw.attemptId) || str(raw.id),
      examId: str(raw.examId),
      kind: typeof raw.kind === "string" && raw.kind ? raw.kind : "امتحان",
      date: date,
      submittedAt: str(raw.submittedAt) || date,
      status: "submitted",
      totalQuestions: total,
      total: total,
      answeredCount: correct + wrongCount,
      correctCount: correct,
      correct: correct,
      wrongCount: wrongCount,
      wrong: wrongCount,
      unansweredCount: unanswered,
      blank: unanswered,
      score: correct,
      maxScore: total,
      percentage: percentage,
      percent: percentage,
      durationSeconds: durationSeconds,
      durationSec: durationSeconds,
      wrongIds: wrongIds,
      correctIds: correctIds,
      unansweredIds: unansweredIds,
      // false when the stored id-array does not cover every wrong answer
      // (old attempt without wrongIds) — the mistakes exam then just skips
      // the unknown ones instead of crashing.
      wrongIdsComplete: wrongIds.length === wrongCount,
      topics: topics
    };
  }

  // Normalize a whole stored attempts list: drop garbage, dedupe by attemptId
  // (keep the latest entry for a duplicated id — idempotent re-submission).
  function normalizeAttempts(list, validIds) {
    if (!Array.isArray(list)) return [];
    var out = [], seenIds = new Set();
    for (var i = list.length - 1; i >= 0; i--) {
      var a = normalizeAttempt(list[i], validIds);
      if (!a) continue;
      if (a.attemptId) {
        if (seenIds.has(a.attemptId)) continue;
        seenIds.add(a.attemptId);
      }
      out.unshift(a);
    }
    return out;
  }

  // Add an attempt once. Returns { list, added } — added:false when an
  // attempt with the same attemptId is already stored (double-submit guard).
  function recordAttempt(list, attempt) {
    var clean = normalizeAttempts(Array.isArray(list) ? list : [], null);
    var a = normalizeAttempt(attempt, null);
    if (!a) return { list: clean, added: false };
    if (a.attemptId && clean.some(function (x) { return x.attemptId === a.attemptId; })) {
      return { list: clean, added: false };
    }
    clean.push(a);
    return { list: clean, added: true };
  }

  // Build a canonical attempt from a /api/score response. Returns null when
  // the response has no usable review (never store a half-result).
  function buildAttemptFromResult(res, meta) {
    if (!isObj(res) || !Array.isArray(res.review)) return null;
    meta = meta || {};
    var review = res.review.filter(isObj);
    if (!review.length) return null;
    function idsFrom(field, state) {
      var arr = validIdList(res[field], null);
      if (arr.length) return arr;
      return review.filter(function (x) { return x.state === state; })
        .map(function (x) { return x.id; })
        .filter(function (id) { return Number.isInteger(id); });
    }
    var wrongIds = idsFrom("wrongIds", "wrong");
    var correctIds = idsFrom("correctIds", "correct");
    var unansweredIds = idsFrom("unansweredIds", "blank");
    var total = intIn(res.totalQuestions !== undefined ? res.totalQuestions : res.total, 1, undefined, review.length);
    var correct = intIn(res.correctCount !== undefined ? res.correctCount : res.correct, 0, undefined, correctIds.length);
    var wrong = intIn(res.wrongCount !== undefined ? res.wrongCount : res.wrong, 0, undefined, wrongIds.length);
    var blank = intIn(res.unansweredCount !== undefined ? res.unansweredCount : res.blank, 0, undefined, unansweredIds.length);
    if (correct + wrong + blank !== total) {
      correct = correctIds.length;
      wrong = wrongIds.length;
      blank = Math.max(0, total - correct - wrong);
    }
    var topics = review.map(function (x) {
      return { topic: String(x.topic || ""), state: STATES.indexOf(x.state) >= 0 ? x.state : "blank" };
    }).filter(function (t) { return t.topic; });
    var date = str(meta.date) || new Date().toISOString();
    return normalizeAttempt({
      attemptId: str(res.attemptId) || str(meta.attemptId),
      examId: str(res.examId) || str(meta.examId),
      kind: meta.label || "امتحان",
      date: date,
      submittedAt: str(res.submittedAt) || date,
      totalQuestions: total,
      correctCount: correct,
      wrongCount: wrong,
      unansweredCount: blank,
      durationSeconds: intIn(res.durationSeconds !== undefined ? res.durationSeconds : res.durationSec, 0, undefined, 0),
      wrongIds: wrongIds,
      correctIds: correctIds,
      unansweredIds: unansweredIds,
      topics: topics
    }, null);
  }

  // Sanitize in-progress answers against the bank: drop answers for unknown
  // questions and values that are not integer choice indexes.
  function normalizeAnswers(answers, questions) {
    var out = {};
    if (!isObj(answers) || !Array.isArray(questions)) return out;
    var byId = {};
    questions.forEach(function (q) { byId[q.id] = q; });
    Object.keys(answers).forEach(function (k) {
      var id = Number(k);
      if (!Number.isInteger(id)) return;
      var q = byId[id];
      if (!q || !Array.isArray(q.choices)) return;
      var v = answers[k];
      if (typeof v !== "number" || !Number.isInteger(v)) return;
      if (v < 0 || v >= q.choices.length) return;
      out[id] = v;
    });
    return out;
  }

  // Validate a saved exam_progress record for resume. Returns null when the
  // record cannot be safely resumed (caller then clears it).
  function normalizeExamProgress(p, questions) {
    if (!isObj(p) || !Array.isArray(questions) || !questions.length) return null;
    var ids = validIdList(p.ids, questions.map(function (q) { return q.id; }));
    if (!ids.length) return null;
    var endAt = Number(p.endAt);
    if (!Number.isFinite(endAt) || endAt <= 0) return null;
    var startedAt = Number(p.startedAt);
    if (!Number.isFinite(startedAt) || startedAt <= 0) startedAt = Date.now();
    var idx = Number.isInteger(p.idx) ? Math.max(0, Math.min(p.idx, ids.length - 1)) : 0;
    var answers = normalizeAnswers(p.answers, questions);
    Object.keys(answers).forEach(function (k) {
      if (ids.indexOf(Number(k)) < 0) delete answers[k];
    });
    var marked = validIdList(p.marked, ids);
    return {
      attemptId: str(p.attemptId),
      examId: str(p.examId) || (typeof p.kind === "string" ? p.kind : null),
      kind: typeof p.kind === "string" && p.kind ? p.kind : "custom",
      label: typeof p.label === "string" && p.label ? p.label : "امتحان",
      ids: ids,
      answers: answers,
      idx: idx,
      marked: marked,
      endAt: endAt,
      startedAt: startedAt
    };
  }

  function makeAttemptId() {
    return "att-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  return {
    validIdList: validIdList,
    normalizeAttempt: normalizeAttempt,
    normalizeAttempts: normalizeAttempts,
    recordAttempt: recordAttempt,
    buildAttemptFromResult: buildAttemptFromResult,
    normalizeAnswers: normalizeAnswers,
    normalizeExamProgress: normalizeExamProgress,
    makeAttemptId: makeAttemptId
  };
});
