/**
 * Nanocosmos Origin-spoof bridge (Flask nano-ws / nano-proxy parity).
 *
 * Browser → same-origin /nano-ws/stream?target=<b64 wss>
 *        → upstream wss://*.nanocosmos.de with Origin/Referer from JWT domain.
 * Browser fetch → /nano-proxy/<host>/… with same Origin spoof.
 */

import { WebSocketServer, WebSocket } from "ws";

const DEFAULT_ORIGIN =
  process.env.NANO_PROXY_ORIGIN || "https://allpanelexch9.co";
const DEFAULT_REFERER =
  process.env.NANO_PROXY_REFERER || `${DEFAULT_ORIGIN.replace(/\/$/, "")}/`;
/** Client location spoof — must match nanocosmos JWT `domain` (1ex99 parity). */
const SPOOF_HOST =
  process.env.NANO_SPOOF_HOST ||
  (() => {
    try {
      return new URL(DEFAULT_ORIGIN).hostname || "allpanelexch9.co";
    } catch {
      return "allpanelexch9.co";
    }
  })();

export function nanoOriginFromTarget(targetUrl) {
  try {
    const u = new URL(targetUrl);
    const jwt = u.searchParams.get("jwtoken") || "";
    if (!jwt || jwt.split(".").length < 3) {
      return { origin: DEFAULT_ORIGIN, referer: DEFAULT_REFERER };
    }
    const payload = jwt.split(".")[1];
    const pad = "=".repeat((4 - (payload.length % 4)) % 4);
    const claims = JSON.parse(
      Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64").toString(
        "utf8"
      )
    );
    const domain = String(claims.domain || "")
      .trim()
      .toLowerCase();
    if (domain && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
      const origin = `https://${domain}`;
      return { origin, referer: `${origin}/` };
    }
  } catch {
    /* fall through */
  }
  return { origin: DEFAULT_ORIGIN, referer: DEFAULT_REFERER };
}

export function decodeNanoTarget(raw) {
  const text = decodeURIComponent(String(raw || "").trim());
  if (!text) throw new Error("missing target");
  const pad = "=".repeat((4 - (text.length % 4)) % 4);
  let url;
  try {
    url = Buffer.from(
      text.replace(/-/g, "+").replace(/_/g, "/") + pad,
      "base64"
    ).toString("utf8");
  } catch (e) {
    throw new Error(`bad target: ${e.message}`);
  }
  url = String(url || "").trim();
  if (!url.startsWith("ws://") && !url.startsWith("wss://")) {
    throw new Error("invalid target scheme");
  }
  let host = "";
  try {
    host = new URL(url).hostname || "";
  } catch {
    throw new Error("invalid target url");
  }
  if (!host.includes("nanocosmos.de") && !host.includes("livestream")) {
    throw new Error(`host not allowed: ${host}`);
  }
  return url;
}

/** Bootstrap + Origin spoof + mute/setup fix — parity with 1ex99 casino_streaming sanitize. */
export function nanoOriginSpoofHtml() {
  const F = SPOOF_HOST;
  const FO = `https://${F}`;
  const bootstrap =
    `<meta http-equiv="Permissions-Policy" content="unload=*">` +
    `<script>(function(){try{var _ae=window.addEventListener;` +
    `window.addEventListener=function(t,f,o){if(t==="unload"||t==="beforeunload")return;` +
    `_ae.call(this,t,f,o);};}catch(e){}` +
    `function n(){try{window.dispatchEvent(new Event("resize"));}catch(e){}}` +
    `window.addEventListener("load",function(){n();` +
    `[800,2000,4000].forEach(function(ms){setTimeout(n,ms);});` +
    `});})();</script>`;
  const nanoSpoof =
    `<script>(function(){` +
    `var F=${JSON.stringify(F)},FO=${JSON.stringify(FO)},P='/nano-proxy/';` +
    // protocol is already "https:" — use '//' not '://' (1ex99 parity)
    `var _rh=location.host,_rp=location.protocol,_ro=_rp+'//'+_rh;` +
    `var WS='/nano-ws/stream?target=';` +
    `try{var _loc=window.location,_path=_loc.pathname+_loc.search+_loc.hash;` +
    `Object.defineProperty(window,'location',{get:function(){return{` +
    `hostname:F,host:F,origin:FO,href:FO+_path,pathname:_loc.pathname,search:_loc.search,hash:_loc.hash,` +
    `protocol:'https:',port:'',assign:function(u){return _loc.assign(u);},` +
    `replace:function(u){return _loc.replace(u);},reload:function(){return _loc.reload();},` +
    `toString:function(){return FO+_path;}};},configurable:true});}catch(e){}` +
    `function R(u){if(typeof u!=='string')return u;` +
    `if(u.indexOf('nanocosmos.de')<0)return u;` +
    `try{return (_rp==='https:'?'wss':'ws')+'://'+_rh+WS+encodeURIComponent(btoa(u));}` +
    `catch(e){return u;}}` +
    `function Purl(u){if(typeof u!=='string')return u;` +
    `var m=u.match(/^https?:\\/\\/([a-z0-9.-]+\\.nanocosmos\\.de)(\\/.*)?$/i);` +
    `return m?(_ro+P+m[1]+(m[2]||'/')):u;}` +
    `var W=window.WebSocket;` +
    `window.WebSocket=function(u,p){return new W(R(u),p)};` +
    `window.WebSocket.prototype=W.prototype;` +
    `window.WebSocket.CONNECTING=W.CONNECTING;` +
    `window.WebSocket.OPEN=W.OPEN;` +
    `window.WebSocket.CLOSING=W.CLOSING;` +
    `window.WebSocket.CLOSED=W.CLOSED;` +
    `var Fc=window.fetch;if(Fc){window.fetch=function(i,o){` +
    `var u=typeof i==='string'?i:(i&&i.url)||'';` +
    `var nu=Purl(u);` +
    `if(nu!==u){i=typeof i==='string'?nu:new Request(nu,i);}` +
    `return Fc.call(this,i,o);};}` +
    `var XO=XMLHttpRequest.prototype.open;` +
    `XMLHttpRequest.prototype.open=function(m,u){` +
    `try{if(typeof u==='string'){u=Purl(u);} }catch(e){}` +
    `return XO.apply(this,arguments);};` +
    `})();</script>`;
  return (
    bootstrap +
    `<meta name="nano-origin-spoof" content="1">` +
    nanoSpoof
  );
}

/**
 * Mute/unmute before setup() throws in NanoPlayer.
 * Player page deletes window.NanoPlayer right after load — wrap must run
 * immediately (and via setter trap) before that delete, not only on a timer.
 */
export function nanoPlayerSetupFixHtml() {
  return (
    `<meta name="nano-player-setup-fix" content="1">` +
    `<script>(function(){` +
    `if(window.__tvMuteFixBoot)return;window.__tvMuteFixBoot=1;` +
    `var ready=false,pending=[];` +
    `function flush(){var q=pending.slice();pending=[];` +
    `q.forEach(function(x){try{var fn=x[0]&&x[0][x[1]];` +
    `if(typeof fn==='function')fn.apply(x[0],x[2]);}catch(e){}});}` +
    `function wrapProto(P){if(!P||!P.prototype||P.prototype.__tvMuteFix)return;` +
    `P.prototype.__tvMuteFix=1;` +
    `var om=P.prototype.mute,os=P.prototype.setup,ou=P.prototype.unmute;` +
    `P.prototype.mute=function(){` +
    `if(!ready){pending.push([this,'mute',Array.prototype.slice.call(arguments)]);return this;}` +
    `try{return typeof om==='function'?om.apply(this,arguments):this;}catch(e){return this;}};` +
    `P.prototype.unmute=function(){` +
    `if(!ready){pending.push([this,'unmute',Array.prototype.slice.call(arguments)]);return this;}` +
    `try{return typeof ou==='function'?ou.apply(this,arguments):this;}catch(e){return this;}};` +
    `if(typeof os==='function'){P.prototype.setup=function(){` +
    `var r;try{r=os.apply(this,arguments);}catch(e){ready=true;flush();throw e;}` +
    `function done(){ready=true;flush();}` +
    `if(r&&typeof r.then==='function'){` +
    `return r.then(function(v){done();return v;},function(e){done();throw e;});}` +
    `done();return r;};}` +
    `}` +
    `function scan(){` +
    `try{if(window.NanoPlayer)wrapProto(window.NanoPlayer);}catch(e){}` +
    `for(var k in window){try{var v=window[k];` +
    `if(typeof v==='function'&&v.prototype&&` +
    `(typeof v.prototype.mute==='function'||typeof v.prototype.setup==='function'))` +
    `wrapProto(v);}catch(e){}}` +
    `}` +
    `try{` +
    `var _np;Object.defineProperty(window,'NanoPlayer',{configurable:true,enumerable:true,` +
    `get:function(){return _np;},` +
    `set:function(v){_np=v;try{wrapProto(v);}catch(e){}}});` +
    `}catch(e){}` +
    `scan();` +
    `var t=setInterval(scan,20);` +
    `setTimeout(function(){clearInterval(t);},20000);` +
    `})();</script>`
  );
}

export function injectNanoSpoof(html) {
  let h = String(html || "");
  if (!h) return h;
  if (!/nano-origin-spoof/i.test(h)) {
    const spoof = nanoOriginSpoofHtml();
    if (/<head[^>]*>/i.test(h)) {
      h = h.replace(/<head[^>]*>/i, (m) => `${m}${spoof}`);
    } else {
      h = spoof + h;
    }
  }
  if (
    /newplayer/i.test(h) &&
    !/nano-player-setup-fix/i.test(h)
  ) {
    const setup = nanoPlayerSetupFixHtml();
    if (/<script[^>]*newplayer[^>]*>/i.test(h)) {
      // Trap BEFORE newplayer assigns NanoPlayer; rescan AFTER it loads.
      h = h.replace(
        /(<script[^>]*newplayer[^>]*(?:\s*><\/script>)?)/i,
        (m) => `${setup}${m}${setup}`
      );
    } else if (/<\/head>/i.test(h)) {
      h = h.replace(/<\/head>/i, `${setup}</head>`);
    } else {
      h += setup;
    }
  }
  return h;
}

function pipeSockets(client, upstream) {
  const forward = (from, to) => {
    from.on("message", (data, isBinary) => {
      if (to.readyState === WebSocket.OPEN) {
        to.send(data, { binary: isBinary });
      }
    });
    from.on("close", () => {
      try {
        to.close();
      } catch {
        /* ignore */
      }
    });
    from.on("error", () => {
      try {
        to.close();
      } catch {
        /* ignore */
      }
    });
  };
  forward(client, upstream);
  forward(upstream, client);
}

/**
 * Attach upgrade handler for /nano-ws/stream (Origin-spoof relay).
 */
export function attachNanoWs(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    let pathname = "";
    try {
      pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
    } catch {
      return;
    }
    if (pathname !== "/nano-ws/stream") return;

    let targetUrl;
    try {
      const q = new URL(req.url || "/", "http://127.0.0.1").searchParams;
      targetUrl = decodeNanoTarget(q.get("target") || "");
    } catch (e) {
      socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      socket.destroy();
      console.warn("[nano-ws] bad target", e.message);
      return;
    }

    const { origin, referer } = nanoOriginFromTarget(targetUrl);
    wss.handleUpgrade(req, socket, head, (client) => {
      const upstream = new WebSocket(targetUrl, {
        headers: {
          Origin: origin,
          Referer: referer,
          "User-Agent":
            req.headers["user-agent"] ||
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124",
        },
        handshakeTimeout: 25000,
        maxPayload: 4 * 1024 * 1024,
      });
      upstream.on("open", () => {
        console.log(
          `[nano-ws] relay OK origin=${origin} -> ${targetUrl.slice(0, 90)}...`
        );
        pipeSockets(client, upstream);
      });
      upstream.on("error", (err) => {
        console.warn("[nano-ws] upstream fail", err.message);
        try {
          client.close(1011, "upstream failed");
        } catch {
          /* ignore */
        }
      });
      client.on("error", () => {
        try {
          upstream.close();
        } catch {
          /* ignore */
        }
      });
    });
  });

  console.log("[boot] nano-ws Origin-spoof bridge attached");
}

/** Express: GET probe when Upgrade header missing. */
export function nanoWsHttpProbe(req, res) {
  if ((req.headers.upgrade || "").toLowerCase() === "websocket") {
    return res.status(426).type("text").send("Upgrade Required");
  }
  const target = String(req.query.target || "").trim();
  if (!target) {
    return res.status(400).type("text").send("missing target");
  }
  try {
    decodeNanoTarget(target);
  } catch (e) {
    return res.status(400).type("text").send(String(e.message || e));
  }
  return res
    .status(400)
    .type("text")
    .send("expected websocket Upgrade to nanocosmos target");
}

/** Same-origin HTTP proxy to *.nanocosmos.de with JWT Origin spoof. */
export async function nanoHttpProxy(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "*");
    return res.status(204).end();
  }

  const sub = String(req.params[0] || req.params.subpath || "").replace(
    /^\/+/,
    ""
  );
  const parts = sub.split("/");
  const host = String(parts[0] || "")
    .toLowerCase()
    .trim();
  const rest = parts.slice(1).join("/");
  if (!host.endsWith(".nanocosmos.de") && !host.includes("nanocosmos.de")) {
    return res.status(403).type("text").send("forbidden");
  }
  if (!/^[a-z0-9.-]+$/.test(host)) {
    return res.status(403).type("text").send("forbidden");
  }

  const pathPart = rest ? `/${rest}` : "/";
  const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  const url = `https://${host}${pathPart}${qs}`;
  const { origin, referer } = nanoOriginFromTarget(url);

  const headers = {
    "User-Agent":
      req.headers["user-agent"] ||
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    Origin: origin,
    Referer: referer,
    Accept: req.headers.accept || "*/*",
  };
  if (req.headers["content-type"]) {
    headers["Content-Type"] = req.headers["content-type"];
  }

  try {
    const init = { method: req.method, headers };
    if (req.method === "POST" || req.method === "PUT") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      init.body = Buffer.concat(chunks);
    }
    const upstream = await fetch(url, init);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.status(upstream.status);
    res.setHeader(
      "Content-Type",
      upstream.headers.get("content-type") || "application/octet-stream"
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.send(buf);
  } catch (e) {
    console.warn("[nano-proxy]", host, e.message);
    return res.status(502).type("text").send(`nano-proxy error: ${e.message}`);
  }
}
