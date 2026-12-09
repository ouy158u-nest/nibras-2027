/* حوار جوه الصفحة بدل confirm()/prompt() بتاعة المتصفح — بيبان بشكل الموقع،
   وبيشتغل على الموبايل من غير ما المتصفح يمنعه أو يقطعه. */
(function (root) {
  "use strict";

  function open(opts) {
    return new Promise(function (resolve) {
      var wrap = document.createElement("div");
      wrap.className = "nbd-wrap";
      wrap.setAttribute("role", "dialog");
      wrap.setAttribute("aria-modal", "true");

      var card = document.createElement("div");
      card.className = "nbd-card";

      if (opts.title) {
        var h = document.createElement("h3");
        h.textContent = opts.title;
        card.appendChild(h);
      }
      if (opts.text) {
        var p = document.createElement("p");
        p.className = "nbd-text";
        p.textContent = opts.text;
        card.appendChild(p);
      }

      var inputs = {};
      (opts.fields || []).forEach(function (f) {
        var lab = document.createElement("label");
        lab.className = "nbd-field";
        var sp = document.createElement("span");
        sp.textContent = f.label || "";
        lab.appendChild(sp);
        var inp = f.multiline ? document.createElement("textarea") : document.createElement("input");
        inp.className = "nbd-input";
        if (f.multiline) inp.rows = 3; else inp.type = f.type || "text";
        inp.placeholder = f.placeholder || "";
        inp.value = f.value || "";
        lab.appendChild(inp);
        card.appendChild(lab);
        inputs[f.name] = inp;
      });

      var row = document.createElement("div");
      row.className = "nbd-actions";
      var cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn small ghost";
      cancel.textContent = opts.cancel || "إلغاء";
      var ok = document.createElement("button");
      ok.type = "button";
      ok.className = "btn small";
      ok.textContent = opts.ok || "تمام";
      row.appendChild(cancel);
      row.appendChild(ok);
      card.appendChild(row);
      wrap.appendChild(card);

      var closed = false;
      function done(val) {
        if (closed) return;
        closed = true;
        document.removeEventListener("keydown", onKey);
        wrap.remove();
        resolve(val);
      }
      function onKey(e) {
        if (e.key === "Escape") done(null);
      }
      cancel.addEventListener("click", function () { done(null); });
      ok.addEventListener("click", function () {
        var out = {}, bad = null;
        (opts.fields || []).forEach(function (f) {
          var v = (inputs[f.name].value || "").trim();
          inputs[f.name].classList.remove("bad");
          if (f.required && !v) { bad = inputs[f.name]; }
          out[f.name] = v;
        });
        if (bad) { bad.classList.add("bad"); bad.focus(); return; }
        done(out);
      });
      wrap.addEventListener("click", function (e) { if (e.target === wrap) done(null); });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(wrap);
      var first = wrap.querySelector("input,textarea");
      if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 60);
    });
  }

  root.NibrasUI = {
    /* تأكيد: بيرجّع Promise<boolean> */
    confirm: function (text, o) {
      o = o || {};
      return open({ title: o.title || "تأكيد", text: text, ok: o.ok || "تمام", cancel: o.cancel || "إلغاء" })
        .then(function (v) { return v !== null; });
    },
    /* نموذج: بيرجّع Promise<{field:value} | null> */
    form: function (o) { return open(o); }
  };
})(typeof window !== "undefined" ? window : globalThis);
