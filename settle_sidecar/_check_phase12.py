"""Phase-12 self-check: db shim + L2 grade + flashscore/crex pending load."""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from db import get_conn

with get_conn() as c:
    cur = c.cursor()
    cur.execute("SELECT 1 AS n")
    print("DB_OK", cur.fetchone())

from flashscore_settle import load_pending_flashscore_bets

rows = load_pending_flashscore_bets()
print("FS_PENDING", len(rows))

from crex_settle import load_pending_cricket_mo

rows2 = load_pending_cricket_mo()
print("CREX_PENDING", len(rows2))

from auto_settle.engine import resolve_bet

g = resolve_bet(
    {
        "id": 1,
        "etid": 1,
        "mname": "MATCH_ODDS",
        "nat": "Home",
        "otype": "back",
        "gmid": "x",
    },
    {
        "sport": "football",
        "finished": True,
        "home": "Home",
        "away": "Away",
        "home_goals": 2,
        "away_goals": 1,
        "winner": "home",
    },
)
print("L2_LAYER", g.get("layer"), (g.get("grade") or {}).get("would_status"))
