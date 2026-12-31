"""Prepares photographed surfaces and the sky from Poly Haven (CC0).

    python scripts/assets/photographs.py [name ...]

polyhaven.json lists what is used. The first run records each file's checksum there, and later runs
refuse a file that has changed.
"""

import hashlib
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from textures import CACHE, OUT, TREES, bleed, blur, grey, photo, rgb, save, toned  # noqa: E402

LIST = Path(__file__).with_name("polyhaven.json")
STORE = CACHE / "polyhaven"
wanted = json.loads(LIST.read_text())


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "OwlWorldAssets/1.0"})
    return urllib.request.urlopen(request, timeout=100).read()


def source(name, what):
    """The path of one downloaded picture."""
    entry = wanted[name]
    size = entry["maps"][what]
    known = entry.setdefault("sha256", {})
    path = STORE / name / f"{what}.jpg"
    if not path.exists():
        files = json.loads(fetch(f"https://api.polyhaven.com/files/{name}"))[what]
        if size:
            files = files[size]["jpg"]
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(fetch(files["url"]))
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if known.setdefault(what, digest) != digest:
        raise SystemExit(f"{name}/{what} does not match its checksum")
    return path


def clouds():
    """Red is how much cloud covers the sky, green how brightly the cloud is lit. Upper half only."""
    path = source("kloofendal_48d_partly_cloudy_puresky", "tonemapped")
    wide, high = 4096, 1024
    sky = Image.open(path).convert("RGB").resize((wide, high * 2), Image.LANCZOS)
    sky = np.asarray(sky)[:high] / 255
    # Cloud is grey and clear sky is blue; near the horizon the clear sky pales too.
    pale = sky[..., 0] / np.maximum(sky[..., 2], 0.02)
    down = np.linspace(0, 1, high)[:, None]
    clear = 0.6 + 0.24 * np.clip((down - 0.78) / 0.22, 0, 1) ** 1.5
    cover = np.clip((pale - clear) / 0.2, 0, 1)
    cover = cover * cover * (3 - 2 * cover)
    light = np.clip((grey(sky) - 0.35) / 0.65, 0, 1)
    out = np.dstack([cover, light, np.zeros_like(cover)])
    pixels = (out * 255).round().astype(np.uint8)
    Image.fromarray(pixels).save(OUT.parent / "clouds.webp", quality=78, method=6)
    print("clouds", (OUT.parent / "clouds.webp").stat().st_size // 1024, "KB")


def even(image, radius):
    """Takes out slow changes of light and stain that would show where the picture repeats."""
    slow = np.dstack([blur(image[..., i], radius) for i in range(3)])
    return image / np.maximum(slow, 0.05) * image.mean((0, 1))


def surface(name, asset, colour, contrast=1.0, saturation=0.8, size=1024, flat=90, quality=80, relief=78):
    image = even(photo(source(asset, "Diffuse"), size), flat)
    save(name, toned(image, rgb(colour), contrast, saturation), photo(source(asset, "nor_gl"), size), quality, relief)


def bricks():
    # The rose-buff brick most of the Kennesaw campus is built in, and the red of Marietta.
    surface("brick-tan", "brick_wall_09", "#b9987f", 1.15, 0.7)
    surface("brick", "red_brick", "#9a6f61", 1.0, 0.4)


def streets():
    surface("asphalt", "worn_asphalt", "#5b5c5e", 0.5, 0.15, quality=74, relief=45)


def sprig(name):
    return Image.fromarray(
        (photo(TREES / f"lib/assets/leaves/{name}_color.png", 1024, "RGBA") * 255).astype(np.uint8)
    )


def bough(name, sprigs, seed, count, size, tone, spread, contrast=1.0):
    """Builds a leafy bough out of many small photographed sprigs, so that leaves keep their size."""
    rng = np.random.default_rng(seed)
    side = 1024
    canvas = np.zeros((side, side, 4))
    order = []
    for _ in range(count):
        # Sprigs sit along a curved stem that starts at the bottom of the picture and forks.
        t = rng.random() ** 0.75
        fork = rng.choice([-1, 0, 1])
        x = 0.5 + fork * t * spread * (0.55 + 0.45 * t) + rng.normal(0, 0.05)
        y = 0.97 - t * (0.86 - abs(fork) * 0.17) + rng.normal(0, 0.03)
        order.append((rng.random(), x, y, fork, t))
    for depth, x, y, fork, t in sorted(order):
        leaf = sprigs[rng.integers(len(sprigs))]
        scale = size * rng.uniform(0.75, 1.2) * side
        ratio = leaf.width / leaf.height
        leaf = leaf.resize((max(8, int(scale * ratio)), int(scale)), Image.LANCZOS)
        if rng.random() < 0.5:
            leaf = leaf.transpose(Image.FLIP_LEFT_RIGHT)
        # Hung from its foot, pointing outward.
        box = Image.new("RGBA", (leaf.width * 2, leaf.height * 2))
        box.paste(leaf, (leaf.width // 2, 0))
        turn = -fork * 38 * (0.4 + t) + rng.normal(0, 34)
        box = box.rotate(turn, Image.BICUBIC, expand=False)
        left, top = int(x * side - box.width / 2), int(y * side - box.height / 2)
        patch = np.asarray(box) / 255
        x0, y0 = max(0, left), max(0, top)
        x1, y1 = min(side, left + box.width), min(side, top + box.height)
        if x1 <= x0 or y1 <= y0:
            continue
        patch = patch[y0 - top : y1 - top, x0 - left : x1 - left]
        alpha = patch[..., 3:]
        # What lies deeper in the bough gets less light.
        colour = patch[..., :3] * (0.5 + 0.5 * depth**0.8)
        under = canvas[y0:y1, x0:x1]
        under[..., :3] = colour * alpha + under[..., :3] * (1 - alpha)
        under[..., 3:] = alpha + under[..., 3:] * (1 - alpha)
    alpha = canvas[..., 3]
    colour = canvas[..., :3] / np.maximum(alpha, 1e-3)[..., None]
    solid = alpha > 0.5
    mean = colour[solid].mean(0)
    colour = rgb(tone) * (1 + (colour / mean - 1) * contrast) * 0.85 + colour * 0.15
    # Fade out towards the frame so no leaf is cut off straight.
    edge = np.minimum(np.linspace(0, 1, side), np.linspace(1, 0, side))
    alpha = alpha * np.clip(np.minimum(edge[None], np.linspace(0, 1, side)[:, None]) * 60, 0, 1)
    save(name, bleed(np.dstack([np.clip(colour, 0, 1), alpha])), quality=76)
    print("  covers", round(float(solid.mean()), 2))


def boughs():
    bough("leaf-oak", [sprig("oak")], 3, 130, 0.19, "#5f7a35", 0.36)
    bough("leaf-ash", [sprig("ash")], 5, 150, 0.19, "#66813c", 0.36)
    bough("leaf-pine", [sprig("pine")], 7, 120, 0.24, "#4f6638", 0.36)


BUILD = {f.__name__: f for f in (clouds, bricks, streets, boughs)}
if __name__ == "__main__":
    for key in sys.argv[1:] or BUILD:
        BUILD[key]()
    LIST.write_text(json.dumps(wanted, indent=2) + "\n")
