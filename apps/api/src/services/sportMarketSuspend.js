/**
 * Sports board suspend — parity with Swastik local_bets.suspend_*.
 * Covered markets stay open; everything else SUSPENDED so stuck bets don't pile up.
 * Cricket Meter Fancy is shown on game-detail (not stripped).
 */

function normMname(market) {
  const raw = String(market?.mname || market?.marketName || "")
    .trim()
    .toLowerCase();
  return raw.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

export function isCricketMeterMarket(market) {
  if (!market || typeof market !== "object") return false;
  const g = String(market.gtype || market.gType || "")
    .trim()
    .toLowerCase();
  const name = String(market.mname || market.marketName || "")
    .trim()
    .toLowerCase();
  return g === "meter" || name === "meter";
}

export function footballHasAutosettle(market) {
  if (!market || typeof market !== "object") return false;
  const g = String(market.gtype || market.gType || "")
    .trim()
    .toLowerCase();
  const mnameN = normMname(market);
  if (g === "match1" || g === "bookmaker") return true;
  if (mnameN.includes("bookmaker") || mnameN.includes("book_maker")) return true;
  if (mnameN.includes("tied_match") || mnameN === "tiedmatch") return true;
  if (/^bm\d*$/.test(mnameN)) return true;
  if (["match_odds", "matchodds", "home_away", "match"].includes(mnameN)) return true;
  if (
    g === "match" &&
    (mnameN.startsWith("match_odds") || mnameN.includes("match_odds"))
  ) {
    return true;
  }
  if (mnameN.includes("over_under") || mnameN.includes("under_over")) return true;
  if (mnameN.includes("draw_no_bet") || mnameN === "dnb") return true;
  if (mnameN.includes("both_teams") || mnameN.includes("btts")) return true;
  if (mnameN.startsWith("next_goal") || mnameN.includes("next_goal")) return true;
  return false;
}

export function racketHasAutosettle(market) {
  if (!market || typeof market !== "object") return false;
  const g = String(market.gtype || market.gType || "")
    .trim()
    .toLowerCase();
  const mnameRaw = String(market.mname || market.marketName || "").trim();
  const mnameN = normMname(market);
  if (g === "match1" || g === "bookmaker") return true;
  if (mnameN.includes("bookmaker") || mnameN.includes("book_maker")) return true;
  if (/^bm\d*$/.test(mnameN)) return true;
  if (["match_odds", "matchodds", "home_away", "match"].includes(mnameN)) return true;
  if (
    g === "match" &&
    (mnameN.startsWith("match_odds") || mnameN.includes("match_odds"))
  ) {
    return true;
  }
  if (/\d+(?:st|nd|rd|th)?_set_winner/.test(mnameN)) return true;
  if (/\d+(?:st|nd|rd|th)?\s*set\s*winner/i.test(mnameRaw)) return true;
  return false;
}

function suspendMarketBoard(market) {
  const out = { ...market };
  out.gscode = 0;
  out.gstatus = "SUSPENDED";
  if ("status" in out || out.status != null) out.status = "SUSPENDED";
  const secs = out.section || out.s || [];
  if (!Array.isArray(secs) || !secs.length) return out;
  const newSecs = secs.map((sec) => {
    if (!sec || typeof sec !== "object") return sec;
    const s = { ...sec };
    s.gscode = 0;
    s.gstatus = "SUSPENDED";
    if ("status" in s || s.status != null) s.status = "SUSPENDED";
    return s;
  });
  if ("section" in out) out.section = newSecs;
  else if ("s" in out) out.s = newSecs;
  else out.section = newSecs;
  return out;
}

export function suspendCricketMeterMarkets(payload, etid) {
  const et = Math.trunc(Number(etid) || 0);
  if (et && et !== 4) return payload;
  if (!payload || typeof payload !== "object") return payload;
  const data = payload.data;
  if (!Array.isArray(data) || !data.length) return payload;
  let changed = false;
  const out = data.map((market) => {
    if (!market || typeof market !== "object") return market;
    if (!isCricketMeterMarket(market)) return market;
    changed = true;
    return suspendMarketBoard(market);
  });
  return changed ? { ...payload, data: out } : payload;
}

export function suspendFootballNonAutosettleMarkets(payload, etid) {
  const et = Math.trunc(Number(etid) || 0);
  if (et !== 1) return payload;
  if (!payload || typeof payload !== "object") return payload;
  const data = payload.data;
  if (!Array.isArray(data) || !data.length) return payload;
  let changed = false;
  const out = data.map((market) => {
    if (!market || typeof market !== "object") return market;
    if (footballHasAutosettle(market)) return market;
    changed = true;
    return suspendMarketBoard(market);
  });
  return changed ? { ...payload, data: out } : payload;
}

export function suspendTennisNonAutosettleMarkets(payload, etid) {
  const et = Math.trunc(Number(etid) || 0);
  if (et !== 2) return payload;
  if (!payload || typeof payload !== "object") return payload;
  const data = payload.data;
  if (!Array.isArray(data) || !data.length) return payload;
  let changed = false;
  const out = data.map((market) => {
    if (!market || typeof market !== "object") return market;
    if (racketHasAutosettle(market)) return market;
    changed = true;
    return suspendMarketBoard(market);
  });
  return changed ? { ...payload, data: out } : payload;
}

export function suspendTableTennisNonAutosettleMarkets(payload, etid) {
  const et = Math.trunc(Number(etid) || 0);
  // Swastik UI mostly etid=8; some deployments use 5
  if (et !== 8 && et !== 5) return payload;
  if (!payload || typeof payload !== "object") return payload;
  const data = payload.data;
  if (!Array.isArray(data) || !data.length) return payload;
  let changed = false;
  const out = data.map((market) => {
    if (!market || typeof market !== "object") return market;
    if (racketHasAutosettle(market)) return market;
    changed = true;
    return suspendMarketBoard(market);
  });
  return changed ? { ...payload, data: out } : payload;
}

/** Apply sports suspend rules to gamedata inner payload. FT/TN/TT only; cricket board unchanged. */
export function patchSportsGamedataPayload(payload, etid) {
  let p = payload;
  p = suspendCricketMeterMarkets(p, etid);
  p = suspendFootballNonAutosettleMarkets(p, etid);
  p = suspendTennisNonAutosettleMarkets(p, etid);
  p = suspendTableTennisNonAutosettleMarkets(p, etid);
  return p;
}
