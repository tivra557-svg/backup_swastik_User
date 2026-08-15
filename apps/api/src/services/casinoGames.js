/**
 * Casino family graders — ported from winjet247 local_bets.py
 * (roulette / sicbo / lucky5–7). Returns boolean | null | 'half'.
 */

const ROULETTE_RED = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

const ROULETTE_OUTSIDE_BY_SID = {
  133: "1st 12",
  134: "2nd 12",
  135: "3rd 12",
  136: "1st column",
  137: "2nd column",
  138: "3rd column",
  139: "1 to 18",
  140: "19 to 36",
  141: "red",
  142: "black",
  143: "odd",
  144: "even",
};

const LUCKY7_LINE_RANKS = {
  20: new Set(["A", "1", "2", "3"]),
  21: new Set(["4", "5", "6"]),
  22: new Set(["8", "9", "10"]),
  23: new Set(["J", "Q", "K"]),
};

export function isRouletteGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return (
    g.includes("roulette") ||
    g.includes("roullete") ||
    ["roulette11", "roulette12", "roulette13", "ourroullete", "roulette"].includes(
      g
    )
  );
}

export function isSicboGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "sicbo" || g === "sicbo2";
}

export function isLuckyCardGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (!g || g === "lucky15" || g.startsWith("lucky15")) return false;
  return (
    g.startsWith("lucky5") ||
    g.startsWith("lucky7") ||
    g.startsWith("vlucky") ||
    g.startsWith("plucky") ||
    g.startsWith("tlucky") ||
    g === "lucky5" ||
    g === "lucky7"
  );
}

function rouletteNormPocket(raw) {
  const w = String(raw || "")
    .trim()
    .split("#")[0]
    .trim();
  if (!w) return "";
  if (w === "00") return "00";
  if (/^\d+$/.test(w)) return String(Number(w));
  return "";
}

function rouletteWheelNumber(win, rdesc = "", card = "") {
  for (const src of [win, rdesc, card]) {
    const pocket = rouletteNormPocket(src);
    if (pocket) return pocket;
  }
  return "";
}

function rouletteNatStraightPocket(nat) {
  const s = String(nat || "").trim();
  if (!s) return null;
  let m = s.match(/^(\d+|00)\s*-\s*single$/i);
  if (m) return rouletteNormPocket(m[1]) || null;
  if (/^\d+$/.test(s) || s === "00") return rouletteNormPocket(s) || null;
  return null;
}

function rouletteNatKey(nat) {
  return String(nat || "")
    .trim()
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\s+/g, " ");
}

function rouletteOutsideWins(natKey, n) {
  if (n === 0) return false;
  if (natKey === "red") return ROULETTE_RED.has(n);
  if (natKey === "black") return !ROULETTE_RED.has(n);
  if (natKey === "odd") return n % 2 === 1;
  if (natKey === "even") return n % 2 === 0;
  if (
    ["1st 12", "1st12", "first 12", "1st dozen", "first dozen"].includes(natKey)
  )
    return n >= 1 && n <= 12;
  if (
    ["2nd 12", "2nd12", "second 12", "2nd dozen", "second dozen"].includes(
      natKey
    )
  )
    return n >= 13 && n <= 24;
  if (
    ["3rd 12", "3rd12", "third 12", "3rd dozen", "third dozen"].includes(natKey)
  )
    return n >= 25 && n <= 36;
  if (["1st column", "1st col", "column 1", "1 column"].includes(natKey))
    return n % 3 === 1;
  if (["2nd column", "2nd col", "column 2", "2 column"].includes(natKey))
    return n % 3 === 2;
  if (["3rd column", "3rd col", "column 3", "3 column"].includes(natKey))
    return n % 3 === 0;
  if (["1 to 18", "1-18", "1to18", "1 - 18"].includes(natKey))
    return n >= 1 && n <= 18;
  if (["19 to 36", "19-36", "19to36", "19 - 36"].includes(natKey))
    return n >= 19 && n <= 36;
  return false;
}

/** @returns {boolean|null} */
export function rouletteSelectionWins(sid, nat, win, rdesc = "", card = "") {
  const pocket = rouletteWheelNumber(win, rdesc, card);
  if (!pocket) return null;
  const n =
    pocket === "00"
      ? null
      : /^\d+$/.test(pocket) && Number(pocket) >= 0 && Number(pocket) <= 36
        ? Number(pocket)
        : null;
  let natS = String(nat || "").trim();
  if (!natS && ROULETTE_OUTSIDE_BY_SID[sid]) {
    natS = ROULETTE_OUTSIDE_BY_SID[sid];
  }
  const natKey = rouletteNatKey(natS);
  const straight = rouletteNatStraightPocket(natS);
  if (straight != null) return straight === pocket;
  if (natS.includes(",") && n != null) {
    const parts = natS.split(",").map((p) => rouletteNormPocket(p));
    return parts.includes(pocket);
  }
  if (n != null && natKey && rouletteOutsideWins(natKey, n)) return true;
  if (
    n != null &&
    natKey &&
    ["red", "black", "odd", "even", "12", "column", "to 18", "to 36", "1-18", "19-36", "dozen"].some(
      (k) => natKey.includes(k)
    )
  ) {
    return false;
  }
  if (/^\d+$/.test(pocket) && n != null) {
    if (sid === n + 1) return true;
    if (n === 0 && sid === 1) return true;
  }
  return false;
}

function sicboComboPairFromSid(sid) {
  if (!(sid >= 32 && sid <= 46)) return null;
  let idx = sid - 32;
  let n = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = a + 1; b <= 6; b++) {
      if (n === idx) return [a, b];
      n++;
    }
  }
  return null;
}

export function sicboParseDice(card = "", rdesc = "", winnat = "") {
  for (const src of [rdesc, card, winnat]) {
    const s = String(src || "").trim();
    if (!s) continue;
    const m = s.match(/^(\d)\s*,\s*(\d)\s*,\s*(\d)/);
    if (m) {
      const d = [Number(m[1]), Number(m[2]), Number(m[3])];
      if (d.every((x) => x >= 1 && x <= 6)) return d;
    }
  }
  return null;
}

/** @returns {boolean|null} */
export function sicboSelectionWins(sid, nat, dice) {
  if (!dice) return null;
  const total = dice[0] + dice[1] + dice[2];
  const triple = dice[0] === dice[1] && dice[1] === dice[2];
  const natL = String(nat || "")
    .trim()
    .toLowerCase();

  if (sid === 1 || natL === "small") return !triple && total >= 4 && total <= 10;
  if (sid === 2 || natL === "big") return !triple && total >= 11 && total <= 17;
  if (sid === 3 || natL.includes("any triple")) return triple;
  if (sid === 4 || natL === "odd") return !triple && total % 2 === 1;
  if (sid === 5 || natL === "even") return !triple && total % 2 === 0;

  if ((sid >= 6 && sid <= 11) || natL.includes("double")) {
    let face = null;
    const m = natL.match(/double\s*(\d)/);
    if (m) face = Number(m[1]);
    else if (sid >= 6 && sid <= 11) face = sid - 5;
    if (face != null && face >= 1 && face <= 6)
      return dice.filter((x) => x === face).length >= 2;
    if (natL.includes("double")) return false;
  }

  if (
    (sid >= 12 && sid <= 17) ||
    (natL.includes("triple") && !natL.includes("any"))
  ) {
    let face = null;
    const m = natL.match(/triple\s*(\d)/);
    if (m) face = Number(m[1]);
    else if (sid >= 12 && sid <= 17) face = sid - 11;
    if (face != null && face >= 1 && face <= 6)
      return triple && dice[0] === face;
    if (natL.includes("triple")) return false;
  }

  if ((sid >= 18 && sid <= 31) || natL.startsWith("total")) {
    let want = null;
    const m = natL.match(/total\s*(\d+)/);
    if (m) want = Number(m[1]);
    else if (sid >= 18 && sid <= 31) want = sid - 14;
    if (want != null && want >= 4 && want <= 17) return total === want;
    if (natL.startsWith("total")) return false;
  }

  if ((sid >= 32 && sid <= 46) || natL.includes("combination")) {
    let pair = null;
    const m = natL.match(/combination\s*(\d)\s*and\s*(\d)/);
    if (m) pair = [Number(m[1]), Number(m[2])];
    else if (sid >= 32 && sid <= 46) pair = sicboComboPairFromSid(sid);
    if (pair) return dice.includes(pair[0]) && dice.includes(pair[1]);
    if (natL.includes("combination")) return false;
  }

  if ((sid >= 47 && sid <= 52) || natL.startsWith("single")) {
    let face = null;
    const m = natL.match(/single\s*(\d)/);
    if (m) face = Number(m[1]);
    else if (sid >= 47 && sid <= 52) face = sid - 46;
    if (face != null && face >= 1 && face <= 6)
      return dice.filter((x) => x === face).length >= 1;
    if (natL.startsWith("single")) return false;
  }

  return false;
}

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

function luckyCardColor(card) {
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

function luckyResultRank(rdesc, card = "") {
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim())
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const t = parts[i].trim().toUpperCase();
    if (t.includes(" ")) continue;
    if (t === "ACE" || t === "1") return "A";
    if (["A", "J", "Q", "K"].includes(t) || /^\d+$/.test(t) || t === "10")
      return t === "1" ? "A" : t;
  }
  return luckyCardRank(card);
}

function luckyRankValue(rank) {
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

function luckyTieRank(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (g === "lucky5" || g.startsWith("lucky5")) return "6";
  return "7";
}

/**
 * @returns {'won'|'lost'|'half'|null}
 */
export function luckyBetOutcome(bet, win, rdesc, card = "", gtype = "") {
  const sid = Math.trunc(Number(bet.sid) || 0);
  const nat = String(bet.nat || "");
  const natL = nat.trim().toLowerCase();
  const g = String(gtype || bet.gmid || bet.market_type || "")
    .trim()
    .toLowerCase();
  const winS = String(win || "").trim();
  const parts = String(rdesc || "")
    .split("#")
    .map((p) => p.trim())
    .filter(Boolean);
  const partsL = parts.map((p) => p.toLowerCase());
  const head = partsL[0] || "";
  const rank = luckyResultRank(rdesc, card);
  const rankU = rank.toUpperCase();
  const isAce = ["A", "ACE", "1"].includes(rankU);
  const rankVal = luckyRankValue(rank);
  let color = "";
  for (const tok of partsL) {
    if (tok === "red" || tok === "black") {
      color = tok;
      break;
    }
  }
  if (!color) color = luckyCardColor(card);
  const hasEo = partsL.includes("even") || partsL.includes("odd");
  const hasMain =
    ["0", "1", "2"].includes(winS) ||
    ["low card", "high card", "tie"].includes(head);
  const hasRank = Boolean(rankU);

  const isLowHigh =
    sid === 1 ||
    sid === 2 ||
    ["low card", "high card", "low", "high", "tie"].includes(natL);

  if (isLowHigh) {
    const tieRank = luckyTieRank(g);
    const isTie =
      winS === "0" ||
      head === "tie" ||
      (rankVal != null &&
        (String(rankVal) === String(Number(tieRank)) ||
          rankU.replace(/^0+/, "") === String(tieRank).replace(/^0+/, "")));
    if (isTie) {
      if (natL === "tie") return "won";
      return "half";
    }
    if (winS === "1" || head === "low card") {
      return sid === 1 || ["low card", "low"].includes(natL) ? "won" : "lost";
    }
    if (winS === "2" || head === "high card") {
      return sid === 2 || ["high card", "high"].includes(natL) ? "won" : "lost";
    }
    if (rankVal != null) {
      const tie = Number(tieRank || "6");
      const low = rankVal < tie;
      const high = rankVal > tie;
      if (sid === 1 || ["low card", "low"].includes(natL))
        return low ? "won" : "lost";
      if (sid === 2 || ["high card", "high"].includes(natL))
        return high ? "won" : "lost";
    }
    if (!hasMain && !hasRank) return null;
    return "lost";
  }

  if (sid === 3 || natL === "even") {
    if (!hasEo && !hasRank) return null;
    if (partsL.includes("even")) return "won";
    if (partsL.includes("odd")) return "lost";
    if (rankVal == null) return null;
    return rankVal % 2 === 0 ? "won" : "lost";
  }
  if (sid === 4 || natL === "odd") {
    if (!hasEo && !hasRank) return null;
    if (partsL.includes("odd")) return "won";
    if (partsL.includes("even")) return "lost";
    if (rankVal == null) return null;
    return rankVal % 2 === 1 ? "won" : "lost";
  }
  if (sid === 5 || natL === "red") {
    if (!color) return null;
    return color === "red" ? "won" : "lost";
  }
  if (sid === 6 || natL === "black") {
    if (!color) return null;
    return color === "black" ? "won" : "lost";
  }

  if (LUCKY7_LINE_RANKS[sid] || natL.startsWith("line")) {
    if (!hasRank) return null;
    let want = LUCKY7_LINE_RANKS[sid];
    if (!want) {
      const m = natL.match(/line\s*([1-4])\b/);
      if (m) want = LUCKY7_LINE_RANKS[19 + Number(m[1])];
    }
    if (!want) return null;
    const key = isAce ? "A" : rankU;
    const hit = want.has(key) || (isAce && want.has("1"));
    return hit ? "won" : "lost";
  }

  if (natL.startsWith("card") || sid >= 7) {
    if (!hasRank) return null;
    let label = "";
    if (natL.startsWith("card")) {
      label = natL.includes(" ")
        ? natL.split(/\s+/, 2)[1].trim().toUpperCase()
        : "";
    }
    if (!label) {
      if (sid >= 7 && sid <= 16) label = String(sid - 6);
      else if (sid === 17) label = "J";
      else if (sid === 18) label = "Q";
      else if (sid === 19) label = "K";
    }
    const ace = new Set(["A", "1", "ACE"]);
    if (ace.has(label) && (ace.has(rankU) || isAce)) return "won";
    if (["J", "11"].includes(label) && rankVal === 11) return "won";
    if (["Q", "12"].includes(label) && rankVal === 12) return "won";
    if (["K", "13"].includes(label) && rankVal === 13) return "won";
    return label.replace(/^0+/, "") === rankU.replace(/^0+/, "")
      ? "won"
      : "lost";
  }

  if (/^\d+$/.test(winS) && sid === Number(winS)) return "won";
  if (!hasMain && !hasRank) return null;
  return "lost";
}
