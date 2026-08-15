/**
 * Account-statement Result modal — fill Ip Address via X-Client-IP on audit APIs.
 * Does not touch casino/sports TV stream URLs (video-stream / mediaplayer / gettv).
 */
(function () {
  "use strict";
  if (window.__ACCOUNT_STATEMENT_IP_FIX__) return;
  window.__ACCOUNT_STATEMENT_IP_FIX__ = true;

  var CACHE_KEY = "auditClientAddr";
  var auditIp = "";

  function validIp(ip) {
    ip = String(ip || "").trim();
    if (!ip || ip === "null" || ip === "undefined") return "";
    if (ip === "127.0.0.1" || ip === "::1" || ip === "localhost") return "";
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip;
    if (ip.indexOf(":") >= 0) return ip;
    return "";
  }

  function setAuditIp(ip) {
    ip = validIp(ip);
    if (!ip) return;
    auditIp = ip;
    try {
      sessionStorage.setItem(CACHE_KEY, ip);
    } catch (e) {}
    try {
      localStorage.setItem(CACHE_KEY, ip);
    } catch (e2) {}
  }

  try {
    auditIp =
      validIp(sessionStorage.getItem(CACHE_KEY)) ||
      validIp(localStorage.getItem(CACHE_KEY)) ||
      validIp(window.IP_ADDRESS) ||
      "";
  } catch (e3) {
    auditIp = validIp(window.IP_ADDRESS) || "";
  }

  fetch("https://api.ipify.org?format=json")
    .then(function (r) {
      return r.json();
    })
    .then(function (j) {
      if (j && j.ip) setAuditIp(j.ip);
    })
    .catch(function () {});

  function needsAuditIp(url) {
    url = String(url || "");
    if (url.indexOf("/api/front/") === -1) return false;
    if (/video-stream|gettv|mediaplayer|newmediaplayer|launchother|nano-ws/i.test(url)) {
      return false;
    }
    return /accstatepopup|placebet|\/login\b|casinobet|casino\/place/i.test(url);
  }

  function mergeIpHeader(init) {
    init = init ? Object.assign({}, init) : {};
    var headers = init.headers;
    var out = {};
    if (headers && typeof headers.forEach === "function") {
      headers.forEach(function (v, k) {
        out[k] = v;
      });
    } else if (headers) {
      Object.keys(headers).forEach(function (k) {
        out[k] = headers[k];
      });
    }
    var has =
      out["X-Client-IP"] ||
      out["x-client-ip"] ||
      out["X-client-ip"];
    if (auditIp && !has) out["X-Client-IP"] = auditIp;
    init.headers = out;
    return init;
  }

  var origFetch = window.fetch;
  if (!origFetch) return;

  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : input && input.url ? input.url : "";
    if (needsAuditIp(url) && auditIp) {
      init = mergeIpHeader(init);
      if (typeof input !== "string" && typeof Request !== "undefined") {
        try {
          input = new Request(input, init);
          init = undefined;
        } catch (e4) {}
      }
    }
    return origFetch.call(this, input, init);
  };
})();
