import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  dt20BetOutcome,
  dt20MainResult,
  dum10BetOutcome,
  dum10Result,
  isDt20Gtype,
  isDum10Gtype,
  isWarGtype,
  warBetOutcome,
  warWinnersFromCards,
} from "./src/services/casinoGamesDt.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect dt20", isDt20Gtype("dt202"));
ok("detect dum10", isDum10Gtype("vdum10"));
ok("detect war", isWarGtype("war"));

// dt20: Dragon K > Tiger 2
const dt = "KSS,2HH";
ok("dt20 dragon wins", dt20MainResult("", "", dt) === 1);
ok(
  "dt20 dragon won",
  dt20BetOutcome({ sid: 1, nat: "Dragon" }, "1", "", dt) === "won"
);
ok(
  "dt20 tiger lost",
  dt20BetOutcome({ sid: 2, nat: "Tiger" }, "1", "", dt) === "lost"
);
ok(
  "dt20 pair lost",
  dt20BetOutcome({ sid: 4, nat: "Pair" }, "1", "", dt) === "lost"
);
ok(
  "dt20 dragon black won",
  dt20BetOutcome({ sid: 8, nat: "Dragon Black" }, "", "", dt) === "won"
);
ok(
  "dt20 dragon card K won",
  dt20BetOutcome({ sid: 21, nat: "Dragon Card K" }, "", "", dt) === "won"
);
// identical rank+suit → tie; D/T lose
const dtTie = "ASS,ASS";
ok("dt20 tie", dt20MainResult("", "", dtTie) === 3);
ok(
  "dt20 dragon lost on tie",
  dt20BetOutcome({ sid: 1, nat: "Dragon" }, "3", "", dtTie) === "lost"
);
ok(
  "dt20 tie won",
  dt20BetOutcome({ sid: 3, nat: "Tie" }, "3", "", dtTie) === "won"
);
ok(
  "dt20 pair won on same rank",
  dt20BetOutcome({ sid: 4, nat: "Pair" }, "3", "", "ASS,AHH") === "won"
);

// dum10: cards 5,6 → prev=5 target=10 added=6 new=11 → yes
const dum = "5SS,6HH";
const dr = dum10Result("", "", dum);
ok("dum10 yes", dr && dr.yes === true && dr.target === 10, JSON.stringify(dr));
ok(
  "dum10 yes won",
  dum10BetOutcome({ sid: 1, nat: "Next Total 10 or More" }, "1", "", dum) ===
    "won"
);
ok(
  "dum10 no lost",
  dum10BetOutcome({ sid: 2, nat: "No" }, "1", "", dum) === "lost"
);
ok(
  "dum10 red won",
  dum10BetOutcome({ sid: 3, nat: "Red" }, "", "", dum) === "won"
);
ok(
  "dum10 even won",
  dum10BetOutcome({ sid: 5, nat: "Even" }, "", "", dum) === "won"
);

// war: P1=K beats dealer=Q; P2=3 loses; …
const war =
  "KSS,3HH,4CC,5DD,6SS,7HH,QCC";
const winners = warWinnersFromCards(war);
ok(
  "war winners include 1 only among low",
  Array.isArray(winners) && winners.includes(1) && !winners.includes(2),
  JSON.stringify(winners)
);
ok(
  "war winner1 won",
  warBetOutcome({ sid: 1, nat: "Winner 1" }, "", "", war) === "won"
);
ok(
  "war winner2 lost",
  warBetOutcome({ sid: 11, nat: "Winner 2" }, "", "", war) === "lost"
);
ok(
  "war black1 won",
  warBetOutcome({ sid: 2, nat: "Black 1" }, "", "", war) === "won"
);
ok(
  "war red1 lost",
  warBetOutcome({ sid: 3, nat: "Red 1" }, "", "", war) === "lost"
);

ok(
  "grade dt20",
  gradeCasinoBet({ sid: 1, nat: "Dragon" }, "dt20", "1", "", dt) === "won"
);
ok(
  "grade dum10",
  gradeCasinoBet({ sid: 1, nat: "Yes" }, "dum10", "1", "", dum) === "won"
);
ok(
  "grade war",
  gradeCasinoBet({ sid: 1, nat: "Winner 1" }, "war", "", "", war) === "won"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-17 checks passed");
