/**
 * Niche casino graders — ab3 / ab20 / abj / race20 / race17 / race2 /
 * baccarat / baccarat2 (Flask local_bets parity).
 */

import { parseTeenCardToken } from "./casinoGamesExotic.js";

const AB3_RANK_BY_SID = {
  1: "A",
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  21: "A",
  22: "2",
  23: "3",
  24: "4",
  25: "5",
  26: "6",
  27: "7",
  28: "8",
  29: "9",
  30: "10",
  31: "J",
  32: "Q",
  33: "K",
};

const RACE20_SUIT_SID = { spade: 1, heart: 2, club: 3, diamond: 4 };
const RACE20_SID_SUIT = { 1: "spade", 2: "heart", 3: "club", 4: "diamond" };
const RACE20_WIN_WITH = { 7: 5, 8: 6, 9: 7, 10: 15, 11: 16, 12: 17 };

export function isAb3Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "ab3";
}

export function isAb4Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "ab4";
}

export function isRace20Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "race20";
}

export function isBaccaratGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return (
    ["baccarat", "pbaccarat", "tbaccarat"].includes(g) ||
    g.startsWith("pbaccarat") ||
    g.startsWith("tbaccarat")
  );
}

function ab3TokenRank(tok) {
  const t = String(tok || "")
    .trim()
    .toUpperCase();
  if (!t || t === "1") return "";
  if (t.startsWith("10")) return "10";
  const ch = t[0];
  return "A23456789JQK".includes(ch) ? ch : "";
}

function ab3SideAtIndex(idx) {
  return idx % 2 === 0 ? "bahar" : "andar";
}

function ab3ParseShoe(card) {
  return String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p && p !== "1");
}

function ab3ParseSelection(sid, nat) {
  const natU = String(nat || "")
    .trim()
    .toUpperCase();
  const sidI = Math.trunc(Number(sid) || 0);
  if (/^CARD\s*\d+/.test(natU)) return [null, null];
  const m = natU.match(/^(ANDAR|BAHAR)\s*(A|10|[2-9JQK])\b/);
  if (m) return [m[1].toLowerCase(), m[2]];
  if (sidI in AB3_RANK_BY_SID) {
    const side = sidI <= 13 ? "andar" : "bahar";
    return [side, AB3_RANK_BY_SID[sidI]];
  }
  return [null, null];
}

function ab3ChildSid(bet) {
  const etid = Math.trunc(Number(bet.etid) || 0);
  const sid = Math.trunc(Number(bet.sid) || 0);
  if (etid in AB3_RANK_BY_SID) return etid;
  return sid;
}

function ab3AfterIdx(bet) {
  const oname = String(bet.oname || "").trim();
  const m = oname.match(/^n(\d+)$/i);
  if (m) return Math.max(0, Number(m[1]));
  return 0;
}

function ab3BaharFirstPayout(pos1) {
  if (pos1 >= 1 && pos1 <= 31) return "win25";
  if (pos1 >= 33 && pos1 <= 45) return "win20";
  return null;
}

/**
 * @returns {'won'|'lost'|'void'|'win25'|'win20'|null}
 * null = pending / not ready
 */
export function ab3BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const childSid = ab3ChildSid(bet);
  const nat = String(bet.nat || "");
  const btype = String(bet.otype || "back").toLowerCase();
  const toks = ab3ParseShoe(card);
  const n = toks.length;
  const after = Math.min(ab3AfterIdx(bet), n);

  if (
    /^card\s*\d+/i.test(nat.trim()) ||
    (sid >= 40 && !(sid in AB3_RANK_BY_SID) && !(childSid in AB3_RANK_BY_SID))
  ) {
    if (n >= 50) return "void";
    return null;
  }

  const [side, rank] = ab3ParseSelection(childSid, nat);
  if (!side || !rank) return null;

  const end = Math.min(n, 50);
  for (let i = after; i < end; i++) {
    if (ab3TokenRank(toks[i]) !== rank) continue;
    const hit = ab3SideAtIndex(i);
    let raw;
    if (hit !== side) raw = "lost";
    else if (side === "bahar" && i === after && hit === "bahar")
      raw = ab3BaharFirstPayout(i + 1) || "won";
    else raw = "won";
    if (btype === "lay") {
      if (raw === "won" || raw === "win25" || raw === "win20") return "lost";
      return raw === "lost" ? "won" : raw;
    }
    return raw;
  }
  if (n >= 50) return "void";
  return null;
}

function ab4SideAtIndex(idx) {
  // Card 1 (index 0) is Andar — opposite of ab3 live parity
  return idx % 2 === 0 ? "andar" : "bahar";
}

/**
 * Andar Bahar 150 — opposite-side first match → lose80 (20% refund).
 * @returns {'won'|'lost'|'lose80'|'void'|null}
 */
export function ab4BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const childSid = ab3ChildSid(bet);
  const nat = String(bet.nat || "");
  const btype = String(bet.otype || "back").toLowerCase();
  const toks = ab3ParseShoe(card);
  const n = toks.length;
  const after = Math.min(ab3AfterIdx(bet), n);

  if (
    /^card\s*\d+/i.test(nat.trim()) ||
    (sid >= 40 && !(sid in AB3_RANK_BY_SID) && !(childSid in AB3_RANK_BY_SID))
  ) {
    if (n >= 150) return "void";
    return null;
  }

  const [side, rank] = ab3ParseSelection(childSid, nat);
  if (!side || !rank) return null;

  const limit = side === "andar" ? 149 : 150;
  const end = Math.min(n, limit);
  for (let i = after; i < end; i++) {
    if (ab3TokenRank(toks[i]) !== rank) continue;
    const hit = ab4SideAtIndex(i);
    let raw = hit === side ? "won" : "lose80";
    if (btype === "lay") {
      if (raw === "won") return "lost";
      if (raw === "lose80") return "won";
      return raw;
    }
    return raw;
  }
  if (n >= limit) return "void";
  return null;
}

/* ---------- race20 ---------- */

function race20PointValue(rank) {
  return rank === 14 ? 1 : rank;
}

export function race20Simulate(card) {
  const counts = { spade: 0, heart: 0, club: 0, diamond: 0 };
  let points = 0;
  let n = 0;
  for (const tok of String(card || "").split(",")) {
    const parsed = parseTeenCardToken(tok);
    if (!parsed) continue;
    const [rank, suit] = parsed;
    if (!(suit in counts)) continue;
    if (rank === 13) continue;
    points += race20PointValue(rank);
    counts[suit] += 1;
    n += 1;
    if (counts[suit] >= 5) {
      return {
        winner: RACE20_SUIT_SID[suit],
        points,
        cards: n,
        counts: { ...counts },
      };
    }
  }
  return null;
}

function race20ParseRdesc(rdesc) {
  const text = String(rdesc || "").trim();
  if (!text) return null;
  const m = text.match(
    /K(?:\s*of)?\s*(Spade|Heart|Club|Diamond)\s*#\s*(\d+)\s*#\s*(\d+)/i
  );
  if (!m) return null;
  const suit = m[1].toLowerCase();
  return {
    winner: RACE20_SUIT_SID[suit],
    points: Number(m[2]),
    cards: Number(m[3]),
  };
}

export function race20Result(win, rdesc = "", card = "") {
  const sim = race20Simulate(card);
  if (sim) return sim;
  const parsed = race20ParseRdesc(rdesc);
  if (parsed?.winner) return parsed;
  const winS = String(win || "").trim();
  if (["1", "2", "3", "4"].includes(winS)) {
    return { ...(parsed || {}), winner: Number(winS) };
  }
  return null;
}

function race20IsTotalFancy(sid, nat) {
  if (sid === 5 || sid === 6) return true;
  const natL = String(nat || "")
    .trim()
    .toLowerCase();
  return natL.includes("total points") || natL.includes("total cards");
}

/** @returns {'won'|'lost'|null} */
export function race20BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const result = race20Result(win, rdesc, card);
  if (!result?.winner) return null;
  const winner = Number(result.winner);
  const points = result.points;
  const nCards = result.cards;

  if (
    sid in RACE20_SID_SUIT ||
    ["spade", "heart", "club", "diamond"].some((s) => natL.includes(s))
  ) {
    let want = sid in RACE20_SID_SUIT ? sid : null;
    if (want == null) {
      for (const [suit, s] of Object.entries(RACE20_SUIT_SID)) {
        if (natL.includes(suit)) want = s;
      }
    }
    if (want == null) return null;
    return want === winner ? "won" : "lost";
  }

  if (race20IsTotalFancy(sid, natL)) {
    let actual = null;
    if (sid === 5 || natL.includes("total points"))
      actual = points != null ? Number(points) : null;
    else if (sid === 6 || natL.includes("total cards"))
      actual = nCards != null ? Number(nCards) : null;
    if (actual == null) return null;
    const line = Number(bet.odds) || 0;
    if (line <= 0) return null;
    return actual >= line ? "won" : "lost";
  }

  let wantN = RACE20_WIN_WITH[sid];
  if (wantN == null) {
    const m = natL.match(/win\s*with\s*(\d+)/);
    if (m) wantN = Number(m[1]);
  }
  if (wantN != null) {
    if (nCards == null) return null;
    return Number(nCards) === Number(wantN) ? "won" : "lost";
  }
  return null;
}

/* ---------- baccarat ---------- */

function bacPoint(rank) {
  if (rank === 14) return 1;
  if (rank >= 10) return 0;
  return rank;
}

export function baccaratParseDeal(card) {
  const tokens = String(card || "").split(",");
  const slots = [];
  for (let i = 0; i < 6; i++) {
    const tok = (tokens[i] || "").trim();
    if (!tok || tok === "1") {
      slots.push(null);
      continue;
    }
    slots.push(parseTeenCardToken(tok));
  }
  if (!slots[0] || !slots[1] || !slots[2] || !slots[3]) return null;
  const player = [slots[0], slots[2]];
  const banker = [slots[1], slots[3]];
  if (slots[4]) player.push(slots[4]);
  if (slots[5]) banker.push(slots[5]);
  return [player, banker];
}

function bacTotal(hand) {
  return hand.reduce((s, c) => s + bacPoint(c[0]), 0) % 10;
}

export function baccaratMainResult(win, rdesc = "", card = "") {
  const deal = baccaratParseDeal(card);
  if (deal) {
    const [player, banker] = deal;
    const pt = bacTotal(player);
    const bt = bacTotal(banker);
    if (pt > bt) return [1, pt, bt];
    if (bt > pt) return [2, pt, bt];
    return [3, pt, bt];
  }
  const winS = String(win || "").trim();
  if (["1", "2", "3"].includes(winS)) return [Number(winS), -1, -1];
  const head = String(rdesc || "").split("#")[0].trim().toLowerCase();
  if (head.includes("tie")) return [3, -1, -1];
  if (head.includes("player")) return [1, -1, -1];
  if (head.includes("banker")) return [2, -1, -1];
  return null;
}

function bacIsPair(hand) {
  return hand.length >= 2 && hand[0][0] === hand[1][0];
}

function bacIsPerfectPair(hand) {
  return (
    hand.length >= 2 &&
    hand[0][0] === hand[1][0] &&
    hand[0][1] === hand[1][1]
  );
}

/**
 * @returns {'won'|'lost'|'void'|'halfwin'|null}
 */
export function baccaratBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = baccaratParseDeal(card);
  const main = baccaratMainResult(win, rdesc, card);

  if (
    sid === 1 ||
    sid === 2 ||
    sid === 3 ||
    ["player", "banker", "tie", "tie game"].includes(natL)
  ) {
    if (!main) return null;
    const [winner, , bt] = main;
    if (sid === 3 || natL === "tie" || natL === "tie game")
      return winner === 3 ? "won" : "lost";
    if (winner === 3) return "void";
    if (sid === 1 || natL === "player") return winner === 1 ? "won" : "lost";
    if (winner !== 2) return "lost";
    if (
      bt === 6 ||
      (bt < 0 && deal && bacTotal(deal[1]) === 6)
    )
      return "halfwin";
    return "won";
  }

  if (!deal) return null;
  const [player, banker] = deal;
  const nCards = player.length + banker.length;
  const pp = bacIsPair(player);
  const bp = bacIsPair(banker);
  const perfect = bacIsPerfectPair(player) || bacIsPerfectPair(banker);
  const either = pp || bp;

  if (sid === 4 || natL === "player pair") return pp ? "won" : "lost";
  if (sid === 5 || natL === "banker pair") return bp ? "won" : "lost";
  if (sid === 6 || natL.includes("perfect pair")) return perfect ? "won" : "lost";
  if (sid === 7 || natL === "big") return nCards === 5 || nCards === 6 ? "won" : "lost";
  if (sid === 8 || natL === "small") return nCards === 4 ? "won" : "lost";
  if (sid === 9 || natL.includes("either pair")) return either ? "won" : "lost";
  return null;
}

/* ---------- ab20 ---------- */

export function isAb20Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "ab20";
}

function ab20FirstHitMap(card) {
  const out = {};
  const toks = ab3ParseShoe(card);
  for (let i = 0; i < toks.length; i++) {
    const rank = ab3TokenRank(toks[i]);
    if (!rank || rank in out) continue;
    out[rank] = [ab3SideAtIndex(i), i];
  }
  return out;
}

function ab20ResultReady(win, rdesc, card) {
  const toks = ab3ParseShoe(card);
  if (toks.length < 2) return false;
  if (/\d/.test(String(rdesc || ""))) return true;
  if (toks.length >= 48) return true;
  const winS = String(win || "").trim();
  if (winS && toks.length >= 20) return true;
  return false;
}

function ab20ParseSelection(sid, nat) {
  const natU = String(nat || "")
    .trim()
    .toUpperCase();
  const sidI = Math.trunc(Number(sid) || 0);
  if (sidI in AB3_RANK_BY_SID) {
    const side = sidI <= 13 ? "andar" : "bahar";
    return [side, AB3_RANK_BY_SID[sidI]];
  }
  const m = natU.match(/^(ANDAR|BAHAR)\s*(A|10|[2-9JQK])\b/);
  if (m) return [m[1].toLowerCase(), m[2]];
  return [null, null];
}

/** @returns {'won'|'lost'|'win25'|null} */
export function ab20BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "");
  const btype = String(bet.otype || "back").toLowerCase();
  const [side, rank] = ab20ParseSelection(sid, nat);
  if (!side || !rank) return null;

  const hits = ab20FirstHitMap(card);
  let raw;
  if (!(rank in hits)) {
    if (ab20ResultReady(win, rdesc, card)) raw = "lost";
    else return null;
  } else {
    const [hitSide, idx] = hits[rank];
    if (hitSide !== side) raw = "lost";
    else if (side === "bahar" && idx === 0) raw = "win25";
    else raw = "won";
  }
  if (btype === "lay") {
    if (raw === "won" || raw === "win25") return "lost";
    return raw === "lost" ? "won" : raw;
  }
  return raw;
}

/* ---------- race17 ---------- */

const RACE17_BIG = new Set([7, 8, 9]);
const RACE17_ZERO = new Set([10, 11, 12, 13]);

export function isRace17Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "race17" || g === "vrace17";
}

function race17Point(rank) {
  if (rank === 14) return 1;
  if (rank >= 10) return 0;
  return rank;
}

function race17ParseCards(card) {
  const out = [];
  for (const tok of String(card || "").split(",")) {
    const t = tok.trim();
    if (!t) continue;
    if (t === "1") break;
    const one = parseTeenCardToken(t);
    if (one) {
      out.push(one);
      if (out.length >= 5) break;
    }
  }
  return out;
}

export function race17Simulate(card) {
  const cards = race17ParseCards(card);
  if (!cards.length) return null;
  const dealt = [];
  let total = 0;
  for (const c of cards) {
    dealt.push(c);
    total += race17Point(c[0]);
    if (total >= 17 || dealt.length >= 5) break;
  }
  if (total < 17 && dealt.length < 5) return null;
  return {
    reached: total >= 17,
    total,
    cards: dealt,
    n: dealt.length,
    big: dealt.map((c) => (RACE17_BIG.has(c[0]) ? "Big" : "Small")),
    zero: dealt.map((c) => (RACE17_ZERO.has(c[0]) ? "Yes" : "No")),
    any_zero: dealt.some((c) => RACE17_ZERO.has(c[0])),
  };
}

function race17ParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  if (!parts[0]) return null;
  const m = parts[0].match(/^(Yes|No)\s*(?:\((\d+)\))?/i);
  if (!m) return null;
  const reached = m[1].toLowerCase() === "yes";
  const total = m[2] ? Number(m[2]) : null;
  const big = parts.length > 1 ? (parts[1].match(/Big|Small/gi) || []) : [];
  const zero = parts.length > 2 ? (parts[2].match(/Yes|No/gi) || []) : [];
  let anyZero = null;
  if (parts.length > 3) {
    const az = parts[3].toLowerCase();
    if (az === "yes" || az === "y") anyZero = true;
    else if (az === "no" || az === "n") anyZero = false;
  }
  return {
    reached,
    total,
    cards: null,
    n: Math.max(big.length, zero.length) || null,
    big: big.map((b) => b[0].toUpperCase() + b.slice(1).toLowerCase()),
    zero: zero.map((z) => (z.toLowerCase() === "yes" ? "Yes" : "No")),
    any_zero: anyZero,
  };
}

export function race17Result(win, rdesc = "", card = "") {
  const sim = race17Simulate(card);
  if (sim) return sim;
  const parsed = race17ParseRdesc(rdesc);
  if (parsed) return parsed;
  const winS = String(win || "").trim();
  if (winS === "0" || winS === "1") {
    return {
      reached: winS === "1",
      total: null,
      cards: null,
      n: null,
      big: [],
      zero: [],
      any_zero: null,
    };
  }
  return null;
}

function race17CardIndex(bet) {
  const nat = String(bet.nat || "");
  const m = nat.match(/-\s*(\d+)\s*$/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 5) return n;
  }
  const sid = Math.trunc(Number(bet.sid) || 0);
  if (sid >= 2 && sid <= 6) return sid - 1;
  if (sid >= 7 && sid <= 11) return sid - 6;
  const etid = Math.trunc(Number(bet.etid) || 0);
  if (etid >= 1 && etid <= 5) return etid;
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function race17BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const result = race17Result(win, rdesc, card);
  if (!result) return null;

  if (sid === 1 || natL.includes("race to 17") || natL === "race17") {
    if (result.reached == null) return null;
    return result.reached ? "won" : "lost";
  }

  if (sid === 12 || natL.includes("any zero")) {
    let az = result.any_zero;
    if (az == null) {
      if (result.cards) az = result.cards.some((c) => RACE17_ZERO.has(c[0]));
      else return null;
    }
    return az ? "won" : "lost";
  }

  if ((sid >= 2 && sid <= 6) || natL.includes("big card")) {
    const idx = race17CardIndex(bet);
    if (idx == null) return null;
    const cards = result.cards;
    const big = result.big || [];
    if (cards) {
      if (idx > cards.length) return "void";
      return RACE17_BIG.has(cards[idx - 1][0]) ? "won" : "lost";
    }
    if (idx > big.length) {
      if (
        result.reached != null &&
        (result.n != null || big.length || result.total != null)
      ) {
        const n = result.n || big.length;
        if (n && idx > n) return "void";
      }
      return null;
    }
    return String(big[idx - 1]).toLowerCase() === "big" ? "won" : "lost";
  }

  if ((sid >= 7 && sid <= 11) || natL.includes("zero card")) {
    const idx = race17CardIndex(bet);
    if (idx == null) return null;
    const cards = result.cards;
    const zero = result.zero || [];
    if (cards) {
      if (idx > cards.length) return "void";
      return RACE17_ZERO.has(cards[idx - 1][0]) ? "won" : "lost";
    }
    if (idx > zero.length) {
      if (
        result.reached != null &&
        (result.n != null || zero.length || result.total != null)
      ) {
        const n = result.n || zero.length;
        if (n && idx > n) return "void";
      }
      return null;
    }
    return String(zero[idx - 1]).toLowerCase() === "yes" ? "won" : "lost";
  }

  return null;
}

/* ---------- baccarat2 ---------- */

export function isBaccarat2Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "baccarat2";
}

function baccarat2WinningScore(win, rdesc, card) {
  const main = baccaratMainResult(win, rdesc, card);
  if (!main) return null;
  const [winner, pt, bt] = main;
  if (winner === 1) return [1, pt >= 0 ? pt : -1];
  if (winner === 2) return [2, bt >= 0 ? bt : -1];
  if (pt >= 0) return [3, pt];
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  if (parts.length && /^\d+$/.test(parts[parts.length - 1]))
    return [3, Number(parts[parts.length - 1])];
  return [3, 0];
}

function baccarat2ScoreBucket(score) {
  if (score >= 1 && score <= 4) return 6;
  if (score === 5 || score === 6) return 7;
  if (score === 7) return 8;
  if (score === 8) return 9;
  if (score === 9) return 10;
  return null;
}

/** @returns {'won'|'lost'|'void'|'halfwin'|null} */
export function baccarat2BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = baccaratParseDeal(card);
  const main = baccaratMainResult(win, rdesc, card);

  if (
    sid === 1 ||
    sid === 2 ||
    sid === 3 ||
    ["player", "banker", "tie", "tie game"].includes(natL)
  ) {
    if (!main) return null;
    const [winner, , bt] = main;
    if (sid === 3 || natL === "tie" || natL === "tie game")
      return winner === 3 ? "won" : "lost";
    if (winner === 3) return "void";
    if (sid === 1 || natL === "player") return winner === 1 ? "won" : "lost";
    if (winner !== 2) return "lost";
    if (bt === 6 || (bt < 0 && deal && bacTotal(deal[1]) === 6))
      return "halfwin";
    return "won";
  }

  if (!deal) return null;
  const [player, banker] = deal;
  if (sid === 4 || natL === "player pair")
    return bacIsPair(player) ? "won" : "lost";
  if (sid === 5 || natL === "banker pair")
    return bacIsPair(banker) ? "won" : "lost";

  const scoreInfo = baccarat2WinningScore(win, rdesc, card);
  if (!scoreInfo) return null;
  const [winner, score] = scoreInfo;
  if (winner === 3 || score < 0) {
    if (winner === 3) {
      if (
        [6, 7, 8, 9, 10].includes(sid) ||
        natL.startsWith("score")
      )
        return "lost";
      return null;
    }
    return null;
  }
  const bucket = baccarat2ScoreBucket(score);
  if (sid === 6 || natL === "score 1-4" || natL === "1-4")
    return bucket === 6 ? "won" : "lost";
  if (sid === 7 || natL === "score 5-6" || natL === "5-6")
    return bucket === 7 ? "won" : "lost";
  if (sid === 8 || natL === "score 7") return bucket === 8 ? "won" : "lost";
  if (sid === 9 || natL === "score 8") return bucket === 9 ? "won" : "lost";
  if (sid === 10 || natL === "score 9") return bucket === 10 ? "won" : "lost";
  return null;
}

/* ---------- race2 ---------- */

const RACE2_SUIT_RANK = { spade: 4, heart: 3, club: 2, diamond: 1 };
const RACE2_NAT_SID = {
  "player a": 1,
  a: 1,
  "player b": 2,
  b: 2,
  "player c": 3,
  c: 3,
  "player d": 4,
  d: 4,
};

export function isRace2Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "race2" || g === "vrace2";
}

export function race2ParseCards(card) {
  const parsed = [];
  for (const tok of String(card || "").split(",")) {
    const t = tok.trim();
    if (!t || t === "1") continue;
    const one = parseTeenCardToken(t);
    if (one) parsed.push(one);
    if (parsed.length >= 4) break;
  }
  if (parsed.length < 4) return null;
  return parsed.slice(0, 4);
}

function race2CardKey(c) {
  return [c[0], RACE2_SUIT_RANK[String(c[1]).toLowerCase()] || 0];
}

export function race2WinnerSid(cards) {
  if (!cards || cards.length < 4) return null;
  const order = [0, 1, 2, 3].sort((a, b) => {
    const ka = race2CardKey(cards[a]);
    const kb = race2CardKey(cards[b]);
    if (kb[0] !== ka[0]) return kb[0] - ka[0];
    return kb[1] - ka[1];
  });
  return order[1] + 1;
}

function race2ParseRdesc(rdesc) {
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (!head) return null;
  if (head in RACE2_NAT_SID) return RACE2_NAT_SID[head];
  const m = head.match(/player\s*([abcd])\b/);
  if (m) return RACE2_NAT_SID[m[1]] ?? null;
  return null;
}

export function race2MainResult(win, rdesc = "", card = "") {
  const cards = race2ParseCards(card);
  if (cards) return race2WinnerSid(cards);
  const parsed = race2ParseRdesc(rdesc);
  if (parsed) return parsed;
  const winS = String(win || "").trim();
  if (["1", "2", "3", "4"].includes(winS)) return Number(winS);
  return null;
}

/** @returns {'won'|'lost'|null} */
export function race2BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const result = race2MainResult(win, rdesc, card);
  if (result == null) return null;
  const want =
    sid === 1 || sid === 2 || sid === 3 || sid === 4
      ? sid
      : RACE2_NAT_SID[natL];
  if (want == null) return null;
  return Number(want) === Number(result) ? "won" : "lost";
}

/* ---------- abj ---------- */

const ABJ_FACES = [
  "a",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "j",
  "q",
  "k",
];

export function isAbjGtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "abj";
}

function abjFaceKey(rank) {
  const r = Math.trunc(Number(rank) || 0);
  if (r === 14) return "a";
  if (r === 11) return "j";
  if (r === 12) return "q";
  if (r === 13) return "k";
  return String(r);
}

function abjIsOdd(rank) {
  const v = Math.trunc(Number(rank) || 0) === 14 ? 1 : Math.trunc(Number(rank) || 0);
  return v % 2 === 1;
}

export function abjParseDeal(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = [];
  for (const tok of tokens) {
    if (tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
  }
  if (parsed.length < 2) return null;
  return [parsed[0], parsed.slice(1)];
}

function abjResolve(joker, dealt) {
  const jr = joker[0];
  for (let i = 0; i < dealt.length; i++) {
    if (dealt[i][0] === jr) {
      const side = i % 2 === 0 ? "bahar" : "andar";
      return [side, i];
    }
  }
  return null;
}

export function abjMainResult(win, rdesc = "", card = "") {
  const deal = abjParseDeal(card);
  if (deal) {
    const resolved = abjResolve(deal[0], deal[1]);
    if (resolved) return resolved;
  }
  const winS = String(win || "").trim();
  if (winS === "1") return ["andar", -1];
  if (winS === "2") return ["bahar", -1];
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (head.startsWith("andar")) return ["andar", -1];
  if (head.startsWith("bahar")) return ["bahar", -1];
  return null;
}

/** @returns {'won'|'lost'|'halfwin'|null} */
export function abjBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = abjParseDeal(card);
  const main = abjMainResult(win, rdesc, card);

  if (sid >= 7 || natL.startsWith("joker")) {
    if (!deal) return null;
    const joker = deal[0];
    const face = abjFaceKey(joker[0]);
    const suit = String(joker[1]).toLowerCase();
    if (sid >= 7 && sid <= 19) {
      const want = ABJ_FACES[sid - 7];
      return face === want ? "won" : "lost";
    }
    if (sid === 20 || natL.includes("joker spade"))
      return suit === "spade" ? "won" : "lost";
    if (sid === 21 || natL.includes("joker club"))
      return suit === "club" ? "won" : "lost";
    if (sid === 22 || natL.includes("joker heart"))
      return suit === "heart" ? "won" : "lost";
    if (sid === 23 || natL.includes("joker diamond"))
      return suit === "diamond" ? "won" : "lost";
    if (sid === 24 || natL.includes("joker odd"))
      return abjIsOdd(joker[0]) ? "won" : "lost";
    if (sid === 25 || natL.includes("joker even"))
      return !abjIsOdd(joker[0]) ? "won" : "lost";
    const m = natL.match(/^joker\s*([a2-9]|10|[jqk])$/);
    if (m) {
      const want = m[1].toLowerCase() === "a" ? "a" : m[1].toLowerCase();
      return face === want ? "won" : "lost";
    }
    return null;
  }

  if (!main) return null;
  const [side, matchIdx] = main;

  if (
    sid === 1 ||
    natL === "sa" ||
    natL === "side andar" ||
    natL === "side bet andar"
  ) {
    if (matchIdx < 0) return null;
    return matchIdx === 0 && side === "andar" ? "won" : "lost";
  }
  if (
    sid === 4 ||
    natL === "sb" ||
    natL === "side bahar" ||
    natL === "side bet bahar"
  ) {
    if (matchIdx < 0) return null;
    return matchIdx === 0 && side === "bahar" ? "won" : "lost";
  }

  if (sid === 2 || sid === 5 || natL === "1st bet") {
    const want = sid === 2 ? "andar" : sid === 5 ? "bahar" : null;
    if (want == null) return null;
    if (side !== want) return "lost";
    if (matchIdx === 0 || matchIdx === 1) return "halfwin";
    if (matchIdx < 0) return "won";
    return "won";
  }

  if (sid === 3 || sid === 6 || natL === "2nd bet") {
    const want = sid === 3 ? "andar" : sid === 6 ? "bahar" : null;
    if (want == null) return null;
    if (matchIdx === 0) return "lost";
    if (side !== want) return "lost";
    return "won";
  }

  return null;
}
