/**
 * SoftAPI /slot-list + /aviator-list —
 * - Suppress SoftAPI "User is locked" toasts for real users
 * - Block Demo from launching SoftAPI / crash games (real accounts only)
 */
(function () {
  if (window.__STONEEXCH_SLOT_LOCK_POPUP_FIX__) return;
  window.__STONEEXCH_SLOT_LOCK_POPUP_FIX__ = true;

  var DEMO_BLOCK_MSG =
    "Sorry for inconvenience! USE Real ID to play all these games.";

  function onAviatorList() {
    try {
      var path = (window.location.pathname || "").toLowerCase().replace(/\/+$/, "") || "/";
      return path === "/aviator-list" || path.indexOf("/aviator-list/") === 0;
    } catch (e) {
      return false;
    }
  }

  function onSoftApiGameList() {
    try {
      var path = (window.location.pathname || "").toLowerCase().replace(/\/+$/, "") || "/";
      return (
        path === "/slot-list" ||
        path.indexOf("/slot-list/") === 0 ||
        onAviatorList()
      );
    } catch (e) {
      return false;
    }
  }

  function onSlotList() {
    return onSoftApiGameList();
  }

  function isDemoSession() {
    try {
      var tok = localStorage.getItem("token") || "";
      if (tok.indexOf("dst_") === 0 || tok === "local-demo-token") return true;
      var raw = localStorage.getItem("persist:root");
      if (!raw) return false;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      tok = String(user.token || tok || "");
      var data = user.data || {};
      return (
        tok.indexOf("dst_") === 0 ||
        tok === "local-demo-token" ||
        String(data.uname || "").trim().toLowerCase() === "demo" ||
        /^demo_/i.test(String(data.uname || "").trim()) ||
        !!data.isDemoUser ||
        !!(data.balanceData && data.balanceData.isDemoUser)
      );
    } catch (e) {
      return false;
    }
  }

  function isLaunchApi(url) {
    var u = String(url || "").toLowerCase();
    return (
      u.indexOf("/api/front/casino/launch") !== -1 ||
      u.indexOf("/casino/launchother") !== -1
    );
  }

  function isPlaceBetApi(url) {
    var u = String(url || "").toLowerCase();
    return (
      u.indexOf("/placebet") !== -1 ||
      u.indexOf("/repeatplacebet") !== -1
    );
  }

  function isDemoBlockedApi(url) {
    return isLaunchApi(url) || isPlaceBetApi(url);
  }

  function isLockMessage(msg) {
    var t = String(msg || "");
    return /user\s*is\s*locked|user\s*locked|account\s*is\s*locked|game\s*is\s*locked|locked\s*for\s*your\s*account|not\s*allowed\s*to\s*play\s*this\s*game|softapi account\/user locked|inactive account/i.test(
      t
    );
  }

  function installDemoToastStyles() {
    if (document.getElementById("stoneexch-rht-styles")) return;
    var style = document.createElement("style");
    style.id = "stoneexch-rht-styles";
    style.textContent =
      "@keyframes stoneexch-rht-enter{0%{transform:translate3d(0,-200%,0) scale(.6);opacity:.5}100%{transform:translate3d(0,0,0) scale(1);opacity:1}}" +
      "@keyframes stoneexch-rht-error-circle{from{transform:scale(0) rotate(45deg);opacity:0}to{transform:scale(1) rotate(45deg);opacity:1}}" +
      "@keyframes stoneexch-rht-error-line{from{transform:scale(0);opacity:0}to{transform:scale(1);opacity:1}}" +
      "@keyframes stoneexch-rht-error-line-before{from{transform:scale(0) rotate(90deg);opacity:0}to{transform:scale(1) rotate(90deg);opacity:1}}" +
      ".stoneexch-rht-container{position:fixed;z-index:9999;top:16px;left:16px;right:16px;bottom:16px;pointer-events:none}" +
      ".stoneexch-rht-slot{left:0;right:0;top:0;display:flex;position:absolute;justify-content:center}" +
      ".stoneexch-rht-toast{display:flex;align-items:center;background:#fff;color:#363636;line-height:1.3;box-shadow:0 3px 10px rgba(0,0,0,.1),0 3px 3px rgba(0,0,0,.05);max-width:350px;pointer-events:auto;padding:8px 10px;border-radius:8px;animation:stoneexch-rht-enter .35s cubic-bezier(.21,1.02,.73,1) forwards}" +
      ".stoneexch-rht-icon-wrap{position:relative;display:flex;justify-content:center;align-items:center;min-width:20px;min-height:20px}" +
      ".stoneexch-rht-error-icon{width:20px;height:20px;border-radius:10px;background:#ff4b4b;position:relative;transform:rotate(45deg);animation:stoneexch-rht-error-circle .3s cubic-bezier(.175,.885,.32,1.275) forwards}" +
      ".stoneexch-rht-error-icon:after,.stoneexch-rht-error-icon:before{content:'';position:absolute;border-radius:3px;background:#fff;bottom:9px;left:4px;height:2px;width:12px;animation:stoneexch-rht-error-line .15s ease-out forwards}" +
      ".stoneexch-rht-error-icon:before{animation:stoneexch-rht-error-line-before .15s ease-out forwards;transform:rotate(90deg)}" +
      ".stoneexch-rht-message{display:flex;justify-content:center;margin:4px 10px;color:inherit;flex:1 1 auto;white-space:pre-line}";
    (document.head || document.documentElement).appendChild(style);
  }

  function showDemoBlockToast() {
    try {
      installDemoToastStyles();
      var old = document.getElementById("stoneexch-demo-game-toast");
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var host = document.createElement("div");
      host.id = "stoneexch-demo-game-toast";
      host.className = "stoneexch-rht-container";
      host.innerHTML =
        '<div class="stoneexch-rht-slot"><div class="stoneexch-rht-toast" role="status" aria-live="polite">' +
        '<div class="stoneexch-rht-icon-wrap"><div class="stoneexch-rht-error-icon"></div></div>' +
        '<div class="stoneexch-rht-message"></div></div></div>';
      host.querySelector(".stoneexch-rht-message").textContent = DEMO_BLOCK_MSG;
      document.body.appendChild(host);
      setTimeout(function () {
        if (host && host.parentNode) host.parentNode.removeChild(host);
      }, 3500);
    } catch (e) {
      try {
        if (window.toast && typeof window.toast.error === "function") {
          window.toast.error(DEMO_BLOCK_MSG);
        }
      } catch (e2) {}
    }
  }

  function blockDemoAviatorClicks() {
    if (window.__STONEEXCH_AVIATOR_DEMO_CLICK__) return;
    window.__STONEEXCH_AVIATOR_DEMO_CLICK__ = true;
    document.addEventListener(
      "click",
      function (ev) {
        if (!onAviatorList() || !isDemoSession()) return;
        var t = ev.target;
        if (!t || !t.closest) return;
        if (t.closest(".fancy-info") || t.closest(".fa-info-circle")) return;
        var item = t.closest(".casino-list-item");
        if (!item) return;
        try {
          ev.preventDefault();
          ev.stopPropagation();
          if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        } catch (e0) {}
        showDemoBlockToast();
      },
      true
    );
  }

  function demoBlockedLaunchResponse() {
    return JSON.stringify({
      success: false,
      status: 400,
      msg: DEMO_BLOCK_MSG,
      data: null,
    });
  }

  function patchToast() {
    // react-hot-toast style used by SPA (Vg.Ay.error)
    try {
      var Ay = window.Vg && window.Vg.Ay;
      if (Ay && typeof Ay.error === "function" && !Ay.__slotLockPatched) {
        var orig = Ay.error.bind(Ay);
        Ay.error = function (msg) {
          if (onSlotList() && isLockMessage(msg) && !isDemoSession()) {
            console.warn("[slot-lock-fix] suppressed:", msg);
            return;
          }
          return orig.apply(Ay, arguments);
        };
        Ay.__slotLockPatched = true;
      }
    } catch (e) {}

    if (window.toast && typeof window.toast.error === "function" && !window.toast.__slotLockPatched) {
      var tOrig = window.toast.error.bind(window.toast);
      window.toast.error = function (msg) {
        if (onSlotList() && isLockMessage(msg) && !isDemoSession()) {
          console.warn("[slot-lock-fix] suppressed toast:", msg);
          return;
        }
        return tOrig.apply(window.toast, arguments);
      };
      window.toast.__slotLockPatched = true;
    }
  }

  // Clear slot locks so game-access-fix (if present) never blocks SoftAPI for real users.
  function clearSlotLocks() {
    if (isDemoSession()) return;
    try {
      window.__STONEEXCH_GAME_ACCESS__ = Object.assign(
        {},
        window.__STONEEXCH_GAME_ACCESS__ || {},
        { slots: true }
      );
      var locks = window.__STONEEXCH_GAME_LOCKS__;
      if (locks && typeof locks === "object") {
        locks.slots = [];
        window.__STONEEXCH_GAME_LOCKS__ = locks;
      }
    } catch (e) {}
  }

  // Remove lock toast DOM nodes if injected by game-access-fix.
  function scrubLockDom() {
    if (!onSlotList() || isDemoSession()) return;
    var host = document.getElementById("stoneexch-game-lock-toast");
    if (host && host.parentNode) host.parentNode.removeChild(host);
    try {
      var nodes = document.querySelectorAll(
        ".stoneexch-rht-message, .Toastify__toast-body, [class*='toast']"
      );
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el && isLockMessage(el.textContent || "")) {
          var root =
            el.closest(".stoneexch-rht-container") ||
            el.closest(".Toastify__toast") ||
            el.closest("[role='status']");
          if (root && root.parentNode) root.parentNode.removeChild(root);
        }
      }
    } catch (e) {}
  }

  // Demo must not open SoftAPI / aviator games — block launch API early.
  if (window.fetch && !window.fetch.__stoneexchSoftApiDemoGate) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      if (isDemoBlockedApi(url) && isDemoSession()) {
        showDemoBlockToast();
        return Promise.resolve(
          new Response(demoBlockedLaunchResponse(), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      return origFetch.apply(this, arguments);
    };
    window.fetch.__stoneexchSoftApiDemoGate = true;
  }

  if (!XMLHttpRequest.prototype.__stoneexchSoftApiDemoGate) {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__stoneexchSoftApiUrl = String(url || "");
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      var xhr = this;
      var url = xhr.__stoneexchSoftApiUrl || "";
      if (isDemoBlockedApi(url) && isDemoSession()) {
        showDemoBlockToast();
        Object.defineProperty(xhr, "status", { value: 200, configurable: true });
        Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
        Object.defineProperty(xhr, "responseText", {
          value: demoBlockedLaunchResponse(),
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
    XMLHttpRequest.prototype.__stoneexchSoftApiDemoGate = true;
  }

  clearSlotLocks();
  patchToast();
  blockDemoAviatorClicks();
  setInterval(function () {
    clearSlotLocks();
    patchToast();
    scrubLockDom();
  }, 800);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      clearSlotLocks();
      patchToast();
    });
  }
})();
