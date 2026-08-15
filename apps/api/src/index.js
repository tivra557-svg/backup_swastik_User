import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import compression from "compression";
import morgan from "morgan";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { config, assertProductionConfig } from "./config.js";
import { migrate, ping } from "./db/pool.js";
import { ensurePostgres, stopEmbeddedPostgres } from "./db/ensurePostgres.js";
import frontRouter from "./routes/front.js";
import supportChatRouter from "./routes/supportChat.js";
import { loadSpaHtml } from "./services/spa.js";
import {
  resolveCasinoIcon,
  resolveRaceIcon,
  resolveStaticFront,
  resolveVideoPlayer,
} from "./services/staticAssets.js";
import {
  startSettleSidecar,
  stopSettleSidecar,
  runSettleTickOnce,
  getLastSettleTick,
  marketsForSettle,
} from "./services/settleSidecar.js";
import {
  startSoftapiHttp,
  stopSoftapiHttp,
  handleSoftapiNotify,
  handleSoftapiSessionEnd,
  handleSoftapiWallet,
} from "./services/softapiFront.js";
import { proxyFeed } from "./services/oddsBridge.js";
import { decryptPayload, apiResponse } from "./utils/crypto.js";
import {
  casinoTvEgressIp,
  casinoTvLaunch,
  casinoVideoStream,
  mountXfeedProxies,
  serveMediaPlayer,
  serveSportStream,
} from "./services/mediaTv.js";
import {
  attachNanoWs,
  nanoHttpProxy,
  nanoWsHttpProbe,
} from "./services/nanoWs.js";
import { requireInternalSettleToken } from "./middleware/internalAuth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

if (config.trustProxy) {
  app.set("trust proxy", 1);
}

app.use(morgan(config.isProduction ? "combined" : "dev"));

function corsOriginDelegate(origin, cb) {
  const allowed = config.corsOrigins;
  if (!allowed.length) {
    // Dev: reflect request origin. Prod with empty list: same-origin only (no ACAO).
    if (config.isProduction) return cb(null, false);
    return cb(null, true);
  }
  if (!origin) return cb(null, true);
  if (allowed.includes(origin)) return cb(null, true);
  return cb(null, false);
}

app.use(
  cors({
    origin: corsOriginDelegate,
    credentials: true,
  })
);
app.use(cookieParser());
// Soft pages: gzip/deflate JS/CSS/HTML/JSON (images already binary-compressed)
app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers["x-no-compression"]) return false;
      return compression.filter(req, res);
    },
  })
);
// APIs never cached by browser/CDN
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

/** xfeed RTS signaling — raw body before express.json (Aliyun POST). */
mountXfeedProxies(app);

app.use(express.json({ limit: "4mb" }));
app.use(express.urlencoded({ extended: true }));

/** Client IP for statement/audit (same-origin — avoids ipify CORS / VPS egress IP). */
app.get("/mock/ipify", (req, res) => {
  const xf = String(req.headers["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  const ip =
    xf ||
    (config.trustProxy && req.ip ? String(req.ip) : "") ||
    req.socket?.remoteAddress ||
    "";
  res.setHeader("Cache-Control", "no-store");
  res.json({ ip: String(ip).replace(/^::ffff:/, "") });
});

app.get("/api/health", async (_req, res) => {
  let dbOk = false;
  try {
    dbOk = await ping();
  } catch {
    dbOk = false;
  }
  const tick = getLastSettleTick();
  res.json({
    ok: true,
    brand: config.brandName,
    env: config.nodeEnv,
    db: "postgresql",
    dbOk,
    demoLogin: config.demoLoginEnabled,
    settleTokenRequired: Boolean(
      config.requireSettleToken || config.internalSettleToken
    ),
    settleTokenConfigured: Boolean(config.internalSettleToken),
    embeddedPgAllowed: config.allowEmbeddedPostgres,
    corsOrigins: config.corsOrigins,
    cookieSecure: config.cookieSecure,
    settleSidecar: process.env.SETTLE_SIDECAR !== "0",
    lastSettleTick: tick || null,
    racingSettle: process.env.RACING_SETTLE !== "0",
    webPublic: config.webPublicDir,
  });
});

/** Support chat — plain JSON (not CryptoJS envelope). Mount before front catch-all. */
app.use("/api/front/support-chat", supportChatRouter);

/** SoftAPI GGR notify (plain OK) + session-end — public HTTPS callback. */
app.options(["/api/softapi/notify", "/api/softapi/session-end", "/api/softapi/wallet"], (_req, res) =>
  res.status(204).end()
);
app.all("/api/softapi/notify", express.json({ limit: "2mb" }), async (req, res) => {
  const body =
    req.body && typeof req.body === "object" && Object.keys(req.body).length
      ? req.body
      : {};
  const out = await handleSoftapiNotify(body);
  res.status(out.status || 200).type("text").send(out.text || "OK");
});
app.post("/api/softapi/session-end", express.json({ limit: "64kb" }), async (req, res) => {
  let token = "";
  const authH = String(req.headers.authorization || "");
  if (/^bearer\s+/i.test(authH)) token = authH.slice(7).trim();
  if (!token) token = String(req.cookies?.auth_token || req.cookies?.g_token || "");
  const inner = await handleSoftapiSessionEnd(token);
  const http = inner.status === 401 ? 401 : 200;
  return res.status(http).type("json").send(JSON.stringify(apiResponse(inner)));
});
app.post("/api/softapi/wallet", express.json({ limit: "32kb" }), async (req, res) => {
  let token = "";
  const authH = String(req.headers.authorization || "");
  if (/^bearer\s+/i.test(authH)) token = authH.slice(7).trim();
  if (!token) token = String(req.cookies?.auth_token || req.cookies?.g_token || "");
  const inner = await handleSoftapiWallet(token);
  const http = inner.status === 401 ? 401 : 200;
  return res.status(http).type("json").send(JSON.stringify(apiResponse(inner)));
});

/** Login API aliases (same handlers as /api/front/login + demo-login). */
app.use("/api/login", (req, res, next) => {
  req.url = "/login" + (req.url === "/" ? "" : req.url);
  return frontRouter(req, res, next);
});
app.use("/api/demo-login", (req, res, next) => {
  req.url = "/demo-login" + (req.url === "/" ? "" : req.url);
  return frontRouter(req, res, next);
});

app.use("/api/front", frontRouter);

/** Internal settle helpers for Python sidecar (token when configured). */
app.use("/api/internal/settle", requireInternalSettleToken);

app.get("/api/internal/settle/health", async (_req, res) => {
  const { sidecarRoot } = await import("./services/settleSidecar.js");
  let racing = null;
  try {
    const { getLastRacingTick } = await import(
      "./services/racing/racingWorker.js"
    );
    racing = getLastRacingTick();
  } catch {
    /* ignore */
  }
  res.json({
    ok: true,
    lastTick: getLastSettleTick(),
    racingTick: racing,
    sidecarRoot: sidecarRoot(),
  });
});

app.post("/api/internal/settle/tick", async (_req, res) => {
  const result = await runSettleTickOnce();
  res.json({ ok: result.code === 0, ...result });
});

app.post("/api/internal/settle/racing-tick", async (_req, res) => {
  try {
    const { runRacingSettleOnce } = await import(
      "./services/racing/racingWorker.js"
    );
    const result = await runRacingSettleOnce();
    res.json({ ok: !result.err, ...result });
  } catch (e) {
    res.status(500).json({ ok: false, err: e.message });
  }
});
app.get("/api/internal/settle/markets", async (req, res) => {
  const etid = String(req.query.etid || "4");
  const gmid = String(req.query.gmid || "");
  if (!gmid) return res.status(400).json({ ok: false, msg: "gmid required" });
  const markets = await marketsForSettle(etid, gmid);
  res.json({ ok: true, markets });
});
app.get("/api/internal/settle/scorecard", async (req, res) => {
  const etid = String(req.query.etid || "4");
  const gmid = String(req.query.gmid || "");
  if (!gmid) return res.status(400).json({ ok: false, msg: "gmid required" });
  try {
    const { spawnSync } = await import("child_process");
    const { resolvePythonBin, sidecarRoot } = await import(
      "./services/settleSidecar.js"
    );

    // Virtual competition → dimclscore (same as game-details header).
    // Non-virtual sports keep the Aug-8 winjet/gamedetail path unchanged.
    let isVirtual = String(req.query.virtual || "") === "1";
    try {
      const subGd = `gamedetailPrivate?etid=${encodeURIComponent(etid)}&gmid=${encodeURIComponent(gmid)}`;
      const proxiedGd = await proxyFeed(subGd, { method: "POST", body: {} });
      if (proxiedGd?.body?.length) {
        const outerGd = JSON.parse(proxiedGd.body.toString("utf8"));
        const innerGd =
          typeof outerGd?.data === "string"
            ? decryptPayload(outerGd.data)
            : outerGd;
        const dataGd = innerGd?.data ?? innerGd;
        const row = Array.isArray(dataGd) ? dataGd[0] : dataGd;
        const cname = String(row?.cname || "");
        const ename = String(row?.ename || "");
        if (/\bvirtual\b/i.test(cname) || /\bvirtual\b/i.test(ename)) {
          isVirtual = true;
        }
      }
    } catch {
      /* ignore virtual detect */
    }
    // Disk board fallback (finished virtual matches may drop from live gamedetail).
    if (!isVirtual) {
      try {
        const { getSportBoard } = await import("./services/sportsSettle.js");
        const markets = getSportBoard(gmid, etid) || [];
        const row = Array.isArray(markets) ? markets[0] : null;
        const cname = String(row?.cname || "");
        const ename = String(row?.ename || "");
        if (/\bvirtual\b/i.test(cname) || /\bvirtual\b/i.test(ename)) {
          isVirtual = true;
        }
      } catch {
        /* ignore */
      }
    }

    if (isVirtual) {
      const pyV = resolvePythonBin();
      const rootV = sidecarRoot();
      const scriptV =
        "import json,sys\n" +
        `sys.path.insert(0, ${JSON.stringify(rootV)})\n` +
        "from dimcl_scorecard import fetch_dimcl_scorecard\n" +
        "sc=fetch_dimcl_scorecard(sys.argv[1])\n" +
        "if isinstance(sc,dict) and sc:\n" +
        '  print(json.dumps({"ok":True,"scorecard":sc,"via":"dimcl_virtual"}))\n' +
        "else:\n" +
        '  print(json.dumps({"ok":False,"msg":"no dimcl scorecard"}))\n';
      const dimcl = spawnSync(pyV, ["-c", scriptV, gmid], {
        encoding: "utf8",
        timeout: 15000,
        cwd: rootV,
        env: {
          ...process.env,
          HTTP_PROXY: "",
          HTTPS_PROXY: "",
          http_proxy: "",
          https_proxy: "",
        },
      });
      if (dimcl.status === 0 && dimcl.stdout) {
        try {
          const parsed = JSON.parse(
            String(dimcl.stdout).trim().split("\n").pop()
          );
          if (
            parsed?.ok &&
            parsed.scorecard &&
            typeof parsed.scorecard === "object" &&
            !Array.isArray(parsed.scorecard)
          ) {
            return res.json(parsed);
          }
        } catch {
          /* fall through */
        }
      }
    }

    // Prefer Python winjet WSS scorecard (spnmessage/scores) — same as Aug 8 settle.
    const py =
      process.env.PYTHON ||
      (process.platform === "win32" ? "python" : "python3");
    const script = `
import json,sys
from pathlib import Path
gmid=sys.argv[1]
for d in [
  Path("/var/www/winjet247/ADMIN NEW/admin-backend-extras-v2/scrape"),
  Path("/var/www/winjet247/STAFF/admin-backend-extras-v2/scrape"),
]:
  if d.is_dir():
    sys.path.insert(0,str(d))
    try:
      from scorecard import fetch_scorecard
      sc=fetch_scorecard(gmid)
      if isinstance(sc,dict) and sc:
        print(json.dumps({"ok":True,"scorecard":sc,"via":"wss"}))
        raise SystemExit(0)
    except SystemExit: raise
    except Exception: pass
print(json.dumps({"ok":False,"msg":"no wss scorecard"}))
`;
    const wss = spawnSync(py, ["-c", script, gmid], {
      encoding: "utf8",
      timeout: 12000,
      env: { ...process.env, HTTP_PROXY: "", HTTPS_PROXY: "", http_proxy: "", https_proxy: "" },
    });
    if (wss.status === 0 && wss.stdout) {
      try {
        const parsed = JSON.parse(String(wss.stdout).trim().split("\n").pop());
        if (parsed?.ok && parsed.scorecard && typeof parsed.scorecard === "object" && !Array.isArray(parsed.scorecard)) {
          return res.json(parsed);
        }
      } catch {
        /* fall through */
      }
    }

    const sub = `gamedetailPrivate?etid=${encodeURIComponent(etid)}&gmid=${encodeURIComponent(gmid)}`;
    const proxied = await proxyFeed(sub, { method: "POST", body: {} });
    if (proxied?.body?.length) {
      const outer = JSON.parse(proxied.body.toString("utf8"));
      const inner =
        typeof outer?.data === "string" ? decryptPayload(outer.data) : outer;
      const data = inner?.data ?? inner;
      // Never treat gamedetail header list[] as a scorecard (broke auto-settle ticks).
      let scorecard =
        data?.scorecard ||
        (data?.scard && typeof data.scard === "object" ? data.scard : null);
      if (Array.isArray(scorecard)) scorecard = null;
      if (scorecard && typeof scorecard === "object" && !Array.isArray(scorecard)) {
        return res.json({
          ok: true,
          scorecard,
          via: proxied.via,
        });
      }
    }
  } catch (e) {
    return res.json({ ok: false, msg: e.message });
  }
  res.json({ ok: false, msg: "no scorecard" });
});

/** Dedicated support chat page (not SPA shell). */
app.get(["/support", "/support/"], (req, res) => {
  const candidates = [
    path.join(config.webPublicDir, "scraped_site", "local", "support.html"),
    path.join(config.webPublicDir, "support.html"),
  ];
  for (const fp of candidates) {
    if (fs.existsSync(fp)) {
      return res.type("html").send(fs.readFileSync(fp, "utf8"));
    }
  }
  res.status(404).send("support page missing");
});

/** Sport / casino TV (Flask / allpanel parity paths). */
app.get(
  ["/sport-stream/:etid/:gmid", "/sport-tv/:etid/:gmid"],
  (req, res) => serveSportStream(req, res)
);
app.get(
  [
    "/sport-stream/:etid/:gmid/:extra",
    "/sport-tv/:etid/:gmid/:extra",
  ],
  (req, res) => serveSportStream(req, res)
);
/** Apsara / nplayer assets — CDN fallback when raw playg3 HTML is used. */
app.get(
  ["/videoplayer/*", "/static/videoplayer/*"],
  async (req, res) => {
    try {
      const raw = String(req.path || "");
      const sub = raw
        .replace(/^\/static\/videoplayer\/?/i, "")
        .replace(/^\/videoplayer\/?/i, "");
      const hit = await resolveVideoPlayer(sub);
      if (!hit?.buf) return res.status(404).type("text").send("Not found");
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.type(hit.mime).send(hit.buf);
    } catch (e) {
      console.error("[videoplayer]", e.message);
      return res.status(404).type("text").send("Not found");
    }
  }
);
app.use(["/newmediaplayer", "/mediaplayer"], (req, res) => {
  // Restore full path for upstream proxy (mount strips prefix)
  const mount = req.baseUrl || "";
  const rest = req.url === "/" ? "" : req.url;
  req.url = mount + (rest.startsWith("/") ? rest : `/${rest}`);
  return serveMediaPlayer(req, res);
});
app.options("/api/casino-tv/egress-ip", (_req, res) => res.status(204).end());
app.get("/api/casino-tv/egress-ip", (req, res) => casinoTvEgressIp(req, res));
app.options("/api/casino-tv/launch", (_req, res) => res.status(204).end());
app.post("/api/casino-tv/launch", (req, res) => casinoTvLaunch(req, res));
app.options("/api/front/casino/video-stream", (_req, res) =>
  res.status(204).end()
);
app.get("/api/front/casino/video-stream", (req, res) =>
  casinoVideoStream(req, res)
);

/** Nano WS + HTTP Origin-spoof (JWT domain → Origin/Referer). */
app.get("/nano-ws/stream", nanoWsHttpProbe);
app.use("/nano-proxy", (req, res) => {
  const sub = String(req.url || "")
    .replace(/^\//, "")
    .split("?")[0];
  req.params = { 0: sub };
  return nanoHttpProxy(req, res);
});

const pub = config.webPublicDir;
const localRoot = path.join(pub, "scraped_site", "local");

/** Long cache only for image-like assets; JS/CSS/HTML stay fresh. */
function isImagePath(p) {
  return /\.(png|jpe?g|gif|webp|svg|ico|avif|bmp|woff2?|ttf|eot)(\?|$)/i.test(
    String(p || "")
  );
}

const noStoreStatic = {
  etag: false,
  lastModified: false,
  setHeaders(res, filePath) {
    if (isImagePath(filePath)) {
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    } else {
      res.setHeader("Cache-Control", "no-store");
    }
  },
};

app.get("/static/js/spa-main-bundle.js", (req, res, next) => {
  const file = path.join(pub, "static", "js", "spa-main-bundle.js");
  if (!fs.existsSync(file)) return next();
  // Versioned via ?v=ASSET_BUST in HTML — safe to cache on mobile.
  res.setHeader("Cache-Control", "public, max-age=2592000, immutable");
  return res.sendFile(file);
});
app.use("/static/js", express.static(path.join(pub, "static", "js"), noStoreStatic));
app.use(
  "/static/common",
  express.static(path.join(pub, "static", "common"), noStoreStatic)
);
// SPA loads /common/wel-banner/<file> — serve from the same tree as static/common
app.use(
  "/common",
  express.static(path.join(pub, "static", "common"), {
    ...noStoreStatic,
    fallthrough: true,
  })
);
app.use(
  "/common",
  express.static(path.join(localRoot, "common"), noStoreStatic)
);
app.use("/assets", express.static(path.join(pub, "assets"), noStoreStatic));
app.use(
  "/static/theme",
  express.static(path.join(pub, "static", "theme"), noStoreStatic)
);

/** Webpack chunks + theme assets — local first, then CDN cache (Flask parity). */
app.use("/static/front", async (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const sub = String(req.path || "").replace(/^\/+/, "");
  if (!sub) return next();
  try {
    const hit = await resolveStaticFront(sub);
    if (!hit) return res.status(404).type("text").send("Not found");
    if (isImagePath(sub) || String(hit.mime || "").startsWith("image/")) {
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    } else {
      res.setHeader("Cache-Control", "no-store");
    }
    return res.type(hit.mime).send(hit.buf);
  } catch (e) {
    console.error("[static/front]", e.message);
    return res.status(404).type("text").send("Not found");
  }
});

/** Casino icons — local scraped tree + CDN fallback. */
app.use(
  ["/static/casino_icons", "/static/casino-icons", "/casino_icons", "/casino-icons"],
  async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const sub = String(req.path || "").replace(/^\/+/, "");
    if (!sub) return next();
    try {
      const hit = await resolveCasinoIcon(sub);
      if (!hit) return res.status(404).type("text").send("Not found");
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      return res.type(hit.mime).send(hit.buf);
    } catch (e) {
      console.error("[casino_icons]", e.message);
      return res.status(404).type("text").send("Not found");
    }
  }
);

app.use("/static", express.static(path.join(pub, "static"), noStoreStatic));
app.use(
  "/icons",
  express.static(path.join(localRoot, "icons"), {
    etag: false,
    setHeaders(res) {
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    },
  })
);
/** Race icons — local scraped tree + CDN fallback (same pattern as casino icons). */
app.use("/race_icons", async (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const sub = String(req.path || "").replace(/^\/+/, "");
  if (!sub) return next();
  try {
    const hit = await resolveRaceIcon(sub);
    if (!hit) return res.status(404).type("text").send("Not found");
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    return res.type(hit.mime).send(hit.buf);
  } catch (e) {
    console.error("[race_icons]", e.message);
    return res.status(404).type("text").send("Not found");
  }
});
app.use(
  "/common",
  express.static(path.join(localRoot, "common"), noStoreStatic)
);
app.use(
  "/scraped-asset",
  express.static(path.join(pub, "scraped_site"), noStoreStatic)
);

const SW_STUB =
  "// local stub\nself.addEventListener('install',()=>self.skipWaiting());\n";
app.get(["/firebase-messaging-sw.js", "/sw.js"], (_req, res) => {
  res.type("application/javascript").send(SW_STUB);
});
app.get("/cdn-cgi/challenge-platform/scripts/jsd/main.js", (_req, res) => {
  res.type("application/javascript").send("// cf stub\n");
});
app.use("/cdn-cgi/scripts", (_req, res) => {
  res.type("application/javascript").send("// cf stub\n");
});

app.get("/favicon.ico", (_req, res) => {
  const candidates = [
    path.join(localRoot, "icons", "images", "01_logo.png"),
    path.join(pub, "static", "front", "img", "fav-icons", "fav-icon.png"),
    path.join(pub, "static", "favicon.ico"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return res.sendFile(c);
  }
  return res.status(204).end();
});

app.get(["/login", "/login/"], (_req, res) => {
  const html = loadSpaHtml("/login");
  if (!html) return res.status(404).send("login.html missing");
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(html);
});

app.all(["/admin", "/admin/*", "/staff", "/staff/*", "/api/admin", "/api/admin/*"], (_req, res) => {
  res.status(404).type("text").send("Not found");
});

/** Never serve SPA HTML for missing static/asset URLs (breaks webpack chunks). */
function looksLikeAsset(urlPath) {
  return /\.(js|mjs|css|map|png|jpe?g|gif|webp|svg|woff2?|ttf|eot|ico|json|mp4|webm|wasm)(\?|$)/i.test(
    urlPath
  );
}

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  if (looksLikeAsset(req.path)) {
    return res.status(404).type("text").send("Not found");
  }
  const html = loadSpaHtml(req.path);
  if (!html) return res.status(404).send("SPA shell not found");
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(html);
});

async function main() {
  assertProductionConfig();
  if (!fs.existsSync(pub)) {
    console.error("[boot] WEB_PUBLIC_DIR missing:", pub);
    process.exit(1);
  }
  console.log(
    "[boot] env",
    config.nodeEnv,
    "postgresql",
    config.databaseUrl.replace(/:[^:@/]+@/, ":***@")
  );
  await ensurePostgres();
  if (process.env.SKIP_MIGRATE === "1") {
    console.log("[boot] SKIP_MIGRATE=1 — database schema untouched");
  } else {
    await migrate();
  }
  const ok = await ping();
  console.log("[boot] db ok", ok);

  if (config.seedTestUser) {
    try {
      const { query } = await import("./db/pool.js");
      const { hashPassword } = await import("./utils/password.js");
      const exists = await query(
        `SELECT id FROM users WHERE lower(uname)='test001' LIMIT 1`
      );
      if (!exists.rows.length) {
        await query(
          `INSERT INTO users (
             uname, password_hash, balance, exposure, is_demo_user, status,
             currency_code, rules_accepted, credit_reference, exposure_limit
           ) VALUES ('TEST001', $1, 10000, 0, FALSE, 'active', 'INR', TRUE, 10000, 0)`,
          [await hashPassword("Test@123")]
        );
        console.log("[boot] seeded TEST001 / Test@123");
      }
    } catch (e) {
      console.warn("[boot] seed skip", e.message);
    }
  } else {
    console.log("[boot] TEST001 auto-seed disabled (production)");
  }

  const server = app.listen(config.port, "0.0.0.0", () => {
    console.log(
      `[wsgi] winjet-mern express+postgres port=${config.port} public=${pub}`
    );
    // Sports auto-settle sidecar (cricket/football/tennis/TT) — default ON unless SETTLE_SIDECAR=0
    if (process.env.SETTLE_SIDECAR !== "0") {
      startSettleSidecar();
    } else {
      console.log("[settle-sidecar] idle (SETTLE_SIDECAR=0)");
    }
    // SoftAPI GGR international (slots / crash / live CS) — default ON unless SOFTAPI=0
    if (process.env.SOFTAPI !== "0") {
      setTimeout(() => startSoftapiHttp(), 800);
    } else {
      console.log("[softapi] idle (SOFTAPI=0)");
    }
    import("./services/casinoSettle.js")
      .then(({ startCasinoSettleWorker }) => startCasinoSettleWorker())
      .catch((e) => console.warn("[casino-settle] start failed", e.message));
    // Horse + Greyhound auto-settle (mama Node — does not touch admin/staff)
    import("./services/racing/racingWorker.js")
      .then(({ startRacingSettleWorker }) => startRacingSettleWorker())
      .catch((e) => console.warn("[racing-worker] start failed", e.message));
    // Warm highlight + home feeds immediately after boot — no delay for live match data.
    import("./services/oddsBridge.js")
      .then(({ seedHomeFeedCacheFromScrape, warmHomeFeeds }) => {
        seedHomeFeedCacheFromScrape();
        // Warm immediately — highlights are live data, no reason to wait.
        warmHomeFeeds().catch(() => {});
        // Keep home caches hot so tablist/highlight never wait on mac (~1–2s).
        setInterval(() => {
          warmHomeFeeds().catch(() => {});
        }, 15000);
      })
      .catch(() => {});
    // Warm casino-list feeds — delayed so boot does not compete with first page load.
    setTimeout(() => {
      import("./services/oddsBridge.js")
        .then(({ proxyFeed }) => {
          proxyFeed("casino/alllist", { method: "POST", body: {} }).catch(
            () => {}
          );
          proxyFeed("casino/tablelist", {
            method: "POST",
            body: { gmid: 35, ismob: 0 },
          }).catch(() => {});
        })
        .catch(() => {});
    }, 15000);
  });
  attachNanoWs(server);

  const shutdown = async () => {
    stopSettleSidecar();
    stopSoftapiHttp();
    try {
      const { stopCasinoSettleWorker } = await import("./services/casinoSettle.js");
      stopCasinoSettleWorker();
    } catch {
      /* ignore */
    }
    server.close();
    await stopEmbeddedPostgres();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[boot] fatal", err.message || err);
  console.error(
    "Set DATABASE_URL in apps/api/.env (e.g. postgresql://postgres:postgres@127.0.0.1:5432/winjet247)"
  );
  process.exit(1);
});
