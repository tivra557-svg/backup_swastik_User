#!/bin/bash
# Extract newmediaplayer handler from 1ex99 serve_local.py
python3 <<'PY'
from pathlib import Path
t = Path("/var/www/1exscrape/serve_local.py").read_text(encoding="utf-8", errors="ignore")
# find def around newmediaplayer
idxs = []
for needle in ("def _serve_newmediaplayer", "newmediaplayer", "CASINO_TV_BRIDGE", "sanitize_tv", "LAUNCHOTHER"):
    i = 0
    while True:
        j = t.find(needle, i)
        if j < 0: break
        idxs.append((j, needle))
        i = j + 1
        if len(idxs) > 40: break
print("hits", len(idxs))
# print function containing line 4405 area
start = t.rfind("\ndef ", 0, 4405*1)  # wrong - use char index from grep line
# better: find by string
for marker in (
    '"""Casino live TV — allpanelexch on-demand',
    "def do_GET",
    "CASINO_TV_BRIDGE_URL",
    "def _fetch_tv_player",
    "def _casino_tv",
):
    p = t.find(marker)
    print("marker", marker, "at", p)

# Extract class methods related
import re
for m in re.finditer(r'^def .*(mediaplayer|casino_tv|launchother|tv_player|sanitize).*$', t, re.M|re.I):
    print(m.group(0)[:120], "line", t[:m.start()].count("\n")+1)
PY

# dump the handler body around the print we saw
sed -n '4380,4520p' /var/www/1exscrape/serve_local.py
echo "==== more context for bridge fetch ===="
grep -nE 'CASINO_TV_BRIDGE|LAUNCHOTHER|_fetch.*tv|newmediaplayer|sanitize_tv|_rewrite.*nano' /var/www/1exscrape/serve_local.py | head -60
