import { config } from "../config.js";

/**
 * Gate /api/internal/settle/*.
 * Production (or REQUIRE_SETTLE_TOKEN=1): token mandatory.
 * Accepts Authorization: Bearer or X-Settle-Token only (no ?token= in prod).
 */
export function requireInternalSettleToken(req, res, next) {
  const token = config.internalSettleToken;
  if (!token) {
    if (config.requireSettleToken) {
      return res.status(503).json({
        ok: false,
        msg: "settle token not configured",
      });
    }
    return next();
  }

  const auth = String(req.headers.authorization || "");
  const bearer = auth.toLowerCase().startsWith("bearer ")
    ? auth.slice(7).trim()
    : "";
  const headerTok = String(req.headers["x-settle-token"] || "").trim();
  let got = bearer || headerTok;
  // Query token only outside production (avoids log/referrer leaks).
  if (!got && !config.isProduction) {
    got = String(req.query?.token || "").trim();
  }
  if (got && got === token) return next();

  return res.status(401).json({ ok: false, msg: "settle token required" });
}
