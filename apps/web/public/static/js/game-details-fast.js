/**
 * Warm gamedata/gamedetail once when opening a match — do NOT keep polling.
 * SPA already polls odds; duplicate fetches + CryptoJS decrypt freeze the tab.
 */
(function () {
  "use strict";
  if (window.__GAME_DETAILS_FAST__) return;
  window.__GAME_DETAILS_FAST__ = true;
  if (!window.__LIVE_API__) return;

  var warmed = Object.create(null);
  var WARM_MS = 12000;

  function parseGamePath(path) {
    var m = String(path || "").match(
      /\/(?:game-details|gamedetails|tp-[a-z0-9-]+|sport-details|match-details)\/(\d+)\/([^/?#]+)/i
    );
    if (!m) return null;
    return { etid: m[1], gmid: decodeURIComponent(m[2]) };
  }

  function warm(etid, gmid, force) {
    if (!etid || !gmid || gmid === "undefined" || gmid === "null") return;
    if (document.hidden) return;
    var key = etid + ":" + gmid;
    var now = Date.now();
    if (!force && warmed[key] && now - warmed[key] < WARM_MS) return;
    warmed[key] = now;
    var body = JSON.stringify({ etid: Number(etid) || etid, gmid: gmid });
    ["/api/front/gamedataPrivate", "/api/front/gamedetailPrivate"].forEach(function (base) {
      var url =
        base +
        "?etid=" +
        encodeURIComponent(etid) +
        "&gmid=" +
        encodeURIComponent(gmid);
      try {
        fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          credentials: "same-origin",
          cache: "no-store",
        }).catch(function () {});
      } catch (e) {}
    });
  }

  function warmFromHref(href) {
    try {
      var u = new URL(href, location.origin);
      var parsed = parseGamePath(u.pathname);
      if (parsed) warm(parsed.etid, parsed.gmid);
    } catch (e) {}
  }

  function linkSelector() {
    return (
      'a[href*="/game-details/"], a[href*="/gamedetails/"], ' +
      'a[href*="/tp-"], tr[data-gmid], [data-href*="/game-details/"]'
    );
  }

  document.addEventListener(
    "pointerdown",
    function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var a = t.closest(linkSelector());
      if (a) {
        var href = a.getAttribute("href") || a.getAttribute("data-href") || "";
        warmFromHref(href);
      }
    },
    true
  );

  // mouseover warm was firing too often over home lists — pointerdown only.

  function warmCurrent(force) {
    if (document.hidden) return;
    var parsed = parseGamePath(location.pathname);
    if (parsed) warm(parsed.etid, parsed.gmid, force);
  }

  warmCurrent(true);
  window.addEventListener("popstate", function () {
    setTimeout(function () {
      warmCurrent(true);
    }, 100);
  });
})();
