/**
 * Sports game-details: match stoneexch99 Place Bet modal (India vs Afg etc.).
 * Upstream only opens the Bootstrap modal on IS_MOBILE; desktop gets the right-sidebar slip.
 * We hook game-details useReducer dispatch and always open the modal + hide the sidebar slip.
 */
(function () {
  "use strict";
  if (window.__SPORTS_BET_SLIP_FIX__) return;
  window.__SPORTS_BET_SLIP_FIX__ = true;

  var DEFAULT_MIN = 100;
  var STYLE_ID = "stoneexch-sports-slip-style";
  var SET_BET = "setBetData";
  var SET_BET_AMOUNT = "setBetAmount";
  var SET_BET_RATE = "setBetRate";
  var SET_BET_PROFIT = "setBetProfit";
  var TOGGLE_MODAL = "toggleBetModal";
  var SET_BUTTONS = "setButtonList";
  var FANCY_PROFIT_TYPES = {
    fancy: 1,
    fancy1: 1,
    fancy2: 1,
    session: 1,
    oddeven: 1,
    khado: 1,
    meter: 1,
    line: 1,
  };
  var ORIGINAL_SPORT_BUTTONS = [
    { bid: 1, btxt: "1k", bval: 1000 },
    { bid: 2, btxt: "2k", bval: 2000 },
    { bid: 3, btxt: "5k", bval: 5000 },
    { bid: 4, btxt: "10k", bval: 10000 },
    { bid: 5, btxt: "20k", bval: 20000 },
    { bid: 6, btxt: "25k", bval: 25000 },
    { bid: 7, btxt: "50k", bval: 50000 },
    { bid: 8, btxt: "75k", bval: 75000 },
    { bid: 9, btxt: "90k", bval: 90000 },
    { bid: 10, btxt: "95k", bval: 95000 },
  ];
  var LEGACY_SPORT_BTXTS = {
    "100": 1,
    "500": 1,
    "1000": 1,
    "5000": 1,
    "10000": 1,
    "25000": 1,
    "50000": 1,
    "100000": 1,
  };

  function isLegacySportButtons(list) {
    if (!list || !list.length) return false;
    var hasK = false;
    var legacy = 0;
    for (var i = 0; i < list.length; i++) {
      var txt = String((list[i] && list[i].btxt) || "").trim();
      if (/k$/i.test(txt)) hasK = true;
      if (LEGACY_SPORT_BTXTS[txt]) legacy += 1;
    }
    return !hasK && legacy >= 4;
  }

  function sportButtonsForSlip(state) {
    if (window.__STONEEXCH_BTNS_GAME__ && window.__STONEEXCH_BTNS_GAME__.length) {
      if (!isLegacySportButtons(window.__STONEEXCH_BTNS_GAME__)) {
        return window.__STONEEXCH_BTNS_GAME__;
      }
    }
    if (state && state.buttonList && state.buttonList.length && !isLegacySportButtons(state.buttonList)) {
      return state.buttonList;
    }
    // Instant chips like scrape site — don't wait on /buttonlist round-trip.
    return ORIGINAL_SPORT_BUTTONS;
  }

  function isGameDetailsPage() {
    return /\/game-details\//i.test(String(window.location.pathname || ""));
  }

  function isHomePath() {
    var p = String(window.location.pathname || "").toLowerCase();
    return p === "/home" || p === "/home/" || p === "/home-page.html";
  }

  function isSportsSlipPage() {
    return isGameDetailsPage() || isHomePath();
  }

  function parseLimit(raw) {
    var n = parseFloat(raw);
    return isFinite(n) && n > 0 ? n : null;
  }

  function wholeRupees(val) {
    return Math.round(Number(val) || 0);
  }

  /**
   * SPA dA() only handles match/match1 — fancy/khado/session stay Profit: 0.
   * Mirror server sportProfit for Expected profit preview on the slip.
   */
  function calcSlipProfit(bet) {
    if (!bet) return 0;
    var amount = parseFloat(bet.amount);
    var rate = parseFloat(bet.uRate);
    if (!isFinite(amount) || !(amount > 0) || !isFinite(rate)) return 0;
    var gtype = String(bet.gType || bet.gtype || "").toLowerCase();
    var btype = String(bet.betType || "back").toLowerCase();
    if (btype.indexOf("lay") !== -1) {
      return wholeRupees(amount);
    }
    if (gtype === "match") {
      return parseFloat(((rate - 1) * amount).toFixed(2));
    }
    if (gtype === "match1" || gtype === "bookmaker" || gtype === "bm") {
      if (rate > 1 && rate < 2) return wholeRupees(amount * (rate - 1));
      return wholeRupees((rate * amount) / 100);
    }
    if (FANCY_PROFIT_TYPES[gtype]) {
      var pct = rate;
      var size = parseFloat(bet.size);
      if (
        gtype === "fancy" &&
        isFinite(size) &&
        size > 0 &&
        size < 10000
      ) {
        pct = size;
      }
      return wholeRupees((pct * amount) / 100);
    }
    if (rate >= 2) return wholeRupees((rate * amount) / 100);
    if (rate > 1) return parseFloat(((rate - 1) * amount).toFixed(2));
    return 0;
  }

  function needsFancyProfitFix(bet) {
    if (!bet) return false;
    var gtype = String(bet.gType || bet.gtype || "").toLowerCase();
    if (!FANCY_PROFIT_TYPES[gtype]) return false;
    var amount = parseFloat(bet.amount);
    if (!isFinite(amount) || !(amount > 0)) return false;
    return Number(bet.profit) !== Number(calcSlipProfit(bet));
  }

  function applySlipProfit(bet, dispatchFn) {
    if (!bet || typeof dispatchFn !== "function") return;
    var gtype = String(bet.gType || bet.gtype || "").toLowerCase();
    if (!FANCY_PROFIT_TYPES[gtype]) return;
    var next = calcSlipProfit(bet);
    if (Number(bet.profit) === Number(next)) return;
    try {
      dispatchFn({ type: SET_BET_PROFIT, payload: next });
    } catch (e) {}
  }

  function marketLimits(gameData, betData) {
    if (!gameData || !betData) return null;
    var mid = betData.marketId;
    if (mid == null) return null;
    var sid = betData.sectionId != null ? betData.sectionId : betData.sid;
    for (var i = 0; i < gameData.length; i++) {
      var m = gameData[i];
      if (!m || m.mid != mid) continue;
      var min = parseLimit(m.min);
      var max = parseLimit(m.max);
      var gtype = String(m.gtype || m.gType || "").toLowerCase();
      // Fancy / meter / oddeven etc. — limits live on the section row.
      if (m.section && m.section.length && sid != null && gtype !== "match") {
        for (var s = 0; s < m.section.length; s++) {
          var sec = m.section[s];
          if (!sec || (sec.sid != sid && sec.sno != sid)) continue;
          min = parseLimit(sec.min) || min;
          max = parseLimit(sec.max) || max;
          break;
        }
      }
      if (!min) min = DEFAULT_MIN;
      // MATCH_ODDS SPA Max: iplay ? maxb : umaxbof (Max:1 must win over market.max=2000).
      if (gtype === "match") {
        var displayMax = m.iplay ? parseLimit(m.maxb) : parseLimit(m.umaxbof);
        if (!displayMax) displayMax = parseLimit(m.umaxbof) || parseLimit(m.maxb) || max;
        max = displayMax || null;
      } else if (!max && gtype === "match1") {
        max = parseLimit(m.maxb) || parseLimit(m.umaxbof);
      }
      return { min: min, max: max || null };
    }
    return null;
  }

  function runnerSections(gameData, betData) {
    if (!gameData || !betData || !betData.marketId) return null;
    for (var i = 0; i < gameData.length; i++) {
      var m = gameData[i];
      if (!m || m.mid != betData.marketId || !m.section || !m.section.length) continue;
      return m.section.map(function (sec) {
        return { nat: sec.nat, sid: sec.sid };
      });
    }
    return null;
  }

  function parseBval(raw) {
    var text = String(raw == null ? "" : raw).trim().toUpperCase();
    if (!text) return 0;
    if (text.endsWith("K")) return Math.round(parseFloat(text.slice(0, -1)) * 1000) || 0;
    var n = parseFloat(text);
    return isFinite(n) ? n : 0;
  }

  function buttonsEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      var left = a[i] || {};
      var right = b[i] || {};
      if (parseBval(left.bval) !== parseBval(right.bval)) return false;
      if (String(left.btxt || "").trim().toLowerCase() !== String(right.btxt || "").trim().toLowerCase()) {
        return false;
      }
    }
    return true;
  }

  function betDataNeedsPatch(bet, gameData) {
    if (!bet) return false;
    var gtype = String(bet.gType || bet.gtype || "").toLowerCase();
    var limits = marketLimits(gameData, bet);
    if (limits) {
      if (!parseLimit(bet.min) && limits.min) return true;
      if (!parseLimit(bet.max) && limits.max) return true;
      // MATCH_ODDS: SPA may stash market.max=2000 while header Max is maxb=1.
      if (gtype === "match" && limits.max && parseLimit(bet.max) !== limits.max) return true;
    }
    if ((gtype === "match" || gtype === "match1") && (!bet.sections || !bet.sections.length)) {
      var secs = runnerSections(gameData, bet);
      if (secs && secs.length) return true;
    }
    if (!bet.liveBook || typeof bet.liveBook !== "object") return true;
    if (bet.profit == null) return true;
    if (needsFancyProfitFix(bet)) return true;
    return false;
  }

  function userEditingSlip() {
    var el = document.activeElement;
    if (!el || !el.closest) return false;
    return !!el.closest(
      ".modal.show .place-bet-modal input, .modal.show .place-bet-modal textarea, .place-bet-container input, .place-bet-box input"
    );
  }

  function patchBetData(betData, gameData) {
    if (!betData) return null;
    var out = Object.assign({}, betData);
    var gtype = String(out.gType || out.gtype || "").toLowerCase();
    var limits = marketLimits(gameData, out);
    if (limits) {
      // Keep real min/max for all sports lines (match Range stays hidden by SPA gType check).
      if (!parseLimit(out.min) && limits.min) out.min = limits.min;
      // MATCH_ODDS: always overwrite max from header maxb/umaxbof (Max:1 vs market.max).
      if (gtype === "match" && limits.max) out.max = limits.max;
      else if (!parseLimit(out.max) && limits.max) out.max = limits.max;
    }
    if ((gtype === "match" || gtype === "match1") && (!out.sections || !out.sections.length)) {
      var secs = runnerSections(gameData, out);
      if (secs && secs.length) out.sections = secs;
    }
    if (!out.liveBook || typeof out.liveBook !== "object") out.liveBook = {};
    if (FANCY_PROFIT_TYPES[gtype]) {
      out.profit = calcSlipProfit(out);
    } else if (out.profit == null) {
      out.profit = 0;
    }
    return out;
  }

  function isGameReducerState(st) {
    if (!st || typeof st !== "object") return false;
    if (!Object.prototype.hasOwnProperty.call(st, "showBetModal")) return false;
    if (!Object.prototype.hasOwnProperty.call(st, "betData")) return false;
    if (Array.isArray(st.gameData) && Object.prototype.hasOwnProperty.call(st, "gameDetails")) {
      return true;
    }
    return isHomePath();
  }

  function reducerFromFiber(fiber) {
    if (!fiber) return null;
    var hook = fiber.memoizedState;
    while (hook) {
      var st = hook.memoizedState;
      if (isGameReducerState(st)) {
        var dispatch = hook.queue && hook.queue.dispatch;
        if (typeof dispatch === "function") {
          return { state: st, dispatch: dispatch, queue: hook.queue };
        }
      }
      hook = hook.next;
    }
    return null;
  }

  function walkGameFiber(fiber, depth) {
    if (!fiber || depth > 120) return null;
    var hit = reducerFromFiber(fiber);
    if (hit) return hit;
    return walkGameFiber(fiber.child, depth + 1) || walkGameFiber(fiber.sibling, depth + 1);
  }

  function isSportsBetPage() {
    var p = String(window.location.pathname || "").toLowerCase();
    return (
      /\/game-details\//.test(p) ||
      /\/all-sports\//.test(p) ||
      p === "/" ||
      isHomePath() ||
      /\/inplay/.test(p)
    );
  }

  function findGameContext() {
    if (!isSportsBetPage()) return null;
    var root = document.getElementById("root");
    if (!root) return null;
    var key = Object.keys(root).find(function (k) {
      return k.indexOf("__reactContainer") === 0 || k.indexOf("__reactFiber") === 0;
    });
    if (!key) return null;
    var start = root[key];
    var hit = walkGameFiber(start, 0);
    if (hit) return hit;
    for (var f = start && start.return; f; f = f.return) {
      hit = reducerFromFiber(f) || walkGameFiber(f.child, 0);
      if (hit) return hit;
    }
    return null;
  }

  function isMobileViewport() {
    return window.innerWidth < 1280;
  }

  function modalBetSlipVisible() {
    return !!document.querySelector(
      ".modal.show .place-bet-modal:not(.casino-bet-modal)"
    );
  }

  function headerOnlyPlaceBetModal() {
    var modal = document.querySelector(".modal.show");
    if (!modal) return false;
    var title = modal.querySelector(".modal-header, .place-bet-box-header");
    if (!title) return false;
    if (!/place\s*bet/i.test(title.textContent || "")) return false;
    var body = modal.querySelector(
      ".place-bet-modal:not(.casino-bet-modal) .stakeinput, .place-bet-modal:not(.casino-bet-modal) .place-bet-buttons"
    );
    return !body;
  }

  function cachedContext() {
    if (!isSportsBetPage()) {
      window.__GAME_DETAILS_CTX__ = null;
      return null;
    }
    var ctx = findGameContext();
    if (ctx) window.__GAME_DETAILS_CTX__ = ctx;
    else ctx = window.__GAME_DETAILS_CTX__ || null;
    return ctx;
  }

  function gameDispatch(action) {
    var ctx = cachedContext();
    if (!ctx || typeof ctx.dispatch !== "function") return false;
    try {
      ctx.dispatch(action);
      return true;
    } catch (e) {
      return false;
    }
  }

  function injectStyles() {
    var style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent =
      "@media (max-width:1279px){html.stoneexch-sports-slip-modal .right-sidebar:not(.casino-right-sidebar) .place-bet-container,html.stoneexch-sports-slip-modal .right-sidebar:not(.casino-right-sidebar) .place-bet-box-header{display:none!important}}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal).back{background-color:#72bbef!important}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal).lay{background-color:#faa9ba!important}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal){padding:10px;display:block!important;visibility:visible!important;height:auto!important;overflow:visible!important}" +
      "html.stoneexch-sports-slip-modal .modal.show .modal-body{display:block!important;visibility:visible!important;height:auto!important;overflow:visible!important}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .odd-stake-box{background:#ffffff45;padding:4px}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .odds-count{display:block!important;background:#ffffff45;padding:4px;margin-top:4px}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .stakeactionminus," +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .stakeactionplus{background:var(--bg-secondary);height:28px;width:28px;line-height:28px;padding:0;float:left;border-radius:0;color:var(--text-secondary)}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .stakeinput{width:calc(100% - 56px);height:28px;float:left}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .stakeinput:disabled{background-color:#fff;border:1px solid #666;color:#000}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .place-bet-buttons{display:flex;flex-wrap:wrap;gap:2px;padding:0}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .place-bet-buttons .btn-place-bet{width:calc(25% - 1.5px);background-color:var(--bg-secondary85);color:var(--text-secondary);border-radius:0;font-weight:bold}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .place-bet-btn-box{display:flex}" +
      ".modal.show .place-bet-modal:not(.casino-bet-modal) .place-bet-btn-box .btn{width:25%;font-size:14px;font-weight:bold}" +
      "@media (max-width:1279px){" +
      "html.stoneexch-sports-slip-modal .modal.show{padding:0!important}" +
      "html.stoneexch-sports-slip-modal .modal.show .modal-dialog{margin:0 auto!important;max-width:100%!important;width:100%!important}" +
      "}" +
      "@media (min-width:1280px){" +
      "html.stoneexch-sports-slip-modal .modal.show .modal-dialog{max-width:420px;margin:0 auto}" +
      "}" +
      /* Matched Bet / My Bet — row borders for separation */
      ".my-bet-container .my-bets table.table," +
      ".center-main-container .menu-tabs ~ .table-responsive table.table{" +
      "border-collapse:separate!important;border-spacing:0 3px" +
      "}" +
      ".my-bet-container .my-bets table.table tbody tr.back," +
      ".my-bet-container .my-bets table.table tbody tr.lay," +
      ".center-main-container .menu-tabs ~ .table-responsive table.table tbody tr.back," +
      ".center-main-container .menu-tabs ~ .table-responsive table.table tbody tr.lay{" +
      "border:1px solid rgba(0,0,0,.32)!important;" +
      "outline:1px solid rgba(0,0,0,.08)" +
      "}" +
      ".my-bet-container .my-bets table.table tbody tr td," +
      ".center-main-container .menu-tabs ~ .table-responsive table.table tbody tr td{" +
      "border-top:1px solid rgba(0,0,0,.14)!important;" +
      "border-bottom:1px solid rgba(0,0,0,.14)!important" +
      "}";
  }

  function refreshStakeButtons() {
    if (typeof window.__STONEEXCH_REFRESH_STAKE_BUTTONS__ === "function") {
      try {
        window.__STONEEXCH_REFRESH_STAKE_BUTTONS__();
      } catch (e) {}
    }
  }

  function pushButtonListToGame(buttons) {
    if (!buttons || !buttons.length) return;
    gameDispatch({ type: SET_BUTTONS, payload: buttons });
  }

  function fetchGameButtons() {
    var xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/front/buttonlist", true);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.withCredentials = true;
    xhr.onload = function () {
      if (xhr.status !== 200) return;
      try {
        var outer = JSON.parse(xhr.responseText || "{}");
        var body = outer;
        if (typeof outer.data === "string" && window.CryptoJS) {
          body = JSON.parse(
            CryptoJS.AES.decrypt(outer.data, "cae7b808-8b1e-4f47-87a5-1a4b6a08030e").toString(
              CryptoJS.enc.Utf8
            )
          );
        } else if (outer.data && typeof outer.data === "object") {
          body = outer.data;
        }
        var t1 = body && body.data && body.data.t1;
        if (!t1 && body && body.t1) t1 = body.t1;
        if (t1 && t1.length) pushButtonListToGame(t1);
      } catch (e2) {}
    };
    xhr.send(JSON.stringify({ data: "" }));
  }

  var lastKey = "";
  var slipStable = false;
  var emptyModalTries = 0;

  function syncSlip() {
    if (!isSportsSlipPage()) {
      lastKey = "";
      slipStable = false;
      document.documentElement.classList.remove("stoneexch-sports-slip-modal");
      return;
    }
    if (window.__STONEEXCH_BET_IN_FLIGHT__) return;
    if (userEditingSlip()) return;
    var ctx = cachedContext();
    if (!ctx) return;
    var state = ctx.state;
    if (!state || !state.betData) {
      lastKey = "";
      slipStable = false;
      document.documentElement.classList.remove("stoneexch-sports-slip-modal");
      return;
    }

    var bet = state.betData;
    if (state.showBetModal && !bet) {
      gameDispatch({ type: TOGGLE_MODAL, payload: false });
      lastKey = "";
      slipStable = false;
      document.documentElement.classList.remove("stoneexch-sports-slip-modal");
      return;
    }
    var key =
      String(bet.marketId || "") +
      ":" +
      String(bet.sectionId || "") +
      ":" +
      String(bet.betType || "");
    if (betDataNeedsPatch(bet, state.gameData)) {
      gameDispatch({ type: SET_BET, payload: patchBetData(bet, state.gameData) });
      key += ":p";
      slipStable = false;
    }

    if (isMobileViewport()) {
      if (!state.showBetModal) {
        gameDispatch({ type: TOGGLE_MODAL, payload: true });
        slipStable = false;
      }
      if (state.showBetModal || modalBetSlipVisible()) {
        document.documentElement.classList.add("stoneexch-sports-slip-modal");
      }
      if (headerOnlyPlaceBetModal() && emptyModalTries < 4) {
        emptyModalTries += 1;
        gameDispatch({ type: TOGGLE_MODAL, payload: false });
        setTimeout(function () {
          gameDispatch({ type: TOGGLE_MODAL, payload: true });
        }, 0);
        slipStable = false;
      }
    } else {
      document.documentElement.classList.remove("stoneexch-sports-slip-modal");
    }

    var slipButtons = sportButtonsForSlip(state);
    if (!slipButtons || !slipButtons.length) {
      refreshStakeButtons();
      slipStable = false;
    } else if (
      !state.buttonList ||
      !state.buttonList.length ||
      isLegacySportButtons(state.buttonList) ||
      !buttonsEqual(state.buttonList, slipButtons)
    ) {
      pushButtonListToGame(slipButtons);
      slipStable = false;
    }
    if (lastKey === key && !betDataNeedsPatch(bet, state.gameData)) {
      slipStable = true;
    }
    lastKey = key;
    if (modalBetSlipVisible()) emptyModalTries = 0;
  }

  /** gscode!=1 markets (tennis non-autosettle etc.) — never open amount slip. */
  function sportLineGscodeLocked(bet, gameData) {
    if (!bet || !gameData || !gameData.length) return false;
    var mid = bet.marketId != null ? bet.marketId : bet.mid;
    var sid = bet.sectionId != null ? bet.sectionId : bet.sid;
    if (mid == null) return false;
    for (var i = 0; i < gameData.length; i++) {
      var m = gameData[i];
      if (!m || String(m.mid) !== String(mid)) continue;
      if (m.gscode != null && m.gscode !== "" && Number(m.gscode) !== 1) return true;
      var sections = m.section || m.s || [];
      if (sid == null || sid === "") return false;
      for (var s = 0; s < sections.length; s++) {
        var sec = sections[s];
        if (!sec) continue;
        var secId = sec.sid != null ? sec.sid : sec.sno != null ? sec.sno : sec.sectionId;
        if (String(secId) !== String(sid)) continue;
        if (sec.gscode != null && sec.gscode !== "" && Number(sec.gscode) !== 1) {
          return true;
        }
        return false;
      }
      return false;
    }
    return false;
  }

  function hookGameDispatch() {
    var ctx = findGameContext();
    if (!ctx || !ctx.queue || ctx.queue.dispatch.__slipHooked) return !!ctx;
    var orig = ctx.queue.dispatch;
    ctx.queue.dispatch = function (action) {
      try {
        if (action && action.type === SET_BET && action.payload) {
          var st = ctx.state || (cachedContext() && cachedContext().state);
          var gameData = st && Array.isArray(st.gameData) ? st.gameData : null;
          if (sportLineGscodeLocked(action.payload, gameData)) {
            orig({ type: SET_BET, payload: null });
            orig({ type: TOGGLE_MODAL, payload: false });
            return;
          }
        }
        if (
          action &&
          (action.type === TOGGLE_MODAL || action.type === "eM") &&
          action.payload
        ) {
          var stM = ctx.state || (cachedContext() && cachedContext().state);
          var gdM = stM && Array.isArray(stM.gameData) ? stM.gameData : null;
          var betM = (stM && stM.betData) || action.payload;
          if (betM && sportLineGscodeLocked(betM, gdM)) {
            orig({ type: SET_BET, payload: null });
            orig({ type: TOGGLE_MODAL, payload: false });
            return;
          }
        }
      } catch (e0) {}
      var ret = orig(action);
      try {
        if (
          action &&
          (action.type === SET_BET ||
            action.type === SET_BET_AMOUNT ||
            action.type === SET_BET_RATE ||
            action.type === SET_BET_PROFIT ||
            action.type === "QM" ||
            action.type === TOGGLE_MODAL ||
            action.type === "eM")
        ) {
          setTimeout(function () {
            try {
              var live = cachedContext() || findGameContext();
              if (live && live.state && live.state.betData) {
                if (sportLineGscodeLocked(live.state.betData, live.state.gameData)) {
                  orig({ type: SET_BET, payload: null });
                  orig({ type: TOGGLE_MODAL, payload: false });
                  return;
                }
                applySlipProfit(live.state.betData, orig);
              }
            } catch (e2) {}
            syncSlip();
          }, 0);
        }
      } catch (e) {}
      return ret;
    };
    ctx.queue.dispatch.__slipHooked = true;
    ctx.dispatch = ctx.queue.dispatch;
    window.__GAME_DETAILS_CTX__ = ctx;
    return true;
  }

  function cleanupSportsSlipClass() {
    if (!isSportsSlipPage()) {
      document.documentElement.classList.remove("stoneexch-sports-slip-modal");
    }
  }

  function oddsClickTarget(node) {
    if (!node || !node.closest) return null;
    if (isHomePath()) {
      return node.closest(
        ".bet-table .bet-odd, .bet-table .back, .bet-table .lay, .bet-table .back.odd-box, .bet-table .lay.odd-box"
      );
    }
    return node.closest(
      ".market-odd-box, .game-market .back, .game-market .lay, .bet-table .back.odd-box, .bet-table .lay.odd-box"
    );
  }

  function onOddsClick() {
    if (!isSportsSlipPage()) return;
    hookGameDispatch();
    syncSlip();
    setTimeout(syncSlip, 40);
    setTimeout(syncSlip, 160);
  }

  function boot() {
    cleanupSportsSlipClass();
    if (!isSportsSlipPage()) return;
    injectStyles();
    hookGameDispatch();
    refreshStakeButtons();
    syncSlip();
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (hookGameDispatch()) syncSlip();
      if (slipStable || tries > 40) clearInterval(timer);
    }, 500);
  }

  function isCricketMeterOddsBox(box) {
    if (!box || !box.closest) return false;
    if (!/\/game-details\/4\//i.test(String(window.location.pathname || ""))) {
      return false;
    }
    var market = box.closest(".game-market");
    if (!market) return false;
    var head = market.querySelector(
      ".market-title, .game-title, .fancy-title, .market-name, h4, .header-title"
    );
    var label = String((head && head.textContent) || "").toLowerCase().trim();
    if (label === "meter" || label.indexOf("meter fancy") !== -1) return true;
    try {
      var ctx = window.__GAME_DETAILS_CTX__;
      var gd = ctx && ctx.state && ctx.state.gameData;
      if (gd && gd.length) {
        var txt = String(market.textContent || "").toLowerCase();
        for (var i = 0; i < gd.length; i++) {
          var gt = String((gd[i] && (gd[i].gtype || gd[i].gType)) || "").toLowerCase();
          var mn = String((gd[i] && gd[i].mname) || "").toLowerCase().trim();
          if (gt === "meter" || mn === "meter") {
            if (mn && txt.indexOf(mn) !== -1) return true;
          }
        }
      }
    } catch (e0) {}
    return false;
  }

  function isSuspendedOddsClick(box) {
    if (!box || !box.closest) return false;
    if (box.closest(".suspended-box, .suspended-row, .suspended-table")) return true;
    // Horse MATCH_ODDS: many runners share one .game-market. A withdrawn
    // horse's overlay must not cancel clicks on live odds in the same table.
    var row = box.closest("tr, .odd-row, .runner-row");
    if (
      row &&
      row.querySelector(".suspended-box, .suspended-row, .suspended-table")
    ) {
      return true;
    }
    return false;
  }

  document.addEventListener(
    "click",
    function (ev) {
      if (!isSportsSlipPage()) return;
      var box = oddsClickTarget(ev.target);
      if (!box) return;
      if (isSuspendedOddsClick(box) || isSuspendedOddsClick(ev.target) || isCricketMeterOddsBox(box)) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        if (isCricketMeterOddsBox(box) || isCricketMeterOddsBox(ev.target)) {
          try {
            if (window.toast && typeof window.toast.error === "function") {
              window.toast.error("Bet Not Confirm Check Game Status.");
            }
          } catch (eToast) {}
        }
        return;
      }
      onOddsClick();
    },
    true
  );

  window.__STONEEXCH_PUSH_GAME_BUTTONS__ = function (t1) {
    if (!t1 || !t1.length) return;
    pushButtonListToGame(t1);
    var ctx = cachedContext() || findGameContext();
    if (ctx) window.__GAME_DETAILS_CTX__ = ctx;
    pushButtonListToGame(t1);
  };

  window.addEventListener("stoneexch:stake-buttons", function (ev) {
    if (userEditingSlip()) return;
    var detail = (ev && ev.detail) || {};
    if (detail.scope === "casino") return;
    if (detail.t1 && detail.t1.length) {
      window.__STONEEXCH_PUSH_GAME_BUTTONS__(detail.t1);
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  window.addEventListener("popstate", function () {
    window.__GAME_DETAILS_CTX__ = null;
    cleanupSportsSlipClass();
    setTimeout(boot, 300);
  });

  setInterval(function () {
    if (!/\/game-details\//i.test(String(location.pathname || ""))) return;
    cleanupSportsSlipClass();
  }, 3000);

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var SET_MATCH_BETS = "setMatchBets";
  var SET_BOOK_DATA = "setBookData";

  function decryptApiBody(outer) {
    try {
      if (!outer || typeof outer !== "object") return outer;
      var inner = outer.data;
      if (typeof inner === "string" && window.CryptoJS) {
        inner = JSON.parse(
          CryptoJS.AES.decrypt(inner, API_KEY).toString(CryptoJS.enc.Utf8)
        );
      }
      return inner;
    } catch (e) {
      return outer;
    }
  }

  function getAuthToken() {
    try {
      // Prefer persist (same as local-auth-fix) — localStorage can be stale.
      var raw = localStorage.getItem("persist:root");
      if (raw) {
        var user = JSON.parse(JSON.parse(raw).user || "{}");
        if (user.token) return String(user.token);
      }
    } catch (e) {}
    try {
      var t = localStorage.getItem("token");
      if (t) return String(t);
    } catch (e2) {}
    return "";
  }

  function buildAuthBody(fields) {
    fields = fields || {};
    var tok = getAuthToken();
    if (tok && !fields.token) fields.token = tok;
    if (window.CryptoJS && window.__LIVE_API__) {
      return JSON.stringify({
        data: CryptoJS.AES.encrypt(JSON.stringify(fields), API_KEY).toString(),
      });
    }
    return JSON.stringify(fields);
  }

  function refreshSportsUserbook() {
    if (!isGameDetailsPage()) return;
    var m = String(window.location.pathname || "").match(/\/game-details\/(\d+)\/(\d+)/i);
    if (!m) return;
    var tok = getAuthToken();
    if (!tok) return;
    var xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/front/userbook", true);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.withCredentials = true;
    // Do NOT set Authorization — local-auth-fix injects Bearer on send.
    // Setting it twice merges headers to "Bearer a, Bearer b" → 401.
    xhr.onload = function () {
      if (xhr.status !== 200) return;
      try {
        var body = decryptApiBody(JSON.parse(xhr.responseText || "{}"));
        var empty = !body || body.status !== 200 || !body.data;
        var data = empty ? { bet: [], fancy: [], sportbet: [] } : body.data;
        gameDispatch({ type: SET_MATCH_BETS, payload: data.bet || [] });
        if (empty) {
          gameDispatch({ type: SET_BOOK_DATA, payload: {} });
          return;
        }
        var bookMap = {};
        // Fancy / Over By Over / Ball By Ball often have a single sid — must keep
        // length-1 sdata so market-nation PnL paints after placebet refresh.
        (data.fancy || []).forEach(function (item) {
          if (!item || item.mid == null || !item.sdata) return;
          var sd = item.sdata;
          if (!Array.isArray(sd) || !sd.length) return;
          var clean = sd.filter(function (x) {
            return x && typeof x === "object" && x.amt != null;
          });
          if (!clean.length) return;
          bookMap[item.mid] = clean;
        });
        // Match/BM cashout reads book[0].amt / book[1].amt — require >= 2 runners.
        (data.sportbet || []).forEach(function (item) {
          if (!item || item.mid == null || !item.sdata) return;
          var sd = item.sdata;
          if (!Array.isArray(sd) || sd.length < 2) return;
          var ok = true;
          for (var i = 0; i < sd.length; i++) {
            if (!sd[i] || typeof sd[i] !== "object" || sd[i].amt == null) {
              ok = false;
              break;
            }
          }
          if (!ok) return;
          bookMap[item.mid] = sd.filter(function (x) {
            return x && typeof x === "object" && x.amt != null;
          });
          if (bookMap[item.mid].length < 2) delete bookMap[item.mid];
        });
        gameDispatch({ type: SET_BOOK_DATA, payload: bookMap });
      } catch (e2) {}
    };
    xhr.send(
      buildAuthBody({
        gmid: m[2],
        etid: parseInt(m[1], 10),
      })
    );
  }

  window.__stoneexchRefreshSportsUserbook = refreshSportsUserbook;

  if (!window.__STONEEXCH_USERBOOK_POLL__) {
    window.__STONEEXCH_USERBOOK_POLL__ = setInterval(function () {
      try {
        refreshSportsUserbook();
      } catch (e3) {}
    }, 2000);
  }
})();
