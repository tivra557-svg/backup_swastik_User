/**
 * Card32 / Note Number casino graders (Flask local_bets parity).
 */

import { parseTeenCardToken } from "./casinoGamesExotic.js";

const CARD32_DEFAULTS = [8, 9, 10, 11];
const NOTENUM_RANK_ETID = {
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
};

/* ---------- card32 ---------- */

export function isCard32Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "card32" || g === "card32eu";
}

function card32Point(rank) {
  const r = Math.trunc(Number(rank) || 0);
  if (r === 14) return 1;
  return r;
}

function card32Tokens(card) {
  return String(card || "").split(",").map((p) => p.trim());
}

export function card32ComputeWinner(card) {
  const tokens = card32Tokens(card);
  if (tokens.length < 4) return null;
  const totals = [...CARD32_DEFAULTS];
  let active = new Set([0, 1, 2, 3]);
  let roundI = 0;
  for (;;) {
    const base = roundI * 4;
    if (base + 3 >= tokens.length) return null;
    const roundPts = {};
    for (const p of [...active].sort((a, b) => a - b)) {
      const tok = base + p < tokens.length ? tokens[base + p] : "1";
      if (!tok || tok === "1") return null;
      const parsed = parseTeenCardToken(tok);
      if (!parsed) return null;
      roundPts[p] = card32Point(parsed[0]);
    }
    for (const [p, pts] of Object.entries(roundPts)) {
      totals[Number(p)] += pts;
    }
    let best = -Infinity;
    for (const p of active) best = Math.max(best, totals[p]);
    active = new Set([...active].filter((p) => totals[p] === best));
    if (active.size === 1) return [...active][0] + 1;
    roundI += 1;
  }
}

export function card32MainResult(win, rdesc = "", card = "") {
  const computed = card32ComputeWinner(card);
  if (computed != null) return computed;
  const winS = String(win || "").trim();
  if (["1", "2", "3", "4"].includes(winS)) return Number(winS);
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  for (const [sid, label] of [
    [1, "player 8"],
    [2, "player 9"],
    [3, "player 10"],
    [4, "player 11"],
  ]) {
    if (head === label || head.replace(/\s+/g, "") === label.replace(/\s+/g, ""))
      return sid;
  }
  const m = head.match(/player\s*(8|9|10|11)\b/);
  if (m) return { 8: 1, 9: 2, 10: 3, 11: 4 }[m[1]];
  return null;
}

function card32FirstFour(card) {
  const tokens = card32Tokens(card);
  if (tokens.length < 4) return null;
  const out = [];
  for (let i = 0; i < 4; i++) {
    const tok = tokens[i];
    if (!tok || tok === "1") return null;
    const parsed = parseTeenCardToken(tok);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

function card32IsRed(suit) {
  return ["heart", "diamond", "h", "d", "hh", "dd"].includes(
    String(suit || "")
      .trim()
      .toLowerCase()
  );
}

/** @returns {'won'|'lost'|null} */
export function card32BetOutcome(bet, win, rdesc = "", card = "", gtypeHint = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const gmidS = String(bet.gmid || "").toLowerCase();
  const mtypeS = String(bet.market_type || "").toLowerCase();
  let gtype = String(gtypeHint || "").trim().toLowerCase();
  if (!gtype) {
    gtype =
      /^\d+$/.test(gmidS) && mtypeS ? mtypeS : gmidS || mtypeS;
  }

  if (
    (sid >= 1 && sid <= 4) ||
    /player\s*(8|9|10|11)\s*$/.test(natL)
  ) {
    const winner = card32MainResult(win, rdesc, card);
    if (winner == null) return null;
    let want = null;
    if (sid >= 1 && sid <= 4) want = sid;
    else {
      const m = natL.match(/player\s*(8|9|10|11)\b/);
      if (m) want = { 8: 1, 9: 2, 10: 3, 11: 4 }[m[1]];
    }
    if (want == null) return null;
    return want === winner ? "won" : "lost";
  }

  if (gtype !== "card32eu" && !gtype.includes("card32eu")) return null;

  const four = card32FirstFour(card);
  if (!four) return null;
  const pts = four.map((c) => card32Point(c[0]));
  const reds = four.filter((c) => card32IsRed(c[1])).length;
  const blacks = 4 - reds;

  const oddEvenMap = {
    5: [0, true],
    6: [0, false],
    7: [1, true],
    8: [1, false],
    9: [2, true],
    10: [2, false],
    11: [3, true],
    12: [3, false],
  };
  if (sid in oddEvenMap || natL.includes("odd") || natL.includes("even")) {
    let idxWant = oddEvenMap[sid] || null;
    if (!idxWant) {
      const m = natL.match(/player\s*(8|9|10|11)\s*(odd|even)/);
      if (m) {
        idxWant = [
          { 8: 0, 9: 1, 10: 2, 11: 3 }[m[1]],
          m[2] === "odd",
        ];
      }
    }
    if (!idxWant) return null;
    const [idx, wantOdd] = idxWant;
    const isOdd = pts[idx] % 2 === 1;
    return isOdd === wantOdd ? "won" : "lost";
  }

  if (
    sid === 13 ||
    natL.includes("three card black") ||
    natL === "any three card black"
  )
    return blacks >= 3 ? "won" : "lost";
  if (
    sid === 14 ||
    natL.includes("three card red") ||
    natL === "any three card red"
  )
    return reds >= 3 ? "won" : "lost";

  if (sid === 27 || natL.includes("two black two red"))
    return blacks === 2 && reds === 2 ? "won" : "lost";

  const sum89 = pts[0] + pts[1];
  const sum1011 = pts[2] + pts[3];
  if (sid === 25 || natL.includes("8 & 9") || natL.includes("8 and 9"))
    return sum89 > sum1011 ? "won" : "lost";
  if (sid === 26 || natL.includes("10 & 11") || natL.includes("10 and 11"))
    return sum1011 > sum89 ? "won" : "lost";

  const digit = pts.reduce((a, b) => a + b, 0) % 10;
  if (sid >= 15 && sid <= 23) {
    const wantD = sid - 14;
    return digit === wantD ? "won" : "lost";
  }
  if (sid === 24 || natL === "single 0")
    return digit === 0 ? "won" : "lost";
  const m = natL.match(/single\s*([0-9])\b/);
  if (m) return digit === Number(m[1]) ? "won" : "lost";

  return null;
}

/* ---------- notenum ---------- */

export function isNotenumGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "notenum" || g === "vnotenum";
}

function notenumParseCards(card) {
  const out = [];
  for (const tok of String(card || "").split(",")) {
    const t = tok.trim();
    if (!t || t === "1") continue;
    const one = parseTeenCardToken(t);
    if (!one) continue;
    if ([11, 12, 13].includes(one[0])) continue;
    out.push(one);
    if (out.length >= 6) break;
  }
  return out.length >= 6 ? out : null;
}

function notenumFaceValue(rank) {
  const r = Math.trunc(Number(rank) || 0);
  return r === 14 ? 1 : r;
}

function notenumBacPoint(rank) {
  const r = Math.trunc(Number(rank) || 0);
  if (r === 14) return 1;
  if (r === 10) return 0;
  return r;
}

function notenumBacValue(cards) {
  return cards.reduce((s, c) => s + notenumBacPoint(c[0]), 0) % 10;
}

function notenumIsOdd(rank) {
  return notenumFaceValue(rank) % 2 === 1;
}

function notenumIsLow(rank) {
  const v = notenumFaceValue(rank);
  return v >= 1 && v <= 5;
}

function notenumIsRed(suit) {
  return suit === "heart" || suit === "diamond";
}

export function notenumEval(cards) {
  const b1 = notenumBacValue(cards.slice(0, 3));
  const b2 = notenumBacValue(cards.slice(3, 6));
  let bacW = 0;
  if (b1 > b2) bacW = 1;
  else if (b2 > b1) bacW = 2;
  return {
    cards,
    odd: cards.map((c) => notenumIsOdd(c[0])),
    red: cards.map((c) => notenumIsRed(c[1])),
    low: cards.map((c) => notenumIsLow(c[0])),
    ranks: cards.map((c) => notenumFaceValue(c[0])),
    bac1: b1,
    bac2: b2,
    bac_winner: bacW,
  };
}

function notenumParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  if (parts.length < 5) return null;
  const oe = parts[0].match(/Odd|Even/gi) || [];
  const rb = parts[1].match(/Red|Black/gi) || [];
  const lh = parts[2].match(/Low|High/gi) || [];
  const ranks = (parts[3].match(/\d+/g) || []).map(Number);
  if (oe.length < 6 || rb.length < 6 || lh.length < 6 || ranks.length < 6)
    return null;
  let bacW = null;
  let bac1 = null;
  let bac2 = null;
  const tail = parts[4];
  if (/\btie\b/i.test(tail)) bacW = 0;
  else if (/Baccarat\s*1\b/i.test(tail)) bacW = 1;
  else if (/Baccarat\s*2\b/i.test(tail)) bacW = 2;
  const m = tail.match(/B1\s*:\s*(\d+)\s*\|\s*B2\s*:\s*(\d+)/i);
  if (m) {
    bac1 = Number(m[1]);
    bac2 = Number(m[2]);
    if (bacW == null) bacW = bac1 === bac2 ? 0 : bac1 > bac2 ? 1 : 2;
  }
  return {
    cards: null,
    odd: oe.slice(0, 6).map((x) => x.toLowerCase() === "odd"),
    red: rb.slice(0, 6).map((x) => x.toLowerCase() === "red"),
    low: lh.slice(0, 6).map((x) => x.toLowerCase() === "low"),
    ranks: ranks.slice(0, 6),
    bac1,
    bac2,
    bac_winner: bacW,
  };
}

export function notenumResult(win, rdesc = "", card = "") {
  const cards = notenumParseCards(card);
  if (cards) return notenumEval(cards);
  return notenumParseRdesc(rdesc);
}

function notenumCardIndex(bet) {
  const nat = String(bet.nat || "");
  const m = nat.match(
    /(?:odd|even|black|red|low|high|card)\s*(?:card\s*)?(\d+)\b/i
  );
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 6) return n;
  }
  const sid = Math.trunc(Number(bet.sid) || 0);
  if (sid >= 1 && sid <= 6) return sid;
  if (sid >= 7 && sid <= 12) return sid - 6;
  if (sid >= 13 && sid <= 18) return sid - 12;
  if (sid >= 19 && sid <= 24) return sid - 18;
  if (sid >= 25 && sid <= 30) return sid - 24;
  if (sid >= 31 && sid <= 36) return sid - 30;
  if (sid >= 39 && sid <= 44) return sid - 38;
  return null;
}

function notenumFixRank(bet) {
  const etid = Math.trunc(Number(bet.etid) || 0);
  if (etid in NOTENUM_RANK_ETID)
    return notenumFaceValue(NOTENUM_RANK_ETID[etid]);
  for (const text of [String(bet.nat || ""), String(bet.oname || "")]) {
    const t = text.trim().toLowerCase();
    if (/\bcard\s*a\b/.test(t) || ["a", "card a", "ace"].includes(t))
      return 1;
    let m = t.match(/\bcard\s*(10|[2-9])\b/);
    if (m) return Number(m[1]);
    m = t.match(/\b(10|[1-9]|a)\b/);
    if (m && t.includes("card")) {
      const g = m[1];
      return g === "a" ? 1 : Number(g);
    }
  }
  return null;
}

/** @returns {'won'|'lost'|'half'|null} */
export function notenumBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const result = notenumResult(win, rdesc, card);
  if (!result) return null;

  if (sid === 37 || sid === 38 || natL.includes("baccarat")) {
    const bacW = result.bac_winner;
    if (bacW == null) return null;
    if (Number(bacW) === 0) return "half";
    let want = sid === 37 || natL.includes("baccarat 1") ? 1 : 2;
    if (sid === 38 || natL.includes("baccarat 2")) want = 2;
    return want === Number(bacW) ? "won" : "lost";
  }

  const idx = notenumCardIndex(bet);
  if (idx == null) return null;
  const i = idx - 1;

  if (
    (sid >= 39 && sid <= 44) ||
    (natL.startsWith("card ") &&
      !natL.includes("odd") &&
      !natL.includes("even") &&
      !natL.includes("black") &&
      !natL.includes("red") &&
      !natL.includes("low") &&
      !natL.includes("high"))
  ) {
    const want = notenumFixRank(bet);
    const ranks = result.ranks || [];
    if (want == null || i >= ranks.length) return null;
    return Number(ranks[i]) === Number(want) ? "won" : "lost";
  }

  if (
    (sid >= 1 && sid <= 6) ||
    natL.includes("odd card") ||
    (natL.startsWith("odd") && natL.includes("card"))
  ) {
    const odd = result.odd || [];
    if (i >= odd.length) return null;
    return odd[i] ? "won" : "lost";
  }
  if (
    (sid >= 7 && sid <= 12) ||
    natL.includes("even card") ||
    (natL.startsWith("even") && natL.includes("card"))
  ) {
    const odd = result.odd || [];
    if (i >= odd.length) return null;
    return !odd[i] ? "won" : "lost";
  }

  if (
    (sid >= 13 && sid <= 18) ||
    natL.includes("black card") ||
    (natL.startsWith("black") && natL.includes("card"))
  ) {
    const red = result.red || [];
    if (i >= red.length) return null;
    return !red[i] ? "won" : "lost";
  }
  if (
    (sid >= 19 && sid <= 24) ||
    natL.includes("red card") ||
    (natL.startsWith("red") && natL.includes("card"))
  ) {
    const red = result.red || [];
    if (i >= red.length) return null;
    return red[i] ? "won" : "lost";
  }

  if (
    (sid >= 25 && sid <= 30) ||
    natL.includes("low card") ||
    (natL.startsWith("low") && natL.includes("card"))
  ) {
    const low = result.low || [];
    if (i >= low.length) return null;
    return low[i] ? "won" : "lost";
  }
  if (
    (sid >= 31 && sid <= 36) ||
    natL.includes("high card") ||
    (natL.startsWith("high") && natL.includes("card"))
  ) {
    const low = result.low || [];
    if (i >= low.length) return null;
    return !low[i] ? "won" : "lost";
  }

  return null;
}
