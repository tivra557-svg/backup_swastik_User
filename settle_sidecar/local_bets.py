"""Minimal local_bets stub for SoftAPI launch header sync (Mama settle_sidecar)."""

from __future__ import annotations

from typing import Any, Optional


def _sync_leaf_wallet_chip_pl(cur: Any, user_id: int) -> Optional[float]:
    """Return current site balance for SoftAPI launch credit.

    Full Flask chip+P/L clamp lives in Swastik local_bets; Mama wallet is already
    the source of truth in users.balance, so we only read it here.
    """
    uid = int(user_id)
    cur.execute("SELECT balance FROM users WHERE id = %s", (uid,))
    row = cur.fetchone()
    if not row:
        return None
    if isinstance(row, dict):
        return float(row.get("balance") or 0)
    return float(row[0] or 0)
