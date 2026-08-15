import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  isTeen6Gtype,
  isTeen8Gtype,
  isTeen20Gtype,
  teen6BetOutcome,
  teen8BetOutcome,
  teen8ParseHands,
  teen20BetOutcome,
} from "./src/services/casinoGamesTeen.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect teen6", isTeen6Gtype("vteen6"));
ok("detect teen20", isTeen20Gtype("teen20c"));
ok("detect teen8", isTeen8Gtype("teen8"));

// teen6: A high trail-ish vs weak B — use win=1
const deal = "ASS,2DD,KHH,3CC,7SS,8DD";
ok(
  "teen6 A won",
  teen6BetOutcome({ sid: 1, nat: "Player A" }, "1", "", deal) === "won"
);
ok(
  "teen6 tie void",
  teen6BetOutcome({ sid: 1, nat: "Player A" }, "0", "Tie", "") === "void"
);
// Under 21 on A: points A=1+13+7=21 → under loses (exact 21 both lose under rule: <=20 wins)
ok(
  "teen6 under21 A lost at 21",
  teen6BetOutcome(
    { sid: 9, nat: "Player A Under 21" },
    "1",
    "Player A####A : Under 21(21)",
    deal
  ) === "lost"
);
ok(
  "teen6 over22 A lost at 21",
  teen6BetOutcome(
    { sid: 10, nat: "Player A Over 22" },
    "1",
    "Player A####A : Over 22(21)",
    deal
  ) === "lost"
);
// Card1 suit spade via rdesc
ok(
  "teen6 suit card1 spade",
  teen6BetOutcome(
    { sid: 3, nat: "Spade", etid: 1 },
    "1",
    "Player A#spade diamond heart club spade diamond#Odd Even Odd Even Odd Even",
    deal
  ) === "won"
);

ok(
  "teen20 A won",
  teen20BetOutcome({ sid: 1, nat: "Player A" }, "1", "", deal) === "won"
);
// Force pair: ASS,2DD,AHH,3CC,7SS,8DD → A: ASS,AHH,7SS = pair
const pairDeal = "ASS,2DD,AHH,3CC,7SS,8DD";
ok(
  "teen20 pair plus A won",
  teen20BetOutcome({ sid: 3, nat: "Pair Plus A" }, "1", "", pairDeal) === "won"
);
// Equal totals half — use identical point hands via win path harder; craft equal:
// A: 2SS,3HH,4DD = 9; B: 5CC,2DD,2HH = 9
const eqDeal = "2SS,5CC,3HH,2DD,4DD,2HH";
ok(
  "teen20 total half",
  teen20BetOutcome({ sid: 11, nat: "Total A" }, "1", "", eqDeal) === "half"
);

// teen8: 27 cards — 8 players + dealer, interleaved rounds
function buildTeen8(winnerHandIdx = 0) {
  const face = ["2", "3", "4", "5", "6", "7", "8", "9", "10"];
  const suits = ["SS", "HH", "DD"];
  const tokens = [];
  for (let round = 0; round < 3; round++) {
    for (let h = 0; h < 9; h++) {
      if (h === winnerHandIdx) {
        tokens.push(["KSS", "KHH", "KDD"][round]);
      } else {
        // unique low cards so only winner has trail
        const r = face[(h + round) % face.length];
        tokens.push(`${r}${suits[round]}`);
      }
    }
  }
  return tokens.join(",");
}

const t8 = buildTeen8(0);
ok("teen8 parse", Boolean(teen8ParseHands(t8)));
ok(
  "teen8 p1 won",
  teen8BetOutcome({ sid: 1, nat: "Player 1" }, "1", "", t8) === "won"
);
ok(
  "teen8 p2 lost",
  teen8BetOutcome({ sid: 2, nat: "Player 2" }, "1", "", t8) === "lost"
);
ok(
  "teen8 pair plus p1",
  teen8BetOutcome({ sid: 9, nat: "Pair Plus" }, "1", "", t8) === "won"
);

ok(
  "grade teen6",
  gradeCasinoBet(
    { sid: 1, nat: "Player A", otype: "back" },
    "teen6",
    "1",
    "",
    deal
  ) === "won"
);
ok(
  "grade teen20 half",
  gradeCasinoBet(
    { sid: 11, nat: "Total A", otype: "back" },
    "teen20",
    "1",
    "",
    eqDeal
  ) === "half"
);
ok(
  "grade teen8",
  gradeCasinoBet(
    { sid: 1, nat: "Player 1", otype: "back" },
    "teen8",
    "1",
    "",
    t8
  ) === "won"
);

if (failed) {
  console.log("\nFAILED", failed);
  process.exit(1);
}
console.log("\nALL PASSED");
