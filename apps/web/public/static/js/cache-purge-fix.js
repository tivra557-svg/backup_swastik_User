/**
 * No API/home cache in localStorage — clears on every refresh and sign-out.
 * Keeps only minimal auth: token + slim persist:root user slice.
 */
(function () {
  "use strict";
  if (window.__CACHE_PURGE_FIX__) return;
  window.__CACHE_PURGE_FIX__ = true;

  var LOGOUT_FLAG = "stoneexch_logged_out";
  var TAB_SESSION_KEY = "stoneexch_tab_session";
  var SESSION_PING_KEY = "stoneexch_session_ping";
  var OPEN_TABS_KEY = "stoneexch_open_tabs";
  var INTERNAL_NAV_KEY = "stoneexch_internal_nav";
  var PAGE_RELOAD_KEY = "stoneexch_page_reload";
  var LOGIN_GRACE_KEY = "stoneexch_login_grace_until";
  var LOGIN_GRACE_MS = 120000;
  var AUTH_KEEP = { token: 1, "persist:root": 1, isMuted: 1 };
  var SESSION_KEEP = {
    stoneexch_logged_out: 1,
    stoneexch_logout_epoch: 1,
    stoneexch_tab_session: 1,
    stoneexch_internal_nav: 1,
    stoneexch_page_reload: 1,
    stoneexch_login_grace_until: 1,
    stoneexch_home_boot_done: 1,
    stoneexch_sports_no_record_hard_reload: 1,
  };
  var SESSION_CACHE_KEYS = [
    "stoneexch_last_home_snapshot_v2",
    "stoneexch_game_access",
    "stoneexch_game_locks",
    "stoneexch_refresh_sports",
    "stoneexch_after_login",
    "stoneexch_sports_reload_once",
    "stoneexch_show_welcome_banner",
    "stoneexch_go_home",
  ];

  var origGet = localStorage.getItem.bind(localStorage);
  var origSet = localStorage.setItem.bind(localStorage);
  var origRemove = localStorage.removeItem.bind(localStorage);

  function hasStoredAuth() {
    try {
      if (origGet("token")) return true;
      var raw = origGet("persist:root");
      if (!raw) return false;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      return !!(user.logedIn && user.token);
    } catch (e) {
      return false;
    }
  }

  function touchSessionPing() {
    try {
      origSet(SESSION_PING_KEY, String(Date.now()));
    } catch (e) {}
  }

  function isAnotherTabAlive() {
    try {
      var ts = parseInt(origGet(SESSION_PING_KEY) || "0", 10);
      return !!(ts && Date.now() - ts < 3500);
    } catch (e) {
      return false;
    }
  }

  function openTabCount() {
    try {
      return parseInt(origGet(OPEN_TABS_KEY) || "0", 10) || 0;
    } catch (e) {
      return 0;
    }
  }

  function registerTabOpen() {
    try {
      origSet(OPEN_TABS_KEY, String(openTabCount() + 1));
    } catch (e) {}
  }

  function isReloadNavigation() {
    try {
      var nav = performance.getEntriesByType("navigation")[0];
      if (nav && nav.type === "reload") return true;
    } catch (e0) {}
    try {
      return !!(performance.navigation && performance.navigation.type === 1);
    } catch (e1) {
      return false;
    }
  }

  function registerTabClose(ev) {
    try {
      // Refresh / soft nav / bfcache — never wipe login.
      if (sessionStorage.getItem(INTERNAL_NAV_KEY) === "1") return;
      if (sessionStorage.getItem(PAGE_RELOAD_KEY) === "1") return;
      if (ev && ev.persisted) return;
      // Mobile Safari often skips beforeunload; pagehide still fires on F5.
      // Do not treat unload as "new browser session" — keep localStorage auth.
      var next = openTabCount() - 1;
      if (next <= 0) {
        origRemove(OPEN_TABS_KEY);
        origRemove(SESSION_PING_KEY);
      } else {
        origSet(OPEN_TABS_KEY, String(next));
      }
    } catch (e) {}
  }

  function inLoginGrace() {
    try {
      var until = parseInt(sessionStorage.getItem(LOGIN_GRACE_KEY) || "0", 10);
      return until > Date.now();
    } catch (e) {
      return false;
    }
  }

  function clearStoredAuthForNewBrowserSession() {
    // Kept for explicit logout callers only — never auto-run on refresh/tab close.
    if (inLoginGrace()) return;
    if (isReloadNavigation()) return;
    try {
      origRemove("token");
      origRemove("persist:root");
      origRemove(SESSION_PING_KEY);
      sessionStorage.setItem(LOGOUT_FLAG, "1");
      document.cookie = "g_token=; Max-Age=0; path=/; SameSite=Lax";
      document.cookie = "local_auth=0; Max-Age=0; path=/; SameSite=Lax";
    } catch (e) {}
  }

  function ensureBrowserSessionScope() {
    try {
      // Keep login across refresh / new tab. Only mark this tab as active.
      if (hasStoredAuth() && !isLoggedOut()) {
        sessionStorage.setItem(TAB_SESSION_KEY, "1");
        sessionStorage.removeItem(LOGOUT_FLAG);
        touchSessionPing();
      }
    } catch (e) {}
  }

  window.__stoneexchMarkBrowserSession = function () {
    try {
      sessionStorage.setItem(TAB_SESSION_KEY, "1");
      sessionStorage.removeItem(LOGOUT_FLAG);
      sessionStorage.removeItem("stoneexch_logout_epoch");
      touchSessionPing();
    } catch (e) {}
  };
  window.__stoneexchTouchSessionPing = touchSessionPing;
  window.__stoneexchMarkInternalNav = function () {
    try {
      sessionStorage.setItem(INTERNAL_NAV_KEY, "1");
    } catch (e) {}
  };

  /**
   * Soft SPA route change (no full document reload).
   * Uses history + popstate so React Router updates without location.assign.
   */
  window.__stoneexchSpaNavigate = function (path, opts) {
    opts = opts || {};
    path = String(path || "");
    if (!path || path === "#" || path.indexOf("javascript:") === 0) return false;
    try {
      var abs = new URL(path, location.origin);
      if (abs.origin !== location.origin) return false;
      path = abs.pathname + abs.search + abs.hash;
    } catch (e0) {
      return false;
    }
    path = path.replace(/\/gamedetails\//i, "/game-details/");
    var nextPath = path.split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
    if (/\.\w{2,5}$/.test(nextPath)) return false;
    if (/^\/(api|static|assets|uploads|admin|staff|internal)\b/i.test(nextPath)) {
      return false;
    }
    try {
      window.__stoneexchMarkInternalNav();
    } catch (e1) {}
    var here = location.pathname + location.search + location.hash;
    if (here === path) return true;
    try {
      var prev = window.history.state;
      var prevIdx =
        prev && typeof prev.idx === "number" ? prev.idx : 0;
      var state = {
        stoneexchSpaNav: 1,
        path: path,
        idx: opts.replace ? prevIdx : prevIdx + 1,
        key: "sx" + Date.now().toString(36),
        usr: prev && prev.usr != null ? prev.usr : null,
      };
      if (opts.replace) {
        window.history.replaceState(state, "", path);
      } else {
        window.history.pushState(state, "", path);
      }
      window.dispatchEvent(
        new PopStateEvent("popstate", { state: state })
      );
      return true;
    } catch (e2) {
      return false;
    }
  };

  window.__stoneexchStartLoginGrace = function (ms) {
    try {
      var dur = ms && ms > 0 ? ms : LOGIN_GRACE_MS;
      sessionStorage.setItem(LOGIN_GRACE_KEY, String(Date.now() + dur));
      sessionStorage.setItem(TAB_SESSION_KEY, "1");
      sessionStorage.removeItem(LOGOUT_FLAG);
      touchSessionPing();
    } catch (e) {}
  };
  window.__stoneexchInLoginGrace = inLoginGrace;

  ensureBrowserSessionScope();
  var isPageReload = sessionStorage.getItem(PAGE_RELOAD_KEY) === "1";
  if (isPageReload) {
    sessionStorage.removeItem(PAGE_RELOAD_KEY);
  }
  if (sessionStorage.getItem(INTERNAL_NAV_KEY) === "1") {
    sessionStorage.removeItem(INTERNAL_NAV_KEY);
  } else if (!isPageReload) {
    registerTabOpen();
  }
  window.addEventListener("pagehide", registerTabClose);

  function isLoggedOut() {
    try {
      return sessionStorage.getItem(LOGOUT_FLAG) === "1";
    } catch (e) {
      return false;
    }
  }

  function slimUserJson(userStr) {
    try {
      var user = JSON.parse(userStr);
      var data = user.data || {};
      var slimData = {
        uname: data.uname || "",
        bal: data.bal != null ? data.bal : data.balance,
        exp: data.exp != null ? data.exp : data.exposure,
        bcode: data.bcode || "INR",
        isDemoUser: !!data.isDemoUser,
      };
      if (data.gameAccess) slimData.gameAccess = data.gameAccess;
      if (data.gameLocks) slimData.gameLocks = data.gameLocks;
      return JSON.stringify({
        token: user.token || "",
        logedIn: !!user.logedIn,
        rulesLogin: false,
        popUpLogin: !!user.popUpLogin,
        data: slimData,
      });
    } catch (e) {
      return userStr;
    }
  }

  function slimPersistValue(raw) {
    if (!raw) return raw;
    try {
      var root = JSON.parse(raw);
      var slim = {};
      if (root.user) {
        slim.user =
          typeof root.user === "string"
            ? slimUserJson(root.user)
            : slimUserJson(JSON.stringify(root.user));
      }
      if (root._persist) slim._persist = root._persist;
      return JSON.stringify(slim);
    } catch (e) {
      return raw;
    }
  }

  function clearSessionCache() {
    SESSION_CACHE_KEYS.forEach(function (k) {
      try {
        sessionStorage.removeItem(k);
      } catch (e) {}
    });
    try {
      for (var i = sessionStorage.length - 1; i >= 0; i--) {
        var sk = sessionStorage.key(i);
        if (!sk) continue;
        if (sk === LOGOUT_FLAG || sk === "stoneexch_logout_epoch") continue;
        if (SESSION_KEEP[sk]) continue;
        if (sk.indexOf("stoneexch_") === 0) sessionStorage.removeItem(sk);
      }
    } catch (e2) {}
  }

  function purgeStorageCache(opts) {
    opts = opts || {};
    var wipeAll = opts.wipeAll === true;
    var i, key;

    // Do NOT clear LOGOUT_FLAG here — that revived sessions after Sign Out + login refresh.

    if (wipeAll || isLoggedOut()) {
      try {
        if (isLoggedOut() || wipeAll) {
          origRemove("token");
          origRemove("persist:root");
        }
      } catch (e) {}
      if (wipeAll && !hasStoredAuth()) {
        try {
          localStorage.clear();
        } catch (e2) {}
      }
      clearSessionCache();
      return;
    }

    try {
      for (i = localStorage.length - 1; i >= 0; i--) {
        key = localStorage.key(i);
        if (!key || !AUTH_KEEP[key]) origRemove(key);
      }
      try {
        var raw = origGet("persist:root");
        if (raw) {
          var user = JSON.parse(JSON.parse(raw).user || "{}");
          if (user.logedIn && user.token && !origGet("token")) {
            origSet("token", String(user.token));
          }
        }
      } catch (eTok) {}
    } catch (e3) {}

    clearSessionCache();
  }

  // Pass-through reads — NEVER re-parse/slim on getItem (hot path; freezes login/home).
  localStorage.getItem = function (key) {
    return origGet(key);
  };

  localStorage.setItem = function (key, value) {
    // After Sign Out, block SPA from writing auth back (login-refresh → home bug).
    if (isLoggedOut() && (key === "token" || key === "persist:root")) {
      return;
    }
    if (isLoggedOut() && key !== LOGOUT_FLAG) {
      return;
    }
    if (key !== "token" && key !== "persist:root" && key !== "isMuted") return;
    return origSet(key, value);
  };

  purgeStorageCache();
  window.addEventListener("pageshow", function (ev) {
    if (ev && ev.persisted) return;
    if (sessionStorage.getItem(INTERNAL_NAV_KEY) === "1") return;
    var isReload =
      sessionStorage.getItem(PAGE_RELOAD_KEY) === "1" || isReloadNavigation();
    if (!isReload) return;
    sessionStorage.removeItem(PAGE_RELOAD_KEY);
    // Keep LOGOUT_FLAG on refresh after Sign Out — do not revive session.
    purgeStorageCache();
  });
  window.addEventListener("beforeunload", function () {
    try {
      sessionStorage.setItem(PAGE_RELOAD_KEY, "1");
    } catch (e) {}
  });
  setTimeout(function () {
    purgeStorageCache();
  }, 2500);

  if (hasStoredAuth() && !isLoggedOut()) {
    touchSessionPing();
    setInterval(function () {
      if (!isLoggedOut() && sessionStorage.getItem(TAB_SESSION_KEY)) {
        touchSessionPing();
      }
    }, 5000);
  }

  window.__stoneexchPurgeStorageCache = function (wipeAll) {
    purgeStorageCache({ wipeAll: !!wipeAll });
  };
  window.__stoneexchSlimPersistRoot = slimPersistValue;
})();
