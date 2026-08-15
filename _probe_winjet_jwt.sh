#!/bin/bash
set -e
cd /home/ubuntu/winjet-mern/apps/api
curl -sS -m 20 "http://127.0.0.1:4960/newmediaplayer/teen20" -H 'Host: winjet247.com' -o /tmp/wj_tv.html
curl -sS -m 20 "https://winjet247.com/newmediaplayer/teen20" -o /tmp/wj_pub.html || true
python3 <<'PY'
import re, base64, json
for label, path in [('local','/tmp/wj_tv.html'),('pub','/tmp/wj_pub.html')]:
  try:
    html=open(path,'rb').read().decode('utf-8','ignore')
  except Exception as e:
    print(label, e); continue
  print('====', label, 'bytes', len(html))
  print('hosts', re.findall(r'stoneexch99|allpanelexch9|allpanalexch9|winjet|kamalo', html)[:15])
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
  m=re.search(r'var F="([^"]+)"', html)
  print('injected F=', m.group(1) if m else None)
  print('has nano-ws', '/nano-ws' in html)
  print('TV unavailable', 'TV unavailable' in html)
  print('head', html[:180].replace('\n',' '))
PY
# check env NANO
grep -E 'NANO_|CASINO_TV|TV_STREAM' /home/ubuntu/winjet-mern/apps/api/.env || true
# check nginx nano on winjet
sudo grep -nE 'nano-ws|nano-proxy|newmediaplayer' /etc/nginx/sites-enabled/winjet247.com 2>/dev/null | head -40
