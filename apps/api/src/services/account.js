import { query } from "../db/pool.js";
import { getUserByToken } from "./auth.js";
import { checkPasswordHash, hashPassword } from "../utils/password.js";

function fail(msg, status = 400) {
  return { success: false, status, msg, data: null };
}

function pickField(req, names) {
  if (!req || typeof req !== "object") return "";
  for (const name of names) {
    if (req[name] != null && String(req[name]) !== "") return String(req[name]);
  }
  // Case-insensitive fallback (SPA / encrypt payloads vary casing).
  const lower = {};
  for (const [k, v] of Object.entries(req)) {
    lower[String(k).toLowerCase()] = v;
  }
  for (const name of names) {
    const v = lower[String(name).toLowerCase()];
    if (v != null && String(v) !== "") return String(v);
  }
  return "";
}

export async function passwordUpdate(token, req) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const current = pickField(req, [
    "oldpassword",
    "oldPassword",
    "currentpassword",
    "currentPassword",
    "password",
  ]);
  const next = pickField(req, [
    "newpassword",
    "newPassword",
    "npassword",
    "pass",
  ]);
  if (!current || !next) return fail("Invalid request.", 100);
  if (String(next).length < 4) return fail("Invalid request.", 100);

  const ok = await checkPasswordHash(auth.user.password_hash, String(current));
  if (!ok) return fail("Password is wrong", 401);

  const passwordHash = await hashPassword(String(next));
  await query(
    `UPDATE users
     SET password_hash = $1, must_change_password = FALSE, updated_at = NOW()
     WHERE id = $2`,
    [passwordHash, auth.user.id]
  );
  return { success: true, status: 200, msg: "Password Updated Successfully", data: null };
}

export async function logActivity(userId, activity, detail = "", ip = "") {
  if (!userId) return;
  await query(
    `INSERT INTO user_activity_log (user_id, activity, detail, ip_address)
     VALUES ($1, $2, $3, $4)`,
    [userId, activity, detail, ip]
  );
}

export async function getActivity(token, req) {
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const limit = Math.min(Number(req?.limit || 50) || 50, 200);
  const r = await query(
    `SELECT id, activity, detail, ip_address, created_at
     FROM user_activity_log
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [auth.user.id, limit]
  );
  return {
    success: true,
    status: 200,
    msg: "Success",
    data: r.rows.map((row) => ({
      id: row.id,
      activity: row.activity,
      detail: row.detail,
      ip: row.ip_address,
      date: row.created_at,
    })),
  };
}
