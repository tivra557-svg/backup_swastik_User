#!/bin/bash
# dump rest of _sanitize_bridge_player_html + nano_spoof string from 1ex99
python3 <<'PY'
from pathlib import Path
t = Path('/var/www/1exscrape/scrape2/casino_streaming.py').read_text(encoding='utf-8', errors='ignore')
i = t.find('def _sanitize_bridge_player_html')
print(t[i:i+6500])
print('\n\n==== nano_spoof var assignment area ====')
j = t.find('nano_spoof')
print(t[max(0,j-500):j+2000])
PY
