# Staging soak & production cutover

Pre-cutover checklist for `winjet-mern` after casino grader phases 0–27.

## 0. Preconditions

- [ ] Node 20+ and Python 3.10+ on the soak host
- [ ] Docker available for Postgres (or managed Postgres URL)
- [ ] `winjet247_COMPLETE_20260810` still on disk for never-again / parity reference
- [ ] No production credentials committed (use secrets manager / host env only)

## 1. Secrets (rotate before prod)

Copy `apps/api/.env.staging.example` → host env / secret store. **Never commit real values.**

| Secret | Purpose |
|--------|---------|
| `DATABASE_URL` | Staging/prod Postgres (strong password, TLS if remote) |
| `API_CRYPTO_KEY` | Must match SPA CryptoJS key (same as live Flask if shared) |
| `DEMO_USER_PASSWORD` | Disable demos on prod (`NODE_ENV=production`) |
| `ADMIN_PROXY_USER` / `ADMIN_PROXY_PASS` | Only if admin live proxy needs upstream auth |
| `INTERNAL_SETTLE_TOKEN` | **Required** in production for `/api/internal/settle/*` |
| `CORS_ORIGINS` | Comma-separated public HTTPS origins |
| `TRUST_PROXY` / `COOKIE_SECURE` | On behind TLS terminator (default on in production) |
| `SEED_TEST_USER` / `ALLOW_EMBEDDED_PG` | Must stay `0` in production |
| Nano / CDN origin spoof vars | Only if TV JWT domain requires them |

## 2. Bring up staging stack

```bash
cd winjet-mern
docker compose up -d postgres
# set DATABASE_URL to the compose DB or managed instance
cp apps/api/.env.staging.example apps/api/.env   # then edit secrets
npm install
npm run seed:demo                                # staging only — skip on prod
SETTLE_SIDECAR=1 npm run dev
```

Settle sidecar (sports L2/L3):

```bash
# from settle_sidecar/ — same DATABASE_URL, MERN_API_URL pointing at API
python run_never_again.py                        # must stay green
```

## 3. Automated soak (local)

```bash
cd apps/api
node _smoke_soak.js          # all casino phase smokes 7–27
```

From repo root (after wiring):

```bash
npm run smoke:soak
```

Expected: every phase script exits 0.

## 4. Manual soak scenarios (24–48h preferred)

### Sports
- [ ] Fancy / session: fractional over (10.3) does **not** settle on whole over
- [ ] Only-N-over uses delta, not cumulative
- [ ] Oddeven pays `stake*(odds-1)`, not oname as %
- [ ] Open cricket MO is **not** Crex-settled (never-false)
- [ ] Football/tennis MO settles from Flashscore when finished

### Casino
- [ ] Place → data2 win → wallet ledger row (`wallet_transactions`)
- [ ] Special payouts: `half`, `halfwin`, `win25`/`win20`, `lose80`, cmeter/cmeter1 per-run
- [ ] Push/tie → `void` (no P/L)
- [ ] Spot-check: teen20c Pair Plus, dolidana pass (pending), ab4 opposite-side

### Admin / feed
- [ ] `/admin` + `/staff` land; live lists with `ADMIN_LIVE_PROXY=1`
- [ ] Sport/casino TV pages load; nano proxy Origin spoof if required

## 5. Cutover gates

1. `_smoke_soak.js` green (phases 7–29)  
2. `settle_sidecar/run_never_again.py` green  
3. Staging DB backup taken  
4. Secrets rotated from any shared/demo values  
5. `SETTLE_SIDECAR=1`, `AUTO_SETTLE_APPLY=1`, Flashscore/Crex flags confirmed  
6. `npm start` → `NODE_ENV=production` (demo login off unless `DEMO_LOGIN=1`)  
7. **Required:** matching `INTERNAL_SETTLE_TOKEN` on API + settle sidecar (`X-Settle-Token`)  
8. Set `CORS_ORIGINS`, strong `DATABASE_URL`, `COOKIE_SECURE=1` / `TRUST_PROXY=1` behind HTTPS  
9. `/api/health` shows `dbOk:true`, `demoLogin:false`, `settleTokenConfigured:true`, `embeddedPgAllowed:false`  
10. Freeze Flask write path (or redirect DNS) only after soak sign-off  

## 6. Rollback

- Keep Flask + old Postgres snapshot until soak sign-off + 24h clean prod  
- Express can run with `SETTLE_SIDECAR=0` to pause auto-settle while serving UI  
- Point DNS back only if ledger/exposure mismatch is confirmed
