"""
Virtual sports autosettle (game-details scoreboard / dimclscore).

Scope (STRICT):
  - Only events with competition/cname containing "Virtual"
    OR event_name containing "Virtual"
    OR known Virtual Cricket League cid
  - Does NOT change Flashscore / Crex / regular L2 scorecard paths

Settles:
  - Match odds / bookmaker from spnmessage winner
  - Fancy "N over run TEAM" (cumulative at end of over N) via over latches
  - Fancy "Only N over run TEAM" (runs in that over only) via over latches
  - Fancy "1 to N balls run" via ball latches
  - Fancy rem declare from sport_markets board when present
"""
from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

ROOT = Path(__file__).resolve().parent
LATCH_DIR = ROOT / "data" / "virtual_settle" / "latches"
AUDIT_DIR = ROOT / "data" / "virtual_settle" / "audit"
MARKETS_DIR = ROOT / "data" / "sport_markets"

# Virtual Cricket League cid seen on production boards
_VIRTUAL_CIDS = {8590658}

_LAST = 0.0
APPLY = os.environ.get("VIRTUAL_SETTLE_APPLY", "").strip().lower() in (
    "1",
    "true",
    "yes",
) or os.environ.get("AUTO_SETTLE_APPLY", "1").strip().lower() in ("1", "true", "yes")


def _enabled() -> bool:
    return os.environ.get("VIRTUAL_SETTLE", "1").strip().lower() not in (
        "0",
        "false",
        "no",
    )


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


def _audit(gmid: str, event: str, **extra: Any) -> None:
    try:
        AUDIT_DIR.mkdir(parents=True, exist_ok=True)
        fp = AUDIT_DIR / f"{datetime.now(timezone.utc).strftime('%Y%m%d')}.jsonl"
        row = {"ts": _utc(), "gmid": str(gmid), "event": event, **extra}
        with fp.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False, default=str) + "\n")
    except Exception:
        pass


def _parse_score(s: str) -> dict[str, Any]:
    """'124-3 (9.0)' → runs/wickets/overs/balls."""
    text = str(s or "").strip()
    out = {"runs": None, "wickets": None, "overs": None, "balls": None, "raw": text}
    if not text:
        return out
    m = re.match(
        r"(\d+)\s*-\s*(\d+)\s*(?:\(([\d.]+)\))?",
        text.replace(",", ""),
    )
    if not m:
        return out
    out["runs"] = int(m.group(1))
    out["wickets"] = int(m.group(2))
    if m.group(3):
        ov = float(m.group(3))
        out["overs"] = ov
        whole = int(ov)
        tenths = int(round((ov - whole) * 10))
        if tenths > 5:
            tenths = 5
        out["balls"] = whole * 6 + tenths
    return out


def _market_meta(etid: Any, gmid: str) -> dict[str, Any]:
    """Read cname/ename/cid from settle disk board if present."""
    gmid = str(gmid or "").strip()
    et = str(int(etid or 4))
    fp = MARKETS_DIR / et / f"{gmid}.json"
    if not fp.is_file():
        # try other etids
        for e in ("4", "1", "2", "5", "8"):
            alt = MARKETS_DIR / e / f"{gmid}.json"
            if alt.is_file():
                fp = alt
                break
    if not fp.is_file():
        return {}
    try:
        raw = json.loads(fp.read_text(encoding="utf-8"))
        data = raw.get("data") if isinstance(raw, dict) else raw
        rows = data if isinstance(data, list) else [data]
        for m in rows:
            if not isinstance(m, dict):
                continue
            return {
                "cname": str(m.get("cname") or ""),
                "ename": str(m.get("ename") or ""),
                "cid": int(m.get("cid") or 0) or None,
                "etid": int(m.get("etid") or etid or 0) or None,
                "markets": rows,
            }
    except Exception:
        return {}
    return {}


def is_virtual_event(
    *,
    etid: Any = None,
    gmid: str = "",
    event_name: str = "",
    meta: Optional[dict[str, Any]] = None,
) -> bool:
    """True only for Virtual competition / Virtual-named events."""
    en = str(event_name or "").strip()
    if re.search(r"\bvirtual\b", en, re.I):
        return True
    meta = meta if isinstance(meta, dict) else _market_meta(etid, gmid)
    cname = str(meta.get("cname") or "")
    if re.search(r"\bvirtual\b", cname, re.I):
        return True
    cid = meta.get("cid")
    try:
        if cid is not None and int(cid) in _VIRTUAL_CIDS:
            return True
    except Exception:
        pass
    # T10 + team codes ending V on dimcl is strong but only when board says Virtual
    # (already covered by cname). Do not treat every T10 as virtual.
    return False


def _latch_path(gmid: str) -> Path:
    LATCH_DIR.mkdir(parents=True, exist_ok=True)
    return LATCH_DIR / f"{gmid}.json"


def _load_latch(gmid: str) -> dict[str, Any]:
    fp = _latch_path(gmid)
    if not fp.is_file():
        return {
            "gmid": str(gmid),
            "sides": {},
            "prev": {},
            "updated_at": None,
        }
    try:
        data = json.loads(fp.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("sides", {})
            data.setdefault("prev", {})
            return data
    except Exception:
        pass
    return {"gmid": str(gmid), "sides": {}, "prev": {}, "updated_at": None}


def _save_latch(gmid: str, doc: dict[str, Any]) -> None:
    doc = dict(doc)
    doc["gmid"] = str(gmid)
    doc["updated_at"] = _utc()
    fp = _latch_path(gmid)
    fp.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")


def _active_side(sc: dict[str, Any]) -> Optional[dict[str, Any]]:
    n1 = str(sc.get("spnnation1") or "").strip()
    n2 = str(sc.get("spnnation2") or "").strip()
    a1 = str(sc.get("activenation1") or "").strip() in ("1", "true", "True")
    a2 = str(sc.get("activenation2") or "").strip() in ("1", "true", "True")
    s1 = _parse_score(str(sc.get("score1") or ""))
    s2 = _parse_score(str(sc.get("score2") or ""))
    if a1 and n1 and s1.get("runs") is not None:
        return {"nation": n1, "side": "1", **s1}
    if a2 and n2 and s2.get("runs") is not None:
        return {"nation": n2, "side": "2", **s2}
    # fallback: whoever has overs progressing / non-empty
    if n2 and s2.get("balls"):
        return {"nation": n2, "side": "2", **s2}
    if n1 and s1.get("runs") is not None:
        return {"nation": n1, "side": "1", **s1}
    return None


def update_latches(gmid: str, sc: dict[str, Any]) -> dict[str, Any]:
    """Latch cumulative runs at completed over/ball marks per batting side."""
    doc = _load_latch(gmid)
    sides = doc.setdefault("sides", {})

    # Snapshot both score lines: when an innings sits on a whole over (N.0),
    # latch that over's cumulative total (safe — equals innings runs at N).
    for nation, score_raw in (
        (str(sc.get("spnnation1") or "").strip(), str(sc.get("score1") or "")),
        (str(sc.get("spnnation2") or "").strip(), str(sc.get("score2") or "")),
    ):
        if not nation:
            continue
        parsed = _parse_score(score_raw)
        if parsed.get("runs") is None or parsed.get("overs") is None:
            continue
        ov = float(parsed["overs"])
        if abs(ov - int(ov)) > 1e-9 or ov <= 0:
            continue
        side_key = nation.upper()
        side = sides.setdefault(
            side_key, {"overs": {}, "balls": {}, "nation": nation}
        )
        key = str(int(ov))
        if key not in side["overs"]:
            side["overs"][key] = int(parsed["runs"])
        balls_key = str(int(ov) * 6)
        if balls_key not in side["balls"]:
            side["balls"][balls_key] = int(parsed["runs"])

    state = _active_side(sc)
    if not state or state.get("runs") is None:
        doc["last_sc"] = {
            "spnmessage": sc.get("spnmessage"),
            "score1": sc.get("score1"),
            "score2": sc.get("score2"),
            "isfinished": sc.get("isfinished"),
        }
        _save_latch(gmid, doc)
        return doc

    nation = str(state["nation"])
    side_key = nation.upper()
    side = sides.setdefault(
        side_key,
        {"overs": {}, "balls": {}, "nation": nation},
    )
    prev = doc.get("prev") or {}
    same = str(prev.get("nation") or "").upper() == side_key
    prev_overs = float(prev.get("overs") or 0) if same else 0.0
    prev_balls = int(prev.get("balls") or 0) if same else 0
    runs = int(state["runs"])
    overs = float(state.get("overs") or 0)
    balls = int(state.get("balls") or 0)

    # Only latch marks we observe crossing — never backfill missed overs
    # with the current total (that would invent wrong session results).
    if same and prev:
        for n in range(1, int(overs) + 1):
            key = str(n)
            if key not in side["overs"] and prev_overs < float(n) <= overs + 1e-9:
                side["overs"][key] = runs
        for n in (
            5,
            10,
            15,
            20,
            25,
            30,
            35,
            40,
            45,
            50,
            55,
            60,
            *[x for x in range(6, balls + 1, 6)],
        ):
            key = str(n)
            if key not in side["balls"] and prev_balls < n <= balls:
                side["balls"][key] = runs
    elif not same:
        # New innings / first sight — seed prev only; wait for next tick to latch.
        pass

    doc["prev"] = {
        "nation": nation,
        "runs": runs,
        "overs": overs,
        "balls": balls,
        "wickets": state.get("wickets"),
    }
    doc["last_sc"] = {
        "spnnation1": sc.get("spnnation1"),
        "spnnation2": sc.get("spnnation2"),
        "score1": sc.get("score1"),
        "score2": sc.get("score2"),
        "spnmessage": sc.get("spnmessage"),
        "isfinished": sc.get("isfinished"),
        "balls": sc.get("balls"),
    }
    _save_latch(gmid, doc)
    return doc


def _winner_from_sc(sc: dict[str, Any]) -> tuple[Optional[str], bool]:
    msg = str(sc.get("spnmessage") or "").strip()
    finished = str(sc.get("isfinished") or "").strip() in ("1", "true", "True")
    if re.search(r"won the match|won by|match tied|match drawn", msg, re.I):
        finished = True
    winner = None
    m = re.match(r"^(.+?)\s+won\b", msg, re.I)
    if m:
        winner = m.group(1).strip()
    elif re.search(r"match tied|match drawn", msg, re.I):
        winner = "draw"
    return winner, finished


def _event_sides(event_name: str) -> tuple[str, str]:
    parts = re.split(r"\s+v(?:s)?\.?\s+", str(event_name or ""), maxsplit=1, flags=re.I)
    if len(parts) == 2:
        return parts[0].strip(), parts[1].strip()
    return "", ""


def _sel_is_winner(
    sel: str, winner: str, sc: dict[str, Any], event_name: str
) -> Optional[bool]:
    from auto_settle.graders import team_score, norm

    sel = str(sel or "").strip()
    winner = str(winner or "").strip()
    if not sel or not winner:
        return None
    if winner.lower() == "draw":
        return norm(sel) in ("draw", "x", "tie", "the draw")
    if team_score(sel, winner) >= 0.45:
        return True
    # code on scoreboard vs full name selection
    n1 = str(sc.get("spnnation1") or "")
    n2 = str(sc.get("spnnation2") or "")
    home, away = _event_sides(event_name)
    win_is_1 = team_score(winner, n1) >= 0.5 or winner.upper() == n1.upper()
    win_is_2 = team_score(winner, n2) >= 0.5 or winner.upper() == n2.upper()
    if win_is_1 and home and team_score(sel, home) >= 0.4:
        return True
    if win_is_2 and away and team_score(sel, away) >= 0.4:
        return True
    if win_is_1 and team_score(sel, n1) >= 0.5:
        return True
    if win_is_2 and team_score(sel, n2) >= 0.5:
        return True
    # selection contains code
    if n1 and n1.upper() in sel.upper() and win_is_1:
        return True
    if n2 and n2.upper() in sel.upper() and win_is_2:
        return True
    if win_is_1 or win_is_2:
        # mapped winner side but selection didn't match → lose
        if home or away or n1 or n2:
            return False
    return None


def _parse_fancy_nat(nat: str) -> Optional[dict[str, Any]]:
    """
    Parse virtual fancy selection names.
    Returns kind: only_over | over_run | balls_run
    """
    t = str(nat or "").strip()
    if not t:
        return None
    m = re.match(
        r"^(?:only\s+)?(\d+)\s+over\s+runs?\s+(.+?)(?:\s+adv)?$",
        t,
        re.I,
    )
    if m:
        only = bool(re.match(r"^only\s+", t, re.I))
        return {
            "kind": "only_over" if only else "over_run",
            "over": int(m.group(1)),
            "team": m.group(2).strip(),
        }
    m = re.match(
        r"^1\s+to\s+(\d+)\s+balls?\s+runs?\s+(.+?)(?:\s+adv)?$",
        t,
        re.I,
    )
    if m:
        return {
            "kind": "balls_run",
            "balls": int(m.group(1)),
            "team": m.group(2).strip(),
        }
    return None


def _side_latch(doc: dict[str, Any], team_hint: str) -> Optional[dict[str, Any]]:
    from auto_settle.graders import team_score

    sides = doc.get("sides") or {}
    best = None
    best_s = 0.0
    for key, side in sides.items():
        s = max(
            team_score(team_hint, key),
            team_score(team_hint, str(side.get("nation") or "")),
        )
        if s > best_s:
            best, best_s = side, s
    if best_s >= 0.4:
        return best
    # single side only
    if len(sides) == 1:
        return next(iter(sides.values()))
    return None


def _fancy_actual(doc: dict[str, Any], parsed: dict[str, Any]) -> Optional[float]:
    side = _side_latch(doc, str(parsed.get("team") or ""))
    if not side:
        return None
    if parsed["kind"] == "over_run":
        ov = str(int(parsed["over"]))
        if ov in (side.get("overs") or {}):
            return float(side["overs"][ov])
        return None
    if parsed["kind"] == "only_over":
        ov_n = int(parsed["over"])
        overs = side.get("overs") or {}
        if str(ov_n) not in overs:
            return None
        cur = float(overs[str(ov_n)])
        prev = float(overs.get(str(ov_n - 1), 0) or 0) if ov_n > 1 else 0.0
        return cur - prev
    if parsed["kind"] == "balls_run":
        b = str(int(parsed["balls"]))
        if b in (side.get("balls") or {}):
            return float(side["balls"][b])
        return None
    return None


def _grade_run_line(actual: float, line: float, otype: str) -> dict[str, Any]:
    """Indian fancy: back wins if actual >= line; lay wins if actual < line."""
    hits = float(actual) >= float(line)
    otype_l = (otype or "back").lower()
    bet_won = hits if otype_l == "back" else (not hits)
    return {
        "ok": True,
        "would_status": "won" if bet_won else "lost",
        "actual": float(actual),
        "line": float(line),
        "otype": otype_l,
    }


def _rem_from_markets(meta: dict[str, Any], mid: Any, nat: str) -> Optional[float]:
    markets = meta.get("markets") or []
    mid_s = str(mid or "")
    nat_l = str(nat or "").strip().lower()
    for m in markets:
        if not isinstance(m, dict):
            continue
        if mid_s and str(m.get("mid") or "") not in ("", mid_s):
            if str(m.get("mid") or "") != mid_s:
                continue
        rem = str(m.get("rem") or m.get("result") or "").strip()
        rem_num = None
        try:
            rem_num = float(re.sub(r"[^\d.]", "", rem) or 0) or None
        except Exception:
            rem_num = None
        status = str(m.get("status") or "").upper()
        if rem_num and rem_num > 0 and status in (
            "CLOSED",
            "SETTLED",
            "COMPLETED",
            "SUSPENDED",
        ):
            # section-level rem sometimes
            return rem_num
        for sec in m.get("section") or []:
            if not isinstance(sec, dict):
                continue
            if nat_l and str(sec.get("nat") or "").strip().lower() != nat_l:
                continue
            srem = str(sec.get("rem") or "").strip()
            try:
                n = float(re.sub(r"[^\d.]", "", srem) or 0)
            except Exception:
                n = 0
            if n > 0:
                return n
    return None


def grade_virtual_bet(
    bet: dict[str, Any],
    sc: dict[str, Any],
    latch: dict[str, Any],
    meta: dict[str, Any],
) -> dict[str, Any]:
    mtype = str(bet.get("market_type") or "").lower()
    mname = str(bet.get("mname") or "").strip()
    nat = str(bet.get("nat") or "").strip()
    otype = str(bet.get("otype") or "back").lower()
    event_name = str(bet.get("event_name") or meta.get("ename") or "")

    # Match odds / bookmaker
    if mtype in ("match", "match1", "bookmaker") or mname.upper() in (
        "MATCH_ODDS",
        "BOOKMAKER",
    ):
        winner, finished = _winner_from_sc(sc)
        if not finished or not winner:
            return {"ok": False, "reason": "mo_not_finished"}
        hit = _sel_is_winner(nat, winner, sc, event_name)
        if hit is None:
            return {"ok": False, "reason": f"mo_unmapped:{nat!r}->{winner!r}"}
        bet_won = hit if otype == "back" else (not hit)
        return {
            "ok": True,
            "kind": "match_odds",
            "would_status": "won" if bet_won else "lost",
            "winner": winner,
            "actual": None,
        }

    # Fancy / session / normal
    if mtype in (
        "fancy",
        "fancy1",
        "fancy2",
        "session",
        "normal",
        "line",
        "khado",
        "meter",
        "oddeven",
    ) or re.search(r"over run|balls run", nat, re.I):
        try:
            line = float(bet.get("odds") or 0)
        except Exception:
            line = 0.0
        if line <= 0:
            return {"ok": False, "reason": "fancy_no_line"}

        rem = _rem_from_markets(meta, bet.get("mid"), nat)
        parsed = _parse_fancy_nat(nat)
        # Over-run lines: never grade from market rem alone (premature CREX/board rem).
        # Prefer dimcl/over latch; rem only for non-over fancy.
        if parsed is not None:
            actual = _fancy_actual(latch, parsed)
            if actual is None:
                return {
                    "ok": False,
                    "reason": "fancy_latch_pending",
                    "parsed": parsed,
                }
            g = _grade_run_line(actual, line, otype)
            g["kind"] = parsed["kind"]
            g["via"] = "dimcl_latch"
            return g

        if rem is not None:
            g = _grade_run_line(rem, line, otype)
            g["kind"] = "fancy_rem"
            g["via"] = "market_rem"
            return g

        return {"ok": False, "reason": "fancy_unparsed"}

    return {"ok": False, "reason": "virtual_kind_unsupported"}


def _apply(bet: dict[str, Any], grade: dict[str, Any]) -> bool:
    import mern_adapters

    if not grade.get("ok"):
        return False
    status = grade.get("would_status")
    if status not in ("won", "lost", "cancelled"):
        return False
    bid = int(bet.get("id") or 0)
    profit = float(bet.get("profit") or 0)
    meta = {
        "via": "virtual_dimcl",
        "kind": grade.get("kind"),
        "actual": grade.get("actual"),
        "line": grade.get("line"),
        "winner": grade.get("winner"),
    }
    ok = mern_adapters.apply_bet_settle(bid, status, profit, meta=meta)
    if ok and grade.get("actual") is not None:
        try:
            with mern_adapters.get_conn() as conn:
                conn.execute(
                    """
                    UPDATE bets SET result_run = %s
                    WHERE id = %s AND result_run IS NULL
                    """,
                    (float(grade["actual"]), bid),
                )
        except Exception:
            pass
    return ok


def _pending_virtual_bets(limit: int = 400) -> list[dict[str, Any]]:
    import mern_adapters

    rows = mern_adapters.load_pending_bets(limit)
    out = []
    for b in rows:
        # skip racing etids — other worker
        etid = int(b.get("etid") or 0)
        if etid in (10, 65):
            continue
        meta = _market_meta(etid, str(b.get("gmid") or ""))
        if is_virtual_event(
            etid=etid,
            gmid=str(b.get("gmid") or ""),
            event_name=str(b.get("event_name") or ""),
            meta=meta,
        ):
            b = dict(b)
            b["_virtual_meta"] = meta
            out.append(b)
    return out


def poll_virtual_settle_once() -> int:
    """Grade+apply pending virtual sports bets from dimclscore. Returns applied count."""
    global _LAST, APPLY
    if not _enabled():
        return 0
    APPLY = os.environ.get("VIRTUAL_SETTLE_APPLY", "").strip().lower() in (
        "1",
        "true",
        "yes",
    ) or os.environ.get("AUTO_SETTLE_APPLY", "1").strip().lower() in (
        "1",
        "true",
        "yes",
    )
    interval = float(os.environ.get("VIRTUAL_SETTLE_INTERVAL_SEC", "6") or 6)
    now = time.time()
    if now - _LAST < interval and _LAST > 0:
        return 0
    _LAST = now

    from dimcl_scorecard import fetch_dimcl_scorecard

    pending = _pending_virtual_bets()
    if not pending:
        return 0

    by_gmid: dict[str, list[dict[str, Any]]] = {}
    for b in pending:
        by_gmid.setdefault(str(b.get("gmid") or ""), []).append(b)

    applied = 0
    for gmid, bets in by_gmid.items():
        if not gmid:
            continue
        sc = fetch_dimcl_scorecard(gmid)
        if not isinstance(sc, dict) or not sc:
            _audit(gmid, "no_scorecard", pending=len(bets))
            continue
        latch = update_latches(gmid, sc)
        meta = bets[0].get("_virtual_meta") or _market_meta(bets[0].get("etid"), gmid)
        for bet in bets:
            grade = grade_virtual_bet(bet, sc, latch, meta)
            _audit(
                gmid,
                "grade",
                bet_id=bet.get("id"),
                nat=bet.get("nat"),
                grade=grade,
            )
            if grade.get("ok") and APPLY:
                if _apply(bet, grade):
                    applied += 1
                    print(
                        f"[virtual-settle] bet={bet.get('id')} "
                        f"{grade.get('would_status')} nat={bet.get('nat')!r} "
                        f"via={grade.get('via') or grade.get('kind')}",
                        flush=True,
                    )
    if applied:
        print(f"[virtual-settle] applied={applied}", flush=True)
    return applied


def warm_virtual_latches(max_events: int = 4) -> int:
    """
    Latch live virtual boards even without pending bets so over-runs
    are captured before markets close. Cap per tick to keep latency low.
    """
    if not _enabled():
        return 0
    from dimcl_scorecard import fetch_dimcl_scorecard

    warmed = 0
    if not MARKETS_DIR.is_dir():
        return 0
    candidates: list[tuple[float, str]] = []
    for et_dir in MARKETS_DIR.iterdir():
        if not et_dir.is_dir():
            continue
        for fp in et_dir.glob("*.json"):
            try:
                raw = json.loads(fp.read_text(encoding="utf-8"))
                data = raw.get("data") if isinstance(raw, dict) else raw
                rows = data if isinstance(data, list) else [data]
                m0 = rows[0] if rows and isinstance(rows[0], dict) else {}
                cname = str(m0.get("cname") or "")
                if not re.search(r"\bvirtual\b", cname, re.I):
                    continue
                gmid = str(m0.get("gmid") or fp.stem)
                at = int(raw.get("at") or 0) if isinstance(raw, dict) else 0
                if at and time.time() * 1000 - at > 3 * 3600 * 1000:
                    continue
                # skip if latched very recently
                doc = _load_latch(gmid)
                updated = str(doc.get("updated_at") or "")
                if updated:
                    try:
                        ts = datetime.fromisoformat(updated.replace("Z", "+00:00")).timestamp()
                        if time.time() - ts < 8:
                            continue
                    except Exception:
                        pass
                candidates.append((float(at or 0), gmid))
            except Exception:
                continue
    candidates.sort(key=lambda x: x[0], reverse=True)
    for _, gmid in candidates[: max(1, int(max_events))]:
        try:
            sc = fetch_dimcl_scorecard(gmid)
            if isinstance(sc, dict) and sc:
                update_latches(gmid, sc)
                warmed += 1
        except Exception:
            continue
    return warmed
