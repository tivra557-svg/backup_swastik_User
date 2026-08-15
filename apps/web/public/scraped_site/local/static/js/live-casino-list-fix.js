/**
 * Casino list thumbs — CSS only, no full-tree MutationObserver.
 * (Re-appending <style> inside a subtree observer froze /casino-list.)
 *
 * /casino-list Our Casino: square + cover.
 * /live-casino-list SoftAPI + CS (rect2):
 * Landscape thumbs (~300x160) → pad-top 53.33%, cover so tiles fill (no side bars).
 * /slot-list SoftAPI: mixed CDN aspect ratios → fixed tile + cover (uniform grid).
 */
(function () {
  "use strict";
  if (window.__STONEEXCH_LIVE_CASINO_LIST_FIX__) return;
  window.__STONEEXCH_LIVE_CASINO_LIST_FIX__ = true;

  var OWN_PAD = "100%";
  /* scrape landscape ~300x160 — pad-top 53.33% (160/300). */
  var RECT2_PAD = "53.33%";
  /* SoftAPI JILI slot art — ~4:3 tile (same as .casino-list-item.rect). */
  var SLOT_PAD = "75%";
  var LIVE_BG_POS = "center center";
  var STYLE_ID = "stoneexch-live-casino-list-thumb-style";
  var lastPath = "";
  var lastCss = "";

  function pathName() {
    try {
      return (window.location.pathname || "").toLowerCase().replace(/\/+$/, "") || "/";
    } catch (e) {
      return "/";
    }
  }

  function onLiveCasinoList() {
    var path = pathName();
    return path === "/live-casino-list" || path.indexOf("/live-casino-list/") === 0;
  }

  function onOwnCasinoList() {
    var path = pathName();
    return path === "/casino-list" || path.indexOf("/casino-list/") === 0;
  }

  function onSlotList() {
    var path = pathName();
    return path === "/slot-list" || path.indexOf("/slot-list/") === 0;
  }

  function onCasinoList() {
    return onLiveCasinoList() || onOwnCasinoList() || onSlotList();
  }

  function thumbCss() {
    var css = "";

    if (onOwnCasinoList()) {
      css +=
        ".list-page.own-casino-page .casino-list-item:not(.rect) .casino-list-item-banner {" +
        "padding:0!important;" +
        "padding-top:" +
        OWN_PAD +
        "!important;" +
        "padding-left:0!important;" +
        "padding-right:0!important;" +
        "padding-bottom:0!important;" +
        "background-size:cover!important;" +
        "background-position:center center!important;" +
        "background-repeat:no-repeat!important;" +
        "background-color:#000!important;" +
        "}";
    }

    if (onSlotList()) {
      /* SoftAPI slot thumbs vary (square vs portrait) — lock tile size like scrape ss2. */
      css +=
        "html.stoneexch-slot-list .casino-list {" +
        "display:flex!important;" +
        "flex-wrap:wrap!important;" +
        "}" +
        "html.stoneexch-slot-list .casino-list-item {" +
        "width:calc(50% - 1px)!important;" +
        "max-width:calc(50% - 1px)!important;" +
        "flex:0 0 calc(50% - 1px)!important;" +
        "margin-right:2px!important;" +
        "margin-bottom:2px!important;" +
        "overflow:hidden!important;" +
        "position:relative!important;" +
        "box-sizing:border-box!important;" +
        "}" +
        "html.stoneexch-slot-list .casino-list-item:nth-child(2n) {" +
        "margin-right:0!important;" +
        "}" +
        "html.stoneexch-slot-list .casino-list-item .casino-list-item-banner {" +
        "padding:0!important;" +
        "padding-top:" +
        SLOT_PAD +
        "!important;" +
        "padding-left:0!important;" +
        "padding-right:0!important;" +
        "padding-bottom:0!important;" +
        "background-size:cover!important;" +
        "background-position:center center!important;" +
        "background-repeat:no-repeat!important;" +
        "background-color:#000!important;" +
        "overflow:hidden!important;" +
        "display:block!important;" +
        "width:100%!important;" +
        "box-sizing:border-box!important;" +
        "position:relative!important;" +
        "}" +
        "html.stoneexch-slot-list .casino-list-item .casino-list-item-banner img," +
        "html.stoneexch-slot-list .casino-list-item img {" +
        "position:absolute!important;" +
        "left:0!important;" +
        "top:0!important;" +
        "width:100%!important;" +
        "height:100%!important;" +
        "object-fit:cover!important;" +
        "object-position:center center!important;" +
        "}" +
        "@media (min-width:1280px){" +
        "html.stoneexch-slot-list .casino-list-item {" +
        "width:calc(25% - 1.5px)!important;" +
        "max-width:calc(25% - 1.5px)!important;" +
        "flex:0 0 calc(25% - 1.5px)!important;" +
        "margin-right:2px!important;" +
        "}" +
        "html.stoneexch-slot-list .casino-list-item:nth-child(2n) {" +
        "margin-right:2px!important;" +
        "}" +
        "html.stoneexch-slot-list .casino-list-item:nth-child(4n) {" +
        "margin-right:0!important;" +
        "}" +
        "}";
    }

    if (onLiveCasinoList()) {
      /* SoftAPI CS tiles are always `rect rect2` — force 2-col on narrow screens
         (base CSS is still desktop 14.28% / 7-col). */
      css +=
        "html.stoneexch-live-casino-list .casino-list {" +
        "display:flex!important;" +
        "flex-wrap:wrap!important;" +
        "}" +
        "html.stoneexch-live-casino-list .casino-list-item.rect," +
        "html.stoneexch-live-casino-list .casino-list-item.rect.rect2 {" +
        "width:calc(50% - 1px)!important;" +
        "max-width:calc(50% - 1px)!important;" +
        "flex:0 0 calc(50% - 1px)!important;" +
        "margin-right:2px!important;" +
        "margin-bottom:2px!important;" +
        "overflow:hidden!important;" +
        "position:relative!important;" +
        "box-sizing:border-box!important;" +
        "}" +
        "html.stoneexch-live-casino-list .casino-list-item.rect:nth-child(2n)," +
        "html.stoneexch-live-casino-list .casino-list-item.rect.rect2:nth-child(2n) {" +
        "margin-right:0!important;" +
        "}" +
        /* SoftAPI CS thumbs — fill tile edge-to-edge (no black letterbox bars). */
        "html.stoneexch-live-casino-list .casino-list-item.rect .casino-list-item-banner," +
        "html.stoneexch-live-casino-list .casino-list-item.rect.rect2 .casino-list-item-banner {" +
        "padding:0!important;" +
        "padding-top:" +
        RECT2_PAD +
        "!important;" +
        "padding-left:0!important;" +
        "padding-right:0!important;" +
        "padding-bottom:0!important;" +
        "background-size:cover!important;" +
        "background-position:" +
        LIVE_BG_POS +
        "!important;" +
        "background-repeat:no-repeat!important;" +
        "background-color:#000!important;" +
        "overflow:hidden!important;" +
        "display:block!important;" +
        "width:100%!important;" +
        "box-sizing:border-box!important;" +
        "}" +
        "html.stoneexch-live-casino-list .casino-list-item.rect .casino-list-item-banner img," +
        "html.stoneexch-live-casino-list .casino-list-item.rect.rect2 .casino-list-item-banner img," +
        "html.stoneexch-live-casino-list .casino-list-item.rect img," +
        "html.stoneexch-live-casino-list .casino-list-item.rect.rect2 img {" +
        "position:absolute!important;" +
        "left:0!important;" +
        "top:0!important;" +
        "width:100%!important;" +
        "height:100%!important;" +
        "object-fit:cover!important;" +
        "object-position:center center!important;" +
        "}" +
        "@media (min-width:1280px){" +
        "html.stoneexch-live-casino-list .casino-list-item.rect," +
        "html.stoneexch-live-casino-list .casino-list-item.rect.rect2 {" +
        "width:calc(25% - 1.5px)!important;" +
        "max-width:calc(25% - 1.5px)!important;" +
        "flex:0 0 calc(25% - 1.5px)!important;" +
        "margin-right:2px!important;" +
        "}" +
        "html.stoneexch-live-casino-list .casino-list-item.rect:nth-child(2n)," +
        "html.stoneexch-live-casino-list .casino-list-item.rect.rect2:nth-child(2n) {" +
        "margin-right:2px!important;" +
        "}" +
        "html.stoneexch-live-casino-list .casino-list-item.rect:nth-child(4n)," +
        "html.stoneexch-live-casino-list .casino-list-item.rect.rect2:nth-child(4n) {" +
        "margin-right:0!important;" +
        "}" +
        "}";
    }

    return css;
  }

  function syncPageClass() {
    try {
      var root = document.documentElement;
      if (onLiveCasinoList()) root.classList.add("stoneexch-live-casino-list");
      else root.classList.remove("stoneexch-live-casino-list");
      if (onSlotList()) root.classList.add("stoneexch-slot-list");
      else root.classList.remove("stoneexch-slot-list");
    } catch (e) {}
  }

  function injectThumbStyles() {
    var path = pathName();
    if (!onCasinoList()) {
      var old = document.getElementById(STYLE_ID);
      if (old && old.parentNode) old.parentNode.removeChild(old);
      lastPath = path;
      lastCss = "";
      return;
    }

    var css = thumbCss();
    var style = document.getElementById(STYLE_ID);
    /* Soft refresh / SPA remount can drop the <style> — always recreate if missing. */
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

  function rewriteBrokenSoftapiBg() {
    if (!onLiveCasinoList() && !onSlotList()) return;
    var nodes = document.querySelectorAll(".casino-list-item-banner[style*='casino_icons']");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var bg = el.style.backgroundImage || "";
      if (!bg) continue;
      var next = bg
        .replace(/\/static\/casino[_-]icons(https?:\/\/[^"')\s]+)/gi, "$1")
        .replace(
          /\/static\/casino[_-]icons\/softapi\/(imagedelivery\.net\/[^"')\s]+)/gi,
          "https://$1"
        )
        .replace(
          /\/static\/casino[_-]icons\/softapi\/((?:cdn\.)?[a-z0-9.-]+\.[a-z]{2,}\/[^"')\s]+)/gi,
          "https://$1"
        )
        .replace(
          /\/static\/casino[_-]icons\/softapi\/(img\/[^"')\s]+)/gi,
          "https://igamingapis.com/$1"
        );
      if (next !== bg) el.style.backgroundImage = next;
    }
  }

  function tick() {
    syncPageClass();
    injectThumbStyles();
    rewriteBrokenSoftapiBg();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", tick);
  } else {
    tick();
  }

  /* Light poll only — no MutationObserver (SPA freeze). */
  setInterval(tick, 1500);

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
