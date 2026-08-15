import { query, withTransaction } from "../db/pool.js";
import {
  getUserByToken,
  rowToLogin,
  isDemoAccount,
  DEMO_PLACE_BLOCK_MSG,
} from "./auth.js";
import {
  encodeRunnerSidsLocal,
  exposureFromOpenRows,
  midMarketTradeExposure,
  num,
  peerSidsFromRows,
  sportLiability,
  sportPlaceMeta,
  sportProfit,
  sportProfitGtype,
} from "./exposure.js";
import { getSportBoard, validateSportPlaceAgainstBoard } from "./sportsSettle.js";
import { statementDtValue } from "./statement.js";

const SPORT_MARKET_TYPES = [
  "match",
  "match1",
  "fancy",
  "fancy1",
  "session",
  "khado",
  "oddeven",
  "bookmaker",
  "line",
  "bm",
];

function fail(msg, status = 400) {
  return { success: false, status, msg, data: null };
}

/** Cricket 4, football 1, tennis 2, table tennis 8 — not horse/greyhound. */
const BALL_SPORT_ETIDS = new Set([1, 2, 4, 8]);

function isMatchOddsMarket(req) {
  const gtype = String(req.gType || req.gtype || "").toLowerCase();
  if (
    [
      "match1",
      "bookmaker",
      "bm",
      "fancy",
      "fancy1",
      "session",
      "khado",
      "oddeven",
      "line",
    ].includes(gtype)
  ) {
    return false;
  }
  const mname = String(req.marketName || req.mname || "")
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  if (
    mname.includes("fancy") ||
    mname.includes("session") ||
    mname.includes("bookmaker") ||
    mname.includes("khado") ||
    mname.includes("line")
  ) {
    return false;
  }
  if (mname.includes("matchodd")) return true;
  return gtype === "match";
}

function matchOddsRateCapError(req, etid, odds) {
  if (!BALL_SPORT_ETIDS.has(Number(etid) || 0)) return null;
  if (!isMatchOddsMarket(req)) return null;
  if (!(Number(odds) > 10)) return null;
  return fail("Bet not accept Rate over 10.00");
}

const SPORT_ET_NAMES = {
  1: "Football",
  2: "Tennis",
  4: "Cricket",
  8: "Table Tennis",
};

const CASINO_GAME_LABELS = {
  superover: "Super Over",
  superover2: "Super Over2",
  superover3: "Super Over Mini",
  cricketv: "Cricket V",
  cricketv3: "Cricket V",
};

function etypeFromEtid(etid) {
  return SPORT_ET_NAMES[Number(etid)] || "Sports";
}

function isSportsMarketType(mtype) {
  const mt = String(mtype || "").toLowerCase();
  return SPORT_MARKET_TYPES.includes(mt) || mt === "bookmaker" || mt === "line";
}

function sportEventMeta(gmid, etid, row, peerRows) {
  let gname = String(row.event_name || "").trim();
  if (!gname || gname === gmid) {
    const peer = peerRows.find(
      (r) => String(r.gmid) === gmid && String(r.event_name || "").trim()
    );
    gname = String(peer?.event_name || gname || gmid).trim();
  }
  return {
    etid: Number(etid) || 0,
    etname: etypeFromEtid(etid),
    gmid: String(gmid),
    gname,
    iscc: 0,
    mdata: [],
  };
}

function casinoEventMeta(gtype, row) {
  const key = String(gtype || "").trim().toLowerCase();
  let iscc = 0;
  if (key === "cricketv" || key === "cricketv3") iscc = 1;
  else if (["superover", "superover2", "superover3"].includes(key)) iscc = 3;
  const label =
    CASINO_GAME_LABELS[key] ||
    String(row.event_name || "").trim() ||
    key;
  return {
    etid: 0,
    etname: "Casino",
    gmid: key,
    gname: label,
    iscc,
    mdata: [],
  };
}

function rowToCurrentBet(row) {
  const mt = String(row.market_type || "match").toLowerCase();
  const gtype =
    mt === "fancy" ? "fancy" : mt === "match1" ? "match1" : "match";
  const btype = String(row.otype || "back").toLowerCase().includes("lay")
    ? "lay"
    : "back";
  // Place Date: MM/DD/YYYY hh:mm:ss A in Asia/Kolkata (SPA / statement parity)
  const pdt = statementDtValue(row.placed_at);
  return {
    nat: row.nat,
    btype,
    gtype,
    urate: Number(row.odds) || 0,
    amt: Number(row.stake) || 0,
    bv: Number(row.odds) || 0,
    pdt,
    win: Number(row.profit) || 0,
    mid: row.mid,
    sid: row.sid,
    gmid: String(row.gmid || ""),
    etype: etypeFromEtid(row.etid),
    ename: row.event_name || "",
    mname: row.mname || "",
  };
}

export async function getCurrentBets(token, req) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);

  const gtypeRaw = req?.gtype;
  if (
    gtypeRaw === undefined ||
    gtypeRaw === null ||
    String(gtypeRaw).trim() === ""
  ) {
    return fail("Select Report Type !", 100);
  }
  const gtypeVal = String(gtypeRaw).trim();
  let sports;
  if (gtypeVal === "1" || gtypeVal === "1.0") sports = true;
  else if (gtypeVal === "2" || gtypeVal === "2.0") sports = false;
  else return fail("Select Report Type !", 100);

  let sql;
  let params;
  if (sports) {
    sql = `
      SELECT * FROM bets
      WHERE user_id = $1
        AND status IN ('pending', 'matched')
        AND lower(market_type) = ANY($2::text[])
        AND gmid IS NOT NULL AND gmid <> ''
      ORDER BY placed_at DESC, id DESC
      LIMIT 200`;
    params = [auth.user.id, SPORT_MARKET_TYPES];
  } else {
    sql = `
      SELECT * FROM bets
      WHERE user_id = $1
        AND status IN ('pending', 'matched')
        AND NOT (lower(market_type) = ANY($2::text[]))
      ORDER BY placed_at DESC, id DESC
      LIMIT 200`;
    params = [auth.user.id, SPORT_MARKET_TYPES];
  }

  const r = await query(sql, params);
  if (!r.rows.length) {
    return {
      success: true,
      status: 200,
      msg: "No Record Found.",
      data: [],
    };
  }
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: r.rows.map(rowToCurrentBet),
  };
}

export async function getMarketAnalysis(token) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const r = await query(
    `SELECT gmid, etid, mid, mname, market_type, otype, stake, liability, sid, oname, odds,
            event_name, nat
     FROM bets
     WHERE user_id = $1
       AND status IN ('pending', 'matched')
       AND gmid IS NOT NULL AND gmid <> ''
     ORDER BY gmid, mid, placed_at DESC
     LIMIT 500`,
    [auth.user.id]
  );
  const allRows = r.rows || [];
  const sportsRows = allRows.filter((row) =>
    isSportsMarketType(row.market_type)
  );
  const casinoRows = allRows.filter(
    (row) => !isSportsMarketType(row.market_type)
  );

  const byEvent = new Map();
  const midGroups = new Map();
  for (const row of sportsRows) {
    const gmid = String(row.gmid);
    const mid = Number(row.mid) || 0;
    const key = `${gmid}|${mid}`;
    if (!midGroups.has(key)) midGroups.set(key, []);
    midGroups.get(key).push(row);
    if (!byEvent.has(gmid)) {
      byEvent.set(gmid, sportEventMeta(gmid, row.etid, row, sportsRows));
    }
  }
  for (const [key, group] of midGroups) {
    const gmid = key.split("|")[0];
    const event = byEvent.get(gmid);
    if (!event) continue;
    const exp = midMarketTradeExposure(group);
    event.mdata.push({
      mname:
        String(group[0].mname || "").trim() ||
        String(group[0].market_type || "").trim() ||
        "Market",
      cntsoda: exp,
    });
  }

  const casinoMidGroups = new Map();
  for (const row of casinoRows) {
    const gtype = String(
      row.gmid || row.market_type || row.mname || ""
    )
      .trim()
      .toLowerCase();
    if (!gtype) continue;
    const mid = Number(row.mid) || 0;
    const key = `${gtype}|${mid}`;
    if (!casinoMidGroups.has(key)) casinoMidGroups.set(key, []);
    casinoMidGroups.get(key).push(row);
    if (!byEvent.has(gtype)) {
      byEvent.set(gtype, casinoEventMeta(gtype, row));
    }
  }
  for (const [key, group] of casinoMidGroups) {
    const gtype = key.split("|")[0];
    const event = byEvent.get(gtype);
    if (!event) continue;
    const exp = midMarketTradeExposure(group);
    const mid = Number(group[0].mid) || 0;
    const label = String(event.gname || gtype);
    const mname = mid ? `${label} / R.No : ${mid}` : label;
    event.mdata.push({ mname, cntsoda: exp });
  }

  const t1 = [...byEvent.values()].filter(
    (item) => Array.isArray(item.mdata) && item.mdata.length > 0
  );
  return {
    success: true,
    status: 200,
    msg: t1.length ? "Success" : "No Record Found.",
    data: { t1 },
  };
}

function validateStakeLimits(req, stake) {
  let minStake = num(req.min);
  let maxStake = num(req.max);
  // Scrape / sports-bet-slip DEFAULT_MIN parity when market/req min missing.
  if (!(minStake > 0)) minStake = 100;
  if (minStake > 0 && stake + 0.001 < minStake) {
    return fail("Min Max stake problem.");
  }
  if (maxStake > 0 && stake > maxStake + 0.001) {
    return fail("Min Max stake problem.");
  }
  return null;
}

function midEquals(a, b) {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  if (!sa || !sb) return false;
  if (sa === sb) return true;
  const na = Math.trunc(num(sa));
  const nb = Math.trunc(num(sb));
  return na > 0 && na === nb;
}

function natKey(v) {
  return String(v || "")
    .trim()
    .toLowerCase()
    .replace(/^\d+\.\s*/, "")
    .replace(/\s+/g, " ");
}

/**
 * Racing MATCH_ODDS / MATCH_BET odds cells often send psid=0 as sectionId.
 * Resolve real section.sid from cached board via nat / sno.
 */
function resolvePlaceSid(req, { gmid, mid, etid }) {
  const raw = Math.trunc(
    num(
      req.sectionId ??
        req.sid ??
        req.selectionId ??
        req.SelectionId ??
        req.sno
    )
  );
  if (raw > 0) return raw;

  const markets = getSportBoard(gmid, etid);
  if (!markets?.length) return 0;
  const market = markets.find((m) => midEquals(m?.mid ?? m?.marketId, mid));
  if (!market) return 0;
  const sections = market.section || market.s || [];
  const wantNat = natKey(req.sectionName || req.nat || req.runnerName || req.rname);
  const wantSno = Math.trunc(num(req.sno ?? req.psrno ?? req.cno));

  if (wantNat) {
    for (const sec of sections) {
      if (!sec || typeof sec !== "object") continue;
      const nats = [sec.nat, sec.rname, sec.sectionName].map(natKey).filter(Boolean);
      if (!nats.some((n) => n === wantNat || n.includes(wantNat) || wantNat.includes(n))) {
        continue;
      }
      const sid = Math.trunc(num(sec.sid ?? sec.sectionId));
      if (sid > 0) return sid;
    }
  }
  if (wantSno > 0) {
    for (const sec of sections) {
      if (!sec || typeof sec !== "object") continue;
      const sno = Math.trunc(num(sec.sno ?? sec.psrno ?? sec.cno));
      if (sno !== wantSno) continue;
      const sid = Math.trunc(num(sec.sid ?? sec.sectionId));
      if (sid > 0) return sid;
    }
  }
  return 0;
}

export async function placeBet(token, req, meta = {}) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const user = auth.user;
  if (isDemoAccount(user, token)) return fail(DEMO_PLACE_BLOCK_MSG);
  if (user.bet_locked) return fail("Bet Not Confirm Check Balance.");

  const stake = num(req.amount ?? req.stake ?? req.amt);
  if (!(stake > 0)) return fail("Bet Not Confirm Check Balance.");

  const limitErr = validateStakeLimits(req, stake);
  if (limitErr) return limitErr;
  const boardErr = validateSportPlaceAgainstBoard(req, stake);
  if (boardErr) return boardErr;

  const odds = num(req.uRate ?? req.oRate ?? req.odds ?? req.urate ?? req.rate);
  const volume = num(req.size ?? req.bhav ?? req.volume);
  const betType = String(req.betType || req.otype || req.btype || "back");
  const profitGtype = sportProfitGtype(req);
  const { marketType: storedMarketType, oname: metaOname } = sportPlaceMeta(req);
  let oname = metaOname;
  const liability = sportLiability(betType, stake, odds, profitGtype, volume);
  const profit = sportProfit(betType, stake, odds, profitGtype, volume);
  const isLay = String(betType).toLowerCase().includes("lay");

  const gmid = String(req.gameId || req.gmid || "");
  const mid = Math.trunc(num(req.marketId ?? req.mid));
  const etid =
    req.etid != null && String(req.etid).trim() !== ""
      ? Math.trunc(num(req.etid))
      : 0;
  const rateCapErr = matchOddsRateCapError(req, etid, odds);
  if (rateCapErr) return rateCapErr;
  let sid = resolvePlaceSid(req, { gmid, mid, etid });
  // Ensure board is warm for racing (etid 10/65) when SPA sent psid=0
  if (!(sid > 0) && gmid && mid && (etid === 10 || etid === 65 || etid === 0)) {
    try {
      const { fetchGameBoard } = await import("./oddsBridge.js");
      const board = await fetchGameBoard("gamedata", etid || 10, gmid);
      const markets = Array.isArray(board?.body?.data) ? board.body.data : null;
      if (markets?.length) {
        const { storeSportBoard } = await import("./sportsSettle.js");
        storeSportBoard(gmid, etid || 10, markets);
        sid = resolvePlaceSid(req, { gmid, mid, etid: etid || 10 });
      }
    } catch {
      /* ignore */
    }
  }
  if (!(sid > 0)) {
    console.warn(
      "[placebet] missing sid",
      JSON.stringify({
        gmid,
        mid,
        etid,
        sectionId: req.sectionId ?? req.sid,
        nat: req.sectionName || req.nat,
        mname: req.marketName || req.mname,
      })
    );
    return fail("Bet Not Confirm.");
  }

  try {
    const wallet = await withTransaction(async (client) => {
      const uRes = await client.query(
        `SELECT * FROM users WHERE id = $1 AND status = 'active' FOR UPDATE`,
        [user.id]
      );
      if (!uRes.rows.length) throw Object.assign(new Error("Please Login"), { code: 401 });
      const lockedUser = uRes.rows[0];
      if (lockedUser.bet_locked) {
        throw Object.assign(new Error("Bet Not Confirm Check Balance."), { code: 400 });
      }

      const openRes = await client.query(
        `SELECT gmid, mid, sid, etid, mname, market_type, otype, stake, liability,
                oname, odds, nat, event_name
         FROM bets
         WHERE user_id = $1 AND status IN ('pending', 'matched')`,
        [user.id]
      );
      const openRows = openRes.rows;
      const projRow = {
        gmid,
        mid,
        sid,
        etid,
        mname: String(req.marketName || req.mname || ""),
        market_type: storedMarketType,
        otype: isLay ? "lay" : "back",
        stake,
        liability,
        odds,
        oname,
        nat: String(req.sectionName || req.nat || ""),
        event_name: String(req.eventName || req.ename || ""),
      };
      const oldExp = exposureFromOpenRows(openRows);
      const newExp = exposureFromOpenRows([...openRows, projRow]);
      const lockDelta = Math.round((newExp - oldExp) * 100) / 100;
      const balance = num(lockedUser.balance);
      const available = Math.round((balance - oldExp) * 100) / 100;
      if (lockDelta > 0 && lockDelta > available + 0.001) {
        throw Object.assign(new Error("Bet Not Confirm Check Balance."), {
          code: 400,
        });
      }

      // Match-book peer sids → oname r:1,2 (varchar 16)
      try {
        if (
          ["match", "match1", "bookmaker"].includes(storedMarketType) ||
          ["match", "match1", "bookmaker"].includes(profitGtype)
        ) {
          let peers = peerSidsFromRows([
            projRow,
            ...openRows.filter((r) => Math.trunc(num(r.mid)) === mid),
          ]);
          if (peers.length < 2) {
            try {
              const markets = getSportBoard(gmid, etid);
              const m = (markets || []).find(
                (x) => Math.trunc(num(x?.mid ?? x?.marketId)) === mid
              );
              const sections = m?.section || m?.s || [];
              for (const sec of sections) {
                const s = Math.trunc(num(sec?.sid ?? sec?.sectionId));
                if (s && !peers.includes(s)) peers.push(s);
              }
              peers = [...new Set(peers)].sort((a, b) => a - b);
            } catch {
              /* ignore */
            }
          }
          if (peers.length < 2 && (sid === 1 || sid === 2)) {
            const peer = sid === 1 ? 2 : 1;
            peers = [Math.min(sid, peer), Math.max(sid, peer)];
          }
          const encoded = encodeRunnerSidsLocal(peers);
          if (encoded) oname = encoded;
        }
      } catch {
        /* ignore */
      }

      await client.query(
        `INSERT INTO bets (
           user_id, gmid, mid, sid, etid, nat, mname, market_type, event_name,
           otype, oname, odds, stake, liability, profit, status, client_ip
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pending',$16
         )`,
        [
          user.id,
          gmid,
          mid || null,
          sid,
          etid || null,
          String(req.sectionName || req.nat || ""),
          String(req.marketName || req.mname || "MATCH_ODDS"),
          storedMarketType,
          String(req.eventName || req.ename || ""),
          isLay ? "lay" : "back",
          oname,
          odds,
          stake,
          liability,
          profit,
          meta.ip || "",
        ]
      );

      const allOpen = await client.query(
        `SELECT gmid, mid, sid, etid, mname, market_type, otype, stake, liability,
                oname, odds, nat, event_name
         FROM bets
         WHERE user_id = $1
           AND status IN ('pending', 'matched')
           AND gmid IS NOT NULL
           AND TRIM(gmid) <> ''`,
        [user.id]
      );
      const exp = exposureFromOpenRows(allOpen.rows);
      await client.query(
        `UPDATE users SET exposure = $1, updated_at = NOW() WHERE id = $2`,
        [exp, user.id]
      );
      const fresh = await client.query(`SELECT * FROM users WHERE id = $1`, [
        user.id,
      ]);
      return fresh.rows[0];
    });

    return {
      success: true,
      status: 200,
      msg: "Bet placed successfully",
      data: rowToLogin(wallet, token),
    };
  } catch (e) {
    const code = e.code === 401 ? 401 : 400;
    const msg =
      e.code === 401 || e.code === 400
        ? e.message
        : "Bet Not Confirm.";
    if (e.code !== 401 && e.code !== 400) {
      console.error("[placebet]", e);
    }
    return fail(msg, code);
  }
}

export async function userdataPayload(token) {
  const auth = await getUserByToken(token);
  if (!auth) return null;
  const user = { ...auth.user };
  // SoftAPI crash/slot session: header Bal = remainder + in-game credit.
  try {
    const ws = await query(
      `SELECT remainder, last_credit FROM softapi_wallet_state WHERE user_id = $1`,
      [user.id]
    );
    if (ws.rows.length) {
      const rem = Number(ws.rows[0].remainder) || 0;
      const credit = Number(ws.rows[0].last_credit) || 0;
      const held = Math.round((rem + credit) * 100) / 100;
      const site = Number(user.balance) || 0;
      user.balance = Math.max(site, held);
    }
  } catch {
    /* table may be missing briefly */
  }
  return rowToLogin(user, token);
}
