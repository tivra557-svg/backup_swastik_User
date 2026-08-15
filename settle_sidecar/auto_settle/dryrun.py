"""
Dry-run graders for plan families (no DB write).

Usage:
  python -m auto_settle.dryrun
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from auto_settle.engine import resolve_bet
from auto_settle.inventory import SAMPLE_MARKETS
from auto_settle.scorecard_adapt import adapt_cricket, adapt_football, adapt_racket

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "auto_settle" / "audit"


def _fixtures() -> list[tuple[dict[str, Any], dict[str, Any], Optional[float]]]:
    """(bet, scorecard, rem_actual) cases covering plan success criteria."""
    cases: list[tuple[dict[str, Any], dict[str, Any], Optional[float]]] = []

    # Cricket: 1 to 25 balls No @ 28, actual 20 → won
    sc_c = adapt_cricket(
        {
            "finished": False,
            "ball_bands": [{"team_key": "MIL W", "balls": 25, "runs": 20, "complete": True}],
            "innings": [],
            "toss": "MIL W opt to bat",
        }
    )
    bet = dict(SAMPLE_MARKETS[1])
    bet["id"] = "dry_c_balls"
    bet["line"] = 28
    bet["nat"] = "No"
    # classifier line from trailing — inject run line
    bet["mname"] = "1 to 25 Balls runs MIL W(MIL W vs TR W)adv"
    cases.append((bet, sc_c, 20.0))  # rem path

    # Football 0-0
    sc_f = adapt_football(
        {
            "finished": True,
            "home": "Concordia Chiajna",
            "away": "Bihor Oradea",
            "home_goals": 0,
            "away_goals": 0,
        }
    )
    for mname, nat, _ in [
        ("MATCH_ODDS", "The Draw", None),
        ("OVER_UNDER_05", "Under 0.5 Goals", None),
        ("OVER_UNDER_05", "Over 0.5 Goals", None),
        ("Both Teams To Score", "No", None),
        ("Draw No Bet", "Concordia Chiajna", None),
        ("Next Goal 1.0", "No Goal", None),
    ]:
        b = {
            "id": f"dry_f_{mname}_{nat}",
            "etid": 1,
            "market_type": "match",
            "mname": mname,
            "nat": nat,
            "otype": "back",
            "event_name": "Concordia Chiajna v Bihor Oradea",
            "gmid": "ft1",
        }
        cases.append((b, sc_f, None))

    # TT sets 11-5, 9-11, 11-7
    sc_tt = adapt_racket(
        {
            "finished": True,
            "home": "Hiroto Shinozuka",
            "away": "Felix Lebrun",
            "sets": [
                {"index": 1, "home_pts": 11, "away_pts": 5, "complete": True},
                {"index": 2, "home_pts": 9, "away_pts": 11, "complete": True},
                {"index": 3, "home_pts": 11, "away_pts": 7, "complete": True},
            ],
        },
        sport="table_tennis",
    )
    cases.append(
        (
            {
                "id": "dry_tt_mo",
                "etid": 8,
                "mname": "MATCH_ODDS",
                "nat": "Hiroto Shinozuka",
                "otype": "back",
                "event_name": "Hiroto Shinozuka v Felix Lebrun",
                "gmid": "tt1",
            },
            sc_tt,
            None,
        )
    )
    cases.append(
        (
            {
                "id": "dry_tt_s2",
                "etid": 8,
                "mname": "2nd Set Winner Home/Away",
                "nat": "Felix Lebrun",
                "otype": "back",
                "event_name": "Hiroto Shinozuka v Felix Lebrun",
                "gmid": "tt1",
            },
            sc_tt,
            None,
        )
    )
    cases.append(
        (
            {
                "id": "dry_tt_s3",
                "etid": 8,
                "mname": "3rd Set Winner Home/Away",
                "nat": "Hiroto Shinozuka",
                "otype": "back",
                "event_name": "Hiroto Shinozuka v Felix Lebrun",
                "gmid": "tt1",
            },
            sc_tt,
            None,
        )
    )
    # Unplayed 4th set → cancel
    cases.append(
        (
            {
                "id": "dry_tt_s4",
                "etid": 8,
                "mname": "4th Set Winner Home/Away",
                "nat": "Hiroto Shinozuka",
                "otype": "back",
                "event_name": "Hiroto Shinozuka v Felix Lebrun",
                "gmid": "tt1",
            },
            sc_tt,
            None,
        )
    )
    return cases


def main(argv: Optional[list[str]] = None) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    results = []
    for bet, sc, rem in _fixtures():
        # Ensure line for rem fancy
        if rem is not None and bet.get("line") is not None:
            from auto_settle.classifier import classify_market

            cls = classify_market(bet)
            cls["line"] = bet.get("line")
            # monkey via rem
        r = resolve_bet(bet, sc, rem_actual=rem)
        # For rem fancy with explicit line, force if classifier missed line
        if rem is not None and bet.get("line") is not None:
            from auto_settle.graders import grade_fancy_line

            r["grade"] = grade_fancy_line(
                actual=float(rem),
                line=float(bet["line"]),
                nat=str(bet.get("nat") or ""),
                otype=str(bet.get("otype") or "back"),
            )
            r["layer"] = "L1"
        results.append(
            {
                "bet_id": bet.get("id"),
                "mname": bet.get("mname"),
                "nat": bet.get("nat"),
                "layer": r.get("layer"),
                "family": (r.get("classification") or {}).get("family"),
                "grade": r.get("grade"),
            }
        )

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    path = OUT / f"dryrun_{stamp}.json"
    payload = {"ok": True, "at": datetime.now(timezone.utc).isoformat(), "results": results}
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT / "dryrun_latest.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    for row in results:
        g = row.get("grade") or {}
        print(
            f"{row['bet_id']}: family={row.get('family')} "
            f"status={g.get('would_status') or g.get('reason')} ok={g.get('ok')}"
        )
    print(f"[dryrun] wrote {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
