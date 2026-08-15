#!/usr/bin/env python3
import json, subprocess, urllib.request, re

def dec_app(data):
    return json.loads(subprocess.check_output(
        ["node","--input-type=module","-e",
         "import { decryptPayload } from './src/utils/crypto.js';"
         "console.log(JSON.stringify(decryptPayload(process.argv[1])));",
         data],
        cwd="/home/ubuntu/winjet-mern/apps/api", text=True))

def post(url, body=b"{}"):
    req = urllib.request.Request(url, data=body, method="POST",
                                 headers={"Content-Type":"application/json"})
    return urllib.request.urlopen(req, timeout=20).read()

etid, gmid = "4", "662408682"

# MERN
raw = post(f"http://127.0.0.1:4960/api/front/gamedetailPrivate?etid={etid}&gmid={gmid}")
inner = dec_app(json.loads(raw)["data"])
print("MERN gamedetail gtv=", re.findall(r'"gtv"\s*:\s*([^,}\]]+)', json.dumps(inner)))
print("MERN snippet", json.dumps(inner)[:500])

# Direct mac 8887 - need encrypted body like SPA
enc = subprocess.check_output(
    ["node","--input-type=module","-e",
     "import { encryptPayload } from './src/utils/crypto.js';"
     "console.log(encryptPayload({etid:4,gmid:'662408682'}));"],
    cwd="/home/ubuntu/winjet-mern/apps/api", text=True).strip()
body = json.dumps({"data": enc}).encode()

for base in ("http://127.0.0.1:8887", "http://127.0.0.1:8799", "http://127.0.0.1:8787"):
    for path in ("/api/front/gamedetailPrivate?etid=4&gmid=662408682",
                 "/api/front/gamedataPrivate?etid=4&gmid=662408682"):
        try:
            raw = post(base + path, body)
            j = json.loads(raw)
            if isinstance(j.get("data"), str):
                try:
                    inner = dec_app(j["data"])
                except Exception:
                    # maybe different key - print raw markers
                    print(base, path, "enc len", len(j["data"]), "gtv in raw?", "gtv" in j["data"])
                    continue
            else:
                inner = j
            hits = re.findall(r'"gtv"\s*:\s*([^,}\]]+)', json.dumps(inner))
            print(base, path.split("?")[0].split("/")[-1], "gtv=", hits, "status", inner.get("status"))
        except Exception as e:
            print(base, path.split("/")[-1], "ERR", e)

# sport-stream still ok?
try:
    r = urllib.request.urlopen("http://127.0.0.1:4960/sport-stream/4/662408682", timeout=20)
    print("sport-stream", r.status, r.headers.get("X-Sport-Tv"), r.length or len(r.read()))
except Exception as e:
    print("sport-stream ERR", e)
