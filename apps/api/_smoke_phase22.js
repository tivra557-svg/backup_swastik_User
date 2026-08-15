import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  isPokerGtype,
  isTeen41Gtype,
  isTeenmufGtype,
  pokerBetOutcome,
  pokerParseDeal,
  pokerMainWinner,
  teen41BetOutcome,
  teenmufBetOutcome,
  teenmufCompareMain,
  teenmufParseHands,
  teenmufTop9High,
  teenmufTop9Odds,
  teenTopOpenParseCards,
} from "./src/services/casinoGamesPoker.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect teenmuf", isTeenmufGtype("vteenmuf"));
ok("detect teen41", isTeen41Gtype("teen42"));
ok("detect poker", isPokerGtype("poker"));

// teenmuf: weaker hand wins — high card A vs trio B → A wins (inverted)
const muf =
  "2SS,ASS,3HH,AHH,4CC,ACC"; // A: 2,3,4 high; B: AAA trio → regular B wins → muf A wins
const mh = teenmufParseHands(muf);
ok("teenmuf parse", Boolean(mh));
ok("teenmuf A wins low", teenmufCompareMain(mh[0], mh[1]) === 1);
ok(
  "teenmuf player a won",
  teenmufBetOutcome({ sid: 1, nat: "Player A" }, "1", "", muf) === "won"
);
// Top9: high-card hand with high 7
const t9 =
  "7SS,2HH,5CC,3DD,4SS,6HH"; // A: 7,5,4 high-card; B: 2,3,6 high
ok(
  "teenmuf top9 A",
  teenmufTop9High(teenmufParseHands(t9)[0]) === 7
);
ok(
  "teenmuf top9 odds 5",
  teenmufTop9Odds({ sid: 3, nat: "Top 9 A" }, "", "", t9) === 5
);

// teen41: fixed A = Q J 9; B high-card junk → A wins; under/over on B
const t41 = "QSS,2HH,JHH,5CC,9DD,7SS"; // B=2+5+7=14 under
const th = teenTopOpenParseCards(t41, "teen41");
ok("teen41 parse", Boolean(th));
ok(
  "teen41 player a won",
  teen41BetOutcome(
    { sid: 1, nat: "Player A", otype: "back" },
    "",
    "",
    t41,
    "teen41"
  ) === "won"
);
ok(
  "teen41 under won",
  teen41BetOutcome(
    { sid: 3, nat: "Under 21", otype: "back" },
    "",
    "",
    t41,
    "teen41"
  ) === "won"
);
ok(
  "teen41 over lost",
  teen41BetOutcome(
    { sid: 4, nat: "Over 21", otype: "back" },
    "",
    "",
    t41,
    "teen41"
  ) === "lost"
);
ok(
  "teen41 lay flips",
  teen41BetOutcome(
    { sid: 1, nat: "Player A", otype: "lay" },
    "",
    "",
    t41,
    "teen41"
  ) === "lost"
);

// poker: A hole AK, B hole 22, board K Q J 10 9 → A SF? A: A+K + board → broadway SF
// Deal A1,A2,B1,B2,C1..C5
const pk = "ASS,KSS,2HH,2DD,QSS,JSS,10SS,9SS,8CC";
ok("poker parse", Boolean(pokerParseDeal(pk)));
ok("poker A wins", pokerMainWinner("", "", pk) === 1);
ok(
  "poker player a won",
  pokerBetOutcome({ sid: 1, nat: "Player A" }, "1", "", pk) === "won"
);
ok(
  "poker 2 card bonus A (AK)",
  pokerBetOutcome({ sid: 3, nat: "2 Card Bonus Player A" }, "", "", pk) ===
    "won"
);
ok(
  "poker 7 card bonus A (trips+)",
  pokerBetOutcome({ sid: 4, nat: "7 Card Bonus Player A" }, "", "", pk) ===
    "won"
);

ok(
  "grade teenmuf",
  gradeCasinoBet({ sid: 1, nat: "Player A" }, "teenmuf", "1", "", muf) ===
    "won"
);
ok(
  "grade teen41",
  gradeCasinoBet({ sid: 3, nat: "Under 21" }, "teen41", "", "", t41) === "won"
);
ok(
  "grade poker",
  gradeCasinoBet({ sid: 1, nat: "Player A" }, "poker", "1", "", pk) === "won"
);

if (failed) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
console.log("\nAll phase-22 checks passed");
