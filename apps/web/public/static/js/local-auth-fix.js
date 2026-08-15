/**
 * Local auth: keep session on refresh; logout → login; avoid false userdata 401 redirects.
 */
(function () {
  "use strict";
  if (window.__LOCAL_AUTH_FIX__) return;
  window.__LOCAL_AUTH_FIX__ = true;

  var DEMO_START_BAL = 1500;
  var RETURN_KEY = "stoneexch_after_login";
  var LOGOUT_FLAG = "stoneexch_logged_out";
  var LOGOUT_EPOCH_KEY = "stoneexch_logout_epoch";
  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var logoutIntentUntil = 0;
  var loginGraceUntil = 0;
  var LOGIN_GRACE_MS = 30000;
  // Declared early: forceAdoptAuthSession / wallet paint run before later wallet helpers.
  var lastWallet = {
    bal: null,
    exp: null,
    ts: 0,
    fromServer: false,
    uname: "",
    token: "",
  };
  var exposureGuard = { exp: null, ts: 0 };
  // Active login token — reject stale userdata/wallets from the previous account.
  var activeWalletToken = "";

  function startLoginGrace() {
    loginGraceUntil = Date.now() + LOGIN_GRACE_MS;
  }

  function resetWalletCaches() {
    lastWallet.bal = null;
    lastWallet.exp = null;
    lastWallet.ts = 0;
    lastWallet.fromServer = false;
    lastWallet.uname = "";
    lastWallet.token = "";
    exposureGuard.exp = null;
    exposureGuard.ts = 0;
    placebetExpHoldUntil = 0;
    activeWalletToken = "";
    try {
      window.__STONEEXCH_LAST_SERVER_EXP__ = 0;
      window.__STONEEXCH_TRUST_LIVE_WALLET__ = false;
      clearTimeout(window.__STONEEXCH_TRUST_LIVE_WALLET_TIMER__);
      window.__STONEEXCH_TRUST_LIVE_WALLET_TIMER__ = null;
    } catch (e0) {}
    try {
      sessionStorage.removeItem("stoneexch_wallet_pin");
    } catch (e1) {}
  }

  function setActiveWalletSession(tok, uname) {
    activeWalletToken = String(tok || "");
    lastWallet.token = activeWalletToken;
    lastWallet.uname = String(uname || "").trim();
  }

  function walletBelongsToActiveSession(w) {
    if (!w) return false;
    var curTok = activeWalletToken || getAuthToken() || "";
    var wTok = String(w.token || "");
    if (wTok && curTok && wTok !== String(curTok)) return false;
    var curU = "";
    try {
      var raw = localStorage.getItem("persist:root");
      if (raw) {
        var user = JSON.parse(JSON.parse(raw).user || "{}");
        curU = String((user.data && user.data.uname) || lastWallet.uname || "").trim();
      } else {
        curU = String(lastWallet.uname || "").trim();
      }
    } catch (e) {
      curU = String(lastWallet.uname || "").trim();
    }
    var wU = String(w.uname || "").trim();
    if (!wU || !curU) return true;
    var curDemo =
      curU.toLowerCase() === "demo" || /^demo_/i.test(curU) || isDemoToken(curTok);
    var wDemo =
      wU.toLowerCase() === "demo" ||
      /^demo_/i.test(wU) ||
      !!w.isDemoUser ||
      isDemoToken(wTok);
    if (curDemo && wDemo) return true;
    return curU.toLowerCase() === wU.toLowerCase();
  }

  function inLoginGrace() {
    return Date.now() < loginGraceUntil;
  }

  window.__stoneexchStartLoginGrace = startLoginGrace;
  window.__stoneexchInLoginGrace = inLoginGrace;

  function hasPersistedSession() {
    return isLoggedInPersist() || !!getStoredToken();
  }

  function isLoggedOut() {
    try {
      return sessionStorage.getItem(LOGOUT_FLAG) === "1";
    } catch (e) {
      return false;
    }
  }

  function clearLoggedOutFlag() {
    try {
      sessionStorage.removeItem(LOGOUT_FLAG);
      sessionStorage.removeItem(LOGOUT_EPOCH_KEY);
    } catch (e) {}
  }

  window.__stoneexchIsLoggedOut = isLoggedOut;
  window.__stoneexchClearLoggedOutFlag = clearLoggedOutFlag;

  function getStoredToken() {
    try {
      return localStorage.getItem("token") || "";
    } catch (e) {
      return "";
    }
  }

  function isLoggedInPersist() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return false;
      var root = JSON.parse(raw);
      var user = JSON.parse(root.user || "{}");
      return !!user.logedIn;
    } catch (e) {
      return false;
    }
  }

  function isPersistRehydrated() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return false;
      var root = JSON.parse(raw);
      var p = JSON.parse(root._persist || "{}");
      return !!p.rehydrated;
    } catch (e) {
      return false;
    }
  }

  function findReduxStore() {
    var root = document.getElementById("root");
    if (!root) return null;
    var key = Object.keys(root).find(function (k) {
      return k.indexOf("__reactFiber") === 0 || k.indexOf("__reactContainer") === 0;
    });
    if (!key) return null;

    function walkFiber(f, depth) {
      if (!f || depth > 120) return null;
      if (f.memoizedProps && f.memoizedProps.value && f.memoizedProps.value.store) {
        return f.memoizedProps.value.store;
      }
      if (f.stateNode && f.stateNode.store) return f.stateNode.store;
      return walkFiber(f.child, depth + 1) || walkFiber(f.sibling, depth + 1);
    }

    var store = walkFiber(root[key], 0);
    if (store) return store;
    for (var f = root[key]; f; f = f.return) {
      if (f.memoizedProps && f.memoizedProps.value && f.memoizedProps.value.store) {
        return f.memoizedProps.value.store;
      }
      if (f.stateNode && f.stateNode.store) return f.stateNode.store;
    }
    return null;
  }

  function formatMoney(n) {
    var x = Number(n);
    if (isNaN(x)) return "0";
    return x.toFixed(2).replace(/\.?0+$/, "");
  }

  function paintHeaderWallet(bal, exp) {
    if (window.__stoneexchDedupeHeader) window.__stoneexchDedupeHeader();
    // Always paint Balance/Exp from AJAX — Redux can lag or get re-locked.
    var box = document.querySelector(".header .user-balance") || document.querySelector(".user-balance");
    if (!box) return false;
    var painted = false;
    var rows = box.children;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.querySelector) continue;
      var span = row.querySelector("span");
      var b = row.querySelector("b");
      if (!span || !b) continue;
      var label = String(span.textContent || "").toLowerCase();
      if (label.indexOf("balance") !== -1 && bal != null) {
        var balText = formatMoney(bal);
        if (b.textContent !== balText) {
          b.textContent = balText;
          painted = true;
        }
      }
      if (label.indexOf("exp") !== -1 && exp != null) {
        var expText = formatMoney(exp);
        if (b.textContent !== expText) {
          b.textContent = expText;
          painted = true;
        }
      }
    }
    return painted;
  }

  function paintHeaderDemoUname() {
    try {
      var tok = getAuthToken();
      var raw = localStorage.getItem("persist:root");
      var data = {};
      var persistUname = "";
      if (raw) {
        var user = JSON.parse(JSON.parse(raw).user || "{}");
        data = user.data || {};
        tok = tok || user.token || "";
        persistUname = String(data.uname || "").trim();
      }
      var nodes = document.querySelectorAll(
        ".user-balance .user-name.dropdown-toggle, .user-name.dropdown > .dropdown-toggle, a.user-name.dropdown-toggle"
      );
      var changed = false;
      var wantName = "";
      if (isDemoSession(data, tok) || isPrivateDemoUname(persistUname)) {
        wantName = "Demo";
      } else if (persistUname && persistUname.toLowerCase() !== "username") {
        wantName = persistUname;
      } else {
        return false;
      }
      for (var i = 0; i < nodes.length; i++) {
        var a = nodes[i];
        if (!a) continue;
        var icon = a.querySelector("i, svg, img");
        var text = String(a.textContent || "").replace(/\s+/g, " ").trim();
        if (text === wantName || text.indexOf(wantName + " ") === 0) continue;
        if (icon) {
          while (a.firstChild && a.firstChild !== icon) a.removeChild(a.firstChild);
          a.insertBefore(document.createTextNode(wantName + " "), icon);
        } else {
          a.textContent = wantName;
        }
        changed = true;
      }
      return changed;
    } catch (e) {
      return false;
    }
  }

  function trustLiveWallet() {
    // Sticky after userdata/placebet — only open (negative) server exp turns lock back on.
    return !!window.__STONEEXCH_TRUST_LIVE_WALLET__;
  }

  // Short hold after placebet only — blocks SPA Exp:0 race, not userdata settle.
  var placebetExpHoldUntil = 0;

  function notePlacebetOpenExp() {
    placebetExpHoldUntil = Date.now() + 2500;
  }

  function inPlacebetExpHold() {
    return Date.now() < placebetExpHoldUntil;
  }

  function markLiveWallet(exp, opts) {
    opts = opts || {};
    var n = Number(exp);
    if (isNaN(n)) n = 0;
    window.__STONEEXCH_LIVE_WALLET_TS__ = Date.now();
    window.__STONEEXCH_LAST_SERVER_EXP__ = n;
    if (n >= 0) {
      // SPA often re-dispatches Exp:0 right after placebet — hold briefly.
      // Userdata Exp:0 after round settle must always clear (scrape parity).
      if (
        !opts.fromUserdata &&
        inPlacebetExpHold() &&
        exposureGuard.exp != null &&
        exposureGuard.exp < 0
      ) {
        window.__STONEEXCH_LAST_SERVER_EXP__ = exposureGuard.exp;
        window.__STONEEXCH_TRUST_LIVE_WALLET__ = true;
        return;
      }
      // Settled / no risk — trust server forever until next open exposure.
      clearStickyExposure();
      try {
        clearTimeout(window.__STONEEXCH_TRUST_LIVE_WALLET_TIMER__);
      } catch (e) {}
      window.__STONEEXCH_TRUST_LIVE_WALLET_TIMER__ = null;
      return;
    }
    // Open exposure from server — keep trusting AJAX values.
    window.__STONEEXCH_TRUST_LIVE_WALLET__ = true;
    exposureGuard.exp = n;
    exposureGuard.ts = Date.now();
  }

  function getAuthToken() {
    try {
      var fl = String(sessionStorage.getItem("stoneexch_first_login_token") || "");
      if (fl) return fl;
    } catch (e0) {}
    try {
      var raw = localStorage.getItem("persist:root");
      if (raw) {
        var user = JSON.parse(JSON.parse(raw).user || "{}");
        if (user.token) return user.token;
      }
    } catch (e) {}
    return getStoredToken();
  }

  function dispatchWallet(bal, exp, meta) {
    var store = findReduxStore();
    if (store) window.__STONEEXCH_STORE__ = store;
    if (!store) return;
    try {
      var tok = getAuthToken();
      if (tok) {
        store.dispatch({ type: "user/setToken", payload: { token: tok } });
      }
      store.dispatch({ type: "user/setLogedIn", payload: { flag: true } });
      var demoFlag =
        !isRealUserSession(meta, tok) &&
        (!!(meta && meta.isDemoUser) ||
          isDemoSession(meta, tok) ||
          isDemoToken(tok));
      store.dispatch({
        type: "user/setUserBalance",
        payload: {
          balanceData: {
            bal: bal,
            exp: exp != null ? exp : 0,
            bcode: (meta && meta.bcode) || "INR",
            isDemoUser: demoFlag,
          },
        },
      });
      if (demoFlag) {
        store.dispatch({ type: "user/setUserName", payload: { uname: "Demo" } });
      } else if (meta && meta.uname && !isPrivateDemoUname(meta.uname)) {
        store.dispatch({ type: "user/setUserName", payload: { uname: meta.uname } });
      }
    } catch (e) {}
    if (
      window.__forceHeaderSync &&
      typeof window.__STONEEXCH_HEADER_EMPTY__ === "function" &&
      window.__STONEEXCH_HEADER_EMPTY__()
    ) {
      window.__forceHeaderSync();
    }
  }

  /**
   * Hard account-switch adopt (real→demo / demo→real).
   * Replaces persist+token+cookie+Redux+header — no merge with previous user.
   */
  function forceAdoptAuthSession(userSlice) {
    if (!userSlice || !userSlice.token) return false;
    try {
      clearLogoutIntent();
      clearLoggedOutFlag();
    } catch (e0) {}
    // Drop previous account wallet + userdata cache before painting the new login.
    clearUserdataCache();
    resetWalletCaches();
    var tok = String(userSlice.token || "");
    var data = userSlice.data || {};
    var isDemo =
      !!data.isDemoUser ||
      isDemoToken(tok) ||
      String(data.uname || "").trim().toLowerCase() === "demo" ||
      isPrivateDemoUname(data.uname);
    var uname = isDemo ? "Demo" : String(data.uname || "").trim();
    var bal = data.bal != null ? data.bal : data.balance;
    if (bal == null && data.balanceData) bal = data.balanceData.bal;
    if (bal == null) bal = isDemo ? 1500 : null;
    var exp = data.exp != null ? data.exp : data.exposure;
    if (exp == null && data.balanceData) exp = data.balanceData.exp;
    if (exp == null) exp = 0;
    var bcode =
      data.bcode ||
      (data.balanceData && data.balanceData.bcode) ||
      "INR";
    if (bal == null) return false;

    var nextUser = {
      token: tok,
      logedIn: true,
      rulesLogin: false,
      popUpLogin: !!userSlice.popUpLogin,
      data: {
        uname: uname,
        bal: bal,
        exp: exp,
        balance: bal,
        exposure: exp,
        bcode: bcode,
        isDemoUser: isDemo,
        balanceData: {
          bal: bal,
          exp: exp,
          bcode: bcode,
          isDemoUser: isDemo,
        },
      },
    };

    try {
      sessionStorage.removeItem("stoneexch_wallet_pin");
      if (isDemo) {
        sessionStorage.setItem("stoneexch_demo_session", String(Date.now()));
        if (window.__stoneexchMarkDemoSession) window.__stoneexchMarkDemoSession();
      } else {
        sessionStorage.removeItem("stoneexch_demo_session");
        if (window.__stoneexchClearDemoSession) window.__stoneexchClearDemoSession();
        sessionStorage.setItem(
          "stoneexch_wallet_pin",
          JSON.stringify({
            bal: bal,
            exp: exp,
            uname: uname,
            id: Number(data.id || data.userId || data.uid || 0) || 0,
            ts: Date.now(),
          })
        );
      }
      sessionStorage.setItem("stoneexch_login_epoch", String(Date.now()));
    } catch (e1) {}

    try {
      localStorage.setItem("token", tok);
      var root = {};
      try {
        var raw = localStorage.getItem("persist:root");
        if (raw) root = JSON.parse(raw);
      } catch (e2) {
        root = {};
      }
      root.user = JSON.stringify(nextUser);
      root._persist =
        root._persist || JSON.stringify({ version: -1, rehydrated: true });
      localStorage.setItem("persist:root", JSON.stringify(root));
    } catch (e3) {}

    try {
      document.cookie =
        "g_token=" +
        encodeURIComponent(tok) +
        "; path=/; SameSite=Lax; Max-Age=604800";
      document.cookie = "local_auth=1; path=/; SameSite=Lax; Max-Age=604800";
    } catch (e4) {}

    // Bust prior account wallet cache so header/Redux cannot keep abhi/etc.
    setActiveWalletSession(tok, uname);
    lastWallet.bal = bal;
    lastWallet.exp = exp;
    lastWallet.ts = Date.now();
    lastWallet.fromServer = true;
    markLiveWallet(exp);
    startLoginGrace();
    if (window.__stoneexchMarkBrowserSession) {
      window.__stoneexchMarkBrowserSession();
    }

    var store = window.__STONEEXCH_STORE__ || findReduxStore();
    if (store && store.dispatch) {
      window.__STONEEXCH_STORE__ = store;
      hookStoreDispatch(store);
      try {
        // Explicit logout first so redux-persist cannot keep prior account.
        try {
          store.dispatch({ type: "user/logoutUser" });
        } catch (eLo) {}
        store.dispatch({ type: "user/setToken", payload: { token: tok } });
        store.dispatch({ type: "user/setLogedIn", payload: { flag: true } });
        store.dispatch({ type: "user/setRulesLogin", payload: { flag: false } });
        store.dispatch({
          type: "user/setUserBalance",
          payload: {
            balanceData: {
              bal: bal,
              exp: exp,
              bcode: bcode,
              isDemoUser: isDemo,
              token: tok,
              uname: uname,
            },
          },
        });
        store.dispatch({ type: "user/setUserName", payload: { uname: uname } });
      } catch (e5) {}
    }

    paintHeaderWallet(bal, exp);
    paintHeaderDemoUname();
    if (window.__forceHeaderSync) {
      try {
        window.__forceHeaderSync();
      } catch (e6) {}
    }
    // SPA login often leaves prior Demo isDemoUser=true — reassert real user.
    if (!isDemo) {
      reassertRealUserProfile(tok, uname, bal, exp, bcode);
    }
    return true;
  }

  function reassertRealUserProfile(tok, uname, bal, exp, bcode) {
    function applyOnce() {
      try {
        sessionStorage.removeItem("stoneexch_demo_session");
        if (window.__stoneexchClearDemoSession) window.__stoneexchClearDemoSession();
      } catch (e0) {}
      try {
        var store = window.__STONEEXCH_STORE__ || findReduxStore();
        if (store && store.dispatch) {
          store.dispatch({
            type: "user/setUserBalance",
            payload: {
              balanceData: {
                bal: bal,
                exp: exp != null ? exp : 0,
                bcode: bcode || "INR",
                isDemoUser: false,
                token: tok,
                uname: uname,
                loginType: "user",
              },
            },
          });
          if (uname) {
            store.dispatch({ type: "user/setUserName", payload: { uname: uname } });
          }
        }
      } catch (e1) {}
      try {
        var raw = localStorage.getItem("persist:root");
        if (raw) {
          var root = JSON.parse(raw);
          var user = JSON.parse(root.user || "{}");
          if (user && user.token === tok) {
            user.data = user.data || {};
            user.data.isDemoUser = false;
            user.data.uname = uname || user.data.uname;
            user.data.loginType = "user";
            if (user.data.balanceData) {
              user.data.balanceData.isDemoUser = false;
              user.data.balanceData.uname = uname || user.data.balanceData.uname;
            }
            root.user = JSON.stringify(user);
            localStorage.setItem("persist:root", JSON.stringify(root));
          }
        }
      } catch (e2) {}
      paintHeaderDemoUname();
    }
    applyOnce();
    setTimeout(applyOnce, 50);
    setTimeout(applyOnce, 200);
    setTimeout(applyOnce, 600);
    setTimeout(applyOnce, 1200);
  }

  window.__stoneexchForceAdoptSession = forceAdoptAuthSession;

  function readWalletPin() {
    try {
      var raw = sessionStorage.getItem("stoneexch_wallet_pin");
      if (!raw) return null;
      var pin = JSON.parse(raw);
      if (!pin || !pin.ts || Date.now() - Number(pin.ts) > 120000) return null;
      if (pin.bal == null) return null;
      return pin;
    } catch (e) {
      return null;
    }
  }

  function isStaleFallbackWallet(w, rdx) {
    if (!w || w.isDemoUser) return false;
    if (String(w.uname || "").toLowerCase() === "demo") return false;
    if (Number(w.bal) !== DEMO_START_BAL || Number(w.exp || 0) !== 0) return false;
    var rdxBal = rdx && rdx.bal != null ? rdx.bal : rdx && rdx.balance;
    if (rdxBal == null) return false;
    return Number(rdxBal) !== DEMO_START_BAL;
  }

  function isDemoToken(tok) {
    tok = String(tok || "");
    return tok.indexOf("dst_") === 0 || tok === "local-demo-token";
  }

  function isPrivateDemoUname(uname) {
    return /^demo_/i.test(String(uname || "").trim());
  }

  function isRealUserSession(data, token) {
    data = data || {};
    token = token || data.token || getAuthToken() || "";
    // tok_ always means password/user login — never treat as Demo.
    if (token && String(token).indexOf("tok_") === 0) {
      var tu = String(data.uname || "").trim().toLowerCase();
      if (tu && tu !== "demo" && !isPrivateDemoUname(data.uname)) return true;
      if (!tu || tu === "username") return true;
    }
    var uname = String(data.uname || "").trim().toLowerCase();
    if (!uname || uname === "demo" || uname === "username") return false;
    if (isPrivateDemoUname(uname)) return false;
    if (isDemoToken(token)) return false;
    if (data.loginType === "user" || data.isDemoUser === false) return true;
    return true;
  }

  function isDemoSession(data, token) {
    data = data || {};
    token = token || data.token || getAuthToken() || "";
    // Leftover isDemoUser from a prior Demo session must not stick after user login.
    if (token && String(token).indexOf("tok_") === 0) return false;
    if (data.loginType === "user") return false;
    if (isRealUserSession(data, token)) return false;
    return (
      data.loginType === "demo" ||
      String(data.uname || "").trim().toLowerCase() === "demo" ||
      isPrivateDemoUname(data.uname) ||
      !!data.isDemoUser ||
      !!(data.balanceData && data.balanceData.isDemoUser) ||
      isDemoToken(token)
    );
  }

  function resolveDemoUname(data, token) {
    data = data || {};
    // Scrape parity: demo header always "Demo" (never internal demo_* wallet id).
    if (isDemoSession(data, token) || isPrivateDemoUname(data.uname)) {
      return "Demo";
    }
    var uname = String(data.uname || "").trim();
    if (uname && uname !== "Username") return uname;
    return uname;
  }

  function walletFromLoginData(data, token) {
    data = data || {};
    token = token || data.token || getAuthToken() || "";
    var bd = data.balanceData;
    var bal =
      data.bal != null
        ? data.bal
        : data.balance != null
          ? data.balance
          : bd && bd.bal != null
            ? bd.bal
            : null;
    var exp =
      data.exp != null
        ? data.exp
        : data.exposure != null
          ? data.exposure
          : bd && bd.exp != null
            ? bd.exp
            : null;
    var isDemo = isDemoSession(data, token);
    if (!isDemo && bal == null) return null;
    if (bal == null) bal = DEMO_START_BAL;
    if (exp == null) exp = 0;
    var uname = resolveDemoUname(data, token);
    return {
      bal: bal,
      exp: exp,
      bcode: (bd && bd.bcode) || data.bcode || "INR",
      isDemoUser: isDemo,
      uname: uname,
    };
  }

  function ensureDemoFlagInRedux() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      if (!user.logedIn) return;
      var data = user.data || {};
      if (!isDemoSession(data, user.token)) return;
      var store = window.__STONEEXCH_STORE__ || findReduxStore();
      if (!store || !store.dispatch) return;
      var rdx = ((store.getState() || {}).user || {}).data || {};
      if (!rdx.isDemoUser) {
        store.dispatch({
          type: "user/setUserBalance",
          payload: {
            balanceData: {
              bal: rdx.bal != null ? rdx.bal : data.bal,
              exp: rdx.exp != null ? rdx.exp : data.exp || 0,
              bcode: rdx.bcode || data.bcode || "INR",
              isDemoUser: true,
            },
          },
        });
      }
      if (
        !rdx.uname ||
        rdx.uname === "Username" ||
        isPrivateDemoUname(rdx.uname) ||
        String(rdx.uname).toLowerCase() === "demo"
      ) {
        store.dispatch({ type: "user/setUserName", payload: { uname: "Demo" } });
      }
    } catch (e) {}
  }

  function syncLoginToRedux() {
    if (shouldSkipAuthRestore()) return false;
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return false;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      if (!user.logedIn || !user.token) return false;
      var store = window.__STONEEXCH_STORE__ || findReduxStore();
      if (!store || !store.dispatch) return false;
      window.__STONEEXCH_STORE__ = store;
      hookStoreDispatch(store);
      var st = store.getState();
      var data = user.data || {};
      var pin = readWalletPin();
      var persistUname = String((data && data.uname) || "").trim();
      var pinUname = pin && pin.uname ? String(pin.uname).trim() : "";
      // Never let an old wallet pin (e.g. Demo001) overwrite a newer login uname.
      var pinMatchesUser =
        !!pin &&
        !!pinUname &&
        !!persistUname &&
        pinUname.toLowerCase() === persistUname.toLowerCase();
      if (
        pin &&
        pin.bal != null &&
        pinMatchesUser &&
        String(pin.uname).toLowerCase() !== "demo" &&
        (!lastWallet.ts || !pin.ts || Number(pin.ts) >= Number(lastWallet.ts))
      ) {
        data = Object.assign({}, data, {
          bal: pin.bal,
          exp: pin.exp != null ? pin.exp : 0,
          uname: persistUname,
          isDemoUser: false,
        });
        if (data.balanceData) {
          data.balanceData = Object.assign({}, data.balanceData, {
            bal: pin.bal,
            exp: pin.exp != null ? pin.exp : 0,
            isDemoUser: false,
          });
        }
      } else if (pin && pin.bal != null && pinMatchesUser) {
        data = Object.assign({}, data, {
          bal: pin.bal,
          exp: pin.exp != null ? pin.exp : 0,
          uname: persistUname || pin.uname,
        });
      } else if (pin && pinUname && persistUname && !pinMatchesUser) {
        try {
          sessionStorage.removeItem("stoneexch_wallet_pin");
        } catch (ePin) {}
      }
      var w = walletFromLoginData(data, user.token);
      if (!w) return false;
      if (w.exp != null && Number(w.exp) < 0) seedExposureGuard(w.exp);
      var bd = {
        bal: w.bal,
        exp: w.exp,
        bcode: w.bcode,
        isDemoUser: w.isDemoUser,
      };
      if (st && st.user && st.user.logedIn && st.user.token === user.token) {
        var rdx = (st.user.data || {});
        var needsBal =
          (rdx.bal == null && rdx.balance == null && bd.bal != null) ||
          (bd.bal != null &&
            (rdx.bal !== bd.bal || (rdx.exp || 0) !== (bd.exp || 0)));
        var needsDemo = !!bd.isDemoUser !== !!rdx.isDemoUser;
        if ((needsBal || needsDemo) && isStaleFallbackWallet(w, rdx)) {
          return true;
        }
        if (needsBal || needsDemo) {
          store.dispatch({
            type: "user/setUserBalance",
            payload: { balanceData: bd },
          });
        }
        var demoUname = resolveDemoUname(data, user.token);
        if (
          demoUname &&
          (!rdx.uname ||
            rdx.uname === "Username" ||
            rdx.uname !== demoUname ||
            isPrivateDemoUname(rdx.uname))
        ) {
          store.dispatch({
            type: "user/setUserName",
            payload: { uname: demoUname },
          });
        }
        ensureDemoFlagInRedux();
        return true;
      }
      store.dispatch({ type: "user/setToken", payload: { token: user.token } });
      store.dispatch({ type: "user/setLogedIn", payload: { flag: true } });
      store.dispatch({ type: "user/setRulesLogin", payload: { flag: false } });
      store.dispatch({
        type: "user/setUserBalance",
        payload: { balanceData: bd },
      });
      var demoUname = resolveDemoUname(data, user.token);
      if (demoUname) {
        store.dispatch({ type: "user/setUserName", payload: { uname: demoUname } });
      }
      ensureDemoFlagInRedux();
      return true;
    } catch (e) {
      return false;
    }
  }

  function ensureReduxAuthLoop() {
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (isLoggingOut()) {
        clearInterval(timer);
        return;
      }
      if (hasPersistedSession() && !inLoginGrace()) {
        startLoginGrace();
      }
      if (syncLoginToRedux() || tries > 80) {
        clearInterval(timer);
      }
    }, 150);
  }

  function isDemoPersistUser(user) {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return false;
      user = user || JSON.parse(JSON.parse(raw).user || "{}");
    } catch (e) {
      return false;
    }
    if (!user.logedIn) return false;
    var data = user.data || {};
    var tok = String(user.token || getStoredToken() || "");
    return (
      !!data.isDemoUser ||
      !!(data.balanceData && data.balanceData.isDemoUser) ||
      String(data.uname || "").trim().toLowerCase() === "demo" ||
      tok === "local-demo-token" ||
      tok.indexOf("dst_") === 0
    );
  }

  function isHardReloadNavigation() {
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
    // Keep Demo (and real) sessions across page refresh — only clear on explicit logout.
    if (window.__DEMO_LOGIN_GATE__) return;
    if (isLoggedOut()) {
      // Spurious logout flag with a still-valid persist (common after false 401 / race):
      // recover the session instead of wiping it on refresh.
      if (hasPersistedSession() && (isHardReloadNavigation() || isLoginGraceBoot())) {
        try {
          clearLoggedOutFlag();
          clearLogoutIntent();
        } catch (eRec) {}
        return;
      }
      clearAuth();
      return;
    }
  }

  var bootAtMs = Date.now();
  function isLoginGraceBoot() {
    // First seconds after script load / reload — never treat Redux empty as logout.
    return Date.now() - bootAtMs < 35000;
  }

  function blockDemoLoginTransport(url) {
    // Always allow /api/front/demo-login — React SPA demo button needs it.
    return false;
  }

  function demoBlockedResponseText() {
    return JSON.stringify({ status: 403, msg: "Demo login blocked" });
  }

  function stripDemoPersistIfLoggedOut() {
    if (!isLoggedOut()) return;
    if (!isDemoPersistUser()) return;
    clearAuth();
  }

  function shouldSkipAuthRestore() {
    if (isLoggedOut()) return true;
    try {
      if (window.__stoneexchIsLoggingOut && window.__stoneexchIsLoggingOut()) return true;
    } catch (e) {}
    return false;
  }

  function clearAuthCookies() {
    var expire = "; Max-Age=0; path=/; SameSite=Lax";
    try {
      var host = String(location.hostname || "");
      document.cookie = "g_token=" + expire;
      document.cookie = "local_auth=0" + expire;
      document.cookie = "token=" + expire;
      document.cookie = "user_token=" + expire;
      document.cookie = "auth_token=" + expire;
      // Also clear host-scoped copies (proxy / CF sometimes set these).
      if (host && host.indexOf(".") !== -1) {
        document.cookie = "g_token=" + expire + "; domain=" + host;
        document.cookie = "g_token=" + expire + "; domain=." + host.replace(/^www\./, "");
        document.cookie = "local_auth=0" + expire + "; domain=" + host;
      }
    } catch (e) {}
  }

  function clearUserdataCache() {
    try {
      window.__STONEEXCH_USERDATA_CACHE_TEXT__ = "";
      window.__STONEEXCH_USERDATA_CACHE_TOKEN__ = "";
      window.__STONEEXCH_USERDATA_LAST__ = 0;
      window.__STONEEXCH_WALLET_DIRTY__ = true;
      window.__STONEEXCH_WALLET_DIRTY_REASON__ = "account-switch";
      window.__STONEEXCH_WALLET_DIRTY_AT__ = Date.now();
    } catch (e) {}
  }

  window.__stoneexchClearUserdataCache = clearUserdataCache;

  function clearAuth() {
    try {
      if (window.__stoneexchClearDemoSession) window.__stoneexchClearDemoSession();
      sessionStorage.removeItem("stoneexch_wallet_pin");
      sessionStorage.removeItem("stoneexch_demo_session");
      sessionStorage.removeItem("stoneexch_go_home");
      sessionStorage.removeItem("stoneexch_after_login");
      // Hard wipe — leaving logedIn:false persist lets SPA rewrite a live session on login refresh.
      localStorage.removeItem("token");
      localStorage.removeItem("persist:root");
    } catch (e) {
      try {
        localStorage.removeItem("token");
        localStorage.removeItem("persist:root");
      } catch (e2) {}
    }
    clearAuthCookies();
    clearUserdataCache();
    window.__STONEEXCH_GAME_ACCESS__ = null;
    window.__STONEEXCH_GAME_LOCKS__ = null;
    resetWalletCaches();
    try {
      paintHeaderWallet(0, 0);
    } catch (ePaint) {}
  }

  function normalizeLogoutLabel(text) {
    return String(text || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function isLogoutLabel(label) {
    label = normalizeLogoutLabel(label);
    if (!label) return false;
    return (
      label === "signout" ||
      /\bsignout\b/.test(label) ||
      label === "logout" ||
      /\blog\s*out\b/.test(label) ||
      /\bsign\s*out\b/.test(label)
    );
  }

  function isProfileMenuRow(el) {
    if (!el || !el.closest) return false;
    return !!(
      el.closest(".dropdown-menu") ||
      el.closest("[data-stoneexch-profile-menu]") ||
      el.closest(".list-group")
    );
  }

  function dispatchLogout() {
    var store = window.__STONEEXCH_STORE__ || findReduxStore();
    if (!store || !store.dispatch) return;
    try {
      store.dispatch({ type: "user/logoutUser" });
    } catch (e) {
      try {
        store.dispatch({ type: "user/setLogedIn", payload: { flag: false } });
        store.dispatch({ type: "user/setToken", payload: { token: "" } });
      } catch (e2) {}
    }
  }

  function decryptPayload(outer) {
    try {
      if (!outer || typeof outer !== "object") return outer;
      var inner = outer.data;
      if (typeof inner === "string" && window.CryptoJS) {
        var bytes = CryptoJS.AES.decrypt(inner, API_KEY);
        inner = JSON.parse(bytes.toString(CryptoJS.enc.Utf8));
      }
      return inner;
    } catch (e) {
      return outer;
    }
  }

  function walletFromPayload(payload) {
    var data = (payload && payload.data) || payload || {};
    if (data.balanceData && typeof data.balanceData === "object") {
      data = Object.assign({}, data, data.balanceData);
    }
    var wallet = data.balanceData || data;
    var bal = wallet.bal != null ? wallet.bal : wallet.balance;
    if (bal == null && data.bal != null) bal = data.bal;
    if (bal == null && data.balance != null) bal = data.balance;
    if (bal == null) return null;
    var exp = wallet.exp != null ? wallet.exp : wallet.exposure;
    if (exp == null) exp = 0;
    var uname = data.uname || wallet.uname;
    var tok = data.token || getAuthToken();
    var demoFlag = isRealUserSession({ uname: uname, token: tok }, tok)
      ? false
      : !!(wallet.isDemoUser || data.isDemoUser);
    if (!demoFlag && String(uname || "").trim().toLowerCase() === "demo") {
      demoFlag = true;
    }
    if (!demoFlag && isDemoToken(tok)) {
      demoFlag = true;
    }
    return {
      bal: bal,
      exp: exp,
      bcode: wallet.bcode || data.bcode || "INR",
      isDemoUser: demoFlag,
      uname: uname,
      id: Number(data.id || data.userId || data.uid || wallet.id || 0) || 0,
      userId: Number(data.id || data.userId || data.uid || wallet.id || 0) || 0,
      token: data.token,
      gameAccess: data.gameAccess || wallet.gameAccess,
      gameLocks: data.gameLocks || wallet.gameLocks,
      fromServer: true,
    };
  }

  function shouldRejectStaleWallet(w) {
    if (!w || w.fromServer) return false;
    if (!lastWallet.ts || Date.now() - lastWallet.ts > 120000) return false;
    if (lastWallet.bal == null) return false;
    return (
      Number(w.bal) !== Number(lastWallet.bal) ||
      Number(w.exp || 0) !== Number(lastWallet.exp || 0)
    );
  }

  function payloadNeedsPasswordChange(payload) {
    var data = (payload && payload.data) || payload || {};
    if (!data || typeof data !== "object") return false;
    return data.login === false || data.login === "false" || data.login === 0;
  }

  function isFirstLoginPending() {
    try {
      return sessionStorage.getItem("stoneexch_first_login_pending") === "1";
    } catch (e) {
      return false;
    }
  }

  function markFirstLoginPending() {
    try {
      sessionStorage.setItem("stoneexch_first_login_pending", "1");
    } catch (e) {}
  }

  function clearFirstLoginPending() {
    try {
      sessionStorage.removeItem("stoneexch_first_login_pending");
    } catch (e) {}
  }

  function parseMoneyText(value) {
    var n = parseFloat(String(value || "").replace(/[^\d.-]/g, ""));
    return isNaN(n) ? null : n;
  }

  function visibleText() {
    try {
      var now = Date.now();
      if (
        visibleText._cache &&
        now - (visibleText._at || 0) < 2000
      ) {
        return visibleText._cache;
      }
      // Prefer match panel — full body.innerText on game-details freezes the tab.
      var scope =
        document.querySelector(".my-bet, .matched-bet, .right-sidebar, .bet-slip") ||
        document.querySelector(".header") ||
        null;
      var text = "";
      if (scope && scope.innerText) text = scope.innerText;
      else if (document.body && document.body.innerText) text = document.body.innerText;
      visibleText._cache = text;
      visibleText._at = now;
      return text;
    } catch (e) {
      return "";
    }
  }

  function activeMatchedBetExposureFromDom() {
    var text = visibleText();
    var path = String(location.pathname || "");
    var onGameDetails = /\/game-details\//i.test(path);

    if (/MATCHED BET\s*\(\s*[1-9]\d*\s*\)/i.test(text)) {
      var m = text.match(/MATCHED BET\s*\(\s*([1-9]\d*)\s*\)/i);
      if (m && Number(m[1]) > 0) {
        var marketExp = marketExposureFromDom();
        if (marketExp != null && marketExp < 0) return marketExp;
        if (exposureGuard.exp != null && exposureGuard.exp < 0) return exposureGuard.exp;
        if (lastWallet.exp != null && lastWallet.exp < 0) return lastWallet.exp;
      }
    }

    if (text.indexOf("My Bet") !== -1 && text.indexOf("Matched Bet") !== -1) {
      var lines = text.split(/\n+/);
      var inMatched = false;
      var totalStake = 0;
      for (var i = 0; i < lines.length; i++) {
        var line = String(lines[i] || "").replace(/\s+/g, " ").trim();
        if (!line) continue;
        if (/^Matched Bet\b/i.test(line) || /Matched Bet\s+Odds\s+Stake/i.test(line)) {
          inMatched = true;
          continue;
        }
        if (!inMatched) continue;
        if (/^(Unmatched|Fancy|Book|Min:|Max:|Cashout|Bet Slip)\b/i.test(line)) break;
        var nums = line.match(/-?\d+(?:\.\d+)?/g);
        if (!nums || nums.length < 2) continue;
        var stake = parseMoneyText(nums[nums.length - 1]);
        if (stake && stake > 0) totalStake += stake;
      }
      if (totalStake > 0) return -totalStake;
    }

    if (onGameDetails && /MATCHED BET/i.test(text)) {
      var marketExp2 = marketExposureFromDom();
      if (marketExp2 != null && marketExp2 < 0) return marketExp2;
    }
    return null;
  }

  function hasActiveOpenBets() {
    var text = visibleText();
    if (/MATCHED BET\s*\(\s*[1-9]\d*\s*\)/i.test(text)) return true;
    if (text.indexOf("My Bet") !== -1 && text.indexOf("Matched Bet") !== -1) return true;
    if (/\/game-details\//i.test(location.pathname || "") && /MATCHED BET/i.test(text)) {
      return true;
    }
    return false;
  }

  function marketExposureFromDom() {
    if (!hasActiveOpenBets()) return null;
    var worst = 0;
    var nodes = document.querySelectorAll(
      ".bet-table .profit-loss, .bet-table .book, .bet-nation-book, .profit-loss, .book-value, .bet-table-row b"
    );
    for (var i = 0; i < nodes.length; i++) {
      var n = parseMoneyText(nodes[i].textContent);
      if (n != null && n < 0 && n < worst) worst = n;
    }
    if (worst < 0) return worst;
    return null;
  }

  function readPersistExposure() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return null;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      var data = user.data || {};
      var exp =
        data.exp != null
          ? data.exp
          : data.exposure != null
            ? data.exposure
            : data.balanceData && data.balanceData.exp != null
              ? data.balanceData.exp
              : null;
      return parseMoneyText(exp);
    } catch (e) {
      return null;
    }
  }

  function clearStickyExposure() {
    exposureGuard.exp = null;
    exposureGuard.ts = 0;
    placebetExpHoldUntil = 0;
    window.__STONEEXCH_LAST_SERVER_EXP__ = 0;
    window.__STONEEXCH_TRUST_LIVE_WALLET__ = true;
    try {
      var pinRaw = sessionStorage.getItem("stoneexch_wallet_pin");
      if (pinRaw) {
        var pin = JSON.parse(pinRaw);
        if (pin && Number(pin.exp || 0) < 0) {
          pin.exp = 0;
          pin.ts = Date.now();
          sessionStorage.setItem("stoneexch_wallet_pin", JSON.stringify(pin));
        }
      }
    } catch (ePin) {}
    try {
      var raw = localStorage.getItem("persist:root");
      if (raw) {
        var root = JSON.parse(raw);
        var user = JSON.parse(root.user || "{}");
        if (user && user.data) {
          var dirty = false;
          if (Number(user.data.exp || 0) < 0) {
            user.data.exp = 0;
            dirty = true;
          }
          if (user.data.balanceData && Number(user.data.balanceData.exp || 0) < 0) {
            user.data.balanceData.exp = 0;
            dirty = true;
          }
          if (dirty) {
            root.user = JSON.stringify(user);
            localStorage.setItem("persist:root", JSON.stringify(root));
          }
        }
      }
    } catch (ePersist) {}
  }

  function resolveLockedExposure(incoming) {
    var now = Date.now();
    if (incoming < 0) return incoming;
    // Settled / no risk from server — never re-lock stale Exp on /home or elsewhere.
    if (trustLiveWallet()) return incoming;
    if (
      window.__STONEEXCH_LAST_SERVER_EXP__ != null &&
      Number(window.__STONEEXCH_LAST_SERVER_EXP__) >= 0
    ) {
      return incoming;
    }
    if (lastWallet.fromServer && (lastWallet.exp == null || Number(lastWallet.exp) >= 0)) {
      return incoming;
    }
    if (lastWallet.ts && (lastWallet.exp == null || Number(lastWallet.exp) >= 0)) {
      return incoming;
    }
    // Home / casino lobby: no matched-bet DOM — do not invent Exp from pin/persist.
    var path = String(location.pathname || "");
    if (!/\/game-details\//i.test(path)) {
      return incoming;
    }

    var candidates = [];
    // Short hold only (placebet SPA Exp:0 race) — was 5 min and stuck after settle.
    if (exposureGuard.exp != null && exposureGuard.exp < 0 && now - exposureGuard.ts < 8000) {
      candidates.push(exposureGuard.exp);
    }
    if (lastWallet.exp != null && lastWallet.exp < 0 && lastWallet.ts && now - lastWallet.ts < 8000) {
      candidates.push(lastWallet.exp);
    }
    if (inPlacebetExpHold()) {
      var pin = readWalletPin();
      if (pin && pin.exp != null) {
        var pinExp = parseMoneyText(pin.exp);
        if (pinExp != null && pinExp < 0) candidates.push(pinExp);
      }
    }
    if (hasActiveOpenBets()) {
      var domExp = activeMatchedBetExposureFromDom();
      if (domExp != null && domExp < 0) candidates.push(domExp);
      var marketExp = marketExposureFromDom();
      if (marketExp != null && marketExp < 0) candidates.push(marketExp);
    }

    if (!candidates.length) return incoming;
    var locked = candidates[0];
    for (var i = 1; i < candidates.length; i++) {
      if (candidates[i] < locked) locked = candidates[i];
    }
    if ((incoming === 0 || incoming > 0) && locked < 0) return locked;
    return incoming;
  }

  function normalizeWalletExposure(w) {
    var incoming = Number(w && w.exp != null ? w.exp : 0);
    if (isNaN(incoming)) incoming = 0;
    var now = Date.now();

    if (incoming < 0) {
      exposureGuard.exp = incoming;
      exposureGuard.ts = now;
      return incoming;
    }

    var next = resolveLockedExposure(incoming);
    if (next < 0) {
      exposureGuard.exp = next;
      exposureGuard.ts = now;
      return next;
    }

    // Server / settled Exp:0 — drop sticky guard immediately (was 5s delay).
    if (incoming === 0) {
      clearStickyExposure();
    }
    return incoming;
  }

  function seedExposureGuard(exp) {
    var val = parseMoneyText(exp);
    if (val == null || val >= 0) return;
    exposureGuard.exp = val;
    exposureGuard.ts = Date.now();
  }

  function extractBalanceExp(bd) {
    if (!bd || typeof bd !== "object") return { value: null, found: false };
    if (bd.exp != null) return { value: parseMoneyText(bd.exp), found: true };
    if (bd.exposure != null) return { value: parseMoneyText(bd.exposure), found: true };
    if (bd.balanceData && typeof bd.balanceData === "object" && bd.balanceData.exp != null) {
      return { value: parseMoneyText(bd.balanceData.exp), found: true };
    }
    return { value: null, found: false };
  }

  function currentStoreExp(store) {
    try {
      var data = ((store.getState() || {}).user || {}).data || {};
      if (data.exp != null) return parseMoneyText(data.exp);
      if (data.exposure != null) return parseMoneyText(data.exposure);
      if (data.balanceData && data.balanceData.exp != null) {
        return parseMoneyText(data.balanceData.exp);
      }
    } catch (e) {}
    return null;
  }

  function reduxWalletOutOfSync(bal, exp) {
    try {
      var store = window.__STONEEXCH_STORE__ || findReduxStore();
      if (!store || !store.getState) return false;
      var rdx = ((store.getState() || {}).user || {}).data || {};
      var rdxBal = rdx.bal != null ? rdx.bal : rdx.balance;
      if (rdxBal == null && rdx.balanceData && rdx.balanceData.bal != null) {
        rdxBal = rdx.balanceData.bal;
      }
      if (rdxBal == null) return true;
      var rdxExp =
        rdx.exp != null
          ? rdx.exp
          : rdx.exposure != null
            ? rdx.exposure
            : rdx.balanceData && rdx.balanceData.exp != null
              ? rdx.balanceData.exp
              : 0;
      return (
        Number(rdxBal) !== Number(bal) || Number(rdxExp || 0) !== Number(exp || 0)
      );
    } catch (e) {
      return false;
    }
  }

  function hookStoreDispatch(store) {
    if (!store || store.__stoneexchDispatchHooked) return;
    store.__stoneexchDispatchHooked = true;
    var origDispatch = store.dispatch.bind(store);
    store.dispatch = function (action) {
      if (
        action &&
        action.type === "user/setUserBalance" &&
        action.payload &&
        action.payload.balanceData &&
        !isLoggedOut()
      ) {
        var bd = action.payload.balanceData;
        // SPA userdata does setUserBalance({balanceData: g.data}). A stale Bearer can
        // report another session's wallet (demo bal 0) and wipe the fresh demo 1500.
        try {
          var tok = getAuthToken();
          var bdTok = bd.token != null ? String(bd.token) : "";
          var bdUname = String(bd.uname || "").trim();
          var sessUname = String(lastWallet.uname || "").trim();
          // Never keep previous account wallet when token/uname switched.
          if (bdTok && tok && bdTok !== String(tok)) {
            // Stale dispatch for old session — ignore (do not paint old balance).
            return action;
          }
          // User login (tok_) must never keep leftover Demo isDemoUser from SPA.
          if (tok && String(tok).indexOf("tok_") === 0) {
            var realU =
              String(lastWallet.uname || bd.uname || "").trim() ||
              String(bd.uname || "").trim();
            if (
              realU &&
              realU.toLowerCase() !== "demo" &&
              !isPrivateDemoUname(realU)
            ) {
              bd = Object.assign({}, bd, {
                isDemoUser: false,
                loginType: "user",
                uname: realU,
                token: tok,
              });
              action = Object.assign({}, action, {
                payload: Object.assign({}, action.payload, { balanceData: bd }),
              });
            } else if (bd.isDemoUser) {
              bd = Object.assign({}, bd, { isDemoUser: false, loginType: "user", token: tok });
              action = Object.assign({}, action, {
                payload: Object.assign({}, action.payload, { balanceData: bd }),
              });
            }
          }
          if (
            bdUname &&
            sessUname &&
            bdUname.toLowerCase() !== "demo" &&
            sessUname.toLowerCase() !== "demo" &&
            bdUname.toLowerCase() !== sessUname.toLowerCase() &&
            lastWallet.ts &&
            lastWallet.bal != null
          ) {
            bd = Object.assign({}, bd, {
              bal: lastWallet.bal,
              exp: lastWallet.exp != null ? lastWallet.exp : 0,
              bcode: bd.bcode || "INR",
              isDemoUser: false,
              token: tok,
              uname: sessUname,
            });
            action = Object.assign({}, action, {
              payload: Object.assign({}, action.payload, { balanceData: bd }),
            });
          }
          // Only protect fresh demo 1500 against a same-token bal:0 race — not cross-user.
          if (
            (inLoginGrace() || isDemoToken(tok)) &&
            isDemoToken(tok) &&
            Number(bd.bal) === 0 &&
            lastWallet.bal != null &&
            Number(lastWallet.bal) > 0 &&
            (!lastWallet.token || lastWallet.token === String(tok))
          ) {
            bd = Object.assign({}, bd, {
              bal: lastWallet.bal,
              exp: lastWallet.exp != null ? lastWallet.exp : 0,
              isDemoUser: true,
              token: tok,
            });
            action = Object.assign({}, action, {
              payload: Object.assign({}, action.payload, { balanceData: bd }),
            });
          }
        } catch (eGrace) {}
        var parsed = extractBalanceExp(bd);
        var nextBd;
        if (!parsed.found) {
          // Do not inherit previous user's Exp when balance payload omitted exp.
          if (
            lastWallet.fromServer &&
            lastWallet.token &&
            tok &&
            lastWallet.token === String(tok)
          ) {
            nextBd = Object.assign({}, bd, {
              exp: lastWallet.exp != null ? lastWallet.exp : 0,
            });
          } else {
            nextBd = Object.assign({}, bd, { exp: 0 });
          }
        } else {
          var expIn = parsed.value != null ? parsed.value : 0;
          var nextExp;
          if (
            Number(expIn) >= 0 &&
            inPlacebetExpHold() &&
            exposureGuard.exp != null &&
            exposureGuard.exp < 0
          ) {
            // SPA Exp:0 race right after placebet — keep open Exp briefly.
            nextExp = exposureGuard.exp;
          } else if (
            trustLiveWallet() ||
            (window.__STONEEXCH_LAST_SERVER_EXP__ != null &&
              Number(window.__STONEEXCH_LAST_SERVER_EXP__) >= 0 &&
              Number(expIn) >= 0)
          ) {
            nextExp = expIn;
          } else {
            nextExp = normalizeWalletExposure({ exp: expIn });
          }
          nextBd = Object.assign({}, bd, { exp: nextExp });
        }
        if (nextBd !== bd) {
          action = Object.assign({}, action, {
            payload: Object.assign({}, action.payload, { balanceData: nextBd }),
          });
        }
      }
      // Reload race: SPA SWR treats early userdata 401 as logoutUser even when
      // persist:root still has a valid session. Swallow that false logout.
      try {
        if (
          action &&
          !hasRecentLogoutIntent() &&
          !isLoggedOut() &&
          hasPersistedSession() &&
          (isLoginGraceBoot() || inLoginGrace() || isHardReloadNavigation())
        ) {
          var t = action.type || "";
          if (t === "user/logoutUser") {
            try {
              syncLoginToRedux();
            } catch (eSync) {}
            return action;
          }
          if (
            t === "user/setLogedIn" &&
            action.payload &&
            action.payload.flag === false
          ) {
            try {
              syncLoginToRedux();
            } catch (eSync2) {}
            return action;
          }
          if (t === "user/setToken" && action.payload && !action.payload.token) {
            return action;
          }
        }
      } catch (eBlock) {}
      return origDispatch(action);
    };
  }

  function getLockedExposureValue() {
    return resolveLockedExposure(0);
  }

  function enforceHeaderExposureLock() {
    // Never paint stale Exp over settled server wallet (Exp:0).
    if (trustLiveWallet()) return;
    if (
      window.__STONEEXCH_LAST_SERVER_EXP__ != null &&
      Number(window.__STONEEXCH_LAST_SERVER_EXP__) >= 0
    ) {
      return;
    }
    if (lastWallet.ts && (lastWallet.exp == null || Number(lastWallet.exp) >= 0)) return;
    var locked = getLockedExposureValue();
    if (locked == null || locked >= 0) return;
    var expText = formatMoney(locked);
    var box = document.querySelector(".header .user-balance") || document.querySelector(".user-balance");
    if (!box) return;
    var rows = box.children;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var span = row && row.querySelector ? row.querySelector("span") : null;
      var b = row && row.querySelector ? row.querySelector("b") : null;
      if (!span || !b) continue;
      if (String(span.textContent || "").toLowerCase().indexOf("exp") === -1) continue;
      if (b.textContent === expText) return;
    }
    paintHeaderWallet(lastWallet.bal, locked);
  }

  var expLockTimer = null;
  function scheduleExposureHeaderLock() {
    if (expLockTimer) return;
    expLockTimer = setTimeout(function () {
      expLockTimer = null;
      enforceHeaderExposureLock();
    }, 150);
  }

  function startExposureHeaderLock() {
    if (!/\/game-details\//i.test(String(location.pathname || ""))) return;
    if (window.__STONEEXCH_EXP_LOCK_OBS__) return;
    window.__STONEEXCH_EXP_LOCK_OBS__ = true;
    if (!window.MutationObserver) return;
    var obs = new MutationObserver(function () {
      scheduleExposureHeaderLock();
    });
    var target = document.querySelector(".header .user-balance") || document.querySelector(".header");
    if (!target) return;
    obs.observe(target, { childList: true, subtree: true });
    setInterval(enforceHeaderExposureLock, 5000);
  }

  window.__stoneexchNormalizeExposure = function (exp) {
    return normalizeWalletExposure({ exp: exp });
  };
  window.__stoneexchGetLockedExposure = getLockedExposureValue;
  window.__stoneexchHasActiveOpenBets = hasActiveOpenBets;

  function isDemoAccountFallback(w) {
    if (!w) return false;
    return (
      !!w.isDemoUser &&
      String(w.uname || "").toLowerCase() === "demo" &&
      Number(w.bal) === 1500 &&
      Number(w.exp || 0) === 0
    );
  }

  function shouldIgnoreWallet(w) {
    if (!w || w.bal == null) return true;
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return false;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      var sess = user.data || {};
      var sessTok = String(user.token || getStoredToken() || "");
      var wTok = String(w.token || "");
      var sessDemo =
        !!sess.isDemoUser ||
        isDemoSession(sess, sessTok) ||
        String(sess.uname || "").trim().toLowerCase() === "demo" ||
        isDemoToken(sessTok);
      var walletDemo =
        !!w.isDemoUser ||
        String(w.uname || "").trim().toLowerCase() === "demo" ||
        isPrivateDemoUname(w.uname) ||
        isDemoToken(wTok);
      // Active demo session: never accept a stale real userdata/wallet.
      if (sessDemo && !walletDemo) return true;
      if (sessDemo) return false;
      var sessUname = String(sess.uname || "").trim();
      if (!sessUname || sessUname.toLowerCase() === "demo") return false;
      if (isDemoAccountFallback(w)) return true;
      if (w.isDemoUser && String(w.uname || "").toLowerCase() === "demo") return true;
    } catch (e) {}
    return false;
  }

  function applyWallet(w) {
    if (isLoggedOut()) return;
    if (isFirstLoginPending()) return;
    if (!w || w.bal == null || shouldIgnoreWallet(w)) return;
    if (shouldRejectStaleWallet(w)) return;
    try {
      var curTok = getAuthToken();
      var wTok = String(w.token || "");
      // Drop wallets for a previous session (stale userdata Bearer vs new demo token).
      if (wTok && curTok && wTok !== String(curTok)) return;
      if (wTok && activeWalletToken && wTok !== String(activeWalletToken)) return;
      if (!walletBelongsToActiveSession(w)) return;
      if (
        inLoginGrace() &&
        isDemoToken(curTok) &&
        Number(w.bal) === 0 &&
        lastWallet.bal != null &&
        Number(lastWallet.bal) > 0 &&
        (!lastWallet.token || lastWallet.token === String(curTok))
      ) {
        return;
      }
    } catch (eTok) {}
    if (
      isDemoSession(w) ||
      String((w.uname || "")).toLowerCase() === "demo" ||
      isPrivateDemoUname(w.uname)
    ) {
      // Never rebrand a real user-login (tok_) wallet as Demo.
      if (w.token && String(w.token).indexOf("tok_") === 0) {
        w.isDemoUser = false;
      } else if (isDemoToken(w.token || getAuthToken())) {
        w.isDemoUser = true;
        w.uname = "Demo";
      } else if (w.isDemoUser !== false) {
        w.isDemoUser = true;
        w.uname = "Demo";
      }
    }
    if (w.fromServer) {
      markLiveWallet(w.exp, { fromUserdata: !!w.fromUserdata });
    }
    var nextExp;
    // Userdata is source of truth after win/loss — always take server Exp (incl. 0).
    if (w.fromUserdata || (w.fromServer && Number(w.exp) >= 0 && !inPlacebetExpHold())) {
      nextExp = w.exp != null ? Number(w.exp) : 0;
      if (isNaN(nextExp)) nextExp = 0;
      if (nextExp >= 0) clearStickyExposure();
    } else if (
      Number(w.exp) >= 0 &&
      !w.fromUserdata &&
      inPlacebetExpHold() &&
      exposureGuard.exp != null &&
      exposureGuard.exp < 0
    ) {
      // SPA Exp:0 race after placebet only — userdata settle must clear.
      nextExp = exposureGuard.exp;
    } else if (trustLiveWallet() || w.fromServer) {
      nextExp = w.exp != null ? w.exp : 0;
      // Never re-apply stale negative pin/persist over a settled server wallet.
      if (
        Number(nextExp) < 0 &&
        window.__STONEEXCH_LAST_SERVER_EXP__ != null &&
        Number(window.__STONEEXCH_LAST_SERVER_EXP__) >= 0 &&
        !inPlacebetExpHold()
      ) {
        nextExp = 0;
        clearStickyExposure();
      }
    } else {
      nextExp = normalizeWalletExposure(w);
    }
    w.exp = nextExp;
    if (w.token) {
      setActiveWalletSession(w.token, w.uname || lastWallet.uname);
    } else if (w.uname) {
      lastWallet.uname = String(w.uname).trim();
    }
    if (w.fromServer) {
      try {
        var storeRef = window.__STONEEXCH_STORE__ || findReduxStore();
        var rdxBal =
          storeRef && storeRef.getState
            ? Number((((storeRef.getState() || {}).user || {}).data || {}).bal)
            : NaN;
        if (
          !isNaN(rdxBal) &&
          rdxBal !== Number(w.bal) &&
          (rdxBal === 0 || lastWallet.bal === 0 || lastWallet.bal == null)
        ) {
          lastWallet.ts = 0;
        }
      } catch (e) {}
    }
    if (
      lastWallet.bal === w.bal &&
      (lastWallet.exp || 0) === nextExp &&
      lastWallet.ts
    ) {
      if (reduxWalletOutOfSync(w.bal, nextExp)) {
        dispatchWallet(w.bal, nextExp, w);
      }
      paintHeaderWallet(w.bal, nextExp);
      paintHeaderDemoUname();
      return;
    }
    lastWallet.bal = w.bal;
    lastWallet.exp = nextExp;
    lastWallet.ts = Date.now();
    lastWallet.fromServer = !!w.fromServer;
    if (
      !w.isDemoUser &&
      String(w.uname || "").toLowerCase() !== "demo" &&
      !isPrivateDemoUname(w.uname)
    ) {
      try {
        sessionStorage.setItem(
          "stoneexch_wallet_pin",
          JSON.stringify({
            bal: w.bal,
            exp: nextExp,
            uname: w.uname || "",
            id:
              Number(w.id || w.userId || w.uid || 0) ||
              (function () {
                try {
                  var p = sessionStorage.getItem("stoneexch_wallet_pin");
                  if (!p) return 0;
                  var j = JSON.parse(p);
                  return Number(j && (j.id || j.userId || j.uid)) || 0;
                } catch (e0) {
                  return 0;
                }
              })(),
            ts: Date.now(),
          })
        );
      } catch (e) {}
    }
    var raw = localStorage.getItem("persist:root");
    if (!raw && window.__mergePersistUser) {
      window.__mergePersistUser({
        token: w.token || getAuthToken(),
        data: {
          uname: w.uname,
          bal: w.bal,
          exp: w.exp,
          bcode: w.bcode,
          isDemoUser: w.isDemoUser,
        },
      });
      raw = localStorage.getItem("persist:root");
    }
    if (raw) {
      try {
        var root = JSON.parse(raw);
        var user = JSON.parse(root.user || "{}");
        user.logedIn = true;
        if (w.token || getAuthToken()) user.token = w.token || getAuthToken();
        user.data = user.data || {};
        user.data.bal = w.bal;
        user.data.exp = w.exp;
        user.data.bcode = w.bcode;
        user.data.isDemoUser = w.isDemoUser;
        user.data.balanceData = user.data.balanceData || {};
        user.data.balanceData.bal = w.bal;
        user.data.balanceData.exp = w.exp;
        user.data.balanceData.bcode = w.bcode || user.data.balanceData.bcode || "INR";
        user.data.balanceData.isDemoUser = w.isDemoUser;
        if (w.uname) user.data.uname = w.uname;
        if (w.gameAccess) user.data.gameAccess = w.gameAccess;
        if (w.gameLocks) user.data.gameLocks = w.gameLocks;
        root.user = JSON.stringify(user);
        localStorage.setItem("persist:root", JSON.stringify(root));
      } catch (e) {}
    }
    if (w.gameAccess) {
      window.__STONEEXCH_GAME_ACCESS__ = w.gameAccess;
    }
    if (w.gameLocks) {
      window.__STONEEXCH_GAME_LOCKS__ = w.gameLocks;
    }
    if (w.token) {
      try {
        localStorage.setItem("token", w.token);
      } catch (e2) {}
    }
    dispatchWallet(w.bal, w.exp, w);
    paintHeaderWallet(w.bal, w.exp);
    paintHeaderDemoUname();
    if (window.__stoneexchDedupeHeader) window.__stoneexchDedupeHeader();
  }

  function isWalletApiPath(path) {
    path = String(path || "");
    if (path.indexOf("/api/front/userdata") !== -1) return true;
    if (path.indexOf("/api/front/placebet") !== -1) return true;
    if (path.indexOf("/api/front/repeatplacebet") !== -1) return true;
    if (path.indexOf("/api/front/deleteplacebet") !== -1) return true;
    if (path.indexOf("/api/front/currentbet") !== -1) return true;
    if (path.indexOf("/api/front/userbook") !== -1) return true;
    return false;
  }

  var KICK_FLAG = "stoneexch_kicked_another_device";

  function isAnotherDeviceKick(inner) {
    return !!(
      inner &&
      Number(inner.status) === 401 &&
      String(inner.reason || "").toLowerCase() === "another_device"
    );
  }

  function showAnotherDeviceNotice() {
    try {
      if (document.getElementById("stoneexch-kick-notice")) return;
      if (!document.body) return;
      var wrap = document.createElement("div");
      wrap.id = "stoneexch-kick-notice";
      wrap.setAttribute("role", "alert");
      wrap.style.cssText =
        "position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
        "background:#d32f2f;color:#fff;padding:14px 22px;border-radius:8px;font-size:14px;" +
        "font-family:Arial,Helvetica,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);" +
        "max-width:90%;text-align:center;line-height:1.4;";
      wrap.textContent = "You are logged in on another device.";
      document.body.appendChild(wrap);
      setTimeout(function () {
        try {
          if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        } catch (e) {}
      }, 8000);
    } catch (e) {}
  }

  function handleSessionKick(path, inner) {
    if (
      String(path || "").indexOf("/api/front/userdata") === -1 &&
      String(path || "").indexOf("/api/front/sessionping") === -1
    ) {
      return false;
    }
    if (!isAnotherDeviceKick(inner)) return false;
    if (window.__STONEEXCH_KICKED__) return true;
    window.__STONEEXCH_KICKED__ = true;
    try {
      sessionStorage.setItem(KICK_FLAG, "1");
    } catch (e) {}
    showAnotherDeviceNotice();
    hardKickToLogin();
    return true;
  }

  function applyWalletFromResponse(url, xhr) {
    var path = String(url || "");
    var isDemoLoginResponse =
      path.indexOf("/api/front/demo-login") !== -1 ||
      path.indexOf("/api/demo-login") !== -1;
    var isPasswordLoginResponse =
      (path.indexOf("/api/front/login") !== -1 || path.indexOf("/api/login") !== -1) &&
      path.indexOf("demo-login") === -1;
    var isLoginResponse = isDemoLoginResponse || isPasswordLoginResponse;
    if (isLoggedOut() && !isLoginResponse) return;
    if (isPasswordLoginResponse) clearLoggedOutFlag();
    if (isDemoLoginResponse) clearLoggedOutFlag();
    if (!isLoginResponse && !isWalletApiPath(path)) {
      return;
    }
    try {
      var body = xhr && xhr.responseText ? xhr.responseText : "";
      if (!body) return;
      var outer = JSON.parse(body);
      var inner = decryptPayload(outer);
      if (handleSessionKick(path, inner)) return;
      // Session expired / Please Login — silent client logout (never revoke a newer token).
      if (
        path.indexOf("/api/front/userdata") !== -1 &&
        inner &&
        inner.status != null &&
        Number(inner.status) === 401
      ) {
        if (!(hasPersistedSession() && getAuthToken())) {
          forceSessionLogout(xhr && xhr.__localAuthToken ? xhr.__localAuthToken : "");
        }
        return;
      }
      if (inner && inner.status != null && Number(inner.status) !== 200) return;
      if (payloadNeedsPasswordChange(inner)) {
        markFirstLoginPending();
        return;
      }
      var w = walletFromPayload(inner);
      if (w) {
        if (path.indexOf("/api/front/userdata") !== -1) {
          try {
            if (window.__STONEEXCH_SOFTAPI_GAME_OPEN__ && !isCasinoPath()) return;
          } catch (eSoftUd) {}
          w.fromUserdata = true;
        }
        if (
          Number(w.exp) < 0 &&
          (path.indexOf("/api/front/placebet") !== -1 ||
            path.indexOf("/api/front/repeatplacebet") !== -1)
        ) {
          notePlacebetOpenExp();
        }
        applyWallet(w);
      }
      if (path.indexOf("/api/front/userdata") !== -1) {
        window.__STONEEXCH_USERDATA_LAST__ = Date.now();
      }
    } catch (e) {}
  }

  function hydrateWalletFromPersist(force) {
    if (isLoggedOut()) return;
    if (!force && lastWallet.ts && Date.now() - lastWallet.ts < 60000) {
      return;
    }
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      if (!user.logedIn || !user.data) return;
      if (user.data.bal == null) return;
      var tok = getAuthToken();
      if (tok && user.token && user.token !== tok) return;
      if (force && lastWallet.ts && Date.now() - lastWallet.ts < 30000) return;
      if (
        lastWallet.ts &&
        lastWallet.bal != null &&
        (Number(user.data.bal) !== Number(lastWallet.bal) ||
          Number(user.data.exp || 0) !== Number(lastWallet.exp || 0))
      ) {
        pollUserdata();
        return;
      }
      var pin = readWalletPin();
      if (
        pin &&
        pin.uname &&
        String(pin.uname).toLowerCase() !== "demo" &&
        Number(pin.bal) !== DEMO_START_BAL
      ) {
        if (
          user.data.isDemoUser ||
          String(user.data.uname || "").toLowerCase() === "demo" ||
          Number(user.data.bal) === DEMO_START_BAL
        ) {
          var pinExpSafe =
            Number(pin.exp || 0) < 0 &&
            window.__STONEEXCH_LAST_SERVER_EXP__ != null &&
            Number(window.__STONEEXCH_LAST_SERVER_EXP__) >= 0
              ? 0
              : pin.exp != null
                ? pin.exp
                : 0;
          applyWallet({
            bal: pin.bal,
            exp: pinExpSafe,
            uname: pin.uname,
            bcode: user.data.bcode,
            isDemoUser: false,
          });
          return;
        }
      }
      if (
        pin &&
        !user.data.isDemoUser &&
        String(user.data.uname || "").toLowerCase() !== "demo" &&
        Number(user.data.bal) === DEMO_START_BAL &&
        Number(user.data.exp || 0) === 0 &&
        Number(pin.bal) !== DEMO_START_BAL
      ) {
        applyWallet({
          bal: pin.bal,
          exp: pin.exp != null ? pin.exp : 0,
          uname: pin.uname || user.data.uname,
          bcode: user.data.bcode,
          isDemoUser: false,
        });
        return;
      }
      if (
        !force &&
        lastWallet.ts &&
        user.data.bal === lastWallet.bal &&
        (user.data.exp || 0) === (lastWallet.exp || 0)
      ) {
        return;
      }
      applyWallet({
        bal: user.data.bal,
        exp: user.data.exp || 0,
        bcode: user.data.bcode,
        isDemoUser: user.data.isDemoUser,
        uname: user.data.uname,
      });
    } catch (e) {}
  }

  function buildUserdataBody(tok) {
    var inner = { token: tok };
    if (window.CryptoJS) {
      return JSON.stringify({
        data: CryptoJS.AES.encrypt(JSON.stringify(inner), API_KEY).toString(),
      });
    }
    return JSON.stringify(inner);
  }

  function canServeCachedUserdata() {
    try {
      // Own-casino tables: never replay cached Exp/Bal after round settle.
      if (isCasinoPath() || isAviatorListPath()) return false;
      if (window.__STONEEXCH_WALLET_DIRTY__) return false;
      if (isLoggedOut()) return false;
      var lastAt = window.__STONEEXCH_USERDATA_LAST__ || 0;
      var cached = window.__STONEEXCH_USERDATA_CACHE_TEXT__;
      // Coalesce duplicate POSTs only (~3s). 60s idle cache left header stale after autosettle.
      if (!(cached && lastAt && Date.now() - lastAt < 2800)) return false;
      // Never serve previous account's cached userdata after real→demo switch.
      var cacheTok = String(window.__STONEEXCH_USERDATA_CACHE_TOKEN__ || "");
      var curTok = String(getAuthToken() || "");
      if (!cacheTok || !curTok || cacheTok !== curTok) return false;
      return true;
    } catch (e) {
      return false;
    }
  }

  function deliverCachedUserdata(xhr) {
    var cached = window.__STONEEXCH_USERDATA_CACHE_TEXT__;
    Object.defineProperty(xhr, "status", { value: 200, configurable: true });
    Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
    Object.defineProperty(xhr, "responseText", { value: cached, configurable: true });
    Object.defineProperty(xhr, "response", { value: cached, configurable: true });
    setTimeout(function () {
      if (xhr.onreadystatechange) xhr.onreadystatechange();
      xhr.dispatchEvent(new Event("load"));
      xhr.dispatchEvent(new Event("loadend"));
    }, 0);
  }

  function seedUserdataCacheFromLogin(xhr) {
    try {
      if (!xhr || !xhr.responseText || !window.CryptoJS) return;
      var inner = decryptPayload(JSON.parse(xhr.responseText));
      if (!inner || Number(inner.status) !== 200 || !inner.data) return;
      var userdataInner = {
        status: 200,
        msg: "Success",
        data: inner.data,
      };
      window.__STONEEXCH_USERDATA_CACHE_TEXT__ = JSON.stringify({
        data: CryptoJS.AES.encrypt(JSON.stringify(userdataInner), API_KEY).toString(),
      });
      window.__STONEEXCH_USERDATA_CACHE_TOKEN__ = String(
        inner.data.token || getAuthToken() || ""
      );
      window.__STONEEXCH_USERDATA_LAST__ = Date.now();
      window.__STONEEXCH_WALLET_DIRTY__ = false;
    } catch (e) {}
  }

  function markWalletActivity(reason) {
    try {
      window.__STONEEXCH_WALLET_DIRTY__ = true;
      window.__STONEEXCH_WALLET_DIRTY_REASON__ = String(reason || "");
      window.__STONEEXCH_WALLET_DIRTY_AT__ = Date.now();
    } catch (eM) {}
  }
  window.__markWalletActivity = markWalletActivity;

  function isUserdataUrl(url) {
    return String(url || "").indexOf("/api/front/userdata") !== -1;
  }
  function methodIsPost(init) {
    var m = (init && init.method) || "GET";
    return String(m).toUpperCase() === "POST";
  }

  function pollUserdata(force) {
    if (isLoggedOut()) return;
    if (isLoggingOut()) return;
    // Match original SWR: no userdata refresh while tab is hidden,
    // so server idle timeout can expire the session.
    try {
      if (document.hidden) return;
    } catch (eH) {}
    try {
      if (window.__STONEEXCH_BET_IN_FLIGHT__) {
        if (window.__STONEEXCH_BET_SINCE__ && Date.now() - window.__STONEEXCH_BET_SINCE__ > 8000) {
          window.__STONEEXCH_BET_IN_FLIGHT__ = false;
        } else {
          return;
        }
      }
    } catch (e) {}
    try {
      // Slots/crash only — own /casino/{game} tables still need Exp/Bal after settle.
      if (window.__STONEEXCH_SOFTAPI_GAME_OPEN__ && !isCasinoPath()) return;
    } catch (eSoft) {}
    var now = Date.now();
    if (window.__STONEEXCH_USERDATA_IN_FLIGHT__) return;
    // SoftAPI crash/slots: allow forced refresh so win/loss hits header Bal/Exp.
    if (force) {
      window.__STONEEXCH_USERDATA_LAST__ = 0;
      lastWallet.ts = 0;
    }
    // Own casino: pull Exp/Bal right after round settle (not 3s + stale cache).
    var userdataGap = isCasinoPath() || isAviatorListPath() ? 800 : 2800;
    if (window.__STONEEXCH_USERDATA_LAST__ && now - window.__STONEEXCH_USERDATA_LAST__ < userdataGap) {
      return;
    }
    if (!isLoggedInPersist() && !getAuthToken()) return;
    var tok = getAuthToken();
    if (!tok) return;
    var origFetch = window.fetch;
    if (!origFetch) return;
    window.__STONEEXCH_USERDATA_IN_FLIGHT__ = true;
    window.__STONEEXCH_USERDATA_LAST__ = now;
    var requestToken = tok;
    origFetch("/api/front/userdata", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + tok,
      },
      body: buildUserdataBody(tok),
    })
      .then(function (res) {
        if (res && res.status === 401) {
          return res.text().then(function (text) {
            var inner = null;
            try {
              inner = decryptPayload(JSON.parse(text || "{}"));
            } catch (eK) {}
            if (handleSessionKick("/api/front/userdata", inner)) return null;
            forceSessionLogout(requestToken, true);
            return null;
          });
        }
        if (!res || !res.ok) return null;
        return res.text();
      })
      .then(function (text) {
        if (!text) return;
        try {
          window.__STONEEXCH_USERDATA_CACHE_TEXT__ = text;
          window.__STONEEXCH_USERDATA_CACHE_TOKEN__ = String(requestToken || "");
        } catch (eCache) {}
        applyWalletFromResponse("/api/front/userdata", { responseText: text });
        try { window.__STONEEXCH_WALLET_DIRTY__ = false; } catch (eC) {}
      })
      .catch(function () {})
      .finally(function () {
        window.__STONEEXCH_USERDATA_IN_FLIGHT__ = false;
      });
  }

  window.__LOCAL_AUTH_POLL__ = pollUserdata;
  window.__syncLoginToRedux = syncLoginToRedux;
  window.__stoneexchForceLogout = forceLogout;
  window.__ensureDemoFlagInRedux = ensureDemoFlagInRedux;
  /** SoftAPI notify → chrome Bal/Exp (rem+credit). Does not change sports Exp logic. */
  window.__stoneexchApplySoftapiWallet = function (bal, exp, meta) {
    meta = meta || {};
    if (bal == null || isNaN(Number(bal))) return false;
    try {
      lastWallet.ts = 0;
    } catch (e0) {}
    applyWallet({
      bal: Number(bal),
      exp: exp != null && !isNaN(Number(exp)) ? Number(exp) : 0,
      uname: meta.uname || "",
      id: Number(meta.id || meta.userId || meta.uid || 0) || 0,
      token: meta.token || getAuthToken(),
      bcode: meta.bcode || "INR",
      isDemoUser: false,
      fromServer: true,
      fromUserdata: true,
    });
    return true;
  };

  var walletPollStarted = false;
  var kickPollStarted = false;

  var kickPollInFlight = false;

  function pingSessionKick() {
    if (kickPollInFlight) return;
    try {
      if (isLoginRoute() && hasLoginForm()) return;
    } catch (eP) {}
    if (window.__STONEEXCH_KICKED__) return;
    var tok = getAuthToken();
    if (!tok) {
      try {
        tok = localStorage.getItem("token") || "";
      } catch (eT) {}
    }
    if (!tok || isDemoToken(tok)) return;
    kickPollInFlight = true;
    var xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/front/sessionping?t=" + Date.now(), true);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("Authorization", "Bearer " + tok);
    xhr.setRequestHeader("X-Stoneexch-Session-Ping", "1");
    xhr.withCredentials = true;
    xhr.onload = function () {
      kickPollInFlight = false;
      var inner = null;
      try {
        inner = decryptPayload(JSON.parse(xhr.responseText || "{}"));
      } catch (eD) {}
      var dead =
        xhr.status === 401 ||
        (inner && Number(inner.status) === 401);
      if (!dead) return;
      try {
        sessionStorage.setItem(KICK_FLAG, "1");
      } catch (eK) {}
      showAnotherDeviceNotice();
      hardKickToLogin();
    };
    xhr.onerror = function () {
      kickPollInFlight = false;
    };
    xhr.ontimeout = function () {
      kickPollInFlight = false;
    };
    xhr.timeout = 4000;
    try {
      xhr.send(JSON.stringify({ token: tok }));
    } catch (eS) {
      kickPollInFlight = false;
    }
  }

  function startSessionKickPoll() {
    if (kickPollStarted) return;
    kickPollStarted = true;
    pingSessionKick();
    setInterval(pingSessionKick, 2000);
  }

  function startWalletPoll() {
    if (walletPollStarted) return;
    walletPollStarted = true;
    pollUserdata();
    startSessionKickPoll();
    setInterval(function () {
      try {
        if (document.hidden) return;
      } catch (eH) {}
      pollUserdata();
    }, 3000);
    setInterval(function () {
      try {
        if (document.hidden) return;
        if (!isCasinoPath()) return;
      } catch (eC) {
        return;
      }
      pollUserdata();
    }, 1000);
  }

  function markInternalNav() {
    if (window.__stoneexchMarkInternalNav) {
      window.__stoneexchMarkInternalNav();
    }
  }

  function markLoggedIn() {
    clearLogoutIntent();
    clearLoggedOutFlag();
    try {
      window.__STONEEXCH_SESSION_EXPIRED__ = false;
      window.__STONEEXCH_TAB_HIDDEN_AT__ = 0;
    } catch (e0) {}
    startLoginGrace();
    if (window.__stoneexchMarkBrowserSession) {
      window.__stoneexchMarkBrowserSession();
    }
    document.cookie = "local_auth=1; path=/; SameSite=Lax; Max-Age=604800";
    // Prefer persist token — bare localStorage.token can be empty right after refresh.
    var tok = getAuthToken() || getStoredToken();
    if (tok) {
      try {
        if (!getStoredToken()) localStorage.setItem("token", tok);
      } catch (eTok) {}
    }
    if (tok && tok.indexOf("local-") !== 0) {
      document.cookie =
        "g_token=" +
        encodeURIComponent(tok) +
        "; path=/; SameSite=Lax; Max-Age=604800";
    }
  }

  function adoptLoginSession(inner) {
    var data = (inner && inner.data) || inner || {};
    var tok = data.token || "";
    var uname = String(data.uname || "").trim();
    if (!tok) return;
    try {
      // New login must beat the 5s logout-intent window (real→demo race).
      clearLogoutIntent();
      clearLoggedOutFlag();
      // Drop any previous user's pin/demo markers before adopting new login.
      resetWalletCaches();
      sessionStorage.removeItem("stoneexch_demo_session");
      localStorage.setItem("token", tok);
      setActiveWalletSession(tok, uname);
      document.cookie =
        "g_token=" +
        encodeURIComponent(tok) +
        "; path=/; SameSite=Lax; Max-Age=604800";
      document.cookie = "local_auth=1; path=/; SameSite=Lax; Max-Age=604800";
      if (uname && uname.toLowerCase() !== "demo" && !/^demo_/i.test(uname)) {
        if (window.__stoneexchClearDemoSession) window.__stoneexchClearDemoSession();
      }
    } catch (e) {}
  }

  function syncAuthCookiesFromStorage() {
    if (isLoggedOut()) return;
    if (!isLoggedInPersist() && !getStoredToken()) return;
    markLoggedIn();
  }

  function restoreAfterLogin() {
    try {
      var base = (location.pathname || "/").replace(/\/+$/, "") || "/";
      if (base === "/login" || base === "/") {
        if (window.__stoneexchGoHome) {
          window.__stoneexchGoHome(true);
        } else if (
          window.__stoneexchSpaNavigate &&
          window.__stoneexchSpaNavigate("/home")
        ) {
          return;
        } else {
          markInternalNav();
          try {
            window.history.pushState({ stoneexchSpaNav: 1 }, "", "/home");
            window.dispatchEvent(
              new PopStateEvent("popstate", { state: { stoneexchSpaNav: 1 } })
            );
          } catch (e2) {
            location.replace("/home");
          }
        }
        return;
      }
      var dest = sessionStorage.getItem(RETURN_KEY);
      if (!dest || dest === "/login" || dest === "/") return;
      sessionStorage.removeItem(RETURN_KEY);
      var here = location.pathname + location.search;
      if (here !== dest) {
        if (window.__stoneexchSpaNavigate && window.__stoneexchSpaNavigate(dest)) {
          return;
        }
        markInternalNav();
        try {
          window.history.pushState({ stoneexchSpaNav: 1 }, "", dest);
          window.dispatchEvent(
            new PopStateEvent("popstate", { state: { stoneexchSpaNav: 1 } })
          );
        } catch (e3) {
          location.replace(dest);
        }
      }
    } catch (e) {}
  }

  function isLoginRoute() {
    return (location.pathname || "/").replace(/\/+$/, "") === "/login";
  }

  function hasLoginForm() {
    try {
      return !!(
        document.querySelector(".login-form") ||
        document.querySelector('[name="username"]') ||
        document.querySelector(".login-page .login-box")
      );
    } catch (e) {
      return false;
    }
  }

  /** Soft SPA route change (original site) — no full document reload. */
  function spaNavigate(path) {
    path = path || "/login";
    var here = (location.pathname || "/").replace(/\/+$/, "") || "/";
    var dest = String(path).replace(/\/+$/, "") || "/";
    if (here === dest) return true;
    try {
      if (window.__stoneexchSpaNavigate && window.__stoneexchSpaNavigate(path)) {
        return true;
      }
    } catch (e0) {}
    try {
      if (window.__stoneexchMarkInternalNav) window.__stoneexchMarkInternalNav();
    } catch (e) {}
    try {
      window.history.pushState({ stoneexchSpaNav: 1, path: path }, "", path);
      window.dispatchEvent(
        new PopStateEvent("popstate", { state: { stoneexchSpaNav: 1, path: path } })
      );
      return true;
    } catch (e2) {
      return false;
    }
  }

  function markLoginHomeBounce() {
    try {
      sessionStorage.setItem("stoneexch_login_bounce", String(Date.now()));
      var raw = sessionStorage.getItem("stoneexch_auth_loop_count") || "";
      var parts = raw.split(":");
      var count = parseInt(parts[0] || "0", 10) || 0;
      var ts = parseInt(parts[1] || "0", 10) || 0;
      if (!ts || Date.now() - ts > 20000) {
        count = 0;
        ts = Date.now();
      }
      count += 1;
      sessionStorage.setItem("stoneexch_auth_loop_count", count + ":" + ts);
      if (count >= 2) {
        sessionStorage.setItem(
          "stoneexch_auth_loop_lock",
          String(Date.now() + 45000)
        );
        return true;
      }
    } catch (e) {}
    return false;
  }

  function clearStaleAuthAfterBounce() {
    try {
      sessionStorage.setItem(LOGOUT_FLAG, "1");
      sessionStorage.setItem(LOGOUT_EPOCH_KEY, String(Date.now()));
      sessionStorage.removeItem(RETURN_KEY);
      sessionStorage.removeItem("stoneexch_go_home");
      sessionStorage.removeItem("stoneexch_after_login");
      localStorage.removeItem("token");
      localStorage.removeItem("persist:root");
      document.cookie = "g_token=; path=/; Max-Age=0; SameSite=Lax";
      document.cookie = "local_auth=0; path=/; Max-Age=0; SameSite=Lax";
    } catch (e) {}
  }

  function isAuthLoopLocked() {
    try {
      var until = parseInt(sessionStorage.getItem("stoneexch_auth_loop_lock") || "0", 10);
      return !!(until && Date.now() < until);
    } catch (e) {
      return false;
    }
  }

  function goLoginSoft() {
    if (isLoginRoute() && hasLoginForm()) return;
    if (isLoginRoute()) return;
    var locked = markLoginHomeBounce();
    if (locked) {
      clearStaleAuthAfterBounce();
    }
    if (spaNavigate("/login")) {
      setTimeout(function () {
        if (!isLoginRoute() || !hasLoginForm()) {
          // Already looping — never hard-reload login↔home again.
          if (isAuthLoopLocked() || isLoginRoute()) return;
          try {
            location.replace("/login");
          } catch (e) {}
        }
      }, 900);
      return;
    }
    if (isAuthLoopLocked() || isLoginRoute()) return;
    try {
      location.replace("/login");
    } catch (e2) {}
  }

  function goLogin() {
    if (
      window.__stoneexchInLoginGrace &&
      window.__stoneexchInLoginGrace() &&
      (isLoggedInPersist() || getAuthToken())
    ) {
      return;
    }
    if (isAuthLoopLocked()) {
      clearStaleAuthAfterBounce();
      if (isLoginRoute()) return;
    }
    var path = location.pathname + location.search;
    var base = (location.pathname || "/").replace(/\/+$/, "") || "/";
    if (base !== "/login") {
      try {
        sessionStorage.setItem(RETURN_KEY, path);
      } catch (e) {}
      clearAuth();
      goLoginSoft();
      return;
    }
    clearAuth();
  }

  function isLogoutUrl(url) {
    var path = String(url || "");
    return (
      path.indexOf("/api/front/logout") !== -1 ||
      path.indexOf("/api/front/signout") !== -1
    );
  }

  function needsAuthHeader(url) {
    var path = String(url || "");
    return (
      path.indexOf("/api/front/userdata") !== -1 ||
      path.indexOf("/api/front/passwordupdate") !== -1 ||
      path.indexOf("/api/front/activity") !== -1 ||
      path.indexOf("/api/front/buttonlist") !== -1 ||
      path.indexOf("/api/front/buttonlistcs") !== -1 ||
      path.indexOf("/api/front/buttonupdate") !== -1 ||
      path.indexOf("/api/front/buttonupdatecs") !== -1 ||
      path.indexOf("/api/front/accountstatement") !== -1 ||
      path.indexOf("/api/front/deposit-statement") !== -1 ||
      path.indexOf("/api/front/withdraw-statement") !== -1 ||
      path.indexOf("/api/front/userbook") !== -1 ||
      path.indexOf("/api/front/placebet") !== -1 ||
      path.indexOf("/api/front/repeatplacebet") !== -1 ||
      path.indexOf("/api/front/deleteplacebet") !== -1
    );
  }

  function shouldForceLogoutOn401(url) {
    return String(url || "").indexOf("/api/front/userdata") !== -1;
  }

  function watch401(url, status, requestToken, responseText) {
    if (isLoggedOut()) return;
    if (isLoggingOut()) return;
    // First-login Change Password: token exists but SPA may probe userdata early.
    if (isFirstLoginPending()) return;
    if (status !== 401 || !shouldForceLogoutOn401(url)) {
      return;
    }
    try {
      var innerKick = decryptPayload(JSON.parse(responseText || "{}"));
      if (handleSessionKick(url, innerKick)) return;
    } catch (eKick) {}
    try {
      if (sessionStorage.getItem("stoneexch_refresh_sports") === "1") return;
      if (window.__STONEEXCH_BET_IN_FLIGHT__) {
        if (!window.__STONEEXCH_BET_SINCE__ || Date.now() - window.__STONEEXCH_BET_SINCE__ > 8000) {
          window.__STONEEXCH_BET_IN_FLIGHT__ = false;
        } else {
          return;
        }
      }
    } catch (e) {}
    forceSessionLogout(requestToken || "");
  }

  function watchLogin(url, status, xhr) {
    if (isFirstLoginPending()) return;
    var path = String(url || "");
    if (status < 200 || status >= 300) return;
    var isDemoLoginResponse =
      path.indexOf("/api/front/demo-login") !== -1 ||
      path.indexOf("/api/demo-login") !== -1;
    var isPasswordLoginResponse =
      (path.indexOf("/api/front/login") !== -1 || path.indexOf("/api/login") !== -1) &&
      path.indexOf("demo-login") === -1;
    if (isDemoLoginResponse) {
      clearLoggedOutFlag();
    } else if (isPasswordLoginResponse) {
      clearLoggedOutFlag();
    } else if (isLoggedOut()) {
      return;
    }
    if (path.indexOf("/api/front/userdata") !== -1) {
      markLoggedIn();
      if (xhr) applyWalletFromResponse(path, xhr);
      return;
    }
    if (
      path.indexOf("/api/front/login") !== -1 ||
      path.indexOf("/api/front/demo-login") !== -1 ||
      path.indexOf("/api/login") !== -1 ||
      path.indexOf("/api/demo-login") !== -1
    ) {
      if (xhr && xhr.responseText) {
        try {
          var inner = decryptPayload(JSON.parse(xhr.responseText));
          if (payloadNeedsPasswordChange(inner)) {
            markFirstLoginPending();
            return;
          }
          if (inner && Number(inner.status) === 200 && inner.data && inner.data.token) {
            // Hard-adopt so previous account balance/exp cannot stick on header.
            forceAdoptAuthSession({
              token: inner.data.token,
              data: inner.data,
              popUpLogin: !!inner.data.popUpLogin,
            });
          } else {
            adoptLoginSession(inner);
            if (xhr) applyWalletFromResponse(path, xhr);
          }
        } catch (eLogin) {
          try {
            adoptLoginSession(decryptPayload(JSON.parse(xhr.responseText)));
          } catch (e2) {}
          if (xhr) applyWalletFromResponse(path, xhr);
        }
      }
      markLoggedIn();
      seedUserdataCacheFromLogin(xhr);
      if (window.__syncLoginToRedux) {
        window.__syncLoginToRedux();
        paintHeaderDemoUname();
      }
      if (typeof window.__STONEEXCH_REFRESH_STAKE_BUTTONS__ === "function") {
        setTimeout(window.__STONEEXCH_REFRESH_STAKE_BUTTONS__, 300);
      }
      // Pull this account's live wallet immediately (ignore prior 20s skip).
      try {
        forcePollUserdata();
      } catch (ePoll) {}
    }
  }

  function hookProfileSignOut() {
    var nodes = document.querySelectorAll(
      ".dropdown-menu .dropdown-item, .dropdown-menu li, .dropdown-menu a, [data-stoneexch-profile-menu] .dropdown-item"
    );
    nodes.forEach(function (el) {
      if (el.__stoneexchSignOutHooked) return;
      var text = String(el.textContent || "").replace(/\s+/g, " ").trim();
      if (!isLogoutLabel(text)) return;
      el.__stoneexchSignOutHooked = true;
      el.setAttribute("data-stoneexch-signout", "1");
      el.addEventListener(
        "click",
        function (ev) {
          markLogoutIntent();
          try {
            ev.preventDefault();
            ev.stopImmediatePropagation();
          } catch (e) {}
          forceLogout();
        },
        true
      );
    });
  }

  function afterLogoutResponse() {
    markLogoutIntent();
    redirectToLogin();
  }

  function postLogoutApi() {
    var tok = getAuthToken();
    var body = buildUserdataBody(tok || "");
    try {
      fetch("/api/front/logout", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: body,
        keepalive: true,
      }).catch(function () {});
    } catch (e) {}
  }

  function markLogoutIntent() {
    // Long enough for real→demo switch on login page (was 5s — too short).
    logoutIntentUntil = Date.now() + 60000;
    try {
      window.__STONEEXCH_LOGOUT_INTENT__ = logoutIntentUntil;
    } catch (e) {}
  }

  function clearLogoutIntent() {
    logoutIntentUntil = 0;
    try {
      window.__STONEEXCH_LOGOUT_INTENT__ = 0;
      window.__STONEEXCH_LOGGING_OUT__ = false;
    } catch (e) {}
  }

  window.__stoneexchClearLogoutIntent = clearLogoutIntent;

  function hasRecentLogoutIntent() {
    try {
      return Date.now() < Math.max(logoutIntentUntil || 0, window.__STONEEXCH_LOGOUT_INTENT__ || 0);
    } catch (e) {
      return Date.now() < logoutIntentUntil;
    }
  }

  function redirectToLogin() {
    try {
      window.__STONEEXCH_LOGGING_OUT__ = true;
      sessionStorage.setItem(LOGOUT_FLAG, "1");
      sessionStorage.setItem(LOGOUT_EPOCH_KEY, String(Date.now()));
      if (window.__stoneexchClearDemoSession) window.__stoneexchClearDemoSession();
      sessionStorage.removeItem(RETURN_KEY);
      sessionStorage.removeItem("stoneexch_refresh_sports");
      sessionStorage.removeItem("stoneexch_go_home");
      sessionStorage.removeItem("stoneexch_after_login");
    } catch (e) {}
    clearAuth();
    dispatchLogout();
    // Original site: SPA client route to /login — no full page reload.
    if (isLoginRoute()) return;
    goLoginSoft();
    setTimeout(function () {
      try {
        window.__STONEEXCH_LOGGING_OUT__ = false;
      } catch (e2) {}
    }, 1500);
  }

  function hardKickToLogin() {
    if (window.__STONEEXCH_KICK_REDIRECT__) return;
    window.__STONEEXCH_KICK_REDIRECT__ = true;
    window.__STONEEXCH_KICKED__ = true;
    try {
      window.__STONEEXCH_LOGGING_OUT__ = true;
      sessionStorage.setItem(LOGOUT_FLAG, "1");
      sessionStorage.setItem(LOGOUT_EPOCH_KEY, String(Date.now()));
      sessionStorage.setItem(KICK_FLAG, "1");
      if (window.__stoneexchClearDemoSession) window.__stoneexchClearDemoSession();
    } catch (e) {}
    try {
      clearAuth();
    } catch (e2) {}
    try {
      dispatchLogout();
    } catch (e3) {}
    try {
      window.location.replace("/login");
    } catch (e4) {
      window.location.href = "/login";
    }
  }

  function forceLogout() {
    markLogoutIntent();
    postLogoutApi();
    redirectToLogin();
  }

  /**
   * userdata/session 401 — original SPA only clears client auth (no /logout).
   * Never call /logout with the *current* token here: a stale 401 can arrive
   * after a newer login and would revoke the new device's session.
   */
  function forceSessionLogout(requestToken, forceKick) {
    if (forceKick) {
      hardKickToLogin();
      return;
    }
    if (isLoggedOut()) return;
    if (isLoggingOut()) return;
    if (!forceKick) {
      try {
        if (window.__stoneexchInLoginGrace && window.__stoneexchInLoginGrace()) return;
      } catch (e0) {}
      // Refresh race: userdata 401 before cookies/token settle — retry, do not logout.
      if ((isLoginGraceBoot() || inLoginGrace()) && hasPersistedSession()) {
        try {
          window.__STONEEXCH_USERDATA_LAST__ = 0;
          setTimeout(function () {
            try {
              if (!isLoggedOut()) pollUserdata();
            } catch (eR) {}
          }, 800);
        } catch (e1) {}
        return;
      }
    }
    var currentToken = getAuthToken();
    if (!forceKick && requestToken && currentToken && requestToken !== currentToken) {
      return;
    }
    if (!currentToken && !isLoggedInPersist()) return;
    try {
      window.__STONEEXCH_SESSION_EXPIRED__ = true;
    } catch (e2) {}
    markLogoutIntent();
    redirectToLogin();
  }

  function isLoggingOut() {
    if (hasRecentLogoutIntent()) return true;
    if (isLoggedOut()) return true;
    try {
      return !!window.__STONEEXCH_LOGGING_OUT__;
    } catch (e) {
      return false;
    }
  }

  window.__stoneexchIsLoggingOut = isLoggingOut;

  function looksLikeLogoutClick(node) {
    for (var el = node; el && el !== document; el = el.parentNode) {
      if (el.nodeType !== 1) continue;
      var tag = String(el.tagName || "").toLowerCase();
      if (tag === "body" || tag === "html" || el.id === "root") break;
      var href = el.getAttribute("href") || "";
      var cls = el.getAttribute("class") || "";
      var title = el.getAttribute("title") || "";
      var aria = el.getAttribute("aria-label") || "";
      var role = el.getAttribute("role") || "";
      var onclick = el.getAttribute("onclick") || "";
      var inMenu = isProfileMenuRow(el);
      var isAction =
        tag === "a" ||
        tag === "button" ||
        tag === "li" ||
        /\bdropdown-item\b/.test(cls) ||
        /\blist-group-item\b/.test(cls) ||
        inMenu ||
        String(role).toLowerCase() === "button" ||
        String(role).toLowerCase() === "menuitem" ||
        !!href ||
        !!onclick;
      if (!isAction) continue;
      var text = el.textContent || "";
      if (text.length > 80) text = "";
      if (isLogoutLabel(text)) return true;
      var label = text + " " + title + " " + aria + " " + cls + " " + href + " " + onclick;
      if (isLogoutLabel(label)) return true;
    }
    return false;
  }

  function isLoginPath() {
    if (isLoginRoute() && (hasLoginForm() || document.readyState === "loading")) {
      return true;
    }
    return false;
  }

  function needsAuthPage() {
    return !isLoginPath();
  }

  function guardProtectedRoute() {
    if (isAuthLoopLocked()) {
      // Do not wipe a still-valid persist during refresh bounce.
      if (!hasPersistedSession()) {
        clearStaleAuthAfterBounce();
      }
      if (!isLoginRoute() && !hasPersistedSession()) goLoginSoft();
      return;
    }
    if (isLoggingOut()) {
      if (!isLoginRoute()) goLoginSoft();
      return;
    }
    if (!needsAuthPage()) return;
    // Refresh race: Redux/token not ready yet — never stamp logout flag.
    if (isLoginGraceBoot() || inLoginGrace() || isHardReloadNavigation()) {
      if (hasPersistedSession()) {
        try {
          clearLoggedOutFlag();
          markLoggedIn();
          syncLoginToRedux();
        } catch (eG) {}
      }
      return;
    }
    if (!getStoredToken() && !isLoggedInPersist() && !getAuthToken()) {
      try {
        sessionStorage.setItem(LOGOUT_FLAG, "1");
      } catch (e) {}
      goLoginSoft();
    }
  }

  function isCasinoGamePath() {
    var base = (location.pathname || "/").replace(/\/+$/, "") || "/";
    if (base === "/casino" || base.indexOf("/casino-list") === 0) return false;
    return (
      /^\/casino\/[^/]+/i.test(base) ||
      /^\/vcasino\/[^/]+/i.test(base) ||
      /^\/live-casino\/[^/]+/i.test(base)
    );
  }

  function subscribeReduxLogout() {
    if (/\/login\/?$/i.test(String(location.pathname || ""))) {
      // Login page: skip fiber-tree store hunt (main-thread freeze).
      return;
    }
    var wasLoggedIn = hasPersistedSession();
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      var store = window.__STONEEXCH_STORE__ || findReduxStore();
      if (!store || !store.subscribe) {
        // Was 25ms × 400 fiber walks — froze the tab. Slow scan.
        if (tries > 40) clearInterval(timer);
        return;
      }
      window.__STONEEXCH_STORE__ = store;
      hookStoreDispatch(store);
      if (store.__stoneexchLogoutHooked) {
        clearInterval(timer);
        return;
      }
      store.__stoneexchLogoutHooked = true;
      store.subscribe(function () {
        try {
          if (isLoggingOut() || isLoggedOut()) return;
          var sessionExpired = false;
          try {
            sessionExpired = !!window.__STONEEXCH_SESSION_EXPIRED__;
          } catch (e0) {}
          var user = ((store.getState() || {}).user) || {};
          if (user.logedIn) {
            wasLoggedIn = true;
            if (!sessionExpired && (inLoginGrace() || isLoginGraceBoot()) && hasPersistedSession()) {
              syncLoginToRedux();
            }
            return;
          }
          if (wasLoggedIn && !isLoginRoute()) {
            // Page refresh: Redux starts logged-out until rehydrate — do NOT logout.
            if (isLoginGraceBoot() || inLoginGrace() || !isPersistRehydrated()) {
              if (hasPersistedSession()) {
                syncLoginToRedux();
                return;
              }
            }
            // Idle/session timeout — never rehydrate from persist:root after logout.
            if (sessionExpired || isLoggedOut() || hasRecentLogoutIntent()) {
              // Only honor session-expired if persist token is also gone / userdata said 401.
              if (sessionExpired && hasPersistedSession() && !isLoggedOut()) {
                syncLoginToRedux();
                return;
              }
              wasLoggedIn = false;
              markLogoutIntent();
              redirectToLogin();
              return;
            }
            if (hasPersistedSession()) {
              if (syncLoginToRedux()) {
                wasLoggedIn = true;
                return;
              }
              // Persist still says logged in — wait; do not bounce to login on refresh.
              return;
            }
            wasLoggedIn = false;
            markLogoutIntent();
            redirectToLogin();
          }
        } catch (e) {}
      });
      clearInterval(timer);
    }, 200);
  }

  syncAuthCookiesFromStorage();
  // After Sign Out: keep logout flag. Never revive session on /login refresh.
  try {
    if (isLoggedOut()) {
      clearAuth();
      try {
        window.__STONEEXCH_SESSION_EXPIRED__ = false;
      } catch (eS) {}
    } else if (hasPersistedSession()) {
      clearLoggedOutFlag();
      clearLogoutIntent();
      try {
        window.__STONEEXCH_SESSION_EXPIRED__ = false;
      } catch (eBoot) {}
    }
  } catch (eBoot2) {}
  // Bare / has no React route — soft-nav to /home if inline ROOT_ROUTE_BOOT missed.
  try {
    var bootBase = (location.pathname || "/").replace(/\/+$/, "") || "/";
    if (
      bootBase === "/" &&
      hasPersistedSession() &&
      !isLoggedOut() &&
      !hasRecentLogoutIntent()
    ) {
      restoreAfterLogin();
    }
  } catch (eRoot) {}
  purgeUnwantedDemoSession();
  stripDemoPersistIfLoggedOut();
  if (
    hasPersistedSession() &&
    !isLoggedOut() &&
    (!isLoginPath() || isHardReloadNavigation())
  ) {
    // Never start grace on /login right after sign-out.
    if (!(isLoginPath() && hasRecentLogoutIntent())) {
      startLoginGrace();
    }
  }
  if (isCasinoGamePath() && hasPersistedSession() && !isLoggedOut()) {
    startLoginGrace();
  }
  subscribeReduxLogout();
  ensureReduxAuthLoop();

  if (isLoggedOut()) {
    if (!isLoginRoute()) goLoginSoft();
  } else if (!hasPersistedSession() && !isLoginRoute()) {
    goLoginSoft();
  }
  guardProtectedRoute();

  document.addEventListener(
    "click",
    function (ev) {
      if (!looksLikeLogoutClick(ev.target)) return;
      markLogoutIntent();
      try {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      } catch (e) {}
      forceLogout();
    },
    true
  );

  hookProfileSignOut();
  // Re-hook sign-out rarely — full-tree observer on every React paint is a major lag source.
  if (document.body && window.MutationObserver) {
    var signOutTimer = null;
    var signOutObs = new MutationObserver(function () {
      if (signOutTimer) return;
      signOutTimer = setTimeout(function () {
        signOutTimer = null;
        hookProfileSignOut();
      }, 1200);
    });
    signOutObs.observe(document.body, { childList: true, subtree: false });
  }

  window.addEventListener("pageshow", function (ev) {
    hookProfileSignOut();
    guardProtectedRoute();
    try {
      if (document.hidden || isLoggedOut()) return;
      if (ev && ev.persisted && lastWallet.ts && Date.now() - lastWallet.ts < 20000) {
        return;
      }
      if (window.__stoneexchPageShowUserTimer) {
        clearTimeout(window.__stoneexchPageShowUserTimer);
      }
      window.__stoneexchPageShowUserTimer = setTimeout(function () {
        window.__stoneexchPageShowUserTimer = null;
        if (lastWallet.ts && Date.now() - lastWallet.ts < 15000) return;
        pollUserdata();
      }, 600);
    } catch (e0) {}
  });

  // When tab is minimized a long time, stop touching the session; on return, poll → 401 logout.
  try {
    document.addEventListener("visibilitychange", function () {
      try {
        if (document.hidden) {
          window.__STONEEXCH_TAB_HIDDEN_AT__ = Date.now();
          return;
        }
        var hiddenAt = window.__STONEEXCH_TAB_HIDDEN_AT__ || 0;
        window.__STONEEXCH_TAB_HIDDEN_AT__ = 0;
        if (isLoggedOut() || isLoggingOut()) return;
        if (!getAuthToken() && !isLoggedInPersist()) return;
        // Force a userdata check after any meaningful hide (server idle = 15 min default).
        if (hiddenAt && Date.now() - hiddenAt >= 5000) {
          markWalletActivity("visible");
          window.__STONEEXCH_USERDATA_LAST__ = 0;
        }
        pollUserdata();
      } catch (e1) {}
    });
  } catch (eVis) {}

  window.addEventListener(
    "unhandledrejection",
    function (ev) {
      var reason = ev && ev.reason;
      var msg = String((reason && (reason.message || reason.stack)) || reason || "");
      if (hasRecentLogoutIntent() && /err is not defined|ReferenceError/i.test(msg)) {
        try {
          ev.preventDefault();
        } catch (e) {}
        if (!isLoginRoute()) redirectToLogin();
      }
    },
    true
  );

  window.addEventListener(
    "error",
    function (ev) {
      var msg = String((ev && (ev.message || (ev.error && ev.error.message))) || "");
      if (hasRecentLogoutIntent() && /err is not defined|ReferenceError/i.test(msg)) {
        try {
          ev.preventDefault();
        } catch (e) {}
        if (!isLoginRoute()) redirectToLogin();
      }
    },
    true
  );

  function silentUnauthUserdataBody() {
    return JSON.stringify({ status: 300, msg: "", data: null });
  }

  function shouldSilentUserdataPoll() {
    if (isFirstLoginPending()) return true;
    if (!isLoginRoute()) return false;
    try {
      if (document.querySelector("[data-first-login-submit]")) return true;
    } catch (e) {}
    return false;
  }

  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      if (isUserdataUrl(url) && methodIsPost(init) && shouldSilentUserdataPoll()) {
        return Promise.resolve(
          new Response(silentUnauthUserdataBody(), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      if (isUserdataUrl(url) && methodIsPost(init) && !getAuthToken() && !isLoggedInPersist()) {
        return Promise.resolve(
          new Response(
            isLoginRoute()
              ? silentUnauthUserdataBody()
              : JSON.stringify({ status: 300, msg: "Please Login", data: null }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }
      // Activity-only throttle: drop idle SPA userdata polls (keep last wallet).
      if (isUserdataUrl(url) && methodIsPost(init)) {
        try {
          if (canServeCachedUserdata()) {
            var cachedOk = window.__STONEEXCH_USERDATA_CACHE_TEXT__;
            return Promise.resolve(
              new Response(cachedOk, {
                status: 200,
                headers: { "Content-Type": "application/json" },
              })
            );
          }
        } catch (eTh) {}
      }
      if (blockDemoLoginTransport(url)) {
        return Promise.resolve(
          new Response(demoBlockedResponseText(), {
            status: 403,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      var requestToken = "";
      if (needsAuthHeader(url)) {
        var tok = getAuthToken();
        if (tok) {
          requestToken = tok;
          init = init ? Object.assign({}, init) : {};
          var headers = new Headers(init.headers || (input && input.headers) || {});
          // Always prefer storage token after account switch (stale SPA Bearer).
          headers.set("Authorization", "Bearer " + tok);
          init.headers = headers;
        }
      }
      return origFetch.call(this, input, init).then(function (res) {
        if (isLogoutUrl(url) && res.ok) {
          afterLogoutResponse();
        }
        if (res.status === 401 && shouldForceLogoutOn401(url)) {
          return res
            .clone()
            .text()
            .then(function (text) {
              var inner = null;
              try {
                inner = decryptPayload(JSON.parse(text || "{}"));
              } catch (eP) {}
              if (handleSessionKick(url, inner)) return res;
              watch401(url, res.status, requestToken, text);
              var soft401 =
                hasPersistedSession() &&
                !hasRecentLogoutIntent() &&
                (isLoginGraceBoot() || inLoginGrace() || isHardReloadNavigation());
              if (soft401) {
                try {
                  return new Response(
                    JSON.stringify({ status: 200, msg: "session-pending", data: {} }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                  );
                } catch (eSoft) {}
              }
              return res;
            });
        } else {
          watch401(url, res.status, requestToken, "");
        }
        if (res.ok) {
          var loginUrl =
            url.indexOf("/api/front/login") !== -1 ||
            url.indexOf("/api/front/demo-login") !== -1;
          res
            .clone()
            .text()
            .then(function (text) {
              if (loginUrl) {
                try {
                  var inner = decryptPayload(JSON.parse(text));
                  if (payloadNeedsPasswordChange(inner)) {
                    markFirstLoginPending();
                    return;
                  }
                } catch (e) {}
              }
              applyWalletFromResponse(url, { responseText: text });
              if (loginUrl) {
                watchLogin(url, res.status, { responseText: text });
              }
            })
            .catch(function () {});
        } else {
          watchLogin(url, res.status, null);
        }
        return res;
      });
    };
  }

  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__localAuthUrl = String(url || "");
    this.__localAuthMethod = String(method || "GET").toUpperCase();
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    var url = xhr.__localAuthUrl || "";
    if (blockDemoLoginTransport(url)) {
      Object.defineProperty(xhr, "status", { value: 403, configurable: true });
      Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
      Object.defineProperty(xhr, "responseText", {
        value: demoBlockedResponseText(),
        configurable: true,
      });
      setTimeout(function () {
        if (xhr.onreadystatechange) xhr.onreadystatechange();
        xhr.dispatchEvent(new Event("load"));
      }, 0);
      return;
    }
    if (needsAuthHeader(url)) {
      try {
        var tok = getAuthToken();
        if (tok) {
          xhr.__localAuthToken = tok;
          // Prefer a single Authorization value. If another script already set
          // Bearer, a second setRequestHeader merges → "Bearer a, Bearer b" → 401.
          if (!xhr.__stoneexchBearerSet) {
            xhr.setRequestHeader("Authorization", "Bearer " + tok);
            xhr.__stoneexchBearerSet = true;
          }
        }
      } catch (e) {}
    }
    if (
      isUserdataUrl(url) &&
      xhr.__localAuthMethod === "POST" &&
      shouldSilentUserdataPoll()
    ) {
      Object.defineProperty(xhr, "status", { value: 200, configurable: true });
      Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
      Object.defineProperty(xhr, "responseText", {
        value: silentUnauthUserdataBody(),
        configurable: true,
      });
      setTimeout(function () {
        if (xhr.onreadystatechange) xhr.onreadystatechange();
        xhr.dispatchEvent(new Event("load"));
      }, 0);
      return;
    }
    if (
      isUserdataUrl(url) &&
      xhr.__localAuthMethod === "POST" &&
      !getAuthToken() &&
      !isLoggedInPersist()
    ) {
      Object.defineProperty(xhr, "status", { value: 200, configurable: true });
      Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
      Object.defineProperty(xhr, "responseText", {
        value: isLoginRoute()
          ? silentUnauthUserdataBody()
          : JSON.stringify({ status: 300, msg: "Please Login", data: null }),
        configurable: true,
      });
      setTimeout(function () {
        if (xhr.onreadystatechange) xhr.onreadystatechange();
        xhr.dispatchEvent(new Event("load"));
      }, 0);
      return;
    }
    if (
      isUserdataUrl(url) &&
      xhr.__localAuthMethod === "POST" &&
      canServeCachedUserdata()
    ) {
      deliverCachedUserdata(xhr);
      return;
    }
    xhr.addEventListener("load", function () {
      if (isLogoutUrl(url) && xhr.status >= 200 && xhr.status < 300) {
        afterLogoutResponse();
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        applyWalletFromResponse(url, xhr);
      } else if (xhr.status === 401 && shouldForceLogoutOn401(url)) {
        applyWalletFromResponse(url, xhr);
      }
      watch401(url, xhr.status, xhr.__localAuthToken || "", xhr.responseText || "");
      watchLogin(url, xhr.status, xhr);
    });
    return origSend.apply(this, arguments);
  };

  function isHomePath(path) {
    path = String(path || location.pathname || "")
      .split("?")[0]
      .split("#")[0]
      .replace(/\/+$/, "") || "/";
    return path === "/home" || path === "/home-page.html";
  }

  function isCasinoPath(path) {
    path = String(path || location.pathname || "")
      .split("?")[0]
      .split("#")[0]
      .replace(/\/+$/, "") || "/";
    if (/^\/vcasino\/[^/]+/i.test(path) && !/^\/vcasino\/(?:list|all)\/?$/i.test(path)) {
      return true;
    }
    return /^\/casino\/[^/]+/i.test(path) && !/^\/casino\/(?:list|all)\/?$/i.test(path);
  }

  function isAviatorListPath(path) {
    path = String(path || location.pathname || "")
      .split("?")[0]
      .split("#")[0]
      .replace(/\/+$/, "") || "/";
    return path === "/aviator-list" || path.indexOf("/aviator-list/") === 0;
  }

  function isWalletRefreshPath(path) {
    return isHomePath(path) || isCasinoPath(path) || isAviatorListPath(path);
  }

  function forcePollUserdata() {
    window.__STONEEXCH_USERDATA_LAST__ = 0;
    lastWallet.ts = 0;
    pollUserdata();
  }

  window.__forcePollUserdata = forcePollUserdata;

  var casinoWalletPollTimer = null;
  function scheduleCasinoWalletRefresh() {
    if (!isCasinoPath()) return;
    if (casinoWalletPollTimer) return;
    casinoWalletPollTimer = setTimeout(function () {
      casinoWalletPollTimer = null;
      if (!isCasinoPath()) return;
      if (window.__syncLoginToRedux) window.__syncLoginToRedux();
      forcePollUserdata();
    }, 500);
  }

  function refreshWalletOnRouteChange() {
    // Debounce — browser back remounts SPA; syncing on every tick freezes the UI.
    if (window.__stoneexchRouteWalletTimer) {
      clearTimeout(window.__stoneexchRouteWalletTimer);
    }
    window.__stoneexchRouteWalletTimer = setTimeout(function () {
      window.__stoneexchRouteWalletTimer = null;
      var path = String(location.pathname || "");
      var now = Date.now();
      if (/\/game-details\//i.test(path)) {
        if (!lastWallet.ts || now - lastWallet.ts > 3000) {
          lastWallet.ts = 0;
          pollUserdata();
        }
        if (window.__syncLoginToRedux) window.__syncLoginToRedux();
        return;
      }
      if (!isWalletRefreshPath(path)) return;
      if (window.__syncLoginToRedux) window.__syncLoginToRedux();
      if (isCasinoPath(path) || isAviatorListPath(path)) {
        forcePollUserdata();
        return;
      }
      // Skip network poll if wallet was refreshed recently (back/forward spam).
      if (lastWallet.ts && now - lastWallet.ts < 20000) return;
      forcePollUserdata();
    }, 500);
  }

  function installRouteWalletRefresh() {
    if (window.__STONEEXCH_ROUTE_WALLET_REFRESH__) return;
    window.__STONEEXCH_ROUTE_WALLET_REFRESH__ = true;
    window.addEventListener("popstate", refreshWalletOnRouteChange);
    window.addEventListener("stoneexch:refresh-userdata", function () {
      markWalletActivity("event");
      forcePollUserdata();
    });
    window.addEventListener("stoneexch:casino-live", function () {
      scheduleCasinoWalletRefresh();
    });
    var origPush = history.pushState;
    var origReplace = history.replaceState;
    history.pushState = function () {
      var ret = origPush.apply(this, arguments);
      refreshWalletOnRouteChange();
      return ret;
    };
    history.replaceState = function () {
      var ret = origReplace.apply(this, arguments);
      refreshWalletOnRouteChange();
      return ret;
    };
  }

  /** Exp → My Market: Bootstrap modal closes before React Router Link navigates. */
  function installMyMarketGameNav() {
    if (window.__STONEEXCH_MY_MARKET_NAV__) return;
    window.__STONEEXCH_MY_MARKET_NAV__ = true;
    document.addEventListener(
      "click",
      function (ev) {
        var t = ev.target;
        if (!t || !t.closest) return;
        var modal = t.closest(".modal.show");
        if (!modal) return;
        var titleEl = modal.querySelector(".modal-title");
        var title = String((titleEl && titleEl.textContent) || "")
          .replace(/\s+/g, " ")
          .trim();
        if (!/^My Market$/i.test(title)) return;
        var a = t.closest("a[href]");
        if (!a || !modal.contains(a)) return;
        var href = a.getAttribute("href") || "";
        if (!href || href === "#" || href.indexOf("javascript:") === 0) return;
        if (
          !/\/(game-details|gamedetails|cricketv|virtual-cricket|tp-virtual-cricket|casino\/superover)/i.test(
            href
          )
        ) {
          return;
        }
        try {
          ev.preventDefault();
          ev.stopPropagation();
          if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        } catch (e0) {}
        href = String(href).replace(/\/gamedetails\//i, "/game-details/");
        try {
          // Modal unmount can cancel React Link — close overlay then soft-nav.
          modal.classList.remove("show");
          document.body.classList.remove("modal-open");
          document.querySelectorAll(".modal-backdrop").forEach(function (b) {
            if (b.parentNode) b.parentNode.removeChild(b);
          });
        } catch (eClose) {}
        try {
          if (window.__stoneexchSpaNavigate && window.__stoneexchSpaNavigate(href)) {
            return;
          }
        } catch (e1) {}
        try {
          if (window.__stoneexchMarkInternalNav) window.__stoneexchMarkInternalNav();
        } catch (e2) {}
        try {
          window.location.assign(href);
        } catch (e3) {
          location.href = href;
        }
      },
      true
    );
  }

  function onReady() {
    syncAuthCookiesFromStorage();
    pollUserdata();
    installMyMarketGameNav();
  }

  function onLoad() {
    onReady();
    if (window.__stoneexchDedupeHeader) window.__stoneexchDedupeHeader();
    if (isWalletRefreshPath() && window.__syncLoginToRedux) {
      window.__syncLoginToRedux();
    }
    setTimeout(function () {
      if (isWalletRefreshPath()) {
        if (window.__syncLoginToRedux) window.__syncLoginToRedux();
        forcePollUserdata();
      } else {
        pollUserdata();
      }
      if (window.__stoneexchDedupeHeader) window.__stoneexchDedupeHeader();
    }, 400);
    startWalletPoll();
    startSessionKickPoll();
    startExposureHeaderLock();
    installRouteWalletRefresh();
    refreshWalletOnRouteChange();
  }

  startSessionKickPoll();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onReady);
    window.addEventListener("load", onLoad);
  } else {
    onReady();
    onLoad();
  }
})();
