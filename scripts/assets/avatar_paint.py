"""
Second step for the avatars: works out which part of every picture is skin, hair, a top, a bottom,
or shoes, so that the game can change their colours, and lays the pictures out for the game.

    python scripts/assets/avatar_paint.py [names...]
"""

import json
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(".cache/avatars")
#: Size of the maps that say what is where.
GRID = 1024
HEAD, BODY = 1536, 1536
#: Rows of the head's picture that hold the neck and the chest.
NECK = (0.45, 0.9)
#: Beige and pink cloth looks like skin to a program, so a person noted who has bare arms and legs.
ARMS = "Female_Adult_01 02 03 08 13 17 Female_Party_02 Male_Adult_01 06 08 09 11 16 20 Medical_Female_01"
LEGS = "Female_Adult_02 11 12 15 Female_Party_02 Male_Adult_01"
#: And whose collar is closed, or whose hat is painted on the same sheet as the face.
CLOSED = "Female_Adult_05 06 Male_Adult_02 05 18"
HATS = "Male_Adult_17 Chef_Female_01"
ZONES = {"keep": 0, "skin": 1, "hair": 2, "top": 3, "bottom": 4, "shoes": 5, "eye": 6}


def listed(name, names):
    """Reads lists such as "Female_Adult_01 02 Male_Adult_09"."""
    family = ""
    for word in names.split():
        if "_" in word:
            family = word[:-2]
        else:
            word = family + word
        if word == name:
            return True
    return False


def load(name):
    head = json.loads((ROOT / name / "mesh.json").read_text())
    data = np.frombuffer((ROOT / name / "mesh.bin").read_bytes(), "<f4")
    n, c, s = head["vertices"], head["corners"], len(head["shapes"])
    sizes = [n * 3, n * 4, n * 4] + [n * 3] * s + [c, c, c * 2, c * 3]
    parts = np.split(data, np.cumsum(sizes)[:-1])
    return head, {
        "rest": parts[0].reshape(-1, 3),
        "bone": parts[1].reshape(-1, 4).astype(int),
        "weight": parts[2].reshape(-1, 4),
        "vertex": parts[-4].astype(int),
        "material": parts[-3].astype(int),
        "uv": parts[-2].reshape(-1, 2),
    }


def spread(im):
    """Carries skin on into the black around it, which would otherwise show along the collar."""
    pixels = np.asarray(im).copy()
    empty = ndimage.binary_dilation(pixels.max(axis=2) < 40, iterations=5)
    near = ndimage.distance_transform_edt(empty, return_distances=False, return_indices=True)
    return Image.fromarray(pixels[near[0], near[1]])


def picture(name, *names, size=None):
    for kind in names:
        path = ROOT / name / f"{kind}.png"
        if path.exists():
            im = Image.open(path)
            return im.resize((size, size), Image.LANCZOS) if size else im
    return None


def linear(rgb):
    v = np.asarray(rgb, dtype=np.float32) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def islands(uv):
    """Which triangles hang together in the picture. `uv` has three corners for each triangle."""
    keys = {}
    parent = list(range(len(uv) // 3))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for corner, (u, v) in enumerate(np.round(uv * 8192).astype(int)):
        t = corner // 3
        other = keys.setdefault((u, v), t)
        a, b = find(t), find(other)
        if a != b:
            parent[a] = b
    roots = np.array([find(t) for t in range(len(parent))])
    return np.unique(roots, return_inverse=True)[1]


def raster(uv, count):
    """For every pixel the triangle that covers it, or -1, and where in the triangle it lies."""
    owner = np.full((GRID, GRID), -1, dtype=np.int32)
    inside = np.zeros((GRID, GRID, 3), dtype=np.float32)
    p = np.stack([uv[:, 0] * GRID, (1 - uv[:, 1]) * GRID], axis=1).reshape(-1, 3, 2)
    for t in range(count):
        a, b, c = p[t]
        lo = np.maximum(np.floor(p[t].min(axis=0)).astype(int) - 1, 0)
        hi = np.minimum(np.ceil(p[t].max(axis=0)).astype(int) + 1, GRID)
        if (hi <= lo).any():
            continue
        x, y = np.meshgrid(np.arange(lo[0], hi[0]) + 0.5, np.arange(lo[1], hi[1]) + 0.5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9:
            continue
        w0 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d
        w1 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d
        w2 = 1 - w0 - w1
        hit = (w0 > -0.02) & (w1 > -0.02) & (w2 > -0.02)
        ys, xs = np.nonzero(hit)
        owner[ys + lo[1], xs + lo[0]] = t
        inside[ys + lo[1], xs + lo[0]] = np.stack([w0[hit], w1[hit], w2[hit]], axis=1)
    return owner, inside


def blur(a, r):
    im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    from PIL import ImageFilter

    return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), dtype=np.float32) / 255


def spread(a, known, steps=12):
    """Fills pixels just outside the islands, so small versions of the picture have no seams."""
    a, known = a.copy(), known.copy()
    for _ in range(steps):
        for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            there = np.roll(known, shift, axis) & ~known
            a[there] = np.roll(a, shift, axis)[there]
            known |= there
    return a


def smooth(lo, hi, x):
    """0 at `lo`, 1 at `hi`, whichever of the two is larger."""
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def feel(rgb):
    """Colours in a space where distances are roughly what an eye sees."""
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    f = np.cbrt(np.maximum(rgb @ m.T / np.array([0.95, 1, 1.09]), 1e-5))
    return np.stack([1.16 * f[..., 1] - 0.16, 5 * (f[..., 0] - f[..., 1]), 2 * (f[..., 1] - f[..., 2])], axis=-1)


def rough(specular, base):
    s = np.asarray(specular.convert("L"), dtype=np.float32) / 255
    return np.clip(base - s * 0.75, 0.28, 0.97)


def share_of(mesh, bones, corners, names):
    ids = [bones.index(n) for n in names if n in bones]
    w = np.where(np.isin(mesh["bone"][corners], ids), mesh["weight"][corners], 0).sum(axis=1)
    return w.reshape(-1, 3).mean(axis=1)


def both(*names):
    return [n + s for n in names for s in "LR"]


def paint(name):
    head, mesh = load(name)
    bones = head["bones"]
    out = ROOT / name
    kinds = head["materials"]
    zone = np.zeros(head["corners"] // 3, dtype=np.uint8)
    material = mesh["material"][::3]
    info = {}

    def section(kind):
        ids = [i for i, k in enumerate(kinds) if k.endswith(kind)]
        chosen = np.isin(material, ids)
        return np.nonzero(chosen)[0], np.repeat(chosen, 3)

    # --- The body and everything worn on it ---
    tris, corners = section("body")
    uv = mesh["uv"][corners]
    vertex = mesh["vertex"][corners]
    island = islands(uv)
    owner, inside = raster(uv, len(tris))
    known = owner >= 0
    colour = linear(picture(name, "body_color", size=GRID).convert("RGB"))
    seen = feel(colour)
    area = np.bincount(owner[known], minlength=len(tris)).astype(np.float32)
    region = {
        "hand": share_of(mesh, bones, vertex, both("hand", "thumb", "knuckle", "finger")),
        "foot": share_of(mesh, bones, vertex, both("foot", "toe")),
        "leg": share_of(mesh, bones, vertex, both("thigh", "shin")),
        "bare": share_of(mesh, bones, vertex, ["neck", "head", "chest", *both("clav", "arm", "fore", "hand", "thumb", "knuckle", "finger", "shin", "thigh", "foot", "toe")]),
    }
    height = mesh["rest"][vertex][:, 1].reshape(-1, 3).mean(axis=1)
    across = mesh["rest"][vertex][:, 0].reshape(-1, 3).mean(axis=1)
    hips = head["joints"][0][1]
    part = {k: np.zeros(island.max() + 1) for k in region}
    level = np.zeros(island.max() + 1)
    for i in range(island.max() + 1):
        mine = island == i
        weight = np.maximum(area[mine], 1e-3)
        for k in region:
            part[k][i] = np.average(region[k][mine], weights=weight)
        level[i] = np.average(height[mine], weights=weight)
    on_hand = known & (region["hand"] > 0.9)[np.maximum(owner, 0)]
    skin_ref = np.median(seen[on_hand], axis=0)
    away = np.linalg.norm((seen - skin_ref) * np.array([0.55, 1, 1]), axis=-1)
    like = 1 - smooth(0.13, 0.24, away)
    skin = np.zeros((GRID, GRID), dtype=np.float32)
    for i in range(island.max() + 1):
        mine = known & (island[np.maximum(owner, 0)] == i)
        if not mine.any():
            continue
        portion = like[mine].mean()
        if part["hand"][i] > 0.6:
            skin[mine] = 1
        elif portion > 0.12 and (
            listed(name, LEGS) if part["leg"][i] > 0.5 else listed(name, ARMS) and part["bare"][i] > 0.5
        ):
            bare = np.maximum(like[mine], smooth(0.5, 0.9, portion) * like[mine] ** 0.3)
            if name == "Male_Adult_01" and part["leg"][i] > 0.5:
                bare = bare * (height[owner[mine]] < 0.53)  # Khaki shorts.
            skin[mine] = bare
        elif portion > 0.01 and part["leg"][i] < 0.5 and not listed(name, CLOSED):
            # The gap of a collar: skin only high up on the chest.
            y = height[owner[mine]]
            middle = np.abs(across[owner[mine]])
            skin[mine] = like[mine] * smooth(-0.32, -0.2, y - head["joints"][3][1]) * smooth(0.12, 0.07, middle)
    skin = blur(np.where(on_hand, 1, skin), 1.2)
    which = np.full(island.max() + 1, ZONES["top"])
    which[(part["leg"] > 0.5) | (level < hips - 0.12)] = ZONES["bottom"]
    which[part["foot"] > 0.3] = ZONES["shoes"]
    which[(level < 0.3) & (part["leg"] < 0.98) & (part["foot"] > 0.12)] = ZONES["shoes"]
    zone[tris] = which[island]
    dye = np.zeros((GRID, GRID), dtype=np.float32)
    means = {"skin": np.average(colour[on_hand], axis=0).tolist()}
    zones_at = np.where(known, which[island[np.maximum(owner, 0)]], 0)
    for label in ("top", "bottom", "shoes"):
        cloth = (zones_at == ZONES[label]) & (skin < 0.3)
        if cloth.sum() < 50:
            means[label] = [0.2, 0.2, 0.2]
            continue
        middle = np.median(seen[cloth], axis=0)
        off = np.linalg.norm((seen - middle) * np.array([0.45, 1, 1]), axis=-1)
        near = 1 - smooth(0.16, 0.4, off)
        dye = np.where(zones_at == ZONES[label], near * (1 - skin), dye)
        sure = cloth & (near > 0.5)
        means[label] = np.average(colour[sure], axis=0).tolist()
    dye = blur(dye, 0.8)
    info["body"] = means
    specular = picture(name, "body_specular", size=GRID)
    shine = np.where(skin > 0.5, rough(specular, 0.62), rough(specular, 0.92))
    channels = [spread(c, known) for c in (shine, dye, skin)]
    Image.fromarray((np.stack(channels, axis=-1) * 255).astype(np.uint8)).resize((BODY // 2, BODY // 2), Image.LANCZOS).save(out / "out-body-mask.png", compress_level=1)
    picture(name, "body_color").convert("RGB").resize((BODY, BODY), Image.LANCZOS).save(out / "out-body-color.png", compress_level=1)
    picture(name, "body_normal").convert("RGB").resize((BODY // 3 * 2, BODY // 3 * 2), Image.LANCZOS).save(out / "out-body-normal.png", compress_level=1)

    # --- The head and the hair on it ---
    tris, corners = section("head")
    uv = mesh["uv"][corners]
    vertex = mesh["vertex"][corners]
    island = islands(uv)
    owner, inside = raster(uv, len(tris))
    known = owner >= 0
    colour = linear(picture(name, "head_color", "head_color_a", size=GRID).convert("RGB"))
    seen = feel(colour)
    place = mesh["rest"][vertex].reshape(-1, 3, 3)
    at = (place[np.maximum(owner, 0)] * inside[..., None]).sum(axis=2)
    eye = np.array(head["joints"][bones.index("eyeL")])
    eyes = share_of(mesh, bones, vertex, both("eye"))
    for i in range(island.max() + 1):
        mine = island == i
        if eyes[mine].mean() > 0.5:
            zone[tris[mine]] = ZONES["eye"]
    big = np.argmax([area_of(owner, island, i) for i in range(island.max() + 1)])
    face = known & (island[np.maximum(owner, 0)] == big)
    cheeks = face & (np.abs(at[..., 1] - (eye[1] - 0.045)) < 0.012) & (at[..., 2] > eye[2] - 0.02) & (np.abs(at[..., 0]) > 0.025)
    skin_ref = np.median(seen[cheeks], axis=0)
    means = {"skin": np.average(colour[cheeks], axis=0).tolist()}
    strands = picture(name, "opacity_color", size=GRID)
    scalp = face & (at[..., 1] > eye[1] + 0.075) & (at[..., 2] < eye[2] - 0.06)
    if strands is not None and strands.mode == "RGBA":
        rgba = np.asarray(strands, dtype=np.float32)
        solid = rgba[..., 3] > 200
        hair_colour = linear(rgba[..., :3])[solid]
        # The lower left corner holds lashes.
        hair_ref = np.median(feel(linear(rgba[: GRID * 7 // 10, :, :3])[solid[: GRID * 7 // 10]]), axis=0)
        means["hair"] = np.average(hair_colour, axis=0).tolist()
    elif not scalp.any():
        hair_ref = np.array([0.2, 0, 0])
        means["hair"] = [0.02, 0.015, 0.01]
    else:
        hair_ref = np.median(seen[scalp], axis=0)
        means["hair"] = np.average(colour[scalp], axis=0).tolist()
    ds = np.linalg.norm((seen - skin_ref) * np.array([0.8, 1, 1]), axis=-1)
    dh = np.linalg.norm((seen - hair_ref) * np.array([0.8, 1, 1]), axis=-1)
    hair = smooth(0.42, 0.62, ds / np.maximum(ds + dh, 1e-4)) * smooth(0.05, 0.14, ds)
    # Eyes, lips, nostrils, and the mouth keep their colours; brows and beards follow the hair.
    front = at[..., 2] > eye[2] - 0.03
    hole = front & (np.abs(at[..., 1] - eye[1]) < 0.011)
    lips = front & (np.abs(at[..., 0]) < 0.034) & (np.abs(at[..., 1] - head["joints"][bones.index("cornerL")][1]) < 0.013)
    nose = front & (np.abs(at[..., 0]) < 0.02) & (np.abs(at[..., 1] - (eye[1] - 0.04)) < 0.02)
    low = smooth(-0.19, -0.13, at[..., 1] - eye[1])
    crown = (at[..., 2] < eye[2] - 0.115) & (at[..., 1] > eye[1] + 0.005)
    if means["hair"][0] > 0.12:
        # Fair hair is close to skin in colour, so there the place on the head decides.
        crown |= (at[..., 2] < eye[2] - 0.05) & (at[..., 1] > eye[1] + 0.085)
    hair = np.where(crown, 1, hair)
    if "Female" in name:
        # Nobody here has a beard: whatever is dark below the cheeks is shade.
        chin = (at[..., 1] < eye[1] - 0.045) & (np.abs(at[..., 0]) < 0.062)
        hair = np.where(chin, 0, hair)
    hair = np.where(face & ~hole & ~lips & ~nose, hair * low, 0)
    for i in range(island.max() + 1):
        mine = known & (island[np.maximum(owner, 0)] == i)
        if i != big and mine.any() and at[mine][:, 1].mean() > eye[1] and eyes[island == i].mean() < 0.2:
            hair[mine] = 0 if listed(name, HATS) else 1
    hair = blur(hair, 1.5)
    bare = np.where(face, 1 - hair, 0)
    # What the head itself wears, such as a scarf, is neither hair nor skin.
    zone[tris[zone[tris] == 0]] = ZONES["skin"]
    for i in range(island.max() + 1):
        mine = island == i
        middle = mesh["rest"][vertex][:, :].reshape(-1, 3, 3)[mine].mean(axis=(0, 1))
        if i != big and zone[tris[mine]][0] != ZONES["eye"] and middle[1] < eye[1]:
            zone[tris[mine]] = ZONES["keep"]
    specular = picture(name, "head_specular", "head_specular_a", size=GRID)
    shine = np.where(bare > 0.5, rough(specular, 0.58), rough(specular, 0.75))
    eye_pixels = known & (np.isin(zone[tris], [ZONES["eye"]])[np.maximum(owner, 0)])
    shine = np.where(eye_pixels, 0.08, shine)
    info["head"] = means
    mask = np.stack([spread(c, known) for c in (shine, hair, bare)], axis=-1)

    # Iris: a disc in front of the middle of each eye.
    iris = np.hypot(np.abs(at[..., 0]) - eye[0], at[..., 1] - eye[1])
    mask[..., 1] = np.where(eye_pixels & (at[..., 2] > eye[2]), smooth(0.0068, 0.0058, iris) * smooth(0.0018, 0.0028, iris), mask[..., 1])

    # The skin of the neck and chest goes with the clothes, in a strip below their picture.
    top, low = NECK
    strip = picture(name, "head_color", "head_color_a").convert("RGB")
    crop = lambda im: im.crop((0, int(im.height * top), im.width, int(im.height * low)))
    body = Image.open(out / "out-body-color.png")
    joined = Image.new("RGB", (BODY, BODY * 4 // 3))
    joined.paste(body, (0, 0))
    joined.paste(spread(crop(strip).resize((BODY, BODY // 3), Image.LANCZOS)), (0, BODY))
    joined.save(out / "out-body-color.png", compress_level=1)
    # Compressed pictures need sides that are multiples of four.
    size = Image.open(out / "out-body-normal.png").width * 9 // 8
    joined = Image.new("RGB", (size, size * 4 // 3), (128, 128, 255))
    joined.paste(Image.open(out / "out-body-normal.png").resize((size, size), Image.LANCZOS), (0, 0))
    joined.paste(crop(picture(name, "head_normal", "head_normal_a").convert("RGB")).resize((size, size // 3), Image.LANCZOS), (0, size))
    joined.save(out / "out-body-normal.png", compress_level=1)
    size = BODY // 2
    joined = Image.new("RGB", (size, size * 4 // 3))
    joined.paste(Image.open(out / "out-body-mask.png"), (0, 0))
    bare_neck = np.stack([mask[..., 0], np.zeros_like(shine), np.ones_like(shine)], axis=-1)
    joined.paste(crop(Image.fromarray((bare_neck * 255).astype(np.uint8))).resize((size, size // 3), Image.LANCZOS), (0, size))
    joined.save(out / "out-body-mask.png", compress_level=1)
    info["neck"] = {"skin": means["skin"], "top": top, "low": low}

    tris, corners = section("opacity")
    tall = HEAD // 2 * 3 if len(tris) else HEAD
    extra = tall - HEAD
    sheet = Image.new("RGBA", (HEAD, tall))
    sheet.paste(picture(name, "head_color", "head_color_a").convert("RGBA").resize((HEAD, HEAD), Image.LANCZOS), (0, 0))
    bump = Image.new("RGB", (HEAD // 2, tall // 2), (128, 128, 255))
    bump.paste(picture(name, "head_normal", "head_normal_a").convert("RGB").resize((HEAD // 2, HEAD // 2), Image.LANCZOS), (0, 0))
    marks = Image.new("RGB", (HEAD // 2, tall // 2), (150, 0, 0))
    marks.paste(Image.fromarray((mask * 255).astype(np.uint8)).resize((HEAD // 2, HEAD // 2), Image.LANCZOS), (0, 0))
    if len(tris):
        im = picture(name, "opacity_color").convert("RGBA")
        sheet.paste(im.resize((HEAD, extra), Image.LANCZOS), (0, HEAD))
        uv = mesh["uv"][corners]
        island = islands(uv)
        place = mesh["rest"][mesh["vertex"][corners]].reshape(-1, 3, 3).mean(axis=1)
        strand = np.zeros((GRID, GRID), dtype=np.float32)
        owner, _ = raster(uv, len(tris))
        for i in range(island.max() + 1):
            mine = island == i
            near = np.abs(place[mine] - np.array([0, eye[1], eye[2] + 0.01]))
            lash = near[:, 1].max() < 0.02 and near[:, 2].max() < 0.045
            # Fringes of clothes and jewellery are drawn on the same sheet.
            worn = place[mine][:, 1].mean() < eye[1] - 0.2
            zone[tris[mine]] = ZONES["keep"] if lash or worn else ZONES["hair"]
            if not (lash or worn):
                strand[(owner >= 0) & (island[np.maximum(owner, 0)] == i)] = 1
        rows = np.stack([np.full_like(strand, 0.6), spread(strand, owner >= 0), np.zeros_like(strand)], axis=-1)
        marks.paste(Image.fromarray((rows * 255).astype(np.uint8)).resize((HEAD // 2, extra // 2), Image.LANCZOS), (0, HEAD // 2))
    # Pixels without any strand take the colour of the hair, or edges would turn dark.
    rgba = np.asarray(sheet).copy()
    clear = rgba[..., 3] < 8
    tone = (np.clip(np.array(means["hair"]), 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)
    rgba[clear, :3] = tone
    Image.fromarray(rgba).save(out / "out-head-color.png", compress_level=1)
    bump.save(out / "out-head-normal.png", compress_level=1)
    marks.save(out / "out-head-mask.png", compress_level=1)
    info["tall"] = tall / HEAD
    for picture_file in out.glob("out-*.png"):
        im = Image.open(picture_file).convert("RGBA")
        size = np.array(im.size, dtype="<u4").tobytes()
        picture_file.with_suffix(".rgba").write_bytes(size + im.tobytes())
        if "color" in picture_file.stem:
            small = im.resize((512, 512 * im.height // im.width), Image.LANCZOS)
        elif "mask" in picture_file.stem:
            small = im.convert("RGB").resize((256, 256 * im.height // im.width), Image.LANCZOS)
        else:
            continue
        small.save(picture_file.with_suffix(".webp"), quality=80, method=6)
    (out / "zones.bin").write_bytes(zone.tobytes())
    (out / "paint.json").write_text(json.dumps(info))
    return name


def area_of(owner, island, i):
    return int((owner[owner >= 0].size and (island[owner[owner >= 0]] == i).sum()) or 0)


if __name__ == "__main__":
    names = sys.argv[1:] or sorted(p.name for p in ROOT.iterdir() if (p / "mesh.json").exists())
    with Pool(4) as pool:
        for done in pool.imap_unordered(paint, names):
            print("PAINTED", done, flush=True)
