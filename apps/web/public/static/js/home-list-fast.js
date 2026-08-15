/**
 * Prefetch /home sports + casino APIs together (one parallel burst).
 */
(function () {
  "use strict";
  if (window.__HOME_LIST_FAST__) return;
  window.__HOME_LIST_FAST__ = true;
  if (!window.__LIVE_API__) return;

  var lastWarmAt = 0;
  var WARM_GAP_MS = 800;

  function isHomePath() {
    var p = String(location.pathname || "/").replace(/\/+$/, "") || "/";
    return (
      p === "" ||
      p === "/" ||
      p === "/home" ||
      p === "/index.html" ||
      p === "/home-page.html"
    );
  }

  function warm(url, body) {
    try {
      fetch(url, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {}),
      }).catch(function () {});
    } catch (e) {}
  }

  function preloadCasinoIcons() {
    try {
      var files = [
        "goal2.jpg",
        "worli3.jpg",
        "teen62.jpg",
        "dolidana.jpg",
        "mogambo.jpg",
        "teen20.jpg",
        "lucky7.jpg",
        "dt20.jpg",
        "card32.jpg",
        "ab20.jpg",
        "aaa.jpg",
        "lucky15.jpg",
        "teen20v1.jpg",
        "roulette12.jpg",
      ];
      if (!window.__STONEEXCH_CASINO_IMG_CACHE__) {
        window.__STONEEXCH_CASINO_IMG_CACHE__ = Object.create(null);
      }
      var cache = window.__STONEEXCH_CASINO_IMG_CACHE__;
      files.forEach(function (f) {
        var href = "/static/casino_icons/lc/" + f;
        if (cache[href]) return;
        var img = new Image();
        img.decoding = "async";
        img.src = href;
        cache[href] = img;
      });
    } catch (ePre) {}
  }

  function warmHomeFeeds() {
    if (!isHomePath()) return;
    var now = Date.now();
    if (now - lastWarmAt < WARM_GAP_MS) return;
    lastWarmAt = now;

    var tok = "";
    try {
      tok = localStorage.getItem("token") || "";
    } catch (e0) {}
    var usePrivate = !!(tok && tok.indexOf("local-") !== 0);

    function warmHighlight(etid) {
      if (usePrivate) {
        warm("/api/front/highlighthomePrivate?etid=" + etid, {
          etid: Number(etid),
        });
      } else {
        warm("/api/front/highlighthome?etid=" + etid, { etid: Number(etid) });
      }
    }

    var ismob =
      (typeof IS_MOBILE !== "undefined" && IS_MOBILE) ||
      (window.innerWidth && window.innerWidth < 1280)
        ? 1
        : 0;

    // One burst — sports + casino together (no setTimeout stagger).
    warm("/api/front/tablist", {});
    warm("/api/front/get_latest_events", {});
    warm("/api/front/treedata", {});
    ["4", "1", "2", "8", "10", "65"].forEach(warmHighlight);
    warm("/api/front/casino/tablelist", { gmid: 35, ismob: ismob });
    warm("/api/front/get_casino_table_list", { gmid: 35, ismob: ismob });
    preloadCasinoIcons();
  }

  if (isHomePath()) warmHomeFeeds();

  window.addEventListener("popstate", function () {
    setTimeout(warmHomeFeeds, 0);
  });
  document.addEventListener("click", function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
    if (!a) return;
    var href = a.getAttribute("href") || "";
    if (
      href === "/" ||
      href === "/home" ||
      href.indexOf("/home?") === 0 ||
      href.indexOf("/home/") === 0
    ) {
      setTimeout(warmHomeFeeds, 0);
    }
  });

  try {
    var _push = history.pushState;
    var _replace = history.replaceState;
    history.pushState = function () {
      var r = _push.apply(this, arguments);
      setTimeout(warmHomeFeeds, 0);
      return r;
    };
    history.replaceState = function () {
      var r = _replace.apply(this, arguments);
      setTimeout(warmHomeFeeds, 0);
      return r;
    };
  } catch (eHist) {}

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) setTimeout(warmHomeFeeds, 0);
  });
})();
