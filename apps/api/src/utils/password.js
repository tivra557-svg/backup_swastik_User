/**
 * Werkzeug pbkdf2:sha256 hash parity (method="pbkdf2:sha256").
 * Format: pbkdf2:sha256:iterations$salt$hash
 */
import crypto from "crypto";
import { promisify } from "util";

const pbkdf2 = promisify(crypto.pbkdf2);

export async function hashPassword(password, iterations = 260000) {
  const salt = crypto.randomBytes(16).toString("hex");
  const dk = await pbkdf2(
    String(password),
    salt,
    iterations,
    32,
    "sha256"
  );
  return `pbkdf2:sha256:${iterations}$${salt}$${dk.toString("hex")}`;
}

export async function checkPasswordHash(stored, password) {
  if (!stored || !password) return false;
  const m = String(stored).match(
    /^pbkdf2:sha256:(\d+)\$([A-Za-z0-9]+)\$([a-f0-9]+)$/i
  );
  if (!m) return false;
  const iterations = Number(m[1]);
  const salt = m[2];
  const expect = m[3].toLowerCase();
  const dk = await pbkdf2(String(password), salt, iterations, 32, "sha256");
  const got = dk.toString("hex");
  try {
    return crypto.timingSafeEqual(
      Buffer.from(got, "hex"),
      Buffer.from(expect, "hex")
    );
  } catch {
    return got === expect;
  }
}
