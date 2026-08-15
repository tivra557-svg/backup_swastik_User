# AUTO-EXTRACTED from winjet247 local_bets.py
# funcs=112

def is_local_fancy_book_api(name: str) -> bool:
    return name.split("?", 1)[0].rstrip("/") in LOCAL_FANCY_BOOK_APIS


def _sport_place_meta(req: dict[str, Any]) -> tuple[str, str]:
    """market_type + oname without admin user_db (psycopg) dependency."""
    udb = _user_db()
    if udb is not None:
        try:
            market_type = udb._infer_market_type(req, default="match")
            profit_gtype = udb._profit_gtype_from_fields(req, market_type=market_type)
            stored = udb._stored_market_type_for_fields(req, market_type, profit_gtype)
            volume = udb._parse_volume(req)
            gmid = str(req.get("gameId") or req.get("gmid") or "")
            mid = int(_num(req.get("marketId") or req.get("mid")))
            etid = int(_num(req.get("etid"))) if req.get("etid") is not None else 0
            oname = udb._resolve_oname(
                req,
                profit_gtype,
                volume,
                str(req.get("sectionName") or req.get("nat") or ""),
                gmid=gmid,
                mid=mid,
                etid=etid,
            )
            if not oname:
                oname = str(req.get("sectionName") or req.get("nat") or "")
            return str(stored or market_type or "match"), _clip_bet_oname(oname)
        except Exception:
            pass
    gtype = str(req.get("gType") or req.get("gtype") or "match").lower() or "match"
    oname = str(req.get("sectionName") or req.get("nat") or "")
    return gtype, _clip_bet_oname(oname)


def _sport_profit_gtype(req: dict[str, Any]) -> str:
    """Market family for sports P/L — match / match1 / fancy* (scraped dA)."""
    mname = str(
        req.get("marketName") or req.get("mname") or req.get("market") or ""
    ).strip().lower()
    gtype = str(
        req.get("gType") or req.get("gtype") or req.get("gameType") or ""
    ).strip().lower()
    if "fancy1" in mname or gtype == "fancy1":
        return "fancy1"
    if gtype in _FANCY_GTYPES_LOCAL:
        return gtype
    if any(
        x in mname
        for x in (
            "fancy",
            "session",
            "khado",
            "odd even",
            "oddeven",
            "normal",
            "over by over",
        )
    ):
        return "fancy"
    if gtype in ("match", "match1", "bookmaker"):
        return "match1" if gtype == "bookmaker" else gtype
    if "book" in mname or "tied" in mname:
        return "match1"
    if "match" in mname or mname in ("match_odds", "match odds"):
        return "match"
    return gtype or "match"


def _sport_liability(
    bet_type: str, stake: float, odds: float, gtype: str, volume: float = 0.0
) -> float:
    """Lay liability by market type — bookmaker/fancy use % rates, not decimal odds."""
    bt = str(bet_type or "back").strip().lower()
    if bt != "lay":
        return round(stake, 2)
    gtype = str(gtype or "match").lower()
    if gtype == "match":
        return _calc_liability("lay", stake, odds)
    if gtype == "match1":
        return _bookmaker_amount(stake, odds)
    if gtype in ("session", "oddeven", "fancy1"):
        return _whole_rupees(odds * stake / 100.0)
    if gtype == "fancy":
        pct = volume if volume > 0 else odds
        return _whole_rupees(pct * stake / 100.0)
    if gtype == "khado":
        pct = volume if volume > 0 else odds
        return _whole_rupees(pct * stake / 100.0) if pct else round(stake, 2)
    if odds >= 2:
        return _bookmaker_amount(stake, odds)
    return _calc_liability("lay", stake, odds)


def _sport_profit(
    bet_type: str, stake: float, odds: float, gtype: str, volume: float = 0.0
) -> float:
    bt = str(bet_type or "back").strip().lower()
    gtype = str(gtype or "match").lower()
    if bt == "lay":
        return round(stake, 2)
    if gtype == "match":
        return _calc_profit("back", stake, odds)
    if gtype == "match1":
        return _bookmaker_amount(stake, odds)
    if gtype in ("fancy", "fancy1", "session", "oddeven", "khado"):
        pct = volume if gtype == "fancy" and volume > 0 else odds
        return _whole_rupees(pct * stake / 100.0)
    if odds >= 2:
        return _bookmaker_amount(stake, odds)
    return _calc_profit("back", stake, odds)


def _refresh_exposure(cur, user_id: int) -> float:
    """Recompute users.exposure — match/bookmaker use net worst-case book (scrape wA)."""
    cur.execute(
        """
        SELECT gmid, mid, sid, etid, mname, market_type, otype, stake, liability,
               oname, odds, nat, event_name
        FROM bets
        WHERE user_id = %s AND status IN ('pending', 'matched')
        """,
        (user_id,),
    )
    cols = [d[0] for d in cur.description]
    rows = [dict(zip(cols, row)) for row in cur.fetchall()]
    exp = _exposure_from_open_rows(rows)
    cur.execute(
        "UPDATE users SET exposure = %s, updated_at = NOW() WHERE id = %s",
        (exp, user_id),
    )
    return exp


def _sport_game_mem_key(gmid: str, etid: int) -> str:
    return f"{int(etid)}:{str(gmid or '').strip()}"


def _sport_game_store_mem(gmid: str, etid: int, markets: list[dict[str, Any]]) -> None:
    """Remember latest live sports board for instant placebet validate."""
    gmid_s = str(gmid or "").strip()
    etid_i = int(etid or 0)
    if not gmid_s or etid_i <= 0 or not markets:
        return
    clean = [m for m in markets if isinstance(m, dict)]
    if not clean:
        return
    with _SPORT_GAME_MEM_LOCK:
        _SPORT_GAME_MEM[_sport_game_mem_key(gmid_s, etid_i)] = (time.time(), clean)
        # Bound memory — keep newest ~200 games.
        if len(_SPORT_GAME_MEM) > 220:
            oldest = sorted(_SPORT_GAME_MEM.items(), key=lambda kv: kv[1][0])[:40]
            for k, _ in oldest:
                _SPORT_GAME_MEM.pop(k, None)


def _sport_game_from_mem(
    gmid: str, etid: int, *, max_age: float | None = None
) -> list[dict[str, Any]]:
    gmid_s = str(gmid or "").strip()
    etid_i = int(etid or 0)
    if not gmid_s or etid_i <= 0:
        return []
    ttl = float(max_age) if max_age is not None else _SPORTS_PLACEBET_HOT_MAX_AGE
    with _SPORT_GAME_MEM_LOCK:
        hit = _SPORT_GAME_MEM.get(_sport_game_mem_key(gmid_s, etid_i))
    if not hit:
        return []
    ts, markets = hit
    if time.time() - float(ts) > ttl:
        return []
    return list(markets) if markets else []


def _sport_status_blocks_bet(text: Any) -> bool:
    """True when market/section is not open for betting (scrape parity)."""
    u = str(text or "").strip().upper()
    if not u or u in ("OPEN", "ACTIVE"):
        return False
    # Only hard-closed / in-play ball states — not every SUSPENDED flash on parent board
    if u in ("CLOSED", "REMOVED", "LOCKED", "SETTLED", "COMPLETED"):
        return True
    if "BALL RUN" in u or u.replace(" ", "") == "BALLRUNNING":
        return True
    if u == "SUSPENDED":
        return True
    return False


def _sport_stake_limits_from_market(
    market: dict[str, Any], *, gtype: str, sid: int
) -> tuple[float, float]:
    """Resolve min/max stake for a sports line (market + optional section)."""
    min_stake = _num(market.get("min"))
    max_stake = _num(market.get("max"))
    if sid:
        for sec in market.get("section") or market.get("s") or []:
            if not isinstance(sec, dict):
                continue
            if int(_num(sec.get("sid") or sec.get("sectionId") or sec.get("sno"))) != sid:
                continue
            smin = _num(sec.get("min"))
            smax = _num(sec.get("max"))
            if smin > 0:
                min_stake = smin
            if smax > 0:
                max_stake = smax
            break
    g = str(gtype or "").lower()
    if g == "match":
        # MATCH_ODDS header Max is iplay?maxb:umaxbof (often 1 while market.max=2000).
        # Max:1 must block placebet — same as scrape site popup.
        display_max = _match_odds_display_max(market)
        if display_max > 0:
            max_stake = display_max
    elif g == "match1" and max_stake <= 0:
        display_max = _match_odds_display_max(market)
        if display_max > 0:
            max_stake = display_max
    elif max_stake <= 0:
        mb = _num(market.get("maxb"))
        um = _num(market.get("umaxbof"))
        if mb > 0:
            max_stake = mb
        elif um > 0:
            max_stake = um
    return min_stake, max_stake


def _is_fancy_row_local(row: dict[str, Any]) -> bool:
    gtype = str(row.get("market_type") or "").lower()
    mname = str(row.get("mname") or "").lower()
    return gtype in _FANCY_GTYPES_LOCAL or "fancy" in mname


def _is_cricket_casino_fancy_row(row: dict[str, Any]) -> bool:
    """True when fancy book must show −stake (superover*/cricketv* / 5Five).

    placebet stores market_type=fancy + event_name like ``… 5Five Cricket``,
    not market_type=cricketv3 — scrape paints under-line book as −stake (red).
    """
    mtype = str(row.get("market_type") or "").strip().lower()
    if _is_cricket_style_casino_gtype(mtype):
        return True
    event = str(row.get("event_name") or row.get("ename") or "").lower()
    casino_evt = (
        "super over" in event
        or "superover" in event
        or "cricket v" in event
        or "cricketv" in event
        or "5five" in event
        or "5 five" in event
        or "five cricket" in event
        or "mini super" in event
    )
    if casino_evt:
        mname = str(row.get("mname") or "").lower()
        return "fancy" in mname or mname in ("session", "oddeven", "normal", "meter")
    return False


def _fancy_line_book_amt_local(rows: list[dict[str, Any]]) -> float:
    """Net fancy-line PnL for userbook sdata — scrape user_db._fancy_line_book_amt."""
    if not rows:
        return 0.0
    gtype = _row_book_market_family(rows[0])
    if gtype in _PCT_LINE_GTYPES:
        return -round(sum(_num(r.get("stake")) for r in rows), 2)
    run_lines = [int(round(_num(r.get("odds")))) for r in rows if _num(r.get("odds")) > 0]
    if not run_lines:
        return -round(sum(_num(r.get("stake")) for r in rows), 2)
    ref = float(run_lines[0])
    pnl = 0.0
    for row in rows:
        pnl += _fancy_pnl_at_run(
            _num(row.get("stake")),
            _num(row.get("odds")),
            _fancy_volume(row),
            str(row.get("otype") or "back"),
            ref,
        )
    return round(pnl, 2)


def _fancy_family_display_sdata(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Per fancy line — scraped site userbook fancy[] sdata for one section sid."""
    if not rows:
        return []
    sid = int(_num(rows[0].get("sid")))
    if not sid:
        return []
    amt = _fancy_line_book_amt_local(rows)
    return [{"sid": sid, "amt": amt}, {"sid": 0, "amt": 0}]


def _aggregate_fancy_sdata(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    totals: dict[int, float] = {}
    for item in items:
        sid = int(_num(item["sid"]))
        totals[sid] = round(totals.get(sid, 0.0) + _num(item["amt"]), 2)
    return [{"sid": sid, "amt": amt} for sid, amt in totals.items()]


def _race20_fancy_pct(sid: int, bet_type: str, nat: str = "") -> float:
    bt = str(bet_type or "back").strip().lower()
    key = (int(sid), "lay" if bt == "lay" else "back")
    if key in _RACE20_FANCY_PCT_DEFAULT:
        return float(_RACE20_FANCY_PCT_DEFAULT[key])
    nat_l = str(nat or "").lower()
    if "total cards" in nat_l:
        return 105.0 if bt == "lay" else 90.0
    if "total points" in nat_l:
        return 100.0
    return 100.0


def _race20_is_total_fancy(sid: int, nat: str = "") -> bool:
    if int(sid) in (5, 6):
        return True
    nat_l = str(nat or "").strip().lower()
    return "total points" in nat_l or "total cards" in nat_l


def _trio_is_session_fancy(sid: int, nat: str = "") -> bool:
    """Session (≥21) Fancy2 — uRate=line, bhav=% (not decimal odds)."""
    if int(sid) == 1:
        return True
    nat_l = str(nat or "").strip().lower()
    return nat_l in ("session", "session 21") or nat_l.startswith("session")


def _patti2_is_total_fancy(sid: int, nat: str = "") -> bool:
    """Total A / Total B Fancy2 lines (uRate=line, bhav=%)."""
    if int(sid) in (3, 4):
        return True
    return "total" in str(nat or "").strip().lower()


def _teensin_settle_amounts(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> Optional[tuple[str, float, float]]:
    """(outcome, credit, debit) — Color Plus uses pattern decimal odds."""
    outcome = _teensin_bet_outcome(bet, win, rdesc, card)
    if outcome is None:
        return None
    stake = _num(bet.get("stake") or bet.get("liability"))
    if outcome == "push":
        return "push", 0.0, 0.0
    if outcome == "lost":
        return "lost", 0.0, round(stake, 2)
    # won
    cp_odds = _teensin_color_plus_odds(bet, win, rdesc, card)
    if cp_odds is not None:
        credit = round(stake * max(cp_odds - 1.0, 0.0), 2)
        return "won", credit, 0.0
    profit = _num(bet.get("profit"))
    if profit <= 0:
        odds = _num(bet.get("odds"))
        profit = round(stake * max(odds - 1.0, 0.0), 2) if odds > 1 else round(stake, 2)
    return "won", round(profit, 2), 0.0


def _teenmuf_settle_amounts(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> Optional[tuple[str, float, float]]:
    """(outcome, credit, debit) — Top9 uses pattern decimal odds."""
    outcome = _teenmuf_bet_outcome(bet, win, rdesc, card)
    if outcome is None:
        return None
    stake = _num(bet.get("stake") or bet.get("liability"))
    if outcome == "push":
        return "push", 0.0, 0.0
    if outcome == "lost":
        return "lost", 0.0, round(stake, 2)
    t9 = _teenmuf_top9_odds(bet, win, rdesc, card)
    if t9 is not None:
        return "won", round(stake * max(t9 - 1.0, 0.0), 2), 0.0
    profit = _num(bet.get("profit"))
    if profit <= 0:
        odds = _num(bet.get("odds"))
        profit = (
            round(stake * max(odds - 1.0, 0.0), 2) if odds > 1 else round(stake, 2)
        )
    return "won", round(profit, 2), 0.0


def _teen20c_settle_amounts(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> Optional[tuple[str, float, float]]:
    """(outcome, credit, debit) — Pair Plus uses pattern decimal odds."""
    gmid_s = str(bet.get("gmid") or "").lower()
    mtype_s = str(bet.get("market_type") or "").lower()
    gtype = mtype_s if (gmid_s.isdigit() and mtype_s) else (gmid_s or mtype_s)
    if _is_teen20_gtype(gtype) and not _is_teen20c_gtype(gtype):
        outcome = _teen20_bet_outcome(bet, win, rdesc, card)
    else:
        outcome = _teen20c_bet_outcome(bet, win, rdesc, card)
    if outcome is None:
        return None
    stake = _num(bet.get("stake") or bet.get("liability"))
    if outcome == "push":
        return "push", 0.0, 0.0
    if outcome == "half":
        return "half", 0.0, round(stake * 0.5, 2)
    if outcome == "lost":
        return "lost", 0.0, round(stake, 2)
    # won — Pair Plus variable odds
    sid = int(_num(bet.get("sid")))
    nat_l = str(bet.get("nat") or "").strip().lower()
    if sid in (3, 4) or "pair plus" in nat_l:
        hands = _teen20c_parse_hands(card)
        if hands:
            hand = hands[0]
            if sid == 4 or "pair plus b" in nat_l:
                hand = hands[1]
            elif sid == 3 or "pair plus a" in nat_l:
                hand = hands[0]
            odds = _teen20c_pair_plus_odds_for_hand(hand)
            if odds is not None:
                return "won", round(stake * max(odds - 1.0, 0.0), 2), 0.0
    profit = _num(bet.get("profit"))
    if profit <= 0:
        odds = _num(bet.get("odds"))
        profit = (
            round(stake * max(odds - 1.0, 0.0), 2) if odds > 1 else round(stake, 2)
        )
    return "won", round(profit, 2), 0.0


def _is_cmeter_gtype(gtype: str) -> bool:
    g = str(gtype or "").strip().lower()
    # cmeter1 is a different Fighter A/B game — do not include.
    return g == "cmeter" or g.startswith("cmeter_")


def _cmeter_card_runs(tok: str) -> Optional[int]:
    r = _lucky_card_rank(tok)
    if not r:
        return None
    if r == "A":
        return 1
    if r == "J":
        return 11
    if r == "Q":
        return 12
    if r == "K":
        return 13
    if r.isdigit():
        n = int(r)
        if 1 <= n <= 10:
            return n
    return None


def _cmeter_card_suit(tok: str) -> str:
    raw = str(tok or "").strip().upper()
    for code, one in (("SS", "S"), ("HH", "H"), ("DD", "D"), ("CC", "C")):
        if raw.endswith(code):
            return one
    if raw[-1:] in "SHDC":
        return raw[-1]
    return ""


def _cmeter_is_swing(tok: str) -> bool:
    """Spade 9 and Spade 10 — always count against the bettor's zone."""
    return _lucky_card_rank(tok) in ("9", "10") and _cmeter_card_suit(tok) == "S"


def _cmeter_base_zone(tok: str) -> Optional[str]:
    """``L`` / ``H`` for non-swing cards. Swing → None."""
    if _cmeter_is_swing(tok):
        return None
    r = _lucky_card_rank(tok)
    if not r:
        return None
    if r in ("J", "Q", "K"):
        return "H"
    if r == "10":
        return "H"  # 10♥/♣/♦ only (spade handled as swing)
    if r == "9":
        return "L"  # 9♥/♣/♦ only
    if r == "A" or (r.isdigit() and 2 <= int(r) <= 8):
        return "L"
    return None


def _cmeter_parse_cards(card: str) -> list[str]:
    return [
        p.strip()
        for p in str(card or "").split(",")
        if p.strip() and p.strip() != "1"
    ]


def _cmeter_scores_for_side(
    card: str, *, bet_side: str
) -> Optional[tuple[int, int]]:
    """Return (low_total, high_total) with swing cards against ``bet_side`` (L/H)."""
    toks = _cmeter_parse_cards(card)
    if len(toks) < 11:
        return None
    side = str(bet_side or "").strip().upper()[:1]
    low = high = 0
    for tok in toks[:11]:
        runs = _cmeter_card_runs(tok)
        if runs is None:
            return None
        if _cmeter_is_swing(tok):
            if side == "L":
                high += runs
            else:
                low += runs
            continue
        zone = _cmeter_base_zone(tok)
        if zone == "L":
            low += runs
        elif zone == "H":
            high += runs
    return low, high


def _cmeter_display_scores(card: str) -> Optional[tuple[int, int]]:
    """Live meter / rdesc buckets: 9♠→Low, 10♠→High."""
    toks = _cmeter_parse_cards(card)
    if len(toks) < 11:
        return None
    low = high = 0
    for tok in toks[:11]:
        runs = _cmeter_card_runs(tok)
        if runs is None:
            return None
        if _cmeter_is_swing(tok):
            if _lucky_card_rank(tok) == "9":
                low += runs
            else:
                high += runs
            continue
        zone = _cmeter_base_zone(tok)
        if zone == "L":
            low += runs
        elif zone == "H":
            high += runs
    return low, high


def _cmeter_bet_side(bet: dict[str, Any]) -> Optional[str]:
    sid = int(_num(bet.get("sid")))
    nat = str(bet.get("nat") or "").strip().lower()
    if sid == 1 or nat == "low":
        return "L"
    if sid == 2 or nat == "high":
        return "H"
    return None


def _cmeter_diff_capped(low: int, high: int) -> int:
    return min(abs(int(low) - int(high)), _CMETER_MAX_DIFF)


def _cmeter_win_rate(odds: float) -> float:
    """Per-run win multiplier from stored decimal odds (live≈2.15 → rate 1.15)."""
    o = float(odds or 0.0)
    if o >= 1.5:
        return max(o - 1.0, 0.0)
    if o > 1.0:
        return o  # already stored as rate 1.15
    return _CMETER_RATE_DEFAULT


def _cmeter_bet_outcome(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> Optional[str]:
    """won / lost / push — None if 11 cards not ready."""
    side = _cmeter_bet_side(bet)
    if not side:
        return None
    scores = _cmeter_scores_for_side(card, bet_side=side)
    if scores is None:
        # Fallback: lastresults win 1/2 only if cards missing but winner known —
        # still need cards for swing-accurate P/L; keep pending.
        return None
    low, high = scores
    my = low if side == "L" else high
    opp = high if side == "L" else low
    if my > opp:
        return "won"
    if my < opp:
        return "lost"
    return "push"


def _cmeter_settle_amounts(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> Optional[tuple[str, float, float]]:
    """(outcome, credit, debit) with per-run meter math."""
    side = _cmeter_bet_side(bet)
    if not side:
        return None
    scores = _cmeter_scores_for_side(card, bet_side=side)
    if scores is None:
        return None
    low, high = scores
    my = low if side == "L" else high
    opp = high if side == "L" else low
    diff = _cmeter_diff_capped(low, high)
    stake = _num(bet.get("stake") or bet.get("liability"))
    odds = _num(bet.get("odds"))
    rate = _cmeter_win_rate(odds)
    # Prefer stored per-run profit when present (odds snapshot at place).
    unit = _num(bet.get("profit"))
    if unit <= 0:
        unit = round(stake * rate, 2)
    if my > opp:
        return "won", round(unit * diff, 2), 0.0
    if my < opp:
        return "lost", 0.0, round(stake * diff, 2)
    return "push", 0.0, 0.0


def _cmeter_bet_wins(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> bool:
    return _cmeter_bet_outcome(bet, win, rdesc, card) == "won"


def _is_cmeter1_gtype(gtype: str) -> bool:
    """Exact cmeter1 only — must not match cmeter."""
    return str(gtype or "").strip().lower() in _CMETER1_GTYPES


def _casino_cmeter1_book_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """1 Card Meter: P/L under bet cell = −(stake × max diff 12).

    Scrape Fighter A stake 100 → −1200. Plain −stake painted −100.
    Always stake×12 (ignore stale liability) so board matches header Exp.
    """
    totals: dict[tuple[int, int], float] = {}
    for row in rows:
        sid = int(_num(row.get("sid")))
        if sid <= 0:
            continue
        subid = _casino_row_subid(row)
        liab = round(_num(row.get("stake")) * _CMETER1_MAX_DIFF, 2)
        if liab <= 0:
            continue
        key = (sid, subid)
        totals[key] = round(totals.get(key, 0.0) - liab, 2)
    return [
        {"sid": sid, "subid": subid, "amt": amt}
        for (sid, subid), amt in totals.items()
        if amt != 0
    ]


def _casino_cmeter1_group_exposure(rows: list[dict[str, Any]]) -> float:
    """Header Exp for cmeter1 = stake × 12 (same as board −1200 / scrape)."""
    total = 0.0
    for row in rows:
        total += round(_num(row.get("stake")) * _CMETER1_MAX_DIFF, 2)
    return round(total, 2)


def _cmeter1_point_value(rank: int) -> int:
    r = int(rank)
    return 1 if r == 14 else r


def _cmeter1_parse_cards(
    card: str,
) -> Optional[tuple[tuple[int, str], tuple[int, str]]]:
    """Deal order Fighter A, Fighter B."""
    parsed: list[tuple[int, str]] = []
    for tok in str(card or "").split(","):
        t = tok.strip()
        if not t or t == "1":
            continue
        one = _parse_teen_card_token(t)
        if one:
            parsed.append(one)
        if len(parsed) >= 2:
            break
    if len(parsed) < 2:
        return None
    return parsed[0], parsed[1]


def _cmeter1_compare(
    fighter_a: tuple[int, str], fighter_b: tuple[int, str]
) -> tuple[int, int]:
    """Return (winner 1/2/0, diff 0–12)."""
    pa = _cmeter1_point_value(fighter_a[0])
    pb = _cmeter1_point_value(fighter_b[0])
    if pa != pb:
        winner = 1 if pa > pb else 2
        return winner, min(abs(pa - pb), _CMETER1_MAX_DIFF)
    sa = str(fighter_a[1]).lower()
    sb = str(fighter_b[1]).lower()
    if sa == sb:
        return 0, 0
    psa = _CMETER1_SUIT_RANK.get(sa, 0)
    psb = _CMETER1_SUIT_RANK.get(sb, 0)
    return (1 if psa > psb else 2), 1


def _cmeter1_parse_rdesc(rdesc: str) -> tuple[Optional[int], Optional[int]]:
    """``Fighter A#10`` / ``Tie#0`` → (winner, diff)."""
    parts = [p.strip() for p in str(rdesc or "").split("#")]
    if not parts:
        return None, None
    head = parts[0].lower()
    diff: Optional[int] = None
    if len(parts) > 1 and parts[1].strip().isdigit():
        diff = int(parts[1].strip())
    if head.startswith("tie") or head in ("0", "draw"):
        return 0, diff if diff is not None else 0
    if "fighter a" in head or head in ("a", "1"):
        return 1, diff
    if "fighter b" in head or head in ("b", "2"):
        return 2, diff
    return None, diff


def _cmeter1_main_result(
    win: str, rdesc: str, card: str = ""
) -> Optional[tuple[int, int]]:
    """(winner 1/2/0, diff). Prefer cards; win 3 = tie."""
    deal = _cmeter1_parse_cards(card)
    if deal:
        return _cmeter1_compare(deal[0], deal[1])
    rw, rd = _cmeter1_parse_rdesc(rdesc)
    win_s = str(win or "").strip()
    if win_s in ("0", "3"):
        return 0, rd if rd is not None else 0
    if win_s in ("1", "2"):
        return int(win_s), rd if rd is not None else 1
    if rw is not None:
        return rw, rd if rd is not None else (0 if rw == 0 else 1)
    return None


def _cmeter1_bet_outcome(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> Optional[str]:
    """won / lost / push — None if not ready."""
    amt = _cmeter1_settle_amounts(bet, win, rdesc, card)
    if amt is None:
        return None
    return amt[0]


def _cmeter1_settle_amounts(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> Optional[tuple[str, float, float]]:
    """(outcome, credit, debit) — win credit after 2% commission."""
    result = _cmeter1_main_result(win, rdesc, card)
    if result is None:
        return None
    winner, diff = result
    stake = _num(bet.get("stake"))
    if stake <= 0:
        # Never treat max-lock liability as stake (would charge stake×diff×12).
        return None
    sid = int(_num(bet.get("sid")))
    nat_l = str(bet.get("nat") or "").strip().lower()
    btype = str(bet.get("otype") or "back").lower()
    want = sid if sid in (1, 2) else (
        1 if "fighter a" in nat_l else (2 if "fighter b" in nat_l else None)
    )
    if want is None:
        return None
    if winner == 0:
        return "push", 0.0, 0.0
    diff = max(1, min(int(diff), _CMETER1_MAX_DIFF))
    gross = round(stake * diff, 2)
    raw = "won" if want == winner else "lost"
    if btype == "lay":
        raw = "lost" if raw == "won" else "won"
    if raw == "won":
        credit = round(gross * (1.0 - _CMETER1_WIN_COMMISSION), 2)
        return "won", credit, 0.0
    return "lost", 0.0, gross


def _cmeter1_bet_wins(
    bet: dict[str, Any], win: str, rdesc: str, card: str = ""
) -> bool:
    return _cmeter1_bet_outcome(bet, win, rdesc, card) == "won"


def _casino_result_ready_to_settle(
    gtype: str, win: str, rdesc: str = "", card: str = ""
) -> bool:
    """True only when result is settle-worthy.

    vlucky7 data2 always sends progress ``rdesc`` during OPEN rounds; treating
    that as a result settled bets in ~200ms so My Bet never showed them.
    """
    win_s = str(win or "").strip()
    rdesc_s = str(rdesc or "").strip()
    g = str(gtype or "").strip().lower()
    card_s = str(card or "").strip()

    # Goal / Goal2: need method text for method/combo; No Goal / player can use win alone.
    if g in ("goal", "goal2") or _is_casino_match_multi_book_gtype(g):
        g_key = g if g in ("goal", "goal2") else "goal2"
        _, player_ng, _method_ng = _goal_family_sids(g_key)
        if win_s == str(player_ng) or _goal2_norm_label(rdesc_s) == "no goal":
            return True
        if _goal2_norm_label(rdesc_s.split("#")[0] if rdesc_s else "") == "no goal":
            return True
        if win_s.isdigit() and (
            "#" in rdesc_s or re.search(r"goal\s+by\s+", rdesc_s, re.I)
        ):
            return True
        # Player board can settle from lastresults win; method stays pending via outcome.
        return win_s.isdigit()

    # Worli3 / Matka: need revealed 3 cards or pana|ocada rdesc.
    if g == "worli3" or g.startswith("worli3"):
        try:
            from casino_settle import worli_parse_cards, worli_parse_result_text
        except ImportError:
            return bool(win_s)
        if worli_parse_cards(card_s):
            return True
        if worli_parse_result_text(rdesc_s) or worli_parse_result_text(win_s):
            return True
        return False

    # Unique Teenpatti: lastresults win is always 0 — need all 6 table cards.
    if g == "teenunique":
        return _teenunique_parse_cards(card_s) is not None

    # Unlimited Joker Teenpatti: grade from 6 cards + bet's selected wild rank.
    if _is_joker_teen_gtype(g):
        if _joker_teen_parse_cards(card_s) is not None:
            return True
        return win_s in ("1", "2")

    # Joker Teenpatti 20-20: dealer joker + 6 player cards (or upstream win).
    if _is_joker20_gtype(g):
        joker, hand_a, hand_b = _poison_parse_deal(card_s)
        if joker is not None and len(hand_a) == 3 and len(hand_b) == 3:
            return True
        return win_s in ("1", "2")

    # Teen9 (Tiger/Lion/Dragon): side markets need all 9 cards; winner can use 1/2/3.
    if _is_teen9_gtype(g):
        if _teen9_parse_hands(card_s) is not None:
            return True
        return win_s in ("1", "2", "3")

    # Poker 1-Day: need 9 cards (2+2+5) for main+bonus; win 1/2 can settle main.
    if _is_poker_gtype(g):
        if _poker_parse_deal(card_s) is not None:
            return True
        return win_s in ("1", "2")

    # 20-20 Poker: need 9 cards for winner + hand-category sides.
    if _is_poker20_gtype(g):
        if _poker_parse_deal(card_s) is not None:
            return True
        return win_s in ("1", "2")

    # Poker 6 Players: need 17 cards; win 11–16 / 0 can settle main.
    if _is_poker6_gtype(g):
        if _poker6_parse_deal(card_s) is not None:
            return True
        if win_s == "0":
            return True
        if win_s.isdigit() and 11 <= int(win_s) <= 16:
            return True
        return False

    # Baccarat: need a finished deal (not first-4 only — third cards can flip winner).
    if _is_baccarat_gtype(g):
        return _baccarat_result_ready(win_s, rdesc_s, card_s)

    # Baccarat 2: same third-card rule as baccarat.
    if _is_baccarat2_gtype(g):
        return _baccarat_result_ready(win_s, rdesc_s, card_s)

    # 20-20 Dragon Tiger: need both cards for sides; win 1/2/3 can settle main.
    if _is_dt20_gtype(g):
        if _dt20_parse_cards(card_s) is not None:
            return True
        return win_s in ("1", "2", "3")

    # Dragon Tiger (dt6): need both cards for sides; win 1/2 can settle main.
    if _is_dt6_gtype(g):
        if _dt20_parse_cards(card_s) is not None:
            return True
        return win_s in ("1", "2")

    # 20-20 DTL: need 3 cards for sides; win 1/21/41 can settle winners.
    if _is_dtl20_gtype(g):
        if _dtl20_parse_cards(card_s) is not None:
            return True
        return win_s in ("1", "21", "41")

    # Race 20: suit must hit 5 cards (or popup rdesc / win 1–4).
    if _is_race20_gtype(g):
        if _race20_result(win_s, rdesc_s, card_s) is not None:
            return True
        return False

    # Race to 17: finished when total ≥17 or 5 cards (or full rdesc / win 0|1).
    if _is_race17_gtype(g):
        if _race17_result(win_s, rdesc_s, card_s) is not None:
            return True
        return False

    # Race to 2nd: need all 4 player cards (or win 1–4 / rdesc).
    if _is_race2_gtype(g):
        if _race2_parse_cards(card_s) is not None:
            return True
        if _race2_parse_rdesc(rdesc_s) is not None:
            return True
        return win_s in ("1", "2", "3", "4")

    # Dus ka Dum: need drawn card history (or win 1/2 Yes/No / rdesc).
    if _is_dum10_gtype(g):
        if _dum10_result(win_s, rdesc_s, card_s) is not None:
            return True
        return False

    # Trio: need all 3 cards (or full Yes/No rdesc).
    if _is_trio_gtype(g):
        if _trio_parse_hand(card_s) is not None:
            return True
        if _trio_parse_rdesc(rdesc_s) is not None:
            return True
        return False

    # Note Number: need all 6 cards (or full rdesc).
    if _is_notenum_gtype(g):
        if _notenum_result(win_s, rdesc_s, card_s) is not None:
            return True
        return False

    # 1 Card 20-20: need Player + Dealer cards (or win 1/2/3).
    if _is_teen120_gtype(g):
        if _teen120_parse_cards(card_s) is not None:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return win_s in ("1", "2", "3")

    # 1 Card One-Day: need Player + Dealer cards (or win 1/2/0; upstream Tie often win=3).
    if _is_teen1_gtype(g):
        if _teen1_parse_cards(card_s) is not None:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return win_s in ("0", "1", "2", "3")

    # The Trap: winner when trap (13–15) or score ≥16; win 1/2 can settle main.
    if _is_trap_gtype(g):
        if _trap_main_result(win_s, rdesc_s, card_s) is not None:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return False

    # 2 Cards Teenpatti: need 4 cards (or full rdesc / win 1–2).
    if _is_patti2_gtype(g):
        if _patti2_parse_hands(card_s) is not None:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return win_s in ("1", "2")

    # 29 Card Baccarat: need 6 cards (or full rdesc / win 1–2 / tie 0).
    if _is_teensin_gtype(g):
        if _teensin_parse_hands(card_s) is not None:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return win_s in ("0", "1", "2")

    # Muflis Teenpatti: need 6 cards (or full rdesc / win 1–2).
    if _is_teenmuf_gtype(g):
        if _teenmuf_parse_hands(card_s) is not None:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return win_s in ("0", "1", "2")

    # 32 Cards A: need resolved deal (or upstream win 1–4).
    if _is_card32_gtype(g):
        if _card32_compute_winner(card_s) is not None:
            return True
        return win_s in ("1", "2", "3", "4")

    # Andar Bahar 2 (abj): need joker + matching deal card (or win 1/2 for main).
    if _is_abj_gtype(g):
        if _abj_parse_deal(card_s) is not None and _abj_main_result(
            win_s, rdesc_s, card_s
        ):
            return True
        return win_s in ("1", "2")

    # War: need 7 cards (6 players + dealer); win list / 0 can settle winners.
    if _is_war_gtype(g):
        if _war_parse_cards(card_s) is not None:
            return True
        if win_s == "0" or win_s == "-":
            return True
        return bool(_war_parse_win_players(win_s, rdesc_s) is not None)

    # Amar Akbar Anthony: need card or full rdesc; win 1/2/3 can settle main.
    if _is_aaa_gtype(g):
        if rdesc_s and "#" in rdesc_s:
            return True
        if _lucky_card_rank(card_s):
            return True
        return win_s in ("1", "2", "3")

    # Bollywood Casino: need revealed card (or full rdesc); win 1–6 settles movies.
    if _is_btable_gtype(g):
        if _parse_btable_card(card_s):
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return win_s in ("1", "2", "3", "4", "5", "6")

    # Lottery Card: need 3 digits from cards / rdesc (popup win=0 is not a result).
    if _is_lottcard_gtype(g):
        return _lottcard_parse_result(win_s, rdesc_s, card_s) is not None

    # Cricket Match 20-20: need last-ball runs (card Ace–10 / win 1–10).
    if _is_cmatch20_gtype(g):
        return _cmatch20_last_ball_runs(win_s, rdesc_s, card_s) is not None

    # Casino Meter: need all 11 cards dealt.
    if _is_cmeter_gtype(g):
        if _cmeter_display_scores(card_s) is not None:
            return True
        return win_s in ("1", "2") and len(_cmeter_parse_cards(card_s)) >= 11

    # 1 Card Meter: need both fighter cards (or win 1/2/3 tie).
    if _is_cmeter1_gtype(g):
        if _cmeter1_parse_cards(card_s) is not None:
            return True
        if rdesc_s and ("fighter" in rdesc_s.lower() or "tie" in rdesc_s.lower()):
            return True
        return win_s in ("0", "1", "2", "3")

    # Teen8: main + side markets need full 9 hands (27 cards).
    if _is_teen8_gtype(g):
        return _teen8_parse_hands(card_s) is not None

    # 20-20 Teenpatti C: need 6 cards (sides + main); win 1/2 can settle main.
    if _is_teen20c_gtype(g):
        if _teen20c_parse_hands(card_s) is not None:
            return True
        return win_s in ("1", "2")

    # 20-20 Teenpatti (teen20): need 6 cards (sides + main); win 1/2 can settle main.
    if _is_teen20_gtype(g):
        if _teen20_parse_hands(card_s) is not None:
            return True
        return win_s in ("1", "2")

    # Teen Patti: win 0 = tie (main push); settle when win known or 6 cards out.
    if g in _CASINO_MAIN_RUNNER_BOOK_GTYPES or g == "teen62":
        if _is_poison_gtype(g):
            poison, hand_a, hand_b = _poison_parse_deal(card_s)
            if win_s in ("0", "1", "2"):
                return True
            if poison is not None:
                pr = poison[0]
                a_hit = any(c[0] == pr for c in hand_a)
                b_hit = any(c[0] == pr for c in hand_b)
                if a_hit ^ b_hit:
                    return True
                if a_hit and b_hit:
                    return True
                if len(hand_a) == 3 and len(hand_b) == 3:
                    return True
            return False
        # Instant Teenpatti 3.0: need B3 (slot 6) or win/rdesc.
        if _is_teen33_gtype(g):
            if _teen33_parse_cards(card_s) is not None:
                return True
            if win_s in ("0", "1", "2"):
                return True
            if rdesc_s and "player" in rdesc_s.lower():
                return True
            return False
        # Queen Top Open: need full B hand for Under/Over; win alone OK for main.
        if _is_teen41_gtype(g):
            if _teen_top_open_parse_cards(card_s, gtype=g) is not None:
                return True
            if win_s in ("0", "1", "2"):
                return True
            if rdesc_s and ("under" in rdesc_s.lower() or "over" in rdesc_s.lower()):
                return True
            return False
        if win_s in ("0", "1", "2"):
            return True
        if _revealed_card_count(card_s) >= 6:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return False

    # Mini SuperOver / Super Over: win 0/1/2, score rdesc, or any revealed ball.
    if _is_cricket_style_casino_gtype(g):
        if win_s in ("0", "1", "2"):
            return True
        if rdesc_s and re.search(r"[A-Za-z]+\s*:\s*\d+", rdesc_s):
            return True
        try:
            from casino_settle import superover_innings_balls

            if superover_innings_balls(card_s, gtype=g):
                return True
        except Exception:
            pass
        return False

    # Dolidana: need dice faces and/or sum; main also needs winner rdesc.
    if g == "dolidana":
        d1, d2 = _parse_dolidana_dice(card_s)
        if d1 is None:
            d1, d2 = _parse_dolidana_dice(rdesc_s)
        if d1 is not None:
            return True
        # Side markets can settle from sum alone (Odd/Even, Sum Total, </>7).
        if win_s.isdigit() and 2 <= int(win_s) <= 12:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return False

    # Mogambo: win 1/2, or full 3 cards / Winner#Total rdesc.
    if g == "mogambo":
        if win_s in ("1", "2"):
            return True
        if _revealed_card_count(card_s) >= 3:
            return True
        if rdesc_s and "#" in rdesc_s:
            return True
        return False

    # Lucky5 (Lucky 6) / Lucky7: need card or full rdesc (Tie win=0 still settles).
    try:
        lucky = _is_lucky_card_gtype(g)
    except Exception:
        lucky = "lucky" in g
    if lucky:
        if _casino_rdesc_is_progress_ticker(rdesc_s):
            return False
        if rdesc_s and "#" in rdesc_s:
            return True
        rank = _lucky_card_rank(card_s)
        if rank:
            return True
        # lastresults win 0/1/2 — fetch popup for sides / half.
        return win_s in ("0", "1", "2")

    # Beach / European / Unique roulette: pocket 0–36 (or American 00).
    # Unique Roulette gtype is ``ourroullete`` (no "roulette" substring).
    if "roulette" in g or "roullete" in g:
        pocket = _roulette_wheel_number(win_s, rdesc_s, card_s)
        if pocket == "00":
            return True
        if pocket.isdigit() and 0 <= int(pocket) <= 36:
            return True
        return False

    # Andar Bahar 50: progressive grade from shoe (win/rdesc often empty).
    if _is_ab3_gtype(g):
        return _revealed_card_count(card_s) > 0

    # Andar Bahar 20: wait for result rdesc / full shoe (win is often "0").
    if _is_ab20_gtype(g):
        return _ab20_result_ready(win_s, rdesc_s, card_s)

    # Andar Bahar 150: progressive grade from shoe (win/rdesc often empty).
    if _is_ab4_gtype(g):
        return _revealed_card_count(card_s) > 0

    # Lucky 15: data2 posts rdesc ('0 Run') with win empty — need parsed sid.
    if _is_lucky15_gtype(g):
        return bool(_lucky15_resolve_win(win_s, rdesc_s, card_s))

    # Sic Bo / Sic Bo 2: grade all boxes from three dice (lastresults win is one highlight).
    if _is_sicbo_gtype(g):
        return _sicbo_result_ready(win_s, rdesc_s, card_s)

    # Ball By Ball: grade from rdesc event (boundary / wicket / extra aggregates).
    if _is_ballbyball_gtype(g):
        return _ballbyball_result_ready(win_s, rdesc_s, card_s)

    # Instant Teenpatti (teen3): need B3 (slot 6) or at least win/rdesc.
    if _is_teen3_gtype(g):
        if _teen3_parse_cards(card_s) is not None:
            return True
        if win_s in ("0", "1", "2"):
            return True
        if rdesc_s and "player" in rdesc_s.lower():
            return True
        return False

    # Instant Teenpatti 2.0: need B3 (slot 6) or at least win/rdesc.
    if _is_teen32_gtype(g):
        if _teen32_parse_cards(card_s) is not None:
            return True
        if win_s in ("0", "1", "2"):
            return True
        if rdesc_s and "player" in rdesc_s.lower():
            return True
        return False

    if win_s:
        return True
    if not rdesc_s:
        return False
    return True


def _settle_round_bets(gtype: str, mid: int, win: str, rdesc: str = "") -> int:
    mid = _mid_int(mid)
    gtype = str(gtype or "").strip()
    if not gtype or mid <= 0:
        return 0

    win = str(win or "").strip()
    rdesc = str(rdesc or "")
    card = ""
    stored = _load_casino_round_t1_db(gtype, mid)
    if stored:
        if not win:
            win = str(stored.get("win") or "").strip()
        if not rdesc:
            rdesc = str(stored.get("rdesc") or "")
        if not card:
            card = str(stored.get("card") or "")
    if not card and "card|" in str(rdesc):
        card = str(rdesc).split("card|", 1)[-1].split("|", 1)[0].strip()

    if _is_lucky15_gtype(gtype):
        resolved = _lucky15_resolve_win(win, rdesc, card)
        if resolved:
            win = resolved

    cricket = _is_cricket_style_casino_gtype(gtype)
    with get_conn() as conn:
        cur = conn.cursor()
        if cricket:
            # Place: mid=t2 market mid, gmid=event/round id (= lastresults mid),
            # market_type=superover3/…. Match market mid OR all markets for event gmid.
            cur.execute(
                """
                SELECT id, user_id, gmid, mid, sid, nat, otype, odds, stake, liability, profit,
                       market_type, mname
                FROM bets
                WHERE status = 'pending'
                  AND (
                    gmid = %s
                    OR lower(coalesce(market_type, '')) = lower(%s)
                    OR gmid = %s
                  )
                  AND (
                    mid = %s
                    OR gmid = %s
                  )
                ORDER BY id ASC
                """,
                (gtype, gtype, str(mid), mid, str(mid)),
            )
        else:
            cur.execute(
                """
                SELECT id, user_id, gmid, mid, sid, nat, otype, odds, stake, liability, profit,
                       oname, etid, market_type
                FROM bets
                WHERE status = 'pending'
                  AND mid = %s
                  AND gmid = %s
                ORDER BY id ASC
                """,
                (mid, gtype),
            )
        cols = [d[0] for d in cur.description]
        rows = [dict(zip(cols, row)) for row in cur.fetchall()]
        if not rows:
            return 0

    needs_detail = (
        gtype == "dolidana"
        or _is_poison_gtype(gtype)
        or gtype == "teenunique"
        or _is_joker_teen_gtype(gtype)
        or _is_joker20_gtype(gtype)
        or _is_teen9_gtype(gtype)
        or _is_poker_gtype(gtype)
        or _is_poker20_gtype(gtype)
        or _is_poker6_gtype(gtype)
        or _is_baccarat_gtype(gtype)
        or _is_baccarat2_gtype(gtype)
        or _is_dt20_gtype(gtype)
        or _is_dt6_gtype(gtype)
        or _is_dtl20_gtype(gtype)
        or _is_card32_gtype(gtype)
        or _is_abj_gtype(gtype)
        or _is_ab20_gtype(gtype)
        or _is_war_gtype(gtype)
        or _is_aaa_gtype(gtype)
        or _is_btable_gtype(gtype)
        or _is_lottcard_gtype(gtype)
        or _is_cmatch20_gtype(gtype)
        or _is_cmeter_gtype(gtype)
        or _is_cmeter1_gtype(gtype)
        or _is_teen6_gtype(gtype)
        or _is_race20_gtype(gtype)
        or _is_race17_gtype(gtype)
        or _is_race2_gtype(gtype)
        or _is_dum10_gtype(gtype)
        or _is_trio_gtype(gtype)
        or _is_notenum_gtype(gtype)
        or _is_teen120_gtype(gtype)
        or _is_teen1_gtype(gtype)
        or _is_trap_gtype(gtype)
        or _is_patti2_gtype(gtype)
        or _is_teensin_gtype(gtype)
        or _is_teenmuf_gtype(gtype)
        or _is_teen8_gtype(gtype)
        or _is_teen20c_gtype(gtype)
        or _is_teen20_gtype(gtype)
        or (win and not rdesc)
        or _pending_needs_rdesc(rows)
        or cricket
        or _is_casino_match_multi_book_gtype(gtype)
        or gtype in ("goal", "goal2")
        or _is_ab4_gtype(gtype)
        or _is_ab3_gtype(gtype)
        or _is_lucky15_gtype(gtype)
        or _is_teen41_gtype(gtype)
        or _is_teen3_gtype(gtype)
        or _is_teen32_gtype(gtype)
        or _is_teen33_gtype(gtype)
        or _is_sicbo_gtype(gtype)
        or _is_ballbyball_gtype(gtype)
    )
    if needs_detail:
        fetched_win, fetched_rdesc, fetched_card = _fetch_round_result(gtype, mid)
        if fetched_win:
            win = fetched_win
        if fetched_rdesc:
            rdesc = fetched_rdesc
        if fetched_card:
            if cricket:
                from casino_settle import superover_prefer_progress_card

                card = superover_prefer_progress_card(card, fetched_card)
            else:
                card = fetched_card
        if _is_lucky15_gtype(gtype):
            resolved = _lucky15_resolve_win(win, rdesc, card)
            if resolved:
                win = resolved
        if (not card or not rdesc or not win) and not stored:
            stored = _load_casino_round_t1_db(gtype, mid)
        if stored:
            if not win:
                win = str(stored.get("win") or "").strip()
            if not rdesc:
                rdesc = str(stored.get("rdesc") or "")
            if cricket:
                from casino_settle import superover_prefer_progress_card

                card = superover_prefer_progress_card(
                    str(stored.get("card") or ""), card
                )
            elif not card:
                card = str(stored.get("card") or "")

    win, rdesc, card, lock_blocked = _apply_casino_manual_declare_lock(
        gtype, mid, win, rdesc, card
    )
    if lock_blocked:
        return 0

    if not _casino_result_ready_to_settle(gtype, win, rdesc, card):
        return 0

    # Persist staff decision into round cache (statement rem / lastresults).
    if _casino_manual_all_lock(mid):
        _persist_casino_manual_round_result(gtype, mid, win, rdesc, card)

    # Dolidana: parent popup has the binding dice + winner rdesc.
    if gtype == "dolidana" and (not card or not rdesc or "#" not in str(rdesc)):
        parent = _dolidana_parent_mid(mid)
        if parent and parent != int(mid):
            stored_p = _load_casino_round_t1_db(gtype, parent)
            if stored_p:
                pcard = str(stored_p.get("card") or "")
                pd1, pd2 = _parse_dolidana_dice(pcard)
                # Only reuse parent dice when this roll's sum matches (final roll).
                if not card and pd1 is not None:
                    wsum = int(win) if str(win).isdigit() else None
                    if wsum is None or wsum == pd1 + pd2:
                        card = pcard
                if not rdesc:
                    rdesc = str(stored_p.get("rdesc") or "")
                if not win:
                    win = str(stored_p.get("win") or "").strip()
        # Winner rdesc only exists on parent popup after a decisive win/lose roll.
        # Always try popup while main A/B is still open (pass rolls wipe live rdesc).
        if (not rdesc or "#" not in str(rdesc)) and any(
            int(_num(r.get("sid"))) in (1, 2) for r in rows
        ):
            fw, fr, fc = _fetch_round_result(gtype, parent or mid)
            if fw:
                win = win or fw
            if fr:
                rdesc = fr
            if fc and not card:
                card = fc
            # If popup returned a winner, prefer its card when live card is a pass.
            if fr and "#" in str(fr):
                fd1, fd2 = _parse_dolidana_dice(fc)
                cd1, cd2 = _parse_dolidana_dice(card)
                if fd1 is not None and (
                    cd1 is None
                    or _dolidana_dice_kind(cd1, cd2) == "pass"
                ):
                    if _dolidana_dice_kind(fd1, fd2) in ("win", "lose"):
                        card = fc or card

    settled = 0
    with get_conn() as conn:
        cur = conn.cursor()
        users_touched: set[int] = set()
        for row in rows:
            outcome = _casino_bet_outcome(row, win, rdesc, card)
            if outcome == "pending":
                # Pass dice / incomplete — leave main (or pair) pending.
                continue
            liability = _num(row["liability"])
            profit = _num(row["profit"])
            stake = _num(row.get("stake") or liability)
            user_id = int(row["user_id"])
            if outcome == "won" or outcome == "halfwin" or outcome in ("win25", "win20"):
                # halfwin = Baccarat Banker-6: still a win, half profit credited below.
                # win25 / win20 = ab3 Bahar first-card reduced payout.
                status = "won"
            elif outcome == "push":
                # Teen Patti main tie / ab3/ab4 auto-cancel → bets returned (no P/L).
                status = "cancelled"
            else:
                # half / lose80 still show as lost (partial stake deducted)
                status = "lost"
            # Claim the bet first (sports-settle pattern). Debiting before the
            # status flip lets concurrent data2/lastresults settle the same
            # pending row twice → double loss (e.g. 100000-100-100=99800).
            cur.execute(
                """
                UPDATE bets
                SET status = %s, settled_at = NOW()
                WHERE id = %s AND status = 'pending'
                """,
                (status, row["id"]),
            )
            if cur.rowcount <= 0:
                continue
            if outcome == "won":
                # Scraped settle: recalculate net profit from odds (not stake+profit).
                credit = _casino_net_win_profit(row)
                row_g = str(row.get("gmid") or row.get("market_type") or "")
                if _is_sicbo_gtype(row_g):
                    dice = _sicbo_parse_dice(card=card, rdesc=rdesc)
                    if dice:
                        credit = _sicbo_win_credit(row, dice)
                elif _is_cmeter_gtype(row_g):
                    amt = _cmeter_settle_amounts(row, win, rdesc, card)
                    credit = float(amt[1]) if amt else 0.0
                elif _is_cmeter1_gtype(row_g):
                    amt = _cmeter1_settle_amounts(row, win, rdesc, card)
                    credit = float(amt[1]) if amt else 0.0
                elif _is_teensin_gtype(row_g):
                    amt = _teensin_settle_amounts(row, win, rdesc, card)
                    if amt:
                        credit = float(amt[1])
                elif _is_teenmuf_gtype(row_g):
                    amt = _teenmuf_settle_amounts(row, win, rdesc, card)
                    if amt:
                        credit = float(amt[1])
                elif _is_teen20c_gtype(row_g) or _is_teen20_gtype(row_g):
                    amt = _teen20c_settle_amounts(row, win, rdesc, card)
                    if amt:
                        credit = float(amt[1])
                elif credit <= 0 and (
                    _is_ab4_gtype(row_g) or _is_ab3_gtype(row_g)
                ):
                    credit = stake
                credit = round(max(float(credit), 0.0), 2)
                if credit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance + %s, updated_at = NOW() WHERE id = %s",
                        (credit, user_id),
                    )
                # Persist settled net profit (statement / My Bet win column).
                cur.execute(
                    "UPDATE bets SET profit = %s WHERE id = %s",
                    (credit if credit > 0 else profit, row["id"]),
                )
            elif outcome == "win25":
                # ab3: Bahar win on immediate next card (pos 1–31) → 25% of stake.
                credit = round(max(stake, 0.0) * 0.25, 2)
                if credit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance + %s, updated_at = NOW() WHERE id = %s",
                        (credit, user_id),
                    )
                    cur.execute(
                        "UPDATE bets SET profit = %s WHERE id = %s",
                        (credit, row["id"]),
                    )
            elif outcome == "win20":
                # ab3: Bahar win on immediate next card (pos 33–45) → 20% of stake.
                credit = round(max(stake, 0.0) * 0.20, 2)
                if credit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance + %s, updated_at = NOW() WHERE id = %s",
                        (credit, user_id),
                    )
                    cur.execute(
                        "UPDATE bets SET profit = %s WHERE id = %s",
                        (credit, row["id"]),
                    )
            elif outcome == "halfwin":
                # Baccarat: Banker wins with total 6 → 50% of net profit (commission).
                credit = round(max(_casino_net_win_profit(row), 0.0) * 0.5, 2)
                if credit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance + %s, updated_at = NOW() WHERE id = %s",
                        (credit, user_id),
                    )
                    cur.execute(
                        "UPDATE bets SET profit = %s WHERE id = %s",
                        (credit, row["id"]),
                    )
            elif outcome == "push":
                pass
            elif outcome == "half":
                # Lucky5/7 / dolidana </>7 on sum=7: lose 50% of stake.
                half_loss = round(max(stake, 0.0) * 0.5, 2)
                if half_loss > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                        (half_loss, user_id),
                    )
                # Statement uses −liability for lost rows — store the half debit.
                cur.execute(
                    "UPDATE bets SET liability = %s, profit = %s WHERE id = %s",
                    (half_loss, 0.0, row["id"]),
                )
            elif outcome == "lose80":
                # ab4: opposite-side same value → 20% refund (lose 80% of stake).
                loss80 = round(max(stake, 0.0) * 0.8, 2)
                if loss80 > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                        (loss80, user_id),
                    )
            elif _is_cmeter_gtype(str(row.get("gmid") or row.get("market_type") or "")):
                amt = _cmeter_settle_amounts(row, win, rdesc, card)
                debit = float(amt[2]) if amt else liability
                if debit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                        (debit, user_id),
                    )
                # Statement uses −liability for lost rows — store actual meter debit.
                cur.execute(
                    "UPDATE bets SET liability = %s, profit = %s WHERE id = %s",
                    (debit, debit, row["id"]),
                )
            elif _is_cmeter1_gtype(str(row.get("gmid") or row.get("market_type") or "")):
                amt = _cmeter1_settle_amounts(row, win, rdesc, card)
                debit = float(amt[2]) if amt else liability
                if debit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                        (debit, user_id),
                    )
                # P/L book stays stake×12 lock; settled loss is stake×|diff| (e.g. 600 not 1200).
                cur.execute(
                    "UPDATE bets SET liability = %s, profit = %s WHERE id = %s",
                    (debit, debit, row["id"]),
                )
            elif liability > 0:
                cur.execute(
                    "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                    (liability, user_id),
                )
            users_touched.add(user_id)
            settled += 1

        for user_id in users_touched:
            _refresh_exposure(cur, user_id)
    return settled


def _settle_from_lastresults_list(gtype: str, res: list[Any]) -> None:
    if not gtype or not isinstance(res, list):
        return
    for item in res:
        if not isinstance(item, dict):
            continue
        mid = item.get("mid")
        win = item.get("win")
        if mid is None:
            continue
        if win is None and _is_lucky15_gtype(gtype):
            win = _lucky15_resolve_win(
                "",
                str(item.get("nat") or item.get("rdesc") or ""),
                "",
            )
        if win is None:
            continue
        mid_i = _mid_int(mid)
        if mid_i <= 0:
            continue
        # Prefer exact string mid when present (avoids any prior float coercion).
        if isinstance(mid, str) and re.fullmatch(r"\d+", mid.strip()):
            mid_i = int(mid.strip())
        if _is_cricket_style_casino_gtype(gtype) or _is_ballbyball_gtype(gtype):
            prev = _load_casino_round_t1_db(gtype, mid_i) or {}
            _store_casino_round_t1(
                gtype,
                mid_i,
                {
                    "mid": mid_i,
                    "gtype": gtype,
                    "win": str(win),
                    "card": str(prev.get("card") or "1"),
                    "rdesc": str(
                        item.get("nat")
                        or item.get("rdesc")
                        or prev.get("rdesc")
                        or ""
                    ),
                },
            )
        elif _is_lucky_card_gtype(gtype):
            # lastresults win + data2 face → full modal rdesc for Last Result click.
            prev = _load_casino_round_t1_db(gtype, mid_i) or {}
            payload = {
                "mid": mid_i,
                "gtype": gtype,
                "win": str(win),
                "card": str(prev.get("card") or ""),
                "rdesc": str(prev.get("rdesc") or ""),
            }
            payload = _lucky_enrich_popup_t1(payload)
            if (
                payload.get("card")
                or payload.get("rdesc")
                or payload.get("win")
            ):
                _store_casino_round_t1(gtype, mid_i, payload)
        _settle_round_bets(gtype, mid_i, str(win))


def _retry_casino_settlement(gtype: str) -> None:
    """Settle pending rounds using cached last results (no live API call)."""
    gtype = str(gtype or "").strip()
    if not gtype:
        return
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT DISTINCT mid, gmid
                FROM bets
                WHERE status = 'pending'
                  AND (gmid = %s OR lower(coalesce(market_type, '')) = lower(%s))
                """,
                (gtype, gtype),
            )
            pending_rows = cur.fetchall()
        if not pending_rows:
            return
        pending_mids = {int(row[0]) for row in pending_rows if row[0]}
        pending_event_gmids = set()
        for row in pending_rows:
            try:
                pending_event_gmids.add(int(str(row[1])))
            except (TypeError, ValueError):
                pass
        for item in _CASINO_LAST_RES.get(gtype) or []:
            if not isinstance(item, dict):
                continue
            mid = item.get("mid")
            win = item.get("win")
            if mid is None or win is None:
                continue
            mid_i = int(mid)
            if mid_i in pending_mids or mid_i in pending_event_gmids:
                _settle_round_bets(gtype, mid_i, str(win))
    except Exception:
        return


def _settle_stale_casino_rounds(gtype: str, current_mid: int) -> None:
    """Settle pending bets from ended rounds when live data shows a newer mid."""
    gtype = str(gtype or "").strip()
    try:
        current_mid = int(current_mid)
    except (TypeError, ValueError):
        return
    if not gtype or current_mid <= 0:
        return
    cricket = _is_cricket_style_casino_gtype(gtype)
    try:
        with get_conn() as conn:
            cur = conn.cursor()
            if cricket:
                # Cricket mid is market id; stale detect by event gmid vs t1 current mid.
                cur.execute(
                    """
                    SELECT DISTINCT gmid
                    FROM bets
                    WHERE status = 'pending'
                      AND (gmid = %s OR lower(coalesce(market_type, '')) = lower(%s))
                      AND gmid ~ '^[0-9]+$'
                      AND gmid::bigint < %s
                    ORDER BY gmid ASC
                    """,
                    (gtype, gtype, current_mid),
                )
                stale_keys = [str(row[0]) for row in cur.fetchall()]
            else:
                cur.execute(
                    """
                    SELECT DISTINCT mid
                    FROM bets
                    WHERE status = 'pending' AND gmid = %s AND mid < %s
                    ORDER BY mid ASC
                    """,
                    (gtype, current_mid),
                )
                stale_keys = [str(row[0]) for row in cur.fetchall()]
        if not stale_keys:
            return
        _settle_from_live_lastresults(gtype)
        for item in _CASINO_LAST_RES.get(gtype) or []:
            if not isinstance(item, dict):
                continue
            mid = item.get("mid")
            win = item.get("win")
            if mid is None or win is None:
                continue
            mid_i = int(mid)
            if str(mid_i) in stale_keys or mid_i in {int(k) for k in stale_keys if k.isdigit()}:
                _settle_round_bets(gtype, mid_i, str(win))
        with get_conn() as conn:
            cur = conn.cursor()
            if cricket:
                cur.execute(
                    """
                    SELECT DISTINCT gmid
                    FROM bets
                    WHERE status = 'pending'
                      AND (gmid = %s OR lower(coalesce(market_type, '')) = lower(%s))
                      AND gmid ~ '^[0-9]+$'
                      AND gmid::bigint < %s
                    ORDER BY gmid ASC
                    """,
                    (gtype, gtype, current_mid),
                )
                stale_keys = [str(row[0]) for row in cur.fetchall()]
            else:
                cur.execute(
                    """
                    SELECT DISTINCT mid
                    FROM bets
                    WHERE status = 'pending' AND gmid = %s AND mid < %s
                    ORDER BY mid ASC
                    """,
                    (gtype, current_mid),
                )
                stale_keys = [str(row[0]) for row in cur.fetchall()]
        for stale_key in stale_keys:
            try:
                stale_mid = int(stale_key)
            except (TypeError, ValueError):
                continue
            win, rdesc, card = _fetch_round_result(gtype, stale_mid)
            if _casino_result_ready_to_settle(gtype, win, rdesc, card):
                _settle_round_bets(gtype, stale_mid, win, rdesc)
    except Exception:
        return


def _settle_from_live_lastresults(gtype: str) -> None:
    if not gtype:
        return
    try:
        from crypto_utils import decrypt_payload
        from live_api_proxy import proxy_api

        api_path = (
            "/api/front/vcasino/lastresultsnew"
            if str(gtype).lower().startswith("v")
            else "/api/front/casino/lastresultsnew"
        )
        st, body, _ = proxy_api(
            f"{api_path}?gtype={gtype}",
            method="POST",
            body=b"{}",
        )
        if st != 200 or not body:
            return
        outer = json.loads(body)
        inner = outer
        if isinstance(outer.get("data"), str):
            inner = decrypt_payload(outer["data"])
        if int(inner.get("status") or 0) != 200:
            return
        data = inner.get("data")
        if not isinstance(data, dict):
            data = {}
        res = data.get("res") or []
        _cache_casino_results(gtype, res)
        _settle_from_lastresults_list(gtype, res)
    except Exception:
        return


def _settle_cricket_market_bets(
    gtype: str, market_mid: int, winning_sids: set[int]
) -> int:
    """Settle casino cricket/bookmaker bets on one t2 market."""
    if not gtype or not market_mid:
        return 0
    win = str(next(iter(winning_sids))) if len(winning_sids) == 1 else ""
    if not win and not winning_sids:
        # Void market
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                UPDATE bets SET status = 'cancelled', settled_at = NOW()
                WHERE status = 'pending'
                  AND mid = %s
                  AND (
                    gmid = %s
                    OR lower(coalesce(market_type, '')) = lower(%s)
                    OR gmid = %s
                  )
                """,
                (market_mid, gtype, gtype, str(market_mid)),
            )
            n = cur.rowcount
            if n:
                # Refresh exposure for touched users
                cur.execute(
                    """
                    SELECT DISTINCT user_id FROM bets
                    WHERE mid = %s
                      AND (gmid = %s OR lower(coalesce(market_type, '')) = lower(%s))
                      AND settled_at > NOW() - INTERVAL '5 seconds'
                    """,
                    (market_mid, gtype, gtype),
                )
                for (uid,) in cur.fetchall():
                    _refresh_exposure(cur, int(uid))
            return n
    return _settle_round_bets(gtype, market_mid, win, "")


def maybe_settle_from_casino_api(
    path: str,
    payload: dict[str, Any],
    req: Optional[dict[str, Any]] = None,
) -> None:
    if not payload or int(payload.get("status") or 0) != 200:
        return

    name = urlparse(path).path.rsplit("/", 1)[-1]
    data = payload.get("data")
    if data is None:
        data = {}

    gtype = _resolve_casino_gtype(path, payload, req)
    if not gtype:
        return

    if name == "data2":
        # worli3 tab array — settle CLOSED rows
        if isinstance(data, list):
            _casino_data2_store_mem(gtype, data)
            try:
                from casino_settle import settle_worli3_market_rows
            except ImportError:
                settle_worli3_market_rows = None  # type: ignore[assignment]
            if settle_worli3_market_rows:
                for mid, wins, rdesc in settle_worli3_market_rows(data, gtype):
                    win = str(next(iter(wins))) if len(wins) == 1 else ""
                    _settle_round_bets(gtype, mid, win, rdesc)
            return

        if not isinstance(data, dict):
            data = {}

        # Keep placebet hot — SPA polls this every ~1s while on the game page.
        _casino_data2_store_mem(gtype, data)

        # cricket t1/t2 — per-market settlement + lastresults for event-level bookmaker
        if isinstance(data.get("t2"), list):
            t1 = data.get("t1") if isinstance(data.get("t1"), dict) else {}
            if _is_cricket_style_casino_gtype(gtype) and t1:
                _superover_store_progress(gtype, t1, data.get("t2") or [])
            for market in data["t2"]:
                if not isinstance(market, dict):
                    continue
                winners = _market_winning_sids(market)
                if winners is None:
                    continue
                market_mid = int(_num(market.get("mid")))
                if market_mid:
                    _settle_cricket_market_bets(gtype, market_mid, winners)
            if _is_cricket_style_casino_gtype(gtype) and _has_pending_casino_bets(gtype):
                current_event = int(
                    _num((t1 or {}).get("gmid") or (t1 or {}).get("oldgmid") or 0)
                )
                if current_event > 0:
                    # Grade ball/session fancy from live/progress card for this event.
                    stored = _load_casino_round_t1_db(gtype, current_event)
                    card_s = str(
                        (stored or {}).get("card") or (t1 or {}).get("card") or ""
                    )
                    rdesc_s = str((stored or {}).get("rdesc") or "")
                    win_s = str((stored or {}).get("win") or "")
                    if card_s or rdesc_s or win_s:
                        _settle_round_bets(gtype, current_event, win_s, rdesc_s)
                    _settle_stale_casino_rounds(gtype, current_event)
                else:
                    _settle_from_live_lastresults(gtype)
            return

        mid = data.get("mid")
        win = data.get("win")
        rdesc = data.get("rdesc")
        card = data.get("card") or data.get("winnat") or ""
        gtype_l = str(gtype).lower()
        if gtype_l == "worli3" or gtype_l.startswith("worli3"):
            # Matka: settle only when 3 cards revealed (list gno is market family, not ocada).
            try:
                from casino_settle import worli_parse_cards
            except ImportError:
                worli_parse_cards = None  # type: ignore[assignment]
            parsed = worli_parse_cards(str(card)) if worli_parse_cards else None
            if parsed and mid:
                _digits, pana, ocada = parsed
                detail = f"pana|{pana}|ocada|{ocada}|card|{card}"
                _store_casino_round_t1(
                    gtype,
                    int(_num(mid)),
                    {
                        "mid": int(_num(mid)),
                        "gtype": gtype,
                        "win": str(ocada),
                        "rdesc": detail,
                        "card": str(card),
                    },
                )
                _settle_round_bets(gtype, int(_num(mid)), str(ocada), detail)
            return
        if gtype_l == "dolidana":
            parent_mid = _mid_int(mid) if mid else 0
            side_mids: list[int] = []
            for row in data.get("sub") or []:
                if not isinstance(row, dict):
                    continue
                sm = _mid_int(row.get("mid"))
                if sm > 0 and sm not in side_mids:
                    side_mids.append(sm)
            d1, d2 = _parse_dolidana_dice(str(card))
            store_mids = list(side_mids)
            if parent_mid and (d1 is not None or rdesc or win):
                _dolidana_store_roll_result(
                    gtype,
                    parent_mid,
                    str(card or ""),
                    rdesc=str(rdesc or ""),
                    win=str(win or ""),
                    side_mids=store_mids,
                )
            if parent_mid:
                _settle_stale_casino_rounds(gtype, parent_mid)
            # Side bets settle on roll sub-mid; main waits on parent for win/lose.
            settle_targets = list(side_mids) if side_mids else (
                [parent_mid] if parent_mid else []
            )
            if parent_mid and parent_mid not in settle_targets:
                settle_targets.append(parent_mid)
            for target in settle_targets:
                stored = _load_casino_round_t1_db(gtype, target) or {}
                tw = str(win or stored.get("win") or "")
                tr = str(rdesc or stored.get("rdesc") or "")
                tc = str(card or stored.get("card") or "")
                if d1 is not None and not tw:
                    tw = str(d1 + d2)
                if _casino_result_ready_to_settle(gtype, tw, tr, tc):
                    _settle_round_bets(gtype, target, tw, tr)
                elif _has_pending_casino_bets(gtype):
                    _settle_from_live_lastresults(gtype)
                    break
            return
        if mid:
            current_mid = _mid_int(mid)
            win_s = str(win or "")
            rdesc_s = str(rdesc or "")
            card_s = str(card or "")
            if _is_lucky15_gtype(gtype):
                resolved = _lucky15_resolve_win(win_s, rdesc_s, card_s)
                if resolved:
                    win_s = resolved
            if win_s or rdesc_s or _revealed_card_count(card_s):
                payload = {
                    "mid": current_mid,
                    "gtype": gtype,
                    "win": win_s,
                    "rdesc": rdesc_s,
                    "card": card_s,
                }
                if _is_lucky_card_gtype(gtype):
                    payload = _lucky_enrich_popup_t1(payload)
                _store_casino_round_t1(
                    gtype,
                    current_mid,
                    payload,
                )
            _settle_stale_casino_rounds(gtype, current_mid)
            if _casino_result_ready_to_settle(gtype, win_s, rdesc_s, card_s):
                _settle_round_bets(gtype, current_mid, win_s, rdesc_s)
            elif _has_pending_casino_bets(gtype):
                _settle_from_live_lastresults(gtype)
        return

    if name == "lastresultsnew":
        res = data.get("res") or []
        _cache_casino_results(gtype, res)
        _settle_from_lastresults_list(gtype, res)


def _parse_scorecard_match_winner(scorecard: dict[str, Any]) -> Optional[str]:
    """From dimclscore: 'WI  won the match' / 'IND W won by 5 wickets' → winner token."""
    msg = str(scorecard.get("spnmessage") or "").strip()
    if not msg:
        return None
    m = re.search(r"^(.+?)\s+won\b", msg, re.I)
    if not m:
        return None
    winner = m.group(1).strip().rstrip(".")
    # Ignore chase messages like "SFU Needed ..."
    if re.search(r"\bneeded\b|\brequire", winner, re.I):
        return None
    return winner or None


def _fetch_sport_markets_for_settle(
    gmid: str, etid: int
) -> tuple[list[dict[str, Any]], bool]:
    """Merge live + snapshot + scrape file — keep MATCH_ODDS when feed drops it.

    Returns (markets, feed_gone). feed_gone when upstream status 300 (event gone).
    """
    live, feed_gone = _fetch_live_sport_markets(gmid, etid)
    pc_store = _fetch_pc_results_store(gmid, etid)
    snapshot = _load_game_markets_snapshot(gmid, etid)
    locked = _load_result_lock(gmid, etid)
    file_mkts = _scrape_file_markets(gmid, etid)
    # PC sticky store + local lock beat later empty/suspended polls.
    merged = _merge_game_markets_by_mid(file_mkts, snapshot, live, locked, pc_store)
    if live and _markets_have_explicit_winner(live):
        _save_result_lock(gmid, etid, live)
    if merged:
        _save_game_markets_snapshot(gmid, etid, merged)
    return merged, feed_gone


def _settle_gmid_match_by_winner_nats(gmid: str, winner_nats: list[str]) -> int:
    """Settle open MATCH_ODDS/BM/team-winner bets on gmid by runner name."""
    gmid = str(gmid or "").strip()
    nats = [str(n).strip() for n in (winner_nats or []) if str(n).strip()]
    if not gmid or not nats:
        return 0
    settled = 0
    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(
            """
            SELECT DISTINCT mid, sid, nat, mname
            FROM bets
            WHERE gmid = %s AND status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) = ANY(%s)
            """,
            (gmid, [t.lower() for t in _MATCH_RUNNER_TYPES]),
        )
        rows = [dict(r) for r in cur.fetchall()]
    by_mid: dict[int, list[dict[str, Any]]] = {}
    for row in rows:
        if not _bet_row_is_team_runner_market(row):
            continue
        mid = int(_num(row.get("mid")))
        if mid <= 0:
            continue
        by_mid.setdefault(mid, []).append(row)
    for mid, group in by_mid.items():
        yes_no = {str(r.get("nat") or "").strip().upper() for r in group}
        if yes_no <= {"YES", "NO"}:
            continue
        winning_sids = {
            int(_num(r.get("sid")))
            for r in group
            if int(_num(r.get("sid")))
            and any(
                _team_nat_matches_winner(str(r.get("nat") or ""), w) for w in nats
            )
        }
        # Safety: if no pending sid matched the declared winner name, do not
        # mass-lose the rest of the market from a flimsy cross-nat token
        # (classic live false "The Draw" case). Require at least one sid hit
        # OR a non-draw/tie winner name that clearly maps to a runner.
        nats_l = [x.lower() for x in nats]
        drawish = all(
            ("draw" in x) or x in ("tie", "tied", "thedraw")
            for x in nats_l
        )
        if not winning_sids and drawish:
            print(
                f"[sports-settle:cross-nat-skip] gmid={gmid} mid={mid} "
                f"winners={nats!r} reason=draw_without_sid",
                flush=True,
            )
            continue
        n = _settle_sports_market_bets(
            gmid, mid, winning_sids, void=False, winner_nats=nats
        )
        if n:
            settled += n
            print(
                f"[sports-settle:cross-nat] gmid={gmid} mid={mid} "
                f"winners={nats!r} sids={sorted(winning_sids)} settled={n}",
                flush=True,
            )
    return settled


def settle_match_markets_from_scorecard(
    gmid: str, scorecard: Optional[dict[str, Any]]
) -> int:
    """
    When scoreboard declares a team winner (scrape result text) but gamedata
    already dropped markets — settle MATCH_ODDS / Bookmaker / Tied by runner name.
    """
    gmid = str(gmid or "").strip()
    if not gmid or not scorecard:
        return 0
    winner = _parse_scorecard_match_winner(scorecard)
    if not winner:
        return 0
    settled = _settle_gmid_match_by_winner_nats(gmid, [winner])
    if settled:
        print(
            f"[sports-settle:match-score] gmid={gmid} winner={winner!r} settled={settled}",
            flush=True,
        )
    return settled


def _settle_sports_market_bets(
    gmid: str,
    mid: int,
    winning_sids: set[int],
    *,
    void: bool = False,
    winner_nats: Optional[list[str]] = None,
) -> int:
    """Settle open sports bets on one market — scraped user_db._settle_sports_market_bets."""
    gmid = str(gmid or "").strip()
    mid = int(mid or 0)
    if not gmid or mid <= 0:
        return 0
    sport_types = list(SPORT_MARKET_TYPES | {"fancy2", "meter"})
    nat_winners = [str(n).strip() for n in (winner_nats or []) if str(n).strip()]
    settled = 0
    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(
            """
            SELECT id, user_id, sid, nat, stake, profit, liability, otype, market_type, odds, oname
            FROM bets
            WHERE gmid = %s AND mid = %s AND status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) = ANY(%s)
            """,
            (gmid, mid, [t.lower() for t in sport_types]),
        )
        rows = [dict(r) for r in cur.fetchall()]
        if not rows:
            return 0

        by_user: dict[int, list[dict[str, Any]]] = {}
        for row in rows:
            by_user.setdefault(int(row["user_id"]), []).append(row)

        for user_id, user_rows in by_user.items():
            for row in user_rows:
                bet_id = int(row["id"])
                stake = _num(row["stake"])
                liability = _num(row.get("liability") or stake)
                otype = str(row.get("otype") or "back").lower()
                if void:
                    status = "cancelled"
                    credit = 0.0
                    debit = 0.0
                else:
                    sid = int(_num(row.get("sid")))
                    nat = str(row.get("nat") or "")
                    # Prefer runner-name match when cross-settling MATCH_ODDS from BM
                    # (sids differ) or horse rows with sid=0.
                    if nat_winners:
                        selection_won = any(
                            _team_nat_matches_winner(nat, w) for w in nat_winners
                        )
                    else:
                        selection_won = sid in winning_sids
                    # Back wins with selection; Lay loses when selection wins
                    bet_won = (not selection_won) if otype == "lay" else selection_won
                    status = "won" if bet_won else "lost"
                    if bet_won:
                        credit = _sports_win_credit(row)
                        debit = 0.0
                    else:
                        credit = 0.0
                        debit = stake if otype == "back" else liability

                cur.execute(
                    """
                    UPDATE bets
                    SET status = %s, settled_at = NOW()
                    WHERE id = %s AND status IN ('pending', 'matched')
                    """,
                    (status, bet_id),
                )
                if cur.rowcount <= 0:
                    continue
                settled += 1
                if credit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance + %s, updated_at = NOW() WHERE id = %s",
                        (credit, user_id),
                    )
                elif debit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                        (debit, user_id),
                    )
            _refresh_exposure(cur, user_id)
    if settled:
        print(
            f"[sports-settle] gmid={gmid} mid={mid} void={void} "
            f"winners={sorted(winning_sids)} settled={settled}",
            flush=True,
        )
    return settled


def _fancy_volume(row: dict[str, Any]) -> float:
    """Fancy size/volume % — oname when numeric, else lay liability, else 100."""
    oname = str(row.get("oname") or "").strip()
    nat = str(row.get("nat") or "").strip()
    if oname and oname != nat and not oname.startswith(("r:", "k:")):
        try:
            vol = float(oname)
            if vol > 0:
                return vol
        except (TypeError, ValueError):
            pass
    # No/lay size is stored as liability = size% × stake / 100
    if str(row.get("otype") or "back").lower() == "lay":
        stake = _num(row.get("stake"))
        liab = _num(row.get("liability"))
        if stake > 0 and liab > 0:
            return round(liab * 100.0 / stake, 4)
    return 100.0


def _fancy_pnl_at_run(
    stake: float,
    run_line: float,
    pct: float,
    otype: str,
    actual_run: float,
) -> float:
    """Scraped user_db._fancy_pnl_at_run — back wins if runs >= line."""
    otype = str(otype or "back").lower()
    hit = actual_run >= run_line
    profit = pct * stake / 100.0
    if otype == "back":
        return profit if hit else -stake
    return -profit if hit else stake


def _binary_fancy_rate_profit(stake: float, rate: float) -> float:
    """
    Cash profit on a winning back for binary fancy1/session/oddeven.
    Decimal odds (1.01..50) → stake*(odds-1)  e.g. 1000@1.95 → 950.
    Percent/size (e.g. 80..200) → rate*stake/100.
    Never treat liquidity oname (500000) as rate — callers must pass odds/uRate.
    """
    r = float(rate or 0)
    s = float(stake or 0)
    if 1.01 <= r < 50.0:
        return s * (r - 1.0)
    return r * s / 100.0


def _binary_fancy_pnl(stake: float, pct: float, otype: str, *, hit: bool) -> float:
    """fancy1 / session / oddeven — two-outcome P/L."""
    otype = str(otype or "back").lower()
    profit = _binary_fancy_rate_profit(stake, pct)
    if otype == "back":
        return profit if hit else -float(stake)
    return -profit if hit else float(stake)


def _fancy_run_ladder_local(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Run/Amount popup rows — same shape as scraped fancybookdata (`run`, `amt`)."""
    if not rows:
        return []
    gtype = _row_book_market_family(rows[0])
    # session / fancy1 / oddeven → two-outcome book (0 miss / 1 hit)
    if gtype in _PCT_LINE_GTYPES:
        return [
            {"run": 0, "amt": round(_binary_line_pnl_rows(rows, hit=False), 2)},
            {"run": 1, "amt": round(_binary_line_pnl_rows(rows, hit=True), 2)},
        ]
    # Normal fancy (+ meter/fancy2 run lines) → integer run ladder around bet lines
    run_ladder_types = frozenset({"fancy", "fancy2", "meter"})
    if gtype not in run_ladder_types:
        stake = _num(rows[0].get("stake"))
        pct = _fancy_row_pct(rows[0])
        otype = str(rows[0].get("otype") or "back").lower()
        if otype == "back":
            return [
                {"run": 0, "amt": round(-stake, 2)},
                {"run": 1, "amt": round(pct * stake / 100.0, 2)},
            ]
        return [
            {"run": 0, "amt": round(stake, 2)},
            {"run": 1, "amt": round(-pct * stake / 100.0, 2)},
        ]

    run_lines = [int(round(_num(r.get("odds")))) for r in rows if _num(r.get("odds")) > 0]
    if not run_lines:
        return []
    lo, hi = min(run_lines), max(run_lines)
    pad = max(5, (hi - lo) // 2 + 3)
    ladder: list[dict[str, Any]] = []
    for test_run in range(lo - pad, hi + pad + 1):
        pnl = 0.0
        for row in rows:
            pnl += _fancy_pnl_at_run(
                _num(row.get("stake")),
                _num(row.get("odds")),
                _fancy_row_pct(row),
                str(row.get("otype") or "back"),
                float(test_run),
            )
        ladder.append({"run": test_run, "amt": round(pnl, 2)})
    return ladder


def _fancy_row_pct(row: dict[str, Any]) -> float:
    """Rate % for settle — fancy uses size/volume; fancy1/oddeven/khado use odds (uRate)."""
    # Prefer book family so Normal (mname) still uses size, not uRate/odds.
    gtype = _row_book_market_family(row)
    if gtype in ("fancy", "fancy2", "meter"):
        return _fancy_volume(row)
    oname = str(row.get("oname") or "")
    if oname.startswith("k:"):
        try:
            return float(oname[2:])
        except ValueError:
            pass
    # oddeven / session / fancy1: always prefer odds/uRate — never liquidity oname
    if gtype in ("oddeven", "session", "fancy1"):
        odds = _num(row.get("odds"))
        if odds > 0:
            return odds
        return 100.0
    vol = _fancy_volume(row)
    if gtype == "khado" and vol > 0:
        return vol
    odds = _num(row.get("odds"))
    return odds if odds > 0 else vol


def _is_oddeven_bet(row: dict[str, Any]) -> bool:
    mtype = str(row.get("market_type") or "").lower()
    nat = str(row.get("nat") or "").lower()
    return mtype == "oddeven" or "odd even" in nat or "oddeven" in nat


def _settle_binary_fancy_bets(
    gmid: str,
    mid: int,
    sid: int,
    *,
    hit: bool,
) -> int:
    """Settle fancy1/oddeven/session binary outcome for one section."""
    gmid = str(gmid or "").strip()
    mid = int(mid or 0)
    sid = int(sid or 0)
    if not gmid or mid <= 0 or sid <= 0:
        return 0
    fancy_types = list(_FANCY_GTYPES_LOCAL | {"fancy2", "meter"})
    settled = 0
    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(
            """
            SELECT id, user_id, sid, stake, profit, liability, otype, market_type, mname, odds, oname, nat
            FROM bets
            WHERE gmid = %s AND mid = %s AND sid = %s
              AND status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) = ANY(%s)
            """,
            (gmid, mid, sid, [t.lower() for t in fancy_types]),
        )
        rows = [dict(r) for r in cur.fetchall()]
        if not rows:
            return 0
        by_user: dict[int, list[dict[str, Any]]] = {}
        for row in rows:
            by_user.setdefault(int(row["user_id"]), []).append(row)
        for user_id, user_rows in by_user.items():
            for row in user_rows:
                bet_id = int(row["id"])
                stake = _num(row["stake"])
                pct = _fancy_row_pct(row)
                otype = str(row.get("otype") or "back").lower()
                pnl = _binary_fancy_pnl(stake, pct, otype, hit=hit)
                if pnl > 0:
                    status, credit, debit = "won", round(pnl, 2), 0.0
                elif pnl < 0:
                    status, credit, debit = "lost", 0.0, round(-pnl, 2)
                else:
                    status, credit, debit = "cancelled", 0.0, 0.0
                cur.execute(
                    """
                    UPDATE bets
                    SET status = %s, settled_at = NOW()
                    WHERE id = %s AND status IN ('pending', 'matched')
                    """,
                    (status, bet_id),
                )
                if cur.rowcount <= 0:
                    continue
                settled += 1
                if credit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance + %s, updated_at = NOW() WHERE id = %s",
                        (credit, user_id),
                    )
                elif debit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                        (debit, user_id),
                    )
            _refresh_exposure(cur, user_id)
    if settled:
        print(
            f"[sports-settle:binary] gmid={gmid} mid={mid} sid={sid} "
            f"hit={hit} settled={settled}",
            flush=True,
        )
    return settled


def settle_fancy1_from_market_rem(
    gmid: str, mid: int, sections: list[Any]
) -> int:
    """
    fancy1 rem result (scrape): e.g. '**Lunch Favourite is SFU**' on a section.
    That section's sid is the winning selection; other sids on the mid lose.
    """
    gmid = str(gmid or "").strip()
    mid = int(mid or 0)
    if not gmid or mid <= 0:
        return 0
    rem_sids: list[int] = []
    for sec in sections:
        if not isinstance(sec, dict):
            continue
        rem = str(sec.get("rem") or "").strip()
        if not rem:
            continue
        declared = _parse_rem_declared_team(rem)
        if not declared and not re.search(r"favourite|\bis\b", rem, re.I):
            continue
        sid = int(_num(sec.get("sid")))
        if sid:
            rem_sids.append(sid)
    if not rem_sids:
        return 0
    win_sid = rem_sids[0]
    settled = 0
    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT DISTINCT sid FROM bets
            WHERE gmid = %s AND mid = %s AND status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) IN ('fancy1', 'session')
            """,
            (gmid, mid),
        )
        sids = [int(r[0]) for r in cur.fetchall() if r[0]]
    for sid in sids:
        hit = sid == win_sid
        settled += _settle_binary_fancy_bets(gmid, mid, sid, hit=hit)
    return settled


def settle_oddeven_from_score(
    gmid: str, mid: int, sid: int, nat: str, scorecard: Optional[dict[str, Any]]
) -> int:
    """Odd/Even fancy: back wins when end-of-over runs are odd (scrape parity)."""
    actual = _lookup_fancy_actual_run(gmid, nat, scorecard)
    if actual is None:
        return 0
    hit_odd = int(round(float(actual))) % 2 == 1
    return _settle_binary_fancy_bets(gmid, mid, sid, hit=hit_odd)


def _balls_to_over_key(balls: int) -> float:
    """Map completed ball count → scoreboard overs key (5→0.5, 6→1.0, 10→1.4)."""
    n = int(balls or 0)
    if n <= 0:
        return 0.0
    whole = n // 6
    rem = n % 6
    if rem == 0:
        return float(whole)
    return _norm_over_key(float(whole) + rem / 10.0)


def _parse_balls_range_from_fancy_nat(nat: str) -> Optional[tuple[int, int]]:
    """'1 to 5 balls run TR' → (1, 5); '6-10 balls run' → (6, 10)."""
    text = str(nat or "").strip().lower()
    m = re.search(r"(\d+)\s*(?:to|-)\s*(\d+)\s*balls?\s*run", text)
    if not m:
        return None
    a, b = int(m.group(1)), int(m.group(2))
    if a <= 0 or b <= 0 or b < a:
        return None
    return a, b


def _parse_over_from_fancy_nat(nat: str) -> Optional[float]:
    """'27 over run NZ' → 27; '24.4 ball run NZ' → 24.4; '1 to 5 balls' → 0.5; 'Ind Over 1' → 1."""
    text = str(nat or "").strip().lower()
    band = _parse_balls_range_from_fancy_nat(text)
    if band:
        return _balls_to_over_key(band[1])
    m = re.search(r"(\d+(?:\.\d+)?)\s*balls?\s*run", text)
    if m:
        # "5 balls run" (no range) — treat as end ball mark
        val = float(m.group(1))
        if abs(val - int(val)) < 1e-9 and val >= 1:
            return _balls_to_over_key(int(val))
        return float(m.group(1))
    m = re.search(r"(\d+(?:\.\d+)?)\s*ball\s*run", text)
    if m:
        return float(m.group(1))
    # "50 over run PAK" / "27 over NZ"
    m = re.search(r"(\d+(?:\.\d+)?)\s*over", text)
    if m:
        return float(m.group(1))
    # "Ind Over 1" / "AUS Over 3" — number after Over
    m = re.search(r"\bover\s+(\d+(?:\.\d+)?)\b", text)
    if m:
        return float(m.group(1))
    return None


def _fancy_team_key_from_nat(nat: str) -> str:
    """Trailing team code from fancy nat — SFU/SEO/NZ/IND W/… (scrape section names)."""
    text = str(nat or "").strip().lower().rstrip(".")
    # "15 over run bhav ODW" — strip bhav noise before team token
    text = re.sub(r"\bbhav\b", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    # "Ind Over 1" / "AUS Over 3" — team before Over N
    m = re.search(rf"\b({_FANCY_TEAM_CODES})\s+over\s+\d+", text)
    if m:
        return m.group(1)
    # "45 over run IND W 2" / "50 over run IND W" — team before optional innings no.
    m = re.search(
        rf"\b({_FANCY_TEAM_CODES})"
        r"(?:\s*w(?:omen)?)?\b(?:\s+\d+)?\s*$",
        text,
    )
    if m:
        return m.group(1)
    m = re.search(r"\(([a-z0-9 .]+)\s+vs\s+([a-z0-9 .]+)\)", text)
    if m:
        return m.group(2).split()[-1][:3]
    m = re.search(r"\b([a-z]{2,5})\.?$", text)
    if m and m.group(1) not in _FANCY_NAT_TEAM_STOP and not m.group(1).isdigit():
        return m.group(1)
    return ""


def _scorecard_match_finished(scorecard: Optional[dict[str, Any]]) -> bool:
    if not isinstance(scorecard, dict):
        return False
    msg = str(scorecard.get("spnmessage") or "").lower()
    return (
        "won the match" in msg
        or "won by" in msg
        or "match tied" in msg
        or "match drawn" in msg
    )


def _norm_over_key(over: float) -> float:
    """Normalize overs key: 6.0 → 6, keep 5.4 as 5.4."""
    over_f = float(over)
    if over_f <= 0:
        return over_f
    rounded = round(over_f)
    if abs(over_f - rounded) < 1e-6:
        return float(int(rounded))
    return round(over_f, 1)


def _load_fancy_over_runs() -> None:
    global _FANCY_OVER_RUNS
    try:
        if not _FANCY_RUNS_PATH.is_file():
            return
        raw = json.loads(_FANCY_RUNS_PATH.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return
        loaded: dict[str, dict[str, dict[float, float]]] = {}
        for gmid, teams in raw.items():
            if not isinstance(teams, dict):
                continue
            loaded[str(gmid)] = {}
            for team, overs_map in teams.items():
                if not isinstance(overs_map, dict):
                    continue
                loaded[str(gmid)][str(team)] = {
                    _norm_over_key(float(k)): float(v) for k, v in overs_map.items()
                }
        _FANCY_OVER_RUNS = loaded
    except Exception as exc:
        print(f"[sports-settle] load over-runs: {exc}", flush=True)


def _save_fancy_over_runs() -> None:
    """Merge-on-save so multi-worker gunicorn does not wipe peer latch history."""
    try:
        import fcntl

        _FANCY_RUNS_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(_FANCY_RUNS_PATH, "a+", encoding="utf-8") as fh:
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
            fh.seek(0)
            disk: dict[str, Any] = {}
            raw = fh.read()
            if raw.strip():
                try:
                    parsed = json.loads(raw)
                    if isinstance(parsed, dict):
                        disk = parsed
                except Exception:
                    disk = {}
            # Merge memory into disk (keep all over keys)
            for gmid, teams in _FANCY_OVER_RUNS.items():
                g = disk.setdefault(str(gmid), {})
                if not isinstance(g, dict):
                    g = {}
                    disk[str(gmid)] = g
                for team, overs_map in teams.items():
                    t = g.setdefault(str(team), {})
                    if not isinstance(t, dict):
                        t = {}
                        g[str(team)] = t
                    for ov, runs in overs_map.items():
                        t[str(ov)] = float(runs)
            # Reload merged into memory for this worker
            loaded: dict[str, dict[str, dict[float, float]]] = {}
            for gmid, teams in disk.items():
                if not isinstance(teams, dict):
                    continue
                loaded[str(gmid)] = {}
                for team, overs_map in teams.items():
                    if not isinstance(overs_map, dict):
                        continue
                    loaded[str(gmid)][str(team)] = {
                        _norm_over_key(float(k)): float(v)
                        for k, v in overs_map.items()
                    }
            global _FANCY_OVER_RUNS
            _FANCY_OVER_RUNS = loaded
            fh.seek(0)
            fh.truncate()
            out = {
                str(gmid): {
                    str(team): {str(ov): float(runs) for ov, runs in overs_map.items()}
                    for team, overs_map in teams.items()
                }
                for gmid, teams in loaded.items()
            }
            fh.write(json.dumps(out, indent=2, sort_keys=True))
            fh.flush()
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
    except Exception as exc:
        print(f"[sports-settle] save over-runs: {exc}", flush=True)


def _is_whole_over_mark(over: float) -> bool:
    """True for 10 / 10.0; False for 10.1..10.5 (and any X.Y ball mark)."""
    o = float(over)
    return abs(o - float(int(round(o)))) < 1e-6


def _runs_at_over_key(overs_map: dict[float, float], over: float) -> Optional[float]:
    """
    Exact overs mark only.
    Fractional targets (10.3, 10.5) must hit that X.Y key — never a nearby whole over.
    Tolerance 0.051 is < one ball step (0.1) so 10.3 cannot match 10.0/10.4.
    """
    key = _norm_over_key(over)
    if key in overs_map:
        return float(overs_map[key])
    for k, v in overs_map.items():
        if abs(float(k) - key) < 0.051:
            # Reject whole-key fuzzy hit when asking for a fractional mark
            if (not _is_whole_over_mark(key)) and _is_whole_over_mark(float(k)):
                continue
            return float(v)
    return None


def _runs_at_whole_over_recovered(
    overs_map: dict[float, float],
    over_i: int,
    *,
    allow_past: bool = False,
) -> Optional[float]:
    """
    Whole-over latch with miss-tick recovery.
    Prefer exact N.0; else earliest mark in [N, N+1) (e.g. 15.1 when 15.0 skipped).
    If allow_past and innings already beyond N+1, use earliest mark >= N.
    """
    exact = _runs_at_over_key(overs_map, float(over_i))
    if exact is not None:
        return float(exact)
    in_over = [
        (float(k), float(v))
        for k, v in overs_map.items()
        if float(over_i) - 1e-9 <= float(k) < float(over_i) + 1.0 - 1e-9
    ]
    if in_over:
        in_over.sort(key=lambda x: x[0])
        return float(in_over[0][1])
    if not allow_past:
        return None
    past = [
        (float(k), float(v))
        for k, v in overs_map.items()
        if float(k) + 1e-9 >= float(over_i)
    ]
    if not past:
        return None
    past.sort(key=lambda x: x[0])
    return float(past[0][1])


def _team_past_over_mark(
    gmid: str,
    team: str,
    over_i: int,
    scorecard: Optional[dict[str, Any]] = None,
) -> bool:
    """True when live/cache shows batting side already past whole over N."""
    if scorecard:
        for key, _runs, overs in _parse_scoreboard_team_runs(scorecard):
            if team and team not in key and key not in team:
                continue
            if float(overs) + 1e-9 >= float(over_i):
                return True
        if _scorecard_match_finished(scorecard):
            return True
    for overs_map in _team_overs_maps(str(gmid), team):
        if any(float(k) + 1e-9 >= float(over_i) for k in overs_map):
            return True
    return False


def _fetch_live_scorecard(gmid: str, *, force: bool = False) -> Optional[dict[str, Any]]:
    gmid = str(gmid or "").strip()
    if not gmid:
        return None
    import time as _time

    now = _time.time()
    cached = _FANCY_SCORE_CACHE.get(gmid)
    # Soft reuse — settle worker used to force a new WSS every 4s and storm namespaces.
    soft_ttl = 5.0
    if cached and isinstance(cached[1], dict):
        msg = str(cached[1].get("spnmessage") or "").lower()
        # Finished matches: keep snapshot long — avoid WSS reconnect storms / FD leaks.
        if "won the match" in msg or "won by" in msg or "match tied" in msg:
            soft_ttl = 3600.0
    if cached and not force and now - cached[0] < soft_ttl:
        return cached[1]
    if cached and force and now - cached[0] < 1.0:
        return cached[1]

    # Back off after connection failures (Too many open files / WSS drops).
    fail_at = float(_FANCY_SCORE_FETCH_AT.get(f"fail:{gmid}", 0) or 0)
    if not force and fail_at and now - fail_at < 15.0:
        return cached[1] if cached else None

    last = _FANCY_SCORE_FETCH_AT.get(gmid, 0)
    if not force and now - last < 2.0:
        return cached[1] if cached else None

    with _FANCY_SCORE_LOCK:
        now = _time.time()
        cached = _FANCY_SCORE_CACHE.get(gmid)
        if cached and not force and now - cached[0] < soft_ttl:
            return cached[1]
        _FANCY_SCORE_FETCH_AT[gmid] = now
        # Avoid Cursor/sandbox proxy poisoning WSS (CONNECT 403).
        for k in (
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "http_proxy",
            "https_proxy",
            "ALL_PROXY",
            "all_proxy",
        ):
            os.environ.pop(k, None)
        try:
            scrape_dir = (
                Path(__file__).resolve().parent
                / "ADMIN NEW"
                / "admin-backend-extras-v2"
                / "scrape"
            )
            if str(scrape_dir) not in sys.path:
                sys.path.insert(0, str(scrape_dir))
            from scorecard import fetch_scorecard  # type: ignore

            sc = fetch_scorecard(gmid)
            if isinstance(sc, dict) and sc:
                _FANCY_SCORE_CACHE[gmid] = (_time.time(), sc)
                _FANCY_SCORE_FETCH_AT.pop(f"fail:{gmid}", None)
                return sc
            if cached and now - cached[0] < 90.0:
                return cached[1]
            return None
        except Exception as exc:
            _FANCY_SCORE_FETCH_AT[f"fail:{gmid}"] = _time.time()
            if cached and now - cached[0] < 90.0:
                return cached[1]
            print(f"[sports-settle] scorecard gmid={gmid}: {exc}", flush=True)
            return None


def _parse_fancy_rem_runs(rem: str) -> Optional[float]:
    """Numeric fancy result from section rem — scrape market-remark / declared runs."""
    text = str(rem or "").strip()
    if not text:
        return None
    # fancy1 team lines handled separately
    if re.search(r"favourite", text, re.I):
        return None
    m = re.search(
        r"(?:result|runs?|score|r\.?\s*no\.?)\s*[:=\-]?\s*(\d+(?:\.\d+)?)",
        text,
        re.I,
    )
    if m:
        return float(m.group(1))
    m = re.fullmatch(r"\**\s*(\d+(?:\.\d+)?)\s*\**", text)
    if m:
        return float(m.group(1))
    return None


def _is_over_run_fancy_nat(nat: str) -> bool:
    """True for N over / Only N over / balls-run fancy titles."""
    text = str(nat or "").strip()
    if not text:
        return False
    if _is_only_over_fancy_nat(text):
        return True
    if _parse_over_from_fancy_nat(text) is not None:
        return True
    return bool(re.search(r"over\s+runs?|balls?\s+runs?", text, re.I))


def _proof_gate_fancy_actual(
    gmid: str,
    nat: str,
    proposed: float,
    *,
    scorecard: Optional[dict[str, Any]] = None,
) -> Optional[float]:
    """
    HARD LAW: over-run fancy may settle only with scorecard/over latch proof.
    Returns latch actual to use, or None to refuse settle.
    """
    # Default ON — set FANCY_REQUIRE_SCORECARD_LATCH=0 only for emergency bypass
    try:
        import os as _os

        flag = str(_os.environ.get("FANCY_REQUIRE_SCORECARD_LATCH", "1")).strip().lower()
    except Exception:
        flag = "1"
    if flag in ("0", "false", "no", "off"):
        return float(proposed)
    nat = str(nat or "").strip()
    if not _is_over_run_fancy_nat(nat):
        return float(proposed)
    latch = _lookup_fancy_actual_run(gmid, nat, scorecard)
    if latch is None:
        print(
            f"[sports-settle:proof-gate] REFUSE gmid={gmid} nat={nat!r} "
            f"proposed={proposed} (no over/ball latch yet)",
            flush=True,
        )
        return None
    try:
        if abs(float(latch) - float(proposed)) > 0.51:
            print(
                f"[sports-settle:proof-gate] OVERRIDE gmid={gmid} nat={nat!r} "
                f"proposed={proposed} -> latch={latch}",
                flush=True,
            )
    except Exception:
        pass
    return float(latch)


def settle_fancy_from_section_rem(
    gmid: str, mid: int, sections: list[Any]
) -> int:
    """When scrape puts declared runs in section.rem, settle that fancy line.

    Over-run / Only-over / ball-run lines must wait for scorecard over latch.
    Exchange rem alone can be premature (fake early declare) — never trust it
    until `_lookup_fancy_actual_run` proves the mark is complete.
    """
    gmid = str(gmid or "").strip()
    mid = int(mid or 0)
    if not gmid or mid <= 0 or not sections:
        return 0
    settled = 0
    for sec in sections:
        if not isinstance(sec, dict):
            continue
        sid = int(_num(sec.get("sid")))
        if sid <= 0:
            continue
        rem_actual = _parse_fancy_rem_runs(str(sec.get("rem") or ""))
        if rem_actual is None:
            continue
        nat = str(sec.get("nat") or "").strip()
        gated = _proof_gate_fancy_actual(gmid, nat, float(rem_actual))
        if gated is None:
            continue
        settled += _settle_fancy_line_bets(gmid, mid, sid, float(gated))
    return settled


def _ball_frac_digit(over_key: float) -> int:
    """4.6 → 6; 13.0 → 0; 5.3 → 3."""
    whole = int(float(over_key))
    return int(round((float(over_key) - whole) * 10.0))


def _backfill_ball_marks_from_scorecard(
    gmid: str, team_key: str, runs: float, overs: float, scorecard: dict[str, Any]
) -> None:
    """
    Use scorecard ``balls`` (runs off each ball this over) to latch X.1..X.Y.
    Also alias whole over N.0 ↔ (N-1).6 (same score moment).
    """
    key = str(team_key).strip().lower()
    whole = int(overs)
    frac = float(overs) - float(whole)
    digit = int(round(frac * 10.0)) if frac > 1e-9 else 0
    # End of over N.0 == last ball (N-1).6
    if whole > 0 and digit == 0:
        _store_over_run(gmid, key, float(whole), float(runs))
        _store_over_run(
            gmid, key, _norm_over_key(float(whole - 1) + 0.6), float(runs)
        )
    balls_raw = scorecard.get("balls")
    if not isinstance(balls_raw, list) or digit <= 0:
        return
    ball_runs: list[float] = []
    for b in balls_raw[:digit]:
        try:
            ball_runs.append(float(b))
        except Exception:
            ball_runs.append(0.0)
    if len(ball_runs) < digit:
        return
    over_start = float(runs) - sum(ball_runs)
    if over_start < -1e-6:
        return
    _store_over_run(gmid, key, float(whole), over_start)
    cum = over_start
    for i, br in enumerate(ball_runs, start=1):
        cum += float(br)
        _store_over_run(gmid, key, _norm_over_key(float(whole) + i / 10.0), cum)


def _record_fancy_over_runs(gmid: str, scorecard: dict[str, Any]) -> None:
    """Cache runs at every overs tick (whole + ball) — scrape ball-run settle needs X.Y."""
    gmid = str(gmid)
    last_by_team = _FANCY_LAST_SCORE.setdefault(gmid, {})
    for team_key, runs, overs in _parse_scoreboard_team_runs(scorecard):
        key = str(team_key).strip().lower()
        prev = last_by_team.get(key)
        last_by_team[key] = (float(runs), float(overs))
        # Always snapshot current mark (5.4 ball run / 6.0 over run)
        if overs > 0:
            _store_over_run(gmid, key, overs, runs)
        _backfill_ball_marks_from_scorecard(gmid, key, float(runs), float(overs), scorecard)
        if not prev:
            continue
        prev_runs, prev_overs = prev
        # Crossing forward: keep previous mark if poll skipped intermediate balls
        if float(overs) > float(prev_overs) + 1e-9 and prev_overs > 0:
            _store_over_run(gmid, key, prev_overs, prev_runs)
            # If we jumped onto a whole over, alias previous-over last ball
            whole = int(overs)
            frac = abs(float(overs) - float(whole))
            if whole > 0 and frac < 1e-6:
                _store_over_run(
                    gmid,
                    key,
                    _norm_over_key(float(whole - 1) + 0.6),
                    float(runs),
                )
        whole = int(overs)
        frac = abs(overs - whole)
        # Exact end of over also as int key + (N-1).6 alias
        if whole > 0 and frac < 1e-6:
            _store_over_run(gmid, key, float(whole), runs)
            _store_over_run(
                gmid, key, _norm_over_key(float(whole - 1) + 0.6), float(runs)
            )
    _record_fancy_fow_runs(gmid, scorecard)


def _fancy_pnl_band_same(
    rows: list[dict[str, Any]], lo: float, hi: float
) -> Optional[float]:
    """If every open bet has identical P/L for all integer runs in [lo, hi], return lo."""
    lo_i = int(math.floor(min(lo, hi)))
    hi_i = int(math.ceil(max(lo, hi)))
    if hi_i < lo_i:
        return None
    sample = None
    for run in range(lo_i, hi_i + 1):
        pnls = []
        for row in rows:
            stake = _num(row.get("stake"))
            line = _num(row.get("odds"))
            pct = _fancy_volume(row)
            otype = str(row.get("otype") or "back").lower()
            pnls.append(
                round(_fancy_pnl_at_run(stake, line, pct, otype, float(run)), 4)
            )
        if sample is None:
            sample = pnls
        elif pnls != sample:
            return None
    return float(lo_i)


def _is_only_over_fancy_nat(nat: str) -> bool:
    """True for 'Only 18 over run LKK' / 'only over 18 run TEAM' (Over By Over)."""
    text = str(nat or "").strip().lower()
    if re.search(r"\bonly\s+\d+(?:\.\d+)?\s*overs?\b", text):
        return True
    if re.search(r"\bonly\s+\d+(?:\.\d+)?\s+over\s+runs?\b", text):
        return True
    if re.search(r"\bonly\s+over\s+\d+(?:\.\d+)?\b", text):
        return True
    return False


def _lookup_only_over_delta(
    gmid: str, nat: str, scorecard: Optional[dict[str, Any]] = None
) -> Optional[float]:
    """
    Runs scored in over N only = total@N − total@(N-1).
    Never return cumulative total (that wrongly settled Only-18 vs line 13 with 224).
    Returns None until end-of-over N exists and previous whole-over exists
    (previous=0 for over 1). Missed X.0 ticks: recover via earliest mark in [N,N+1).
    """
    over = _parse_over_from_fancy_nat(nat)
    if over is None:
        return None
    over_key = _norm_over_key(over)
    team = _fancy_team_key_from_nat(nat)
    if scorecard:
        _record_fancy_over_runs(gmid, scorecard)
    if not _FANCY_OVER_RUNS:
        _load_fancy_over_runs()
    maps = _team_overs_maps(str(gmid), team)
    over_i = int(round(float(over_key)))
    past = _team_past_over_mark(gmid, team, over_i, scorecard)

    def _end_runs_at(mark: float) -> Optional[float]:
        mi = int(round(float(mark)))
        for overs_map in maps:
            hit = _runs_at_whole_over_recovered(
                overs_map, mi, allow_past=bool(past)
            )
            if hit is not None:
                return float(hit)
        if scorecard:
            for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
                if team and team not in key and key not in team:
                    continue
                if abs(float(overs) - float(mark)) < 0.051:
                    return float(runs)
        return None

    end_runs = _end_runs_at(over_key)
    if end_runs is None:
        return None
    if float(over_key) <= 1.0 + 1e-9:
        prev_runs = 0.0
    else:
        prev_key = _norm_over_key(float(over_key) - 1.0)
        prev_runs = _end_runs_at(prev_key)
        if prev_runs is None:
            return None
    delta = float(end_runs) - float(prev_runs)
    if delta < -1e-9:
        return None
    return round(delta, 4)


def _scoreboard_team_all_out(score: str) -> bool:
    """True when score string shows team all out (10 wkts / all out)."""
    text = str(score or "").strip().lower()
    if not text:
        return False
    if "all out" in text or "allout" in text:
        return True
    m = re.search(r"(\d+)\s*[/-]\s*(\d+)", text)
    if m:
        try:
            return int(m.group(2)) >= 10
        except Exception:
            return False
    return False


def _lookup_fancy_actual_run(
    gmid: str, nat: str, scorecard: Optional[dict[str, Any]] = None
) -> Optional[float]:
    """
    Actual team runs for a fancy line once that over/ball is complete.
    Whole over: end-of-over total. Ball-by-ball (e.g. 5.4 ball run): score at that ball.
    Only-N-over (Over By Over): runs in that over only (delta), not innings total.
    """
    # Over By Over / "Only 18 over run …" — never use cumulative total as actual
    if _is_only_over_fancy_nat(nat):
        return _lookup_only_over_delta(gmid, nat, scorecard)
    over = _parse_over_from_fancy_nat(nat)
    if over is None:
        return None
    nat_l = str(nat or "").lower()
    is_ball = "ball" in nat_l and "run" in nat_l
    over_key = _norm_over_key(over)
    team = _fancy_team_key_from_nat(nat)
    if scorecard:
        _record_fancy_over_runs(gmid, scorecard)
        finished = _scorecard_match_finished(scorecard)
        for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
            if team and team not in key and key not in team:
                continue
            # Exact mark still showing on scoreboard
            if abs(overs - over_key) < 0.051:
                return runs
            # Innings ended early before target over → final runs for "N over run"
            if not is_ball and overs + 1e-9 < over_key:
                all_out = False
                for nation_k, score_k in (("spnnation1", "score1"), ("spnnation2", "score2")):
                    nation = str(scorecard.get(nation_k) or "").strip().lower()
                    if team and team not in nation and nation[:3] not in team:
                        continue
                    if _scoreboard_team_all_out(str(scorecard.get(score_k) or "")):
                        all_out = True
                        break
                if finished or all_out:
                    return runs
            # Past the mark → use cache (below)
    if not _FANCY_OVER_RUNS:
        _load_fancy_over_runs()
    maps = _team_overs_maps(str(gmid), team)
    for overs_map in maps:
        hit = _runs_at_over_key(overs_map, over_key)
        if hit is not None:
            return hit
    # Ball-by-ball (X.Y ball run): recover missed latch once batting is past the ball.
    # X.6 == end of over == (X+1).0 — common when board jumps 4.3 → 5.0.
    if is_ball:
        past_ball = False
        if scorecard:
            for key, _runs, overs in _parse_scoreboard_team_runs(scorecard):
                if team and team not in key and key not in team:
                    continue
                if float(overs) + 1e-9 > float(over_key):
                    past_ball = True
                    break
                # 4.6 complete when scoreboard shows 5.0
                if (
                    _ball_frac_digit(over_key) >= 6
                    and float(overs) + 1e-9 >= float(int(over_key) + 1)
                ):
                    past_ball = True
                    break
            if _scorecard_match_finished(scorecard):
                past_ball = True
        if not past_ball:
            for overs_map in maps:
                if any(float(k) + 1e-9 > float(over_key) for k in overs_map):
                    past_ball = True
                    break
                if _ball_frac_digit(over_key) >= 6 and any(
                    float(k) + 1e-9 >= float(int(over_key) + 1) for k in overs_map
                ):
                    past_ball = True
                    break
        if past_ball:
            floor_o = int(over_key)
            digit = _ball_frac_digit(over_key)
            if digit >= 6:
                next_whole = floor_o + 1
                for overs_map in maps:
                    hit = _runs_at_whole_over_recovered(
                        overs_map, next_whole, allow_past=True
                    )
                    if hit is not None:
                        return float(hit)
            for overs_map in maps:
                cands = [
                    (float(k), float(v))
                    for k, v in overs_map.items()
                    if float(over_key) - 1e-9 <= float(k) < float(floor_o) + 1.0 - 1e-9
                ]
                if cands:
                    cands.sort(key=lambda x: x[0])
                    return float(cands[0][1])
        return None
    # Past whole over: cache key may be int while live already moved on.
    # ONLY for whole-over markets ("10 over runs"). Fractional lines
    # ("10.3 over run") must wait for exact X.Y snapshot — never fall back
    # to round/floor whole over (that wrongly settled 10.3 at 10.0).
    over_i = int(round(over_key))
    is_whole_line = abs(float(over_key) - float(over_i)) < 1e-6
    if is_whole_line:
        past = _team_past_over_mark(gmid, team, over_i, scorecard)
        for overs_map in maps:
            hit = _runs_at_whole_over_recovered(
                overs_map, over_i, allow_past=bool(past)
            )
            if hit is not None:
                return float(hit)
        if scorecard:
            for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
                if team and team not in key and key not in team:
                    continue
                if abs(overs - float(over_i)) < 1e-6:
                    return runs
                # Match finished / past mark: live total is not end-of-N —
                # only accept if overs still on exact N.
    return None


def _lookup_fancy_ball_band_run(
    gmid: str,
    nat: str,
    rows: list[dict[str, Any]],
    scorecard: Optional[dict[str, Any]] = None,
    *,
    section_gone: bool = False,
) -> Optional[float]:
    """
    Past ball-run with missed X.Y snapshot: settle only if every open bet
    has the same P/L for all runs between end of previous over and next over.
    Also handles '1 to 5 balls run TEAM' range markets.
    When section_gone (line removed / match finished), prefer nearest snapshot so
    pending fancy does not stick forever after the market is declared.
    """
    nat_l = str(nat or "").lower()
    if "ball" not in nat_l or "run" not in nat_l:
        return None

    # Match finished ⇒ treat like section removed from board
    if scorecard and _scorecard_match_finished(scorecard):
        section_gone = True

    # "1 to 5 balls run TR" — board score after end ball (runs 1..N inclusive).
    band = _parse_balls_range_from_fancy_nat(nat_l)
    if band is not None:
        _start_b, end_b = band
        end_key = _balls_to_over_key(end_b)
        team = _fancy_team_key_from_nat(nat)
        if scorecard:
            _record_fancy_over_runs(gmid, scorecard)
        if not _FANCY_OVER_RUNS:
            _load_fancy_over_runs()
        maps = _team_overs_maps(str(gmid), team)
        if not maps:
            return None
        past = False
        exact = None
        for overs_map in maps:
            hit = _runs_at_over_key(overs_map, end_key)
            if hit is not None:
                exact = float(hit)
            if any(float(k) + 1e-9 >= end_key for k in overs_map):
                past = True
        if scorecard:
            for key, runs, overs in _parse_scoreboard_team_runs(scorecard):
                if team and team not in key and key not in team:
                    continue
                if abs(overs - end_key) < 0.051:
                    return float(runs)
                if overs + 1e-9 > end_key:
                    past = True
        if exact is not None:
            return exact
        if not past and not section_gone:
            return None
        before = after = None
        for overs_map in maps:
            for k, v in overs_map.items():
                kf = float(k)
                if kf <= end_key + 1e-9:
                    if before is None or kf > before[0]:
                        before = (kf, float(v))
                if kf >= end_key - 1e-9:
                    if after is None or kf < after[0]:
                        after = (kf, float(v))
        if before is None and after is None:
            return None
        lo = before[1] if before else (after[1] if after else 0.0)
        hi = after[1] if after else lo
        if abs(lo - hi) < 1e-9:
            return float(lo)
        same = _fancy_pnl_band_same(rows, lo, hi)
        if same is not None:
            return same
        # Market already off the board — use closest post-mark snapshot.
        if section_gone and after is not None:
            return float(after[1])
        if section_gone and before is not None:
            return float(before[1])
        return None

    over = _parse_over_from_fancy_nat(nat)
    if over is None or abs(over - int(over)) < 1e-6:
        return None
    over_key = _norm_over_key(over)
    team = _fancy_team_key_from_nat(nat)
    if scorecard:
        _record_fancy_over_runs(gmid, scorecard)
        past = False
        for key, _runs, overs in _parse_scoreboard_team_runs(scorecard):
            if team and team not in key and key not in team:
                continue
            if overs + 1e-9 > over_key:
                past = True
                break
        if not past and not section_gone:
            return None
    elif not _team_overs_maps(str(gmid), team):
        return None
    else:
        # Without live card: only if a later over is already cached
        maps = _team_overs_maps(str(gmid), team)
        later = False
        for overs_map in maps:
            if any(float(k) > over_key + 1e-9 for k in overs_map):
                later = True
                break
        if not later and not section_gone:
            return None
    if not _FANCY_OVER_RUNS:
        _load_fancy_over_runs()
    floor_o = float(int(over_key))
    ceil_o = floor_o + 1.0
    lo = hi = None
    for overs_map in _team_overs_maps(str(gmid), team):
        if lo is None:
            lo = _runs_at_over_key(overs_map, floor_o)
        if hi is None:
            hi = _runs_at_over_key(overs_map, ceil_o)
    if lo is None or hi is None:
        if section_gone:
            for overs_map in _team_overs_maps(str(gmid), team):
                for k in sorted(float(x) for x in overs_map):
                    if k + 1e-9 >= over_key:
                        nk = _norm_over_key(k)
                        return float(overs_map.get(k, overs_map.get(nk, 0.0)))
        return None
    if abs(float(lo) - float(hi)) < 1e-9:
        return float(lo)
    same = _fancy_pnl_band_same(rows, float(lo), float(hi))
    if same is not None:
        return same
    if section_gone and hi is not None:
        return float(hi)
    return None


def _void_fancy_line_bets(gmid: str, mid: int, sid: int) -> int:
    """Cancel open fancy on one section — used when match ended but run mark unknown."""
    gmid = str(gmid or "").strip()
    mid = int(mid or 0)
    sid = int(sid or 0)
    if not gmid or mid <= 0 or sid <= 0:
        return 0
    fancy_types = list(_FANCY_GTYPES_LOCAL | {"fancy2", "meter", "fancy1"})
    settled = 0
    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(
            """
            SELECT id, user_id
            FROM bets
            WHERE gmid = %s AND mid = %s AND sid = %s
              AND status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) = ANY(%s)
            """,
            (gmid, mid, sid, [t.lower() for t in fancy_types]),
        )
        rows = [dict(r) for r in cur.fetchall()]
        if not rows:
            return 0
        users: set[int] = set()
        for row in rows:
            cur.execute(
                """
                UPDATE bets
                SET status = 'cancelled', settled_at = NOW()
                WHERE id = %s AND status IN ('pending', 'matched')
                """,
                (int(row["id"]),),
            )
            if cur.rowcount > 0:
                settled += 1
                users.add(int(row["user_id"]))
        for uid in users:
            _refresh_exposure(cur, uid)
    if settled:
        print(
            f"[sports-settle:fancy] gmid={gmid} mid={mid} sid={sid} "
            f"voided={settled} (no run mark after match end)",
            flush=True,
        )
    return settled


def _settle_fancy_line_bets(
    gmid: str,
    mid: int,
    sid: int,
    actual_run: float,
) -> int:
    """Settle fancy/session bets on one section using actual runs vs line."""
    gmid = str(gmid or "").strip()
    mid = int(mid or 0)
    sid = int(sid or 0)
    if not gmid or mid <= 0 or sid <= 0:
        return 0
    fancy_types = list(_FANCY_GTYPES_LOCAL | {"fancy2", "meter"})
    settled = 0
    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(
            """
            SELECT id, user_id, sid, stake, profit, liability, otype, market_type, mname, odds, oname, nat
            FROM bets
            WHERE gmid = %s AND mid = %s AND sid = %s
              AND status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) = ANY(%s)
            """,
            (gmid, mid, sid, [t.lower() for t in fancy_types]),
        )
        rows = [dict(r) for r in cur.fetchall()]
        if not rows:
            return 0
        nat0 = str(rows[0].get("nat") or "").strip()
        gated = _proof_gate_fancy_actual(gmid, nat0, float(actual_run))
        if gated is None:
            return 0
        actual_run = float(gated)
        by_user: dict[int, list[dict[str, Any]]] = {}
        for row in rows:
            by_user.setdefault(int(row["user_id"]), []).append(row)
        for user_id, user_rows in by_user.items():
            for row in user_rows:
                bet_id = int(row["id"])
                stake = _num(row["stake"])
                line = _num(row.get("odds"))
                pct = _fancy_row_pct(row)
                otype = str(row.get("otype") or "back").lower()
                pnl = _fancy_pnl_at_run(stake, line, pct, otype, float(actual_run))
                if pnl > 0:
                    status, credit, debit = "won", round(pnl, 2), 0.0
                elif pnl < 0:
                    status, credit, debit = "lost", 0.0, round(-pnl, 2)
                else:
                    status, credit, debit = "cancelled", 0.0, 0.0
                remark = f"fancy latch run={float(actual_run)} nat={str(row.get('nat') or '')[:80]}"
                try:
                    cur.execute(
                        """
                        UPDATE bets
                        SET status = %s, settled_at = NOW(), result_run = %s,
                            settle_remark = COALESCE(NULLIF(TRIM(COALESCE(settle_remark,'')), ''), %s)
                        WHERE id = %s AND status IN ('pending', 'matched')
                        """,
                        (status, float(actual_run), remark[:400], bet_id),
                    )
                except Exception:
                    cur.execute(
                        """
                        UPDATE bets
                        SET status = %s, settled_at = NOW()
                        WHERE id = %s AND status IN ('pending', 'matched')
                        """,
                        (status, bet_id),
                    )
                if cur.rowcount <= 0:
                    continue
                settled += 1
                if credit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance + %s, updated_at = NOW() WHERE id = %s",
                        (credit, user_id),
                    )
                elif debit > 0:
                    cur.execute(
                        "UPDATE users SET balance = balance - %s, updated_at = NOW() WHERE id = %s",
                        (debit, user_id),
                    )
            _refresh_exposure(cur, user_id)
    if settled:
        print(
            f"[sports-settle:fancy] gmid={gmid} mid={mid} sid={sid} "
            f"runs={actual_run} settled={settled}",
            flush=True,
        )
    return settled


def _open_fancy_events(*, limit: int = 20) -> list[tuple[str, int]]:
    """Distinct (gmid, etid) with pending fancy-family bets."""
    fancy_types = list(_FANCY_GTYPES_LOCAL | {"fancy2", "meter"})
    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT gmid, MAX(COALESCE(etid, 0)) AS etid
            FROM bets
            WHERE status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) = ANY(%s)
              AND gmid <> '' AND gmid IS NOT NULL
            GROUP BY gmid
            ORDER BY MAX(placed_at) DESC
            LIMIT %s
            """,
            ([t.lower() for t in fancy_types], limit),
        )
        return [(str(r[0]), int(r[1] or 0)) for r in cur.fetchall()]


def settle_pending_fancy_from_score_cache(gmid: Optional[str] = None) -> int:
    """Auto-settle fancy / oddeven / khado / ball-by-ball once runs are known."""
    if not _FANCY_OVER_RUNS:
        _load_fancy_over_runs()
    fancy_types = list(_FANCY_GTYPES_LOCAL | {"fancy2", "meter"})
    settled = 0
    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        sql = """
            SELECT id, gmid, mid, sid, nat, market_type, odds, stake, otype, oname, status
            FROM bets
            WHERE status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) = ANY(%s)
        """
        params: list[Any] = [[t.lower() for t in fancy_types]]
        if gmid:
            sql += " AND gmid = %s"
            params.append(str(gmid))
        sql += " ORDER BY id ASC"
        cur.execute(sql, params)
        rows = [dict(r) for r in cur.fetchall()]
    groups: dict[tuple[str, int, int], list[dict[str, Any]]] = {}
    for row in rows:
        key = (str(row.get("gmid") or ""), int(_num(row.get("mid"))), int(_num(row.get("sid"))))
        if not key[0] or key[1] <= 0 or key[2] <= 0:
            continue
        groups.setdefault(key, []).append(row)
    for (gm, mid, sid), group in groups.items():
        nat = str(group[0].get("nat") or "")
        mtype = str(group[0].get("market_type") or "").lower()
        sc = None
        cached = _FANCY_SCORE_CACHE.get(str(gm))
        if cached and isinstance(cached[1], dict):
            sc = cached[1]
        match_done = _scorecard_match_finished(sc)
        # fancy1 settles from gamedata rem; after match end void if still open
        if mtype == "fancy1":
            if match_done:
                settled += _void_fancy_line_bets(gm, mid, sid)
            continue
        actual = _lookup_fancy_actual_run(gm, nat, sc)
        if actual is None:
            actual = _lookup_fancy_ball_band_run(
                gm,
                nat,
                group,
                scorecard=sc,
                section_gone=match_done,
            )
        if actual is None:
            actual = _lookup_fancy_fall_of_wkt_run(
                gm,
                nat,
                group,
                scorecard=sc,
                section_gone=match_done or True,
            )
        if actual is None:
            if match_done:
                settled += _void_fancy_line_bets(gm, mid, sid)
            continue
        if _is_oddeven_bet(group[0]):
            hit_odd = int(round(float(actual))) % 2 == 1
            settled += _settle_binary_fancy_bets(gm, mid, sid, hit=hit_odd)
        else:
            # Guard: fractional over lines must not settle on a mismatched whole-over actual
            over_mark = _parse_over_from_fancy_nat(nat)
            if over_mark is not None and not _is_whole_over_mark(over_mark):
                # actual came from lookup — if cache only has whole overs, lookup returns None.
                # Double-check live scoreboard is not still before the mark.
                if sc:
                    team = _fancy_team_key_from_nat(nat)
                    too_early = False
                    for key, _runs, overs in _parse_scoreboard_team_runs(sc):
                        if team and team not in key and key not in team:
                            continue
                        if float(overs) + 1e-9 < float(over_mark) - 0.051:
                            too_early = True
                            break
                    if too_early:
                        continue
            # Normal fancy / khado / ball-by-ball run ladder
            settled += _settle_fancy_line_bets(gm, mid, sid, actual)
    return settled


def _record_fancy_fow_runs(gmid: str, scorecard: dict[str, Any]) -> None:
    """When wicket count rises, snapshot runs as fall-of-wicket mark."""
    gmid = str(gmid)
    last = _FANCY_LAST_WKTS.setdefault(gmid, {})
    for team_key, runs, wkts, _overs in _parse_scoreboard_team_runs_wkts(scorecard):
        key = str(team_key).strip().lower()
        prev = int(last.get(key, 0) or 0)
        last[key] = int(wkts)
        if wkts <= prev:
            continue
        # Missed polls: attribute current runs to each new wicket (best available).
        for w in range(prev + 1, int(wkts) + 1):
            _store_fow_run(gmid, key, w, float(runs))


def _lookup_fancy_fall_of_wkt_run(
    gmid: str,
    nat: str,
    rows: list[dict[str, Any]],
    scorecard: Optional[dict[str, Any]] = None,
    *,
    section_gone: bool = False,
) -> Optional[float]:
    """Settle Fall of Nth wkt once that wicket is down (exact FOW or PnL band)."""
    wkt_no = _parse_fall_of_wkt_from_nat(nat)
    if not wkt_no:
        return None
    team = _fancy_team_key_from_nat(nat)
    gmid = str(gmid or "").strip()
    if scorecard:
        _record_fancy_over_runs(gmid, scorecard)
        _record_fancy_fow_runs(gmid, scorecard)
        if _scorecard_match_finished(scorecard):
            section_gone = True

    # Exact cached FOW
    for key, fmap in (_FANCY_FOW_RUNS.get(gmid) or {}).items():
        if team and team not in key and key not in team:
            continue
        if wkt_no in fmap:
            return float(fmap[wkt_no])

    # Live scoreboard: wicket already down
    cur_runs = None
    cur_wkts = None
    if scorecard:
        for key, runs, wkts, _o in _parse_scoreboard_team_runs_wkts(scorecard):
            if team and team not in key and key not in team:
                continue
            cur_runs = float(runs)
            cur_wkts = int(wkts)
            break
    if cur_wkts is None or cur_wkts < wkt_no:
        if not section_gone:
            return None
        # Section gone but scoreboard not yet showing N wkts — cannot invent.
        return None

    # Wicket fallen: FOW runs <= current innings runs. If PnL identical across band, settle.
    hi = float(cur_runs or 0.0)
    lo = 0.0
    same = _fancy_pnl_band_same(rows, lo, hi)
    if same is not None:
        # Prefer a mid-band representative (hi is safest upper bound for lay/back ladder).
        return float(hi) if hi > 0 else float(same)
    # If band ambiguous, only settle when we have exact FOW cache (handled above).
    if section_gone and hi >= 0 and abs(
        _fancy_pnl_at_run(
            _num(rows[0].get("stake")),
            _num(rows[0].get("odds")),
            _fancy_row_pct(rows[0]),
            str(rows[0].get("otype") or "back"),
            float(hi),
        )
        - _fancy_pnl_at_run(
            _num(rows[0].get("stake")),
            _num(rows[0].get("odds")),
            _fancy_row_pct(rows[0]),
            str(rows[0].get("otype") or "back"),
            0.0,
        )
    ) < 1e-9:
        return float(hi)
    return None


def _settle_missing_fancy_sections(
    gmid: str,
    mid: int,
    present_sids: set[int],
    *,
    scorecard: Optional[dict[str, Any]] = None,
    sections: Optional[list[Any]] = None,
) -> int:
    """
    Fancy settle from gamedataPrivate tick: rem (fancy1), odd/even, run lines,
    ball-by-ball — same moment scrape removes/declares the line.
    """
    gmid = str(gmid or "").strip()
    mid = int(mid or 0)
    if not gmid or mid <= 0:
        return 0
    key = (gmid, mid)
    seen = _FANCY_SEEN_SIDS.setdefault(key, set())
    if present_sids:
        seen |= present_sids
    settled = 0
    # fancy1 / lunch-favourite style rem declaration
    if sections:
        settled += settle_fancy1_from_market_rem(gmid, mid, sections)
        # Normal fancy / session numeric rem (scrape market-remark result)
        settled += settle_fancy_from_section_rem(gmid, mid, sections)

    fancy_types = list(_FANCY_GTYPES_LOCAL | {"fancy2", "meter"})
    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(
            """
            SELECT DISTINCT sid, nat, market_type
            FROM bets
            WHERE gmid = %s AND mid = %s AND status IN ('pending', 'matched')
              AND lower(COALESCE(market_type::text, '')) = ANY(%s)
            """,
            (gmid, mid, [t.lower() for t in fancy_types]),
        )
        pending = [
            (
                int(_num(r["sid"])),
                str(r.get("nat") or ""),
                str(r.get("market_type") or "").lower(),
            )
            for r in cur.fetchall()
        ]
    for sid, nat, mtype in pending:
        if sid <= 0:
            continue
        if mtype == "fancy1":
            continue
        if _is_oddeven_bet({"market_type": mtype, "nat": nat}):
            settled += settle_oddeven_from_score(gmid, mid, sid, nat, scorecard)
            continue
        actual = _lookup_fancy_actual_run(gmid, nat, scorecard)
        if actual is None:
            with get_conn() as conn:
                cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
                cur.execute(
                    """
                    SELECT id, stake, profit, liability, otype, market_type, odds, oname, nat
                    FROM bets
                    WHERE gmid = %s AND mid = %s AND sid = %s
                      AND status IN ('pending', 'matched')
                      AND lower(COALESCE(market_type::text, '')) = ANY(%s)
                    """,
                    (gmid, mid, sid, [t.lower() for t in fancy_types]),
                )
                band_rows = [dict(r) for r in cur.fetchall()]
            if band_rows and (sid not in present_sids or sid in seen):
                actual = _lookup_fancy_ball_band_run(
                    gmid,
                    nat,
                    band_rows,
                    scorecard=scorecard,
                    section_gone=(sid not in present_sids),
                )
            if actual is None and band_rows:
                actual = _lookup_fancy_fall_of_wkt_run(
                    gmid,
                    nat,
                    band_rows,
                    scorecard=scorecard,
                    section_gone=(sid not in present_sids),
                )
        if actual is None:
            continue
        settled += _settle_fancy_line_bets(gmid, mid, sid, actual)
    return settled


def poll_sports_fancy_settlement_once() -> int:
    """Background tick: gamedata winners + scorecard team result + fancy runs."""
    settled = 0
    for gmid, etid in _open_match_runner_events():
        markets: list[dict[str, Any]] = []
        feed_gone = False
        if etid and _lb_sport_event_is_gone(etid, gmid):
            markets = _load_game_markets_snapshot(gmid, etid or None) or []
            feed_gone = True
            if markets:
                settled += process_gamedata_private(
                    {"status": 200, "data": markets},
                    etid=etid or None,
                    gmid=gmid,
                    fetch_scorecard=False,
                )
            continue
        if etid:
            markets, feed_gone = _fetch_sport_markets_for_settle(gmid, etid)
        if not markets:
            markets = _load_game_markets_snapshot(gmid, etid or None)
        if markets:
            settled += process_gamedata_private(
                {"status": 200, "data": markets},
                etid=etid or None,
                gmid=gmid,
                fetch_scorecard=False,
            )
            # In-play Game/Point boards that vanished with no winner → void
            if feed_gone:
                for market in markets:
                    if not isinstance(market, dict):
                        continue
                    if not _is_voidable_dead_inplay_market(market):
                        continue
                    mid = int(_num(market.get("mid")))
                    gm = str(market.get("gmid") or gmid or "").strip()
                    if mid and gm:
                        settled += _settle_sports_market_bets(
                            gm, mid, set(), void=True
                        )
        sc = _fetch_live_scorecard(gmid, force=False)
        if sc:
            settled += settle_match_markets_from_scorecard(gmid, sc)
    for gmid, _etid in _open_fancy_events(limit=50):
        sc = _fetch_live_scorecard(gmid, force=False)
        if sc:
            _record_fancy_over_runs(gmid, sc)
            settled += settle_match_markets_from_scorecard(gmid, sc)
        settled += settle_pending_fancy_from_score_cache(gmid)
    udb = _user_db()
    if udb:
        try:
            settled += udb.settle_pending_casino_bets(None)
        except Exception as exc:
            print(f"[sports-settle] casino/superover2: {exc}", flush=True)
    return settled


def poll_sports_result_capture_once() -> int:
    """Ultra-fast WINNER flash catch for open match/horse bets — store only."""
    locked_n = 0
    for gmid, etid in _open_match_runner_events():
        if not etid:
            continue
        # Already locked — skip network
        if _load_result_lock(gmid, etid):
            continue
        if _lb_sport_event_is_gone(etid, gmid):
            continue
        live, _gone = _fetch_live_sport_markets(gmid, etid)
        if not live:
            continue
        _save_game_markets_snapshot(gmid, etid, live)
        if _markets_have_explicit_winner(live):
            _save_result_lock(gmid, etid, live)
            locked_n += 1
            # Settle immediately while flash is fresh
            try:
                process_gamedata_private(
                    {"status": 200, "data": live},
                    etid=etid,
                    gmid=gmid,
                    fetch_scorecard=False,
                )
            except Exception as exc:
                print(f"[result-capture] settle gmid={gmid}: {exc}", flush=True)
    return locked_n


def start_sports_settle_worker(*, interval_sec: float = 1.5) -> None:
    """Daemon thread — auto-settles match runners + fancy from scrape feeds."""
    global _SPORTS_SETTLE_WORKER_STARTED
    if _SPORTS_SETTLE_WORKER_STARTED:
        return
    _SPORTS_SETTLE_WORKER_STARTED = True
    _load_fancy_over_runs()

    import threading
    import time as _time

    def _loop() -> None:
        print("[sports-settle] worker started (PC store + live + flashscore)", flush=True)
        while True:
            try:
                n = poll_sports_fancy_settlement_once()
                if n:
                    print(f"[sports-settle] worker settled {n}", flush=True)
            except Exception as exc:
                print(f"[sports-settle] worker: {exc}", flush=True)

            # Every tick (flashscore self-throttles). Primary = PC :8866 / live WINNER.
            try:
                from flashscore_settle import poll_flashscore_settlement_once

                fn = poll_flashscore_settlement_once()
                if fn:
                    print(f"[sports-settle] flashscore settled {fn}", flush=True)
            except Exception as _fs_exc:
                print(f"[sports-settle] flashscore: {_fs_exc}", flush=True)

            # Full-book auto_settle (L2 graders + dead-letter; APPLY via env)
            try:
                from auto_settle.engine import poll_auto_settle_once

                an = poll_auto_settle_once()
                if an:
                    print(f"[sports-settle] auto_settle settled {an}", flush=True)
            except Exception as _as_exc:
                print(f"[sports-settle] auto_settle: {_as_exc}", flush=True)

            # Slower tick reduces scorecard WSS FD pressure under many open gmids.
            _time.sleep(max(1.0, float(interval_sec)))

    threading.Thread(target=_loop, name="sports-settle", daemon=True).start()


def poll_casino_settlement_once() -> int:
    """Fetch live data2/lastresults for pending casino games and settle (server-side)."""
    if os.environ.get("WORKER_SETTLE", "1").strip().lower() in ("0", "false", "no"):
        return 0
    gtypes = _pending_casino_gtypes_worker()
    if not gtypes:
        return 0
    did = 0
    for gtype in gtypes:
        try:
            data = _fetch_casino_data2_live(gtype)
            if not _casino_data2_payload_usable(data):
                path = _casino_data2_front_path(gtype)
                data = _fetch_casino_data2_redis(path, allow_stale=True)
            if _casino_data2_payload_usable(data):
                path = _casino_data2_front_path(gtype)
                maybe_settle_from_casino_api(
                    path,
                    {"status": 200, "data": data},
                    {"gtype": gtype, "type": gtype},
                )
                did += 1
            if _has_pending_casino_bets(gtype):
                _settle_from_live_lastresults(gtype)
            if _has_pending_casino_bets(gtype):
                _retry_casino_settlement(gtype)
        except Exception as exc:
            print(f"[casino-settle] {gtype}: {exc}", flush=True)
    return did


def start_casino_settle_worker(*, interval_sec: float = 3.0) -> None:
    """Daemon — settle casino rounds even if user left the game page / minimized."""
    global _CASINO_SETTLE_WORKER_STARTED
    if _CASINO_SETTLE_WORKER_STARTED:
        return
    if os.environ.get("WORKER_SETTLE", "1").strip().lower() in ("0", "false", "no"):
        return
    _CASINO_SETTLE_WORKER_STARTED = True

    import threading
    import time as _time

    gap = max(2.0, float(interval_sec))

    def _loop() -> None:
        print(f"[casino-settle] worker started (every {gap:.0f}s)", flush=True)
        while True:
            try:
                poll_casino_settlement_once()
            except Exception as exc:
                print(f"[casino-settle] worker: {exc}", flush=True)
            _time.sleep(gap)

    threading.Thread(target=_loop, name="casino-settle", daemon=True).start()


def _is_fancy_family_market(market: dict[str, Any]) -> bool:
    """Fancy / session / ball-by-ball boards that settle on runs (not runner WINNER)."""
    gtype = str(market.get("gtype") or "").lower()
    mname = str(market.get("mname") or "").lower()
    if gtype in _FANCY_GTYPES_LOCAL or gtype in ("fancy2", "meter", "cricketcasino"):
        return True
    if mname in ("normal", "ball by ball", "over by over") or "fancy" in mname:
        return True
    if "corner" in mname and ("over" in mname or "under" in mname or "total" in mname):
        return True
    return False


def maybe_settle_from_sports_api(
    path: str,
    payload: dict[str, Any],
    req: Optional[dict[str, Any]] = None,
) -> None:
    """Hook for proxied /api/front/gamedataPrivate — never block the odds response.

    Scrape site serves gamedataPrivate immediately; scoreboard is a separate WS.
    We used to await dimclscore (~3–7s) on every poll → game-details felt frozen.
    Market settle runs in a daemon thread; scorecard stays on the settle worker.
    """
    if not payload:
        return
    name = urlparse(path).path.rsplit("/", 1)[-1].split("?", 1)[0]
    if name != "gamedataPrivate":
        return
    status = int(_num(payload.get("status") or 0))
    if status and status != 200:
        return
    req = req or {}
    parsed = urlparse(path)
    qs = parse_qs(parsed.query)
    etid_raw = (
        (qs.get("etid") or [None])[0]
        or req.get("etid")
        or req.get("eTid")
    )
    gmid_raw = (
        (qs.get("gmid") or [None])[0]
        or req.get("gmid")
        or req.get("gameId")
        or req.get("gmid")
    )
    etid = int(_num(etid_raw)) if etid_raw is not None else None
    gmid = str(gmid_raw or "").strip() or None

    # Keep placebet hot — SPA polls gamedataPrivate every ~0.5–1s on game page.
    try:
        raw = payload.get("data") if isinstance(payload, dict) else None
        if isinstance(raw, list) and gmid and etid:
            mkts = [m for m in raw if isinstance(m, dict)]
            if mkts:
                _sport_game_store_mem(gmid, int(etid), mkts)
    except Exception:
        pass

    def _run() -> None:
        try:
            n = process_gamedata_private(
                payload, etid=etid, gmid=gmid, fetch_scorecard=False
            )
            if n:
                print(f"[sports-settle] {path}: settled {n}", flush=True)
        except Exception as exc:
            print(f"[sports-settle] {path}: {exc}", flush=True)

    import threading

    threading.Thread(
        target=_run, name="sports-settle-gamedata", daemon=True
    ).start()


def _fetch_gamedata_for_settle(etid: int, gmid: str) -> Optional[dict[str, Any]]:
    gmid = str(gmid or "").strip()
    etid_i = int(etid or 0)
    if not gmid or not etid_i:
        return None
    snap = _load_game_markets_snapshot(gmid, etid_i)
    cached = _cached_gamedata_markets(etid_i, gmid)
    file_mkts = _scrape_file_markets(gmid, etid_i)
    merged = _merge_game_markets_by_mid(file_mkts, snap, cached)
    if merged:
        return {"success": True, "status": 200, "data": merged}
    return None


def _sport_etype(etid: Any) -> str:
    try:
        return _ETID_SPORT_NAMES.get(int(_num(etid)), "Sport")
    except (TypeError, ValueError):
        return "Sport"


def _fancy_run_ladder_exposure_local(rows: list[dict[str, Any]]) -> float:
    """Net worst-case across integer run outcomes — scraped user_db._fancy_run_ladder_exposure."""
    run_lines = [
        int(round(_num(r.get("odds")))) for r in rows if _num(r.get("odds")) > 0
    ]
    if not run_lines:
        return round(sum(_bet_risk_amount_local(r) for r in rows), 2)
    lo, hi = min(run_lines), max(run_lines)
    outcomes: list[float] = []
    for test_run in range(lo - 1, hi + 2):
        pnl = 0.0
        for row in rows:
            # Same size source as userbook `_fancy_line_book_amt_local` (volume).
            pnl += _fancy_pnl_at_run(
                _num(row.get("stake")),
                _num(row.get("odds")),
                _fancy_volume(row),
                str(row.get("otype") or "back"),
                float(test_run),
            )
        outcomes.append(pnl)
    worst = min(outcomes)
    exp = max(0.0, round(-worst, 2))
    if (
        exp == 0.0
        and len(rows) == 1
        and str(rows[0].get("otype") or "").lower() == "back"
    ):
        exp = _num(rows[0].get("stake"))
    return exp


def _fancy_market_trade_exposure(rows: list[dict[str, Any]]) -> float:
    """Net fancy exposure — scraped user_db._fancy_line_net_exposure (Yes/No hedge).

    Example (SS): Yes@250 + No@325 stake 100 → book −75, Exp 75 (not 100+325=425).
    """
    if not rows:
        return 0.0
    gtype = _row_book_market_family(rows[0])
    if gtype in _PCT_LINE_GTYPES:
        outcomes = [
            _binary_line_pnl_rows(rows, hit=True),
            _binary_line_pnl_rows(rows, hit=False),
        ]
        return max(0.0, round(-min(outcomes), 2))
    if gtype == "khado":
        return round(sum(_bet_risk_amount_local(r) for r in rows), 2)
    # Normal / fancy / meter / fancy2 — always run-ladder net (never sum risks).
    return _fancy_run_ladder_exposure_local(rows)


def get_fancy_book(token: str, req: dict[str, Any], *, name: str = "fancybookdata") -> dict[str, Any]:
    """Fancy book ladder / popup — scraped Run Amount modal (`[{run, amt}, ...]`)."""
    user_id = get_user_id_by_token(token)
    if not user_id:
        return _fail("Please Login", status=401)

    if name.endswith("fancybookpopup"):
        # SPA only needs status 200 + data payload to open the modal.
        return {
            "success": True,
            "status": 200,
            "msg": "Success",
            "data": {"t1": [], "mid": req.get("mid"), "sid": req.get("sid")},
        }

    # Prefer local ladder — admin user_db often missing (no psycopg) or incomplete.
    try:
        gmid = str(req.get("gmid") or req.get("gameId") or "").strip()
        mid = int(_num(req.get("mid") or req.get("marketId")))
        sid_raw = req.get("sid")
        sid = int(_num(sid_raw)) if sid_raw is not None and str(sid_raw).strip() != "" else None
        fancy_types = list(_FANCY_GTYPES_LOCAL | {"fancy2", "meter"})
        with get_conn() as conn:
            cur = conn.cursor()
            # Cricket t2 (superover*) keeps game id in market_type; fancy family is mname.
            sql = """
                SELECT stake, liability, otype, nat, mname, odds, mid, sid, gmid,
                       status, oname, market_type
                FROM bets
                WHERE user_id = %s
                  AND status IN ('pending', 'matched')
                  AND (
                    lower(market_type::text) = ANY(%s)
                    OR lower(COALESCE(mname, '')) LIKE '%%fancy%%'
                    OR lower(COALESCE(mname, '')) IN (
                      'session', 'oddeven', 'odd even', 'normal', 'meter',
                      'ball by ball', 'ballbyball'
                    )
                  )
            """
            params: list[Any] = [user_id, fancy_types]
            if gmid:
                sql += " AND gmid = %s"
                params.append(gmid)
            if mid:
                sql += " AND mid = %s"
                params.append(mid)
            if sid is not None:
                sql += " AND sid = %s"
                params.append(sid)
            sql += " ORDER BY placed_at DESC, id DESC LIMIT 100"
            cur.execute(sql, params)
            cols = [d[0] for d in cur.description]
            rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        ladder = _fancy_run_ladder_local(rows)
        return {
            "success": True,
            "status": 200,
            "msg": "Success",
            "data": ladder,
        }
    except Exception as exc:
        print(f"[fancybook] local ladder failed: {exc}", flush=True)

    try:
        udb = _user_db()
        if udb and hasattr(udb, "fancy_book"):
            rows = udb.fancy_book(user_id, req) or []
            return {
                "success": True,
                "status": 200,
                "msg": "Success",
                "data": rows if isinstance(rows, list) else [],
            }
    except Exception:
        pass

    return {
        "success": True,
        "status": 200,
        "msg": "Success",
        "data": [],
    }


def _fancy_settle_wl(row: dict[str, Any]) -> Optional[float]:
    """Fancy P/L after settle for statement display.

    Normal fancy: size/volume %.
    oddeven/session/fancy1: decimal odds / uRate via _fancy_row_pct + rate profit
    (never oname liquidity like 500000 → 50L).
    """
    st = str(row.get("status") or "").strip().lower()
    if st not in ("won", "lost"):
        return None
    stake = _num(row.get("stake"))
    otype = str(row.get("otype") or "back").lower()
    gtype = _row_book_market_family(row)
    if gtype in ("oddeven", "session", "fancy1"):
        rate = _fancy_row_pct(row)
        profit = _binary_fancy_rate_profit(stake, rate)
        if otype == "back":
            return round(profit if st == "won" else -stake, 2)
        return round(stake if st == "won" else -profit, 2)
    pct = _fancy_volume(row)
    if st == "won":
        return round(stake if otype == "lay" else pct * stake / 100.0, 2)
    return round(-(pct * stake / 100.0) if otype == "lay" else -stake, 2)


def get_tp_casino_settled(token: str, req: dict[str, Any]) -> dict[str, Any]:
    user_id = get_user_id_by_token(token)
    if not user_id:
        return _fail("Please Login", status=401)

    provider = str(req.get("type") or "").strip()
    if not provider:
        return _fail("Select Casino Type !", status=100)

    day_start, day_end = _statement_day_bounds(req.get("dateFrom"))

    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(
            """
            SELECT provider_code, external_bet_id, game_name, stake, profit, status,
                   bet_json, gmid, mid, placed_at, settled_at
            FROM third_party_casino_bets
            WHERE user_id = %s
              AND lower(provider_code) = lower(%s)
              AND status IN ('won', 'lost')
              AND COALESCE(settled_at, placed_at) >= %s
              AND COALESCE(settled_at, placed_at) <= %s
            ORDER BY COALESCE(settled_at, placed_at) ASC, id ASC
            """,
            (user_id, provider, day_start, day_end),
        )
        rows = [_row_to_tp_casino_item(dict(row)) for row in cur.fetchall()]

    if not rows:
        return _fail("No Record Found.", status=400)
    return {"success": True, "status": 200, "msg": "Success", "data": rows}


def get_tp_casino_unsettled(token: str, req: dict[str, Any]) -> dict[str, Any]:
    user_id = get_user_id_by_token(token)
    if not user_id:
        return _fail("Please Login", status=401)

    provider = str(req.get("type") or "").strip()
    sql = """
        SELECT provider_code, external_bet_id, game_name, stake, profit, status,
               bet_json, gmid, mid, placed_at, settled_at
        FROM third_party_casino_bets
        WHERE user_id = %s
          AND status = 'pending'
    """
    params: list[Any] = [user_id]
    if provider:
        sql += " AND lower(provider_code) = lower(%s)"
        params.append(provider)
    sql += " ORDER BY placed_at ASC, id ASC"

    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(sql, params)
        rows = [_row_to_tp_casino_item(dict(row)) for row in cur.fetchall()]

    if not rows:
        return _fail("No Record Found.", status=400)
    return {"success": True, "status": 200, "msg": "Success", "data": rows}
