"""Builds public/assets/people.bin and people.webp from the CC0 MakeHuman data in ara3d-data.

    python scripts/assets/people.py [--preview DIR]

The game morphs one body mesh into every person at run time, then fits clothes and hair to it.
This script picks the shapes, clothes and photographs that needs, reduces them, and packs them
into one binary file and one picture. The layout is described in docs/CHARACTER_PIPELINE.md.

Shoe photographs, shirt prints and the parts of the body that clothes always cover are repainted
here, so no brand mark and no nudity reaches the game files.
"""

import gzip
import json
import struct
import sys
from pathlib import Path

import meshoptimizer
import numpy as np
from PIL import Image, ImageDraw

import strands

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / ".cache/assets/ara3d-data/package/assets"
OUT = ROOT / "public/assets"
ATLAS = 4096
PAD = 6

TYPES = {
    "Uint8Array": "u1",
    "Uint16Array": "<u2",
    "Uint32Array": "<u4",
    "Int16Array": "<i2",
    "Int32Array": "<i4",
    "Float32Array": "<f4",
}


def load(name):
    data = gzip.decompress((SOURCE / name).read_bytes())
    size = struct.unpack("<I", data[4:8])[0]
    head = json.loads(data[8 : 8 + size])
    arrays = {
        a["name"]: np.frombuffer(data, TYPES[a["type"]], a["length"], 8 + size + a["offset"])
        for a in head["arrays"]
    }
    return head["meta"], arrays


BASE_META, BASE = load("base.pack")
TARGET_META, TARGETS = load("targets.pack")
REST = BASE["positions"].reshape(-1, 3).astype(float)
BASE_UV = BASE["uvs"].reshape(-1, 2).astype(float)


def target(name):
    """Vertex numbers and offsets of one shape. Both are stored as differences."""
    start, count, scale = TARGET_META["targets"][name]
    part = slice(start, start + count)
    index = np.cumsum(TARGETS["idx"][part].astype(np.int64))
    axes = [
        (TARGETS[a + "lo"][part].astype(np.uint16) | (TARGETS[a + "hi"][part].astype(np.uint16) << 8))
        .astype(np.int16)
        .astype(float)
        for a in "xyz"
    ]
    return index, np.cumsum(np.stack(axes, 1), 0) * scale


def morphed(shapes):
    out = REST.copy()
    for name, weight in shapes.items():
        index, offset = target(name)
        out[index] += offset * weight
    return out


MAN = morphed({"macrodetails/caucasian-male-young": 1})
WOMAN = morphed({"macrodetails/caucasian-female-young": 1})

# --- Bones ------------------------------------------------------------------------------------

SIDED = {
    "clav": ["clavicle", "shoulder01"],
    "arm": ["upperarm01", "upperarm02"],
    "fore": ["lowerarm01", "lowerarm02"],
    "hand": ["wrist", *(f"metacarpal{i}" for i in range(1, 5))],
    "thumb": ["finger1-1", "finger1-2", "finger1-3"],
    "knuckle": [f"finger{i}-1" for i in range(2, 6)],
    "finger": [f"finger{i}-{j}" for i in range(2, 6) for j in (2, 3)],
    "thigh": ["upperleg01", "upperleg02"],
    "shin": ["lowerleg01", "lowerleg02"],
    "foot": ["foot"],
    "toe": [f"toe{i}-{j}" for i in range(1, 6) for j in (1, 2, 3)],
    "eye": ["eye"],
    "lid": ["orbicularis03"],
}
BONES = {
    "hips": (None, "root", ["root", "spine05", "pelvis.L", "pelvis.R"]),
    "spine": ("hips", "spine04", ["spine04", "spine03"]),
    "chest": ("spine", "spine02", ["spine02", "spine01", "breast.L", "breast.R"]),
    "neck": ("chest", "neck01", ["neck01", "neck02", "neck03"]),
    "head": ("neck", "head", []),
    "jaw": ("head", "jaw", []),
}
HEAD_OF = {
    "clav": "clavicle",
    "arm": "upperarm01",
    "fore": "lowerarm01",
    "hand": "wrist",
    "thumb": "finger1-1",
    "knuckle": "finger3-1",
    "finger": "finger3-2",
    "thigh": "upperleg01",
    "shin": "lowerleg01",
    "foot": "foot",
    "toe": "toe2-1",
    "eye": "eye",
    "lid": "eye",
}
PARENT_OF = {
    "clav": "chest",
    "arm": "clav",
    "fore": "arm",
    "hand": "fore",
    "thumb": "hand",
    "knuckle": "hand",
    "finger": "knuckle",
    "thigh": "hips",
    "shin": "thigh",
    "foot": "shin",
    "toe": "foot",
    "eye": "head",
    "lid": "head",
}
for side in "LR":
    for bone, members in SIDED.items():
        parent = PARENT_OF[bone]
        BONES[bone + side] = (
            parent + side if parent in SIDED else parent,
            f"{HEAD_OF[bone]}.{side}",
            [f"{m}.{side}" for m in members],
        )
BONE_NAMES = list(BONES)


def bone_weights():
    """The full rig's weights for every body vertex, gathered onto the bones we keep."""
    source = BASE_META["bones"]
    parents = {b["name"]: b["parent"] for b in source}
    owner = {m: i for i, (_, _, members) in enumerate(BONES.values()) for m in members}
    column = []
    for bone in source:
        name = bone["name"]
        while name not in owner and name is not None:
            if name in ("jaw", "head"):
                break
            name = parents[name]
        column.append(owner[name] if name in owner else BONE_NAMES.index(name or "head"))
    column = np.array(column)
    out = np.zeros((len(REST), len(BONES)))
    counts = np.diff(BASE["wOff"].astype(int))
    rows = np.repeat(np.arange(len(REST)), counts)
    np.add.at(out, (rows, column[BASE["wBone"]]), BASE["wVal"])
    out /= np.maximum(out.sum(1, keepdims=True), 1e-9)
    return out


WEIGHTS = bone_weights()

# --- Meshes -----------------------------------------------------------------------------------


def triangles(arrays):
    sizes = arrays.get("faceSizes")
    verts, uvs = arrays["faceVerts"], arrays["faceUVs"]
    count = len(sizes) if sizes is not None else len(verts) // 4
    tri, tex, at = [], [], 0
    for face in range(count):
        n = int(sizes[face]) if sizes is not None else 4
        v, u = verts[at : at + n], uvs[at : at + n]
        at += n
        for j in range(1, n - 1):
            if len({int(v[0]), int(v[j]), int(v[j + 1])}) == 3:
                tri.append((v[0], v[j], v[j + 1]))
                tex.append((u[0], u[j], u[j + 1]))
    return np.array(tri, int), np.array(tex, int)


def islands(tri, count):
    """Labels each triangle with the connected piece it belongs to."""
    parent = np.arange(count)

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b, c in tri:
        root = find(a)
        parent[find(b)] = root
        parent[find(c)] = root
    return np.unique([find(a) for a in tri[:, 0]], return_inverse=True)[1]


def fitted(meta, arrays, body):
    refs = arrays["refs"].reshape(-1, 3)
    scale = np.ones(3)
    for axis, rule in enumerate(meta.get("scale") or []):
        if rule:
            scale[axis] = abs(body[rule[0]][axis] - body[rule[1]][axis]) / rule[2]
    points = (body[refs] * arrays["weights"].reshape(-1, 3, 1)).sum(1)
    return points + arrays["offsets"].reshape(-1, 3) * scale


class Part:
    """A piece of a person: triangles over vertices that follow the body."""

    def __init__(self, tri, tex, uv, body):
        self.tri, self.tex, self.uv, self.at = tri, tex, uv, body
        self.meta, self.arrays, self.hides = {}, None, np.zeros(0, int)

    def keep(self, mask):
        self.tri, self.tex = self.tri[mask], self.tex[mask]
        return self

    def compact(self):
        """One render vertex per position and picture coordinate."""
        pairs = np.stack([self.tri.ravel(), self.tex.ravel()], 1)
        unique, index = np.unique(pairs, axis=0, return_inverse=True)
        self.vert, self.tuv = unique[:, 0], self.uv[unique[:, 1]].copy()
        self.index = index.reshape(-1, 3)
        return self


def proxy(name, sample, pieces=None):
    meta, arrays = load(f"proxies/{name}.pack")
    tri, tex = triangles(arrays)
    part = Part(tri, tex, arrays["uvs"].reshape(-1, 2).astype(float), fitted(meta, arrays, sample))
    part.meta, part.arrays = meta, arrays
    hidden = arrays["deleteVerts"].astype(int)
    if pieces is not None:
        label = islands(tri, len(part.at))
        order = np.argsort(-np.bincount(label), kind="stable")
        chosen = np.isin(label, order[pieces])
        if len(hidden):
            # Every hidden body vertex belongs to the garment piece nearest to it.
            centres = part.at[tri].mean(1)
            near = np.array(
                [chosen[np.argmin(((centres - p) ** 2).sum(1))] for p in sample[hidden]]
            )
            hidden = hidden[near]
        part.keep(chosen)
    part.hides = hidden
    return part


def simplify(part, points, fraction, error, lock=False):
    index = part.index.astype(np.uint32).ravel()
    wanted = max(12, int(len(index) * fraction) // 3 * 3)
    out = np.zeros_like(index)
    n = meshoptimizer.simplify(
        out,
        index,
        points[part.vert].astype(np.float32),
        target_index_count=wanted,
        target_error=error,
        options=1 if lock else 0,
    )
    return out[:n].reshape(-1, 3)


# --- Pictures ---------------------------------------------------------------------------------


def picture(name, mode="RGB"):
    return np.asarray(Image.open(SOURCE / "textures" / name).convert(mode)).astype(np.float32) / 255


def grey(name):
    return picture(name, "L")


def blur(field, radius):
    pad = int(radius * 3) + 1
    kernel = np.exp(-0.5 * (np.arange(-pad, pad + 1) / radius) ** 2)
    kernel /= kernel.sum()
    out = field
    for axis in (0, 1):
        out = np.apply_along_axis(
            lambda line: np.convolve(np.pad(line, pad, mode="edge"), kernel, "valid"), axis, out
        )
    return out


def smooth(image, radius):
    """A fast wide blur: shrink, blur, and grow back."""
    h, w = image.shape[:2]
    small = max(1, int(radius / 2))
    size = (max(4, w // small), max(4, h // small))
    layers = image[..., None] if image.ndim == 2 else image
    out = []
    for i in range(layers.shape[2]):
        little = np.asarray(Image.fromarray(layers[..., i]).resize(size, Image.BOX))
        out.append(np.asarray(Image.fromarray(blur(little, 2.0).astype(np.float32)).resize((w, h), Image.BICUBIC)))
    return np.dstack(out) if image.ndim == 3 else out[0]


def fill(image, mask, radius=24):
    """Replaces masked pixels with their surroundings, plus a little of the cloth's own grain."""
    flat = image if image.ndim == 3 else image[..., None]
    keep = (~mask).astype(np.float32)
    result = flat.copy()
    done = keep > 0
    for r in (radius, radius * 3, radius * 9):
        weight = smooth(keep, r)
        value = smooth(flat * keep[..., None], r) / np.maximum(weight, 1e-4)[..., None]
        ready = (weight > 0.04) & ~done
        result[ready] = value[ready]
        done |= ready
    result[~done] = flat[keep > 0].mean(0)
    return result if image.ndim == 3 else result[..., 0]


def noise(shape, low, high, seed):
    rng = np.random.default_rng(seed)
    spectrum = np.fft.fft2(rng.standard_normal(shape))
    fy = np.fft.fftfreq(shape[0], 1 / shape[0])[:, None]
    fx = np.fft.fftfreq(shape[1], 1 / shape[1])[None, :]
    f = np.hypot(fx, fy)
    field = np.fft.ifft2(spectrum * np.exp(-((f / high) ** 2)) * (1 - np.exp(-((f / low) ** 2)))).real
    return (field / np.abs(field).max()).astype(np.float32)


def surface(part, box, size):
    """The 3D position under every pixel of a picture tile, and which pixels are used."""
    w, h = size
    where = np.zeros((h, w, 3), np.float32)
    used = np.zeros((h, w), bool)
    u0, v0, u1, v1 = box
    uv = (part.tuv - [u0, v0]) / [u1 - u0, v1 - v0]
    px = np.stack([uv[:, 0] * w - 0.5, (1 - uv[:, 1]) * h - 0.5], 1)
    points = part.at[part.vert]
    for tri in part.index:
        p, q = px[tri], points[tri]
        lo = np.maximum(np.floor(p.min(0)).astype(int) - 1, 0)
        hi = np.minimum(np.ceil(p.max(0)).astype(int) + 2, [w, h])
        if (hi <= lo).any():
            continue
        gx, gy = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
        a, b, c = p
        area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(area) < 1e-9:
            continue
        wb = ((gx - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (gy - a[1])) / area
        wc = ((b[0] - a[0]) * (gy - a[1]) - (gx - a[0]) * (b[1] - a[1])) / area
        wa = 1 - wb - wc
        slack = 0.6 / np.sqrt(abs(area) + 1)
        inside = (wa > -slack) & (wb > -slack) & (wc > -slack)
        ys, xs = gy[inside], gx[inside]
        where[ys, xs] = wa[inside, None] * q[0] + wb[inside, None] * q[1] + wc[inside, None] * q[2]
        used[ys, xs] = True
    return where, used


class Atlas:
    """Shelf packing of picture tiles into one square."""

    def __init__(self):
        self.tiles = []

    def add(self, image, alpha=None):
        rgba = np.ones((*image.shape[:2], 4), np.float32)
        rgba[..., :3] = image if image.ndim == 3 else image[..., None]
        if alpha is not None:
            rgba[..., 3] = alpha
        self.tiles.append(rgba)
        return len(self.tiles) - 1

    def pack(self):
        canvas = np.zeros((ATLAS, ATLAS, 4), np.float32)
        canvas[..., 3] = 1
        places = {}
        x = y = shelf = 0
        order = sorted(range(len(self.tiles)), key=lambda i: -self.tiles[i].shape[0])
        for i in order:
            tile = np.pad(self.tiles[i], ((PAD, PAD), (PAD, PAD), (0, 0)), mode="edge")
            h, w = tile.shape[:2]
            if x + w > ATLAS:
                x, y, shelf = 0, y + shelf, 0
            if y + h > ATLAS:
                raise SystemExit(f"The atlas is full at tile {i} ({w}x{h}).")
            canvas[y : y + h, x : x + w] = tile
            places[i] = ((x + PAD) / ATLAS, (y + PAD) / ATLAS, (w - 2 * PAD) / ATLAS, (h - 2 * PAD) / ATLAS)
            x += w
            shelf = max(shelf, h)
        self.filled = (y + shelf) / ATLAS
        return canvas, places


atlas = Atlas()
boxes = {}


def uv_box(part, margin=0.004):
    lo, hi = part.tuv.min(0) - margin, part.tuv.max(0) + margin
    return (*np.maximum(lo, 0), *np.minimum(hi, 1))


def crop(image, box, size):
    h, w = image.shape[:2]
    u0, v0, u1, v1 = box
    area = (u0 * w, (1 - v1) * h, u1 * w, (1 - v0) * h)
    layers = image[..., None] if image.ndim == 2 else image
    out = [
        np.asarray(Image.fromarray(layers[..., i]).resize(size, Image.LANCZOS, box=area))
        for i in range(layers.shape[2])
    ]
    return np.clip(np.dstack(out) if image.ndim == 3 else out[0], 0, 1)


def level(image, used, mean=0.8, contrast=1.0):
    """Greyscale cloth with a known mean, so that the game's tint lands on the chosen colour."""
    centre = image[used].mean()
    return np.clip(mean + (image - centre) * contrast * (mean / max(centre, 0.05)), 0.12, 1)


# --- Building everything ----------------------------------------------------------------------

parts = {}


def ribbed(where, line, spacing=0.055):
    angle = np.arctan2(where[..., 2] - 0.4, where[..., 0])
    return 0.93 + 0.07 * np.sin(angle * 260 * spacing * 10)


def folds(where, used, seed, strength=0.13):
    """Soft creases for plain cloth: noise stretched along the limbs, evaluated in 3D."""
    rng = np.random.default_rng(seed)
    total = np.zeros(where.shape[:2], np.float32)
    for octave in range(5):
        for _ in range(5):
            direction = rng.normal(size=3) * [1.0, 0.55, 1.0]
            direction /= np.linalg.norm(direction)
            total += np.sin(where @ (direction * 2.1 * 1.7**octave) + rng.uniform(0, 7)) / 1.45**octave
    total = total / np.abs(total[used]).max()
    return 1 - strength * np.clip(total, -0.4, 1)


def register(name, part, tile_name, points, lods, locks=(False, False, False), hides=True):
    part.compact() if not hasattr(part, "index") else None
    parts[name] = {
        "part": part,
        "tile": tile_name,
        "lods": [
            part.index if f >= 1 else simplify(part, points, f, e, lock)
            for (f, e), lock in zip(lods, locks)
        ],
        "hides": part.hides if hides else np.zeros(0, int),
    }


def paint(name, image, box, alpha=None):
    boxes[name] = (atlas.add(image, alpha), box)


CLOTH_LODS = [(1, 0), (0.42, 0.012), (0.1, 0.05)]


def add_tops():
    # T-shirt: the print and the coloured trim are repainted.
    tee = proxy("outfit_male_casualsuit04", MAN, [1]).compact()
    box = uv_box(tee)
    colour = picture("outfit_male_casualsuit04.jpg")
    printed = (colour[..., 0] > 0.26) & (colour[..., 2] < 0.95)
    printed = smooth(printed.astype(np.float32), 8) > 0.06
    cloth = fill(grey("outfit_male_casualsuit04_dye.jpg"), np.asarray(
        Image.fromarray(printed).resize((1024, 1024))), 14)
    size = (512, 288)
    where, used = surface(tee, box, size)
    paint("tee", level(crop(cloth, box, size), used, 0.8, 0.9) * folds(where, used, 5, 0.1), box)
    register("tee", tee, "tee", tee.at, CLOTH_LODS)

    tank = proxy("outfit_male_casualsuit04", MAN, [1])
    label = islands(tank.tex, len(tank.uv))
    sleeve = np.array([np.abs(tank.at[tank.tri[label == k]][..., 0]).min() for k in range(label.max() + 1)])
    tank.keep(sleeve[label] < 0.6).compact()
    tank.hides = tank.hides[np.abs(MAN[tank.hides][:, 0]) < 1.45]
    register("tank", tank, "tee", tank.at, CLOTH_LODS)

    fitted_tee = proxy("outfit_female_casualsuit01", WOMAN, [0]).compact()
    box = uv_box(fitted_tee)
    size = (512, 288)
    where, used = surface(fitted_tee, box, size)
    plain = 0.82 * folds(where, used, 61, 0.1) + noise((size[1], size[0]), 70, 240, 7) * 0.025
    paint("fitted-tee", plain, box)
    register("fitted-tee", fitted_tee, "fitted-tee", fitted_tee.at, CLOTH_LODS)

    shirt = proxy("outfit_male_casualsuit02", MAN, [0]).compact()
    box = uv_box(shirt)
    size = (640, 512)
    where, used = surface(shirt, box, size)
    grain = noise((size[1], size[0]), 60, 220, 2) * 0.03
    paint("sleeves", 0.82 * folds(where, used, 11) + grain, box)
    register("sleeves", shirt, "sleeves", shirt.at, CLOTH_LODS)
    # Knitwear shares the shape, puffed out by the game, with its own ribs and heavier folds.
    knit = 0.82 * folds(where, used, 23, 0.17) + noise((size[1], size[0]), 90, 300, 3) * 0.07
    reach = np.abs(where[..., 0])
    hem = where[..., 1] < shirt.at[:, 1].min() + 0.55
    cuff = reach > reach[used].max() - 0.5
    collar = where[..., 1] > shirt.at[:, 1].max() - 0.22
    stripes = 0.86 + 0.14 * np.sin(np.arctan2(where[..., 2] - 0.3, where[..., 0]) * 90)
    knit = np.where(hem | collar, knit * stripes, knit)
    spin = np.arctan2(where[..., 2] - 1.6, where[..., 1] - 2.6)
    knit = np.where(cuff, knit * (0.86 + 0.14 * np.sin(spin * 34)), knit)
    paint("knit", knit, box)

    button = proxy("outfit_male_casualsuit03", MAN, [0]).compact()
    box = uv_box(button)
    size = (640, 640)
    where, used = surface(button, box, size)
    image = crop(grey("outfit_male_casualsuit03_dye.jpg"), box, size)
    paint("shirt", level(image, used, 0.78, 0.45) * folds(where, used, 31, 0.1), box)
    register("shirt", button, "shirt", button.at, CLOTH_LODS)

    for name, pieces in (("jacket", [0]), ("lining", [2, 3])):
        coat = proxy("outfit_male_casualsuit05", MAN, pieces).compact()
        box = uv_box(coat)
        size = (768, 640) if name == "jacket" else (384, 384)
        where, used = surface(coat, box, size)
        image = crop(grey("outfit_male_casualsuit05_dye.jpg"), box, size)
        image = np.where(used, image, image[used].mean())
        paint(name, level(image, used, 0.74, 1.0 if name == "jacket" else 0.15), box)
        register(name, coat, name, coat.at, CLOTH_LODS)
    # The jacket alone leaves the chest open, so both halves hide the body beneath.


def add_bottoms():
    jeans = proxy("outfit_male_casualsuit04", MAN, [0]).compact()
    box = uv_box(jeans)
    size = (640, 640)
    where, used = surface(jeans, box, size)
    image = crop(grey("outfit_male_casualsuit04_dye.jpg"), box, size)
    paint("jeans", level(np.where(used, image, image[used].mean()), used, 0.72, 0.95), box)
    register("jeans", jeans, "jeans", jeans.at, CLOTH_LODS)

    cut = proxy("outfit_female_casualsuit02", WOMAN, [0]).compact()
    box = uv_box(cut)
    size = (512, 384)
    where, used = surface(cut, box, size)
    image = crop(grey("outfit_female_casualsuit02_dye.jpg"), box, size)
    image = np.where(used, image, image[used].mean())
    paint("denim-shorts", level(image, used, 0.74, 0.7), box)
    register("denim-shorts", cut, "denim-shorts", cut.at, CLOTH_LODS)

    leggings = proxy("outfit_female_sportsuit01", WOMAN, [1]).compact()
    box = uv_box(leggings)
    size = (384, 320)
    where, used = surface(leggings, box, size)
    paint("leggings", 0.8 * folds(where, used, 71, 0.07) + noise((size[1], size[0]), 90, 300, 8) * 0.02, box)
    register("leggings", leggings, "leggings", leggings.at, CLOTH_LODS)

    trousers = proxy("outfit_male_elegantsuit01", MAN, [1]).compact()
    box = uv_box(trousers)
    size = (512, 512)
    where, used = surface(trousers, box, size)
    plain = 0.82 * folds(where, used, 41, 0.12)
    crease = np.exp(-((np.abs(np.abs(where[..., 0]) - 1.25) / 0.05) ** 2)) * (where[..., 2] > 0.4)
    grain = noise((size[1], size[0]), 80, 250, 4) * 0.03
    paint("trousers", plain + grain + crease * 0.04, box)
    register("trousers", trousers, "trousers", trousers.at, CLOTH_LODS)

    shorts = proxy("outfit_male_elegantsuit01", MAN, [1])
    line = -3.1
    height = shorts.at[shorts.tri][..., 1]
    shorts.keep(height.max(1) > line).compact()
    shorts.level = line
    shorts.hides = shorts.hides[MAN[shorts.hides][:, 1] > line + 0.95]
    register("shorts", shorts, "trousers", shorts.at, CLOTH_LODS)

    skirt = proxy("outfit_female_elegantsuit01", WOMAN, [1]).compact()
    box = uv_box(skirt)
    size = (320, 256)
    where, used = surface(skirt, box, size)
    paint("skirt", 0.82 * folds(where, used, 51, 0.16) + noise((256, 320), 60, 180, 6) * 0.03, box)
    register("skirt", skirt, "skirt", skirt.at, [(1, 0), (0.6, 0.01), (0.25, 0.05)])

    long = proxy("outfit_toigo_dress_with_tiered_skirt", WOMAN, [0]).compact()
    box = uv_box(long)
    size = (384, 384)
    where, used = surface(long, box, size)
    image = crop(grey("outfit_toigo_dress_with_tiered_skirt_dye.jpg"), box, size)
    paint("long-skirt", level(image, used, 0.8, 0.45), box)
    register("long-skirt", long, "long-skirt", long.at, [(0.4, 0.01), (0.14, 0.03), (0.04, 0.1)])


def add_shoes():
    """Shapes come from MakeHuman; the surface is painted here from the 3D shape."""
    for name, source in (("sneakers", "shoes_shoes06"), ("boots", "shoes_shoes01")):
        whole = proxy(source, MAN)
        label = islands(whole.tri, len(whole.at))
        tops = np.array([whole.at[whole.tri[label == k]][..., 1].max() for k in range(label.max() + 1)])
        print(name, [(int((label == k).sum()), round(float(tops[k]), 2)) for k in range(len(tops))])
        shoe = whole.compact()
        box = uv_box(shoe)
        size = (512, 512) if name == "sneakers" else (384, 384)
        where, used = surface(shoe, box, size)
        x = np.abs(where[..., 0])
        y, z = where[..., 1] - shoe.at[:, 1].min(), where[..., 2]
        middle = np.median(np.abs(shoe.at[:, 0]))
        if name == "sneakers":
            image = 0.86 + noise((512, 512), 120, 256, 8) * 0.07
            image *= 1 - 0.35 * np.exp(-(((y - 0.3) / 0.02) ** 2))
            lace = (np.abs(x - middle - 0.05) < 0.2) & (z > 0.6) & (z < 1.75) & (y > 0.5)
            image = np.where(lace, 0.74 + 0.26 * (np.sin(z * 30) > -0.1), image)
            image *= 1 - 0.18 * np.exp(-(((z - 1.85) / 0.02) ** 2)) * (y > 0.3)
            image *= 1 - 0.18 * np.exp(-(((z + 0.1) / 0.02) ** 2)) * (y > 0.3)
        else:
            image = level(crop(grey("outfit_shoes01.jpg"), box, size), used, 0.72, 0.8)
        paint(name, np.where(used, image, 0.8), box)
        register(name, shoe, name, shoe.at, [(0.6, 0.004), (0.25, 0.03), (0.08, 0.15)])
        print(name, "sole at", shoe.at[:, 1].min(), "x", middle, shoe.at.min(0), shoe.at.max(0))


def add_hair():
    """Locks for the cards of hair that the game grows out of each head."""
    for name, (image, alpha) in strands.all_pictures().items():
        paint(name, image, (0, 0, 1, 1), alpha)


# Iris, and the paler ring of fibres round the pupil. Same order as EYE_COLORS in the game.
EYES = (
    ((74, 44, 26), (112, 70, 40)),
    ((122, 80, 46), (168, 120, 68)),
    ((78, 112, 76), (150, 146, 88)),
    ((70, 112, 152), (146, 176, 196)),
    ((104, 114, 126), (160, 168, 172)),
    ((44, 32, 28), (70, 48, 36)),
)


def eyeball(size, centres, iris, rim, colours, seed):
    """Both eyes of one colour, drawn on the layout of the source model."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    outer, inner = (np.array(c, np.float32) / 255 for c in colours)
    out = np.zeros((size, size, 3), np.float32)
    nearest = np.argmin([np.hypot(x - cx, y - cy) for cx, cy in centres], 0)
    for k, (cx, cy) in enumerate(centres):
        r = np.hypot(x - cx, y - cy)
        a = np.arctan2(y - cy, x - cx)
        # The white is never white: a little pink at the corners, with faint veins.
        far = np.clip((r - iris) / (rim - iris), 0, 1)[..., None]
        eye = np.array([0.93, 0.915, 0.89]) * (1 - far * 0.18) + np.array([0.0, -0.09, -0.08]) * far**2
        for _ in range(16):
            at = rng.uniform(-np.pi, np.pi)
            bend = at + 0.09 * np.sin(r / rng.uniform(4, 9) + rng.uniform(0, 6))
            near = np.abs(np.angle(np.exp(1j * (a - bend)))) * r
            vein = np.exp(-((near / 0.7) ** 2)) * far[..., 0] ** 1.6 * 0.3
            eye = eye * (1 - vein[..., None] * np.array([0.25, 0.8, 0.75]))
        q = r / iris
        fibres = sum(np.sin(a * n + rng.uniform(0, 7) + q * rng.uniform(-2, 2)) for n in (17, 29, 41, 67, 83)) / 5
        blend = np.clip(1.25 - q * 1.25 + fibres * 0.3, 0, 1)[..., None]
        disc = outer * (1 - blend) + inner * blend
        disc = disc * (0.94 + 0.3 * fibres[..., None])
        # A dark ring round the outside, and the pupil.
        disc = disc * (1 - 0.72 * np.clip((q - 0.76) / 0.24, 0, 1)[..., None] ** 1.5)
        disc = disc * (1 - 0.96 * np.clip((0.4 - q) / 0.045, 0, 1)[..., None])
        inside = np.clip((iris - r) / 1.6 + 0.5, 0, 1)[..., None]
        out = np.where((nearest == k)[..., None], eye * (1 - inside) + disc * inside, out)
    return np.clip(out, 0, 1)


def add_face():
    tile = 256
    eyes = proxy("eyes_low-poly", WOMAN).compact()
    box = uv_box(eyes)
    for i, colours in enumerate(EYES):
        paint(f"eyes-{i}", eyeball(tile, ((186, 73), (73, 186)), 33, 78, colours, i), box)
    register("eyes", eyes, "eyes-0", eyes.at, [(1, 0), (1, 0), (0.4, 0.2)])

    lashes = proxy("eyelashes_eyelashes01", WOMAN).compact()
    box = uv_box(lashes)
    photo = crop(picture("eyelashes_eyelashes01.png", "RGBA"), box, (256, 128))
    paint("lashes", np.full((128, 256), 0.1, np.float32), box, photo[..., 3])
    register("lashes", lashes, "lashes", lashes.at, [(1, 0), (0.2, 0.2), (0.02, 1)])

    for name, number in (("soft", 1), ("straight", 10), ("bold", 4), ("arched", 9)):
        brow = proxy(f"eyebrows_eyebrow{number:03}", WOMAN).compact()
        box = uv_box(brow)
        photo = crop(picture(f"eyebrows_eyebrow{number:03}.png", "RGBA"), box, (256, 128))
        paint(f"brow-{name}", np.full((128, 256), 0.8, np.float32), box, photo[..., 3])
        register(f"brow-{name}", brow, f"brow-{name}", brow.at, [(1, 0), (1, 0), (0.3, 0.3)])

    teeth = proxy("teeth_teeth_base", WOMAN).compact()
    box = uv_box(teeth)
    paint("teeth", crop(picture("teeth_teeth_base.png"), box, (256, 256)), box)
    register("teeth", teeth, "teeth", teeth.at, [(0.25, 0.01), (0.06, 0.05), (0.01, 1)])


SKINS = {
    "light-f": "young_caucasian_female",
    "light-m": "young_caucasian_male",
    "medium-f": "young_asian_female",
    "medium-m": "young_asian_male",
    "dark-f": "young_african_female",
    "dark-m": "young_african_male",
    "older-f": "middleage_caucasian_female",
    "older-m": "middleage_african_male",
}


# The head and the body meet at the neck, so neither may move that edge.
BOTH = (True, True, True)


def add_body():
    tri, tex = triangles(BASE)
    label = islands(tex, len(BASE_UV))
    centres = np.array([BASE_UV[tex[label == k]].reshape(-1, 2).mean(0) for k in range(label.max() + 1)])
    head_piece = label == np.argmin(((centres - [0.82, 0.48]) ** 2).sum(1))
    # Eye sockets and the mouth's lining are the three small pieces inside the head.
    lowest = np.array([MAN[tri[label == k]][..., 1].min() for k in range(label.max() + 1)])
    inside = (lowest[label] > 7) & ~head_piece
    head = Part(tri, tex, BASE_UV, MAN).keep(head_piece).compact()
    body = Part(tri, tex, BASE_UV, MAN).keep(~head_piece & ~inside).compact()
    mouth = Part(tri, tex, BASE_UV, MAN).keep(inside).compact()
    register("head", head, "skin-head", MAN, [(1, 0), (0.3, 0.004), (0.08, 0.04)], BOTH)
    register("body", body, "skin-body", MAN, [(0.42, 0.0025), (0.16, 0.01), (0.05, 0.05)], BOTH)
    register("mouth", mouth, "skin-mouth", MAN, [(0.7, 0.01), (0.2, 0.05), (0.02, 1)])
    head_box, body_box, mouth_box = uv_box(head), uv_box(body), uv_box(mouth)
    head_size, body_size = (620, 1060), (400, 512)
    where, used = surface(body, body_box, body_size)
    covered = (np.abs(where[..., 0]) < 2.3) & (where[..., 1] > -2.6) & (where[..., 1] < 4.9)
    face_where, face_used = surface(head, head_box, head_size)
    face = face_used & (face_where[..., 2] > 0.9) & (face_where[..., 1] < 8.7)
    means = {}
    for name, source in SKINS.items():
        image = picture(f"skin_{source}_bare.jpg")
        skin = crop(image, head_box, head_size)
        means[name] = [float(v) for v in (skin[face] ** 2.2).mean(0)]
        skin = np.where(face_used[..., None], skin, fill(skin, ~face_used, 8))
        paint(f"skin-head:{name}", skin, head_box)
        torso = crop(image, body_box, body_size)
        seen = (used & ~covered)[..., None]
        plain = torso[seen[..., 0]].mean(0)
        # Photographed shins are darker than arms, which would draw a line at the knee where the
        # plain skin above starts. Only slow changes go; pores, knuckles, and creases stay.
        near = smooth(torso * seen, 24) / np.maximum(smooth(seen.astype(np.float32), 24), 1e-3)
        torso = np.where(seen, np.clip(torso * (plain / np.maximum(near, 0.05)) ** 0.9, 0, 1), torso)
        wide = smooth(np.where((used & ~covered)[..., None], torso, plain), 40)
        torso = np.where((used & ~covered)[..., None], torso, wide)
        paint(f"skin-body:{name}", torso, body_box)
    lips = crop(picture("skin_young_caucasian_female_bare.jpg"), mouth_box, (96, 96))
    paint("skin-mouth", lips, mouth_box)
    # A plain white corner for everything the game models itself: straps, frames, soles.
    paint("plain", np.ones((16, 16), np.float32), (0, 0, 1, 1))
    weave = 0.88 + noise((192, 192), 30, 90, 9) * 0.12
    paint("weave", weave, (0, 0, 1, 1))
    return means


# --- Shapes -----------------------------------------------------------------------------------

SHAPES = {
    **{
        f"{race}-{sex[0]}": f"macrodetails/{race}-{sex}-young"
        for race in ("african", "asian", "caucasian")
        for sex in ("female", "male")
    },
    "old-f": "macrodetails/caucasian-female-old",
    "old-m": "macrodetails/caucasian-male-old",
    **{
        f"{word}-{sex[0]}": f"macrodetails/universal-{sex}-young-{shape}"
        for sex in ("female", "male")
        for word, shape in (
            ("slim", "averagemuscle-minweight"),
            ("heavy", "averagemuscle-maxweight"),
            ("strong", "maxmuscle-averageweight"),
        )
    },
    **{
        name.split("/")[1]: name
        for name in (
            "nose/nose-scale-horiz-incr nose/nose-scale-horiz-decr nose/nose-scale-vert-incr "
            "nose/nose-scale-vert-decr nose/nose-hump-incr nose/nose-curve-concave nose/nose-point-up "
            "nose/nose-point-down nose/nose-flaring-incr nose/nose-volume-incr nose/nose-width2-decr "
            "mouth/mouth-scale-horiz-incr mouth/mouth-scale-horiz-decr mouth/mouth-lowerlip-volume-incr "
            "mouth/mouth-upperlip-volume-incr mouth/mouth-lowerlip-volume-decr mouth/mouth-angles-up "
            "head/head-oval head/head-round head/head-square head/head-rectangular head/head-diamond "
            "head/head-triangular head/head-invertedtriangular head/head-fat-incr head/head-scale-vert-incr "
            "chin/chin-width-incr chin/chin-width-decr chin/chin-prominent-incr chin/chin-height-incr "
            "chin/chin-jaw-drop-incr chin/chin-prominent-decr eyebrows/eyebrows-trans-down "
            "forehead/forehead-scale-vert-incr forehead/forehead-scale-vert-decr"
        ).split()
    },
}
MIRRORED = {
    name.split("/")[1]: name
    for name in (
        "eyes/eye-scale-incr eyes/eye-scale-decr eyes/eye-corner2-up eyes/eye-corner2-down "
        "eyes/eye-height2-incr eyes/eye-height2-decr eyes/eye-epicanthus-in eyes/eye-trans-in "
        "eyes/eye-trans-out cheek/cheek-bones-incr cheek/cheek-volume-incr cheek/cheek-volume-decr "
        "ears/ear-scale-incr ears/ear-wing-incr"
    ).split()
}
MOODS = {
    "smile": {"mouth-corner-puller": 0.9, "eye-left-slit": 0.25, "eye-right-slit": 0.25},
    "grin": {"mouth-corner-puller": 1.0, "mouth-part-later": 0.5, "mouth-upward-retraction": 0.6},
    "closed-left": {"eye-left-closure": 1},
    "closed-right": {"eye-right-closure": 1},
}


def shape_offsets():
    out = {}
    for name, source in SHAPES.items():
        out[name] = [target(source)]
    for name, source in MIRRORED.items():
        group, shape = source.split("/")
        out[name] = [target(f"{group}/{side}-{shape}") for side in "lr"]
    for name, units in MOODS.items():
        out[name] = [
            (i, d * w)
            for unit, w in units.items()
            for i, d in [target(f"expression/units/caucasian/{unit}")]
        ]
    dense = {}
    for name, pieces in out.items():
        total = np.zeros_like(REST)
        for index, offset in pieces:
            total[index] += offset
        dense[name] = total
    return dense


# --- Writing ----------------------------------------------------------------------------------


class Writer:
    def __init__(self):
        self.chunks, self.size, self.arrays = [], 0, {}

    def put(self, name, data, kind):
        flat = np.ascontiguousarray(data).ravel()
        info = np.iinfo(kind)
        if len(flat) and (flat.min() < info.min or flat.max() > info.max):
            raise SystemExit(f"{name} does not fit {kind}: {flat.min()}..{flat.max()}")
        raw = flat.astype(np.dtype(kind).newbyteorder("<")).tobytes()
        raw += b"\0" * (-len(raw) % 4)
        self.arrays[name] = [np.dtype(kind).name, self.size, len(flat)]
        self.chunks.append(raw)
        self.size += len(raw)

    def bytes(self, meta):
        head = json.dumps({"meta": meta, "arrays": self.arrays}, separators=(",", ":")).encode()
        head += b" " * (-len(head) % 4)
        body = b"OWLP" + struct.pack("<I", len(head)) + head + b"".join(self.chunks)
        return gzip.compress(body, 9, mtime=0)


def main():
    add_tops()
    add_bottoms()
    add_shoes()
    add_hair()
    add_face()
    means = add_body()
    canvas, places = atlas.pack()
    out = Writer()
    out.put("rest", np.round(REST * 2000), np.int16)
    weights = np.argsort(-WEIGHTS, 1)[:, :4]
    values = np.take_along_axis(WEIGHTS, weights, 1)
    values /= values.sum(1, keepdims=True)
    out.put("bones", weights, np.uint8)
    # Shares must add up to exactly 255, or a vertex is pulled toward the origin and skin crinkles.
    shares = np.floor(values * 255)
    shares[:, 0] += 255 - shares.sum(1)
    out.put("weights", shares, np.uint8)
    out.put("regions", BASE["regions"][: len(REST)], np.uint8)
    shapes = {}
    for name, offset in shape_offsets().items():
        moved = np.flatnonzero(np.abs(offset).max(1) > 0.0015)
        if not len(moved):
            raise SystemExit(f"Shape {name} is empty.")
        shapes[name] = len(moved)
        out.put(f"shape:{name}:at", np.diff(moved, prepend=0), np.uint16)
        steps = np.round(offset[moved] * 1000).astype(int)
        out.put(f"shape:{name}:by", np.diff(steps, axis=0, prepend=np.zeros((1, 3), int)).T, np.int16)
    tiles = {name: {"at": places[i], "box": [float(v) for v in box]} for name, (i, box) in boxes.items()}
    described = {}
    for name, entry in parts.items():
        part = entry["part"]
        box = tiles[entry["tile"]]["box"] if entry["tile"] in tiles else tiles[f"{entry['tile']}:light-f"]["box"]
        local = (part.tuv - box[:2]) / [box[2] - box[0], box[3] - box[1]]
        out.put(f"{name}:uv", np.round(np.clip(np.stack([local[:, 0], 1 - local[:, 1]], 1), 0, 1) * 65535), np.uint16)
        verts, first = np.unique(part.vert, return_inverse=True)
        described[name] = {"tile": entry["tile"], "lods": [int(len(l)) for l in entry["lods"]]}
        if part.arrays is not None:
            out.put(f"{name}:vert", first, np.uint16)
            out.put(f"{name}:refs", part.arrays["refs"].reshape(-1, 3)[verts], np.uint16)
            out.put(f"{name}:mix", np.round(part.arrays["weights"].reshape(-1, 3)[verts] * 4096), np.int16)
            out.put(f"{name}:off", np.round(part.arrays["offsets"].reshape(-1, 3)[verts] * 5000), np.int16)
            described[name]["scale"] = part.meta.get("scale")
        else:
            out.put(f"{name}:vert", part.vert, np.uint16)
        for i, lod in enumerate(entry["lods"]):
            order = lod if len(lod) else np.zeros((0, 3), int)
            out.put(f"{name}:lod{i}", order, np.uint16)
        if len(entry["hides"]):
            out.put(f"{name}:hides", np.sort(entry["hides"]), np.uint16)
    joints = [[int(v) for v in BASE_META["joints"][f"{head}____head"]] for _, head, _ in BONES.values()]
    meta = {
        "atlas": ATLAS,
        "bones": [
            {"name": n, "parent": BONE_NAMES.index(p) if p else -1, "joint": j}
            for (n, (p, _, _)), j in zip(BONES.items(), joints)
        ],
        "tiles": {n: [round(v, 6) for v in t["at"]] for n, t in tiles.items()},
        "parts": described,
        "shapes": list(shapes),
        "skins": means,
    }
    data = out.bytes(meta)
    (OUT / "people.bin").write_bytes(data)
    image = Image.fromarray((np.clip(canvas, 0, 1) * 255).round().astype(np.uint8), "RGBA")
    image.save(OUT / "people.webp", quality=84, method=6, alpha_quality=80, exact=True)
    print(f"people.bin {len(data) / 1e6:.2f} MB, people.webp {(OUT / 'people.webp').stat().st_size / 1e6:.2f} MB")
    print(f"atlas filled to {atlas.filled:.0%}")
    for name, d in described.items():
        print(f"  {name:18} {d['lods']}")
    if "--preview" in sys.argv:
        image.resize((1536, 1536)).convert("RGB").save(Path(sys.argv[-1]) / "atlas.jpg")


if __name__ == "__main__":
    main()
