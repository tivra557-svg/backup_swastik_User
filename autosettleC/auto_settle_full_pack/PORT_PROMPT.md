# PROMPT ? Port winjet247 Auto-Settle (A to Z) + never-again fixes

Copy-paste this entire prompt to an AI / engineer. Attach `auto_settle_full_pack.zip`.

---

You are implementing **full-book sports auto-settlement** from the winjet247 export pack. Follow the pack exactly. Do not invent a different priority order.

## Goal
Every open sports bet settles when result data exists (cricket fancy/oddeven/MO, football MO/OU, tennis/TT MO). Unknown markets -> **dead-letter** (never silent-skip).

## Architecture (do not reorder)
```
pending bet
  -> classify(mname, etid, nat)
  -> L1 host rem/declare/run-tape (local_bets extract)
  -> L2 auto_settle scorecard graders
  -> L3 crex (cricket MO/BM only) + flashscore
  -> L4 dead-letter
```

## Files
Copy `auto_settle/`, `flashscore_*.py`, `crex_settle.py`, `deploy/sport_result_resolver.py`, `data/auto_settle/`, implement `reference/adapters_stub.py`, port `l1_host/local_bets_settle_extract.py`, wire hooks from `wire/`.

## NEVER-AGAIN guards (MUST port ? tests must stay green)

| Bug | Guard | Test |
|-----|--------|------|
| Fractional over early settle (10.3 at 10.0) | Exact X.Y snapshot; no whole-over round fallback | `_test_settle_never_again.py` |
| Only-N-over used cumulative total | Delta `runs@N - runs@(N-1)` | same |
| Oddeven paid as fancy % via oname | mname in SELECT; odds not oname; `stake*(odds-1)` | same |
| UI scorecard blank football/tennis/TT | Do not wipe gamedetail `gtv`/`scard` (need scard=2+gtv) | (API layer) |
| **Crex settled unfinished cricket MO** (MI London W mapped to finished twin) | Disk OPEN/toss => block; `find_match` returns None; women token + both-side map; disk OPEN beats flaky live-gone | `_test_crex_never_false_mo.py` |

## Wallet
Back lost = -stake; back won decimal = stake*(odds-1); refresh exposure after settle.

## Acceptance
1. `python reference/_test_settle_never_again.py` ALL PASSED
2. `python reference/_test_crex_never_false_mo.py` ALL PASSED (or adapt paths)
3. Staging: fancy + football MO + tennis MO + confirm open cricket MO does NOT crex-settle

Prefer copying proven functions over rewriting. Read IMPLEMENTATION.md for detail.
