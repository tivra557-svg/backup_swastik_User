/**
 * Scrape-parity: warm gamedataPrivate before / during game-details navigation
 * so the board paints from cache instead of waiting on upstream (~400ms).
 */
(function () {
  "use strict";
  if (window.__GAME_DETAILS_FAST__) return;
  window.__GAME_DETAILS_FAST__ = true;
  if (!window.__LIVE_API__) return;

  var warmed = Object.create(null);

  function parseGamePath(path) {
    var m = String(path || "").match(
      /\/(?:game-details|gamedetails)\/(\d+)\/([^/?#]+)/i
    );
    if (!m) return null;
    return { etid: m[1], gmid: decodeURIComponent(m[2]) };
  }

  function warm(etid, gmid) {
    if (!etid || !gmid || gmid === "undefined" || gmid === "null") return;
    var key = etid + ":" + gmid;
    var now = Date.now();
    if (warmed[key] && now - warmed[key] < 8000) return;
    warmed[key] = now;
    var url =
      "/api/front/gamedataPrivate?etid=" +
      encodeURIComponent(etid) +
      "&gmid=" +
      encodeURIComponent(gmid);
    var body = JSON.stringify({ etid: Number(etid) || etid, gmid: gmid });
    try {
      if (window.fetch) {
        window.fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          credentials: "same-origin",
          keepalive: true,
        }).catch(function () {});
      }
    } catch (e) {}
    try {
      // Also warm detail meta (cheap) — scrape loads both on open.
      window.fetch &&
        window.fetch(
          "/api/front/gamedetailPrivate?etid=" +
            encodeURIComponent(etid) +
            "&gmid=" +
            encodeURIComponent(gmid),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: body,
            credentials: "same-origin",
            keepalive: true,
          }
        ).catch(function () {});
    } catch (e2) {}
  }

  function warmFromHref(href) {
    try {
      var u = new URL(href, location.origin);
      var parsed = parseGamePath(u.pathname);
      if (parsed) warm(parsed.etid, parsed.gmid);
    } catch (e) {}
  }

  document.addEventListener(
    "pointerdown",
    function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var a = t.closest('a[href*="/game-details/"], a[href*="/gamedetails/"]');
      if (a) warmFromHref(a.getAttribute("href") || "");
    },
    true
  );

  document.addEventListener(
    "mouseover",
    function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var a = t.closest('a[href*="/game-details/"], a[href*="/gamedetails/"]');
      if (a) warmFromHref(a.getAttribute("href") || "");
    },
    true
  );

  // Already on game-details — keep board warm for SWR's 500ms polls.
  function warmCurrent() {
    var parsed = parseGamePath(location.pathname);
    if (parsed) warm(parsed.etid, parsed.gmid);
  }
  warmCurrent();
  setInterval(warmCurrent, 4000);
})();
