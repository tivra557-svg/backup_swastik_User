/**
 * Super Over / Cricket V3 fancy + bookmaker graders
 * (Flask casino_settle + local_bets parity).
 */

import { isCricketStyleCasino } from "./casinoWorli.js";

const MAX_BALLS = {
  superover: 6,
  superover2: 6,
  superover3: 4,
  cricketv3: 30,
  cricketv: 30,
};
const MAX_WICKETS = {
  superover: 2,
  superover2: 2,
  superover3: 1,
  cricketv3: 10,
  cricketv: 10,
};

export function isSuperoverGtype(gtype) {
  return isCricketStyleCasino(gtype);
}

export function superoverMaxBalls(gtype = "superover2") {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (MAX_BALLS[g] != null) return MAX_BALLS[g];
  if (g.includes("cricketv3") || g === "cricketv") return 30;
  if (g.includes("superover3") || g.includes("mini")) return 4;
  return 6;
}

export function superoverMaxWickets(gtype = "superover2") {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (MAX_WICKETS[g] != null) return MAX_WICKETS[g];
  if (g.includes("cricketv3") || g === "cricketv") return 10;
  if (g.includes("superover3") || g.includes("mini")) return 1;
  return 2;
}

export function superoverParseBallToken(tok) {
  const raw = String(tok || "")
    .trim()
    .toUpperCase();
  if (!raw || raw === "1") return null;
  if (raw.startsWith("10"))
    return { rank: "10", runs: 0, wicket: false, boundary: false };
  const rank = raw[0];
  if (rank === "K")
    return { rank: "K", runs: 0, wicket: true, boundary: false };
  if (rank === "A")
    return { rank: "A", runs: 1, wicket: false, boundary: false };
  if (["2", "3", "4", "6"].includes(rank)) {
    const runs = Number(rank);
    return {
      rank,
      runs,
      wicket: false,
      boundary: runs === 4 || runs === 6,
    };
  }
  return null;
}

export function superoverInningsBalls(card, gtype = "superover2") {
  const maxB = superoverMaxBalls(gtype);
  const maxW = superoverMaxWickets(gtype);
  const parts = String(card || "")
    .split("|")
    .map((p) => p.trim());
  const out = [];
  let wickets = 0;
  for (const tok of parts.slice(0, maxB)) {
    const ball = superoverParseBallToken(tok);
    if (!ball) break;
    out.push(ball);
    if (ball.wicket) {
      wickets += 1;
      if (wickets >= maxW) break;
    }
  }
  return out;
}

export function superoverInningsRuns(card, gtype = "superover2") {
  const balls = superoverInningsBalls(card, gtype);
  if (!balls.length) return null;
  return balls.reduce((s, b) => s + Number(b.runs || 0), 0);
}

export function superoverInningsComplete(balls, gtype = "superover2") {
  if (!balls.length) return false;
  if (balls.length >= superoverMaxBalls(gtype)) return true;
  return (
    balls.filter((b) => b.wicket).length >= superoverMaxWickets(gtype)
  );
}

export function superoverSplitDualCards(card) {
  const text = String(card || "").trim();
  const idx = text.indexOf("||");
  if (idx >= 0) return [text.slice(0, idx).trim(), text.slice(idx + 2).trim()];
  return [text, ""];
}

export function superoverResultTotals(resultDesc) {
  const totals = {};
  const re = /([A-Za-z]+)\s*:\s*(\d+)/g;
  let m;
  while ((m = re.exec(String(resultDesc || "")))) {
    totals[m[1].toUpperCase()] = Number(m[2]);
  }
  return totals;
}

export function superoverTeamCardForNat(nat, card, rdesc = "", gtype = "") {
  const natU = String(nat || "").toUpperCase();
  const [left, right] = superoverSplitDualCards(card);
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  const cricketV3 = g.includes("cricketv3") || g === "cricketv";
  const classicSo =
    g === "superover" ||
    (g.includes("super over") &&
      !g.includes("2") &&
      !g.includes("3") &&
      !g.includes("mini"));

  let hint = "";
  for (const word of natU.match(/[A-Z]{2,}/g) || []) {
    if (
      ![
        "OVER",
        "RUN",
        "BHAV",
        "COMMON",
        "WICKET",
        "BOUNDRY",
        "BOUNDARY",
        "FANCY",
        "ZERO",
        "ONE",
        "TWO",
        "THREE",
        "TIE",
        "FIVE",
      ].includes(word)
    ) {
      hint = word;
      break;
    }
  }
  const totals = superoverResultTotals(rdesc);
  const teams = Object.keys(totals);
  if (hint && right) {
    if (teams.length && hint === teams[0]) return left;
    if (teams.length > 1 && hint === teams[1]) return right;
    if (cricketV3) {
      if (hint === "AUS" || hint.startsWith("AUS") || hint === "AUSTRALIA")
        return left;
      if (hint === "IND" || hint.startsWith("IND") || hint === "INDIA")
        return right || left;
    }
    if (classicSo || ["ENG", "RSA", "SA"].includes(hint)) {
      if (hint === "ENG" || hint.startsWith("ENG")) return left;
      if (hint === "RSA" || hint === "SA" || hint.startsWith("RSA"))
        return right || left;
    }
    if (hint === "IND" || hint.startsWith("IND") || hint === "INDIA")
      return left;
    if (hint === "AUS" || hint.startsWith("AUS") || hint === "AUSTRALIA")
      return right || left;
  }
  return left || String(card || "");
}

/**
 * @returns {boolean|null} null = not this fancy family / not ready
 */
export function superoverFancySelectionWon(
  nat,
  {
    card = "",
    rdesc = "",
    win = "",
    gtype = "superover3",
    oddsLine = 0,
    otype = "back",
  } = {}
) {
  const natU = String(nat || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");
  const winS = String(win || "").trim();
  const otypeL = String(otype || "back").toLowerCase();
  const g = String(gtype || "")
    .trim()
    .toLowerCase();

  if (natU === "TIE" || natU.startsWith("TIE ")) {
    let hit = null;
    if (winS === "0") hit = true;
    else if (winS === "1" || winS === "2") hit = false;
    else {
      const totals = superoverResultTotals(rdesc);
      const vals = Object.values(totals);
      if (vals.length >= 2) hit = vals[0] === vals[1];
    }
    if (hit == null) return null;
    return otypeL === "back" ? hit : !hit;
  }

  if (natU.includes("OVER RUN")) {
    const totals = superoverResultTotals(rdesc);
    let teamTotal = null;
    for (const [team, total] of Object.entries(totals)) {
      if (team && natU.includes(team)) {
        teamTotal = total;
        break;
      }
    }
    if (teamTotal == null) {
      const teamCard = superoverTeamCardForNat(nat, card, rdesc, g);
      teamTotal = superoverInningsRuns(teamCard, gtype);
    }
    if (teamTotal == null || !(oddsLine > 0)) return null;
    const hit = Number(teamTotal) >= Number(oddsLine);
    return otypeL === "back" ? hit : !hit;
  }

  const mNamed = natU.match(
    /\b(IND|AUS|ENG|RSA|SA|INDIA|AUSTRALIA)\b\s+OVER\s+(\d+)\b/
  );
  if (mNamed) {
    const overNo = Number(mNamed[2]);
    const teamCard = superoverTeamCardForNat(nat, card, rdesc, g);
    const balls = superoverInningsBalls(teamCard, gtype);
    const done = superoverInningsComplete(balls, gtype);
    const start = (overNo - 1) * 6;
    const need = start + 6;
    if (balls.length < need && !done) return null;
    let overRuns = 0;
    if (balls.length > start) {
      overRuns = balls
        .slice(start, start + 6)
        .reduce((s, b) => s + Number(b.runs || 0), 0);
    }
    if (!(oddsLine > 0)) return null;
    const hit = Number(overRuns) >= Number(oddsLine);
    return otypeL === "back" ? hit : !hit;
  }

  const mCommon = natU.match(/COMMON\s+(WICKET|BOUNDRY|BOUNDARY)\s+([A-Z]+)/);
  if (mCommon) {
    const kind = mCommon[1];
    const teamCard = superoverTeamCardForNat(nat, card, rdesc, g);
    const balls = superoverInningsBalls(teamCard, gtype);
    if (!superoverInningsComplete(balls, gtype)) return null;
    const hit =
      kind.includes("WICKET")
        ? balls.some((b) => b.wicket)
        : balls.some((b) => b.boundary);
    return otypeL === "back" ? hit : !hit;
  }

  const mBall = natU.match(
    /(?:(\d+)\.)?(\d)\s*OVER\s+(WICKET|ZERO|ONE|TWO|THREE|BOUNDRY|BOUNDARY)\s+([A-Z]+)/
  );
  if (mBall) {
    const ballNo = Number(mBall[2]);
    if (ballNo < 1) return null;
    const overIdx = mBall[1] ? Number(mBall[1]) : 0;
    const kind = mBall[3];
    const idx = overIdx * 6 + (ballNo - 1);
    const teamCard = superoverTeamCardForNat(nat, card, rdesc, g);
    const balls = superoverInningsBalls(teamCard, gtype);
    const done = superoverInningsComplete(balls, gtype);
    let hit;
    if (idx >= balls.length) {
      if (!done) return null;
      hit = false;
    } else {
      const ball = balls[idx];
      if (kind === "WICKET") hit = Boolean(ball.wicket);
      else if (ball.wicket) hit = false;
      else if (kind === "ZERO") hit = Number(ball.runs) === 0;
      else if (kind === "ONE") hit = Number(ball.runs) === 1;
      else if (kind === "TWO") hit = Number(ball.runs) === 2;
      else if (kind === "THREE") hit = Number(ball.runs) === 3;
      else if (kind === "BOUNDRY" || kind === "BOUNDARY")
        hit = Boolean(ball.boundary);
      else hit = false;
    }
    return otypeL === "back" ? hit : !hit;
  }

  return null;
}

export function superoverResolveGtype(bet) {
  for (const key of [
    "gameType",
    "gtype",
    "gType",
    "market_type",
    "mname",
    "ename",
    "event_name",
    "gmid",
  ]) {
    const raw = String(bet[key] || "").toLowerCase();
    if (raw.includes("superover3") || raw.includes("mini super"))
      return "superover3";
    if (raw.includes("superover2") || raw.includes("super over 2"))
      return "superover2";
    if (raw.includes("cricketv3")) return "cricketv3";
    if (raw.includes("superover") || raw.includes("super over"))
      return "superover";
  }
  const natU = String(bet.nat || "").toUpperCase();
  const mBall = natU.match(/0\.(\d)\s*OVER/);
  if (mBall && Number(mBall[1]) > 4) return "superover2";
  if (
    ["ENG", "RSA", "SA"].includes(natU) ||
    natU.includes("ENG") ||
    natU.includes("RSA")
  )
    return "superover";
  return "superover2";
}

/**
 * @returns {'won'|'lost'|'void'|null}
 */
export function superoverBetOutcome(bet, win, rdesc = "", card = "", gtype = "") {
  const soGtype = gtype || superoverResolveGtype(bet);
  const nat = String(bet.nat || "");
  const sid = Math.trunc(Number(bet.sid) || 0);
  const btype = String(bet.otype || "back").toLowerCase();
  let winS = String(win || "").trim();
  const gL = String(soGtype || "").toLowerCase();
  const isCricketV3 = gL.includes("cricketv3") || gL === "cricketv";

  if (isCricketV3 && winS === "0") return "void";
  if (isCricketV3 && !["0", "1", "2"].includes(winS)) {
    const totals = superoverResultTotals(rdesc);
    const vals = Object.values(totals);
    if (vals.length >= 2 && vals[0] === vals[1]) return "void";
  }

  const fancy = superoverFancySelectionWon(nat, {
    card,
    rdesc,
    win: winS,
    gtype: soGtype,
    oddsLine: Number(bet.odds) || 0,
    otype: btype,
  });
  if (fancy != null) return fancy ? "won" : "lost";

  const natU = nat.trim().toUpperCase();
  if (
    (sid === 1 || sid === 2) &&
    ["IND", "AUS", "ENG", "RSA", "SA", "INDIA", "AUSTRALIA"].includes(natU)
  ) {
    if (!["0", "1", "2"].includes(winS)) {
      const totals = superoverResultTotals(rdesc);
      const vals = Object.values(totals);
      if (vals.length >= 2) {
        if (vals[0] === vals[1]) winS = "0";
        else winS = vals[0] > vals[1] ? "1" : "2";
      } else return null;
    }
    let hit = winS === "0" ? false : sid === Number(winS);
    if (btype === "lay") hit = !hit;
    return hit ? "won" : "lost";
  }

  if (
    natU.includes("OVER") ||
    natU.includes("COMMON") ||
    natU.includes("RUN") ||
    natU === "TIE"
  )
    return null;
  return null;
}
