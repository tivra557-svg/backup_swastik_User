# Auto Settle ? Full A to Z Pack (winjet247) ? with fixes

Exported with live never-again patches including **Crex false MO** guard (2026-08-08).

## Start
1. Give **PORT_PROMPT.md** + this zip to the implementer.
2. Copy files, adapters, L1 extract, env, wire poll.
3. Run both regression tests.

## Layout
```
auto_settle_full_pack/
??? PORT_PROMPT.md
??? IMPLEMENTATION.md
??? MANIFEST.txt / VERSION.txt / requirements.txt
??? auto_settle/                 # L2
??? flashscore_scrape.py / flashscore_settle.py / flashscore_settle_dryrun.py
??? crex_settle.py               # includes local_board + women/side guards
??? deploy/sport_result_resolver.py
??? data/auto_settle/...
??? l1_host/local_bets_settle_extract.py
??? reference/
?   ??? adapters_stub.py
?   ??? l1_fancy_oddeven_settle.py   # if present
?   ??? _test_settle_never_again.py
?   ??? _test_crex_never_false_mo.py
??? scripts/                     # same tests
??? wire/
??? env/.env.example
```

## Layers
L1 host rem/tape -> L2 scorecard -> L3 Flashscore/Crex -> L4 dead-letter.

## Critical Crex rule (2026-08-08)
Never settle cricket MATCH_ODDS via Crex while local `data/sport_markets/{etid}/{gmid}.json` still shows OPEN markets or live toss fancy. `find_match_for_bet` must return None in that case. Flashscore `_snapshot_market_is_open` must treat disk OPEN as open even if live feed flaps to gone.

## Other never-again
- Fractional overs exact X.Y
- Only-N-over delta
- Oddeven mname + decimal odds P/L
- Preserve gtv/scard for non-cricket scoreboard UI

## Install
pip install -r requirements.txt -> adapters -> L1 merge -> env -> wire -> run tests.
