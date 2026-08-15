# Winjet MERN (Express + PostgreSQL + same SPA)

Frontend **identical** (scraped SPA + fix JS). Backend **Express**. DB **PostgreSQL**.

## Layout

```
winjet-mern/
  apps/api            Express + pg
  apps/api/sql        schema.sql
  apps/web/public     same static + scraped pages
  reference/python    original Flask for parity
  docker-compose.yml  postgres + redis
```

## Quick start

```bash
cd winjet-mern
docker compose up -d postgres
copy apps\api\.env.example apps\api\.env
npm install
npm run seed:demo
npm run dev
```

Open `http://127.0.0.1:4960/` (default local port; set `PORT` in `.env`)

Embedded Postgres auto-starts if nothing is listening on `:5432` (data in `apps/api/data/pg`).

- Demo: SPA Demo button  
- Test user after seed: `TEST001` / `Test@123`

## Stack lock

| Layer | Tech |
|-------|------|
| UI | Same scraped SPA |
| API | Express (Node 20+) |
| DB | **PostgreSQL** |
| Cache | Redis (optional, later) |
| Live | Odds/mac relay bridges |

## Parity rules

1. CryptoJS encrypt `{ data: "U2FsdGVk..." }` unchanged  
2. Empty current bets → success + `[]`  
3. Highlight stale-first / no relay hang  
4. Wallet/exposure math matches Flask

## Soft / fast pages (images)

Images are ~80MB under `apps/web/public`. To shrink without changing SPA URLs:

```bash
# preview
npm run compress:images:dry
# write optimized PNG/JPEG (same filenames)
npm run compress:images
```

Express also gzip-compresses JS/CSS/HTML and caches images for 7 days.
