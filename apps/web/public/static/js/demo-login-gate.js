/**
 * Block unintended /api/front/demo-login (React auto-chain) before app bundles load.
 */
(function () {
  "use strict";
  if (window.__DEMO_LOGIN_GATE__) return;
  window.__DEMO_LOGIN_GATE__ = true;

  var DEMO_SESSION_KEY = "stoneexch_demo_session";
  var LOGOUT_FLAG = "stoneexch_logged_out";
  var DEMO_HEADER = "X-Stoneexch-Demo-Login";

  function readPersistUser() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return null;
      return JSON.parse(JSON.parse(raw).user || "{}");
    } catch (e) {
      return null;
    }
  }

  function isDemoPersistUser(user) {
    user = user || {};
    if (!user.logedIn) return false;
    var data = user.data || {};
    return (
      !!data.isDemoUser ||
      !!(data.balanceData && data.balanceData.isDemoUser) ||
      String(data.uname || "").trim().toLowerCase() === "demo"
    );
  }

  function clearPersistAuth() {
    try {
      sessionStorage.removeItem("stoneexch_wallet_pin");
      localStorage.removeItem("token");
      var raw = localStorage.getItem("persist:root");
      if (raw) {
        var root = JSON.parse(raw);
        root.user = JSON.stringify({
          token: "",
          logedIn: false,
          rulesLogin: false,
          popUpLogin: false,
          data: {},
        });
        localStorage.setItem("persist:root", JSON.stringify(root));
      }
    } catch (e) {}
    try {
      document.cookie = "g_token=; Max-Age=0; path=/; SameSite=Lax";
      document.cookie = "local_auth=0; path=/; SameSite=Lax; Max-Age=0";
    } catch (e2) {}
  }

  function isHardReload() {
    try {
      var nav = performance.getEntriesByType("navigation")[0];
      if (nav && nav.type === "reload") return true;
    } catch (e) {}
    try {
      return !!(performance.navigation && performance.navigation.type === 1);
    } catch (e2) {
      return false;
    }
  }

  function purgeUnwantedDemoSession() {
    var loggedOut = false;
    try {
      loggedOut = sessionStorage.getItem(LOGOUT_FLAG) === "1";
    } catch (e) {}
    if (isHardReload()) {
      try {
        sessionStorage.removeItem(DEMO_SESSION_KEY);
      } catch (e0) {}
    }
    var user = readPersistUser();
    var demoPersist = isDemoPersistUser(user);
    var hasDemoSessionMarker = false;
    try {
      hasDemoSessionMarker = !!sessionStorage.getItem(DEMO_SESSION_KEY);
    } catch (e1) {}

    if (loggedOut) {
      clearPersistAuth();
      return;
    }

    if (
      demoPersist &&
      (isHardReload() || !hasDemoSessionMarker)
    ) {
      clearPersistAuth();
      try {
        sessionStorage.setItem(LOGOUT_FLAG, "1");
        sessionStorage.removeItem(DEMO_SESSION_KEY);
      } catch (e2) {}
    }
  }

  function shouldBlockDemoLogin(url) {
    return (
      isDemoLoginApi(url) &&
      !window.__STONEEXCH_ALLOW_DEMO_LOGIN__ &&
      !(window.__stoneexchIsDemoLoginAllowed && window.__stoneexchIsDemoLoginAllowed())
    );
  }

  window.__stoneexchShouldBlockDemoLogin = shouldBlockDemoLogin;

  function isDemoLoginApi(url) {
    return String(url || "").indexOf("/api/front/demo-login") !== -1;
  }

  function demoBlockedResponse() {
    return JSON.stringify({ status: 403, msg: "Demo login blocked" });
  }

  function allowDemoLoginApi() {
    window.__STONEEXCH_ALLOW_DEMO_LOGIN__ = true;
  }

  function revokeDemoLoginApi() {
    window.__STONEEXCH_ALLOW_DEMO_LOGIN__ = false;
  }

  window.__stoneexchAllowDemoLogin = allowDemoLoginApi;
  window.__stoneexchRevokeDemoLogin = revokeDemoLoginApi;
  window.__stoneexchMarkDemoSession = function () {
    try {
      sessionStorage.setItem(DEMO_SESSION_KEY, String(Date.now()));
      sessionStorage.removeItem(LOGOUT_FLAG);
    } catch (e) {}
  };
  window.__stoneexchClearDemoSession = function () {
    try {
      sessionStorage.removeItem(DEMO_SESSION_KEY);
    } catch (e) {}
  };
  window.__stoneexchIsDemoLoginAllowed = function () {
    return !!window.__STONEEXCH_ALLOW_DEMO_LOGIN__;
  };

  if (window.fetch && !window.fetch.__stoneexchDemoGate) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      if (isDemoLoginApi(url) && !window.__STONEEXCH_ALLOW_DEMO_LOGIN__) {
        return Promise.resolve(
          new Response(demoBlockedResponse(), {
            status: 403,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      return origFetch.apply(this, arguments);
    };
    window.fetch.__stoneexchDemoGate = true;
  }

  if (!XMLHttpRequest.prototype.__stoneexchDemoGate) {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__stoneexchDemoUrl = String(url || "");
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      var xhr = this;
      var url = xhr.__stoneexchDemoUrl || "";
      if (isDemoLoginApi(url) && !window.__STONEEXCH_ALLOW_DEMO_LOGIN__) {
        Object.defineProperty(xhr, "status", { value: 403, configurable: true });
        Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
        Object.defineProperty(xhr, "responseText", {
          value: demoBlockedResponse(),
          configurable: true,
        });
        setTimeout(function () {
          if (xhr.onreadystatechange) xhr.onreadystatechange();
          xhr.dispatchEvent(new Event("load"));
        }, 0);
        return;
      }
      return origSend.call(this, body);
    };
    XMLHttpRequest.prototype.__stoneexchDemoGate = true;
  }

  purgeUnwantedDemoSession();
  window.addEventListener("pageshow", function () {
    purgeUnwantedDemoSession();
  });
})();
