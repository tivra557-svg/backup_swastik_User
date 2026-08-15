/**
 * Redact tokens, passwords, wallets, and API payloads from browser console output.
 */
(function () {
  "use strict";
  if (window.__CONSOLE_SANITIZE__) return;
  window.__CONSOLE_SANITIZE__ = true;

  var SENSITIVE_KEY =
    /(token|password|passwd|pass|secret|authorization|bearer|cookie|session|wallet|balance|exposure|uname|username|email|phone|otp|pin|api[_-]?key|private|credential|fingerprint|device)/i;
  var TOKEN_VALUE = /^[a-f0-9-]{20,}$/i;
  var ENCRYPTED_VALUE = /^U2FsdGVkX1/;

  function looksLikeWallet(obj) {
    return (
      obj &&
      typeof obj === "object" &&
      (obj.bal != null ||
        obj.balance != null ||
        obj.balanceData != null ||
        obj.isDemoUser != null ||
        obj.exposure != null ||
        obj.exp != null)
    );
  }

  function looksLikeApiEnvelope(obj) {
    return (
      obj &&
      typeof obj === "object" &&
      obj.data != null &&
      (obj.status != null || obj.msg != null || obj.success != null)
    );
  }

  function looksLikeAxiosError(obj) {
    return (
      obj &&
      typeof obj === "object" &&
      obj.response &&
      typeof obj.response === "object" &&
      (obj.response.data != null || obj.response.status != null)
    );
  }

  function redactString(val) {
    var s = String(val);
    if (ENCRYPTED_VALUE.test(s)) return "[redacted-payload]";
    if (TOKEN_VALUE.test(s)) return "[redacted-token]";
    if (/^Bearer\s+/i.test(s)) return "Bearer [redacted]";
    if (s.length > 120 && /"token"|"password"|"bal"|persist:root|balanceData/i.test(s)) {
      return "[redacted-json]";
    }
    return s;
  }

  function redactValue(val, depth) {
    if (val == null || depth > 5) return val;
    if (typeof val === "string") return redactString(val);
    if (typeof val === "number" || typeof val === "boolean") return val;
    if (Array.isArray(val)) {
      return val.map(function (item) {
        return redactValue(item, depth + 1);
      });
    }
    if (typeof val !== "object") return val;

    if (val instanceof Error) {
      return String(val.message || val.name || "Error");
    }

    if (looksLikeWallet(val) || looksLikeApiEnvelope(val)) {
      return "[redacted]";
    }
    if (looksLikeAxiosError(val)) {
      return {
        message: val.message ? redactString(val.message) : "Request failed",
        status: val.response && val.response.status,
        data: "[redacted]",
      };
    }

    var out = {};
    Object.keys(val).forEach(function (key) {
      if (SENSITIVE_KEY.test(key)) {
        out[key] = "[redacted]";
        return;
      }
      if (key === "data" || key === "config" || key === "headers" || key === "response") {
        out[key] =
          key === "data" || key === "response"
            ? "[redacted]"
            : redactValue(val[key], depth + 1);
        return;
      }
      out[key] = redactValue(val[key], depth + 1);
    });
    return out;
  }

  function wrap(method) {
    var orig = console[method];
    if (!orig || orig.__stoneexchSanitized) return;
    function wrapped() {
      var args = new Array(arguments.length);
      for (var i = 0; i < arguments.length; i++) {
        args[i] = redactValue(arguments[i], 0);
      }
      return orig.apply(console, args);
    }
    wrapped.__stoneexchSanitized = true;
    console[method] = wrapped;
  }

  ["log", "info", "warn", "error", "debug"].forEach(wrap);
})();
