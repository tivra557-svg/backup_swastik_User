#!/usr/bin/env python3
"""Apply country-racing official-result gap fix on Flask host. No admin/staff."""
from __future__ import annotations

from pathlib import Path

ROOT = Path("/var/www/Swastik")

HR_ALIAS_OLD = '''        ("globe derby park", "globe derby"),
        ("albion park", "albion park"),'''

HR_ALIAS_NEW = '''        ("globe derby park", "globe derby"),
        ("horseshoe indianapolis", "hoosier park"),
        ("indianapolis", "hoosier park"),
        ("hoosier park", "hoosier park"),
        ("albion park", "albion park"),'''

FETCH_OLD = '''    if track_slugs:
        want = {_norm_track(s.replace("-", " ")) for s in track_slugs}
        # keep today-page rows for all GB + demand rows for wanted
        pass

    if results:
'''

FETCH_NEW = '''    if track_slugs:
        want = {_norm_track(s.replace("-", " ")) for s in track_slugs}
        # keep today-page rows for all GB + demand rows for wanted
        pass

    try:
        from greyhound_atr.official_extra import fetch_gbgb_official

        gbgb = fetch_gbgb_official()
        if gbgb:
            results.extend(gbgb)
            log(f"merged official GBGB winners n={len(gbgb)}")
    except Exception as exc:
        log(f"gbgb merge skip: {exc}")

    if results:
'''

BEST_OLD = '''    for row in results:
        if str(row.get("country") or "GB").upper() not in {"GB", "UK"}:
            continue
        rt = row.get("track_key") or _norm_track(row.get("track") or "")
        track_score = _token_overlap(track_key, rt)
        if track_key not in rt and rt not in track_key and track_score < 0.72:
            continue
        win = strip_runner_label(str(row.get("winner") or ""))
        if not win:
            continue
'''

BEST_NEW = '''    want_date = str(race.get("date") or "")[:10]
    for row in results:
        cn = str(row.get("country") or "GB").upper()
        if cn not in {"GB", "UK", "IE", "IRE", "IRL"}:
            continue
        row_date = str(row.get("date") or "")[:10]
        if want_date and row_date and row_date != want_date:
            continue
        rt = row.get("track_key") or _norm_track(row.get("track") or "")
        track_score = _token_overlap(track_key, rt)
        if track_key not in rt and rt not in track_key and track_score < 0.72:
            continue
        win = strip_runner_label(str(row.get("winner") or row.get("winner_name") or ""))
        if not win:
            continue
'''

OPEN_SQL_OLD = '''                SELECT gmid::text AS gmid,
                       MAX(COALESCE(event_name, '')) AS event_name,
                       COUNT(*) AS open_n,
                       ARRAY_REMOVE(ARRAY_AGG(DISTINCT nat), NULL) AS nats
                FROM bets
                WHERE etid = 65
                  AND status::text IN ('open', 'pending', 'matched')
                GROUP BY gmid::text
'''

OPEN_SQL_NEW = '''                SELECT gmid::text AS gmid,
                       MAX(COALESCE(event_name, '')) AS event_name,
                       COUNT(*) AS open_n,
                       ARRAY_REMOVE(ARRAY_AGG(DISTINCT nat), NULL) AS nats,
                       MIN(placed_at)::date AS bet_day
                FROM bets
                WHERE etid = 65
                  AND status::text IN ('open', 'pending', 'matched')
                GROUP BY gmid::text
'''

OPEN_LOOP_OLD = '''            for gmid, ename, open_n, nats in cur.fetchall():
                meta = index.get(str(gmid)) or {}
                track = str(meta.get("track") or ename or "")
                cname = _norm_cname(meta.get("cname") or "")
'''

OPEN_LOOP_NEW = '''            for rowt in cur.fetchall():
                gmid, ename, open_n, nats = rowt[0], rowt[1], rowt[2], rowt[3]
                bet_day = rowt[4] if len(rowt) > 4 else None
                meta = index.get(str(gmid)) or {}
                track = str(meta.get("track") or ename or "")
                cname = _norm_cname(meta.get("cname") or "")
'''

# insert date into out.append dict — after "stime":
STIME_OLD = '''                        "stime": str(meta.get("stime") or ""),
                    }
                )
    except Exception as exc:
        log(f"open GB events query: {exc}")
'''

STIME_NEW = '''                        "stime": str(meta.get("stime") or ""),
                        "date": str(bet_day or "")[:10],
                    }
                )
    except Exception as exc:
        log(f"open GB events query: {exc}")
'''

LOCAL_BETS_OLD = '''            if not winner_nat:
                try:
                    from greyhound_atr.settle import try_atr_winner_for_gmid

                    winner_nat = try_atr_winner_for_gmid(
                        gmid, markets=snap, track=str(hint or "")
                    )
                except Exception as exc:
                    print(f"[autoSettle:gh-atr] gmid={gmid}: {exc}", flush=True)
'''

LOCAL_BETS_NEW = '''            if not winner_nat:
                try:
                    from greyhound_atr.settle import try_atr_winner_for_gmid

                    winner_nat = try_atr_winner_for_gmid(
                        gmid, markets=snap, track=str(hint or "")
                    )
                except Exception as exc:
                    print(f"[autoSettle:gh-atr] gmid={gmid}: {exc}", flush=True)
            if not winner_nat:
                try:
                    from greyhound_atr.settle import try_igb_winner_for_gmid

                    winner_nat = try_igb_winner_for_gmid(
                        gmid, markets=snap, track=str(hint or "")
                    )
                except Exception as exc:
                    print(f"[autoSettle:gh-igb] gmid={gmid}: {exc}", flush=True)
            if not winner_nat:
                try:
                    from greyhound_atr.settle import try_void_official_abandoned

                    n_void = int(
                        try_void_official_abandoned(
                            gmid, markets=snap, track=str(hint or "")
                        )
                        or 0
                    )
                    if n_void:
                        settled += n_void
                        print(
                            f"[autoSettle:gh-abandoned] gmid={gmid} voided={n_void}",
                            flush=True,
                        )
                        return settled
                except Exception as exc:
                    print(f"[autoSettle:gh-abandoned] gmid={gmid}: {exc}", flush=True)
'''

SETTLE_EXTRA = r'''

def _ie_track_hint(track: str) -> bool:
    tk = _norm_track(track)
    hints = (
        "shelbourne", "limerick", "tralee", "kilkenny", "waterford",
        "curraheen", "drumbo", "youghal", "mullingar", "dundalk",
        "clonmel", "galway", "newbridge", "thurles", "lifford",
        "longford", "enniscorthy",
    )
    return any(h in tk for h in hints)


def try_igb_winner_for_gmid(
    gmid: str,
    *,
    markets: Optional[list[dict[str, Any]]] = None,
    cname: str = "",
    track: str = "",
    results: Optional[list[dict[str, Any]]] = None,
) -> Optional[str]:
    """Official IGB (grireland.ie) winner. IE only. Winner must be on this field."""
    gmid = str(gmid or "").strip()
    if not gmid:
        return None
    cn = str(cname or "").strip().upper()
    race_track = track
    race = {
        "gmid": gmid,
        "cname": "IE",
        "track": race_track,
        "track_key": _norm_track(race_track),
        "event_name": race_track,
    }
    if cn and cn not in {"IE", "IRE", "IRL", ""}:
        if not _ie_track_hint(race_track):
            return None
    if not _ie_track_hint(race_track) and cn not in {"IE", "IRE", "IRL"}:
        # try event_name from open bets
        pass
    runner_nats: list[str] = []
    if markets:
        for m in markets:
            for sec in m.get("section") or []:
                if isinstance(sec, dict) and sec.get("nat"):
                    runner_nats.append(str(sec["nat"]))
    field = _runner_nats_for_gmid(gmid)
    if field:
        runner_nats = field
    if not runner_nats:
        return None
    # recover track from first runner event if needed
    if not _ie_track_hint(race_track):
        try:
            import local_bets as lb
            with lb.get_conn() as conn:
                cur = conn.cursor()
                cur.execute(
                    "SELECT MAX(event_name) FROM bets WHERE gmid=%s AND etid=65",
                    (gmid,),
                )
                row = cur.fetchone()
                if row and row[0]:
                    race_track = str(row[0])
                    race["track"] = race_track
                    race["track_key"] = _norm_track(race_track)
        except Exception:
            pass
    if not _ie_track_hint(race.get("track") or ""):
        return None
    try:
        from greyhound_atr.official_extra import fetch_igb_for_track
        res = results if results is not None else fetch_igb_for_track(race["track"])
    except Exception as exc:
        log(f"igb fetch: {exc}")
        return None
    if not res:
        return None
    hit = _best_result_for_race(race, res, runner_nats)
    if not hit:
        return None
    return str(hit.get("winner") or hit.get("winner_name") or "").strip() or None


def try_void_official_abandoned(
    gmid: str,
    *,
    markets: Optional[list[dict[str, Any]]] = None,
    track: str = "",
) -> int:
    """Void only when Sporting Life marks the whole meeting Abandoned/Void.

    Never used as a winner source.
    """
    gmid = str(gmid or "").strip()
    if not gmid:
        return 0
    tk = _norm_track(track)
    if not tk:
        try:
            import local_bets as lb
            with lb.get_conn() as conn:
                cur = conn.cursor()
                cur.execute(
                cur.execute(
                    "SELECT MAX(event_name), MIN(placed_at)::date FROM bets "
                    "WHERE gmid=%s AND etid=65",
                    "WHERE gmid=%s AND etid=65",
                    (gmid,),
                )
                row = cur.fetchone() or (None, None)
                tk = _norm_track(row[0] or "")
                bet_day = str(row[1] or "")[:10]
        except Exception:
            bet_day = ""
    else:
        bet_day = ""
        try:
            import local_bets as lb
            with lb.get_conn() as conn:
                cur = conn.cursor()
                cur.execute(
                    "SELECT MIN(created_at)::date FROM bets WHERE gmid=%s AND etid=65",
                    (gmid,),
                )
                row = cur.fetchone()
                bet_day = str((row[0] if row else "") or "")[:10]
        except Exception:
            bet_day = ""
    if not tk or not _uk_track_hint(tk):
        return 0
    try:
        from greyhound_atr.official_extra import fetch_sl_race_stages
        stages = fetch_sl_race_stages(days=2)
    except Exception as exc:
        log(f"sl stages: {exc}")
        return 0
    hit = None
    for row in stages:
        rt = row.get("track_key") or ""
        if _token_overlap(tk, rt) < 0.72 and tk not in rt and rt not in tk:
            continue
        if bet_day and str(row.get("date") or "")[:10] not in {"", bet_day}:
            continue
        if row.get("all_abandoned"):
            hit = row
            break
    if not hit:
        return 0
    import local_bets as lb
    voided = 0
    for mid, _mtype in lb._open_mids_for_gmid(gmid):
        n = lb._settle_sports_market_bets(
            gmid, mid, set(), void=True, bypass_gates=True
        )
        voided += int(n or 0)
    if voided:
        log(
            f"OFFICIAL ABANDON void gmid={gmid} track={tk!r} "
            f"date={hit.get('date')} bets={voided}"
        )
    return voided
'''


def patch_file(path: Path, old: str, new: str, label: str) -> None:
    text = path.read_text(encoding="utf-8")
    if new.strip() in text and old not in text:
        print(f"already: {label}")
        return
    if old not in text:
        raise SystemExit(f"MISSING BLOCK {label} in {path}")
    path.write_text(text.replace(old, new, 1), encoding="utf-8")
    print(f"patched: {label}")


def main() -> None:
    extra_src = Path("/tmp/greyhound_official_extra.py")
    dest = ROOT / "greyhound_atr" / "official_extra.py"
    dest.write_text(extra_src.read_text(encoding="utf-8"), encoding="utf-8")
    print("wrote", dest)

    patch_file(ROOT / "horse_tabtouch" / "scraper.py", HR_ALIAS_OLD, HR_ALIAS_NEW, "hr-alias")
    patch_file(ROOT / "greyhound_atr" / "scraper.py", FETCH_OLD, FETCH_NEW, "gbgb-merge")
    patch_file(ROOT / "greyhound_atr" / "settle.py", BEST_OLD, BEST_NEW, "date-match")
    patch_file(ROOT / "greyhound_atr" / "settle.py", OPEN_SQL_OLD, OPEN_SQL_NEW, "open-sql")
    patch_file(ROOT / "greyhound_atr" / "settle.py", OPEN_LOOP_OLD, OPEN_LOOP_NEW, "open-loop")
    patch_file(ROOT / "greyhound_atr" / "settle.py", STIME_OLD, STIME_NEW, "open-date")
    patch_file(ROOT / "local_bets.py", LOCAL_BETS_OLD, LOCAL_BETS_NEW, "local-bets-igb")

    sp = ROOT / "greyhound_atr" / "settle.py"
    st = sp.read_text(encoding="utf-8")
    if "def try_igb_winner_for_gmid" not in st:
        if not st.endswith("\n"):
            st += "\n"
        sp.write_text(st + SETTLE_EXTRA, encoding="utf-8")
        print("patched: settle-extra")
    else:
        print("already: settle-extra")
    print("OK")


if __name__ == "__main__":
    main()
