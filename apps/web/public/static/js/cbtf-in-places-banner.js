/**
 * IN with Places (CBTF) banner — welcome-style page size.
 * Active ONLY on CBTF horse game-detail routes (no home polling).
 * Shows once per open (not refresh), 1s after odds board ready.
 */
(function () {
  "use strict";
  if (window.__CBTF_IN_PLACES_BANNER__) return;
  window.__CBTF_IN_PLACES_BANNER__ = true;
  if (!window.__LIVE_API__) return;

  var IMG_SRC = "/common/cbtf-banner/in-places-phone.webp?v=5";
  var AUTO_CLOSE_MS = 5000;
  var AFTER_ODDS_MS = 1000;
  var STORAGE_PREFIX = "cbtf_in_places_banner_shown:";

  var overlay = null;
  var autoCloseTimer = null;
  var delayTimer = null;
  var waitTimer = null;
  var lastRouteKey = "";
  var pendingKey = "";
  var routesHooked = false;

  function isGameDetailsPath() {
    return /\/(?:game-details|gamedetails)\//i.test(location.pathname || "");
  }

  function parseGame() {
    var m = String(location.pathname || "").match(
      /\/(?:game-details|gamedetails)\/(\d+)\/([^/?#]+)/i
    );
    if (!m) return null;
    return { etid: m[1], gmid: decodeURIComponent(m[2]) };
  }

  function isCbtfGmid(gmid) {
    var n = Number(gmid);
    return Number.isFinite(n) && n >= 912000000 && n < 919000000;
  }

  function onCbtfGameDetail() {
    var p = parseGame();
    return !!(p && String(p.etid) === "10" && isCbtfGmid(p.gmid));
  }

  function routeKey() {
    var p = parseGame();
    return p ? p.etid + ":" + p.gmid : "";
  }

  function storageKey(key) {
    return STORAGE_PREFIX + key;
  }

  function alreadyShown(key) {
    try {
      return sessionStorage.getItem(storageKey(key)) === "1";
    } catch (e) {
      return false;
    }
  }

  function markShown(key) {
    try {
      sessionStorage.setItem(storageKey(key), "1");
    } catch (e) {}
  }

  function oddsBoardReady() {
    try {
      return !!(
        document.querySelector(
          ".bet-table .bet-odd, .bet-table .back, .market-header, .market-nation-detail, .bet-table"
        ) || document.querySelector('[class*="MATCH_ODDS"], .market-6, .market-12')
      );
    } catch (e) {
      return false;
    }
  }

  function clearTimers() {
    if (autoCloseTimer) {
      clearTimeout(autoCloseTimer);
      autoCloseTimer = null;
    }
    if (delayTimer) {
      clearTimeout(delayTimer);
      delayTimer = null;
    }
    if (waitTimer) {
      clearTimeout(waitTimer);
      waitTimer = null;
    }
  }

  function injectStyles() {
    if (document.getElementById("cbtf-in-places-banner-css")) return;
    var s = document.createElement("style");
    s.id = "cbtf-in-places-banner-css";
    s.textContent =
      "html.cbtf-in-places-banner-open,html.cbtf-in-places-banner-open body{overflow:hidden!important}" +
      "#cbtf-in-places-banner-overlay{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:max(12px,env(safe-area-inset-top,12px)) max(12px,env(safe-area-inset-right,12px)) max(12px,env(safe-area-inset-bottom,12px)) max(12px,env(safe-area-inset-left,12px));background:rgba(0,0,0,.88);overflow:auto;-webkit-overflow-scrolling:touch}" +
      "#cbtf-in-places-banner-box{position:relative;width:100%;max-width:min(100%,720px);margin:auto;display:flex;align-items:center;justify-content:center}" +
      "#cbtf-in-places-banner-box img{display:block;width:100%;height:auto;max-width:100%;max-height:calc(100dvh - max(24px,env(safe-area-inset-top,0px)) - max(24px,env(safe-area-inset-bottom,0px)) - 56px);object-fit:contain;object-position:center center}" +
      ".cbtf-in-places-banner-close{position:fixed;top:max(8px,env(safe-area-inset-top,8px));right:max(8px,env(safe-area-inset-right,8px));z-index:100001;width:44px;height:44px;border:2px solid #fff;border-radius:50%;background:rgba(0,0,0,.75);color:#fff;font-size:30px;line-height:38px;text-align:center;cursor:pointer;padding:0;box-shadow:0 2px 10px rgba(0,0,0,.45);touch-action:manipulation;-webkit-tap-highlight-color:transparent}" +
      ".cbtf-in-places-banner-close:hover{background:#c00}" +
      "@supports not (height:100dvh){" +
      "#cbtf-in-places-banner-box img{max-height:calc(100vh - 80px)}" +
      "}";
    document.head.appendChild(s);
  }

  function lockScroll(on) {
    try {
      document.documentElement.classList.toggle("cbtf-in-places-banner-open", !!on);
    } catch (e) {}
  }

  function closeBanner() {
    clearTimers();
    lockScroll(false);
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function showBanner(key) {
    if (!onCbtfGameDetail()) return;
    if (alreadyShown(key)) return;
    if (overlay) return;

    injectStyles();
    markShown(key);

    overlay = document.createElement("div");
    overlay.id = "cbtf-in-places-banner-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    var box = document.createElement("div");
    box.id = "cbtf-in-places-banner-box";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "cbtf-in-places-banner-close";
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.innerHTML = "&times;";
    closeBtn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      closeBanner();
    });

    var img = document.createElement("img");
    img.src = IMG_SRC;
    img.alt = "IN with Places";
    img.decoding = "async";

    box.appendChild(img);
    overlay.appendChild(closeBtn);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    lockScroll(true);

    autoCloseTimer = setTimeout(closeBanner, AUTO_CLOSE_MS);
  }

  function scheduleAfterOdds(key) {
    clearTimers();
    pendingKey = key;
    var tries = 0;
    var maxTries = 40;

    function waitReady() {
      if (pendingKey !== key || !onCbtfGameDetail()) return;
      if (alreadyShown(key)) return;
      if (oddsBoardReady() || tries >= maxTries) {
        delayTimer = setTimeout(function () {
          if (pendingKey === key && onCbtfGameDetail()) showBanner(key);
        }, AFTER_ODDS_MS);
        return;
      }
      tries += 1;
      waitTimer = setTimeout(waitReady, 300);
    }
    waitReady();
  }

  function tick() {
    if (!isGameDetailsPath()) {
      if (lastRouteKey) {
        lastRouteKey = "";
        pendingKey = "";
        closeBanner();
      }
      return;
    }
    if (!onCbtfGameDetail()) {
      if (lastRouteKey) {
        lastRouteKey = "";
        pendingKey = "";
        closeBanner();
      }
      return;
    }
    var key = routeKey();
    if (key === lastRouteKey) return;
    lastRouteKey = key;
    closeBanner();
    if (alreadyShown(key)) return;
    scheduleAfterOdds(key);
  }

  function installRouteHooks() {
    if (routesHooked) return;
    routesHooked = true;
    window.addEventListener("popstate", function () {
      setTimeout(tick, 0);
    });
    var _push = history.pushState;
    var _replace = history.replaceState;
    if (_push) {
      history.pushState = function () {
        var ret = _push.apply(this, arguments);
        setTimeout(tick, 0);
        return ret;
      };
    }
    if (_replace) {
      history.replaceState = function () {
        var ret = _replace.apply(this, arguments);
        setTimeout(tick, 0);
        return ret;
      };
    }
  }

  function boot() {
    installRouteHooks();
    if (isGameDetailsPath()) tick();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
