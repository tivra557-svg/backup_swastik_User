/**
 * teen120 / teen1 / trap casino graders (Flask local_bets parity).
 */

import { parseTeenCardToken } from "./casinoGamesExotic.js";

const TEEN120_SUIT_RANK = { spade: 4, heart: 3, club: 2, diamond: 1 };
const TRAP_HL_ETID = { 1: "high", 2: "low" };

/* ---------- teen120 ---------- */

export function isTeen120Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teen120" || g === "vteen120";
}

export function teen120ParseCards(card) {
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

export function teen120Compare(player, dealer) {
  const [rp, sp] = player;
  const [rd, sd] = dealer;
  if (rp !== rd) return rp > rd ? 1 : 2;
  if (String(sp).toLowerCase() === String(sd).toLowerCase()) return 3;
  const ps = TEEN120_SUIT_RANK[String(sp).toLowerCase()] || 0;
  const ds = TEEN120_SUIT_RANK[String(sd).toLowerCase()] || 0;
  return ps > ds ? 1 : 2;
}

function teen120ParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  const out = { winner: null, pair: null };
  if (parts.length) {
    const head = parts[0].toLowerCase();
    if (head.startsWith("player") || head === "1" || head === "p")
      out.winner = 1;
    else if (head.startsWith("dealer") || head === "2" || head === "d")
      out.winner = 2;
    else if (head.startsWith("tie") || head === "3" || head === "0")
      out.winner = 3;
  }
  if (parts.length > 1) {
    const p = parts[1].toLowerCase();
    if (["yes", "y", "1", "true"].includes(p)) out.pair = true;
    else if (["no", "n", "0", "false", "-"].includes(p)) out.pair = false;
  }
  return out;
}

export function teen120MainResult(win, rdesc = "", card = "") {
  const deal = teen120ParseCards(card);
  if (deal) return teen120Compare(deal[0], deal[1]);
  const parsed = teen120ParseRdesc(rdesc);
  if ([1, 2, 3].includes(parsed.winner)) return parsed.winner;
  const winS = String(win || "").trim();
  if (["1", "2", "3"].includes(winS)) return Number(winS);
  return null;
}

/** @returns {'won'|'lost'|null} */
export function teen120BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const result = teen120MainResult(win, rdesc, card);
  const deal = teen120ParseCards(card);
  const parsed = teen120ParseRdesc(rdesc);

  if (sid === 4 || natL === "pair") {
    if (deal) return deal[0][0] === deal[1][0] ? "won" : "lost";
    if (parsed.pair != null) return parsed.pair ? "won" : "lost";
    return null;
  }

  if (sid === 3 || natL === "tie") {
    if (result == null) return null;
    return Number(result) === 3 ? "won" : "lost";
  }

  if (sid === 1 || sid === 2 || natL === "player" || natL === "dealer") {
    if (result == null) return null;
    if (Number(result) === 3) return "lost";
    let want = sid === 1 || natL === "player" ? 1 : 2;
    if (sid === 2 || natL === "dealer") want = 2;
    return want === Number(result) ? "won" : "lost";
  }

  return null;
}

/* ---------- teen1 ---------- */

export function isTeen1Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teen1" || g === "vteen1";
}

function teen1Zone(rank) {
  const r = Math.trunc(Number(rank) || 0);
  if (r === 7) return "seven";
  if (r === 14 || r <= 6) return "down";
  return "up";
}

function teen1ParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  const out = { winner: null, zone_p: null, zone_d: null };
  if (parts.length) {
    const head = parts[0].toLowerCase();
    if (/\btie\b/.test(head)) out.winner = 0;
    else if (head.includes("player")) out.winner = 1;
    else if (head.includes("dealer")) out.winner = 2;
  }
  if (parts.length > 1) {
    const m = parts[1].match(
      /P\s*:\s*(Down|Up|Tie)\s*\|\s*D\s*:\s*(Down|Up|Tie)/i
    );
    if (m) {
      const z = (label) => {
        const t = label.toLowerCase();
        return t === "tie" ? "seven" : t;
      };
      out.zone_p = z(m[1]);
      out.zone_d = z(m[2]);
    }
  }
  return out;
}

export function teen1MainResult(win, rdesc = "", card = "") {
  const deal = teen120ParseCards(card);
  if (deal) {
    const c = teen120Compare(deal[0], deal[1]);
    return c === 3 ? 0 : c;
  }
  const parsed = teen1ParseRdesc(rdesc);
  if ([0, 1, 2].includes(parsed.winner)) return parsed.winner;
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  if (winS === "0" || winS === "3") return 0;
  return null;
}

/** @returns {'won'|'lost'|'half'|'void'|null} */
export function teen1BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const deal = teen120ParseCards(card);
  const parsed = teen1ParseRdesc(rdesc);
  const result = teen1MainResult(win, rdesc, card);

  if (sid === 1 || sid === 2 || natL === "player" || natL === "dealer") {
    if (result == null) return null;
    if (Number(result) === 0) return "void";
    let want = sid === 1 || natL === "player" ? 1 : 2;
    if (sid === 2 || natL === "dealer") want = 2;
    return want === Number(result) ? "won" : "lost";
  }

  const wantUp =
    sid === 3 || sid === 5 || natL.includes("7 up") || natL.startsWith("7 up");
  const wantDown =
    sid === 4 ||
    sid === 6 ||
    natL.includes("7 down") ||
    natL.startsWith("7 down");
  if (wantUp || wantDown || natL.includes("up") || natL.includes("down")) {
    const forPlayer = sid === 3 || sid === 4 || natL.includes("player");
    const forDealer = sid === 5 || sid === 6 || natL.includes("dealer");
    if (!forPlayer && !forDealer) return null;
    let zone = null;
    if (deal) zone = teen1Zone(forPlayer ? deal[0][0] : deal[1][0]);
    else zone = forPlayer ? parsed.zone_p : parsed.zone_d;
    if (!zone) return null;
    if (zone === "seven") return "half";
    if (wantUp || (natL.includes("up") && !natL.includes("down")))
      return zone === "up" ? "won" : "lost";
    return zone === "down" ? "won" : "lost";
  }

  return null;
}

/* ---------- trap ---------- */

export function isTrapGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "trap" || g === "vtrap";
}

function trapPointValue(rank) {
  const r = Math.trunc(Number(rank) || 0);
  return r === 14 ? 1 : r;
}

function trapParseCards(card) {
  const out = [];
  for (const tok of String(card || "").split(",")) {
    const parsed = parseTeenCardToken(tok);
    if (parsed) out.push(parsed);
  }
  return out;
}

export function trapSimulate(card) {
  const cards = trapParseCards(card);
  if (!cards.length) return null;
  let scoreA = 0;
  let scoreB = 0;
  for (let i = 0; i < cards.length; i++) {
    const pts = trapPointValue(cards[i][0]);
    if (i % 2 === 0) {
      scoreA += pts;
      if (scoreA === 13 || scoreA === 14 || scoreA === 15) {
        return {
          winner: 2,
          score_a: scoreA,
          score_b: scoreB,
          reason: "trap_a",
          cards,
        };
      }
      if (scoreA >= 16) {
        return {
          winner: 1,
          score_a: scoreA,
          score_b: scoreB,
          reason: "score_a",
          cards,
        };
      }
    } else {
      scoreB += pts;
      if (scoreB === 13 || scoreB === 14 || scoreB === 15) {
        return {
          winner: 1,
          score_a: scoreA,
          score_b: scoreB,
          reason: "trap_b",
          cards,
        };
      }
      if (scoreB >= 16) {
        return {
          winner: 2,
          score_a: scoreA,
          score_b: scoreB,
          reason: "score_b",
          cards,
        };
      }
    }
  }
  return null;
}

function trapParseRdesc(rdesc) {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim());
  const out = {
    winner: null,
    score_a: null,
    score_b: null,
    highlow: [],
    jqk: [],
  };
  const head = parts[0] || "";
  if (/player\s*a\b/i.test(head)) out.winner = 1;
  else if (/player\s*b\b/i.test(head)) out.winner = 2;
  const m = head.match(/A\s*:\s*(\d+)\s*,\s*B\s*:\s*(\d+)/i);
  if (m) {
    out.score_a = Number(m[1]);
    out.score_b = Number(m[2]);
  }
  if (parts.length > 1)
    out.highlow = parts[1]
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
  if (parts.length > 2)
    out.jqk = parts[2]
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
  return out;
}

export function trapMainResult(win, rdesc = "", card = "") {
  const sim = trapSimulate(card);
  if (sim) return sim.winner;
  const parsed = trapParseRdesc(rdesc);
  if (parsed.winner === 1 || parsed.winner === 2) return parsed.winner;
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  return null;
}

function trapCardHighlow(rank) {
  const pts = trapPointValue(rank);
  if (pts > 7) return "high";
  if (pts < 7) return "low";
  return "tie";
}

function trapCardIsJqk(rank) {
  return [11, 12, 13].includes(Math.trunc(Number(rank) || 0));
}

/** @returns {'won'|'lost'|null} */
export function trapBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "")
    .trim()
    .toLowerCase();
  const etid = Math.trunc(Number(bet.etid) || 0);
  const cards = trapParseCards(card);
  const parsed = trapParseRdesc(rdesc);

  if (sid === 1 || sid === 2 || natL === "player a" || natL === "player b") {
    const result = trapMainResult(win, rdesc, card);
    if (result == null) return null;
    const want = sid === 1 || natL === "player a" ? 1 : 2;
    return want === result ? "won" : "lost";
  }

  if (
    (sid >= 3 && sid <= 16) ||
    (natL.startsWith("card") &&
      (natL.includes("high") || natL.includes("low")))
  ) {
    let idx = sid >= 3 && sid <= 16 ? sid - 3 : null;
    if (idx == null) {
      const m = natL.match(/card\s*(\d+)/);
      if (m) idx = Number(m[1]) - 1;
    }
    if (idx == null || idx < 0) return null;
    let want = TRAP_HL_ETID[etid] || "";
    if (natL.includes("high")) want = "high";
    else if (natL.includes("low")) want = "low";
    if (!want) return null;
    let hl = "";
    if (idx < parsed.highlow.length) hl = parsed.highlow[idx];
    else if (idx < cards.length) hl = trapCardHighlow(cards[idx][0]);
    else return null;
    if (hl === "tie") return "lost";
    return hl === want ? "won" : "lost";
  }

  if ((sid >= 17 && sid <= 30) || natL.includes("jqk")) {
    let idx = sid >= 17 && sid <= 30 ? sid - 17 : null;
    if (idx == null) {
      const m = natL.match(/card\s*(\d+)/);
      if (m) idx = Number(m[1]) - 1;
    }
    if (idx == null || idx < 0) return null;
    let isYes = null;
    if (idx < parsed.jqk.length) {
      const tok = parsed.jqk[idx];
      if (["yes", "y", "1", "true"].includes(tok)) isYes = true;
      else if (["no", "n", "0", "false"].includes(tok)) isYes = false;
    }
    if (isYes == null) {
      if (idx >= cards.length) return null;
      isYes = trapCardIsJqk(cards[idx][0]);
    }
    return isYes ? "won" : "lost";
  }

  return null;
}
