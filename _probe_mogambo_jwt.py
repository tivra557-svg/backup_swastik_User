#!/usr/bin/env python3
"""Extract JWT domain + asset deps from mogambo player; test nano-ws path."""
import urllib.request, re, json, base64, ssl

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent":"tv-probe/1","Host":"winjet247.com"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8","ignore"), dict(r.headers)

html, hdr = get("http://127.0.0.1:4960/newmediaplayer/mogambo")
print("bytes", len(html), "x-casino-tv", hdr.get("X-Casino-Tv") or hdr.get("x-casino-tv"))
print("F spoof", re.search(r'F="([^"]+)"', html).group(1) if re.search(r'F="([^"]+)"', html) else None)

# find jwtoken= in html (maybe escaped)
jwts = re.findall(r'eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}', html)
print("jwt count plain", len(jwts))
for j in jwts[:5]:
    try:
        p=j.split(".")[1]; pad="="*(-len(p)%4)
        c=json.loads(base64.urlsafe_b64decode(p+pad))
        print("JWT", {k:c.get(k) for k in ("domain","aud","ip","exp","iat")})
    except Exception as e:
        print("jwt fail", e)

# unicode / hex escaped eyJ
for m in re.finditer(r'\\u0065\\u0079\\u004a|eyJ', html):
    pass
# search domain strings
for d in ("allpanelexch9.co","stoneexch99.com","allpanalexch9.co","winjet247.com","kamalo"):
    print(d, html.count(d))

# asset refs beyond newplayer
refs = set(re.findall(r'["\'](/static/videoplayer/[^"\']+)["\']', html))
refs |= set(re.findall(r'["\'](https?://[^"\']*videoplayer[^"\']+)["\']', html))
print("videoplayer refs", list(refs)[:20])

# check newplayer + common sibling assets
for path in (
    "/static/videoplayer/nplayer/js/newplayer.min.js",
    "/static/videoplayer/nplayer/css/nanoplayer.min.css",
    "/static/videoplayer/nplayer/js/nanoplayer.min.js",
    "/static/videoplayer/js/newplayer.min.js",
):
    try:
        req = urllib.request.Request("http://127.0.0.1:4960"+path, headers={"Host":"winjet247.com"})
        with urllib.request.urlopen(req, timeout=15) as r:
            b=r.read()
            print(path, "->", r.status, len(b), b[:40])
    except Exception as e:
        print(path, "FAIL", e)

# raw 8888 without sanitize — find jwt via token
import subprocess, os
os.chdir("/home/ubuntu/winjet-mern/apps/api")
tok = subprocess.check_output([
  "node","--input-type=module","-e",
  "import {encryptPayload,decryptPayload} from './src/utils/crypto.js';"
  "const r=await fetch('http://127.0.0.1:4960/api/front/casino/launchother?gtype=mogambo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:encryptPayload({gtype:'mogambo',id:'tv'})})});"
  "const j=await r.json(); const i=typeof j.data==='string'?decryptPayload(j.data):j; console.log(i?.data?.token||'');"
], text=True).strip()
print("token", tok[:40], "len", len(tok))
raw = urllib.request.urlopen(f"http://127.0.0.1:8888/newmediaplayer/mogambo/{tok}", timeout=20).read().decode("utf-8","ignore")
print("raw8888 bytes", len(raw))
jwts2 = re.findall(r'eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}', raw)
print("raw jwt count", len(jwts2))
for j in jwts2[:5]:
    try:
        p=j.split(".")[1]; pad="="*(-len(p)%4)
        c=json.loads(base64.urlsafe_b64decode(p+pad))
        print("raw JWT", {k:c.get(k) for k in ("domain","aud","ip","exp")})
    except Exception as e:
        print("fail", e)
for d in ("allpanelexch9.co","stoneexch99.com","allpanalexch9.co"):
    print("raw", d, raw.count(d))
# script srcs raw
print("raw srcs", re.findall(r'src=["\']([^"\']+)["\']', raw, re.I)[:10])
