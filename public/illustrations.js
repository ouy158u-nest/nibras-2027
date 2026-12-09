/* مكتبة رسومات SVG محلية — صفر حصة، صفر فلوس، وبتشتغل أوفلاين.
   كل رسمة مسطحة بألوان الموقع (أخضر/كريمي/أمبر) وفيها صفر نص جوه الصورة.
   الاستخدام: NibrasIllustrations.dataUrl(text) -> data:image/svg+xml;base64,... أو "" */
(function (root) {
  "use strict";
  var C = {
    green: "#0A6146", green2: "#0E7A5A", teal: "#0f766e", amber: "#E9A11F", amber2: "#F7C256",
    cream: "#FAF7F1", line: "#DED6C6", ink: "#1B2621", soft: "#E7F3EF", water: "#BFE3D8", red: "#C2410C", blue: "#1D4ED8", grey: "#9AA6A0"
  };
  function frame(inner) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">' +
      '<rect width="600" height="600" rx="30" fill="' + C.cream + '"/>' +
      '<rect x="18" y="18" width="564" height="564" rx="22" fill="none" stroke="' + C.line + '" stroke-width="2"/>' +
      inner + "</svg>";
  }
  function liquid(x, y, w, h, color) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + Math.min(10, w / 2) + '" fill="' + color + '"/>';
  }

  var ART = {
    /* ===== كيمياء ===== */
    testtubes: {
      label: "أنابيب اختبار",
      kw: ["أنابيب", "أنبوبة", "انابيب", "اختبار", "test tube", "tubes", "محلول", "كواشف", "كاشف"],
      svg: frame(
        '<rect x="150" y="140" width="70" height="300" rx="35" fill="#fff" stroke="' + C.green + '" stroke-width="7"/>' +
        liquid(158, 300, 54, 130, C.water) +
        '<rect x="265" y="110" width="70" height="330" rx="35" fill="#fff" stroke="' + C.green + '" stroke-width="7"/>' +
        liquid(273, 250, 54, 180, C.amber2) +
        '<rect x="380" y="160" width="70" height="280" rx="35" fill="#fff" stroke="' + C.green + '" stroke-width="7"/>' +
        liquid(388, 320, 54, 110, C.green2) +
        '<rect x="120" y="455" width="360" height="14" rx="7" fill="' + C.line + '"/>')
    },
    flask: {
      label: "دورق مخروطي",
      kw: ["دورق", "مخروطي", "قارورة", "flask", "beaker", "كأس", "معمل"],
      svg: frame(
        '<path d="M250 120h100v90l95 250a30 30 0 0 1-28 40H183a30 30 0 0 1-28-40l95-250z" fill="#fff" stroke="' + C.green + '" stroke-width="8"/>' +
        '<path d="M215 370h170l52 90a22 22 0 0 1-20 30H183a22 22 0 0 1-20-30z" fill="' + C.water + '"/>' +
        '<rect x="240" y="100" width="120" height="26" rx="13" fill="' + C.green + '"/>' +
        '<circle cx="300" cy="430" r="10" fill="' + C.amber + '"/>' +
        '<circle cx="265" cy="405" r="7" fill="' + C.amber + '"/>')
    },
    balance: {
      label: "ميزان",
      kw: ["ميزان", "وزن", "كتلة", "balance", "scale", "جرام", "معايرة كتلة"],
      svg: frame(
        '<rect x="286" y="180" width="28" height="300" rx="10" fill="' + C.green + '"/>' +
        '<rect x="170" y="470" width="260" height="24" rx="12" fill="' + C.green2 + '"/>' +
        '<rect x="130" y="196" width="340" height="18" rx="9" fill="' + C.teal + '"/>' +
        '<circle cx="300" cy="205" r="26" fill="' + C.amber + '"/>' +
        '<path d="M150 214v40M450 214v40" stroke="' + C.grey + '" stroke-width="8"/>' +
        '<path d="M90 300h120a60 60 0 0 1-120 0z" fill="' + C.water + '" stroke="' + C.green + '" stroke-width="6"/>' +
        '<path d="M390 300h120a60 60 0 0 1-120 0z" fill="' + C.amber2 + '" stroke="' + C.green + '" stroke-width="6"/>')
    },
    reaction: {
      label: "تفاعل ولهب",
      kw: ["تفاعل", "لهب", "احتراق", "حرارة", "reaction", "flame", "burn", "أكسدة", "اختزال", "طاقة"],
      svg: frame(
        '<rect x="240" y="380" width="120" height="120" rx="16" fill="' + C.green + '"/>' +
        '<rect x="268" y="352" width="64" height="40" rx="8" fill="' + C.grey + '"/>' +
        '<path d="M300 130c40 60 70 80 70 130a70 70 0 0 1-140 0c0-50 30-70 70-130z" fill="' + C.amber + '"/>' +
        '<path d="M300 205c20 30 34 40 34 66a34 34 0 0 1-68 0c0-26 14-36 34-66z" fill="' + C.amber2 + '"/>' +
        '<circle cx="190" cy="300" r="14" fill="' + C.teal + '" opacity=".7"/>' +
        '<circle cx="412" cy="270" r="10" fill="' + C.teal + '" opacity=".6"/>')
    },
    precipitate: {
      label: "محلول وراسب",
      kw: ["راسب", "ترسيب", "محلول", "ذوبان", "precipitate", "solution", "كشف", "أنيون", "كاتيون"],
      svg: frame(
        '<path d="M180 150h240v270a40 40 0 0 1-40 40H220a40 40 0 0 1-40-40z" fill="#fff" stroke="' + C.green + '" stroke-width="8"/>' +
        '<path d="M188 260h224v160a32 32 0 0 1-32 32H220a32 32 0 0 1-32-32z" fill="' + C.water + '"/>' +
        '<circle cx="250" cy="430" r="12" fill="' + C.amber + '"/>' +
        '<circle cx="300" cy="442" r="15" fill="' + C.amber + '"/>' +
        '<circle cx="352" cy="428" r="11" fill="' + C.amber + '"/>' +
        '<circle cx="320" cy="405" r="9" fill="' + C.amber2 + '"/>')
    },
    periodic: {
      label: "جدول دوري",
      kw: ["جدول دوري", "عنصر", "عناصر", "periodic", "element", "دورة", "مجموعة", "فلز", "لافلز"],
      svg: frame(
        '<g fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="4">' +
        '<rect x="120" y="170" width="70" height="70" rx="10"/><rect x="200" y="170" width="70" height="70" rx="10"/>' +
        '<rect x="360" y="170" width="70" height="70" rx="10"/><rect x="120" y="250" width="70" height="70" rx="10"/>' +
        '<rect x="280" y="250" width="70" height="70" rx="10"/><rect x="360" y="250" width="70" height="70" rx="10"/>' +
        '<rect x="200" y="330" width="70" height="70" rx="10"/><rect x="280" y="330" width="70" height="70" rx="10"/>' +
        '<rect x="360" y="330" width="70" height="70" rx="10"/></g>' +
        '<rect x="280" y="170" width="70" height="70" rx="10" fill="' + C.amber + '"/>' +
        '<rect x="120" y="410" width="310" height="26" rx="13" fill="' + C.line + '"/>')
    },

    /* ===== فيزياء ===== */
    circuit: {
      label: "دايرة كهربية",
      kw: ["دايرة", "دائرة", "كهرب", "بطارية", "لمبة", "circuit", "battery", "lamp", "تيار", "فولت", "أمبير"],
      svg: frame(
        '<path d="M160 170h280v260H160z" fill="none" stroke="' + C.green + '" stroke-width="10"/>' +
        '<rect x="262" y="150" width="76" height="40" rx="6" fill="#fff" stroke="' + C.green + '" stroke-width="6"/>' +
        '<path d="M300 152v36" stroke="' + C.green + '" stroke-width="6"/>' +
        '<circle cx="160" cy="300" r="46" fill="' + C.amber2 + '" stroke="' + C.green + '" stroke-width="7"/>' +
        '<path d="M160 270v60M130 300h60" stroke="' + C.amber + '" stroke-width="7"/>' +
        '<rect x="380" y="410" width="70" height="34" rx="6" fill="' + C.teal + '"/>')
    },
    resistor: {
      label: "مقاومة",
      kw: ["مقاومة", "أوم", "resistor", "ohm", "سلك", "توالي", "توازي"],
      svg: frame(
        '<path d="M90 300h110l26-46 44 92 44-92 44 92 26-46h126" fill="none" stroke="' + C.green + '" stroke-width="12" stroke-linejoin="round"/>' +
        '<circle cx="120" cy="300" r="12" fill="' + C.amber + '"/>' +
        '<circle cx="480" cy="300" r="12" fill="' + C.amber + '"/>' +
        '<rect x="230" y="360" width="140" height="26" rx="13" fill="' + C.soft + '"/>')
    },
    magnet: {
      label: "مغناطيس ومجال",
      kw: ["مغناطيس", "مجال", "مغناطيسي", "magnet", "field", "قطب", "شمال", "جنوب"],
      svg: frame(
        '<path d="M200 190v150a100 100 0 0 0 200 0V190h-70v150a30 30 0 0 1-60 0V190z" fill="' + C.green + '"/>' +
        '<rect x="200" y="190" width="70" height="60" fill="' + C.amber + '"/>' +
        '<rect x="330" y="190" width="70" height="60" fill="' + C.amber + '"/>' +
        '<path d="M150 330c-30 60-20 120 40 150M450 330c30 60 20 120-40 150" fill="none" stroke="' + C.teal + '" stroke-width="7" stroke-dasharray="14 12"/>')
    },
    incline: {
      label: "عربة على مستوى مائل",
      kw: ["مستوى مائل", "عربة", "منحدر", "incline", "cart", "قوة", "احتكاك", "تسارع"],
      svg: frame(
        '<path d="M110 460h380L110 240z" fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="8"/>' +
        '<g transform="rotate(-29 250 350)"><rect x="215" y="320" width="86" height="56" rx="8" fill="' + C.amber + '"/>' +
        '<circle cx="232" cy="382" r="14" fill="' + C.ink + '"/><circle cx="286" cy="382" r="14" fill="' + C.ink + '"/></g>' +
        '<path d="M300 300l60-30" stroke="' + C.teal + '" stroke-width="8" marker-end="url(#a)"/>' +
        '<defs><marker id="a" markerWidth="10" markerHeight="10" refX="6" refY="3" orient="auto"><path d="M0 0l8 3-8 3z" fill="' + C.teal + '"/></marker></defs>')
    },
    lens: {
      label: "عدسة وشعاع",
      kw: ["عدسة", "ضوء", "انكسار", "lens", "light", "شعاع", "بؤرة", "انعكاس", "مرآة"],
      svg: frame(
        '<ellipse cx="300" cy="300" rx="46" ry="150" fill="' + C.water + '" stroke="' + C.green + '" stroke-width="7"/>' +
        '<path d="M90 240h170M90 360h170" stroke="' + C.amber + '" stroke-width="7"/>' +
        '<path d="M346 240l150 60M346 360l150-60" stroke="' + C.amber + '" stroke-width="7"/>' +
        '<path d="M346 300h150" stroke="' + C.teal + '" stroke-width="6" stroke-dasharray="12 10"/>' +
        '<circle cx="496" cy="300" r="9" fill="' + C.teal + '"/>')
    },
    wave: {
      label: "موجة",
      kw: ["موجة", "تردد", "طول موجي", "wave", "frequency", "صوت", "اهتزاز", "ضوء أبيض"],
      svg: frame(
        '<path d="M80 300c40-90 90-90 130 0s90 90 130 0 90-90 130 0 60 70 60 70" fill="none" stroke="' + C.green + '" stroke-width="10"/>' +
        '<path d="M80 300h460" stroke="' + C.line + '" stroke-width="4" stroke-dasharray="10 10"/>' +
        '<path d="M210 300v-90" stroke="' + C.amber + '" stroke-width="6"/>' +
        '<path d="M210 210h-24M210 210h24" stroke="' + C.amber + '" stroke-width="6"/>')
    },
    clock: {
      label: "ساعة وسرعة",
      kw: ["ساعة", "وقت", "سرعة", "زمن", "clock", "speed", "time", "ثانية", "دقيقة"],
      svg: frame(
        '<circle cx="300" cy="290" r="140" fill="#fff" stroke="' + C.green + '" stroke-width="10"/>' +
        '<path d="M300 290V200M300 290l70 40" stroke="' + C.amber + '" stroke-width="10" stroke-linecap="round"/>' +
        '<circle cx="300" cy="290" r="10" fill="' + C.green + '"/>' +
        '<path d="M240 190l-18-30M360 190l18-30" stroke="' + C.green + '" stroke-width="8"/>' +
        '<path d="M470 470h-90l30-60h60z" fill="' + C.teal + '"/>')
    },
    gravity: {
      label: "جذب وحركة",
      kw: ["جذب", "جاذبية", "سقوط", "حركة", "gravity", "motion", "كتلة وسرعة", "قذف"],
      svg: frame(
        '<circle cx="250" cy="180" r="42" fill="' + C.amber + '"/>' +
        '<path d="M250 240v180" stroke="' + C.teal + '" stroke-width="8" stroke-dasharray="16 12"/>' +
        '<path d="M250 440l-20-26h40z" fill="' + C.teal + '"/>' +
        '<rect x="120" y="450" width="360" height="20" rx="10" fill="' + C.green + '"/>' +
        '<circle cx="400" cy="270" r="30" fill="' + C.green2 + '"/>')
    },

    /* ===== أحياء ===== */
    plantcell: {
      label: "خلية نباتية",
      kw: ["خلية نباتية", "نباتية", "بلاستيدة", "plant cell", "cell wall", "جدار خلوي", "كلوروفيل"],
      svg: frame(
        '<rect x="120" y="140" width="360" height="320" rx="24" fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="10"/>' +
        '<circle cx="300" cy="300" r="62" fill="' + C.water + '" stroke="' + C.green + '" stroke-width="6"/>' +
        '<ellipse cx="200" cy="220" rx="34" ry="18" fill="' + C.green2 + '"/>' +
        '<ellipse cx="400" cy="380" rx="34" ry="18" fill="' + C.green2 + '"/>' +
        '<ellipse cx="400" cy="220" rx="28" ry="14" fill="' + C.amber2 + '"/>')
    },
    animalcell: {
      label: "خلية حيوانية",
      kw: ["خلية حيوانية", "حيوانية", "animal cell", "غشاء", "ميتوكوندريا", "نواة"],
      svg: frame(
        '<circle cx="300" cy="300" r="170" fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="10"/>' +
        '<circle cx="300" cy="300" r="64" fill="' + C.water + '" stroke="' + C.green + '" stroke-width="6"/>' +
        '<ellipse cx="200" cy="220" rx="30" ry="14" fill="' + C.amber2 + '" transform="rotate(-25 200 220)"/>' +
        '<ellipse cx="400" cy="380" rx="30" ry="14" fill="' + C.amber2 + '" transform="rotate(25 400 380)"/>' +
        '<circle cx="410" cy="220" r="16" fill="' + C.green2 + '"/>')
    },
    dna: {
      label: "DNA",
      kw: ["dna", "وراثة", "جين", "كروموسوم", "nucleic", "شريط مزدوج", "قاعدة نيتروجينية"],
      svg: frame(
        '<path d="M220 120c90 90-90 190 0 360" fill="none" stroke="' + C.green + '" stroke-width="12"/>' +
        '<path d="M380 120c-90 90 90 190 0 360" fill="none" stroke="' + C.teal + '" stroke-width="12"/>' +
        '<g stroke="' + C.amber + '" stroke-width="8">' +
        '<path d="M240 170h120"/><path d="M258 240h84"/><path d="M262 310h76"/><path d="M258 380h84"/><path d="M240 440h120"/></g>')
    },
    mitosis: {
      label: "انقسام ميتوزي",
      kw: ["انقسام", "ميتوز", "mitosis", "خلايا", "تضاعف", "طور"],
      svg: frame(
        '<circle cx="160" cy="300" r="70" fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="8"/>' +
        '<path d="M160 240v120" stroke="' + C.teal + '" stroke-width="8"/>' +
        '<circle cx="330" cy="300" r="80" fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="8"/>' +
        '<path d="M330 230v140" stroke="' + C.teal + '" stroke-width="8" stroke-dasharray="14 10"/>' +
        '<circle cx="500" cy="230" r="52" fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="8"/>' +
        '<circle cx="500" cy="380" r="52" fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="8"/>' +
        '<path d="M420 300h40" stroke="' + C.amber + '" stroke-width="8"/>')
    },
    heart: {
      label: "قلب ودورة دموية",
      kw: ["قلب", "دورة دموية", "دم", "heart", "circulation", "شرايين", "أوردة"],
      svg: frame(
        '<path d="M300 470s-170-96-170-206a96 96 0 0 1 170-58 96 96 0 0 1 170 58c0 110-170 206-170 206z" fill="' + C.red + '" opacity=".85"/>' +
        '<path d="M300 210v200M232 300h136" stroke="#fff" stroke-width="10" opacity=".65"/>' +
        '<path d="M210 150c-30-30-10-70 30-70M390 150c30-30 10-70-30-70" fill="none" stroke="' + C.teal + '" stroke-width="9"/>')
    },
    leaf: {
      label: "ورقة ونبات",
      kw: ["ورقة", "نبات", "بناء ضوئي", "leaf", "plant", "photosynthesis", "يخضور", "جذور"],
      svg: frame(
        '<path d="M300 480V300" stroke="' + C.green + '" stroke-width="12"/>' +
        '<path d="M300 300c-120 0-190-80-190-190 110 0 190 70 190 190z" fill="' + C.green2 + '"/>' +
        '<path d="M300 300c120 0 190-80 190-190-110 0-190 70-190 190z" fill="' + C.teal + '"/>' +
        '<path d="M300 300V150" stroke="#fff" stroke-width="6" opacity=".7"/>' +
        '<path d="M220 470h160" stroke="' + C.amber + '" stroke-width="10" stroke-linecap="round"/>')
    },

    /* ===== عام ===== */
    book: {
      label: "كتاب وقلم",
      kw: ["كتاب", "قلم", "مذاكرة", "قراية", "book", "pen", "study", "ملخص"],
      svg: frame(
        '<path d="M120 180h180a40 40 0 0 1 40 40v240a40 40 0 0 0-40-40H120z" fill="#fff" stroke="' + C.green + '" stroke-width="8"/>' +
        '<path d="M480 180H300a40 40 0 0 0-40 40v240a40 40 0 0 1 40-40h180z" fill="#fff" stroke="' + C.green + '" stroke-width="8"/>' +
        '<path d="M300 220v240" stroke="' + C.line + '" stroke-width="6"/>' +
        '<g stroke="' + C.line + '" stroke-width="6"><path d="M150 250h110"/><path d="M150 300h110"/><path d="M340 250h110"/><path d="M340 300h110"/></g>' +
        '<path d="M430 470l60-60 26 26-60 60-34 8z" fill="' + C.amber + '"/>')
    },
    brain: {
      label: "مخ وتفكير",
      kw: ["مخ", "تفكير", "ذكاء", "brain", "mind", "حفظ", "ذاكرة", "فهم"],
      svg: frame(
        '<path d="M300 150c-70 0-120 46-120 106 0 30 12 52 12 74 0 34-26 48-26 76 0 34 30 54 66 54h136c36 0 66-20 66-54 0-28-26-42-26-76 0-22 12-44 12-74 0-60-50-106-120-106z" fill="' + C.soft + '" stroke="' + C.green + '" stroke-width="9"/>' +
        '<path d="M300 170v310" stroke="' + C.green + '" stroke-width="7" opacity=".5"/>' +
        '<g fill="none" stroke="' + C.teal + '" stroke-width="7">' +
        '<path d="M240 230c30 14 30 40 0 54"/><path d="M360 230c-30 14-30 40 0 54"/>' +
        '<path d="M232 340c30 14 30 40 0 54"/><path d="M368 340c-30 14-30 40 0 54"/></g>')
    },
    board: {
      label: "لوح وطباشير",
      kw: ["لوح", "سبورة", "طباشير", "board", "chalk", "شرح", "درس", "معادلة"],
      svg: frame(
        '<rect x="100" y="130" width="400" height="290" rx="18" fill="' + C.green + '"/>' +
        '<rect x="124" y="154" width="352" height="242" rx="10" fill="#0d3f37"/>' +
        '<g stroke="' + C.cream + '" stroke-width="8" stroke-linecap="round">' +
        '<path d="M170 220h150"/><path d="M170 270h220"/><path d="M170 320h120"/></g>' +
        '<rect x="170" y="440" width="260" height="18" rx="9" fill="' + C.line + '"/>' +
        '<rect x="300" y="424" width="60" height="14" rx="7" fill="' + C.amber + '"/>')
    }
  };

  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[إأآا]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
      .replace(/[\u064B-\u0652\u0640]/g, "")
      .replace(/[^\w\u0600-\u06FF\s]/g, " ");
  }

  /* بيرجع أفضل رسمة مطابقة أو null. المطابقة على كلمات السؤال (عربي وإنجليزي). */
  function pick(text) {
    var t = " " + norm(text) + " ";
    var best = null, bestScore = 0;
    Object.keys(ART).forEach(function (id) {
      var s = 0;
      ART[id].kw.forEach(function (k) {
        var kk = norm(k).trim();
        if (!kk) return;
        // العربي فيه "ال" ولواحق، فبنطابق كجزء من الكلمة؛ الكلمات القصيرة (٣ حروف أو أقل)
        // بنطلب حدود كلمة عشان "مخ" ما تتطابقش جوه "المخروطي".
        var hit = kk.length <= 3
          ? (t.indexOf(" " + kk) >= 0 || t.indexOf(kk + " ") >= 0)
          : t.indexOf(kk) >= 0;
        if (hit) s += kk.length > 4 ? 3 : 2;
      });
      if (s > bestScore) { bestScore = s; best = id; }
    });
    return bestScore >= 2 ? best : null;
  }


  // مشاهد نبراس المحايدة: نفس الهوية (أخضر غامق + كريمي + عنبري)، بدون أي حروف جوه الصورة
  var SCENES = [
    // ١) كتاب مفتوح + شمس
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><rect width="600" height="600" fill="#FAF7F0"/><circle cx="300" cy="240" r="160" fill="#0A6146" opacity="0.10"/><rect x="150" y="330" width="300" height="150" rx="18" fill="#0A6146" opacity="0.88"/><rect x="182" y="360" width="236" height="13" rx="6" fill="#FAF7F0" opacity="0.85"/><rect x="182" y="392" width="170" height="13" rx="6" fill="#FAF7F0" opacity="0.55"/><circle cx="432" cy="168" r="44" fill="#E9A11F" opacity="0.92"/><path d="M120 480h360" stroke="#0A6146" stroke-width="8" opacity="0.35" stroke-linecap="round"/></svg>',
    // ٢) دورق + فقاعات (كيمياء)
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><rect width="600" height="600" fill="#FAF7F0"/><rect x="255" y="110" width="90" height="30" rx="10" fill="#0A6146" opacity="0.35"/><path d="M255 140h90l60 250a60 60 0 0 1-58 72h-94a60 60 0 0 1-58-72z" fill="#0A6146" opacity="0.14"/><path d="M232 300h136l23 96a46 46 0 0 1-45 56h-92a46 46 0 0 1-45-56z" fill="#0A6146" opacity="0.72"/><circle cx="280" cy="360" r="16" fill="#FAF7F0" opacity="0.6"/><circle cx="330" cy="330" r="11" fill="#FAF7F0" opacity="0.45"/><circle cx="305" cy="404" r="9" fill="#FAF7F0" opacity="0.5"/><circle cx="420" cy="200" r="26" fill="#E9A11F" opacity="0.9"/><path d="M120 500h360" stroke="#0A6146" stroke-width="8" opacity="0.35" stroke-linecap="round"/></svg>',
    // ٣) مصباح مكتب + ورقة
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><rect width="600" height="600" fill="#FAF7F0"/><path d="M300 150 L390 240 H210 Z" fill="#0A6146" opacity="0.8"/><path d="M300 150V90" stroke="#0A6146" stroke-width="10" opacity="0.6" stroke-linecap="round"/><path d="M300 240v190" stroke="#0A6146" stroke-width="12" opacity="0.7" stroke-linecap="round"/><path d="M235 445h130" stroke="#0A6146" stroke-width="14" opacity="0.7" stroke-linecap="round"/><circle cx="300" cy="300" r="120" fill="#E9A11F" opacity="0.13"/><rect x="430" y="300" width="90" height="120" rx="10" fill="#FAF7F0" stroke="#0A6146" stroke-width="6" opacity="0.75"/><path d="M448 330h54M448 358h54M448 386h34" stroke="#0A6146" stroke-width="6" opacity="0.45" stroke-linecap="round"/></svg>',
    // ٤) ورقة نبات (أحياء)
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><rect width="600" height="600" fill="#FAF7F0"/><path d="M300 480V250" stroke="#0A6146" stroke-width="12" opacity="0.65" stroke-linecap="round"/><path d="M300 250c0-90 60-150 150-150 0 90-60 150-150 150z" fill="#0A6146" opacity="0.75"/><path d="M300 330c0-70-46-116-116-116 0 70 46 116 116 116z" fill="#0A6146" opacity="0.5"/><circle cx="430" cy="150" r="34" fill="#E9A11F" opacity="0.9"/><path d="M170 480h260" stroke="#0A6146" stroke-width="8" opacity="0.35" stroke-linecap="round"/></svg>',
    // ٥) مدارات (فيزياء/ذرة)
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><rect width="600" height="600" fill="#FAF7F0"/><circle cx="300" cy="290" r="34" fill="#E9A11F" opacity="0.95"/><ellipse cx="300" cy="290" rx="170" ry="64" fill="none" stroke="#0A6146" stroke-width="8" opacity="0.6"/><ellipse cx="300" cy="290" rx="170" ry="64" fill="none" stroke="#0A6146" stroke-width="8" opacity="0.45" transform="rotate(60 300 290)"/><ellipse cx="300" cy="290" rx="170" ry="64" fill="none" stroke="#0A6146" stroke-width="8" opacity="0.3" transform="rotate(-60 300 290)"/><circle cx="470" cy="290" r="13" fill="#0A6146" opacity="0.8"/><circle cx="215" cy="140" r="11" fill="#0A6146" opacity="0.7"/><path d="M140 500h320" stroke="#0A6146" stroke-width="8" opacity="0.3" stroke-linecap="round"/></svg>'
  ];
  var BUCKETS = [
    { re: /كيمياء|تفاعل|محلول|كأس|دورق|حمض|قاعد|أنيون|كاتيون|ذرة|عنصر|مول/, i: 1 },
    { re: /أحياء|نبات|خلية|بناء ضوئي|تنفس|ورق|بذرة|دورة/, i: 3 },
    { re: /فيزياء|حركة|قوة|كهرب|مغناطيس|موجة|ضوء|طاقة|مدار/, i: 4 },
    { re: /عربي|نحو|بلاغ|اسم|فاعل|مفعول|فعل|جملة|شعر|قصة|إنجليز|انجليز/, i: 0 },
    { re: /رياض|معادل|هندس|جبر|مثلث|دالة|تفاضل|تكامل/, i: 2 }
  ];
  function sceneIndex(text) {
    var t = String(text || "").toLowerCase();
    for (var b = 0; b < BUCKETS.length; b++) { if (BUCKETS[b].re.test(t)) return BUCKETS[b].i; }
    var h = 0; for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 9973;
    return h % SCENES.length;
  }
  function neutralSvg(text) { return SCENES[sceneIndex(text)]; }
  function sceneFor(text) {
    var svg = svgFor(text);
    return svg || neutralSvg(text);
  }

  function sceneDataUrl(text) {
    var svg = sceneFor(text);
    try { return "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg))); }
    catch (e) { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); }
  }

  function svgFor(text) {
    var id = pick(text);
    return id ? ART[id].svg : "";
  }

  function dataUrl(text) {
    var svg = svgFor(text);
    if (!svg) return "";
    try { return "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg))); }
    catch (e) { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); }
  }

  function list() { return Object.keys(ART).map(function (id) { return { id: id, label: ART[id].label }; }); }

  root.NibrasIllustrations = { pick: pick, svgFor: svgFor, sceneFor: sceneFor, dataUrl: dataUrl, sceneDataUrl: sceneDataUrl, list: list, ART: ART };
})(typeof window !== "undefined" ? window : globalThis);
