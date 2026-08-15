import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  isPoker6Gtype,
  isPoker20Gtype,
  isPoisonGtype,
  isTeen9Gtype,
  poker6BetOutcome,
  poker6WinnersAndCat,
  poker20BetOutcome,
  poisonBetOutcome,
  poisonMainWinner,
  teen9BetOutcome,
  teen9MainWinner,
  teen9ParseHands,
} from "./src/services/casinoGamesPoker.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect poker20", isPoker20Gtype("poker20"));
ok("detect poker6", isPoker6Gtype("poker6"));
ok("detect teen9", isTeen9Gtype("teen9"));
ok("detect poison", isPoisonGtype("poison20"));

// poker20: same deal as poker — A SF wins
const pk = "ASS,KSS,2HH,2DD,QSS,JSS,10SS,9SS,8CC";
ok(
  "poker20 A winner",
  poker20BetOutcome({ sid: 11, nat: "Winner A" }, "1", "", pk) === "won"
);
ok(
  "poker20 B lost",
  poker20BetOutcome({ sid: 21, nat: "Winner B" }, "1", "", pk) === "lost"
);
ok(
  "poker20 A SF side",
  poker20BetOutcome({ sid: 19, nat: "Straight Flush A" }, "", "", pk) === "won"
);
ok(
  "poker20 A pair side lost",
  poker20BetOutcome({ sid: 12, nat: "One Pair A" }, "", "", pk) === "lost"
);

// poker6: P1 pocket AA + board A → trips; keep others from making better
const p6 =
  "ASS,2HH,3CC,4DD,5SS,6HH," +
  "AHH,8CC,10DD,QSS,KHH,7CC," +
  "ACC,9DD,JSS,2CC,3HH";
const wcat = poker6WinnersAndCat(p6);
ok(
  "poker6 P1 wins",
  wcat && wcat[0].length === 1 && wcat[0][0] === 1,
  JSON.stringify(wcat)
);
ok(
  "poker6 player1 won",
  poker6BetOutcome({ sid: 11, nat: "Player 1" }, "", "", p6) === "won"
);
ok(
  "poker6 player2 lost",
  poker6BetOutcome({ sid: 12, nat: "Player 2" }, "", "", p6) === "lost"
);

// teen9: tiger trio vs others high
const t9 =
  "ASS,2HH,3CC,AHH,4DD,5SS,ACC,6HH,7CC"; // T=AAA trio, L=2,4,6, D=3,5,7
ok("teen9 parse", Boolean(teen9ParseHands(t9)));
ok("teen9 tiger wins", teen9MainWinner("", "", t9) === 1);
ok(
  "teen9 tiger winner won",
  teen9BetOutcome({ sid: 11, nat: "Tiger Winner" }, "1", "", t9) === "won"
);
ok(
  "teen9 tiger trio won",
  teen9BetOutcome({ sid: 15, nat: "Tiger Trio" }, "", "", t9) === "won"
);

// poison: poison=7, A has 7 → A loses → B wins
const po = "7SS,7HH,2CC,3DD,4SS,5HH,6CC";
ok("poison B wins", poisonMainWinner("", "", po) === 2);
ok(
  "poison player b won",
  poisonBetOutcome({ sid: 2, nat: "Player B" }, "", "", po) === "won"
);
ok(
  "poison odd won",
  poisonBetOutcome({ sid: 4, nat: "Poison Odd" }, "", "", po) === "won"
);
ok(
  "poison black won",
  poisonBetOutcome({ sid: 6, nat: "Poison Black" }, "", "", po) === "won"
);

ok(
  "grade poker20",
  gradeCasinoBet({ sid: 11, nat: "Winner A" }, "poker20", "1", "", pk) ===
    "won"
);
ok(
  "grade poker6",
  gradeCasinoBet({ sid: 11, nat: "Player 1" }, "poker6", "", "", p6) === "won"
);
ok(
  "grade teen9",
  gradeCasinoBet({ sid: 11, nat: "Tiger Winner" }, "teen9", "1", "", t9) ===
    "won"
);
ok(
  "grade poison",
  gradeCasinoBet({ sid: 2, nat: "Player B" }, "poison", "", "", po) === "won"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-23 checks passed");
