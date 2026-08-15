/**
 * Teen family graders — teen6 / teen20 / teen8 (Flask local_bets parity).
 * Reuses teen62 card parse / Teen Patti ranking from casinoGamesExotic.js.
 */

import {
  parseTeenCardToken,
  teen62MainResult,
  teen62ParseCards,
  teenCompareHands,
  teenHandCategory,
} from "./casinoGamesExotic.js";

const TEEN6_SUIT_ETID = { 1: "spade", 2: "diamond", 3: "club", 4: "heart" };
const TEEN6_OE_ETID = { 1: "odd", 2: "even" };
const TEEN6_RANK_ETID = {
  1: 14,
  2: 2,
  3: 3,
  4: 4,
  5: 5,
  6: 6,
  7: 7,
  8: 8,
  9: 9,
  10: 10,
  11: 11,
  12: 12,
  13: 13,
};

const TEEN20C_FACE = new Set([11, 12, 13]);
const TEEN20C_SUIT_RANK = { spade: 4, heart: 3, club: 2, diamond: 1 };

export function isTeen6Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teen6" || g === "vteen6";
}

export function isTeen20Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return (
    g === "teen20" ||
    g === "vteen20" ||
    g === "teen20b" ||
    g === "teen20c" ||
    g === "vteen20b" ||
    g === "vteen20c" ||
    g.startsWith("teen20") ||
    g.startsWith("vteen20")
  );
}

export function isTeen8Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teen8" || g === "vteen8";
}

function teenRankIsOdd(rank) {
  return [14, 13, 11, 9, 7, 5, 3, 1].includes(rank);
}

function teen6HandPoints(hand) {
  return hand.reduce((s, c) => s + (c[0] === 14 ? 1 : c[0]), 0);
}

function teen6FlatCards(hands) {
  const [a, b] = hands;
  return [a[0], b[0], a[1], b[1], a[2], b[2]];
}

function parseTeen6Rdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  const out = {
    winner: parts[0] || "",
    suits: parts.length > 1 ? parts[1].split(/\s+/).filter(Boolean) : [],
    oddeven: parts.length > 2 ? parts[2].split(/\s+/).filter(Boolean) : [],
    ranks: parts.length > 3 ? parts[3].split(/\s+/).filter(Boolean) : [],
    ptsA: null,
    ptsB: null,
  };
  let uoPart = "";
  if (parts.length > 4) uoPart = parts[4];
  else if (parts.length > 3 && /under|over/i.test(parts[3])) {
    uoPart = parts[3];
    out.ranks = [];
  }
  for (const chunk of String(uoPart || "").split("|")) {
    const m = chunk.match(/([AB])\s*:\s*(Under\s*21|Over\s*22)\s*(?:\((\d+)\))?/i);
    if (!m) continue;
    const pts = m[3] ? Number(m[3]) : null;
    if (m[1].toUpperCase() === "A") out.ptsA = pts;
    else out.ptsB = pts;
  }
  return out;
}

function teen6RankLabelToVal(label) {
  const raw = String(label || "")
    .trim()
    .toUpperCase()
    .replace(/CARD/g, "")
    .trim();
  const map = {
    A: 14,
    K: 13,
    Q: 12,
    J: 11,
    10: 10,
    T: 10,
    9: 9,
    8: 8,
    7: 7,
    6: 6,
    5: 5,
    4: 4,
    3: 3,
    2: 2,
    1: 14,
  };
  return map[raw] ?? null;
}

/** @returns {'won'|'lost'|'void'|null} — void = push */
export function teen6BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const etid = Math.trunc(Number(bet.etid) || 0);
  const hands = teen62ParseCards(card);
  const parsed = parseTeen6Rdesc(rdesc);
  const winS = String(win || "").trim();

  if (sid === 1 || sid === 2 || natL === "player a" || natL === "player b") {
    const result = teen62MainResult(winS, rdesc, card);
    if (result == null) return null;
    if (result === 0) return "void";
    const want = sid === 1 || natL === "player a" ? 1 : 2;
    return want === result ? "won" : "lost";
  }

  if (
    [9, 10, 11, 12].includes(sid) ||
    natL.includes("under 21") ||
    natL.includes("over 22")
  ) {
    let wantUnder =
      sid === 9 || sid === 11
        ? true
        : sid === 10 || sid === 12
          ? false
          : natL.includes("under");
    let wantA =
      sid === 9 || sid === 10
        ? true
        : sid === 11 || sid === 12
          ? false
          : natL.includes("player a") || /\ba\b/.test(natL);
    if (natL.includes("player b") || /\bb\b/.test(natL)) wantA = false;
    let pts = wantA ? parsed.ptsA : parsed.ptsB;
    if (pts == null && hands) pts = teen6HandPoints(wantA ? hands[0] : hands[1]);
    if (pts == null) return null;
    if (wantUnder) return pts <= 20 ? "won" : "lost";
    return pts >= 23 ? "won" : "lost";
  }

  const flat = hands ? teen6FlatCards(hands) : null;

  if (sid >= 3 && sid <= 8) {
    const idx = sid - 3;
    let want = TEEN6_SUIT_ETID[etid] || "";
    for (const key of ["spade", "diamond", "club", "heart"]) {
      if (natL.includes(key)) want = key;
    }
    if (!want) return null;
    let suit = "";
    if (idx < parsed.suits.length) suit = String(parsed.suits[idx]).toLowerCase();
    else if (flat && idx < flat.length) suit = flat[idx][1];
    else return null;
    return suit === want ? "won" : "lost";
  }

  if (sid >= 13 && sid <= 18) {
    const idx = sid - 13;
    let want = TEEN6_OE_ETID[etid] || "";
    if (natL.includes("odd") && !natL.includes("even")) want = "odd";
    else if (natL.includes("even")) want = "even";
    if (!want) return null;
    let oe = "";
    if (idx < parsed.oddeven.length)
      oe = String(parsed.oddeven[idx]).toLowerCase();
    else if (flat && idx < flat.length)
      oe = teenRankIsOdd(flat[idx][0]) ? "odd" : "even";
    else return null;
    return oe === want ? "won" : "lost";
  }

  if (sid >= 19 && sid <= 24) {
    const idx = sid - 19;
    let wantRank = TEEN6_RANK_ETID[etid];
    const m = natL.match(/card\s*(a|10|[2-9]|j|q|k)\b/);
    if (m) wantRank = teen6RankLabelToVal(m[1]);
    if (wantRank == null) return null;
    let got = null;
    if (idx < parsed.ranks.length) got = teen6RankLabelToVal(parsed.ranks[idx]);
    else if (flat && idx < flat.length) got = flat[idx][0];
    else return null;
    return got === wantRank ? "won" : "lost";
  }

  return null;
}

/* ---------- teen20 / teen20c ---------- */

function teen20cBacPoint(rank) {
  if (rank === 14) return 1;
  if (rank >= 10) return 0;
  return rank;
}

function teen20cBacValue(hand) {
  return hand.reduce((s, c) => s + teen20cBacPoint(c[0]), 0) % 10;
}

function teen20cTotalValue(hand) {
  return hand.reduce((s, c) => s + (c[0] === 14 ? 1 : c[0]), 0);
}

function teen20cIsTrio(hand) {
  return hand[0][0] === hand[1][0] && hand[1][0] === hand[2][0];
}

function teen20cAllFace(hand) {
  return hand.every((c) => TEEN20C_FACE.has(c[0]));
}

function teen20cFaceCount(hand) {
  return hand.filter((c) => TEEN20C_FACE.has(c[0])).length;
}

function teen20cBestFace(hand) {
  const faces = hand.filter((c) => TEEN20C_FACE.has(c[0]));
  if (!faces.length) return null;
  return faces.reduce((best, c) => {
    const br = TEEN20C_SUIT_RANK[best[1]] || 0;
    const cr = TEEN20C_SUIT_RANK[c[1]] || 0;
    if (c[0] > best[0] || (c[0] === best[0] && cr > br)) return c;
    return best;
  });
}

function teen20cBaccaratCompare(handA, handB) {
  const ta = teen20cIsTrio(handA);
  const tb = teen20cIsTrio(handB);
  if (ta || tb) {
    if (ta && !tb) return 1;
    if (tb && !ta) return 2;
    if (handA[0][0] !== handB[0][0]) return handA[0][0] > handB[0][0] ? 1 : 2;
    return 0;
  }
  const fa = teen20cAllFace(handA);
  const fb = teen20cAllFace(handB);
  if (fa || fb) {
    if (fa && !fb) return 1;
    if (fb && !fa) return 2;
    const ha = teen20cBestFace(handA);
    const hb = teen20cBestFace(handB);
    if (ha[0] !== hb[0]) return ha[0] > hb[0] ? 1 : 2;
    const sa = TEEN20C_SUIT_RANK[ha[1]] || 0;
    const sb = TEEN20C_SUIT_RANK[hb[1]] || 0;
    if (sa !== sb) return sa > sb ? 1 : 2;
    return 0;
  }
  const va = teen20cBacValue(handA);
  const vb = teen20cBacValue(handB);
  if (va !== vb) return va > vb ? 1 : 2;
  const fca = teen20cFaceCount(handA);
  const fcb = teen20cFaceCount(handB);
  if (fca !== fcb) return fca > fcb ? 1 : 2;
  if (fca > 0) {
    const ha = teen20cBestFace(handA);
    const hb = teen20cBestFace(handB);
    if (ha[0] !== hb[0]) return ha[0] > hb[0] ? 1 : 2;
    const sa = TEEN20C_SUIT_RANK[ha[1]] || 0;
    const sb = TEEN20C_SUIT_RANK[hb[1]] || 0;
    if (sa !== sb) return sa > sb ? 1 : 2;
    return 0;
  }
  const highPt = (hand) =>
    hand.reduce((best, c) => {
      const bp = teen20cBacPoint(best[0]);
      const cp = teen20cBacPoint(c[0]);
      const bs = TEEN20C_SUIT_RANK[best[1]] || 0;
      const cs = TEEN20C_SUIT_RANK[c[1]] || 0;
      if (cp > bp || (cp === bp && cs > bs)) return c;
      return best;
    });
  const ha = highPt(handA);
  const hb = highPt(handB);
  const pa = teen20cBacPoint(ha[0]);
  const pb = teen20cBacPoint(hb[0]);
  if (pa !== pb) return pa > pb ? 1 : 2;
  const sa = TEEN20C_SUIT_RANK[ha[1]] || 0;
  const sb = TEEN20C_SUIT_RANK[hb[1]] || 0;
  if (sa !== sb) return sa > sb ? 1 : 2;
  return 0;
}

function teen20cPairPlusQualifies(hand) {
  const [cat] = teenHandCategory(hand);
  return cat >= 2;
}

function teen20cColorMajority(hand) {
  let black = 0;
  let red = 0;
  for (const [, suit] of hand) {
    if (suit === "spade" || suit === "club") black++;
    else red++;
  }
  if (black === red) return null;
  return black > red ? "black" : "red";
}

function teen20MainWinner(win, rdesc, card) {
  const hands = teen62ParseCards(card);
  if (hands) return teenCompareHands(hands[0], hands[1]);
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  if (winS === "0") return 0;
  const head = String(rdesc || "").split("#")[0].trim().toLowerCase();
  if (["tie", "0", "draw", "tied"].includes(head)) return 0;
  if (["1", "player a", "a"].includes(head)) return 1;
  if (["2", "player b", "b"].includes(head)) return 2;
  return null;
}

/** @returns {'won'|'lost'|'void'|'half'|null} */
export function teen20BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const hands = teen62ParseCards(card);

  if (!hands) {
    if ((sid === 1 || sid === 2) && ["1", "2"].includes(String(win || "").trim())) {
      const w = Number(win);
      return sid === w ? "won" : "lost";
    }
    return null;
  }
  const [handA, handB] = hands;

  if (sid === 1 || sid === 2 || natL === "player a" || natL === "player b") {
    const winner = teen20MainWinner(win, rdesc, card);
    if (winner == null) return null;
    if (winner === 0) return "void";
    const want = sid === 1 || natL === "player a" ? 1 : 2;
    return want === winner ? "won" : "lost";
  }

  if (sid === 3 || sid === 4 || natL.includes("pair plus")) {
    const hand =
      sid === 3 || natL.includes("pair plus a") ? handA : handB;
    return teen20cPairPlusQualifies(hand) ? "won" : "lost";
  }

  if (sid === 5 || sid === 6 || natL.includes("baccarat")) {
    const cmp = teen20cBaccaratCompare(handA, handB);
    if (cmp === 0) return "void";
    const want = sid === 5 || natL.includes("baccarat a") ? 1 : 2;
    return want === cmp ? "won" : "lost";
  }

  if (
    [7, 8, 9, 10].includes(sid) ||
    natL.includes("black") ||
    natL.includes("red")
  ) {
    const hand = sid === 7 || sid === 8 ? handA : handB;
    const maj = teen20cColorMajority(hand);
    if (maj == null) return "lost";
    const want = sid === 7 || sid === 9 ? "black" : "red";
    return maj === want ? "won" : "lost";
  }

  if (sid === 11 || sid === 12 || natL.includes("total")) {
    const ta = teen20cTotalValue(handA);
    const tb = teen20cTotalValue(handB);
    if (ta === tb) return "half";
    const wantA = sid === 11 || natL.includes("total a");
    if (wantA) return ta > tb ? "won" : "lost";
    return tb > ta ? "won" : "lost";
  }

  return null;
}

/* ---------- teen8 ---------- */

export function teen8ParseHands(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (tokens.length < 27) return null;
  const hands = Array.from({ length: 9 }, () => []);
  for (let handIdx = 0; handIdx < 9; handIdx++) {
    for (let roundIdx = 0; roundIdx < 3; roundIdx++) {
      const tok = tokens[roundIdx * 9 + handIdx];
      if (tok === "1") return null;
      const parsed = parseTeenCardToken(tok);
      if (!parsed) return null;
      hands[handIdx].push(parsed);
    }
  }
  return { players: hands.slice(0, 8), dealer: hands[8] };
}

function teen8MainWinners(players) {
  let best = [0];
  for (let i = 1; i < players.length; i++) {
    const cmp = teenCompareHands(players[i], players[best[0]]);
    if (cmp === 1) best = [i];
    else if (cmp === 0 && !best.includes(i)) best.push(i);
  }
  return best;
}

function teen8TotalPoints(hand) {
  return hand.reduce((s, c) => s + (c[0] === 14 ? 1 : c[0]), 0);
}

function teen8AnyCategory(players, dealer, cat) {
  for (const h of players) {
    if (teenHandCategory(h)[0] === cat) return true;
  }
  return teenHandCategory(dealer)[0] === cat;
}

function parseWinSids(winS) {
  winS = String(winS || "").trim();
  if (!winS) return null;
  if (winS === "0") return [];
  if (winS.includes(",")) {
    const out = winS
      .split(",")
      .map((p) => p.trim())
      .filter((p) => /^\d+$/.test(p))
      .map(Number);
    return out.length ? out : null;
  }
  if (winS.includes(" ")) {
    const out = winS
      .split(/\s+/)
      .filter((p) => /^\d+$/.test(p))
      .map(Number);
    return out.length ? out : null;
  }
  if (/^\d+$/.test(winS)) return [Number(winS)];
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function teen8BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const parsed = teen8ParseHands(card);
  if (!parsed) return null;
  const { players, dealer } = parsed;

  if (sid >= 1 && sid <= 8) {
    const winSids = parseWinSids(win);
    if (winSids != null) {
      if (winSids.length === 0) return "void";
      return winSids.includes(sid) ? "won" : "lost";
    }
    const winners = teen8MainWinners(players);
    const wantIdx = sid - 1;
    if (winners.includes(wantIdx)) return winners.length === 1 ? "won" : "void";
    return "lost";
  }

  if ((sid >= 9 && sid <= 16) || natL.includes("pair plus")) {
    const playerIdx = sid - 9;
    if (playerIdx < 0 || playerIdx > 7) return null;
    const [cat] = teenHandCategory(players[playerIdx]);
    return cat >= 2 ? "won" : "lost";
  }

  if ((sid >= 17 && sid <= 24) || natL.startsWith("total")) {
    const totalTarget = sid - 16;
    return teen8TotalPoints(dealer) === totalTarget ? "won" : "lost";
  }

  if (sid === 25 || natL.includes("any colour") || natL.includes("any color"))
    return teen8AnyCategory(players, dealer, 3) ? "won" : "lost";
  if (sid === 26 || natL.includes("any straight"))
    return teen8AnyCategory(players, dealer, 4) ? "won" : "lost";
  if (sid === 27 || natL.includes("any trio"))
    return teen8AnyCategory(players, dealer, 5) ? "won" : "lost";
  if (sid === 28 || natL.includes("any straight flush"))
    return teen8AnyCategory(players, dealer, 6) ? "won" : "lost";

  return null;
}
