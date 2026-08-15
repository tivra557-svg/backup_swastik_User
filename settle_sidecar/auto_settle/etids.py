"""Sport etid maps used across winjet / flashscore / crex."""
from __future__ import annotations

# Canonical winjet-style etids (resolver / settle)
ETID_SPORT: dict[int, str] = {
    1: "football",
    2: "tennis",
    4: "cricket",
    5: "table_tennis",  # some deployments
    8: "table_tennis",  # winjet / live_user_db
    10: "horse",
    65: "greyhound",
    68: "esoccer",
}

SPORT_ETIDS: dict[str, list[int]] = {
    "football": [1],
    "tennis": [2],
    "cricket": [4],
    "table_tennis": [5, 8],
    "horse": [10],
    "greyhound": [65],
    "esoccer": [68],
}

# Flashscore scrape sport keys (ninja feed ids elsewhere)
FLASHSCORE_DEFAULT_SPORTS = [
    "football",
    "tennis",
    "cricket",
    "table_tennis",
    "badminton",
]

FLASHSCORE_DEFAULT_ETIDS = [1, 2, 4, 5, 8]


def sport_for_etid(etid: int) -> str:
    return ETID_SPORT.get(int(etid or 0), "unknown")


def etids_for_sport(sport: str) -> list[int]:
    return list(SPORT_ETIDS.get(str(sport or "").strip().lower(), []))
