/**
 * Casino lobby: mark tile images loading=lazy + decoding=async.
 */
(function () {
  if (window.__CASINO_ICONS_LAZY__) return;
  window.__CASINO_ICONS_LAZY__ = true;

  function upgrade(img) {
    if (!img || img.dataset.wlLazyDone === "1") return;
    var s = img.getAttribute("src") || img.getAttribute("data-src") || "";
    var inCasino =
      /\/static\/casino_icons\//i.test(s) ||
      /casino_icons/i.test(s) ||
      /casino|slot|intcasino|livecasino/i.test(location.pathname || "");
    if (!inCasino) return;
    img.dataset.wlLazyDone = "1";
    try {
      img.loading = "lazy";
      img.decoding = "async";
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
