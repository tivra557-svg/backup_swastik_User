#!/usr/bin/env python3
import json, subprocess, urllib.request, re

def dec(data):
    return json.loads(subprocess.check_output(
        ["node","--input-type=module","-e",
         "import { decryptPayload } from './src/utils/crypto.js';"
         "console.log(JSON.stringify(decryptPayload(process.argv[1])));",
         data],
        cwd="/home/ubuntu/winjet-mern/apps/api", text=True))

def post(url, body=b"{}"):
    req = urllib.request.Request(url, data=body, method="POST",
        headers={"Content-Type":"application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=20).read())

for name in ("gamedataPrivate", "gamedetailPrivate"):
    j = post(f"http://127.0.0.1:4960/api/front/{name}?etid=4&gmid=662408682")
    inner = dec(j["data"])
    print("====", name)
    print(json.dumps(inner, indent=2)[:2000])

# Also compare highlight entry
j = post("http://127.0.0.1:4960/api/front/highlighthomePrivate?etid=4", b'{"etid":4}')
inner = dec(j["data"])
s = json.dumps(inner)
i = s.find("662408682")
print("==== highlight row")
print(s[i-100:i+350])
