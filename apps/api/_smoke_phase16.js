import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  abjBetOutcome,
  abjMainResult,
  isAbjGtype,
  isRace2Gtype,
  race2BetOutcome,
  race2MainResult,
  race2ParseCards,
} from "./src/services/casinoGamesNiche.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect race2", isRace2Gtype("vrace2"));
ok("not race20", !isRace2Gtype("race20"));
ok("detect abj", isAbjGtype("abj"));

// race2: A,K,2,3 → 2nd highest = K = player B (sid 2)
const r2 = "ASS,KHH,2CC,3DD";
ok("race2 parse", Boolean(race2ParseCards(r2)));
ok("race2 winner B", race2MainResult("2", "", r2) === 2);
ok(
  "race2 B won",
  race2BetOutcome({ sid: 2, nat: "Player B" }, "2", "", r2) === "won"
);
ok(
  "race2 A lost",
  race2BetOutcome({ sid: 1, nat: "Player A" }, "2", "", r2) === "lost"
);
// suit tiebreak: same rank — spade > heart
const r2suit = "AHH,ASS,2CC,3DD";
ok(
  "race2 suit 2nd = heart",
  race2MainResult("", "", r2suit) === 1,
  String(race2MainResult("", "", r2suit))
);

// abj: joker A, deal 2 then A → match idx 1 andar
const abjAndar = "ASS,2HH,ASS,3CC";
ok(
  "abj main andar",
  (() => {
    const m = abjMainResult("1", "", abjAndar);
    return m && m[0] === "andar" && m[1] === 1;
  })()
);
ok(
  "abj 1st andar halfwin",
  abjBetOutcome({ sid: 2, nat: "1st Bet" }, "1", "", abjAndar) === "halfwin"
);
ok(
  "abj 2nd andar won",
  abjBetOutcome({ sid: 3, nat: "2nd Bet" }, "1", "", abjAndar) === "won"
);
ok(
  "abj 1st bahar lost",
  abjBetOutcome({ sid: 5, nat: "1st Bet" }, "1", "", abjAndar) === "lost"
);
ok(
  "abj joker A won",
  abjBetOutcome({ sid: 7, nat: "Joker A" }, "", "", abjAndar) === "won"
);
ok(
  "abj joker spade won",
  abjBetOutcome({ sid: 20, nat: "Joker Spade" }, "", "", abjAndar) === "won"
);
ok(
  "abj joker odd won",
  abjBetOutcome({ sid: 24, nat: "Joker Odd" }, "", "", abjAndar) === "won"
);

// immediate bahar match
const abjBahar = "KSS,KHH,2CC";
ok(
  "abj SB won",
  abjBetOutcome({ sid: 4, nat: "SB" }, "2", "", abjBahar) === "won"
);
ok(
  "abj 1st bahar halfwin",
  abjBetOutcome({ sid: 5, nat: "1st Bet" }, "2", "", abjBahar) === "halfwin"
);
ok(
  "abj 2nd bahar lost on first",
  abjBetOutcome({ sid: 6, nat: "2nd Bet" }, "2", "", abjBahar) === "lost"
);

ok(
  "grade race2",
  gradeCasinoBet({ sid: 2, nat: "Player B" }, "race2", "2", "", r2) === "won"
);
ok(
  "grade abj halfwin",
  gradeCasinoBet({ sid: 2, nat: "1st Bet" }, "abj", "1", "", abjAndar) ===
    "halfwin"
);
ok(
  "grade abj lay halfwin → lost",
  gradeCasinoBet(
    { sid: 2, nat: "1st Bet", otype: "lay" },
    "abj",
    "1",
    "",
    abjAndar
  ) === "lost"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-16 checks passed");
