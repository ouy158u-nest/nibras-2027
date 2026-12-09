/* بحث أساسي جوه كل مادة: بيدوّر في كل اللي يخص المادة دي بس —
   ملخصات وملفات المكتبة، أسئلة البنك اللي تخص المادة، والملف اللي الطالب رفعه.
   نفس تطبيع البحث العربي بتاع تبويب الملخصات (همزات/تاء مربوطة/تشكيل). */
(function () {
  var TOPIC_HINTS = {
    "كيمياء": ["كيمياء", "التحليل الكيميائي", "العناصر الانتقالية", "الاتزان", "الكهربية", "العضوية"],
    "فيزياء": ["فيزياء", "كهربية", "حرارة", "ضوء", "حركة"],
    "أحياء": ["أحياء", "خلية", "وراثة", "انقسام"],
    "جيولوجيا": ["جيولوجيا", "صخور", "زلازل"],
    "رياضيات بحتة": ["رياضيات", "تفاضل", "تكامل", "جبر", "هندسة"],
    "رياضيات تطبيقية": ["رياضيات", "ميكانيكا", "استاتيكا", "ديناميكا"],
    "لغة عربية": ["عربية", "نحو", "بلاغة", "أدب", "قراءة"],
    "لغة إنجليزية": ["إنجليزية", "english"],
    "لغة أجنبية ثانية": ["فرنساوي", "ألماني", "إيطالي", "إسباني"],
    "تاريخ": ["تاريخ"], "جغرافيا": ["جغرافيا"], "علم نفس واجتماع": ["نفس", "اجتماع"], "فلسفة ومنطق": ["فلسفة", "منطق"]
  };

  function norm(t) {
    var S = window.NibrasSummaries;
    if (S && typeof S.norm === "function") return S.norm(t);
    return String(t == null ? "" : t).replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
      .toLowerCase().replace(/\s+/g, " ").trim();
  }

  function words(q) { return norm(q).split(" ").filter(function (w) { return w.length >= 2; }); }
  function hits(hay, ws) {
    var h = norm(hay);
    return ws.every(function (w) { return h.indexOf(w) !== -1; });
  }

  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function summaryHits(subject, ws) {
    var S = window.NibrasSummaries;
    if (!S || typeof S.items !== "function") return [];
    var sub = norm(subject);
    return S.items().filter(function (x) {
      if (norm(x.subject) !== sub) return false;
      if (!ws.length) return true;
      return hits([x.title, x.subject, x.kind, x.source, x.text].join(" "), ws);
    }).map(function (x) {
      return {
        kind: "ملف في المكتبة", title: x.title,
        meta: [x.subject, x.branch, S.monthLabel(x.addedAt), x.kind].filter(Boolean).join(" · "),
        snippet: String(x.text || "").slice(0, 140),
        action: x.file ? { type: "link", href: x.file } : { type: "tab", tab: "summaries", label: "افتح قسم الملخصات" }
      };
    });
  }

  function bankHits(subject, ws) {
    // app.js بيعرّف QUESTIONS بـlet على نطاق السكربت (مش على window)، فالقراءة بالاسم
    var Q = (typeof QUESTIONS !== "undefined" && Array.isArray(QUESTIONS)) ? QUESTIONS
      : (Array.isArray(window.QUESTIONS) ? window.QUESTIONS : []);
    var hints = (TOPIC_HINTS[subject] || [subject]).map(norm);
    var bankSubject = norm(window.BANK_SUBJECT || "");
    var ownedByBank = !!bankSubject && norm(subject) === bankSubject;
    return Q.filter(function (x) {
      var topic = norm(x.topic || "");
      var owned = ownedByBank || hints.some(function (h) { return topic.indexOf(h) !== -1; });
      if (!owned) return false;
      if (!ws.length) return true;
      return hits([x.q, x.topic, (x.choices || []).join(" ")].join(" "), ws);
    }).slice(0, 25).map(function (x) {
      return {
        kind: "سؤال في البنك", title: "س" + x.id + " — " + (x.topic || ""),
        meta: (x.type || "") + (x.page ? " · ص " + x.page + " من الملف" : ""),
        snippet: String(x.q || "").slice(0, 140),
        action: { type: "tab", tab: "bank", label: "افتح بنك الأسئلة" }
      };
    });
  }

  function myFileText() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && /lib_text$/.test(k)) { var v = localStorage.getItem(k); if (v) return v; }
      }
    } catch (e) {}
    return "";
  }

  function fileHits(subject, ws) {
    if (!ws.length) return [];
    var text = myFileText();
    if (!text || !hits(text, ws)) return [];
    var idx = norm(text).indexOf(ws[0]);
    var start = Math.max(0, idx - 60);
    return [{
      kind: "من الملف اللي رفعته", title: "ملفك المرفوع — " + subject,
      meta: "بحث جوه نص الملف", snippet: "…" + String(text).slice(start, start + 160) + "…",
      action: { type: "tab", tab: "library", label: "افتح مكتبتي" }
    }];
  }

  function search(subject, query) {
    var ws = words(query);
    return summaryHits(subject, ws).concat(bankHits(subject, ws), fileHits(subject, ws));
  }

  function html(subject, query, idx) {
    var q = String(query || "").trim();
    if (!q) return '<p class="muted subj-hint">اكتب كلمة أو جزء من اسم ملف، والنتايج هتظهر هنا — البحث جوه مادة ' + esc(subject) + ' بس.</p>';
    var list = search(subject, q);
    if (!list.length) return '<p class="muted subj-hint">مفيش نتايج لـ«' + esc(q) + '» في ' + esc(subject) + '. جرّب كلمة تانية أو جزء من اسم الملف.</p>';
    return '<p class="muted subj-hint">' + list.length + ' نتيجة في ' + esc(subject) + '</p>' + list.map(function (r) {
      var act = r.action.type === "link"
        ? '<a class="btn small ghost" href="' + esc(r.action.href) + '" target="_blank" rel="noopener">افتح الملف</a>'
        : '<button class="btn small ghost" onclick="goTab(\'' + esc(r.action.tab) + '\')">' + esc(r.action.label) + '</button>';
      return '<div class="subj-hit"><p><span class="pill">' + esc(r.kind) + '</span> <b>' + esc(r.title) + '</b></p>' +
        (r.meta ? '<p class="muted">' + esc(r.meta) + '</p>' : '') +
        (r.snippet ? '<p class="muted">' + esc(r.snippet) + '</p>' : '') + act + '</div>';
    }).join("");
  }

  window.NibrasSubjectSearch = { search: search, html: html, norm: norm, words: words, TOPIC_HINTS: TOPIC_HINTS };
})();
