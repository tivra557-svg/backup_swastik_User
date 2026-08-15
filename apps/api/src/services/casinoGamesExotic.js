/**
 * Exotic casino graders — teen62 / lottcard / mogambo (Flask local_bets parity).
 */

const TEEN_RANK_VAL = {
  A: 14,
  K: 13,
  Q: 12,
  J: 11,
  10: 10,
  T: 10,
  9: 9,
  8: 8,
  7: 7,
  6: 6,
  5: 5,
  4: 4,
  3: 3,
  2: 2,
  1: 14,
};

const TEEN_SUIT_CODE = {
  SS: "spade",
  DD: "diamond",
  CC: "club",
  HH: "heart",
  S: "spade",
  D: "diamond",
  C: "club",
  H: "heart",
};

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

const MOGAMBO_SUIT_STRENGTH = { spade: 4, heart: 3, club: 2, diamond: 1 };

export function isTeen62Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "teen62" || g === "vteen62" || g === "teen" || g.startsWith("teen62_");
}

export function isLottcardGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return (
    ["lottcard", "lottery", "vlottcard"].includes(g) || g.startsWith("lottcard")
  );
}

export function isMogamboGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "mogambo" || g.startsWith("mogambo");
}

function revealedCardCount(card) {
  return String(card || "")
    .split(",")
    .filter((p) => p.trim() && p.trim() !== "1").length;
}

export function parseTeenCardToken(token) {
  const t = String(token || "")
    .trim()
    .toUpperCase();
  if (!t || t === "1") return null;
  let suit = "";
  let rankS = t;
  for (const code of ["SS", "DD", "CC", "HH"]) {
    if (t.endsWith(code)) {
      suit = TEEN_SUIT_CODE[code];
      rankS = t.slice(0, -code.length);
      break;
    }
  }
  if (!suit && t.length >= 2 && TEEN_SUIT_CODE[t.slice(-1)]) {
    suit = TEEN_SUIT_CODE[t.slice(-1)];
    rankS = t.slice(0, -1);
  }
  if (!suit) return null;
  const rank = TEEN_RANK_VAL[rankS];
  if (rank == null) return null;
  return [rank, suit];
}

export function teen62ParseCards(card) {
  const tokens = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed = [];
  for (const tok of tokens) {
    if (tok === "1") continue;
    const one = parseTeenCardToken(tok);
    if (one) parsed.push(one);
    if (parsed.length >= 6) break;
  }
  if (parsed.length < 6) return null;
  const a = [parsed[0], parsed[2], parsed[4]];
  const b = [parsed[1], parsed[3], parsed[5]];
  return [a, b];
}

export function teenHandCategory(hand) {
  const ranks = hand.map((c) => c[0]).sort((a, b) => b - a);
  const suits = hand.map((c) => c[1]);
  const isFlush = new Set(suits).size === 1;
  const seqKey = [...ranks].sort((a, b) => a - b).join(",");
  const seqStr = TEEN_SEQ_STRENGTH.get(seqKey) || 0;
  const isSeq = seqStr > 0;

  if (ranks[0] === ranks[1] && ranks[1] === ranks[2]) return [5, [ranks[0]]];
  if (isSeq && isFlush) return [6, [seqStr]];
  if (isSeq) return [4, [seqStr]];
  if (isFlush) return [3, ranks];
  if (ranks[0] === ranks[1]) return [2, [ranks[0], ranks[2]]];
  if (ranks[1] === ranks[2]) return [2, [ranks[1], ranks[0]]];
  if (ranks[0] === ranks[2]) return [2, [ranks[0], ranks[1]]];
  return [1, ranks];
}

function cmpKey(ka, kb) {
  const n = Math.max(ka.length, kb.length);
  for (let i = 0; i < n; i++) {
    const a = ka[i] ?? 0;
    const b = kb[i] ?? 0;
    if (a !== b) return a > b ? 1 : -1;
  }
  return 0;
}

export function teenCompareHands(handA, handB) {
  const [ca, ka] = teenHandCategory(handA);
  const [cb, kb] = teenHandCategory(handB);
  if (ca !== cb) return ca > cb ? 1 : 2;
  const c = cmpKey(ka, kb);
  if (c !== 0) return c > 0 ? 1 : 2;
  return 0;
}

function teenHasConsecutive(hand) {
  const vals = new Set(hand.map((c) => c[0]));
  if (vals.has(14)) vals.add(1);
  const ordered = [...vals].sort((a, b) => a - b);
  for (let i = 0; i < ordered.length - 1; i++) {
    if (ordered[i + 1] - ordered[i] === 1) return true;
  }
  return false;
}

function teenRankIsOdd(rank) {
  return [14, 13, 11, 9, 7, 5, 3, 1].includes(rank);
}

function parseTeenRdesc(rdesc) {
  const parts = String(rdesc || "").split("#");
  const suitsRaw = parts.length > 1 ? parts[1].split(/\s+/).filter(Boolean) : [];
  const oddevenRaw =
    parts.length > 2 ? parts[2].split(/\s+/).filter(Boolean) : [];
  let conA = null;
  let conB = null;
  if (parts.length > 3) {
    for (const chunk of parts[3].split("|")) {
      const m = String(chunk).match(/([AB])\s*:\s*(Yes|No)/i);
      if (!m) continue;
      const flag = m[2].toLowerCase() === "yes";
      if (m[1].toUpperCase() === "A") conA = flag;
      else conB = flag;
    }
  }
  return {
    winner: parts[0] ? parts[0].trim() : "",
    suits: suitsRaw,
    oddeven: oddevenRaw,
    conA,
    conB,
  };
}

export function teen62MainResult(win, rdesc = "", card = "") {
  const winS = String(win || "").trim();
  if (winS === "0") return 0;
  if (winS === "1" || winS === "2") return Number(winS);
  const head = String(rdesc || "").split("#")[0].trim().toLowerCase();
  if (["0", "tie", "draw", "tied"].includes(head) || head.includes("tie") || head.includes("draw"))
    return 0;
  if (["1", "player a", "a"].includes(head)) return 1;
  if (["2", "player b", "b"].includes(head)) return 2;
  const hands = teen62ParseCards(card);
  if (hands) return teenCompareHands(hands[0], hands[1]);
  return null;
}

/** @returns {boolean|null} */
export function teen62SelectionWins(sid, nat, win, rdesc = "", card = "") {
  const parsed = parseTeenRdesc(rdesc);
  const natL = String(nat || "").toLowerCase();
  const hands = teen62ParseCards(card);
  const s = Math.trunc(Number(sid) || 0);

  if (s === 1 || s === 2) {
    const result = teen62MainResult(win, rdesc, card);
    if (result == null) return null;
    if (result === 0) return false;
    return s === result;
  }

  if (s === 17 || s === 18 || natL.includes("cons")) {
    const wantA = s === 17 || (natL.includes("player a") && natL.includes("cons"));
    const wantB = s === 18 || (natL.includes("player b") && natL.includes("cons"));
    if (wantA) {
      if (parsed.conA != null) return Boolean(parsed.conA);
      if (hands) return teenHasConsecutive(hands[0]);
    }
    if (wantB) {
      if (parsed.conB != null) return Boolean(parsed.conB);
      if (hands) return teenHasConsecutive(hands[1]);
    }
    return false;
  }

  if (s >= 11 && s <= 16) {
    const idx = s - 11;
    let oe = "";
    if (idx < parsed.oddeven.length) {
      oe = String(parsed.oddeven[idx] || "").toLowerCase();
    } else if (hands) {
      const flat = [
        hands[0][0],
        hands[1][0],
        hands[0][1],
        hands[1][1],
        hands[0][2],
        hands[1][2],
      ];
      if (idx < flat.length) {
        oe = teenRankIsOdd(flat[idx][0]) ? "odd" : "even";
      }
    }
    if (natL.includes("odd")) return oe === "odd";
    if (natL.includes("even")) return oe === "even";
    return false;
  }

  if (s >= 3 && s <= 10) {
    let suits = [];
    if (s >= 3 && s <= 6) {
      suits = [0, 2, 4]
        .filter((i) => i < parsed.suits.length)
        .map((i) => parsed.suits[i]);
      if (!suits.length && hands) suits = hands[0].map((c) => c[1]);
    } else {
      suits = [1, 3, 5]
        .filter((i) => i < parsed.suits.length)
        .map((i) => parsed.suits[i]);
      if (!suits.length && hands) suits = hands[1].map((c) => c[1]);
    }
    const suitsL = new Set(suits.map((x) => String(x).trim().toLowerCase()));
    for (const key of ["spade", "diamond", "club", "heart"]) {
      if (natL.includes(key)) return suitsL.has(key);
    }
    return false;
  }

  return false;
}

/** @returns {'won'|'lost'|'void'|null} */
export function teen62BetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = bet.nat || "";
  if (sid === 1 || sid === 2) {
    const result = teen62MainResult(win, rdesc, card);
    if (result == null) return null;
    if (result === 0) return "void";
    return sid === result ? "won" : "lost";
  }
  const w = teen62SelectionWins(sid, nat, win, rdesc, card);
  if (w == null) return null;
  return w ? "won" : "lost";
}

/* ---------- Lottery Card ---------- */

function luckyCardRank(cardTok) {
  const raw = String(cardTok || "")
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

function lottcardRankToDigit(rank) {
  const r = String(rank || "")
    .trim()
    .toUpperCase();
  if (!r) return null;
  if (r === "A" || r === "1") return "1";
  if (r === "10" || r === "0" || r === "T") return "0";
  if ("23456789".includes(r)) return r;
  return null;
}

export function lottcardParseResult(win = "", rdesc = "", card = "") {
  const toks = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p && p !== "1");
  if (toks.length >= 3) {
    const digits = [];
    for (const tok of toks.slice(0, 3)) {
      const d = lottcardRankToDigit(luckyCardRank(tok));
      if (d == null) return null;
      digits.push(d);
    }
    return digits.join("");
  }
  for (const text of [rdesc, win]) {
    const raw = String(text || "").trim();
    if (!raw || raw === "0") continue;
    const digs = raw.match(/\d/g) || [];
    if (digs.length >= 3) return digs.slice(0, 3).join("");
    const compact = raw.replace(/\D/g, "");
    if (compact.length === 3) return compact;
  }
  return null;
}

function lottcardPlayLen(sid, nat = "", oname = "") {
  if (sid === 1) return 1;
  if (sid === 2) return 2;
  if (sid === 3) return 3;
  const blob = `${nat} ${oname}`.toLowerCase();
  if (blob.includes("trip")) return 3;
  if (blob.includes("double")) return 2;
  if (blob.includes("single")) return 1;
  return 0;
}

function lottcardBetPicks(bet) {
  let nat = String(bet.nat || "").trim();
  const oname = String(bet.oname || "").trim();
  if (nat.includes("#")) nat = nat.split("#").slice(1).join("#").trim();
  let parts = [];
  if (nat.includes(",")) {
    parts = nat
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
  } else {
    const digs = nat.replace(/\D/g, "");
    if (digs && !/random/i.test(nat)) parts = [digs];
    else if (digs && /random/i.test(`${nat} ${oname}`)) parts = [digs];
  }
  return parts
    .map((p) => p.replace(/\D/g, ""))
    .filter(Boolean);
}

/** @returns {'won'|'lost'|null} */
export function lottcardBetOutcome(bet, win, rdesc = "", card = "") {
  const result = lottcardParseResult(win, rdesc, card);
  if (!result || result.length !== 3) return null;
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "");
  const oname = String(bet.oname || "");
  let nlen = lottcardPlayLen(sid, nat, oname);
  const picks = lottcardBetPicks(bet);
  if (nlen <= 0) {
    if (picks.length) nlen = Math.min(3, Math.max(1, picks[0].length));
    else return null;
  }
  if (!picks.length) return null;
  const target = result.slice(0, nlen);
  for (const pick of picks) {
    const norm =
      pick.length <= nlen ? pick.padStart(nlen, "0") : pick.slice(-nlen);
    if (norm === target) return "won";
  }
  return "lost";
}

/* ---------- Mogambo ---------- */

export function mogamboParseCards(card) {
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
  return [[parsed[0], parsed[1]], parsed[2]];
}

function mogamboCardTotalValue(rank) {
  return Number(rank) === 14 ? 1 : Number(rank);
}

export function mogamboThreeCardTotal(card, rdesc = "") {
  const parts = String(rdesc || "").split("#");
  if (parts.length > 1 && /^\d+$/.test(parts[1].trim())) {
    return Number(parts[1].trim());
  }
  const hands = mogamboParseCards(card);
  if (!hands) return null;
  const [daga, mog] = hands;
  return (
    daga.reduce((s, c) => s + mogamboCardTotalValue(c[0]), 0) +
    mogamboCardTotalValue(mog[0])
  );
}

function mogamboCardStrength(card) {
  const [rank, suit] = card;
  return [Number(rank), MOGAMBO_SUIT_STRENGTH[String(suit).toLowerCase()] || 0];
}

function mogamboBestOf(cards) {
  return cards.reduce((best, c) => {
    const a = mogamboCardStrength(c);
    const b = mogamboCardStrength(best);
    if (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) return c;
    return best;
  });
}

function strengthGt(a, b) {
  const sa = mogamboCardStrength(a);
  const sb = mogamboCardStrength(b);
  if (sa[0] !== sb[0]) return sa[0] > sb[0];
  return sa[1] > sb[1];
}

export function mogamboMainWinner(win, rdesc = "", card = "") {
  const winS = String(win || "").trim();
  if (winS === "1" || winS === "2") return Number(winS);
  const head = String(rdesc || "").split("#")[0].trim().toLowerCase();
  if (head.includes("mogambo") && !head.includes("daga") && !head.includes("teja"))
    return 1;
  if (head.includes("daga") || head.includes("teja")) return 2;
  const hands = mogamboParseCards(card);
  if (!hands) return null;
  const [daga, mog] = hands;
  const bestD = mogamboBestOf(daga);
  if (strengthGt(bestD, mog)) return 2;
  if (strengthGt(mog, bestD)) return 1;
  return null;
}

/** @returns {'won'|'lost'|'void'|null} — void = push (incomplete total) */
export function mogamboBetOutcome(bet, win, rdesc = "", card = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const natL = String(bet.nat || "").toLowerCase();
  const revealed = revealedCardCount(card);

  if (sid === 3 || natL.includes("total")) {
    if (revealed > 0 && revealed < 3) return "void";
    const total = mogamboThreeCardTotal(card, rdesc);
    if (total == null) return null;
    const line = Number(bet.odds) || 0;
    if (line <= 0) return null;
    return total >= line ? "won" : "lost";
  }

  if (
    sid === 1 ||
    sid === 2 ||
    natL.includes("mogambo") ||
    natL.includes("daga") ||
    natL.includes("teja")
  ) {
    const winner = mogamboMainWinner(win, rdesc, card);
    if (winner == null) return null;
    if (sid === 1 || sid === 2) return sid === winner ? "won" : "lost";
    if (natL.includes("mogambo") && !natL.includes("daga"))
      return winner === 1 ? "won" : "lost";
    if (natL.includes("daga") || natL.includes("teja"))
      return winner === 2 ? "won" : "lost";
  }
  return null;
}
