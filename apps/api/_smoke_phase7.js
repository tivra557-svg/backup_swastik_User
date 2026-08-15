import {
  gradeCasinoBet,
} from "./src/services/casinoSettle.js";
import {
  isLuckyCardGtype,
  isRouletteGtype,
  isSicboGtype,
  luckyBetOutcome,
  rouletteSelectionWins,
  sicboParseDice,
  sicboSelectionWins,
} from "./src/services/casinoGames.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect roulette", isRouletteGtype("ourroullete") && isRouletteGtype("roulette12"));
ok("detect sicbo", isSicboGtype("sicbo2"));
ok("detect lucky", isLuckyCardGtype("lucky7eu2") && !isLuckyCardGtype("lucky15"));

// roulette straight + outside
ok(
  "roulette straight 20",
  rouletteSelectionWins(21, "20 - Single", "20", "", "") === true
);
ok(
  "roulette red on 19",
  rouletteSelectionWins(141, "Red", "19", "", "") === true
);
ok(
  "roulette black lose on 19",
  rouletteSelectionWins(142, "Black", "19", "", "") === false
);
ok(
  "roulette zero kills outside",
  rouletteSelectionWins(141, "Red", "0", "", "") === false
);

// sicbo
const dice = sicboParseDice("", "3,4,5", "");
ok("sicbo parse", dice && dice.join(",") === "3,4,5");
ok("sicbo big", sicboSelectionWins(2, "Big", dice) === true);
ok("sicbo small lose", sicboSelectionWins(1, "Small", dice) === false);
ok("sicbo total 12", sicboSelectionWins(26, "Total 12", dice) === true);

// lucky7
ok(
  "lucky high won",
  luckyBetOutcome(
    { sid: 2, nat: "High Card" },
    "2",
    "High Card#Odd#Red#9",
    "9HH",
    "lucky7"
  ) === "won"
);
ok(
  "lucky tie half",
  luckyBetOutcome(
    { sid: 1, nat: "Low Card" },
    "0",
    "Tie#Even#Black#7",
    "7SS",
    "lucky7"
  ) === "half"
);
ok(
  "lucky5 tie on 6",
  luckyBetOutcome(
    { sid: 2, nat: "High Card" },
    "0",
    "Tie#Even#Red#6",
    "6HH",
    "lucky5"
  ) === "half"
);

ok(
  "grade roulette",
  gradeCasinoBet(
    { sid: 21, nat: "20", otype: "back" },
    "roulette12",
    "20",
    "",
    ""
  ) === "won"
);
ok(
  "grade sicbo",
  gradeCasinoBet(
    { sid: 2, nat: "Big", otype: "back" },
    "sicbo",
    "2",
    "3,4,5",
    ""
  ) === "won"
);
ok(
  "grade lucky half",
  gradeCasinoBet(
    { sid: 1, nat: "Low Card", otype: "back", stake: 100 },
    "lucky7",
    "0",
    "Tie#Even#Black#7",
    "7SS"
  ) === "half"
);

const base = "http://127.0.0.1:4960";
try {
  const health = await fetch(base + "/api/health").then((r) => r.json());
  ok("health", health.ok && health.dbOk);
} catch (e) {
  ok("health", false, e.message);
}

console.log(failed ? `\nFAILED ${failed}` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
