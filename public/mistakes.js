/* دفتر الأخطاء — الفكرة من مشاريع مفتوحة المصدر (exam-platform)، والكود مكتوب
   من الأول هنا. كل حاجة بتتحفظ على جهاز الطالب بس (localStorage)، مفيش سيرفر. */
(function (root) {
  var KEY = "nbrs_mistakes_v1";
  var MAX = 300;

  function store(s) { return s || (root && root.localStorage) || null; }

  function read(s) {
    var st = store(s);
    if (!st) return [];
    try {
      var raw = JSON.parse(st.getItem(KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (m) { return m && typeof m.q === "string" && m.q.trim(); });
    } catch (e) { return []; }
  }

  function write(list, s) {
    var st = store(s);
    var clean = (Array.isArray(list) ? list : []).slice(0, MAX);
    if (!st) return clean;
    try { st.setItem(KEY, JSON.stringify(clean)); } catch (e) {}
    return clean;
  }

  function keyOf(m) {
    return String((m && m.q) || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function add(item, s) {
    if (!item || typeof item.q !== "string" || !item.q.trim()) return read(s);
    var list = read(s);
    var k = keyOf(item);
    var dup = null;
    for (var i = 0; i < list.length; i++) { if (keyOf(list[i]) === k) { dup = list[i]; break; } }
    if (dup) {
      dup.tries = (dup.tries || 1) + 1;
      dup.ts = Date.now();
      return write(list, s);
    }
    list.unshift({
      id: "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      q: item.q.trim(),
      choices: Array.isArray(item.choices) ? item.choices.slice(0, 6) : [],
      correct: typeof item.correct === "number" ? item.correct : null,
      yourAnswer: typeof item.yourAnswer === "number" ? item.yourAnswer : null,
      explanation: item.explanation ? String(item.explanation).slice(0, 600) : "",
      topic: item.topic ? String(item.topic).slice(0, 60) : "",
      source: item.source ? String(item.source).slice(0, 40) : "",
      ts: Date.now(),
      tries: 1
    });
    return write(list, s);
  }

  function addMany(items, s) {
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i++) add(list[i], s);
    return read(s);
  }

  function remove(id, s) {
    return write(read(s).filter(function (m) { return m.id !== id; }), s);
  }

  function clear(s) { return write([], s); }

  function stats(s) {
    var list = read(s);
    var byTopic = {};
    for (var i = 0; i < list.length; i++) {
      var t = list[i].topic || "غير محدد";
      byTopic[t] = (byTopic[t] || 0) + 1;
    }
    return { count: list.length, byTopic: byTopic };
  }

  var api = { KEY: KEY, MAX: MAX, read: read, write: write, add: add, addMany: addMany, remove: remove, clear: clear, stats: stats, keyOf: keyOf };
  root.NibrasMistakes = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
