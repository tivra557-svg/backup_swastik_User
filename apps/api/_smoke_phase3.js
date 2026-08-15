import { decryptPayload, encryptPayload } from "./src/utils/crypto.js";
import {
  marketWinningSids,
  processGamedataMarkets,
  settleSportsMarketBets,
  storeSportBoard,
  validateSportPlaceAgainstBoard,
} from "./src/services/sportsSettle.js";

const base = "http://127.0.0.1:4960";
let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

async function post(path, body, tok) {
  const headers = { "Content-Type": "application/json" };
  if (tok) headers.Authorization = "Bearer " + tok;
  const r = await fetch(base + "/api/front/" + path, {
    method: "POST",
    headers,
    body: body == null ? "{}" : JSON.stringify(body),
  });
  const j = await r.json();
  return decryptPayload(j.data);
}

// unit: never-again suspended flash
const flash = {
  status: "SUSPENDED",
  gscode: 1,
  mname: "MATCH_ODDS",
  section: [
    { sid: 1, gstatus: "SUSPENDED" },
    { sid: 2, gstatus: "ACTIVE" },
    { sid: 3, gstatus: "SUSPENDED" },
  ],
};
ok("never-again SUSPENDED flash", marketWinningSids(flash) === null);

const closedWinner = {
  status: "CLOSED",
  gscode: 0,
  mname: "MATCH_ODDS",
  section: [
    { sid: 1, gstatus: "WINNER" },
    { sid: 2, gstatus: "SUSPENDED" },
  ],
};
const wins = marketWinningSids(closedWinner);
ok("CLOSED+WINNER", wins && wins.has(1) && wins.size === 1, [...(wins || [])]);

const demo = await post("demo-login", {});
const tok = demo.data.token;
ok("demo", !!tok);

storeSportBoard("p3g", 4, [
  {
    mid: 55,
    status: "OPEN",
    gscode: 1,
    min: 100,
    max: 500,
    mname: "MATCH_ODDS",
    section: [{ sid: 1, gscode: 1, gstatus: "ACTIVE", min: 100, max: 500 }],
  },
]);
const rej = validateSportPlaceAgainstBoard(
  { gmid: "p3g", etid: 4, mid: 55, sid: 1, min: 10, max: 5000 },
  50
);
ok("gscode min reject", rej && rej.msg.includes("Min Max"), rej?.msg);

const okStake = validateSportPlaceAgainstBoard(
  { gmid: "p3g", etid: 4, mid: 55, sid: 1 },
  100
);
ok("gscode allow", okStake === null);

const pb = await post(
  "placebet",
  {
    data: encryptPayload({
      amount: 100,
      uRate: 2.0,
      betType: "back",
      gType: "match",
      gameId: "p3settle",
      marketId: 77,
      sectionId: 1,
      etid: 4,
      sectionName: "Alpha",
      marketName: "MATCH_ODDS",
      eventName: "Phase3",
      min: 10,
      max: 5000,
    }),
  },
  tok
);
ok("placebet", pb.status === 200, `exp=${pb.data?.exp}`);

const n = await settleSportsMarketBets("p3settle", 77, new Set([1]));
ok("sports settle win", n >= 1, `n=${n}`);

const ud = await post("userdata", {}, tok);
ok("bal after win", ud.data?.bal > 1500, `bal=${ud.data?.bal}`);

// process gamedata path
storeSportBoard("p3g2", 4, []);
const n2 = await processGamedataMarkets(
  [
    {
      mid: 88,
      status: "CLOSED",
      gscode: 0,
      mname: "MATCH_ODDS",
      section: [
        { sid: 1, gstatus: "WINNER" },
        { sid: 2, gstatus: "SUSPENDED" },
      ],
    },
  ],
  { gmid: "p3g2", etid: 4 }
);
ok("processGamedata no open bets", n2 === 0);

console.log(failed ? `\nRESULT: ${failed} FAILED` : "\nRESULT: ALL PASSED");
process.exit(failed ? 1 : 0);
