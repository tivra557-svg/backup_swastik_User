import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  isTeen3Gtype,
  isTeen32Gtype,
  isTeen33Gtype,
  teen3BetOutcome,
  teen3ParseCards,
  teen32BetOutcome,
  teen32ParseCards,
  teen33BetOutcome,
  teen33ParseCards,
} from "./src/services/casinoGamesExtra.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect teen3", isTeen3Gtype("teen3"));
ok("teen3 not teen32", !isTeen3Gtype("teen32"));
ok("teen3 not teen33", !isTeen3Gtype("teen33"));
ok("detect teen32", isTeen32Gtype("teen32"));
ok("detect teen33", isTeen33Gtype("teen33"));

// teen3: A fixed KQ10; B=8,9 + B3. B3=2 → A high wins; B3=A → B ace high wins
const t3a = "1,1,1,1,1,2HH";
ok("teen3 parse A wins deal", Boolean(teen3ParseCards(t3a)));
ok(
  "teen3 A won (B3=2)",
  teen3BetOutcome({ sid: 1, nat: "Player A" }, "1", "", t3a) === "won"
);
ok(
  "teen3 B lost (B3=2)",
  teen3BetOutcome({ sid: 2, nat: "Player B" }, "1", "", t3a) === "lost"
);
const t3b = "1,1,1,1,1,ASS";
ok(
  "teen3 B won (B3=A)",
  teen3BetOutcome({ sid: 2, nat: "Player B" }, "2", "", t3b) === "won"
);

// teen32: A=22+3 pair; B=8,9 + B3. B3=5 → A pair wins; B3=8 → B pair 8s wins
const t32a = "1,1,1,1,1,5CC";
ok("teen32 parse", Boolean(teen32ParseCards(t32a)));
ok(
  "teen32 A won (pair 2s)",
  teen32BetOutcome({ sid: 1, nat: "Player A" }, "1", "", t32a) === "won"
);
const t32b = "1,1,1,1,1,8DD";
ok(
  "teen32 B won (pair 8s)",
  teen32BetOutcome({ sid: 2, nat: "Player B" }, "2", "", t32b) === "won"
);

// teen33: trusts upstream win when set
const t33 = "1,1,1,1,1,2HH";
ok("teen33 parse", Boolean(teen33ParseCards(t33)));
ok(
  "teen33 trusts win=1",
  teen33BetOutcome({ sid: 1, nat: "Player A" }, "1", "", t33) === "won"
);
ok(
  "teen33 B lost when win=1",
  teen33BetOutcome({ sid: 2, nat: "Player B" }, "1", "", t33) === "lost"
);
ok(
  "teen33 void on win=0",
  teen33BetOutcome({ sid: 1, nat: "Player A" }, "0", "", t33) === "void"
);

ok(
  "grade teen3",
  gradeCasinoBet({ sid: 1, nat: "Player A", otype: "back" }, "teen3", "1", "", t3a) ===
    "won"
);
ok(
  "grade teen32",
  gradeCasinoBet(
    { sid: 1, nat: "Player A", otype: "back" },
    "teen32",
    "1",
    "",
    t32a
  ) === "won"
);
ok(
  "grade teen33",
  gradeCasinoBet(
    { sid: 1, nat: "Player A", otype: "back" },
    "teen33",
    "1",
    "",
    t33
  ) === "won"
);

if (failed) {
  console.log(`\n${failed} phase-25 check(s) failed`);
  process.exit(1);
}
console.log("\nAll phase-25 checks passed");
