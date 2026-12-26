"""Run with blender --background --factory-startup --python apps/web/scripts/terminal.py.

The seeded harbour illustration is for the entry screen only. Render out of
tree so this command never overwrites the production asset.
"""

import random
from pathlib import Path

import bpy as b
from mathutils import Vector

random.seed(5)
b.ops.wm.read_factory_settings(use_empty=True)
s = b.context.scene
s.render.engine = "CYCLES"
s.cycles.samples = 9
s.cycles.use_denoising = False
s.render.film_transparent = True
s.render.resolution_x = 1600
s.render.resolution_y = 1450
s.render.resolution_percentage = 100
s.world = b.data.worlds.new("sky")
s.world.color = (0.53, 0.68, 0.91)
materials = {}
vs = []
fs = []
ids = []


def poly(pts, z, h, c):
    if c not in materials:
        m = b.data.materials.new(c)
        m.diffuse_color = tuple((x / 255) ** 2.2 for x in bytes.fromhex(c)) + (1,)
        materials[c] = m
    n = len(pts)
    i = len(vs)
    vs.extend([(x, y, Z) for Z in [z, z + h] for x, y in pts])
    fs.extend(
        [list(reversed(range(i, i + n))), list(range(i + n, i + 2 * n))]
        + [[i + k, i + (k + 1) % n, i + n + (k + 1) % n, i + n + k] for k in range(n)]
    )
    ids.extend([list(materials).index(c)] * (n + 2))


def box(x, y, z, w, d, h, c):
    poly(
        [
            (x + a * w / 2, y + l * d / 2)
            for a, l in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        ],
        z,
        h,
        c,
    )


def beam(a, end, r, c):
    v = Vector(end) - Vector(a)
    i = len(vs)
    box(0, 0, 0, r, r, v.length, c)
    q = v.to_track_quat("Z", "Y")
    for j in range(i, len(vs)):
        vs[j] = Vector(a) + q @ Vector(vs[j])


white = "e1edee"
dark = "122e43"
silver = "849ead"
orange = "ff7827"
mint = "12d5b7"
blue = "087c91"
gold = "ffb537"
box(0, 0, -2, 38, 32, 1.5, dark)
box(0, 0, -0.55, 38, 32, 0.18, mint)
box(0, -10, -0.37, 38, 12, 0.48, "097c95")
for i in range(300):
    box(
        random.uniform(-18.8, 18.8),
        random.uniform(-15.9, -4),
        0.11,
        random.uniform(0.08, 0.72),
        0.03,
        0.012,
        random.choice(["34b5c1", "2f97ab", "07647c"]),
    )
box(0, 6, -0.37, 38, 20, 1.37, "526e7f")
for i in range(37):
    x = i - 18
    box(x, -3.96, 0.93, 0.99, 0.18, 0.16, gold if i % 2 else dark)
    if i % 3 == 0:
        box(x, -4.1, 0.18, 0.48, 0.35, 0.73, dark)
for y in [-3.3, 0.8, 2.1, 7.2, 12.4]:
    box(0, y, 1, 37.8, 0.055, 0.018, white)
for i in range(20):
    box(i * 1.9 - 18, 4.6, 1, 0.97, 0.09, 0.02, white)


def container(x, y, z, c):
    box(x, y, z, 3.6, 1.4, 1.42, c)
    for i in range(13):
        box(x + i * 0.26 - 1.56, y, z + 0.045, 0.085, 1.45, 1.39, c)
    for l in [-1, 1]:
        box(x + 1.815, y + l * 0.33, z + 0.71, 0.052, 0.056, 1.33, silver)
        box(x + l * 1.77, y, z, 0.078, 1.47, 1.46, c)
    box(x - 1.25, y - 0.738, z + 0.97, 0.51, 0.02, 0.26, white)


colors = [blue, mint, orange, white, "125778", orange, "046d76"]
# freighter
for z, h, c in [
    (0.12, 0.53, "d44423"),
    (0.65, 1.56, dark),
    (2.21, 0.15, white),
    (2.36, 0.14, silver),
]:
    poly(
        [
            (-15, -12.5),
            (10, -12.5),
            (13, -11.6),
            (15, -9.5),
            (13, -7.4),
            (10, -6.5),
            (-15, -6.5),
            (-16, -8),
            (-16, -11),
        ],
        z,
        h,
        c,
    )
for i in range(25):
    box(-14 + i, -12.52, 1.81, 0.33, 0.06, 0.16, silver)
for x in range(-8, 10, 4):
    for j in range(4):
        for k in range(random.randint(1, 3)):
            container(x, -11.75 + j * 1.5, 2.5 + k * 1.46, random.choice(colors))
box(-12.7, -9.5, 2.5, 3.7, 4.9, 4.3, white)
for i in range(3):
    for j in range(5):
        box(-14 + j * 0.62, -11.97, 3.2 + i, 0.32, 0.1, 0.36, dark)
    box(-12.7, -9.5, 3.78 + i, 3.95, 5.1, 0.13, silver)
box(-12.7, -9.5, 6.8, 4, 5.7, 1, dark)
box(-12.7, -9.5, 7.8, 4.3, 6, 0.24, white)
for i in range(8):
    box(-14.5 + i * 0.52, -12.38, 6.8, 0.07, 0.09, 1, white)
box(-13, -9, 8, 0.22, 0.22, 2.5, white)
box(-13, -9, 9.8, 1.6, 0.22, 0.2, white)
for x in [-8, 6]:
    for a in [-1, 1]:
        for y in [-3.1, 0.7]:
            box(x + a * 2, y, 1, 1.6, 0.67, 0.65, dark)
            beam((x + a * 2, y, 1.65), (x + a * 1.05, y, 12), 0.49, orange)
        box(x + a * 1.1, -4.5, 12, 0.47, 19, 0.72, orange)
        box(x + a * 1.1, -4.5, 12.75, 0.16, 19, 0.14, white)
        beam((x + a * 1.1, -3, 12), (x + a * 0.75, -1, 18), 0.39, orange)
        for y in [-13.8, -8, 4.8]:
            beam((x + a * 0.75, -1, 18), (x + a * 1.1, y, 12.6), 0.075, "b1d6dd")
        for y in [-3, 0.7]:
            box(x, y, 7, 3.35, 0.53, 0.46, orange)
    box(x, -1, 18, 2.1, 0.65, 0.38, white)
    for i in range(19):
        box(x, i - 13.6, 12, 2.2, 0.14, 0.18, orange)
    box(x, 3, 12.7, 2.65, 3, 1.7, white)
    box(x, 3, 13.2, 2.72, 3.1, 0.6, blue)
    box(x, -8, 11.15, 2.7, 1.8, 0.84, dark)
    for i in [-1, 1]:
        box(x + i, -8, 9.4, 0.05, 0.05, 1.8, white)
    box(x, -8, 9.2, 3.6, 1, 0.33, gold)
for i in range(4):
    for j in range(5):
        for k in range(random.randint(1, 4)):
            container(4 + i * 4, 8.4 + j * 1.51, 1 + 1.46 * k, random.choice(colors))
for x in [-14, 0, 13]:
    box(x, 4.4, 1.46, 6, 1.72, 0.4, dark)
    box(x + 2.15, 4.4, 1.85, 1.66, 1.74, 1.7, white)
    box(x + 2.38, 4.4, 2.55, 1.28, 1.8, 0.74, dark)
    container(x - 1, 4.4, 1.88, random.choice(colors))
    for i in [-2.55, -1.7, 1, 2.45]:
        box(x + i, 4.4, 1, 0.63, 1.94, 0.72, dark)
box(-8, 12, 1, 19, 7, 5.8, white)
box(-8, 12, 6.7, 19.4, 7.5, 0.42, silver)
for i in range(32):
    box(-17 + i * 0.58, 12, 7.12, 0.08, 7.45, 0.1, white)
for i in range(6):
    x = -15.5 + i * 3
    box(x, 8.46, 1, 2.44, 0.15, 3.55, dark)
    box(x, 8.35, 1, 2, 0.18, 3, silver)
    for j in range(4):
        box(x, 8.23, 1.4 + j * 0.64, 2, 0.07, 0.08, dark)
    box(x, 8.3, 4.7, 1, 0.18, 0.28, orange)
box(-8, 8.46, 5.35, 19, 0.22, 0.95, blue)
for x in [-14, -9, -4]:
    box(x, 12, 7.2, 3, 3, 0.62, white)
    for i in range(9):
        box(x - 1.17 + i * 0.29, 12, 7.82, 0.16, 2.5, 0.09, dark)
mesh = b.data.meshes.new("Terminal")
mesh.from_pydata(vs, [], fs)
ob = b.data.objects.new("Terminal", mesh)
s.collection.objects.link(ob)
for m in materials.values():
    mesh.materials.append(m)
for f, i in zip(mesh.polygons, ids):
    f.material_index = i
mod = ob.modifiers.new("edge", "BEVEL")
mod.width = 0.035
mod.segments = 2
mod.use_clamp_overlap = False
b.ops.object.camera_add(location=(42, -64, 47))
cam = b.context.object
s.camera = cam
cam.rotation_euler = (
    (Vector((0, 0, 4)) - cam.location).to_track_quat("-Z", "Y").to_euler()
)
cam.data.type = "ORTHO"
cam.data.ortho_scale = 52
b.ops.object.light_add(type="SUN", location=(10, -5, 35))
l = b.context.object
l.rotation_euler = (0.65, -0.5, -0.4)
l.data.energy = 4
l.data.angle = 0.14
target = Path(__file__).resolve().parents[3] / ".local" / "terminal.png"
target.parent.mkdir(parents=True, exist_ok=True)
s.render.filepath = str(target)
b.ops.render.render(write_still=True)
