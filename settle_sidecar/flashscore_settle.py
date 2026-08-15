#!/usr/bin/env python3
"""
Flashscore settle backup: analyze FT score (goals/runs) → DECLARE result lock + settle.

Flow:
  1) Match pending event to finished Flashscore row
  2) Derive winner / total goals (or cricket scores) from FS
  3) DECLARE local sport_result_locks board (WINNER flags) — same as PC lock
  4) Settle MO/OU/NextGoal-void from that score analysis

Env:
  FLASHSCORE_SETTLE=0|1     — 1 applies DB settle; 0 = dry-run only (default)
  FLASHSCORE_SETTLE_DAYS=0,-1,-2,-3
  FLASHSCORE_MIN_CONF=0.75
  FLASHSCORE_MIN_SIDE_CONF=0.72
  FLASHSCORE_ETIDS=1,2,4    — football+tennis+cricket
  FLASHSCORE_SPORTS=football,tennis,cricket
  FLASHSCORE_OPEN_MARKET_TTL_SEC=900  — if recent local market board still OPEN, don't settle
  FLASHSCORE_DECLARE=1      — write result lock when score matched (default 1)

Usage:
  python flashscore_settle.py              # dry-run pending (or sample)
  python flashscore_settle.py --apply      # only if FLASHSCORE_SETTLE=1 also set
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from flashscore_scrape import enrich_match_with_sets, scrape_sport

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "output" / "flashscore"
AUDIT = ROOT / "data" / "flashscore_settle_audit"
MATCH_CACHE = ROOT / "data" / "flashscore_match_cache.json"

TEAM_ALIASES = {
    "man utd": "manchester united",
    "manchester utd": "manchester united",
    "man city": "manchester city",
    "spurs": "tottenham",
    "psg": "paris saint germain",
    "juve": "juventus",
    "inter milan": "inter",
    "ath madrid": "atletico madrid",
    "atletico": "atletico madrid",
    "newcastle utd": "newcastle united",
    "wolves": "wolverhampton",
    "nottm forest": "nottingham forest",
    "qpr": "queens park rangers",
    # Cricket short codes / common boards
    "wi": "west indies",
        "eng": "england",
    "ind": "india",
    "aus": "australia",
    "nz": "new zealand",
    "sa": "south africa",
    "pak": "pakistan",
    "ban": "bangladesh",
    "sl": "sri lanka",
    "afg": "afghanistan",
    "ire": "ireland",
    "sco": "scotland",
    "uae": "united arab emirates",
    "rr": "rajasthan royals",
    "csk": "chennai super kings",
    "mi": "mumbai indians",
    "rcb": "royal challengers bengaluru",
    "kkr": "kolkata knight riders",
    "dc": "delhi capitals",
    "pbks": "punjab kings",
    "srh": "sunrisers hyderabad",
    "gt": "gujarat titans",
    "lsg": "lucknow super giants",
}
GENERIC_TEAM_TERMS = frozenset(
    {
        "united",
        "city",
        "real",
        "inter",
        "sporting",
        "olympic",
        "athletic",
        "club",
        "team",
    }
)


def _enabled_apply() -> bool:
    return os.environ.get("FLASHSCORE_SETTLE", "0").strip().lower() in (
        "1",
        "true",
        "yes",
    )


def _day_offsets() -> list[int]:
    raw = os.environ.get("FLASHSCORE_SETTLE_DAYS", "0,-1,-2,-3")
    out: list[int] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            out.append(int(part))
        except ValueError:
            pass
    return out or [0, -1, -2, -3]


def _declare_enabled() -> bool:
    return os.environ.get("FLASHSCORE_DECLARE", "1").strip().lower() not in (
        "0",
        "false",
        "no",
        "off",
    )


def _ensure_fs_result(fs: dict[str, Any]) -> dict[str, Any]:
    """Fill winner + total_goals from FT score when Flashscore omitted them."""
    out = dict(fs or {})
    hs, aws = out.get("home_score"), out.get("away_score")
    try:
        if hs is not None and aws is not None:
            hsi, asi = int(hs), int(aws)
            if out.get("total_goals") is None:
                out["total_goals"] = hsi + asi
            if not str(out.get("winner") or "").strip():
                home = str(out.get("home") or "").strip()
                away = str(out.get("away") or "").strip()
                if hsi > asi:
                    out["winner"] = home
                elif asi > hsi:
                    out["winner"] = away
                else:
                    out["winner"] = "draw"
    except Exception:
        pass
    return out



def _winner_nats_for_declare(
    fs: dict[str, Any],
    bets: Optional[list[dict[str, Any]]] = None,
    markets: Optional[list[dict[str, Any]]] = None,
) -> list[str]:
    """Board runner names that won — NEVER only Flashscore short form.

    Bug (Lee vs Knutson): FS winner "Lee C. Y." did not match board nat
    "Carol Young Suh Lee", so cross-nat settle mass-lost MO/BM.
    """
    w = str(fs.get("winner") or "").strip()
    if not w:
        return []
    if w.lower() == "draw":
        return ["Draw", "The Draw", "X"]

    out: list[str] = []

    def _add(name: str) -> None:
        n = str(name or "").strip()
        if n and n not in out:
            out.append(n)

    _add(w)
    home = str(fs.get("home") or "").strip()
    away = str(fs.get("away") or "").strip()
    if home and _team_score(w, home) >= 0.55:
        _add(home)
    if away and _team_score(w, away) >= 0.55:
        _add(away)

    # Authoritative: WINNER flags already mapped with _team_score in declare boards
    for m in markets or []:
        if not isinstance(m, dict):
            continue
        for sec in m.get("section") or []:
            if not isinstance(sec, dict):
                continue
            gs = str(sec.get("gstatus") or "").upper()
            if gs in ("WINNER", "WON"):
                _add(str(sec.get("nat") or ""))

    for b in bets or []:
        if not isinstance(b, dict):
            continue
        mname = str(b.get("mname") or "").strip().lower().replace(" ", "_")
        if mname not in ("match_odds", "bookmaker"):
            continue
        nat = str(b.get("nat") or "").strip()
        if not nat:
            continue
        if _team_score(nat, w) >= 0.55:
            _add(nat)
            continue
        sh = _team_score(nat, home)
        sa = _team_score(nat, away)
        if max(sh, sa) < 0.55:
            continue
        picked_home = sh >= sa
        if picked_home and _team_score(w, home) >= 0.55:
            _add(nat)
        elif (not picked_home) and _team_score(w, away) >= 0.55:
            _add(nat)
    return out


def _flashscore_etids() -> set[int]:
    """Default football(1)+tennis(2)+cricket(4)+table_tennis(5,8)."""
    raw = os.environ.get("FLASHSCORE_ETIDS", "1,2,4,5,8")
    out: set[int] = set()
    for part in raw.split(","):
        part = part.strip()
        if part.isdigit():
            out.add(int(part))
    return out or {1, 2, 4, 5, 8}


def _football_etids() -> set[int]:
    return _flashscore_etids()


def _flashscore_sports() -> list[str]:
    raw = os.environ.get("FLASHSCORE_SPORTS", "football,tennis,cricket,table_tennis")
    out: list[str] = []
    for part in raw.split(","):
        p = part.strip().lower()
        if p and p not in out:
            out.append(p)
    return out or ["football", "tennis", "cricket", "table_tennis"]


def _min_conf() -> float:
    try:
        return float(os.environ.get("FLASHSCORE_MIN_CONF", "0.75") or 0.75)
    except ValueError:
        return 0.75


def _min_side_conf() -> float:
    try:
        return float(os.environ.get("FLASHSCORE_MIN_SIDE_CONF", "0.72") or 0.72)
    except ValueError:
        return 0.72


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


def _open_market_ttl_sec() -> float:
    try:
        return float(os.environ.get("FLASHSCORE_OPEN_MARKET_TTL_SEC", "900") or 900)
    except ValueError:
        return 900.0


def _norm(s: str) -> str:
    t = str(s or "").lower()
    t = t.replace("&", " and ")
    t = t.replace("utd", "united")
    t = re.sub(r"\(.*?\)", " ", t)
    t = re.sub(r"[^a-z0-9]+", " ", t)
    t = re.sub(r"\b(fc|cf|sc|afc|w|women|women s)\b", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return TEAM_ALIASES.get(t, t)


def _tokens(s: str) -> set[str]:
    stop = {"the", "and", "fc", "cf", "sc", "afc", "club"}
    return {t for t in _norm(s).split() if len(t) > 1 and t not in stop}


def _tennis_name_keys(name: str) -> set[str]:
    """Expand board/FS tennis names.

    Handles both:
      - Western: Carol Young Suh Lee
      - Flashscore: Lee C. Y.
    """
    raw = _norm(name)
    if not raw:
        return set()
    parts = re.findall(r"[a-z0-9]+", raw)
    keys = {raw, "".join(parts)}
    if not parts:
        return keys
    # Surname may be first (FS) or last (board full name)
    for sur_i in {0, len(parts) - 1}:
        sur = parts[sur_i]
        if len(sur) < 2:
            continue
        keys.add(sur)
        others = [p for i, p in enumerate(parts) if i != sur_i]
        if not others:
            continue
        initials = "".join(p[0] for p in others if p)
        keys.update(
            {
                f"{sur} {initials}",
                f"{sur}{initials}",
                f"{sur} {others[0][0]}",
                f"{others[0][0]} {sur}",
                f"{sur} {others[0]}",
                f"{others[0]} {sur}",
                f"{sur} {' '.join(others)}",
            }
        )
    return {k for k in keys if k}


def _team_score(a: str, b: str) -> float:
    na, nb = _norm(a), _norm(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    # Cricket short-code ↔ full name (WI ↔ West Indies)
    for x, y in ((na, nb), (nb, na)):
        aliased = TEAM_ALIASES.get(x)
        if aliased and aliased == y:
            return 0.96
        if aliased and (aliased in y or y in aliased):
            return 0.9
    shorter, longer = (na, nb) if len(na) <= len(nb) else (nb, na)
    if (
        len(shorter) >= 5
        and shorter not in GENERIC_TEAM_TERMS
        and re.search(rf"\b{re.escape(shorter)}\b", longer)
    ):
        return 0.92
    # Tennis: First Last ↔ Surname Initial (Wang Y.)
    ka, kb = _tennis_name_keys(a), _tennis_name_keys(b)
    inter_k = ka & kb
    if inter_k:
        for k in inter_k:
            toks = k.split()
            if len(toks) >= 2 and len(toks[-1]) == 1:
                return 0.94
        if any(len(x) >= 5 for x in inter_k):
            return 0.88
        return 0.75
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return 0.0
    inter = ta & tb
    if not inter:
        return 0.0
    return len(inter) / max(len(ta), len(tb))


def _event_key(home: str, away: str) -> str:
    return f"{_norm(home)}||{_norm(away)}"




def _gmid_requires_feed_winner(bet: dict[str, Any]) -> bool:
    """Cricket MO/BM: if disk board has no WINNER rem yet, Flashscore must wait (prevents twin-match false settle)."""
    try:
        etid = int(bet.get("etid") or 0)
    except Exception:
        etid = 0
    mname = str(bet.get("mname") or "").strip().upper().replace(" ", "_")
    if etid != 4:
        return False
    if mname not in ("MATCH_ODDS", "BOOKMAKER"):
        return False
    # If disk shows WINNER rem, allow L3.
    gmid = str(bet.get("gmid") or "").strip()
    et = str(bet.get("etid") or "4")
    from pathlib import Path as _P
    for pth in (_P("data/sport_markets") / et / f"{gmid}.json",):
        if not pth.is_file():
            return True  # no board => still dangerous for cricket twin; wait for crex/L1/L2
        try:
            outer = json.loads(pth.read_text(encoding="utf-8", errors="ignore"))
            data = outer.get("data") if isinstance(outer, dict) else outer
        except Exception:
            return True
        if not isinstance(data, list):
            return True
        for m in data:
            if not isinstance(m, dict):
                continue
            rem = str(m.get("rem") or "")
            if rem.strip().upper().startswith("WINNER") or " won the " in rem.lower():
                return False
            mn = str(m.get("mname") or "").upper()
            if "MATCH_ODDS" in mn.replace(" ", "_") and str(m.get("status") or "").upper() in ("OPEN", "ACTIVE"):
                return True
        # toss still up
        for m in data:
            if not isinstance(m, dict):
                continue
            for sec in m.get("section") or []:
                if isinstance(sec, dict) and "toss" in str(sec.get("nat") or "").lower():
                    if str(sec.get("gstatus") or "").upper() in ("", "OPEN", "ACTIVE"):
                        return True
    return True

def _disk_sport_markets_open(bet: dict[str, Any]) -> bool:
    """NEVER-AGAIN: on-disk sport_markets still OPEN/toss => treat as open even if live feed flaps."""
    try:
        from pathlib import Path as _P
        import json as _json
        gmid = str(bet.get("gmid") or "").strip()
        etid = str(bet.get("etid") or "").strip() or "4"
        if not gmid:
            return False
        for pth in (_P("data/sport_markets") / etid / f"{gmid}.json", _P("data/sport_markets") / f"{gmid}.json"):
            if not pth.is_file():
                continue
            outer = _json.loads(pth.read_text(encoding="utf-8", errors="ignore"))
            data = outer.get("data") if isinstance(outer, dict) else outer
            if not isinstance(data, list):
                continue
            toss = 0
            openish = 0
            for m in data:
                if not isinstance(m, dict):
                    continue
                rem = str(m.get("rem") or "")
                if rem.strip().upper().startswith("WINNER") or " won the " in rem.lower():
                    return False
                st = str(m.get("status") or "").upper()
                if st in ("OPEN", "ACTIVE"):
                    openish += 1
                for sec in m.get("section") or []:
                    if not isinstance(sec, dict):
                        continue
                    nat = str(sec.get("nat") or "").lower()
                    gst = str(sec.get("gstatus") or "").upper()
                    if "toss" in nat and gst in ("", "ACTIVE", "OPEN"):
                        toss += 1
            if toss or openish:
                return True
    except Exception:
        return False
    return False


def _snapshot_market_is_open(bet: dict[str, Any]) -> bool:
    """Current or recent local board says this same market is still open/active."""
    gmid = str(bet.get("gmid") or "").strip()
    if not gmid:
        return False
    # NEVER-AGAIN: disk OPEN/toss wins over flaky live gone signals.
    if _disk_sport_markets_open(bet):
        return True
    mid = int(bet.get("mid") or 0)
    etid_raw = bet.get("etid") or 0
    etid = str(etid_raw).strip()
    try:
        import local_bets as lb  # type: ignore

        # If live gamedata is gone (300/empty), do not block Flashscore on stale OPEN.
        fetch_pair = getattr(lb, "_fetch_live_sport_markets", None)
        if callable(fetch_pair) and etid_raw:
            try:
                _live_now, feed_gone = fetch_pair(gmid, int(etid_raw or 0))
                if feed_gone or not _live_now:
                    return False
            except Exception:
                pass

        live_markets = []
        # Prefer true live board over placebet hot-cache (which keeps stale OPEN).
        if callable(fetch_pair) and etid_raw:
            try:
                live_markets, _fg = fetch_pair(gmid, int(etid_raw or 0))
                live_markets = live_markets or []
            except Exception:
                live_markets = []
        if not live_markets:
            load_snap = getattr(lb, "_load_game_markets_snapshot", None)
            if callable(load_snap):
                try:
                    live_markets = load_snap(gmid, int(etid_raw or 0) or None) or []
                except Exception:
                    live_markets = []
        for market in live_markets:
            if not isinstance(market, dict):
                continue
            if mid and int(market.get("mid") or 0) != mid:
                continue
            status = str(market.get("status") or "").upper()
            if status in ("OPEN", "ACTIVE"):
                return True
            for sec in market.get("section") or []:
                if not isinstance(sec, dict):
                    continue
                if str(sec.get("gstatus") or "").upper() in ("OPEN", "ACTIVE"):
                    return True
    except Exception:
        pass
    candidates = []
    if etid:
        candidates.append(ROOT / "data" / "sport_markets" / etid / f"{gmid}.json")
    candidates.append(ROOT / "data" / "sport_markets" / f"{gmid}.json")
    ttl = _open_market_ttl_sec()
    now = time.time()
    for path in candidates:
        if not path.is_file():
            continue
        try:
            age = max(0.0, now - path.stat().st_mtime)
            if age > ttl:
                continue
            payload = json.loads(path.read_text(encoding="utf-8"))
            for market in payload.get("data") or []:
                if not isinstance(market, dict):
                    continue
                if mid and int(market.get("mid") or 0) != mid:
                    continue
                status = str(market.get("status") or "").upper()
                if status in ("OPEN", "ACTIVE"):
                    return True
                sections = market.get("section") or []
                for sec in sections:
                    if not isinstance(sec, dict):
                        continue
                    gs = str(sec.get("gstatus") or "").upper()
                    if gs in ("OPEN", "ACTIVE"):
                        return True
        except Exception:
            continue
    return False


def _load_match_cache() -> dict[str, Any]:
    if not MATCH_CACHE.is_file():
        return {}
    try:
        data = json.loads(MATCH_CACHE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_match_cache(cache: dict[str, Any]) -> None:
    MATCH_CACHE.parent.mkdir(parents=True, exist_ok=True)
    MATCH_CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")


def match_flashscore(
    home_hint: str,
    away_hint: str,
    finished: list[dict[str, Any]],
    *,
    min_score: float | None = None,
    allow_live: bool = False,
) -> Optional[tuple[dict[str, Any], float]]:
    min_score = _min_conf() if min_score is None else min_score
    min_side = _min_side_conf()
    ranked: list[tuple[float, float, dict[str, Any]]] = []
    for m in finished:
        stage = str(m.get("stage") or "")
        if allow_live:
            if stage in ("1",):  # scheduled only
                continue
        elif stage != "3":
            continue
        fh, fa = m.get("home") or "", m.get("away") or ""
        sh1 = _team_score(home_hint, fh)
        sa1 = _team_score(away_hint, fa)
        sh2 = _team_score(home_hint, fa)
        sa2 = _team_score(away_hint, fh)
        same = (sh1 + sa1) / 2.0
        swapped = (sh2 + sa2) / 2.0
        side_best = max(min(sh1, sa1), min(sh2, sa2))
        sc = max(same, swapped)
        ranked.append((sc, side_best, m))
    ranked.sort(key=lambda row: (row[0], row[1]), reverse=True)
    if not ranked:
        return None
    best_sc, best_side, best = ranked[0]
    if best_sc < min_score or best_side < min_side:
        return None
    if len(ranked) >= 2:
        next_sc, next_side, _next = ranked[1]
        if best_sc >= 0.9 and best_sc >= next_sc + 0.05:
            return best, best_sc
        if best_sc < 0.93 and next_sc >= best_sc - 0.08 and next_side >= min_side - 0.05:
            return None
    return best, best_sc


def _parse_event_teams(event_name: str) -> tuple[str, str]:
    text = str(event_name or "").strip()
    for sep in (" v ", " vs ", " VS ", " V ", " - "):
        if sep in text:
            a, b = text.split(sep, 1)
            return a.strip(), b.strip()
    return text, ""


def classify_bet(bet: dict[str, Any]) -> Optional[str]:
    mname = (
        str(bet.get("mname") or "")
        .strip()
        .lower()
        .replace(" ", "_")
        .replace("/", "_")
    )
    nat = str(bet.get("nat") or "").strip().lower()
    market_type = str(bet.get("market_type") or "").strip().lower()
    event_name = str(bet.get("event_name") or "").strip()
    # Accept " v " / " vs " / " - " (many football boards use dash)
    _h, _a = _parse_event_teams(event_name)
    if not _h or not _a:
        return None
    if market_type in {
        "fancy",
        "fancy1",
        "fancy2",
        "meter",
        "cricketcasino",
        "teen6",
        "teen62",
        "teen",
        "ab3",
        "ab4",
        "lucky7",
        "card32eu",
        "superover",
        "superover2",
        "superover3",
        "trap",
        "notenum",
        "khado",
        "oddeven",
        "matka",
        "session",
    }:
        return None
    if any(bad in mname for bad in ("corner", "card", "booking", "throw", "offside", "team_total")):
        return None
    etid = int(bet.get("etid") or 0)
    # "Under/Over 4.5" / "Over Under 2.5" → over_under*
    mname_n = re.sub(r"[^a-z0-9]+", "_", mname).strip("_")
    if "over_under" in mname_n or "under_over" in mname_n:
        mname = "over_under"
    # Nth Set Winner (table tennis / tennis)
    if re.search(r"\d+(?:st|nd|rd|th)?_?set_?winner", mname_n) or re.search(
        r"\d+(?:st|nd|rd|th)?\s*set\s*winner", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 2, 5, 8):
            return "set_winner"
    if re.search(r"draw_?no_?bet|^dnb$", mname_n) or re.search(
        r"draw\s*no\s*bet", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 1):
            return "draw_no_bet"
    if re.search(r"both_?teams?_?to_?score|btts", mname_n) or re.search(
        r"both\s*teams?\s*to\s*score", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 1):
            return "btts"
    # Next Goal N.0 — FT void if goal never scored (scorer via PC/live)
    if re.match(r"^next[_]?goal", mname_n) or "next_goal" in mname_n:
        if etid in (0, 1):
            return "next_goal"
    if (
        mname.startswith("over_under")
        or mname.startswith("under_over")
        or mname == "over_under"
    ):
        # OU only football — tennis set totals need separate rules
        if etid not in (0, 1):
            return None
        if not re.search(
            r"^\s*(over|under)\s+\d+(?:\.\d+)?(?:\s+goals?)?\s*$", nat
        ):
            return None
        return "over_under"

    # Game Winner S/G
    if re.search(r"game_?winner_?\d+_\d+", mname_n) or re.search(
        r"game\s*winner\s*\d+\s*/\s*\d+", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 2, 5, 8):
            return "game_winner"
    # Point Winner S/G/P
    if re.search(r"point_?winner_?\d+_\d+_\d+", mname_n) or re.search(
        r"point\s*winner\s*\d+\s*/\s*\d+\s*/\s*\d+", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 2, 5, 8):
            return "point_winner"
    # Game To Deuce
    if re.search(r"game_?to_?deuce", mname_n) or re.search(
        r"game\s*to\s*deuce", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 2, 5, 8):
            return "game_to_deuce"
    # Race To
    if re.search(r"set_?race_?to", mname_n) or re.search(
        r"set\s*race\s*to", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 2, 5, 8):
            return "race_to"
    # Correct Score (match or Nth set)
    if "correct_score" in mname_n or re.search(
        r"correct\s*score", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 2, 5, 8):
            if re.search(r"correct_?score_?\d+(?:st|nd|rd|th)?_?set", mname_n) or re.search(
                r"correct\s*score\s*\d+(?:st|nd|rd|th)?\s*set",
                str(bet.get("mname") or ""),
                re.I,
            ):
                return "correct_score_set_games"
            return "correct_score_sets"

    # Cricket Tied Match Yes/No
    if "tied_match" in mname_n or re.search(
        r"tied\s*match|match\s*tied", str(bet.get("mname") or ""), re.I
    ):
        if etid in (0, 4):
            return "tied_match"

    if mname in ("match_odds", "bookmaker"):
        if nat.lower() in ("yes", "no"):
            return None
        return "match_odds"
    if market_type in ("match", "match1", "bookmaker") and mname in ("match_odds", "bookmaker"):
        return "match_odds"
    return None


def _parse_ou_line(bet: dict[str, Any]) -> Optional[tuple[str, float]]:
    blob = f"{bet.get('nat') or ''} {bet.get('mname') or ''} {bet.get('oname') or ''}"
    m = re.search(r"\b(over|under)\s+(\d+(?:\.\d+)?)(?:\s+goals?)?\b", blob, re.I)
    if not m:
        return None
    return m.group(1).lower(), float(m.group(2))




def grade_next_goal(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    """FT backup for Next Goal N: if final goals < N → cancelled.

    Scorer settle stays on PC/live WINNER lock.
    """
    fs = _ensure_fs_result(fs)
    blob = f"{bet.get('mname') or ''} {bet.get('nat') or ''} {bet.get('oname') or ''}"
    m = re.search(r"next\s*goal\s*(\d+(?:\.\d+)?)", blob, re.I)
    if not m:
        m = re.search(r"(\d+(?:\.\d+)?)\s*$", str(bet.get("mname") or ""))
    if not m:
        return {"ok": False, "reason": "next_goal_line_unparsed"}
    need = float(m.group(1))
    try:
        if fs.get("total_goals") is not None:
            total = int(fs.get("total_goals"))
        else:
            total = int(fs["home_score"]) + int(fs["away_score"])
    except Exception:
        return {"ok": False, "reason": "no_total_goals"}
    if total < int(need):
        return {
            "ok": True,
            "kind": "next_goal",
            "would_status": "cancelled",
            "reason": f"ft_goals_{total}_lt_next_{need}",
            "total_goals": total,
            "need": need,
        }
    return {"ok": False, "reason": "next_goal_scorer_unknown_use_pc"}


def grade_match_odds(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    fs = _ensure_fs_result(fs)
    selection = str(bet.get("nat") or "").strip()
    otype = str(bet.get("otype") or "back").lower()
    winner = str(fs.get("winner") or "").strip()
    home = str(fs.get("home") or "").strip()
    away = str(fs.get("away") or "").strip()
    if not winner:
        return {"ok": False, "reason": "no_winner_on_flashscore"}
    sel_n = _norm(selection)
    if sel_n in ("draw", "x", "tie") or sel_n == "the draw":
        won_selection = winner.lower() == "draw"
    else:
        sh = _team_score(selection, home)
        sa = _team_score(selection, away)
        if max(sh, sa) < 0.55:
            return {
                "ok": False,
                "reason": f"selection_unmapped:{selection!r} home={home!r} away={away!r}",
            }
        picked_home = sh >= sa
        if winner.lower() == "draw":
            won_selection = False
        elif picked_home:
            won_selection = _team_score(winner, home) >= 0.55
        else:
            won_selection = _team_score(winner, away) >= 0.55
    bet_won = (not won_selection) if otype == "lay" else won_selection
    return {
        "ok": True,
        "kind": "match_odds",
        "would_status": "won" if bet_won else "lost",
        "selection": selection,
        "winner": winner,
        "score": f"{fs.get('home_score')}-{fs.get('away_score')}",
        "otype": otype,
    }


def grade_over_under(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    fs = _ensure_fs_result(fs)
    parsed = _parse_ou_line(bet)
    if not parsed:
        return {"ok": False, "reason": "ou_line_unparsed"}
    side, line = parsed
    total = fs.get("total_goals")
    if total is None:
        try:
            total = int(fs["home_score"]) + int(fs["away_score"])
        except Exception:
            return {"ok": False, "reason": "no_total_goals"}
    total = int(total)
    otype = str(bet.get("otype") or "back").lower()
    if float(line).is_integer() and total == int(line):
        return {
            "ok": True,
            "kind": "over_under",
            "would_status": "cancelled",
            "reason": "push_exact_line",
            "side": side,
            "line": line,
            "total_goals": total,
            "score": f"{fs.get('home_score')}-{fs.get('away_score')}",
        }
    under_hits = total < line
    over_hits = total > line
    selection_hits = under_hits if side == "under" else over_hits
    bet_won = (not selection_hits) if otype == "lay" else selection_hits
    return {
        "ok": True,
        "kind": "over_under",
        "would_status": "won" if bet_won else "lost",
        "side": side,
        "line": line,
        "total_goals": total,
        "score": f"{fs.get('home_score')}-{fs.get('away_score')}",
        "otype": otype,
    }


def grade_draw_no_bet(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    fs = _ensure_fs_result(fs)
    try:
        hs, aws = int(fs["home_score"]), int(fs["away_score"])
    except Exception:
        return {"ok": False, "reason": "no_score"}
    if hs == aws:
        return {
            "ok": True,
            "kind": "draw_no_bet",
            "would_status": "cancelled",
            "reason": "draw_void",
            "score": f"{hs}-{aws}",
        }
    fs2 = dict(fs)
    fs2["winner"] = fs["home"] if hs > aws else fs["away"]
    g = grade_match_odds(bet, fs2)
    if g.get("ok"):
        g["kind"] = "draw_no_bet"
    return g


def grade_btts(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    fs = _ensure_fs_result(fs)
    try:
        hs, aws = int(fs["home_score"]), int(fs["away_score"])
    except Exception:
        return {"ok": False, "reason": "no_score"}
    yes = hs >= 1 and aws >= 1
    nat = str(bet.get("nat") or "").strip().lower()
    otype = str(bet.get("otype") or "back").lower()
    if nat in ("yes", "y"):
        won = yes
    elif nat in ("no", "n"):
        won = not yes
    else:
        return {"ok": False, "reason": f"btts_nat:{nat!r}"}
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "btts",
        "would_status": "won" if bet_won else "lost",
        "score": f"{hs}-{aws}",
    }


def grade_set_winner(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    """Nth set winner from Flashscore df_sui set breakdown when present."""
    m = re.search(
        r"(\d+)(?:st|nd|rd|th)?\s*set\s*winner",
        str(bet.get("mname") or ""),
        re.I,
    )
    if not m:
        return {"ok": False, "reason": "set_index_unparsed"}
    idx = int(m.group(1))
    fs = enrich_match_with_sets(fs)
    sets = fs.get("sets") if isinstance(fs.get("sets"), list) else []
    if not sets:
        return {"ok": False, "reason": "no_set_breakdown_use_scorecard"}
    row = next((s for s in sets if int(s.get("index") or 0) == idx), None)
    if row is None:
        if str(fs.get("stage") or "") == "3" or fs.get("winner"):
            return {
                "ok": True,
                "kind": "set_winner",
                "would_status": "cancelled",
                "reason": f"set_{idx}_unplayed",
            }
        return {"ok": False, "reason": f"set_{idx}_missing"}
    if not row.get("complete", False):
        return {"ok": False, "reason": f"set_{idx}_incomplete"}
    try:
        from auto_settle.scorecard_adapt import adapt_racket
        from auto_settle.graders import racket as g_racket

        sport = "tennis"
        sp = str(fs.get("sport_path") or "")
        if "table" in sp:
            sport = "table_tennis"
        # Align FS home/away short names to board event names for selection mapping.
        eh, ea = _parse_event_teams(str(bet.get("event_name") or ""))
        fs_use = dict(fs)
        sets_use = [dict(s) for s in sets]
        if eh and ea:
            same = _team_score(eh, fs.get("home") or "") + _team_score(ea, fs.get("away") or "")
            swap = _team_score(eh, fs.get("away") or "") + _team_score(ea, fs.get("home") or "")
            if swap > same:
                for s in sets_use:
                    s["home_pts"], s["away_pts"] = s.get("away_pts"), s.get("home_pts")
            fs_use["home"], fs_use["away"] = eh, ea
            fs_use["sets"] = sets_use
        sc = adapt_racket({**fs_use, "sets": sets_use, "finished": True}, sport=sport)
        return g_racket.grade_set_winner(bet, sc, idx)
    except Exception as exc:
        return {"ok": False, "reason": f"set_winner_err:{exc}"}


def _bet_mid_still_open(bet: dict[str, Any]) -> bool:
    """True only if this bet's mid is still OPEN/ACTIVE (ignore other markets)."""
    gmid = str(bet.get("gmid") or "").strip()
    try:
        mid = int(str(bet.get("mid") or "0").strip() or 0)
    except (TypeError, ValueError):
        mid = 0
    if not gmid or not mid:
        return False
    etid = str(bet.get("etid") or "").strip()
    from pathlib import Path as _P
    import json as _json

    paths = []
    if etid:
        paths.append(_P("data/sport_markets") / etid / f"{gmid}.json")
    paths.append(_P("data/sport_markets") / f"{gmid}.json")
    for pth in paths:
        if not pth.is_file():
            continue
        try:
            outer = _json.loads(pth.read_text(encoding="utf-8", errors="ignore"))
            data = outer.get("data") if isinstance(outer, dict) else outer
        except Exception:
            continue
        if not isinstance(data, list):
            continue
        for m in data:
            if not isinstance(m, dict):
                continue
            if int(m.get("mid") or 0) != mid:
                continue
            st = str(m.get("status") or "").upper()
            # Exchange often leaves section ACTIVE after market SUSPENDED — trust market status.
            if st in ("SUSPENDED", "CLOSED", "SETTLED", "REMOVED", "VOID"):
                return False
            if st in ("OPEN", "ACTIVE"):
                return True
            for sec in m.get("section") or []:
                if isinstance(sec, dict) and str(sec.get("gstatus") or "").upper() in (
                    "OPEN",
                    "ACTIVE",
                ):
                    return True
            return False
    return False


def load_live_racket_matches() -> list[dict[str, Any]]:
    """Live tennis / table-tennis rows for mid-match set settle."""
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for sport in ("tennis", "table_tennis"):
        try:
            payload = scrape_sport(sport, day_offset=0)
        except Exception as exc:
            print(f"[flashscore-settle] live scrape {sport}: {exc}", flush=True)
            continue
        for m in payload.get("matches") or []:
            if not isinstance(m, dict):
                continue
            stage = str(m.get("stage") or "")
            if stage in ("1", "3"):
                continue
            eid = str(m.get("event_id") or "")
            if not eid or eid in seen:
                continue
            seen.add(eid)
            out.append(m)
    return out


def _resolve_fs_match(
    bet: dict[str, Any],
    home: str,
    away: str,
    finished: list[dict[str, Any]],
    *,
    allow_live: bool = False,
) -> Optional[tuple[dict[str, Any], float]]:
    """Match bet teams to Flashscore finished (and optionally live) row."""
    cache = _load_match_cache()
    cache_key = str(bet.get("gmid") or "") or _event_key(home, away)
    cached_event = cache.get(cache_key)
    pool = list(finished or [])
    if allow_live:
        pool = pool + load_live_racket_matches()
    hit = None
    if isinstance(cached_event, str) and cached_event:
        for m in pool:
            if str(m.get("event_id") or "") != cached_event:
                continue
            side_same = min(
                _team_score(home, m.get("home") or ""),
                _team_score(away, m.get("away") or ""),
            )
            side_swap = min(
                _team_score(home, m.get("away") or ""),
                _team_score(away, m.get("home") or ""),
            )
            if max(side_same, side_swap) >= _min_side_conf():
                hit = (m, 1.0)
            break
        if hit is None and allow_live:
            synth = {
                "event_id": cached_event,
                "home": home,
                "away": away,
                "stage": "2",
                "sport_path": "/tennis/",
                "url": f"https://www.flashscore.in/match/{cached_event}/",
            }
            hit = (synth, 0.95)
    if hit is None:
        hit = match_flashscore(home, away, pool, allow_live=allow_live)
    if not hit:
        return None
    fs, conf = hit
    fs = enrich_match_with_sets(_ensure_fs_result(fs))
    if conf >= 0.9:
        cache[cache_key] = fs.get("event_id")
        cache[_event_key(home, away)] = fs.get("event_id")
        _save_match_cache(cache)
    return fs, conf


def load_finished_matches(
    days: Optional[list[int]] = None,
    *,
    sports: Optional[list[str]] = None,
) -> list[dict[str, Any]]:
    """Finished Flashscore matches — football + tennis by default."""
    days = days if days is not None else _day_offsets()
    sports = sports or _flashscore_sports()
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for sport in sports:
        for day in days:
            try:
                payload = scrape_sport(sport, day_offset=day)
            except Exception as exc:
                print(
                    f"[flashscore-settle] scrape {sport} day={day}: {exc}",
                    flush=True,
                )
                continue
            for m in payload.get("matches") or []:
                if not isinstance(m, dict) or m.get("stage") != "3":
                    continue
                eid = str(m.get("event_id") or "")
                key = eid or f"{sport}:{m.get('home')}|{m.get('away')}|{m.get('home_score')}"
                if not key or key in seen:
                    continue
                seen.add(key)
                row = dict(m)
                row["_sport"] = sport
                out.append(row)
    return out


def load_finished_football(days: Optional[list[int]] = None) -> list[dict[str, Any]]:
    return load_finished_matches(days, sports=["football"])


def load_pending_flashscore_bets() -> list[dict[str, Any]]:
    """Pending MO/BM/(football OU) on configured etids (default foot+tennis)."""
    try:
        from db import get_conn
        import psycopg2.extras
    except Exception as exc:
        print(f"[flashscore-settle] db import: {exc}", flush=True)
        return []

    etids = sorted(_flashscore_etids())
    rows: list[dict[str, Any]] = []
    try:
        with get_conn() as conn:
            cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
            cur.execute(
                """
                SELECT id, user_id, gmid, etid, mid, sid, market_type, mname, nat, event_name,
                       oname, otype, odds, stake, liability, profit, status,
                       event_name, placed_at
                FROM bets
                WHERE status IN ('pending', 'matched')
                  AND etid = ANY(%s)
                  AND event_name ~* ' v | vs | - '
                  AND (
                    upper(COALESCE(mname, '')) = 'MATCH_ODDS'
                    OR lower(COALESCE(mname, '')) = 'bookmaker'
                    OR lower(replace(replace(COALESCE(mname, ''), ' ', '_'), '/', '_')) LIKE 'over_under%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%next goal%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%next_goal%%'
                    OR lower(replace(replace(COALESCE(mname, ''), ' ', '_'), '/', '_')) LIKE 'under_over%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%draw no bet%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%draw_no_bet%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%both teams to score%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%both_teams%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%set winner%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%game winner%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%game_winner%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%point winner%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%point_winner%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%game to deuce%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%game_to_deuce%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%race to%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%race_to%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%correct score%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%correct_score%%'
                    OR lower(COALESCE(mname, '')) LIKE '%%tied match%%'
                    OR lower(replace(COALESCE(mname, ''), ' ', '_')) LIKE '%%tied_match%%'
                  )
                ORDER BY id ASC
                LIMIT 300
                """,
                (etids,),
            )
            for r in cur.fetchall():
                d = dict(r)
                for k, v in list(d.items()):
                    if hasattr(v, "isoformat"):
                        d[k] = v.isoformat()
                if classify_bet(d):
                    rows.append(d)
    except Exception as exc:
        print(f"[flashscore-settle] load pending: {exc}", flush=True)
    return rows


def load_pending_football_bets() -> list[dict[str, Any]]:
    return load_pending_flashscore_bets()


def build_declared_markets_from_score(
    gmid: str,
    fs: dict[str, Any],
    bets: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Build CLOSED boards with WINNER flags from Flashscore FT score analysis."""
    fs = _ensure_fs_result(fs)
    gmid = str(gmid or "").strip()
    if not gmid or not bets:
        return []

    by_mid: dict[int, list[dict[str, Any]]] = {}
    for b in bets:
        mid = int(b.get("mid") or 0)
        if mid <= 0:
            continue
        by_mid.setdefault(mid, []).append(b)

    home = str(fs.get("home") or "")
    away = str(fs.get("away") or "")
    winner = str(fs.get("winner") or "").strip()
    try:
        total_i = int(fs["total_goals"]) if fs.get("total_goals") is not None else (
            int(fs["home_score"]) + int(fs["away_score"])
        )
    except Exception:
        total_i = None

    markets: list[dict[str, Any]] = []
    for mid, group in by_mid.items():
        mname = str(group[0].get("mname") or "MATCH_ODDS")
        kind = classify_bet(group[0])
        if kind is None:
            continue
        seen_sid: dict[int, dict[str, Any]] = {}
        skip_market = False
        for b in group:
            sid = int(b.get("sid") or 0)
            if sid <= 0 or sid in seen_sid:
                continue
            nat = str(b.get("nat") or "").strip()
            gstatus = "SUSPENDED"
            gscode = 0
            if kind == "match_odds":
                if not winner:
                    skip_market = True
                    break
                sel_n = _norm(nat)
                if sel_n in ("draw", "x", "tie") or sel_n == "the draw":
                    is_win = winner.lower() == "draw"
                else:
                    sh = _team_score(nat, home)
                    sa = _team_score(nat, away)
                    if max(sh, sa) < 0.55:
                        is_win = False
                    elif winner.lower() == "draw":
                        is_win = False
                    elif sh >= sa:
                        is_win = _team_score(winner, home) >= 0.55
                    else:
                        is_win = _team_score(winner, away) >= 0.55
                gstatus, gscode = ("WINNER", 4) if is_win else ("LOST", 0)
            elif kind == "over_under":
                if total_i is None:
                    skip_market = True
                    break
                parsed = _parse_ou_line(b)
                if not parsed:
                    continue
                side, line = parsed
                if float(line).is_integer() and total_i == int(line):
                    gstatus, gscode = "REMOVED", 0
                else:
                    under_hits = total_i < line
                    over_hits = total_i > line
                    nat_l = nat.lower()
                    if "under" in nat_l:
                        is_win = under_hits
                    elif "over" in nat_l:
                        is_win = over_hits
                    else:
                        is_win = under_hits if side == "under" else over_hits
                    gstatus, gscode = ("WINNER", 4) if is_win else ("LOST", 0)
            elif kind == "next_goal":
                if total_i is None:
                    skip_market = True
                    break
                blob = f"{b.get('mname') or ''} {b.get('nat') or ''} {b.get('oname') or ''}"
                m = re.search(r"next\s*goal\s*(\d+(?:\.\d+)?)", blob, re.I)
                if not m:
                    m = re.search(r"(\d+(?:\.\d+)?)\s*$", str(b.get("mname") or ""))
                if not m:
                    skip_market = True
                    break
                need = int(float(m.group(1)))
                if total_i < need:
                    gstatus, gscode = "REMOVED", 0
                else:
                    # Scorer unknown from scoreboard alone — don't fake WINNER.
                    skip_market = True
                    break
            else:
                continue
            seen_sid[sid] = {
                "sid": sid,
                "nat": nat,
                "gstatus": gstatus,
                "gscode": gscode,
                "sno": len(seen_sid) + 1,
                "odds": [],
            }
        if skip_market or not seen_sid:
            continue
        markets.append(
            {
                "gmid": int(gmid) if str(gmid).isdigit() else gmid,
                "mid": mid,
                "mname": mname,
                "gtype": "match",
                "status": "CLOSED",
                "gscode": 0,
                "section": list(seen_sid.values()),
                "_declared_via": "flashscore_score",
                "_fs_score": f"{fs.get('home_score')}-{fs.get('away_score')}",
                "_fs_winner": winner,
                "_fs_event_id": fs.get("event_id"),
            }
        )
    return markets


def declare_result_from_flashscore(
    gmid: str,
    etid: int,
    fs: dict[str, Any],
    bets: list[dict[str, Any]],
    *,
    apply_settle: bool = False,
) -> dict[str, Any]:
    """Analyze Flashscore score → write RESULT LOCK (declare) + optional MO settle."""
    fs = _ensure_fs_result(fs)
    gmid = str(gmid or "").strip()
    out: dict[str, Any] = {
        "ok": False,
        "declared": False,
        "settled": 0,
        "markets": 0,
        "score": f"{fs.get('home_score')}-{fs.get('away_score')}",
        "winner": fs.get("winner"),
    }
    if not gmid:
        out["reason"] = "no_gmid"
        return out
    if fs.get("home_score") is None or fs.get("away_score") is None:
        out["reason"] = "no_score"
        return out
    markets = build_declared_markets_from_score(gmid, fs, bets)
    if not markets:
        out["reason"] = "no_markets_built"
        return out
    try:
        import local_bets as lb

        if not lb._markets_have_settleable_result(markets):
            # OU push / next-goal void may only have REMOVED — still declare for audit
            # but prefer at least one WINNER for lock helper.
            has_flag = any(
                str(s.get("gstatus") or "").upper() in ("WINNER", "WON", "REMOVED")
                for m in markets
                for s in (m.get("section") or [])
            )
            if not has_flag:
                out["reason"] = "not_settleable"
                return out
        lb._save_result_lock(gmid, int(etid) if etid else None, markets)
        out["declared"] = True
        out["markets"] = len(markets)
        out["ok"] = True
        print(
            f"[flashscore-settle] DECLARED gmid={gmid} etid={etid} "
            f"score={out['score']} winner={out['winner']} markets={len(markets)}",
            flush=True,
        )
        _audit(
            "declared",
            gmid=gmid,
            etid=etid,
            score=out["score"],
            winner=out["winner"],
            mids=[m.get("mid") for m in markets],
            event_id=fs.get("event_id"),
        )
        if apply_settle:
            nats = _winner_nats_for_declare(fs, bets=bets, markets=markets)
            if nats:
                n = int(lb._settle_gmid_match_by_winner_nats(gmid, nats) or 0)
                out["settled"] += n
                if n:
                    print(
                        f"[flashscore-settle] score-settle MO gmid={gmid} "
                        f"nats={nats!r} settled={n}",
                        flush=True,
                    )
                elif nats:
                    print(
                        f"[flashscore-settle] score-settle MO skip gmid={gmid} "
                        f"nats={nats!r} (no sid matched — refuse mass-lose)",
                        flush=True,
                    )
    except Exception as exc:
        out["reason"] = str(exc)
        print(f"[flashscore-settle] declare gmid={gmid}: {exc}", flush=True)
        _audit("declare_error", gmid=gmid, error=str(exc))
    return out



def _fs_to_racket_sc(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    """Enrich FS detail + align names to board event for racket graders."""
    fs = enrich_match_with_sets(dict(fs or {}), force=True)
    eh, ea = _parse_event_teams(str(bet.get("event_name") or ""))
    sets = [dict(s) for s in (fs.get("sets") or [])] if isinstance(fs.get("sets"), list) else []
    games_in = list(fs.get("games") or []) if isinstance(fs.get("games"), list) else []
    points_in = list(fs.get("points") or []) if isinstance(fs.get("points"), list) else []
    games: list[dict[str, Any]] = []
    points: list[dict[str, Any]] = []
    if eh and ea:
        same = _team_score(eh, fs.get("home") or "") + _team_score(ea, fs.get("away") or "")
        swap = _team_score(eh, fs.get("away") or "") + _team_score(ea, fs.get("home") or "")
        do_swap = swap > same
        if do_swap:
            for s in sets:
                s["home_pts"], s["away_pts"] = s.get("away_pts"), s.get("home_pts")
        for g in games_in:
            gg = dict(g)
            if do_swap:
                w = str(gg.get("winner") or "")
                if w == "home":
                    gg["winner"] = "away"
                elif w == "away":
                    gg["winner"] = "home"
                gg["home_games"], gg["away_games"] = gg.get("away_games"), gg.get("home_games")
            games.append(gg)
        for p in points_in:
            pp = dict(p)
            if do_swap:
                w = str(pp.get("winner") or "")
                if w == "home":
                    pp["winner"] = "away"
                elif w == "away":
                    pp["winner"] = "home"
            points.append(pp)
        fs["home"], fs["away"] = eh, ea
    else:
        games, points = games_in, points_in
    fs["sets"] = sets
    fs["games"] = games
    fs["points"] = points
    sport = "table_tennis" if "table" in str(fs.get("sport_path") or "") else "tennis"
    from auto_settle.scorecard_adapt import adapt_racket

    finished = str(fs.get("stage") or "") == "3" or bool(fs.get("winner"))
    sc = adapt_racket({**fs, "finished": finished}, sport=sport)
    sc["games"] = games
    sc["points"] = points
    sc["sets"] = sets or sc.get("sets") or []
    sc["finished"] = finished or bool(sc.get("finished"))
    return sc


def grade_game_winner(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    try:
        from auto_settle.graders import racket as g_racket
        from auto_settle.classifier import classify_market

        cls = classify_market(bet)
        sc = _fs_to_racket_sc(bet, fs)
        return g_racket.grade_game_winner(
            bet, sc, cls.get("set_index"), cls.get("game_index")
        )
    except Exception as exc:
        return {"ok": False, "reason": f"game_winner_err:{exc}"}


def grade_point_winner_fs(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    try:
        from auto_settle.graders import racket as g_racket
        from auto_settle.classifier import classify_market

        cls = classify_market(bet)
        sc = _fs_to_racket_sc(bet, fs)
        return g_racket.grade_point_winner(
            bet,
            sc,
            cls.get("set_index"),
            cls.get("game_index"),
            cls.get("point_index"),
        )
    except Exception as exc:
        return {"ok": False, "reason": f"point_winner_err:{exc}"}


def grade_game_to_deuce_fs(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    try:
        from auto_settle.graders import racket as g_racket
        from auto_settle.classifier import classify_market

        cls = classify_market(bet)
        sc = _fs_to_racket_sc(bet, fs)
        return g_racket.grade_game_to_deuce(
            bet, sc, cls.get("set_index"), cls.get("game_index")
        )
    except Exception as exc:
        return {"ok": False, "reason": f"deuce_err:{exc}"}


def grade_race_to_fs(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    try:
        from auto_settle.graders import racket as g_racket
        from auto_settle.classifier import classify_market

        cls = classify_market(bet)
        sc = _fs_to_racket_sc(bet, fs)
        return g_racket.grade_race_to(bet, sc, cls.get("set_index"), cls.get("line"))
    except Exception as exc:
        return {"ok": False, "reason": f"race_to_err:{exc}"}


def grade_correct_score_sets_fs(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    try:
        from auto_settle.graders import racket as g_racket

        sc = _fs_to_racket_sc(bet, fs)
        sc["finished"] = True if str(fs.get("stage") or "") == "3" or fs.get("winner") else sc.get("finished")
        if not sc.get("finished"):
            return {"ok": False, "reason": "match_not_finished"}
        return g_racket.grade_correct_score_sets(bet, sc)
    except Exception as exc:
        return {"ok": False, "reason": f"correct_score_err:{exc}"}


def grade_correct_score_set_games_fs(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    try:
        from auto_settle.graders import racket as g_racket
        from auto_settle.classifier import classify_market

        cls = classify_market(bet)
        sc = _fs_to_racket_sc(bet, fs)
        return g_racket.grade_correct_score_set_games(bet, sc, cls.get("set_index"))
    except Exception as exc:
        return {"ok": False, "reason": f"correct_score_set_err:{exc}"}



def grade_tied_match_fs(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
    """Cricket Tied Match Yes/No — finished match with a winner => not tied."""
    fs = _ensure_fs_result(dict(fs or {}))
    if str(fs.get("stage") or "") != "3" and not fs.get("winner"):
        return {"ok": False, "reason": "match_not_finished"}
    winner = str(fs.get("winner") or "").strip().lower()
    is_tied = winner in ("draw", "tie", "tied") or (
        not winner
        and str(fs.get("home_score")) == str(fs.get("away_score"))
        and fs.get("home_score") is not None
    )
    # Flashscore cricket usually sets a team winner; tie is rare
    if winner and winner not in ("draw", "tie", "tied"):
        is_tied = False
    nat = str(bet.get("nat") or "").strip().lower()
    otype = str(bet.get("otype") or "back").lower()
    if nat in ("yes", "y"):
        won = is_tied
    elif nat in ("no", "n"):
        won = not is_tied
    else:
        return {"ok": False, "reason": f"tied_nat:{nat!r}"}
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "tied_match",
        "would_status": "won" if bet_won else "lost",
        "tied": is_tied,
        "winner": fs.get("winner"),
        "score": f"{fs.get('home_score')}-{fs.get('away_score')}",
    }


def evaluate_bet(
    bet: dict[str, Any], finished: list[dict[str, Any]]
) -> dict[str, Any]:
    kind = classify_bet(bet)
    # NEVER-AGAIN: MO/BM wait while board OPEN/toss. Set-winner only waits on its own mid.
    try:
        if kind in {"set_winner","game_winner","point_winner","game_to_deuce","race_to","correct_score_set_games"}:
            if _bet_mid_still_open(bet):
                return {
                    "bet_id": bet.get("id"),
                    "user_id": bet.get("user_id"),
                    "gmid": bet.get("gmid"),
                    "action": "wait",
                    "reason": "market_still_open",
                    "kind": kind,
                }
        elif _disk_sport_markets_open(bet) or _snapshot_market_is_open(bet):
            return {
                "bet_id": bet.get("id"),
                "user_id": bet.get("user_id"),
                "gmid": bet.get("gmid"),
                "action": "wait",
                "reason": "local_board_open",
                "kind": kind,
            }
    except Exception as exc:
        print(f"[flashscore-settle] open-board guard: {exc}", flush=True)
    try:
        if _gmid_requires_feed_winner(bet):
            return {
                "bet_id": bet.get("id"),
                "user_id": bet.get("user_id"),
                "gmid": bet.get("gmid"),
                "action": "wait",
                "reason": "cricket_wait_feed_winner",
                "kind": kind,
            }
    except Exception as exc:
        print(f"[flashscore-settle] feed-winner guard: {exc}", flush=True)

    row: dict[str, Any] = {
        "bet_id": bet.get("id"),
        "user_id": bet.get("user_id"),
        "gmid": bet.get("gmid"),
        "mid": bet.get("mid"),
        "etid": bet.get("etid"),
        "event_name": bet.get("event_name"),
        "mname": bet.get("mname"),
        "nat": bet.get("nat"),
        "otype": bet.get("otype"),
        "stake": bet.get("stake"),
        "kind": kind,
    }
    if kind is None:
        row["action"] = "skip"
        row["reason"] = "unsupported_market"
        return row

    home, away = _parse_event_teams(str(bet.get("event_name") or ""))
    if not home or not away:
        row["action"] = "skip"
        row["reason"] = "event_name_unparsed"
        return row

    resolved = _resolve_fs_match(
        bet, home, away, finished, allow_live=(kind in {"set_winner","game_winner","point_winner","game_to_deuce","race_to","correct_score_set_games"})
    )
    if not resolved:
        row["action"] = "wait"
        row["reason"] = "no_unique_flashscore_match"
        row["teams"] = [home, away]
        return row

    fs, conf = resolved
    # MO/BM need finished match — set_winner can grade completed sets while live.
    if kind not in {"set_winner","game_winner","point_winner","game_to_deuce","race_to","correct_score_set_games"} and str(fs.get("stage") or "") != "3" and not fs.get("winner"):
        row["action"] = "wait"
        row["reason"] = "match_not_finished"
        row["flashscore"] = {
            "event_id": fs.get("event_id"),
            "score": f"{fs.get('home_score')}-{fs.get('away_score')}",
            "stage": fs.get("stage"),
            "sets": fs.get("sets"),
        }
        return row

    row["_fs"] = fs
    row["flashscore"] = {
        "event_id": fs.get("event_id"),
        "home": fs.get("home"),
        "away": fs.get("away"),
        "score": f"{fs.get('home_score')}-{fs.get('away_score')}",
        "total_goals": fs.get("total_goals"),
        "winner": fs.get("winner"),
        "sets": fs.get("sets"),
        "match_confidence": round(conf, 3),
        "url": fs.get("url"),
    }
    if kind == "over_under":
        grade = grade_over_under(bet, fs)
    elif kind == "next_goal":
        grade = grade_next_goal(bet, fs)
    elif kind == "draw_no_bet":
        grade = grade_draw_no_bet(bet, fs)
    elif kind == "btts":
        grade = grade_btts(bet, fs)
    elif kind == "set_winner":
        grade = grade_set_winner(bet, fs)
    elif kind == "game_winner":
        grade = grade_game_winner(bet, fs)
    elif kind == "point_winner":
        grade = grade_point_winner_fs(bet, fs)
    elif kind == "game_to_deuce":
        grade = grade_game_to_deuce_fs(bet, fs)
    elif kind == "race_to":
        grade = grade_race_to_fs(bet, fs)
    elif kind == "correct_score_sets":
        grade = grade_correct_score_sets_fs(bet, fs)
    elif kind == "correct_score_set_games":
        grade = grade_correct_score_set_games_fs(bet, fs)
    elif kind == "tied_match":
        grade = grade_tied_match_fs(bet, fs)
    else:
        grade = grade_match_odds(bet, fs)
    if not grade.get("ok"):
        row["action"] = "skip"
        row["reason"] = grade.get("reason")
        row["grade"] = grade
        return row
    row["action"] = "would_settle"
    row["would_status"] = grade.get("would_status")
    row["grade"] = grade
    return row


def _audit(event: str, **extra: Any) -> None:
    try:
        AUDIT.mkdir(parents=True, exist_ok=True)
        path = AUDIT / f"{datetime.now(timezone.utc).strftime('%Y%m%d')}.jsonl"
        row = {"ts": _utc(), "event": event, **extra}
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False, default=str) + "\n")
    except Exception:
        pass


def apply_bet_settle(bet: dict[str, Any], would_status: str) -> bool:
    """Apply won/lost/cancelled for one sports bet — same credit rules as local_bets."""
    try:
        from db import get_conn
        import psycopg2.extras
        import local_bets as lb
    except Exception as exc:
        print(f"[flashscore-settle] apply import: {exc}", flush=True)
        return False

    bet_id = int(bet.get("id") or 0)
    user_id = int(bet.get("user_id") or 0)
    status = str(would_status or "").lower()
    if bet_id <= 0 or user_id <= 0 or status not in ("won", "lost", "cancelled"):
        return False

    try:
        with get_conn() as conn:
            cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
            cur.execute(
                """
                SELECT id, user_id, sid, nat, stake, profit, liability, otype,
                       market_type, odds, oname, status
                FROM bets
                WHERE id = %s AND status IN ('pending', 'matched')
                FOR UPDATE
                """,
                (bet_id,),
            )
            row = cur.fetchone()
            if not row:
                return False
            row = dict(row)
            stake = float(lb._num(row.get("stake")))
            liability = float(lb._num(row.get("liability") or stake))
            otype = str(row.get("otype") or "back").lower()

            if status == "cancelled":
                credit = 0.0
                debit = 0.0
            elif status == "won":
                credit = float(lb._sports_win_credit(row))
                debit = 0.0
            else:
                credit = 0.0
                debit = stake if otype == "back" else liability

            cur.execute(
                """
                UPDATE bets
                SET status = %s, settled_at = NOW()
                WHERE id = %s AND status IN ('pending', 'matched')
                """,
                (status, bet_id),
            )
            if cur.rowcount <= 0:
                return False
            if credit > 0:
                cur.execute(
                    "UPDATE users SET balance = balance + %s, updated_at = NOW() WHERE id = %s",
                    (credit, user_id),
                )
            elif debit > 0:
                cur.execute(
                    "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                    (debit, user_id),
                )
            lb._refresh_exposure(cur, user_id)
            conn.commit()
        _audit(
            "applied",
            bet_id=bet_id,
            user_id=user_id,
            status=status,
            gmid=bet.get("gmid"),
        )
        return True
    except Exception as exc:
        print(f"[flashscore-settle] apply bet#{bet_id}: {exc}", flush=True)
        _audit("apply_error", bet_id=bet_id, error=str(exc))
        return False


def run_once(*, apply: bool = False, bets: Optional[list[dict[str, Any]]] = None) -> dict[str, Any]:
    """Evaluate pending bets vs Flashscore score; declare result lock; optionally apply."""
    do_apply = bool(apply) and _enabled_apply()
    do_declare = _declare_enabled()
    finished = load_finished_matches()
    if bets is None:
        bets = load_pending_flashscore_bets()

    results: list[dict[str, Any]] = []
    applied = 0
    # gmid -> {etid, fs, bets} for score-declare
    declare_jobs: dict[str, dict[str, Any]] = {}

    for bet in bets:
        ev = evaluate_bet(bet, finished)
        if ev.get("action") == "would_settle" and isinstance(ev.get("_fs"), dict):
            gmid = str(bet.get("gmid") or "").strip()
            if gmid:
                job = declare_jobs.setdefault(
                    gmid,
                    {
                        "etid": int(bet.get("etid") or 0),
                        "fs": ev["_fs"],
                        "bets": [],
                    },
                )
                job["fs"] = ev["_fs"]
                job["etid"] = int(bet.get("etid") or job.get("etid") or 0)
        if do_apply and ev.get("action") == "would_settle":
            ok = apply_bet_settle(bet, str(ev.get("would_status")))
            if ok:
                ev["action"] = "settled"
                applied += 1
            else:
                ev["action"] = "apply_failed"
        # drop heavy _fs from report rows
        if "_fs" in ev:
            ev = dict(ev)
            ev.pop("_fs", None)
        results.append(ev)

    declared = 0
    declare_settled = 0
    if do_declare and declare_jobs:
        for gmid, job in declare_jobs.items():
            g_bets = [b for b in bets if str(b.get("gmid") or "") == gmid]
            d = declare_result_from_flashscore(
                gmid,
                int(job.get("etid") or 0),
                job.get("fs") or {},
                g_bets,
                apply_settle=do_apply,
            )
            if d.get("declared"):
                declared += 1
            declare_settled += int(d.get("settled") or 0)

    summary = {
        "would_settle": sum(1 for r in results if r.get("action") == "would_settle"),
        "settled": sum(1 for r in results if r.get("action") == "settled"),
        "wait": sum(1 for r in results if r.get("action") == "wait"),
        "skip": sum(1 for r in results if r.get("action") == "skip"),
        "apply_failed": sum(1 for r in results if r.get("action") == "apply_failed"),
        "won": sum(1 for r in results if r.get("would_status") == "won"),
        "lost": sum(1 for r in results if r.get("would_status") == "lost"),
        "cancelled": sum(1 for r in results if r.get("would_status") == "cancelled"),
        "applied": applied,
        "declared": declared,
        "declare_settled": declare_settled,
        "apply_enabled": do_apply,
        "declare_enabled": do_declare,
    }
    report = {
        "ok": True,
        "dry_run": not do_apply,
        "scraped_at": _utc(),
        "finished_matches_loaded": len(finished),
        "pending_loaded": len(bets),
        "summary": summary,
        "results": results,
    }
    _audit("tick", summary=summary, pending=len(bets), finished=len(finished))
    if declared or applied:
        print(
            f"[flashscore-settle] declared={declared} applied={applied} "
            f"declare_settled={declare_settled} (score→result)",
            flush=True,
        )
    return report


_LAST_TICK = 0.0
_TICK_GAP = float(os.environ.get("FLASHSCORE_SETTLE_INTERVAL_SEC", "120") or 120)


def poll_flashscore_settlement_once() -> int:
    """Hook for sports-settle worker — rate-limited Flashscore backup."""
    global _LAST_TICK
    now = time.time()
    if now - _LAST_TICK < max(45.0, _TICK_GAP):
        return 0
    _LAST_TICK = now
    # Skip if no pending foot/tennis MO — avoid scrape spam
    pending = load_pending_flashscore_bets()
    if not pending:
        return 0
    eligible = [b for b in pending if classify_bet(b)]
    if not eligible:
        return 0
    report = run_once(apply=_enabled_apply(), bets=eligible)
    n = int(report.get("summary", {}).get("settled") or 0)
    would = int(report.get("summary", {}).get("would_settle") or 0)
    if would and not _enabled_apply():
        print(
            f"[flashscore-settle] dry-run would_settle={would} "
            f"(set FLASHSCORE_SETTLE=1 to apply)",
            flush=True,
        )
    return n


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="apply if FLASHSCORE_SETTLE=1")
    ap.add_argument("--bets", default="", help="optional bets JSON for offline dry-run")
    ap.add_argument("--sample", action="store_true", help="use Chelsea sample bets")
    ap.add_argument("--out", default=str(OUT / "settle_report.json"))
    args = ap.parse_args(argv)

    bets = None
    if args.sample:
        from flashscore_settle_dryrun import SAMPLE_BETS

        bets = SAMPLE_BETS
    elif args.bets:
        raw = json.loads(Path(args.bets).read_text(encoding="utf-8"))
        bets = raw["bets"] if isinstance(raw, dict) and "bets" in raw else raw

    report = run_once(apply=args.apply, bets=bets)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report["summary"], indent=2))
    for r in report["results"][:20]:
        print(
            f"  bet#{r.get('bet_id')} {r.get('action'):14} {r.get('would_status') or '-':10} "
            f"| {r.get('nat')} | {r.get('event_name')} | {r.get('reason') or ''}"
        )
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
