#!/bin/bash
set -e
APP=/var/www/1exscrape
echo "==== CASINO_TV_HANDOFF head ===="
head -120 "$APP/CASINO_TV_HANDOFF.md" 2>/dev/null || true
echo "==== serve_local mediaplayer/video-stream ===="
grep -nE 'newmediaplayer|video-stream|CASINO_TV|launchother|8788|8789|8888|nano-ws|nano-proxy' "$APP/serve_local.py" 2>/dev/null | head -80
echo "==== owner server if any ===="
ls "$APP/owner" 2>/dev/null | head -20
# find main site file
ls -la /proc/3891983/cwd 2>/dev/null || true
tr '\0' ' ' < /proc/3891983/cmdline; echo
echo "==== probe newmediaplayer on 1ex99 local ===="
# try common gtype
for g in teen20 lucky7 baccarat; do
  code=$(curl -sS -m 12 -o /tmp/nm_$g.html -w '%{http_code}' "http://127.0.0.1:8902/newmediaplayer/$g" -H 'Host: 1ex99.live' || echo fail)
  sz=$(wc -c < /tmp/nm_$g.html 2>/dev/null || echo 0)
  echo "local8902 $g -> $code bytes=$sz"
  head -c 200 /tmp/nm_$g.html; echo
done
echo "==== via public host path check ===="
curl -sS -m 15 -o /tmp/nm_pub.html -w 'pub:%{http_code} sz:%{size_download}\n' "https://1ex99.live/newmediaplayer/teen20" || true
grep -oE 'nano[^"'\'' ]+|wss?://[^"'\'' ]+|iframe|aliplayer|token|8788|8888' /tmp/nm_pub.html 2>/dev/null | head -40
echo "==== video-stream api ===="
curl -sS -m 10 -X POST "http://127.0.0.1:8902/api/front/casino/video-stream?gtype=teen20" -H 'Host: 1ex99.live' -H 'Content-Type: application/json' -d '{}' | head -c 400; echo
