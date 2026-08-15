/**
 * Cricket casino meters — cmatch20 / cmeter / cmeter1 (Flask local_bets parity).
 */

import { parseTeenCardToken } from "./casinoGamesExotic.js";

const CMATCH20_SID_TO_RUN = {
  1: 2,
  2: 3,
  3: 4,
  4: 5,
  5: 6,
  6: 7,
  7: 8,
  8: 9,
  9: 10,
};
const CMATCH20_NEED_RUNS = 12;

const CMETER_MAX_DIFF = 50;
const CMETER_RATE_DEFAULT = 1.15;

const CMETER1_MAX_DIFF = 12;
const CMETER1_WIN_COMMISSION = 0.02;
const CMETER1_SUIT_RANK = { spade: 4, heart: 3, club: 2, diamond: 1 };

function luckyCardRank(card) {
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

/* ---------- cmatch20 ---------- */

export function isCmatch20Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return (
    g === "cmatch20" ||
    g === "vcmatch20" ||
    g.startsWith("cmatch20")
  );
}

function cmatch20RankToRuns(rank) {
  const r = String(rank || "")
    .trim()
    .toUpperCase();
  if (!r) return null;
  if (r === "A" || r === "1") return 1;
  if (r === "10") return 10;
  if (/^\d+$/.test(r)) {
    const n = Number(r);
    if (n >= 1 && n <= 10) return n;
  }
  return null;
}

export function cmatch20LastBallRuns(win = "", rdesc = "", card = "") {
  const cardS = String(card || "").trim();
  if (cardS && cardS !== "1") {
    const tok = cardS.split(",")[0].trim();
    const got = cmatch20RankToRuns(luckyCardRank(tok));
    if (got != null) return got;
  }
  for (const text of [win, rdesc]) {
    const raw = String(text || "")
      .trim()
      .toUpperCase();
    if (!raw) continue;
    const got = cmatch20RankToRuns(raw);
    if (got != null) return got;
    const digs = raw.replace(/\D/g, "");
    if (digs) {
      const n = Number(digs);
      if (n >= 1 && n <= 10) return n;
    }
  }
  return null;
}

export function cmatch20SelectedRun(bet) {
  const sid = Math.trunc(Number(bet.sid) || 0);
  if (CMATCH20_SID_TO_RUN[sid] != null) return CMATCH20_SID_TO_RUN[sid];
  const nat = String(bet.nat || bet.oname || "");
  const m = nat.match(/run\s*(\d{1,2})/i);
  if (m) {
    const n = Number(m[1]);
    if (n >= 2 && n <= 10) return n;
  }
  return null;
}

export function cmatch20NeedRuns(remark = "", score = "", rdesc = "") {
  for (const rem of [remark, rdesc]) {
    const m = String(rem || "").match(/need\s+(\d+)\s+runs/i);
    if (m) return Number(m[1]);
  }
  const parts = String(score || "")
    .split(",")
    .map((p) => p.trim());
  if (parts.length >= 5) {
    const aRuns = Number(parts[1]);
    const bRuns = Number(parts[4]);
    if (Number.isFinite(aRuns) && Number.isFinite(bRuns)) {
      const diff = aRuns - bRuns;
      return diff > 0 ? diff : 0;
    }
  }
  return CMATCH20_NEED_RUNS;
}

/** @returns {'won'|'lost'|null} */
export function cmatch20BetOutcome(bet, win, rdesc = "", card = "", extras = {}) {
  const last = cmatch20LastBallRuns(win, rdesc, card);
  if (last == null) return null;
  const selected = cmatch20SelectedRun(bet);
  if (selected == null) return null;
  const need = cmatch20NeedRuns(extras.remark, extras.score, rdesc);
  if (need <= 0) return "won";
  return selected + last >= need ? "won" : "lost";
}

/* ---------- cmeter ---------- */

export function isCmeterGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  // cmeter1 is a different game — do not include
  return g === "cmeter" || g.startsWith("cmeter_");
}

function cmeterCardRuns(tok) {
  const r = luckyCardRank(tok);
  if (!r) return null;
  if (r === "A") return 1;
  if (r === "J") return 11;
  if (r === "Q") return 12;
  if (r === "K") return 13;
  if (/^\d+$/.test(r)) {
    const n = Number(r);
    if (n >= 1 && n <= 10) return n;
  }
  return null;
}

function cmeterCardSuit(tok) {
  const raw = String(tok || "")
    .trim()
    .toUpperCase();
  for (const [code, one] of [
    ["SS", "S"],
    ["HH", "H"],
    ["DD", "D"],
    ["CC", "C"],
  ]) {
    if (raw.endsWith(code)) return one;
  }
  if ("SHDC".includes(raw.slice(-1))) return raw.slice(-1);
  return "";
}

function cmeterIsSwing(tok) {
  return ["9", "10"].includes(luckyCardRank(tok)) && cmeterCardSuit(tok) === "S";
}

function cmeterBaseZone(tok) {
  if (cmeterIsSwing(tok)) return null;
  const r = luckyCardRank(tok);
  if (!r) return null;
  if (["J", "Q", "K"].includes(r)) return "H";
  if (r === "10") return "H";
  if (r === "9") return "L";
  if (r === "A" || (/^\d+$/.test(r) && Number(r) >= 2 && Number(r) <= 8))
    return "L";
  return null;
}

export function cmeterParseCards(card) {
  return String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p && p !== "1");
}

export function cmeterScoresForSide(card, betSide) {
  const toks = cmeterParseCards(card);
  if (toks.length < 11) return null;
  const side = String(betSide || "")
    .trim()
    .toUpperCase()
    .slice(0, 1);
  let low = 0;
  let high = 0;
  for (const tok of toks.slice(0, 11)) {
    const runs = cmeterCardRuns(tok);
    if (runs == null) return null;
    if (cmeterIsSwing(tok)) {
      if (side === "L") high += runs;
      else low += runs;
      continue;
    }
    const zone = cmeterBaseZone(tok);
    if (zone === "L") low += runs;
    else if (zone === "H") high += runs;
  }
  return [low, high];
}

export function cmeterBetSide(bet) {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "")
    .trim()
    .toLowerCase();
  if (sid === 1 || nat === "low") return "L";
  if (sid === 2 || nat === "high") return "H";
  return null;
}

function cmeterDiffCapped(low, high) {
  return Math.min(Math.abs(Number(low) - Number(high)), CMETER_MAX_DIFF);
}

function cmeterWinRate(odds) {
  const o = Number(odds) || 0;
  if (o >= 1.5) return Math.max(o - 1, 0);
  if (o > 1) return o;
  return CMETER_RATE_DEFAULT;
}

/** @returns {'won'|'lost'|'void'|null} — void = push */
export function cmeterBetOutcome(bet, win, rdesc = "", card = "") {
  const amt = cmeterSettleAmounts(bet, win, rdesc, card);
  if (!amt) return null;
  return amt[0];
}

/**
 * @returns {[outcome, credit, debit]|null}
 * outcome: 'won'|'lost'|'void'
 */
export function cmeterSettleAmounts(bet, win, rdesc = "", card = "") {
  const side = cmeterBetSide(bet);
  if (!side) return null;
  const scores = cmeterScoresForSide(card, side);
  if (!scores) return null;
  const [low, high] = scores;
  const my = side === "L" ? low : high;
  const opp = side === "L" ? high : low;
  const diff = cmeterDiffCapped(low, high);
  const stake = Math.abs(Number(bet.stake ?? bet.liability) || 0);
  const odds = Number(bet.odds) || 0;
  const rate = cmeterWinRate(odds);
  let unit = Number(bet.profit) || 0;
  if (unit <= 0) unit = Math.round(stake * rate * 100) / 100;
  if (my > opp) return ["won", Math.round(unit * diff * 100) / 100, 0];
  if (my < opp)
    return ["lost", 0, Math.round(stake * diff * 100) / 100];
  return ["void", 0, 0];
}

/* ---------- cmeter1 ---------- */

export function isCmeter1Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "cmeter1" || g === "vcmeter1";
}

function cmeter1PointValue(rank) {
  const r = Math.trunc(Number(rank) || 0);
  return r === 14 ? 1 : r;
}

export function cmeter1ParseCards(card) {
  const parsed = [];
  for (const tok of String(card || "").split(",")) {
    const t = tok.trim();
    if (!t || t === "1") continue;
    const one = parseTeenCardToken(t);
    if (one) parsed.push(one);
    if (parsed.length >= 2) break;
  }
  if (parsed.length < 2) return null;
  return [parsed[0], parsed[1]];
}

export function cmeter1Compare(fighterA, fighterB) {
  const pa = cmeter1PointValue(fighterA[0]);
  const pb = cmeter1PointValue(fighterB[0]);
  if (pa !== pb) {
    const winner = pa > pb ? 1 : 2;
    return [winner, Math.min(Math.abs(pa - pb), CMETER1_MAX_DIFF)];
  }
  const sa = String(fighterA[1] || "").toLowerCase();
  const sb = String(fighterB[1] || "").toLowerCase();
  if (sa === sb) return [0, 0];
  const psa = CMETER1_SUIT_RANK[sa] || 0;
  const psb = CMETER1_SUIT_RANK[sb] || 0;
  return [psa > psb ? 1 : 2, 1];
}

function cmeter1ParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  if (!parts.length) return [null, null];
  const head = parts[0].toLowerCase();
  let diff = null;
  if (parts.length > 1 && /^\d+$/.test(parts[1].trim()))
    diff = Number(parts[1].trim());
  if (head.startsWith("tie") || ["0", "draw"].includes(head))
    return [0, diff != null ? diff : 0];
  if (head.includes("fighter a") || ["a", "1"].includes(head)) return [1, diff];
  if (head.includes("fighter b") || ["b", "2"].includes(head)) return [2, diff];
  return [null, diff];
}

export function cmeter1MainResult(win, rdesc = "", card = "") {
  const deal = cmeter1ParseCards(card);
  if (deal) return cmeter1Compare(deal[0], deal[1]);
  const [rw, rd] = cmeter1ParseRdesc(rdesc);
  const winS = String(win || "").trim();
  if (winS === "0" || winS === "3") return [0, rd != null ? rd : 0];
  if (winS === "1" || winS === "2") return [Number(winS), rd != null ? rd : 1];
  if (rw != null) return [rw, rd != null ? rd : rw === 0 ? 0 : 1];
  return null;
}

/** @returns {'won'|'lost'|'void'|null} */
export function cmeter1BetOutcome(bet, win, rdesc = "", card = "") {
  const amt = cmeter1SettleAmounts(bet, win, rdesc, card);
  if (!amt) return null;
  return amt[0];
}

/**
 * @returns {[outcome, credit, debit]|null}
 * win credit after 2% commission; lay flipped inside
 */
export function cmeter1SettleAmounts(bet, win, rdesc = "", card = "") {
  const result = cmeter1MainResult(win, rdesc, card);
  if (!result) return null;
  let [winner, diff] = result;
  const stake = Math.abs(Number(bet.stake) || 0);
  if (stake <= 0) return null;
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const btype = String(bet.otype || "back").toLowerCase();
  let want =
    sid === 1 || sid === 2
      ? sid
      : natL.includes("fighter a")
        ? 1
        : natL.includes("fighter b")
          ? 2
          : null;
  if (want == null) return null;
  if (winner === 0) return ["void", 0, 0];
  diff = Math.max(1, Math.min(Math.trunc(diff), CMETER1_MAX_DIFF));
  const gross = Math.round(stake * diff * 100) / 100;
  let raw = want === winner ? "won" : "lost";
  if (btype === "lay") raw = raw === "won" ? "lost" : "won";
  if (raw === "won") {
    const credit =
      Math.round(gross * (1 - CMETER1_WIN_COMMISSION) * 100) / 100;
    return ["won", credit, 0];
  }
  return ["lost", 0, gross];
}

/* ---------- lucky15 ---------- */

const LUCKY15_CARD_TO_SID = {
  0: "1",
  1: "2",
  2: "3",
  4: "4",
  6: "5",
  W: "6",
};
const LUCKY15_RUNS_TO_SID = {
  0: "1",
  1: "2",
  2: "3",
  4: "4",
  6: "5",
};

export function isLucky15Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "lucky15" || g.startsWith("lucky15_");
}

export function lucky15ResolveWin(win = "", rdesc = "", card = "") {
  const w = String(win || "").trim();
  if (/^\d+$/.test(w) && Number(w) >= 1 && Number(w) <= 6) return w;
  const cardC = String(card || "")
    .trim()
    .toUpperCase();
  if (cardC in LUCKY15_CARD_TO_SID) return LUCKY15_CARD_TO_SID[cardC];
  const text = String(rdesc || "")
    .trim()
    .toLowerCase();
  if (!text) return "";
  if (text.includes("wicket")) return "6";
  const m = text.match(/^(\d+)\s*runs?$/);
  if (m) return LUCKY15_RUNS_TO_SID[m[1]] || "";
  return "";
}

/** @returns {'won'|'lost'|null} */
export function lucky15BetOutcome(bet, win, rdesc = "", card = "") {
  const resolved = lucky15ResolveWin(win, rdesc, card);
  if (!resolved) return null;
  const sid = Math.trunc(Number(bet.sid) || 0);
  if (sid === Number(resolved)) return "won";
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  if (natL && resolved) {
    const labels = {
      1: ["0 runs", "0 run"],
      2: ["1 runs", "1 run"],
      3: ["2 runs", "2 run"],
      4: ["4 runs", "4 run"],
      5: ["6 runs", "6 run"],
      6: ["wicket"],
    }[resolved];
    if (labels && labels.some((x) => natL.includes(x))) return "won";
  }
  return "lost";
}
