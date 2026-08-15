#!/usr/bin/env python3
import json, subprocess, urllib.request

def dec(data):
    return json.loads(subprocess.check_output(
        ["node","--input-type=module","-e",
         "import { decryptPayload } from './src/utils/crypto.js';"
         "console.log(JSON.stringify(decryptPayload(process.argv[1])));",
         data],
        cwd="/home/ubuntu/winjet-mern/apps/api", text=True))

etid, gmid = "4", "662408682"
for name in ("gamedataPrivate", "gamedetailPrivate"):
    req = urllib.request.Request(
        f"http://127.0.0.1:4960/api/front/{name}?etid={etid}&gmid={gmid}",
        data=b"{}", method="POST",
        headers={"Content-Type": "application/json"},
    )
    raw = urllib.request.urlopen(req, timeout=20).read()
    j = json.loads(raw)
    inner = dec(j["data"]) if isinstance(j.get("data"), str) else j
    s = json.dumps(inner)
    print("===", name, "status", inner.get("status"), "len", len(s))
    for m in __import__("re").findall(r'"gtv"\s*:\s*([^,}\]]+)', s)[:8]:
        print(" gtv=", m)
    for m in __import__("re").findall(r'"(scard|gtv|tv|hasTv|isTv)"\s*:\s*([^,}\]]+)', s)[:20]:
        print(" ", m)
    # also check highlight for this gmid
print("=== highlight search ===")
req = urllib.request.Request(
    "http://127.0.0.1:4960/api/front/highlighthomePrivate?etid=4",
    data=b'{"etid":4}', method="POST",
    headers={"Content-Type": "application/json"},
)
raw = urllib.request.urlopen(req, timeout=20).read()
j = json.loads(raw)
inner = dec(j["data"]) if isinstance(j.get("data"), str) else j
s = json.dumps(inner)
idx = s.find("662408682")
print("found gmid", idx >= 0)
if idx >= 0:
    print(s[max(0,idx-200):idx+200])
