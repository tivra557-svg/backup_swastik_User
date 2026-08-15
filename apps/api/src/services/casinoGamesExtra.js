/**
 * Extra casino graders — btable / ballbyball / teen3 / teen32 / teen33
 * (Flask local_bets parity).
 */

import {
  parseTeenCardToken,
  teenCompareHands,
} from "./casinoGamesExotic.js";

const BTABLE_MOVIE_BY_CARD = {
  "A|S": 1,
  "A|H": 2,
  "A|C": 2,
  "A|D": 2,
  "K|S": 3,
  "Q|S": 3,
  "J|S": 3,
  "K|C": 4,
  "K|D": 4,
  "K|H": 5,
  "Q|C": 5,
  "Q|D": 5,
  "Q|H": 5,
  "J|H": 6,
  "J|C": 6,
  "J|D": 6,
};

const BTABLE_MOVIE_NAT = {
  don: 1,
  "amar akbar anthony": 2,
  "sahib bibi aur ghulam": 3,
  "dharam veer": 4,
  "kis kis ko pyaar karoon": 5,
  "kis kis ko pyar karoon": 5,
  "kis kisko pyaar karoon": 5,
  ghulam: 6,
};

const BTABLE_RANK_VALUE = { J: 11, Q: 12, K: 13, A: 14 };

export function isBtableGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return ["btable", "btable2", "vbtable"].includes(g) || g.includes("btable");
}

export function isBallbyballGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "ballbyball" || g.startsWith("ballbyball_");
}

/** Exact teen3 only — must not match teen32 / teen33. */
export function isTeen3Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teen3" || g === "vteen3";
}

export function isTeen32Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teen32" || g.startsWith("teen32_");
}

export function isTeen33Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teen33" || g.startsWith("teen33_");
}

function parseBtableCard(card) {
  let raw = String(card || "")
    .trim()
    .toUpperCase()
    .replace(/\s/g, "");
  if (raw.includes(",")) {
    const parts = raw.split(",").filter((p) => p && p !== "1");
    raw = parts.length ? parts[parts.length - 1] : raw;
  }
  if (!raw || raw === "1") return {};
  let suit = "";
  let rankS = raw;
  for (const [code, one] of [
    ["SS", "S"],
    ["DD", "D"],
    ["CC", "C"],
    ["HH", "H"],
  ]) {
    if (raw.endsWith(code)) {
      suit = one;
      rankS = raw.slice(0, -code.length);
      break;
    }
  }
  if (!suit && raw.length >= 2 && "CDHS".includes(raw.slice(-1))) {
    suit = raw.slice(-1);
    rankS = raw.slice(0, -1);
  }
  const rank = rankS === "10" ? "0" : rankS.slice(0, 1);
  if (!BTABLE_RANK_VALUE[rank]) return {};
  const color =
    suit === "H" || suit === "D"
      ? "Red"
      : suit === "C" || suit === "S"
        ? "Black"
        : "";
  return {
    rank,
    suit,
    color,
    odd: ["J", "K", "A"].includes(rank),
  };
}

function parseBtableRdesc(rdesc) {
  const parts = String(rdesc || "").split("#").map((p) => p.trim());
  const out = {};
  if (!parts.length || !parts.some(Boolean)) return out;
  if (parts[0]) out.movie = parts[0];
  if (parts[1]) {
    const yn = parts[1].toLowerCase();
    if (["yes", "y", "1", "true"].includes(yn)) out.odd = true;
    else if (["no", "n", "0", "false"].includes(yn)) out.odd = false;
  }
  if (parts[2]) out.range = parts[2];
  if (parts[3]) out.color = parts[3].trim();
  if (parts[4]) out.rank = parts[4].trim().toUpperCase().slice(0, 1);
  return out;
}

/** @returns {'won'|'lost'|null} */
export function btableBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const winS = String(win || "").trim();
  const parsedCard = parseBtableCard(card);
  const parsedRdesc = parseBtableRdesc(rdesc);
  const rank = String(parsedRdesc.rank || parsedCard.rank || "").toUpperCase();
  const color = String(parsedRdesc.color || parsedCard.color || "");
  const rangeName = String(parsedRdesc.range || "");

  let movieSid = null;
  if (parsedCard.rank && parsedCard.suit) {
    movieSid =
      BTABLE_MOVIE_BY_CARD[`${parsedCard.rank}|${parsedCard.suit}`] ?? null;
  }
  if (movieSid == null && /^\d+$/.test(winS) && Number(winS) >= 1 && Number(winS) <= 6) {
    movieSid = Number(winS);
  }

  const betMovie =
    [1, 2, 3, 4, 5, 6].includes(sid) ? sid : BTABLE_MOVIE_NAT[natL] ?? null;
  if (betMovie != null || natL in BTABLE_MOVIE_NAT) {
    if (movieSid == null) return null;
    const target = betMovie != null ? betMovie : BTABLE_MOVIE_NAT[natL];
    return target === movieSid ? "won" : "lost";
  }

  if (!rank && !color && parsedRdesc.odd === undefined) return null;

  let isOdd = null;
  if (parsedRdesc.odd !== undefined) isOdd = Boolean(parsedRdesc.odd);
  else if (rank) isOdd = ["J", "K", "A"].includes(rank);

  if (sid === 7 || natL === "odd") {
    if (isOdd == null) return null;
    return isOdd ? "won" : "lost";
  }
  if (sid === 8 || natL === "red") {
    if (!color) return null;
    return color.toLowerCase() === "red" ? "won" : "lost";
  }
  if (sid === 9 || natL === "black") {
    if (!color) return null;
    return color.toLowerCase() === "black" ? "won" : "lost";
  }
  if (sid === 10 || natL.replace(/\s/g, "") === "cardj") {
    if (!rank) return null;
    return rank === "J" ? "won" : "lost";
  }
  if (sid === 11 || natL.replace(/\s/g, "") === "cardq") {
    if (!rank) return null;
    return rank === "Q" ? "won" : "lost";
  }
  if (sid === 12 || natL.replace(/\s/g, "") === "cardk") {
    if (!rank) return null;
    return rank === "K" ? "won" : "lost";
  }
  if (sid === 13 || natL.replace(/\s/g, "") === "carda") {
    if (!rank) return null;
    return rank === "A" ? "won" : "lost";
  }
  if (sid === 14 || natL.includes("dulha")) {
    if (rangeName) return rangeName.toLowerCase().includes("dulha") ? "won" : "lost";
    if (!rank) return null;
    return ["Q", "K"].includes(rank) ? "won" : "lost";
  }
  if (sid === 15 || natL.includes("barati")) {
    if (rangeName) return rangeName.toLowerCase().includes("barati") ? "won" : "lost";
    if (!rank) return null;
    return ["A", "J"].includes(rank) ? "won" : "lost";
  }
  return null;
}

function ballbyballEventFromWinSid(win) {
  const w = String(win || "").trim();
  if (!/^\d+$/.test(w)) return null;
  const sid = Number(w);
  const runMap = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 6 };
  if (sid in runMap) return { category: "run", runs: runMap[sid] };
  if (sid === 17) return { category: "run", runs: null, boundary: true };
  const wicketMap = {
    7: "caught",
    8: "bowled",
    9: "lbw",
    10: "runout",
    11: "stumped",
    12: "others",
    18: "any",
  };
  if (sid in wicketMap) return { category: "wicket", kind: wicketMap[sid] };
  const extraMap = { 13: "noball", 14: "wide", 15: "bye", 16: "legbye", 19: "any" };
  if (sid in extraMap) return { category: "extra", kind: extraMap[sid] };
  if (sid === 20) return { category: "wicket", kind: "any" };
  if (sid === 21) return { category: "extra", kind: "any" };
  return null;
}

export function ballbyballParseEvent(rdesc = "", win = "", card = "") {
  let text = String(rdesc || "").trim();
  if (!text) text = String(card || "").trim();
  if (!text) return ballbyballEventFromWinSid(win);
  const low = text.toLowerCase().replace(/_/g, " ");
  if (low.includes("no ball")) return { category: "extra", kind: "noball" };
  const m = low.match(/^(\d+)\s*runs?$/);
  if (m) return { category: "run", runs: Number(m[1]) };
  const wickets = [
    ["caught", "caught"],
    ["bowled", "bowled"],
    ["lbw", "lbw"],
    ["run out", "runout"],
    ["runout", "runout"],
    ["stumped", "stumped"],
    ["others", "others"],
    ["other", "others"],
  ];
  for (const [label, kind] of wickets) {
    if (low === label) return { category: "wicket", kind };
  }
  const extras = [
    ["leg bye", "legbye"],
    ["legbye", "legbye"],
    ["wide", "wide"],
    ["bye", "bye"],
    ["no ball", "noball"],
  ];
  for (const [label, kind] of extras) {
    if (low === label) return { category: "extra", kind };
  }
  return ballbyballEventFromWinSid(win);
}

/** @returns {boolean|null} */
export function ballbyballSelectionWins(sid, nat, event) {
  if (!event) return null;
  const cat = String(event.category || "");
  const kind = String(event.kind || "");
  const runs = event.runs;
  const natL = String(nat || "")
    .trim()
    .toLowerCase();

  if (sid === 1 || natL.includes("0 runs") || natL === "0 run")
    return cat === "run" && runs === 0;
  if (sid === 2 || natL.includes("1 runs") || natL === "1 run")
    return cat === "run" && runs === 1;
  if (sid === 3 || natL.includes("2 runs") || natL === "2 run")
    return cat === "run" && runs === 2;
  if (sid === 4 || natL.includes("3 runs") || natL === "3 run")
    return cat === "run" && runs === 3;
  if (sid === 5 || natL.includes("4 runs") || natL === "4 run")
    return cat === "run" && runs === 4;
  if (sid === 6 || natL.includes("6 runs") || natL === "6 run")
    return cat === "run" && runs === 6;
  if (sid === 17 || natL === "boundary")
    return cat === "run" && (runs === 4 || runs === 6 || Boolean(event.boundary));
  if (sid === 18 || (natL === "wicket" && sid !== 7)) return cat === "wicket";
  if (sid === 19 || natL === "extra runs") return cat === "extra";

  if (sid === 7 || natL === "caught") return cat === "wicket" && kind === "caught";
  if (sid === 8 || natL === "bowled") return cat === "wicket" && kind === "bowled";
  if (sid === 9 || natL === "lbw") return cat === "wicket" && kind === "lbw";
  if (sid === 10 || natL.includes("run out"))
    return cat === "wicket" && kind === "runout";
  if (sid === 11 || natL === "stumped")
    return cat === "wicket" && kind === "stumped";
  if (sid === 12 || natL === "others")
    return cat === "wicket" && kind === "others";
  if (sid === 20 || ["wickets", "any wicket", "any wickets"].includes(natL))
    return cat === "wicket";

  if (sid === 13 || natL === "no ball")
    return cat === "extra" && kind === "noball";
  if (sid === 14 || natL === "wide") return cat === "extra" && kind === "wide";
  if (sid === 15 || natL === "bye") return cat === "extra" && kind === "bye";
  if (sid === 16 || natL.includes("leg bye"))
    return cat === "extra" && kind === "legbye";
  if (sid === 21 || ["extras", "any extra", "any extras"].includes(natL))
    return cat === "extra";

  return false;
}

/* ---------- Instant Teenpatti family (teen3 / teen32 / teen33) ---------- */

const TEEN3_FIXED_A = ["KSS", "QHH", "10DD"];
const TEEN3_FIXED_B = ["8SS", "9CC"];
const TEEN32_FIXED_A = ["2HH", "2SS", "3CC"];
const TEEN32_FIXED_B = ["8HH", "9HH"];
const TEEN33_FIXED_A = ["9CC", "8HH", "6SS"];
const TEEN33_FIXED_B = ["9DD", "5CC"];

function instantTeenFixedHand(tokens) {
  const hand = [];
  for (const tok of tokens) {
    const one = parseTeenCardToken(tok);
    if (one) hand.push(one);
  }
  return hand;
}

function instantTeenParseCards(card, fixedA, fixedB) {
  const raw = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (raw.length < 6) return null;
  const b3Tok = raw[5];
  if (!b3Tok || b3Tok === "1") return null;
  const b3 = parseTeenCardToken(b3Tok);
  if (!b3) return null;
  const handA = instantTeenFixedHand(fixedA);
  const handB = [...instantTeenFixedHand(fixedB), b3];
  if (handA.length !== 3 || handB.length !== 3) return null;
  return [handA, handB];
}

function instantTeenWinnerFromRdesc(rdesc) {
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

/** teen3/teen32: prefer card compare when win is 1/2 and B3 present. */
function instantTeenMainResultPreferCards(win, rdesc, card, fixedA, fixedB) {
  const winS = String(win || "").trim();
  if (winS === "0") return 0;
  if (winS === "1" || winS === "2") {
    const hands = instantTeenParseCards(card, fixedA, fixedB);
    if (hands) return teenCompareHands(hands[0], hands[1]);
    return Number(winS);
  }
  const fromR = instantTeenWinnerFromRdesc(rdesc);
  if (fromR != null) return fromR;
  const hands = instantTeenParseCards(card, fixedA, fixedB);
  if (hands) return teenCompareHands(hands[0], hands[1]);
  return null;
}

/** teen33: trust upstream win 1/2; cards only when win missing. */
function teen33MainResult(win, rdesc, card) {
  const winS = String(win || "").trim();
  if (winS === "0") return 0;
  if (winS === "1" || winS === "2") return Number(winS);
  const fromR = instantTeenWinnerFromRdesc(rdesc);
  if (fromR != null) return fromR;
  const hands = instantTeenParseCards(card, TEEN33_FIXED_A, TEEN33_FIXED_B);
  if (hands) return teenCompareHands(hands[0], hands[1]);
  return null;
}

function instantTeenBetOutcome(bet, result) {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  if (sid !== 1 && sid !== 2 && !["player a", "player b"].includes(natL)) {
    return null;
  }
  if (result == null) return null;
  if (result === 0) return "void";
  const want = sid === 1 || sid === 2 ? sid : natL.includes("player a") ? 1 : 2;
  return want === result ? "won" : "lost";
}

export function teen3ParseCards(card) {
  return instantTeenParseCards(card, TEEN3_FIXED_A, TEEN3_FIXED_B);
}

export function teen32ParseCards(card) {
  return instantTeenParseCards(card, TEEN32_FIXED_A, TEEN32_FIXED_B);
}

export function teen33ParseCards(card) {
  return instantTeenParseCards(card, TEEN33_FIXED_A, TEEN33_FIXED_B);
}

/** @returns {'won'|'lost'|'void'|null} */
export function teen3BetOutcome(bet, win, rdesc = "", card = "") {
  const result = instantTeenMainResultPreferCards(
    win,
    rdesc,
    card,
    TEEN3_FIXED_A,
    TEEN3_FIXED_B
  );
  return instantTeenBetOutcome(bet, result);
}

/** @returns {'won'|'lost'|'void'|null} — void = tie/push; fixed-hand parity */
export function teen32BetOutcome(bet, win, rdesc = "", card = "") {
  const result = instantTeenMainResultPreferCards(
    win,
    rdesc,
    card,
    TEEN32_FIXED_A,
    TEEN32_FIXED_B
  );
  return instantTeenBetOutcome(bet, result);
}

/** @returns {'won'|'lost'|'void'|null} */
export function teen33BetOutcome(bet, win, rdesc = "", card = "") {
  const result = teen33MainResult(win, rdesc, card);
  return instantTeenBetOutcome(bet, result);
}
