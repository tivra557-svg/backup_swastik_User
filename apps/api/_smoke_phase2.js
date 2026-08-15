/**
 * Phase-2 self check — auth, sports+casino place, books, statement, feeds, assets.
 */
import { decryptPayload, encryptPayload } from "./src/utils/crypto.js";
import { settleCasinoRound } from "./src/services/casinoSettle.js";

const base = "http://127.0.0.1:4960";
let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

async function post(path, body, tok) {
  const headers = { "Content-Type": "application/json" };
  if (tok) headers.Authorization = "Bearer " + tok;
  const r = await fetch(base + "/api/front/" + path, {
    method: "POST",
    headers,
    body: body == null ? "{}" : JSON.stringify(body),
  });
  const j = await r.json();
  return { http: r.status, inner: decryptPayload(j.data) };
}

const health = await fetch(base + "/api/health").then((r) => r.json());
ok("health", health.ok && health.dbOk);

const demo = await post("demo-login", {});
const tok = demo.inner?.data?.token;
ok("demo-login", demo.inner?.status === 200 && !!tok, demo.inner?.data?.uname);

const assets = [
  "/static/theme/theme.css",
  "/static/theme/icebook-winjet.css",
  "/static/front/js/8282.js",
  "/static/front/css/style.css",
  "/firebase-messaging-sw.js",
];
for (const u of assets) {
  const r = await fetch(base + u);
  const ct = r.headers.get("content-type") || "";
  ok(u, r.status === 200 && !ct.includes("text/html"), `${r.status} ${ct}`);
}

const tree = await post("treedata", {});
ok(
  "treedata",
  tree.inner?.status === 200 && Array.isArray(tree.inner?.data?.t1),
  `t1=${tree.inner?.data?.t1?.length}`
);

const pb = await post(
  "placebet",
  {
    data: encryptPayload({
      amount: 50,
      uRate: 1.9,
      betType: "back",
      gType: "match",
      gameId: "phase2sport",
      marketId: 11,
      sectionId: 1,
      etid: 4,
      sectionName: "Home",
      marketName: "MATCH_ODDS",
      eventName: "Phase2 Sport",
      min: 10,
      max: 5000,
    }),
  },
  tok
);
ok("sports placebet", pb.inner?.status === 200, `exp=${pb.inner?.data?.exp}`);

const ub = await post(
  "userbook",
  { data: encryptPayload({ gmid: "phase2sport", etid: 4 }) },
  tok
);
ok(
  "userbook",
  ub.inner?.status === 200 && Array.isArray(ub.inner?.data?.bet),
  `bets=${ub.inner?.data?.bet?.length}`
);

const cb = await post(
  "placebetcasino",
  {
    data: encryptPayload({
      amount: 100,
      uRate: 1.98,
      betType: "back",
      gameType: "teen20",
      marketId: 9001,
      sectionId: 1,
      nation: "Player A",
      min: 10,
      max: 5000,
    }),
  },
  tok
);
ok(
  "placebetcasino",
  cb.inner?.status === 200,
  `exp=${cb.inner?.data?.exp} msg=${cb.inner?.msg}`
);

const book = await post(
  "casino/book",
  { data: encryptPayload({ gType: "teen20", mid: 9001 }) },
  tok
);
ok(
  "casino/book",
  book.inner?.status === 200 && Array.isArray(book.inner?.data?.sportbet),
  `sportbet=${book.inner?.data?.sportbet?.length}`
);

const settle = await settleCasinoRound("teen20", 9001, "1", "smoke win");
ok("casino settle", settle.settled >= 1, `settled=${settle.settled}`);

const ud = await post("userdata", {}, tok);
ok(
  "userdata after settle",
  ud.inner?.status === 200 && ud.inner?.data?.bal != null,
  `bal=${ud.inner?.data?.bal} exp=${ud.inner?.data?.exp}`
);

const st = await post(
  "accountstatement",
  {
    data: encryptPayload({
      type: "3",
      dateFrom: new Date().toISOString().slice(0, 10),
      dateTo: new Date().toISOString().slice(0, 10),
    }),
  },
  tok
);
ok(
  "accountstatement casino",
  st.inner?.status === 200 && Array.isArray(st.inner?.data?.t2),
  `rows=${st.inner?.data?.t2?.length}`
);

const fb = await post(
  "fancybookdata",
  { data: encryptPayload({ gmid: "phase2sport", mid: 11, sid: 1 }) },
  tok
);
ok("fancybookdata", fb.inner?.status === 200, typeof fb.inner?.data);

const home = await fetch(base + "/").then((r) => r.text());
ok(
  "swastik theme in shell",
  home.includes("/static/theme/theme.css") &&
    home.includes("swastik-user-theme") &&
    !home.includes("icebook-winjet.css") &&
    !/sitethemedata\.com\/sitethemes\/.+theme\.css/.test(home)
);

console.log(failed ? `\nRESULT: ${failed} FAILED` : "\nRESULT: ALL PASSED");
process.exit(failed ? 1 : 0);
