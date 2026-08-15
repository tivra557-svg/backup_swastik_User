#!/bin/bash
set -e
echo "==== 1ex99 casino/tv nginx ===="
sudo grep -nE 'casino|mediaplayer|video-stream|8888|newmedia|proxy_pass|tv_' /etc/nginx/sites-enabled/1ex99 | head -100
echo "==== 1ex99-subdomains ===="
sudo grep -nE 'casino|mediaplayer|video|8888|newmedia|proxy_pass|server_name|tv' /etc/nginx/sites-enabled/1ex99-subdomains | head -120
echo "==== roots ===="
sudo grep -nE 'root |proxy_pass|unix:|listen' /etc/nginx/sites-enabled/1ex99 | head -40
echo "==== dirs ===="
ls -d /var/www/*1ex* /home/ubuntu/*1ex* /var/www/1ex99* 2>/dev/null || true
ls /var/www/ 2>/dev/null | head -40
echo "==== services ===="
systemctl list-units --type=service --state=running 2>/dev/null | grep -iE '1ex|flask|gunicorn|uvicorn|nginx' | head
ps aux | grep -E 'server\.py|gunicorn|uvicorn|flask' | grep -v grep | head -20
