import { query } from "../db/pool.js";
import { getUserByToken } from "./auth.js";
import {
  exposureFromOpenRows,
  aggregateSportSdata,
  num,
  peerSidsFromRows,
  rowBookMarketFamily,
} from "./exposure.js";

const CASINO_EXCLUDE = new Set([
  "casino",
  "virtual",
  "roulette",
  "worli",
  "slot",
  "live",
]);
const FANCY_TYPES = [
  "fancy",
  "fancy1",
  "session",
  "khado",
  "oddeven",
  "cricketcasino",
  "fancy2",
  "meter",
];

function fail(msg, status = 400) {
  return { success: false, status, msg, data: null };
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

export function rowToUserbookBet(row) {
  const gtype = String(row.market_type || row.mname || "match").toLowerCase();
  const btype = String(row.otype || "back");
  const odds = num(row.odds);
  const stake = num(row.stake);
  let bhav = odds;
  if (
    FANCY_TYPES.includes(gtype) ||
    gtype === "fancy2" ||
    gtype === "meter"
  ) {
    bhav = fancyVolume(row);
  }
  const liability = num(row.liability);
  let win;
  if (row.profit != null) win = num(row.profit);
  else if (btype.toLowerCase() === "lay") win = -liability;
  else if (gtype === "match1" || gtype === "bookmaker") {
    win = 1 < bhav && bhav < 2 ? stake * (bhav - 1) : (stake * bhav) / 100;
  } else if (FANCY_TYPES.includes(gtype) || gtype === "fancy2" || gtype === "meter") {
    win = (stake * bhav) / 100;
  } else if (
    gtype.startsWith("baccarat") ||
    gtype.startsWith("pbaccarat") ||
    gtype.startsWith("tbaccarat")
  ) {
    win = odds > 0 ? stake * odds : stake;
  } else {
    win = odds > 1 ? stake * (odds - 1) : stake;
  }
  return {
    nat: String(row.nat || ""),
    btype,
    gtype,
    urate: odds,
    amt: stake,
    bhav,
    mid: Math.trunc(num(row.mid)),
    sid: Math.trunc(num(row.sid)),
    gmid: String(row.gmid || ""),
    win: Math.round(win * 100) / 100,
  };
}

function bookDeltaMatch(btype, gtype, stake, odds, onSelection) {
  const bt = String(btype || "back").toLowerCase();
  const g = String(gtype || "match").toLowerCase();
  let profit = 0;
  if (g === "match") {
    profit = bt === "back" ? (odds > 1 ? stake * (odds - 1) : stake) : stake;
  } else if (g === "match1") {
    profit =
      bt === "back"
        ? 1 < odds && odds < 2
          ? Math.round(stake * (odds - 1))
          : Math.round((odds * stake) / 100)
        : stake;
  }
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
  return onSelection ? (bt === "back" ? stake : -stake) : bt === "back" ? -stake : stake;
}

function sportSdata(rows) {
  try {
    return aggregateSportSdata(rows);
  } catch (e) {
    console.warn("[userbook] sportSdata", e.message);
    return [];
  }
}

function bookEntries(rows) {
  const fancyByMid = new Map();
  const sportByMid = new Map();
  for (const row of rows) {
    const family = rowBookMarketFamily(row);
    const mid = Math.trunc(num(row.mid));
    if (
      ["fancy", "fancy1", "session", "oddeven", "fancy2", "meter", "khado"].includes(
        family
      )
    ) {
      const amt = -Math.round(num(row.stake) * 100) / 100;
      if (!fancyByMid.has(mid)) fancyByMid.set(mid, []);
      fancyByMid.get(mid).push({
        sid: Math.trunc(num(row.sid)),
        amt,
      });
    } else {
      if (!sportByMid.has(mid)) sportByMid.set(mid, []);
      sportByMid.get(mid).push(row);
    }
  }
  const fancy = [...fancyByMid.entries()].map(([mid, items]) => {
    const merged = new Map();
    for (const it of items) {
      merged.set(it.sid, Math.round(((merged.get(it.sid) || 0) + it.amt) * 100) / 100);
    }
    return {
      mid,
      sdata: [...merged.entries()].map(([sid, amt]) => ({ sid, amt })),
    };
  });
  // Never emit sportbet sdata with length 0/1 — SPA cashout reads book[0].amt/book[1].amt.
  const sportbet = [...sportByMid.entries()]
    .map(([mid, midRows]) => ({
      mid,
      sdata: sportSdata(midRows),
    }))
    .filter((x) => Array.isArray(x.sdata) && x.sdata.length >= 2);
  return { fancy, sportbet };
}

function casinoSportbetCells(rows) {
  const cells = new Map();
  for (const row of rows) {
    const sid = Math.trunc(num(row.sid));
    const subid = Math.trunc(num(row.etid));
    const key = `${sid}|${subid}`;
    const stake = num(row.stake);
    const otype = String(row.otype || "back").toLowerCase();
    const delta = otype === "lay" ? stake : -stake;
    cells.set(key, Math.round(((cells.get(key) || 0) + delta) * 100) / 100);
  }
  const out = [...cells.entries()].map(([k, amt]) => {
    const [sid, subid] = k.split("|").map(Number);
    return { sid, subid, amt };
  });
  if (!out.length) out.push({ sid: 0, subid: 0, amt: 0 });
  return out;
}

export async function getUserbook(token, req) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const gmid = String(
    req.gmid || req.gameId || req.gMid || req.eventId || ""
  ).trim();
  if (!gmid) return fail("No Record Found.", 300);

  const etid = req.etid ?? req.etId;
  const casinoTypes = [...CASINO_EXCLUDE];
  let sql = `
    SELECT id, gmid, mid, sid, etid, nat, mname, market_type, otype, oname,
           odds, stake, liability, profit, event_name
    FROM bets
    WHERE user_id = $1
      AND status IN ('pending', 'matched')
      AND gmid = $2
      AND lower(market_type::text) <> ALL($3::text[])`;
  const params = [auth.user.id, gmid, casinoTypes];
  if (etid != null && String(etid).trim() !== "") {
    sql += ` AND etid = $4`;
    params.push(Math.trunc(num(etid)));
  }
  sql += ` ORDER BY placed_at ASC, id ASC LIMIT 200`;
  let r = await query(sql, params);
  if (!r.rows.length && etid != null && String(etid).trim() !== "") {
    r = await query(
      `SELECT id, gmid, mid, sid, etid, nat, mname, market_type, otype, oname,
              odds, stake, liability, profit, event_name
       FROM bets
       WHERE user_id = $1
         AND status IN ('pending', 'matched')
         AND gmid = $2
         AND lower(market_type::text) <> ALL($3::text[])
       ORDER BY placed_at ASC, id ASC LIMIT 200`,
      [auth.user.id, gmid, casinoTypes]
    );
  }
  if (!r.rows.length) return fail("No Record Found.", 300);

  const bets = r.rows.map(rowToUserbookBet);
  let fancy = [];
  let sportbet = [];
  try {
    ({ fancy, sportbet } = bookEntries(r.rows));
  } catch (e) {
    console.warn("[userbook] book_entries", e.message);
  }
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: { bet: bets, fancy, sportbet },
  };
}

export async function getCasinoBook(token, req) {
  const auth = await getUserByToken(token);
  const empty = {
    success: true,
    status: 200,
    msg: "Success",
    data: {
      bet: [],
      fancy: [],
      sportbet: [{ sid: 0, subid: 0, amt: 0 }],
    },
  };
  if (!auth) return fail("Please Login", 401);

  const gtype = String(req.gType || req.gtype || req.gameType || "")
    .trim()
    .toLowerCase();
  const mid = Math.trunc(num(req.mid ?? req.marketId));
  if (!gtype || !(mid > 0)) return empty;

  const r = await query(
    `SELECT id, gmid, mid, sid, etid, nat, mname, market_type, otype, oname,
            odds, stake, liability, profit, event_name
     FROM bets
     WHERE user_id = $1
       AND status IN ('pending', 'matched')
       AND mid = $2
       AND (
         lower(gmid) = $3
         OR lower(COALESCE(mname,'')) = $3
         OR lower(COALESCE(market_type,'')) = $3
       )
     ORDER BY placed_at ASC, id ASC
     LIMIT 300`,
    [auth.user.id, mid, gtype]
  );
  if (!r.rows.length) return empty;

  const bets = r.rows.map(rowToUserbookBet);
  const sportbet = casinoSportbetCells(r.rows);
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: { bet: bets, fancy: [], sportbet },
  };
}

function fancyPnlAtRun(stake, runLine, pct, otype, actualRun) {
  const bt = String(otype || "back").toLowerCase();
  const hit = actualRun >= runLine;
  const profit = (pct * stake) / 100;
  if (bt === "back") return hit ? profit : -stake;
  return hit ? -profit : stake;
}

function fancyRunLadder(rows) {
  if (!rows.length) return [];
  const family = rowBookMarketFamily(rows[0]);
  if (["fancy1", "session", "oddeven"].includes(family)) {
    let hit = 0;
    let miss = 0;
    for (const row of rows) {
      const stake = num(row.stake);
      const pct = num(row.odds) || fancyVolume(row);
      const bt = String(row.otype || "back").toLowerCase();
      const profit =
        1.01 <= pct && pct < 50 ? stake * (pct - 1) : (pct * stake) / 100;
      if (bt === "back") {
        hit += profit;
        miss += -stake;
      } else {
        hit += -profit;
        miss += stake;
      }
    }
    return [
      { run: 0, amt: Math.round(miss * 100) / 100 },
      { run: 1, amt: Math.round(hit * 100) / 100 },
    ];
  }
  const runLines = rows
    .map((r) => Math.round(num(r.odds)))
    .filter((x) => x > 0);
  if (!runLines.length) {
    return [{ run: 0, amt: -Math.round(num(rows[0].stake) * 100) / 100 }];
  }
  const lo = Math.min(...runLines);
  const hi = Math.max(...runLines);
  const out = [];
  for (let run = lo - 1; run <= hi + 1; run++) {
    let pnl = 0;
    for (const row of rows) {
      pnl += fancyPnlAtRun(
        num(row.stake),
        num(row.odds),
        fancyVolume(row),
        row.otype,
        run
      );
    }
    out.push({ run, amt: Math.round(pnl * 100) / 100 });
  }
  return out;
}

export async function getFancyBook(token, req, name = "fancybookdata") {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  if (String(name).endsWith("fancybookpopup")) {
    return {
      success: true,
      status: 200,
      msg: "Success",
      data: { t1: [], mid: req.mid, sid: req.sid },
    };
  }

  const gmid = String(req.gmid || req.gameId || "").trim();
  const mid = Math.trunc(num(req.mid ?? req.marketId));
  const sidRaw = req.sid;
  const sid =
    sidRaw != null && String(sidRaw).trim() !== ""
      ? Math.trunc(num(sidRaw))
      : null;

  let sql = `
    SELECT stake, liability, otype, nat, mname, odds, mid, sid, gmid, oname, market_type
    FROM bets
    WHERE user_id = $1
      AND status IN ('pending', 'matched')
      AND (
        lower(market_type::text) = ANY($2::text[])
        OR lower(COALESCE(mname,'')) LIKE '%fancy%'
        OR lower(COALESCE(mname,'')) IN (
          'session','oddeven','odd even','normal','meter',
          'ball by ball','ballbyball','over by over'
        )
      )`;
  const params = [auth.user.id, FANCY_TYPES];
  let i = 3;
  if (gmid) {
    sql += ` AND gmid = $${i++}`;
    params.push(gmid);
  }
  if (mid) {
    sql += ` AND mid = $${i++}`;
    params.push(mid);
  }
  if (sid != null) {
    sql += ` AND sid = $${i++}`;
    params.push(sid);
  }
  sql += ` ORDER BY placed_at DESC, id DESC LIMIT 100`;
  const r = await query(sql, params);
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: fancyRunLadder(r.rows),
  };
}

export { exposureFromOpenRows };
