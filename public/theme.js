/* الوضع الليلي + زر «اسأل المساعد» العائم.
   الاختيار بيتحفظ على الجهاز، وبيتطبق على الموقع كله (html[data-theme]). */
(function () {
  var KEY = "nbrs_theme";
  var root = document.documentElement;

  function saved() { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function apply(theme, persist) {
    var t = theme === "dark" ? "dark" : "light";
    root.setAttribute("data-theme", t);
    // لازم مع كل تبديل: من غيرها عناصر الإدخال بتاخد لون نص المتصفح الافتراضي
    // للوضع الغامق (أبيض) وهي قاعدة على خلفية بيضا في الوضع النهاري.
    root.style.colorScheme = t;
    var ws = document.getElementById("aiWorkspace");
    if (ws) { ws.setAttribute("data-theme", t); ws.style.colorScheme = t; }
    var btn = document.getElementById("themeToggle");
    if (btn) {
      // الأيقونة ثابتة (مصباح)؛ اللي بيتغير هو حالة التشغيل
      btn.classList.toggle("on", t === "dark");
      btn.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
      btn.title = t === "dark" ? "الوضع النهاري" : "الوضع الليلي";
    }
    if (persist) { try { localStorage.setItem(KEY, t); } catch (e) {} }
  }
  function toggle() { apply(root.getAttribute("data-theme") === "dark" ? "light" : "dark", true); }

  function boot() {
    var pref = saved();
    if (!pref) {
      try { pref = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; }
      catch (e) { pref = "light"; }
    }
    apply(pref, false);
    var btn = document.getElementById("themeToggle");
    if (btn && !btn.dataset.wired) { btn.dataset.wired = "1"; btn.addEventListener("click", toggle); }
    var back = document.getElementById("aiBackBtn");
    if (back && !back.dataset.wired) {
      back.dataset.wired = "1";
      back.addEventListener("click", function () { if (typeof window.goTab === "function") window.goTab("home"); });
    }
    var fab = document.getElementById("askFab");
    if (fab && !fab.dataset.wired) {
      fab.dataset.wired = "1";
      fab.addEventListener("click", function () { if (typeof window.goTab === "function") window.goTab("ai"); });
      // الزرار العايم بيختفي وأنت بتنزل في الصفحة (عشان ميغطيش أي اختيار) ويرجع لما تطلع
      // بيظهر بس وانت في أول الصفحة، ويختفي أول ما تنزل تقرا — عشان ميغطيش نص أو اختيار
      var sync = function () {
        fab.classList.toggle("fab-hidden", (window.pageYOffset || 0) > 160);
      };
      window.addEventListener("scroll", sync, { passive: true });
      sync();
    }
  }
  window.NibrasTheme = { apply: apply, toggle: toggle, current: function () { return root.getAttribute("data-theme"); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("load", boot);
})();
