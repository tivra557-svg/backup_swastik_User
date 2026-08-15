#!/bin/bash
set -e
echo "==== restore nano-ws to PC tunnel :8893 (JWT ip egress) ===="
CONF=/etc/nginx/sites-enabled/winjet247.com
sudo cp -a "$CONF" "/etc/nginx/bak_stream_fix/winjet247.bak.nanows.restore.$(date +%s)"
sudo python3 - <<'PY'
from pathlib import Path
p = Path("/etc/nginx/sites-enabled/winjet247.com")
t = p.read_text()
old = """    # Casino TV nano-ws — MERN JWT Origin spoof (1ex99 parity; was blind :8893)
    location = /nano-ws/stream {
        proxy_pass http://127.0.0.1:4960/nano-ws/stream;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }
    location /nano-ws/ {
        proxy_pass http://127.0.0.1:4960/nano-ws/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }"""
new = """    # Casino TV nano-ws via PC tunnel :8893 (JWT ip = PC egress) — same as 1ex99.live
    location = /nano-ws/stream {
        proxy_pass http://127.0.0.1:8893/stream;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }
    location /nano-ws/ {
        proxy_pass http://127.0.0.1:8893/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }"""
if old not in t:
    # try fuzzy find
    if "4960/nano-ws" not in t:
        raise SystemExit("nano-ws block not pointing at 4960 — abort")
    raise SystemExit("exact block mismatch — abort")
p.write_text(t.replace(old, new, 1))
print("patched ok")
PY
sudo nginx -t
sudo systemctl reload nginx
echo "==== verify ===="
sudo grep -nA6 'nano-ws/stream' /etc/nginx/sites-enabled/winjet247.com | head -20
curl -sS -m 3 -o /dev/null -w '8893:%{http_code}\n' http://127.0.0.1:8893/ || true
# smoke player still ok
curl -sS -m 15 -o /tmp/mog.html -w 'mog:%{http_code} sz:%{size_download}\n' -H 'Host: winjet247.com' http://127.0.0.1:4960/newmediaplayer/mogambo
grep -o 'allpanelexch9.co\|nano-ws\|TV unavailable' /tmp/mog.html | sort | uniq -c
