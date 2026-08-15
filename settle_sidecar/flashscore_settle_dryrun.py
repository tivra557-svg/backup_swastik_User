#!/usr/bin/env python3
"""
Flashscore auto-settle — Phase 1 dry-run (football Match Odds + Over/Under).

Does NOT write to DB. Matches pending/sample bets to scraped Flashscore results
and prints what WOULD settle.

Usage:
  python flashscore_settle_dryrun.py
  python flashscore_settle_dryrun.py --bets output/flashscore/sample_football_bets.json
  python flashscore_settle_dryrun.py --days 0,-1
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from flashscore_scrape import scrape_sport

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "output" / "flashscore"


def _norm(s: str) -> str:
    t = str(s or "").lower()
    t = t.replace("&", " and ")
    t = re.sub(r"\(.*?\)", " ", t)  # drop (Eng)/(Ita)
    t = re.sub(r"[^a-z0-9]+", " ", t)
    t = re.sub(r"\b(fc|cf|sc|afc|w|women|women s)\b", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def _tokens(s: str) -> set[str]:
    stop = {"the", "and", "fc", "cf", "sc", "afc", "united", "city", "town"}
    return {t for t in _norm(s).split() if len(t) > 1 and t not in stop}


def _team_score(a: str, b: str) -> float:
    na, nb = _norm(a), _norm(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        return 0.92
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return 0.0
    inter = ta & tb
    if not inter:
        # initialism: "manchester united" vs "man utd"
        return 0.0
    return len(inter) / max(len(ta), len(tb))


def match_flashscore(
    home_hint: str,
    away_hint: str,
    finished: list[dict[str, Any]],
    *,
    min_score: float = 0.55,
) -> Optional[tuple[dict[str, Any], float]]:
    """Find best finished Flashscore match for two team names."""
    best: Optional[dict[str, Any]] = None
    best_sc = 0.0
    for m in finished:
        if m.get("stage") != "3":
            continue
        fh, fa = m.get("home") or "", m.get("away") or ""
        # same orientation
        s1 = (_team_score(home_hint, fh) + _team_score(away_hint, fa)) / 2.0
        # swapped
        s2 = (_team_score(home_hint, fa) + _team_score(away_hint, fh)) / 2.0
        sc = max(s1, s2)
        if sc > best_sc:
            best_sc = sc
            best = m
    if best is None or best_sc < min_score:
        return None
    return best, best_sc


def _parse_event_teams(event_name: str) -> tuple[str, str]:
    text = str(event_name or "").strip()
    for sep in (" v ", " vs ", " VS ", " V ", " - "):
        if sep in text:
            a, b = text.split(sep, 1)
            return a.strip(), b.strip()
    return text, ""


def _classify_bet(bet: dict[str, Any]) -> Optional[str]:
    """Return 'match_odds' | 'over_under' | None (unsupported)."""
    mname = str(bet.get("mname") or "").strip().lower().replace(" ", "_")
    nat = str(bet.get("nat") or "").strip().lower()
    market_type = str(bet.get("market_type") or "").strip().lower()

    if "over_under" in mname or mname.startswith("over_under"):
        return "over_under"
    if re.search(r"\b(over|under)\s+\d+(\.\d+)?\b", nat):
        return "over_under"
    if re.search(r"\b(over|under)\s+\d+(\.\d+)?\b", mname.replace("_", " ")):
        return "over_under"
    if mname in ("match_odds", "bookmaker", "match odds"):
        return "match_odds"
    if market_type in ("match", "match1", "bookmaker") and "over" not in mname and "under" not in mname:
        if "fancy" in mname or mname in ("normal",):
            return None
        return "match_odds"
    return None


def _parse_ou_line(bet: dict[str, Any]) -> Optional[tuple[str, float]]:
    """Return ('over'|'under', line) from nat/mname."""
    blob = f"{bet.get('nat') or ''} {bet.get('mname') or ''} {bet.get('oname') or ''}"
    m = re.search(r"\b(over|under)\s+(\d+(?:\.\d+)?)\b", blob, re.I)
    if not m:
        return None
    return m.group(1).lower(), float(m.group(2))


def grade_match_odds(bet: dict[str, Any], fs: dict[str, Any]) -> dict[str, Any]:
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
        # Which side did the user pick?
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
    parsed = _parse_ou_line(bet)
    if not parsed:
        return {"ok": False, "reason": "ou_line_unparsed"}
    side, line = parsed
    total = fs.get("total_goals")
    if total is None:
        try:
            total = int(fs.get("home_score")) + int(fs.get("away_score"))
        except Exception:
            return {"ok": False, "reason": "no_total_goals"}
    total = int(total)
    otype = str(bet.get("otype") or "back").lower()
    # Under 1.5 wins if total < 1.5; Over 1.5 wins if total > 1.5
    under_hits = total < line
    over_hits = total > line
    # Exactly on line (e.g. 2.0 with 2 goals) → push/void in some books; we flag void
    if abs(total - line) < 1e-9 or (line == int(line) and total == int(line)):
        # Asian-style whole lines: push; for .5 lines total never equals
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


def load_finished(days: list[int]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for day in days:
        payload = scrape_sport("football", day_offset=day)
        for m in payload.get("matches") or []:
            if m.get("stage") != "3":
                continue
            eid = m.get("event_id")
            if eid in seen:
                continue
            seen.add(eid)
            out.append(m)
    return out


def dryrun_bets(
    bets: list[dict[str, Any]],
    finished: list[dict[str, Any]],
) -> dict[str, Any]:
    results: list[dict[str, Any]] = []
    for bet in bets:
        kind = _classify_bet(bet)
        row: dict[str, Any] = {
            "bet_id": bet.get("id"),
            "gmid": bet.get("gmid"),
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
            results.append(row)
            continue

        home, away = _parse_event_teams(str(bet.get("event_name") or ""))
        if not home or not away:
            row["action"] = "skip"
            row["reason"] = "event_name_unparsed"
            results.append(row)
            continue

        hit = match_flashscore(home, away, finished)
        if not hit:
            row["action"] = "wait"
            row["reason"] = "no_flashscore_match"
            row["teams"] = [home, away]
            results.append(row)
            continue

        fs, conf = hit
        row["flashscore"] = {
            "event_id": fs.get("event_id"),
            "home": fs.get("home"),
            "away": fs.get("away"),
            "score": f"{fs.get('home_score')}-{fs.get('away_score')}",
            "total_goals": fs.get("total_goals"),
            "winner": fs.get("winner"),
            "match_confidence": round(conf, 3),
            "url": fs.get("url"),
        }
        grade = (
            grade_over_under(bet, fs)
            if kind == "over_under"
            else grade_match_odds(bet, fs)
        )
        if not grade.get("ok"):
            row["action"] = "skip"
            row["reason"] = grade.get("reason")
            row["grade"] = grade
            results.append(row)
            continue
        row["action"] = "would_settle"
        row["would_status"] = grade.get("would_status")
        row["grade"] = grade
        results.append(row)

    summary = {
        "would_settle": sum(1 for r in results if r.get("action") == "would_settle"),
        "wait": sum(1 for r in results if r.get("action") == "wait"),
        "skip": sum(1 for r in results if r.get("action") == "skip"),
        "won": sum(1 for r in results if r.get("would_status") == "won"),
        "lost": sum(1 for r in results if r.get("would_status") == "lost"),
        "cancelled": sum(1 for r in results if r.get("would_status") == "cancelled"),
    }
    return {
        "ok": True,
        "dry_run": True,
        "scraped_at": datetime.now(timezone.utc).isoformat(),
        "finished_matches_loaded": len(finished),
        "summary": summary,
        "results": results,
    }


SAMPLE_BETS = [
    {
        "id": 20,
        "gmid": "676471048",
        "etid": 1,
        "market_type": "match",
        "mname": "Over_Under_1.5",
        "nat": "Under 1.5",
        "otype": "back",
        "odds": "1.80",
        "stake": "1000",
        "event_name": "Chelsea v Juventus",
        "status": "pending",
    },
    {
        "id": 21,
        "gmid": "676471048",
        "etid": 1,
        "market_type": "match",
        "mname": "Over_Under_2.5",
        "nat": "Under 2.5",
        "otype": "back",
        "odds": "1.50",
        "stake": "1000",
        "event_name": "Chelsea v Juventus",
        "status": "pending",
    },
    {
        "id": 22,
        "gmid": "676471048",
        "etid": 1,
        "market_type": "match",
        "mname": "Match_Odds",
        "nat": "Chelsea",
        "otype": "back",
        "odds": "2.10",
        "stake": "500",
        "event_name": "Chelsea v Juventus",
        "status": "pending",
    },
    {
        "id": 23,
        "gmid": "676471048",
        "etid": 1,
        "market_type": "match",
        "mname": "Match_Odds",
        "nat": "Juventus",
        "otype": "back",
        "odds": "3.20",
        "stake": "500",
        "event_name": "Chelsea v Juventus",
        "status": "pending",
    },
    {
        "id": 99,
        "gmid": "fake",
        "etid": 4,
        "market_type": "fancy",
        "mname": "Normal",
        "nat": "27 over run NZ",
        "otype": "back",
        "odds": "100",
        "stake": "100",
        "event_name": "New Zealand v India",
        "status": "pending",
    },
]


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bets", default="", help="JSON list of bets (optional)")
    ap.add_argument("--days", default="0,-1", help="day offsets to scrape")
    ap.add_argument("--out", default=str(OUT / "settle_dryrun.json"))
    args = ap.parse_args(argv)

    if args.bets:
        bets = json.loads(Path(args.bets).read_text(encoding="utf-8"))
        if isinstance(bets, dict) and "bets" in bets:
            bets = bets["bets"]
    else:
        bets = SAMPLE_BETS
        sample_path = OUT / "sample_football_bets.json"
        OUT.mkdir(parents=True, exist_ok=True)
        sample_path.write_text(json.dumps(bets, indent=2), encoding="utf-8")

    days = [int(x.strip()) for x in str(args.days).split(",") if x.strip()]
    print(f"scraping football days={days} …")
    finished = load_finished(days)
    print(f"finished football matches: {len(finished)}")

    report = dryrun_bets(bets, finished)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print("\n=== DRY-RUN SUMMARY ===")
    print(json.dumps(report["summary"], indent=2))
    print("\n=== PER BET ===")
    for r in report["results"]:
        action = r.get("action")
        st = r.get("would_status") or "-"
        fs = r.get("flashscore") or {}
        score = fs.get("score") or "-"
        print(
            f"  bet#{r.get('bet_id')} {action:14} {st:10} "
            f"| {r.get('nat')} | {r.get('event_name')} "
            f"| FS {score} winner={fs.get('winner')} "
            f"| {r.get('reason') or ''}"
        )
    print(f"\nwrote {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
