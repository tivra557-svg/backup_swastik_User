/**
 * Casino account statement (type 3) — parity with local_bets.py.
 * One net row per round (gmid+mid), remark: Game / R.No : mid / selection.
 */
import fs from "fs";
import path from "path";
import { config } from "../config.js";
import { num } from "./exposure.js";
import {
  dolidanaBetOutcome,
  dolidanaResolveDice,
} from "./casinoGamesUnique.js";

const TEEN20_GTYPES = new Set([
  "teen",
  "teen6",
  "teen20",
  "teen20b",
  "teen20c",
  "teen62",
  "teensin",
  "teenmuf",
  "teen1",
  "teen3",
  "teen8",
  "teen9",
  "teen41",
  "teen42",
  "teenunique",
  "joker1",
  "joker120",
  "joker20",
]);

const LUCKY_CARD_GTYPES = new Set([
  "lucky7",
  "lucky7eu",
  "lucky7eu2",
  "lucky5",
  "lucky15",
  "vlucky7",
  "vlucky7eu",
]);

const GAME_LABEL_OVERRIDES = {
  dolidana: "Doli dana",
  sicbo2: "Sic Bo 2",
  sicbo: "Sic Bo",
  superover: "Super Over",
  superover2: "Super Over2",
  superover3: "Super Over Mini",
  cricketv: "Cricket V",
  cricketv3: "Cricket V3",
};

let gnameMapCache = null;

function loadCasinoGnameMap() {
  if (gnameMapCache) return gnameMapCache;
  const out = {};
  const candidates = [
    path.join(
      config.webPublicDir,
      "scraped_site",
      "api",
      "post",
      "api__api__front__get_casino_table_list__gmid-35_ismob-0.json"
    ),
    path.join(
      config.webPublicDir,
      "scraped_site",
      "api",
      "post",
      "api__api__front__casino__tablelist__gmid-35_ismob-0.json"
    ),
  ];
  for (const fp of candidates) {
    if (!fs.existsSync(fp)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
      const inner = raw?.response?.data;
      let rows = [];
      if (inner && typeof inner === "object" && !Array.isArray(inner)) {
        rows = inner.t1 || [];
      }
      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const gmid = String(row.gmid || "")
          .trim()
          .toLowerCase();
        const gname = String(row.gname || "").trim();
        if (gmid && gname) out[gmid] = gname;
      }
    } catch {
      /* ignore */
    }
  }
  gnameMapCache = out;
  return out;
}

export function casinoStatementGameLabel(gtype) {
  const key = String(gtype || "")
    .trim()
    .toLowerCase();
  if (!key) return "Casino";
  if (GAME_LABEL_OVERRIDES[key]) return GAME_LABEL_OVERRIDES[key];
  return (
    loadCasinoGnameMap()[key] ||
    key.replace(/-/g, " ").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function midInt(mid) {
  if (mid == null || mid === "") return 0;
  const s = String(mid).trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }
  const n = Number(mid);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

export function casinoStatementRem({ gtype, mid, nat = "" }) {
  const game = casinoStatementGameLabel(gtype);
  const parts = [game];
  const midS = /^\d+$/.test(String(mid || "").trim())
    ? String(mid).trim()
    : midInt(mid)
      ? String(midInt(mid))
      : "";
  if (midS) parts.push(`R.No : ${midS}`);
  const sel = String(nat || "").trim();
  if (sel && sel.toLowerCase() !== String(gtype || "").trim().toLowerCase() && sel.toLowerCase() !== game.toLowerCase()) {
    parts.push(sel);
  }
  return parts.join(" / ");
}

function isTeen20Family(gtype) {
  const g = String(gtype || "").trim().toLowerCase();
  return TEEN20_GTYPES.has(g) || g.startsWith("teen");
}

function isLuckyCardGtype(gtype) {
  return LUCKY_CARD_GTYPES.has(String(gtype || "").trim().toLowerCase());
}

/** Round winner label for grouped casino remark (from settled bet fields). */
export function casinoStatementRoundSelection(row, gtype) {
  const g = String(gtype || row?.market_type || row?.gmid || "")
    .trim()
    .toLowerCase();
  const win = String(row?.result_nat || "").trim();
  const rdesc = String(row?.settle_remark || "").replace(/^half:/, "").trim();
  const card = "";

  if (g === "dolidana") {
    const [d1, d2] = dolidanaResolveDice(win, rdesc, card);
    if (d1 != null) return `${d1},${d2}`;
    return "";
  }
  if (g === "sicbo" || g === "sicbo2") {
    const dice = String(win || rdesc || "")
      .replace(/[^\d,]/g, " ")
      .trim()
      .split(/[\s,]+/)
      .filter((x) => /^\d$/.test(x));
    if (dice.length >= 3) return dice.slice(0, 3).join(",");
    if (/^\d,\d,\d$/.test(String(win).trim())) return String(win).trim();
  }
  if (g === "btable" || g === "btable2") {
    const movie = String(win || rdesc.split("#")[0] || "").trim();
    if (movie && !/^\d+$/.test(movie)) return movie;
  }
  if (isTeen20Family(g)) {
    if (win === "1" || win === "2") {
      return win === "1" ? "Player A" : "Player B";
    }
    const head = rdesc.split("#")[0]?.trim().toLowerCase() || "";
    if (head === "1" || head === "player a" || head === "a") return "Player A";
    if (head === "2" || head === "player b" || head === "b") return "Player B";
  }
  if (isLuckyCardGtype(g)) return "";
  if (rdesc.includes("#")) {
    const head = rdesc.split("#")[0].trim();
    if (head && !/^\d+$/.test(head)) return head;
  }
  return "";
}

/** Casino statement credit/debit — always −liability on lost (Python _bet_statement_amt). */
export function casinoBetStatementAmt(row) {
  const st = String(row.status || "").toLowerCase();
  const gtype = String(row.market_type || row.gmid || "").toLowerCase();

  if (gtype === "dolidana") {
    return dolidanaStatementAmt(row);
  }
  if (st === "won") return Math.round(num(row.profit) * 100) / 100;
  if (st === "lost") {
    const liab = num(row.liability);
    if (liab > 0) return Math.round(-liab * 100) / 100;
    return Math.round(-num(row.stake) * 100) / 100;
  }
  return null;
}

function dolidanaStatementAmt(row) {
  const st = String(row.status || "").toLowerCase();
  if (st !== "won" && st !== "lost") return null;
  const stake = num(row.stake) || num(row.liability);
  const win = String(row.result_nat || "");
  const rdesc = String(row.settle_remark || "").replace(/^half:/, "");
  const outcome = dolidanaBetOutcome(row, win, rdesc, "");
  if (outcome === "half") return Math.round(-stake * 0.5 * 100) / 100;
  if (outcome === "won" || st === "won") {
    return Math.round(num(row.profit) * 100) / 100;
  }
  const liab = num(row.liability);
  if (liab > 0) return Math.round(-liab * 100) / 100;
  return Math.round(-stake * 100) / 100;
}

/** One net row per casino round (gmid + mid). */
export function groupCasinoStatementRows(rows) {
  const grouped = new Map();
  const order = [];
  const remParts = new Map();
  const passthrough = [];

  for (const r of rows) {
    const gmid = String(r.gmid || r.gtype || "")
      .trim()
      .toLowerCase();
    const mid = midInt(r.mid);
    if (!gmid || gmid === "0" || mid <= 0) {
      passthrough.push(r);
      continue;
    }
    const key = `${gmid}|${mid}`;
    const amt = Math.round(num(r.amt) * 100) / 100;
    if (!grouped.has(key)) {
      grouped.set(key, { ...r, amt });
      remParts.set(key, []);
      order.push(key);
    } else {
      const prev = grouped.get(key);
      prev.amt = Math.round((prev.amt + amt) * 100) / 100;
      const edtNew = String(r.edt || "");
      const edtOld = String(prev.edt || "");
      if (edtNew && edtNew > edtOld) prev.edt = r.edt;
    }
    const remText = String(r.rem || "").trim();
    const parts = remParts.get(key);
    if (remText && !parts.includes(remText)) parts.push(remText);
  }

  const out = [];
  for (const key of order) {
    const item = grouped.get(key);
    const [gmidKey, midKey] = key.split("|");
    const gtypeKey = String(item.gtype || gmidKey);
    const roundSel = casinoStatementRoundSelection(item, gtypeKey);
    const distinct = remParts.get(key) || [];

    if (roundSel) {
      item.rem = casinoStatementRem({
        gtype: gtypeKey,
        mid: Number(midKey),
        nat: roundSel,
      });
    } else if (distinct.length === 1) {
      item.rem = distinct[0];
    } else if (distinct.length > 1) {
      let picked = "";
      for (const pref of ["Player A", "Player B", "Player C"]) {
        for (const rem of distinct) {
          if (String(rem).trimEnd().endsWith(pref)) {
            picked = rem;
            break;
          }
        }
        if (picked) break;
      }
      item.rem =
        picked ||
        distinct.reduce((a, b) =>
          String(a).split(" / ").length >= String(b).split(" / ").length ? a : b
        );
    } else {
      item.rem = casinoStatementRem({
        gtype: gtypeKey,
        mid: Number(midKey),
        nat: String(item.nat || ""),
      });
    }
    item.rpopup = midInt(item.mid) > 0 ? 1 : 0;
    out.push(item);
  }
  return out.concat(passthrough);
}

export function popupBetWin(row) {
  const st = String(row.status || "").toLowerCase();
  if (st === "won") return Math.round(num(row.profit) * 100) / 100;
  if (st === "lost") {
    const liab = num(row.liability);
    if (liab > 0) return Math.round(-liab * 100) / 100;
    return Math.round(-num(row.stake) * 100) / 100;
  }
  return 0;
}
