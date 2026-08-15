/**
 * Welcome banner — do NOT touch React/Bootstrap modal DOM.
 * Removing .modal-backdrop caused: NotFoundError removeChild.
 * Persist flag only; React onHide owns the unmount.
 */
(function () {
  "use strict";
  if (window.__WELCOME_BANNER_FIX__) return;
  window.__WELCOME_BANNER_FIX__ = true;

  function clearPersistPopupFlags() {
    try {
      sessionStorage.removeItem("stoneexch_show_welcome_banner");
    } catch (e) {}
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return;
      var root = JSON.parse(raw);
      var user = JSON.parse(root.user || "{}");
      if (!user.popUpLogin && !user.rulesLogin) return;
      user.popUpLogin = false;
      user.rulesLogin = false;
      root.user = JSON.stringify(user);
      localStorage.setItem("persist:root", JSON.stringify(root));
    } catch (e2) {}
  }

  function isWelcomeCloseTarget(t) {
    if (!t || !t.closest) return false;
    var btn = t.closest(
      ".btn-close, .modal .close, [data-bs-dismiss='modal'], .modal-header .btn-close"
    );
    if (!btn) return false;
    var modal = btn.closest(".modal");
    if (!modal || modal.classList.contains("rules-modal")) return false;
    return !!modal.querySelector(
      'img[src*="wel-banner"], img[src*="/wel-"], img[src*="common/wel"]'
    );
  }

  document.addEventListener(
    "click",
    function (ev) {
      if (!isWelcomeCloseTarget(ev.target)) return;
      setTimeout(clearPersistPopupFlags, 0);
    },
    true
  );
})();
