/**
 * Live casino TV — fresh launchother token, iframe sizing, resize poke (NanoPlayer 4903 fix).
 */
(function () {
  "use strict";
  if (window.__CASINO_TV_FIX__) return;
  window.__CASINO_TV_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var LIVE_CASINO = /^\/casino\/([a-z0-9]+)/i;
  // Virtual cricket product pages (iscc) — NanoPlayer, not livestream11 sports TV.
  var VIRTUAL_CRICKET =
    /^\/(cricketv|virtual-cricket|tp-virtual-cricket)\/(\d+)\/(\d+)/i;
  var IFRAME_SEL =
    ".live-tv iframe, .casino-video iframe, .casino-video-box iframe, .video-box-container iframe, iframe[src*='mediaplayer'], iframe[src*='newmediaplayer'], iframe[src*='sport-stream'], iframe[src*='playg3'], iframe[src*='livestream']";
  var refreshTimer = null;
  var refreshing = false;
  var refreshQueued = false;
  var lastToken = "";
  var lastUrl = "";
  var scanTimer = null;
  var scanning = false;
  var resizePokeTimer = null;

  function casinoGtype() {
    var m = String(location.pathname || "").match(LIVE_CASINO);
    return m ? m[1] : "";
  }

  function onLiveCasinoPage() {
    return LIVE_CASINO.test(location.pathname || "");
  }

  function onVirtualCricketPage() {
    return VIRTUAL_CRICKET.test(location.pathname || "");
  }

  function onNanoTvPage() {
    return onLiveCasinoPage() || onVirtualCricketPage();
  }

  function virtualCricketGmid() {
    var m = String(location.pathname || "").match(VIRTUAL_CRICKET);
    return m ? m[3] : "";
  }

  function virtualCricketTvUrl() {
    return "/newmediaplayer/cricketv";
  }

  function ensureVirtualCricketIframe() {
    var box = document.querySelector(".live-tv");
    if (!box) {
      var score = document.querySelector(".scorecard");
      var parent =
        (score && score.parentNode) ||
        document.querySelector(".center-container, .game-details, main");
      if (!parent) return null;
      box = document.createElement("div");
      box.className = "live-tv";
      if (score && score.nextSibling) {
        parent.insertBefore(box, score.nextSibling);
      } else if (score) {
        parent.appendChild(box);
      } else {
        parent.insertBefore(box, parent.firstChild);
      }
    }
    document.querySelectorAll(".flip-clock-wrapper").forEach(function (clk) {
      if (box.contains(clk)) {
        if (clk.className.indexOf("clock") === -1) clk.className += " clock";
        return;
      }
      if (clk.className.indexOf("clock") === -1) clk.className += " clock";
      box.appendChild(clk);
    });
    var iframe = box.querySelector("iframe");
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.setAttribute("allow", "autoplay; fullscreen");
      iframe.setAttribute("allowfullscreen", "");
      iframe.setAttribute("frameborder", "0");
      box.insertBefore(iframe, box.firstChild);
    }
    return iframe;
  }

  function isPlayerSrc(src) {
    return (
      src.indexOf("/newmediaplayer/") !== -1 ||
      src.indexOf("/mediaplayer/") !== -1
    );
  }

  function rewriteNanoPlayerSrc(src, egressIp) {
    if (!src || !isPlayerSrc(src)) return src;
    var out = src;
    // Virtual cricket — NanoPlayer needs PC egress in path.
    var m = out.match(/^(\/mediaplayer\/virtual\/\d+\/)([^/?#]+)(.*)$/i);
    if (m && validIp(egressIp)) {
      var rest = m[3] || "";
      if (/[?&]ip=/.test(rest)) {
        rest = rest.replace(/([?&]ip=)[^&]*/i, "$1" + egressIp);
      } else {
        rest += (rest.indexOf("?") >= 0 ? "&" : "?") + "ip=" + egressIp;
      }
      return m[1] + egressIp + rest;
    }
    // Live casino /newmediaplayer — strip ?ip= (8888 kamalo 403s on forced PC egress).
    if (/\/newmediaplayer\//i.test(out) || /\/mediaplayer\/(?!virtual)/i.test(out)) {
      out = out
        .replace(/([?&])ip=[^&]*/gi, "$1")
        .replace(/[?&]$/, "")
        .replace(/\?&/, "?")
        .replace(/&&+/g, "&");
      if (out.slice(-1) === "?" || out.slice(-1) === "&") out = out.slice(0, -1);
      return out;
    }
    return out;
  }

  function validIp(ip) {
    return (
      ip &&
      ip !== "null" &&
      ip !== "undefined" &&
      /^\d+\.\d+\.\d+\.\d+$/.test(String(ip))
    );
  }

  function getAuthToken() {
    try {
      var t = localStorage.getItem("token");
      if (t) return t;
      var raw = localStorage.getItem("persist:root");
      if (!raw) return "";
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      return user.token || "";
    } catch (e) {
      return "";
    }
  }

  function isDemoSession() {
    try {
      var tok = String(getAuthToken() || "");
      if (tok.indexOf("dst_") === 0 || tok === "local-demo-token") return true;
      var raw = localStorage.getItem("persist:root");
      if (!raw) return false;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      var data = user.data || {};
      var uname = String(data.uname || "").trim().toLowerCase();
      if (data.isDemoUser || (data.balanceData && data.balanceData.isDemoUser)) return true;
      if (uname === "demo" || uname.indexOf("demo_") === 0) return true;
      if (String(user.token || "").indexOf("dst_") === 0) return true;
    } catch (e) {}
    return false;
  }

  function blankCasinoTv() {
    playerIframes().forEach(function (iframe) {
      try {
        iframe.__stoneexchTvUrl = "";
        iframe.setAttribute("src", "about:blank");
      } catch (e) {}
    });
  }

  function decryptApi(text) {
    try {
      var outer = JSON.parse(text || "{}");
      var inner = outer.data;
      if (typeof inner === "string" && window.CryptoJS) {
        inner = JSON.parse(
          CryptoJS.AES.decrypt(inner, API_KEY).toString(CryptoJS.enc.Utf8)
        );
      }
      if (inner && inner.status != null) return inner;
      return outer;
    } catch (e) {
      return null;
    }
  }

  function playerIframes() {
    return Array.prototype.slice.call(document.querySelectorAll(IFRAME_SEL));
  }

  function pokeResize(iframe) {
    try {
      if (iframe && iframe.contentWindow) {
        iframe.contentWindow.dispatchEvent(new Event("resize"));
      }
    } catch (e) {}
  }

  function pokeAllPlayers() {
    playerIframes().forEach(pokeResize);
  }

  function pokePlayer(iframe) {
    if (!iframe) return;
    function run() {
      pokeResize(iframe);
      [120, 400, 900, 1800].forEach(function (ms) {
        setTimeout(function () {
          pokeResize(iframe);
        }, ms);
      });
    }
    if (iframe.dataset.tvLoadHooked) {
      run();
      return;
    }
    iframe.dataset.tvLoadHooked = "1";
    iframe.addEventListener("load", run);
  }

  var egressFetched = false;

  function fetchTvEgressIp(cb) {
    if (egressFetched) {
      if (cb) cb(window.__STONEEXCH_TV_EGRESS_IP__ || "");
      return;
    }
    try {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", "/api/casino-tv/egress-ip", true);
      xhr.onload = function () {
        egressFetched = true;
        try {
          var body = decryptApi(xhr.responseText);
          var ip = body && body.data && body.data.ip ? String(body.data.ip) : "";
          window.__STONEEXCH_TV_EGRESS_IP__ = validIp(ip) ? ip : "";
          if (cb) cb(window.__STONEEXCH_TV_EGRESS_IP__);
          return;
        } catch (e) {}
        if (cb) cb("");
      };
      xhr.onerror = function () {
        egressFetched = true;
        if (cb) cb("");
      };
      xhr.send();
    } catch (e) {
      egressFetched = true;
      if (cb) cb("");
    }
  }

  function ensureClientIp(cb) {
    // Prefer server TV egress (PC nano JWT ip) over browser public IP.
    if (validIp(window.__STONEEXCH_TV_EGRESS_IP__)) {
      if (cb) cb(window.__STONEEXCH_TV_EGRESS_IP__);
      return;
    }
    fetchTvEgressIp(function (egress) {
      if (validIp(egress)) {
        if (cb) cb(egress);
        return;
      }
      ensureBrowserIp(cb);
    });
  }

  function ensureBrowserIp(cb) {
    if (validIp(window.IP_ADDRESS)) {
      if (cb) cb(window.IP_ADDRESS);
      return;
    }
    try {
      var cached =
        sessionStorage.getItem("clientAddr") ||
        localStorage.getItem("clientAddr");
      if (validIp(cached)) {
        window.IP_ADDRESS = cached;
        if (cb) cb(cached);
        return;
      }
    } catch (e) {}
    fetch("/mock/ipify?format=json")
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.ip) {
          if (cb) cb(null);
          return;
        }
        window.IP_ADDRESS = j.ip;
        try {
          sessionStorage.setItem("clientAddr", j.ip);
          localStorage.setItem("clientAddr", j.ip);
        } catch (e) {}
        window.dispatchEvent(
          new CustomEvent("stoneexch:client-ip", { detail: j.ip })
        );
        if (cb) cb(j.ip);
      })
      .catch(function () {
        if (cb) cb(null);
      });
  }

  function buildTvUrl(gtype, token, ip) {
    // Live casino: token only — do not append ?ip= (JWT ip is minted by kamalo;
    // viewer ?ip= races with SPA and is not required for 8893 PC-egress nano-ws).
    // Cache-bust so newmediaplayer remints nanocosmos JWT (60s TTL) on each refresh.
    return (
      "/newmediaplayer/" +
      gtype +
      "/" +
      token +
      "?_tvcb=" +
      String(Date.now())
    );
  }

  function tvPath(url) {
    return String(url || "").split("?")[0];
  }

  function applyTvUrl(iframe, url, force) {
    if (!iframe || !url) return;
    iframe.__stoneexchTvUrl = url;
    var cur = iframe.getAttribute("src") || "";
    if (!force && tvPath(cur) === tvPath(url) && cur !== "about:blank" && !/[?&]ip=/i.test(cur)) {
      pokePlayer(iframe);
      return;
    }
    iframe.__tvAllowSrc = true;
    iframe.setAttribute("src", "about:blank");
    setTimeout(function () {
      iframe.__tvAllowSrc = true;
      iframe.setAttribute("src", url);
      iframe.__tvAllowSrc = false;
      pokePlayer(iframe);
    }, 50);
  }

  function lockLiveCasinoIframe(iframe) {
    if (!iframe || iframe.__tvSrcLocked) return;
    iframe.__tvSrcLocked = true;
    var orig = iframe.setAttribute.bind(iframe);
    iframe.setAttribute = function (name, value) {
      if (String(name).toLowerCase() === "src" && onLiveCasinoPage()) {
        var v = String(value || "");
        if (!iframe.__tvAllowSrc && lastUrl && isPlayerSrc(v) && v !== lastUrl) {
          return orig.call(iframe, name, lastUrl);
        }
      }
      return orig.apply(iframe, arguments);
    };
  }

  function scheduleRefresh(delay, force) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      refreshTvToken(!!force);
    }, delay == null ? 80 : delay);
  }

  function refreshTvToken(force) {
    if (!onLiveCasinoPage()) return;
    if (isDemoSession()) {
      blankCasinoTv();
      return;
    }
    // Staff decision overwrite flash — keep TV blank/paused (no API video).
    if (window.__STONEEXCH_CASINO_TV_BLANK__) {
      blankCasinoTv();
      return;
    }
    var gtype = casinoGtype();
    if (!gtype || gtype.charAt(0) === "v") return;
    if (refreshing) {
      refreshQueued = true;
      return;
    }
    refreshing = true;

    ensureClientIp(function (ip) {
      var xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/front/casino/launchother", true);
      xhr.setRequestHeader("Content-Type", "application/json");
      var tok = getAuthToken();
      if (tok) xhr.setRequestHeader("Authorization", "Bearer " + tok);

      xhr.onload = function () {
        refreshing = false;
        if (xhr.status !== 200) {
          if (refreshQueued) {
            refreshQueued = false;
            scheduleRefresh(500, true);
          }
          return;
        }
        var body = decryptApi(xhr.responseText);
        var token =
          body && body.data && body.data.token ? body.data.token : null;
        if (!token) return;

        var url = buildTvUrl(gtype, token, "");
        var mustForce = !!force;
        lastToken = token;
        lastUrl = url;

        playerIframes().forEach(function (iframe) {
          applyTvUrl(iframe, url, mustForce);
        });

        refreshQueued = false;
      };

      xhr.onerror = function () {
        refreshing = false;
      };

      var payload = { id: "tv" };
      if (tok) payload.token = tok;
      xhr.send(JSON.stringify(payload));
    });
  }

  function hookIframe(iframe) {
    if (!iframe || iframe.dataset.tvHooked) return;
    iframe.dataset.tvHooked = "1";
    iframe.setAttribute("allow", "autoplay; fullscreen; encrypted-media");
    iframe.setAttribute("allowfullscreen", "true");
    if (onLiveCasinoPage()) lockLiveCasinoIframe(iframe);

    var mo = new MutationObserver(function () {
      var src = iframe.getAttribute("src") || "";
      if (onLiveCasinoPage() && lastUrl) {
        if (src && src !== "about:blank" && src !== lastUrl) {
          iframe.__tvAllowSrc = true;
          iframe.setAttribute("src", lastUrl);
          iframe.__tvAllowSrc = false;
        }
        return;
      }
      if (!isPlayerSrc(src)) return;
      var want = iframe.__stoneexchTvUrl;
      if (want && src !== want && src !== "about:blank") {
        applyTvUrl(iframe, want, true);
        return;
      }
      if (onVirtualCricketPage()) {
        var egress =
          (validIp(window.__STONEEXCH_TV_EGRESS_IP__) &&
            window.__STONEEXCH_TV_EGRESS_IP__) ||
          "";
        if (egress) {
          var fixed = rewriteNanoPlayerSrc(src, egress);
          if (fixed && fixed !== src) applyTvUrl(iframe, fixed, true);
        }
        return;
      }
      if (!want && src !== "about:blank" && onLiveCasinoPage() && !lastUrl) {
        iframe.__tvAllowSrc = true;
        iframe.setAttribute("src", "about:blank");
        iframe.__tvAllowSrc = false;
        scheduleRefresh(0, true);
      }
    });
    mo.observe(iframe, { attributes: true, attributeFilter: ["src"] });
  }

  function scanNow() {
    if (scanning) return;
    if (!onNanoTvPage()) return;
    if (isDemoSession()) {
      blankCasinoTv();
      return;
    }
    if (window.__STONEEXCH_CASINO_TV_BLANK__) {
      blankCasinoTv();
      return;
    }
    scanning = true;
    ensureClientIp(function (ip) {
      try {
        if (onVirtualCricketPage()) {
          var made = ensureVirtualCricketIframe();
          if (made) hookIframe(made);
        }
        playerIframes().forEach(function (iframe) {
          hookIframe(iframe);
          if (onVirtualCricketPage()) {
            var want = virtualCricketTvUrl();
            var src0 = iframe.getAttribute("src") || "";
            if (want) {
              applyTvUrl(
                iframe,
                want,
                src0.indexOf("/newmediaplayer/cricketv") === -1
              );
              lastUrl = want;
              return;
            }
            if (isPlayerSrc(src0) && validIp(ip)) {
              var fixed = rewriteNanoPlayerSrc(src0, ip);
              if (fixed && fixed !== src0) {
                applyTvUrl(iframe, fixed, true);
                lastUrl = fixed;
              }
            }
            return;
          }
          if (lastUrl && onLiveCasinoPage()) {
            applyTvUrl(iframe, lastUrl, false);
          } else if (
            onLiveCasinoPage() &&
            isPlayerSrc(iframe.getAttribute("src") || "") &&
            !lastUrl
          ) {
            iframe.setAttribute("src", "about:blank");
            scheduleRefresh(0, true);
          }
        });
      } finally {
        scanning = false;
      }
    });
  }

  function scan() {
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      scanNow();
    }, 120);
  }

  // TV container styling removed — keep original scraped website's CSS as-is.

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scan);
  } else {
    scan();
  }

  window.addEventListener("stoneexch:casino-tv-blank", function (ev) {
    var blank = ev && ev.detail && ev.detail.blank;
    if (blank) {
      blankCasinoTv();
      return;
    }
    if (!onNanoTvPage() || isDemoSession()) return;
    if (onLiveCasinoPage()) scheduleRefresh(80, true);
    else scan();
  });

  window.addEventListener("stoneexch:client-ip", function () {
    if (onLiveCasinoPage()) {
      if (!lastUrl) scheduleRefresh(100, true);
      return;
    }
    if (onVirtualCricketPage()) scan();
  });

  window.addEventListener("resize", function () {
    if (!onNanoTvPage()) return;
    if (resizePokeTimer) return;
    resizePokeTimer = setTimeout(function () {
      resizePokeTimer = null;
      pokeAllPlayers();
      if (onVirtualCricketPage()) scan();
    }, 150);
  });

  window.addEventListener("pageshow", function () {
    if (!onNanoTvPage()) return;
    if (onLiveCasinoPage()) scheduleRefresh(100, true);
    else scan();
  });

  if (onLiveCasinoPage()) {
    scheduleRefresh(0, true);
    // Nanocosmos JWT TTL ≈ 60s — reload player HTML before expiry.
    setInterval(function () {
      refreshTvToken(true);
    }, 40000);
  } else if (onVirtualCricketPage()) {
    scan();
    setTimeout(scan, 400);
    setTimeout(scan, 1500);
  }

  new MutationObserver(scan).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  window.__stoneexchRescanCasinoTv = function () {
    scanNow();
  };
})();
