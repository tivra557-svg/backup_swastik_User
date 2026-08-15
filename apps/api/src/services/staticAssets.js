import fs from "fs";
import path from "path";
import { config } from "../config.js";

const FRONT_CDN_BASES = [
  "https://versionobj.ecoassetsservice.com/v105/static/front/",
  "https://versionobj.ecoassetsservice.com/v104/static/front/",
];

const CASINO_ICON_BASES = [
  "https://sitethemedata.com/casino_icons",
  "https://dataobj.ecoassetsservice.com/casino-icons",
  "https://dataobj.ecoassetsservice.com/casino_icons",
  "https://versionobj.ecoassetsservice.com/v105/casino-icons",
  "https://versionobj.ecoassetsservice.com/v104/casino-icons",
];

const RACE_ICON_BASES = [
  "https://sitethemedata.com/race_icons",
];

const VIDEOPLAYER_CDN_BASES = [
  "https://versionobj.ecoassetsservice.com/v105/static/videoplayer/",
  "https://versionobj.ecoassetsservice.com/v104/static/videoplayer/",
];

function safeRel(subpath) {
  const p = decodeURIComponent(String(subpath || ""))
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (!p || p.split("/").includes("..")) return "";
  return p;
}

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".eot": "application/vnd.ms-fontobject",
    ".map": "application/json",
    ".html": "text/html; charset=utf-8",
  };
  return map[ext] || "application/octet-stream";
}

async function fetchBytes(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; WinjetMern/1.0)",
        Accept: "*/*",
        Referer: "https://winjet247.com/home",
      },
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length >= 40 ? buf : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function localFrontCandidates(subpath) {
  const rel = safeRel(subpath);
  if (!rel) return [];
  const pub = config.webPublicDir;
  const local = path.join(pub, "scraped_site", "local");
  return [
    path.join(pub, "static", "front", rel),
    path.join(local, "static", "front", rel),
    // CSS relative ../fonts often lands wrong; try icons/images
    rel.startsWith("fonts/")
      ? path.join(local, "icons", "images", path.basename(rel))
      : null,
    path.join(pub, "static", "front", "img", rel),
    path.join(local, "static", "front", "img", rel),
  ].filter(Boolean);
}

function readLocalFile(candidates) {
  for (const fp of candidates) {
    try {
      if (fs.existsSync(fp) && fs.statSync(fp).isFile() && fs.statSync(fp).size > 40) {
        return { buf: fs.readFileSync(fp), mime: mimeFor(fp), path: fp };
      }
    } catch {
      /* continue */
    }
  }
  return null;
}

export async function resolveStaticFront(subpath) {
  const rel = safeRel(subpath);
  if (!rel) return null;
  const hit = readLocalFile(localFrontCandidates(rel));
  if (hit) return hit;

  const cacheDir = path.join(config.webPublicDir, "static", "front");
  const dest = path.join(cacheDir, rel);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 40) {
    return { buf: fs.readFileSync(dest), mime: mimeFor(dest), path: dest };
  }

  for (const base of FRONT_CDN_BASES) {
    const buf = await fetchBytes(base + rel);
    if (!buf) continue;
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, buf);
      console.log(`[static/front] cached ${rel} (${buf.length}b)`);
    } catch (e) {
      console.warn(`[static/front] cache write fail ${rel}:`, e.message);
    }
    return { buf, mime: mimeFor(rel), path: dest };
  }
  return null;
}

function casinoIconLookups(subpath) {
  let norm = safeRel(subpath);
  while (norm.includes("//")) norm = norm.replace(/\/\//g, "/");
  if (!norm) return [];
  const paths = [norm];
  if (!norm.startsWith("lc/")) paths.unshift(`lc/${norm}`);
  if (norm.startsWith("lc/") && norm.slice(3) && !paths.includes(norm.slice(3))) {
    paths.push(norm.slice(3));
  }
  // Fantasy SPA uses /static/casino_icons/other/{imgpath}
  if (!norm.startsWith("other/")) paths.push(`other/${norm}`);
  if (norm.startsWith("other/") && norm.slice(6) && !paths.includes(norm.slice(6))) {
    paths.push(norm.slice(6));
  }
  return [...new Set(paths)];
}

function localCasinoCandidates(rel) {
  const pub = config.webPublicDir;
  const local = path.join(pub, "scraped_site", "local");
  return [
    path.join(pub, "static", "casino_icons", rel),
    path.join(pub, "static", "casino-icons", rel),
    path.join(local, "static", "casino_icons", rel),
    path.join(local, "static", "casino-icons", rel),
  ];
}

function isRealJpegBuf(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length > 40 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  );
}

export async function resolveCasinoIcon(subpath) {
  const lookups = casinoIconLookups(subpath);
  for (const rel of lookups) {
    // Always prefer a real .jpg twin over a heavy .gif (lobby tiles).
    if (/\.(gif|jpg|jpeg)$/i.test(rel)) {
      const stem = rel.replace(/\.(jpg|jpeg|gif)$/i, "");
      for (const ext of [".jpg", ".jpeg"]) {
        const jpgHit = readLocalFile(localCasinoCandidates(stem + ext));
        if (jpgHit && isRealJpegBuf(jpgHit.buf)) {
          return { ...jpgHit, mime: "image/jpeg" };
        }
      }
    }
    const hit = readLocalFile(localCasinoCandidates(rel));
    if (hit) return hit;
    // last-resort: gif if jpg missing
    if (/\.(jpg|jpeg)$/i.test(rel)) {
      const stem = rel.replace(/\.(jpg|jpeg)$/i, "");
      const alt = readLocalFile(localCasinoCandidates(stem + ".gif"));
      if (alt) return alt;
    }
  }

  for (const rel of lookups) {
    for (const base of CASINO_ICON_BASES) {
      const buf = await fetchBytes(`${base.replace(/\/$/, "")}/${rel}`);
      if (!buf) continue;
      const dest = path.join(
        config.webPublicDir,
        "scraped_site",
        "local",
        "static",
        "casino_icons",
        rel
      );
      try {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
        console.log(`[casino_icons] cached ${rel} (${buf.length}b)`);
      } catch {
        /* ignore */
      }
      return { buf, mime: mimeFor(rel), path: dest };
    }
  }
  return null;
}

function localRaceCandidates(rel) {
  const pub = config.webPublicDir;
  const local = path.join(pub, "scraped_site", "local");
  return [
    path.join(local, "race_icons", rel),
  ];
}

export async function resolveRaceIcon(subpath) {
  const rel = safeRel(subpath);
  if (!rel) return null;

  const hit = readLocalFile(localRaceCandidates(rel));
  if (hit) return hit;

  // CDN fallback + local cache
  for (const base of RACE_ICON_BASES) {
    const buf = await fetchBytes(`${base.replace(/\/$/, "")}/${rel}`);
    if (!buf) continue;
    const dest = path.join(
      config.webPublicDir,
      "scraped_site",
      "local",
      "race_icons",
      rel
    );
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, buf);
      console.log(`[race_icons] cached ${rel} (${buf.length}b)`);
    } catch {
      /* ignore */
    }
    return { buf, mime: mimeFor(rel), path: dest };
  }

  // Fallback: use generic horse runner icon from /static/front/img/horse/{num}.png
  // rel is like "635418153/50.png" — extract the filename (runner number)
  const parts = rel.split("/");
  const filename = parts[parts.length - 1] || "";
  const num = filename.replace(/\.[^.]+$/, ""); // "50" from "50.png"
  if (num && /^\d+$/.test(num)) {
    // Map runner num to available 1-12 icons
    const idx = (parseInt(num, 10) % 12) || 12;
    const fallbackPath = path.join(
      config.webPublicDir,
      "static",
      "front",
      "img",
      "horse",
      `${idx}.png`
    );
    if (fs.existsSync(fallbackPath)) {
      const buf = fs.readFileSync(fallbackPath);
      return { buf, mime: "image/png" };
    }
  }

  return null;
}

/** /videoplayer/apsara/* — CDN fallback (Flask static_videoplayer parity). */
export async function resolveVideoPlayer(subpath) {
  const rel = safeRel(subpath);
  if (!rel) return null;
  const pub = config.webPublicDir;
  const locals = [
    path.join(pub, "videoplayer", rel),
    path.join(pub, "static", "videoplayer", rel),
    path.join(pub, "scraped_site", "local", "static", "videoplayer", rel),
    path.join(
      pub,
      "scraped_site",
      "assets",
      "versionobj.ecoassetsservice.com",
      "v105",
      "static",
      "videoplayer",
      rel
    ),
  ];
  for (const fp of locals) {
    try {
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        return { buf: fs.readFileSync(fp), mime: mimeFor(fp), path: fp };
      }
    } catch {
      /* ignore */
    }
  }
  for (const base of VIDEOPLAYER_CDN_BASES) {
    const buf = await fetchBytes(`${base.replace(/\/$/, "")}/${rel}`);
    if (!buf || buf.length < 32) continue;
    // Reject SPA/HTML mistaken for CSS/JS (CDN/origin often return index.html).
    const head = buf.subarray(0, 64).toString("utf8").trimStart().toLowerCase();
    if (head.startsWith("<!doctype") || head.startsWith("<html")) continue;
    const dest = path.join(pub, "videoplayer", rel);
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, buf);
      console.log(`[videoplayer] cached ${rel} (${buf.length}b)`);
    } catch {
      /* ignore */
    }
    return { buf, mime: mimeFor(rel), path: dest };
  }
  return null;
}

export { mimeFor, safeRel };
