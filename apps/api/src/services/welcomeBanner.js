import fs from "fs";
import path from "path";
import { config } from "../config.js";

const BANNER_DIR = path.join(
  config.webPublicDir,
  "static",
  "common",
  "wel-banner"
);

const DEFAULT_DESKTOP = [
  "wel-1786364107229.png",
  "wel-1784802626346.png",
  "wel-1784802626346.webp",
];
const DEFAULT_MOBILE = [
  "wel-1786364096906.png",
  "wel-1786364107229.png",
  "wel-1784802617045.png",
  "wel-1784802617045.webp",
];

function exists(file) {
  try {
    return !!(file && fs.existsSync(path.join(BANNER_DIR, file)));
  } catch {
    return false;
  }
}

function preferPng(name) {
  if (!name) return "";
  if (/\.webp$/i.test(name)) {
    const png = name.replace(/\.webp$/i, ".png");
    if (exists(png)) return png;
  }
  return exists(name) ? name : "";
}

function firstExisting(list) {
  for (const f of list) {
    const hit = preferPng(f) || (exists(f) ? f : "");
    if (hit) return hit;
  }
  return "";
}

function readActive() {
  const activePath = path.join(BANNER_DIR, "active.json");
  if (!fs.existsSync(activePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(activePath, "utf8"));
  } catch {
    return {};
  }
}

function listWelFiles() {
  try {
    return fs
      .readdirSync(BANNER_DIR)
      .filter((f) => /^wel-.*\.(png|webp|jpe?g)$/i.test(f));
  } catch {
    return [];
  }
}

/**
 * MERN-local welcome banner for SPA:
 * GET/POST /api/front/welcomebanners → { welcome_banner: { img_desktop, img_mobile, bdesc } }
 * Images served at /common/wel-banner/<file>
 */
export function getWelcomeBannerPayload() {
  const active = readActive();
  let desktop = preferPng(
    String(active.img_desktop || active.desktop || "").trim()
  );
  let mobile = preferPng(
    String(active.img_mobile || active.mobile || "").trim()
  );
  const DEFAULT_BDESC =
    "⚠️ Beware Of Phishing Websites Before Login. Enable Security Auth To Secure Your ID.";

  const bdesc = String(active.bdesc || "").trim() || DEFAULT_BDESC;

  if (!desktop) desktop = firstExisting(DEFAULT_DESKTOP);
  if (!mobile) mobile = firstExisting(DEFAULT_MOBILE) || desktop;

  if (!desktop || !mobile) {
    const files = listWelFiles();
    const pngs = files.filter((f) => /\.png$/i.test(f));
    const pool = pngs.length ? pngs : files;
    if (!desktop && pool[0]) desktop = pool[0];
    if (!mobile && (pool[1] || pool[0])) mobile = pool[1] || pool[0];
  }

  if (!desktop && !mobile) {
    return {
      success: false,
      status: 300,
      msg: "No banner",
      data: { welcome_banner: "" },
    };
  }

  return {
    success: true,
    status: 200,
    msg: "Success",
    data: {
      welcome_banner: {
        img_desktop: desktop,
        img_mobile: mobile || desktop,
        bdesc,
      },
    },
  };
}

export function welcomeBannerDir() {
  return BANNER_DIR;
}
