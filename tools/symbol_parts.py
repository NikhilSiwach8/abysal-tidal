#!/usr/bin/env python3
"""Cut symbol paintings into animatable parts (for video/ SymbolAnim).

    <python with numpy+scipy> tools/symbol_parts.py

Writes art/generated/symbols/parts/:
  S_base.png / S_needle.png, S2_base.png / S2_needle.png
      the compass needle (connected shape through the dial centre) and the compass with the
      needle painted out (nearest-colour fill + blur), so the needle can spin over its own dial
  H5_mask.png       the golden trident (largest gold shape), soft-edged, to split it from its waves
  L*_ink.png / L*_wash.png
      the card ranks split into black brush ink and the watercolour wash behind it
and parts/meta.json with pivot points (dial centre, needle pivot, lure position).
"""
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, "art", "generated", "symbols")
OUT = os.path.join(SRC, "parts")
os.makedirs(OUT, exist_ok=True)
meta = {}


def load(name):
    return np.array(Image.open(os.path.join(SRC, f"{name}.png")).convert("RGBA")).astype(np.float32)


def save(arr, name):
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA" if arr.ndim == 3 else "L").save(os.path.join(OUT, name))


def feather(mask, grow=0, blur=1.5):
    m = mask.copy()
    if grow > 0:
        m = ndimage.binary_dilation(m, iterations=grow)
    return np.clip(ndimage.gaussian_filter(m.astype(np.float32), blur), 0, 1)


def component_through(mask, point):
    lab, n = ndimage.label(mask)
    y, x = point
    # nearest labelled pixel to the point
    if lab[y, x] == 0:
        d, (iy, ix) = ndimage.distance_transform_edt(lab == 0, return_indices=True)
        y, x = iy[y, x], ix[y, x]
    return lab == lab[y, x]


def inpaint(rgba, hole, blur=3.0):
    """Fill `hole` with the nearest outside colours, then soften the patch."""
    _, (iy, ix) = ndimage.distance_transform_edt(hole, return_indices=True)
    filled = rgba[iy, ix]
    soft = np.stack([ndimage.gaussian_filter(filled[..., c], blur) for c in range(4)], -1)
    out = rgba.copy()
    out[hole] = soft[hole]
    return out


# ---------------------------------------------------------------- compasses: needle + dial
for code, name, pick in [
    ("S", "S_compass", lambda r, g, b: (r > 150) & (r - g > 70) & (r - b > 70)),
    ("S2", "S2_abyssal_compass", lambda r, g, b: (g > 140) & (b > 130) & (r < 130) & (g - r > 50)),
]:
    a = load(name)
    H, W = a.shape[:2]
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    col = pick(r, g, b) & (al > 200)
    # the dial centre: middle of the round face (largest light, low-saturation area in the middle)
    cy, cx = int(H * 0.47), int(W * 0.5)
    yy, xx = np.mgrid[:H, :W]
    near = (yy - cy) ** 2 + (xx - cx) ** 2 < (0.27 * W) ** 2
    lab, n = ndimage.label(ndimage.binary_closing(col & near, iterations=2))
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    needle = lab == (int(np.argmax(sizes)) + 1)
    # include the dark outline around the coloured needle
    dark = (np.max(a[..., :3], -1) < 90) & (al > 200)
    ring = ndimage.binary_dilation(needle, iterations=5) & ~needle & dark
    needle_full = ndimage.binary_closing(needle | ring, iterations=2)
    # pivot: the needle's end nearest the dial centre (its hub)
    ys, xs = np.where(needle_full)
    k = int(np.argmin((ys - cy) ** 2 + (xs - cx) ** 2))
    pivot = (float(xs[k] / W), float(ys[k] / H))
    hole = ndimage.binary_dilation(needle_full, iterations=4)
    base = inpaint(a, hole)
    layer = a.copy()
    layer[..., 3] = al * feather(needle_full, 1, 0.8)
    save(base, f"{code}_base.png")
    save(layer, f"{code}_needle.png")
    meta[code] = {"pivot": pivot, "needlePixels": int(needle_full.sum())}

# ---------------------------------------------------------------- trident vs its waves
a = load("H5_trident")
r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
gold = (r > 120) & (g > 80) & (r - b > 55) & (g - b > 25) & (r - g < 110) & (al > 200)
lab, n = ndimage.label(ndimage.binary_closing(gold, iterations=5))
sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
trident = lab == (int(np.argmax(sizes)) + 1)
dark = (np.max(a[..., :3], -1) < 80)
trident = ndimage.binary_closing(trident | (ndimage.binary_dilation(trident, iterations=4) & dark), iterations=3)
m = feather(trident, 1, 1.2)
save((m * 255), "H5_mask.png")
meta["H5"] = {"pixels": int(trident.sum())}

# ---------------------------------------------------------------- card ranks: ink and wash
for code, name in [("L1", "L1_ten"), ("L2", "L2_jack"), ("L3", "L3_queen"), ("L4", "L4_king"), ("L5", "L5_ace")]:
    a = load(name)
    rgb, al = a[..., :3], a[..., 3]
    lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
    sat = rgb.max(-1) - rgb.min(-1)
    ink = ((lum < 95) | ((lum < 135) & (sat < 40))) & (al > 60)
    ink = ndimage.binary_opening(ink, iterations=1)
    k = feather(ink, 0, 0.8)
    inkL = a.copy(); inkL[..., 3] = al * k
    washL = inpaint(a, ndimage.binary_dilation(ink, iterations=3), 14.0)
    washL[..., 3] = np.minimum(washL[..., 3], al) * (1 - 0.0 * k)
    save(inkL, f"{code}_ink.png")
    save(washL, f"{code}_wash.png")

# ---------------------------------------------------------------- anglerfish lure
a = load("H3_anglerfish")
r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
H, W = al.shape
lure = (r > 220) & (g > 190) & (b < 170) & (al > 200)
lab, n = ndimage.label(lure)
sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
ys, xs = np.where(lab == (int(np.argmax(sizes)) + 1))
meta["H3"] = {"lure": (float(xs.mean() / W), float(ys.mean() / H))}

json.dump(meta, open(os.path.join(OUT, "meta.json"), "w"), indent=1)
print(json.dumps(meta, indent=1))
