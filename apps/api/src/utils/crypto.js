/**
 * CryptoJS-compatible AES (OpenSSL Salted__ / EVP_BytesToKey MD5).
 * Must match Python crypto_utils.py — SPA encrypt/decrypt depends on this.
 */
import crypto from "crypto";
import { config } from "../config.js";

const API_KEY = config.apiCryptoKey;

function evpBytesToKey(password, salt, keyLen = 32, ivLen = 16) {
  let dt = Buffer.alloc(0);
  let prev = Buffer.alloc(0);
  while (dt.length < keyLen + ivLen) {
    prev = crypto
      .createHash("md5")
      .update(Buffer.concat([prev, password, salt]))
      .digest();
    dt = Buffer.concat([dt, prev]);
  }
  return {
    key: dt.subarray(0, keyLen),
    iv: dt.subarray(keyLen, keyLen + ivLen),
  };
}

export function encryptPayload(obj, passphrase = API_KEY) {
  const plaintext = JSON.stringify(obj);
  const salt = crypto.randomBytes(8);
  const { key, iv } = evpBytesToKey(Buffer.from(passphrase, "utf8"), salt);
  const cipher = crypto.createCipheriv("aes-256-cbc", key, iv);
  const padded = Buffer.concat([
    cipher.update(Buffer.from(plaintext, "utf8")),
    cipher.final(),
  ]);
  return Buffer.concat([Buffer.from("Salted__"), salt, padded]).toString(
    "base64"
  );
}

export function decryptPayload(ciphertext, passphrase = API_KEY) {
  const raw = Buffer.from(ciphertext, "base64");
  if (raw.subarray(0, 8).toString() !== "Salted__") {
    throw new Error("Not a salted CryptoJS payload");
  }
  const salt = raw.subarray(8, 16);
  const body = raw.subarray(16);
  const { key, iv } = evpBytesToKey(Buffer.from(passphrase, "utf8"), salt);
  const decipher = crypto.createDecipheriv("aes-256-cbc", key, iv);
  const plain = Buffer.concat([decipher.update(body), decipher.final()]);
  return JSON.parse(plain.toString("utf8"));
}

export function apiResponse(obj) {
  return { data: encryptPayload(obj) };
}

export function apiRequestData(body) {
  if (!body || typeof body !== "object") return {};
  const data = body.data;
  if (typeof data === "string" && data.startsWith("U2FsdGVkX1")) {
    return decryptPayload(data);
  }
  return body;
}
