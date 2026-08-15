import re
from pathlib import Path

t = Path(
    r"c:\Users\adity\Downloads\scrape2\winjet-mern\apps\web\public\static\js\spa-main-bundle.js"
).read_text(encoding="utf-8", errors="replace")

# gamedataPrivate handling after fetch
i = t.find('gamedataPrivate?etId=')
print("poll", i)
print(t[i : i + 700] if i >= 0 else "")
print("====")
# find then( for gamedata that sets SET_GAME_DATA
for m in re.finditer(r"gamedataPrivate.{0,80}.then\(\(function\(A\)\{.{0,400}", t):
    print(m.group(0)[:480])
    print("---")
