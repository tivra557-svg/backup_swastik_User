import { config } from "../config.js";
import { migrate, query, pool } from "../db/pool.js";
import { ensurePostgres } from "../db/ensurePostgres.js";
import { hashPassword } from "../utils/password.js";

async function main() {
  await ensurePostgres();
  await migrate();
  const uname = "TEST001";
  const passwordHash = await hashPassword("Test@123");
  const existing = await query(
    `SELECT id FROM users WHERE lower(uname) = lower($1) LIMIT 1`,
    [uname]
  );
  if (existing.rows.length) {
    await query(
      `UPDATE users
       SET password_hash = $1, status = 'active',
           balance = GREATEST(balance, 10000), updated_at = NOW()
       WHERE id = $2`,
      [passwordHash, existing.rows[0].id]
    );
    console.log("updated", uname, existing.rows[0].id);
  } else {
    const r = await query(
      `INSERT INTO users (
         uname, password_hash, balance, exposure, is_demo_user,
         status, currency_code, rules_accepted, credit_reference, exposure_limit
       ) VALUES ($1,$2,10000,0,FALSE,'active','INR',TRUE,10000,0)
       RETURNING id`,
      [uname, passwordHash]
    );
    console.log("created", uname, r.rows[0].id, "password=Test@123");
  }
  console.log("DATABASE_URL", config.databaseUrl.replace(/:[^:@/]+@/, ":***@"));
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
