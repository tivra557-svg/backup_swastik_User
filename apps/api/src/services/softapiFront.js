/**
 * SoftAPI GGR international casino bridge → settle_sidecar softapi_http.py
 * Lists / launch / notify / session-end only. Own Casino paths passthrough.
 */
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "../config.js";
import { getUserByToken, DEMO_PLACE_BLOCK_MSG } from "./auth.js";
import { resolvePythonBin, sidecarRoot } from "./settleSidecar.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SOFTAPI_NAMES = new Set([
  "casino/alllist",
  "get_casino_list",
  "casino/providerlist",
  "casino/catlist",
  "casino/slotlist",
  "casino/tablist",
  "casino/tablelist",
  "get_casino_table_list",
  "casino/aviatorlist",
  "casino/launch",
]);

let softapiChild = null;

function softapiBase() {
  const host = process.env.SOFTAPI_HTTP_HOST || "127.0.0.1";
  const port = process.env.SOFTAPI_HTTP_PORT || "4972";
  return `http://${host}:${port}`;
}

function softapiEnv(extra = {}) {
  const domain = process.env.SITE_DOMAIN || "swastikgoid.com";
  const publicBase =
    process.env.SOFTAPI_PUBLIC_BASE ||
    process.env.PUBLIC_BASE_URL ||
    `https://${domain}`;
  return {
    ...process.env,
    DATABASE_URL: config.databaseUrl,
    SOFTAPI_BASE: process.env.SOFTAPI_BASE || "https://igamingapis.live/api/v1",
    SOFTAPI_TOKEN:
      process.env.SOFTAPI_TOKEN || "1ceb988a26ca0f567c801bd6936cce64",
    SOFTAPI_SECRET:
      process.env.SOFTAPI_SECRET || "628cf8f36365bf3ce480b54018d3c02b",
    SOFTAPI_CURRENCY: process.env.SOFTAPI_CURRENCY || "INR",
    SOFTAPI_LANGUAGE: process.env.SOFTAPI_LANGUAGE || "en",
    SOFTAPI_CAP_LAUNCH_TO_GGR: process.env.SOFTAPI_CAP_LAUNCH_TO_GGR || "0",
    SOFTAPI_CALLBACK_URL:
      process.env.SOFTAPI_CALLBACK_URL ||
      `${publicBase.replace(/\/$/, "")}/api/softapi/notify`,
    SOFTAPI_PUBLIC_BASE: publicBase.replace(/\/$/, ""),
    PUBLIC_BASE_URL: publicBase.replace(/\/$/, ""),
    SITE_DOMAIN: domain,
    SOFTAPI_HTTP_HOST: process.env.SOFTAPI_HTTP_HOST || "127.0.0.1",
    SOFTAPI_HTTP_PORT: process.env.SOFTAPI_HTTP_PORT || "4972",
    // Crash: exclude MAC 88 from aviator list (guide default)
    SOFTAPI_AVIATOR_EXCLUDE_PIDS:
      process.env.SOFTAPI_AVIATOR_EXCLUDE_PIDS || "140",
    // Live CS thumbs: brand:gmid → /bc|/evo|/ezugi|/lc|/softapi_live paths
    LIVE_CASINO_IMG_MAP_FILE:
      process.env.LIVE_CASINO_IMG_MAP_FILE ||
      path.join(sidecarRoot(), "data", "live_casino_scrape_img_map.json"),
    ...extra,
  };
}

export function startSoftapiHttp() {
  if (process.env.SOFTAPI === "0") {
    console.log("[softapi] disabled SOFTAPI=0");
    return null;
  }
  if (softapiChild) return softapiChild;
  const root = sidecarRoot();
  const script = path.join(root, "softapi_http.py");
  if (!fs.existsSync(script)) {
    console.warn("[softapi] softapi_http.py missing — skip");
    return null;
  }
  const py = resolvePythonBin();
  try {
    softapiChild = spawn(py, ["softapi_http.py"], {
      cwd: root,
      env: softapiEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    softapiChild.stdout?.on("data", (buf) => {
      const line = String(buf || "").trim();
      if (line) console.log(line);
    });
    softapiChild.stderr?.on("data", (buf) => {
      const line = String(buf || "").trim();
      if (line) console.error(line);
    });
    softapiChild.on("exit", (code, signal) => {
      console.warn(`[softapi] http exited code=${code} signal=${signal}`);
      softapiChild = null;
      if (process.env.SOFTAPI !== "0") {
        setTimeout(() => {
          try {
            startSoftapiHttp();
          } catch {
            /* ignore */
          }
        }, 3000);
      }
    });
    console.log(`[softapi] http spawned pid=${softapiChild.pid} via ${py}`);
    return softapiChild;
  } catch (e) {
    console.error("[softapi] spawn failed", e?.message || e);
    softapiChild = null;
    return null;
  }
}

export function stopSoftapiHttp() {
  if (!softapiChild) return;
  try {
    softapiChild.kill("SIGTERM");
  } catch {
    /* ignore */
  }
  softapiChild = null;
}

async function softapiFetch(pathname, { method = "GET", body } = {}) {
  const url = `${softapiBase()}${pathname}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 55_000);
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: body != null ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, text, json };
  } finally {
    clearTimeout(t);
  }
}

export function isSoftapiFrontName(name) {
  return SOFTAPI_NAMES.has(String(name || "").trim());
}

async function resolveLaunchMeta(req, token) {
  const auth = token ? await getUserByToken(token) : null;
  const user = auth?.user || null;
  const uname = String(user?.uname || "").trim();
  const unameL = uname.toLowerCase();
  const isDemo = Boolean(
    user?.is_demo_user ||
      user?.isDemoUser ||
      unameL === "demo" ||
      unameL.startsWith("demo_")
  );
  const userId = Number(user?.id || 0) || 0;
  const referer = String(
    req.headers?.referer || req.headers?.referrer || ""
  ).toLowerCase();
  return { user_id: userId, uname, is_demo: isDemo, referer };
}

/**
 * @returns {Promise<object|null>} SoftAPI inner payload, or null to passthrough
 */
export async function handleSoftapiFront(name, reqBody, httpReq, token) {
  if (!isSoftapiFrontName(name)) return null;
  if (process.env.SOFTAPI === "0") return null;

  const meta =
    name === "casino/launch"
      ? await resolveLaunchMeta(httpReq, token)
      : {
          referer: String(
            httpReq?.headers?.referer || httpReq?.headers?.referrer || ""
          ).toLowerCase(),
        };

  try {
    if (name === "casino/launch" && meta.is_demo) {
      return {
        success: false,
        status: 400,
        msg: DEMO_PLACE_BLOCK_MSG,
        data: null,
      };
    }
    const hit = await softapiFetch("/front", {
      method: "POST",
      body: { name, req: reqBody || {}, meta },
    });
    if (!hit.json) return null;
    if (hit.json.__passthrough__) return null;
    return hit.json;
  } catch (e) {
    console.warn(`[softapi] front ${name}:`, e?.message || e);
    return null;
  }
}

export async function handleSoftapiNotify(body) {
  try {
    const hit = await softapiFetch("/notify", { method: "POST", body: body || {} });
    return { status: hit.status || 200, text: hit.text || "OK" };
  } catch (e) {
    console.warn("[softapi] notify:", e?.message || e);
    return { status: 200, text: "OK" };
  }
}

export async function handleSoftapiSessionEnd(token) {
  const auth = token ? await getUserByToken(token) : null;
  const uid = Number(auth?.user?.id || 0) || 0;
  if (!uid) {
    return { success: false, status: 401, msg: "Please Login", data: null };
  }
  try {
    const hit = await softapiFetch("/session-end", {
      method: "POST",
      body: { user_id: uid },
    });
    if (hit.json) return hit.json;
    return { success: true, status: 200, msg: "Success", data: null };
  } catch (e) {
    return { success: false, status: 400, msg: String(e?.message || e), data: null };
  }
}

/** Header sync: rem + SoftAPI in-game credit while crash/slot session is open. */
export async function handleSoftapiWallet(token) {
  const auth = token ? await getUserByToken(token) : null;
  if (!auth?.user) {
    return { status: 401, msg: "Please Login", success: false, data: null };
  }
  const userId = Number(auth.user.id) || 0;
  try {
    const { query } = await import("../db/pool.js");
    const u = await query(
      `SELECT balance::float8 AS bal, exposure::float8 AS exp FROM users WHERE id = $1`,
      [userId]
    );
    const ws = await query(
      `SELECT remainder::float8 AS rem, last_credit::float8 AS credit
       FROM softapi_wallet_state WHERE user_id = $1`,
      [userId]
    );
    const siteBal = Number(u.rows[0]?.bal) || 0;
    const exp = Number(u.rows[0]?.exp) || 0;
    if (ws.rows.length) {
      let rem = Number(ws.rows[0].rem) || 0;
      const credit = Number(ws.rows[0].credit) || 0;
      const held = Math.round((rem + credit) * 100) / 100;
      // Admin/user chip topup lands on users.balance; keep it on rem so EXIT fold
      // does not wipe it. Header Bal = site wallet (rem + in-game credit).
      if (siteBal > held + 0.009) {
        rem = Math.round((rem + (siteBal - held)) * 100) / 100;
        await query(
          `UPDATE softapi_wallet_state SET remainder = $1, updated_at = NOW() WHERE user_id = $2`,
          [rem, userId]
        );
      }
      const headerBal = Math.round((rem + credit) * 100) / 100;
      return {
        status: 200,
        success: true,
        data: {
          remainder: rem,
          credit,
          bal: headerBal,
          exp,
          inSoftapi: true,
          uname: auth.user.uname,
          id: userId,
        },
      };
    }
    return {
      status: 200,
      success: true,
      data: {
        remainder: 0,
        credit: 0,
        bal: siteBal,
        exp,
        inSoftapi: false,
        uname: auth.user.uname,
        id: userId,
      },
    };
  } catch (e) {
    console.warn("[softapi] wallet:", e?.message || e);
    return {
      status: 200,
      success: false,
      data: null,
      msg: String(e?.message || e),
    };
  }
}

// silence unused path warning in some bundlers
void __dirname;
