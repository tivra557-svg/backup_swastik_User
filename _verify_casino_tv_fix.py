#!/usr/bin/env python3
import urllib.request, re

def check(url, label):
    req = urllib.request.Request(url, headers={"Host": "winjet247.com"})
    raw = urllib.request.urlopen(req, timeout=25).read().decode("utf-8", "ignore")
    print("====", label, "len", len(raw))
    srcs = re.findall(r'src=["\']([^"\']+)["\']', raw, re.I)
    print("srcs:", srcs[:8])
    print("cf", raw.lower().count("cdn-cgi"), "rocket", "rocket-loader" in raw)
    print("setup", "nano-player-setup-fix" in raw)
    print("F=", (re.search(r'F="([^"]+)"', raw) or re.search(r"F='([^']+)'", raw)))
    print("static vp", "/static/videoplayer/" in raw)
    print("unavailable", "TV unavailable" in raw)

check("http://127.0.0.1:4960/newmediaplayer/teen20", "local")
# warm videoplayer asset
for path in (
    "/static/videoplayer/nplayer/js/newplayer.min.js",
    "https://winjet247.com/static/videoplayer/nplayer/js/newplayer.min.js",
):
    try:
        if path.startswith("http"):
            r = urllib.request.urlopen(path, timeout=20)
        else:
            r = urllib.request.urlopen("http://127.0.0.1:4960" + path, timeout=20)
        print(path, "->", r.status, "bytes", len(r.read()))
    except Exception as e:
        print(path, "FAIL", e)
