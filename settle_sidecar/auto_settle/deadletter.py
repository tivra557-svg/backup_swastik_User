"""Dead-letter + audit for ungradable / unclassified bets."""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEAD = Path(os.environ.get("AUTO_SETTLE_DEADLETTER", str(ROOT / "data" / "auto_settle" / "deadletter")))
AUDIT = Path(os.environ.get("AUTO_SETTLE_AUDIT", str(ROOT / "data" / "auto_settle" / "audit")))


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


def dead_letter(bet_or_gmid: Any, reason: str, **extra: Any) -> Path:
    DEAD.mkdir(parents=True, exist_ok=True)
    if isinstance(bet_or_gmid, dict):
        gmid = str(bet_or_gmid.get("gmid") or "unknown")
        bet_id = bet_or_gmid.get("id")
        payload = {
            "ts": _utc(),
            "reason": reason,
            "bet_id": bet_id,
            "gmid": gmid,
            "mname": bet_or_gmid.get("mname"),
            "nat": bet_or_gmid.get("nat"),
            "etid": bet_or_gmid.get("etid"),
            "market_type": bet_or_gmid.get("market_type"),
            "event_name": bet_or_gmid.get("event_name"),
            **extra,
        }
        name = f"{gmid}_{bet_id or 'row'}_{int(datetime.now(timezone.utc).timestamp())}.json"
    else:
        gmid = str(bet_or_gmid or "unknown")
        payload = {"ts": _utc(), "reason": reason, "gmid": gmid, **extra}
        name = f"{gmid}_{int(datetime.now(timezone.utc).timestamp())}.json"
    path = DEAD / name
    try:
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    except OSError as exc:
        print(f"[auto-settle] dead_letter write failed: {exc}", flush=True)
    try:
        audit(gmid, "dead_letter", reason=reason, **extra)
    except Exception:
        pass
    return path


def audit(gmid: str, event: str, **extra: Any) -> None:
    try:
        AUDIT.mkdir(parents=True, exist_ok=True)
        gmid = str(gmid or "unknown")
        path = AUDIT / f"{gmid}.jsonl"
        row = {"ts": _utc(), "gmid": gmid, "event": event, **extra}
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False, default=str) + "\n")
    except OSError as exc:
        print(f"[auto-settle] audit write failed: {exc}", flush=True)
