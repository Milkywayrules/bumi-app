"""Household objects as one family, modelled and rendered from one script.

Usage: python objects.py OUT_DIR SIZE SAMPLES [name ...]
Needs bpy, which is Blender without its window. references/objects.md says how to install it.
One camera, one light, one ground line and one scale for every object. Units are roughly 10 cm.
An example to copy into your work: change the colors to the look, and add objects.
"""

import math
import os
import sys

import bpy
from mathutils import Vector

OUT, SIZE, SAMPLES, NAMES = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]

# sRGB hex, converted to linear for the renderer
C = dict(
    cream="#fff1ea",
    shade="#e8cfc9",
    plum="#3a1226",
    steel="#c3ccd2",
    dark="#231018",
    leaf="#2f7a55",
    leafd="#1d5139",
    papaya="#f0713a",
    papayad="#b84a1d",
    guava="#ef7d92",
    crimson="#cf2449",
    sky="#6fb7d6",
    blue="#2c6f9e",
    mint="#8fcdbf",
    mintd="#5ba594",
    wood="#b9774c",
    screen="#cfe9b9",
    white="#ffffff",
    amber="#ffc36b",
    tile="#a8443a",
)


def lin(h):
    v = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v] + [1]


def mat(c, rough=0.42, metal=0, glow=0, coat=0.25):
    key = f"{c}-{rough}-{metal}-{glow}"
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = lin(C.get(c, c))
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.2
    if glow:
        b.inputs["Emission Color"].default_value = lin(C.get(c, c))
        b.inputs["Emission Strength"].default_value = glow
    return m


def add(ob, m, smooth=True):
    ob.data.materials.append(m)
    if smooth and ob.type == "MESH":
        for p in ob.data.polygons:
            p.use_smooth = True
    return ob


def box(x, y, z, w, d, h, c, r=0.12, rot=(0, 0, 0), **k):
    """Rounded box. x, y, z is the centre of its bottom face."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2), rotation=rot)
    o = bpy.context.object
    o.scale = (w, d, h)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new("b", "BEVEL")
    b.width = min(r, w / 2.05, d / 2.05, h / 2.05)
    b.segments = 6
    o.modifiers.new("n", "WEIGHTED_NORMAL")
    return add(o, mat(c, **k))


def cyl(a, b, r, c, r2=None, bevel=0.04, **k):
    a, b = Vector(a), Vector(b)
    v = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=64, radius1=r, radius2=r if r2 is None else r2, depth=v.length, location=(a + b) / 2)
    o = bpy.context.object
    o.rotation_euler = v.to_track_quat("Z", "Y").to_euler()
    if bevel:
        m = o.modifiers.new("b", "BEVEL")
        m.width = bevel
        m.segments = 4
        m.limit_method = "ANGLE"
        m.angle_limit = 0.7
    o.modifiers.new("n", "WEIGHTED_NORMAL")
    return add(o, mat(c, **k))


def ball(x, y, z, r, c, s=(1, 1, 1), **k):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r, location=(x, y, z))
    o = bpy.context.object
    o.scale = s
    return add(o, mat(c, **k))


def torus(x, y, z, R, r, c, rot=(math.pi / 2, 0, 0), **k):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=72, minor_segments=24, location=(x, y, z), rotation=rot)
    return add(bpy.context.object, mat(c, **k))


def tube(pts, r, c, cyclic=False, **k):
    """Smooth pipe through points."""
    cu = bpy.data.curves.new("t", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = 8
    cu.resolution_u = 24
    cu.use_fill_caps = True
    s = cu.splines.new("BEZIER")
    s.bezier_points.add(len(pts) - 1)
    s.use_cyclic_u = cyclic
    for p, q in zip(s.bezier_points, pts):
        p.co = q
        p.handle_left_type = p.handle_right_type = "AUTO"
    o = bpy.data.objects.new("t", cu)
    bpy.context.collection.objects.link(o)
    cu.materials.append(mat(c, **k))
    return o


def slab(pts, y, depth, c, r=0.12, sharp=(), **k):
    """Side outline (x, z) given thickness along y with soft, puffy edges."""
    cu = bpy.data.curves.new("s", "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = max(depth / 2 - r, 0.01)
    cu.bevel_depth = r
    cu.bevel_resolution = 6
    cu.offset = -r
    cu.resolution_u = 24
    s = cu.splines.new("BEZIER")
    s.bezier_points.add(len(pts) - 1)
    s.use_cyclic_u = True
    for i, (p, q) in enumerate(zip(s.bezier_points, pts)):
        p.co = (q[0], q[1], 0)
        t = "VECTOR" if i in sharp else "AUTO"
        p.handle_left_type = p.handle_right_type = t
    o = bpy.data.objects.new("s", cu)
    bpy.context.collection.objects.link(o)
    o.rotation_euler = (math.pi / 2, 0, 0)
    o.location = (0, y, 0)
    cu.materials.append(mat(c, **k))
    return o


# ---------------------------------------------------------------- objects (front faces -y, ground is z = 0)
def scooter(c, d):
    for x in (-3.0, 3.15):
        torus(x, 0, 1.12, 0.82, 0.32, "dark", rough=0.6)
        cyl((x, -0.22, 1.12), (x, 0.22, 1.12), 0.56, "steel", metal=0.6, rough=0.3)
        cyl((x, -0.3, 1.12), (x, 0.3, 1.12), 0.17, "plum")
    # rear body, floor, front shield, fenders
    slab(
        [
            (-4.55, 2.2),
            (-4.2, 3.15),
            (-2.6, 3.65),
            (-0.6, 3.55),
            (0.05, 2.5),
            (0.15, 1.25),
            (-1.3, 1.2),
            (-1.75, 2.1),
            (-3.0, 2.55),
            (-4.05, 2.0),
        ],
        0,
        1.9,
        c,
        r=0.34,
    )
    slab([(-1.2, 0.85), (-1.2, 1.45), (1.7, 1.45), (2.2, 1.0), (1.6, 0.7), (-0.8, 0.7)], 0, 1.7, d, r=0.2)
    slab([(1.15, 1.0), (1.55, 1.05), (2.2, 2.4), (2.55, 4.0), (2.75, 5.1), (2.2, 5.25), (1.75, 4.2), (1.45, 2.6)], 0, 2.1, c, r=0.24)
    slab([(1.85, 1.5), (2.3, 2.4), (3.2, 2.62), (4.15, 2.0), (4.35, 1.35), (3.9, 1.75), (3.15, 2.1), (2.4, 1.85)], 0, 0.95, c, r=0.16)
    slab([(-4.25, 3.35), (-4.1, 3.85), (-2.2, 4.1), (-0.7, 3.95), (-0.55, 3.5), (-2.4, 3.55)], 0, 1.55, "dark", r=0.22, rough=0.7)
    cyl((2.35, 0, 4.9), (3.15, 0, 1.12), 0.16, "steel", metal=0.8, rough=0.25)
    ball(2.55, 0, 5.45, 0.62, c, s=(0.95, 1.15, 0.85))
    ball(2.98, 0, 5.45, 0.4, "cream", s=(0.6, 1, 1), glow=0.35)
    tube([(2.3, -1.45, 5.95), (2.35, -0.6, 5.8), (2.4, 0, 5.65), (2.35, 0.6, 5.8), (2.3, 1.45, 5.95)], 0.1, "steel", metal=0.8, rough=0.25)
    for y in (-1.5, 1.5):
        cyl((2.28, y - 0.35, 5.97), (2.28, y + 0.35, 5.97), 0.17, "dark", rough=0.7)
        cyl((2.4, y * 0.7, 5.85), (2.5, y * 0.95, 6.75), 0.05, "steel", metal=0.8)
        ball(2.5, y * 0.95, 6.95, 0.34, "dark", s=(0.45, 1.05, 0.8))
    ball(-4.5, 0, 2.75, 0.26, "crimson", s=(0.6, 1.6, 0.9))
    tube([(-1.6, -0.75, 1.0), (-2.6, -0.8, 0.8), (-4.1, -0.8, 1.0)], 0.17, "steel", metal=0.8, rough=0.3)
    box(-2.0, -0.95, 2.35, 1.5, 0.1, 0.16, "cream", r=0.05)


def motor():
    scooter("leaf", "leafd")


def listrik():
    box(0, 0, 0, 4.6, 2.0, 6.2, "cream", r=0.45)
    box(0, -0.96, 3.3, 3.5, 0.16, 2.1, "leafd", r=0.22)
    box(0, -1.06, 4.05, 2.8, 0.08, 0.9, "screen", r=0.08, glow=0.12)
    for i, x in enumerate((-1.0, -0.5, 0, 0.5, 1.0)):
        box(x, -1.12, 4.25, 0.26 if i != 1 else 0.1, 0.05, 0.5, "leafd", r=0.03)
    ball(-1.2, -1.06, 3.65, 0.13, "crimson", glow=1.5)
    box(0.5, -1.06, 3.6, 1.6, 0.06, 0.12, "screen", r=0.03)
    slab([(0.35, 2.95), (-0.65, 1.7), (-0.05, 1.7), (-0.4, 0.75), (0.7, 2.1), (0.1, 2.1)], -1.0, 0.3, "papaya", r=0.05, sharp=range(6))


def kulkas():
    for x in (-1.5, 1.5):
        box(x, 0, 0, 0.5, 1.6, 0.3, "dark", r=0.08)
    box(0, 0.1, 0.2, 4.3, 2.9, 7.6, "mintd", r=0.35)
    box(0, -1.42, 0.3, 4.24, 0.4, 4.75, "mint", r=0.3)
    box(0, -1.42, 5.15, 4.24, 0.4, 2.6, "mint", r=0.3)
    for z, h in ((3.0, 1.6), (5.5, 1.1)):
        tube([(-1.65, -1.6, z), (-1.65, -1.95, z + 0.12), (-1.65, -1.95, z + h - 0.12), (-1.65, -1.6, z + h)], 0.11, "cream")
    box(0.6, -1.66, 2.7, 1.2, 0.05, 1.4, "white", r=0.02, rot=(0, 0.07, 0))
    ball(0.55, -1.7, 3.95, 0.17, "crimson", s=(1, 0.6, 1))
    ball(-0.2, -1.68, 6.9, 0.3, "papaya", s=(1, 0.5, 1))
    ball(0.55, -1.68, 6.6, 0.24, "leaf", s=(1, 0.5, 1))
    for i in range(3):
        box(0.6, -1.7, 3.5 - i * 0.28, 0.75 - i * 0.15, 0.02, 0.07, "shade", r=0.01)


ALL = {"motor": motor, "listrik": listrik, "kulkas": kulkas}


def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = SAMPLES
    s.cycles.use_denoising = True
    s.cycles.device = "CPU"
    s.render.resolution_x = s.render.resolution_y = SIZE
    s.render.film_transparent = True
    s.view_settings.view_transform = "Standard"
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA"
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background") or w.node_tree.nodes.new("ShaderNodeBackground")
    bg.inputs[0].default_value = lin("#ffe9e4")
    bg.inputs[1].default_value = 0.55
    # key from upper left, soft fill from the right, thin rim from behind
    for loc, power, size, col in (((-9, -11, 14), 1500, 6, "#fff4ea"), ((12, -9, 6), 260, 9, "#ffd5dc"), ((5, 11, 11), 700, 5, "#ffffff")):
        l = bpy.data.lights.new("l", "AREA")
        l.energy = power
        l.size = size
        l.color = lin(col)[:3]
        o = bpy.data.objects.new("l", l)
        s.collection.objects.link(o)
        o.location = loc
        o.rotation_euler = (Vector((0, 0, 3)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.cameras.new("c")
    cam.type = "ORTHO"
    cam.ortho_scale = 11.2
    o = bpy.data.objects.new("c", cam)
    s.collection.objects.link(o)
    s.camera = o
    yaw, pitch = math.radians(24), math.radians(11)
    t = Vector((0, 0, 4.1))
    o.location = t + Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch))) * 40
    o.rotation_euler = (t - o.location).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.mesh.primitive_plane_add(size=60)
    bpy.context.object.is_shadow_catcher = True
    return s


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for n in NAMES or ALL:
        s = scene()
        ALL[n]()
        s.render.filepath = os.path.join(OUT, n + ".png")
        bpy.ops.render.render(write_still=True)
