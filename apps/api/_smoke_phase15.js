import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  ab20BetOutcome,
  baccarat2BetOutcome,
  isAb20Gtype,
  isBaccarat2Gtype,
  isRace17Gtype,
  race17BetOutcome,
  race17Simulate,
} from "./src/services/casinoGamesNiche.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect ab20", isAb20Gtype("ab20"));
ok("detect race17", isRace17Gtype("vrace17"));
ok("detect baccarat2", isBaccarat2Gtype("baccarat2"));
ok("not baccarat", !isBaccarat2Gtype("baccarat"));

// ab20: first card ASS → bahar A win25; andar A lost
ok(
  "ab20 bahar A win25",
  ab20BetOutcome(
    { sid: 21, nat: "Bahar A", otype: "back" },
    "1",
    "21",
    "ASS,2DD,3HH"
  ) === "win25"
);
ok(
  "ab20 andar A lost",
  ab20BetOutcome(
    { sid: 1, nat: "Andar A", otype: "back" },
    "1",
    "21",
    "ASS,2DD"
  ) === "lost"
);
ok(
  "ab20 andar A won",
  ab20BetOutcome(
    { sid: 1, nat: "Andar A", otype: "back" },
    "",
    "",
    "2DD,ASS,3HH"
  ) === "won"
);
ok(
  "ab20 lay flips win",
  ab20BetOutcome(
    { sid: 21, nat: "Bahar A", otype: "lay" },
    "1",
    "21",
    "ASS,2DD"
  ) === "lost"
);

// race17: 9+8 = 17 in 2 cards
const r17 = "9SS,8HH,1,1,1";
const sim = race17Simulate(r17);
ok("race17 sim reached", sim && sim.reached === true && sim.n === 2, JSON.stringify(sim));
ok(
  "race17 main won",
  race17BetOutcome({ sid: 1, nat: "Race to 17" }, "1", "", r17) === "won"
);
ok(
  "race17 big card-1 won",
  race17BetOutcome({ sid: 2, nat: "Big Card - 1" }, "1", "", r17) === "won"
);
ok(
  "race17 zero card-1 lost",
  race17BetOutcome({ sid: 7, nat: "Zero Card - 1" }, "1", "", r17) === "lost"
);
ok(
  "race17 any zero lost",
  race17BetOutcome({ sid: 12, nat: "Any Zero" }, "1", "", r17) === "lost"
);
ok(
  "race17 big card-3 void",
  race17BetOutcome({ sid: 4, nat: "Big Card - 3" }, "1", "", r17) === "void"
);
// A=1 +2+3+4 +10=0 → total 10 after 5 cards
const r17lose = "ASS,2HH,3CC,4DD,10SS";
ok(
  "race17 main lost",
  race17BetOutcome({ sid: 1, nat: "Race to 17" }, "0", "", r17lose) === "lost"
);

// baccarat2: player natural 8
const bac = "ASS,2HH,7DD,3CC,1,1";
ok(
  "bac2 player won",
  baccarat2BetOutcome({ sid: 1, nat: "Player" }, "1", "", bac) === "won"
);
ok(
  "bac2 score 8 won",
  baccarat2BetOutcome({ sid: 9, nat: "Score 8" }, "1", "", bac) === "won"
);
ok(
  "bac2 score 9 lost",
  baccarat2BetOutcome({ sid: 10, nat: "Score 9" }, "1", "", bac) === "lost"
);
const bac6 = "2SS,ASS,3HH,5DD,1,1";
ok(
  "bac2 banker halfwin",
  baccarat2BetOutcome({ sid: 2, nat: "Banker" }, "2", "", bac6) === "halfwin"
);
ok(
  "bac2 tie score lost",
  baccarat2BetOutcome(
    { sid: 8, nat: "Score 7" },
    "3",
    "Tie Game#-#0",
    "ASS,AHH,2DD,2CC,1,1"
  ) === "lost"
);

ok(
  "grade ab20",
  gradeCasinoBet(
    { sid: 21, nat: "Bahar A", otype: "back" },
    "ab20",
    "1",
    "21",
    "ASS,2DD"
  ) === "win25"
);
ok(
  "grade race17",
  gradeCasinoBet({ sid: 1, nat: "Race to 17" }, "race17", "1", "", r17) ===
    "won"
);
ok(
  "grade baccarat2 halfwin",
  gradeCasinoBet({ sid: 2, nat: "Banker" }, "baccarat2", "2", "", bac6) ===
    "halfwin"
);
ok(
  "grade baccarat2 lay halfwin → lost",
  gradeCasinoBet(
    { sid: 2, nat: "Banker", otype: "lay" },
    "baccarat2",
    "2",
    "",
    bac6
  ) === "lost"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-15 checks passed");
