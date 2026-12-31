"""
Reads the recorded motion that comes with the Microsoft Rocketbox avatars (MIT) and writes, for
every clip, how far each of our bones is turned away from the pose the bodies were modelled in.
`motion.ts` next to it turns that into angles for the game.

    python scripts/assets/recordings.py <rocketbox folder> [part of parts]

Needs Python with `bpy` and `numpy`.
"""

import json
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix

OUT = Path(".cache/recordings")
#: Whose modelled pose the turns are measured from.
WHO = {"f": "Adults/Female_Adult_01", "m": "Adults/Male_Adult_01"}
BONES = {"hips": "Pelvis", "spine": "Spine1", "chest": "Spine2", "neck": "Neck", "head": "Head"}
for s in "LR":
    for ours, theirs in {
        "clav": "Clavicle", "arm": "UpperArm", "fore": "Forearm", "hand": "Hand", "thigh": "Thigh",
        "shin": "Calf", "foot": "Foot", "toe": "Toe0", "knuckle": "Finger2", "finger": "Finger21",
    }.items():
        BONES[ours + s] = f"{s} {theirs}"
AXES = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))
RATE = 15


def load(file):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(file))
    return next(o for o in bpy.data.objects if o.type == "ARMATURE")


def turn(matrix):
    return (AXES @ matrix.to_3x3().normalized() @ AXES.inverted()).to_quaternion()


def bind(root, who):
    rig = load(next((root / "Assets/Avatars" / who).glob("Export/*_facial.fbx")))
    return {k: turn(rig.matrix_world @ rig.data.bones[f"Bip01 {v}"].matrix_local) for k, v in BONES.items()}


def main():
    root = Path(sys.argv[1])
    part, parts = (int(v) for v in (sys.argv[2:] or (0, 1)))
    OUT.mkdir(parents=True, exist_ok=True)
    files = sorted((root / "Assets/Animations").glob("*/*.max.fbx"))[part::parts]
    rest = {sex: bind(root, who) for sex, who in WHO.items()}
    for file in files:
        name = file.name.removesuffix(".max.fbx")
        rig = load(file)
        scene = bpy.context.scene
        action = rig.animation_data.action
        first, last = action.frame_range
        fps = scene.render.fps / scene.render.fps_base
        seconds = (last - first) / fps
        count = max(33, round(seconds * RATE) + 1)
        rows, hips = [], []
        for i in range(count):
            at = first + (last - first) * i / (count - 1)
            scene.frame_set(int(at), subframe=at - int(at))
            row = []
            for ours, theirs in BONES.items():
                q = turn(rig.matrix_world @ rig.pose.bones[f"Bip01 {theirs}"].matrix) @ rest[name[0]][ours].inverted()
                row += [q.x, q.y, q.z, q.w]
            rows.append(row)
            p = AXES @ (rig.matrix_world @ rig.pose.bones["Bip01 Pelvis"].matrix).translation
            hips.append([*p])
        (OUT / f"{name}.json").write_text(json.dumps({
            "seconds": seconds, "bones": list(BONES), "turns": np.round(rows, 5).tolist(), "hips": np.round(hips, 5).tolist(),
        }))
        print(name, round(seconds, 2), count, np.round(hips[0], 2), np.round(hips[-1], 2), flush=True)


main()
