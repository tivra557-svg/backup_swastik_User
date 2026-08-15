import { encryptPayload, decryptPayload } from "./src/utils/crypto.js";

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

const login = await post("login", { username: "TEST001", password: "Test@123" });
console.log(
  "login",
  login.status,
  login.inner?.status,
  login.inner?.msg,
  "hasTok",
  !!(login.inner?.data?.token || login.inner?.token)
);
const tok = login.inner?.data?.token || login.inner?.token || "";
console.log("tok", tok.slice(0, 24), "len", tok.length);

const ub1 = await post("userbook", { gmid: "662408682", etid: 4, token: tok });
console.log("body token", ub1.status, ub1.inner?.status, ub1.inner?.msg);

const ub2 = await post(
  "userbook",
  { gmid: "662408682", etid: 4 },
  { Authorization: "Bearer " + tok }
);
console.log("bearer", ub2.status, ub2.inner?.status, ub2.inner?.msg);

const ub3 = await post(
  "userbook",
  { gmid: "662408682", etid: 4 },
  { Authorization: "Bearer stale-bad-token", Cookie: "auth_token=" + tok }
);
console.log(
  "stale bearer + cookie",
  ub3.status,
  ub3.inner?.status,
  ub3.inner?.msg
);

// Also test without token in body, with bearer — matches refreshSportsUserbook
const ub4 = await post(
  "userbook",
  { gmid: "662408682", etid: 4, token: tok },
  { Authorization: "Bearer " + tok }
);
console.log("both", ub4.status, ub4.inner?.status, ub4.inner?.msg, "bets", ub4.inner?.data?.bet?.length);
