#!/usr/bin/env python3
"""
Final local test suite for auto_settle (no DB write).

  python -m auto_settle.run_tests
"""
from __future__ import annotations

import json
import sys
from typing import Any

from auto_settle.classifier import classify_market
from auto_settle.graders import grade_fancy_line
from auto_settle.graders import cricket as g_cricket
from auto_settle.graders import football as g_football
from auto_settle.graders import racket as g_racket
from auto_settle.inventory import SAMPLE_MARKETS, classify_rows
from auto_settle.matka import grade_matka
from auto_settle.scorecard_adapt import adapt_cricket, adapt_football, adapt_racket


def _ok(name: str, cond: bool, detail: str = "") -> bool:
    status = "PASS" if cond else "FAIL"
    extra = f" — {detail}" if detail else ""
    print(f"  [{status}] {name}{extra}")
    return cond


def test_classifier() -> bool:
    print("\n== classifier ==")
    report = classify_rows(SAMPLE_MARKETS)
    mapped = report["mapped"]
    uncl = report["rows_unclassified"]
    # matka is expected staff (graded=False) — only true unclassified fails
    real_uncl = [r for r in uncl if r.get("family") == "unclassified"]
    matka = [r for r in uncl if r.get("family") == "matka"]
    ok = True
    ok &= _ok("sample count 24", report["total"] == 24, str(report["total"]))
    ok &= _ok("no silent unclassified", len(real_uncl) == 0, json.dumps(real_uncl)[:200])
    ok &= _ok("matka staff path", len(matka) == 1)
    ok &= _ok("has set_winner", report["by_family"].get("set_winner", 0) >= 3)
    ok &= _ok("has btts", report["by_family"].get("btts", 0) >= 1)
    ok &= _ok("has draw_no_bet", report["by_family"].get("draw_no_bet", 0) >= 1)
    ok &= _ok("has fancy_balls", report["by_family"].get("fancy_balls", 0) >= 2)
    return ok


def test_cricket_fancy() -> bool:
    print("\n== cricket fancy ==")
    ok = True
    # No @ 28, actual 20 -> won
    g = grade_fancy_line(actual=20, line=28, nat="No", otype="back")
    ok &= _ok("1to25 No@28 actual20 -> won", g.get("would_status") == "won", str(g))
    g2 = grade_fancy_line(actual=50, line=28, nat="No", otype="back")
    ok &= _ok("1to25 No@28 actual50 -> lost", g2.get("would_status") == "lost", str(g2))
    g3 = grade_fancy_line(actual=50, line=28, nat="Yes", otype="back")
    ok &= _ok("1to25 Yes@28 actual50 -> won", g3.get("would_status") == "won", str(g3))

    sc = adapt_cricket(
        {
            "finished": True,
            "toss": "MIL W opt to bat",
            "ball_bands": [{"team_key": "MIL W", "balls": 25, "runs": 20, "complete": True}],
            "innings": [
                {
                    "tI": {"n": "MIL W", "r": 140, "w": 6},
                    "bt": [
                        {"n": "H Matthews", "r": 55, "b": 40, "_4": 6, "_6": 1, "out": True, "outS": "c x b y"},
                        {"n": "K Chathli", "r": 12, "b": 10, "_4": 1, "_6": 0, "out": True, "outS": "lbw b z"},
                    ],
                    "bw": [{"n": "Bowler A", "r": 30, "w": 2, "ov": "4.0", "d": 8}],
                    "fow": [{"sc": "18/1", "n": "X", "ov": "2.2"}],
                }
            ],
        }
    )
    cls = classify_market(
        {
            "etid": 4,
            "market_type": "fancy",
            "mname": "Fall of 1st wkt MIL W(MIL W vs TR W)adv",
            "nat": "No",
            "event_name": "MIL W v TR W",
        }
    )
    # inject line
    cls["line"] = 22
    g4 = g_cricket.grade_cricket_bet(
        {"nat": "No", "otype": "back", "mname": "Fall of 1st wkt MIL W"},
        sc,
        cls,
    )
    ok &= _ok("FOW No@22 actual18 -> won", g4.get("ok") and g4.get("would_status") == "won", str(g4))

    cls_oe = classify_market(
        {
            "etid": 4,
            "market_type": "oddeven",
            "mname": "1st inn 1 to 25 Balls run odd even",
            "nat": "Even",
            "event_name": "MIL W v TR W",
        }
    )
    g5 = g_cricket.grade_cricket_bet(
        {"nat": "Even", "otype": "back", "mname": "1st inn 1 to 25 Balls run odd even"},
        sc,
        cls_oe,
    )
    ok &= _ok("oddeven 20 -> Even won", g5.get("ok") and g5.get("would_status") == "won", str(g5))

    g_toss = g_cricket.grade_cricket_bet(
        {"nat": "MIL W Will Win the Toss", "otype": "back", "mname": "MIL W Will Win the Toss"},
        sc,
        {"kind": "toss", "family": "fancy1_toss"},
    )
    ok &= _ok("toss MIL W -> won", g_toss.get("would_status") == "won", str(g_toss))

    g_m = grade_matka({"id": 1, "gmid": "x", "mname": "Matka", "nat": "My Bet"})
    ok &= _ok("matka no invent", g_m.get("ok") is False and "matka" in str(g_m.get("reason")))
    return ok


def test_football() -> bool:
    print("\n== football ==")
    ok = True
    sc00 = adapt_football(
        {
            "finished": True,
            "home": "Concordia Chiajna",
            "away": "Bihor Oradea",
            "home_goals": 0,
            "away_goals": 0,
        }
    )
    sc21 = adapt_football(
        {
            "finished": True,
            "home": "Concordia Chiajna",
            "away": "Bihor Oradea",
            "home_goals": 2,
            "away_goals": 1,
            "goals": [{"side": "home"}, {"side": "away"}, {"side": "home"}],
        }
    )

    g = g_football.grade_match_odds(
        {"nat": "The Draw", "otype": "back", "event_name": "Concordia Chiajna v Bihor Oradea"},
        sc00,
    )
    ok &= _ok("0-0 Draw won", g.get("would_status") == "won", str(g))

    g = g_football.grade_over_under(
        {"nat": "Under 0.5 Goals", "otype": "back"}, sc00, 0.5
    )
    ok &= _ok("0-0 Under 0.5 won", g.get("would_status") == "won", str(g))

    g = g_football.grade_over_under(
        {"nat": "Over 0.5 Goals", "otype": "back"}, sc00, 0.5
    )
    ok &= _ok("0-0 Over 0.5 lost", g.get("would_status") == "lost", str(g))

    g = g_football.grade_btts({"nat": "No", "otype": "back"}, sc00)
    ok &= _ok("0-0 BTTS No won", g.get("would_status") == "won", str(g))

    g = g_football.grade_dnb(
        {"nat": "Concordia Chiajna", "otype": "back"}, sc00
    )
    ok &= _ok("0-0 DNB void", g.get("would_status") == "cancelled", str(g))

    g = g_football.grade_next_goal(
        {"nat": "No Goal", "otype": "back"}, sc00, 1.0
    )
    ok &= _ok("0-0 NextGoal No Goal won", g.get("would_status") == "won", str(g))

    g = g_football.grade_match_odds(
        {"nat": "Concordia Chiajna", "otype": "back"}, sc21
    )
    ok &= _ok("2-1 home MO won", g.get("would_status") == "won", str(g))

    g = g_football.grade_over_under(
        {"nat": "Over 2.5 Goals", "otype": "back"}, sc21, 2.5
    )
    ok &= _ok("2-1 Over 2.5 won", g.get("would_status") == "won", str(g))

    g = g_football.grade_btts({"nat": "Yes", "otype": "back"}, sc21)
    ok &= _ok("2-1 BTTS Yes won", g.get("would_status") == "won", str(g))

    g = g_football.grade_dnb(
        {"nat": "Concordia Chiajna", "otype": "back"}, sc21
    )
    ok &= _ok("2-1 DNB home won", g.get("would_status") == "won", str(g))

    g = g_football.grade_next_goal(
        {"nat": "Concordia Chiajna", "otype": "back"}, sc21, 1.0
    )
    ok &= _ok("NextGoal1 home won", g.get("would_status") == "won", str(g))
    return ok


def test_table_tennis() -> bool:
    print("\n== table tennis ==")
    ok = True
    sc = adapt_racket(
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
    g = g_racket.grade_match_odds({"nat": "Hiroto Shinozuka", "otype": "back"}, sc)
    ok &= _ok("TT MO 2-1 home won", g.get("would_status") == "won", str(g))
    g = g_racket.grade_set_winner({"nat": "Felix Lebrun", "otype": "back"}, sc, 2)
    ok &= _ok("2nd set away won", g.get("would_status") == "won", str(g))
    g = g_racket.grade_set_winner({"nat": "Hiroto Shinozuka", "otype": "back"}, sc, 3)
    ok &= _ok("3rd set home won", g.get("would_status") == "won", str(g))
    g = g_racket.grade_set_winner({"nat": "Hiroto Shinozuka", "otype": "back"}, sc, 4)
    ok &= _ok("4th set unplayed void", g.get("would_status") == "cancelled", str(g))
    return ok


def test_flashscore_tt_scrape() -> bool:
    print("\n== flashscore table_tennis scrape ==")
    try:
        from flashscore_scrape import scrape_sport

        p = scrape_sport("table_tennis", day_offset=0)
        n = int((p.get("counts") or {}).get("total") or 0)
        return _ok("scrape ok + matches", bool(p.get("ok")) and n > 0, str(p.get("counts")))
    except Exception as exc:
        return _ok("scrape ok + matches", False, str(exc))


def main() -> int:
    print("auto_settle final tests (APPLY off — grade only)")
    results = [
        test_classifier(),
        test_cricket_fancy(),
        test_football(),
        test_table_tennis(),
        test_flashscore_tt_scrape(),
    ]
    passed = sum(1 for r in results if r)
    total = len(results)
    print(f"\n=== RESULT: {passed}/{total} groups passed ===")
    if all(results):
        print("READY FOR TESTING — next: deploy with AUTO_SETTLE_APPLY=0 then audit")
        return 0
    print("FAILED — fix before live apply")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
