import { query, withTransaction } from "../db/pool.js";
import {
  getUserByToken,
  rowToLogin,
  isDemoAccount,
  DEMO_PLACE_BLOCK_MSG,
} from "./auth.js";
import { exposureFromOpenRows, num } from "./exposure.js";

const BACCARAT_TO_ONE = new Set([
  "baccarat",
  "baccarat2",
  "pbaccarat",
  "tbaccarat",
]);

function fail(msg, status = 400) {
  return { success: false, status, msg, data: null };
}

function clipOname(v, limit = 16) {
  const s = String(v || "");
  return s.length <= limit ? s : s.slice(0, limit);
}

function isToOneOdds(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (!g) return false;
  return (
    BACCARAT_TO_ONE.has(g) ||
    g.startsWith("baccarat") ||
    g.startsWith("pbaccarat") ||
    g.startsWith("tbaccarat")
  );
}

function calcLiability(betType, stake, odds) {
  const bt = String(betType || "back").toLowerCase();
  if (bt === "lay") {
    if (odds <= 1) return Math.round(stake * 100) / 100;
    return Math.round(stake * (odds - 1) * 100) / 100;
  }
  return Math.round(stake * 100) / 100;
}

function calcProfit(betType, stake, odds, gtype) {
  const bt = String(betType || "back").toLowerCase();
  if (bt === "lay") return Math.round(stake * 100) / 100;
  if (isToOneOdds(gtype)) {
    if (odds <= 0) return Math.round(stake * 100) / 100;
    return Math.round(stake * odds * 100) / 100;
  }
  if (odds > 1) return Math.round(stake * (odds - 1) * 100) / 100;
  return Math.round(stake * 100) / 100;
}

function midInt(v) {
  const s = String(v ?? "").trim();
  if (/^-?\d+$/.test(s)) return Number(s) || 0;
  return Math.trunc(num(v));
}

/** Core casino placebet — Flask place_casino_bet parity for common tables. */
export async function placeCasinoBet(token, req, meta = {}) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const user = auth.user;
  if (isDemoAccount(user, token)) {
    return fail(DEMO_PLACE_BLOCK_MSG);
  }
  if (user.bet_locked) {
    return fail("Bet Not Confirm Check Exposer Limit And Balance.");
  }

  let stake = num(req.amount);
  if (!(stake > 0)) return fail("Please enter stake amount.");

  let gameType = String(
    req.gameType || req.gType || req.gtype || ""
  ).trim();
  if (gameType.toLowerCase().startsWith("worli3_")) gameType = "worli3";

  let betType = String(req.betType || req.otype || "back");
  if (
    ["ab20", "ab3", "ab4"].includes(gameType.toLowerCase()) &&
    ["andar", "bahar"].includes(betType.toLowerCase())
  ) {
    betType = "back";
  }
  const subtype = String(req.subType || req.subtype || "")
    .trim()
    .toLowerCase();
  if (!gameType && (subtype === "sicbo" || subtype === "sicbo2")) {
    gameType = subtype;
  }

  const uRate = num(req.uRate ?? req.odds);
  const bhav = num(req.bhav ?? req.size ?? req.volume);
  let odds = uRate > 0 ? uRate : bhav > 0 ? bhav : 1;
  if (!(odds > 0)) odds = 1;

  let liability = calcLiability(betType, stake, odds);
  let profit = calcProfit(betType, stake, odds, gameType);
  if (
    betType.toLowerCase() !== "lay" &&
    odds > 1 &&
    !isToOneOdds(gameType) &&
    Math.abs(profit - stake * odds) < 0.05
  ) {
    profit = Math.round(stake * (odds - 1) * 100) / 100;
  }

  const minStake = num(req.min);
  const maxStake = num(req.max);
  if (minStake > 0 && stake + 0.001 < minStake) {
    return fail("Min Max stake problem.");
  }
  if (maxStake > 0 && stake > maxStake + 0.001) {
    return fail("Min Max stake problem.");
  }

  const mid = midInt(req.marketId ?? req.mid);
  const sid = Math.trunc(num(req.sectionId ?? req.sid));
  const subid =
    req.subId != null && String(req.subId).trim() !== ""
      ? Math.trunc(num(req.subId))
      : 0;
  let nat = String(req.nation || req.nat || "");
  let oname = clipOname(req.nation || req.subType || "");

  const isLay = String(betType).toLowerCase().includes("lay");
  const gmid = gameType || String(mid);
  const marketType = gameType || "casino";

  try {
    const wallet = await withTransaction(async (client) => {
      const uRes = await client.query(
        `SELECT * FROM users WHERE id = $1 AND status = 'active' FOR UPDATE`,
        [user.id]
      );
      if (!uRes.rows.length) {
        throw Object.assign(new Error("Please Login"), { code: 401 });
      }
      const locked = uRes.rows[0];
      if (locked.bet_locked) {
        throw Object.assign(
          new Error("Bet Not Confirm Check Exposer Limit And Balance."),
          { code: 400 }
        );
      }

      const openRes = await client.query(
        `SELECT gmid, mid, sid, etid, mname, market_type, otype, stake, liability,
                oname, odds, nat, event_name
         FROM bets
         WHERE user_id = $1 AND status IN ('pending', 'matched')`,
        [user.id]
      );
      const proj = {
        gmid,
        mid,
        sid,
        etid: subid,
        mname: gameType || subtype || "casino",
        market_type: marketType,
        otype: isLay ? "lay" : "back",
        stake,
        liability,
        oname,
        odds,
        nat,
        event_name: gameType,
      };
      const oldExp = exposureFromOpenRows(openRes.rows);
      const newExp = exposureFromOpenRows([...openRes.rows, proj]);
      const lockDelta = Math.round((newExp - oldExp) * 100) / 100;
      const available = Math.round((num(locked.balance) - oldExp) * 100) / 100;
      if (lockDelta > 0 && lockDelta > available + 0.001) {
        throw Object.assign(
          new Error("Bet Not Confirm Check Exposer Limit And Balance."),
          { code: 400 }
        );
      }
      const expLim = num(locked.exposure_limit);
      if (expLim > 0 && newExp > expLim + 0.001) {
        throw Object.assign(
          new Error("Bet Not Confirm Check Exposer Limit And Balance."),
          { code: 400 }
        );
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
          sid || null,
          subid,
          nat,
          gameType || subtype || "casino",
          marketType,
          gameType,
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
         WHERE user_id = $1 AND status IN ('pending', 'matched')`,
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
    if (e.code !== 401 && e.code !== 400) console.error("[placebetcasino]", e);
    return fail(
      e.code === 401 || e.code === 400
        ? e.message
        : "Bet Not Confirm Check Exposer Limit And Balance.",
      code
    );
  }
}
