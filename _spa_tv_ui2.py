import re
from pathlib import Path

t = Path(
    r"c:\Users\adity\Downloads\scrape2\winjet-mern\apps\web\public\static\js\spa-main-bundle.js"
).read_text(encoding="utf-8", errors="replace")

needle = "!!W.gameDetails&&!!W.gameDetails.tv&&Q.createElement(\"li\""
i = t.find(needle)
print("nav idx", i)
print(t[i : i + 600] if i >= 0 else "none")
print("====")
# Also search IS_MOBILE Live Match / ODDS tabs area
needle2 = 'null,"ODDS"'
i2 = t.find(needle2)
print("ODDS idx", i2)
print(t[i2 - 500 : i2 + 800] if i2 >= 0 else "none")
