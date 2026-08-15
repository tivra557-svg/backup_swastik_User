import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  aaaBetOutcome,
  aaaMainWinner,
  isAaaGtype,
  isTrioGtype,
  trioBetOutcome,
  trioEval,
  trioParseHand,
} from "./src/services/casinoGamesAaa.js";
import { dt6BetOutcome, isDt6Gtype } from "./src/services/casinoGamesDt.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect dt6", isDt6Gtype("dt6"));
ok("detect aaa", isAaaGtype("vaaa2"));
ok("detect trio", isTrioGtype("vtrio"));

// dt6: Dragon K > Tiger 2; pair on same rank
const dt = "KSS,2HH";
ok(
  "dt6 dragon won",
  dt6BetOutcome({ sid: 1, nat: "Dragon" }, "1", "", dt) === "won"
);
ok(
  "dt6 tiger lost",
  dt6BetOutcome({ sid: 2, nat: "Tiger" }, "1", "", dt) === "lost"
);
ok(
  "dt6 dragon spade won",
  dt6BetOutcome({ sid: 8, nat: "Dragon Spade" }, "", "", dt) === "won"
);
ok(
  "dt6 pair same rank",
  dt6BetOutcome({ sid: 3, nat: "Pair" }, "", "", "ASS,AHH") === "won"
);

// aaa: card 5 → Amar; under 7 won; card 7 → half
ok("aaa amar from 5", aaaMainWinner("", "", "5HH") === 1);
ok(
  "aaa amar won",
  aaaBetOutcome({ sid: 1, nat: "Amar" }, "1", "Amar#5#Red", "5HH") === "won"
);
ok(
  "aaa under7 won",
  aaaBetOutcome({ sid: 21, nat: "Under 7" }, "", "Amar#5#Red", "5HH") === "won"
);
ok(
  "aaa under7 half on 7",
  aaaBetOutcome({ sid: 21, nat: "Under 7" }, "", "Akbar#7#Black", "7SS") ===
    "half"
);
ok(
  "aaa odd on 5",
  aaaBetOutcome({ sid: 5, nat: "Odd" }, "", "Amar#5#Red", "5HH") === "won"
);
ok(
  "aaa card 5",
  aaaBetOutcome({ sid: 12, nat: "Card 5" }, "", "Amar#5#Red", "5HH") === "won"
);
ok(
  "aaa anthony on K",
  aaaBetOutcome({ sid: 3, nat: "Anthony" }, "3", "", "KSS") === "won"
);

// trio: 9S 8H 7C = straight 24 session; two red? 1 red → two black
const trioHand = "9SS,8HH,7CC";
const hand = trioParseHand(trioHand);
const ev = trioEval(hand);
ok(
  "trio eval session+straight",
  ev && ev.session21 && ev.straight && !ev.flush,
  JSON.stringify(ev)
);
ok(
  "trio session won",
  trioBetOutcome({ sid: 1, nat: "Session", odds: 21 }, "", "", trioHand) ===
    "won"
);
ok(
  "trio straight won",
  trioBetOutcome({ sid: 10, nat: "Straight" }, "", "", trioHand) === "won"
);
ok(
  "trio two black won",
  trioBetOutcome({ sid: 5, nat: "Two Black" }, "", "", trioHand) === "won"
);
ok(
  "trio flush lost",
  trioBetOutcome({ sid: 9, nat: "Flush" }, "", "", trioHand) === "lost"
);
const sf = "ASS,2SS,3SS";
ok(
  "trio straight flush",
  trioBetOutcome({ sid: 12, nat: "Straight Flush" }, "", "", sf) === "won"
);
ok(
  "trio judge 124",
  trioBetOutcome({ sid: 2, nat: "1 2 4" }, "", "", sf) === "won"
);

ok(
  "grade dt6",
  gradeCasinoBet({ sid: 1, nat: "Dragon" }, "dt6", "1", "", dt) === "won"
);
ok(
  "grade aaa half",
  gradeCasinoBet({ sid: 21, nat: "Under 7" }, "aaa", "", "Akbar#7", "7SS") ===
    "half"
);
ok(
  "grade trio",
  gradeCasinoBet({ sid: 1, nat: "Session" }, "trio", "", "", trioHand) ===
    "won"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-18 checks passed");
