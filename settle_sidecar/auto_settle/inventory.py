"""
Inventory distinct pending/live market names by etid — nothing dropped.

Usage:
  python -m auto_settle.inventory
  python -m auto_settle.inventory --sample path/to/bets.json
"""
from __future__ import annotations

import json
import os
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from auto_settle.classifier import classify_market
from auto_settle.etids import sport_for_etid

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("AUTO_SETTLE_INVENTORY_DIR", str(ROOT / "data" / "auto_settle" / "inventory")))


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


SAMPLE_MARKETS: list[dict[str, Any]] = [
    # Cricket (MIL vs TR style)
    {"etid": 4, "market_type": "bookmaker", "mname": "Bookmaker", "nat": "MI London W", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "fancy", "mname": "1 to 25 Balls runs MIL W(MIL W vs TR W)adv", "nat": "No", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "fancy", "mname": "1 to 50 Balls runs TR W(MIL W vs TR W)adv", "nat": "Yes", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "fancy", "mname": "Fall of 1st wkt MIL W(MIL W vs TR W)adv", "nat": "No", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "fancy", "mname": "H Matthews run(MIL W vs TR W)adv", "nat": "Yes", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "fancy", "mname": "Total Match Fours(MIL W vs TR W)adv", "nat": "No", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "fancy1", "mname": "MIL W Will Win the Toss(MIL W vs TR W)adv", "nat": "MIL W Will Win the Toss", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "fancy1", "mname": "H Matthews Score More than K Chathli adv", "nat": "H Matthews Score More than K Chathli", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "fancy1", "mname": "50 Run By B Mooney(MIL W vs TR W)adv", "nat": "50 Run By B Mooney", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "khado", "mname": "1 to 25 Balls Khado run MIL W adv - 7", "nat": "Yes", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "meter", "mname": "Fall of 1st wkt meter MIL W adv", "nat": "No", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "oddeven", "mname": "1st inn 1 to 10 Balls run odd even(MIL W vs TR W)a", "nat": "Odd", "event_name": "MIL W v TR W"},
    {"etid": 4, "market_type": "matka", "mname": "Matka", "nat": "My Bet", "event_name": "MIL W v TR W"},
    # Football
    {"etid": 1, "market_type": "match", "mname": "MATCH_ODDS", "nat": "Concordia Chiajna", "event_name": "Concordia Chiajna v Bihor Oradea"},
    {"etid": 1, "market_type": "bookmaker", "mname": "Bookmaker", "nat": "The Draw", "event_name": "Concordia Chiajna v Bihor Oradea"},
    {"etid": 1, "market_type": "match", "mname": "OVER_UNDER_05", "nat": "Under 0.5 Goals", "event_name": "Concordia Chiajna v Bihor Oradea"},
    {"etid": 1, "market_type": "match", "mname": "OVER_UNDER_25", "nat": "Over 2.5 Goals", "event_name": "Concordia Chiajna v Bihor Oradea"},
    {"etid": 1, "market_type": "match", "mname": "Next Goal 1.0", "nat": "No Goal", "event_name": "Concordia Chiajna v Bihor Oradea"},
    {"etid": 1, "market_type": "match", "mname": "Draw No Bet", "nat": "Concordia Chiajna", "event_name": "Concordia Chiajna v Bihor Oradea"},
    {"etid": 1, "market_type": "match", "mname": "Both Teams To Score", "nat": "Yes", "event_name": "Concordia Chiajna v Bihor Oradea"},
    # Table tennis
    {"etid": 8, "market_type": "match", "mname": "MATCH_ODDS", "nat": "Hiroto Shinozuka", "event_name": "Hiroto Shinozuka v Felix Lebrun"},
    {"etid": 8, "market_type": "match", "mname": "2nd Set Winner Home/Away", "nat": "Felix Lebrun", "event_name": "Hiroto Shinozuka v Felix Lebrun"},
    {"etid": 8, "market_type": "match", "mname": "3rd Set Winner Home/Away", "nat": "Hiroto Shinozuka", "event_name": "Hiroto Shinozuka v Felix Lebrun"},
    {"etid": 8, "market_type": "match", "mname": "1st Set Winner Home/Away", "nat": "Hiroto Shinozuka", "event_name": "Hiroto Shinozuka v Felix Lebrun"},
]


def classify_rows(rows: list[dict[str, Any]]) -> dict[str, Any]:
    by_family: Counter[str] = Counter()
    by_etid: dict[str, Counter[str]] = defaultdict(Counter)
    unclassified: list[dict[str, Any]] = []
    mapped: list[dict[str, Any]] = []
    for r in rows:
        cls = classify_market(r)
        fam = str(cls.get("family") or "unclassified")
        by_family[fam] += 1
        et = str(r.get("etid") or "?")
        by_etid[et][fam] += 1
        row = {
            "etid": r.get("etid"),
            "sport": sport_for_etid(int(r.get("etid") or 0)),
            "market_type": r.get("market_type"),
            "mname": r.get("mname"),
            "nat": r.get("nat"),
            "family": fam,
            "kind": cls.get("kind"),
            "graded": cls.get("graded"),
            "reason": cls.get("reason"),
            "set_index": cls.get("set_index"),
            "balls": cls.get("balls"),
            "line": cls.get("line"),
            "metric": cls.get("metric"),
        }
        if fam == "unclassified" or not cls.get("graded"):
            unclassified.append(row)
        else:
            mapped.append(row)
    return {
        "ok": True,
        "at": _utc(),
        "total": len(rows),
        "mapped": len(mapped),
        "unclassified_or_staff": len(unclassified),
        "by_family": dict(by_family),
        "by_etid": {k: dict(v) for k, v in by_etid.items()},
        "rows_mapped": mapped,
        "rows_unclassified": unclassified,
    }


def load_db_pending() -> list[dict[str, Any]]:
    try:
        from auto_settle.engine import load_pending_bets

        return load_pending_bets(limit=2000)
    except Exception:
        return []


def main(argv: Optional[list[str]] = None) -> int:
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", help="JSON list of bets, or 'builtin'")
    ap.add_argument("--out", default="")
    args = ap.parse_args(argv)
    OUT.mkdir(parents=True, exist_ok=True)

    if args.sample == "builtin" or not args.sample:
        rows = list(SAMPLE_MARKETS)
        db_rows = load_db_pending()
        if db_rows:
            rows.extend(db_rows)
    else:
        rows = json.loads(Path(args.sample).read_text(encoding="utf-8"))
        if isinstance(rows, dict):
            rows = rows.get("bets") or rows.get("rows") or []

    report = classify_rows(rows)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    path = Path(args.out) if args.out else OUT / f"inventory_{stamp}.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT / "latest.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"[inventory] total={report['total']} mapped={report['mapped']} "
        f"unclassified={report['unclassified_or_staff']} -> {path}"
    )
    print("[inventory] by_family:", json.dumps(report["by_family"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
