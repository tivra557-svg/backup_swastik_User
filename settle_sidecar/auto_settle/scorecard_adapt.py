"""Adapt provider scorecards into schema shapes."""
from __future__ import annotations

import re
from typing import Any, Optional


def _num(v: Any, default: Optional[int] = None) -> Optional[int]:
    try:
        if v is None or v == "":
            return default
        return int(float(v))
    except Exception:
        return default


def _fnum(v: Any, default: float = 0.0) -> float:
    try:
        return float(v)
    except Exception:
        return default


def adapt_football(raw: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    home = str(raw.get("home") or raw.get("spnnation1") or raw.get("team1") or "").strip()
    away = str(raw.get("away") or raw.get("spnnation2") or raw.get("team2") or "").strip()
    hg = _num(raw.get("home_goals") if raw.get("home_goals") is not None else raw.get("home_score"))
    ag = _num(raw.get("away_goals") if raw.get("away_goals") is not None else raw.get("away_score"))
    if hg is None:
        hg = _num(raw.get("score1"))
    if ag is None:
        ag = _num(raw.get("score2"))
    # "1-0" style
    for key in ("score", "result", "ft"):
        s = str(raw.get(key) or "")
        m = re.match(r"^\s*(\d+)\s*[-:]\s*(\d+)\s*$", s)
        if m and hg is None:
            hg, ag = int(m.group(1)), int(m.group(2))
    finished = bool(
        raw.get("finished")
        or str(raw.get("stage") or "") == "3"
        or str(raw.get("stage_name") or "").lower() == "finished"
        or str(raw.get("status") or "").upper() in ("CLOSED", "FINISHED", "FT")
    )
    winner = str(raw.get("winner") or "").strip()
    if not winner and hg is not None and ag is not None and finished:
        if hg > ag:
            winner = home or "home"
        elif ag > hg:
            winner = away or "away"
        else:
            winner = "draw"
    goals = raw.get("goals") if isinstance(raw.get("goals"), list) else []
    return {
        "sport": "football",
        "gmid": str(raw.get("gmid") or raw.get("event_id") or ""),
        "finished": finished,
        "home": home,
        "away": away,
        "home_goals": hg if hg is not None else 0,
        "away_goals": ag if ag is not None else 0,
        "ht_home": _num(raw.get("home_ht") or raw.get("ht_home")),
        "ht_away": _num(raw.get("away_ht") or raw.get("ht_away")),
        "goals": goals,
        "winner": winner,
        "_raw_keys": sorted(raw.keys())[:40],
    }


def adapt_racket(raw: dict[str, Any], *, sport: str = "table_tennis") -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    home = str(raw.get("home") or raw.get("spnnation1") or "").strip()
    away = str(raw.get("away") or raw.get("spnnation2") or "").strip()
    sets: list[dict[str, Any]] = []
    raw_sets = raw.get("sets") or raw.get("set_scores") or raw.get("periods") or []
    if isinstance(raw_sets, list):
        for i, s in enumerate(raw_sets, start=1):
            if isinstance(s, dict):
                hp = _num(s.get("home_pts") or s.get("home") or s.get("h"), 0) or 0
                ap = _num(s.get("away_pts") or s.get("away") or s.get("a"), 0) or 0
                complete = bool(s.get("complete", True))
                sets.append(
                    {
                        "index": int(s.get("index") or i),
                        "home_pts": hp,
                        "away_pts": ap,
                        "complete": complete,
                    }
                )
            elif isinstance(s, str) and "-" in s:
                a, b = s.replace(":", "-").split("-", 1)
                sets.append(
                    {
                        "index": i,
                        "home_pts": _num(a, 0) or 0,
                        "away_pts": _num(b, 0) or 0,
                        "complete": True,
                    }
                )
    # Flashscore often only has match sets won in home_score/away_score
    sh = _num(raw.get("sets_won_home") or raw.get("home_score"))
    sa = _num(raw.get("sets_won_away") or raw.get("away_score"))
    if not sets and sh is not None and sa is not None:
        # synthetic completed sets unknown pointwise — enough for MATCH_ODDS
        pass
    sets_won_home = sh if sh is not None else sum(
        1 for s in sets if s.get("complete") and s["home_pts"] > s["away_pts"]
    )
    sets_won_away = sa if sa is not None else sum(
        1 for s in sets if s.get("complete") and s["away_pts"] > s["home_pts"]
    )
    finished = bool(
        raw.get("finished")
        or str(raw.get("stage") or "") == "3"
        or str(raw.get("stage_name") or "").lower() == "finished"
    )
    winner = str(raw.get("winner") or "").strip()
    if not winner and finished:
        if sets_won_home > sets_won_away:
            winner = home
        elif sets_won_away > sets_won_home:
            winner = away
    return {
        "sport": sport,
        "gmid": str(raw.get("gmid") or raw.get("event_id") or ""),
        "finished": finished,
        "home": home,
        "away": away,
        "sets": sets,
        "games": raw.get("games") if isinstance(raw.get("games"), list) else [],
        "points": raw.get("points") if isinstance(raw.get("points"), list) else [],
        "sets_won_home": int(sets_won_home or 0),
        "sets_won_away": int(sets_won_away or 0),
        "winner": winner,
        "walkover": bool(raw.get("walkover")),
        "retired": bool(raw.get("retired")),
        "current_set": _num(raw.get("current_set"), 0) or 0,
        "current_home_pts": _num(raw.get("current_home_pts"), 0) or 0,
        "current_away_pts": _num(raw.get("current_away_pts"), 0) or 0,
    }


def adapt_cricket(raw: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    # Unwrap cricketguru-ish
    res = raw.get("res") if isinstance(raw.get("res"), dict) else raw
    innings: list[dict[str, Any]] = []
    inn_o = res.get("innO") or res.get("innings") or []
    if isinstance(inn_o, list):
        for inn in inn_o:
            if not isinstance(inn, dict):
                continue
            ti = inn.get("tI") if isinstance(inn.get("tI"), dict) else {}
            batters = []
            for bt in inn.get("bt") or []:
                if not isinstance(bt, dict):
                    continue
                batters.append(
                    {
                        "key": str(bt.get("k") or ""),
                        "name": str(bt.get("n") or ""),
                        "runs": _num(bt.get("r"), 0) or 0,
                        "balls": _num(bt.get("b"), 0) or 0,
                        "fours": _num(bt.get("_4"), 0) or 0,
                        "sixes": _num(bt.get("_6"), 0) or 0,
                        "out": bool(bt.get("out")),
                        "out_str": str(bt.get("outS") or ""),
                    }
                )
            bowlers = []
            for bw in inn.get("bw") or []:
                if not isinstance(bw, dict):
                    continue
                bowlers.append(
                    {
                        "key": str(bw.get("k") or ""),
                        "name": str(bw.get("n") or ""),
                        "runs": _num(bw.get("r"), 0) or 0,
                        "wickets": _num(bw.get("w"), 0) or 0,
                        "overs": str(bw.get("ov") or ""),
                        "dots": _num(bw.get("d") or bw.get("dots")),
                    }
                )
            fow = []
            for i, f in enumerate(inn.get("fow") or [], start=1):
                if not isinstance(f, dict):
                    continue
                sc = str(f.get("sc") or "")
                rm = re.match(r"(\d+)\s*/\s*(\d+)", sc)
                fow.append(
                    {
                        "wicket": i,
                        "score": sc,
                        "runs": int(rm.group(1)) if rm else _num(f.get("r"), 0) or 0,
                        "wickets": int(rm.group(2)) if rm else i,
                        "overs": str(f.get("ov") or ""),
                        "batter": str(f.get("n") or ""),
                    }
                )
            innings.append(
                {
                    "team_key": str(ti.get("k") or ti.get("id") or ""),
                    "team_name": str(ti.get("n") or ti.get("name") or ""),
                    "runs": _num(ti.get("r") or inn.get("runs"), 0) or 0,
                    "wickets": _num(ti.get("w") or inn.get("wickets"), 0) or 0,
                    "overs": _fnum(ti.get("ov") or inn.get("overs")),
                    "balls_bowled": _num(inn.get("balls_bowled"), 0) or 0,
                    "extras": _num(inn.get("extras"), 0) or 0,
                    "wides": _num(inn.get("wides"), 0) or 0,
                    "batters": batters,
                    "bowlers": bowlers,
                    "fow": fow,
                }
            )
    # Live summary fields
    ball_bands = raw.get("ball_bands") if isinstance(raw.get("ball_bands"), list) else []
    # over-runs cache style: {"8.2": 49, ...} under over_runs
    over_runs = raw.get("over_runs") or raw.get("fancy_over_runs") or {}
    if isinstance(over_runs, dict):
        for k, v in over_runs.items():
            try:
                ov = float(k)
                balls = int(ov) * 6 + int(round((ov % 1) * 10))
                ball_bands.append(
                    {
                        "team_key": str(raw.get("batting_team") or ""),
                        "balls": balls,
                        "runs": _num(v, 0) or 0,
                        "complete": True,
                    }
                )
            except Exception:
                continue
    toss = str(res.get("toss") or raw.get("toss") or raw.get("toss_text") or "")
    toss_winner = ""
    m = re.match(r"^(.+?)\s+opt\b", toss, re.I)
    if m:
        toss_winner = m.group(1).strip()
    msg = str(raw.get("spnmessage") or "").strip()
    isf = raw.get("isfinished")
    isf_on = str(isf).strip().lower() in ("1", "true", "yes", "y")
    finished = bool(
        raw.get("finished") is True
        or isf_on
        or res.get("f") == 1
        or str(raw.get("stage") or "") == "3"
        or bool(raw.get("winner"))
        or "won the match" in msg.lower()
        or "won by" in msg.lower()
        or "match tied" in msg.lower()
    )
    winner = str(raw.get("winner") or res.get("B") or "").strip()
    if not winner and msg:
        wm = re.match(r"^(.+?)\s+won\b", msg, re.I)
        if wm:
            winner = wm.group(1).strip()
        elif "match tied" in msg.lower():
            winner = "draw"
    return {
        "sport": "cricket",
        "gmid": str(raw.get("gmid") or raw.get("event_id") or ""),
        "finished": finished,
        "toss_text": toss,
        "toss_winner": toss_winner or str(raw.get("toss_winner") or ""),
        "winner": winner,
        "spnmessage": msg,
        "innings": innings,
        "ball_bands": ball_bands,
        "spnnation1": str(raw.get("spnnation1") or ""),
        "spnnation2": str(raw.get("spnnation2") or ""),
        "score1": str(raw.get("score1") or ""),
        "score2": str(raw.get("score2") or ""),
    }
