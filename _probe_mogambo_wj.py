#!/usr/bin/env python3
import urllib.request, re, json, base64

def fetch(url, host=None):
    req = urllib.request.Request(url, headers={"User-Agent":"tv-probe/1"})
    if host: req.add_header("Host", host)
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.status, r.read(), dict(r.headers)

def summarize(label, status, body, headers=None):
    html = body.decode("utf-8","ignore")
    print("====", label, "status", status, "bytes", len(body))
    if headers:
        print("x-casino-tv", headers.get("X-Casino-Tv") or headers.get("x-casino-tv"))
    srcs = re.findall(r'src=["\']([^"\']+)["\']', html, re.I)[:8]
    print("srcs", srcs)
    print("cf", html.lower().count("cdn-cgi"), "rocket", "rocket-loader" in html)
    print("setup", "nano-player-setup-fix" in html)
    print("F", re.search(r'F=["\']([^"\']+)["\']', html))
    print("unavailable", "TV unavailable" in html or "unavailable" in html.lower()[:500])
    print("nano-ws", "/nano-ws" in html, "nano-proxy", "/nano-proxy" in html)
    print("head", html[:160].replace("\n"," "))

for g in ("mogambo","teen20","lucky7"):
    try:
        st,b,h = fetch(f"http://127.0.0.1:4960/newmediaplayer/{g}", "winjet247.com")
        summarize(f"winjet local {g}", st, b, h)
    except Exception as e:
        print("winjet local", g, "ERR", e)
    try:
        st,b,h = fetch(f"https://winjet247.com/newmediaplayer/{g}")
        summarize(f"winjet pub {g}", st, b, h)
    except Exception as e:
        print("winjet pub", g, "ERR", e)
