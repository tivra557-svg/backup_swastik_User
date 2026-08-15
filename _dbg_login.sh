#!/bin/bash
set -euo pipefail
echo '=== recent login errors ==='
pm2 logs winjet-mern --lines 120 --nostream 2>&1 | grep -iE '\[login\]|demo-login|Password|error:|ECONN|column' | tail -40
echo
echo '=== test login TEST001 ==='
cd /home/ubuntu/winjet-mern/apps/api
node --input-type=module <<'JS'
import { encryptPayload, decryptPayload } from './src/utils/crypto.js';
const body = { data: encryptPayload({ username: 'TEST001', password: 'Test@123' }) };
const r = await fetch('http://127.0.0.1:4960/api/front/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: 'https://winjet247.com' },
  body: JSON.stringify(body),
});
const buf = Buffer.from(await r.arrayBuffer());
console.log('http', r.status, 'bytes', buf.length, 'set-cookie', r.headers.getSetCookie?.() || r.headers.raw?.()['set-cookie']);
let outer = JSON.parse(buf.toString('utf8'));
let inner = typeof outer?.data === 'string' ? decryptPayload(outer.data) : outer;
console.log('status', inner?.status, 'msg', inner?.msg);
if (inner?.data) console.log('uname', inner.data.uname, 'hasToken', !!inner.data.token);
JS
echo
echo '=== CORS headers on login ==='
curl -sS -D - -o /tmp/login_out.bin -X POST 'http://127.0.0.1:4960/api/front/login' \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://winjet247.com' \
  -d '{}' | head -30
