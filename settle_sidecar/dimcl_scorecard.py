"""
Live scoreboard via dimclscore Socket.IO — same feed as virtual/game-details UI.

Used only by virtual_settle (not the general sports L2/L3 path).
"""
from __future__ import annotations

import os
import time
from typing import Any, Optional

SCORE_WS = os.environ.get("SCORECARD_WS", "wss://dimclscore.external247services.com")
SCORE_TIMEOUT = float(os.environ.get("SCORECARD_TIMEOUT", "6") or 6)
SCORE_CONNECT_TIMEOUT = float(os.environ.get("SCORECARD_CONNECT_TIMEOUT", "8") or 8)
SCORE_RETRIES = max(1, int(os.environ.get("SCORECARD_RETRIES", "2") or 2))


def fetch_dimcl_scorecard(
    event_id: str | int, provider_id: str = "1"
) -> Optional[dict[str, Any]]:
    """
    Subscribe to dimclscore and return latest summary.data dict
    (spnnation1/2, score1/2, balls, spnmessage, isfinished, …).
    """
    event_id = str(event_id or "").strip()
    if not event_id:
        return None

    try:
        import socketio
    except ImportError:
        print("[dimcl-scorecard] python-socketio missing", flush=True)
        return None

    last_err: Exception | None = None
    for attempt in range(SCORE_RETRIES):
        sio = socketio.Client(
            logger=False,
            engineio_logger=False,
            reconnection=False,
        )
        result: dict | None = None

        @sio.on("summary_snapshot")
        def on_snapshot(data):  # noqa: ANN001
            nonlocal result
            summary = data.get("summary") if isinstance(data, dict) else None
            if isinstance(summary, dict):
                result = summary.get("data") or summary
            else:
                result = summary if isinstance(summary, dict) else None

        @sio.on("summary_update")
        def on_update(data):  # noqa: ANN001
            nonlocal result
            summary = data.get("summary") if isinstance(data, dict) else None
            if isinstance(summary, dict):
                result = summary.get("data") or summary
            else:
                result = summary if isinstance(summary, dict) else None

        @sio.event
        def connect():
            sio.emit(
                "subscribe_event",
                {"eventId": event_id, "providerId": str(provider_id or "1")},
            )

        try:
            sio.connect(
                SCORE_WS,
                transports=["websocket"],
                wait_timeout=SCORE_CONNECT_TIMEOUT,
            )
            deadline = time.time() + SCORE_TIMEOUT
            while time.time() < deadline and not result:
                sio.sleep(0.25)
            if isinstance(result, dict) and (
                result.get("score1")
                or result.get("score2")
                or result.get("spnnation1")
                or result.get("spnmessage")
            ):
                return result
        except Exception as exc:
            last_err = exc
            if attempt + 1 < SCORE_RETRIES:
                time.sleep(0.4 * (attempt + 1))
        finally:
            try:
                if sio.connected:
                    sio.disconnect()
            except Exception:
                pass

    if last_err:
        print(
            f"[dimcl-scorecard] gmid={event_id} err={type(last_err).__name__}: {last_err}",
            flush=True,
        )
    return None
