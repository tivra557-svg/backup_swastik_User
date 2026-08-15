/**
 * Auto-start embedded PostgreSQL when DATABASE_URL host is unreachable.
 * Data dir: apps/api/data/pg
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import net from "net";
import { config } from "../config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let embedded = null;

function parseDbUrl(url) {
  try {
    const u = new URL(url);
    return {
      host: u.hostname || "127.0.0.1",
      port: Number(u.port || 5432),
      user: decodeURIComponent(u.username || "postgres"),
      password: decodeURIComponent(u.password || "postgres"),
      database: (u.pathname || "/winjet247").replace(/^\//, "") || "winjet247",
    };
  } catch {
    return {
      host: "127.0.0.1",
      port: 5432,
      user: "postgres",
      password: "postgres",
      database: "winjet247",
    };
  }
}

function canConnect(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok) => {
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", () => done(false));
  });
}

export async function ensurePostgres() {
  const info = parseDbUrl(config.databaseUrl);
  if (await canConnect(info.host, info.port)) {
    console.log(`[db] postgres already up ${info.host}:${info.port}`);
    return { embedded: false, ...info };
  }

  if (!config.allowEmbeddedPostgres) {
    throw new Error(
      `[db] PostgreSQL unreachable at ${info.host}:${info.port} — ` +
        `embedded PG disabled (production). Fix DATABASE_URL or start Postgres.`
    );
  }

  console.log("[db] no postgres on port — starting embedded-postgres…");
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const databaseDir = path.join(__dirname, "../../data/pg");
  fs.mkdirSync(databaseDir, { recursive: true });

  embedded = new EmbeddedPostgres({
    databaseDir,
    user: info.user,
    password: info.password,
    port: info.port,
    persistent: true,
  });

  const marker = path.join(databaseDir, "PG_VERSION");
  if (!fs.existsSync(marker)) {
    await embedded.initialise();
  }
  await embedded.start();
  try {
    await embedded.createDatabase(info.database);
  } catch (e) {
    // already exists is fine
    if (!/already exists/i.test(String(e?.message || e))) {
      console.warn("[db] createDatabase:", e.message || e);
    }
  }
  console.log(`[db] embedded postgres ready :${info.port} db=${info.database}`);
  return { embedded: true, ...info };
}

export async function stopEmbeddedPostgres() {
  if (embedded) {
    try {
      await embedded.stop();
    } catch {
      /* ignore */
    }
    embedded = null;
  }
}
