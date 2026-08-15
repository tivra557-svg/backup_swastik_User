import { query } from "./src/db/pool.js";
import { encryptPayload, decryptPayload } from "./src/utils/crypto.js";

const u = await query(
  `SELECT id, uname FROM users WHERE status='active' ORDER BY id DESC LIMIT 8`
);
console.log("users", u.rows);

const s = await query(
  `SELECT token, user_id, revoked_at, expires_at, last_seen_at
   FROM user_sessions
   WHERE revoked_at IS NULL
   ORDER BY last_seen_at DESC NULLS LAST
   LIMIT 5`
);
console.log(
  "sessions",
  s.rows.map((r) => ({
    tok: String(r.token || "").slice(0, 36),
    uid: r.user_id,
    exp: r.expires_at,
  }))
);

const tok = s.rows[0]?.token;
if (!tok) {
  console.log("no session");
  process.exit(0);
}

async function post(path, body, headers = {}) {
  const r = await fetch("http://127.0.0.1:4960/api/front/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ data: encryptPayload(body) }),
  });
  const j = await r.json();
  const inner = typeof j.data === "string" ? decryptPayload(j.data) : j;
  return { status: r.status, inner };
}

const ub = await post(
  "userbook",
  { gmid: "662408682", etid: 4, token: tok },
  { Authorization: "Bearer " + tok }
);
console.log("userbook", ub.status, ub.inner?.status, ub.inner?.msg, "sportbet", ub.inner?.data?.sportbet?.length);

const ubBad = await post(
  "userbook",
  { gmid: "662408682", etid: 4, token: tok },
  { Authorization: "Bearer stale" }
);
console.log("stale bearer prefers?", ubBad.status, ubBad.inner?.status, ubBad.inner?.msg);
process.exit(0);
