/* رسم الرموز الرياضية والكيميائية (LaTeX) في إجابات المساعد والكارت.
   KaTeX من CDN؛ لو ما اتحمّلش لأي سبب، النص بيفضل زي ما هو من غير ما الصفحة تتكسر. */
(function () {
  var DELIMS = [
    { left: "$$", right: "$$", display: true },
    { left: "$", right: "$", display: false },
    { left: "\\(", right: "\\)", display: false },
    { left: "\\[", right: "\\]", display: true }
  ];
  function hasMath(t) { return /(\$|\\\(|\\\[)/.test(t || ""); }
  function render(el) {
    if (!el || !window.renderMathInElement) return;
    try {
      window.renderMathInElement(el, {
        delimiters: DELIMS, throwOnError: false,
        ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code", "option"]
      });
    } catch (e) { /* نص عادي */ }
  }
  function boot() {
    ["aiMessages", "resultArea", "summariesArea"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && hasMath(el.textContent)) render(el);
    });
    // شجرة بنك الأسئلة وشاشة الامتحان بيتغيروا باستمرار — نراقبهم ونرسم الرموز
    ["bkTree", "examArea", "mistakesArea"].forEach(function (id) {
      var host = document.getElementById(id);
      if (!host || host.dataset.katexWatched) return;
      host.dataset.katexWatched = "1";
      var t = null;
      new MutationObserver(function () {
        clearTimeout(t);
        t = setTimeout(function () { if (hasMath(host.textContent)) render(host); }, 120);
      }).observe(host, { childList: true, subtree: true });
    });
    var box = document.getElementById("aiMessages");
    if (!box || box.dataset.katexWatched) return;
    box.dataset.katexWatched = "1";
    var timer = null;
    new MutationObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        Array.prototype.forEach.call(box.querySelectorAll(".ai-msg"), function (m) {
          if (!m.dataset.katexDone && hasMath(m.textContent)) { render(m); m.dataset.katexDone = "1"; }
        });
      }, 120);
    }).observe(box, { childList: true, subtree: true });
  }
  // رسم شامل: أي معادلة في أي مكان في الصفحة (الامتحان، بنك الأسئلة، البطاقات...)
  var allTimer = null;
  function renderAll() {
    if (!window.renderMathInElement) return;
    var b = document.body;
    if (!b) return;
    if (!/(\$|\\\(|\\\[)/.test(b.textContent || "")) return;
    render(b);
  }
  function later() { clearTimeout(allTimer); allTimer = setTimeout(renderAll, 150); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", later);
  else later();
  window.addEventListener("load", renderAll);
  if (document.body) new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("load", boot);
})();
