/**
 * Live Match — keep IP_ADDRESS set so gettv does not send blank/undefined ip.
 */
(function () {
  "use strict";
  if (window.__LIVE_MATCH_TV_FIX__) return;
  window.__LIVE_MATCH_TV_FIX__ = true;

  function ensureIp() {
    var ip = "";
    try {
      ip = String(window.IP_ADDRESS || "").trim();
    } catch (e) {}
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
      try {
        ip = String(
          sessionStorage.getItem("clientAddr") ||
            localStorage.getItem("clientAddr") ||
            ""
        ).trim();
      } catch (e2) {
        ip = "";
      }
    }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
      try {
        window.IP_ADDRESS = ip;
        IP_ADDRESS = ip;
      } catch (e3) {
        window.IP_ADDRESS = ip;
      }
      return ip;
    }
    try {
      window.IP_ADDRESS = window.IP_ADDRESS || "";
    } catch (e4) {}
    return "";
  }

  ensureIp();
  document.addEventListener(
    "click",
    function (ev) {
      try {
        var el = ev.target && ev.target.closest && ev.target.closest(".sidebar-title");
        if (!el) return;
        if (!/live\s*match/i.test(el.textContent || "")) return;
        ensureIp();
      } catch (e) {}
    },
    true
  );

  // Warm IP early (same as ip-address-fix, but do not wait).
  try {
    fetch("/mock/ipify?format=json", { cache: "no-store" })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (j && j.ip && /^\d+\.\d+\.\d+\.\d+$/.test(j.ip)) {
          window.IP_ADDRESS = j.ip;
          try {
            IP_ADDRESS = j.ip;
          } catch (e) {}
          try {
            sessionStorage.setItem("clientAddr", j.ip);
          } catch (e2) {}
        }
      })
      .catch(function () {});
  } catch (e5) {}
})();
