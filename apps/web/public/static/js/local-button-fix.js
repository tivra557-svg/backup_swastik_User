/**
 * Stake chips (game + casino): keep DB values in bet slip after Set Button Values.
 * - Normalizes bval to numbers (JS stake total uses +)
 * - After buttonupdate: refetch both scopes + push into Redux (not only persist:root)
 */
(function () {
  "use strict";
  if (window.__LOCAL_BUTTON_FIX__) return;
  window.__LOCAL_BUTTON_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var ORIGINAL_SPORT_BUTTONS = [
    { btxt: "1k", bval: 1000 },
    { btxt: "2k", bval: 2000 },
    { btxt: "5k", bval: 5000 },
    { btxt: "10k", bval: 10000 },
    { btxt: "20k", bval: 20000 },
    { btxt: "25k", bval: 25000 },
    { btxt: "50k", bval: 50000 },
    { btxt: "75k", bval: 75000 },
    { btxt: "90k", bval: 90000 },
    { btxt: "95k", bval: 95000 },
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
  var ORIGINAL_CASINO_BUTTONS = [
    { btxt: "25", bval: 25 },
    { btxt: "50", bval: 50 },
    { btxt: "100", bval: 100 },
    { btxt: "200", bval: 200 },
    { btxt: "500", bval: 500 },
    { btxt: "1000", bval: 1000 },
  ];
  var SPORT_CHIP_BTXTS = {
    "1k": 1,
    "2k": 1,
    "5k": 1,
    "10k": 1,
    "20k": 1,
    "25k": 1,
    "50k": 1,
    "75k": 1,
    "90k": 1,
    "95k": 1,
  };

  function isCricketBookmakerCasinoPage() {
    var p = String(window.location.pathname || "").toLowerCase();
    return /\/casino\/(superover3|superover2|superover|cricketv3)(\/|$)/.test(p);
  }

  function shouldUseCasinoBrateMinOne() {
    return /\/casino\//i.test(String(window.location.pathname || ""));
  }

  var BUTTON_LIST_ACTIONS = [
    "setButtonList",
    "iM",
    "Ry",
    "jy",
    "Lp",
    "du",
    "np",
    "nN",
    "TN",
    "Iv",
    "kv",
    "YO",
    "_J",
    "tq",
    "Sq",
    "gW",
    "uW",
    "Sj",
    "VW",
    "Mx",
    "Mz",
    "Oz",
    "vx",
    "nj",
  ];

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

  function parseBval(raw) {
    var text = String(raw == null ? "" : raw).trim().toUpperCase();
    if (!text) return 0;
    if (text.endsWith("K")) return Math.round(parseFloat(text.slice(0, -1)) * 1000) || 0;
    var n = parseFloat(text);
    return isFinite(n) ? n : 0;
  }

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

  function originalSportButtonsT1() {
    return ORIGINAL_SPORT_BUTTONS.map(function (b, i) {
      return { bid: i + 1, btxt: b.btxt, bval: b.bval };
    });
  }

  function originalCasinoButtonsT1() {
    return ORIGINAL_CASINO_BUTTONS.map(function (b, i) {
      return { bid: i + 1, btxt: b.btxt, bval: b.bval };
    });
  }

  function isPollutedCasinoButtons(list) {
    if (!list || !list.length) return false;
    for (var i = 0; i < list.length; i++) {
      var txt = String((list[i] && list[i].btxt) || "").trim().toLowerCase();
      if (SPORT_CHIP_BTXTS[txt]) return true;
      if (/k$/i.test(txt) && txt !== "1000") return true;
    }
    return list.length > 8;
  }

  function normalizeCasinoBtxt(row) {
    row = row || {};
    var bval = parseBval(row.bval != null ? row.bval : row.btxt);
    var btxt = String(row.btxt != null ? row.btxt : row.bval || "").trim();
    if (bval === 1000 && btxt.toLowerCase() === "1k") btxt = "1000";
    return { bid: row.bid, btxt: btxt, bval: bval };
  }

  function fixCasinoButtons(t1) {
    if (!t1 || !t1.length) return originalCasinoButtonsT1();
    return normalizeT1(t1.map(normalizeCasinoBtxt)).slice(0, 6);
  }

  function normalizeT1(list) {
    if (!list || !list.length) return list;
    return list.map(function (b, i) {
      var btxt = String(b.btxt != null ? b.btxt : b.bval != null ? b.bval : "");
      var bval = parseBval(b.bval != null ? b.bval : btxt);
      return {
        bid: b.bid != null ? b.bid : i + 1,
        btxt: btxt,
        bval: bval,
      };
    });
  }

  function patchPersistButtonList(t1, scope) {
    try {
      var raw = localStorage.getItem("persist:root");
      if (!raw || !t1 || !t1.length) return;
      var root = JSON.parse(raw);
      var changed = false;
      Object.keys(root).forEach(function (key) {
        try {
          var slice = JSON.parse(root[key]);
          if (slice && Object.prototype.hasOwnProperty.call(slice, "buttonList")) {
            if (!slipContextMatches(slice, scope)) return;
            slice.buttonList = t1;
            root[key] = JSON.stringify(slice);
            changed = true;
          }
        } catch (e2) {}
      });
      if (changed) {
        localStorage.setItem("persist:root", JSON.stringify(root));
      }
      if (scope === "casino") {
        window.__STONEEXCH_BTNS_CASINO__ = t1;
      } else {
        window.__STONEEXCH_BTNS_GAME__ = t1;
      }
    } catch (e) {}
  }

  function findReduxStore() {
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

  function dispatchButtonList(t1) {
    var store = findReduxStore();
    if (!store || !t1 || !t1.length) return;
    var seen = {};
    BUTTON_LIST_ACTIONS.forEach(function (type) {
      if (seen[type]) return;
      seen[type] = true;
      try {
        store.dispatch({ type: type, payload: t1 });
      } catch (e) {}
    });
    try {
      if (window.CO && window.CO.SET_BUTTON_LIST) {
        store.dispatch({ type: window.CO.SET_BUTTON_LIST, payload: t1 });
      }
    } catch (e2) {}
  }

  function slipContextMatches(st, scope) {
    if (!st || typeof st !== "object") return false;
    if (scope === "casino") {
      return (
        Object.prototype.hasOwnProperty.call(st, "oddsData") ||
        (Object.prototype.hasOwnProperty.call(st, "betData") &&
          Object.prototype.hasOwnProperty.call(st, "buttonList"))
      );
    }
    return (
      Object.prototype.hasOwnProperty.call(st, "gameData") ||
      (Object.prototype.hasOwnProperty.call(st, "betData") &&
        !Object.prototype.hasOwnProperty.call(st, "oddsData"))
    );
  }

  function walkPushButtonList(fiber, t1, scope, depth) {
    if (!fiber || depth > 160) return;
    var hook = fiber.memoizedState;
    while (hook) {
      var st = hook.memoizedState;
      if (
        st &&
        typeof st === "object" &&
        Object.prototype.hasOwnProperty.call(st, "buttonList") &&
        slipContextMatches(st, scope)
      ) {
        var dispatch = hook.queue && hook.queue.dispatch;
        if (typeof dispatch === "function") {
          try {
            dispatch({ type: "setButtonList", payload: t1 });
          } catch (e) {}
        }
      }
      hook = hook.next;
    }
    walkPushButtonList(fiber.child, t1, scope, depth + 1);
    walkPushButtonList(fiber.sibling, t1, scope, depth + 1);
  }

  function pushToAllBetSlips(t1, scope) {
    t1 = normalizeT1(t1);
    if (!t1 || !t1.length) return;
    var cached = [window.__GAME_DETAILS_CTX__, window.__CASINO_PAGE_CTX__];
    cached.forEach(function (ctx) {
      if (ctx && typeof ctx.dispatch === "function") {
        try {
          ctx.dispatch({ type: "setButtonList", payload: t1 });
        } catch (e) {}
      }
    });
    if (scope === "game" && typeof window.__STONEEXCH_PUSH_GAME_BUTTONS__ === "function") {
      try {
        window.__STONEEXCH_PUSH_GAME_BUTTONS__(t1);
      } catch (e3) {}
    }
    var root = document.getElementById("root");
    if (!root) return;
    var key = Object.keys(root).find(function (k) {
      return k.indexOf("__reactFiber") === 0 || k.indexOf("__reactContainer") === 0;
    });
    if (key) walkPushButtonList(root[key], t1, scope, 0);
  }

  function extractT1T2(body) {
    var t1 = null;
    var t2 = null;
    if (body && body.data && typeof body.data === "object") {
      if (Array.isArray(body.data.t1)) {
        t1 = body.data.t1;
        t2 = body.data.t2;
      } else if (body.data.data && Array.isArray(body.data.data.t1)) {
        t1 = body.data.data.t1;
        t2 = body.data.data.t2;
      }
    }
    if (!t1 && body && Array.isArray(body.t1)) {
      t1 = body.t1;
      t2 = body.t2;
    }
    return { t1: t1, t2: t2 };
  }

  function requestButtonsFromBody(raw) {
    if (!raw) return null;
    try {
      var outer = typeof raw === "string" ? JSON.parse(raw || "{}") : raw || {};
      var body = decryptPayload(outer);
      var btns =
        (body && body.btns) ||
        (body && body.buttons) ||
        (body && body.data && (body.data.btns || body.data.buttons)) ||
        null;
      if (!btns && outer && (outer.btns || outer.buttons)) {
        btns = outer.btns || outer.buttons;
      }
      return btns && btns.length ? normalizeT1(btns) : null;
    } catch (e) {
      return null;
    }
  }

  function applyBrateSettings(t2, scope) {
    if (!t2 || !t2.length) return;
    var row = t2[0];
    if (scope === "game" || (scope === "casino" && shouldUseCasinoBrateMinOne())) {
      row.bratemin = 1;
    }
    var store = findReduxStore();
    if (!store) return;
    var actions = [
      ["other/setBrate", { value: row.brate != null ? row.brate : 1 }],
      ["other/setBrateMin", { value: row.bratemin != null ? row.bratemin : 1 }],
      ["other/setBrateMax", { value: row.bratemul != null ? row.bratemul : 1 }],
    ];
    actions.forEach(function (pair) {
      try {
        store.dispatch({ type: pair[0], payload: pair[1] });
      } catch (e) {}
    });
  }

  function applyButtonList(t1, scope, t2) {
    if (window.__STONEEXCH_APPLYING_BUTTONS__) return;
    t1 = normalizeT1(t1);
    if (!t1 || !t1.length) return;
    window.__STONEEXCH_APPLYING_BUTTONS__ = true;
    try {
      if (t2 && t2.length) {
        applyBrateSettings(t2, scope);
      }
      patchPersistButtonList(t1, scope);
      dispatchButtonList(t1);
      pushToAllBetSlips(t1, scope);
      try {
        window.dispatchEvent(
          new CustomEvent("stoneexch:stake-buttons", { detail: { scope: scope, t1: t1 } })
        );
      } catch (e) {}
    } finally {
      window.__STONEEXCH_APPLYING_BUTTONS__ = false;
    }
  }

  function activeScope() {
    return /\/casino\//i.test(String(window.location.pathname || "")) ? "casino" : "game";
  }

  function localButtonsKey(scope) {
    return "stoneexch_custom_stake_buttons_" + (scope || "game");
  }

  function loadLocalButtons(scope) {
    try {
      var raw = localStorage.getItem(localButtonsKey(scope));
      if (!raw) return null;
      var list = JSON.parse(raw);
      return list && list.length ? normalizeT1(list) : null;
    } catch (e) {
      return null;
    }
  }

  function saveLocalButtons(scope, t1) {
    try {
      if (!t1 || !t1.length) return;
      localStorage.setItem(localButtonsKey(scope), JSON.stringify(normalizeT1(t1)));
    } catch (e) {}
  }

  function currentButtons(scope) {
    var saved = loadLocalButtons(scope);
    if (saved && saved.length) return saved;
    var list = scope === "casino" ? window.__STONEEXCH_BTNS_CASINO__ : window.__STONEEXCH_BTNS_GAME__;
    if (list && list.length) return normalizeT1(list);
    return [];
  }

  function buttonIndex(btn) {
    var wrap = btn && btn.closest && btn.closest(".place-bet-buttons");
    if (!wrap) return -1;
    var buttons = Array.prototype.slice.call(wrap.querySelectorAll(".btn-place-bet, button"));
    return buttons.indexOf(btn);
  }

  function buttonValueFromClick(btn, scope) {
    var list = currentButtons(scope);
    var idx = buttonIndex(btn);
    if (idx >= 0 && list[idx]) return parseBval(list[idx].bval);
    var label = String((btn && btn.textContent) || "").trim().toLowerCase();
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].btxt || "").trim().toLowerCase() === label) {
        return parseBval(list[i].bval);
      }
    }
    return parseBval(label);
  }

  function visibleStakeInputs() {
    return Array.prototype.slice
      .call(
        document.querySelectorAll(
          ".modal.show .stakeinput, .modal.show input[type='number'], " +
            ".place-bet-container .stakeinput, .place-bet-box .stakeinput, " +
            ".casino-right-sidebar .stakeinput"
        )
      )
      .filter(function (input) {
        var box =
          input.closest(".modal.show, .place-bet-container, .place-bet-box, .casino-right-sidebar") ||
          input.parentElement;
        return box && box.offsetParent !== null;
      });
  }

  function setNativeInputValue(input, value) {
    try {
      var proto = window.HTMLInputElement && window.HTMLInputElement.prototype;
      var desc = proto && Object.getOwnPropertyDescriptor(proto, "value");
      if (desc && desc.set) desc.set.call(input, String(value));
      else input.value = String(value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    } catch (e) {
      try {
        input.value = String(value);
      } catch (e2) {}
    }
  }

  function pushAmountToSlipState(value, scope) {
    var ctx = scope === "casino" ? window.__CASINO_PAGE_CTX__ : window.__GAME_DETAILS_CTX__;
    if (!ctx || typeof ctx.dispatch !== "function" || !ctx.state || !ctx.state.betData) return;
    var amount =
      value === "" || value == null || value === 0
        ? value === 0
          ? 0
          : ""
        : value;
    var betData = Object.assign({}, ctx.state.betData, { amount: amount });
    if (amount === "" || amount === 0) {
      betData.profit = 0;
    }
    try {
      ctx.dispatch({ type: "setBetData", payload: betData });
    } catch (e) {}
    try {
      ctx.dispatch({ type: "setBetAmount", payload: amount });
    } catch (e2) {}
    if (amount === "" || amount === 0) {
      try {
        ctx.dispatch({ type: "setBetProfit", payload: 0 });
      } catch (e3) {}
    }
  }

  function readCurrentStake(scope) {
    var inputs = visibleStakeInputs();
    for (var i = 0; i < inputs.length; i++) {
      var n = parseFloat(inputs[i].value);
      if (isFinite(n) && n > 0) return n;
    }
    try {
      var ctx = scope === "casino" ? window.__CASINO_PAGE_CTX__ : window.__GAME_DETAILS_CTX__;
      var amt = parseFloat(ctx && ctx.state && ctx.state.betData && ctx.state.betData.amount);
      if (isFinite(amt) && amt > 0) return amt;
    } catch (e) {}
    return 0;
  }

  /** Set absolute stake (used after computing base+chip, or Clear → empty). */
  function applyClickedStakeAbsolute(value, scope) {
    var display = value === "" || value == null ? "" : value;
    visibleStakeInputs().forEach(function (input) {
      setNativeInputValue(input, display);
    });
    pushAmountToSlipState(display === "" ? "" : value, scope);
  }

  var pendingStakeTimers = [];

  function clearPendingStakeTimers() {
    for (var i = 0; i < pendingStakeTimers.length; i++) {
      try {
        clearTimeout(pendingStakeTimers[i]);
      } catch (e) {}
    }
    pendingStakeTimers = [];
  }

  function isClearStakeControl(el) {
    if (!el) return false;
    var t = String(el.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    if (t === "clear") return true;
    if (
      el.classList &&
      el.classList.contains("btn-link") &&
      t.indexOf("clear") !== -1
    ) {
      return true;
    }
    return false;
  }

  function scheduleStakeEnsure(next, scope) {
    clearPendingStakeTimers();
    function ensure() {
      applyClickedStakeAbsolute(next, scope);
    }
    // Re-apply after SPA so string-concat / stale state cannot wipe the sum.
    pendingStakeTimers.push(setTimeout(ensure, 0));
    pendingStakeTimers.push(setTimeout(ensure, 80));
    pendingStakeTimers.push(setTimeout(ensure, 250));
  }

  function handleStakeButtonClick(ev) {
    var t = ev.target;
    if (!t || !t.closest) return;

    var clearEl = t.closest(
      ".place-bet-buttons .btn-link, .place-bet-modal .btn-link, .place-bet-container .btn-link, a, button, span"
    );
    if (
      isClearStakeControl(clearEl) &&
      clearEl.closest(
        ".place-bet-buttons, .place-bet-modal, .place-bet-container, .place-bet-box, .casino-right-sidebar"
      )
    ) {
      clearPendingStakeTimers();
      scheduleStakeEnsure("", activeScope());
      return;
    }

    var btn = t.closest(".place-bet-buttons .btn-place-bet");
    if (!btn) return;
    var scope = activeScope();
    var addVal = buttonValueFromClick(btn, scope);
    if (!addVal || addVal <= 0) return;
    // Capture base before SPA mutates; chips must ADD, not replace.
    var base = readCurrentStake(scope);
    var next = base + addVal;
    scheduleStakeEnsure(next, scope);
  }

  function refetchButtonList(scope, done) {
    var path =
      scope === "casino" ? "/api/front/buttonlistcs" : "/api/front/buttonlist";
    var xhr = new XMLHttpRequest();
    xhr.open("POST", path, true);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.withCredentials = true;
    xhr.onload = function () {
      if (xhr.status !== 200) {
        if (done) done();
        return;
      }
      try {
        var body = decryptPayload(JSON.parse(xhr.responseText || "{}"));
        var parsed = extractT1T2(body);
        var t1 = parsed.t1;
        var t2 = parsed.t2;
        var saved = loadLocalButtons(scope);
        if (saved && saved.length) {
          t1 = saved;
        }
        if (
          t2 &&
          t2.length &&
          (scope === "game" || (scope === "casino" && shouldUseCasinoBrateMinOne()))
        ) {
          t2[0].bratemin = 1;
        }
        if (t1 && t1.length) {
          applyButtonList(t1, scope, t2);
        }
      } catch (e) {}
      if (done) done();
    };
    xhr.onerror = function () {
      if (done) done();
    };
    xhr.send(JSON.stringify({ data: "" }));
  }

  function refreshAllStakeButtons() {
    if (activeScope() === "casino") {
      refetchButtonList("casino");
      return;
    }
    refetchButtonList("game");
  }

  function onButtonUpdateSuccess(url) {
    var scope = String(url || "").indexOf("buttonupdatecs") !== -1 ? "casino" : "game";
    refetchButtonList(scope);
  }

  function handleButtonUpdateResponse(url, raw, requestBody) {
    var path = String(url || "");
    if (
      path.indexOf("/api/front/buttonupdate") === -1 &&
      path.indexOf("/api/front/buttonupdatecs") === -1
    ) {
      return;
    }
    var scope = path.indexOf("buttonupdatecs") !== -1 ? "casino" : "game";
    try {
      var outer = typeof raw === "string" ? JSON.parse(raw || "{}") : raw || {};
      var body = decryptPayload(outer);
      if (!body || body.status !== 200) {
        onButtonUpdateSuccess(path);
        return;
      }
      var requestT1 = requestButtonsFromBody(requestBody);
      if (requestT1 && requestT1.length) {
        saveLocalButtons(scope, requestT1);
        applyButtonList(normalizeT1(requestT1), scope);
        setTimeout(function () {
          pushToAllBetSlips(normalizeT1(requestT1), scope);
        }, 50);
        return;
      }
      var parsed = extractT1T2(body);
      if (parsed.t1 && parsed.t1.length) {
        if (scope === "game" && isLegacySportButtons(parsed.t1)) {
          parsed.t1 = originalSportButtonsT1();
        }
        applyButtonList(normalizeT1(parsed.t1), scope, parsed.t2);
        setTimeout(function () {
          pushToAllBetSlips(normalizeT1(parsed.t1), scope);
        }, 50);
        setTimeout(function () {
          pushToAllBetSlips(normalizeT1(parsed.t1), scope);
        }, 300);
        return;
      }
    } catch (e) {}
    onButtonUpdateSuccess(path);
  }

  function watchButtonSave(url, status, xhr) {
    if (status < 200 || status >= 300) return;
    handleButtonUpdateResponse(url, (xhr && xhr.responseText) || "{}", xhr && xhr.__btnFixBody);
  }

  function patchButtonlistResponse(url, xhr) {
    if (
      url.indexOf("/api/front/buttonlist") === -1 &&
      url.indexOf("/api/front/buttonlistcs") === -1
    ) {
      return;
    }
    var scope = url.indexOf("buttonlistcs") !== -1 ? "casino" : "game";
    try {
      var outer = JSON.parse(xhr.responseText || "{}");
      var body = decryptPayload(outer);
      if (!body || typeof body !== "object") return;
      var parsed = extractT1T2(body);
      var t1 = parsed.t1;
      var t2 = parsed.t2;
      var saved = loadLocalButtons(scope);
      if (saved && saved.length) {
        t1 = saved;
      }
      var changed = false;
      if (
        body.status === 401 ||
        !t1 ||
        !t1.length
      ) {
        t1 = scope === "casino" ? originalCasinoButtonsT1() : originalSportButtonsT1();
        t2 = [{ brate: 1, bratemin: 1, bratemul: 1 }];
        body.status = 200;
        body.success = true;
        body.msg = "Success";
        body.data = { t1: t1, autocon: false, t2: t2 };
        changed = true;
      }
      if (scope === "game" && isLegacySportButtons(t1)) {
        t1 = originalSportButtonsT1();
        changed = true;
      }
      var fixed = normalizeT1(t1);
      for (var i = 0; i < t1.length; i++) {
        if (t1[i].bval !== fixed[i].bval || t1[i].btxt !== fixed[i].btxt) {
          changed = true;
          break;
        }
      }
      if (
        t2 &&
        t2.length &&
        t2[0].bratemin !== 1 &&
        (scope === "game" || (scope === "casino" && shouldUseCasinoBrateMinOne()))
      ) {
        t2[0].bratemin = 1;
        changed = true;
      }
      if (changed) {
        if (!body.data) body.data = {};
        body.data.t1 = fixed;
        if (t2) body.data.t2 = t2;
        if (typeof outer.data === "string" && window.CryptoJS) {
          outer.data = CryptoJS.AES.encrypt(
            JSON.stringify(body),
            API_KEY
          ).toString();
        } else {
          outer.data = body;
        }
        Object.defineProperty(xhr, "responseText", {
          configurable: true,
          get: function () {
            return JSON.stringify(outer);
          },
        });
        t1 = fixed;
      }
      setTimeout(function () {
        applyButtonList(t1, scope, t2);
      }, 0);
    } catch (e) {}
  }

  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__btnFixUrl = String(url || "");
    return origOpen.apply(this, arguments);
  };
  function onXhrDone(xhr, url) {
    if (!xhr || xhr.readyState !== 4) return;
    if (xhr.__btnFixDone) return;
    xhr.__btnFixDone = true;
    watchButtonSave(url, xhr.status, xhr);
    if (xhr.status === 200) {
      patchButtonlistResponse(url, xhr);
    }
  }

  XMLHttpRequest.prototype.send = function (body) {
    var xhr = this;
    var url = xhr.__btnFixUrl || "";
    xhr.__btnFixBody = body;
    function done() {
      onXhrDone(xhr, url);
    }
    xhr.addEventListener("readystatechange", done, false);
    xhr.addEventListener("load", done, false);
    return origSend.apply(this, arguments);
  };

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      return origFetch.apply(this, arguments).then(function (res) {
        var clone = res.clone();
        if (url.indexOf("/api/front/buttonupdate") !== -1) {
          clone
            .json()
            .then(function (j) {
              handleButtonUpdateResponse(url, j, init && init.body);
            })
            .catch(function () {
              onButtonUpdateSuccess(url);
            });
        }
        if (res.ok && url.indexOf("/api/front/buttonlist") !== -1) {
          clone
            .json()
            .then(function (j) {
              var body = decryptPayload(j);
              var parsed = extractT1T2(body);
              var t1 = parsed.t1;
              var t2 = parsed.t2;
              if (t1 && t1.length) {
                var scope = url.indexOf("buttonlistcs") !== -1 ? "casino" : "game";
                var saved = loadLocalButtons(scope);
                if (saved && saved.length) {
                  t1 = saved;
                }
                if (scope === "game" && isLegacySportButtons(t1)) {
                  t1 = originalSportButtonsT1();
                }
                if (
                  t2 &&
                  t2.length &&
                  (scope === "game" ||
                    (scope === "casino" && shouldUseCasinoBrateMinOne()))
                ) {
                  t2[0].bratemin = 1;
                }
                applyButtonList(normalizeT1(t1), scope, t2);
              }
            })
            .catch(function () {});
        }
        return res;
      });
    };
  }

  function hookAxios() {
    var ax = window.axios;
    if (!ax || ax.__stoneexchBtnFix) return;
    ax.__stoneexchBtnFix = true;
    ax.interceptors.response.use(
      function (res) {
        try {
          var url = String((res.config && res.config.url) || "");
          if (url.indexOf("/api/front/buttonupdate") !== -1) {
            handleButtonUpdateResponse(url, res.data, res.config && res.config.data);
          } else if (url.indexOf("/api/front/buttonlist") !== -1) {
            var body = decryptPayload(res.data || {});
            var parsed = extractT1T2(body);
            if (parsed.t1 && parsed.t1.length) {
              var scope = url.indexOf("buttonlistcs") !== -1 ? "casino" : "game";
              var saved = loadLocalButtons(scope);
              applyButtonList(normalizeT1((saved && saved.length) ? saved : parsed.t1), scope, parsed.t2);
            }
          }
        } catch (e) {}
        return res;
      },
      function (err) {
        return Promise.reject(err);
      }
    );
  }

  window.__STONEEXCH_REFRESH_STAKE_BUTTONS__ = refreshAllStakeButtons;
  window.__STONEEXCH_PUSH_GAME_BUTTONS__ = function (t1) {
    pushToAllBetSlips(normalizeT1(t1 || []), "game");
  };
  window.__STONEEXCH_APPLY_CASINO_BUTTONS__ = function (t1) {
    applyButtonList(normalizeT1(t1 || []), "casino");
  };

  hookAxios();
  var axiosHookTries = 0;
  var axiosHookTimer = setInterval(function () {
    hookAxios();
    axiosHookTries += 1;
    if (axiosHookTries > 40) clearInterval(axiosHookTimer);
  }, 500);

  function bootButtonFix() {
    setTimeout(function () {
      refreshAllStakeButtons();
    }, 800);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootButtonFix);
  } else {
    bootButtonFix();
  }
  document.addEventListener("click", handleStakeButtonClick, true);
})();
