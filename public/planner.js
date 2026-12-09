/* «أذاكر إيه دلوقتي؟» — ترتيب موضوعات المنهج حسب الضعف + قرب الامتحان + الأساس
   لموضوع تاني، واقتراح خطوة واحدة قصيرة (٢٥ دقيقة). كل الحساب في المتصفح بس. */
(function (root) {
  "use strict";

  var MIN_STEP = 25;

  // مين أساس لمين: الموضوع اللي على الشمال أساس للمواضيع اللي على اليمين
  // مفيش ترتيب مكتوب بالإيد: الترتيب كله بيتحسب من ضعفك ومن الفهرس
  var PREREQ = {};

  function clamp01(n) { return Math.max(0, Math.min(1, Number(n) || 0)); }

  function daysBetween(a, b) {
    var d1 = a instanceof Date ? a.getTime() : new Date(a).getTime();
    var d2 = b instanceof Date ? b.getTime() : new Date(b).getTime();
    if (isNaN(d1) || isNaN(d2)) return 0;
    return Math.max(0, Math.round((d2 - d1) / 86400000));
  }

  /* دقة كل موضوع من محاولات الامتحانات */
  function accuracyByTopic(attempts, now) {
    var out = {};
    (Array.isArray(attempts) ? attempts : []).forEach(function (a) {
      var when = a && a.date ? new Date(a.date) : (a && a.ts ? new Date(a.ts) : null);
      var ts = when && !isNaN(when.getTime()) ? when.getTime() : (now ? new Date(now).getTime() : Date.now());
      (a && Array.isArray(a.topics) ? a.topics : []).forEach(function (t) {
        if (!t || !t.topic) return;
        var rec = out[t.topic] || (out[t.topic] = { right: 0, total: 0, last: 0 });
        rec.total += 1;
        if (t.state === "correct") rec.right += 1;
        if (ts > rec.last) rec.last = ts;
      });
    });
    return out;
  }

  /* كل المواضيع اللي عندنا عنها أي معلومة: من الأسئلة + من المحاولات */
  function topicsOf(questions, attempts) {
    var set = {};
    (Array.isArray(questions) ? questions : []).forEach(function (q) {
      if (q && q.topic) set[q.topic] = (set[q.topic] || 0) + 1;
    });
    (Array.isArray(attempts) ? attempts : []).forEach(function (a) {
      (a && Array.isArray(a.topics) ? a.topics : []).forEach(function (t) {
        if (t && t.topic && !set[t.topic]) set[t.topic] = 0;
      });
    });
    return set;
  }

  function examUrgency(examDate, now) {
    if (!examDate) return 0.35;
    var left = daysBetween(now || new Date(), examDate);
    if (left <= 0) return 1;
    return clamp01(1 - left / 21);
  }

  /* ترتيب الموضوعات: أعلى score = أولى بالمذاكرة */
  function rank(input) {
    input = input || {};
    var now = input.now || new Date();
    var attempts = input.attempts || [];
    var acc = accuracyByTopic(attempts, now);
    var topics = topicsOf(input.questions, attempts);
    var prereq = input.prereq || PREREQ;
    var urgency = examUrgency(input.examDate, now);

    var rows = Object.keys(topics).map(function (topic) {
      var rec = acc[topic];
      var hasData = !!(rec && rec.total > 0);
      var accuracy = hasData ? rec.right / rec.total : null;
      // تنعيم لابلاس: سؤال واحد غلط مايبقاش «٠٪ ضعف مؤكد» — النتيجة بتقرب من
      // النص كل ما الدليل أقل، والعرض للمستخدم بيفضل الدقة الحقيقية.
      var smoothed = hasData ? (rec.right + 1) / (rec.total + 2) : null;
      // موضوع لسه ماتلمسش = مجهول مش «بايت»: نص ضعف بس ومن غير مكافأة قدام،
      // عشان الموضوع اللي غلطت فيه قريب يطلع قبله.
      var weakness = hasData ? clamp01(1 - smoothed) : 0.5;
      var daysSince = hasData ? daysBetween(rec.last, now) : 0;
      var stale = hasData ? clamp01(daysSince / 21) : 0.35;
      var isFoundation = Object.keys(prereq).some(function (k) {
        return k === topic && prereq[k].length > 0;
      });
      var score = 0.45 * weakness + 0.25 * stale + 0.15 * (isFoundation ? 1 : 0) + 0.15 * urgency;
      return {
        topic: topic,
        score: Math.round(score * 1000) / 1000,
        accuracy: accuracy === null ? null : Math.round(accuracy * 1000) / 10,
        answered: hasData ? rec.total : 0,
        daysSince: daysSince,
        isFoundation: isFoundation,
        questionCount: topics[topic] || 0,
        reasons: reasonsFor({ topic: topic, answered: hasData ? rec.total : 0, weakness: weakness, stale: stale, daysSince: daysSince, isFoundation: isFoundation, urgency: urgency, accuracy: accuracy, hasData: hasData, examDate: input.examDate, now: now })
      };
    });

    rows.sort(function (a, b) { return b.score - a.score || a.topic.localeCompare(b.topic); });
    return rows;
  }

  function reasonsFor(r) {
    var out = [];
    if (r.hasData && r.accuracy !== null && r.accuracy < 60) {
      out.push("دقتك في «" + r.topic + "» " + r.accuracy + "% — من أضعف مواضيعك");
    } else if (!r.hasData) {
      out.push("لسه مفيش بيانات عن «" + r.topic + "» — محتاج تجربه");
    }
    if (r.hasData && r.answered <= 1) out.push("بناءً على سؤال واحد بس لحد دلوقتي — محتاج تأكيد");
    if (r.daysSince >= 14) out.push("بقالك " + r.daysSince + " يوم مالمستش «" + r.topic + "»");
    if (r.isFoundation) out.push("«" + r.topic + "» أساس لمواضيع تانية، فتحسينه بيسهّل اللي بعده");
    if (r.examDate) {
      var left = daysBetween(r.now, r.examDate);
      if (left >= 0) out.push(left === 0 ? "امتحانك النهاردة" : "فاضل " + left + " يوم على امتحانك");
    }
    return out.slice(0, 3);
  }

  /* الخطوة الواحدة: موضوع واحد + ٢٥ دقيقة + مهام محددة */
  function recommend(input) {
    input = input || {};
    var rows = rank(input);
    if (!rows.length) {
      return { empty: true, topic: "", minutes: MIN_STEP, steps: [], reasons: ["مفيش موضوعات كفاية لسه — ابدأ بامتحان صغير وأنا أرتّب لك."], alternatives: [] };
    }
    var top = rows[0];
    var steps = [
      "٥ دقايق: افتح ملخص «" + top.topic + "» وراجع القاعدة الأساسية",
      "١٥ دقيقة: حل " + Math.max(3, Math.min(8, top.questionCount || 5)) + " أسئلة على «" + top.topic + "» من بنك الأسئلة",
      "٥ دقايق: راجع غلطاتك في دفتر الأخطاء وسجّل السبب"
    ];
    return {
      empty: false,
      topic: top.topic,
      minutes: MIN_STEP,
      score: top.score,
      reasons: top.reasons.length ? top.reasons : ["ده أقرب موضوع للي محتاج شغل دلوقتي"],
      steps: steps,
      alternatives: rows.slice(1, 4).map(function (r) { return { topic: r.topic, score: r.score, accuracy: r.accuracy }; })
    };
  }

  root.NibrasPlanner = {
    PREREQ: PREREQ,
    MIN_STEP: MIN_STEP,
    rank: rank,
    recommend: recommend,
    accuracyByTopic: accuracyByTopic,
    examUrgency: examUrgency,
    daysBetween: daysBetween
  };
})(typeof window !== "undefined" ? window : globalThis);
