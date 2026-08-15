/**
 * Keep /game-details/:etid/:gmid while gamedetailPrivate is slow/empty/timeout.
 * SPA briefly shows "No Record Found" then navigates to /home — block that kick.
 * Allow /home only when user clicks a Home link.
 */
(function () {
  "use strict";
  if (window.__GAME_DETAILS_ROUTE_FIX_V2__) return;
  window.__GAME_DETAILS_ROUTE_FIX_V2__ = true;
  window.__GAME_DETAILS_ROUTE_FIX__ = true;
  if (!window.__LIVE_API__) return;

  var RETRY_MS = 1800;
  var MAX_TRIES = 40;
  var tries = 0;
  var lastKey = "";
  var routerHooked = false;
  var pollTimer = null;
  var histPatched = false;
  var locPatched = false;

  function onGameDetails() {
    return /\/game-details\//i.test(location.pathname || "");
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
      /\/game-details\/(\d+)\/([^/?#]+)/i
    );
    if (!m) return null;
    return { etid: m[1], gmid: decodeURIComponent(m[2]) };
  }

  function gameKey() {
    var p = parseGame();
    return p ? p.etid + ":" + p.gmid : "";
  }

  function bodyHasNoRecord() {
    try {
      var txt = document.body && document.body.innerText ? document.body.innerText : "";
      return /No Record Found/i.test(txt);
    } catch (e) {
      return false;
    }
  }

  function shouldBlockHomeNav() {
    return onGameDetails() && !window.__GD_ALLOW_HOME__;
  }

  function fetchGameApis(force) {
    var p = parseGame();
    if (!p || !p.gmid || p.gmid === "undefined" || p.gmid === "null") return;
    var key = p.etid + ":" + p.gmid;
    if (!force && key === lastKey && tries >= MAX_TRIES) return;
    lastKey = key;
    tries += 1;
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
    if (!onGameDetails()) return;
    if (window.__stoneexchMarkInternalNav) window.__stoneexchMarkInternalNav();
    fetchGameApis(force);
    if (tries < MAX_TRIES) {
      setTimeout(function () {
        if (onGameDetails()) scheduleRetry(false);
      }, RETRY_MS);
    } else {
      setTimeout(function () {
        if (onGameDetails()) {
          tries = Math.max(0, MAX_TRIES - 8);
          scheduleRetry(true);
        }
      }, 5000);
    }
  }

  function patchHistory() {
    if (histPatched) return;
    histPatched = true;
    var ps = history.pushState.bind(history);
    var rs = history.replaceState.bind(history);
    history.pushState = function (state, title, url) {
      if (shouldBlockHomeNav() && isHomePath(url)) {
        scheduleRetry(true);
        return;
      }
      var ret = ps(state, title, url);
      setTimeout(onRouteMaybe, 0);
      return ret;
    };
    history.replaceState = function (state, title, url) {
      if (shouldBlockHomeNav() && isHomePath(url)) {
        scheduleRetry(true);
        return;
      }
      var ret = rs(state, title, url);
      setTimeout(onRouteMaybe, 0);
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

  function hookVueRouter() {
    if (routerHooked) return;
    try {
      var el = document.getElementById("app");
      var vm = el && el.__vue__;
      var root = vm && (vm.$root || vm);
      var router = root && root.$router;
      if (!router || typeof router.beforeEach !== "function") return;
      routerHooked = true;
      router.beforeEach(function (to, from, next) {
        try {
          var fromPath = (from && (from.path || from.fullPath)) || "";
          var toPath = (to && (to.path || to.fullPath)) || "";
          if (
            /\/game-details\//i.test(fromPath) &&
            isHomePath(toPath) &&
            !window.__GD_ALLOW_HOME__
          ) {
            scheduleRetry(true);
            next(false);
            return;
          }
        } catch (e) {}
        next();
      });
    } catch (e) {}
  }

  function startPoll() {
    if (pollTimer) return;
    pollTimer = setInterval(function () {
      if (!onGameDetails()) {
        clearInterval(pollTimer);
        pollTimer = null;
        return;
      }
      hookVueRouter();
      if (bodyHasNoRecord()) scheduleRetry(true);
    }, 1200);
  }

  function onRouteMaybe() {
    if (!onGameDetails()) return;
    if (!lastKey || lastKey !== gameKey()) {
      tries = 0;
      lastKey = gameKey();
    }
    scheduleRetry(true);
    hookVueRouter();
    startPoll();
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
    hookVueRouter();
    if (onGameDetails()) onRouteMaybe();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  window.addEventListener("popstate", function () {
    setTimeout(onRouteMaybe, 0);
  });
  setInterval(hookVueRouter, 2000);
})();
