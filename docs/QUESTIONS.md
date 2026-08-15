# Locked decisions

## 1. Database — PostgreSQL (locked)
Primary DB = **PostgreSQL** (same as prod winjet). Not Mongo.

Local options:
- Docker: `docker compose up -d postgres`
- Or existing Postgres: set `DATABASE_URL` in `apps/api/.env`

Example:
`DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/winjet247`

## 2. Settle engine
- Casino Node settle-on-data2 (win field): **shipped**
- Sports auto-settle still open:
  - **A)** Python settle sidecar first (recommended)
  - **B)** Pure Node port now

## 3. Admin / Staff (locked)
- **A)** Same existing bundles via Python sidecar — **shipped** (ports 8102/8082, proxied from Express)
- **B)** React rebuild later (not planned)
## 4. Live odds (locked for local MERN)
Prefer local PC relays `:8877` / `:8887` when up.
Fallback: `LIVE_UPSTREAM_URL=https://winjet247.com` (read-only feed proxy, same CryptoJS — does not place bets on prod).
Auth / placebet / wallet stay on local Express + PostgreSQL.
