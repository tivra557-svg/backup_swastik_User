import { gradeCasinoBet } from "./src/services/casinoSettle.js";
import {
  cmatch20BetOutcome,
  cmatch20LastBallRuns,
  cmeter1BetOutcome,
  cmeter1Compare,
  cmeter1ParseCards,
  cmeter1SettleAmounts,
  cmeterBetOutcome,
  cmeterScoresForSide,
  cmeterSettleAmounts,
  isCmatch20Gtype,
  isCmeter1Gtype,
  isCmeterGtype,
} from "./src/services/casinoGamesMeter.js";

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

ok("detect cmatch20", isCmatch20Gtype("cmatch20"));
ok("detect cmeter", isCmeterGtype("cmeter"));
ok("cmeter not cmeter1", !isCmeterGtype("cmeter1"));
ok("detect cmeter1", isCmeter1Gtype("cmeter1"));

// cmatch20: Run 6 (sid5) + last ball 7 = 13 >= 12 → won; Run 2 + 3 = 5 → lost
ok("cmatch20 last 7HH", cmatch20LastBallRuns("", "", "7HH") === 7);
ok(
  "cmatch20 run6 won",
  cmatch20BetOutcome({ sid: 5, nat: "Run 6" }, "", "", "7HH") === "won"
);
ok(
  "cmatch20 run2 lost",
  cmatch20BetOutcome({ sid: 1, nat: "Run 2" }, "", "", "3HH") === "lost"
);
ok(
  "cmatch20 ace=1",
  cmatch20BetOutcome({ sid: 9, nat: "Run 10" }, "", "", "ASS") === "lost" // 10+1=11 < 12
);
ok(
  "cmatch20 ace edge won",
  cmatch20BetOutcome({ sid: 9, nat: "Run 10" }, "", "", "2HH") === "won" // 10+2=12
);

// cmeter: build 11-card shoe where Low clearly beats High (no swing)
// Low: A,2,3,4,5,6,7,8  High: J,Q,K  → low=36 high=36? A=1+2+3+4+5+6+7+8=36, J+Q+K=36
// Better: more low, fewer face — use 9H as low, 10H as high
// Cards: ASS,2HH,3CC,4DD,5SS,6HH,7CC,8DD,9HH, JSS, QHH
// Low: 1+2+3+4+5+6+7+8+9=45  High: 11+12=23 → Low wins by 22
const meter =
  "ASS,2HH,3CC,4DD,5SS,6HH,7CC,8DD,9HH,JSS,QHH";
const scores = cmeterScoresForSide(meter, "L");
ok(
  "cmeter scores",
  scores && scores[0] === 45 && scores[1] === 23,
  JSON.stringify(scores)
);
ok(
  "cmeter low won",
  cmeterBetOutcome({ sid: 1, nat: "Low", stake: 100, odds: 2.15, profit: 115 }, "", "", meter) ===
    "won"
);
ok(
  "cmeter high lost",
  cmeterBetOutcome({ sid: 2, nat: "High", stake: 100, odds: 2.15 }, "", "", meter) ===
    "lost"
);
const wonAmt = cmeterSettleAmounts(
  { sid: 1, nat: "Low", stake: 100, odds: 2.15, profit: 115 },
  "",
  "",
  meter
);
ok(
  "cmeter win credit = unit*diff",
  wonAmt && wonAmt[0] === "won" && wonAmt[1] === 115 * 22,
  JSON.stringify(wonAmt)
);
const lostAmt = cmeterSettleAmounts(
  { sid: 2, nat: "High", stake: 100, odds: 2.15 },
  "",
  "",
  meter
);
ok(
  "cmeter loss debit = stake*diff",
  lostAmt && lostAmt[0] === "lost" && lostAmt[2] === 100 * 22,
  JSON.stringify(lostAmt)
);

// swing: 9SS counts against Low bettor → goes to High
const swing =
  "ASS,2HH,3CC,4DD,5SS,6HH,7CC,8DD,9SS,JSS,QHH";
// Without swing against L: low would be 1..8=36, high=9+11+12=32 — but swing puts 9 on High
// With bet_side L: low=36, high=9+11+12=32 → still Low wins? 36>32
// Need Low to lose via swing: use fewer low points
const swing2 =
  "ASS,2HH,3CC,KDD,QSS,JHH,10DD,10CC,9SS,KSS,QHH";
// Non-swing: A,2,3 low=6; K,Q,J,10D,10C,K,Q high; 9S swing against L → high
// high = 13+12+11+10+10+13+12 +9(swing) = 90, low=6 → High wins
const sw = cmeterScoresForSide(swing2, "L");
ok("cmeter swing low loses", sw && sw[0] < sw[1], JSON.stringify(sw));
ok(
  "cmeter low lost on swing shoe",
  cmeterBetOutcome({ sid: 1, nat: "Low", stake: 50, odds: 2.15 }, "", "", swing2) ===
    "lost"
);

// cmeter1: K vs 2 → A wins diff 12 (13-1? K=13, 2=2 → diff 11); Ace=1 vs K=13 → B
ok("cmeter1 parse", Boolean(cmeter1ParseCards("KSS,2HH")));
ok(
  "cmeter1 K vs 2",
  JSON.stringify(cmeter1Compare([13, "spade"], [2, "heart"])) === "[1,11]"
);
ok(
  "cmeter1 A won",
  cmeter1BetOutcome({ sid: 1, nat: "Fighter A", stake: 100 }, "", "", "KSS,2HH") ===
    "won"
);
const c1 = cmeter1SettleAmounts(
  { sid: 1, nat: "Fighter A", stake: 100 },
  "",
  "",
  "KSS,2HH"
);
ok(
  "cmeter1 credit after 2%",
  c1 && c1[0] === "won" && c1[1] === Math.round(100 * 11 * 0.98 * 100) / 100,
  JSON.stringify(c1)
);
ok(
  "cmeter1 B lost debit",
  (() => {
    const a = cmeter1SettleAmounts(
      { sid: 2, nat: "Fighter B", stake: 100 },
      "",
      "",
      "KSS,2HH"
    );
    return a && a[0] === "lost" && a[2] === 1100;
  })()
);
ok(
  "cmeter1 suit tiebreak",
  cmeter1BetOutcome({ sid: 1, nat: "Fighter A", stake: 100 }, "", "", "ASS,AHH") ===
    "won" // spade > heart, diff 1
);
ok(
  "cmeter1 suit AceS > AceC",
  cmeter1BetOutcome({ sid: 1, nat: "Fighter A", stake: 100 }, "", "", "ASS,ACC") ===
    "won"
);

// Same points + same suit → push via rdesc/win fallback
ok(
  "cmeter1 true push",
  cmeter1BetOutcome({ sid: 1, nat: "Fighter A", stake: 100 }, "3", "Tie#0", "") ===
    "void"
);

ok(
  "grade cmatch20",
  gradeCasinoBet({ sid: 5, nat: "Run 6", otype: "back" }, "cmatch20", "", "", "7HH") ===
    "won"
);
ok(
  "grade cmeter",
  gradeCasinoBet(
    { sid: 1, nat: "Low", otype: "back", stake: 100, odds: 2.15, profit: 115 },
    "cmeter",
    "",
    "",
    meter
  ) === "won"
);
ok(
  "grade cmeter1",
  gradeCasinoBet(
    { sid: 1, nat: "Fighter A", otype: "back", stake: 100 },
    "cmeter1",
    "",
    "",
    "KSS,2HH"
  ) === "won"
);

if (failed) {
  console.log(`\n${failed} phase-26 check(s) failed`);
  process.exit(1);
}
console.log("\nAll phase-26 checks passed");
