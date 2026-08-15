/**
 * Userpanel: hide left sports/casino tree sidebar + hamburger.
 * Right bet-slip sidebar is unchanged.
 */
(function () {
  "use strict";
  if (window.__HIDE_LEFT_SIDEBAR_FIX__) return;
  window.__HIDE_LEFT_SIDEBAR_FIX__ = true;

  function injectCss() {
    if (document.getElementById("stoneexch-hide-left-sidebar")) return;
    var s = document.createElement("style");
    s.id = "stoneexch-hide-left-sidebar";
    s.textContent =
      ".sidebar.left-sidebar,.left-sidebar{display:none!important}" +
      ".sidebar-backdrop{display:none!important}" +
      ".d-xl-none .fa-bars{display:none!important;pointer-events:none!important}" +
      ".main-container>.center-main-container{flex:1 1 auto!important;width:auto!important;max-width:100%!important}";
    document.head.appendChild(s);
  }

  document.addEventListener(
    "click",
    function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var bars = t.closest(".fa-bars, .fas.fa-bars");
      if (!bars) return;
      if (!bars.closest(".d-xl-none")) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    },
    true
  );

  injectCss();
})();
