/**
 * Stoneexch API wire format is always { data: "U2FsdGVkX1..." }.
 * Mock server / cache paths sometimes return plain JSON — React then crashes on decrypt (.salt).
 */
(function () {
  "use strict";
  if (window.__API_ENCRYPT_FIX__) return;
  window.__API_ENCRYPT_FIX__ = true;

  var API_KEY = "cae7b808-8b1e-4f47-87a5-1a4b6a08030e";

  function isFrontApi(url) {
    return String(url || "").indexOf("/api/front/") !== -1;
  }

  function needsEncrypt(text) {
    if (!text || text.charAt(0) !== "{") return false;
    try {
      var obj = JSON.parse(text);
      if (!obj || typeof obj !== "object") return false;
      var d = obj.data;
      if (d == null) return true;
      if (typeof d === "string") return d.indexOf("U2FsdGVkX1") !== 0;
      return typeof d === "object";
    } catch (e) {
      return false;
    }
  }

  function wrapEncrypted(text) {
    if (!needsEncrypt(text) || !window.CryptoJS) return text;
    try {
      var obj = JSON.parse(text);
      return JSON.stringify({
        data: CryptoJS.AES.encrypt(JSON.stringify(obj), API_KEY).toString(),
      });
    } catch (e) {
      return text;
    }
  }

  function patchCryptoDecrypt() {
    if (!window.CryptoJS || !CryptoJS.AES || CryptoJS.AES.__stoneexchGuard__) return;
    var orig = CryptoJS.AES.decrypt;
    CryptoJS.AES.decrypt = function (ciphertext, passphrase) {
      if (ciphertext == null || ciphertext === "") {
        return { toString: function () { return ""; } };
      }
      if (typeof ciphertext !== "string") {
        return { toString: function () { return ""; } };
      }
      try {
        return orig.apply(this, arguments);
      } catch (e) {
        return { toString: function () { return ""; } };
      }
    };
    CryptoJS.AES.__stoneexchGuard__ = true;
  }

  patchCryptoDecrypt();

  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input && input.url ? input.url : "";
      return origFetch.apply(this, arguments).then(function (res) {
        if (!isFrontApi(url) || !res.ok) return res;
        return res.clone().text().then(function (text) {
          var fixed = wrapEncrypted(text);
          if (fixed === text) return res;
          return new Response(fixed, {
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
    this.__apiEncryptUrl = String(url || "");
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var self = this;
    var url = this.__apiEncryptUrl || "";
    if (!isFrontApi(url)) return origSend.apply(this, arguments);
    this.addEventListener("load", function () {
      try {
        if (self.readyState !== 4 || self.status < 200 || self.status >= 300) return;
        var text = self.responseText;
        var fixed = wrapEncrypted(text);
        if (fixed === text) return;
        Object.defineProperty(self, "responseText", { value: fixed, configurable: true });
        Object.defineProperty(self, "response", { value: fixed, configurable: true });
      } catch (e) {}
    });
    return origSend.apply(this, arguments);
  };
})();
