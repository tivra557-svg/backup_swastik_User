"""Official GB/IE greyhound results — GBGB API + IGB + Sporting Life abandoned.

True published results only. No prediction. No cloth-only. No admin/staff.
"""
from __future__ import annotations

import json
import os
import re
import urllib.request
from datetime import date, datetime, timedelta
from typing import Any, Optional
from zoneinfo import ZoneInfo

LON = ZoneInfo("Europe/London")
DUB = ZoneInfo("Europe/Dublin")

UA = (
    os.environ.get("GH_OFFICIAL_UA")
    or "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def log(msg: str) -> None:
    print(f"[gh-official] {msg}", flush=True)


def _norm_track(name: str) -> str:
    s = str(name or "").strip().lower().replace("-", " ")
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _http_json(url: str, *, timeout: float = 25.0) -> Any:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": UA, "Accept": "application/json"},
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def _http_html(url: str, *, timeout: float = 25.0) -> tuple[int, str]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": UA, "Accept": "text/html"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            charset = resp.headers.get_content_charset() or "utf-8"
            return int(resp.status), raw.decode(charset, errors="replace")
    except Exception as exc:
        log(f"GET fail {url}: {type(exc).__name__}: {exc}")
        return 0, ""


def _parse_gbgb_date(raw: str) -> str:
    s = str(raw or "").strip()
    m = re.match(r"(\d{1,2})/(\d{1,2})/(\d{4})$", s)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        return f"{y:04d}-{mo:02d}-{d:02d}"
    return ""


def fetch_gbgb_official(*, pages: int = 1, per_page: int = 1000) -> list[dict[str, Any]]:
    """GBGB public results API — official GB winners (resultPosition=1 only)."""
    out: list[dict[str, Any]] = []
    pages = max(1, min(int(pages or 1), 2))
    per_page = max(50, min(int(per_page or 1000), 1000))
    for page in range(1, pages + 1):
        url = (
            "https://api.gbgb.org.uk/api/results"
            f"?itemsPerPage={per_page}&page={page}"
        )
        try:
            data = _http_json(url, timeout=30.0)
        except Exception as exc:
            log(f"gbgb page={page} fail: {exc}")
            break
        items = data.get("items") if isinstance(data, dict) else None
        if not isinstance(items, list):
            break
        n = 0
        for it in items:
            if not isinstance(it, dict):
                continue
            try:
                pos = int(it.get("resultPosition") or 0)
            except (TypeError, ValueError):
                pos = 0
            if pos != 1:
                continue
            dog = str(it.get("dogName") or "").strip()
            track = str(it.get("trackName") or "").strip()
            if not dog or not track:
                continue
            ymd = _parse_gbgb_date(str(it.get("raceDate") or ""))
            trap = str(it.get("trapNumber") or "").strip()
            try:
                race_no = int(str(it.get("raceNumber") or "0") or 0)
            except (TypeError, ValueError):
                race_no = 0
            hhmm = str(it.get("raceTime") or "")[:5].replace(":", "")
            out.append(
                {
                    "source": "gbgb",
                    "country": "GB",
                    "track": track,
                    "track_key": _norm_track(track),
                    "date": ymd,
                    "race_no": race_no,
                    "hhmm": hhmm,
                    "winner": dog,
                    "winner_name": dog,
                    "winner_cloth": int(trap) if trap.isdigit() else None,
                    "place_names": [dog],
                    "resulted": True,
                    "interim": False,
                }
            )
            n += 1
        log(f"gbgb page={page} winners={n} raw={len(items)}")
        if len(items) < per_page:
            break
    return out


def fetch_sl_fast_results() -> list[dict[str, Any]]:
    """Sporting Life Fast Results — GB official 1st name. AWS-reachable, no CF."""
    url = "https://www.sportinglife.com/greyhounds/fast-results"
    st, html = _http_html(url, timeout=25.0)
    if st != 200 or "__NEXT_DATA__" not in (html or ""):
        log(f"sl fast-results miss http={st}")
        return []
    m = re.search(
        r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, flags=re.S
    )
    if not m:
        return []
    try:
        pp = json.loads(m.group(1))["props"]["pageProps"]
    except Exception:
        return []
    out: list[dict[str, Any]] = []
    for row in pp.get("results") or []:
        if not isinstance(row, dict):
            continue
        status = str(row.get("status") or "").strip()
        if status.lower() != "final result":
            continue
        tops = row.get("top_greyhounds") or []
        if not isinstance(tops, list) or not tops:
            continue
        first = next(
            (g for g in tops if isinstance(g, dict) and int(g.get("position") or 0) == 1),
            tops[0] if isinstance(tops[0], dict) else None,
        )
        if not isinstance(first, dict):
            continue
        dog = str(first.get("greyhound_name") or "").strip()
        track = str(row.get("courseName") or "").strip()
        if not dog or not track:
            continue
        t = str(row.get("time") or row.get("off_time") or "")
        hhmm = re.sub(r"\D", "", t)[:4]
        trap = first.get("saddlecloth_number")
        try:
            cloth = int(trap) if trap not in (None, "") else None
        except (TypeError, ValueError):
            cloth = None
        place_names = [
            str(g.get("greyhound_name") or "").strip()
            for g in tops
            if isinstance(g, dict) and str(g.get("greyhound_name") or "").strip()
        ]
        out.append(
            {
                "source": "sportinglife-fast",
                "country": "GB",
                "track": track,
                "track_key": _norm_track(track),
                "date": str(row.get("date") or "")[:10],
                "hhmm": hhmm,
                "winner": dog,
                "winner_name": dog,
                "winner_cloth": cloth,
                "place_names": place_names,
                "resulted": True,
                "interim": False,
            }
        )
    log(f"sl fast-results winners={len(out)}")
    return out


def fetch_sl_race_stages(*, days: int = 2) -> list[dict[str, Any]]:
    """Sporting Life official race_stage (Abandoned / Race Void / Final Result).

    Index has no dog names — used only for abandoned/void, never as a winner source.
    """
    out: list[dict[str, Any]] = []
    today = datetime.now(tz=LON).date()
    for i in range(0, max(1, days)):
        d = today - timedelta(days=i)
        url = f"https://www.sportinglife.com/greyhounds/results/{d.isoformat()}"
        st, html = _http_html(url, timeout=20.0)
        if st != 200 or "__NEXT_DATA__" not in (html or ""):
            log(f"sl miss date={d} http={st}")
            continue
        m = re.search(
            r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, flags=re.S
        )
        if not m:
            continue
        try:
            pp = json.loads(m.group(1))["props"]["pageProps"]
        except Exception:
            continue
        for mt in pp.get("meetings") or []:
            if not isinstance(mt, dict):
                continue
            races = mt.get("races") or []
            if not races:
                continue
            course = ""
            for rc in races:
                if isinstance(rc, dict) and rc.get("course_name"):
                    course = str(rc["course_name"]).strip()
                    break
            stages = [
                str(rc.get("race_stage") or "").strip()
                for rc in races
                if isinstance(rc, dict)
            ]
            if not course or not stages:
                continue
            all_dead = all(
                s.lower() in {"abandoned", "race void", "void", "dormant"}
                for s in stages
                if s
            )
            dead_n = sum(
                1
                for s in stages
                if s.lower() in {"abandoned", "race void", "void"}
            )
            row = {
                "source": "sportinglife-stage",
                "country": "GB",
                "track": course,
                "track_key": _norm_track(course),
                "date": d.isoformat(),
                "all_abandoned": all_dead and dead_n == len(stages),
                "races": [
                    {
                        "time": str(rc.get("time") or ""),
                        "stage": str(rc.get("race_stage") or ""),
                        "race_no": idx + 1,
                    }
                    for idx, rc in enumerate(races)
                    if isinstance(rc, dict)
                ],
            }
            out.append(row)
            log(
                f"sl {d} {course} abandoned={row['all_abandoned']} "
                f"dead={dead_n}/{len(stages)}"
            )
    return out


IGB_TRACKS = {
    "clonmel": "CML",
    "curraheen park": "CRK",
    "curraheen": "CRK",
    "derry": "DRY",
    "drumbo park": "DBP",
    "drumbo": "DBP",
    "dundalk": "DLK",
    "enniscorthy": "ECY",
    "galway": "GLY",
    "harolds cross": "HRX",
    "harold s cross": "HRX",
    "kilkenny": "KKY",
    "lifford": "LFD",
    "limerick": "LMK",
    "longford": "LGD",
    "mullingar": "MGR",
    "newbridge": "NWB",
    "shelbourne park": "SPK",
    "shelbourne": "SPK",
    "thurles park": "THR",
    "thurles": "THR",
    "tralee": "TRL",
    "waterford": "WFD",
    "youghal": "YGL",
}


def igb_code_for_track(track: str) -> str:
    k = _norm_track(track)
    if k in IGB_TRACKS:
        return IGB_TRACKS[k]
    for name, code in IGB_TRACKS.items():
        if name in k or k in name:
            return code
    return ""


def _igb_date_slug(d: date) -> str:
    return d.strftime("%d-%b-%Y")


def parse_igb_results_html(html: str, *, track: str, ymd: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if not html or "igb-tbl" not in html:
        return out
    chunks = re.split(r'<a name="race(\d+)"></a>', html, flags=re.I)
    # split → [pre, n1, body1, n2, body2, ...]
    i = 1
    while i + 1 < len(chunks):
        try:
            race_no = int(chunks[i])
        except (TypeError, ValueError):
            i += 2
            continue
        body = chunks[i + 1]
        m = re.search(
            r">\s*1\.\s*</td>\s*<td[^>]*>.*?alt=\"Trap\s+(\d+)\"[\s\S]*?"
            r"greyhound-details/\?gid=([^\"']+)\">([^<]+)</a>",
            body,
            flags=re.I,
        )
        if not m:
            i += 2
            continue
        trap = int(m.group(1))
        dog = re.sub(r"\s+", " ", m.group(3)).strip()
        if dog:
            out.append(
                {
                    "source": "igb",
                    "country": "IE",
                    "track": track,
                    "track_key": _norm_track(track),
                    "date": ymd,
                    "race_no": race_no,
                    "winner": dog,
                    "winner_name": dog,
                    "winner_cloth": trap,
                    "place_names": [dog],
                    "resulted": True,
                    "interim": False,
                }
            )
        i += 2
    return out


def fetch_igb_index_meetings() -> list[tuple[str, str, str]]:
    """[(code, DD-Mon-YYYY, ymd), ...] from official results index."""
    st, html = _http_html("https://www.grireland.ie/results/", timeout=20.0)
    if st != 200 or not html:
        return []
    out: list[tuple[str, str, str]] = []
    for m in re.finditer(
        r"view-results/\?track=([A-Z]{3})&(?:amp;)?date=(\d{2}-[A-Za-z]{3}-\d{4})",
        html,
        flags=re.I,
    ):
        code = m.group(1).upper()
        slug = m.group(2)
        try:
            d = datetime.strptime(slug, "%d-%b-%Y").date()
            ymd = d.isoformat()
        except ValueError:
            continue
        out.append((code, slug, ymd))
    return out


def fetch_igb_for_track(track: str, *, days: int = 5) -> list[dict[str, Any]]:
    code = igb_code_for_track(track)
    if not code:
        return []
    today = datetime.now(tz=DUB).date()
    slugs: dict[str, str] = {}
    for i in range(0, max(1, days)):
        d = today - timedelta(days=i)
        slugs[_igb_date_slug(d)] = d.isoformat()
    for c, slug, ymd in fetch_igb_index_meetings():
        if c == code:
            slugs[slug] = ymd
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for slug, ymd in slugs.items():
        if slug in seen:
            continue
        seen.add(slug)
        url = (
            "https://www.grireland.ie/results/view-results/"
            f"?track={code}&date={slug}"
        )
        st, html = _http_html(url, timeout=25.0)
        if st != 200 or "greyhound-details" not in (html or ""):
            continue
        part = parse_igb_results_html(html, track=track, ymd=ymd)
        log(f"igb {code} {slug} winners={len(part)}")
        out.extend(part)
    return out
