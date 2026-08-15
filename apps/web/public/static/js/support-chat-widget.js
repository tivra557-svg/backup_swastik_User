/**
 * Support chat floater — disabled (icon removed).
 * Strips any leftover button from older cached shells.
 */
(function () {
  "use strict";
  if (window.__SUPPORT_CHAT_WIDGET__) return;
  window.__SUPPORT_CHAT_WIDGET__ = true;

  function remove() {
    try {
      ["winjet-support-chat-btn", "winjet-support-chat-style", "winjet-support-chat-badge"].forEach(
        function (id) {
          var el = document.getElementById(id);
          if (el && el.parentNode) el.parentNode.removeChild(el);
        }
      );
    } catch (e) {}
  }

  remove();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", remove);
  }
  setTimeout(remove, 500);
  setTimeout(remove, 2000);
})();
