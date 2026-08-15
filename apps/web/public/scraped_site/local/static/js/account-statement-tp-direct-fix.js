/**
 * Third-Party Casino Reports — remark click fills Result popup for that round.
 *
 * SPA owns tbody via React (tpCasinoSoda). Never mutate that tbody with
 * innerHTML — that races CSSTransition unmount and throws:
 *   NotFoundError: Failed to execute 'removeChild' on 'Node'
 *
 * Strategy:
 *  1) Cache mid strings from accountstatement (avoid JS Number precision loss)
 *  2) Auto-select casino type + submit SPA form when RHF cooperates
 *  3) Fetch tpcasinosoda by exact mid and paint into our own overlay table
 *  4) Hide React's table with CSS while overlay is active
 *  5) Force mid string on soda requests (19-digit SoftAPI ids)
 */
(function () {
  "use strict";
  if (window.__ACCOUNT_STATEMENT_TP_DIRECT_FIX__) return;
  window.__ACCOUNT_STATEMENT_TP_DIRECT_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var STYLE_ID = "stoneexch-tp-direct-style";
  var OVERLAY_CLASS = "stoneexch-tp-soda-table";
  var lastMid = "";
  var lastRem = "";
  var lastCtype = "";
  var submittedFor = "";
  var fetchKey = "";
  var pendingTimer = 0;
  var pollTimer = 0;
  /** @type {Record<string, string>} */
  var htmlByMid = {};
  /** @type {Record<string, string>} rem → exact mid string */
  var remToMid = {};
  /** @type {Record<string, string>} Number(mid) corruption → exact mid */
  var corruptToMid = {};
  /** @type {Record<string, string>} mid → ctype */
  var midToCtype = {};
  var BRAND_TO_CTYPE = {
    creedroomz: "bc",
    "mac 88": "mac88",
    mac88: "mac88",
    softapi: "softapi",
    evolution: "evo",
    ezugi: "ezugi",
    "super spade": "ss",
    spribe: "av",
    "vivo gaming": "vivo",
    vivo: "vivo",
    jili: "jilli",
    jilli: "jilli",
  };

  function onAccountStatement() {
    try {
      var path = (window.location.pathname || "").toLowerCase().replace(/\/+$/, "") || "/";
      return path === "/account-statement" || path.indexOf("/account-statement/") === 0;
    } catch (e) {
      return false;
    }
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      "html.stoneexch-tp-direct .acc-tp-casino-detail{display:none!important;}" +
      "html.stoneexch-tp-direct .modal.show .table-responsive{margin-top:0!important;}" +
      "html.stoneexch-tp-direct .modal.show .table-responsive > table:not(." +
      OVERLAY_CLASS +
      "){display:none!important;}";
    document.head.appendChild(s);
  }

  function setDirectClass(on) {
    try {
      document.documentElement.classList.toggle("stoneexch-tp-direct", !!on);
    } catch (e) {}
  }

  function parseMidFromRem(rem) {
    rem = String(rem || "");
    var m = rem.match(/R\.?\s*No\s*:\s*([0-9]{10,}|[^\s/]+)/i);
    return m ? String(m[1] || "").trim() : "";
  }

  function remBrand(rem) {
    rem = String(rem || "").trim();
    if (!rem) return "";
    var parts = rem.split(/\s*\/\s*/);
    if (parts.length < 2) return "";
    // Skip outcome suffixes (Credit/Debit/Won/Lost) — brand is before those.
    var i = parts.length - 1;
    while (i >= 1) {
      var last = String(parts[i] || "").trim();
      if (/^R\.?\s*No/i.test(last)) return "";
      if (/^(won|lost|credit|debit)$/i.test(last)) {
        i -= 1;
        continue;
      }
      if (/^placed on\b/i.test(last) || /^winner\b/i.test(last)) {
        i -= 1;
        continue;
      }
      return last;
    }
    return "";
  }

  function rememberStatementRow(row) {
    if (!row || typeof row !== "object") return;
    var rem = String(row.rem || "").trim();
    var mid = row.mid != null ? String(row.mid).trim() : "";
    if (!mid || mid === "0" || mid === "null") {
      mid = parseMidFromRem(rem);
    }
    if (!mid) return;
    if (rem) remToMid[rem] = mid;
    // Truncated display keys ("…", "...")
    if (rem.length > 24) {
      remToMid[rem.slice(0, 24)] = mid;
      remToMid[rem.slice(0, 28) + "..."] = mid;
      remToMid[rem.slice(0, 28) + "…"] = mid;
    }
    midToCtype[mid] = String(row.ctype || remBrand(rem) || midToCtype[mid] || "").trim();
    // JS Number() / JSON float64 corruption map
    if (/^[0-9]{16,}$/.test(mid)) {
      var bad = String(Number(mid));
      if (bad && bad !== mid) corruptToMid[bad] = mid;
    }
  }

  function resolveMid(rem, fallback) {
    rem = String(rem || "").trim();
    var mid = parseMidFromRem(rem);
    if (mid && corruptToMid[mid]) mid = corruptToMid[mid];
    if (mid) return mid;
    if (rem && remToMid[rem]) return remToMid[rem];
    // Prefix match for ellipsis-truncated rem cells
    var prefix = rem.replace(/\.{2,}$/, "").replace(/…$/, "").trim();
    if (prefix.length >= 12) {
      for (var k in remToMid) {
        if (!Object.prototype.hasOwnProperty.call(remToMid, k)) continue;
        if (k.indexOf(prefix) === 0 || prefix.indexOf(k.slice(0, Math.min(20, k.length))) === 0) {
          return remToMid[k];
        }
      }
    }
    var digits = rem.match(/([0-9]{15,})/);
    if (digits) {
      mid = digits[1];
      return corruptToMid[mid] || mid;
    }
    fallback = fallback != null ? String(fallback).trim() : "";
    if (fallback && corruptToMid[fallback]) return corruptToMid[fallback];
    return fallback;
  }

  function encryptBody(obj) {
    if (!window.CryptoJS) return JSON.stringify(obj || {});
    return JSON.stringify({
      data: CryptoJS.AES.encrypt(JSON.stringify(obj || {}), API_KEY).toString(),
    });
  }

  function decryptOuter(outer) {
    try {
      if (!outer || typeof outer !== "object") return null;
      var inner = outer.data;
      if (inner && typeof inner === "object") return inner;
      if (typeof inner === "string" && inner.indexOf("U2FsdGVkX1") === 0 && window.CryptoJS) {
        var bytes = CryptoJS.AES.decrypt(inner, API_KEY);
        var text = bytes.toString(CryptoJS.enc.Utf8);
        if (!text) return null;
        return JSON.parse(text);
      }
      return outer;
    } catch (e) {
      return null;
    }
  }

  function decryptMaybe(val) {
    try {
      if (val && typeof val === "object") return val;
      if (typeof val === "string" && val.indexOf("U2FsdGVkX1") === 0 && window.CryptoJS) {
        var bytes = CryptoJS.AES.decrypt(val, API_KEY);
        var text = bytes.toString(CryptoJS.enc.Utf8);
        if (!text) return null;
        return JSON.parse(text);
      }
    } catch (e) {}
    return null;
  }

  function authToken() {
    try {
      var tok = localStorage.getItem("token") || "";
      if (tok) return tok;
      var raw = localStorage.getItem("persist:root");
      if (!raw) return "";
      var user = JSON.parse(JSON.parse(raw).user || "{}");
      return String(user.token || "");
    } catch (e) {
      return "";
    }
  }

  function authHeaders() {
    // Prefer real Bearer + cookie. Cookie-only can leave Result on Loading when
    // g_token is missing; stripping all Authorization broke SoftAPI soda paint.
    var h = { "Content-Type": "application/json", Accept: "application/json" };
    var tok = authToken();
    if (tok && tok.indexOf("dst_") !== 0 && tok !== "local-demo-token") {
      h.Authorization = "Bearer " + tok;
    }
    return h;
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtAmt(v) {
    var n = Number(v);
    if (!isFinite(n)) return v == null ? "" : String(v);
    return n.toFixed(2);
  }

  function findTableHost() {
    var modal = document.querySelector(".modal.show");
    if (modal) {
      var host = modal.querySelector(".table-responsive");
      if (host) return host;
      // SoftAPI Result: SPA sometimes mounts table without .table-responsive.
      var tbl = modal.querySelector("table");
      if (tbl && tbl.parentElement) return tbl.parentElement;
      var body = modal.querySelector(".modal-body") || modal;
      return body;
    }
    var form =
      document.querySelector(".modal.show .acc-tp-casino-detail") ||
      document.querySelector(".acc-tp-casino-detail");
    if (!form) return null;
    var wrap = form.parentElement;
    return wrap ? wrap.querySelector(".table-responsive") || wrap : null;
  }

  function defaultTheadHtml() {
    return (
      "<thead><tr>" +
      "<th>Game Name</th>" +
      "<th>Type</th>" +
      '<th class="text-end">Amount</th>' +
      '<th class="text-end">Total</th>' +
      '<th class="text-end">Date</th>' +
      '<th class="text-end">Round Id</th>' +
      '<th class="text-end">Transaction Id</th>' +
      "</tr></thead>"
    );
  }

  function clearOverlay() {
    try {
      document.querySelectorAll("table." + OVERLAY_CLASS).forEach(function (node) {
        try {
          var p = node && node.parentNode;
          if (p && node.parentNode === p) p.removeChild(node);
        } catch (e0) {}
      });
    } catch (e) {}
  }

  function ensureOverlayTable(host) {
    var table = host.querySelector("table." + OVERLAY_CLASS);
    if (table) return table;
    table = document.createElement("table");
    table.className = "table table-hover " + OVERLAY_CLASS;
    var reactTable = host.querySelector("table:not(." + OVERLAY_CLASS + ")");
    if (reactTable && reactTable.tHead) {
      table.appendChild(reactTable.tHead.cloneNode(true));
    } else {
      table.innerHTML = defaultTheadHtml();
    }
    if (!table.tBodies.length) {
      table.appendChild(document.createElement("tbody"));
    }
    host.appendChild(table);
    return table;
  }

  function sodaRowsHtml(rows) {
    var html = "";
    var total = 0;
    for (var i = 0; i < rows.length; i++) {
      var A = rows[i] || {};
      var gname = A.gname || A.mname || "";
      var ttype = String(A.ttype || "");
      var amt = A.amt != null ? Number(A.amt) : 0;
      if (!isFinite(amt)) amt = 0;
      var tl = ttype.toLowerCase();
      if (tl === "credit" || tl === "rollback") total += amt;
      else if (tl === "debit") total -= amt;
      else total += A.wl != null ? Number(A.wl) || 0 : amt;
      var rowTotal = A.total != null ? A.total : total;
      html +=
        "<tr>" +
        "<td>" +
        escapeHtml(gname) +
        "</td>" +
        "<td>" +
        escapeHtml(ttype) +
        "</td>" +
        '<td class="text-end">' +
        escapeHtml(fmtAmt(amt)) +
        "</td>" +
        '<td class="text-end">' +
        escapeHtml(fmtAmt(rowTotal)) +
        "</td>" +
        '<td class="text-end">' +
        escapeHtml(A.edt || "") +
        "</td>" +
        '<td class="text-end">' +
        escapeHtml(A.rid != null ? A.rid : "") +
        "</td>" +
        '<td class="text-end">' +
        escapeHtml(A.tid != null ? A.tid : "") +
        "</td>" +
        "</tr>";
    }
    return html;
  }

  function extractRows(inner) {
    if (!inner) return [];
    if (Array.isArray(inner)) return inner;
    if (Array.isArray(inner.data)) return inner.data;
    if (inner.data && Array.isArray(inner.data.data)) return inner.data.data;
    return [];
  }

  function inferCtype(sel, rem) {
    if (!sel) return "";
    var brand = remBrand(rem).toLowerCase();
    var mappedBrand = BRAND_TO_CTYPE[brand] || "";
    var prefer = (lastCtype || midToCtype[lastMid] || mappedBrand || "").toLowerCase();
    var i;
    var opt;
    if (prefer) {
      for (i = 0; i < sel.options.length; i++) {
        if (String(sel.options[i].value || "").toLowerCase() === prefer) {
          return sel.options[i].value;
        }
      }
    }
    if (brand) {
      for (i = 0; i < sel.options.length; i++) {
        opt = sel.options[i];
        if (!opt.value) continue;
        var label = String(opt.text || "").trim().toLowerCase();
        var val = String(opt.value || "").trim().toLowerCase();
        if (label && (brand === label || brand.indexOf(label) >= 0 || label.indexOf(brand) >= 0)) {
          return opt.value;
        }
        if (val && (brand === val || brand.indexOf(val) >= 0)) return opt.value;
      }
      if (mappedBrand) {
        for (i = 0; i < sel.options.length; i++) {
          if (String(sel.options[i].value || "").toLowerCase() === mappedBrand) {
            return sel.options[i].value;
          }
        }
        return mappedBrand;
      }
    }
    for (i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value) return sel.options[i].value;
    }
    return "";
  }

  function setSelectValue(sel, value) {
    if (!sel || !value) return false;
    var ok = false;
    for (var i = 0; i < sel.options.length; i++) {
      if (String(sel.options[i].value) === String(value)) {
        ok = true;
        break;
      }
    }
    if (!ok) return false;
    try {
      var setter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        "value"
      ).set;
      setter.call(sel, value);
    } catch (e) {
      sel.value = value;
    }
    try {
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (e2) {}
    return true;
  }

  function paintCached() {
    if (!lastMid || !htmlByMid[lastMid]) return false;
    var host = findTableHost();
    if (!host) return false;
    var table = ensureOverlayTable(host);
    var tbody = table.tBodies[0] || table.querySelector("tbody");
    if (!tbody) return false;
    var html = htmlByMid[lastMid];
    // Always refresh when cached HTML changes (Loading → rows). Skipping when
    // data-tp-mid matched left the Result popup stuck on Loading forever.
    if (
      table.getAttribute("data-tp-mid") === lastMid &&
      tbody.getAttribute("data-tp-html") === html
    ) {
      return true;
    }
    tbody.innerHTML = html;
    tbody.setAttribute("data-tp-html", html);
    table.setAttribute("data-tp-mid", lastMid);
    return true;
  }

  function loadAndPaint(mid, ctype) {
    if (!mid) return;
    mid = corruptToMid[String(mid)] || String(mid);
    var key = mid + "|" + (ctype || "");
    if (fetchKey === key) {
      paintCached();
      return;
    }
    fetchKey = key;
    htmlByMid[mid] =
      '<tr><td colspan="7" class="text-center text-muted">Loading…</td></tr>';
    ensureStyle();
    setDirectClass(true);
    paintCached();
    var body = { mid: String(mid) };
    if (ctype) body.ctype = ctype;
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () {
      try {
        if (ctrl) ctrl.abort();
      } catch (e0) {}
    }, 12000);
    var opts = {
      method: "POST",
      credentials: "same-origin",
      headers: authHeaders(),
      body: encryptBody(body),
    };
    if (ctrl) opts.signal = ctrl.signal;
    fetch("/api/front/tpcasinosoda", opts)
      .then(function (r) {
        return r.json();
      })
      .then(function (outer) {
        clearTimeout(timer);
        var inner = decryptOuter(outer) || outer;
        var rows = extractRows(inner);
        if (!rows.length) {
          var msg =
            (inner && (inner.msg || inner.message)) || "No Record Found.";
          htmlByMid[mid] =
            '<tr><td colspan="7" class="text-center text-muted">' +
            escapeHtml(msg) +
            "</td></tr>";
        } else {
          htmlByMid[mid] = sodaRowsHtml(rows);
        }
        ensureStyle();
        setDirectClass(true);
        paintCached();
        setTimeout(paintCached, 80);
        setTimeout(paintCached, 250);
      })
      .catch(function () {
        clearTimeout(timer);
        if (fetchKey === key) fetchKey = "";
        htmlByMid[mid] =
          '<tr><td colspan="7" class="text-center text-danger">Failed to load.</td></tr>';
        ensureStyle();
        setDirectClass(true);
        paintCached();
      });
  }

  function tryAutoSubmit() {
    if (!onAccountStatement()) {
      setDirectClass(false);
      clearOverlay();
      submittedFor = "";
      return;
    }
    var form = document.querySelector(".acc-tp-casino-detail");
    var modalOpen = !!document.querySelector(".modal.show");
    if (!form || !modalOpen) {
      setDirectClass(false);
      clearOverlay();
      if (!form) submittedFor = "";
      return;
    }
    if (!lastMid) return;
    ensureStyle();
    setDirectClass(true);

    if (htmlByMid[lastMid]) paintCached();

    var sel = form.querySelector("select");
    var ctype = "";
    if (sel && sel.options.length >= 2) {
      ctype = inferCtype(sel, lastRem) || lastCtype || midToCtype[lastMid] || "";
      lastCtype = ctype || lastCtype;
    }

    loadAndPaint(lastMid, ctype || lastCtype);

    if (!sel || sel.options.length < 2 || !ctype) return;
    var key = lastMid + "|" + ctype + "|submit";
    if (submittedFor === key) return;
    if (!setSelectValue(sel, ctype)) return;
    submittedFor = key;
    var btn = form.querySelector('button[type="submit"]');
    setTimeout(function () {
      try {
        if (btn) btn.click();
        else if (typeof form.requestSubmit === "function") form.requestSubmit();
      } catch (e) {
        submittedFor = "";
      }
      setTimeout(paintCached, 200);
      setTimeout(paintCached, 600);
    }, 40);
  }

  function schedule() {
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(function () {
      pendingTimer = 0;
      tryAutoSubmit();
    }, 60);
  }

  function captureRowClick(e) {
    if (!onAccountStatement()) return;
    var tr = e.target && e.target.closest ? e.target.closest("tr") : null;
    if (!tr) return;
    if (tr.closest && tr.closest("table." + OVERLAY_CLASS)) return;
    if (tr.closest && tr.closest(".modal")) return;
    var cells = tr.querySelectorAll("td");
    if (!cells || cells.length < 2) return;
    var rem = (cells[cells.length - 1].textContent || "").trim();
    if (!rem || /^opening\s*pts$/i.test(rem)) return;
    var mid = resolveMid(rem, "");
    if (!mid) return;
    lastMid = mid;
    lastRem = rem;
    lastCtype =
      midToCtype[mid] ||
      BRAND_TO_CTYPE[remBrand(rem).toLowerCase()] ||
      "";
    submittedFor = "";
    fetchKey = "";
    schedule();
  }

  document.addEventListener("click", captureRowClick, true);

  function patchSodaPayload(obj) {
    if (!obj || typeof obj !== "object") return obj;
    var raw = obj.mid != null ? String(obj.mid).trim() : "";
    var fixed = lastMid || resolveMid(lastRem, raw) || corruptToMid[raw] || raw;
    if (fixed) {
      obj.mid = String(fixed);
      lastMid = String(fixed);
    }
    // gmid AND mid together can miss SoftAPI rounds when gmid is game id.
    if (obj.gmid != null) delete obj.gmid;
    return obj;
  }

  function stripAuth(init) {
    // Only strip orphan demo Bearer (dst_*) — keep real session for SoftAPI soda.
    if (!init || !init.headers) return init;
    try {
      var h = init.headers;
      function isDemoBearer(val) {
        var s = String(val || "");
        return /Bearer\s+dst_/i.test(s) || /Bearer\s+local-demo-token/i.test(s);
      }
      if (typeof Headers !== "undefined" && h instanceof Headers) {
        h = new Headers(h);
        if (isDemoBearer(h.get("Authorization"))) h.delete("Authorization");
        init.headers = h;
      } else if (Array.isArray(h)) {
        init.headers = h.filter(function (pair) {
          if (String(pair[0] || "").toLowerCase() !== "authorization") return true;
          return !isDemoBearer(pair[1]);
        });
      } else if (typeof h === "object") {
        init.headers = Object.assign({}, h);
        var auth = init.headers.Authorization || init.headers.authorization;
        if (isDemoBearer(auth)) {
          delete init.headers.Authorization;
          delete init.headers.authorization;
        }
      }
    } catch (e) {}
    return init;
  }

  function cacheStatementFromInner(inner) {
    try {
      var rows =
        (inner &&
          inner.data &&
          (Array.isArray(inner.data.t2)
            ? inner.data.t2
            : Array.isArray(inner.data)
              ? inner.data
              : [])) ||
        [];
      for (var i = 0; i < rows.length; i++) rememberStatementRow(rows[i]);
    } catch (e) {}
  }

  function hookFetch() {
    var orig = window.fetch;
    if (!orig || orig.__tpSodaHooked) return;
    function wrapped(input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      var isSoda = /\/api\/front\/tpcasinosoda\b/i.test(String(url || ""));
      var isStmt = /\/api\/front\/accountstatement\b/i.test(String(url || ""));

      if (isSoda) {
        try {
          init = stripAuth(init ? Object.assign({}, init) : {});
          var body = init.body;
          var parsed = null;
          if (typeof body === "string" && body) {
            try {
              parsed = JSON.parse(body);
            } catch (e) {
              parsed = null;
            }
            if (parsed && typeof parsed.data === "string") {
              var inner = decryptMaybe(parsed.data);
              if (inner && typeof inner === "object") {
                patchSodaPayload(inner);
                init.body = encryptBody(inner);
              }
            } else if (parsed && typeof parsed === "object") {
              patchSodaPayload(parsed);
              init.body = JSON.stringify(parsed);
            }
          }
          return orig.call(this, input, init).then(function (resp) {
            try {
              var clone = resp.clone();
              clone
                .json()
                .then(function (outer) {
                  var inn = decryptOuter(outer) || outer;
                  var rows = extractRows(inn);
                  if (rows.length && lastMid) {
                    htmlByMid[lastMid] = sodaRowsHtml(rows);
                    ensureStyle();
                    setDirectClass(true);
                    paintCached();
                  }
                })
                .catch(function () {});
            } catch (e2) {}
            return resp;
          });
        } catch (e3) {
          return orig.apply(this, arguments);
        }
      }

      if (isStmt) {
        return orig.apply(this, arguments).then(function (resp) {
          try {
            var clone = resp.clone();
            clone
              .json()
              .then(function (outer) {
                cacheStatementFromInner(decryptOuter(outer) || outer);
              })
              .catch(function () {});
          } catch (e4) {}
          return resp;
        });
      }

      return orig.apply(this, arguments);
    }
    wrapped.__tpSodaHooked = true;
    window.fetch = wrapped;
  }
  hookFetch();

  try {
    var XO = XMLHttpRequest.prototype.open;
    var XS = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__tpSodaUrl = url;
      return XO.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      var xhr = this;
      var url = String(xhr.__tpSodaUrl || "");
      if (/\/api\/front\/tpcasinosoda\b/i.test(url)) {
        try {
          var parsed = null;
          if (typeof body === "string" && body) {
            try {
              parsed = JSON.parse(body);
            } catch (e) {
              parsed = null;
            }
          }
          if (parsed && typeof parsed.data === "string") {
            var inner = decryptMaybe(parsed.data);
            if (inner && typeof inner === "object") {
              patchSodaPayload(inner);
              body = encryptBody(inner);
            }
          } else if (parsed && typeof parsed === "object") {
            patchSodaPayload(parsed);
            body = JSON.stringify(parsed);
          }
        } catch (e2) {}
        xhr.addEventListener("load", function () {
          try {
            var outer = JSON.parse(xhr.responseText || "{}");
            var inn = decryptOuter(outer) || outer;
            var rows = extractRows(inn);
            if (rows.length && lastMid) {
              htmlByMid[lastMid] = sodaRowsHtml(rows);
              ensureStyle();
              setDirectClass(true);
              paintCached();
            }
          } catch (e3) {}
        });
      } else if (/\/api\/front\/accountstatement\b/i.test(url)) {
        xhr.addEventListener("load", function () {
          try {
            var outer = JSON.parse(xhr.responseText || "{}");
            cacheStatementFromInner(decryptOuter(outer) || outer);
          } catch (e5) {}
        });
      }
      return XS.call(this, body);
    };
  } catch (e4) {}

  // Do NOT monkey-patch Node.prototype.removeChild — it freezes /slot-list
  // (SPA sets overflow:hidden then fails to mount .slot-iframe). Overlay paint
  // alone is enough for the Result popup.
  function hideOpeningPtsRows() {
    if (!onAccountStatement()) return;
    var n = 0;
    document.querySelectorAll("table tbody tr").forEach(function (tr) {
      if (tr.closest && tr.closest("table." + OVERLAY_CLASS)) return;
      if (tr.closest && tr.closest(".modal")) return;
      var cells = tr.querySelectorAll("td");
      if (!cells || cells.length < 2) return;
      var rem = (cells[cells.length - 1].textContent || "").trim();
      if (/^opening\s*pts$/i.test(rem)) {
        tr.style.display = "none";
        return;
      }
      if (tr.style.display === "none") return;
      n += 1;
      cells[1].textContent = String(n);
    });
  }

  function startPoll() {
    if (pollTimer) return;
    pollTimer = setInterval(function () {
      if (!onAccountStatement()) {
        setDirectClass(false);
        clearOverlay();
        return;
      }
      hideOpeningPtsRows();
      schedule();
    }, 300);
  }
  if (document.body) startPoll();
  else document.addEventListener("DOMContentLoaded", startPoll);
})();
