/**
 * React bundle uses global IP_ADDRESS for gettv / newmediaplayer ?ip=...
 * Must be the *browser* public IP — never the AWS VPS egress.
 */
(function () {
  "use strict";
  if (window.__IP_ADDRESS_FIX__) return;
  window.__IP_ADDRESS_FIX__ = true;

  var BLOCKED = {
    "127.0.0.1": 1,
    "0.0.0.0": 1,
    "13.232.141.152": 1,
    "13.206.248.227": 1,
  };

  function validIp(ip) {
    if (!ip || ip === "null" || ip === "undefined") return false;
    if (BLOCKED[String(ip)]) return false;
    return /^\d+\.\d+\.\d+\.\d+$/.test(String(ip));
  }

  function setGlobalIp(ip) {
    if (!validIp(ip)) return;
    window.IP_ADDRESS = ip;
    try {
      IP_ADDRESS = ip;
    } catch (e) {}
    try {
      sessionStorage.setItem("clientAddr", ip);
    } catch (e2) {}
    try {
      // Drop poisoned VPS IP left by old mock/ipify.
      if (localStorage.getItem("clientAddr") && !validIp(localStorage.getItem("clientAddr"))) {
        localStorage.removeItem("clientAddr");
      }
    } catch (e3) {}
  }

  window.__stoneexchSetClientIp = setGlobalIp;

  function onLiveCasinoPage() {
    return (
      /^\/casino\/[a-z0-9]/i.test(location.pathname || "") &&
      !/^\/casino\/v/i.test(location.pathname || "")
    );
  }

  function casinoEgressIp() {
    var ip = String(window.__STONEEXCH_TV_EGRESS_IP__ || window.IP_ADDRESS || "");
    return validIp(ip) ? ip : "";
  }

  if (onLiveCasinoPage() && casinoEgressIp()) {
    setGlobalIp(casinoEgressIp());
  }

  try {
    var cached =
      sessionStorage.getItem("clientAddr") || localStorage.getItem("clientAddr");
    if (validIp(cached)) setGlobalIp(cached);
    else {
      try {
        sessionStorage.removeItem("clientAddr");
      } catch (e4) {}
      try {
        if (!validIp(localStorage.getItem("clientAddr"))) {
          localStorage.removeItem("clientAddr");
        }
      } catch (e5) {}
    }
  } catch (e6) {}

  function applyIp(ip) {
    if (!validIp(ip)) return false;
    if (onLiveCasinoPage() && casinoEgressIp()) return false;
    var prev = window.IP_ADDRESS;
    setGlobalIp(ip);
    if (ip !== prev) {
      window.dispatchEvent(
        new CustomEvent("stoneexch:client-ip", { detail: ip })
      );
    }
    return true;
  }

  // Same-origin mock (now returns X-Forwarded-For client IP), then public ipify.
  fetch("/mock/ipify?format=json")
    .then(function (r) {
      return r.json();
    })
    .then(function (j) {
      if (j && applyIp(j.ip)) return;
      return fetch("https://api.ipify.org?format=json")
        .then(function (r2) {
          return r2.json();
        })
        .then(function (j2) {
          if (j2) applyIp(j2.ip);
        });
    })
    .catch(function () {
      fetch("https://api.ipify.org?format=json")
        .then(function (r) {
          return r.json();
        })
        .then(function (j) {
          if (j) applyIp(j.ip);
        })
        .catch(function () {});
    });
})();
