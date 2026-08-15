/**
 * /slot-list SoftAPI launch — open game iframe reliably without freezing the page.
 *
 * Audit findings (2026-08-07):
 * - POST /casino/launch returns 200 + URL, but SPA sets body overflow:hidden then
 *   often fails to mount .slot-iframe.show → page looks frozen (no scroll / no EXIT).
 * - Prior Node.prototype.removeChild monkey-patch + document-wide MutationObserver
 *   made React reconcile worse on this route.
 *
 * Strategy:
 *  1) Restore native removeChild immediately
 *  2) Intercept SoftAPI launch responses on /slot-list
 *  3) If SPA iframe missing shortly after success, open our own .slot-iframe
 *  4) Unlock body if overflow:hidden with no visible game iframe
 */
(function () {
  "use strict";
  if (window.__STONEEXCH_SLOT_LIST_LAUNCH_FIX__) return;
  window.__STONEEXCH_SLOT_LIST_LAUNCH_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var OWN_HOST_ID = "stoneexch-slot-launch-host";
  var lastTitle = "";
  var lastUrl = "";
  var opening = false;

  function onSlotList() {
    try {
      var path = (window.location.pathname || "").toLowerCase().replace(/\/+$/, "") || "/";
      return (
        path === "/slot-list" ||
        path.indexOf("/slot-list/") === 0 ||
        path === "/aviator-list" ||
        path.indexOf("/aviator-list/") === 0
      );
    } catch (e) {
      return false;
    }
  }

  function restoreNativeRemoveChild() {
    try {
      if (window.__STONEEXCH_TP_RMCHILD_ORIG__) {
        Node.prototype.removeChild = window.__STONEEXCH_TP_RMCHILD_ORIG__;
        try {
          delete window.__STONEEXCH_TP_RMCHILD_ORIG__;
        } catch (e0) {
          window.__STONEEXCH_TP_RMCHILD_ORIG__ = null;
        }
      }
    } catch (e1) {}
    try {
      var iframe = document.createElement("iframe");
      iframe.style.cssText = "display:none;width:0;height:0;border:0;";
      iframe.setAttribute("aria-hidden", "true");
      (document.body || document.documentElement).appendChild(iframe);
      var nativeFn = iframe.contentWindow.Node.prototype.removeChild;
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      if (typeof nativeFn === "function") {
        Node.prototype.removeChild = nativeFn;
      }
    } catch (e2) {}
  }

  function spaSlotOpen() {
    return !!document.querySelector(
      ".slot-iframe.show iframe[src], .fantasy-iframe.show iframe[src]"
    );
  }

  function unlockBody() {
    try {
      if (document.body) {
        document.body.style.overflow = "";
        document.body.style.removeProperty("overflow");
        document.body.classList.remove("stoneexch-slot-game-open");
      }
      document.documentElement.classList.remove("stoneexch-slot-game-open");
    } catch (e) {}
    // Hide SPA full-page loaders that can stick after a failed mount.
    try {
      var loaders = document.querySelectorAll(
        ".loader-overlay, .loading-overlay, .full-page-loader, .MuiBackdrop-root"
      );
      for (var i = 0; i < loaders.length; i++) {
        var el = loaders[i];
        if (el && el.style) el.style.display = "none";
      }
    } catch (e2) {}
  }

  function closeOwnHost() {
    var host = document.getElementById(OWN_HOST_ID);
    if (host && host.parentNode) host.parentNode.removeChild(host);
    lastUrl = "";
    unlockBody();
  }

  function openOwnIframe(title, url) {
    if (!url) return;
    restoreNativeRemoveChild();
    closeOwnHost();
    var host = document.createElement("div");
    host.id = OWN_HOST_ID;
    host.className = "slot-iframe show";
    host.innerHTML =
      '<div class="slot-header">' +
      '<div class="title"><h4></h4></div>' +
      '<div class="close-slot-frame">EXIT</div></div>' +
      '<iframe scrolling="yes" allow="fullscreen; autoplay; encrypted-media" ' +
      'style="width:100%;height:calc(100% - 37px);border:0;background:#000"></iframe>';
    host.querySelector("h4").textContent = title || "Game";
    host.querySelector("iframe").src = url;
    host.querySelector(".close-slot-frame").addEventListener("click", function () {
      closeOwnHost();
      try {
        if (typeof window.__STONEEXCH_SOFTAPI_SESSION_END__ === "function") {
          window.__STONEEXCH_SOFTAPI_SESSION_END__();
        } else if (typeof window.__LOCAL_AUTH_POLL__ === "function") {
          window.__LOCAL_AUTH_POLL__(true);
        }
      } catch (e) {}
    });
    document.body.appendChild(host);
    document.body.style.overflow = "hidden";
    document.body.classList.add("stoneexch-slot-game-open");
    try {
      window.scrollTo(0, 0);
    } catch (e2) {}
    // SoftAPI/aviator: paint site ID + Bal/Exp on EXIT chrome immediately.
    try {
      if (typeof window.__LOCAL_AUTH_POLL__ === "function") {
        window.__LOCAL_AUTH_POLL__(true);
      }
    } catch (e3) {}
  }

  function ensureGameOpen(title, url) {
    if (!url || opening) return;
    opening = true;
    lastTitle = title || lastTitle || "Game";
    lastUrl = url;
    // Give SPA a brief chance to mount its own iframe.
    setTimeout(function () {
      opening = false;
      if (spaSlotOpen()) return;
      openOwnIframe(lastTitle, lastUrl);
    }, 450);
    // Second chance — React sometimes mounts late / then unmounts.
    setTimeout(function () {
      if (spaSlotOpen()) return;
      if (!document.getElementById(OWN_HOST_ID) && lastUrl) {
        openOwnIframe(lastTitle, lastUrl);
      }
    }, 1200);
  }

  function decryptOuter(outer) {
    try {
      if (!outer || typeof outer !== "object") return null;
      var inner = outer.data;
      if (inner && typeof inner === "object") return inner;
      if (typeof inner === "string" && inner.indexOf("U2FsdGVkX1") === 0 && window.CryptoJS) {
        var bytes = CryptoJS.AES.decrypt(inner, API_KEY);
        var text = bytes.toString(CryptoJS.enc.Utf8);
        if (!text) return null;
        return JSON.parse(text);
      }
      if (outer.status != null) return outer;
      return null;
    } catch (e) {
      return null;
    }
  }

  function extractLaunchUrl(inner) {
    if (!inner) return "";
    if (typeof inner.data === "string" && /^https?:\/\//i.test(inner.data)) {
      return inner.data;
    }
    if (inner.data && typeof inner.data.url === "string") return inner.data.url;
    if (typeof inner.url === "string") return inner.url;
    return "";
  }

  function handleLaunchPayload(inner, titleHint) {
    if (!inner || Number(inner.status) !== 200) return;
    var url = extractLaunchUrl(inner);
    if (!url) return;
    ensureGameOpen(titleHint || lastTitle || "Game", url);
  }

  function rememberTitleFromClick(e) {
    if (!onSlotList()) return;
    var item = e.target && e.target.closest ? e.target.closest(".casino-list-item") : null;
    if (!item) return;
    var t =
      (item.getAttribute("title") ||
        item.getAttribute("data-gname") ||
        (item.querySelector(".casino-list-item-name, .game-name, h4, p") || {}).textContent ||
        "") + "";
    t = t.replace(/\s+/g, " ").trim();
    if (t && t.length < 80) lastTitle = t;
  }

  document.addEventListener("click", rememberTitleFromClick, true);

  function hookFetch() {
    var orig = window.fetch;
    if (!orig || orig.__stoneexchSlotLaunchHooked) return;
    function wrapped(input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      var p = orig.apply(this, arguments);
      if (!/\/api\/front\/casino\/launch\b/i.test(String(url || ""))) return p;
      return p.then(function (resp) {
        try {
          var clone = resp.clone();
          clone
            .json()
            .then(function (outer) {
              if (!onSlotList()) return;
              handleLaunchPayload(decryptOuter(outer) || outer, lastTitle);
            })
            .catch(function () {});
        } catch (e) {}
        return resp;
      });
    }
    wrapped.__stoneexchSlotLaunchHooked = true;
    window.fetch = wrapped;
  }
  hookFetch();

  try {
    var XO = XMLHttpRequest.prototype.open;
    var XS = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__stoneexchSlotLaunchUrl = String(url || "");
      return XO.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      var xhr = this;
      if (/\/api\/front\/casino\/launch\b/i.test(xhr.__stoneexchSlotLaunchUrl || "")) {
        xhr.addEventListener("load", function () {
          if (!onSlotList()) return;
          try {
            var outer = JSON.parse(xhr.responseText || "{}");
            handleLaunchPayload(decryptOuter(outer) || outer, lastTitle);
          } catch (e) {}
        });
      }
      return XS.apply(this, arguments);
    };
  } catch (eX) {}

  // Watchdog: never leave the page frozen with overflow:hidden and no game UI.
  var stuckSince = 0;
  setInterval(function () {
    restoreNativeRemoveChild();
    if (!document.body) return;
    var overflowHidden =
      String(document.body.style.overflow || "").indexOf("hidden") >= 0 ||
      document.body.classList.contains("stoneexch-slot-game-open");
    var hasGame =
      spaSlotOpen() || !!document.getElementById(OWN_HOST_ID);
    if (hasGame) {
      stuckSince = 0;
      return;
    }
    if (overflowHidden && onSlotList()) {
      if (!stuckSince) stuckSince = Date.now();
      // After 1.5s stuck with no iframe — unlock and open our host if we have URL.
      if (Date.now() - stuckSince > 1500) {
        if (lastUrl) openOwnIframe(lastTitle || "Game", lastUrl);
        else unlockBody();
        stuckSince = 0;
      }
    } else {
      stuckSince = 0;
    }
  }, 800);

  restoreNativeRemoveChild();
})();
