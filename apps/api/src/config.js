import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../../.env") });
dotenv.config({ path: path.join(__dirname, "../.env") });

function num(key, fallback) {
  const v = process.env[key];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function flag(key, defaultTrue) {
  const v = String(process.env[key] ?? "").trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes") return true;
  if (v === "0" || v === "false" || v === "no") return false;
  return defaultTrue;
}

const nodeEnv = String(process.env.NODE_ENV || "development").toLowerCase();
const isProduction = nodeEnv === "production";

export const config = {
  port: num("PORT", 4957),
  nodeEnv,
  isProduction,
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgresql://postgres:postgres@127.0.0.1:5432/winjet247",
  apiCryptoKey:
    process.env.API_CRYPTO_KEY || "cae7b808-8b1e-4f47-87a5-1a4b6a08030e",
  demoPassword: process.env.DEMO_USER_PASSWORD || "demo123",
  demoBalance: num("DEMO_LOGIN_BALANCE", 1500),
  demoCreditRef: num("DEMO_CREDIT_REFERENCE", 1500),
  demoExposureLimit: num("DEMO_EXPOSURE_LIMIT", 0),
  /** Demo login off in production unless DEMO_LOGIN=1; also off if DEMO_LOGIN=0 */
  demoLoginEnabled: (() => {
    const f = String(process.env.DEMO_LOGIN || "").trim();
    if (f === "0") return false;
    if (f === "1") return true;
    return !isProduction;
  })(),
  /**
   * Settle token — required in production (boot fails if empty).
   * Dev: optional unless REQUIRE_SETTLE_TOKEN=1.
   */
  internalSettleToken: String(process.env.INTERNAL_SETTLE_TOKEN || "").trim(),
  requireSettleToken: (() => {
    if (flag("REQUIRE_SETTLE_TOKEN", false)) return true;
    return isProduction;
  })(),
  /** Embedded PG only for local/dev — never in production unless ALLOW_EMBEDDED_PG=1 */
  allowEmbeddedPostgres: flag("ALLOW_EMBEDDED_PG", !isProduction),
  /** Auto-seed TEST001 — off in production */
  seedTestUser: flag("SEED_TEST_USER", !isProduction),
  /** Comma-separated allowed browser origins (required for credentialed CORS in prod) */
  corsOrigins: String(process.env.CORS_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  trustProxy: flag("TRUST_PROXY", isProduction),
  cookieSecure: flag("COOKIE_SECURE", isProduction),
  oddsApiUrl: (process.env.ODDS_API_URL || "").replace(/\/$/, ""),
  oddsApiEnabled: process.env.ODDS_API === "1",
  macRelayUrl: (process.env.MAC_API_RELAY_URL || "").replace(/\/$/, ""),
  /** Dedicated casino/data PC relay (8787); falls back to macRelayUrl. */
  casinoRelayUrl: (
    process.env.CASINO_API_RELAY_URL ||
    process.env.CASINO_RELAY_URL ||
    ""
  ).replace(/\/$/, ""),
  // Same SPA feed crypto as prod — used when local :8877/:8887 tunnels are down
  liveUpstreamUrl: (
    process.env.LIVE_UPSTREAM_URL ||
    process.env.WINJET_LIVE_UPSTREAM ||
    ""
  ).replace(/\/$/, ""),
  liveUpstreamTimeout: num("LIVE_UPSTREAM_TIMEOUT", 12),
  highlightStaleFirstSec: num("HIGHLIGHT_STALE_FIRST_SEC", 300),
  /** Revalidate highlight in background after this many seconds (SWR). */
  highlightRevalidateSec: num("HIGHLIGHT_REVALIDATE_SEC", 2),
  /** Match-detail board: serve cache ≤ N sec, then refresh live (real-time odds). */
  gameBoardStaleFirstSec: num("GAME_BOARD_STALE_FIRST_SEC", 2.5),
  gameBoardSwrSec: num("GAME_BOARD_SWR_SEC", 8),
  highlightOddsTimeout: num("HIGHLIGHT_ODDS_TIMEOUT", 1.0),
  // Odds-api hard_timeout is 2s (then stale). 1.2s aborted before stale → empty stub board.
  gameBoardOddsTimeout: num("GAME_BOARD_ODDS_TIMEOUT", 3.2),
  highlightLastGoodTtl: num("HIGHLIGHT_LAST_GOOD_TTL", 600),
  sportsRelayFrameTimeout: num("SPORTS_RELAY_FRAME_TIMEOUT", 1.2),
  brandName: process.env.BRAND_NAME || "WINJET247",
  webPublicDir: path.resolve(
    __dirname,
    process.env.WEB_PUBLIC_DIR || "../../web/public"
  ),
};

/** Fail fast on unsafe production config. */
export function assertProductionConfig() {
  if (!config.isProduction) return;
  const errors = [];
  if (config.requireSettleToken && !config.internalSettleToken) {
    errors.push("INTERNAL_SETTLE_TOKEN is required in production");
  }
  if (!process.env.DATABASE_URL) {
    errors.push("DATABASE_URL must be set in production");
  } else if (
    /:postgres@|:postgres:postgres@|postgres:postgres@/i.test(config.databaseUrl) &&
    process.env.ALLOW_WEAK_DB !== "1"
  ) {
    errors.push(
      "DATABASE_URL looks weak (postgres/postgres) — use a strong password or ALLOW_WEAK_DB=1"
    );
  }
  if (
    config.apiCryptoKey === "cae7b808-8b1e-4f47-87a5-1a4b6a08030e" &&
    process.env.ALLOW_DEFAULT_API_CRYPTO !== "1"
  ) {
    console.warn(
      "[boot] WARN: API_CRYPTO_KEY is the shared default — set a dedicated key or ALLOW_DEFAULT_API_CRYPTO=1"
    );
  }
  if (!config.corsOrigins.length) {
    console.warn(
      "[boot] WARN: CORS_ORIGINS empty — credentialed cross-origin requests will be blocked; set e.g. https://your.domain"
    );
  }
  if (errors.length) {
    for (const e of errors) console.error("[boot] FATAL:", e);
    process.exit(1);
  }
}

export default config;
