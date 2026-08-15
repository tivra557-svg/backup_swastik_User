/**
 * Greyhound (etid=65) auto-settle:
 *  - GB → ATR (greyhounds.attheraces.com) public results
 *  - AU/NZ → TABtouch Dogs hub (never Races/Trots)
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
  runnersFromMarkets,
  stampRacingWinners,
  stripRunnerLabel,
  tokenOverlap,
  augmentMarketsFromOpenBets,
  rememberRaceResult,
  recallRaceResult,
  settleRacingBoardless,
} from "./racingSettle.js";

const ETID = 65;
const UA =
  process.env.TABTOUCH_UA ||
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function log(msg) {
  console.log(`[racing-gh] ${msg}`);
}

function tabBase() {
  return (process.env.TABTOUCH_BASE || "https://www.tabtouch.com.au").replace(
    /\/$/,
    ""
  );
}

function atrBase() {
  return (
    process.env.ATR_GH_BASE || "https://greyhounds.attheraces.com"
  ).replace(/\/$/, "");
}

function normTrack(name) {
  let s = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/-/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const aliases = {
    "shelbourne park": "shelbourne",
    "central park": "central park",
  };
  return aliases[s] || s;
}

function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

async function httpGet(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-GB,en;q=0.9",
      },
    });
    return { status: res.status, text: await res.text() };
  } catch (e) {
    log(`http fail ${url}: ${e.message}`);
    return { status: 0, text: "" };
  } finally {
    clearTimeout(t);
  }
}

async function loadHighlightT1() {
  const urls = [
    process.env.GH_HIGHLIGHT_URL || "",
    `http://127.0.0.1:${process.env.PORT || 4961}/api/front/highlighthomePrivate?etid=65`,
  ];
  for (const url of urls) {
    if (!url) continue;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ etid: 65 }),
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
      log(`highlight skip: ${e.message}`);
    }
  }
  return [];
}

function flattenGhIndex(t1) {
  const rows = [];
  for (const country of t1 || []) {
    if (!country || typeof country !== "object") continue;
    const cname = String(country.cname || "").trim().toUpperCase();
    for (const venue of country.children || []) {
      if (!venue || typeof venue !== "object") continue;
      const track = String(venue.ename || "").trim();
      for (const race of venue.children || []) {
        if (!race || typeof race !== "object") continue;
        const gmid = String(race.gmid || "").trim();
        if (!gmid) continue;
        rows.push({
          gmid,
          track,
          track_key: normTrack(track),
          cname,
          race_no: Number(race.race_no || race.rno || race.m || 0) || 0,
          ename: String(race.ename || ""),
          stime: String(race.stime || ""),
        });
      }
    }
  }
  return rows;
}

async function openGhEvents(index) {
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
  const looksH2H = (s) => /\sv\s/i.test(String(s || ""));
  const parseRaceNo = (...parts) => {
    for (const p of parts) {
      const s = String(p || "");
      let m = s.match(/\bR(?:ace)?\s*([0-9]{1,2})\b/i);
      if (m) {
        const n = Number(m[1]);
        if (n > 0 && n < 30) return n;
      }
    }
    return 0;
  };
  const out = [];
  const seen = new Set();
  for (const row of r.rows) {
    const gmid = String(row.gmid);
    if (seen.has(gmid)) continue;
    seen.add(gmid);
    const idx = byGmid.get(gmid) || {};
    let track = idx.track || "";
    let cname = String(idx.cname || "").toUpperCase();
    let raceNo = idx.race_no || 0;
    const meta = recallRacingEventMeta?.(gmid);
    if (meta) {
      if ((!track || looksH2H(track)) && meta.ename && !looksH2H(meta.ename)) {
        track = String(meta.ename).trim();
      }
      if (meta.cname) cname = String(meta.cname).trim().toUpperCase();
      if (!raceNo && meta.m != null && Number(meta.m) > 0) raceNo = Number(meta.m);
      if (!raceNo) raceNo = parseRaceNo(meta.ename, meta.mname, meta.gname);
    }
    if (!track) {
      const en = String(row.event_name || "");
      if (!looksH2H(en)) track = en.replace(/\s+R\d+.*$/i, "").trim() || en;
    }
    if (!raceNo) raceNo = parseRaceNo(row.event_name, idx.ename, track);
    let evDate = "";
    const st = String(idx.stime || meta?.stime || "");
    const dm = st.match(/(\d{4}-\d{2}-\d{2})/);
    if (dm) evDate = dm[1];
    out.push({
      gmid,
      track,
      track_key: normTrack(track),
      cname,
      race_no: raceNo || 0,
      date: evDate,
      nats: r.rows
        .filter((x) => String(x.gmid) === gmid)
        .map((x) => String(x.nat || "").trim())
        .filter(Boolean),
    });
  }
  return out;
}

async function marketsForGmid(gmid) {
  const board = await fetchGameBoard("game", String(ETID), String(gmid));
  const data = board?.body?.data;
  if (Array.isArray(data) && data.length) {
    storeSportBoard(gmid, ETID, data);
    return data;
  }
  const mem = getSportBoard(gmid, ETID, { allowDisk: false });
  return mem?.length ? mem : [];
}

/** TABtouch Dogs hub — AU/NZ only. */
async function fetchTabDogsResults() {
  const days = [];
  const now = new Date();
  for (let i = 0; i < 3; i++) {
    days.push(ymd(new Date(now.getTime() - i * 86400000)));
  }
  const out = [];
  for (const day of days) {
    const url = `${tabBase()}/racing/hub?date=${day}&code=Dogs`;
    const { status, text } = await httpGet(url);
    if (status !== 200 || !text) continue;
    const rows = text.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    for (const tr of rows) {
      const meets = [...tr.matchAll(/class="meeting[^"]*"[^>]*>([^<]+)<\/a>/gi)].map(
        (x) => x[1]
      );
      if (meets.length < 2) continue;
      const label = String(meets[1] || "").trim();
      let track = label;
      let country = "AU";
      const cm = label.match(/^(.*?)\s*-\s*([A-Za-z]{2,3})\s*$/);
      if (cm) {
        track = cm[1].trim();
        const code = cm[2].toUpperCase();
        if (code === "NZ" || code === "NZL") country = "NZ";
        else if (code === "AUS" || code === "AU") country = "AU";
        else continue; // skip non AU/NZ
      }
      const linkRe =
        /href="(\/racing\/(\d{4}-\d{2}-\d{2})\/([a-z0-9]+)\/(\d+))"\s+class="([^"]*)"[^>]*>([^<]*)<\/a>/gi;
      let lm;
      while ((lm = linkRe.exec(tr))) {
        const aclass = String(lm[5] || "").toLowerCase();
        const raw = String(lm[6] || "").trim();
        if (/interim|provisional|\bprov\b/i.test(aclass) || /interim|provisional/i.test(raw)) {
          continue;
        }
        const cloths = raw.match(/^(\d{1,2})(?:-(\d{1,2})){0,5}$/);
        if (!cloths && !/[a-zA-Z]/.test(raw)) continue;
        const parts = cloths
          ? raw.split("-").map((x) => Number(x)).filter((n) => n > 0)
          : [];
        out.push({
          source: "tab-dogs",
          date: lm[2] || day,
          track,
          track_key: normTrack(track),
          country,
          meeting_code: String(lm[3] || "").toLowerCase(),
          race_no: Number(lm[4]) || 0,
          winner_cloth: parts[0] || null,
          winner_name: cloths ? "" : stripRunnerLabel(raw),
          place_cloths: parts,
          place_names: [],
          resulted: true,
          interim: false,
        });
      }
    }
    log(`dogs hub date=${day} n=${out.filter((r) => r.date === day).length}`);
  }
  return out;
}

/**
 * ATR GB results — parse embedded JSON (&quot;-escaped) + optional detail pages.
 */
async function fetchAtrGbResults(preferTracks = []) {
  const url = `${atrBase()}/results`;
  const { status, text } = await httpGet(url);
  if (status !== 200 || !text) {
    log(`atr results miss status=${status}`);
    return [];
  }
  const out = [];
  const seen = new Set();

  function pushRow(row) {
    if (!row?.winner_name && !row?.winner_cloth) return;
    const key = `${row.track_key}|${row.winner_name}|${row.winner_cloth}|${(row.place_names || []).join(",")}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(row);
  }

  function parseDecoded(decoded) {
    const chunks = decoded.split(/"courseName":"/);
    for (const chunk of chunks.slice(1)) {
      const end = chunk.indexOf('"');
      if (end < 1) continue;
      const course = chunk.slice(0, end).trim();
      if (!course || course.length > 60) continue;
      const window = chunk.slice(0, 12000);
      const runners = [];
      const re = /"position":(\d+),"trap":(\d+),"name":"([^"]+)"/g;
      let m;
      while ((m = re.exec(window))) {
        runners.push({
          position: Number(m[1]),
          trap: Number(m[2]),
          name: stripRunnerLabel(m[3]),
        });
      }
      if (!runners.length) continue;
      runners.sort((a, b) => a.position - b.position);
      const win = runners.find((r) => r.position === 1) || runners[0];
      pushRow({
        source: "atr",
        track: course,
        track_key: normTrack(course),
        country: "GB",
        winner_name: win.name,
        winner_cloth: win.trap || null,
        place_cloths: runners.map((r) => r.trap).filter((n) => n > 0),
        place_names: runners.map((r) => r.name).filter(Boolean),
        resulted: true,
        race_no: 0,
      });
    }
  }

  const decoded = text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
  parseDecoded(decoded);
  // Also raw (sometimes already unescaped in SSR)
  if (!out.length) parseDecoded(text);

  // Detail pages for preferred tracks (listing may omit finished race bodies)
  const prefer = new Set(
    [...(preferTracks || [])].map((t) => normTrack(t)).filter(Boolean)
  );
  const linkRe =
    /\/result\/GB\/([a-z0-9-]+)\/(\d{1,2}-[A-Za-z]+-\d{4})\/(\d+)/gi;
  const links = [];
  let lm;
  while ((lm = linkRe.exec(text))) {
    const trackKey = normTrack(String(lm[1] || "").replace(/-/g, " "));
    if (prefer.size && ![...prefer].some((p) => tokenOverlap(p, trackKey) >= 0.72)) {
      continue;
    }
    links.push({
      path: lm[0],
      track: String(lm[1] || "").replace(/-/g, " "),
      track_key: trackKey,
    });
    if (links.length >= 40) break;
  }

  for (const link of links) {
    if (out.some((r) => r.track_key === link.track_key && r.place_names?.length)) {
      continue;
    }
    const { status: st, text: body } = await httpGet(`${atrBase()}${link.path}`);
    if (st !== 200 || !body) continue;
    const dec = body.replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    const runners = [];
    const re = /"position":(\d+),"trap":(\d+),"name":"([^"]+)"/g;
    let m;
    while ((m = re.exec(dec))) {
      runners.push({
        position: Number(m[1]),
        trap: Number(m[2]),
        name: stripRunnerLabel(m[3]),
      });
    }
    if (!runners.length) continue;
    runners.sort((a, b) => a.position - b.position);
    const win = runners.find((r) => r.position === 1) || runners[0];
    pushRow({
      source: "atr",
      track: link.track,
      track_key: link.track_key,
      country: "GB",
      winner_name: win.name,
      winner_cloth: win.trap || null,
      place_cloths: runners.map((r) => r.trap).filter((n) => n > 0),
      place_names: runners.map((r) => r.name).filter(Boolean),
      resulted: true,
      race_no: 0,
    });
  }

  log(`atr results n=${out.length}`);
  return out;
}

async function fetchGbgbOfficial() {
  const url = "https://api.gbgb.org.uk/api/results?itemsPerPage=1000&page=1";
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      log(`gbgb http ${res.status}`);
      return [];
    }
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];
    const out = [];
    for (const it of items) {
      if (Number(it?.resultPosition) !== 1) continue;
      const dog = String(it.dogName || "").trim();
      const track = String(it.trackName || "").trim();
      if (!dog || !track) continue;
      const rd = String(it.raceDate || "");
      const m = rd.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      const ymd = m
        ? `${m[3]}-${String(m[2]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`
        : "";
      out.push({
        source: "gbgb",
        country: "GB",
        track,
        track_key: normTrack(track),
        date: ymd,
        race_no: Number(it.raceNumber || 0) || 0,
        winner_name: stripRunnerLabel(dog),
        winner_cloth: Number(it.trapNumber) || null,
        place_names: [stripRunnerLabel(dog)],
        resulted: true,
        interim: false,
      });
    }
    log(`gbgb official winners=${out.length}`);
    return out;
  } catch (e) {
    log(`gbgb fail: ${e.message}`);
    return [];
  }
}

const IGB_TRACKS = {
  "shelbourne park": "SPK",
  shelbourne: "SPK",
  limerick: "LMK",
  waterford: "WFD",
  kilkenny: "KKY",
  tralee: "TRL",
  galway: "GLY",
  dundalk: "DLK",
  "curraheen park": "CRK",
  curraheen: "CRK",
  "drumbo park": "DBP",
  clonmel: "CML",
  youghal: "YGL",
  mullingar: "MGR",
  newbridge: "NWB",
  thurles: "THR",
  "thurles park": "THR",
};

function igbCode(track) {
  const k = normTrack(track);
  if (IGB_TRACKS[k]) return IGB_TRACKS[k];
  for (const [name, code] of Object.entries(IGB_TRACKS)) {
    if (k.includes(name) || name.includes(k)) return code;
  }
  return "";
}

function parseIgbHtml(html, track) {
  const out = [];
  const parts = String(html || "").split(/<a name="race(\d+)"><\/a>/i);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const raceNo = Number(parts[i]) || 0;
    const body = parts[i + 1] || "";
    const m = body.match(
      />\s*1\.\s*<\/td>\s*<td[^>]*>[\s\S]*?alt="Trap\s+(\d+)"[\s\S]*?greyhound-details\/\?gid=[^"]+">([^<]+)<\/a>/i
    );
    if (!m) continue;
    const dog = stripRunnerLabel(m[2]);
    if (!dog) continue;
    out.push({
      source: "igb",
      country: "IE",
      track,
      track_key: normTrack(track),
      race_no: raceNo,
      winner_name: dog,
      winner_cloth: Number(m[1]) || null,
      place_names: [dog],
      resulted: true,
      interim: false,
    });
  }
  return out;
}

async function fetchIgbForTracks(tracks) {
  const out = [];
  const seen = new Set();
  const now = new Date();
  for (const track of tracks || []) {
    const code = igbCode(track);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    for (let i = 0; i < 3; i++) {
      const d = new Date(now.getTime() - i * 86400000);
      const slug = d.toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Europe/Dublin",
      }).replace(/ /g, "-");
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const url = `https://www.grireland.ie/results/view-results/?track=${code}&date=${slug}`;
      const { status, text } = await httpGet(url);
      if (status !== 200 || !text.includes("igb-tbl")) continue;
      const rows = parseIgbHtml(text, track);
      for (const row of rows) row.date = ymd;
      log(`igb ${code} ${slug} n=${rows.length}`);
      out.push(...rows);
    }
  }
  return out;
}

const enrichCache = new Map();

function tabPayloadIsInterim(j, leg) {
  if (!j && !leg) return false;
  if (leg?.showProvDivs === true || leg?.hasMultipleProvDivs === true) return true;
  const blobs = [
    String(leg?.results || ""),
    String(leg?.headline || ""),
    String(j?.dividendsHtml || ""),
  ].join(" ");
  return /interim|provisional|\bprov\s*div/i.test(blobs);
}

/** Enrich TAB Dogs row — official 1st name required before settle. */
async function enrichTabDogsResult(row) {
  if (!row || row.source !== "tab-dogs" || !row.resulted) return row;
  if (row.interim) return row;
  if (row.winner_name && row.place_names?.length && row._enriched) return row;
  const date = String(row.date || "").trim();
  const meet = String(row.meeting_code || "").trim().toLowerCase();
  const rno = Number(row.race_no || 0);
  if (!date || !meet || !(rno > 0)) return row;
  const apiUrl = `${tabBase()}/api/racing/${date}/${meet}/${rno}`;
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
    const name = stripRunnerLabel(
      String(s?.name || "")
        .replace(/\s*\([^)]*\)\s*/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    );
    if (n > 0 && name) byNo.set(n, name);
  }
  let cloths = [...(row.place_cloths || [])].map(Number).filter((n) => n > 0);
  if (!cloths.length) {
    const raw = String(leg?.results || "");
    const m = raw.match(/(\d{1,2})(?:\s*-\s*(\d{1,2})){1,5}/);
    if (m) cloths = m[0].split(/\s*-\s*/).map(Number).filter((n) => n > 0);
  }
  if (!cloths.length) return row;
  // CRITICAL: map EVERY cloth; if 1st cloth has no name → do not shift to 2nd
  const placeNames = [];
  for (const c of cloths) {
    const nm = byNo.get(c);
    if (!nm) {
      log(`enrich missing cloth name ${date}/${meet}/R${rno} cloth=${c}`);
      return row; // refuse partial enrich (would promote 2nd→1st)
    }
    placeNames.push(nm);
  }
  const patch = {
    place_cloths: cloths,
    winner_cloth: cloths[0],
    winner_name: placeNames[0],
    place_names: placeNames,
    interim: false,
    _enriched: true,
  };
  enrichCache.set(apiUrl, patch);
  Object.assign(row, patch);
  return row;
}

/**
 * Resolve GH result — official scrape 1st ONLY on this board.
 * Never promote 2nd/3rd. Skip (leave open) if unsure — never void.
 */
async function resolveGhHit(ev, results, runners) {
  if (!runners?.length) return null;
  const trackKey = ev.track_key || normTrack(ev.track);
  const wantRace = Number(ev.race_no || 0);

  let pool = (results || []).filter((r) => r?.resulted && !r.interim);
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
  const wantDate = String(ev.date || "").slice(0, 10);
  if (wantDate) {
    const dated = pool.filter((r) => !r.date || String(r.date).slice(0, 10) === wantDate);
    if (dated.length) pool = dated;
    else pool = []; // official other-day result must not settle this race
  }
  if (wantRace > 0) {
    pool = pool.filter((r) => Number(r.race_no) === wantRace);
  }

  const toEnrich = pool.slice(0, wantRace > 0 ? 4 : 16);
  for (const row of toEnrich) {
    if (row.source === "tab-dogs") await enrichTabDogsResult(row);
  }

  const scored = [];
  for (const row of toEnrich) {
    if (!row.resulted || row.interim) continue;
    // Official 1st name required (ATR already has place_names[0]=pos1)
    const firstName = String(row.winner_name || row.place_names?.[0] || "").trim();
    if (!firstName) continue;
    // 1st MUST sit on this board — never fall back to 2nd/3rd on field
    const winnerNat = natForWinnerName(runners, firstName, 0.72);
    if (!winnerNat) continue;

    // Extra: winner cloth agree when both known
    if (row.winner_cloth && runners.some((r) => Number(r.cloth) > 0)) {
      const byCloth = runners.find(
        (r) => Number(r.cloth) === Number(row.winner_cloth)
      );
      if (
        byCloth &&
        stripRunnerLabel(byCloth.nat) !== stripRunnerLabel(winnerNat)
      ) {
        log(
          `skip cloth/name clash R${row.race_no} cloth=${row.winner_cloth} name=${firstName}`
        );
        continue;
      }
    }

    // Fingerprint: how many place names land on board (helps no-race_no)
    let hits = 0;
    const placeNats = [];
    const names = row.place_names?.length
      ? row.place_names
      : [firstName];
    for (const nm of names) {
      const nat = natForWinnerName(runners, nm, 0.72);
      if (!nat) continue;
      hits += 1;
      placeNats.push(nat);
    }
    if (!(wantRace > 0) && hits < 2) continue;

    let score = hits + (wantRace > 0 ? 2 : 0);
    scored.push({
      row,
      winnerNat,
      placeNats: placeNats.length ? placeNats : [winnerNat],
      hits,
      score,
    });
  }
  scored.sort((a, b) => b.score - a.score || b.hits - a.hits);
  if (!scored.length) return null;
  const top = scored[0];
  if (scored.length > 1) {
    const second = scored[1];
    if (
      stripRunnerLabel(top.winnerNat) !== stripRunnerLabel(second.winnerNat) &&
      top.hits - second.hits < (wantRace > 0 ? 1 : 2)
    ) {
      log(
        `ambiguous GH gmid=${ev.gmid} top=${top.winnerNat}(${top.hits}) vs ${second.winnerNat}(${second.hits})`
      );
      return null;
    }
  }
  if (!(wantRace > 0) && top.hits < 2) return null;
  return top;
}

function matchResult(ev, results, runners) {
  // Sync fallback — prefer resolveGhHit in poller.
  const wantRace = Number(ev.race_no || 0);
  if (!(wantRace > 0)) return null;
  for (const row of results || []) {
    if (!row?.resulted || row.interim) continue;
    if (Number(row.race_no) !== wantRace) continue;
    const rt = row.track_key || normTrack(row.track);
    if (ev.track_key) {
      const ts = tokenOverlap(ev.track_key, rt);
      if (ts < 0.72 && !ev.track_key.includes(rt) && !rt.includes(ev.track_key)) {
        continue;
      }
    }
    const first = row.winner_name || row.place_names?.[0];
    if (!first) continue;
    const winnerNat = natForWinnerName(runners, first, 0.72);
    if (!winnerNat) continue;
    return { row, winnerNat };
  }
  return null;
}

async function settleGh(gmid, winnerNat, markets, placeNats = []) {
  if (!gmid || !winnerNat) return 0;
  const places = (placeNats || []).filter(Boolean);
  rememberRaceResult(gmid, winnerNat, places.length ? places : [winnerNat]);

  let mkts = markets;
  if (!mkts?.length) mkts = await marketsForGmid(gmid);
  const open = await query(
    `SELECT mid, sid, nat, mname, event_name
     FROM bets
     WHERE gmid = $1 AND etid = $2 AND status IN ('pending','matched')`,
    [gmid, ETID]
  );
  if (open.rows.length) mkts = augmentMarketsFromOpenBets(mkts || [], open.rows);

  if (!mkts?.length) {
    const n = await settleRacingBoardless(gmid, ETID, {
      winnerNat,
      placeNats: places,
      finishOrderNats: places,
    });
    if (n) log(`SETTLE boardless gmid=${gmid} winner=${JSON.stringify(winnerNat)} bets=${n}`);
    return n;
  }

  const stamped = stampRacingWinners(mkts, { winnerNats: [winnerNat] });
  storeSportBoard(gmid, ETID, stamped);
  let n = await processGamedataMarkets(stamped, { gmid, etid: ETID });
  const still = await query(
    `SELECT 1 FROM bets WHERE gmid = $1 AND etid = $2 AND status IN ('pending','matched') LIMIT 1`,
    [gmid, ETID]
  );
  if (still.rows.length) {
    n += await settleRacingBoardless(gmid, ETID, {
      winnerNat,
      placeNats: places,
      finishOrderNats: places,
    });
  }
  if (n) {
    try {
      const { persistMarketResultNat } = await import("../statement.js");
      const mids = await query(
        `SELECT DISTINCT mid, mname FROM bets WHERE gmid = $1 AND etid = $2`,
        [gmid, ETID]
      );
      for (const r of mids.rows || []) {
        const mn = String(r.mname || "").toUpperCase();
        const nats =
          /PLACE|TO BE PLACED/.test(mn) && places.length
            ? places
            : [winnerNat];
        await persistMarketResultNat(gmid, r.mid, nats);
      }
    } catch (e) {
      log(`persist winner gmid=${gmid}: ${e && e.message}`);
    }
    log(`SETTLE gmid=${gmid} winner=${JSON.stringify(winnerNat)} bets=${n}`);
  }
  return n;
}

function isIeEvent(ev) {
  const c = String(ev.cname || "").toUpperCase();
  if (c === "IE" || c === "IRE" || c === "IRL") return true;
  const t = ev.track_key || "";
  return /\b(shelbourne|limerick|tralee|kilkenny|waterford|curraheen|drumbo|youghal|mullingar|dundalk|clonmel|galway|newbridge|thurles|lifford|longford|enniscorthy)\b/.test(
    t
  );
}

function isGbEvent(ev) {
  if (isIeEvent(ev)) return false;
  const c = String(ev.cname || "").toUpperCase();
  if (c === "GB" || c === "UK" || c === "ENG") return true;
  if (c === "AU" || c === "NZ" || c === "AUS") return false;
  const t = ev.track_key || "";
  return /\b(romford|monmore|sheffield|nottingham|towcester|perry|henlow|yarmouth|sunderland|harlow|kinsley|doncaster|crayford|hove|newcastle|oxford|swindon|pelaw|suffolk|dunstall|central park)\b/.test(
    t
  );
}

export async function pollGreyhoundOnce() {
  const t1 = await loadHighlightT1();
  const index = flattenGhIndex(t1);
  const openEvents = await openGhEvents(index);
  const gbEvents = openEvents.filter(isGbEvent);
  const ieEvents = openEvents.filter(isIeEvent);
  const auNzEvents = openEvents.filter((e) => e.cname && !isGbEvent(e) && !isIeEvent(e));
  const unknown = openEvents.filter(
    (e) => !isGbEvent(e) && !isIeEvent(e) && !auNzEvents.includes(e)
  );

  let settled = 0;
  let matched = 0;
  const settledGmids = new Set();

  async function tryList(events, results) {
    for (const ev of events) {
      if (settledGmids.has(ev.gmid)) continue;

      const cached = recallRaceResult(ev.gmid);
      if (cached?.winner) {
        matched += 1;
        const n = await settleGh(ev.gmid, cached.winner, null, cached.places);
        settled += n;
        if (n > 0) settledGmids.add(ev.gmid);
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
      // Prefer sno trap when board present but cloth null (already in clothFromSection)
      if (markets?.length && runners.length) {
        const refreshed = runnersFromMarkets(markets);
        if (refreshed.some((r) => r.cloth)) runners = refreshed;
      }

      const hit = await resolveGhHit(ev, results, runners);
      if (!hit?.winnerNat) continue;
      matched += 1;
      const places = hit.placeNats?.length ? hit.placeNats : [hit.winnerNat];
      // Guard: places[0] must be official 1st
      if (
        places.length &&
        stripRunnerLabel(places[0]) !== stripRunnerLabel(hit.winnerNat)
      ) {
        log(
          `skip places0!=1st gmid=${ev.gmid} 1st=${hit.winnerNat} p0=${places[0]}`
        );
        continue;
      }
      log(
        `MATCH gmid=${ev.gmid} track=${ev.track_key} R${ev.race_no || hit.row?.race_no || "?"} winner=${JSON.stringify(hit.winnerNat)} hits=${hit.hits || 1}`
      );
      const n = await settleGh(ev.gmid, hit.winnerNat, markets, places);
      settled += n;
      if (n > 0) settledGmids.add(ev.gmid);
    }
  }

  if (auNzEvents.length || unknown.length) {
    const dogs = await fetchTabDogsResults();
    await tryList([...auNzEvents, ...unknown], dogs);
  }

  if (gbEvents.length || unknown.length) {
    const prefer = [...gbEvents, ...unknown].map((e) => e.track_key).filter(Boolean);
    const atr = await fetchAtrGbResults(prefer);
    const gbgb = await fetchGbgbOfficial();
    await tryList([...gbEvents, ...unknown], [...atr, ...gbgb]);
  }

  if (ieEvents.length) {
    const igb = await fetchIgbForTracks(ieEvents.map((e) => e.track || e.track_key));
    await tryList(ieEvents, igb);
  }

  const summary = {
    open_events: openEvents.length,
    gb: gbEvents.length,
    ie: ieEvents.length,
    au_nz: auNzEvents.length,
    unknown: unknown.length,
    matched,
    settled,
  };
  log(`poll_once ${JSON.stringify(summary)}`);
  return summary;
}
