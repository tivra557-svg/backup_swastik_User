(function () {
  "use strict";
  if (window.__LOCAL_CASINO_IMAGES_FIX__) return;
  window.__LOCAL_CASINO_IMAGES_FIX__ = true;

  var PROXY_BASE = "/static/casino_icons/";
  var FAILED = new WeakSet();
  var RE =
    /https?:\/\/(?:dataobj|versionobj)\.ecoassetsservice\.com(?:\/v\d+)?\/(?:static\/)?(?:casino_icons|casino-icons)\/([^"')\s]+)/gi;
  var RE_THEME =
    /https?:\/\/sitethemedata\.com\/(?:casino_icons|casino-icons)\/([^"')\s]+)/gi;

  function normalizePath(path) {
    if (!path) return "";
    try {
      path = decodeURIComponent(path);
    } catch (_) {}
    path = path.replace(/^[\/]+/, "").split("?")[0].split("#")[0];
    while (path.indexOf("//") !== -1) {
      path = path.replace(/\/\//g, "/");
    }
    if (/^lc\/bc\//i.test(path)) {
      path = path.slice(3);
    }
    return PROXY_BASE + path;
  }

  function normalizeMalformedLocal(value) {
    return String(value || "").replace(
      /\/static\/casino[_-]icons(?!\/)([^"')\s]+)/gi,
      function (_match, tail) {
        tail = String(tail || "").replace(/^\/+/, "");
        if (!tail) return PROXY_BASE + "default.jpg";
        if (tail.indexOf("/") !== -1) return PROXY_BASE + tail;
        return PROXY_BASE + "lc/" + tail;
      }
    );
  }

  function rewriteValue(value) {
    if (!value || value.indexOf("casino") === -1) return value;
    return normalizeMalformedLocal(
      String(value)
        .replace(/\/static\/casino-icons\//gi, PROXY_BASE)
        .replace(/\/static\/casino_icons\/+/gi, PROXY_BASE)
        .replace(RE, function (_match, path) {
          return normalizePath(path);
        })
        .replace(RE_THEME, function (_match, path) {
          return normalizePath(path);
        })
        .replace(/\/static\/casino_icons\/lc\/+/gi, PROXY_BASE)
    );
  }

  function applyFallback(el) {
    if (!el || FAILED.has(el)) return;
    FAILED.add(el);
    el.onerror = null;
    el.removeAttribute("srcset");
    if (el.style) {
      el.style.backgroundImage = "none";
      el.style.visibility = "hidden";
    }
  }

  function rewriteElement(el) {
    if (!el || !el.getAttribute) return;
    var style = el.getAttribute("style");
    if (style && style.indexOf("casino") !== -1) {
      var next = rewriteValue(style);
      if (next !== style) el.setAttribute("style", next);
    }
    if (el.style && el.style.backgroundImage && el.style.backgroundImage.indexOf("casino") !== -1) {
      var bg = rewriteValue(el.style.backgroundImage);
      if (bg !== el.style.backgroundImage) el.style.backgroundImage = bg;
    }
    ["src", "data-src", "srcset"].forEach(function (name) {
      var val = el.getAttribute(name);
      if (val && val.indexOf("casino") !== -1) {
        var next = rewriteValue(val);
        if (next !== val) el.setAttribute(name, next);
      }
    });
    if (el.tagName === "IMG") {
      var src = el.getAttribute("src") || "";
      if (src.indexOf("casino_icons") !== -1 || src.indexOf("casino-icons") !== -1) {
        el.addEventListener(
          "error",
          function () {
            applyFallback(el);
          },
          { once: true, passive: true }
        );
      }
    }
  }

  function rewriteTree(root) {
    if (!root) return;
    rewriteElement(root);
    if (root.querySelectorAll) {
      root
        .querySelectorAll(
          '[style*="casino"], img[src*="casino"], [data-src*="casino"], [srcset*="casino"]'
        )
        .forEach(rewriteElement);
    }
  }

  document.addEventListener(
    "error",
    function (ev) {
      var t = ev.target;
      if (!t || t.tagName !== "IMG") return;
      var src = t.getAttribute("src") || t.src || "";
      if (src.indexOf("casino_icons") === -1 && src.indexOf("casino-icons") === -1) return;
      applyFallback(t);
    },
    true
  );

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      rewriteTree(document);
    });
  } else {
    rewriteTree(document);
  }

  new MutationObserver(function (mutations) {
    mutations.forEach(function (mutation) {
      if (mutation.type === "attributes") rewriteElement(mutation.target);
      mutation.addedNodes.forEach(function (node) {
        if (node.nodeType === 1) rewriteTree(node);
      });
    });
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["style", "src", "data-src", "srcset"],
  });
})();
