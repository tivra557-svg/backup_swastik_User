#!/usr/bin/env python3
"""Compare raw 8887 vs 8877 vs MERN for game header fields."""
import json, subprocess, urllib.request, re

def enc_payload(obj):
    return subprocess.check_output(
        ["node","--input-type=module","-e",
         "import { encryptPayload } from './src/utils/crypto.js';"
         f"console.log(encryptPayload({json.dumps(obj)}));"],
        cwd="/home/ubuntu/winjet-mern/apps/api", text=True).strip()

def dec(data):
    return json.loads(subprocess.check_output(
        ["node","--input-type=module","-e",
         "import { decryptPayload } from './src/utils/crypto.js';"
         "console.log(JSON.stringify(decryptPayload(process.argv[1])));",
         data],
        cwd="/home/ubuntu/winjet-mern/apps/api", text=True))

def post(url, obj):
    body = json.dumps({"data": enc_payload(obj)}).encode()
    req = urllib.request.Request(url, data=body, method="POST",
        headers={"Content-Type":"application/json"})
    try:
        raw = urllib.request.urlopen(req, timeout=15).read()
    except Exception as e:
        return {"_err": str(e)}
    j = json.loads(raw)
    if isinstance(j.get("data"), str):
        try:
            return dec(j["data"])
        except Exception as e:
            return {"_dec_err": str(e), "_raw_len": len(j["data"])}
    return j

obj = {"etid": 4, "gmid": "662408682"}
for base in ("http://127.0.0.1:8887", "http://127.0.0.1:8877", "http://127.0.0.1:4960"):
    for name in ("gamedetailPrivate", "gamedataPrivate"):
        url = f"{base}/api/front/{name}?etid=4&gmid=662408682"
        if base.endswith("4960"):
            # mern accepts plain too
            req = urllib.request.Request(url, data=b"{}", method="POST",
                headers={"Content-Type":"application/json"})
            j = json.loads(urllib.request.urlopen(req, timeout=15).read())
            inner = dec(j["data"]) if isinstance(j.get("data"), str) else j
        else:
            inner = post(url, obj)
        if "_err" in inner or "_dec_err" in inner:
            print(base, name, inner)
            continue
        data = inner.get("data")
        print(base, name, "type", type(data).__name__,
              "len", len(data) if isinstance(data, list) else "-")
        if isinstance(data, list) and data:
            row0 = data[0] if isinstance(data[0], dict) else {}
            print("  row0 keys sample:", sorted(row0.keys())[:25])
            print("  tv/gtv/scard/ename:",
                  {k: row0.get(k) for k in ("tv","gtv","scard","ename","iplay","iscc","oldgmid")})
        elif isinstance(data, dict):
            print("  dict keys", list(data.keys())[:20])
            print("  tv/gtv", data.get("tv"), data.get("gtv"))
