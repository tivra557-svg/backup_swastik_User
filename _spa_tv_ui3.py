import re
from pathlib import Path

t = Path(
    r"c:\Users\adity\Downloads\scrape2\winjet-mern\apps\web\public\static\js\spa-main-bundle.js"
).read_text(encoding="utf-8", errors="replace")

# Find where type:BM is dispatched with game details
for m in re.finditer(r".{100}type:BM,payload:.{0,200}", t):
    print("---BM---")
    print(m.group(0)[:320])

print("==== SET_GAME_DETAILS ====")
for m in re.finditer(r".{80}SET_GAME_DETAILS.{120}", t):
    print(m.group(0)[:220])

print("==== gameDetails payload assignment near gamedetail ====")
i = 0
while True:
    j = t.find("gamedetailPrivate", i)
    if j < 0:
        break
    print(t[j : j + 500])
    print("---")
    i = j + 20
    if i > j + 5000:
        break
