#!/usr/bin/env python3
"""
Permanent regression suite for settle bugs that must never return:
  1) Fractional over (10.3/10.5) must not settle from whole-over 10.0
  2) Only-N-over must use delta, not cumulative total
  3) Oddeven win must not use oname liquidity; decimal odds → stake*(odds-1)
  4) Statement fancy W/L must match settle P/L for oddeven
"""
from __future__ import annotations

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
        "profit": 5000000,  # stale junk must be ignored by statement
    }
    _ok("family", lb._row_book_market_family(row) == "oddeven")
    pct = lb._fancy_row_pct(row)
    _ok("pct is odds not oname", pct == 1.95, str(pct))
    win = lb._binary_fancy_pnl(1000, pct, "back", hit=True)
    _ok("win 950", abs(win - 950.0) < 0.01, str(win))
    _ok("lose -1000", lb._binary_fancy_pnl(1000, pct, "back", hit=False) == -1000.0)
    # no mname — nat must still classify oddeven
    row2 = {**row, "mname": ""}
    _ok("family via nat", lb._row_book_market_family(row2) == "oddeven")
    _ok("stmt 950 not 5M", abs((lb._fancy_settle_wl(row) or 0) - 950.0) < 0.01, str(lb._fancy_settle_wl(row)))
    _ok("stmt row amt 950", abs((lb._bet_row_statement_amt(row) or 0) - 950.0) < 0.01)


def test_select_includes_mname() -> None:
    print("== binary settle SELECT mname ==")
    from pathlib import Path
    t = Path("/var/www/winjet247/local_bets.py").read_text(encoding="utf-8", errors="ignore")
    # binary settle query must select mname
    idx = t.find("def _settle_binary_fancy_bets")
    chunk = t[idx : idx + 2500]
    _ok("select has mname", "mname" in chunk and "SELECT id, user_id, sid, stake" in chunk)


def main() -> None:
    print("settle never-again regression")
    test_fractional_over()
    test_only_over_delta()
    test_oddeven_payout()
    test_select_includes_mname()
    print("ALL NEVER-AGAIN CHECKS PASSED")


if __name__ == "__main__":
    main()
