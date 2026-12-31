"""The campus shuttle: a low electric bus of our own design. Used by cars.py.

Doors and signs are added in src/game/world/vehicles.ts, because they move and are written at run time.
"""

import math

import bpy
import bmesh
from mathutils import Vector

import cars
from cars import NAMES, Parts, Skin, mesh_object, shell, smooth

HALF, NOSE = 1.25, 5.3
AXLE, RADIUS = 2.7, 0.48
FLOOR = 0.56
DOORS, LEAF = (3.95, 0.05), 0.62
SILL, HEAD = 1.2, 2.34
#: Rows of seats: hip height and place, as in shared/traffic/kinds.ts.
ROWS = [2.7 - row * 1.05 for row in range(7)]

PAINT, GLASS, TRIM, BAND = (NAMES.index(n) for n in ("paint", "glass", "trim", "band"))


def section(_foot, _head):
    side = [(1.12, 0.3), (1.2, 0.32), (1.235, 0.4), (1.25, 0.6), (1.25, 1.1), (1.25, 1.7), (1.245, 2.25), (1.23, 2.5), (1.2, 2.72), (1.12, 2.87), (0.98, 2.95)]
    return side, 0.05


def front(x, y):
    return NOSE - 0.3 * abs(x / HALF) ** 3.2 - 0.2 * max(0, (y - 1.0) / 1.9) ** 1.5 - 0.5 * max(0, 0.55 - y) ** 1.4


def rear(x, y):
    return -NOSE + 0.1 * abs(x / HALF) ** 5 + 0.12 * max(0, (y - 1.9)) ** 1.5 + 0.4 * max(0, 0.55 - y) ** 1.4


def rounded(f0, f1, y0, y1, r=0.09, steps=3):
    points = []
    for cx, cy, a in ((f1 - r, y0 + r, -90), (f1 - r, y1 - r, 0), (f0 + r, y1 - r, 90), (f0 + r, y0 + r, 180)):
        for i in range(steps + 1):
            t = math.radians(a + 90 * i / steps)
            points.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    return points


def panes(sign):
    """Outlines of the side windows."""
    if sign < 0:
        edges = [-4.75, -3.42, -2.1, -0.78, 0.54, 1.86, 3.18]
        made = [rounded(a + 0.05, b - 0.05, SILL, HEAD) for a, b in zip(edges, edges[1:])]
        # The driver looks down onto the kerb.
        return made + [rounded(3.28, 4.72, 1.02, HEAD)]
    made = [rounded(a + 0.05, b - 0.05, SILL, HEAD) for a, b in ((-4.75, -3.28), (-3.28, -1.95), (-1.95, -0.62), (0.72, 2.02), (2.02, 3.28))]
    return made


def skin(coarse):
    stations = [0, 0.008, 0.02, 0.05, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88, 0.94, 0.97, 0.985, 0.995, 1]
    verts, faces = shell(stations, section, front, rear, (0.6, 2.4))
    body = mesh_object("bus", verts, faces)
    cars.recalc(body)
    cars.apply(body, "SUBSURF", levels=1 if coarse else 2, render_levels=2)
    for name in NAMES:
        body.data.materials.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
    cars.apply(body, "DECIMATE", ratio=0.45 if coarse else 0.2)
    return body


def cut(body):
    bm = bmesh.new()
    bm.from_mesh(body.data)

    def split(pick, point, normal):
        faces = [f for f in bm.faces if pick(f)]
        geometry = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geometry, dist=1e-5, plane_co=point, plane_no=normal)

    def near(sign, f0, f1, y0, y1):
        def pick(face):
            if abs(face.normal.x) < 0.5 or face.calc_center_median().x * sign < 0:
                return False
            ys, fs = [v.co.y for v in face.verts], [-v.co.z for v in face.verts]
            return max(fs) > f0 - 0.02 and min(fs) < f1 + 0.02 and max(ys) > y0 - 0.02 and min(ys) < y1 + 0.02

        return pick

    side = lambda face: abs(face.normal.x) > 0.5
    for y in (0.44, 0.9, 0.98, 1.1, 2.44):
        split(lambda _: True, (0, y, 0), (0, 1, 0))
    for sign in (-1, 1):
        for outline in panes(sign):
            f0, f1 = min(p[0] for p in outline), max(p[0] for p in outline)
            y0, y1 = min(p[1] for p in outline), max(p[1] for p in outline)
            for a, b in zip(outline, outline[1:] + outline[:1]):
                if math.dist(a, b) > 1e-4:
                    split(near(sign, f0, f1, y0, y1), (0, a[1], -a[0]), (0, b[0] - a[0], b[1] - a[1]))
    for door in DOORS:
        for f in (door - LEAF, door + LEAF):
            split(near(1, f, f, 0.4, 2.52), (0, 0, -f), (0, 0, 1))
    split(near(1, 0, 5, 2.5, 2.5), (0, 2.5, 0), (0, 1, 0))
    ahead = lambda face: face.normal.z < -0.35
    behind = lambda face: face.normal.z > 0.35
    for x in (-1.06, 1.06, -0.78, 0.78):
        split(ahead if abs(x) > 1 else behind, (x, 0, 0), (1, 0, 0))
    split(side, (0, 0, 4.85), (0, 0, 1))
    for y in (1.0, 1.05, 2.36, 2.8):
        split(ahead, (0, y, 0), (0, 1, 0))
    for y in (1.35, 2.25):
        split(behind, (0, y, 0), (0, 1, 0))

    gone = []
    for face in bm.faces:
        c, n = face.calc_center_median(), face.normal
        x, y, f = c.x, c.y, -c.z
        kind = PAINT
        if side(face):
            sign = 1 if x > 0 else -1
            if 1.1 < y < 2.44 and -4.85 < f:
                kind = TRIM
            if y < 0.44:
                kind = TRIM
            if 0.9 < y < 0.98:
                kind = BAND
            if any(cars.inside(outline, f, y) for outline in panes(sign)):
                kind = GLASS
            if sign > 0 and 0.4 < y < 2.5 and any(abs(f - door) < LEAF for door in DOORS):
                gone.append(face)
        elif ahead(face):
            kind = GLASS if abs(x) < 1.06 and 1.05 < y < 2.36 else TRIM if 1.0 < y < 2.8 or y < 0.44 else BAND if 0.9 < y < 0.98 else PAINT
        elif behind(face):
            kind = GLASS if abs(x) < 0.78 and 1.35 < y < 2.25 else TRIM if y < 0.44 else BAND if 0.9 < y < 0.98 else PAINT
        elif y < 0.44:
            kind = TRIM
        face.material_index = kind
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(body.data)
    bm.free()


def arches(body):
    for f in (AXLE, -AXLE):
        for sign in (-1, 1):
            bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.57, depth=0.72, location=(sign * 1.1, RADIUS, -f), rotation=(0, math.pi / 2, 0))
            tool = bpy.context.object
            cars.apply(body, "BOOLEAN", object=tool, operation="DIFFERENCE", solver="FLOAT")
            bpy.data.objects.remove(tool)
    for polygon in body.data.polygons:
        c, n = polygon.center, polygon.normal
        if any(math.hypot(c.y - RADIUS, -c.z - f) < 0.585 for f in (AXLE, -AXLE)) and not (abs(n.x) > 0.7 and abs(c.x) > 1.0):
            polygon.material_index = TRIM


def lining(body, parts):
    """The walls and the ceiling from inside, three centimetres in, with the edges of the windows."""
    by_part = {}
    for polygon in body.data.polygons:
        c = polygon.center
        if polygon.material_index == GLASS or c.y < FLOOR or any(math.hypot(c.y - RADIUS, -c.z - f) < 0.585 for f in (AXLE, -AXLE)):
            continue
        part = "trim" if SILL - 0.1 < c.y < HEAD + 0.1 and polygon.material_index == TRIM else "lining"
        verts, faces = by_part.setdefault(part, ([], []))
        base = len(verts)
        verts += [body.data.vertices[v].co - body.data.vertices[v].normal * 0.045 for v in polygon.vertices]
        faces.append(list(range(base, len(verts)))[::-1])
    for part, (verts, faces) in by_part.items():
        parts.add(part, verts, faces)
    for sign in (-1, 1):
        x = sign * 1.249
        for outline in panes(sign):
            verts = [(x if k else x - sign * 0.05, y, -f) for f, y in outline for k in (0, 1)]
            count = len(outline)
            faces = [[2 * i, 2 * i + 1, 2 * ((i + 1) % count) + 1, 2 * ((i + 1) % count)] for i in range(count)]
            parts.add("trim", verts, faces + [f[::-1] for f in faces])
        if sign > 0:
            for door in DOORS:
                f0, f1 = door - LEAF, door + LEAF
                for a, b in (((f0, 0.44), (f0, 2.5)), ((f0, 2.5), (f1, 2.5)), ((f1, 2.5), (f1, 0.44))):
                    quad = [(x, a[1], -a[0]), (x, b[1], -b[0]), (x - 0.13, b[1], -b[0]), (x - 0.13, a[1], -a[0])]
                    parts.add("trim", quad, [[0, 1, 2, 3]])
                    parts.add("trim", quad, [[3, 2, 1, 0]])


def rod(parts, part, a, b, radius=0.017, around=8):
    a, b = Vector(a), Vector(b)
    way = (b - a).normalized()
    u = way.orthogonal().normalized()
    v = way.cross(u)
    verts = [p + (u * math.cos(2 * math.pi * i / around) + v * math.sin(2 * math.pi * i / around)) * radius for p in (a, b) for i in range(around)]
    parts.add(part, verts, [[i, (i + 1) % around, around + (i + 1) % around, around + i] for i in range(around)])


def seat(parts, x, f, hip):
    """A moulded shell with two pads, on a leg that leaves the floor free."""
    z = -f
    base = hip - 0.13

    def pad(part, middle, size, lean, rounding):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=rounding, segments=1, affect="EDGES", profile=0.5)
        c, s = math.cos(lean), math.sin(lean)
        for v in bm.verts:
            px, py, pz = v.co
            v.co = Vector((middle[0] + px, middle[1] + py * c - pz * s, middle[2] + py * s + pz * c))
        bm.verts.index_update()
        parts.add(part, [v.co for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])
        bm.free()

    pad("lining", (x, base - 0.02, z - 0.02), (0.43, 0.05, 0.45), -0.05, 0.02)
    pad("cloth", (x, base + 0.025, z - 0.03), (0.38, 0.06, 0.4), -0.05, 0.022)
    pad("lining", (x, base + 0.36, z + 0.265), (0.43, 0.76, 0.045), 0.16, 0.02)
    pad("cloth", (x, base + 0.36, z + 0.235), (0.37, 0.64, 0.05), 0.16, 0.022)
    rod(parts, "pole", (x - 0.15, base + 0.78, z + 0.335), (x + 0.15, base + 0.78, z + 0.335), 0.014, 6)
    for side in (-0.15, 0.15):
        rod(parts, "pole", (x + side, base + 0.7, z + 0.32), (x + side, base + 0.78, z + 0.335), 0.014, 6)
    rod(parts, "metal", (x, FLOOR, z + 0.08), (x, base - 0.02, z), 0.03, 6)


def furnish(parts):
    box = parts.box
    # Floor, with a yellow edge at the doors, and a plinth along the walls.
    box("floor", (0, FLOOR - 0.03, 0.05), (2.36, 0.06, 10.1))
    for door in DOORS:
        box("band", (1.1, FLOOR + 0.002, -door), (0.12, 0.012, 1.2))
        box("floor", (1.17, 0.4, -door), (0.16, 0.26, 1.24))
    for f in (AXLE, -AXLE):
        for sign in (-1, 1):
            box("lining", (sign * 0.715, 0.82, -f), (0.03, 0.56, 1.26))
            box("lining", (sign * 0.96, 1.095, -f), (0.52, 0.03, 1.26))
            for end in (-0.62, 0.62):
                box("lining", (sign * 0.96, 0.82, -f + end), (0.52, 0.56, 0.02))
    for right in (-0.92, -0.48, 0.48, 0.92):
        for row, f in enumerate(ROWS):
            if right > 0 and row in (2, 3):
                continue
            seat(parts, right, f, 1.02)
    # Rails under the ceiling and poles between the seats.
    for sign in (-1, 1):
        rod(parts, "pole", (sign * 0.5, 2.42, 4.7), (sign * 0.5, 2.42, -3.1))
        for f in (2.2, 0.72, -0.62, -2.0, -3.3):
            rod(parts, "pole", (sign * 0.27, FLOOR, -f), (sign * 0.5, 2.42, -f))
        for i in range(10):
            z = -2.6 + i * 0.7
            rod(parts, "cloth", (sign * 0.5, 2.41, z), (sign * 0.5, 2.24, z), 0.012, 5)
            box("pole", (sign * 0.5, 2.2, z), (0.02, 0.08, 0.13), 0, 0.008)
        box("lamp", (sign * 0.62, 2.83, 0.3), (0.13, 0.03, 8.6), 0, 0.01)
        # Air comes out of a long duct over the windows.
        box("lining", (sign * 1.02, 2.62, 0.3), (0.3, 0.2, 9.2), 0, 0.06)
        box("line", (sign * 0.89, 2.545, 0.3), (0.08, 0.012, 8.8))
    box("lining", (0, 2.845, 0.3), (0.9, 0.03, 9.4))
    for f in (3.0, -1.6):
        box("line", (0, 2.825, -f), (0.55, 0.012, 0.55))
    # Doorway guards.
    for f in (DOORS[0] - LEAF - 0.06, DOORS[1] - LEAF - 0.06, DOORS[1] + LEAF + 0.06):
        box("lining", (0.95, FLOOR + 0.42, -f), (0.5, 0.8, 0.03), 0, 0.01)
        rod(parts, "pole", (0.7, FLOOR, -f), (0.7, 2.42, -f))
        rod(parts, "pole", (0.7, 1.42, -f), (1.2, 1.42, -f))
    # Behind the driver: a wall with a screen for the next stop.
    box("lining", (-0.62, 1.16, -3.52), (1.14, 1.2, 0.05), 0, 0.02)
    rod(parts, "pole", (-0.05, FLOOR, -3.52), (-0.05, 2.8, -3.52))
    box("line", (0.0, 2.55, -3.6), (0.98, 0.32, 0.07), 0, 0.02)
    box("screen", (0.0, 2.55, -3.56), (0.92, 0.26, 0.012), 0, 0.004)
    # The driver's place: seat, dashboard, wheel, and card reader.
    seat(parts, -0.62, 4.02, 1.14)
    box("trim", (-0.62, FLOOR + 0.15, -4.0), (0.5, 0.3, 0.5), 0, 0.04)
    box("trim", (-0.55, 1.08, -4.72), (1.25, 0.18, 0.46), 0, 0.06)
    box("lining", (-0.55, 0.8, -4.78), (1.2, 0.5, 0.3), 0, 0.05)
    box("trim", (-0.62, 1.24, -4.68), (0.52, 0.18, 0.12), 0, 0.04)
    box("screen", (-0.62, 1.24, -4.615), (0.44, 0.13, 0.012), 0, 0.004)
    box("screen", (-0.18, 1.26, -4.6), (0.26, 0.17, 0.014), 0.35, 0.004)
    verts, faces = [], []
    for i in range(32):
        a = 2 * math.pi * i / 32
        for j in range(6):
            b = 2 * math.pi * j / 6
            r = 0.225 + 0.015 * math.cos(b)
            y, z = 0.015 * math.sin(b), r * math.cos(a)
            verts.append((-0.62 + r * math.sin(a), 1.27 + y * 0.8 - z * 0.42, -4.42 + z * 0.9))
            faces.append([i * 6 + j, i * 6 + (j + 1) % 6, ((i + 1) % 32) * 6 + (j + 1) % 6, ((i + 1) % 32) * 6 + j])
    parts.add("trim", verts, faces)
    rod(parts, "trim", (-0.62, 1.27, -4.42), (-0.62, 0.95, -4.62), 0.035)
    rod(parts, "metal", (-0.82, 1.27, -4.42), (-0.42, 1.27, -4.42), 0.016)
    box("lining", (0.1, FLOOR + 0.5, -4.45), (0.05, 1.0, 1.0), 0, 0.02)
    box("trim", (0.2, 1.42, -4.35), (0.16, 0.26, 0.1), 0.4, 0.03)
    box("screen", (0.225, 1.44, -4.3), (0.11, 0.13, 0.012), 0.4, 0.004)
    rod(parts, "pole", (0.2, FLOOR, -4.38), (0.2, 1.32, -4.38), 0.025)


def dress(body, parts):
    """Lamps, lines, wipers, mirrors, and what stands on the roof."""
    hull = Skin(body)

    def ahead(x, y):
        return hull.along((x, y, -8), (0, 0, 1))

    def behind(x, y):
        return hull.along((x, y, 8), (0, 0, -1))

    for sign in (-1, 1):
        corner = lambda pairs: [(sign * x, y) for x, y in pairs]
        parts.patch("line", ahead, corner([(0.66, 0.6), (1.17, 0.64), (1.17, 0.84), (0.6, 0.79)]), 0.004, (12, 5))
        parts.patch("white", ahead, corner([(0.7, 0.66), (0.88, 0.67), (0.88, 0.77), (0.68, 0.76)]), 0.012, (6, 5), 0.008)
        parts.patch("white", ahead, corner([(0.92, 0.675), (1.08, 0.685), (1.08, 0.785), (0.92, 0.775)]), 0.012, (6, 5), 0.008)
        parts.patch("white", ahead, corner([(0.62, 0.805), (1.12, 0.835), (1.12, 0.855), (0.6, 0.825)]), 0.008, (10, 3))
        parts.patch("amber", ahead, corner([(1.1, 0.69), (1.165, 0.695), (1.165, 0.79), (1.1, 0.785)]), 0.01, (4, 4), 0.008)
        parts.patch("line", behind, corner([(0.94, 0.62), (1.16, 0.62), (1.16, 1.3), (0.94, 1.3)]), 0.004, (4, 10))
        parts.patch("red", behind, corner([(0.97, 0.66), (1.13, 0.66), (1.13, 0.98), (0.97, 0.98)]), 0.012, (4, 8), 0.008)
        parts.patch("amber", behind, corner([(0.97, 1.02), (1.13, 1.02), (1.13, 1.14), (0.97, 1.14)]), 0.012, (4, 4), 0.008)
        parts.patch("white", behind, corner([(0.97, 1.17), (1.13, 1.17), (1.13, 1.26), (0.97, 1.26)]), 0.01, (4, 3), 0.008)
        parts.patch("red", behind, corner([(0.5, 2.62), (0.9, 2.62), (0.9, 2.66), (0.5, 2.66)]), 0.008, (6, 2))
        for f in (4.5, 1.5, -1.5, -4.6):
            hit = hull.side(sign, f, 0.72)
            if hit:
                parts.box("amber", hit[0] + hit[1] * 0.006, (0.014, 0.035, 0.1), 0, 0.004)
        # Mirrors on arms.
        rod(parts, "trim", (sign * 1.1, 2.45, -4.98), (sign * 1.4, 2.36, -5.4), 0.022)
        rod(parts, "trim", (sign * 1.4, 2.36, -5.4), (sign * 1.42, 2.2, -5.4), 0.022)
        parts.box("trim", (sign * 1.43, 1.98, -5.4), (0.2, 0.44, 0.1), sign * -0.2, 0.045)
        parts.box("metal", (sign * 1.43, 1.98, -5.345), (0.16, 0.38, 0.014), sign * -0.2, 0.004)
        # Panel lines in the skirt and the lid over the charging socket.
        for f in (-4.0, -1.6, 1.5) if sign > 0 else (-4.0, -1.6, 0.0, 1.6, 4.0):
            line = [hull.side(sign, f, 0.46 + 0.42 * i / 6) for i in range(7)]
            parts.strip("line", [p for p in line if p], 0.008, 0.0015)
        # Wipers.
        a, b = ahead(sign * 0.1 + 0.05, 1.08), ahead(sign * 0.1 + 0.72 if sign > 0 else -0.78, 1.3)
        if a and b:
            middle = ahead((a[0].x + b[0].x) / 2, (a[0].y + b[0].y) / 2) or a
            parts.strip("line", [a, middle, b], 0.02, 0.02)
        for f0, f1 in ((-4.7, 4.6),):
            line = [hull.side(sign, f0 + (f1 - f0) * i / 40, 2.47) for i in range(41)]
            if sign < 0:
                parts.strip("line", [p for p in line if p], 0.01, 0.0015)
    socket = [(-3.95, 0.62), (-3.62, 0.62), (-3.62, 0.86), (-3.95, 0.86)]
    parts.patch("metal", lambda f, y: hull.side(1, f, y), socket, 0.004, (4, 4))
    parts.patch("plate", behind, [(-0.16, 0.6), (0.16, 0.6), (0.16, 0.75), (-0.16, 0.75)], 0.006, (4, 3))
    parts.patch("plate", ahead, [(-0.16, 0.5), (0.16, 0.5), (0.16, 0.62), (-0.16, 0.62)], 0.006, (4, 3))
    for i in range(7):
        line = [behind(-0.7 + 1.4 * j / 8, 0.98 + i * 0.045 + 0.02) for j in range(9)]
        parts.strip("line", [p for p in line if p], 0.022, 0.003)
    # Batteries and air conditioning under rounded covers.
    parts.box("paint", (0, 3.02, 2.3), (1.7, 0.24, 2.9), 0, 0.09)
    parts.box("paint", (0, 3.0, -1.2), (1.5, 0.18, 2.6), 0, 0.07)
    for i in range(6):
        parts.box("line", (0, 3.145, 1.3 + i * 0.22), (1.1, 0.008, 0.1))
    parts.box("trim", (0, 0.34, 0), (2.1, 0.12, 9.4), 0, 0.03)


def build(name, coarse=False):
    body = skin(coarse)
    cut(body)
    arches(body)
    parts = Parts(coarse)
    dress(body, parts)
    if coarse:
        # Nobody can look in from there, but the open doors must not show the road.
        parts.box("line", (0, 1.5, 0), (2.2, 1.9, 9.8))
    else:
        lining(body, parts)
        furnish(parts)
    return cars.join(name, [body], parts)


def wheel(name, coarse=False):
    return cars.wheel(name, RADIUS, 10, coarse)


def pictures(render, out, item):
    key = item.name
    render(f"{out}/{key}-front.png", item, (6.5, 2.0, -9.5), (0, 1.4, -1.5), lens=42)
    render(f"{out}/{key}-rear.png", item, (-6.5, 2.4, 9.5), (0, 1.4, 1.5), lens=42)
    render(f"{out}/{key}-inside.png", item, (0.1, 2.05, 4.6), (0, 1.4, -2), lens=20)
    render(f"{out}/{key}-driver.png", item, (0.3, 1.9, -2.6), (-0.4, 1.2, -5), lens=20)
