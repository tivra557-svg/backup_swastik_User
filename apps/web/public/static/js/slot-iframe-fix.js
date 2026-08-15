/**
 * SoftAPI / slot / aviator game iframe:
 * Cover the site black header while a game is open so only the game chrome
 * (.slot-header + EXIT) shows. Keep .header in the DOM so userdata Balance/Exp
 * keep syncing; force a wallet poll when the iframe closes (SoftAPI notify).
 *
 * Do NOT observe document.documentElement with subtree MutationObserver —
 * that runs on every React paint and contributed to /slot-list freezes.
 *
 * session-end is debounced: SPA remounts can briefly drop .slot-iframe.show;
 * clearing softapi_wallet_state mid-play desyncs SoftAPI game vs header.
 */
(function () {
  "use strict";
  if (window.__STONEEXCH_SLOT_IFRAME_FIX__) return;
  window.__STONEEXCH_SLOT_IFRAME_FIX__ = true;

  // Undo account-statement removeChild monkey-patch if still attached.
  try {
    if (window.__STONEEXCH_TP_RMCHILD_ORIG__) {
      Node.prototype.removeChild = window.__STONEEXCH_TP_RMCHILD_ORIG__;
      try {
        delete window.__STONEEXCH_TP_RMCHILD_ORIG__;
      } catch (e0) {
        window.__STONEEXCH_TP_RMCHILD_ORIG__ = null;
      }
    }
  } catch (e1) {}
  try {
    var iframe = document.createElement("iframe");
    iframe.style.cssText = "display:none;width:0;height:0;border:0;";
    (document.body || document.documentElement).appendChild(iframe);
    var nativeFn = iframe.contentWindow.Node.prototype.removeChild;
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    if (typeof nativeFn === "function") Node.prototype.removeChild = nativeFn;
  } catch (e2) {}

  var STYLE_ID = "stoneexch-slot-iframe-fullscreen";
  var BODY_CLASS = "stoneexch-slot-game-open";
  var wasOpen = false;
  var pollTimer = null;
  var closeSince = 0;
  var endPending = false;
  var CLOSE_DEBOUNCE_MS = 2500;

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
      "html body.sportsbook .slot-iframe.show," +
      "html body .slot-iframe.show," +
      "html body.sportsbook .fantasy-iframe.show," +
      "html body .fantasy-iframe.show," +
      "html body #stoneexch-slot-launch-host.slot-iframe.show{" +
      "position:fixed!important;" +
      "left:0!important;right:0!important;top:0!important;bottom:0!important;" +
      "width:100%!important;max-width:100%!important;" +
      "height:100%!important;height:100dvh!important;height:var(--app-height,100dvh)!important;" +
      "z-index:2000!important;margin:0!important;" +
      "background:#000!important;" +
      "}" +
      "html body.sportsbook .slot-iframe.show iframe," +
      "html body .slot-iframe.show iframe," +
      "html body.sportsbook .fantasy-iframe.show iframe," +
      "html body .fantasy-iframe.show iframe," +
      "html body #stoneexch-slot-launch-host iframe{" +
      "width:100%!important;" +
      "height:calc(100% - 37px)!important;" +
      "border:0!important;" +
      "}" +
      "html body." +
      BODY_CLASS +
      " > .header," +
      "html body." +
      BODY_CLASS +
      " .header," +
      "html body." +
      BODY_CLASS +
      " .header-top," +
      "html body." +
      BODY_CLASS +
      " .wrapper > .header{" +
      "visibility:hidden!important;" +
      "pointer-events:none!important;" +
      "}" +
      "html body." +
      BODY_CLASS +
      "{" +
      "overflow:hidden!important;" +
      "overscroll-behavior:none!important;" +
      "}" +
      "#stoneexch-slot-login-id{" +
      "color:#fff;font-size:12px;font-weight:600;margin-left:8px;opacity:0.95;" +
      "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:55vw;" +
      "}";
    (document.head || document.documentElement).appendChild(style);
  }

  function isSlotOpen() {
    return !!document.querySelector(
      ".slot-iframe.show iframe[src], .fantasy-iframe.show iframe[src], #stoneexch-slot-launch-host iframe[src]"
    );
  }

  function refreshWallet() {
    try {
      window.__STONEEXCH_SOFTAPI_GAME_OPEN__ = isSlotOpen();
    } catch (e0) {}
    try {
      // Header Bal = rem + SoftAPI credit (site wallet). Game iframe is launch credit.
      if (!isSlotOpen() && typeof window.__LOCAL_AUTH_POLL__ === "function") {
        window.__LOCAL_AUTH_POLL__(true);
      }
    } catch (e) {}
    if (isSlotOpen()) syncSoftapiWalletToHeader();
  }

  function decryptMaybe(outer) {
    try {
      if (!outer || typeof outer !== "object") return outer;
      if (typeof outer.data === "string" && window.CryptoJS) {
        var txt = window.CryptoJS.AES.decrypt(
          outer.data,
          "cae7b808-8b1e-4f47-87a5-1a4b6a08030e"
        ).toString(window.CryptoJS.enc.Utf8);
        if (txt) return JSON.parse(txt);
      }
    } catch (e0) {}
    return outer;
  }

  /** Keep main header Bal = rem + SoftAPI credit while crash/slot is open. */
  function syncSoftapiWalletToHeader() {
    var tok = authToken();
    if (!tok) return;
    try {
      fetch("/api/softapi/wallet", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + tok,
        },
        body: "{}",
      })
        .then(function (r) {
          return r.json();
        })
        .then(function (outer) {
          var inner = decryptMaybe(outer) || outer;
          var d = (inner && inner.data) || null;
          if (!d || d.bal == null) return;
          var bal = Number(d.bal);
          var exp = d.exp != null ? Number(d.exp) : 0;
          if (isNaN(bal)) return;
          try {
            window.__STONEEXCH_LAST_BAL__ = bal;
            if (exp != null && !isNaN(exp)) {
              window.__STONEEXCH_LAST_SERVER_EXP__ = exp;
            }
            sessionStorage.setItem(
              "stoneexch_wallet_pin",
              JSON.stringify({
                bal: bal,
                exp: exp,
                uname: d.uname || "",
                id: Number(d.id) || 0,
                ts: Date.now(),
              })
            );
          } catch (e1) {}
          // In-game SoftAPI credit (what Aviator can bet) → slot chrome Bal.
          try {
            if (typeof window.__stoneexchApplySoftapiWallet === "function") {
              window.__stoneexchApplySoftapiWallet(bal, exp, {
                uname: d.uname || "",
                id: Number(d.id) || 0,
                token: tok,
              });
            } else if (
              window.__STONEEXCH_STORE__ &&
              window.__STONEEXCH_STORE__.dispatch
            ) {
              window.__STONEEXCH_STORE__.dispatch({
                type: "user/setUserBalance",
                payload: {
                  balanceData: {
                    bal: bal,
                    exp: exp,
                    bcode: "INR",
                    isDemoUser: false,
                    token: tok,
                    uname: d.uname || "",
                  },
                },
              });
            }
          } catch (e2) {}
          try {
            if (window.__forceHeaderSync) window.__forceHeaderSync();
          } catch (e3) {}
          paintSlotChrome(
            document.querySelector(
              ".slot-iframe.show, .fantasy-iframe.show, #stoneexch-slot-launch-host"
            )
          );
        })
        .catch(function () {});
    } catch (e) {}
  }

  function startWalletPoll() {
    stopWalletPoll();
    refreshWallet();
    pollTimer = setInterval(function () {
      refreshWallet();
      paintSlotChrome(
        document.querySelector(
          ".slot-iframe.show, .fantasy-iframe.show, #stoneexch-slot-launch-host"
        )
      );
    }, 1000);
  }

  function stopWalletPoll() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function authToken() {
    try {
      var t = localStorage.getItem("token") || localStorage.getItem("g_token") || "";
      if (t) return t;
    } catch (e) {}
    try {
      var m = document.cookie.match(/(?:^|;\s*)g_token=([^;]+)/);
      if (m) return decodeURIComponent(m[1]);
    } catch (e2) {}
    return "";
  }

  function endSoftapiSession(force) {
    if (endPending && !force) return;
    endPending = true;
    var tok = authToken();
    var headers = { "Content-Type": "application/json" };
    if (tok) headers.Authorization = "Bearer " + tok;
    try {
      fetch("/api/softapi/session-end", {
        method: "POST",
        headers: headers,
        credentials: "include",
        body: "{}",
      })
        .catch(function () {})
        .finally(function () {
          endPending = false;
          refreshWallet();
          setTimeout(refreshWallet, 400);
          setTimeout(refreshWallet, 1200);
        });
    } catch (e) {
      endPending = false;
      refreshWallet();
    }
  }

  // Explicit EXIT (our host or SPA close button) — fold immediately.
  window.__STONEEXCH_SOFTAPI_SESSION_END__ = function () {
    closeSince = 0;
    wasOpen = false;
    stopWalletPoll();
    endSoftapiSession(true);
  };

  function siteLoginName() {
    try {
      var pin = sessionStorage.getItem("stoneexch_wallet_pin");
      if (pin) {
        var j = JSON.parse(pin);
        if (j && j.uname && String(j.uname).toLowerCase() !== "demo") {
          return String(j.uname).trim();
        }
      }
    } catch (e0) {}
    try {
      var el =
        document.querySelector(".header .user-name") ||
        document.querySelector(".user-details .user-name") ||
        document.querySelector(".header .dropdown-toggle");
      if (el) {
        var t = (el.textContent || "").replace(/\s+/g, " ").trim();
        t = t.split("\n")[0].trim();
        if (t && t.length < 40 && !/^balance/i.test(t)) return t;
      }
    } catch (e) {}
    return "";
  }

  function siteLoginId() {
    try {
      var pin = sessionStorage.getItem("stoneexch_wallet_pin");
      if (pin) {
        var j = JSON.parse(pin);
        var n = Number(j && (j.id || j.userId || j.uid));
        if (n > 0) return n;
      }
    } catch (e0) {}
    return 0;
  }

  function siteWallet() {
    var bal = null;
    var exp = null;
    try {
      var pin = sessionStorage.getItem("stoneexch_wallet_pin");
      if (pin) {
        var j = JSON.parse(pin);
        if (j && j.bal != null) bal = Number(j.bal);
        if (j && j.exp != null) exp = Number(j.exp);
      }
    } catch (e0) {}
    try {
      if (bal == null && window.__STONEEXCH_LAST_BAL__ != null) {
        bal = Number(window.__STONEEXCH_LAST_BAL__);
      }
    } catch (e1) {}
    try {
      if (exp == null && window.__STONEEXCH_LAST_SERVER_EXP__ != null) {
        exp = Number(window.__STONEEXCH_LAST_SERVER_EXP__);
      }
    } catch (e2) {}
    // Fallback: scrape site header Balance / Exp text if pin missing.
    try {
      if (bal == null) {
        var balEl =
          document.querySelector(".header .balance") ||
          document.querySelector(".header [class*='bal']") ||
          document.querySelector(".user-balance");
        if (balEl) {
          var bt = (balEl.textContent || "").replace(/[^\d.\-]/g, "");
          if (bt) bal = Number(bt);
        }
      }
    } catch (e3) {}
    return { bal: bal, exp: exp };
  }

  function fmtNum(n) {
    if (n == null || isNaN(n)) return "—";
    try {
      return Number(n).toLocaleString("en-IN", {
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      });
    } catch (e) {
      return String(n);
    }
  }

  function paintSlotChrome(host) {
    if (!host) return;
    var header = host.querySelector(".slot-header");
    if (!header) return;
    var uname = siteLoginName();
    var w = siteWallet();
    var titleBox = header.querySelector(".title") || header;
    var h4 = titleBox.querySelector("h4");
    var label = document.getElementById("stoneexch-slot-login-id");
    if (!label) {
      label = document.createElement("div");
      label.id = "stoneexch-slot-login-id";
      if (h4 && h4.parentNode) h4.parentNode.appendChild(label);
      else titleBox.appendChild(label);
    }
    var parts = [];
    var uid = siteLoginId();
    if (uname) parts.push("ID: " + uname + (uid ? " (#" + uid + ")" : ""));
    else if (uid) parts.push("ID: #" + uid);
    if (w.bal != null && !isNaN(w.bal)) parts.push("Bal: " + fmtNum(w.bal));
    if (w.exp != null && !isNaN(w.exp)) parts.push("Exp: " + fmtNum(w.exp));
    label.textContent = parts.join("  |  ");
  }

  function syncOpenState() {
    injectStyles();
    var open = isSlotOpen();
    if (document.body) {
      document.body.classList.toggle(BODY_CLASS, open);
      if (open) {
        document.body.style.overflow = "hidden";
      } else if (wasOpen || closeSince) {
        document.body.style.overflow = "";
        document.body.style.removeProperty("overflow");
      }
    }
    try {
      window.__STONEEXCH_SOFTAPI_GAME_OPEN__ = open;
    } catch (eFlag) {}
    if (open) {
      closeSince = 0;
      if (!wasOpen) {
        startWalletPoll();
        try {
          window.scrollTo(0, 0);
        } catch (e) {}
      } else if (!pollTimer) {
        startWalletPoll();
      }
      paintSlotChrome(
        document.querySelector(
          ".slot-iframe.show, .fantasy-iframe.show, #stoneexch-slot-launch-host"
        )
      );
      wasOpen = true;
    } else if (wasOpen || closeSince) {
      if (!closeSince) closeSince = Date.now();
      // Debounce: SPA remount flicker must not fold SoftAPI mid-play.
      if (Date.now() - closeSince >= CLOSE_DEBOUNCE_MS) {
        wasOpen = false;
        closeSince = 0;
        stopWalletPoll();
        endSoftapiSession(false);
      }
    }
  }

  function boot() {
    injectStyles();
    syncOpenState();
    // Light poll only — never subtree MO on document (slot-list freeze).
    setInterval(syncOpenState, 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  // SPA / our EXIT button → immediate fold (no debounce wait).
  document.addEventListener(
    "click",
    function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      if (!t.closest(".close-slot-frame")) return;
      if (typeof window.__STONEEXCH_SOFTAPI_SESSION_END__ === "function") {
        // Let host removal happen; fold now so SoftAPI hold is not lost.
        setTimeout(function () {
          window.__STONEEXCH_SOFTAPI_SESSION_END__();
        }, 50);
      }
    },
    true
  );
})();
