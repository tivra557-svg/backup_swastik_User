/**
 * Stone/allpanel Horse Racing (etid=10) results → auto-settle.
 * Source: TABtouch public racing hub (Races + Trots only — never Dogs).
 * Fresh Node implementation.
 */
import { query } from "../../db/pool.js";
import {
  getSportBoard,
  processGamedataMarkets,
  storeSportBoard,
} from "../sportsSettle.js";
import { fetchGameBoard } from "../oddsBridge.js";
import {
  natForWinnerName,
  stampMatchBetMarkets,
  stampPlaceFinishMarkets,
  stampRacingWinners,
  stripRunnerLabel,
  tokenOverlap,
  runnersFromMarkets,
  augmentMarketsFromOpenBets,
  rememberRaceResult,
  recallRaceResult,
  settleRacingBoardless,
} from "./racingSettle.js";

const ETID = 10;
const ALLOWED = new Set(["GB", "US", "FR", "IE", "ZA", "AU", "NZ"]);
const TAB_COUNTRY = {
  ENG: "GB",
  SCO: "GB",
  WAL: "GB",
  NIR: "GB",
  GBR: "GB",
  UK: "GB",
  GB: "GB",
  USA: "US",
  US: "US",
  FRA: "FR",
  FR: "FR",
  IRE: "IE",
  IE: "IE",
  SAF: "ZA",
  RSA: "ZA",
  ZA: "ZA",
  AUS: "AU",
  AU: "AU",
  NZ: "NZ",
  NZL: "NZ",
};

const UA =
  process.env.TABTOUCH_UA ||
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function log(msg) {
  console.log(`[racing-hr-tab] ${msg}`);
}

function baseUrl() {
  return (process.env.TABTOUCH_BASE || "https://www.tabtouch.com.au").replace(
    /\/$/,
    ""
  );
}

export function isCbtfGmid(gmid) {
  const n = Number(gmid);
  // Synthetic CBTF range used by IN with Places add-on
  return Number.isFinite(n) && n >= 912000000 && n < 919000000;
}

function normTrack(name) {
  let s = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/-/g, " ");
  s = s.replace(
    /\s+\b(eng|sco|wal|usa|fra|ire|saf|rsa|gbr|uk|gb|us|fr|ie|za|aus|au|nz|nzl)\b\s*$/i,
    ""
  );
  s = s.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const aliases = {
    "kempton park": "kempton",
    "gulfstream park": "gulfstream",
    "presque isle downs": "presque isle",
    "mountaineer park": "mountaineer",
    "la teste de buch": "la teste",
    "globe derby park": "globe derby",
    "horseshoe indianapolis": "hoosier park",
    "indianapolis": "hoosier park",
    "hoosier park": "hoosier park",
  };
  return aliases[s] || s;
}

function normCname(c) {
  const u = String(c || "").trim().toUpperCase();
  if (u === "UK" || u === "ENG" || u === "GBR") return "GB";
  if (u === "AUS") return "AU";
  if (u === "RSA" || u === "SAF") return "ZA";
  if (u === "IRE") return "IE";
  if (u === "USA") return "US";
  if (u === "FRA") return "FR";
  if (u === "NZL") return "NZ";
  return u;
}

async function httpGet(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": UA,
        Accept:
          "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-AU,en;q=0.9",
        Referer: `${baseUrl()}/racing/all`,
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    const text = await res.text();
    return { status: res.status, text };
  } catch (e) {
    log(`http fail ${url}: ${e.message}`);
    return { status: 0, text: "" };
  } finally {
    clearTimeout(t);
  }
}

function parseMeetingCountry(label) {
  const raw = String(label || "")
    .replace(/&amp;/g, "&")
    .trim();
  if (!raw) return { track: "", cname: "" };
  const m = raw.match(/^(.*?)\s*-\s*([A-Za-z]{2,3})\s*$/);
  if (!m) {
    return ALLOWED.has("AU") ? { track: raw, cname: "AU" } : { track: "", cname: "" };
  }
  const track = m[1].trim();
  const cname = TAB_COUNTRY[m[2].trim().toUpperCase()] || "";
  if (!ALLOWED.has(cname)) return { track, cname: "" };
  return { track, cname };
}

function parseHubHtml(html, kind, day) {
  const out = [];
  if (!html) return out;
  const rows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  for (const tr of rows) {
    const meets = [...tr.matchAll(/class="meeting[^"]*"[^>]*>([^<]+)<\/a>/gi)].map(
      (x) => x[1]
    );
    if (meets.length < 2) continue;
    const meetingCode = String(meets[0] || "").trim();
    const meetingLabel = String(meets[1] || "").trim();
    const { track, cname } = parseMeetingCountry(meetingLabel);
    if (!track || !cname) continue;
    const trackKey = normTrack(track);
    const linkRe =
      /href="(\/racing\/(\d{4}-\d{2}-\d{2})\/([a-z0-9]+)\/(\d+))"\s+class="([^"]*)"[^>]*>([^<]*)<\/a>/gi;
    let lm;
    while ((lm = linkRe.exec(tr))) {
      const [, path, d, mcode, rnoS, aclass, text] = lm;
      const raceNo = Number(rnoS);
      const raw = String(text || "").trim();
      const row = {
        date: d || day,
        track,
        track_key: trackKey,
        country: cname,
        meeting_code: String(mcode || meetingCode || "").toUpperCase(),
        race_no: raceNo,
        kind,
        url: path,
        aclass: String(aclass || "").toLowerCase(),
        raw,
        winner_cloth: null,
        place_cloths: [],
        winner_name: "",
        place_names: [],
        resulted: false,
      };
      // Interim / provisional hub cells — race still running or not declared final.
      if (/interim|provisional|\bprov\b/i.test(aclass) || /interim|provisional/i.test(raw)) {
        row.interim = true;
        continue;
      }
      // Resulted cells often look like "1-3-5-2" cloth order
      const cloths = raw.match(/^(\d{1,2})(?:-(\d{1,2})){0,5}$/);
      if (cloths) {
        const parts = raw.split("-").map((x) => Number(x)).filter((n) => n > 0);
        row.resulted = true;
        row.winner_cloth = parts[0] || null;
        row.place_cloths = parts;
      } else if (/result|final/i.test(aclass) || /\d/.test(raw)) {
        // Sometimes winner name is inline
        const name = stripRunnerLabel(raw);
        if (name && /[a-z]/.test(name)) {
          row.resulted = true;
          row.winner_name = name;
          row.place_names = [name];
        }
      }
      if (row.resulted) out.push(row);
    }
  }
  return out;
}

function ymd(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Fetch resulted Races + Trots for today and previous 2 days. */
export async function fetchHrResults() {
  const days = [];
  const now = new Date();
  for (let i = 0; i < 3; i++) {
    const d = new Date(now.getTime() - i * 86400000);
    days.push(ymd(d));
  }
  const all = [];
  const seen = new Set();
  for (const day of days) {
    for (const kind of ["Races", "Trots"]) {
      const url = `${baseUrl()}/racing/hub?date=${day}&code=${kind}`;
      const { status, text } = await httpGet(url);
      if (status !== 200 || !text) {
        log(`hub miss ${kind} ${day} status=${status}`);
        continue;
      }
      const rows = parseHubHtml(text, kind, day);
      log(`hub date=${day} code=${kind} resulted=${rows.length}`);
      for (const r of rows) {
        const key = `${r.date}|${r.track_key}|${r.race_no}|${r.kind}|${r.winner_cloth || r.winner_name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        all.push(r);
      }
    }
  }
  return all;
}

function cleanTabHorseName(name) {
  return stripRunnerLabel(
    String(name || "")
      .replace(/\s*\([^)]*\)\s*/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

const enrichCache = new Map(); // url -> row patch

/** True when TAB still shows interim / provisional dividends (race not final). */
function tabPayloadIsInterim(j, leg) {
  if (!j && !leg) return false;
  if (leg?.showProvDivs === true || leg?.hasMultipleProvDivs === true) return true;
  const blobs = [
    String(leg?.results || ""),
    String(leg?.headline || ""),
    String(j?.dividendsHtml || ""),
    String(j?.responseMessage || ""),
  ].join(" ");
  return /interim|provisional|\bprov\s*div/i.test(blobs);
}

/** Fill winner_name / place_names from TAB race API (cloth → starter name). */
export async function enrichHrResultNames(row) {
  if (!row || !row.resulted) return row;
  if (row.interim) return row;
  if (row.winner_name && row.place_names?.length && row._enriched) return row;
  const date = String(row.date || "").trim();
  const meet = String(row.meeting_code || "").trim().toLowerCase();
  const rno = Number(row.race_no || 0);
  if (!date || !meet || !(rno > 0)) return row;
  const apiUrl = `${baseUrl()}/api/racing/${date}/${meet}/${rno}`;
  if (enrichCache.has(apiUrl)) {
    Object.assign(row, enrichCache.get(apiUrl));
    return row;
  }
  const { status, text } = await httpGet(apiUrl);
  if (status !== 200 || !text) return row;
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return row;
  }
  const leg = j?.pool?.legs?.[0];
  if (tabPayloadIsInterim(j, leg)) {
    const patch = { interim: true, resulted: false, _enriched: true };
    enrichCache.set(apiUrl, patch);
    Object.assign(row, patch);
    log(`skip interim ${date}/${meet}/R${rno}`);
    return row;
  }
  const starters = Array.isArray(leg?.starters) ? leg.starters : [];
  const byNo = new Map();
  for (const s of starters) {
    const n = Number(s?.number || 0);
    const name = cleanTabHorseName(s?.name);
    if (n > 0 && name) byNo.set(n, name);
  }
  let cloths = [...(row.place_cloths || [])].map(Number).filter((n) => n > 0);
  if (!cloths.length) {
    const raw = String(leg?.results || row.raw || "");
    // Prefer "Results 5-15-8-10" style — drop leading non-result digits from tips
    const m = raw.match(/(\d{1,2})(?:\s*-\s*(\d{1,2})){1,5}/);
    if (m) {
      cloths = m[0].split(/\s*-\s*/).map(Number).filter((n) => n > 0);
    } else {
      cloths = (raw.match(/\d{1,2}/g) || []).map(Number).filter((n) => n > 0);
    }
  }
  if (!cloths.length) return row;
  // Never shift 2nd→1st if cloth#1 name missing (Marvin/Remi class bug)
  const placeNames = [];
  for (const c of cloths) {
    const nm = byNo.get(c);
    if (!nm) {
      log(`enrich missing cloth name ${date}/${meet}/R${rno} cloth=${c}`);
      return row;
    }
    placeNames.push(nm);
  }
  const patch = {
    place_cloths: cloths,
    winner_cloth: cloths[0] || row.winner_cloth,
    winner_name: placeNames[0] || row.winner_name || "",
    place_names: placeNames,
    interim: false,
    _enriched: true,
  };
  enrichCache.set(apiUrl, patch);
  Object.assign(row, patch);
  return row;
}

/** Parse race number from stone labels: "Bunbury R5", "R5", "Race 5". */
function parseRaceNoFromText(...parts) {
  for (const p of parts) {
    const s = String(p || "");
    let m = s.match(/\bR(?:ace)?\s*([0-9]{1,2})\b/i);
    if (m) {
      const n = Number(m[1]);
      if (n > 0 && n < 30) return n;
    }
    m = s.match(/\b([0-9]{1,2})(?:st|nd|rd|th)?\s*R(?:ace)?\b/i);
    if (m) {
      const n = Number(m[1]);
      if (n > 0 && n < 30) return n;
    }
  }
  return 0;
}

async function loadHighlightT1() {
  const urls = [
    process.env.HR_HIGHLIGHT_URL || "",
    `http://127.0.0.1:${process.env.PORT || 4961}/api/front/highlighthomePrivate?etid=10`,
    "http://127.0.0.1:4961/api/front/highlighthomePrivate?etid=10",
  ];
  for (const url of urls) {
    if (!url) continue;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ etid: 10 }),
        signal: AbortSignal.timeout(10000),
      });
      const outer = await res.json();
      let data = outer?.data;
      if (typeof data === "string") {
        const { decryptPayload } = await import("../../utils/crypto.js");
        const inner = decryptPayload(data);
        data = inner?.data ?? inner;
      }
      if (data && Array.isArray(data.t1)) return data.t1;
    } catch (e) {
      log(`highlight skip ${url}: ${e.message}`);
    }
  }
  return [];
}

export async function buildHrRaceIndex() {
  const rows = [];
  const t1 = await loadHighlightT1();
  for (const country of t1) {
    if (!country || typeof country !== "object") continue;
    const cname = normCname(country.cname);
    if (!ALLOWED.has(cname)) continue;
    for (const venue of country.children || []) {
      if (!venue || typeof venue !== "object") continue;
      const track = String(venue.ename || "").trim();
      if (!track) continue;
      for (const race of venue.children || []) {
        if (!race || typeof race !== "object") continue;
        const gmid = String(race.gmid || "").trim();
        if (!gmid || isCbtfGmid(gmid)) continue;
        let raceNo = 0;
        for (const key of ["race_no", "rno", "raceno", "raceNumber", "m"]) {
          const raw = race[key];
          if (raw == null || raw === "") continue;
          const n = Number(raw);
          if (n > 0) {
            raceNo = n;
            break;
          }
        }
        const ename = String(race.ename || "");
        if (!raceNo) raceNo = parseRaceNoFromText(ename, race.gname, race.name);
        rows.push({
          gmid,
          track,
          track_key: normTrack(track),
          cname,
          race_no: raceNo,
          stime: String(race.stime || race.mtime || ""),
          ename,
        });
      }
    }
  }
  log(`race index HR allowed n=${rows.length}`);
  return rows;
}

async function openHrEvents(index) {
  const byGmid = new Map(index.map((r) => [String(r.gmid), r]));
  const r = await query(
    `SELECT DISTINCT gmid::text AS gmid, event_name, nat
     FROM bets
     WHERE etid = $1
       AND status IN ('pending','matched')
       AND gmid IS NOT NULL AND gmid::text <> ''`,
    [ETID]
  );
  let recallRacingEventMeta = null;
  try {
    ({ recallRacingEventMeta } = await import("../oddsBridge.js"));
  } catch {
    /* ignore */
  }
  const out = [];
  const seen = new Set();
  for (const row of r.rows) {
    const gmid = String(row.gmid);
    if (seen.has(gmid) || isCbtfGmid(gmid)) continue;
    seen.add(gmid);
    const idx = byGmid.get(gmid) || {};
    let track = idx.track || "";
    let cname = idx.cname || "";
    let raceNo = idx.race_no || 0;
    let stime = idx.stime || "";
    const looksH2H = (s) => /\sv\s/i.test(String(s || ""));
    // Always pull meta for race_no (m) — track-only "Bunbury" caused R3/R5 misbind.
    const meta = recallRacingEventMeta?.(gmid);
    if (meta) {
      if ((!track || looksH2H(track)) && meta.ename && !looksH2H(meta.ename)) {
        track = String(meta.ename).trim();
      }
      if (meta.cname) cname = String(meta.cname).trim();
      if (!raceNo && meta.m != null && Number(meta.m) > 0) raceNo = Number(meta.m);
      if (!stime && meta.stime) stime = String(meta.stime);
      if (!raceNo) {
        raceNo = parseRaceNoFromText(meta.ename, meta.gname, meta.race_name, meta.mname);
      }
    }
    if (!track) {
      const en = String(row.event_name || "");
      if (!looksH2H(en)) {
        const m = en.match(/^(.+?)\s+R\d+/i);
        track = (m ? m[1] : en).trim();
      }
    }
    if (!raceNo) {
      raceNo = parseRaceNoFromText(row.event_name, idx.ename, track);
    }
    out.push({
      gmid,
      track,
      track_key: normTrack(track),
      cname: cname || "",
      race_no: raceNo || 0,
      stime,
      nats: [],
    });
  }
  // Attach nats from open bets
  for (const ev of out) {
    const nats = r.rows
      .filter((x) => String(x.gmid) === ev.gmid)
      .map((x) => String(x.nat || "").trim())
      .filter(Boolean);
    ev.nats = [...new Set(nats)];
  }
  return out;
}

async function marketsForGmid(gmid) {
  // Live board first; mem only (no disk) — stale disk runners fingerprint wrong TAB races.
  const board = await fetchGameBoard("game", String(ETID), String(gmid));
  const data = board?.body?.data;
  if (Array.isArray(data) && data.length) {
    storeSportBoard(gmid, ETID, data);
    return data;
  }
  const mem = getSportBoard(gmid, ETID, { allowDisk: false });
  return mem?.length ? mem : [];
}

/** Already-settled MATCH_ODDS winner on this gmid — place markets must agree. */
async function priorResultNat(gmid) {
  const r = await query(
    `SELECT result_nat FROM bets
     WHERE gmid = $1 AND etid = $2
       AND status IN ('won','lost')
       AND COALESCE(result_nat, '') <> ''
       AND upper(replace(COALESCE(mname,''),' ','_')) IN ('MATCH_ODDS','WIN')
     ORDER BY id DESC LIMIT 1`,
    [String(gmid), ETID]
  );
  const raw = String(r.rows[0]?.result_nat || "").trim();
  if (!raw) return "";
  // result_nat may be "Sir David" or comma list — take first
  return raw.split(",")[0].trim();
}

function winnerAgreesWithPrior(winner, prior, min = 0.8) {
  const w = stripRunnerLabel(winner);
  const p = stripRunnerLabel(prior);
  if (!w || !p) return true; // no prior → ok
  return tokenOverlap(w, p) >= min;
}

function clothOverlapScore(runners, placeCloths, winnerCloth) {
  if (!runners?.length) return 0;
  const clothSet = new Set(
    runners.map((r) => Number(r.cloth)).filter((n) => n > 0)
  );
  if (!clothSet.size) return 0;
  const places = (placeCloths || []).map(Number).filter((n) => n > 0);
  let hit = 0;
  for (const c of places) if (clothSet.has(c)) hit += 1;
  if (winnerCloth && clothSet.has(Number(winnerCloth))) hit += 0.5;
  // Need most placegetters present on this field
  if (places.length >= 2 && hit < 2) return 0;
  if (places.length === 1 && hit < 1) return 0;
  return hit / Math.max(places.length || 1, 1);
}

/** How many TAB place names land on this gmid's runners (best wrong-race detector). */
function fieldNameHitScore(row, runners) {
  if (!runners?.length) return { hits: 0, winnerNat: "", placeNats: [] };
  const names = [...(row.place_names || [])].filter(Boolean);
  if (!names.length && row.winner_name) names.push(row.winner_name);
  const placeNats = [];
  const seen = new Set();
  for (const name of names) {
    const nat = natForWinnerName(runners, name, 0.72);
    if (!nat) continue;
    const key = stripRunnerLabel(nat);
    if (seen.has(key)) continue;
    seen.add(key);
    placeNats.push(nat);
  }
  const winnerNat = placeNats[0] || "";
  return { hits: placeNats.length, winnerNat, placeNats };
}

/**
 * Resolve TAB result for an open HR event.
 * Safety order:
 *  1) race_no exact when known
 *  2) enrich + interim reject
 *  3) winner NAME must sit on this board
 *  4) field fingerprint: enough place names on this board (blocks Bunbury R3→R5)
 * Never cloth-only across same track.
 */
async function resolveTabHitForEvent(ev, results, runners) {
  if (!runners?.length) return null;
  const trackKey = ev.track_key || normTrack(ev.track);
  const wantRace = Number(ev.race_no || 0);

  let pool = results.filter((r) => r?.resulted && !r.interim);
  if (trackKey) {
    pool = pool.filter((r) => {
      const rt = r.track_key || normTrack(r.track);
      return (
        tokenOverlap(trackKey, rt) >= 0.72 ||
        trackKey.includes(rt) ||
        rt.includes(trackKey)
      );
    });
  } else if (wantRace > 0) {
    pool = pool.filter((r) => Number(r.race_no) === wantRace);
  } else {
    return null;
  }

  if (wantRace > 0) {
    pool = pool.filter((r) => Number(r.race_no) === wantRace);
  }

  // Cap enrichment fan-out
  const toEnrich = pool.slice(0, wantRace > 0 ? 4 : 16);
  for (const row of toEnrich) {
    await enrichHrResultNames(row);
  }

  const scored = [];
  for (const row of toEnrich) {
    if (!row.resulted || row.interim) continue;
    if (!row.winner_name || !row.place_names?.length) continue;
    const fp = fieldNameHitScore(row, runners);
    if (!fp.winnerNat || fp.hits < 1) continue;
    // Without race_no require ≥2 names on field (winner+place) — R3 names won't hit R5 board
    if (!(wantRace > 0) && fp.hits < 2) continue;
    let score = fp.hits * 1.0;
    if (wantRace > 0 && Number(row.race_no) === wantRace) score += 2.0;
    if (ev.cname && row.country && normCname(ev.cname) === normCname(row.country)) {
      score += 0.1;
    }
    scored.push({ row, ...fp, score });
  }
  scored.sort((a, b) => b.score - a.score || b.hits - a.hits);
  if (!scored.length) return null;

  const top = scored[0];
  if (scored.length > 1) {
    const second = scored[1];
    // Ambiguous different winners → wait (H4)
    if (
      stripRunnerLabel(top.winnerNat) !== stripRunnerLabel(second.winnerNat) &&
      top.hits - second.hits < (wantRace > 0 ? 1 : 2)
    ) {
      log(
        `ambiguous field gmid=${ev.gmid} R?=${wantRace || "?"} top=${top.winnerNat}(${top.hits}) vs ${second.winnerNat}(${second.hits})`
      );
      return null;
    }
  }

  // Final gate: when race_no known, must be that race; when not, need strong fingerprint
  if (wantRace > 0 && Number(top.row.race_no) !== wantRace) return null;
  if (!(wantRace > 0) && top.hits < 2) return null;

  return {
    ...top.row,
    _winner_nat: top.winnerNat,
    _place_nats: top.placeNats,
    _field_hits: top.hits,
  };
}

function bestResultForRace(race, results, runners) {
  // Kept for any external callers; prefer resolveTabHitForEvent in poller.
  const trackKey = race.track_key || normTrack(race.track);
  const wantRace = Number(race.race_no || 0);
  const candidates = [];
  for (const row of results) {
    if (!row?.resulted || row.interim) continue;
    if (!row.winner_name) continue;
    const rt = row.track_key || normTrack(row.track);
    if (trackKey) {
      const trackScore = tokenOverlap(trackKey, rt);
      if (trackScore < 0.72 && !trackKey.includes(rt) && !rt.includes(trackKey)) {
        continue;
      }
    }
    if (wantRace > 0 && Number(row.race_no) !== wantRace) continue;
    if (!(wantRace > 0)) continue; // sync path: no race_no → refuse (async resolver handles)
    const winnerNat = natForWinnerName(runners, row.winner_name, 0.72);
    if (!winnerNat) continue;
    candidates.push({ row, winnerNat, score: 1 });
  }
  if (candidates.length !== 1) return null;
  return { ...candidates[0].row, _winner_nat: candidates[0].winnerNat };
}

function placeNatsFromHit(hit, runners) {
  const names = [...(hit.place_names || [])].filter(Boolean);
  if (!names.length && hit.winner_name) names.push(hit.winner_name);
  const out = [];
  const seen = new Set();
  for (const name of names) {
    const nat = natForWinnerName(runners, name, 0.65);
    if (!nat) continue;
    const key = stripRunnerLabel(nat);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(nat);
  }
  // Cloth places (TAB often has cloth order only, no names)
  for (const cloth of hit.place_cloths || []) {
    const r = runners.find((x) => Number(x.cloth) === Number(cloth));
    if (!r) continue;
    const key = stripRunnerLabel(r.nat);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r.nat);
    if (out.length >= 4) break;
  }
  if (!out.length && hit._winner_nat) out.push(hit._winner_nat);
  return out;
}

export async function settleGmidWithWinner(
  gmid,
  winner,
  { placeNats = [], finishOrderNats = [], markets = null } = {}
) {
  const g = String(gmid || "").trim();
  const w = String(winner || "").trim();
  if (!g || !w || isCbtfGmid(g)) return 0;

  const prior = await priorResultNat(g);
  if (prior && !winnerAgreesWithPrior(w, prior)) {
    log(
      `BLOCK wrong winner gmid=${g} got=${JSON.stringify(w)} prior_mo=${JSON.stringify(prior)}`
    );
    return 0;
  }

  const places = placeNats.filter(Boolean);
  // If MO already settled, keep prior as canonical winner name
  const winCanon = prior && winnerAgreesWithPrior(w, prior) ? prior : w;
  if (
    places.length &&
    !winnerAgreesWithPrior(places[0], winCanon, 0.8)
  ) {
    log(
      `BLOCK places0!=winner gmid=${g} winner=${JSON.stringify(winCanon)} places0=${JSON.stringify(places[0])}`
    );
    return 0;
  }
  const finish = (finishOrderNats.length ? finishOrderNats : places.length ? places : [winCanon]).filter(
    Boolean
  );
  rememberRaceResult(g, winCanon, finish);

  let mkts = markets;
  if (!mkts) mkts = await marketsForGmid(g);

  const open = await query(
    `SELECT mid, sid, nat, mname, event_name
     FROM bets
     WHERE gmid = $1 AND etid = $2 AND status IN ('pending','matched')`,
    [g, ETID]
  );
  if (open.rows.length) {
    mkts = augmentMarketsFromOpenBets(mkts || [], open.rows);
  }

  if (!mkts?.length) {
    const n = await settleRacingBoardless(g, ETID, {
      winnerNat: winCanon,
      placeNats: places,
      finishOrderNats: finish,
    });
    if (n) log(`SETTLE boardless gmid=${g} winner=${JSON.stringify(winCanon)} bets=${n}`);
    return n;
  }

  let stamped = stampRacingWinners(mkts, { winnerNats: [winCanon] });
  if (places.length) stamped = stampPlaceFinishMarkets(stamped, places);
  if (finish.length) stamped = stampMatchBetMarkets(stamped, finish);
  storeSportBoard(g, ETID, stamped);
  let n = await processGamedataMarkets(stamped, { gmid: g, etid: ETID });

  const still = await query(
    `SELECT 1 FROM bets WHERE gmid = $1 AND etid = $2 AND status IN ('pending','matched') LIMIT 1`,
    [g, ETID]
  );
  if (still.rows.length) {
    n += await settleRacingBoardless(g, ETID, {
      winnerNat: winCanon,
      placeNats: places,
      finishOrderNats: finish,
    });
  }
  if (n) log(`SETTLE gmid=${g} winner=${JSON.stringify(winCanon)} bets=${n}`);
  return n;
}

/** Find TAB race whose enriched winner matches prior MO result_nat. */
async function matchByPriorWinner(prior, results) {
  const want = stripRunnerLabel(prior);
  if (!want) return null;
  let tried = 0;
  let best = null;
  const ordered = [...results].sort((a, b) => {
    const ac = a.country === "GB" || a.country === "IE" ? 0 : 1;
    const bc = b.country === "GB" || b.country === "IE" ? 0 : 1;
    return ac - bc;
  });
  for (const row of ordered) {
    if (!row?.resulted || row.interim || !row.place_cloths?.length) continue;
    if (/closed|abandon/i.test(row.raw || "") || /closed/i.test(row.winner_name || ""))
      continue;
    if (tried >= 120) break;
    tried += 1;
    await enrichHrResultNames(row);
    if (row.interim || !row.resulted || !row.winner_name) continue;
    const score = tokenOverlap(row.winner_name, want);
    if (score < 0.9) continue;
    if (!best || score > best.score) {
      best = { row, score };
    }
    if (score >= 0.99) break;
  }
  if (!best) return null;
  // Ambiguous second near-match with different race → skip
  return {
    ...best.row,
    _winner_nat: prior,
    place_names: best.row.place_names?.length
      ? best.row.place_names
      : [prior],
  };
}

export async function pollHrTabtouchOnce() {
  const results = await fetchHrResults();
  const index = await buildHrRaceIndex();
  const openEvents = await openHrEvents(index);
  let settled = 0;
  let matched = 0;
  let unmatched = 0;

  for (const ev of openEvents) {
    const prior = await priorResultNat(ev.gmid);

    // Cached result only if it still agrees with settled MO
    const cached = recallRaceResult(ev.gmid);
    if (cached?.winner && (!prior || winnerAgreesWithPrior(cached.winner, prior))) {
      matched += 1;
      const n = await settleGmidWithWinner(ev.gmid, prior || cached.winner, {
        placeNats: cached.places,
        finishOrderNats: cached.places,
      });
      settled += n;
      continue;
    }

    const markets = await marketsForGmid(ev.gmid);
    let runners = runnersFromMarkets(markets);
    if (!runners.length && ev.nats?.length) {
      runners = ev.nats.map((nat) => ({
        nat,
        name: stripRunnerLabel(nat),
        cloth: Number(String(nat).match(/^(\d+)/)?.[1] || 0) || null,
        sid: 0,
      }));
    }

    let hit = null;

    // If MO already settled, ONLY rematch that winner via TAB names — never cloth-guess.
    if (prior) {
      hit = await matchByPriorWinner(prior, results);
      if (hit?.interim || (hit && hit.resulted === false)) hit = null;
    } else {
      hit = await resolveTabHitForEvent(ev, results, runners);
    }

    if (!hit?._winner_nat) {
      unmatched += 1;
      continue;
    }
    matched += 1;

    if (prior && !winnerAgreesWithPrior(hit._winner_nat, prior)) {
      log(
        `skip mismatch gmid=${ev.gmid} hit=${hit._winner_nat} prior=${prior}`
      );
      unmatched += 1;
      matched -= 1;
      continue;
    }

    // Prefer resolver's board-mapped places; else map TAB names (never cloth-only invent)
    let places = Array.isArray(hit._place_nats) && hit._place_nats.length
      ? hit._place_nats
      : [];
    if (!places.length && hit.place_names?.length) {
      places = hit.place_names
        .map((n) => natForWinnerName(runners, n, 0.72) || null)
        .filter(Boolean);
    }
    if (!places.length) {
      log(`skip no board places gmid=${ev.gmid} tabWin=${hit.winner_name}`);
      unmatched += 1;
      matched -= 1;
      continue;
    }
    // Winner must be places[0]
    if (stripRunnerLabel(places[0]) !== stripRunnerLabel(hit._winner_nat)) {
      places = [
        hit._winner_nat,
        ...places.filter(
          (p) => stripRunnerLabel(p) !== stripRunnerLabel(hit._winner_nat)
        ),
      ];
    }
    if (prior && places.length && !winnerAgreesWithPrior(places[0], prior)) {
      log(
        `skip bad places gmid=${ev.gmid} places0=${places[0]} prior=${prior}`
      );
      unmatched += 1;
      matched -= 1;
      continue;
    }

    // Without race_no, require ≥2 field name hits (already enforced in resolver; re-check)
    if (!(ev.race_no > 0) && (hit._field_hits || places.length) < 2) {
      log(`skip weak fingerprint gmid=${ev.gmid} hits=${hit._field_hits || places.length}`);
      unmatched += 1;
      matched -= 1;
      continue;
    }

    log(
      `MATCH gmid=${ev.gmid} track=${ev.track_key} R${ev.race_no || hit.race_no || "?"} winner=${JSON.stringify(hit._winner_nat)} places=${places.slice(0, 3).join("|")} hits=${hit._field_hits || places.length}`
    );

    const n = await settleGmidWithWinner(ev.gmid, prior || hit._winner_nat, {
      placeNats: places,
      finishOrderNats: places,
      markets,
    });
    settled += n;
  }

  const summary = {
    results: results.length,
    open_events: openEvents.length,
    matched,
    unmatched,
    settled,
  };
  log(`poll_once ${JSON.stringify(summary)}`);
  return summary;
}
