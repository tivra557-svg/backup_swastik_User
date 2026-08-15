/**
 * Patti2 / Teensin / Queen casino graders (Flask local_bets parity).
 */

import {
  parseTeenCardToken,
  teen62ParseCards,
} from "./casinoGamesExotic.js";

const PATTI2_SEQ_PAIRS = [
  [12, 13],
  [14, 2],
  [11, 12],
  [10, 11],
  [9, 10],
  [8, 9],
  [7, 8],
  [6, 7],
  [5, 6],
  [4, 5],
  [3, 4],
  [2, 3],
];
const PATTI2_SEQ_STRENGTH = (() => {
  const map = new Map();
  PATTI2_SEQ_PAIRS.forEach((pair, i) => {
    map.set([...pair].sort((a, b) => a - b).join(","), 12 - i);
  });
  return map;
})();
const PATTI2_PLUS_PREC = [
  "3 card sequence",
  "3 of a kind",
  "3 card pure sequence",
  "4 card colour",
  "4 card sequence",
  "4 card pure sequence",
  "4 of a kind",
];
const TEENSIN_COLOR_PLUS_ODDS = {
  seq: 2.0,
  color: 5.0,
  trio: 20.0,
  pure: 30.0,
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

/* ---------- patti2 ---------- */

export function isPatti2Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "patti2" || g === "vpatti2";
}

export function patti2ParseHands(card) {
  const parsed = [];
  for (const tok of String(card || "").split(",")) {
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 4) break;
  }
  if (parsed.length < 4) return null;
  return [
    [parsed[0], parsed[2]],
    [parsed[1], parsed[3]],
  ];
}

function patti2EvalMainHand(hand) {
  const [r1, s1] = hand[0];
  const [r2, s2] = hand[1];
  const same = s1 === s2;
  if (r1 === r2) return [3, [r1]];
  const key = [r1, r2].sort((a, b) => a - b).join(",");
  const seqS = PATTI2_SEQ_STRENGTH.get(key);
  if (seqS != null) {
    if (same) return [4, [seqS]];
    return [2, [seqS]];
  }
  if (same) return [1, [r1, r2].sort((a, b) => b - a)];
  return [0, [r1, r2].sort((a, b) => b - a)];
}

function tupleGt(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

export function patti2CompareMain(handA, handB) {
  const [ca, ka] = patti2EvalMainHand(handA);
  const [cb, kb] = patti2EvalMainHand(handB);
  if (ca !== cb) return ca > cb ? 1 : 2;
  if (ka.join(",") !== kb.join(",")) return tupleGt(ka, kb) ? 1 : 2;
  return 0;
}

function patti2BacPoints(rank) {
  const r = Math.trunc(Number(rank) || 0);
  if (r === 14) return 1;
  if (r >= 10) return 0;
  return r;
}

function patti2TotalPoints(rank) {
  const r = Math.trunc(Number(rank) || 0);
  return r === 14 ? 1 : r;
}

function patti2BacValue(hand) {
  return hand.reduce((s, c) => s + patti2BacPoints(c[0]), 0) % 10;
}

function patti2HandTotal(hand) {
  return hand.reduce((s, c) => s + patti2TotalPoints(c[0]), 0);
}

function patti2RanksAreSequence(ranks) {
  const rs = [...new Set(ranks.map((r) => Math.trunc(Number(r) || 0)))].sort(
    (a, b) => a - b
  );
  if (rs.length < 2 || rs.length !== ranks.length) return false;
  if (rs.includes(14) && rs.includes(2)) {
    const low = rs.filter((x) => x !== 14);
    if (!low.length || low[0] !== 2) return false;
    return low[low.length - 1] - low[0] === low.length - 1;
  }
  return rs[rs.length - 1] - rs[0] === rs.length - 1;
}

export function patti2ColorPlusLabel(cards) {
  if (cards.length < 3) return "No";
  const ranks = cards.map((c) => c[0]);
  const cnt = {};
  for (const r of ranks) cnt[r] = (cnt[r] || 0) + 1;
  if (Object.values(cnt).some((v) => v >= 4)) return "4 of a kind";

  const pure = (cs) =>
    new Set(cs.map((c) => c[1])).size === 1 &&
    patti2RanksAreSequence(cs.map((c) => c[0]));
  const flush = (cs) => new Set(cs.map((c) => c[1])).size === 1;

  if (cards.length >= 4) {
    const four = cards.slice(0, 4);
    if (pure(four)) return "4 card pure sequence";
    if (patti2RanksAreSequence(four.map((c) => c[0]))) return "4 card sequence";
    if (flush(four)) return "4 card colour";
  }

  let best = null;
  const precIdx = Object.fromEntries(PATTI2_PLUS_PREC.map((n, i) => [n, i]));
  for (const comb of combinations(cards.slice(0, 4), 3)) {
    const rs = comb.map((c) => c[0]);
    let cand = null;
    if (new Set(rs).size === 1) cand = "3 of a kind";
    else if (pure(comb)) cand = "3 card pure sequence";
    else if (patti2RanksAreSequence(rs)) cand = "3 card sequence";
    if (!cand) continue;
    if (best == null || precIdx[cand] > precIdx[best]) best = cand;
  }
  return best || "No";
}

function patti2ParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  const out = {
    winner: null,
    bac_winner: null,
    bac_a: null,
    bac_b: null,
    tot_a: null,
    tot_b: null,
    color_plus: null,
  };
  if (parts.length) {
    const head = parts[0].toLowerCase();
    if (head.includes("player a")) out.winner = 1;
    else if (head.includes("player b")) out.winner = 2;
  }
  if (parts.length > 1) {
    const bac = parts[1];
    if (/\btie\b/i.test(bac)) out.bac_winner = 0;
    else if (/player\s*a/i.test(bac)) out.bac_winner = 1;
    else if (/player\s*b/i.test(bac)) out.bac_winner = 2;
    const m = bac.match(/A\s*:\s*(\d+)\s*\|\s*B\s*:\s*(\d+)/i);
    if (m) {
      out.bac_a = Number(m[1]);
      out.bac_b = Number(m[2]);
    }
  }
  if (parts.length > 2) {
    const m = parts[2].match(/A\s*:\s*(\d+)\s*\|\s*B\s*:\s*(\d+)/i);
    if (m) {
      out.tot_a = Number(m[1]);
      out.tot_b = Number(m[2]);
    }
  }
  if (parts.length > 3) out.color_plus = parts[3].trim();
  return out;
}

export function patti2MainResult(win, rdesc = "", card = "") {
  const hands = patti2ParseHands(card);
  if (hands) return patti2CompareMain(hands[0], hands[1]);
  const parsed = patti2ParseRdesc(rdesc);
  if (parsed.winner === 1 || parsed.winner === 2) return parsed.winner;
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function patti2BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const hands = patti2ParseHands(card);
  const parsed = patti2ParseRdesc(rdesc);

  if (sid === 1 || sid === 2 || natL === "player a" || natL === "player b") {
    const result = patti2MainResult(win, rdesc, card);
    if (result == null) return null;
    if (result === 0) return "void";
    const want = sid === 1 || natL === "player a" ? 1 : 2;
    return want === result ? "won" : "lost";
  }

  if (sid === 3 || sid === 4 || natL.includes("total a") || natL.includes("total b")) {
    const wantA = sid === 3 || natL.includes("total a");
    let total = null;
    if (wantA) {
      total = parsed.tot_a;
      if (total == null && hands) total = patti2HandTotal(hands[0]);
    } else {
      total = parsed.tot_b;
      if (total == null && hands) total = patti2HandTotal(hands[1]);
    }
    if (total == null) return null;
    const line = Number(bet.odds) || 0;
    if (line <= 0) return null;
    return Number(total) >= line ? "won" : "lost";
  }

  if (sid === 5 || sid === 6 || natL.includes("baccarat")) {
    let wantA;
    if (sid === 5) wantA = true;
    else if (sid === 6) wantA = false;
    else {
      wantA = natL.includes("baccarat a") || /\ba\b/.test(natL);
      if (natL.includes("baccarat b") || /\bb\b/.test(natL)) wantA = false;
    }
    let bacW = parsed.bac_winner;
    let ba = parsed.bac_a;
    let bb = parsed.bac_b;
    if (bacW == null && hands) {
      ba = patti2BacValue(hands[0]);
      bb = patti2BacValue(hands[1]);
      bacW = ba === bb ? 0 : ba > bb ? 1 : 2;
    }
    if (bacW == null && ba != null && bb != null)
      bacW = ba === bb ? 0 : ba > bb ? 1 : 2;
    if (bacW == null) return null;
    if (Number(bacW) === 0) return "lost";
    const want = wantA ? 1 : 2;
    return want === Number(bacW) ? "won" : "lost";
  }

  if (sid === 7 || natL.includes("color plus") || natL.includes("colour plus")) {
    let label = parsed.color_plus;
    if (!label && hands) label = patti2ColorPlusLabel(hands[0].concat(hands[1]));
    if (!label) return null;
    if (["no", "none", ""].includes(String(label).trim().toLowerCase()))
      return "lost";
    return "won";
  }

  return null;
}

/* ---------- teensin ---------- */

export function isTeensinGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teensin" || g === "vteensin";
}

export function teensinParseHands(card) {
  return teen62ParseCards(card);
}

function teensinPointValue(rank) {
  const r = Math.trunc(Number(rank) || 0);
  if (r >= 2 && r <= 9) return r;
  if (r === 14) return 1;
  if (r >= 10) return 0;
  return r;
}

function teensinBacValue(hand) {
  return hand.reduce((s, c) => s + teensinPointValue(c[0]), 0) % 10;
}

function teensinRanksDesc(hand) {
  return hand.map((c) => c[0]).sort((a, b) => b - a);
}

function teensinIsTrio(hand) {
  return hand.length === 3 && new Set(hand.map((c) => c[0])).size === 1;
}

function teensinHasPair(hand) {
  const cnt = {};
  for (const c of hand) cnt[c[0]] = (cnt[c[0]] || 0) + 1;
  return Object.values(cnt).some((v) => v >= 2);
}

export function teensinCompareHighCards(handA, handB) {
  const ra = teensinRanksDesc(handA);
  const rb = teensinRanksDesc(handB);
  for (let i = 0; i < Math.min(ra.length, rb.length); i++) {
    if (ra[i] !== rb[i]) return ra[i] > rb[i] ? 1 : 2;
  }
  return 0;
}

export function teensinCompareMain(handA, handB) {
  const ta = teensinIsTrio(handA);
  const tb = teensinIsTrio(handB);
  if (ta || tb) {
    if (ta && !tb) return 1;
    if (tb && !ta) return 2;
    const ra = handA[0][0];
    const rb = handB[0][0];
    if (ra !== rb) return ra > rb ? 1 : 2;
    return 0;
  }
  const ba = teensinBacValue(handA);
  const bb = teensinBacValue(handB);
  if (ba !== bb) return ba > bb ? 1 : 2;
  return teensinCompareHighCards(handA, handB);
}

function teensinRanksAreSequence(ranks) {
  const rs = [...new Set(ranks.map((r) => Math.trunc(Number(r) || 0)))].sort(
    (a, b) => a - b
  );
  if (rs.length !== 3 || rs.length !== ranks.length) return false;
  return rs[2] - rs[0] === 2;
}

export function teensinColorPlusKind(hand) {
  if (hand.length < 3) return null;
  const ranks = hand.map((c) => c[0]);
  const suits = hand.map((c) => c[1]);
  const sameSuit = new Set(suits).size === 1;
  const isSeq = teensinRanksAreSequence(ranks);
  if (isSeq && sameSuit) return "pure";
  if (new Set(ranks).size === 1) return "trio";
  if (sameSuit) return "color";
  if (isSeq) return "seq";
  return null;
}

function teensinParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  const out = {
    winner: null,
    bac_a: null,
    bac_b: null,
    high_winner: null,
    pair_a: false,
    pair_b: false,
    color_a: null,
    color_b: null,
    lucky9: null,
  };
  if (parts.length) {
    const head = parts[0];
    if (/\btie\b/i.test(head)) out.winner = 0;
    else if (/player\s*a/i.test(head)) out.winner = 1;
    else if (/player\s*b/i.test(head)) out.winner = 2;
    const m = head.match(/A\s*:\s*(\d+)\s*\|\s*B\s*:\s*(\d+)/i);
    if (m) {
      out.bac_a = Number(m[1]);
      out.bac_b = Number(m[2]);
    }
  }
  if (parts.length > 1) {
    const hc = parts[1];
    if (/\btie\b/i.test(hc)) out.high_winner = 0;
    else if (/player\s*a/i.test(hc)) out.high_winner = 1;
    else if (/player\s*b/i.test(hc)) out.high_winner = 2;
    else if (hc === "-" || hc === "") out.high_winner = 0;
  }
  if (parts.length > 2) {
    if (/player\s*a/i.test(parts[2])) out.pair_a = true;
    if (/player\s*b/i.test(parts[2])) out.pair_b = true;
  }
  if (parts.length > 3) {
    const cp = parts[3].trim();
    if (cp && cp !== "-") {
      for (const [side, key] of [
        ["a", "color_a"],
        ["b", "color_b"],
      ]) {
        const m = cp.match(new RegExp(`\\b${side}\\s*:\\s*([^|]+)`, "i"));
        if (m) out[key] = m[1].trim();
      }
    }
  }
  if (parts.length > 4) {
    const lucky = parts[4].trim().toLowerCase();
    if (["yes", "y", "1", "true"].includes(lucky)) out.lucky9 = true;
    else if (["no", "n", "0", "false", "-"].includes(lucky)) out.lucky9 = false;
  }
  return out;
}

function teensinRdescColorKind(label) {
  if (!label) return null;
  const t = String(label).trim().toLowerCase();
  if (!t || ["no", "-", "none"].includes(t)) return null;
  if (t.includes("pure") || t.includes("straight flush")) return "pure";
  if (t.includes("trio") || t.includes("trail") || t.includes("three"))
    return "trio";
  if (t.includes("colour") || t.includes("color") || t.includes("flush"))
    return "color";
  if (t.includes("straight") || t.includes("sequence") || t.includes("seq"))
    return "seq";
  return null;
}

export function teensinMainResult(win, rdesc = "", card = "") {
  const hands = teensinParseHands(card);
  if (hands) return teensinCompareMain(hands[0], hands[1]);
  const parsed = teensinParseRdesc(rdesc);
  if ([0, 1, 2].includes(parsed.winner)) return parsed.winner;
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  if (winS === "0" || winS === "3") return 0;
  return null;
}

function teensinLucky9(hands) {
  return hands.some((hand) => hand.some((c) => c[0] === 9));
}

/** @returns {'won'|'lost'|'void'|null} */
export function teensinBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const hands = teensinParseHands(card);
  const parsed = teensinParseRdesc(rdesc);

  if (sid === 1 || sid === 2 || natL === "player a" || natL === "player b") {
    const result = teensinMainResult(win, rdesc, card);
    if (result == null) return null;
    if (result === 0) return "void";
    const want = sid === 1 || natL === "player a" ? 1 : 2;
    return want === result ? "won" : "lost";
  }

  if (sid === 3 || sid === 4 || natL.includes("high card")) {
    const want = sid === 4 || natL.includes("high card b") ? 2 : 1;
    let hc;
    if (hands) hc = teensinCompareHighCards(hands[0], hands[1]);
    else {
      if (parsed.high_winner == null) return null;
      hc = Number(parsed.high_winner);
    }
    if (hc === 0) return "void";
    return want === hc ? "won" : "lost";
  }

  if (sid === 5 || sid === 6 || natL.includes("pair")) {
    const wantA = !(sid === 6 || natL.includes("pair b"));
    let hit;
    if (hands) hit = teensinHasPair(wantA ? hands[0] : hands[1]);
    else if (String(rdesc || "").trim())
      hit = Boolean(wantA ? parsed.pair_a : parsed.pair_b);
    else return null;
    return hit ? "won" : "lost";
  }

  if (
    sid === 7 ||
    sid === 8 ||
    natL.includes("color plus") ||
    natL.includes("colour plus")
  ) {
    const wantA = !(
      sid === 8 ||
      natL.includes("color plus b") ||
      natL.includes("colour plus b")
    );
    let kind = null;
    if (hands) kind = teensinColorPlusKind(wantA ? hands[0] : hands[1]);
    else if (String(rdesc || "").trim()) {
      const label = wantA ? parsed.color_a : parsed.color_b;
      kind = teensinRdescColorKind(label);
    } else return null;
    return kind ? "won" : "lost";
  }

  if (
    sid === 9 ||
    natL.includes("lucky 9") ||
    natL.replace(/\s+/g, "").includes("lucky9")
  ) {
    let hit;
    if (hands) hit = teensinLucky9(hands);
    else {
      hit = parsed.lucky9;
      if (hit == null) return null;
    }
    return hit ? "won" : "lost";
  }

  return null;
}

/** Decimal odds for winning Color Plus, or null. */
export function teensinColorPlusOdds(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  if (
    sid !== 7 &&
    sid !== 8 &&
    !natL.includes("color plus") &&
    !natL.includes("colour plus")
  )
    return null;
  let wantA =
    sid === 7 ||
    natL.includes("color plus a") ||
    natL.includes("colour plus a");
  if (
    sid === 8 ||
    natL.includes("color plus b") ||
    natL.includes("colour plus b")
  )
    wantA = false;
  const hands = teensinParseHands(card);
  let kind = null;
  if (hands) kind = teensinColorPlusKind(wantA ? hands[0] : hands[1]);
  else {
    const parsed = teensinParseRdesc(rdesc);
    kind = teensinRdescColorKind(wantA ? parsed.color_a : parsed.color_b);
  }
  if (!kind) return null;
  return TEENSIN_COLOR_PLUS_ODDS[kind];
}

/* ---------- queen ---------- */

export function isQueenGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "queen" || g === "vqueen";
}

function queenCardPoints(tok) {
  const one = parseTeenCardToken(tok);
  if (!one) return 0;
  const r = one[0];
  return r === 14 ? 1 : r;
}

/** Round-robin deal into Total 0–3; highest face-sum wins (sid 1–4). */
export function queenComputeWinner(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const totals = [0, 0, 0, 0];
  let seat = 0;
  let dealt = 0;
  for (const tok of tokens) {
    if (tok === "1") {
      seat = (seat + 1) % 4;
      continue;
    }
    const pts = queenCardPoints(tok);
    if (!pts && !parseTeenCardToken(tok)) continue;
    totals[seat] += pts || queenCardPoints(tok);
    dealt++;
    seat = (seat + 1) % 4;
  }
  if (dealt < 4) return null;
  let best = 0;
  for (let i = 1; i < 4; i++) {
    if (totals[i] > totals[best]) best = i;
  }
  // Ambiguous tie → need upstream win
  if (totals.filter((t) => t === totals[best]).length > 1) return null;
  return best + 1;
}

export function queenMainResult(win, rdesc = "", card = "") {
  const computed = queenComputeWinner(card);
  if (computed != null) return computed;
  const winS = String(win || "").trim();
  if (["1", "2", "3", "4"].includes(winS)) return Number(winS);
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  const m = head.match(/total\s*([0-3])\b/);
  if (m) return Number(m[1]) + 1;
  return null;
}

/** @returns {'won'|'lost'|null} */
export function queenBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const result = queenMainResult(win, rdesc, card);
  if (result == null) return null;
  let want = null;
  if (sid >= 1 && sid <= 4) want = sid;
  else {
    const m = natL.match(/total\s*([0-3])\b/);
    if (m) want = Number(m[1]) + 1;
  }
  if (want == null) return null;
  return want === result ? "won" : "lost";
}
