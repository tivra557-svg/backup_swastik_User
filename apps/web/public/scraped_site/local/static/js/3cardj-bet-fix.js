/**
 * 3cardj only: Submit stays disabled until betStatus (3 cards) + amount.
 * SPA setBetData always resets amount to "" on every card click, so typed/chip
 * stake is wiped before Submit can enable. Preserve amount + sync stake inputs.
 */
(function () {
  "use strict";
  if (window.__THREECARDJ_BET_FIX__) return;
  window.__THREECARDJ_BET_FIX__ = true;

  var SET_BET = "setBetData";
  var SET_AMOUNT = "setBetAmount";

  function isThreeCardJ() {
    return /\/casino\/3cardj(\/|$)/i.test(String(window.location.pathname || ""));
  }

  function isSlipReducerState(st) {
    return (
      st &&
      typeof st === "object" &&
      Object.prototype.hasOwnProperty.call(st, "buttonList") &&
      (Object.prototype.hasOwnProperty.call(st, "betData") ||
        Object.prototype.hasOwnProperty.call(st, "oddsData") ||
        Object.prototype.hasOwnProperty.call(st, "showBetModal"))
    );
  }

  function walkContexts(fiber, depth, out, seen) {
    if (!fiber || depth > 120) return;
    if (seen && seen.has(fiber)) return;
    if (seen) seen.add(fiber);
    var hook = fiber.memoizedState;
    while (hook) {
      var st = hook.memoizedState;
      if (isSlipReducerState(st)) {
        var dispatch = hook.queue && hook.queue.dispatch;
        if (typeof dispatch === "function") {
          out.push({ state: st, dispatch: dispatch, queue: hook.queue });
        }
      }
      hook = hook.next;
    }
    walkContexts(fiber.child, depth + 1, out, seen);
    walkContexts(fiber.sibling, depth + 1, out, seen);
  }

  function findContexts() {
    if (!isThreeCardJ()) return [];
    var root = document.getElementById("root");
    if (!root) return [];
    var key = Object.keys(root).find(function (k) {
      return k.indexOf("__reactContainer") === 0 || k.indexOf("__reactFiber") === 0;
    });
    if (!key) return [];
    var out = [];
    var seen = typeof WeakSet !== "undefined" ? new WeakSet() : null;
    walkContexts(root[key], 0, out, seen);
    return out;
  }

  function activeContext() {
    var ctxs = findContexts();
    if (!ctxs.length) return window.__CASINO_PAGE_CTX__ || null;
    var active =
      ctxs.find(function (c) {
        return c.state && c.state.betData;
      }) || ctxs[0];
    window.__CASINO_PAGE_CTX__ = active;
    return active;
  }

  function parseAmount(raw) {
    var n = parseFloat(raw);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function patchBetPayload(prevBet, payload) {
    if (!payload || typeof payload !== "object") return payload;
    var next = payload;
    var selected = next.selected;
    if (Array.isArray(selected) && selected.length >= 3 && !next.betStatus) {
      next = Object.assign({}, next, { betStatus: true });
    }
    var prevAmt = prevBet ? parseAmount(prevBet.amount) : 0;
    var nextAmt = parseAmount(next.amount);
    if (prevAmt > 0 && nextAmt <= 0) {
      next = Object.assign({}, next, { amount: prevBet.amount });
    }
    return next;
  }

  function hookDispatch(ctx) {
    if (!ctx || !ctx.queue || ctx.queue.dispatch.__threeCardJHooked) return;
    var orig = ctx.queue.dispatch;
    ctx.queue.dispatch = function (action) {
      try {
        if (action && action.type === SET_BET && action.payload) {
          var prev = ctx.state && ctx.state.betData;
          var patched = patchBetPayload(prev, action.payload);
          if (patched !== action.payload) {
            action = Object.assign({}, action, { payload: patched });
          }
        }
      } catch (e) {}
      return orig(action);
    };
    ctx.queue.dispatch.__threeCardJHooked = true;
    ctx.dispatch = ctx.queue.dispatch;
  }

  function hookAll() {
    if (!isThreeCardJ()) return;
    findContexts().forEach(hookDispatch);
    activeContext();
  }

  function stakeInputs() {
    return document.querySelectorAll(
      ".place-bet-box input[type='number']," +
        ".place-bet-container input[type='number']," +
        ".place-bet-modal input[type='number']," +
        ".casino-bet-modal input[type='number']," +
        "input.input-stake," +
        "input.stakeinput"
    );
  }

  function syncAmountFromInput(input) {
    if (!isThreeCardJ() || !input) return;
    var val = String(input.value || "").trim();
    if (!val) return;
    var ctxs = findContexts();
    ctxs.forEach(function (ctx) {
      if (!ctx.state || !ctx.state.betData) return;
      try {
        ctx.dispatch({ type: SET_AMOUNT, payload: val });
      } catch (e) {}
    });
  }

  function onStakeEvent(ev) {
    if (!isThreeCardJ()) return;
    var t = ev.target;
    if (!t || !t.matches) return;
    if (
      !t.matches(
        "input[type='number'], input.input-stake, input.stakeinput, .place-bet-stake input"
      )
    ) {
      return;
    }
    if (!t.closest(".place-bet-box, .place-bet-container, .place-bet-modal, .casino-bet-modal, .modal")) {
      return;
    }
    syncAmountFromInput(t);
  }

  function boot() {
    if (!isThreeCardJ()) return;
    hookAll();
    document.addEventListener("input", onStakeEvent, true);
    document.addEventListener("change", onStakeEvent, true);
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      hookAll();
      if (tries > 60) clearInterval(timer);
    }, 400);
  }

  window.addEventListener("popstate", function () {
    setTimeout(boot, 200);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
