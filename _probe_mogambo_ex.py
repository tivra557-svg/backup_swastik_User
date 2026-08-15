#!/usr/bin/env python3
import urllib.request, re
def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent":"tv-probe/1","Host":"1ex99.live"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.status, r.read()
def summarize(label, status, body):
    html = body.decode("utf-8","ignore")
    print("====", label, "status", status, "bytes", len(body))
    print("srcs", re.findall(r'src=["\']([^"\']+)["\']', html, re.I)[:8])
    print("cf", html.lower().count("cdn-cgi"), "setup", "nano-player-setup-fix" in html)
    print("F", re.search(r"F=['\"]([^'\"]+)['\"]", html))
    print("nano-ws", "/nano-ws" in html)
    print("head", html[:160].replace("\n"," "))
for g in ("mogambo","teen20"):
    try:
        st,b = fetch(f"http://127.0.0.1:8902/newmediaplayer/{g}")
        summarize(f"1ex99 local {g}", st, b)
    except Exception as e:
        print("1ex99", g, "ERR", e)
    try:
        req = urllib.request.Request(f"https://1ex99.live/newmediaplayer/{g}", headers={"User-Agent":"tv-probe/1"})
        with urllib.request.urlopen(req, timeout=25) as r:
            summarize(f"1ex99 pub {g}", r.status, r.read())
    except Exception as e:
        print("1ex99 pub", g, "ERR", e)
