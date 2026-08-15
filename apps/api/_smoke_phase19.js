import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  dtl20BetOutcome,
  dtl20MainResult,
  isDtl20Gtype,
} from "./src/services/casinoGamesDt.js";
import {
  card32BetOutcome,
  card32ComputeWinner,
  isCard32Gtype,
  isNotenumGtype,
  notenumBetOutcome,
  notenumEval,
} from "./src/services/casinoGamesCard.js";
import { parseTeenCardToken } from "./src/services/casinoGamesExotic.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect dtl20", isDtl20Gtype("dtl20"));
ok("detect card32", isCard32Gtype("card32eu"));
ok("detect notenum", isNotenumGtype("vnotenum"));

// dtl20: K > 2 > 5 → Dragon
const dtl = "KSS,2HH,5CC";
ok("dtl20 dragon wins", dtl20MainResult("", "", dtl) === 1);
ok(
  "dtl20 winner d won",
  dtl20BetOutcome({ sid: 1, nat: "Winner D" }, "1", "", dtl) === "won"
);
ok(
  "dtl20 winner t lost",
  dtl20BetOutcome({ sid: 21, nat: "Winner T" }, "1", "", dtl) === "lost"
);
ok(
  "dtl20 dragon black won",
  dtl20BetOutcome({ sid: 2, nat: "Black D" }, "", "", dtl) === "won"
);
ok(
  "dtl20 dragon K won",
  dtl20BetOutcome({ sid: 18, nat: "Dragon K" }, "", "", dtl) === "won"
);

// card32: defaults 8,9,10,11 + first round 6,7,8,9 → totals 14,16,18,20 → P11
const c32 = "6SS,7HH,8CC,9DD";
ok("card32 winner sid4", card32ComputeWinner(c32) === 4);
ok(
  "card32 player11 won",
  card32BetOutcome({ sid: 4, nat: "Player 11" }, "4", "", c32) === "won"
);
ok(
  "card32 player8 lost",
  card32BetOutcome({ sid: 1, nat: "Player 8" }, "4", "", c32) === "lost"
);
// eu sides: P8=6 even
ok(
  "card32eu P8 even won",
  card32BetOutcome(
    { sid: 6, nat: "Player 8 Even" },
    "",
    "",
    c32,
    "card32eu"
  ) === "won"
);
ok(
  "card32eu single digit",
  card32BetOutcome(
    { sid: 15 + ((6 + 7 + 8 + 9) % 10) - 1, nat: "Single" },
    "",
    "",
    c32,
    "card32eu"
  ) === "won" ||
    card32BetOutcome(
      { sid: 24, nat: "Single 0" },
      "",
      "",
      c32,
      "card32eu"
    ) === (((6 + 7 + 8 + 9) % 10) === 0 ? "won" : "lost")
);

// notenum: 6 cards
const ne =
  "ASS,2HH,3CC,4DD,5SS,6HH";
const ev = notenumEval(
  ne.split(",").map((t) => parseTeenCardToken(t)).filter(Boolean)
);
ok(
  "notenum bac1>bac2",
  ev && ev.bac_winner === 1,
  JSON.stringify({ bac1: ev?.bac1, bac2: ev?.bac2, w: ev?.bac_winner })
);
ok(
  "notenum odd card1 (A) won",
  notenumBetOutcome({ sid: 1, nat: "Odd Card 1" }, "", "", ne) === "won"
);
ok(
  "notenum red card2 won",
  notenumBetOutcome({ sid: 20, nat: "Red Card 2" }, "", "", ne) === "won"
);
ok(
  "notenum baccarat1 won",
  notenumBetOutcome({ sid: 37, nat: "Baccarat 1" }, "", "", ne) === "won"
);
// tie bac: same bac value
const neTie = "ASS,2HH,7CC,ASS,2DD,7SS";
ok(
  "notenum bac tie half",
  notenumBetOutcome({ sid: 37, nat: "Baccarat 1" }, "", "", neTie) === "half"
);

ok(
  "grade dtl20",
  gradeCasinoBet({ sid: 1, nat: "Winner D" }, "dtl20", "1", "", dtl) === "won"
);
ok(
  "grade card32",
  gradeCasinoBet({ sid: 4, nat: "Player 11" }, "card32", "4", "", c32) ===
    "won"
);
ok(
  "grade notenum half",
  gradeCasinoBet({ sid: 37, nat: "Baccarat 1" }, "notenum", "", "", neTie) ===
    "half"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-19 checks passed");
