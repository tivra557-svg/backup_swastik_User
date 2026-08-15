"""
Flask-compatible db shim for settle_sidecar (flashscore / crex / engine).

Provides get_conn() yielding a connection with .cursor(cursor_factory=...).
Uses DATABASE_URL (same as Express / mern_adapters).
"""
from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Any, Iterator


def _dsn() -> str:
    return (
        os.environ.get("DATABASE_URL")
        or "postgresql://postgres:postgres@127.0.0.1:5432/winjet247"
    )


class _CursorCompat:
    """Normalize psycopg2 RealDictCursor vs psycopg3 dict rows."""

    def __init__(self, cur: Any):
        self._cur = cur

    def execute(self, *a, **kw):
        return self._cur.execute(*a, **kw)

    def fetchone(self):
        row = self._cur.fetchone()
        if row is None:
            return None
        if isinstance(row, dict):
            return row
        try:
            cols = [d[0] for d in (self._cur.description or [])]
            return dict(zip(cols, row))
        except Exception:
            return row

    def fetchall(self):
        rows = self._cur.fetchall() or []
        out = []
        for row in rows:
            if isinstance(row, dict):
                out.append(row)
            else:
                try:
                    cols = [d[0] for d in (self._cur.description or [])]
                    out.append(dict(zip(cols, row)))
                except Exception:
                    out.append(row)
        return out

    def __getattr__(self, name: str):
        return getattr(self._cur, name)


class _ConnCompat:
    def __init__(self, conn: Any, kind: str):
        self._conn = conn
        self.kind = kind

    def cursor(self, cursor_factory=None):
        if self.kind == "psycopg3":
            from psycopg.rows import dict_row

            return _CursorCompat(self._conn.cursor(row_factory=dict_row))
        if cursor_factory is not None:
            return _CursorCompat(self._conn.cursor(cursor_factory=cursor_factory))
        try:
            import psycopg2.extras

            return _CursorCompat(
                self._conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
            )
        except Exception:
            return _CursorCompat(self._conn.cursor())

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        self._conn.close()

    def execute(self, sql, params=None):
        """mern_adapters-style helper."""
        cur = self.cursor()
        cur.execute(sql, params)
        return cur


@contextmanager
def get_conn() -> Iterator[_ConnCompat]:
    dsn = _dsn()
    conn = None
    kind = "psycopg2"
    try:
        import psycopg

        conn = psycopg.connect(dsn)
        kind = "psycopg3"
    except Exception:
        import psycopg2

        conn = psycopg2.connect(dsn)
        kind = "psycopg2"

    wrapped = _ConnCompat(conn, kind)
    try:
        yield wrapped
        wrapped.commit()
    except Exception:
        try:
            wrapped.rollback()
        except Exception:
            pass
        raise
    finally:
        try:
            wrapped.close()
        except Exception:
            pass
