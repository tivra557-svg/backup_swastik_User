/**
 * Keep Redux persist session valid after demo/normal login:
 * - Merge user slice into persist:root (do not wipe other reducers)
 * - Inject token into /api/front POST bodies (XHR)
 * - Do NOT poll localStorage — that caused blank /home (redux rehydrate loop)
 */
(function () {
  "use strict";
  if (window.__AUTH_PERSIST_FIX__) return;
  window.__AUTH_PERSIST_FIX__ = true;
  function _apSecure() {
    try { return location.protocol === "https:" ? "; Secure" : ""; } catch (e) { return ""; }
  }
  function _apSetAuthCookies(tok) {
    var sec = _apSecure();
    try {
      if (tok) {
        document.cookie = "g_token=" + encodeURIComponent(tok) + "; path=/; SameSite=Lax; Max-Age=604800" + sec;
      }
      document.cookie = "local_auth=1; path=/; SameSite=Lax; Max-Age=604800" + sec;
    } catch (e) {}
  }


  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";

  function getToken() {
    try {
      var t = localStorage.getItem("token");
      if (t) return t;
      var raw = localStorage.getItem("persist:root");
      if (!raw) return "";
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      return user.token || "";
    } catch (e) {
      return "";
    }
  }

  function isDemoToken(tok) {
    tok = String(tok || "");
    return tok.indexOf("dst_") === 0 || tok === "local-demo-token";
  }

  function isPrivateDemoUname(uname) {
    return /^demo_/i.test(String(uname || "").trim());
  }

  function isRealUserSession(data, tok) {
    data = data || {};
    tok = tok || "";
    var uname = String(data.uname || "").trim().toLowerCase();
    if (!uname || uname === "demo" || uname === "username") return false;
    if (isPrivateDemoUname(uname)) return false;
    if (isDemoToken(tok)) return false;
    return true;
  }

  function isDemoLogin(data, tok) {
    data = data || {};
    tok = tok || "";
    if (isRealUserSession(data, tok)) return false;
    return (
      String(data.uname || "").toLowerCase() === "demo" ||
      isPrivateDemoUname(data.uname) ||
      !!data.isDemoUser ||
      !!(data.balanceData && data.balanceData.isDemoUser) ||
      isDemoToken(tok)
    );
  }

  function buildUserSlice(tok, data) {
    data = data || {};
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
    var isDemo = isDemoLogin(data, tok);
    if (!isDemo && bal == null) return null;
    if (bal == null) bal = isDemo ? 1500 : null;
    if (bal == null) return null;
    if (exp == null) exp = 0;
    var bcode = (bd && bd.bcode) || data.bcode || "INR";
    var uname = isDemo ? "Demo" : String(data.uname || "").trim();
    if (!uname && isDemo) uname = "Demo";
    var balanceData = isDemo
      ? data.balanceData || {
          bal: bal,
          exp: exp,
          bcode: bcode,
          isDemoUser: true,
        }
      : {
          bal: bal,
          exp: exp,
          bcode: bcode,
          isDemoUser: false,
        };
    if (isDemo && balanceData && typeof balanceData === "object") {
      balanceData = Object.assign({}, balanceData, { isDemoUser: true });
    }
    return {
      token: tok,
      logedIn: true,
      rulesLogin: false,
      popUpLogin: !!data.ipop,
      data: {
        uname: uname,
        bal: bal,
        exp: exp,
        balance: bal,
        exposure: exp,
        bcode: bcode,
        isDemoUser: isDemo,
        balanceData: balanceData,
      },
    };
  }

  function mergePersistUser(userSlice) {
    try {
      if (!userSlice || !userSlice.token) return;
      // Allow writes during explicit re-login even if logout-intent window still open.
      var allowLoginWrite =
        !!window.__STONEEXCH_ALLOW_DEMO_LOGIN__ ||
        (window.__stoneexchInLoginGrace && window.__stoneexchInLoginGrace());
      if (
        !allowLoginWrite &&
        window.__stoneexchIsLoggingOut &&
        window.__stoneexchIsLoggingOut()
      ) {
        return;
      }
      if (
        !allowLoginWrite &&
        window.__stoneexchIsLoggedOut &&
        window.__stoneexchIsLoggedOut()
      ) {
        return;
      }
      localStorage.setItem("token", userSlice.token);
      var raw = localStorage.getItem("persist:root");
      var root = raw ? JSON.parse(raw) : {};
      var prev = {};
      try {
        prev = JSON.parse(root.user || "{}");
      } catch (e2) {
        prev = {};
      }
      var source = userSlice.data || {};
      if (
        !source.bal &&
        !source.balance &&
        !(source.balanceData && source.balanceData.bal)
      ) {
        if (prev.data && prev.token === userSlice.token) {
          source = prev.data;
        }
      }
      if (prev.token && prev.token !== userSlice.token) {
        source = userSlice.data || {};
      } else if (
        prev.data &&
        prev.token === userSlice.token &&
        isDemoLogin(prev.data, prev.token) &&
        userSlice.data &&
        isRealUserSession(userSlice.data, userSlice.token)
      ) {
        source = userSlice.data || {};
      }
      var merged = buildUserSlice(userSlice.token, source);
      if (!merged) return;
      merged.rulesLogin = false;
      merged.popUpLogin = !!userSlice.popUpLogin;
      root.user = JSON.stringify(merged);
      if (!root._persist) {
        root._persist = JSON.stringify({ version: -1, rehydrated: true });
      }
      localStorage.setItem("persist:root", JSON.stringify(root));
      if (window.__stoneexchMarkBrowserSession) {
        window.__stoneexchMarkBrowserSession();
      }
      document.cookie = "local_auth=1; path=/; SameSite=Lax; Max-Age=604800";
      _apSetAuthCookies(userSlice.token);
    } catch (e) {}
  }

  function suppressRulesAutoOpen() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return;
      var root = JSON.parse(raw);
      var user = JSON.parse(root.user || "{}");
      if (!user.rulesLogin) return;
      user.rulesLogin = false;
      localStorage.setItem(
        "persist:root",
        JSON.stringify({
          user: JSON.stringify(user),
          _persist: root._persist || JSON.stringify({ version: -1, rehydrated: true }),
        })
      );
    } catch (e) {}
    try {
      var store = window.__STONEEXCH_STORE__;
      if (store && store.dispatch && store.getState && store.getState().user) {
        if (store.getState().user.rulesLogin) {
          store.dispatch({ type: "user/setRulesLogin", payload: { flag: false } });
        }
      }
    } catch (e2) {}
  }

  function repairPersistRoot() {
    try {
      if (window.__STONEEXCH_TRUST_LIVE_WALLET__) return;
      if (window.__stoneexchIsLoggingOut && window.__stoneexchIsLoggingOut()) return;
      if (window.__stoneexchIsLoggedOut && window.__stoneexchIsLoggedOut()) return;
      if (window.__stoneexchInLoginGrace && window.__stoneexchInLoginGrace()) return;
    } catch (e) {}
    suppressRulesAutoOpen();
    var tok = getToken();
    if (!tok || tok.indexOf("local-") === 0) return;
    try {
      var raw = localStorage.getItem("persist:root");
      var prev = {};
      if (raw) {
        prev = JSON.parse(JSON.parse(raw).user || "{}");
      }
      if (prev.token && prev.token !== tok) {
        bootstrapFromUserdata(true);
        return;
      }
      if (prev.token === tok && prev.logedIn && prev.data && prev.data.bal != null) {
        var prevUname = String(prev.data.uname || "").trim();
        if (
          prevUname &&
          prevUname !== "Username" &&
          !isDemoLogin(prev.data, tok) &&
          !isDemoLogin(prev.data, prev.token)
        ) {
          bootstrapFromUserdata(false);
          return;
        }
      }
      var slice = buildUserSlice(tok, prev.token === tok ? prev.data || prev : {});
      if (!slice) {
        bootstrapFromUserdata(true);
        return;
      }
      mergePersistUser(slice);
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

  function bootstrapFromUserdata(force) {
    try {
      if (window.__stoneexchIsLoggingOut && window.__stoneexchIsLoggingOut()) return;
      if (window.__stoneexchIsLoggedOut && window.__stoneexchIsLoggedOut()) return;
      if (
        !force &&
        window.__stoneexchInLoginGrace &&
        window.__stoneexchInLoginGrace()
      ) {
        return;
      }
    } catch (e) {}
    var tok = getToken();
    if (!tok || tok.indexOf("local-") === 0) return;
    if (window.__STONEEXCH_USERDATA_BOOTSTRAP__) return;
    window.__STONEEXCH_USERDATA_BOOTSTRAP__ = true;
    fetch("/api/front/userdata", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + tok,
      },
      credentials: "same-origin",
      body: buildUserdataBody(tok),
    })
      .then(function (r) {
        return r.text().then(function (text) {
          return { ok: r.ok, text: text };
        });
      })
      .then(function (res) {
        if (!res.ok) return;
        try {
          var outer = JSON.parse(res.text || "{}");
          var inner = outer;
          if (typeof outer.data === "string" && window.CryptoJS) {
            inner = JSON.parse(
              CryptoJS.AES.decrypt(outer.data, API_KEY).toString(CryptoJS.enc.Utf8)
            );
          }
          var data = (inner && inner.data) || inner || {};
          if (!data.token) data.token = tok;
          var slice = buildUserSlice(tok, data);
          if (slice) mergePersistUser(slice);
          if (window.__LOCAL_AUTH_POLL__) window.__LOCAL_AUTH_POLL__();
          if (window.__syncLoginToRedux) window.__syncLoginToRedux();
        } catch (e2) {}
      })
      .catch(function () {})
      .finally(function () {
        window.__STONEEXCH_USERDATA_BOOTSTRAP__ = false;
      });
  }

  function injectTokenIntoBody(body) {
    var tok = getToken();
    if (!tok || !body || typeof body !== "string") return body;
    try {
      var parsed = JSON.parse(body);
      if (typeof parsed.data === "string" && window.CryptoJS) {
        var bytes = CryptoJS.AES.decrypt(parsed.data, API_KEY);
        var txt = bytes.toString(CryptoJS.enc.Utf8);
        var inner = txt ? JSON.parse(txt) : {};
        if (!inner || typeof inner !== "object") inner = {};
        // Prefer current storage token after account switch (real→demo).
        if (inner.token !== tok) {
          inner.token = tok;
          parsed.data = CryptoJS.AES.encrypt(
            JSON.stringify(inner),
            API_KEY
          ).toString();
          return JSON.stringify(parsed);
        }
        return body;
      }
      if (typeof parsed === "object" && parsed !== null) {
        if (parsed.token !== tok) {
          parsed.token = tok;
          return JSON.stringify(parsed);
        }
        return body;
      }
    } catch (e) {}
    return body;
  }

  function shouldInject(url, method) {
    if (String(method || "GET").toUpperCase() !== "POST") return false;
    if (String(url || "").indexOf("/api/front/") === -1) return false;
    return (
      url.indexOf("/login") === -1 &&
      url.indexOf("/demo-login") === -1 &&
      url.indexOf("/register") === -1
    );
  }

  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__authFixUrl = String(url || "");
    this.__authFixMethod = String(method || "GET").toUpperCase();
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    var url = this.__authFixUrl || "";
    if (shouldInject(url, this.__authFixMethod)) {
      body = injectTokenIntoBody(body);
    }
    return origSend.call(this, body);
  };

  window.__mergePersistUser = mergePersistUser;

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      var method = (init && init.method) || "GET";
      if (shouldInject(url, method) && init && init.body) {
        init = Object.assign({}, init, {
          body: injectTokenIntoBody(
            typeof init.body === "string" ? init.body : String(init.body)
          ),
        });
      }
      return origFetch.call(this, input, init);
    };
  }

  repairPersistRoot();
  bootstrapFromUserdata();
  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      function () {
        if (!(window.__stoneexchIsLoggedOut && window.__stoneexchIsLoggedOut())) {
          repairPersistRoot();
          bootstrapFromUserdata();
        }
      },
      { once: true }
    );
  }
  window.addEventListener(
    "pageshow",
    function () {
      if (!(window.__stoneexchIsLoggedOut && window.__stoneexchIsLoggedOut())) {
        repairPersistRoot();
        bootstrapFromUserdata();
      }
    },
    { once: true }
  );
})();
