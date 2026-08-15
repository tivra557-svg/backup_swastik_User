/**
 * Keep casino runner PnL painted when SPA /casino/book returns empty sportbet.
 * joker1/joker120: React clears arrangeBookData on empty book → wipe; we retain
 * last non-empty sportbet and re-paint under .casino-nation-name.
 */
(function () {
  "use strict";
  // V5: never strip SPA native mobile PnL (.d-md-none under nation-name).
  if (window.__CASINO_BOOK_FIX_V5__) return;
  window.__CASINO_BOOK_FIX_V5__ = true;
  window.__CASINO_BOOK_FIX_V4__ = true;
  window.__CASINO_BOOK_FIX_V3__ = true;
  window.__CASINO_BOOK_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var sidOrder = [];
  var bookBySid = {};
  var lastMid = "";

  function decryptBody(text) {
    try {
      var outer = JSON.parse(text || "{}");
      if (typeof outer.data === "string" && window.CryptoJS) {
        var bytes = CryptoJS.AES.decrypt(outer.data, API_KEY);
        var inner = bytes.toString(CryptoJS.enc.Utf8);
        if (inner) return JSON.parse(inner);
      }
      return outer;
    } catch (e) {
      return null;
    }
  }

  function ingestBook(text) {
    var body = decryptBody(text);
    if (!body || body.status !== 200) return;
    var sportbet = body.data && body.data.sportbet;
    if (!Array.isArray(sportbet)) return;
    // Filter backend anti-spam sentinel (sid 0) — treat as empty keep-cache.
    var real = sportbet.filter(function (row) {
      return row && Number(row.sid) > 0 && Number(row.amt) !== 0;
    });
    // Empty / sentinel poll must NOT wipe last good book (SPA race).
    if (!real.length) {
      schedulePaintPnl();
      return;
    }
    var next = {};
    real.forEach(function (row) {
      var sid = row.sid;
      var subid = row.subid != null ? row.subid : 0;
      if (!next[sid]) next[sid] = {};
      next[sid][subid] = row.amt;
    });
    bookBySid = next;
    schedulePaintPnl();
  }

  function clearPaintedBooks() {
    bookBySid = {};
    document
      .querySelectorAll('.casino-nation-book[data-stone-book="1"]')
      .forEach(function (el) {
        el.textContent = "";
        el.removeAttribute("data-stone-book");
        el.classList.remove("text-success", "text-danger");
      });
  }

  function ingestData2(text) {
    var body = decryptBody(text);
    var data = body && body.data;
    if (!data || Array.isArray(data)) return;
    var mid = data.mid != null ? String(data.mid) : "";
    var path = String(
      (window.location && window.location.pathname) || ""
    ).toLowerCase();
    // Cricket-style casino (superover2 etc.): SPA book uses event gmid;
    // data2.mid can flicker between markets — do not wipe painted PnL.
    var cricketCasino =
      path.indexOf("/casino/superover") !== -1 ||
      path.indexOf("/casino/cricketv") !== -1 ||
      path.indexOf("/vcasino/superover") !== -1 ||
      path.indexOf("/vcasino/cricketv") !== -1;
    if (mid && lastMid && mid !== lastMid && !cricketCasino) {
      // New round — drop previous PnL so joker120/joker1 don't show stale A/B.
      clearPaintedBooks();
      try {
        window.dispatchEvent(new Event("stoneexch:refresh-userdata"));
      } catch (eR) {}
    }
    if (mid) lastMid = mid;
    var sub = data.sub;
    if (!Array.isArray(sub) || !sub.length) return;
    sidOrder = sub
      .slice()
      .sort(function (a, b) {
        return (a.sr || 0) - (b.sr || 0);
      })
      .map(function (row) {
        return row.sid;
      });
    schedulePaintPnl();
  }

  var paintScheduled = false;
  var painting = false;

  function schedulePaintPnl() {
    if (paintScheduled) return;
    paintScheduled = true;
    requestAnimationFrame(function () {
      paintScheduled = false;
      paintPnl();
    });
  }

  function amtForSid(sid) {
    if (sid == null || !bookBySid[sid]) return null;
    if (bookBySid[sid][0] != null) return bookBySid[sid][0];
    var keys = Object.keys(bookBySid[sid]);
    if (!keys.length) return null;
    return bookBySid[sid][keys[0]];
  }

  // teen41/teen42 Odds already paint PnL (sibling of .casino-nation-name).
  // teen9 Odds paints inside odds boxes via bhav transform (−stake → +profit).
  // teen Odds paints book[sid] on Main/Consecutive/cards — index-inject maps
  // Player B Main (−100) onto Player A Consecutive (nation-name order ≠ sidOrder).
  // teen8 Odds paints book under Odds/Pair Plus/Total cells — inject under
  // "Player N" name duplicates PnL in the wrong place.
  // teen6: SPA paints Main/UO via book[sid][0]; nation-names are
  // Main/Under21/Over22×2 while sidOrder is full data2.sub → inject maps
  // Player B Main (+100) onto Player A "Under 21" (false green PnL).
  // card32/card32eu: SPA paints Odd/Even under odds cells; index-inject maps
  // those sids onto Odd/Even section "Player N" labels (false −100 under names).
  // dt6: SPA paints fancy (Even/Odd/Red/Black/suits) under odds cells; inject
  // maps Dragon Red (−100) onto the next "Tiger" nation-name (false PnL).
  // poker6: SPA paints Hands/Pattern book next to odds; inject under
  // .casino-nation-name duplicates / mis-maps across Hands+Pattern tabs.
  // poker20: SPA paints A/B Winner+pattern under odds; DOM nation-names are
  // column-major (all A then all B) while sidOrder is interleaved → false PnL.
  // war: desktop SPA paints book inside each odds cell; index-inject maps
  // Winner1 (−100) onto the row label "Winner" (false PnL under the name).
  // queen: SPA paints book[sid][0] under each Total odds row; inject under
  // "Total N" nation-name duplicates the same amt above the odds buttons.
  // race20: SPA paints book under Total points/cards + Win-with cells; DOM also
  // has "No"/"Yes" nation-name headers with no sibling book → inject maps
  // sidOrder onto those labels (false −100 on Yes/Total cards).
  // patti2: SPA paints book[sid][0] beside Player/Mini/Total/Color; DOM order is
  // A-block then B-block while sidOrder is sr 1..7 (A,B,TotalA,TotalB,…) →
  // inject maps Player B exchange (+profit) onto Mini Baccarat A (false PnL).
  // trio: SPA paints book[sid][0] under each odds row (.casino-nation-book
  // w-100); inject under .casino-nation-name duplicates PnL above the odds
  // (scrape shows once, under odds only — multi-bet looks mismatched).
  // dum10: SPA paints stacked Yes+No books (+profit / −stake) beside the Total
  // label; index-inject / single-book dedupe wiped the red −100.
  // notenum: SPA paints book under each Odd/Even/Suit/Low/High/Baccarat/Card
  // odds row; DOM nation-names are fewer (icons / card labels) while sidOrder
  // is full data2.sub → inject maps wrong sid amts onto wrong boxes.
  function spaOwnsBookPage() {
    var path = String(
      (window.location && window.location.pathname) || ""
    ).toLowerCase();
    // teen6 only — not teen62 (prefix collision).
    var isTeen6 =
      path === "/casino/teen6" ||
      path.indexOf("/casino/teen6/") === 0 ||
      path === "/casino/vteen6" ||
      path.indexOf("/casino/vteen6/") === 0;
    return (
      isTeen6 ||
      path.indexOf("/casino/queen") !== -1 ||
      path.indexOf("/casino/race20") !== -1 ||
      path.indexOf("/casino/patti2") !== -1 ||
      path.indexOf("/casino/vpatti2") !== -1 ||
      path.indexOf("/casino/trio") !== -1 ||
      path.indexOf("/casino/vtrio") !== -1 ||
      path.indexOf("/casino/notenum") !== -1 ||
      path.indexOf("/casino/vnotenum") !== -1 ||
      path.indexOf("/casino/dum10") !== -1 ||
      path.indexOf("/casino/vdum10") !== -1 ||
      path.indexOf("/casino/teen41") !== -1 ||
      path.indexOf("/casino/teen42") !== -1 ||
      path.indexOf("/casino/teen9") !== -1 ||
      path.indexOf("/casino/teen8") !== -1 ||
      path.indexOf("/casino/card32eu") !== -1 ||
      path.indexOf("/casino/card32") !== -1 ||
      path.indexOf("/casino/dt6") !== -1 ||
      path.indexOf("/casino/poker6") !== -1 ||
      path.indexOf("/casino/poker20") !== -1 ||
      path.indexOf("/casino/war") !== -1 ||
      path === "/casino/teen" ||
      path.indexOf("/casino/teen/") !== -1
    );
  }

  // Prefer SPA native nodes; strip our data-stone-book duplicates only.
  // dum10 paints Yes+No stacked (e.g. +68 / −100) in one nation-detail —
  // never hide a second native book (that wiped scrape's red −100).
  function dedupeNationBooks() {
    document
      .querySelectorAll(
        ".casino-table .casino-nation-detail, .casino-detail .casino-nation-detail"
      )
      .forEach(function (detail) {
        var books = detail.querySelectorAll(".casino-nation-book");
        if (books.length <= 1) return;
        var i;
        var hasNative = false;
        for (i = 0; i < books.length; i++) {
          if (books[i].getAttribute("data-stone-book") !== "1") {
            hasNative = true;
            break;
          }
        }
        if (hasNative) {
          for (i = 0; i < books.length; i++) {
            if (books[i].getAttribute("data-stone-book") === "1") {
              books[i].remove();
            }
          }
          return;
        }
        // Only inject copies — keep the first.
        for (i = 1; i < books.length; i++) {
          books[i].remove();
        }
      });
  }

  function spaSiblingBook(nameEl) {
    // SPA book may sit beside the name (casino-nation-detail) OR under the
    // odds row in the same container (notenum/trio: casino-odd-box-container).
    // dum10: Yes+No books are inside a wrapper div next to the nation-name.
    var detail = nameEl && nameEl.parentElement;
    if (!detail || !detail.children) {
      return null;
    }
    for (var i = 0; i < detail.children.length; i++) {
      var ch = detail.children[i];
      if (ch === nameEl) continue;
      if (ch.classList && ch.classList.contains("casino-nation-book")) {
        return ch;
      }
      if (ch.querySelector) {
        var nested = ch.querySelector(".casino-nation-book");
        if (nested) return nested;
      }
    }
    return null;
  }

  // notenum/trio/queen rows: SPA always owns book under odds in this container.
  // Never inject into the nation-name header (scrape shows PnL once under odds).
  function spaOwnsOddsRow(nameEl) {
    var p = nameEl && nameEl.parentElement;
    if (!p || !p.classList) return false;
    if (
      p.classList.contains("casino-odd-box-container") ||
      p.classList.contains("casino-odd-box-container-box")
    ) {
      return true;
    }
    return !!spaSiblingBook(nameEl);
  }

  function stripNameHeaderBooks() {
    document
      .querySelectorAll(
        ".casino-table .casino-nation-name .casino-nation-book, " +
          ".casino-detail .casino-nation-name .casino-nation-book"
      )
      .forEach(function (el) {
        // Never remove SPA native books — aaa/bollywood/etc paint mobile PnL
        // inside .casino-nation-name with .d-md-none (desktop uses odds-row book).
        // Stripping natives left mobile with blank PnL while desktop stayed fine.
        if (el.getAttribute("data-stone-book") !== "1") return;
        var nameEl = el.parentElement;
        if (!nameEl || !spaOwnsOddsRow(nameEl)) return;
        el.remove();
      });
  }

  function ensureSpaOwnsCss() {
    var style = document.getElementById("casino-book-fix-hide-name");
    if (!spaOwnsBookPage()) {
      if (style) style.remove();
      return;
    }
    if (style) return;
    style = document.createElement("style");
    style.id = "casino-book-fix-hide-name";
    // Hide only our inject copies in the market header — never SPA .d-md-none
    // mobile PnL (or any native book) under .casino-nation-name.
    style.textContent =
      ".casino-table .casino-nation-name .casino-nation-book[data-stone-book='1']," +
      ".casino-detail .casino-nation-name .casino-nation-book[data-stone-book='1']" +
      "{display:none!important;height:0!important;overflow:hidden!important;" +
      "font-size:0!important;padding:0!important;margin:0!important;}";
    document.documentElement.appendChild(style);
  }

  function paintPnl() {
    if (painting) return;
    painting = true;
    try {
      ensureSpaOwnsCss();
      stripNameHeaderBooks();
      dedupeNationBooks();
      // SPA Odds owns PnL on these pages — do not inject a second copy.
      if (spaOwnsBookPage()) {
        document
          .querySelectorAll('.casino-nation-book[data-stone-book="1"]')
          .forEach(function (el) {
            el.remove();
          });
        stripNameHeaderBooks();
        return;
      }
      if (!Object.keys(bookBySid).length) return;
      var names = document.querySelectorAll(
        ".casino-table .casino-nation-name, .casino-detail .casino-nation-name"
      );
      if (!names.length) return;
      names.forEach(function (nameEl, idx) {
        var el = nameEl.querySelector(".casino-nation-book");
        // Real scrape layout already shows book under odds — do not double-paint header.
        // Still keep SPA mobile books (.d-md-none) inside the nation-name.
        if (spaOwnsOddsRow(nameEl)) {
          if (el && el.getAttribute("data-stone-book") === "1") el.remove();
          return;
        }
        var sid = sidOrder.length ? sidOrder[idx] : null;
        var amt = sid != null ? amtForSid(sid) : null;
        // Fallback: match by order when only 2 runners (Player A/B).
        if (amt == null && !sidOrder.length && names.length <= 4) {
          var sids = Object.keys(bookBySid)
            .map(Number)
            .sort(function (a, b) {
              return a - b;
            });
          if (sids[idx] != null) amt = amtForSid(sids[idx]);
        }
        if (amt == null || amt === 0) {
          if (el && el.getAttribute("data-stone-book") === "1") {
            el.textContent = "";
            el.removeAttribute("data-stone-book");
            el.classList.remove("text-success", "text-danger");
          }
          return;
        }
        // Prefer filling an empty SPA mobile slot over injecting a duplicate.
        if (el && el.getAttribute("data-stone-book") !== "1") {
          if (String(el.textContent || "").trim()) return;
          var nextNative = String(amt);
          var clsNative = amt > 0 ? "text-success" : "text-danger";
          el.textContent = nextNative;
          el.classList.remove("text-success", "text-danger");
          el.classList.add(clsNative);
          return;
        }
        if (!el) {
          el = document.createElement("div");
          el.className = "casino-nation-book";
          nameEl.appendChild(el);
        }
        var nextText = String(amt);
        var cls = amt > 0 ? "text-success" : "text-danger";
        el.setAttribute("data-stone-book", "1");
        if (el.textContent !== nextText) el.textContent = nextText;
        el.classList.remove("text-success", "text-danger");
        el.classList.add(cls);
      });
      dedupeNationBooks();
    } finally {
      painting = false;
    }
  }

  function watchUrl(url) {
    url = String(url || "");
    return (
      url.indexOf("/casino/data2") !== -1 ||
      url.indexOf("/vcasino/data2") !== -1 ||
      url.indexOf("/casino/book") !== -1 ||
      url.indexOf("/vcasino/book") !== -1 ||
      url.indexOf("/placebetcasino") !== -1 ||
      url.indexOf("/lastresultsnew") !== -1
    );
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
      if (gen !== _manualLastResPaintGen) return;
      var roots = document.querySelectorAll(
        ".casino-last-results, .casino-video-last-results, .vcasino-last-results"
      );
      if (!roots.length) return;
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
    }

    paint();
    setTimeout(paint, 50);
    setTimeout(paint, 200);
    setTimeout(paint, 500);
  }

  function ingestLastResults(text) {
    var body = decryptBody(text);
    if (!body || body.status !== 200) return;
    var res = body.data && body.data.res;
    paintManualDecisionLastResultIcons(res);
  }

  function handleCasinoResponse(url, text) {
    if (url.indexOf("data2") !== -1) ingestData2(text);
    else if (url.indexOf("/lastresultsnew") !== -1) ingestLastResults(text);
    else if (url.indexOf("/book") !== -1) ingestBook(text);
    else if (url.indexOf("placebetcasino") !== -1) {
      setTimeout(schedulePaintPnl, 200);
      setTimeout(schedulePaintPnl, 600);
    }
  }

  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__casinoBookUrl = String(url || "");
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    var url = xhr.__casinoBookUrl || "";
    if (watchUrl(url)) {
      xhr.addEventListener("load", function () {
        if (xhr.status < 200 || xhr.status >= 300) return;
        try {
          handleCasinoResponse(url, xhr.responseText);
        } catch (e) {}
      });
    }
    return origSend.apply(this, arguments);
  };

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      return origFetch.apply(this, arguments).then(function (res) {
        if (!watchUrl(url) || !res.ok) return res;
        return res
          .clone()
          .text()
          .then(function (text) {
            try {
              handleCasinoResponse(url, text);
            } catch (e) {}
            return res;
          })
          .catch(function () {
            return res;
          });
      });
    };
  }

  var mo = new MutationObserver(function () {
    // Always dedupe — teen41 SPA+inject race leaves two books until cleaned.
    schedulePaintPnl();
  });
  function startObserver() {
    var root = document.querySelector(".casino-table") || document.body;
    if (root) mo.observe(root, { childList: true, subtree: true });
    schedulePaintPnl();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }
})();
