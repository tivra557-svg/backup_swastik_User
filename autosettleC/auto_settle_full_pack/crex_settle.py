#!/usr/bin/env python3
"""
CREX / goscorer cricket MATCH_ODDS backup (Crown-style).

Public endpoints (crex.com):
  GET https://api.goscorer.com/api/v3/getLiveMatches
  GET https://api.goscorer.com/api/v3/getSV3?key={matchKey}

Env:
  CREX_SETTLE=0|1          — apply DB settle (default 1)
  CREX_PHP_BASE=https://api.goscorer.com/api/v3
  CREX_SETTLE_INTERVAL_SEC=120
  CREX_MIN_NAME_SCORE=8
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

ROOT = Path(__file__).resolve().parent
AUDIT = ROOT / "data" / "crex_settle_audit"

_STOP = frozenset(
    {
        "the",
        "and",
        "vs",
        "v",
        "match",
        "won",
        "by",
        "runs",
        "wickets",
        "wicket",
        "overs",
        "t20",
        "odi",
        "test",
        "women",
        "men",
        "xi",
    }
)

_LIVE_CACHE: dict[str, Any] = {"at": 0.0, "data": None}
_SV3_CACHE: dict[str, dict[str, Any]] = {}
_LAST_TICK = 0.0


def _enabled() -> bool:
    return os.environ.get("CREX_SETTLE", "1").strip().lower() not in (
        "0",
        "false",
        "no",
        "off",
    )


def _base() -> str:
    return (
        os.environ.get("CREX_PHP_BASE") or "https://api.goscorer.com/api/v3"
    ).rstrip("/")


def _min_score() -> int:
    try:
        return int(os.environ.get("CREX_MIN_NAME_SCORE", "8") or 8)
    except ValueError:
        return 8


def _gap() -> float:
    try:
        return float(os.environ.get("CREX_SETTLE_INTERVAL_SEC", "120") or 120)
    except ValueError:
        return 120.0


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


def _norm(s: str) -> str:
    t = str(s or "").lower()
    t = re.sub(r"[^a-z0-9]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def _tokens(s: str) -> set[str]:
    return {t for t in _norm(s).split() if len(t) >= 3 and t not in _STOP}


def _get_json(url: str, *, timeout: float = 12.0) -> Any:
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "Mozilla/5.0 WinjetCrexSettle/1.0",
            "Origin": "https://crex.com",
            "Referer": "https://crex.com/",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", "replace"))


def fetch_live_matches(*, force: bool = False) -> dict[str, Any]:
    now = time.time()
    if (
        not force
        and isinstance(_LIVE_CACHE.get("data"), dict)
        and now - float(_LIVE_CACHE["at"]) < 15
    ):
        return _LIVE_CACHE["data"]  # type: ignore[return-value]
    data = _get_json(f"{_base()}/getLiveMatches")
    if isinstance(data, dict):
        _LIVE_CACHE["data"] = data
        _LIVE_CACHE["at"] = now
        return data
    return {}


def fetch_sv3(match_key: str, *, force: bool = False) -> Optional[dict[str, Any]]:
    key = str(match_key or "").strip()
    if not key:
        return None
    hit = _SV3_CACHE.get(key)
    if not force and hit and time.time() - float(hit["at"]) < 12:
        return hit.get("data")  # type: ignore[return-value]
    data = _get_json(f"{_base()}/getSV3?key={urllib.parse.quote(key)}")
    if isinstance(data, dict):
        _SV3_CACHE[key] = {"at": time.time(), "data": data}
        if len(_SV3_CACHE) > 400:
            cutoff = time.time() - 120
            for k in list(_SV3_CACHE):
                if float(_SV3_CACHE[k]["at"]) < cutoff:
                    _SV3_CACHE.pop(k, None)
        return data
    return None


def name_score(hints: list[str], names: list[str]) -> int:
    hint_toks: set[str] = set()
    for h in hints:
        hint_toks |= _tokens(h)
    if not hint_toks:
        return 0
    score = 0
    for name in names:
        nt = _norm(name)
        if not nt:
            continue
        for t in nt.split():
            if t in hint_toks:
                score += 3 if len(t) >= 5 else 2
        for h in hints:
            hn = _norm(h)
            if len(hn) >= 4 and (hn in nt or nt in hn):
                score += 4
    return score


def extract_winner(
    sv3: Optional[dict[str, Any]], live_row: Optional[dict[str, Any]] = None
) -> dict[str, Any]:
    res = str(
        (sv3 or {}).get("B") or (live_row or {}).get("res") or ""
    ).replace("🏆", "").strip()
    speech = (sv3 or {}).get("speech_names") or {}
    if not isinstance(speech, dict):
        speech = {}

    if re.search(
        r"no\s*result|abandoned|washed\s*out|match\s*tied|^tied\b", res, re.I
    ):
        return {
            "finished": True,
            "void": True,
            "winner": None,
            "result_text": res,
            "team_names": list(speech.values()),
        }

    won = re.match(r"^(.+?)\s+won\b", res, re.I)
    winner = won.group(1).strip() if won else None
    finished = bool(winner) or bool((live_row or {}).get("finishTime")) or (
        int((live_row or {}).get("n1") or 0) == 1 and bool(res)
    )
    return {
        "finished": finished,
        "void": False,
        "winner": winner,
        "result_text": res,
        "team_names": [str(v) for v in speech.values() if v],
    }


def _parse_event_teams(event_name: str) -> tuple[str, str]:
    text = str(event_name or "").strip()
    for sep in (" v ", " vs ", " VS ", " V ", " - "):
        if sep in text:
            a, b = text.split(sep, 1)
            return a.strip(), b.strip()
    return text, ""



def _event_wants_women(hints: list[str], event_name: str = "") -> bool:
    blob = (" ".join(hints) + " " + (event_name or "")).lower()
    if re.search(r"\bwomen\b|\bwoman\b", blob):
        return True
    # Trailing W on team tokens: "MI London W", "Trent Rockets W"
    return any(re.search(r"\bw\b", h.strip().lower()) or h.strip().lower().endswith(" w") for h in hints)


def _local_board_blocks_crex(bet: dict[str, Any]) -> bool:
    """True when on-disk board still looks not-finished (OPEN / toss still up)."""
    gmid = str(bet.get("gmid") or "").strip()
    etid = str(bet.get("etid") or "4").strip() or "4"
    if not gmid:
        return False
    paths = [
        Path("data/sport_markets") / etid / f"{gmid}.json",
        Path("data/sport_markets") / f"{gmid}.json",
    ]
    for pth in paths:
        if not pth.is_file():
            continue
        try:
            outer = json.loads(pth.read_text(encoding="utf-8", errors="ignore"))
        except Exception:
            continue
        data = outer.get("data") if isinstance(outer, dict) else outer
        if not isinstance(data, list):
            continue
        openish = 0
        tossish = 0
        winner_rem = False
        for m in data:
            if not isinstance(m, dict):
                continue
            st = str(m.get("status") or "").upper()
            mname = str(m.get("mname") or "").lower()
            rem = str(m.get("rem") or "")
            if rem.strip().upper().startswith("WINNER") or " won the " in rem.lower():
                winner_rem = True
            if st in ("OPEN", "ACTIVE"):
                openish += 1
            for sec in m.get("section") or []:
                if not isinstance(sec, dict):
                    continue
                nat = str(sec.get("nat") or "").lower()
                gst = str(sec.get("gstatus") or "").upper()
                if "toss" in nat and gst in ("", "ACTIVE", "OPEN"):
                    tossish += 1
                if gst in ("ACTIVE", "OPEN") and ("match_odds" in mname or mname == "bookmaker"):
                    openish += 1
        if winner_rem:
            return False
        if tossish > 0 or openish >= 1:
            return True
    return False


def find_match_for_bet(bet: dict[str, Any]) -> Optional[dict[str, Any]]:
    # NEVER-AGAIN: if local board still open / toss live, do not even propose a Crex winner.
    try:
        if _local_board_blocks_crex(bet):
            return None
    except Exception:
        pass
    home, away = _parse_event_teams(str(bet.get("event_name") or ""))
    hints = [home, away, str(bet.get("nat") or "")]
    hints = [h for h in hints if h]
    if len(hints) < 2:
        return None
    try:
        live = fetch_live_matches()
    except Exception as exc:
        print(f"[crex-settle] live: {exc}", flush=True)
        return None
    if not isinstance(live, dict):
        return None

    ranked: list[tuple[int, str, dict[str, Any]]] = []
    want_women = _event_wants_women(hints, str(bet.get("event_name") or ""))
    for key, row in live.items():
        if not isinstance(row, dict):
            continue
        names = [str(row.get("res") or ""), str(row.get("fo") or "")]
        sc = name_score(hints, names)
        blob = " ".join(names).lower()
        has_women = bool(re.search(r"\bwomen\b|\bwoman\b", blob))
        # Avoid mapping unfinished/open W fixtures onto unrelated finished rows without Women token.
        if want_women and not has_women and sc < _min_score() + 6:
            continue
        if (not want_women) and has_women and sc < _min_score() + 6:
            continue
        if sc >= _min_score() and (row.get("finishTime") or int(row.get("n1") or 0) == 1):
            sc += 1
        if sc > 0:
            ranked.append((sc, str(key), row))
    ranked.sort(key=lambda x: x[0], reverse=True)

    # Enrich weak live rows via SV3 speech_names
    if not ranked or ranked[0][0] < _min_score():
        for key, row in list(live.items())[:80]:
            if not isinstance(row, dict):
                continue
            try:
                sv3 = fetch_sv3(str(key))
            except Exception:
                continue
            if not sv3:
                continue
            speech = sv3.get("speech_names") or {}
            names = [str(v) for v in (speech.values() if isinstance(speech, dict) else [])]
            names.append(str(sv3.get("B") or row.get("res") or ""))
            sc = name_score(hints, names)
            if sc >= _min_score():
                ranked.append((sc, str(key), row))
        ranked.sort(key=lambda x: x[0], reverse=True)

    if not ranked or ranked[0][0] < _min_score():
        return None
    best_sc, key, row = ranked[0]
    if len(ranked) >= 2 and ranked[1][0] >= best_sc - 1 and best_sc < _min_score() + 4:
        return None  # ambiguous
    try:
        sv3 = fetch_sv3(key)
    except Exception as exc:
        print(f"[crex-settle] sv3 {key}: {exc}", flush=True)
        sv3 = None
    if isinstance(sv3, dict):
        speech = sv3.get("speech_names") or {}
        speech_names = [str(v) for v in (speech.values() if isinstance(speech, dict) else [])]
        speech_names.append(str(sv3.get("B") or row.get("res") or ""))
        sc2 = name_score(hints, speech_names)
        if sc2 > best_sc:
            best_sc = sc2
        home, away = _parse_event_teams(str(bet.get("event_name") or ""))
        if home and away:
            pool = speech_names + [str(row.get("res") or "")]
            hs = name_score([home], pool)
            aws = name_score([away], pool)
            if min(hs, aws) < 4:
                print(
                    f"[crex-settle] reject weak side map key={key} hs={hs} as={aws} event={bet.get('event_name')!r}",
                    flush=True,
                )
                return None
            # NEVER-AGAIN: trailing W / Women on event must appear on matched speech/result blob.
            if _event_wants_women(hints, str(bet.get("event_name") or "")):
                blob = " ".join(pool).lower()
                if not re.search(r"\bwomen\b|\bwoman\b", blob):
                    print(
                        f"[crex-settle] reject missing women token key={key} event={bet.get('event_name')!r}",
                        flush=True,
                    )
                    return None
    info = extract_winner(sv3, row)
    info.update({"key": key, "score": best_sc, "live": row, "sv3": sv3})
    return info


def load_pending_cricket_mo() -> list[dict[str, Any]]:
    try:
        from db import get_conn
        import psycopg2.extras
    except Exception as exc:
        print(f"[crex-settle] db: {exc}", flush=True)
        return []
    rows: list[dict[str, Any]] = []
    try:
        with get_conn() as conn:
            cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
            cur.execute(
                """
                SELECT id, user_id, gmid, etid, mid, sid, market_type, mname, nat,
                       oname, otype, odds, stake, liability, profit, status,
                       event_name, placed_at
                FROM bets
                WHERE status IN ('pending', 'matched')
                  AND etid = 4
                  AND event_name ~* ' v | vs | - '
                  AND (
                    upper(COALESCE(mname, '')) = 'MATCH_ODDS'
                    OR lower(COALESCE(mname, '')) = 'bookmaker'
                  )
                ORDER BY id ASC
                LIMIT 200
                """
            )
            for r in cur.fetchall():
                d = dict(r)
                for k, v in list(d.items()):
                    if hasattr(v, "isoformat"):
                        d[k] = v.isoformat()
                rows.append(d)
    except Exception as exc:
        print(f"[crex-settle] pending: {exc}", flush=True)
    return rows


def grade_mo(bet: dict[str, Any], crex: dict[str, Any]) -> dict[str, Any]:
    if crex.get("void"):
        return {"ok": True, "would_status": "cancelled", "reason": "crex_void"}
    if not crex.get("finished") or not crex.get("winner"):
        return {"ok": False, "reason": "crex_not_finished"}
    selection = str(bet.get("nat") or "").strip()
    otype = str(bet.get("otype") or "back").lower()
    winner = str(crex.get("winner") or "").strip()
    # Map selection to home/away from event
    home, away = _parse_event_teams(str(bet.get("event_name") or ""))
    sh = name_score([selection], [home]) if home else 0
    sa = name_score([selection], [away]) if away else 0
    if max(sh, sa) < 4:
        # direct vs winner text
        if name_score([selection], [winner]) < 4:
            return {"ok": False, "reason": f"selection_unmapped:{selection!r}"}
        won_sel = name_score([selection], [winner]) >= 4
    else:
        picked_home = sh >= sa
        wh = name_score([winner], [home])
        wa = name_score([winner], [away])
        if max(wh, wa) < 4:
            return {"ok": False, "reason": f"winner_unmapped:{winner!r}"}
        winner_home = wh >= wa
        won_sel = picked_home == winner_home
    bet_won = (not won_sel) if otype == "lay" else won_sel
    return {
        "ok": True,
        "would_status": "won" if bet_won else "lost",
        "winner": winner,
        "result_text": crex.get("result_text"),
        "crex_key": crex.get("key"),
        "name_score": crex.get("score"),
    }


def _audit(event: str, **extra: Any) -> None:
    try:
        AUDIT.mkdir(parents=True, exist_ok=True)
        path = AUDIT / f"{datetime.now(timezone.utc).strftime('%Y%m%d')}.jsonl"
        with path.open("a", encoding="utf-8") as f:
            f.write(
                json.dumps({"ts": _utc(), "event": event, **extra}, ensure_ascii=False)
                + "\n"
            )
    except Exception:
        pass


def run_once(*, apply: bool = False) -> dict[str, Any]:
    do_apply = bool(apply) and _enabled()
    bets = load_pending_cricket_mo()
    results: list[dict[str, Any]] = []
    applied = 0
    for bet in bets:
        row: dict[str, Any] = {
            "bet_id": bet.get("id"),
            "event_name": bet.get("event_name"),
            "nat": bet.get("nat"),
            "mname": bet.get("mname"),
        }
        # Skip if local market still truly live
        try:
            from flashscore_settle import _snapshot_market_is_open

            if _snapshot_market_is_open(bet):
                row["action"] = "wait"
                row["reason"] = "market_still_open"
                results.append(row)
                continue
        except Exception:
            pass
        try:
            if _local_board_blocks_crex(bet):
                row["action"] = "wait"
                row["reason"] = "local_board_open"
                results.append(row)
                continue
        except Exception as exc:
            print(f"[crex-settle] local_board: {exc}", flush=True)
        try:
            crex = find_match_for_bet(bet)
        except Exception as exc:
            row["action"] = "wait"
            row["reason"] = f"crex_error:{exc}"
            results.append(row)
            continue
        if not crex:
            row["action"] = "wait"
            row["reason"] = "no_crex_match"
            results.append(row)
            continue
        grade = grade_mo(bet, crex)
        row["crex"] = {
            "key": crex.get("key"),
            "winner": crex.get("winner"),
            "result_text": crex.get("result_text"),
            "score": crex.get("score"),
            "finished": crex.get("finished"),
            "void": crex.get("void"),
        }
        if not grade.get("ok"):
            row["action"] = "wait" if grade.get("reason") == "crex_not_finished" else "skip"
            row["reason"] = grade.get("reason")
            results.append(row)
            continue
        row["would_status"] = grade.get("would_status")
        row["grade"] = grade
        if do_apply:
            try:
                from flashscore_settle import apply_bet_settle

                ok = apply_bet_settle(bet, str(grade.get("would_status")))
            except Exception as exc:
                ok = False
                row["reason"] = f"apply_err:{exc}"
            if ok:
                row["action"] = "settled"
                applied += 1
            else:
                row["action"] = "apply_failed"
        else:
            row["action"] = "would_settle"
        results.append(row)

    summary = {
        "pending": len(bets),
        "settled": sum(1 for r in results if r.get("action") == "settled"),
        "would_settle": sum(1 for r in results if r.get("action") == "would_settle"),
        "wait": sum(1 for r in results if r.get("action") == "wait"),
        "skip": sum(1 for r in results if r.get("action") == "skip"),
        "applied": applied,
        "apply_enabled": do_apply,
    }
    _audit("tick", summary=summary)
    if applied:
        print(f"[crex-settle] applied={applied} cricket MO/BM", flush=True)
    return {"ok": True, "summary": summary, "results": results, "scraped_at": _utc()}


def poll_crex_settlement_once() -> int:
    global _LAST_TICK
    now = time.time()
    if now - _LAST_TICK < max(60.0, _gap()):
        return 0
    _LAST_TICK = now
    if not load_pending_cricket_mo():
        return 0
    report = run_once(apply=_enabled())
    return int(report.get("summary", {}).get("settled") or 0)


if __name__ == "__main__":
    print(json.dumps(run_once(apply=False), indent=2, default=str)[:4000])
