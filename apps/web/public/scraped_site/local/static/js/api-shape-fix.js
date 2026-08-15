/**
 * Sports highlight + casino list APIs must keep SPA-safe shapes.
 * null data → TypeError (t1 / reduce) and blank casino list.
 */
(function () {
  "use strict";
  if (window.__API_SHAPE_FIX__) return;
  window.__API_SHAPE_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";
  var HIGHLIGHT = /\/api\/front\/highlighthome/i;
  var CASINO_TABLE = /\/api\/front\/(casino\/tablelist|get_casino_table_list|casino\/tablist)/i;
  var CASINO_ARRAY =
    /\/api\/front\/(casino\/alllist|get_casino_list|casino\/catlist|casino\/providers|casino\/providerlist|casino\/slotlist)/i;
  var MARKET_ANALYSIS = /\/api\/front\/marketanalysis/i;
  var USERBOOK = /\/api\/front\/userbook/i;

  function decodeOuter(text) {
    if (!text || !window.CryptoJS) return null;
    try {
      var outer = JSON.parse(text);
      if (!outer || typeof outer.data !== "string") return null;
      var bytes = CryptoJS.AES.decrypt(outer.data, API_KEY);
      var plain = bytes.toString(CryptoJS.enc.Utf8);
      return plain ? JSON.parse(plain) : null;
    } catch (e) {
      return null;
    }
  }

  function encodeOuter(inner) {
    return JSON.stringify({
      data: CryptoJS.AES.encrypt(JSON.stringify(inner), API_KEY).toString(),
    });
  }

  function fixHighlightInner(inner) {
    if (!inner || typeof inner !== "object") return null;
    var data = inner.data;
    if (Array.isArray(data)) {
      inner.data = { t1: data, t2: [] };
      return inner;
    }
    if (!data || typeof data !== "object") {
      inner.data = { t1: [], t2: [] };
      return inner;
    }
    if (!Array.isArray(data.t1) && !Array.isArray(data.t2)) {
      inner.data = { t1: [], t2: [] };
      return inner;
    }
    if (!Array.isArray(data.t1)) data.t1 = [];
    if (!Array.isArray(data.t2)) data.t2 = [];
    return inner;
  }

  function fixCasinoTableInner(inner) {
    if (!inner || typeof inner !== "object") return null;
    var data = inner.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      inner.data = { t1: [], t2: [] };
      return inner;
    }
    if (!Array.isArray(data.t1)) data.t1 = [];
    if (!Array.isArray(data.t2)) data.t2 = [];
    return inner;
  }

  function fixCasinoArrayInner(inner) {
    if (!inner || typeof inner !== "object") return null;
    if (!Array.isArray(inner.data)) {
      inner.data = [];
      return inner;
    }
    return null;
  }

  function fixMarketAnalysisInner(inner) {
    if (!inner || typeof inner !== "object") return null;
    var data = inner.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      inner.data = { t1: [] };
      return inner;
    }
    if (!Array.isArray(data.t1)) data.t1 = [];
    for (var i = 0; i < data.t1.length; i++) {
      var row = data.t1[i];
      if (!row || typeof row !== "object") {
        data.t1[i] = { etid: 0, etname: "", gmid: "", gname: "", iscc: 0, mdata: [] };
        continue;
      }
      if (!Array.isArray(row.mdata)) row.mdata = [];
    }
    return inner;
  }

  function fixUserbookInner(inner) {
    if (!inner || typeof inner !== "object") return null;
    if (inner.status !== 200 || !inner.data || typeof inner.data !== "object") {
      // After staff settle, API returns 300 "No Record Found" — SPA only
      // updates bookData on status 200, so PnL would stick until refresh.
      if (inner.status === 300) {
        inner.status = 200;
        inner.data = { bet: [], fancy: [], sportbet: [] };
        inner.msg = "success";
        return inner;
      }
      return null;
    }
    var data = inner.data;
    var changed = false;
    if (!Array.isArray(data.bet)) {
      data.bet = [];
      changed = true;
    }
    if (!Array.isArray(data.fancy)) {
      data.fancy = [];
      changed = true;
    }
    if (!Array.isArray(data.sportbet)) {
      data.sportbet = [];
      changed = true;
    }
    // SPA Lt cashout: book[0].amt / book[1].amt — never leave length-1 sdata.
    var nextSport = [];
    for (var j = 0; j < data.sportbet.length; j++) {
      var row = data.sportbet[j];
      if (!row || typeof row !== "object") {
        changed = true;
        continue;
      }
      var sd = row.sdata;
      if (!Array.isArray(sd)) {
        changed = true;
        continue;
      }
      if (sd.length === 1 && sd[0] && typeof sd[0] === "object") {
        var orphan = Number(sd[0].amt);
        if (!Number.isFinite(orphan)) orphan = 0;
        row.sdata = [
          { sid: Number(sd[0].sid) || 0, amt: orphan },
          { sid: 0, amt: -orphan },
        ];
        changed = true;
        nextSport.push(row);
        continue;
      }
      if (sd.length < 2) {
        changed = true;
        continue;
      }
      for (var i = 0; i < sd.length; i++) {
        if (!sd[i] || typeof sd[i] !== "object") {
          sd[i] = { sid: 0, amt: 0 };
          changed = true;
        } else if (sd[i].amt == null) {
          sd[i].amt = 0;
          changed = true;
        }
      }
      nextSport.push(row);
    }
    if (nextSport.length !== data.sportbet.length) changed = true;
    data.sportbet = nextSport;
    return changed ? inner : null;
  }

  function fixBody(text, url) {
    var u = String(url || "");
    var inner = decodeOuter(text);
    if (!inner) return text;
    var fixed = null;
    if (HIGHLIGHT.test(u)) fixed = fixHighlightInner(inner);
    else if (CASINO_TABLE.test(u)) fixed = fixCasinoTableInner(inner);
    else if (CASINO_ARRAY.test(u)) fixed = fixCasinoArrayInner(inner);
    else if (MARKET_ANALYSIS.test(u)) fixed = fixMarketAnalysisInner(inner);
    else if (USERBOOK.test(u)) fixed = fixUserbookInner(inner);
    return fixed ? encodeOuter(fixed) : text;
  }

  function shouldFix(url) {
    var u = String(url || "");
    return (
      HIGHLIGHT.test(u) ||
      CASINO_TABLE.test(u) ||
      CASINO_ARRAY.test(u) ||
      MARKET_ANALYSIS.test(u) ||
      USERBOOK.test(u)
    );
  }

  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      return origFetch.apply(this, arguments).then(function (res) {
        if (!shouldFix(url) || !res.ok) return res;
        return res.clone().text().then(function (text) {
          var next = fixBody(text, url);
          if (next === text) return res;
          return new Response(next, {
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
    this.__shapeUrl = url;
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    var xhr = this;
    if (shouldFix(String(xhr.__shapeUrl || ""))) {
      xhr.addEventListener("load", function () {
        try {
          if (xhr.readyState !== 4 || xhr.status < 200 || xhr.status >= 300) return;
          var next = fixBody(xhr.responseText, xhr.__shapeUrl);
          if (next === xhr.responseText) return;
          Object.defineProperty(xhr, "responseText", { value: next });
          Object.defineProperty(xhr, "response", { value: next });
        } catch (e) {}
      });
    }
    return origSend.apply(this, arguments);
  };
})();
