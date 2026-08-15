#!/usr/bin/env python3
"""One-shot patch for /var/www/Swastik/local_bets.py fancy latch + tied settle."""
from __future__ import annotations

from pathlib import Path

PATH = Path("/var/www/Swastik/local_bets.py")
text = PATH.read_text(encoding="utf-8")

# --- merge-on-save ---
OLD_SAVE = '''def _save_fancy_over_runs() -> None:
    try:
        _FANCY_RUNS_PATH.parent.mkdir(parents=True, exist_ok=True)
        out: dict[str, dict[str, dict[str, float]]] = {}
        for gmid, teams in _FANCY_OVER_RUNS.items():
            out[str(gmid)] = {
                str(team): {str(ov): float(runs) for ov, runs in overs_map.items()}
                for team, overs_map in teams.items()
            }
        _FANCY_RUNS_PATH.write_text(json.dumps(out, indent=2), encoding="utf-8")
    except Exception as exc:
        print(f"[sports-settle] save over-runs: {exc}", flush=True)
'''

NEW_SAVE = '''def _save_fancy_over_runs() -> None:
    """Merge-on-save so multi-worker gunicorn does not wipe peer latch history."""
    try:
        import fcntl

        global _FANCY_OVER_RUNS
        _FANCY_RUNS_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(_FANCY_RUNS_PATH, "a+", encoding="utf-8") as fh:
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
            fh.seek(0)
            disk: dict = {}
            raw = fh.read()
            if raw.strip():
                try:
                    parsed = json.loads(raw)
                    if isinstance(parsed, dict):
                        disk = parsed
                except Exception:
                    disk = {}
            for gmid, teams in _FANCY_OVER_RUNS.items():
                g = disk.setdefault(str(gmid), {})
                if not isinstance(g, dict):
                    g = {}
                    disk[str(gmid)] = g
                for team, overs_map in teams.items():
                    t = g.setdefault(str(team), {})
                    if not isinstance(t, dict):
                        t = {}
                        g[str(team)] = t
                    for ov, runs in overs_map.items():
                        t[str(ov)] = float(runs)
            loaded: dict = {}
            for gmid, teams in disk.items():
                if not isinstance(teams, dict):
                    continue
                loaded[str(gmid)] = {}
                for team, overs_map in teams.items():
                    if not isinstance(overs_map, dict):
                        continue
                    loaded[str(gmid)][str(team)] = {
                        _norm_over_key(float(k)): float(v)
                        for k, v in overs_map.items()
                    }
            _FANCY_OVER_RUNS = loaded
            fh.seek(0)
            fh.truncate()
            out = {
                str(gmid): {
                    str(team): {str(ov): float(runs) for ov, runs in overs_map.items()}
                    for team, overs_map in teams.items()
                }
                for gmid, teams in loaded.items()
            }
            fh.write(json.dumps(out, indent=2, sort_keys=True))
            fh.flush()
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
    except Exception as exc:
        print(f"[sports-settle] save over-runs: {exc}", flush=True)
'''

if OLD_SAVE not in text:
    if "_save_fancy_over_runs() -> None:\n    \"\"\"Merge-on-save" in text:
        print("save already patched")
    else:
        raise SystemExit("OLD_SAVE not found")
else:
    text = text.replace(OLD_SAVE, NEW_SAVE, 1)
    print("save patched")

# --- helpers after _runs_at_over_key ---
HELPER = '''
def _runs_at_whole_over_recovered(
    overs_map: dict[float, float],
    over_i: int,
    *,
    allow_past: bool = False,
) -> Optional[float]:
    """Prefer exact N.0; else earliest mark in [N, N+1); else earliest >= N if past."""
    exact = _runs_at_over_key(overs_map, float(over_i))
    if exact is not None:
        return float(exact)
    in_over = [
        (float(k), float(v))
        for k, v in overs_map.items()
        if float(over_i) - 1e-9 <= float(k) < float(over_i) + 1.0 - 1e-9
    ]
    if in_over:
        in_over.sort(key=lambda x: x[0])
        return float(in_over[0][1])
    if not allow_past:
        return None
    past = [
        (float(k), float(v))
        for k, v in overs_map.items()
        if float(k) + 1e-9 >= float(over_i)
    ]
    if not past:
        return None
    past.sort(key=lambda x: x[0])
    return float(past[0][1])


def _team_past_over_mark(
    gmid: str,
    team: str,
    over_i: int,
    scorecard: Optional[dict[str, Any]] = None,
) -> bool:
    if scorecard:
        for key, _runs, overs in _parse_scoreboard_team_runs(scorecard):
            if team and team not in key and key not in team:
                continue
            if float(overs) + 1e-9 >= float(over_i):
                return True
        if _scorecard_match_finished(scorecard):
            return True
    for overs_map in _team_overs_maps(str(gmid), team):
        if any(float(k) + 1e-9 >= float(over_i) for k in overs_map):
            return True
    return False


'''

if "_runs_at_whole_over_recovered" not in text:
    anchor = "def _fetch_live_scorecard(gmid: str, *, force: bool = False)"
    if anchor not in text:
        # try after _runs_at_over_key block ending
        anchor2 = "def _is_only_over_fancy_nat("
        if "def _runs_at_over_key(" in text and anchor2 in text:
            # insert before _is_only_over if _fetch not found near
            pass
        raise SystemExit("cannot find insert point for helpers")
    # Insert before _fetch_live_scorecard — but helpers need _team_overs_maps which is above.
    # Better insert right before _is_only_over_fancy_nat
    a = "def _is_only_over_fancy_nat("
    if a not in text:
        raise SystemExit("no only_over anchor")
    text = text.replace(a, HELPER + a, 1)
    print("helpers inserted")
else:
    print("helpers present")

# --- only_over detect ---
OLD_ONLY = '''def _is_only_over_fancy_nat(nat: str) -> bool:
    """True for 'Only 18 over run LKK' / 'only over 18 run TEAM' (Over By Over)."""
    text = str(nat or "").strip().lower()
    if re.search(r"\\bonly\\s+\\d+(?:\\.\\d+)?\\s*overs?\\b", text):
        return True
    if re.search(r"\\bonly\\s+over\\s+\\d+(?:\\.\\d+)?\\b", text):
        return True
    return False
'''
NEW_ONLY = '''def _is_only_over_fancy_nat(nat: str) -> bool:
    """True for 'Only 18 over run LKK' / 'only over 18 run TEAM' (Over By Over)."""
    text = str(nat or "").strip().lower()
    if re.search(r"\\bonly\\s+\\d+(?:\\.\\d+)?\\s*overs?\\b", text):
        return True
    if re.search(r"\\bonly\\s+\\d+(?:\\.\\d+)?\\s+over\\s+runs?\\b", text):
        return True
    if re.search(r"\\bonly\\s+over\\s+\\d+(?:\\.\\d+)?\\b", text):
        return True
    return False
'''
if OLD_ONLY in text:
    text = text.replace(OLD_ONLY, NEW_ONLY, 1)
    print("only_over detect patched")
elif "only\\s+\\d+(?:\\.\\d+)?\\s+over\\s+runs?" in text:
    print("only_over detect already")
else:
    print("WARN only_over detect not patched")

# --- team key bhav strip ---
OLD_TEAM = '''def _fancy_team_key_from_nat(nat: str) -> str:
    """Trailing team code from fancy nat — SFU/SEO/NZ/IND W/… (scrape section names)."""
    text = str(nat or "").strip().lower().rstrip(".")
'''
NEW_TEAM = '''def _fancy_team_key_from_nat(nat: str) -> str:
    """Trailing team code from fancy nat — SFU/SEO/NZ/IND W/… (scrape section names)."""
    text = str(nat or "").strip().lower().rstrip(".")
    text = re.sub(r"\\bbhav\\b", " ", text)
    text = re.sub(r"\\s+", " ", text).strip()
'''
if "re.sub(r\"\\bbhav\\b\"" not in text and "re.sub(r'\\bbhav\\b'" not in text:
    if OLD_TEAM in text:
        text = text.replace(OLD_TEAM, NEW_TEAM, 1)
        print("bhav strip patched")
    else:
        print("WARN team key not patched")
else:
    print("bhav strip present")

# --- patch only_over delta end_runs to use recovered ---
# Replace body of _end_runs_at inside _lookup_only_over_delta if still old
OLD_END = '''    def _end_runs_at(mark: float) -> Optional[float]:
        for overs_map in maps:
            hit = _runs_at_over_key(overs_map, mark)
            if hit is not None:
                return float(hit)
            if _is_whole_over_mark(mark):
                oi = int(round(mark))
                if oi in overs_map:
                    return float(overs_map[oi])
                if float(oi) in overs_map:
                    return float(overs_map[float(oi)])
        if scorecard:
            for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
                if team and team not in key and key not in team:
                    continue
                if abs(float(overs) - float(mark)) < 0.051:
                    return float(runs)
        return None

    end_runs = _end_runs_at(over_key)
'''
NEW_END = '''    over_i = int(round(float(over_key)))
    past = _team_past_over_mark(gmid, team, over_i, scorecard)

    def _end_runs_at(mark: float) -> Optional[float]:
        mi = int(round(float(mark)))
        for overs_map in maps:
            hit = _runs_at_whole_over_recovered(
                overs_map, mi, allow_past=bool(past)
            )
            if hit is not None:
                return float(hit)
        if scorecard:
            for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
                if team and team not in key and key not in team:
                    continue
                if abs(float(overs) - float(mark)) < 0.051:
                    return float(runs)
        return None

    end_runs = _end_runs_at(over_key)
'''
if OLD_END in text:
    text = text.replace(OLD_END, NEW_END, 1)
    print("only_over end_runs patched")
elif "_runs_at_whole_over_recovered" in text and "past = _team_past_over_mark" in text:
    print("only_over end_runs already")
else:
    print("WARN only_over end_runs not patched")

# --- cumulative lookup past recovery ---
OLD_CUM = '''        if is_whole_line:
            for overs_map in maps:
                if over_i in overs_map:
                    return float(overs_map[over_i])
                if float(over_i) in overs_map:
                    return float(overs_map[float(over_i)])
            if scorecard:
                for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
                    if team and team not in key and key not in team:
                        continue
                    if abs(overs - float(over_i)) < 1e-6:
                        return runs
    return None
'''
NEW_CUM = '''        if is_whole_line:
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
if OLD_CUM in text:
    text = text.replace(OLD_CUM, NEW_CUM, 1)
    print("cumulative recovery patched")
elif "past = _team_past_over_mark(gmid, team, over_i, scorecard)" in text:
    print("cumulative recovery already")
else:
    print("WARN cumulative recovery not patched")

# --- tied match settle from scorecard ---
TIED_FN = '''
def settle_tied_match_from_scorecard(
    gmid: str, scorecard: Optional[dict[str, Any]]
) -> int:
    """YES/NO Tied Match: winner declared → NO wins; match tied → YES wins."""
    gmid = str(gmid or "").strip()
    if not gmid or not isinstance(scorecard, dict):
        return 0
    msg = str(scorecard.get("spnmessage") or "").strip().lower()
    finished = (
        _scorecard_match_finished(scorecard)
        or "won the match" in msg
        or "won by" in msg
        or "match tied" in msg
    )
    if not finished:
        return 0
    is_tied = "match tied" in msg or "match drawn" in msg
    winner = _parse_scorecard_match_winner(scorecard)
    if not is_tied and not winner:
        return 0
    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(
            """
            SELECT mid, sid, nat
            FROM bets
            WHERE gmid = %s AND status IN ('pending', 'matched')
              AND lower(COALESCE(mname,'')) LIKE '%%tied%%'
            """,
            (gmid,),
        )
        rows = [dict(r) for r in cur.fetchall()]
    if not rows:
        return 0
    by_mid: dict[int, dict[str, int]] = {}
    for row in rows:
        mid = int(_num(row.get("mid")))
        sid = int(_num(row.get("sid")))
        nat = str(row.get("nat") or "").strip().lower()
        if mid <= 0 or sid <= 0:
            continue
        slot = by_mid.setdefault(mid, {})
        if nat in ("yes", "y"):
            slot["yes"] = sid
        elif nat in ("no", "n"):
            slot["no"] = sid
    settled = 0
    for mid, sides in by_mid.items():
        if is_tied:
            win_sid = sides.get("yes")
        else:
            win_sid = sides.get("no")
        if not win_sid:
            continue
        n = _settle_sports_market_bets(
            gmid, mid, {int(win_sid)}, bypass_gates=True
        )
        settled += int(n or 0)
    if settled:
        print(
            f"[sports-settle:tied] gmid={gmid} tied={is_tied} "
            f"winner={winner!r} settled={settled}",
            flush=True,
        )
    return settled


'''

if "def settle_tied_match_from_scorecard(" not in text:
    text = text.replace(
        "def settle_match_markets_from_scorecard(",
        TIED_FN + "def settle_match_markets_from_scorecard(",
        1,
    )
    print("tied settle fn inserted")
else:
    print("tied settle fn present")

# Hook tied into settle_match_markets_from_scorecard end
OLD_HOOK = '''    settled = _settle_gmid_match_by_winner_nats(gmid, [winner])
    if settled:
        print(
            f"[sports-settle:match-score] gmid={gmid} winner={winner!r} settled={settled}",
            flush=True,
        )
    return settled
'''
NEW_HOOK = '''    settled = _settle_gmid_match_by_winner_nats(gmid, [winner])
    if settled:
        print(
            f"[sports-settle:match-score] gmid={gmid} winner={winner!r} settled={settled}",
            flush=True,
        )
    settled += int(settle_tied_match_from_scorecard(gmid, scorecard) or 0)
    return settled
'''
if "settle_tied_match_from_scorecard(gmid, scorecard)" not in text:
    if OLD_HOOK in text:
        text = text.replace(OLD_HOOK, NEW_HOOK, 1)
        print("tied hook patched")
    else:
        print("WARN tied hook not patched")
else:
    print("tied hook present")

PATH.write_text(text, encoding="utf-8")
print("WROTE", PATH)
