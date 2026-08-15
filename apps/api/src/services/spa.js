import fs from "fs";
import path from "path";
import { config } from "../config.js";

/** Same inject list as Flask server.py LOCAL_SCRIPTS (frontend parity). */
const TV_BOOT_IP =
  String(process.env.TV_STREAM_EGRESS_IP || "122.183.41.120").trim() ||
  "122.183.41.120";

export const LOCAL_SCRIPTS = `
<script>/* CASINO_TV_IP_BOOT_V2 — live casino must not force PC egress ?ip= */
(function(){
  var p=location.pathname||"";
  if(!/^\\/casino\\/[a-z0-9]+/i.test(p)||/^\\/casino\\/v/i.test(p))return;
  try{ delete window.__STONEEXCH_TV_EGRESS_IP__; }catch(e){}
})();
</script>
<script>/* MATCH_TV_IP_BOOT — gettv must not wait for deferred ipify */
(function(){
  var p=location.pathname||"";
  if(!/^\\/(?:game-details|gamedetails|tp-virtual-cricket|virtual-cricket|cricketv|sport-details|match-details)\\//i.test(p))return;
  function ok(ip){
    if(!ip||ip==="null"||ip==="undefined")return false;
    if(!/^(?:\\d{1,3}\\.){3}\\d{1,3}$/.test(ip))return false;
    if(ip==="127.0.0.1"||ip==="0.0.0.0"||ip==="13.232.141.152")return false;
    return true;
  }
  var ip="";
  try{ip=sessionStorage.getItem("clientAddr")||localStorage.getItem("clientAddr")||"";}catch(e){}
  if(!ok(ip))ip='${TV_BOOT_IP}';
  if(!ok(ip))return;
  window.IP_ADDRESS=ip;
  window.__STONEEXCH_TV_EGRESS_IP__=ip;
  try{IP_ADDRESS=ip;sessionStorage.setItem("clientAddr",ip);}catch(e2){}
})();
</script>
<script>window.__LIVE_API__=true;</script>
<script>/* ROOT_ROUTE_BOOT — React routes /home; bare / hard-refresh was blank */
(function(){
  var base=(location.pathname||"/").replace(/\\/+$/,"")||"/";
  if(base==="/"||base==="/index.html"||base==="/home-page.html"){
    var dest="/home"+location.search+location.hash;
    if(location.pathname+location.search+location.hash!==dest)location.replace(dest);
  }
})();
</script>
<script src="/static/js/home-list-fast.js?v=8"></script>
<script src="/static/js/ip-address-fix.js?v=2"></script>
<script src="/static/js/casino-list-fast.js?v=6" defer></script>
<script src="/static/js/cache-purge-fix.js?v=7"></script>
<script src="/static/js/defer-scorecard-fix.js" defer></script>
<script src="/static/js/crypto-js.min.js" defer></script>
<script src="/static/js/api-encrypt-fix.js" defer></script>
<script src="/static/js/api-shape-fix.js?v=7" defer></script>
<script src="/static/js/sports-refresh-fix.js?v=7" defer></script>
<script src="/static/js/mobile-touch-fix.js?v=1" defer></script>
<script src="/static/js/game-details-fast.js?v=6" defer></script>
<script src="/static/js/game-details-route-fix.js?v=10" defer></script>
<script src="/static/js/hide-left-sidebar-fix.js?v=1" defer></script>
<script src="/static/js/casino-route-fix.js?v=2" defer></script>
<script src="/static/js/domain-parity.js?v=swastik2" defer></script>
<script src="/static/js/globals-bootstrap.js" defer></script>
<script src="/static/js/firebase-stub.js" defer></script>
<script src="/static/js/currentbets-stale-fix.js" defer></script>
<script src="/static/js/auth-persist-fix.js" defer></script>
<script src="/static/js/casino-book-fix.js?v=1786760001-casino-exp" defer></script>
<script src="/static/js/local-auth-fix.js?v=1786760003-aviator-bal" defer></script>
<script src="/static/js/local-bet-fix.js?v=13" defer></script>
<script src="/static/js/demo-login-fix.js?v=1786760002-pw-tok" defer></script>
<script src="/static/js/local-assets-fix.js" defer></script>
<script src="/static/js/local-casino-images-fix.js?v=6"></script>
<script src="/static/js/casino-icons-lazy.js?v=2"></script>
<script src="/static/js/welcome-banner-fix.js?v=4" defer></script>
<script src="/static/js/local-button-fix.js?v=2" defer></script>
<script src="/static/js/sports-bet-slip-fix.js?v=13" defer></script>
<script src="/static/js/3cardj-bet-fix.js" defer></script>
<script src="/static/js/account-statement-ip-fix.js" defer></script>
<script src="/static/js/casino-api-fix.js?v=8" defer></script>
<script src="/static/js/live-match-tv-fix.js?v=2" defer></script>
<script src="/static/js/casino-tv-fix.js?v=9" defer></script>
<script src="/static/js/whatsapp-float-fix.js?v=10" defer></script>
<script src="/static/js/support-chat-widget.js?v=8" defer></script>
<script src="/static/js/slot-provider-fix.js?v=1" defer></script>
<script src="/static/js/slot-list-launch-fix.js?v=1" defer></script>
<script src="/static/js/slot-iframe-fix.js?v=1786760004-db-bal" defer></script>
<script src="/static/js/aviator-list-fix.js?v=2" defer></script>
<script src="/static/js/live-casino-list-fix.js?v=3" defer></script>
<script src="/static/js/slot-lock-popup-fix.js?v=3-demo-place" defer></script>
<script src="/static/js/account-statement-tp-direct-fix.js?v=2-no-opening-pts" defer></script>
<script src="/static/js/fancy-run-amount-ui-fix.js?v=1" defer></script>
`;

const KEEP = new Set([
  "spa-main-bundle.js",
  "defer-scorecard-fix.js",
  "ip-address-fix.js",
  "api-encrypt-fix.js",
  "api-shape-fix.js",
  "sports-refresh-fix.js",
  "mobile-touch-fix.js",
  "casino-route-fix.js",
  "casino-list-fast.js",
  "home-list-fast.js",
  "game-details-route-fix.js",
  "hide-left-sidebar-fix.js",
  "game-details-fast.js",
  "cache-purge-fix.js",
  "currentbets-stale-fix.js",
  "auth-persist-fix.js",
  "casino-book-fix.js",
  "local-auth-fix.js",
  "local-bet-fix.js",
  "demo-login-fix.js",
  "local-assets-fix.js",
  "local-casino-images-fix.js",
  "casino-icons-lazy.js",
  "welcome-banner-fix.js",
  "local-button-fix.js",
  "sports-bet-slip-fix.js",
  "3cardj-bet-fix.js",
  "account-statement-ip-fix.js",
  "ip-address-fix.js",
  "casino-api-fix.js",
  "live-match-tv-fix.js",
  "casino-tv-fix.js",
  "whatsapp-float-fix.js",
  "support-chat-widget.js",
  "slot-provider-fix.js",
  "slot-list-launch-fix.js",
  "slot-iframe-fix.js",
  "aviator-list-fix.js",
  "live-casino-list-fix.js",
  "slot-lock-popup-fix.js",
  "account-statement-tp-direct-fix.js",
  "fancy-run-amount-ui-fix.js",
  "crypto-js.min.js",
  "domain-parity.js",
  "globals-bootstrap.js",
  "firebase-stub.js",
]);

const CDN_REWRITES = [
  ["https://versionobj.ecoassetsservice.com/v105/static/", "/static/"],
  ["https://versionobj.ecoassetsservice.com/v104/static/", "/static/"],
  ["http://versionobj.ecoassetsservice.com/v105/static/", "/static/"],
  ["http://versionobj.ecoassetsservice.com/v104/static/", "/static/"],
  ["https://sitethemedata.com/sitethemes/common5/front/", "/static/front/"],
  ["https://dataobj.ecoassetsservice.com/casino-icons/", "/static/casino_icons/"],
  ["https://dataobj.ecoassetsservice.com/casino_icons/", "/static/casino_icons/"],
  ["https://sitethemedata.com/casino_icons/", "/static/casino_icons/"],
  ["https://sitethemedata.com/casino-icons/", "/static/casino_icons/"],
  [
    "https://cdn.jsdelivr.net/npm/bootstrap@5.1.3/dist/css/bootstrap.min.css",
    "/assets/cdn.jsdelivr.net/npm/bootstrap@5.1.3/dist/css/bootstrap.min.css",
  ],
  [
    "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/5.11.2/css/all.min.css",
    "/assets/cdnjs.cloudflare.com/ajax/libs/font-awesome/5.11.2/css/all.min.css",
  ],
];

const shellCache = new Map();
const ASSET_BUST = "1786626500-softapi-bal";

function brandTitle(html) {
  return html
    .replace(/<title>[^<]*<\/title>/i, `<title>${config.brandName}</title>`)
    .replace(/WINJET247/g, config.brandName);
}

/** Same tenant tokens as Swastik live user theme.css (black / dark gold). */
function applySiteBranding(html) {
  let out = html;
  const logoLocal = "/icons/images/01_logo.png?v=swastik2";
  const themeBase = "https://sitethemedata.com/sitethemes/stoneexch99.com/";
  const stoneLogo = `${themeBase}front/logo.png`;

  out = out.split("https://stoneexch99.com").join("");
  out = out.split("http://stoneexch99.com").join("");
  out = out.split(stoneLogo).join(logoLocal);
  out = out
    .split(`${themeBase}front/theme.css`)
    .join("/static/theme/theme.css");
  out = out
    .split("https://sitethemedata.com/sitethemes/jsk2468.com/front/logo.png")
    .join(logoLocal);
  out = out
    .split("https://sitethemedata.com/sitethemes/jsk2468.com/front/theme.css")
    .join("/static/theme/theme.css");

  out = out.replace(
    /https?:\/\/sitethemedata\.com\/sitethemes\/[^"'\\\s]+\/front\/theme\.css/gi,
    "/static/theme/theme.css"
  );
  out = out.replace(
    /https?:\/\/sitethemedata\.com\/sitethemes\/[^"'\\\s]+\/front\/logo\.png/gi,
    logoLocal
  );

  if (!out.includes("fonts.googleapis.com/css2?family=Roboto+Condensed")) {
    const fontLinks =
      '<link rel="preconnect" href="https://fonts.googleapis.com">' +
      '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto+Condensed:ital,wght@0,300;0,400;0,700;1,300;1,400;1,700&display=swap">';
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head([^>]*)>/i, `<head$1>${fontLinks}`);
    } else if (out.includes("</head>")) {
      out = out.replace("</head>", `${fontLinks}</head>`);
    }
  }

  if (
    !out.includes("/static/theme/theme.css") &&
    out.includes("</head>")
  ) {
    out = out.replace(
      "</head>",
      '<link rel="stylesheet" type="text/css" href="/static/theme/theme.css">\n</head>'
    );
  }

  if (!out.includes("swastik-user-theme") && out.includes("</head>")) {
    const primary = "#000000";
    const accent = "#1E1304";
    const css =
      `<style id="swastik-user-theme">` +
      `:root{--bg-primary:${primary};--bg-primary90:${primary}E6;--bg-primary65:${primary}A5;--text-primary:#FFFFFF;` +
      `--bg-secondary:${accent};--bg-secondary70:${accent}B3;--bg-secondary85:${accent}D9;--text-secondary:#FFFFFF;}` +
      `.login-wrapper img[src*="logo"],.main-login img[src*="logo"],.logo-login img,img.logo-login{max-height:72px;height:auto;width:auto;object-fit:contain;}` +
      `</style>` +
      `<link rel="icon" href="${logoLocal}">`;
    const js =
      `<script id="site-brand-fix">(function(){` +
      `var L=${JSON.stringify(logoLocal)};var T=${JSON.stringify(config.brandName)};` +
      `try{window.LOGO_PATH=L;window.LOGO_PATH_LOGIN=L;document.title=T;}catch(e){}` +
      `function swap(){try{document.title=T;}catch(e){}` +
      `document.querySelectorAll("img[src*=logo],img.logo-login,.logo-login img").forEach(function(img){` +
      `if(img&&img.tagName==='IMG')img.src=L;});}` +
      `swap();document.addEventListener("DOMContentLoaded",swap);` +
      `var n=0,t=setInterval(function(){swap();if(++n>=4)clearInterval(t);},1500);` +
      `})();</script>`;
    out = out.replace("</head>", css + js + "</head>");
  }

  // Cache-bust local CSS so hard-refresh isn't required after theme fixes
  out = out.replace(
    /(href="\/static\/(?:theme|front)\/[^"]+\.css)(")/gi,
    `$1?v=${ASSET_BUST}$2`
  );

  return out;
}

function rewriteCdnUrls(html) {
  let out = html;
  for (const [from, to] of CDN_REWRITES) {
    out = out.split(from).join(to);
  }
  out = out.replace(
    /\/\/versionobj\.ecoassetsservice\.com\/v10[45]\/static\//gi,
    "/static/"
  );
  return out;
}

function sanitizeShell(html) {
  let out = html;
  out = out.replace(
    /<script[^>]+src=["']https:\/\/www\.gstatic\.com\/firebasejs\/[^"']+["'][^>]*><\/script>\s*/gi,
    ""
  );
  out = out.replace(/<script[^>]*cdn-cgi[^>]*>[\s\S]*?<\/script>/gi, "");
  out = out.replace(
    /<script[^>]+src=["']\/cdn-cgi\/[^"']+["'][^>]*><\/script>\s*/gi,
    ""
  );
  out = out.replace(
    /type="[0-9a-f]+-text\/javascript"/gi,
    'type="text/javascript"'
  );
  // Mega inlined webpack SPA (~9MB) → external cached file (Express static + gzip).
  // Keeps MERN stack; no Flask. Client downloads thin HTML + one long-cached JS.
  out = out.replace(
    /<script(\b[^>]*)>([\s\S]*?)<\/script>/gi,
    (full, attrs, body) => {
      const a = attrs || "";
      if (/\bsrc\s*=/i.test(a)) return full;
      if (!body || body.length < 200000) return full;
      return `<script src="/static/js/spa-main-bundle.js?v=1786760400-no-opening-pts" defer></script>`;
    }
  );
  return out;
}

function injectLocalScripts(html) {
  let out = sanitizeShell(html);
  out = rewriteCdnUrls(out);
  out = applySiteBranding(out);
  if (!out.includes("auth-persist-fix.js")) {
    if (out.includes("</head>")) {
      out = out.replace("</head>", `${LOCAL_SCRIPTS}</head>`);
    } else if (out.includes("</body>")) {
      out = out.replace("</body>", `${LOCAL_SCRIPTS}</body>`);
    }
  }
  out = out.replace(
    /<script[^>]+src="\/static\/js\/([^"?]+)[^"]*"[^>]*><\/script>/gi,
    (full, name) => (KEEP.has(name) ? full : "")
  );
  return out;
}

export function resolvePageFile(urlPath) {
  const pages = path.join(config.webPublicDir, "scraped_site", "pages");
  let clean = (urlPath || "/").split("?")[0];
  if (!clean || clean === "/") clean = "/home";
  clean = clean.replace(/\/+$/, "") || "/home";
  const rel = clean.replace(/^\//, "");

  const candidates = [
    path.join(pages, `${rel}.html`),
    path.join(pages, rel, "index.html"),
    path.join(pages, "home.html"),
    path.join(pages, "index.html"),
    path.join(pages, "login.html"),
  ];
  if (
    /^game-?details\b/i.test(rel) ||
    /^casino\//i.test(rel) ||
    /^sports?\b/i.test(rel)
  ) {
    candidates.unshift(path.join(pages, "home.html"));
  }
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

export function loadSpaHtml(urlPath) {
  const key = urlPath || "/";
  if (shellCache.has(key)) return shellCache.get(key);
  const file = resolvePageFile(urlPath);
  if (!file) return null;
  let html = fs.readFileSync(file, "utf8");
  html = injectLocalScripts(html);
  html = brandTitle(html);
  shellCache.set(key, html);
  return html;
}

export function clearSpaCache() {
  shellCache.clear();
}
