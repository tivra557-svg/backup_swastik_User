/**
 * Welcome banner — MERN local API + rewrite broken /common/wel-banner/* imgs.
 */
(function () {
  "use strict";
  if (window.__WELCOME_BANNER_FIX__) return;
  window.__WELCOME_BANNER_FIX__ = true;

  var GOOD = null;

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

  function isMobile() {
    try {
      return window.matchMedia && window.matchMedia("(max-width: 768px)").matches;
    } catch (e) {
      return /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || "");
    }
  }

  function applyGoodToImg(img) {
    if (!GOOD || !img) return;
    var file = isMobile()
      ? GOOD.img_mobile || GOOD.img_desktop
      : GOOD.img_desktop || GOOD.img_mobile;
    if (!file) return;
    var next = "/common/wel-banner/" + file;
    var cur = String(img.getAttribute("src") || "");
    if (cur.indexOf(file) !== -1) return;
    img.setAttribute("src", next);
    try {
      img.style.objectFit = img.style.objectFit || "contain";
      img.style.maxWidth = "100%";
    } catch (e) {}
  }

  function fixBrokenBannerImgs() {
    var imgs = document.querySelectorAll(
      'img[src*="wel-banner"], img[src*="/wel-"], img[src*="common/wel"]'
    );
    for (var i = 0; i < imgs.length; i++) {
      (function (img) {
        if (img.__welFixBound) return;
        img.__welFixBound = true;
        img.addEventListener(
          "error",
          function () {
            if (GOOD) applyGoodToImg(img);
            else loadGood(function () {
              applyGoodToImg(img);
            });
          },
          true
        );
        if (!img.complete || img.naturalWidth === 0) {
          if (GOOD) applyGoodToImg(img);
        }
      })(imgs[i]);
    }
  }

  function loadGood(done) {
    if (GOOD) {
      if (done) done();
      return;
    }
    try {
      fetch("/api/front/welcomebanners", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      })
        .then(function (r) {
          return r.json();
        })
        .then(function (inner) {
          var wb =
            inner &&
            inner.data &&
            inner.data.welcome_banner
              ? inner.data.welcome_banner
              : null;
          if (wb && (wb.img_desktop || wb.img_mobile)) GOOD = wb;
          if (done) done();
          fixBrokenBannerImgs();
        })
        .catch(function () {
          if (done) done();
        });
    } catch (e) {
      if (done) done();
    }
  }

  loadGood();
  var bannerFixPending = false;
  function scheduleBannerFix() {
    if (bannerFixPending) return;
    bannerFixPending = true;
    setTimeout(function () {
      bannerFixPending = false;
      fixBrokenBannerImgs();
    }, 600);
  }
  setInterval(scheduleBannerFix, 8000);
})();
