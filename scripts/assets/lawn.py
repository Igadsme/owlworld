"""Grows a square of mown lawn blade by blade and photographs it from above.

    pip install bpy pillow numpy        # Blender as a Python package, about 400 MB, never shipped
    python scripts/assets/lawn.py

Writes grass.webp and grass_n.webp. Every blade that crosses an edge comes back in on the other
side, so the square tiles without a seam. The picture keeps the soft shade between the blades and
no direct sun, because the game adds its own.
"""

import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from textures import blur, normals, save  # noqa: E402

SIDE = 1.5  # metres
PIXELS = 1024
BLADES = 95_000
rng = np.random.default_rng(12)


def blades():
    """Five vertices and three triangles for each blade, with a colour for each."""
    n = BLADES
    root = rng.random((n, 2)) * SIDE
    # Tufts: blades gather a little around chosen points.
    centres = rng.random((2600, 2)) * SIDE
    near = centres[rng.integers(0, len(centres), n)] + rng.normal(0, 0.014, (n, 2))
    pick = rng.random(n) < 0.6
    root[pick] = near[pick] % SIDE
    turn = rng.random(n) * 2 * np.pi
    height = rng.uniform(0.022, 0.05, n)
    lean = height * rng.uniform(0.35, 1.5, n)
    width = rng.uniform(0.0011, 0.0022, n)
    out = np.stack([np.cos(turn), np.sin(turn)], 1)
    side = np.stack([-out[:, 1], out[:, 0]], 1) * width[:, None]
    flat = lambda xy, z: np.concatenate([xy, z[:, None]], 1)  # noqa: E731
    half = root + out * lean[:, None] * 0.38
    points = np.stack(
        [
            flat(root - side, np.zeros(n)),
            flat(root + side, np.zeros(n)),
            flat(half - side * 0.9, height * 0.72),
            flat(half + side * 0.9, height * 0.72),
            flat(root + out * lean[:, None], height),
        ],
        1,
    )
    green = np.array([[0.115, 0.205, 0.035], [0.16, 0.25, 0.05], [0.21, 0.29, 0.07], [0.09, 0.165, 0.035]])
    colour = green[rng.integers(0, 4, n)] * rng.uniform(0.8, 1.2, (n, 1))
    dry = rng.random(n) < 0.055
    colour[dry] = np.array([0.36, 0.29, 0.13]) * rng.uniform(0.7, 1.1, (dry.sum(), 1))
    return points, colour


def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    points, colour = blades()
    copies, tints = [], []
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            moved = points + np.array([dx * SIDE, dy * SIDE, 0])
            low, high = moved.min(1), moved.max(1)
            seen = (high[:, :2] > -0.1).all(1) & (low[:, :2] < SIDE + 0.1).all(1)
            copies.append(moved[seen])
            tints.append(colour[seen])
    points, colour = np.concatenate(copies), np.concatenate(tints)
    count = len(points)
    faces = np.array([[0, 1, 2], [1, 3, 2], [2, 3, 4]])
    index = (faces[None] + np.arange(count)[:, None, None] * 5).reshape(-1, 3)
    mesh = bpy.data.meshes.new("blades")
    mesh.vertices.add(count * 5)
    mesh.vertices.foreach_set("co", points.reshape(-1).astype(np.float32))
    mesh.loops.add(index.size)
    mesh.loops.foreach_set("vertex_index", index.reshape(-1).astype(np.int32))
    mesh.polygons.add(len(index))
    mesh.polygons.foreach_set("loop_start", np.arange(0, index.size, 3, dtype=np.int32))
    layer = mesh.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
    rgba = np.ones((count * 5, 4), np.float32)
    rgba[:, :3] = np.repeat(colour, 5, 0)
    layer.data.foreach_set("color", rgba.reshape(-1))
    mesh.update()
    mesh.validate()
    lawn = bpy.data.objects.new("blades", mesh)
    bpy.context.collection.objects.link(lawn)
    bpy.ops.mesh.primitive_plane_add(size=SIDE * 3, location=(SIDE / 2, SIDE / 2, 0))
    soil = bpy.context.object

    def material(name, build):
        it = bpy.data.materials.new(name)
        it.use_nodes = True
        it.node_tree.nodes.clear()
        build(it.node_tree.nodes, it.node_tree.links)
        return it

    def leaf(nodes, links):
        tint = nodes.new("ShaderNodeAttribute")
        tint.attribute_name = "tint"
        front, through = nodes.new("ShaderNodeBsdfDiffuse"), nodes.new("ShaderNodeBsdfTranslucent")
        mix, out = nodes.new("ShaderNodeMixShader"), nodes.new("ShaderNodeOutputMaterial")
        mix.inputs[0].default_value = 0.4
        for each in (front, through):
            links.new(tint.outputs["Color"], each.inputs["Color"])
        links.new(front.outputs[0], mix.inputs[1])
        links.new(through.outputs[0], mix.inputs[2])
        links.new(mix.outputs[0], out.inputs[0])

    def earth(nodes, links):
        body, out = nodes.new("ShaderNodeBsdfDiffuse"), nodes.new("ShaderNodeOutputMaterial")
        body.inputs["Color"].default_value = (0.11, 0.075, 0.045, 1)
        links.new(body.outputs[0], out.inputs[0])

    def altitude(nodes, links):
        place, split = nodes.new("ShaderNodeNewGeometry"), nodes.new("ShaderNodeSeparateXYZ")
        scale, glow = nodes.new("ShaderNodeMath"), nodes.new("ShaderNodeEmission")
        out = nodes.new("ShaderNodeOutputMaterial")
        scale.operation = "MULTIPLY"
        scale.inputs[1].default_value = 18
        links.new(place.outputs["Position"], split.inputs[0])
        links.new(split.outputs["Z"], scale.inputs[0])
        links.new(scale.outputs[0], glow.inputs["Color"])
        links.new(glow.outputs[0], out.inputs[0])

    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    bpy.context.scene.world = world
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = SIDE
    camera.location = (SIDE / 2, SIDE / 2, 2)
    bpy.context.collection.objects.link(camera)
    bpy.context.scene.camera = camera
    return (lawn, soil), (material("leaf", leaf), material("earth", earth)), material("z", altitude)


def shoot(samples):
    settings = bpy.context.scene
    settings.render.engine = "CYCLES"
    settings.cycles.samples = samples
    settings.cycles.use_denoising = False
    settings.cycles.max_bounces = 5
    settings.render.resolution_x = settings.render.resolution_y = PIXELS
    settings.render.image_settings.file_format = "OPEN_EXR"
    settings.view_settings.view_transform = "Raw"
    with tempfile.TemporaryDirectory() as folder:
        settings.render.filepath = f"{folder}/lawn.exr"
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(settings.render.filepath)
        pixels = np.array(image.pixels[:], np.float32).reshape(PIXELS, PIXELS, -1)[::-1, :, :3]
        bpy.data.images.remove(image)
    return pixels


if __name__ == "__main__":
    things, skins, altitude = scene()
    for thing, skin in zip(things, skins):
        thing.data.materials.append(skin)
    light = shoot(40)
    for thing in things:
        thing.data.materials[0] = altitude
    height = shoot(4)[..., 0]
    # Shade between the blades is kept, but lifted: the game darkens corners as well.
    colour = np.clip(light * 1.45, 0, 1) ** (1 / 2.2)
    save("grass", colour, normals(blur(height, 0.8), 1.6), quality=80)
    print("mean", (light * 1.45).mean((0, 1)).round(3))
