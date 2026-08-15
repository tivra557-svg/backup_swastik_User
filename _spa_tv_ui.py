import re
from pathlib import Path

t = Path(
    r"c:\Users\adity\Downloads\scrape2\winjet-mern\apps\web\public\static\js\spa-main-bundle.js"
).read_text(encoding="utf-8", errors="replace")

needle = 'sidebar-title",onClick:function(){return YA()}'
i = t.find(needle)
print("click idx", i)
if i >= 0:
    print(t[i - 900 : i + 450])
print("==== ALL Live Match contexts ====")
for m in re.finditer(r".{250}Live Match.{80}", t):
    print("---")
    print(m.group(0))
print("==== tv/gtv near gameDetails ====")
for m in re.finditer(r".{40}(?:gameDetails|W)\.[a-zA-Z]*tv.{60}", t):
    print(m.group(0)[:120])
