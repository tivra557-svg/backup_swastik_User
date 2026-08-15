/**
 * Phase 12 — Sports L2/L3 settle ladder (db shim + Flashscore/Crex + scorecard).
 */
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const base = "http://127.0.0.1:4960";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SIDECAR = path.resolve(__dirname, "../../settle_sidecar");

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log("PASS", name, extra);
  else {
    failed++;
    console.log("FAIL", name, extra);
  }
}

function runPy(args, cwd = SIDECAR) {
  return new Promise((resolve) => {
    const p = spawn(process.env.PYTHON || "python", args, {
      cwd,
      env: {
        ...process.env,
        DATABASE_URL:
          process.env.DATABASE_URL ||
          "postgresql://postgres:postgres@127.0.0.1:5432/winjet247",
        FLASHSCORE_SETTLE: "1",
        CREX_SETTLE: "1",
      },
    });
    let out = "";
    let err = "";
    p.stdout.on("data", (b) => (out += b.toString()));
    p.stderr.on("data", (b) => (err += b.toString()));
    p.on("exit", (code) => resolve({ code, out, err }));
  });
}

ok("db.py exists", fs.existsSync(path.join(SIDECAR, "db.py")));

const pyCheck = await runPy(["_check_phase12.py"]);
ok(
  "db get_conn",
  /DB_OK/.test(pyCheck.out),
  pyCheck.out.slice(0, 160) || pyCheck.err.slice(0, 160)
);
ok(
  "flashscore load no db-miss",
  /FS_PENDING/.test(pyCheck.out) &&
    !/No module named ['\"]db['\"]/.test(pyCheck.out + pyCheck.err),
  (pyCheck.out + pyCheck.err).slice(0, 220)
);
ok(
  "crex load no db-miss",
  /CREX_PENDING/.test(pyCheck.out) &&
    !/No module named ['\"]db['\"]/.test(pyCheck.out + pyCheck.err),
  (pyCheck.out + pyCheck.err).slice(0, 220)
);
ok(
  "L2 football grade",
  /L2_LAYER L2 (won|lost)/.test(pyCheck.out),
  pyCheck.out.slice(0, 200)
);

const na = await runPy(["run_never_again.py"]);
ok(
  "never-again green",
  na.code === 0 && /ALL PASSED/.test(na.out),
  (na.out + na.err).slice(-240)
);

const diskDir = path.join(SIDECAR, "data", "sport_markets", "4");
fs.mkdirSync(diskDir, { recursive: true });
fs.writeFileSync(
  path.join(diskDir, "phase12smoke.json"),
  JSON.stringify({
    data: [{ mname: "MATCH_ODDS", status: "OPEN", section: [] }],
  })
);
ok(
  "sport_markets disk write",
  fs.existsSync(path.join(diskDir, "phase12smoke.json"))
);

const health = await fetch(base + "/api/internal/settle/health").then((r) =>
  r.json()
);
ok("settle health", health.ok === true);

const sc = await fetch(
  base + "/api/internal/settle/scorecard?etid=4&gmid=smoke1"
).then((r) => r.json());
ok(
  "scorecard endpoint responds",
  typeof sc.ok === "boolean",
  JSON.stringify(sc).slice(0, 100)
);

const tick = await fetch(base + "/api/internal/settle/tick", {
  method: "POST",
}).then((r) => r.json());
const tickBlob = JSON.stringify(tick);
ok(
  "settle tick finished",
  tick.ok === true || tick.code === 0 || tick.code == null,
  tickBlob.slice(0, 200)
);
ok(
  "tick no db module miss",
  !/No module named ['\"]db['\"]/.test(
    tickBlob + String(tick.err || "") + String(tick.out || "")
  ),
  String(tick.err || tick.out || "").slice(0, 220)
);

if (failed) {
  console.log("\nFAILED", failed);
  process.exit(1);
}
console.log("\nALL PASSED");
