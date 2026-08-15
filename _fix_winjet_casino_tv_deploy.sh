#!/bin/bash
set -e
CONF=/etc/nginx/sites-enabled/winjet247.com
# Point nano-ws to local MERN (JWT Origin spoof) instead of blind :8893 — 1ex99-style correctness
sudo cp -a "$CONF" "/etc/nginx/bak_stream_fix/winjet247.bak.nanows.$(date +%s)" 2>/dev/null || sudo mkdir -p /etc/nginx/bak_stream_fix && sudo cp -a "$CONF" "/etc/nginx/bak_stream_fix/winjet247.bak.nanows.$(date +%s)"

sudo python3 - <<'PY'
from pathlib import Path
p = Path("/etc/nginx/sites-enabled/winjet247.com")
t = p.read_text()
old = """    # Casino TV nano-ws via PC tunnel :8893 (JWT ip = PC egress) — parity with allpanal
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
new = """    # Casino TV nano-ws — MERN JWT Origin spoof (1ex99 parity; was blind :8893)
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
if old not in t:
    raise SystemExit("nginx block not found — abort")
p.write_text(t.replace(old, new, 1))
print("nginx patched")
PY

sudo nginx -t
sudo systemctl reload nginx
echo "nginx reloaded"

ENV=/home/ubuntu/winjet-mern/apps/api/.env
# Align nano spoof with 1ex99 working Origin
python3 - <<'PY'
from pathlib import Path
p = Path("/home/ubuntu/winjet-mern/apps/api/.env")
text = p.read_text() if p.exists() else ""
want = {
    "NANO_PROXY_ORIGIN": "https://allpanelexch9.co",
    "NANO_PROXY_REFERER": "https://allpanelexch9.co/",
    "NANO_SPOOF_HOST": "allpanelexch9.co",
}
lines = text.splitlines()
keys = set()
out = []
for line in lines:
    if "=" in line and not line.strip().startswith("#"):
        k = line.split("=", 1)[0].strip()
        if k in want:
            out.append(f"{k}={want[k]}")
            keys.add(k)
            continue
    out.append(line)
for k, v in want.items():
    if k not in keys:
        out.append(f"{k}={v}")
p.write_text("\n".join(out) + "\n")
print("env updated")
PY
grep -E '^NANO_' /home/ubuntu/winjet-mern/apps/api/.env
