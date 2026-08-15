/** Sports exposure / book math — parity with local_bets.py (match + fancy hedge). */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const PCT_LINE_GTYPES = new Set(["fancy1", "session", "oddeven"]);
const FANCY_GTYPES = new Set([
  "fancy",
  "fancy1",
  "session",
  "khado",
  "oddeven",
  "cricketcasino",
]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SPORT_MARKETS_DISK = path.resolve(
  __dirname,
  "../../../../settle_sidecar/data/sport_markets"
);

/** Load gamedata board snapshot (file only — no nested DB). Flask `_load_game_markets_snapshot`. */
function loadGameMarketsSnapshot(gmid, etid) {
  const g = String(gmid || "").trim();
  if (!g) return [];
  const tryEtids = [];
  const e = Math.trunc(Number(etid) || 0);
  if (e) tryEtids.push(String(e));
  for (const x of ["1", "4", "2", "3"]) {
    if (!tryEtids.includes(x)) tryEtids.push(x);
  }
  for (const et of tryEtids) {
    try {
      const fp = path.join(SPORT_MARKETS_DISK, et, `${g}.json`);
      if (!fs.existsSync(fp)) continue;
      const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
      const markets = Array.isArray(raw) ? raw : raw?.data;
      if (Array.isArray(markets) && markets.length) return markets;
    } catch {
      /* try next */
    }
  }
  return [];
}

function sectionSidsFromMarket(market) {
  const sections = market?.section || market?.s || [];
  if (!Array.isArray(sections)) return [];
  const out = [];
  for (const sec of sections) {
    const sid = Math.trunc(Number(sec?.sid ?? sec?.sectionId) || 0);
    if (sid) out.push(sid);
  }
  return out;
}

export function num(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function wholeRupees(val) {
  return Math.round(Number(val) || 0);
}

function bookmakerAmount(stake, rate) {
  if (1 < rate && rate < 2) return wholeRupees(stake * (rate - 1));
  return wholeRupees((rate * stake) / 100);
}

export function sportProfitGtype(req) {
  const mname = String(
    req.marketName || req.mname || req.market || ""
  )
    .trim()
    .toLowerCase();
  const gtype = String(
    req.gType || req.gtype || req.gameType || ""
  )
    .trim()
    .toLowerCase();
  if (mname.includes("fancy1") || gtype === "fancy1") return "fancy1";
  if (FANCY_GTYPES.has(gtype)) return gtype;
  if (
    ["fancy", "session", "khado", "odd even", "oddeven", "normal", "over by over"].some(
      (x) => mname.includes(x)
    )
  ) {
    return "fancy";
  }
  if (gtype === "bookmaker") return "match1";
  if (gtype === "match" || gtype === "match1") return gtype;
  if (mname.includes("book") || mname.includes("tied")) return "match1";
  if (mname.includes("match") || mname === "match_odds" || mname === "match odds") {
    return "match";
  }
  return gtype || "match";
}

export function sportPlaceMeta(req) {
  const gtype = String(req.gType || req.gtype || "match").toLowerCase() || "match";
  let oname = String(req.sectionName || req.nat || "");
  const volume = num(req.size || req.bhav || req.volume);
  const profitGtype = sportProfitGtype(req);
  if (profitGtype === "fancy" && volume > 0) {
    oname = String(volume);
  }
  if (oname.length > 16) oname = oname.slice(0, 16);
  let stored = gtype;
  if (gtype === "bookmaker") stored = "match1";
  if (profitGtype === "fancy" || profitGtype === "fancy1") stored = profitGtype;
  return { marketType: stored || "match", oname, profitGtype };
}

export function sportLiability(betType, stake, odds, gtype, volume = 0) {
  const bt = String(betType || "back").trim().toLowerCase();
  if (bt !== "lay") return Math.round(stake * 100) / 100;
  const g = String(gtype || "match").toLowerCase();
  if (g === "match") {
    if (odds <= 1) return Math.round(stake * 100) / 100;
    return Math.round(stake * (odds - 1) * 100) / 100;
  }
  if (g === "match1") return bookmakerAmount(stake, odds);
  if (g === "session" || g === "oddeven" || g === "fancy1") {
    return wholeRupees((odds * stake) / 100);
  }
  if (g === "fancy" || g === "khado") {
    const pct = volume > 0 ? volume : odds;
    if (!pct) return Math.round(stake * 100) / 100;
    return wholeRupees((pct * stake) / 100);
  }
  if (odds >= 2) return bookmakerAmount(stake, odds);
  if (odds <= 1) return Math.round(stake * 100) / 100;
  return Math.round(stake * (odds - 1) * 100) / 100;
}

export function sportProfit(betType, stake, odds, gtype, volume = 0) {
  const bt = String(betType || "back").trim().toLowerCase();
  const g = String(gtype || "match").toLowerCase();
  if (bt === "lay") return Math.round(stake * 100) / 100;
  if (g === "match") {
    if (odds > 1) return Math.round(stake * (odds - 1) * 100) / 100;
    return Math.round(stake * 100) / 100;
  }
  if (g === "match1") return bookmakerAmount(stake, odds);
  if (["fancy", "fancy1", "session", "oddeven", "khado"].includes(g)) {
    const pct = g === "fancy" && volume > 0 ? volume : odds;
    return wholeRupees((pct * stake) / 100);
  }
  if (odds >= 2) return bookmakerAmount(stake, odds);
  if (odds > 1) return Math.round(stake * (odds - 1) * 100) / 100;
  return Math.round(stake * 100) / 100;
}

function isMatchBookRow(row) {
  const mtype = String(row.market_type || "").toLowerCase();
  const mname = String(row.mname || "").toLowerCase();
  if (["match", "match1", "bookmaker"].includes(mtype)) return true;
  return mname.includes("bookmaker") || mname === "book maker" || mname === "book";
}

export function rowBookMarketFamily(row) {
  const mtype = String(row.market_type || "")
    .trim()
    .toLowerCase();
  const mname = String(row.mname || "")
    .trim()
    .toLowerCase();
  if (mname.includes("fancy1") || mtype === "fancy1") return "fancy1";
  if (PCT_LINE_GTYPES.has(mtype)) return mtype;
  if (mname.includes("session")) return "session";
  const nat = String(row.nat || "")
    .trim()
    .toLowerCase();
  if (
    mname.includes("oddeven") ||
    mname.includes("odd even") ||
    nat.includes("oddeven") ||
    nat.includes("odd even")
  ) {
    return "oddeven";
  }
  if (FANCY_GTYPES.has(mtype) || mtype === "fancy2" || mtype === "meter") return mtype;
  if (mname.includes("meter")) return "meter";
  if (
    mname.includes("fancy") ||
    mname === "normal" ||
    mname === "over by over" ||
    mname === "ball by ball" ||
    mname === "ballbyball"
  ) {
    return "fancy";
  }
  if (["match", "match1", "bookmaker"].includes(mtype) || mname.includes("book")) {
    if (mname.includes("book") || mtype === "match1" || mtype === "bookmaker") {
      return "match1";
    }
    return "match";
  }
  return mtype || "match";
}

function betRiskAmount(row) {
  if (String(row.otype || "back").toLowerCase() === "back") return num(row.stake);
  return num(row.liability || row.stake);
}

function matchProfit(stake, odds, btype, gtype) {
  const g = String(gtype || "match").toLowerCase();
  const bt = String(btype || "back").toLowerCase();
  if (g === "match") {
    if (bt === "back") return odds > 1 ? stake * (odds - 1) : stake;
    return stake;
  }
  if (g === "match1") {
    if (bt === "back") {
      if (1 < odds && odds < 2) return Math.round(stake * (odds - 1));
      return Math.round((odds * stake) / 100);
    }
    return stake;
  }
  return 0;
}

function bookDelta(btype, gtype, stake, odds, onSelection) {
  const bt = String(btype || "back").toLowerCase();
  const g = String(gtype || "match").toLowerCase();
  const profit = matchProfit(stake, odds, bt, g);
  if (g === "match") {
    if (bt === "back") return onSelection ? profit : -stake;
    const layLoss = odds > 1 ? stake * (odds - 1) : stake;
    return onSelection ? -layLoss : stake;
  }
  if (g === "match1") {
    if (bt === "back") return onSelection ? profit : -stake;
    const layLoss =
      1 < odds && odds < 2
        ? Math.round(stake * (odds - 1))
        : Math.round((odds * stake) / 100);
    return onSelection ? -layLoss : stake;
  }
  if (bt === "back") return onSelection ? stake : -stake;
  return onSelection ? -((odds - 1) * stake) : stake;
}

function encodeRunnerSids(sids) {
  const clean = [...new Set(sids.map((s) => int(s)).filter(Boolean))].sort(
    (a, b) => a - b
  );
  if (clean.length < 2) return "";
  const encoded = "r:" + clean.join(",");
  return encoded.length <= 16 ? encoded : "";
}

function int(v) {
  return Math.trunc(num(v));
}

export function peerSidsFromRows(rows) {
  const sids = [
    ...new Set(rows.map((r) => int(r.sid)).filter(Boolean)),
  ].sort((a, b) => a - b);
  for (const row of rows) {
    const oname = String(row.oname || "").trim();
    if (oname.startsWith("r:")) {
      for (const part of oname.slice(2).split(",")) {
        const sid = int(part);
        if (sid && !sids.includes(sid)) sids.push(sid);
      }
    }
  }
  // Snapshot peers — MATCH_ODDS sids like 56460,79881,49602 won't fit oname `r:…` (varchar 16).
  try {
    const gmid = String(rows[0]?.gmid || "").trim();
    const mid = int(rows[0]?.mid);
    const etidRaw = rows[0]?.etid;
    const etid =
      etidRaw != null && String(etidRaw).trim() !== "" ? int(etidRaw) : 0;
    if (gmid && mid) {
      const markets = loadGameMarketsSnapshot(gmid, etid);
      for (const market of markets) {
        if (int(market?.mid ?? market?.marketId) !== mid) continue;
        for (const sid of sectionSidsFromMarket(market)) {
          if (sid && !sids.includes(sid)) sids.push(sid);
        }
        break;
      }
    }
  } catch {
    /* ignore */
  }
  let gtype = String(rows[0]?.market_type || "match").toLowerCase();
  if (gtype === "bookmaker") gtype = "match1";
  if (gtype === "match1" && sids.length && sids.every((s) => [1, 2, 3].includes(s))) {
    if (sids.includes(1) && !sids.includes(2)) sids.push(2);
    if (sids.includes(2) && !sids.includes(1)) sids.push(1);
  }
  return [...new Set(sids)].sort((a, b) => a - b);
}

export function aggregateSportSdata(rowsIn) {
  if (!rowsIn?.length) return [];
  const rows = rowsIn.map((r) => ({ ...r }));
  let gtype0 = String(rows[0].market_type || "match").toLowerCase();
  if (gtype0 === "bookmaker") {
    gtype0 = "match1";
    rows[0].market_type = "match1";
  }
  if (PCT_LINE_GTYPES.has(gtype0) || FANCY_GTYPES.has(gtype0) || gtype0 === "fancy2" || gtype0 === "meter") {
    return [];
  }
  if (gtype0 === "match1" || gtype0 === "match") {
    const peers = peerSidsFromRows(rows);
    if (peers.length >= 2) {
      rows[0].oname = encodeRunnerSids(peers) || rows[0].oname;
    } else {
      const betSid = int(rows[0].sid);
      const oname = String(rows[0].oname || "");
      if ((betSid === 1 || betSid === 2) && !oname.startsWith("r:")) {
        const peer = betSid === 1 ? 2 : 1;
        rows[0].oname = `r:${Math.min(betSid, peer)},${Math.max(betSid, peer)}`;
      }
    }
  }
  let gtype = String(rows[0].market_type || "match").toLowerCase();
  if (gtype === "bookmaker") gtype = "match1";
  const runnerSids = peerSidsFromRows(rows);
  if (!runnerSids.length) return [];
  const totals = Object.fromEntries(runnerSids.map((s) => [s, 0]));
  for (const row of rows) {
    const betSid = int(row.sid);
    const stake = num(row.stake);
    const odds = num(row.odds);
    const btype = String(row.otype || "back");
    for (const runnerSid of runnerSids) {
      totals[runnerSid] =
        (totals[runnerSid] || 0) +
        bookDelta(btype, gtype, stake, odds, runnerSid === betSid);
    }
  }
  let out = Object.entries(totals).map(([sid, amt]) => ({
    sid: Number(sid),
    amt: Math.round(amt * 100) / 100,
  }));
  // SPA cashout (Lt) does book[0].amt == book[1].amt — length < 2 → blank page.
  if ((gtype === "match" || gtype === "match1") && out.length === 1) {
    let orphan = 0;
    for (const row of rows) {
      orphan += bookDelta(
        String(row.otype || "back"),
        gtype,
        num(row.stake),
        num(row.odds),
        false
      );
    }
    out.push({ sid: 0, amt: Math.round(orphan * 100) / 100 });
  }
  return out;
}

function matchMarketTradeExposure(rows) {
  if (!rows?.length) return 0;
  try {
    const sdata = aggregateSportSdata(rows);
    if (sdata.length) {
      const worst = Math.min(...sdata.map((item) => num(item.amt)));
      // Return net book even when 0 (perfect hedge) — do not fall back to gross risk.
      return Math.max(0, Math.round(-worst * 100) / 100);
    }
  } catch {
    /* fall through */
  }
  return Math.round(rows.reduce((s, r) => s + betRiskAmount(r), 0) * 100) / 100;
}

function fancyVolume(row) {
  const oname = String(row.oname || "").trim();
  const nat = String(row.nat || "").trim();
  if (oname && oname !== nat && !oname.startsWith("r:") && !oname.startsWith("k:")) {
    const vol = Number(oname);
    if (Number.isFinite(vol) && vol > 0) return vol;
  }
  if (String(row.otype || "back").toLowerCase() === "lay") {
    const stake = num(row.stake);
    const liab = num(row.liability);
    if (stake > 0 && liab > 0) return Math.round((liab * 10000) / stake) / 100;
  }
  return 100;
}

function fancyRowPct(row) {
  const gtype = rowBookMarketFamily(row);
  if (gtype === "fancy" || gtype === "fancy2" || gtype === "meter") {
    return fancyVolume(row);
  }
  const oname = String(row.oname || "");
  if (oname.startsWith("k:")) {
    const v = Number(oname.slice(2));
    if (Number.isFinite(v)) return v;
  }
  if (gtype === "oddeven" || gtype === "session" || gtype === "fancy1") {
    const odds = num(row.odds);
    return odds > 0 ? odds : 100;
  }
  const vol = fancyVolume(row);
  if (gtype === "khado" && vol > 0) return vol;
  const odds = num(row.odds);
  return odds > 0 ? odds : vol;
}

function binaryFancyRateProfit(stake, rate) {
  const r = Number(rate) || 0;
  const s = Number(stake) || 0;
  if (1.01 <= r && r < 50) return s * (r - 1);
  return (r * s) / 100;
}

function binaryFancyPnl(stake, pct, otype, hit) {
  const bt = String(otype || "back").toLowerCase();
  const profit = binaryFancyRateProfit(stake, pct);
  if (bt === "back") return hit ? profit : -stake;
  return hit ? -profit : stake;
}

function binaryLinePnlRows(rows, hit) {
  let pnl = 0;
  for (const row of rows) {
    pnl += binaryFancyPnl(
      num(row.stake),
      fancyRowPct(row),
      String(row.otype || "back"),
      hit
    );
  }
  return pnl;
}

function fancyPnlAtRun(stake, runLine, pct, otype, actualRun) {
  const bt = String(otype || "back").toLowerCase();
  const hit = actualRun >= runLine;
  const profit = (pct * stake) / 100;
  if (bt === "back") return hit ? profit : -stake;
  return hit ? -profit : stake;
}

function fancyRunLadderExposure(rows) {
  const runLines = rows
    .map((r) => Math.round(num(r.odds)))
    .filter((x) => x > 0);
  if (!runLines.length) {
    return Math.round(rows.reduce((s, r) => s + betRiskAmount(r), 0) * 100) / 100;
  }
  const lo = Math.min(...runLines);
  const hi = Math.max(...runLines);
  const outcomes = [];
  for (let testRun = lo - 1; testRun <= hi + 1; testRun++) {
    let pnl = 0;
    for (const row of rows) {
      pnl += fancyPnlAtRun(
        num(row.stake),
        num(row.odds),
        fancyVolume(row),
        String(row.otype || "back"),
        testRun
      );
    }
    outcomes.push(pnl);
  }
  let exp = Math.max(0, Math.round(-Math.min(...outcomes) * 100) / 100);
  if (
    exp === 0 &&
    rows.length === 1 &&
    String(rows[0].otype || "").toLowerCase() === "back"
  ) {
    exp = num(rows[0].stake);
  }
  return exp;
}

function fancyMarketTradeExposure(rows) {
  if (!rows?.length) return 0;
  const gtype = rowBookMarketFamily(rows[0]);
  if (PCT_LINE_GTYPES.has(gtype)) {
    const outcomes = [
      binaryLinePnlRows(rows, true),
      binaryLinePnlRows(rows, false),
    ];
    return Math.max(0, Math.round(-Math.min(...outcomes) * 100) / 100);
  }
  if (gtype === "khado") {
    return Math.round(rows.reduce((s, r) => s + betRiskAmount(r), 0) * 100) / 100;
  }
  return fancyRunLadderExposure(rows);
}

/** Per-market (mid) trade exposure for My Market modal (cntsoda). */
export function midMarketTradeExposure(rows) {
  if (!rows?.length) return 0;
  if (isMatchBookRow(rows[0])) {
    return matchMarketTradeExposure(rows);
  }
  const mtype = String(rows[0].market_type || "").toLowerCase();
  const mname = String(rows[0].mname || "").toLowerCase();
  const family = rowBookMarketFamily(rows[0]);
  if (
    FANCY_GTYPES.has(mtype) ||
    mname.includes("fancy") ||
    mname === "normal" ||
    mname === "ball by ball" ||
    mname === "ballbyball" ||
    ["fancy", "fancy1", "session", "oddeven", "fancy2", "meter", "khado"].includes(
      family
    )
  ) {
    const lineGroups = new Map();
    for (const row of rows) {
      const sid = int(row.sid);
      if (!lineGroups.has(sid)) lineGroups.set(sid, []);
      lineGroups.get(sid).push(row);
    }
    let exp = 0;
    for (const group of lineGroups.values()) {
      exp += fancyMarketTradeExposure(group);
    }
    return Math.round(exp * 100) / 100;
  }
  return Math.round(rows.reduce((s, r) => s + betRiskAmount(r), 0) * 100) / 100;
}

/** Net open exposure from pending/matched bet rows (sports hedge-aware). */
export function exposureFromOpenRows(rows) {
  if (!rows?.length) return 0;
  const matchGroups = new Map();
  const fancyGroups = new Map();
  const other = [];

  for (const row of rows) {
    const mtype = String(row.market_type || "").toLowerCase();
    const mname = String(row.mname || "").toLowerCase();
    const family = rowBookMarketFamily(row);
    if (isMatchBookRow(row)) {
      const key = `${row.gmid || ""}|${int(row.mid)}`;
      if (!matchGroups.has(key)) matchGroups.set(key, []);
      matchGroups.get(key).push(row);
    } else if (
      FANCY_GTYPES.has(mtype) ||
      mname.includes("fancy") ||
      mname === "normal" ||
      mname === "ball by ball" ||
      mname === "ballbyball" ||
      ["fancy", "fancy1", "session", "oddeven", "fancy2", "meter", "khado"].includes(
        family
      )
    ) {
      let natKey = String(row.nat || "")
        .trim()
        .toLowerCase();
      if (!natKey) natKey = `sid:${int(row.sid)}`;
      const key = `${row.gmid || ""}|${int(row.mid)}|${natKey}`;
      if (!fancyGroups.has(key)) fancyGroups.set(key, []);
      fancyGroups.get(key).push(row);
    } else {
      other.push(row);
    }
  }

  let total = 0;
  for (const group of matchGroups.values()) {
    total += matchMarketTradeExposure(group);
  }
  for (const group of fancyGroups.values()) {
    total += fancyMarketTradeExposure(group);
  }
  for (const row of other) {
    total += betRiskAmount(row);
  }
  return Math.round(total * 100) / 100;
}

export function encodeRunnerSidsLocal(sids) {
  return encodeRunnerSids(sids);
}
