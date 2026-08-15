/**
 * Speed up /casino-list/* including VIP LC/45 and Premium LC/52.
 * SPA calls tablelist with gmid = cType from the URL (4→often 35, 45, 52…).
 */
(function () {
  "use strict";
  if (window.__CASINO_LIST_FAST__) return;
  window.__CASINO_LIST_FAST__ = true;

  function isCasinoListPath() {
    var p = String(location.pathname || "");
    return (
      /^\/casino-list/i.test(p) ||
      /^\/open-casino-list/i.test(p) ||
      /^\/live-casino-list/i.test(p) ||
      /^\/open-live-casino-list/i.test(p) ||
      /^\/slot-list/i.test(p) ||
      /^\/open-slot-list/i.test(p) ||
      /^\/fantasy-list/i.test(p) ||
      /^\/open-fantasy-list/i.test(p) ||
      /^\/aviator-list/i.test(p)
    );
  }

  function warm(path, body) {
    try {
      fetch("/api/front/" + path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {}),
      }).catch(function () {});
    } catch (e2) {}
  }

  function preloadLcIcons() {
    try {
      if (!window.__STONEEXCH_CASINO_IMG_CACHE__) {
        window.__STONEEXCH_CASINO_IMG_CACHE__ = Object.create(null);
      }
      var cache = window.__STONEEXCH_CASINO_IMG_CACHE__;
      function preload(href) {
        if (cache[href]) return;
        var img = new Image();
        img.decoding = "async";
        img.src = href;
        cache[href] = img;
      }
      [
        "goal2.jpg",
        "worli3.jpg",
        "teen62.jpg",
        "dolidana.jpg",
        "mogambo.jpg",
        "teen20.jpg",
        "teen20v1.jpg",
        "lucky7.jpg",
        "lucky5.jpg",
        "dt20.jpg",
        "card32.jpg",
        "ab20.jpg",
        "aaa.jpg",
        "roulette11.jpg",
        "roulette12.jpg",
        "roulette13.jpg",
      ].forEach(function (f) {
        preload("/static/casino_icons/lc/" + f);
      });
      // Fantasy list (SPA: /static/casino_icons/other/ + imgpath)
      [
        "aviator/1.jpg",
        "betcore/140511.jpg",
        "betcore/154912.jpg",
        "ssg/xgames/jetx.jpg",
        "ssg/xgames/cricketx.jpg",
        "ssg/xgames/balloon.jpg",
        "ssg/aviator/aviator.jpg",
        "darwin/darwin/AVIATSR.jpg",
        "bcslot/creedroomz/500000674.jpg",
        "bcslot/creedroomz/500000397.jpg",
      ].forEach(function (f) {
        preload("/static/casino_icons/other/" + f);
      });
    } catch (e) {}
  }

  function ctypeFromPath() {
    var m = String(location.pathname || "").match(
      /\/(?:open-)?(?:live-)?casino-list\/[^/]+\/(\d+)/i
    );
    return m ? Number(m[1]) : 0;
  }

  function warmAll() {
    if (!isCasinoListPath()) return;
    var ismob =
      typeof IS_MOBILE !== "undefined" && IS_MOBILE
        ? 1
        : window.innerWidth < 1280
          ? 1
          : 0;
    var ctype = ctypeFromPath();
    var onSlots = /^\/(?:open-)?slot-list/i.test(location.pathname || "");
    var onFantasy =
      /^\/(?:open-)?fantasy-list/i.test(location.pathname || "") ||
      /^\/aviator-list/i.test(location.pathname || "");
    if (onSlots) {
      warm("casino/providerlist", {});
      if (ctype) {
        warm("casino/catlist", { pid: ctype });
        warm("casino/slotlist", { cid: ctype });
      }
      return;
    }
    if (onFantasy) {
      preloadLcIcons();
      return;
    }
    warm("casino/alllist", {});
    warm("casino/providers", {});
    // Always warm Our Casino (35) — VIP/Premium fall back to it server-side.
    warm("casino/tablelist", { gmid: 35, ismob: ismob });
    warm("get_casino_table_list", { gmid: 35, ismob: ismob });
    if (ctype && ctype !== 35) {
      warm("casino/tablelist", { gmid: ctype, ismob: ismob });
      warm("get_casino_table_list", { gmid: ctype, ismob: ismob });
    }
    // Common VIP/Premium tabs
    [45, 52].forEach(function (g) {
      if (g !== ctype) warm("casino/tablelist", { gmid: g, ismob: ismob });
    });
    preloadLcIcons();
  }

  warmAll();

  window.addEventListener("popstate", function () {
    setTimeout(warmAll, 0);
  });
  try {
    var _push = history.pushState;
    var _replace = history.replaceState;
    history.pushState = function () {
      var r = _push.apply(this, arguments);
      setTimeout(warmAll, 0);
      return r;
    };
    history.replaceState = function () {
      var r = _replace.apply(this, arguments);
      setTimeout(warmAll, 0);
      return r;
    };
  } catch (eHist) {}
})();
