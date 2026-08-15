import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  isLottcardGtype,
  isMogamboGtype,
  isTeen62Gtype,
  lottcardBetOutcome,
  lottcardParseResult,
  mogamboBetOutcome,
  mogamboMainWinner,
  teen62BetOutcome,
  teen62MainResult,
  teen62ParseCards,
} from "./src/services/casinoGamesExotic.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect teen62", isTeen62Gtype("teen62"));
ok("detect teen alias", isTeen62Gtype("teen"));
ok("detect lottcard", isLottcardGtype("vlottcard"));
ok("detect mogambo", isMogamboGtype("mogambo"));

// A: ASS,KHH,7SS (high A,K,7) vs B: 2DD,3CC,8DD — A wins high card
const deal = "ASS,2DD,KHH,3CC,7SS,8DD";
ok("teen62 parse 6", Boolean(teen62ParseCards(deal)));
ok("teen62 main A", teen62MainResult("1", "", deal) === 1);
ok(
  "teen62 A won",
  teen62BetOutcome({ sid: 1, nat: "Player A" }, "1", "", deal) === "won"
);
ok(
  "teen62 B lost",
  teen62BetOutcome({ sid: 2, nat: "Player B" }, "1", "", deal) === "lost"
);
ok(
  "teen62 tie void",
  teen62BetOutcome({ sid: 1, nat: "Player A" }, "0", "Tie", "") === "void"
);

// Suit: A has spade+heart → sid 3 Spade A wins; Card1 Odd (ASS=A odd) sid 11
const rdesc =
  "Player A#spade diamond heart club spade diamond#Odd Even Odd Even Odd Even#A : Yes | B : Yes";
ok(
  "teen62 suit spade A",
  teen62BetOutcome({ sid: 3, nat: "Player A Spade" }, "1", rdesc, deal) ===
    "won"
);
ok(
  "teen62 card1 odd",
  teen62BetOutcome({ sid: 11, nat: "Card 1 Odd" }, "1", rdesc, deal) === "won"
);
ok(
  "teen62 cons A yes",
  teen62BetOutcome({ sid: 17, nat: "Player A Cons" }, "1", rdesc, deal) ===
    "won"
);

ok("lott parse cards", lottcardParseResult("", "", "7HH,5DD,2CC") === "752");
ok("lott parse rdesc", lottcardParseResult("", "7  5  2", "") === "752");
ok(
  "lott single 7 won",
  lottcardBetOutcome({ sid: 1, nat: "Single-7" }, "", "", "7HH,5DD,2CC") ===
    "won"
);
ok(
  "lott double 75 won",
  lottcardBetOutcome({ sid: 2, nat: "Double-75" }, "", "752", "") === "won"
);
ok(
  "lott triple miss",
  lottcardBetOutcome({ sid: 3, nat: "Tripple-751" }, "", "752", "") === "lost"
);

// Mogambo: Daga 2DD+3CC, Mogambo KSS → Mogambo (K) wins
const mdeal = "2DD,3CC,KSS";
ok("mogambo winner 1", mogamboMainWinner("1", "Mogambo#16", mdeal) === 1);
ok(
  "mogambo main won",
  mogamboBetOutcome({ sid: 1, nat: "Mogambo" }, "1", "Mogambo#16", mdeal) ===
    "won"
);
ok(
  "mogambo daga lost",
  mogamboBetOutcome({ sid: 2, nat: "Daga Teja" }, "1", "", mdeal) === "lost"
);
// Total A=1 for Ace? K=13, 2+3+13=18; line 17 back wins
ok(
  "mogambo total won",
  mogamboBetOutcome(
    { sid: 3, nat: "3 Card Total", odds: 17 },
    "",
    "Mogambo#18",
    mdeal
  ) === "won"
);
ok(
  "mogambo total push incomplete",
  mogamboBetOutcome(
    { sid: 3, nat: "3 Card Total", odds: 17 },
    "",
    "",
    "2DD,3CC"
  ) === "void"
);

ok(
  "grade teen62",
  gradeCasinoBet(
    { sid: 1, nat: "Player A", otype: "back" },
    "teen62",
    "1",
    "",
    deal
  ) === "won"
);
ok(
  "grade teen62 void",
  gradeCasinoBet(
    { sid: 1, nat: "Player A", otype: "back" },
    "teen62",
    "0",
    "Tie",
    ""
  ) === "void"
);
ok(
  "grade lott",
  gradeCasinoBet(
    { sid: 1, nat: "Single-7", otype: "back" },
    "lottcard",
    "",
    "752",
    ""
  ) === "won"
);
ok(
  "grade mogambo",
  gradeCasinoBet(
    { sid: 1, nat: "Mogambo", otype: "back" },
    "mogambo",
    "1",
    "",
    mdeal
  ) === "won"
);
ok(
  "grade mogambo lay flip",
  gradeCasinoBet(
    { sid: 1, nat: "Mogambo", otype: "lay" },
    "mogambo",
    "1",
    "",
    mdeal
  ) === "lost"
);

if (failed) {
  console.log("\nFAILED", failed);
  process.exit(1);
}
console.log("\nALL PASSED");
