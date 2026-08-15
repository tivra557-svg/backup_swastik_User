import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  dolidanaBetOutcome,
  dolidanaDiceKind,
  isDolidanaGtype,
  isJoker20Gtype,
  isJokerTeenGtype,
  isTeenuniqueGtype,
  joker20BetOutcome,
  joker20MainWinner,
  jokerTeenBetOutcome,
  jokerTeenMainWinner,
  parseDolidanaDice,
  teenuniqueBetOutcome,
  teenuniqueParseCards,
  teenuniqueParseSelection,
} from "./src/services/casinoGamesUnique.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect teenunique", isTeenuniqueGtype("teenunique"));
ok("detect joker120", isJokerTeenGtype("joker120"));
ok("detect joker1", isJokerTeenGtype("joker1"));
ok("joker20 not joker-teen", !isJokerTeenGtype("joker20"));
ok("detect joker20", isJoker20Gtype("joker20"));
ok("detect dolidana", isDolidanaGtype("dolidana"));

// teenunique: positions 0,1,2 = AAA trio vs remaining high cards
const tu = "ASS,AHH,ACC,KSS,QHH,JCC";
ok("teenunique parse cards", Boolean(teenuniqueParseCards(tu)));
ok(
  "teenunique sel from nat",
  JSON.stringify(teenuniqueParseSelection({ nat: "012", sid: 12 })) ===
    "[0,1,2]"
);
ok(
  "teenunique 012 won",
  teenuniqueBetOutcome({ sid: 12, nat: "012" }, "0", "", tu) === "won"
);
ok(
  "teenunique 345 lost",
  teenuniqueBetOutcome({ sid: 345, nat: "345" }, "0", "", tu) === "lost"
);

// joker120: A has two wild 10s → trio; B has junk. Bet A with joker rank 10 (sid 100)
const jk = "10SS,2HH,10HH,3CC,ASS,4DD"; // A: 10,10,A  B: 2,3,4
ok(
  "joker teen A wild10 wins",
  jokerTeenMainWinner("", "", jk, 10) === 1,
  String(jokerTeenMainWinner("", "", jk, 10))
);
ok(
  "joker120 A@10 won",
  jokerTeenBetOutcome({ sid: 100, nat: "Player A" }, "", "", jk) === "won"
);
ok(
  "joker120 B@10 lost",
  jokerTeenBetOutcome({ sid: 101, nat: "Player B" }, "", "", jk) === "lost"
);

// joker20: dealer joker 7 + A flush vs B high — A wins; side on joker black
const j20 = "7SS,ASS,2HH,KSS,3CC,QSS,4DD"; // joker7S, A: A/K/Q spades flush, B: 2,3,4
ok("joker20 A wins", joker20MainWinner("", "", j20) === 1);
ok(
  "joker20 player a won",
  joker20BetOutcome({ sid: 1, nat: "Player A" }, "1", "", j20) === "won"
);
ok(
  "joker20 joker black won",
  joker20BetOutcome({ sid: 6, nat: "Joker Black" }, "", "", j20) === "won"
);
ok(
  "joker20 joker red lost",
  joker20BetOutcome({ sid: 5, nat: "Joker Red" }, "", "", j20) === "lost"
);

// dolidana
ok(
  "dolidana parse 5,6",
  JSON.stringify(parseDolidanaDice("5,6")) === "[5,6]"
);
ok("dolidana kind win", dolidanaDiceKind(5, 6) === "win");
ok("dolidana kind lose", dolidanaDiceKind(1, 2) === "lose");
ok("dolidana kind pass", dolidanaDiceKind(3, 4) === "pass");
ok(
  "dolidana B wins on 5,6",
  dolidanaBetOutcome({ sid: 2, nat: "Player B" }, "", "", "5,6") === "won"
);
ok(
  "dolidana A lost on 5,6",
  dolidanaBetOutcome({ sid: 1, nat: "Player A" }, "", "", "5,6") === "lost"
);
ok(
  "dolidana A wins on 1,1",
  dolidanaBetOutcome({ sid: 1, nat: "Player A" }, "", "", "1,1") === "won"
);
ok(
  "dolidana main pass pending",
  dolidanaBetOutcome({ sid: 1, nat: "Player A" }, "", "", "3,4") === null
);
ok(
  "dolidana any pair won",
  dolidanaBetOutcome({ sid: 3, nat: "Any Pair" }, "", "", "4,4") === "won"
);
ok(
  "dolidana sum 7 half greater",
  dolidanaBetOutcome({ sid: 24, nat: "Greater than 7" }, "", "", "3,4") ===
    "half"
);
ok(
  "dolidana sum 7 half less",
  dolidanaBetOutcome({ sid: 25, nat: "Less than 7" }, "", "", "2,5") === "half"
);
ok(
  "dolidana odd won",
  dolidanaBetOutcome({ sid: 21, nat: "Odd" }, "", "", "2,5") === "won"
);

ok(
  "grade teenunique",
  gradeCasinoBet({ sid: 12, nat: "012", otype: "back" }, "teenunique", "0", "", tu) ===
    "won"
);
ok(
  "grade joker120",
  gradeCasinoBet({ sid: 100, nat: "Player A", otype: "back" }, "joker120", "", "", jk) ===
    "won"
);
ok(
  "grade joker20",
  gradeCasinoBet({ sid: 1, nat: "Player A", otype: "back" }, "joker20", "1", "", j20) ===
    "won"
);
ok(
  "grade dolidana half",
  gradeCasinoBet(
    { sid: 24, nat: "Greater than 7", otype: "back" },
    "dolidana",
    "",
    "",
    "3,4"
  ) === "half"
);
ok(
  "grade dolidana win",
  gradeCasinoBet(
    { sid: 2, nat: "Player B", otype: "back" },
    "dolidana",
    "",
    "",
    "5,6"
  ) === "won"
);

if (failed) {
  console.log(`\n${failed} phase-24 check(s) failed`);
  process.exit(1);
}
console.log("\nAll phase-24 checks passed");
