#!/usr/bin/env python3
"""
Multi-source sports result resolver (permanent settle design).

Priority:
  1) upstream market CLOSED + winner / rem
  2) sport HTTP / disk scorecard (NOT WSS hot path)
  3) result seals + admin results
  4) stale-open → void remaining (no infinite pending)

WSS dimclscore is optional last-resort only when SETTLE_USE_WSS_SCORECARD=1.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

APP = Path(__file__).resolve().parent
AUDIT_DIR = APP / "data" / "sport_settle_audit"
STATE_DIR = APP / "data" / "sport_settle_state"
DEAD_DIR = APP / "data" / "sport_settle_deadletter"
SCORE_DISK = APP / "scrape2" / "output" / "sport" / "scorecard"
SCORE_DISK_ALT = (
    APP
    / "ADMIN NEW"
    / "admin-backend-extras-v2"
    / "scrape"
    / "output"
    / "sport"
    / "scorecard"
)

STALE_HOURS = float(os.environ.get("SETTLE_STALE_HOURS", "8") or 8)
MAX_ATTEMPTS = int(os.environ.get("SETTLE_MAX_ATTEMPTS", "40") or 40)
USE_WSS = os.environ.get("SETTLE_USE_WSS_SCORECARD", "0").strip().lower() in (
    "1",
    "true",
    "yes",
)
STALE_VOID_ALL = os.environ.get("SETTLE_STALE_VOID_ALL", "1").strip().lower() not in (
    "0",
    "false",
    "no",
)


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


def _num(v: Any) -> float:
    try:
        return float(v)
    except Exception:
        return 0.0


def _ensure_dirs() -> None:
    for d in (AUDIT_DIR, STATE_DIR, DEAD_DIR):
        d.mkdir(parents=True, exist_ok=True)


def _audit(gmid: str, event: str, **extra: Any) -> None:
    _ensure_dirs()
    gmid = str(gmid or "").strip() or "unknown"
    row = {"ts": _utc(), "gmid": gmid, "event": event, **extra}
    path = AUDIT_DIR / f"{gmid}.jsonl"
    try:
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False, default=str) + "\n")
    except Exception:
        pass


def _load_state(gmid: str) -> dict[str, Any]:
    _ensure_dirs()
    path = STATE_DIR / f"{gmid}.json"
    if not path.is_file():
        return {"gmid": gmid, "attempts": 0}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {"gmid": gmid, "attempts": 0}
    except Exception:
        return {"gmid": gmid, "attempts": 0}


def _save_state(gmid: str, state: dict[str, Any]) -> None:
    _ensure_dirs()
    state = dict(state)
    state["gmid"] = gmid
    state["updated_at"] = _utc()
    path = STATE_DIR / f"{gmid}.json"
    try:
        path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def _dead_letter(gmid: str, reason: str, **extra: Any) -> None:
    _ensure_dirs()
    path = DEAD_DIR / f"{gmid}.json"
    payload = {
        "gmid": gmid,
        "reason": reason,
        "at": _utc(),
        **extra,
    }
    try:
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass
    _audit(gmid, "dead_letter", reason=reason, **extra)


def _load_disk_scorecard(gmid: str, etid: Optional[int] = None) -> Optional[dict[str, Any]]:
    gmid = str(gmid or "").strip()
    if not gmid:
        return None
    candidates: list[Path] = []
    for root in (SCORE_DISK, SCORE_DISK_ALT):
        if etid:
            candidates.append(root / str(int(etid)) / f"{gmid}.json")
        candidates.append(root / f"{gmid}.json")
        try:
            if root.is_dir():
                for p in root.glob(f"*/{gmid}.json"):
                    candidates.append(p)
        except Exception:
            pass
    for path in candidates:
        if not path.is_file():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and data:
                # unwrap common scrape wrappers
                if isinstance(data.get("data"), dict):
                    return data["data"]
                return data
        except Exception:
            continue
    return None


def _http_relay_scorecard(event_id: str, provider_id: str = "") -> Optional[dict[str, Any]]:
    """Optional HTTP scorecard via home PC relay (wraps provider; not WSS from app)."""
    base = (
        os.environ.get("SCORECARD_HTTP_URL", "").strip().rstrip("/")
        or os.environ.get("SPORT_TV_RELAY_URL", "").strip().rstrip("/")
        or os.environ.get("DATA_RELAY_URL", "").strip().rstrip("/")
    )
    if not base:
        return None
    pid = provider_id or os.environ.get("SCORECARD_PROVIDER_ID", "").strip()
    qs = f"eventId={urllib.parse.quote(str(event_id))}"
    if pid:
        qs += f"&providerId={urllib.parse.quote(pid)}"
    url = f"{base}/scorecard?{qs}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "stonexch-settle/1.0"})
        with urllib.request.urlopen(req, timeout=8) as r:
            raw = r.read()
        data = json.loads(raw.decode("utf-8", "ignore"))
        if isinstance(data, dict):
            if isinstance(data.get("data"), dict):
                return data["data"]
            if data.get("spnnation1") or data.get("spnmessage") or data.get("score1"):
                return data
    except Exception:
        return None
    return None


# late import helper for urllib.parse
import urllib.parse  # noqa: E402


def _resolve_event_id_and_provider(
    gmid: str, etid: Optional[int]
) -> tuple[str, str]:
    """Map gmid → score provider event id (oldgmid) + providerId from gamedetail/info."""
    gmid = str(gmid or "").strip()
    event_id = gmid
    provider_id = os.environ.get("SCORECARD_PROVIDER_ID", "").strip()
    try:
        # Prefer saved gamedetail-ish snapshot fields if present on markets snap
        from local_bets import _load_game_markets_snapshot  # type: ignore

        markets = _load_game_markets_snapshot(gmid, etid)
        for m in markets or []:
            if not isinstance(m, dict):
                continue
            info = m.get("info") if isinstance(m.get("info"), dict) else {}
            old = str(info.get("oldgmid") or m.get("oldgmid") or "").strip()
            if old:
                event_id = old
            pid = str(info.get("providerId") or info.get("provider_id") or "").strip()
            if pid and not provider_id:
                provider_id = pid
            scard = info.get("scard")
            if scard is not None and int(_num(scard)) == 0:
                # Explicitly no scorecard for this event
                return event_id, provider_id or ""
            if old or pid:
                break
    except Exception:
        pass
    # Disk detail files
    for root in (
        APP / "scrape2" / "output" / "sport" / "matches",
        APP
        / "ADMIN NEW"
        / "admin-backend-extras-v2"
        / "scrape"
        / "output"
        / "sport"
        / "matches",
    ):
        paths = []
        if etid:
            paths.append(root / str(int(etid)) / f"{gmid}.json")
        paths.append(root / f"{gmid}.json")
        for path in paths:
            if not path.is_file():
                continue
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                info = None
                if isinstance(data, dict):
                    info = data.get("info") if isinstance(data.get("info"), dict) else None
                    if not info and isinstance(data.get("data"), dict):
                        info = data["data"].get("info")
                if isinstance(info, dict):
                    old = str(info.get("oldgmid") or "").strip()
                    if old:
                        event_id = old
                    pid = str(info.get("providerId") or info.get("provider_id") or "").strip()
                    if pid and not provider_id:
                        provider_id = pid
                    break
            except Exception:
                continue
    return event_id, provider_id


def fetch_scorecard_http_first(
    gmid: str, etid: Optional[int] = None
) -> tuple[Optional[dict[str, Any]], str]:
    """Secondary source: disk → HTTP relay → optional WSS. Returns (sc, source)."""
    disk = _load_disk_scorecard(gmid, etid)
    if disk:
        return disk, "http_disk"

    event_id, provider_id = _resolve_event_id_and_provider(gmid, etid)
    http_sc = _http_relay_scorecard(event_id, provider_id)
    if http_sc:
        return http_sc, "http_relay"

    if not USE_WSS:
        return None, "no_scorecard"

    # Last resort WSS (disabled by default for settle hot path)
    try:
        from local_bets import _fetch_live_scorecard  # type: ignore

        sc = _fetch_live_scorecard(gmid, force=False)
        if sc:
            return sc, "wss_optional"
    except Exception:
        pass
    return None, "no_scorecard"


def _pending_age_hours(gmid: str) -> Optional[float]:
    try:
        from db import get_conn
        import psycopg2.extras

        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT EXTRACT(EPOCH FROM (NOW() - MIN(placed_at))) / 3600.0
                FROM bets
                WHERE gmid = %s AND status IN ('pending', 'matched')
                """,
                (str(gmid),),
            )
            row = cur.fetchone()
            if row and row[0] is not None:
                return float(row[0])
    except Exception:
        return None
    return None


def _count_pending(gmid: str) -> int:
    try:
        from db import get_conn

        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT COUNT(*) FROM bets
                WHERE gmid = %s AND status IN ('pending', 'matched')
                """,
                (str(gmid),),
            )
            return int(cur.fetchone()[0] or 0)
    except Exception:
        return 0


def resolve_and_settle_gmid(gmid: str, etid: int = 0) -> dict[str, Any]:
    """
    Run full multi-source settle for one gmid.
    Returns summary dict with settled count and why_not_settled reasons.
    """
    # Import graders from local_bets (same process)
    import local_bets as lb  # type: ignore

    gmid = str(gmid or "").strip()
    etid_i = int(etid or 0)
    summary: dict[str, Any] = {
        "gmid": gmid,
        "etid": etid_i,
        "settled": 0,
        "sources": [],
        "why_not_settled": [],
    }
    if not gmid:
        summary["why_not_settled"].append("bad_gmid")
        return summary

    state = _load_state(gmid)
    state["attempts"] = int(state.get("attempts") or 0) + 1
    pending_before = _count_pending(gmid)
    if pending_before <= 0:
        state["last_reason"] = "already_settled"
        _save_state(gmid, state)
        summary["why_not_settled"].append("already_settled")
        return summary

    settled = 0
    feed_gone = False
    markets: list[dict[str, Any]] = []

    # --- Primary: upstream markets ---
    try:
        if etid_i:
            markets, feed_gone = lb._fetch_sport_markets_for_settle(gmid, etid_i)
        if not markets:
            markets = lb._load_game_markets_snapshot(gmid, etid_i or None) or []
        if markets:
            n = lb.process_gamedata_private(
                {"status": 200, "data": markets},
                etid=etid_i or None,
                gmid=gmid,
                fetch_scorecard=False,  # never WSS here
            )
            settled += int(n or 0)
            summary["sources"].append("upstream_markets")
            if feed_gone:
                summary["sources"].append("feed_gone")
                for market in markets:
                    if not isinstance(market, dict):
                        continue
                    if not lb._is_voidable_dead_inplay_market(market):
                        continue
                    mid = int(_num(market.get("mid")))
                    if mid:
                        settled += lb._settle_sports_market_bets(
                            gmid, mid, set(), void=True
                        )
                        summary["sources"].append(f"void_dead_inplay:{mid}")
        else:
            summary["why_not_settled"].append("no_markets")
    except Exception as exc:
        summary["why_not_settled"].append(f"upstream_err:{exc}")
        _audit(gmid, "upstream_error", error=str(exc))

    # Fancy rem from sections (still primary feed)
    try:
        for market in markets or []:
            if not isinstance(market, dict):
                continue
            if not lb._is_fancy_family_market(market):
                continue
            mid = int(_num(market.get("mid")))
            secs = market.get("section") or []
            if mid and secs:
                settled += int(lb.settle_fancy_from_section_rem(gmid, mid, secs) or 0)
    except Exception:
        pass

    # --- Secondary: HTTP/disk scorecard ---
    sc, sc_src = fetch_scorecard_http_first(gmid, etid_i or None)
    if sc:
        summary["sources"].append(sc_src)
        try:
            lb._record_fancy_over_runs(gmid, sc)
            settled += int(lb.settle_match_markets_from_scorecard(gmid, sc) or 0)
            settled += int(lb.settle_pending_fancy_from_score_cache(gmid) or 0)
        except Exception as exc:
            summary["why_not_settled"].append(f"scorecard_apply_err:{exc}")
    else:
        summary["why_not_settled"].append(sc_src or "no_scorecard")

    # --- Tertiary: seals + admin (always; wins even if feed OPEN leftovers) ---
    try:
        n = lb._apply_sport_result_seals(gmid, etid_i or None)
        if n:
            settled += n
            summary["sources"].append("seals")
    except Exception as exc:
        summary["why_not_settled"].append(f"seal_err:{exc}")
    try:
        n = lb._apply_admin_sport_result(gmid)
        if n:
            settled += n
            summary["sources"].append("admin_result")
    except Exception as exc:
        summary["why_not_settled"].append(f"admin_err:{exc}")

    pending_after = _count_pending(gmid)
    age_h = _pending_age_hours(gmid)

    # --- Quaternary: stale-open policy ---
    if pending_after > 0:
        reasons = []
        if not markets:
            reasons.append("no_markets")
        if feed_gone:
            reasons.append("feed_gone")
        if not sc:
            reasons.append("no_scorecard")
        if age_h is not None and age_h >= STALE_HOURS:
            reasons.append(f"stale_{age_h:.1f}h")
        summary["why_not_settled"].extend(reasons or ["OPEN_or_no_winner"])

        stale = age_h is not None and age_h >= STALE_HOURS
        exhausted = int(state.get("attempts") or 0) >= MAX_ATTEMPTS
        # Only void when feed is gone / markets missing — never void a still-live multi-day match.
        feed_dead = bool(feed_gone or not markets)
        if (stale or exhausted) and feed_dead:
            if STALE_VOID_ALL:
                try:
                    n = _void_all_pending_sports(gmid)
                    settled += n
                    summary["sources"].append("stale_void")
                    summary["why_not_settled"].append("stale_void_applied")
                    _audit(
                        gmid,
                        "stale_void",
                        age_h=age_h,
                        attempts=state.get("attempts"),
                        voided=n,
                    )
                except Exception as exc:
                    summary["why_not_settled"].append(f"stale_void_err:{exc}")
            _dead_letter(
                gmid,
                "stale_or_exhausted",
                age_h=age_h,
                attempts=state.get("attempts"),
                feed_gone=feed_gone,
                sources=summary["sources"],
            )

    state["last_reason"] = ",".join(summary["why_not_settled"][:6]) or "ok"
    state["last_sources"] = summary["sources"]
    state["pending_before"] = pending_before
    state["pending_after"] = _count_pending(gmid)
    _save_state(gmid, state)
    _audit(
        gmid,
        "resolve_tick",
        settled=settled,
        sources=summary["sources"],
        why=summary["why_not_settled"],
        pending_before=pending_before,
        pending_after=state["pending_after"],
        age_h=age_h,
        attempts=state.get("attempts"),
    )
    summary["settled"] = settled
    return summary


def _void_all_pending_sports(gmid: str) -> int:
    """Void/refund all remaining pending/matched sports bets for gmid."""
    import local_bets as lb  # type: ignore

    gmid = str(gmid or "").strip()
    if not gmid:
        return 0
    settled = 0
    try:
        from db import get_conn
        import psycopg2.extras

        sport_types = list(getattr(lb, "SPORT_MARKET_TYPES", set()) | {"fancy2", "meter"})
        with get_conn() as conn:
            cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
            cur.execute(
                """
                SELECT DISTINCT mid
                FROM bets
                WHERE gmid = %s AND status IN ('pending', 'matched')
                  AND lower(COALESCE(market_type::text, '')) = ANY(%s)
                """,
                (gmid, [t.lower() for t in sport_types]),
            )
            mids = [int(r["mid"]) for r in cur.fetchall() if r and r.get("mid")]
        for mid in mids:
            settled += lb._settle_sports_market_bets(gmid, mid, set(), void=True)
    except Exception as exc:
        _audit(gmid, "void_all_error", error=str(exc))
    return settled


def poll_multi_source_once() -> int:
    """Worker tick: every pending gmid through resolver (no WSS storm)."""
    import local_bets as lb  # type: ignore

    total = 0
    # Full-book L2 graders (fancy/football/TT) + L3 hooks inside
    try:
        from auto_settle.engine import poll_auto_settle_once

        total += int(poll_auto_settle_once() or 0)
    except Exception as _as_exc:
        print(f"[result-resolver] auto_settle: {_as_exc}", flush=True)
    seen: set[str] = set()
    events: list[tuple[str, int]] = []
    try:
        events.extend(lb._open_match_runner_events(limit=80))
    except Exception as exc:
        print(f"[result-resolver] open match: {exc}", flush=True)
    try:
        events.extend(lb._open_fancy_events(limit=40))
    except Exception as exc:
        print(f"[result-resolver] open fancy: {exc}", flush=True)

    for gmid, etid in events:
        gmid = str(gmid)
        if gmid in seen:
            continue
        seen.add(gmid)
        try:
            summary = resolve_and_settle_gmid(gmid, int(etid or 0))
            n = int(summary.get("settled") or 0)
            if n:
                total += n
                print(
                    f"[result-resolver] gmid={gmid} settled={n} "
                    f"sources={summary.get('sources')} why={summary.get('why_not_settled')}",
                    flush=True,
                )
        except Exception as exc:
            print(f"[result-resolver] gmid={gmid}: {exc}", flush=True)
            _audit(gmid, "tick_error", error=str(exc))
    return total
