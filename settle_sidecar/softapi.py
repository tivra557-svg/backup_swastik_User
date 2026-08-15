"""Seamless SoftAPI (igamingapis.live) — slot-list providers / games / launch / notify."""

from __future__ import annotations

import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Optional

SOFTAPI_BASE = os.environ.get("SOFTAPI_BASE", "https://igamingapis.live/api/v1").rstrip("/")
SOFTAPI_TOKEN = os.environ.get(
    "SOFTAPI_TOKEN", "1ceb988a26ca0f567c801bd6936cce64"
).strip()
SOFTAPI_SECRET = os.environ.get(
    "SOFTAPI_SECRET", "628cf8f36365bf3ce480b54018d3c02b"
).strip()
# SoftAPI account play_currency is INR — symbol "₹" causes Authentication failed.
SOFTAPI_CURRENCY = (os.environ.get("SOFTAPI_CURRENCY") or "INR").strip() or "INR"
if SOFTAPI_CURRENCY in ("₹", "Rs", "rs", "INR₹"):
    SOFTAPI_CURRENCY = "INR"
SOFTAPI_LANGUAGE = os.environ.get("SOFTAPI_LANGUAGE", "en")
SOFTAPI_CACHE_TTL = float(os.environ.get("SOFTAPI_CACHE_TTL_SEC", "300") or "300")
SOFTAPI_CACHE_FILE = (
    os.environ.get("SOFTAPI_CACHE_FILE")
    or os.path.join(os.path.dirname(os.path.abspath(__file__)), ".softapi_games_cache.json")
).strip()
# LIVE CASINO list thumbs: prefer scrape-style landscape paths (bc/evo/ezugi/lc / softapi_live).
_LIVE_CASINO_IMG_MAP_FILE = (
    os.environ.get("LIVE_CASINO_IMG_MAP_FILE")
    or os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "data",
        "live_casino_scrape_img_map.json",
    )
).strip()
_live_casino_img_map: dict[str, str] = {}
_live_casino_img_map_mtime: float = 0.0
# SPA only treats cid==12 imgpath as absolute https:// URLs.
_SOFTAPI_IMG_CID = 12


def _public_https_base() -> str:
    env = (
        os.environ.get("PUBLIC_BASE_URL")
        or os.environ.get("SOFTAPI_PUBLIC_BASE")
        or ""
    ).strip().rstrip("/")
    if env:
        return env
    domain = (os.environ.get("SITE_DOMAIN") or "swastikgoid.com").strip()
    return f"https://{domain}"


def _slot_list_spa_imgpath(img: str) -> str:
    """/slot-list SPA: cid==12 uses imgpath as-is only when it starts with https://.

    SoftAPI logos must stay absolute https so the SPA skips broken
    ``/static/casino_icons`` + path concat. Prefer the original CDN URL
    (imagedelivery / igamingapis — correct Content-Type) over the extensionless
    same-origin proxy which was served as ``application/octet-stream``.
    Empty logos stay relative /default.jpg (SPA concatenates casino_icons).
    """
    img = str(img or "").strip()
    if not img:
        return "/default.jpg"
    low = img.lower()
    # Cache stores SoftAPI logos as absolute https — keep them for cid==12.
    if low.startswith("https://"):
        return img
    if low.startswith("http://"):
        return "https://" + img[len("http://") :]
    if low.startswith("//"):
        return "https:" + img
    # Relative softapi/default from older cache rows — absolutize via proxy.
    rel = img if img.startswith("/") else _live_casino_spa_imgpath(img)
    if not rel or rel == "/default.jpg":
        return "/default.jpg"
    if rel.startswith("/softapi"):
        return f"{_public_https_base()}/static/casino_icons{rel}"
    if rel.startswith("http://") or rel.startswith("https://"):
        return rel
    return rel if rel.startswith("/") else f"/{rel}"


# SoftAPI often ships variant titles (… 500, SPEED, Jackpot) with empty logo.
# Reuse the base-title sibling CDN thumb when compact names match.
_SLOT_LOGO_NAME_DROP = frozenset(
    {
        "the",
        "a",
        "an",
        "of",
        "and",
        "or",
        "to",
        "in",
        "on",
        "at",
        "for",
        "vs",
        "x",
        "2",
        "3",
        "4",
        "5",
        "10",
        "20",
        "100",
        "500",
        "jackpot",
        "casino",
        "royale",
        "speed",
        "deluxe",
        "plus",
        "pro",
        "mini",
        "max",
        "fever",
    }
)
# When no same-base sibling exists, map to a close series title (compact form).
_SLOT_LOGO_ALIAS_COMPACT: dict[str, str] = {
    "minesfootball": "minescricket",
    "plinkofootball": "plinko",
}


def _slot_logo_compact(name: str) -> str:
    raw = str(name or "")
    # SoftAPI sometimes duplicates: "Mines Cricket / Mines Cricket"
    if "/" in raw:
        raw = raw.split("/", 1)[0]
    s = re.sub(r"([a-z])([A-Z])", r"\1 \2", raw)
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", " ", s)
    toks = [t for t in s.split() if t and t not in _SLOT_LOGO_NAME_DROP]
    return "".join(toks)


def _slot_sibling_logo_index(
    games: list[dict[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    by_compact: dict[str, list[dict[str, Any]]] = {}
    for g in games:
        img = str(g.get("imgpath") or "").strip()
        if not img.lower().startswith("http"):
            continue
        key = _slot_logo_compact(str(g.get("gname") or ""))
        if not key:
            continue
        by_compact.setdefault(key, []).append(g)
    for key, rows in by_compact.items():
        rows.sort(
            key=lambda x: (
                len(str(x.get("gname") or "")),
                str(x.get("gname") or ""),
            )
        )
    return by_compact


def _slot_resolve_imgpath(
    g: dict[str, Any], sibling_index: dict[str, list[dict[str, Any]]]
) -> str:
    """Prefer real SoftAPI https logo; else same-title sibling CDN thumb."""
    img = str(g.get("imgpath") or "").strip()
    if img.lower().startswith("http"):
        return _slot_list_spa_imgpath(img)
    key = _slot_logo_compact(str(g.get("gname") or ""))
    key = _SLOT_LOGO_ALIAS_COMPACT.get(key, key)
    hits = sibling_index.get(key) if key else None
    if hits:
        return _slot_list_spa_imgpath(str(hits[0].get("imgpath") or ""))
    return _slot_list_spa_imgpath(img)

# /live-casino-list CS ctype (legacy stoneexch) → SoftAPI brand_id.
# Only brands activated on this SoftAPI account.
_LIVE_CS_TO_SOFTAPI_BRAND: dict[int, int] = {
    24: 143,  # Creedroomz → CreedRoomz
    5: 58,  # Evolution → Evolution Live
    1: 78,  # EZUGI → Ezugi
}

# SoftAPI brands shown as International (CS) on /live-casino-list.
# ctype uses SoftAPI brand_id so catlist/slotlist resolve without remapping.
_LIVE_CASINO_SOFTAPI_BRANDS: list[dict[str, Any]] = [
    {"brand_id": 143, "cname": "Creedroomz", "sno": 111},
    {"brand_id": 58, "cname": "Evolution", "sno": 115},
    {"brand_id": 78, "cname": "EZUGI", "sno": 116},
    {"brand_id": 140, "cname": "MAC 88", "sno": 118},
]

# /slot-list provider chips — slot / crash / casual brands only (not pure live CS).
_SLOT_LIST_BRAND_IDS: frozenset[int] = frozenset(
    {
        49,  # JILI
        57,  # Spribe
        112,  # InOut
        140,  # MAC 88 (has Slot Games / mini / crash)
        141,  # 9wickets
    }
)

# Cold gunicorn workers often have empty in-memory providers → SPA blank /slot-list.
# Always expose these SoftAPI slot brands when cache filter yields nothing / partial.
_SLOT_LIST_PROVIDER_FALLBACK: list[dict[str, Any]] = [
    {"pid": 49, "pname": "JILI"},
    {"pid": 57, "pname": "Spribe"},
    {"pid": 112, "pname": "InOut"},
    {"pid": 140, "pname": "MAC 88"},
    {"pid": 141, "pname": "9wickets"},
]

# Live-only SoftAPI brands — stay on /live-casino-list via alllist.
_LIVE_ONLY_BRAND_IDS: frozenset[int] = frozenset({143, 58, 78})

# SoftAPI brand_id → TP provider_code (statement / admin filters).
_SOFTAPI_BRAND_PROVIDER_CODE: dict[int, str] = {
    49: "jilli",
    57: "av",
    58: "evo",
    78: "ezugi",
    112: "inout",
    140: "mac88",
    141: "9wickets",
    143: "bc",
}

_SOFTAPI_BRAND_STATEMENT_LABEL: dict[int, str] = {
    49: "Jili",
    57: "Spribe",
    58: "Evolution",
    78: "Ezugi",
    112: "InOut",
    140: "MAC 88",
    141: "9wickets",
    143: "Creedroomz",
}

# Categories treated as slots/casual on mixed brands (e.g. MAC 88).
_SLOT_SURFACE_CAT_KEYS: tuple[str, ...] = (
    "slot",
    "slots",
    "fish",
    "fishing",
    "flash",
    "crash",
    "instant",
    "mines",
    "mini",
    "casual",
    "virtual",
    "color",
)

# Own (LC) tabs on live-casino-list — not SoftAPI; leave as-is.
_OWN_LC_ALLLIST: list[dict[str, Any]] = [
    {"ctype": 4, "sno": 1, "cname": "Our Casino", "type": "LC", "isown": True},
    {"ctype": 45, "sno": 2, "cname": "Our VIP Casino", "type": "LC", "isown": True},
    {"ctype": 52, "sno": 3, "cname": "Our Premium Casino", "type": "LC", "isown": True},
    {"ctype": 19, "sno": 4, "cname": "Our Virtual", "type": "LC", "isown": True},
]

# International CS brands on old alllist that are NOT on SoftAPI account.
_SOFTAPI_UNAVAILABLE_CS: list[dict[str, Any]] = [
    {"ctype": 6, "cname": "CockFight"},
    {"ctype": 42, "cname": "Red Carat"},
    {"ctype": 43, "cname": "Jacktop"},
]

# RLock: _save_disk_cache may nest under cache writers (plain Lock deadlocks workers).
_lock = threading.RLock()
_cache: dict[str, Any] = {"ts": 0.0, "providers": [], "by_brand": {}, "cat_map": {}, "game_by_uid": {}}
_refresh_busy = False
_seen_serials: set[str] = set()
_seen_serials_lock = threading.Lock()


def _resolve_live_brand_id(pid: int) -> int:
    """Map legacy /live-casino-list CS ctype → SoftAPI brand_id when needed."""
    return int(_LIVE_CS_TO_SOFTAPI_BRAND.get(int(pid), int(pid)))


def _is_live_casino_category(name: str) -> bool:
    cl = str(name or "").strip().lower()
    if not cl:
        return False
    keys = (
        "live",
        "casino",
        "roulette",
        "blackjack",
        "baccarat",
        "poker",
        "table",
        "game show",
        "gamesshow",
        "lobby",
        "sic bo",
        "andar",
        "teen",
        "dragon",
    )
    return any(k in cl for k in keys)


def configured() -> bool:
    return bool(SOFTAPI_TOKEN and SOFTAPI_SECRET and len(SOFTAPI_SECRET) == 32)


def softapi_encrypt(plain: dict[str, Any], secret32: str | None = None) -> str:
    secret = secret32 or SOFTAPI_SECRET
    if len(secret) != 32:
        raise RuntimeError(f"SOFTAPI_SECRET must be 32 chars, got {len(secret)}")
    raw = json.dumps(plain, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    pad = 16 - (len(raw) % 16)
    raw = raw + bytes([pad]) * pad
    try:
        from Crypto.Cipher import AES
    except ImportError as exc:
        raise RuntimeError("PyCryptodome required for SoftAPI") from exc
    cipher = AES.new(secret.encode("utf-8"), AES.MODE_ECB)
    return base64.b64encode(cipher.encrypt(raw)).decode("ascii")


def softapi_decrypt(payload_b64: str, secret32: str | None = None) -> Any:
    secret = secret32 or SOFTAPI_SECRET
    try:
        from Crypto.Cipher import AES
    except ImportError as exc:
        raise RuntimeError("PyCryptodome required for SoftAPI") from exc
    raw = base64.b64decode(payload_b64)
    cipher = AES.new(secret.encode("utf-8"), AES.MODE_ECB)
    plain = cipher.decrypt(raw)
    pad = plain[-1]
    if 1 <= pad <= 16:
        plain = plain[:-pad]
    return json.loads(plain.decode("utf-8"))


def _http_get(path: str, params: dict[str, Any] | None = None, timeout: float = 45) -> dict:
    q = dict(params or {})
    q["token"] = SOFTAPI_TOKEN
    url = f"{SOFTAPI_BASE}{path}?{urllib.parse.urlencode(q)}"
    last_exc: Exception | None = None
    for attempt in range(3):
        req = urllib.request.Request(
            url,
            headers={"Accept": "application/json", "User-Agent": "SwastikSoftAPI/1.0"},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8", errors="replace"))
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if int(getattr(exc, "code", 0) or 0) == 429 and attempt < 2:
                time.sleep(1.2 * (attempt + 1))
                continue
            raw = exc.read().decode("utf-8", errors="replace")
            try:
                return json.loads(raw)
            except Exception:
                raise
        except Exception as exc:
            last_exc = exc
            if attempt < 2:
                time.sleep(0.6 * (attempt + 1))
                continue
            raise
    if last_exc:
        raise last_exc
    return {}


def _http_post_launch(body: dict[str, Any], timeout: float = 60) -> dict:
    data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        SOFTAPI_BASE,
        data=data,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "SwastikSoftAPI/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        try:
            return json.loads(raw)
        except Exception:
            return {"code": 1, "msg": raw or str(exc), "data": None}


def _cat_cid(brand_id: int, index: int) -> int:
    """Stable category id unique per brand (1-based index)."""
    return int(brand_id) * 1000 + int(index)


def _normalize_cat(name: str) -> str:
    text = str(name or "Other").strip() or "Other"
    return text[:64]


def _load_disk_cache() -> bool:
    """Load last good SoftAPI game cache from disk (survives gunicorn restarts)."""
    path = SOFTAPI_CACHE_FILE
    if not path or not os.path.isfile(path):
        return False
    try:
        with open(path, "r", encoding="utf-8") as fh:
            blob = json.load(fh)
        if not isinstance(blob, dict):
            return False
        providers = blob.get("providers") or []
        by_brand_raw = blob.get("by_brand") or {}
        game_by_uid = blob.get("game_by_uid") or {}
        cat_map_raw = blob.get("cat_map") or {}
        if not game_by_uid:
            return False
        by_brand: dict[int, list[dict[str, Any]]] = {}
        for k, v in by_brand_raw.items():
            try:
                by_brand[int(k)] = list(v or [])
            except (TypeError, ValueError):
                continue
        cat_map: dict[int, tuple[int, str]] = {}
        for k, v in cat_map_raw.items():
            try:
                cid = int(k)
                bid = int((v or [0, ""])[0])
                cname = str((v or ["", ""])[1])
                cat_map[cid] = (bid, cname)
            except (TypeError, ValueError, IndexError):
                continue
        with _lock:
            _cache["ts"] = float(blob.get("ts") or time.time())
            _cache["providers"] = list(providers)
            _cache["by_brand"] = by_brand
            _cache["cat_map"] = cat_map
            _cache["game_by_uid"] = dict(game_by_uid)
        print(f"[softapi] loaded disk cache ({len(game_by_uid)} games)", flush=True)
        return True
    except Exception as exc:
        print(f"[softapi] disk cache load failed: {exc}", flush=True)
        return False


def _save_disk_cache() -> None:
    path = SOFTAPI_CACHE_FILE
    if not path:
        return
    try:
        with _lock:
            blob = {
                "ts": _cache.get("ts") or time.time(),
                "providers": _cache.get("providers") or [],
                "by_brand": {str(k): v for k, v in (_cache.get("by_brand") or {}).items()},
                "cat_map": {
                    str(k): [v[0], v[1]] for k, v in (_cache.get("cat_map") or {}).items()
                },
                "game_by_uid": _cache.get("game_by_uid") or {},
            }
        tmp = f"{path}.tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(blob, fh, ensure_ascii=False)
        os.replace(tmp, path)
    except Exception as exc:
        print(f"[softapi] disk cache save failed: {exc}", flush=True)


def _refresh_cache(force: bool = False) -> None:
    if not configured():
        return
    now = time.time()
    with _lock:
        if not force and _cache["providers"] and now - float(_cache["ts"]) < SOFTAPI_CACHE_TTL:
            return
        prev_by_brand = {k: list(v) for k, v in (_cache.get("by_brand") or {}).items()}
        prev_game_by_uid = dict(_cache.get("game_by_uid") or {})
        prev_cat_map = dict(_cache.get("cat_map") or {})
        prev_providers = list(_cache.get("providers") or [])
    try:
        prov_res = _http_get("/providers")
    except Exception as exc:
        print(f"[softapi] providers fetch failed: {exc}", flush=True)
        if not prev_game_by_uid:
            _load_disk_cache()
        return
    if int(prov_res.get("code", -1)) != 0:
        print(f"[softapi] providers error: {prov_res.get('msg')}", flush=True)
        if not prev_game_by_uid:
            _load_disk_cache()
        return
    providers_raw = ((prov_res.get("data") or {}).get("providers")) or []
    # Live-casino international brands first so /live-casino-list fills under rate limits.
    _live_priority = {int(b["brand_id"]): i for i, b in enumerate(_LIVE_CASINO_SOFTAPI_BRANDS)}

    def _prov_sort_key(p: dict[str, Any]) -> tuple[int, int]:
        try:
            bid = int(p.get("brand_id") or 0)
        except (TypeError, ValueError):
            bid = 0
        return (_live_priority.get(bid, 100), bid)

    providers_raw = sorted(list(providers_raw), key=_prov_sort_key)
    by_brand: dict[int, list[dict[str, Any]]] = {}
    cat_map: dict[int, tuple[int, str]] = {}  # cat_cid -> (brand_id, category)
    game_by_uid: dict[str, dict[str, Any]] = dict(prev_game_by_uid)
    providers_out: list[dict[str, Any]] = []
    fetch_failed = False

    for p in providers_raw:
        brand_id = int(p.get("brand_id") or 0)
        if not brand_id:
            continue
        name = str(p.get("name") or f"Brand {brand_id}")
        providers_out.append({"pid": brand_id, "pname": name})
        games: list[dict[str, Any]] = []
        offset = 0
        total = None
        brand_ok = True
        while True:
            try:
                gres = _http_get(
                    "/games",
                    {"brand_id": brand_id, "limit": 200, "offset": offset},
                )
            except Exception as exc:
                print(f"[softapi] games brand={brand_id}: {exc}", flush=True)
                brand_ok = False
                fetch_failed = True
                break
            # SoftAPI: Max 20 requests/min — wait for the window and retry.
            retries = 0
            while (
                int(gres.get("code", -1)) != 0
                and "rate limit" in str(gres.get("msg") or "").lower()
                and retries < 5
            ):
                retries += 1
                wait_s = 35.0
                print(
                    f"[softapi] rate limit brand={brand_id} — sleep {wait_s:.0f}s retry {retries}/5",
                    flush=True,
                )
                time.sleep(wait_s)
                try:
                    gres = _http_get(
                        "/games",
                        {"brand_id": brand_id, "limit": 200, "offset": offset},
                    )
                except Exception as exc:
                    print(f"[softapi] games brand={brand_id}: {exc}", flush=True)
                    brand_ok = False
                    fetch_failed = True
                    break
            if not brand_ok:
                break
            if int(gres.get("code", -1)) != 0:
                print(f"[softapi] games error brand={brand_id}: {gres.get('msg')}", flush=True)
                brand_ok = False
                fetch_failed = True
                break
            data = gres.get("data") or {}
            chunk = data.get("games") or []
            total = int(data.get("total") or total or 0)
            games.extend(chunk)
            if not chunk or (total and len(games) >= total):
                break
            offset += len(chunk)
            time.sleep(3.2)  # stay under SoftAPI 20 req/min
        # pause between brands
        time.sleep(3.2)

        if not brand_ok:
            if brand_id in prev_by_brand:
                by_brand[brand_id] = list(prev_by_brand[brand_id])
            continue

        # Categories for this brand
        cats: list[str] = []
        seen: set[str] = set()
        for g in games:
            cname = _normalize_cat(g.get("category"))
            key = cname.lower()
            if key not in seen:
                seen.add(key)
                cats.append(cname)
        cats.sort(key=lambda x: x.lower())
        # index 0 reserved as "All Games"
        cat_map[_cat_cid(brand_id, 0)] = (brand_id, "")
        for i, cname in enumerate(cats, start=1):
            cat_map[_cat_cid(brand_id, i)] = (brand_id, cname)

        mapped: list[dict[str, Any]] = []
        for i, g in enumerate(games):
            uid = str(g.get("game_uid") or g.get("game_id") or "")
            if not uid:
                continue
            cname = _normalize_cat(g.get("category"))
            try:
                cat_index = cats.index(cname) + 1
            except ValueError:
                cat_index = 1
            try:
                gid_num = int(g.get("game_id") or 0)
            except (TypeError, ValueError):
                gid_num = 0
            if not gid_num and str(uid).isdigit():
                gid_num = int(uid)
            row = {
                "cid": _SOFTAPI_IMG_CID,
                "cat_cid": _cat_cid(brand_id, cat_index),
                "pid": brand_id,
                "gid": gid_num,
                "gmid": uid,
                "imgpath": str(g.get("logo") or ""),
                "gname": str(g.get("name") or uid),
                "srno": i + 1,
                "category": cname,
                "_softapi": True,
            }
            if row["imgpath"] and not row["imgpath"].startswith("https://"):
                # Force absolute so SPA https branch works with cid=12
                if row["imgpath"].startswith("//"):
                    row["imgpath"] = "https:" + row["imgpath"]
                elif row["imgpath"].startswith("http://"):
                    row["imgpath"] = "https://" + row["imgpath"][len("http://") :]
            mapped.append(row)
            game_by_uid[uid] = row
        by_brand[brand_id] = mapped
        # Persist after each brand so rate-limit aborts don't lose progress.
        with _lock:
            _cache["ts"] = time.time()
            _cache["providers"] = list(providers_out)
            _cache["by_brand"] = dict(by_brand)
            _cache["cat_map"] = dict(cat_map)
            _cache["game_by_uid"] = dict(game_by_uid)
        _save_disk_cache()
        print(f"[softapi] brand={brand_id} {name}: {len(mapped)} games cached", flush=True)

    for bid, rows in prev_by_brand.items():
        if bid not in by_brand:
            by_brand[bid] = rows
    if not cat_map:
        cat_map = prev_cat_map
    else:
        for k, v in prev_cat_map.items():
            cat_map.setdefault(k, v)
    if not providers_out:
        providers_out = prev_providers

    should_save = False
    with _lock:
        if by_brand or game_by_uid:
            _cache["ts"] = time.time()
            _cache["providers"] = providers_out
            _cache["by_brand"] = by_brand
            _cache["cat_map"] = cat_map
            _cache["game_by_uid"] = game_by_uid
            should_save = True
            if fetch_failed:
                print(
                    f"[softapi] cache refreshed with gaps (kept {len(game_by_uid)} games)",
                    flush=True,
                )
    # Never call disk I/O while reasoning about nested locks — keep save outside.
    if should_save:
        _save_disk_cache()


def ensure_cache() -> None:
    global _refresh_busy
    with _lock:
        has_games = bool(_cache.get("game_by_uid"))
    if not has_games:
        _load_disk_cache()
    with _lock:
        has_games = bool(_cache.get("game_by_uid"))
        has_providers = bool(_cache.get("providers"))
    if not has_games:
        _seed_fallback_games()
    # Avoid blocking HTTP workers on SoftAPI rate limits — refresh in background
    # when cache is cold/stale; warm path uses in-memory/disk immediately.
    now = time.time()
    start_refresh = False
    with _lock:
        age = now - float(_cache.get("ts") or 0)
        providers = list(_cache.get("providers") or [])
        games_n = len(_cache.get("game_by_uid") or {})
        need_refresh = (not providers) or age > SOFTAPI_CACHE_TTL or games_n < 50
        # One refresh per process — stampede + force=True was deadlocking / rate-limiting
        # every gunicorn worker and starving /slot-list + userdata.
        if need_refresh and not _refresh_busy:
            _refresh_busy = True
            # Push ts forward so concurrent requests don't all queue another refresh.
            _cache["ts"] = now
            start_refresh = True
    if start_refresh:

        def _bg() -> None:
            global _refresh_busy
            try:
                _refresh_cache(force=True)
            except Exception as exc:
                print(f"[softapi] bg refresh: {exc}", flush=True)
            finally:
                with _lock:
                    _refresh_busy = False

        threading.Thread(target=_bg, daemon=True).start()
    # If providers still empty, do one quick providers GET (1 request) so alllist can render.
    with _lock:
        providers = list(_cache.get("providers") or [])
    if not providers:
        try:
            prov_res = _http_get("/providers")
            if int(prov_res.get("code", -1)) == 0:
                providers_raw = ((prov_res.get("data") or {}).get("providers")) or []
                providers_out = []
                for p in providers_raw:
                    brand_id = int(p.get("brand_id") or 0)
                    if not brand_id:
                        continue
                    providers_out.append(
                        {"pid": brand_id, "pname": str(p.get("name") or f"Brand {brand_id}")}
                    )
                with _lock:
                    if providers_out:
                        _cache["providers"] = providers_out
                        _cache["ts"] = time.time()
        except Exception as exc:
            print(f"[softapi] providers-only fetch failed: {exc}", flush=True)


def _is_slot_surface_category(category: str) -> bool:
    cl = str(category or "").strip().lower()
    if not cl:
        return True
    if any(k in cl for k in _SLOT_SURFACE_CAT_KEYS):
        return True
    if _is_live_casino_category(cl):
        return False
    return True


def _slot_list_games(games: list[dict[str, Any]], brand_id: int) -> list[dict[str, Any]]:
    """On /slot-list, drop pure live tables for mixed brands (e.g. MAC 88)."""
    if int(brand_id) != 140:
        return list(games)
    filtered = [g for g in games if _is_slot_surface_category(str(g.get("category") or ""))]
    return filtered if filtered else list(games)


def provider_code_for_brand(brand_id: int) -> str:
    return _SOFTAPI_BRAND_PROVIDER_CODE.get(int(brand_id), "softapi")


def statement_label_for_brand(brand_id: int) -> str:
    return _SOFTAPI_BRAND_STATEMENT_LABEL.get(
        int(brand_id), f"SoftAPI {brand_id}"
    )


def _softapi_pick_str(data: dict[str, Any], *keys: str) -> str:
    for key in keys:
        val = data.get(key)
        if val is None:
            continue
        if isinstance(val, (dict, list)):
            continue
        text = str(val).strip()
        if text and text.lower() not in ("null", "none", "unknown", "-", "n/a"):
            return text
    return ""


def softapi_play_selection_fields(data: dict[str, Any] | None) -> tuple[str, str]:
    """Best-effort (placed_on, winner) from SoftAPI notify / bet_json.

    Current SoftAPI notifies only send amounts (bet_amount/win_amount) — no
    Andar/Bahar. When playInfo / selection / winner appear, statement rem uses them.
    """
    if not isinstance(data, dict):
        return "", ""
    blobs: list[dict[str, Any]] = [data]
    for nest_key in (
        "playInfo",
        "play_info",
        "betInfo",
        "bet_info",
        "details",
        "extra",
        "data",
        "result",
        "game_data",
    ):
        nested = data.get(nest_key)
        if isinstance(nested, dict):
            blobs.append(nested)
        elif isinstance(nested, str) and nested.strip().startswith("{"):
            try:
                parsed = json.loads(nested)
            except Exception:
                parsed = None
            if isinstance(parsed, dict):
                blobs.append(parsed)

    placed = ""
    winner = ""
    for blob in blobs:
        if not placed:
            placed = _softapi_pick_str(
                blob,
                "placed_on",
                "bet_on",
                "selection",
                "side",
                "choice",
                "position",
                "option",
                "bet_type",
                "betType",
                "playInfo",
                "play_info",
                "betInfo",
            )
        if not winner:
            winner = _softapi_pick_str(
                blob,
                "winner",
                "round_winner",
                "win_side",
                "win_result",
                "result_name",
                "outcome",
                "winning_selection",
            )
        if placed and winner:
            break
    # playInfo sometimes is the game name — ignore if it mirrors game_name.
    game = str(data.get("game_name") or "").strip().lower()
    if placed and game and placed.lower() == game:
        placed = ""
    if winner and game and winner.lower() == game:
        winner = ""
    return placed, winner


def _softapi_float(val: Any) -> float:
    try:
        return float(val or 0)
    except (TypeError, ValueError):
        return 0.0


def softapi_infer_live_side(
    game_name: str,
    stake: float,
    win_amount: float,
    net_amt: float,
) -> tuple[str, str]:
    """Guess Andar/Bahar (etc.) from payout when SoftAPI omits playInfo.

    Only reliable for net-win rounds where win_amount/stake matches a known
    main-market return. Loss-only notifies have win_amount=0 — no winner.
    """
    game = str(game_name or "").strip().lower()
    if stake <= 0 or win_amount <= 0:
        return "", ""
    ratio = win_amount / stake
    winner = ""
    if "andar" in game and "bahar" in game:
        if 1.85 <= ratio <= 1.96:
            winner = "Andar"
        elif 1.97 <= ratio <= 2.03:
            winner = "Bahar"
    elif "baccarat" in game:
        if 1.93 <= ratio <= 1.97:
            winner = "Banker"
        elif 1.98 <= ratio <= 2.03:
            winner = "Player"
        elif ratio >= 8.0:
            winner = "Tie"
    if not winner:
        return "", ""
    # Client won net → they bet the winning side.
    if net_amt > 0:
        return winner, winner
    return "", winner


def softapi_round_placed_winner(
    bet_jsons: list[Any],
    *,
    net_amt: float = 0.0,
    game_name: str = "",
    mid: Any = "",
) -> tuple[str, str, str, int]:
    """Merge all SoftAPI notifies for one round → (placed, winner, game, brand_id)."""
    merged: dict[str, Any] = {}
    stake = 0.0
    win_amount = 0.0
    game = str(game_name or "").strip()
    brand_id = 0
    for raw in bet_jsons or []:
        bj = raw if isinstance(raw, dict) else {}
        if not bj and raw:
            try:
                bj = json.loads(raw) if isinstance(raw, str) else {}
            except Exception:
                bj = {}
        if not isinstance(bj, dict):
            continue
        merged.update(bj)
        stake = max(stake, _softapi_float(bj.get("bet_amount")))
        win_amount = max(win_amount, _softapi_float(bj.get("win_amount")))
        if not game:
            game = str(bj.get("game_name") or "").strip()
        try:
            brand_id = int(
                bj.get("_softapi_brand_id") or bj.get("brand_id") or bj.get("pid") or brand_id
            )
        except (TypeError, ValueError):
            pass
    placed, winner = softapi_play_selection_fields(merged)
    if not placed and not winner:
        placed, winner = softapi_infer_live_side(game, stake, win_amount, net_amt)
    if not game:
        game = str(merged.get("game_name") or "").strip()
    if not mid:
        mid = str(merged.get("game_round") or "").strip()
    return placed, winner, game, brand_id


def softapi_statement_rem(
    *,
    brand_id: int = 0,
    game_name: str = "",
    mid: Any = "",
    selection: str = "",
    placed_on: str = "",
    winner: str = "",
) -> str:
    """Casino-report style rem for SoftAPI / third-party.

    Prefer (mobile-visible order):
      ``<Game> / Placed on X / Winner Y / R.No : <mid>``
    Fallback (SoftAPI currently omits selection):
      ``<Game> / R.No : <mid> / <Brand>``
    """
    brand_lbl = statement_label_for_brand(brand_id) if brand_id else "SoftAPI"
    game = str(game_name or "").strip() or brand_lbl
    parts = [game]
    mid_s = str(mid or "").strip()
    placed = str(placed_on or "").strip()
    win = str(winner or "").strip()
    # ``selection`` arg may already be "Placed on X" from callers.
    sel = str(selection or "").strip()
    if placed:
        parts.append(
            f"Placed on {placed}" if not placed.lower().startswith("placed") else placed
        )
    elif sel and sel.lower() not in {game.lower(), mid_s.lower(), brand_lbl.lower()}:
        if sel.lower().startswith("placed") or "winner" in sel.lower():
            parts.append(sel)
        else:
            # Legacy single selection slot (own-casino style nat).
            parts.append(sel)
    if win:
        parts.append(f"Winner {win}" if not win.lower().startswith("winner") else win)
    if mid_s and mid_s not in ("0", "None"):
        parts.append(f"R.No : {mid_s}")
    # Brand only when we have no placed/winner detail (SoftAPI does not send them yet).
    if not placed and not win:
        brand_part = sel if sel.lower() == brand_lbl.lower() else brand_lbl
        if brand_part and brand_part.lower() not in {game.lower(), mid_s.lower()}:
            if brand_part not in parts:
                parts.append(brand_part)
    return " / ".join(parts)


def active_slot_provider_pids() -> list[int]:
    """SoftAPI pids that should appear on /slot-list (for UI ghost-brand scrub)."""
    ensure_cache()
    with _lock:
        providers = list(_cache.get("providers") or [])
    out: list[int] = []
    for p in providers:
        try:
            pid = int(p.get("pid") or 0)
        except (TypeError, ValueError):
            continue
        if pid and pid in _SLOT_LIST_BRAND_IDS:
            out.append(pid)
    return out


def providerlist_payload(*, surface: str = "slot") -> dict[str, Any]:
    """SPA /slot-list brand chips.

    ``surface``:
      - ``slot`` (default): only slot-list SoftAPI brands (hides Evolution/Ezugi/CreedRoomz)
      - ``all``: every activated SoftAPI brand
    """
    ensure_cache()
    with _lock:
        data = list(_cache["providers"])
    surf = str(surface or "slot").strip().lower()
    if surf in ("slot", "slots", "slot-list"):
        by_pid = {
            int(p.get("pid") or 0): p
            for p in data
            if int(p.get("pid") or 0) in _SLOT_LIST_BRAND_IDS
        }
        # Never return [] — cold/partial workers were blanking the whole /slot-list page.
        data = [
            dict(by_pid.get(int(row["pid"])) or row)
            for row in _SLOT_LIST_PROVIDER_FALLBACK
        ]
    elif surf in ("live", "cs", "live-casino"):
        live_ids = {int(b["brand_id"]) for b in _LIVE_CASINO_SOFTAPI_BRANDS}
        data = [p for p in data if int(p.get("pid") or 0) in live_ids]
    return {"success": True, "msg": "Success", "status": 200, "data": data}


def alllist_payload() -> dict[str, Any]:
    """
    /live-casino-list + casino alllist:
    keep own LC tabs; replace international CS with SoftAPI-activated live brands only.
    """
    ensure_cache()
    with _lock:
        active_pids = {int(p.get("pid") or 0) for p in (_cache.get("providers") or [])}
        by_brand = {k: list(v) for k, v in (_cache.get("by_brand") or {}).items()}

    rows: list[dict[str, Any]] = [dict(r) for r in _OWN_LC_ALLLIST]
    for brand in _LIVE_CASINO_SOFTAPI_BRANDS:
        bid = int(brand["brand_id"])
        if bid not in active_pids and bid not in by_brand:
            continue
        # Prefer brands that actually have live-style games when cache is warm.
        games = by_brand.get(bid) or []
        if games:
            live_n = sum(1 for g in games if _is_live_casino_category(str(g.get("category") or "")))
            if live_n <= 0 and bid not in (143, 58, 78, 140):
                continue
        rows.append(
            {
                "ctype": bid,  # SoftAPI brand_id — catlist/slotlist already keyed by this
                "sno": int(brand.get("sno") or 200),
                "cname": str(brand.get("cname") or f"Brand {bid}"),
                "type": "CS",
                "isown": False,
            }
        )
    return {"success": True, "msg": "Success", "status": 200, "data": rows}


def _softapi_live_brand_ids() -> set[int]:
    return {int(b["brand_id"]) for b in _LIVE_CASINO_SOFTAPI_BRANDS}


def is_softapi_live_ctype(ctype: Any) -> bool:
    """True when /live-casino-list CS ctype maps to a SoftAPI international brand."""
    try:
        raw = int(ctype)
    except (TypeError, ValueError):
        return False
    if raw in (4, 45, 52, 19):  # own LC — never SoftAPI tablist
        return False
    brand_id = _resolve_live_brand_id(raw)
    if brand_id in _softapi_live_brand_ids():
        return True
    # Also accept activated SoftAPI brands that appear on live alllist.
    ensure_cache()
    with _lock:
        active = {int(p.get("pid") or 0) for p in (_cache.get("providers") or [])}
        by_brand = set((_cache.get("by_brand") or {}).keys())
    return brand_id in active or brand_id in by_brand


def is_softapi_tablelist_gmid(gmid: Any) -> bool:
    """True when tablelist gmid is a SoftAPI category id (brand*1000+idx) or brand All Games.

    Do NOT remap legacy CS ctype (24→Creedroomz) here — that steals Our Casino tab
    gmid 24 (32 Cards → card32.jpg) and paints SoftAPI /bc/ thumbs as default.jpg.
    Live Casino tabs use SoftAPI ids (e.g. 143000), not legacy CS 24.
    """
    try:
        cid = int(gmid)
    except (TypeError, ValueError):
        return False
    ensure_cache()
    with _lock:
        cat_map = dict(_cache.get("cat_map") or {})
        by_brand = set((_cache.get("by_brand") or {}).keys())
    if cid in cat_map:
        return True
    # Exact SoftAPI brand id only (143/58/78/…) — never legacy CS remap.
    if cid in by_brand and cid in _softapi_live_brand_ids():
        return True
    maybe_brand = cid // 1000 if cid >= 1000 else 0
    return maybe_brand in by_brand and maybe_brand in _softapi_live_brand_ids()


def tablist_payload(ctype: Any) -> dict[str, Any]:
    """SPA /live-casino-list expects ``data.t1`` tabs (not a bare list)."""
    ensure_cache()
    try:
        brand_id = _resolve_live_brand_id(int(ctype))
    except (TypeError, ValueError):
        return {
            "success": True,
            "msg": "Success",
            "status": 200,
            "data": {"t1": []},
        }
    with _lock:
        providers = list(_cache.get("providers") or [])
    pname = next(
        (str(p.get("pname") or "") for p in providers if int(p.get("pid") or 0) == brand_id),
        "",
    )
    if not pname:
        for brand in _LIVE_CASINO_SOFTAPI_BRANDS:
            if int(brand["brand_id"]) == brand_id:
                pname = str(brand.get("cname") or f"Brand {brand_id}")
                break
        if not pname:
            pname = f"Brand {brand_id}"

    cats = catlist_payload(brand_id, surface="live").get("data") or []
    t1: list[dict[str, Any]] = []
    for i, tab in enumerate(cats):
        if not isinstance(tab, dict):
            continue
        try:
            cid = int(tab.get("cid") or 0)
        except (TypeError, ValueError):
            continue
        if not cid:
            continue
        cname = str(tab.get("cname") or "All Games")
        t1.append(
            {
                "gmid": cid,  # tablelist uses this SoftAPI cat_cid
                "gname": cname,
                "tabno": i + 1,
                "cname": pname,
                "gameid": 0,
            }
        )
    return {"success": True, "msg": "Success", "status": 200, "data": {"t1": t1}}


def _live_casino_spa_imgpath(img: str) -> str:
    """Live-casino CS SPA always builds ``/static/casino_icons`` + imgpath (no https branch).

    SoftAPI logos are absolute ``https://igamingapis.com/...`` / imagedelivery URLs.
    Passing them through produces ``/static/casino_iconshttps://...`` 404s. Rewrite to a
    relative proxy path under ``/static/casino_icons/softapi/...``.

    Empty logos become ``/default.jpg`` so the SPA never requests bare ``/static/casino_icons``.
    """
    img = str(img or "").strip()
    if not img:
        return "/default.jpg"
    low = img.lower()
    if low.startswith("https://") or low.startswith("http://"):
        try:
            parsed = urllib.parse.urlparse(img)
            host = (parsed.netloc or "").lower()
            path = (parsed.path or "").strip()
            if not path or path == "/":
                return "/default.jpg"
            if not path.startswith("/"):
                path = "/" + path
            # Keep host for non-igamingapis CDNs (imagedelivery, aesgamingasia, …)
            # so /static/casino_icons/softapi/<host>/<path> can be fetched correctly.
            if host and "igamingapis." not in host:
                return "/softapi/" + host + path
            return "/softapi" + path
        except Exception:
            return "/default.jpg"
    if img.startswith("/"):
        return img
    return "/" + img


def _load_live_casino_img_map() -> dict[str, str]:
    """Map SoftAPI ``brand_id:gmid`` → scrape-style relative ``imgpath`` (landscape)."""
    global _live_casino_img_map, _live_casino_img_map_mtime
    path = _LIVE_CASINO_IMG_MAP_FILE
    try:
        mtime = os.path.getmtime(path) if path and os.path.isfile(path) else 0.0
    except OSError:
        mtime = 0.0
    if _live_casino_img_map and mtime and mtime == _live_casino_img_map_mtime:
        return _live_casino_img_map
    out: dict[str, str] = {}
    if path and os.path.isfile(path):
        try:
            with open(path, encoding="utf-8") as fh:
                blob = json.load(fh)
            raw = blob.get("map") if isinstance(blob, dict) else None
            if isinstance(raw, dict):
                for k, v in raw.items():
                    if isinstance(v, dict):
                        img = str(v.get("imgpath") or "").strip()
                    else:
                        img = str(v or "").strip()
                    if not img:
                        continue
                    # Explicit defaults must not block softapi_live / SoftAPI logo fallback.
                    if img in ("/default.jpg", "default.jpg"):
                        continue
                    if not img.startswith("/"):
                        img = "/" + img
                    out[str(k)] = img
        except Exception:
            out = dict(_live_casino_img_map)
    _live_casino_img_map = out
    _live_casino_img_map_mtime = mtime
    return _live_casino_img_map


def _casino_icons_dirs() -> list[str]:
    env = (os.environ.get("CASINO_ICONS_DIR") or "").strip()
    here = os.path.dirname(os.path.abspath(__file__))
    roots = []
    if env:
        roots.append(env)
    roots.extend(
        [
            os.path.join(
                here, "..", "apps", "web", "public", "static", "casino_icons"
            ),
            os.path.join(
                here,
                "..",
                "apps",
                "web",
                "public",
                "scraped_site",
                "local",
                "static",
                "casino_icons",
            ),
            os.path.join(here, "static", "casino_icons"),
        ]
    )
    return roots


def _softapi_live_disk_imgpath(brand_id: int, gmid: Any) -> str:
    """Prefer on-disk ``/softapi_live/{brand}_{gmid}.jpg`` when scrape map misses.

    Brand 78 (Ezugi) softapi_live files historically stored wrong SoftAPI slot
    art (Night City / Gu Gu Gu) — never trust them.
    """
    try:
        bid = int(brand_id)
    except (TypeError, ValueError):
        return ""
    if bid == 78:
        return ""
    gid = str(gmid or "").strip()
    if not gid:
        return ""
    rel_name = f"{bid}_{gid}.jpg"
    for root in _casino_icons_dirs():
        path = os.path.join(root, "softapi_live", rel_name)
        try:
            if os.path.isfile(path) and os.path.getsize(path) > 40:
                return f"/softapi_live/{rel_name}"
        except OSError:
            continue
    return ""


def _live_casino_name_fallback(gname: str) -> str:
    """Ezugi scrape family thumb when SoftAPI has no logo / map miss."""
    n = re.sub(r"[^a-z0-9]+", " ", str(gname or "").lower()).strip()
    if not n:
        return ""
    if "blackjack" in n:
        return "/ezugi/blackjack/1.jpg"
    if "baccarat" in n:
        return "/ezugi/baccarat/108.jpg"
    if "claw" in n:
        return "/ezugi/roulette/611007.jpg"
    if "xoc" in n or "sic bo" in n or "sicbo" in n:
        return "/ezugi/other/224100.jpg"
    if "bingo" in n:
        return "/ezugi/other/224100.jpg"
    if "marble" in n:
        return "/ezugi/other/227100.jpg"
    if "streamer" in n:
        return "/ezugi/other/507000.jpg"
    if "flip" in n:
        return "/ezugi/roulette/541000.jpg"
    if "roulette" in n:
        return "/ezugi/roulette/611007.jpg"
    return ""


def _live_casino_mapped_imgpath(
    brand_id: Any, gmid: Any, fallback_img: str, gname: str = ""
) -> str:
    """Prefer scrape / softapi_live landscape thumbs on /live-casino-list only.

    Never fall back to SoftAPI CDN logos here — those are often wrong-provider
    slot art (Night City, Gu Gu Gu) and look worse than a family scrape thumb.
    """
    try:
        bid = int(brand_id)
    except (TypeError, ValueError):
        return _live_casino_spa_imgpath(fallback_img)
    live_ids = {int(b["brand_id"]) for b in _LIVE_CASINO_SOFTAPI_BRANDS}
    if bid not in live_ids:
        return _live_casino_spa_imgpath(fallback_img)
    key = f"{bid}:{gmid}"
    mapped = _load_live_casino_img_map().get(key) or _load_live_casino_img_map().get(
        f"{bid}:{str(gmid)}"
    )
    # Reject known-bad Ezugi softapi_live paths (wrong slot banners).
    if mapped and mapped.startswith("/softapi_live/78_"):
        mapped = ""
    if mapped and mapped not in ("/default.jpg", "default.jpg"):
        return mapped
    live_disk = _softapi_live_disk_imgpath(bid, gmid)
    if live_disk:
        return live_disk
    named = _live_casino_name_fallback(gname)
    if named:
        return named
    return "/default.jpg"


def tablelist_payload(gmid: Any) -> dict[str, Any]:
    """SPA /live-casino-list table grid — SoftAPI games as ``data.t1`` rows."""
    ensure_cache()
    try:
        cat_cid = int(gmid)
    except (TypeError, ValueError):
        return {
            "success": True,
            "msg": "Success",
            "status": 200,
            "data": {"t1": []},
        }

    with _lock:
        cat_map = dict(_cache.get("cat_map") or {})
        by_brand = {k: list(v) for k, v in (_cache.get("by_brand") or {}).items()}

    brand_id: Optional[int] = None
    category = ""
    if cat_cid in cat_map:
        brand_id, category = cat_map[cat_cid]
    else:
        maybe = _resolve_live_brand_id(cat_cid)
        if maybe in by_brand:
            brand_id, category = maybe, ""
        else:
            maybe_brand = cat_cid // 1000 if cat_cid >= 1000 else 0
            if maybe_brand in by_brand:
                brand_id, category = maybe_brand, ""

    if not brand_id:
        return {
            "success": True,
            "msg": "Success",
            "status": 200,
            "data": {"t1": []},
        }

    games = list(by_brand.get(int(brand_id)) or [])
    if category:
        want = category.lower()
        games = [g for g in games if str(g.get("category") or "").lower() == want]
    else:
        # Live casino "All Games": drop slot/flash/virtual rows (those belong on /slot-list).
        live_only = [
            g
            for g in games
            if not _is_slot_surface_category(str((g or {}).get("category") or ""))
        ]
        if live_only:
            games = live_only

    t1: list[dict[str, Any]] = []
    for g in games:
        if not isinstance(g, dict):
            continue
        t1.append(
            {
                "cid": g.get("cid") or _SOFTAPI_IMG_CID,
                "gid": g.get("gid") or 0,
                "gmid": g.get("gmid") or "",
                "gname": g.get("gname") or "",
                "gtid": 0,
                "imgpath": _live_casino_mapped_imgpath(
                    brand_id,
                    g.get("gmid") or "",
                    str(g.get("imgpath") or ""),
                    str(g.get("gname") or ""),
                ),
                "srno": g.get("srno") or 0,
                "tabno": 0,
                "isframe": 1,
                "tid": 0,
                "pid": g.get("pid") or brand_id,
            }
        )
    return {"success": True, "msg": "Success", "status": 200, "data": {"t1": t1}}


def unavailable_international_report() -> dict[str, Any]:
    """Operators: CS brands on old UI that SoftAPI account does not have."""
    ensure_cache()
    with _lock:
        active = {int(p.get("pid") or 0): str(p.get("pname") or "") for p in (_cache.get("providers") or [])}
    missing = [dict(x) for x in _SOFTAPI_UNAVAILABLE_CS]
    return {
        "softapi_active_brands": [
            {"brand_id": k, "name": v} for k, v in sorted(active.items())
        ],
        "live_casino_softapi_brands": list(_LIVE_CASINO_SOFTAPI_BRANDS),
        "not_on_softapi_account": missing,
        "ggr_wallet": fetch_ggr(),
    }


def catlist_payload(pid: Any, *, surface: str = "auto") -> dict[str, Any]:
    ensure_cache()
    try:
        brand_id = _resolve_live_brand_id(int(pid))
    except (TypeError, ValueError):
        return {"success": False, "msg": "Invalid provider", "status": 400, "data": []}
    with _lock:
        games = list(_cache["by_brand"].get(brand_id) or [])
        cat_map = dict(_cache["cat_map"])
    surf = str(surface or "auto").strip().lower()
    if surf in ("slot", "slots", "slot-list") or (
        surf == "auto" and brand_id in _SLOT_LIST_BRAND_IDS and brand_id == 140
    ):
        games = _slot_list_games(games, brand_id)
    tabs = [{"cid": _cat_cid(brand_id, 0), "cname": "All Games"}]
    # Preserve category order from cat_map keys for this brand
    items: list[tuple[int, str]] = []
    for cid, (bid, cname) in cat_map.items():
        if bid == brand_id and cname:
            if brand_id == 140 and surf in ("slot", "slots", "slot-list", "auto"):
                if not _is_slot_surface_category(cname):
                    continue
            items.append((cid, cname))
    items.sort(key=lambda x: x[0])
    for cid, cname in items:
        tabs.append({"cid": cid, "cname": cname})
    if not games:
        return {
            "success": True,
            "msg": "Success",
            "status": 200,
            "data": tabs if tabs else [{"cid": _cat_cid(brand_id, 0), "cname": "All Games"}],
        }
    return {"success": True, "msg": "Success", "status": 200, "data": tabs}


_AVIATOR_FALLBACK_GAMES: list[dict[str, Any]] = [
    {
        "cid": _SOFTAPI_IMG_CID,
        "pid": 57,
        "gid": 737,
        "gmid": "737",
        "gname": "Aviator",
        "imgpath": "https://imagedelivery.net/nVyft9zNw2I0pNVtrnC1zA/737/public",
        "category": "flash",
        "srno": 1,
        "type": "slot",
    },
    {
        "cid": _SOFTAPI_IMG_CID,
        "pid": 57,
        "gid": 1019,
        "gmid": "1019",
        "gname": "Balloon",
        "imgpath": "https://imagedelivery.net/nVyft9zNw2I0pNVtrnC1zA/1019/public",
        "category": "flash",
        "srno": 2,
        "type": "slot",
    },
    {
        "cid": _SOFTAPI_IMG_CID,
        "pid": 112,
        "gid": 139,
        "gmid": "139",
        "gname": "Chicken Road",
        "imgpath": "https://imagedelivery.net/nVyft9zNw2I0pNVtrnC1zA/139/public",
        "category": "flash",
        "srno": 3,
        "type": "slot",
    },
    {
        "cid": _SOFTAPI_IMG_CID,
        "pid": 49,
        "gid": 783,
        "gmid": "783",
        "gname": "Crash Bonus",
        "imgpath": "https://imagedelivery.net/nVyft9zNw2I0pNVtrnC1zA/783/public",
        "category": "flash",
        "srno": 4,
        "type": "slot",
    },
    {
        "cid": _SOFTAPI_IMG_CID,
        "pid": 49,
        "gid": 1081,
        "gmid": "1081",
        "gname": "Go Rush",
        "imgpath": "https://imagedelivery.net/nVyft9zNw2I0pNVtrnC1zA/1081/public",
        "category": "flash",
        "srno": 5,
        "type": "slot",
    },
    {
        "cid": _SOFTAPI_IMG_CID,
        "pid": 49,
        "gid": 1070,
        "gmid": "1070",
        "gname": "Limbo",
        "imgpath": "https://imagedelivery.net/nVyft9zNw2I0pNVtrnC1zA/1070/public",
        "category": "flash",
        "srno": 6,
        "type": "slot",
    },
    {
        "cid": _SOFTAPI_IMG_CID,
        "pid": 112,
        "gid": 10055,
        "gmid": "10055",
        "gname": "Crash",
        "imgpath": "https://imagedelivery.net/nVyft9zNw2I0pNVtrnC1zA/10055/public",
        "category": "crash game",
        "srno": 7,
        "type": "slot",
    },
]


def _seed_fallback_games() -> None:
    """Minimum launchable crash set when SoftAPI list API is unreachable."""
    with _lock:
        game_by_uid = dict(_cache.get("game_by_uid") or {})
        if game_by_uid:
            return
        for row in _AVIATOR_FALLBACK_GAMES:
            gmid = str(row.get("gmid") or "")
            if gmid:
                game_by_uid[gmid] = dict(row)
        _cache["game_by_uid"] = game_by_uid
        _cache["ts"] = time.time()
    print(f"[softapi] seeded {len(_AVIATOR_FALLBACK_GAMES)} fallback crash games", flush=True)
_GMID_ALIASES: dict[str, str] = {
    "1": "737",
    "aviator": "737",
    "261": "783",  # Crash Bonus (JILI)
    "224": "1081",  # Go Rush (JILI)
    "235": "1070",  # Limbo (JILI)
}

# Crash / instant titles for /aviator-list (exclude brands that fail launch, e.g. MAC 88).
_AVIATOR_CRASH_KEYS = (
    "aviator",
    "crash",
    "instant",
    "chicken",
    "jet",
    "balloon",
    "limbo",
    "rush",
    "aero",
    "blast",
    "cross",
    "touchdown",
    "fruit",
    "goal",
    "puck",
    "trader",
    "evolution",
    "fighter",
    "deal",
    "mars",
    "poki",
    "avia",
    "cricket",
    "mines",
    "plinko",
    "tower",
    "double",
)


def _resolve_gmid(gmid: str) -> str:
    raw = str(gmid or "").strip()
    if not raw:
        return ""
    return _GMID_ALIASES.get(raw, raw)


def _is_crash_style_game(row: dict[str, Any]) -> bool:
    blob = f"{row.get('gname') or ''} {row.get('category') or ''}".lower()
    return any(k in blob for k in _AVIATOR_CRASH_KEYS)


def _launch_user_message(msg: str, url: str = "") -> str:
    """Map SoftAPI launch errors to user-facing text (avoid mislabeling brand blocks as IP)."""
    low = str(msg or "").lower()
    low_url = str(url or "").lower()
    if "brand not allowed" in low or "provider not allowed" in low:
        return "This game provider is not enabled on your SoftAPI account."
    if "game not allowed" in low or "game is not allowed" in low:
        return "This game is not enabled on your SoftAPI account."
    if "not whitelisted" in low or ("whitelist" in low and "ip" in low):
        return f"SoftAPI server IP not whitelisted — contact SoftAPI support. ({msg})"
    if "ip" in low and ("not allowed" in low or "not whitelisted" in low or "blocked" in low):
        return f"SoftAPI IP not whitelisted: {msg}"
    if "authentication failed" in low or "authentication failed" in low_url:
        return "Game authentication failed — please log out and log in again."
    if "please login" in low_url:
        return "Please log in again to open this game."
    if "low ggr" in low or "ggr balance" in low:
        return "SoftAPI GGR balance low — top up SoftAPI wallet, then retry."
    if "user is locked" in low or "user locked" in low or "inactive account" in low:
        return "SoftAPI account/user locked — unlock in SoftAPI panel, then retry."
    return msg or "Launch failed"


def aviatorlist_payload() -> dict[str, Any]:
    """Crash / aviator games that SoftAPI can launch (for /aviator-list)."""
    ensure_cache()
    exclude_raw = (os.environ.get("SOFTAPI_AVIATOR_EXCLUDE_PIDS") or "140").strip()
    exclude_pids: set[int] = set()
    for part in exclude_raw.split(","):
        part = part.strip()
        if part.isdigit():
            exclude_pids.add(int(part))

    with _lock:
        rows = list((_cache.get("game_by_uid") or {}).values())

    picked: list[dict[str, Any]] = []
    seen_names: set[str] = set()
    for g in rows:
        pid = int(g.get("pid") or 0)
        if pid in exclude_pids:
            continue
        if not _is_crash_style_game(g):
            continue
        img = str(g.get("imgpath") or "").strip()
        if not img:
            continue
        name = str(g.get("gname") or "").strip()
        name_key = name.lower()
        if not name or name_key in seen_names:
            continue
        seen_names.add(name_key)
        picked.append(
            {
                "cid": g.get("cid") or _SOFTAPI_IMG_CID,
                "pid": pid,
                "gid": g.get("gid") or 0,
                "gmid": str(g.get("gmid") or ""),
                "imgpath": _live_casino_spa_imgpath(img),
                "gname": name,
                "srno": len(picked) + 1,
                "type": "slot",
            }
        )

    def _sort_key(row: dict[str, Any]) -> tuple[int, str]:
        name = str(row.get("gname") or "").lower()
        if name == "aviator":
            return (0, name)
        return (1, name)

    picked.sort(key=_sort_key)
    for i, row in enumerate(picked, start=1):
        row["srno"] = i
    if not picked:
        picked = []
        for g in _AVIATOR_FALLBACK_GAMES:
            row = dict(g)
            row["imgpath"] = _live_casino_spa_imgpath(str(row.get("imgpath") or ""))
            picked.append(row)
    return {"success": True, "msg": "Success", "status": 200, "data": picked}


def slotlist_payload(cid: Any) -> dict[str, Any]:
    ensure_cache()
    try:
        cat_cid = int(cid)
    except (TypeError, ValueError):
        return {"success": False, "msg": "Invalid category", "status": 400, "data": []}
    with _lock:
        cat_map = dict(_cache["cat_map"])
        by_brand = {k: list(v) for k, v in _cache["by_brand"].items()}

    brand_id: Optional[int] = None
    category = ""
    if cat_cid in cat_map:
        brand_id, category = cat_map[cat_cid]
    else:
        # SPA sometimes calls slotlist with provider pid / legacy CS ctype before tabs load
        maybe = _resolve_live_brand_id(cat_cid)
        if maybe in by_brand:
            brand_id, category = maybe, ""
        elif cat_cid in by_brand:
            brand_id, category = cat_cid, ""
        else:
            maybe_brand = cat_cid // 1000
            if maybe_brand in by_brand:
                brand_id, category = maybe_brand, ""
            else:
                return {"success": True, "msg": "Success", "status": 200, "data": []}

    games = by_brand.get(int(brand_id), [])
    if category:
        want = category.lower()
        games = [g for g in games if str(g.get("category") or "").lower() == want]
    else:
        # All Games on slot-list: for MAC 88 prefer non-live categories.
        games = _slot_list_games(games, int(brand_id))

    # Public row for SPA (drop internal keys).
    # Slot SPA cid==12 requires https:// imgpath to skip broken casino_icons concat.
    # Empty SoftAPI logos → borrow sibling title CDN thumb (…500 / SPEED / Jackpot).
    sibling_index = _slot_sibling_logo_index(games)
    out = []
    for g in games:
        out.append(
            {
                "cid": _SOFTAPI_IMG_CID,
                "pid": g["pid"],
                "gid": g["gid"],
                "gmid": g["gmid"],
                "imgpath": _slot_resolve_imgpath(g, sibling_index),
                "gname": g["gname"],
                "srno": g["srno"],
            }
        )
    return {"success": True, "msg": "Success", "status": 200, "data": out}


def is_softapi_launch(req: dict[str, Any]) -> bool:
    """True only when gmid resolves to a game in the SoftAPI cache."""
    if not configured():
        return False
    gmid = _resolve_gmid(str(req.get("gmid") or "").strip())
    if not gmid:
        return False
    ensure_cache()
    with _lock:
        return gmid in _cache["game_by_uid"]


def _user_available_balance(
    user_id: int, *, sync_header: bool = False
) -> tuple[float, float, float]:
    """Return (balance, exposure, available).

    When ``sync_header`` is True (SoftAPI launch), clamp to the same chip+P/L
    figure userdata shows as header Balance. Never sync on notify — SoftAPI may
    have locked local remainder to 0; chip sync would resurrect full bal.
    """
    from db import get_conn

    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            "SELECT balance, exposure, is_demo_user FROM users "
            "WHERE id = %s AND status = 'active'",
            (user_id,),
        )
        row = cur.fetchone()
        if not row:
            return 0.0, 0.0, 0.0
        if isinstance(row, dict):
            bal = float(row.get("balance") or 0)
            exp = float(row.get("exposure") or 0)
            is_demo = bool(row.get("is_demo_user"))
        else:
            bal = float(row[0] or 0)
            exp = float(row[1] or 0)
            is_demo = bool(row[2])
        if sync_header and not is_demo:
            try:
                from local_bets import _sync_leaf_wallet_chip_pl

                synced = _sync_leaf_wallet_chip_pl(cur, user_id)
                if synced is not None:
                    bal = float(synced)
                cur.execute("SELECT exposure FROM users WHERE id = %s", (user_id,))
                er = cur.fetchone()
                if er is not None:
                    exp = float(
                        er[0] if not isinstance(er, dict) else er.get("exposure") or 0
                    )
            except Exception as exc:
                print(f"[softapi] header sync user={user_id}: {exc}", flush=True)
    avail = max(0.0, round(bal - max(0.0, exp), 2))
    return round(float(bal), 2), float(exp), avail


def _set_user_balance(user_id: int, balance: float) -> None:
    from db import get_conn

    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            "UPDATE users SET balance = %s, updated_at = NOW() WHERE id = %s",
            (round(float(balance), 2), user_id),
        )


def _ensure_softapi_wallet_table(cur) -> None:
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS softapi_wallet_state (
          user_id BIGINT PRIMARY KEY,
          remainder NUMERIC(18,2) NOT NULL DEFAULT 0,
          last_credit NUMERIC(18,2) NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )


def _set_softapi_wallet_state(
    user_id: int, *, remainder: float, last_credit: float
) -> None:
    from db import get_conn

    with get_conn() as conn:
        cur = conn.cursor()
        _ensure_softapi_wallet_table(cur)
        cur.execute(
            """
            INSERT INTO softapi_wallet_state (user_id, remainder, last_credit, updated_at)
            VALUES (%s, %s, %s, NOW())
            ON CONFLICT (user_id) DO UPDATE SET
              remainder = EXCLUDED.remainder,
              last_credit = EXCLUDED.last_credit,
              updated_at = NOW()
            """,
            (int(user_id), round(float(remainder), 2), round(float(last_credit), 2)),
        )


def _get_softapi_wallet_state(user_id: int) -> tuple[float, float] | None:
    from db import get_conn

    with get_conn() as conn:
        cur = conn.cursor()
        try:
            _ensure_softapi_wallet_table(cur)
            cur.execute(
                """
                SELECT remainder, last_credit FROM softapi_wallet_state
                WHERE user_id = %s
                """,
                (int(user_id),),
            )
            row = cur.fetchone()
        except Exception:
            return None
    if not row:
        return None
    if isinstance(row, dict):
        return float(row.get("remainder") or 0), float(row.get("last_credit") or 0)
    return float(row[0] or 0), float(row[1] or 0)


def clear_softapi_wallet_state(user_id: int) -> None:
    """Drop SoftAPI session hold after EXIT — chip+TP P/L becomes source of truth."""
    from db import get_conn

    with get_conn() as conn:
        cur = conn.cursor()
        try:
            cur.execute(
                "DELETE FROM softapi_wallet_state WHERE user_id = %s",
                (int(user_id),),
            )
        except Exception as exc:
            print(f"[softapi] clear wallet state user={user_id}: {exc}", flush=True)


def fold_softapi_session(user_id: int) -> float | None:
    """EXIT / session-end: lock users.balance to rem+credit, then clear SoftAPI hold.

    Returns the folded balance (or None if no SoftAPI session / error).
    Must run before chip-sync reads an empty softapi_wallet_state mid-play.
    """
    uid = int(user_id)
    state = _get_softapi_wallet_state(uid)
    if not state:
        return None
    rem, credit = float(state[0]), float(state[1])
    folded = round(rem + credit, 2)
    try:
        # Admin/user chip on users.balance must not be wiped by a stale SoftAPI hold
        # (e.g. last_credit 31.92 after wallet was credited to 10900).
        from db import get_conn

        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT balance FROM users WHERE id = %s",
                (uid,),
            )
            row = cur.fetchone()
        site = 0.0
        if row:
            site = float(
                row["balance"] if isinstance(row, dict) else row[0] or 0
            )
        if site > folded + 0.009:
            folded = round(site, 2)
        _set_user_balance(uid, folded)
        clear_softapi_wallet_state(uid)
        print(
            f"[softapi] session fold user={uid} rem={rem} credit={credit} bal={folded}",
            flush=True,
        )
        return folded
    except Exception as exc:
        print(f"[softapi] session fold user={uid}: {exc}", flush=True)
        return None


def _cap_launch_to_ggr_enabled() -> bool:
    """When SoftAPI operator GGR < player header bal, cap launch credit to GGR.

    Default OFF — player launch credit is users.balance from our DB.
    Set SOFTAPI_CAP_LAUNCH_TO_GGR=1 to cap to operator GGR (old behaviour).
    """
    raw = (os.environ.get("SOFTAPI_CAP_LAUNCH_TO_GGR") or "0").strip().lower()
    return raw not in ("0", "false", "no", "off")


def _lookup_user_id_by_uname(uname: str) -> int:
    """Resolve site login name → users.id for SoftAPI notify member_account."""
    name = str(uname or "").strip()
    if not name:
        return 0
    from db import get_conn

    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT id FROM users
            WHERE lower(uname) = lower(%s) AND status = 'active'
            ORDER BY id ASC
            LIMIT 1
            """,
            (name,),
        )
        row = cur.fetchone()
    if not row:
        return 0
    try:
        return int(row[0] if not isinstance(row, dict) else row.get("id") or 0)
    except (TypeError, ValueError):
        return 0


def _resolve_softapi_member_user_id(member: Any) -> int:
    """Notify member_account may be numeric id (legacy) or site uname (Client ID)."""
    raw = str(member or "").strip()
    if not raw:
        return 0
    try:
        uid = int(raw)
        if uid > 0:
            return uid
    except (TypeError, ValueError):
        pass
    return _lookup_user_id_by_uname(raw)


def _softapi_member_account(user_id: int, uname: str | None = None) -> str:
    """SoftAPI requires positive integer player id (digits only).

    Site login uname cannot be sent as user_id — SoftAPI rejects letters.
    Display of login name is handled in our slot chrome (EXIT header), not SoftAPI.
    """
    _ = uname
    return str(int(user_id))


def launch_payload(
    *,
    user_id: int,
    req: dict[str, Any],
    return_url: str,
    callback_url: str,
    uname: str | None = None,
) -> dict[str, Any]:
    ensure_cache()
    gmid = _resolve_gmid(str(req.get("gmid") or "").strip())
    if not gmid:
        return {"success": False, "msg": "Invalid game", "status": 400, "data": None}
    with _lock:
        game = dict(_cache["game_by_uid"].get(gmid) or {})
    if not game:
        return {
            "success": False,
            "msg": "This game is not available. Refresh the crash list and try again.",
            "status": 400,
            "data": None,
        }

    bal, exp, avail = _user_available_balance(user_id, sync_header=True)
    # Same figure as site header Balance (Exp stays separate on our UI).
    header_bal = max(0.0, round(float(bal), 2))
    launch_bal = header_bal

    # Player credit = users.balance from our DB. Do not cap to SoftAPI GGR
    # (that left Aviator at ~31 while header/wallet was 10900).

    if header_bal <= 0:
        launch_bal = 0.0

    # SoftAPI API: user_id MUST be a positive integer (digits only).
    try:
        prior = _get_softapi_wallet_state(int(user_id))
        if prior is not None:
            folded = fold_softapi_session(int(user_id))
            if folded is not None:
                header_bal = max(0.0, round(float(folded), 2))
                launch_bal = header_bal
                bal, exp, avail = _user_available_balance(
                    user_id, sync_header=True
                )
                header_bal = max(0.0, round(float(bal), 2))
                launch_bal = header_bal
                print(
                    f"[softapi] pre-launch fold user={user_id} bal={header_bal}",
                    flush=True,
                )
    except Exception as exc:
        print(f"[softapi] pre-launch fold user={user_id}: {exc}", flush=True)

    launch_bal = header_bal

    # SoftAPI API: user_id MUST be a positive integer (digits only).
    member = _softapi_member_account(int(user_id), uname)
    plain = {
        "user_id": int(member),
        "balance": launch_bal,
        "game_uid": str(game["gmid"]),
        "token": SOFTAPI_TOKEN,
        "timestamp": int(round(time.time() * 1000)),
        "return": return_url,
        "callback": callback_url,
        "currency_code": SOFTAPI_CURRENCY,
        "language": SOFTAPI_LANGUAGE,
    }
    try:
        enc = softapi_encrypt(plain)
        res = _http_post_launch({"token": SOFTAPI_TOKEN, "payload": enc})
    except Exception as exc:
        msg = str(exc)
        return {
            "success": False,
            "msg": _launch_user_message(msg),
            "status": 400,
            "data": None,
        }

    code = int(res.get("code", -1))
    msg = str(res.get("msg") or "Launch failed")
    url = ((res.get("data") or {}) if isinstance(res.get("data"), dict) else {}).get("url")
    url_s = str(url or "").strip()
    # SoftAPI sometimes returns an error-page URL with code!=0 (IP / auth fail).
    low_msg = msg.lower()
    low_url = url_s.lower()
    if code != 0 or (
        url_s
        and (
            "authentication failed" in low_url
            or "please login" in low_url
            or "not whitelisted" in low_msg
            or "low+ggr" in low_url
            or "low ggr" in low_url
            or "low ggr" in low_msg
        )
    ):
        print(f"[softapi] launch blocked: {msg} url={url_s[:120]}", flush=True)
        return {
            "success": False,
            "msg": _launch_user_message(msg, url_s),
            "status": 400,
            "data": None,
        }

    if not url_s:
        return {"success": False, "msg": msg or "No game URL", "status": 400, "data": None}

    # SoftAPI holds launch_bal; keep header = remainder + SoftAPI wallet (credit).
    # When GGR-capped, remainder keeps the unsynced header slice on-site.
    try:
        remainder = max(0.0, round(float(header_bal) - float(launch_bal), 2))
        _set_softapi_wallet_state(
            user_id, remainder=remainder, last_credit=float(launch_bal)
        )
        _set_user_balance(user_id, round(remainder + float(launch_bal), 2))
    except Exception as exc:
        print(f"[softapi] balance lock user={user_id}: {exc}", flush=True)

    # SPA expects data = URL string for slot launch
    return {"success": True, "msg": "Success", "status": 200, "data": url_s}


def handle_notify(body: dict[str, Any]) -> tuple[str, int]:
    """Process SoftAPI settle notify. Returns (body, http_status)."""
    if not isinstance(body, dict):
        return "OK", 200
    data = body
    if body.get("payload") and not body.get("serial_number"):
        try:
            data = softapi_decrypt(str(body["payload"]))
            if not isinstance(data, dict):
                return "OK", 200
        except Exception as exc:
            print(f"[softapi] notify decrypt failed: {exc}", flush=True)
            return "OK", 200

    serial = str(data.get("serial_number") or "").strip()
    if serial:
        with _seen_serials_lock:
            if serial in _seen_serials:
                return "OK", 200
            _seen_serials.add(serial)
            if len(_seen_serials) > 20000:
                # drop arbitrary half
                for _ in range(10000):
                    _seen_serials.pop()

    try:
        user_id = _resolve_softapi_member_user_id(
            data.get("member_account") or data.get("user_id")
        )
    except (TypeError, ValueError):
        user_id = 0
    if not user_id:
        print(
            f"[softapi] notify unknown member={data.get('member_account')!r}",
            flush=True,
        )
        return "OK", 200

    try:
        credit = float(data.get("credit_amount"))
    except (TypeError, ValueError):
        return "OK", 200

    try:
        # credit_amount = SoftAPI wallet AFTER this bet/win (absolute), not a delta.
        state = _get_softapi_wallet_state(user_id)
        rem = float(state[0]) if state else 0.0
        _set_softapi_wallet_state(user_id, remainder=rem, last_credit=float(credit))
        _set_user_balance(user_id, round(rem + float(credit), 2))
        print(
            f"[softapi] notify bal user={user_id} rem={rem} credit={credit} "
            f"bet={data.get('bet_amount')} win={data.get('win_amount')}",
            flush=True,
        )
    except Exception as exc:
        print(f"[softapi] notify balance user={user_id}: {exc}", flush=True)

    # Optional: record third-party bet row for statements (best-effort)
    try:
        _record_tp_bet(user_id, data)
    except Exception as exc:
        print(f"[softapi] notify tp bet: {exc}", flush=True)

    return "OK", 200


def _lookup_brand_id_for_gmid(gmid: str) -> int:
    uid = str(gmid or "").strip()
    if not uid:
        return 0
    with _lock:
        row = (_cache.get("game_by_uid") or {}).get(uid)
    if isinstance(row, dict):
        try:
            return int(row.get("pid") or 0)
        except (TypeError, ValueError):
            return 0
    return 0


def _record_tp_bet(user_id: int, data: dict[str, Any]) -> None:
    from db import get_conn

    bet_id = str(data.get("serial_number") or data.get("game_round") or "").strip()
    if not bet_id:
        return
    gmid = str(data.get("game_uid") or data.get("game_id") or "")
    mid = str(data.get("game_round") or "").strip()
    game_name = str(data.get("game_name") or gmid or "SoftAPI").strip()
    try:
        brand_id = int(data.get("brand_id") or data.get("pid") or 0)
    except (TypeError, ValueError):
        brand_id = 0
    if not brand_id:
        try:
            brand_id = int(data.get("game_id") or 0)  # rarely brand; ignore if huge
            if brand_id > 1000:
                brand_id = 0
        except (TypeError, ValueError):
            brand_id = 0
    if not brand_id:
        brand_id = _lookup_brand_id_for_gmid(gmid)
    provider_code = provider_code_for_brand(brand_id) if brand_id else "softapi"
    try:
        stake = float(data.get("bet_amount") or 0)
    except (TypeError, ValueError):
        stake = 0.0
    try:
        win = float(data.get("win_amount") or 0)
    except (TypeError, ValueError):
        win = 0.0
    # SoftAPI often sends a zero stake/win ack after the real bet — skip empty rows.
    if abs(stake) < 0.0001 and abs(win) < 0.0001:
        return
    profit = round(win - stake, 2)
    if profit > 0:
        status = "won"
    elif profit < 0:
        status = "lost"
    else:
        status = "won" if win > 0 or stake == 0 else "lost"
    placed_on, winner = softapi_play_selection_fields(data)
    rem = softapi_statement_rem(
        brand_id=brand_id,
        game_name=game_name,
        mid=mid or bet_id,
        placed_on=placed_on,
        winner=winner,
    )
    payload = dict(data)
    payload["_softapi_brand_id"] = brand_id
    payload["_softapi_rem"] = rem
    if placed_on:
        payload["_softapi_placed_on"] = placed_on
    if winner:
        payload["_softapi_winner"] = winner
    # One-shot visibility when SoftAPI starts sending selection keys.
    if placed_on or winner:
        print(
            f"[softapi] rem selection user={user_id} mid={mid} "
            f"placed={placed_on!r} winner={winner!r}",
            flush=True,
        )
    else:
        extra_keys = sorted(
            k
            for k in data.keys()
            if k
            not in {
                "game_id",
                "game_uid",
                "game_name",
                "timestamp",
                "bet_amount",
                "game_round",
                "win_amount",
                "credit_amount",
                "serial_number",
                "member_account",
                "brand_id",
                "pid",
                "user_id",
                "payload",
            }
        )
        if extra_keys:
            print(
                f"[softapi] notify extra keys mid={mid}: {extra_keys}",
                flush=True,
            )
    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            """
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
              mid TEXT,
              placed_at TIMESTAMPTZ DEFAULT NOW(),
              settled_at TIMESTAMPTZ
            )
            """
        )
        # Prod table was created with mid BIGINT — SoftAPI round ids overflow it.
        try:
            cur.execute(
                """
                ALTER TABLE third_party_casino_bets
                  ALTER COLUMN mid TYPE TEXT USING mid::text
                """
            )
        except Exception:
            pass
        try:
            cur.execute(
                """
                ALTER TABLE third_party_casino_bets
                  ALTER COLUMN gmid TYPE TEXT USING gmid::text
                """
            )
        except Exception:
            pass
        try:
            cur.execute(
                """
                ALTER TABLE third_party_casino_bets
                  ALTER COLUMN game_name TYPE TEXT
                """
            )
        except Exception:
            pass
        cur.execute(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS ux_tp_casino_user_provider_ext
            ON third_party_casino_bets (user_id, provider_code, external_bet_id)
            """
        )
        cur.execute(
            """
            INSERT INTO third_party_casino_bets (
              user_id, provider_code, external_bet_id, game_name, stake, profit,
              status, bet_json, gmid, mid, settled_at
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, NOW())
            ON CONFLICT (user_id, provider_code, external_bet_id) DO NOTHING
            """,
            (
                user_id,
                provider_code,
                bet_id,
                rem,
                stake,
                profit,
                status,
                json.dumps(payload, ensure_ascii=False),
                gmid,
                mid or None,
            ),
        )


def whitelist_status() -> dict[str, Any]:
    """Providers activated on SoftAPI account (for operator report)."""
    ensure_cache()
    with _lock:
        providers = list(_cache["providers"])
        counts = {pid: len(games) for pid, games in _cache["by_brand"].items()}
    rows = []
    for p in providers:
        pid = int(p["pid"])
        rows.append({"pid": pid, "pname": p["pname"], "games": counts.get(pid, 0)})
    return {
        "configured": configured(),
        "token_set": bool(SOFTAPI_TOKEN),
        "secret_len": len(SOFTAPI_SECRET),
        "providers": rows,
        "total_games": sum(counts.values()),
        "ggr": None,
    }


def fetch_ggr() -> Any:
    try:
        res = _http_get("/ggr-balance")
        if int(res.get("code", -1)) == 0:
            return (res.get("data") or {}).get("wallet")
    except Exception as exc:
        print(f"[softapi] ggr: {exc}", flush=True)
    return None
