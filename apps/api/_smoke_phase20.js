import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import { parseTeenCardToken } from "./src/services/casinoGamesExotic.js";
import {
  isTeen1Gtype,
  isTeen120Gtype,
  isTrapGtype,
  teen1BetOutcome,
  teen120BetOutcome,
  teen120Compare,
  trapBetOutcome,
  trapSimulate,
} from "./src/services/casinoGamesTrap.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect teen120", isTeen120Gtype("vteen120"));
ok("detect teen1", isTeen1Gtype("teen1"));
ok("not teen120 as teen1", !isTeen1Gtype("teen120"));
ok("detect trap", isTrapGtype("vtrap"));

const t120 = "ASS,KHH";
const p = parseTeenCardToken("ASS");
const d = parseTeenCardToken("KHH");
ok("teen120 compare player", teen120Compare(p, d) === 1);
ok(
  "teen120 player won",
  teen120BetOutcome({ sid: 1, nat: "Player" }, "1", "", t120) === "won"
);
ok(
  "teen120 dealer lost",
  teen120BetOutcome({ sid: 2, nat: "Dealer" }, "1", "", t120) === "lost"
);
const t120tie = "ASS,ASS";
ok(
  "teen120 player lost on tie",
  teen120BetOutcome({ sid: 1, nat: "Player" }, "3", "", t120tie) === "lost"
);
ok(
  "teen120 tie won",
  teen120BetOutcome({ sid: 3, nat: "Tie" }, "3", "", t120tie) === "won"
);
ok(
  "teen120 pair won",
  teen120BetOutcome({ sid: 4, nat: "Pair" }, "3", "", "ASS,AHH") === "won"
);

ok(
  "teen1 push on tie",
  teen1BetOutcome({ sid: 1, nat: "Player" }, "0", "", t120tie) === "void"
);
ok(
  "teen1 player won",
  teen1BetOutcome({ sid: 1, nat: "Player" }, "1", "", t120) === "won"
);
ok(
  "teen1 7 up player half",
  teen1BetOutcome({ sid: 3, nat: "7 Up Player" }, "", "", "7SS,KHH") === "half"
);
ok(
  "teen1 7 down player won on A",
  teen1BetOutcome({ sid: 4, nat: "7 Down Player" }, "", "", t120) === "won"
);

const trap = "9SS,2HH,8CC";
const sim = trapSimulate(trap);
ok(
  "trap A wins by score",
  sim && sim.winner === 1 && sim.score_a >= 16,
  JSON.stringify(sim)
);
ok(
  "trap player a won",
  trapBetOutcome({ sid: 1, nat: "Player A" }, "1", "", trap) === "won"
);
const trapA = "5SS,2HH,9CC";
ok(
  "trap A trapped → B wins",
  trapBetOutcome({ sid: 2, nat: "Player B" }, "", "", trapA) === "won"
);
ok(
  "trap card1 high won",
  trapBetOutcome(
    { sid: 3, nat: "Card 1 High", etid: 1 },
    "",
    "",
    trap
  ) === "won"
);
ok(
  "trap card1 jqk lost",
  trapBetOutcome({ sid: 17, nat: "JQK Card 1" }, "", "", trap) === "lost"
);
ok(
  "trap jqk on J",
  trapBetOutcome({ sid: 17, nat: "JQK" }, "", "", "JSS,2HH") === "won"
);

ok(
  "grade teen120",
  gradeCasinoBet({ sid: 1, nat: "Player" }, "teen120", "1", "", t120) === "won"
);
ok(
  "grade teen1 void",
  gradeCasinoBet({ sid: 1, nat: "Player" }, "teen1", "0", "", t120tie) ===
    "void"
);
ok(
  "grade trap",
  gradeCasinoBet({ sid: 1, nat: "Player A" }, "trap", "1", "", trap) === "won"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-20 checks passed");
