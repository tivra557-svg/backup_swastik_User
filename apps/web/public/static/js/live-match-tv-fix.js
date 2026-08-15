/**
 * Live Match TV — ensure IP_ADDRESS + gettv never blocks on empty ip.
 * Stream itself is /sport-stream (sports-TV pack :8799) — allpanel parity.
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
    if (/^\d+\.\d+\.\d+\.\d+$/.test(ip) && ip !== "127.0.0.1" && ip !== "0.0.0.0") {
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

  // Patch gettv body: inject client IP when SPA omits it.
  try {
    var origFetch = window.fetch;
    if (origFetch && !window.__STONEEXCH_GETTV_IP_PATCH__) {
      window.__STONEEXCH_GETTV_IP_PATCH__ = true;
      window.fetch = function (input, init) {
        var url = typeof input === "string" ? input : (input && input.url) || "";
        if (String(url).indexOf("/api/front/gettv") !== -1 && init && init.body) {
          try {
            var ip = ensureIp();
            if (ip) {
              var body = init.body;
              if (typeof body === "string") {
                var parsed = JSON.parse(body);
                if (parsed && typeof parsed === "object" && !parsed.data) {
                  if (!parsed.ip) parsed.ip = ip;
                  init = Object.assign({}, init, {
                    body: JSON.stringify(parsed),
                  });
                }
              }
            }
          } catch (ePatch) {}
        }
        return origFetch.call(this, input, init);
      };
    }
  } catch (e6) {}
})();
