import { Router } from "express";
import { config } from "../config.js";
import { apiRequestData, apiResponse } from "../utils/crypto.js";
import {
  getDemoUser,
  loginUser,
  revokeToken,
  getUserByToken,
  isDemoAccount,
  DEMO_PLACE_BLOCK_MSG,
  sessionKickReason,
  peekSession,
} from "../services/auth.js";
import {
  getCurrentBets,
  getMarketAnalysis,
  placeBet,
  userdataPayload,
} from "../services/bets.js";
import { placeCasinoBet } from "../services/casinoBets.js";
import {
  getCasinoBook,
  getFancyBook,
  getUserbook,
} from "../services/books.js";
import {
  getAccountStatement,
  getAccstatePopup,
  getTpCasinoSoda,
} from "../services/statement.js";
import {
  fetchGameBoard,
  fetchHighlight,
  proxyFeed,
  stubFrontPayload,
  normalizeCasinoListBody,
  ensureGamedetailOuter,
  ensureGamedetailHeaderBody,
} from "../services/oddsBridge.js";
import { handleStakeButtonApi } from "../services/stakeButtons.js";
import { passwordUpdate, getActivity, logActivity } from "../services/account.js";
import { casinoTvLaunch, casinoVideoStream, getGettvApiPayload } from "../services/mediaTv.js";
import { query } from "../db/pool.js";
import { handleSoftapiFront, isSoftapiFrontName } from "../services/softapiFront.js";

const router = Router();

function clientIp(req) {
  if (config.trustProxy && req.ip) return String(req.ip);
  return (
    req.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    ""
  );
}

/** /cricketv (iscc 1), /tp-virtual-cricket (2), /virtual-cricket (4) — scrape TV on. */
function virtualCricketIsccFromReq(req) {
  const ref = String(req.headers.referer || req.headers.referrer || "");
  if (/\/cricketv\//i.test(ref)) return 1;
  if (/\/tp-virtual-cricket\//i.test(ref)) return 2;
  if (/\/virtual-cricket\//i.test(ref)) return 4;
  return 0;
}

function applyVirtualCricketDetail(outer, req) {
  const iscc = virtualCricketIsccFromReq(req);
  if (!iscc || !outer || typeof outer !== "object") return outer;
  if (!Array.isArray(outer.data) || !outer.data[0]) return outer;
  return {
    ...outer,
    data: [{ ...outer.data[0], iscc, tv: true }],
  };
}

function collectAuthTokens(req) {
  const seen = new Set();
  const out = [];
  const push = (raw) => {
    let t = String(raw || "").trim();
    if (!t) return;
    if (/^bearer\s+/i.test(t)) t = t.slice(7).trim();
    // Duplicate setRequestHeader merges: "tokA, Bearer tokB"
    for (const part of t.split(",")) {
      let p = part.trim();
      if (/^bearer\s+/i.test(p)) p = p.slice(7).trim();
      if (p && !seen.has(p)) {
        seen.add(p);
        out.push(p);
      }
    }
  };
  push(req.headers.authorization || "");
  push(req.cookies?.g_token);
  push(req.cookies?.auth_token);
  push(req.cookies?.token);
  push(req.body?.token);
  try {
    const data = apiRequestData(req.body || {});
    push(data?.token);
  } catch {
    /* ignore */
  }
  return out;
}

/** Real user tok_ wins over leftover Demo dst_ on the same request. */
function orderAuthTokens(tokens) {
  const real = [];
  const other = [];
  const demo = [];
  for (const t of tokens) {
    if (String(t).indexOf("tok_") === 0) real.push(t);
    else if (String(t).indexOf("dst_") === 0 || t === "local-demo-token") demo.push(t);
    else other.push(t);
  }
  return real.concat(other, demo);
}

function tokenFromRequest(req) {
  return orderAuthTokens(collectAuthTokens(req))[0] || "";
}

/** Validate any of Bearer / cookie / body tokens (merged Authorization safe). */
async function resolveAuth(req) {
  for (const tok of orderAuthTokens(collectAuthTokens(req))) {
    const auth = await getUserByToken(tok);
    if (auth) return auth;
  }
  return null;
}

function authCookie(token) {
  const parts = [
    `auth_token=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=604800",
  ];
  if (config.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

function clearAuthCookie() {
  const parts = [
    "auth_token=",
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (config.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

function localAuthCookie(on) {
  const parts = [
    on ? "local_auth=1" : "local_auth=0",
    "Path=/",
    "SameSite=Lax",
    on ? "Max-Age=604800" : "Max-Age=0",
  ];
  if (config.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

function sendApi(res, inner, httpStatus = 200, extraHeaders = []) {
  for (const h of extraHeaders) res.append("Set-Cookie", h);
  return res
    .status(httpStatus)
    .type("json")
    .send(JSON.stringify(apiResponse(inner)));
}

function subpathFromReq(req) {
  const raw = (req.url || "").replace(/^\//, "");
  return raw;
}

function apiName(sub) {
  return String(sub || "")
    .split("?")[0]
    .replace(/^\/+/, "");
}

router.use((req, res, next) => {
  if (req.method === "OPTIONS") return res.status(204).end();
  return next();
});

/** Public WhatsApp float config (plain JSON — not CryptoJS envelope). */
async function supportWhatsappPublicData() {
  const data = { enabled: false, number: "", prefill: "", email: "" };
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS site_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    const { rows } = await query(
      `SELECT key, value FROM site_settings
       WHERE key LIKE 'support_whatsapp_%' OR key = 'support_gmail_email'`
    );
    const map = Object.create(null);
    for (const r of rows || []) {
      map[String(r.key)] = String(r.value ?? "");
    }
    const enabled = map.support_whatsapp_enabled === "1";
    const number = String(map.support_whatsapp_number || "").replace(/\D+/g, "");
    const prefill = map.support_whatsapp_prefill || "";
    const email = (
      map.support_gmail_email ||
      process.env.SUPPORT_GMAIL ||
      ""
    ).trim();
    if (enabled && (number.length >= 8 || email.includes("@"))) {
      return {
        enabled: true,
        number: number.length >= 8 ? number : "",
        prefill,
        email,
      };
    }
  } catch (e) {
    console.warn("[support-whatsapp]", e.message || e);
  }
  return data;
}

router.get("/support-whatsapp", async (_req, res) => {
  const data = await supportWhatsappPublicData();
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).type("json").json({ status: 200, data });
});

router.post("/demo-login", async (req, res) => {
  try {
    if (!config.demoLoginEnabled) {
      return sendApi(res, { status: 403, msg: "Demo login disabled" }, 403);
    }
    const data = apiRequestData(req.body || {});
    // Optional: client may send id/demoId — SoftAPI still gets numeric users.id from DB.
    const demoHint = String(
      data.id || data.demoId || data.uname || data.username || "demo"
    ).trim();
    const user = await getDemoUser({
      ip: clientIp(req),
      ua: req.headers["user-agent"] || "",
      demoHint,
    });
    if (!user) {
      return sendApi(res, { status: 400, msg: "No demo user in database" }, 400);
    }
    user.isDemoUser = true;
    user.loginType = "demo";
    if (user.balanceData) user.balanceData.isDemoUser = true;
    const headers = [];
    if (user.token) {
      headers.push(authCookie(user.token));
      headers.push(localAuthCookie(true));
    }
    return sendApi(res, { status: 200, data: user }, 200, headers);
  } catch (e) {
    console.error("[demo-login]", e);
    return sendApi(res, { status: 500, msg: "Server error" }, 500);
  }
});

router.post("/login", async (req, res) => {
  try {
    const data = apiRequestData(req.body || {});
    // User login only — never demo. Prefer username/uname; numeric id allowed.
    const username = String(
      data.username || data.uname || data.id || data.userId || data.uid || ""
    ).trim();
    const password = data.password || data.pass || data.pwd || "";
    if (!username || !password) {
      return sendApi(res, { status: 401, msg: "Password is wrong" }, 200);
    }
    // Block accidental demo credentials on user-login endpoint.
    if (String(username).toLowerCase() === "demo") {
      return sendApi(
        res,
        { status: 401, msg: "Use Demo Login for demo account" },
        200
      );
    }
    const user = await loginUser(username, String(password), {
      ip: clientIp(req),
      ua: req.headers["user-agent"] || "",
    });
    if (!user) {
      return sendApi(res, { status: 401, msg: "Password is wrong" }, 200);
    }
    // Hard guarantee: /login never returns a demo session.
    if (user.isDemoUser || user.loginType === "demo") {
      return sendApi(res, { status: 401, msg: "Password is wrong" }, 200);
    }
    user.isDemoUser = false;
    user.loginType = "user";
    if (user.balanceData) user.balanceData.isDemoUser = false;
    const headers = [];
    if (user.token) {
      headers.push(authCookie(user.token));
      headers.push(localAuthCookie(true));
    }
    try {
      const auth = await getUserByToken(user.token);
      if (auth) await logActivity(auth.user.id, "login", "password", clientIp(req));
    } catch {
      /* ignore */
    }
    return sendApi(res, { status: 200, data: user }, 200, headers);
  } catch (e) {
    console.error("[login]", e);
    return sendApi(res, { status: 500, msg: "Server error" }, 500);
  }
});

router.post("/userdata", async (req, res) => {
  const auth = await resolveAuth(req);
  if (!auth?.user) {
    const reason = await sessionKickReason(
      tokenFromRequest(req)
    );
    if (!reason) {
      for (const tok of collectAuthTokens(req)) {
        const r = await sessionKickReason(tok);
        if (r) {
          return sendApi(
            res,
            { status: 401, msg: "Please Login", reason: r },
            401
          );
        }
      }
    }
    if (reason === "another_device") {
      return sendApi(
        res,
        { status: 401, msg: "Please Login", reason: "another_device" },
        401
      );
    }
    return sendApi(res, { status: 401, msg: "Please Login" }, 401);
  }
  const user = await userdataPayload(auth.token);
  if (!user) {
    return sendApi(res, { status: 401, msg: "Please Login" }, 401);
  }
  return sendApi(res, { status: 200, data: user });
});

router.post("/sessionping", async (req, res) => {
  for (const tok of orderAuthTokens(collectAuthTokens(req))) {
    const peek = await peekSession(tok);
    if (peek) {
      return sendApi(res, { status: 200, msg: "ok", data: { ok: 1 } });
    }
  }
  let reason = null;
  for (const tok of collectAuthTokens(req)) {
    reason = await sessionKickReason(tok);
    if (reason) break;
  }
  if (reason === "another_device") {
    return sendApi(
      res,
      { status: 401, msg: "Please Login", reason: "another_device" },
      401
    );
  }
  return sendApi(res, { status: 401, msg: "Please Login" }, 401);
});

router.post(["/logout", "/signout"], async (req, res) => {
  await revokeToken(tokenFromRequest(req));
  return sendApi(
    res,
    { status: 200, msg: "Success" },
    200,
    [clearAuthCookie(), localAuthCookie(false)]
  );
});

router.post(["/casino/check", "/casino/checkvip"], (_req, res) => {
  return sendApi(res, { status: 200, data: { vs: 1 } });
});

router.post("/casino/launchother", async (req, res) => {
  const data = apiRequestData(req.body || {});
  const id = String(data.id || req.body?.id || "tv").toLowerCase();
  if (id === "tv") {
    return casinoTvLaunch(req, res);
  }
  const proxied = await proxyFeed("casino/launchother", {
    method: req.method,
    body: req.body,
    headers: req.headers,
  });
  if (proxied) {
    res.status(proxied.status);
    res.type(proxied.contentType);
    return res.send(proxied.body);
  }
  return sendApi(res, stubFrontPayload("casino/launchother"));
});

/** Fresh casino TV token + player URL (must be before front catch-all stub). */
router.get("/casino/video-stream", (req, res) => casinoVideoStream(req, res));
router.options("/casino/video-stream", (_req, res) => res.status(204).end());

router.post(
  ["/buttonlist", "/buttonlistcs", "/buttonupdate", "/buttonupdatecs"],
  async (req, res) => {
    const name = apiName(req.path.replace(/^\//, ""));
    const inner = await handleStakeButtonApi(
      name,
      tokenFromRequest(req),
      apiRequestData(req.body || {})
    );
    const http = inner.status === 401 ? 401 : 200;
    return sendApi(res, inner, http);
  }
);

router.post("/passwordupdate", async (req, res) => {
  const inner = await passwordUpdate(
    tokenFromRequest(req),
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post(["/activity", "/ipdetail"], async (req, res) => {
  const inner = await getActivity(
    tokenFromRequest(req),
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post("/checkserver", (_req, res) => {
  // SPA demo gate: status must be the string "success" with top-level hosting/proxy.
  // (Numeric 200 / nested data → toast "You are not authorised to access this feature.")
  return sendApi(res, {
    status: "success",
    hosting: false,
    proxy: false,
    msg: "ok",
  });
});

/** gettv — instant /sport-stream URL; mac relay runs only in iframe (not page load). */
router.post("/gettv", (req, res) => {
  const data = apiRequestData(req.body || {});
  const etid = String(data.etid || req.query.etid || "4");
  const gmid = String(data.gmid || data.gameId || req.query.gmid || "");
  let ip = String(data.ip || data.IP || "").trim();
  if (!ip && config.trustProxy) {
    const xf = req.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim();
    if (xf && /^\d+\.\d+\.\d+\.\d+$/.test(xf)) ip = xf;
  }
  const ref = String(req.headers.referer || req.headers.referrer || "");
  const gtype = String(data.gtype || data.gType || "").toLowerCase();
  const iscc = Number(data.iscc || 0);
  const virtualCricket =
    /\/(cricketv|virtual-cricket|tp-virtual-cricket)\//i.test(ref) ||
    /cricketv/.test(gtype) ||
    iscc === 1 ||
    iscc === 2 ||
    iscc === 4;
  return sendApi(res, getGettvApiPayload(etid, gmid, ip, { virtualCricket }));
});

/** Local welcome banner — never proxy mac (remote filenames 404 here). */
function sendWelcomeBanner(res, plain) {
  return import("../services/welcomeBanner.js")
    .then(({ getWelcomeBannerPayload }) => {
      const payload = getWelcomeBannerPayload();
      if (plain) {
        return res.status(200).type("json").send(JSON.stringify(payload));
      }
      return sendApi(res, payload);
    })
    .catch((e) => {
      console.warn("[welcomebanners]", e.message || e);
      const fail = {
        success: false,
        status: 300,
        msg: "No banner",
        data: { welcome_banner: "" },
      };
      if (plain) return res.status(200).type("json").send(JSON.stringify(fail));
      return sendApi(res, fail);
    });
}

router.post("/welcomebanners", (_req, res) => sendWelcomeBanner(res, false));
/** Plain JSON for banner-fix.js (no CryptoJS needed). */
router.get("/welcomebanners", (_req, res) => sendWelcomeBanner(res, true));

/** IN with Places (CBTF) game-detail popup — plain JSON for client script. */
function sendCbtfBanner(res, plain) {
  return import("../services/cbtfBanner.js")
    .then(({ getCbtfBannerPayload }) => {
      const payload = getCbtfBannerPayload();
      if (plain) {
        return res.status(200).type("json").send(JSON.stringify(payload));
      }
      return sendApi(res, payload);
    })
    .catch((e) => {
      console.warn("[cbtfinplacesbanner]", e.message || e);
      const fail = {
        success: false,
        status: 300,
        msg: "No banner",
        data: { cbtf_banner: "" },
      };
      if (plain) return res.status(200).type("json").send(JSON.stringify(fail));
      return sendApi(res, fail);
    });
}

router.post("/cbtfinplacesbanner", (_req, res) => sendCbtfBanner(res, false));
router.get("/cbtfinplacesbanner", (_req, res) => sendCbtfBanner(res, true));

router.post(["/currentbets", "/currentBets"], async (req, res) => {
  const inner = await getCurrentBets(
    tokenFromRequest(req),
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post(["/marketanalysis", "/marketAnalysis"], async (req, res) => {
  const inner = await getMarketAnalysis(
    tokenFromRequest(req),
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post(["/placebet", "/placeBet", "/sports/placebet"], async (req, res) => {
  const auth = await resolveAuth(req);
  const inner = await placeBet(
    auth?.token || "",
    apiRequestData(req.body || {}),
    { ip: clientIp(req) }
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post(["/placebetcasino", "/repeatplacebet"], async (req, res) => {
  const name = apiName(req.path.replace(/^\//, ""));
  if (name === "repeatplacebet") {
    // Same as placebetcasino for SPA repeat chip
  }
  const auth = await resolveAuth(req);
  const inner = await placeCasinoBet(
    auth?.token || "",
    apiRequestData(req.body || {}),
    { ip: clientIp(req) }
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post("/deleteplacebet", (_req, res) => {
  return sendApi(res, {
    success: false,
    status: 400,
    msg: "Bet Not Confirm.",
    data: null,
  });
});

router.post("/userbook", async (req, res) => {
  const auth = await resolveAuth(req);
  const inner = await getUserbook(
    auth?.token || "",
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post(["/casino/book", "/vcasino/book"], async (req, res) => {
  const auth = await resolveAuth(req);
  const inner = await getCasinoBook(
    auth?.token || "",
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post(
  ["/fancybookdata", "/fancybookpopup", "/fancy3bookdata"],
  async (req, res) => {
    const name = apiName(req.path.replace(/^\//, ""));
    const auth = await resolveAuth(req);
    const inner = await getFancyBook(
      auth?.token || "",
      apiRequestData(req.body || {}),
      name
    );
    const http = inner.status === 401 ? 401 : 200;
    return sendApi(res, inner, http);
  }
);

router.post("/accountstatement", async (req, res) => {
  const auth = await resolveAuth(req);
  const inner = await getAccountStatement(
    auth?.token || "",
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post("/accstatepopup", async (req, res) => {
  const auth = await resolveAuth(req);
  const inner = await getAccstatePopup(
    auth?.token || "",
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

/** SoftAPI / third-party Result popup — local DB only (never upstream feed). */
router.post("/tpcasinosoda", async (req, res) => {
  const auth = await resolveAuth(req);
  const inner = await getTpCasinoSoda(
    auth?.token || "",
    apiRequestData(req.body || {})
  );
  const http = inner.status === 401 ? 401 : 200;
  return sendApi(res, inner, http);
});

router.post(
  ["/highlighthomePrivate", "/highlighthome"],
  async (req, res) => {
    const data = apiRequestData(req.body || {});
    const etid = String(data.etid || req.query.etid || "4");
    const hl = await fetchHighlight(etid);
    if (hl?.body) {
      console.log(`[highlight] feed=${hl.feed} age=${hl.ageMs}ms etid=${etid}`);
      if (etid === "10") {
        try {
          const { mergeCbtfIntoHighlightInner } = await import(
            "../services/racing/cbtfHr.js"
          );
          const merged = mergeCbtfIntoHighlightInner(hl.body);
          return sendApi(res, merged);
        } catch {
          /* fall through */
        }
      }
      return sendApi(res, hl.body);
    }
    const sub = `highlighthomePrivate?etid=${encodeURIComponent(etid)}`;
    const proxied = await proxyFeed(sub, {
      method: "POST",
      body: req.body,
      headers: req.headers,
    });
    if (proxied) {
      console.log(`[highlight] via=${proxied.via} etid=${etid}`);
      let body = proxied.body;
      if (etid === "10") {
        try {
          const { mergeHighlightBodyAsync } = await import(
            "../services/racing/cbtfHr.js"
          );
          body = await mergeHighlightBodyAsync(body, etid);
        } catch {
          /* ignore */
        }
      }
      res.status(proxied.status);
      res.type(proxied.contentType);
      return res.send(body);
    }
    return sendApi(res, stubFrontPayload("highlighthomePrivate"));
  }
);

router.post(
  [
    "/gamedataPrivate",
    "/gamedata",
    "/gamedetailPrivate",
    "/gamedetail",
  ],
  async (req, res) => {
    const name = apiName(req.path.replace(/^\//, ""));
    const data = apiRequestData(req.body || {});
    const etid = String(data.etid || req.query.etid || "4");
    const gmid = String(data.gmid || req.query.gmid || "");
    const kind = name.includes("detail") ? "detail" : "game";
    // CBTF IN synthetic gmids — never proxy stone
    if (gmid) {
      try {
        const cbtf = await import("../services/racing/cbtfHr.js");
        if (cbtf.isCbtfGmid(gmid)) {
          try {
            cbtf.touchPriorityGmid?.(gmid);
          } catch {
            /* ignore */
          }
          const inner = name.includes("detail")
            ? cbtf.buildCbtfGamedetail(gmid)
            : cbtf.buildCbtfGamedata(gmid, { liveStatus: true });
          if (inner) {
            if (name.includes("gamedata") && Array.isArray(inner.data)) {
              const { storeSportBoard } = await import(
                "../services/sportsSettle.js"
              );
              storeSportBoard(gmid, 10, inner.data);
              // Immediate Mama settle when CBTF WINNER lands (don't wait for worker)
              setImmediate(() => {
                cbtf.settleCbtfGmid(gmid).catch(() => {});
              });
            }
            return sendApi(res, inner);
          }
        }
      } catch {
        /* continue to stone */
      }
    }
    if (gmid) {
      // Warm nested HR/GH highlight so gamedetail header gets country > track.
      if (
        name.includes("detail") &&
        (etid === "10" || etid === "65")
      ) {
        try {
          await fetchHighlight(etid);
        } catch {
          /* ignore */
        }
      }
      const board = await fetchGameBoard(kind, etid, gmid);
      const boardMarkets = Array.isArray(board?.body?.data)
        ? board.body.data
        : null;
      const emptyGamedata =
        Boolean(name.includes("gamedata")) &&
        !(boardMarkets && boardMarkets.length);
      if (board?.body && !emptyGamedata) {
        console.log(
          `[${name}] odds feed=${board.feed} gmid=${gmid} etid=${etid}`
        );
        try {
          const markets = Array.isArray(board.body.data)
            ? board.body.data
            : null;
          if (markets && name.includes("gamedata")) {
            const { processGamedataMarkets, storeSportBoard } = await import(
              "../services/sportsSettle.js"
            );
            const { patchSportsGamedataPayload } = await import(
              "../services/sportMarketSuspend.js"
            );
            // Belt: oddsBridge already suspends; ensure placebet board matches SPA.
            const suspended = patchSportsGamedataPayload(
              { status: 200, data: markets },
              etid
            );
            const outMarkets = Array.isArray(suspended?.data)
              ? suspended.data
              : markets;
            storeSportBoard(gmid, etid, outMarkets);
            board.body = { ...board.body, data: outMarkets };
            setImmediate(() => {
              processGamedataMarkets(outMarkets, { gmid, etid }).catch(() => {});
            });
          }
        } catch {
          /* ignore */
        }
        const body =
          kind === "detail"
            ? applyVirtualCricketDetail(
                ensureGamedetailOuter(board.body, etid, gmid),
                req
              )
            : board.body;
        return sendApi(res, body);
      }
      if (kind === "detail" && virtualCricketIsccFromReq(req)) {
        const seed = applyVirtualCricketDetail(
          {
            success: true,
            status: 200,
            msg: "Success",
            data: [
              {
                gmid: Number(gmid) || gmid,
                etid: Number(etid) || etid,
                ename: "",
                tv: true,
                iplay: true,
                gtype: "match",
                iscc: virtualCricketIsccFromReq(req),
              },
            ],
          },
          req
        );
        return sendApi(res, seed);
      }
    }
    const sub =
      (gmid
        ? `${name}?etid=${encodeURIComponent(etid)}&gmid=${encodeURIComponent(gmid)}`
        : subpathFromReq(req)) || name;
    const proxied = await proxyFeed(sub, {
      method: req.method,
      body: req.body,
      headers: req.headers,
    });
    if (proxied) {
      console.log(`[${name}] via=${proxied.via} gmid=${gmid}`);
      let body = proxied.body;
      if (kind === "detail" && gmid) {
        body = ensureGamedetailHeaderBody(body, etid, gmid);
      }
      res.status(proxied.status);
      res.type(proxied.contentType);
      return res.send(body);
    }
    return sendApi(res, stubFrontPayload(name));
  }
);

/** Catch-all: SoftAPI GGR casino (when configured) → feed proxy → SPA-safe stubs. */
router.use(async (req, res) => {
  const sub = subpathFromReq(req);
  const name = apiName(sub);

  if (
    name === "highlighthomePrivate" ||
    name === "highlighthome" ||
    name.startsWith("highlighthome") ||
    name === "get_highlight_open_data"
  ) {
    const data = apiRequestData(req.body || {});
    const etid = String(data.etid || req.query.etid || "4");
    const hl = await fetchHighlight(etid);
    if (hl?.body) return sendApi(res, hl.body);
  }

  if (
    /placebet/i.test(name) ||
    name === "casino/launch" ||
    name === "casino/launchother"
  ) {
    const auth = await resolveAuth(req);
    if (isDemoAccount(auth?.user, auth?.token || tokenFromRequest(req))) {
      return sendApi(res, {
        success: false,
        status: 400,
        msg: DEMO_PLACE_BLOCK_MSG,
        data: null,
      });
    }
  }

  // SoftAPI international slots / crash / live CS (Own Casino still falls through)
  if (isSoftapiFrontName(name)) {
    try {
      const data = apiRequestData(req.body || {});
      const auth = await resolveAuth(req);
      const soft = await handleSoftapiFront(
        name,
        data,
        req,
        auth?.token || tokenFromRequest(req)
      );
      if (soft) {
        const http = soft.status === 401 ? 401 : 200;
        return sendApi(res, soft, http);
      }
    } catch (e) {
      console.warn(`[softapi] ${name}:`, e?.message || e);
    }
  }

  const proxied = await proxyFeed(sub, {
    method: req.method,
    body: req.body,
    headers: req.headers,
  });
  if (proxied) {
    let body = normalizeCasinoListBody(name, proxied.body);
    // gettv → rewrite remote play URL to local /sport-stream/
    if (name === "gettv" || name.startsWith("gettv")) {
      try {
        const data = apiRequestData(req.body || {});
        const { rewriteGettvResponseBody } = await import(
          "../services/mediaTv.js"
        );
        body = rewriteGettvResponseBody(
          body,
          data.etid || req.query.etid || "4",
          data.gmid || data.gameId || ""
        );
      } catch {
        /* keep original */
      }
    }
    // gamedetail markets-shaped → SPA header with tv (Live Match icon)
    if (
      (name === "gamedetailPrivate" || name === "gamedetail") &&
      (req.query.gmid || apiRequestData(req.body || {}).gmid)
    ) {
      try {
        const data = apiRequestData(req.body || {});
        body = ensureGamedetailHeaderBody(
          body,
          data.etid || req.query.etid || "4",
          data.gmid || req.query.gmid || ""
        );
      } catch {
        /* keep original */
      }
    }
    // casino/rules empty [] → status 300 (SPA `{[].length &&}` bug)
    if (name === "casino/rules" || name === "vcasino/rules") {
      try {
        const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body);
        const outer = JSON.parse(text);
        if (typeof outer?.data === "string") {
          const { decryptPayload, apiResponse } = await import(
            "../utils/crypto.js"
          );
          const inner = decryptPayload(outer.data);
          if (
            inner &&
            Array.isArray(inner.data) &&
            inner.data.length === 0
          ) {
            body = Buffer.from(
              JSON.stringify(
                apiResponse({
                  success: false,
                  status: 300,
                  msg: "No Record Found.",
                  data: null,
                })
              ),
              "utf8"
            );
          }
        }
      } catch {
        /* ignore */
      }
    }
    console.log(`[front] ${name} via=${proxied.via} bytes=${body.length}`);
    res.status(proxied.status);
    res.type(proxied.contentType);
    return res.send(body);
  }

  console.warn(`[front] stub: ${name}`);
  return sendApi(res, stubFrontPayload(name));
});

export default router;
