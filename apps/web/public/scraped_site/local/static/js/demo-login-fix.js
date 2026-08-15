/**
 * Demo + password login — SPA soft-navigate to /home (no full page reload).
 */
(function () {
  "use strict";
  if (window.__DEMO_LOGIN_FIX__) return;
  window.__DEMO_LOGIN_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var HOME = "/home";
  var busy = false;
  var REDIRECT_KEY = "stoneexch_go_home";
  var LOGIN_ERROR_TEXT = "Password is wrong";
  var PW_CHANGED_MSG_KEY = "stoneexch_pw_changed_msg";
  var FIRST_LOGIN_PENDING_KEY = "stoneexch_first_login_pending";
  var FIRST_LOGIN_PW_KEY = "stoneexch_first_login_pw";
  var FIRST_LOGIN_TOKEN_KEY = "stoneexch_first_login_token";
  var FIRST_LOGIN_UNAME_KEY = "stoneexch_first_login_uname";
  var lastTypedLoginPw = "";
  var demoLoginAllowed = false;
  var nativeWindowFetch =
    typeof window.fetch === "function" ? window.fetch.bind(window) : null;

  function rememberFirstLoginPassword(pw) {
    try {
      var v = String(pw || "");
      if (v) {
        lastTypedLoginPw = v;
        window.__STONE_LAST_LOGIN_PW__ = v;
        sessionStorage.setItem(FIRST_LOGIN_PW_KEY, v);
      }
    } catch (e) {}
  }

  function readFirstLoginPassword() {
    try {
      var s = String(sessionStorage.getItem(FIRST_LOGIN_PW_KEY) || "");
      if (s) return s;
    } catch (e) {}
    if (window.__STONE_LAST_LOGIN_PW__) return String(window.__STONE_LAST_LOGIN_PW__);
    return lastTypedLoginPw || "";
  }

  function clearFirstLoginPassword() {
    try {
      sessionStorage.removeItem(FIRST_LOGIN_PW_KEY);
    } catch (e) {}
    lastTypedLoginPw = "";
  }

  function rememberFirstLoginAuth(token, uname, pw) {
    try {
      sessionStorage.setItem(FIRST_LOGIN_PENDING_KEY, "1");
      if (token) sessionStorage.setItem(FIRST_LOGIN_TOKEN_KEY, String(token));
      if (uname) sessionStorage.setItem(FIRST_LOGIN_UNAME_KEY, String(uname));
    } catch (e) {}
    if (pw) rememberFirstLoginPassword(pw);
  }

  function readFirstLoginToken() {
    try {
      return String(sessionStorage.getItem(FIRST_LOGIN_TOKEN_KEY) || "");
    } catch (e) {
      return "";
    }
  }

  function readFirstLoginUname() {
    try {
      return String(sessionStorage.getItem(FIRST_LOGIN_UNAME_KEY) || "");
    } catch (e) {
      return "";
    }
  }

  function clearFirstLoginAuth() {
    try {
      sessionStorage.removeItem(FIRST_LOGIN_PENDING_KEY);
      sessionStorage.removeItem(FIRST_LOGIN_TOKEN_KEY);
      sessionStorage.removeItem(FIRST_LOGIN_UNAME_KEY);
    } catch (e) {}
    clearFirstLoginPassword();
  }

  function escapeHtmlAttr(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/</g, "&lt;");
  }

  function isLoginApiUrl(url) {
    return /\/api\/(?:front\/)?login\b/i.test(String(url || "")) &&
      !/demo-login/i.test(String(url || ""));
  }

  /** Decrypt SPA axios login body `{data:"U2FsdGVkX1..."}` → plain fields. */
  function decryptApiRequestBody(raw) {
    try {
      if (raw == null) return null;
      var text = typeof raw === "string" ? raw : String(raw);
      if (!text || text.charAt(0) !== "{") return null;
      var outer = JSON.parse(text);
      if (!outer || typeof outer !== "object") return null;
      if (outer.password || outer.pass || outer.uname || outer.username) {
        return outer;
      }
      var enc = outer.data;
      if (typeof enc !== "string" || enc.indexOf("U2FsdGVkX1") !== 0) {
        return typeof outer.data === "object" && outer.data ? outer.data : outer;
      }
      if (!window.CryptoJS) return null;
      var plain = CryptoJS.AES.decrypt(enc, API_KEY).toString(CryptoJS.enc.Utf8);
      if (!plain) return null;
      return JSON.parse(plain);
    } catch (e) {
      return null;
    }
  }

  function capturePasswordFromRequestBody(raw) {
    try {
      if (raw && typeof raw === "object" && typeof raw.length !== "number") {
        // axios sometimes passes plain object before stringify
        if (raw.password || raw.pass) {
          rememberFirstLoginPassword(raw.password || raw.pass);
          return;
        }
        if (typeof raw.data === "string") {
          raw = JSON.stringify(raw);
        } else if (raw.data && typeof raw.data === "object") {
          if (raw.data.password || raw.data.pass) {
            rememberFirstLoginPassword(raw.data.password || raw.data.pass);
            return;
          }
          raw = JSON.stringify(raw.data);
        } else {
          raw = JSON.stringify(raw);
        }
      }
    } catch (eObj) {}
    var obj = decryptApiRequestBody(raw);
    if (!obj) return;
    var pw =
      obj.password ||
      obj.pass ||
      obj.oldPassword ||
      obj.oldpassword ||
      "";
    if (pw) rememberFirstLoginPassword(pw);
    var un =
      obj.uname ||
      obj.username ||
      obj.user ||
      obj.userid ||
      "";
    if (un) {
      try {
        sessionStorage.setItem(FIRST_LOGIN_UNAME_KEY, String(un));
      } catch (e) {}
    }
  }

  /** SPA encrypts login payload via CryptoJS.AES.encrypt — capture password THERE. */
  function hookCryptoEncryptForLoginPassword() {
    function tryHook() {
      if (!window.CryptoJS || !CryptoJS.AES || !CryptoJS.AES.encrypt) return false;
      if (CryptoJS.AES.__stonePwEncryptCap) return true;
      var orig = CryptoJS.AES.encrypt;
      CryptoJS.AES.encrypt = function (message, key) {
        try {
          var s =
            typeof message === "string"
              ? message
              : message && message.toString
                ? message.toString()
                : String(message || "");
          if (s && s.charAt(0) === "{") {
            var o = JSON.parse(s);
            if (o && (o.password || o.pass)) {
              rememberFirstLoginPassword(o.password || o.pass);
            }
            if (o && (o.uname || o.username)) {
              try {
                sessionStorage.setItem(
                  FIRST_LOGIN_UNAME_KEY,
                  String(o.uname || o.username)
                );
              } catch (eU) {}
            }
          }
        } catch (eCap) {}
        return orig.apply(this, arguments);
      };
      CryptoJS.AES.__stonePwEncryptCap = true;
      return true;
    }
    if (!tryHook()) {
      var n = 0;
      var t = setInterval(function () {
        if (tryHook() || ++n >= 60) clearInterval(t);
      }, 50);
    }
  }

  // Install ASAP (before DOMContentLoaded) so first Login click is never missed.
  hookCryptoEncryptForLoginPassword();
  // installLoginPasswordCapture + XHR hooks run at end of file (after fn defs).

  /** Grab password from the Login form (not Change Password) before SPA remounts it. */
  function captureLoginPasswordFromDom() {
    try {
      // Prefer non-change-password form.
      var form =
        document.querySelector(".login-form form:not(.login-chage-pass)") ||
        document.querySelector("form.login-form:not(.login-chage-pass)");
      if (!form) {
        // Fallback: any login form that is NOT the change-pw view.
        form = document.querySelector(".login-form form");
        if (form && form.classList.contains("login-chage-pass")) form = null;
      }
      if (!form) return;
      if (/current\s*password/i.test(form.textContent || "")) return;
      var passInput =
        form.querySelector('[name="password"]') ||
        form.querySelector('[name="pass"]') ||
        form.querySelector('input[type="password"]');
      if (passInput && passInput.value) {
        rememberFirstLoginPassword(passInput.value);
      }
    } catch (e) {}
  }

  /** Capture login password as user types / clicks Login (SPA clears field before XHR). */
  function installLoginPasswordCapture() {
    if (window.__stoneexchLoginPwCapture) return;
    window.__stoneexchLoginPwCapture = true;
    function saveFromTarget(t) {
      if (!t || String(t.tagName || "").toLowerCase() !== "input") return;
      if (String(t.type || "").toLowerCase() !== "password") return;
      // Ignore change-password fields.
      if (t.getAttribute("data-first-login-change") != null) return;
      var name = String(t.name || "").toLowerCase();
      if (name === "newpassword" || name === "newpasswordconfirm") return;
      if (t.closest && t.closest("form.login-chage-pass")) return;
      if (name === "password" || name === "pass" || !name) {
        if (t.value) rememberFirstLoginPassword(t.value);
      }
    }
    document.addEventListener(
      "input",
      function (e) {
        saveFromTarget(e && e.target);
      },
      true
    );
    document.addEventListener(
      "change",
      function (e) {
        saveFromTarget(e && e.target);
      },
      true
    );
    document.addEventListener(
      "keyup",
      function (e) {
        saveFromTarget(e && e.target);
      },
      true
    );
    document.addEventListener(
      "click",
      function (e) {
        var btn =
          e.target && e.target.closest
            ? e.target.closest("button, input[type=submit], a.btn")
            : null;
        if (!btn) return;
        var label = String(btn.textContent || btn.value || "").replace(/\s+/g, " ");
        if (!/log\s*in/i.test(label) && btn.type !== "submit") return;
        if (btn.closest && btn.closest("form.login-chage-pass")) return;
        captureLoginPasswordFromDom();
      },
      true
    );
    // Continuously mirror login password while still on Login (not Change PW).
    setInterval(function () {
      try {
        if (!isLoginPath()) return;
        if (findChangePasswordForm()) return;
        if (document.querySelector("[data-stone-owned-chg]")) return;
        captureLoginPasswordFromDom();
      } catch (e) {}
    }, 200);
  }

  function setNativeInputValue(el, value) {
    if (!el) return;
    try {
      var tracker = el._valueTracker;
      if (tracker) tracker.setValue("");
    } catch (e0) {}
    try {
      var desc = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      );
      if (desc && desc.set) desc.set.call(el, value);
      else el.value = value;
    } catch (e) {
      try {
        el.value = value;
      } catch (e2) {}
    }
    try {
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (e3) {}
  }

  /** SPA shows this when /checkserver shape is wrong — never surface it on login. */
  function isBogusAuthToast(msg) {
    var t = String(msg || "");
    if (/not\s+authoris[ee]d\s+to\s+access\s+this\s+feature/i.test(t)) return true;
    // First-login Change Password stays on /login; SPA userdata poll toasts this.
    var pending = false;
    try {
      pending = sessionStorage.getItem("stoneexch_first_login_pending") === "1";
    } catch (e0) {}
    var onLogin =
      (String(window.location.pathname || "/").replace(/\/+$/, "") || "/") ===
      "/login";
    if ((pending || onLogin) && /please\s*login/i.test(t)) return true;
    return false;
  }

  function installToastGuard() {
    function wrapError(fn) {
      if (typeof fn !== "function" || fn.__stoneexchAuthToastGuard) return fn;
      var wrapped = function (msg) {
        if (isBogusAuthToast(msg)) return msg;
        return fn.apply(this, arguments);
      };
      wrapped.__stoneexchAuthToastGuard = true;
      return wrapped;
    }
    try {
      if (window.toast && window.toast.error) {
        window.toast.error = wrapError(window.toast.error);
      }
    } catch (e0) {}
    try {
      // react-hot-toast default export often lands on window later
      var t = window.__STONEEXCH_TOAST__ || window.toast;
      if (t && t.error) t.error = wrapError(t.error);
    } catch (e1) {}
  }
  installToastGuard();
  // One delayed re-wrap is enough — 1s interval froze login when toast lib late-loads.
  setTimeout(installToastGuard, 1500);
  setTimeout(installToastGuard, 4000);

  // Kill SPA toast nodes that still slip through (react-hot-toast ≠ window.toast).
  // Debounced — raw MutationObserver + 400ms interval caused main-thread freeze on home.
  try {
    var killPending = false;
    var killAuthToastNodes = function () {
      if (killPending) return;
      killPending = true;
      setTimeout(function () {
        killPending = false;
        try {
          var nodes = document.querySelectorAll(
            "[class*='toast'], [class*='Toast'], [role='status'], [role='alert']"
          );
          var n = Math.min(nodes.length, 24);
          for (var i = 0; i < n; i++) {
            var el = nodes[i];
            if (el && isBogusAuthToast(el.textContent || "")) {
              try {
                el.remove();
              } catch (eR) {
                try {
                  el.style.display = "none";
                } catch (eH) {}
              }
            }
          }
        } catch (eKill) {}
      }, 350);
    };
    killAuthToastNodes();
    setInterval(killAuthToastNodes, 4000);
  } catch (eObs) {}

  function isDemoPersistUser(user) {
    user = user || {};
    var data = user.data || {};
    var tok = user.token || "";
    try {
      tok = tok || localStorage.getItem("token") || "";
    } catch (e) {}
    return (
      !!data.isDemoUser ||
      !!(data.balanceData && data.balanceData.isDemoUser) ||
      String(data.uname || "").trim().toLowerCase() === "demo" ||
      tok === "local-demo-token" ||
      tok.indexOf("dst_") === 0
    );
  }

  function isRealPersistUser(user) {
    user = user || {};
    var data = user.data || {};
    var uname = String(data.uname || "").trim().toLowerCase();
    if (!uname || uname === "demo" || uname === "username") return false;
    return !isDemoPersistUser(user);
  }

  function allowDemoLoginApi() {
    demoLoginAllowed = true;
    window.__STONEEXCH_ALLOW_DEMO_LOGIN__ = true;
    if (window.__stoneexchAllowDemoLogin) window.__stoneexchAllowDemoLogin();
  }

  function revokeDemoLoginApi() {
    demoLoginAllowed = false;
    window.__STONEEXCH_ALLOW_DEMO_LOGIN__ = false;
    if (window.__stoneexchRevokeDemoLogin) window.__stoneexchRevokeDemoLogin();
  }

  function isDemoLoginApi(url) {
    return String(url || "").indexOf("/api/front/demo-login") !== -1;
  }

  function readLoginFields(form) {
    form = form || document.querySelector(".login-form form");
    var username = "";
    var password = "";
    if (form) {
      var userInput =
        form.querySelector('[name="username"]') ||
        form.querySelector('[name="uname"]') ||
        form.querySelector('input[type="text"]') ||
        form.querySelector('input[placeholder*="User" i]');
      var passInput =
        form.querySelector('[name="password"]') ||
        form.querySelector('[name="pass"]') ||
        form.querySelector('input[type="password"]');
      username = userInput && userInput.value != null ? String(userInput.value) : "";
      password = passInput && passInput.value != null ? String(passInput.value) : "";
    }
    return { username: username.trim(), password: password };
  }

  function needsPasswordChange(data) {
    if (!data) return false;
    return data.login === false || data.login === "false" || data.login === 0;
  }

  function holdFirstLoginSession(token, uname, pw) {
    // Keep auth token available for /passwordupdate (SPA + our hijack).
    // Pending flag alone blocks /home bounce in redirectIfAlreadyLoggedIn / local-auth.
    rememberFirstLoginAuth(token, uname, pw);
  }

  function finishPasswordChangeSuccess(msg, uname) {
    var successMsg = msg || "Password Updated Successfully !";
    try {
      sessionStorage.setItem(PW_CHANGED_MSG_KEY, successMsg);
      if (uname) sessionStorage.setItem("stoneexch_prefill_uname", String(uname));
    } catch (e) {}
    clearFirstLoginAuth();
    try {
      localStorage.removeItem("token");
      localStorage.removeItem("persist:root");
      document.cookie = "g_token=; path=/; Max-Age=0; SameSite=Lax";
      document.cookie = "local_auth=; path=/; Max-Age=0; SameSite=Lax";
    } catch (e2) {}
    showLoginSuccess(successMsg);
    setTimeout(function () {
      try {
        window.location.replace("/login");
      } catch (e3) {
        window.location.href = "/login";
      }
    }, 400);
  }

  function submitOwnedPasswordUpdate(opts) {
    opts = opts || {};
    var token = String(opts.token || readFirstLoginToken() || "");
    var cur = String(opts.current || readFirstLoginPassword() || "");
    var np = String(opts.newPassword || "");
    var uname = String(opts.uname || readFirstLoginUname() || "");
    var onDone = typeof opts.onDone === "function" ? opts.onDone : null;
    if (!token) {
      showOriginalLoginError("Session expired — please login again");
      if (onDone) onDone(false);
      return;
    }
    if (!cur) {
      showOriginalLoginError("Current password missing — login again");
      if (onDone) onDone(false);
      return;
    }
    if (!np || np.length < 4) {
      showOriginalLoginError("New password must be at least 4 characters");
      if (onDone) onDone(false);
      return;
    }
    if (busy) return;
    busy = true;
    if (!nativeWindowFetch) {
      showOriginalLoginError("Password update failed");
      if (onDone) onDone(false);
      return;
    }
    nativeWindowFetch("/api/front/passwordupdate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      credentials: "same-origin",
      body: JSON.stringify({
        token: token,
        password: cur,
        oldPassword: cur,
        newPassword: np,
        newPasswordConfirm: np,
      }),
    })
      .then(function (r) {
        return r.text().then(function (text) {
          return { ok: r.ok, status: r.status, text: text };
        });
      })
      .then(function (res) {
        var outer = {};
        try {
          outer = JSON.parse(res.text || "{}");
        } catch (e) {}
        var payload = decryptOuter(outer);
        if (
          res.ok &&
          payload &&
          (payload.status === 200 || payload.status === "200")
        ) {
          finishPasswordChangeSuccess(payload.msg, uname);
          if (onDone) onDone(true);
          return;
        }
        showOriginalLoginError(
          (payload && payload.msg) || "Password update failed"
        );
        if (onDone) onDone(false);
      })
      .catch(function () {
        showOriginalLoginError("Password update failed");
        if (onDone) onDone(false);
      })
      .finally(function () {
        busy = false;
      });
  }

  function showOriginalLoginError(message) {
    var msg = String(message || LOGIN_ERROR_TEXT);
    try {
      if (window.toast && typeof window.toast.error === "function") {
        window.toast.error(msg);
        return;
      }
    } catch (e) {}

    installScrapedReactHotToastStyles();
    var old = document.getElementById("stoneexch-login-error-toast");
    if (old) old.remove();
    var host = document.createElement("div");
    host.id = "stoneexch-login-error-toast";
    host.className = "stoneexch-rht-container";
    host.innerHTML =
      '<div class="stoneexch-rht-slot"><div class="stoneexch-rht-toast" role="status" aria-live="polite">' +
      '<div class="stoneexch-rht-icon-wrap"><div class="stoneexch-rht-spinner"></div>' +
      '<div class="stoneexch-rht-absolute"><div class="stoneexch-rht-error-icon"></div></div></div>' +
      '<div class="stoneexch-rht-message"></div></div></div>';
    host.querySelector(".stoneexch-rht-message").textContent = msg;
    document.body.appendChild(host);
    setTimeout(function () {
      if (host && host.parentNode) host.parentNode.removeChild(host);
    }, 3000);
  }

  function installScrapedReactHotToastStyles() {
    if (document.getElementById("stoneexch-rht-styles")) return;
    var style = document.createElement("style");
    style.id = "stoneexch-rht-styles";
    style.textContent =
      "@keyframes stoneexch-rht-enter{0%{transform:translate3d(0,-200%,0) scale(.6);opacity:.5}100%{transform:translate3d(0,0,0) scale(1);opacity:1}}" +
      "@keyframes stoneexch-rht-exit{0%{transform:translate3d(0,0,-1px) scale(1);opacity:1}100%{transform:translate3d(0,-150%,-1px) scale(.6);opacity:0}}" +
      "@keyframes stoneexch-rht-error-circle{from{transform:scale(0) rotate(45deg);opacity:0}to{transform:scale(1) rotate(45deg);opacity:1}}" +
      "@keyframes stoneexch-rht-error-line{from{transform:scale(0);opacity:0}to{transform:scale(1);opacity:1}}" +
      "@keyframes stoneexch-rht-error-line-before{from{transform:scale(0) rotate(90deg);opacity:0}to{transform:scale(1) rotate(90deg);opacity:1}}" +
      "@keyframes stoneexch-rht-success-circle{from{transform:scale(0) rotate(45deg);opacity:0}to{transform:scale(1) rotate(45deg);opacity:1}}" +
      "@keyframes stoneexch-rht-success-line{from{transform:scale(0);opacity:0}to{transform:scale(1);opacity:1}}" +
      ".stoneexch-rht-container{position:fixed;z-index:9999;top:16px;left:16px;right:16px;bottom:16px;pointer-events:none}" +
      ".stoneexch-rht-slot{left:0;right:0;top:0;display:flex;position:absolute;justify-content:center;transition:all 230ms cubic-bezier(.21,1.02,.73,1);transform:translateY(0)}" +
      ".stoneexch-rht-toast{display:flex;align-items:center;background:#fff;color:#363636;line-height:1.3;will-change:transform;box-shadow:0 3px 10px rgba(0,0,0,.1),0 3px 3px rgba(0,0,0,.05);max-width:350px;pointer-events:auto;padding:8px 10px;border-radius:8px;animation:stoneexch-rht-enter .35s cubic-bezier(.21,1.02,.73,1) forwards}" +
      ".stoneexch-rht-icon-wrap{position:relative;display:flex;justify-content:center;align-items:center;min-width:20px;min-height:20px}" +
      ".stoneexch-rht-spinner{width:12px;height:12px;box-sizing:border-box;border:2px solid;border-radius:100%;border-color:#e0e0e0;border-right-color:#616161;opacity:0}" +
      ".stoneexch-rht-absolute{position:absolute}" +
      ".stoneexch-rht-error-icon{width:20px;opacity:0;height:20px;border-radius:10px;background:#ff4b4b;position:relative;transform:rotate(45deg);animation:stoneexch-rht-error-circle .3s cubic-bezier(.175,.885,.32,1.275) forwards;animation-delay:100ms}" +
      ".stoneexch-rht-error-icon:after,.stoneexch-rht-error-icon:before{content:'';animation:stoneexch-rht-error-line .15s ease-out forwards;animation-delay:150ms;position:absolute;border-radius:3px;opacity:0;background:#fff;bottom:9px;left:4px;height:2px;width:12px}" +
      ".stoneexch-rht-error-icon:before{animation:stoneexch-rht-error-line-before .15s ease-out forwards;animation-delay:180ms;transform:rotate(90deg)}" +
      ".stoneexch-rht-success-icon{width:20px;opacity:0;height:20px;border-radius:10px;background:#61d345;position:relative;transform:rotate(45deg);animation:stoneexch-rht-success-circle .3s cubic-bezier(.175,.885,.32,1.275) forwards;animation-delay:100ms}" +
      ".stoneexch-rht-success-icon:after{content:'';box-sizing:border-box;animation:stoneexch-rht-success-line .2s ease-out forwards;animation-delay:150ms;opacity:0;position:absolute;border-right:2px solid;border-bottom:2px solid;border-color:#fff;bottom:6px;left:6px;height:10px;width:6px}" +
      ".stoneexch-rht-message{display:flex;justify-content:center;margin:4px 10px;color:inherit;flex:1 1 auto;white-space:pre-line}";
    document.head.appendChild(style);
  }

  function showOriginalLoginSuccess(message) {
    var msg = String(message || "Password Updated Successfully !");
    installScrapedReactHotToastStyles();
    var old = document.getElementById("stoneexch-login-error-toast");
    if (old) old.remove();
    var oldOk = document.getElementById("stoneexch-login-success-toast");
    if (oldOk) oldOk.remove();
    var host = document.createElement("div");
    host.id = "stoneexch-login-success-toast";
    host.className = "stoneexch-rht-container";
    host.innerHTML =
      '<div class="stoneexch-rht-slot"><div class="stoneexch-rht-toast" role="status" aria-live="polite">' +
      '<div class="stoneexch-rht-icon-wrap"><div class="stoneexch-rht-spinner"></div>' +
      '<div class="stoneexch-rht-absolute"><div class="stoneexch-rht-success-icon"></div></div></div>' +
      '<div class="stoneexch-rht-message"></div></div></div>';
    host.querySelector(".stoneexch-rht-message").textContent = msg;
    document.body.appendChild(host);
    setTimeout(function () {
      if (host && host.parentNode) host.parentNode.removeChild(host);
    }, 3000);
  }

  function isLoggedOut() {
    try {
      if (window.__stoneexchIsLoggedOut) return window.__stoneexchIsLoggedOut();
      return sessionStorage.getItem("stoneexch_logged_out") === "1";
    } catch (e) {
      return false;
    }
  }

  function clearLoggedOutFlag() {
    try {
      if (window.__stoneexchClearLogoutIntent) {
        window.__stoneexchClearLogoutIntent();
      }
      if (window.__stoneexchClearLoggedOutFlag) {
        window.__stoneexchClearLoggedOutFlag();
        return;
      }
      sessionStorage.removeItem("stoneexch_logged_out");
      sessionStorage.removeItem("stoneexch_logout_epoch");
    } catch (e) {}
  }

  function decryptOuter(outer) {
    try {
      if (!outer || typeof outer !== "object") return outer;
      if (outer.status != null && outer.data && typeof outer.data === "object") {
        return outer;
      }
      var inner = outer.data;
      if (typeof inner === "string") {
        if (!window.CryptoJS) {
          return outer;
        }
        var bytes = CryptoJS.AES.decrypt(inner, API_KEY);
        var txt = bytes.toString(CryptoJS.enc.Utf8);
        if (!txt) return outer;
        inner = JSON.parse(txt);
      }
      if (inner && inner.status != null) return inner;
      if (inner && inner.token) return { status: 200, data: inner };
      return outer;
    } catch (e) {
      return outer;
    }
  }

  function parseLoginResponse(text) {
    var outer = {};
    try {
      outer = JSON.parse(text || "{}");
    } catch (e) {}
    var payload = decryptOuter(outer);
    if (loginPayloadData(payload)) return payload;
    if (window.CryptoJS && outer && typeof outer.data === "string") {
      try {
        var txt = CryptoJS.AES.decrypt(outer.data, API_KEY).toString(CryptoJS.enc.Utf8);
        if (txt) {
          var inner = JSON.parse(txt);
          if (inner && inner.token) return { status: inner.status || 200, data: inner };
          if (inner && inner.status != null) return inner;
        }
      } catch (e2) {}
    }
    return payload;
  }

  function loginPayloadData(payload) {
    payload = payload || {};
    var data = payload.data;
    if (typeof data === "string") return null;
    if (data && typeof data === "object" && data.token) return data;
    if (payload.token) return payload;
    return null;
  }

  function applySession(data) {
    var tok = data.token || "";
    var unameRaw = String(data.uname || "").trim();
    var unameLower = unameRaw.toLowerCase();
    var isDemo =
      unameLower === "demo" ||
      /^demo_/i.test(unameRaw) ||
      !!data.isDemoUser ||
      data.loginType === "demo" ||
      tok.indexOf("dst_") === 0 ||
      tok === "local-demo-token";
    // Password / user login token never becomes Demo in the SPA shell.
    if (tok.indexOf("tok_") === 0 || data.loginType === "user") {
      isDemo = false;
    }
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
    if (!isDemo && bal == null) {
      return false;
    }
    if (bal == null) bal = 1500;
    if (exp == null) exp = 0;
    var bcode = data.bcode || (bd && bd.bcode) || "INR";
    var balanceData = {
      bal: bal,
      exp: exp,
      bcode: bcode,
      isDemoUser: isDemo,
    };
    if (data.balanceData && typeof data.balanceData === "object") {
      balanceData = Object.assign({}, data.balanceData, balanceData);
    }
    if (isDemo) {
      balanceData.isDemoUser = true;
    } else {
      balanceData.isDemoUser = false;
    }
    var showBanner = !!data.ipop;
    var user = {
      token: tok,
      logedIn: true,
      rulesLogin: false,
      popUpLogin: showBanner,
      data: {
        uname: isDemo ? "Demo" : data.uname || "",
        bal: bal,
        exp: exp,
        balance: bal,
        exposure: exp,
        bcode: bcode,
        isDemoUser: isDemo,
        balanceData: balanceData,
      },
    };
    if (isDemo) {
      if (window.__stoneexchMarkDemoSession) window.__stoneexchMarkDemoSession();
    } else if (window.__stoneexchClearDemoSession) {
      window.__stoneexchClearDemoSession();
    }
    try {
      clearLoggedOutFlag();
      if (window.__stoneexchClearLogoutIntent) {
        window.__stoneexchClearLogoutIntent();
      }
      sessionStorage.removeItem(FIRST_LOGIN_PENDING_KEY);
      sessionStorage.setItem("stoneexch_login_epoch", String(Date.now()));
      if (!isDemo) {
        sessionStorage.setItem(
          "stoneexch_wallet_pin",
          JSON.stringify({
            bal: bal,
            exp: exp,
            uname: data.uname || "",
            id: Number(data.id || data.userId || data.uid || 0) || 0,
            ts: Date.now(),
          })
        );
      } else {
        sessionStorage.removeItem("stoneexch_wallet_pin");
      }
      if (window.__stoneexchStartLoginGrace) {
        window.__stoneexchStartLoginGrace();
      }
      if (window.__stoneexchMarkBrowserSession) {
        window.__stoneexchMarkBrowserSession();
      }
      sessionStorage.removeItem("stoneexch_after_login");
      if (showBanner) {
        sessionStorage.setItem("stoneexch_show_welcome_banner", "1");
      } else {
        sessionStorage.removeItem("stoneexch_show_welcome_banner");
      }
    } catch (e) {}
    // Hard replace persist/Redux/header so prior real user (e.g. abhi) cannot stick.
    try {
      if (window.__stoneexchForceAdoptSession) {
        window.__stoneexchForceAdoptSession(user);
      } else if (window.__mergePersistUser) {
        window.__mergePersistUser(user);
      } else {
        if (tok) localStorage.setItem("token", tok);
        localStorage.setItem(
          "persist:root",
          JSON.stringify({
            user: JSON.stringify(user),
            _persist: JSON.stringify({ version: -1, rehydrated: true }),
          })
        );
      }
    } catch (e) {}
    document.cookie = "local_auth=1; path=/; SameSite=Lax";
    if (tok) {
      document.cookie =
        "g_token=" + encodeURIComponent(tok) + "; path=/; SameSite=Lax";
    }
    return true;
  }

  function warmHomeAssets() {
    // no-op: avoid unused <link rel=preload> warnings (scripts already in <head>)
  }

  function pathBase(p) {
    return String(p || location.pathname || "/")
      .replace(/\/+$/, "") || "/";
  }

  /** Client-side route change like scraped SPA (React Router) — no document reload. */
  function spaNavigate(path) {
    path = path || HOME;
    if (pathBase() === pathBase(path)) return true;
    try {
      if (window.__stoneexchSpaNavigate && window.__stoneexchSpaNavigate(path)) {
        return true;
      }
    } catch (e0) {}
    try {
      if (window.__stoneexchMarkInternalNav) {
        window.__stoneexchMarkInternalNav();
      }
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

  var AUTH_BOUNCE_KEY = "stoneexch_login_bounce";
  var AUTH_LOOP_KEY = "stoneexch_auth_loop_count";
  var AUTH_LOOP_LOCK_KEY = "stoneexch_auth_loop_lock";
  var AUTH_BOUNCE_MS = 20000;
  var AUTH_LOOP_LOCK_MS = 45000;

  function isAuthLoopLocked() {
    try {
      var until = parseInt(sessionStorage.getItem(AUTH_LOOP_LOCK_KEY) || "0", 10);
      return !!(until && Date.now() < until);
    } catch (e) {
      return false;
    }
  }

  function markAuthBounce() {
    try {
      sessionStorage.setItem(AUTH_BOUNCE_KEY, String(Date.now()));
    } catch (e) {}
  }

  function noteAuthLoopHop() {
    try {
      var raw = sessionStorage.getItem(AUTH_LOOP_KEY) || "";
      var parts = raw.split(":");
      var count = parseInt(parts[0] || "0", 10) || 0;
      var ts = parseInt(parts[1] || "0", 10) || 0;
      if (!ts || Date.now() - ts > AUTH_BOUNCE_MS) {
        count = 0;
        ts = Date.now();
      }
      count += 1;
      sessionStorage.setItem(AUTH_LOOP_KEY, count + ":" + ts);
      if (count >= 2) {
        sessionStorage.setItem(AUTH_LOOP_LOCK_KEY, String(Date.now() + AUTH_LOOP_LOCK_MS));
        return true;
      }
    } catch (e) {}
    return false;
  }

  function clearStaleAuthForLoop() {
    try {
      sessionStorage.setItem("stoneexch_logged_out", "1");
      sessionStorage.removeItem(REDIRECT_KEY);
      sessionStorage.removeItem("stoneexch_after_login");
      localStorage.removeItem("token");
      localStorage.removeItem("persist:root");
      document.cookie = "g_token=; path=/; Max-Age=0; SameSite=Lax";
      document.cookie = "local_auth=0; path=/; Max-Age=0; SameSite=Lax";
    } catch (e) {}
  }

  function navigateHomeAfterLogin(data) {
    var isDemo =
      !!(
        data &&
        (data.isDemoUser ||
          String(data.uname || "").trim().toLowerCase() === "demo" ||
          /^demo_/i.test(String(data.uname || "").trim()) ||
          String(data.token || "").indexOf("dst_") === 0)
      );
    try {
      markAuthBounce();
      if (isDemo) {
        sessionStorage.setItem("stoneexch_demo_session", String(Date.now()));
      } else {
        sessionStorage.removeItem("stoneexch_demo_session");
        if (window.__stoneexchClearDemoSession) window.__stoneexchClearDemoSession();
      }
      sessionStorage.removeItem("stoneexch_logged_out");
      sessionStorage.removeItem(AUTH_LOOP_KEY);
      sessionStorage.removeItem(AUTH_LOOP_LOCK_KEY);
    } catch (e) {}
    // Soft SPA navigate (original site parity). Hard reload only if still on login.
    setTimeout(function () {
      spaNavigate(HOME);
      if (window.__syncLoginToRedux) window.__syncLoginToRedux();
      if (window.__forceHeaderSync) window.__forceHeaderSync();
      setTimeout(function () {
        var base = pathBase();
        if (base === "/login" || base === "/") {
          if (isAuthLoopLocked()) return;
          window.location.replace(HOME);
        }
      }, isDemo ? 600 : 900);
    }, isDemo ? 30 : 80);
  }

  function goHome(force) {
    var base = pathBase();
    if (!force && base === "/home") return;
    if (isAuthLoopLocked()) return;
    markAuthBounce();
    if (spaNavigate(HOME)) {
      setTimeout(function () {
        if (isAuthLoopLocked()) return;
        if (pathBase() === "/login" || pathBase() === "/") {
          window.location.replace(HOME);
        }
      }, 800);
      return;
    }
    window.location.replace(HOME);
  }

  function showLoginSuccess(message) {
    var msg = String(message || "Password Updated Successfully !");
    showOriginalLoginSuccess(msg);
  }

  function showFirstLoginChangeForm(oldPassword, token, uname) {
    var box = document.querySelector(".login-form");
    if (!box) return false;
    var form = box.querySelector("form");
    if (!form) return false;
    var pw = String(oldPassword || readFirstLoginPassword() || "");
    rememberFirstLoginAuth(token, uname, pw);
    var title = box.querySelector(".login-title");
    if (title) title.textContent = "Change Password";

    // Already our current+new layout — keep Current Password filled, never wipe New Password.
    if (
      form.getAttribute("data-stone-owned-chg") === "1" &&
      form.getAttribute("data-chg-layout") === "confirm-new"
    ) {
      var ownedLab = form.querySelector("label.form-label");
      if (ownedLab && /confirm\s*password/i.test(ownedLab.textContent || "")) {
        ownedLab.textContent = "Current Password:";
      }
      var existing = form.querySelector('[name="oldPassword"]');
      if (existing && pw) {
        try {
          existing.type = "password";
        } catch (eHid) {}
        existing.readOnly = true;
        existing.setAttribute("readonly", "readonly");
        existing.tabIndex = -1;
        if (existing.value !== pw) {
          existing.value = pw;
          try {
            existing.setAttribute("value", pw);
          } catch (e1) {}
        }
      }
      return true;
    }

    // Preserve new-password text if SPA remount forced a rebuild.
    var keepNew = "";
    try {
      var prevNew =
        form.querySelector('[name="newPassword"]') ||
        document.querySelector('.login-form [name="newPassword"]');
      if (prevNew && prevNew.value) keepNew = String(prevNew.value);
    } catch (eKeep) {}

    form.setAttribute("data-stone-owned-chg", "1");
    form.setAttribute("data-chg-layout", "confirm-new");
    try {
      form.classList.remove("login-chage-pass");
    } catch (eCls) {}
    form.innerHTML =
      '<div class="mb-3 position-relative">' +
      '<label class="form-label text-start w-100">Current Password:</label>' +
      '<input name="oldPassword" type="password" class="form-control" ' +
      'value="' +
      escapeHtmlAttr(pw) +
      '" autocomplete="off" readonly tabindex="-1" data-first-login-change data-confirm-locked="1">' +
      "</div>" +
      '<div class="mb-3 position-relative">' +
      '<label class="form-label text-start w-100">New Password:</label>' +
      '<input name="newPassword" type="password" class="form-control" ' +
      'placeholder="Enter New Password" value="' +
      escapeHtmlAttr(keepNew) +
      '" autocomplete="new-password" data-first-login-change>' +
      "</div>" +
      '<div class="d-grid">' +
      '<button type="button" class="btn btn-primary btn-block" data-first-login-submit>Change Password</button>' +
      "</div>";
    var oldInput = form.querySelector('[name="oldPassword"]');
    if (oldInput) {
      oldInput.value = pw;
      try {
        oldInput.setAttribute("value", pw);
      } catch (eV) {}
      oldInput.readOnly = true;
      oldInput.setAttribute("readonly", "readonly");
      oldInput.tabIndex = -1;
      function lockConfirm(ev) {
        try {
          if (ev && ev.preventDefault) ev.preventDefault();
        } catch (eL) {}
        oldInput.value = pw;
        return false;
      }
      oldInput.addEventListener("keydown", lockConfirm, true);
      oldInput.addEventListener("keypress", lockConfirm, true);
      oldInput.addEventListener("paste", lockConfirm, true);
      oldInput.addEventListener("cut", lockConfirm, true);
      oldInput.addEventListener("input", function () {
        oldInput.value = pw;
      }, true);
      oldInput.addEventListener("focus", function () {
        try {
          oldInput.blur();
        } catch (eB) {}
      });
    }
    var newInput = form.querySelector('[name="newPassword"]');
    if (newInput && keepNew) newInput.value = keepNew;
    form.__loginFormHooked = false;
    form.__firstLoginChange = true;
    form.__stonePwSubmitHooked = true;
    patchLoginAutocomplete(form);
    var submitBtn = form.querySelector("[data-first-login-submit]");
    if (!submitBtn) return true;
    submitBtn.addEventListener(
      "click",
      function (e) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (busy) return;
        var cur =
          (form.querySelector('[name="oldPassword"]') || {}).value ||
          readFirstLoginPassword() ||
          "";
        var np = (form.querySelector('[name="newPassword"]') || {}).value || "";
        submitBtn.disabled = true;
        submitOwnedPasswordUpdate({
          token: token || readFirstLoginToken(),
          current: cur,
          newPassword: np,
          uname: uname || readFirstLoginUname(),
          onDone: function () {
            submitBtn.disabled = false;
          },
        });
      },
      true
    );
    return true;
  }

  function handleLoginPayload(payload, passwordUsed) {
    var data = loginPayloadData(payload);
    if (
      data &&
      data.token &&
      needsPasswordChange(data) &&
      (payload.status === 200 ||
        payload.status === "200" ||
        payload.status == null)
    ) {
      holdFirstLoginSession(data.token, data.uname || "", passwordUsed);
      showFirstLoginChangeForm(passwordUsed || "", data.token, data.uname || "");
      return true;
    }
    if (
      data &&
      data.token &&
      data.login !== false &&
      (payload.status === 200 ||
        payload.status === "200" ||
        payload.status == null)
    ) {
      applySession(data);
      if (window.__syncLoginToRedux) {
        window.__syncLoginToRedux();
      }
      var isDemoSess =
        String(data.token || "").indexOf("dst_") === 0 ||
        data.token === "local-demo-token" ||
        data.loginType === "demo";
      if (String(data.token || "").indexOf("tok_") === 0) isDemoSess = false;
      if (isDemoSess) {
        if (window.__ensureDemoFlagInRedux) window.__ensureDemoFlagInRedux();
      } else if (window.__stoneexchClearDemoSession) {
        window.__stoneexchClearDemoSession();
      }
      if (window.__forceHeaderSync) {
        window.__forceHeaderSync();
      }
      if (window.__syncHeaderWallet) {
        window.__syncHeaderWallet();
      }
      if (data.ipop && window.__stoneexchShowWelcomeBanner) {
        window.__stoneexchShowWelcomeBanner();
      }
      if (window.__LOCAL_AUTH_POLL__) {
        window.__LOCAL_AUTH_POLL__();
      }
      // Re-apply after SPA hydrate races that can restore previous real user.
      setTimeout(function () {
        applySession(data);
        if (window.__syncLoginToRedux) window.__syncLoginToRedux();
        if (isDemoSess) {
          if (window.__ensureDemoFlagInRedux) window.__ensureDemoFlagInRedux();
        } else if (window.__stoneexchClearDemoSession) {
          window.__stoneexchClearDemoSession();
        }
        if (window.__syncHeaderWallet) window.__syncHeaderWallet();
      }, 150);
      setTimeout(function () {
        applySession(data);
        if (isDemoSess) {
          if (window.__ensureDemoFlagInRedux) window.__ensureDemoFlagInRedux();
        } else if (window.__stoneexchClearDemoSession) {
          window.__stoneexchClearDemoSession();
        }
        if (window.__forceHeaderSync) window.__forceHeaderSync();
        if (window.__syncHeaderWallet) window.__syncHeaderWallet();
      }, 600);
      navigateHomeAfterLogin(data);
      return true;
    }
    return false;
  }

  function whenCryptoReady(done) {
    if (window.CryptoJS) {
      done();
      return;
    }
    var n = 0;
    var t = setInterval(function () {
      n += 1;
      if (window.CryptoJS || n >= 40) {
        clearInterval(t);
        done();
      }
    }, 50);
  }

  function postDemoLogin() {
    return fetch("/api/front/demo-login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Stoneexch-Demo-Login": "1",
      },
      credentials: "same-origin",
      body: JSON.stringify({}),
    }).then(function (r) {
      return r.text().then(function (text) {
        return { ok: r.ok, status: r.status, text: text };
      });
    });
  }

  /** Drop prior real-user persist BEFORE demo API — otherwise SPA rehydrates old account. */
  function wipePriorSessionForDemo() {
    try {
      if (window.__stoneexchClearUserdataCache) {
        window.__stoneexchClearUserdataCache();
      }
      // Keep logout intent until demo succeeds — prevents real-user restore races.
      localStorage.removeItem("token");
      localStorage.removeItem("persist:root");
      sessionStorage.removeItem("stoneexch_wallet_pin");
      sessionStorage.removeItem("stoneexch_after_login");
      sessionStorage.removeItem(REDIRECT_KEY);
      sessionStorage.setItem("stoneexch_logged_out", "1");
      var _sec = location.protocol === "https:" ? "; Secure" : "";
      document.cookie = "g_token=; path=/; Max-Age=0; SameSite=Lax" + _sec;
      document.cookie = "local_auth=; path=/; Max-Age=0; SameSite=Lax" + _sec;
      document.cookie = "g_token=; path=/; Max-Age=0; SameSite=Lax";
      document.cookie = "local_auth=; path=/; Max-Age=0; SameSite=Lax";
    } catch (e) {}
  }

  function runDemoLogin(btn) {
    if (busy) return;
    busy = true;
    if (btn) btn.disabled = true;
    allowDemoLoginApi();
    wipePriorSessionForDemo();
    whenCryptoReady(function () {
      postDemoLogin()
        .then(function (res) {
          if (res.ok && handleLoginPayload(parseLoginResponse(res.text))) return true;
          // One silent retry — first click often races SPA / crypto / pool.
          return postDemoLogin().then(function (res2) {
            if (res2.ok && handleLoginPayload(parseLoginResponse(res2.text))) return true;
            var payload = parseLoginResponse(res2.text || res.text);
            showOriginalLoginError(
              (payload && payload.msg) ||
                (!window.CryptoJS
                  ? "Page still loading — try again"
                  : LOGIN_ERROR_TEXT)
            );
            return false;
          });
        })
        .catch(function () {
          showOriginalLoginError(LOGIN_ERROR_TEXT);
        })
        .finally(function () {
          revokeDemoLoginApi();
          busy = false;
          if (btn) btn.disabled = false;
        });
    });
  }

  function isDemoLoginButton(el) {
    if (!el || !el.textContent) return false;
    var label = el.textContent.replace(/\s+/g, " ").trim().toLowerCase();
    return (
      label === "demo login" ||
      label === "demo-login" ||
      label === "login with demo" ||
      /^demo\s+login$/.test(label)
    );
  }

  function hookDemoButtons() {
    // Own the click (capture) — SPA + slow demo-login made users mash 2–3 times.
    document.querySelectorAll("button, a, [role='button'], .btn, .btn-demo, .btn-home-login").forEach(function (el) {
      if (el.__demoHooked || !isDemoLoginButton(el)) return;
      el.__demoHooked = true;
      el.addEventListener(
        "click",
        function (ev) {
          try {
            ev.preventDefault();
            ev.stopImmediatePropagation();
          } catch (e0) {}
          allowDemoLoginApi();
          wipePriorSessionForDemo();
          runDemoLogin(el.tagName === "BUTTON" || el.classList.contains("btn") ? el : null);
        },
        true
      );
    });
  }

  function runPasswordLogin(username, password, btn) {
    if (busy) return;
    if (isLoggedOut()) clearLoggedOutFlag();
    try {
      if (window.__stoneexchClearLogoutIntent) {
        window.__stoneexchClearLogoutIntent();
      }
    } catch (e0) {}
    var user = (username || "").trim();
    var pass = password || "";
    if (!user || !pass) {
      showOriginalLoginError(LOGIN_ERROR_TEXT);
      return;
    }
    rememberFirstLoginPassword(pass);
    busy = true;
    if (btn) btn.disabled = true;
    fetch("/api/front/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ username: user, password: pass }),
    })
      .then(function (r) {
        return r.text().then(function (text) {
          return { ok: r.ok, status: r.status, text: text };
        });
      })
      .then(function (res) {
        var payload = parseLoginResponse(res.text);
        if (res.ok && handleLoginPayload(payload, pass)) return;
        if (
          res.ok &&
          payload &&
          (payload.status === 401 ||
            payload.status === "401" ||
            payload.status === 400 ||
            payload.status === "400")
        ) {
          showOriginalLoginError((payload && payload.msg) || LOGIN_ERROR_TEXT);
          return;
        }
        var data = loginPayloadData(payload);
        if (res.ok && data && data.token && needsPasswordChange(data)) {
          if (showFirstLoginChangeForm(pass, data.token, data.uname || user)) return;
        }
        if (res.ok && data && data.token) {
          if (handleLoginPayload(payload, pass)) return;
        }
        showOriginalLoginError(
          (payload && payload.msg) ||
            (!window.CryptoJS ? "Page still loading — try again" : LOGIN_ERROR_TEXT)
        );
      })
      .catch(function () {
        showOriginalLoginError(LOGIN_ERROR_TEXT);
      })
      .finally(function () {
        busy = false;
        if (btn) btn.disabled = false;
      });
  }

  function patchLoginAutocomplete(form) {
    form = form || document.querySelector(".login-form form");
    if (!form) return;
    var userInput =
      form.querySelector('[name="username"]') ||
      form.querySelector('[name="uname"]') ||
      form.querySelector('input[type="text"]');
    var passInput =
      form.querySelector('[name="password"]') ||
      form.querySelector('[name="pass"]') ||
      form.querySelector('input[type="password"]');
    if (userInput) {
      userInput.setAttribute("autocomplete", "username");
      if (!userInput.getAttribute("name")) userInput.setAttribute("name", "username");
    }
    if (passInput) {
      passInput.setAttribute("autocomplete", "current-password");
      if (!passInput.getAttribute("name")) passInput.setAttribute("name", "password");
    }
    form.querySelectorAll('input[name="newPassword"], input[name="newPasswordConfirm"]').forEach(function (el, idx) {
      el.setAttribute("autocomplete", idx === 0 ? "new-password" : "new-password");
    });
    var oldPw = form.querySelector('[name="oldPassword"]');
    if (oldPw) oldPw.setAttribute("autocomplete", "current-password");
  }

  function hookLoginForm() {
    // Let scraped SPA handle submit → callApi + React Router soft navigate to /home.
    var form = document.querySelector(".login-form form");
    if (!form) return;
    patchLoginAutocomplete(form);
    form.__loginFormHooked = true;
    try {
      form.removeAttribute("onsubmit");
    } catch (e) {}
    if (!form.__pwRememberHooked) {
      form.__pwRememberHooked = true;
      form.addEventListener(
        "submit",
        function () {
          var fields = readLoginFields(form);
          if (fields.password) rememberFirstLoginPassword(fields.password);
          else captureLoginPasswordFromDom();
        },
        true
      );
      var passInput =
        form.querySelector('[name="password"]') ||
        form.querySelector('[name="pass"]') ||
        form.querySelector('input[type="password"]');
      if (passInput) {
        var savePw = function () {
          if (passInput.value) rememberFirstLoginPassword(passInput.value);
        };
        passInput.addEventListener("input", savePw);
        passInput.addEventListener("change", savePw);
        passInput.addEventListener("blur", savePw);
      }
    }
  }

  function redirectIfAlreadyLoggedIn() {
    try {
      if (sessionStorage.getItem("stoneexch_logged_out") === "1") {
        try {
          localStorage.removeItem("token");
          localStorage.removeItem("persist:root");
        } catch (eWipe) {}
        return;
      }
    } catch (e) {}
    try {
      // Just logged out — never auto-bounce back as previous real user.
      var logoutEpoch = parseInt(sessionStorage.getItem("stoneexch_logout_epoch") || "0", 10);
      if (logoutEpoch && Date.now() - logoutEpoch < 300000) {
        try {
          localStorage.removeItem("token");
          localStorage.removeItem("persist:root");
        } catch (eWipe2) {}
        return;
      }
    } catch (eLo) {}
    try {
      if (sessionStorage.getItem(FIRST_LOGIN_PENDING_KEY) === "1") return;
    } catch (e) {}
    try {
      if (window.__stoneexchInLoginGrace && window.__stoneexchInLoginGrace()) return;
      if (isAuthLoopLocked()) {
        clearStaleAuthForLoop();
        return;
      }
      var bounce = parseInt(sessionStorage.getItem(AUTH_BOUNCE_KEY) || "0", 10);
      // Returned to /login after a recent auto /home kick = stale-session loop.
      // Clear auth and stay on login (old 4s cool-down was too short for full reloads).
      if (bounce && Date.now() - bounce < AUTH_BOUNCE_MS) {
        clearStaleAuthForLoop();
        try {
          sessionStorage.setItem(
            AUTH_LOOP_LOCK_KEY,
            String(Date.now() + AUTH_LOOP_LOCK_MS)
          );
        } catch (eLock) {}
        return;
      }
    } catch (e) {}
    try {
      var base = (location.pathname || "/").replace(/\/+$/, "") || "/";
      if (base !== "/login") return;
      var raw = localStorage.getItem("persist:root");
      if (!raw) return;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      var tok = user.token || localStorage.getItem("token") || "";
      if (!user.logedIn || !tok) return;
      if (isDemoPersistUser(user)) return;
      if (!isRealPersistUser(user)) return;
      markAuthBounce();
      goHome(true);
    } catch (e) {}
  }

  function removeLoginApkLinks() {
    // Never removeChild on React-owned nodes (causes NotFoundError removeChild).
    // Only drop our own injected duplicate if present.
    if (!/\/login\/?$/.test(String(location.pathname || ""))) return;
    document.querySelectorAll("[data-stoneexch-apk-link]").forEach(function (el) {
      try {
        if (el.parentNode) el.parentNode.removeChild(el);
      } catch (e) {}
    });
  }

  function installChangePasswordUiCss() {
    if (document.getElementById("stoneexch-chg-pw-css")) return;
    var style = document.createElement("style");
    style.id = "stoneexch-chg-pw-css";
    style.textContent =
      "form[data-chg-layout=\"confirm-new\"] [name=\"oldPassword\"]{" +
      "pointer-events:none;caret-color:transparent;background:#f3f3f3;}" +
      "form.login-chage-pass .row:has([name=\"newPasswordConfirm\"])," +
      "form.login-chage-pass [name=\"newPasswordConfirm\"]{" +
      "display:none!important;}";
    (document.head || document.documentElement).appendChild(style);
  }

  function isLoginPath() {
    return /\/login\/?$/.test(String(location.pathname || ""));
  }

  function findChangePasswordForm() {
    return (
      document.querySelector("form.login-chage-pass") ||
      document.querySelector('form[class*="login-chage-pass"]') ||
      (function () {
        var labels = document.querySelectorAll(".login-form label, .login-page label");
        for (var i = 0; i < labels.length; i++) {
          if (/current\s*password/i.test(labels[i].textContent || "")) {
            var f = labels[i].closest("form");
            if (f) return f;
          }
        }
        return null;
      })()
    );
  }

  function readChangeFormNewPassword(form) {
    if (!form) return "";
    var newInput =
      form.querySelector('[name="newPassword"]') ||
      form.querySelector('input[placeholder*="New Password" i]') ||
      form.querySelector('input[placeholder*="New" i]');
    return newInput && newInput.value != null ? String(newInput.value) : "";
  }

  function hookSpaChangePasswordSubmit(form) {
    if (!form || form.getAttribute("data-stone-owned-chg") === "1") return;
    if (form.__stonePwSubmitHooked) return;
    form.__stonePwSubmitHooked = true;

    function takeOver(e) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
      var np = readChangeFormNewPassword(form);
      var cur = readFirstLoginPassword();
      if (!cur) {
        var curInput =
          form.querySelector('[name="password"]') ||
          form.querySelector('[name="oldPassword"]');
        if (curInput && curInput.value) cur = String(curInput.value);
      }
      submitOwnedPasswordUpdate({
        token: readFirstLoginToken(),
        current: cur,
        newPassword: np,
        uname: readFirstLoginUname(),
      });
      return false;
    }

    form.addEventListener("submit", takeOver, true);
    form.querySelectorAll("button, input[type=submit]").forEach(function (btn) {
      if (btn.__stonePwClickHooked) return;
      btn.__stonePwClickHooked = true;
      btn.addEventListener(
        "click",
        function (e) {
          // SPA Change Password button
          var label = String(btn.textContent || btn.value || "");
          if (
            btn.type === "submit" ||
            /change\s*password|confirm|update|save/i.test(label)
          ) {
            takeOver(e);
          }
        },
        true
      );
    });
  }

  function fixChangePasswordLoginUi() {
    if (!isLoginPath()) return false;
    installChangePasswordUiCss();

    var pendingTok = readFirstLoginToken();
    var pendingPw = readFirstLoginPassword();
    var spaForm = findChangePasswordForm();
    var owned = document.querySelector('form[data-stone-owned-chg="1"]');

    // First-login pending: always own the Change Password UI so Current PW stays filled.
    if (pendingTok || spaForm) {
      if (owned) {
        showFirstLoginChangeForm(
          pendingPw,
          pendingTok || readFirstLoginToken(),
          readFirstLoginUname()
        );
        return true;
      }
      if (spaForm || pendingTok) {
        showFirstLoginChangeForm(
          pendingPw,
          pendingTok || readFirstLoginToken(),
          readFirstLoginUname()
        );
        return true;
      }
    }

    var form = spaForm;
    if (!form) return false;

    var title =
      document.querySelector(".login-page .login-title") ||
      document.querySelector(".login-form .login-title");
    if (title) {
      var t = String(title.textContent || "").replace(/\s+/g, " ").trim();
      if (/^login\b/i.test(t) || !/change\s*password/i.test(t)) {
        title.textContent = "Change Password";
      }
    }

    // Hide Confirm Password row (CSS + inline; keep input for SPA yup sync).
    var confirmInput = form.querySelector('[name="newPasswordConfirm"]');
    if (confirmInput) {
      var confirmRow =
        confirmInput.closest(".row") ||
        confirmInput.closest(".mb-4") ||
        confirmInput.closest(".mb-3") ||
        confirmInput.parentElement;
      if (confirmRow) {
        confirmRow.style.setProperty("display", "none", "important");
        confirmRow.setAttribute("data-stoneexch-hide-confirm", "1");
      }
      confirmInput.style.setProperty("display", "none", "important");
    }

    form.querySelectorAll("label").forEach(function (lab) {
      if (!/confirm\s*password/i.test(lab.textContent || "")) return;
      var row =
        lab.closest(".row") ||
        lab.closest(".mb-4") ||
        lab.closest(".mb-3") ||
        lab.parentElement;
      if (row) row.style.setProperty("display", "none", "important");
    });

    // Current/Old password: autofill + uneditable + HIDDEN (submit still uses value).
    var curInput = null;
    var curLabel = null;
    form.querySelectorAll("label").forEach(function (lab) {
      if (curInput) return;
      if (!/current\s*password/i.test(lab.textContent || "")) return;
      curLabel = lab;
      var wrap =
        lab.closest(".mb-3") ||
        lab.closest(".mb-4") ||
        lab.closest(".row") ||
        lab.closest(".position-relative") ||
        lab.parentElement;
      if (wrap) curInput = wrap.querySelector("input");
    });
    if (!curInput) {
      curInput =
        form.querySelector('[name="password"]') ||
        form.querySelector('[name="oldPassword"]') ||
        form.querySelector('input[placeholder*="Current" i]');
    }
    if (curInput) {
      var saved = readFirstLoginPassword();
      if (saved) {
        setNativeInputValue(curInput, saved);
        try {
          curInput.setAttribute("value", saved);
        } catch (eAttr) {}
      }
      try {
        curInput.setAttribute("type", "hidden");
        curInput.type = "hidden";
      } catch (eType) {}
      curInput.readOnly = true;
      curInput.setAttribute("readonly", "readonly");
      curInput.setAttribute("aria-hidden", "true");
      curInput.tabIndex = -1;
      var curRow =
        (curLabel &&
          (curLabel.closest(".mb-3") ||
            curLabel.closest(".mb-4") ||
            curLabel.closest(".row"))) ||
        curInput.closest(".mb-3") ||
        curInput.closest(".mb-4") ||
        curInput.closest(".row");
      if (curRow) {
        curRow.style.setProperty("display", "none", "important");
        curRow.setAttribute("data-stoneexch-hide-current", "1");
      }
      if (curLabel) curLabel.style.setProperty("display", "none", "important");
    }

    // Sync hidden confirm = new password for client validation.
    var newInput =
      form.querySelector('[name="newPassword"]') ||
      form.querySelector('input[placeholder*="New Password" i]');
    if (newInput && confirmInput && !newInput.__confirmSyncHooked) {
      newInput.__confirmSyncHooked = true;
      var syncConfirm = function () {
        setNativeInputValue(confirmInput, newInput.value || "");
      };
      newInput.addEventListener("input", syncConfirm);
      newInput.addEventListener("change", syncConfirm);
      syncConfirm();
    } else if (newInput && confirmInput) {
      setNativeInputValue(confirmInput, newInput.value || "");
    }

    hookSpaChangePasswordSubmit(form);
    return true;
  }

  function scheduleChangePasswordUiFix() {
    installChangePasswordUiCss();
    fixChangePasswordLoginUi();
    if (window.__stoneexchPwUiFixTimer) return;
    window.__stoneexchPwUiFixTimer = setInterval(function () {
      if (!isLoginPath()) {
        clearInterval(window.__stoneexchPwUiFixTimer);
        window.__stoneexchPwUiFixTimer = null;
        return;
      }
      fixChangePasswordLoginUi();
      try {
        hookLoginForm();
      } catch (e) {}
      // Keep Current Password filled (hidden) if SPA remount wiped it.
      try {
        var pending = readFirstLoginPassword();
        if (!pending) return;
        var cur =
          document.querySelector('form[data-stone-owned-chg="1"] [name="oldPassword"]') ||
          document.querySelector('form.login-chage-pass [name="password"]') ||
          document.querySelector('form.login-chage-pass [name="oldPassword"]');
        if (cur && String(cur.value || "") !== pending) {
          try {
            cur.type = "password";
          } catch (eT) {}
          setNativeInputValue(cur, pending);
          cur.readOnly = true;
        }
      } catch (eKeep) {}
    }, 250);
  }

  function onFirstLoginDetected(data) {
    if (!data || !data.token || !needsPasswordChange(data)) return;
    captureLoginPasswordFromDom();
    holdFirstLoginSession(
      data.token,
      data.uname || data.username || "",
      readFirstLoginPassword()
    );
    scheduleChangePasswordUiFix();
    function paint() {
      showFirstLoginChangeForm(
        readFirstLoginPassword(),
        data.token,
        data.uname || data.username || readFirstLoginUname() || ""
      );
      fixChangePasswordLoginUi();
    }
    paint();
    setTimeout(paint, 50);
    setTimeout(paint, 150);
    setTimeout(paint, 400);
    setTimeout(paint, 900);
    setTimeout(paint, 1800);
  }

  function hookLoginFetchForChangePassword() {
    if (window.__stoneexchPwFetchHooked) return;
    window.__stoneexchPwFetchHooked = true;

    function handleLoginResponseText(text) {
      try {
        var payload = parseLoginResponse(text);
        var data = loginPayloadData(payload);
        onFirstLoginDetected(data);
      } catch (e) {}
    }

    var nativeFetch = window.fetch;
    if (typeof nativeFetch === "function") {
      window.fetch = function (input, init) {
        var url = "";
        try {
          url = typeof input === "string" ? input : input && input.url ? input.url : "";
        } catch (e0) {}
        var isLoginApi = isLoginApiUrl(url);
        if (isLoginApi) {
          captureLoginPasswordFromDom();
          if (init && init.body) capturePasswordFromRequestBody(init.body);
        }
        return nativeFetch.apply(this, arguments).then(function (res) {
          if (!isLoginApi) return res;
          try {
            res.clone().text().then(handleLoginResponseText);
          } catch (e3) {}
          return res;
        });
      };
    }

    // SPA login uses axios → XHR, not fetch. Decrypt request body for password.
    if (!window.__stoneexchPwXhrHooked) {
      window.__stoneexchPwXhrHooked = true;
      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        try {
          this.__stonePwUrl = String(url || "");
        } catch (e) {
          this.__stonePwUrl = "";
        }
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function (body) {
        var url = this.__stonePwUrl || "";
        var isLoginApi = isLoginApiUrl(url);
        if (isLoginApi) {
          captureLoginPasswordFromDom();
          try {
            capturePasswordFromRequestBody(body);
          } catch (eCap) {}
          this.addEventListener(
            "load",
            function () {
              try {
                if (this.status >= 200 && this.status < 300) {
                  handleLoginResponseText(this.responseText || "");
                }
              } catch (eLoad) {}
            },
            true
          );
        }
        return origSend.apply(this, arguments);
      };
    }
  }

  function init() {
    warmHomeAssets();
    installLoginPasswordCapture();
    try {
      var changedMsg = sessionStorage.getItem(PW_CHANGED_MSG_KEY);
      if (changedMsg) {
        sessionStorage.removeItem(PW_CHANGED_MSG_KEY);
        setTimeout(function () {
          showLoginSuccess(changedMsg);
        }, 300);
      }
    } catch (e) {}
    try {
      var prefill = sessionStorage.getItem("stoneexch_prefill_uname");
      if (prefill) {
        sessionStorage.removeItem("stoneexch_prefill_uname");
        setTimeout(function () {
          var form = document.querySelector(".login-form form");
          if (!form || findChangePasswordForm()) return;
          var userInput =
            form.querySelector('[name="username"]') ||
            form.querySelector('[name="uname"]') ||
            form.querySelector('input[type="text"]');
          if (userInput) setNativeInputValue(userInput, prefill);
        }, 400);
      }
    } catch (ePrefill) {}
    try {
      var base = (location.pathname || "/").replace(/\/+$/, "") || "/";
      if (base === "/home") {
        sessionStorage.removeItem(REDIRECT_KEY);
      }
    } catch (e) {}
    redirectIfAlreadyLoggedIn();
    if (isLoggedOut()) {
      revokeDemoLoginApi();
      try {
        var raw = localStorage.getItem("persist:root");
        if (raw) {
          var user = JSON.parse(JSON.parse(raw).user || "{}");
          if (isDemoPersistUser(user)) {
            localStorage.removeItem("token");
            localStorage.removeItem("persist:root");
            document.cookie = "g_token=; path=/; Max-Age=0; SameSite=Lax";
            document.cookie = "local_auth=0; path=/; SameSite=Lax; Max-Age=0";
          }
        }
      } catch (e) {}
    }
    hookLoginForm();
    hookDemoButtons();
    hookLoginFetchForChangePassword();
    removeLoginApkLinks();
    scheduleChangePasswordUiFix();
    // No MutationObserver — full-tree watchers lag the SPA. One delayed cleanup is enough.
    setTimeout(removeLoginApkLinks, 1200);
  }

  window.__stoneexchGoHome = goHome;

  // Install capture hooks immediately (don't wait for DOMContentLoaded).
  try {
    hookCryptoEncryptForLoginPassword();
    installLoginPasswordCapture();
    hookLoginFetchForChangePassword();
  } catch (eEarly) {}

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
