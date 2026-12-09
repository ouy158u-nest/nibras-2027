/* بطاقات المراجعة — تكرار متباعد (SM-2 مبسّط) وكل حاجة على جهاز الطالب في
   localStorage، مفيش سيرفر ولا حساب. البطاقات بتتولّد من دفتر الأخطاء أو
   بتتضاف بإيدك (وش / ضهر). */
(function (root) {
  var KEY = "nbrs_cards_v1";
  var MAX = 800;
  var MIN_EASE = 1.3, MAX_EASE = 2.8;

  function store(s) { return s || (root && root.localStorage) || null; }

  function norm(t) { return String(t == null ? "" : t).replace(/\s+/g, " ").trim().toLowerCase(); }

  function read(s) {
    var st = store(s);
    if (!st) return [];
    try {
      var raw = JSON.parse(st.getItem(KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (c) { return c && typeof c.front === "string" && c.front.trim(); });
    } catch (e) { return []; }
  }

  function write(list, s) {
    var st = store(s);
    var clean = (Array.isArray(list) ? list : []).slice(0, MAX);
    if (st) { try { st.setItem(KEY, JSON.stringify(clean)); } catch (e) {} }
    return clean;
  }

  function newCard(item) {
    return {
      id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      front: String(item.front || "").trim().slice(0, 600),
      back: String(item.back || "").trim().slice(0, 1200),
      topic: item.topic ? String(item.topic).slice(0, 60) : "",
      src: item.src ? String(item.src).slice(0, 40) : "",
      ease: 2.5,
      interval: 0,          // بالأيام
      due: Date.now(),      // أول مرة بتظهر على طول
      reps: 0,
      lapses: 0,
      ts: Date.now()
    };
  }

  function add(item, s) {
    if (!item || !String(item.front || "").trim()) return read(s);
    var list = read(s);
    var k = norm(item.front);
    for (var i = 0; i < list.length; i++) { if (norm(list[i].front) === k) return list; }
    list.unshift(newCard(item));
    return write(list, s);
  }

  // من دفتر الأخطاء: وش = نص السؤال، ضهر = الاختيار الصح + الشرح
  function fromMistakes(s) {
    var M = root.NibrasMistakes;
    if (!M) return { added: 0, total: read(s).length };
    var list = M.read();
    var before = read(s).length;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var back = "";
      if (Array.isArray(m.choices) && typeof m.correct === "number" && m.choices[m.correct]) {
        back = m.choices[m.correct];
      }
      if (m.explanation) back = back ? back + "\n" + m.explanation : m.explanation;
      add({ front: m.q, back: back, topic: m.topic, src: "دفتر الأخطاء" }, s);
    }
    var after = read(s).length;
    return { added: after - before, total: after };
  }

  function dueList(s, when) {
    var now = when || Date.now();
    return read(s).filter(function (c) { return !c.due || c.due <= now; })
      .sort(function (a, b) { return (a.due || 0) - (b.due || 0); });
  }

  // SM-2 مبسّط: 0 = تاني، 1 = صعب، 2 = كويس، 3 = سهل
  function schedule(card, grade, when) {
    var now = when || Date.now();
    var ease = typeof card.ease === "number" ? card.ease : 2.5;
    var interval = typeof card.interval === "number" ? card.interval : 0;
    var reps = typeof card.reps === "number" ? card.reps : 0;
    var lapses = typeof card.lapses === "number" ? card.lapses : 0;
    var next;

    if (grade <= 0) {
      lapses += 1; reps = 0; interval = 0;
      ease = Math.max(MIN_EASE, ease - 0.2);
      next = now + 10 * 60 * 1000;                 // رجّعها بعد ١٠ دقايق
    } else if (grade === 1) {
      reps += 1;
      ease = Math.max(MIN_EASE, ease - 0.15);
      interval = interval > 0 ? Math.max(1, Math.round(interval * 1.2)) : 1;
      next = now + interval * 86400000;
    } else if (grade === 2) {
      reps += 1;
      interval = interval > 0 ? Math.max(1, Math.round(interval * ease)) : 1;
      next = now + interval * 86400000;
    } else {
      reps += 1;
      ease = Math.min(MAX_EASE, ease + 0.15);
      interval = interval > 0 ? Math.max(2, Math.round(interval * ease * 1.3)) : 4;
      next = now + interval * 86400000;
    }
    return {
      ease: ease, interval: interval, reps: reps, lapses: lapses,
      due: next, lastGrade: grade, lastAt: now
    };
  }

  function rate(id, grade, s, when) {
    var list = read(s);
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        var patch = schedule(list[i], Number(grade) || 0, when);
        for (var k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k)) list[i][k] = patch[k]; }
        break;
      }
    }
    return write(list, s);
  }

  function remove(id, s) { return write(read(s).filter(function (c) { return c.id !== id; }), s); }

  function clear(s) { return write([], s); }

  function stats(s, when) {
    var list = read(s), now = when || Date.now();
    var due = 0, learned = 0, fresh = 0;
    for (var i = 0; i < list.length; i++) {
      if (!list[i].due || list[i].due <= now) due++;
      if ((list[i].reps || 0) > 0) learned++;
      if (!(list[i].reps || 0)) fresh++;
    }
    return { total: list.length, due: due, learned: learned, fresh: fresh };
  }

  var api = {
    KEY: KEY, read: read, write: write, add: add, remove: remove, clear: clear,
    fromMistakes: fromMistakes, dueList: dueList, schedule: schedule, rate: rate, stats: stats, norm: norm
  };
  root.NibrasCards = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ---------------- الواجهة ---------------- */
  if (typeof document === "undefined") return;

  var current = null;      // البطاقة المعروضة
  var revealed = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function arNum(n) { try { return Number(n || 0).toLocaleString("ar-EG"); } catch (e) { return String(n); } }

  function pickNext() {
    var due = dueList();
    if (!due.length) { current = null; revealed = false; return; }
    current = due[0];
    revealed = false;
  }

  function paint() {
    var host = $("cardsArea");
    if (!host) return;
    var st = stats();
    var head = '<div class="sc-grid" style="margin-bottom:14px">' +
      '<div class="stat"><b>' + arNum(st.due) + '</b><span>مستنية النهاردة</span></div>' +
      '<div class="stat"><b>' + arNum(st.total) + '</b><span>إجمالي البطاقات</span></div>' +
      '<div class="stat"><b>' + arNum(st.learned) + '</b><span>اتذاكرت قبل كده</span></div>' +
      '</div>';

    var tools = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">' +
      '<button class="btn small" data-act="from-mistakes">اسحب بطاقات من دفتر الأخطاء</button>' +
      '<button class="btn small ghost" data-act="add">أضف بطاقة بإيدك</button>' +
      (st.total ? '<button class="btn small ghost" data-act="clear">امسح كل البطاقات</button>' : '') +
      '</div>';

    var body;
    if (!current) {
      body = st.total
        ? '<div class="card"><h3>خلصت بطاقات النهاردة ✓</h3><p class="muted">ارجع بكرة وهتلاقي اللي مستني. البطاقات بتتباعد لوحدها على حسب تقييمك.</p></div>'
        : '<div class="card"><h3>لسه مفيش بطاقات</h3><p class="muted">اسحب بطاقات من دفتر الأخطاء — كل غلطة بتتحول لبطاقة وشها السؤال وضهرها الإجابة والشرح. أو أضف بطاقة بإيدك.</p></div>';
    } else {
      body = '<div class="card fc-card">' +
        (current.topic ? '<p class="q-meta"><span class="pill grey">' + esc(current.topic) + '</span></p>' : '') +
        '<p class="fc-front">' + esc(current.front).replace(/\n/g, "<br>") + '</p>' +
        (revealed
          ? '<div class="fc-back"><p class="muted">الإجابة</p><p>' + esc(current.back || "مفيش إجابة محفوظة.").replace(/\n/g, "<br>") + '</p></div>' +
            '<p class="muted">قيّم نفسك بصراحة — التقييم هو اللي بيحدد امتى ترجع البطاقة.</p>' +
            '<div class="fc-actions">' +
              '<button class="btn small danger" data-grade="0">تاني</button>' +
              '<button class="btn small ghost" data-grade="1">صعب</button>' +
              '<button class="btn small" data-grade="2">كويس</button>' +
              '<button class="btn small amber" data-grade="3">سهل</button>' +
            '</div>'
          : '<button class="btn" data-act="reveal">اظهر الإجابة</button>') +
        '<p class="muted" style="margin-top:10px"><button class="btn small ghost" data-act="skip">شيلها من المراجعة</button></p>' +
        '</div>';
    }
    host.innerHTML = head + tools + body;
    bind(host);
  }

  function bind(host) {
    host.querySelectorAll("[data-grade]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (!current) return;
        rate(current.id, Number(b.dataset.grade));
        if (root.NibrasXP) {
          var xp = root.NibrasXP.RULES;
          if (xp && xp.mistakeFixed) root.NibrasXP.award(2, "مراجعة بطاقة");
        }
        pickNext(); paint();
      });
    });
    var rev = host.querySelector('[data-act="reveal"]');
    if (rev) rev.addEventListener("click", function () { revealed = true; paint(); });
    var skip = host.querySelector('[data-act="skip"]');
    if (skip) skip.addEventListener("click", function () {
      if (current) remove(current.id);
      pickNext(); paint();
    });
    var fm = host.querySelector('[data-act="from-mistakes"]');
    if (fm) fm.addEventListener("click", function () {
      var r = fromMistakes();
      if (root.toast) root.toast(r.added ? "اتضافت " + arNum(r.added) + " بطاقة من دفتر الأخطاء ✓" : "مفيش غلطات جديدة تتحول لبطاقات.");
      pickNext(); paint();
    });
    var addBtn = host.querySelector('[data-act="add"]');
    if (addBtn) addBtn.addEventListener("click", function () {
      function save(front, back) {
        if (!front || !front.trim()) return;
        add({ front: String(front).trim(), back: String(back || "").trim(), src: "بإيدك" });
        pickNext(); paint();
        if (root.toast) root.toast("اتضافت البطاقة ✓");
      }
      if (root.NibrasUI) {
        root.NibrasUI.form({
          title: "بطاقة جديدة",
          ok: "أضف البطاقة",
          fields: [
            { name: "front", label: "وش البطاقة (السؤال أو الحاجة اللي عايز تفتكرها)", required: true, multiline: true },
            { name: "back", label: "ضهر البطاقة (الإجابة)", multiline: true }
          ]
        }).then(function (v) { if (v) save(v.front, v.back); });
        return;
      }
      var front = root.prompt ? root.prompt("وش البطاقة (السؤال أو الحاجة اللي عايز تفتكرها):") : "";
      if (!front || !front.trim()) return;
      var back = root.prompt ? root.prompt("ضهر البطاقة (الإجابة):") : "";
      save(front, back);
    });
    var clr = host.querySelector('[data-act="clear"]');
    if (clr) clr.addEventListener("click", function () {
      var msg = "هتمسح كل بطاقات المراجعة؟";
      function doClear() { clear(); pickNext(); paint(); }
      if (root.NibrasUI) {
        root.NibrasUI.confirm(msg, { title: "مسح البطاقات", ok: "امسح" }).then(function (ok) { if (ok) doClear(); });
        return;
      }
      if (root.confirm && !root.confirm(msg)) return;
      doClear();
    });
  }

  root.renderCards = function () { pickNext(); paint(); };
  root.NibrasCards.render = root.renderCards;
})(typeof window !== "undefined" ? window : globalThis);
