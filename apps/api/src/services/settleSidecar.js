import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "../config.js";
import { getSportBoard } from "./sportsSettle.js";
import { fetchGameBoard } from "./oddsBridge.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SIDECAR_ROOT = path.resolve(__dirname, "../../../../settle_sidecar");

let child = null;
let lastTick = null;

export function sidecarRoot() {
  return SIDECAR_ROOT;
}

function settleEnv(extra = {}) {
  return {
    ...process.env,
    DATABASE_URL: config.databaseUrl,
    MERN_API_URL: `http://127.0.0.1:${config.port}`,
    AUTO_SETTLE_APPLY: process.env.AUTO_SETTLE_APPLY || "1",
    AUTO_SETTLE_INTERVAL_SEC: process.env.AUTO_SETTLE_INTERVAL_SEC || "8",
    FLASHSCORE_SETTLE: process.env.FLASHSCORE_SETTLE || "1",
    CREX_SETTLE: process.env.CREX_SETTLE || "1",
    FLASHSCORE_DECLARE: process.env.FLASHSCORE_DECLARE || "1",
    FLASHSCORE_ETIDS: process.env.FLASHSCORE_ETIDS || "1,2,4,5,8",
    FLASHSCORE_SPORTS:
      process.env.FLASHSCORE_SPORTS || "football,tennis,cricket,table_tennis",
    // Virtual sports (game-details dimclscore) — isolated from Flashscore/Crex.
    VIRTUAL_SETTLE: process.env.VIRTUAL_SETTLE || "1",
    VIRTUAL_SETTLE_APPLY:
      process.env.VIRTUAL_SETTLE_APPLY || process.env.AUTO_SETTLE_APPLY || "1",
    VIRTUAL_SETTLE_INTERVAL_SEC: process.env.VIRTUAL_SETTLE_INTERVAL_SEC || "6",
    SCORECARD_WS:
      process.env.SCORECARD_WS || "wss://dimclscore.external247services.com",
    ...(config.internalSettleToken
      ? { INTERNAL_SETTLE_TOKEN: config.internalSettleToken }
      : {}),
    ...extra,
  };
}

export function resolvePythonBin() {
  const candidates = [
    process.env.SETTLE_PYTHON,
    process.env.PYTHON,
    path.join(SIDECAR_ROOT, ".venv/bin/python"),
    "/var/www/swastikgoid-user-mern/settle_sidecar/.venv/bin/python",
    "/var/www/Swastik/.venv_linux/bin/python",
    process.platform === "win32" ? "python" : "python3",
  ].filter(Boolean);
  for (const c of candidates) {
    if (c === "python" || c === "python3") return c;
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      /* ignore */
    }
  }
  return process.platform === "win32" ? "python" : "python3";
}

export function startSettleSidecar() {
  // Explicit off only. Default ON so cricket/football/tennis/TT settle without manual start.
  if (process.env.SETTLE_SIDECAR === "0") {
    console.log("[settle-sidecar] disabled SETTLE_SIDECAR=0");
    return null;
  }
  if (child) return child;
  const py = resolvePythonBin();
  try {
    child = spawn(py, ["worker.py"], {
      cwd: SIDECAR_ROOT,
      env: settleEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    child.on("error", (e) => {
      console.warn("[settle-sidecar] spawn error", e.message, "py=", py);
      child = null;
    });
    child.stdout.on("data", (b) =>
      process.stdout.write(`[settle-sidecar] ${b.toString()}`)
    );
    child.stderr.on("data", (b) =>
      process.stderr.write(`[settle-sidecar:err] ${b.toString()}`)
    );
    child.on("exit", (code) => {
      console.warn(`[settle-sidecar] exited code=${code}`);
      child = null;
      // Auto-restart after crash (no manual intervention)
      if (process.env.SETTLE_SIDECAR !== "0") {
        setTimeout(() => {
          if (!child) startSettleSidecar();
        }, 5000);
      }
    });
    console.log("[settle-sidecar] started", SIDECAR_ROOT, "py=", py);
    return child;
  } catch (e) {
    console.warn("[settle-sidecar] start failed", e.message);
    return null;
  }
}

export function stopSettleSidecar() {
  if (child) {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
    child = null;
  }
}

/** One-shot tick via Python (for /api/internal/settle/tick). */
export function runSettleTickOnce() {
  return new Promise((resolve) => {
    const py = resolvePythonBin();
    const p = spawn(py, ["worker.py"], {
      cwd: SIDECAR_ROOT,
      env: settleEnv({ SETTLE_SIDECAR_ONCE: "1", AUTO_SETTLE_APPLY: "1" }),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let out = "";
    let err = "";
    p.on("error", (e) => {
      lastTick = { at: Date.now(), code: -1, out, err: e.message };
      resolve(lastTick);
    });
    p.stdout.on("data", (b) => {
      out += b.toString();
    });
    p.stderr.on("data", (b) => {
      err += b.toString();
    });
    p.on("exit", (code) => {
      lastTick = { at: Date.now(), code, out, err };
      resolve(lastTick);
    });
  });
}

export function getLastSettleTick() {
  return lastTick;
}

export async function marketsForSettle(etid, gmid) {
  const cached = getSportBoard(gmid, etid);
  if (cached?.length) return cached;
  const board = await fetchGameBoard("game", String(etid || "4"), String(gmid));
  if (board?.body?.data && Array.isArray(board.body.data)) {
    return board.body.data;
  }
  return [];
}
