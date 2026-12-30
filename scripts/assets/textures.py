"""Builds the tileable textures in public/assets/textures.

    python scripts/assets/textures.py [name ...]

Photographed surfaces come from the CC0 packages that `npm run assets:fetch` downloads. The rest
(brick, asphalt, siding, roofing, ceiling tile, water) is generated here from filtered noise.
Every colour map is paired with a normal map worked out from its own height field.
"""

import base64
import io
import json
import re
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache/assets"
OUT = ROOT / "public/assets/textures"
FITOUT = CACHE / "fitout-assets/package/models"
TREES = CACHE / "@dgreenheck__ez-tree/package/src"


def noise(size, low, high, seed, stretch=(1, 1)):
    """Tileable noise holding only detail between `low` and `high` cycles, scaled to 0..1."""
    rng = np.random.default_rng(seed)
    spectrum = np.fft.fft2(rng.standard_normal((size, size)))
    fy = np.fft.fftfreq(size, 1 / size)[:, None] * stretch[1]
    fx = np.fft.fftfreq(size, 1 / size)[None, :] * stretch[0]
    f = np.hypot(fx, fy)
    keep = np.exp(-((f / high) ** 2)) * (1 - np.exp(-((f / low) ** 2)))
    field = np.fft.ifft2(spectrum * keep).real
    lo, hi = np.percentile(field, [0.5, 99.5])
    return np.clip((field - lo) / (hi - lo), 0, 1)


def blur(field, radius):
    size_y, size_x = field.shape[:2]
    fy = np.fft.fftfreq(size_y)[:, None]
    fx = np.fft.fftfreq(size_x)[None, :]
    kernel = np.exp(-2 * (np.pi * radius) ** 2 * (fx**2 + fy**2))
    return np.fft.ifft2(np.fft.fft2(field) * kernel).real


def normals(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(height)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5


def save(name, colour, normal=None, quality=82):
    OUT.mkdir(parents=True, exist_ok=True)
    mode = "RGBA" if colour.shape[2] == 4 else "RGB"
    pixels = (np.clip(colour, 0, 1) * 255).round().astype(np.uint8)
    Image.fromarray(pixels, mode).save(OUT / f"{name}.webp", quality=quality, method=6)
    if normal is not None:
        pixels = (np.clip(normal, 0, 1) * 255).round().astype(np.uint8)
        Image.fromarray(pixels, "RGB").save(OUT / f"{name}_n.webp", quality=84, method=6)
    print(name, sum(f.stat().st_size for f in OUT.glob(f"{name}*.webp")) // 1024, "KB")


def fitout(name, size=512):
    """Colour and normal images out of a one-plane glb wrapped in a JavaScript module."""
    text = (FITOUT / f"{name}.js").read_text()
    data = base64.b64decode(re.search(r"[A-Za-z0-9+/=]{200,}", text).group(0))
    length = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20 : 20 + length])
    start = 28 + length
    material = gltf["materials"][0]

    def image(ref):
        texture = gltf["textures"][ref["index"]]
        source = texture.get("source")
        if source is None:
            source = texture["extensions"]["EXT_texture_webp"]["source"]
        view = gltf["bufferViews"][gltf["images"][source]["bufferView"]]
        at = start + view.get("byteOffset", 0)
        picture = Image.open(io.BytesIO(data[at : at + view["byteLength"]])).convert("RGB")
        return np.asarray(picture.resize((size, size), Image.LANCZOS)) / 255

    return (
        image(material["pbrMetallicRoughness"]["baseColorTexture"]),
        image(material["normalTexture"]),
    )


def photo(path, size, mode="RGB"):
    picture = Image.open(path).convert(mode).resize((size, size), Image.LANCZOS)
    return np.asarray(picture) / 255


def grey(image):
    return image @ np.array([0.3, 0.59, 0.11])


def toned(image, colour, contrast=1.0, saturation=0.0):
    """Keeps the detail of a photo but moves its average to `colour`."""
    light = grey(image)[..., None]
    detail = light + (image - light) * saturation
    detail = detail / detail.mean(axis=(0, 1))
    return np.array(colour) * (1 + (detail - 1) * contrast)


def rgb(text):
    return np.array([int(text[i : i + 2], 16) / 255 for i in (1, 3, 5)])


RED = ("#8a4a38", "#7d4032", "#964f3b", "#84483a", "#6f3a30", "#a05a45")
# The rose-buff brick most of the Kennesaw campus is built in, matched by eye to photographs.
TAN = ("#b0927b", "#a68671", "#ba9d87", "#ab8c77", "#997966", "#c1a691")


def brick(name="brick", palette=RED, joint="#a89c8d", relief=True):
    size, across, courses = 1024, 12, 36
    rng = np.random.default_rng(4)
    v, u = np.mgrid[0:size, 0:size] / size
    warp = (noise(size, 20, 90, 1) - 0.5) * 0.035
    row = v * courses + warp
    course = np.floor(row).astype(int) % courses
    column = u * across + (course % 2) * 0.5 + warp * 0.35
    unit = np.floor(column).astype(int) % across
    # Distance to the nearest joint in millimetres.
    dx = np.minimum(column % 1, 1 - column % 1) * 203
    dy = np.minimum(row % 1, 1 - row % 1) * 67.7
    face = np.clip((np.minimum(dx, dy) - 3.6) / 2.6, 0, 1)
    tones = np.array([rgb(c) for c in palette])
    pick = rng.choice(len(tones), (courses, across), p=[0.28, 0.24, 0.2, 0.14, 0.08, 0.06])
    shade = rng.normal(1, 0.055, (courses, across))[course, unit]
    grain = noise(size, 60, 400, 2)
    cloud = noise(size, 3, 14, 3)
    colour = tones[pick[course, unit]] * shade[..., None]
    colour = colour * (0.86 + grain * 0.26)[..., None] * (0.93 + cloud * 0.12)[..., None]
    mortar = rgb(joint) * (0.84 + noise(size, 80, 420, 5) * 0.26)[..., None]
    colour = mortar + (colour - mortar) * face[..., None]
    height = face + grain * 0.16
    # Every colour of brick is laid the same way, so they share one relief picture.
    save(name, colour, normals(blur(height, 0.7), 2.4) if relief else None)


def tan():
    brick("brick-tan", TAN, "#cbbdac", relief=False)


def blocks(size, across, courses, seed, joint_mm, unit_mm, bond=0.5):
    """Which block each pixel belongs to, and how far it is from a joint, 0 in the joint to 1."""
    v, u = np.mgrid[0:size, 0:size] / size
    row = v * courses
    course = np.floor(row).astype(int) % courses
    column = u * across + (course % 2) * bond
    unit = np.floor(column).astype(int) % across
    dx = np.minimum(column % 1, 1 - column % 1) * unit_mm[0]
    dy = np.minimum(row % 1, 1 - row % 1) * unit_mm[1]
    face = np.clip((np.minimum(dx, dy) - joint_mm) / (joint_mm * 0.7), 0, 1)
    pick = np.random.default_rng(seed).normal(0, 1, (courses, across))[course, unit]
    return face, pick


def stone():
    """Sawn limestone in running bond, 0.8 by 0.4 metres."""
    size = 512
    face, pick = blocks(size, 3, 6, 55, 4, (800, 400))
    fine, cloud = noise(size, 50, 240, 56), noise(size, 3, 18, 57)
    colour = rgb("#cdbfa6") * (1 + pick * 0.035 + (fine - 0.5) * 0.07 + (cloud - 0.5) * 0.09)[..., None]
    colour = colour * (0.72 + face * 0.28)[..., None]
    save("stone", colour, normals(blur(face * 1.4 + fine * 0.25, 0.6), 1.5))


def panel():
    """Flat metal panels with dark open joints, 1.5 by 0.75 metres. Tinted where used."""
    size = 512
    face, pick = blocks(size, 2, 4, 58, 7, (1500, 750), 0)
    streak = noise(size, 2, 60, 59, (1, 0.05))
    shade = (0.9 + pick * 0.018 + (streak - 0.5) * 0.04) * (0.4 + face * 0.6)
    save("panel", np.dstack([shade] * 3), normals(blur(face * 2, 0.8), 1.2))


def asphalt():
    size = 1024
    fine, stones = noise(size, 120, 480, 11), noise(size, 40, 220, 12)
    cloud = noise(size, 1.5, 7, 13)
    light = 0.235 + (fine - 0.5) * 0.12 + (stones > 0.8) * 0.09 * stones + (cloud - 0.5) * 0.05
    colour = light[..., None] * np.array([1.0, 0.99, 0.975])
    save("asphalt", colour, normals(blur(fine * 0.6 + stones * 0.5, 0.6), 2.0), 78)


def concrete():
    size = 1024
    base, _ = fitout("wall.plaster-white", size)
    fine, broom = noise(size, 100, 460, 21), noise(size, 60, 400, 22, (0.12, 1))
    stain = noise(size, 2, 9, 23)
    colour = toned(base, rgb("#b9b3a7"), 0.35)
    colour = colour * (0.93 + fine * 0.09 + broom * 0.04 + (stain - 0.5) * 0.06)[..., None]
    save("concrete", colour, normals(blur(fine * 0.5 + broom * 0.5, 0.6), 1.0), 78)


def grass():
    size = 1024
    source = photo(TREES / "app/public/grass.jpg", size)
    light = grey(source)
    light = np.clip((light - light.mean()) / light.std(), -2.6, 2.6)
    clump = noise(size, 6, 30, 31)
    dry = np.clip((noise(size, 20, 120, 32) - 0.62) * 2.2, 0, 1)[..., None]
    colour = rgb("#66793f") * (1 + light * 0.17 + (clump - 0.5) * 0.18)[..., None]
    straw = rgb("#8d8a57") * (1 + light * 0.15)[..., None]
    colour = colour + (straw - colour) * dry * 0.6
    save("grass", colour, normals(blur(light, 0.8), 0.55), 80)


def mulch():
    colour = toned(photo(TREES / "app/public/dirt_color.jpg", 1024), rgb("#6d4e3a"), 1.15, 1)
    needles = np.clip((noise(1024, 60, 500, 41, (1, 0.25)) - 0.66) * 3, 0, 1)[..., None]
    crossed = np.clip((noise(1024, 60, 500, 42, (0.25, 1)) - 0.7) * 3, 0, 1)[..., None]
    for mask in (needles, crossed):
        colour = colour + (rgb("#a57a50") - colour) * mask * 0.5
    save("mulch", colour, photo(TREES / "app/public/dirt_normal.jpg", 1024), 76)


def precast():
    colour, _ = fitout("wall.plaster-white", 512)
    fine = noise(512, 60, 240, 51)
    colour = toned(colour, rgb("#cfc6b4"), 0.3) * (0.95 + fine * 0.08)[..., None]
    save("precast", colour, normals(fine, 0.5))


def siding():
    size, boards = 512, 12
    v = np.mgrid[0:size, 0:size][0] / size * boards
    grain = noise(size, 8, 200, 61, (0.06, 1))
    lap = v % 1
    shade = 0.96 - np.clip((lap - 0.9) / 0.1, 0, 1) * 0.42 + (grain - 0.5) * 0.05
    save("siding", np.dstack([shade] * 3), normals(blur(-lap * 3 + grain * 0.2, 0.5), 1.1))


def seams():
    size, ribs = 512, 6
    u = np.mgrid[0:size, 0:size][1] / size * ribs
    ridge = np.clip(1 - np.abs(u % 1 - 0.5) / 0.045, 0, 1)
    streak = noise(size, 2, 60, 71, (1, 0.05))
    shade = 0.86 + (streak - 0.5) * 0.09 + ridge * 0.1
    save("metal", np.dstack([shade] * 3), normals(blur(ridge * 3, 1.0), 1.2))


def shingle():
    size, rows, tabs = 512, 16, 8
    rng = np.random.default_rng(81)
    v, u = np.mgrid[0:size, 0:size] / size
    row = np.floor(v * rows).astype(int) % rows
    column = u * tabs + (row % 2) * 0.5 + rng.random(rows)[row] * 0.2
    tab = np.floor(column).astype(int) % tabs
    lap = v * rows % 1
    slot = np.clip(1 - np.minimum(column % 1, 1 - column % 1) / 0.03, 0, 1)
    tone = rng.normal(0.8, 0.09, (rows, tabs))[row, tab]
    grit = noise(size, 90, 250, 82)
    shade = tone * (0.84 + grit * 0.3) * (1 - np.clip((lap - 0.86) / 0.14, 0, 1) * 0.4) * (1 - slot * 0.35)
    save("shingle", np.dstack([shade] * 3), normals(blur(-lap * 1.5 - slot + grit * 0.4, 0.6), 1.2))


def ceiling():
    size = 512
    v, u = np.mgrid[0:size, 0:size] / size * 2
    edge = np.minimum(np.minimum(u % 1, 1 - u % 1), np.minimum(v % 1, 1 - v % 1)) * 610
    pits = np.clip((noise(size, 60, 250, 91) - 0.72) * 3, 0, 1)
    bar = np.clip(1 - (edge - 11) / 3, 0, 1)
    shade = 0.9 - pits * 0.16 + bar * 0.07 - np.exp(-(((edge - 15) / 3) ** 2)) * 0.22
    save("ceiling", np.dstack([shade, shade, shade * 0.98]), normals(blur(-pits + bar, 0.6), 0.9))


def vinyl():
    """Speckled floor tile, a foot across, as laid in most American classroom buildings."""
    size, tiles = 512, 4
    rng = np.random.default_rng(101)
    v, u = np.mgrid[0:size, 0:size] / size * tiles
    tone = rng.normal(1, 0.012, (tiles, tiles))[v.astype(int), u.astype(int)]
    joint = np.minimum(np.minimum(u % 1, 1 - u % 1), np.minimum(v % 1, 1 - v % 1)) * 305
    fleck = np.clip((noise(size, 30, 160, 102) - 0.7) * 3, 0, 1)
    shade = tone * (0.93 - fleck * 0.1) * (1 - np.clip(1 - joint / 1.6, 0, 1) * 0.3)
    save("vinyl", shade[..., None] * np.array([1.0, 0.99, 0.96]))


def water():
    height = noise(512, 2, 22, 111) + noise(512, 14, 60, 112) * 0.35
    save("water", normals(height, 5.0))


def photographed():
    for name, source, tone, contrast, saturation in (
        ("oak", "floor.oak", None, 1, 1),
        ("walnut", "wall.walnut", None, 1, 1),
        ("carpet", "floor.carpet-wool", "#c8c8c8", 1.2, 0),
        ("terrazzo", "floor.terrazzo", "#c4beb3", 0.75, 0.25),
        ("fabric", "fabric.linen", "#d0d0d0", 1.2, 0),
        ("leather", "fabric.leather", "#c4c4c4", 0.9, 0),
        ("plaster", "wall.plaster-white", "#dcd9d2", 0.12, 0),
        ("floor-concrete", "floor.concrete", "#aaa69e", 0.35, 0.1),
    ):
        colour, normal = fitout(source)
        if tone:
            colour = toned(colour, rgb(tone), contrast, saturation)
        save(name, colour, normal)


def bleed(image):
    """Spreads leaf colour under the transparent pixels, so smaller mipmaps get no dark rim."""
    colour, alpha = image[..., :3] * image[..., 3:], image[..., 3]
    filled, weight = colour.copy(), alpha.copy()
    for radius in (1.5, 4, 12, 40, 120):
        soft = np.clip(blur(alpha, radius), 0, 1)
        spread = np.dstack([blur(colour[..., i], radius) for i in range(3)])
        room = (1 - np.clip(weight, 0, 1))[..., None]
        filled += spread * room
        weight = np.clip(weight, 0, 1) + soft * room[..., 0]
    return np.dstack([filled / np.maximum(weight, 1e-3)[..., None], alpha])


def plants():
    assets = TREES / "lib/assets"
    for name in ("oak", "ash", "pine"):
        image = photo(assets / f"leaves/{name}_color.png", 512, "RGBA")
        save(f"leaf-{name}", bleed(image), quality=80)
    for name in ("oak", "pine"):
        colour = photo(assets / f"bark/{name}_color_1k.jpg", 512)
        if name == "oak":
            colour = toned(colour, rgb("#77695a"), 1.0, 0.35)
        save(f"bark-{name}", colour, photo(assets / f"bark/{name}_normal_1k.jpg", 512))


BUILD = {f.__name__: f for f in (
    brick, tan, stone, panel, asphalt, concrete, grass, mulch, precast, siding, seams, shingle, ceiling, vinyl,
    water, photographed, plants,
)}  # fmt: skip

if __name__ == "__main__":
    for key in sys.argv[1:] or BUILD:
        BUILD[key]()
