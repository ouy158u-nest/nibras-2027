/* مؤقّت المذاكرة (٢٥ دقيقة) — الفكرة من Pomotroid (مفتوح المصدر، فكرة بس والكود
   مكتوب من الأول هنا). كل حاجة على جهاز الطالب في localStorage، مفيش سيرفر. */
(function (root) {
  var KEY = "nbrs_focus_v1";
  var STATE_KEY = "nbrs_focus_state_v1";
  var CIRC = 2 * Math.PI * 54; // محيط الحلقة في الـSVG (r = 54)

  function store(s) { return s || (root && root.localStorage) || null; }
  function pad(n) { return String(n).padStart(2, "0"); }
  function dayKey(when) {
    var d = when ? new Date(when) : new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function read(s) {
    var st = store(s);
    if (!st) return [];
    try { var r = JSON.parse(st.getItem(KEY) || "[]"); return Array.isArray(r) ? r : []; }
    catch (e) { return []; }
  }
  function write(list, s) {
    var st = store(s);
    var clean = (Array.isArray(list) ? list : []).slice(-500);
    if (st) { try { st.setItem(KEY, JSON.stringify(clean)); } catch (e) {} }
    return clean;
  }
  function addSession(sec, s, when) {
    if (!(sec > 0)) return read(s);
    var list = read(s);
    list.push({ ts: when || Date.now(), sec: Math.round(sec) });
    return write(list, s);
  }
  function todaySessions(s, when) {
    var k = dayKey(when);
    return read(s).filter(function (x) { return x && x.ts && dayKey(x.ts) === k; });
  }
  function todayMinutes(s, when) {
    return Math.round(todaySessions(s, when).reduce(function (a, x) { return a + (x.sec || 0); }, 0) / 60);
  }
  function dayStreak(s, when) {
    var days = {};
    read(s).forEach(function (x) { if (x && x.ts) days[dayKey(x.ts)] = true; });
    var n = 0, d = when ? new Date(when) : new Date();
    for (;;) {
      if (!days[dayKey(d.getTime())]) break;
      n++;
      d = new Date(d.getTime() - 86400000);
      if (n > 400) break;
    }
    return n;
  }
  function fmt(sec) {
    sec = Math.max(0, Math.round(sec));
    return Math.floor(sec / 60) + ":" + pad(sec % 60);
  }
  function ringOffset(remainingSec, totalSec, circumference) {
    var c = circumference || CIRC;
    if (!(totalSec > 0)) return 0;
    var p = Math.min(1, Math.max(0, remainingSec / totalSec));
    return c * (1 - p);
  }
  function saveState(st, s) { var k = store(s); if (k) { try { k.setItem(STATE_KEY, JSON.stringify(st)); } catch (e) {} } }
  function loadState(s) {
    var k = store(s);
    if (!k) return null;
    try { return JSON.parse(k.getItem(STATE_KEY) || "null"); } catch (e) { return null; }
  }

  var api = {
    KEY: KEY, CIRC: CIRC, paintTopic: paintTopic, paintHome: paintHome, read: read, write: write, addSession: addSession,
    todaySessions: todaySessions, todayMinutes: todayMinutes, dayStreak: dayStreak,
    fmt: fmt, ringOffset: ringOffset, dayKey: dayKey, saveState: saveState, loadState: loadState
  };
  if (root.document) {
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", function () { api.paintTopic(); });
    else api.paintTopic();
  }
  root.NibrasFocus = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  // ---------- الواجهة (بتشتغل بس لو العناصر موجودة) ----------
  if (typeof document === "undefined") return;

  var DURATIONS = [5, 10, 15, 20, 25, 30, 45, 60, 90, 120, 150, 180, 210, 240, 270, 300, 360];
  var DUR_LABEL = { 5: "٥ د", 10: "١٠ د", 15: "١٥ د", 20: "٢٠ د", 25: "٢٥ د", 30: "٣٠ د", 45: "٤٥ د",
    60: "ساعة", 90: "ساعة ونص", 120: "ساعتين", 150: "ساعتين ونص", 180: "٣ ساعات", 210: "٣ ونص",
    240: "٤ ساعات", 270: "٤ ونص", 300: "٥ ساعات", 360: "٦ ساعات" };
  var DUR_KEY = "nbrs_focus_dur_v1";
  var total = 25 * 60, left = total, timer = null, endsAt = 0, running = false;

  function getDur() {
    var m = 25;
    try {
      var v = parseInt((root.localStorage && root.localStorage.getItem(DUR_KEY)) || "", 10);
      if (DURATIONS.indexOf(v) !== -1) m = v;
    } catch (e) {}
    return m;
  }
  function durLabel(m) {
    if (DUR_LABEL[m]) return DUR_LABEL[m];
    if (m % 60 === 0) return (m / 60) + " ساعات";
    return m + " دقيقة";
  }
  function setDur(m) {
    if (DURATIONS.indexOf(m) === -1) return;
    try { root.localStorage && root.localStorage.setItem(DUR_KEY, String(m)); } catch (e) {}
    stop();
    total = m * 60; left = total;
    saveState(null);
    paint(); paintDurations();
  }
  function paintIntro() {
    var el = $("focusIntro");
    if (!el) return;
    var first = DURATIONS[0], last = DURATIONS[DURATIONS.length - 1];
    var ar = function (n) { return String(n).replace(/[0-9]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[+d]; }); };
    el.textContent = "اختار المدة اللي تناسبك: من " + ar(first) + " دقايق لحد " + durLabel(last) +
      ". تركيز كامل من غير موبايل، والعداد بيكمل حتى لو قفلت الصفحة ورجعت.";
  }
  function paintDurations() {
    paintIntro();
    var box = $("focusDurations");
    if (!box) return;
    var cur = getDur();
    box.innerHTML = DURATIONS.map(function (m) {
      return '<button type="button" class="dur-chip' + (m === cur ? " active" : "") + '" data-min="' + m + '">' + durLabel(m) + "</button>";
    }).join("");
  }

  function $(id) { return document.getElementById(id); }
  function paint() {
    var bar = $("focusBar"), time = $("focusTime"), state = $("focusState");
    if (!bar || !time) return;
    time.textContent = fmt(left);
    bar.style.strokeDasharray = String(CIRC);
    bar.style.strokeDashoffset = String(ringOffset(left, total));
    if (state) state.textContent = running ? "شغّال — ركّز بس" : (left === total ? "جاهز" : "واقف مؤقت");
    var st = $("focusStart"), ps = $("focusPause");
    if (st) st.textContent = running ? "شغّال" : (left === total ? "ابدأ " + durLabel(Math.round(total / 60)) : "كمّل");
    if (ps) ps.hidden = !running;
  }
  function paintHome() {
    var doc = root && root.document;
    var box = doc && doc.getElementById("studyCounter");
    if (!box) return;
    var mins = todayMinutes(), n = todaySessions().length, streak = dayStreak();
    var list = read(), days = [], now = new Date();
    for (var i = 6; i >= 0; i--) {
      var d = new Date(now.getTime() - i * 86400000), k = dayKey(d.getTime()), sec = 0;
      for (var j = 0; j < list.length; j++) { if (list[j] && list[j].ts && dayKey(list[j].ts) === k) sec += list[j].sec || 0; }
      days.push({ label: pad(d.getDate()) + "/" + pad(d.getMonth() + 1), m: Math.round(sec / 60) });
    }
    var max = 1;
    for (var q = 0; q < days.length; q++) { if (days[q].m > max) max = days[q].m; }
    var bars = days.map(function (x) {
      var h = x.m > 0 ? Math.max(6, Math.round((x.m / max) * 54)) : 3;
      return '<div class="sc-day" title="' + x.m + ' دقيقة"><i style="height:' + h + 'px"></i><span>' + (x.m || "") + '</span></div>';
    }).join("");
    box.innerHTML = '<div class="sc-grid">' +
      '<div class="stat"><b>' + mins + '</b><span>دقيقة مذاكرة النهاردة</span></div>' +
      '<div class="stat"><b>' + n + '</b><span>جلسة النهاردة</span></div>' +
      '<div class="stat"><b>' + streak + '</b><span>يوم متواصل</span></div>' +
      '</div>' +
      '<div class="sc-bars">' + bars + '</div>' +
      '<p class="muted">آخر ٧ أيام — العداد والمؤقّت شغالين على جهازك بس، من غير حساب ولا سيرفر.</p>';
  }

  function stats() {
    paintHome();
    var box = $("focusStats"), log = $("focusLog");
    if (!box) return;
    var mins = todayMinutes(), n = todaySessions().length, streak = dayStreak();
    box.innerHTML = "<div class=\"stat\"><b>" + n + "</b><span>جلسة النهاردة</span></div>" +
      "<div class=\"stat\"><b>" + mins + "</b><span>دقيقة تركيز</span></div>" +
      "<div class=\"stat\"><b>" + streak + "</b><span>يوم متتالي</span></div>";
    if (log) {
      var ss = todaySessions().slice().reverse().slice(0, 8);
      log.innerHTML = ss.length
        ? "<h3>جلسات النهاردة</h3>" + ss.map(function (x) {
            var d = new Date(x.ts);
            return "<p class=\"muted\">" + pad(d.getHours()) + ":" + pad(d.getMinutes()) + " — " + Math.round(x.sec / 60) + " دقيقة</p>";
          }).join("")
        : "";
    }
  }
  /* بنعرض بس اللي الطالب اختاره بنفسه — من غير أي سطر زيادة، ومفيش نص مكتوب بالإيد */
  function paintTopic(topic) {
    var el = root && root.document && root.document.getElementById("focusTopic");
    if (!el) return;
    var t = String(topic || "").trim();
    if (!t) { try { t = String((root.localStorage && root.localStorage.getItem("nbrs_focus_topic_v2")) || "").trim(); } catch (e) {} }
    if (t) { el.textContent = t; el.hidden = false; }
    else { el.textContent = ""; el.hidden = true; }
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    running = false;
  }
  function start() {
    if (running) return;
    running = true;
    endsAt = Date.now() + left * 1000;
    timer = setInterval(function () {
      var rem = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
      left = rem;
      paint();
      if (rem <= 0) {
        stop();
        addSession(total);
        if (root.NibrasXP) root.NibrasXP.award(root.NibrasXP.RULES.focusSession, "جلسة تركيز " + durLabel(Math.round(total / 60)));
        left = total;
        paint(); stats();
        saveState(null);
        if (root.toast) root.toast("خلصت " + durLabel(Math.round(total / 60)) + " تركيز — خد راحة قصيرة ✓");
      }
    }, 500);
    paint();
    saveState({ endsAt: endsAt, total: total });
  }
  function pause() { stop(); saveState({ left: left, total: total }); paint(); }
  function reset(sec) {
    stop();
    total = sec || 25 * 60;
    left = total;
    paint();
    saveState(null);
  }

  function init() {
    if (!$("focusBar")) return;
    var st = loadState();
    if (st) {
      if (st.endsAt) {
        var rem = Math.round((st.endsAt - Date.now()) / 1000);
        if (rem > 0) { total = st.total || total; left = rem; start(); }
        else { total = st.total || total; left = total; }
      } else if (st.left) { total = st.total || total; left = st.left; }
    }
    paint(); stats();
    var b;
    if ((b = $("focusStart"))) b.addEventListener("click", start);
    if ((b = $("focusPause"))) b.addEventListener("click", pause);
    if ((b = $("focusReset"))) b.addEventListener("click", function () { reset(getDur() * 60); });
    if ((b = $("focusBreak"))) b.addEventListener("click", function () { reset(5 * 60); });
    root.renderFocus = function () { paint(); stats(); };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  function wireDurations() {
    var box = $("focusDurations");
    if (!box) return;
    if (!box.dataset.wired) {
      box.dataset.wired = "1";
      box.addEventListener("click", function (e) {
        var b = e.target.closest("button[data-min]");
        if (!b) return;
        setDur(parseInt(b.dataset.min, 10));
        if (root.toast) root.toast("مدة المذاكرة بقت " + durLabel(getDur()));
      });
    }
    if (left === total) { total = getDur() * 60; left = total; }
    paintDurations();
    paint();
  }
  wireDurations();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wireDurations);
  else wireDurations();
  window.addEventListener("load", wireDurations);

  api.DURATIONS = DURATIONS;
  api.durLabel = durLabel;
  api.getDur = getDur;
  api.setDur = setDur;

})(typeof window !== "undefined" ? window : globalThis);
