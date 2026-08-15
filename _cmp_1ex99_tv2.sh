#!/bin/bash
set -e
echo "==== FULL 1ex99 nginx (first 160 lines) ===="
sudo sed -n '1,160p' /etc/nginx/sites-enabled/1ex99
echo "==== tv stone tunnel ===="
systemctl cat ex99-tv-stone-tunnel.service 2>/dev/null | head -40
ss -lntp | grep -E '8788|8789|8888|8902|8893|2950' | head -30
echo "==== env TV ===="
sudo grep -E 'TV|8888|8788|8789|CASINO|MEDIA|JAR|RELAY' /var/www/1exscrape/.env 2>/dev/null | head -40 || true
sudo grep -E 'TV|8888|8788|8789|CASINO|MEDIA|JAR|RELAY' /var/www/1exscrape/owner/.env 2>/dev/null | head -40 || true
ls /var/www/1exscrape/ | head -40
echo "==== python handlers ===="
grep -RIn --include='*.py' -E 'newmediaplayer|video-stream|serve_media|8888|8789|CASINO_TV' /var/www/1exscrape --max-count=40 2>/dev/null | head -60
