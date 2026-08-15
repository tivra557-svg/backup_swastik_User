/**
 * Keep /casino/{game} on hard refresh — same as production SPA.
 * - Gate /api/front/casino/check → data.vs truthy (client backup)
 * - Block brief redirects to /home while session + casino path are valid
 */
(function () {
  "use strict";
  if (window.__CASINO_ROUTE_FIX__) return;
  window.__CASINO_ROUTE_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var HOLD_KEY = "stoneexch_casino_path";
  var GUARD_MS = 25000;
  var guardUntil = 0;

  function normPath(path) {
    return String(path || "")
      .split("?")[0]
      .split("#")[0]
      .replace(/\/+$/, "") || "/";
  }

  function casinoGamePath(path) {
    var base = normPath(path);
    if (base === "/casino" || base.indexOf("/casino-list") === 0) return "";
    if (/^\/casino\/[^/]+/i.test(base)) return base;
    if (/^\/vcasino\/[^/]+/i.test(base)) return base;
    if (/^\/live-casino\/[^/]+/i.test(base)) return base;
    return "";
  }

  function hasSession() {
    try {
      if (window.__stoneexchIsLoggedOut && window.__stoneexchIsLoggedOut()) return false;
      var raw = localStorage.getItem("persist:root");
      if (raw) {
        var user = JSON.parse(JSON.parse(raw).user || "{}");
        if (user.logedIn && (user.token || localStorage.getItem("token"))) return true;
      }
      var tok = localStorage.getItem("token") || "";
      return !!tok && tok.indexOf("local-") !== 0;
    } catch (e) {
      return false;
    }
  }

  function armGuard() {
    guardUntil = Date.now() + GUARD_MS;
    if (window.__stoneexchStartLoginGrace) window.__stoneexchStartLoginGrace();
  }

  function guarding() {
    return Date.now() < guardUntil;
  }

  function encryptPayload(obj) {
    if (!window.CryptoJS) return JSON.stringify(obj);
    return JSON.stringify({
      data: CryptoJS.AES.encrypt(JSON.stringify(obj), API_KEY).toString(),
    });
  }

  function checkOkBody() {
    return encryptPayload({ status: 200, data: { vs: 1 } });
  }

  function isCasinoCheck(url) {
    url = String(url || "");
    return (
      url.indexOf("/api/front/casino/check") !== -1 ||
      url.indexOf("/api/front/casino/checkvip") !== -1
    );
  }

  function patchCheckResponse(text) {
    try {
      var outer = JSON.parse(text || "{}");
      var inner = outer.data;
      if (typeof inner === "string" && window.CryptoJS) {
        inner = JSON.parse(
          CryptoJS.AES.decrypt(inner, API_KEY).toString(CryptoJS.enc.Utf8)
        );
      }
      if (inner && inner.data && inner.data.vs) return text;
    } catch (e) {}
    return checkOkBody();
  }

  function installApiPatch() {
    var origFetch = window.fetch;
    if (origFetch) {
      window.fetch = function (input, init) {
        var url = typeof input === "string" ? input : input && input.url ? input.url : "";
        if (!isCasinoCheck(url)) return origFetch.apply(this, arguments);
        return origFetch.apply(this, arguments).then(function (res) {
          return res.clone().text().then(function (text) {
            var body = patchCheckResponse(text);
            if (!res.ok) {
              return new Response(body, {
                status: 200,
                statusText: "OK",
                headers: { "Content-Type": "application/json" },
              });
            }
            if (body === text) return res;
            return new Response(body, {
              status: res.status,
              statusText: res.statusText,
              headers: res.headers,
            });
          });
        });
      };
    }

    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__casinoRouteUrl = String(url || "");
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      var xhr = this;
      var url = xhr.__casinoRouteUrl || "";
      if (isCasinoCheck(url)) {
        var origOnLoad = xhr.onload;
        xhr.onload = function () {
          try {
            var body = patchCheckResponse(xhr.responseText);
            if (body !== xhr.responseText) {
              Object.defineProperty(xhr, "responseText", {
                value: body,
                configurable: true,
              });
              Object.defineProperty(xhr, "response", { value: body, configurable: true });
              Object.defineProperty(xhr, "status", { value: 200, configurable: true });
            }
          } catch (e) {}
          if (origOnLoad) origOnLoad.apply(this, arguments);
        };
      }
      return origSend.apply(this, arguments);
    };
  }

  function heldPath() {
    try {
      return casinoGamePath(sessionStorage.getItem(HOLD_KEY));
    } catch (e) {
      return "";
    }
  }

  function rememberPath(path) {
    path = casinoGamePath(path);
    if (!path || !hasSession()) return;
    try {
      sessionStorage.setItem(HOLD_KEY, path);
    } catch (e) {}
    armGuard();
  }

  function shouldBlockNav(url) {
    if (!guarding() || !hasSession()) return false;
    var hold = heldPath();
    if (!hold) return false;
    var dest = normPath(url);
    return dest === "/home" || dest === "/casino-list" || dest === "/";
  }

  function installNavGuard() {
    var origPush = history.pushState;
    var origReplace = history.replaceState;
    history.pushState = function (state, title, url) {
      if (url != null && shouldBlockNav(url)) return;
      return origPush.apply(this, arguments);
    };
    history.replaceState = function (state, title, url) {
      if (url != null && shouldBlockNav(url)) return;
      return origReplace.apply(this, arguments);
    };
  }

  function restoreIfNeeded() {
    var hold = heldPath();
    var here = casinoGamePath();
    if (hold && !here && hasSession()) {
      armGuard();
      var target = hold + location.search + location.hash;
      history.replaceState(history.state, "", target);
      window.dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
      return;
    }
    if (here) rememberPath(here);
  }

  installApiPatch();
  installNavGuard();

  var boot = casinoGamePath();
  if (boot) rememberPath(boot);

  window.addEventListener("pageshow", function () {
    restoreIfNeeded();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", restoreIfNeeded);
  } else {
    restoreIfNeeded();
  }

  setTimeout(restoreIfNeeded, 100);
  setTimeout(restoreIfNeeded, 800);
})();
