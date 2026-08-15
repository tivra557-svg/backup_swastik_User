import { decryptPayload, encryptPayload } from "./src/utils/crypto.js";
import {
  gradeCasinoBet,
  settleCasinoRound,
} from "./src/services/casinoSettle.js";
import {
  worliParseCards,
  worli3SelectionWins,
  worliPanaKind,
  worliIsRon,
} from "./src/services/casinoWorli.js";
import { rewriteGettvResponseBody } from "./src/services/mediaTv.js";
import { apiResponse } from "./src/utils/crypto.js";

const base = "http://127.0.0.1:4960";
let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

// --- unit: worli ---
const cards = worliParseCards("AH,3H,10D");
ok(
  "worli cards",
  cards && cards.ocada === 4 && cards.pana === "013",
  JSON.stringify(cards)
);
ok("worli pana sp", worliPanaKind("013") === "sp");
ok("worli ron", worliIsRon([1, 2, 3]));
ok(
  "worli3 single",
  worli3SelectionWins(
    { nat: "4 single", sid: 1 },
    "4",
    "013  -  4  -  LORDS OPEN",
    "AH,3H,10D"
  ) === true
);

// cricket-style win=0 tie
ok(
  "cricket tie won",
  gradeCasinoBet(
    { sid: 0, nat: "Tie", otype: "back" },
    "cricketv3",
    "0",
    "",
    ""
  ) === "won"
);
ok(
  "cricket team1",
  gradeCasinoBet(
    { sid: 1, nat: "Team A", otype: "back" },
    "superover",
    "1",
    "",
    ""
  ) === "won"
);
ok(
  "lay invert",
  gradeCasinoBet(
    { sid: 1, nat: "Team A", otype: "lay" },
    "superover",
    "1",
    "",
    ""
  ) === "lost"
);

// gettv rewrite
const fake = Buffer.from(
  JSON.stringify(
    apiResponse({
      status: 200,
      data: { url: "https://playg3.example/user/999/live" },
    })
  )
);
const rewritten = rewriteGettvResponseBody(fake, "4", "999");
const inner = decryptPayload(JSON.parse(rewritten.toString()).data);
ok(
  "gettv rewrite",
  inner?.data?.url === "/sport-stream/4/999",
  inner?.data?.url
);

// --- live HTTP ---
const health = await fetch(base + "/api/health").then((r) => r.json());
ok("health", health.ok && health.dbOk);

const egress = await fetch(base + "/api/casino-tv/egress-ip").then((r) => r.json());
const eg = decryptPayload(egress.data);
ok("casino-tv egress", eg?.status === 200 && eg.data && "ip" in eg.data);

const stream = await fetch(base + "/sport-stream/4/1");
const html = await stream.text();
ok(
  "sport-stream html",
  stream.status === 200 && /iframe|Waiting for stream/i.test(html),
  String(stream.status)
);

const nano = await fetch(base + "/nano-ws/stream");
ok("nano-ws http probe", nano.status === 400);

const vid = await fetch(base + "/api/front/casino/video-stream?gtype=teen62");
const vj = await vid.json();
const vinner = decryptPayload(vj.data);
ok(
  "casino video-stream",
  vinner?.status === 200 || vinner?.status === 502,
  String(vinner?.status)
);

console.log(failed ? `\nFAILED ${failed}` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
