/**
 * User-side support chat floater — opens dedicated /support page.
 * WhatsApp floater stays untouched.
 */
(function () {
  "use strict";
  if (window.__SUPPORT_CHAT_WIDGET__) return;
  window.__SUPPORT_CHAT_WIDGET__ = true;

  var BTN_ID = "winjet-support-chat-btn";
  var STYLE_ID = "winjet-support-chat-style";
  var BADGE_ID = "winjet-support-chat-badge";
  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var SUPPORT_PATH = "/support";

  function hideOnPath() {
    var p = String(location.pathname || "");
    return (
      /^\/admin/i.test(p) ||
      /^\/staff/i.test(p) ||
      /^\/owner/i.test(p) ||
      /^\/support\/?$/i.test(p)
    );
  }

  function readToken() {
    try {
      var tok =
        localStorage.getItem("token") ||
        localStorage.getItem("g_token") ||
        sessionStorage.getItem("g_token") ||
        "";
      if (tok) return String(tok);
      var persist = localStorage.getItem("persist:root");
      if (persist) {
        var root = JSON.parse(persist);
        var userRaw = root && root.user;
        var user = typeof userRaw === "string" ? JSON.parse(userRaw) : userRaw;
        if (user && user.token) return String(user.token);
      }
    } catch (e) {}
    return "";
  }

  function unwrapApiPayload(j) {
    if (!j || typeof j !== "object") return j || {};
    if (typeof j.status !== "undefined") return j;
    var enc = j.data;
    if (typeof enc === "string" && enc.indexOf("U2FsdGVkX1") === 0 && window.CryptoJS) {
      try {
        var plain = CryptoJS.AES.decrypt(enc, API_KEY).toString(CryptoJS.enc.Utf8);
        if (plain) return JSON.parse(plain);
      } catch (e) {}
    }
    return j;
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      "#" +
      BTN_ID +
      "{position:fixed;left:18px;bottom:22px;z-index:2147482990;" +
      "width:60px;height:60px;padding:0;border:0;border-radius:50%;" +
      "cursor:pointer;background:transparent;box-shadow:0 8px 24px rgba(0,0,0,.28);" +
      "display:flex;align-items:center;justify-content:center;overflow:visible;" +
      "text-decoration:none}" +
      "#" +
      BTN_ID +
      ":hover{transform:scale(1.06)}" +
      "#" +
      BTN_ID +
      " img{width:60px;height:60px;display:block;border-radius:50%;object-fit:cover;" +
      "pointer-events:none}" +
      "#" +
      BADGE_ID +
      "{position:absolute;top:-2px;right:-2px;min-width:18px;height:18px;" +
      "padding:0 5px;border-radius:999px;background:#e53935;color:#fff;" +
      "font:700 11px/18px system-ui,sans-serif;display:none}" +
      "@media (max-width:768px){#" +
      BTN_ID +
      "{left:12px;bottom:18px;width:54px;height:54px;touch-action:manipulation}#" +
      BTN_ID +
      " img{width:54px;height:54px}}";
    (document.head || document.documentElement).appendChild(s);
  }

  function setBadge(n) {
    var b = document.getElementById(BADGE_ID);
    if (!b) return;
    var v = parseInt(n, 10) || 0;
    if (v > 0) {
      b.style.display = "block";
      b.textContent = v > 99 ? "99+" : String(v);
    } else {
      b.style.display = "none";
      b.textContent = "";
    }
  }

  function peekUnread() {
    var tok = readToken();
    var headers = { Accept: "application/json" };
    if (tok) headers.Authorization = "Bearer " + tok;
    fetch("/api/front/support-chat/thread", {
      method: "GET",
      headers: headers,
      credentials: "include",
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        j = unwrapApiPayload(j);
        if (j && j.status === 200 && j.data) setBadge(j.data.user_unread || 0);
      })
      .catch(function () {});
  }

  function mountBtn() {
    if (hideOnPath()) {
      var old = document.getElementById(BTN_ID);
      if (old && old.parentNode) old.parentNode.removeChild(old);
      return;
    }
    ensureStyle();
    if (document.getElementById(BTN_ID)) return;
    var a = document.createElement("a");
    a.id = BTN_ID;
    a.href = SUPPORT_PATH;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.title = "Chat with Support";
    a.setAttribute("aria-label", "Chat with Support");
    a.innerHTML =
      '<img src="/static/front/img/support-chat-icon.png?v=1" alt="Support Chat" width="60" height="60">' +
      '<span id="' +
      BADGE_ID +
      '"></span>';
    document.body.appendChild(a);
    peekUnread();
  }

  function boot() {
    mountBtn();
    setInterval(mountBtn, 4000);
    setInterval(function () {
      if (!hideOnPath() && document.getElementById(BTN_ID)) peekUnread();
    }, 15000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
