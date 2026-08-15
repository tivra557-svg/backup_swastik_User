import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  ab3BetOutcome,
  baccaratBetOutcome,
  baccaratParseDeal,
  isAb3Gtype,
  isBaccaratGtype,
  isRace20Gtype,
  race20BetOutcome,
  race20Simulate,
} from "./src/services/casinoGamesNiche.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect ab3", isAb3Gtype("ab3"));
ok("detect race20", isRace20Gtype("race20"));
ok("detect baccarat", isBaccaratGtype("pbaccarat"));

// ab3: Bahar first card A → bahar A wins; after=0
ok(
  "ab3 bahar A win25",
  ab3BetOutcome(
    { sid: 21, nat: "Bahar A", oname: "n0", otype: "back" },
    "",
    "",
    "ASS,2DD,3HH"
  ) === "win25"
);
ok(
  "ab3 andar A lost on bahar hit",
  ab3BetOutcome(
    { sid: 1, nat: "Andar A", oname: "n0", otype: "back" },
    "",
    "",
    "ASS,2DD"
  ) === "lost"
);
// Andar A hits on card 2 (index 1)
ok(
  "ab3 andar A won",
  ab3BetOutcome(
    { sid: 1, nat: "Andar A", oname: "n0", otype: "back" },
    "",
    "",
    "2DD,ASS,3HH"
  ) === "won"
);

const raceCard =
  "ASS,2HH,3CC,4DD,5SS,6HH,7CC,8DD,9SS,10HH,JCC,QDD,2SS,3HH,4CC";
// Need 5 of one suit — build pure spade race
const raceSpade = "ASS,2SS,3SS,4SS,5SS,6HH";
const sim = race20Simulate(raceSpade);
ok("race20 sim winner spade", sim && sim.winner === 1, JSON.stringify(sim));
ok(
  "race20 spade won",
  race20BetOutcome({ sid: 1, nat: "K of Spade", odds: 2 }, "1", "", raceSpade) ===
    "won"
);
ok(
  "race20 win with 5",
  race20BetOutcome({ sid: 7, nat: "Win with 5" }, "1", "", raceSpade) === "won"
);
ok(
  "race20 total points",
  race20BetOutcome(
    { sid: 5, nat: "Total Points", odds: 10 },
    "1",
    "",
    raceSpade
  ) === "won"
);

// Baccarat: P=ASS,7DD B=2HH,3CC → player 1+7=8 natural, banker 2+3=5 → player
const bac = "ASS,2HH,7DD,3CC,1,1";
ok("bac parse", Boolean(baccaratParseDeal(bac)));
ok(
  "bac player won",
  baccaratBetOutcome({ sid: 1, nat: "Player" }, "1", "", bac) === "won"
);
ok(
  "bac banker lost",
  baccaratBetOutcome({ sid: 2, nat: "Banker" }, "1", "", bac) === "lost"
);
// Banker 6 halfwin: P=2SS,3HH B=ASS,5DD → P5 B6
const bac6 = "2SS,ASS,3HH,5DD,1,1";
ok(
  "bac banker halfwin",
  baccaratBetOutcome({ sid: 2, nat: "Banker" }, "2", "", bac6) === "halfwin"
);
ok(
  "bac tie push player",
  baccaratBetOutcome(
    { sid: 1, nat: "Player" },
    "3",
    "Tie Game",
    "ASS,AHH,2DD,2CC,1,1"
  ) === "void"
);

ok(
  "grade ab3",
  gradeCasinoBet(
    { sid: 21, nat: "Bahar A", oname: "n0", otype: "back" },
    "ab3",
    "",
    "",
    "ASS,2DD"
  ) === "win25"
);
ok(
  "grade race20",
  gradeCasinoBet(
    { sid: 1, nat: "Spade", otype: "back" },
    "race20",
    "1",
    "",
    raceSpade
  ) === "won"
);
ok(
  "grade bac halfwin",
  gradeCasinoBet(
    { sid: 2, nat: "Banker", otype: "back" },
    "baccarat",
    "2",
    "",
    bac6
  ) === "halfwin"
);

if (failed) {
  console.log("\nFAILED", failed);
  process.exit(1);
}
console.log("\nALL PASSED");
