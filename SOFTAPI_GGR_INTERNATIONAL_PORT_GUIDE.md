# SoftAPI GGR International Casino — Port / Implementation Guide

**Purpose:** Another Cursor agent (or developer) can follow this guide in a **different codebase** (where `swastikgoid.com` userpanel is now served) and activate the **same SoftAPI / GGR international games** that were live on the Swastik userpanel: **Slots, Crash/Aviator, Live Casino International**, plus **balance sync** and **A/C Statement** for third-party bets.

**Do not invent a new SoftAPI client.** Prefer copying the proven Swastik module `softapi.py` + wiring hooks in the front API server.

**Source of truth (this repo):**
| Piece | Path |
|-------|------|
| Core SoftAPI module | `softapi.py` (~2300 lines) |
| Front API wiring | `server.py` → `_softapi_front_handler`, `/api/softapi/notify`, `/api/softapi/session-end` |
| Smoke test | `tools/softapi_smoke.py` |
| Slot provider scrub | `static/js/slot-provider-fix.js` |
| Slot launch UX | `static/js/slot-list-launch-fix.js` |
| Crash list | `static/js/aviator-list-fix.js` |
| Live casino list | `static/js/live-casino-list-fix.js` |
| TP statement popup | `static/js/account-statement-tp-direct-fix.js` |
| Wallet chip sync (launch) | `local_bets.py` → `_sync_leaf_wallet_chip_pl` |
| TP statement grouping | `local_bets.py` → `_group_tp_casino_statement_rows` |
| Vault mirror | `vault/files/softapi.py`, `vault/files/server.py`, `vault/files/static/js/...` |

---

## 0. What “done” looks like

After porting, on the **live userpanel domain**:

1. **`/slot-list`** shows SoftAPI brands only: **JILI, Spribe, InOut, MAC 88, 9wickets** (ghost scraped chips like Amigo/EGT hidden).
2. Clicking a SoftAPI slot opens a real SoftAPI game URL (not Demo).
3. **`/aviator-list`** (and home crash/international tiles that call `casino/aviatorlist`) show crash games (Spribe Aviator, etc.) and launch via SoftAPI.
4. **`/live-casino-list`** International CS tabs: **Creedroomz, Evolution, EZUGI, MAC 88** load SoftAPI tables (not empty `t1`).
5. **Header Balance** before launch matches site wallet; during SoftAPI play, balance updates from SoftAPI **notify**; on EXIT, session folds cleanly.
6. SoftAPI **GGR wallet** is checked on launch; if GGR &lt; player balance, credit is **capped** (default) so game does not open at ₹0.
7. Settled SoftAPI bets appear in **A/C Statement** (third-party rem + result popup).
8. SoftAPI can POST to a **public HTTPS** callback: `https://<DOMAIN>/api/softapi/notify`.

---

## 1. Credentials (use exactly these unless operator changed them)

| Env / constant | Value | Notes |
|----------------|-------|--------|
| `SOFTAPI_BASE` | `https://igamingapis.live/api/v1` | Trailing slash stripped |
| `SOFTAPI_TOKEN` | `1ceb988a26ca0f567c801bd6936cce64` | Query `token=` on GET; also inside launch encrypt payload |
| `SOFTAPI_SECRET` | `628cf8f36365bf3ce480b54018d3c02b` | **Must be exactly 32 chars** — AES-128-ECB key |
| `SOFTAPI_CURRENCY` | `INR` | **Never** send `₹` / `Rs` — SoftAPI returns “Authentication failed” |
| `SOFTAPI_LANGUAGE` | `en` | |
| `SOFTAPI_CAP_LAUNCH_TO_GGR` | `1` (default ON) | Cap launch credit to GGR−1 when GGR &lt; header bal. Set `0` to hard-fail instead |
| `SOFTAPI_CALLBACK_URL` | `https://swastikgoid.com/api/softapi/notify` | Must be public HTTPS SoftAPI can reach (not localhost) |
| `SOFTAPI_RETURN_URL` | optional | Else derive from Referer (`/slot-list`, `/aviator-list`, `/live-casino-list`) |
| `SOFTAPI_PUBLIC_BASE` / `PUBLIC_BASE_URL` | `https://swastikgoid.com` | Absolute icon URLs / return base |
| `SITE_DOMAIN` | `swastikgoid.com` | Fallback when localhost detected in URLs |
| `SOFTAPI_CACHE_TTL_SEC` | `300` | Providers/games cache |
| `SOFTAPI_CACHE_FILE` | `.softapi_games_cache.json` (project root) | Disk warm for cold workers |
| `SOFTAPI_AVIATOR_EXCLUDE_PIDS` | `140` (default) | Exclude MAC 88 from crash list if needed |

**Configured check:** `bool(TOKEN and SECRET and len(SECRET) == 32)`.

**Ops prerequisites (outside code):**
1. SoftAPI panel: brands activated (JILI, Spribe, InOut, MAC 88, 9wickets, Creedroomz, Evolution, Ezugi).
2. **Server egress IP whitelisted** on SoftAPI (launch fails with IP / not whitelisted otherwise).
3. SoftAPI **GGR wallet funded** (else Low GGR / ₹0 open).
4. SoftAPI notify URL pointed at live domain callback.

---

## 2. Brands / surfaces (exact mapping)

### Slots (`/slot-list`) — `_SLOT_LIST_BRAND_IDS`
| brand_id | Name |
|----------|------|
| 49 | JILI |
| 57 | Spribe |
| 112 | InOut |
| 140 | MAC 88 |
| 141 | 9wickets |

### Live Casino International (`/live-casino-list`) — `_LIVE_CASINO_SOFTAPI_BRANDS`
| brand_id | Name | sno |
|----------|------|-----|
| 143 | Creedroomz | 111 |
| 58 | Evolution | 115 |
| 78 | EZUGI | 116 |
| 140 | MAC 88 | 118 |

Legacy CS ctype → SoftAPI brand (`_LIVE_CS_TO_SOFTAPI_BRAND`):
- `24 → 143` Creedroomz  
- `5 → 58` Evolution  
- `1 → 78` EZUGI  

### Live-only (must NOT appear on slot provider chips)
`143, 58, 78` → `_LIVE_ONLY_BRAND_IDS`

### Provider codes (statement / admin)
```
49→jilli, 57→av, 58→evo, 78→ezugi, 112→inout, 140→mac88, 141→9wickets, 143→bc
```

### Own LC tabs (NOT SoftAPI — leave alone)
ctype `4, 45, 52, 19` (Our Casino / VIP / Premium / Virtual).

### Unavailable CS (old list, not on SoftAPI account)
CockFight (6), Red Carat (42), Jacktop (43) — do not wire as SoftAPI.

---

## 3. SoftAPI HTTP API (operator)

Base: `https://igamingapis.live/api/v1`

| Call | Method | Path | Auth |
|------|--------|------|------|
| Providers | GET | `/providers?token=TOKEN` | token query |
| Games | GET | `/games?token=TOKEN&brand_id=N&limit=&offset=` | token query |
| GGR balance | GET | `/ggr-balance?token=TOKEN` | → `data.wallet` |
| Launch | POST | `SOFTAPI_BASE` (root) | JSON `{ "token": TOKEN, "payload": "<AES b64>" }` |

### Launch encrypt payload (AES-128-ECB, PKCS7 pad, base64)
```json
{
  "user_id": <POSITIVE INT — site users.id ONLY, never uname letters>,
  "balance": <float launch credit>,
  "game_uid": "<SoftAPI game_uid / our gmid>",
  "token": "<SOFTAPI_TOKEN>",
  "timestamp": <ms epoch>,
  "return": "https://DOMAIN/slot-list|aviator-list|live-casino-list",
  "callback": "https://DOMAIN/api/softapi/notify",
  "currency_code": "INR",
  "language": "en"
}
```

**Crypto:** PyCryptodome `AES.new(SECRET.encode(), AES.MODE_ECB)` — same for encrypt + decrypt of notify `payload`.

Success launch: SoftAPI `code == 0` and `data.url` is play URL. Treat error-page URLs (`authentication failed`, `please login`, `low ggr`) as failure even if URL present.

---

## 4. Copy these files into the other project

### Required
1. **Copy entire** `softapi.py` to the other project root (or same import path as the Flask/FastAPI app).
2. Ensure dependency: **`pycryptodome`** (`from Crypto.Cipher import AES`).
3. Wire front casino APIs (next section).
4. Copy JS fixes under `static/js/` and inject them into the SPA shell the same way Swastik does (`LOCAL_SCRIPTS` / deferred loader).

### Strongly recommended
- `tools/softapi_smoke.py` — verify providers + GGR + encrypt before go-live.
- `static/js/slot-provider-fix.js`
- `static/js/slot-list-launch-fix.js`
- `static/js/aviator-list-fix.js`
- `static/js/live-casino-list-fix.js`
- `static/js/slot-lock-popup-fix.js` (demo block messaging)
- `static/js/account-statement-tp-direct-fix.js` (TP result popup)
- Port TP statement helpers from `local_bets.py` if statement rem/popup needed.

### SoftAPI → DB assumptions (adapt if schema differs)
`softapi.py` imports:
- `db.get_conn`
- `db` user helpers (via server for launch session)
- `local_bets._sync_leaf_wallet_chip_pl` on **launch only** (`sync_header=True`)

If the other codebase has different module names, patch those import points only — do not rewrite SoftAPI protocol logic.

Tables SoftAPI creates/uses:
```sql
-- SoftAPI in-play wallet split (remainder on-site + credit in SoftAPI)
CREATE TABLE IF NOT EXISTS softapi_wallet_state (
  user_id BIGINT PRIMARY KEY,
  remainder NUMERIC(18,2) NOT NULL DEFAULT 0,
  last_credit NUMERIC(18,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Third-party bets for A/C Statement
CREATE TABLE IF NOT EXISTS third_party_casino_bets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL,
  provider_code VARCHAR(64) NOT NULL,
  external_bet_id VARCHAR(128) NOT NULL,
  game_name TEXT,
  stake NUMERIC(18,2) DEFAULT 0,
  profit NUMERIC(18,2),
  status VARCHAR(32) DEFAULT 'settled',
  bet_json JSONB,
  gmid TEXT,
  mid TEXT,   -- MUST be TEXT (SoftAPI round ids overflow BIGINT)
  placed_at TIMESTAMPTZ DEFAULT NOW(),
  settled_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_tp_casino_user_provider_ext
  ON third_party_casino_bets (user_id, provider_code, external_bet_id);
```

Also needs `users.balance`, `users.exposure`, `users.is_demo_user`, `users.uname`, `users.status`.

---

## 5. Front API wiring (must intercept these names)

In Swastik: `server.py` → `_softapi_front_handler(name)` before scraped/proxy fallthrough.

Intercept when SoftAPI is `configured()`:

| Front API name | SoftAPI function | Notes |
|----------------|------------------|-------|
| `casino/alllist` / `get_casino_list` | `alllist_payload()` | Own LC + SoftAPI international CS |
| `casino/providerlist` | `providerlist_payload(surface)` | `surface=slot` vs `live` from Referer / body |
| `casino/catlist` | `catlist_payload(pid, surface)` | Skip own LC pids `4,45,52,19` |
| `casino/slotlist` | `slotlist_payload(cid)` | Games for category / brand |
| `casino/tablist` | `tablist_payload(ctype)` | Only if `is_softapi_live_ctype` — else fall through |
| `casino/tablelist` / `get_casino_table_list` | `tablelist_payload(gmid)` | Only SoftAPI gmids; never Our Casino cid=4 |
| `casino/aviatorlist` | `aviatorlist_payload()` | Crash list |
| `casino/launch` | `launch_payload(...)` | **Only if** `is_softapi_launch(req)` — else leave other launch paths alone |

### Launch handler rules (critical)
1. Resolve **real logged-in user** from session/token — never trust client `user_id`.
2. **Block Demo** users (`is_demo_user` / uname `demo` / demo token) with:  
   `"Not available on Demo account. Please Login."`
3. SoftAPI `user_id` / member = **`str(int(users.id))`** digits only (uname letters rejected by SoftAPI).
4. `return_url` / `callback_url` must be public HTTPS.
5. Response shape SPA expects: `{ success, msg, status, data: "<game url string>" }` wrapped in site crypto `api_response` if the SPA decrypts front APIs.

### Dedicated routes
```
POST|GET|OPTIONS  /api/softapi/notify     → softapi.handle_notify(body) → plain "OK" 200 fast
POST|OPTIONS      /api/softapi/session-end → softapi.fold_softapi_session(uid)
```

Notify may send encrypted `{ "payload": "..." }` — decrypt with `softapi_decrypt`. Always return **HTTP 200** `"OK"` quickly (idempotent on `serial_number`).

---

## 6. Balance sync / GGR — how it works (implement exactly)

### 6.1 Before launch — header sync
```
bal, exp, avail = _user_available_balance(user_id, sync_header=True)
header_bal = max(0, round(bal, 2))
launch_bal = header_bal
```
`sync_header=True` calls `local_bets._sync_leaf_wallet_chip_pl` so SoftAPI credit matches **site header Balance** (chip + P/L), not a stale DB number.

**Never** call chip-sync on notify (would resurrect full bal while SoftAPI holds credit).

### 6.2 GGR check
```
ggr_wallet = float(fetch_ggr() or 0)
ggr_cap = max(0, round(ggr_wallet - 1.0, 2)) if ggr_wallet > 0 else 0
```
If `launch_bal > ggr_cap`:
- Default (`SOFTAPI_CAP_LAUNCH_TO_GGR=1`): set `launch_bal = ggr_cap`, keep remainder on site.
- Else: return error “SoftAPI GGR balance too low… Top up SoftAPI GGR.”
If header &gt; 0 but launch_bal ≤ 0 after cap: refuse (would open at ₹0.00).

### 6.3 After successful SoftAPI launch URL
```
remainder = header_bal - launch_bal
_set_softapi_wallet_state(user_id, remainder=remainder, last_credit=launch_bal)
_set_user_balance(user_id, remainder + launch_bal)  # header still equals header_bal
```
SoftAPI holds `launch_bal` inside the game; site stores split in `softapi_wallet_state`.

### 6.4 During play — SoftAPI notify
`credit_amount` = SoftAPI wallet **absolute after** the bet/win (**not a delta**).
```
rem = softapi_wallet_state.remainder
_set_softapi_wallet_state(user_id, remainder=rem, last_credit=credit_amount)
_set_user_balance(user_id, rem + credit_amount)
```
Also `_record_tp_bet` → `third_party_casino_bets` (skip zero stake+win acks; unique on user+provider+external_bet_id).

### 6.5 EXIT / session-end
```
folded = rem + last_credit
_set_user_balance(user_id, folded)
clear softapi_wallet_state
```
Call this from `/api/softapi/session-end` and from slot chrome EXIT handlers so chip-sync does not read empty state mid-play incorrectly.

### Mental model
```
Site header Bal  ≈  softapi_wallet_state.remainder  +  SoftAPI in-game credit
GGR wallet       =  SoftAPI operator pool that must cover launch credit
```

---

## 7. Client JS (SPA compatibility)

Inject (with cache-bust `?v=...`) on userpanel pages:

| Script | Job |
|--------|-----|
| `slot-provider-fix.js` | Hide non-SoftAPI slot chips until SoftAPI providerlist ready; map SoftAPI pids |
| `slot-list-launch-fix.js` | Launch UX / iframe / return handling |
| `aviator-list-fix.js` | Crash list click → SoftAPI launch |
| `live-casino-list-fix.js` | International CS aspect / list fixes |
| `slot-lock-popup-fix.js` | Demo lock messaging |
| `account-statement-tp-direct-fix.js` | TP rem click → result overlay (19-digit mid as **string**) |

**SPA rules already handled in SoftAPI payloads:**
- Slot list images: `cid == 12` and `imgpath` must be absolute `https://` CDN URL (or SPA breaks icons).
- Live tablist/tablelist: always return `data.t1` array (never null — SPA crashes).
- Launch `data` = URL **string**.

---

## 8. Implementation checklist (other codebase)

Copy this into the other Cursor chat as the task list:

- [ ] Copy `softapi.py`; set env defaults OR `.env` with TOKEN/SECRET/BASE/CURRENCY=`INR`
- [ ] Install `pycryptodome`
- [ ] Ensure `db.get_conn` + `users` columns exist; create `softapi_wallet_state` + `third_party_casino_bets` (mid/gmid TEXT)
- [ ] Wire `_softapi_front_handler` equivalents for alllist/providerlist/catlist/slotlist/tablist/tablelist/aviatorlist/launch
- [ ] Add `/api/softapi/notify` and `/api/softapi/session-end`
- [ ] Port or stub `_sync_leaf_wallet_chip_pl` for launch header sync
- [ ] Inject SoftAPI JS fixes into SPA shell
- [ ] Whitelist server IP on SoftAPI; confirm GGR &gt; 0
- [ ] Set `SOFTAPI_CALLBACK_URL=https://<live-domain>/api/softapi/notify` and verify SoftAPI panel callback
- [ ] Run `tools/softapi_smoke.py` then `--launch` from the **server** IP
- [ ] Manual QA: slot open, Aviator open, live CS tab, Demo blocked, balance after bet, EXIT fold, A/C Statement rem

---

## 9. Smoke / QA commands

From project root (with TOKEN/SECRET in env):

```bash
python tools/softapi_smoke.py
python tools/softapi_smoke.py --launch   # needs whitelist + GGR
```

Expect:
- providers count &gt; 0
- slot pids include 49 (JILI); live brands 58/78/143 **not** in slot list
- `ggr-balance` `code=0`, wallet &gt; 0 for launches
- encrypt round-trip OK

Manual:
1. Login **real** user (not Demo) with balance.
2. `/slot-list` → JILI game → play URL opens; header bal consistent.
3. `/aviator-list` → Aviator → play.
4. `/live-casino-list` → Evolution / Ezugi / Creedroomz tables.
5. Place tiny bet → notify updates balance; A/C Statement shows TP rem.
6. EXIT → balance folded; no double-credit.

---

## 10. Common failures

| Symptom | Cause / fix |
|---------|-------------|
| Authentication failed | Currency `₹` instead of `INR`; bad SECRET length; bad TOKEN |
| IP not whitelisted | SoftAPI must whitelist **server egress** IP used for launch POST |
| Low GGR / open at ₹0 | Top up SoftAPI GGR; keep `SOFTAPI_CAP_LAUNCH_TO_GGR=1` |
| Blank `/slot-list` | Providerlist empty / cold cache; ensure disk cache + fallback brands; don’t scrub before SoftAPI ready |
| Demo can open SoftAPI | Enforce demo block in launch handler |
| Notify no balance change | Callback not public HTTPS; wrong domain; decrypt fail; member not `users.id` |
| Statement empty / wrong round | Store `mid` as TEXT; keep 19-digit ids as strings in JS |
| Live SPA crash | `tablist`/`tablelist` returned `t1: null` — always `[]` |
| Own Casino broken | SoftAPI stole ctype 4 / cid 4 — must `return None` for own LC |

---

## 11. Minimal “wire-only” sketch (pseudo)

```python
# In front casino dispatcher, BEFORE scrape/proxy:
import softapi
if softapi.configured():
    resp = softapi_front_handler(name, req, request)  # as in server.py
    if resp is not None:
        return resp
# else existing paths...
```

Prefer **copying** Swastik `server.py` SoftAPI blocks (`_softapi_front_handler`, `softapi_notify`, `softapi_session_end`) rather than rewriting.

---

## 12. What NOT to change

- Do not hard-code 6-ball cricket overs into SoftAPI (unrelated).
- Do not send site **uname** as SoftAPI `user_id`.
- Do not use localhost callback/return in production.
- Do not merge SoftAPI settle into in-house `bets` table for sports/casino LC — use `third_party_casino_bets`.
- Do not chip-sync on notify.

---

## 13. Reference: Swastik launch balance log lines

```
[softapi] ggr low launch_bal=... ggr=... cap=...
[softapi] ggr cap applied user=... softapi_credit=... remainder=...
[softapi] balance lock user=...
[softapi] notify bal user=... rem=... credit=... bet=... win=...
[softapi] session fold user=... rem=... credit=... bal=...
```

Use these for debugging on the other codebase after port.

---

**End of guide.**  
Cursor agent on the other project: start by copying `softapi.py` + credentials from §1, wire §5 routes, implement §6 wallet semantics, inject §7 JS, then run §8–§9 QA.
