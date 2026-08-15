"""
Locked scorecard field maps for graders (plan: scorecard-schema).

These are the normalized shapes graders consume. Adapters in
`auto_settle.scorecard_adapt` coerce provider payloads into these.
"""
from __future__ import annotations

from typing import Any, Optional, TypedDict


class CricketBallBand(TypedDict, total=False):
    team_key: str
    balls: int
    runs: int
    complete: bool


class CricketBatter(TypedDict, total=False):
    key: str
    name: str
    runs: int
    balls: int
    fours: int
    sixes: int
    out: bool
    out_str: str


class CricketBowler(TypedDict, total=False):
    key: str
    name: str
    runs: int
    wickets: int
    overs: str
    dots: Optional[int]


class CricketFOW(TypedDict, total=False):
    wicket: int
    score: str  # "18/1"
    runs: int
    wickets: int
    overs: str
    batter: str


class CricketInnings(TypedDict, total=False):
    team_key: str
    team_name: str
    runs: int
    wickets: int
    overs: float
    balls_bowled: int
    extras: int
    wides: int
    batters: list[CricketBatter]
    bowlers: list[CricketBowler]
    fow: list[CricketFOW]


class CricketScorecard(TypedDict, total=False):
    sport: str  # cricket
    gmid: str
    finished: bool
    toss_text: str
    toss_winner: str
    winner: str
    innings: list[CricketInnings]
    ball_bands: list[CricketBallBand]
    # live summary fallbacks
    spnnation1: str
    spnnation2: str
    score1: str
    score2: str


class FootballScorecard(TypedDict, total=False):
    sport: str  # football
    gmid: str
    finished: bool
    home: str
    away: str
    home_goals: int
    away_goals: int
    ht_home: Optional[int]
    ht_away: Optional[int]
    # ordered goal events: {"side":"home"|"away","minute":int}
    goals: list[dict[str, Any]]
    winner: str  # home name | away name | draw


class SetScore(TypedDict, total=False):
    index: int  # 1-based
    home_pts: int
    away_pts: int
    complete: bool


class RacketScorecard(TypedDict, total=False):
    """Table tennis or tennis set-based card."""
    sport: str  # table_tennis | tennis
    gmid: str
    finished: bool
    home: str
    away: str
    sets: list[SetScore]
    sets_won_home: int
    sets_won_away: int
    winner: str
    walkover: bool
    retired: bool
    current_set: int
    current_home_pts: int
    current_away_pts: int


# Required keys by sport (inventory / dry-run validation)
REQUIRED_CRICKET = ("finished", "innings")
REQUIRED_FOOTBALL = ("finished", "home", "away", "home_goals", "away_goals")
REQUIRED_RACKET = ("finished", "home", "away", "sets")
