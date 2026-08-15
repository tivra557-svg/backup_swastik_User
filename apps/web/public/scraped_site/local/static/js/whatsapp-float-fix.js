/**
 * User-side support: floating WhatsApp + login footer "24X7 Support"
 * with circular WhatsApp + Gmail icons (no phone number).
 * Config: /api/front/support-whatsapp + window.__SUPPORT_WHATSAPP__.
 */
(function () {
  "use strict";
  if (window.__WHATSAPP_FLOAT_FIX__) return;
  window.__WHATSAPP_FLOAT_FIX__ = true;

  var ID = "winjet-whatsapp-float";
  var ICONS_ID = "winjet-support-icons";
  var STYLE_ID = "winjet-whatsapp-float-style";
  var lastCfg = null;
  var lastWaHref = "";
  var lastIconSig = "";
  var mutating = false;
  var moTimer = null;

  var WA_SVG =
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16.01 3C9.39 3 4 8.39 4 15.02c0 2.65.86 5.1 2.33 7.1L4.7 28.3l6.4-1.67A11.9 11.9 0 0 0 16 27.04c6.63 0 12.01-5.39 12.01-12.02C28.01 8.39 22.64 3 16.01 3zm0 21.84c-2.1 0-4.05-.6-5.72-1.65l-.41-.25-3.8.99 1.02-3.7-.27-.43A9.8 9.8 0 0 1 6.2 15.02c0-5.4 4.4-9.8 9.81-9.8s9.8 4.4 9.8 9.8-4.39 9.82-9.8 9.82zm5.4-7.35c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.78-1.47-1.75-1.64-2.05-.17-.3-.02-.46.13-.61.13-.13.3-.35.44-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35z"/></svg>';

  var GM_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4-8 5L4 8V6l8 5 8-5v2z"/></svg>';

  function hideOnPath() {
    var p = String(location.pathname || "");
    return /^\/admin/i.test(p) || /^\/staff/i.test(p) || /^\/owner/i.test(p);
  }

  function digitsOnly(n) {
    return String(n || "").replace(/\D+/g, "");
  }

  function buildWaHref(cfg) {
    var num = digitsOnly(cfg && cfg.number);
    if (!num || num.length < 8) return "";
    var text = String((cfg && cfg.prefill) || "").trim();
    var url = "https://wa.me/" + num;
    if (text) url += "?text=" + encodeURIComponent(text);
    return url;
  }

  function buildMailHref(cfg) {
    var email = String((cfg && (cfg.email || cfg.gmail)) || "").trim();
    var sub = String((cfg && cfg.mail_subject) || "Support request").trim();
    if (email && email.indexOf("@") >= 1) {
      return (
        "https://mail.google.com/mail/?view=cm&fs=1&to=" +
        encodeURIComponent(email) +
        "&su=" +
        encodeURIComponent(sub)
      );
    }
    return (
      "https://mail.google.com/mail/?view=cm&fs=1&su=" + encodeURIComponent(sub)
    );
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      "#" +
      ID +
      "{position:fixed;right:18px;bottom:22px;z-index:2147483000;" +
      "width:56px;height:56px;border-radius:50%;background:#25d366;" +
      "box-shadow:0 8px 24px rgba(0,0,0,.28);display:flex;align-items:center;" +
      "justify-content:center;cursor:pointer;text-decoration:none;" +
      "transition:transform .15s ease,box-shadow .15s ease}" +
      "#" +
      ID +
      ":hover{transform:scale(1.06);box-shadow:0 10px 28px rgba(0,0,0,.34)}" +
      "#" +
      ID +
      " svg{width:30px;height:30px;fill:#fff;display:block}" +
      "@media (max-width:768px){#" +
      ID +
      "{right:12px;bottom:18px;width:52px;height:52px;touch-action:manipulation;-webkit-tap-highlight-color:transparent}}" +
      ".support-detail>p,.footer-login .support-detail>p," +
      ".support-detail p.support-no,.support-detail .support-phone{" +
      "display:none!important;font-size:0!important;height:0!important;" +
      "margin:0!important;padding:0!important;overflow:hidden!important}" +
      ".support-detail{display:flex!important;flex-direction:row!important;" +
      "flex-wrap:wrap;align-items:center;justify-content:center;gap:10px}" +
      ".support-detail>h2{margin:0!important}" +
      "#" +
      ICONS_ID +
      "{display:inline-flex!important;align-items:center;gap:8px}" +
      "#" +
      ICONS_ID +
      " a{width:36px;height:36px;border-radius:50%;display:inline-flex;" +
      "align-items:center;justify-content:center;text-decoration:none!important;" +
      "box-shadow:0 2px 8px rgba(0,0,0,.28);transition:transform .15s ease}" +
      "#" +
      ICONS_ID +
      " a:hover{transform:scale(1.08)}" +
      "#" +
      ICONS_ID +
      " a.wa{background:#25d366}" +
      "#" +
      ICONS_ID +
      " a.gm{background:#ea4335}" +
      "#" +
      ICONS_ID +
      " a svg{width:18px;height:18px;fill:#fff;display:block}" +
      "#winjet-whatsapp-inline{display:none!important}";
    (document.head || document.documentElement).appendChild(s);
  }

  function mountTarget() {
    return document.body || document.documentElement;
  }

  function ensureFloat(href) {
    ensureStyle();
    var a = document.getElementById(ID);
    if (!href || hideOnPath()) {
      if (a && a.parentNode) a.parentNode.removeChild(a);
      lastWaHref = "";
      return;
    }
    if (!a) {
      a = document.createElement("a");
      a.id = ID;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.setAttribute("aria-label", "WhatsApp Support");
      a.title = "WhatsApp";
      a.innerHTML = WA_SVG;
      mountTarget().appendChild(a);
    } else if (a.parentNode !== mountTarget() && document.body) {
      document.body.appendChild(a);
    }
    if (a.getAttribute("href") !== href) a.href = href;
    a.style.display = "flex";
    lastWaHref = href;
  }

  function findSupportDetail() {
    return (
      document.querySelector(".footer-login .support-detail") ||
      document.querySelector(".support-detail") ||
      null
    );
  }

  function scrubPhone(box) {
    if (!box) return;
    try {
      window.SUPPORT_NO = "";
    } catch (e) {}
    var ps = box.querySelectorAll("p");
    for (var i = 0; i < ps.length; i++) {
      var el = ps[i];
      if (el.getAttribute("data-wj-hide") === "1") continue;
      var t = String(el.textContent || "").trim();
      if (!t || /^\+?\d[\d\s-]{6,}$/.test(t) || digitsOnly(t).length >= 8) {
        el.textContent = "";
        el.style.display = "none";
        el.setAttribute("data-wj-hide", "1");
      }
    }
  }

  function iconSig(cfg) {
    return [
      buildWaHref(cfg) || "",
      buildMailHref(cfg) || "",
      cfg && cfg.enabled ? "1" : "0",
    ].join("|");
  }

  function ensureIcons(cfg) {
    if (mutating) return;
    ensureStyle();
    var box = findSupportDetail();
    var existing = document.getElementById(ICONS_ID);
    if (hideOnPath() || !cfg || !cfg.enabled) {
      if (existing && existing.parentNode) {
        mutating = true;
        existing.parentNode.removeChild(existing);
        mutating = false;
      }
      lastIconSig = "";
      return;
    }
    if (!box) return;

    var sig = iconSig(cfg);
    var h2 = box.querySelector("h2");
    var placed =
      existing &&
      existing.parentNode === box &&
      (!h2 || h2.nextSibling === existing) &&
      sig === lastIconSig &&
      existing.querySelectorAll("a").length > 0;
    if (placed) {
      scrubPhone(box);
      return;
    }

    var wa = buildWaHref(cfg);
    var mail = buildMailHref(cfg);
    if (!wa && !mail) {
      if (existing && existing.parentNode) {
        mutating = true;
        existing.parentNode.removeChild(existing);
        mutating = false;
      }
      lastIconSig = "";
      return;
    }

    mutating = true;
    try {
      scrubPhone(box);
      var wrap = existing;
      if (!wrap) {
        wrap = document.createElement("span");
        wrap.id = ICONS_ID;
      }
      wrap.innerHTML = "";
      if (wa) {
        var aWa = document.createElement("a");
        aWa.className = "wa";
        aWa.href = wa;
        aWa.target = "_blank";
        aWa.rel = "noopener noreferrer";
        aWa.title = "WhatsApp";
        aWa.setAttribute("aria-label", "WhatsApp");
        aWa.innerHTML = WA_SVG;
        wrap.appendChild(aWa);
      }
      if (mail) {
        var aGm = document.createElement("a");
        aGm.className = "gm";
        aGm.href = mail;
        aGm.title = "Gmail";
        aGm.setAttribute("aria-label", "Gmail");
        aGm.innerHTML = GM_SVG;
        wrap.appendChild(aGm);
      }
      if (h2) {
        if (wrap.parentNode !== box || h2.nextSibling !== wrap) {
          if (h2.nextSibling) box.insertBefore(wrap, h2.nextSibling);
          else box.appendChild(wrap);
        }
      } else if (wrap.parentNode !== box) {
        box.appendChild(wrap);
      }
      lastIconSig = sig;
    } finally {
      mutating = false;
    }
  }

  function applyCfg(cfg) {
    lastCfg = cfg || null;
    if (!cfg || !cfg.enabled) {
      ensureFloat("");
      ensureIcons(null);
      return;
    }
    ensureFloat(buildWaHref(cfg));
    ensureIcons(cfg);
  }

  var loading = false;
  function loadCfg() {
    if (hideOnPath()) {
      ensureFloat("");
      ensureIcons(null);
      return;
    }
    var boot = window.__SUPPORT_WHATSAPP__;
    if (boot && typeof boot === "object") applyCfg(boot);
    if (loading) return;
    loading = true;
    fetch("/api/front/support-whatsapp?_=" + Date.now(), {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        var data = j && j.data ? j.data : j;
        if (data && typeof data === "object" && !Array.isArray(data)) {
          window.__SUPPORT_WHATSAPP__ = data;
          applyCfg(data);
        }
      })
      .catch(function () {})
      .then(function () {
        loading = false;
      });
  }

  function onRoute() {
    if (hideOnPath()) {
      ensureFloat("");
      ensureIcons(null);
      return;
    }
    loadCfg();
  }

  function scheduleIcons() {
    if (moTimer) clearTimeout(moTimer);
    moTimer = setTimeout(function () {
      moTimer = null;
      if (mutating) return;
      if (lastCfg) ensureIcons(lastCfg);
      else ensureIcons(window.__SUPPORT_WHATSAPP__ || null);
    }, 200);
  }

  function boot() {
    loadCfg();
    setTimeout(loadCfg, 600);
    setTimeout(loadCfg, 2000);
    var n = 0;
    var t = setInterval(function () {
      n += 1;
      scheduleIcons();
      if ((findSupportDetail() && document.getElementById(ICONS_ID)) || n > 20) {
        clearInterval(t);
      }
    }, 400);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  window.addEventListener("popstate", onRoute);
  window.addEventListener("pageshow", onRoute);

  try {
    var mo = new MutationObserver(function () {
      if (mutating) return;
      scheduleIcons();
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
})();
