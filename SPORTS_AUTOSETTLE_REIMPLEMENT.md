# Cricket / Football / Tennis / Table Tennis — auto-settle + market suspend (re-implement)

> **Purpose:** Naye live userpanel (dusra codebase) pe wohi sports autosettle + “no-coverage → SUSPEND” wapas lagana jo purane Swastik pe chalta tha.  
> **HR / Greyhound alag file:** `HR_GH_AUTOSETTLE_REIMPLEMENT.md` — is file mein **mat** mix karo.  
> **Source of truth:** `/Users/abhishekojha/Downloads/Swastik`  
> **Primary pack folder (attach / copy):** `autosettling/auto_settle_full_pack/`  
>   (duplicate copies: `cbtf_api/auto_settle_full_pack/`, live tree root `auto_settle/`, `flashscore_*.py`, `crex_settle.py`)

---

## 0. Kya samajhna hai

Do product decisions the:

| Decision | Meaning |
|----------|---------|
| **A. Auto-settle covered markets** | Result aate hi bet won/lost — cricket fancy/MO, football MO/OU/…, tennis/TT MO + set winner |
| **B. Suspend uncovered markets** | Jinki autosettle **nahi** thi, unhe game-details pe **SUSPENDED** rakho taaki user bet na laga sake / galat P/L na aaye |

**etid map**

| etid | Sport |
|------|--------|
| 1 | Football / Soccer |
| 2 | Tennis |
| 4 | Cricket |
| 5 / 8 | Table Tennis (deployments differ; Swastik UI mostly **8**) |

Horse `10` / Greyhound `65` → **dusri file**. Casino → is file se bahar.

---

## 1. Folder / file map (jo implementer ko pakdaana hai)

### 1.1 Full pack (winjet247 export + Swastik never-again patches)

```
autosettling/auto_settle_full_pack/     ← PREFERRED handoff folder
├── PORT_PROMPT.md                      ← short AI/engineer prompt
├── IMPLEMENTATION.md
├── MANIFEST.txt / VERSION.txt / requirements.txt
├── auto_settle/                        ← L2 graders + engine
│   ├── engine.py                       ← poll_auto_settle_once()
│   ├── classifier.py                   ← mname → kind
│   ├── graders/cricket.py
│   ├── graders/football.py
│   ├── graders/racket.py               ← tennis + table tennis
│   ├── scorecard_adapt.py
│   ├── deadletter.py                   ← unknown market → audit, never silent-skip
│   ├── etids.py
│   └── …
├── flashscore_scrape.py
├── flashscore_settle.py                ← poll_flashscore_settlement_once()
├── flashscore_settle_dryrun.py
├── crex_settle.py                      ← goscorer cricket MO/BM/fancy fallback
├── deploy/sport_result_resolver.py
├── data/auto_settle/…
├── l1_host/local_bets_settle_extract.py
├── l1_host/CALL_SITES.txt / EXTRACTED_FUNCS.txt
├── reference/_test_settle_never_again.py
├── reference/_test_crex_never_false_mo.py
├── reference/adapters_stub.py
├── wire/settle_hooks_all.txt
├── wire/server_settle_hooks.txt
└── env/.env.example + required_env_keys.txt
```

Same pack also at: `cbtf_api/auto_settle_full_pack/`.

### 1.2 Live Swastik tree (already wired — copy from here for parity)

```
auto_settle/                 # installed at project root (import: from auto_settle.engine …)
flashscore_scrape.py
flashscore_settle.py
flashscore_settle_dryrun.py
crex_settle.py
local_bets.py                # L1 fancy/MO settle + suspend_* + start_sports_settle_worker
server.py                    # gamedata patch: suspend meter / football / tennis / TT
static/js/api-shape-fix.js   # client Meter SUSPEND mirror
vault/files/…                # mirrors of the above
data/sport_markets/{etid}/{gmid}.json   # disk board snapshots (Crex/FS open guard)
data/flashscore_match_cache.json
data/auto_settle/…
```

### 1.3 Reference docs (optional read)

- `AUTO_SETTLE.md` — Crown247-style concepts (JS original; Swastik Python port different files)
- `SETTLEMENT/crown247-auto-settle-files (1)/docs/AUTO_SETTLE.md`
- `.cursor/rules/cricket-balls-per-over.mdc` — The Hundred 5-ball overs

---

## 2. Architecture (priority order — mat badlo)

```
pending sports bet
  → classify(mname, etid, nat)                    # auto_settle.classifier
  → L1 host: local_bets scrape/scorecard/rem      # fancy tape, live WINNER, PC store
  → L2 auto_settle graders + scorecard            # auto_settle.engine
  → L3 Flashscore (FT/tennis/TT/cricket finish)   # flashscore_settle
       + Crex/goscorer (cricket MO/BM/fancy)      # crex_settle
  → L4 dead-letter                                # unknown → audit file, never silent skip
```

**Swastik worker wire** (`local_bets.start_sports_settle_worker`):

Every ~1.5–15s tick:

1. `poll_sports_fancy_settlement_once()` — L1 cricket fancy/session from scorecard
2. `poll_flashscore_settlement_once()` — Flashscore declare + settle (self-throttles)
3. `poll_auto_settle_once()` — full-book L2 (`AUTO_SETTLE_APPLY=1`)

Crex bhi L1 paths se call hota hai: `settle_sports_from_crex` / `settle_fancy_from_crex` jab feed/scorecard open chhod de (`CREX_SETTLE=1`).

Boot: site start pe `start_sports_settle_worker()` (see `server.py` / daemon).

---

## 3. Per-sport: kya settle hota hai vs kya SUSPEND

### 3.1 Cricket (etid=4)

**Settle (open rakho):**

| Family | Examples | Source |
|--------|----------|--------|
| MATCH_ODDS / Bookmaker | Team winner | Live WINNER stamp, scorecard, Crex, Flashscore |
| Fancy / Normal / fancy2 | Run lines | Scorecard over-runs tape (L1) + L2 cricket grader |
| Session / fancy1 | Session runs | Same |
| Khado | Offset lines | L1/L2 |
| Oddeven | Odd/Even | **mname-based**; P/L `stake*(odds-1)` — **never** liquidity `oname` |
| Ball-count fancy | `1 to N balls run`, `Only A to B balls`, `N ball run` | Balls→overs map (Hundred=5, else=6) |
| Cricketcasino / superover style | Where L1/L2 cover | Host extract |

**Suspend / strip:**

| Market | Action |
|--------|--------|
| Sports **Meter Fancy** (`gtype`/`mname` = `meter`) | Board se **hatao** (`suspend_cricket_meter_markets`) + placebet reject + client `api-shape-fix.js` SUSPEND. **Casino** `cmeter` / `cmeter1` mat chhoo |

**The Hundred (critical):**

- 1 over = **5 balls** (22 balls → overs key `4.2`, not `3.4`)
- Detect: Trent Rockets, MI London, Southern Brave, Manchester Originals/Super Giants, Oval Invincibles, Birmingham Phoenix, Welsh Fire, London Spirit, Northern Superchargers, “The Hundred” / “100 ball”
- Code: `local_bets._balls_per_over_for_gmid` / `_is_hundred_event_text` / `_balls_to_over_key`

### 3.2 Football (etid=1)

**Settle — leave OPEN:**

- MATCH_ODDS / matchodds / home_away
- Bookmaker family (`match1`, `bookmaker`, BM, BM2, Tied Match)
- Over/Under (incl. BM_OVER_UNDER_*)
- Draw No Bet
- BTTS (Both Teams To Score)
- Next Goal (often void/partial path)

**Everything else → SUSPEND** on gamedata:

- `suspend_football_non_autosettle_markets(payload, etid=1)`
- Force `gscode=0`, `gstatus=SUSPENDED` on market + sections (SPA bet slip band)

**Graders:** `auto_settle/graders/football.py` — MO, OU (exact line = push/cancel), DNB (draw=void), BTTS, Next Goal.

### 3.3 Tennis (etid=2)

**Settle — leave OPEN:**

- MATCH_ODDS
- Bookmaker / BM*
- **Nth Set Winner** (`1st Set Winner`, `2nd Set Winner`, …)

**Everything else → SUSPEND:**

- `suspend_tennis_non_autosettle_markets(payload, etid=2)`

**Graders:** `auto_settle/graders/racket.py` — MO (Bo3/Bo5 clinch), set winner; unfinished set after match end → cancel.

### 3.4 Table Tennis (etid=8, sometimes 5)

Same as tennis coverage:

- OPEN: MATCH_ODDS, Bookmaker, Nth Set Winner
- Else: `suspend_table_tennis_non_autosettle_markets(payload, etid=8)`
- Flashscore sport key `table_tennis`; etids `5,8` in pack

### 3.5 Placebet must respect suspend

Server `_validate_sport_place_bet`:

- Cricket meter → fail `Bet Not Confirm Check Game Status.`
- `gscode != 1` / section suspended → reject (after optional live refresh against stale Redis)

UI: suspended board pe slip open nahi.

---

## 4. How each layer works

### 4.1 L1 — `local_bets.py` (host)

- Live `gamedataPrivate` WINNER / CLOSED → `process_gamedata_private`
- Scorecard fancy over-runs cache → fancy settle
- Crex fallback hooks
- Age gates: `AUTO_SETTLE_MIN_AGE_MS`, market limit
- Orphan void for **non-racing** sports (cricket/football) — **not** the HR/GH short-orphan rules (see HR file)
- Meter strip + football/tennis/TT suspend helpers

### 4.2 L2 — `auto_settle/`

- `classifier.classify_market` → family/kind/line/balls/set_index
- Graders produce won/lost/cancelled
- `engine.poll_auto_settle_once` — APPLY only if `AUTO_SETTLE_APPLY=1`
- Unclassified → **dead-letter** JSON under `data/auto_settle/deadletter/` (never pretend settled)

### 4.3 L3a — Flashscore

- Scrape finished matches (`flashscore_scrape.scrape_sport`)
- Match pending bets by team names + conf thresholds
- **DECLARE** result lock (WINNER on board) then settle MO/OU/set
- Env: `FLASHSCORE_SETTLE=1`, sports/etids, `FLASHSCORE_OPEN_MARKET_TTL_SEC`
- **NEVER-AGAIN:** disk `data/sport_markets/...` still OPEN/toss → treat open even if live feed flaps “gone”

### 4.4 L3b — Crex / goscorer (mainly cricket)

- Public: `https://api.goscorer.com/api/v3/getLiveMatches`, `getSV3?key=`
- MO / Bookmaker / fancy fallback when L1 left open
- **NEVER-AGAIN (2026-08-08):** unfinished cricket MO must **not** Crex-settle
  - Local board OPEN / toss fancy still up → `find_match` / settle return None
  - Women token / trailing `W` must match both sides (MI London W ≠ finished men’s twin)
  - Disk OPEN beats flaky live-gone

### 4.5 L4 — Dead letter

Unknown `mname` → audit, ops can see; do not silent-skip forever without trail.

---

## 5. Market suspend wiring (`server.py`)

On **gamedata / gamedataPrivate** response (encrypted or plain):

```python
from local_bets import (
    suspend_cricket_meter_markets,
    suspend_football_non_autosettle_markets,
    suspend_tennis_non_autosettle_markets,
    suspend_table_tennis_non_autosettle_markets,
    patch_sports_gamedata_for_manual_declares,
)

patched = suspend_cricket_meter_markets(inner)
patched = suspend_football_non_autosettle_markets(patched, etid=etid)
patched = suspend_tennis_non_autosettle_markets(patched, etid=etid)
patched = suspend_table_tennis_non_autosettle_markets(patched, etid=etid)
if gmid:
    patched = patch_sports_gamedata_for_manual_declares(patched, gmid)
```

Function: `_patch_sports_manual_declare_response_body` in Swastik `server.py`.

Client mirror Meter: `static/js/api-shape-fix.js` → `suspendCricketMeterMarkets` on `/api/front/gamedata`.

Scorecard UI (non-cricket): preserve `gtv`/`scard` — do not wipe (football/tennis/TT graphic). See pack never-again + `scorecard-match-scope-fix.js`.

---

## 6. Env (naye `.env` — sports only)

From pack `env/.env.example` + Swastik live:

```bash
# Worker
SPORTS_SETTLE_LOOP_SEC=15
AUTO_SETTLE_APPLY=1
AUTO_SETTLE_INTERVAL_SEC=20
AUTO_SETTLE_MIN_AGE_MS=60000
AUTO_SETTLE_MARKET_LIMIT=80

# Flashscore
FLASHSCORE_SETTLE=1
FLASHSCORE_DECLARE=1
FLASHSCORE_SETTLE_DAYS=0,-1,-2,-3
FLASHSCORE_ETIDS=1,2,4,5,8
FLASHSCORE_SPORTS=football,tennis,cricket,table_tennis
FLASHSCORE_MIN_CONF=0.75
FLASHSCORE_MIN_SIDE_CONF=0.72
FLASHSCORE_OPEN_MARKET_TTL_SEC=900
FLASHSCORE_SETTLE_INTERVAL_SEC=45

# Crex (cricket fallback)
CREX_SETTLE=1
CREX_SETTLE_INTERVAL_SEC=60
CREX_PHP_BASE=https://api.goscorer.com/api/v3

# Odds timeouts (optional)
GAMEDATA_ODDS_TIMEOUT=
GAMEDETAIL_ODDS_TIMEOUT=
HIGHLIGHT_ODDS_TIMEOUT=
```

Dry-run pehle: `FLASHSCORE_SETTLE=0` / `AUTO_SETTLE_APPLY=0` — logs only.

**Login IDs:** Flashscore + Crex/goscorer **public scrape/API** — member password nahi. (HR CBTF/stables IDs dusri file mein.)

---

## 7. Never-again bugs + fixes (sports) — bina inke “settle” galat

| # | Bug | Fix | Test / code |
|---|-----|-----|-------------|
| N1 | Fancy settled at whole over when line was **10.3** | Exact fractional over `X.Y` snapshot; no whole-over round fallback | `_test_settle_never_again.py` |
| N2 | “Only N over” used **cumulative** total | Delta `runs@N − runs@(N−1)` | same |
| N3 | Oddeven paid as fancy **% via oname liquidity** | Select by **mname**; odds field; P/L `stake*(odds−1)` | same |
| N4 | Crex settled **unfinished** cricket MO (wrong finished twin / women) | Disk OPEN/toss blocks Crex; women token both sides; disk OPEN > live-gone flap | `_test_crex_never_false_mo.py`, `crex_settle._local_board_blocks_crex` |
| N5 | Flashscore settled while board still OPEN | `_snapshot_market_is_open` / `_disk_sport_markets_open` | `flashscore_settle.py` |
| N6 | Football/tennis scorecard blank | Do not wipe gamedetail `gtv`/`scard` | API + `api-shape-fix.js` |
| N7 | Hundred fancy wrong over key | 5-ball overs for Hundred gmids | `_balls_per_over_for_gmid` |
| N8 | Meter bets open / wrong settle | Strip/suspend meter + placebet block | `suspend_cricket_meter_markets` |
| N9 | Football random markets open, never settle → stuck exposure | Suspend non-autosettle markets | `suspend_football_non_autosettle_markets` |
| N10 | Tennis/TT same | Suspend non-coverage | `suspend_tennis_*` / `suspend_table_tennis_*` |
| N11 | Suspended market pe slip still opens | `gscode=0` + server reject | placebet validate |
| N12 | Fancy1 Show P/L inflated by market liquidity | Use bet odds not volume oname | local_bets fancy P/L |
| N13 | Current bets auto-finalize too early | Wait real declare/WINNER | FIX history + age gates |
| N14 | Unclassified market silent skip | Dead-letter audit | `auto_settle/deadletter.py` |

Pack tests (must stay green after port):

```bash
cd autosettling/auto_settle_full_pack   # or project root with same files
python reference/_test_settle_never_again.py
python reference/_test_crex_never_false_mo.py
```

---

## 8. Implementation order (naye live codebase)

Attach folder: **`autosettling/auto_settle_full_pack/`** (+ Swastik `local_bets` suspend/settle extracts + `server.py` patch + `api-shape-fix.js`).

0. Copy pack → project root so `import auto_settle`, `import flashscore_settle`, `import crex_settle` work.  
   Merge `l1_host/local_bets_settle_extract.py` into host `local_bets` (or adapters from `reference/adapters_stub.py`).
1. Wire `start_sports_settle_worker` on site boot (flashscore + `poll_auto_settle_once` + fancy poll).
2. Env: `FLASHSCORE_SETTLE=1`, `CREX_SETTLE=1`, `AUTO_SETTLE_APPLY=1`.
3. **Suspend layer** on gamedata: meter + football + tennis + TT (section 5).
4. Placebet guards for suspended / meter.
5. Cricket Hundred balls-per-over helpers if fancy ball markets used.
6. Persist `data/sport_markets/{etid}/{gmid}.json` on gamedata (Crex/FS open guard needs disk).
7. Run both never-again tests.
8. Staging smoke:
   - Cricket fancy + MO after result
   - Open cricket MO does **not** Crex-settle mid-match
   - Football MO/OU after FT; random markets show SUSPENDED
   - Tennis/TT MO + set winner; other markets SUSPENDED
   - Meter not bettable
9. Dead-letter folder monitored.

**Do not** enable HR/GH pollers from this file — use `HR_GH_AUTOSETTLE_REIMPLEMENT.md`.

---

## 9. Acceptance checklist (pehle jaisa)

- [ ] Worker logs: `[sports-settle] worker started … flashscore + auto_settle`
- [ ] Cricket: fancy/session/oddeven/MO settle correctly; Hundred overs `4.2` style when applicable
- [ ] Cricket Meter absent or hard SUSPEND; placebet rejected
- [ ] Football: only MO/BM/OU/DNB/BTTS/Next Goal open; rest SUSPEND; FT → settle
- [ ] Tennis + TT: MO/BM/Set Winner open; rest SUSPEND; finish → settle
- [ ] Crex never settles live unfinished cricket MO
- [ ] Flashscore never settles while disk board OPEN
- [ ] `_test_settle_never_again.py` + `_test_crex_never_false_mo.py` PASS
- [ ] Dead-letter files for unknown markets (not silent)
- [ ] Horse/GH / casino paths untouched by this port

---

## 10. Quick “kaun si file kahan”

| Need | File |
|------|------|
| Handoff zip/folder | `autosettling/auto_settle_full_pack/` |
| Short prompt for engineer | `…/PORT_PROMPT.md` |
| L2 engine | `auto_settle/engine.py` |
| Football grades | `auto_settle/graders/football.py` |
| Tennis/TT grades | `auto_settle/graders/racket.py` |
| Cricket grades | `auto_settle/graders/cricket.py` |
| Flashscore | `flashscore_settle.py` + `flashscore_scrape.py` |
| Crex | `crex_settle.py` |
| Suspend markets | `local_bets.suspend_*` + `server._patch_sports_manual_declare_response_body` |
| Meter client | `static/js/api-shape-fix.js` |
| Hundred overs | `local_bets._balls_per_over_for_gmid` |
| Worker | `local_bets.start_sports_settle_worker` |
| Env keys | `autosettling/auto_settle_full_pack/env/required_env_keys.txt` |

---

## 11. Short history

1. Crown247/winjet-style full-book settle pack port kiya → `auto_settle` + Flashscore + Crex.
2. Cricket L1 scorecard fancy pehle se strong; L2/L3 ne football/tennis/TT + gaps bhare.
3. Jahan grader nahi → **market SUSPEND** (football/tennis/TT + cricket Meter) taaki stuck bets na aayein.
4. Never-again: fractional overs, only-N delta, oddeven odds, Crex false MO, disk OPEN guard, Hundred 5-ball.
5. Worker ek thread se fancy + Flashscore + auto_settle tick karta hai.

**Is file + `autosettling/auto_settle_full_pack/` pakdaane per** naye live project pe baki sports autosettle pehle ki tarah chalni chahiye (HR/GH alag file se).
