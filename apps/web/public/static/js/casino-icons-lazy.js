/**
 * Casino lobby images: first-screen tiles eager, rest lazy.
 * Blanket lazy was delaying Our Casino / slots / live tiles in the first viewport.
 */
(function () {
  if (window.__CASINO_ICONS_LAZY__) return;
  window.__CASINO_ICONS_LAZY__ = true;

  var EAGER_BUDGET = 28;
  var eagerLeft = EAGER_BUDGET;

  function isCasinoImg(img) {
    var s = img.getAttribute("src") || img.getAttribute("data-src") || "";
    return (
      /\/static\/casino_icons\//i.test(s) ||
      /casino_icons/i.test(s) ||
      /casino|slot|intcasino|livecasino|fantasy/i.test(location.pathname || "")
    );
  }

  function preferJpgSrc(img) {
    try {
      ["src", "data-src"].forEach(function (name) {
        var val = img.getAttribute(name);
        if (!val || !/\.gif(\?|#|$)/i.test(val)) return;
        img.setAttribute(name, val.replace(/\.gif(\?|#|$)/gi, ".jpg$1"));
      });
    } catch (e) {}
  }

  function upgrade(img) {
    if (!img || img.dataset.wlLazyDone === "1") return;
    if (!isCasinoImg(img)) return;
    img.dataset.wlLazyDone = "1";
    preferJpgSrc(img);
    try {
      img.decoding = "async";
      if (eagerLeft > 0) {
        eagerLeft -= 1;
        img.loading = "eager";
        img.fetchPriority = "high";
      } else {
        img.loading = "lazy";
      }
    } catch (e) {}
  }

  function scan(root) {
    (root || document).querySelectorAll("img").forEach(upgrade);
  }

  function boot() {
    scan(document);
    var mo = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        m.addedNodes &&
          m.addedNodes.forEach(function (n) {
            if (!n || n.nodeType !== 1) return;
            if (n.tagName === "IMG") upgrade(n);
            else if (n.querySelectorAll) scan(n);
          });
      });
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
