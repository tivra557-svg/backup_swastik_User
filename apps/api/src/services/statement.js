/**
 * Userpanel Account Statement + Result popup (fresh MERN).
 * Sports / Casino / DW / SoftAPI-TP — Asia/Kolkata calendar + scrape-style rem.
 */
import { query } from "../db/pool.js";
import { getUserByToken } from "./auth.js";
import { num } from "./exposure.js";
import {
  casinoBetStatementAmt,
  casinoStatementRem,
  groupCasinoStatementRows,
  popupBetWin,
} from "./casinoStatement.js";

const SPORT_TYPES = [
  "match",
  "match1",
  "fancy",
  "fancy1",
  "session",
  "khado",
  "oddeven",
  "bookmaker",
  "line",
  "bm",
  "fancy2",
  "meter",
];

const FANCY_TYPES = new Set([
  "fancy",
  "fancy1",
  "session",
  "khado",
  "oddeven",
  "fancy2",
  "meter",
]);

const ETID_SPORT_NAMES = {
  1: "Soccer",
  2: "Tennis",
  3: "Mixed Martial Arts",
  4: "Cricket",
  5: "Politics",
  6: "Boxing",
  7: "Mixed Martial Arts",
  8: "Table Tennis",
  10: "Horse Racing",
  15: "Basketball",
  18: "Volleyball",
  22: "Badminton",
  40: "Politics",
  65: "Greyhound",
  66: "Kabaddi",
  68: "Esoccer",
};

const IST = "Asia/Kolkata";

function fail(msg, status = 400) {
  return { success: false, status, msg, data: null };
}

function sportEtype(etid) {
  const n = Math.trunc(Number(etid) || 0);
  return ETID_SPORT_NAMES[n] || (n ? `Sport ${n}` : "Sports");
}

function isFancyLike(marketType, mname = "") {
  const mt = String(marketType || "").toLowerCase();
  if (FANCY_TYPES.has(mt)) return true;
  const mn = String(mname || "").toLowerCase();
  return mn === "normal" || mn === "ball by ball" || mn.includes("fancy");
}

/** Calendar day in Asia/Kolkata → UTC Date bounds. */
export function statementDayBounds(raw) {
  const parts = parseYmdParts(raw);
  const nowIst = istParts(new Date());
  const y = parts?.y ?? nowIst.y;
  const mo = parts?.mo ?? nowIst.mo;
  const d = parts?.d ?? nowIst.d;
  // IST = UTC+05:30 → day start/end as UTC instants
  const start = new Date(Date.UTC(y, mo - 1, d, 0, 0, 0) - 5.5 * 3600 * 1000);
  const end = new Date(Date.UTC(y, mo - 1, d, 23, 59, 59) - 5.5 * 3600 * 1000);
  return [start, end];
}

function parseYmdParts(raw) {
  if (raw == null || raw === "") return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return istParts(raw);
  }
  if (typeof raw === "number") {
    const ms = raw > 1e12 ? raw : raw * 1000;
    return istParts(new Date(ms));
  }
  const text = String(raw).trim();
  let m = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return { y: +m[1], mo: +m[2], d: +m[3] };
  m = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    // Prefer DD/MM when day>12, else MM/DD (picker often MM/DD)
    if (a > 12) return { y: +m[3], mo: b, d: a };
    if (b > 12) return { y: +m[3], mo: a, d: b };
    return { y: +m[3], mo: a, d: b };
  }
  const dt = new Date(text);
  if (!Number.isNaN(dt.getTime())) return istParts(dt);
  return null;
}

function istParts(dt) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const bits = Object.fromEntries(
    fmt.formatToParts(dt).map((p) => [p.type, p.value])
  );
  return { y: +bits.year, mo: +bits.month, d: +bits.day };
}

/** Scrape UI: MM/DD/YYYY hh:mm:ss A Asia/Kolkata */
export function statementDtValue(dt) {
  if (!dt) return "";
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return "";
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: IST,
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  // en-US → "08/12/2026, 07:45:00 PM" → "08/12/2026 07:45:00 PM"
  return fmt.format(d).replace(",", "");
}

function statementRow({
  amt,
  edt,
  rem,
  gmid = 0,
  gtype = "",
  mid = 0,
  rpopup = 0,
  dserver = "",
}) {
  return {
    amt: Math.round(Number(amt) * 100) / 100,
    edt: statementDtValue(edt),
    gmid: gmid ?? 0,
    gtype: String(gtype || ""),
    mid: mid ?? 0,
    rem: String(rem || ""),
    dserver: String(dserver || ""),
    rpopup: Number(rpopup) || 0,
  };
}

function fmtUrate(odds) {
  const n = num(odds);
  if (!(n > 0)) return "";
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return String(n)
    .replace(/(\.\d*?[1-9])0+$/, "$1")
    .replace(/\.0+$/, "");
}

/** Reject feed liquidity (e.g. 500000) as fancy size %. */
function fancyVolumePct(row) {
  const mt = String(row.market_type || "").toLowerCase();
  if (["oddeven", "session", "fancy1"].includes(mt)) return 100;
  const oname = String(row.oname || "").trim();
  const nat = String(row.nat || "").trim();
  if (oname && oname !== nat && !oname.startsWith("r:") && !oname.startsWith("k:")) {
    const vol = Number(oname);
    if (Number.isFinite(vol) && vol > 0 && vol < 10000) return vol;
  }
  if (String(row.otype || "back").toLowerCase() === "lay") {
    const stake = num(row.stake);
    const liab = num(row.liability);
    if (stake > 0 && liab > 0) {
      const pct = Math.round((liab * 10000) / stake) / 100;
      if (pct > 0 && pct < 10000) return pct;
    }
  }
  const odds = num(row.odds);
  if (odds > 0 && odds < 10000) return odds;
  return 100;
}

function binaryFancyRateProfit(stake, rate) {
  const r = Number(rate) || 0;
  const s = Number(stake) || 0;
  if (r >= 1.01 && r < 50) return s * (r - 1);
  return (r * s) / 100;
}

/** Fancy statement P/L — never inflate from liquidity oname. */
export function fancyStatementAmt(row) {
  const st = String(row.status || "").toLowerCase();
  if (st !== "won" && st !== "lost") return null;
  const stake = num(row.stake);
  const otype = String(row.otype || "back").toLowerCase();
  const mt = String(row.market_type || "").toLowerCase();
  if (["oddeven", "session", "fancy1"].includes(mt)) {
    const rate = num(row.odds) || fancyVolumePct(row);
    const profit = binaryFancyRateProfit(stake, rate);
    if (otype === "back") {
      return Math.round((st === "won" ? profit : -stake) * 100) / 100;
    }
    return Math.round((st === "won" ? stake : -profit) * 100) / 100;
  }
  const pct = fancyVolumePct(row);
  if (st === "won") {
    return Math.round((otype === "lay" ? stake : (pct * stake) / 100) * 100) / 100;
  }
  return Math.round((otype === "lay" ? (-pct * stake) / 100 : -stake) * 100) / 100;
}

export function sportsStatementAmt(row) {
  const mt = String(row.market_type || "").toLowerCase();
  if (FANCY_TYPES.has(mt) || isFancyLike(mt, row.mname)) {
    return fancyStatementAmt(row);
  }
  const st = String(row.status || "").toLowerCase();
  if (st === "won") return Math.round(num(row.profit) * 100) / 100;
  if (st === "lost") {
    // Match/BM lost: back → −stake; lay → −liability. Meter/casino-like meter uses liability.
    if (mt === "meter" || String(row.otype || "").toLowerCase() === "lay") {
      const liab = num(row.liability);
      if (liab > 0) return Math.round(-liab * 100) / 100;
    }
    return Math.round(-Math.abs(num(row.stake || row.liability)) * 100) / 100;
  }
  return null;
}

export function sportsStatementRem({
  etid,
  eventName,
  mname,
  nat,
  marketType,
  odds = null,
}) {
  const etype = sportEtype(etid);
  const ename = String(eventName || "").trim() || String(nat || "").trim() || "Event";
  const gtype = String(marketType || "").trim().toLowerCase();
  const market = String(mname || "").trim() || gtype || "Market";
  const selection = String(nat || "").trim();
  if (isFancyLike(gtype, market) && selection) {
    const urate = fmtUrate(odds);
    const midPart = `${market}/${selection}`;
    if (urate) return `${etype} / ${ename} / ${midPart} / ${urate}`;
    return `${etype} / ${ename} / ${midPart}`;
  }
  if (selection) return `${etype} / ${ename} / ${market} / ${selection}`;
  return `${etype} / ${ename} / ${market}`;
}

function sportsClickMid({ mid, sid, marketType, mname }) {
  const midN = Math.trunc(num(mid));
  const sidN = Math.trunc(num(sid));
  if (isFancyLike(marketType, mname) && midN > 0 && sidN > 0) {
    // Keep as string so SPA does not lose precision / scopes fancy line.
    return `${midN}${sidN}`;
  }
  return midN > 0 ? midN : 0;
}

function groupSportsStatementRows(items) {
  const grouped = new Map();
  const order = [];

  for (const it of items) {
    const gmid = String(it.gmid || "").trim();
    const mid = Math.trunc(num(it.mid));
    const sid = Math.trunc(num(it.sid));
    const fancy = isFancyLike(it.market_type, it.mname);
    let key;
    if (!gmid || mid <= 0) key = `passthrough:${order.length}:${gmid}:${mid}`;
    else if (fancy) key = `${gmid.toLowerCase()}|${mid}|${sid}`;
    else key = `${gmid.toLowerCase()}|${mid}`;

    const amt = Math.round(num(it.amt) * 100) / 100;
    if (!grouped.has(key)) {
      grouped.set(key, { ...it, amt, _bet_count: 1 });
      order.push(key);
    } else {
      const prev = grouped.get(key);
      prev.amt = Math.round((prev.amt + amt) * 100) / 100;
      prev._bet_count = (prev._bet_count || 1) + 1;
      const edtNew = String(it.edt || "");
      const edtOld = String(prev.edt || "");
      if (edtNew && edtNew > edtOld) prev.edt = it.edt;
    }
  }

  const out = [];
  for (const key of order) {
    const it = grouped.get(key);
    const multi = (it._bet_count || 1) > 1;
    const rem = sportsStatementRem({
      etid: it.etid,
      eventName: it.event_name,
      mname: it.mname,
      nat: it.nat,
      marketType: it.market_type,
      odds: multi ? null : it.odds,
    });
    const clickMid = sportsClickMid({
      mid: it.mid,
      sid: it.sid,
      marketType: it.market_type,
      mname: it.mname,
    });
    const row = statementRow({
      amt: it.amt,
      edt: it.edt,
      rem,
      gmid: it.gmid,
      gtype: String(it.market_type || "match"),
      mid: typeof clickMid === "string" ? clickMid : Math.trunc(num(it.mid)) || 0,
      rpopup: it.gmid && clickMid ? 1 : 0,
      dserver: "ss",
    });
    out.push(row);
  }
  return out;
}

async function openingPts(userId, dateFrom, reportType, rowAmts) {
  const balRes = await query(`SELECT balance FROM users WHERE id = $1`, [userId]);
  const closing = num(balRes.rows[0]?.balance);
  const net = rowAmts.reduce((s, a) => s + num(a), 0);

  if (reportType === "1") {
    try {
      const prior = await query(
        `SELECT balance_after
         FROM wallet_transactions
         WHERE user_id = $1
           AND created_at < $2
           AND COALESCE(status::text, 'approved') = 'approved'
           AND txn_type::text <> 'adjustment'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [userId, dateFrom]
      );
      if (prior.rows[0]?.balance_after != null) {
        return Math.round(num(prior.rows[0].balance_after) * 100) / 100;
      }
    } catch {
      /* column may differ — fall through */
    }
  }
  return Math.round((closing - net) * 100) / 100;
}

function tpRemWithOutcome(rem, amt) {
  const base = String(rem || "").trim();
  const n = num(amt);
  const tag = n >= 0 ? "Credit" : "Debit";
  if (!base) return tag;
  if (/\b(Credit|Debit)\b/i.test(base)) return base;
  return `${base} / ${tag}`;
}

function enrichTpRemFromBetJson(rem, betJson, mid, netAmt) {
  let item = {};
  try {
    if (typeof betJson === "string" && betJson.trim()) item = JSON.parse(betJson);
    else if (betJson && typeof betJson === "object") item = betJson;
  } catch {
    item = {};
  }
  const placed =
    String(item._softapi_placed_on || item.placed_on || item.selection || "").trim();
  const winner = String(item._softapi_winner || item.winner || item.result || "").trim();
  const bits = [String(rem || "").trim()];
  if (placed) {
    bits.push(placed.toLowerCase().startsWith("placed") ? placed : `Placed on ${placed}`);
  }
  if (winner) {
    bits.push(winner.toLowerCase().startsWith("winner") ? winner : `Winner ${winner}`);
  }
  if (mid && !bits.some((b) => /R\.No/i.test(b))) {
    bits.splice(1, 0, `R.No : ${mid}`);
  }
  return tpRemWithOutcome(bits.filter(Boolean).join(" / "), netAmt);
}

function groupTpCasinoRows(rows) {
  const grouped = new Map();
  const order = [];
  for (const r of rows) {
    const mid = String(r.mid || "").trim();
    const gmid = String(r.gmid || "").trim().toLowerCase();
    const key = mid && mid !== "0" ? `mid:${mid}` : `row:${order.length}:${gmid}`;
    const amt = Math.round(num(r.amt) * 100) / 100;
    if (!grouped.has(key)) {
      grouped.set(key, { ...r, amt });
      order.push(key);
    } else {
      const prev = grouped.get(key);
      prev.amt = Math.round((prev.amt + amt) * 100) / 100;
      prev.rem = tpRemWithOutcome(
        String(prev.rem || r.rem || "").replace(/\s*\/\s*(Credit|Debit)\s*$/i, ""),
        prev.amt
      );
    }
  }
  return order.map((k) => grouped.get(k));
}

export async function getAccountStatement(token, req) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);

  let reportType = String(req.type ?? "").trim();
  if (!reportType || reportType === "-1") {
    return { success: false, status: 100, msg: "type is empty.", data: null };
  }
  try {
    reportType = String(Math.trunc(Number(reportType)));
  } catch {
    /* keep */
  }
  if (!["1", "2", "3", "4"].includes(reportType)) {
    return {
      success: false,
      status: 100,
      msg: "Select Report Type !",
      data: null,
    };
  }

  const rawFrom = req.dateFrom ?? req.fromDate;
  const rawTo = req.dateTo ?? req.toDate;
  let dateFrom;
  let dateTo;
  if (rawFrom == null || rawFrom === "") {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    [dateFrom] = statementDayBounds(d);
  } else {
    [dateFrom] = statementDayBounds(rawFrom);
  }
  if (rawTo == null || rawTo === "") {
    [, dateTo] = statementDayBounds(new Date());
  } else {
    [, dateTo] = statementDayBounds(rawTo);
  }

  const uid = auth.user.id;
  let rows = [];

  if (reportType === "1") {
    const r = await query(
      `SELECT txn_type, amount, remark, created_at
       FROM wallet_transactions
       WHERE user_id = $1
         AND created_at >= $2 AND created_at <= $3
         AND COALESCE(status::text, 'approved') = 'approved'
         AND txn_type::text = ANY($4::text[])
       ORDER BY created_at ASC, id ASC`,
      [
        uid,
        dateFrom,
        dateTo,
        ["deposit", "withdraw", "withdrawal", "bonus", "commission"],
      ]
    );
    for (const row of r.rows) {
      const t = String(row.txn_type || "").toLowerCase();
      let amt = num(row.amount);
      if (t === "withdraw" || t === "withdrawal") amt = -Math.abs(amt);
      else amt = Math.abs(amt);
      rows.push(
        statementRow({
          amt,
          edt: row.created_at,
          rem: row.remark || row.txn_type || "Transaction",
          gtype: row.txn_type || "",
        })
      );
    }
  } else if (reportType === "2") {
    const r = await query(
      `SELECT gmid, mid, sid, nat, mname, market_type, event_name, etid, odds, status,
              profit, liability, placed_at, settled_at, stake, otype, oname
       FROM bets
       WHERE user_id = $1
         AND lower(COALESCE(market_type::text, '')) = ANY($2::text[])
         AND status IN ('won', 'lost')
         AND COALESCE(settled_at, placed_at) >= $3
         AND COALESCE(settled_at, placed_at) <= $4
       ORDER BY COALESCE(settled_at, placed_at) ASC, id ASC`,
      [uid, SPORT_TYPES, dateFrom, dateTo]
    );
    const sportItems = [];
    for (const row of r.rows) {
      const amt = sportsStatementAmt(row);
      if (amt == null) continue;
      sportItems.push({
        amt,
        edt: row.settled_at || row.placed_at,
        gmid: row.gmid,
        mid: row.mid,
        sid: row.sid,
        etid: row.etid,
        event_name: row.event_name,
        mname: row.mname,
        nat: row.nat,
        market_type: row.market_type,
        odds: row.odds,
        otype: row.otype,
      });
    }
    rows = groupSportsStatementRows(sportItems);
  } else if (reportType === "3") {
    const r = await query(
      `SELECT gmid, mid, sid, nat, mname, market_type, event_name, status,
              profit, liability, placed_at, settled_at, stake, otype,
              result_nat, settle_remark
       FROM bets
       WHERE user_id = $1
         AND NOT (lower(COALESCE(market_type::text, '')) = ANY($2::text[]))
         AND status IN ('won', 'lost')
         AND COALESCE(settled_at, placed_at) >= $3
         AND COALESCE(settled_at, placed_at) <= $4
       ORDER BY COALESCE(settled_at, placed_at) ASC, id ASC`,
      [uid, SPORT_TYPES, dateFrom, dateTo]
    );
    let stmtRows = [];
    for (const row of r.rows) {
      const amt = casinoBetStatementAmt(row);
      if (amt == null) continue;
      const gtype = String(row.market_type || row.gmid || "");
      const rem = casinoStatementRem({
        gtype,
        mid: row.mid,
        nat: String(row.nat || ""),
      });
      stmtRows.push({
        ...statementRow({
          amt,
          edt: row.settled_at || row.placed_at,
          rem,
          gmid: row.gmid || gtype,
          gtype,
          mid: row.mid,
          rpopup: Math.trunc(num(row.mid)) > 0 ? 1 : 0,
          dserver: "cs",
        }),
        nat: row.nat,
        market_type: row.market_type,
        result_nat: row.result_nat,
        settle_remark: row.settle_remark,
      });
    }
    stmtRows = groupCasinoStatementRows(stmtRows);
    rows = stmtRows.map((r) => ({
      ...r,
      dserver: r.dserver || "cs",
      edt: r.edt && String(r.edt).includes("/") ? r.edt : statementDtValue(r.edt),
    }));
  } else if (reportType === "4") {
    try {
      const r = await query(
        `SELECT gmid, mid, game_name, provider_code, stake, profit, status,
                placed_at, settled_at, bet_json
         FROM third_party_casino_bets
         WHERE user_id = $1
           AND status IN ('won', 'lost', 'settled')
           AND COALESCE(settled_at, placed_at) >= $2
           AND COALESCE(settled_at, placed_at) <= $3
         ORDER BY COALESCE(settled_at, placed_at) ASC, id ASC`,
        [uid, dateFrom, dateTo]
      );
      for (const row of r.rows) {
        const st = String(row.status || "").toLowerCase();
        let amt;
        if (st === "won") amt = Math.round(num(row.profit) * 100) / 100;
        else if (st === "lost") amt = Math.round(-Math.abs(num(row.stake)) * 100) / 100;
        else if (st === "settled") amt = Math.round(num(row.profit) * 100) / 100;
        else continue;
        let rem = String(row.game_name || "").trim();
        const midS = String(row.mid || "").trim();
        if (rem && !/R\.No/i.test(rem) && midS) {
          const brand = String(row.provider_code || "SoftAPI").trim();
          rem = [rem, `R.No : ${midS}`, brand].filter(Boolean).join(" / ");
        } else if (!rem) {
          rem = String(row.provider_code || "Third-Party Casino");
        }
        rem = enrichTpRemFromBetJson(rem, row.bet_json, midS, amt);
        const rowOut = statementRow({
          amt,
          edt: row.settled_at || row.placed_at,
          rem,
          // SoftAPI gmid/mid must stay strings (19-digit rounds exceed JS safe int).
          gmid: row.gmid != null && String(row.gmid) !== "" ? String(row.gmid) : "0",
          gtype: "tp",
          mid: midS && midS !== "0" ? midS : "0",
          rpopup: midS && midS !== "0" ? 1 : 0,
          dserver: "tp",
        });
        if (row.provider_code) rowOut.ctype = String(row.provider_code);
        rows.push(rowOut);
      }
      rows = groupTpCasinoRows(rows);
    } catch (e) {
      if (e?.code !== "42P01") console.warn("[accountstatement] tp:", e.message);
      rows = [];
    }
  }

  const ope = await openingPts(
    uid,
    dateFrom,
    reportType,
    rows.map((r) => r.amt)
  );

  return {
    success: true,
    status: 200,
    msg: rows.length ? "Success" : "No Record Found.",
    data: {
      t1: { ope },
      t2: rows,
    },
  };
}

async function loadLoginMeta(userId, when) {
  const tables = [
    "user_login_logs",
    "login_activity",
    "user_activity_logs",
    "user_logins",
  ];
  for (const table of tables) {
    try {
      const r = await query(
        `SELECT ip_address, detail_json, user_agent, created_at
         FROM ${table}
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 40`,
        [userId]
      );
      if (!r.rows.length) continue;
      let chosen = r.rows[0];
      if (when) {
        const t = new Date(when).getTime();
        for (const row of r.rows) {
          if (row.created_at && new Date(row.created_at).getTime() <= t) {
            chosen = row;
            break;
          }
        }
      }
      let detail = chosen.detail_json || {};
      if (typeof detail === "string") {
        try {
          detail = JSON.parse(detail);
        } catch {
          detail = {};
        }
      }
      const ip = String(
        chosen.ip_address || detail.ip || detail.client_ip || ""
      ).trim();
      const bdetail = String(
        detail.bdetail || detail.user_agent || chosen.user_agent || ""
      ).trim();
      return { ip, bdetail };
    } catch {
      /* table missing */
    }
  }
  return { ip: "", bdetail: "" };
}

function isPlacesMname(mname) {
  const u = String(mname || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "_");
  return (
    u.includes("PLACE") ||
    u.includes("TOP_2") ||
    u.includes("TOP_3") ||
    u.includes("TOP_4") ||
    u.includes("TOP2") ||
    u.includes("TOP3") ||
    u.includes("TOP4") ||
    /TOP\s*[2-4]/i.test(String(mname || ""))
  );
}

/** Casino remark popup must not fall through to sports mid lookup. */
function isCasinoStatementGtype(gtype) {
  const g = String(gtype || "")
    .trim()
    .toLowerCase();
  if (!g || g === "tp" || g === "ss" || g === "cs") return false;
  if (SPORT_TYPES.includes(g) || FANCY_TYPES.has(g)) return false;
  return true;
}

function popupBhav(row) {
  const mt = String(row.market_type || "").toLowerCase();
  if (["oddeven", "session", "fancy1"].includes(mt)) return "";
  if (FANCY_TYPES.has(mt) || isFancyLike(mt, row.mname)) {
    const v = fancyVolumePct(row);
    if (!(v > 0) || v >= 10000) return "";
    return v;
  }
  const odds = num(row.odds);
  return odds > 0 ? odds : "";
}

/**
 * Bets for one clicked sports market/session only.
 * Fancy compound parent||sid first; match/BM exact mid; never LIKE prefix.
 */
async function loadSportsPopupBets(userId, { mid, gmid = "", gtype = "" } = {}) {
  const midS = String(mid ?? "").trim();
  if (!userId || !midS || midS === "0" || midS === "null") return [];
  const midI = Math.trunc(num(midS));
  const safeExact = midI > 0 && String(midI) === midS;
  const gmidS = String(gmid || "").trim();
  let gtypeS = String(gtype || "")
    .trim()
    .toLowerCase();
  if (["tp", "0", "all", "-1", "ss", "cs"].includes(gtypeS)) gtypeS = "";

  const cols = `id, gmid, mid, sid, nat, mname, market_type, event_name, etid,
            odds, status, profit, liability, stake, otype, oname,
            placed_at, settled_at, client_ip, result_nat, settle_remark
            ${await resultRunSelectFragment()}`;

  async function runCompound(useGmid) {
    const params = [userId, midS];
    let sql = `SELECT ${cols} FROM bets
      WHERE user_id = $1
        AND (mid::text || COALESCE(sid::text, '')) = $2
        AND status IN ('won', 'lost', 'void', 'cancelled', 'pending', 'matched')`;
    if (useGmid && gmidS && gmidS !== "0") {
      params.splice(1, 0, gmidS);
      sql = `SELECT ${cols} FROM bets
        WHERE user_id = $1
          AND gmid::text = $2
          AND (mid::text || COALESCE(sid::text, '')) = $3
          AND status IN ('won', 'lost', 'void', 'cancelled', 'pending', 'matched')`;
    }
    sql += ` ORDER BY placed_at ASC, id ASC LIMIT 80`;
    const r = await query(sql, params);
    return r.rows || [];
  }

  async function runExact({ useGmid, useGtype }) {
    if (!safeExact) return [];
    const params = [userId];
    let sql = `SELECT ${cols} FROM bets WHERE user_id = $1 AND mid::text = $2
      AND status IN ('won', 'lost', 'void', 'cancelled', 'pending', 'matched')`;
    params.push(String(midI));
    if (useGmid && gmidS && gmidS !== "0") {
      params.length = 1;
      params.push(gmidS, String(midI));
      sql = `SELECT ${cols} FROM bets WHERE user_id = $1 AND gmid::text = $2 AND mid::text = $3
        AND status IN ('won', 'lost', 'void', 'cancelled', 'pending', 'matched')`;
    }
    if (useGtype && gtypeS) {
      params.push(gtypeS, gtypeS);
      sql += ` AND (lower(market_type::text) = $${params.length - 1} OR lower(gmid::text) = $${params.length})`;
    }
    sql += ` ORDER BY placed_at ASC, id ASC LIMIT 80`;
    const r = await query(sql, params);
    return r.rows || [];
  }

  // Fancy remark click = compound mid||sid first (never other sessions).
  let rows = await runCompound(true);
  if (!rows.length) rows = await runCompound(false);
  if (!rows.length && safeExact) {
    rows = await runExact({ useGmid: true, useGtype: true });
    if (!rows.length && gtypeS) {
      rows = await runExact({ useGmid: true, useGtype: false });
    }
    if (!rows.length && gmidS && gmidS !== "0") {
      rows = await runExact({ useGmid: false, useGtype: false });
    }
  }
  return rows;
}

async function getSportsAccstatePopup(token, req) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);

  const gmid = String(req.gmid || req.gameId || "").trim();
  const midRaw = req.mid ?? req.marketId;
  const midS = String(midRaw ?? "").trim();
  const gtype = String(req.gtype || req.gType || "").trim();
  if (!midS || midS === "0" || midS === "null") {
    return fail("No Record Found.", 300);
  }

  const rows = await loadSportsPopupBets(auth.user.id, {
    mid: midS,
    gmid,
    gtype,
  });
  if (!rows.length) return fail("No Record Found.", 300);

  const first = rows[0];
  const etype = sportEtype(first.etid);
  const ename = String(first.event_name || "").trim() || String(first.gmid || "");
  const mname = String(first.mname || first.market_type || "").trim();
  const fname = String(first.nat || "").trim();

  let stime = "";
  for (const row of rows) {
    const when = row.settled_at || row.placed_at;
    if (when) {
      stime = statementDtValue(when);
      break;
    }
  }

  let winnat = "";
  let fancyRows = false;
  for (const row of rows) {
    const mt = String(row.market_type || "").toLowerCase();
    if (FANCY_TYPES.has(mt) || isFancyLike(mt, row.mname)) {
      fancyRows = true;
      if (row.result_run != null && String(row.result_run).trim() !== "") {
        winnat = fmtUrate(row.result_run);
        if (winnat) break;
      }
    }
  }
  if (!fancyRows && !winnat) {
    for (const row of rows) {
      const rn = String(row.result_nat || "").trim();
      if (rn) {
        winnat = rn;
        break;
      }
    }
  }
  // HR / GH MATCH_ODDS: always the race winner — never blank because this slip lost.
  if (
    !fancyRows &&
    (Number(first.etid) === 10 || Number(first.etid) === 65) &&
    !isPlacesMname(mname)
  ) {
    const gm = String(first.gmid || gmid || "").trim();
    const midI = Math.trunc(num(first.mid));
    if (!winnat) {
      try {
        const { recallRaceResult } = await import("./racing/racingSettle.js");
        const hit = recallRaceResult(gm);
        if (hit?.winner) winnat = String(hit.winner).trim();
      } catch {
        /* ignore */
      }
    }
    if (!winnat && gm && midI > 0) {
      try {
        const anyRn = await query(
          `SELECT result_nat
           FROM bets
           WHERE gmid::text = $1::text
             AND (
               mid::bigint = $2::bigint
               OR upper(COALESCE(mname, '')) LIKE '%MATCH_ODDS%'
               OR lower(COALESCE(market_type, '')) IN ('match', 'match1')
             )
             AND result_nat IS NOT NULL AND BTRIM(result_nat) <> ''
           ORDER BY CASE WHEN mid::bigint = $2::bigint THEN 0 ELSE 1 END,
                    CASE WHEN upper(COALESCE(mname, '')) LIKE '%MATCH_ODDS%' THEN 0 ELSE 1 END,
                    id DESC
           LIMIT 1`,
          [gm, midI]
        );
        const rn = String(anyRn.rows?.[0]?.result_nat || "").trim();
        if (rn) winnat = rn.includes(",") ? rn.split(",")[0].trim() : rn;
      } catch {
        /* ignore */
      }
    }
    if (!winnat && gm && midI > 0) {
      try {
        const wonBack = await query(
          `SELECT nat
           FROM bets
           WHERE gmid::text = $1::text AND mid::bigint = $2::bigint
             AND status = 'won'
             AND lower(COALESCE(otype, 'back')) NOT LIKE '%lay%'
             AND nat IS NOT NULL AND BTRIM(nat) <> ''
           ORDER BY id DESC
           LIMIT 1`,
          [gm, midI]
        );
        const nat = String(wonBack.rows?.[0]?.nat || "").trim();
        if (nat) winnat = nat;
      } catch {
        /* ignore */
      }
    }
  }
  // Lost-only slips often have blank result_nat (settle stamped sids only).
  // Recover Winner for A/C Result popup without changing settlement.
  if (!winnat && !fancyRows) {
    for (const row of rows) {
      if (String(row.status || "").toLowerCase() !== "won") continue;
      if (String(row.otype || "back").toLowerCase().includes("lay")) continue;
      const nat = String(row.nat || "").trim();
      if (nat) {
        winnat = nat;
        break;
      }
    }
  }
  if (!winnat && !fancyRows) {
    const gm = String(first.gmid || gmid || "").trim();
    const midI = Math.trunc(num(first.mid));
    if (gm && gm !== "0" && midI > 0) {
      try {
        const wonBack = await query(
          `SELECT nat
           FROM bets
           WHERE gmid::text = $1 AND mid = $2
             AND status = 'won'
             AND lower(COALESCE(otype, 'back')) NOT LIKE '%lay%'
             AND nat IS NOT NULL AND BTRIM(nat) <> ''
           ORDER BY id DESC
           LIMIT 1`,
          [gm, midI]
        );
        const nat = String(wonBack.rows?.[0]?.nat || "").trim();
        if (nat) winnat = nat;
      } catch {
        /* ignore */
      }
    }
  }
  if (!winnat && !fancyRows) {
    const gm = String(first.gmid || gmid || "").trim();
    if (gm && gm !== "0") {
      try {
        const placesWant = isPlacesMname(mname);
        // Any user — race Winner is shared; lost slips often blank for this user only.
        const sib = await query(
          `SELECT result_nat, mname, market_type
           FROM bets
           WHERE gmid::text = $1
             AND result_nat IS NOT NULL
             AND BTRIM(result_nat) <> ''
           ORDER BY
             CASE
               WHEN $2::boolean AND (
                 upper(COALESCE(mname, '')) LIKE '%PLACE%'
                 OR upper(COALESCE(mname, '')) LIKE '%TOP%_FINISH%'
                 OR upper(COALESCE(mname, '')) LIKE 'TOP %'
               ) THEN 0
               WHEN NOT $2::boolean AND upper(COALESCE(mname, '')) LIKE '%MATCH_ODDS%' THEN 0
               WHEN NOT $2::boolean AND lower(COALESCE(market_type, '')) IN ('match', 'match1') THEN 1
               WHEN NOT $2::boolean AND upper(COALESCE(mname, '')) LIKE '%MATCH_BET%' THEN 2
               ELSE 3
             END,
             cardinality(string_to_array(BTRIM(result_nat), ',')) DESC,
             id DESC
           LIMIT 8`,
          [gm, placesWant]
        );
        for (const s of sib.rows || []) {
          const rn = String(s.result_nat || "").trim();
          if (!rn) continue;
          // Places lists are "1st, 2nd, 3rd" — MATCH_ODDS Winner = first name.
          if (!placesWant && rn.includes(",")) {
            winnat = rn.split(",")[0].trim();
          } else {
            winnat = rn;
          }
          if (winnat) break;
        }
      } catch {
        /* ignore */
      }
    }
  }
  // CBTF PLACE often stamped race-winner only first — prefer longer sibling list.
  if (!fancyRows && isPlacesMname(mname) && winnat && !winnat.includes(",")) {
    const gm = String(first.gmid || gmid || "").trim();
    if (gm && gm !== "0") {
      try {
        const sib = await query(
          `SELECT result_nat
           FROM bets
           WHERE gmid::text = $1
             AND result_nat IS NOT NULL
             AND BTRIM(result_nat) <> ''
             AND position(',' in result_nat) > 0
             AND (
               upper(COALESCE(mname, '')) LIKE '%PLACE%'
               OR upper(COALESCE(mname, '')) LIKE '%TOP%FINISH%'
             )
           ORDER BY cardinality(string_to_array(BTRIM(result_nat), ',')) DESC, id DESC
           LIMIT 1`,
          [gm]
        );
        const longer = String(sib.rows?.[0]?.result_nat || "").trim();
        if (longer) winnat = longer;
      } catch {
        /* ignore */
      }
    }
  }
  // CBTF IN with Places: recover Winner from live board JSON when DB still blank/short.
  if (
    !fancyRows &&
    Number(first.etid) === 10 &&
    (!winnat || (isPlacesMname(mname) && !winnat.includes(",")))
  ) {
    const gm = String(first.gmid || gmid || "").trim();
    try {
      const { isCbtfGmid, buildCbtfGamedata } = await import("./racing/cbtfHr.js");
      if (gm && isCbtfGmid(gm)) {
        const board = buildCbtfGamedata(gm, { liveStatus: false });
        const markets = board?.data || [];
        const placesWant = isPlacesMname(mname);
        const midWant = Math.trunc(Number(first.mid) || 0);
        const pickNats = (m) => {
          const out = [];
          const seen = new Set();
          for (const s of m?.section || []) {
            if (!["WINNER", "WON"].includes(String(s?.gstatus || "").toUpperCase())) {
              continue;
            }
            const nat = String(s.nat || s.rname || "").trim();
            if (!nat) continue;
            const k = nat.toLowerCase();
            if (seen.has(k)) continue;
            seen.add(k);
            out.push(nat);
          }
          return out;
        };
        const famOf = (mn) => {
          const u = String(mn || "")
            .trim()
            .toUpperCase()
            .replace(/_/g, " ");
          if (u === "WIN" || u.includes("MATCH_ODDS") || u === "MATCH ODDS") {
            return "MATCH_ODDS";
          }
          if (u.includes("PLACE") || u.includes("TO BE PLACED")) return "PLACE";
          return u;
        };
        let nats = [];
        for (const m of markets) {
          if (midWant > 0 && Math.trunc(Number(m?.mid) || 0) === midWant) {
            nats = pickNats(m);
            if (nats.length) break;
          }
        }
        if (!nats.length) {
          for (const m of markets) {
            const fam = famOf(m?.mname);
            if (placesWant && fam !== "PLACE") continue;
            if (!placesWant && fam !== "MATCH_ODDS") continue;
            nats = pickNats(m);
            if (nats.length) break;
          }
        }
        if (!nats.length && !placesWant) {
          for (const m of markets) {
            if (famOf(m?.mname) !== "PLACE") continue;
            nats = pickNats(m).slice(0, 1);
            if (nats.length) break;
          }
        }
        if (nats.length) {
          winnat = placesWant ? nats.join(", ") : nats[0];
        }
      }
    } catch {
      /* ignore */
    }
  }
  // All sports: recover Winner from in-memory/disk board WINNER flags.
  if (
    !fancyRows &&
    (!winnat || (isPlacesMname(mname) && !winnat.includes(",")))
  ) {
    const gm = String(first.gmid || gmid || "").trim();
    try {
      const { getSportBoard } = await import("./sportsSettle.js");
      const board = getSportBoard(gm, first.etid);
      const markets = Array.isArray(board) ? board : [];
      const placesWant = isPlacesMname(mname);
      const midWant = Math.trunc(Number(first.mid) || 0);
      const pickNats = (m) => {
        const out = [];
        const seen = new Set();
        for (const s of m?.section || m?.s || []) {
          if (!["WINNER", "WON"].includes(String(s?.gstatus || "").toUpperCase())) {
            continue;
          }
          const nat = String(s.nat || s.rname || "").trim();
          if (!nat) continue;
          const k = nat.toLowerCase();
          if (seen.has(k)) continue;
          seen.add(k);
          out.push(nat);
        }
        return out;
      };
      let nats = [];
      for (const m of markets) {
        if (midWant > 0 && Math.trunc(Number(m?.mid) || 0) === midWant) {
          nats = pickNats(m);
          if (nats.length) break;
        }
      }
      if (!nats.length) {
        for (const m of markets) {
          const u = String(m?.mname || "")
            .trim()
            .toUpperCase()
            .replace(/_/g, " ");
          const isMo = u.includes("MATCH_ODDS") || u === "MATCH ODDS" || u === "WIN";
          const isPl = u.includes("PLACE");
          if (placesWant && !isPl) continue;
          if (!placesWant && !isMo) continue;
          nats = pickNats(m);
          if (nats.length) break;
        }
      }
      if (nats.length) {
        winnat = placesWant ? nats.join(", ") : nats[0];
      }
    } catch {
      /* ignore */
    }
  }
  if (!fancyRows && !isPlacesMname(mname) && winnat.includes(",")) {
    winnat = winnat.split(",")[0].trim();
  }
  // Stamp recovered Winner onto this market's bets for next open.
  if (winnat && !fancyRows) {
    try {
      const parts = winnat
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      await persistMarketResultNat(first.gmid || gmid, first.mid, parts);
    } catch {
      /* ignore */
    }
  }

  const unameRes = await query(`SELECT uname FROM users WHERE id = $1`, [
    auth.user.id,
  ]);
  const uname = String(unameRes.rows[0]?.uname || "");

  const t2 = [];
  for (const row of rows) {
    const st = String(row.status || "").toLowerCase();
    let wl = sportsStatementAmt(row);
    if (wl == null) wl = popupBetWin(row);
    const meta = await loadLoginMeta(auth.user.id, row.placed_at);
    const ip = String(row.client_ip || meta.ip || "").trim();
    t2.push({
      nat: row.nat,
      btype: String(row.otype || "back").toLowerCase().includes("lay")
        ? "lay"
        : "back",
      urate: num(row.odds),
      amt: num(row.stake),
      wl: Math.round(Number(wl) * 100) / 100,
      winloss: Math.round(Number(wl) * 100) / 100,
      win: Math.round(Number(wl) * 100) / 100,
      bhav: popupBhav(row),
      // SPA filters All/Back/Lay on match===true — without this, Total Bets: 0
      match: ["pending", "matched", "won", "lost"].includes(st),
      status: row.status,
      mid: row.mid,
      sid: row.sid,
      gmid: row.gmid,
      gtype: String(row.market_type || gtype || ""),
      uname,
      ip,
      bdetail: meta.bdetail || "",
      pdt: statementDtValue(row.placed_at),
      stime: statementDtValue(row.settled_at || row.placed_at),
      rem: row.settle_remark || row.result_nat || "",
    });
  }

  return {
    success: true,
    status: 200,
    msg: "Success",
    data: {
      t1: {
        etype,
        cname: etype,
        ename,
        mname,
        fname,
        winnat,
        stime,
        gtype: String(gtype || first.market_type || ""),
        dtype: "ss",
        dType: "ss",
        gmid: first.gmid,
        mid: Math.trunc(num(first.mid)) || midS,
        etid: first.etid,
      },
      t2,
    },
  };
}

let _resultRunReady = null;
async function resultRunSelectFragment() {
  if (_resultRunReady === true) return ", result_run";
  if (_resultRunReady === false) return ", NULL::numeric AS result_run";
  try {
    await query(`SELECT result_run FROM bets LIMIT 0`);
    _resultRunReady = true;
    return ", result_run";
  } catch {
    _resultRunReady = false;
    return ", NULL::numeric AS result_run";
  }
}

export async function getAccstatePopup(token, req) {
  const body = req || {};
  const dtype = String(body.dtype || body.dserver || "")
    .trim()
    .toLowerCase();
  const gtype = String(body.gtype || body.gType || body.gameType || "")
    .trim()
    .toLowerCase();
  if (dtype === "tp" || gtype === "tp") {
    return getTpAccstatePopup(token, body);
  }
  // Casino round: local DB + round cache — never sports mid/LIKE fallback.
  if (dtype === "cs" || isCasinoStatementGtype(gtype)) {
    const { getCasinoAccstatePopup } = await import("./casinoPopup.js");
    return getCasinoAccstatePopup(token, body);
  }
  // Sports Result modal (default / dtype=ss)
  return getSportsAccstatePopup(token, body);
}

async function getTpAccstatePopup(token, req) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const mid = String(req.mid || req.marketId || "").trim();
  if (!mid || mid === "0") return fail("No Record Found.", 300);
  try {
    const r = await query(
      `SELECT gmid, mid, game_name, provider_code, stake, profit, status,
              placed_at, settled_at, bet_json
       FROM third_party_casino_bets
       WHERE user_id = $1 AND mid::text = $2
       ORDER BY settled_at DESC NULLS LAST, id DESC
       LIMIT 40`,
      [auth.user.id, mid]
    );
    if (!r.rows.length) return fail("No Record Found.", 300);
    const t2 = [];
    for (const row of r.rows) {
      const st = String(row.status || "").toLowerCase();
      const amt =
        st === "won"
          ? Math.round(num(row.profit) * 100) / 100
          : Math.round(-Math.abs(num(row.stake)) * 100) / 100;
      let rem = enrichTpRemFromBetJson(
        String(row.game_name || ""),
        row.bet_json,
        row.mid,
        amt
      );
      const meta = await loadLoginMeta(auth.user.id, row.settled_at || row.placed_at);
      t2.push({
        nat: rem,
        btype: amt >= 0 ? "credit" : "debit",
        urate: 0,
        amt: Math.abs(amt),
        win: amt,
        status: row.status,
        mid: row.mid,
        gmid: row.gmid,
        ip: meta.ip,
        bdetail: meta.bdetail,
        pdt: statementDtValue(row.placed_at),
        stime: statementDtValue(row.settled_at || row.placed_at),
        rem,
      });
    }
    const first = r.rows[0];
    return {
      success: true,
      status: 200,
      msg: "Success",
      data: {
        t1: {
          etype: "Third Party",
          ename: String(first.game_name || "SoftAPI"),
          mname: String(first.provider_code || ""),
          fname: "",
          winnat: "",
          stime: statementDtValue(first.settled_at || first.placed_at),
          gmid: first.gmid,
          mid: String(first.mid || mid),
        },
        t2,
      },
    };
  } catch {
    return fail("No Record Found.", 300);
  }
}

function parseTpBetJson(raw) {
  try {
    if (typeof raw === "string" && raw.trim()) return JSON.parse(raw);
    if (raw && typeof raw === "object") return raw;
  } catch {
    /* ignore */
  }
  return {};
}

function tpEdtUtc(dt) {
  if (!dt) return "";
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  );
}

function tpTtypeForStatus(status) {
  const st = String(status || "").toLowerCase();
  if (st === "won") return "credit";
  if (st === "lost") return "debit";
  return "debit";
}

function rowToTpCasinoSodaItem(row) {
  const item = parseTpBetJson(row.bet_json);
  const status = String(row.status || "").trim().toLowerCase();
  const stake = Math.round(num(row.stake) * 100) / 100;
  const profit =
    row.profit != null ? Math.round(num(row.profit) * 100) / 100 : null;
  const shortName = String(item.game_name || "").trim();
  const fullName = String(row.game_name || "").trim();
  const display =
    shortName || (fullName ? fullName.split(" / ")[0].trim() : "") || "SoftAPI";
  const placedOn = String(
    item._softapi_placed_on || item.placed_on || item.selection || ""
  ).trim();
  const winner = String(
    item._softapi_winner || item.winner || item.result || ""
  ).trim();
  const detailBits = [display];
  if (placedOn) {
    detailBits.push(
      placedOn.toLowerCase().startsWith("placed")
        ? placedOn
        : `Placed on ${placedOn}`
    );
  }
  if (winner) {
    detailBits.push(
      winner.toLowerCase().startsWith("winner") ? winner : `Winner ${winner}`
    );
  }
  const detailName = detailBits.filter(Boolean).join(" / ");
  if (!item.gname || /R\.No/i.test(String(item.gname))) {
    item.gname = detailName || display || fullName;
  }
  if (!item.mname) item.mname = detailName || display || fullName;
  if (!item.ttype) item.ttype = tpTtypeForStatus(status);
  if (item.amt == null) {
    if (status === "won") {
      const winAmt = item.win_amount;
      if (winAmt != null && Math.abs(num(winAmt)) > 0) {
        item.amt = Math.round(num(winAmt) * 100) / 100;
      } else {
        item.amt = profit != null ? Math.abs(profit) : 0;
      }
    } else {
      const betAmt = item.bet_amount;
      if (betAmt != null && Math.abs(num(betAmt)) > 0) {
        item.amt = Math.round(num(betAmt) * 100) / 100;
      } else {
        item.amt = stake;
      }
    }
  }
  if (item.wl == null) {
    item.wl =
      profit != null
        ? profit
        : status === "won"
          ? num(item.amt)
          : -Math.abs(stake);
  }
  if (item.rid == null && row.mid != null) item.rid = String(row.mid);
  if (item.tid == null) item.tid = String(row.external_bet_id || "");
  if (!item.edt) item.edt = tpEdtUtc(row.settled_at || row.placed_at);
  item.provider_code = String(row.provider_code || "");
  item.gmid = row.gmid != null ? String(row.gmid) : "";
  return item;
}

function tpSodaSignedAmt(item) {
  const ttype = String(item.ttype || "").trim().toLowerCase();
  const amt = Math.round(num(item.amt) * 100) / 100;
  if (ttype === "credit" || ttype === "rollback") return amt;
  if (ttype === "debit") return -Math.abs(amt);
  if (item.wl != null) return Math.round(num(item.wl) * 100) / 100;
  return amt;
}

function groupTpSodaRows(rows) {
  if (!rows || rows.length <= 1) return rows || [];
  const grouped = new Map();
  const order = [];
  for (const r of rows) {
    let rid = String(r.rid || "").trim();
    if (!rid || rid === "0" || rid === "None" || rid === "null") {
      rid = `__passthrough_${order.length}_${Math.random().toString(36).slice(2, 8)}`;
    }
    const signed = tpSodaSignedAmt(r);
    if (!grouped.has(rid)) {
      grouped.set(rid, { ...r, _net: signed });
      order.push(rid);
    } else {
      const item = grouped.get(rid);
      item._net = Math.round((num(item._net) + signed) * 100) / 100;
      const edtNew = String(r.edt || "");
      const edtOld = String(item.edt || "");
      if (edtNew && edtNew > edtOld) item.edt = r.edt;
      if (!item.gname && r.gname) item.gname = r.gname;
      if (r.tid) item.tid = r.tid;
    }
  }
  const out = [];
  for (const rid of order) {
    const item = grouped.get(rid);
    const net = Math.round(num(item._net) * 100) / 100;
    delete item._net;
    if (Math.abs(net) < 0.0001) continue;
    item.wl = net;
    item.amt = Math.abs(net);
    item.total = net;
    item.ttype = net > 0 ? "credit" : "debit";
    if (!String(rid).startsWith("__passthrough_")) item.rid = rid;
    out.push(item);
  }
  return out;
}

async function queryTpSodaRows(userId, { provider = "", mid = "", gmid = "", useGmid = false } = {}) {
  const params = [userId];
  let sql = `
    SELECT provider_code, external_bet_id, game_name, stake, profit, status,
           bet_json, gmid, mid, placed_at, settled_at
    FROM third_party_casino_bets
    WHERE user_id = $1
  `;
  if (provider) {
    params.push(provider);
    sql += ` AND lower(provider_code) = lower($${params.length})`;
  }
  const hasMid = Boolean(mid) && mid !== "0" && mid !== "None" && mid !== "null";
  const hasGmid =
    Boolean(gmid) && gmid !== "0" && gmid !== "None" && gmid !== "null";
  if (hasMid) {
    const pMid = params.length + 1;
    const pExt = params.length + 2;
    const pLike = params.length + 3;
    const pF1 = params.length + 4;
    const pF2 = params.length + 5;
    const pF3 = params.length + 6;
    params.push(mid, mid, `%R.No : ${mid}%`, mid, mid, mid);
    sql += `
      AND (
        mid::text = $${pMid}
        OR external_bet_id = $${pExt}
        OR game_name ILIKE $${pLike}
        OR (
          length(mid::text) >= 16
          AND mid::text ~ '^[0-9]+$'
          AND $${pF1} ~ '^[0-9]+$'
          AND length($${pF2}) >= 16
          AND mid::float8 = $${pF3}::float8
        )
      )
    `;
  } else if (useGmid && hasGmid) {
    params.push(gmid);
    sql += ` AND gmid::text = $${params.length}`;
  } else if (!provider) {
    return [];
  }
  sql += ` ORDER BY COALESCE(settled_at, placed_at) ASC, id ASC LIMIT 500`;
  const r = await query(sql, params);
  return r.rows.map(rowToTpCasinoSodaItem);
}

/**
 * SPA Result popup for Third-Party Casino Reports (SoftAPI slots/crash/live).
 * Must stay local — upstream feed returns "gameid is empty" / No Record Found.
 */
export async function getTpCasinoSoda(token, req) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const body = req || {};
  const provider = String(body.ctype || body.type || "").trim();
  const mid = String(body.mid || "").trim();
  const gmid = String(body.gmid || "").trim();
  const hasMid = Boolean(mid) && mid !== "0" && mid !== "None" && mid !== "null";
  if (!provider && !hasMid) return fail("Select Casino Type !", 100);

  try {
    let rows = await queryTpSodaRows(auth.user.id, {
      provider,
      mid,
      gmid,
      useGmid: false,
    });
    // Wrong casino-type dropdown — still resolve by SoftAPI round mid.
    if (!rows.length && provider && hasMid) {
      rows = await queryTpSodaRows(auth.user.id, { provider: "", mid });
    }
    if (!rows.length && !hasMid && provider && gmid) {
      rows = await queryTpSodaRows(auth.user.id, {
        provider,
        gmid,
        useGmid: true,
      });
    }
    if (!rows.length) return fail("No Record Found.", 400);
    rows = groupTpSodaRows(rows);
    if (!rows.length) return fail("No Record Found.", 400);
    return { success: true, status: 200, msg: "Success", data: rows };
  } catch (e) {
    console.warn("[tpcasinosoda]", e?.message || e);
    return fail("No Record Found.", 400);
  }
}

/** Stamp winner nats on all bets for a market (won+lost) for A/C Winner popup. */
export async function persistMarketResultNat(gmid, mid, winnerNats, { force = false } = {}) {
  const gm = String(gmid || "").trim();
  const midI = Math.trunc(num(mid));
  const ordered = [];
  const seen = new Set();
  for (const n of winnerNats || []) {
    for (const part of String(n || "").split(",")) {
      const p = part.trim();
      if (!p) continue;
      const k = p.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      ordered.push(p);
    }
  }
  const joined = ordered.join(", ");
  if (!gm || midI <= 0 || !joined) return 0;
  try {
    const r = await query(
      `UPDATE bets
       SET result_nat = $1
       WHERE gmid::text = $2::text AND mid::bigint = $3::bigint
         AND (
           $4::boolean
           OR result_nat IS NULL
           OR BTRIM(result_nat) = ''
           OR cardinality(string_to_array($1, ', '))
              > cardinality(string_to_array(BTRIM(COALESCE(result_nat, '')), ', '))
         )`,
      [joined, gm, midI, force]
    );
    return r.rowCount || 0;
  } catch (e) {
    console.warn("[persistMarketResultNat]", e.message);
    return 0;
  }
}

export async function persistFancyResultRun(gmid, mid, resultRun) {
  const gm = String(gmid || "").trim();
  const midI = Math.trunc(num(mid));
  const run = num(resultRun);
  if (!gm || midI <= 0 || !(run > 0)) return 0;
  try {
    await query(`ALTER TABLE bets ADD COLUMN IF NOT EXISTS result_run numeric`);
    const r = await query(
      `UPDATE bets SET result_run = $1
       WHERE gmid = $2 AND mid = $3
         AND (result_run IS NULL)`,
      [run, gm, midI]
    );
    return r.rowCount || 0;
  } catch (e) {
    console.warn("[persistFancyResultRun]", e.message);
    return 0;
  }
}

/** Fill blank / short result_nat on settled HR/GH from board WINNER sections. */
export async function backfillSportsResultNats(etids = [10, 65]) {
  const { getSportBoard } = await import("./sportsSettle.js");
  let updated = 0;
  try {
    const markets = await query(
      `SELECT DISTINCT gmid::text AS gmid, mid, etid, MAX(mname) AS mname,
              MAX(COALESCE(result_nat, '')) AS result_nat
       FROM bets
       WHERE status IN ('won', 'lost')
         AND etid = ANY($1::int[])
       GROUP BY gmid, mid, etid`,
      [etids]
    );
    for (const row of markets.rows) {
      const board = getSportBoard(row.gmid, row.etid);
      if (!board?.length) continue;
      const m = board.find(
        (x) => Math.trunc(num(x?.mid)) === Math.trunc(num(row.mid))
      );
      if (!m) continue;
      const nats = [];
      for (const sec of m.section || m.s || []) {
        const gs = String(sec?.gstatus || sec?.status || "")
          .trim()
          .toUpperCase();
        if (gs === "WINNER" || gs === "WON") {
          const nat = String(sec.nat || "").trim();
          if (nat) nats.push(nat);
        }
      }
      if (!nats.length) continue;
      const curParts = String(row.result_nat || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      // Only fill blank or upgrade shorter list (e.g. CBTF PLACE race-winner-only → full places)
      if (curParts.length >= nats.length) continue;
      updated += await persistMarketResultNat(row.gmid, row.mid, nats);
    }
  } catch (e) {
    console.warn("[backfillSportsResultNats]", e.message);
  }
  return updated;
}
