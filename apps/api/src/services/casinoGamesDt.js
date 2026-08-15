/**
 * DT / War / Dum10 casino graders (Flask local_bets parity).
 */

import { parseTeenCardToken } from "./casinoGamesExotic.js";

const SUIT_STRENGTH = { spade: 4, heart: 3, club: 2, diamond: 1 };
const DT20_CARD_FACE = { 1: "1", 11: "j", 12: "q", 13: "k" };
const WAR_WINNER_SIDS = [1, 11, 21, 31, 41, 51];

/* ---------- dt20 ---------- */

export function isDt20Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "dt20" || g === "dt202";
}

function dt20RankValue(rank) {
  const r = Math.trunc(Number(rank) || 0);
  return r === 14 ? 1 : r;
}

export function dt20ParseCards(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = [];
  for (const tok of tokens) {
    if (tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 2) break;
  }
  if (parsed.length < 2) return null;
  return [parsed[0], parsed[1]];
}

export function dt20Compare(dragon, tiger) {
  const vd = dt20RankValue(dragon[0]);
  const vt = dt20RankValue(tiger[0]);
  if (vd !== vt) return vd > vt ? 1 : 2;
  if (String(dragon[1]).toLowerCase() === String(tiger[1]).toLowerCase())
    return 3;
  const sd =
    SUIT_STRENGTH[String(dragon[1]).toLowerCase()] || 0;
  const st =
    SUIT_STRENGTH[String(tiger[1]).toLowerCase()] || 0;
  return sd > st ? 1 : 2;
}

export function dt20MainResult(win, rdesc = "", card = "") {
  const deal = dt20ParseCards(card);
  if (deal) return dt20Compare(deal[0], deal[1]);
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2" || winS === "3") return Number(winS);
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (head.startsWith("tie") || head === "tie") return 3;
  if (head.includes("dragon")) return 1;
  if (head.includes("tiger")) return 2;
  return null;
}

function dt20IsOdd(rank) {
  return dt20RankValue(rank) % 2 === 1;
}

function dt20IsRed(suit) {
  return ["heart", "diamond", "h", "d", "hh", "dd"].includes(
    String(suit || "")
      .trim()
      .toLowerCase()
  );
}

function dt20CardFaceKey(rank) {
  const v = dt20RankValue(rank);
  return DT20_CARD_FACE[v] || String(v);
}

function dt20NormFace(raw) {
  const s = String(raw || "")
    .trim()
    .toLowerCase();
  return s === "a" ? "1" : s;
}

/** @returns {'won'|'lost'|null} */
export function dt20BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = dt20ParseCards(card);
  const winner = dt20MainResult(win, rdesc, card);

  if (
    sid === 1 ||
    sid === 2 ||
    sid === 3 ||
    ["dragon", "tiger", "tie"].includes(natL)
  ) {
    if (winner == null) return null;
    if (sid === 3 || natL === "tie") return winner === 3 ? "won" : "lost";
    if (winner === 3) return "lost";
    if (sid === 1 || natL === "dragon") return winner === 1 ? "won" : "lost";
    return winner === 2 ? "won" : "lost";
  }

  if (!deal) return null;
  const [dragon, tiger] = deal;
  const isPair = dragon[0] === tiger[0];

  if (sid === 4 || natL === "pair") return isPair ? "won" : "lost";

  if (sid === 5 || natL === "dragon even")
    return !dt20IsOdd(dragon[0]) ? "won" : "lost";
  if (sid === 6 || natL === "dragon odd")
    return dt20IsOdd(dragon[0]) ? "won" : "lost";
  if (sid === 7 || natL === "dragon red")
    return dt20IsRed(dragon[1]) ? "won" : "lost";
  if (sid === 8 || natL === "dragon black")
    return !dt20IsRed(dragon[1]) ? "won" : "lost";

  if (sid === 22 || natL === "tiger even")
    return !dt20IsOdd(tiger[0]) ? "won" : "lost";
  if (sid === 23 || natL === "tiger odd")
    return dt20IsOdd(tiger[0]) ? "won" : "lost";
  if (sid === 24 || natL === "tiger red")
    return dt20IsRed(tiger[1]) ? "won" : "lost";
  if (sid === 25 || natL === "tiger black")
    return !dt20IsRed(tiger[1]) ? "won" : "lost";

  const dFace = dt20CardFaceKey(dragon[0]);
  const tFace = dt20CardFaceKey(tiger[0]);
  const faceMap = { 1: "1", 11: "j", 12: "q", 13: "k" };

  if (
    (sid >= 9 && sid <= 21) ||
    (natL.startsWith("dragon card") && !natL.includes("tiger"))
  ) {
    let wantS = null;
    if (sid >= 9 && sid <= 21) {
      const want = sid - 8;
      wantS = faceMap[want] || String(want);
    } else {
      const m = natL.match(/dragon\s*card\s*([a0-9jqk]+)/);
      if (!m) return null;
      wantS = dt20NormFace(m[1]);
    }
    return dFace === wantS ? "won" : "lost";
  }

  if ((sid >= 26 && sid <= 38) || natL.startsWith("tiger card")) {
    let wantS = null;
    if (sid >= 26 && sid <= 38) {
      const want = sid - 25;
      wantS = faceMap[want] || String(want);
    } else {
      const m = natL.match(/tiger\s*card\s*([a0-9jqk]+)/);
      if (!m) return null;
      wantS = dt20NormFace(m[1]);
    }
    return tFace === wantS ? "won" : "lost";
  }

  return null;
}

/* ---------- dum10 ---------- */

export function isDum10Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "dum10" || g === "vdum10";
}

function dum10PointValue(rank) {
  const r = Math.trunc(Number(rank) || 0);
  return r === 14 ? 1 : r;
}

function dum10NextTarget(prevTotal) {
  const t = Math.max(0, Math.trunc(Number(prevTotal) || 0));
  const base = (Math.floor(t / 10) + 1) * 10;
  if (t + 1 >= base) return base + 10;
  return base;
}

function dum10ParseCards(card) {
  const out = [];
  for (const tok of String(card || "").split(",")) {
    const t = tok.trim();
    if (!t || t === "1") continue;
    const one = parseTeenCardToken(t);
    if (one) out.push(one);
  }
  return out;
}

function dum10ParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  const out = {
    yes: null,
    odd: null,
    even: null,
    red: null,
    black: null,
    prev: null,
    added: null,
    new: null,
    target: null,
  };
  const joined = parts.join(" | ");
  const m = joined.match(
    /Next Total\s+(\d+)\s+or More.*?(\d+)\s*\+\s*(\d+)\s*=\s*(\d+)/i
  );
  if (m) {
    out.target = Number(m[1]);
    out.prev = Number(m[2]);
    out.added = Number(m[3]);
    out.new = Number(m[4]);
  }
  const tail = parts.length ? parts[parts.length - 1].toLowerCase() : "";
  for (let i = parts.length - 1; i >= 0; i--) {
    const pl = parts[i].trim().toLowerCase();
    if (pl.startsWith("yes")) {
      out.yes = true;
      break;
    }
    if (pl.startsWith("no")) {
      out.yes = false;
      break;
    }
  }
  if (/\bodd\b/.test(tail)) {
    out.odd = true;
    out.even = false;
  } else if (/\beven\b/.test(tail)) {
    out.even = true;
    out.odd = false;
  }
  if (/\bred\b/.test(tail)) {
    out.red = true;
    out.black = false;
  } else if (/\bblack\b/.test(tail)) {
    out.black = true;
    out.red = false;
  }
  return out;
}

export function dum10Result(win, rdesc = "", card = "") {
  const cards = dum10ParseCards(card);
  const parsed = dum10ParseRdesc(rdesc);
  if (cards.length) {
    const pts = cards.map((c) => dum10PointValue(c[0]));
    const prev = pts.slice(0, -1).reduce((a, b) => a + b, 0);
    const added = pts[pts.length - 1];
    const neu = prev + added;
    const target = dum10NextTarget(prev);
    const last = cards[cards.length - 1];
    const s = String(last[1]).toLowerCase();
    const color =
      s === "heart" || s === "diamond"
        ? "red"
        : s === "club" || s === "spade"
          ? "black"
          : "";
    const odd = dum10PointValue(last[0]) % 2 === 1;
    return {
      yes: neu >= target,
      odd,
      even: !odd,
      red: color === "red",
      black: color === "black",
      prev,
      added,
      new: neu,
      target,
    };
  }

  let yes = parsed.yes;
  const winS = String(win || "").trim();
  if (yes == null && (winS === "1" || winS === "2")) yes = winS === "1";
  if (yes == null && parsed.new != null && parsed.target != null)
    yes = Number(parsed.new) >= Number(parsed.target);
  if (yes == null && parsed.odd == null && parsed.red == null) return null;
  return {
    yes,
    odd: parsed.odd,
    even: parsed.even,
    red: parsed.red,
    black: parsed.black,
    prev: parsed.prev,
    added: parsed.added,
    new: parsed.new,
    target: parsed.target,
  };
}

/** @returns {'won'|'lost'|null} */
export function dum10BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const result = dum10Result(win, rdesc, card);
  if (!result) return null;

  if (
    sid === 1 ||
    sid === 2 ||
    natL.includes("next total") ||
    natL === "yes" ||
    natL === "no"
  ) {
    if (result.yes == null) return null;
    const wantYes = !(sid === 2 || natL === "no");
    return wantYes === Boolean(result.yes) ? "won" : "lost";
  }

  if (sid === 3 || natL === "red") {
    if (result.red == null) return null;
    return result.red ? "won" : "lost";
  }
  if (sid === 4 || natL === "black") {
    if (result.black == null) return null;
    return result.black ? "won" : "lost";
  }
  if (sid === 5 || natL === "even") {
    if (result.even == null) return null;
    return result.even ? "won" : "lost";
  }
  if (sid === 6 || natL === "odd") {
    if (result.odd == null) return null;
    return result.odd ? "won" : "lost";
  }
  return null;
}

/* ---------- war ---------- */

export function isWarGtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "war";
}

export function warParseCards(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = [];
  for (const tok of tokens) {
    if (tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 7) break;
  }
  if (parsed.length < 7) return null;
  return [parsed.slice(0, 6), parsed[6]];
}

function warCardStrength(c) {
  const val = Math.trunc(Number(c[0]) || 0) === 14 ? 1 : Math.trunc(Number(c[0]) || 0);
  return [val, SUIT_STRENGTH[String(c[1]).toLowerCase()] || 0];
}

function warBeats(player, dealer) {
  const [pv, ps] = warCardStrength(player);
  const [dv, ds] = warCardStrength(dealer);
  if (pv !== dv) return pv > dv;
  return ps > ds;
}

export function warWinnersFromCards(card) {
  const deal = warParseCards(card);
  if (!deal) return null;
  const [players, dealer] = deal;
  return players
    .map((p, i) => (warBeats(p, dealer) ? i + 1 : null))
    .filter((x) => x != null);
}

function warParseWinPlayers(win, rdesc = "") {
  const winS = String(win || "").trim();
  if (winS === "0" || winS === "-") return [];
  if (winS) {
    const parts = winS.split(/[,|\s]+/);
    const out = parts
      .filter((p) => /^\d+$/.test(p) && Number(p) >= 1 && Number(p) <= 6)
      .map((p) => Number(p));
    if (out.length || winS === "0") return out;
  }
  const head = String(rdesc || "")
    .split("#")[0]
    .trim();
  if (head === "-" || head === "0") return [];
  if (!head) return null;
  const parts = head.split(/[,|\s]+/);
  const out = parts
    .filter((p) => /^\d+$/.test(p) && Number(p) >= 1 && Number(p) <= 6)
    .map((p) => Number(p));
  return out.length ? out : null;
}

function warPlayerIndexFromSid(sid) {
  if (sid <= 0) return null;
  const block = Math.floor((sid - 1) / 10);
  if (block > 5) return null;
  return block + 1;
}

/** @returns {'won'|'lost'|null} */
export function warBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = warParseCards(card);
  let winners = warWinnersFromCards(card);
  if (winners == null) winners = warParseWinPlayers(win, rdesc);
  if (winners == null) return null;

  const mWin = natL.match(/^winner\s*([1-6])\b/);
  if (WAR_WINNER_SIDS.includes(sid) || mWin) {
    let want = null;
    if (WAR_WINNER_SIDS.includes(sid))
      want = WAR_WINNER_SIDS.indexOf(sid) + 1;
    else if (mWin) want = Number(mWin[1]);
    if (want == null) return null;
    return winners.includes(want) ? "won" : "lost";
  }

  if (!deal) return null;
  const [players] = deal;
  let pidx = warPlayerIndexFromSid(sid);
  let kind = null;
  if (pidx == null) {
    const m = natL.match(
      /(black|red|odd|even|spade|club|heart|diamond)\s*([1-6])\b/
    );
    if (!m) return null;
    pidx = Number(m[2]);
    kind = m[1];
  } else {
    const rel = sid - ((pidx - 1) * 10 + 1);
    const kindByRel = {
      1: "black",
      2: "red",
      3: "odd",
      4: "even",
      5: "spade",
      6: "club",
      7: "heart",
      8: "diamond",
    };
    kind = kindByRel[rel] || null;
    if (kind == null && natL) {
      for (const k of [
        "black",
        "red",
        "odd",
        "even",
        "spade",
        "club",
        "heart",
        "diamond",
      ]) {
        if (natL.includes(k)) {
          kind = k;
          break;
        }
      }
    }
  }
  if (kind == null || !(pidx >= 1 && pidx <= 6)) return null;
  const [rank, suit] = players[pidx - 1];
  const val = Math.trunc(Number(rank) || 0) === 14 ? 1 : Math.trunc(Number(rank) || 0);
  const suitL = String(suit).toLowerCase();
  const isRed = suitL === "heart" || suitL === "diamond";
  const isOdd = val % 2 === 1;
  if (kind === "black") return !isRed ? "won" : "lost";
  if (kind === "red") return isRed ? "won" : "lost";
  if (kind === "odd") return isOdd ? "won" : "lost";
  if (kind === "even") return !isOdd ? "won" : "lost";
  if (kind === "spade") return suitL === "spade" ? "won" : "lost";
  if (kind === "club") return suitL === "club" ? "won" : "lost";
  if (kind === "heart") return suitL === "heart" ? "won" : "lost";
  if (kind === "diamond") return suitL === "diamond" ? "won" : "lost";
  return null;
}

/* ---------- dt6 ---------- */

export function isDt6Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "dt6";
}

/** @returns {'won'|'lost'|null} */
export function dt6BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = dt20ParseCards(card);
  const winner = dt20MainResult(win, rdesc, card);

  if (sid === 1 || sid === 2 || natL === "dragon" || natL === "tiger") {
    if (winner == null) return null;
    if (winner === 3) return "lost";
    if (sid === 1 || natL === "dragon") return winner === 1 ? "won" : "lost";
    return winner === 2 ? "won" : "lost";
  }

  if (!deal) return null;
  const [dragon, tiger] = deal;
  const isPair = dragon[0] === tiger[0];

  if (sid === 3 || natL === "pair") return isPair ? "won" : "lost";

  if (sid === 4 || natL === "dragon even")
    return !dt20IsOdd(dragon[0]) ? "won" : "lost";
  if (sid === 5 || natL === "dragon odd")
    return dt20IsOdd(dragon[0]) ? "won" : "lost";
  if (sid === 6 || natL === "dragon red")
    return dt20IsRed(dragon[1]) ? "won" : "lost";
  if (sid === 7 || natL === "dragon black")
    return !dt20IsRed(dragon[1]) ? "won" : "lost";

  const dSuit = String(dragon[1]).toLowerCase();
  if (sid === 8 || natL === "dragon spade")
    return dSuit === "spade" ? "won" : "lost";
  if (sid === 9 || natL === "dragon heart")
    return dSuit === "heart" ? "won" : "lost";
  if (sid === 10 || natL === "dragon diamond")
    return dSuit === "diamond" ? "won" : "lost";
  if (sid === 11 || natL === "dragon club")
    return dSuit === "club" ? "won" : "lost";

  if (sid === 12 || natL === "tiger even")
    return !dt20IsOdd(tiger[0]) ? "won" : "lost";
  if (sid === 13 || natL === "tiger odd")
    return dt20IsOdd(tiger[0]) ? "won" : "lost";
  if (sid === 14 || natL === "tiger red")
    return dt20IsRed(tiger[1]) ? "won" : "lost";
  if (sid === 15 || natL === "tiger black")
    return !dt20IsRed(tiger[1]) ? "won" : "lost";

  const tSuit = String(tiger[1]).toLowerCase();
  if (sid === 16 || natL === "tiger spade")
    return tSuit === "spade" ? "won" : "lost";
  if (sid === 17 || natL === "tiger heart")
    return tSuit === "heart" ? "won" : "lost";
  if (sid === 18 || natL === "tiger diamond")
    return tSuit === "diamond" ? "won" : "lost";
  if (sid === 19 || natL === "tiger club")
    return tSuit === "club" ? "won" : "lost";

  return null;
}

/* ---------- dtl20 ---------- */

const DTL20_WINNER_SIDS = [1, 21, 41];
const DTL20_FACES = [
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

export function isDtl20Gtype(gtype) {
  return String(gtype || "")
    .trim()
    .toLowerCase() === "dtl20";
}

export function dtl20ParseCards(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = [];
  for (const tok of tokens) {
    if (tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 3) break;
  }
  if (parsed.length < 3) return null;
  return [parsed[0], parsed[1], parsed[2]];
}

function dtl20CardStrength(c) {
  return [
    dt20RankValue(c[0]),
    SUIT_STRENGTH[String(c[1]).toLowerCase()] || 0,
  ];
}

export function dtl20WinnerSid(dragon, tiger, lion) {
  const hands = [dragon, tiger, lion];
  let bestI = 0;
  for (let i = 1; i < 3; i++) {
    const [bv, bs] = dtl20CardStrength(hands[bestI]);
    const [cv, cs] = dtl20CardStrength(hands[i]);
    if (cv > bv || (cv === bv && cs > bs)) bestI = i;
  }
  return DTL20_WINNER_SIDS[bestI];
}

export function dtl20MainResult(win, rdesc = "", card = "") {
  const deal = dtl20ParseCards(card);
  if (deal) return dtl20WinnerSid(deal[0], deal[1], deal[2]);
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "21" || winS === "41") return Number(winS);
  const head = String(rdesc || "")
    .split("#")[0]
    .trim()
    .toLowerCase();
  if (head.includes("dragon")) return 1;
  if (head.includes("tiger")) return 21;
  if (head.includes("lion")) return 41;
  return null;
}

function dtl20FaceKey(rank) {
  const v = dt20RankValue(rank);
  if (v === 1) return "a";
  if (v === 11) return "j";
  if (v === 12) return "q";
  if (v === 13) return "k";
  return String(v);
}

function dtl20HandPropOutcome(c, sid, base) {
  const [rank, suit] = c;
  const rel = sid - base;
  if (rel === 1) return !dt20IsRed(suit) ? "won" : "lost";
  if (rel === 2) return dt20IsRed(suit) ? "won" : "lost";
  if (rel === 3) return dt20IsOdd(rank) ? "won" : "lost";
  if (rel === 4) return !dt20IsOdd(rank) ? "won" : "lost";
  if (rel >= 5 && rel <= 17)
    return dtl20FaceKey(rank) === DTL20_FACES[rel - 5] ? "won" : "lost";
  return null;
}

/** @returns {'won'|'lost'|null} */
export function dtl20BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = dtl20ParseCards(card);
  const winner = dtl20MainResult(win, rdesc, card);

  if (
    DTL20_WINNER_SIDS.includes(sid) ||
    ["winner d", "winner t", "winner l"].includes(natL)
  ) {
    if (winner == null) return null;
    let want = DTL20_WINNER_SIDS.includes(sid) ? sid : null;
    if (want == null) {
      if (natL === "winner d") want = 1;
      else if (natL === "winner t") want = 21;
      else if (natL === "winner l") want = 41;
    }
    if (want == null) return null;
    return winner === want ? "won" : "lost";
  }

  if (!deal) return null;
  const [dragon, tiger, lion] = deal;

  if (sid >= 2 && sid <= 18) return dtl20HandPropOutcome(dragon, sid, 1);
  if (sid >= 22 && sid <= 38) return dtl20HandPropOutcome(tiger, sid, 21);
  if (sid >= 42 && sid <= 58) return dtl20HandPropOutcome(lion, sid, 41);

  const m = natL.match(/^(black|red|odd|even)\s*([dtl])$/);
  if (m) {
    const kind = m[1];
    const handC = { d: dragon, t: tiger, l: lion }[m[2]];
    const [rank, suit] = handC;
    if (kind === "black") return !dt20IsRed(suit) ? "won" : "lost";
    if (kind === "red") return dt20IsRed(suit) ? "won" : "lost";
    if (kind === "odd") return dt20IsOdd(rank) ? "won" : "lost";
    return !dt20IsOdd(rank) ? "won" : "lost";
  }

  const m2 = natL.match(/^(dragon|tiger|lion)\s*([a2-9]|10|[jqk])$/);
  if (m2) {
    const handC = { dragon, tiger, lion }[m2[1]];
    return dtl20FaceKey(handC[0]) === m2[2].toLowerCase() ? "won" : "lost";
  }
  return null;
}
