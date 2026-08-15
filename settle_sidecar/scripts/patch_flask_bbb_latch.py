#!/usr/bin/env python3
"""Patch Flask local_bets.py: ball-by-ball scorecard latch + past-ball recovery."""
from __future__ import annotations

from pathlib import Path

PATH = Path("/var/www/Swastik/local_bets.py")
text = PATH.read_text(encoding="utf-8")
orig = text

HELPERS = '''
def _ball_frac_digit(over_key: float) -> int:
    """4.6 → 6; 13.0 → 0; 5.3 → 3."""
    whole = int(float(over_key))
    return int(round((float(over_key) - whole) * 10.0))


def _backfill_ball_marks_from_scorecard(
    gmid: str, team_key: str, runs: float, overs: float, scorecard: dict[str, Any]
) -> None:
    """
    Use scorecard ``balls`` (runs off each ball this over) to latch X.1..X.Y.
    Also alias whole over N.0 ↔ (N-1).6 (same score moment).
    """
    key = str(team_key).strip().lower()
    whole = int(overs)
    frac = float(overs) - float(whole)
    digit = int(round(frac * 10.0)) if frac > 1e-9 else 0
    if whole > 0 and digit == 0:
        _store_over_run(gmid, key, float(whole), float(runs))
        _store_over_run(
            gmid, key, _norm_over_key(float(whole - 1) + 0.6), float(runs)
        )
    balls_raw = scorecard.get("balls")
    if not isinstance(balls_raw, list) or digit <= 0:
        return
    ball_runs: list[float] = []
    for b in balls_raw[:digit]:
        try:
            ball_runs.append(float(b))
        except Exception:
            ball_runs.append(0.0)
    if len(ball_runs) < digit:
        return
    over_start = float(runs) - sum(ball_runs)
    if over_start < -1e-6:
        return
    _store_over_run(gmid, key, float(whole), over_start)
    cum = over_start
    for i, br in enumerate(ball_runs, start=1):
        cum += float(br)
        _store_over_run(gmid, key, _norm_over_key(float(whole) + i / 10.0), cum)


'''

OLD_RECORD = '''def _record_fancy_over_runs(gmid: str, scorecard: dict[str, Any]) -> None:
    """Cache runs at every overs tick (whole + ball) — scrape ball-run settle needs X.Y."""
    gmid = str(gmid)
    last_by_team = _FANCY_LAST_SCORE.setdefault(gmid, {})
    for team_key, runs, overs in _parse_scoreboard_team_runs(scorecard):
        key = str(team_key).strip().lower()
        prev = last_by_team.get(key)
        last_by_team[key] = (float(runs), float(overs))
        # Always snapshot current mark (5.4 ball run / 6.0 over run)
        if overs > 0:
            _store_over_run(gmid, key, overs, runs)
        if not prev:
            continue
        prev_runs, prev_overs = prev
        # Crossing forward: keep previous mark if poll skipped intermediate balls
        if float(overs) > float(prev_overs) + 1e-9 and prev_overs > 0:
            _store_over_run(gmid, key, prev_overs, prev_runs)
        whole = int(overs)
        frac = abs(overs - whole)
        # Exact end of over also as int key
        if whole > 0 and frac < 1e-6:
            _store_over_run(gmid, key, float(whole), runs)
'''

NEW_RECORD = '''def _record_fancy_over_runs(gmid: str, scorecard: dict[str, Any]) -> None:
    """Cache runs at every overs tick (whole + ball) — scrape ball-run settle needs X.Y."""
    gmid = str(gmid)
    last_by_team = _FANCY_LAST_SCORE.setdefault(gmid, {})
    for team_key, runs, overs in _parse_scoreboard_team_runs(scorecard):
        key = str(team_key).strip().lower()
        prev = last_by_team.get(key)
        last_by_team[key] = (float(runs), float(overs))
        # Always snapshot current mark (5.4 ball run / 6.0 over run)
        if overs > 0:
            _store_over_run(gmid, key, overs, runs)
        _backfill_ball_marks_from_scorecard(
            gmid, key, float(runs), float(overs), scorecard
        )
        if not prev:
            continue
        prev_runs, prev_overs = prev
        # Crossing forward: keep previous mark if poll skipped intermediate balls
        if float(overs) > float(prev_overs) + 1e-9 and prev_overs > 0:
            _store_over_run(gmid, key, prev_overs, prev_runs)
            whole = int(overs)
            frac = abs(float(overs) - float(whole))
            if whole > 0 and frac < 1e-6:
                _store_over_run(
                    gmid,
                    key,
                    _norm_over_key(float(whole - 1) + 0.6),
                    float(runs),
                )
        whole = int(overs)
        frac = abs(overs - whole)
        # Exact end of over also as int key + (N-1).6 alias (4.6 == 5.0)
        if whole > 0 and frac < 1e-6:
            _store_over_run(gmid, key, float(whole), runs)
            _store_over_run(
                gmid, key, _norm_over_key(float(whole - 1) + 0.6), float(runs)
            )
'''

# Insert helpers before _record_fancy_over_runs if missing
if "def _ball_frac_digit(" not in text:
    if "def _record_fancy_over_runs(" not in text:
        raise SystemExit("missing _record_fancy_over_runs")
    text = text.replace(
        "def _record_fancy_over_runs(",
        HELPERS + "def _record_fancy_over_runs(",
        1,
    )
    print("inserted helpers")
else:
    print("helpers already present")

if OLD_RECORD in text:
    text = text.replace(OLD_RECORD, NEW_RECORD, 1)
    print("patched _record_fancy_over_runs")
elif "_backfill_ball_marks_from_scorecard(" in text and "0.6), float(runs)" in text:
    print("_record_fancy_over_runs already patched")
else:
    raise SystemExit("could not patch _record_fancy_over_runs — source drifted")

# Patch ball recovery at end of _lookup_fancy_actual_run
OLD_LOOKUP_TAIL = '''    maps = _team_overs_maps(str(gmid), team)
    for overs_map in maps:
        hit = _runs_at_over_key(overs_map, over_key)
        if hit is not None:
            return hit
    # Past whole over: cache key may be int while live already moved on.
    # ONLY for whole-over markets ("10 over runs"). Fractional lines
    # ("10.3 over run") must wait for exact X.Y snapshot — never fall back
    # to round/floor whole over (that wrongly settled 10.3 at 10.0).
    if not is_ball:
        over_i = int(round(over_key))
        is_whole_line = abs(float(over_key) - float(over_i)) < 1e-6
        if is_whole_line:
            past = _team_past_over_mark(gmid, team, over_i, scorecard)
            for overs_map in maps:
                hit = _runs_at_whole_over_recovered(
                    overs_map, over_i, allow_past=bool(past)
                )
                if hit is not None:
                    return float(hit)
            if scorecard:
                for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
                    if team and team not in key and key not in team:
                        continue
                    if abs(overs - float(over_i)) < 1e-6:
                        return runs
    return None
'''

NEW_LOOKUP_TAIL = '''    maps = _team_overs_maps(str(gmid), team)
    for overs_map in maps:
        hit = _runs_at_over_key(overs_map, over_key)
        if hit is not None:
            return hit
    # Ball-by-ball (X.Y ball run): recover missed latch once batting is past the ball.
    # X.6 == end of over == (X+1).0 — common when board jumps 4.3 → 5.0.
    if is_ball:
        past_ball = False
        if scorecard:
            for key, _runs, overs in _parse_scoreboard_team_runs(scorecard):
                if team and team not in key and key not in team:
                    continue
                if float(overs) + 1e-9 > float(over_key):
                    past_ball = True
                    break
                if (
                    _ball_frac_digit(over_key) >= 6
                    and float(overs) + 1e-9 >= float(int(over_key) + 1)
                ):
                    past_ball = True
                    break
            if _scorecard_match_finished(scorecard):
                past_ball = True
        if not past_ball:
            for overs_map in maps:
                if any(float(k) + 1e-9 > float(over_key) for k in overs_map):
                    past_ball = True
                    break
                if _ball_frac_digit(over_key) >= 6 and any(
                    float(k) + 1e-9 >= float(int(over_key) + 1) for k in overs_map
                ):
                    past_ball = True
                    break
        if past_ball:
            floor_o = int(over_key)
            digit = _ball_frac_digit(over_key)
            if digit >= 6:
                next_whole = floor_o + 1
                for overs_map in maps:
                    hit = _runs_at_whole_over_recovered(
                        overs_map, next_whole, allow_past=True
                    )
                    if hit is not None:
                        return float(hit)
            for overs_map in maps:
                cands = [
                    (float(k), float(v))
                    for k, v in overs_map.items()
                    if float(over_key) - 1e-9 <= float(k) < float(floor_o) + 1.0 - 1e-9
                ]
                if cands:
                    cands.sort(key=lambda x: x[0])
                    return float(cands[0][1])
        return None
    # Past whole over: cache key may be int while live already moved on.
    # ONLY for whole-over markets ("10 over runs"). Fractional lines
    # ("10.3 over run") must wait for exact X.Y snapshot — never fall back
    # to round/floor whole over (that wrongly settled 10.3 at 10.0).
    over_i = int(round(over_key))
    is_whole_line = abs(float(over_key) - float(over_i)) < 1e-6
    if is_whole_line:
        past = _team_past_over_mark(gmid, team, over_i, scorecard)
        for overs_map in maps:
            hit = _runs_at_whole_over_recovered(
                overs_map, over_i, allow_past=bool(past)
            )
            if hit is not None:
                return float(hit)
        if scorecard:
            for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
                if team and team not in key and key not in team:
                    continue
                if abs(overs - float(over_i)) < 1e-6:
                    return runs
    return None
'''

if OLD_LOOKUP_TAIL in text:
    text = text.replace(OLD_LOOKUP_TAIL, NEW_LOOKUP_TAIL, 1)
    print("patched _lookup_fancy_actual_run ball recovery")
elif "Ball-by-ball (X.Y ball run): recover missed latch" in text:
    print("lookup ball recovery already patched")
else:
    raise SystemExit("could not patch _lookup_fancy_actual_run — source drifted")

if text == orig:
    print("no file changes")
else:
    PATH.write_text(text, encoding="utf-8")
    print("wrote", PATH)
