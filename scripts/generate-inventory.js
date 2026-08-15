/**
 * Generate inventory docs from reference Flask server (Phase 0).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const refServer = path.join(root, "reference", "python", "server.py");
const outDir = path.join(root, "docs");
fs.mkdirSync(outDir, { recursive: true });

const text = fs.existsSync(refServer)
  ? fs.readFileSync(refServer, "utf8")
  : "";

const routes = [...text.matchAll(/@app\.route\("([^"]+)"([^)]*)\)/g)].map(
  (m) => ({
    path: m[1],
    opts: m[2],
  })
);

const localHandlers = [
  "login",
  "demo-login",
  "userdata",
  "logout",
  "signout",
  "currentbets",
  "marketanalysis",
  "placebet",
  "highlighthomePrivate",
  "highlighthome",
  "casino/check",
  "casino/checkvip",
  "checkserver",
  "buttonlist",
  "passwordupdate",
  "activity",
  "support-chat/thread",
];

const md = `# Winjet MERN Inventory (Phase 0)

Generated: ${new Date().toISOString()}

## Goal
Same SPA frontend + Express/Mongo backend. API contract parity with Flask.

## Flask routes discovered: ${routes.length}

\`\`\`
${routes.map((r) => r.path).join("\n")}
\`\`\`

## Local handlers port priority

${localHandlers.map((h, i) => `${i + 1}. \`/api/front/${h}\``).join("\n")}

## Frontend assets
- \`apps/web/public/static\` — identical fix JS + spa-main-bundle
- \`apps/web/public/scraped_site/pages\` — HTML shells (game-details dumps excluded; shared shell)
- \`apps/web/public/scraped_site/local\` — icons/common

## Not yet ported (tracked)
- Full placebet market validation / odds lock / fancy hedge
- Casino settle + mamaji upstream
- Auto-settle / flashscore / crex (Python sidecar recommended first)
- Admin NEW / STAFF apps
- Support chat persistence
- Sport TV / nano-ws / casino TV streams
- Statement / account history full parity

## Questions for owner
1. Mongo: local Docker OK, or Atlas URI?
2. Settle: keep Python sidecar initially? (recommended)
3. Admin/Staff: same-bundle serve first, or rebuild later?
`;

fs.writeFileSync(path.join(outDir, "INVENTORY.md"), md);
fs.writeFileSync(
  path.join(outDir, "flask-routes.json"),
  JSON.stringify(routes, null, 2)
);
console.log("Wrote docs/INVENTORY.md and docs/flask-routes.json", routes.length);
