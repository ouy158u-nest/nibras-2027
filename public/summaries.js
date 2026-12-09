/* قسم «الملخصات والملفات»: بحث + فلتر + ترتيب مادة ← فرع ← سنة.
   المكتبة بتقرأ الجرد من summaries-data.js، ومفيش أي محتوى مخترع لو الجرد فاضي. */
(function () {
  var AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

  function norm(t) {
    return String(t == null ? "" : t)
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/[ؤئ]/g, "ء")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function raw() {
    var d = (typeof window !== "undefined" && window.NIBRAS_SUMMARIES) || [];
    return Array.isArray(d) ? d : [];
  }

  function items() {
    return raw().filter(function (x) { return x && x.title; }).map(function (x) {
      return {
        id: x.id || norm(x.title),
        title: x.title,
        subject: x.subject || "من غير مادة",
        branch: x.branch || "عام",
        year: x.year || "",
        addedAt: x.addedAt || "",
        kind: x.kind || "ملف",
        file: x.file || "",
        pages: x.pages || 0,
        source: x.source || "",
        text: x.text || ""
      };
    });
  }

  function monthLabel(addedAt) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(addedAt || ""));
    if (!m) return "";
    var idx = parseInt(m[2], 10) - 1;
    if (idx < 0 || idx > 11) return "";
    return AR_MONTHS[idx] + " " + m[1];
  }

  function uniq(list) {
    var seen = {}, out = [];
    list.forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
    return out;
  }

  function options() {
    var all = items();
    return {
      subjects: uniq(all.map(function (x) { return x.subject; })),
      branches: uniq(all.map(function (x) { return x.branch; })),
      years: uniq(all.map(function (x) { return x.year; })),
      kinds: uniq(all.map(function (x) { return x.kind; }))
    };
  }

  function filter(opts) {
    opts = opts || {};
    var q = norm(opts.q || "");
    var words = q ? q.split(" ").filter(Boolean) : [];
    return items().filter(function (x) {
      if (opts.subject && x.subject !== opts.subject) return false;
      if (opts.branch && x.branch !== opts.branch) return false;
      if (opts.year && x.year !== opts.year) return false;
      if (opts.kind && x.kind !== opts.kind) return false;
      if (!words.length) return true;
      var hay = norm([x.title, x.subject, x.branch, x.year, x.kind, x.source, x.text.slice(0, 400)].join(" "));
      return words.every(function (w) { return hay.indexOf(w) !== -1; });
    }).sort(function (a, b) {
      return String(b.addedAt).localeCompare(String(a.addedAt)) || a.title.localeCompare(b.title);
    });
  }

  // ترتيب مادة ← فرع ← سنة
  function group(list) {
    var bySubject = {};
    list.forEach(function (x) {
      (bySubject[x.subject] = bySubject[x.subject] || {})[x.branch] = (bySubject[x.subject] = bySubject[x.subject]) && (bySubject[x.subject][x.branch] = bySubject[x.subject][x.branch] || {});
      var years = bySubject[x.subject][x.branch];
      (years[x.year] = years[x.year] || []).push(x);
    });
    return Object.keys(bySubject).sort().map(function (subject) {
      var branches = bySubject[subject];
      return {
        subject: subject,
        branches: Object.keys(branches).sort().map(function (branch) {
          var years = branches[branch];
          return {
            branch: branch,
            years: Object.keys(years).sort().reverse().map(function (year) {
              return { year: year, files: years[year] };
            })
          };
        })
      };
    });
  }

  // للمساعد: هل السؤال ليه ملف في المكتبة؟
  function references(question) {
    var q = norm(question || "");
    if (!q) return [];
    var qw = q.split(" ").filter(function (w) { return w.length >= 3; });
    return items().map(function (x) {
      var title = norm(x.title), subj = norm(x.subject), kind = norm(x.kind);
      var score = 0;
      if (subj && q.indexOf(subj) !== -1) score += 3;
      if (kind && q.indexOf(kind) !== -1) score += 1;
      qw.forEach(function (w) { if (title.indexOf(w) !== -1) score += 1; });
      return { x: x, score: score };
    }).filter(function (r) { return r.score >= 2; })
      .sort(function (a, b) {
        return b.score - a.score || (b.x.text ? 1 : 0) - (a.x.text ? 1 : 0) ||
          String(b.x.addedAt).localeCompare(String(a.x.addedAt));
      })
      .map(function (r) { return r.x; });
  }

  function referenceLine(question) {
    var refs = references(question);
    if (!refs.length) return "";
    var x = refs[0];
    var when = monthLabel(x.addedAt);
    var where = x.file ? "" : " (الملف نفسه لسه ما اترفعش، بس السجل موجود)";
    return "في قسم الملخصات والملفات: «" + x.title + "» — " + x.subject + " · " + x.branch +
      (when ? " · " + when : "") + where;
  }

  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fileCard(x) {
    var when = monthLabel(x.addedAt);
    var link = x.file
      ? '<a class="btn small ghost" href="' + esc(x.file) + '" target="_blank" rel="noopener">افتح الملف</a>'
      : '<span class="pill grey">الملف لسه ما اترفعش</span>';
    return '<div class="card summary-card">' +
      '<h3>' + esc(x.title) + '</h3>' +
      '<p><span class="pill">' + esc(x.subject) + '</span> <span class="pill grey">' + esc(x.branch) + '</span>' +
      (x.year ? ' <span class="pill amber">' + esc(x.year) + '</span>' : '') +
      (x.kind ? ' <span class="pill grey">' + esc(x.kind) + '</span>' : '') + '</p>' +
      '<p class="muted">' + (when ? 'نزل في: ' + esc(when) : 'تاريخ النزول مش مسجل') +
      (x.pages ? ' · ' + x.pages + ' صفحة' : '') + (x.source ? ' · ' + esc(x.source) : '') + '</p>' +
      '<p>' + link + '</p></div>';
  }

  function render() {
    if (typeof document === "undefined") return;
    var host = document.getElementById("summariesArea");
    var filters = document.getElementById("summariesFilters");
    if (!host) return;
    var all = items();
    var o = options();

    if (!all.length) {
      if (filters) filters.innerHTML = "";
      host.innerHTML = '<div class="card"><h3>الجرد لسه بيوصل</h3>' +
        '<p class="muted">الملفات بتتجمع من الجهاز التاني. أول ما توصل هتلاقيها هنا مرتبة مادة ← فرع ← سنة، وكل ملف جنبه الشهر والسنة اللي نزل فيهم.</p>' +
        '<p class="muted">البحث والفلاتر جاهزين، وهيفلتروا أول ما أول ملف يوصل.</p></div>';
      return;
    }

    var sel = function (id, label, values) {
      return '<label class="sum-filter"><span>' + label + '</span><select id="' + id + '"><option value="">الكل</option>' +
        values.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; }).join("") + '</select></label>';
    };
    if (filters && !filters.dataset.built) {
      filters.dataset.built = "1";
      filters.innerHTML = '<div class="card"><div class="sum-search">' +
        '<input id="sumQ" type="search" placeholder="دوّر باسم الملف أو المادة أو الكلمة...">' +
        '</div><div class="sum-filters">' +
        sel("sumSubject", "المادة", o.subjects) + sel("sumBranch", "الفرع", o.branches) +
        sel("sumYear", "السنة", o.years) + sel("sumKind", "النوع", o.kinds) +
        '</div><p class="muted" id="sumCount"></p></div>';
      ["sumQ", "sumSubject", "sumBranch", "sumYear", "sumKind"].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener("input", render);
      });
    }

    var q = (document.getElementById("sumQ") || {}).value || "";
    var val = function (id) { var e = document.getElementById(id); return e ? e.value : ""; };
    var list = filter({ q: q, subject: val("sumSubject"), branch: val("sumBranch"), year: val("sumYear"), kind: val("sumKind") });
    var count = document.getElementById("sumCount");
    if (count) count.textContent = list.length + " ملف من " + all.length + (q ? " — نتايج البحث" : "");

    if (!list.length) {
      host.innerHTML = '<div class="card"><p>مفيش ملف مطابق للفلتر ده.</p><p class="muted">جرّب تشيل الفلتر أو تدوّر بكلمة تانية.</p></div>';
      return;
    }

    host.innerHTML = group(list).map(function (g) {
      return '<div class="section-head"><h2>' + esc(g.subject) + '</h2></div>' +
        g.branches.map(function (b) {
          return '<p class="sum-branch">' + esc(b.branch) + '</p>' +
            b.years.map(function (y) {
              return (y.year ? '<p class="sum-year">' + esc(y.year) + '</p>' : '') + y.files.map(fileCard).join("");
            }).join("");
        }).join("");
    }).join("");
  }

  window.NibrasSummaries = {
    items: items, filter: filter, group: group, options: options,
    references: references, referenceLine: referenceLine,
    monthLabel: monthLabel, norm: norm, render: render
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render);
    else render();
  }
})();
