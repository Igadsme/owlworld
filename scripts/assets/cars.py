"""Models the car, the SUV, and the pickup truck in Blender, and with bus.py the shuttle. scripts/assets/cars.ts packs them for the game.

All are our own designs: no maker, no badge, no copied outline. Run with a Python that has bpy:

    python scripts/assets/cars.py [sedan|suv|pickup|bus] [--render folder] [--out cars.json]

Everything is laid out in the game's axes: x to the right, y up, and the car looks along -z. "f"
below is metres ahead of the middle, so f = -z.
"""

import json
import math
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

AXLE = 1.375


def curve(points):
    """A smooth line through (at, value) pairs that never swells past them."""
    xs = np.array([p[0] for p in points], float)
    ys = np.array([p[1] for p in points], float)
    d = np.diff(ys) / np.diff(xs)
    m = np.zeros(len(xs))
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        m[i] = 0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])

    def at(x):
        x = min(max(x, xs[0]), xs[-1])
        i = min(int(np.searchsorted(xs, x, "right")) - 1, len(xs) - 2)
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        return float(
            (2 * t**3 - 3 * t**2 + 1) * ys[i]
            + (t**3 - 2 * t**2 + t) * h * m[i]
            + (-2 * t**3 + 3 * t**2) * ys[i + 1]
            + (t**3 - t**2) * h * m[i + 1]
        )

    return at


SEDAN = dict(
    radius=0.335,
    low=curve([(-2.35, 0.27), (-1.9, 0.2), (0, 0.185), (1.9, 0.2), (2.35, 0.23)]),
    belt=curve([(-2.35, 0.9), (-1.7, 0.955), (-0.8, 0.945), (0.4, 0.915), (1.1, 0.885), (1.8, 0.8), (2.15, 0.715), (2.35, 0.63)]),
    top=curve([(-2.35, 1.0), (-1.8, 1.045), (-1.2, 1.03), (0.6, 0.98), (1.05, 0.965), (1.6, 0.905), (2.05, 0.81), (2.35, 0.69)]),
    wide=curve([(-2.35, 0.81), (-1.9, 0.885), (-1.0, 0.915), (0, 0.92), (1.0, 0.912), (1.7, 0.892), (2.1, 0.855), (2.35, 0.79)]),
    # Forward of the nose and behind the tail by place on the bumper: rounder seen from above than from the side.
    front=lambda x, y: 2.35 - 0.27 * abs(x / 0.9) ** 2.6 - 0.62 * max(0, y - 0.52) ** 1.6 - 0.9 * max(0, 0.36 - y) ** 1.5,
    rear=lambda x, y: -2.34 + 0.2 * abs(x / 0.9) ** 3 + 0.28 * max(0, y - 0.72) ** 1.4 + 0.9 * max(0, 0.42 - y) ** 1.4,
    cabin=dict(
        # Height, then where the glass starts in front and behind.
        roof=curve([(-1.2, 1.35), (-0.9, 1.4), (-0.4, 1.445), (0.0, 1.44), (0.3, 1.405), (0.5, 1.37)]),
        front=curve([(0.86, 1.32), (1.0, 1.05), (1.2, 0.7), (1.4, 0.2), (1.5, -0.1)]),
        rear=curve([(0.9, -2.0), (1.04, -1.82), (1.2, -1.46), (1.36, -1.0), (1.5, -0.5)]),
        foot=0.80,
        head=0.585,
    ),
    windows=[
        [(0.86, 0.945), (0.3, 1.31), (0.12, 1.345), (-0.36, 1.36), (-0.36, 0.96)],
        [(-0.45, 0.96), (-0.45, 1.36), (-0.8, 1.335), (-1.16, 1.21), (-1.22, 0.985)],
    ],
    screen=(1.0, 1.375, 0.085),
    back=(1.1, 1.345, 0.1),
    doors=[
        [(0.93, 0.9), (0.95, 0.62), (0.86, 0.3), (0.7, 0.265), (-0.33, 0.265), (-0.4, 0.4), (-0.405, 0.95)],
        [(-0.405, 0.4), (-0.42, 0.265), (-0.82, 0.265), (-0.93, 0.42), (-1.07, 0.66), (-1.24, 0.8), (-1.27, 0.95)],
    ],
    # The rest of each door's outline, over its window, from back to front.
    frames=[
        [(-0.405, 1.385), (0.12, 1.375), (0.31, 1.34), (0.93, 0.94)],
        [(-1.27, 0.97), (-1.2, 1.235), (-0.82, 1.362), (-0.405, 1.385)],
    ],
    handles=[(-0.2, 0.8), (-1.08, 0.82)],
)

SUV = dict(
    radius=0.37,
    low=curve([(-2.35, 0.38), (-1.9, 0.3), (0, 0.28), (1.9, 0.3), (2.35, 0.34)]),
    belt=curve([(-2.35, 1.06), (-1.7, 1.085), (-0.8, 1.075), (0.4, 1.05), (1.1, 1.03), (1.8, 0.96), (2.15, 0.88), (2.35, 0.8)]),
    top=curve([(-2.35, 1.1), (-1.8, 1.12), (0.6, 1.11), (1.05, 1.1), (1.6, 1.06), (2.05, 0.985), (2.35, 0.87)]),
    wide=curve([(-2.35, 0.86), (-1.9, 0.915), (-1.0, 0.94), (0, 0.94), (1.0, 0.935), (1.7, 0.915), (2.1, 0.885), (2.35, 0.83)]),
    front=lambda x, y: 2.35 - 0.24 * abs(x / 0.92) ** 2.8 - 0.42 * max(0, y - 0.66) ** 1.6 - 0.8 * max(0, 0.5 - y) ** 1.5,
    rear=lambda x, y: -2.35 + 0.15 * abs(x / 0.92) ** 3.4 + 0.2 * max(0, y - 0.8) ** 1.4 + 0.8 * max(0, 0.54 - y) ** 1.4,
    cabin=dict(
        roof=curve([(-2.1, 1.63), (-1.7, 1.675), (-0.9, 1.71), (-0.2, 1.705), (0.3, 1.665), (0.6, 1.62)]),
        front=curve([(1.0, 1.34), (1.15, 1.12), (1.4, 0.72), (1.6, 0.36), (1.75, 0.05)]),
        rear=curve([(1.0, -2.25), (1.2, -2.17), (1.45, -2.04), (1.6, -1.93), (1.75, -1.75)]),
        foot=0.83,
        head=0.655,
    ),
    windows=[
        [(0.9, 1.085), (0.42, 1.51), (0.2, 1.58), (-0.36, 1.605), (-0.36, 1.1)],
        [(-0.46, 1.1), (-0.46, 1.605), (-1.2, 1.59), (-1.3, 1.12)],
        [(-1.4, 1.125), (-1.32, 1.585), (-1.74, 1.55), (-1.94, 1.2), (-1.9, 1.14)],
    ],
    screen=(1.14, 1.61, 0.085),
    back=(1.2, 1.57, 0.12),
    doors=[
        [(0.98, 1.04), (1.0, 0.74), (0.9, 0.42), (0.74, 0.38), (-0.33, 0.38), (-0.4, 0.5), (-0.41, 1.08)],
        [(-0.41, 0.5), (-0.43, 0.38), (-0.8, 0.38), (-0.92, 0.55), (-1.06, 0.82), (-1.32, 0.96), (-1.35, 1.1)],
    ],
    frames=[
        [(-0.41, 1.632), (0.2, 1.61), (0.45, 1.54), (0.98, 1.07)],
        [(-1.35, 1.12), (-1.24, 1.618), (-0.41, 1.632)],
    ],
    handles=[(-0.2, 0.94), (-1.15, 0.95)],
)

# A crew cab in front of an open bed.
PICKUP = dict(
    radius=0.4,
    axle=1.7,
    reach=2.45,
    wipers=(1.27, 1.17),
    bonnet=(1.36, 2.36),
    hip=0.68,
    tub=dict(half=0.76, behind=-1.27, ahead=0.8),
    bed=dict(half=0.74, behind=-2.62, ahead=-1.42, floor=0.72),
    low=curve([(-2.75, 0.46), (-2.2, 0.4), (0, 0.36), (2.2, 0.4), (2.7, 0.44)]),
    belt=curve([(-2.75, 1.14), (-1.4, 1.13), (-0.8, 1.12), (0.4, 1.1), (1.1, 1.09), (2.0, 1.05), (2.45, 0.98), (2.7, 0.9)]),
    top=curve([(-2.75, 1.17), (-1.4, 1.17), (0.6, 1.17), (1.05, 1.17), (1.8, 1.15), (2.3, 1.09), (2.7, 0.97)]),
    wide=curve([(-2.75, 0.93), (-2.2, 0.965), (-1.0, 0.97), (0, 0.97), (1.0, 0.97), (2.0, 0.955), (2.4, 0.93), (2.7, 0.89)]),
    front=lambda x, y: 2.7 - 0.2 * abs(x / 0.95) ** 3.2 - 0.3 * max(0, y - 0.78) ** 1.6 - 0.7 * max(0, 0.58 - y) ** 1.5,
    rear=lambda x, y: -2.75 + 0.07 * abs(x / 0.95) ** 5 + 0.5 * max(0, 0.6 - y) ** 1.4,
    cabin=dict(
        roof=curve([(-1.35, 1.8), (-0.9, 1.845), (-0.2, 1.85), (0.3, 1.81), (0.6, 1.76)]),
        front=curve([(1.05, 1.38), (1.2, 1.16), (1.45, 0.78), (1.65, 0.44), (1.85, 0.08)]),
        rear=curve([(1.05, -1.39), (1.4, -1.33), (1.7, -1.22), (1.85, -1.1)]),
        foot=0.86,
        head=0.69,
    ),
    windows=[
        [(0.92, 1.14), (0.46, 1.59), (0.24, 1.67), (-0.34, 1.695), (-0.34, 1.155)],
        [(-0.44, 1.155), (-0.44, 1.695), (-1.02, 1.675), (-1.12, 1.18)],
    ],
    screen=(1.2, 1.74, 0.085),
    back=(1.25, 1.68, 0.16),
    doors=[
        [(1.0, 1.1), (1.02, 0.8), (0.95, 0.5), (0.8, 0.46), (-0.31, 0.46), (-0.385, 0.54), (-0.39, 1.13)],
        [(-0.39, 0.54), (-0.41, 0.46), (-1.08, 0.46), (-1.17, 0.54), (-1.19, 1.15)],
    ],
    frames=[
        [(-0.39, 1.722), (0.24, 1.7), (0.49, 1.62), (1.0, 1.12)],
        [(-1.19, 1.17), (-1.06, 1.705), (-0.39, 1.722)],
    ],
    handles=[(-0.2, 1.0), (-1.04, 1.01)],
)
SPECS = dict(sedan=SEDAN, suv=SUV, pickup=PICKUP)

COLUMNS = [-1, -0.88, -0.6, -0.3, 0, 0.3, 0.6, 0.88, 1]


def shell(stations, section, front, rear, probe=(0.6, 0.6)):
    """A closed skin: rounded sides lofted along the car, with a bowed cap at each end.

    `section(foot, head)` gives the right-hand side from bottom to top as (x, y), and the rise of the
    middle of its top edge; it is told how far ahead its foot and its head are, because the ends
    lean. `probe` says at which heights to measure that. Returns vertices and quads.
    """
    verts, index, faces = [], {}, []

    def vert(key, x, y, f):
        if key not in index:
            index[key] = len(verts)
            verts.append((x, y, -f))
        return index[key]

    count = len(stations)

    def point(s, x, y):
        """s runs from tail to nose; the ends follow the bow of the bumpers."""
        a, b = rear(x, y), front(x, y)
        return a + (b - a) * s

    def cut(s):
        return section(*(point(s, 0.5, y) for y in probe))

    rows = len(cut(0.5)[0])
    for i, s in enumerate(stations):
        side, crown = cut(s)
        for sign in (-1, 1):
            for r, (x, y) in enumerate(side):
                vert((i, "side", sign, r), sign * x, y, point(s, x, y))
        for name, r in (("bottom", 0), ("top", rows - 1)):
            x, y = side[r]
            for c, u in enumerate(COLUMNS[1:-1], 1):
                lift = crown * (1 - abs(u) ** 2.2) if name == "top" else 0
                vert((i, name, c), u * x, y + lift, point(s, u * x, y + lift))

    last = len(COLUMNS) - 1

    def ring(i, name, c):
        if c == 0:
            return index[(i, "side", -1, 0 if name == "bottom" else rows - 1)]
        if c == last:
            return index[(i, "side", 1, 0 if name == "bottom" else rows - 1)]
        return index[(i, name, c)]

    for i in range(count - 1):
        for r in range(rows - 1):
            for sign in (-1, 1):
                quad = [index[(i, "side", sign, r)], index[(i + 1, "side", sign, r)], index[(i + 1, "side", sign, r + 1)], index[(i, "side", sign, r + 1)]]
                faces.append(quad if sign < 0 else quad[::-1])
        for c in range(last):
            for name in ("bottom", "top"):
                quad = [ring(i, name, c), ring(i, name, c + 1), ring(i + 1, name, c + 1), ring(i + 1, name, c)]
                faces.append(quad if name == "top" else quad[::-1])
    for i in (0, count - 1):
        side, crown = cut(stations[i])

        def cap(r, c):
            if r == 0:
                return ring(i, "bottom", c)
            if r == rows - 1:
                return ring(i, "top", c)
            if c in (0, last):
                return index[(i, "side", -1 if c == 0 else 1, r)]
            x, y = side[r]
            u = COLUMNS[c]
            lift = crown * (1 - abs(u) ** 2.2) * (y - side[0][1]) / (side[-1][1] - side[0][1])
            return vert((i, "cap", r, c), u * x, y + lift, point(stations[i], u * x, y + lift))

        for r in range(rows - 1):
            for c in range(last):
                quad = [cap(r, c), cap(r, c + 1), cap(r + 1, c + 1), cap(r + 1, c)]
                faces.append(quad if i == 0 else quad[::-1])
    return verts, faces


def mesh_object(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    made = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(made)
    return made


def apply(target, kind, **settings):
    if settings.get("levels") == 0:
        return
    modifier = target.modifiers.new(kind, kind)
    for key, value in settings.items():
        setattr(modifier, key, value)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def recalc(target):
    bm = bmesh.new()
    bm.from_mesh(target.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(target.data)
    bm.free()


def body_of(spec, level):
    """Everything below the windows."""

    def section(f, _):
        low, belt, top, wide = (spec[k](f) for k in ("low", "belt", "top", "wide"))
        tall = belt - low
        side = [
            (0.80 * wide, low),
            (0.925 * wide, low + 0.025),
            (0.955 * wide, low + 0.09),
            (0.975 * wide, low + 0.3 * tall),
            (0.995 * wide, low + 0.52 * tall),
            (1.0 * wide, low + 0.72 * tall),
            (0.99 * wide, belt - 0.085),
            (0.972 * wide, belt - 0.03),
            (0.925 * wide, belt + 0.004),
            (0.82 * wide, belt + (top - belt) * 0.42),
        ]
        return side, (top - belt) * 0.58

    stations = [0, 0.012, 0.035, 0.08, 0.14, 0.2, 0.27, 0.34, 0.42, 0.5, 0.58, 0.66, 0.73, 0.8, 0.86, 0.92, 0.965, 0.988, 1]
    verts, faces = shell(stations, section, spec["front"], spec["rear"])
    body = mesh_object("body", verts, faces)
    recalc(body)
    apply(body, "SUBSURF", levels=level, render_levels=level)
    return body


def cabin_of(spec, level):
    """Pillars, roof, and glass as one skin; which is which is decided by place afterwards."""
    c = spec["cabin"]

    def front(x, y):
        return c["front"](y) - 0.16 * abs(x / 0.75) ** 2.4

    def rear(x, y):
        return c["rear"](y) + 0.12 * abs(x / 0.75) ** 2.6

    def section(f, over):
        foot = spec["belt"](f) - 0.03
        roof = c["roof"](over)
        waist = spec["wide"](f) / 0.92
        a, b = c["foot"] * waist, c["head"] * waist
        tall = roof - foot
        side = [
            (a, foot),
            (a - 0.012, foot + 0.12 * tall),
            (a + (b - a) * 0.42, foot + 0.45 * tall),
            (a + (b - a) * 0.78, foot + 0.76 * tall),
            (b + 0.012, foot + 0.9 * tall),
            (b - 0.05, foot + 0.972 * tall),
            (b - 0.13, roof - 0.004),
        ]
        return side, 0.022

    stations = [0, 0.03, 0.09, 0.2, 0.32, 0.45, 0.58, 0.7, 0.82, 0.92, 0.97, 1]
    top = c["roof"](0)
    verts, faces = shell(stations, section, front, rear, (spec["belt"](0), top - 0.06))
    cabin = mesh_object("cabin", verts, faces)
    recalc(cabin)
    apply(cabin, "SUBSURF", levels=level, render_levels=level)
    return cabin


def inside(polygon, u, v):
    odd = False
    for (ax, ay), (bx, by) in zip(polygon, polygon[1:] + polygon[:1]):
        if (ay > v) != (by > v) and u < (bx - ax) * (v - ay) / (by - ay) + ax:
            odd = not odd
    return odd


def shrink(polygon, by):
    """The same convex outline, `by` metres smaller on every side."""
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(polygon, polygon[1:] + polygon[:1]))
    turn = 1 if area > 0 else -1
    lines = []
    for a, b in zip(polygon, polygon[1:] + polygon[:1]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        run = math.hypot(dx, dy)
        nx, ny = -dy / run * turn, dx / run * turn
        lines.append((nx, ny, nx * a[0] + ny * a[1] + by))
    result = []
    for (a, b, c), (d, e, f) in zip(lines[-1:] + lines[:-1], lines):
        det = a * e - b * d
        result.append(((c * e - b * f) / det, (a * f - c * d) / det))
    return result


PAINT, GLASS, TRIM = 0, 1, 2


def cut_windows(spec, cabin):
    """Cuts the outline of every window into the skin and sorts its faces."""
    bm = bmesh.new()
    bm.from_mesh(cabin.data)
    sides = [(outline, shrink(outline, 0.016)) for outline in spec["windows"]]
    low, high, post = spec["screen"]
    behind, over, column = spec["back"]
    head, foot = spec["cabin"]["head"], spec["cabin"]["foot"]

    def split(faces, point, normal):
        faces = [f for f in faces if f.is_valid]
        geometry = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geometry, dist=1e-5, plane_co=point, plane_no=normal)

    for sign in (-1, 1):
        for pair in sides:
            for outline in pair:
                f0, f1 = min(p[0] for p in outline) - 0.1, max(p[0] for p in outline) + 0.1
                for a, b in zip(outline, outline[1:] + outline[:1]):
                    near = [f for f in bm.faces if sign * f.calc_center_median().x > 0.45 and f0 < -f.calc_center_median().z < f1 and abs(f.normal.x) > 0.5]
                    split(near, (0, a[1], -a[0]), (0, b[0] - a[0], b[1] - a[1]))

    # Front and rear screens: a band of heights between two leaning posts.
    def edge(y, gap):
        bottom, top = spec["belt"](0) - 0.03, spec["cabin"]["roof"](0)
        t = (y - bottom) / (top - bottom)
        return foot + (head - foot) * t - gap

    for ahead, (y0, y1, gap) in ((True, (low, high, post)), (False, (behind, over, column))):
        for inset in (0, 0.018):
            pick = lambda f: (f.normal.z < -0.25 if ahead else f.normal.z > 0.25)
            for y in (y0 + inset, y1 - inset):
                split([f for f in bm.faces if pick(f)], (0, y, 0), (0, 1, 0))
            for sign in (-1, 1):
                a, b = edge(y0, gap + inset), edge(y1, gap + inset)
                split([f for f in bm.faces if pick(f)], (sign * a, y0, 0), (y1 - y0, sign * (a - b), 0) if sign > 0 else (y1 - y0, sign * (a - b), 0))

    for face in bm.faces:
        centre = face.calc_center_median()
        x, y, f = centre.x, centre.y, -centre.z
        face.material_index = PAINT
        if abs(face.normal.x) > 0.5:
            for outer, inner in sides:
                if inside(inner, f, y):
                    face.material_index = GLASS
                elif inside(outer, f, y):
                    face.material_index = TRIM
        for ahead, (y0, y1, gap) in ((True, (low, high, post)), (False, (behind, over, column))):
            if (face.normal.z < -0.25) if ahead else (face.normal.z > 0.25):
                if y0 < y < y1 and abs(x) < edge(y, gap):
                    clear = y0 + 0.018 < y < y1 - 0.018 and abs(x) < edge(y, gap + 0.018)
                    face.material_index = GLASS if clear else TRIM
    # Whatever is left between two side windows is a dark post, as on most cars.
    first, second = spec["windows"][0], spec["windows"][1]
    for face in bm.faces:
        centre = face.calc_center_median()
        y, f = centre.y, -centre.z
        if abs(face.normal.x) > 0.5 and second[0][0] <= f <= first[-1][0] and first[-1][1] < y < 1.34 + (spec["cabin"]["roof"](0) - 1.44) and face.material_index == PAINT:
            face.material_index = TRIM
    bm.to_mesh(cabin.data)
    bm.free()


def wheel_arches(spec, body, coarse):
    """Room for the wheels, dark inside."""
    radius = spec["radius"] + 0.062
    axle = spec.get("axle", AXLE)
    for f in (axle, -axle):
        for sign in (-1, 1):
            bpy.ops.mesh.primitive_cylinder_add(vertices=20 if coarse else 40, radius=radius, depth=0.5, location=(sign * 0.86, spec["radius"], -f), rotation=(0, math.pi / 2, 0))
            tool = bpy.context.object
            apply(body, "BOOLEAN", object=tool, operation="DIFFERENCE", solver="EXACT")
            bpy.data.objects.remove(tool)
    for polygon in body.data.polygons:
        c, n = polygon.center, polygon.normal
        for f in (axle, -axle):
            away = math.hypot(c.y - spec["radius"], -c.z - f)
            if away < radius * 1.02 and abs(c.x) < 0.98:
                outward = abs(n.x) > 0.7 and abs(c.x) > 0.7
                if not outward:
                    polygon.material_index = TRIM


class Skin:
    """The finished surface, to lay lines, lamps, and handles on."""

    def __init__(self, *objects):
        verts, faces = [], []
        for item in objects:
            base = len(verts)
            verts += [v.co.copy() for v in item.data.vertices]
            faces += [[i + base for i in p.vertices] for p in item.data.polygons]
        self.tree = BVHTree.FromPolygons(verts, faces)

    def side(self, sign, f, y):
        hit, normal, _, _ = self.tree.ray_cast(Vector((sign * 2, y, -f)), Vector((-sign, 0, 0)))
        return (hit, normal if normal.x * sign > 0 else -normal) if hit else None

    def along(self, origin, direction):
        hit, normal, _, _ = self.tree.ray_cast(Vector(origin), Vector(direction).normalized())
        if not hit:
            return None
        return hit, normal if normal.dot(Vector(direction)) < 0 else -normal


class Parts:
    """Loose faces by part."""

    def __init__(self, coarse=False):
        self.parts, self.coarse = {}, coarse

    def add(self, part, verts, faces):
        have, polygons = self.parts.setdefault(part, ([], []))
        base = len(have)
        have += [tuple(v) for v in verts]
        polygons += [[i + base for i in f] for f in faces]

    def strip(self, part, points, width, lift):
        """A thin band along (place, normal) pairs."""
        verts, faces = [], []
        for i, (p, n) in enumerate(points):
            ahead = points[min(i + 1, len(points) - 1)][0] - points[max(i - 1, 0)][0]
            across = ahead.cross(n).normalized() * width / 2
            verts += [p + n * lift - across, p + n * lift + across]
            if i:
                faces.append([2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i])
        self.add(part, verts, faces)

    def patch(self, part, project, outline, lift, steps=(10, 6), base=0.002):
        """Lays an outline of four corners on the skin, with an edge that goes back to it."""
        nu, nv = steps
        # A coarse skin has long flat faces that would cut through a coarse patch.
        if self.coarse:
            nu, nv, base = nu * 2, nv * 2, base + 0.01
        (ax, ay), (bx, by), (cx, cy), (dx, dy) = outline
        grid = []
        for j in range(nv + 1):
            v = j / nv
            for i in range(nu + 1):
                u = i / nu
                x = (1 - v) * ((1 - u) * ax + u * bx) + v * ((1 - u) * dx + u * cx)
                y = (1 - v) * ((1 - u) * ay + u * by) + v * ((1 - u) * dy + u * cy)
                hit = project(x, y)
                if hit is None:
                    return
                place, normal = hit
                edge = min(u, 1 - u) * nu / 1.5, min(v, 1 - v) * nv / 1.2
                swell = min(1, edge[0]) * min(1, edge[1])
                if (i, j) == (nu // 2, nv // 2):
                    outward = normal
                grid.append(place + normal * (base + lift * swell ** 0.5))
        # Seen from outside, whichever way the outline runs.
        middle = (nv // 2) * (nu + 1) + nu // 2
        turned = (grid[middle + 1] - grid[middle]).cross(grid[middle + nu + 1] - grid[middle]).dot(outward) < 0
        faces = [[j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i] for j in range(nv) for i in range(nu)]
        if turned:
            faces = [f[::-1] for f in faces]
        self.add(part, grid, faces)

    def box(self, part, middle, size, turn=0.0, rounding=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if rounding:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=rounding, segments=3, affect="EDGES", profile=0.5)
        c, s = math.cos(turn), math.sin(turn)
        for v in bm.verts:
            x, y, z = v.co
            v.co = Vector((middle[0] + x * c + z * s, middle[1] + y, middle[2] - x * s + z * c))
        bm.verts.index_update()
        self.add(part, [v.co for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])
        bm.free()


def dress(spec, skin, coarse):
    """Lamps, grille, door lines, handles, mirrors, plates."""
    parts = Parts(coarse)
    tall = spec["radius"] > 0.35
    up = 0.13 if tall else 0.0
    fine = (4, 2) if coarse else (12, 6)

    for sign in (-1, 1):
        # Wrapped lamps are laid on from the corner of the car, not from straight ahead.
        def corner(ahead):
            way = Vector((-sign * 0.45, 0, 1 if ahead else -1)).normalized()
            across = Vector((-way.z, 0, way.x)) * (1 if ahead else -1) * -sign

            def project(u, y):
                base = Vector((sign * 0.62, y, (-1 if ahead else 1) * spec.get("reach", 2.1))) + across * (u * -1)
                return skin.along(base - way * 1.5, way)

            return project

        lamp = [(-0.22, 0.60 + up), (0.24, 0.655 + up), (0.25, 0.70 + up), (-0.2, 0.685 + up)]
        parts.patch("trim", corner(True), [(-0.245, 0.588 + up), (0.262, 0.642 + up), (0.272, 0.714 + up), (-0.225, 0.698 + up)], 0.003, fine)
        parts.patch("white", corner(True), lamp, 0.01, fine, 0.0065)
        parts.patch("amber", corner(True), [(0.13, 0.6 + up), (0.235, 0.612 + up), (0.24, 0.634 + up), (0.13, 0.624 + up)], 0.006, (4, 2), 0.013)
        tail = [(-0.2, 0.80 + up * 1.2), (0.24, 0.80 + up * 1.2), (0.25, 0.90 + up * 1.2), (-0.17, 0.885 + up * 1.2)]
        parts.patch("red", corner(False), tail, 0.012, fine)
        parts.patch("amber", corner(False), [(-0.16, 0.768 + up * 1.2), (0.12, 0.768 + up * 1.2), (0.13, 0.79 + up * 1.2), (-0.16, 0.79 + up * 1.2)], 0.008, (4, 2))

        def side(u, y):
            return skin.side(sign, u, y)

        # Side markers, sills, and the edge of the arches.
        if not coarse:
            for outline in spec["doors"]:
                line = []
                for a, b in zip(outline, outline[1:]):
                    steps = max(2, int(math.dist(a, b) / 0.05))
                    for k in range(steps + (b == outline[-1])):
                        t = k / steps
                        hit = side(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
                        if hit:
                            line.append(hit)
                parts.strip("line", line, 0.007, 0.0012)
            for f in spec["handles"]:
                hit = side(*f)
                if not hit:
                    continue
                place, normal = hit
                parts.box("paint", place + normal * 0.022, (0.02, 0.028, 0.17), 0, 0.008)
                parts.patch("line", side, [(f[0] - 0.06, f[1] - 0.026), (f[0] + 0.06, f[1] - 0.026), (f[0] + 0.06, f[1] + 0.02), (f[0] - 0.06, f[1] + 0.02)], 0.0005, (3, 2))
        # Mirrors on a short foot.
        foot = spec["windows"][0][0]
        height = foot[1] + 0.055
        parts.box("paint", (sign * 0.985, height, -(foot[0] - 0.16)), (0.2, 0.125, 0.11), sign * -0.12, 0.04)
        parts.box("trim", (sign * 0.985, height, -(foot[0] - 0.222)), (0.165, 0.092, 0.012), sign * -0.12, 0.004)
        parts.box("trim", (sign * 0.875, height - 0.05, -(foot[0] - 0.13)), (0.12, 0.03, 0.06), 0, 0.01)

    def front(x, y):
        return skin.along((x, y, -4), (0, 0, 1))

    def rear(x, y):
        return skin.along((x, y, 4), (0, 0, -1))

    wide = 0.4 if tall else 0.36
    grille = [(-wide, 0.545 + up), (wide, 0.545 + up), (wide + 0.03, 0.655 + up * 1.15), (-wide - 0.03, 0.655 + up * 1.15)]
    parts.patch("trim", front, grille, 0.002, (16, 6) if not coarse else (4, 2))
    if not coarse:
        for k in range(5 if tall else 4):
            y = 0.562 + up + k * (0.028 if tall else 0.026)
            line = [front(-wide - 0.005 + (2 * wide + 0.01) * i / 16, y) for i in range(17)]
            parts.strip("metal", [p for p in line if p], 0.006, 0.006)
    mouth = [(-0.5, 0.31 + up), (0.5, 0.31 + up), (0.56, 0.42 + up), (-0.56, 0.42 + up)]
    parts.patch("trim", front, mouth, 0.002, (16, 4) if not coarse else (4, 2))
    # Dark lower edge of the rear bumper, and plates without writing.
    parts.patch("trim", rear, [(-0.62, 0.3 + up), (0.62, 0.3 + up), (0.66, 0.41 + up), (-0.66, 0.41 + up)], 0.002, (12, 4) if not coarse else (4, 2))
    plate = 0.62 + up * 1.4
    parts.patch("plate", rear, [(-0.155, plate), (0.155, plate), (0.155, plate + 0.15), (-0.155, plate + 0.15)], 0.006, (4, 3))
    if not coarse:
        for y in ((0.755 + up * 1.3),):
            line = [rear(-0.6 + 1.2 * i / 20, y) for i in range(21)]
            parts.strip("line", [p for p in line if p], 0.006, 0.0012)
        # Bonnet and boot lines, seen from above.
        for sign in (-1, 1):
            line = []
            for i in range(16):
                start, end = spec.get("bonnet", (1.0, 2.05))
                f = start + (end - start) * i / 15
                hit = skin.along((sign * (0.7 - 0.05 * i / 15), 3, -f), (0, -1, 0))
                if hit:
                    line.append(hit)
            parts.strip("line", line, 0.006, 0.0012)
        for sign in (-1, 1):
            # Wipers.
            low_end, high_end = spec.get("wipers", (1.12, 1.0) if tall else (1.0, 0.9))
            a = skin.along((sign * 0.05 + 0.1, 3, -low_end), (0, -1, 0))
            b = skin.along((sign * 0.05 + 0.62 if sign > 0 else -0.5, 3, -high_end), (0, -1, 0))
            if a and b:
                parts.strip("line", [(a[0], a[1]), ((a[0] + b[0]) / 2 + Vector((0, 0.01, 0)), a[1]), b], 0.012, 0.012)
    # Under the floor.
    low = spec["low"](0)
    parts.box("trim", (0, low + 0.04, 0), (1.25, 0.1, 2 * spec.get("reach", 2.05)))
    return parts


TUB = dict(half=0.735, behind=-1.3, ahead=0.8)


def hollow(spec, body, cabin, parts):
    """Opens the body under the windows, and lines the roof and pillars from inside."""
    floor, top = spec["low"](0) + 0.1, spec["cabin"]["roof"](0)
    half, behind, ahead = (spec.get("tub", TUB)[k] for k in ("half", "behind", "ahead"))
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, (floor + top) / 2, -(ahead + behind) / 2))
    tool = bpy.context.object
    tool.scale = (2 * half, top - floor, ahead - behind)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    apply(body, "BOOLEAN", object=tool, operation="DIFFERENCE", solver="EXACT")
    bpy.data.objects.remove(tool)
    for polygon in body.data.polygons:
        c, n = polygon.center, polygon.normal
        f = -c.z
        within = abs(c.x) < half + 0.002 and behind - 0.002 < f < ahead + 0.002 and c.y > floor - 0.002
        wall = abs(abs(c.x) - half) < 0.002 or abs(f - behind) < 0.002 or abs(f - ahead) < 0.002 or abs(c.y - floor) < 0.002
        if within and wall:
            polygon.material_index = NAMES.index("lining")
        elif n.y > 0.4 and c.y > spec["belt"](f) - 0.02:
            # The sill and the shelf behind the seats, as far as the windows stand on them.
            foot = spec["cabin"]["foot"] * spec["wide"](f) / 0.92 - 0.012
            bow = abs(c.x / 0.75)
            if abs(c.x) < foot and spec["cabin"]["rear"](c.y) + 0.12 * bow**2.6 < f < spec["cabin"]["front"](c.y) - 0.16 * bow**2.4:
                polygon.material_index = TRIM
    bm = bmesh.new()
    bm.from_mesh(cabin.data)
    # The skin was closed below, where the seats are now.
    under = [f for f in bm.faces if f.normal.y < -0.5]
    bmesh.ops.delete(bm, geom=under, context="FACES")
    bm.normal_update()
    verts, faces = [], []
    for face in bm.faces:
        if face.material_index == GLASS:
            continue
        base = len(verts)
        verts += [v.co - v.normal * 0.014 for v in face.verts]
        faces.append(list(range(base, len(verts)))[::-1])
    bm.to_mesh(cabin.data)
    bm.free()
    parts.add("lining", verts, faces)


def furnish(spec, parts):
    """Seats, dashboard, screens, and what is between the seats. The steering wheel turns, so it is apart."""
    tall = spec["radius"] > 0.35
    hip = spec.get("hip", 0.62 if tall else 0.42)
    belt = spec["belt"](0.8)

    def soft(part, middle, size, lean=0.0, rounding=0.03):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=rounding, segments=2, affect="EDGES", profile=0.5)
        c, s = math.cos(lean), math.sin(lean)
        for v in bm.verts:
            x, y, z = v.co
            v.co = Vector((middle[0] + x, middle[1] + y * c - z * s, middle[2] + y * s + z * c))
        bm.verts.index_update()
        parts.add(part, [v.co for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])
        bm.free()

    for x in (-0.4, 0.4):
        soft("cloth", (x, hip - 0.13, -0.11), (0.5, 0.16, 0.52), -0.08, 0.05)
        soft("cloth", (x, hip + 0.2, 0.275), (0.48, 0.6, 0.12), 0.2, 0.045)
        soft("lining", (x, hip + 0.2, 0.318), (0.4, 0.54, 0.09), 0.2, 0.03)
        soft("cloth", (x, hip + 0.6, 0.375), (0.25, 0.17, 0.09), 0.14, 0.035)
    soft("cloth", (0, hip - 0.11, 0.82), (1.34, 0.16, 0.5), -0.06, 0.05)
    soft("cloth", (0, hip + 0.19, 1.16), (1.34, 0.56, 0.13), 0.26, 0.045)
    for x in (-0.4, 0.4):
        soft("cloth", (x, hip + 0.5, 1.23), (0.24, 0.13, 0.08), 0.2, 0.03)
    # Dashboard: a top that reaches the screen, a face below it, and a hood over the dials.
    soft("trim", (0, belt - 0.02, -0.83), (1.45, 0.1, 0.42), 0.06, 0.035)
    soft("lining", (0, belt - 0.3, -0.74), (1.42, 0.52, 0.2), 0.06, 0.04)
    soft("trim", (-0.4, belt + 0.045, -0.7), (0.36, 0.07, 0.17), 0.1, 0.03)
    soft("screen", (-0.4, belt - 0.03, -0.628), (0.28, 0.085, 0.012), 0.22, 0.004)
    soft("trim", (0.03, belt - 0.0, -0.645), (0.27, 0.17, 0.022), 0.12, 0.008)
    soft("screen", (0.03, belt + 0.0, -0.633), (0.25, 0.15, 0.006), 0.12, 0.002)
    soft("trim", (0, hip - 0.04, -0.25), (0.2, 0.26, 0.95), 0, 0.03)
    soft("metal", (0, hip + 0.06, -0.42), (0.035, 0.11, 0.035), -0.2, 0.012)
    soft("trim", (0, hip + 0.02, 0.04), (0.19, 0.1, 0.32), 0, 0.03)
    # Driver's mirror inside.
    screen = spec["cabin"]["front"](spec["screen"][1] - 0.09) - 0.05
    soft("trim", (0, spec["screen"][1] - 0.09, -screen + 0.05), (0.23, 0.065, 0.03), 0, 0.012)


def steering(name):
    """A rim with three spokes. It turns about y, and its driver sits towards +z."""
    parts = Parts()
    verts, faces = [], []
    around, across = 36, 8
    for i in range(around):
        a = 2 * math.pi * i / around
        for j in range(across):
            b = 2 * math.pi * j / across
            r = 0.178 + 0.0145 * math.cos(b)
            verts.append((r * math.sin(a), 0.0145 * math.sin(b), r * math.cos(a)))
            faces.append([i * across + j, i * across + (j + 1) % across, ((i + 1) % around) * across + (j + 1) % across, ((i + 1) % around) * across + j])
    parts.add("trim", verts, faces)
    parts.box("line", (0, -0.018, 0.0), (0.13, 0.045, 0.11), 0, 0.02)
    for x, z, wide, long in ((-0.115, 0.0, 0.12, 0.035), (0.115, 0.0, 0.12, 0.035), (0, 0.11, 0.05, 0.12)):
        parts.box("metal", (x, -0.02, z), (wide, 0.014, long), 0, 0.004)
    parts.box("trim", (0, -0.15, 0), (0.06, 0.24, 0.06), 0, 0.015)
    pieces = []
    for part, (points, polygons) in parts.parts.items():
        item = mesh_object(part, points, polygons)
        for material in NAMES:
            item.data.materials.append(bpy.data.materials[material])
        for polygon in item.data.polygons:
            polygon.material_index = NAMES.index(part)
        recalc(item)
        smooth(item, 34)
        pieces.append(item)
    bpy.ops.object.select_all(action="DESELECT")
    for item in pieces:
        item.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    pieces[0].name = name
    return pieces[0]


def smooth(target, degrees):
    for polygon in target.data.polygons:
        polygon.use_smooth = True
    target.data.set_sharp_from_angle(angle=math.radians(degrees))


NAMES = ["paint", "glass", "trim", "white", "red", "amber", "line", "metal", "plate", "cloth", "lining", "screen", "floor", "pole", "band", "lamp"]


def build(name, spec, coarse):
    level = 1 if coarse else 2
    body, cabin = body_of(spec, level), cabin_of(spec, 0 if coarse else 1)
    for item in (body, cabin):
        for material in NAMES:
            item.data.materials.append(bpy.data.materials.get(material) or bpy.data.materials.new(material))
    apply(body, "DECIMATE", ratio=0.16 if coarse else 0.22)
    cut_windows(spec, cabin)
    wheel_arches(spec, body, coarse)
    if "bed" in spec:
        load_bed(spec, body)
    skin = Skin(body, cabin)
    parts = dress(spec, skin, coarse)
    if not coarse:
        hollow(spec, body, cabin, parts)
        arm_rests(spec, parts)
    body = join(name, [body, cabin], parts)
    if not coarse:
        hang_doors(spec, body)
        seats = Parts()
        furnish(spec, seats)
        body = join(name, [body], seats)
    return body


def join(name, pieces, parts):
    for part, (verts, faces) in parts.parts.items():
        item = mesh_object(part, verts, faces)
        for material in NAMES:
            item.data.materials.append(bpy.data.materials[material])
        for polygon in item.data.polygons:
            polygon.material_index = NAMES.index(part)
        pieces.append(item)
    for item in pieces:
        smooth(item, 34)
    bpy.ops.object.select_all(action="DESELECT")
    for item in pieces:
        item.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    pieces[0].name = name
    pieces[0].data.name = name
    return pieces[0]


def load_bed(spec, body):
    """Room for a load behind the cabin."""
    bed = spec["bed"]
    half, floor, behind, ahead = bed["half"], bed["floor"], bed["behind"], bed["ahead"]
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, floor + 0.5, -(ahead + behind) / 2))
    tool = bpy.context.object
    tool.scale = (2 * half, 1, ahead - behind)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    apply(body, "BOOLEAN", object=tool, operation="DIFFERENCE", solver="EXACT")
    bpy.data.objects.remove(tool)
    for polygon in body.data.polygons:
        c, n = polygon.center, polygon.normal
        f = -c.z
        if abs(c.x) < half + 0.002 and behind - 0.002 < f < ahead + 0.002 and c.y > floor - 0.002 and (abs(n.y) < 0.6 or c.y < floor + 0.01):
            polygon.material_index = TRIM


def arm_rests(spec, parts):
    """They hang on the doors and swing with them."""
    hip = spec.get("hip", 0.62 if spec["radius"] > 0.35 else 0.42)
    half = spec.get("tub", TUB)["half"]
    for sign in (-1, 1):
        parts.box("trim", (sign * (half - 0.035), hip + 0.12, -0.15), (0.07, 0.06, 0.62), 0, 0.02)
        parts.box("trim", (sign * (half - 0.035), hip + 0.12, 0.72), (0.07, 0.06, 0.42), 0, 0.02)


DOORS = ["fl", "fr", "rl", "rr"]


def hang_doors(spec, car):
    """Cuts the doors out of the finished shell. Each face learns which door it belongs to, if any."""
    inner = spec.get("tub", TUB)["half"]
    outlines = [lower + upper for lower, upper in zip(spec["doors"], spec["frames"])]
    bm = bmesh.new()
    bm.from_mesh(car.data)
    layer = bm.faces.layers.int.new("door")
    line = NAMES.index("line")

    def wide(y):
        return 0.66 if y < spec["belt"](0) else 0.5

    for outline in outlines:
        f0, f1 = min(p[0] for p in outline), max(p[0] for p in outline)
        for a, b in zip(outline, outline[1:] + outline[:1]):
            if math.dist(a, b) < 1e-6:
                continue
            near = []
            for face in bm.faces:
                ys = [v.co.y for v in face.verts]
                fs = [-v.co.z for v in face.verts]
                c = face.calc_center_median()
                if abs(c.x) > wide(c.y) and max(fs) > min(a[0], b[0]) - 0.02 and min(fs) < max(a[0], b[0]) + 0.02 and max(ys) > min(a[1], b[1]) - 0.02 and min(ys) < max(a[1], b[1]) + 0.02:
                    near.append(face)
            geometry = near + list({e for f in near for e in f.edges}) + list({v for f in near for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geometry, dist=1e-5, plane_co=(0, a[1], -a[0]), plane_no=(0, b[0] - a[0], b[1] - a[1]))
    for face in bm.faces:
        c = face.calc_center_median()
        if abs(c.x) <= wide(c.y):
            continue
        for k, outline in enumerate(outlines):
            mirror = k == 0 and abs(c.x) > 0.83 and c.y > spec["windows"][0][0][1] - 0.03 and 0.5 < -c.z < 0.86
            if (inside(outline, -c.z, c.y) or mirror) and face.material_index != line:
                face[layer] = 1 + 2 * k + (1 if c.x > 0 else 0)
    for k in range(1, 5):
        bmesh.ops.split(bm, geom=[f for f in bm.faces if f[layer] == k])
    # The gap between skin and lining is closed with a rim, on the door and on the car.
    bm.faces.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm)
    belt = spec["belt"](0) - 0.03
    for k, outline in enumerate(outlines):
        for sign in (-1, 1):
            points = []
            for a, b in zip(outline, outline[1:] + outline[:1]):
                steps = max(1, int(math.dist(a, b) / 0.3))
                points += [(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps) for i in range(steps)]
            rim = []
            for f, y in points:
                hit = tree.ray_cast(Vector((sign * 2, y, -f)), Vector((-sign, 0, 0)))[0]
                if hit is None:
                    hit = Vector((sign * 0.9, y, -f))
                depth = inner if y < belt else abs(hit.x) - 0.03
                rim.append((bm.verts.new((hit.x - sign * 0.004, y, -f)), bm.verts.new((sign * depth, y, -f))))
            for one, two in zip(rim, rim[1:] + rim[:1]):
                for flip in (False, True):
                    corners = [one[0], two[0], two[1], one[1]]
                    if flip:
                        corners = [bm.verts.new(v.co) for v in reversed(corners)]
                    face = bm.faces.new(corners)
                    face.material_index = TRIM
                    face.normal_update()
                    middle = face.calc_center_median()
                    centre = Vector((middle.x, sum(p[1] for p in outline) / len(outline), -sum(p[0] for p in outline) / len(outline)))
                    if face.normal.dot(middle - centre) > 0:
                        face[layer] = 1 + 2 * k + (1 if sign > 0 else 0)
    bm.to_mesh(car.data)
    bm.free()


def wheel(name, radius, spokes, coarse):
    """A tyre with rounded shoulders on an alloy rim. The axle is x, and +x looks outward."""
    around = 20 if coarse else 40
    half = 0.105
    rim = radius * 0.69
    parts = Parts()

    def lathe(part, profile, closed=False):
        verts, faces = [], []
        for x, r in profile:
            for i in range(around):
                a = 2 * math.pi * i / around
                verts.append((x, r * math.cos(a), r * math.sin(a)))
        rows = len(profile)
        for j in range(rows if closed else rows - 1):
            for i in range(around):
                k, n = (i + 1) % around, (j + 1) % rows
                faces.append([j * around + i, j * around + k, n * around + k, n * around + i])
        parts.add(part, verts, faces)

    if coarse:
        lathe("trim", [(-half, rim), (-half, radius * 0.95), (0, radius), (half, radius * 0.95), (half, rim)])
        lathe("metal", [(half, rim), (half - 0.012, rim * 0.92), (half - 0.05, rim * 0.9)])
    else:
        lathe("trim", [(-half + 0.01, rim), (-half, radius * 0.86), (-half + 0.012, radius * 0.965), (-half + 0.03, radius), (-0.032, radius), (-0.03, radius - 0.008), (-0.022, radius - 0.008), (-0.02, radius), (0.02, radius), (0.022, radius - 0.008), (0.03, radius - 0.008), (0.032, radius), (half - 0.03, radius), (half - 0.012, radius * 0.965), (half + 0.003, radius * 0.86), (half - 0.004, rim * 1.03), (half - 0.006, rim)])
        lathe("metal", [(half - 0.006, rim * 1.02), (half + 0.003, rim), (half + 0.001, rim * 0.95), (half - 0.02, rim * 0.92), (-half + 0.03, rim * 0.9)])
    # The brake behind the spokes closes the view through the wheel.
    lathe("line", [(half - 0.085, rim * 0.93), (half - 0.085, 0.001)])
    if not coarse:
        lathe("plate", [(half - 0.07, rim * 0.66), (half - 0.07, 0.06)])
    lathe("metal", [(half - 0.05, rim * 0.27), (half - 0.012, rim * 0.25), (half - 0.006, rim * 0.18), (half - 0.006, 0.001)])
    for i in range(spokes):
        for side in (0,) if coarse else (-1, 1):
            middle = 2 * math.pi * i / spokes
            root, tip = middle + side * 0.17, middle + side * 0.13 * (5 / spokes) ** 0.5
            verts = []
            for r, a, wide, x in ((rim * 0.16, root, 0.016, half - 0.012), (rim * 0.55, (root + tip) / 2, 0.0135, half - 0.02), (rim * 0.95, tip, 0.017, half - 0.008)):
                wide *= 2.1 if coarse else 1
                for across, back in ((-wide, 0.0), (-wide * 0.6, 0.006), (wide * 0.6, 0.006), (wide, 0.0), (wide, -0.026), (-wide, -0.026)):
                    verts.append((x + back, r * math.cos(a) - across * math.sin(a), r * math.sin(a) + across * math.cos(a)))
            faces = [[6 * j + k, 6 * j + (k + 1) % 6, 6 * j + 6 + (k + 1) % 6, 6 * j + 6 + k] for j in range(2) for k in range(6 if not coarse else 5) if k != 4]
            parts.add("metal", verts, faces)
    pieces = []
    for part, (verts, faces) in parts.parts.items():
        item = mesh_object(part, verts, faces)
        for material in NAMES:
            item.data.materials.append(bpy.data.materials.get(material) or bpy.data.materials.new(material))
        for polygon in item.data.polygons:
            polygon.material_index = NAMES.index(part)
        # Open shells: turn every face away from the axle or outward along it.
        bm = bmesh.new()
        bm.from_mesh(item.data)
        bm.normal_update()
        for face in bm.faces:
            c, n = face.calc_center_median(), face.normal
            if part == "trim":
                good = n.x * c.x * 3 + (n.y * c.y + n.z * c.z) / radius > 0
            elif abs(n.x) > 0.35:
                good = n.x > 0
            elif math.hypot(c.y, c.z) > rim * 0.8:
                good = n.y * c.y + n.z * c.z < 0
            else:
                near = min(range(spokes * 2), key=lambda k: abs(math.remainder(math.atan2(c.z, c.y) - 2 * math.pi * (k // 2) / spokes - (0 if coarse else (k % 2 * 2 - 1) * 0.15), 2 * math.pi)))
                a = 2 * math.pi * (near // 2) / spokes + (0 if coarse else (near % 2 * 2 - 1) * 0.15)
                r = math.hypot(c.y, c.z)
                good = n.y * (c.y - r * math.cos(a)) + n.z * (c.z - r * math.sin(a)) > 0 if r > rim * 0.3 else n.y * c.y + n.z * c.z > 0
            if not good:
                face.normal_flip()
        bm.to_mesh(item.data)
        bm.free()
        smooth(item, 38)
        pieces.append(item)
    bpy.ops.object.select_all(action="DESELECT")
    for item in pieces:
        item.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    pieces[0].name = name
    return pieces[0]


def dump(item):
    """Corner by corner: place, normal, and part."""
    data = item.data
    data.calc_loop_triangles()
    normals = data.corner_normals
    doors = data.attributes.get("door")
    results = {item.name: {}}
    for triangle in data.loop_triangles:
        part = NAMES[data.polygons[triangle.polygon_index].material_index]
        door = doors.data[triangle.polygon_index].value if doors else 0
        name = item.name.replace("_LOD", f"-door-{DOORS[door - 1]}_LOD") if door else item.name
        have = results.setdefault(name, {}).setdefault(part, {"position": [], "normal": []})
        for loop in triangle.loops:
            have["position"] += [round(v, 5) for v in data.vertices[data.loops[loop].vertex_index].co]
            have["normal"] += [round(v, 3) for v in normals[loop].vector]
    return results


def render(path, item, eye, at=(0, 0.7, 0), size=(900, 520), lens=50):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = size
    camera = bpy.data.objects.get("eye") or bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
    if camera.name not in scene.collection.objects:
        scene.collection.objects.link(camera)
    camera.data.lens = lens
    camera.data.clip_start = 0.02
    back = (Vector(eye) - Vector(at)).normalized()
    right = Vector((0, 1, 0)).cross(back).normalized()
    up = back.cross(right)
    from mathutils import Matrix

    camera.matrix_world = Matrix(((right.x, up.x, back.x, eye[0]), (right.y, up.y, back.y, eye[1]), (right.z, up.z, back.z, eye[2]), (0, 0, 0, 1)))
    scene.camera = camera
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def swing(item, angle=1.0):
    """Opens every door, only to look at."""
    doors = item.data.attributes.get("door")
    for k in range(1, 5):
        faces = [p for p in item.data.polygons if doors.data[p.index].value == k]
        moved = {v for p in faces for v in p.vertices}
        kept = {v for p in item.data.polygons if doors.data[p.index].value != k for v in p.vertices}
        mine = [item.data.vertices[v] for v in moved - kept]
        front = min(v.co.z for v in mine)
        side = -1 if k % 2 else 1
        hinge = Vector((side * 0.86, 0, front))
        c, s = math.cos(angle * side), math.sin(angle * side)
        for v in mine:
            d = v.co - hinge
            v.co = hinge + Vector((d.x * c + d.z * s, d.y, -d.x * s + d.z * c))


COLOURS = dict(paint=(0.12, 0.2, 0.32), glass=(0.01, 0.012, 0.015), trim=(0.015, 0.015, 0.017), white=(0.9, 0.92, 0.95), red=(0.45, 0.01, 0.01), amber=(0.8, 0.3, 0.02), line=(0.006, 0.006, 0.006), metal=(0.4, 0.42, 0.44), plate=(0.75, 0.74, 0.7), cloth=(0.08, 0.08, 0.085), lining=(0.2, 0.19, 0.18), screen=(0.02, 0.05, 0.09), floor=(0.2, 0.2, 0.21), pole=(0.75, 0.5, 0.05), band=(0.75, 0.42, 0.03), lamp=(0.95, 0.94, 0.9))


def studio():
    for name, colour in COLOURS.items():
        material = bpy.data.materials[name]
        material.use_nodes = True
        node = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        node.inputs["Base Color"].default_value = (*colour, 1)
        node.inputs["Roughness"].default_value = 0.12 if name in ("paint", "glass", "white", "red") else 0.55
        node.inputs["Metallic"].default_value = 0.35 if name == "paint" else 0.0
        if name == "glass":
            node.inputs["Alpha"].default_value = 0.35
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    bpy.context.scene.world = world
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs[0].default_value = (0.75, 0.82, 0.95, 1)
    background.inputs[1].default_value = 0.7
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(-40), 0, math.radians(35))
    bpy.context.scene.collection.objects.link(sun)
    mesh_object("floor", [(-20, 0, -20), (20, 0, -20), (20, 0, 20), (-20, 0, 20)], [[3, 2, 1, 0]])


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    made, wheels = {}, {}
    wanted = [a for a in sys.argv[1:] if a in SPECS or a == "bus"] or [*SPECS, "bus"]
    if "bus" in wanted:
        import bus

        for level in (0, 1):
            made[f"bus_LOD{level}"] = bus.build(f"bus_LOD{level}", level == 1)
            wheels[f"bus-wheel_LOD{level}"] = tyre = bus.wheel(f"bus-wheel_LOD{level}", level == 1)
            tyre.hide_render = True
        for item in [i for k, i in {**made, **wheels}.items() if k.startswith("bus")]:
            item.data.calc_loop_triangles()
            shares = {n: sum(1 for t in item.data.loop_triangles if item.data.polygons[t.polygon_index].material_index == k) for k, n in enumerate(NAMES)}
            print(item.name, shares, len(item.data.loop_triangles), "triangles")
        wanted.remove("bus")
    for name in wanted:
        spec = SPECS[name]
        for level in (0, 1):
            made[f"{name}_LOD{level}"] = item = build(f"{name}_LOD{level}", spec, level == 1)
            item.data.calc_loop_triangles()
            shares = {n: sum(1 for t in item.data.loop_triangles if item.data.polygons[t.polygon_index].material_index == k) for k, n in enumerate(NAMES)}
            print(item.name, shares, len(item.data.loop_triangles), "triangles")
            tyre = wheel(f"{name}-wheel_LOD{level}", spec["radius"], {"sedan": 5, "suv": 6, "pickup": 7}[name], level == 1)
            tyre.hide_render = True
            tyre.data.calc_loop_triangles()
            print(tyre.name, len(tyre.data.loop_triangles), "triangles")
            wheels[tyre.name] = tyre
    wheels["steering_LOD0"] = turning = steering("steering_LOD0")
    turning.hide_render = True
    if "--out" in sys.argv:
        with open(sys.argv[sys.argv.index("--out") + 1], "w") as file:
            json.dump({key: parts for item in {**made, **wheels}.values() for key, parts in dump(item).items()}, file)
    if "--render" in sys.argv:
        out = sys.argv[sys.argv.index("--render") + 1]
        studio()
        for key, item in made.items():
            for other in made.values():
                other.hide_render = other is not item
            for copy in [o for o in bpy.data.objects if o.name.startswith("copy")]:
                bpy.data.objects.remove(copy)
            source = wheels[key.replace("_", "-wheel_")]
            kind = key.split("_")[0]
            spec = SPECS.get(kind, {})
            axle, radius = (2.7, 0.48) if kind == "bus" else (spec.get("axle", AXLE), spec["radius"])
            for f in (axle, -axle):
                for sign in (-1, 1):
                    copy = bpy.data.objects.new("copy", source.data)
                    copy.location = (sign * (1.08 if kind == "bus" else 0.8), radius, -f)
                    copy.rotation_euler = (0, 0 if sign > 0 else math.pi, 0)
                    bpy.context.scene.collection.objects.link(copy)
            if key == "bus_LOD0":
                bus.pictures(render, out, item)
            elif key.endswith("LOD0") or "--all" in sys.argv:
                render(f"{out}/{key}-front.png", item, (-4.2, 1.7, -5.2))
                render(f"{out}/{key}-rear.png", item, (4.2, 1.9, 5.2))
                render(f"{out}/{key}-side.png", item, (7.5, 1.0, 0))
                if "--open" in sys.argv:
                    swing(item)
                    render(f"{out}/{key}-open.png", item, (-4.2, 1.9, -1.8))
                eye = 1.18 if kind == "sedan" else 1.37
                render(f"{out}/{key}-driver.png", item, (-0.4, eye, 0.1), (-0.25, eye - 0.12, -1), lens=20)
