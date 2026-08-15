import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  isPatti2Gtype,
  isQueenGtype,
  isTeensinGtype,
  patti2BetOutcome,
  patti2CompareMain,
  patti2ParseHands,
  queenBetOutcome,
  teensinBetOutcome,
  teensinColorPlusKind,
  teensinColorPlusOdds,
  teensinCompareMain,
  teensinParseHands,
} from "./src/services/casinoGamesPatti.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect patti2", isPatti2Gtype("vpatti2"));
ok("detect teensin", isTeensinGtype("teensin"));
ok("detect queen", isQueenGtype("vqueen"));

// patti2: A has pair of Aces vs B high — A wins
const p2 = "ASS,2HH,AHH,3CC";
const hands = patti2ParseHands(p2);
ok("patti2 parse", Boolean(hands));
ok("patti2 A wins pair", patti2CompareMain(hands[0], hands[1]) === 1);
ok(
  "patti2 player a won",
  patti2BetOutcome({ sid: 1, nat: "Player A" }, "1", "", p2) === "won"
);
ok(
  "patti2 baccarat",
  patti2BetOutcome({ sid: 5, nat: "Baccarat A" }, "", "", p2) === "won" ||
    patti2BetOutcome({ sid: 5, nat: "Baccarat A" }, "", "", p2) === "lost"
);
// tie main → void: same colour sequence strength... use identical cards
const p2tie = "ASS,AHH,2SS,2HH";
ok(
  "patti2 push void",
  (() => {
    const h = patti2ParseHands(p2tie);
    // A: A+2 same? ASS,2SS colour; B: AHH,2HH colour — both colour A-2
    return patti2CompareMain(h[0], h[1]) === 0;
  })()
);
ok(
  "patti2 void outcome",
  patti2BetOutcome({ sid: 1, nat: "Player A" }, "", "", p2tie) === "void"
);

// teensin: 6 cards A1 B1 A2 B2 A3 B3
const ts = "2SS,3HH,4CC,5DD,6SS,7HH";
const th = teensinParseHands(ts);
ok("teensin parse", Boolean(th));
ok(
  "teensin bac B higher",
  teensinCompareMain(th[0], th[1]) === 2,
  String(teensinCompareMain(th[0], th[1]))
);
ok(
  "teensin player b won",
  teensinBetOutcome({ sid: 2, nat: "Player B" }, "2", "", ts) === "won"
);
ok(
  "teensin lucky9 lost",
  teensinBetOutcome({ sid: 9, nat: "Lucky 9" }, "", "", ts) === "lost"
);
const tsSeq = "2SS,3HH,3CC,4DD,4HH,5SS";
ok(
  "teensin color plus A seq",
  teensinColorPlusKind(teensinParseHands(tsSeq)[0]) === "seq"
);
ok(
  "teensin cp odds 2",
  teensinColorPlusOdds({ sid: 7, nat: "Color Plus A" }, "", "", tsSeq) === 2
);
ok(
  "teensin push void identical",
  teensinBetOutcome(
    { sid: 1, nat: "Player A" },
    "0",
    "Tie",
    "2SS,2HH,3CC,3DD,4SS,4HH"
  ) === "void"
);

// queen: win sid
ok(
  "queen total0 won via win",
  queenBetOutcome({ sid: 1, nat: "Total 0" }, "1", "", "") === "won"
);
ok(
  "queen total1 lost",
  queenBetOutcome({ sid: 2, nat: "Total 1" }, "1", "", "") === "lost"
);

ok(
  "grade patti2",
  gradeCasinoBet({ sid: 1, nat: "Player A" }, "patti2", "1", "", p2) === "won"
);
ok(
  "grade teensin",
  gradeCasinoBet({ sid: 2, nat: "Player B" }, "teensin", "2", "", ts) === "won"
);
ok(
  "grade queen",
  gradeCasinoBet({ sid: 1, nat: "Total 0" }, "queen", "1", "", "") === "won"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-21 checks passed");
