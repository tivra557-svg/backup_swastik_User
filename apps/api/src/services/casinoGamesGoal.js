/**
 * Goal / Goal2 graders (Flask local_bets parity).
 */

const GOAL_METHOD_SIDS = {
  "shot goal": 11,
  shot: 11,
  "header goal": 12,
  header: 12,
  "penalty goal": 13,
  penalty: 13,
  "free kick goal": 14,
  "free-kick goal": 14,
  "freekick goal": 14,
  "free kick": 14,
  "free-kick": 14,
  "no goal": 15,
};
const GOAL_PLAYER_NO_GOAL_SID = 10;
const GOAL_METHOD_NO_GOAL_SID = 15;

const GOAL2_METHOD_SIDS = {
  "shot goal": 21,
  shot: 21,
  "header goal": 22,
  header: 22,
  "penalty goal": 23,
  penalty: 23,
  "free kick goal": 24,
  "free-kick goal": 24,
  "freekick goal": 24,
  "free kick": 24,
  "free-kick": 24,
  "no goal": 25,
};
const GOAL2_PLAYER_NO_GOAL_SID = 12;
const GOAL2_METHOD_NO_GOAL_SID = 25;

export function isGoalFamilyGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "goal" || g === "goal2" || g.startsWith("goal");
}

function goalFamilySids(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (g === "goal")
    return [GOAL_METHOD_SIDS, GOAL_PLAYER_NO_GOAL_SID, GOAL_METHOD_NO_GOAL_SID];
  return [GOAL2_METHOD_SIDS, GOAL2_PLAYER_NO_GOAL_SID, GOAL2_METHOD_NO_GOAL_SID];
}

function goal2NormLabel(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

export function goal2ParseResult(win, rdesc, nat = "", gtype = "goal2") {
  const [methodMap, playerNg, methodNg] = goalFamilySids(gtype);
  const winS = String(win || "").trim();
  const rdescS = String(rdesc || "").trim();
  let playerSid = /^\d+$/.test(winS) ? Number(winS) : 0;
  let methodSid = 0;
  let methodLabel = "";
  let playerLabel = "";

  if (rdescS.includes("#")) {
    const parts = rdescS.split("#").map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      playerLabel = parts[0];
      methodLabel = parts[1];
    } else if (parts.length === 1) {
      const only = goal2NormLabel(parts[0]);
      if (only === "no goal") {
        playerSid = playerSid || playerNg;
        methodSid = methodNg;
      } else playerLabel = parts[0];
    }
  } else {
    const by = rdescS.match(
      /^(shot goal|header goal|penalty goal|free[\s-]?kick goal)\s+by\s+(.+)$/i
    );
    if (by) {
      methodLabel = by[1];
      playerLabel = by[2].trim();
    } else if (goal2NormLabel(rdescS) === "no goal") {
      playerSid = playerSid || playerNg;
      methodSid = methodNg;
    } else if (rdescS) {
      playerLabel = rdescS;
    }
  }

  if (methodLabel) {
    methodSid = methodMap[goal2NormLabel(methodLabel)] || 0;
  }

  if (playerSid === playerNg || goal2NormLabel(playerLabel) === "no goal") {
    playerSid = playerNg;
    methodSid = methodSid || methodNg;
  }

  return [playerSid, methodSid];
}

export function goal2SelectionWins(sid, nat, win, rdesc, gtype = "goal2") {
  const [methodMap, playerNg, methodNg] = goalFamilySids(gtype);
  let [playerWin, methodWin] = goal2ParseResult(win, rdesc, nat, gtype);
  if (!playerWin) return false;

  const natL = goal2NormLabel(nat);
  const g = String(gtype || "")
    .trim()
    .toLowerCase();

  if (g !== "goal" && sid >= 100) {
    if (!methodWin || playerWin === playerNg) return false;
    return sid === playerWin * 100 + methodWin;
  }

  const methodSids = new Set(Object.values(methodMap));
  if (
    methodSids.has(sid) ||
    (g === "goal" && sid >= 11 && sid <= 15) ||
    (g !== "goal" && sid >= 21 && sid <= 25)
  ) {
    if (!methodWin) {
      if (playerWin === playerNg) methodWin = methodNg;
      else return false;
    }
    return sid === methodWin;
  }

  const mappedMethod = methodMap[natL];
  if (mappedMethod && !(sid >= 1 && sid <= playerNg)) {
    if (!methodWin && playerWin === playerNg) methodWin = methodNg;
    return Boolean(methodWin) && mappedMethod === methodWin;
  }

  if (sid >= 1 && sid <= playerNg) return sid === playerWin;
  if (natL === "no goal") return playerWin === playerNg;
  return String(win).trim() === String(sid);
}

/**
 * @returns {'won'|'lost'|null}
 * lay flipped inside
 */
export function goalBetOutcome(bet, win, rdesc = "", card = "", gtype = "") {
  void card;
  const g =
    String(gtype || bet.gmid || bet.market_type || "")
      .trim()
      .toLowerCase() || "goal2";
  if (!isGoalFamilyGtype(g)) return null;

  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "");
  const btype = String(bet.otype || "back").toLowerCase();
  const [methodMap, playerNg, methodNg] = goalFamilySids(g);
  let [playerWin, methodWin] = goal2ParseResult(win, rdesc, nat, g);
  if (!playerWin) return null;

  const natL = goal2NormLabel(nat);
  const methodSids = new Set(Object.values(methodMap));
  const isMethod = methodSids.has(sid) || natL in methodMap;
  const isCombo = g !== "goal" && sid >= 100;

  if (isMethod || isCombo) {
    if (!methodWin) {
      if (playerWin === playerNg) methodWin = methodNg;
      else return null;
    }
  }

  let hit = goal2SelectionWins(sid, nat, win, rdesc, g);
  if (btype === "lay") hit = !hit;
  return hit ? "won" : "lost";
}
