import { query, withTransaction } from "../db/pool.js";
import { getUserByToken } from "./auth.js";

/** Plain JSON (not CryptoJS) — matches Flask support-chat + widget/page. */

async function ensureTables(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS support_threads (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL UNIQUE,
      username TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      user_unread INT NOT NULL DEFAULT 0,
      owner_unread INT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS support_messages (
      id BIGSERIAL PRIMARY KEY,
      thread_id BIGINT NOT NULL REFERENCES support_threads(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL,
      sender_id BIGINT,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await client.query(`
    CREATE INDEX IF NOT EXISTS support_messages_thread_id_idx
      ON support_messages (thread_id, id)`);
}

function msgDict(row) {
  return {
    id: Number(row.id),
    thread_id: Number(row.thread_id),
    sender_role: String(row.sender_role || ""),
    sender_id: row.sender_id != null ? Number(row.sender_id) : null,
    body: String(row.body || ""),
    created_at: row.created_at
      ? new Date(row.created_at).toISOString()
      : null,
  };
}

function jsonOk(data) {
  return { status: 200, data };
}

function jsonErr(status, msg) {
  return { status, msg };
}

async function getOrCreateThread(client, uid, uname) {
  const hit = await client.query(
    `SELECT * FROM support_threads WHERE user_id = $1 LIMIT 1`,
    [uid]
  );
  if (hit.rows.length) {
    const row = hit.rows[0];
    if (uname && String(row.username || "") !== uname) {
      await client.query(
        `UPDATE support_threads SET username = $1, updated_at = NOW() WHERE id = $2`,
        [uname, row.id]
      );
      row.username = uname;
    }
    return row;
  }
  const ins = await client.query(
    `INSERT INTO support_threads (user_id, username, status)
     VALUES ($1, $2, 'open') RETURNING *`,
    [uid, uname || ""]
  );
  return ins.rows[0];
}

async function authUid(token) {
  const auth = await getUserByToken(token);
  if (!auth?.user?.id) return null;
  return {
    uid: Number(auth.user.id),
    uname: String(auth.user.uname || auth.user.username || ""),
  };
}

export async function supportChatThread(token) {
  const a = await authUid(token);
  if (!a) return jsonErr(401, "Login required");
  try {
    return await withTransaction(async (client) => {
      await ensureTables(client);
      const thread = await getOrCreateThread(client, a.uid, a.uname);
      const tid = Number(thread.id);
      const msgs = await client.query(
        `SELECT * FROM support_messages WHERE thread_id = $1
         ORDER BY id ASC LIMIT 500`,
        [tid]
      );
      const userUnread = Number(thread.user_unread || 0);
      return jsonOk({
        thread_id: tid,
        thread: {
          id: tid,
          status: String(thread.status || "open"),
          user_unread: userUnread,
          owner_unread: Number(thread.owner_unread || 0),
        },
        messages: msgs.rows.map(msgDict),
        user_unread: userUnread,
      });
    });
  } catch (e) {
    console.error("[support-chat] thread", e.message);
    return jsonErr(500, "Chat unavailable");
  }
}

export async function supportChatMessages(token, afterId = 0) {
  const a = await authUid(token);
  if (!a) return jsonErr(401, "Login required");
  const after = Number(afterId) || 0;
  try {
    return await withTransaction(async (client) => {
      await ensureTables(client);
      const th = await client.query(
        `SELECT * FROM support_threads WHERE user_id = $1 LIMIT 1`,
        [a.uid]
      );
      if (!th.rows.length) {
        return jsonOk({ messages: [], user_unread: 0 });
      }
      const thread = th.rows[0];
      const tid = Number(thread.id);
      const msgs =
        after > 0
          ? await client.query(
              `SELECT * FROM support_messages
               WHERE thread_id = $1 AND id > $2
               ORDER BY id ASC LIMIT 200`,
              [tid, after]
            )
          : await client.query(
              `SELECT * FROM support_messages WHERE thread_id = $1
               ORDER BY id ASC LIMIT 500`,
              [tid]
            );
      return jsonOk({
        thread_id: tid,
        messages: msgs.rows.map(msgDict),
        user_unread: Number(thread.user_unread || 0),
      });
    });
  } catch (e) {
    console.error("[support-chat] messages", e.message);
    return jsonErr(500, "Chat unavailable");
  }
}

const lastSend = new Map();

export async function supportChatSend(token, bodyRaw = {}) {
  const a = await authUid(token);
  if (!a) return jsonErr(401, "Login required");
  const now = Date.now();
  const last = lastSend.get(a.uid) || 0;
  if (now - last < 1000) return jsonErr(429, "Please wait a moment");
  const body = String(bodyRaw.body || bodyRaw.message || "").trim();
  if (!body) return jsonErr(400, "Message required");
  if (body.length > 2000) return jsonErr(400, "Message too long (max 2000)");
  try {
    const out = await withTransaction(async (client) => {
      await ensureTables(client);
      const thread = await getOrCreateThread(client, a.uid, a.uname);
      const tid = Number(thread.id);
      const ins = await client.query(
        `INSERT INTO support_messages (thread_id, sender_role, sender_id, body)
         VALUES ($1, 'user', $2, $3) RETURNING *`,
        [tid, a.uid, body]
      );
      await client.query(
        `UPDATE support_threads
         SET last_message_at = NOW(), updated_at = NOW(), status = 'open',
             owner_unread = COALESCE(owner_unread, 0) + 1
         WHERE id = $1`,
        [tid]
      );
      return jsonOk({ message: msgDict(ins.rows[0]), thread_id: tid });
    });
    lastSend.set(a.uid, now);
    return out;
  } catch (e) {
    console.error("[support-chat] send", e.message);
    return jsonErr(500, "Chat unavailable");
  }
}

export async function supportChatRead(token) {
  const a = await authUid(token);
  if (!a) return jsonErr(401, "Login required");
  try {
    await query(
      `UPDATE support_threads SET user_unread = 0, updated_at = NOW()
       WHERE user_id = $1`,
      [a.uid]
    );
    return jsonOk({ ok: true });
  } catch (e) {
    console.error("[support-chat] read", e.message);
    return jsonErr(500, "Chat unavailable");
  }
}
