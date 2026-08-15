"""Market-name classifier for full book (cricket / football / TT / tennis)."""
from __future__ import annotations

import re
from typing import Any, Optional


def _norm(s: str) -> str:
    t = str(s or "").lower()
    t = t.replace("&", " and ")
    t = re.sub(r"\(.*?\)", " ", t)
    t = re.sub(r"[^a-z0-9]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def _mname_key(bet: dict[str, Any]) -> str:
    m = str(bet.get("mname") or "")
    return re.sub(r"[^a-z0-9]+", "_", m.strip().lower()).strip("_")


def _blob(bet: dict[str, Any]) -> str:
    return " ".join(
        str(bet.get(k) or "")
        for k in ("mname", "nat", "oname", "market_type", "event_name")
    )


def classify_market(bet: dict[str, Any]) -> dict[str, Any]:
    """
    Return classification dict:
      family, kind, sport_hint, line, balls, set_index, side, player, team,
      khado_offset, odd_even, graded (bool), reason
    Unclassified → family='unclassified' (dead-letter, never silent skip).
    """
    mname = str(bet.get("mname") or "").strip()
    mkey = _mname_key(bet)
    mtype = str(bet.get("market_type") or "").strip().lower()
    nat = str(bet.get("nat") or "").strip()
    blob = _blob(bet)
    blob_n = _norm(blob)
    etid = int(bet.get("etid") or 0)

    out: dict[str, Any] = {
        "family": "unclassified",
        "kind": None,
        "sport_hint": None,
        "line": None,
        "balls": None,
        "set_index": None,
        "side": None,
        "player": None,
        "team": None,
        "khado_offset": None,
        "odd_even": None,
        "mname": mname,
        "mkey": mkey,
        "market_type": mtype,
        "etid": etid,
        "graded": False,
        "reason": "unclassified",
    }

    # --- Football / shared MO ---
    if mkey == "match_odds" or mname.upper() == "MATCH_ODDS":
        out.update(
            family="match_odds",
            kind="match_odds",
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "match"),
        )
        return out

    if mkey == "bookmaker" or mtype == "bookmaker" or mname.lower() == "bookmaker":
        out.update(
            family="bookmaker",
            kind="match_odds",
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "match"),
        )
        return out

    # OVER_UNDER_05 … / Under 2.5 Goals
    ou = re.search(r"over_?under_?(\d)(\d)?", mkey)
    if ou or "over_under" in mkey or "under_over" in mkey:
        line = None
        if ou:
            a, b = ou.group(1), ou.group(2)
            line = float(f"{a}.{b or '5'}") if b is not None else float(a) + 0.5
        else:
            m = re.search(r"(over|under)\s+(\d+(?:\.\d+)?)", blob, re.I)
            if m:
                line = float(m.group(2))
        side = None
        if re.search(r"\bunder\b", nat, re.I) or re.search(r"\bunder\b", mname, re.I):
            side = "under"
        elif re.search(r"\bover\b", nat, re.I) or re.search(r"\bover\b", mname, re.I):
            side = "over"
        out.update(
            family="over_under",
            kind="over_under",
            line=line,
            side=side,
            graded=True,
            reason="ok",
            sport_hint="football",
        )
        return out

    if re.search(r"next\s*_?\s*goal", mkey, re.I) or re.search(
        r"next\s+goal", mname, re.I
    ):
        need = None
        m = re.search(r"next\s*_?\s*goal\s*_?\s*(\d+(?:\.\d+)?)", mkey + " " + mname, re.I)
        if m:
            need = float(m.group(1))
        out.update(
            family="next_goal",
            kind="next_goal",
            line=need,
            graded=True,
            reason="ok",
            sport_hint="football",
        )
        return out

    if re.search(r"draw\s*no\s*bet|draw_no_bet|^dnb$", mkey, re.I) or re.search(
        r"draw\s*no\s*bet", mname, re.I
    ):
        out.update(
            family="draw_no_bet",
            kind="draw_no_bet",
            graded=True,
            reason="ok",
            sport_hint="football",
        )
        return out

    if re.search(r"both\s*teams?\s*to\s*score|btts", mkey, re.I) or re.search(
        r"both\s*teams?\s*to\s*score", mname, re.I
    ):
        side = None
        nl = nat.lower()
        if nl in ("yes", "y"):
            side = "yes"
        elif nl in ("no", "n"):
            side = "no"
        out.update(
            family="btts",
            kind="btts",
            side=side,
            graded=True,
            reason="ok",
            sport_hint="football",
        )
        return out

    # --- TT / tennis set winner ---
    sw = re.search(
        r"(\d+)(?:st|nd|rd|th)?\s*set\s*winner",
        mname + " " + mkey.replace("_", " "),
        re.I,
    )
    if sw:
        out.update(
            family="set_winner",
            kind="set_winner",
            set_index=int(sw.group(1)),
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "racket"),
        )
        return out

    # Tennis Game Winner S/G e.g. "Game Winner 2/9"
    gw = re.search(
        r"game\s*winner\s*(\d+)\s*/\s*(\d+)",
        mname + " " + mkey.replace("_", " "),
        re.I,
    )
    if gw:
        out.update(
            family="game_winner",
            kind="game_winner",
            set_index=int(gw.group(1)),
            game_index=int(gw.group(2)),
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "racket"),
        )
        return out

    # Point Winner S/G/P e.g. "Point Winner 2/3/1"
    pw = re.search(
        r"point\s*winner\s*(\d+)\s*/\s*(\d+)\s*/\s*(\d+)",
        mname + " " + mkey.replace("_", " "),
        re.I,
    )
    if pw:
        out.update(
            family="point_winner",
            kind="point_winner",
            set_index=int(pw.group(1)),
            game_index=int(pw.group(2)),
            point_index=int(pw.group(3)),
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "racket"),
        )
        return out

    # Game To Deuce S/G
    gd = re.search(
        r"game\s*to\s*deuce\s*(\d+)\s*/\s*(\d+)",
        mname + " " + mkey.replace("_", " "),
        re.I,
    )
    if gd:
        side = None
        nl = nat.lower()
        if nl in ("yes", "y"):
            side = "yes"
        elif nl in ("no", "n"):
            side = "no"
        out.update(
            family="game_to_deuce",
            kind="game_to_deuce",
            set_index=int(gd.group(1)),
            game_index=int(gd.group(2)),
            side=side,
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "racket"),
        )
        return out

    # Nth Set Race To X.0
    rt = re.search(
        r"(\d+)(?:st|nd|rd|th)?\s*set\s*race\s*to\s*(\d+(?:\.\d+)?)",
        mname + " " + mkey.replace("_", " "),
        re.I,
    )
    if rt:
        out.update(
            family="race_to",
            kind="race_to",
            set_index=int(rt.group(1)),
            line=float(rt.group(2)),
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "racket"),
        )
        return out

    # Correct score — match sets OR "Correct Score 2nd Set" game score
    if re.search(r"correct\s*score", mname, re.I) or mkey.startswith("correct_score"):
        cs_set = re.search(
            r"correct\s*score\s*(\d+)(?:st|nd|rd|th)?\s*set",
            mname,
            re.I,
        )
        if cs_set:
            out.update(
                family="correct_score_set_games",
                kind="correct_score_set_games",
                set_index=int(cs_set.group(1)),
                graded=True,
                reason="ok",
                sport_hint=_sport_hint(etid, "racket"),
            )
            return out
        out.update(
            family="correct_score_sets",
            kind="correct_score_sets",
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "racket"),
        )
        return out

    # Lambi / cricketcasino number markets
    if mtype == "cricketcasino" or re.search(r"\blambi\b", mname, re.I):
        out.update(
            family="lambi",
            kind="fancy_line",
            line=_parse_line_from_nat(nat),
            graded=True,
            reason="ok",
            sport_hint="cricket",
        )
        return out

    # Cricket Tied Match (Yes/No)
    if re.search(r"tied\s*match|match\s*tied", mname, re.I) or mkey in (
        "tied_match",
        "match_tied",
    ):
        side = None
        nl = nat.lower()
        if nl in ("yes", "y"):
            side = "yes"
        elif nl in ("no", "n"):
            side = "no"
        out.update(
            family="tied_match",
            kind="tied_match",
            side=side,
            graded=True,
            reason="ok",
            sport_hint="cricket",
        )
        return out

    # --- Cricket families ---
    if mtype in ("matka",) or "matka" in mkey:
        out.update(
            family="matka",
            kind="matka",
            graded=False,
            reason="matka_declare_or_staff",
            sport_hint="cricket",
        )
        return out

    if mtype == "oddeven" or "odd even" in blob_n or "oddeven" in mkey:
        oe = None
        if re.search(r"\bodd\b", nat, re.I):
            oe = "odd"
        elif re.search(r"\beven\b", nat, re.I):
            oe = "even"
        balls = _parse_balls(blob)
        out.update(
            family="oddeven",
            kind="oddeven",
            balls=balls,
            odd_even=oe,
            graded=True,
            reason="ok",
            sport_hint="cricket",
        )
        return out

    if mtype == "khado" or "khado" in blob_n:
        balls = _parse_balls(blob)
        off = None
        m = re.search(r"khado.*?[-–]\s*(\d+)", blob, re.I)
        if m:
            off = int(m.group(1))
        line = _parse_line_from_nat(nat) or _parse_trailing_line(blob)
        out.update(
            family="khado",
            kind="fancy_line",
            balls=balls,
            khado_offset=off,
            line=line,
            graded=True,
            reason="ok",
            sport_hint="cricket",
        )
        return out

    if mtype == "meter" or re.search(r"\bmeter\b", mname, re.I):
        line = _parse_line_from_nat(nat) or _parse_trailing_line(blob)
        out.update(
            family="meter",
            kind="fancy_line",
            line=line,
            player=_guess_player(mname),
            team=_guess_team_token(mname),
            graded=True,
            reason="ok",
            sport_hint="cricket",
            **_fancy_subtype(blob_n),
        )
        return out

    # fancy1 specials
    if mtype in ("fancy1", "fancy2") or "will win the toss" in blob_n:
        if "toss" in blob_n:
            out.update(
                family="fancy1_toss",
                kind="toss",
                graded=True,
                reason="ok",
                sport_hint="cricket",
            )
            return out
        if "score more than" in blob_n:
            out.update(
                family="fancy1_h2h",
                kind="player_h2h",
                graded=True,
                reason="ok",
                sport_hint="cricket",
                player=_guess_player(mname),
            )
            return out
        if re.search(r"\b50\s*run\s*by\b", blob_n):
            out.update(
                family="fancy1_50",
                kind="player_milestone",
                line=50,
                graded=True,
                reason="ok",
                sport_hint="cricket",
                player=_guess_player(mname),
            )
            return out

    # Normal fancy / session
    if mtype in (
        "fancy",
        "fancy1",
        "fancy2",
        "session",
        "normal",
        "line",
    ) or _looks_fancy(blob_n, mkey):
        balls = _parse_balls(blob)
        line = _parse_line_from_nat(nat) or _parse_trailing_line(blob)
        sub = _fancy_subtype(blob_n)
        out.update(
            family=sub.get("fancy_family") or "fancy",
            kind="fancy_line",
            balls=balls,
            line=line,
            player=_guess_player(mname),
            team=_guess_team_token(mname),
            graded=True,
            reason="ok",
            sport_hint="cricket",
            **{k: v for k, v in sub.items() if k != "fancy_family"},
        )
        if sub.get("fancy_family"):
            out["family"] = sub["fancy_family"]
        return out

    # Racket OU / handicap (extended)
    if re.search(r"set\s*handicap|match\s*handicap", mname, re.I):
        out.update(
            family="set_handicap",
            kind="set_handicap",
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "racket"),
        )
        return out

    if etid in (2, 5, 8) and (
        "over" in blob_n and "under" in blob_n or "total" in blob_n
    ):
        out.update(
            family="racket_totals",
            kind="racket_totals",
            graded=True,
            reason="ok",
            sport_hint=_sport_hint(etid, "racket"),
        )
        return out

    return out


def _sport_hint(etid: int, mode: str) -> Optional[str]:
    if etid == 1:
        return "football"
    if etid == 2:
        return "tennis"
    if etid == 4:
        return "cricket"
    if etid in (5, 8):
        return "table_tennis"
    if mode == "racket":
        return "table_tennis" if etid in (5, 8) else "tennis"
    return None


def _parse_balls(blob: str) -> Optional[int]:
    m = re.search(r"1\s*to\s*(\d+)\s*balls?", blob, re.I)
    if m:
        return int(m.group(1))
    m = re.search(r"(?:match\s*)?1st\s*(\d+)\s*balls?", blob, re.I)
    if m:
        return int(m.group(1))
    return None


def _parse_line_from_nat(nat: str) -> Optional[float]:
    # Fancy Yes/No often puts line on market; nat is Yes/No
    if re.match(r"^(yes|no|y|n)$", nat.strip(), re.I):
        return None
    m = re.search(r"(\d+(?:\.\d+)?)", nat)
    return float(m.group(1)) if m else None


def _parse_trailing_line(blob: str) -> Optional[float]:
    # Last standalone number often is line for meter/fancy display
    nums = re.findall(r"\b(\d+(?:\.\d+)?)\b", blob)
    if not nums:
        return None
    # Prefer numbers that look like run lines (not years)
    for n in reversed(nums):
        v = float(n)
        if v <= 500:
            return v
    return float(nums[-1])


def _guess_player(mname: str) -> Optional[str]:
    t = re.sub(
        r"\b(adv|meter|run|runs|boundaries|balls?|face|by|how many|fall of|"
        r"1st wkt|pship|score more than|will win the toss|50 run)\b",
        " ",
        mname,
        flags=re.I,
    )
    t = re.sub(r"\(.*?\)", " ", t)
    t = re.sub(r"\s+", " ", t).strip(" -_")
    return t or None


def _guess_team_token(mname: str) -> Optional[str]:
    m = re.search(
        r"\b([A-Z]{2,5}\s*W?)\b.*(?:runs?|wkt|balls?|meter|khado)",
        mname,
    )
    if m:
        return m.group(1).strip()
    m = re.search(r"(MIL\s*W|TR\s*W|[A-Z]{2,4}\s*W)\b", mname)
    return m.group(1).strip() if m else None


def _looks_fancy(blob_n: str, mkey: str) -> bool:
    keys = (
        "balls runs",
        "over run",
        "fall of",
        "boundaries",
        "total match",
        "top batsman",
        "most wickets",
        "most balls",
        "most runs",
        "most dot",
        "pship",
        "wicket takers",
        "four hitters",
        "duckout",
        "digit scorer",
    )
    if any(k in blob_n for k in keys):
        return True
    if mkey in ("fancy", "session"):
        return True
    return False


def _fancy_subtype(blob_n: str) -> dict[str, Any]:
    if "fall of" in blob_n and "wkt" in blob_n:
        return {"fancy_family": "fancy_fow", "metric": "fow_runs"}
    # Only-N-over / N over runs / bhav — BEFORE generic "run" → player_runs
    if re.search(r"\bonly\s+\d+(?:\.\d+)?\s*overs?\s*runs?", blob_n) or re.search(
        r"\bonly\s+over\s+\d+", blob_n
    ):
        return {"fancy_family": "fancy", "metric": "only_over_runs"}
    if re.search(r"\d+(?:\.\d+)?\s*overs?\s*runs?", blob_n) or re.search(
        r"\d+(?:\.\d+)?\s*over\s+run\b", blob_n
    ):
        return {"fancy_family": "fancy", "metric": "over_runs"}
    if "bhav" in blob_n and "over" in blob_n:
        return {"fancy_family": "fancy", "metric": "over_runs"}
    if "balls runs" in blob_n or re.search(r"1 to \d+ balls", blob_n):
        return {"fancy_family": "fancy_balls", "metric": "ball_band_runs"}
    if "boundaries" in blob_n:
        return {"fancy_family": "fancy_boundaries", "metric": "boundaries"}
    if "balls face" in blob_n or "balls faced" in blob_n:
        return {"fancy_family": "fancy_balls_faced", "metric": "balls_faced"}
    if "total match fours" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "match_fours"}
    if "total match wkts" in blob_n or "total match wickets" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "match_wkts"}
    if "total match wides" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "match_wides"}
    if "total match extras" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "match_extras"}
    if "caught out" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "caught"}
    if "bowled" in blob_n and "total match" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "bowled"}
    if "lbw" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "lbw"}
    if "runout" in blob_n or "run out" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "runout"}
    if re.search(r"total match 30", blob_n):
        return {"fancy_family": "fancy_agg", "metric": "thirties"}
    if "fifties" in blob_n or "fifty" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "fifties"}
    if "duck" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "ducks"}
    if "single digit" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "single_digit"}
    if "double digit" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "double_digit"}
    if "four hitters" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "four_hitters"}
    if "wicket takers" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "wicket_takers"}
    if "highest pship runs" in blob_n or "highest partnership runs" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "max_pship_runs"}
    if "highest pship balls" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "max_pship_balls"}
    if "top batsman" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "top_bat_runs"}
    if "most balls faced" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "max_balls_faced"}
    if "most dot" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "max_dots"}
    if "most runs given" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "max_bowl_runs"}
    if "most wickets" in blob_n:
        return {"fancy_family": "fancy_agg", "metric": "max_bowl_wkts"}
    if re.search(r"\brun\b", blob_n) and "boundary" not in blob_n:
        return {"fancy_family": "fancy_player_runs", "metric": "player_runs"}
    return {"fancy_family": "fancy", "metric": "generic_line"}
