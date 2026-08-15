#!/usr/bin/env python3
"""
Scrape Flashscore.in live/finished scores via internal ninja feed.

Source: https://www.flashscore.in/  →  https://26.flashscore.ninja/26/x/feed/...
No official API — uses the same feed the site loads (x-fsign from core JS).

Usage:
  python flashscore_scrape.py
  python flashscore_scrape.py --sport football --day -1
  python flashscore_scrape.py --sport cricket --day 0 --out output/flashscore
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

# flashscore.in project = 26 (from homepage / core_26_*.js)
PROJECT_ID = 26
NINJA_HOST = f"https://{PROJECT_ID}.flashscore.ninja"
FEED_BASE = f"{NINJA_HOST}/{PROJECT_ID}/x/feed"
# Rotates slowly — embedded in /x/js/core_{project}_*.js as feed_sign
FSIGN = "SW9D1eZo"

CELL_END = "\xac"  # ¬
INDEX_SEP = "\xf7"  # ÷
ROW_SEP = "~"

# Sport IDs used by Flashscore feeds
SPORTS: dict[str, int] = {
    "football": 1,
    "tennis": 2,
    "basketball": 3,
    "hockey": 4,
    "cricket": 13,
    "kabaddi": 75,
    "badminton": 21,
    # Flashscore table tennis (feed SA÷25÷ — e.g. Europe Smash)
    "table_tennis": 25,
}

# Event stage (AC): common values
STAGE_NAMES: dict[str, str] = {
    "1": "scheduled",
    "2": "live",
    "3": "finished",
    "4": "after_extra",
    "5": "after_penalties",
    "37": "abandoned",
    "36": "postponed",
    "38": "cancelled",
}


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _fetch_feed(feed: str, *, timeout: float = 25.0) -> str:
    url = f"{FEED_BASE}/{feed}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
            ),
            "Accept": "*/*",
            "x-fsign": FSIGN,
            "Referer": "https://www.flashscore.in/",
            "Origin": "https://www.flashscore.in",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def _cells(block: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for part in block.split(CELL_END):
        if INDEX_SEP not in part:
            continue
        key, val = part.split(INDEX_SEP, 1)
        key = key.strip()
        if key:
            out[key] = val
    return out


def _parse_scoreboard(raw: str) -> list[dict[str, Any]]:
    """Parse f_{sport}_{day}_{...} scoreboard feed into match dicts."""
    matches: list[dict[str, Any]] = []
    tournament = ""
    country = ""
    path = ""

    # Rows start with ~; match rows begin with AA÷eventId
    for row in raw.split(ROW_SEP):
        if not row.strip():
            continue
        cells = _cells(row)
        if not cells:
            continue

        # League / tournament header
        if "ZA" in cells:
            tournament = cells.get("ZA") or tournament
            country = cells.get("ZY") or country
            path = cells.get("ZL") or path
            continue

        event_id = cells.get("AA")
        if not event_id:
            continue

        home = (
            cells.get("CX")
            or cells.get("AE")
            or cells.get("FH")
            or cells.get("WM")
            or ""
        ).strip()
        away = (
            cells.get("AF")
            or cells.get("FK")
            or cells.get("WN")
            or ""
        ).strip()
        stage = str(cells.get("AC") or "").strip()
        home_score = cells.get("AG")
        away_score = cells.get("AH")
        home_ht = cells.get("AT")  # often HT / period
        away_ht = cells.get("AU")
        start_utime = cells.get("AD") or cells.get("ADE")
        result_text = (cells.get("LS") or "").strip()
        result_code = (cells.get("AQ") or "").strip()

        try:
            start_iso = (
                datetime.fromtimestamp(int(start_utime), tz=timezone.utc).isoformat()
                if start_utime and str(start_utime).isdigit()
                else None
            )
        except Exception:
            start_iso = None

        winner: Optional[str] = None
        if stage == "3" and home_score is not None and away_score is not None:
            try:
                hs, as_ = int(home_score), int(away_score)
                if hs > as_:
                    winner = home
                elif as_ > hs:
                    winner = away
                else:
                    winner = "draw"
            except ValueError:
                pass
        if result_text and "won" in result_text.lower():
            m = re.match(r"^(.+?)\s+won\b", result_text, re.I)
            if m:
                winner = m.group(1).strip()

        total_goals: Optional[int] = None
        if home_score is not None and away_score is not None:
            try:
                total_goals = int(home_score) + int(away_score)
            except ValueError:
                pass

        matches.append(
            {
                "event_id": event_id,
                "sport_path": path,
                "tournament": tournament,
                "country": country,
                "home": home,
                "away": away,
                "home_short": cells.get("WM") or "",
                "away_short": cells.get("WN") or "",
                "stage": stage,
                "stage_name": STAGE_NAMES.get(stage, stage or "unknown"),
                "home_score": home_score,
                "away_score": away_score,
                "home_ht": home_ht,
                "away_ht": away_ht,
                "total_goals": total_goals,
                "winner": winner,
                "result_text": result_text or None,
                "result_code": result_code or None,
                "start_utime": int(start_utime) if str(start_utime or "").isdigit() else None,
                "start_iso": start_iso,
                "url": f"https://www.flashscore.in/match/{event_id}/"
                if event_id
                else None,
            }
        )
    return matches


def scrape_sport(
    sport: str,
    *,
    day_offset: int = 0,
    lang: str = "en",
) -> dict[str, Any]:
    """
    day_offset: 0=today, -1=yesterday, 1=tomorrow, …
    Feed pattern: f_{sportId}_{dayOffset}_1_{lang}_1
    """
    sport_l = sport.strip().lower()
    if sport_l not in SPORTS:
        raise ValueError(f"Unknown sport {sport!r}; choose from {sorted(SPORTS)}")
    sid = SPORTS[sport_l]
    feed = f"f_{sid}_{day_offset}_1_{lang}_1"
    t0 = time.time()
    raw = _fetch_feed(feed)
    matches = _parse_scoreboard(raw)
    finished = [m for m in matches if m.get("stage") == "3"]
    live = [m for m in matches if m.get("stage") == "2"]
    return {
        "ok": True,
        "source": "flashscore.in",
        "feed": feed,
        "sport": sport_l,
        "sport_id": sid,
        "day_offset": day_offset,
        "scraped_at": _utc_iso(),
        "elapsed_ms": int((time.time() - t0) * 1000),
        "counts": {
            "total": len(matches),
            "finished": len(finished),
            "live": len(live),
            "other": len(matches) - len(finished) - len(live),
        },
        "matches": matches,
    }


def scrape_all(
    sports: Optional[list[str]] = None,
    *,
    day_offset: int = 0,
) -> dict[str, Any]:
    sports = sports or ["football", "cricket"]
    out: dict[str, Any] = {
        "ok": True,
        "source": "flashscore.in",
        "scraped_at": _utc_iso(),
        "day_offset": day_offset,
        "sports": {},
    }
    for sport in sports:
        try:
            out["sports"][sport] = scrape_sport(sport, day_offset=day_offset)
        except Exception as exc:
            out["sports"][sport] = {"ok": False, "sport": sport, "error": str(exc)}
            out["ok"] = False
    return out


# Detail feed hosts — list board uses project 26; set breakdown often on global/2.
_DETAIL_FEED_BASES = (
    "https://global.flashscore.ninja/2/x/feed",
    FEED_BASE,
)


def _fetch_detail_feed(feed: str, *, timeout: float = 12.0) -> str:
    """Fetch match-detail feed (df_sui / df_sur); try global then project host."""
    last_err: Exception | None = None
    for base in _DETAIL_FEED_BASES:
        url = f"{base.rstrip('/')}/{feed}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
                ),
                "Accept": "*/*",
                "x-fsign": FSIGN,
                "Referer": "https://www.flashscore.in/",
                "Origin": "https://www.flashscore.in",
            },
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
            if raw and raw.strip() and raw.strip() != "0":
                return raw
        except Exception as exc:
            last_err = exc
            continue
    if last_err:
        raise last_err
    return ""


def _set_complete_from_games(home_pts: int, away_pts: int) -> bool:
    """Tennis/TT set complete heuristic (Bo games)."""
    mx, mn = max(home_pts, away_pts), min(home_pts, away_pts)
    if mx >= 7:
        return True
    if mx >= 6 and (mx - mn) >= 2:
        return True
    return False


def parse_sui_sets(raw: str) -> list[dict[str, Any]]:
    """Parse df_sui_1_{eventId} into set rows.

    Example:
      AC÷Set 1¬IG÷6¬IH÷4¬RC÷0:43¬~AC÷Set 2¬IG÷3¬IH÷2¬RD÷0:28¬~
    RC = completed set clock, RD = running (in-progress).
    """
    sets: list[dict[str, Any]] = []
    for row in str(raw or "").split(ROW_SEP):
        if not row.strip():
            continue
        cells = _cells(row)
        ac = str(cells.get("AC") or "").strip()
        if not re.search(r"set\s*\d+", ac, re.I):
            continue
        m = re.search(r"(\d+)", ac)
        if not m:
            continue
        try:
            hp = int(cells.get("IG") or 0)
            ap = int(cells.get("IH") or 0)
        except ValueError:
            continue
        if "RD" in cells:
            complete = False
        elif "RC" in cells:
            complete = True
        else:
            complete = _set_complete_from_games(hp, ap)
        sets.append(
            {
                "index": int(m.group(1)),
                "home_pts": hp,
                "away_pts": ap,
                "complete": complete,
            }
        )
    sets.sort(key=lambda s: int(s.get("index") or 0))
    return sets


def fetch_match_sets(event_id: str, *, timeout: float = 12.0) -> list[dict[str, Any]]:
    """Fetch set breakdown for one Flashscore event (tennis / table tennis)."""
    eid = str(event_id or "").strip()
    if not eid:
        return []
    raw = _fetch_detail_feed(f"df_sui_1_{eid}", timeout=timeout)
    return parse_sui_sets(raw)


def _pt_rank(tok: str) -> int:
    t = str(tok or "").strip().upper()
    return {"0": 0, "15": 1, "30": 2, "40": 3, "A": 4}.get(t, -1)


def _point_winner_transition(prev: tuple[str, str], curr: tuple[str, str]) -> Optional[str]:
    """Who won the point that moved score prev → curr (tennis points)."""
    ph, pa = prev
    ch, ca = curr
    if (ph, pa) == (ch, ca):
        return None
    # Advantage lost back to deuce
    if ph == "A" and pa == "40" and ch == "40" and ca == "40":
        return "away"
    if ph == "40" and pa == "A" and ch == "40" and ca == "40":
        return "home"
    rh, ra = _pt_rank(ph), _pt_rank(pa)
    nh, na = _pt_rank(ch), _pt_rank(ca)
    if nh > rh and na == ra:
        return "home"
    if na > ra and nh == rh:
        return "away"
    if nh > rh:
        return "home"
    if na > ra:
        return "away"
    return None


def parse_mh_detail(raw: str) -> dict[str, Any]:
    """Parse df_mh_1_{eventId} point-by-point into games[] + points[].

    Game row example:
      HC÷6¬HE÷3¬HG÷1¬HK÷1¬HL÷15:0, 30:0, ...
    HC/HE = games after this game; HK 1=home 2=away winner; HL = point trail.
    """
    games: list[dict[str, Any]] = []
    points: list[dict[str, Any]] = []
    set_index: Optional[int] = None
    for row in str(raw or "").split(ROW_SEP):
        if not row.strip():
            continue
        cells = _cells(row)
        ha = str(cells.get("HA") or "")
        if ha:
            m = re.search(r"set\s*(\d+)", ha, re.I)
            if m:
                set_index = int(m.group(1))
            continue
        if set_index is None or "HC" not in cells or "HE" not in cells:
            continue
        try:
            hp = int(cells.get("HC") or 0)
            ap = int(cells.get("HE") or 0)
        except ValueError:
            continue
        game_index = hp + ap
        if game_index <= 0:
            continue
        hk = str(cells.get("HK") or "").strip()
        winner = "home" if hk == "1" else ("away" if hk == "2" else "")
        hl = str(cells.get("HL") or "")
        to_deuce = bool(
            re.search(r"40\s*:\s*40", hl)
            or re.search(r"(?:^|[, ])A:", hl)
            or re.search(r":A(?:\s|$|,|\|)", hl)
        )
        games.append(
            {
                "set": set_index,
                "game": game_index,
                "set_index": set_index,
                "game_index": game_index,
                "home_games": hp,
                "away_games": ap,
                "winner": winner,
                "complete": bool(winner),
                "to_deuce": to_deuce,
            }
        )
        # Point trail
        prev = ("0", "0")
        point_i = 0
        for part in re.split(r",\s*", hl):
            part = re.sub(r"\|B\d+\|", "", part).strip()
            m = re.match(r"^([0-9A]+)\s*:\s*([0-9A]+)", part, re.I)
            if not m:
                continue
            curr = (m.group(1).upper(), m.group(2).upper())
            w = _point_winner_transition(prev, curr)
            point_i += 1
            if w:
                points.append(
                    {
                        "set": set_index,
                        "game": game_index,
                        "point": point_i,
                        "set_index": set_index,
                        "game_index": game_index,
                        "point_index": point_i,
                        "winner": w,
                        "complete": True,
                        "score_after": f"{curr[0]}:{curr[1]}",
                    }
                )
            prev = curr
    return {"games": games, "points": points}


def fetch_match_mh(event_id: str, *, timeout: float = 12.0) -> dict[str, Any]:
    eid = str(event_id or "").strip()
    if not eid:
        return {"games": [], "points": []}
    raw = _fetch_detail_feed(f"df_mh_1_{eid}", timeout=timeout)
    return parse_mh_detail(raw)


def enrich_match_with_sets(
    match: dict[str, Any], *, force: bool = False
) -> dict[str, Any]:
    """Attach sets[] from df_sui + games/points from df_mh."""
    out = dict(match or {})
    eid = str(out.get("event_id") or "").strip()
    if not eid:
        return out
    finished = str(out.get("stage") or "") == "3" or bool(out.get("winner"))

    if force or not (isinstance(out.get("sets"), list) and out["sets"]):
        try:
            sets = fetch_match_sets(eid)
        except Exception:
            sets = []
        if sets:
            if finished:
                for s in sets:
                    s["complete"] = True
            else:
                # If a later set exists, earlier sets are complete.
                max_idx = max(int(s.get("index") or 0) for s in sets)
                for s in sets:
                    if int(s.get("index") or 0) < max_idx:
                        s["complete"] = True
            out["sets"] = sets

    sets = out.get("sets") if isinstance(out.get("sets"), list) else []
    if sets:
        won_h = sum(
            1
            for s in sets
            if s.get("complete")
            and int(s.get("home_pts") or 0) > int(s.get("away_pts") or 0)
        )
        won_a = sum(
            1
            for s in sets
            if s.get("complete")
            and int(s.get("away_pts") or 0) > int(s.get("home_pts") or 0)
        )
        out["sets_won_home"] = won_h
        out["sets_won_away"] = won_a
        sport_path = str(out.get("sport_path") or "")
        if (
            "/tennis/" in sport_path
            or "table-tennis" in sport_path
            or "table_tennis" in sport_path
            or finished
        ):
            out["home_score"] = str(won_h)
            out["away_score"] = str(won_a)
        if finished and won_h != won_a:
            out["winner"] = out.get("home") if won_h > won_a else out.get("away")
            out["finished"] = True

    if force or not (isinstance(out.get("games"), list) and out["games"]):
        try:
            mh = fetch_match_mh(eid)
        except Exception:
            mh = {"games": [], "points": []}
        if mh.get("games"):
            out["games"] = mh["games"]
        if mh.get("points"):
            out["points"] = mh["points"]
    return out


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Scrape Flashscore.in scores")
    ap.add_argument(
        "--sport",
        default="all",
        help="football|cricket|tennis|… or all (default: football+cricket)",
    )
    ap.add_argument(
        "--day",
        type=int,
        default=0,
        help="0=today, -1=yesterday, 1=tomorrow",
    )
    ap.add_argument(
        "--out",
        default="output/flashscore",
        help="output directory",
    )
    ap.add_argument("--pretty", action="store_true", help="indent JSON")
    args = ap.parse_args(argv)

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    if args.sport.strip().lower() in ("all", "*"):
        payload = scrape_all(["football", "cricket"], day_offset=args.day)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        path = out_dir / f"flashscore_day{args.day}_{stamp}.json"
        path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2 if args.pretty else None),
            encoding="utf-8",
        )
        # Also write latest + finished-only helpers
        (out_dir / f"latest_day{args.day}.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        finished_flat: list[dict[str, Any]] = []
        for sport_payload in payload.get("sports", {}).values():
            if not isinstance(sport_payload, dict):
                continue
            for m in sport_payload.get("matches") or []:
                if m.get("stage") == "3":
                    finished_flat.append(
                        {
                            "sport": sport_payload.get("sport"),
                            **m,
                        }
                    )
        (out_dir / f"finished_day{args.day}.json").write_text(
            json.dumps(
                {
                    "scraped_at": payload["scraped_at"],
                    "day_offset": args.day,
                    "count": len(finished_flat),
                    "matches": finished_flat,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
        print(f"wrote {path}")
        for s, sp in payload.get("sports", {}).items():
            if isinstance(sp, dict) and sp.get("counts"):
                c = sp["counts"]
                print(
                    f"  {s}: total={c['total']} finished={c['finished']} live={c['live']}"
                )
            elif isinstance(sp, dict) and sp.get("error"):
                print(f"  {s}: ERROR {sp['error']}")
        print(f"  finished flat: {len(finished_flat)} -> {out_dir / f'finished_day{args.day}.json'}")
        return 0 if payload.get("ok") else 1

    payload = scrape_sport(args.sport, day_offset=args.day)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    path = out_dir / f"{args.sport}_day{args.day}_{stamp}.json"
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2 if args.pretty else None),
        encoding="utf-8",
    )
    (out_dir / f"{args.sport}_latest_day{args.day}.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    c = payload["counts"]
    print(f"wrote {path}")
    print(f"  total={c['total']} finished={c['finished']} live={c['live']}")
    # sample finished
    for m in [x for x in payload["matches"] if x.get("stage") == "3"][:5]:
        print(
            f"  FIN {m['home']} {m.get('home_score')}-{m.get('away_score')} {m['away']}"
            f" winner={m.get('winner')}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
