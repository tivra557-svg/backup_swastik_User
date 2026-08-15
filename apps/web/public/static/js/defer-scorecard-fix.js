/**
 * game-details: defer dimclscore / sportsscore WebSocket until live odds
 * (gamedataPrivate) arrive. Scorecard WS otherwise races the markets API and
 * makes game-details feel slow.
 */
(function () {
  "use strict";
  if (window.__DEFER_SCORECARD_FIX__) return;
  window.__DEFER_SCORECARD_FIX__ = true;

  function onGameDetails() {
    var p = String(location.pathname || "");
    return (
      p.indexOf("/game-details/") === 0 ||
      p.indexOf("/gamedetails/") === 0 ||
      /^\/tp-virtual-cricket\//i.test(p) ||
      /^\/virtual-cricket\//i.test(p) ||
      /^\/cricketv\//i.test(p)
    );
  }

  if (!onGameDetails()) return;

  var NativeWS = window.WebSocket;
  if (!NativeWS) return;

  var READY = false;
  var pending = [];
  var FALLBACK_MS = 6000;
  var SCORE_HOST =
    /(^|\/\/)(dimclscore\.|sportsscore24\.|[^/]*score[^/]*\.)/i;

  function isScoreWsUrl(url) {
    try {
      return SCORE_HOST.test(String(url || ""));
    } catch (e) {
      return false;
    }
  }

  function isGamedataUrl(url) {
    return String(url || "").indexOf("gamedataPrivate") !== -1;
  }

  function markReady(reason) {
    if (READY) return;
    READY = true;
    window.__SCORECARD_READY__ = true;
    try {
      document.documentElement.classList.add("scorecard-live-ready");
    } catch (e) {}
    var list = pending.splice(0, pending.length);
    for (var i = 0; i < list.length; i++) {
      try {
        list[i]._openReal();
      } catch (err) {}
    }
  }

  function DeferredWS(url, protocols) {
    this.url = String(url || "");
    this.readyState = NativeWS.CONNECTING;
    this.bufferedAmount = 0;
    this.extensions = "";
    this.protocol = "";
    this.binaryType = "blob";
    this.onopen = null;
    this.onerror = null;
    this.onclose = null;
    this.onmessage = null;
    this._protocols = protocols;
    this._real = null;
    this._closed = false;
    this._sendQ = [];
    this._listeners = { open: [], error: [], close: [], message: [] };
    pending.push(this);
    if (READY) this._openReal();
  }

  DeferredWS.prototype._emit = function (type, event) {
    var handler = this["on" + type];
    if (typeof handler === "function") {
      try {
        handler.call(this, event);
      } catch (e) {}
    }
    var list = this._listeners[type] || [];
    for (var i = 0; i < list.length; i++) {
      try {
        list[i].call(this, event);
      } catch (e2) {}
    }
  };

  DeferredWS.prototype.addEventListener = function (type, fn) {
    if (!this._listeners[type]) this._listeners[type] = [];
    this._listeners[type].push(fn);
    if (this._real && typeof this._real.addEventListener === "function") {
      this._real.addEventListener(type, fn);
    }
  };

  DeferredWS.prototype.removeEventListener = function (type, fn) {
    var list = this._listeners[type] || [];
    var i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
    if (this._real && typeof this._real.removeEventListener === "function") {
      this._real.removeEventListener(type, fn);
    }
  };

  DeferredWS.prototype.dispatchEvent = function (event) {
    if (!event) return false;
    this._emit(event.type, event);
    return true;
  };

  DeferredWS.prototype.send = function (data) {
    if (this._real && this._real.readyState === NativeWS.OPEN) {
      this._real.send(data);
      return;
    }
    this._sendQ.push(data);
  };

  DeferredWS.prototype.close = function (code, reason) {
    this._closed = true;
    var idx = pending.indexOf(this);
    if (idx >= 0) pending.splice(idx, 1);
    if (this._real) {
      try {
        this._real.close(code, reason);
      } catch (e) {}
      return;
    }
    this.readyState = NativeWS.CLOSED;
    this._emit("close", { code: code || 1000, reason: reason || "", wasClean: true });
  };

  DeferredWS.prototype._openReal = function () {
    if (this._closed || this._real) return;
    var self = this;
    var real;
    try {
      real =
        this._protocols === undefined
          ? new NativeWS(this.url)
          : new NativeWS(this.url, this._protocols);
    } catch (err) {
      this.readyState = NativeWS.CLOSED;
      this._emit("error", err);
      this._emit("close", { code: 1006, reason: "open failed", wasClean: false });
      return;
    }
    this._real = real;
    try {
      real.binaryType = this.binaryType;
    } catch (e) {}

    real.onopen = function (ev) {
      self.readyState = NativeWS.OPEN;
      var q = self._sendQ.splice(0, self._sendQ.length);
      for (var i = 0; i < q.length; i++) {
        try {
          real.send(q[i]);
        } catch (err) {}
      }
      self._emit("open", ev);
    };
    real.onerror = function (ev) {
      self._emit("error", ev);
    };
    real.onclose = function (ev) {
      self.readyState = NativeWS.CLOSED;
      self._emit("close", ev);
    };
    real.onmessage = function (ev) {
      self._emit("message", ev);
    };

    ["open", "error", "close", "message"].forEach(function (type) {
      (self._listeners[type] || []).forEach(function (fn) {
        try {
          real.addEventListener(type, fn);
        } catch (e) {}
      });
    });
  };

  function WrappedWS(url, protocols) {
    if (isScoreWsUrl(url) && !READY) {
      return new DeferredWS(url, protocols);
    }
    if (protocols === undefined) return new NativeWS(url);
    return new NativeWS(url, protocols);
  }
  WrappedWS.prototype = NativeWS.prototype;
  WrappedWS.CONNECTING = NativeWS.CONNECTING;
  WrappedWS.OPEN = NativeWS.OPEN;
  WrappedWS.CLOSING = NativeWS.CLOSING;
  WrappedWS.CLOSED = NativeWS.CLOSED;
  try {
    Object.defineProperty(WrappedWS, "CONNECTING", { value: NativeWS.CONNECTING });
    Object.defineProperty(WrappedWS, "OPEN", { value: NativeWS.OPEN });
    Object.defineProperty(WrappedWS, "CLOSING", { value: NativeWS.CLOSING });
    Object.defineProperty(WrappedWS, "CLOSED", { value: NativeWS.CLOSED });
  } catch (e) {}
  window.WebSocket = WrappedWS;

  var nativeFetch = window.fetch;
  if (typeof nativeFetch === "function") {
    window.fetch = function (input, init) {
      var url =
        typeof input === "string"
          ? input
          : input && input.url
            ? input.url
            : "";
      return nativeFetch.apply(this, arguments).then(function (res) {
        try {
          if (isGamedataUrl(url) && res && res.ok) markReady("fetch");
        } catch (e) {}
        return res;
      });
    };
  }

  var XO = window.XMLHttpRequest;
  if (XO && XO.prototype) {
    var open = XO.prototype.open;
    var send = XO.prototype.send;
    XO.prototype.open = function (method, url) {
      this.__scorecardUrl = url;
      return open.apply(this, arguments);
    };
    XO.prototype.send = function () {
      var xhr = this;
      if (isGamedataUrl(xhr.__scorecardUrl)) {
        xhr.addEventListener("load", function () {
          if (xhr.status >= 200 && xhr.status < 300) markReady("xhr");
        });
      }
      return send.apply(this, arguments);
    };
  }

  // Fallback: odds painted, or don't block scorecard forever.
  var poll = setInterval(function () {
    try {
      if (
        document.querySelector(
          ".bet-table .back, .bet-table .lay, .bet-table .bet-odd"
        )
      ) {
        markReady("dom");
        clearInterval(poll);
      }
    } catch (e) {}
  }, 250);
  setTimeout(function () {
    markReady("timeout");
    clearInterval(poll);
  }, FALLBACK_MS);
})();
