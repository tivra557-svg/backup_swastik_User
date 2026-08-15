/**
 * Racing auto-settle worker (Horse TAB + Greyhound ATR/Dogs + CBTF IN).
 * Runs inside mama Express process — admin/staff untouched.
 * CBTF dense poll is separate so TAB/GH paths keep their interval.
 */
import { pollHrTabtouchOnce } from "./tabtouchHr.js";
import { pollGreyhoundOnce } from "./greyhoundSettle.js";

let timer = null;
let cbtfTimer = null;
let running = false;
let cbtfRunning = false;
let lastTick = null;

function flagOn(key, defaultOn = true) {
  const v = String(process.env[key] ?? "").trim().toLowerCase();
  if (v === "0" || v === "false" || v === "no") return false;
  if (v === "1" || v === "true" || v === "yes") return true;
  return defaultOn;
}

export function getLastRacingTick() {
  return lastTick;
}

export async function runRacingSettleOnce() {
  const out = { at: Date.now(), hr: null, gh: null, cbtf: null, backfill: 0, err: null };
  try {
    if (flagOn("RACING_HR_SETTLE", true)) {
      out.hr = await pollHrTabtouchOnce();
    }
    if (flagOn("RACING_GH_SETTLE", true)) {
      out.gh = await pollGreyhoundOnce();
    }
    if (flagOn("CBTF_HR", true)) {
      try {
        const { pollCbtfSettleOnce } = await import("./cbtfHr.js");
        out.cbtf = await pollCbtfSettleOnce();
      } catch (e) {
        console.warn("[racing-cbtf]", e.message);
      }
    }
    // Occasional A/C Winner backfill for settled HR/GH slips
    try {
      const { backfillSportsResultNats } = await import("../statement.js");
      out.backfill = await backfillSportsResultNats([10, 65]);
    } catch {
      /* ignore */
    }
  } catch (e) {
    out.err = e.message || String(e);
    console.warn("[racing-worker]", out.err);
  }
  lastTick = out;
  return out;
}

async function runCbtfDenseOnce() {
  if (!flagOn("CBTF_HR", true)) return;
  if (cbtfRunning) return;
  cbtfRunning = true;
  try {
    const { pollCbtfSettleOnce } = await import("./cbtfHr.js");
    const out = await pollCbtfSettleOnce();
    if (lastTick) lastTick.cbtf = out;
    else lastTick = { at: Date.now(), cbtf: out };
  } catch (e) {
    console.warn("[racing-cbtf-dense]", e.message);
  } finally {
    cbtfRunning = false;
  }
}

export function startRacingSettleWorker() {
  if (!flagOn("RACING_SETTLE", true)) {
    console.log("[racing-worker] disabled RACING_SETTLE=0");
    return;
  }
  if (timer) return;
  const sec = Math.max(
    20,
    Number(process.env.RACING_SETTLE_POLL_SEC || process.env.TABTOUCH_HR_POLL_SEC || 45) ||
      45
  );
  console.log(`[racing-worker] started interval=${sec}s`);
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runRacingSettleOnce();
    } finally {
      running = false;
    }
  };
  // First pass shortly after boot
  setTimeout(tick, 8000);
  timer = setInterval(tick, sec * 1000);

  // CBTF IN dense settle — match old Swastik result window (~0.35s).
  // Does not change TAB/GH interval. Floor 0.2s to avoid CPU spin.
  if (flagOn("CBTF_HR", true) && !cbtfTimer) {
    // Default 5s — sub-1s dense poll starved the Node event loop / home APIs.
    const raw = Number(process.env.CBTF_SETTLE_POLL_SEC ?? 5);
    const cbtfSec = Number.isFinite(raw) && raw > 0 ? Math.max(0.2, raw) : 0.35;
    const cbtfMs = Math.round(cbtfSec * 1000);
    console.log(`[racing-cbtf] dense settle interval=${cbtfSec}s (${cbtfMs}ms)`);
    setTimeout(runCbtfDenseOnce, 2000);
    cbtfTimer = setInterval(runCbtfDenseOnce, cbtfMs);
  }
}

export function stopRacingSettleWorker() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (cbtfTimer) {
    clearInterval(cbtfTimer);
    cbtfTimer = null;
  }
}
