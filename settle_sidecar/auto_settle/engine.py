"""
Unified L1→L4 settle engine.

L1: upstream handled by local_bets / resolver (optional call-through)
L2: scorecard graders (this package)
L3: flashscore_settle + crex_settle
L4: dead-letter + stale (resolver)
"""
from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from auto_settle.classifier import classify_market
from auto_settle.deadletter import audit, dead_letter
from auto_settle.etids import sport_for_etid
from auto_settle.graders import cricket as g_cricket
from auto_settle.graders import football as g_football
from auto_settle.graders import racket as g_racket
from auto_settle.scorecard_adapt import adapt_cricket, adapt_football, adapt_racket

ROOT = Path(__file__).resolve().parent.parent


def _env_apply() -> bool:
    return os.environ.get("AUTO_SETTLE_APPLY", "0").strip().lower() in (
        "1",
        "true",
        "yes",
    )


def _env_interval() -> float:
    try:
        return max(2.0, float(os.environ.get("AUTO_SETTLE_INTERVAL_SEC", "5") or 5))
    except ValueError:
        return 5.0


APPLY = _env_apply()
INTERVAL = _env_interval()
_LAST = 0.0


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


def resolve_bet(
    bet: dict[str, Any],
    scorecard: Optional[dict[str, Any]] = None,
    *,
    rem_actual: Optional[float] = None,
) -> dict[str, Any]:
    """
    Grade one bet. Prefer rem_actual (L1) for fancy lines when provided.
    """
    cls = classify_market(bet)
    out: dict[str, Any] = {
        "bet_id": bet.get("id"),
        "gmid": bet.get("gmid"),
        "classification": cls,
        "grade": None,
        "layer": None,
    }

    if cls.get("family") == "unclassified":
        dead_letter(bet, "unclassified_market", classification=cls)
        out["grade"] = {"ok": False, "reason": "unclassified"}
        out["layer"] = "L4"
        return out

    if cls.get("family") == "matka":
        from auto_settle.matka import grade_matka

        g = grade_matka(bet)
        out["grade"] = g
        out["layer"] = "L4"
        return out

    # L1 rem for fancy lines
    if rem_actual is not None and cls.get("kind") in ("fancy_line",) and cls.get("line") is not None:
        from auto_settle.graders import grade_fancy_line

        g = grade_fancy_line(
            actual=float(rem_actual),
            line=float(cls["line"]),
            nat=str(bet.get("nat") or ""),
            otype=str(bet.get("otype") or "back"),
        )
        out["grade"] = g
        out["layer"] = "L1"
        return out

    if not scorecard:
        out["grade"] = {"ok": False, "reason": "no_scorecard"}
        out["layer"] = "L2"
        return out

    if not isinstance(scorecard, dict):
        # gamedetailPrivate headers arrive as list[] — never call .get on them
        out["grade"] = {"ok": False, "reason": "scorecard_not_dict"}
        out["layer"] = "L2"
        return out

    sport = cls.get("sport_hint") or sport_for_etid(int(bet.get("etid") or 0))
    kind = cls.get("kind")
    family = cls.get("family")

    if sport == "football" or kind in (
        "over_under",
        "draw_no_bet",
        "btts",
        "next_goal",
    ):
        sc = (
            scorecard
            if scorecard.get("sport") == "football"
            else adapt_football(scorecard)
        )
        if kind == "match_odds" or family in ("match_odds", "bookmaker"):
            g = g_football.grade_match_odds(bet, sc)
        elif kind == "over_under":
            g = g_football.grade_over_under(bet, sc, cls.get("line"))
        elif kind == "draw_no_bet":
            g = g_football.grade_dnb(bet, sc)
        elif kind == "btts":
            g = g_football.grade_btts(bet, sc)
        elif kind == "next_goal":
            g = g_football.grade_next_goal(bet, sc, cls.get("line"))
        else:
            g = {"ok": False, "reason": f"football_kind:{kind}"}
        out["grade"] = g
        out["layer"] = "L2"
        return out

    if sport in ("table_tennis", "tennis") or kind in (
        "set_winner",
        "correct_score_sets",
        "correct_score_set_games",
        "set_handicap",
        "racket_totals",
        "game_winner",
        "point_winner",
        "game_to_deuce",
        "race_to",
    ):
        sc = (
            scorecard
            if scorecard.get("sport") in ("table_tennis", "tennis")
            else adapt_racket(scorecard, sport=sport if sport in ("table_tennis", "tennis") else "table_tennis")
        )
        if kind == "match_odds" or family in ("match_odds", "bookmaker"):
            g = g_racket.grade_match_odds(bet, sc)
        elif kind == "set_winner":
            g = g_racket.grade_set_winner(bet, sc, cls.get("set_index"))
        elif kind == "game_winner":
            g = g_racket.grade_game_winner(
                bet, sc, cls.get("set_index"), cls.get("game_index")
            )
        elif kind == "point_winner":
            g = g_racket.grade_point_winner(
                bet,
                sc,
                cls.get("set_index"),
                cls.get("game_index"),
                cls.get("point_index"),
            )
        elif kind == "game_to_deuce":
            g = g_racket.grade_game_to_deuce(
                bet, sc, cls.get("set_index"), cls.get("game_index")
            )
        elif kind == "race_to":
            g = g_racket.grade_race_to(bet, sc, cls.get("set_index"), cls.get("line"))
        elif kind == "correct_score_sets":
            g = g_racket.grade_correct_score_sets(bet, sc)
        elif kind == "correct_score_set_games":
            g = g_racket.grade_correct_score_set_games(bet, sc, cls.get("set_index"))
        else:
            g = {"ok": False, "reason": f"racket_kind_needs_inventory:{kind}"}
            if not g.get("ok"):
                dead_letter(bet, "racket_extended_ungraded", classification=cls, grade=g)
        out["grade"] = g
        out["layer"] = "L2"
        return out

    # Cricket
    sc = scorecard if scorecard.get("sport") == "cricket" else adapt_cricket(scorecard)
    if kind == "match_odds" or family in ("match_odds", "bookmaker"):
        # Use football-style on winner text / scores
        winner = str(sc.get("winner") or "")
        if "won" in winner.lower():
            import re

            m = re.match(r"^(.+?)\s+won\b", winner, re.I)
            wname = m.group(1).strip() if m else winner
        else:
            wname = winner
        fake = {
            "finished": sc.get("finished", True),
            "home": sc.get("spnnation1") or "",
            "away": sc.get("spnnation2") or "",
            "home_goals": 1,
            "away_goals": 0,
            "winner": wname or "draw",
        }
        # Prefer Crex/Flashscore L3 for cricket MO; still try name vs winner
        from auto_settle.graders import team_score as ts

        sel = str(bet.get("nat") or "")
        otype = str(bet.get("otype") or "back").lower()
        if not wname:
            g = {"ok": False, "reason": "cricket_mo_no_winner"}
        else:
            won = ts(sel, wname) >= 0.45
            bet_won = (not won) if otype == "lay" else won
            g = {
                "ok": True,
                "kind": "match_odds",
                "would_status": "won" if bet_won else "lost",
                "winner": wname,
            }
        out["grade"] = g
        out["layer"] = "L2"
        return out

    g = g_cricket.grade_cricket_bet(bet, sc, cls)
    out["grade"] = g
    out["layer"] = "L2"
    if not g.get("ok") and g.get("reason") in (
        "actual_missing:" + str(cls.get("family")),
        "matka_declare_or_staff",
    ):
        dead_letter(bet, g.get("reason") or "ungradable", classification=cls)
    return out


def apply_grade(bet: dict[str, Any], grade: dict[str, Any]) -> bool:
    """Apply won/lost/cancelled via flashscore_settle.apply_bet_settle when available."""
    if not APPLY or not grade.get("ok"):
        return False
    status = grade.get("would_status")
    if status not in ("won", "lost", "cancelled"):
        return False
    try:
        from flashscore_settle import apply_bet_settle

        return bool(apply_bet_settle(bet, status))
    except Exception as exc:
        audit(str(bet.get("gmid") or ""), "apply_err", error=str(exc), bet_id=bet.get("id"))
        return False


def load_pending_bets(limit: int = 400) -> list[dict[str, Any]]:
    try:
        from db import get_conn
        import psycopg2.extras
    except Exception as exc:
        print(f"[auto-settle] db: {exc}", flush=True)
        return []
    rows: list[dict[str, Any]] = []
    try:
        with get_conn() as conn:
            cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
            cur.execute(
                """
                SELECT id, user_id, gmid, etid, mid, sid, market_type, mname, nat,
                       oname, otype, odds, stake, liability, profit, status,
                       event_name, placed_at
                FROM bets
                WHERE status IN ('pending', 'matched')
                  AND COALESCE(etid, 0) <> 0
                ORDER BY id ASC
                LIMIT %s
                """,
                (limit,),
            )
            for r in cur.fetchall():
                d = dict(r)
                for k, v in list(d.items()):
                    if hasattr(v, "isoformat"):
                        d[k] = v.isoformat()
                rows.append(d)
    except Exception as exc:
        print(f"[auto-settle] pending: {exc}", flush=True)
    return rows


def _fetch_scorecard_for_bet(bet: dict[str, Any]) -> Optional[dict[str, Any]]:
    gmid = str(bet.get("gmid") or "")
    etid = int(bet.get("etid") or 0)
    try:
        from deploy.sport_result_resolver import fetch_scorecard_http_first

        sc, _src = fetch_scorecard_http_first(gmid, etid or None)
        if sc:
            return sc
    except Exception:
        pass
    try:
        import local_bets as lb

        sc = lb._fetch_live_scorecard(gmid, force=False)
        if sc:
            return sc
    except Exception:
        pass
    # disk cache under data/auto_settle/scorecards/{gmid}.json
    path = ROOT / "data" / "auto_settle" / "scorecards" / f"{gmid}.json"
    if path.is_file():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return None


def poll_auto_settle_once() -> int:
    """
    Grade pending bets with L2; L3 via existing flashscore/crex polls.
    Settles as soon as score/rem makes a market gradable (APPLY=1).
    Returns number of applied settles (0 in dry-run).
    """
    global _LAST, APPLY, INTERVAL
    # Re-read env each tick so .env tweaks apply without code edit
    APPLY = _env_apply()
    INTERVAL = _env_interval()
    now = time.time()
    if now - _LAST < INTERVAL and _LAST > 0:
        return 0
    _LAST = now

    applied = 0
    pending = load_pending_bets()
    by_gmid: dict[str, list[dict[str, Any]]] = {}
    for b in pending:
        by_gmid.setdefault(str(b.get("gmid") or ""), []).append(b)

    for gmid, bets in by_gmid.items():
        if not gmid:
            continue
        sc_raw = _fetch_scorecard_for_bet(bets[0])
        for bet in bets:
            result = resolve_bet(bet, sc_raw)
            grade = result.get("grade") or {}
            audit(
                gmid,
                "grade",
                bet_id=bet.get("id"),
                layer=result.get("layer"),
                family=(result.get("classification") or {}).get("family"),
                grade=grade,
            )
            if grade.get("ok") and APPLY:
                if apply_grade(bet, grade):
                    applied += 1

    # L3 backups (self-throttled inside)
    try:
        from flashscore_settle import poll_flashscore_settlement_once

        applied += int(poll_flashscore_settlement_once() or 0)
    except Exception as exc:
        print(f"[auto-settle] flashscore: {exc}", flush=True)
    try:
        from crex_settle import poll_crex_settlement_once

        applied += int(poll_crex_settlement_once() or 0)
    except Exception as exc:
        print(f"[auto-settle] crex: {exc}", flush=True)

    return applied


def main(argv: Optional[list[str]] = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(description="Auto settle engine")
    ap.add_argument("--once", action="store_true")
    ap.add_argument("--apply", action="store_true", help="set AUTO_SETTLE_APPLY=1")
    args = ap.parse_args(argv)
    if args.apply:
        os.environ["AUTO_SETTLE_APPLY"] = "1"
        global APPLY
        APPLY = True
    n = poll_auto_settle_once()
    print(json.dumps({"ok": True, "applied": n, "apply": APPLY, "at": _utc()}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
