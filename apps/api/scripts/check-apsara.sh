#!/bin/bash
set -e
echo "=== winjet css ==="
curl -s -m 8 -o /dev/null -w "css-wj:%{http_code}\n" https://winjet247.com/videoplayer/apsara/player.css
echo "=== swastik css/js ==="
curl -s -m 8 -o /dev/null -w "css-sw:%{http_code}\n" https://swastikgoid.com/videoplayer/apsara/player.css
curl -s -m 8 -o /dev/null -w "js-sw:%{http_code}\n" https://swastikgoid.com/videoplayer/apsara/player.js
curl -s -m 8 https://swastikgoid.com/videoplayer/apsara/player.css | head -c 180
echo
echo "=== swastik stream ==="
curl -s -m 12 -o /tmp/sw.html -w "sw:%{http_code} %{size_download}\n" https://swastikgoid.com/sport-stream/4/662408682
grep -oE 'href="[^"]+"|src="[^"]+"' /tmp/sw.html | head -20
echo "=== local dirs ==="
find /home/ubuntu/winjet-mern -type d -name 'apsara' 2>/dev/null | head
find /home/ubuntu -maxdepth 5 -path '*videoplayer/apsara*' 2>/dev/null | head
curl -s -m 8 -o /dev/null -w "cdn:%{http_code}\n" "https://versionobj.ecoassetsservice.com/v105/static/videoplayer/apsara/player.css"
