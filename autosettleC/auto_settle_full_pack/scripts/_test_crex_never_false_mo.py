#!/usr/bin/env python3
"""NEVER-AGAIN: Crex must not settle cricket MO while local board still open."""
import os, sys, json
from pathlib import Path

APP = Path("/var/www/winjet247")
sys.path.insert(0, str(APP))
os.chdir(APP)
for line in (APP / ".env").read_text().splitlines():
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, v = line.split("=", 1)
    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

import crex_settle as cs
from flashscore_settle import _snapshot_market_is_open, _disk_sport_markets_open

bet = {
    "id": 77,
    "gmid": "584592824",
    "etid": 4,
    "mname": "MATCH_ODDS",
    "nat": "MI London W",
    "otype": "back",
    "event_name": "MI London W v Trent Rockets W",
    "mid": 0,
}

fails = []
if not cs._local_board_blocks_crex(bet):
    fails.append("local_board_blocks_crex should be True for open MIL W board")
if not _disk_sport_markets_open(bet):
    fails.append("disk_sport_markets_open should be True")
if not _snapshot_market_is_open(bet):
    fails.append("snapshot_market_is_open should be True when disk OPEN")
info = cs.find_match_for_bet(bet)
if info is not None:
    fails.append(f"find_match_for_bet must return None while board open, got {info.get('key')}")
dry = cs.run_once(apply=False)
actions = {r.get("bet_id"): r for r in (dry.get("results") or [])}
row = actions.get(77) or next((r for r in (dry.get("results") or []) if str(r.get("event_name") or "").startswith("MI London")), None)
if row and row.get("action") not in ("wait", "skip"):
    fails.append(f"run_once must wait/skip, got {row}")
# women helper
if not cs._event_wants_women(["MI London W", "Trent Rockets W"], "MI London W v Trent Rockets W"):
    fails.append("event should want women")

if fails:
    print("FAILED:")
    for f in fails:
        print(" -", f)
    raise SystemExit(1)
print("ALL PASSED crex never-false-mo")
