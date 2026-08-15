# Winjet MERN Inventory (Phase 0)

Generated: 2026-08-10T07:39:55.813Z

## Goal
Same SPA frontend + Express/Mongo backend. API contract parity with Flask.

## Flask routes discovered: 66

```
/api/front/brand
/static/brand/<slug>/<path:filename>
/mock/ipify
/api/front/support-whatsapp
/api/front/support-chat/thread
/api/front/support-chat/messages
/api/front/support-chat/send
/api/front/support-chat/read
/firebase-messaging-sw.js
/sw.js
/cdn-cgi/challenge-platform/scripts/jsd/main.js
/cdn-cgi/scripts/<path:_rest>
/scraped-asset/<path:rel>
/static/videoplayer/<path:subpath>
/js/<path:subpath>
/api/casino-tv/egress-ip
/api/casino-tv/launch
/api/front/casino/video-stream
/xfeed-rts/<path:subpath>
/xfeed-proxy/<path:subpath>
/sport-stream/<etid>/<gmid>
/sport-stream/<etid>/<int:gmid>
/sport-stream/<etid>/<gmid>/<path:extra>
/sport-stream/<etid>/<int:gmid>/<path:extra>
/sport-tv/<etid>/<gmid>
/sport-tv/<etid>/<int:gmid>
/cricketv/<etid>/<gmid>
/cricketv/<etid>/<int:gmid>
/nano-proxy/<path:subpath>
/nano-ws/stream
/newmediaplayer/<path:subpath>
/mediaplayer/<path:subpath>
/static/front/<path:subpath>
/static/theme/<path:subpath>
/static/casino_icons/<path:subpath>
/static/casino-icons/<path:subpath>
/static/casino_icons<file>
/static/casino-icons<file>
/static/casino_icons<file>/<path:rest>
/static/casino-icons<file>/<path:rest>
/icons/<path:subpath>
/race_icons/<path:subpath>
/common/<path:subpath>
/img/<path:subpath>
/api/front/checkserver
/api/front/demo-login
/api/front/login
/api/front/userdata
/api/front/buttonlist
/api/front/buttonlistcs
/api/front/buttonupdate
/api/front/buttonupdatecs
/api/front/casino/check
/api/front/casino/checkvip
/api/front/logout
/api/front/signout
/api/front/passwordupdate
/api/front/activity
/api/front/ipdetail
/api/front/<path:subpath>
/favicon.ico
/login
/support
/support/
/
/<path:path>
```

## Local handlers port priority

1. `/api/front/login`
2. `/api/front/demo-login`
3. `/api/front/userdata`
4. `/api/front/logout`
5. `/api/front/signout`
6. `/api/front/currentbets`
7. `/api/front/marketanalysis`
8. `/api/front/placebet`
9. `/api/front/highlighthomePrivate`
10. `/api/front/highlighthome`
11. `/api/front/casino/check`
12. `/api/front/casino/checkvip`
13. `/api/front/checkserver`
14. `/api/front/buttonlist`
15. `/api/front/passwordupdate`
16. `/api/front/activity`
17. `/api/front/support-chat/thread`

## Frontend assets
- `apps/web/public/static` — identical fix JS + spa-main-bundle
- `apps/web/public/scraped_site/pages` — HTML shells (game-details dumps excluded; shared shell)
- `apps/web/public/scraped_site/local` — icons/common

## Done this phase
- PostgreSQL + Express auth / userdata / currentbets / buttonlist
- Sports placebet with hedge-aware exposure (match + fancy)
- Casino `placebetcasino` + `casino/book` / `vcasino/book`
- `userbook`, fancy book APIs, `accountstatement` / `accstatepopup`
- Casino settle-on-data2 (win field) + wallet_transactions ledger
- **Sports L1 settle** from gamedataPrivate (WINNER/CLOSED) + never-again SUSPENDED guard
- **Placebet gscode / min-max** from cached live board
- Admin/Staff landing + static extras mount (`/admin`, `/staff`, `/*-assets`)
- Live feed proxy + Winjet theme CSS + SPA assets/CDN chunks
- **Phase 4:** Python settle sidecar (`settle_sidecar/`) + `/api/internal/settle/*`
- Support chat Postgres + plain JSON `/api/front/support-chat/*` + `/support` page
- Pack never-again guards green via `settle_sidecar/run_never_again.py`
- **Phase 5:** Sport/casino TV routes (`/sport-stream`, `/newmediaplayer`, casino-tv APIs)
- gettv → `/sport-stream` rewrite; casino/rules empty-list SPA fix
- Worli3 + cricket-style casino settle grading (`casinoWorli.js`)
- **Phase 6:** Admin/Staff Python sidecars (`admin_sidecar/`) on same Postgres
- Express proxies `/admin`, `/api/admin`, `/staff` (body-stream before JSON parser)
- Admin schema + seed `ADMIN001 / admin@123`
- Staff Winjet logo brand_fix (post-prepare)
- **Phase 7:** Casino graders roulette / sicbo / lucky5–7 (+ half-stake tie)
- `SETTLE_SIDECAR=1` enabled by default in `.env`
- **Phase 8:** Casino graders btable / ballbyball / teen32 (tie→void)
- **Phase 9:** Casino graders teen62 (full sides) / lottcard / mogambo (total push)
- **Phase 10:** nano-ws Origin-spoof WS bridge + `/nano-proxy` HTTP + TV HTML inject
- **Phase 11:** Admin/Staff live sport+casino proxy (`ADMIN_LIVE_PROXY=1`, `ADMIN_LIVE_BASE`)
- **Phase 12:** Sports L2/L3 settle — `db.py` shim, Flashscore/Crex env ON, sport_markets disk for never-false
- **Phase 13:** Casino graders teen6 / teen20(+c) / teen8
- **Phase 14:** Casino graders ab3 / race20 / baccarat (+ halfwin / win25 / win20 payouts)
- **Phase 15:** Casino graders ab20 / race17 / baccarat2 (+ win25 / void / halfwin)
- **Phase 16:** Casino graders abj / race2 (+ halfwin on abj 1st bet)
- **Phase 17:** Casino graders dt20 / dum10 / war
- **Phase 18:** Casino graders dt6 / aaa / trio (+ aaa under/over-7 half)
- **Phase 19:** Casino graders dtl20 / card32(+eu) / notenum (+ baccarat half)
- **Phase 20:** Casino graders teen120 / teen1 / trap (+ teen1 push→void, 7→half)
- **Phase 21:** Casino graders patti2 / teensin / queen (+ teensin Color Plus odds)
- **Phase 22:** Casino graders teenmuf / teen41(+42) / poker (+ Top9 odds)
- **Phase 23:** Casino graders poker20 / poker6 / teen9 / poison
- **Phase 24:** Casino graders teenunique / joker120(+joker1) / joker20 / dolidana (+ half on </>7)
- **Phase 25:** Instant Teen family teen3 / teen33 + teen32 fixed-hand parity
- **Phase 26:** Casino meters cmatch20 / cmeter / cmeter1 (+ per-run P/L, 2% cmeter1 commission)
- **Phase 27:** Casino graders ab4 / goal(+goal2) / lucky15 / superover(+cricketv3 fancy) (+ lose80)
- **Phase 28:** Staging soak pack — `docs/STAGING_SOAK.md`, `.env.staging.example`, `npm run smoke:soak`
- **Phase 29:** Cutover harden — demo lock in prod, `INTERNAL_SETTLE_TOKEN` gate, richer `/api/health`, grader catalog

## Not yet ported (later)
- Live staging host soak sign-off + secrets rotation + prod DNS cutover (ops)

