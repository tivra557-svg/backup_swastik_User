"""Implement these in the HOST app."""
from __future__ import annotations
from typing import Any

def load_pending_bets() -> list[dict]:
    raise NotImplementedError

def apply_bet_settle(bet_id: int, status: str, profit: float, *, meta: dict | None = None) -> None:
    raise NotImplementedError

def fetch_live_scorecard(etid: int | str, gmid: str) -> dict | None:
    raise NotImplementedError

def fetch_upstream_markets(etid: int | str, gmid: str) -> list[dict]:
    raise NotImplementedError

def refresh_user_exposure(user_id: int) -> float:
    raise NotImplementedError

def audit_log(event: str, payload: dict) -> None:
    pass
