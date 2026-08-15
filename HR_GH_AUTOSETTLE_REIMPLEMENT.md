# Horse Racing + Greyhound — add-on races + auto-settle (re-implement)

> **Purpose:** `swastikgoid.com` userpanel ab **dusre codebase** se live hai, isliye purana Swastik HR/GH add-on + autosettle **hat gaya**. Is file ko padh ke wahi kaam **naye live userpanel** pe wapas lagana hai.  
> **Source of truth:** `/Users/abhishekojha/Downloads/Swastik` (purana working codebase).  
> **Do not** touch cricket / football / tennis / casino settle while porting this.

---

## 0. Kya samajhna hai (scope)

Do alag kaam the. Mix mat karna.

| Kind | Kya hai | Userpanel pe kya dikhta hai |
|------|---------|------------------------------|
| **A. Add-on races** | Dusri site se **races + odds + status** uthake hamare Horse tab mein **inject** | Extra country tab, extra meetings, extra gmids |
| **B. Settle-only** | Stone/allpanel pe **pehle se** jo HR/GH matches hain, unka **result** dusri site se lao aur bets auto-settle | Current Bets → won/lost, wallet P/L, WINNER stamp |

**Stone/allpanel** = original scrape feed (oexch / stone style `highlighthome` + `gamedata`). Unke US/GB/ZA/IE/FR/AU rows **kabhi modify nahi** kiye.

**CBTF IN** = India horse racing jo stone pe nahi thi / Places ke saath chahiye thi → **add-on**.

**Stables365** = pehle extra countries + “IN with Places” add-on. Baad mein **default OFF** (`STABLES365_SCHEDULE=0`) kyunki CBTF IN ne replace kar diya. Code + creds ab bhi hain.

---

## 1. End-to-end picture

```
USERPANEL
  /home Horse tab (etid=10)
    ├─ stone/allpanel countries: US GB ZA IE FR AU (and IN if feed has it)
    └─ ADD-ON after ZA: "IN with Places"  ← CBTF only (cid 91003801)
  /home Greyhound tab (etid=65)
    └─ stone/allpanel only (GB / AU / NZ …)  — koi extra tab inject nahi

GAME-DETAILS
  stone gmid     → proxy gamedata (original odds)
  CBTF gmid      → cbtf_hr.build_gamedata()  (Firestore live status)
  stables gmid   → stables365_hr.build_gamedata()  (usually disabled)

PLACEBET
  CBTF/stables gmid → _fetch_addon_hr_markets()  (stone hit mat karo)
  stone gmid        → live gamedataPrivate

AUTO-SETTLE
  CBTF IN          → poller sees WINNER → process_gamedata_private()
  stone HR         → TABtouch Races+Trots results → stamp WIN/Places/MATCH_BET
  GH GB            → ATR (greyhounds.attheraces.com)
  GH AU/NZ         → TABtouch Dogs (primary) → Punters (backup)
```

**etid map**

| etid | Sport |
|------|--------|
| 10 | Horse Racing |
| 65 | Greyhound |

---

## 2. Source sites + IDs / passwords

Ye woh accounts / URLs hain jo purane Swastik pe use hue. Naye codebase ke `.env` + systemd mein wahi daalna.

### 2.1 CBTF Exchange (India HR add-on + settle)

| | |
|--|--|
| Site | https://cbtfexchange.com |
| Horse page | `/allsport-highlight/7` (`sportId=7`) |
| User | `9676131491` |
| Pass | `Hjkl1234` |
| Env | `CBTF_URL` `CBTF_USER` `CBTF_PASS` |
| Live odds | Firebase Firestore project `other-sports-1bba3` (collections `Betfair` + `Bookmakers`, filter `exEventId`) |
| Results API | REST `getMarketEventResults` |
| Schedule API | REST `racingEventsList` |

Login poller khud karta hai (`cbtf_api/cbtf_live_poller.py`). Relogin ~40 min.

### 2.2 Stables365 (legacy HR add-on — default OFF)

| | |
|--|--|
| Site | https://stables365.com |
| Live poller user | `6302980356` / `Mark@1234` |
| India scrape user (older) | `9676131491` / `Asdf1234` |
| Env | `STABLES365_URL` `STABLES365_USER` `STABLES365_PASS` |
| Enable inject | `STABLES365_SCHEDULE=1` (default **0**) |

Pehle Playwright/headless se schedule + odds scrape. CBTF IN ke baad inject band.

### 2.3 TABtouch (stone HR settle + GH AU/NZ settle)

| | |
|--|--|
| Site | https://www.tabtouch.com.au |
| HR results | `/racing/hub?date=YYYY-MM-DD&code=Races` and `code=Trots` |
| GH AU/NZ | `/racing/hub?date=YYYY-MM-DD&code=Dogs` |
| Login | **Public hub — no member login** |
| Env | `TABTOUCH_BASE` (default above), `TABTOUCH_HR_POLL_SEC=45` |

Dogs hub **kabhi** HR settle mein mat lo. Races/Trots **kabhi** GH settle mein mat lo.

### 2.4 At The Races — Greyhound GB

| | |
|--|--|
| Site | https://greyhounds.attheraces.com |
| Login | **Public results — no member login** |
| Env | `ATR_GH_BASE`, `GH_ATR_POLL_SEC=45` |
| Tracks | Romford, Dunstall, Nottingham, Sheffield, Monmore, Towcester, Perry Barr, Henlow, Central Park, Yarmouth, Sunderland, Harlow, Kinsley, Doncaster, Crayford, Hove, Newcastle, Oxford, Swindon, Pelaw, Suffolk Downs, … |

### 2.5 Punters (GH AU/NZ backup)

| | |
|--|--|
| Site | https://www.punters.com.au |
| Login | Public, lekin **Cloudflare** AWS IP pe block karta hai |
| Env | `PUNTERS_BASE`, `PUNTERS_COOKIE` (cf_clearance), `PUNTERS_PROXY` |
| Role | Backup only. Primary = TABtouch Dogs |

Mac camoufox poller (`greyhound_punters/local_camoufox_poller.py`) CF bypass ke liye tha. Server pe TABtouch Dogs isliye primary banaya.

### 2.6 The Racing API (optional, almost unused)

| | |
|--|--|
| Base | https://api.theracingapi.com/v1 |
| Env | `RACING_API_SETTLE=0` (keep off unless creds given) |
| `RACING_API_USER` / `RACING_API_PASS` | codebase mein default nahi — optional overlay |

### 2.7 Swastik AWS (purana — reference only)

Naya live panel kisi aur codebase/domain stack pe hai. Purana Swastik ye tha:

```
ssh -i /Users/abhishekojha/Downloads/Swastik/betting_production.pem ubuntu@13.232.247.32
# code: /var/www/Swastik
```

Naye panel pe **copy files + wire hooks + systemd**. Purane server ko is port ke liye touch mat karo unless explicitly kaha jaye.

---

## 3. Add-on A — CBTF India Horse Racing

Yeh sabse bada missing piece hai. Stone feed pe ye IN meetings **Places boards** ke saath nahi aate.

### 3.1 Kya inject hota hai

- Home Horse tab mein **naya country** after stone **ZA**
- Label: **`IN with Places`** (stone IN se alag dikhe)
- Synthetic `cid`: `91003801`
- Synthetic `gmid`: `91xxxxxxx` = `912000000 + sha1(cbtf_eventId) % 7000000`
- Synthetic `mid`: `92xxxxxxx` (raw CBTF marketId JS `Number.MAX_SAFE_INTEGER` se bada hota hai → mobile placebet toot jata hai)

**Sirf IN.** Env `CBTF_COUNTRIES=IN`. AUS/FRA/RSA/GB/IRE schedule/poll **mat** karo — stone pe pehle se hain.

Stone US/GB/ZA/IE/FR/AU/IN rows **never rewrite**. Merge = strip old synthetic cids `91003800–91003899`, phir CBTF IN tab append.

### 3.2 Live odds / suspend / open

CBTF SPA ka real live path **Firestore** hai, REST nahi.

| Path | Interval | Source |
|------|----------|--------|
| Open race page (priority gmid) | ~0.15s | Firestore |
| All IN hot races | ~0.6s | Firestore, REST fallback |
| Schedule list | 60s | REST `racingEventsList` |
| Result / WINNER | off ke around | REST `getMarketEventResults` + Firestore |

**OPEN timing:** CBTF live `oddsData.status` follow karo. Local clock se **early OPEN mat** karo.

**SUSPEND at race start (critical):**  
CBTF poll 50–60s late aa sakta hai. Us window mein user bet laga leta. Isliye:

- `eventTime` / `stime_label` (IST) hit hote hi **saari boards clock-force SUSPENDED**
- Function: `cbtf_hr._force_suspend_markets_at_off`
- WINNER stamps mat mitao
- Pehle se SUSPENDED/CLOSED boards ko OPEN invent mat karo

Gamedata request pe bhi Firestore status sync (`_sync_race_markets_from_cbtf_live`, TTL 0.15s) taaki UI CBTF ke saath same moment pe flip ho.

Dropped boards (CBTF ne WIN/PLACE publish band) **bina WINNER ke → SUSPENDED**. Stale OPEN mat chhodo. `_merge_keep_missing_boards`.

Empty/fail Firestore → last good snapshot rakho (soft-SUSPEND flicker nahi).

### 3.3 Boards / markets

Typical CBTF race boards (stone-shaped):

- `MATCH_ODDS` / `WIN`
- `PLACE` (To Be Placed)
- `MATCH_BET` (H2H)

Status on runners: `ACTIVE` / `SUSPENDED` / `WINNER`.

Placebet validate: `_fetch_addon_hr_markets` → `cbtf_hr.build_gamedata`. Stone proxy **mat** hit for these gmids.

### 3.4 Auto-settle (CBTF)

1. Poller `getMarketEventResults` + Firestore se runner `gstatus=WINNER`
2. `inject_details_row` se cache mein WINNER persist
3. `build_gamedata(gmid, live_status=False)` — live sync winners ko uda na de
4. `local_bets.process_gamedata_private(...)` → wallet / exposure / statement
5. **WIN aur PLACE dono** pe WINNER hone tak gmid ko “fully settled” mat mark karo. CBTF aksar WIN pehle release karta hai; PLACE baad mein. Pehle lock kiya to PLACE bets forever pending.

Never settle on `CLOSED` / `resulted` **bina** runner `WINNER` — warna void/galat P/L.

CBTF gmids **orphan-void nahi** hote (`is_cbtf_gmid` skip).

### 3.5 Files (copy as-is)

```
cbtf_hr.py
cbtf_api/cbtf_live_poller.py
cbtf_api/cbtf_firestore_live.py
cbtf_api/hr_schedule_catalog.json   # poller writes
cbtf_api/hr_race_details.json
cbtf_api/hr_priority.json
cbtf_api/live_overlay.json          # optional
deploy/swastikgoid-cbtf-hr-poller.service
```

Mirror `vault/files/cbtf_hr.py` if that tree exists on the new panel.

### 3.6 Wire into new userpanel

**Highlight (home Horse list)** — `highlighthome` / `highlighthomePrivate` etid=10 response bytes:

```python
from cbtf_hr import merge_highlight_response_bytes as _cbtf_merge_hl
resp_body = _cbtf_merge_hl(resp_body, etid)
```

Call **after** stone payload (and after stables365 merge if that is on). See `server.py` around highlight cache + live highlight.

**Gamedata / gamedetail** — if `is_cbtf_gmid(gmid)`:

```python
from cbtf_hr import (
    build_gamedata, encrypted_gamedata_response,
    encrypted_gamedetail_response, gmid_from_request,
    is_cbtf_gmid, touch_priority_gmid,
)
touch_priority_gmid(gmid)   # makes poller 0.15s Firestore for this race
# return encrypted_gamedata_response / gamedetail — do not proxy stone
```

On gamedata, schedule settle in a daemon thread (same as old `server.py` ~7196):

```python
from local_bets import process_gamedata_private
n = process_gamedata_private(...)  # when payload already has WINNER
```

**Placebet / live markets** — `local_bets._fetch_addon_hr_markets` + `_fetch_live_sport_markets` addon short-circuit.

**Auto-settle worker** — CBTF path poller-driven; `try_settle_racing_from_external` must **skip** `is_cbtf_gmid`.

### 3.7 systemd (naye server pe)

Copy `deploy/swastikgoid-cbtf-hr-poller.service`, WorkingDirectory/venv paths new panel ke hisaab se.

Required env:

```
CBTF_HR=1
CBTF_URL=https://cbtfexchange.com
CBTF_USER=9676131491
CBTF_PASS=Hjkl1234
CBTF_COUNTRIES=IN
CBTF_FIRESTORE=1
CBTF_SCHEDULE_SEC=60
CBTF_HOT_POLL_SEC=0.6
CBTF_PRIORITY_POLL_SEC=0.15
CBTF_SETTLE_POLL_SEC=0.35
CBTF_SETTLE_WATCH_BEFORE_MIN=5
CBTF_SETTLE_TRAIL_MIN=45
CBTF_HOT_WINDOW_MIN=180
CBTF_HOT_MAX=80
CBTF_PARALLEL=8
CBTF_PRIORITY_TTL=45
CBTF_RELOGIN_MIN=40
```

Exec: `python -u cbtf_api/cbtf_live_poller.py`

---

## 4. Add-on B — Stables365 (legacy, default off)

### 4.1 Kya tha

Stone AU ke **baad** extra tabs:

| Code | cid | Label |
|------|-----|--------|
| ZA | 91003701 | RSA |
| FR | 91003702 | FRA |
| IE | 91003703 | IRE |
| GB | 91003704 | GB |
| US | 91003705 | USA |
| AU | 91003706 | AU |
| IN | 91003723 | IN with Places |

Live stone US/GB/ZA/IE/FR/AU **untouched**. Duplicate labels alag cid se.

### 4.2 Status ab

`STABLES365_SCHEDULE` default **0**. CBTF IN ke baad inject nahi chahiye unless product phir se bole.

Files rakhna:

```
stables365_hr.py
stable_api/stables365_live_poller.py
stable_api/build_hr_schedule_catalog.py
stable_api/hr_schedule_catalog.json
stable_api/hr_race_details.json
deploy/swastikgoid-stables365-poller.service
```

Enable tab: `STABLES365_SCHEDULE=1` + poller + highlight merge **before** CBTF merge.

Creds: `STABLES365_USER=6302980356` `STABLES365_PASS=Mark@1234`

Settle: gamedata WINNER → `process_gamedata_private` (same as CBTF). `is_stables_gmid` TABtouch se skip.

---

## 5. Settle-only — stone/allpanel Horse (etid=10)

Odds **stone feed** se. Humne races add nahi ki. Sirf **result** TABtouch se.

### 5.1 Scope

- Countries: **GB, US, FR, IE, ZA, AU, NZ**
- Codes: thoroughbred **Races** + harness **Trots**
- **Not:** Dogs, CBTF gmids, stables gmids, greyhound, cricket

### 5.2 Match logic

1. Site highlight `highlighthomePrivate?etid=10` se race index: `{gmid, track, cname, race_no, stime}`
2. TABtouch hub scrape: track + country + race number + off time
3. Name match: strip cloth number (`4. Watch The Attitude` → `watch the attitude`), token overlap ≥ ~0.72
4. Stamp:

| Board | Rule |
|-------|------|
| WIN / MATCH_ODDS | 1st horse WINNER, baaki SUSPENDED/CLOSED |
| PLACE / To Be Placed | first **3** placegetters WINNER (field-size vary; TAB first-4 se min 3) |
| Top 2 / Top 3 / Top 4 / Top 5 Finish | first N placegetters WINNER |
| MATCH_BET | race winner agar H2H pair mein ho; warna finish-order H2H (`stamp_match_bet_markets`) |

Helpers: `racing_settle.stamp_racing_winners`, `horse_tabtouch.settle.stamp_place_finish_markets`.

### 5.3 Kab settle

- Dedicated poller every ~45s: `horse_tabtouch/poller.py` → `settle.poll_once()`
- **Plus** main sports auto-settle loop: `local_bets.try_settle_racing_from_external` jab etid=10 and not CBTF

Stone pattern: MATCH_ODDS `SUSPENDED` + saare runners `ACTIVE` + koi WINNER nahi, phir gamedata **status 300** (event gone). Cricket orphan logic isko void kar deti — **HR pe short orphan-void mat chalao**. TABtouch pehle settle kare. Last resort `ORPHAN_VOID_HOURS` (12–24h), not 8-minute HR orphan.

`HR_ORPHAN_VOID_MINUTES` racing_settle mein hai lekin stone HR ke liye **use mat karo** (comment in `racing_settle.py`).

### 5.4 Files

```
horse_tabtouch/__init__.py
horse_tabtouch/scraper.py
horse_tabtouch/settle.py
horse_tabtouch/poller.py
horse_tabtouch/ra_results.py
racing_settle.py
deploy/swastikgoid-hr-tabtouch-poller.service
```

Env: `TABTOUCH_HR_POLL_SEC=45` `TABTOUCH_SKIP_LIVE=0`

HTTP: `curl_cffi` chrome impersonate (datacenter HTML block bypass). `TABTOUCH_IMPERSONATE=chrome124`.

---

## 6. Settle-only — Greyhound (etid=65)

Odds stone se. Extra GH tab inject **nahi**.

### 6.1 GB → ATR

```
greyhound_atr/__init__.py
greyhound_atr/scraper.py
greyhound_atr/settle.py
greyhound_atr/poller.py
greyhound_atr/local_camoufox_poller.py   # Mac fallback only
deploy/swastikgoid-gh-atr-poller.service
```

- Match: track hint + race time/number + winner name vs board runners
- Poll ~45s
- `GH_ATR_SKIP_LIVE=0` on server
- `curl_cffi` chrome impersonate

**GB GH orphan-void mat karo.** ATR result lag karta hai; void = galat refund.

### 6.2 AU/NZ → TABtouch Dogs (primary) + Punters (backup)

```
greyhound_tabtouch/__init__.py
greyhound_tabtouch/scraper.py
greyhound_tabtouch/settle.py
greyhound_punters/__init__.py
greyhound_punters/scraper.py
greyhound_punters/settle.py
greyhound_punters/poller.py
greyhound_punters/cf_bypass.py
deploy/swastikgoid-gh-punters-poller.service
```

Poller `greyhound_punters/poller.py` internally TABtouch Dogs pehle try karta hai, phir Punters.

AWS pe Punters aksar Cloudflare 403. Isliye:

1. TABtouch Dogs hub (no login)
2. Agar AWS pe Punters chahiye: `PUNTERS_COOKIE` (browser `cf_clearance`) ya `PUNTERS_PROXY`
3. Mac camoufox last resort

Env: `GH_PUNTERS_POLL_SEC=20`

### 6.3 Wire in `local_bets`

`try_settle_racing_from_external` (etid=65):

```
winner = try_au_nz_gh_winner_for_gmid(...)   # TAB Dogs then Punters
if not winner:
    winner = try_atr_winner_for_gmid(...)    # GB ATR
then stamp_racing_winners + settle open bets
```

Greyhound: **never orphan-void**.

---

## 7. Shared racing settle (`racing_settle.py`)

Iske bina HR/GH bets Current Bets pe atke rehte hain.

Must port:

- `is_racing_etid` → `{10, 65}`
- `strip_runner_label` / `_token_overlap`
- `is_win_family_market` → MATCH_ODDS, WIN, MATCH_BET, dtype 12
- `is_dead_racing_market` — stone post-race: SUSPENDED + gscode 0 + dead odds + no WINNER
- `racing_effective_feed_gone` — status 300 OR win board dropped OR all boards dead
- `stamp_racing_winners` / `stamp_match_bet_markets`
- Optional `fetch_racing_api_winner_nat` (keep `RACING_API_SETTLE=0`)

**Horse WIN book:** har runner book karo (cricket 2-way jaisa nahi). `local_bets` mein etid 10/65 WIN exposure path.

Places: staff/auto stamp `horse_tabtouch.settle.stamp_place_finish_markets` — Top-N boards.

---

## 8. `local_bets.py` hooks (naye panel mein ye functions chahiye)

Purane file se **copy/adapt** (mirror `vault/files/local_bets.py` if used):

| Function | Role |
|----------|------|
| `_fetch_addon_hr_markets` | CBTF/stables gamedata, never stone |
| `_fetch_live_sport_markets` | addon short-circuit pehle |
| `process_gamedata_private` | WINNER payload → settle bets |
| `try_settle_racing_from_external` | TAB / ATR / Punters from auto-settle loop |
| `void_orphan_sports_event` | skip CBTF; skip GH; stone HR long orphan only |
| WIN exposure for etid 10/65 | full field book |

Auto-settle worker (`start_sports_settle_worker` / `run_auto_settle_pass`) har tick racing gmids pe `try_settle_racing_from_external` call kare.

---

## 9. `server.py` (or new panel API gateway) hooks

Search old `server.py` for these call sites and port:

1. **Highlight cache + live highlight etid=10**  
   `stables365_hr.merge_highlight_response_bytes` (if enabled)  
   then `cbtf_hr.merge_highlight_response_bytes`

2. **gamedata / gamedataPrivate / gamedetail**  
   `is_cbtf_gmid` → CBTF builders + `touch_priority_gmid` + optional settle thread  
   `is_stables_gmid` → stables builders (if enabled)

3. **Do not** apply CBTF/stables merge to cricket/football/tennis/GH highlights.

Highlight etids that were preloaded: `"4", "1", "2", "8", "10", "65"`.

---

## 10. systemd units to enable on new live host

WorkingDirectory / venv / EnvironmentFile **naye panel ke path** se replace karo.

| Unit | Script | Need |
|------|--------|------|
| `…-cbtf-hr-poller` | `cbtf_api/cbtf_live_poller.py` | **required** (IN add-on + settle) |
| `…-hr-tabtouch-poller` | `horse_tabtouch/poller.py` | **required** (stone HR settle) |
| `…-gh-atr-poller` | `greyhound_atr/poller.py` | **required** (GB GH settle) |
| `…-gh-punters-poller` | `greyhound_punters/poller.py` | **required** (AU/NZ GH; TAB Dogs inside) |
| `…-stables365-poller` | `stable_api/stables365_live_poller.py` | only if `STABLES365_SCHEDULE=1` |

Python deps: `curl_cffi` (TAB/ATR), Firestore client used by `cbtf_firestore_live.py`, existing `local_bets` DB.

---

## 11. Never-again rules (galat port = galat P/L)

1. Stone US/GB/ZA/IE/FR/AU highlight rows **mutate mat karo**.
2. CBTF **sirf IN**. Baaki CBTF countries poll mat karo.
3. Clock-suspend **sirf off time pe**. OPEN CBTF live se.
4. Suspend lag (50–60s) wapas mat laana — unfair bets.
5. JS-safe gmid/mid (`91…` / `92…`). Raw CBTF ids mobile pe tootenge.
6. WIN settle karke PLACE ko “done” mat mark karo.
7. `CLOSED` without `WINNER` se settle/void mat karo.
8. CBTF / GH **orphan-void nahi**.
9. TABtouch **Dogs ≠ Races/Trots**. Alag packages.
10. Cricket fancy / football suspend logic racing pe mat chalao.
11. Addon gmid pe stone `gamedataPrivate` mat lo (galat/empty board).
12. Stables365 default **off** unless product explicitly on kare.
13. **Orphan void / wrong-race / PLACE-skip** — section **16** ke saare fixes bina port mat chalao (warna “autosettle lagi lekin galat / incomplete”).

---

## 12. Implementation order (naye live userpanel)

Naye codebase pe **isi order** mein lagao. Ek step verify, phir agla.

0. **Copy shared** `racing_settle.py` + `local_bets` racing hooks (`_fetch_addon_hr_markets`, `try_settle_racing_from_external`, orphan skips, WIN book for 10/65).
1. **Wire highlight + gamedata** for CBTF (`cbtf_hr.py` + poller + Firestore + creds). Home pe `IN with Places` dikhe, timings IST, click pe boards.
2. **Clock suspend + Firestore status** — off time pe saari markets SUSPEND; OPEN CBTF jaisa.
3. **CBTF settle** — WINNER → `process_gamedata_private`; WIN+PLACE dono.
4. **TABtouch HR poller** — stone GB/US/FR/IE/ZA/AU/NZ WIN + Places + MATCH_BET.
5. **GH ATR poller** — GB greyhound.
6. **GH TABtouch Dogs + Punters poller** — AU/NZ greyhound.
7. **Stables365** sirf tab jab explicitly chahiye (`STABLES365_SCHEDULE=1`).
8. Smoke: placebet addon gmid, Exp, Current Bets pending until result, statement rem, no settle on other sports.
9. **Section 16** ke orphan/PLACE/MATCH_BET/wrong-race/CF fixes bina “done” mat samjho — pehle server pe yahi se perfect hua.

### Verify checklist

Full parity list → **§16F**. Short:

- [ ] Home Horse: stone + `IN with Places` (CBTF)
- [ ] IN: live boards, clock SUSPEND at off, WIN+PLACE both settle
- [ ] Stone HR: WIN + Places Top-N + MATCH_BET; no short orphan void
- [ ] GH GB ATR + GH AU/NZ TAB Dogs; GH never orphan-void
- [ ] No wrong-horse / cloth-only / track-only settle
- [ ] Cricket/football/casino untouched

---

## 13. Purane Swastik file map (copy list)

```
# Add-on CBTF
cbtf_hr.py
cbtf_api/cbtf_live_poller.py
cbtf_api/cbtf_firestore_live.py
cbtf_api/README.md

# Add-on stables365 (optional)
stables365_hr.py
stable_api/stables365_live_poller.py
stable_api/README.md

# Stone HR settle
horse_tabtouch/
racing_settle.py

# Greyhound
greyhound_atr/
greyhound_punters/
greyhound_tabtouch/

# Host glue (port, don’t blind-overwrite whole new panel)
server.py          # highlight merge + gamedata intercept
local_bets.py      # addon fetch + racing settle + orphan rules

# systemd
deploy/swastikgoid-cbtf-hr-poller.service
deploy/swastikgoid-hr-tabtouch-poller.service
deploy/swastikgoid-gh-atr-poller.service
deploy/swastikgoid-gh-punters-poller.service
deploy/swastikgoid-stables365-poller.service
```

Vault copies: `vault/files/cbtf_hr.py`, `vault/files/stables365_hr.py`, `vault/files/racing_settle.py`, `vault/files/local_bets.py`, `vault/files/server.py`.

---

## 14. Env cheat-sheet (naye `.env`)

```bash
# CBTF IN add-on
CBTF_HR=1
CBTF_URL=https://cbtfexchange.com
CBTF_USER=9676131491
CBTF_PASS=Hjkl1234
CBTF_COUNTRIES=IN
CBTF_FIRESTORE=1

# Stables365 add-on (keep off)
STABLES365_SCHEDULE=0
STABLES365_IN_PLACES=0
STABLES365_USER=6302980356
STABLES365_PASS=Mark@1234

# TABtouch stone HR
TABTOUCH_BASE=https://www.tabtouch.com.au
TABTOUCH_HR_POLL_SEC=45
TABTOUCH_SKIP_LIVE=0

# Greyhound
ATR_GH_BASE=https://greyhounds.attheraces.com
GH_ATR_POLL_SEC=45
GH_ATR_SKIP_LIVE=0
GH_PUNTERS_POLL_SEC=20
PUNTERS_BASE=https://www.punters.com.au
# PUNTERS_COOKIE=
# PUNTERS_PROXY=

# Optional official API
RACING_API_SETTLE=0

# Highlight URLs if new panel is not on 2928/8000
# HR_HIGHLIGHT_URL=https://<new-domain>/api/front/highlighthomePrivate?etid=10
# GH_HIGHLIGHT_URL=https://<new-domain>/api/front/highlighthomePrivate?etid=65
```

Pollers highlight JSON se gmid↔track map banate hain. Naya domain alag port pe ho to `HR_HIGHLIGHT_URL` / `GH_HIGHLIGHT_URL` set karo, warna wo `127.0.0.1:2928` / `:8000` / `swastikgoid.com` try karte hain.

---

## 15. Short “kaise kiya tha” (history)

1. Stone/allpanel HR+GH list pehle se scrape se aa rahi thi; **result/WINNER nahi** aa raha tha → bets atki.
2. Result sites connect kiye: **TABtouch** (HR world + GH AU/NZ Dogs), **ATR** (GH GB), **Punters** backup (CF issues).
3. India HR Places stone pe missing/weak → **CBTF** scrape: login, schedule, Firestore odds, results API, synthetic gmids, highlight inject, clock-suspend, WIN+PLACE settle.
4. Pehle **stables365** se extra countries + IN with Places try hua; baad mein default off, CBTF IN raha.
5. Har source **alag package** + **alag poller** + “do not touch other sports” — isliye cricket settle racing se mix nahi hua.
6. Autosettle “laga” ke baad bhi kai bugs aaye (orphan void, PLACE skip, wrong race, CF block) — section **16** ke fixes ke baad HR+GH settle **perfect** hua. Naye panel pe wahi fixes **zaroori**.

Is file ke bina naya panel pe sirf stone list dikhegi: **IN add-on nahi, autosettle nahi.**

---

## 16. Post-autosettle bugs + fixes (bina inke settle “almost” hi rahega)

Goal: **purane AWS Swastik pe jo chalta tha wahi** — Horse + Greyhound add-on/list + har market ki autosettle, pehle jaisi. Neeche woh issues hain jo autosettle ON hone ke **baad** aaye, aur unka final fix.

### 16A. Orphan void (sabse dangerous)

| # | Bug (kya hota tha) | Root cause | Fix (port karna hai) |
|---|-------------------|------------|----------------------|
| O1 | Race khatam, feed `status=300` / board dead → bets **void/cancel** (exposure clear, A/C pe won/lost nahi) | Cricket-style `void_orphan_sports_event` racing pe bhi short orphan (5–8 min `HR_ORPHAN_VOID_MINUTES`) chala | **CBTF:** `is_cbtf_gmid` → orphan return 0. **GH etid=65:** hamesha return 0. **Stone HR etid=10:** short HR orphan **mat** — sirf long `ORPHAN_VOID_HOURS` abandoned-race net |
| O2 | CBTF board `CLOSED` / `gscode=0` bina `WINNER` → Swastik bets cancel | `_market_winning_sids` hard-closed + gscode0 → `set()` void | CBTF gmid pe `CLOSED` bina explicit `WINNER` → `return None` (void mat) |
| O3 | Stone HR: MATCH_ODDS `SUSPENDED` + saare `ACTIVE` + no WINNER → cricket grader refuse; phir orphan void | Racing “dead board” cricket orphan se pehle resolve hona chahiye | `racing_settle.is_dead_racing_market` + `racing_effective_feed_gone`; pehle TABtouch stamp, orphan last resort |

**Code:** `local_bets.void_orphan_sports_event`, `_market_winning_sids` CBTF guard, `racing_settle.py` header comments.

### 16B. CBTF IN — settle skip / incomplete / suspend lag

| # | Bug | Root cause | Fix |
|---|-----|------------|-----|
| C1 | CBTF site pe unka bet settle, Swastik pe open | Unka ledger ≠ hamara DB; scrape odds ≠ settle engine | Firestore/results pe runner `gstatus=WINNER` → `process_gamedata_private` |
| C2 | `getMarketEventResults` aksar empty; REST-only se WINNER miss | IN pe results API unreliable | Primary = **Firestore dense poll** after off (`CBTF_SETTLE_POLL_SEC≈0.35`, trail ~45 min); REST backup + fuzzy name (`1.AAA` ↔ `AAA`) |
| C3 | WIN settle ho gaya, **PLACE bets forever pending** | `SETTLED_GMIDS` pehle WIN pe lock | Jab tak **MATCH_ODDS + PLACE** dono pe WINNER na ho, gmid lock mat; `_boards_waiting_for_winner` |
| C4 | WINNER stamp ke baad live sync wipe → settle skip | `build_gamedata` live Firestore poll winners uda deta | Settle path: `inject_details_row` + `build_gamedata(..., live_status=False)` |
| C5 | Race off pe CBTF suspend 50–60s late → unfair bets | Poll lag | `_force_suspend_markets_at_off` — scheduled IST off pe clock SUSPEND; OPEN abhi bhi CBTF live se |
| C6 | Off ke baad WIN/PLACE board drop → stale OPEN | CBTF publish band | `_merge_keep_missing_boards` — drop bina WINNER → SUSPEND; prior WINNER preserve |
| C7 | `CLOSED`/`resulted` bina WINNER pe void/settle try | Galat signal | Sirf explicit runner `WINNER`; warna SUSPEND mirror |
| C8 | Mobile placebet fail / wrong mid | Raw CBTF marketId > JS safe int | Synthetic mid `92xxxxxxx`, gmid `91xxxxxxx` |
| C9 | Priority page pe status lag | Hot poll 0.6s slow for open race | `touch_priority_gmid` → priority poll ~0.15s Firestore |
| C10 | Empty Firestore flicker soft-SUSPEND | Fail overwrite last good | Keep last good snapshot |

### 16C. Stone/allpanel Horse (TABtouch) — markets skip / wrong horse

| # | Bug | Root cause | Fix |
|---|-----|------------|-----|
| H1 | WIN settle, **Places / Top 2–5** open | Sirf winner stamp | `stamp_place_finish_markets` — PLACE→Top3, Top2/3/4/5 → first N; `place_nats` from TAB placings enrich |
| H2 | **MATCH_BET** skip / galat | Race winner alone se H2H nahi | `stamp_match_bet_markets(finish_order)`; optional RA enrich; pair mein na ho to leave; dead-heat skip |
| H3 | Cloth-only settle → **galat ghora** (race_no drift) | Stone race_no ≠ TAB race_no | Winner **NAME** field mein hona zaroori; cloth alone skip until `enrich_winner_name` |
| H4 | Ambiguous 2 winners same track → galat settle | Multiple TAB rows score close | Ambiguity → **skip** (log), wait next poll |
| H5 | Race highlight se hat gaya → settle skip | Open bets ke liye track miss | Open bets query + `event_name` fallback; empty track+cname hi skip |
| H6 | AU domestic TAB (`Ballarat` no `- AUS`) miss | Country parse fail | No suffix → country **AU** |
| H7 | Trots/harness skip | Sirf Races hub | Hub `code=Races` **aur** `code=Trots`; Dogs kabhi nahi |
| H8 | Name mismatch US/CA transliteration | Threshold 0.72 too tight | Overlap ≥ **0.65** + ambiguity guard |
| H9 | `process_gamedata_private` 0 bets → Places/MATCH_BET atke | Stamp path miss | Fallback `_settle_gmid_match_by_winner_nats` winner + each place nat + MATCH_BET WINNER section |
| H10 | Addon CBTF/stables gmid pe TABtouch chal gaya | Wrong source | `_is_addon_gmid` → TABtouch skip |
| H11 | Staff Places redeclare live wipe | Snapshot merge | Places + `manualDecision` merge protect (`_is_racing_places_mname`) |
| H12 | WIN book cricket 2-way jaisa → galat Exp | Peer-sid book | etid 10/65: **full field** runners book (`_racing_match_runner_sids`) |

### 16D. Greyhound — CF, wrong race, orphan

| # | Bug | Root cause | Fix |
|---|-----|------------|-----|
| G1 | AU/NZ AWS pe Punters 403 → kabhi settle nahi / orphan temptation | Cloudflare Turnstile | **Primary = TABtouch Dogs**; Punters backup + optional `PUNTERS_COOKIE`/`PROXY`; **GH orphan-void never** |
| G2 | Track-only / race_no match → **dusri race** settle (e.g. Hobart) | Winner field check nahi | Winner MUST be in **this gmid’s runners** (overlap ≥ 0.72); no runners → no settle |
| G3 | Ambiguous two winners → wrong pick | Close scores | Skip until clear |
| G4 | GB GH ATR lag → orphan void | Same cricket orphan | etid=65 void_orphan **hard return 0** |
| G5 | Dogs hub se HR Trots mix | Shared TAB helpers | `greyhound_tabtouch` alag; Races/Trots paths never call for GH |
| G6 | Highlight race gone, open bets remain | Index only live highlight | Open etid=65 bets query + event_name/track match |
| G7 | Name-only when markets empty | Feed gone after result | `_settle_gmid_match_by_winner_nats` fallback after stamp fail |

### 16E. Shared settle engine gaps

| # | Bug | Fix |
|---|-----|-----|
| S1 | Live poll thins markets → WINNER section drop | `_merge_game_markets_by_mid` — never drop WINNER/CLOSED over thin live |
| S2 | Feed gone but snapshot had WIN board | `live_missing_win_board` → treat feed gone → external settle path |
| S3 | MATCH_BET stamp when winner not in H2H pair | `stamp_racing_winners` MATCH_BET only if pair hit; else finish-order helper |
| S4 | Result popup Places multi-winner | `_is_racing_places_mname` + persist full place list / `result_nat` |
| S5 | Crex/Flashscore cricket MO racing pe | Racing etid pe Crex MO mat; external TAB/ATR/CBTF pehle |

### 16F. “Pehle jaisa perfect” — server pe kya chalna chahiye

Naye live userpanel pe ye **sab** pehle ki tarah ON:

| Piece | Service / path | Must |
|-------|----------------|------|
| CBTF IN add-on list + odds + clock suspend + WIN/PLACE settle | `swastikgoid-cbtf-hr-poller` (+ site gamedata wire) | Yes |
| Stone HR WIN + Places Top-N + MATCH_BET | `swastikgoid-hr-tabtouch-poller` | Yes |
| GH GB ATR | `swastikgoid-gh-atr-poller` | Yes |
| GH AU/NZ TAB Dogs (+ Punters backup) | `swastikgoid-gh-punters-poller` | Yes |
| Orphan guards O1–O3 | `local_bets.void_orphan_sports_event` | Yes |
| Stables365 inject | optional, default off | Only if product on |

**User-visible parity checklist (perfect = sab pass):**

- [ ] Home Horse: stone countries + **IN with Places** (CBTF)
- [ ] IN race: boards live; off IST pe sab SUSPEND; unfair late-open nahi
- [ ] IN result: WIN phir PLACE dono auto-settle; Current Bets clear; Exp/wallet theek
- [ ] Stone GB/US/FR/IE/ZA/AU/NZ (+ Trots): WIN + PLACE/Top-N + MATCH_BET settle
- [ ] Galat ghora / ambiguous → skip, void nahi
- [ ] GH GB: ATR winner settle; orphan void nahi
- [ ] GH AU/NZ: TAB Dogs settle (Punters backup); CF pe stuck orphan nahi
- [ ] Race highlight se hatne ke baad bhi open bets settle
- [ ] Cricket/football/casino settle **untouched**
- [ ] Koi CBTF/GH bet short orphan-void se cancel nahi

### 16G. Implementer note

Sirf “poller copy” kaafi nahi. Purane server pe settle tab perfect hua jab:

1. packages + systemd + env/creds, **aur**
2. `server.py` highlight/gamedata intercept, **aur**
3. `local_bets` racing + **orphan/WINNER/Places/MATCH_BET** guards (ye section), **aur**
4. `racing_settle.py` shared stamps

Bina **16A–16E** ke wapas wahi bugs aayenge: void before result, PLACE pending, wrong horse, AU miss, GH never settle.
