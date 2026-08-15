#!/usr/bin/env python3
"""Check mogambo gtype alias + launchother + iframe path on both sides."""
import urllib.request, json, subprocess, os, re

os.chdir("/home/ubuntu/winjet-mern/apps/api")

def enc(obj):
    return subprocess.check_output([
        "node","--input-type=module","-e",
        "import {encryptPayload} from './src/utils/crypto.js';"
        f"console.log(encryptPayload({json.dumps(obj)}));"
    ], text=True).strip()

def dec(data):
    return json.loads(subprocess.check_output([
        "node","--input-type=module","-e",
        "import {decryptPayload} from './src/utils/crypto.js';"
        "console.log(JSON.stringify(decryptPayload(process.argv[1])));",
        data
    ], text=True))

def post(url, obj):
    body = json.dumps({"data": enc(obj)}).encode()
    req = urllib.request.Request(url, data=body, method="POST",
        headers={"Content-Type":"application/json"})
    raw = json.loads(urllib.request.urlopen(req, timeout=20).read())
    return dec(raw["data"]) if isinstance(raw.get("data"), str) else raw

for g in ("mogambo", "teen20"):
    inner = post(f"http://127.0.0.1:4960/api/front/casino/launchother?gtype={g}", {"gtype":g,"id":"tv"})
    tok = (inner.get("data") or {}).get("token") if isinstance(inner.get("data"), dict) else None
    print("launchother", g, "status", inner.get("status"), "tok", (tok or "")[:36], "len", len(tok or ""))

# video-stream
for g in ("mogambo",):
    req = urllib.request.Request(f"http://127.0.0.1:4960/api/front/casino/video-stream?gtype={g}")
    raw = json.loads(urllib.request.urlopen(req, timeout=20).read())
    inner = dec(raw["data"]) if isinstance(raw.get("data"), str) else raw
    print("video-stream", g, inner)

# check 8893 accepts websocket upgrade briefly via curl headers
import http.client
conn = http.client.HTTPConnection("127.0.0.1", 8893, timeout=5)
conn.request("GET", "/stream?target=dGVzdA", headers={
    "Connection":"Upgrade","Upgrade":"websocket",
    "Sec-WebSocket-Version":"13","Sec-WebSocket-Key":"dGhlIHNhbXBsZSBub25jZQ==",
})
try:
    r = conn.getresponse()
    print("8893 upgrade", r.status, r.getheaders()[:6])
    print(r.read()[:200])
except Exception as e:
    print("8893", e)
