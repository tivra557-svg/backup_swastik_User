import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  ballbyballParseEvent,
  ballbyballSelectionWins,
  btableBetOutcome,
  isBallbyballGtype,
  isBtableGtype,
  isTeen32Gtype,
  teen32BetOutcome,
} from "./src/services/casinoGamesExtra.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect btable", isBtableGtype("vbtable"));
ok("detect ballbyball", isBallbyballGtype("ballbyball"));
ok("detect teen32", isTeen32Gtype("teen32"));

ok(
  "btable don",
  btableBetOutcome({ sid: 1, nat: "Don" }, "1", "", "ASS") === "won"
);
ok(
  "btable red on heart",
  btableBetOutcome({ sid: 8, nat: "Red" }, "", "x#Yes#x#Red#A", "AHH") === "won"
);
ok(
  "btable odd on J",
  btableBetOutcome({ sid: 7, nat: "Odd" }, "", "", "JSS") === "won"
);

const ev = ballbyballParseEvent("4 runs", "", "");
ok("bbb parse 4", ev && ev.category === "run" && ev.runs === 4);
ok("bbb 4 runs won", ballbyballSelectionWins(5, "4 Runs", ev) === true);
ok(
  "bbb caught",
  ballbyballSelectionWins(7, "Caught", ballbyballParseEvent("caught", "", "")) ===
    true
);
ok(
  "bbb from win sid bowled",
  ballbyballSelectionWins(8, "Bowled", ballbyballParseEvent("", "8", "")) === true
);

ok(
  "teen32 a won",
  teen32BetOutcome({ sid: 1, nat: "Player A" }, "1", "", "") === "won"
);
ok(
  "teen32 tie void",
  teen32BetOutcome({ sid: 2, nat: "Player B" }, "0", "Tie", "") === "void"
);

ok(
  "grade btable",
  gradeCasinoBet({ sid: 1, nat: "Don", otype: "back" }, "btable", "1", "", "ASS") ===
    "won"
);
ok(
  "grade bbb",
  gradeCasinoBet(
    { sid: 5, nat: "4 Runs", otype: "back" },
    "ballbyball",
    "5",
    "4 runs",
    ""
  ) === "won"
);
ok(
  "grade teen32 void",
  gradeCasinoBet(
    { sid: 1, nat: "Player A", otype: "back" },
    "teen32",
    "0",
    "Tie",
    ""
  ) === "void"
);

console.log(failed ? `\nFAILED ${failed}` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
