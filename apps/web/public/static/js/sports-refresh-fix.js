/**
 * Live mode: fresh sports match list on /home + reliable match click navigation.
 * After server restart, stale scrape2 cache must not stick (all "-" odds).
 */
(function () {
  "use strict";
  if (window.__SPORTS_REFRESH_FIX__) return;
  window.__SPORTS_REFRESH_FIX__ = true;
  if (!window.__LIVE_API__) return;

  var RELOAD_KEY = "stoneexch_sports_reload_once";
  var HOME_BOOT_KEY = "stoneexch_home_boot_done";
  var HARD_RELOAD_KEY = "stoneexch_sports_no_record_hard_reload";
  var BLINK_STYLE_ID = "stoneexch-sports-blink-style";
  var oddsSnapshot = new WeakMap();
  var revalidateTimer = null;
  var lastRevalidateAt = 0;
  var revalidateMinGapMs = 2500;
  var hideStaleIv = null;
  var emptyHomeIv = null;
  var pageShowTimer = null;
  var popstateTimer = null;

  function clearHideStaleInterval() {
    if (hideStaleIv) {
      clearInterval(hideStaleIv);
      hideStaleIv = null;
    }
  }

  function clearEmptyHomeWatch() {
    if (emptyHomeIv) {
      clearInterval(emptyHomeIv);
      emptyHomeIv = null;
    }
  }

  function isHomePath() {
    var path = location.pathname || "/";
    return (
      path === "/" ||
      path === "/home" ||
      path === "/home/" ||
      path === "/index.html" ||
      path === "/home-page.html"
    );
  }

  function sportsBlinkAllowed() {
    return isHomePath() || !!document.querySelector(".bet-table .bet-odd, .bet-table .back, .bet-table .lay");
  }

  function injectBlinkStyles() {
    if (document.getElementById(BLINK_STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = BLINK_STYLE_ID;
    style.textContent =
      "@keyframes stoneexchOddsBlink{" +
      "0%,100%{filter:none;box-shadow:none}" +
      "35%{filter:brightness(1.28);box-shadow:inset 0 0 0 999px rgba(255,255,255,.22)}" +
      "70%{filter:brightness(.92)}" +
      "}" +
      "@keyframes stoneexchLiveBlink{" +
      "0%,100%{opacity:1;transform:scale(1)}" +
      "50%{opacity:.28;transform:scale(.78)}" +
      "}" +
      ".stoneexch-odds-blink{animation:stoneexchOddsBlink .9s ease-in-out 2!important}" +
      ".bet-table .bet-odd.stoneexch-odds-blink,.bet-table .back.stoneexch-odds-blink,.bet-table .lay.stoneexch-odds-blink{" +
      "will-change:filter,box-shadow}" +
      ".game-status .active,.game-status .inplay,.bet-table .game-status .active,.bet-table .game-status .inplay," +
      ".bet-table i.fa-circle.text-success,.bet-table .text-success.fa-circle{" +
      "animation:stoneexchLiveBlink 1s infinite ease-in-out!important;transform-origin:center}" +
      "@media (prefers-reduced-motion:reduce){" +
      ".stoneexch-odds-blink,.game-status .active,.game-status .inplay,.bet-table i.fa-circle.text-success,.bet-table .text-success.fa-circle{animation:none!important}" +
      "}";
    (document.head || document.documentElement).appendChild(style);
  }

  function oddsNodes(root) {
    var scope = root && root.querySelectorAll ? root : document;
    return scope.querySelectorAll(
      ".bet-table .bet-table-body .bet-table-row .bet-odd, .bet-table .back, .bet-table .lay"
    );
  }

  function oddsValue(node) {
    return String(node && node.textContent ? node.textContent : "").replace(/\s+/g, " ").trim();
  }

  function markExistingOdds(root) {
    oddsNodes(root).forEach(function (node) {
      if (!oddsSnapshot.has(node)) oddsSnapshot.set(node, oddsValue(node));
    });
  }

  function applySportsBlink(root) {
    if (!sportsBlinkAllowed()) return;
    injectBlinkStyles();
    oddsNodes(root).forEach(function (node) {
      var next = oddsValue(node);
      var prev = oddsSnapshot.get(node);
      if (prev == null) {
        oddsSnapshot.set(node, next);
        return;
      }
      if (next && next !== "-" && prev !== next) {
        node.classList.remove("stoneexch-odds-blink");
        void node.offsetWidth;
        node.classList.add("stoneexch-odds-blink");
        setTimeout(function () {
          node.classList.remove("stoneexch-odds-blink");
        }, 1900);
      }
      oddsSnapshot.set(node, next);
    });
  }

  function activeEtid() {
    return (
      (location.search.match(/[?&]etid=(\d+)/) || [])[1] ||
      (document.querySelector(".highlight-tab.active, .sport-tab-list .active") || {})
        .getAttribute?.("data-etid") ||
      "4"
    );
  }

  function revalidateSportsList(force) {
    if (!isHomePath()) return;
    if (!force) {
      var now = Date.now();
      if (now - lastRevalidateAt < revalidateMinGapMs) {
        if (!revalidateTimer) {
          revalidateTimer = setTimeout(function () {
            revalidateTimer = null;
            revalidateSportsList(true);
          }, revalidateMinGapMs - (now - lastRevalidateAt));
        }
        return;
      }
    }
    if (revalidateTimer) {
      clearTimeout(revalidateTimer);
      revalidateTimer = null;
    }
    lastRevalidateAt = Date.now();
    var etid = activeEtid();
    // Logged-in home uses private highlight; public + open-data only on force / guest.
    var urls = [];
    try {
      var tok = localStorage.getItem("token") || "";
      if (tok && tok.indexOf("local-") !== 0) {
        urls.push("/api/front/highlighthomePrivate?etid=" + etid);
        if (force) {
          urls.push("/api/front/get_highlight_open_data?etid=" + etid);
        }
      } else {
        urls.push("/api/front/highlighthome?etid=" + etid);
        urls.push("/api/front/get_highlight_open_data?etid=" + etid);
      }
    } catch (e) {
      urls = [
        "/api/front/highlighthomePrivate?etid=" + etid,
        "/api/front/highlighthome?etid=" + etid,
      ];
    }
    urls.forEach(function (url) {
      fetch(url, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        credentials: "include",
      }).catch(function () {});
    });
  }

  function refreshHomeSports() {
    if (!isHomePath()) return;
    revalidateSportsList();
    try {
      window.dispatchEvent(new Event("stoneexch:refresh-home-sports"));
    } catch (e) {}
    if (typeof window.__STONEEXCH_REFRESH_STAKE_BUTTONS__ === "function") {
      window.__STONEEXCH_REFRESH_STAKE_BUTTONS__();
    }
    setTimeout(applySportsBlink, 250);
    setTimeout(applySportsBlink, 1100);
  }

  function domOddsAllDash() {
    var odds = document.querySelectorAll(
      ".bet-table .bet-table-body .bet-table-row .bet-odd b"
    );
    if (odds.length < 3) return false;
    var dash = 0;
    odds.forEach(function (el) {
      if (String(el.textContent || "").trim() === "-") dash++;
    });
    return dash >= odds.length - 1;
  }

  function maybeReloadStaleList() {
    if (!isHomePath()) return;
    if (window.__stoneexchInLoginGrace && window.__stoneexchInLoginGrace()) return;
    if (sessionStorage.getItem(RELOAD_KEY) === "1") return;
    var root = document.getElementById("root");
    if (root && root.classList.contains("stoneexch-ssr-shell")) {
      root.classList.remove("stoneexch-ssr-shell");
      refreshHomeSports();
    }
    if (root && root.children.length <= 1) return;
    if (!domOddsAllDash()) return;
    sessionStorage.setItem(RELOAD_KEY, "1");
    refreshHomeSports();
    setTimeout(function () {
      if (isHomePath() && domOddsAllDash()) {
        refreshHomeSports();
        setTimeout(refreshHomeSports, 1500);
      }
    }, 2000);
  }

  function afterLoginRefresh() {
    try {
      if (sessionStorage.getItem("stoneexch_refresh_sports") !== "1") return;
      sessionStorage.removeItem("stoneexch_refresh_sports");
      sessionStorage.removeItem(RELOAD_KEY);
      setTimeout(refreshHomeSports, 250);
    } catch (e) {}
  }

  function hasNoRecords() {
    try {
      var body = document.body && document.body.innerText ? document.body.innerText : "";
      return body.indexOf("No Record Found") !== -1;
    } catch (e) {
      return false;
    }
  }

  function hasVisibleMatchRows() {
    try {
      var rows = document.querySelectorAll(
        ".bet-table-row, .bet-table .row, .game-list .row, tr"
      );
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (!row || !row.textContent) continue;
        var txt = String(row.textContent).replace(/\s+/g, " ").trim();
        if (!txt || txt === "No Record Found") continue;
        if (/\bv\b/i.test(txt) || /super over|cricket|football|tennis/i.test(txt)) {
          var rect = row.getBoundingClientRect ? row.getBoundingClientRect() : null;
          if (!rect || (rect.width > 0 && rect.height > 0)) return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function hideStaleNoRecord() {
    if (!isHomePath()) return false;
    removeSportsFallback();
    if (!hasVisibleMatchRows()) return false;
    var hidden = false;
    try {
      var scope =
        document.querySelector(".bet-table, .highlight-tab-content, .game-list") ||
        document.body;
      if (!scope) return false;
      var nodes = scope.querySelectorAll("div, span, p, td");
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (!node || !node.textContent || !node.style) continue;
        var txt = String(node.textContent).replace(/\s+/g, " ").trim();
        if (txt === "No Record Found") {
          node.style.display = "none";
          hidden = true;
        }
      }
      if (hidden) {
        sessionStorage.removeItem(HARD_RELOAD_KEY);
      }
    } catch (e) {}
    return hidden;
  }

  function removeSportsFallback() {
    var existing = document.getElementById("stoneexch-sports-fallback-list");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  function forceHomeDataRefresh() {
    sessionStorage.removeItem(HOME_BOOT_KEY);
    sessionStorage.removeItem(RELOAD_KEY);
    syncAuthCookies();
    refreshHomeSports();
  }

  function hardReloadNoRecordOnce() {
    // Soft recover only — full document reload re-downloads ~9MB HTML shell.
    if (!isHomePath() || !hasNoRecords()) return;
    if (hideStaleNoRecord()) return;
    if (sessionStorage.getItem(HARD_RELOAD_KEY) === "1") return;
    sessionStorage.setItem(HARD_RELOAD_KEY, "1");
    forceHomeDataRefresh();
    revalidateSportsList(true);
  }

  function watchEmptyHome() {
    if (!isHomePath()) return;
    if (window.__stoneexchInLoginGrace && window.__stoneexchInLoginGrace()) return;
    clearEmptyHomeWatch();
    var polls = 0;
    emptyHomeIv = setInterval(function () {
      polls += 1;
      if (!isHomePath() || polls > 40) {
        clearEmptyHomeWatch();
        return;
      }
      if (hasNoRecords()) {
        removeSportsFallback();
        if (hideStaleNoRecord()) {
          sessionStorage.removeItem(HARD_RELOAD_KEY);
          return;
        }
        forceHomeDataRefresh();
        if (polls >= 5) {
          hardReloadNoRecordOnce();
        }
      } else {
        sessionStorage.removeItem(HARD_RELOAD_KEY);
        clearEmptyHomeWatch();
      }
    }, 1500);
  }

  function scheduleHomeBackRefresh() {
    if (pageShowTimer) clearTimeout(pageShowTimer);
    pageShowTimer = setTimeout(function () {
      pageShowTimer = null;
      if (!isHomePath()) return;
      revalidateSportsList();
    }, 200);
  }

  function bootHomeSports() {
    if (!isHomePath()) return;
    if (window.__stoneexchInLoginGrace && window.__stoneexchInLoginGrace()) {
      injectBlinkStyles();
      markExistingOdds();
      syncAuthCookies();
      afterLoginRefresh();
      setTimeout(revalidateSportsList, 300);
      return;
    }
    var fullBoot = sessionStorage.getItem(HOME_BOOT_KEY) !== "1";
    injectBlinkStyles();
    markExistingOdds();
    syncAuthCookies();
    if (fullBoot || hasNoRecords()) {
      sessionStorage.setItem(HOME_BOOT_KEY, "1");
      refreshHomeSports();
      afterLoginRefresh();
      setTimeout(maybeReloadStaleList, 1200);
    } else {
      setTimeout(revalidateSportsList, 80);
    }
    removeSportsFallback();
    watchEmptyHome();
    clearHideStaleInterval();
    hideStaleIv = setInterval(function () {
      if (!isHomePath()) {
        clearHideStaleInterval();
        return;
      }
      if (hideStaleNoRecord()) clearHideStaleInterval();
    }, 2500);
    setTimeout(applySportsBlink, 700);
  }

  window.addEventListener("pageshow", function (ev) {
    if (!isHomePath()) return;
    syncAuthCookies();
    // bfcache restore only — popstate handles normal back; skip duplicate boot on first load.
    if (ev.persisted) {
      scheduleHomeBackRefresh();
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootHomeSports);
  } else {
    bootHomeSports();
  }

  window.addEventListener("stoneexch:live-cache-update", function () {
    revalidateSportsList();
  });

  window.addEventListener("popstate", function () {
    if (popstateTimer) clearTimeout(popstateTimer);
    popstateTimer = setTimeout(function () {
      popstateTimer = null;
      if (isHomePath()) {
        revalidateSportsList();
      }
      redirectOpenGamePath();
    }, 120);
  });

  function syncAuthCookies() {
    try {
      var tok = localStorage.getItem("token") || "";
      if (!tok || tok.indexOf("local-") === 0) return;
      document.cookie = "local_auth=1; path=/; SameSite=Lax; Max-Age=604800";
      document.cookie =
        "g_token=" + encodeURIComponent(tok) + "; path=/; SameSite=Lax; Max-Age=604800";
    } catch (e) {}
  }

  function isLoggedIn() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (raw) {
        var user = JSON.parse(JSON.parse(raw).user || "{}");
        if (user.logedIn && user.token) return true;
      }
      var tok = localStorage.getItem("token") || "";
      return !!tok && tok.indexOf("local-") !== 0;
    } catch (e) {
      return false;
    }
  }

  function toLoggedInGamePath(path) {
    if (!path || typeof path !== "string") return path;
    return path.replace(/\/gamedetails\//i, "/game-details/");
  }

  function isValidGamePath(path) {
    var m = String(path || "").match(
      /\/(?:game-details|gamedetails)\/(\d+)\/([^/?#]+)/i
    );
    return !!(
      m &&
      m[1] &&
      m[2] &&
      m[2] !== "undefined" &&
      m[2] !== "null"
    );
  }

  function resolveGameHref(href) {
    href = String(href || "");
    if (!href) return "";
    if (href.indexOf("/game-details/") !== -1) return href.split("?")[0];
    if (href.indexOf("/gamedetails/") !== -1) return toLoggedInGamePath(href).split("?")[0];
    return "";
  }

  function navigateTo(path) {
    var next = resolveGameHref(path) || path;
    if (!next || next === location.pathname) return;
    if (!isValidGamePath(next)) return;
    var dest = next + location.search + location.hash;
    // Prefer soft SPA nav (no full document reload / loader flash).
    try {
      if (window.__stoneexchSpaNavigate && window.__stoneexchSpaNavigate(dest)) {
        return;
      }
    } catch (e0) {}
    if (window.__stoneexchMarkInternalNav) {
      window.__stoneexchMarkInternalNav();
    }
    window.location.assign(dest);
  }

  function patchGameDetailLinks(root) {
    if (!isLoggedIn()) return;
    var scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll('a[href*="/gamedetails/"], a[href*="/game-details/"]').forEach(
      function (a) {
        var href = a.getAttribute("href") || "";
        var next = toLoggedInGamePath(href);
        if (next && next !== href) a.setAttribute("href", next);
      }
    );
  }

  function redirectOpenGamePath() {
    if (!isLoggedIn()) return;
    var path = location.pathname || "";
    if (path.indexOf("/gamedetails/") !== 0) return;
    var next = toLoggedInGamePath(path);
    if (!isValidGamePath(next)) return;
    var dest = next + location.search + location.hash;
    try {
      if (
        window.__stoneexchSpaNavigate &&
        window.__stoneexchSpaNavigate(dest, { replace: true })
      ) {
        return;
      }
    } catch (e0) {}
    if (window.__stoneexchMarkInternalNav) {
      window.__stoneexchMarkInternalNav();
    }
    window.location.replace(dest);
  }

  function findMatchLink(target) {
    if (!target || !target.closest) return null;
    var a = target.closest(
      'a.bet-nation-game-name, a[href*="/gamedetails/"]'
    );
    if (a) return a;
    var row = target.closest(".bet-table-row, .bet-table-body tr, .bet-nation-name");
    if (!row) return null;
    return row.querySelector(
      'a.bet-nation-game-name, a[href*="/gamedetails/"]'
    );
  }

  document.addEventListener(
    "click",
    function (e) {
      if (!isLoggedIn()) return;
      if (
        e.target &&
        e.target.closest &&
        e.target.closest(
          ".bet-odd, .back, .lay, .bet-btn, .bet-button, .fancy-markets, .fancy-market"
        )
      ) {
        return;
      }
      var a = findMatchLink(e.target);
      if (!a) return;
      var href = a.getAttribute("href") || "";
      // Only fix legacy /gamedetails/ links; normal /game-details/ is handled by React Router.
      if (href.indexOf("/gamedetails/") === -1) {
        return;
      }
      var next = resolveGameHref(href) || href.split("?")[0];
      if (!isValidGamePath(next)) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      navigateTo(next);
    },
    true
  );

  window.__stoneexchRefreshHomeSports = refreshHomeSports;

  if (typeof MutationObserver !== "undefined") {
    var linkObserver = new MutationObserver(function (mutations) {
      if (sportsBlinkAllowed()) {
        mutations.forEach(function (m) {
          if (m.type === "characterData") {
            applySportsBlink(m.target && m.target.parentElement);
            return;
          }
          m.addedNodes.forEach(function (node) {
            if (node && node.nodeType === 1) applySportsBlink(node);
          });
        });
      }
      if (!isLoggedIn()) return;
      mutations.forEach(function (m) {
        m.addedNodes.forEach(function (node) {
          if (node && node.nodeType === 1) patchGameDetailLinks(node);
        });
      });
    });
    linkObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }


  var _gdPrefetchDone = Object.create(null);
  function prefetchGameApis(etid, gmid) {
    etid = String(etid || "");
    gmid = String(gmid || "");
    if (!etid || !gmid || gmid === "undefined") return;
    var key = etid + ":" + gmid;
    if (_gdPrefetchDone[key] && Date.now() - _gdPrefetchDone[key] < 15000) return;
    _gdPrefetchDone[key] = Date.now();
    var body = JSON.stringify({ etid: Number(etid) || etid, gmid: Number(gmid) || gmid });
    ["gamedetailPrivate", "gamedataPrivate"].forEach(function (name) {
      try {
        fetch("/api/front/" + name + "?etid=" + encodeURIComponent(etid) + "&gmid=" + encodeURIComponent(gmid), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: body,
          credentials: "include",
          cache: "no-store",
          keepalive: true,
        }).catch(function () {});
      } catch (e) {}
    });
  }

  function prefetchFromHref(href) {
    var m = String(href || "").match(/\/(?:game-details|gamedetails)\/(\d+)\/([^/?#]+)/i);
    if (!m) return;
    prefetchGameApis(m[1], m[2]);
  }

  document.addEventListener(
    "pointerdown",
    function (e) {
      if (!isLoggedIn()) return;
      var a = findMatchLink(e.target);
      if (!a) {
        a = e.target && e.target.closest
          ? e.target.closest('a[href*="/game-details/"], a[href*="/gamedetails/"]')
          : null;
      }
      if (!a) return;
      prefetchFromHref(a.getAttribute("href") || "");
    },
    true
  );

  injectBlinkStyles();
  markExistingOdds();
  setTimeout(applySportsBlink, 700);
  patchGameDetailLinks();
  redirectOpenGamePath();
})();
