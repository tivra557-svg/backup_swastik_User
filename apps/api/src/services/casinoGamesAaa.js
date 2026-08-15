/**
 * AAA / Trio casino graders (Flask local_bets parity).
 */

import { parseTeenCardToken } from "./casinoGamesExotic.js";

const AAA_FACES = [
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

const TRIO_SESSION_LINE = 21;
const TRIO_JUDGE_124 = new Set([14, 2, 4]);
const TRIO_JUDGE_JQK = new Set([11, 12, 13]);
const TRIO_ODD_RANKS = new Set([14, 13, 11, 9, 7, 5, 3]);

const TEEN_SEQ_STRENGTH = (() => {
  const trips = [
    [14, 13, 12],
    [14, 3, 2],
    [13, 12, 11],
    [12, 11, 10],
    [11, 10, 9],
    [10, 9, 8],
    [9, 8, 7],
    [8, 7, 6],
    [7, 6, 5],
    [6, 5, 4],
    [5, 4, 3],
    [4, 3, 2],
  ];
  const map = new Map();
  trips.forEach((trip, i) => {
    map.set([...trip].sort((a, b) => a - b).join(","), 12 - i);
  });
  return map;
})();

/* ---------- aaa ---------- */

export function isAaaGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return ["aaa", "aaa2", "vaaa", "vaaa2"].includes(g);
}

function aaaLuckyCardRank(card) {
  const raw = String(card || "")
    .split(",")[0]
    .trim()
    .toUpperCase();
  if (!raw || raw === "1") return "";
  if (["A", "J", "Q", "K"].includes(raw) || (/^\d+$/.test(raw) && raw !== "1"))
    return raw;
  if (raw.startsWith("10")) return "10";
  if (raw[0] === "A" && raw.length >= 2) return "A";
  if ("JQK".includes(raw[0]) && raw.length >= 2) return raw[0];
  if (raw.startsWith("1") && !raw.startsWith("10")) {
    const suit = raw.length >= 3 ? raw.slice(1, 3) : raw.slice(1);
    if (["HH", "DD", "CC", "SS", "H", "D", "C", "S"].includes(suit)) return "A";
  }
  let digits = "";
  for (const ch of raw) {
    if (/\d/.test(ch)) digits += ch;
    else break;
  }
  if (digits === "1") return "A";
  return digits;
}

function aaaLuckyCardColor(card) {
  const raw = String(card || "")
    .split(",")[0]
    .trim()
    .toUpperCase();
  if (!raw || raw === "1") return "";
  if (raw.endsWith("HH") || raw.endsWith("DD")) return "red";
  if (raw.endsWith("SS") || raw.endsWith("CC")) return "black";
  if ("HD".includes(raw.slice(-1))) return "red";
  if ("SC".includes(raw.slice(-1))) return "black";
  return "";
}

function aaaRankValue(rank) {
  const r = String(rank || "")
    .trim()
    .toUpperCase();
  if (!r) return null;
  if (["A", "ACE", "1"].includes(r)) return 1;
  if (["J", "11"].includes(r)) return 11;
  if (["Q", "12"].includes(r)) return 12;
  if (["K", "13"].includes(r)) return 13;
  if (/^\d+$/.test(r)) return Number(r);
  return null;
}

export function aaaRankFromResult(rdesc, card = "") {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim())
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const t = parts[i].trim().toUpperCase();
    if (t.includes(" ")) continue;
    if (
      ["UNDER 7", "OVER 7", "TIE", "AMAR", "AKBAR", "ANTHONY"].includes(t)
    )
      continue;
    if (["ODD", "EVEN", "RED", "BLACK"].includes(t)) continue;
    if (t === "ACE" || t === "1") return "A";
    if (["A", "J", "Q", "K"].includes(t) || /^\d+$/.test(t) || t === "10")
      return t === "1" ? "A" : t;
  }
  return aaaLuckyCardRank(card);
}

export function aaaMainWinner(win, rdesc = "", card = "") {
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2" || winS === "3") return Number(winS);
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (head.startsWith("amar")) return 1;
  if (head.startsWith("akbar")) return 2;
  if (head.startsWith("anthony")) return 3;
  const val = aaaRankValue(aaaRankFromResult(rdesc, card));
  if (val == null) return null;
  if (val >= 1 && val <= 6) return 1;
  if (val >= 7 && val <= 10) return 2;
  if (val >= 11 && val <= 13) return 3;
  return null;
}

/** @returns {'won'|'lost'|'half'|null} */
export function aaaBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const rank = aaaRankFromResult(rdesc, card);
  const val = aaaRankValue(rank);
  if (val == null && !String(win || "").trim()) return null;
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  let color = "";
  for (const tok of parts) {
    if (tok === "red" || tok === "black") {
      color = tok;
      break;
    }
  }
  if (!color) color = aaaLuckyCardColor(card);

  if (
    sid === 21 ||
    sid === 22 ||
    natL.includes("under 7") ||
    natL.includes("over 7")
  ) {
    if (val === 7 || parts.includes("tie")) return "half";
    if (val == null) return null;
    if (sid === 21 || natL.includes("under 7"))
      return val < 7 ? "won" : "lost";
    return val > 7 ? "won" : "lost";
  }

  if (
    sid === 1 ||
    sid === 2 ||
    sid === 3 ||
    ["amar", "akbar", "anthony"].includes(natL)
  ) {
    const winner = aaaMainWinner(win, rdesc, card);
    if (winner == null) return null;
    const want =
      sid === 1 || sid === 2 || sid === 3
        ? sid
        : { amar: 1, akbar: 2, anthony: 3 }[natL];
    if (want == null) return null;
    return want === winner ? "won" : "lost";
  }

  if (val == null) return null;

  if (sid === 4 || natL === "even") {
    if (parts.includes("even")) return "won";
    if (parts.includes("odd")) return "lost";
    return val % 2 === 0 ? "won" : "lost";
  }
  if (sid === 5 || natL === "odd") {
    if (parts.includes("odd")) return "won";
    if (parts.includes("even")) return "lost";
    return val % 2 === 1 ? "won" : "lost";
  }

  if (sid === 6 || natL === "red") return color === "red" ? "won" : "lost";
  if (sid === 7 || natL === "black") return color === "black" ? "won" : "lost";

  const face = { 1: "a", 11: "j", 12: "q", 13: "k" }[val] || String(val);
  if ((sid >= 8 && sid <= 20) || natL.startsWith("card")) {
    let want = null;
    if (sid >= 8 && sid <= 20) want = AAA_FACES[sid - 8];
    else {
      const m = natL.match(/card\s*([a2-9]|10|[jqk])\b/);
      if (!m) return null;
      want = m[1].toLowerCase();
    }
    return face === want ? "won" : "lost";
  }

  return null;
}

/* ---------- trio ---------- */

export function isTrioGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "trio" || g === "vtrio";
}

export function trioParseHand(card) {
  const out = [];
  for (const tok of String(card || "").split(",")) {
    const t = tok.trim();
    if (!t || t === "1") continue;
    const one = parseTeenCardToken(t);
    if (one) out.push(one);
    if (out.length >= 3) break;
  }
  return out.length >= 3 ? out : null;
}

function trioSessionTotal(hand) {
  return hand.reduce((s, c) => s + (c[0] === 14 ? 1 : c[0]), 0);
}

function trioIsOdd(rank) {
  return TRIO_ODD_RANKS.has(Math.trunc(Number(rank) || 0));
}

function trioIsRed(suit) {
  return suit === "heart" || suit === "diamond";
}

function trioHasPair(hand) {
  return new Set(hand.map((c) => c[0])).size <= 2;
}

function trioIsFlush(hand) {
  return new Set(hand.map((c) => c[1])).size === 1;
}

function trioIsStraight(hand) {
  const key = [...hand.map((c) => c[0])].sort((a, b) => a - b).join(",");
  return (TEEN_SEQ_STRENGTH.get(key) || 0) > 0;
}

function trioIsTrioHand(hand) {
  return new Set(hand.map((c) => c[0])).size === 1;
}

export function trioEval(hand) {
  const total = trioSessionTotal(hand);
  const red = hand.filter((c) => trioIsRed(c[1])).length;
  const odd = hand.filter((c) => trioIsOdd(c[0])).length;
  const flush = trioIsFlush(hand);
  const straight = trioIsStraight(hand);
  return {
    total,
    session21: total >= TRIO_SESSION_LINE,
    judge_124: hand.some((c) => TRIO_JUDGE_124.has(c[0])),
    judge_jqk: hand.some((c) => TRIO_JUDGE_JQK.has(c[0])),
    two_red: red === 2,
    two_black: red === 1,
    two_odd: odd === 2,
    two_even: odd === 1,
    pair: trioHasPair(hand),
    flush,
    straight,
    trio: trioIsTrioHand(hand),
    straight_flush: straight && flush,
  };
}

function trioParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  if (!parts.length || !parts[0]) return null;
  const m = parts[0].match(/^(Yes|No)\s*(?:\((\d+)\))?/i);
  if (!m) return null;
  const out = {
    session21: m[1].toLowerCase() === "yes",
    total: m[2] ? Number(m[2]) : null,
    judge_124: false,
    judge_jqk: false,
    two_red: false,
    two_black: false,
    two_odd: false,
    two_even: false,
    pair: false,
    flush: false,
    straight: false,
    trio: false,
    straight_flush: false,
  };
  if (parts.length > 1) {
    const j = parts[1].toLowerCase();
    if (j.includes("1") && j.includes("2") && j.includes("4"))
      out.judge_124 = true;
    if (j.includes("j") && j.includes("q") && j.includes("k"))
      out.judge_jqk = true;
  }
  if (parts.length > 2) {
    const c = parts[2].toLowerCase();
    out.two_red = c.includes("red");
    out.two_black = c.includes("black");
  }
  if (parts.length > 3) {
    const oe = parts[3].toLowerCase();
    out.two_odd = oe.includes("odd");
    out.two_even = oe.includes("even");
  }
  if (parts.length > 4) {
    const pat = parts[4].toLowerCase();
    if (pat.includes("straight flush") || pat.includes("straightflush")) {
      out.straight_flush = true;
      out.straight = true;
      out.flush = true;
    } else {
      if (pat.includes("flush")) out.flush = true;
      if (pat.includes("straight")) out.straight = true;
      if (pat.includes("trio") || pat.includes("trail")) out.trio = true;
      if (pat.includes("pair")) out.pair = true;
    }
  }
  return out;
}

export function trioResult(win, rdesc = "", card = "") {
  const hand = trioParseHand(card);
  if (hand) return trioEval(hand);
  return trioParseRdesc(rdesc);
}

/** @returns {'won'|'lost'|null} */
export function trioBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const result = trioResult(win, rdesc, card);
  if (!result) return null;

  if (
    sid === 1 ||
    natL === "session" ||
    natL === "session 21" ||
    natL.startsWith("session")
  ) {
    let line = Number(bet.odds) || 0;
    if (line <= 0) line = TRIO_SESSION_LINE;
    if (result.total == null) {
      if (result.session21 == null) return null;
      return result.session21 ? "won" : "lost";
    }
    return Number(result.total) >= line ? "won" : "lost";
  }

  if (
    sid === 2 ||
    natL.includes("1 2 4") ||
    natL.replace(/\s+/g, "").includes("124")
  )
    return result.judge_124 ? "won" : "lost";
  if (
    sid === 3 ||
    natL.includes("j q k") ||
    natL.replace(/\s+/g, "").includes("jqk")
  )
    return result.judge_jqk ? "won" : "lost";

  if (sid === 4 || natL.includes("two red"))
    return result.two_red ? "won" : "lost";
  if (sid === 5 || natL.includes("two black"))
    return result.two_black ? "won" : "lost";
  if (sid === 6 || natL.includes("two odd"))
    return result.two_odd ? "won" : "lost";
  if (sid === 7 || natL.includes("two even"))
    return result.two_even ? "won" : "lost";

  if (sid === 8 || natL === "pair") return result.pair ? "won" : "lost";
  if (sid === 9 || natL === "flush") return result.flush ? "won" : "lost";
  if (sid === 10 || natL === "straight")
    return result.straight ? "won" : "lost";
  if (sid === 11 || natL === "trio") return result.trio ? "won" : "lost";
  if (sid === 12 || natL.includes("straight flush"))
    return result.straight_flush ? "won" : "lost";

  return null;
}
