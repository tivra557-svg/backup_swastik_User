import { query, withTransaction } from "../db/pool.js";
import { exposureFromOpenRows, num } from "./exposure.js";
import { decryptPayload } from "../utils/crypto.js";
import {
  isCricketStyleCasino,
  isWorli3Gtype,
  worli3SelectionWins,
} from "./casinoWorli.js";
import {
  isLuckyCardGtype,
  isRouletteGtype,
  isSicboGtype,
  luckyBetOutcome,
  rouletteSelectionWins,
  sicboParseDice,
  sicboSelectionWins,
} from "./casinoGames.js";
import {
  ballbyballParseEvent,
  ballbyballSelectionWins,
  btableBetOutcome,
  isBallbyballGtype,
  isBtableGtype,
  isTeen3Gtype,
  isTeen32Gtype,
  isTeen33Gtype,
  teen3BetOutcome,
  teen32BetOutcome,
  teen33BetOutcome,
} from "./casinoGamesExtra.js";
import {
  isLottcardGtype,
  isMogamboGtype,
  isTeen62Gtype,
  lottcardBetOutcome,
  mogamboBetOutcome,
  teen62BetOutcome,
} from "./casinoGamesExotic.js";
import {
  isTeen6Gtype,
  isTeen8Gtype,
  isTeen20Gtype,
  teen6BetOutcome,
  teen8BetOutcome,
  teen20BetOutcome,
} from "./casinoGamesTeen.js";
import {
  isTeen1Gtype,
  isTeen120Gtype,
  isTrapGtype,
  teen1BetOutcome,
  teen120BetOutcome,
  trapBetOutcome,
} from "./casinoGamesTrap.js";
import {
  isPatti2Gtype,
  isQueenGtype,
  isTeensinGtype,
  patti2BetOutcome,
  queenBetOutcome,
  teensinBetOutcome,
  teensinColorPlusOdds,
} from "./casinoGamesPatti.js";
import {
  isPoker6Gtype,
  isPoker20Gtype,
  isPokerGtype,
  isPoisonGtype,
  isTeen41Gtype,
  isTeen9Gtype,
  isTeenmufGtype,
  poker6BetOutcome,
  poker20BetOutcome,
  pokerBetOutcome,
  poisonBetOutcome,
  teen41BetOutcome,
  teen9BetOutcome,
  teenmufBetOutcome,
  teenmufTop9Odds,
} from "./casinoGamesPoker.js";
import {
  ab20BetOutcome,
  ab3BetOutcome,
  ab4BetOutcome,
  abjBetOutcome,
  baccarat2BetOutcome,
  baccaratBetOutcome,
  isAb20Gtype,
  isAb3Gtype,
  isAb4Gtype,
  isAbjGtype,
  isBaccarat2Gtype,
  isBaccaratGtype,
  isRace17Gtype,
  isRace20Gtype,
  isRace2Gtype,
  race17BetOutcome,
  race20BetOutcome,
  race2BetOutcome,
} from "./casinoGamesNiche.js";
import {
  dt20BetOutcome,
  dt6BetOutcome,
  dtl20BetOutcome,
  dum10BetOutcome,
  isDt20Gtype,
  isDt6Gtype,
  isDtl20Gtype,
  isDum10Gtype,
  isWarGtype,
  warBetOutcome,
} from "./casinoGamesDt.js";
import {
  aaaBetOutcome,
  isAaaGtype,
  isTrioGtype,
  trioBetOutcome,
} from "./casinoGamesAaa.js";
import {
  card32BetOutcome,
  isCard32Gtype,
  isNotenumGtype,
  notenumBetOutcome,
} from "./casinoGamesCard.js";
import {
  dolidanaBetOutcome,
  isDolidanaGtype,
  isJoker20Gtype,
  isJokerTeenGtype,
  isTeenuniqueGtype,
  joker20BetOutcome,
  jokerTeenBetOutcome,
  teenuniqueBetOutcome,
} from "./casinoGamesUnique.js";
import {
  cmatch20BetOutcome,
  cmeter1BetOutcome,
  cmeter1SettleAmounts,
  cmeterBetOutcome,
  cmeterSettleAmounts,
  isCmatch20Gtype,
  isCmeter1Gtype,
  isCmeterGtype,
  isLucky15Gtype,
  lucky15BetOutcome,
} from "./casinoGamesMeter.js";
import {
  goalBetOutcome,
  isGoalFamilyGtype,
} from "./casinoGamesGoal.js";
import {
  isSuperoverGtype,
  superoverBetOutcome,
} from "./casinoGamesSuperover.js";

/**
 * Decide won/lost/void/half for one casino bet given data2 result fields.
 * @returns {'won'|'lost'|'void'|'half'|null}
 */
export function gradeCasinoBet(bet, gtype, win, rdesc = "", card = "") {
  const winStr = String(win ?? "").trim();
  const winSid = /^\d+$/.test(winStr) ? Number(winStr) : null;
  const winNat = winStr.toLowerCase();
  const sid = Math.trunc(num(bet.sid));
  const nat = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const otype = String(bet.otype || "back").toLowerCase();
  const g = String(gtype || "")
    .trim()
    .toLowerCase();

  let won = null; // true/false/'half'/'void'

  if (isWorli3Gtype(g)) {
    const w = worli3SelectionWins(bet, winStr, rdesc, card);
    if (w == null) return null;
    won = w;
  } else if (isRouletteGtype(g)) {
    const w = rouletteSelectionWins(sid, bet.nat || nat, winStr, rdesc, card);
    if (w == null) return null;
    won = w;
  } else if (isSicboGtype(g)) {
    const dice = sicboParseDice(card, rdesc, winStr);
    if (!dice) return null;
    const w = sicboSelectionWins(sid, bet.nat || nat, dice);
    if (w == null) return null;
    won = w;
  } else if (isLuckyCardGtype(g)) {
    const out = luckyBetOutcome(bet, winStr, rdesc, card, g);
    if (out == null) return null;
    if (out === "half") return "half";
    won = out === "won";
  } else if (isBtableGtype(g)) {
    const out = btableBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isBallbyballGtype(g)) {
    const event = ballbyballParseEvent(rdesc, winStr, card);
    if (!event) return null;
    const w = ballbyballSelectionWins(sid, bet.nat || nat, event);
    if (w == null) return null;
    won = w;
  } else if (isTeen33Gtype(g)) {
    const out = teen33BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeen32Gtype(g)) {
    const out = teen32BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeen3Gtype(g)) {
    const out = teen3BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeen120Gtype(g)) {
    const out = teen120BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isTeen1Gtype(g)) {
    const out = teen1BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    if (out === "half") return "half";
    won = out === "won";
  } else if (isTrapGtype(g)) {
    const out = trapBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isPatti2Gtype(g)) {
    const out = patti2BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeensinGtype(g)) {
    const out = teensinBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isQueenGtype(g)) {
    const out = queenBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isTeenmufGtype(g)) {
    const out = teenmufBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeen41Gtype(g)) {
    const out = teen41BetOutcome(bet, winStr, rdesc, card, g);
    if (out == null) return null;
    if (out === "void") return "void";
    // teen41 already flips lay inside the grader
    return out === "won" ? "won" : "lost";
  } else if (isPokerGtype(g)) {
    const out = pokerBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isPoker20Gtype(g)) {
    const out = poker20BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isPoker6Gtype(g)) {
    const out = poker6BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeen9Gtype(g)) {
    const out = teen9BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isPoisonGtype(g)) {
    const out = poisonBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeenuniqueGtype(g)) {
    const out = teenuniqueBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isJoker20Gtype(g)) {
    const out = joker20BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isJokerTeenGtype(g)) {
    const out = jokerTeenBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isDolidanaGtype(g)) {
    const out = dolidanaBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "half") return "half";
    won = out === "won";
  } else if (isCmatch20Gtype(g)) {
    const out = cmatch20BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isCmeter1Gtype(g)) {
    const out = cmeter1BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    // cmeter1 already flips lay inside settle amounts
    return out === "won" ? "won" : "lost";
  } else if (isCmeterGtype(g)) {
    const out = cmeterBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeen6Gtype(g)) {
    const out = teen6BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeen8Gtype(g)) {
    const out = teen8BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isTeen20Gtype(g)) {
    const out = teen20BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    if (out === "half") return "half";
    won = out === "won";
  } else if (isTeen62Gtype(g)) {
    const out = teen62BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isLottcardGtype(g)) {
    const out = lottcardBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isMogamboGtype(g)) {
    const out = mogamboBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isAb3Gtype(g)) {
    const out = ab3BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    if (out === "win25" || out === "win20") return out;
    // ab3 already flips lay inside the grader
    return out === "won" ? "won" : "lost";
  } else if (isAb4Gtype(g)) {
    const out = ab4BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    if (out === "lose80") return "lose80";
    // ab4 already flips lay inside the grader
    return out === "won" ? "won" : "lost";
  } else if (isAb20Gtype(g)) {
    const out = ab20BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "win25") return out;
    // ab20 already flips lay inside the grader
    return out === "won" ? "won" : "lost";
  } else if (isRace20Gtype(g)) {
    const out = race20BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isRace2Gtype(g)) {
    const out = race2BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isRace17Gtype(g)) {
    const out = race17BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    won = out === "won";
  } else if (isAbjGtype(g)) {
    const out = abjBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "halfwin") return otype === "lay" ? "lost" : "halfwin";
    won = out === "won";
  } else if (isDt20Gtype(g)) {
    const out = dt20BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isDt6Gtype(g)) {
    const out = dt6BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isDtl20Gtype(g)) {
    const out = dtl20BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isDum10Gtype(g)) {
    const out = dum10BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isWarGtype(g)) {
    const out = warBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isAaaGtype(g)) {
    const out = aaaBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "half") return "half";
    won = out === "won";
  } else if (isTrioGtype(g)) {
    const out = trioBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isCard32Gtype(g)) {
    const out = card32BetOutcome(bet, winStr, rdesc, card, g);
    if (out == null) return null;
    won = out === "won";
  } else if (isNotenumGtype(g)) {
    const out = notenumBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "half") return "half";
    won = out === "won";
  } else if (isBaccarat2Gtype(g)) {
    const out = baccarat2BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    if (out === "halfwin") return otype === "lay" ? "lost" : "halfwin";
    won = out === "won";
  } else if (isBaccaratGtype(g)) {
    const out = baccaratBetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    if (out === "void") return "void";
    if (out === "halfwin") return otype === "lay" ? "lost" : "halfwin";
    won = out === "won";
  } else if (isLucky15Gtype(g)) {
    const out = lucky15BetOutcome(bet, winStr, rdesc, card);
    if (out == null) return null;
    won = out === "won";
  } else if (isGoalFamilyGtype(g)) {
    const out = goalBetOutcome(bet, winStr, rdesc, card, g);
    if (out == null) return null;
    // goal already flips lay inside the grader
    return out === "won" ? "won" : "lost";
  } else if (isSuperoverGtype(g)) {
    const out = superoverBetOutcome(bet, winStr, rdesc, card, g);
    if (out == null) return null;
    if (out === "void") return "void";
    // fancy/bookmaker already apply lay inside
    return out === "won" ? "won" : "lost";
  } else if (isCricketStyleCasino(g) || winStr === "0") {
    if (winStr === "0") {
      won = nat.includes("tie") || sid === 0;
    } else if (sid === 1 || sid === 2) {
      won = winStr === String(sid);
    } else if (winSid != null && winSid > 0) {
      won = sid === winSid;
    } else if (winNat) {
      won = Boolean(
        nat && (nat === winNat || winNat.includes(nat) || nat.includes(winNat))
      );
    }
  } else if (winSid != null && winSid > 0) {
    if (nat && (/^\d+$/.test(nat) || nat === "00")) {
      won = nat === winStr;
    } else {
      won = sid === winSid;
    }
  } else if (winNat === "0" || winNat === "void" || winNat === "refund") {
    return "void";
  } else if (winNat) {
    won = Boolean(
      nat && (nat === winNat || winNat.includes(nat) || nat.includes(winNat))
    );
  } else {
    return null;
  }

  if (won == null) return null;
  if (won === "half") return "half";
  if (otype === "lay") won = !won;
  return won ? "won" : "lost";
}

/**
 * Settle open casino bets for a round when data2 reports a winner.
 * Wallet model: stake never deducted at place — win credits profit, lose deducts stake/liability.
 */
function isSuperover2Gtype(gtype) {
  return String(gtype || "").trim().toLowerCase() === "superover2";
}

function superover2EventGmid(raw) {
  const s = String(raw ?? "").trim();
  if (!s || !/^\d+$/.test(s)) return "";
  return s;
}

async function loadOpenCasinoBets(g, marketMid, extra = {}) {
  if (isSuperover2Gtype(g)) {
    const eventGmid = superover2EventGmid(extra.eventGmid);
    const midSet = new Set();
    if (marketMid > 0) midSet.add(marketMid);
    for (const m of extra.extraMids || []) {
      const n = Math.trunc(num(m));
      if (n > 0) midSet.add(n);
    }
    const mids = [...midSet].map(String);
    if (!eventGmid && !mids.length) return { rows: [] };
    return query(
      `SELECT * FROM bets
       WHERE status IN ('pending', 'matched')
         AND (
           (
             event_name ILIKE '%super over2%'
             OR event_name ILIKE '%superover2%'
             OR lower(gmid) = 'superover2'
             OR lower(COALESCE(market_type,'')) = 'superover2'
             OR lower(COALESCE(mname,'')) = 'superover2'
           )
           AND (
             ($1::text <> '' AND gmid = $1)
             OR (cardinality($2::text[]) > 0 AND mid::text = ANY($2::text[]))
           )
         )
       ORDER BY id ASC
       LIMIT 500`,
      [eventGmid, mids]
    );
  }
  return query(
    `SELECT * FROM bets
     WHERE status IN ('pending', 'matched')
       AND mid = $1
       AND (
         lower(gmid) = $2
         OR lower(COALESCE(market_type,'')) = $2
         OR lower(COALESCE(mname,'')) = $2
         OR lower(gmid) LIKE $3
       )
     ORDER BY id ASC
     LIMIT 500`,
    [marketMid, g, g.startsWith("worli3") ? "worli3%" : g]
  );
}

export async function settleCasinoRound(gtype, mid, win, rdesc = "", card = "", extra = {}) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  const marketMid = Math.trunc(num(mid));
  if (!g) return { settled: 0 };
  if (!isSuperover2Gtype(g) && !(marketMid > 0)) return { settled: 0 };

  const winStr = String(win ?? "").trim();
  const open = await loadOpenCasinoBets(g, marketMid, extra);
  if (!open.rows.length) return { settled: 0 };

  let settled = 0;
  for (const bet of open.rows) {
    const outcome = gradeCasinoBet(bet, g, winStr, rdesc, card);
    if (!outcome) continue;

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
        let pnl = 0;
        let dbStatus = outcome;
        let settledProfit = num(row.profit);
        let settledLiability = num(row.liability);
        if (outcome === "won") {
          pnl = num(row.profit);
          if (isTeensinGtype(g)) {
            const cp = teensinColorPlusOdds(row, winStr, rdesc, card);
            if (cp != null) {
              pnl =
                Math.round(
                  Math.abs(num(row.stake)) * Math.max(cp - 1, 0) * 100
                ) / 100;
            }
          } else if (isTeenmufGtype(g)) {
            const t9 = teenmufTop9Odds(row, winStr, rdesc, card);
            if (t9 != null) {
              pnl =
                Math.round(
                  Math.abs(num(row.stake)) * Math.max(t9 - 1, 0) * 100
                ) / 100;
            }
          } else if (isCmeterGtype(g)) {
            const amt = cmeterSettleAmounts(row, winStr, rdesc, card);
            if (amt) pnl = amt[1];
          } else if (isCmeter1Gtype(g)) {
            const amt = cmeter1SettleAmounts(row, winStr, rdesc, card);
            if (amt) pnl = amt[1];
          }
          bal = Math.round((bal + pnl) * 100) / 100;
          settledProfit = Math.round(Math.abs(pnl) * 100) / 100;
        } else if (outcome === "halfwin") {
          // Baccarat Banker total-6 — 50% of profit (Flask halfwin)
          dbStatus = "won";
          pnl = Math.round((Math.abs(num(row.profit)) / 2) * 100) / 100;
          bal = Math.round((bal + pnl) * 100) / 100;
          settledProfit = pnl;
        } else if (outcome === "win25" || outcome === "win20") {
          // ab3 Bahar immediate-next reduced payout
          dbStatus = "won";
          const frac = outcome === "win25" ? 0.25 : 0.2;
          pnl = Math.round(Math.abs(num(row.stake)) * frac * 100) / 100;
          bal = Math.round((bal + pnl) * 100) / 100;
          settledProfit = pnl;
        } else if (outcome === "half") {
          // Lucky Low/High tie zone — lose half stake (Flask parity)
          dbStatus = "lost";
          pnl = -Math.round((Math.abs(num(row.stake)) / 2) * 100) / 100;
          bal = Math.round((bal + pnl) * 100) / 100;
          settledLiability = Math.abs(pnl);
          settledProfit = 0;
        } else if (outcome === "lose80") {
          // ab4 opposite-side match — lose 80% stake (20% refund)
          dbStatus = "lost";
          pnl = -Math.round(Math.abs(num(row.stake)) * 0.8 * 100) / 100;
          bal = Math.round((bal + pnl) * 100) / 100;
          settledLiability = Math.abs(pnl);
          settledProfit = 0;
        } else if (outcome === "lost") {
          if (isCmeterGtype(g)) {
            const amt = cmeterSettleAmounts(row, winStr, rdesc, card);
            pnl = amt ? -Math.abs(amt[2]) : -Math.abs(num(row.stake));
          } else if (isCmeter1Gtype(g)) {
            const amt = cmeter1SettleAmounts(row, winStr, rdesc, card);
            pnl = amt ? -Math.abs(amt[2]) : -Math.abs(num(row.stake));
          } else if (String(row.otype || "back").toLowerCase() === "lay") {
            pnl = -Math.abs(num(row.liability));
          } else {
            pnl = -Math.abs(num(row.stake));
          }
          bal = Math.round((bal + pnl) * 100) / 100;
          settledLiability = Math.abs(pnl);
          settledProfit = 0;
        }

        await client.query(
          `UPDATE bets
           SET status = $1, profit = $2, liability = $3,
               settled_at = NOW(), updated_at = NOW(),
               settle_remark = $4, result_nat = $5
           WHERE id = $6`,
          [
            dbStatus,
            settledProfit,
            settledLiability,
            String(
              (outcome === "half" ? "half:" : "") + (rdesc || "")
            ).slice(0, 500),
            winStr.slice(0, 300),
            row.id,
          ]
        );
        await client.query(
          `UPDATE users SET balance = $1, updated_at = NOW() WHERE id = $2`,
          [bal, user.id]
        );
        if (pnl !== 0 || outcome === "void") {
          await client.query(
            `INSERT INTO wallet_transactions
               (user_id, txn_type, amount, balance_before, balance_after, remark, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'approved')`,
            [
              user.id,
              "casino_settle",
              pnl,
              before,
              bal,
              `${g} mid=${marketMid} ${outcome} ${row.nat || ""}`.slice(0, 400),
            ]
          );
        }

        const openRows = await client.query(
          `SELECT gmid, mid, sid, etid, mname, market_type, otype, stake, liability,
                  oname, odds, nat, event_name
           FROM bets
           WHERE user_id = $1 AND status IN ('pending', 'matched')`,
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
      console.error("[casino-settle] bet", bet.id, e.message);
    }
  }
  if (settled) {
    console.log(
      `[casino-settle] gtype=${g} mid=${marketMid} win=${winStr} settled=${settled}`
    );
  }
  return { settled };
}

/** Hook after proxied casino/data2 (or lastresults) encrypted body. */
export async function maybeSettleFromCasinoProxy(subpath, bodyBuf, reqBody) {
  try {
    const name = String(subpath || "")
      .split("?")[0]
      .replace(/^\/+/, "");
    if (
      !name.includes("casino/data2") &&
      !name.includes("vcasino/data2") &&
      !name.includes("lastresults")
    ) {
      return;
    }
    const text = Buffer.isBuffer(bodyBuf)
      ? bodyBuf.toString("utf8")
      : String(bodyBuf || "");
    if (!text || text.length < 20) return;
    const outer = JSON.parse(text);
    if (!outer?.data || typeof outer.data !== "string") return;
    const inner = decryptPayload(outer.data);
    if (!inner || Number(inner.status) !== 200) return;
    const data = inner.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) return;

    const q = String(subpath || "");
    let gtype = "";
    const m = q.match(/[?&]gtype=([^&]+)/i);
    if (m) gtype = decodeURIComponent(m[1]);
    if (!gtype && reqBody && typeof reqBody === "object") {
      try {
        const { apiRequestData } = await import("../utils/crypto.js");
        const req = apiRequestData(reqBody);
        gtype = String(
          req.gtype || req.gType || req.gameType || req.type || ""
        );
      } catch {
        /* ignore */
      }
    }
    if (!gtype && typeof data.gtype === "string") gtype = data.gtype;
    if (!gtype) return;

    const mid = data.mid;
    let win = data.win ?? data.winnat ?? "";
    const rdesc = data.rdesc || "";
    const card = data.card || data.cards || "";
    if (
      (!String(win).trim() || String(win).trim() === "x") &&
      card &&
      isWorli3Gtype(gtype)
    ) {
      const { worliParseCards } = await import("./casinoWorli.js");
      const parsed = worliParseCards(card);
      if (parsed) win = String(parsed.ocada);
    }
    if (name.includes("lastresults")) {
      const res = Array.isArray(data.res) ? data.res : [];
      try {
        const { storeCasinoLastResults } = await import("./casinoPopup.js");
        storeCasinoLastResults(gtype, res);
      } catch {
        /* ignore */
      }
      await settleFromLastresultsList(gtype, res);
      return;
    }

    const so2 = isSuperover2Gtype(gtype);
    const extraMids = [];
    if (so2 && Array.isArray(data.sub)) {
      for (const row of data.sub) {
        if (row && row.mid != null) extraMids.push(row.mid);
      }
    }
    const eventGmid = so2
      ? superover2EventGmid(data.gmid || data.eventid || data.eid)
      : "";
    const hasResult =
      String(win).trim() !== "" ||
      (so2 && (String(rdesc).trim() !== "" || String(card).trim() !== ""));
    if ((mid != null || eventGmid) && hasResult) {
      try {
        const { rememberCasinoData2Round } = await import("./casinoPopup.js");
        rememberCasinoData2Round(gtype, {
          mid,
          win,
          rdesc,
          card,
          gtype,
        });
      } catch {
        /* ignore */
      }
      await settleCasinoRound(gtype, mid, win, rdesc, card, {
        eventGmid,
        extraMids,
      });
    }
  } catch (e) {
    if (process.env.DEBUG_CASINO_SETTLE) {
      console.warn("[casino-settle] hook", e.message);
    }
  }
}

/** Settle open rounds from lastresultsnew `res` list (Python _settle_from_lastresults_list). */
export async function settleFromLastresultsList(gtype, res) {
  const g = String(gtype || "").trim().toLowerCase();
  if (!g || !Array.isArray(res) || !res.length) return { settled: 0 };
  let settled = 0;
  for (const item of res) {
    if (!item || typeof item !== "object") continue;
    const mid = item.mid;
    let win = item.win;
    if (mid == null || win == null) continue;
    const marketMid = Math.trunc(num(mid));
    if (!(marketMid > 0)) continue;
    const rdesc = String(item.nat || item.rdesc || "");
    const card = String(item.card || item.cards || "");
    const extra = isSuperover2Gtype(g)
      ? {
          eventGmid: superover2EventGmid(item.gmid || item.eventid),
          extraMids: [marketMid],
        }
      : {};
    const out = await settleCasinoRound(
      g,
      marketMid,
      String(win),
      rdesc,
      card,
      extra
    );
    settled += out.settled || 0;
  }
  if (settled) {
    console.log(`[casino-settle] lastresults gtype=${g} settled=${settled}`);
  }
  return { settled };
}

/** Casino gtypes with open bets (exclude numeric sports gmids). */
export async function pendingCasinoGtypes() {
  const r = await query(
    `SELECT DISTINCT lower(gmid) AS g
     FROM bets
     WHERE status IN ('pending', 'matched')
       AND gmid IS NOT NULL AND gmid <> ''
       AND gmid ~ '[a-zA-Z]'
     ORDER BY 1`
  );
  const list = r.rows.map((row) => String(row.g || "").trim()).filter(Boolean);
  const so2 = await query(
    `SELECT 1 FROM bets
     WHERE status IN ('pending', 'matched')
       AND (
         lower(gmid) = 'superover2'
         OR event_name ILIKE '%super over2%'
         OR event_name ILIKE '%superover2%'
       )
     LIMIT 1`
  );
  if (so2.rows.length && !list.includes("superover2")) list.unshift("superover2");
  return list;
}

/** Poll live data2/lastresults for pending casino games (Python poll_casino_settlement_once). */
export async function pollCasinoSettlementOnce() {
  if (["0", "false", "no"].includes(String(process.env.WORKER_SETTLE || "1").toLowerCase())) {
    return 0;
  }
  const gtypes = await pendingCasinoGtypes();
  if (!gtypes.length) return 0;
  const { proxyFeed } = await import("./oddsBridge.js");
  const { encryptPayload } = await import("../utils/crypto.js");
  // Cap per tick so home/mac relay stay responsive under many open casino bets.
  const batch = gtypes.slice(0, 12);
  let did = 0;
  for (const gtype of batch) {
    try {
      const prefix = gtype.startsWith("v") ? "vcasino" : "casino";
      const body = { data: encryptPayload({ type: gtype, gtype }) };
      const sub = `${prefix}/data2?gtype=${encodeURIComponent(gtype)}`;
      const hit = await proxyFeed(sub, {
        method: "POST",
        body,
        timeoutSec: 2.5,
      });
      if (hit?.body?.length) did += 1;
      const still = await query(
        `SELECT 1 FROM bets
         WHERE status IN ('pending', 'matched')
           AND (
             lower(gmid) = $1
             OR (
               $1 = 'superover2'
               AND (
                 event_name ILIKE '%super over2%'
                 OR event_name ILIKE '%superover2%'
               )
             )
           )
         LIMIT 1`,
        [gtype]
      );
      if (still.rows.length) {
        const lr = `${prefix}/lastresultsnew?gtype=${encodeURIComponent(gtype)}`;
        await proxyFeed(lr, { method: "POST", body, timeoutSec: 2.5 });
      }
    } catch (e) {
      console.warn("[casino-settle] poll", gtype, e.message);
    }
  }
  return did;
}

let casinoSettleTimer = null;
let casinoSettleStarted = false;

/** Background worker — settle casino even when user left the game page. */
export function startCasinoSettleWorker() {
  if (casinoSettleStarted) return;
  if (["0", "false", "no"].includes(String(process.env.WORKER_SETTLE || "1").toLowerCase())) {
    return;
  }
  casinoSettleStarted = true;
  const sec = Math.max(2, Number(process.env.CASINO_SETTLE_LOOP_SEC || 3));
  console.log(`[casino-settle] worker started (every ${sec}s)`);
  pollCasinoSettlementOnce().catch((e) =>
    console.warn("[casino-settle] worker boot", e.message)
  );
  casinoSettleTimer = setInterval(() => {
    pollCasinoSettlementOnce().catch((e) =>
      console.warn("[casino-settle] worker", e.message)
    );
  }, sec * 1000);
  if (casinoSettleTimer.unref) casinoSettleTimer.unref();
}

export function stopCasinoSettleWorker() {
  if (casinoSettleTimer) clearInterval(casinoSettleTimer);
  casinoSettleTimer = null;
  casinoSettleStarted = false;
}
