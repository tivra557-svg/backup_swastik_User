/**
 * Niche graders — teenunique / joker teen (joker120,joker1) / joker20 / dolidana
 * (Flask local_bets parity).
 */

import {
  parseTeenCardToken,
  teenCompareHands,
  teenHandCategory,
} from "./casinoGamesExotic.js";
import { poisonParseDeal, poisonSideWins } from "./casinoGamesPoker.js";

const JOKER_TEEN_SUITS = ["spade", "heart", "club", "diamond"];
const JOKER_TEEN_RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const DOLIDANA_WIN_DICE = new Set(["3,3", "5,5", "6,6", "5,6", "6,5"]);
const DOLIDANA_LOSE_DICE = new Set(["1,1", "2,2", "4,4", "1,2", "2,1"]);

/* ---------- teenunique ---------- */

export function isTeenuniqueGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teenunique" || g.startsWith("teenunique");
}

export function teenuniqueParseSelection(bet) {
  for (const key of ["nat", "ucard", "oname", "nation"]) {
    const raw = String(bet?.[key] || "").trim();
    if (/^[0-5]{3}$/.test(raw) && new Set(raw).size === 3) {
      return [Number(raw[0]), Number(raw[1]), Number(raw[2])];
    }
  }
  const sid = Math.trunc(Number(bet?.sid) || 0);
  if (sid <= 0) return null;
  const padded = String(sid).padStart(3, "0");
  if (/^[0-5]{3}$/.test(padded) && new Set(padded).size === 3) {
    return [Number(padded[0]), Number(padded[1]), Number(padded[2])];
  }
  return null;
}

export function teenuniqueParseCards(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim());
  const parsed = [];
  for (const tok of tokens.slice(0, 6)) {
    if (!tok || tok === "1") return null;
    const one = parseTeenCardToken(tok);
    if (!one) return null;
    parsed.push(one);
  }
  if (parsed.length < 6) return null;
  return parsed;
}

/** @returns {'won'|'lost'|'void'|null} — void = push */
export function teenuniqueBetOutcome(bet, win, rdesc = "", card = "") {
  const cards = teenuniqueParseCards(card);
  const sel = teenuniqueParseSelection(bet);
  if (!cards || !sel) return null;
  const player = sel.map((i) => cards[i]);
  const opponent = [0, 1, 2, 3, 4, 5]
    .filter((i) => !sel.includes(i))
    .map((i) => cards[i]);
  const cmp = teenCompareHands(player, opponent);
  if (cmp === 0) return "void";
  return cmp === 1 ? "won" : "lost";
}

/* ---------- Unlimited Joker Teenpatti (joker120 / joker1) ---------- */

export function isJoker20Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "joker20" || g.startsWith("joker20");
}

export function isJokerTeenGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  // joker20 also starts with "joker1" — exclude it (Flask order quirk)
  if (isJoker20Gtype(g)) return false;
  return g === "joker120" || g === "joker1" || g.startsWith("joker1");
}

/** @returns {[player 1|2, jokerRank|null]|null} */
export function jokerTeenSidMeta(sid, nat = "") {
  const s = Math.trunc(Number(sid) || 0);
  const natL = String(nat || "")
    .trim()
    .toLowerCase();
  if (s === 14 || (["player a", "a"].includes(natL) && (s === 0 || s === 14)))
    return [1, null];
  if (
    s === 140 ||
    (["player b", "b"].includes(natL) && (s === 0 || s === 140))
  )
    return [2, null];
  if (s === 100) return [1, 10];
  if (s === 101) return [2, 10];
  for (const [rank, sa, sb] of [
    [11, 11, 110],
    [12, 12, 120],
    [13, 13, 130],
  ]) {
    if (s === sa) return [1, rank];
    if (s === sb) return [2, rank];
  }
  if (s >= 1 && s <= 9) return [1, s === 1 ? 14 : s];
  if ([10, 20, 30, 40, 50, 60, 70, 80, 90].includes(s)) {
    const r = Math.trunc(s / 10);
    return [2, r === 1 ? 14 : r];
  }
  if (natL.includes("player a")) return [1, null];
  if (natL.includes("player b")) return [2, null];
  return null;
}

export function jokerTeenParseCards(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim());
  const parsed = [];
  for (const tok of tokens) {
    if (!tok || tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 6) break;
  }
  if (parsed.length < 6) return null;
  return [
    [parsed[0], parsed[2], parsed[4]],
    [parsed[1], parsed[3], parsed[5]],
  ];
}

function catBetter(a, b) {
  if (!b) return true;
  if (a[0] !== b[0]) return a[0] > b[0];
  const ka = a[1] || [];
  const kb = b[1] || [];
  const n = Math.max(ka.length, kb.length);
  for (let i = 0; i < n; i++) {
    const x = ka[i] ?? 0;
    const y = kb[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

function product(arrs) {
  return arrs.reduce(
    (acc, cur) => acc.flatMap((a) => cur.map((c) => [...a, c])),
    [[]]
  );
}

export function jokerTeenBestCategory(hand, jokerRank) {
  if (!jokerRank) return teenHandCategory(hand);
  const fixed = [];
  let nWild = 0;
  for (const c of hand) {
    if (c[0] === jokerRank) nWild += 1;
    else fixed.push(c);
  }
  if (nWild === 0) return teenHandCategory(hand);
  const wildOpts = product([JOKER_TEEN_RANKS, JOKER_TEEN_SUITS]).map(
    ([r, s]) => [r, s]
  );
  // product of wildOpts repeated nWild times
  let combos = [[]];
  for (let i = 0; i < nWild; i++) {
    combos = combos.flatMap((prefix) => wildOpts.map((w) => [...prefix, w]));
  }
  let best = [0, []];
  for (const combo of combos) {
    const trial = [...fixed, ...combo];
    const cat = teenHandCategory(trial);
    if (catBetter(cat, best)) best = cat;
  }
  return best;
}

export function jokerTeenCompare(handA, handB, jokerRank) {
  const ca = jokerTeenBestCategory(handA, jokerRank);
  const cb = jokerTeenBestCategory(handB, jokerRank);
  if (catBetter(ca, cb)) return 1;
  if (catBetter(cb, ca)) return 2;
  return 0;
}

export function jokerTeenMainWinner(win, rdesc = "", card = "", jokerRank = null) {
  const hands = jokerTeenParseCards(card);
  if (hands) return jokerTeenCompare(hands[0], hands[1], jokerRank);
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  if (winS === "0") return 0;
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (["1", "player a", "a"].includes(head)) return 1;
  if (["2", "player b", "b"].includes(head)) return 2;
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function jokerTeenBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "");
  const meta = jokerTeenSidMeta(sid, nat);
  if (!meta) return null;
  const [player, jokerRank] = meta;
  const winner = jokerTeenMainWinner(win, rdesc, card, jokerRank);
  if (winner == null) return null;
  if (winner === 0) return "void";
  return player === winner ? "won" : "lost";
}

/* ---------- joker20 (dealer joker + poison-style sides) ---------- */

export function joker20MainWinner(win, rdesc = "", card = "") {
  const [joker, handA, handB] = poisonParseDeal(card);
  if (joker != null && handA.length === 3 && handB.length === 3) {
    return jokerTeenCompare(handA, handB, joker[0]);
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
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function joker20BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "");
  const natL = nat.toLowerCase();
  const [joker] = poisonParseDeal(card);

  if (
    (sid >= 3 && sid <= 10) ||
    (natL.startsWith("joker") && !natL.includes("player"))
  ) {
    if (!joker) return null;
    return poisonSideWins(sid, nat, joker) ? "won" : "lost";
  }

  const winner = joker20MainWinner(win, rdesc, card);
  if (winner == null) return null;
  if (winner === 0) return "void";
  if (sid === 1 || sid === 2) return sid === winner ? "won" : "lost";
  if (natL.includes("player a") || natL.trim() === "a")
    return winner === 1 ? "won" : "lost";
  if (natL.includes("player b") || natL.trim() === "b")
    return winner === 2 ? "won" : "lost";
  return null;
}

/* ---------- dolidana ---------- */

export function isDolidanaGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "dolidana" || g.startsWith("dolidana");
}

export function parseDolidanaDice(card) {
  const text = String(card || "").trim();
  if (!text) return [null, null];
  for (const chunk of text.split(/[#|]/)) {
    const c = chunk.trim();
    const m = c.match(/^([1-6])\s*[,:\-xX]\s*([1-6])$/);
    if (m) return [Number(m[1]), Number(m[2])];
  }
  const parts = text
    .split(/[,:\-]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
    const d1 = Number(parts[0]);
    const d2 = Number(parts[1]);
    if (d1 >= 1 && d1 <= 6 && d2 >= 1 && d2 <= 6) return [d1, d2];
  }
  return [null, null];
}

export function dolidanaDiceKind(d1, d2) {
  const key = `${Number(d1)},${Number(d2)}`;
  if (DOLIDANA_WIN_DICE.has(key)) return "win";
  if (DOLIDANA_LOSE_DICE.has(key)) return "lose";
  return "pass";
}

export function dolidanaResolveDice(win, rdesc, card = "") {
  let [d1, d2] = parseDolidanaDice(card);
  if (d1 != null) return [d1, d2];
  [d1, d2] = parseDolidanaDice(rdesc);
  if (d1 != null) return [d1, d2];
  const w = String(win || "").trim();
  if (w === "2") return [1, 1];
  if (w === "12") return [6, 6];
  return [null, null];
}

function dolidanaMainWinnerSid(rdesc, card = "") {
  const [d1, d2] = parseDolidanaDice(card);
  if (d1 != null) {
    const kind = dolidanaDiceKind(d1, d2);
    if (kind === "lose") return 1;
    if (kind === "win") return 2;
  }
  const winner = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (winner.includes("player a") || winner === "a") return 1;
  if (winner.includes("player b") || winner === "b") return 2;
  return null;
}

/**
 * @returns {'won'|'lost'|'half'|null}
 * half = Greater/Less than 7 when sum==7 (lose 50% stake)
 */
export function dolidanaBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "");
  const natL = nat.toLowerCase();
  const [d1, d2] = dolidanaResolveDice(win, rdesc, card);
  let total = null;
  if (d1 != null && d2 != null) total = d1 + d2;
  else {
    const w = String(win || "").trim();
    if (/^\d+$/.test(w) && Number(w) >= 2 && Number(w) <= 12) total = Number(w);
  }

  // Main Player A / B
  if (
    sid === 1 ||
    sid === 2 ||
    ((natL.includes("player a") || natL.includes("player b")) &&
      !natL.includes("pair") &&
      !natL.includes("sum"))
  ) {
    if (d1 != null && d2 != null) {
      const kind = dolidanaDiceKind(d1, d2);
      if (kind === "pass") return null;
      if (kind === "lose") return sid === 1 ? "won" : "lost";
      if (kind === "win") return sid === 2 ? "won" : "lost";
    }
    const main = dolidanaMainWinnerSid(rdesc, card);
    if (main != null) return sid === main ? "won" : "lost";
    return null;
  }

  if (total == null && d1 == null) return null;

  if (sid === 3 || natL.includes("any pair")) {
    if (d1 == null) return null;
    return d1 === d2 ? "won" : "lost";
  }

  if ((sid >= 4 && sid <= 9) || natL.includes("pair")) {
    if (d1 == null) return null;
    let want = null;
    const m = natL.match(/([1-6])\s*[-–]\s*\1/);
    if (m) want = Number(m[1]);
    else if (sid >= 4 && sid <= 9) want = sid - 3;
    if (want == null) return "lost";
    return d1 === d2 && d1 === want ? "won" : "lost";
  }

  if (
    (sid >= 10 && sid <= 20) ||
    natL.includes("sum total") ||
    (natL.includes("sum") && /\d/.test(natL))
  ) {
    if (total == null) return null;
    let want = null;
    const m = natL.match(/(\d{1,2})/);
    if (m) want = Number(m[1]);
    else if (sid >= 10 && sid <= 20) want = sid - 8;
    if (want == null) return "lost";
    return total === want ? "won" : "lost";
  }

  if (sid === 21 || natL.trim() === "odd") {
    if (total == null) return null;
    return total % 2 === 1 ? "won" : "lost";
  }
  if (sid === 22 || natL.trim() === "even") {
    if (total == null) return null;
    return total % 2 === 0 ? "won" : "lost";
  }

  if (
    sid === 23 ||
    natL.includes("lucky 7") ||
    ["7", "lucky7"].includes(natL.trim())
  ) {
    if (total == null) return null;
    return total === 7 ? "won" : "lost";
  }
  if (
    sid === 24 ||
    natL.includes("greater") ||
    natL.includes("> 7") ||
    natL.includes(">7")
  ) {
    if (total == null) return null;
    if (total === 7) return "half";
    return total > 7 ? "won" : "lost";
  }
  if (
    sid === 25 ||
    natL.includes("less") ||
    natL.includes("< 7") ||
    natL.includes("<7")
  ) {
    if (total == null) return null;
    if (total === 7) return "half";
    return total < 7 ? "won" : "lost";
  }

  return "lost";
}
