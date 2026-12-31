"""
Reads the Microsoft Rocketbox avatars (MIT) and writes one plain file per person, which
`avatars.ts` next to it turns into what the game loads.

    git clone --filter=blob:none https://github.com/microsoft/microsoft-rocketbox <folder>
    python scripts/assets/avatars.py <folder> [names...]

Needs Python with `bpy`, `numpy`, and `pillow`. Each person is written in the pose the artist
left them in, together with the turn every one of our bones needs to stand straight.
"""

import json
import sys
from pathlib import Path

import bpy
import numpy as np
from PIL import Image

OUT = Path(".cache/avatars")
SIDES = (("L", "L"), ("R", "R"))

# Order of the game's own bones: src/game/character/rig.ts.
SIDED = ["clav", "arm", "fore", "hand", "thumb", "knuckle", "finger", "thigh", "shin", "foot", "toe", "eye", "lid"]
BONES = ["hips", "spine", "chest", "neck", "head", "jaw"]
BONES += [f"{b}L" for b in SIDED] + [f"{b}R" for b in SIDED]
BONES += ["browL", "cornerL", "browR", "cornerR", "mane"]

CENTRE = {
    "Pelvis": "hips", "Spine": "spine", "Spine1": "spine", "Spine2": "chest", "Neck": "neck", "Head": "head",
}
LIMB = {
    "Clavicle": "clav", "UpperArm": "arm", "Forearm": "fore", "Hand": "hand", "Thigh": "thigh", "Calf": "shin",
    "Foot": "foot", "Toe0": "toe", "Finger0": "thumb", "Finger01": "thumb", "Finger02": "thumb",
}
for digit in "1234":
    LIMB[f"Finger{digit}"] = "knuckle"
    LIMB[f"Finger{digit}1"] = "finger"
    LIMB[f"Finger{digit}2"] = "finger"

# Expressions the game mixes, each from one or more of the artist's shapes.
SHAPES = {
    "open": ["AK_25_JawOpen"],
    "aa": ["AA_VI_10_aa"],
    "ee": ["AA_VI_11_E"],
    "oh": ["AA_VI_13_O"],
    "oo": ["AA_VI_14_U"],
    "press": ["AA_VI_01_PP"],
    "teeth": ["AA_VI_02_FF"],
    "smile": ["AK_44_MouthSmileLeft", "AK_45_MouthSmileRight"],
    "frown": ["AK_30_MouthFrownLeft", "AK_31_MouthFrownRight"],
    "blink": ["AK_09_EyeBlinkLeft", "AK_10_EyeBlinkRight"],
    "squint": ["AK_19_EyeSquintLeft", "AK_20_EyeSquintRight"],
    "raise-left": ["AK_04_BrowOuterUpLeft"],
    "raise-right": ["AK_05_BrowOuterUpRight"],
    "raise": ["AK_03_BrowInnerUp"],
    "lower": ["AK_01_BrowDownLeft", "AK_02_BrowDownRight"],
}


def ours(name):
    """The game's bone that one of the artist's bones belongs to."""
    bone = name.removeprefix("Bip01 ")
    if bone in CENTRE:
        return CENTRE[bone]
    if bone in ("LEye", "REye"):
        return f"eye{bone[0]}"
    if bone[:2] in ("L ", "R ") and bone[2:] in LIMB:
        return LIMB[bone[2:]] + bone[0]
    return "head"


def game(points):
    """Blender's axes to the game's: up is y, the face looks along +z, and left is +x."""
    p = np.asarray(points, dtype=np.float64)
    return np.stack([p[..., 0], p[..., 2], -p[..., 1]], axis=-1)


def read(name, folder):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(next(folder.glob("Export/*_facial.fbx"))))
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    body = max((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    mesh = body.data
    world = np.array(body.matrix_world)
    turn = np.linalg.inv(world[:3, :3]).T

    def place(flat):
        p = np.array(flat).reshape(-1, 3)
        return game(p @ world[:3, :3].T + world[:3, 3])

    count = len(mesh.vertices)
    flat = np.empty(count * 3)
    mesh.vertices.foreach_get("co", flat)
    rest = place(flat)

    joints = {}
    to_world = np.array(rig.matrix_world)
    for bone in rig.data.bones:
        at = to_world @ np.array([*bone.head_local, 1])
        joints[bone.name.removeprefix("Bip01 ")] = game(at[:3])

    weights = np.zeros((count, len(BONES)))
    groups = [ours(g.name) for g in body.vertex_groups]
    for vertex in mesh.vertices:
        for g in vertex.groups:
            weights[vertex.index, BONES.index(groups[g.group])] += g.weight
    weights /= np.maximum(weights.sum(axis=1, keepdims=True), 1e-9)
    best = np.argsort(-weights, axis=1)[:, :4]
    share = np.take_along_axis(weights, best, axis=1)
    share /= share.sum(axis=1, keepdims=True)

    shapes = {}
    blocks = mesh.shape_keys.key_blocks
    basis = np.empty(count * 3)
    blocks["Basis"].data.foreach_get("co", basis)
    for shape, sources in SHAPES.items():
        total = np.zeros((count, 3))
        for source in sources:
            blocks[source].data.foreach_get("co", flat)
            total += place(flat) - place(basis)
        shapes[shape] = total

    mesh.calc_loop_triangles()
    corners = np.array([t.loops for t in mesh.loop_triangles]).reshape(-1)
    material = np.repeat([t.material_index for t in mesh.loop_triangles], 3)
    vertex = np.array([l.vertex_index for l in mesh.loops])[corners]
    uv = np.empty(len(mesh.loops) * 2)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)[corners]
    normal = np.array([n.vector for n in mesh.corner_normals])[corners] @ turn.T
    normal = game(normal / np.linalg.norm(normal, axis=1, keepdims=True))

    names = [s.material.name for s in body.material_slots]
    return {
        "rest": rest, "joints": joints, "bone": best, "weight": share, "shapes": shapes,
        "vertex": vertex, "uv": uv, "normal": normal, "material": material, "names": names,
    }


def joints_of(j):
    out = np.zeros((len(BONES), 3))

    def put(bone, at):
        out[BONES.index(bone)] = at

    put("hips", j["Pelvis"])
    put("spine", j["Spine"])
    put("chest", j["Spine2"])
    put("neck", j["Neck"])
    put("head", j["Head"])
    put("jaw", j["MJaw"])
    put("mane", (j["LEye"] + j["REye"]) / 4 + j["Head"] / 2)
    for s in "LR":
        for bone, source in {
            "clav": "Clavicle", "arm": "UpperArm", "fore": "Forearm", "hand": "Hand", "thumb": "Finger0",
            "thigh": "Thigh", "shin": "Calf", "foot": "Foot", "toe": "Toe0",
        }.items():
            put(bone + s, j[f"{s} {source}"])
        put(f"knuckle{s}", np.mean([j[f"{s} Finger{d}"] for d in "1234"], axis=0))
        put(f"finger{s}", np.mean([j[f"{s} Finger{d}1"] for d in "1234"], axis=0))
        put(f"eye{s}", j[f"{s}Eye"])
        put(f"lid{s}", j[f"{s}Eye"])
        put(f"brow{s}", j[f"{s}OuterEyebrow"])
        put(f"corner{s}", j[f"{s}MouthCorner"])
    return out


def write(name, folder):
    data = read(name, folder)
    out = OUT / name
    out.mkdir(parents=True, exist_ok=True)
    head = {
        "joints": joints_of(data["joints"]).round(5).tolist(),
        "bones": BONES,
        "shapes": list(data["shapes"]),
        "materials": [n.split("_", 1)[1].split(".")[0] for n in data["names"]],
        "vertices": len(data["rest"]),
        "corners": len(data["vertex"]),
    }
    parts = [
        data["rest"].astype("<f4"), data["bone"].astype("<f4"), data["weight"].astype("<f4"),
        *[s.astype("<f4") for s in data["shapes"].values()],
        data["vertex"].astype("<f4"), data["material"].astype("<f4"), data["uv"].astype("<f4"),
        data["normal"].astype("<f4"),
    ]
    (out / "mesh.bin").write_bytes(b"".join(p.tobytes() for p in parts))
    (out / "mesh.json").write_text(json.dumps(head))
    for picture in (folder / "Textures").glob("*.tga"):
        kind = picture.stem.split("_", 1)[1]
        if "wrinkle" in kind:
            continue
        Image.open(picture).save(out / f"{kind}.png", compress_level=1)
    print("WROTE", name, head["vertices"], head["corners"] // 3, head["materials"], [p.name for p in out.glob("*.png")])


if __name__ == "__main__":
    root = Path(sys.argv[1])
    wanted = sys.argv[2:]
    for folder in sorted(root.glob("Assets/Avatars/*/*/")):
        if (folder / "Export").exists() and (not wanted or folder.name in wanted):
            write(folder.name, folder)
