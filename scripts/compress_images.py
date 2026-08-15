#!/usr/bin/env python3
"""
Compress scraped SPA images in-place (same filenames → no SPA URL changes).

Usage:
  python scripts/compress_images.py --dry-run
  python scripts/compress_images.py                 # write optimized files
  python scripts/compress_images.py --min-kb 80     # only files >= 80KB
  python scripts/compress_images.py --max-edge 1600 # downscale long edge

Skips: *_bak*, node_modules, .git, already-tiny files.
Keeps PNG when transparency needed; JPEG/GIF→optimized; optional WebP sidecar.
"""
from __future__ import annotations

import argparse
import io
import sys
from pathlib import Path

try:
    from PIL import Image, ImageSequence
except ImportError:
    print("Install Pillow: pip install Pillow")
    sys.exit(1)

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PUBLIC = ROOT / "apps" / "web" / "public"
SKIP_PARTS = {"_bak", "_old_", "node_modules", ".git", "__pycache__"}
IMG_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp"}


def should_skip(p: Path) -> bool:
    low = str(p).lower().replace("\\", "/")
    return any(s in low for s in SKIP_PARTS)


def save_jpeg(im: Image.Image, quality: int) -> bytes:
    buf = io.BytesIO()
    rgb = im.convert("RGB") if im.mode not in ("RGB", "L") else im
    rgb.save(buf, format="JPEG", quality=quality, optimize=True, progressive=True)
    return buf.getvalue()


def save_png(im: Image.Image) -> bytes:
    buf = io.BytesIO()
    # palette when possible shrinks icons a lot
    out = im
    if im.mode in ("RGBA", "LA"):
        out = im
    elif im.mode != "P":
        try:
            out = im.convert("P", palette=Image.ADAPTIVE, colors=256)
        except Exception:
            out = im.convert("RGBA") if "A" in im.getbands() else im.convert("RGB")
    out.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def save_webp(im: Image.Image, quality: int) -> bytes:
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=quality, method=6)
    return buf.getvalue()


def maybe_downscale(im: Image.Image, max_edge: int) -> Image.Image:
    if max_edge <= 0:
        return im
    w, h = im.size
    edge = max(w, h)
    if edge <= max_edge:
        return im
    scale = max_edge / float(edge)
    nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
    return im.resize((nw, nh), Image.Resampling.LANCZOS)


def optimize_one(
    path: Path,
    *,
    quality: int,
    max_edge: int,
    write_webp: bool,
    dry_run: bool,
) -> tuple[int, int, str]:
    raw = path.read_bytes()
    before = len(raw)
    ext = path.suffix.lower()

    try:
        im = Image.open(io.BytesIO(raw))
        im.load()
    except Exception as e:
        return before, before, f"skip open: {e}"

    # Animated GIF — leave alone (re-encoding often worse / breaks)
    if ext == ".gif" and getattr(im, "is_animated", False) and getattr(im, "n_frames", 1) > 1:
        return before, before, "skip animated gif"

    im = maybe_downscale(im, max_edge)
    best = raw
    note = "no gain"

    if ext in (".jpg", ".jpeg"):
        cand = save_jpeg(im, quality)
        if len(cand) < len(best):
            best, note = cand, f"jpeg q={quality}"
    elif ext == ".png":
        cand = save_png(im)
        if len(cand) < len(best):
            best, note = cand, "png optimize"
        # Large opaque-ish PNG: also try JPEG-quality WebP sidecar only
        # (never put JPEG bytes into a .png path — breaks SPA).
    elif ext == ".webp":
        cand = save_webp(im, quality)
        if len(cand) < len(best):
            best, note = cand, f"webp q={quality}"
    elif ext == ".gif":
        # static gif → png often better, but keep .gif for SPA
        cand = save_png(im.convert("RGBA"))
        # can't put PNG in .gif path; skip rewrite
        return before, before, "skip static gif rewrite"

    after = len(best)
    if after >= before * 0.98:
        return before, before, "no gain"

    if not dry_run:
        path.write_bytes(best)

    if write_webp and not dry_run and ext in (".png", ".jpg", ".jpeg"):
        try:
            wp = path.with_suffix(".webp")
            if not wp.exists() or wp.stat().st_size > after:
                wp.write_bytes(save_webp(Image.open(io.BytesIO(best)), quality))
                note += "+webp"
        except Exception:
            pass

    return before, after, note


def main() -> int:
    ap = argparse.ArgumentParser(description="Compress SPA images for soft/fast pages")
    ap.add_argument("--public", type=Path, default=DEFAULT_PUBLIC)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--min-kb", type=int, default=40, help="Only touch files >= this size")
    ap.add_argument("--quality", type=int, default=78)
    ap.add_argument("--max-edge", type=int, default=1920, help="0 = no downscale")
    ap.add_argument("--webp", action="store_true", help="Also write .webp sidecars")
    ap.add_argument("--limit", type=int, default=0, help="Max files to process (0=all)")
    args = ap.parse_args()

    root: Path = args.public
    if not root.is_dir():
        print("public dir missing:", root)
        return 1

    min_bytes = args.min_kb * 1024
    files = [
        p
        for p in root.rglob("*")
        if p.is_file()
        and p.suffix.lower() in IMG_EXT
        and not should_skip(p)
        and p.stat().st_size >= min_bytes
    ]
    files.sort(key=lambda p: p.stat().st_size, reverse=True)
    if args.limit > 0:
        files = files[: args.limit]

    saved = 0
    touched = 0
    print(f"scan={len(files)} dry_run={args.dry_run} min_kb={args.min_kb} max_edge={args.max_edge}")
    for p in files:
        before, after, note = optimize_one(
            p,
            quality=args.quality,
            max_edge=args.max_edge,
            write_webp=args.webp,
            dry_run=args.dry_run,
        )
        if after < before:
            touched += 1
            saved += before - after
            rel = p.relative_to(root)
            print(
                f"{'WOULD ' if args.dry_run else ''}OK  "
                f"{before/1024:.0f}->{after/1024:.0f} KB (-{(before-after)/1024:.0f})  {rel}  [{note}]"
            )

    print(
        f"\ndone touched={touched} savedMB={saved/1e6:.2f} "
        f"{'(dry-run)' if args.dry_run else '(written)'}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
