/**
 * Full-page support chat at /support (no SPA encrypt wrapper on this page).
 */
(function () {
  "use strict";
  if (window.__SUPPORT_CHAT_PAGE__) return;
  window.__SUPPORT_CHAT_PAGE__ = true;

  var POLL_MS = 2500;
  var lastMsgId = 0;
  var pollTimer = null;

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

  function authHeaders() {
    var h = { "Content-Type": "application/json", Accept: "application/json" };
    var tok = readToken();
    if (tok) h.Authorization = "Bearer " + tok;
    return h;
  }

  function esc(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function api(path, opts) {
    opts = opts || {};
    return fetch("/api/front/support-chat/" + path, {
      method: opts.method || "GET",
      headers: authHeaders(),
      credentials: "include",
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }).then(function (r) {
      return r.json().then(function (j) {
        return { ok: r.ok, status: r.status, json: j || {} };
      });
    });
  }

  function appendMessages(list, reset) {
    var box = document.getElementById("msgs");
    if (!box) return;
    if (reset) box.innerHTML = "";
    (list || []).forEach(function (m) {
      var id = parseInt(m.id, 10) || 0;
      if (id && id <= lastMsgId && !reset) return;
      if (id > lastMsgId) lastMsgId = id;
      var div = document.createElement("div");
      div.className = "row " + (m.sender_role === "owner" ? "owner" : "user");
      div.innerHTML =
        esc(m.body) +
        '<span class="meta">' +
        esc(m.sender_role === "owner" ? "Support" : "You") +
        "</span>";
      box.appendChild(div);
    });
    box.scrollTop = box.scrollHeight;
  }

  function setErr(msg) {
    var el = document.getElementById("err");
    if (el) el.textContent = msg || "";
  }

  function showGate(html) {
    var box = document.getElementById("msgs");
    if (box) box.innerHTML = '<div class="gate">' + html + "</div>";
  }

  function markRead() {
    return api("read", { method: "POST", body: {} });
  }

  function loadThread() {
    return api("thread")
      .then(function (res) {
        var j = res.json || {};
        setErr("");
        if (j.status === 401) {
          showGate(
            "Login required to chat with support.<br>" +
              '<a href="/login">Go to Login</a>'
          );
          document.getElementById("send").disabled = true;
          document.getElementById("input").disabled = true;
          return null;
        }
        if (j.status !== 200) {
          showGate(esc(j.msg || "Failed to load chat"));
          return null;
        }
        var d = j.data || {};
        lastMsgId = 0;
        appendMessages(d.messages || [], true);
        if (!(d.messages || []).length) {
          showGate("Send a message to start chatting with support.");
          // keep empty but allow send — clear gate on first send via append
          var box = document.getElementById("msgs");
          if (box) box.innerHTML = "";
        }
        markRead();
        return d;
      })
      .catch(function () {
        showGate("Failed to load chat");
        return null;
      });
  }

  function poll() {
    if (!lastMsgId) {
      loadThread();
      return;
    }
    api("messages?after_id=" + lastMsgId)
      .then(function (res) {
        var j = res.json || {};
        if (j.status !== 200) return;
        var msgs = (j.data && j.data.messages) || [];
        if (msgs.length) {
          appendMessages(msgs, false);
          markRead();
        }
      })
      .catch(function () {});
  }

  function sendMessage() {
    var ta = document.getElementById("input");
    if (!ta || ta.disabled) return;
    var body = String(ta.value || "").trim();
    if (!body) return;
    setErr("");
    api("send", { method: "POST", body: { body: body } })
      .then(function (res) {
        var j = res.json || {};
        if (j.status === 401) {
          setErr("Login required");
          return;
        }
        if (j.status !== 200) {
          setErr(j.msg || "Send failed");
          return;
        }
        ta.value = "";
        var gate = document.querySelector("#msgs .gate");
        if (gate) document.getElementById("msgs").innerHTML = "";
        var m = j.data && j.data.message;
        if (m) appendMessages([m], false);
        else poll();
      })
      .catch(function () {
        setErr("Send failed");
      });
  }

  function boot() {
    document.getElementById("send").onclick = sendMessage;
    document.getElementById("input").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
    loadThread().then(function () {
      pollTimer = setInterval(poll, POLL_MS);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
