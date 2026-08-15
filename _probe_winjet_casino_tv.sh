#!/bin/bash
set -e
cd /home/ubuntu/winjet-mern/apps/api
echo "==== ports ===="
ss -lntp | grep -E '8788|8789|8888|8887|8799' || true
echo "==== probe 8888 vs 8788 newmediaplayer ===="
# get token via local API
TOK=$(node --input-type=module -e '
import { decryptPayload, encryptPayload, apiResponse } from "./src/utils/crypto.js";
const r = await fetch("http://127.0.0.1:4960/api/front/casino/launchother?gtype=teen20", {
  method:"POST", headers:{"Content-Type":"application/json"},
  body: JSON.stringify({data: encryptPayload({gtype:"teen20", id:"tv"})})
});
const j = await r.json();
const inner = typeof j.data==="string" ? decryptPayload(j.data) : j;
const t = inner?.data?.token || inner?.token || "";
console.log(t);
' 2>/dev/null | tail -1)
echo "token_len=${#TOK} token_prefix=${TOK:0:20}"
for base in http://127.0.0.1:8888 http://127.0.0.1:8788; do
  for path in "/newmediaplayer/teen20/$TOK" "/newmediaplayer/teen20"; do
    code=$(curl -sS -m 12 -o /tmp/w.html -w '%{http_code}' "$base$path" || echo fail)
    sz=$(wc -c </tmp/w.html)
    echo "$base$path -> $code sz=$sz"
    grep -oiE 'nano|jwplayer|403|Forbidden|error|wss://' /tmp/w.html | head -8
  done
done
echo "==== mern serveMediaPlayer ===="
code=$(curl -sS -m 15 -o /tmp/m.html -w '%{http_code}' "http://127.0.0.1:4960/newmediaplayer/teen20" -H 'Host: winjet247.com' || echo fail)
sz=$(wc -c </tmp/m.html)
echo "mern bare -> $code sz=$sz"
grep -oiE 'nano|jwplayer|403|Forbidden|TV unavailable|wss://|/nano-ws' /tmp/m.html | head -15
head -c 300 /tmp/m.html; echo
if [ -n "$TOK" ]; then
  code=$(curl -sS -m 15 -o /tmp/m2.html -w '%{http_code}' "http://127.0.0.1:4960/newmediaplayer/teen20/$TOK" -H 'Host: winjet247.com' || echo fail)
  sz=$(wc -c </tmp/m2.html)
  echo "mern+token -> $code sz=$sz"
  grep -oiE 'nano|jwplayer|403|Forbidden|TV unavailable|wss://|/nano-ws' /tmp/m2.html | head -15
fi
echo "==== video-stream ===="
curl -sS -m 10 "http://127.0.0.1:4960/api/front/casino/video-stream?gtype=teen20" | head -c 500; echo
echo "==== public winjet ===="
curl -sS -m 15 -o /tmp/wp.html -w 'pub:%{http_code} sz:%{size_download}\n' "https://winjet247.com/newmediaplayer/teen20" || true
grep -oiE 'nano|jwplayer|403|TV unavailable|wss://|/nano-ws' /tmp/wp.html | head -15
