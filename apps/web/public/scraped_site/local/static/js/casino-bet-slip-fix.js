/**
 * Casino Place Bet slip — stake chips (+25/+50/…) + stoneexch99 layout parity.
 * Keeps buttonList in React state AND injects .place-bet-buttons mt-1 when empty.
 */
(function () {
  "use strict";
  if (window.__CASINO_BET_SLIP_FIX__) return;
  window.__CASINO_BET_SLIP_FIX__ = true;

  var STYLE_ID = "stoneexch-casino-slip-style";
  var MARK = "data-stoneexch-stake-btn";
  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var SET_BET = "setBetData";
  var TOGGLE_MODAL = "toggleBetModal";
  var SET_BUTTONS = "setButtonList";
  var ORIGINAL_CASINO_BUTTONS = [
    { bid: 1, btxt: "25", bval: 25 },
    { bid: 2, btxt: "50", bval: 50 },
    { bid: 3, btxt: "100", bval: 100 },
    { bid: 4, btxt: "200", bval: 200 },
    { bid: 5, btxt: "500", bval: 500 },
    { bid: 6, btxt: "1000", bval: 1000 },
  ];

  function isCasinoPage() {
    return /\/casino\//i.test(String(window.location.pathname || ""));
  }

  function parseBval(raw) {
    var text = String(raw == null ? "" : raw).trim().toUpperCase();
    if (!text) return 0;
    if (text.endsWith("K")) return Math.round(parseFloat(text.slice(0, -1)) * 1000) || 0;
    var n = parseFloat(text);
    return isFinite(n) ? n : 0;
  }

  function normalizeCasinoRow(row, idx) {
    row = row || {};
    var bval = parseBval(row.bval != null ? row.bval : row.btxt);
    var btxt = String(row.btxt != null ? row.btxt : row.bval || "").trim();
    if (bval === 1000 && btxt.toLowerCase() === "1k") btxt = "1000";
    return {
      bid: row.bid != null ? row.bid : idx + 1,
      btxt: btxt,
      bval: bval,
    };
  }

  function normalizeCasinoButtons(list) {
    if (!list || !list.length) return originalCasinoButtonsT1();
    return list.map(normalizeCasinoRow).slice(0, 6);
  }

  function originalCasinoButtonsT1() {
    return ORIGINAL_CASINO_BUTTONS.map(function (b, i) {
      return { bid: i + 1, btxt: b.btxt, bval: b.bval };
    });
  }

  function buttonsEqual(a, b) {
    a = normalizeCasinoButtons(a);
    b = normalizeCasinoButtons(b);
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (parseBval(a[i].bval) !== parseBval(b[i].bval)) return false;
      if (
        String(a[i].btxt || "")
          .trim()
          .toLowerCase() !==
        String(b[i].btxt || "")
          .trim()
          .toLowerCase()
      ) {
        return false;
      }
    }
    return true;
  }

  function isSlipReducerState(st) {
    return (
      st &&
      typeof st === "object" &&
      Object.prototype.hasOwnProperty.call(st, "buttonList") &&
      (Object.prototype.hasOwnProperty.call(st, "betData") ||
        Object.prototype.hasOwnProperty.call(st, "showBetModal") ||
        Object.prototype.hasOwnProperty.call(st, "oddsData"))
    );
  }

  function walkAllSlipContexts(fiber, depth, out, seen) {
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
    walkAllSlipContexts(fiber.child, depth + 1, out, seen);
    walkAllSlipContexts(fiber.sibling, depth + 1, out, seen);
  }

  function findAllSlipContexts() {
    if (!isCasinoPage()) return [];
    var root = document.getElementById("root");
    if (!root) return [];
    var key = Object.keys(root).find(function (k) {
      return k.indexOf("__reactContainer") === 0 || k.indexOf("__reactFiber") === 0;
    });
    if (!key) return [];
    var out = [];
    var seen = typeof WeakSet !== "undefined" ? new WeakSet() : null;
    walkAllSlipContexts(root[key], 0, out, seen);
    return out;
  }

  function cachedContext() {
    var ctxs = findAllSlipContexts();
    if (!ctxs.length) return window.__CASINO_PAGE_CTX__ || null;
    var active =
      ctxs.find(function (c) {
        return c.state && c.state.betData;
      }) || ctxs[0];
    window.__CASINO_PAGE_CTX__ = active;
    return active;
  }

  function casinoDispatch(action) {
    var pushed = false;
    findAllSlipContexts().forEach(function (ctx) {
      try {
        ctx.dispatch(action);
        pushed = true;
      } catch (e) {}
    });
    return pushed;
  }

  function injectStyles() {
    var style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent =
      "html.stoneexch-casino-slip .place-bet-buttons.mt-1," +
      "html.stoneexch-casino-slip .place-bet-buttons{" +
      "display:flex!important;flex-wrap:wrap!important;gap:2px!important;" +
      "margin-top:.25rem!important;padding:4px!important;visibility:visible!important;" +
      "max-height:none!important;overflow:visible!important;min-height:28px!important}" +
      "html.stoneexch-casino-slip .place-bet-buttons .btn-place-bet{" +
      "width:calc(33.33% - 2px)!important;flex:0 0 calc(33.33% - 2px)!important;" +
      "max-width:calc(33.33% - 2px)!important;min-width:calc(33.33% - 2px)!important;" +
      "background-color:var(--bg-secondary85,var(--bg-sidebar,#2e7d32))!important;" +
      "color:var(--text-secondary,#fff)!important;border:0!important;border-radius:0!important;" +
      "font-weight:bold!important;padding:5px!important;display:inline-block!important}" +
      "html.stoneexch-casino-slip .place-bet-action-buttons," +
      "html.stoneexch-casino-slip .place-bet-btn-box{" +
      "display:flex!important;visibility:visible!important;width:100%!important;" +
      "margin-top:.25rem!important;overflow:visible!important;max-height:none!important}" +
      "html.stoneexch-casino-slip .casino-right-sidebar," +
      "html.stoneexch-casino-slip .place-bet-box," +
      "html.stoneexch-casino-slip .place-bet-container," +
      "html.stoneexch-casino-slip .modal.show .casino-bet-modal{" +
      "overflow:visible!important;max-height:none!important}" +
      "html.stoneexch-casino-slip .modal.show .casino-bet-modal.place-bet-modal{padding:10px!important}" +
      "html.stoneexch-casino-slip .modal.show .casino-bet-modal.back{background-color:#72bbef!important}" +
      "html.stoneexch-casino-slip .modal.show .casino-bet-modal.lay{background-color:#faa9ba!important}" +
      "html.stoneexch-casino-slip .modal.show .casino-bet-modal .odd-stake-box," +
      "html.stoneexch-casino-slip .modal.show .casino-bet-modal .odds-count{background:#ffffff45;padding:4px}" +
      "html.stoneexch-casino-slip .modal.show .casino-bet-modal .stakeinput," +
      "html.stoneexch-casino-slip .place-bet-box .stakeinput{" +
      "height:28px;background:#fff;border:1px solid #666;color:#000}" +
      "html.stoneexch-casino-slip .modal.show .casino-bet-modal .place-bet-btn-box .btn-success{" +
      "background-color:var(--bg-info,#17a2b8)!important;border-color:var(--bg-info,#17a2b8)!important;color:#fff!important}";
  }

  function markCasinoPage() {
    if (!isCasinoPage()) {
      document.documentElement.classList.remove("stoneexch-casino-slip");
      return;
    }
    document.documentElement.classList.add("stoneexch-casino-slip");
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findStakeInputs() {
    var out = [];
    var seen = {};
    document.querySelectorAll("#root input.stakeinput, #root .stakeinput").forEach(function (el) {
      if (el.disabled || !isVisible(el)) return;
      if (seen[el]) return;
      seen[el] = true;
      out.push(el);
    });
    return out;
  }

  function slipIsOpen() {
    if (
      document.querySelector(
        ".place-bet-box-body, .casino-bet-modal, .place-bet-box, .place-bet-container .stakeinput"
      )
    ) {
      return findStakeInputs().length > 0;
    }
    return findStakeInputs().length > 0;
  }

  function slipScopeForInput(stakeInput) {
    return (
      stakeInput.closest(
        ".casino-bet-modal, .place-bet-box, .place-bet-container, .place-bet-modal, .casino-right-sidebar, .right-sidebar"
      ) ||
      stakeInput.closest(".modal.show") ||
      stakeInput.closest(".place-bet-box-body, .odd-stake-box") ||
      stakeInput.parentElement
    );
  }

  function ensureButtonWrap(scope, stakeInput) {
    if (!scope) return null;
    var wrap = scope.querySelector(".place-bet-buttons");
    if (wrap) {
      if (!/\bmt-1\b/.test(wrap.className || "")) wrap.classList.add("mt-1");
      return wrap;
    }
    wrap = document.createElement("div");
    wrap.className = "place-bet-buttons mt-1";
    var anchor =
      scope.querySelector(".odd-stake-box") ||
      scope.querySelector(".place-bet-stake") ||
      scope.querySelector(".place-bet-box-body") ||
      (stakeInput && stakeInput.closest(".odd-stake-box, .place-bet-stake, .place-bet-box-body")) ||
      (stakeInput && stakeInput.parentElement);
    if (anchor && anchor.parentNode) {
      if (anchor.nextSibling) {
        anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
      } else {
        anchor.parentNode.appendChild(wrap);
      }
    } else if (stakeInput && stakeInput.parentNode) {
      if (stakeInput.nextSibling) {
        stakeInput.parentNode.insertBefore(wrap, stakeInput.nextSibling);
      } else {
        stakeInput.parentNode.appendChild(wrap);
      }
    } else {
      scope.appendChild(wrap);
    }
    return wrap;
  }

  function applyStakeIncrement(input, delta) {
    if (!input) return;
    var cur = parseFloat(input.value) || 0;
    var next = cur + delta;
    input.value = String(next);
    try {
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (e) {}
    casinoDispatch({ type: "setBetAmount", payload: String(next) });
  }

  function injectButtonsIntoWrap(wrap, scope, stakeInput, buttons) {
    if (!wrap) return;
    var nativeCount = wrap.querySelectorAll(".btn-place-bet:not([" + MARK + "])").length;
    if (nativeCount >= 6) {
      wrap.querySelectorAll(".btn-place-bet[" + MARK + "]").forEach(function (n) {
        n.remove();
      });
      return;
    }

    var existingInjected = wrap.querySelectorAll(".btn-place-bet[" + MARK + "]").length;
    if (existingInjected >= 6) return;

    wrap.querySelectorAll(".btn-place-bet[" + MARK + "]").forEach(function (n) {
      n.remove();
    });

    if (wrap.querySelectorAll(".btn-place-bet").length >= 6) return;

    var clearBtn = wrap.querySelector("button.btn-link, button:not(.btn-place-bet)");
    buttons.forEach(function (b) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-place-bet";
      btn.setAttribute(MARK, "1");
      btn.textContent = "+" + b.btxt;
      btn.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var input = findStakeInputs()[0] || stakeInput;
        if (scope) {
          var local = scope.querySelector("input.stakeinput:not([disabled])");
          if (local) input = local;
        }
        applyStakeIncrement(input, parseBval(b.bval));
      });
      if (clearBtn && clearBtn.parentNode === wrap) {
        wrap.insertBefore(btn, clearBtn);
      } else {
        wrap.appendChild(btn);
      }
    });
  }

  function fillStakeButtonsDom(buttons) {
    if (!isCasinoPage()) return;
    buttons = normalizeCasinoButtons(buttons || window.__STONEEXCH_BTNS_CASINO__ || originalCasinoButtonsT1());

    var handledWraps = {};
    var stakeInputs = findStakeInputs();

    stakeInputs.forEach(function (stakeInput) {
      var scope = slipScopeForInput(stakeInput);
      var wrap = ensureButtonWrap(scope, stakeInput);
      if (!wrap || handledWraps[wrap]) return;
      handledWraps[wrap] = true;
      injectButtonsIntoWrap(wrap, scope, stakeInput, buttons);
    });

    if (stakeInputs.length) return;

    var scopes = document.querySelectorAll(
      ".casino-bet-modal, .place-bet-box, .place-bet-container, .modal.show .place-bet-modal"
    );
    scopes.forEach(function (scope) {
      var wrap = ensureButtonWrap(scope, findStakeInputIn(scope));
      if (!wrap || handledWraps[wrap]) return;
      handledWraps[wrap] = true;
      injectButtonsIntoWrap(wrap, scope, null, buttons);
    });
  }

  function findStakeInputIn(scope) {
    if (!scope) return null;
    var nodes = scope.querySelectorAll("input.stakeinput:not([disabled])");
    for (var i = 0; i < nodes.length; i++) {
      if (isVisible(nodes[i])) return nodes[i];
    }
    return null;
  }

  function syncButtonListToContexts(buttons) {
    buttons = normalizeCasinoButtons(buttons);
    findAllSlipContexts().forEach(function (ctx) {
      if (!ctx.state) return;
      try {
        ctx.state.buttonList = buttons.slice();
      } catch (e) {}
      try {
        ctx.dispatch({ type: SET_BUTTONS, payload: buttons });
      } catch (e2) {}
    });
  }

  function pushButtonList(buttons) {
    if (!buttons || !buttons.length || window.__CASINO_PUSHING_BUTTONS__) return;
    window.__CASINO_PUSHING_BUTTONS__ = true;
    try {
      buttons = normalizeCasinoButtons(buttons);
      window.__STONEEXCH_BTNS_CASINO__ = buttons;
      syncButtonListToContexts(buttons);
      fillStakeButtonsDom(buttons);
    } finally {
      window.__CASINO_PUSHING_BUTTONS__ = false;
    }
  }

  function forceButtonListState(buttons) {
    syncButtonListToContexts(normalizeCasinoButtons(buttons));
  }

  function decryptPayload(outer) {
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

  function fetchCasinoButtons(done) {
    var xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/front/buttonlistcs", true);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.withCredentials = true;
    xhr.onload = function () {
      var t1 = originalCasinoButtonsT1();
      if (xhr.status === 200) {
        try {
          var body = decryptPayload(JSON.parse(xhr.responseText || "{}"));
          var raw = (body && body.data && body.data.t1) || (body && body.t1);
          if (raw && raw.length) t1 = normalizeCasinoButtons(raw);
        } catch (e) {}
      }
      pushButtonList(t1);
      if (done) done(t1);
    };
    xhr.onerror = function () {
      pushButtonList(originalCasinoButtonsT1());
      if (done) done(originalCasinoButtonsT1());
    };
    xhr.send(JSON.stringify({ data: "" }));
  }

  function syncCasinoSlip() {
    if (!isCasinoPage()) {
      document.documentElement.classList.remove("stoneexch-casino-slip");
      return;
    }
    markCasinoPage();

    var buttons = normalizeCasinoButtons(
      window.__STONEEXCH_BTNS_CASINO__ || originalCasinoButtonsT1()
    );

    findAllSlipContexts().forEach(function (ctx) {
      var st = ctx.state;
      if (!st) return;

      if (st.betData && st.showBetModal && window.innerWidth >= 1280) {
        try {
          ctx.dispatch({ type: TOGGLE_MODAL, payload: false });
        } catch (e) {}
      }
      if (st.betData && !st.showBetModal && window.innerWidth < 1280) {
        try {
          ctx.dispatch({ type: TOGGLE_MODAL, payload: true });
        } catch (e1) {}
      }

      if (
        !st.buttonList ||
        !st.buttonList.length ||
        !buttonsEqual(st.buttonList, buttons)
      ) {
        forceButtonListState(buttons);
      }
    });

    fillStakeButtonsDom(buttons);
  }

  function hookAllDispatches() {
    findAllSlipContexts().forEach(function (ctx) {
      if (!ctx.queue || ctx.queue.dispatch.__casinoSlipHooked) return;
      var orig = ctx.queue.dispatch;
      ctx.queue.dispatch = function (action) {
        var ret = orig(action);
        try {
          if (action && action.type === SET_BET) {
            var buttons = normalizeCasinoButtons(
              window.__STONEEXCH_BTNS_CASINO__ || originalCasinoButtonsT1()
            );
            forceButtonListState(buttons);
            fillStakeButtonsDom(buttons);
          }
          if (
            action &&
            (action.type === SET_BET ||
              action.type === TOGGLE_MODAL ||
              action.type === SET_BUTTONS ||
              action.type === "setBetAmount")
          ) {
            setTimeout(syncCasinoSlip, 0);
            setTimeout(function () {
              fillStakeButtonsDom(window.__STONEEXCH_BTNS_CASINO__);
            }, 30);
            setTimeout(function () {
              fillStakeButtonsDom(window.__STONEEXCH_BTNS_CASINO__);
            }, 120);
          }
        } catch (e) {}
        return ret;
      };
      ctx.queue.dispatch.__casinoSlipHooked = true;
      ctx.dispatch = ctx.queue.dispatch;
    });
  }

  window.__STONEEXCH_APPLY_CASINO_BUTTONS__ = function (t1) {
    pushButtonList(normalizeCasinoButtons(t1 || []));
  };

  function boot() {
    markCasinoPage();
    if (!isCasinoPage()) return;
    injectStyles();
    window.__STONEEXCH_BTNS_CASINO__ = originalCasinoButtonsT1();
    fetchCasinoButtons(function () {
      syncCasinoSlip();
    });
    hookAllDispatches();

    var tries = 0;
    var bootTimer = setInterval(function () {
      tries += 1;
      hookAllDispatches();
      syncCasinoSlip();
      if (tries > 80) clearInterval(bootTimer);
    }, 400);

    setInterval(function () {
      if (!isCasinoPage()) return;
      hookAllDispatches();
      if (!slipIsOpen()) return;
      var buttons = normalizeCasinoButtons(
        window.__STONEEXCH_BTNS_CASINO__ || originalCasinoButtonsT1()
      );
      findAllSlipContexts().forEach(function (ctx) {
        if (!ctx.state || !ctx.state.betData) return;
        if (
          !ctx.state.buttonList ||
          !ctx.state.buttonList.length ||
          !buttonsEqual(ctx.state.buttonList, buttons)
        ) {
          try {
            ctx.dispatch({ type: SET_BUTTONS, payload: buttons });
          } catch (e) {}
        }
      });
      syncCasinoSlip();
      fillStakeButtonsDom(buttons);
    }, 200);

    try {
      new MutationObserver(function () {
        if (!isCasinoPage() || !slipIsOpen()) return;
        fillStakeButtonsDom(window.__STONEEXCH_BTNS_CASINO__);
      }).observe(document.documentElement, { childList: true, subtree: true });
    } catch (eObs) {}

    document.addEventListener(
      "click",
      function () {
        if (!isCasinoPage()) return;
        setTimeout(function () {
          syncCasinoSlip();
          fillStakeButtonsDom(window.__STONEEXCH_BTNS_CASINO__);
        }, 50);
        setTimeout(function () {
          fillStakeButtonsDom(window.__STONEEXCH_BTNS_CASINO__);
        }, 250);
      },
      true
    );
  }

  window.addEventListener("stoneexch:stake-buttons", function (ev) {
    if (!isCasinoPage() || window.__CASINO_PUSHING_BUTTONS__) return;
    var detail = (ev && ev.detail) || {};
    if (detail.scope === "game" || !detail.t1 || !detail.t1.length) return;
    var buttons = normalizeCasinoButtons(detail.t1);
    window.__STONEEXCH_BTNS_CASINO__ = buttons;
    fillStakeButtonsDom(buttons);
  });

  window.addEventListener("popstate", function () {
    window.__CASINO_PAGE_CTX__ = null;
    setTimeout(boot, 200);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
