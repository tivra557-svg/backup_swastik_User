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


def grade_correct_score_set_games(
    bet: dict[str, Any], sc: dict[str, Any], set_index: Optional[int]
) -> dict[str, Any]:
    """Correct Score Nth Set — nat like 6-3 / 6:4."""
    if not set_index:
        return {"ok": False, "reason": "bad_set_index"}
    sets = sc.get("sets") if isinstance(sc.get("sets"), list) else []
    row = next((s for s in sets if int(s.get("index") or 0) == int(set_index)), None)
    if row is None:
        if sc.get("finished"):
            return {
                "ok": True,
                "kind": "correct_score_set_games",
                "would_status": "cancelled",
                "reason": f"set_{set_index}_unplayed",
            }
        return {"ok": False, "reason": f"set_{set_index}_missing"}
    if not row.get("complete", True):
        return {"ok": False, "reason": f"set_{set_index}_incomplete"}
    actual = f"{int(row.get('home_pts') or 0)}-{int(row.get('away_pts') or 0)}"
    nat = str(bet.get("nat") or "").strip().replace(" ", "").replace(":", "-")
    otype = str(bet.get("otype") or "back").lower()
    won = nat == actual
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "correct_score_set_games",
        "would_status": "won" if bet_won else "lost",
        "actual": actual,
        "set_index": set_index,
    }


def grade_game_to_deuce(
    bet: dict[str, Any],
    sc: dict[str, Any],
    set_index: Optional[int],
    game_index: Optional[int],
) -> dict[str, Any]:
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
            return {
                "ok": True,
                "kind": "game_to_deuce",
                "would_status": "cancelled",
                "reason": f"game_{set_index}_{game_index}_unplayed",
            }
        return {"ok": False, "reason": f"game_{set_index}_{game_index}_not_ready"}
    went = bool(row.get("to_deuce"))
    nat = str(bet.get("nat") or "").strip().lower()
    otype = str(bet.get("otype") or "back").lower()
    if nat in ("yes", "y"):
        won = went
    elif nat in ("no", "n"):
        won = not went
    else:
        return {"ok": False, "reason": f"deuce_nat:{nat!r}"}
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "game_to_deuce",
        "would_status": "won" if bet_won else "lost",
        "to_deuce": went,
    }


def grade_race_to(
    bet: dict[str, Any],
    sc: dict[str, Any],
    set_index: Optional[int],
    line: Optional[float],
) -> dict[str, Any]:
    """Nth Set Race To X — first to X games in that set."""
    if not set_index or not line:
        return {"ok": False, "reason": "bad_race_line"}
    need = int(float(line))
    sets = sc.get("sets") if isinstance(sc.get("sets"), list) else []
    row = next((s for s in sets if int(s.get("index") or 0) == int(set_index)), None)
    games = sc.get("games") if isinstance(sc.get("games"), list) else []
    # Prefer first game row where someone reaches `need`
    race_rows = [
        g
        for g in games
        if int(g.get("set") or 0) == int(set_index)
        and g.get("complete")
        and (
            int(g.get("home_games") or 0) >= need or int(g.get("away_games") or 0) >= need
        )
    ]
    if race_rows:
        race_rows.sort(key=lambda g: int(g.get("game") or 0))
        g0 = race_rows[0]
        hp, ap = int(g0.get("home_games") or 0), int(g0.get("away_games") or 0)
        if hp >= need and ap >= need:
            # shouldn't happen same game
            winner_side = "home" if hp > ap else "away"
        elif hp >= need:
            winner_side = "home"
        else:
            winner_side = "away"
    elif row and (
        int(row.get("home_pts") or 0) >= need or int(row.get("away_pts") or 0) >= need
    ):
        hp, ap = int(row.get("home_pts") or 0), int(row.get("away_pts") or 0)
        winner_side = "home" if hp >= need and hp >= ap else "away"
    else:
        return {"ok": False, "reason": f"race_to_{need}_not_reached"}
    home, away = str(sc.get("home") or ""), str(sc.get("away") or "")
    winner = home if winner_side == "home" else away
    selection = str(bet.get("nat") or "").strip()
    otype = str(bet.get("otype") or "back").lower()
    shs, sas = team_score(selection, home), team_score(selection, away)
    if max(shs, sas) < 0.5:
        return {"ok": False, "reason": f"selection_unmapped:{selection!r}"}
    picked_home = shs >= sas
    won = (picked_home and winner_side == "home") or (
        (not picked_home) and winner_side == "away"
    )
    bet_won = (not won) if otype == "lay" else won
    return {
        "ok": True,
        "kind": "race_to",
        "would_status": "won" if bet_won else "lost",
        "winner": winner,
        "line": need,
        "set_index": set_index,
    }


def grade_point_winner(
    bet: dict[str, Any],
    sc: dict[str, Any],
    set_index: Optional[int],
    game_index: Optional[int],
    point_index: Optional[int],
) -> dict[str, Any]:
    if not set_index or not game_index or not point_index:
        return {"ok": False, "reason": "bad_point_index"}
    points = sc.get("points") if isinstance(sc.get("points"), list) else []
    row = next(
        (
            p
            for p in points
            if int(p.get("set") or p.get("set_index") or 0) == int(set_index)
            and int(p.get("game") or p.get("game_index") or 0) == int(game_index)
            and int(p.get("point") or p.get("point_index") or 0) == int(point_index)
            and p.get("complete", True)
        ),
        None,
    )
    if row is None:
        # If game complete but point missing → void
        games = sc.get("games") if isinstance(sc.get("games"), list) else []
        grow = next(
            (
                g
                for g in games
                if int(g.get("set") or 0) == int(set_index)
                and int(g.get("game") or 0) == int(game_index)
                and g.get("complete")
            ),
            None,
        )
        if grow or sc.get("finished"):
            return {
                "ok": True,
                "kind": "point_winner",
                "would_status": "cancelled",
                "reason": f"point_{set_index}_{game_index}_{point_index}_missing",
            }
        return {
            "ok": False,
            "reason": f"point_{set_index}_{game_index}_{point_index}_not_ready",
        }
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
        "kind": "point_winner",
        "would_status": "won" if bet_won else "lost",
        "winner": winner,
        "set_index": set_index,
        "game_index": game_index,
        "point_index": point_index,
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
