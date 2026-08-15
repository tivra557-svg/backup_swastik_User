/**
 * Bundled Firebase Messaging breaks on http://stoneexch.in (no SW / unsupported).
 * Swallow those errors so React still mounts.
 */
(function () {
  "use strict";
  if (window.__FIREBASE_STUB__) return;
  window.__FIREBASE_STUB__ = true;

  window.firebase = window.firebase || {
    apps: [],
    initializeApp: function () {
      return {};
    },
    messaging: function () {
      return {
        getToken: function () {
          return Promise.resolve(null);
        },
        onMessage: function () {
          return function () {};
        },
      };
    },
  };

  window.addEventListener("unhandledrejection", function (ev) {
    var r = ev.reason;
    if (!r) return;
    var msg = String(r.message || r.code || r || "");
    if (
      msg.indexOf("messaging") !== -1 ||
      msg.indexOf("Firebase") !== -1 ||
      msg.indexOf("service-worker") !== -1
    ) {
      ev.preventDefault();
    }
  });

  window.addEventListener("error", function (ev) {
    var msg = String((ev.error && ev.error.message) || ev.message || "");
    if (msg.indexOf("addEventListener") !== -1 && msg.indexOf("firebase") !== -1) {
      ev.preventDefault();
    }
  });

  if ("Notification" in window && Notification.requestPermission) {
    Notification.requestPermission = function () {
      return Promise.resolve("denied");
    };
  }

  if ("serviceWorker" in navigator && navigator.serviceWorker.register) {
    var origReg = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = function (url, opts) {
      var script = String(url || "");
      if (
        script.indexOf("firebase") !== -1 ||
        script.indexOf("messaging-sw") !== -1 ||
        script.indexOf("10_sw.js") !== -1
      ) {
        var fake = {
          scope: location.origin + "/",
          active: { state: "activated", postMessage: function () {} },
          installing: null,
          waiting: null,
          update: function () {
            return Promise.resolve();
          },
          unregister: function () {
            return Promise.resolve(true);
          },
          addEventListener: function () {},
        };
        return Promise.resolve(fake);
      }
      return origReg(url, opts).catch(function () {
        return {
          scope: location.origin + "/",
          addEventListener: function () {},
          unregister: function () {
            return Promise.resolve(true);
          },
        };
      });
    };
  }
})();
