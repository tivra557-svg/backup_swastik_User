/**
 * /slot-list — hide scraped ghost provider chips (Amigo, EGT, …) that are not
 * on the SoftAPI account. SoftAPI providerlist only returns activated brands;
 * SSR HTML still ships the old /slot-list/<pid> nav until React hydrates.
 *
 * Do NOT scrub until SoftAPI providerlist returns a non-empty SoftAPI list —
 * early scrub + empty API was blanking the whole page.
 */
(function () {
  "use strict";
  if (window.__STONEEXCH_SLOT_PROVIDER_FIX__) return;
  window.__STONEEXCH_SLOT_PROVIDER_FIX__ = true;

  // SoftAPI slot-list brand_ids (must match softapi._SLOT_LIST_BRAND_IDS).
  var SOFTAPI_SLOT_PIDS = {
    49: 1, // JILI
    57: 1, // Spribe
    112: 1, // InOut
    140: 1, // MAC 88
    141: 1, // 9wickets
  };

  var allowedPids = Object.assign({}, SOFTAPI_SLOT_PIDS);
  var softApiProvidersReady = false;

  function onSlotList() {
    try {
      var path = (window.location.pathname || "").toLowerCase().replace(/\/+$/, "") || "/";
      return path === "/slot-list" || path.indexOf("/slot-list/") === 0;
    } catch (e) {
      return false;
    }
  }

  function parsePidFromHref(href) {
    var m = String(href || "").match(/\/slot-list\/(\d+)/i);
    return m ? parseInt(m[1], 10) : 0;
  }

  function rememberProviders(list) {
    if (!Array.isArray(list) || !list.length) return;
    var next = {};
    for (var i = 0; i < list.length; i++) {
      var row = list[i] || {};
      var pid = parseInt(row.pid != null ? row.pid : row.ctype, 10);
      if (pid > 0) next[pid] = 1;
    }
    if (Object.keys(next).length) {
      allowedPids = next;
      softApiProvidersReady = true;
    }
  }

  function scrubGhostNav() {
    if (!onSlotList() || !softApiProvidersReady) return;
    try {
      var links = document.querySelectorAll(
        'a[href*="/slot-list/"], .nav-item a[href*="slot-list"], .slot-header a[href*="slot-list"]'
      );
      for (var i = 0; i < links.length; i++) {
        var a = links[i];
        var href = a.getAttribute("href") || a.href || "";
        var pid = parsePidFromHref(href);
        if (!pid) continue;
        if (allowedPids[pid]) continue;
        var li = a.closest("li") || a.closest(".nav-item") || a.parentElement;
        if (li && li.parentNode) li.parentNode.removeChild(li);
        else if (a.parentNode) a.parentNode.removeChild(a);
      }
    } catch (e) {}
  }

  function decryptMaybe(outer) {
    try {
      if (!outer || typeof outer !== "object") return outer;
      var inner = outer.data;
      if (typeof inner === "string" && window.CryptoJS) {
        var key = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
        var bytes = window.CryptoJS.AES.decrypt(inner, key);
        inner = JSON.parse(bytes.toString(window.CryptoJS.enc.Utf8));
      }
      return inner && typeof inner === "object" ? inner : outer;
    } catch (e) {
      return outer;
    }
  }

  function isProviderlistUrl(url) {
    return String(url || "").indexOf("/api/front/casino/providerlist") !== -1;
  }

  function filterProviderPayload(parsed) {
    var body = decryptMaybe(parsed);
    if (!body || typeof body !== "object") return parsed;
    var list = body.data;
    if (!Array.isArray(list)) return parsed;
    rememberProviders(list);
    // Drop any non-SoftAPI slot pids if a scraped fallback leaked through.
    var filtered = list.filter(function (row) {
      var pid = parseInt(row && (row.pid != null ? row.pid : row.ctype), 10);
      return !pid || !!SOFTAPI_SLOT_PIDS[pid] || !!allowedPids[pid];
    });
    // Prefer SoftAPI allow-list intersection when we know SoftAPI pids.
    filtered = filtered.filter(function (row) {
      var pid = parseInt(row && (row.pid != null ? row.pid : row.ctype), 10);
      return !!SOFTAPI_SLOT_PIDS[pid];
    });
    if (filtered.length) {
      body.data = filtered;
      rememberProviders(filtered);
      scrubGhostNav();
    }
    return body === parsed ? parsed : Object.assign({}, parsed, body.data !== undefined ? { data: body.data } : body);
  }

  if (window.fetch && !window.fetch.__stoneexchSlotProviderFix) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      var p = origFetch.apply(this, arguments);
      if (!isProviderlistUrl(url) || !onSlotList()) return p;
      return p.then(function (res) {
        return res
          .clone()
          .json()
          .then(function (json) {
            filterProviderPayload(json);
            return res;
          })
          .catch(function () {
            return res;
          });
      });
    };
    window.fetch.__stoneexchSlotProviderFix = true;
  }

  if (!XMLHttpRequest.prototype.__stoneexchSlotProviderFix) {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__stoneexchSlotProvUrl = String(url || "");
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      var xhr = this;
      if (isProviderlistUrl(xhr.__stoneexchSlotProvUrl) && onSlotList()) {
        xhr.addEventListener("load", function () {
          try {
            var raw = xhr.responseText;
            if (!raw) return;
            filterProviderPayload(JSON.parse(raw));
          } catch (e) {}
        });
      }
      return origSend.apply(this, arguments);
    };
    XMLHttpRequest.prototype.__stoneexchSlotProviderFix = true;
  }

  setInterval(scrubGhostNav, 900);
})();
