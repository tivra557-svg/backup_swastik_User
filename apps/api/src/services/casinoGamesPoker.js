/**
 * Teenmuf / Teen41(+42) / Poker family / Teen9 / Poison graders
 * (Flask local_bets parity).
 */

import {
  parseTeenCardToken,
  teen62ParseCards,
  teenCompareHands,
  teenHandCategory,
} from "./casinoGamesExotic.js";

const TEENMUF_SUIT_LOW = { diamond: 0, club: 1, heart: 2, spade: 3 };
const TEENMUF_TOP9_ODDS = { 9: 3.0, 8: 4.0, 7: 5.0, 6: 8.0, 5: 30.0 };
const TEEN_TOP_OPEN_FIXED_A = {
  teen41: ["QSS", "JHH", "9DD"],
  teen42: ["JCC", "10SS", "8SS"],
};

function combinations(arr, k) {
  const out = [];
  const path = [];
  function rec(start) {
    if (path.length === k) {
      out.push([...path]);
      return;
    }
    for (let i = start; i < arr.length; i++) {
      path.push(arr[i]);
      rec(i + 1);
      path.pop();
    }
  }
  rec(0);
  return out;
}

function tupleCmp(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/* ---------- teenmuf ---------- */

export function isTeenmufGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teenmuf" || g === "vteenmuf";
}

export function teenmufParseHands(card) {
  return teen62ParseCards(card);
}

export function teenmufCompareMain(handA, handB) {
  const regular = teenCompareHands(handA, handB);
  if (regular === 0) return 0;
  return regular === 1 ? 2 : 1;
}

function teenmufBacPoints(rank) {
  const r = Math.trunc(Number(rank) || 0);
  if (r === 14) return 1;
  if (r >= 10) return 0;
  return r;
}

function teenmufBacValue(hand) {
  return hand.reduce((s, c) => s + teenmufBacPoints(c[0]), 0) % 10;
}

function teenmufLowestCard(hand) {
  return hand.reduce((best, c) => {
    const br = best[0];
    const bs = TEENMUF_SUIT_LOW[best[1]] ?? 9;
    const cr = c[0];
    const cs = TEENMUF_SUIT_LOW[c[1]] ?? 9;
    if (cr < br || (cr === br && cs < bs)) return c;
    return best;
  });
}

export function teenmufCompareMbaccarat(handA, handB) {
  const ba = teenmufBacValue(handA);
  const bb = teenmufBacValue(handB);
  if (ba !== bb) return ba < bb ? 1 : 2;
  const la = teenmufLowestCard(handA);
  const lb = teenmufLowestCard(handB);
  if (la[0] !== lb[0]) return la[0] < lb[0] ? 1 : 2;
  const sa = TEENMUF_SUIT_LOW[la[1]] ?? 9;
  const sb = TEENMUF_SUIT_LOW[lb[1]] ?? 9;
  if (sa !== sb) return sa < sb ? 1 : 2;
  return 0;
}

export function teenmufTop9High(hand) {
  if (hand.length < 3) return null;
  const [cat] = teenHandCategory(hand);
  if (cat !== 1) return null;
  const hi = Math.max(...hand.map((c) => c[0]));
  if (hi in TEENMUF_TOP9_ODDS) return hi;
  return null;
}

function teenmufParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  const out = {
    winner: null,
    top9_a: null,
    top9_b: null,
    mbac_winner: null,
    bac_a: null,
    bac_b: null,
  };
  if (parts.length) {
    const head = parts[0];
    if (/\btie\b/i.test(head)) out.winner = 0;
    else if (/player\s*a/i.test(head)) out.winner = 1;
    else if (/player\s*b/i.test(head)) out.winner = 2;
  }
  if (parts.length > 1) {
    for (const m of parts[1].matchAll(/([AB])\s*:\s*Card\s*(\d+)/gi)) {
      const n = Number(m[2]);
      if (m[1].toUpperCase() === "A") out.top9_a = n;
      else out.top9_b = n;
    }
  }
  if (parts.length > 2) {
    const mb = parts[2];
    if (/\btie\b/i.test(mb)) out.mbac_winner = 0;
    else if (/player\s*a/i.test(mb)) out.mbac_winner = 1;
    else if (/player\s*b/i.test(mb)) out.mbac_winner = 2;
    const m = mb.match(/A\s*:\s*(\d+)\s*\|\s*B\s*:\s*(\d+)/i);
    if (m) {
      out.bac_a = Number(m[1]);
      out.bac_b = Number(m[2]);
    }
  }
  return out;
}

export function teenmufMainResult(win, rdesc = "", card = "") {
  const hands = teenmufParseHands(card);
  if (hands) return teenmufCompareMain(hands[0], hands[1]);
  const parsed = teenmufParseRdesc(rdesc);
  if ([0, 1, 2].includes(parsed.winner)) return parsed.winner;
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  if (winS === "0" || winS === "3") return 0;
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function teenmufBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const hands = teenmufParseHands(card);
  const parsed = teenmufParseRdesc(rdesc);

  if (sid === 1 || sid === 2 || natL === "player a" || natL === "player b") {
    const result = teenmufMainResult(win, rdesc, card);
    if (result == null) return null;
    if (result === 0) return "void";
    const want = sid === 1 || natL === "player a" ? 1 : 2;
    return want === result ? "won" : "lost";
  }

  if (
    sid === 3 ||
    sid === 4 ||
    natL.includes("top 9") ||
    natL.replace(/\s+/g, "").includes("top9")
  ) {
    const wantA = !(sid === 4 || natL.includes("top 9 b") || natL.endsWith(" b"));
    if (hands) {
      const hi = teenmufTop9High(wantA ? hands[0] : hands[1]);
      return hi != null ? "won" : "lost";
    }
    if (!String(rdesc || "").trim()) return null;
    const hi = wantA ? parsed.top9_a : parsed.top9_b;
    return hi != null ? "won" : "lost";
  }

  if (
    sid === 5 ||
    sid === 6 ||
    natL.includes("m baccarat") ||
    natL.replace(/\s+/g, "").includes("mbaccarat") ||
    natL.includes("m bac")
  ) {
    const wantA = !(
      sid === 6 ||
      natL.includes("baccarat b") ||
      natL.endsWith(" b")
    );
    let result;
    if (hands) result = teenmufCompareMbaccarat(hands[0], hands[1]);
    else {
      result = parsed.mbac_winner;
      if (
        result == null &&
        parsed.bac_a != null &&
        parsed.bac_b != null
      ) {
        const ba = Number(parsed.bac_a);
        const bb = Number(parsed.bac_b);
        if (ba !== bb) result = ba < bb ? 1 : 2;
      }
      if (result == null) return null;
      result = Number(result);
    }
    if (result === 0) return "void";
    const want = wantA ? 1 : 2;
    return want === result ? "won" : "lost";
  }

  return null;
}

export function teenmufTop9Odds(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  if (
    sid !== 3 &&
    sid !== 4 &&
    !natL.includes("top 9") &&
    !natL.replace(/\s+/g, "").includes("top9")
  )
    return null;
  const wantA = !(sid === 4 || natL.includes("top 9 b") || natL.endsWith(" b"));
  const hands = teenmufParseHands(card);
  let hi = null;
  if (hands) hi = teenmufTop9High(wantA ? hands[0] : hands[1]);
  else {
    const parsed = teenmufParseRdesc(rdesc);
    hi = wantA ? parsed.top9_a : parsed.top9_b;
    if (hi != null) hi = Number(hi);
  }
  if (hi == null) return null;
  return TEENMUF_TOP9_ODDS[hi] || null;
}

/* ---------- teen41 / teen42 ---------- */

export function teenTopOpenKey(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (g === "teen41" || g.startsWith("teen41_")) return "teen41";
  if (g === "teen42" || g.startsWith("teen42_")) return "teen42";
  return "";
}

export function isTeen41Gtype(gtype) {
  return Boolean(teenTopOpenKey(gtype));
}

function teenTopOpenFixedHandA(gtype) {
  const key = teenTopOpenKey(gtype);
  const hand = [];
  for (const tok of TEEN_TOP_OPEN_FIXED_A[key] || []) {
    const one = parseTeenCardToken(tok);
    if (one) hand.push(one);
  }
  return hand;
}

export function teenTopOpenParseCards(card, gtype = "teen41") {
  const raw = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (raw.length < 6) return null;
  const handA = teenTopOpenFixedHandA(gtype);
  const handB = [];
  for (const idx of [1, 3, 5]) {
    const tok = idx < raw.length ? raw[idx] : "1";
    if (!tok || tok === "1") return null;
    const one = parseTeenCardToken(tok);
    if (!one) return null;
    handB.push(one);
  }
  if (handA.length !== 3 || handB.length !== 3) return null;
  return [handA, handB];
}

function teenTopOpenPointValue(rank) {
  if (rank === 14 || rank === 1) return 1;
  return Math.trunc(Number(rank) || 0);
}

function teenTopOpenHandBTotal(handB) {
  return handB.reduce((s, c) => s + teenTopOpenPointValue(c[0]), 0);
}

function teenTopOpenParseUnderOver(rdesc) {
  const m = String(rdesc || "").match(/(under|over)\s*21\s*(?:\((\d+)\))?/i);
  if (!m) return null;
  return [m[1].toLowerCase(), m[2] ? Number(m[2]) : null];
}

export function teenTopOpenMainResult(win, rdesc = "", card = "", gtype = "teen41") {
  const winS = String(win || "").trim();
  if (winS === "0") return 0;
  if (winS === "1" || winS === "2") return Number(winS);
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (
    ["0", "tie", "draw", "tied"].includes(head) ||
    head.includes("tie") ||
    head.includes("draw")
  )
    return 0;
  if (["1", "player a", "a"].includes(head)) return 1;
  if (["2", "player b", "b"].includes(head)) return 2;
  const hands = teenTopOpenParseCards(card, gtype);
  if (hands) return teenCompareHands(hands[0], hands[1]);
  return null;
}

/**
 * Lay flipped inside (Flask parity).
 * @returns {'won'|'lost'|'void'|null}
 */
export function teen41BetOutcome(bet, win, rdesc = "", card = "", gtypeHint = "") {
  const gmidS = String(bet.gmid || "").toLowerCase();
  const mtypeS = String(bet.market_type || "").toLowerCase();
  let gtype = String(gtypeHint || "").trim().toLowerCase();
  if (!gtype) {
    gtype = /^\d+$/.test(gmidS) && mtypeS ? mtypeS : gmidS || mtypeS;
  }
  const key = teenTopOpenKey(gtype);
  if (!key) return null;

  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const btype = String(bet.otype || "back").toLowerCase();
  const hands = teenTopOpenParseCards(card, key);

  if (sid === 1 || sid === 2 || natL === "player a" || natL === "player b") {
    const result = teenTopOpenMainResult(win, rdesc, card, key);
    if (result == null) return null;
    if (result === 0) return "void";
    const want =
      sid === 1 || sid === 2 ? sid : natL.includes("player a") ? 1 : 2;
    let raw = want === result ? "won" : "lost";
    if (btype === "lay") raw = raw === "won" ? "lost" : "won";
    return raw;
  }

  const isUnder = sid === 3 || natL.includes("under");
  const isOver = sid === 4 || natL.includes("over");
  if (isUnder || isOver) {
    let total = null;
    if (hands) total = teenTopOpenHandBTotal(hands[1]);
    else {
      const parsed = teenTopOpenParseUnderOver(rdesc);
      if (parsed && parsed[1] != null) total = parsed[1];
      else if (parsed) {
        const side = parsed[0];
        let raw = isUnder
          ? side === "under"
            ? "won"
            : "lost"
          : side === "over"
            ? "won"
            : "lost";
        if (btype === "lay") raw = raw === "won" ? "lost" : "won";
        return raw;
      }
    }
    if (total == null) return null;
    if (total === 21) return "void";
    let raw = isUnder
      ? total < 21
        ? "won"
        : "lost"
      : total > 21
        ? "won"
        : "lost";
    if (btype === "lay") raw = raw === "won" ? "lost" : "won";
    return raw;
  }

  return null;
}

/* ---------- poker ---------- */

export function isPokerGtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "poker";
}

export function pokerParseDeal(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = [];
  for (const tok of tokens) {
    if (tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 9) break;
  }
  if (parsed.length < 9) return null;
  return [parsed.slice(0, 2), parsed.slice(2, 4), parsed.slice(4, 9)];
}

export function pokerFiveRank(cards) {
  const ranks = cards.map((c) => c[0]).sort((a, b) => b - a);
  const suits = cards.map((c) => c[1]);
  const isFlush = new Set(suits).size === 1;
  const uniq = [...new Set(ranks)].sort((a, b) => b - a);
  let isStraight = false;
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) {
      isStraight = true;
      straightHigh = uniq[0];
    } else if (uniq.join(",") === "14,5,4,3,2") {
      isStraight = true;
      straightHigh = 5;
    }
  }
  const cnt = {};
  for (const r of ranks) cnt[r] = (cnt[r] || 0) + 1;
  const counts = Object.values(cnt).sort((a, b) => b - a);
  const byCount = Object.entries(cnt)
    .map(([r, c]) => [Number(r), c])
    .sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  if (isFlush && isStraight) {
    if (straightHigh === 14 && new Set(ranks).size === 5) {
      const s = new Set(ranks);
      if ([14, 13, 12, 11, 10].every((x) => s.has(x))) return [10, [14]];
    }
    return [9, [straightHigh]];
  }
  if (counts.join(",") === "4,1") return [8, [byCount[0][0], byCount[1][0]]];
  if (counts.join(",") === "3,2") return [7, [byCount[0][0], byCount[1][0]]];
  if (isFlush) return [6, ranks];
  if (isStraight) return [5, [straightHigh]];
  if (counts.join(",") === "3,1,1") {
    const trips = byCount[0][0];
    const kickers = Object.entries(cnt)
      .filter(([, c]) => c === 1)
      .map(([r]) => Number(r))
      .sort((a, b) => b - a);
    return [4, [trips, ...kickers]];
  }
  if (counts.join(",") === "2,2,1") {
    const pairs = Object.entries(cnt)
      .filter(([, c]) => c === 2)
      .map(([r]) => Number(r))
      .sort((a, b) => b - a);
    const kicker = Number(
      Object.entries(cnt).find(([, c]) => c === 1)[0]
    );
    return [3, [pairs[0], pairs[1], kicker]];
  }
  if (counts.join(",") === "2,1,1,1") {
    const pair = byCount[0][0];
    const kickers = Object.entries(cnt)
      .filter(([, c]) => c === 1)
      .map(([r]) => Number(r))
      .sort((a, b) => b - a);
    return [2, [pair, ...kickers]];
  }
  return [1, ranks];
}

export function pokerBestOfSeven(hole, board) {
  let best = null;
  for (const combo of combinations(hole.concat(board), 5)) {
    const rank = pokerFiveRank(combo);
    if (
      !best ||
      rank[0] > best[0] ||
      (rank[0] === best[0] && tupleCmp(rank[1], best[1]) > 0)
    )
      best = rank;
  }
  return best;
}

export function pokerCompareBest(handA, handB) {
  if (handA[0] === handB[0] && handA[1].join(",") === handB[1].join(","))
    return 0;
  if (
    handA[0] > handB[0] ||
    (handA[0] === handB[0] && tupleCmp(handA[1], handB[1]) > 0)
  )
    return 1;
  return 2;
}

function pokerTwoCardBonus(hole) {
  if (hole.length !== 2) return false;
  const [r0, r1] = [hole[0][0], hole[1][0]];
  if (r0 === r1) return true;
  const ranks = new Set([r0, r1]);
  if (ranks.has(14) && (ranks.has(13) || ranks.has(12) || ranks.has(11)))
    return true;
  return false;
}

function pokerSevenCardBonus(best) {
  return best[0] >= 4;
}

export function pokerMainWinner(win, rdesc = "", card = "") {
  const deal = pokerParseDeal(card);
  if (deal) {
    const [holeA, holeB, board] = deal;
    return pokerCompareBest(
      pokerBestOfSeven(holeA, board),
      pokerBestOfSeven(holeB, board)
    );
  }
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  if (winS === "0") return 0;
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (["1", "player a", "a"].includes(head)) return 1;
  if (["2", "player b", "b"].includes(head)) return 2;
  if (["0", "tie", "draw"].includes(head)) return 0;
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function pokerBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = pokerParseDeal(card);

  if (sid === 1 || sid === 2 || natL === "player a" || natL === "player b") {
    const winner = pokerMainWinner(win, rdesc, card);
    if (winner == null) return null;
    if (winner === 0) return "void";
    const want = sid === 1 || natL === "player a" ? 1 : 2;
    return want === winner ? "won" : "lost";
  }

  if (!deal) return null;
  const [holeA, holeB, board] = deal;

  if (sid === 3 || sid === 5 || natL.includes("2 card")) {
    const hole =
      sid === 3 || natL.includes("player a") ? holeA : holeB;
    return pokerTwoCardBonus(hole) ? "won" : "lost";
  }

  if (sid === 4 || sid === 6 || natL.includes("7 card")) {
    const hole =
      sid === 4 || natL.includes("player a") ? holeA : holeB;
    const best = pokerBestOfSeven(hole, board);
    return pokerSevenCardBonus(best) ? "won" : "lost";
  }

  return null;
}

/* ---------- poker20 ---------- */

const POKER20_SIDE_CAT = {
  12: 2,
  13: 3,
  14: 4,
  15: 5,
  16: 6,
  17: 7,
  18: 8,
  19: 9,
  22: 2,
  23: 3,
  24: 4,
  25: 5,
  26: 6,
  27: 7,
  28: 8,
  29: 9,
};

export function isPoker20Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "poker20";
}

function poker20SideMatches(natL, cat) {
  if (natL.includes("winner")) return null;
  if (natL.includes("straight flush") || natL.includes("royal")) return cat >= 9;
  if (
    natL.includes("four of a kind") ||
    natL.includes("four of kind") ||
    natL.includes("quads")
  )
    return cat === 8;
  if (natL.includes("full house")) return cat === 7;
  if (natL.includes("flush")) return cat === 6;
  if (natL.includes("straight")) return cat === 5;
  if (natL.includes("three of a kind") || natL.includes("three of kind"))
    return cat === 4;
  if (natL.includes("two pair")) return cat === 3;
  if (natL.includes("one pair") || natL.trim() === "pair") return cat === 2;
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function poker20BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = pokerParseDeal(card);

  if (sid === 11 || sid === 21 || natL.includes("winner")) {
    const winner = pokerMainWinner(win, rdesc, card);
    if (winner == null) return null;
    if (winner === 0) return "void";
    let want;
    if (sid === 11 || (sid !== 21 && sid >= 11 && sid <= 19)) want = 1;
    else if (sid === 21 || (sid >= 21 && sid <= 29)) want = 2;
    else want = natL.includes("player a") || natL.includes(" a") ? 1 : 2;
    return winner === want ? "won" : "lost";
  }

  if (!deal) return null;
  const [holeA, holeB, board] = deal;
  let isA = sid >= 11 && sid <= 19;
  if (!isA && !(sid >= 21 && sid <= 29)) {
    isA = natL.includes("player a") || sid < 20;
  }
  const hole = isA ? holeA : holeB;
  const best = pokerBestOfSeven(hole, board);
  const cat = best[0];

  if (sid in POKER20_SIDE_CAT) {
    const wantCat = POKER20_SIDE_CAT[sid];
    const hit = wantCat === 9 ? cat >= 9 : cat === wantCat;
    return hit ? "won" : "lost";
  }

  const side = poker20SideMatches(natL, cat);
  if (side == null) return null;
  return side ? "won" : "lost";
}

/* ---------- poker6 ---------- */

const POKER6_SIDE_CAT = {
  21: 1,
  22: 2,
  23: 3,
  24: 4,
  25: 5,
  26: 6,
  27: 7,
  28: 8,
  29: 9,
};

export function isPoker6Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "poker6";
}

export function poker6ParseDeal(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = [];
  for (const tok of tokens) {
    if (tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 17) break;
  }
  if (parsed.length < 17) return null;
  const holes = [];
  for (let i = 0; i < 6; i++) holes.push([parsed[i], parsed[i + 6]]);
  return [holes, parsed.slice(12, 17)];
}

function bestEq(a, b) {
  return a[0] === b[0] && a[1].join(",") === b[1].join(",");
}

export function poker6WinnersAndCat(card) {
  const deal = poker6ParseDeal(card);
  if (!deal) return null;
  const [holes, board] = deal;
  const bests = holes.map((h) => pokerBestOfSeven(h, board));
  let top = bests[0];
  for (const b of bests) {
    if (
      b[0] > top[0] ||
      (b[0] === top[0] && tupleCmp(b[1], top[1]) > 0)
    )
      top = b;
  }
  const winners = bests
    .map((b, i) => (bestEq(b, top) ? i + 1 : null))
    .filter((x) => x != null);
  return [winners, top[0]];
}

function poker6WinnersFromWinRdesc(win, rdesc) {
  const winS = String(win || "").trim();
  if (winS === "0") return [];
  if (/^\d+$/.test(winS)) {
    const s = Number(winS);
    if (s >= 11 && s <= 16) return [s - 10];
  }
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (head.includes("tie")) return [];
  const m = head.match(/player\s*([1-6])/);
  if (m) return [Number(m[1])];
  return null;
}

function poker6CatFromRdesc(rdesc) {
  const parts = String(rdesc || "").split("#");
  const part = parts.length > 1 ? parts[1].trim().toLowerCase() : "";
  if (!part || part === "-") return null;
  if (part.includes("royal")) return 10;
  if (part.includes("straight flush")) return 9;
  if (part.includes("four of a kind") || part.includes("four of kind")) return 8;
  if (part.includes("full house")) return 7;
  if (part.includes("flush")) return 6;
  if (part.includes("straight")) return 5;
  if (part.includes("three of a kind") || part.includes("three of kind"))
    return 4;
  if (part.includes("two pair") || part.includes("two pairs")) return 3;
  if (part === "pair" || part.startsWith("pair")) return 2;
  if (part.includes("high card")) return 1;
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function poker6BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();

  if ((sid >= 11 && sid <= 16) || /^player\s*[1-6]$/.test(natL)) {
    const computed = poker6WinnersAndCat(card);
    if (computed) {
      const [winners] = computed;
      if (winners.length !== 1) return "void";
      const want =
        sid >= 11 && sid <= 16
          ? sid - 10
          : Number(natL.match(/([1-6])/)[1]);
      return winners.includes(want) ? "won" : "lost";
    }
    const winners = poker6WinnersFromWinRdesc(win, rdesc);
    if (winners == null) return null;
    if (!winners.length) return "void";
    const want =
      sid >= 11 && sid <= 16
        ? sid - 10
        : Number(natL.match(/([1-6])/)[1]);
    return winners.includes(want) ? "won" : "lost";
  }

  if (
    (sid >= 21 && sid <= 29) ||
    [
      "high card",
      "pair",
      "two pair",
      "three of a kind",
      "straight",
      "flush",
      "full house",
      "four of a kind",
      "straight flush",
      "royal",
    ].some((k) => natL.includes(k))
  ) {
    const computed = poker6WinnersAndCat(card);
    let cat = null;
    if (computed) cat = computed[1];
    if (cat == null) cat = poker6CatFromRdesc(rdesc);
    if (cat == null) return null;
    let want = POKER6_SIDE_CAT[sid];
    if (want == null) {
      if (natL.includes("straight flush") || natL.includes("royal")) want = 9;
      else if (natL.includes("four of a kind")) want = 8;
      else if (natL.includes("full house")) want = 7;
      else if (natL.includes("flush")) want = 6;
      else if (natL.includes("straight")) want = 5;
      else if (natL.includes("three of a kind")) want = 4;
      else if (natL.includes("two pair")) want = 3;
      else if (natL.includes("high card")) want = 1;
      else if (natL.includes("pair")) want = 2;
    }
    if (want == null) return null;
    const hit = want === 9 ? cat >= 9 : cat === want;
    return hit ? "won" : "lost";
  }

  return null;
}

/* ---------- teen9 ---------- */

export function isTeen9Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "teen9";
}

export function teen9ParseHands(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = [];
  for (const tok of tokens) {
    if (tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 9) break;
  }
  if (parsed.length < 9) return null;
  return [
    [parsed[0], parsed[3], parsed[6]],
    [parsed[1], parsed[4], parsed[7]],
    [parsed[2], parsed[5], parsed[8]],
  ];
}

function teen9WinnerFromWinRdesc(win, rdesc) {
  const winS = String(win || "").trim();
  if (["0", "1", "2", "3"].includes(winS)) return Number(winS);
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (head.includes("tiger")) return 1;
  if (head.includes("lion")) return 2;
  if (head.includes("dragon")) return 3;
  if (["tie", "draw", "0"].includes(head)) return 0;
  return null;
}

export function teen9MainWinner(win, rdesc = "", card = "") {
  const hands = teen9ParseHands(card);
  if (!hands) return teen9WinnerFromWinRdesc(win, rdesc);
  const [tiger, lion, dragon] = hands;
  const scores = [
    [1, ...teenHandCategory(tiger)],
    [2, ...teenHandCategory(lion)],
    [3, ...teenHandCategory(dragon)],
  ];
  scores.sort((a, b) => {
    if (a[1] !== b[1]) return b[1] - a[1];
    return tupleCmp(b[2], a[2]);
  });
  const top = scores[0];
  if (
    scores.length > 1 &&
    scores[1][1] === top[1] &&
    scores[1][2].join(",") === top[2].join(",")
  )
    return 0;
  return top[0];
}

function teen9HandMatchesSide(hand, side) {
  const [cat] = teenHandCategory(hand);
  if (side === "pair") return cat === 2;
  if (side === "flush") return cat === 3;
  if (side === "straight") return cat === 4;
  if (side === "trio") return cat === 5;
  if (["straight flush", "pure sequence", "pure seq"].includes(side))
    return cat === 6;
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function teen9BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const hands = teen9ParseHands(card);

  if (natL.includes("winner") || sid === 11 || sid === 21 || sid === 31) {
    const winner = teen9MainWinner(win, rdesc, card);
    if (winner == null) return null;
    if (winner === 0) return "void";
    let want = null;
    if (natL.includes("tiger") || sid === 11) want = 1;
    else if (natL.includes("lion") || sid === 21) want = 2;
    else if (natL.includes("dragon") || sid === 31) want = 3;
    if (want == null) return null;
    return winner === want ? "won" : "lost";
  }

  if (!hands) return null;
  const [tiger, lion, dragon] = hands;
  let hand = null;
  if (natL.includes("tiger") || (sid >= 11 && sid <= 16)) hand = tiger;
  else if (natL.includes("lion") || (sid >= 21 && sid <= 26)) hand = lion;
  else if (natL.includes("dragon") || (sid >= 31 && sid <= 36)) hand = dragon;
  if (!hand) return null;

  let side = null;
  if (natL.includes("straight flush") || sid === 16 || sid === 26 || sid === 36)
    side = "straight flush";
  else if (natL.includes("trio") || sid === 15 || sid === 25 || sid === 35)
    side = "trio";
  else if (natL.includes("straight") || sid === 14 || sid === 24 || sid === 34)
    side = "straight";
  else if (natL.includes("flush") || sid === 13 || sid === 23 || sid === 33)
    side = "flush";
  else if (natL.includes("pair") || sid === 12 || sid === 22 || sid === 32)
    side = "pair";
  if (!side) return null;
  const hit = teen9HandMatchesSide(hand, side);
  if (hit == null) return null;
  return hit ? "won" : "lost";
}

/* ---------- poison ---------- */

export function isPoisonGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "poison" || g === "poison20" || g.startsWith("poison");
}

function poisonRankIsOdd(rank) {
  return [14, 13, 11, 9, 7, 5, 3, 1].includes(Math.trunc(Number(rank) || 0));
}

export function poisonParseDeal(card) {
  const raw = String(card || "")
    .split(",")
    .map((p) => p.trim());
  const slots = [];
  for (const tok of raw.slice(0, 7)) {
    if (!tok || tok === "1") {
      slots.push(null);
      continue;
    }
    slots.push(parseTeenCardToken(tok));
  }
  while (slots.length < 7) slots.push(null);
  const poison = slots[0];
  const handA = [1, 3, 5].map((i) => slots[i]).filter(Boolean);
  const handB = [2, 4, 6].map((i) => slots[i]).filter(Boolean);
  return [poison, handA, handB];
}

export function poisonMainWinner(win, rdesc = "", card = "") {
  const [poison, handA, handB] = poisonParseDeal(card);
  if (poison != null) {
    const pr = poison[0];
    const aHit = handA.some((c) => c[0] === pr);
    const bHit = handB.some((c) => c[0] === pr);
    if (aHit && !bHit) return 2;
    if (bHit && !aHit) return 1;
    if (aHit && bHit) return 0;
    if (handA.length === 3 && handB.length === 3)
      return teenCompareHands(handA, handB);
  }
  const winS = String(win || "").trim();
  if (winS === "0") return 0;
  if (winS === "1" || winS === "2") return Number(winS);
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (
    ["0", "tie", "draw", "tied"].includes(head) ||
    head.includes("tie") ||
    head.includes("draw")
  )
    return 0;
  if (["1", "player a", "a"].includes(head)) return 1;
  if (["2", "player b", "b"].includes(head)) return 2;
  return null;
}

export function poisonSideWins(sid, nat, poison) {
  const [rank, suit] = poison;
  const natL = String(nat || "")
    .trim()
    .toLowerCase()
    .split(" - ")[0]
    .trim();
  const suitL = String(suit || "")
    .trim()
    .toLowerCase();
  const isRed = ["heart", "diamond", "h", "d", "hh", "dd"].includes(suitL);
  const isBlack = ["spade", "club", "s", "c", "ss", "cc"].includes(suitL);

  if (sid === 3) return !poisonRankIsOdd(rank);
  if (sid === 4) return poisonRankIsOdd(rank);
  if (sid === 5) return isRed;
  if (sid === 6) return isBlack;
  if (sid === 7) return ["spade", "s", "ss"].includes(suitL);
  if (sid === 8) return ["heart", "h", "hh"].includes(suitL);
  if (sid === 9) return ["diamond", "d", "dd"].includes(suitL);
  if (sid === 10) return ["club", "c", "cc"].includes(suitL);

  if (
    ["poison even", "joker even", "even"].includes(natL) ||
    natL.endsWith(" even")
  )
    return !poisonRankIsOdd(rank);
  if (
    ["poison odd", "joker odd", "odd"].includes(natL) ||
    natL.endsWith(" odd")
  )
    return poisonRankIsOdd(rank);
  if (
    ["poison red", "joker red", "red"].includes(natL) ||
    natL.endsWith(" red")
  )
    return isRed;
  if (
    ["poison black", "joker black", "black"].includes(natL) ||
    natL.endsWith(" black")
  )
    return isBlack;
  if (natL.includes("spade")) return ["spade", "s", "ss"].includes(suitL);
  if (natL.includes("heart")) return ["heart", "h", "hh"].includes(suitL);
  if (natL.includes("diamond")) return ["diamond", "d", "dd"].includes(suitL);
  if (natL.includes("club")) return ["club", "c", "cc"].includes(suitL);
  return false;
}

/** @returns {'won'|'lost'|'void'|null} */
export function poisonBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "");
  const natL = nat.toLowerCase();
  const [poison] = poisonParseDeal(card);

  if (
    (sid >= 3 && sid <= 10) ||
    (natL.startsWith("poison") && !natL.includes("player"))
  ) {
    if (!poison) return null;
    return poisonSideWins(sid, nat, poison) ? "won" : "lost";
  }

  const winner = poisonMainWinner(win, rdesc, card);
  if (winner == null) return null;
  if (winner === 0) return "void";
  if (sid === 1 || sid === 2) return sid === winner ? "won" : "lost";
  if (natL.includes("player a") || natL.trim() === "a")
    return winner === 1 ? "won" : "lost";
  if (natL.includes("player b") || natL.trim() === "b")
    return winner === 2 ? "won" : "lost";
  return null;
}
