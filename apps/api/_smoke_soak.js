/**
 * Phase-28 soak: run all casino grader smoke scripts (phases 7–27).
 * Exit 0 only if every child exits 0.
 */
import { spawnSync } from "child_process";
import { readdirSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const files = readdirSync(__dirname)
  .filter((f) => /^_smoke_phase(\d+)\.js$/.test(f))
  .map((f) => {
    const n = Number(f.match(/^_smoke_phase(\d+)\.js$/)[1]);
    return { f, n };
  })
  .filter((x) => x.n >= 7 && x.n <= 29)
  .sort((a, b) => a.n - b.n);

if (!files.length) {
  console.error("No _smoke_phase7..29.js files found");
  process.exit(1);
}

let failed = 0;
console.log(`Soak: running ${files.length} casino/cutover phase smokes (7–29)\n`);

for (const { f, n } of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], {
    cwd: __dirname,
    encoding: "utf8",
    env: process.env,
  });
  const ok = r.status === 0;
  if (!ok) failed += 1;
  const tail = String(r.stdout || "")
    .trim()
    .split(/\r?\n/)
    .slice(-2)
    .join(" | ");
  console.log(
    `${ok ? "PASS" : "FAIL"} phase-${n} (exit ${r.status})`,
    tail || String(r.stderr || "").slice(0, 200)
  );
  if (!ok && r.stderr) console.log(String(r.stderr).slice(0, 800));
}

console.log("");
if (failed) {
  console.log(`${failed} phase smoke(s) failed`);
  process.exit(1);
}
console.log("All soak casino phase smokes passed");
