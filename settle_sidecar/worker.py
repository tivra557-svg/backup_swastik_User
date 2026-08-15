#!/usr/bin/env python3
"""
Settle sidecar worker — polls auto_settle engine against MERN Postgres.

Env:
  DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/winjet247
  MERN_API_URL=http://127.0.0.1:4960
  AUTO_SETTLE_APPLY=1
  AUTO_SETTLE_INTERVAL_SEC=8
  SETTLE_SIDECAR_ONCE=1   # run one tick then exit
"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from typing import Any, Optional

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

import mern_adapters  # noqa: E402
import auto_settle.engine as engine  # noqa: E402


def _patched_load(limit: int = 400):
    return mern_adapters.load_pending_bets(limit)


def _patched_apply_grade(bet: dict[str, Any], grade: dict[str, Any]) -> bool:
    if not grade.get("ok"):
        return False
    status = grade.get("would_status")
    if status not in ("won", "lost", "cancelled"):
        return False
    bid = int(bet.get("id") or 0)
    profit = float(bet.get("profit") or grade.get("profit") or 0)
    return mern_adapters.apply_bet_settle(
        bid, status, profit, meta={"via": "auto_settle", "layer": "L2"}
    )


def _patched_scorecard(bet: dict[str, Any]) -> Optional[dict[str, Any]]:
    gmid = str(bet.get("gmid") or "")
    etid = bet.get("etid") or 0
    sc = mern_adapters.fetch_live_scorecard(etid, gmid)
    if sc:
        return sc
    # fall back to pack disk cache
    path = ROOT / "data" / "auto_settle" / "scorecards" / f"{gmid}.json"
    if path.is_file():
        try:
            import json

            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return None


engine.load_pending_bets = _patched_load  # type: ignore
engine.apply_grade = _patched_apply_grade  # type: ignore
engine._fetch_scorecard_for_bet = _patched_scorecard  # type: ignore

# flashscore / crex use flashscore_settle.apply_bet_settle
try:
    import flashscore_settle as fs

    def _fs_apply(bet, would_status):
        bid = int(bet.get("id") or 0)
        profit = float(bet.get("profit") or 0)
        return mern_adapters.apply_bet_settle(
            bid, would_status, profit, meta={"via": "flashscore_or_crex"}
        )

    fs.apply_bet_settle = _fs_apply  # type: ignore
except Exception as exc:
    print(f"[settle-sidecar] flashscore patch skip: {exc}", flush=True)


def tick() -> dict:
    """One poll_auto_settle_once (includes L2 + L3 flashscore/crex inside engine)."""
    out = {"settled": 0, "virtual_settled": 0, "errors": []}
    os.environ.setdefault("AUTO_SETTLE_APPLY", "1")
    try:
        # Reset interval gate so once/manual ticks always run
        engine._LAST = 0  # type: ignore
        n = engine.poll_auto_settle_once()
        out["settled"] = int(n or 0)
    except Exception as exc:
        out["errors"].append(str(exc))
        print(f"[settle-sidecar] tick: {exc}", flush=True)
    # Virtual sports only (dimclscore) — isolated from Flashscore/Crex/L2.
    try:
        import virtual_settle as vs

        vs._LAST = 0  # type: ignore
        vn = int(vs.poll_virtual_settle_once() or 0)
        out["virtual_settled"] = vn
        out["settled"] = int(out["settled"]) + vn
        try:
            vs.warm_virtual_latches()
        except Exception as warm_exc:
            print(f"[settle-sidecar] virtual warm: {warm_exc}", flush=True)
    except Exception as exc:
        out["errors"].append(f"virtual:{exc}")
        print(f"[settle-sidecar] virtual: {exc}", flush=True)
    if out["settled"]:
        print(
            f"[settle-sidecar] tick settled={out['settled']} "
            f"virtual={out.get('virtual_settled', 0)}",
            flush=True,
        )
    return out


def main() -> None:
    once = os.environ.get("SETTLE_SIDECAR_ONCE", "").strip() in ("1", "true", "yes")
    interval = float(os.environ.get("AUTO_SETTLE_INTERVAL_SEC", "8") or 8)
    try:
        mern_adapters.ensure_settle_schema()
    except Exception as exc:
        print(f"[settle-sidecar] schema ensure: {exc}", flush=True)
    print(
        f"[settle-sidecar] start dsn={mern_adapters._dsn().split('@')[-1]} "
        f"apply={os.environ.get('AUTO_SETTLE_APPLY','0')} once={once}",
        flush=True,
    )
    if once:
        print(tick(), flush=True)
        return
    while True:
        try:
            tick()
        except Exception as exc:
            print(f"[settle-sidecar] loop: {exc}", flush=True)
        time.sleep(max(2.0, interval))


if __name__ == "__main__":
    main()
