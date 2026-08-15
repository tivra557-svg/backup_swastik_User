#!/usr/bin/env python3
import urllib.request, re, os, json, base64

html = urllib.request.urlopen(
    "http://127.0.0.1:4960/newmediaplayer/teen20", timeout=25
).read().decode("utf-8", "ignore")
print("len", len(html))
srcs = re.findall(r'src=["\']([^"\']+)["\']', html, re.I)
print("srcs:")
for s in srcs[:40]:
    print(" ", s[:180])
print("ecoassets:")
for s in set(re.findall(r'https?://[^"\']*ecoassets[^"\']*', html)):
    print(" ", s[:200])
print("cf", html.lower().count("cdn-cgi"), html.lower().count("__cf$cv$params"), html.lower().count("rocket-loader"))
print("setup", "nano-player-setup-fix" in html)
print("permissions-policy meta", "Permissions-Policy" in html)

# try find jwt in obfuscated strings
for m in re.finditer(r'eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}', html):
    j = m.group(0)
    try:
        payload = j.split(".")[1]
        pad = "=" * (-len(payload) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload + pad))
        print("JWT claims", {k: claims.get(k) for k in ("domain", "aud", "ip", "exp")})
    except Exception as e:
        print("jwt parse fail", e)

# also search unicode-escaped
for m in re.finditer(r'domain["\\\'\s:=]+([a-z0-9.-]+\.[a-z]{2,})', html, re.I):
    print("domain hint", m.group(1))

pub = "/home/ubuntu/winjet-mern/apps/web/public"
for rel in (
    "static/videoplayer/newplayer.min.js",
    "static/videoplayer/js/newplayer.min.js",
    "scraped_site/local/static/videoplayer",
):
    p = os.path.join(pub, rel)
    print(rel, "exists", os.path.exists(p), "isdir", os.path.isdir(p) if os.path.exists(p) else False)

# list videoplayer if any
import subprocess
subprocess.call("find %s -iname '*newplayer*' 2>/dev/null | head" % pub, shell=True)
subprocess.call("ls %s/static/videoplayer 2>/dev/null | head" % pub, shell=True)
