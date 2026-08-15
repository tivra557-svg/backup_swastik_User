/**
 * Local dev + same-network LAN IP = same app as localhost:8082.
 * Fixes hostname-specific quirks when not on production domain.
 */
(function () {
  "use strict";
  if (window.__DOMAIN_PARITY__) return;
  window.__DOMAIN_PARITY__ = true;

  function isLocalDevHost(host) {
    if (!host || host === "localhost" || host === "127.0.0.1") return true;
    if (/^192\.168\./.test(host)) return true;
    if (/^10\./.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
    return false;
  }

  var host = location.hostname || "";
  var isLocal = isLocalDevHost(host);

  try {
    window.DOMAIN = isLocal ? "stoneexch99.com" : host;
    window.IMG_PATH = window.IMG_PATH || "/static/";
    window.BUCKET_PATH = window.BUCKET_PATH || "/";
    window.DIM_BUCKET_PATH = window.DIM_BUCKET_PATH || "/";
    window.LOGO_PATH = "/icons/images/01_logo.png?v=swastik2";
    window.LOGO_PATH_LOGIN = "/icons/images/01_logo.png?v=swastik2";
  } catch (e) {}

  try {
    if (!window.IP_ADDRESS) {
      window.IP_ADDRESS = localStorage.getItem("clientAddr") || "";
    }
  } catch (e) {}

  if (!window.IP_ADDRESS || window.IP_ADDRESS === "null") {
    fetch("https://api.ipify.org?format=json")
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (j && j.ip) {
          window.IP_ADDRESS = j.ip;
          localStorage.setItem("clientAddr", j.ip);
          window.dispatchEvent(new CustomEvent("stoneexch:client-ip", { detail: j.ip }));
        }
      })
      .catch(function () {});
  }

  var origin = location.origin;

  function toSameOrigin(url) {
    if (!url || typeof url !== "string") return url;
    if (url.indexOf("http://") !== 0 && url.indexOf("https://") !== 0) return url;
    try {
      var u = new URL(url, origin);
      if (
        u.hostname === location.hostname ||
        u.hostname === "127.0.0.1" ||
        u.hostname === "localhost" ||
        isLocalDevHost(u.hostname)
      ) {
        return origin + u.pathname + u.search + u.hash;
      }
    } catch (e) {}
    return url;
  }

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input, init) {
      if (typeof input === "string") {
        input = toSameOrigin(input);
      } else if (input && input.url) {
        input = new Request(toSameOrigin(input.url), input);
      }
      return origFetch.call(this, input, init);
    };
  }

  var xOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    arguments[1] = toSameOrigin(url);
    return xOpen.apply(this, arguments);
  };
})();
