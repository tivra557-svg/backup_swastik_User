"""Matka: L1 declare only; otherwise dead-letter / staff — never invent results."""
from __future__ import annotations

from typing import Any, Optional

from auto_settle.deadletter import dead_letter


def grade_matka(bet: dict[str, Any], declared: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """
    declared example: {"status": "won"|"lost"|"cancelled"} from upstream/admin.
    """
    if declared and declared.get("status") in ("won", "lost", "cancelled"):
        return {
            "ok": True,
            "kind": "matka",
            "would_status": declared["status"],
            "layer": "L1",
        }
    dead_letter(bet, "matka_declare_or_staff")
    return {"ok": False, "reason": "matka_declare_or_staff"}
