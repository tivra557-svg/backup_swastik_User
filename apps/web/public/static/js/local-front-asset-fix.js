(function () {
  "use strict";
  if (window.__LOCAL_FRONT_ASSET_FIX__) return;
  window.__LOCAL_FRONT_ASSET_FIX__ = true;

  // CDN-not-working fallback: serve every versionobj/dataobj "/static/..." asset
  // (table-bg.jpg and other casino/front images, videoplayer, etc.) from our own
  // server, which proxies/caches it locally. casino_icons keep their own fix.
  var CDN_STATIC_RE =
    /https?:\/\/(?:versionobj|dataobj)\.ecoassetsservice\.com(?:\/v\d+)?\/static\//gi;

  function rewrite(value) {
    if (!value || typeof value !== "string") return value;
    if (value.indexOf("ecoassetsservice.com") === -1) return value;
    return value.replace(CDN_STATIC_RE, "/static/");
  }

  // 0) Network layer: fetch + XHR so canvas games that load images as blobs
  //    (or any request) also come from our own server instead of the CDN.
  try {
    if (window.fetch) {
      var origFetch = window.fetch;
      window.fetch = function (input, init) {
        try {
          if (typeof input === "string") {
            input = rewrite(input);
          } else if (input && input.url && input.url.indexOf("ecoassetsservice.com") !== -1) {
            input = new Request(rewrite(input.url), input);
          }
        } catch (_) {}
        return origFetch.call(this, input, init);
      };
    }
  } catch (_) {}
  try {
    var origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      if (typeof url === "string" && url.indexOf("ecoassetsservice.com") !== -1) {
        arguments[1] = rewrite(url);
      }
      return origOpen.apply(this, arguments);
    };
  } catch (_) {}

  // 1) Canvas / JS games that do `new Image(); img.src = cdnUrl`.
  try {
    var proto = window.HTMLImageElement && window.HTMLImageElement.prototype;
    var desc = proto && Object.getOwnPropertyDescriptor(proto, "src");
    if (desc && desc.set && desc.get) {
      Object.defineProperty(proto, "src", {
        configurable: true,
        enumerable: desc.enumerable,
        get: function () {
          return desc.get.call(this);
        },
        set: function (v) {
          desc.set.call(this, rewrite(v));
        },
      });
    }
  } catch (_) {}

  // 2) setAttribute on src/srcset/data-src/href for any element.
  try {
    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (
        typeof value === "string" &&
        value.indexOf("ecoassetsservice.com") !== -1 &&
        /^(src|srcset|data-src|xlink:href|href|style)$/i.test(name)
      ) {
        value = rewrite(value);
      }
      return origSetAttr.call(this, name, value);
    };
  } catch (_) {}

  function fixEl(el) {
    if (!el || !el.getAttribute) return;
    ["src", "srcset", "data-src", "href"].forEach(function (name) {
      var v = el.getAttribute && el.getAttribute(name);
      if (v && v.indexOf("ecoassetsservice.com") !== -1) {
        var n = rewrite(v);
        if (n !== v) el.setAttribute(name, n);
      }
    });
    var style = el.getAttribute && el.getAttribute("style");
    if (style && style.indexOf("ecoassetsservice.com") !== -1) {
      var ns = rewrite(style);
      if (ns !== style) el.setAttribute("style", ns);
    }
    if (
      el.style &&
      el.style.backgroundImage &&
      el.style.backgroundImage.indexOf("ecoassetsservice.com") !== -1
    ) {
      el.style.backgroundImage = rewrite(el.style.backgroundImage);
    }
  }

  function fixTree(root) {
    if (!root) return;
    fixEl(root);
    if (root.querySelectorAll) {
      root
        .querySelectorAll(
          '[src*="ecoassetsservice"], [srcset*="ecoassetsservice"], [data-src*="ecoassetsservice"], [href*="ecoassetsservice"], [style*="ecoassetsservice"]'
        )
        .forEach(fixEl);
    }
  }

  // 3) Last-resort: on image load error pointing at the CDN, retry from local.
  document.addEventListener(
    "error",
    function (ev) {
      var t = ev.target;
      if (!t || t.tagName !== "IMG") return;
      var src = t.getAttribute("src") || t.src || "";
      if (src.indexOf("ecoassetsservice.com") === -1) return;
      if (src.indexOf("/static/") === -1) return;
      var next = rewrite(src);
      if (next !== src) t.setAttribute("src", next);
    },
    true
  );

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      fixTree(document);
    });
  } else {
    fixTree(document);
  }

  new MutationObserver(function (mutations) {
    mutations.forEach(function (m) {
      if (m.type === "attributes") {
        fixEl(m.target);
        return;
      }
      m.addedNodes.forEach(function (n) {
        if (n.nodeType === 1) fixTree(n);
      });
    });
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src", "srcset", "data-src", "href", "style"],
  });
})();
