/**
 * Run Amount (fancy PnL) modal UI only — stop left-cramped table on mobile.
 * Does not change API / PnL data.
 */
(function () {
  "use strict";
  if (window.__FANCY_RUN_AMOUNT_UI_FIX__) return;
  window.__FANCY_RUN_AMOUNT_UI_FIX__ = true;

  var STYLE_ID = "stoneexch-run-amount-ui-css";
  var MODAL_CLASS = "stoneexch-run-amount-modal";

  function injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      /* Center + give the dialog breathing room (overrides mobile modal-body padding:0). */
      ".modal." +
      MODAL_CLASS +
      "{padding:12px!important;}" +
      ".modal." +
      MODAL_CLASS +
      " .modal-dialog{" +
      "margin:12px auto!important;" +
      "max-width:360px!important;" +
      "width:calc(100% - 24px)!important;" +
      "}" +
      /* Keep Run Amount sane even if sports-slip full-width modal class is active. */
      "html.stoneexch-sports-slip-modal .modal." +
      MODAL_CLASS +
      " .modal-dialog{" +
      "max-width:360px!important;" +
      "width:calc(100% - 24px)!important;" +
      "margin:12px auto!important;" +
      "}" +
      ".modal." +
      MODAL_CLASS +
      " .modal-content{" +
      "border-radius:8px!important;" +
      "overflow:hidden;" +
      "}" +
      ".modal." +
      MODAL_CLASS +
      " .modal-header{" +
      "padding:10px 14px!important;" +
      "}" +
      ".modal." +
      MODAL_CLASS +
      " .modal-body{" +
      "padding:12px 14px!important;" +
      "}" +
      ".modal." +
      MODAL_CLASS +
      " .table-responsive{" +
      "margin:0!important;" +
      "padding:0!important;" +
      "}" +
      ".modal." +
      MODAL_CLASS +
      " .table{" +
      "width:100%!important;" +
      "margin:0!important;" +
      "table-layout:fixed!important;" +
      "}" +
      ".modal." +
      MODAL_CLASS +
      " .table th," +
      ".modal." +
      MODAL_CLASS +
      " .table td{" +
      "padding:10px 14px!important;" +
      "width:50%!important;" +
      "vertical-align:middle!important;" +
      "}" +
      ".modal." +
      MODAL_CLASS +
      " .table th:first-child," +
      ".modal." +
      MODAL_CLASS +
      " .table td:first-child{" +
      "text-align:left!important;" +
      "padding-left:16px!important;" +
      "}" +
      ".modal." +
      MODAL_CLASS +
      " .table th:last-child," +
      ".modal." +
      MODAL_CLASS +
      " .table td:last-child{" +
      "text-align:right!important;" +
      "padding-right:16px!important;" +
      "}";
    (document.head || document.documentElement).appendChild(s);
  }

  function isRunAmountModal(modal) {
    if (!modal) return false;
    var title = modal.querySelector(".modal-title");
    return !!(title && /run\s*amount/i.test(String(title.textContent || "")));
  }

  function markModals() {
    document.querySelectorAll(".modal").forEach(function (modal) {
      if (modal.classList.contains("show") && isRunAmountModal(modal)) {
        modal.classList.add(MODAL_CLASS);
      } else {
        modal.classList.remove(MODAL_CLASS);
      }
    });
  }

  function boot() {
    injectCss();
    markModals();
  }

  boot();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  }
  setInterval(markModals, 250);
})();
