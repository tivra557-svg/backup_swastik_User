#!/usr/bin/env python3
"""Compare raw 8888 HTML vs sanitized 1ex99 for teen20."""
import urllib.request, re, json, base64

def fetch(url):
    return urllib.request.urlopen(url, timeout=25).read().decode("utf-8", "ignore")

raw = fetch("http://127.0.0.1:8888/newmediaplayer/teen20/live") if False else None
# get token then raw
import subprocess, os
os.chdir("/home/ubuntu/winjet-mern/apps/api")
tok = subprocess.check_output(
    [
        "node",
        "--input-type=module",
        "-e",
        "import {encryptPayload,decryptPayload} from './src/utils/crypto.js';"
        "const r=await fetch('http://127.0.0.1:4960/api/front/casino/launchother?gtype=teen20',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:encryptPayload({gtype:'teen20',id:'tv'})})});"
        "const j=await r.json(); const i=typeof j.data==='string'?decryptPayload(j.data):j;"
        "console.log(i?.data?.token||'');",
    ],
    text=True,
).strip()
print("token", tok[:20], "len", len(tok))
raw = fetch(f"http://127.0.0.1:8888/newmediaplayer/teen20/{tok}")
print("raw len", len(raw))
print("cf", raw.lower().count("cdn-cgi"), "rocket", "rocket-loader" in raw)
print("srcs", re.findall(r'src=["\']([^"\']+)["\']', raw, re.I)[:10])
for m in re.finditer(r"eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}", raw):
    j = m.group(0)
    try:
        p = j.split(".")[1]
        pad = "=" * (-len(p) % 4)
        c = json.loads(base64.urlsafe_b64decode(p + pad))
        print("JWT", {k: c.get(k) for k in ("domain", "aud", "ip", "exp")})
    except Exception as e:
        print("jwt fail", e)
# search domain string literally
for d in ("allpanelexch9.co", "stoneexch99.com", "allpanalexch9.co", "winjet247.com"):
    print(d, raw.count(d))
