/**
 * Keep /game-details/:etid/:gmid while gamedetailPrivate is slow/empty.
 * Block SPA kick to /home (unless user clicked Home).
 * Once markets render, STOP retrying — extra polls freeze the tab.
 */
(function () {
  "use strict";
  if (window.__GAME_DETAILS_ROUTE_FIX_V5__) return;
  window.__GAME_DETAILS_ROUTE_FIX_V5__ = true;
  window.__GAME_DETAILS_ROUTE_FIX_V4__ = true;
  window.__GAME_DETAILS_ROUTE_FIX_V3__ = true;
  window.__GAME_DETAILS_ROUTE_FIX_V2__ = true;
  window.__GAME_DETAILS_ROUTE_FIX__ = true;
  if (!window.__LIVE_API__) return;

  var RETRY_MS = 4000;
  var MAX_TRIES = 12;
  var tries = 0;
  var lastKey = "";
  var histPatched = false;
  var locPatched = false;
  var retryTimer = null;
  var settled = false;

  function syncHtftOverflowFix() {
    try {
      document.body.classList.toggle("stoneexch-gd-page", onGameDetails());
    } catch (e) {}
  }

  function injectHtftOverflowCss() {
    var s = document.getElementById("stoneexch-gd-htft-overflow");
    if (!s) {
      s = document.createElement("style");
      s.id = "stoneexch-gd-htft-overflow";
      document.head.appendChild(s);
    }
    s.textContent =
      "body.stoneexch-gd-page{overflow-x:hidden!important;max-width:100vw!important}" +
      /* MATCH_ODDS / Bookmaker: 6 data cols, 2 header labels spanning 3 each */
      "body.stoneexch-gd-page .stoneexch-mo-6col .market-header{flex-wrap:nowrap!important}" +
      "body.stoneexch-gd-page .stoneexch-mo-6col .market-header .market-nation-detail{" +
      "width:calc(100% - 72%)!important;flex:0 0 calc(100% - 72%)!important;max-width:calc(100% - 72%)!important}" +
      "body.stoneexch-gd-page .stoneexch-mo-6col .market-header .market-odd-box{" +
      "width:36%!important;min-width:36%!important;flex:0 0 36%!important;max-width:36%!important}" +
      "body.stoneexch-gd-page .stoneexch-mo-6col .market-row .market-odd-box{" +
      "width:12%!important;min-width:12%!important;flex:0 0 12%!important;flex-shrink:0!important}" +
      /* Correct Score / HT/FT: wrap into a readable grid, do not squeeze */
      "body.stoneexch-gd-page .stoneexch-wide-market .market-header," +
      "body.stoneexch-gd-page .stoneexch-wide-market .market-row{flex-wrap:wrap!important;max-width:100%!important}" +
      "body.stoneexch-gd-page .stoneexch-wide-market .market-nation-detail{" +
      "width:100%!important;flex:1 1 100%!important;max-width:100%!important}" +
      "body.stoneexch-gd-page .stoneexch-wide-market .market-odd-box{" +
      "width:25%!important;min-width:72px!important;flex:1 1 72px!important;max-width:33.33%!important;" +
      "flex-shrink:0!important;box-sizing:border-box!important}";
  }

  function markMarketLayouts() {
    if (!onGameDetails()) return;
    try {
      document.querySelectorAll(".game-market").forEach(function (m) {
        m.classList.remove("stoneexch-mo-6col", "stoneexch-wide-market");
        var header = m.querySelector(".market-header");
        var row = m.querySelector(".market-row");
        if (!row) return;
        var n = row.querySelectorAll(".market-odd-box").length;
        var h = header ? header.querySelectorAll(".market-odd-box").length : 0;
        if (h === 2 && n === 6) m.classList.add("stoneexch-mo-6col");
        else if (n > 6) m.classList.add("stoneexch-wide-market");
      });
    } catch (e) {}
  }

  function onGameDetails() {
    return /\/(?:game-details|gamedetails)\//i.test(location.pathname || "");
  }

  function isHomePath(url) {
    try {
      var path = String(url || "");
      if (!path) return false;
      if (path.charAt(0) !== "/" && path.indexOf("://") >= 0) {
        path = new URL(path, location.origin).pathname;
      }
      path = path.split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
      return path === "/home" || path === "/";
    } catch (e) {
      return /\/home\/?$/i.test(String(url || "")) || String(url || "") === "/";
    }
  }

  function parseGame() {
    var m = String(location.pathname || "").match(
      /\/(?:game-details|gamedetails)\/(\d+)\/([^/?#]+)/i
    );
    if (!m) return null;
    return { etid: m[1], gmid: decodeURIComponent(m[2]) };
  }

  function gameKey() {
    var p = parseGame();
    return p ? p.etid + ":" + p.gmid : "";
  }

  function shouldBlockHomeNav() {
    return onGameDetails() && !window.__GD_ALLOW_HOME__;
  }

  function hasBetTable() {
    try {
      return !!document.querySelector(".bet-table .bet-odd, .bet-table .back, .market-header");
    } catch (e) {
      return false;
    }
  }

  function fetchGameApis() {
    var p = parseGame();
    if (!p || !p.gmid || p.gmid === "undefined" || p.gmid === "null") return;
    if (tries >= MAX_TRIES) return;
    tries += 1;
    lastKey = gameKey();
    var body = JSON.stringify({
      etid: Number(p.etid) || p.etid,
      gmid: Number(p.gmid) || p.gmid,
    });
    var qs =
      "?etid=" +
      encodeURIComponent(p.etid) +
      "&gmid=" +
      encodeURIComponent(p.gmid) +
      "&_cb=" +
      Date.now();
    ["/api/front/gamedataPrivate", "/api/front/gamedetailPrivate"].forEach(function (base) {
      try {
        fetch(base + qs, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          credentials: "same-origin",
          cache: "no-store",
        }).catch(function () {});
      } catch (e) {}
    });
  }

  function scheduleRetry(force) {
    if (!onGameDetails() || settled) return;
    if (hasBetTable()) {
      settled = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      return;
    }
    if (retryTimer && !force) return;
    if (force && retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (window.__stoneexchMarkInternalNav) {
      try {
        window.__stoneexchMarkInternalNav();
      } catch (e) {}
    }
    fetchGameApis();
    if (tries >= MAX_TRIES) return;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (!onGameDetails()) return;
      if (hasBetTable()) {
        settled = true;
        return;
      }
      scheduleRetry(false);
    }, RETRY_MS);
  }

  function patchHistory() {
    if (histPatched) return;
    histPatched = true;
    var ps = history.pushState.bind(history);
    var rs = history.replaceState.bind(history);
    history.pushState = function (state, title, url) {
      if (url != null && shouldBlockHomeNav() && isHomePath(url)) {
        scheduleRetry(true);
        return;
      }
      var ret = ps.apply(history, arguments);
      syncHtftOverflowFix();
      return ret;
    };
    history.replaceState = function (state, title, url) {
      if (url != null && shouldBlockHomeNav() && isHomePath(url)) {
        scheduleRetry(true);
        return;
      }
      var ret = rs.apply(history, arguments);
      syncHtftOverflowFix();
      return ret;
    };
  }

  function patchLocation() {
    if (locPatched) return;
    locPatched = true;
    try {
      ["assign", "replace"].forEach(function (fn) {
        var orig = location[fn].bind(location);
        location[fn] = function (url) {
          if (shouldBlockHomeNav() && isHomePath(url)) {
            scheduleRetry(true);
            return;
          }
          return orig(url);
        };
      });
    } catch (e) {}
  }

  function onRouteMaybe() {
    syncHtftOverflowFix();
    if (!onGameDetails()) return;
    var key = gameKey();
    if (key !== lastKey) {
      tries = 0;
      lastKey = key;
      settled = false;
    }
    if (hasBetTable()) {
      settled = true;
      markMarketLayouts();
      return;
    }
    scheduleRetry(true);
  }

  document.addEventListener(
    "click",
    function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var a = t.closest("a[href]");
      if (!a) return;
      var href = a.getAttribute("href") || "";
      if (isHomePath(href)) {
        window.__GD_ALLOW_HOME__ = true;
        setTimeout(function () {
          window.__GD_ALLOW_HOME__ = false;
        }, 2000);
      }
    },
    true
  );

  patchHistory();
  patchLocation();

  function boot() {
    injectHtftOverflowCss();
    syncHtftOverflowFix();
    markMarketLayouts();
    if (onGameDetails()) onRouteMaybe();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  window.addEventListener("popstate", function () {
    syncHtftOverflowFix();
    setTimeout(function () {
      markMarketLayouts();
      onRouteMaybe();
    }, 0);
  });
  var layoutTimer = null;
  new MutationObserver(function () {
    if (!onGameDetails()) return;
    if (layoutTimer) return;
    layoutTimer = setTimeout(function () {
      layoutTimer = null;
      markMarketLayouts();
    }, 200);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
