#!/bin/bash
set -e
python3 <<'PY'
from pathlib import Path
t = Path('/var/www/1exscrape/scrape2/casino_streaming.py').read_text(encoding='utf-8', errors='ignore')
for name in ('_bridge_urls', '_sanitize_bridge_player_html', '_fetch_player_html_via_bridge', '_fetch_fresh_player_html', '_launchother_token_from_bridge'):
    i = t.find(f'def {name}')
    print('====', name, '====')
    print(t[i:i+1800] if i>=0 else 'MISSING')
    print()
# also nano inject in serve_local for player
sl = Path('/var/www/1exscrape/serve_local.py').read_text(encoding='utf-8', errors='ignore')
for needle in ('nano-origin-spoof', 'allpanelexch9', 'NANO_SPOOF', 'stoneexch99'):
    print(needle, sl.count(needle))
# find inject string
i = sl.find('nano-origin-spoof')
print(sl[max(0,i-200):i+800] if i>=0 else 'no inject in serve_local')
# casino_streaming sanitize may inject
i = t.find('nano-origin-spoof')
print('--- streaming inject ---')
print(t[max(0,i-100):i+900] if i>=0 else 'none')
PY
# what does ex99 nano-ws use for origin
systemctl cat ex99-nano-ws.service 2>/dev/null | head -30
grep -nE 'ORIGIN|allpanel|stone' /var/www/1exscrape/*nano* 2>/dev/null | head -20
ls /var/www/1exscrape/*nano* 2>/dev/null
