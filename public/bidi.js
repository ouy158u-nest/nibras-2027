/* عزل الصيغ اللاتينية/الكيميائية اتجاهيًا داخل النص العربي.
   أي run فيه حروف لاتينية (Cu²⁺، Fe³⁺، H₂O، NaOH) بيتغلف في <bdi dir="ltr">
   عشان الأس والشحنة مايترحلوش على شمال الرمز بسبب bidi في سياق RTL.

   استثناء مهم: أي حاجة جوه $...$ أو $$...$$ أو \(...\) أو \[...\] هي LaTeX
   وبيترسم بـKaTeX. لو اتغلف جواها <bdi> المصدر بيتقطع (زي $2 \<bdi>times 10</bdi>^{-4}$)
   والمعادلة مابتترسمش خالص وتطلع رموز خام للطالب. فبنعدي المعادلات زي ما هي،
   وكمان بنتجاهل مخرجات KaTeX نفسها لأنها أصلًا LTR. */
(function () {
  "use strict";
  // الرموز المسموحة جوه الـrun اللاتيني
  var TOK = "[0-9A-Za-z\\u2070-\\u209F\\u00B2\\u00B3\\u00B9+\\-\\u00B7.()\\/=→]";
  // run واحد بيمتد على الكلمات اللاتينية اللي بينها مسافة (زي «Ibrahim Mohammed»)
  // وعلى صيغة كيميائية كاملة (زي «NaOH + HCl»)، عشان مايتقسمش لأجزاء تتقلب في سياق RTL.
  var RE = new RegExp("\\d*[A-Za-z]" + TOK + "*(?:[ \\u00A0]" + TOK + "+)*", "g");
  var SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|CODE|PRE|BDI|svg|SVG)$/;
  // مقاطع LaTeX اللي ممنوع نلمسها
  var MATH = /\$\$[\s\S]*?\$\$|\$[^$\n]*?\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g;

  function wrapRuns(text) {
    RE.lastIndex = 0;
    if (!RE.test(text)) { RE.lastIndex = 0; return null; }
    RE.lastIndex = 0;
    var frag = document.createDocumentFragment(), last = 0, m;
    while ((m = RE.exec(text))) {
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      var b = document.createElement("bdi");
      b.setAttribute("dir", "ltr");
      b.textContent = m[0];
      frag.appendChild(b);
      last = m.index + m[0].length;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }

  // بترجّع fragment فيه النص بعد العزل (أو null لو مفيش حاجة اتغيرت)
  function isolateText(text) {
    MATH.lastIndex = 0;
    var parts = [], last = 0, m;
    while ((m = MATH.exec(text))) {
      if (m.index > last) parts.push({ t: text.slice(last, m.index), math: false });
      parts.push({ t: m[0], math: true });
      last = m.index + m[0].length;
    }
    if (!parts.length) return wrapRuns(text);
    if (last < text.length) parts.push({ t: text.slice(last), math: false });
    var frag = document.createDocumentFragment(), changed = false;
    parts.forEach(function (p) {
      if (p.math) { frag.appendChild(document.createTextNode(p.t)); return; }
      var f = wrapRuns(p.t);
      if (f) { frag.appendChild(f); changed = true; }
      else frag.appendChild(document.createTextNode(p.t));
    });
    return changed ? frag : null;
  }

  function isolate(root) {
    if (!root || !document.createTreeWalker) return 0;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || !/[A-Za-z$\\]/.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
        var p = n.parentNode;
        while (p && p !== root) {
          if (SKIP.test(p.nodeName)) return NodeFilter.FILTER_REJECT;
          if (p.classList && p.classList.contains("katex")) return NodeFilter.FILTER_REJECT;
          p = p.parentNode;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    var touched = 0;
    nodes.forEach(function (node) {
      var frag = isolateText(node.nodeValue || "");
      if (!frag) return;
      if (node.parentNode) { node.parentNode.replaceChild(frag, node); touched++; }
    });
    return touched;
  }

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    var run = function () { queued = false; isolate(document.body); };
    if (window.requestAnimationFrame) requestAnimationFrame(run); else setTimeout(run, 16);
  }

  function start() {
    isolate(document.body);
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          if (muts[i].addedNodes && muts[i].addedNodes.length) { schedule(); return; }
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  window.NibrasBidi = { isolate: isolate, start: start };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
