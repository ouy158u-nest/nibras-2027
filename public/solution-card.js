/* كارت «حل في صورة» — بالعرض (1600×1000)، العربي بنرسمه إحنا (canvas) والرسمة بتيجي من flux بدون أي نص.
   الاستخدام: await window.buildSolutionCard({ question, answer, imageSrc, font }) -> dataURL (image/jpeg) */
(function () {
  "use strict";

  var AR_FONTS = {
    cairo: { name: "Cairo", stack: 'Cairo, "IBM Plex Sans Arabic", system-ui, sans-serif' },
    plex: { name: "IBM Plex Sans Arabic", stack: '"IBM Plex Sans Arabic", Cairo, system-ui, sans-serif' },
    almarai: { name: "Almarai", stack: 'Almarai, Cairo, system-ui, sans-serif' },
    tajawal: { name: "Tajawal", stack: 'Tajawal, Cairo, system-ui, sans-serif' },
    noto: { name: "Noto Sans Arabic", stack: '"Noto Sans Arabic", Cairo, system-ui, sans-serif' },
    alexandria: { name: "Alexandria", stack: 'Alexandria, Cairo, system-ui, sans-serif' },
    rubik: { name: "Rubik", stack: 'Rubik, Cairo, system-ui, sans-serif' },
    uitxt: { name: "ArabicUIText", stack: 'ArabicUIText, system-ui, Rubik, sans-serif' },
    iphone: { name: "iPhoneArabic", stack: 'iPhoneArabic, ArabicUIText, Rubik, system-ui, sans-serif' },
    naskh: { name: "Noto Naskh Arabic", stack: '"Noto Naskh Arabic", Cairo, serif' }
  };
  var LATIN = '"Playfair Display", Inter, Georgia, serif';
  var W = 1600, H = 1000, PAD = 56, HEAD = 104, FOOT = 78;
  var SIGN = "Ibrahim Mohammed";

  // عزل اتجاهي للصيغ اللاتينية/الكيميائية جوه نص عربي (canvas بيحترم LRI/PDI)
  var ISO_RE = /\d*[A-Za-z][A-Za-z0-9\u2070-\u209F\u00B2\u00B3\u00B9+\-\u00B7.()\/]*/g;
  function isoText(s) { return String(s || "").replace(ISO_RE, function (m) { return "\u2066" + m + "\u2069"; }); }

  // رسم سطر عربي جواه صيغ لاتينية: بنقسّمه runs ونرسم كل run باتجاهه.
  // canvas مابيطبّقش bidi جوه الفقرة زي الـDOM، فبنعمل الترتيب بإيدينا.
  var RUN_RE = /\d*[A-Za-z][A-Za-z0-9\u2070-\u209F\u00B2\u00B3\u00B9+\-\u00B7.()\/]*/g;
  function runsOf(text) {
    var out = [], last = 0, m;
    RUN_RE.lastIndex = 0;
    while ((m = RUN_RE.exec(text))) {
      if (m.index > last) out.push({ t: text.slice(last, m.index), ltr: false });
      out.push({ t: m[0], ltr: true });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ t: text.slice(last), ltr: false });
    return out;
  }
  function drawRtlLine(ctx, text, rightX, y) {
    var parts = runsOf(String(text || "")), x = rightX;
    parts.forEach(function (p) {
      ctx.direction = p.ltr ? "ltr" : "rtl";
      var w = ctx.measureText(p.t).width;
      if (p.ltr) { ctx.textAlign = "left"; ctx.fillText(p.t, x - w, y); }
      else { ctx.textAlign = "right"; ctx.fillText(p.t, x, y); }
      x -= w;
    });
    ctx.direction = "rtl"; ctx.textAlign = "right";
  }

  // الكارت بيترسم على canvas اللي مابيطبّقش bidi زي الـDOM، فالأسس العلوية
  // (Cu²⁺) كانت بتترحل على شمال الرمز. بنكتبها على السطر بشكل كيميائي صحيح:
  // Cu²⁺ → Cu2+ وH₂O → H2O.
  var SUPSUB = {
    "\u2070": "0", "\u00B9": "1", "\u00B2": "2", "\u00B3": "3", "\u2074": "4", "\u2075": "5",
    "\u2076": "6", "\u2077": "7", "\u2078": "8", "\u2079": "9",
    "\u2080": "0", "\u2081": "1", "\u2082": "2", "\u2083": "3", "\u2084": "4", "\u2085": "5",
    "\u2086": "6", "\u2087": "7", "\u2088": "8", "\u2089": "9",
    "\u207A": "+", "\u207B": "-", "\u207C": "=", "\u207D": "(", "\u207E": ")", "\u207F": "n"
  };
  function plainFormula(s) {
    return String(s || "").replace(/[\u00B2\u00B3\u00B9\u2070-\u209F]/g, function (c) {
      return Object.prototype.hasOwnProperty.call(SUPSUB, c) ? SUPSUB[c] : c;
    });
  }

  function fontOf(name) { return AR_FONTS[String(name || "iphone").toLowerCase()] || AR_FONTS.iphone; }

  // بنحمّل الخط فعليًا قبل القياس (وإلا كان القياس بيرجع لخط افتراضي)
  async function ensureFonts(fam) {
    if (!document.fonts || !document.fonts.load) return;
    try {
      await Promise.all([
        document.fonts.load('400 40px "' + fam + '"'),
        document.fonts.load('600 40px "' + fam + '"'),
        document.fonts.load('700 40px "' + fam + '"'),
        document.fonts.load('500 30px "Playfair Display"')
      ]);
    } catch (e) {}
  }

  function wrap(ctx, text, maxWidth) {
    var out = [];
    String(text || "").split("\n").forEach(function (par) {
      var words = par.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
      if (!words.length) { out.push(""); return; }
      var line = "";
      words.forEach(function (w) {
        var trial = line ? line + " " + w : w;
        if (ctx.measureText(trial).width > maxWidth && line) { out.push(line); line = w; }
        else line = trial;
      });
      if (line) out.push(line);
    });
    return out;
  }

  function parseSteps(answer) {
    var steps = [];
    String(answer || "").replace(/\r/g, "").split("\n").forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      line = line.replace(/^[*•\-–—]\s*/, "").replace(/^\d+[.)\-]\s*/, "").replace(/^[٠-٩]+[.)\-]\s*/, "");
      line = line.replace(/\*\*/g, "").replace(/`/g, "").trim();
      if (line) steps.push(line);
    });
    if (!steps.length) steps.push("مفيش تفاصيل إضافية.");
    return steps.slice(0, 20);
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function loadImage(src) {
    return new Promise(function (resolve) {
      if (!src) return resolve(null);
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = src;
    });
  }

  async function buildSolutionCard(opts) {
    opts = opts || {};
    var F = fontOf(opts.font);
    var AR = F.stack;
    var question = String(opts.question || "").trim();
    var steps = parseSteps(opts.answer);
    await ensureFonts(F.name);
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }

    var illus = await loadImage(opts.imageSrc);
    var hasIllus = !!(illus && illus.width);
    var m = document.createElement("canvas").getContext("2d");
    if ("direction" in m) m.direction = "rtl";

    var IL_W = 600, GAP = 48;
    var colX = PAD + (hasIllus ? IL_W + GAP : 0);
    var colW = W - PAD - colX;
    var top = HEAD + 34;
    var availH = H - FOOT - top;

    // السؤال
    var QFS = hasIllus ? 52 : 60, QLH = hasIllus ? 74 : 86;
    m.font = "700 " + QFS + "px " + AR;
    var qLines = question ? wrap(m, plainFormula(question), colW - 56) : [];
    var qBoxH = qLines.length ? qLines.length * QLH + 56 : 0;

    // الخطوات: نجرّب أحجام لحد ما تناسب
    var availSteps = availH - qBoxH - 24;
    var chosen = null;
    var sizes = hasIllus ? [46, 44, 42, 40, 38, 36, 34, 32, 30, 28] : [58, 56, 54, 52, 50, 48, 46, 44, 42, 40, 38, 36];
    for (var si = 0; si < sizes.length && !chosen; si++) {
      var fs = sizes[si], lh = Math.round(fs * 1.55);
      m.font = "500 " + fs + "px " + AR;
      var perStep = steps.map(function (s) { return wrap(m, plainFormula(s), colW - 78); });
      var total = perStep.reduce(function (a, b) { return a + b.length; }, 0);
      var h = total * lh + steps.length * 22;
      if (h <= availSteps) chosen = { fs: fs, lh: lh, lines: perStep, h: h };
    }
    if (!chosen) {
      var fs2 = 30, lh2 = 46, acc = 0, keep = [];
      m.font = "500 " + fs2 + "px " + AR;
      for (var k = 0; k < steps.length; k++) {
        var ls = wrap(m, steps[k] ? plainFormula(steps[k]) : steps[k], colW - 78);
        if (acc + ls.length * lh2 + 22 > availSteps) break;
        acc += ls.length * lh2 + 22; keep.push(ls);
      }
      chosen = { fs: fs2, lh: lh2, lines: keep, h: acc };
    }

    var c = document.createElement("canvas");
    c.width = W; c.height = H;
    var ctx = c.getContext("2d");
    ctx.direction = "rtl"; ctx.textAlign = "right"; ctx.textBaseline = "top";

    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#ffffff"); bg.addColorStop(1, "#f2f6fb");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

    // هيدر
    var bar = ctx.createLinearGradient(0, 0, W, HEAD);
    bar.addColorStop(0, "#0f766e"); bar.addColorStop(1, "#115e59");
    ctx.fillStyle = bar; ctx.fillRect(0, 0, W, HEAD);
    ctx.fillStyle = "#ffffff"; ctx.font = "700 50px " + AR;
    ctx.fillText("نِبراس", W - PAD, 26);
    ctx.beginPath(); ctx.arc(PAD + 34, HEAD / 2, 30, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fill();
    ctx.beginPath(); ctx.arc(PAD + 34, HEAD / 2, 13, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.textAlign = "left";
    ctx.font = "600 24px " + AR; ctx.fillStyle = "rgba(255,255,255,.82)";
    ctx.fillText("حل بالخطوات", PAD + 86, 40);
    ctx.textAlign = "right";

    // عمود النص (يمين)
    var y = top;
    if (qLines.length) {
      ctx.fillStyle = "#eaf2f1";
      roundRect(ctx, colX, y, colW, qBoxH - 18, 22); ctx.fill();
      ctx.fillStyle = "#0b3b38"; ctx.font = "700 " + QFS + "px " + AR;
      var qy = y + 22;
      qLines.forEach(function (l) { drawRtlLine(ctx, l, W - PAD - 28, qy); qy += QLH; });
      y += qBoxH;
    }

    var n = 0;
    for (var i = 0; i < chosen.lines.length; i++) {
      var lines = chosen.lines[i];
      var blockH = lines.length * chosen.lh;
      if (y + blockH > H - FOOT) break;
      n++;
      ctx.beginPath(); ctx.arc(W - PAD - 24, y + chosen.fs * 0.62, 22, 0, Math.PI * 2);
      ctx.fillStyle = "#0f766e"; ctx.fill();
      ctx.fillStyle = "#ffffff"; ctx.font = "700 24px " + AR; ctx.textAlign = "center";
      ctx.fillText(String(n), W - PAD - 24, y + chosen.fs * 0.62 - 16);
      ctx.textAlign = "right";
      ctx.fillStyle = "#1f2937"; ctx.font = "500 " + chosen.fs + "px " + AR;
      var ly = y;
      lines.forEach(function (l) { drawRtlLine(ctx, l, W - PAD - 64, ly); ly += chosen.lh; });
      y += blockH + 22;
    }

    // الرسمة (شمال) + التوقيع تحتها
    if (hasIllus) {
      var IL_H = 600, iy = top;
      ctx.save();
      roundRect(ctx, PAD, iy, IL_W, IL_H, 24); ctx.clip();
      ctx.fillStyle = "#ffffff"; ctx.fillRect(PAD, iy, IL_W, IL_H);
      var sR = Math.max(IL_W / illus.width, IL_H / illus.height);
      var sw = IL_W / sR, sh = IL_H / sR;
      ctx.drawImage(illus, (illus.width - sw) / 2, (illus.height - sh) / 2, sw, sh, PAD, iy, IL_W, IL_H);
      ctx.restore();
      ctx.strokeStyle = "#dbe3ec"; ctx.lineWidth = 2;
      roundRect(ctx, PAD, iy, IL_W, IL_H, 24); ctx.stroke();

      var sy = iy + IL_H + 34;
      ctx.fillStyle = "#0f766e"; ctx.fillRect(PAD, sy, 46, 3);
      ctx.fillStyle = "#0b3b38"; ctx.font = "600 34px " + LATIN;
      ctx.textAlign = "left";
      ctx.fillText(SIGN, PAD, sy + 16);
      ctx.fillStyle = "#94a3b8"; ctx.font = "500 20px " + LATIN;
      ctx.fillText("nibras-2027.pages.dev", PAD, sy + 60);
      ctx.textAlign = "right";
    }

    // فوتر
    ctx.fillStyle = "#94a3b8"; ctx.font = "600 22px " + AR;
    ctx.fillText("مساعد نِبراس", W - PAD, H - 46);
    ctx.textAlign = "right";

    return c.toDataURL("image/jpeg", 0.93);
  }


  // بنبني طلب الرسمة من المصطلحات العلمية في السؤال (مش نص السؤال كامل) + نمط diagram صريح
  var STOP = ["اشرح","اشرحلي","وضح","وضحلي","ليه","إزاي","ازاي","كيف","هل","ما","ماذا","لماذا","في","من","على","عن","إلى","الى","بين","الفرق","و","أو","او","ثم","مع","هو","هي","اللي","التي","الذي","يا","قولي","قول","بمثال","مثال","سطر","الخلاصة","لخص","لخصلي","اختصر","احسب","اوجد","أوجد","قارن","امتى","the","of","and","in","on","to","a","an","what","why","how","explain","compare"];
  function imagePromptFor(question) {
    var words = String(question || "").replace(/[؟?.,،:;!()«»"'\[\]]/g, " ").split(/\s+/).filter(Boolean);
    var keep = words.filter(function (w) {
      var bare = w.replace(/^(وال|بال|كال|فال|ال)/, "");
      return bare.length > 2 && STOP.indexOf(w) < 0 && STOP.indexOf(bare) < 0;
    });
    var terms = keep.slice(0, 12).join(" ");
    return "clean minimal flat vector DIAGRAM illustrating this school science idea, bold simple shapes, soft colors, white background, schematic, no text, no letters, no numbers, no labels. idea: " + (terms || String(question || "").slice(0, 120));
  }

  window.buildImagePrompt = imagePromptFor;
  window.buildSolutionCard = buildSolutionCard;
  window.solutionCardSteps = parseSteps;
})();
