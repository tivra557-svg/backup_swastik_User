/**
 * Mobile touch / zoom safety — do not change bet or settle logic.
 * - Unify viewport (no pinch / double-tap zoom)
 * - touch-action: manipulation on controls (stops accidental double-tap zoom)
 * - 16px inputs on small screens (stops iOS focus zoom)
 */
(function () {
  var STYLE_ID = "winjet-mobile-touch-fix-style";
  var VP =
    "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";

  function fixViewport() {
    try {
      var head = document.head || document.documentElement;
      if (!head) return;
      var metas = head.querySelectorAll('meta[name="viewport"]');
      if (!metas.length) {
        var m = document.createElement("meta");
        m.setAttribute("name", "viewport");
        m.setAttribute("content", VP);
        head.insertBefore(m, head.firstChild);
        return;
      }
      for (var i = 0; i < metas.length; i++) {
        if (i === 0) {
          metas[i].setAttribute("content", VP);
        } else if (metas[i].parentNode) {
          metas[i].parentNode.removeChild(metas[i]);
        }
      }
    } catch (e) {}
  }

  function injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      "html,body{touch-action:manipulation;-ms-touch-action:manipulation;}" +
      "button,a,input,select,textarea,label,[role='button']," +
      ".back-box,.lay-box,.odd-box,.odds-box,.odds,.back,.lay," +
      ".place-bet-container button,.place-bet-box button," +
      ".modal button,.btn,[onclick]," +
      "td,th,.market-odds,.fancy-odds{" +
      "touch-action:manipulation;-ms-touch-action:manipulation;" +
      "-webkit-tap-highlight-color:rgba(0,0,0,0);}" +
      "#winjet-whatsapp-float,#winjet-support-chat-btn," +
      "#winjet-support-icons a{" +
      "touch-action:manipulation;-webkit-tap-highlight-color:rgba(0,0,0,0);}" +
      /* Keep floats above content but don't cover full bottom strip */
      "@media (max-width:768px){" +
      "#winjet-whatsapp-float{bottom:18px;right:12px;}" +
      "#winjet-support-chat-btn{bottom:18px;left:12px;}" +
      "input,select,textarea{font-size:16px!important;}" +
      "}";
    (document.head || document.documentElement).appendChild(s);
  }

  function boot() {
    fixViewport();
    injectCss();
  }

  boot();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  }
  // SPA route changes sometimes rewrite head — re-assert once.
  window.addEventListener("popstate", function () {
    setTimeout(boot, 0);
  });
  window.addEventListener("pageshow", function () {
    setTimeout(boot, 0);
  });
})();
