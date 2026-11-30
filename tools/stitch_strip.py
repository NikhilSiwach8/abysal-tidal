#!/usr/bin/env python3
"""Stitch a frame sequence into one horizontal sprite strip (WebP, alpha kept).

    python3 tools/stitch_strip.py <frames dir> <out.webp> <frame px> [frames to keep]
"""
import glob, os, sys
from PIL import Image

d, out, px = sys.argv[1], sys.argv[2], int(sys.argv[3])
keep = int(sys.argv[4]) if len(sys.argv) > 4 else 0  # resample to this many frames (evenly), 0 = all
frames = sorted(glob.glob(os.path.join(d, "*.png")))
if keep and keep < len(frames):
    frames = [frames[round(i * (len(frames) - 1) / (keep - 1))] for i in range(keep)]
strip = Image.new("RGBA", (px * len(frames), px))
for i, f in enumerate(frames):
    strip.alpha_composite(Image.open(f).convert("RGBA").resize((px, px), Image.LANCZOS), (i * px, 0))
os.makedirs(os.path.dirname(out), exist_ok=True)
strip.save(out, "WEBP", quality=72, method=6)
print(f"{os.path.basename(out)}: {len(frames)} frames, {os.path.getsize(out) // 1024} KB")
