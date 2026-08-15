import { exposureFromOpenRows } from "./exposure.js";
import { v4 as uuidv4 } from "uuid";
import { config } from "../config.js";
import { query, withTransaction } from "../db/pool.js";
import { hashPassword, checkPasswordHash } from "../utils/password.js";

const DEFAULT_GAME_ACCESS = {
  sports: true,
  casino: true,
  fancy: true,
};

function headerExp(exposure) {
  // stoneexch99 / Swastik parity: header Exp is negative (e.g. -600) while
  // My Market cntsoda stays positive. abs(Exp) must equal sum(My Market trade).
  const n = Number(exposure) || 0;
  const rounded = Math.round(n * 100) / 100;
  if (rounded > 0) return -rounded;
  return rounded;
}

function walletAvailable(balance) {
  return Number(balance) || 0;
}

export const DEMO_PLACE_BLOCK_MSG =
  "Sorry for inconvenience! USE Real ID to play all these games.";

export function isDemoAccount(user, token) {
  const t = String(token || "").trim();
  if (t.indexOf("dst_") === 0 || t === "local-demo-token") return true;
  if (!user) return false;
  if (user.is_demo_user || user.isDemoUser) return true;
  const u = String(user.uname || "").trim().toLowerCase();
  return u === "demo" || u.startsWith("demo_");
}

export function rowToLogin(user, token) {
  const bal = walletAvailable(user.balance);
  const uiExp = headerExp(user.exposure);
  const bcode = user.currency_code || user.currencyCode || "INR";
  const isDemo = !!(user.is_demo_user ?? user.isDemoUser);
  const displayName = isDemo ? "Demo" : user.uname;
  // SPA + demo-login-fix treat login:false as first-login → Change Password UI.
  const mustChange = !!(
    user.must_change_password ?? user.mustChangePassword
  );
  return {
    token,
    // SoftAPI / chrome: numeric users.id (digits only). SoftAPI rejects uname letters.
    id: Number(user.id) || 0,
    userId: Number(user.id) || 0,
    uid: Number(user.id) || 0,
    uname: displayName,
    ptype: 1,
    bal,
    exp: uiExp,
    bcode,
    balance: bal,
    exposure: uiExp,
    isDemoUser: isDemo,
    loginType: isDemo ? "demo" : "user",
    login: !mustChange,
    auth: Number(user.auth_level ?? user.authLevel ?? 0),
    ipop: user.ipop !== false,
    rdisplay: false,
    agmno: String(user.agmno || ""),
    agmno1: String(user.agmno1 || ""),
    balanceData: { bal, exp: uiExp, bcode, isDemoUser: isDemo },
    gameAccess: { ...DEFAULT_GAME_ACCESS },
    gameLocks: user.game_locks || user.gameLocks || {},
  };
}

export async function refreshExposure(userId) {
  // Same open-bet set as My Market (marketanalysis): require gmid so header Exp
  // cannot include orphan rows that never appear in the popup trade total.
  const r = await query(
    `SELECT gmid, mid, sid, etid, mname, market_type, otype, stake, liability,
            oname, odds, nat, event_name
     FROM bets
     WHERE user_id = $1
       AND status IN ('pending', 'matched')
       AND gmid IS NOT NULL
       AND TRIM(gmid) <> ''`,
    [userId]
  );
  const exp = exposureFromOpenRows(r.rows);
  await query(
    `UPDATE users SET exposure = $1, updated_at = NOW() WHERE id = $2`,
    [exp, userId]
  );
  return exp;
}

export async function createSession(userId, { ip = "", ua = "", isDemo = false } = {}) {
  const token = isDemo
    ? `dst_${uuidv4().replace(/-/g, "")}`
    : `tok_${uuidv4().replace(/-/g, "")}`;
  // Flask prod schema may lack ip_address — add if missing, then insert.
  try {
    await query(
      `ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64) DEFAULT ''`
    );
  } catch {
    /* ignore */
  }
  try {
    await query(
      `INSERT INTO user_sessions (user_id, token, device_info, ip_address, expires_at, last_seen_at, created_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days', NOW(), NOW())`,
      [userId, token, ua.slice(0, 500), ip]
    );
  } catch (e) {
    // Fallback for older Flask sessions table (no ip_address)
    if (String(e?.message || "").includes("ip_address")) {
      await query(
        `INSERT INTO user_sessions (user_id, token, device_info, expires_at, last_seen_at, created_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '7 days', NOW(), NOW())`,
        [userId, token, ua.slice(0, 500)]
      );
    } else {
      throw e;
    }
  }
  if (!isDemo) {
    await query(
      `UPDATE user_sessions
       SET revoked_at = NOW()
       WHERE user_id = $1
         AND token <> $2
         AND revoked_at IS NULL`,
      [userId, token]
    );
  }
  return token;
}

export async function getUserByToken(token) {
  const tok = String(token || "").trim();
  if (!tok) return null;
  const r = await query(
    `SELECT u.*, s.token
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = $1
       AND s.revoked_at IS NULL
       AND (s.expires_at IS NULL OR s.expires_at > NOW())
       AND u.status = 'active'
     LIMIT 1`,
    [tok]
  );
  if (!r.rows.length) return null;
  const user = r.rows[0];
  const exp = await refreshExposure(user.id);
  user.exposure = exp;
  await query(
    `UPDATE user_sessions SET last_seen_at = NOW() WHERE token = $1`,
    [tok]
  );
  return { user, token: tok };
}

/** Lightweight session check — no exposure refresh (kick poll must not starve odds). */
export async function peekSession(token) {
  const tok = String(token || "").trim();
  if (!tok) return null;
  const r = await query(
    `SELECT s.token
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = $1
       AND s.revoked_at IS NULL
       AND (s.expires_at IS NULL OR s.expires_at > NOW())
       AND u.status = 'active'
     LIMIT 1`,
    [tok]
  );
  if (!r.rows.length) return null;
  return { token: tok };
}

/** Flask parity: token revoked because a newer device logged in. */
export async function sessionKickReason(token) {
  const tok = String(token || "").trim();
  if (!tok || tok.indexOf("dst_") === 0 || tok === "local-demo-token") return null;
  const r = await query(
    `SELECT s.user_id, s.revoked_at, s.created_at, u.uname, u.is_demo_user
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = $1
     LIMIT 1`,
    [tok]
  );
  if (!r.rows.length) return null;
  const row = r.rows[0];
  if (!row.revoked_at) return null;
  const uname = String(row.uname || "").toLowerCase();
  if (row.is_demo_user || uname === "demo" || uname.startsWith("demo_")) return null;
  const newer = await query(
    `SELECT 1
     FROM user_sessions
     WHERE user_id = $1
       AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > NOW())
       AND token <> $2
     LIMIT 1`,
    [row.user_id, tok]
  );
  return newer.rows.length ? "another_device" : null;
}

export async function loginUser(username, password, meta = {}) {
  const uname = String(username || "").trim();
  const passwordStr = String(password || "");
  if (!uname || !passwordStr) return null;

  // Demo is ONLY via POST /api/front/demo-login — never create/open Demo here.
  // (Old shortcut: username "demo" + DEMO_USER_PASSWORD → getDemoUser.)

  // Login by site uname OR numeric users.id (SoftAPI member id).
  let r;
  if (/^\d+$/.test(uname)) {
    r = await query(
      `SELECT * FROM users
       WHERE id = $1 AND status = 'active' AND COALESCE(is_demo_user, FALSE) = FALSE
       LIMIT 1`,
      [Number(uname)]
    );
  } else {
    r = await query(
      `SELECT * FROM users
       WHERE lower(uname) = lower($1) AND status = 'active'
         AND COALESCE(is_demo_user, FALSE) = FALSE
       LIMIT 1`,
      [uname]
    );
  }
  if (!r.rows.length) return null;
  const user = r.rows[0];
  const ok = await checkPasswordHash(user.password_hash, passwordStr);
  if (!ok) return null;
  // Drop any stale SoftAPI hold so header Bal matches credited wallet after login.
  try {
    await query(`DELETE FROM softapi_wallet_state WHERE user_id = $1`, [user.id]);
  } catch {
    /* ignore */
  }
  const token = await createSession(user.id, {
    ...meta,
    isDemo: false,
  });
  return rowToLogin(user, token);
}

export async function getDemoUser(meta = {}) {
  if (!config.demoLoginEnabled) return null;
  const pw = await hashPassword(uuidv4());
  const uname = `demo_${uuidv4().replace(/-/g, "").slice(0, 12)}`;
  const r = await query(
    `INSERT INTO users (
       uname, password_hash, balance, exposure, is_demo_user,
       auth_level, ipop, status, currency_code, must_change_password,
       rules_accepted, bet_locked, credit_reference, exposure_limit
     ) VALUES (
       $1, $2, $3, 0, TRUE, 0, TRUE, 'active', 'INR', FALSE, TRUE, FALSE, $4, $5
     ) RETURNING *`,
    [
      uname,
      pw,
      config.demoBalance,
      config.demoCreditRef,
      config.demoExposureLimit,
    ]
  );
  const user = r.rows[0];
  const token = await createSession(user.id, { ...meta, isDemo: true });
  return rowToLogin(user, token);
}

export async function revokeToken(token) {
  const tok = String(token || "").trim();
  if (!tok) return;
  await withTransaction(async (client) => {
    const s = await client.query(
      `SELECT * FROM user_sessions WHERE token = $1 FOR UPDATE`,
      [tok]
    );
    if (!s.rows.length) return;
    const session = s.rows[0];
    await client.query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1`,
      [session.id]
    );
    const u = await client.query(`SELECT * FROM users WHERE id = $1`, [
      session.user_id,
    ]);
    const user = u.rows[0];
    if (user?.is_demo_user) {
      await client.query(`DELETE FROM bets WHERE user_id = $1`, [user.id]);
      await client.query(
        `UPDATE users
         SET status = 'closed', balance = 0, exposure = 0, updated_at = NOW()
         WHERE id = $1`,
        [user.id]
      );
    }
  });
}
