#!/bin/bash
set -e
# Find casino_streaming and how it fetches; also JWT domain from live HTML
python3 <<'PY'
from pathlib import Path
import re, base64, json
# locate module
cands = list(Path('/var/www/1exscrape').rglob('casino_streaming.py'))
print('modules', cands[:5])
for p in cands[:2]:
    t = p.read_text(encoding='utf-8', errors='ignore')
    print('====', p, 'len', len(t))
    # print key functions
    for m in re.finditer(r'^def .*$', t, re.M):
        print(m.group(0)[:100])
    print('--- snippet fetch_panelexch ---')
    i = t.find('def fetch_panelexch_stream')
    print(t[i:i+2500] if i>=0 else 'MISSING')
PY

echo "==== extract JWT domain from public 1ex99 player ===="
curl -sS -m 20 "https://1ex99.live/newmediaplayer/teen20" -o /tmp/ex99_tv.html
python3 <<'PY'
import re, base64, json
html=open('/tmp/ex99_tv.html','rb').read().decode('utf-8','ignore')
print('bytes', len(html))
print('spoof host hints:', re.findall(r'stoneexch99|allpanelexch9|allpanalexch9|winjet|1ex99', html)[:20])
jwts=re.findall(r'eyJ[a-zA-Z0-9_\-]+=*\.[a-zA-Z0-9_\-]+=*\.[a-zA-Z0-9_\-]+=*', html)
print('jwt count', len(jwts))
for j in jwts[:3]:
    try:
        payload=j.split('.')[1]
        pad='='*(-len(payload)%4)
        claims=json.loads(base64.urlsafe_b64decode(payload+pad))
        print('claims', {k:claims.get(k) for k in ('domain','aud','exp','iat','ip')})
    except Exception as e:
        print('jwt err', e)
# nano inject
m=re.search(r'var F="([^"]+)"', html)
print('injected F=', m.group(1) if m else None)
