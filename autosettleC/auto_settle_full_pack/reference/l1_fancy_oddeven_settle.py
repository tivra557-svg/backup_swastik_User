#!/usr/bin/env python3
"""
Portable L1 algorithms for fancy / fancy1 / session / oddeven / khado.

Extracted from winjet247 local_bets settle path (sports-settle:binary / fancy ladder).
This module is INTENTIONALLY free of DB / Flask — call your own apply_wallet().

Conventions (Indian exchange book):
  - Normal fancy: Yes/No vs run line (back wins when actual >= line for Yes-style).
  - oddeven / fancy1 / session: binary hit/miss
      * oddeven: hit = (runs % 2 == 1)  # Odd
        back wins on Odd, lay wins on Even
  - Rate for binary: historically uRate; winjet stores decimal odds (e.g. 1.96).
    Prefer profit = stake * (odds - 1) when odds look like decimal (>= 1.01 and < 50).
    Legacy pct path: profit = pct * stake / 100 (when pct is 80..200 style size).
"""
from __future__ import annotations

from typing import Any, Optional


def binary_pnl(stake: float, pct_or_odds: float, otype: str, *, hit: bool) -> float:
    """
    Two-outcome P/L.
    hit=True → back wins; lay loses.
    """
    otype = (otype or "back").lower()
    profit = _profit_from_rate(stake, pct_or_odds)
    if otype == "back":
        return profit if hit else -float(stake)
    return -profit if hit else float(stake)


def _profit_from_rate(stake: float, rate: float) -> float:
    """Map stored rate → cash profit on a winning back."""
    r = float(rate or 0)
    # Decimal odds (1.01 .. ~50) → stake*(odds-1)
    if 1.01 <= r < 50.0:
        return float(stake) * (r - 1.0)
    # Percent / size (e.g. 80, 100, 110)
    return float(r) * float(stake) / 100.0


def oddeven_hit_odd(actual_runs: float) -> bool:
    """True when total runs are odd (Odd selection wins for back)."""
    return int(round(float(actual_runs))) % 2 == 1


def fancy_line_pnl(
    stake: float,
    run_line: float,
    pct: float,
    otype: str,
    actual_run: float,
) -> float:
    """
    Normal fancy run ladder:
      back: actual >= line → +pct*stake/100 else -stake
      lay:  actual >= line → -pct*stake/100 else +stake
    """
    otype = (otype or "back").lower()
    hit = float(actual_run) >= float(run_line)
    profit = float(pct) * float(stake) / 100.0
    if otype == "back":
        return profit if hit else -float(stake)
    return -profit if hit else float(stake)


def is_oddeven_bet(row: dict[str, Any]) -> bool:
    mtype = str(row.get("market_type") or "").lower()
    mname = str(row.get("mname") or "").lower()
    nat = str(row.get("nat") or "").lower()
    return (
        mtype == "oddeven"
        or "oddeven" in mname
        or "odd even" in nat
        or "oddeven" in nat
    )


def balls_to_over_key(balls: int) -> float:
    """5→0.5, 6→1.0, 10→1.4 (scoreboard overs key)."""
    n = int(balls or 0)
    if n <= 0:
        return 0.0
    whole, rem = divmod(n, 6)
    if rem == 0:
        return float(whole)
    return float(whole) + rem / 10.0


def is_whole_over_mark(over: float) -> bool:
    """True for 10 / 10.0; False for 10.1..10.5."""
    o = float(over)
    return abs(o - float(int(round(o)))) < 1e-6


def runs_at_over_key(overs_map: dict[float, float], over: float) -> float | None:
    """
    Exact overs mark only — fractional (10.3/10.5) must not resolve from 10.0.
    Tolerance 0.051 < one ball step (0.1).
    """
    key = round(float(over), 1) if abs(float(over) - round(float(over))) >= 1e-6 else float(int(round(float(over))))
    # normalize like winjet _norm_over_key
    over_f = float(over)
    if over_f > 0 and abs(over_f - round(over_f)) < 1e-6:
        key = float(int(round(over_f)))
    else:
        key = round(over_f, 1)
    if key in overs_map:
        return float(overs_map[key])
    for k, v in overs_map.items():
        if abs(float(k) - key) < 0.051:
            if (not is_whole_over_mark(key)) and is_whole_over_mark(float(k)):
                continue
            return float(v)
    return None


def fancy_over_actual_ready(overs_map: dict[float, float], over_mark: float) -> bool:
    """Settle only when the target over mark exists (esp. 10.3 / 10.5)."""
    return runs_at_over_key(overs_map, over_mark) is not None or (
        is_whole_over_mark(over_mark) and (
            int(round(over_mark)) in overs_map or float(int(round(over_mark))) in overs_map
        )
    )


def parse_balls_range(nat: str) -> Optional[tuple[int, int]]:
    """'1st inn 1 to 30 Balls ...' → (1, 30)."""
    import re

    text = str(nat or "").lower()
    m = re.search(r"(\d+)\s*to\s*(\d+)\s*balls?", text)
    if not m:
        return None
    a, b = int(m.group(1)), int(m.group(2))
    return (a, b) if a <= b else None


def status_from_pnl(pnl: float) -> tuple[str, float, float]:
    """Return (status, credit, debit)."""
    if pnl > 0:
        return "won", round(pnl, 2), 0.0
    if pnl < 0:
        return "lost", 0.0, round(-pnl, 2)
    return "cancelled", 0.0, 0.0
