/**
 * Profile dropdown — full logged-in nav (mobile + desktop).
 */
(function () {
  "use strict";
  if (window.__PROFILE_DROPDOWN_FIX__) return;
  window.__PROFILE_DROPDOWN_FIX__ = true;

  var ALLOWED = {
    "account statement": true,
    "current bet": true,
    "activity logs": true,
    "casino results": true,
    "live casino bets": true,
    "set button values": true,
    "security auth verification": true,
    "change password": true,
    rules: true,
    balance: true,
    exposure: true,
    signout: true,
  };

  var STYLE_ID = "stoneexch-profile-dropdown-css";

  function norm(text) {
    return String(text || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function rowLabel(node) {
    if (!node) return "";
    var clone = node.cloneNode(true);
    var checks = clone.querySelectorAll(".form-check, input, .fa-chevron-down, .form-check-input");
    for (var i = 0; i < checks.length; i++) checks[i].remove();
    return norm(clone.textContent);
  }

  function isProfileMenu(menu) {
    if (!menu || !menu.classList || !menu.classList.contains("dropdown-menu")) return false;
    if (!menu.closest(".header, .header-top, .user-details")) return false;
    var text = norm(menu.textContent);
    return text.indexOf("signout") !== -1 || text.indexOf("account statement") !== -1;
  }

  function profileMenus() {
    var out = [];
    document.querySelectorAll(".header .dropdown-menu, .user-details .dropdown-menu").forEach(function (menu) {
      if (isProfileMenu(menu) && out.indexOf(menu) === -1) out.push(menu);
    });
    return out;
  }

  function menuRow(node, menu) {
    var el = node;
    while (el && el !== menu) {
      if (el.parentElement === menu) return el;
      el = el.parentElement;
    }
    return node;
  }

  function shouldHide(label) {
    if (!label) return false;
    return !ALLOWED[label];
  }

  function hideRow(row) {
    row.style.setProperty("display", "none", "important");
    row.style.setProperty("visibility", "hidden", "important");
    row.style.setProperty("height", "0", "important");
    row.style.setProperty("overflow", "hidden", "important");
    row.style.setProperty("padding", "0", "important");
    row.style.setProperty("margin", "0", "important");
    row.setAttribute("data-profile-hidden", "1");
    row.setAttribute("aria-hidden", "true");
  }

  function showRow(row) {
    row.style.removeProperty("display");
    row.style.removeProperty("visibility");
    row.style.removeProperty("height");
    row.style.removeProperty("overflow");
    row.style.removeProperty("padding");
    row.style.removeProperty("margin");
    row.removeAttribute("data-profile-hidden");
    row.removeAttribute("aria-hidden");
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var el = document.createElement("style");
    el.id = STYLE_ID;
    el.textContent =
      ".header .user-details .dropdown-menu [data-profile-hidden='1']," +
      ".header .user-details .dropdown-menu>a[href*='/deposit-statement']," +
      ".header .user-details .dropdown-menu>a[href*='/withdraw-statement']," +
      ".header .user-details .dropdown-menu>a[href*='/bonus']" +
      "{display:none!important;visibility:hidden!important;height:0!important;" +
      "max-height:0!important;overflow:hidden!important;padding:0!important;" +
      "margin:0!important;border:0!important;pointer-events:none!important;}" +
      ".header .user-details .dropdown-menu>a.d-xl-none," +
      ".header .user-details .dropdown-menu>a.d-xl-none>li.dropdown-item," +
      ".header .user-details .dropdown-menu>a.dropdown-item.d-xl-none" +
      "{display:block!important;visibility:visible!important;height:auto!important;" +
      "max-height:none!important;overflow:visible!important;pointer-events:auto!important;}";
    (document.head || document.documentElement).appendChild(el);
  }

  function pruneMenu(menu) {
    if (!menu) return;
    var kids = menu.children;
    for (var i = 0; i < kids.length; i++) {
      var row = kids[i];
      if (!row || row.nodeType !== 1) continue;
      if (row.classList && row.classList.contains("dropdown-divider")) continue;
      var label = rowLabel(row);
      if (!label && row.querySelector) {
        var inner = row.querySelector("li, .dropdown-item, a");
        if (inner) label = rowLabel(inner);
      }
      if (shouldHide(label)) hideRow(row);
      else showRow(row);
    }

    menu.querySelectorAll("li, a.dropdown-item, .dropdown-item").forEach(function (item) {
      if (!item || item.getAttribute("data-profile-hidden") === "1") return;
      var lbl = rowLabel(item);
      if (!shouldHide(lbl)) return;
      hideRow(menuRow(item, menu));
      hideRow(item);
    });
  }

  function pruneProfileMenus() {
    ensureStyle();
    profileMenus().forEach(pruneMenu);
  }

  var timer = null;
  function schedulePrune() {
    if (timer) return;
    timer = setTimeout(function () {
      timer = null;
      pruneProfileMenus();
    }, 30);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedulePrune);
  } else {
    schedulePrune();
  }
  window.addEventListener("load", schedulePrune);

  document.addEventListener(
    "click",
    function (ev) {
      var t = ev.target;
      if (t && t.closest && (t.closest(".user-name") || t.closest(".header .dropdown-toggle"))) {
        schedulePrune();
        setTimeout(schedulePrune, 80);
        setTimeout(schedulePrune, 250);
      }
    },
    true
  );

  if (window.MutationObserver) {
    new MutationObserver(schedulePrune).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });
  }

  window.__stoneexchPruneProfileMenu = pruneProfileMenus;
})();
