#!/usr/bin/env python3
import json, subprocess, urllib.request

def go(name, payload):
    enc = subprocess.check_output(
        ["node","--input-type=module","-e",
         "import { encryptPayload, decryptPayload } from './src/utils/crypto.js';"
         f"const body={{data:encryptPayload({json.dumps(payload)})}};"
         f"const r=await fetch('http://127.0.0.1:4960/api/front/{name}?etid=4&gmid=662408682',{{method:'POST',headers:{{'Content-Type':'application/json'}},body:JSON.stringify(body)}});"
         "const j=await r.json(); const d=decryptPayload(j.data); const row=Array.isArray(d.data)?d.data[0]:null;"
         "console.log(JSON.stringify({n:d.data&&d.data.length,mname:row&&row.mname,tv:row&&row.tv,gtv:row&&row.gtv,section:!!(row&&row.section),ename:row&&row.ename}));"],
        cwd="/home/ubuntu/winjet-mern/apps/api", text=True)
    print(name, payload, enc.strip())

go("gamedetailPrivate", {"etid": 4, "gmid": 662408682})
go("gamedataPrivate", {"etid": 4, "gmid": 662408682})
go("gamedataPrivate", {"etId": 4, "gmid": 662408682})

# via public host
enc = subprocess.check_output(
    ["node","--input-type=module","-e",
     "import { encryptPayload, decryptPayload } from './src/utils/crypto.js';"
     "const body={data:encryptPayload({etid:4,gmid:662408682})};"
     "const r=await fetch('https://winjet247.com/api/front/gamedetailPrivate?etid=4&gmid=662408682',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});"
     "const j=await r.json(); const d=decryptPayload(j.data); const row=Array.isArray(d.data)?d.data[0]:null;"
     "console.log(JSON.stringify({tv:row&&row.tv,gtv:row&&row.gtv,ename:row&&row.ename,status:d.status}));"],
    cwd="/home/ubuntu/winjet-mern/apps/api", text=True)
print("public", enc.strip())
