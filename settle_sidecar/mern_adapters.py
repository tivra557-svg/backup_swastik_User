"""
MERN Postgres adapters for auto_settle engine / flashscore / crex.
Uses DATABASE_URL from env (same as Express). Prefer psycopg3, fall back to psycopg2.
"""
from __future__ import annotations

import json
import os
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

ROOT = Path(__file__).resolve().parent


def _dsn() -> str:
    return (
        os.environ.get("DATABASE_URL")
        or "postgresql://postgres:postgres@127.0.0.1:5432/winjet247"
    )


def _connect():
    try:
        import psycopg
        from psycopg.rows import dict_row

        return psycopg.connect(_dsn(), row_factory=dict_row), "psycopg3"
    except Exception:
        import psycopg2
        import psycopg2.extras

        conn = psycopg2.connect(_dsn())
        return conn, "psycopg2"


class _Conn:
    """Thin wrapper so callers can use with get_conn() as conn:"""

    def __init__(self):
        self._conn, self.kind = _connect()
        self._cur = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        try:
            if exc[0]:
                self._conn.rollback()
            else:
                self._conn.commit()
        finally:
            self._conn.close()

    def execute(self, sql, params=None):
        if self.kind == "psycopg3":
            return self._conn.execute(sql, params)
        import psycopg2.extras

        cur = self._conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(sql, params)
        return cur

    def commit(self):
        self._conn.commit()


def get_conn():
    return _Conn()


def load_pending_bets(limit: int = 400) -> list[dict]:
    # HR/GH settled by mama Node racing worker — do not double-touch here.
    with get_conn() as conn:
        cur = conn.execute(
            """
            SELECT id, user_id, gmid, etid, mid, sid, market_type, mname, nat,
                   oname, otype, odds, stake, liability, profit, status,
                   event_name, placed_at
            FROM bets
            WHERE status IN ('pending', 'matched')
              AND gmid IS NOT NULL AND gmid <> ''
              AND COALESCE(etid, 0) <> 0
              AND COALESCE(etid, 0) NOT IN (10, 65)
            ORDER BY id ASC
            LIMIT %s
            """,
            (limit,),
        )
        rows = []
        for r in cur.fetchall():
            d = dict(r)
            for k, v in list(d.items()):
                if hasattr(v, "isoformat"):
                    d[k] = v.isoformat()
                elif v is not None and hasattr(v, "__float__") and k in (
                    "odds",
                    "stake",
                    "liability",
                    "profit",
                ):
                    d[k] = float(v)
            rows.append(d)
        return rows


def refresh_user_exposure(user_id: int) -> float:
    with get_conn() as conn:
        cur = conn.execute(
            """
            SELECT COALESCE(SUM(liability), 0) AS exp
            FROM bets
            WHERE user_id = %s AND status IN ('pending', 'matched')
            """,
            (user_id,),
        )
        row = cur.fetchone()
        exp = float((row["exp"] if isinstance(row, dict) else row[0]) or 0)
        conn.execute(
            "UPDATE users SET exposure = %s, updated_at = NOW() WHERE id = %s",
            (exp, user_id),
        )
        conn.commit()
        return exp


def _win_credit(row: dict) -> float:
    stored = float(row.get("profit") or 0)
    if stored > 0:
        return round(stored, 2)
    stake = float(row.get("stake") or 0)
    odds = float(row.get("odds") or 0)
    otype = str(row.get("otype") or "back").lower()
    mtype = str(row.get("market_type") or "match").lower()
    if otype == "lay":
        return round(stake, 2)
    if mtype in ("match1", "bookmaker"):
        if 1 < odds < 2:
            return round(stake * (odds - 1))
        return round(odds * stake / 100)
    if mtype in ("oddeven",):
        # NEVER-AGAIN: decimal odds P/L — never liquidity oname
        return round(stake * (odds - 1), 2) if odds > 1 else round(stake, 2)
    if mtype in ("fancy", "fancy1", "session", "khado", "fancy2", "meter"):
        pct = odds
        oname = str(row.get("oname") or "").strip()
        if oname and not oname.startswith(("r:", "k:")) and mtype == "fancy":
            try:
                vol = float(oname)
                if vol > 0:
                    pct = vol
            except ValueError:
                pass
        return round(pct * stake / 100.0, 2)
    return round(stake * (odds - 1), 2) if odds > 1 else round(stake, 2)


_SCHEMA_READY = False


def ensure_settle_schema() -> None:
    """Soft-migrate Flask→MERN gaps (bets.updated_at, sport_settle enum)."""
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    with get_conn() as conn:
        try:
            conn.execute(
                "ALTER TABLE bets ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()"
            )
            conn.commit()
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
        for label in ("sport_settle", "casino_settle"):
            try:
                # Must run outside failed txn; IF NOT EXISTS needs PG 9.1+/15
                conn.execute(f"ALTER TYPE txn_type ADD VALUE IF NOT EXISTS '{label}'")
                conn.commit()
            except Exception:
                try:
                    conn.rollback()
                except Exception:
                    pass
    _SCHEMA_READY = True


def apply_bet_settle(
    bet_id: int,
    status: str,
    profit: float = 0.0,
    *,
    meta: dict | None = None,
) -> bool:
    status = str(status or "").lower()
    if status not in ("won", "lost", "cancelled", "void"):
        return False
    if status == "void":
        status = "cancelled"

    ensure_settle_schema()

    with get_conn() as conn:
        cur = conn.execute(
            """
            SELECT * FROM bets
            WHERE id = %s AND status IN ('pending', 'matched')
            FOR UPDATE
            """,
            (bet_id,),
        )
        row = cur.fetchone()
        if not row:
            return False
        row = dict(row)
        uid = int(row["user_id"])
        urow = conn.execute(
            "SELECT * FROM users WHERE id = %s FOR UPDATE", (uid,)
        ).fetchone()
        if not urow:
            return False
        u = dict(urow)
        bal = float(u["balance"] or 0)
        before = bal
        otype = str(row.get("otype") or "back").lower()
        stake = float(row.get("stake") or 0)
        liability = float(row.get("liability") or stake)
        pnl = 0.0
        if status == "won":
            pnl = float(profit) if float(profit or 0) > 0 else _win_credit(row)
            bal = round(bal + pnl, 2)
        elif status == "lost":
            pnl = -abs(stake) if otype == "back" else -abs(liability)
            bal = round(bal + pnl, 2)

        remark = ""
        if meta:
            remark = str(meta.get("reason") or meta.get("via") or meta.get("layer") or "")[
                :400
            ]

        conn.execute(
            """
            UPDATE bets
            SET status = %s, settled_at = NOW(),
                settle_remark = COALESCE(%s, settle_remark)
            WHERE id = %s
            """,
            (status, remark or f"sidecar:{status}", bet_id),
        )
        try:
            conn.execute(
                "UPDATE bets SET updated_at = NOW() WHERE id = %s",
                (bet_id,),
            )
        except Exception:
            pass

        try:
            conn.execute(
                "UPDATE users SET balance = %s, updated_at = NOW() WHERE id = %s",
                (bal, uid),
            )
        except Exception:
            conn.execute(
                "UPDATE users SET balance = %s WHERE id = %s",
                (bal, uid),
            )

        txn_type = "bet_credit" if pnl >= 0 else "bet_debit"
        try:
            conn.execute(
                """
                INSERT INTO wallet_transactions
                  (user_id, txn_type, amount, balance_before, balance_after, remark, status)
                VALUES (%s, %s, %s, %s, %s, %s, 'approved')
                """,
                (uid, txn_type, pnl, before, bal, f"bet#{bet_id} {status} {remark}"[:400]),
            )
        except Exception:
            try:
                conn.execute(
                    """
                    INSERT INTO wallet_transactions
                      (user_id, txn_type, amount, balance_before, balance_after, remark, status)
                    VALUES (%s, 'adjustment', %s, %s, %s, %s, 'approved')
                    """,
                    (uid, pnl, before, bal, f"bet#{bet_id} {status} {remark}"[:400]),
                )
            except Exception as exc:
                print(f"[mern-adapters] wallet txn fail bet={bet_id}: {exc}", flush=True)
        conn.commit()
    refresh_user_exposure(uid)
    return True


def _mern_settle_headers() -> dict[str, str]:
    headers = {"Accept": "application/json"}
    tok = (os.environ.get("INTERNAL_SETTLE_TOKEN") or "").strip()
    if tok:
        headers["X-Settle-Token"] = tok
        headers["Authorization"] = f"Bearer {tok}"
    return headers


def _scorecard_module_paths() -> list[Path]:
    """Python winjet scorecard.fetch_scorecard (WSS) — Aug 8 parity."""
    env = (os.environ.get("WINJET_SCORECARD_DIR") or "").strip()
    candidates = []
    if env:
        candidates.append(Path(env))
    candidates.extend(
        [
            Path("/var/www/winjet247/ADMIN NEW/admin-backend-extras-v2/scrape"),
            Path("/var/www/winjet247/STAFF/admin-backend-extras-v2/scrape"),
            ROOT.parent.parent
            / "winjet247_COMPLETE_20260810"
            / "winjet247"
            / "ADMIN NEW"
            / "admin-backend-extras-v2"
            / "scrape",
            ROOT / "scrape",
        ]
    )
    return candidates


def _fetch_scorecard_wss(gmid: str) -> dict | None:
    """Same source as Python winjet local_bets._fetch_live_scorecard."""
    gmid = str(gmid or "").strip()
    if not gmid:
        return None
    import sys

    for scrape_dir in _scorecard_module_paths():
        if not scrape_dir.is_dir():
            continue
        sp = str(scrape_dir)
        if sp not in sys.path:
            sys.path.insert(0, sp)
        try:
            from scorecard import fetch_scorecard  # type: ignore

            sc = fetch_scorecard(gmid)
            if isinstance(sc, dict) and sc:
                return sc
        except Exception:
            continue
    return None


def fetch_live_scorecard(etid: int | str, gmid: str) -> dict | None:
    """
    Prefer live WSS scorecard (spnnation/score/spnmessage) — gamedetailPrivate
    is a header list and must NOT be treated as a scorecard.
    """
    gmid = str(gmid or "").strip()
    sc = _fetch_scorecard_wss(gmid)
    if isinstance(sc, dict) and sc:
        return sc

    base = (os.environ.get("MERN_API_URL") or "http://127.0.0.1:4960").rstrip("/")
    try:
        url = f"{base}/api/internal/settle/scorecard?etid={etid}&gmid={gmid}"
        req = urllib.request.Request(url, headers=_mern_settle_headers())
        with urllib.request.urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
        if isinstance(data, dict) and data.get("ok"):
            raw = data.get("scorecard") or data.get("data")
            # Reject gamedetail header arrays / non-dicts (caused tick crash).
            if isinstance(raw, dict) and (
                "spnmessage" in raw
                or "spnnation1" in raw
                or "innings" in raw
                or "home_score" in raw
                or "sport" in raw
                or "winner" in raw
            ):
                return raw
    except Exception:
        return None
    return None


def fetch_upstream_markets(etid: int | str, gmid: str) -> list[dict]:
    base = (os.environ.get("MERN_API_URL") or "http://127.0.0.1:4960").rstrip("/")
    try:
        url = f"{base}/api/internal/settle/markets?etid={etid}&gmid={gmid}"
        req = urllib.request.Request(url, headers=_mern_settle_headers())
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
        mk = data.get("markets") if isinstance(data, dict) else None
        return mk if isinstance(mk, list) else []
    except Exception:
        return []


def audit_log(event: str, payload: dict) -> None:
    audit_dir = ROOT / "data" / "auto_settle" / "audit"
    audit_dir.mkdir(parents=True, exist_ok=True)
    fp = audit_dir / f"{datetime.now(timezone.utc).strftime('%Y%m%d')}.jsonl"
    line = json.dumps(
        {"ts": datetime.now(timezone.utc).isoformat(), "event": event, **(payload or {})},
        ensure_ascii=False,
        default=str,
    )
    with fp.open("a", encoding="utf-8") as f:
        f.write(line + "\n")
