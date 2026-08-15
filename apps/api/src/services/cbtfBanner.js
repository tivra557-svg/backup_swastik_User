import fs from "fs";
import path from "path";
import { config } from "../config.js";

const BANNER_DIR = path.join(
  config.webPublicDir,
  "static",
  "common",
  "cbtf-banner"
);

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

function readActive() {
  const activePath = path.join(BANNER_DIR, "active.json");
  if (!fs.existsSync(activePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(activePath, "utf8"));
  } catch {
    return {};
  }
}

/**
 * IN with Places (CBTF) game-detail popup banner.
 * GET/POST /api/front/cbtfinplacesbanner → { cbtf_banner: { enabled, img_desktop, img_mobile, bdesc } }
 * Images at /common/cbtf-banner/<file>
 */
export function getCbtfBannerPayload() {
  const active = readActive();
  if (String(active.enabled || "1").trim() === "0") {
    return {
      success: true,
      status: 200,
      msg: "Disabled",
      data: { cbtf_banner: { enabled: false } },
    };
  }

  const desktop = preferPng(
    String(active.img_desktop || active.desktop || "").trim()
  );
  const mobile = preferPng(
    String(active.img_mobile || active.mobile || "").trim()
  );
  const bdesc =
    String(active.bdesc || "").trim() ||
    "India Horse Racing (IN with Places) — verify race time and venue before placing bets.";

  if (!desktop && !mobile && !bdesc) {
    return {
      success: false,
      status: 300,
      msg: "No banner",
      data: { cbtf_banner: "" },
    };
  }

  return {
    success: true,
    status: 200,
    msg: "Success",
    data: {
      cbtf_banner: {
        enabled: true,
        img_desktop: desktop,
        img_mobile: mobile || desktop,
        bdesc,
      },
    },
  };
}

export function cbtfBannerDir() {
  return BANNER_DIR;
}
