#!/usr/bin/env python3
"""SoftAPI HTTP sidecar for Mama MERN (127.0.0.1 only).

Node front routes call this for SoftAPI lists / launch / notify / session-end.
"""

from __future__ import annotations

import json
import os
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlparse

# Ensure settle_sidecar imports resolve
_ROOT = os.path.dirname(os.path.abspath(__file__))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import softapi  # noqa: E402

HOST = os.environ.get("SOFTAPI_HTTP_HOST", "127.0.0.1")
PORT = int(os.environ.get("SOFTAPI_HTTP_PORT", "4972") or "4972")


def _json_body(handler: BaseHTTPRequestHandler) -> dict[str, Any]:
    length = int(handler.headers.get("Content-Length") or 0)
    if length <= 0:
        return {}
    raw = handler.rfile.read(length)
    if not raw:
        return {}
    try:
        data = json.loads(raw.decode("utf-8", errors="replace"))
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


def _send(handler: BaseHTTPRequestHandler, status: int, body: Any, *, plain: bool = False):
    if plain:
        raw = (body if isinstance(body, str) else str(body)).encode("utf-8")
        ctype = "text/plain; charset=utf-8"
    else:
        raw = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        ctype = "application/json; charset=utf-8"
    handler.send_response(status)
    handler.send_header("Content-Type", ctype)
    handler.send_header("Content-Length", str(len(raw)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(raw)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("[softapi-http] " + (fmt % args) + "\n")

    def do_OPTIONS(self):  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type,Authorization")
        self.end_headers()

    def do_GET(self):  # noqa: N802
        path = urlparse(self.path).path.rstrip("/") or "/"
        if path in ("/health", "/"):
            return _send(
                self,
                200,
                {
                    "ok": True,
                    "configured": softapi.configured(),
                    "currency": softapi.SOFTAPI_CURRENCY,
                },
            )
        if path == "/ggr":
            try:
                return _send(self, 200, {"ok": True, "wallet": softapi.fetch_ggr()})
            except Exception as exc:
                return _send(self, 500, {"ok": False, "msg": str(exc)})
        return _send(self, 404, {"ok": False, "msg": "not found"})

    def do_POST(self):  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        body = _json_body(self)

        try:
            if path == "/notify":
                # SoftAPI callback — always OK fast
                text, code = softapi.handle_notify(body)
                return _send(self, int(code or 200), text, plain=True)

            if path == "/session-end":
                uid = int(body.get("user_id") or body.get("uid") or 0)
                if not uid:
                    return _send(self, 400, {"success": False, "msg": "user_id required", "status": 400})
                folded = softapi.fold_softapi_session(uid)
                return _send(
                    self,
                    200,
                    {
                        "success": True,
                        "msg": "Success",
                        "status": 200,
                        "data": {"balance": folded},
                    },
                )

            if path == "/front":
                name = str(body.get("name") or "").strip()
                req = body.get("req") if isinstance(body.get("req"), dict) else {}
                meta = body.get("meta") if isinstance(body.get("meta"), dict) else {}
                inner = _dispatch_front(name, req, meta)
                if inner is None:
                    return _send(self, 200, {"__passthrough__": True})
                return _send(self, 200, inner)

            return _send(self, 404, {"success": False, "msg": "not found", "status": 404})
        except Exception as exc:
            traceback.print_exc()
            return _send(
                self,
                200,
                {"success": False, "msg": str(exc), "status": 400, "data": None},
            )


def _dispatch_front(name: str, req: dict[str, Any], meta: dict[str, Any]) -> dict[str, Any] | None:
    if not softapi.configured():
        return None

    if name in ("casino/alllist", "get_casino_list"):
        return softapi.alllist_payload()

    if name == "casino/providerlist":
        referer = str(meta.get("referer") or "").lower()
        surface = "slot"
        if "live-casino" in referer:
            surface = "live"
        req_surface = str(req.get("surface") or req.get("list") or "").strip().lower()
        if req_surface in ("slot", "slots", "slot-list"):
            surface = "slot"
        elif req_surface in ("live", "cs", "live-casino"):
            surface = "live"
        elif req_surface == "all":
            surface = "all"
        return softapi.providerlist_payload(surface=surface)

    if name == "casino/catlist":
        pid = req.get("pid")
        try:
            pid_i = int(pid)
        except (TypeError, ValueError):
            pid_i = None
        if pid_i in (4, 45, 52, 19):
            return None  # Own LC — passthrough
        referer = str(meta.get("referer") or "").lower()
        surface = "live" if "live-casino" in referer else "slot"
        return softapi.catlist_payload(pid, surface=surface)

    if name == "casino/slotlist":
        return softapi.slotlist_payload(req.get("cid"))

    if name == "casino/tablist":
        ctype = req.get("type") if req.get("type") is not None else req.get("ctype")
        if not softapi.is_softapi_live_ctype(ctype):
            return None
        return softapi.tablist_payload(ctype)

    if name in ("casino/tablelist", "get_casino_table_list"):
        cid_raw = req.get("cid")
        try:
            if cid_raw is not None and cid_raw != "" and int(cid_raw) == 4:
                return None
        except (TypeError, ValueError):
            pass
        gmid = req.get("gmid")
        if not softapi.is_softapi_tablelist_gmid(gmid):
            return None
        return softapi.tablelist_payload(gmid)

    if name == "casino/aviatorlist":
        return softapi.aviatorlist_payload()

    if name == "casino/launch":
        if not softapi.is_softapi_launch(req):
            return None
        user_id = int(meta.get("user_id") or 0)
        uname = str(meta.get("uname") or "")
        is_demo = bool(meta.get("is_demo"))
        if is_demo:
            return {
                "success": False,
                "msg": "Not available on Demo account. Please Login.",
                "status": 400,
                "data": None,
            }
        if not user_id:
            return {"success": False, "msg": "Please Login", "status": 401, "data": None}
        base = (
            os.environ.get("SOFTAPI_PUBLIC_BASE")
            or os.environ.get("PUBLIC_BASE_URL")
            or f"https://{(os.environ.get('SITE_DOMAIN') or 'swastikgoid.com').strip()}"
        ).rstrip("/")
        referer = str(meta.get("referer") or "").lower()
        if "live-casino" in referer:
            default_return = f"{base}/live-casino-list"
        elif "aviator-list" in referer:
            default_return = f"{base}/aviator-list"
        else:
            default_return = f"{base}/slot-list"
        return_url = (
            os.environ.get("SOFTAPI_RETURN_URL")
            or str(req.get("return") or req.get("returnUrl") or "")
            or default_return
        )
        callback_url = os.environ.get(
            "SOFTAPI_CALLBACK_URL", f"{base}/api/softapi/notify"
        )
        return softapi.launch_payload(
            user_id=user_id,
            req=req,
            return_url=return_url,
            callback_url=callback_url,
            uname=uname,
        )

    return None


def main() -> None:
    if not softapi.configured():
        print("[softapi-http] WARNING: SoftAPI not configured (token/secret)", flush=True)
    else:
        print(
            f"[softapi-http] configured currency={softapi.SOFTAPI_CURRENCY} "
            f"base={softapi.SOFTAPI_BASE}",
            flush=True,
        )
        try:
            softapi.ensure_cache()
            print("[softapi-http] cache warm ok", flush=True)
        except Exception as exc:
            print(f"[softapi-http] cache warm failed: {exc}", flush=True)
    httpd = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[softapi-http] listening on http://{HOST}:{PORT}", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
