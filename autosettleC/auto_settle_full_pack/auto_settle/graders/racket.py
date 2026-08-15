"""Table tennis / tennis graders: MATCH_ODDS + Nth Set Winner."""
from __future__ import annotations

from typing import Any, Optional

from auto_settle.graders import norm, team_score


def grade_match_odds(bet: dict[str, Any], sc: dict[str, Any]) -> dict[str, Any]:
    if not sc.get("finished") and not (
        int(sc.get("sets_won_home") or 0) != int(sc.get("sets_won_away") or 0)
        and max(int(sc.get("sets_won_home") or 0), int(sc.get("sets_won_away") or 0)) >= 2
    ):
        # Prefer finished flag; allow early decide when Bo3/Bo5 clinched
        sh = int(sc.get("sets_won_home") or 0)
        sa = int(sc.get("sets_won_away") or 0)
        if max(sh, sa) < 3 and not sc.get("finished"):
            # Bo3 clinch at 2
            if max(sh, sa) < 2:
                return {"ok": False, "reason": "match_not_finished"}
    winner = str(sc.get("winner") or "").strip()
    home = str(sc.get("home") or "")
    away = str(sc.get("away") or "")
    sh = int(sc.get("sets_won_home") or 0)
    sa = int(sc.get("sets_won_away") or 0)
    if not winner:
        if sh > sa:
            winner = home
        elif sa > sh:
            winner = away
        else:
            return {"ok": False, "reason": "no_winner"}
    selection = str(bet.get("nat") or "").strip()
    otype = str(bet.get("otype") or "back").lower()
    shs, sas = team_score(selection, home), team_score(selection, away)
    if max(shs, sas) < 0.5:
        return {"ok": False, "reason": f"selection_unmapped:{selection!r}"}
    picked_home = shs >= sas
    won = (picked_home and team_score(winner, home) >= 0.5) or (
        (not picked_home) and team_score(winner, away) >= 0.5
    )
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "match_odds",
        "would_status": "won" if bet_won else "lost",
        "winner": winner,
        "sets": f"{sh}-{sa}",
    }


def grade_set_winner(
    bet: dict[str, Any], sc: dict[str, Any], set_index: Optional[int]
) -> dict[str, Any]:
    if not set_index or set_index < 1:
        return {"ok": False, "reason": "bad_set_index"}
    sets = sc.get("sets") if isinstance(sc.get("sets"), list) else []
    row = next((s for s in sets if int(s.get("index") or 0) == int(set_index)), None)
    if row is None:
        # Match finished early → void unplayed set
        if sc.get("finished"):
            return {
                "ok": True,
                "kind": "set_winner",
                "would_status": "cancelled",
                "reason": f"set_{set_index}_unplayed",
            }
        return {"ok": False, "reason": f"set_{set_index}_not_found"}
    if not row.get("complete", True):
        return {"ok": False, "reason": f"set_{set_index}_incomplete"}
    hp, ap = int(row.get("home_pts") or 0), int(row.get("away_pts") or 0)
    if hp == ap:
        return {"ok": False, "reason": "set_tie_invalid"}
    home, away = str(sc.get("home") or ""), str(sc.get("away") or "")
    set_winner = home if hp > ap else away
    selection = str(bet.get("nat") or "").strip()
    otype = str(bet.get("otype") or "back").lower()
    shs, sas = team_score(selection, home), team_score(selection, away)
    if max(shs, sas) < 0.5:
        return {"ok": False, "reason": f"selection_unmapped:{selection!r}"}
    picked_home = shs >= sas
    won = (picked_home and hp > ap) or ((not picked_home) and ap > hp)
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "set_winner",
        "would_status": "won" if bet_won else "lost",
        "set_index": set_index,
        "set_score": f"{hp}-{ap}",
        "set_winner": set_winner,
    }


def grade_correct_score_sets(bet: dict[str, Any], sc: dict[str, Any]) -> dict[str, Any]:
    if not sc.get("finished"):
        return {"ok": False, "reason": "match_not_finished"}
    sh = int(sc.get("sets_won_home") or 0)
    sa = int(sc.get("sets_won_away") or 0)
    actual = f"{sh}-{sa}"
    nat = str(bet.get("nat") or "").strip().replace(" ", "")
    otype = str(bet.get("otype") or "back").lower()
    won = nat.replace(":", "-") == actual
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "correct_score_sets",
        "would_status": "won" if bet_won else "lost",
        "actual": actual,
    }


def grade_game_winner(
    bet: dict[str, Any],
    sc: dict[str, Any],
    set_index: Optional[int],
    game_index: Optional[int],
) -> dict[str, Any]:
    """Tennis Game Winner S/G — needs games list on scorecard.

    Expected sc['games'] entries:
      {set: 2, game: 9, winner: 'home'|'away'|player name, complete: True}
    """
    if not set_index or not game_index:
        return {"ok": False, "reason": "bad_game_index"}
    games = sc.get("games") if isinstance(sc.get("games"), list) else []
    row = next(
        (
            g
            for g in games
            if int(g.get("set") or g.get("set_index") or 0) == int(set_index)
            and int(g.get("game") or g.get("game_index") or 0) == int(game_index)
            and g.get("complete", True)
        ),
        None,
    )
    if row is None:
        if sc.get("finished"):
            # set ended before this game → void
            sets = sc.get("sets") or []
            srow = next((s for s in sets if int(s.get("index") or 0) == int(set_index)), None)
            if srow and srow.get("complete"):
                return {
                    "ok": True,
                    "kind": "game_winner",
                    "would_status": "cancelled",
                    "reason": f"game_{set_index}_{game_index}_unplayed",
                }
        return {"ok": False, "reason": f"game_{set_index}_{game_index}_not_ready"}
    home, away = str(sc.get("home") or ""), str(sc.get("away") or "")
    w = str(row.get("winner") or "").strip().lower()
    if w in ("home", "h", "1"):
        winner = home
    elif w in ("away", "a", "2"):
        winner = away
    else:
        winner = str(row.get("winner") or "")
    selection = str(bet.get("nat") or "").strip()
    otype = str(bet.get("otype") or "back").lower()
    shs, sas = team_score(selection, home), team_score(selection, away)
    if max(shs, sas) < 0.5 and team_score(selection, winner) < 0.5:
        return {"ok": False, "reason": f"selection_unmapped:{selection!r}"}
    if team_score(selection, winner) >= 0.5:
        won = True
    else:
        picked_home = shs >= sas
        won = (picked_home and team_score(winner, home) >= 0.5) or (
            (not picked_home) and team_score(winner, away) >= 0.5
        )
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "game_winner",
        "would_status": "won" if bet_won else "lost",
        "set_index": set_index,
        "game_index": game_index,
        "winner": winner,
    }
