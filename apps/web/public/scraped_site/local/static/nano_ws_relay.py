#!/usr/bin/env python3
"""WebSocket proxy — browser -> AWS nginx -> SSH tunnel -> PC -> nanocosmos (home IP)."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import re
import sys
from urllib.parse import parse_qs, urlparse

try:
    from websockets.asyncio.server import serve
except ImportError:
    from websockets.server import serve  # type: ignore

try:
    import websockets
except ImportError:
    print("pip install websockets", file=sys.stderr)
    raise


def _client_path(websocket) -> str:
    path = getattr(websocket, "path", None)
    if path:
        return path
    req = getattr(websocket, "request", None)
    if req is not None:
        return getattr(req, "path", "/") or "/"
    return "/"


def _decode_target(raw: str) -> str:
    raw = (raw or "").strip()
    if not raw:
        raise ValueError("missing target")
    try:
        url = base64.b64decode(raw).decode("utf-8", errors="strict")
    except Exception:
        pad = "=" * (-len(raw) % 4)
        url = base64.urlsafe_b64decode(raw + pad).decode("utf-8", errors="replace")
    url = url.strip()
    if not url.startswith(("ws://", "wss://")):
        raise ValueError("invalid ws target")
    host = urlparse(url).hostname or ""
    if "nanocosmos.de" not in host and "livestream" not in host:
        raise ValueError(f"host not allowed: {host}")
    return url


def _origin_for_target(target_url: str) -> tuple[str, str]:
    """JWT domain must match Origin/Referer or Nanocosmos closes with 4903."""
    default = os.environ.get("NANO_WS_ORIGIN", "https://allpanelexch9.co")
    try:
        q = parse_qs(urlparse(target_url).query)
        jwt = (q.get("jwtoken") or [""])[0]
        if not jwt or jwt.count(".") < 2:
            return default, default.rstrip("/") + "/"
        payload = jwt.split(".")[1]
        pad = "=" * (-len(payload) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload + pad))
        domain = str(claims.get("domain") or "").strip().lower()
        if domain and re.match(r"^[a-z0-9.-]+\.[a-z]{2,}$", domain):
            origin = f"https://{domain}"
            return origin, origin + "/"
    except Exception as exc:
        print(f"[nano-ws] jwt origin parse: {exc}", flush=True)
    return default, default.rstrip("/") + "/"


async def _relay(client, upstream):
    async def client_to_upstream():
        async for msg in client:
            await upstream.send(msg)

    async def upstream_to_client():
        async for msg in upstream:
            await client.send(msg)

    done, pending = await asyncio.wait(
        [asyncio.create_task(client_to_upstream()), asyncio.create_task(upstream_to_client())],
        return_when=asyncio.FIRST_COMPLETED,
    )
    for task in pending:
        task.cancel()


async def handler(websocket):
    path = _client_path(websocket)
    qs = parse_qs(urlparse(path).query)
    target_raw = (qs.get("target") or [""])[0]
    try:
        target = _decode_target(target_raw)
    except Exception as exc:
        print(f"[nano-ws] bad target path={path[:120]}: {exc}", flush=True)
        await websocket.close(1008, str(exc))
        return
    origin, referer = _origin_for_target(target)
    headers = {
        "Origin": origin,
        "Referer": referer,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124",
    }
    try:
        connect_kw: dict = {
            "max_size": 2**22,
            "ping_interval": 20,
            "ping_timeout": 20,
            "open_timeout": 25,
        }
        try:
            connect_kw["additional_headers"] = headers
        except TypeError:
            connect_kw["extra_headers"] = headers
        async with websockets.connect(target, **connect_kw) as upstream:
            print(f"[nano-ws] relay OK origin={origin} -> {target[:90]}...", flush=True)
            await _relay(websocket, upstream)
    except Exception as exc:
        print(f"[nano-ws] upstream fail {target[:90]}: {exc}", flush=True)
        try:
            await websocket.close(1011, "upstream failed")
        except Exception:
            pass


async def main() -> None:
    host = os.environ.get("NANO_WS_BIND", "127.0.0.1")
    port = int(os.environ.get("NANO_WS_PORT", "8791"))
    print(f"[nano-ws] listening ws://{host}:{port}/stream", flush=True)
    async with serve(handler, host, port, max_size=2**22):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
