/* XP والستريك — كل حاجة على الجهاز بس (localStorage)، مفيش سيرفر ولا حساب.
   الفكرة عامة (نقاط + أيام متتالية)، والكود مكتوب من الأول هنا. */
(function (root) {
  var KEY = "nbrs_xp_v1";
  var PER_LEVEL = 120;
  var MAX_EVENTS = 200;

  var RULES = {
    examFinish: 25,
    examCorrect: 8,
    focusSession: 15,
    mistakeFixed: 5
  };

  function store(s) { return s || (root && root.localStorage) || null; }

  function pad(n) { return String(n).padStart(2, "0"); }

  function dayKey(when) {
    var d = when ? new Date(when) : new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function dayNum(key) {
    var p = String(key || "").split("-").map(Number);
    if (p.length !== 3 || !p[0]) return NaN;
    return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
  }

  function empty() {
    return { total: 0, days: {}, streak: 0, best: 0, lastDay: "", events: [] };
  }

  function read(s) {
    var st = store(s);
    var d = empty();
    if (!st) return d;
    try {
      var raw = JSON.parse(st.getItem(KEY) || "null");
      if (!raw || typeof raw !== "object") return d;
      d.total = Math.max(0, Math.round(Number(raw.total) || 0));
      d.days = raw.days && typeof raw.days === "object" ? raw.days : {};
      d.streak = Math.max(0, Math.round(Number(raw.streak) || 0));
      d.best = Math.max(0, Math.round(Number(raw.best) || 0));
      d.lastDay = typeof raw.lastDay === "string" ? raw.lastDay : "";
      d.events = Array.isArray(raw.events) ? raw.events.filter(function (e) { return e && e.xp; }) : [];
    } catch (e) { return empty(); }
    return d;
  }

  function write(state, s) {
    var st = store(s);
    var clean = {
      total: Math.max(0, Math.round(Number(state.total) || 0)),
      days: state.days || {},
      streak: Math.max(0, Math.round(Number(state.streak) || 0)),
      best: Math.max(0, Math.round(Number(state.best) || 0)),
      lastDay: state.lastDay || "",
      events: (state.events || []).slice(-MAX_EVENTS)
    };
    if (st) { try { st.setItem(KEY, JSON.stringify(clean)); } catch (e) {} }
    return clean;
  }

  function levelOf(total) { return Math.floor(Math.max(0, total) / PER_LEVEL) + 1; }

  function progress(total) {
    var t = Math.max(0, Math.round(Number(total) || 0));
    return { level: levelOf(t), into: t % PER_LEVEL, need: PER_LEVEL, percent: Math.round((t % PER_LEVEL) / PER_LEVEL * 100) };
  }

  /* إضافة نقاط: بيحدّث الإجمالي، نقاط اليوم، والستريك (يوم ورا يوم) */
  function add(amount, reason, s, when) {
    var st = read(s);
    var n = Math.round(Number(amount) || 0);
    if (n <= 0) return st;
    var key = dayKey(when);
    st.total += n;
    st.days[key] = (st.days[key] || 0) + n;
    if (st.lastDay !== key) {
      var prev = st.lastDay ? dayNum(st.lastDay) : NaN;
      var cur = dayNum(key);
      st.streak = (!isNaN(prev) && cur - prev === 1) ? st.streak + 1 : 1;
      st.lastDay = key;
      if (st.streak > st.best) st.best = st.streak;
    }
    st.events.push({ ts: when ? new Date(when).getTime() : Date.now(), xp: n, reason: String(reason || "") });
    return write(st, s);
  }

  /* الستريك الحالي: لو آخر نشاط أقدم من إمبارح يبقى اتقطع */
  function streakNow(s, when) {
    var st = read(s);
    if (!st.lastDay) return 0;
    var diff = dayNum(dayKey(when)) - dayNum(st.lastDay);
    if (isNaN(diff) || diff > 1) return 0;
    return st.streak;
  }

  function todayXp(s, when) {
    var st = read(s);
    return st.days[dayKey(when)] || 0;
  }

  function summary(s, when) {
    var st = read(s);
    var p = progress(st.total);
    return {
      total: st.total,
      level: p.level,
      into: p.into,
      need: p.need,
      percent: p.percent,
      streak: streakNow(s, when),
      best: Math.max(st.best, st.streak),
      today: st.days[dayKey(when)] || 0
    };
  }

  /* ------- الرسم في الصفحة (بيتنده من app.js بعد ما يبني الإحصائيات) ------- */
  function paintHome(el, s, when) {
    if (!el) return;
    var d = summary(s, when);
    var html = '<div class="xp-block">' +
      '<div class="xp-top"><span class="xp-lvl">المستوى ' + d.level + '</span>' +
      '<span class="xp-streak">' + (d.streak > 0 ? d.streak + ' يوم ورا يوم' : 'ابدأ ستريك النهاردة') + '</span></div>' +
      '<div class="xp-bar"><i style="width:' + d.percent + '%"></i></div>' +
      '<div class="xp-meta"><span>' + d.into + ' / ' + d.need + ' XP للمستوى اللي بعده</span>' +
      '<span>النهاردة: ' + d.today + ' XP</span></div>' +
      '<div class="xp-meta"><span>إجمالي ' + d.total + ' XP</span><span>أطول ستريك: ' + d.best + ' يوم</span></div>' +
      '</div>';
    var box = el.querySelector(".xp-block");
    if (box) box.outerHTML = html;
    else el.insertAdjacentHTML("afterbegin", html);
  }

  function paintChip(doc, s, when) {
    var d = doc || (root && root.document);
    if (!d) return;
    var chip = d.getElementById("xpChip");
    if (!chip) return;
    var st = summary(s, when);
    chip.textContent = "XP " + st.total + " · مستوى " + st.level + (st.streak > 0 ? " · " + st.streak + " يوم" : "");
    chip.title = "نقاطك وأيامك المتتالية — محفوظة على جهازك";
  }

  function paint(s, when) {
    var doc = root && root.document;
    if (!doc) return;
    var home = doc.getElementById("homeStats");
    if (home) paintHome(home, s, when);
    paintChip(doc, s, when);
  }

  /* إضافة نقاط + تحديث الشاشة مرة واحدة */
  function award(amount, reason, s, when) {
    var st = add(amount, reason, s, when);
    paint(s, when);
    return st;
  }

  root.NibrasXP = {
    KEY: KEY,
    PER_LEVEL: PER_LEVEL,
    RULES: RULES,
    read: read,
    write: write,
    add: add,
    award: award,
    levelOf: levelOf,
    progress: progress,
    streakNow: streakNow,
    todayXp: todayXp,
    summary: summary,
    paint: paint,
    paintHome: paintHome,
    paintChip: paintChip,
    dayKey: dayKey
  };
})(typeof window !== "undefined" ? window : globalThis);
