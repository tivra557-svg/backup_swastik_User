/**
 * Worli / matka helpers — ported from winjet247 casino_settle.py + local_bets._worli3_selection_wins
 */

export function worliCardDigit(token) {
  const raw = String(token || "")
    .trim()
    .toUpperCase();
  if (!raw || raw === "1") return null;
  if (raw.startsWith("10")) return 0;
  if (raw[0] === "A") return 1;
  if (/\d/.test(raw[0])) return Number(raw[0]);
  return null;
}

/** @returns {{ digits: number[], pana: string, ocada: number } | null} */
export function worliParseCards(card) {
  const parts = String(card || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 3) return null;
  const digits = [];
  for (const tok of parts.slice(0, 3)) {
    const d = worliCardDigit(tok);
    if (d == null) return null;
    digits.push(d);
  }
  const ocada = digits.reduce((a, b) => a + b, 0) % 10;
  const pana = [...digits].sort((a, b) => a - b).join("");
  return { digits, pana, ocada };
}

/** @returns {{ pana: string, ocada: number } | null} */
export function worliParseResultText(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  if (raw.includes("|") && raw.toLowerCase().startsWith("pana|")) {
    const parts = raw.split("|");
    let pana = "";
    let ocada = null;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].toLowerCase() === "pana" && i + 1 < parts.length) {
        pana = parts[i + 1];
      }
      if (parts[i].toLowerCase() === "ocada" && i + 1 < parts.length) {
        if (/^\d+$/.test(parts[i + 1])) ocada = Number(parts[i + 1]);
      }
    }
    if (pana && ocada != null) return { pana, ocada };
  }
  const chunks = raw
    .split(/\s*-\s*/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (chunks.length >= 2 && /^\d+$/.test(chunks[0]) && /^\d+$/.test(chunks[1])) {
    return { pana: chunks[0], ocada: Number(chunks[1]) };
  }
  return null;
}

export function worliPanaKind(pana) {
  const digits = String(pana || "").replace(/\D/g, "");
  if (digits.length !== 3) return "";
  const uniq = new Set(digits).size;
  if (uniq === 1) return "trio";
  if (uniq === 2) return "dp";
  return "sp";
}

export function worliIsRon(digits) {
  if (!Array.isArray(digits) || digits.length !== 3) return false;
  const s = [...new Set(digits.map((d) => Number(d) % 10))].sort((a, b) => a - b);
  if (s.length !== 3) return false;
  if (s[2] - s[0] === 2 && s[1] - s[0] === 1) return true;
  const ring = new Set(s);
  const wraps = [
    new Set([8, 9, 0]),
    new Set([9, 0, 1]),
    new Set([0, 1, 2]),
  ];
  return wraps.some(
    (w) => w.size === ring.size && [...w].every((x) => ring.has(x))
  );
}

function worliResult(win, rdesc, card) {
  const fromCards = worliParseCards(card);
  if (fromCards) return fromCards;
  const fromText =
    worliParseResultText(rdesc) || worliParseResultText(win);
  if (!fromText) return null;
  const digits = String(fromText.pana)
    .replace(/\D/g, "")
    .split("")
    .map(Number)
    .filter((n) => Number.isFinite(n));
  return {
    digits,
    pana: fromText.pana,
    ocada: fromText.ocada,
  };
}

function motorSpans(sel) {
  const uniq = [...new Set(sel.map((n) => Number(n) % 10))];
  const out = new Set();
  if (uniq.length < 3) return out;
  for (let i = 0; i < uniq.length; i++) {
    for (let j = i + 1; j < uniq.length; j++) {
      for (let k = j + 1; k < uniq.length; k++) {
        out.add([uniq[i], uniq[j], uniq[k]].sort((a, b) => a - b).join(""));
      }
    }
  }
  return out;
}

/**
 * @returns {boolean|null} true/false win, null = unknown (caller falls back)
 */
export function worli3SelectionWins(bet, win, rdesc, card) {
  const result = worliResult(win, rdesc, card);
  if (!result) return null;
  const { digits, pana, ocada } = result;
  const nat = String(bet.nat || bet.oname || "").trim();
  const natL = nat.toLowerCase();
  const sid = Math.trunc(Number(bet.sid) || 0);
  const kind = pana ? worliPanaKind(pana) : "";

  if (natL.endsWith(" single") || sid === 1) {
    if (natL.includes("odd single")) return [1, 3, 5, 7, 9].includes(ocada);
    if (natL.includes("even single")) return [0, 2, 4, 6, 8].includes(ocada);
    if (natL.includes("line 1")) return [1, 2, 3, 4, 5].includes(ocada);
    if (natL.includes("line 2")) return [6, 7, 8, 9, 0].includes(ocada);
    const head = natL.replace(" single", "").trim();
    if (/^\d+$/.test(head)) return Number(head) === ocada;
  }

  if (natL.includes("pana") && !natL.includes("sp") && !natL.includes("dp")) {
    const sel = nat.replace(/\D/g, "");
    if (sel.length === 3 && pana) {
      return [...sel].sort().join("") === pana;
    }
  }

  if (natL === "sp - all" || natL === "sp-all" || natL.endsWith(" sp")) {
    if (!pana || kind !== "sp") return false;
    if (natL === "sp - all" || natL === "sp-all") return true;
    const dig = nat.replace(/\D/g, "");
    return /^\d+$/.test(dig) && Number(dig) === ocada;
  }

  if (natL === "dp - all" || natL === "dp-all" || natL.endsWith(" dp")) {
    if (!pana || kind !== "dp") return false;
    if (natL === "dp - all" || natL === "dp-all") return true;
    const dig = nat.replace(/\D/g, "");
    return /^\d+$/.test(dig) && Number(dig) === ocada;
  }

  if (natL.includes("trio")) return Boolean(pana) && kind === "trio";

  if (natL.includes("cycle")) {
    const sel = [...nat].filter((c) => /\d/.test(c)).map(Number);
    if (sel.length >= 2 && pana) {
      return sel.slice(0, 2).every((d) => pana.includes(String(d)));
    }
    return false;
  }

  if (natL.includes("motor")) {
    const sel = [...nat].filter((c) => /\d/.test(c)).map(Number);
    if (sel.length < 4 || !pana || kind !== "sp") return false;
    return motorSpans(sel).has(pana);
  }

  if (natL.includes("ron") || natL === "ron") {
    return worliIsRon(digits);
  }

  // jodi / abr / chart — digit match on ocada when nat is numeric-ish
  const digOnly = nat.replace(/\D/g, "");
  if (digOnly.length === 1 && /^\d$/.test(digOnly)) {
    return Number(digOnly) === ocada;
  }

  return null;
}

export function isWorli3Gtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  return g === "worli3" || g.startsWith("worli3");
}

export function isCricketStyleCasino(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (!g) return false;
  return (
    ["cricketv3", "superover", "superover2", "superover3", "cricketv"].includes(
      g
    ) ||
    g.includes("superover") ||
    g.startsWith("cricketv")
  );
}
