# The photographs on the packets at Pardon's: every food and every tool, modelled here and photographed in Cycles, one sheet
# (public/models/pardons_pics.webp, see-through round each). src/world/pardonsLabels.ts pastes them on the labels it draws; PIC there
# has the same order as FOODS and THINGS here. Nobody else's picture is in it.
#
#   blender --factory-startup --python tools/blender/pardons_pics.py -- [--only beans,pan] [--samples 96]
#
# The file in the game is this one saved again smaller (Pillow: quality 55, alpha_quality 60, method 6).
# FOODS are 160 x 112, six to a row; under them THINGS, 120 x 120, eight to a row. BLD_OUT: another folder to write to.

import bpy, bmesh, math, os, random, sys, time
from math import sin, cos, pi
from mathutils import Vector, Matrix, noise
import numpy as np

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.environ.get('BLD_OUT') or os.path.join(ROOT, 'public', 'models')
opt = lambda k, d: ARGS[ARGS.index(k) + 1] if k in ARGS else d
FW, FH, FN, TW, TN = 160, 112, 6, 120, 8

for o in list(bpy.data.objects): bpy.data.objects.remove(o)
sc = bpy.context.scene; coll = sc.collection
r = random.Random(4)


def lin(h):
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(f(((h >> s) & 255) / 255) for s in (16, 8, 0)) + (1,)


def mat(a, b=None, rough=0.45, scale=14.0, bump=0.0, metal=0.0, sss=0.0, coat=0.0, axis=None, lo=0.35, hi=0.65, bscale=None, clear=0.0):
    """Colour a, blotched with b (or running to b along an axis of the piece)."""
    m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    p = next(n for n in N if n.type == 'BSDF_PRINCIPLED'); I = p.inputs
    I['Roughness'].default_value = rough; I['Metallic'].default_value = metal; I['Coat Weight'].default_value = coat; I['Transmission Weight'].default_value = clear
    if sss: I['Subsurface Weight'].default_value = sss; I['Subsurface Radius'].default_value = (0.03, 0.015, 0.008); I['Subsurface Scale'].default_value = 1.0
    I['Base Color'].default_value = lin(a); tc = N.new('ShaderNodeTexCoord')
    if b is not None:
        ramp = N.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = lo; ramp.color_ramp.elements[1].position = hi
        ramp.color_ramp.elements[0].color = lin(a); ramp.color_ramp.elements[1].color = lin(b)
        if axis is None:
            n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 6; L.new(tc.outputs['Object'], n.inputs['Vector']); L.new(n.outputs[0], ramp.inputs[0])
        else: s = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Generated'], s.inputs[0]); L.new(s.outputs[axis], ramp.inputs[0])
        o = N.new('ShaderNodeObjectInfo'); h = N.new('ShaderNodeHueSaturation'); mr = N.new('ShaderNodeMapRange'); mr.inputs[3].default_value = 0.82; mr.inputs[4].default_value = 1.14
        L.new(o.outputs['Random'], mr.inputs[0]); L.new(mr.outputs[0], h.inputs['Value']); L.new(ramp.outputs[0], h.inputs['Color']); L.new(h.outputs[0], I['Base Color'])
    if bump:
        n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = bscale or scale * 2; n.inputs['Detail'].default_value = 5; L.new(tc.outputs['Object'], n.inputs['Vector'])
        k = N.new('ShaderNodeBump'); k.inputs['Strength'].default_value = bump; k.inputs['Distance'].default_value = 0.02; L.new(n.outputs[0], k.inputs['Height']); L.new(k.outputs[0], I['Normal'])
    return m


def add(me, m=None, at=(0, 0, 0), rot=(0, 0, 0), s=1.0, smooth=True, bevel=0.0):
    o = bpy.data.objects.new('p', me); coll.objects.link(o); o.location = at; o.rotation_euler = rot; o.scale = (s, s, s) if isinstance(s, (int, float)) else s
    if m and hasattr(me, 'materials') and not len(me.materials): me.materials.append(m)
    if smooth and hasattr(me, 'polygons'):
        for f in me.polygons: f.use_smooth = True
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = 0.7; w = o.modifiers.new('w', 'WEIGHTED_NORMAL')
    return o


def ball(sx=1, sy=1, sz=1, m=None, lump=0.0, freq=2.0, fn=None, sub=3):
    """A unit ball, squashed, lumpy, then bent by fn."""
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1); q = Vector((r.random() * 50, r.random() * 50, 0))
    for v in bm.verts:
        k = 1 + lump * noise.noise(v.co * freq + q); p = Vector((v.co.x * sx * k, v.co.y * sy * k, v.co.z * sz * k)); v.co = fn(p) if fn else p
    me = bpy.data.meshes.new('b'); bm.to_mesh(me); bm.free()
    if m: me.materials.append(m)
    return me


def lathe(prof, m=None, n=48, fn=None):
    """prof: (radius, height) from the bottom up."""
    V = [(a * cos(2 * pi * i / n), a * sin(2 * pi * i / n), z) for a, z in prof for i in range(n)]
    F = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(prof) - 1) for i in range(n)]
    me = bpy.data.meshes.new('l'); me.from_pydata([tuple(fn(Vector(v))) for v in V] if fn else V, [], F); me.validate(); me.update()
    if m: me.materials.append(m)
    return me


def box(x, y, z, m=None, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.01):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(x, y, z), verts=bm.verts); me = bpy.data.meshes.new('c'); bm.to_mesh(me); bm.free(); return add(me, m, at, rot, 1, True, bevel)


def tube(pts, rad, m, at=(0, 0, 0), rot=(0, 0, 0), closed=False, caps=True, s=1.0):
    """rad: one radius, or one for each point."""
    c = bpy.data.curves.new('t', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = 1.0; c.bevel_resolution = 5; c.resolution_u = 8; c.use_fill_caps = caps
    sp = c.splines.new('NURBS'); sp.points.add(len(pts) - 1); sp.use_cyclic_u = closed; sp.use_endpoint_u = not closed; sp.order_u = 4 if len(pts) > 3 else len(pts)
    for q, p, k in zip(sp.points, pts, rad if isinstance(rad, (list, tuple)) else [rad] * len(pts)): q.co = (*p, 1); q.radius = k
    c.materials.append(m); return add(c, None, at, rot, s, False)


def plate(outs, th, m, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.006):
    """A flat thing cut from sheet: outlines (the later ones holes), th thick, lying on z."""
    c = bpy.data.curves.new('s', 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'BOTH'; c.extrude = th / 2; c.bevel_depth = bevel; c.bevel_resolution = 2
    for o in outs:
        sp = c.splines.new('POLY'); sp.points.add(len(o) - 1); sp.use_cyclic_u = True
        for q, p in zip(sp.points, o): q.co = (p[0], p[1], 0, 1)
    c.materials.append(m); return add(c, None, (at[0], at[1], at[2] + th / 2), rot, 1, False)


def circ(x, y, a, n=28, a0=0, a1=2 * pi, b=None): return [(x + a * cos(a0 + (a1 - a0) * i / n), y + (b or a) * sin(a0 + (a1 - a0) * i / n)) for i in range(n + (1 if a1 - a0 < 6.28 else 0))]


def heap(meshes, n, rx, ry, h, s=1.0, under=None, z0=0.0, flat=False, tilt=pi):
    """n of them in a mound; under: what fills the middle of it."""
    if under: add(ball(rx * (0.8 if z0 == 0 else 0.93), ry * (0.8 if z0 == 0 else 0.93), h * (0.74 if z0 == 0 else 0.86), under), None, (0, 0, z0))
    for k in range(n):
        a = r.random() * 2 * pi; d = math.sqrt(r.random()); x, y = cos(a) * d * rx, sin(a) * d * ry; top = h * math.sqrt(max(0, 1 - (d * 0.97) ** 2))
        t = [(r.random() - 0.5) * tilt, (r.random() - 0.5) * tilt, r.random() * 6.3]
        if flat: t[0] = -y / ry * 0.7 + (r.random() - 0.5) * 0.7; t[1] = x / rx * 0.5 + (r.random() - 0.5) * 0.7
        add(meshes[k % len(meshes)], None, (x, y, z0 + max(0.012, top * (0.94 + 0.1 * r.random()))), t, s * (0.88 + r.random() * 0.24))


def bowl(k=0xe9e4d8):
    """0.86 across, its rim at 0.27."""
    m = mat(k, None, 0.18, coat=0.5)
    add(lathe([(0, 0.02), (0.17, 0.02), (0.18, 0), (0.2, 0.0), (0.21, 0.03), (0.32, 0.1), (0.4, 0.19), (0.43, 0.27), (0.42, 0.278), (0.405, 0.27), (0.37, 0.18), (0.3, 0.1), (0.18, 0.05), (0, 0.045)], m, 64), None, (0, 0, -0.05))


STEEL = lambda k=0xc8ccd0, q=0.25: mat(k, None, q, metal=1.0)
def bend(k): return lambda p: Vector((p.x, p.y, p.z + k * p.x * p.x))


# ── Food ─────────────────────────────────────────────────────────────────────
def grain_bowl(ms, n, s, under, h=0.12): bowl(); heap(ms, n, 0.375, 0.375, h, s, under, 0.185)
def flakes(): m = mat(0xd9973f, 0x9c5a1e, 0.6, 9, 0.5); grain_bowl([ball(1, 0.75, 0.09, m, 0.5, 1.6, bend(0.35)) for _ in range(6)], 190, 0.058, mat(0xb87a30))
def torus(R, a, m, n=26, k=12, lump=0.0): return lathe([(R + a * cos(2 * pi * j / k), a * sin(2 * pi * j / k) * (1 + lump * r.random())) for j in range(k + 1)], m, n)
def rings(): m = mat(0xcf9a55, 0xa66c2b, 0.75, 20, 0.5); grain_bowl([torus(1, 0.48, m) for _ in range(3)], 170, 0.034, mat(0xa87436))
def puffs(): m = mat(0xe6c67f, 0xc79a4c, 0.7, 12, 0.5); grain_bowl([ball(1, 0.95, 0.9, m, 0.3, 1.8) for _ in range(5)], 260, 0.034, mat(0xc79a4c))
def oats():
    m = mat(0xe8d5ad, 0xc4a876, 0.8, 12, 0.4); grain_bowl([ball(1, 0.7, 0.16, m, 0.35, 1.8, bend(0.2)) for _ in range(5)], 420, 0.03, mat(0xcdb485), 0.09)
    b = mat(0x3c4672, 0x23294d, 0.5, 8, 0.2)
    for k in range(9): a = k * 2.4; add(lathe([(0, -1), (0.6, -0.8), (1, -0.1), (0.85, 0.62), (0.5, 0.86), (0.42, 0.98), (0.33, 0.8), (0, 0.7)], b, 20), None, (cos(a) * 0.045 * math.sqrt(k), sin(a) * 0.045 * math.sqrt(k), 0.31), ((r.random() - 0.5) * 1.6, (r.random() - 0.5) * 1.6, 0), 0.037)
def rice(): m = mat(0xf6f2e6, 0xe2dcc8, 0.4, 8, sss=0.2); grain_bowl([ball(1, 0.32, 0.3, m, 0.1)], 900, 0.024, mat(0xd8d1bd), 0.12)
def soup():
    bowl(); add(lathe([(0, 0), (0.39, 0), (0.4, 0.004)], mat(0xb5491f, 0xcf6a2a, 0.12, 5, coat=0.6), 48), None, (0, 0, 0.178))
    for k, c, s in ((0, 0xd9812e, (0.034, 0.034, 0.02)), (1, 0x7d9340, (0.02, 0.02, 0.02)), (2, 0xe6d3a0, (0.045, 0.028, 0.018)), (3, 0xe0b840, (0.02, 0.016, 0.014))):
        m = mat(c, None, 0.25, sss=0.2)
        for _ in range(13): a = r.random() * 6.28; d = 0.35 * math.sqrt(r.random()); add(ball(*s, m, 0.2), None, (cos(a) * d, sin(a) * d, 0.182), (r.random(), r.random(), r.random() * 3))
def elbows():
    m = mat(0xe3b558, 0xd29a3c, 0.4, 6, sss=0.15); hole = mat(0x7a4d14, None, 0.9); ms = []
    n, k = 12, 10; V, F = [], []
    for i in range(n + 1):
        a = -1.25 + 2.5 * i / n
        for rad in (0.36, 0.25):
            for j in range(k): b = 2 * pi * j / k; q = 1 + rad * cos(b); V.append((q * cos(a) - 0.75, q * sin(a), rad * sin(b)))
    g = lambda i, l, j: i * 2 * k + l * k + j % k
    for i in range(n):
        for j in range(k): F += [(g(i, 0, j), g(i + 1, 0, j), g(i + 1, 0, j + 1), g(i, 0, j + 1)), (g(i, 1, j), g(i, 1, j + 1), g(i + 1, 1, j + 1), g(i + 1, 1, j))]
    for i in (0, n):
        for j in range(k): F.append((g(i, 0, j), g(i, 0, j + 1), g(i, 1, j + 1), g(i, 1, j)))
    me = bpy.data.meshes.new('e'); me.from_pydata(V, [], F); me.materials.append(m); heap([me], 210, 0.41, 0.29, 0.18, 0.055, hole)
def spaghetti():
    ms = [mat(c, None, 0.4, sss=0.1) for c in (0xe6bd62, 0xd9a94a, 0xedca7c)]
    for k in range(150):
        a = r.random() * 6.28; d = 0.055 * math.sqrt(r.random()); y, z = cos(a) * d, sin(a) * d + 0.06; f = 1.0 + 1.5 * r.random(); o = (r.random() - 0.5) * 0.05
        tube([(-0.44 + o, y * f, max(0.01, z * f * 0.8)), (-0.1, y, z), (0.1, y, z), (0.44 + o, y * f, max(0.01, z * f * 0.8))], 0.0062, ms[k % 3])
    add(lathe([(0.066, -0.045), (0.071, -0.04), (0.071, 0.04), (0.066, 0.045)], mat(0x8e2f26, None, 0.6), 40), None, (0, 0, 0.06), (0, pi / 2, 0))
def cracker():
    m = mat(0xe6c07c, 0xb87a34, 0.65, 5, 0.35, lo=0.45, hi=0.75, bscale=40); d = mat(0x7a4a18, None, 0.9)
    for k in range(6):
        t = (0.32 if k else 0.0); at = (-0.3 + k * 0.115, 0.06 * (k % 2) - 0.02, 0.03 + k * 0.021); ro = (0.05, -0.14, 0.12 * (k % 3) - 0.1 + k * 0.05); M = Matrix.Translation(at) @ Matrix.Rotation(ro[2], 4, 'Z') @ Matrix.Rotation(ro[1], 4, 'Y')
        box(0.33, 0.33, 0.024, m, at, (0, ro[1], ro[2]), 0.01)
        for i in range(-1, 2):
            for j in range(-1, 2): p = M @ Vector((i * 0.09, j * 0.09, 0.012)); add(ball(0.0075, 0.0075, 0.003, d, sub=2), None, p)
def cookie():
    m = mat(0xd6a05c, 0xa46a2e, 0.8, 5, 0.7, bscale=22); d = mat(0x3c2010, None, 0.3)
    for x, y, z, s, t in ((-0.23, 0.05, 0.035, 1, (0, 0, 0)), (0.2, 0.1, 0.035, 0.98, (0, 0, 2)), (0.02, -0.11, 0.085, 1.02, (0.16, 0.1, 1))):
        o = add(ball(0.215, 0.215, 0.042, m, 0.22, 2.5, sub=5), None, (x, y, z), t, s); M = Matrix.LocRotScale(Vector((x, y, z)), o.rotation_euler, None)
        for _ in range(15): a = r.random() * 6.28; q = 0.18 * math.sqrt(r.random()); add(ball(0.021, 0.018, 0.015, d, 0.4), None, M @ Vector((cos(a) * q, sin(a) * q, 0.041 * math.sqrt(max(0, 1 - (q / 0.215) ** 2)) + 0.002)), (r.random(), r.random(), r.random() * 6))
def pancake():
    m = mat(0xc47f38, 0xa8622a, 0.7, 4, 0.2); e = mat(0xecd09a, None, 0.7)
    for k in range(5): x, y = (r.random() - 0.5) * 0.04, (r.random() - 0.5) * 0.04; add(lathe([(0, 0), (0.33, 0), (0.36, 0.02), (0.36, 0.034)], e, 48), None, (x, y, k * 0.053)); add(lathe([(0.36, 0.03), (0.35, 0.048), (0.33, 0.054), (0, 0.054)], m, 48), None, (x, y, k * 0.053))
    add(ball(0.2, 0.17, 0.014, mat(0x6a2c08, None, 0.06, coat=1), 0.5, 1.5, sub=4), None, (0.02, -0.02, 0.268)); tube([(0.18, -0.14, 0.27), (0.25, -0.23, 0.255), (0.27, -0.265, 0.18), (0.27, -0.27, 0.1)], [0.03, 0.028, 0.02, 0.024], mat(0x6a2c08, None, 0.06, coat=1))
    box(0.11, 0.1, 0.04, mat(0xf6e294, None, 0.3, sss=0.4), (-0.02, 0, 0.295), (0.05, 0, 0.5), 0.012)
def beans(): m = mat(0x8e3f24, 0x5e2412, 0.22, 5, coat=0.5); heap([ball(1, 0.6, 0.55, m, 0.06, 1.5, lambda p: Vector((p.x, p.y + 0.35 * p.x * p.x, p.z)), 4)], 190, 0.4, 0.28, 0.17, 0.062, mat(0x4a1c0e))
def corn(): m = mat(0xf0c244, 0xe0a426, 0.25, 4, sss=0.25, coat=0.4); heap([ball(0.8, 0.62, 1, m, 0.08, 1.5, lambda p: Vector((p.x * (1 + 0.3 * p.z), p.y * (1 + 0.25 * p.z), p.z * (0.8 if p.z > 0 else 1)))) for _ in range(3)], 230, 0.42, 0.3, 0.19, 0.045, mat(0xb07a14))
def peas(): m = mat(0x86a544, 0x6b8c30, 0.28, 5, sss=0.25, coat=0.3); heap([ball(1, 1, 0.95, m, 0.05)], 210, 0.42, 0.3, 0.18, 0.044, mat(0x3f5a1c))
def greenbeans():
    ms = [mat(c, None, 0.3, sss=0.1, coat=0.3) for c in (0x6f8f3a, 0x85a24a, 0x5b7a2c)]; add(ball(0.27, 0.15, 0.08, mat(0x33491a)), None)
    for k in range(48): a = (r.random() - 0.5) * 1.1; x, y = (r.random() - 0.5) * 0.4, (r.random() - 0.5) * 0.38; z = 0.03 + 0.13 * max(0, 1 - (x / 0.4) ** 2 - (y / 0.26) ** 2) * (0.7 + r.random() * 0.4); L = 0.13 + r.random() * 0.03; c = (r.random() - 0.5) * 0.05; tube([(x - cos(a) * L, y - sin(a) * L, z), (x, y + c, z + 0.012), (x + cos(a) * L, y + sin(a) * L, z)], [0.021, 0.025, 0.021], ms[k % 3])
def calyx(at, s, m, n=5, tilt=(0, 0, 0)):
    for k in range(n): a = 6.28 * k / n + 0.3; o = add(ball(1, 0.26, 0.05, m, 0.1, 2, lambda p: Vector((p.x + 1, p.y * (1.15 - 0.55 * (p.x + 1)), p.z + 0.16 * (p.x + 1) ** 2))), None, at, (tilt[0], tilt[1], a), s)
def round_fruit(m, R, at, lobes=0, dip=0.16, rot=(0, 0, 0), squash=0.86):
    f = lambda p: Vector((p.x * (1 + lobes * abs(cos(2.5 * math.atan2(p.y, p.x)))), p.y * (1 + lobes * abs(cos(2.5 * math.atan2(p.y, p.x)))), p.z * squash - dip * math.exp(-(p.x ** 2 + p.y ** 2) / 0.06) * (1 if p.z > 0 else -0.6)))
    return add(ball(1, 1, 1, m, 0.02, 1, f, 5), None, at, rot, R)
def tomato():
    m = mat(0xc22a1a, 0xa81f14, 0.16, 2, sss=0.15, coat=0.7); g = mat(0x4c6b2a, None, 0.6)
    for x, y, R, t in ((-0.25, 0.06, 0.19, (0.3, -0.2, 0)), (0.25, 0.08, 0.185, (0.25, 0.25, 1)), (0.0, -0.09, 0.21, (0.45, 0, 2))):
        round_fruit(m, R, (x, y, R * 0.84), 0.05, 0.13, t); n = Matrix.LocRotScale(None, bpy.data.objects.new('x', None).rotation_euler.__class__(t), None) @ Vector((0, 0, 1)); q = Vector((x, y, R * 0.84)) + n * R * 0.76
        calyx(q, 0.062, g, 6, (t[0], t[1], 0)); tube([q, q + n * 0.03, q + n * 0.06], 0.008, g)
def peach():
    m = mat(0xe8993c, 0xc23f22, 0.5, 1.2, 0.05, sss=0.2, lo=0.42, hi=0.62, bscale=90); cut = lambda p: Vector((p.x, p.y - 0.12 * math.exp(-(p.x / 0.12) ** 2) * (1 if p.y > 0 else -1), p.z * 0.95))
    for x, y, R, z in ((-0.24, 0.08, 0.19, 0.5), (0.24, 0.07, 0.19, -0.6)): add(ball(1, 1, 1, m, 0.02, 1, cut, 5), None, (x, y, R * 0.94), (0.2, 0, pi + z), R)
    flesh = mat(0xf2b64a, 0xe59a34, 0.2, 3, sss=0.4, coat=0.5); st = mat(0x7a3d1e, 0x4e2210, 0.7, 12, 0.6)
    for x, y in ((-0.03, -0.13), (0.24, -0.2)): add(lathe([(0.0, -0.13), (0.1, -0.12), (0.165, -0.06), (0.18, 0.0), (0.172, 0.006), (0, 0.006)], flesh, 40), None, (x, y, 0.1), (0.75, 0.1, 0))
    add(ball(0.055, 0.045, 0.035, st, 0.2, 5), None, (-0.03, -0.134, 0.108), (0.75, 0, 0))
def apple():
    r1, g1 = mat(0xa82a20, 0xd08a3a, 0.2, 3, coat=0.6, lo=0.5, hi=0.78), mat(0xa9b84a, 0xc9c66a, 0.22, 3, coat=0.6); st = mat(0x4a3018, None, 0.8); lf = mat(0x55752e, None, 0.5)
    for x, y, m, R, t in ((-0.2, 0.05, r1, 0.21, 0.12), (0.2, 0.08, g1, 0.2, -0.15), (0.03, -0.15, r1, 0.2, 0.05)):
        f = lambda p: Vector((p.x * (1 + 0.1 * p.z), p.y * (1 + 0.1 * p.z), p.z * 0.92 - 0.34 * math.exp(-(p.x ** 2 + p.y ** 2) / 0.05) * (1 if p.z > 0 else -0.5))); add(ball(1, 1, 1, m, 0.03, 1, f, 5), None, (x, y, R * 0.9), (0.25, t, 0), R)
        tube([(x, y - 0.02, R * 1.45), (x + 0.005, y - 0.03, R * 1.85), (x + 0.03, y - 0.04, R * 2.15)], 0.007, st)
    add(ball(0.07, 0.03, 0.004, lf, 0, 1, bend(-2)), None, (0.1, -0.2, 0.42), (0.4, -0.3, 0.3))
def fish():
    m = mat(0xb9c5ca, 0x3b515f, 0.22, axis=2, metal=0.55, lo=0.45, hi=0.75, coat=0.4); fin = mat(0x5d7480, None, 0.35, metal=0.4)
    f = lambda p: Vector((p.x, p.y * (1 - 0.35 * max(0, p.x)) * (1 - max(0, p.x) ** 3 * 0.55), p.z * (1 - max(0, p.x) ** 2 * 0.8) * (1 - 0.15 * max(0, -p.x))))
    for x, y, s in ((0.0, 0.1, 0.95), (-0.02, -0.12, 1.0)):
        add(ball(0.4, 0.06, 0.115, m, 0, 1, None, 5).copy() if False else ball(1, 0.17, 0.3, m, 0, 1, f, 5), None, (x - 0.06, y, 0.13), (-1.05, 0, 0.06), 0.37 * s)
        T = Matrix.Translation((x - 0.06, y, 0.13)) @ Matrix.Rotation(0.06, 4, 'Z') @ Matrix.Rotation(-1.05, 4, 'X'); up = T.to_euler(); up2 = (T @ Matrix.Rotation(pi / 2, 4, 'X')).to_euler()
        plate([[(0.32, 0.012), (0.44, 0.13), (0.41, 0.0), (0.44, -0.13), (0.32, -0.012)]], 0.006, fin, T.translation, up2, 0.002)
        for o in ([(-0.02, 0.1), (0.08, 0.155), (0.13, 0.085)], [(0.03, -0.1), (0.1, -0.14), (0.13, -0.08)]): plate([o], 0.005, fin, T.translation, up2, 0.002)
        add(ball(0.017, 0.01, 0.017, mat(0x11161a, None, 0.05, coat=1)), None, T @ Vector((-0.285, -0.045, 0.02))); add(ball(0.023, 0.008, 0.023, mat(0xd9c98a, None, 0.2)), None, T @ Vector((-0.285, -0.041, 0.02)))
        tube([T @ Vector((-0.2, -0.05, 0.08)), T @ Vector((-0.17, -0.062, 0.0)), T @ Vector((-0.2, -0.05, -0.07))], 0.0035, mat(0x2d3d47))
def beets():
    m = mat(0x7a2136, 0x54122a, 0.18, 6, sss=0.2, coat=0.6); ring = mat(0xa8405a, None, 0.25)
    for k in range(17):
        a = k * 2.4; d = 0.082 * math.sqrt(k); x, y = cos(a) * d * 1.15, sin(a) * d * 0.8; R = 0.1 + 0.03 * r.random(); t = ((r.random() - 0.5) * 0.7, (r.random() - 0.5) * 0.7, 0); z = 0.03 + 0.12 * max(0, 1 - d * 2.6)
        o = add(lathe([(0, 0), (R * 0.95, 0), (R, 0.012), (R * 0.97, 0.024), (0, 0.025)], m, 32), None, (x, y, z), t); M = Matrix.LocRotScale(o.location, o.rotation_euler, None)
        for q in (0.35, 0.62, 0.85): add(torus(R * q, 0.0022, ring, 30, 5), None, M @ Vector((0, 0, 0.0245)), t)
def chips():
    m = mat(0xeccb74, 0xc48a34, 0.45, 3, 0.25, lo=0.45, hi=0.8, bscale=30, sss=0.1); ms = [ball(1, 0.78, 0.035, m, 0.12, 2, (lambda c: lambda p: Vector((p.x, p.y, p.z + c * (p.x ** 2 - p.y ** 2 * 0.8) + 0.05 * sin(6 * p.x + c * 9))))(0.2 + 0.25 * r.random()), 4) for _ in range(6)]
    heap(ms, 62, 0.4, 0.26, 0.2, 0.125, mat(0xa8752a), flat=True)
def rounds():
    m = mat(0xe2b65e, 0xb67f2e, 0.7, 7, 0.4, lo=0.4, hi=0.8, bscale=30); ms = []
    for _ in range(4):
        c = 0.25 * r.random(); f = lambda p, c=c: Vector((p.x, p.y, p.z + c * p.x * p.x - 0.12 * p.y))
        def tri(p):
            a = math.atan2(p.y, p.x) % (2 * pi / 3); k = 0.62 / max(0.62, cos(a - pi / 3)); return f(Vector((p.x * k * 1.2, p.y * k * 1.2, p.z)))
        ms.append(ball(1, 1, 0.045, m, 0.02, 2, tri, 4))
    heap(ms, 60, 0.4, 0.27, 0.2, 0.125, mat(0x96671f), flat=True)
def pretzel():
    m = mat(0x9a5420, 0x6b3410, 0.25, 6, coat=0.5); s = mat(0xf6f3ea, None, 0.4)
    P = [(-0.55, -0.62), (-0.3, -0.35), (0.12, 0.05), (0.62, 0.42), (0.78, 0.0), (0.35, -0.5), (0.0, -0.62), (-0.35, -0.5), (-0.78, 0.0), (-0.62, 0.42), (-0.12, 0.05), (0.3, -0.35), (0.55, -0.62)]
    P = [(x, -y) for x, y in P]
    for x, y, z, a, k in ((-0.24, 0.07, 0.03, 0.2, 0.25), (0.24, 0.09, 0.03, -0.3, 0.25), (0.0, -0.1, 0.075, 0.05, 0.27)):
        o = tube([(p[0], p[1], 0.1 * (i in (1, 2, 3)) + 0.02 * sin(i)) for i, p in enumerate(P)], [0.1] + [0.125] * 11 + [0.1], m, (x, y, z), (0.1, 0, a), s=k); M = Matrix.LocRotScale(Vector((x, y, z)), o.rotation_euler, Vector((k, k, k)))
        for _ in range(46): i = r.randrange(1, len(P) - 2); t = r.random(); q = Vector(P[i]).lerp(Vector(P[i + 1]), t) * 0.93; j = (r.random() - 0.5) * 0.12; add(ball(0.008, 0.007, 0.006, s, 0.4, sub=1), None, M @ Vector((q.x + j, q.y + j * 0.5, 0.115 + 0.08 * (i in (2, 3)))), (r.random(), r.random(), r.random()), 1, False)
def popcorn():
    m = mat(0xfdf8e6, 0xf1dc9e, 0.75, 6, 0.4, sss=0.3, lo=0.5, hi=0.8); ms = []
    for _ in range(6):
        bm = bmesh.new()
        for k in range(8): a, b = r.random() * 6.28, r.random() * 3.1; bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.42 + 0.3 * r.random(), matrix=Matrix.Translation((0.62 * cos(a) * sin(b), 0.62 * sin(a) * sin(b), 0.55 * cos(b))))
        for v in bm.verts: v.co *= 1 + 0.14 * noise.noise(v.co * 3.2)
        me = bpy.data.meshes.new('pc'); bm.to_mesh(me); bm.free(); me.materials.append(m); ms.append(me)
    heap(ms, 120, 0.41, 0.29, 0.2, 0.05, mat(0xd9b76a))
def curls():
    m = mat(0xe08a20, 0xc9660e, 0.85, 14, 0.9, bscale=40); add(ball(0.3, 0.2, 0.13, mat(0x8a4608)), None)
    for k in range(105):
        a = r.random() * 6.28; d = math.sqrt(r.random()); x, y = cos(a) * d * 0.4, sin(a) * d * 0.27; z = 0.03 + 0.16 * math.sqrt(max(0, 1 - d * d)); q = r.random() * 6.28; c = 0.055
        tube([(cos(t) * c, sin(t) * c, 0.01 * sin(t * 2)) for t in (0, 0.6, 1.2, 1.8, 2.4)], [0.02, 0.026, 0.027, 0.025, 0.02], m, (x, y, z), ((r.random() - 0.5) * 1.6, (r.random() - 0.5) * 1.6, q))
def pickle():
    m = mat(0x7d8d3a, 0x56682a, 0.2, 5, coat=0.6, sss=0.1); w = mat(0x9aa64e, None, 0.3)
    for k in range(6):
        x = -0.36 + k * 0.145; y, a = (r.random() - 0.5) * 0.06, (r.random() - 0.5) * 0.25; f = lambda p: Vector((p.x * (1 + 0.1 * noise.noise(p * 9)), p.y + 0.0, p.z * (1 + 0.1 * noise.noise(p * 9)))); o = add(ball(0.066, 0.235, 0.066, m, 0.16, 3.2, None, 5), None, (x, y, 0.066 + 0.02 * (k % 2)), (0, 0, a)); M = Matrix.LocRotScale(o.location, o.rotation_euler, None)
        for _ in range(28): t, b = r.random() * 3.14, (r.random() - 0.5) * 2.4; add(ball(0.007, 0.007, 0.006, w, sub=1), None, M @ Vector((0.066 * cos(t) * cos(b), 0.235 * sin(b), 0.067 * sin(t) * cos(b))))
def jam():
    m = mat(0xb81f22, 0x8c1218, 0.16, 3, sss=0.2, coat=0.7); sd = mat(0xe3c068, None, 0.5); g = mat(0x567a2c, None, 0.5)
    for x, y, R, t in ((-0.29, 0.06, 0.13, (0.5, 1.3, 0)), (0.28, 0.07, 0.13, (0.4, -1.3, 0)), (-0.02, 0.1, 0.14, (0.25, 0.2, 0)), (0.12, -0.13, 0.135, (0.9, 0.7, 0)), (-0.15, -0.13, 0.135, (0.8, -0.9, 0))):
        f = lambda p: Vector((p.x * (1 + 0.25 * p.z - 0.2 * p.z * p.z), p.y * (1 + 0.25 * p.z - 0.2 * p.z * p.z), p.z * (1.25 if p.z < 0 else 0.8))); at = Vector((x, y, R * 0.9)); add(ball(1, 1, 1, m, 0.04, 1.5, f, 4), None, at, t, R); M = Matrix.LocRotScale(at, bpy.data.objects.new('x', None).rotation_euler.__class__(t), Vector((R, R, R)))
        for k in range(75): u = 1 - 2 * (k + 0.5) / 75; q = math.sqrt(1 - u * u); p = f(Vector((q * cos(k * 2.4), q * sin(k * 2.4), u))); add(ball(0.0045, 0.0045, 0.006, sd, sub=1), None, M @ p, t)
        n = (M.to_3x3() @ Vector((0, 0, 1))).normalized(); calyx(at + n * R * 0.78, 0.05, g, 7, (t[0], t[1], 0))
def coffee():
    m = mat(0x4a2a16, 0x2c170a, 0.28, 5, coat=0.35); f = lambda p: Vector((p.x, p.y, p.z * (1 if p.z < 0 else 0.45) - (0.3 * math.exp(-((p.y - 0.12 * sin(3 * p.x)) / 0.13) ** 2) if p.z > 0 else 0))); heap([ball(1, 0.68, 0.55, m, 0.04, 1.5, f, 4)], 190, 0.42, 0.3, 0.19, 0.056, mat(0x180b05))
def peanut():
    m = mat(0xcf9e5e, 0xa87438, 0.8, 9, 0.7, bscale=16); n = mat(0xb5702f, 0x94531f, 0.5, 8)
    P = [(0, -1.0), (0.3, -0.95), (0.5, -0.7), (0.54, -0.45), (0.4, -0.1), (0.38, 0.05), (0.52, 0.35), (0.57, 0.6), (0.48, 0.85), (0.28, 1.02), (0.0, 1.06)]
    ms = [lathe(P, m, 24, lambda v: Vector((v.x * (1 + 0.05 * sin(9 * math.atan2(v.y, v.x)) * abs(sin(v.z * 9))), v.y * (1 + 0.05 * sin(9 * math.atan2(v.y, v.x)) * abs(sin(v.z * 9))), v.z)))]
    for k in range(46): a = k * 2.4; d = math.sqrt((k + 0.5) / 46); x, y = cos(a) * d * 0.4, sin(a) * d * 0.27; add(ms[0], None, (x, y, 0.045 + 0.15 * math.sqrt(max(0, 1 - d * d))), (pi / 2 + (r.random() - 0.5) * 0.7, (r.random() - 0.5) * 0.7, r.random() * 6.3), 0.095)
    add(ball(0.26, 0.15, 0.1, mat(0x6e4418)), None); heap([ball(1, 0.72, 0.7, n)], 14, 0.46, 0.33, 0.02, 0.033)
def bread():
    m = mat(0x5e2f16, 0x43200e, 0.65, 8, 0.3); c = mat(0xa8683a, 0x7d4520, 0.95, 16, 0.8, bscale=30)
    add(lathe([(0, 0), (0.15, 0), (0.17, 0.02), (0.17, 0.3), (0.15, 0.33), (0, 0.335)], m, 48), None, (-0.06, 0.1, 0.17), (0, -pi / 2, 0.0))
    for k, x in enumerate((0.02, 0.12, 0.25)): t = 0.3 + 0.42 * k; add(lathe([(0, 0), (0.158, 0), (0.17, 0.008), (0.17, 0.03), (0.158, 0.038)], m, 48), None, (x, 0.02 - k * 0.07, 0.165 - 0.035 * k), (0, pi / 2 - t, -0.5)); add(lathe([(0, 0.039), (0.156, 0.039)], c, 48), None, (x, 0.02 - k * 0.07, 0.165 - 0.035 * k), (0, pi / 2 - t, -0.5))
def muffin():
    cup = mat(0xd9c9a4, None, 0.7); t = mat(0xcf9246, 0x99591e, 0.75, 6, 0.6, bscale=16); b = mat(0x39406b, 0x262a4a, 0.5)
    for x, y in ((-0.25, 0.07), (0.25, 0.09), (0.0, -0.12)):
        add(lathe([(0, 0), (0.1, 0), (0.15, 0.15)], cup, 72, lambda v: Vector((v.x * (1 + 0.05 * sin(24 * math.atan2(v.y, v.x))), v.y * (1 + 0.05 * sin(24 * math.atan2(v.y, v.x))), v.z))), None, (x, y, 0)); add(ball(0.18, 0.18, 0.11, t, 0.16, 3, None, 5), None, (x, y, 0.17))
        for k in range(9): a = k * 2.4; d = 0.05 * math.sqrt(k); add(ball(0.019, 0.019, 0.019, b), None, (x + cos(a) * d, y + sin(a) * d, 0.17 + 0.108 * math.sqrt(max(0, 1 - (d / 0.18) ** 2))))


# ── Things ───────────────────────────────────────────────────────────────────
WOOD = lambda a=0xa9763c, b=0x7c4f22: mat(a, b, 0.4, 7, coat=0.3)
def pan():
    b = mat(0x24262a, None, 0.35, coat=0.2); add(lathe([(0, 0), (0.24, 0), (0.28, 0.02), (0.33, 0.09), (0.342, 0.095), (0.338, 0.088), (0.275, 0.03), (0.24, 0.014), (0, 0.014)], b, 72), None, (-0.1, 0, 0)); add(lathe([(0, 0.0145), (0.235, 0.0145)], mat(0x3a3c41, None, 0.22, coat=0.5), 64), None, (-0.1, 0, 0))
    tube([(0.2, -0.13, 0.08), (0.3, -0.19, 0.11), (0.42, -0.26, 0.13), (0.5, -0.31, 0.125)], [0.016, 0.02, 0.026, 0.02], mat(0x1a1b1d, None, 0.45)); add(torus(0.34, 0.005, STEEL(), 72, 8), None, (-0.1, 0, 0.094))
def lamp():
    g = mat(0x3f6a76, 0x28505c, 0.1, 3, coat=0.8); add(lathe([(0, 0), (0.12, 0), (0.13, 0.015), (0.1, 0.03), (0.13, 0.07), (0.17, 0.16), (0.165, 0.24), (0.1, 0.32), (0.045, 0.36), (0.035, 0.4)], g, 56), None, (0, 0, 0)); add(lathe([(0.02, 0.38), (0.03, 0.4), (0.016, 0.42), (0.016, 0.5)], STEEL(0xb99a5a), 24), None)
    sh = mat(0xefe0bb, 0xe6d3a6, 0.9, 30, 0.2); add(lathe([(0.29, 0.44), (0.17, 0.8)], sh, 72), None); add(lathe([(0.288, 0.452), (0.294, 0.45), (0.294, 0.438), (0.288, 0.436)], mat(0xc9b283), 72), None); add(lathe([(0.17, 0.79), (0.176, 0.79), (0.176, 0.802), (0.168, 0.803)], mat(0xc9b283), 72), None)
def mugs():
    for x, y, a, b in ((-0.2, 0.06, 0xded8ca, 0xc9c1ae), (0.17, -0.05, 0x4f6f80, 0x3a5766)):
        m = mat(a, b, 0.2, 8, coat=0.6); add(lathe([(0, 0), (0.13, 0), (0.155, 0.02), (0.165, 0.1), (0.16, 0.27), (0.167, 0.32), (0.163, 0.327), (0.15, 0.315), (0.145, 0.1), (0.13, 0.04), (0, 0.035)], m, 56), None, (x, y, 0)); add(lathe([(0.1652, 0.06), (0.1662, 0.1), (0.1652, 0.125)], mat(0x8a5a38, None, 0.5), 56), None, (x, y, 0))
        tube([(x + 0.14, y - 0.06, 0.26), (x + 0.27, y - 0.1, 0.26), (x + 0.28, y - 0.1, 0.12), (x + 0.14, y - 0.06, 0.08)], 0.02, m)
def bins():
    m = mat(0xc9d8de, None, 0.2, clear=0.35); lid = mat(0x3f6880, None, 0.35)
    for k in range(3): z = k * 0.235; box(0.6, 0.4, 0.2, m, (0, 0, z + 0.1), bevel=0.03); box(0.66, 0.46, 0.03, lid, (0, 0, z + 0.215), bevel=0.012); box(0.12, 0.02, 0.05, lid, (0, -0.22, z + 0.19), bevel=0.008); box(0.2, 0.004, 0.08, mat(0xf4f1e8), (-0.15, -0.201, z + 0.09), bevel=0)
def plates():
    m = mat(0xf0ece2, None, 0.12, coat=0.7); b = mat(0x3f5f78, None, 0.2, coat=0.5); P = [(0, 0), (0.17, 0), (0.18, 0.01), (0.3, 0.045), (0.303, 0.052), (0.18, 0.02), (0.16, 0.013), (0, 0.013)]
    for k in range(6): add(lathe(P, m, 72), None, (0, 0, k * 0.02)); add(torus(0.292, 0.0035, b, 72, 6), None, (0, 0, k * 0.02 + 0.049))
    add(lathe([(0, 0), (0.09, 0), (0.1, 0.03), (0.17, 0.12), (0.175, 0.125), (0.168, 0.12), (0.09, 0.02), (0, 0.016)], m, 64), None, (0, 0, 0.115)); add(torus(0.172, 0.0035, b, 72, 6), None, (0, 0, 0.238))
def toaster():
    s = STEEL(0xd6d9db, 0.18); k = mat(0x1d1e21, None, 0.35); box(0.56, 0.3, 0.34, s, (0, 0, 0.2), bevel=0.07); box(0.58, 0.31, 0.05, k, (0, 0, 0.035), bevel=0.015)
    for y in (-0.06, 0.06): box(0.42, 0.05, 0.01, k, (0, y, 0.369), bevel=0); box(0.33, 0.032, 0.2, mat(0xc98c46, 0x9c5f22, 0.9, 10, 0.4), (0, y, 0.4), bevel=0.016)
    box(0.04, 0.09, 0.03, k, (0.3, 0, 0.27), bevel=0.01); add(lathe([(0, 0), (0.03, 0), (0.03, 0.025), (0, 0.028)], k, 24), None, (0.18, -0.15, 0.13), (pi / 2, 0, 0))
def kettle():
    m = mat(0x9c2f22, None, 0.12, coat=0.8); k = mat(0x1d1e21, None, 0.35); add(lathe([(0, 0), (0.24, 0), (0.27, 0.03), (0.275, 0.1), (0.24, 0.21), (0.16, 0.29), (0.12, 0.305), (0.118, 0.315), (0.09, 0.335), (0, 0.345)], m, 64), None); add(ball(0.03, 0.03, 0.027, k), None, (0, 0, 0.37))
    tube([(0.2, 0, 0.14), (0.3, 0, 0.2), (0.35, 0, 0.29), (0.38, 0, 0.31)], [0.05, 0.036, 0.026, 0.024], m); tube([(-0.17, 0, 0.27), (-0.22, 0, 0.42), (-0.1, 0, 0.56), (0.1, 0, 0.56), (0.2, 0, 0.44), (0.17, 0, 0.27)], [0.01, 0.012, 0.022, 0.022, 0.012, 0.01], k); add(torus(0.27, 0.006, STEEL(), 64, 8), None, (0, 0, 0.03))
def clock():
    add(torus(0.37, 0.035, WOOD(0x7a4c26, 0x55310f), 80, 14), None, (0, 0, 0.03)); add(lathe([(0, 0.02), (0.36, 0.02)], mat(0xf6f1e4, None, 0.5), 64), None); k = mat(0x1f1d1a, None, 0.4)
    for i in range(60): a = i * pi / 30; box(0.012 if i % 5 == 0 else 0.005, 0.05 if i % 5 == 0 else 0.02, 0.003, k, (sin(a) * 0.31, cos(a) * 0.31, 0.022), (0, 0, -a), 0)
    box(0.02, 0.19, 0.004, k, (sin(-1.05) * 0.08, cos(-1.05) * 0.08, 0.03), (0, 0, 1.05), 0); box(0.014, 0.29, 0.004, k, (sin(0.55) * 0.12, cos(0.55) * 0.12, 0.035), (0, 0, -0.55), 0); box(0.005, 0.3, 0.003, mat(0xa22a22), (sin(2.6) * 0.1, cos(2.6) * 0.1, 0.04), (0, 0, -2.6), 0); add(ball(0.016, 0.016, 0.01, k), None, (0, 0, 0.04))
def along(prof, m, at, rot, n=40, fn=None): return add(lathe(prof, m, n, fn), None, at, rot)
def screwdriver():
    R = (pi / 2, 0, -0.75); f = lambda v: Vector((v.x * (1 - 0.1 * max(0, cos(6 * math.atan2(v.y, v.x))) * (0.05 < v.z < 0.33)), v.y * (1 - 0.1 * max(0, cos(6 * math.atan2(v.y, v.x))) * (0.05 < v.z < 0.33)), v.z)); M = Matrix.Rotation(-0.75, 4, 'Z') @ Matrix.Rotation(pi / 2, 4, 'X')
    at = lambda z: M @ Vector((0, 0, z)) + Vector((0, 0, 0.075)); along([(0, 0), (0.05, 0.004), (0.068, 0.04), (0.072, 0.12), (0.066, 0.25), (0.05, 0.33), (0.058, 0.37), (0.04, 0.4), (0, 0.4)], mat(0xb02a1e, None, 0.15, coat=0.7), at(0.06), R, 60, f); along([(0.0732, 0.02), (0.0735, 0.05)], mat(0x1d1e21), at(0.06), R)
    along([(0.018, 0), (0.018, 0.4), (0.024, 0.44), (0.02, 0.47)], STEEL(), at(-0.42), R, 24); along([(0.0, -0.0), (0.016, 0.002), (0.02, 0.03)], STEEL(0x7d8387), at(-0.445), R, 4)
def tape():
    y = mat(0xd9a622, None, 0.3, coat=0.4); k = mat(0x1d1e21, None, 0.5); box(0.44, 0.42, 0.2, y, (-0.05, 0.03, 0.1), bevel=0.09); add(lathe([(0, 0.2), (0.15, 0.2), (0.16, 0.212), (0.13, 0.216), (0, 0.216)], k, 48), None, (-0.04, 0.05, 0)); add(lathe([(0, 0.217), (0.11, 0.217)], mat(0xe9e2c8), 48), None, (-0.04, 0.05, 0)); box(0.2, 0.07, 0.205, k, (-0.09, -0.16, 0.1), bevel=0.03)
    b = mat(0xf2e27a, None, 0.35); box(0.3, 0.012, 0.09, b, (0.28, -0.16, 0.09), bevel=0); box(0.012, 0.03, 0.1, STEEL(), (0.432, -0.165, 0.085), bevel=0.003)
    box(0.3, 0.075, 0.004, b, (0.29, -0.2, 0.05), (0.5, 0, 0), 0); [box(0.004, 0.04 if i % 4 else 0.07, 0.002, k, (0.16 + i * 0.018, -0.203 - 0.0, 0.0535), (0.5, 0, 0), 0) for i in range(15)]
def hooks():
    m = STEEL(0xcaa75c, 0.22)
    for i in range(6): x, y = (i % 3 - 1) * 0.29, (0.22 if i < 3 else -0.2); tube([(x, y + 0.17, 0.03), (x, y + 0.05, 0.03), (x, y - 0.03, 0.03), (x - 0.005, y - 0.11, 0.03), (x - 0.06, y - 0.135, 0.03), (x - 0.115, y - 0.11, 0.03), (x - 0.12, y - 0.045, 0.03)], 0.017, m); add(torus(0.024, 0.009, m, 24, 8), None, (x, y + 0.05, 0.03), (pi / 2, 0, 0)); [add(torus(0.014, 0.006, m, 14, 6), None, (x, y + 0.08 + j * 0.016, 0.03), (pi / 2 + 0.2, 0, 0)) for j in range(6)]
def bits():
    m = STEEL(0x8d9296, 0.3); d = STEEL(0xb59a55, 0.3)
    for k in range(7):
        R = 0.03 - k * 0.0028; L = 0.78 - k * 0.075; x = -0.36 + k * 0.12; V, F = [], []; n, st = 14, 70
        for j in range(st + 1):
            z = L * j / st; tw = z * 17; tip = min(1, (L - z) / (R * 1.2) + 0.03); sh = z < L * 0.32
            for i in range(n): a = 2 * pi * i / n; q = R * tip * (1 if sh else 0.62 + 0.38 * abs(cos(a)) ** 0.5); V.append((x + q * cos(a + tw), -0.4 + z, 0.035 + q * sin(a + tw)))
        F = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(st) for i in range(n)]; me = bpy.data.meshes.new('bit'); me.from_pydata(V, [], F); add(me, d if k % 2 else m)
def padlock():
    b = STEEL(0xc79f45, 0.25); box(0.52, 0.42, 0.18, b, (0, -0.16, 0.1), bevel=0.035); s = STEEL(0xd5d8da, 0.12); tube([(-0.16, 0.02, 0.1), (-0.16, 0.2, 0.1), (-0.16, 0.36, 0.1), (0, 0.45, 0.1), (0.16, 0.36, 0.1), (0.16, 0.2, 0.1), (0.16, 0.02, 0.1)], 0.042, s)
    k = mat(0x17130c, None, 0.6); add(lathe([(0, 0), (0.035, 0)], k, 32), None, (0, -0.13, 0.1915)); box(0.026, 0.1, 0.002, k, (0, -0.18, 0.191), bevel=0); add(torus(0.075, 0.004, b, 48, 6), None, (0, -0.15, 0.19)); [box(0.46, 0.004, 0.003, mat(0x7a5c1e), (0, y, 0.1905), bevel=0) for y in (0.0, 0.015, -0.32, -0.335)]
def pliers():
    m = mat(0xa8281e, None, 0.3, coat=0.4); s = STEEL(0x9ba1a5, 0.3)
    for d in (-1, 1):
        tube([(d * 0.03, 0.08, 0.05), (d * 0.09, -0.02, 0.05), (d * 0.15, -0.2, 0.05), (d * 0.12, -0.46, 0.05)], [0.036, 0.04, 0.04, 0.034], m)
        plate([[(d * x, y) for x, y in ((-0.05, 0.05), (0.06, 0.06), (0.09, 0.14), (0.075, 0.26), (0.035, 0.46), (0.004, 0.46), (0.004, 0.2), (-0.03, 0.16))]], 0.06 if d > 0 else 0.05, s, (0, 0, 0.02 + 0.004 * d))
    add(lathe([(0, 0), (0.05, 0), (0.05, 0.02), (0.04, 0.026), (0, 0.026)], STEEL(0xc8ccd0, 0.2), 32), None, (0, 0.1, 0.08)); [box(0.055, 0.004, 0.004, mat(0x303336), (0, 0.22 + k * 0.018, 0.084), bevel=0) for k in range(12)]
def hinge():
    s = STEEL(0xc9ad6b, 0.28); k = STEEL(0x8d7437, 0.3)
    for d in (-1, 1):
        plate([[(d * 0.03, -0.32), (d * 0.36, -0.32), (d * 0.36, 0.32), (d * 0.03, 0.32)]] , 0.022, s, bevel=0.006)
        for x, y in ((0.2, -0.22), (0.26, 0), (0.2, 0.22)): add(lathe([(0, 0), (0.026, 0), (0.042, 0.012)], k, 24), None, (d * x, y, 0.0262)); add(torus(0.042, 0.004, k, 28, 6), None, (d * x, y, 0.028)); box(0.05, 0.008, 0.002, mat(0x2c2414), (d * x, y, 0.028), (0, 0, x * 7), 0)
    for j in range(5): along([(0, 0), (0.036, 0), (0.038, 0.004), (0.038, 0.12), (0.036, 0.124), (0, 0.124)], s, (0, 0.314 - j * 0.127, 0.035), (pi / 2, 0, 0), 28)
def brush():
    w = WOOD(0xc08a4c, 0x94602a); plate([[(-0.05, 0.48), (0.05, 0.48), (0.062, 0.4), (0.04, 0.22), (0.055, 0.12), (0.19, 0.06), (0.19, 0.02), (-0.19, 0.02), (-0.19, 0.06), (-0.055, 0.12), (-0.04, 0.22), (-0.062, 0.4)], circ(0, 0.43, 0.016)], 0.05, w, (0, 0, 0.02), bevel=0.02); box(0.42, 0.13, 0.085, STEEL(0xd0d3d5, 0.22), (0, -0.03, 0.05), bevel=0.01)
    for x in (-0.15, 0.15): add(ball(0.012, 0.012, 0.005, STEEL(0x8a8f93)), None, (x, -0.03, 0.093))
    ms = [mat(c, None, 0.6) for c in (0xc9b48c, 0xb09a70, 0x8e7850)]
    for k in range(420): x, z = (r.random() - 0.5) * 0.39, 0.015 + r.random() * 0.07; L = 0.33 + r.random() * 0.02 - 0.05 * abs(x) ; tube([(x, -0.08, z), (x * 1.03, -0.25, z), (x * 1.06 + (r.random() - 0.5) * 0.01, -0.09 - L, z)], [0.0045, 0.0045, 0.002], ms[k % 3])
def bulb():
    add(lathe([(0.075, 0), (0.085, 0.06), (0.14, 0.16), (0.19, 0.27), (0.195, 0.36), (0.165, 0.46), (0.1, 0.525), (0.04, 0.545), (0, 0.548)], mat(0xfbf7ea, None, 0.12, sss=0.5, coat=0.6), 64), None, (0, 0, 0.17)); add(lathe([(0.072, 0.1), (0.078, 0.13), (0.09, 0.2), (0.088, 0.21)], mat(0xe2ded2, None, 0.4), 48), None); s = STEEL(0xb9bdc1, 0.25)
    add(lathe([(0.0, 0.0), (0.02, 0.0), (0.03, 0.012), (0.06, 0.022)] + [(0.07 + 0.006 * sin(k * pi / 2), 0.025 + k * 0.0065) for k in range(13)], s, 40), None)
def wrench():
    s = STEEL(0xc4c9cd, 0.2); a0 = 0.6; jaw = [(0.115 * cos(t) , 0.36 + 0.115 * sin(t)) for t in [pi * 0.5 + 0.55 + (2 * pi - 1.1) * i / 26 for i in range(27)]]; jaw += [(0.055, 0.42), (0.052, 0.34), (0.0, 0.315), (-0.052, 0.34), (-0.055, 0.42)]
    M = Matrix.Rotation(-0.7, 2); T = lambda o: [tuple(M @ Vector(p)) for p in o]; P = (0, 0, -0.0); plate([T([(-0.035, -0.32), (0.035, -0.32), (0.045, 0.3), (-0.045, 0.3)])], 0.035, s, (0, 0, 0.012), bevel=0.012); plate([T(jaw)], 0.055, s, bevel=0.008); plate([T(circ(0, -0.36, 0.1)), T(circ(0, -0.36, 0.058, 12))], 0.055, s, bevel=0.008)
    plate([T([(-0.02, -0.2), (0.02, -0.2), (0.025, 0.2), (-0.025, 0.2)])], 0.002, STEEL(0x8d9296, 0.45), (0, 0, 0.055), bevel=0)
def drill():
    g = mat(0x4f6b3c, None, 0.4, coat=0.2); k = mat(0x1f2023, None, 0.55); X = (0, pi / 2, 0); add(lathe([(0, 0), (0.08, 0), (0.1, 0.02), (0.105, 0.3), (0.095, 0.36), (0.07, 0.4), (0, 0.4)], g, 48), None, (-0.12, 0, 0.55), X); add(lathe([(0.106, 0.04), (0.109, 0.05), (0.109, 0.1), (0.106, 0.11)], k, 48), None, (-0.12, 0, 0.55), X)
    along([(0.07, 0), (0.072, 0.07), (0.05, 0.11), (0.03, 0.13), (0, 0.13)], k, (-0.12, 0, 0.55), (0, -pi / 2, 0)); along([(0.01, 0), (0.01, 0.2), (0.0, 0.215)], STEEL(), (-0.24, 0, 0.55), (0, -pi / 2, 0), 12)
    tube([(0.1, 0, 0.5), (0.12, 0, 0.38), (0.13, 0, 0.26), (0.15, 0, 0.12)], [0.07, 0.056, 0.056, 0.065], g); tube([(0.1, 0, 0.44), (0.17, 0, 0.36), (0.18, 0, 0.26), (0.19, 0, 0.14)], [0.035, 0.036, 0.036, 0.035], k); box(0.3, 0.17, 0.1, k, (0.13, 0, 0.06), bevel=0.025); box(0.2, 0.172, 0.03, g, (0.13, 0, 0.08), bevel=0.005); box(0.05, 0.035, 0.07, mat(0xb03a22), (0.045, 0, 0.4), (0, 0.2, 0), 0.012)
def saw():
    M = Matrix.Rotation(0.32, 2); T = lambda o: [tuple(M @ Vector(p)) for p in o]; t = []
    for i in range(34): x = 0.2 - i * 0.0195; y = -0.13 + 0.0 * i; t += [(x, y), (x - 0.014, y - 0.02)]
    plate([T([(-0.48, -0.1), (-0.48, -0.05), (0.2, 0.12), (0.24, 0.12), (0.24, -0.13)] + t)], 0.006, STEEL(0xd2d6d9, 0.22), (0, 0, 0.03), bevel=0.001); w = WOOD(0xb57f40, 0x8a5626)
    plate([T([(0.17, 0.14), (0.3, 0.17), (0.4, 0.15), (0.43, 0.09), (0.4, 0.02), (0.41, -0.09), (0.44, -0.15), (0.39, -0.2), (0.28, -0.19), (0.2, -0.14), (0.24, -0.02)]), T([(0.29, 0.08), (0.34, 0.08), (0.345, 0.0), (0.35, -0.1), (0.3, -0.12), (0.275, -0.02)])], 0.05, w, (0, 0, 0.008), bevel=0.014)
    for p in ((0.235, 0.09), (0.25, -0.09)): q = T([p])[0]; add(lathe([(0, 0), (0.014, 0), (0.012, 0.005), (0, 0.006)], STEEL(0xcaa75c), 20), None, (*q, 0.078))
def plug():
    w = mat(0xf1ece0, None, 0.25, coat=0.4); k = mat(0x17130f); box(0.5, 0.78, 0.04, w, (0, 0, 0.02), bevel=0.02)
    for s in (-1, 1):
        y = s * 0.18; add(lathe([(0, 0.05), (0.13, 0.05), (0.14, 0.04)], w, 48), None, (0, y, 0)); add(torus(0.14, 0.004, mat(0xc6c0b2), 48, 6), None, (0, y, 0.0405))
        for x, h in ((-0.05, 0.075), (0.05, 0.06)): box(0.016, h, 0.002, k, (x, y + 0.03, 0.0505), bevel=0)
        add(lathe([(0, 0), (0.02, 0)], k, 24), None, (0, y - 0.065, 0.0515))
    add(lathe([(0, 0.04), (0.022, 0.04), (0.018, 0.047), (0, 0.048)], STEEL(), 24), None); box(0.034, 0.005, 0.001, k, (0, 0, 0.0486), (0, 0, 0.6), 0)
def keys():
    for i, (x, a, c) in enumerate(((-0.26, 0.12, 0xc7a24a), (0.0, -0.03, 0xc9ccce), (0.26, -0.14, 0xb98f3e))):
        M = Matrix.Rotation(a, 2); T = lambda o: [tuple(M @ Vector(p) + Vector((x, 0))) for p in o]; bl = [(-0.035, 0.1), (-0.035, -0.4), (0.0, -0.44), (0.03, -0.4)] + [q for j in range(6) for q in ((0.035 - 0.022 * ((j * 7 + i) % 3) / 2, -0.37 + j * 0.055), (0.035, -0.345 + j * 0.055))] + [(0.035, 0.1)]
        plate([T(circ(0, 0.22, 0.125, 32, b=0.14)), T(circ(0, 0.29, 0.028))], 0.022, STEEL(c, 0.22), bevel=0.006); plate([T(bl)], 0.02, STEEL(c, 0.22), (0, 0, 0.001), bevel=0.003); plate([T([(-0.014, 0.08), (-0.014, -0.38), (-0.004, -0.38), (-0.004, 0.08)])], 0.002, STEEL(0x7c6426, 0.5), (0, 0, 0.0255), bevel=0)


FOODS = 'flakes rings puffs oats elbows spaghetti cracker cookie rice pancake beans corn peas tomato peach fish soup beets greenbeans chips pretzel popcorn curls rounds pickle jam coffee apple peanut bread muffin'.split()
THINGS = 'pan lamp mugs bins plates toaster kettle clock screwdriver tape hooks bits padlock pliers hinge brush bulb wrench drill saw plug keys'.split()
#        how high the camera looks from (degrees), how wide it sees, the height it looks at
VIEW = {'pan': (38, 1.1, 0.04), 'lamp': (12, 0.98, 0.4), 'mugs': (26, 0.86, 0.15), 'bins': (22, 1.02, 0.34), 'plates': (24, 0.76, 0.1), 'toaster': (20, 0.82, 0.24), 'kettle': (14, 0.86, 0.27), 'bulb': (6, 0.9, 0.36), 'drill': (8, 0.95, 0.36),
        'tape': (52, 0.92, 0.08)}
SIDE = {'toaster': 0.5, 'bins': 0.45, 'drill': 0.0, 'kettle': 0.0, 'tape': 0.15}
F_VIEW = {'spaghetti': (48, 1.06, 0.04), 'cracker': (42, 0.98, 0.06), 'bread': (26, 0.92, 0.13), 'muffin': (24, 0.98, 0.13), 'pancake': (28, 0.92, 0.14), 'tomato': (24, 0.98, 0.16), 'peach': (30, 1.0, 0.13), 'apple': (20, 0.98, 0.19), 'fish': (45, 1.04, 0.08), 'pretzel': (52, 0.98, 0.04), 'cookie': (44, 0.96, 0.05), 'pickle': (48, 0.98, 0.05), 'jam': (34, 0.96, 0.1), 'beets': (46, 0.98, 0.05)}


def setup():
    sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            pr.compute_device_type = t; pr.get_devices()
            if any(d.type == t for d in pr.devices):
                for d in pr.devices: d.use = d.type == t
                sc.cycles.device = 'GPU'; break
        except Exception: pass
    sc.cycles.samples = int(opt('--samples', '96')); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 8
    sc.render.film_transparent = True; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    for n in w.node_tree.nodes:
        if n.type == 'BACKGROUND': n.inputs[0].default_value = (0.95, 0.97, 1, 1); n.inputs[1].default_value = 0.55
    keep = []
    for name, at, size, e in (('key', (-1.4, -0.9, 1.9), 1.1, 62), ('back', (1.0, 1.7, 1.3), 0.9, 26), ('fill', (1.6, -1.4, 0.8), 1.6, 9)):
        l = bpy.data.lights.new(name, 'AREA'); l.size = size; l.energy = e; o = bpy.data.objects.new(name, l); coll.objects.link(o); o.location = at; o.rotation_euler = (Vector((0, 0, 0.08)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); keep.append(o)
    g = add(ball(4, 4, 0.0001, None, sub=2), None, (0, 0, -0.0005)); g.visible_camera = False  # (the shadow under each is drawn on the label); keep.append(g)
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; cam = bpy.data.objects.new('c', c); coll.objects.link(cam); sc.camera = cam; keep.append(cam)
    return cam, set(keep)


def main():
    cam, keep = setup(); only = [x for x in opt('--only', '').split(',') if x]; H = FH * ((len(FOODS) + FN - 1) // FN) + TW * ((len(THINGS) + TN - 1) // TN); W = FW * FN
    sheet = np.zeros((H, W, 4), dtype=np.float32); tmp = os.path.join(os.environ.get('TEMP', '.'), 'pd_pic.png'); t0 = time.time()
    for i, name in enumerate(FOODS + THINGS):
        if only and name not in only: continue
        f = name in FOODS; r.seed(i * 31 + 7)
        for o in list(bpy.data.objects):
            if o not in keep: bpy.data.objects.remove(o)
        g = globals()[name]; g()
        el, wide, at = F_VIEW.get(name, (34, 1.0, 0.09 if name not in ('flakes', 'rings', 'puffs', 'oats', 'rice', 'soup') else 0.12)) if f else VIEW.get(name, (86, 1.04, 0.0))
        a = math.radians(el); s = SIDE.get(name, 0.0); d = Vector((sin(s) * cos(a), -cos(s) * cos(a), sin(a))); cam.location = Vector((0, 0, at)) + d * 5; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); cam.data.ortho_scale = wide
        w, h = (FW, FH) if f else (TW, TW); sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w * 2, h * 2, 100; sc.render.filepath = tmp
        try: bpy.ops.wm.redraw_timer(type='DRAW_WIN_SWAP', iterations=1)
        except Exception: pass
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(tmp, check_existing=False); im.colorspace_settings.name = 'Non-Color'; p = np.empty(w * h * 16, dtype=np.float32); im.pixels.foreach_get(p); bpy.data.images.remove(im)
        p = p.reshape(h * 2, w * 2, 4)[::-1]; q = p.copy(); q[:, :, :3] *= p[:, :, 3:]; q = (q[::2, ::2] + q[1::2, ::2] + q[::2, 1::2] + q[1::2, 1::2]) / 4; q[:, :, :3] /= np.maximum(q[:, :, 3:], 1e-4)
        j = i if f else i - len(FOODS); x, y = (j % FN * FW, j // FN * FH) if f else (j % TN * TW, FH * ((len(FOODS) + FN - 1) // FN) + j // TN * TW); sheet[y:y + h, x:x + w] = q
        for block in (bpy.data.meshes, bpy.data.curves, bpy.data.materials):
            for b in list(block):
                if not b.users: block.remove(b)
    im = bpy.data.images.new('pardons_pics', W, H, alpha=True); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(sheet[::-1].ravel()); im.filepath_raw = os.path.join(OUT, 'pardons_pics.webp'); im.file_format = 'WEBP'; im.save(quality=70)
    print('PICS', W, H, round(time.time() - t0), 's')
    if os.environ.get('BLD_SAVE'): bpy.ops.wm.save_as_mainfile(filepath=os.environ['BLD_SAVE'])



def shut():  # Close the window once the file is written.
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.wm.quit_blender()


try: main()
finally: bpy.app.timers.register(shut, first_interval=1.0)
