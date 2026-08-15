import fs from "fs";
import path from "path";
import { config } from "../config.js";
import { apiResponse, decryptPayload, encryptPayload } from "../utils/crypto.js";
import { patchSportsGamedataPayload } from "./sportMarketSuspend.js";

const highlightLastGood = new Map();
const gameLastGood = new Map();
const gameBoardRefreshInflight = new Map();
/** Last non-empty proxied feed bodies (tablist / casino lists / etc.). */
const feedLastGood = new Map();
const FEED_LAST_GOOD_TTL_MS = 15 * 60 * 1000;
/** Casino list feeds change rarely — keep last-good for 4 hours so hard refresh never shows empty. */
const CASINO_FEED_LAST_GOOD_TTL_MS = 4 * 60 * 60 * 1000;
const CASINO_LIST_FEEDS = new Set([
  "casino/tablelist",
  "casino/alllist",
  "casino/tablist",
  "casino/catlist",
  "casino/tabdata",
  "casino/slotlist",
  "casino/providerlist",
  "get_casino_table_list",
  "get_casino_list",
  "casino/providers",
]);
/** Serve list feeds from memory first; refresh in background (casino-list UX). */
const FEED_STALE_FIRST_MS = 90 * 1000;
const feedRefreshInflight = new Map();

const LIST_FEED_NAMES = new Set([
  "tablist",
  "treedata",
  "get_tree_open_data",
  "get_highlight_open_data",
  "highlighthomePrivate",
  "highlighthome",
  "get_latest_events",
  "sports",
  "casino/alllist",
  "casino/tablelist",
  "casino/tablist",
  "casino/slotlist",
  "casino/providerlist",
  "casino/catlist",
  "get_casino_table_list",
  "get_casino_list",
]);

/** Feeds that often need a plain `{}` retry when SPA encrypted body yields empty. */
const PLAIN_RETRY_FEEDS = new Set([
  ...LIST_FEED_NAMES,
  "treedata",
  "get_tree_open_data",
  "get_highlight_open_data",
  "highlighthomePrivate",
  "highlighthome",
]);

/** Paths that must stay on local Express (never proxy to prod/relay). */
export const LOCAL_ONLY_FRONT = new Set([
  "login",
  "demo-login",
  "logout",
  "signout",
  "userdata",
  "sessionping",
  "placebet",
  "placeBet",
  "sports/placebet",
  "placebetcasino",
  "repeatplacebet",
  "deleteplacebet",
  "placebetbadla",
  "currentbets",
  "currentBets",
  "marketanalysis",
  "marketAnalysis",
  "userbook",
  "fancybookdata",
  "fancybookpopup",
  "fancy3bookdata",
  "casino/book",
  "vcasino/book",
  "accountstatement",
  "accstatepopup",
  "buttonlist",
  "buttonlistcs",
  "buttonupdate",
  "buttonupdatecs",
  "passwordupdate",
  "activity",
  "ipdetail",
  "casino/check",
  "casino/checkvip",
  "checkserver",
  "welcomebanners",
  /** Local instant response — never proxy mac relay (~1s hang). */
  "gettv",
  /** SPA calls this on casino-list; upstream usually empty — never block 3s. */
  "casino/providers",
]);

/** Live board / list APIs — prefer local odds/mac, else LIVE_UPSTREAM (winjet247.com). */
export const FEED_FRONT_NAMES = new Set([
  "highlighthomePrivate",
  "highlighthome",
  "treedata",
  "tablist",
  "highlightproduct",
  "get_latest_events",
  "get_tree_open_data",
  "get_highlight_open_data",
  "sports",
  "gamedataPrivate",
  "gamedetailPrivate",
  "gamedata",
  "gamedetail",
  "gettv",
  "getdata",
  "casino/alllist",
  "casino/tablelist",
  "get_casino_table_list",
  "get_casino_list",
  "casino/data2",
  "vcasino/data2",
  "casino/lastresultsnew",
  "vcasino/lastresultsnew",
]);

async function fetchJson(url, timeoutSec) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), Math.max(200, timeoutSec * 1000));
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function proxyToBase(
  baseUrl,
  subpath,
  { method = "GET", body, headers, timeoutSec, signal } = {}
) {
  if (!baseUrl) return null;
  const url = `${baseUrl}/api/front/${String(subpath).replace(/^\//, "")}`;
  const ctrl = new AbortController();
  const sec =
    timeoutSec != null ? timeoutSec : config.sportsRelayFrameTimeout;
  const t = setTimeout(() => ctrl.abort(), Math.max(200, sec * 1000));
  const onParentAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(t);
      return null;
    }
    signal.addEventListener("abort", onParentAbort, { once: true });
  }
  try {
    const init = {
      method,
      signal: ctrl.signal,
      headers: {
        Accept: "application/json",
        ...(headers?.["content-type"]
          ? { "Content-Type": headers["content-type"] }
          : { "Content-Type": "application/json" }),
      },
    };
    if (headers?.authorization) {
      init.headers.Authorization = headers.authorization;
    }
    if (body && method !== "GET" && method !== "HEAD") {
      init.body = typeof body === "string" ? body : JSON.stringify(body);
    }
    const res = await fetch(url, init);
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      status: res.status,
      body: buf,
      contentType: res.headers.get("content-type") || "application/json",
      viaBase: baseUrl,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
    if (signal) signal.removeEventListener("abort", onParentAbort);
  }
}

/**
 * Live casino fetch: primary relay first; hedge secondary after HEDGE_MS if still pending.
 * Avoids doubling upstream load on every call while still beating a hung tunnel.
 */
const CASINO_RELAY_HEDGE_MS = 250;

async function proxyToBaseHedged(primary, secondary, subpath, opts = {}) {
  const a = String(primary || "").replace(/\/$/, "");
  const b = String(secondary || "").replace(/\/$/, "");
  if (!a && !b) return null;
  if (!a) return proxyToBase(b, subpath, opts);
  if (!b || b === a) return proxyToBase(a, subpath, opts);

  const baseName = String(subpath || "")
    .split("?")[0]
    .replace(/^\//, "");
  const ac = new AbortController();
  const run = (base) =>
    proxyToBase(base, subpath, { ...opts, signal: ac.signal }).then((hit) => {
      if (relayHitUsable(hit, baseName)) return hit;
      const err = new Error("relay-unusable");
      err.hit = hit;
      throw err;
    });

  const p1 = run(a);
  let hedgeTimer = null;
  const p2 = new Promise((resolve, reject) => {
    hedgeTimer = setTimeout(() => {
      run(b).then(resolve, reject);
    }, CASINO_RELAY_HEDGE_MS);
    ac.signal.addEventListener(
      "abort",
      () => {
        if (hedgeTimer) clearTimeout(hedgeTimer);
        reject(new Error("aborted"));
      },
      { once: true }
    );
  });

  try {
    return await Promise.any([p1, p2]);
  } catch (e) {
    if (e && typeof e === "object" && Array.isArray(e.errors)) {
      for (const err of e.errors) {
        if (err?.hit) return err.hit;
      }
    }
    return null;
  } finally {
    ac.abort();
  }
}

export async function fetchHighlight(etid = "4") {
  if (!config.oddsApiEnabled || !config.oddsApiUrl) {
    return null;
  }
  const key = `hl:${etid}`;
  const hit = highlightLastGood.get(key);
  const now = Date.now();
  const ageSec = hit ? (now - hit.at) / 1000 : Infinity;
  const revalidateSec = Math.max(1, Number(config.highlightRevalidateSec) || 2);

  // True SWR: always serve last-good within TTL; never block the home paint.
  if (hit && ageSec <= config.highlightLastGoodTtl) {
    if (ageSec >= revalidateSec) {
      scheduleHighlightRefresh(etid);
    }
    return {
      body: hit.body,
      feed: ageSec <= revalidateSec ? "fresh" : "stale-first",
      ageMs: now - hit.at,
    };
  }

  const live = await fetchHighlightLive(etid);
  if (live) return live;
  if (hit) {
    scheduleHighlightRefresh(etid);
    return { body: hit.body, feed: "stale-miss", ageMs: now - hit.at };
  }
  return null;
}

const highlightRefreshInflight = new Map();

function scheduleHighlightRefresh(etid) {
  const key = `hl:${etid}`;
  if (highlightRefreshInflight.has(key)) return;
  const p = (async () => {
    try {
      // Odds API only — do not also hammer mac-relay on every home paint.
      await fetchHighlightLive(etid);
    } catch {
      /* ignore */
    } finally {
      highlightRefreshInflight.delete(key);
    }
  })();
  highlightRefreshInflight.set(key, p);
}

async function fetchHighlightLive(etid) {
  const key = `hl:${etid}`;
  const now = Date.now();
  const url = `${config.oddsApiUrl}/highlight?etid=${encodeURIComponent(etid)}`;
  const payload = await fetchJson(url, config.highlightOddsTimeout);
  if (!payload?.ok) return null;
  const data = payload.data ?? payload.t1 ?? { t1: [], t2: [] };
  const inner =
    typeof data === "object" && !Array.isArray(data)
      ? data
      : { t1: Array.isArray(data) ? data : [], t2: [] };
  const t1 = Array.isArray(inner.t1) ? inner.t1 : [];
  const t2 = Array.isArray(inner.t2) ? inner.t2 : [];
  if (!t1.length && !t2.length) return null;
  const outer = {
    success: true,
    status: 200,
    msg: "Success",
    data: inner,
  };
  highlightLastGood.set(key, { at: now, body: outer });
  rememberHighlightProxyCache(etid, outer);
  rememberHighlightTree(t1, etid);
  rememberHighlightTree(t2, etid);
  return { body: outer, feed: payload.feed || "live", ageMs: 0 };
}

function rememberHighlightProxyCache(etid, inner) {
  try {
    const sub = `highlighthomePrivate?etid=${encodeURIComponent(String(etid))}`;
    const opts = { body: { etid: Number(etid) || etid } };
    const body = Buffer.from(JSON.stringify(apiResponse(inner)), "utf8");
    if (!isUselessFeedBody(body, feedCacheKey(sub, opts))) {
      rememberFeed(sub, body, "odds-api", opts);
    }
  } catch {
    /* ignore */
  }
}

function readScrapedFeedInner(filename) {
  const fp = path.join(
    config.webPublicDir,
    "scraped_site",
    "api",
    "post",
    filename
  );
  if (!fs.existsSync(fp)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    const inner = raw?.response;
    return inner && Number(inner.status) === 200 ? inner : null;
  } catch {
    return null;
  }
}

/** Home sports-tab active pill: SPA picks first `isdefault` when URL has no etId. */
function forceCricketDefaultTablist(inner) {
  if (!inner || typeof inner !== "object") return inner;
  const rows = Array.isArray(inner.data) ? inner.data : null;
  if (!rows) return inner;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    row.isdefault = Number(row.eid) === 4;
  }
  return inner;
}

/** Instant home list on cold boot — scrape seed, then live refresh in background. */
export function seedHomeFeedCacheFromScrape() {
  const tabInner = forceCricketDefaultTablist(
    readScrapedFeedInner("api__api__front__tablist.json")
  );
  if (tabInner) {
    const body = Buffer.from(JSON.stringify(apiResponse(tabInner)), "utf8");
    rememberFeed("tablist", body, "scrape-seed", {});
  }

  const treeInner = readScrapedFeedInner("api__api__front__treedata.json");
  if (treeInner) {
    const body = Buffer.from(JSON.stringify(apiResponse(treeInner)), "utf8");
    rememberFeed("treedata", body, "scrape-seed", {});
  }

  seedCasinoTablistFromScrape();
  seedCasinoTablelistFromScrape();
  seedCasinoSlotsFromScrape();
  seedLatestEventsFromScrape();

  // Do NOT seed highlights from scrape — highlight data is time-sensitive (match odds change
  // every second). Stale scrape data causes "no markets" errors on real events.
  // warmHomeFeeds() will fetch live highlight data immediately after boot.
}

/** Home purple sports stripe — SPA maps {name, sportId, id}. */
function seedLatestEventsFromScrape() {
  const files = [
    path.join(
      config.webPublicDir,
      "scraped_site",
      "api",
      "post",
      "api__api__front__get_latest_events.json"
    ),
    path.join(
      config.webPublicDir,
      "scraped_site",
      "api",
      "post",
      "api__front__get_latest_events.json"
    ),
  ];
  for (const fp of files) {
    if (!fs.existsSync(fp)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
      const inner =
        raw?.response && typeof raw.response === "object" ? raw.response : raw;
      let data = inner?.data;
      if (typeof data === "string") {
        try {
          const dec = decryptPayload(data);
          data = Array.isArray(dec) ? dec : dec?.data;
        } catch {
          data = null;
        }
      }
      if (!Array.isArray(data) || !data.length) continue;
      // Normalize to SPA shape {name, sportId, id}
      const rows = data
        .map((r) => {
          if (!r || typeof r !== "object") return null;
          const name = r.name || r.ename || "";
          const sportId = r.sportId ?? r.etid ?? r.eid;
          const id = r.id ?? r.gmid ?? r.gameId;
          if (!name || sportId == null || id == null) return null;
          return {
            name: String(name),
            sportId: Number(sportId) || sportId,
            id: String(id),
            lid: r.lid || `${id}_${sportId}`,
          };
        })
        .filter(Boolean)
        .slice(0, 5);
      if (!rows.length) continue;
      const payload = {
        success: true,
        status: 200,
        msg: "Success",
        data: rows,
      };
      const body = Buffer.from(JSON.stringify(apiResponse(payload)), "utf8");
      rememberFeed("get_latest_events", body, "scrape-seed", {
        method: "POST",
        body: {},
      });
      return;
    } catch {
      /* try next */
    }
  }
}

/** SPA casino/tablist uses { type: ctype } — never return data:null (crashes on .t1). */
function seedCasinoTablistFromScrape() {
  const dirs = [
    path.join(config.webPublicDir, "scraped_site", "api", "casino_tablist"),
    path.join(
      "/var/www/allpanalCrick/ADMIN NEW/admin-backend-extras-v2/scrape/output/casino/full"
    ),
  ];
  const seen = new Set();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    let files = [];
    try {
      files = fs.readdirSync(dir).filter((f) => /^tablist_type\d+\.json$/i.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      const m = f.match(/tablist_type(\d+)\.json$/i);
      if (!m) continue;
      const type = m[1];
      if (seen.has(type)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
        const inner =
          raw?.response && typeof raw.response === "object" ? raw.response : raw;
        const data = inner?.data;
        const t1 = data && typeof data === "object" ? data.t1 : null;
        if (!Array.isArray(t1) || !t1.length) continue;
        const payload = {
          success: true,
          status: 200,
          msg: "Success",
          data: { t1, t2: Array.isArray(data.t2) ? data.t2 : [] },
        };
        const body = Buffer.from(JSON.stringify(apiResponse(payload)), "utf8");
        rememberFeed(
          "casino/tablist",
          body,
          "scrape-seed",
          { method: "POST", body: { type: Number(type) || type } }
        );
        seen.add(type);
      } catch {
        /* skip bad seed */
      }
    }
  }
}

/**
 * Live Casino provider tabs (Creedroomz Roulette=111, Evolution, Ezugi…) use
 * static /bc|/evo|/ezugi imgpaths. Seed tablelist so lobby never falls back to
 * Our Casino (gmid 35) tiles.
 */
function rememberCasinoTablelistSeed(gmid, t1, t2) {
  if (!Array.isArray(t1) || !t1.length) return false;
  if (String(gmid) !== "35" && String(gmid) !== "45" && String(gmid) !== "52") {
    const gid35 = t1.filter((r) => String(r?.gid) === "35").length;
    if (gid35 > t1.length * 0.5) return false;
  }
  const payload = {
    success: true,
    status: 200,
    msg: "Success",
    data: { t1, t2: Array.isArray(t2) ? t2 : [] },
  };
  const body = Buffer.from(JSON.stringify(apiResponse(payload)), "utf8");
  for (const ismob of [0, 1]) {
    rememberFeed("casino/tablelist", body, "scrape-seed", {
      method: "POST",
      body: { gmid: Number(gmid), ismob },
    });
    rememberFeed("get_casino_table_list", body, "scrape-seed", {
      method: "POST",
      body: { gmid: Number(gmid), ismob },
    });
  }
  return true;
}

function seedCasinoTablelistFromScrape() {
  const seen = new Set();
  const dirs = [
    path.join(config.webPublicDir, "scraped_site", "api", "casino_tablelist"),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    let files = [];
    try {
      files = fs
        .readdirSync(dir)
        .filter((f) => /^tablelist_gmid_\d+\.json$/i.test(f));
    } catch {
      continue;
    }
    for (const f of files) {
      const m = f.match(/tablelist_gmid_(\d+)\.json$/i);
      if (!m) continue;
      const gmid = m[1];
      if (seen.has(gmid)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
        const inner =
          raw?.response && typeof raw.response === "object" ? raw.response : raw;
        const data = inner?.data;
        const t1 = data && typeof data === "object" ? data.t1 : null;
        if (rememberCasinoTablelistSeed(gmid, t1, data?.t2)) seen.add(gmid);
      } catch {
        /* skip */
      }
    }
  }

  // Mama scrape dumps: api/post/api__api__front__casino__tablelist__gmid-35_ismob-0.json
  const postDir = path.join(config.webPublicDir, "scraped_site", "api", "post");
  if (fs.existsSync(postDir)) {
    let posts = [];
    try {
      posts = fs.readdirSync(postDir);
    } catch {
      posts = [];
    }
    for (const f of posts) {
      const m = f.match(/casino__tablelist__gmid-(\d+)/i);
      if (!m) continue;
      const gmid = m[1];
      if (seen.has(gmid)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(postDir, f), "utf8"));
        const inner =
          raw?.response && typeof raw.response === "object" ? raw.response : raw;
        const data = inner?.data;
        const t1 = data && typeof data === "object" ? data.t1 : null;
        if (rememberCasinoTablelistSeed(gmid, t1, data?.t2)) seen.add(gmid);
      } catch {
        /* skip */
      }
    }
  }
}

/**
 * /slot-list uses providerlist → catlist(pid) → slotlist(cid).
 * Seed static JSON with /slot/... imgpaths so tiles hit /static/casino_icons/.
 */
function seedCasinoSlotsFromScrape() {
  const dirs = [
    path.join(config.webPublicDir, "scraped_site", "api", "casino_slots"),
    path.join(
      "/var/www/allpanalCrick/ADMIN NEW/admin-backend-extras-v2/scrape/output/casino/full"
    ),
  ];

  function loadArrayPayload(fp) {
    try {
      const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
      const inner =
        raw?.response && typeof raw.response === "object" ? raw.response : raw;
      const data = inner?.data;
      if (!Array.isArray(data) || !data.length) return null;
      // Prefer still .jpg for lobby tiles.
      for (const row of data) {
        if (!row || typeof row !== "object") continue;
        for (const field of ["imgpath", "img", "thumb", "image", "icon"]) {
          if (row[field] == null || row[field] === "") continue;
          row[field] = preferCasinoJpgPath(row[field]);
        }
      }
      return {
        success: true,
        status: 200,
        msg: "Success",
        data,
      };
    } catch {
      return null;
    }
  }

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const providerFp = path.join(dir, "providerlist.json");
    if (fs.existsSync(providerFp)) {
      const payload = loadArrayPayload(providerFp);
      if (payload) {
        const body = Buffer.from(JSON.stringify(apiResponse(payload)), "utf8");
        rememberFeed("casino/providerlist", body, "scrape-seed", {
          method: "POST",
          body: {},
        });
      }
    }
    let files = [];
    try {
      files = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const f of files) {
      const cat = f.match(/^catlist_pid_?(\d+)\.json$/i);
      if (cat) {
        const payload = loadArrayPayload(path.join(dir, f));
        if (!payload) continue;
        const body = Buffer.from(JSON.stringify(apiResponse(payload)), "utf8");
        const pid = Number(cat[1]);
        rememberFeed("casino/catlist", body, "scrape-seed", {
          method: "POST",
          body: { pid },
        });
        continue;
      }
      const slot = f.match(/^slotlist_cid_?(\d+)\.json$/i);
      if (slot) {
        const payload = loadArrayPayload(path.join(dir, f));
        if (!payload) continue;
        const body = Buffer.from(JSON.stringify(apiResponse(payload)), "utf8");
        const cid = Number(slot[1]);
        rememberFeed("casino/slotlist", body, "scrape-seed", {
          method: "POST",
          body: { cid },
        });
      }
    }
    // Prefer allnew casino_slots over ADMIN scrape duplicates.
    if (dir.includes("casino_slots")) break;
  }
}

/** Warm tablist / treedata / highlight feeds (boot + periodic). */
export async function warmHomeFeeds() {
  seedHomeFeedCacheFromScrape();

  // Fetch live highlight data FIRST — these are time-sensitive (match odds, live events).
  // Do not await; run in parallel with casino warm-up below.
  const hlJobs = ["4", "1", "2", "8", "10", "65"].flatMap((etid) => [
    fetchHighlight(etid),
    proxyFeed(`highlighthomePrivate?etid=${etid}`, {
      method: "POST",
      body: { etid: Number(etid) },
    }),
  ]);
  await Promise.allSettled(hlJobs);

  // Warm secondary feeds (tablist, treedata, casino lists) in parallel.
  const jobs = [
    proxyFeed("tablist", { method: "POST", body: {} }),
    proxyFeed("treedata", { method: "POST", body: {} }),
    // Home purple sports stripe (Mensik / Gauff / …)
    proxyFeed("get_latest_events", {
      method: "POST",
      body: {},
      timeoutSec: 6,
    }),
    proxyFeed("get_highlight_open_data?etid=4", { method: "POST", body: { etid: 4 } }),
    // Casino list feeds — change rarely, 4-hour cache.
    // Warm casino/tablist per ctype (SPA crashes if data is null).
    ...[1, 4, 5, 6, 19, 24, 42, 43, 45, 52].map((type) =>
      proxyFeed("casino/tablist", { method: "POST", body: { type } })
    ),
    proxyFeed("casino/alllist", { method: "POST", body: {} }),
    proxyFeed("casino/providerlist", { method: "POST", body: {} }),
    proxyFeed("casino/providers", { method: "POST", body: {} }),
    proxyFeed("casino/tablelist", { method: "POST", body: { gmid: 35, ismob: 0 } }),
    proxyFeed("casino/tablelist", { method: "POST", body: { gmid: 35, ismob: 1 } }),
    // Live Casino provider tabs — static /bc /evo /ezugi tiles (not Our Casino).
    ...[111, 112, 113, 114, 116, 193, 15, 16, 17, 18, 74, 1, 2, 3].map((gmid) =>
      proxyFeed("casino/tablelist", {
        method: "POST",
        body: { gmid, ismob: 1 },
        _skipVipFallback: true,
      })
    ),
    // Slot lobby — warm a few common cids (static /slot/ icons).
    ...[1, 3, 6, 24, 42, 43].map((cid) =>
      proxyFeed("casino/slotlist", { method: "POST", body: { cid } })
    ),
  ];
  await Promise.allSettled(jobs);
}

/** Instant MATCH_ODDS from home highlight when full /game board is empty. */
function boardFromHighlightCache(etid, gmid) {
  const g = String(gmid);
  const keys = [`hl:${etid}`, ...highlightLastGood.keys()];
  for (const key of keys) {
    const hit = highlightLastGood.get(key);
    const t1 = hit?.body?.data?.t1;
    if (!Array.isArray(t1)) continue;
    const ev = t1.find((x) => String(x?.gmid) === g);
    if (!ev) continue;
    if (!ev.section && !ev.mname && !ev.mid) continue;
    pickEventMeta(ev);
    return [ev];
  }
  return null;
}

function rememberGameBoard(kind, etid, gmid, outer) {
  const now = Date.now();
  const key = `${kind}:${etid}:${gmid}`;
  const data = outer?.data;
  // Empty board poisons game-details (SPA paints blank odds).
  if (kind !== "detail" && (!Array.isArray(data) || !data.length)) return;
  // Never cross-store detail↔game — SPA expects header (tv/gtv) vs markets (section).
  gameLastGood.set(key, { at: now, body: outer });
}

/** Markets list (MATCH_ODDS + section) vs gamedetail header (tv/gtv/scard). */
function isMarketsShapedData(data) {
  if (!Array.isArray(data) || !data.length) return false;
  const row = data[0];
  if (!row || typeof row !== "object") return false;
  if (Array.isArray(row.section)) return true;
  if (data.length > 1 && data.some((r) => r && (r.mname || Array.isArray(r.section)))) {
    return true;
  }
  return Boolean(row.mid && row.mname && !("tv" in row) && !("gtv" in row));
}

function isHeaderShapedData(data) {
  if (!Array.isArray(data) || !data.length) return false;
  const row = data[0];
  if (!row || typeof row !== "object") return false;
  if (Array.isArray(row.section)) return false;
  return "tv" in row || "gtv" in row || "scard" in row;
}

function isRacingEtid(etid) {
  const n = Number(etid);
  return n === 10 || n === 65;
}

/** Virtual cricket product pages (/cricketv, /virtual-cricket, /tp-virtual-cricket). */
function isVirtualCricketIscc(iscc, gtype) {
  const n = Number(iscc) || 0;
  if (n === 1 || n === 2 || n === 4) return true;
  return /cricketv/.test(String(gtype || "").toLowerCase());
}

function looksLikeRunnerVsTitle(ename) {
  const s = String(ename || "").trim();
  if (!s) return false;
  if (/\sv\s/i.test(s)) return true;
  if (/^>\s*/.test(s) && /\sv\s/i.test(s)) return true;
  return false;
}

function isMarketMname(mname) {
  const s = String(mname || "")
    .trim()
    .toUpperCase();
  if (!s) return false;
  return (
    s === "MATCH_ODDS" ||
    s === "MATCH_BET" ||
    s.startsWith("TOP ") ||
    s.includes("FINISH") ||
    s === "BOOKMAKER" ||
    s === "FANCY"
  );
}

/** Walk flat or nested highlight t1 (country → venue → race). */
function findHighlightEvent(etid, gmid) {
  const g = String(gmid);
  const prefer = `hl:${etid}`;
  const keys = [prefer, ...highlightLastGood.keys()];
  for (const key of keys) {
    const hit = highlightLastGood.get(key);
    const t1 = hit?.body?.data?.t1;
    if (!Array.isArray(t1)) continue;
    const flat = t1.find(
      (x) => String(x?.gmid) === g || String(x?.oldgmid) === g
    );
    if (flat && !Array.isArray(flat.children)) {
      return {
        race: flat,
        venue: null,
        country: null,
        nested: false,
      };
    }
    for (const country of t1) {
      if (!country || typeof country !== "object") continue;
      for (const venue of country.children || []) {
        if (!venue || typeof venue !== "object") continue;
        for (const race of venue.children || []) {
          if (!race || typeof race !== "object") continue;
          if (String(race.gmid) === g || String(race.oldgmid) === g) {
            return { race, venue, country, nested: true };
          }
        }
        // some feeds put gmid on venue leaf
        if (String(venue.gmid) === g || String(venue.oldgmid) === g) {
          return { race: venue, venue, country, nested: true };
        }
      }
      if (String(country.gmid) === g || String(country.oldgmid) === g) {
        return { race: country, venue: null, country, nested: true };
      }
    }
  }
  return null;
}

/**
 * SPA horse/GH banner expects:
 *   cname = country (GB), ename = track (Beverley), mname = race title (7f Hcap)
 * Nested highlight race leaf often has only gmid/stime/iplay — track lives on venue.
 */
function highlightEventMetaFull(etid, gmid) {
  const g = String(gmid || "").trim();
  const found = findHighlightEvent(etid, g);
  if (found?.race && typeof found.race === "object") {
    const { race, venue, country, nested } = found;
    const racing = isRacingEtid(etid) || isRacingEtid(race.etid);
    let ename = String(race.ename || "").trim();
    let cname = String(race.cname || "").trim();
    let mname = String(race.mname || "").trim();
    let cid = race.cid != null ? race.cid : 0;
    if (nested && racing) {
      // Track on venue; country code on parent; race title on race.ename if present.
      const track = String(venue?.ename || "").trim();
      const countryName = String(country?.cname || "").trim();
      if (countryName) cname = countryName;
      if (country?.cid != null) cid = country.cid;
      if (track) {
        // If race.ename looks like a race title (7f Hcap), keep as mname and use track as ename.
        if (ename && ename !== track && !looksLikeRunnerVsTitle(ename)) {
          if (!mname) mname = ename;
        }
        ename = track;
      }
      if (isMarketMname(mname)) mname = "";
    }
    const meta = {
      ename,
      stime: String(race.stime || race.gstime || race.mtime || "").trim(),
      cname,
      cid,
      iplay: Boolean(race.iplay),
      tv: race.tv != null ? Boolean(race.tv) : true,
      gtype: String(race.gtype || "match"),
      scard: race.scard != null ? race.scard : racing ? 0 : 1,
      gtv: Number(race.gtv) || 0,
      iscc: Number(race.iscc) || 0,
      oldgmid: race.oldgmid != null ? race.oldgmid : g,
      f: racing ? false : race.f !== false,
      bm: racing ? false : race.bm !== false,
      f1: racing ? false : race.f1 !== false,
      mname,
      m: race.m != null ? race.m : 0,
      etid: race.etid != null ? race.etid : etid,
      gmid: race.gmid != null ? race.gmid : gmid,
      _racing: racing,
      _fromHighlight: true,
    };
    rememberEventMeta({ ...meta, gmid: meta.gmid || gmid });
    return meta;
  }
  const recalled = recallEventMeta(gmid);
  if (recalled) {
    return {
      ename: recalled.ename || "",
      stime: recalled.stime || "",
      cname: recalled.cname || "",
      cid: recalled.cid != null ? recalled.cid : 0,
      iplay: Boolean(recalled.iplay),
      tv: recalled.tv != null ? Boolean(recalled.tv) : true,
      gtype: String(recalled.gtype || "match"),
      scard: recalled.scard != null ? recalled.scard : 1,
      gtv: Number(recalled.gtv) || 0,
      iscc: Number(recalled.iscc) || 0,
      oldgmid: recalled.oldgmid != null ? recalled.oldgmid : g,
      f: recalled.f !== false,
      bm: recalled.bm !== false,
      f1: recalled.f1 !== false,
      mname: String(recalled.mname || ""),
      m: recalled.m != null ? recalled.m : 0,
      etid: recalled.etid != null ? recalled.etid : etid,
      gmid: recalled.gmid != null ? recalled.gmid : gmid,
      _racing: isRacingEtid(recalled.etid != null ? recalled.etid : etid),
      _fromHighlight: Boolean(recalled._fromHighlight),
    };
  }
  return null;
}

/** Build SPA gamedetailPrivate[0] when /detail returns markets-shaped payload. */
function detailFromOddsMarkets(etid, gmid, markets) {
  const racing = isRacingEtid(etid);
  const names = [];
  let iplay = false;
  let mname = "";
  for (const m of markets || []) {
    if (!m || typeof m !== "object") continue;
    if (m.iplay || m.biplay || m.boplay) iplay = true;
    if (!mname) mname = String(m.mname || "").trim();
    for (const sec of m.section || []) {
      if (!sec || typeof sec !== "object") continue;
      const nat = String(sec.nat || "").trim();
      if (nat && !names.includes(nat)) names.push(nat);
      if (names.length >= 2) break;
    }
    if (names.length >= 2) break;
  }
  const runnerEname = names.length ? names.slice(0, 2).join(" v ") : "";
  const meta = highlightEventMetaFull(etid, gmid) || {};
  let ename = String(meta.ename || "").trim();
  if (!ename) {
    // Never invent cricket-style "A v B" for horse/greyhound banners.
    ename = racing ? `Race ${gmid}` : runnerEname || `Match ${gmid}`;
  } else if (!racing && meta.ename && runnerEname) {
    const rl = runnerEname.toLowerCase();
    if (rl.includes("demo") || !runnerEname.includes(" v ")) {
      ename = String(meta.ename).trim();
    }
  }
  if (racing && looksLikeRunnerVsTitle(ename)) {
    ename = String(meta.ename || "").trim() || `Race ${gmid}`;
  }
  const stime =
    String(meta.stime || "").trim() ||
    (racing ? "" : formatStimeLikeUpstream());
  let gmidN = gmid;
  let etidN = meta.etid != null ? meta.etid : etid;
  try {
    gmidN = parseInt(String(gmid), 10);
    if (Number.isNaN(gmidN)) gmidN = gmid;
  } catch {
    gmidN = gmid;
  }
  try {
    etidN = parseInt(String(etidN), 10);
    if (Number.isNaN(etidN)) etidN = etid;
  } catch {
    /* keep */
  }
  let outMname = String(meta.mname || "").trim();
  if (!outMname && !racing) outMname = String(mname || "").trim();
  if (racing && isMarketMname(outMname)) outMname = "";
  const row = {
    gmid: gmidN,
    etid: etidN,
    ename,
    cid: meta.cid != null ? meta.cid : 0,
    cname: String(meta.cname || ""),
    iplay: meta._fromHighlight
      ? Boolean(meta.iplay)
      : "iplay" in meta
        ? Boolean(meta.iplay)
        : Boolean(iplay),
    gtype: String(meta.gtype || "match"),
    f1: racing ? false : meta.f1 !== false,
    f: racing ? false : meta.f !== false,
    bm: racing ? false : meta.bm !== false,
    // Default true when highlight meta missing — matches Python Flask parity.
    // Virtual cricket (iscc 1/2/4) always shows NanoPlayer TV even if highlight tv=false.
    tv: isVirtualCricketIscc(meta.iscc, meta.gtype)
      ? true
      : "tv" in meta
        ? Boolean(meta.tv)
        : true,
    scard: meta.scard != null ? meta.scard : racing ? 0 : 1,
    stime: stime || formatStimeLikeUpstream(),
    m: meta.m != null ? meta.m : 0,
    gtv: Number(meta.gtv) || 0,
    iscc: Number(meta.iscc) || 0,
    mname: outMname,
    oldgmid: meta.oldgmid != null ? meta.oldgmid : String(gmid),
    port: 0,
    mod: 0,
  };
  rememberEventMeta({ ...row, gmid: row.gmid || gmid, _fromHighlight: meta._fromHighlight });
  return [row];
}

function ensureDetailHeaderData(etid, gmid, data) {
  if (!Array.isArray(data) || !data.length) {
    return detailFromOddsMarkets(etid, gmid, []);
  }
  if (isMarketsShapedData(data) || !isHeaderShapedData(data)) {
    return detailFromOddsMarkets(etid, gmid, data);
  }
  const row = { ...data[0] };
  const meta = highlightEventMetaFull(etid, gmid);
  const racing = isRacingEtid(etid);
  if (meta) {
    if (meta.stime) {
      if (
        !String(row.stime || "").trim() ||
        racing ||
        looksLikeRunnerVsTitle(row.ename)
      ) {
        row.stime = meta.stime;
      }
    }
    if (meta.ename) {
      if (
        racing ||
        !String(row.ename || "").trim() ||
        String(row.ename).toLowerCase().includes("demo") ||
        looksLikeRunnerVsTitle(row.ename)
      ) {
        row.ename = meta.ename;
      }
    }
    if (meta.cname && (racing || !String(row.cname || "").trim())) {
      row.cname = meta.cname;
    }
    if (racing) {
      row.mname = String(meta.mname || "").trim();
      if (isMarketMname(row.mname)) row.mname = "";
      if (meta._fromHighlight) row.iplay = Boolean(meta.iplay);
      if (meta.cid != null) row.cid = meta.cid;
      if (meta.m != null) row.m = meta.m;
      row.f = false;
      row.bm = false;
      row.f1 = false;
      if (row.scard == null) row.scard = 0;
    } else {
      if (row.iplay == null) row.iplay = Boolean(meta.iplay);
      if (row.scard == null && meta.scard != null) row.scard = meta.scard;
    }
    if (row.tv == null) row.tv = Boolean(meta.tv);
    if (row.gtv == null || row.gtv === 0) {
      if (meta.gtv) row.gtv = meta.gtv;
    }
    if (!(Number(row.iscc) > 0) && Number(meta.iscc) > 0) {
      row.iscc = Number(meta.iscc);
    }
  } else if (row.tv == null) {
    row.tv = true;
  }
  if (isVirtualCricketIscc(row.iscc, row.gtype)) {
    row.tv = true;
  }
  return [row];
}

/** Normalize decrypted gamedetail outer `{ success, data }` for SPA `lodash.head` + `tv`. */
export function ensureGamedetailOuter(outer, etid, gmid) {
  if (!outer || typeof outer !== "object") return outer;
  const data = outer.data;
  if (!Array.isArray(data)) return outer;
  return { ...outer, data: ensureDetailHeaderData(etid, gmid, data) };
}

/** Normalize encrypted or plain gamedetail response bytes. */
export function ensureGamedetailHeaderBody(bodyBuf, etid, gmid) {
  try {
    const text = Buffer.isBuffer(bodyBuf)
      ? bodyBuf.toString("utf8")
      : String(bodyBuf || "");
    if (!text || text.charAt(0) !== "{") return bodyBuf;
    const outer = JSON.parse(text);
    if (typeof outer?.data === "string") {
      const inner = decryptPayload(outer.data);
      if (!inner || typeof inner !== "object") return bodyBuf;
      const fixed = ensureGamedetailOuter(inner, etid, gmid);
      if (fixed === inner) return bodyBuf;
      const before = JSON.stringify(inner.data?.[0] || {});
      const after = JSON.stringify(fixed.data?.[0] || {});
      if (before === after) return bodyBuf;
      return Buffer.from(JSON.stringify(apiResponse(fixed)), "utf8");
    }
    const fixed = ensureGamedetailOuter(outer, etid, gmid);
    if (JSON.stringify(fixed.data?.[0]) === JSON.stringify(outer.data?.[0])) {
      return bodyBuf;
    }
    return Buffer.from(JSON.stringify(fixed), "utf8");
  } catch {
    return bodyBuf;
  }
}

async function pullGameBoardLive(kind, etid, gmid) {
  // Odds-api (8877) exposes /odds + /detail — /game is 404 and was skipping stale boards.
  const paths = kind === "detail" ? ["/detail", "/odds"] : ["/odds"];
  const timeout = config.gameBoardOddsTimeout || config.highlightOddsTimeout;
  let payload = null;
  let usedPath = paths[0];
  for (const path of paths) {
    const url = `${config.oddsApiUrl}${path}?etid=${encodeURIComponent(
      etid || "4"
    )}&gmid=${encodeURIComponent(gmid)}`;
    const p = await fetchJson(url, timeout);
    if (!p?.ok) continue;
    let data = p.data ?? p.markets ?? [];
    if (!Array.isArray(data) && typeof data === "object") {
      data = data.t1 || data.markets || data;
    }
    if (Array.isArray(data) && data.length) {
      payload = p;
      usedPath = path;
      break;
    }
    if (!payload) {
      payload = p;
      usedPath = path;
    }
  }

  if (!payload?.ok) return null;
  let data = payload.data ?? payload.markets ?? [];
  if (!Array.isArray(data) && typeof data === "object") {
    data = data.t1 || data.markets || data;
  }
  if (!Array.isArray(data) || !data.length) {
    const hlMarkets = boardFromHighlightCache(etid, gmid);
    if (hlMarkets?.length) {
      data = hlMarkets;
    } else if (kind === "detail") {
      data = [];
    } else {
      return null;
    }
  }
  if (kind === "detail") {
    data = ensureDetailHeaderData(etid, gmid, data);
  } else {
    data = await enrichMarketsWithEventMeta(etid, gmid, data);
    // Tennis/FT/TT: only autosettle markets stay OPEN; rest SUSPENDED (gscode=0).
    // SPA suspended banner + no placebet slip. Mama Node only (not old Swastik).
    const patched = patchSportsGamedataPayload({ status: 200, data }, etid);
    if (Array.isArray(patched?.data)) data = patched.data;
  }
  const outer = {
    success: true,
    status: 200,
    msg: "Success",
    data,
  };
  rememberGameBoard(kind, etid, gmid, outer);
  return {
    body: outer,
    feed: `${payload.feed || "live"}${usedPath}`,
    ageMs: 0,
  };
}

function scheduleGameBoardRefresh(kind, etid, gmid) {
  const key = `${kind}:${etid}:${gmid}`;
  if (gameBoardRefreshInflight.has(key)) return;
  const p = pullGameBoardLive(kind, etid, gmid)
    .catch(() => null)
    .finally(() => {
      gameBoardRefreshInflight.delete(key);
    });
  gameBoardRefreshInflight.set(key, p);
}

function adaptCachedBoardBody(kind, etid, gmid, body) {
  if (!body || typeof body !== "object") return body;
  const data = body.data;
  if (kind === "detail") {
    return ensureGamedetailOuter(body, etid, gmid);
  }
  // Never serve a detail header row as gamedata markets.
  if (isHeaderShapedData(data) && !isMarketsShapedData(data)) {
    return null;
  }
  // Re-apply suspend on cache hits (boards cached before this patch / raw odds).
  if (Array.isArray(data) && data.length) {
    const patched = patchSportsGamedataPayload({ status: 200, data }, etid);
    if (patched?.data && patched.data !== data) {
      return { ...body, data: patched.data };
    }
  }
  return body;
}

export async function fetchGameBoard(kind, etid, gmid) {
  if (!config.oddsApiEnabled || !config.oddsApiUrl || !gmid) return null;
  const key = `${kind}:${etid}:${gmid}`;
  let hit = gameLastGood.get(key);
  // Detail can be synthesized from cached markets; game cannot use detail header.
  if (!hit && kind === "detail") {
    const gameHit = gameLastGood.get(`game:${etid}:${gmid}`);
    if (gameHit?.body && isMarketsShapedData(gameHit.body.data)) {
      hit = {
        at: gameHit.at,
        body: {
          ...gameHit.body,
          data: ensureDetailHeaderData(etid, gmid, gameHit.body.data),
        },
      };
    }
  }
  const now = Date.now();
  const ageSec = hit ? (now - hit.at) / 1000 : Infinity;
  const staleFirst = config.gameBoardStaleFirstSec ?? 2.5;
  const swrSec = config.gameBoardSwrSec ?? 8;

  if (hit && ageSec <= staleFirst) {
    const body = adaptCachedBoardBody(kind, etid, gmid, hit.body);
    if (body) return { body, feed: "stale-first", ageMs: now - hit.at };
  }

  if (hit && ageSec <= swrSec) {
    scheduleGameBoardRefresh(kind, etid, gmid);
    const body = adaptCachedBoardBody(kind, etid, gmid, hit.body);
    if (body) return { body, feed: "swr:cache", ageMs: now - hit.at };
  }

  const live = await pullGameBoardLive(kind, etid, gmid);
  if (live) {
    const liveData = live.body?.data;
    if (kind === "detail" || (Array.isArray(liveData) && liveData.length)) {
      return live;
    }
  }

  const hlMarkets = boardFromHighlightCache(etid, gmid);
  if (hlMarkets?.length) {
    let data =
      kind === "detail"
        ? ensureDetailHeaderData(etid, gmid, hlMarkets)
        : await enrichMarketsWithEventMeta(etid, gmid, hlMarkets);
    if (kind !== "detail" && Array.isArray(data)) {
      const patched = patchSportsGamedataPayload({ status: 200, data }, etid);
      if (Array.isArray(patched?.data)) data = patched.data;
    }
    const outer = {
      success: true,
      status: 200,
      msg: "Success",
      data,
    };
    return { body: outer, feed: "highlight-seed", ageMs: 0 };
  }

  if (hit && ageSec <= config.highlightLastGoodTtl) {
    const body = adaptCachedBoardBody(kind, etid, gmid, hit.body);
    if (body) return { body, feed: "stale-miss", ageMs: now - hit.at };
  }
  return null;
}

function formatStimeLikeUpstream(d = new Date()) {
  // Match highlight style: "8/10/2026 5:48:00 PM" (no comma — moment-friendly)
  const pad = (n) => String(n).padStart(2, "0");
  let h = d.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()} ${h}:${pad(
    d.getMinutes()
  )}:${pad(d.getSeconds())} ${ampm}`;
}

const eventMetaByGmid = new Map();

function rememberEventMeta(meta) {
  if (!meta?.gmid) return;
  eventMetaByGmid.set(String(meta.gmid), { ...meta, at: Date.now() });
}

function recallEventMeta(gmid) {
  const hit = eventMetaByGmid.get(String(gmid));
  if (!hit) return null;
  if (Date.now() - hit.at > 30 * 60 * 1000) return null;
  return hit;
}

/** Public: track/country/race meta for racing settle when highlight leaf is gone. */
export function recallRacingEventMeta(gmid) {
  return recallEventMeta(gmid);
}

function pickEventMeta(row) {
  if (!row || typeof row !== "object") return null;
  const stime = row.stime || row.Stime || row.startTime || row.event_time || "";
  const ename = row.ename || row.eventName || row.name || "";
  if (!stime && !ename) return null;
  const meta = {
    stime: stime || "",
    ename: ename || "",
    cname: row.cname || row.competition || row.league || "",
    etid: row.etid != null ? row.etid : undefined,
    cid: row.cid != null ? row.cid : undefined,
    gmid: row.gmid != null ? row.gmid : undefined,
  };
  rememberEventMeta(meta);
  return meta;
}

function marketsHaveEventMeta(markets) {
  if (!Array.isArray(markets) || !markets.length) return false;
  return markets.some((m) => m && (m.stime || m.ename));
}

function applyEventMeta(markets, meta) {
  if (!meta || !Array.isArray(markets)) return markets;
  return markets.map((m) => {
    if (!m || typeof m !== "object") return m;
    return {
      ...m,
      stime: m.stime || meta.stime || "",
      ename: m.ename || meta.ename || "",
      cname: m.cname || meta.cname || "",
      etid: m.etid != null && m.etid !== "" ? m.etid : meta.etid,
      cid: m.cid != null && m.cid !== "" ? m.cid : meta.cid,
      gmid: m.gmid != null && m.gmid !== "" ? m.gmid : meta.gmid,
    };
  });
}

function metaFromHighlightCache(etid, gmid) {
  const full = highlightEventMetaFull(etid, gmid);
  if (!full?.ename && !full?.stime) return null;
  return {
    stime: full.stime || "",
    ename: full.ename || "",
    cname: full.cname || "",
    etid: full.etid != null ? full.etid : etid,
    cid: full.cid != null ? full.cid : undefined,
    gmid: full.gmid != null ? full.gmid : gmid,
  };
}

/** Remember country/track/race metas from nested highlight t1. */
function rememberHighlightTree(t1, etid) {
  if (!Array.isArray(t1)) return;
  for (const country of t1) {
    if (!country || typeof country !== "object") continue;
    pickEventMeta(country);
    const kids = country.children;
    if (!Array.isArray(kids) || !kids.length) continue;
    for (const venue of kids) {
      if (!venue || typeof venue !== "object") continue;
      pickEventMeta(venue);
      for (const race of venue.children || []) {
        if (!race || typeof race !== "object") continue;
        if (race.gmid == null && race.oldgmid == null) continue;
        // Force remapped racing meta into recall cache
        highlightEventMetaFull(etid || race.etid, race.gmid || race.oldgmid);
      }
    }
  }
}

async function metaFromMac(etid, gmid) {
  if (!config.macRelayUrl) return null;
  try {
    // Plain body — encrypted envelope sometimes hangs/empties on mac under load.
    const hit = await proxyToBase(
      config.macRelayUrl,
      `gamedetailPrivate?etid=${encodeURIComponent(etid)}&gmid=${encodeURIComponent(gmid)}`,
      {
        method: "POST",
        body: { etid: String(etid), gmid: String(gmid) },
        timeoutSec: 0.8,
      }
    );
    if (!hit?.body?.length) return null;
    const text = hit.body.toString("utf8");
    const outer = JSON.parse(text);
    let inner = outer;
    if (typeof outer?.data === "string") {
      inner = decryptPayload(outer.data);
    }
    const rows = Array.isArray(inner?.data)
      ? inner.data
      : Array.isArray(inner?.data?.t1)
        ? inner.data.t1
        : [];
    for (const row of rows) {
      const meta = pickEventMeta(row);
      if (meta) return meta;
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** Odds markets omit stime/ename → SPA shows "Invalid date". Merge from highlight/mac. */
async function enrichMarketsWithEventMeta(etid, gmid, markets) {
  if (marketsHaveEventMeta(markets)) {
    for (const m of markets) pickEventMeta(m);
    return markets;
  }
  let meta =
    recallEventMeta(gmid) || metaFromHighlightCache(etid, gmid);
  if (!meta) {
    meta = {
      stime: formatStimeLikeUpstream(),
      ename: "",
      cname: "",
      etid,
      gmid,
    };
    setImmediate(() => {
      metaFromMac(etid, gmid)
        .then((m) => {
          if (m) rememberEventMeta({ ...m, gmid: m.gmid || gmid });
        })
        .catch(() => {});
    });
  } else {
    rememberEventMeta({ ...meta, gmid: meta.gmid || gmid });
  }
  return applyEventMeta(markets, meta);
}

function relayHitUsable(hit, baseName) {
  if (!hit || !(hit.status >= 200 && hit.status < 500) || !hit.body?.length) {
    return false;
  }
  return !isUselessFeedBody(hit.body, baseName);
}

/**
 * Python live_api_proxy._casino_inner_payload parity:
 * lastresultsnew → { gType }, data2 → { type }.
 * Prevents upstream "GameType Required" when SPA body shape is odd / missing.
 */
function rewriteCasinoLiveOpts(subpath, opts = {}) {
  const baseName = String(subpath || "")
    .split("?")[0]
    .replace(/^\//, "");
  if (
    !/^(casino|vcasino)\/(data2|lastresultsnew)$/i.test(baseName)
  ) {
    return opts;
  }
  try {
    const u = new URL(String(subpath || ""), "http://local/");
    const data = bodyDataFromOpts(opts);
    const gtype = String(
      u.searchParams.get("gtype") ||
        data.gtype ||
        data.gType ||
        data.gameType ||
        data.type ||
        ""
    ).trim();
    if (!gtype) return opts;
    const isLast = /lastresultsnew$/i.test(baseName);
    const inner = isLast ? { gType: gtype } : { type: gtype };
    return {
      ...opts,
      body: { data: encryptPayload(inner) },
    };
  } catch {
    return opts;
  }
}

export async function proxyMacRelay(subpath, opts = {}) {
  const baseName = String(subpath || "")
    .split("?")[0]
    .replace(/^\//, "");
  const liveOpts = rewriteCasinoLiveOpts(subpath, opts);
  const isCasinoLive =
    /^(casino|vcasino)\/(data2|lastresultsnew)/i.test(baseName) ||
    /^vcasino\//i.test(baseName);
  const isCasinoList =
    baseName === "casino/alllist" ||
    baseName === "casino/tablelist" ||
    baseName === "casino/tablist" ||
    baseName === "casino/catlist" ||
    baseName === "casino/providers" ||
    baseName === "get_casino_table_list" ||
    baseName === "get_casino_list";
  const isCasinoPath =
    isCasinoLive ||
    isCasinoList ||
    baseName.startsWith("casino/") ||
    baseName.startsWith("vcasino/") ||
    // Home sports stripe lives on the casino PC relay (8787), not MAC.
    baseName === "get_latest_events";
  const path = ensureCasinoQuery(subpath, liveOpts);

  // Casino (+ latest-events stripe): primary 8787, hedge 8887 after 250ms.
  if (isCasinoPath) {
    const primary =
      config.casinoRelayUrl || config.macRelayUrl;
    const secondary =
      config.macRelayUrl && config.macRelayUrl !== primary
        ? config.macRelayUrl
        : config.casinoRelayUrl !== primary
          ? config.casinoRelayUrl
          : "";
    const isLatest = baseName === "get_latest_events";
    // Keep latest-events short — old 5–6.5s floor (+ plain retry) made /home wait ~10s
    // and painted sports before casino finished.
    const raceOpts = {
      ...liveOpts,
      timeoutSec: Math.min(
        Math.max(
          Number(liveOpts.timeoutSec) || 0,
          isLatest ? 1.2 : isCasinoLive ? 2 : 2.2
        ),
        isLatest ? 2.2 : isCasinoLive ? 2.5 : 2.8
      ),
    };
    return proxyToBaseHedged(primary, secondary, path, raceOpts);
  }

  return proxyToBase(config.macRelayUrl, path, liveOpts);
}

/** Extract SPA request data (plain or encrypted envelope). */
function bodyDataFromOpts(opts = {}) {
  let body = opts.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return {};
    }
  }
  if (!body || typeof body !== "object") return {};
  let data = body.data;
  if (typeof data === "string") {
    try {
      data = decryptPayload(data);
    } catch {
      data = null;
    }
  }
  if (data && typeof data === "object") return { ...body, ...data };
  return body;
}

function resolveTableGmid(data, baseName) {
  if (!/casino\/tablelist|get_casino_table_list/i.test(String(baseName || ""))) {
    return data?.gmid ?? data?.gameId ?? data?.cid;
  }
  const gmid = data?.gmid ?? data?.gameId ?? data?.cid;
  if (gmid == null || gmid === "") return 35;
  return gmid;
}

/** Prefer still .jpg tiles — GIFs on disk are often 10× larger and delay the lobby. */
function preferCasinoJpgPath(imgpath) {
  const s = String(imgpath || "").trim();
  if (!s || !/\.gif$/i.test(s)) return s;
  return s.replace(/\.gif$/i, ".jpg");
}

function rewriteCasinoListImgpaths(inner) {
  const data = inner?.data;
  if (!data || typeof data !== "object") return false;
  let changed = false;
  const lists = [];
  if (Array.isArray(data.t1)) lists.push(data.t1);
  if (Array.isArray(data.t2)) lists.push(data.t2);
  if (Array.isArray(data)) lists.push(data);
  for (const arr of lists) {
    for (const row of arr) {
      if (!row || typeof row !== "object") continue;
      for (const field of ["imgpath", "img", "thumb", "image", "icon"]) {
        if (row[field] == null || row[field] === "") continue;
        const next = preferCasinoJpgPath(row[field]);
        if (next !== String(row[field])) {
          row[field] = next;
          changed = true;
        }
      }
    }
  }
  return changed;
}

/** SPA casino-list always uses gmid 35 for Our Casino when body omits it. */
export function normalizeCasinoListBody(name, bodyBuf) {
  try {
    const n = String(name || "").split("?")[0].replace(/^\//, "");
    const text = Buffer.isBuffer(bodyBuf)
      ? bodyBuf.toString("utf8")
      : String(bodyBuf || "");
    if (!text || text.charAt(0) !== "{") return bodyBuf;
    const outer = JSON.parse(text);
    if (typeof outer?.data !== "string") return bodyBuf;
    const inner = decryptPayload(outer.data);
    if (!inner || typeof inner !== "object") return bodyBuf;
    let changed = false;
    // Home sports pills: Cricket (eid 4) must be the default active tab.
    if (/^tablist$/i.test(n)) {
      if (Array.isArray(inner.data)) {
        for (const row of inner.data) {
          if (!row || typeof row !== "object") continue;
          const want = Number(row.eid) === 4;
          if (Boolean(row.isdefault) !== want) {
            row.isdefault = want;
            changed = true;
          }
        }
      }
    } else if (/casino\/tablelist|get_casino_table_list|casino\/tablist/i.test(n)) {
      if (!inner.data || typeof inner.data !== "object" || Array.isArray(inner.data)) {
        inner.data = { t1: [], t2: [] };
        changed = true;
      } else {
        if (!Array.isArray(inner.data.t1)) {
          inner.data.t1 = [];
          changed = true;
        }
        if (!Array.isArray(inner.data.t2)) {
          inner.data.t2 = [];
          changed = true;
        }
      }
      if (/casino\/tablelist|get_casino_table_list/i.test(n)) {
        if (rewriteCasinoListImgpaths(inner)) changed = true;
      }
    } else if (
      /casino\/alllist|get_casino_list|casino\/catlist|casino\/providers|casino\/providerlist|casino\/slotlist/i.test(
        n
      )
    ) {
      if (!Array.isArray(inner.data)) {
        inner.data = [];
        changed = true;
      }
      if (rewriteCasinoListImgpaths(inner)) changed = true;
    } else if (/casino\/lastresultsnew|vcasino\/lastresultsnew/i.test(n)) {
      if (!inner.data || typeof inner.data !== "object" || Array.isArray(inner.data)) {
        inner.data = { res: [], res1: { cname: "" } };
        changed = true;
      } else {
        if (!Array.isArray(inner.data.res)) {
          inner.data.res = [];
          changed = true;
        }
        if (!inner.data.res1 || typeof inner.data.res1 !== "object") {
          inner.data.res1 = { cname: "" };
          changed = true;
        } else if (inner.data.res1.cname == null) {
          inner.data.res1.cname = "";
          changed = true;
        }
        // Python local_bets._cache_casino_results: force mid strings (scrape parity).
        for (const item of inner.data.res) {
          if (item && item.mid != null && typeof item.mid !== "string") {
            item.mid = String(item.mid).trim();
            changed = true;
          }
        }
      }
    }
    if (!changed) return bodyBuf;
    return Buffer.from(JSON.stringify(apiResponse(inner)));
  } catch {
    return bodyBuf;
  }
}

/**
 * SPA casino-list uses tablelist with { gmid, ismob } in body.
 * Upstream often needs the same fields on the query string.
 */
function ensureCasinoQuery(subpath, opts = {}) {
  const name = String(subpath || "");
  if (
    !/casino\/(data2|lastresultsnew|tablelist)|get_casino_table_list|vcasino\//i.test(
      name
    )
  ) {
    return subpath;
  }
  try {
    const u = new URL(name, "http://local/");
    const data = bodyDataFromOpts(opts);
    const basePath = u.pathname.replace(/^\//, "");
    const isCasinoLivePath =
      /casino\/(data2|lastresultsnew)|vcasino\/(data2|lastresultsnew)/i.test(
        basePath
      );
    const gtype =
      data.gtype ||
      data.gType ||
      data.gameType ||
      (isCasinoLivePath ? data.type : null);
    const ctype = data.ctype ?? (!isCasinoLivePath ? data.type : null);
    const gmid = resolveTableGmid(data, basePath);
    const ismob = data.ismob;
    if (gtype && !u.searchParams.get("gtype")) {
      u.searchParams.set("gtype", String(gtype));
    }
    if (ctype != null && ctype !== "" && !u.searchParams.get("ctype")) {
      u.searchParams.set("ctype", String(ctype));
    }
    if (gmid != null && gmid !== "" && !u.searchParams.get("gmid")) {
      u.searchParams.set("gmid", String(gmid));
    }
    if (ismob != null && ismob !== "" && !u.searchParams.get("ismob")) {
      u.searchParams.set("ismob", String(ismob));
    }
    return u.pathname.replace(/^\//, "") + u.search;
  } catch {
    return subpath;
  }
}

/** Cache key includes gmid/ctype/etid so lists don't collide. */
function feedCacheKey(subpath, opts = {}) {
  const base = String(subpath || "")
    .split("?")[0]
    .replace(/^\//, "");

  if (
    /highlighthome|get_highlight_open_data|get_tree_open_data/i.test(base)
  ) {
    try {
      const u = new URL(String(subpath || ""), "http://local/");
      const data = bodyDataFromOpts(opts);
      const etid =
        u.searchParams.get("etid") ||
        data.etid ||
        data.eid ||
        data.tabEventId ||
        "4";
      return `${base}|etid=${etid}`;
    } catch {
      return base;
    }
  }

  if (/casino\/tablist/i.test(base)) {
    try {
      const data = bodyDataFromOpts(opts);
      const type =
        data.type != null && data.type !== ""
          ? data.type
          : data.ctype != null && data.ctype !== ""
            ? data.ctype
            : "";
      return type === "" ? base : `${base}|type=${type}`;
    } catch {
      return base;
    }
  }

  if (/casino\/(slotlist|catlist|providerlist)/i.test(base)) {
    try {
      const data = bodyDataFromOpts(opts);
      const parts = [base];
      if (data.cid != null && data.cid !== "") parts.push("cid=" + data.cid);
      if (data.pid != null && data.pid !== "") parts.push("pid=" + data.pid);
      return parts.join("|");
    } catch {
      return base;
    }
  }

  if (
    !/casino\/tablelist|get_casino_table_list|casino\/data2|vcasino\/data2|lastresultsnew/i.test(
      base
    )
  ) {
    return base;
  }
  try {
    const u = new URL(String(subpath || ""), "http://local/");
    const data = bodyDataFromOpts(opts);
    const gmid = resolveTableGmid(data, base);
    const gtype =
      u.searchParams.get("gtype") ||
      data.gtype ||
      data.gType ||
      data.gameType ||
      (/casino\/(data2|lastresultsnew)|vcasino\/(data2|lastresultsnew)/i.test(
        base
      )
        ? data.type
        : "") ||
      "";
    const ctype = u.searchParams.get("ctype") || data.ctype || "";
    const parts = [base];
    if (gmid !== "" && gmid != null) parts.push("gmid=" + gmid);
    if (gtype) parts.push("gtype=" + gtype);
    if (ctype !== "" && ctype != null) parts.push("ctype=" + ctype);
    return parts.join("|");
  } catch {
    return base;
  }
}

export async function proxyLiveUpstream(subpath, opts = {}) {
  return proxyToBase(config.liveUpstreamUrl, ensureCasinoQuery(subpath, opts), {
    ...opts,
    timeoutSec: opts.timeoutSec ?? config.liveUpstreamTimeout,
  });
}

function rememberFeed(subpath, body, via, opts = {}) {
  const key = feedCacheKey(subpath, opts);
  if (!key || !body?.length) return;
  if (isUselessFeedBody(body, key)) return;
  feedLastGood.set(key, { at: Date.now(), body, via: via || "cache" });
}

function recallFeed(subpath, opts = {}) {
  const key = feedCacheKey(subpath, opts);
  const hit = feedLastGood.get(key);
  if (!hit?.body?.length) return null;
  const baseName = String(subpath || "").split("?")[0].replace(/^\//, "");
  const ttl = CASINO_LIST_FEEDS.has(baseName)
    ? CASINO_FEED_LAST_GOOD_TTL_MS
    : FEED_LAST_GOOD_TTL_MS;
  if (Date.now() - hit.at > ttl) return null;
  return {
    ...hit,
    status: 200,
    contentType: "application/json",
    via: "last-good:" + hit.via,
  };
}

/** Empty list / HTML 404 / reconnecting — do not treat as a good feed hit. */
function isUselessFeedBody(buf, name = "") {
  try {
    const text = Buffer.isBuffer(buf) ? buf.toString("utf8") : String(buf || "");
    if (!text || text.length < 2) return true;
    const trimmed = text.trim();
    if (trimmed.startsWith("<!") || trimmed.startsWith("<html")) return true;
    const outer = JSON.parse(text);
    if (outer?.data == null && outer?.success == null) return true;
    let inner = outer;
    if (typeof outer?.data === "string") {
      try {
        inner = decryptPayload(outer.data);
      } catch {
        return true;
      }
    }
    const st = inner?.status;
    if (
      st === "reconnecting" ||
      String(st || "").toLowerCase() === "reconnecting"
    ) {
      return true;
    }
    const n = String(name || "").split("|")[0].split("?")[0];
    const data = inner?.data;
    const stNum = Number(st);
    if (
      LIST_FEED_NAMES.has(n) &&
      (stNum >= 300 ||
        st === false ||
        data == null ||
        (Array.isArray(data) && data.length === 0))
    ) {
      return true;
    }
    if (
      (n === "casino/tablelist" ||
        n === "get_casino_table_list" ||
        n === "casino/tablist" ||
        n === "treedata" ||
        n === "get_tree_open_data" ||
        n === "highlighthomePrivate" ||
        n === "highlighthome" ||
        n === "get_highlight_open_data") &&
      data &&
      typeof data === "object" &&
      !Array.isArray(data)
    ) {
      const t1 = Array.isArray(data.t1) ? data.t1 : [];
      const t2 = Array.isArray(data.t2) ? data.t2 : [];
      if (!t1.length && !t2.length) return true;
    }
    // Reject Our-Casino clones cached under Live Casino tab gmids (111 Creedroomz…).
    if (
      (n === "casino/tablelist" || n === "get_casino_table_list") &&
      data &&
      typeof data === "object" &&
      !Array.isArray(data)
    ) {
      const keyGmid = String(name || "").match(/gmid=([^|]+)/)?.[1] || "";
      if (keyGmid && keyGmid !== "35" && keyGmid !== "45" && keyGmid !== "52") {
        const t1 = Array.isArray(data.t1) ? data.t1 : [];
        if (t1.length) {
          const gid35 = t1.filter((r) => String(r?.gid) === "35").length;
          if (gid35 > t1.length * 0.5) return true;
        }
      }
    }
    // lastresults: never cache GameType Required / empty res (poisons SPA strip).
    if (/casino\/lastresultsnew|vcasino\/lastresultsnew/i.test(n)) {
      if (stNum !== 200 && st !== true) return true;
      const res = data && typeof data === "object" ? data.res : null;
      if (!Array.isArray(res) || res.length === 0) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function isReconnectingEnvelope(buf) {
  try {
    const text = Buffer.isBuffer(buf) ? buf.toString("utf8") : String(buf || "");
    if (!text || text.length > 1200) return false;
    const outer = JSON.parse(text);
    if (typeof outer?.data !== "string") return false;
    const inner = decryptPayload(outer.data);
    const st = inner?.status;
    return (
      st === "reconnecting" || String(st || "").toLowerCase() === "reconnecting"
    );
  } catch {
    return false;
  }
}

async function acceptFeedHit(subpath, hit, via, opts = {}) {
  if (!hit || !(hit.status >= 200 && hit.status < 500) || !hit.body?.length) {
    return null;
  }
  const name = feedCacheKey(subpath, opts);
  if (isUselessFeedBody(hit.body, name)) return null;
  const baseName = String(subpath || "")
    .split("?")[0]
    .replace(/^\//, "");
  let body = normalizeCasinoListBody(baseName, hit.body);
  hit = body === hit.body ? hit : { ...hit, body };

  // L1 settle from RAW board (before suspend mutates non-covered markets)
  if (!LIST_FEED_NAMES.has(baseName)) {
    try {
      const { afterFeedProxy } = await import("./feedHooks.js");
      await afterFeedProxy(subpath, hit.body, opts?.body || null);
    } catch {
      /* ignore */
    }
  }

  // Cricket/football/tennis/TT: suspend uncovered markets for the SPA board
  if (
    baseName === "gamedata" ||
    baseName === "gamedataPrivate" ||
    baseName.startsWith("gamedata")
  ) {
    try {
      const text = Buffer.isBuffer(hit.body)
        ? hit.body.toString("utf8")
        : String(hit.body || "");
      const outer = JSON.parse(text);
      if (typeof outer?.data === "string") {
        const inner = decryptPayload(outer.data);
        if (inner && Number(inner.status) === 200 && Array.isArray(inner.data)) {
          let etid = "";
          let gmid = "";
          const q = String(subpath || "");
          const em = q.match(/[?&]etid=([^&]+)/i);
          const gm = q.match(/[?&]gmid=([^&]+)/i);
          if (em) etid = decodeURIComponent(em[1]);
          if (gm) gmid = decodeURIComponent(gm[1]);
          if ((!etid || !gmid) && opts?.body && typeof opts.body === "object") {
            try {
              const { apiRequestData } = await import("../utils/crypto.js");
              const data = apiRequestData(opts.body);
              etid = etid || String(data.etid || "");
              gmid = gmid || String(data.gmid || data.gameId || "");
            } catch {
              /* ignore */
            }
          }
          const patched = patchSportsGamedataPayload(inner, etid);
          if (patched !== inner) {
            hit = {
              ...hit,
              body: Buffer.from(
                JSON.stringify({ ...outer, data: encryptPayload(patched) }),
                "utf8"
              ),
            };
            // Placebet must see suspended board
            if (gmid) {
              try {
                const { storeSportBoard } = await import("./sportsSettle.js");
                storeSportBoard(gmid, etid || 4, patched.data);
              } catch {
                /* ignore */
              }
            }
          }
        }
      }
    } catch {
      /* keep original body */
    }
  }

  rememberFeed(subpath, hit.body, via, opts);
  return { ...hit, via };
}

function isScrapeSeedCache(cached) {
  return /scrape-seed/i.test(String(cached?.via || ""));
}

function scheduleFeedRefresh(subpath, opts = {}) {
  const key = feedCacheKey(subpath, opts);
  if (feedRefreshInflight.has(key)) return;
  const p = (async () => {
    try {
      const macOpts = {
        ...opts,
        timeoutSec: Math.min(
          Math.max(Number(opts.timeoutSec) || 0, 1.5),
          2.5
        ),
      };
      const hit = await proxyMacRelay(subpath, macOpts);
      await acceptFeedHit(subpath, hit, "mac-bg", opts);
    } catch {
      /* ignore */
    } finally {
      feedRefreshInflight.delete(key);
    }
  })();
  feedRefreshInflight.set(key, p);
}

/**
 * Prefer fresh last-good for list feeds (casino-list), then mac-relay,
 * then older last-good, then LIVE_UPSTREAM (short). Never block on empty stubs.
 */
export async function proxyFeed(subpath, opts = {}) {
  const name = String(subpath || "")
    .split("?")[0]
    .replace(/^\//, "");
  if (LOCAL_ONLY_FRONT.has(name)) return null;

  // Same live odds cache as /highlighthomePrivate — never block 2–5s on mac relay.
  if (name === "get_highlight_open_data") {
    const etid = String(
      bodyDataFromOpts(opts).etid ||
        String(subpath || "").match(/etid=([^&]+)/)?.[1] ||
        "4"
    );
    const hl = await fetchHighlight(etid);
    if (hl?.body) {
      const body = Buffer.from(JSON.stringify(apiResponse(hl.body)), "utf8");
      return {
        status: 200,
        contentType: "application/json",
        body,
        via: "highlight:" + (hl.feed || "cache"),
      };
    }
    return null;
  }

  // SPA home calls get_casino_table_list; same live path as casino/tablelist (one hop).
  if (name === "get_casino_table_list") {
    return proxyFeed("casino/tablelist", opts);
  }

  const isCasinoList = CASINO_LIST_FEEDS.has(name);
  const isList = LIST_FEED_NAMES.has(name);
  const isTablelist = name === "casino/tablelist";

  // Casino lobby thumbs: serve last-good / scrape-seed instantly; refresh live in bg.
  // Waiting on dead PC relay (~2s) every home load made the whole site feel slow.
  if (isCasinoList) {
    const cachedCasino = recallFeed(subpath, opts);
    if (cachedCasino) {
      scheduleFeedRefresh(subpath, opts);
      return { ...cachedCasino, via: "swr:" + cachedCasino.via };
    }

    // VIP/Premium (LC/45, LC/52) only: upstream often 400 after ~2–3s.
    // Flask falls back to Our Casino (gmid 35). Do NOT apply this to Live Casino
    // CS providers (Creedroomz 24, Evolution 5, Ezugi 1, …) or Virtual 19 — those
    // have their own tablelists; cloning 35 shows Goal2/Matka under wrong tabs.
    if (isTablelist && !opts._skipVipFallback) {
      const reqData = bodyDataFromOpts(opts);
      const gmidNum = Number(resolveTableGmid(reqData, name));
      if (gmidNum === 45 || gmidNum === 52) {
        const ismob =
          reqData.ismob != null && reqData.ismob !== ""
            ? Number(reqData.ismob) || 0
            : 1;
        const baseOpts = {
          method: "POST",
          body: { gmid: 35, ismob },
          _skipVipFallback: true,
        };
        let baseHit = recallFeed("casino/tablelist", baseOpts);
        if (!baseHit) {
          baseHit = await proxyFeed("casino/tablelist", baseOpts);
        }
        if (baseHit?.body?.length) {
          rememberFeed(subpath, baseHit.body, "vip-fallback-35", opts);
          // short bg probe in case VIP ever gets its own list
          scheduleFeedRefresh(subpath, { ...opts, timeoutSec: 1.2 });
          return { ...baseHit, via: "vip-fallback-35" };
        }
      }
    }

    const macOpts = {
      ...opts,
      timeoutSec: Math.min(
        Math.max(Number(opts.timeoutSec) || 0, isTablelist ? 1.4 : 2.2),
        isTablelist ? 1.8 : 2.8
      ),
    };
    const firstMac = await proxyMacRelay(subpath, macOpts);
    const okMac = await acceptFeedHit(subpath, firstMac, "mac-relay", opts);
    if (okMac) {
      // Seed VIP/Premium keys from Our Casino so /casino-list/LC/45 is instant next time.
      if (isTablelist) {
        const reqData = bodyDataFromOpts(opts);
        const gmidNum = Number(resolveTableGmid(reqData, name));
        if (gmidNum === 35) {
          const ismob =
            reqData.ismob != null && reqData.ismob !== ""
              ? Number(reqData.ismob) || 0
              : 1;
          for (const vip of [45, 52]) {
            rememberFeed(
              "casino/tablelist",
              okMac.body,
              "seed-from-35",
              { method: "POST", body: { gmid: vip, ismob } }
            );
          }
        }
      }
      return okMac;
    }
    if (config.liveUpstreamUrl) {
      const up = await proxyLiveUpstream(subpath, {
        ...opts,
        timeoutSec: Math.min(Number(opts.timeoutSec) || 2, 2),
      });
      const okUp = await acceptFeedHit(subpath, up, "live-upstream", opts);
      if (okUp) return okUp;
    }
    if (cachedCasino) {
      scheduleFeedRefresh(subpath, opts);
      return { ...cachedCasino, via: "swr:" + cachedCasino.via };
    }
    return null;
  }

  const cached = recallFeed(subpath, opts);
  // Any cache (live or scrape-seed): paint instantly. Dead mac/casino relay was adding
  // 1.2–2.2s on EVERY treedata/tablist/latest/casino home call.
  if (cached && isList) {
    scheduleFeedRefresh(subpath, opts);
    return { ...cached, via: "swr:" + cached.via };
  }

  const macTimeout = isList
    ? name === "get_latest_events"
      ? Math.min(Math.max(Number(opts.timeoutSec) || 0, 1.2), 2.2)
      : Math.min(Math.max(Number(opts.timeoutSec) || 0, 1.2), 1.8)
    : Math.max(
        Number(opts.timeoutSec) || 0,
        Math.max(config.sportsRelayFrameTimeout, 3.5)
      );

  const macOpts = { ...opts, timeoutSec: macTimeout };

  let firstMac = await proxyMacRelay(subpath, macOpts);
  let okMac = await acceptFeedHit(subpath, firstMac, "mac-relay", opts);
  if (okMac) return okMac;

  // Encrypted SPA body sometimes yields empty — plain retry.
  // NEVER plain-retry casino/tablelist (needs gmid in body).
  if (
    opts?.body &&
    PLAIN_RETRY_FEEDS.has(name) &&
    name !== "casino/tablelist" &&
    name !== "get_casino_table_list"
  ) {
    const plain = await proxyMacRelay(subpath, { ...macOpts, body: {} });
    okMac = await acceptFeedHit(subpath, plain, "mac-relay-plain", opts);
    if (okMac) return okMac;
  }

  if (cached) return cached;

  if (config.liveUpstreamUrl) {
    const liveOpts = {
      ...opts,
      timeoutSec: Math.min(
        Number(opts.timeoutSec) || config.liveUpstreamTimeout,
        2
      ),
    };
    const up = await proxyLiveUpstream(subpath, liveOpts);
    const okUp = await acceptFeedHit(subpath, up, "live-upstream", opts);
    if (okUp) return okUp;
    if (up && isReconnectingEnvelope(up.body)) {
      const up2 = await proxyLiveUpstream(subpath, {
        ...liveOpts,
        timeoutSec: 3,
      });
      const ok2 = await acceptFeedHit(subpath, up2, "live-upstream-retry", opts);
      if (ok2) return ok2;
    }
  }

  return null;
}

/** SPA-safe empty shapes when all feeds are down. */
export function stubFrontPayload(name) {
  const n = String(name || "").split("?")[0];
  if (
    n === "highlighthomePrivate" ||
    n === "highlighthome" ||
    n.startsWith("highlighthome")
  ) {
    return { success: true, status: 200, msg: "Success", data: { t1: [], t2: [] } };
  }
  if (n === "treedata" || n === "get_tree_open_data") {
    return { success: true, status: 200, msg: "Success", data: { t1: [], t2: [] } };
  }
  if (n === "tablist" || n === "get_latest_events" || n === "sports") {
    return { success: true, status: 200, msg: "Success", data: [] };
  }
  if (
    n === "casino/tablelist" ||
    n === "get_casino_table_list" ||
    n === "casino/tablist"
  ) {
    return { success: true, status: 200, msg: "Success", data: { t1: [], t2: [] } };
  }
  if (
    n === "casino/alllist" ||
    n === "get_casino_list" ||
    n === "casino/catlist" ||
    n === "casino/tabdata" ||
    n === "casino/providers" ||
    n === "casino/providerlist" ||
    n === "casino/slotlist"
  ) {
    return { success: true, status: 200, msg: "Success", data: [] };
  }
  if (
    n === "gamedata" ||
    n === "gamedataPrivate" ||
    n === "gamedetail" ||
    n === "gamedetailPrivate"
  ) {
    return { success: true, status: 200, msg: "Success", data: [] };
  }
  if (n === "getdata") {
    return { success: true, status: 200, msg: "ok", data: null };
  }
  if (n === "casino/lastresultsnew" || n === "vcasino/lastresultsnew") {
    // status must NOT be 200 — SPA `200==status` would replace icons with [].
    return {
      success: false,
      status: 100,
      msg: "GameType Required.",
      data: { res: [], res1: { cname: "" } },
    };
  }
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: null,
    _mern: "stub:" + n,
  };
}

export function encryptStub(name) {
  return apiResponse(stubFrontPayload(name));
}
