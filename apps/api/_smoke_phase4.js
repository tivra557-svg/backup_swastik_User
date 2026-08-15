import { decryptPayload, encryptPayload } from "./src/utils/crypto.js";

const base = "http://127.0.0.1:4960";
let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

async function postFront(path, body, tok) {
  const headers = { "Content-Type": "application/json" };
  if (tok) headers.Authorization = "Bearer " + tok;
  const payload =
    body && Object.keys(body).length
      ? JSON.stringify({ data: encryptPayload(body) })
      : "{}";
  const r = await fetch(base + "/api/front/" + path, {
    method: "POST",
    headers,
    body: payload,
  });
  const j = await r.json();
  return decryptPayload(j.data);
}

async function chat(path, { method = "GET", body, tok } = {}) {
  const headers = { Accept: "application/json", "Content-Type": "application/json" };
  if (tok) headers.Authorization = "Bearer " + tok;
  const r = await fetch(base + "/api/front/support-chat/" + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return r.json();
}

const health = await fetch(base + "/api/health").then((r) => r.json());
ok("health", health.ok && health.dbOk, JSON.stringify(health));

const settleHealth = await fetch(base + "/api/internal/settle/health").then((r) =>
  r.json()
);
ok("settle health", settleHealth.ok, settleHealth.sidecarRoot);

const demo = await postFront("demo-login", {});
const tok = demo?.data?.token;
ok("demo login", !!tok);

const thread = await chat("thread", { tok });
ok("chat thread", thread.status === 200 && thread.data?.thread_id, thread.msg);
const tid = thread.data?.thread_id;

const send = await chat("send", {
  method: "POST",
  tok,
  body: { body: "phase4 smoke " + Date.now() },
});
ok("chat send", send.status === 200 && send.data?.message?.id, send.msg);

const msgs = await chat("messages?after_id=0", { tok });
ok(
  "chat messages",
  msgs.status === 200 && (msgs.data?.messages || []).length >= 1,
  String((msgs.data?.messages || []).length)
);

const read = await chat("read", { method: "POST", tok, body: {} });
ok("chat read", read.status === 200 && read.data?.ok);

const supportPage = await fetch(base + "/support");
ok("support page", supportPage.status === 200);

const tick = await fetch(base + "/api/internal/settle/tick", { method: "POST" }).then(
  (r) => r.json()
);
ok("settle tick endpoint", typeof tick.ok === "boolean", `code=${tick.code}`);

console.log(failed ? `\nFAILED ${failed}` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
