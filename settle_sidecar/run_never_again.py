#!/usr/bin/env python3
"""Run pack never-again tests with paths adapted for winjet-mern settle_sidecar."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FLASK = ROOT.parent.parent / "winjet247_COMPLETE_20260810" / "winjet247"
# winjet-mern is under scrape2/winjet-mern → parent.parent = scrape2
if not FLASK.is_dir():
    FLASK = Path(r"c:\Users\adity\Downloads\scrape2\winjet247_COMPLETE_20260810\winjet247")

sys.path.insert(0, str(ROOT))
if FLASK.is_dir():
    sys.path.insert(0, str(FLASK))
os.chdir(ROOT)

print("=== _test_settle_never_again ===")
import local_bets as lb


def _ok(name: str, cond: bool, detail: str = "") -> None:
    if not cond:
        raise AssertionError(f"FAIL {name}: {detail}")
    print(f"  PASS {name}" + (f" — {detail}" if detail else ""))


def test_fractional_over() -> None:
    print("== fractional over ==")
    _ok("helper", hasattr(lb, "_is_whole_over_mark") and hasattr(lb, "_runs_at_over_key"))
    _ok("10.3 not whole", not lb._is_whole_over_mark(10.3))
    _ok("10.5 not whole", not lb._is_whole_over_mark(10.5))
    _ok("10.0 is whole", lb._is_whole_over_mark(10.0))
    gmid = "__reg_frac__"
    lb._FANCY_OVER_RUNS[gmid] = {"lkk": {10.0: 98.0, 11.0: 110.0}}
    _ok("10.3 wait", lb._lookup_fancy_actual_run(gmid, "10.3 over run LKK", None) is None)
    _ok("10.5 wait", lb._lookup_fancy_actual_run(gmid, "10.5 over run LKK", None) is None)
    _ok("10.0 ok", lb._lookup_fancy_actual_run(gmid, "10 over runs LKK", None) == 98.0)
    lb._FANCY_OVER_RUNS[gmid] = {"lkk": {10.0: 98.0, 10.3: 103.0, 10.5: 107.0}}
    _ok("10.3 exact", lb._lookup_fancy_actual_run(gmid, "10.3 over run LKK", None) == 103.0)
    _ok("10.5 exact", lb._lookup_fancy_actual_run(gmid, "10.5 over run LKK", None) == 107.0)
    _ok("fuzzy whole blocked", lb._runs_at_over_key({10.0: 98.0}, 10.3) is None)
    lb._FANCY_OVER_RUNS.pop(gmid, None)


def test_only_over_delta() -> None:
    print("== only-over delta ==")
    _ok("helpers", hasattr(lb, "_is_only_over_fancy_nat") and hasattr(lb, "_lookup_only_over_delta"))
    _ok("detect only", lb._is_only_over_fancy_nat("Only 18 over run LKK"))
    _ok("not normal", not lb._is_only_over_fancy_nat("18 over runs LKK"))
    gmid = "__reg_only__"
    lb._FANCY_OVER_RUNS[gmid] = {"lkk": {17.0: 203.0, 18.0: 224.0}}
    _ok("delta 21", lb._lookup_fancy_actual_run(gmid, "Only 18 over run LKK", None) == 21.0)
    _ok("cum 224", lb._lookup_fancy_actual_run(gmid, "18 over runs LKK", None) == 224.0)
    lb._FANCY_OVER_RUNS[gmid] = {"lkk": {18.0: 224.0}}
    _ok("no prev wait", lb._lookup_fancy_actual_run(gmid, "Only 18 over run LKK", None) is None)
    lb._FANCY_OVER_RUNS.pop(gmid, None)


def test_oddeven_payout() -> None:
    print("== oddeven payout ==")
    _ok("rate profit helper", hasattr(lb, "_binary_fancy_rate_profit"))
    row = {
        "market_type": "fancy",
        "mname": "oddeven",
        "nat": "1st inn 19 over run odd even(MP vs LKK)adv",
        "oname": "500000",
        "odds": 1.95,
        "otype": "back",
        "stake": 1000,
        "liability": 1000,
        "status": "won",
        "profit": 5000000,
    }
    _ok("family", lb._row_book_market_family(row) == "oddeven")
    pct = lb._fancy_row_pct(row)
    _ok("pct is odds not oname", pct == 1.95, str(pct))
    win = lb._binary_fancy_pnl(1000, pct, "back", hit=True)
    _ok("win 950", abs(win - 950.0) < 0.01, str(win))
    _ok("lose -1000", lb._binary_fancy_pnl(1000, pct, "back", hit=False) == -1000.0)
    row2 = {**row, "mname": ""}
    _ok("family via nat", lb._row_book_market_family(row2) == "oddeven")
    _ok("stmt 950 not 5M", abs((lb._fancy_settle_wl(row) or 0) - 950.0) < 0.01)
    _ok("stmt row amt 950", abs((lb._bet_row_statement_amt(row) or 0) - 950.0) < 0.01)


def test_select_includes_mname() -> None:
    print("== binary settle SELECT mname ==")
    t = (FLASK / "local_bets.py").read_text(encoding="utf-8", errors="ignore")
    idx = t.find("def _settle_binary_fancy_bets")
    chunk = t[idx : idx + 2500] if idx >= 0 else ""
    _ok("select has mname", "mname" in chunk and "SELECT id, user_id, sid, stake" in chunk)


test_fractional_over()
test_only_over_delta()
test_oddeven_payout()
test_select_includes_mname()
print("ALL PASSED settle never-again")

print("=== _test_crex_never_false_mo (adapted) ===")
import crex_settle as cs
from flashscore_settle import _snapshot_market_is_open, _disk_sport_markets_open

bet = {
    "id": 77,
    "gmid": "584592824",
    "etid": 4,
    "mname": "MATCH_ODDS",
    "nat": "MI London W",
    "otype": "back",
    "event_name": "MI London W v Trent Rockets W",
    "mid": 0,
}

# Disk path expected by flashscore_settle._disk_sport_markets_open
for p in (
    ROOT / "data" / "sport_markets" / "4" / "584592824.json",
    ROOT / "data" / "sport_markets" / "584592824.json",
):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(
        json.dumps(
            {
                "data": [
                    {
                        "mname": "MATCH_ODDS",
                        "status": "OPEN",
                        "gscode": 1,
                        "section": [
                            {"nat": "MI London W", "gstatus": "ACTIVE"},
                            {"nat": "Trent Rockets W", "gstatus": "ACTIVE"},
                            {"nat": "Toss", "gstatus": "ACTIVE"},
                        ],
                    }
                ]
            }
        ),
        encoding="utf-8",
    )

fails = []
if not cs._local_board_blocks_crex(bet):
    fails.append("local_board_blocks_crex should be True for open MIL W board")
if not _disk_sport_markets_open(bet):
    fails.append("disk_sport_markets_open should be True")
if not _snapshot_market_is_open(bet):
    fails.append("snapshot_market_is_open should be True when disk OPEN")
info = cs.find_match_for_bet(bet)
if info is not None:
    fails.append(
        f"find_match_for_bet must return None while board open, got {info.get('key')}"
    )
if not cs._event_wants_women(
    ["MI London W", "Trent Rockets W"], "MI London W v Trent Rockets W"
):
    fails.append("event should want women")

if fails:
    print("FAILED:")
    for f in fails:
        print(" -", f)
    raise SystemExit(1)
print("ALL PASSED crex never-false-mo (adapted)")
print("\nALL PACK GUARDS PASSED")
