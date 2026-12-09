/* «صح بس بطيء» — توقيت كل سؤال، وتصنيف الإجابات اللي جت صح بس خدت وقت
   أكتر من اللازم، وتدريب سرعة قصير على نفس الموضوع. كله في المتصفح. */
(function (root) {
  "use strict";

  var SLOW_RATIO = 1.6;   // أبطأ من ١.٦ × الوقت المتوقع = بطيء
  var MIN_EXPECTED = 30;  // ثانية — أقل من كده مش بنحكم
  var MAX_EXPECTED = 120;

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  /* الوقت المتوقع لسؤال: طول نص السؤال + الاختيارات. الحساب مبني على إيقاع
     الامتحان الرسمي (٦٠ سؤال / ٩٠ دقيقة ≈ ٩٠ ثانية للسؤال). */
  function expectedSeconds(q) {
    var text = String((q && q.q) || "");
    var choices = Array.isArray(q && q.choices) ? q.choices.join(" ") : "";
    var chars = text.length + choices.length;
    return Math.round(clamp(18 + chars / 6, MIN_EXPECTED, MAX_EXPECTED));
  }

  function median(list) {
    var a = (Array.isArray(list) ? list : []).filter(function (n) { return typeof n === "number" && isFinite(n); }).sort(function (x, y) { return x - y; });
    if (!a.length) return 0;
    var mid = Math.floor(a.length / 2);
    return a.length % 2 ? a[mid] : Math.round((a[mid - 1] + a[mid]) / 2);
  }

  /* entries: [{id, sec, state, topic, q}] — بيرجّع تصنيف كامل */
  function classify(entries) {
    var list = (Array.isArray(entries) ? entries : []).filter(function (e) { return e && typeof e.sec === "number"; });
    var slowCorrect = [], fastCorrect = [], slowWrong = [], unknown = [];
    list.forEach(function (e) {
      var exp = expectedSeconds(e.q || {});
      var ratio = exp ? e.sec / exp : 0;
      var row = { id: e.id, topic: e.topic || "", sec: Math.round(e.sec), expected: exp, ratio: Math.round(ratio * 100) / 100, state: e.state };
      if (e.state === "correct") (ratio > SLOW_RATIO ? slowCorrect : fastCorrect).push(row);
      else if (e.state === "wrong") slowWrong.push(row);
      else unknown.push(row);
    });
    var answered = slowCorrect.length + fastCorrect.length;
    return {
      slowCorrect: slowCorrect,
      fastCorrect: fastCorrect,
      slowWrong: slowWrong,
      unanswered: unknown.length,
      answered: answered,
      medianSec: median(list.map(function (e) { return e.sec; })),
      slowShare: answered ? slowCorrect.length / answered : 0
    };
  }

  /* أكتر موضوع متكرر في الإجابات الصح البطيئة */
  function slowTopic(report) {
    var counts = {};
    ((report && report.slowCorrect) || []).forEach(function (r) {
      if (!r.topic) return;
      counts[r.topic] = (counts[r.topic] || 0) + 1;
    });
    var best = "", bestN = 0;
    Object.keys(counts).forEach(function (t) {
      if (counts[t] > bestN) { best = t; bestN = counts[t]; }
    });
    return best;
  }

  /* ٥ أسئلة من نفس الموضوع للتدريب. لو الموضوع فيه أقل من كده، بناخد اللي موجود. */
  function pickDrill(questions, topic, n, rand) {
    var pool = (Array.isArray(questions) ? questions : []).filter(function (q) { return q && q.topic === topic; });
    var r = typeof rand === "function" ? rand : Math.random;
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool.slice(0, Math.max(1, n || 5));
  }

  /* هدف الوقت في التدريب: أسرع من المتوقع بـ٢٠٪ */
  function targetSeconds(q) {
    return Math.max(20, Math.round(expectedSeconds(q) * 0.8));
  }

  root.NibrasFluency = {
    SLOW_RATIO: SLOW_RATIO,
    expectedSeconds: expectedSeconds,
    classify: classify,
    slowTopic: slowTopic,
    pickDrill: pickDrill,
    targetSeconds: targetSeconds,
    median: median
  };
})(typeof window !== "undefined" ? window : globalThis);
