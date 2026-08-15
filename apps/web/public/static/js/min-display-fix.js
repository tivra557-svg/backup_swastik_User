/**
 * Hardfix game-details Min: 100 (reference site shows Min: 100, not Min: 1).
 * Upstream min=100 with bratemin=100 renders as 1 — force min=100 and bratemin=1.
 */
(function () {
  "use strict";
  if (window.__MIN_DISPLAY_FIX__) return;
  window.__MIN_DISPLAY_FIX__ = true;

  var MIN = 100;
  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var BOOKMAKER_CASINO_GTYPES = {
    superover: 1,
    superover2: 1,
    superover3: 1,
    cricketv3: 1,
  };

  function isCricketBookmakerCasinoPage() {
    var p = String(window.location.pathname || "").toLowerCase();
    return /\/casino\/(superover3|superover2|superover|cricketv3)(\/|$)/.test(p);
  }

  function isCricketBookmakerGtype(url) {
    var m = String(url || "").match(/[?&]gtype=([^&]+)/i);
    if (m) {
      var g = decodeURIComponent(m[1]).replace(/\+/g, " ").toLowerCase().trim();
      return !!BOOKMAKER_CASINO_GTYPES[g];
    }
    return isCricketBookmakerCasinoPage();
  }

  function decryptOuter(outer) {
    try {
      if (!outer || typeof outer !== "object") return outer;
      var inner = outer.data;
      if (typeof inner === "string" && window.CryptoJS) {
        inner = JSON.parse(
          CryptoJS.AES.decrypt(inner, API_KEY).toString(CryptoJS.enc.Utf8)
        );
      }
      return inner;
    } catch (e) {
      return outer;
    }
  }

  function reencryptOuter(outer, body) {
    if (typeof outer.data === "string" && window.CryptoJS) {
      outer.data = CryptoJS.AES.encrypt(JSON.stringify(body), API_KEY).toString();
    } else {
      outer.data = body;
    }
    return JSON.stringify(outer);
  }

  function patchMarketMin(market) {
    if (!market || typeof market !== "object") return;
    var mn = market.min;
    if (mn == null || Number(mn) < MIN) {
      market.min = MIN;
    }
    var sections = market.section;
    if (!sections || !sections.length) return;
    for (var i = 0; i < sections.length; i++) {
      var sec = sections[i];
      if (!sec || typeof sec !== "object") continue;
      var sn = sec.min;
      if (sn == null || Number(sn) < MIN) {
        sec.min = MIN;
      }
    }
  }

  function patchGamedataBody(body) {
    if (!body || typeof body !== "object") return false;
    var data = body.data;
    var changed = false;
    if (Array.isArray(data)) {
      for (var i = 0; i < data.length; i++) {
        patchMarketMin(data[i]);
        changed = true;
      }
    } else if (data && typeof data === "object") {
      ["t1", "t2"].forEach(function (key) {
        var bucket = data[key];
        if (!Array.isArray(bucket)) return;
        for (var j = 0; j < bucket.length; j++) {
          patchMarketMin(bucket[j]);
          changed = true;
        }
      });
    }
    return changed;
  }

  function patchButtonlistBody(body) {
    if (!body || !body.data || !body.data.t2 || !body.data.t2.length) return false;
    if (body.data.t2[0].bratemin === 1) return false;
    body.data.t2[0].bratemin = 1;
    return true;
  }

  function patchApiUrl(url, responseText) {
    if (!url || !responseText) return null;
    var path = String(url);
    var isGame = path.indexOf("/api/front/gamedataPrivate") !== -1;
    var isBtnCs = path.indexOf("/api/front/buttonlistcs") !== -1;
    var isBtn =
      path.indexOf("/api/front/buttonlist") !== -1 && !isBtnCs;
    var isCasinoData2 = path.indexOf("/api/front/casino/data2") !== -1;
    if (isCasinoData2 && !isCricketBookmakerGtype(path)) return null;
    if (!isGame && !isBtn && !isBtnCs && !isCasinoData2) return null;
    try {
      var outer = JSON.parse(responseText);
      var body = decryptOuter(outer);
      var changed = false;
      if (isGame || isCasinoData2) changed = patchGamedataBody(body);
      if (isBtn || isBtnCs) changed = patchButtonlistBody(body) || changed;
      if (!changed) return null;
      return reencryptOuter(outer, body);
    } catch (e) {
      return null;
    }
  }

  function hijackXhr() {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__minFixUrl = String(url || "");
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      var xhr = this;
      var url = xhr.__minFixUrl || "";
      xhr.addEventListener(
        "load",
        function () {
          if (xhr.status !== 200) return;
          var patched = patchApiUrl(url, xhr.responseText);
          if (!patched) return;
          try {
            Object.defineProperty(xhr, "responseText", {
              configurable: true,
              get: function () {
                return patched;
              },
            });
          } catch (e) {}
        },
        false
      );
      return origSend.apply(this, arguments);
    };
  }

  function hijackFetch() {
    if (!window.fetch) return;
    var orig = window.fetch;
    window.fetch = function (input, init) {
      var url =
        typeof input === "string"
          ? input
          : input && input.url
            ? input.url
            : "";
      return orig.apply(this, arguments).then(function (res) {
        if (!res.ok || url.indexOf("/api/front/") === -1) return res;
        var isCasinoData2 = url.indexOf("/api/front/casino/data2") !== -1;
        var isBtnCs = url.indexOf("/api/front/buttonlistcs") !== -1;
        var isBtn =
          url.indexOf("/api/front/buttonlist") !== -1 && !isBtnCs;
        if (isCasinoData2 && !isCricketBookmakerGtype(url)) return res;
        if (
          url.indexOf("gamedataPrivate") === -1 &&
          !isBtn &&
          !isBtnCs &&
          !isCasinoData2
        ) {
          return res;
        }
        return res.clone().text().then(function (text) {
          var patched = patchApiUrl(url, text);
          if (!patched) return res;
          return new Response(patched, {
            status: res.status,
            statusText: res.statusText,
            headers: res.headers,
          });
        });
      });
    };
  }

  function fixMinDom(node) {
    var root = node || document.body;
    if (!root || !root.querySelectorAll) return;
    var spans = root.querySelectorAll(
      ".market-nation-name, .fancy-min-max, .market-nation-detail"
    );
    for (var i = 0; i < spans.length; i++) {
      var el = spans[i];
      if (!el || !el.childNodes) continue;
      var html = el.innerHTML;
      if (!html || html.indexOf("Min:") === -1) continue;
      if (/Min:\s*1(\s|&nbsp;|<|$)/i.test(html)) {
        el.innerHTML = html.replace(/Min:\s*1/gi, "Min: 100");
      } else if (
        isCricketBookmakerCasinoPage() &&
        /Min:\s*4(\s|&nbsp;|<|$)/i.test(html)
      ) {
        el.innerHTML = html.replace(/Min:\s*4/gi, "Min: 100");
      }
    }
  }

  function watchDom() {
    fixMinDom(document.body);
    if (!window.MutationObserver) {
      setInterval(function () {
        fixMinDom(document.body);
      }, 1500);
      return;
    }
    var pending = false;
    var obs = new MutationObserver(function () {
      if (pending) return;
      pending = true;
      requestAnimationFrame(function () {
        pending = false;
        fixMinDom(document.body);
      });
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  hijackXhr();
  hijackFetch();

  function boot() {
    watchDom();
    try {
      var store = null;
      var root = document.getElementById("root");
      if (root) {
        var key = Object.keys(root).find(function (k) {
          return k.indexOf("__reactFiber") === 0;
        });
        if (key) {
          for (var f = root[key]; f; f = f.return) {
            if (f.memoizedProps && f.memoizedProps.value && f.memoizedProps.value.store) {
              store = f.memoizedProps.value.store;
              break;
            }
          }
        }
      }
      if (store) {
        store.dispatch({ type: "other/setBrateMin", payload: { value: 1 } });
      }
    } catch (e) {}
  }

  if (document.body) {
    boot();
  } else {
    document.addEventListener("DOMContentLoaded", boot);
  }
})();
