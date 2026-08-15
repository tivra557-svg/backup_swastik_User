/**
 * Force image/icon URLs onto the local download server (scraped_site/local).
 * Catches leftover CDN hosts the SPA still builds at runtime.
 * Keep this light — no long-lived full-tree MutationObserver (causes SPA lag).
 */
(function () {
  "use strict";
  if (window.__STONEEXCH_LOCAL_ASSETS__) return;
  window.__STONEEXCH_LOCAL_ASSETS__ = true;

  function rewriteUrl(u) {
    if (!u || typeof u !== "string") return u;
    // SPA joins "/static/casino_icons/" + "/slot/..." → double slash → 404 storm.
    u = u
      .replace(/\/static\/casino_icons\/+/gi, "/static/casino_icons/")
      .replace(/\/static\/casino-icons\/+/gi, "/static/casino-icons/")
      .replace(/\/casino_icons\/+/gi, "/casino_icons/")
      .replace(/\/casino-icons\/+/gi, "/casino-icons/");
    if (u.indexOf("://") < 0 && u.indexOf("//") !== 0) return u;
    return u
      .replace(/^https?:\/\/versionobj\.ecoassetsservice\.com\/v10[45]\/static\//i, "/static/")
      .replace(/^https?:\/\/versionobj\.ecoassetsservice\.com\/v10[45]\/casino-icons\//i, "/static/casino_icons/")
      .replace(/^https?:\/\/dataobj\.ecoassetsservice\.com\/casino[-_]icons\//i, "/static/casino_icons/")
      .replace(/^https?:\/\/sitethemedata\.com\/casino[-_]icons\//i, "/static/casino_icons/")
      .replace(/^https?:\/\/sitethemedata\.com\/sitethemes\/[^/]+\/front\/logo\.png(?:\?.*)?$/i, "/icons/images/01_logo.png")
      .replace(/^https?:\/\/sitethemedata\.com\/sitethemes\/[^/]+\/front\/theme\.css(?:\?.*)?$/i, "/static/theme/theme.css")
      .replace(/^https?:\/\/sitethemedata\.com\/sitethemes\/common5\/front\//i, "/static/front/")
      .replace(/^https?:\/\/sitethemedata\.com\/(?:auth_)?apk\//i, "/static/front/apk/")
      .replace(/^https?:\/\/sitethemedata\.com\/race_icons\//i, "/race_icons/")
      .replace(/^https?:\/\/sitethemedata\.com\/common\//i, "/common/")
      .replace(/^https?:\/\/dataobj\.ecoassetsservice\.com\//i, "/")
      .replace(/^https?:\/\/sitethemedata\.com\//i, "/")
      .replace(/^https?:\/\/cdn\.jsdelivr\.net\//i, "/assets/cdn.jsdelivr.net/")
      .replace(/^https?:\/\/cdnjs\.cloudflare\.com\//i, "/assets/cdnjs.cloudflare.com/")
      .replace(/^https?:\/\/code\.jquery\.com\//i, "/assets/code.jquery.com/");
  }

  function patchAttr(el, attr) {
    if (!el || !el.getAttribute) return;
    var cur = el.getAttribute(attr);
    if (!cur) return;
    var next = rewriteUrl(cur);
    if (next !== cur) el.setAttribute(attr, next);
  }

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("img[src],source[src],link[href],image[href],use[href]").forEach(function (el) {
      patchAttr(el, el.hasAttribute("src") ? "src" : "href");
      if (el.hasAttribute("srcset")) {
        var ss = el.getAttribute("srcset");
        if (ss) {
          var rewritten = ss
            .split(",")
            .map(function (part) {
              var bits = part.trim().split(/\s+/);
              if (bits[0]) bits[0] = rewriteUrl(bits[0]);
              return bits.join(" ");
            })
            .join(", ");
          if (rewritten !== ss) el.setAttribute("srcset", rewritten);
        }
      }
    });
  }

  try {
    var desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (desc && desc.set) {
      Object.defineProperty(HTMLImageElement.prototype, "src", {
        configurable: true,
        enumerable: desc.enumerable,
        get: desc.get,
        set: function (v) {
          desc.set.call(this, rewriteUrl(v));
        },
      });
    }
  } catch (_) {}

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      scan(document);
    });
  } else {
    scan(document);
  }

  // Short burst observer for SPA route paints — then disconnect.
  try {
    var obs = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === "childList") {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n && n.nodeType === 1) scan(n);
          }
        } else if (m.type === "attributes" && m.target) {
          patchAttr(m.target, m.attributeName === "href" ? "href" : "src");
        }
      }
    });
    obs.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "href", "srcset"],
    });
    setTimeout(function () {
      try {
        obs.disconnect();
      } catch (_) {}
    }, 15000);
  } catch (_) {}
})();
