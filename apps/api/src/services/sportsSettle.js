import { query, withTransaction } from "../db/pool.js";
import { exposureFromOpenRows, num } from "./exposure.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  footballHasAutosettle,
  isCricketMeterMarket,
  racketHasAutosettle,
} from "./sportMarketSuspend.js";

const SPORT_TYPES = [
  "match",
  "match1",
  "fancy",
  "fancy1",
  "session",
  "khado",
  "oddeven",
  "bookmaker",
  "line",
  "fancy2",
  "meter",
];
const MATCH_TYPES = new Set(["match", "match1", "bookmaker", "line"]);

/** In-memory last gamedata board for placebet locks. */
const sportBoardMem = new Map(); // key etid:gmid -> { at, markets }

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SPORT_MARKETS_DISK = path.resolve(
  __dirname,
  "../../../../settle_sidecar/data/sport_markets"
);

/** Persist board for Crex/Flashscore never-false OPEN guards (pack format). */
function persistSportMarketsDisk(gmid, etid, markets) {
  try {
    const e = String(Math.trunc(num(etid)) || 4);
    const g = String(gmid || "").trim();
    if (!g || !Array.isArray(markets) || !markets.length) return;
    const dir = path.join(SPORT_MARKETS_DISK, e);
    fs.mkdirSync(dir, { recursive: true });
    const payload = JSON.stringify({ data: markets, at: Date.now() });
    fs.writeFileSync(path.join(dir, `${g}.json`), payload);
  } catch {
    /* ignore disk errors */
  }
}

export function storeSportBoard(gmid, etid, markets) {
  const g = String(gmid || "").trim();
  const e = Math.trunc(num(etid));
  if (!g || !e || !Array.isArray(markets) || !markets.length) return;
  sportBoardMem.set(`${e}:${g}`, { at: Date.now(), markets });
  persistSportMarketsDisk(g, e, markets);
}

function readSportMarketsDisk(gmid, etid) {
  const g = String(gmid || "").trim();
  if (!g) return null;
  const tryEtids = [];
  const e = Math.trunc(num(etid));
  if (e) tryEtids.push(String(e));
  // Common sport etids — MATCH_ODDS peers often live under the page etid (1=soccer…).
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
  return null;
}

export function getSportBoard(gmid, etid, { allowDisk = true } = {}) {
  const g = String(gmid || "").trim();
  const e = Math.trunc(num(etid));
  if (!g) return null;
  if (e) {
    const hit = sportBoardMem.get(`${e}:${g}`);
    if (hit && Date.now() - hit.at < 120_000) return hit.markets;
  }
  for (const [k, v] of sportBoardMem) {
    if (k.endsWith(`:${g}`) && Date.now() - v.at < 120_000) return v.markets;
  }
  // Flask parity: fall back to settle_sidecar disk snapshot so userbook/placebet
  // still resolve MATCH_ODDS peer sids after mem TTL (oname r:… often won't fit varchar 16).
  // Racing settle must pass allowDisk:false — stale disk boards cause wrong cloth matches.
  if (!allowDisk) return null;
  return readSportMarketsDisk(g, e);
}

function isBookmakerBoard(market) {
  const mname = String(market?.mname || market?.marketName || "").toLowerCase();
  return mname.includes("book") || mname.includes("tied");
}

/**
 * Winning sids when market is resulted.
 * null = still open; empty Set = void; Set = winners.
 * NEVER-AGAIN: SUSPENDED flash with lone ACTIVE on MATCH_ODDS is NOT a result.
 */
export function marketWinningSids(market) {
  if (!market || typeof market !== "object") return null;
  const status = String(market.status || "").toUpperCase();
  const sections = market.section || market.s || [];
  if (!Array.isArray(sections) || !sections.length) return null;

  const winners = [];
  for (const sec of sections) {
    if (!sec || typeof sec !== "object") continue;
    const gs = String(sec.gstatus || "").toUpperCase();
    if (gs === "WINNER" || gs === "WON") {
      const sid = Math.trunc(num(sec.sid ?? sec.sectionId));
      if (sid) winners.push(sid);
    }
  }
  if (winners.length >= 1) return new Set(winners);

  if (!["CLOSED", "SETTLED", "COMPLETED", "SUSPENDED"].includes(status)) {
    return null;
  }

  const gsRaw = market.gscode;
  if (
    ["CLOSED", "SETTLED", "COMPLETED"].includes(status) &&
    gsRaw != null &&
    Math.trunc(num(gsRaw)) === 0
  ) {
    // CBTF + racing: never void on CLOSED/gscode0 without explicit WINNER
    const gmidHint = Math.trunc(num(market.gmid));
    if (gmidHint >= 912000000 && gmidHint < 919000000) return null;
    const etHint = Math.trunc(num(market.etid));
    if (etHint === 10 || etHint === 65) return null;
    return new Set(); // void (non-racing only)
  }

  if (status === "SUSPENDED" && !isBookmakerBoard(market)) return null;
  if (status === "SUSPENDED" && gsRaw != null && Math.trunc(num(gsRaw)) === 1) {
    return null;
  }

  const active = sections
    .filter(
      (sec) =>
        sec &&
        typeof sec === "object" &&
        String(sec.gstatus || "").toUpperCase() === "ACTIVE" &&
        Math.trunc(num(sec.sid ?? sec.sectionId))
    )
    .map((sec) => Math.trunc(num(sec.sid ?? sec.sectionId)));
  if (active.length !== 1) return null;
  const winSid = active[0];
  const others = sections.filter(
    (s) => s && Math.trunc(num(s.sid ?? s.sectionId)) !== winSid
  );
  if (!others.length) return new Set([winSid]);
  if (
    others.every((s) =>
      ["SUSPENDED", "REMOVED", "CLOSED"].includes(
        String(s.gstatus || "").toUpperCase()
      )
    )
  ) {
    return new Set([winSid]);
  }
  return null;
}

/** Winner runner names for A/C statement popup (not sids). */
export function marketWinningNats(market) {
  if (!market || typeof market !== "object") return [];
  const sections = market.section || market.s || [];
  const nats = [];
  const seen = new Set();
  for (const sec of sections) {
    if (!sec || typeof sec !== "object") continue;
    const gs = String(sec.gstatus || "").toUpperCase();
    if (gs !== "WINNER" && gs !== "WON") continue;
    const nat = String(sec.nat || "").trim();
    if (!nat) continue;
    const k = nat.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    nats.push(nat);
  }
  if (nats.length) return nats;
  // Fallback: map winning sids → nat
  const wins = marketWinningSids(market);
  if (!wins || !wins.size) return [];
  for (const sec of sections) {
    const sid = Math.trunc(num(sec?.sid ?? sec?.sectionId));
    if (!wins.has(sid)) continue;
    const nat = String(sec?.nat || "").trim();
    if (!nat) continue;
    const k = nat.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    nats.push(nat);
  }
  return nats;
}

function sportsWinCredit(row) {
  const stored = num(row.profit);
  if (stored > 0) return Math.round(stored * 100) / 100;
  const stake = num(row.stake);
  const odds = num(row.odds);
  const otype = String(row.otype || "back").toLowerCase();
  const mtype = String(row.market_type || "match").toLowerCase();
  if (otype === "lay") return Math.round(stake * 100) / 100;
  if (mtype === "match1" || mtype === "bookmaker") {
    if (1 < odds && odds < 2) return Math.round(stake * (odds - 1));
    return Math.round((odds * stake) / 100);
  }
  if (["fancy", "fancy1", "session", "oddeven", "khado", "fancy2", "meter"].includes(mtype)) {
    let pct = odds;
    const oname = String(row.oname || "").trim();
    if (oname && !oname.startsWith("r:") && !oname.startsWith("k:")) {
      const vol = Number(oname);
      // Size % only — reject feed liquidity (e.g. 500000) that inflates P/L.
      if (Number.isFinite(vol) && vol > 0 && vol < 10000 && mtype === "fancy") {
        pct = vol;
      }
    }
    if (!(pct > 0) || pct >= 10000) pct = odds > 0 && odds < 10000 ? odds : 100;
    return Math.round((pct * stake) / 100);
  }
  return odds > 1
    ? Math.round(stake * (odds - 1) * 100) / 100
    : Math.round(stake * 100) / 100;
}

let settleRemarkReady = null;
async function ensureSettleRemarkColumn(client) {
  if (settleRemarkReady === true) return true;
  try {
    const q = client?.query ? client.query.bind(client) : query;
    await q(`ALTER TABLE bets ADD COLUMN IF NOT EXISTS settle_remark text`);
    settleRemarkReady = true;
    return true;
  } catch (e) {
    settleRemarkReady = false;
    console.warn("[sports-settle] settle_remark ensure:", e.message);
    return false;
  }
}

export async function settleSportsMarketBets(
  gmid,
  mid,
  winningSids,
  { voidMarket = false, winnerNats = null } = {}
) {
  const g = String(gmid || "").trim();
  const m = Math.trunc(num(mid));
  if (!g || !(m > 0)) return 0;
  if (!voidMarket && (!(winningSids instanceof Set) || winningSids.size === 0)) {
    // NEVER-AGAIN: empty winners must not mass-lose
    console.warn(
      `[sports-settle] skip empty winners gmid=${g} mid=${m}`
    );
    return 0;
  }

  await ensureSettleRemarkColumn();

  const open = await query(
    `SELECT id, user_id, sid, nat, stake, profit, liability, otype, market_type, odds, oname
     FROM bets
     WHERE gmid = $1 AND mid = $2 AND status IN ('pending', 'matched')
       AND lower(COALESCE(market_type::text, '')) = ANY($3::text[])`,
    [g, m, SPORT_TYPES]
  );
  if (!open.rows.length) return 0;

  const resultNatJoined = Array.isArray(winnerNats)
    ? winnerNats.map((n) => String(n).trim()).filter(Boolean).join(", ")
    : "";
  let stampedNats = resultNatJoined;
  if (!stampedNats && winningSids instanceof Set && winningSids.size) {
    const seen = new Set();
    const nats = [];
    for (const bet of open.rows) {
      if (!winningSids.has(Math.trunc(num(bet.sid)))) continue;
      const n = String(bet.nat || "").trim();
      if (!n) continue;
      const k = n.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      nats.push(n);
    }
    stampedNats = nats.join(", ");
  }
  if (!stampedNats && winningSids instanceof Set && winningSids.size) {
    try {
      const extra = await query(
        `SELECT nat FROM bets
         WHERE gmid::text = $1::text AND mid::bigint = $2::bigint
           AND sid::bigint = ANY($3::bigint[])
           AND nat IS NOT NULL AND BTRIM(nat) <> ''
         LIMIT 8`,
        [g, m, [...winningSids]]
      );
      const seen = new Set();
      const nats = [];
      for (const r of extra.rows || []) {
        const n = String(r.nat || "").trim();
        const k = n.toLowerCase();
        if (!n || seen.has(k)) continue;
        seen.add(k);
        nats.push(n);
      }
      stampedNats = nats.join(", ");
    } catch {
      /* ignore */
    }
  }

  let settled = 0;
  for (const bet of open.rows) {
    try {
      await withTransaction(async (client) => {
        const lock = await client.query(
          `SELECT * FROM bets WHERE id = $1 AND status IN ('pending','matched') FOR UPDATE`,
          [bet.id]
        );
        if (!lock.rows.length) return;
        const row = lock.rows[0];
        const u = await client.query(
          `SELECT * FROM users WHERE id = $1 FOR UPDATE`,
          [row.user_id]
        );
        if (!u.rows.length) return;
        const user = u.rows[0];
        let bal = num(user.balance);
        const before = bal;
        const otype = String(row.otype || "back").toLowerCase();
        const stake = num(row.stake);
        const liability = num(row.liability || stake);
        let status;
        let pnl = 0;
        if (voidMarket) {
          status = "cancelled";
        } else {
          const sid = Math.trunc(num(row.sid));
          const selectionWon = winningSids.has(sid);
          const betWon = otype === "lay" ? !selectionWon : selectionWon;
          status = betWon ? "won" : "lost";
          if (betWon) {
            pnl = sportsWinCredit(row);
            bal = Math.round((bal + pnl) * 100) / 100;
          } else {
            pnl = otype === "back" ? -Math.abs(stake) : -Math.abs(liability);
            bal = Math.round((bal + pnl) * 100) / 100;
          }
        }
        await client.query(
          `UPDATE bets SET status = $1, settled_at = NOW(),
             settle_remark = $2, result_nat = COALESCE(NULLIF($3, ''), result_nat)
           WHERE id = $4`,
          [
            status,
            voidMarket
              ? "void"
              : `winners=${[...winningSids].join(",")}`,
            stampedNats,
            row.id,
          ]
        );
        await client.query(
          `UPDATE users SET balance = $1, updated_at = NOW() WHERE id = $2`,
          [bal, user.id]
        );
          await client.query(
          `INSERT INTO wallet_transactions
             (user_id, txn_type, amount, balance_before, balance_after, remark, status)
           VALUES ($1,$2,$3,$4,$5,$6,'approved')`,
          [
            user.id,
            pnl >= 0 ? "bet_credit" : "bet_debit",
            pnl,
            before,
            bal,
            `${g} mid=${m} ${status}`.slice(0, 400),
          ]
        );
        const openRows = await client.query(
          `SELECT gmid, mid, sid, etid, mname, market_type, otype, stake, liability,
                  oname, odds, nat, event_name
           FROM bets WHERE user_id = $1 AND status IN ('pending','matched')`,
          [user.id]
        );
        const exp = exposureFromOpenRows(openRows.rows);
        await client.query(
          `UPDATE users SET exposure = $1, updated_at = NOW() WHERE id = $2`,
          [exp, user.id]
        );
      });
      settled += 1;
    } catch (e) {
      console.error("[sports-settle] bet", bet.id, e.message);
    }
  }
  if (settled && stampedNats) {
    try {
      const { persistMarketResultNat } = await import("./statement.js");
      await persistMarketResultNat(
        g,
        m,
        stampedNats.split(",").map((s) => s.trim()).filter(Boolean)
      );
    } catch {
      /* ignore */
    }
  }
  return settled;
}

/** Process gamedataPrivate market list — L1 host rem/winner settle. */
export async function processGamedataMarkets(markets, { gmid, etid } = {}) {
  const g = String(gmid || "").trim();
  if (!g || !Array.isArray(markets)) return 0;
  storeSportBoard(g, etid, markets);
  let settled = 0;
  for (const market of markets) {
    if (!market || typeof market !== "object") continue;
    const mid = Math.trunc(num(market.mid ?? market.marketId));
    if (!(mid > 0)) continue;
    const mname = String(market.mname || "").toLowerCase();
    const gtype = String(market.gtype || market.gType || "").toLowerCase();
    // Board mname is often "Normal" / "Over By Over" with gtype=fancy — not "fancy".
    const isFancy =
      mname.includes("fancy") ||
      mname.includes("session") ||
      mname.includes("odd even") ||
      mname.includes("oddeven") ||
      mname === "normal" ||
      mname.includes("over by over") ||
      gtype === "fancy" ||
      gtype === "fancy1" ||
      gtype === "session" ||
      gtype === "khado" ||
      gtype === "meter";
    // Match/BM runner settle from WINNER flags / final board
    if (!isFancy) {
      const wins = marketWinningSids(market);
      if (wins === null) continue;
      const winnerNats = marketWinningNats(market);
      if (wins.size === 0) {
        // NEVER orphan-void HR/GH/CBTF/TT — no winner on board must wait (staff).
        const et = Math.trunc(Number(etid) || 0);
        const gNum = Math.trunc(num(g));
        const isCbtf = gNum >= 912000000 && gNum < 919000000;
        if (et === 10 || et === 65 || et === 8 || et === 5 || isCbtf) {
          console.warn(
            `[sports-settle] skip void gmid=${g} mid=${mid} etid=${etid}`
          );
          continue;
        }
        settled += await settleSportsMarketBets(g, mid, wins, {
          voidMarket: true,
        });
      } else {
        settled += await settleSportsMarketBets(g, mid, wins, { winnerNats });
        const natsForPopup =
          winnerNats.length
            ? winnerNats
            : [...wins]
                .map((sid) => {
                  for (const sec of market.section || market.s || []) {
                    if (Math.trunc(num(sec?.sid ?? sec?.sectionId)) === sid) {
                      return String(sec?.nat || "").trim();
                    }
                  }
                  return "";
                })
                .filter(Boolean);
        if (natsForPopup.length) {
          try {
            const { persistMarketResultNat } = await import("./statement.js");
            await persistMarketResultNat(g, mid, natsForPopup);
          } catch {
            /* ignore */
          }
        }
      }
      continue;
    }
    // Fancy rem path — cricket (etid=4): NEVER settle from board rem.
    // Premature CREX/exchange rem caused wrong payouts (2026-08-13).
    // Over/session run lines settle only via Python scorecard latch.
    const et = Math.trunc(Number(etid) || 0);
    if (et === 4) {
      continue;
    }
    // Fancy: rem declare line (integer) — settle yes/no style via sid if rem present
    const rem = String(market.rem || market.result || "").trim();
    const remNum = Number(rem.replace(/[^\d.]/g, ""));
    if (!(remNum > 0) && !/declare|result|settled/i.test(rem)) continue;
    // Only settle fancy when market CLOSED/SETTLED
    const st = String(market.status || "").toUpperCase();
    if (!["CLOSED", "SETTLED", "COMPLETED"].includes(st)) continue;
    // For normal fancy run lines: back wins if result >= line (odds field)
    const fancyOpen = await query(
      `SELECT * FROM bets
       WHERE gmid = $1 AND mid = $2 AND status IN ('pending','matched')
         AND (
           lower(market_type) = ANY($3::text[])
           OR lower(COALESCE(mname,'')) LIKE '%fancy%'
         )`,
      [g, mid, ["fancy", "fancy1", "session", "oddeven", "khado", "fancy2", "meter"]]
    );
    for (const bet of fancyOpen.rows) {
      const line = num(bet.odds);
      const otype = String(bet.otype || "back").toLowerCase();
      let won;
      if (["fancy1", "session", "oddeven"].includes(String(bet.market_type || "").toLowerCase())) {
        // binary — need explicit WINNER on section; skip if only rem number without sid
        const wins = marketWinningSids(market);
        if (!wins || !wins.size) continue;
        const sel = wins.has(Math.trunc(num(bet.sid)));
        won = otype === "lay" ? !sel : sel;
      } else if (remNum > 0 && line > 0) {
        // Over-run fancy: never settle from exchange rem alone (CREX/board can
        // declare early). Scorecard over-latch lives in Python settle paths.
        const nat = String(bet.nat || "");
        if (
          /(?:only\s+)?\d+(?:\.\d+)?\s+overs?\s+runs?/i.test(nat) ||
          /\d+(?:\.\d+)?\s+balls?\s+runs?/i.test(nat)
        ) {
          continue;
        }
        const hit = remNum >= line;
        won = otype === "lay" ? !hit : hit;
      } else continue;

      try {
        await withTransaction(async (client) => {
          const lock = await client.query(
            `SELECT * FROM bets WHERE id = $1 AND status IN ('pending','matched') FOR UPDATE`,
            [bet.id]
          );
          if (!lock.rows.length) return;
          const row = lock.rows[0];
          const u = await client.query(
            `SELECT * FROM users WHERE id = $1 FOR UPDATE`,
            [row.user_id]
          );
          if (!u.rows.length) return;
          let bal = num(u.rows[0].balance);
          const before = bal;
          let pnl = 0;
          const status = won ? "won" : "lost";
          if (won) {
            pnl = sportsWinCredit(row);
            bal = Math.round((bal + pnl) * 100) / 100;
          } else {
            pnl =
              String(row.otype).toLowerCase() === "lay"
                ? -Math.abs(num(row.liability))
                : -Math.abs(num(row.stake));
            bal = Math.round((bal + pnl) * 100) / 100;
          }
          await client.query(
            `UPDATE bets SET status=$1, settled_at=NOW(),
               settle_remark=$2
             WHERE id=$3`,
            [status, `fancy rem=${rem || remNum}`, row.id]
          );
          if (remNum > 0) {
            try {
              await client.query(
                `UPDATE bets SET result_run = $1 WHERE id = $2 AND result_run IS NULL`,
                [remNum, row.id]
              );
            } catch {
              /* result_run column may be missing until ALTER */
            }
          }
          await client.query(`UPDATE users SET balance=$1 WHERE id=$2`, [
            bal,
            row.user_id,
          ]);
          await client.query(
            `INSERT INTO wallet_transactions
               (user_id, txn_type, amount, balance_before, balance_after, remark, status)
             VALUES ($1,$2,$3,$4,$5,$6,'approved')`,
            [
              row.user_id,
              pnl >= 0 ? "bet_credit" : "bet_debit",
              pnl,
              before,
              bal,
              `fancy ${g} mid=${mid}`,
            ]
          );
          const openRows = await client.query(
            `SELECT gmid, mid, sid, etid, mname, market_type, otype, stake, liability,
                    oname, odds, nat, event_name
             FROM bets WHERE user_id=$1 AND status IN ('pending','matched')`,
            [row.user_id]
          );
          const exp = exposureFromOpenRows(openRows.rows);
          await client.query(`UPDATE users SET exposure=$1 WHERE id=$2`, [
            exp,
            row.user_id,
          ]);
        });
        settled += 1;
      } catch (e) {
        console.error("[sports-settle fancy]", bet.id, e.message);
      }
    }
  }
  if (settled) {
    console.log(`[sports-settle] gmid=${g} settled=${settled}`);
  }
  return settled;
}

const GAME_STATUS_FAIL = {
  success: false,
  status: 400,
  msg: "Bet Not Confirm Check Game Status.",
  data: null,
};

function placeProbe(req, market) {
  return {
    mname: String(
      (market && (market.mname || market.marketName)) ||
        req.marketName ||
        req.mname ||
        req.market ||
        ""
    ).trim(),
    gtype: String(
      (market && (market.gtype || market.gType)) ||
        req.gType ||
        req.gtype ||
        ""
    ).trim(),
  };
}

function unsettledSportPlaceBlocked(etid, req, market) {
  const et = Math.trunc(Number(etid) || 0);
  const probe = placeProbe(req, market);
  if (isCricketMeterMarket(probe) && (et === 4 || et === 0)) return true;
  if (!probe.mname) return false;
  if (et === 1) return !footballHasAutosettle(probe);
  if (et === 2 || et === 5 || et === 8) return !racketHasAutosettle(probe);
  return false;
}

/** Validate sport placebet against live/cached board (gscode + min/max). */
export function validateSportPlaceAgainstBoard(req, stake) {
  const gmid = String(req.gameId || req.gmid || "").trim();
  const mid = Math.trunc(num(req.marketId ?? req.mid));
  const sid = Math.trunc(num(req.sectionId ?? req.sid));
  const etid = Math.trunc(num(req.etid));
  if (!gmid || !mid) return null;

  const reqGtype = String(req.gType || req.gtype || "").trim().toLowerCase();
  const reqMname = String(req.marketName || req.mname || req.market || "")
    .trim()
    .toLowerCase();
  // FT / tennis / TT non-autosettle: reject immediately (no live wait / spinner).
  if (unsettledSportPlaceBlocked(etid, req, null)) {
    return { ...GAME_STATUS_FAIL };
  }

  const markets = getSportBoard(gmid, etid);
  if (!markets?.length) return null; // no board → don't false-reject

  const market = markets.find((m) => Math.trunc(num(m.mid)) === mid);
  if (!market) return null;

  if (unsettledSportPlaceBlocked(etid, req, market)) {
    return { ...GAME_STATUS_FAIL };
  }

  // Stone/Python parity: market status=SUSPENDED alone is NOT a lock when
  // gscode stays 1 (Bookmaker / Tied / MATCH_ODDS flash). SPA locks on gscode.
  const mstatus = String(market.status || market.gstatus || "")
    .trim()
    .toUpperCase();
  if (
    ["CLOSED", "REMOVED", "LOCKED", "SETTLED", "COMPLETED"].includes(mstatus)
  ) {
    return { success: false, status: 400, msg: "Bet Not Confirm Check Game Status.", data: null };
  }
  const mgscode =
    market.gscode != null ? Math.trunc(num(market.gscode)) : 1;
  if (mgscode !== 1) {
    return { success: false, status: 400, msg: "Bet Not Confirm Check Game Status.", data: null };
  }
  if (sid) {
    const sections = market.section || market.s || [];
    for (const sec of sections) {
      if (!sec || typeof sec !== "object") continue;
      if (Math.trunc(num(sec.sid ?? sec.sectionId ?? sec.sno)) !== sid) continue;
      const sg =
        sec.gscode != null ? Math.trunc(num(sec.gscode)) : 1;
      if (sg !== 1) {
        return {
          success: false,
          status: 400,
          msg: "Bet Not Confirm Check Game Status.",
          data: null,
        };
      }
      // gscode==1: SUSPENDED label is a flash — only hard locks / ball-running.
      const gst = String(sec.gstatus || sec.status || "")
        .trim()
        .toUpperCase();
      if (
        ["CLOSED", "REMOVED", "LOCKED", "SETTLED", "COMPLETED"].includes(gst) ||
        gst.includes("BALL RUN") ||
        gst.replace(/\s+/g, "") === "BALLRUNNING"
      ) {
        return {
          success: false,
          status: 400,
          msg: "Bet Not Confirm Check Game Status.",
          data: null,
        };
      }
      break;
    }
  }

  let minStake = num(market.min);
  let maxStake = num(market.max);
  const gtype = String(market.gtype || market.gType || "").toLowerCase();
  // MATCH_ODDS: SPA header Max uses iplay ? maxb : umaxbof (not market.max).
  // Example GH: market.max=2000, umaxbof=10000 → UI "Max: 10K"; reject on 2000 was wrong.
  if (gtype === "match") {
    const iplay =
      market.iplay === true ||
      market.iplay === 1 ||
      market.iplay === "1" ||
      String(market.iplay || "").toLowerCase() === "true";
    let displayMax = iplay ? num(market.maxb) : num(market.umaxbof);
    if (!(displayMax > 0)) {
      displayMax = num(market.umaxbof) || num(market.maxb) || maxStake;
    }
    if (displayMax > 0) maxStake = displayMax;
  } else if (!(maxStake > 0) && (gtype === "match1" || gtype === "match")) {
    maxStake = num(market.maxb) || num(market.umaxbof) || maxStake;
  }
  if (sid) {
    for (const sec of market.section || market.s || []) {
      if (!sec || typeof sec !== "object") continue;
      if (Math.trunc(num(sec.sid ?? sec.sectionId)) !== sid) continue;
      if (num(sec.min) > 0) minStake = num(sec.min);
      if (num(sec.max) > 0) maxStake = num(sec.max);
      break;
    }
  }
  if (minStake <= 0) minStake = num(req.min);
  if (maxStake <= 0) maxStake = num(req.max);
  // Sports slip DEFAULT_MIN — market.min is often 0 on racing MATCH_ODDS.
  if (minStake <= 0) minStake = 100;
  if (minStake > 0 && stake + 0.001 < minStake) {
    return { success: false, status: 400, msg: "Min Max stake problem.", data: null };
  }
  if (maxStake > 0 && stake > maxStake + 0.001) {
    return { success: false, status: 400, msg: "Min Max stake problem.", data: null };
  }
  return null;
}

export { MATCH_TYPES, SPORT_TYPES };
