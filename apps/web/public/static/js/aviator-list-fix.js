/**
 * /aviator-list — keep original scrape thumbnails; only force full-bleed cover.
 * CSS only + light poll. No full-tree MutationObserver + inline style writes
 * (that loop froze the SPA — same lesson as live-casino-list-fix.js).
 *
 * SPA puts onClick only on .fancy-play .fa-play (hover overlay). On touch,
 * :hover never sticks if we hide .fancy-play — so keep it tappable and
 * forward tile clicks to the play icon.
 */
(function () {
  "use strict";
  if (window.__STONEEXCH_AVIATOR_LIST_FIX__) return;
  window.__STONEEXCH_AVIATOR_LIST_FIX__ = true;

  var STYLE_ID = "stoneexch-aviator-list-style";
  var lastPath = "";
  var lastCss = "";

  function pathName() {
    try {
      return (window.location.pathname || "").toLowerCase().replace(/\/+$/, "") || "/";
    } catch (e) {
      return "/";
    }
  }

  function onAviatorList() {
    var path = pathName();
    return path === "/aviator-list" || path.indexOf("/aviator-list/") === 0;
  }

  function thumbCss() {
    return (
      "body.aviator-list-page .casino-list .casino-list-item {" +
      "overflow:hidden!important;position:relative!important;cursor:pointer!important;}" +
      "body.aviator-list-page .casino-list .casino-list-item > div," +
      "body.aviator-list-page .casino-list .casino-list-item-banner {" +
      "width:100%!important;overflow:hidden!important;" +
      "background-size:cover!important;" +
      "background-position:center center!important;" +
      "background-repeat:no-repeat!important;}" +
      "body.aviator-list-page .casino-list .casino-list-item img {" +
      "width:100%!important;height:100%!important;" +
      "object-fit:cover!important;object-position:center center!important;}" +
      /* Touch: fancy-play must stay hit-testable (SPA click target). */
      "@media (hover: none) and (pointer: coarse) {" +
      "body.aviator-list-page .casino-list .fancy-play{" +
      "display:flex!important;opacity:0!important;background:transparent!important;" +
      "pointer-events:auto!important;z-index:2!important;}" +
      "body.aviator-list-page .casino-list .fancy-play i{" +
      "opacity:0!important;pointer-events:auto!important;}" +
      "}"
    );
  }

  function syncPageClass() {
    try {
      if (onAviatorList()) document.body.classList.add("aviator-list-page");
      else document.body.classList.remove("aviator-list-page");
    } catch (e) {}
  }

  function injectAviatorListStyles() {
    var path = pathName();
    if (!onAviatorList()) {
      var old = document.getElementById(STYLE_ID);
      if (old && old.parentNode) old.parentNode.removeChild(old);
      lastPath = path;
      lastCss = "";
      return;
    }

    var css = thumbCss();
    var style = document.getElementById(STYLE_ID);
    if (style && style.parentNode && path === lastPath && css === lastCss && style.textContent === css) {
      return;
    }

    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    } else if (!style.parentNode) {
      (document.head || document.documentElement).appendChild(style);
    }

    if (style.textContent !== css) style.textContent = css;
    lastPath = path;
    lastCss = css;
  }

  /* Whole tile → SPA play handler (fa-play / fancy-play). */
  function installTileClick() {
    if (window.__STONEEXCH_AVIATOR_TILE_CLICK__) return;
    window.__STONEEXCH_AVIATOR_TILE_CLICK__ = true;
    document.addEventListener(
      "click",
      function (ev) {
        if (!onAviatorList()) return;
        var t = ev.target;
        if (!t || !t.closest) return;
        if (t.closest(".fancy-info") || t.closest(".fa-info-circle")) return;
        if (t.closest(".fa-play") || t.closest(".fancy-play")) return;
        var item = t.closest(".casino-list-item");
        if (!item) return;
        var play =
          item.querySelector(".fancy-play .fa-play") ||
          item.querySelector(".fa-play") ||
          item.querySelector(".fancy-play");
        if (!play) return;
        try {
          ev.preventDefault();
          ev.stopPropagation();
        } catch (e0) {}
        try {
          play.click();
        } catch (e1) {}
      },
      true
    );
  }

  function pollWalletFromDb() {
    if (!onAviatorList()) return;
    try {
      if (window.__STONEEXCH_SOFTAPI_GAME_OPEN__) return;
    } catch (e0) {}
    try {
      if (typeof window.__forcePollUserdata === "function") {
        window.__forcePollUserdata();
      }
    } catch (e1) {}
  }

  function tick() {
    syncPageClass();
    injectAviatorListStyles();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", tick);
  } else {
    tick();
  }

  installTileClick();

  /* Light poll only — no MutationObserver (SPA freeze). */
  setInterval(tick, 1500);
  /* Header Bal/Exp: /api/front/userdata → users.balance in DB. */
  setTimeout(pollWalletFromDb, 200);
  setTimeout(pollWalletFromDb, 800);
  setInterval(pollWalletFromDb, 2000);

  try {
    window.addEventListener("pageshow", function () {
      lastPath = "";
      lastCss = "";
      tick();
    });
  } catch (e0) {}
  try {
    window.addEventListener("popstate", function () {
      lastPath = "";
      lastCss = "";
      tick();
    });
  } catch (e1) {}
  try {
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        lastPath = "";
        lastCss = "";
        tick();
      }
    });
  } catch (e2) {}
})();
