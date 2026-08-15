"""Football graders: MO, BM, OU, DNB, BTTS, Next Goal."""
from __future__ import annotations

from typing import Any, Optional

from auto_settle.graders import grade_fancy_line, team_score  # noqa: F401
from auto_settle.graders import norm, team_score as _ts


def grade_match_odds(bet: dict[str, Any], sc: dict[str, Any]) -> dict[str, Any]:
    if not sc.get("finished") and sc.get("home_goals") is None:
        return {"ok": False, "reason": "not_finished"}
    winner = str(sc.get("winner") or "").strip()
    home = str(sc.get("home") or "")
    away = str(sc.get("away") or "")
    if not winner and sc.get("home_goals") is not None:
        hg, ag = int(sc["home_goals"]), int(sc["away_goals"])
        winner = home if hg > ag else away if ag > hg else "draw"
    if not winner:
        return {"ok": False, "reason": "no_winner"}
    selection = str(bet.get("nat") or "").strip()
    otype = str(bet.get("otype") or "back").lower()
    sel_n = norm(selection)
    if sel_n in ("draw", "x", "tie", "the draw"):
        won = winner.lower() == "draw"
    else:
        sh, sa = _ts(selection, home), _ts(selection, away)
        if max(sh, sa) < 0.55:
            return {"ok": False, "reason": f"selection_unmapped:{selection!r}"}
        picked_home = sh >= sa
        if winner.lower() == "draw":
            won = False
        elif picked_home:
            won = _ts(winner, home) >= 0.55
        else:
            won = _ts(winner, away) >= 0.55
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "match_odds",
        "would_status": "won" if bet_won else "lost",
        "winner": winner,
        "score": f"{sc.get('home_goals')}-{sc.get('away_goals')}",
    }


def grade_over_under(bet: dict[str, Any], sc: dict[str, Any], line: Optional[float]) -> dict[str, Any]:
    if line is None:
        return {"ok": False, "reason": "no_line"}
    try:
        total = int(sc["home_goals"]) + int(sc["away_goals"])
    except Exception:
        return {"ok": False, "reason": "no_goals"}
    nat = str(bet.get("nat") or "").lower()
    otype = str(bet.get("otype") or "back").lower()
    if float(line).is_integer() and total == int(line):
        return {
            "ok": True,
            "kind": "over_under",
            "would_status": "cancelled",
            "reason": "push_exact_line",
            "total": total,
            "line": line,
        }
    under = total < line
    over = total > line
    if "under" in nat:
        hits = under
    elif "over" in nat:
        hits = over
    else:
        return {"ok": False, "reason": "ou_side_unmapped"}
    bet_won = (not hits) if otype == "lay" else hits
    return {
        "ok": True,
        "kind": "over_under",
        "would_status": "won" if bet_won else "lost",
        "total": total,
        "line": line,
    }


def grade_dnb(bet: dict[str, Any], sc: dict[str, Any]) -> dict[str, Any]:
    try:
        hg, ag = int(sc["home_goals"]), int(sc["away_goals"])
    except Exception:
        return {"ok": False, "reason": "no_goals"}
    if hg == ag:
        return {
            "ok": True,
            "kind": "draw_no_bet",
            "would_status": "cancelled",
            "reason": "draw_void",
            "score": f"{hg}-{ag}",
        }
    # reuse MO with forced non-draw winner
    sc2 = dict(sc)
    sc2["winner"] = sc["home"] if hg > ag else sc["away"]
    sc2["finished"] = True
    g = grade_match_odds(bet, sc2)
    if g.get("ok"):
        g["kind"] = "draw_no_bet"
    return g


def grade_btts(bet: dict[str, Any], sc: dict[str, Any]) -> dict[str, Any]:
    try:
        hg, ag = int(sc["home_goals"]), int(sc["away_goals"])
    except Exception:
        return {"ok": False, "reason": "no_goals"}
    yes = hg >= 1 and ag >= 1
    nat = str(bet.get("nat") or "").strip().lower()
    otype = str(bet.get("otype") or "back").lower()
    if nat in ("yes", "y"):
        won = yes
    elif nat in ("no", "n"):
        won = not yes
    else:
        return {"ok": False, "reason": f"btts_nat:{nat!r}"}
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "btts",
        "would_status": "won" if bet_won else "lost",
        "score": f"{hg}-{ag}",
    }


def grade_next_goal(bet: dict[str, Any], sc: dict[str, Any], need: Optional[float]) -> dict[str, Any]:
    if need is None:
        return {"ok": False, "reason": "no_need"}
    try:
        total = int(sc["home_goals"]) + int(sc["away_goals"])
    except Exception:
        return {"ok": False, "reason": "no_goals"}
    nat = str(bet.get("nat") or "").strip()
    nat_l = nat.lower()
    otype = str(bet.get("otype") or "back").lower()
    need_i = int(need)
    is_no_goal = "no goal" in nat_l or nat_l in ("nogoal", "no_goal")

    if total < need_i:
        won = is_no_goal
        bet_won = (not won) if otype == "lay" else won
        return {
            "ok": True,
            "kind": "next_goal",
            "would_status": "won" if bet_won else "lost",
            "reason": f"ft_goals_{total}_lt_{need_i}",
            "total": total,
        }

    goals = sc.get("goals") if isinstance(sc.get("goals"), list) else []
    if len(goals) < need_i:
        return {"ok": False, "reason": "next_goal_scorer_unknown_use_pc"}
    g = goals[need_i - 1] or {}
    side = str(g.get("side") or "").lower()
    home, away = str(sc.get("home") or ""), str(sc.get("away") or "")
    if side == "home":
        winner = home
    elif side == "away":
        winner = away
    else:
        return {"ok": False, "reason": "goal_side_unknown"}
    if is_no_goal:
        won = False
    else:
        won = _ts(nat, winner) >= 0.55
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "next_goal",
        "would_status": "won" if bet_won else "lost",
        "scorer_side": side,
        "winner": winner,
    }
