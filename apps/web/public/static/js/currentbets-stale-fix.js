/**
 * Clear ghost Current Bets / My Market when API says empty.
 * TEST001 showed stale markets that were not in DB — Redux kept old rows.
 */
(function () {
  "use strict";
  if (window.__CURRENTBETS_STALE_FIX__) return;
  window.__CURRENTBETS_STALE_FIX__ = true;

  function isCurrentBetsUrl(url) {
    try {
      var u = String(url || "");
      return /\/api\/front\/currentbets\b/i.test(u) || /currentbets/i.test(u);
    } catch (e) {
      return false;
    }
  }

  function isMarketAnalysisUrl(url) {
    try {
      var u = String(url || "");
      return /\/api\/front\/marketanalysis\b/i.test(u) || /marketanalysis/i.test(u);
    } catch (e) {
      return false;
    }
  }

  function payloadEmpty(data) {
    if (!data || typeof data !== "object") return true;
    if (data.success === false && Number(data.status) === 300) return true;
    var d = data.data;
    if (d == null) return true;
    if (Array.isArray(d) && d.length === 0) return true;
    if (typeof d === "object") {
      if (Array.isArray(d.t1) && d.t1.length === 0) return true;
      if (Array.isArray(d) && d.length === 0) return true;
    }
    return false;
  }

  function clearGhostUi() {
    try {
      window.dispatchEvent(new Event("stoneexch:refresh-current-bets"));
      window.dispatchEvent(new Event("stoneexch:refresh-userdata"));
    } catch (e) {}
    try {
      var store =
        window.__STONEEXCH_STORE__ ||
        window.store ||
        (window.__NEXT_DATA__ && window.__NEXT_DATA__.store);
      if (store && typeof store.dispatch === "function") {
        store.dispatch({ type: "setCurrentBets", payload: [] });
        store.dispatch({ type: "setMarketAnalysis", payload: { t1: [] } });
      }
    } catch (e) {}
  }

  function handleBody(url, text) {
    if (!isCurrentBetsUrl(url) && !isMarketAnalysisUrl(url)) return;
    try {
      var raw = text;
      // may be encrypted wrapper — try parse JSON first
      var j = typeof raw === "string" ? JSON.parse(raw) : raw;
      // encrypted api_response often {data: "..."} — leave if not plain
      if (j && typeof j.data === "string" && j.data.length > 20 && !j.msg) return;
      if (payloadEmpty(j)) clearGhostUi();
    } catch (e) {}
  }

  // XHR hook
  try {
    var XO = XMLHttpRequest.prototype.open;
    var XS = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__cb_url = url;
      return XO.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      var xhr = this;
      xhr.addEventListener("load", function () {
        try {
          handleBody(xhr.__cb_url, xhr.responseText);
        } catch (e) {}
      });
      return XS.apply(this, arguments);
    };
  } catch (e) {}

  // fetch hook
  try {
    var ofetch = window.fetch;
    if (typeof ofetch === "function") {
      window.fetch = function (input, init) {
        var url = typeof input === "string" ? input : (input && input.url) || "";
        return ofetch.apply(this, arguments).then(function (resp) {
          try {
            if (isCurrentBetsUrl(url) || isMarketAnalysisUrl(url)) {
              var clone = resp.clone();
              clone.text().then(function (t) {
                handleBody(url, t);
              });
            }
          } catch (e) {}
          return resp;
        });
      };
    }
  } catch (e) {}
})();
