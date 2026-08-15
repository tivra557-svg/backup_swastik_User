#!/bin/bash
set -euo pipefail
cd /home/ubuntu/winjet-mern/apps/api
node --input-type=module <<'JS'
import fs from 'fs';
import pg from 'pg';
import { checkPasswordHash } from './src/utils/password.js';
const env = Object.fromEntries(fs.readFileSync('.env','utf8').split(/\n/).filter(l=>l&&!l.startsWith('#')).map(l=>{const i=l.indexOf('='); return [l.slice(0,i), l.slice(i+1)];}));
const c = new pg.Client({ connectionString: env.DATABASE_URL.trim() });
await c.connect();
const r = await c.query(`SELECT uname, left(password_hash,40) as ph, length(password_hash) as plen, status FROM users WHERE lower(uname)='test001'`);
console.log(r.rows);
if (r.rows[0]) {
  for (const pw of ['Test@123','test@123','TEST001','admin@123']) {
    const ok = await checkPasswordHash((await c.query(`SELECT password_hash FROM users WHERE lower(uname)='test001'`)).rows[0].password_hash, pw);
    console.log('pw', pw, ok);
  }
}
await c.end();
JS
echo
echo '=== desktop login attempts ==='
pm2 logs winjet-mern --lines 200 --nostream 2>&1 | grep -E 'POST /api/front/login|POST /api/front/demo-login' | tail -20
echo
echo '=== cookie/secure env ==='
grep -E 'COOKIE|CORS|DEMO|TRUST' /home/ubuntu/winjet-mern/apps/api/.env
