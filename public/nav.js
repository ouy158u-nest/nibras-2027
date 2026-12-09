/* قائمة الموقع بثلاث أشكال، والمستخدم يختار:
   1 = درج جانبي + ٤ عناصر أساسية فوق
   2 = درج جانبي + شريط سفلي بخمسة عناصر
   3 = درج جانبي بس (زر ☰ في الهيدر)
   الشكل بيتحفظ على الجهاز، وبيتغيّر من ?nav=1|2|3 أو من نفس الدرج. */
(function () {
  var GROUPS = [
    { title: "تعلّم", tabs: ["home", "subjects", "summaries", "library"] },
    { title: "تدرّب", tabs: ["bank", "exams", "mistakes", "cards", "focus"] },
    { title: "المساعد", tabs: ["ai", "photo"] },
    { title: "أدوات وحساب", tabs: ["analytics", "plan", "settings"] }
  ];
  var PRIMARY = ["home", "subjects", "ai", "plan"];
  var BOTTOM = ["home", "subjects", "ai", "bank"];
  var LABEL = {};
  var root = document.documentElement;

  function readNav() {
    var q = (location.search.match(/[?&]nav=([123])/) || [])[1];
    if (q) { try { localStorage.setItem("nbrs_nav", q); } catch (e) {} return q; }
    try { return localStorage.getItem("nbrs_nav") || "1"; } catch (e) { return "1"; }
  }

  function labels() {
    var nav = document.getElementById("nav");
    if (!nav) return;
    [].slice.call(nav.querySelectorAll("button[data-tab]")).forEach(function (b) {
      LABEL[b.dataset.tab] = b.textContent.trim();
    });
  }

  function build() {
    var variant = readNav();
    root.setAttribute("data-nav", variant);
    labels();

    var header = document.querySelector("header.top .wrap");
    if (!header) return;
    // الشريط ده موجود في الـHTML من أول رسم — بنعيد استخدامه، ومش بنمسحه ونعيد بناءه
    // كل مرة (ده كان بيخلي شكل الهيدر يتغيّر من ريفريش لريفريش).
    var bar = header.querySelector(".nav-primary");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "nav-primary";
      header.appendChild(bar);
    }
    var burger = document.getElementById("navBurger") || header.querySelector(".nav-burger");
    if (!burger) {
      burger = document.createElement("button");
      burger.type = "button"; burger.className = "nav-burger"; burger.id = "navBurger";
      burger.setAttribute("aria-label", "القائمة");
      burger.textContent = "☰";
    }
    if (!burger.dataset.wired) {
      burger.dataset.wired = "1";
      burger.addEventListener("click", function () { openDrawer(true); });
    }
    if (!bar.dataset.wired) {
      bar.dataset.wired = "1";
      bar.addEventListener("click", function (e) {
        var b = e.target && e.target.closest ? e.target.closest("button[data-tab]") : null;
        if (b) window.goTab(b.dataset.tab);
      });
    }
    function putBurger() { if (bar.firstChild !== burger) bar.insertBefore(burger, bar.firstChild); }
    if (variant === "3" || variant === "2") {
      // درج بس أو شريط سفلي: الشريط العلوي بيفضل فيه الزرار لوحده
      [].slice.call(bar.querySelectorAll("button[data-tab]")).forEach(function (b) { b.remove(); });
      putBurger();
    } else {
      PRIMARY.forEach(function (t) {
        if (bar.querySelector('button[data-tab="' + t + '"]')) return;
        var b = document.createElement("button");
        b.type = "button"; b.dataset.tab = t; b.textContent = LABEL[t] || t;
        bar.appendChild(b);
      });
      putBurger();
    }

    // الشريط السفلي
    var bottom = document.querySelector(".nav-bottom");
    if (!bottom) {
      bottom = document.createElement("div");
      bottom.className = "nav-bottom";
      document.body.appendChild(bottom);
    }
    bottom.innerHTML = "";
    var row = document.createElement("div");
    row.className = "row";
    BOTTOM.forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button"; b.dataset.tab = t;
      b.innerHTML = '<span class="ico">•</span><span>' + (LABEL[t] || t) + "</span>";
      b.addEventListener("click", function () { window.goTab(t); });
      row.appendChild(b);
    });
    var more = document.createElement("button");
    more.type = "button";
    more.innerHTML = '<span class="ico">☰</span><span>المزيد</span>';
    more.addEventListener("click", function () { openDrawer(true); });
    row.appendChild(more);
    bottom.appendChild(row);

    buildDrawer(variant);
    syncActive(currentTab());
  }

  function currentTab() {
    var act = document.querySelector("#nav button.active");
    return act ? act.dataset.tab : "home";
  }

  var ICONS = {
    home: '<path d="M3 10.6 12 3.2l9 7.4"/><path d="M5.4 9.4V20.8h13.2V9.4"/>',
    subjects: '<path d="M4 5.6A2.6 2.6 0 0 1 6.6 3H20v14.6H6.6A2.6 2.6 0 0 0 4 20.2z"/><path d="M4 20.2A2.6 2.6 0 0 1 6.6 17.6H20V21H6.6"/>',
    summaries: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M9.6 12.4h5M9.6 16.2h5"/>',
    library: '<path d="M3 7.6A1.6 1.6 0 0 1 4.6 6H9l2 2.4h8.4A1.6 1.6 0 0 1 21 10v8.4A1.6 1.6 0 0 1 19.4 20H4.6A1.6 1.6 0 0 1 3 18.4z"/>',
    bank: '<path d="M4 6.5h16M4 12h16M4 17.5h9.5"/><circle cx="18.6" cy="17.5" r="1.7"/>',
    exams: '<rect x="5" y="4" width="14" height="17" rx="2.2"/><path d="M9 4V3.2A1.4 1.4 0 0 1 10.4 1.8h3.2A1.4 1.4 0 0 1 15 3.2V4"/><path d="M8.6 9.6h6.8M8.6 13.4h4.6"/>',
    mistakes: '<path d="M6 3h9l4 4v14H6z"/><path d="M9.4 12.2l1.9 1.9 3.4-3.4"/>',
    cards: '<rect x="3" y="6.4" width="12" height="13.6" rx="2.2"/><path d="M7 3.4h10a2 2 0 0 1 2 2v10.4"/>',
    focus: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4V12l3.2 2.1"/>',
    ai: '<path d="M11.4 3.4 12.9 8.4 17.9 9.9 12.9 11.4 11.4 16.4 9.9 11.4 4.9 9.9 9.9 8.4z"/><path d="M18.3 15.6 19 18.2l2.6.7-2.6.7-.7 2.6-.7-2.6-2.6-.7 2.6-.7z"/>',
    photo: '<path d="M4 9A2 2 0 0 1 6 7h1.7l1.2-2h6.2l1.2 2H18a2 2 0 0 1 2 2v8.2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="13.2" r="3.4"/>',
    analytics: '<path d="M4.4 20V3.6"/><path d="M4.4 20h15.2"/><rect x="7.4" y="12" width="3" height="5"/><rect x="12.4" y="8" width="3" height="9"/><rect x="17.4" y="10.4" width="3" height="6.6"/>',
    plan: '<rect x="3.6" y="5.2" width="16.8" height="15" rx="2.2"/><path d="M3.6 10.2h16.8M8.2 3.2v4M15.8 3.2v4"/><path d="M8.6 14h3.2"/>',
    settings: '<circle cx="12" cy="12" r="3.1"/><path d="M12 3.4v2.3M12 18.3v2.3M4.9 7.8l2 1.1M17.1 15.1l2 1.1M4.9 16.2l2-1.1M17.1 8.9l2-1.1"/>'
  };

  function icon(t) {
    var p = ICONS[t] || ICONS.bank;
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }

  function buildDrawer(variant) {
    var d = document.querySelector(".nav-drawer");
    if (!d) {
      d = document.createElement("div");
      d.className = "nav-drawer";
      d.innerHTML = '<div class="scrim"></div><div class="panel" role="dialog" aria-modal="true" aria-label="قائمة الموقع"><div class="panel-head"></div><div class="panel-body"></div><div class="panel-foot"></div></div>';
      document.body.appendChild(d);
      d.querySelector(".scrim").addEventListener("click", function () { openDrawer(false); });
    }
    var head = d.querySelector(".panel-head");
    var body = d.querySelector(".panel-body");
    var foot = d.querySelector(".panel-foot");

    head.innerHTML = '<div class="dw-brand"><span class="dw-name">نِبراس</span><span class="dw-sub">تالتة ثانوي 2027</span></div>';
    var close = document.createElement("button");
    close.type = "button"; close.className = "dw-close";
    close.setAttribute("aria-label", "إغلاق القائمة"); close.innerHTML = "&times;";
    close.addEventListener("click", function () { openDrawer(false); });
    head.appendChild(close);

    body.innerHTML = "";
    GROUPS.forEach(function (g) {
      var box = document.createElement("div");
      box.className = "nav-group";
      var h = document.createElement("h4");
      h.textContent = g.title;
      box.appendChild(h);
      g.tabs.forEach(function (t) {
        if (!LABEL[t]) return;
        var b = document.createElement("button");
        b.type = "button"; b.dataset.tab = t;
        b.innerHTML = '<span class="dw-ico">' + icon(t) + '</span><span class="dw-label">' + LABEL[t] + "</span>";
        b.addEventListener("click", function () { window.goTab(t); openDrawer(false); });
        box.appendChild(b);
      });
      body.appendChild(box);
    });

    var vbox = document.createElement("div");
    vbox.className = "nav-variants";
    var vh = document.createElement("h4");
    vh.textContent = "شكل القائمة";
    vbox.appendChild(vh);
    var vrow = document.createElement("div");
    vrow.className = "nav-variants-row";
    [["1", "درج + ٤ فوق"], ["2", "درج + شريط سفلي"], ["3", "درج بس"]].forEach(function (pair) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = pair[1];
      if (pair[0] === variant) b.className = "on";
      b.addEventListener("click", function () { setVariant(pair[0]); });
      vrow.appendChild(b);
    });
    vbox.appendChild(vrow);
    body.appendChild(vbox);

    // فوتر الدرج: مفتاح الوضع الليلي جوه القائمة (اللمبة اللي في الهيدر بتختفي
    // وقت ما الدرج مفتوح، فالمستخدم لازم يلاقي المفتاح هنا).
    foot.innerHTML = "";
    var th = document.createElement("button");
    th.type = "button"; th.className = "dw-theme";
    function paintTheme() {
      var dark = document.documentElement.getAttribute("data-theme") === "dark";
      th.innerHTML = '<span class="dw-ico">' + (dark
        ? '<path d="M20.4 14.6A8.6 8.6 0 0 1 9.4 3.6 8.6 8.6 0 1 0 20.4 14.6z"/>'
        : '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.4M12 19v2.4M4.2 12H1.8M22.2 12h-2.4M6.3 6.3 4.6 4.6M19.4 19.4l-1.7-1.7M6.3 17.7 4.6 19.4M19.4 4.6l-1.7 1.7"/>') + '</span><span class="dw-label">الوضع الليلي</span><span class="dw-switch' + (dark ? " on" : "") + '" aria-hidden="true"></span>';
      th.setAttribute("aria-pressed", dark ? "true" : "false");
    }
    paintTheme();
    th.addEventListener("click", function () {
      if (window.NibrasTheme && window.NibrasTheme.toggle) window.NibrasTheme.toggle();
      paintTheme();
    });
    foot.appendChild(th);

    syncActive(currentTab());
  }

  function setVariant(v) {
    try { localStorage.setItem("nbrs_nav", v); } catch (e) {}
    build();
    openDrawer(true);
    if (window.toast) window.toast("شكل القائمة بقى: " + ({ "1": "درج + ٤ فوق", "2": "درج + شريط سفلي", "3": "درج بس" }[v]));
  }

  function openDrawer(on) {
    var d = document.querySelector(".nav-drawer");
    if (!d) return;
    d.classList.toggle("open", !!on);
    document.body.style.overflow = on ? "hidden" : "";
    // الشريط العلوي بيتخفي وقت ما الدرج مفتوح: كان بيتحول لبقعاية سودا في
    // الكورنر (الهيدر الغامق تحت طبقة التعتيم) وكانت بتلخبط الشكل.
    document.body.classList.toggle("nav-open", !!on);
    if (on) {
      // التركيز على الدرج نفسه مش على أول زرار: الفوكس على الزرار كان بيرسم
      // حلقة خضرا تقيلة على العنصر النشط وتبان كأنها غلطة في التصميم.
      var panel = d.querySelector(".panel");
      if (panel) {
        panel.setAttribute("tabindex", "-1");
        try { panel.focus({ preventScroll: true }); } catch (e) {}
      }
    }
  }

  function syncActive(tab) {
    [].slice.call(document.querySelectorAll(".nav-primary button[data-tab], .nav-bottom button[data-tab], .nav-group button[data-tab]")).forEach(function (b) {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
  }

  function boot() {
    if (!document.getElementById("nav")) return;
    build();
    var nav = document.getElementById("nav");
    if (nav) {
      new MutationObserver(function () { syncActive(currentTab()); })
        .observe(nav, { subtree: true, attributes: true, attributeFilter: ["class"] });
    }
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") openDrawer(false); });
  }

  window.NibrasNav = { build: build, setVariant: setVariant, open: openDrawer, GROUPS: GROUPS };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("load", boot);
})();
