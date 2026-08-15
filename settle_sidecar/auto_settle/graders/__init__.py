"""Grade helpers shared across sports."""
from __future__ import annotations

import re
from typing import Any, Optional


def norm(s: str) -> str:
    t = str(s or "").lower()
    t = t.replace("&", " and ")
    t = re.sub(r"\(.*?\)", " ", t)
    t = re.sub(r"[^a-z0-9]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def team_score(a: str, b: str) -> float:
    na, nb = norm(a), norm(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        return 0.92
    ta = {t for t in na.split() if len(t) > 1}
    tb = {t for t in nb.split() if len(t) > 1}
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / max(len(ta), len(tb))


def yes_no_from_nat(nat: str) -> Optional[str]:
    n = nat.strip().lower()
    if n in ("yes", "y"):
        return "yes"
    if n in ("no", "n"):
        return "no"
    return None


def grade_fancy_line(
    *,
    actual: Optional[float],
    line: Optional[float],
    nat: str,
    otype: str = "back",
) -> dict[str, Any]:
    if actual is None or line is None:
        return {"ok": False, "reason": "missing_actual_or_line"}
    side = yes_no_from_nat(nat)
    # Back Yes / Lay No etc.
    hits_yes = float(actual) >= float(line)
    if side == "yes":
        won_sel = hits_yes
    elif side == "no":
        won_sel = not hits_yes
    else:
        # treat nat as numeric selection rarely
        return {"ok": False, "reason": f"nat_not_yes_no:{nat!r}"}
    otype_l = (otype or "back").lower()
    bet_won = (not won_sel) if otype_l == "lay" else won_sel
    return {
        "ok": True,
        "would_status": "won" if bet_won else "lost",
        "actual": actual,
        "line": line,
        "side": side,
        "otype": otype_l,
    }


def balls_to_overs(balls: int) -> float:
    return (balls // 6) + (balls % 6) * 0.1
