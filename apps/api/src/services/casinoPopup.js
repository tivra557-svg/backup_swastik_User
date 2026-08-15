/**
 * Casino Last Result popup (accstatepopup dtype=cs) — scrape/Python parity.
 * Instant open: serve from in-memory round cache (fed by data2/lastresults);
 * relay only on cold miss.
 */
import { config } from "../config.js";
import { query } from "../db/pool.js";
import { getUserByToken } from "./auth.js";
import { num } from "./exposure.js";
import { casinoStatementGameLabel } from "./casinoStatement.js";
import { encryptPayload, decryptPayload } from "../utils/crypto.js";

function fail(msg, status = 400) {
  return { success: false, status, msg, data: null };
}

function midDigits(raw) {
  const s = String(raw ?? "")
    .trim()
    .replace(/[^\d]/g, "");
  return s;
}

function midSafeString(raw) {
  const s = midDigits(raw);
  return s || "";
}

const ROUND_T1 = new Map(); // gtype|mid → { t1, at }
const LASTRESULTS_MEM = new Map(); // gtype → { at, res[] }
const PREFETCH_INFLIGHT = new Set();
const ROUND_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ROUNDS = 2500;

function roundKey(gtype, mid) {
  return `${String(gtype || "").trim().toLowerCase()}|${midSafeString(mid)}`;
}

function revealedCardCount(card) {
  const parts = String(card || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  let n = 0;
  for (const p of parts) {
    if (p === "1" || p === "1,1") continue;
    if (/^[A23456789TJQK]{1,2}[HDCS]{1,3}$/i.test(p) || p.length >= 2) n += 1;
  }
  return n;
}

function cardScore(card) {
  return revealedCardCount(card);
}

function mergeRoundT1(primary, secondary) {
  const base = { ...(secondary || {}) };
  const over = { ...(primary || {}) };
  for (const [k, v] of Object.entries(over)) {
    if (v == null || v === "") continue;
    if (k === "card") {
      if (cardScore(v) >= cardScore(base.card)) base.card = v;
      continue;
    }
    base[k] = v;
  }
  return base;
}

/** Persist round result for instant Last Result popup. */
export function storeCasinoRoundT1(gtype, mid, partial) {
  const g = String(gtype || "").trim().toLowerCase();
  const midS = midSafeString(mid);
  if (!g || !midS || !partial || typeof partial !== "object") return;
  const key = roundKey(g, midS);
  const prev = ROUND_T1.get(key)?.t1 || {};
  const merged = mergeRoundT1(
    {
      ...partial,
      mid: midS,
      rid: midSafeString(partial.rid || midS) || midS,
      gtype: g,
    },
    prev
  );
  const card = String(merged.card || "").trim();
  const rdesc = String(merged.rdesc || "").trim();
  const win = String(merged.win || "").trim();
  if (!card && !rdesc && !win) return;
  ROUND_T1.set(key, { at: Date.now(), t1: merged });
  if (ROUND_T1.size > MAX_ROUNDS) {
    const cutoff = Date.now() - ROUND_TTL_MS;
    for (const [k, v] of ROUND_T1) {
      if (v.at < cutoff) ROUND_T1.delete(k);
    }
    while (ROUND_T1.size > MAX_ROUNDS) {
      const first = ROUND_T1.keys().next().value;
      ROUND_T1.delete(first);
    }
  }
}

export function recallCasinoRoundT1(gtype, mid) {
  const key = roundKey(gtype, mid);
  const hit = ROUND_T1.get(key);
  if (!hit?.t1) return null;
  if (Date.now() - hit.at > ROUND_TTL_MS) {
    ROUND_T1.delete(key);
    return null;
  }
  return { ...hit.t1 };
}

/** Cache lastresults strip + seed per-mid popup rows. */
export function storeCasinoLastResults(gtype, res) {
  const g = String(gtype || "").trim().toLowerCase();
  if (!g || !Array.isArray(res) || !res.length) return;
  LASTRESULTS_MEM.set(g, { at: Date.now(), res });
  for (const item of res) {
    if (!item || typeof item !== "object") continue;
    const mid = item.mid;
    if (mid == null || mid === "") continue;
    storeCasinoRoundT1(g, mid, {
      mid,
      win: item.win ?? "",
      rdesc: item.rdesc || item.nat || item.winnat || "",
      card: item.card || "",
      nat: item.nat || item.winnat || "",
    });
  }
  // Prefetch full card popups for recent rounds (click = instant).
  setImmediate(() => {
    prefetchCasinoPopups(g, res.slice(0, 12)).catch(() => {});
  });
}

function t1Usable(t1, gtype) {
  if (!t1 || typeof t1 !== "object") return false;
  const card = String(t1.card || "").trim();
  const rdesc = String(t1.rdesc || "").trim();
  const win = String(t1.win || "").trim();
  const g = String(gtype || t1.gtype || "").toLowerCase();
  const teen =
    /^(teen|teen20|teen20b|teen20c|teen6|teen62|teen1|teen3|teen8|teen9)/i.test(g);
  if (teen) return revealedCardCount(card) >= 3;
  if (cardScore(card) > 0) return true;
  if (rdesc.replace(/#/g, "").trim()) return true;
  return Boolean(win);
}

async function prefetchCasinoPopups(gtype, res) {
  const g = String(gtype || "").trim();
  let running = 0;
  const queue = [];
  for (const item of res) {
    const mid = midSafeString(item?.mid);
    if (!mid) continue;
    const cached = recallCasinoRoundT1(g, mid);
    if (t1Usable(cached, g)) continue;
    const inflightKey = roundKey(g, mid);
    if (PREFETCH_INFLIGHT.has(inflightKey)) continue;
    queue.push(mid);
  }
  const runOne = async (mid) => {
    const key = roundKey(g, mid);
    if (PREFETCH_INFLIGHT.has(key)) return;
    PREFETCH_INFLIGHT.add(key);
    try {
      const live = await proxyAccstatePopupRelay(mid, g, 2200);
      if (live?.t1) storeCasinoRoundT1(g, mid, live.t1);
    } catch {
      /* ignore */
    } finally {
      PREFETCH_INFLIGHT.delete(key);
    }
  };
  // concurrency 3
  for (const mid of queue) {
    while (running >= 3) await new Promise((r) => setTimeout(r, 40));
    running += 1;
    runOne(mid).finally(() => {
      running -= 1;
    });
  }
}

/** Asia/Kolkata mtime from embedded mid digits — SPA moment r6. */
function mtimeFromCasinoMid(mid) {
  let digits = midDigits(mid);
  if (!digits) return "";
  if (digits.length > 15 && /^\d{3}$/.test(digits.slice(-3))) {
    const core = digits.slice(0, -3);
    if (core.length >= 12) digits = core;
  }
  if (digits.length < 12) return "";
  const tail = digits.slice(-12);
  try {
    const year = 2000 + Number(tail.slice(0, 2));
    const month = Number(tail.slice(2, 4));
    const day = Number(tail.slice(4, 6));
    const hour = Number(tail.slice(6, 8));
    const minute = Number(tail.slice(8, 10));
    const second = Number(tail.slice(10, 12));
    const dt = new Date(
      Date.UTC(year, month - 1, day, hour - 5, minute - 30, second)
    );
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      month: "2-digit",
      day: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).formatToParts(dt);
    const get = (t) => parts.find((p) => p.type === t)?.value || "";
    const ampm = get("dayPeriod");
    return `${get("month")}/${get("day")}/${get("year")} ${get("hour")}:${get("minute")}:${get("second")} ${ampm}`;
  } catch {
    return "";
  }
}

export function normalizeCasinoPopupT1(t1, { mid, gtype, mname = "", nat = "" } = {}) {
  const gtypeKey = String(gtype || t1?.gtype || "")
    .trim()
    .toLowerCase();
  const out = { ...(t1 && typeof t1 === "object" ? t1 : {}) };
  const midS =
    midSafeString(out.mid || out.rid || mid) || midSafeString(mid);
  out.mid = midS;
  out.rid = midSafeString(out.rid || midS) || midS;
  out.gtype = gtypeKey;
  out.dtype = "cs";
  out.gmid = String(out.gmid || gtypeKey);
  let label =
    String(out.mname || out.ename || mname || "").trim() ||
    casinoStatementGameLabel(gtypeKey);
  if (gtypeKey === "dolidana") label = "Doli Dana";
  out.mname = label;
  if (nat && !out.nat) out.nat = String(nat);
  out.card = String(out.card || "");
  out.rdesc = String(out.rdesc || "");
  out.win = String(out.win || "");
  out.winnat = String(out.winnat || out.nat || "");
  out.ename = String(out.ename || out.mname || label || "");
  if (gtypeKey === "dolidana") out.ename = "Doli Dana";
  const derived = mtimeFromCasinoMid(midS);
  out.mtime = derived || String(out.mtime || "");
  if (!out.rdesc && out.win && gtypeKey !== "dolidana") {
    out.rdesc = String(out.win);
  }
  const parts = out.rdesc.split("#");
  while (parts.length < 8) parts.push("");
  out.rdesc = parts.join("#");
  if (out.score == null) delete out.score;
  return out;
}

async function proxyAccstatePopupRelay(mid, gtype, timeoutMs = 4500) {
  const midS = midSafeString(mid);
  const g = String(gtype || "").trim();
  if (!midS || !g) return null;
  const midWire = midS.length >= 16 ? midS : Number(midS);
  const body = JSON.stringify({
    data: encryptPayload({
      mid: midWire,
      gmid: 0,
      gtype: g,
      dtype: "cs",
    }),
  });
  const bases = [
    ...new Set(
      [config.casinoRelayUrl, config.macRelayUrl]
        .map((u) => String(u || "").replace(/\/$/, ""))
        .filter(Boolean)
    ),
  ];
  for (const base of bases) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}/api/front/accstatepopup`, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body,
      });
      if (!res.ok) continue;
      const outer = await res.json();
      let payload = outer;
      if (typeof outer?.data === "string") {
        payload = decryptPayload(outer.data);
      }
      if (!payload || Number(payload.status) !== 200) continue;
      const t1 = payload?.data?.t1;
      if (t1 && typeof t1 === "object" && !Array.isArray(t1)) {
        storeCasinoRoundT1(g, midS, t1);
        return {
          t1,
          t2: Array.isArray(payload?.data?.t2) ? payload.data.t2 : [],
        };
      }
    } catch {
      /* try next relay */
    } finally {
      clearTimeout(t);
    }
  }
  return null;
}

function fallbackT1FromLastResultsMem(mid, gtype) {
  const midS = midSafeString(mid);
  const g = String(gtype || "").trim().toLowerCase();
  const pack = LASTRESULTS_MEM.get(g);
  if (!pack?.res?.length) return null;
  const row = pack.res.find((r) => midSafeString(r?.mid) === midS);
  if (!row) return null;
  return {
    mid: midS,
    rid: midS,
    gtype: g,
    win: String(row.win ?? ""),
    rdesc: String(row.rdesc || row.nat || row.winnat || row.win || ""),
    card: String(row.card || ""),
    nat: String(row.nat || row.winnat || ""),
  };
}

async function loadCasinoPopupBets(userId, mid, gtype) {
  const midS = midSafeString(mid);
  const g = String(gtype || "").trim().toLowerCase();
  if (!userId || !midS) return [];
  try {
    const r = await query(
      `SELECT nat, otype, odds, stake, profit, liability, status, placed_at, client_ip, mname, market_type, gmid, mid
       FROM bets
       WHERE user_id = $1
         AND mid::text = $2
         AND ($3 = '' OR lower(gmid) = $3 OR lower(market_type) = $3)
       ORDER BY placed_at ASC, id ASC
       LIMIT 100`,
      [userId, midS, g]
    );
    return r.rows || [];
  } catch {
    return [];
  }
}

function fmtPdt(dt) {
  if (!dt) return "";
  try {
    return new Date(dt).toLocaleString("en-GB", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
  } catch {
    return "";
  }
}

function rowsToT2(rows) {
  return (rows || []).map((r) => {
    const st = String(r.status || "").toLowerCase();
    let wl = 0;
    if (st === "won") wl = num(r.profit);
    else if (st === "lost") wl = -Math.abs(num(r.liability || r.stake));
    return {
      nat: String(r.nat || ""),
      urate: Math.round(num(r.odds) * 100) / 100,
      amt: Math.round(num(r.stake) * 100) / 100,
      winloss: Math.round(wl * 100) / 100,
      wl: Math.round(wl * 100) / 100,
      pdt: fmtPdt(r.placed_at),
      ip: String(r.client_ip || ""),
      bdetail: "",
      match: ["pending", "matched", "won", "lost"].includes(st),
      btype: String(r.otype || "back").toLowerCase(),
    };
  });
}

/**
 * Last Result icon click — scrape-shaped { t1: object, t2: bets[] }.
 * Hot path: memory cache only (no relay wait).
 */
export async function getCasinoAccstatePopup(token, req = {}) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);

  const midRaw = req.mid ?? req.marketId;
  const midS = midSafeString(midRaw);
  let gtype = String(
    req.gtype || req.gType || req.gameType || ""
  ).trim();
  if (!midS) return fail("No Record Found.", 300);

  const betsPromise = loadCasinoPopupBets(auth.user.id, midS, gtype);

  let t1 = recallCasinoRoundT1(gtype, midS);
  const lr = fallbackT1FromLastResultsMem(midS, gtype);
  if (lr) t1 = mergeRoundT1(t1 || {}, lr);

  let upstreamT2 = [];

  if (!t1Usable(t1, gtype)) {
    // Cold miss — short relay wait, then return.
    const live = await proxyAccstatePopupRelay(midS, gtype, 2800);
    if (live?.t1) {
      t1 = mergeRoundT1(live.t1, t1 || {});
      upstreamT2 = Array.isArray(live.t2) ? live.t2 : [];
    }
  } else {
    // Instant path — refresh cards in background for next click.
    setImmediate(() => {
      proxyAccstatePopupRelay(midS, gtype, 3500).catch(() => {});
    });
  }

  const rows = await betsPromise;
  if (!gtype && rows[0]) {
    gtype = String(rows[0].market_type || rows[0].gmid || "").trim();
  }
  const mname = String(rows[0]?.mname || "");
  const nat = String(rows[0]?.nat || "");

  if (!t1 && !rows.length) return fail("No Record Found.", 300);

  t1 = normalizeCasinoPopupT1(t1 || {}, {
    mid: midS,
    gtype,
    mname,
    nat,
  });
  storeCasinoRoundT1(gtype, midS, t1);

  const localT2 = rowsToT2(rows);
  const t2 = localT2.length ? localT2 : upstreamT2;

  return {
    success: true,
    status: 200,
    msg: "Success",
    data: { t1, t2 },
  };
}

/** Hook helper: store from live data2 board. */
export function rememberCasinoData2Round(gtype, data) {
  if (!data || typeof data !== "object") return;
  const g = String(gtype || data.gtype || "").trim();
  const mid = data.mid;
  if (!g || mid == null || mid === "") return;
  const win = data.win ?? data.winnat ?? "";
  const rdesc = data.rdesc || "";
  const card = data.card || data.cards || "";
  if (!String(win).trim() && !String(card).trim() && !String(rdesc).trim()) {
    return;
  }
  storeCasinoRoundT1(g, mid, { mid, win, rdesc, card, gtype: g });
}
