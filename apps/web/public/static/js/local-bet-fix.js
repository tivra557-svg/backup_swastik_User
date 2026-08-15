/**
 * Bet slip: fast wallet update + close slip when placebet API succeeds.
 */
(function () {
  "use strict";
  if (window.__LOCAL_BET_FIX__) return;
  window.__LOCAL_BET_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var BET_PATHS = [
    "/api/front/placebetcasino",
    "/api/front/placebet",
    "/api/front/placebetbadla",
    "/api/front/repeatplacebet",
  ];

  function isCasinoBetUrl(url) {
    return String(url || "").indexOf("/placebetcasino") !== -1;
  }

  function decryptPayload(outer) {
    try {
      if (!outer || typeof outer !== "object") return outer;
      var inner = outer.data;
      if (typeof inner === "string" && window.CryptoJS) {
        var bytes = CryptoJS.AES.decrypt(inner, API_KEY);
        inner = JSON.parse(bytes.toString(CryptoJS.enc.Utf8));
      }
      return inner;
    } catch (e) {
      return outer;
    }
  }

  function encryptPayload(obj) {
    try {
      if (!window.CryptoJS) return null;
      return CryptoJS.AES.encrypt(JSON.stringify(obj), API_KEY).toString();
    } catch (e) {
      return null;
    }
  }

  function isBetUrl(url) {
    var path = String(url || "");
    for (var i = 0; i < BET_PATHS.length; i++) {
      if (path.indexOf(BET_PATHS[i]) !== -1) return true;
    }
    return false;
  }

  function isGameDetailsPage() {
    return /\/game-details\//i.test(String(window.location.pathname || ""));
  }

  function isCasinoPage() {
    return /\/casino\//i.test(String(window.location.pathname || ""));
  }

  function slipBoxVisible(box) {
    if (!box) return false;
    if (box.closest && box.closest(".modal.show")) return true;
    return box.offsetParent !== null;
  }

  function gameDetailsBetData() {
    try {
      var ctx = window.__GAME_DETAILS_CTX__;
      if (ctx && ctx.state && ctx.state.betData) return ctx.state.betData;
    } catch (e) {}
    return null;
  }

  function casinoPageBetData() {
    try {
      var ctx = window.__CASINO_PAGE_CTX__;
      if (ctx && ctx.state && ctx.state.betData) return ctx.state.betData;
    } catch (e) {}
    return null;
  }

  function findActiveBetData(store) {
    if (isGameDetailsPage()) {
      var gd = gameDetailsBetData();
      if (gd) return gd;
    }
    if (isCasinoPage()) {
      var cd = casinoPageBetData();
      if (cd) return cd;
    }
    if (!store) return null;
    var state = store.getState();
    if (!state || typeof state !== "object") return null;
    var keys = Object.keys(state);
    var fallback = null;
    for (var i = 0; i < keys.length; i++) {
      var slice = state[keys[i]];
      if (!slice || !slice.betData || typeof slice.betData !== "object") continue;
      var bd = slice.betData;
      if (!fallback) fallback = bd;
      if (
        slice.showBetModal ||
        slice.betModal ||
        bd.amount != null ||
        bd.marketId ||
        bd.sectionId ||
        bd.gameType ||
        bd.gType
      ) {
        return bd;
      }
    }
    return fallback;
  }

  var SLIP_RANGE_MIN_CAP = 25000;
  var DEFAULT_SPORT_MIN = 100;

  function parseLimit(raw) {
    var n = parseFloat(raw);
    return isFinite(n) && n > 0 ? n : null;
  }

  function parseRangeToken(raw) {
    var s = String(raw || "")
      .trim()
      .replace(/,/g, "");
    if (!s) return null;
    var m = s.match(/^([\d.]+)\s*([kKlL])?$/);
    if (!m) return parseLimit(s);
    var n = parseFloat(m[1]);
    if (!isFinite(n) || n <= 0) return null;
    var suf = (m[2] || "").toLowerCase();
    if (suf === "k") return n * 1000;
    if (suf === "l") return n * 100000;
    return n;
  }

  function slipRangeFromDom() {
    var boxes = document.querySelectorAll(
      ".modal.show .place-bet-modal, .modal.show .casino-bet-modal, .place-bet-container, .sidebar-box"
    );
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i];
      if (!slipBoxVisible(box)) continue;
      var text = String(box.textContent || "").replace(/\s+/g, " ");
      if (text.indexOf("Range:") === -1 && text.indexOf("Range :") === -1) continue;
      var m = text.match(/Range\s*:\s*([^\s]+)\s+to\s+([^\s,)]+)/i);
      if (!m) continue;
      var min = parseRangeToken(m[1]);
      var max = parseRangeToken(m[2]);
      if (min && max) return { min: min, max: max };
    }
    return null;
  }

  function limitsFromBetData(betData) {
    if (!betData) return null;
    var min = parseLimit(betData.min);
    var max = parseLimit(betData.max);
    if (min || max) return { min: min || null, max: max || null };
    return null;
  }

  function slipRangeFromBetData(betData) {
    if (!betData) return null;
    var min = parseLimit(betData.min);
    var max = parseLimit(betData.max);
    if (min && min <= SLIP_RANGE_MIN_CAP && max) {
      return { min: min, max: max };
    }
    return null;
  }

  function limitsFromGameData(betData) {
    try {
      var ctx = window.__GAME_DETAILS_CTX__;
      var gameData = ctx && ctx.state && Array.isArray(ctx.state.gameData) ? ctx.state.gameData : null;
      if (!gameData || !betData) return null;
      var mid = betData.marketId != null ? betData.marketId : betData.mid;
      if (mid == null) return null;
      for (var i = 0; i < gameData.length; i++) {
        var m = gameData[i];
        if (!m || String(m.mid) !== String(mid)) continue;
        var min = parseLimit(m.min) || DEFAULT_SPORT_MIN;
        var max = parseLimit(m.max);
        var gtype = String(m.gtype || m.gType || "").toLowerCase();
        if (gtype === "match") {
          var iplay = m.iplay === true || m.iplay === 1 || m.iplay === "1";
          max = iplay ? parseLimit(m.maxb) : parseLimit(m.umaxbof);
          if (!max) max = parseLimit(m.umaxbof) || parseLimit(m.maxb) || parseLimit(m.max);
        }
        return { min: min, max: max || null };
      }
    } catch (e) {}
    return null;
  }

  function effectiveStakeLimits(betData) {
    var limits =
      limitsFromBetData(betData) ||
      limitsFromGameData(betData) ||
      slipRangeFromDom() ||
      slipRangeFromBetData(betData);
    if (!limits) {
      if (isGameDetailsPage()) return { min: DEFAULT_SPORT_MIN, max: null };
      return null;
    }
    if (!limits.min) limits.min = DEFAULT_SPORT_MIN;
    return limits;
  }

  function betAmountFromDom() {
    var amountSelectors = [
      ".modal.show .place-bet-modal input.stakeinput[type='number']",
      ".modal.show .place-bet-modal input.stakeinput:not([disabled])",
      ".modal.show .casino-bet-modal input.stakeinput[type='number']",
      ".place-bet-stake input",
      ".place-bet-box-body .place-bet-stake input",
    ];
    for (var s = 0; s < amountSelectors.length; s++) {
      var nodes = document.querySelectorAll(amountSelectors[s]);
      for (var i = 0; i < nodes.length; i++) {
        var host =
          nodes[i].closest(".place-bet-modal, .casino-bet-modal, .place-bet-container, .place-bet-box") ||
          nodes[i].parentElement;
        if (!slipBoxVisible(host)) continue;
        var val = parseFloat(nodes[i].value);
        if (isFinite(val) && val > 0) return val;
      }
    }
    return null;
  }

  function resolveBetDataForValidation(store) {
    var betData = findActiveBetData(store);
    betData = betData ? Object.assign({}, betData) : {};
    var domAmt = betAmountFromDom();
    // Prefer live stake input — betData.amount can be stale while user edits.
    if (domAmt) betData.amount = domAmt;
    else {
      var amount = parseFloat(betData.amount);
      if (!isFinite(amount) || amount <= 0) betData.amount = amount;
    }
    if (!betData.min || !betData.max) {
      var domLimits = slipRangeFromDom() || limitsFromGameData(betData);
      if (domLimits) {
        if (!betData.min) betData.min = domLimits.min;
        if (!betData.max && domLimits.max) betData.max = domLimits.max;
      }
    }
    if (!parseLimit(betData.min) && isGameDetailsPage()) {
      betData.min = DEFAULT_SPORT_MIN;
    }
    return betData;
  }

  function isZeroRangeSlip(betData, limits) {
    if (!limits) return false;
    var min = parseFloat(limits.min);
    var max = parseFloat(limits.max);
    // Only skip when both limits are explicitly zero — never skip missing max.
    return min === 0 && max === 0;
  }

  function validateBetAmount(betData) {
    var amount = parseFloat(betData && betData.amount);
    if (!isFinite(amount) || amount <= 0) return null;
    var limits = effectiveStakeLimits(betData);
    if (!limits || isZeroRangeSlip(betData, limits)) return null;
    if (limits.min && amount < limits.min) {
      return "Min Max stake problem.";
    }
    if (limits.max && amount > limits.max) {
      return "Min Max stake problem.";
    }
    return null;
  }

  function showBetError(msg) {
    try {
      if (window.toast && typeof window.toast.error === "function") {
        window.toast.error(msg);
        return;
      }
    } catch (e) {}
    try {
      var nodes = document.querySelectorAll(".place-bet-container, .sidebar-box");
      for (var i = 0; i < nodes.length; i++) {
        var box = nodes[i];
        if (!box || box.offsetParent === null) continue;
        var err = box.querySelector(".stoneexch-bet-range-err");
        if (!err) {
          err = document.createElement("div");
          err.className = "stoneexch-bet-range-err text-danger small mt-1";
          var submit = box.querySelector(".btn-primary, button[type='submit']");
          if (submit && submit.parentNode) {
            submit.parentNode.insertBefore(err, submit);
          } else {
            box.appendChild(err);
          }
        }
        err.textContent = msg;
        return;
      }
    } catch (e2) {}
  }

  function findReduxStore() {
    if (window.__STONEEXCH_STORE__) return window.__STONEEXCH_STORE__;
    var root = document.getElementById("root");
    if (!root) return null;
    var key = Object.keys(root).find(function (k) {
      return k.indexOf("__reactFiber") === 0 || k.indexOf("__reactContainer") === 0;
    });
    if (!key) return null;
    var fiber = root[key];
    for (var f = fiber; f; f = f.return) {
      if (f.memoizedProps && f.memoizedProps.value && f.memoizedProps.value.store) {
        return f.memoizedProps.value.store;
      }
      if (f.stateNode && f.stateNode.store) {
        return f.stateNode.store;
      }
    }
    return null;
  }

  function closeBetSlip() {
    if (isCasinoPage()) {
      try {
        var ctx = window.__CASINO_PAGE_CTX__;
        if (ctx && typeof ctx.dispatch === "function") {
          ctx.dispatch({ type: "setBetData", payload: null });
          ctx.dispatch({ type: "toggleBetModal", payload: false });
        }
      } catch (e0) {}
    }
    if (isGameDetailsPage()) {
      try {
        var gctx = window.__GAME_DETAILS_CTX__;
        if (gctx && typeof gctx.dispatch === "function") {
          gctx.dispatch({ type: "setBetData", payload: null });
          gctx.dispatch({ type: "toggleBetModal", payload: false });
        }
      } catch (e0b) {}
    }
    var store = findReduxStore();
    if (store) {
      try {
        store.dispatch({ type: "setBetData", payload: null });
      } catch (e) {}
      try {
        store.dispatch({ type: "toggleBetModal", payload: false });
      } catch (e2) {}
    }
    var closeBtn = document.querySelector(
      ".place-bet-container .close, .place-bet-box-header .fa-times, .sidebar-title .fa-times, .modal.show .close, .modal.show [data-dismiss='modal']"
    );
    if (closeBtn) {
      try {
        closeBtn.click();
      } catch (e3) {}
    }
    document.querySelectorAll(".place-bet-container button, .place-bet-box button").forEach(function (btn) {
      try {
        btn.disabled = false;
        btn.classList.remove("disabled", "loading");
      } catch (e4) {}
    });
  }

  function resetBetButtons() {
    document
      .querySelectorAll(
        ".place-bet-container button, .place-bet-box button, .modal.show .place-bet-modal button, .modal.show .casino-bet-modal button"
      )
      .forEach(function (btn) {
        try {
          btn.disabled = false;
          btn.removeAttribute("disabled");
          btn.setAttribute("aria-busy", "false");
          btn.classList.remove("disabled", "loading", "btn-loading", "processing");
          var oldText = btn.getAttribute("data-stoneexch-original-html");
          if (oldText && /processing|loading/i.test(String(btn.textContent || ""))) {
            btn.innerHTML = oldText;
          }
        } catch (e) {}
      });
  }

  function clearBetInFlight() {
    window.__STONEEXCH_BET_IN_FLIGHT__ = false;
    window.__STONEEXCH_BET_SINCE__ = 0;
    resetBetButtons();
  }

  function rememberButtonText() {
    document
      .querySelectorAll(
        ".place-bet-container button, .place-bet-box button, .modal.show .place-bet-modal button, .modal.show .casino-bet-modal button"
      )
      .forEach(function (btn) {
        try {
          if (!btn.getAttribute("data-stoneexch-original-html")) {
            btn.setAttribute("data-stoneexch-original-html", btn.innerHTML || "");
          }
        } catch (e) {}
      });
  }

  function startBetWatchdog(url) {
    if (!isBetUrl(url)) return;
    rememberButtonText();
    window.__STONEEXCH_BET_IN_FLIGHT__ = true;
    window.__STONEEXCH_BET_SINCE__ = Date.now();
    var started = window.__STONEEXCH_BET_SINCE__;
    setTimeout(function () {
      if (
        window.__STONEEXCH_BET_IN_FLIGHT__ &&
        window.__STONEEXCH_BET_SINCE__ === started
      ) {
        clearBetInFlight();
        showBetError("Bet request timed out. Please try again.");
      }
    }, 22000);
  }

  function notifyBetUiRefresh() {
    try {
      window.dispatchEvent(new Event("stoneexch:bet-placed"));
      window.dispatchEvent(new Event("stoneexch:refresh-current-bets"));
    } catch (e0) {}
    try {
      setTimeout(function () {
        window.dispatchEvent(new Event("stoneexch:refresh-userdata"));
      }, 350);
    } catch (e0b) {}
    refreshWalletFromUserdata(500);
    refreshWalletFromUserdata(1500);
    if (window.__stoneexchRefreshSportsUserbook) {
      setTimeout(function () {
        try {
          window.__stoneexchRefreshSportsUserbook();
        } catch (e1) {}
      }, 250);
    }
  }

  function refreshWalletFromUserdata(delay) {
    if (!window.fetch) return;
    setTimeout(function () {
      try {
        window
          .fetch("/api/front/userdata", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
            credentials: "same-origin",
            cache: "no-store",
          })
          .then(function (res) {
            return res.text();
          })
          .then(function (text) {
            var outer = JSON.parse(text || "{}");
            var body = decryptPayload(outer);
            var w = extractWallet(body);
            if (!w) return;
            paintHeaderWallet(w.bal, w.exp);
          })
          .catch(function () {});
      } catch (e) {}
    }, delay || 0);
  }

  function formatMoney(n) {
    var x = Number(n);
    if (isNaN(x)) return "0";
    return x.toFixed(2).replace(/\.?0+$/, "");
  }

  function paintHeaderWallet(bal, exp) {
    var box =
      document.querySelector(".header .user-balance") ||
      document.querySelector(".user-balance");
    if (!box) return;
    var rows = box.children;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.querySelector) continue;
      var span = row.querySelector("span");
      var b = row.querySelector("b");
      if (!span || !b) continue;
      var label = String(span.textContent || "").toLowerCase();
      if (label.indexOf("balance") !== -1 && bal != null) {
        var balText = formatMoney(bal);
        if (b.textContent !== balText) b.textContent = balText;
      }
      if (label.indexOf("exp") !== -1 && exp != null) {
        var expText = formatMoney(exp);
        if (b.textContent !== expText) b.textContent = expText;
      }
    }
  }

  function isDemoFromPersist() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return false;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      var data = user.data || {};
      return String(data.uname || "").trim().toLowerCase() === "demo";
    } catch (e) {
      return false;
    }
  }

  function extractWallet(body) {
    if (!body || body.status !== 200) return null;
    var data = body.data && typeof body.data === "object" ? body.data : body;
    var wallet = data.balanceData || data;
    var bal = wallet.bal != null ? wallet.bal : wallet.balance;
    if (bal == null && body.bal != null) bal = body.bal;
    if (bal == null) return null;
    var exp = wallet.exp != null ? wallet.exp : wallet.exposure;
    if (exp == null && body.exp != null) exp = body.exp;
    if (exp == null) exp = 0;
    exp = Number(exp);
    if (typeof window.__stoneexchNormalizeExposure === "function") {
      exp = window.__stoneexchNormalizeExposure(exp);
    }
    var uname = String(
      (data.uname || wallet.uname || "") + ""
    )
      .trim()
      .toLowerCase();
    var isDemo = uname === "demo" || isDemoFromPersist();
    return { bal: bal, exp: exp, isDemoUser: isDemo };
  }

  function demoStartBalance() {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw) return 1500;
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      var data = user.data || {};
      if (data.balanceData && data.balanceData.bal != null) {
        return Number(data.balanceData.bal);
      }
      if (data.bal != null) return Number(data.bal);
      if (data.balance != null) return Number(data.balance);
    } catch (e) {}
    return 1500;
  }

  function applyWalletFromBet(body) {
    window.__STONEEXCH_LAST_BET_OK_AT__ = Date.now();
    var w = extractWallet(body);
    if (!w) {
      closeBetSlip();
      notifyBetUiRefresh();
      return;
    }
    closeBetSlip();
    notifyBetUiRefresh();
    var bal = w.bal;
    var exp = w.exp;
    var isDemo = w.isDemoUser;
    if (isDemo) {
      bal = demoStartBalance();
    }
    setTimeout(function () {
      var store = window.__STONEEXCH_STORE__ || findReduxStore();
      if (store) {
        try {
          store.dispatch({
            type: "user/setUserBalance",
            payload: {
              balanceData: {
                bal: bal,
                exp: exp,
                bcode: "INR",
                isDemoUser: isDemo,
              },
            },
          });
        } catch (e) {}
      }
      try {
        var raw = localStorage.getItem("persist:root");
        if (raw) {
          var root = JSON.parse(raw);
          var user = JSON.parse(root.user || "{}");
          user.data = user.data || {};
          user.data.bal = bal;
          user.data.exp = exp;
          user.data.isDemoUser = isDemo;
          user.data.balanceData = user.data.balanceData || {};
          user.data.balanceData.bal = bal;
          user.data.balanceData.exp = exp;
          user.data.balanceData.bcode = user.data.balanceData.bcode || "INR";
          user.data.balanceData.isDemoUser = isDemo;
          root.user = JSON.stringify(user);
          localStorage.setItem("persist:root", JSON.stringify(root));
        }
      } catch (e) {}
      paintHeaderWallet(bal, exp);
      if (window.__stoneexchMarkBrowserSession) {
        try {
          window.__stoneexchMarkBrowserSession();
        } catch (e0) {}
      }
      if (window.__stoneexchTouchSessionPing) {
        try {
          window.__stoneexchTouchSessionPing();
        } catch (e1) {}
      }
    }, 0);
  }

  function betErrorMessage(payload) {
    if (!payload || typeof payload !== "object") return "Bet failed";
    if (payload.msg) return String(payload.msg);
    if (payload.data && payload.data.msg) return String(payload.data.msg);
    return "Bet failed";
  }

  function onBetFailure(payload) {
    var lastOk = Number(window.__STONEEXCH_LAST_BET_OK_AT__ || 0);
    if (lastOk && Date.now() - lastOk < 3000) {
      clearBetInFlight();
      notifyBetUiRefresh();
      return;
    }
    closeBetSlip();
    clearBetInFlight();
    var msg = betErrorMessage(payload);
    showBetError(msg);
  }

  function onBetResponse(url, status, responseText) {
    if (!isBetUrl(url)) return;
    clearBetInFlight();
    setTimeout(function () {
      try {
        var outer = JSON.parse(responseText || "{}");
        var body = decryptPayload(outer);
        var st = body && body.status;
        var stNum = st != null && st !== "" ? Number(st) : NaN;
        var bodyFail =
          st === false ||
          st === "false" ||
          stNum === 400 ||
          stNum === 401 ||
          stNum === 100 ||
          (body && body.success === false);
        if (status >= 200 && status < 300 && !bodyFail) {
          window.__STONEEXCH_LAST_BET_OK_AT__ = Date.now();
          if (isCasinoBetUrl(url)) {
            window.__STONEEXCH_CASINO_BET_COOLDOWN__ = Date.now();
          }
          applyWalletFromBet(body);
          return;
        }
        if (status >= 400 || bodyFail) {
          onBetFailure(body || { msg: "Bet Not Confirm Check Balance." });
          return;
        }
      } catch (e) {
        if (status >= 200 && status < 300) {
          applyWalletFromBet({ status: 200 });
        } else if (status >= 400) {
          onBetFailure({ msg: "Bet failed" });
        } else if (!isCasinoBetUrl(url)) {
          window.__STONEEXCH_BET_IN_FLIGHT__ = false;
        }
      }
    }, 0);
  }

  var SPORT_GAME_STATUS_MSG = "Bet Not Confirm Check Game Status.";

  /** Locks that still apply when section gscode==1 (stone/Python parity).
   *  SUSPENDED label with gscode=1 is a BM/Tied flash — do not false-reject. */
  function sportStatusBlocksOpenGscode(text) {
    var u = String(text || "")
      .trim()
      .toUpperCase();
    if (!u || u === "OPEN" || u === "ACTIVE" || u === "SUSPENDED") return false;
    if (
      u === "CLOSED" ||
      u === "REMOVED" ||
      u === "LOCKED" ||
      u === "SETTLED" ||
      u === "COMPLETED"
    ) {
      return true;
    }
    if (u.indexOf("BALL RUN") !== -1 || u.replace(/\s+/g, "") === "BALLRUNNING") {
      return true;
    }
    return false;
  }

  function racketUnsettledMname(betData) {
    var et = 0;
    try {
      et = Number(betData && (betData.etid != null ? betData.etid : betData.eventId));
    } catch (e1) {}
    if (et !== 1 && et !== 2 && et !== 5 && et !== 8) {
      try {
        var ctx0 = window.__GAME_DETAILS_CTX__;
        et = Number(ctx0 && ctx0.state && (ctx0.state.etid || ctx0.state.eventTypeId));
      } catch (e2) {}
    }
    if (et !== 1 && et !== 2 && et !== 5 && et !== 8) return false;
    var mname = String(
      (betData && (betData.marketName || betData.mname || betData.market)) || ""
    ).trim();
    if (!mname) {
      try {
        var ctx = window.__GAME_DETAILS_CTX__;
        var gd = ctx && ctx.state && ctx.state.gameData;
        var mid = betData && (betData.marketId != null ? betData.marketId : betData.mid);
        if (gd && mid != null) {
          for (var i = 0; i < gd.length; i++) {
            if (gd[i] && String(gd[i].mid) === String(mid)) {
              mname = String(gd[i].mname || gd[i].marketName || "").trim();
              break;
            }
          }
        }
      } catch (e3) {}
    }
    if (!mname) return false;
    var n = mname.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (n === "match_odds" || n.indexOf("match_odds") !== -1) return false;
    if (n.indexOf("bookmaker") !== -1 || n.indexOf("book_maker") !== -1) return false;
    if (/^bm\d*$/.test(n)) return false;
    if (n === "matchodds" || n === "home_away") return false;
    if (et === 1) {
      if (n.indexOf("over_under") !== -1 || n.indexOf("under_over") !== -1) return false;
      if (n.indexOf("draw_no_bet") !== -1 || n === "dnb") return false;
      if (n.indexOf("both_teams") !== -1 || n.indexOf("btts") !== -1) return false;
      if (n.indexOf("next_goal") !== -1) return false;
      if (n.indexOf("tied_match") !== -1 || n === "tiedmatch") return false;
      return true;
    }
    if (/\d+(?:st|nd|rd|th)?_set_winner/.test(n)) return false;
    if (/\d+(?:st|nd|rd|th)?\s*set\s*winner/i.test(mname)) return false;
    return true;
  }

  function isCricketMeterBet(betData) {
    if (!betData) return false;
    var g = String(betData.gType || betData.gtype || "").toLowerCase();
    var name = String(
      betData.marketName || betData.mname || betData.market || ""
    )
      .toLowerCase()
      .trim();
    if (g === "meter" || name === "meter") return true;
    var et = 0;
    try {
      et = Number(betData.etid != null ? betData.etid : betData.eventId);
    } catch (e0) {}
    if (!et) {
      var pm = String(window.location.pathname || "").match(
        /\/game-details\/(\d+)\//i
      );
      et = pm ? Number(pm[1]) : 0;
    }
    if (et !== 4) return false;
    try {
      var ctxM = window.__GAME_DETAILS_CTX__;
      var gdM = ctxM && ctxM.state && ctxM.state.gameData;
      var midM = betData.marketId != null ? betData.marketId : betData.mid;
      if (gdM && midM != null) {
        for (var mi = 0; mi < gdM.length; mi++) {
          if (!gdM[mi] || String(gdM[mi].mid) !== String(midM)) continue;
          var gt = String(gdM[mi].gtype || gdM[mi].gType || "").toLowerCase();
          var mn = String(gdM[mi].mname || "").toLowerCase().trim();
          return gt === "meter" || mn === "meter";
        }
      }
    } catch (e1) {}
    return false;
  }

  function sportLineLockedFromGameData(betData) {
    if (!betData) return false;
    if (isCricketMeterBet(betData)) return true;
    if (racketUnsettledMname(betData)) return true;
    var ctx = null;
    try {
      ctx = window.__GAME_DETAILS_CTX__;
    } catch (e) {}
    var gameData = ctx && ctx.state && Array.isArray(ctx.state.gameData) ? ctx.state.gameData : null;
    if (!gameData || !gameData.length) return false;
    var mid = betData.marketId != null ? betData.marketId : betData.mid;
    var sid = betData.sectionId != null ? betData.sectionId : betData.sid;
    if (mid == null) return false;
    for (var i = 0; i < gameData.length; i++) {
      var m = gameData[i];
      if (!m || String(m.mid) !== String(mid)) continue;
      // Market-level lock only when gscode explicitly off (SPA suspended-table).
      if (m.gscode != null && m.gscode !== "" && Number(m.gscode) !== 1) return true;
      var sections = m.section || m.s || [];
      if (!sections.length) return false;
      if (sid == null || sid === "") return false;
      for (var s = 0; s < sections.length; s++) {
        var sec = sections[s];
        if (!sec) continue;
        var secId = sec.sid != null ? sec.sid : sec.sno != null ? sec.sno : sec.sectionId;
        if (String(secId) !== String(sid)) continue;
        // Positive lock only — never reject when section missing/unknown.
        if (sec.gscode != null && sec.gscode !== "" && Number(sec.gscode) !== 1) return true;
        if (sportStatusBlocksOpenGscode(sec.gstatus || sec.status)) return true;
        return false;
      }
      return false;
    }
    return false;
  }

  function guardBetRequest(url) {
    if (isCasinoBetUrl(url)) return null;
    if (isCasinoPage() && casinoPageBetData()) {
      return null;
    }
    var store = window.__STONEEXCH_STORE__ || null;
    var betData = resolveBetDataForValidation(store);
    // Game-details: toast + abort (no fake JSON 400 — SPA decrypt would break).
    if (isGameDetailsPage() && (gameDetailsBetData() || betData)) {
      betData = betData || gameDetailsBetData();
      if (sportLineLockedFromGameData(betData)) {
        // Toast comes from SPA placebet then() after we complete the XHR.
        return SPORT_GAME_STATUS_MSG;
      }
      if (validateBetAmount(betData)) {
        return "Min Max stake problem.";
      }
      return null;
    }
    var rangeErr = validateBetAmount(betData);
    return rangeErr;
  }

  /**
   * Finish the axios XHR without hitting the network.
   * SPA placebet does y(true) before send and y(false) only in finally —
   * abort()-without-send leaves the Place Bet spinner spinning forever.
   * Return encrypted {status:400} so callApi decrypts and then/finally run.
   */
  function completeXhrWithError(xhr, msg) {
    var inner = {
      status: 400,
      success: false,
      msg: String(msg || "Bet failed"),
      data: null,
    };
    var enc = encryptPayload(inner);
    var body = enc
      ? JSON.stringify({ data: enc })
      : JSON.stringify(inner);
    try {
      Object.defineProperty(xhr, "status", { value: 200, configurable: true });
      Object.defineProperty(xhr, "statusText", { value: "OK", configurable: true });
      Object.defineProperty(xhr, "responseText", { value: body, configurable: true });
      Object.defineProperty(xhr, "response", { value: body, configurable: true });
      Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
      Object.defineProperty(xhr, "getResponseHeader", {
        value: function (name) {
          if (String(name || "").toLowerCase() === "content-type") {
            return "application/json; charset=utf-8";
          }
          return null;
        },
        configurable: true,
      });
      Object.defineProperty(xhr, "getAllResponseHeaders", {
        value: function () {
          return "content-type: application/json; charset=utf-8\r\n";
        },
        configurable: true,
      });
    } catch (e) {}
    setTimeout(function () {
      try {
        if (typeof xhr.onreadystatechange === "function") xhr.onreadystatechange();
        if (typeof xhr.onload === "function") xhr.onload();
        xhr.dispatchEvent(new Event("readystatechange"));
        xhr.dispatchEvent(new Event("load"));
        xhr.dispatchEvent(new Event("loadend"));
      } catch (e2) {}
    }, 0);
  }

  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__betFixUrl = String(url || "");
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    var url = xhr.__betFixUrl || "";
    if (isBetUrl(url)) {
      var blocked = guardBetRequest(url);
      if (blocked) {
        // Do NOT abort without completing — axios never settles → SPA spinner hangs.
        clearBetInFlight();
        completeXhrWithError(xhr, blocked);
        return;
      }
      startBetWatchdog(url);
      xhr.timeout = 20000;
      xhr.addEventListener("error", function () {
        onBetFailure({ msg: "Bet request failed. Please try again." });
      });
      xhr.addEventListener("abort", function () {
        clearBetInFlight();
      });
      xhr.addEventListener("timeout", function () {
        onBetFailure({ msg: "Bet request timed out. Please try again." });
      });
      xhr.addEventListener("loadend", function () {
        setTimeout(function () {
          if (window.__STONEEXCH_BET_IN_FLIGHT__) clearBetInFlight();
        }, 100);
      });
      xhr.addEventListener("load", function () {
        onBetResponse(url, xhr.status, xhr.responseText);
      });
    }
    return origSend.apply(this, arguments);
  };

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      if (isBetUrl(url)) {
        var blocked = guardBetRequest(url);
        if (blocked) {
          clearBetInFlight();
          showBetError(blocked);
          return Promise.reject(new Error(blocked));
        }
        startBetWatchdog(url);
      }
      return origFetch.apply(this, arguments).then(function (res) {
        if (isBetUrl(url)) {
          res
            .clone()
            .text()
            .then(function (text) {
              onBetResponse(url, res.status, text);
            })
            .catch(function () {
              onBetResponse(url, res.status, "");
            });
        }
        return res;
      }).catch(function (err) {
        if (isBetUrl(url)) {
          var msg = String((err && err.message) || "");
          if (
            msg === "Min Max stake problem." ||
            msg === SPORT_GAME_STATUS_MSG
          ) {
            clearBetInFlight();
          } else {
            onBetFailure({ msg: "Bet request failed. Please try again." });
          }
        }
        throw err;
      });
    };
  }
})();
