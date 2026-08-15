import { config } from "../config.js";
import { apiResponse, decryptPayload, encryptPayload } from "../utils/crypto.js";
import { injectNanoSpoof } from "./nanoWs.js";

function firstBase(...keys) {
  for (const k of keys) {
    const v = (process.env[k] || "").trim().replace(/\/$/, "");
    if (v) return v;
  }
  return "";
}

/**
 * allpanel / Flask parity:
 * - :8799 = sports TV only (gettv, playg3-page, xfeed proxy)
 * - :8887 = sports data / mac
 * - :8888 = casino TV
 */
export function tvConfig() {
  const sportTvRelay =
    firstBase(
      "GETTV_RELAY_URL",
      "SPORT_TV_RELAY_URL",
      "PC_STREAM_RELAY_URL"
    ) ||
    // Prefer dedicated sports-TV pack when env points mac data relay by mistake.
    "http://127.0.0.1:8799";
  return {
    sportTvRelay,
    /** Mac data relay — fallback gettv only. */
    macRelay: config.macRelayUrl || "http://127.0.0.1:8887",
    casinoTvRelay:
      firstBase("CASINO_TV_RELAY_URL", "TV_JAR_URL") ||
      config.macRelayUrl ||
      "",
    liveUpstream: config.liveUpstreamUrl || "",
    egressIp: (process.env.TV_STREAM_EGRESS_IP || "").trim(),
  };
}

function clientIp(req) {
  const q = String(req.query?.ip || "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(q)) return q;
  const xf = req.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim();
  if (xf && /^\d+\.\d+\.\d+\.\d+$/.test(xf)) return xf;
  const ra = String(req.socket?.remoteAddress || "").replace(/^::ffff:/, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ra)) return ra;
  return tvConfig().egressIp || "";
}

function validClientIp(ip) {
  const s = String(ip || "").trim();
  if (!s || s === "null" || s === "undefined") return false;
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(s)) return false;
  if (s === "127.0.0.1" || s === "0.0.0.0") return false;
  return true;
}

/** AWS / loopback — never bind playg3 to these (Flask _is_usable_viewer_ip). */
function isUsableViewerIp(ip) {
  if (!validClientIp(ip)) return false;
  const s = String(ip);
  if (s.startsWith("13.232.") || s.startsWith("13.206.")) return false;
  return true;
}

async function postJson(url, body, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0",
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } catch (e) {
    return { ok: false, status: 0, json: null, text: "", err: e.message };
  } finally {
    clearTimeout(t);
  }
}

async function getText(url, timeoutMs = 12000, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: "text/html,*/*",
        "User-Agent": "Mozilla/5.0",
        Referer: "https://winjet247.com/",
        ...headers,
      },
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (e) {
    return { ok: false, status: 0, text: "", err: e.message };
  } finally {
    clearTimeout(t);
  }
}

function unwrapInner(json) {
  if (!json || typeof json !== "object") return null;
  if (typeof json.data === "string") {
    try {
      return decryptPayload(json.data);
    } catch {
      return null;
    }
  }
  return json;
}

async function relayHealthEgress(base) {
  if (!base) return "";
  try {
    const hit = await getText(`${base}/relay-health`, 3000);
    if (!hit.ok || !hit.text) return "";
    const meta = JSON.parse(hit.text);
    const eg = String(meta.egress_ip || "").trim();
    return validClientIp(eg) ? eg : "";
  } catch {
    return "";
  }
}

/**
 * Resolve IP for playg3 mint (allpanel: prefer :8799 egress, never AWS).
 */
async function resolveSportTvIp(req, preferred = "") {
  const cfg = tvConfig();
  if (isUsableViewerIp(preferred)) return preferred.trim();
  const fromRelay = await relayHealthEgress(cfg.sportTvRelay);
  if (fromRelay) return fromRelay;
  if (isUsableViewerIp(cfg.egressIp)) return cfg.egressIp;
  const cip = clientIp(req);
  if (isUsableViewerIp(cip)) return cip;
  return cfg.egressIp || cip || "";
}

/**
 * Instant gettv for SPA — always return /sport-stream so Live Match never sticks on "ip empty".
 * Real gettv+playg3 runs when the iframe loads.
 */
export function getGettvApiPayload(etid, gmid, ip, opts = {}) {
  const e = String(etid || "4");
  const g = String(gmid || "").trim();
  if (!g) {
    return {
      success: false,
      status: 400,
      msg: "No gmid",
      data: null,
    };
  }
  // Soft-warn only — still return stream URL (Flask serves sport-stream regardless).
  if (!validClientIp(ip)) {
    console.log(`[sport-tv] gettv no client ip yet etid=${e} gmid=${g}`);
  }
  // Virtual cricket product page — NanoPlayer (gtype cricketv), not playg3 waiting art.
  if (opts.virtualCricket) {
    return {
      success: true,
      status: 200,
      msg: "Success",
      data: { url: "/newmediaplayer/cricketv" },
    };
  }
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: { url: `/sport-stream/${e}/${g}` },
  };
}

export async function fetchGettv(etid, gmid, ip) {
  const cfg = tvConfig();
  const payload = {
    data: encryptPayload({
      gmid: String(gmid),
      ip: String(ip || ""),
      etid: Number(etid) || 4,
    }),
  };
  // Prefer sports-TV pack :8799, then mac :8887.
  const bases = [...new Set([cfg.sportTvRelay, cfg.macRelay, cfg.liveUpstream].filter(Boolean))];
  for (const base of bases) {
    const hit = await postJson(`${base}/api/front/gettv`, payload, 15000);
    const inner = unwrapInner(hit.json);
    if (!inner) continue;
    const st = inner.status;
    if (st != null && Number(st) !== 200 && st !== "200") continue;
    const data =
      inner.data && typeof inner.data === "object" ? inner.data : inner;
    const url = data?.url ? String(data.url) : "";
    if (url) {
      return { url, via: base, inner };
    }
  }
  return null;
}

/** Rewrite gettv encrypted response so SPA embeds /sport-stream/... */
export function rewriteGettvResponseBody(buf, etid, gmid) {
  try {
    const text = Buffer.isBuffer(buf) ? buf.toString("utf8") : String(buf || "");
    const outer = JSON.parse(text);
    const inner =
      typeof outer?.data === "string" ? decryptPayload(outer.data) : outer;
    if (!inner || typeof inner !== "object") return buf;
    const data =
      inner.data && typeof inner.data === "object" ? inner.data : null;
    if (!data?.url) return buf;
    const url = String(data.url);
    const e = etid || "4";
    let g = gmid || "";
    if (!g) {
      const m = url.match(/\/user\/(\d+)\//);
      if (m) g = m[1];
    }
    if (
      g &&
      (url.includes("playg3.") ||
        url.includes("livestream") ||
        /^https?:\/\//i.test(url))
    ) {
      data.url = `/sport-stream/${e}/${g}`;
      inner.data = data;
      return Buffer.from(JSON.stringify(apiResponse(inner)), "utf8");
    }
  } catch {
    /* ignore */
  }
  return buf;
}

function encodePlayg3Url(streamUrl) {
  try {
    const u = new URL(String(streamUrl || "").trim());
    u.pathname = u.pathname
      .split("/")
      .map((p) => encodeURIComponent(decodeURIComponent(p)))
      .join("/")
      .replace(/%2F/gi, "/");
    return u.toString();
  } catch {
    return String(streamUrl || "").replace(/ /g, "%20");
  }
}

function playg3IframeHtml(streamUrl) {
  const safe = encodePlayg3Url(streamUrl)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
  return `<!DOCTYPE html><html><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<title>Live TV</title>
<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000}
iframe{border:0;width:100%;height:100%;display:block}</style>
</head><body>
<iframe src="${safe}" allow="autoplay;fullscreen" allowfullscreen></iframe>
</body></html>`;
}

function waitingHtml(etid, gmid) {
  return `<!DOCTYPE html><html><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#000;display:flex;align-items:center;justify-content:center;height:100vh;font-family:system-ui,sans-serif}
.msg{color:#fff;text-align:center}.msg p{color:#888;font-size:13px;margin-top:8px}</style>
</head><body><div class="msg">Waiting for stream…<p>etid=${etid} gmid=${gmid}</p></div></body></html>`;
}

function rewriteSportHtml(html) {
  let out = String(html || "");
  // Point xfeed to same-origin proxy (playg3 Referer ACL — Flask parity).
  out = out.replace(
    /https?:\/\/play\.xfeed247\.live\//gi,
    "/xfeed-rts/"
  );
  out = out.replace(/(wss:\/\/[^"']*nanocosmos\.de[^"']*)/gi, (full) => {
    const b64 = Buffer.from(full, "utf8").toString("base64url");
    return `/nano-ws/stream?target=${b64}`;
  });
  return out;
}

function playg3PageUsable(html) {
  const h = String(html || "");
  const low = h.toLowerCase();
  if (!h) return false;
  if (low.includes("lock.jpg")) return false;
  return h.includes("artc://") || h.includes("hwSecret");
}

/** Mamaex / allpanel APSARA player — no /videoplayer/apsara/*.css dependency. */
function extractArtcUrl(playg3Html) {
  const m = String(playg3Html || "").match(/artc:\/\/[^\s"'<>]+/);
  if (!m) return "";
  return m[0]
    .replace(/&amp;/g, "&")
    .replace(/stonexch99\.com\/xfeed-rts/gi, "play.xfeed247.live")
    .replace(/stonexch99\.com\/xfeed-proxy/gi, "play.xfeed247.live");
}

function buildArtcPlayerHtml(playg3Html) {
  const artc = extractArtcUrl(playg3Html);
  if (!artc) return "";
  const licenseDomain = "play.xfeed247.live";
  const licenseKey =
    "MPtPIFYkvVe0Dcu06632ad3d75adb4ec7937ff7794805135a";
  const hook = `(function(){
  var FAKE='play.xfeed247.live';
  var REAL_ORIGIN=location.protocol+'//'+location.host;
  window.__STONE_ORIGIN=REAL_ORIGIN;
  try{
    var proto=Location.prototype;
    Object.defineProperty(proto,'hostname',{configurable:true,enumerable:true,get:function(){return FAKE;}});
    Object.defineProperty(proto,'host',{configurable:true,enumerable:true,get:function(){return FAKE;}});
  }catch(e){}
  function mapUrl(u){
    try{
      if(!u) return u;
      var s=String(u);
      if(s.indexOf('play.xfeed247.live')>=0){
        s=s.replace(/^https?:\\/\\/play\\.xfeed247\\.live/i, REAL_ORIGIN+'/xfeed-rts');
      }
      return s;
    }catch(e){ return u; }
  }
  if(window.fetch){
    var _f=window.fetch;
    window.fetch=function(input, init){
      if(typeof input==='string') input=mapUrl(input);
      else if(input && input.url){ try{ input=new Request(mapUrl(input.url), input);}catch(e){} }
      return _f.call(this, input, init);
    };
  }
  var XO=XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open=function(method, url){
    arguments[1]=mapUrl(url);
    return XO.apply(this, arguments);
  };
})();`;
  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Sport TV</title>
<script>${hook}</script>
<link rel="stylesheet" href="https://g.alicdn.com/apsara-media-box/imp-web-player/2.25.1/skins/default/aliplayer-min.css"/>
<script src="https://g.alicdn.com/apsara-media-box/imp-web-player/2.25.1/aliplayer-min.js"></script>
<style>
html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000}
#J_prismPlayer,.prism-player{
  position:absolute!important;inset:0!important;
  width:100%!important;height:100%!important;
  max-width:100%!important;max-height:100%!important;
  margin:0!important;padding:0!important;
  box-sizing:border-box!important;overflow:hidden!important;
}
.prism-player video,.prism-player canvas,.prism-player .prism-info-display{
  width:100%!important;height:100%!important;
  object-fit:contain!important;max-height:100%!important;
}
</style>
</head><body>
<div id="J_prismPlayer"></div>
<script>
new Aliplayer({
  license: { domain: ${JSON.stringify(licenseDomain)}, key: ${JSON.stringify(licenseKey)} },
  id: "J_prismPlayer",
  source: ${JSON.stringify(artc)},
  isLive: true,
  rtsFallback: false
}, function () { console.log("[sport-tv] apsara ready"); });
</script>
</body></html>`;
}

/** Fetch unlocked playg3 HTML via sports-TV pack :8799/playg3-page. */
async function fetchPlayg3Page(streamUrl) {
  const cfg = tvConfig();
  const safe = encodePlayg3Url(streamUrl);
  const bases = [...new Set([cfg.sportTvRelay, "http://127.0.0.1:8799"].filter(Boolean))];
  for (const base of bases) {
    const proxy = `${base}/playg3-page?url=${encodeURIComponent(safe)}`;
    const hit = await getText(proxy, 15000);
    if (hit.ok && playg3PageUsable(hit.text)) {
      console.log(`[sport-tv] playg3-page ok via=${base} len=${hit.text.length}`);
      return hit.text;
    }
    if (hit.text && hit.text.toLowerCase().includes("lock.jpg")) {
      console.log(`[sport-tv] playg3-page still locked via=${base}`);
    }
  }
  return "";
}

export async function serveSportStream(req, res) {
  const etid = String(req.params.etid || "4");
  const gmid = String(req.params.gmid || "");
  const preferred = String(req.query?.ip || "").trim();
  const ip = await resolveSportTvIp(req, preferred);
  console.log(`[sport-tv] stream etid=${etid} gmid=${gmid} ip=${ip || "-"}`);

  const hit = await fetchGettv(etid, gmid, ip);
  if (!hit?.url) {
    res.setHeader("Cache-Control", "no-store");
    return res.type("html").send(waitingHtml(etid, gmid));
  }

  const streamUrl = String(hit.url);
  if (
    streamUrl.includes("playg3.") ||
    streamUrl.includes("livestream11.com")
  ) {
    const page = await fetchPlayg3Page(streamUrl);
    if (page) {
      // Prefer self-contained Apsara player (Flask sport_artc_player) —
      // raw playg3 HTML needs /videoplayer/apsara/* which 404s on MERN.
      const artcHtml = buildArtcPlayerHtml(page);
      if (artcHtml) {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Sport-Tv", "apsara-artc");
        res.setHeader(
          "Content-Security-Policy",
          "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; frame-ancestors *"
        );
        return res.type("html").send(artcHtml);
      }
      // Fallback: rewritten playg3 HTML (needs /videoplayer assets).
      const html = rewriteSportHtml(page);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Sport-Tv", "playg3-page");
      res.setHeader(
        "Content-Security-Policy",
        "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; frame-ancestors *"
      );
      return res.type("html").send(html);
    }
  }

  const html = playg3IframeHtml(streamUrl);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Sport-Tv", hit.via || "gettv-iframe");
  res.setHeader(
    "Content-Security-Policy",
    "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; frame-ancestors *"
  );
  return res.type("html").send(html);
}

function xfeedSubpathAndQuery(req) {
  // Mount strips /xfeed-rts; req.url may still include ?query — never double it.
  const raw = String(req.url || req.originalUrl || "");
  const qIdx = raw.indexOf("?");
  let pathPart = (qIdx >= 0 ? raw.slice(0, qIdx) : raw).replace(/^\//, "");
  pathPart = pathPart
    .replace(/^(?:xfeed-rts|xfeed-proxy)\/?/i, "")
    .replace(/^\//, "");
  const qs = qIdx >= 0 ? raw.slice(qIdx) : "";
  return { sub: pathPart, qs };
}

function xfeedForwardBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return Buffer.from(req.body, "utf8");
  if (req.body && typeof req.body === "object" && Object.keys(req.body).length) {
    return Buffer.from(JSON.stringify(req.body), "utf8");
  }
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  return null;
}

/**
 * Proxy play.xfeed247.live via :8799 sport-stream-proxy (Flask parity).
 * Must forward POST body — Aliyun RTS signaling 404s without it.
 */
export async function proxyXfeedRts(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS,PUT,DELETE");
    res.setHeader(
      "Access-Control-Allow-Headers",
      req.headers["access-control-request-headers"] || "*"
    );
    res.setHeader("Access-Control-Max-Age", "86400");
    return res.status(204).end();
  }

  const { sub, qs } = xfeedSubpathAndQuery(req);
  if (!sub) {
    return res.status(400).type("text").send("missing xfeed path");
  }

  const method = req.method === "HEAD" ? "GET" : req.method;
  const body = method === "GET" || method === "HEAD" ? null : xfeedForwardBody(req);
  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
  const accept = req.headers.accept || "application/json, text/plain, */*";
  const contentType =
    req.headers["content-type"] ||
    "application/x-www-form-urlencoded; charset=UTF-8";

  const cfg = tvConfig();
  let relay = String(cfg.sportTvRelay || "http://127.0.0.1:8799").replace(
    /\/$/,
    ""
  );
  if (/:(8887|8787|8788)\b/.test(relay)) relay = "http://127.0.0.1:8799";

  const fullTarget = `https://play.xfeed247.live/${sub}${qs}`;
  const uParam = `u=${encodeURIComponent(fullTarget)}`;
  const playg3Headers = {
    "User-Agent": ua,
    Accept: accept,
    Origin: "https://playg3.livestream11.com",
    Referer: "https://playg3.livestream11.com/",
    ...(body ? { "Content-Type": contentType } : {}),
  };

  const attempts = [
    // Prefer ?u= so token/auth_key cannot be dropped by path/redirect bugs on relay.
    {
      label: "via8799-u",
      url: `${relay}/sport-stream-proxy/?${uParam}`,
      headers: playg3Headers,
    },
    {
      label: "via8799-live-u",
      url: `${relay}/live-proxy/?${uParam}`,
      headers: playg3Headers,
    },
    {
      label: "via8799-path",
      url: `${relay}/sport-stream-proxy/${sub}${qs}`,
      headers: playg3Headers,
    },
    {
      label: "direct-playg3",
      url: fullTarget,
      headers: playg3Headers,
    },
  ];

  let lastStatus = 502;
  let lastBuf = Buffer.from("xfeed proxy failed");
  let lastCt = "text/plain";
  let lastVia = "none";

  for (const attempt of attempts) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 45000);
      const upstream = await fetch(attempt.url, {
        method,
        signal: ctrl.signal,
        headers: attempt.headers,
        body: body && method !== "GET" && method !== "HEAD" ? body : undefined,
        redirect: "manual",
      });
      clearTimeout(t);
      const buf = Buffer.from(await upstream.arrayBuffer());
      lastStatus = upstream.status;
      lastBuf = buf;
      lastCt = upstream.headers.get("content-type") || "application/json";
      lastVia = attempt.label;
      console.log(
        `[xfeed-rts] ${method} ${sub.slice(0, 48)} -> ${lastStatus} via=${lastVia} (${buf.length}b body=${body ? body.length : 0})`
      );
      // Keep trying on ACL / missing-handler / query-stripped 404 pages.
      if (lastStatus === 403 || lastStatus === 404) continue;
      if (lastStatus >= 300 && lastStatus < 400) continue;
      break;
    } catch (e) {
      console.warn("[xfeed-rts]", attempt.label, e.message);
    }
  }

  res.status(lastStatus);
  res.type(lastCt);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("X-Xfeed-Proxy-Via", lastVia);
  return res.send(lastBuf);
}

/** Mount before express.json so RTS POST body stays raw. */
export function mountXfeedProxies(app) {
  const collect = (req, _res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
      return next();
    }
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      req.rawBody = Buffer.concat(chunks);
      req.body = req.rawBody;
      next();
    });
    req.on("error", next);
  };
  app.options(
    ["/xfeed-rts", "/xfeed-rts/*", "/xfeed-proxy", "/xfeed-proxy/*"],
    (req, res) => proxyXfeedRts(req, res)
  );
  app.use(["/xfeed-rts", "/xfeed-proxy"], collect, (req, res) =>
    proxyXfeedRts(req, res)
  );
}

async function casinoTvToken(gtype) {
  const g = String(gtype || "teen62").trim().toLowerCase();
  const cfg = tvConfig();
  const payload = { data: encryptPayload({ gtype: g, id: "tv" }) };
  const bases = [
    cfg.casinoTvRelay,
    config.macRelayUrl,
    cfg.liveUpstream,
  ].filter(Boolean);
  const paths = [
    `/api/front/casino/launchother?gtype=${encodeURIComponent(g)}`,
    "/api/front/casino/launchother",
    "/api/casino-tv/launch",
    `/api/front/casino/video-stream?gtype=${encodeURIComponent(g)}`,
  ];
  for (const base of bases) {
    for (const path of paths) {
      const url = `${base.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
      const hit = path.includes("video-stream")
        ? await getText(url).then(async (r) => {
            try {
              return { ok: r.ok, json: JSON.parse(r.text) };
            } catch {
              return { ok: false, json: null };
            }
          })
        : await postJson(url, payload, 8000);
      const inner = unwrapInner(hit?.json);
      if (!inner) continue;
      const data =
        inner.data && typeof inner.data === "object" ? inner.data : inner;
      const token = data?.token || data?.data?.token;
      if (token) return String(token);
    }
  }
  return "";
}

export async function casinoTvEgressIp(_req, res) {
  // Live casino newmediaplayer must NOT force PC egress into ?ip= (8888 kamalo → 403).
  // Virtual cricket still reads this; return "".
  return res
    .type("json")
    .send(JSON.stringify(apiResponse({ status: 200, data: { ip: "" } })));
}

export async function casinoTvLaunch(req, res) {
  let gtype = "";
  try {
    const { apiRequestData } = await import("../utils/crypto.js");
    const body = req.body || {};
    const reqData = apiRequestData(body);
    gtype = String(reqData.gtype || body.gtype || "")
      .trim()
      .toLowerCase();
  } catch {
    gtype = String(req.body?.gtype || "").trim().toLowerCase();
  }
  if (!gtype) {
    const ref = String(req.headers.referer || req.headers.referrer || "");
    const m = ref.match(/\/casino\/([^/?#]+)/i);
    if (m) gtype = m[1].toLowerCase();
  }
  if (!gtype) gtype = "teen62";
  const token = await casinoTvToken(gtype);
  if (token) {
    return res
      .type("json")
      .send(JSON.stringify(apiResponse({ status: 200, data: { token } })));
  }
  console.warn(`[casino-tv] token unavailable gtype=${gtype}`);
  return res
    .type("json")
    .send(
      JSON.stringify(
        apiResponse({
          status: 200,
          success: true,
          msg: "TV token unavailable",
          data: { token: "" },
        })
      )
    );
}

export async function casinoVideoStream(req, res) {
  const gtype = String(req.query.gtype || "teen62")
    .trim()
    .toLowerCase();
  if (gtype.startsWith("v")) {
    return res
      .status(404)
      .type("json")
      .send(
        JSON.stringify(
          apiResponse({ status: 404, msg: "virtual game has no live TV" })
        )
      );
  }
  const token = await casinoTvToken(gtype);
  if (!token) {
    return res
      .status(502)
      .type("json")
      .send(
        JSON.stringify(
          apiResponse({ status: 502, success: false, msg: "TV token unavailable" })
        )
      );
  }
  res.setHeader("Cache-Control", "no-store");
  return res.type("json").send(
    JSON.stringify(
      apiResponse({
        status: 200,
        data: {
          token,
          gtype,
          // No ?ip= — 8888 kamalo TV jar 403s when PC egress is forced.
          url: `/newmediaplayer/${gtype}/${token}`,
        },
      })
    )
  );
}

function isTvPlayerHtml(html) {
  const h = String(html || "").toLowerCase();
  return (
    h.includes("<html") &&
    (h.includes("nano") ||
      h.includes("jwplayer") ||
      h.includes("video") ||
      h.includes("iframe") ||
      h.includes("mediaplayer"))
  );
}

const BLACK_TV = `<!DOCTYPE html><html><body style="margin:0;background:#000;color:#666;font:14px system-ui;display:flex;align-items:center;justify-content:center;height:100vh">TV unavailable</body></html>`;

function buildMediaPlayerUrl(base, clean, query) {
  return `${base}${clean}${query ? `?${query}` : ""}`;
}

function rewriteTvHtml(html) {
  return html.replace(/(wss:\/\/[^"']*nanocosmos\.de[^"']*)/gi, (full) => {
    const b64 = Buffer.from(full, "utf8").toString("base64url");
    return `/nano-ws/stream?target=${b64}`;
  });
}

/**
 * 1ex99 casino_streaming._sanitize_bridge_player_html parity:
 * strip CF rocket/challenge, rewrite ecoassets player to /static/videoplayer/,
 * then inject nano Origin spoof + mute setup fix.
 */
export function sanitizeCasinoPlayerHtml(html) {
  let h = String(html || "");
  if (!h) return h;

  h = h.replace(/\stype="[a-f0-9]+-text\/javascript"/gi, ' type="text/javascript"');
  h = h.replace(/\sdata-cfsettings="[^"]*"/gi, "");
  h = h.replace(/<script[^>]*rocket-loader[^>]*><\/script>/gi, "");
  h = h.replace(/<script[^>]*cdn-cgi[^>]*>[\s\S]*?<\/script>/gi, "");
  h = h.replace(/\/cdn-cgi\/[^\s"']+/gi, "");
  h = h.replace(
    /<script[^>]*src=["'][^"']*challenge-platform[^"']*["'][^>]*>\s*<\/script>/gi,
    ""
  );
  h = h.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (s) => {
    const low = s.toLowerCase();
    if (
      low.includes("__cf$cv$params") ||
      low.includes("__cf$cv$params") ||
      low.includes("challenge-platform")
    ) {
      return "";
    }
    return s;
  });
  h = h.replace(
    /<script[^>]*src=["'][^"']*firebase[^"']*["'][^>]*>\s*<\/script>/gi,
    ""
  );
  h = h.replace(
    /<script[^>]*src=["'][^"']*(?:\/|^)sw\.js["'][^>]*>\s*<\/script>/gi,
    ""
  );

  for (const scheme of ["https", "http"]) {
    for (const ver of ["v105", "v104"]) {
      h = h.split(
        `${scheme}://versionobj.ecoassetsservice.com/${ver}/static/videoplayer/`
      ).join("/static/videoplayer/");
    }
  }

  h = rewriteTvHtml(h);
  h = injectNanoSpoof(h);
  return h;
}

function gtypeFromPath(clean) {
  const parts = clean.replace(/^\//, "").split("/");
  if (parts[0] === "newmediaplayer" || parts[0] === "mediaplayer") {
    return parts[1] || "";
  }
  return "";
}

export async function serveMediaPlayer(req, res) {
  let clean = String(req.originalUrl || req.url || "")
    .split("?")[0]
    .replace(/\/+/g, "/");
  const cfg = tvConfig();
  const bases = [cfg.casinoTvRelay, cfg.liveUpstream].filter(Boolean);

  // /newmediaplayer/teen62  → inject fresh token (SPA sometimes omits it)
  const parts = clean.replace(/^\//, "").split("/").filter(Boolean);
  if (
    (parts[0] === "newmediaplayer" || parts[0] === "mediaplayer") &&
    parts[1] &&
    !parts[2] &&
    !String(parts[1]).startsWith("v")
  ) {
    const tok = await casinoTvToken(parts[1]);
    if (tok) clean = `/${parts[0]}/${parts[1]}/${tok}`;
  }

  const isVirtual = /\/mediaplayer\/virtual\//i.test(clean);
  // Live casino: NEVER append ?ip= — 8888 returns 403 for PC egress IPs on kamalo tokens.
  // Virtual cricket: bind PC egress into path/query.
  const tryQueries = [];
  if (isVirtual) {
    let egress = "";
    try {
      const hit = await getText("http://127.0.0.1:8777/api/casino-tv/egress-ip", 4000);
      if (hit.ok) {
        const j = JSON.parse(hit.text);
        if (isUsableViewerIp(j?.ip)) egress = String(j.ip);
      }
    } catch {
      /* ignore */
    }
    if (!egress && isUsableViewerIp(cfg.egressIp)) egress = cfg.egressIp;
    if (egress) tryQueries.push(`ip=${encodeURIComponent(egress)}`);
  }
  tryQueries.push(""); // no ip (works for live casino)

  for (const base of bases) {
    for (const query of tryQueries) {
      const url = buildMediaPlayerUrl(base, clean, query);
      const hit = await getText(url, 15000);
      if (hit.ok && isTvPlayerHtml(hit.text)) {
        const html = sanitizeCasinoPlayerHtml(hit.text);
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Casino-Tv", base);
        return res.type("html").send(html);
      }

      if (hit.status === 451 || hit.status === 403) {
        const gtype = gtypeFromPath(clean);
        if (gtype && !gtype.startsWith("v")) {
          console.log(
            `[casino-tv] ${hit.status} stale/denied gtype=${gtype}, fetching fresh`
          );
          const freshToken = await casinoTvToken(gtype);
          if (freshToken) {
            const newClean = `/newmediaplayer/${gtype}/${freshToken}`;
            // Retry without ip first
            for (const q2 of isVirtual && tryQueries[0] ? tryQueries : [""]) {
              const retryUrl = buildMediaPlayerUrl(base, newClean, q2);
              const retry = await getText(retryUrl, 15000);
              if (retry.ok && isTvPlayerHtml(retry.text)) {
                const html = sanitizeCasinoPlayerHtml(retry.text);
                res.setHeader("Cache-Control", "no-store");
                res.setHeader("X-Casino-Tv", `${base}:fresh`);
                return res.type("html").send(html);
              }
            }
          }
        }
      }
    }
  }
  res.setHeader("Cache-Control", "no-store");
  return res.type("html").send(BLACK_TV);
}
