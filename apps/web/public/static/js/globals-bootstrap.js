/**
 * inline_07.js is not loaded with externalized bundles — React reads these globals.
 */
(function () {
  function getWidth() {
    var doc = document;
    var w = window;
    var docEl =
      doc.compatMode && doc.compatMode === "CSS1Compat"
        ? doc.documentElement
        : doc.body;
    var width = docEl.clientWidth;
    if (w.innerWidth && width > w.innerWidth) {
      width = w.innerWidth;
    }
    return width;
  }

  function refresh() {
    window.IS_MOBILE = getWidth() < 1280;
    window.IS_TABLET = getWidth() >= 768;
  }

  refresh();
  window.addEventListener("resize", refresh);

  try {
    window.IP_ADDRESS = window.IP_ADDRESS || localStorage.getItem("clientAddr") || "";
  } catch (e) {
    window.IP_ADDRESS = window.IP_ADDRESS || "";
  }

  // Card/result images: SPA uses IMG_PATH+"front/img/cards/"+code+".jpg"
  // Original HTML inline script set this to versionobj CDN; externalize dropped it.
  try {
    if (!window.IMG_PATH) window.IMG_PATH = "/static/";
    if (!window.BUCKET_PATH) window.BUCKET_PATH = "/";
    if (!window.DIM_BUCKET_PATH) window.DIM_BUCKET_PATH = "/";
  } catch (e) {}

})();
