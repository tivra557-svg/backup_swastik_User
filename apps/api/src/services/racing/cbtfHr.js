/**
 * CBTF India Horse Racing add-on — Mama MERN (Node only).
 * Reads JSON written by the existing CBTF data poller under CBTF_DATA_DIR,
 * merges "IN with Places" into Horse highlight, serves stone-shaped gamedata.
 * Does NOT mutate stone US/GB/ZA/IE/FR/AU rows. Only IN (cid 91003801).
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { apiResponse } from "../../utils/crypto.js";
import { query } from "../../db/pool.js";

const IN_CID = 91003801;
const IN_LABEL = "IN with Places";
const SYNTHETIC_CID_MIN = 91003800;
const SYNTHETIC_CID_MAX = 91003899;
const JS_SAFE_MAX = Number.MAX_SAFE_INTEGER;
const PRIORITY_TTL_SEC = 90;

function log(msg) {
  console.log(`[racing-cbtf] ${msg}`);
}

function cbtfEnabled() {
  return String(process.env.CBTF_HR || "1").trim() !== "0";
}

function dataDir() {
  return process.env.CBTF_DATA_DIR || "/var/www/Swastik/cbtf_api";
}

function readJson(fp) {
  try {
    if (!fs.existsSync(fp)) return null;
    return JSON.parse(fs.readFileSync(fp, "utf8"));
  } catch (e) {
    log(`read fail ${fp}: ${e.message}`);
    return null;
  }
}

export function loadScheduleCatalog() {
  return readJson(path.join(dataDir(), "hr_schedule_catalog.json")) || {
    countries: [],
    races: [],
  };
}

/** Unwrap poller envelope `{ races: { [gmid]: row } }` → flat gmid map. */
export function loadRaceDetails() {
  const raw = readJson(path.join(dataDir(), "hr_race_details.json")) || {};
  if (raw && typeof raw === "object" && raw.races && typeof raw.races === "object") {
    return raw.races;
  }
  return raw && typeof raw === "object" ? raw : {};
}

function scheduleRacesFlat(sched) {
  const s = sched || loadScheduleCatalog();
  const races = Array.isArray(s.races) ? s.races.filter((r) => r && typeof r === "object") : [];
  if (races.length) return races;
  const out = [];
  for (const c of s.countries || []) {
    for (const v of c?.venues || []) {
      for (const r of v?.races || []) {
        if (r && typeof r === "object") out.push(r);
      }
    }
  }
  return out;
}

export function isCbtfGmid(gmid) {
  const n = Number(gmid);
  if (!Number.isFinite(n)) return false;
  if (n >= 912000000 && n < 919000000) return true;
  const details = loadRaceDetails();
  if (details[String(n)] || details[n]) return true;
  return scheduleRacesFlat().some((r) => Number(r?.gmid || r?.match_id) === n);
}

/** Merge schedule row + live details for one gmid. */
export function raceByGmid(gmid) {
  const want = Number(gmid);
  if (!Number.isFinite(want)) return null;
  const details = loadRaceDetails();
  let base = null;
  for (const r of scheduleRacesFlat()) {
    if (Number(r?.gmid || r?.match_id || r?.event_id) === want) {
      base = { ...r };
      break;
    }
  }
  const detail = details[String(want)] || details[want] || null;
  if (detail && typeof detail === "object") {
    base = { ...(base || { gmid: want }), ...detail, gmid: want };
  }
  if (!base) return null;
  if (!Array.isArray(base.markets) || !base.markets.length) {
    if (Array.isArray(detail?.markets) && detail.markets.length) {
      base.markets = detail.markets;
    }
  }
  if (!Array.isArray(base.runners) || !base.runners.length) {
    if (Array.isArray(detail?.runners) && detail.runners.length) {
      base.runners = detail.runners;
    }
  }
  return base;
}

function jsSafeMid(rawMid, { gmid, marketId = "", mname = "", idx = 0 } = {}) {
  let midI = Number(rawMid || 0);
  if (!Number.isFinite(midI)) midI = 0;
  if (midI > 0 && midI <= JS_SAFE_MAX) return Math.trunc(midI);
  const key = `${Number(gmid)}|${marketId || mname || idx}|${mname}`;
  const h = parseInt(crypto.createHash("sha1").update(key).digest("hex").slice(0, 8), 16);
  return 920000000 + (h % 70000000);
}

function minutesToOff(race) {
  const iso = String(race?.event_time || "").trim();
  if (iso) {
    try {
      const dt = new Date(iso);
      if (!Number.isNaN(dt.getTime())) return (dt.getTime() - Date.now()) / 60000;
    } catch {
      /* fallthrough */
    }
  }
  const label = String(race?.stime_label || "").trim();
  if (/^\d{1,2}:\d{2}$/.test(label)) {
    const [hh, mm] = label.split(":").map(Number);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t)?.value;
    const y = Number(get("year"));
    const mo = Number(get("month"));
    const d = Number(get("day"));
    // IST = UTC+5:30 → off instant in UTC
    const offUtc = Date.UTC(y, mo - 1, d, hh - 5, mm - 30, 0);
    return (offUtc - Date.now()) / 60000;
  }
  return null;
}

/** SPA-friendly: MM/DD/YYYY hh:mm:ss A (no comma — avoids "Invalid date"). */
function stimeLabel(race) {
  const iso = String(race?.event_time || "").trim();
  if (iso) {
    try {
      const dt = new Date(iso);
      if (!Number.isNaN(dt.getTime())) {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Kolkata",
          month: "2-digit",
          day: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        }).formatToParts(dt);
        const get = (t) => parts.find((p) => p.type === t)?.value || "";
        const hour = get("hour");
        const dayPeriod = get("dayPeriod");
        return `${get("month")}/${get("day")}/${get("year")} ${hour}:${get("minute")}:${get("second")} ${dayPeriod}`;
      }
    } catch {
      /* fallthrough */
    }
  }
  const label = String(race?.stime_label || "").trim();
  if (/^\d{1,2}:\d{2}$/.test(label)) {
    const [hh, mm] = label.split(":").map(Number);
    const nowParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const get = (t) => nowParts.find((p) => p.type === t)?.value || "";
    const y = Number(get("year"));
    const mo = Number(get("month"));
    const d = Number(get("day"));
    const offUtc = Date.UTC(y, mo - 1, d, hh - 5, mm - 30, 0);
    return stimeLabel({ event_time: new Date(offUtc).toISOString() });
  }
  return String(race?.stime || label || "").trim();
}

function forceSuspendRunnersAtOff(race) {
  if (!race || typeof race !== "object") return race;
  const mins = minutesToOff(race);
  if (mins == null || mins > 0) return race;
  const out = { ...race };
  const suspendRunners = (runners) =>
    (runners || []).map((r) => {
      if (!r || typeof r !== "object") return r;
      const gs = String(r.gstatus || "").toUpperCase();
      if (gs === "WINNER" || gs === "WON") return r;
      return { ...r, gstatus: "SUSPENDED" };
    });
  if (Array.isArray(out.markets)) {
    out.markets = out.markets.map((m) => {
      if (!m || typeof m !== "object") return m;
      const mm = { ...m };
      if (Array.isArray(mm.runners)) mm.runners = suspendRunners(mm.runners);
      const st = String(mm.status || "").toUpperCase();
      if (st !== "CLOSED" && !(mm.runners || []).some((r) => String(r?.gstatus).toUpperCase() === "WINNER")) {
        mm.status = "SUSPENDED";
      }
      return mm;
    });
  }
  if (Array.isArray(out.runners)) out.runners = suspendRunners(out.runners);
  return out;
}

function oddsPair(back, lay, size = 50) {
  return [
    { psid: 0, odds: Number(back) || 0, otype: "back", oname: "back1", tno: 0, size: Number(size) || 0 },
    { psid: 0, odds: Number(lay) || 0, otype: "lay", oname: "lay1", tno: 0, size: Number(size) || 0 },
  ];
}

function sectionsFromRunners(runners) {
  return (runners || []).map((runner, i) => {
    const sno = Number(runner.sno || i + 1);
    const nat = String(runner.nat || `${sno}. Runner`);
    let gstatus = String(runner.gstatus || "SUSPENDED").toUpperCase();
    if (!["ACTIVE", "SUSPENDED", "WINNER"].includes(gstatus)) gstatus = "SUSPENDED";
    const back = Number(runner.back || 0);
    const lay = Number(runner.lay || 0);
    let sid;
    try {
      sid = Number(String(runner.sid || sno).replace(/^0+/, "") || sno);
    } catch {
      sid = sno;
    }
    return {
      sid,
      psid: 0,
      sno,
      gstatus,
      nat,
      gscode: gstatus === "ACTIVE" || gstatus === "WINNER" ? 1 : 0,
      max: 0,
      min: 100,
      rem: "",
      br: false,
      rname: String(runner.rname || nat),
      jname: "",
      tname: "",
      hage: 0,
      himg: "",
      adfa: 0,
      rdt: "1/1/1900 12:00:00 AM",
      cno: "",
      sdraw: "",
      ik: 0,
      ikm: 0,
      odds: oddsPair(back, lay, runner.size ?? 50),
    };
  });
}

function marketDtype(mname) {
  const u = String(mname || "").toUpperCase();
  return u === "MATCH_ODDS" ? 12 : 15;
}

function inAddonNodeFromSchedule(sched) {
  const countries = Array.isArray(sched?.countries) ? sched.countries : [];
  const inCountry = countries.find((c) => String(c?.code || "").toUpperCase() === "IN");
  const venues = [];
  const srcVenues = inCountry?.venues || [];
  for (const v of srcVenues) {
    if (!v || typeof v !== "object") continue;
    const races = [];
    for (const r of v.races || []) {
      if (!r || typeof r !== "object") continue;
      if (String(r.country || "IN").toUpperCase() !== "IN") continue;
      const gmid = Number(r.gmid || r.match_id);
      if (!gmid) continue;
      races.push({
        gmid,
        ename: String(r.ename || `${v.ename || ""} R`).trim(),
        stime: stimeLabel(r),
        etid: 10,
        cid: IN_CID,
        iplay: !!r.in_play,
        m: 1,
        gtype: "match",
      });
    }
    if (!races.length) continue;
    venues.push({
      ename: String(v.ename || "").trim(),
      children: races,
      cid: IN_CID,
    });
  }
  if (!venues.length) {
    const flat = scheduleRacesFlat(sched).filter(
      (r) => String(r?.country || "").toUpperCase() === "IN"
    );
    const byVenue = new Map();
    for (const r of flat) {
      const venue = String(r.venue || "KOLKATA").replace(/\s+R\d+$/i, "").trim() || "IN";
      if (!byVenue.has(venue)) byVenue.set(venue, []);
      byVenue.get(venue).push({
        gmid: Number(r.gmid || r.match_id),
        ename: String(r.ename || venue).trim(),
        stime: stimeLabel(r),
        etid: 10,
        cid: IN_CID,
        iplay: !!r.in_play,
        m: 1,
        gtype: "match",
      });
    }
    for (const [ename, children] of byVenue) {
      venues.push({ ename, children, cid: IN_CID });
    }
  }
  if (!venues.length) return null;
  return {
    cname: IN_LABEL,
    cid: IN_CID,
    children: venues,
    etid: 10,
  };
}

/**
 * Merge CBTF IN into decrypted highlight inner { data: { t1, t2 } }.
 * Strip prior synthetic cids, append IN after ZA.
 */
export function mergeCbtfIntoHighlightInner(inner) {
  if (!inner || typeof inner !== "object") return inner;
  const data =
    inner.data && typeof inner.data === "object" ? { ...inner.data } : { t1: [], t2: [] };
  let t1 = Array.isArray(data.t1) ? [...data.t1] : [];
  t1 = t1.filter((row) => {
    const cid = Number(row?.cid);
    if (cid >= SYNTHETIC_CID_MIN && cid <= SYNTHETIC_CID_MAX) return false;
    // Hide stone/allpanel India tab only — keep CBTF "IN with Places"
    const cname = String(row?.cname || "").trim().toUpperCase();
    if (cname === "IN") return false;
    return true;
  });

  if (cbtfEnabled()) {
    const node = inAddonNodeFromSchedule(loadScheduleCatalog());
    if (node) {
      const zaIdx = t1.findIndex(
        (r) =>
          String(r?.cname || "").toUpperCase() === "ZA" ||
          String(r?.cname || "").toUpperCase() === "RSA"
      );
      if (zaIdx < 0) t1.push(node);
      else t1.splice(zaIdx + 1, 0, node);
      log(`highlight inject ${IN_LABEL} venues=${node.children.length}`);
    }
  }

  data.t1 = t1;
  return {
    ...inner,
    success: true,
    status: 200,
    msg: inner.msg || "Success",
    data,
  };
}

export async function mergeHighlightBodyAsync(body, etid) {
  if (String(etid || "").trim() !== "10") return body;
  try {
    const { decryptPayload } = await import("../../utils/crypto.js");
    const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body || "");
    const outer = JSON.parse(text);
    if (!outer || typeof outer !== "object") return body;
    if (typeof outer.data === "string") {
      let inner = decryptPayload(outer.data);
      if (!inner || typeof inner !== "object") {
        inner = {
          success: true,
          status: 200,
          msg: "Success",
          data: { t1: [], t2: [] },
        };
      }
      inner = mergeCbtfIntoHighlightInner(inner);
      return Buffer.from(JSON.stringify(apiResponse(inner)), "utf8");
    }
    const merged = mergeCbtfIntoHighlightInner(outer);
    return Buffer.from(JSON.stringify(merged), "utf8");
  } catch (e) {
    log(`highlight merge err: ${e.message}`);
    return body;
  }
}

/** Mark race hot so the CBTF poller refreshes odds first. */
export function touchPriorityGmid(gmid, ttlSec = PRIORITY_TTL_SEC) {
  try {
    const gm = Number(gmid);
    if (!Number.isFinite(gm) || !isCbtfGmid(gm)) return;
    const fp = path.join(dataDir(), "hr_priority.json");
    let data = { gmids: {}, updated_at: Date.now() / 1000 };
    const prev = readJson(fp);
    if (prev && typeof prev === "object") {
      const gmids =
        prev.gmids && typeof prev.gmids === "object" ? prev.gmids : prev;
      const now = Date.now() / 1000;
      data.gmids = {};
      for (const [k, v] of Object.entries(gmids || {})) {
        if (Number(v) >= now) data.gmids[k] = Number(v);
      }
    }
    data.gmids[String(gm)] = Date.now() / 1000 + Math.max(5, Number(ttlSec) || PRIORITY_TTL_SEC);
    data.updated_at = Date.now() / 1000;
    fs.writeFileSync(fp, JSON.stringify(data));
  } catch (e) {
    log(`priority touch: ${e.message}`);
  }
}

/** Family key for WIN / PLACE board merge. */
function boardFamily(mname) {
  const u = String(mname || "")
    .toUpperCase()
    .replace(/_/g, " ");
  if (u === "WIN" || u === "MATCH ODDS" || u === "MATCH_ODDS") return "MATCH_ODDS";
  if (u.includes("PLACE")) return "PLACE";
  return u || "OTHER";
}

function runnersHaveWinner(runners) {
  return (runners || []).some((r) =>
    ["WINNER", "WON"].includes(String(r?.gstatus || "").toUpperCase())
  );
}

/** In-memory last raw markets — CBTF often drops WIN/PLACE briefly after off. */
const lastRawMarketsByGmid = new Map();

/**
 * Keep missing boards as SUSPENDED (never invent OPEN).
 * Preserve prior WINNER stamps when the new snapshot lacks them.
 */
function mergeKeepMissingBoards(gmid, markets) {
  const key = String(gmid);
  const incoming = Array.isArray(markets) ? markets.filter((m) => m && typeof m === "object") : [];
  const prev = lastRawMarketsByGmid.get(key) || [];
  const byFam = new Map();

  const put = (m, preferWinner) => {
    const fam = boardFamily(m.mname);
    const cur = byFam.get(fam);
    if (!cur) {
      byFam.set(fam, { ...m });
      return;
    }
    const curW = runnersHaveWinner(cur.runners);
    const newW = runnersHaveWinner(m.runners);
    if (preferWinner && curW && !newW) return;
    if (newW || !curW) byFam.set(fam, { ...m });
  };

  for (const m of incoming) put(m, false);
  for (const pm of prev) {
    const fam = boardFamily(pm.mname);
    if (!byFam.has(fam)) {
      // Dropped board without WINNER → soft SUSPEND (stale OPEN mat chhodo)
      if (runnersHaveWinner(pm.runners)) {
        byFam.set(fam, { ...pm });
      } else {
        byFam.set(fam, {
          ...pm,
          status: "SUSPENDED",
          runners: (pm.runners || []).map((r) => {
            if (!r || typeof r !== "object") return r;
            const gs = String(r.gstatus || "").toUpperCase();
            if (gs === "WINNER" || gs === "WON") return r;
            return { ...r, gstatus: "SUSPENDED" };
          }),
        });
      }
    } else {
      const cur = byFam.get(fam);
      if (runnersHaveWinner(pm.runners) && !runnersHaveWinner(cur.runners)) {
        // Re-apply WINNER runners from prev onto new board shell
        byFam.set(fam, {
          ...cur,
          runners: pm.runners,
          status: "CLOSED",
          resulted: true,
        });
      }
    }
  }

  const merged = [...byFam.values()];
  lastRawMarketsByGmid.set(key, merged);
  return merged;
}

/**
 * Build stone-shaped gamedata markets for a CBTF synthetic gmid.
 * Poller stores runners on each market — convert to section[] for SPA.
 */
export function buildCbtfGamedata(gmid, { liveStatus = true } = {}) {
  if (!isCbtfGmid(gmid)) return null;
  let race = raceByGmid(gmid);
  if (!race) return null;
  if (liveStatus) race = forceSuspendRunnersAtOff(race);

  const gmidI = Number(race.gmid || race.match_id || gmid);
  let rawMarkets = Array.isArray(race.markets) ? race.markets : [];
  if (!rawMarkets.length) {
    rawMarkets = [
      {
        mname: "MATCH_ODDS",
        mid: race.mid || gmidI,
        runners: race.runners || [],
      },
    ];
  }
  rawMarkets = mergeKeepMissingBoards(gmidI, rawMarkets);

  const sortKey = (m) => {
    const name = String(m?.mname || "");
    const u = name.toUpperCase();
    const active = (m?.runners || []).filter(
      (r) => String(r?.gstatus || "").toUpperCase() === "ACTIVE"
    ).length;
    if (u === "MATCH_ODDS" || u === "WIN") return [0, -active, name];
    if (u.includes("PLACE")) return [1, -active, name];
    return [2, -active, name];
  };
  rawMarkets = [...rawMarkets].sort((a, b) => {
    const ka = sortKey(a);
    const kb = sortKey(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  });

  const marketsOut = [];
  for (let idx = 0; idx < rawMarkets.length; idx++) {
    const m = rawMarkets[idx];
    if (!m || typeof m !== "object") continue;
    let mname = String(m.mname || "MATCH_ODDS");
    if (mname.toUpperCase() === "WIN") mname = "MATCH_ODDS";

    let runners = Array.isArray(m.runners) ? m.runners : [];
    // Already stone-shaped?
    if ((!runners.length) && Array.isArray(m.section) && m.section.length) {
      marketsOut.push({
        gmid: gmidI,
        mid: jsSafeMid(m.mid, {
          gmid: gmidI,
          marketId: String(m.market_id || ""),
          mname,
          idx,
        }),
        pmid: null,
        mname,
        rem: race.ename || "",
        gtype: "match",
        status: m.status || "SUSPENDED",
        rc: m.section.length,
        visible: true,
        pid: 0,
        gscode: Number(m.gscode ?? 0),
        maxb: Number(m.max || 25000),
        sno: idx,
        dtype: marketDtype(mname),
        ocnt: 2,
        m: 0,
        max: Number(m.max || 0),
        min: Number(m.min || 100),
        biplay: true,
        umaxbof: Number(m.max || 25000),
        boplay: true,
        iplay: !!race.in_play,
        btcnt: 4,
        company: null,
        section: m.section,
      });
      continue;
    }
    if (!runners.length && Array.isArray(race.runners)) runners = race.runners;

    let sections = sectionsFromRunners(runners);
    if (!sections.length) {
      sections = sectionsFromRunners([
        {
          sid: gmidI,
          sno: 1,
          nat: "1. Field",
          back: 0,
          lay: 0,
          gstatus: "SUSPENDED",
        },
      ]);
    }

    const mid = jsSafeMid(m.mid, {
      gmid: gmidI,
      marketId: String(m.market_id || ""),
      mname,
      idx,
    });
    const mstatus = String(m.status || "")
      .toUpperCase()
      .replace(/_/g, " ")
      .trim();
    const hasWinner = sections.some((s) => s.gstatus === "WINNER");
    const marketSuspended =
      [
        "SUSPENDED",
        "SUSPEND",
        "BALL RUNNING",
        "BALLRUNNING",
        "LOCKED",
        "INACTIVE",
        "CLOSED",
        "SETTLED",
        "COMPLETED",
      ].includes(mstatus) && !hasWinner;

    if (marketSuspended && !hasWinner) {
      sections = sections.map((s) =>
        s.gstatus === "WINNER" ? s : { ...s, gstatus: "SUSPENDED", gscode: 0 }
      );
    }

    const active = sections.some((s) => s.gstatus === "ACTIVE");
    let status;
    let gscode;
    if (hasWinner) {
      status = "CLOSED";
      gscode = 1;
    } else if (marketSuspended || !active) {
      status = "SUSPENDED";
      gscode = 0;
    } else {
      status = "OPEN";
      gscode = 1;
    }

    marketsOut.push({
      gmid: gmidI,
      mid,
      pmid: null,
      mname,
      rem: race.ename || "",
      gtype: "match",
      status,
      rc: sections.length,
      visible: true,
      pid: 0,
      gscode,
      maxb: Number(m.max || 25000),
      sno: idx,
      dtype: marketDtype(mname),
      ocnt: 2,
      m: 0,
      max: Number(m.max || 0),
      min: Number(m.min || 100),
      biplay: true,
      umaxbof: Number(m.max || 25000),
      boplay: true,
      iplay: !!race.in_play,
      btcnt: 4,
      company: null,
      section: sections,
    });
  }

  if (!marketsOut.length) return null;
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: marketsOut,
  };
}

export function buildCbtfGamedetail(gmid) {
  const race = raceByGmid(gmid);
  if (!race) return null;
  const gmidI = Number(race.gmid || race.match_id || gmid);
  const ename = String(race.ename || `Race ${gmidI}`).trim();
  const venue = String(race.venue || "").trim();
  const row = {
    gmid: gmidI,
    etid: 10,
    ename,
    cname: String(race.country || "IN"),
    cid: Number(race.cid || IN_CID),
    mname: venue && venue !== ename ? venue : "",
    stime: stimeLabel(race),
    iplay: !!race.in_play,
    gtype: "match",
    f1: false,
    f: false,
    bm: true,
    tv: true,
    scard: 0,
    gtv: 0,
    iscc: 0,
    m: race.m != null ? race.m : 0,
    oldgmid: gmidI,
    port: 0,
    mod: 0,
    status: "OPEN",
    pid: 0,
    mid: 0,
    mtimer: 0,
    oid: 0,
  };
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: [row],
  };
}

function sectionHasWinner(m) {
  const rows = (m?.section && m.section.length ? m.section : m?.runners) || [];
  return rows.some((s) =>
    ["WINNER", "WON"].includes(String(s?.gstatus || "").toUpperCase())
  );
}

function winnerNatsFromMarket(m) {
  const out = [];
  const seen = new Set();
  const rows = (m?.section && m.section.length ? m.section : m?.runners) || [];
  for (const s of rows) {
    if (!["WINNER", "WON"].includes(String(s?.gstatus || "").toUpperCase())) continue;
    const nat = String(s.nat || s.rname || "").trim();
    if (!nat) continue;
    const k = nat.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(nat);
  }
  return out;
}

function marketFamilyName(mname) {
  const u = String(mname || "")
    .trim()
    .toUpperCase()
    .replace(/_/g, " ");
  if (u === "WIN" || u.includes("MATCH_ODDS") || u === "MATCH ODDS") return "MATCH_ODDS";
  if (u.includes("PLACE") || u.includes("TO BE PLACED")) return "PLACE";
  return u;
}

/** PLACE: 1–5 runners → 1 place; 6–7 → 2; 8+ → 3 (IN with Places banner rules). */
function expectedPlaceWinners(market) {
  const secs = market?.section || market?.runners || [];
  const n = Array.isArray(secs) ? secs.length : 0;
  if (n <= 0) return 1;
  if (n <= 5) return 1;
  if (n <= 7) return 2;
  return 3;
}

async function persistCbtfResultNats(gmid, market) {
  const mid = Math.trunc(Number(market?.mid) || 0);
  const winNats = winnerNatsFromMarket(market);
  if (!(mid > 0) || !winNats.length) return;
  try {
    const { persistMarketResultNat } = await import("../statement.js");
    await persistMarketResultNat(String(gmid), mid, winNats);
  } catch {
    /* ignore */
  }
}

/**
 * Settle one CBTF market that already has explicit WINNER stamps.
 * Matches by board sid AND by runner nat (sid drift / CSV append safe).
 * Never voids — only settles when WINNER present.
 * Always persist result_nat for A/C Result popup (MO winner / PLACE multi list),
 * even when no open bets remain (so late multi-PLACE stamps still show).
 */
async function settleCbtfMarket(gmid, market) {
  const mid = Math.trunc(Number(market?.mid) || 0);
  if (!(mid > 0)) return 0;
  if (!sectionHasWinner(market)) return 0;

  const fam = marketFamilyName(market?.mname);
  const winNats = winnerNatsFromMarket(market);
  await persistCbtfResultNats(gmid, market);

  // PLACE: wait for full place list before mass-settle (still persist partial for popup).
  if (fam === "PLACE") {
    const need = expectedPlaceWinners(market);
    if (winNats.length < need) {
      log(
        `PLACE wait gmid=${gmid} mid=${mid} winners=${winNats.length}/${need} — ${winNats.join(",")}`
      );
      return 0;
    }
  }

  const winSids = new Set();
  for (const s of market.section || []) {
    if (!["WINNER", "WON"].includes(String(s?.gstatus || "").toUpperCase())) continue;
    const sid = Math.trunc(Number(s.sid) || 0);
    if (sid > 0) winSids.add(sid);
  }

  const open = await query(
    `SELECT id, sid, nat FROM bets
     WHERE gmid = $1 AND mid = $2 AND etid = 10
       AND status IN ('pending','matched')`,
    [String(gmid), mid]
  );
  if (!open.rows.length) return 0;

  const { natMatchesAny } = await import("./racingSettle.js");
  for (const b of open.rows) {
    const sid = Math.trunc(Number(b.sid) || 0);
    if (sid > 0 && winSids.has(sid)) continue;
    if (winNats.length && natMatchesAny(b.nat, winNats)) {
      if (sid > 0) winSids.add(sid);
    }
  }
  if (!winSids.size) {
    log(
      `settle skip gmid=${gmid} mid=${mid} mname=${market.mname} — no sid/nat match winners=${winNats.join(",")}`
    );
    return 0;
  }

  const { settleSportsMarketBets } = await import("../sportsSettle.js");
  const n = await settleSportsMarketBets(String(gmid), mid, winSids, {
    winnerNats: winNats,
  });
  if (n > 0) {
    log(
      `SETTLE gmid=${gmid} mid=${mid} mname=${market.mname} bets=${n} winners=${winNats.join(",")}`
    );
    await persistCbtfResultNats(gmid, market);
  }
  return n;
}

/**
 * Settle open Mama bets for one CBTF gmid when JSON has WINNER.
 * MATCH_ODDS can settle while PLACE waits for full placegetters.
 */
export async function settleCbtfGmid(gmid) {
  if (!cbtfEnabled() || !isCbtfGmid(gmid)) return 0;
  // liveStatus=false — do not clock-mutate; keep poller WINNER stamps intact
  const board = buildCbtfGamedata(gmid, { liveStatus: false });
  const markets = board?.data;
  if (!Array.isArray(markets) || !markets.length) return 0;

  const resulted = markets.filter(sectionHasWinner);
  if (!resulted.length) return 0;

  const { storeSportBoard } = await import("../sportsSettle.js");
  storeSportBoard(gmid, 10, markets);

  let settled = 0;
  let moWinner = "";
  for (const m of resulted) {
    try {
      const fam = marketFamilyName(m?.mname);
      const winNats = winnerNatsFromMarket(m);
      await persistCbtfResultNats(gmid, m);
      if (fam === "MATCH_ODDS" && winNats[0]) moWinner = winNats[0];
      settled += await settleCbtfMarket(gmid, m);
    } catch (e) {
      log(`settle market fail gmid=${gmid} mid=${m?.mid}: ${e.message}`);
    }
  }

  // Ensure MATCH_ODDS Result popup always has race winner (copy from PLACE[0] if needed).
  if (!moWinner) {
    for (const m of resulted) {
      if (marketFamilyName(m?.mname) !== "PLACE") continue;
      const nats = winnerNatsFromMarket(m);
      if (nats[0]) {
        moWinner = nats[0];
        break;
      }
    }
  }
  if (moWinner) {
    for (const m of markets) {
      if (marketFamilyName(m?.mname) !== "MATCH_ODDS") continue;
      const mid = Math.trunc(Number(m?.mid) || 0);
      if (!(mid > 0)) continue;
      try {
        const { persistMarketResultNat } = await import("../statement.js");
        await persistMarketResultNat(String(gmid), mid, [moWinner]);
      } catch {
        /* ignore */
      }
    }
  }
  return settled;
}

/** Settle open CBTF IN bets when board already has WINNER stamps. */
export async function pollCbtfSettleOnce() {
  if (!cbtfEnabled()) return { open: 0, settled: 0, jsonWinners: 0 };

  const jsonWinners = [];
  try {
    const details = loadRaceDetails();
    for (const [g, row] of Object.entries(details || {})) {
      if (!g || !row || typeof row !== "object") continue;
      const mk = Array.isArray(row.markets) ? row.markets : [];
      const hit = mk.some((m) =>
        (m?.runners || []).some((r) =>
          ["WINNER", "WON"].includes(String(r?.gstatus || "").toUpperCase())
        )
      );
      if (hit) jsonWinners.push(String(g));
    }
  } catch {
    /* ignore */
  }

  const allOpen = await query(
    `SELECT DISTINCT gmid::text AS gmid
     FROM bets
     WHERE etid = 10
       AND status IN ('pending','matched')
       AND gmid IS NOT NULL AND gmid::text <> ''`
  );
  // Also refresh result_nat for recently settled CBTF with blank Winner (popup gap).
  const needPopup = await query(
    `SELECT DISTINCT gmid::text AS gmid
     FROM bets
     WHERE etid = 10
       AND status IN ('won', 'lost')
       AND gmid IS NOT NULL AND gmid::text <> ''
       AND settled_at > NOW() - interval '12 hours'
       AND (result_nat IS NULL OR BTRIM(result_nat) = '')`
  );
  const gmids = [
    ...new Set(
      [...(allOpen.rows || []), ...(needPopup.rows || [])]
        .map((x) => String(x.gmid))
        .filter((g) => isCbtfGmid(g))
        .concat(jsonWinners)
    ),
  ];
  let settled = 0;
  for (const gmid of gmids) {
    try {
      settled += await settleCbtfGmid(gmid);
    } catch (e) {
      log(`cbtf settle gmid=${gmid}: ${e.message}`);
    }
  }
  log(
    `poll_once ${JSON.stringify({
      open: gmids.length,
      settled,
      jsonWinners: jsonWinners.length,
    })}`
  );
  return { open: gmids.length, settled, jsonWinners: jsonWinners.length };
}
