"""Cricket fancy / meter / khado / oddeven / toss / aggregates graders."""
from __future__ import annotations

import re
from typing import Any, Optional

from auto_settle.graders import balls_to_overs, grade_fancy_line, norm, team_score


def _all_batters(sc: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for inn in sc.get("innings") or []:
        out.extend(inn.get("batters") or [])
    return out


def _all_bowlers(sc: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for inn in sc.get("innings") or []:
        out.extend(inn.get("bowlers") or [])
    return out


def _find_batter(sc: dict[str, Any], hint: str) -> Optional[dict[str, Any]]:
    if not hint:
        return None
    best, sc_ = None, 0.0
    for b in _all_batters(sc):
        s = team_score(hint, str(b.get("name") or ""))
        if s > sc_:
            best, sc_ = b, s
    return best if sc_ >= 0.45 else None


def lookup_ball_band_runs(sc: dict[str, Any], balls: int, team_hint: str = "") -> Optional[int]:
    bands = sc.get("ball_bands") or []
    best = None
    for b in bands:
        if int(b.get("balls") or 0) != int(balls):
            continue
        if team_hint and b.get("team_key"):
            if team_score(team_hint, str(b.get("team_key"))) < 0.4 and team_score(
                team_hint, str(b.get("team_name") or "")
            ) < 0.4:
                continue
        if b.get("complete", True):
            best = int(b.get("runs") or 0)
    if best is not None:
        return best
    # Derive from overs float cache style on innings
    need_ov = balls_to_overs(balls)
    for inn in sc.get("innings") or []:
        if float(inn.get("overs") or 0) + 1e-6 >= need_ov and inn.get("balls_at"):
            # optional map
            pass
    return None


def lookup_fow_runs(sc: dict[str, Any], wicket: int = 1, team_hint: str = "") -> Optional[int]:
    for inn in sc.get("innings") or []:
        if team_hint:
            tn = str(inn.get("team_name") or "")
            tk = str(inn.get("team_key") or "")
            if max(team_score(team_hint, tn), team_score(team_hint, tk)) < 0.4:
                continue
        for f in inn.get("fow") or []:
            if int(f.get("wicket") or 0) == int(wicket):
                return int(f.get("runs") or 0)
    return None


def compute_metric(sc: dict[str, Any], metric: str, *, player: str = "", team: str = "") -> Optional[float]:
    bats = _all_batters(sc)
    bowls = _all_bowlers(sc)
    if metric == "player_runs":
        b = _find_batter(sc, player)
        return float(b["runs"]) if b else None
    if metric == "balls_faced":
        b = _find_batter(sc, player)
        return float(b["balls"]) if b else None
    if metric == "boundaries":
        b = _find_batter(sc, player)
        if not b:
            return None
        return float((b.get("fours") or 0) + (b.get("sixes") or 0))
    if metric == "fow_runs":
        return (
            float(x)
            if (x := lookup_fow_runs(sc, 1, team)) is not None
            else None
        )
    if metric == "match_fours":
        return float(sum(int(b.get("fours") or 0) for b in bats))
    if metric == "match_wkts":
        return float(sum(int(inn.get("wickets") or 0) for inn in sc.get("innings") or []))
    if metric == "match_wides":
        return float(sum(int(inn.get("wides") or 0) for inn in sc.get("innings") or []))
    if metric == "match_extras":
        return float(sum(int(inn.get("extras") or 0) for inn in sc.get("innings") or []))
    if metric in ("caught", "bowled", "lbw", "runout"):
        key = {"caught": "c ", "bowled": "b ", "lbw": "lbw", "runout": "run out"}[metric]
        n = 0
        for b in bats:
            os_ = str(b.get("out_str") or "").lower()
            if metric == "caught" and (os_.startswith("c ") or " c " in f" {os_}"):
                n += 1
            elif metric == "bowled" and re.search(r"\bb\s+\w", os_) and "c " not in os_[:3]:
                n += 1
            elif metric == "lbw" and "lbw" in os_:
                n += 1
            elif metric == "runout" and "run out" in os_:
                n += 1
        return float(n)
    if metric == "thirties":
        return float(sum(1 for b in bats if int(b.get("runs") or 0) >= 30))
    if metric == "fifties":
        return float(sum(1 for b in bats if int(b.get("runs") or 0) >= 50))
    if metric == "ducks":
        return float(sum(1 for b in bats if b.get("out") and int(b.get("runs") or 0) == 0))
    if metric == "single_digit":
        return float(sum(1 for b in bats if 0 <= int(b.get("runs") or 0) <= 9 and b.get("out")))
    if metric == "double_digit":
        return float(sum(1 for b in bats if 10 <= int(b.get("runs") or 0) <= 99))
    if metric == "four_hitters":
        return float(sum(1 for b in bats if int(b.get("fours") or 0) > 0))
    if metric == "wicket_takers":
        return float(sum(1 for b in bowls if int(b.get("wickets") or 0) > 0))
    if metric == "top_bat_runs":
        return float(max((int(b.get("runs") or 0) for b in bats), default=0))
    if metric == "max_balls_faced":
        return float(max((int(b.get("balls") or 0) for b in bats), default=0))
    if metric == "max_bowl_runs":
        return float(max((int(b.get("runs") or 0) for b in bowls), default=0))
    if metric == "max_bowl_wkts":
        return float(max((int(b.get("wickets") or 0) for b in bowls), default=0))
    if metric == "max_dots":
        vals = [int(b.get("dots") or 0) for b in bowls if b.get("dots") is not None]
        return float(max(vals)) if vals else None
    if metric == "max_pship_runs":
        best = 0
        for inn in sc.get("innings") or []:
            prev = 0
            for f in inn.get("fow") or []:
                r = int(f.get("runs") or 0)
                best = max(best, r - prev)
                prev = r
            # last unfinished pship
            total = int(inn.get("runs") or 0)
            best = max(best, total - prev)
        return float(best)
    return None


def grade_cricket_bet(bet: dict[str, Any], sc: dict[str, Any], cls: dict[str, Any]) -> dict[str, Any]:
    kind = cls.get("kind")
    family = cls.get("family")
    metric = cls.get("metric") or "generic_line"
    line = cls.get("line")
    # Line often lives on bet rem / oname / stake board — also try bet fields
    if line is None:
        for k in ("run", "line", "runs", "fancy_line"):
            if bet.get(k) is not None:
                try:
                    line = float(bet[k])
                    break
                except Exception:
                    pass

    if kind == "toss" or family == "fancy1_toss":
        toss_w = str(sc.get("toss_winner") or "")
        if not toss_w:
            return {"ok": False, "reason": "no_toss"}
        nat = str(bet.get("nat") or bet.get("mname") or "")
        # mname like "MIL W Will Win the Toss"
        won = team_score(nat, toss_w) >= 0.45 or team_score(
            re.sub(r"will win the toss.*", "", nat, flags=re.I), toss_w
        ) >= 0.45
        otype = str(bet.get("otype") or "back").lower()
        bet_won = (not won) if otype == "lay" else won
        return {
            "ok": True,
            "kind": "toss",
            "would_status": "won" if bet_won else "lost",
            "toss_winner": toss_w,
        }

    if kind == "player_h2h" or family == "fancy1_h2h":
        # Parse "A Score More than B"
        m = re.search(
            r"(.+?)\s+score\s+more\s+than\s+(.+?)(?:\s+adv)?$",
            str(bet.get("mname") or ""),
            re.I,
        )
        if not m:
            return {"ok": False, "reason": "h2h_unparsed"}
        p1, p2 = m.group(1).strip(), m.group(2).strip()
        b1, b2 = _find_batter(sc, p1), _find_batter(sc, p2)
        if not b1 or not b2:
            return {"ok": False, "reason": "h2h_players_missing"}
        if not sc.get("finished") and not (b1.get("out") and b2.get("out")):
            return {"ok": False, "reason": "h2h_not_complete"}
        r1, r2 = int(b1.get("runs") or 0), int(b2.get("runs") or 0)
        if r1 == r2:
            return {
                "ok": True,
                "kind": "player_h2h",
                "would_status": "cancelled",
                "reason": "h2h_tie_void",
                "r1": r1,
                "r2": r2,
            }
        won = r1 > r2
        otype = str(bet.get("otype") or "back").lower()
        bet_won = (not won) if otype == "lay" else won
        return {
            "ok": True,
            "kind": "player_h2h",
            "would_status": "won" if bet_won else "lost",
            "r1": r1,
            "r2": r2,
        }

    if kind == "player_milestone" or family == "fancy1_50":
        b = _find_batter(sc, str(cls.get("player") or ""))
        if not b:
            return {"ok": False, "reason": "player_missing"}
        actual = float(b.get("runs") or 0)
        # odds-style: back wins if milestone hit
        hits = actual >= float(cls.get("line") or 50)
        otype = str(bet.get("otype") or "back").lower()
        bet_won = (not hits) if otype == "lay" else hits
        return {
            "ok": True,
            "kind": "player_milestone",
            "would_status": "won" if bet_won else "lost",
            "actual": actual,
        }

    if kind == "oddeven" or family == "oddeven":
        balls = cls.get("balls")
        actual = None
        if balls:
            actual = lookup_ball_band_runs(sc, int(balls), str(cls.get("team") or ""))
        if actual is None and sc.get("finished"):
            # innings total odd/even
            inns = sc.get("innings") or []
            if "2nd" in str(bet.get("mname") or "").lower() and len(inns) >= 2:
                actual = int(inns[1].get("runs") or 0)
            elif inns:
                actual = int(inns[0].get("runs") or 0)
        if actual is None:
            return {"ok": False, "reason": "oddeven_actual_missing"}
        is_odd = int(actual) % 2 == 1
        nat = str(bet.get("nat") or "").lower()
        oe = cls.get("odd_even")
        if oe == "odd" or "odd" in nat:
            won = is_odd
        elif oe == "even" or "even" in nat:
            won = not is_odd
        else:
            return {"ok": False, "reason": "oddeven_side_unmapped"}
        otype = str(bet.get("otype") or "back").lower()
        bet_won = (not won) if otype == "lay" else won
        return {
            "ok": True,
            "kind": "oddeven",
            "would_status": "won" if bet_won else "lost",
            "actual": actual,
        }

    if family == "matka" or kind == "matka":
        return {"ok": False, "reason": "matka_declare_or_staff"}

    if kind == "tied_match" or family == "tied_match":
        msg = str(sc.get("spnmessage") or sc.get("winner") or "").lower()
        finished = bool(
            sc.get("finished")
            or sc.get("winner")
            or "won the match" in msg
            or "won by" in msg
            or "match tied" in msg
        )
        if not finished:
            return {"ok": False, "reason": "match_not_finished"}
        winner = str(sc.get("winner") or "").lower()
        is_tied = bool(
            re.search(r"\btied\b|\btie\b", winner)
            or winner in ("tied", "tie", "draw")
            or "match tied" in msg
        )
        # also equal innings totals if no text
        if not is_tied and not winner:
            inns = sc.get("innings") or []
            if len(inns) >= 2:
                is_tied = int(inns[0].get("runs") or -1) == int(inns[1].get("runs") or -2)
        # Winner named in message ⇒ not a tied match
        if not is_tied and (
            winner
            or re.search(r"\bwon the match\b|\bwon by\b", msg)
        ):
            is_tied = False
        nat = str(bet.get("nat") or "").strip().lower()
        otype = str(bet.get("otype") or "back").lower()
        if nat in ("yes", "y"):
            won = is_tied
        elif nat in ("no", "n"):
            won = not is_tied
        else:
            return {"ok": False, "reason": f"tied_nat:{nat!r}"}
        bet_won = (not won) if otype == "lay" else won
        return {
            "ok": True,
            "kind": "tied_match",
            "would_status": "won" if bet_won else "lost",
            "tied": is_tied,
            "winner_text": sc.get("winner") or sc.get("spnmessage"),
        }

    # Fancy line families
    actual: Optional[float] = None
    if family == "fancy_balls" or (cls.get("balls") and metric == "ball_band_runs"):
        balls = cls.get("balls")
        if balls:
            actual = lookup_ball_band_runs(sc, int(balls), str(cls.get("team") or ""))
            if actual is not None:
                actual = float(actual)
    elif metric:
        actual = compute_metric(
            sc, str(metric), player=str(cls.get("player") or ""), team=str(cls.get("team") or "")
        )

    if family == "khado" and cls.get("khado_offset") is not None and line is None:
        # sometimes line displayed separately; offset alone insufficient
        pass

    if actual is None:
        return {"ok": False, "reason": f"actual_missing:{family}/{metric}"}
    if line is None:
        return {"ok": False, "reason": "line_missing"}

    g = grade_fancy_line(
        actual=actual,
        line=float(line),
        nat=str(bet.get("nat") or ""),
        otype=str(bet.get("otype") or "back"),
    )
    if g.get("ok"):
        g["kind"] = family or "fancy_line"
        g["metric"] = metric
    return g
