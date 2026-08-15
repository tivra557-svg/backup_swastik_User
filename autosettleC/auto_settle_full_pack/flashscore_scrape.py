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
