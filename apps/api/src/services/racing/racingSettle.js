/**
 * Horse (etid=10) + Greyhound (etid=65) market stamp helpers.
 * Fresh MERN implementation — no Python port.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RACE_WINNER_FILE = path.resolve(
  __dirname,
  "../../../../settle_sidecar/data/race_winners.json"
);

export const RACING_ETIDS = new Set([10, 65]);

export function isRacingEtid(etid) {
  const n = Number(etid);
  return Number.isFinite(n) && RACING_ETIDS.has(n);
}

/** "4. Watch The Attitude" → "watch the attitude" */
export function stripRunnerLabel(nat) {
  return String(nat || "")
    .trim()
    .replace(/^\d+\s*[.\-)]\s*/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function compact(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Name similarity 0..1 — substring / token Jaccard. */
export function tokenOverlap(a, b) {
  const ca = compact(a);
  const cb = compact(b);
  if (!ca || !cb) return 0;
  if (ca === cb || ca.includes(cb) || cb.includes(ca)) return 1;
  const ta = new Set(String(a || "").toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  const tb = new Set(String(b || "").toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  return inter / Math.max(ta.size, tb.size);
}

export function isWinFamilyMarket(market) {
  const mname = String(market?.mname || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "_");
  if (mname === "MATCH_ODDS" || mname === "WIN" || mname === "MATCH_BET") {
    return true;
  }
  return Number(market?.dtype) === 12;
}

export function isMatchBetMarket(market) {
  return (
    String(market?.mname || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_") === "MATCH_BET"
  );
}

export function topNForMarketName(mnameRaw) {
  const mname = String(mnameRaw || "")
    .trim()
    .toUpperCase()
    .replace(/_/g, " ");
  if (mname.includes("TOP 5") || mname.includes("TOP5")) return 5;
  if (mname.includes("TOP 4") || mname.includes("TOP4")) return 4;
  if (mname.includes("TOP 3") || mname.includes("TOP3")) return 3;
  if (mname.includes("TOP 2") || mname.includes("TOP2")) return 2;
  if (mname.includes("PLACE") || mname.includes("TO BE PLACED")) return 3;
  return 0;
}

function topNForMarket(market) {
  return topNForMarketName(market?.mname);
}

/** Cloth / trap from section — GH often has sno only (cno null). */
export function clothFromSection(sec) {
  if (!sec || typeof sec !== "object") return null;
  const n =
    Number(sec.cno || sec.cloth || sec.draw || sec.sdraw || 0) ||
    Number(sec.sno || sec.psrno || 0) ||
    Number(String(sec.nat || "").match(/^(\d+)/)?.[1] || 0) ||
    0;
  return n > 0 ? n : null;
}

/** Parse "A v B" / "A vs B" event labels into runner names. */
export function pairFromEventName(eventName) {
  const s = String(eventName || "").trim();
  const m = s.match(/^(.+?)\s+v(?:s|\.)?\s+(.+)$/i);
  if (!m) return [];
  return [m[1].trim(), m[2].trim()].filter(Boolean);
}

/**
 * When live board drops Top/MATCH_BET markets after the race, rebuild them
 * from open bets + remaining MATCH_ODDS runners (or A v B pair).
 */
export function augmentMarketsFromOpenBets(markets, openRows) {
  const list = Array.isArray(markets) ? [...markets] : [];
  const have = new Set(
    list.map((m) => Math.trunc(Number(m?.mid ?? m?.marketId) || 0)).filter((n) => n > 0)
  );
  const runnerSecs = [];
  const seenNat = new Set();
  for (const market of list) {
    if (!market || isMatchBetMarket(market)) continue;
    for (const sec of market.section || []) {
      if (!sec || typeof sec !== "object") continue;
      const nat = String(sec.nat || sec.rname || "").trim();
      const key = stripRunnerLabel(nat);
      if (!key || seenNat.has(key)) continue;
      seenNat.add(key);
      runnerSecs.push({ ...sec });
    }
    if (runnerSecs.length) break;
  }

  const byMid = new Map();
  for (const row of openRows || []) {
    const mid = Math.trunc(Number(row.mid) || 0);
    if (!(mid > 0) || have.has(mid)) continue;
    if (!byMid.has(mid)) {
      byMid.set(mid, {
        mid,
        mname: String(row.mname || "MATCH_ODDS"),
        event_name: String(row.event_name || ""),
        secs: new Map(),
      });
    }
    const bucket = byMid.get(mid);
    const sid = Math.trunc(Number(row.sid) || 0);
    const nat = String(row.nat || "").trim();
    if (sid > 0 && nat) bucket.secs.set(sid, { sid, nat, gstatus: "ACTIVE" });
  }

  for (const bucket of byMid.values()) {
    let sections = [...bucket.secs.values()];
    const mnameU = String(bucket.mname || "")
      .toUpperCase()
      .replace(/\s+/g, "_");
    if (mnameU === "MATCH_BET") {
      const pair = pairFromEventName(bucket.event_name);
      for (const name of pair) {
        const key = stripRunnerLabel(name);
        if ([...sections].some((s) => tokenOverlap(stripRunnerLabel(s.nat), key) >= 0.85)) {
          continue;
        }
        const fromField = runnerSecs.find(
          (s) => tokenOverlap(stripRunnerLabel(s.nat || s.rname), key) >= 0.85
        );
        if (fromField) {
          sections.push({
            sid: Math.trunc(Number(fromField.sid) || 0),
            nat: String(fromField.nat || fromField.rname || name),
            gstatus: "ACTIVE",
          });
        } else {
          sections.push({
            sid: 900000000 + sections.length,
            nat: name,
            gstatus: "ACTIVE",
          });
        }
      }
    } else if (topNForMarketName(bucket.mname) > 0 || mnameU === "MATCH_ODDS" || mnameU === "WIN") {
      if (runnerSecs.length) {
        const extra = runnerSecs.map((s) => ({
          sid: Math.trunc(Number(s.sid) || 0),
          nat: String(s.nat || s.rname || ""),
          cno: clothFromSection(s),
          gstatus: "ACTIVE",
        }));
        const haveSid = new Set(sections.map((s) => s.sid));
        for (const s of extra) {
          if (s.sid && haveSid.has(s.sid)) continue;
          if (
            sections.some(
              (x) => tokenOverlap(stripRunnerLabel(x.nat), stripRunnerLabel(s.nat)) >= 0.9
            )
          ) {
            continue;
          }
          sections.push(s);
          if (s.sid) haveSid.add(s.sid);
        }
      }
    }
    if (!sections.length) continue;
    list.push({
      mid: bucket.mid,
      mname: bucket.mname,
      status: "OPEN",
      section: sections,
    });
    have.add(bucket.mid);
  }
  return list;
}

export function natMatchesAny(nat, winners, min = 0.72) {
  const key = stripRunnerLabel(nat);
  if (!key) return false;
  return winners.some((w) => tokenOverlap(key, w) >= min);
}

/**
 * Stamp WIN / MATCH_ODDS (and MATCH_BET only if winner is in the H2H pair).
 */
export function stampRacingWinners(markets, { winnerSids, winnerNats } = {}) {
  const wSids = new Set(
    [...(winnerSids || [])].map((s) => Math.trunc(Number(s))).filter((s) => s > 0)
  );
  const wNats = [...(winnerNats || [])]
    .map(stripRunnerLabel)
    .filter(Boolean);
  if (!wSids.size && !wNats.length) return markets;

  return (markets || []).map((market) => {
    if (!market || typeof market !== "object") return market;
    if (!isWinFamilyMarket(market)) return market;

    if (isMatchBetMarket(market)) {
      let pairHit = false;
      for (const sec of market.section || []) {
        if (!sec || typeof sec !== "object") continue;
        const sid = Math.trunc(Number(sec.sid) || 0);
        const nat = stripRunnerLabel(sec.nat || sec.rname || "");
        if ((sid && wSids.has(sid)) || natMatchesAny(nat, wNats)) {
          pairHit = true;
          break;
        }
      }
      if (!pairHit) return market;
    }

    const m = { ...market };
    m.section = (m.section || []).map((sec) => {
      if (!sec || typeof sec !== "object") return sec;
      const s = { ...sec };
      const sid = Math.trunc(Number(s.sid) || 0);
      const nat = stripRunnerLabel(s.nat || s.rname || "");
      const won =
        (sid && wSids.has(sid)) || natMatchesAny(nat, wNats);
      s.gstatus = won ? "WINNER" : "SUSPENDED";
      return s;
    });
    m.status = "CLOSED";
    m.gscode = 1;
    m.resulted = true;
    return m;
  });
}

/** Stamp PLACE / Top-N boards with first N placegetters as WINNER. */
export function stampPlaceFinishMarkets(markets, placeNats) {
  const cleaned = [...(placeNats || [])].map(stripRunnerLabel).filter(Boolean);
  if (!cleaned.length) return markets;

  return (markets || []).map((market) => {
    if (!market || typeof market !== "object") return market;
    const n = topNForMarket(market);
    if (n <= 0) return market;
    const want = cleaned.slice(0, n);
    const m = { ...market };
    m.section = (m.section || []).map((sec) => {
      if (!sec || typeof sec !== "object") return sec;
      const s = { ...sec };
      const nat = stripRunnerLabel(s.nat || s.rname || "");
      s.gstatus = natMatchesAny(nat, want) ? "WINNER" : "SUSPENDED";
      return s;
    });
    m.status = "CLOSED";
    m.gscode = 1;
    m.resulted = true;
    m.manualDecision = true;
    return m;
  });
}

/** Stamp MATCH_BET from finish order (better finisher in pair wins). */
export function stampMatchBetMarkets(markets, finishOrderNats) {
  const order = [...(finishOrderNats || [])]
    .map(stripRunnerLabel)
    .filter(Boolean);
  if (!order.length) return markets;

  function rank(nat) {
    const key = stripRunnerLabel(nat);
    if (!key) return null;
    let best = null;
    for (let i = 0; i < order.length; i++) {
      if (tokenOverlap(key, order[i]) >= 0.72) {
        if (best == null || i < best) best = i;
      }
    }
    return best;
  }

  return (markets || []).map((market) => {
    if (!market || typeof market !== "object") return market;
    if (!isMatchBetMarket(market)) return market;
    const secs = (market.section || []).filter((s) => s && typeof s === "object");
    if (secs.length < 2) return market;
    const ranks = secs.map((s) => rank(s.nat || s.rname || ""));
    if (ranks.some((r) => r == null)) return market;
    if (ranks[0] === ranks[1]) return market; // dead-heat — leave
    const winIdx = ranks[0] < ranks[1] ? 0 : 1;
    const m = { ...market };
    m.section = secs.map((sec, i) => ({
      ...sec,
      gstatus: i === winIdx ? "WINNER" : "SUSPENDED",
    }));
    m.status = "CLOSED";
    m.gscode = 1;
    m.resulted = true;
    return m;
  });
}

export function runnersFromMarkets(markets) {
  const out = [];
  const seen = new Set();
  for (const market of markets || []) {
    if (!market || !isWinFamilyMarket(market)) continue;
    if (isMatchBetMarket(market)) continue;
    for (const sec of market.section || []) {
      if (!sec || typeof sec !== "object") continue;
      const nat = String(sec.nat || sec.rname || "").trim();
      if (!nat) continue;
      const key = stripRunnerLabel(nat);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({
        nat,
        name: key,
        sid: Math.trunc(Number(sec.sid) || 0),
        cloth: clothFromSection(sec),
      });
    }
    if (out.length) break;
  }
  return out;
}

/** In-memory + disk result stamp so A/C MATCH_ODDS Winner survives restarts. */
const raceResultMem = new Map(); // gmid -> { at, winner, places }

function loadRaceWinnerDisk() {
  try {
    const raw = fs.readFileSync(RACE_WINNER_FILE, "utf8");
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object") return;
    const now = Date.now();
    for (const [g, hit] of Object.entries(obj)) {
      if (!hit || !hit.winner) continue;
      if (now - Number(hit.at || 0) > 7 * 24 * 3600 * 1000) continue;
      raceResultMem.set(String(g), {
        at: Number(hit.at) || now,
        winner: String(hit.winner),
        places: Array.isArray(hit.places) ? hit.places : [String(hit.winner)],
      });
    }
  } catch {
    /* missing */
  }
}

function saveRaceWinnerDisk() {
  try {
    const dir = path.dirname(RACE_WINNER_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const out = {};
    const now = Date.now();
    for (const [g, hit] of raceResultMem.entries()) {
      if (now - hit.at > 7 * 24 * 3600 * 1000) continue;
      out[g] = hit;
    }
    fs.writeFileSync(RACE_WINNER_FILE, JSON.stringify(out));
  } catch {
    /* ignore */
  }
}

try {
  loadRaceWinnerDisk();
} catch {
  /* ignore */
}

export function rememberRaceResult(gmid, winner, places = []) {
  const g = String(gmid || "").trim();
  const w = String(winner || "").trim();
  if (!g || !w) return;
  const cleaned = [...(places || [])].map(stripRunnerLabel).filter(Boolean);
  raceResultMem.set(g, {
    at: Date.now(),
    winner: w,
    places: cleaned.length ? cleaned : [stripRunnerLabel(w)].filter(Boolean),
  });
  saveRaceWinnerDisk();
}

export function recallRaceResult(gmid) {
  const key = String(gmid || "").trim();
  let hit = raceResultMem.get(key);
  if (!hit) {
    loadRaceWinnerDisk();
    hit = raceResultMem.get(key);
  }
  if (!hit) return null;
  if (Date.now() - hit.at > 7 * 24 * 3600 * 1000) {
    raceResultMem.delete(key);
    return null;
  }
  return hit;
}

/** Map a result winner name onto a board runner nat (or null). */
export function natForWinnerName(runners, winnerName, minScore = 0.65) {
  const want = stripRunnerLabel(winnerName);
  if (!want || !/^[a-z]/.test(want.replace(/^\d+\s*/, ""))) {
    // Reject digit-only / cloth-only winners
    if (!/[a-z]/.test(want)) return null;
  }
  let best = null;
  let bestScore = 0;
  let second = 0;
  for (const r of runners || []) {
    const score = tokenOverlap(r.name || r.nat, want);
    if (score > bestScore) {
      second = bestScore;
      bestScore = score;
      best = r;
    } else if (score > second) {
      second = score;
    }
  }
  if (!best || bestScore < minScore) return null;
  if (second > 0 && bestScore - second < 0.08) return null; // ambiguous
  return best.nat;
}

const PHANTOM_WIN_SID = 900000001;

/**
 * Settle open racing bets when the live board is gone.
 * Uses winner + place order by nat / sid on each mid.
 */
export async function settleRacingBoardless(
  gmid,
  etid,
  { winnerNat, placeNats = [], finishOrderNats = [] } = {}
) {
  const { settleSportsMarketBets } = await import("../sportsSettle.js");
  const { query } = await import("../../db/pool.js");
  const g = String(gmid || "").trim();
  const e = Math.trunc(Number(etid) || 0);
  const winner = String(winnerNat || "").trim();
  if (!g || !e || !winner) return 0;

  const places = [...(placeNats || [])].map(stripRunnerLabel).filter(Boolean);
  const finish = (
    finishOrderNats?.length ? finishOrderNats : places.length ? places : [winner]
  )
    .map(stripRunnerLabel)
    .filter(Boolean);

  const open = await query(
    `SELECT mid, sid, nat, mname, event_name
     FROM bets
     WHERE gmid = $1 AND etid = $2 AND status IN ('pending','matched')`,
    [g, e]
  );
  if (!open.rows.length) return 0;

  const byMid = new Map();
  for (const row of open.rows) {
    const mid = Math.trunc(Number(row.mid) || 0);
    if (!(mid > 0)) continue;
    if (!byMid.has(mid)) byMid.set(mid, []);
    byMid.get(mid).push(row);
  }

  let settled = 0;
  for (const [mid, rows] of byMid) {
    const mname = String(rows[0]?.mname || "");
    const mU = mname.trim().toUpperCase().replace(/\s+/g, "_");
    const topN = topNForMarketName(mname);
    let winNats = [];

    if (mU === "MATCH_BET") {
      const pair = pairFromEventName(rows[0]?.event_name);
      const names = pair.length
        ? pair
        : rows.map((r) => String(r.nat || "").trim()).filter(Boolean);
      if (names.length >= 2 && finish.length) {
        const ranks = names.map((n) => {
          const key = stripRunnerLabel(n);
          let best = null;
          for (let i = 0; i < finish.length; i++) {
            if (tokenOverlap(key, finish[i]) >= 0.72) {
              if (best == null || i < best) best = i;
            }
          }
          return best;
        });
        if (ranks.every((r) => r != null) && ranks[0] !== ranks[1]) {
          winNats = [ranks[0] < ranks[1] ? names[0] : names[1]];
        }
      }
      if (!winNats.length) {
        // Selection vs field unknown — race winner wins MATCH_BET if in pair
        const inPair = names.some((n) => natMatchesAny(n, [winner]));
        if (inPair) winNats = [winner];
      }
    } else if (topN > 0) {
      winNats = (places.length ? places : [winner]).slice(0, topN);
    } else {
      winNats = [winner];
    }

    if (!winNats.length) continue;

    const wins = new Set();
    for (const b of rows) {
      const sid = Math.trunc(Number(b.sid) || 0);
      if (sid > 0 && natMatchesAny(b.nat, winNats)) wins.add(sid);
    }
    // NEVER phantom-settle Top-N / MO as all-lose — that marks placegetters lost
    // when name match briefly fails (Bunbury Atsui Haru case). Wait for next poll.
    if (!wins.size) {
      console.log(
        `[racing-settle] skip no sid match gmid=${g} mid=${mid} mname=${mname} winNats=${winNats.join("|")}`
      );
      continue;
    }

    settled += await settleSportsMarketBets(g, mid, wins, {
      winnerNats: winNats,
    });
    try {
      const { persistMarketResultNat } = await import("../statement.js");
      await persistMarketResultNat(g, mid, winNats);
    } catch {
      /* ignore */
    }
  }
  return settled;
}
