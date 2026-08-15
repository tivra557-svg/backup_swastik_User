import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import { config } from "../config.js";

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 20,
  idleTimeoutMillis: 30_000,
});

export async function query(text, params = []) {
  return pool.query(text, params);
}

export async function withClient(fn) {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}

async function applySqlFile(filePath, label) {
  if (!fs.existsSync(filePath)) return;
  const sql = fs.readFileSync(filePath, "utf8");
  try {
    await pool.query(sql);
    return;
  } catch (err) {
    // Existing prod DBs (e.g. allpanal_db) may have case-duplicate unames —
    // CREATE UNIQUE INDEX then fails. Re-apply statement-wise and skip bad indexes.
    console.warn(`[db] ${label} bulk apply failed: ${err.message} — retrying per-statement`);
  }
  const parts = sql
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("--"));
  for (const stmt of parts) {
    try {
      await pool.query(stmt.endsWith(";") ? stmt : `${stmt};`);
    } catch (e) {
      console.warn(`[db] skip (${label}): ${e.message}`);
    }
  }
}

export async function migrate() {
  const schemaPath = path.join(__dirname, "../../sql/schema.sql");
  await applySqlFile(schemaPath, "schema");
  await applySqlFile(
    path.join(__dirname, "../../sql/schema_phase2.sql"),
    "phase2"
  );
  await applySqlFile(
    path.join(__dirname, "../../sql/schema_phase6_admin.sql"),
    "phase6"
  );
  await applySqlFile(
    path.join(__dirname, "../../sql/schema_sessions_patch.sql"),
    "sessions_patch"
  );
  await applySqlFile(
    path.join(__dirname, "../../sql/schema_softapi.sql"),
    "softapi"
  );
  console.log("[db] schema applied");
}

export async function ping() {
  const r = await pool.query("SELECT 1 AS ok");
  return r.rows[0]?.ok === 1;
}
