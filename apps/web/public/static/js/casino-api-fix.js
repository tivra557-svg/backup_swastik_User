(function () {
  if (window.__CASINO_API_FIX__) return;
  window.__CASINO_API_FIX__ = true;
  // Live API feed only — timer/lock/suspend/results. TV scripts stay, no stream polling here.
  window.__STONEEXCH_CASINO_DATA_ONLY__ = true;
  var DATA_POLL_MS = 3500;
  var RESULTS_POLL_MS = 10000;
  var DOM_APPLY_MS = 2000;

  (function injectCasinoTimerFixStyles() {
    if (document.getElementById("stoneexch-casino-timer-fix")) return;
    var style = document.createElement("style");
    style.id = "stoneexch-casino-timer-fix";
    style.textContent = [
      ".casino-video .flip-clock-wrapper ~ .flip-clock-wrapper,",
      ".casino-video-box .flip-clock-wrapper ~ .flip-clock-wrapper,",
      ".video-box-container .flip-clock-wrapper ~ .flip-clock-wrapper {",
      "  display: none !important;",
      "  visibility: hidden !important;",
      "  pointer-events: none !important;",
      "}",
      ".casino-header .casino-name ~ .casino-name,",
      ".casino-title-header-mobile .casino-name ~ .casino-name {",
      "  display: none !important;",
      "}",
      ".stoneexch-casino-title-fix {",
      "  display: none !important;",
      "}",
      "@media (max-width: 1199.98px) {",
      "  .casino-header ~ .casino-video .casino-video-title .casino-name,",
      "  .casino-header ~ .casino-video-box .casino-video-title .casino-name,",
      "  .casino-detail .casino-header ~ * .casino-video-title .casino-name {",
      "    display: none !important;",
      "  }",
      "}",
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
  })();

  function str(v) {
    return v == null ? "" : String(v);
  }

  var CRICKET_GTYPES = {
    cricketv3: 1,
    superover: 1,
    superover2: 1,
    superover3: 1,
  };

  // Browser JSON.parse truncates integers > Number.MAX_SAFE_INTEGER (dolidana
  // 18-digit side mids → …000). Quote mid/rid/gmid digit literals before parse.
  function parseJsonPreserveBigIds(text) {
    var raw = String(text == null ? "" : text);
    try {
      raw = raw.replace(
        /("(mid|rid|gmid|marketId)"\s*:\s*)(\d{16,})/g,
        function (_m, prefix, _key, digits) {
          return prefix + '"' + digits + '"';
        }
      );
      return JSON.parse(raw);
    } catch (e) {
      return JSON.parse(String(text == null ? "" : text));
    }
  }

  function stringifyBigIds(obj) {
    if (!obj || typeof obj !== "object") return obj;
    if (Array.isArray(obj)) {
      obj.forEach(stringifyBigIds);
      return obj;
    }
    ["mid", "rid", "gmid", "marketId"].forEach(function (k) {
      if (obj[k] != null && typeof obj[k] !== "object") {
        var s = String(obj[k]);
        if (/^\d{16,}$/.test(s)) obj[k] = s;
      }
    });
    Object.keys(obj).forEach(function (k) {
      if (obj[k] && typeof obj[k] === "object") stringifyBigIds(obj[k]);
    });
    return obj;
  }

  function normalizeDetails(obj) {
    if (!obj || typeof obj !== "object") return obj;
    var gtype = str(obj.gtype).toLowerCase();
    // Dolidana dice: empty card must stay empty (not placeholder "1").
    if (gtype === "dolidana") {
      obj.card = str(obj.card || "");
    } else {
      obj.card = str(obj.card || "1");
    }
    obj.rdesc = str(obj.rdesc);
    obj.win = str(obj.win);
    obj.gtype = str(obj.gtype);
    if (obj.mid != null && /^\d{16,}$/.test(String(obj.mid))) {
      obj.mid = String(obj.mid);
    }
    if (obj.rid != null && /^\d{16,}$/.test(String(obj.rid))) {
      obj.rid = String(obj.rid);
    } else {
      obj.rid = obj.rid != null ? obj.rid : obj.mid;
    }
    obj.mtime = str(obj.mtime);
    // Never invent win|{sum} for dolidana — SPA paints it into Turn.
    // Lucky5/7 need High Card#Odd#Red#7 — thin win|N blanks Odd/Even/Color/Card.
    if (!obj.rdesc && obj.win && gtype !== "dolidana") {
      if (
        !(
          gtype === "lucky5" ||
          gtype.indexOf("lucky5") === 0 ||
          gtype === "lucky7" ||
          gtype.indexOf("lucky7") === 0 ||
          gtype.indexOf("vlucky") === 0 ||
          gtype.indexOf("plucky") === 0 ||
          gtype.indexOf("tlucky") === 0
        )
      ) {
        obj.rdesc = "win|" + obj.win;
      }
    }
    if (CRICKET_GTYPES[obj.gtype] && !Array.isArray(obj.score)) {
      obj.score = [];
    }
    if (obj.winnat == null) obj.winnat = str(obj.winnat);
    return obj;
  }

  function isCasinoData2Url(url) {
    url = String(url || "");
    return url.indexOf("/casino/data2") !== -1 || url.indexOf("/vcasino/data2") !== -1;
  }

  function isLastResultsUrl(url) {
    url = String(url || "");
    return url.indexOf("/lastresultsnew") !== -1 || url.indexOf("/casinoresults") !== -1;
  }

  function isAllMarketsSuspended(bucket) {
    if (!bucket || typeof bucket !== "object") return false;
    var timer = casinoTimerTarget(bucket);
    var sub = (timer && timer.sub) || bucket.sub;
    if (!Array.isArray(sub) || !sub.length) return false;
    for (var i = 0; i < sub.length; i++) {
      var item = sub[i];
      if (!item || typeof item !== "object") continue;
      var st = String(item.gstatus || item.status || "").toUpperCase();
      if (st !== "SUSPENDED" && st !== "CLOSED" && st !== "LOCK" && st !== "LOCKED") {
        return false;
      }
    }
    return true;
  }

  function normalizeCasinoSubMarkets(bucket) {
    if (!bucket || typeof bucket !== "object") return;
    var timer = casinoTimerTarget(bucket);
    var sub = (timer && timer.sub) || bucket.sub;
    if (!Array.isArray(sub)) return;
    for (var i = 0; i < sub.length; i++) {
      var row = sub[i];
      if (!row || typeof row !== "object") continue;
      if (row.gstatus != null) row.gstatus = String(row.gstatus).toUpperCase();
      if (row.gval != null) row.gval = String(row.gval);
      if (row.b != null && row.b === 0) row.b = 0;
      if (row.l != null && row.l === 0) row.l = 0;
    }
  }

  function encryptApiPayloadObj(payload) {
    if (!window.CryptoJS) return null;
    try {
      return CryptoJS.AES.encrypt(JSON.stringify(payload), API_KEY).toString();
    } catch (e) {
      return null;
    }
  }

  function isBookmakerCasinoData(data) {
    return (
      data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      data.t1 &&
      typeof data.t1 === "object" &&
      !Array.isArray(data.t1) &&
      Array.isArray(data.t2)
    );
  }

  function casinoTimerTarget(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (isBookmakerCasinoData(data)) return data.t1;
    return data;
  }

  function applyClientTimerTick(data) {
    if (!data || typeof data !== "object") return data;
    var bucket = data.data;
    if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) return data;
    var timer = casinoTimerTarget(bucket);
    if (!timer) return data;
    var mid = timer.mid != null ? timer.mid : timer.gmid;
    var serverLt = parseInt(timer.lt, 10);
    if (isNaN(serverLt) || serverLt < 0) return data;
    if (serverLt === 0 && isAllMarketsSuspended(bucket)) {
      timer.lt = 0;
      return data;
    }
    var now = Date.now();
    var state = window.__STONEEXCH_CASINO_LT_STATE__ || {};
    if (state.mid === mid && state.serverLt === serverLt && state.ts) {
      var elapsed = Math.floor((now - state.ts) / 1000);
      var adjusted = serverLt - elapsed;
      if (adjusted <= 0 && isAllMarketsSuspended(bucket)) {
        timer.lt = 0;
      } else {
        timer.lt = adjusted > 0 ? adjusted : Math.max(1, 10 - (elapsed % 10));
      }
    } else {
      window.__STONEEXCH_CASINO_LT_STATE__ = { mid: mid, serverLt: serverLt, ts: now };
      timer.lt = serverLt;
    }
    return data;
  }

  function normalizePayload(data, url) {
    if (!data || typeof data !== "object") return data;
    stringifyBigIds(data);
    if (data.t1) normalizeDetails(data.t1);
    if (data.data && typeof data.data === "object" && !Array.isArray(data.data)) {
      if (isBookmakerCasinoData(data.data)) {
        normalizeDetails(data.data.t1);
      } else {
        if (data.data.rdesc == null) data.data.rdesc = str(data.data.rdesc);
        if (data.data.card == null) data.data.card = str(data.data.card || "1");
        if (data.data.win == null) data.data.win = str(data.data.win);
        normalizeCasinoSubMarkets(data.data);
      }
      // lastresultsnew: force mid strings (scrape parity / JS safe ints).
      if (Array.isArray(data.data.res)) {
        data.data.res.forEach(function (item) {
          if (item && item.mid != null) item.mid = String(item.mid);
        });
      }
    }
    if (isLastResultsUrl(url) && data.data && Array.isArray(data.data.res)) {
      data.data.res.forEach(function (item) {
        if (item && item.mid != null) item.mid = String(item.mid);
      });
    }
    if (isCasinoData2Url(url)) {
      applyClientTimerTick(data);
    }
    return data;
  }

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";

  function decodeApiPayload(data) {
    try {
      if (!data || typeof data !== "object") return data;
      if (typeof data.data === "string" && window.CryptoJS) {
        var bytes = CryptoJS.AES.decrypt(data.data, API_KEY);
        var plain = bytes.toString(CryptoJS.enc.Utf8);
        return stringifyBigIds(parseJsonPreserveBigIds(plain));
      }
    } catch (e) {}
    return data;
  }

  function patchJson(text, url) {
    try {
      var outer = parseJsonPreserveBigIds(text);
      var decoded = decodeApiPayload(outer);
      if (typeof outer.data === "string" && (!decoded || typeof decoded !== "object")) {
        return text;
      }
      var base = decoded && typeof decoded === "object" ? decoded : outer;
      var normalized = normalizePayload(base, url);
      var out;
      if (decoded && typeof outer.data === "string") {
        var enc = encryptApiPayloadObj(normalized);
        if (!enc) return text;
        out = JSON.stringify({ data: enc });
      } else {
        out = JSON.stringify(normalized);
      }
      // Must return re-encrypted wire form — plaintext breaks SPA decrypt for
      // accstatepopup / lastresults and can leave the result modal half-empty.
      return out;
    } catch (e) {
      return text;
    }
  }

  function casinoApiPrefix() {
    var gtype = currentCasinoGtype();
    return gtype && String(gtype).charAt(0) === "v"
      ? "/api/front/vcasino/"
      : "/api/front/casino/";
  }

  function casinoApiPath(type) {
    var prefix = casinoApiPrefix();
    if (type === "lastresultsnew") return prefix + "lastresultsnew";
    return prefix + "data2";
  }

  function ingestCasinoLive(type, rawText) {
    if (!rawText) return;
    try {
      var payload = normalizePayload(
        decodeApiPayload(parseJsonPreserveBigIds(rawText)),
        casinoApiPath(type)
      );
      broadcastCasinoPayload(type, payload);
    } catch (e) {
      showGameLayoutComponents();
    }
  }

  function shouldPatch(url) {
    url = String(url || "");
    return (
      url.indexOf("/accstatepopup") !== -1 ||
      url.indexOf("/casinoresults") !== -1 ||
      url.indexOf("/casino/data2") !== -1 ||
      url.indexOf("/vcasino/data2") !== -1 ||
      url.indexOf("/lastresultsnew") !== -1
    );
  }

  function currentCasinoGtype() {
    var match = String(location.pathname || "").match(/\/casino\/([^/?#]+)/i);
    var gtype = match && match[1] ? String(match[1]).toLowerCase() : "";
    return gtype && gtype !== "all" && gtype !== "list" ? gtype : "";
  }

  var CASINO_NAME_MAP = {
    goal: "GOAL",
    teen62: "V VIP TEENPATTI 1-DAY",
    worli3: "MATKA",
    dolidana: "Doli Dana",
    mogambo: "MOGAMBO",
    poison: "POISON TEENPATTI ONE DAY",
    poison20: "TEENPATTI POISON 20-20",
    teenunique: "UNIQUE TEENPATTI",
    lucky6: "LUCKY 6",
    lucky7: "LUCKY 7",
    lucky5: "LUCKY 5",
    lucky15: "LUCKY 15",
    dt20: "20-20 DRAGON TIGER",
    superover2: "SUPER OVER 2",
    superover: "SUPER OVER",
    superover3: "MINI SUPER OVER",
    cricketv3: "CRICKET",
    aaa: "AMAR AKBAR ANTHONY",
    btable: "BOLLYWOOD CASINO",
    roulette: "ROULETTE",
    roulette12: "GOLDEN ROULETTE",
    roulette13: "ROULETTE",
    teen20: "20-20 TEENPATTI",
    teen: "TEENPATTI 1-DAY",
    teen20v1: "20-20 TEENPATTI VIP1",
    teen1day: "TEENPATTI 1-DAY",
    vteen: "V-TEENPATTI 1-DAY",
    vteen20: "V-20-20 TEENPATTI",
    vdtl20: "V-20-20 D T L",
    vlucky7: "V-LUCKY 7",
    vaaa: "V-AMAR AKBAR ANTHONY",
    vbtable: "V-BOLLYWOOD CASINO",
    vdt6: "V-1 DAY DRAGON TIGER",
    vtrio: "V-TRIO",
    vteenmuf: "V-MUFLIS TEENPATTI",
  };

  function titleCaseGtype(gtype) {
    return String(gtype || "")
      .replace(/^v(?=[a-z])/, "V ")
      .replace(/([a-z])(\d)/g, "$1 $2")
      .replace(/(\d)([a-z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, function (ch) {
        return ch.toUpperCase();
      })
      .trim();
  }

  function casinoTitleFromPayload(payload) {
    var bucket = casinoLiveBucket(payload) || {};
    var inner = isBookmakerCasinoData(bucket) ? bucket.t1 : bucket;
    var direct =
      inner.gname ||
      inner.mname ||
      inner.cname ||
      inner.ename ||
      bucket.gname ||
      bucket.mname ||
      bucket.cname ||
      (payload && (payload.gname || payload.mname || payload.cname));
    var title = String(direct || "").trim();
    if (!title || /^[0-9]+$/.test(title)) {
      var gtype = currentCasinoGtype() || String(bucket.gtype || "").toLowerCase();
      title = CASINO_NAME_MAP[gtype] || titleCaseGtype(gtype);
    }
    return title ? title.toUpperCase() : "";
  }

  function primaryCasinoNameEl() {
    return document.querySelector(".casino-header > .casino-name");
  }

  function collapseDoubledTitle(text) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return t;
    var compact = t.replace(/\s+/g, "");
    if (compact.length > 4 && compact.length % 2 === 0) {
      var half = compact.slice(0, compact.length / 2);
      if (half + half === compact) return half;
    }
    var m = t.match(/^(.+?)\s*\1\s*$/i);
    if (m && m[1]) return m[1].trim();
    return t;
  }

  var headerDedupeTimer = null;
  function dedupeCasinoHeaderTitle(payload) {
    try {
      document.querySelectorAll(".stoneexch-casino-title-fix").forEach(function (node) {
        node.remove();
      });

      var primary = primaryCasinoNameEl();
      if (!primary) return;

      document.querySelectorAll(".casino-name").forEach(function (node) {
        if (node === primary || primary.contains(node)) return;
        node.style.display = "none";
        node.setAttribute("aria-hidden", "true");
      });

      document.querySelectorAll(".casino-video-title .casino-name").forEach(function (node) {
        if (node === primary || primary.contains(node)) return;
        node.style.display = "none";
        node.setAttribute("aria-hidden", "true");
      });

      var seenText = false;
      var child = primary.firstChild;
      while (child) {
        var next = child.nextSibling;
        if (child.nodeType === 1) {
          var tag = String(child.tagName || "").toLowerCase();
          if (tag === "a" || (child.querySelector && child.querySelector("a"))) break;
          if (child.classList && child.classList.contains("stoneexch-casino-title-fix")) {
            primary.removeChild(child);
            child = next;
            continue;
          }
          break;
        }
        if (child.nodeType === 3) {
          var raw = String(child.textContent || "");
          var trimmed = raw.replace(/\s+/g, " ").trim();
          if (!trimmed) {
            primary.removeChild(child);
          } else if (seenText) {
            primary.removeChild(child);
          } else {
            seenText = true;
            var fixed = collapseDoubledTitle(trimmed);
            var gtype = currentCasinoGtype();
            var mapped = (gtype && CASINO_NAME_MAP[gtype]) || "";
            if (mapped && trimmed.toUpperCase().indexOf(mapped) >= 0 && trimmed.length > mapped.length + 2) {
              fixed = mapped;
            }
            if (payload && /^[0-9]+$/.test(fixed)) {
              var fromApi = casinoTitleFromPayload(payload);
              if (fromApi) fixed = fromApi;
            }
            if (fixed !== trimmed) child.textContent = fixed;
          }
        }
        child = next;
      }
    } catch (e) {}
  }

  function scheduleCasinoHeaderDedupe(payload) {
    if (headerDedupeTimer) return;
    headerDedupeTimer = setTimeout(function () {
      headerDedupeTimer = null;
      dedupeCasinoHeaderTitle(payload);
    }, 40);
  }

  function applyCasinoHeaderTitle(payload) {
    scheduleCasinoHeaderDedupe(payload);
  }

  function installCasinoHeaderDedupeWatch() {
    if (window.__STONEEXCH_CASINO_HEADER_DEDUPE__) return;
    if (!currentCasinoGtype()) return;
    window.__STONEEXCH_CASINO_HEADER_DEDUPE__ = true;
    scheduleCasinoHeaderDedupe();
    var hooked = false;
    var hookTimer = setInterval(function () {
      var header = document.querySelector(".casino-header");
      if (!header || hooked) {
        if (hooked) clearInterval(hookTimer);
        return;
      }
      try {
        new MutationObserver(function () {
          scheduleCasinoHeaderDedupe();
        }).observe(header, { childList: true, subtree: true, characterData: true });
        hooked = true;
        clearInterval(hookTimer);
      } catch (e) {}
    }, 250);
    setInterval(function () {
      if (currentCasinoGtype()) scheduleCasinoHeaderDedupe();
    }, 1500);
  }

  function needsCasinoGtype(url) {
    url = String(url || "");
    return (
      (url.indexOf("/casino/data2") !== -1 ||
        url.indexOf("/vcasino/data2") !== -1 ||
        url.indexOf("/casino/lastresultsnew") !== -1 ||
        url.indexOf("/vcasino/lastresultsnew") !== -1) &&
      url.indexOf("gtype=") === -1
    );
  }

  function appendCasinoGtype(url) {
    if (!needsCasinoGtype(url)) return url;
    var gtype = currentCasinoGtype();
    if (!gtype) return url;
    try {
      var parsed = new URL(String(url), location.origin);
      parsed.searchParams.set("gtype", gtype);
      parsed.searchParams.set("_cb", Date.now());
      if (/^https?:\/\//i.test(String(url))) return parsed.href;
      return parsed.pathname + parsed.search + parsed.hash;
    } catch (e) {
      return (
        url +
        (String(url).indexOf("?") === -1 ? "?" : "&") +
        "gtype=" +
        encodeURIComponent(gtype) +
        "&_cb=" +
        Date.now()
      );
    }
  }

  function casinoLiveUrl(path) {
    var gtype = currentCasinoGtype();
    if (!gtype) return "";
    var parsed = new URL(path, location.origin);
    parsed.searchParams.set("gtype", gtype);
    parsed.searchParams.set("_cb", Date.now());
    return parsed.pathname + parsed.search;
  }

  function broadcastCasinoPayload(type, payload) {
    try {
      window.__STONEEXCH_CASINO_LIVE__ = window.__STONEEXCH_CASINO_LIVE__ || {};
      window.__STONEEXCH_CASINO_LIVE__[type] = {
        gtype: currentCasinoGtype(),
        payload: payload,
        updatedAt: Date.now(),
      };
      window.dispatchEvent(
        new CustomEvent("stoneexch:casino-live", {
          detail: window.__STONEEXCH_CASINO_LIVE__[type],
        })
      );
      if (type === "data2") {
        var liveData = payload && payload.data;
        if (
          liveData &&
          typeof liveData === "object" &&
          !Array.isArray(liveData) &&
          !Object.keys(liveData).length
        ) {
          hideCasinoLoadingNodes();
          forceCasinoLayoutReady();
          showGameLayoutComponents();
          return;
        }
        // Staff casino-decision: blank/pause TV only when this mid's real result
        // is overwritten (manualBlank). Next live mid clears the flag.
        try {
          var blank =
            liveData &&
            typeof liveData === "object" &&
            !Array.isArray(liveData) &&
            (liveData.manualBlank === true ||
              liveData.manualBlank === 1 ||
              liveData.manualBlank === "1");
          window.__STONEEXCH_CASINO_TV_BLANK__ = !!blank;
          window.dispatchEvent(
            new CustomEvent("stoneexch:casino-tv-blank", {
              detail: { blank: !!blank, mid: liveData && liveData.mid },
            })
          );
        } catch (eBlank) {}
        applyCasinoDomPayload(payload);
      }
      if (type === "lastresultsnew") {
        showGameLayoutComponents();
        try {
          paintManualDecisionLastResultIcons(
            payload && payload.data && payload.data.res
          );
        } catch (eLr) {}
        try {
          window.dispatchEvent(
            new CustomEvent("stoneexch:casino-lastresults", {
              detail: {
                res: (payload && payload.data && payload.data.res) || [],
                gtype: currentCasinoGtype(),
              },
            })
          );
        } catch (eEv) {}
      }
    } catch (e) {}
  }

  /** Staff decision: overwrite ONLY decision mids' golay. Never blank others.
   *  Stale delayed paints are cancelled so O/L never jumps to wrong positions. */
  var _manualLastResPaintGen = 0;
  function paintManualDecisionLastResultIcons(res) {
    var gen = ++_manualLastResPaintGen;
    if (!Array.isArray(res) || !res.length) return;
    var hasManual = false;
    for (var i = 0; i < res.length; i++) {
      if (res[i] && res[i].manualDecision) {
        hasManual = true;
        break;
      }
    }
    // Bump gen even when no manual — cancels pending paints from prior decision.
    if (!hasManual) return;

    function shortLabel(it) {
      var nat = String((it && (it.nat || it.winnat)) || "").trim();
      if (nat) {
        var low = nat.toLowerCase();
        if (low.indexOf("low") === 0) return "L";
        if (low.indexOf("high") === 0) return "H";
        if (low === "even") return "E";
        if (low === "odd") return "O";
        if (low.indexOf("player a") === 0) return "A";
        if (low.indexOf("player b") === 0) return "B";
        if (low.indexOf("dragon") === 0) return "D";
        if (low.indexOf("tiger") === 0) return "T";
        if (low.indexOf("andar") === 0) return "A";
        if (low.indexOf("bahar") === 0) return "B";
        if (low === "tie" || low.indexOf("tie") === 0) return "T";
        if (low === "red") return "R";
        if (low === "black") return "B";
        if (/^\d+$/.test(nat)) return nat.length <= 2 ? nat : nat.slice(-2);
        if (nat.length <= 2) return nat.toUpperCase();
        return nat.charAt(0).toUpperCase();
      }
      var w = it && it.win != null ? String(it.win) : "";
      if (w === "0" || w === "1" || w === "2") return w === "0" ? "T" : w === "1" ? "L" : "H";
      return "";
    }

    function sideClass(it) {
      var w = it && it.win != null ? String(it.win) : "";
      var low = String((it && (it.nat || it.winnat)) || "").toLowerCase();
      if (
        w === "2" ||
        low.indexOf("player b") === 0 ||
        low.indexOf("high") === 0 ||
        low.indexOf("tiger") === 0 ||
        low.indexOf("bahar") === 0 ||
        low.indexOf("banker") === 0
      ) {
        return "result-b";
      }
      return "result-a";
    }

    function paint() {
      if (gen !== _manualLastResPaintGen) return false;
      var roots = document.querySelectorAll(
        ".casino-last-results, .casino-video-last-results, .vcasino-last-results"
      );
      if (!roots.length) return false;
      for (var r = 0; r < roots.length; r++) {
        var raw = roots[r].querySelectorAll("span, a");
        var resultSpans = [];
        for (var s = 0; s < raw.length; s++) {
          var el0 = raw[s];
          if (!el0) continue;
          if (el0.classList && el0.classList.contains("result-more")) continue;
          resultSpans.push(el0);
        }
        for (var i = 0; i < res.length && i < resultSpans.length; i++) {
          var it = res[i];
          if (!it || !it.manualDecision) continue;
          var label = shortLabel(it);
          if (!label) continue;
          var el = resultSpans[i];
          // Never clear — only overwrite decision mid's letter.
          if (String(el.textContent || "").trim() !== label) {
            el.textContent = label;
          }
          if (el.classList) {
            el.classList.add("result");
            el.classList.remove("result-a", "result-b");
            el.classList.add(sideClass(it));
          }
        }
      }
      return true;
    }

    paint();
    setTimeout(paint, 50);
    setTimeout(paint, 200);
    setTimeout(paint, 500);
  }

  function casinoLiveBucket(payload) {
    var data = payload && payload.data;
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  }

  function liveTimerValue(payload) {
    var bucket = casinoLiveBucket(payload);
    var timer = casinoTimerTarget(bucket);
    if (!timer) return null;
    var lt = parseInt(timer.lt, 10);
    if (isNaN(lt) || lt < 0) return null;
    if (lt === 0) return 0;
    return Math.max(1, lt);
  }

  function hideBookmakerTvWhenDisabled(payload) {
    var bucket = casinoLiveBucket(payload);
    if (!isBookmakerCasinoData(bucket)) return;
    var t1 = bucket.t1 || {};
    if (t1.tv !== false && t1.gtv !== 0 && t1.gtv !== "0") return;
    try {
      document.querySelectorAll(
        ".super-over .casino-video iframe, .super-over2 .casino-video iframe, .super-over3 .casino-video iframe, .cricketv3 .casino-video iframe"
      ).forEach(function (iframe) {
        iframe.style.display = "none";
      });
      document.querySelectorAll(
        ".super-over .casino-video-box, .super-over2 .casino-video-box, .super-over3 .casino-video-box, .cricketv3 .casino-video-box, .super-over .video-box-container, .super-over2 .video-box-container, .super-over3 .video-box-container, .cricketv3 .video-box-container"
      ).forEach(function (box) {
        box.style.minHeight = "0";
        box.style.background = "transparent";
      });
    } catch (e) {}
  }

  function applyCasinoDomPayload(payload) {
    var bucket = casinoLiveBucket(payload);
    if (!bucket) return;
    forceCasinoLayoutReady();
    applyCasinoHeaderTitle(payload);
    hideBookmakerTvWhenDisabled(payload);
    hideCasinoLoadingNodes();
    paintTimerDigits(liveTimerValue(payload));
  }

  function casinoVisualContainers() {
    return Array.prototype.slice.call(
      document.querySelectorAll(
        ".casino-video, .casino-video-box, .video-box-container, .casino-container, .casino-detail, .casino-page"
      )
    );
  }

  function hideCasinoLoadingNodes() {
    try {
      document.documentElement.classList.add("stoneexch-casino-live-ready");
      var nodes = document.querySelectorAll(
        ".loader, .loading, .spinner, .spinner-border, .preloader, .page-loader, .casino-loader, [class*='loader'], [class*='spinner'], [class*='Loading']"
      );
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (!n || !n.style) continue;
        n.style.pointerEvents = "none";
        n.style.opacity = "0";
        n.style.display = "none";
      }
      hideCasinoVideoOverlay();
      casinoVisualContainers().forEach(function (box) {
        Array.prototype.slice.call(box.querySelectorAll("*")).forEach(function (el) {
          if (!el || !el.style) return;
          var txt = String(el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
          if ((txt === "loading..." || txt === "loading") && el.children.length === 0) {
            el.style.display = "none";
          }
        });
      });
    } catch (e) {}
  }

  function hideCasinoVideoOverlay() {
    try {
      document.querySelectorAll(".casino-video, .casino-video-box, .video-box-container").forEach(
        function (box) {
          if (!box || !box.querySelectorAll) return;
          var hasLiveFrame = false;
          box.querySelectorAll("iframe").forEach(function (iframe) {
            var src = String(iframe.getAttribute("src") || "");
            if (src.indexOf("newmediaplayer") >= 0 || src.indexOf("mediaplayer") >= 0) {
              hasLiveFrame = true;
            }
          });
          box.querySelectorAll("div, span, img, svg, canvas").forEach(function (el) {
            if (!el || !el.style) return;
            if (el.querySelector && el.querySelector("iframe")) return;
            var cls = String(el.className || "").toLowerCase();
            if (
              cls.indexOf("load") >= 0 ||
              cls.indexOf("spin") >= 0 ||
              cls.indexOf("wait") >= 0
            ) {
              el.style.display = "none";
              el.style.opacity = "0";
            }
          });
          if (!hasLiveFrame) {
            box.style.background = "#111";
          }
        }
      );
    } catch (e) {}
  }

  function showGameLayoutComponents() {
    forceCasinoLayoutReady();
    hideCasinoLoadingNodes();
    hideCasinoVideoOverlay();
    try {
      document.querySelectorAll(
        ".casino-detail, .casino-container, .casino-table, .casino-odd-box, .casino-box, .casino-page"
      ).forEach(function (el) {
        if (!el || !el.style) return;
        el.style.visibility = "visible";
        el.style.opacity = "1";
        el.style.pointerEvents = "";
      });
    } catch (e) {}
  }

  function dedupeCasinoTimers() {
    try {
      document
        .querySelectorAll(".casino-video, .casino-video-box, .video-box-container")
        .forEach(function (box) {
          var clocks = box.querySelectorAll(".flip-clock-wrapper");
          for (var i = 1; i < clocks.length; i++) {
            clocks[i].style.display = "none";
            clocks[i].style.visibility = "hidden";
            clocks[i].setAttribute("aria-hidden", "true");
          }
        });
    } catch (e) {}
  }

  function flipClockFactory(clockEl) {
    if (!clockEl) return null;
    try {
      if (window.jQuery) {
        var fc = window.jQuery(clockEl).data("flipclock");
        if (fc) return fc;
      }
      if (clockEl._flipclock) return clockEl._flipclock;
    } catch (e) {}
    return null;
  }

  function paintTimerDigits(lt) {
    if (lt == null) return;
    dedupeCasinoTimers();
    try {
      var video =
        document.querySelector(".casino-video") ||
        document.querySelector(".casino-video-box") ||
        document.querySelector(".video-box-container");
      if (!video) return;

      var clock = video.querySelector(".flip-clock-wrapper");
      if (clock) {
        // Original FlipClock — sync via API only; do not rewrite flip-clock digit nodes.
        var factory = flipClockFactory(clock);
        if (factory && typeof factory.setTime === "function") {
          var current =
            factory.time && factory.time.time != null ? factory.time.time : null;
          if (current !== lt) factory.setTime(lt);
        }
        return;
      }

      var text = lt === 0 ? "00" : lt < 10 ? "0" + lt : String(lt);
      var fallback = video.querySelector(
        ".casino-timer, .game-timer, [class*='countdown']:not([class*='flip-clock'])"
      );
      if (fallback && !fallback.querySelector(".flip-clock-wrapper")) {
        fallback.textContent = text;
      }
    } catch (e) {}
  }

  function forceCasinoLayoutReady() {
    try {
      document.documentElement.classList.add("stoneexch-casino-live-retrying");
      var nodes = document.querySelectorAll(
        ".loader, .loading, .spinner, .spinner-border, .preloader, .page-loader"
      );
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (!n || !n.style) continue;
        var txt = String((n.textContent || "") + " " + (n.className || "")).toLowerCase();
        if (txt.indexOf("loading") !== -1 || txt.indexOf("spinner") !== -1 || txt.indexOf("loader") !== -1) {
          n.style.pointerEvents = "none";
          n.style.opacity = "0";
          n.style.display = "none";
        }
      }
    } catch (e) {}
  }

  var origFetch = window.fetch;
  var liveControllers = {};
  function fetchCasinoLive(type, path) {
    var url = casinoLiveUrl(path);
    if (!url || !origFetch) return;
    if (liveControllers[type]) {
      try {
        liveControllers[type].abort();
      } catch (e0) {}
    }
    var controller = window.AbortController ? new AbortController() : null;
    liveControllers[type] = controller;
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      forceCasinoLayoutReady();
      hideCasinoLoadingNodes();
      broadcastCasinoPayload(type, {
        status: "reconnecting",
        success: false,
        msg: "Live feed reconnecting",
        data: {},
      });
      if (controller) {
        try {
          controller.abort();
        } catch (e1) {}
      }
    }, 3500);
    origFetch(url, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      signal: controller ? controller.signal : undefined,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
      body: (function () {
        // Python/SPA parity: lastresults needs gType, data2 needs type.
        try {
          var g = currentCasinoGtype();
          if (!g) return undefined;
          var plain =
            type === "lastresultsnew" ? { gType: g } : { type: g };
          if (window.CryptoJS && typeof encryptApiPayloadObj === "function") {
            var enc = encryptApiPayloadObj(plain);
            if (enc) return JSON.stringify({ data: enc });
          }
          return JSON.stringify(plain);
        } catch (eBody) {
          return undefined;
        }
      })(),
    })
      .then(function (res) {
        if (!res || !res.ok) return null;
        return res.clone().text();
      })
      .then(function (text) {
        clearTimeout(timer);
        if (!text) {
          hideCasinoLoadingNodes();
          forceCasinoLayoutReady();
          return;
        }
        try {
          var payload = normalizePayload(
            decodeApiPayload(parseJsonPreserveBigIds(text)),
            casinoApiPath(type)
          );
          broadcastCasinoPayload(type, payload);
        } catch (e) {
          hideCasinoLoadingNodes();
          forceCasinoLayoutReady();
        }
      })
      .catch(function () {
        clearTimeout(timer);
        hideCasinoLoadingNodes();
        if (!timedOut) {
          forceCasinoLayoutReady();
          broadcastCasinoPayload(type, {
            status: "reconnecting",
            success: false,
            msg: "Live feed reconnecting",
            data: {},
          });
        }
      });
  }

  function startHybridCasinoPoller() {
    if (window.__STONEEXCH_HYBRID_CASINO_POLLER__) return;
    if (!currentCasinoGtype()) return;
    window.__STONEEXCH_HYBRID_CASINO_POLLER__ = true;
    var lastResultsAt = 0;

    function tick() {
      if (document.hidden) return;
      if (!currentCasinoGtype()) return;
      var prefix = casinoApiPrefix();
      fetchCasinoLive("data2", prefix + "data2");
      if (Date.now() - lastResultsAt > RESULTS_POLL_MS) {
        lastResultsAt = Date.now();
        fetchCasinoLive("lastresultsnew", prefix + "lastresultsnew");
      }
    }

    setInterval(tick, DATA_POLL_MS);
    // SPA polls data2 every 1s — warm last results immediately on game open.
    var prefix = casinoApiPrefix();
    fetchCasinoLive("lastresultsnew", prefix + "lastresultsnew");
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) tick();
    });
    setInterval(function () {
      if (document.hidden) return;
      try {
        var entry =
          window.__STONEEXCH_CASINO_LIVE__ && window.__STONEEXCH_CASINO_LIVE__.data2;
        if (entry && entry.payload) {
          applyClientTimerTick(entry.payload);
          applyCasinoDomPayload(entry.payload);
        }
      } catch (e) {}
    }, DOM_APPLY_MS);
  }

  function mediaFrameNodes() {
    return Array.prototype.slice.call(
      document.querySelectorAll(
        ".casino-video iframe, .casino-video-box iframe, .video-box-container iframe, iframe[src*='mediaplayer'], iframe[src*='newmediaplayer'], iframe[src*='launchother'], video, #player iframe"
      )
    );
  }

  function clientIp() {
    var ip = window.IP_ADDRESS;
    if (!ip || ip === "null" || ip === "undefined") ip = "127.0.0.1";
    return ip;
  }

  function fetchVideoStream(done) {
    var gtype = currentCasinoGtype();
    if (!origFetch || !gtype) {
      done(null);
      return;
    }
    origFetch(
      "/api/front/casino/video-stream?gtype=" + encodeURIComponent(gtype),
      {
        method: "GET",
        headers: {
          "X-Client-IP": clientIp(),
          "Cache-Control": "no-store",
        },
        credentials: "same-origin",
        cache: "no-store",
      }
    )
      .then(function (res) {
        return res && res.ok ? res.json() : null;
      })
      .then(function (j) {
        var decoded = j ? decodeApiPayload(j) || j : null;
        if (
          decoded &&
          (decoded.status === "reconnecting" ||
            decoded.status === 502 ||
            decoded.success === false)
        ) {
          showGameLayoutComponents();
        }
        done(decoded);
      })
      .catch(function () {
        showGameLayoutComponents();
        done(null);
      });
  }

  function applyFreshTvUrl(streamUrl, now) {
    if (!streamUrl) return false;
    var src = String(streamUrl);
    try {
      var u = new URL(src, location.origin);
      u.searchParams.set("_tvcb", String(now || Date.now()));
      src = u.pathname + u.search + u.hash;
    } catch (e) {
      src =
        src +
        (src.indexOf("?") >= 0 ? "&" : "?") +
        "_tvcb=" +
        String(now || Date.now());
    }
    var updated = false;
    mediaFrameNodes().forEach(function (node) {
      try {
        if (node.tagName && node.tagName.toLowerCase() === "video") {
          node.load();
          updated = true;
          return;
        }
        node.setAttribute("src", src);
        updated = true;
      } catch (e2) {}
    });
    if (window.__stoneexchRescanCasinoTv) {
      try {
        window.__stoneexchRescanCasinoTv();
        updated = true;
      } catch (e3) {}
    }
    return updated;
  }

  function applyFreshTvToken(token, now) {
    var gtype = currentCasinoGtype();
    if (!gtype || !token) return false;
    var prefix = "/newmediaplayer/";
    // Live casino: no ?ip= (SPA was racing casino-tv-fix; kamalo JWT already
    // carries PC egress ip). Virtual gtypes keep ip for mediaplayer path elsewhere.
    var src = prefix + gtype + "/" + token + "?_tvcb=" + String(now || Date.now());
    if (String(gtype).charAt(0) === "v") {
      src =
        prefix +
        gtype +
        "/" +
        token +
        "?ip=" +
        encodeURIComponent(clientIp()) +
        "&_tvcb=" +
        String(now || Date.now());
    }
    var updated = false;
    mediaFrameNodes().forEach(function (node) {
      try {
        if (node.tagName && node.tagName.toLowerCase() === "video") {
          node.load();
          updated = true;
          return;
        }
        node.setAttribute("src", src);
        updated = true;
      } catch (e) {}
    });
    if (window.__stoneexchRescanCasinoTv) {
      try {
        window.__stoneexchRescanCasinoTv();
        updated = true;
      } catch (e2) {}
    }
    return updated;
  }

  function reloadCasinoMediaLegacy(now) {
    mediaFrameNodes().forEach(function (node) {
      try {
        if (node.tagName && node.tagName.toLowerCase() === "video") {
          node.load();
          return;
        }
        var src = node.getAttribute("src") || "";
        if (!src) return;
        var u = new URL(src, location.origin);
        u.searchParams.set("_tvcb", String(now));
        node.setAttribute("src", u.pathname + u.search + u.hash);
      } catch (e) {}
    });
  }

  function bootstrapCasinoStream() {
    showGameLayoutComponents();
  }

  function startProactiveStreamRefresh() {}

  function reloadCasinoMedia() {
    showGameLayoutComponents();
  }

  function isPlayerTokenError(text) {
    return /4903|security service denied|token parameter|url is expired|expires/i.test(
      String(text || "")
    );
  }

  var player4903RetryTimer = null;

  function schedulePlayer4903Retry() {
    if (player4903RetryTimer) return;
    player4903RetryTimer = setTimeout(function () {
      player4903RetryTimer = null;
      window.__STONEEXCH_TV_RELOAD_AT__ = 0;
      reloadCasinoMedia("4903-retry");
    }, 8000);
  }

  function bypassPlayer4903(reason) {
    try {
      document.documentElement.classList.add("stoneexch-casino-player-bypass");
      showGameLayoutComponents();
      mediaFrameNodes().forEach(function (node) {
        try {
          if (node.tagName && node.tagName.toLowerCase() === "iframe") {
            node.removeAttribute("src");
            node.style.visibility = "hidden";
            node.style.display = "none";
          }
        } catch (e) {}
      });
      var now = Date.now();
      if (
        !window.__STONEEXCH_4903_LAST_BYPASS__ ||
        now - window.__STONEEXCH_4903_LAST_BYPASS__ > 12000
      ) {
        window.__STONEEXCH_4903_LAST_BYPASS__ = now;
        schedulePlayer4903Retry();
      }
    } catch (e) {}
  }

  function handlePlayerTokenFailure(reason) {
    showGameLayoutComponents();
  }

  function installCasinoMediaErrorRecovery() {
    if (window.__STONEEXCH_CASINO_TV_RECOVERY__) return;
    window.__STONEEXCH_CASINO_TV_RECOVERY__ = true;
    ["log", "error", "warn"].forEach(function (level) {
      var orig = console[level];
      if (!orig) return;
      console[level] = function () {
        try {
          var txt = Array.prototype.join.call(arguments, " ");
          if (isPlayerTokenError(txt)) {
            handlePlayerTokenFailure("console-" + level);
          }
        } catch (e) {}
        return orig.apply(console, arguments);
      };
    });
    window.addEventListener(
      "error",
      function (ev) {
        var msg = String((ev && (ev.message || (ev.error && ev.error.message))) || "");
        if (isPlayerTokenError(msg)) {
          handlePlayerTokenFailure("player-error");
        }
      },
      true
    );
    window.addEventListener(
      "message",
      function (ev) {
        var txt = "";
        try {
          txt = typeof ev.data === "string" ? ev.data : JSON.stringify(ev.data || {});
        } catch (e) {}
        if (isPlayerTokenError(txt)) {
          handlePlayerTokenFailure("player-message");
        }
      },
      false
    );
    document.addEventListener(
      "DOMContentLoaded",
      function () {
        mediaFrameNodes().forEach(function (node) {
          try {
            node.addEventListener("error", function () {
              handlePlayerTokenFailure("media-node-error");
            });
          } catch (e) {}
        });
      },
      { once: true }
    );
  }

  if (origFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      var fixedUrl = appendCasinoGtype(url);
      init = init || {};
      if (shouldPatch(fixedUrl)) {
        init.cache = "no-store";
        init.headers = init.headers || {};
        try {
          init.headers["Cache-Control"] = "no-cache";
          init.headers.Pragma = "no-cache";
        } catch (e) {}
        arguments[1] = init;
      }
      if (fixedUrl !== url && typeof input === "string") {
        input = fixedUrl;
        url = fixedUrl;
        arguments[0] = input;
      }
      return origFetch.apply(this, arguments).then(function (res) {
        if (/launchother|video-stream|userdata/i.test(url) && res && !res.ok) {
          try {
            forceCasinoLayoutReady();
            hideCasinoLoadingNodes();
          } catch (e0) {}
        }
        if (!shouldPatch(url) || !res.ok) return res;
        return res.clone().text().then(function (text) {
          return new Response(patchJson(text, url), {
            status: res.status,
            statusText: res.statusText,
            headers: res.headers,
          });
        });
      });
    };
  }

  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    url = appendCasinoGtype(String(url || ""));
    this.__casinoFixUrl = String(url || "");
    this.__casinoFixMethod = String(method || "GET");
    arguments[1] = url;
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    var url = xhr.__casinoFixUrl || "";
    if (shouldPatch(url)) {
      var origOnLoad = xhr.onload;
      xhr.onload = function () {
        try {
          var body = xhr.responseText;
          var patched = patchJson(body, url);
          if (patched !== body) {
            Object.defineProperty(xhr, "responseText", { value: patched, configurable: true });
            Object.defineProperty(xhr, "response", { value: patched, configurable: true });
          }
          if (url.indexOf("/casino/data2") !== -1 || url.indexOf("/vcasino/data2") !== -1) {
            try {
              var parsed = decodeApiPayload(parseJsonPreserveBigIds(patched));
              if (parsed && parsed.data && typeof parsed.data === "object") {
                applyCasinoDomPayload(normalizePayload(parsed, url));
              } else {
                showGameLayoutComponents();
              }
            } catch (e2) {
              showGameLayoutComponents();
            }
          } else if (isLastResultsUrl(url)) {
            ingestCasinoLive("lastresultsnew", patched);
          }
        } catch (e) {}
        if (origOnLoad) origOnLoad.apply(this, arguments);
      };
    }
    return origSend.apply(this, arguments);
  };

  function installCasinoFastUnlock() {
    if (window.__STONEEXCH_CASINO_FAST_UNLOCK__) return;
    if (!currentCasinoGtype()) return;
    window.__STONEEXCH_CASINO_FAST_UNLOCK__ = true;
    var style = document.createElement("style");
    style.textContent = [
      "html.stoneexch-casino-live-ready .casino-video .loader,",
      "html.stoneexch-casino-live-ready .casino-video [class*='loader'],",
      "html.stoneexch-casino-live-ready .casino-video [class*='spinner'],",
      "html.stoneexch-casino-live-ready .casino-video [class*='Loading'],",
      "html.stoneexch-casino-player-bypass .casino-video iframe,",
      "html.stoneexch-casino-player-bypass .casino-video [class*='loader'],",
      "html.stoneexch-casino-player-bypass .casino-video [class*='spinner'] {",
      "  display: none !important;",
      "  opacity: 0 !important;",
      "  pointer-events: none !important;",
      "}",
      "html.stoneexch-casino-player-bypass .casino-video,",
      "html.stoneexch-casino-player-bypass .casino-video-box {",
      "  background: #111 !important;",
      "}",
      // Virtual casino (.vcasino) uses the felt table-bg as the game surface —
      // never let the live-casino #111 placeholder (or any inline bg) hide it.
      "html body .vcasino .casino-video,",
      "html body .vcasino .casino-video-box {",
      "  background-color: transparent !important;",
      "  background-image: url(\"/static/front/img/table-bg.jpg\") !important;",
      "  background-size: cover !important;",
      "  background-position: bottom !important;",
      "}",
      "html.stoneexch-casino-live-ready .casino-detail,",
      "html.stoneexch-casino-live-ready .casino-container {",
      "  visibility: visible !important;",
      "  opacity: 1 !important;",
      "}",
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
    [400, 900, 1500, 2500, 3500].forEach(function (ms) {
      setTimeout(function () {
        showGameLayoutComponents();
      }, ms);
    });
  }

  function installLastResultPopupPrefetch() {
    if (window.__STONEEXCH_LR_POPUP_PREFETCH__) return;
    window.__STONEEXCH_LR_POPUP_PREFETCH__ = true;
    var seen = Object.create(null);
    function warmMid(mid) {
      mid = String(mid || "").trim();
      var g = currentCasinoGtype();
      if (!mid || !g) return;
      var key = g + "|" + mid;
      if (seen[key]) return;
      seen[key] = 1;
      try {
        var body = { mid: mid, gmid: 0, gtype: g, dtype: "cs" };
        var payload = body;
        if (typeof window.__stoneexchEncryptApi === "function") {
          payload = { data: window.__stoneexchEncryptApi(body) };
        } else if (window.CryptoJS) {
          try {
            payload = {
              data: CryptoJS.AES.encrypt(
                JSON.stringify(body),
                "cae7b808-8b1e-4f47-87a5-1a4b6a08030e"
              ).toString(),
            };
          } catch (eEnc) {}
        }
        var headers = { "Content-Type": "application/json" };
        try {
          var tok = localStorage.getItem("token") || "";
          if (tok) headers.Authorization = "Bearer " + tok;
        } catch (eTok) {}
        fetch("/api/front/accstatepopup", {
          method: "POST",
          credentials: "same-origin",
          headers: headers,
          body: JSON.stringify(payload),
        }).catch(function () {});
      } catch (e) {}
    }
    // When lastresults paint, warm popup cache for each mid.
    window.addEventListener("stoneexch:casino-lastresults", function (ev) {
      var res = ev && ev.detail && ev.detail.res;
      if (!Array.isArray(res)) return;
      res.slice(0, 12).forEach(function (item, i) {
        setTimeout(function () {
          warmMid(item && item.mid);
        }, 30 + i * 60);
      });
    });
  }

  window.__stoneexchBypassPlayer4903 = bypassPlayer4903;
  window.__stoneexchShowCasinoLayout = showGameLayoutComponents;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      installCasinoFastUnlock();
      installCasinoHeaderDedupeWatch();
      installLastResultPopupPrefetch();
      startHybridCasinoPoller();
    });
  } else {
    installCasinoFastUnlock();
    installCasinoHeaderDedupeWatch();
    installLastResultPopupPrefetch();
    startHybridCasinoPoller();
  }
  installCasinoMediaErrorRecovery();
})();
