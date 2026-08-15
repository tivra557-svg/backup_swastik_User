#!/bin/bash
set -e
echo "==== winjet nginx nano block ===="
sudo sed -n '110,200p' /etc/nginx/sites-enabled/winjet247.com
echo "==== :8893 listening? ===="
ss -lntp | grep 8893 || echo 'NO 8893'
curl -sS -m 3 -o /dev/null -w '8893:%{http_code}\n' http://127.0.0.1:8893/ || echo '8893 down'
echo "==== decode obfuscated domain hints from player ===="
python3 <<'PY'
import re, urllib.request
html=open('/tmp/wj_pub.html','rb').read().decode('utf-8','ignore') if __import__('os').path.exists('/tmp/wj_pub.html') else urllib.request.urlopen('http://127.0.0.1:4960/newmediaplayer/teen20', timeout=20).read().decode('utf-8','ignore')
# find domain-like strings
for pat in [r'allpanelexch9\.co', r'stoneexch99\.com', r'allpanalexch9\.co', r'kamalo', r'domain["\']?\s*[:=]\s*["\']([^"\']+)']:
    print(pat, re.findall(pat, html)[:10])
# find wss urls
print('wss', re.findall(r'wss://[^"\'\\\s]+', html)[:5])
print('nano-ws targets', re.findall(r'/nano-ws/stream\?target=([^"\'&]+)', html)[:3])
# try decode first target
import base64
for t in re.findall(r'/nano-ws/stream\?target=([^"\'&]+)', html)[:2]:
  try:
    pad='='*(-len(t)%4)
    u=base64.urlsafe_b64decode(t+pad).decode()
    print('decoded', u[:200])
  except Exception as e:
    # try encodeURIComponent style
    from urllib.parse import unquote
    try:
      raw=unquote(t)
      pad='='*(-len(raw)%4)
      u=base64.b64decode(raw+pad).decode()
      print('decoded2', u[:200])
    except Exception as e2:
      print('fail', e, e2, t[:40])
PY
