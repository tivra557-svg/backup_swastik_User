"""
Full-book auto settle: cricket + football + table tennis / tennis.

Layers:
  L1 upstream rem / WINNER
  L2 scorecard graders
  L3 Crex (cricket MO) + Flashscore backup
  L4 stale void + dead-letter (unclassified never silent-skip)

Usage:
  python -m auto_settle.inventory
  python -m auto_settle.dryrun
  python -m auto_settle.engine --once
  from auto_settle.engine import poll_auto_settle_once
"""
from __future__ import annotations

from auto_settle.classifier import classify_market
from auto_settle.engine import poll_auto_settle_once, resolve_bet

__all__ = [
    "classify_market",
    "poll_auto_settle_once",
    "resolve_bet",
]
