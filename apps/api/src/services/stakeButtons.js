import { query } from "../db/pool.js";
import { getUserByToken } from "./auth.js";

const DEFAULT_STAKE_BUTTONS = {
  game: [
    ["1k", 1000],
    ["2k", 2000],
    ["5k", 5000],
    ["10k", 10000],
    ["20k", 20000],
    ["25k", 25000],
    ["50k", 50000],
    ["75k", 75000],
    ["90k", 90000],
    ["95k", 95000],
  ],
  casino: [
    ["25", 25],
    ["50", 50],
    ["100", 100],
    ["200", 200],
    ["500", 500],
    ["1000", 1000],
  ],
};

function fail(msg, status = 400) {
  return { success: false, status, msg, data: null };
}

function apiBval(raw) {
  const val = Number(raw) || 0;
  return Number.isInteger(val) ? val : Math.round(val * 100) / 100;
}

function payload(rows) {
  return {
    t1: rows.map((row) => ({
      bid: Number(row.id),
      btxt: String(row.btxt || ""),
      bval: apiBval(row.bval),
    })),
    autocon: false,
    t2: [{ brate: 1, bratemin: 1, bratemul: 1 }],
  };
}

function scopeForApi(name) {
  if (name === "buttonlist" || name === "buttonupdate") return "game";
  if (name === "buttonlistcs" || name === "buttonupdatecs") return "casino";
  return null;
}

async function ensureButtons(userId, scope) {
  const existing = await query(
    `SELECT id, btxt, bval, sort_order
     FROM user_stake_buttons
     WHERE user_id = $1 AND scope = $2
     ORDER BY sort_order ASC, id ASC`,
    [userId, scope]
  );
  if (existing.rows.length) return existing.rows;

  const defaults = DEFAULT_STAKE_BUTTONS[scope] || [];
  const rows = [];
  for (let idx = 0; idx < defaults.length; idx++) {
    const [label, amount] = defaults[idx];
    const r = await query(
      `INSERT INTO user_stake_buttons (user_id, scope, btxt, bval, sort_order)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, btxt, bval, sort_order`,
      [userId, scope, label, amount, idx]
    );
    rows.push(r.rows[0]);
  }
  return rows;
}

export async function handleStakeButtonApi(name, token, req) {
  const scope = scopeForApi(name);
  if (!scope) return fail("Unknown", 404);

  if (name === "buttonlist" || name === "buttonlistcs") {
    const auth = token ? await getUserByToken(token) : null;
    if (!auth) {
      const defaults = DEFAULT_STAKE_BUTTONS[scope] || [];
      const rows = defaults.map(([label, amount], idx) => ({
        id: idx + 1,
        btxt: label,
        bval: amount,
        sort_order: idx,
      }));
      return { success: true, status: 200, msg: "Success", data: payload(rows) };
    }
    const rows = await ensureButtons(auth.user.id, scope);
    return { success: true, status: 200, msg: "Success", data: payload(rows) };
  }

  // buttonupdate / buttonupdatecs
  const auth = await getUserByToken(token);
  if (!auth) return fail("Please Login", 401);
  const btns = req?.btns;
  if (!Array.isArray(btns) || !btns.length) return fail("Invalid request.", 100);

  await ensureButtons(auth.user.id, scope);
  for (let idx = 0; idx < btns.length; idx++) {
    const btn = btns[idx] || {};
    const bid = Number(btn.bid || btn.id || 0);
    const btxt = String(btn.btxt || btn.bname || "");
    const bval = Number(btn.bval ?? btn.bvalue ?? 0);
    if (bid > 0) {
      await query(
        `UPDATE user_stake_buttons
         SET btxt = $1, bval = $2, sort_order = $3
         WHERE id = $4 AND user_id = $5 AND scope = $6`,
        [btxt, bval, idx, bid, auth.user.id, scope]
      );
    } else {
      await query(
        `INSERT INTO user_stake_buttons (user_id, scope, btxt, bval, sort_order)
         VALUES ($1, $2, $3, $4, $5)`,
        [auth.user.id, scope, btxt, bval, idx]
      );
    }
  }
  const rows = await ensureButtons(auth.user.id, scope);
  return { success: true, status: 200, msg: "Success", data: payload(rows) };
}
