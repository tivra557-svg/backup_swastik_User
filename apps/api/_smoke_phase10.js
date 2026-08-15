import {
  decodeNanoTarget,
  injectNanoSpoof,
  nanoOriginFromTarget,
  nanoOriginSpoofHtml,
} from "./src/services/nanoWs.js";

const base = "http://127.0.0.1:4960";
let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

function fakeJwt(domain) {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString(
    "base64url"
  );
  const payload = Buffer.from(JSON.stringify({ domain })).toString("base64url");
  return `${header}.${payload}.sig`;
}

const jwt = fakeJwt("example-panel.bet");
const target = `wss://bintu-h5live.nanocosmos.de/h5live/stream?jwtoken=${jwt}`;
const { origin, referer } = nanoOriginFromTarget(target);
ok("jwt origin", origin === "https://example-panel.bet", origin);
ok("jwt referer", referer === "https://example-panel.bet/", referer);

const def = nanoOriginFromTarget("wss://bintu-h5live.nanocosmos.de/h5live/stream");
ok("default origin", def.origin.includes("http"), def.origin);

const b64 = Buffer.from(target, "utf8").toString("base64url");
ok("decode ok", decodeNanoTarget(b64).startsWith("wss://"));

let threw = false;
try {
  decodeNanoTarget(Buffer.from("wss://evil.example/x", "utf8").toString("base64url"));
} catch {
  threw = true;
}
ok("reject non-nano host", threw);

const spoof = nanoOriginSpoofHtml();
ok("spoof has meta", spoof.includes("nano-origin-spoof"));
ok("spoof rewrites ws", spoof.includes("/nano-ws/stream?target="));
ok("spoof rewrites fetch", spoof.includes("/nano-proxy/"));

const injected = injectNanoSpoof("<html><head></head><body></body></html>");
ok("inject once", injected.includes("nano-origin-spoof"));
ok(
  "inject idempotent",
  injectNanoSpoof(injected) === injected ||
    (injectNanoSpoof(injected).match(/nano-origin-spoof/g) || []).length === 1
);

const missing = await fetch(base + "/nano-ws/stream");
ok("probe missing target 400", missing.status === 400);
const missText = await missing.text();
ok("probe missing msg", /missing target/i.test(missText), missText.slice(0, 80));

const withTarget = await fetch(base + "/nano-ws/stream?target=" + encodeURIComponent(b64));
ok("probe with target 400", withTarget.status === 400);
const withText = await withTarget.text();
ok("probe expects upgrade", /websocket/i.test(withText), withText.slice(0, 80));

const forbid = await fetch(base + "/nano-proxy/evil.example.com/foo");
ok("nano-proxy forbid", forbid.status === 403);

const opt = await fetch(base + "/nano-proxy/bintu-h5live.nanocosmos.de/", {
  method: "OPTIONS",
});
ok("nano-proxy options 204", opt.status === 204);

// Live WS upgrade smoke: invalid target must fail handshake fast
const badB64 = Buffer.from("wss://evil.example/x", "utf8").toString("base64url");
const { WebSocket } = await import("ws");
await new Promise((resolve) => {
  const ws = new WebSocket(
    `ws://127.0.0.1:4960/nano-ws/stream?target=${encodeURIComponent(badB64)}`
  );
  let done = false;
  const finish = (name, cond, extra = "") => {
    if (done) return;
    done = true;
    ok(name, cond, extra);
    try {
      ws.terminate();
    } catch {
      /* ignore */
    }
    resolve();
  };
  ws.on("open", () => finish("ws reject bad host", false, "opened"));
  ws.on("unexpected-response", (_req, res) => {
    finish("ws reject bad host", res.statusCode === 400, String(res.statusCode));
  });
  ws.on("error", () => finish("ws reject bad host", true, "error"));
  setTimeout(() => finish("ws reject bad host", false, "timeout"), 5000);
});

if (failed) {
  console.log("\nFAILED", failed);
  process.exit(1);
}
console.log("\nALL PASSED");
