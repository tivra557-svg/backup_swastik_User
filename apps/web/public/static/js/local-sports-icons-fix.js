(function () {
  "use strict";
  if (window.__LOCAL_SPORTS_ICONS_FIX__) return;
  window.__LOCAL_SPORTS_ICONS_FIX__ = true;

  var LOCAL_IMG = "/static/front/img/";
  var MAP = {
    "ic_fancy.png": LOCAL_IMG + "ic_fancy.png",
    "ic_bm.png": LOCAL_IMG + "ic_bm.png",
    "ic_vir.png": LOCAL_IMG + "ic_vir.png",
  };
  var CDN_RE =
    /https?:\/\/versionobj\.ecoassetsservice\.com\/v\d+\/static\/front\/img\/(ic_fancy|ic_bm|ic_vir)\.png/gi;

  function localIconSrc(src) {
    if (!src || typeof src !== "string") return src;
    var next = src.replace(CDN_RE, function (_m, name) {
      return LOCAL_IMG + name.toLowerCase() + ".png";
    });
    Object.keys(MAP).forEach(function (file) {
      if (next.indexOf(file) !== -1 && next.indexOf(LOCAL_IMG) === -1) {
        next = MAP[file];
      }
    });
    return next;
  }

  function fixImg(el) {
    if (!el || el.tagName !== "IMG") return;
    var src = el.getAttribute("src");
    if (!src) return;
    var next = localIconSrc(src);
    if (next && next !== src) el.setAttribute("src", next);
  }

  function fixAll(root) {
    var base = root || document;
    if (!base.querySelectorAll) return;
    base
      .querySelectorAll(
        'img[src*="ic_fancy"], img[src*="ic_bm"], img[src*="ic_vir"], .game-icons img'
      )
      .forEach(fixImg);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      fixAll(document);
    });
  } else {
    fixAll(document);
  }

  new MutationObserver(function (mutations) {
    mutations.forEach(function (m) {
      if (m.type === "attributes" && m.target && m.target.tagName === "IMG") {
        fixImg(m.target);
        return;
      }
      m.addedNodes.forEach(function (n) {
        if (n.nodeType !== 1) return;
        if (n.tagName === "IMG") fixImg(n);
        else fixAll(n);
      });
    });
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src"],
  });
})();
