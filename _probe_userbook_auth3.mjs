import { encryptPayload, decryptPayload } from "./src/utils/crypto.js";
import { query } from "./src/db/pool.js";

const s = await query(
  `SELECT token FROM user_sessions WHERE revoked_at IS NULL ORDER BY last_seen_at DESC NULLS LAST LIMIT 1`
);
const tok = s.rows[0]?.token;
if (!tok) {
  console.log("no tok");
  process.exit(1);
}

async function post(headers, body) {
  const r = await fetch("http://127.0.0.1:4960/api/front/userbook", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ data: encryptPayload(body) }),
  });
  const j = await r.json();
  const inner = typeof j.data === "string" ? decryptPayload(j.data) : j;
  return { http: r.status, status: inner?.status, msg: inner?.msg };
}

console.log("good bearer", await post({ Authorization: "Bearer " + tok }, { gmid: "662408682", etid: 4 }));
console.log(
  "merged stale,good + body good",
  await post(
    { Authorization: "Bearer stale-bad, Bearer " + tok },
    { gmid: "662408682", etid: 4, token: tok }
  )
);
console.log(
  "stale bearer + body good",
  await post(
    { Authorization: "Bearer stale-bad" },
    { gmid: "662408682", etid: 4, token: tok }
  )
);
process.exit(0);
