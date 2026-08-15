import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import { ab4BetOutcome, isAb4Gtype } from "./src/services/casinoGamesNiche.js";
import {
  goalBetOutcome,
  goal2ParseResult,
  isGoalFamilyGtype,
} from "./src/services/casinoGamesGoal.js";
import {
  isLucky15Gtype,
  lucky15BetOutcome,
  lucky15ResolveWin,
} from "./src/services/casinoGamesMeter.js";
import {
  isSuperoverGtype,
  superoverBetOutcome,
  superoverFancySelectionWon,
  superoverInningsRuns,
  superoverResultTotals,
} from "./src/services/casinoGamesSuperover.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect ab4", isAb4Gtype("ab4"));
ok("detect goal", isGoalFamilyGtype("goal2"));
ok("detect lucky15", isLucky15Gtype("lucky15"));
ok("detect superover", isSuperoverGtype("superover2"));

// ab4: Andar-first — index0=Andar. Bet Andar A, first A on Andar → won
// Shoe: ASS (andar), 2HH (bahar), 3CC...
ok(
  "ab4 andar A won",
  ab4BetOutcome({ sid: 1, nat: "Andar A", otype: "back", oname: "n0" }, "", "", "ASS,2HH") ===
    "won"
);
// Bet Bahar A, first A is Andar → lose80
ok(
  "ab4 bahar A lose80",
  ab4BetOutcome({ sid: 21, nat: "Bahar A", otype: "back", oname: "n0" }, "", "", "ASS,2HH") ===
    "lose80"
);
// First A on Bahar — Andar A → lose80
ok(
  "ab4 andar A lose80 opp",
  ab4BetOutcome(
    { sid: 1, nat: "Andar A", otype: "back", oname: "n0" },
    "",
    "",
    "2HH,ASS"
  ) === "lose80"
);

// goal2: win=3 player, rdesc Player#Shot Goal
ok(
  "goal2 parse",
  JSON.stringify(goal2ParseResult("3", "Lewandowski#Shot Goal", "", "goal2")) ===
    "[3,21]"
);
ok(
  "goal2 player won",
  goalBetOutcome({ sid: 3, nat: "Player 3", otype: "back" }, "3", "P3#Shot Goal", "", "goal2") ===
    "won"
);
ok(
  "goal2 method shot won",
  goalBetOutcome({ sid: 21, nat: "Shot Goal", otype: "back" }, "3", "P3#Shot Goal", "", "goal2") ===
    "won"
);
ok(
  "goal2 combo won",
  goalBetOutcome(
    { sid: 321, nat: "P3 Shot", otype: "back" },
    "3",
    "P3#Shot Goal",
    "",
    "goal2"
  ) === "won"
);
ok(
  "goal no-goal",
  goalBetOutcome({ sid: 10, nat: "No Goal", otype: "back" }, "10", "No Goal", "", "goal") ===
    "won"
);

// lucky15
ok("lucky15 resolve W", lucky15ResolveWin("", "", "W") === "6");
ok("lucky15 resolve 4", lucky15ResolveWin("", "", "4") === "4");
ok(
  "lucky15 wicket won",
  lucky15BetOutcome({ sid: 6, nat: "Wicket" }, "", "", "W") === "won"
);
ok(
  "lucky15 4 runs won",
  lucky15BetOutcome({ sid: 4, nat: "4 Runs" }, "", "4 Runs", "") === "won"
);
ok(
  "lucky15 0 lost on 4",
  lucky15BetOutcome({ sid: 1, nat: "0 Runs" }, "", "", "4") === "lost"
);

// superover
ok(
  "superover totals",
  JSON.stringify(superoverResultTotals("IND(IND : 10 | AUS : 8)")) ===
    '{"IND":10,"AUS":8}'
);
ok(
  "superover innings runs",
  superoverInningsRuns("A|2|4|K", "superover2") === 7
);
ok(
  "superover tie fancy won",
  superoverFancySelectionWon("TIE", { win: "0", otype: "back" }) === true
);
ok(
  "superover ENG won",
  superoverBetOutcome(
    { sid: 1, nat: "ENG", otype: "back" },
    "1",
    "ENG(ENG : 12 | RSA : 8)",
    "",
    "superover"
  ) === "won"
);
ok(
  "superover RSA lost on tie",
  superoverBetOutcome(
    { sid: 2, nat: "RSA", otype: "back" },
    "0",
    "",
    "",
    "superover"
  ) === "lost"
);
ok(
  "superover over run",
  superoverFancySelectionWon("1 over run IND", {
    rdesc: "IND(IND : 10 | AUS : 8)",
    oddsLine: 9,
    otype: "back",
    gtype: "superover2",
  }) === true
);
ok(
  "superover ball wicket",
  superoverFancySelectionWon("0.2 Over Wicket IND", {
    card: "A|K|2",
    otype: "back",
    gtype: "superover2",
  }) === true
);

ok(
  "grade ab4 lose80",
  gradeCasinoBet(
    { sid: 21, nat: "Bahar A", otype: "back", oname: "n0" },
    "ab4",
    "",
    "",
    "ASS,2HH"
  ) === "lose80"
);
ok(
  "grade goal2",
  gradeCasinoBet(
    { sid: 3, nat: "Player 3", otype: "back" },
    "goal2",
    "3",
    "P3#Shot Goal",
    ""
  ) === "won"
);
ok(
  "grade lucky15",
  gradeCasinoBet({ sid: 6, nat: "Wicket", otype: "back" }, "lucky15", "", "", "W") ===
    "won"
);
ok(
  "grade superover",
  gradeCasinoBet(
    { sid: 1, nat: "ENG", otype: "back" },
    "superover",
    "1",
    "",
    ""
  ) === "won"
);

if (failed) {
  console.log(`\n${failed} phase-27 check(s) failed`);
  process.exit(1);
}
console.log("\nAll phase-27 checks passed");
