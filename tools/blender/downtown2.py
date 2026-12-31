# Main St's four big buildings: the old post office with the round porch, the pale stone hotel, the brick and glass arts
# center by the square, and the five-storey dorm with the grey metal corner.
#
#   blender --factory-startup --no-window-focus --python tools/blender/downtown2.py [-- flags]
#       --no-bake     leave the occlusion atlas alone          --no-export   write no glb
#       --look        render close-ups to shots/blender/dt2_*  --only=a,b    just those renders
#       --draft       only the arts center and the dorm, for a look (with --no-bake --no-export)
#       --stay        leave the window open
#
# Writes public/models/downtown2.glb (po, ho, ar, dm _0..2: near, mid and far of each), downtown2_far.glb (phones: levels 1 and 2)
# and downtown2_o.webp for the first two, downtown2_p.webp for the arts center and the dorm (R occlusion, G the lamplight that
# falls on the walls at night, square root; _l and _k the same at half size), and prints the counts.
# The colour and relief sheet is painted by downtown2_sheet.py: run that first.
#
# Everything is written in the GAME's frame: x along the front (left to right for someone facing it), y up, z out of the front
# wall toward the reader; meters. B() turns it for Blender and the writer below turns it back. The origin is the middle of the
# post office's front wall at lawn height, and the front left corner of the others at sidewalk height.
#
# The contract with src/world/downtown2.ts:
#   uv    the sheet (strips and cells of downtown2_sheet.py); uv1 the atlas. Faces too small for the atlas sit on its white corner.
#   alpha of the vertex colour: 0 matt stone, 1 satin (paint, metal, varnish), 0.02-0.88 a pane (over 0.42 is lit at night),
#         0.92 a lamp's glass or a lit letter. Panes are 0x1c2226, which is how urbanDetail.ts finds them.
#   level 2 is a closed shell: the game also uses it to cast each building's shadow.
# After an export: node tools/models/check.mjs downtown2 downtown2_far (budgets in tools/models/budgets.json).

import bpy, bmesh, sys, os, json, random, struct, time
import numpy as np
from math import sin, cos, pi, radians, degrees, sqrt, atan2, floor, ceil, asin
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.environ.get('BLD_OUT') or os.path.join(ROOT, 'public', 'models')
SHOTS = os.path.join(ROOT, 'shots', 'blender')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
FLAGS = {a for a in ARGS if a.startswith('--')}
AO_N, SN, SV, PAD = 2048, 2048, 3072, 6          # the atlas; the sheet's width and height
T0 = time.time()


def sheet_contract():
    """REG and CELL out of downtown2_sheet.py (read as text: Blender's Python has no Pillow)."""
    src = open(os.path.join(HERE, 'downtown2_sheet.py'), encoding='utf8').read()
    a, b = src.index('REG = {'), src.index('def noise(')
    d = {}; exec(src[a:b], d); return d['REG'], d['CELL']


REG, CELL = sheet_contract()
MEAN = {'ashlar': 0xc0b7a4, 'panel': 0xd0c7b7, 'granite': 0x9b9892, 'stone': 0xcac0ad, 'wood': 0x9b683b, 'key': 0xa39b8b, 'dentil': 0x888174, 'roman': 0xa35e49, 'rbrick': 0x9c5d48, 'zinc': 0x888e92, 'slate': 0x585a5e}
FIT = {'stone', 'granite', 'wood', 'key', 'dentil'}
STRETCH = {'key', 'dentil'}
STEP = {}                                       # strips that may only slide by whole bricks or slabs (downtown3.py)

GLASS, IRON, BLACK, WHITE = 0x1c2226, 0x17191a, 0x1f2123, 0xe9e6dc
COPPER, GREEN, BURG, LAMP = 0x64806f, 0x22332a, 0x5a1a20, 0xfff0d2


def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def tint(reg, h):
    """The vertex colour that turns a strip's average into colour h."""
    a, b = lin(h), lin(MEAN[reg]); return tuple(x / y for x, y in zip(a, b))


def B(p): return (p[0], -p[2], p[1])


def rnd(*k):
    return (sin(sum((i + 1) * 12.9898 * float(v) for i, v in enumerate(k)) + 78.233) * 43758.5453) % 1.0


# ── Mesh accumulator ─────────────────────────────────────────────────────────────────────────────────────────────────

class M:
    def __init__(s, lod):
        s.lod = lod; s.v = []; s.f = []; s.uv = []; s.c = []; s.t = []; s.mx = Matrix(); s.tiny = False; s.stack = []; s.g = []; s.grp = 0

    # Frames: `with m.at(matrix):` places what is written inside.
    def at(s, mx):
        class C:
            def __enter__(c): s.stack.append(s.mx); s.mx = s.mx @ mx
            def __exit__(c, *a): s.mx = s.stack.pop()
        return C()

    def small(s, lit=False):
        """Pieces too small for the atlas: one flat shade each. lit: they stand under the porch lamps."""
        class C:
            def __enter__(c): c.o = s.tiny; s.tiny = 2 if lit else 1
            def __exit__(c, *a): s.tiny = c.o
        return C()

    def raw(s, pts, uvs, col, a):
        i = len(s.v); P = [s.mx @ Vector(p) for p in pts]
        s.v.extend(tuple(p) for p in P); s.f.append(list(range(i, i + len(pts)))); s.uv.append(uvs); s.c.append(tuple(col) + (a,)); s.t.append(s.tiny); s.g.append(s.grp)

    def poly(s, pts, reg, n=None, uvm=None, a=0.0, col=None, vb=None):
        """A flat polygon. reg: a strip, or a colour (0xrrggbb). uvm: metres round and up the strip for each corner."""
        pts = [tuple(p) for p in pts]
        if n is not None:
            V = [Vector(p) for p in pts]; cr = Vector((0, 0, 0))
            for i in range(1, len(V) - 1): cr += (V[i] - V[0]).cross(V[i + 1] - V[0])
            if cr.dot(Vector(n)) < 0: pts = pts[::-1]; uvm = uvm[::-1] if uvm else None
        if isinstance(reg, int):
            x, y, w, h = CELL['white']; u = ((x + w / 2) / SN, 1 - (y + h / 2) / SV)
            s.raw(pts, [u] * len(pts), lin(reg), a); return
        col = col or (1, 1, 1)
        if isinstance(col, int): col = tint(reg, col)
        if uvm is None:
            V = [Vector(p) for p in pts]; nn = Vector((0, 0, 0))
            for i in range(1, len(V) - 1): nn += (V[i] - V[0]).cross(V[i + 1] - V[0])
            nn.normalize()
            if abs(nn.y) > 0.7: uvm = [(p[0], -p[2]) for p in pts]
            else:
                h = sqrt(nn.x ** 2 + nn.z ** 2); tx, tz = nn.z / h, -nn.x / h; uvm = [(p[0] * tx + p[2] * tz, p[1]) for p in pts]
        y0, rows, mup, mrd = REG[reg]; rows -= 2 * PAD
        lo, hi = min(q[1] for q in uvm), max(q[1] for q in uvm)
        if reg in STRETCH: k = mup / max(hi - lo, 1e-6); uvm = [(q[0], (q[1] - lo) * k) for q in uvm]; lo, hi = 0, mup
        elif reg in FIT: b = lo if vb is None else vb; uvm = [(q[0], q[1] - b) for q in uvm]; hi -= b; lo -= b
        for k in range(floor(lo / mup + 1e-5), max(ceil(hi / mup - 1e-5), floor(lo / mup + 1e-5) + 1)):
            pc = [(p, q) for p, q in zip(pts, uvm)]
            for edge, sgn in ((k * mup, 1), ((k + 1) * mup, -1)):
                o = []
                for i in range(len(pc)):
                    (p, q), (p2, q2) = pc[i], pc[(i + 1) % len(pc)]; d, d2 = (q[1] - edge) * sgn, (q2[1] - edge) * sgn
                    if d >= -1e-6: o.append((p, q))
                    if (d > 1e-6 and d2 < -1e-6) or (d < -1e-6 and d2 > 1e-6):
                        t = d / (d - d2); o.append((tuple(p[j] + (p2[j] - p[j]) * t for j in range(3)), (q[0] + (q2[0] - q[0]) * t, edge)))
                pc = o
                if len(pc) < 3: break
            if len(pc) < 3: continue
            sh = 0.0
            if reg == 'panel': sh = 0.96 * int(rnd(k, 3) * 8)
            elif reg == 'ashlar': sh = rnd(k, 7) * 8
            elif reg == 'rbrick': sh = 8 / 36 * int(rnd(k, 5) * 36)
            elif reg == 'roman': sh = 0.32 * int(rnd(k, 9) * 25)
            elif reg == 'zinc': sh = 0.5 * int(rnd(k, 13) * 16)
            elif reg not in STRETCH: sh = rnd(k, 11) * 8; sh -= sh % STEP.get(reg, 1e-6)
            uv = [((q[0] + sh) / mrd, 1 - (y0 + PAD + (1 - min(1, max(0, (q[1] - k * mup) / mup))) * rows) / SV) for _, q in pc]
            s.raw([p for p, _ in pc], uv, col, a)

    def cell(s, bl, br, tr, tl, name, a=0.0, col=(1, 1, 1), crop=(0, 1, 0, 1)):
        x, y, w, h = CELL[name]; f = lambda i, j: ((x + 0.5 + (w - 1) * i) / SN, 1 - (y + 0.5 + (h - 1) * (1 - j)) / SV)
        x0, x1, y0, y1 = crop
        s.raw([bl, br, tr, tl], [f(x0, y0), f(x1, y0), f(x1, y1), f(x0, y1)], lin(col) if isinstance(col, int) else col, a)

    def cellz(s, x0, x1, y0, y1, z, name, a=0.0, col=(1, 1, 1), crop=(0, 1, 0, 1)):
        s.cell((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z), name, a, col, crop)

    def qz(s, x0, x1, y0, y1, z, reg, a=0.0, col=None):
        s.poly([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], reg, (0, 0, 1), None, a, col)

    def pane(s, x0, x1, y0, y1, z, lit): s.poly([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], GLASS, (0, 0, 1), None, 0.7 if lit else 0.2)

    def box(s, x0, x1, y0, y1, z0, z1, reg, a=0.0, col=None, skip='k'):
        F = {'f': ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1)), 'k': ([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], (0, 0, -1)),
             'l': ([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], (-1, 0, 0)), 'r': ([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], (1, 0, 0)),
             't': ([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], (0, 1, 0)), 'b': ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0))}
        for k, (p, n) in F.items():
            if k not in skip: s.poly(p, reg, n, None, a, col)

    def wall(s, x0, x1, y0, y1, holes, reg, z=0.0, a=0.0, col=None):
        """A wall in the plane z with rectangular holes (x0, x1, y0, y1), in runs as wide as they go."""
        ys = sorted({y0, y1, *[min(y1, max(y0, h[k])) for h in holes for k in (2, 3)]})
        for ya, yb in zip(ys, ys[1:]):
            if yb - ya < 1e-5: continue
            x = x0
            for h in sorted([h for h in holes if h[2] < yb - 1e-6 and h[3] > ya + 1e-6]):
                if h[0] > x + 1e-6: s.qz(x, h[0], ya, yb, z, reg, a, col)
                x = max(x, h[1])
            if x < x1 - 1e-6: s.qz(x, x1, ya, yb, z, reg, a, col)

    def reveal(s, x0, x1, y0, y1, d, reg='stone', a=0.0, col=None, z=0.0, skip=''):
        if 'l' not in skip: s.poly([(x0, y0, z), (x0, y0, z - d), (x0, y1, z - d), (x0, y1, z)], reg, (1, 0, 0), None, a, col)
        if 'r' not in skip: s.poly([(x1, y0, z), (x1, y0, z - d), (x1, y1, z - d), (x1, y1, z)], reg, (-1, 0, 0), None, a, col)
        if 't' not in skip: s.poly([(x0, y1, z), (x1, y1, z), (x1, y1, z - d), (x0, y1, z - d)], reg, (0, -1, 0), None, a, col)
        if 'b' not in skip: s.poly([(x0, y0, z), (x1, y0, z), (x1, y0, z - d), (x0, y0, z - d)], reg, (0, 1, 0), None, a, col)

    def frame(s, x0, x1, y0, y1, z0, z1, t, reg, a=1.0, col=None, flat=False):
        """A picture frame of width t inside the rectangle: its front, and its inner edges unless flat."""
        for r in ((x0, x0 + t, y0, y1), (x1 - t, x1, y0, y1), (x0 + t, x1 - t, y0, y0 + t), (x0 + t, x1 - t, y1 - t, y1)): s.qz(*r, z1, reg, a, col)
        if not flat: s.reveal(x0 + t, x1 - t, y0 + t, y1 - t, z1 - z0, reg, a, col, z1)

    def outframe(s, x0, x1, y0, y1, z0, z1, t, reg, a=0.0, col=None):
        """The same outside the rectangle: a casing standing on the wall."""
        s.frame(x0 - t, x1 + t, y0 - t, y1 + t, z0, z1, t, reg, a, col, True); X0, X1, Y0, Y1 = x0 - t, x1 + t, y0 - t, y1 + t
        for p, n in (([(X0, Y0, z0), (X0, Y0, z1), (X0, Y1, z1), (X0, Y1, z0)], (-1, 0, 0)), ([(X1, Y0, z0), (X1, Y0, z1), (X1, Y1, z1), (X1, Y1, z0)], (1, 0, 0)),
                     ([(X0, Y1, z0), (X1, Y1, z0), (X1, Y1, z1), (X0, Y1, z1)], (0, 1, 0)), ([(X0, Y0, z0), (X1, Y0, z0), (X1, Y0, z1), (X0, Y0, z1)], (0, -1, 0))): s.poly(p, reg, n, None, a, col)

    def sweep(s, path, prof, regs, closed=False, a=0.0, col=None, cap=False):
        """A moulding along a plan path (x, z) with the building on the right of travel... the outside is n = (-dz, dx).
        prof: (out, y) from the foot up round the outside. regs: one strip or colour, or one for each step of the profile."""
        n = len(path); segs = n if closed else n - 1; N = []
        for i in range(segs):
            (x0, z0), (x1, z1) = path[i], path[(i + 1) % n]; L = sqrt((x1 - x0) ** 2 + (z1 - z0) ** 2); N.append((-(z1 - z0) / L, (x1 - x0) / L, L))
        def off(i):
            a0 = N[(i - 1) % segs] if closed or i > 0 else N[i]; b0 = N[i % segs] if closed or i < segs else N[i - 1]
            mx, mz = a0[0] + b0[0], a0[1] + b0[1]; k = 2 / (mx * mx + mz * mz); return mx * k, mz * k
        O = [off(i) for i in range(n)]
        if isinstance(regs, (str, int)): regs = [regs] * (len(prof) - 1)
        u = 0.0
        for i in range(segs):
            j = (i + 1) % n; L = N[i][2]; v = 0.0; s.grp = 1 + (i if L > 1.5 else i * 8 // segs)
            for (o0, y0), (o1, y1), rg in zip(prof, prof[1:], regs):
                l = sqrt((o1 - o0) ** 2 + (y1 - y0) ** 2)
                if rg is None or l < 1e-6: continue
                rg, cc = rg if isinstance(rg, tuple) else (rg, col)
                P = lambda q, o, y: (path[q][0] + O[q][0] * o, y, path[q][1] + O[q][1] * o)
                s.poly([P(i, o0, y0), P(j, o0, y0), P(j, o1, y1), P(i, o1, y1)], rg, None, [(u, v), (u + L, v), (u + L, v + l), (u, v + l)], a, cc)
                v += l if l < 0.7 else 0
            u += L
        s.grp = 0
        if cap and not closed:
            for q, w in ((0, 1), (n - 1, -1)):
                p = [(path[q][0] + O[q][0] * o, y, path[q][1] + O[q][1] * o) for o, y in prof]
                k = N[0] if q == 0 else N[-1]; s.poly(p, regs[0] if isinstance(regs[0], (str, int)) else regs[0][0], (-k[1] * w, 0, k[0] * w), None, a, col)

    def lathe(s, cx, cz, prof, reg, n=24, a0=0.0, a1=360.0, a=0.0, col=None):
        """prof (r, y) round a vertical axis, from the foot up round the outside; angles from +z toward +x."""
        A = [radians(a0 + (a1 - a0) * i / n) for i in range(n + 1)]; R = max(p[0] for p in prof)
        for i in range(n):
            t0, t1 = A[i], A[i + 1]; v = 0.0; s.grp = 1 + int(degrees(t0) // 45)
            for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
                l = sqrt((r1 - r0) ** 2 + (y1 - y0) ** 2)
                if l < 1e-6: continue
                P = lambda r, t, y: (cx + r * sin(t), y, cz + r * cos(t)); u0, u1 = t0 * R, t1 * R
                q = [(P(r0, t0, y0), (u0, v)), (P(r0, t1, y0), (u1, v)), (P(r1, t1, y1), (u1, v + l)), (P(r1, t0, y1), (u0, v + l))]
                if r0 < 1e-5: q = [q[0], q[2], q[3]]
                elif r1 < 1e-5: q = q[:3]
                if isinstance(reg, int): s.poly([p for p, _ in q], reg, None, None, a)
                else: s.poly([p for p, _ in q], reg, None, [w for _, w in q], a, col)
                if l < 0.7: v += l
        s.grp = 0

    def drum(s, cx, cz, r, y0, y1, holes, reg, n, a0, a1, a=0.0, col=None):
        """An upright round wall with holes (angle0, angle1, y0, y1)."""
        A = sorted({a0, a1, *[a0 + (a1 - a0) * i / n for i in range(1, n) if all(abs(a0 + (a1 - a0) * i / n - h[k]) > 1.0 for h in holes for k in (0, 1))], *[h[k] for h in holes for k in (0, 1)]})
        for b0, b1 in zip(A, A[1:]):
            m = (b0 + b1) / 2; cut = sorted((h[2], h[3]) for h in holes if h[0] < m < h[1]); y = y0; runs = []
            for c, d in cut:
                if c > y: runs.append((y, c))
                y = max(y, d)
            if y < y1: runs.append((y, y1))
            for ya, yb in runs:
                P = lambda t, y: (cx + r * sin(radians(t)), y, cz + r * cos(radians(t))); u0, u1 = radians(b0) * r, radians(b1) * r
                s.poly([P(b0, ya), P(b1, ya), P(b1, yb), P(b0, yb)], reg, None, [(u0, ya), (u1, ya), (u1, yb), (u0, yb)], a, col)

    def bar(s, p, q, w, reg=IRON, a=1.0, d=None):
        """A straight square bar from p to q."""
        p, q = Vector(p), Vector(q); d = d or w; k = (q - p).normalized(); u = k.cross(Vector((0, 1, 0)))
        if u.length < 0.01: u = Vector((1, 0, 0))
        u.normalize(); v = u.cross(k); c = [u * (sx * w / 2) + v * (sy * d / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for i in range(4):
            j = (i + 1) % 4; s.poly([p + c[i], p + c[j], q + c[j], q + c[i]], reg, c[i] + c[j], None, a)

    def slab(s, poly, x0, x1, reg, a=0.0, col=None):
        """A polygon in (z, y) drawn out along x."""
        s.poly([(x1, y, z) for z, y in poly], reg, (1, 0, 0), None, a, col); s.poly([(x0, y, z) for z, y in poly], reg, (-1, 0, 0), None, a, col)
        n = len(poly); ar = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n)); sg = 1 if ar > 0 else -1
        for i in range(n):
            (za, ya), (zb, yb) = poly[i], poly[(i + 1) % n]
            s.poly([(x0, ya, za), (x1, ya, za), (x1, yb, zb), (x0, yb, zb)], reg, (0, -(zb - za) * sg, (yb - ya) * sg), None, a, col)

    def ball(s, cx, cy, cz, r, hex_, a=1.0, n=10, k=1.0):
        s.lathe(cx, cz, [(max(0, r * cos(t)), cy + k * r * sin(t)) for t in [(-pi / 2 + pi * i / (n // 2)) for i in range(n // 2 + 1)]], hex_, n, a=a)


def turn(x, y, z, deg): return Matrix.Translation((x, y, z)) @ Matrix.Rotation(radians(deg), 4, 'Y')


def text(m, s, h, place, face, a, extrude=0.04, res=2, font='bahnschrift.ttf', side=None, space=1.15):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s
    try: cu.font = bpy.data.fonts.load(os.path.join('C:/Windows/Fonts', font), check_existing=True)
    except Exception: pass
    cu.size = 1; cu.extrude = extrude; cu.resolution_u = res; cu.align_x = 'CENTER'; cu.space_character = space
    ob = bpy.data.objects.new('t', cu); bpy.context.scene.collection.objects.link(ob)
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); ys = [v.co.y for v in me.vertices]; xs = [v.co.x for v in me.vertices]
    k = h / (max(ys) - min(ys)); cx, y0 = (max(xs) + min(xs)) / 2, min(ys)
    with m.at(place), m.small():
        for p in me.polygons:
            if p.normal.z < -0.7: continue
            f = p.normal.z > 0.7; m.poly([((me.vertices[i].co.x - cx) * k, (me.vertices[i].co.y - y0) * k, me.vertices[i].co.z) for i in p.vertices], face if f else (side or face), None, None, a if f else 1.0)
    bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)


# ── The post office ──────────────────────────────────────────────────────────────────────────────────────────────────

CX, CZ = 0.0, -1.6                          # the centre of the round porch
FL, RC, RD, RE = 1.55, 7.6, 5.5, 7.98       # floor, columns' ring, inner wall, face of the entablature
W, D, RW, RZ = 14.0, -22.0, 12.8, -34.0
RISE, TREAD = FL / 9, 0.34
RIDE = 48.0                                 # half the angle the steps take up
COLS = (-70, -42, -14, 14, 42, 70)
DOORS = (-28, 28)


def sash(m, x, y0, w, h, lit, d=0.26, grid=(4, 6), trim=0.2):
    """A tall window in a hole already cut: stone casing and sill, white frame, two sashes of small panes."""
    x0, x1, y1 = x - w / 2, x + w / 2, y0 + h
    if m.lod == 2:
        m.qz(x0 - 0.1, x1 + 0.1, y0 - 0.1, y1 + 0.1, 0.05, WHITE, 0.0); m.pane(x0, x1, y0, y1, 0.09, lit); return
    m.reveal(x0, x1, y0, y1, d)
    if trim:
        if m.lod == 0:
            m.outframe(x0, x1, y0, y1, 0, 0.05, trim, 'stone'); m.outframe(x0 - trim * 0.55, x1 + trim * 0.55, y0, y1 + trim * 0.55, 0.05, 0.085, trim * 0.45, 'stone')
            m.box(x0 - trim - 0.1, x1 + trim + 0.1, y0 - 0.2, y0, 0, 0.17, 'stone')
        else:
            m.outframe(x0, x1, y0, y1, 0, 0.06, trim, 'stone'); m.box(x0 - trim - 0.1, x1 + trim + 0.1, y0 - 0.2, y0, 0, 0.16, 'stone', skip='klr')
    t = 0.07; z = -d
    m.pane(x0 + t * 0.5, x1 - t * 0.5, y0 + t * 0.5, y1 - t * 0.5, z, lit)
    if m.lod == 1:
        m.frame(x0, x1, y0, y1, z, z + 0.05, t + 0.03, WHITE, flat=True)
        with m.small():
            for i in range(1, grid[0]): xx = x0 + w * i / grid[0]; m.qz(xx - 0.016, xx + 0.016, y0 + t, y1 - t, z + 0.03, WHITE, 1)
            for j in range(1, grid[1]): yy = y0 + h * j / grid[1]; e = 0.035 if j * 2 == grid[1] else 0.016; m.qz(x0 + t, x1 - t, yy - e, yy + e, z + 0.035, WHITE, 1)
        return
    m.frame(x0, x1, y0, y1, z, z + 0.13, t, WHITE)
    ym = (y0 + y1) / 2
    with m.small():
        for lo, hi, zz in ((y0 + t, ym + 0.025, z + 0.045), (ym - 0.025, y1 - t, z + 0.085)):                       # the upper sash runs outside the lower
            m.frame(x0 + t, x1 - t, lo, hi, z, zz, 0.05, WHITE); gw = w - 2 * t - 0.1; gh = hi - lo - 0.1; r = grid[1] // 2
            for i in range(1, grid[0]): xx = x0 + t + 0.05 + gw * i / grid[0]; m.box(xx - 0.011, xx + 0.011, lo + 0.05, hi - 0.05, z, zz - 0.01, WHITE, 1, skip='ktb')
            for j in range(1, r): yy = lo + 0.05 + gh * j / r; m.box(x0 + t + 0.05, x1 - t - 0.05, yy - 0.011, yy + 0.011, z, zz - 0.012, WHITE, 1, skip='klr')


ENT = [(0.0, 7.5), (0.05, 7.5), (0.05, 7.72), (0.085, 7.735), (0.085, 7.98), (0.13, 8.0), (0.16, 8.06), (0.16, 8.1), (0.07, 8.11), (0.07, 8.62), (0.12, 8.65), (0.14, 8.7),
       (0.14, 8.86), (0.2, 8.89), (0.6, 8.92), (0.6, 9.07), (0.64, 9.09), (0.72, 9.2), (0.74, 9.26), (0.74, 9.3)]
ENT_R = ['stone'] * 11 + ['dentil'] + ['stone'] * 7
ENT1 = [(0.0, 7.5), (0.06, 7.5), (0.085, 8.02), (0.16, 8.1), (0.07, 8.11), (0.07, 8.64), (0.14, 8.7), (0.14, 8.86), (0.6, 8.92), (0.6, 9.08), (0.74, 9.3)]
ENT1_R = ['stone'] * 6 + ['dentil'] + ['stone'] * 3
ENT2 = [(0.0, 7.5), (0.08, 7.5), (0.08, 8.7), (0.6, 8.92), (0.74, 9.3)]


def ent(lod): return (ENT, ENT_R) if lod == 0 else (ENT1, ENT1_R) if lod == 1 else (ENT2, 'stone')


def ring_path(r, a0, a1, n): return [(CX + r * sin(radians(a0 + (a1 - a0) * i / n)), CZ + r * cos(radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def capital(m, x, z, deg, y0, y1, r):
    """Bell, two rows of leaves, a scroll at each corner, a hollow-sided slab on top."""
    H = y1 - y0
    with m.at(turn(x, 0, z, deg)):
        if m.lod == 2: return
        ab = 0.46
        if m.lod == 1:
            A = [i * 360 / 8 + 22.5 for i in range(8)]
            rings = [(r + 0.02, y0, 0.0), (r + 0.09, y0 + H * 0.45, 0.6), (r + 0.075, y0 + H * 0.5, 0.05), (r + 0.17, y0 + H * 0.88, 0.95)]
            for i in range(8):
                t0, t1 = radians(A[i]), radians(A[i] + 45)
                for (ra, ya, fa), (rb, yb, fb) in ((rings[0], rings[1]), (rings[2], rings[3])):
                    P = lambda q, t, y: (q * sin(t), y, q * cos(t)); m.cell(P(ra, t0, ya), P(ra, t1, ya), P(rb, t1, yb), P(rb, t0, yb), 'leaf', col=(0.92,) * 3, crop=(0, 1, 0, 0.95))
            m.box(-ab * 0.93, ab * 0.93, y1 - H * 0.12, y1, -ab * 0.93, ab * 0.93, 'stone', skip='t'); return
        m.lathe(0, 0, [(r + 0.0, y0 - 0.05), (r + 0.04, y0 - 0.03), (r + 0.03, y0 + 0.005), (r, y0 + 0.01), (r + 0.03, y0 + H * 0.72), (r + 0.1, y0 + H * 0.88)], 'stone', 12, col=(0.8,) * 3)
        with m.small(True):
            for row, (h, w, base, out) in enumerate(((0.46, 0.135, 0.008, 0.115), (0.74, 0.13, 0.012, 0.125))):
                for i in range(8):
                    with m.at(Matrix.Rotation(radians(i * 45 + 22.5 * row), 4, 'Y')):
                        hh = H * h; pr = [(0.0, 0.0, 0.85), (0.025, 0.5, 1.0), (0.065, 0.86, 0.82), (out, 1.0, 0.58), (out + 0.02, 0.9, 0.3)]
                        c0 = row * 0.02
                        for (za, ya, wa), (zb, yb, wb), f0, f1 in zip(pr, pr[1:], (0.02, 0.46, 0.78, 0.93), (0.46, 0.78, 0.93, 1.0)):
                            for sg, fx0, fx1 in ((-1, 0, 0.5), (1, 0.5, 1)):
                                g = lambda zz, ww, k: (k * w * ww, 0, r + base + c0 + zz + (0.02 if k == 0 else 0.0))
                                a, b, c, d = [list(g(*q)) for q in ((za, wa, min(sg, 0)), (za, wa, max(sg, 0)), (zb, wb, max(sg, 0)), (zb, wb, min(sg, 0)))]
                                a[1] = b[1] = y0 + hh * ya; c[1] = d[1] = y0 + hh * yb
                                m.cell(a, b, c, d, 'leaf', crop=(fx0, fx1, f0, f1))
            for i in range(4):                                                                                  # the corner scrolls, two to a corner, and a small flower between
                with m.at(Matrix.Rotation(radians(i * 90 + 45), 4, 'Y')):
                    for k in (-1, 1):
                        with m.at(Matrix.Translation((k * 0.045, y0 + H * 0.79, r + 0.165)) @ Matrix.Rotation(radians(k * 18), 4, 'Y')):
                            R = 0.084; n = 11; c = [(R * cos(2 * pi * j / n), R * sin(2 * pi * j / n)) for j in range(n)]
                            m.slab([(p, q) for p, q in c], -0.035, 0.035, 'stone')
                            for sx in (-0.045, 0.045): m.poly([(sx, q * 0.45, p * 0.45) for p, q in c[::2]], 'stone', (sx, 0, 0), col=(0.7,) * 3)
                    m.poly([(-0.05, y0 + H * 0.52, r + 0.03), (0.05, y0 + H * 0.52, r + 0.03), (0.075, y0 + H * 0.84, r + 0.16), (-0.075, y0 + H * 0.84, r + 0.16)], 'stone', (0, -0.5, 1))
                with m.at(Matrix.Rotation(radians(i * 90), 4, 'Y')): m.box(-0.055, 0.055, y1 - H * 0.17, y1 - 0.015, 0.2, 0.40, 'stone', skip='ktb', col=(0.9,) * 3)
        path = []
        for i in range(4):
            t = radians(i * 90)
            for u, b in ((-0.44, 0.44), (-0.40, 0.48), (-0.2, 0.395), (0.0, 0.37), (0.2, 0.395), (0.40, 0.48)):
                path.append((u * cos(t) + b * sin(t), -u * sin(t) + b * cos(t)))
        m.sweep(path, [(-0.06, y1 - H * 0.12), (-0.02, y1 - H * 0.12), (0.0, y1 - H * 0.07), (0.0, y1)], 'stone', closed=True)
        m.poly([(p, y1 - H * 0.12, q) for p, q in path], 'stone', (0, -1, 0), col=(0.7,) * 3)


def column(m, deg):
    x, z = CX + RC * sin(radians(deg)), CZ + RC * cos(radians(deg)); r0, r1 = 0.375, 0.315; yb, yc = FL + 0.36, 6.72
    if m.lod == 2: m.lathe(x, z, [(r0, FL), (r1, 6.7), (0.45, 7.5)], 'stone', 6); return
    n = (22, 10)[m.lod]
    with m.at(turn(x, 0, z, deg)): m.box(-0.52, 0.52, FL, FL + 0.13, -0.52, 0.52, 'stone', skip='b')
    if m.lod == 0:
        tor = lambda R, y, h: [(R - h * (1 - cos(t)) , y + h * sin(t)) for t in [-pi / 2 + pi * i / 4 for i in range(5)]]
        pr = [(0.47, FL + 0.13)] + [(q[0], q[1]) for q in tor(0.515, FL + 0.185, 0.055)] + [(0.435, FL + 0.25), (0.43, FL + 0.295)] + [(q[0], q[1]) for q in tor(0.47, FL + 0.332, 0.03)] + [(0.4, yb + 0.01), (r0, yb + 0.07)]
        m.lathe(x, z, pr, 'stone', n)
        sh = [(r0, yb + 0.07)] + [(r0 - (r0 - r1) * max(0, (t - 0.3) / 0.7) ** 1.25, yb + 0.07 + (yc - 0.05 - yb - 0.07) * t) for t in (0.33, 0.56, 0.79, 1.0)]
    else:
        m.lathe(x, z, [(0.52, FL + 0.13), (0.5, FL + 0.24), (0.42, FL + 0.27), (0.45, FL + 0.35), (r0, yb + 0.05)], 'stone', n); sh = [(r0, yb + 0.05), (0.362, 4.4), (r1, yc)]
    P = sh
    A = n
    for (ra, ya), (rb, yb2) in zip(P, P[1:]):                                                                      # one drum of the shaft at a time, so each takes its own stretch of stone
        for i in range(A):
            t0, t1 = 2 * pi * i / A, 2 * pi * (i + 1) / A; Q = lambda r, t, y: (x + r * sin(t), y, z + r * cos(t))
            m.poly([Q(ra, t0, ya), Q(ra, t1, ya), Q(rb, t1, yb2), Q(rb, t0, yb2)], 'stone', None, [(t0 * r0 + deg, ya), (t1 * r0 + deg, ya), (t1 * r0 + deg, yb2), (t0 * r0 + deg, yb2)], vb=yb)
    capital(m, x, z, deg, yc, 7.5, r1)


def fan(m, w, h, y, z, d=0.07):
    """The carved fan that stands on the hood over a door."""
    n = 7
    for i in range(n):
        t = radians(-66 + 132 * i / (n - 1)); L = h * (1 - 0.32 * abs(sin(t))); q = 0.075 * w
        tip = (sin(t) * L * 0.9, y + cos(t) * L); s = (cos(t) * q, -sin(t) * q); b = (sin(t) * 0.05, y + 0.03)
        p = [(b[0] - s[0] * 0.3, b[1] - s[1] * 0.3), (b[0] + s[0] * 0.3, b[1] + s[1] * 0.3), (tip[0] + s[0], tip[1] + s[1] - 0.03), (tip[0], tip[1] + 0.02), (tip[0] - s[0], tip[1] - s[1] - 0.03)]
        m.poly([(a, b2, z + d) for a, b2 in p], 'stone', (0, 0, 1))
        for (ax, ay), (bx, by) in zip(p, p[1:] + p[:1]): m.poly([(ax, ay, z), (bx, by, z), (bx, by, z + d), (ax, ay, z + d)], 'stone', (by - ay, -(bx - ax), 0))
    for k in (-1, 1):
        with m.at(Matrix.Translation((k * w * 0.46, y + 0.1, z + d * 0.6)) @ Matrix.Rotation(pi / 2, 4, 'Y')):
            c = [(0.1 * cos(2 * pi * j / 9), 0.1 * sin(2 * pi * j / 9)) for j in range(9)]; m.slab(c, -d * 0.6, d * 0.6, 'stone')
        m.poly([(k * w * 0.44, y, z + d * 0.7), (k * w * 0.44, y + 0.19, z + d * 0.7), (k * w * 0.1, y + 0.1, z + d * 0.7), (k * w * 0.1, y, z + d * 0.7)], 'stone', (0, 0, 1))


def porch_door(m, deg):
    hw = 0.88; ha = degrees(asin(hw / RD)); y0, yd, y1 = FL, FL + 2.4, FL + 3.42
    with m.at(turn(CX, 0, CZ, deg)):
        zf = RD * cos(radians(ha)); zz = RD + 0.02
        if m.lod == 2:
            m.cellz(-hw, hw, y0, yd, RD + 0.03, 'door', 1.0); m.pane(-hw, hw, yd + 0.05, y1, RD + 0.03, True); return
        d = 0.42; m.reveal(-hw, hw, y0, y1, d, z=zf, skip='b'); zi = zf - d
        m.cellz(-hw, hw, y0, yd, zi, 'door', 1.0)
        m.box(-hw, hw, yd - 0.05, yd + 0.09, zi, zi + 0.1, 0x4a2b1c, 1.0, skip='klr')
        m.cellz(-hw + 0.08, hw - 0.08, yd + 0.13, y1 - 0.06, zi + 0.02, 'transom', 1.0)
        m.frame(-hw, hw, yd + 0.05, y1, zi, zi + 0.08, 0.08, 0xcfc8b6, flat=m.lod == 1)
        if m.lod == 0:
            with m.small():
                m.box(-0.012, 0.012, y0, yd, zi, zi + 0.02, 0x2a1810, 1, skip='ktb')
                for k in (-1, 1): m.bar((k * 0.09, y0 + 0.9, zi + 0.075), (k * 0.09, y0 + 1.42, zi + 0.075), 0.026, 0xa8874a)
        c = 0.24                                                                                             # casing, frieze, consoles, hood, fan
        m.box(-hw - c, -hw, y0, y1, zf - 0.05, zz + 0.09, 'stone', skip='ktb'); m.box(hw, hw + c, y0, y1, zf - 0.05, zz + 0.09, 'stone', skip='ktb')
        m.box(-hw - c, hw + c, y1, y1 + c, zf - 0.05, zz + 0.09, 'stone', skip='kt')
        if m.lod == 0:
            m.box(-hw - c, -hw - c + 0.07, y0, y1 + c, zf - 0.1, zz + 0.12, 'stone', skip='kt'); m.box(hw + c - 0.07, hw + c, y0, y1 + c, zf - 0.1, zz + 0.12, 'stone', skip='kt')
        yf = y1 + c; m.box(-hw - c, hw + c, yf, yf + 0.3, zf - 0.1, zz + 0.06, 'stone', skip='kb'); yh = yf + 0.3
        for (x, o, a0, a1) in ((1.5, 0.12, 0, 0.05), (1.56, 0.36, 0.05, 0.13), (1.62, 0.44, 0.13, 0.2)): m.box(-x, x, yh + a0, yh + a1, zf - 0.5, zz + o, 'stone')
        for k in (-1, 1):
            x = k * 1.32
            if m.lod == 0: m.slab([(zz - 0.2, yh), (zz + 0.3, yh), (zz + 0.31, yh - 0.1), (zz + 0.26, yh - 0.2), (zz + 0.16, yh - 0.3), (zz + 0.12, yh - 0.42), (zz + 0.14, yh - 0.52), (zz + 0.08, yh - 0.6), (zz - 0.2, yh - 0.62)], x - 0.1, x + 0.1, 'stone')
            else: m.slab([(zz - 0.2, yh), (zz + 0.3, yh), (zz + 0.12, yh - 0.6), (zz - 0.2, yh - 0.6)], x - 0.1, x + 0.1, 'stone')
        if m.lod == 0: fan(m, 1.9, 0.62, yh + 0.2, zz + 0.1)
        else: m.poly([(-0.95, yh + 0.2, zz + 0.12), (0.95, yh + 0.2, zz + 0.12), (0.35, yh + 0.55, zz + 0.12), (0, yh + 0.82, zz + 0.12), (-0.35, yh + 0.55, zz + 0.12)], 'stone', (0, 0, 1))


def pilaster(m, x0, x1, base=FL):
    if m.lod == 2: return
    if m.lod: m.box(x0, x1, base, 6.85, 0, 0.11, 'stone', skip='ktb'); m.cell((x0, 6.85, 0.13), (x1, 6.85, 0.13), (x1, 7.5, 0.16), (x0, 7.5, 0.16), 'pilaster'); return
    m.box(x0, x1, base, 6.85, 0, 0.11, 'stone', skip='ktb'); m.box(x0 - 0.05, x1 + 0.05, base, base + 0.3, 0, 0.17, 'stone', skip='kb')
    m.cell((x0, 6.85, 0.13), (x1, 6.85, 0.13), (x1, 7.5, 0.16), (x0, 7.5, 0.16), 'pilaster')
    for x, k in ((x0, -1), (x1, 1)): m.poly([(x, 6.85, 0), (x, 6.85, 0.13), (x, 7.5, 0.16), (x, 7.5, 0)], 'stone', (k, 0, 0))
    m.box(x0 - 0.04, x1 + 0.04, 6.78, 6.87, 0, 0.17, 'stone')


def barred(m, x, w, y0=0.42, y1=1.12):
    if m.lod == 2: m.qz(x - w / 2, x + w / 2, y0, y1, 0.15, 0x26282a, 0.0); return
    m.reveal(x - w / 2, x + w / 2, y0, y1, 0.22, 'granite', z=0.12); m.pane(x - w / 2, x + w / 2, y0, y1, -0.1, False)
    if m.lod == 0:
        with m.small():
            for i in range(9): xx = x - w / 2 + w * (i + 0.5) / 9; m.bar((xx, y0, 0.03), (xx, y1, 0.03), 0.02)
            for y in (y0 + 0.12, y1 - 0.12): m.bar((x - w / 2, y, 0.03), (x + w / 2, y, 0.03), 0.02, d=0.03)


def po_face(m, w, wins, lits=(), x0=0.0, ends=(0, 0)):
    """One side of the main block, x from x0 to w: base, wall, key band, windows with a carved lattice over each."""
    ww, y0, h = 1.35, 2.35, 2.65; xs = list(wins)
    H = [] if m.lod == 2 else [(x - ww / 2, x + ww / 2, y0, y0 + h) for x in xs]; BH = [] if m.lod == 2 else [(x - 0.6, x + 0.6, 0.42, 1.12) for x in xs]
    e0, e1 = x0 - 0.12 * ends[0], w + 0.12 * ends[1]                                                         # the base turns the corners
    m.wall(e0, e1, -0.3, 1.42, BH, 'granite', 0.12); m.poly([(e0, 1.42, 0.12), (e1, 1.42, 0.12), (w, FL, 0.0), (x0, FL, 0.0)], 'granite', (0, 1, 1))
    m.wall(x0, w, FL, 6.35, H, 'ashlar'); m.wall(x0, w, 6.78, 7.5, [], 'stone')
    a, b = x0, w
    if m.lod < 2:
        m.box(a, b, 6.29, 6.35, 0, 0.05, 'stone', skip='klr'); m.box(a, b, 6.77, 6.83, 0, 0.05, 'stone', skip='klr')
    m.qz(a, b, 6.35, 6.78, 0.02, 'key')
    for i, x in enumerate(xs):
        sash(m, x, y0, ww, h, bool(lits[i % len(lits)]) if lits else False); barred(m, x, 1.2)


def fence(m, pts, y0, y1, rails=True, step=0.125):
    """Iron railing along points (x, y, z) at floor height: posts at the ends, pickets, two rails."""
    with m.small():
        for p, q in zip(pts, pts[1:]):
            P, Q = Vector(p), Vector(q); U = Vector((0, 1, 0)); L = (Q - P).length; n = max(1, int(L / step))
            for h, t in ((y1, 0.05), (y0 + 0.1, 0.03), (y1 - 0.14, 0.025)): m.bar(P + U * h, Q + U * h, t, d=0.03)
            for i in range(1, n): k = P + (Q - P) * (i / n); m.bar(k + U * (y0 + 0.1), k + U * y1, 0.016)
        for p in pts:
            P = Vector(p); m.bar(P, P + Vector((0, y1 + 0.03, 0)), 0.055); m.ball(P.x, P.y + y1 + 0.07, P.z, 0.045, IRON, 1.0, 6)


def globe_lamp(m, x, y, z, h=2.55):
    if m.lod == 2: return
    n = (10, 6)[m.lod]
    with m.small():
        pr = [(0.16, y), (0.16, y + 0.08), (0.1, y + 0.14), (0.085, y + 0.42), (0.1, y + 0.45), (0.05, y + 0.52), (0.038, y + h - 0.2), (0.06, y + h - 0.16), (0.06, y + h - 0.12), (0.1, y + h - 0.04), (0.1, y + h)]
        m.lathe(x, z, pr if m.lod == 0 else [pr[0], pr[3], pr[5], pr[6], pr[10]], IRON, n, a=1.0)
        m.ball(x, y + h + 0.17, z, 0.2, LAMP, 0.92, (14, 8)[m.lod])


def eagle(m, y):
    c = 0x6d6552
    with m.small():
        m.lathe(CX, CZ, [(0.17, y), (0.2, y + 0.06), (0.12, y + 0.1), (0.1, y + 0.16), (0.2, y + 0.34), (0.21, y + 0.5), (0.13, y + 0.66), (0.09, y + 0.72), (0.1, y + 0.8), (0.05, y + 0.87), (0, y + 0.88)], c, (10, 6)[min(m.lod, 1)], a=1.0)
        m.poly([(CX - 0.03, y + 0.82, CZ + 0.07), (CX + 0.03, y + 0.82, CZ + 0.07), (CX, y + 0.76, CZ + 0.2)], 0x8a7a4a, (0, 1, 1), None, 1.0)
        for k in (-1, 1):
            p = [(0.12, 0.62), (0.34, 0.86), (0.62, 0.9), (0.86, 0.78), (0.8, 0.66), (0.72, 0.52), (0.6, 0.46), (0.5, 0.34), (0.36, 0.34), (0.16, 0.36)]
            for s2 in (1, -1): m.poly([(CX + k * a, y + b, CZ - 0.12 * a + s2 * 0.03) for a, b in p], c, (0, 0, s2), None, 1.0)
            for (a, b), (a2, b2) in zip(p, p[1:]): m.poly([(CX + k * a, y + b, CZ - 0.12 * a + 0.03), (CX + k * a2, y + b2, CZ - 0.12 * a2 + 0.03), (CX + k * a2, y + b2, CZ - 0.12 * a2 - 0.03), (CX + k * a, y + b, CZ - 0.12 * a - 0.03)], c, (k * (b - b2), abs(a2 - a), 0), None, 1.0)


def cafe_front(m):
    """On the rear wing's Main St side, x from 0 at the back corner to 12 at the main block. The door's middle is x = 8.7."""
    o = (4.5, 10.3, 0.0, 3.35); sg = GREEN
    if m.lod == 2:
        m.qz(o[0], o[1], -0.3, 3.4, -0.25, sg); m.qz(o[0], o[1], 0, 4.1, 0.04, sg); m.pane(4.8, 8.1, 0.7, 3.1, 0.08, True); m.pane(9.35, 10.1, 0.7, 3.1, 0.08, True); m.cellz(4.6, 10.2, 3.38, 4.08, 0.09, 'cafe')
        m.poly([(4.5, 2.75, 1.15), (10.3, 2.75, 1.15), (10.3, 3.3, 0.1), (4.5, 3.3, 0.1)], BURG, (0, 1, 1)); return o
    m.reveal(*o, 0.22, 'stone', skip='b')
    z = -0.22; m.qz(o[0] - 0.1, o[1] + 0.1, -0.2, 3.45, z - 0.04, BLACK, 1.0)
    for a, b in ((4.5, 4.68), (7.98, 8.2), (9.2, 9.42), (10.12, 10.3)):                                          # posts, a bead on each
        m.box(a, b, 0, 3.35, z, 0.02, sg, 1.0, skip='ktb')
        if m.lod == 0: m.box(a + 0.05, b - 0.05, 0.35, 3.05, 0.02, 0.045, sg, 1.0)
    m.box(4.5, 10.3, 3.12, 3.35, z, 0.0, sg, 1.0, skip='kt')
    for a, b, k in ((4.68, 7.98, 2), (9.42, 10.12, 1)):
        m.box(a, b, 0, 0.62, z, -0.05, sg, 1.0, skip='kb'); m.box(a, b, 0.62, 0.68, z, 0.03, sg, 1.0, skip='klr')
        for i in range(k):
            xa, xb = a + (b - a) * i / k, a + (b - a) * (i + 1) / k
            if m.lod == 0: m.frame(xa + 0.1, xb - 0.1, 0.1, 0.52, -0.05, -0.03, 0.04, sg, 1.0)
            m.pane(xa + 0.03, xb - 0.03, 0.7, 2.55, z + 0.02, True); m.pane(xa + 0.03, xb - 0.03, 2.62, 3.1, z + 0.02, True)
            m.frame(xa, xb, 0.68, 3.12, z + 0.02, z + 0.1, 0.05, sg, flat=m.lod == 1); m.box(xa, xb, 2.55, 2.62, z + 0.02, z + 0.1, sg, 1.0, skip='klr')
            if m.lod == 0:
                with m.small():
                    for j in range(1, 5): xx = xa + (xb - xa) * j / 5; m.box(xx - 0.012, xx + 0.012, 2.62, 3.1, z + 0.02, z + 0.06, sg, 1.0, skip='ktb')
    zi = -0.2
    m.pane(8.36, 9.04, 0.95, 2.12, zi, True); m.pane(8.24, 9.16, 2.36, 3.1, zi, True)
    m.wall(8.2, 9.2, 0.02, 2.24, [(8.36, 9.04, 0.95, 2.12)], 0x5c3420, zi + 0.04, 1.0)
    m.box(8.2, 9.2, 2.24, 2.36, zi, zi + 0.1, sg, 1.0, skip='klr')
    if m.lod == 0:
        m.frame(8.36, 9.04, 0.2, 0.8, zi + 0.04, zi + 0.055, 0.05, 0x5c3420, 1.0); m.reveal(8.36, 9.04, 0.95, 2.12, 0.04, 0x5c3420, 1.0, z=zi + 0.04)
        with m.small(): m.bar((9.11, 0.95, zi + 0.1), (9.11, 1.35, zi + 0.1), 0.025, 0xa8874a)
    m.cellz(4.6, 10.2, 3.42, 4.12, 0.09, 'cafe'); m.box(4.5, 10.3, 3.35, 4.2, 0, 0.08, sg, 1.0); m.box(4.42, 10.38, 4.2, 4.3, 0, 0.2, sg, 1.0)
    # the awning: striped cloth on a light frame, a scalloped valance
    n = (16, 6)[m.lod]; w = 5.7 / n
    for i in range(n):
        x0, x1 = 4.55 + i * w, 4.55 + (i + 1) * w; c = BURG if i % 2 == 0 or m.lod else 0xc6baa0
        m.poly([(x0, 2.78, 1.2), (x1, 2.78, 1.2), (x1, 3.36, 0.09), (x0, 3.36, 0.09)], c, (0, 1, 1)); m.poly([(x0, 2.77, 1.19), (x1, 2.77, 1.19), (x1, 3.35, 0.09), (x0, 3.35, 0.09)], c, (0, -1, -1))
        v = [(x0, 2.78), (x0, 2.6), (x0 + w * 0.25, 2.555), (x0 + w * 0.5, 2.54), (x0 + w * 0.75, 2.555), (x1, 2.6), (x1, 2.78)] if m.lod == 0 else [(x0, 2.78), (x0, 2.56), (x1, 2.56), (x1, 2.78)]
        m.poly([(a, b, 1.2) for a, b in v], c, (0, 0, 1)); m.poly([(a, b, 1.19) for a, b in v], c, (0, 0, -1))
    for x, k in ((4.55, -1), (10.25, 1)): m.poly([(x, 2.78, 1.2), (x, 3.36, 0.09), (x, 2.78, 0.09)], BURG, (k, 0, 0)); m.poly([(x - k * 0.01, 2.78, 1.2), (x - k * 0.01, 3.36, 0.09), (x - k * 0.01, 2.78, 0.09)], BURG, (-k, 0, 0))
    return o


def flat_roof(m, x0, x1, z0, z1, y, nx, nz):
    for i in range(nx):
        for j in range(nz):
            a, b, c, d = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx, z1 - (z1 - z0) * j / nz, z1 - (z1 - z0) * (j + 1) / nz; m.cell((a, y, c), (b, y, c), (b, y, d), (a, y, d), 'membrane', col=(0.62, 0.6, 0.57), crop=(0, 1, 0, 1) if (i + j) % 2 else (1, 0, 0, 1))


def po(lod):
    m = M(lod); L0 = lod == 0; N = (60, 26, 14)[lod]
    front, sides = (10.7,), (2.6, 6.8, 11.0, 15.2, 19.4)
    # main block
    po_face(m, W, (10.9,), lits=(1,), x0=5.2, ends=(0, 1)); pilaster(m, 13.2, 13.9); pilaster(m, 8.55, 9.15)
    with m.at(Matrix.Translation((-W, 0, 0))): po_face(m, W - 5.2, (W - 10.9,), lits=(0,), ends=(1, 0)); pilaster(m, 0.1, 0.8); pilaster(m, W - 9.15, W - 8.55)
    for deg, x, lits in ((90, W, (0, 1, 1, 0, 0)), (-90, -W, (1, 1, 0, 0, 1))):
        mx = turn(x, 0, 0 if deg == 90 else D, deg)
        with m.at(mx):
            po_face(m, -D, sides if deg == 90 else [-D - s for s in sides], lits=lits, ends=(1, 1)); pilaster(m, 0.1, 0.8); pilaster(m, -D - 0.8, -D - 0.1)
            if lod < 2:
                for s in sides: s = s if deg == 90 else -D - s; m.cellz(s - 0.42, s + 0.42, 5.33, 6.17, 0.035, 'grille'); m.outframe(s - 0.42, s + 0.42, 5.33, 6.17, 0, 0.05, 0.06, 'stone')
    if lod < 2:
        for s in (-1, 1): m.outframe(s * 10.9 - 0.62, s * 10.9 + 0.62, 5.4, 6.08, 0, 0.04, 0.07, 'stone')
    with m.at(turn(W, 0, D, 180)): m.wall(-0.12, 2 * W + 0.12, -0.3, FL, [], 'granite', 0.12); m.wall(0, 2 * W, FL, 7.5, [], 'ashlar'); m.poly([(-0.12, FL, 0.12), (2 * W + 0.12, FL, 0.12), (2 * W, FL, 0), (0, FL, 0)], 'granite', (0, 1, 0))
    pr, rg = ent(lod); X = 7.4
    path = [(X, 0), (W, 0), (W, D), (-W, D), (-W, 0), (-X, 0)]; m.sweep(path, pr, rg)
    par = [(0.74, 9.3), (-0.06, 9.4), (-0.06, 9.98), (0.0, 10.0), (0.0, 10.14), (-0.45, 10.16), (-0.45, 9.45)]
    m.sweep(path, par, ['stone', 'ashlar'] + ['stone'] * 4)
    flat_roof(m, -W + 0.3, W - 0.3, D + 0.3, -0.3, 9.46, *((6, 5) if lod < 2 else (1, 1)))
    # the round porch: platform, steps, cheeks, inner wall, columns, ring
    P = (24, 12, 6)[lod]
    m.lathe(CX, CZ, [(8.35, FL), (RD - 0.65, FL)], 'granite', N, -80, 80)
    for a, b in ((-80, -RIDE), (RIDE, 80)): m.lathe(CX, CZ, [(8.29, -0.3), (8.29, 1.33), (8.35, 1.36), (8.35, FL)] if lod < 2 else [(8.35, -0.3), (8.35, FL)], 'granite', (10, 5, 3)[lod], a, b)
    if lod < 2:
        for i in range(8):
            r, y = 8.35 + TREAD * i, FL - RISE * (i + 1); n = (22, 9)[lod]
            m.lathe(CX, CZ, [(r + TREAD, y), (r, y)], 'granite', n, -RIDE, RIDE)
            m.lathe(CX, CZ, [(r, y), (r, y + RISE - 0.035), (r + 0.022, y + RISE - 0.028), (r + 0.022, y + RISE), (r, y + RISE)] if L0 else [(r, y), (r, y + RISE)], 'granite', n, -RIDE, RIDE)
        r = 8.35 + TREAD * 8; m.lathe(CX, CZ, [(r, -0.05), (r, RISE)], 'granite', (22, 9)[lod], -RIDE, RIDE)
    else: m.lathe(CX, CZ, [(8.35 + TREAD * 8, 0), (8.35, FL)], 'granite', 7, -RIDE, RIDE)
    for k in (-1, 1):
        with m.at(turn(CX, 0, CZ, k * (RIDE + 1.6))):
            top = [(8.1, 1.74), (9.0, 1.74), (9.35, 1.68), (9.75, 1.45), (10.2, 1.1), (10.6, 0.84), (11.0, 0.72), (11.45, 0.69), (11.55, 0.6), (11.56, -0.2), (8.1, -0.2)]
            m.slab(top if lod < 2 else [top[0], top[1], top[6], top[8], top[9], top[10]], -0.27, 0.27, 'granite')
    ha = degrees(asin(0.88 / RD))
    m.drum(CX, CZ, RD - (0.1 if lod == 2 else 0), FL, 6.35, [] if lod == 2 else [(d - ha, d + ha, FL, FL + 3.42) for d in DOORS], 'ashlar', (40, 20, 10)[lod], -73, 73)
    m.lathe(CX, CZ, [(RD + 0.02, 6.35), (RD + 0.02, 6.78)], 'key', (40, 20, 10)[lod], -73, 73)
    m.lathe(CX, CZ, [(RD, 6.78), (RD, 7.5)], 'ashlar', (40, 20, 10)[lod], -73, 73)
    if lod < 2:
        for y in (6.29, 6.77): m.lathe(CX, CZ, [(RD, y), (RD + 0.05, y), (RD + 0.05, y + 0.06), (RD, y + 0.06)], 'stone', (40, 20)[lod], -73, 73)
        for a, b in ((-73, -28 - ha - 2.6), (-28 + ha + 2.6, 28 - ha - 2.6), (28 + ha + 2.6, 73)): m.lathe(CX, CZ, [(RD + 0.06, FL), (RD + 0.06, FL + 0.2), (RD, FL + 0.26)], 'stone', (14, 7)[lod], a, b)
        m.lathe(CX, CZ, [(RD, 7.32), (RD + 0.05, 7.34), (RD + 0.12, 7.44), (RD + 0.12, 7.5)], 'stone', (40, 20)[lod], -73, 73)
    m.lathe(CX, CZ, [(RD, 7.5), (RE, 7.5)] if lod == 2 else [(RD, 7.5), (RD + 0.45, 7.5), (RD + 0.45, 7.62), (RC - 0.42, 7.62), (RC - 0.42, 7.5), (RE + 0.05, 7.5)], 'stone', N, -80, 80, col=(0.86, 0.85, 0.84))
    if L0:
        for a in (-56, -28, 0, 28, 56):
            for da in (-10.5, 10.5):                                                                    # coffers' ribs
                with m.at(turn(CX, 0, CZ, a + da)): m.box(-0.08, 0.08, 7.53, 7.62, RD + 0.45, RC - 0.42, 'stone', skip='kft')
    for d in COLS: column(m, d)
    for d in DOORS: porch_door(m, d)
    ring = ring_path(RE, -81, 81, N); m.sweep(ring, pr, rg)
    # the letters in the frieze: one long cell bent round it
    n = (14, 8, 4)[lod]; R = RE + 0.085 if lod < 2 else RE + 0.12
    for i in range(n):
        a0, a1 = [radians(-28.5 + 57 * q / n) for q in (i, i + 1)]; yb, yt = 8.13, 8.6
        m.cell((CX + R * sin(a0), yb, CZ + R * cos(a0)), (CX + R * sin(a1), yb, CZ + R * cos(a1)), (CX + R * sin(a1), yt, CZ + R * cos(a1)), (CX + R * sin(a0), yt, CZ + R * cos(a0)), 'name', crop=(i / n, (i + 1) / n, 0, 1))
    m.lathe(CX, CZ, [(RE + 0.74, 9.3), (RE + 0.77, 9.31), (RE + 0.77, 9.36), (RE + 0.6, 9.42), (5.6, 9.95)] if lod < 2 else [(RE + 0.74, 9.3), (5.6, 9.95)], 'stone', N, -90 if lod < 2 else -90, 90, col=COPPER, a=0.0)
    # attic drum, dome, lantern
    n = (48, 24, 12)[lod]; 
    m.drum(CX, CZ, 5.45, 9.4, 10.95, [], 'ashlar', n, 0, 360)
    if lod < 2:
        for a in range(0, 360, 45):
            with m.at(turn(CX, 0, CZ, a + 22.5)): m.outframe(-0.55, 0.55, 10.15, 10.65, 5.38, 5.47, 0.09, 'stone'); m.pane(-0.55, 0.55, 10.15, 10.65, 5.452, a in (0, 315, 45)); m.box(-0.02, 0.02, 10.15, 10.65, 5.45, 5.465, WHITE, 1.0, skip='ktb')
    m.lathe(CX, CZ, [(5.45, 10.9), (5.55, 10.93), (5.75, 11.0), (5.75, 11.1), (5.82, 11.16), (5.82, 11.22), (5.3, 11.24), (5.3, 11.42), (4.9, 11.45), (4.9, 11.6)] if lod < 2 else [(5.45, 10.95), (5.8, 11.1), (5.3, 11.4), (4.9, 11.6)], 'stone', n)
    dm = [(4.9 * cos(t), 11.6 + 1.15 * sin(t)) for t in [radians(q) for q in ((0, 14, 28, 42, 56, 68, 78) if L0 else (0, 25, 50, 77))]]; m.lathe(CX, CZ, dm, 'stone', n, col=COPPER)
    y = 12.66; lh = 1.1                                                                                       # the lantern: tall and slim, eight columns
    m.lathe(CX, CZ, [(1.12, y - 0.1), (1.12, y + 0.2), (1.0, y + 0.24), (1.0, y + 0.42), (0.0, y + 0.42)], 'stone', (24, 12, 8)[lod])
    if lod < 2:
        with m.small():
            for i in range(8):
                a = radians(i * 45 + 22.5); x, z = CX + 0.74 * sin(a), CZ + 0.74 * cos(a); m.lathe(x, z, [(0.12, y + 0.42), (0.12, y + 0.5), (0.1, y + 0.54), (0.085, y + 1.72 + lh), (0.12, y + 1.84 + lh), (0.12, y + 1.9 + lh)], 'stone', (10, 5)[lod])
        m.lathe(CX, CZ, [(0.42, y + 0.42), (0.42, y + 1.9 + lh)], 'stone', (12, 6)[lod], col=(0.6,) * 3)
    else: m.lathe(CX, CZ, [(0.7, y + 0.42), (0.7, y + 1.9 + lh)], 'stone', 6)
    m.lathe(CX, CZ, [(0.0, y + 1.9 + lh), (0.88, y + 1.9 + lh), (0.88, y + 2.12 + lh), (0.96, y + 2.15 + lh), (1.06, y + 2.24 + lh), (1.06, y + 2.32 + lh), (0.8, y + 2.36 + lh), (0.72, y + 2.5 + lh), (0.4, y + 2.68 + lh), (0.2, y + 2.72 + lh), (0.17, y + 2.86 + lh)] if lod < 2 else [(0.0, y + 1.9 + lh), (0.95, y + 1.9 + lh), (1.06, y + 2.3 + lh), (0.2, y + 2.75 + lh)], 'stone', (24, 12, 6)[lod])
    eagle(m, y + 2.84 + lh)
    # iron: rails up the steps, railings behind the cheeks, two lamps
    if L0:
        for a in (-14, 14):
            with m.at(turn(CX, 0, CZ, a)):
                sl = FL / (TREAD * 8 + 0.3); zb = 8.35 + TREAD * 8 + 0.12
                with m.small():
                    A, Bp = Vector((0, FL, 8.32)), Vector((0, 0.0, zb))
                    for h, t in ((0.92, 0.05), (0.8, 0.025), (0.16, 0.025)): m.bar(A + Vector((0, h, 0)), Bp + Vector((0, h + 0.02, 0)), t, d=0.035)
                    for i in range(1, 21): k = A + (Bp - A) * (i / 21); m.bar(k + Vector((0, 0.16, 0)), k + Vector((0, 0.9, 0)), 0.016)
                    for p in (A, Bp + Vector((0, -0.02, 0))): m.bar(p, p + Vector((0, 0.98, 0)), 0.06); m.ball(p.x, p.y + 1.03, p.z, 0.055, IRON, 1.0, 8)
        for k in (-1, 1): fence(m, [(CX + 8.12 * sin(radians(k * a)), FL, CZ + 8.12 * cos(radians(k * a))) for a in (52.5, 60.5, 68.5, 76.0)], 0, 0.95)
    elif lod == 1:
        with m.small():
            for a in (-14, 14):
                with m.at(turn(CX, 0, CZ, a)): m.bar((0, FL + 0.92, 8.32), (0, 0.94, 11.2), 0.05); m.bar((0, 0, 11.2), (0, 0.98, 11.2), 0.05); m.bar((0, FL, 8.32), (0, FL + 0.98, 8.32), 0.05)
    for k in (-1, 1): globe_lamp(m, CX + 8.02 * sin(radians(k * 50.5)), FL, CZ + 8.02 * cos(radians(k * 50.5)))
    # rear wing
    top = 7.0; Wd = D - RZ
    def rear(mx, w, wins, holes, reg='ashlar'):
        with m.at(mx):
            H = [] if lod == 2 else [(x - 0.6, x + 0.6, 2.2, 4.6) for x in wins] + list(holes); BH = [] if lod == 2 else [h for h in holes]
            m.wall(-0.06, w + 0.06, -0.3, 0.9, BH, 'granite', 0.06); m.poly([(0, 0.9, 0.06), (w, 0.9, 0.06), (w, 0.96, 0), (0, 0.96, 0)], 'granite', (0, 1, 1)) if not holes else [m.poly([(a, 0.9, 0.06), (b, 0.9, 0.06), (b, 0.96, 0), (a, 0.96, 0)], 'granite', (0, 1, 1)) for a, b in ((0, holes[0][0]), (holes[0][1], w))]
            m.wall(0, w, 0.96 if not holes else 0.96, top - 0.5, [h for h in H], reg)
            for i, x in enumerate(wins): sash(m, x, 2.2, 1.2, 2.4, i == 0, trim=0.14)
            for h in holes:
                if lod < 2:
                    for x, n in ((h[0], (1, 0, 0)), (h[1], (-1, 0, 0))): m.poly([(x, 0, 0), (x, 0, 0.06), (x, 0.9, 0.06), (x, 0.9, 0)], 'granite', n)
    rear(turn(-RW, 0, RZ, -90), Wd, (2.3,), [(4.5, 10.3, -0.3, 3.35)])
    with m.at(turn(-RW, 0, RZ, -90)): cafe_front(m)
    rear(turn(RW, 0, D, 90), Wd, (1.8, 4.6), [(7.4, 10.4, -0.3, 3.2)])
    with m.at(turn(RW, 0, D, 90)):                                                                             # the old mail dock
        if lod < 2: m.reveal(7.4, 10.4, 0, 3.2, 0.3, 'stone', skip='b')
        m.cellz(7.4, 10.4, -0.05, 3.2, -0.3 if lod < 2 else 0.07, 'louvre', 1.0, (0.35, 0.4, 0.38), (0, 1, 0, 1)); m.box(6.9, 10.9, 3.45, 3.6, 0, 1.3, IRON, 1.0)
        if L0:
            for x in (7.1, 10.7): m.bar((x, 3.6, 1.2), (x, 4.7, 0.02), 0.03)
    rear(turn(RW, 0, RZ, 180), 2 * RW, (3.2, 8.0, 12.8, 17.6, 22.4), [])
    rp = [(RW, D), (RW, RZ), (-RW, RZ), (-RW, D)]
    m.sweep(rp, [(0, top - 0.5), (0.08, top - 0.5), (0.08, top - 0.12), (0.14, top - 0.08), (0.14, top), (0.4, top + 0.05), (0.4, top + 0.2), (0.48, top + 0.32), (-0.03, top + 0.38), (-0.03, top + 0.8), (-0.4, top + 0.82), (-0.4, top + 0.3)] if lod < 2 else [(0, top - 0.5), (0.45, top + 0.3), (-0.03, top + 0.38), (-0.03, top + 0.8), (-0.4, top + 0.82), (-0.4, top + 0.3)], ['stone'] * 3 + ['dentil'] + ['stone'] * 7 if lod < 2 else 'stone')
    flat_roof(m, -RW + 0.2, RW - 0.2, RZ + 0.2, D, top + 0.32, *((6, 3) if lod < 2 else (1, 1)))
    if lod < 2:
        with m.small():
            for x, z, w, h in ((-5, -28, 1.6, 1.1), (4, -29.5, 1.2, 0.8)):
                m.box(x - w / 2, x + w / 2, top + 0.4, top + 0.4 + h, z - w / 2, z + w / 2, 0xa9aba8, 1.0, skip=''); m.cellz(x - w * 0.4, x + w * 0.4, top + 0.5, top + 0.3 + h, z + w / 2 + 0.01, 'louvre', 1.0)
        for x, z in ((0, -12.5), (6.5, -16), (-6.5, -16)): m.box(x - 0.9, x + 0.9, 9.46, 9.85, z - 1.3, z + 1.3, 0x8f938f, 1.0); m.poly([(x - 0.8, 9.87, z + 1.2), (x + 0.8, 9.87, z + 1.2), (x + 0.8, 9.87, z - 1.2), (x - 0.8, 9.87, z - 1.2)], 0x5b666a, (0, 1, 0), None, 1.0)
        m.box(-8.2, -7.1, 9.4, 11.9, -20.6, -19.5, 'ashlar', skip='b'); m.box(-8.3, -7.0, 11.9, 12.05, -20.7, -19.4, 'stone', skip='')
    # in front: paved walks, a white flagpole, the square's board
    if lod < 2:
        r0, r1 = 8.35 + TREAD * 8 - 0.02, 13.6; n = 14
        for i in range(n):
            a0, a1 = [radians(-56 + 112 * q / n) for q in (i, i + 1)]
            for ra, rb in ((r0, (r0 + r1) / 2), ((r0 + r1) / 2, r1)): m.cell((CX + rb * sin(a0), 0.03, CZ + rb * cos(a0)), (CX + rb * sin(a1), 0.03, CZ + rb * cos(a1)), (CX + ra * sin(a1), 0.03, CZ + ra * cos(a1)), (CX + ra * sin(a0), 0.03, CZ + ra * cos(a0)), 'brick')
        m.lathe(CX, CZ, [(r1 + 0.14, 0.0), (r1 + 0.14, 0.07), (r1, 0.07), (r1, 0.02)], 'granite', (24, 12)[lod], -56, 56)
        def walk(x0, x1, z0, z1, nx, nz):
            for i in range(nx):
                for j in range(nz):
                    a, b = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx; c, d = z1 - (z1 - z0) * j / nz, z1 - (z1 - z0) * (j + 1) / nz; m.cell((a, 0.025, c), (b, 0.025, c), (b, 0.025, d), (a, 0.025, d), 'brick')
        walk(-17.6, -9.6, 5.0, 7.4, 5, 2); walk(-1.3, 1.3, 11.9, 25.4, 2, 8); walk(-16.2, -12.85, -28.2, -22.2, 2, 4)
        fx, fz = 5.4, 14.6
        m.lathe(fx, fz, [(0.42, 0), (0.42, 0.24), (0.3, 0.3), (0.3, 0.52), (0.2, 0.62), (0.13, 0.7)], 'granite', (16, 8)[lod]); m.lathe(fx, fz, [(0.11, 0.6), (0.1, 5), (0.05, 13.4)], 0xe8e7e2, (12, 6)[lod], a=1.0); m.ball(fx, 13.5, fz, 0.13, 0xb99544, 1.0, 8)
        q = (9, 4)[lod]
        with m.small():
            f = lambda t: (0.05 + 2.75 * t, 0.16 * sin(t * 7.0) * t ** 0.6, -0.28 * t ** 1.6)
            for i in range(q):
                t0, t1 = i / q, (i + 1) / q; (xa, za, da), (xb, zb, db) = f(t0), f(t1); y0, y1 = 11.55, 13.1
                p = [(fx + xa, y0 + da, fz + za), (fx + xb, y0 + db, fz + zb), (fx + xb, y1 + db, fz + zb), (fx + xa, y1 + da, fz + za)]
                m.cell(*p, 'flag', crop=(t0, t1, 0, 1)); m.cell(p[1], p[0], p[3], p[2], 'flag', crop=(t1, t0, 0, 1))
        with m.at(turn(-11.4, 0, 14.0, -14)):
            for x in (-0.92, 0.92): m.box(x - 0.07, x + 0.07, 0, 1.75, -0.07, 0.07, 0xe5e1d6, 1.0, skip='b'); m.box(x - 0.1, x + 0.1, 1.75, 1.82, -0.1, 0.1, 0xe5e1d6, 1.0, skip='')
            m.box(-0.85, 0.85, 0.72, 1.48, -0.04, 0.04, 0x4f171b, 1.0, skip=''); m.cellz(-0.82, 0.82, 0.76, 1.44, 0.045, 'square', 1.0); m.cell((0.82, 0.76, -0.045), (-0.82, 0.76, -0.045), (-0.82, 1.44, -0.045), (0.82, 1.44, -0.045), 'square', 1.0)
    return m


# ── The hotel ────────────────────────────────────────────────────────────────────────────────────────────────────────

P_ = 0.96
HW, HD = 40 * P_, 24.0
F2, F3, F4, RF = 5.025, 8.375, 11.725, 15.075


def hwin(m, x0, x1, y0, y1, d=0.32, parts=(0.66,), lit=False, rows=(), z=0.0, sill=True, lits=None, col=BLACK, rv='stone', rc=(1.03, 1.03, 1.05)):
    """A dark-framed window in a hole already cut. parts: where the uprights stand (0..1); rows: heights of the cross bars."""
    if m.lod == 2:
        ys = [y0, *[r for r in rows], y1]
        for a, b in zip(ys, ys[1:]): m.pane(x0, x1, a + 0.03, b - 0.03, z + 0.04, lit)
        m.qz(x0, x1, y0, y1, z + 0.02, col, 1.0); return
    m.reveal(x0, x1, y0, y1, d, rv, z=z, a=1.0 if rv == 'zinc' else 0.0, col=rc if rv == 'stone' else None); zz = z - d; t = 0.065; f = m.lod == 1
    e0, dp = (0.004, 0.03) if f else (0.02, 0.12)                                                                # (the phone's frames have no sides: they lie close on glass that runs to the edge, or one sees past it; panes that touch would share one room)
    xs = [x0, *[x0 + (x1 - x0) * p for p in parts], x1]; ys = [y0, *rows, y1]
    for i, (a, b) in enumerate(zip(xs, xs[1:])):
        for j, (c, e) in enumerate(zip(ys, ys[1:])): m.pane(a + e0, b - e0, c + e0, e - e0, zz, lit if lits is None else lits[(i + j) % len(lits)])
    m.frame(x0, x1, y0, y1, zz, zz + dp, t, col, flat=f)
    for x in xs[1:-1]: m.box(x - t / 2, x + t / 2, y0 + t, y1 - t, zz, zz + dp - 0.01, col, 1.0, skip='ktblr' if f else 'ktb')
    for y in rows: m.box(x0 + t, x1 - t, y - t / 2, y + t / 2, zz, zz + (dp - 0.01 if f else 0.1), col, 1.0, skip='kblr' if f else 'klr')
    if not f and sill:
        with m.small(): m.box(x0 - 0.02, x1 + 0.02, y0 - 0.035, y0 + 0.012, z - d, z + 0.05, col, 1.0)


def slot(m, a, b, lit):
    """A narrow dark window two floors high; a dark metal panel hides the floor between."""
    x0, x1 = a * P_, b * P_; hwin(m, x0, x1, 0.3, 8.04, 0.42, (0.7,), lit, (2.55, 4.55, 5.35), sill=False, lits=(lit, lit) if m.lod else (lit, False, lit))
    if m.lod < 2: m.qz(x0 + 0.06, x1 - 0.06, 4.55, 5.35, -0.355, 0x2a2c2f, 1.0)


def sconce(m, x, y=2.55, z=0.0):
    if m.lod == 2: return
    with m.small():
        with m.at(Matrix.Translation((x, 0, z + 0.13))): m.lathe(0, 0, [(0.0, y - 0.21), (0.055, y - 0.2), (0.055, y + 0.2), (0.0, y + 0.21)], BLACK, (10, 6)[m.lod], a=1.0); m.box(-0.03, 0.03, y - 0.06, y + 0.06, -0.13, 0, BLACK, 1.0)


def planter(m, x, z, w=1.5):
    if m.lod == 2: return
    if m.lod == 1:                                                                                              # the shrubs of the tree field are not drawn on phones: rough green heads stand in, inside the real ones elsewhere
        with m.small():
            for i, u in enumerate((-0.3, 0, 0.3)):
                k = 0.9 + 0.2 * rnd(x, i); m.lathe(x + u * w, z, [(0.12, 0.48), (0.27 * k, 0.66), (0.24 * k, 0.88 * k), (0.02, 1.02 * k)], (0x3c5a30, 0x456538, 0x38552d)[i], 7, 20 * i, 360 + 20 * i)
    m.box(x - w / 2, x + w / 2, 0, 0.56, z - 0.24, z + 0.24, 0x2b2d2f, 1.0, skip='bt'); m.poly([(x - w / 2 + 0.03, 0.5, z - 0.21), (x + w / 2 - 0.03, 0.5, z - 0.21), (x + w / 2 - 0.03, 0.5, z + 0.21), (x - w / 2 + 0.03, 0.5, z + 0.21)], 0x3a2c20, (0, 1, 0))


def ho(lod):
    m = M(lod); L0 = lod == 0
    E0, E1, EH = 12 * P_, 19 * P_, 3.72                                  # the entrance bay
    slots = ((2, 5), (7, 10), (21, 24)); up = {F3: (2, 7, 12, 16, 21, 26, 31, 35), F4: (3, 8, 12, 17, 22, 27, 31, 36)}
    G0, G1 = 26 * P_, 38 * P_
    holes = [(a * P_, b * P_, 0.3, 8.04) for a, b in slots] + [(E0, E1, -0.2, EH), (E0, E1, 4.12, 4.95), (G0, G1, -0.2, 4.0)]
    f2 = [(13, 15), (16, 18), (27, 29), (31, 33), (35, 37)]
    holes += [(a * P_, b * P_, 5.75, 7.95) for a, b in f2]
    for f, xs in up.items(): holes += [(a * P_, (a + 2) * P_, f + 0.7, f + 2.9) for a in xs]
    m.wall(0, HW, -0.2, RF, [] if lod == 2 else holes, 'panel')
    if lod < 2:
        ph = [h for h in holes if h[2] < 0]; x = 0.0; runs = []                                                      # the plinth, dark granite
        for h in sorted(ph):
            if h[0] > x: runs.append((x, h[0]))
            x = h[1]
        runs.append((x, HW))
        for a, b in runs: m.box(a, b, -0.2, 0.3, 0, 0.035, 'granite', col=(0.32, 0.33, 0.34), skip='kb')
        for y in (F2 - 0.02, F3 - 0.02, F4 - 0.02, RF - 0.03):                                                 # an open joint at each floor
            x = 0.0
            for h in sorted([h for h in holes if h[2] < y < h[3]]) + [(HW, HW, 0, 0)]:
                if h[0] > x:
                    with m.small(): m.qz(x, h[0], y - 0.02, y + 0.02, 0.004, 0x8d8679)
                x = h[1]
    lits = {(2, 5): True, (7, 10): True, (21, 24): True}
    for a, b in slots: slot(m, a, b, lits[(a, b)])
    for i, (a, b) in enumerate(f2): hwin(m, a * P_, b * P_, 5.75, 7.95, lit=i in (0, 3), rows=(6.35,), lits=(i in (0, 3),))
    for f, xs in up.items():
        for i, a in enumerate(xs): on = rnd(a, f, 5) > 0.45; hwin(m, a * P_, (a + 2) * P_, f + 0.7, f + 2.9, lit=on, rows=(f + 1.3,), parts=(0.34,) if i % 3 == 1 else (0.66,), lits=(on,))
    # entrance: a deep bay lined with boards, glass doors under a steel canopy
    dp = 1.35; w = E1 - E0
    if lod == 2:
        # sheets inside the shell, where the glass really stands: with the sun behind the hotel they keep the light off its thresholds
        m.qz(E0 - 0.5, E1 + 0.5, -0.2, EH + 0.3, -dp - 0.05, BLACK); m.qz(0.5, HW - 0.5, -0.2, 8.0, -0.45, BLACK)
        m.qz(E0, E1, 0, EH, 0.02, BLACK, 1.0)
        for i in range(4): m.pane(E0 + w * i / 4 + 0.05, E0 + w * (i + 1) / 4 - 0.05, 0.1, EH - 0.1, 0.05, True)
        m.pane(E0, E1, 4.12, 4.95, 0.05, False)                                # dark, so the lit name in front of it can be read
    else:
        z = -dp; m.qz(E0 - 0.1, E1 + 0.1, -0.15, EH + 0.15, z - 0.03, BLACK, 1.0)
        for x, n in ((E0, (1, 0, 0)), (E1, (-1, 0, 0))): m.poly([(x, -0.02, 0), (x, -0.02, z), (x, EH, z), (x, EH, 0)], 'wood', n, [(-0.02 * 1, 0), (-0.02, dp), (EH, dp), (EH, 0)], 1.0)
        m.qz(E0, E1, EH - 0.01, 3.76, 0.003, 'wood', 1.0)
        m.poly([(E0, EH - 0.01, 0), (E1, EH - 0.01, 0), (E1, EH - 0.01, z), (E0, EH - 0.01, z)], 'wood', (0, -1, 0), [(E0, 0), (E1, 0), (E1, dp), (E0, dp)], 1.0)
        m.poly([(E0, 0.012, 0.02), (E1, 0.012, 0.02), (E1, 0.012, z), (E0, 0.012, z)], 'granite', (0, 1, 0), col=(0.45, 0.45, 0.46))
        m.reveal(E0, E1, 4.12, 4.95, 0.3, 'stone', skip=''); m.pane(E0 + 0.03, E1 - 0.03, 4.15, 4.92, -0.28, False); m.frame(E0, E1, 4.12, 4.95, -0.28, -0.18, 0.06, BLACK, flat=lod == 1)
        for i in range(1, 7): m.box(E0 + w * i / 7 - 0.025, E0 + w * i / 7 + 0.025, 4.16, 4.92, -0.28, -0.19, BLACK, 1.0, skip='ktb')
        dc = 14.8; cuts = [E0, 13.55, 13.85, 15.75, 16.05, E1]                                                                # side light, post, doors, post, side light
        for i, (a, b) in enumerate(((E0, 13.75), (15.85, E1))):
            n = 2; m.box(a, b, 0, 0.16, z, z + 0.1, BLACK, 1.0, skip='kblr')
            for j in range(n):
                xa, xb = a + (b - a) * j / n, a + (b - a) * (j + 1) / n; m.pane(xa + 0.03, xb - 0.03, 0.16, 2.6, z + 0.01, True); m.pane(xa + 0.03, xb - 0.03, 2.68, EH - 0.03, z + 0.01, True); m.frame(xa, xb, 0.12, EH, z, z + 0.1, 0.05, BLACK, flat=lod == 1); m.box(xa, xb, 2.6, 2.68, z, z + 0.1, BLACK, 1.0, skip='klr')
        m.box(13.75, 15.85, 2.55, 2.7, z, z + 0.12, BLACK, 1.0, skip='klr'); m.pane(13.8, 15.8, 2.72, EH - 0.03, z + 0.01, True); m.box(13.7, 13.82, 0, EH, z, z + 0.13, BLACK, 1.0, skip='ktb'); m.box(15.78, 15.9, 0, EH, z, z + 0.13, BLACK, 1.0, skip='ktb')
        for a, b, hx in ((13.82, 14.79, 14.66), (14.81, 15.78, 14.94)):
            m.pane(a + 0.06, b - 0.06, 0.24, 2.48, z + 0.03, True); m.frame(a, b, 0.02, 2.55, z + 0.02, z + 0.08, 0.075, BLACK, flat=lod == 1); m.box(a + 0.07, b - 0.07, 0.02, 0.26, z + 0.02, z + 0.08, BLACK, 1.0, skip='klrb')
            if L0:
                with m.small():
                    m.bar((hx, 0.75, z + 0.15), (hx, 1.75, z + 0.15), 0.032, 0xb9bcbd)
                    for y in (0.85, 1.65): m.bar((hx, y, z + 0.08), (hx, y, z + 0.15), 0.02, 0xb9bcbd)
        m.poly([(13.7, 0.02, z + 0.2), (15.9, 0.02, z + 0.2), (15.9, 0.02, z + 1.5), (13.7, 0.02, z + 1.5)], 0x33302d, (0, 1, 0))
    # canopy: angled ends, boards underneath, the name standing on its edge
    c0, c1, o = E0 - 0.42, E1 + 0.42, 2.3; yb, yt = 3.74, 4.04; pl = [(c0 + 0.0, 0.0), (c0 + 0.55, o), (c1 - 0.55, o), (c1, 0.0)]
    m.sweep(pl, [(0, yb - 0.02), (0, yt)] if lod else [(-0.12, yb), (-0.12, yb - 0.03), (0, yb - 0.03), (0, yb + 0.05), (-0.02, yb + 0.06), (-0.02, yt - 0.05), (0, yt - 0.04), (0, yt)], BLACK, a=1.0)
    m.poly([(x, yb, z) for x, z in pl], 'wood', (0, -1, 0), [(x, z) for x, z in pl], 1.0); m.poly([(x, yt, z) for x, z in pl], 0x34373a, (0, 1, 0), None, 1.0)
    if lod < 2:
        with m.small():
            for x in (c0 + 1.3, c0 + 2.85, (c0 + c1) / 2, c1 - 2.85, c1 - 1.3):
                for zz in (0.6, 1.6): m.lathe(x, zz, [(0.0, yb - 0.005), (0.085, yb - 0.005)], LAMP, (12, 6)[lod], a=0.92)
            for x in (c0 + 1.2, c1 - 1.2): m.bar((x, yt, o - 0.35), (x, 6.2, 0.02), 0.03); m.box(x - 0.07, x + 0.07, 6.08, 6.3, 0, 0.03, BLACK, 1.0)
        text(m, 'STILLWOOD', 0.52, Matrix.Translation(((c0 + c1) / 2, yt + 0.13, o - 0.09)), LAMP, 0.92, 0.05 if L0 else 0.0, 2 if L0 else 1, side=0x2a2b2c)
        with m.small():                                                                                    # a rail on short feet carries the letters clear of the canopy's edge
            m.box(E0 + 0.6, E1 - 0.6, yt + 0.1, yt + 0.13, o - 0.12, o - 0.05, BLACK, 1.0)
            for i in range(5): x = E0 + 0.7 + (w - 1.4) * i / 4; m.box(x - 0.02, x + 0.02, yt, yt + 0.1, o - 0.11, o - 0.07, BLACK, 1.0, skip='tb')
    else:
        m.qz(c0 + 1.3, c1 - 1.3, yt + 0.13, yt + 0.6, o - 0.07, 0xb8ac94)
    # the restaurant: a run of glass, its own door and sign box
    xs = [G0, 25.92, 27.36, *[27.36 + 2.28 * i for i in range(1, 5)]]
    if lod == 2:
        m.qz(G0, G1, 0, 4.0, 0.02, BLACK, 1.0)
        for a, b in zip(xs, xs[1:]): m.pane(a + 0.06, b - 0.06, 0.5, 3.9, 0.05, True)
    else:
        z = -0.3; m.reveal(G0, G1, -0.02, 4.0, 0.3, 'stone', skip='b'); f = lod == 1; m.qz(G0 - 0.1, G1 + 0.1, -0.15, 4.1, z - 0.04, BLACK, 1.0)
        for i, (a, b) in enumerate(zip(xs, xs[1:])):
            if i == 1:
                zz = z - 0.0
                m.pane(a + 0.14, b - 0.14, 0.26, 2.42, zz, True); m.frame(a, b, 0.0, 2.55, zz, zz + 0.07, 0.13, BLACK, flat=f); m.box(a + 0.1, b - 0.1, 0.02, 0.28, zz, zz + 0.06, BLACK, 1.0, skip='klrb')
                m.box(a, b, 2.5, 2.62, zz, zz + 0.12, BLACK, 1.0, skip='klr'); m.pane(a + 0.03, b - 0.03, 2.64, 3.93, zz, True); m.box(a, b, 3.92, 4.0, zz, zz + 0.1, BLACK, 1.0, skip='klrt')
                if L0:
                    with m.small(): m.bar((b - 0.2, 0.8, zz + 0.13), (b - 0.2, 1.75, zz + 0.13), 0.032, 0xb9bcbd)
            else:
                m.box(a, b, -0.02, 0.46, z, z + 0.16, 0x2c2e31, 1.0, skip='kblr'); m.pane(a + 0.03, b - 0.03, 0.48, 2.98, z, True); m.pane(a + 0.03, b - 0.03, 3.08, 3.95, z, True)
                m.frame(a, b, 0.44, 4.0, z, z + 0.1, 0.045, BLACK, flat=f); m.box(a, b, 2.98, 3.08, z, z + 0.1, BLACK, 1.0, skip='klr')
            if i: m.box(a - 0.05, a + 0.05, -0.02, 4.0, z, z + 0.18, BLACK, 1.0, skip='ktb')
        m.box(24.98, 28.9, 4.1, 4.9, 0, 0.12, 0x26272a, 1.0); m.cellz(25.0, 28.88, 4.105, 4.895, 0.125, 'diner', 1.0)
        if L0:
            with m.small():
                for x in (25.6, 26.94, 28.3): m.bar((x, 5.0, 0.0), (x, 5.12, 0.42), 0.022); m.box(x - 0.07, x + 0.07, 5.0, 5.12, 0.38, 0.52, BLACK, 1.0, skip='')
    if lod == 2: m.cellz(25.0, 28.88, 4.105, 4.895, 0.06, 'diner', 1.0)
    # the tall sign beside the door
    bx = 11.0 * P_; by0, by1 = 6.3, 11.9; bw = 0.12
    if lod < 2:
        m.box(bx - bw, bx + bw, by0, by1, 0.22, 1.52, BLACK, 1.0, skip='lr'); m.box(bx - bw, bx + bw, by0, by1, 0.22, 0.24, BLACK, 1.0, skip='flrtb')
    else: m.box(bx - bw, bx + bw, by0, by1, 0.0, 1.52, BLACK, 1.0, skip='klr')
    m.cell((bx - bw, by0, 0.22), (bx - bw, by0, 1.52), (bx - bw, by1, 1.52), (bx - bw, by1, 0.22), 'blade', 0.92, crop=(0, 1, 0, 1)); m.cell((bx + bw, by0, 1.52), (bx + bw, by0, 0.22), (bx + bw, by1, 0.22), (bx + bw, by1, 1.52), 'blade', 0.92)
    if lod < 2:
        for y in (by0 + 0.5, by1 - 0.5): m.box(bx - 0.05, bx + 0.05, y - 0.05, y + 0.05, 0, 0.22, BLACK, 1.0, skip='kf')
        for x in (1.0, 6.0, 20.0, 25.0, 39.0): sconce(m, x * P_)
        for x in (1.0 * P_ + 0.9, 20 * P_): planter(m, x + (0.0 if x > 5 else -0.4), 0.36)
        for x in (30.8, 35.3): planter(m, x, 0.36, 1.9)
    # sides, back, roof
    def side(mx, w, tall, wins, extra=()):
        with m.at(mx):
            H = [(a * P_, b * P_, 0.3, 14.62) for a, b in tall] + [(a * P_, (a + 2) * P_, f + 0.7, f + 2.9) for f, xs in wins.items() for a in xs] + list(extra)
            m.wall(0, w, -0.2, RF, [] if lod == 2 else H, 'panel')
            if lod < 2:
                x = 0.0
                for h in sorted([h for h in H if h[2] < 0]) + [(w, w, 0, 0)]:
                    if h[0] > x: m.box(x, h[0], -0.2, 0.3, 0, 0.035, 'granite', col=(0.32, 0.33, 0.34), skip='kb')
                    x = h[1]
            for a, b in tall: hwin(m, a * P_, b * P_, 0.3, 14.62, 0.42, (0.7,), True, (2.55, 4.55, 5.35, 7.9, 8.7, 11.25, 12.05), sill=False, lits=(True, False, False) if lod < 2 else None)
            for f, xs in wins.items():
                for a in xs: on = rnd(a, f, w) > 0.55; hwin(m, a * P_, (a + 2) * P_, f + 0.7, f + 2.9, lit=on, rows=(f + 1.3,), lits=(on,))
    sw = {F2: (9, 14, 19), F3: (8, 13, 18), F4: (9, 14, 20)}
    side(turn(HW, 0, 0, 90), HD, ((3, 5),), sw); side(turn(0, 0, -HD, -90), HD, ((20, 22),), {f: tuple(23 - a for a in xs) for f, xs in sw.items()})
    bk = tuple(range(2, 38, 5)); so = (5 * P_, 7.4 * P_, -0.2, 2.6)
    side(turn(HW, 0, -HD, 180), HW, (), {F2: bk, F3: bk, F4: bk}, [so])
    with m.at(turn(HW, 0, -HD, 180)):
        if lod < 2:
            m.reveal(*so, 0.2, 'stone', skip='b'); m.qz(so[0], so[1], -0.02, 2.6, -0.2, 0x3b3f42, 1.0); m.box((so[0] + so[1]) / 2 - 0.01, (so[0] + so[1]) / 2 + 0.01, 0, 2.6, -0.2, -0.19, 0x15181a, 1, skip='ktb'); m.box(so[0] - 0.3, so[1] + 0.3, 2.75, 2.87, 0, 1.0, BLACK, 1.0)
        m.cellz(24, 26.4, 1.0, 3.0, 0.02, 'louvre', 1.0, (0.5, 0.5, 0.5))
    cr = [(0, 0), (HW, 0), (HW, -HD), (0, -HD)]
    m.sweep(cr, [(0.0, RF), (0.0, 16.0), (0.05, 16.0), (0.05, 16.12), (-0.38, 16.12), (-0.38, 15.2)] if lod < 2 else [(0, RF), (0, 16.12), (-0.38, 16.12), (-0.38, 15.2)], ['panel', BLACK, BLACK, BLACK, 0x9a968c] if lod < 2 else ['panel', BLACK, 0x9a968c], closed=True)
    flat_roof(m, 0.3, HW - 0.3, -HD + 0.3, -0.3, 15.25, *((8, 5) if lod < 2 else (1, 1)))
    m.box(15.5, 24.5, 15.25, 18.3, -15.5, -9.0, 0x3b3e41, 1.0, skip='b')
    if lod < 2:
        m.box(15.42, 24.58, 18.3, 18.42, -15.58, -8.92, BLACK, 1.0, skip=''); m.pane(16.0, 20.0, 15.9, 17.7, -8.96, True)
        with m.small():
            for i in range(18): x = 15.5 + 9 * i / 18; m.box(x, x + 0.05, 15.25, 18.3, -9.0, -8.97, 0x2d3032, 1.0, skip='ktb') if not 15.9 < x < 20.1 else None
            for x, z, w, h in ((6, -7, 2.0, 1.3), (6, -11, 2.0, 1.3), (31, -14, 2.4, 1.5), (34.5, -14, 1.6, 1.1), (30, -19, 1.2, 0.9)):
                m.box(x - w / 2, x + w / 2, 15.4, 15.4 + h, z - w / 2, z + w / 2, 0xaeb0ad, 1.0, skip='b'); m.cellz(x - w * 0.42, x + w * 0.42, 15.5, 15.3 + h, z + w / 2 + 0.012, 'louvre', 1.0); m.lathe(x, z, [(w * 0.3, 15.4 + h), (w * 0.3, 15.5 + h), (0.0, 15.5 + h)], 0x55585a, 10, a=1.0)
    with m.at(turn(HW, 0, 0, 90)):
        if lod < 2: text(m, 'STILLWOOD', 0.7, Matrix.Translation((14.6, 15.2, 0.05)), 0x232527, 1.0, 0.05 if L0 else 0.0, 2 if L0 else 1)
    return m


# ── The arts center ──────────────────────────────────────────────────────────────────────────────────────────────────
# Thin red brick on Main St over a street level of glass and a long pale canopy; toward the square (the back) a wall of glass.

AW, AD = 43.2, 22.0
AG, AF, AT = 3.55, 4.2, 12.2                 # head of the street glass, underside of the canopy, top of the brick
ALU, PALE, GREY = 0x9ea3a5, 0xc9ccca, 0xa3a5a3
HALL, PICT = 8.0, 37.5                       # the two doors on Main St


def curtain(m, x0, x1, cols, rows, z, lit, col=ALU, spand=(), t=0.06, post=0.12):
    """A wall of glass: panes between uprights and cross bars. rows: heights; spand: which rows are sheet metal; lit(i, j)."""
    w = (x1 - x0) / cols
    if m.lod == 2:
        m.qz(x0, x1, rows[0], rows[-1], z, col, 1.0); q = max(1, round(cols / 3))
        for j, (a, b) in enumerate(zip(rows, rows[1:])):
            for i in range(q):
                xa, xb = x0 + (x1 - x0) * i / q, x0 + (x1 - x0) * (i + 1) / q
                if j in spand: m.qz(xa, xb, a, b, z + 0.02, 'zinc', 1.0)
                else: m.pane(xa + 0.05, xb - 0.05, a + 0.05, b - 0.05, z + 0.03, lit(i * 3, j))
        return
    m.qz(x0, x1, rows[0], rows[-1], z - 0.05, BLACK, 1.0); e = 0.025
    if m.lod == 1: e = 0.004; post = 0.03                                                                      # (as in hwin)
    for j, (a, b) in enumerate(zip(rows, rows[1:])):
        if j in spand: m.qz(x0, x1, a, b, z + 0.02, 'zinc', 1.0); continue
        for i in range(cols): m.pane(x0 + w * i + e, x0 + w * (i + 1) - e, a + e, b - e, z, lit(i, j))
    s = 'ktb' if m.lod == 0 else 'ktblr'
    for i in range(cols + 1): x = min(max(x0 + w * i, x0 + t / 2), x1 - t / 2); m.box(x - t / 2, x + t / 2, rows[0], rows[-1], z, z + post, col, 1.0, skip=s)
    for y in rows: m.box(x0, x1, max(rows[0], y - t / 2), min(rows[-1], y + t / 2), z, z + post * 0.75, col, 1.0, skip='klr' if m.lod == 0 else 'kblr')


def doors(m, c, w, h, z, col=ALU, lit=True, pull=0xc8cbcc):
    """A pair of glazed doors standing just in front of a wall of glass."""
    if m.lod == 2: return
    m.frame(c - w / 2 - 0.09, c + w / 2 + 0.09, 0.0, h + 0.09, z + 0.02, z + 0.17, 0.09, col, flat=m.lod == 1)
    for k in (-1, 1):
        a, b = (c - w / 2, c - 0.012) if k < 0 else (c + 0.012, c + w / 2)
        m.pane(a + 0.05, b - 0.05, 0.22, h - 0.05, z + 0.125, lit); m.frame(a, b, 0.015, h, z + 0.12, z + 0.16, 0.07, col, flat=m.lod == 1); m.box(a + 0.06, b - 0.06, 0.015, 0.25, z + 0.12, z + 0.16, col, 1.0, skip='klrb')
        if m.lod == 0:
            hx = c + k * 0.16
            with m.small():
                m.bar((hx, 0.8, z + 0.23), (hx, 1.5, z + 0.23), 0.03, pull)
                for y in (0.86, 1.44): m.bar((hx, y, z + 0.16), (hx, y, z + 0.23), 0.02, pull)


def base(m, runs, y1=0.3, out=0.03, col=(0.62, 0.63, 0.64)):
    if m.lod < 2:
        for a, b in runs: m.box(a, b, -0.2, y1, 0, out, 'granite', col=col, skip='kb')


def hung(m, x, y, w, h, z, name, back=0x24282b, a=0.92):
    """A lit board."""
    if m.lod < 2: m.box(x - w / 2 - 0.03, x + w / 2 + 0.03, y - 0.03, y + h + 0.03, z - 0.1, z - 0.005, back, 1.0, skip='')
    m.cellz(x - w / 2, x + w / 2, y, y + h, z, name, a)


def ar(lod):
    m = M(lod); L0 = lod == 0; gz = -0.35 if lod < 2 else 0.02
    on = lambda p: lambda i, j: rnd(i // 2, j, 3) > p
    # Main St, over the canopy: four tall slots, one very large window
    slots = [(4.4, 5.3), (8.6, 9.5), (12.8, 13.7), (17.0, 17.9)]; big = (21.6, 35.4, 5.35, 11.3)
    H = [(a, b, 5.35, 11.3) for a, b in slots] + [big]
    m.wall(0, AW, AF, AT, [] if lod == 2 else H, 'roman')
    for i, (a, b) in enumerate(slots): hwin(m, a, b, 5.35, 11.3, 0.3, (), i in (1, 2), (8.3,), col=ALU, rv='roman', lits=(i in (1, 2), i != 3))
    if lod == 2: curtain(m, big[0], big[1], 9, (5.35, 8.3, 11.3), 0.03, lambda i, j: i != 3)
    else:
        m.reveal(*big, 0.3, 'roman'); m.box(big[0] - 0.05, big[1] + 0.05, 5.25, 5.37, -0.3, 0.07, PALE, 1.0, skip='k')
        curtain(m, big[0], big[1], 10, (5.37, 8.3, 11.3), -0.26, lambda i, j: rnd(i // 3, j, 8) > 0.25, post=0.2)
    # the street level: brick at the north end, then glass to the corner
    x0, x1 = 1.3, 42.95; n = 20; gw = (x1 - x0) / n
    if lod == 2: m.qz(0, AW, -0.2, AF, 0.0, 'zinc', 1.0); m.qz(0.3, AW - 0.3, -0.2, AF, -0.4, BLACK)
    else:
        m.wall(0, x0, -0.2, AG, [], 'roman'); m.poly([(x0, 0, 0), (x0, 0, gz), (x0, AG, gz), (x0, AG, 0)], 'roman', (1, 0, 0)); base(m, [(0, x0)])
        m.box(x1, AW, -0.2, AG, gz, 0.0, ALU, 1.0, skip='ktb')
        m.box(x0, AW + 0.35, -0.1, 0.05, gz, 0.35, 'granite', col=(0.7, 0.7, 0.72), skip='kb'); m.box(x0, x1, -0.05, 0.13, gz - 0.05, gz + 0.12, ALU, 1.0, skip='kblr')
        m.poly([(x0, AG, 0), (AW, AG, 0), (AW, AG, gz), (x0, AG, gz)], PALE, (0, -1, 0))
    curtain(m, x0, x1, n, (0.1 if lod < 2 else 0.0, 2.62, AG), gz, lambda i, j: True, post=0.11)
    for c, nm in ((HALL, 'hall'), (PICT, 'pict')):
        doors(m, c, 1.95, 2.35, gz); hung(m, c, 2.68, 3.9, 0.72, -0.03 if lod < 2 else 0.06, nm)
        if L0: m.poly([(c - 1.1, 0.058, 0.3), (c + 1.1, 0.058, 0.3), (c + 1.1, 0.058, gz + 0.17), (c - 1.1, 0.058, gz + 0.17)], 0x33302d, (0, 1, 0))
    if lod < 2:
        for i, k in ((1, 0), (6, 1), (7, 2), (11, 0), (12, 1), (15, 2), (19, 0)):
            c = x0 + gw * (i + 0.5); m.cellz(c - 0.48, c + 0.48, 0.75, 2.17, gz + 0.012, f'post{k}')
    m.qz(0, AW, AG, AF, 0.0, 'zinc', 1.0, (1.08, 1.08, 1.07)); m.cellz(19.0, 29.8, AG + 0.02, AF - 0.02, 0.012 if lod < 2 else 0.05, 'arts', 0.92)
    # the canopy, round the corner of Bobbin St
    o, cx, cz = 1.75, AW + 1.35, -8.8; p = [(0, 0), (0, o), (cx, o), (cx, cz)]
    m.sweep(p, [(-0.05, AF + 0.12), (0, AF + 0.12), (0, AF + 0.2), (-0.03, AF + 0.21), (-0.03, AF + 0.33)] if L0 else [(0, AF + 0.12), (0, AF + 0.33)], PALE, a=1.0)
    m.poly([(AW, AF, cz), (cx, AF + 0.12, cz), (cx, AF + 0.33, cz), (AW, AF + 0.33, cz)], PALE, (0, 0, -1), None, 1.0)
    for y, ny, c in ((None, -1, PALE), (AF + 0.33, 1, 0xa9aca9)):
        q = lambda x, z, e: (x, (AF + (0.12 if e else 0.0)) if y is None else y, z)
        m.poly([q(0, 0, 0), q(AW, 0, 0), q(cx, o, 1), q(0, o, 1)], c, (0, ny, 0), None, 1.0); m.poly([q(AW, 0, 0), q(cx, o, 1), q(cx, cz, 1), q(AW, cz, 0)], c, (0, ny, 0), None, 1.0)
    if lod < 2:
        with m.small():
            for i in range(14): m.lathe(2.3 + i * 3.0, 0.85, [(0.0, AF + 0.04), (0.075, AF + 0.04)], LAMP, (12, 6)[lod], a=0.92)
            for z in (-2.5, -5.5): m.lathe(AW + 0.7, z, [(0.0, AF + 0.04), (0.075, AF + 0.04)], LAMP, (12, 6)[lod], a=0.92)
    # the tall sign at the corner
    bx, bw, b0, b1, z0, z1 = 42.1, 0.13, 5.0, 12.95, 0.22, 1.58
    m.box(bx - bw, bx + bw, b0, b1, z0 if lod < 2 else 0.0, z1, 0x3a302f, 1.0, skip='lr')
    m.cell((bx - bw, b1, z0), (bx - bw, b0, z0), (bx - bw, b0, z1), (bx - bw, b1, z1), 'artsv', 0.92); m.cell((bx + bw, b1, z1), (bx + bw, b0, z1), (bx + bw, b0, z0), (bx + bw, b1, z0), 'artsv', 0.92)
    if lod < 2:
        for y in (b0 + 0.7, 9.0, AT - 0.7): m.box(bx - 0.05, bx + 0.05, y - 0.05, y + 0.05, 0, z0, 0x3a302f, 1.0, skip='kf')
    # toward the square: three floors of glass, wrapped round the south corner
    R = (0.1, 2.62, 3.95, 4.45, 7.0, 7.95, 8.45, 10.7, 11.6); sp = (2, 5); cw = 27.0; cs = 14.4
    with m.at(turn(AW, 0, 0, 90)):                                                                             # Bobbin St
        gs = 8.4; S = [(3.2, 4.1, 5.35, 11.3), (7.0, 7.9, 5.35, 11.3), (10.8, 11.7, 5.35, 11.3)]
        m.wall(0, cs, AF, AT, [] if lod == 2 else S, 'roman'); m.wall(gs, cs, -0.2, AF, [], 'roman'); m.wall(cs, AD, 11.6, AT, [], 'roman'); base(m, [(gs, cs)])
        for i, (a, b, c, d) in enumerate(S): hwin(m, a, b, c, d, 0.3, (), i == 1, (8.3,), col=ALU, rv='roman', lits=(i == 1, i != 1))
        if lod < 2:
            m.poly([(gs, 0, 0), (gs, 0, gz), (gs, AG, gz), (gs, AG, 0)], 'roman', (-1, 0, 0)); m.box(0, gs, -0.1, 0.05, gz, 0.35, 'granite', col=(0.7, 0.7, 0.72), skip='kbl'); m.box(0.2, gs, -0.05, 0.13, gz - 0.05, gz + 0.12, ALU, 1.0, skip='kblr'); m.poly([(0, AG, 0), (gs, AG, 0), (gs, AG, gz), (0, AG, gz)], PALE, (0, -1, 0))
            m.box(0, 0.25, -0.2, AG, gz, 0.0, ALU, 1.0, skip='ktb'); m.poly([(cs, 0, 0), (cs, 0, -0.15), (cs, 11.6, -0.15), (cs, 11.6, 0)], 'roman', (1, 0, 0))
        else: m.qz(0, gs, -0.2, AF, 0.0, 'zinc', 1.0)
        m.qz(0, gs, AG, AF, 0.0, 'zinc', 1.0, (1.08, 1.08, 1.07))
        curtain(m, 0.25, gs, 4, (0.1, 2.62, AG), gz, lambda i, j: True, post=0.11)
        curtain(m, cs, AD - 0.1, 5, R, -0.12 if lod < 2 else 0.02, on(0.3), spand=sp)
        if lod < 2: m.poly([(cs, 11.6, 0), (AD, 11.6, 0), (AD, 11.6, -0.17), (cs, 11.6, -0.17)], PALE, (0, -1, 0)); m.box(cs, AD, -0.2, 0.1, -0.12, 0.02, 'granite', skip='kb')
        else: m.qz(cs, AD, -0.2, 0.1, 0, 'granite')
    with m.at(turn(AW, 0, -AD, 180)):                                                                          # Quorum Square
        bs = [(31.0, 32.6, 5.4, 7.6), (34.6, 36.2, 5.4, 7.6), (38.2, 39.8, 5.4, 7.6), (31.0, 32.6, 9.0, 11.2), (34.6, 36.2, 9.0, 11.2), (38.2, 39.8, 9.0, 11.2)]; so = (37.6, 39.8, -0.2, 2.6)
        m.wall(cw, AW, -0.2, AT, [] if lod == 2 else bs + [so], 'roman'); m.wall(0, cw, 11.6, AT, [], 'roman'); base(m, [(cw, so[0]), (so[1], AW)])
        for i, h in enumerate(bs): hwin(m, *h, 0.25, (0.5,), i in (1, 3), (), col=ALU, rv='roman')
        if lod < 2:
            m.poly([(cw, 0, 0), (cw, 0, -0.15), (cw, 11.6, -0.15), (cw, 11.6, 0)], 'roman', (-1, 0, 0)); m.reveal(*so, 0.2, 'roman', skip='b'); m.qz(so[0], so[1], -0.02, 2.6, -0.2, 0x5a6165, 1.0)
            c = (so[0] + so[1]) / 2; m.box(c - 0.01, c + 0.01, 0, 2.6, -0.2, -0.19, 0x24282a, 1, skip='ktb'); m.cellz(29.0, 31.2, 0.8, 2.6, 0.02, 'louvre', 1.0, (0.55, 0.55, 0.56))
        curtain(m, 0.1, cw, 18, R, -0.12 if lod < 2 else 0.02, on(0.3), spand=sp)
        if lod < 2: m.poly([(0, 11.6, 0), (cw, 11.6, 0), (cw, 11.6, -0.17), (0, 11.6, -0.17)], PALE, (0, -1, 0)); m.box(0, cw, -0.2, 0.1, -0.12, 0.02, 'granite', skip='kb'); m.box(0, 0.1, 0.1, 11.6, -0.12, 0.0, ALU, 1.0, skip='kbt')
        else: m.qz(0, cw, -0.2, 0.1, 0, 'granite')
        doors(m, 0.1 + (cw - 0.1) / 18 * 7.0, 1.95, 2.35, -0.12)
        m.box(6.9, 14.1, 2.78, 2.92, 0, 1.6, PALE, 1.0, skip='k')
        if lod < 2:
            for i, k in ((3, 1), (11, 2), (14, 0)): c = 0.1 + (cw - 0.1) / 18 * (i + 0.5); m.cellz(c - 0.42, c + 0.42, 0.75, 1.99, -0.108, f'post{k}')
    with m.at(turn(0, 0, -AD, -90)): m.wall(0, AD, -0.2, AT, [], 'roman')
    cr = [(0, 0), (AW, 0), (AW, -AD), (0, -AD)]
    m.sweep(cr, [(0, AT), (0.05, AT), (0.05, AT + 0.24), (-0.35, AT + 0.24), (-0.35, AT - 0.55)] if lod < 2 else [(0, AT), (0, AT + 0.24), (-0.35, AT + 0.24), (-0.35, AT - 0.55)], [PALE, PALE, PALE, 0x8d8f8e] if lod < 2 else [PALE, PALE, 0x8d8f8e], closed=True, a=1.0)
    flat_roof(m, 0.3, AW - 0.3, -AD + 0.3, -0.3, AT - 0.5, *((8, 4) if lod < 2 else (1, 1)))
    m.box(10.5, 24.5, AT - 0.5, AT + 2.5, -16.5, -7.5, 'zinc', 1.0, skip='b' if lod == 2 else 'bt')
    if lod < 2:
        m.poly([(10.5, AT + 2.5, -7.5), (24.5, AT + 2.5, -7.5), (24.5, AT + 2.5, -16.5), (10.5, AT + 2.5, -16.5)], 0x7b7f80, (0, 1, 0))
        with m.small():
            for x, z, w, h in ((30, -9, 2.2, 1.3), (30, -14, 2.2, 1.3), (6, -12, 1.8, 1.0)):
                m.box(x - w / 2, x + w / 2, AT - 0.35, AT - 0.35 + h, z - w / 2, z + w / 2, 0xaeb0ad, 1.0, skip='b'); m.cellz(x - w * 0.42, x + w * 0.42, AT - 0.25, AT - 0.45 + h, z + w / 2 + 0.012, 'louvre', 1.0)
    return m


# ── The dorm ─────────────────────────────────────────────────────────────────────────────────────────────────────────
# Five storeys of orange-red brick with a grey metal top floor, bays of the same metal, and a taller metal and glass corner.

DW, DD = 51.0, 11.0
DF, DR, DP = (4.55, 7.7, 10.85, 14.0), 17.15, 17.7    # floors two to five, roof, parapet
DB, DG, DC = 0.45, 3.55, 4.15                         # sill and head of the street windows, underside of the canopy
TW, TT = 7.2, 18.7                                    # the corner: how wide, how high
BAY = (DW - TW) / 12
DARK = 0x5d6366


def pair(m, c, k, z, lits, metal):
    f = DF[k]; y0, y1 = f + 0.75, f + 2.6
    for q, x in enumerate((c - 0.95, c + 0.95)): hwin(m, x - 0.52, x + 0.52, y0, y1, 0.2, (0.34 if q else 0.66,) if m.lod == 0 else (), lits[q], (), z=z, col=ALU, rv='zinc' if metal else 'rbrick', sill=metal)
    if not metal and m.lod < 2: m.box(c - 1.68, c + 1.68, y0 - 0.16, y0, z, z + 0.09, 'stone', col=GREY, skip='k' if m.lod == 0 else 'klrb')


def oriel(m, c, w, z, lits, top=DR):
    """A stack of metal bays from the canopy to the roof, glass on the front of each."""
    out = z + 0.5; a, b = c - w / 2, c + w / 2; y0 = DC + 0.45
    H = [(a + 0.16, b - 0.16, f + 0.5, f + 2.75) for f in DF]
    m.wall(a, b, y0, top, [] if m.lod == 2 else H, 'zinc', out, 1.0)
    for i, h in enumerate(H): hwin(m, *h, 0.1, (0.27, 0.73), lits[i], (h[3] - 0.55,) if m.lod == 0 else (), z=out, col=0x7c8285, rv='zinc', sill=False)
    for x, n in ((a, -1), (b, 1)): m.poly([(x, y0, z), (x, y0, out), (x, top, out), (x, top, z)], 'zinc', (n, 0, 0), None, 1.0)
    m.poly([(a, y0, z), (b, y0, z), (b, y0, out), (a, y0, out)], 0x6f7476, (0, -1, 0), None, 1.0)


def face(m, secs, y0=DC + 0.1, seed=0):
    """The upper floors of one side. secs: (x0, x1, z, pairs, bays); brick for three floors, metal for the top one."""
    for x0, x1, z, prs, bays in secs:
        H = [] if m.lod == 2 else [(x - 0.52, x + 0.52, f + 0.75, f + 2.6) for c in prs for x in (c - 0.95, c + 0.95) for f in DF]
        m.wall(x0, x1, y0, DF[3], [h for h in H if h[2] < DF[3]], 'rbrick', z); m.wall(x0, x1, DF[3], DR, [h for h in H if h[2] > DF[3]], 'zinc', z, 1.0)
        if m.lod < 2: m.box(x0, x1, DF[3] - 0.07, DF[3] + 0.05, z, z + 0.05, PALE, 1.0, skip='klr')
        for c in prs:
            for k in range(4): pair(m, c, k, z, [rnd(c, k, q, seed) > 0.52 for q in (0, 1)], k == 3)
        for c, w in bays: oriel(m, c, w, z, [rnd(c, k, 5, seed) > 0.4 for k in range(4)])
    for (a0, a1, za, *_), (b0, b1, zb, *_) in zip(secs, secs[1:]):
        if za == zb or b0 > a1 + 0.01: continue
        n = -1 if zb > za else 1; lo, hi = sorted((za, zb))
        for ya, yb, rg, al in ((y0, DF[3], 'rbrick', 0.0), (DF[3], DR, 'zinc', 1.0)): m.poly([(a1, ya, lo), (a1, ya, hi), (a1, yb, hi), (a1, yb, lo)], rg, (n, 0, 0), None, al)


def tower_side(m, a, b, z, seed):
    """One street side of the metal corner: wide glass on every floor."""
    H = [(a + 0.75, b - 0.75, f + 0.32, f + 2.85) for f in DF]
    m.wall(a, b, DC + 0.1, TT, [] if m.lod == 2 else H, 'zinc', z, 1.0)
    for k, h in enumerate(H): on = rnd(k, seed) > 0.3; hwin(m, *h, 0.16, (0.2, 0.5, 0.8) if m.lod < 2 else (), on, (h[3] - 0.62,) if m.lod < 2 else (), z=z, col=0x6f7578, rv='zinc', sill=False, lits=(on,))
    if m.lod < 2:
        for f in DF: m.box(a, b, f - 0.05, f + 0.05, z, z + 0.05, 0x8d9396, 1.0, skip='klr')


def street(m, x0, n, w, door=(), shut=()):
    """Street level: grey stone piers with tall windows between."""
    x1 = x0 + n * w
    if m.lod == 2:
        m.qz(x0, x1, -0.2, DC, 0.0, 'stone', 0.0, GREY); m.qz(x0, x1, -0.2, DC, -0.45, BLACK)
        for i in range(n): a = x0 + i * w + 0.5; m.pane(a, a + w - 1.0, DB, DG, 0.04, i not in shut)
        return
    H = [(x0 + i * w + 0.5, x0 + (i + 1) * w - 0.5, -0.2 if i in door else DB, DG) for i in range(n)]
    m.wall(x0, x1, -0.2, DG + 0.15, H, 'stone', 0.0, 0.0, GREY); x = x0; runs = []
    for i in sorted(door): runs.append((x, H[i][0])); x = H[i][1]
    base(m, runs + [(x, x1)], DB - 0.06, 0.04, (0.8, 0.81, 0.83))
    for i, h in enumerate(H):
        if i in door:
            m.reveal(h[0], h[1], 0, DG, 0.32, 'stone', col=GREY, skip='b'); curtain(m, h[0], h[1], 2, (0.0, 2.55, DG), -0.32, lambda a, b: True, DARK); doors(m, (h[0] + h[1]) / 2, 1.9, 2.3, -0.32, DARK)
            m.box(h[0], h[1], -0.1, 0.045, -0.32, 0.06, 'granite', skip='kblr')
        else: hwin(m, *h, 0.32, (0.34, 0.67), i not in shut, (2.9,), col=DARK, rv='stone', rc=GREY, sill=False)


def dm(lod):
    m = M(lod); L0 = lod == 0; J = 0.45
    # Main St: the corner, then three lengths of wall that step in and out a little
    face(m, [(TW, 19.4, 0.0, (9.6, 13.2, 16.8), ()), (19.4, 35.8, 0.35, (21.9, 33.3), ((27.6, 3.4),)), (35.8, DW, 0.0, (38.4, 42.2), ((46.9, 3.4),))], seed=1)
    street(m, TW, 12, BAY, door=(0, 5)); m.qz(TW, DW, DG, DC, 0.02, 'zinc', 1.0)
    # the back: plain, a brick stair with one tall strip of glass
    with m.at(turn(DW, 0, -DD, 180)):
        face(m, [(0, 15.0, 0, (2.6, 6.8, 11.0), ()), (19.6, DW, 0, (22.2, 26.4, 36.0, 40.2, 44.4, 48.4), ((31.2, 3.0),))], y0=3.6, seed=2)
        sg = (16.6, 18.0, 4.9, 16.6); z = 0.35; m.wall(15.0, 19.6, -0.2, TT, [] if lod == 2 else [sg], 'rbrick', z)
        hwin(m, *sg, 0.2, (), True, (6.9, 7.7, 10.05, 10.85, 13.2, 14.0) if lod < 2 else (7.3, 10.4, 13.6), z=z, col=0x6f7578, rv='rbrick', sill=False, lits=(True, False) if lod < 2 else None)
        for x, k in ((15.0, -1), (19.6, 1)): m.poly([(x, -0.2, -2.6), (x, -0.2, z), (x, TT, z), (x, TT, -2.6)], 'rbrick', (k, 0, 0))
        m.poly([(15, DR, -2.6), (19.6, DR, -2.6), (19.6, TT, -2.6), (15, TT, -2.6)], 'rbrick', (0, 0, -1)); m.poly([(15, TT, z), (19.6, TT, z), (19.6, TT, -2.6), (15, TT, -2.6)], 0x9a9c9a, (0, 1, 0))
        dr = [(9.6, 10.8, -0.2, 2.3), (45.0, 47.4, -0.2, 2.6)]; ww = [(2.0, 5.4, 1.1, 2.8), (22.6, 25.8, 1.1, 2.8), (36.6, 39.8, 1.1, 2.8)]; tan = 0xb3a58c
        for a, b in ((0, 15.0), (19.6, DW)):
            m.wall(a, b, -0.2, 3.6, [] if lod == 2 else [h for h in dr + ww if a <= h[0] < b], 'stone', 0.0, 0.0, tan)
            if lod < 2: m.box(a, b, 3.55, 3.68, 0, 0.05, 'stone', col=GREY, skip='klr')
        for i, h in enumerate(ww): hwin(m, *h, 0.2, (0.34, 0.67), i == 1, (), col=0x6f7578, sill=False)
        if lod < 2:
            for h in dr: m.box(h[0], h[1], -0.1, 0.05, -0.18, 0.3, 'granite', skip='kb'); m.reveal(*h, 0.18, 'stone', skip='b', col=tan); m.qz(h[0], h[1], -0.02, h[3], -0.18, 0x4a5053, 1.0); m.box(h[0] - 0.2, h[1] + 0.2, h[3] + 0.15, h[3] + 0.27, 0, 0.9, DARK, 1.0)
        for a in (28.6, 41.4): m.cellz(a, a + 2.2, 0.9, 2.7, 0.02, 'louvre', 1.0, (0.5, 0.5, 0.5))
        if lod < 2:
            with m.small():
                for x in (10.2, 46.2): m.box(x - 0.12, x + 0.12, 2.95, 3.1, 0, 0.16, LAMP, 0.92)
    # north end
    with m.at(turn(DW, 0, 0, 90)):
        face(m, [(0, 4.3, 0, (2.2,), ()), (4.3, 6.7, 0, (), ()), (6.7, DD, 0, (8.8,), ())], seed=3)
        m.wall(4.3, 6.7, DC, DR, [], 'zinc', 0.06, 1.0)
        for i, f in enumerate(DF):
            if lod < 2: m.box(4.75, 6.25, f + 0.25, f + 2.85, 0.06, 0.12, 0x6f7578, 1.0)
            hwin(m, 4.85, 6.15, f + 0.35, f + 2.75, 0.01, (0.5,) if lod < 2 else (), i % 2 == 0, (), z=0.14, col=0x6f7578, rv='zinc', sill=False)
        street(m, 0, 3, DD / 3, shut=(2,)); m.qz(0, DD, DG, DC, 0.02, 'zinc', 1.0)
    # south side, what the corner leaves of it
    S0 = DD - TW
    with m.at(turn(0, 0, -DD, -90)):
        face(m, [(0, S0, 0, (1.95,), ())], seed=4); street(m, 0, 1, S0, shut=(0,)); m.qz(0, S0, DG, DC, 0.02, 'zinc', 1.0)
        tower_side(m, S0, DD + J, J, 7); m.poly([(S0, DC + 0.1, 0), (S0, DC + 0.1, J), (S0, TT, J), (S0, TT, 0)], 'zinc', (-1, 0, 0), None, 1.0)
    tower_side(m, -J, TW, J, 6); m.poly([(TW, DC + 0.1, 0), (TW, DC + 0.1, J), (TW, TT, J), (TW, TT, 0)], 'zinc', (1, 0, 0), None, 1.0)
    m.poly([(TW, DR, 0), (TW, DR, -TW), (TW, TT, -TW), (TW, TT, 0)], 'zinc', (1, 0, 0), None, 1.0); m.poly([(-J, DR, -TW), (TW, DR, -TW), (TW, TT, -TW), (-J, TT, -TW)], 'zinc', (0, 0, -1), None, 1.0)
    tp = [(-J, J), (TW, J), (TW, -TW), (-J, -TW)]
    m.sweep(tp, [(0, TT), (0.06, TT), (0.06, TT + 0.18), (-0.35, TT + 0.18), (-0.35, TT - 0.5)] if lod < 2 else [(0, TT), (0, TT + 0.18), (-0.35, TT + 0.18), (-0.35, TT - 0.5)], PALE, closed=True, a=1.0)
    m.poly([(-J + 0.3, TT - 0.45, J - 0.3), (TW - 0.3, TT - 0.45, J - 0.3), (TW - 0.3, TT - 0.45, -TW + 0.3), (-J + 0.3, TT - 0.45, -TW + 0.3)], 0x8f918f, (0, 1, 0))
    # the corner at the street: a glass shopfront between grey stone, the bank's
    gz = -0.3 if lod < 2 else 0.03
    for mx, a, b in ((Matrix(), 0.0, TW), (turn(0, 0, -DD, -90), S0, DD)):
        with m.at(mx):
            ga, gb = (a + 0.62, b - 0.35) if a == 0 else (a + 0.35, b - 0.62)
            if lod == 2: m.qz(a, b, -0.2, DC, 0, 'stone', 0.0, GREY); m.qz(a + 0.5, b - 0.5, -0.2, DC, -0.4, BLACK)
            else:
                m.wall(a, b, -0.2, DG + 0.15, [(ga, gb, DB, DG)], 'stone', 0.0, 0.0, GREY); base(m, [(a, b)], DB - 0.06, 0.04, (0.8, 0.81, 0.83)); m.reveal(ga, gb, DB, DG, 0.3, 'stone', col=GREY)
            m.qz(a - (0.02 if a == 0 else 0), b + (0 if a == 0 else 0.02), DG, DC, 0.02, 'zinc', 1.0); curtain(m, ga, gb, 4, (DB, 2.9, DG), gz, lambda i, j: True, DARK)
            hung(m, (a + b) / 2, DG + 0.02, 4.6, 0.54, 0.12, 'bank', 0x16302e)
    # the thin canopy round three sides
    m.sweep([(0, -DD), (0, 0), (DW, 0), (DW, -DD)], [(0, DC), (0.95, DC + 0.05), (0.95, DC + 0.26), (0, DC + 0.29)], [0x8f9496, PALE, 0x8b8f90], a=1.0, cap=True)
    if lod < 2:
        with m.small():
            for i in range(14): m.lathe(1.8 + i * 3.65, 0.5, [(0.0, DC + 0.018), (0.07, DC + 0.018)], LAMP, (12, 6)[lod], a=0.92)
        ex = 0.045 if L0 else 0.0; mid = TW + 5.5 * BAY
        for mx, x, h, w in ((Matrix(), 3.7, 0.44, 2.6), (turn(0, 0, -DD, -90), DD - 3.7, 0.44, 2.6), (Matrix(), mid, 0.34, 1.95)):
            with m.at(mx):
                text(m, 'UNDECLARED HALL', h, Matrix.Translation((x, DC + 0.34, 0.86)), LAMP, 0.92, ex, 2 if L0 else 1, side=0x8d9396)
                with m.small(): m.box(x - w, x + w, DC + 0.26, DC + 0.33, 0.83, 0.89, DARK, 1.0)
    # roof, parapet
    pr = [(0, DR), (0, DP - 0.12), (0.05, DP - 0.12), (0.05, DP), (-0.35, DP), (-0.35, DR - 0.1)] if lod < 2 else [(0, DR), (0, DP), (-0.35, DP), (-0.35, DR - 0.1)]
    rg = ['zinc', PALE, PALE, PALE, 0x8d8f8e] if lod < 2 else ['zinc', PALE, 0x8d8f8e]
    m.sweep([(TW, 0), (19.4, 0), (19.4, 0.35), (35.8, 0.35), (35.8, 0), (DW, 0), (DW, -DD), (0, -DD), (0, -TW)], pr, rg, a=1.0)
    for a, b, zz in ((27.6, 3.4, 0.35), (46.9, 3.4, 0.0)): m.box(a - b / 2, a + b / 2, DR, DR + 0.5, zz, zz + 0.5, 'zinc', 1.0)
    with m.at(turn(DW, 0, -DD, 180)): m.box(31.2 - 1.5, 31.2 + 1.5, DR, DR + 0.5, 0, 0.5, 'zinc', 1.0)
    flat_roof(m, TW, DW - 0.3, -DD + 0.3, 0.05, DR + 0.05, *((8, 2) if lod < 2 else (1, 1))); flat_roof(m, 0.3, TW, -DD + 0.3, -TW, DR + 0.05, 1, 1)
    m.box(22.0, 31.0, DR, DR + 2.3, -8.6, -3.4, 'zinc', 1.0, skip='b')
    if lod < 2:
        with m.small():
            for x, z, w, h in ((12, -5, 1.8, 1.1), (15.5, -6.5, 1.2, 0.9), (39, -5.5, 2.0, 1.2), (43, -5.5, 1.4, 1.0)):
                m.box(x - w / 2, x + w / 2, DR + 0.15, DR + 0.15 + h, z - w / 2, z + w / 2, 0xaeb0ad, 1.0, skip='b'); m.cellz(x - w * 0.42, x + w * 0.42, DR + 0.25, DR + 0.05 + h, z + w / 2 + 0.012, 'louvre', 1.0)
    return m


# ── Mesh, occlusion, atlas, file ─────────────────────────────────────────────────────────────────────────────────────

def to_object(m, name, sharp=36):
    """Weld the corners, then smooth every edge flatter than `sharp` degrees (columns, domes); the rest stay crisp."""
    me = bpy.data.meshes.new(name); keep = []
    for i, f in enumerate(m.f):
        p = [Vector(m.v[k]) for k in f]; ar = Vector((0, 0, 0))
        for j in range(1, len(p) - 1): ar += (p[j] - p[0]).cross(p[j + 1] - p[0])
        if ar.length > 1e-8: keep.append(i)
    vs, fs = [], []
    for i in keep: fs.append(list(range(len(vs), len(vs) + len(m.f[i])))); vs += [B(m.v[k]) for k in m.f[i]]
    me.from_pydata(vs, [], fs); uv = me.uv_layers.new(name='uv'); at = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); ty = me.attributes.new('tiny', 'INT', 'FACE'); gr = me.attributes.new('grp', 'INT', 'FACE')
    U, C = [], []
    for i in keep:
        for q in m.uv[i]: U += q
        C += list(m.c[i]) * len(m.f[i])
    uv.data.foreach_set('uv', U); at.data.foreach_set('color', C); ty.data.foreach_set('value', [int(m.t[i]) for i in keep]); gr.data.foreach_set('value', [m.g[i] for i in keep])
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
    # remove_doubles may fold a sliver flat
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_area() < 1e-8], context='FACES')
    for f in bm.faces: f.smooth = True
    for e in bm.edges: e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(4) < radians(sharp)
    # A cornice's level faces run round the whole building in one ring, which would waste most of the atlas: cut them into sides and arcs.
    gl = bm.faces.layers.int['grp']; cut = [e for e in bm.edges if len(e.link_faces) == 2 and all(abs(f.normal.z) > 0.985 for f in e.link_faces) and e.link_faces[0][gl] != e.link_faces[1][gl]]
    bmesh.ops.split_edges(bm, edges=cut)
    bm.to_mesh(me); bm.free(); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob


HEMI = []
for _i in range(32):
    _z = 1 - (_i + 0.5) / 32 * 0.97; _r = sqrt(max(0, 1 - _z * _z)); HEMI.append((_r * cos(pi * (3 - sqrt(5)) * _i), _r * sin(pi * (3 - sqrt(5)) * _i), _z))


PLAN = {'po': [(-W, W, 0, -D), (-RW, RW, -D, -RZ)], 'ho': [(0, HW, 0, HD)], 'ar': [(0, AW, 0, AD)], 'dm': [(0, DW, 0, DD)]}           # Blender's x and y; downtown3.py adds its own


def drop_hidden(ob):
    """Take out the faces nobody can see: every ray from points over the face strikes the building itself, or the ground it stands on."""
    me = ob.data; bm = bmesh.new(); bm.from_mesh(me); bt = bm.copy()
    for x0, x1, y0, y1 in PLAN[ob.name[:2]]: bt.faces.new([bt.verts.new((x, y, -0.35)) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))])
    tree = BVHTree.FromBMesh(bt); bt.free(); gone = []
    for f in bm.faces:
        n = f.normal
        if n.length < 0.5: continue
        t = n.orthogonal().normalized(); b = n.cross(t); c = f.calc_center_median(); pts = [c] + [v.co.lerp(c, 0.06) for v in f.verts] + [((v.co + w.co) / 2).lerp(c, 0.06) for v, w in zip(f.verts, list(f.verts)[1:] + [f.verts[0]])]
        e = max(f.edges, key=lambda e: e.calc_length()); L = e.calc_length()                        # a long thin face: look all the way along it
        if L > 1.2: d = (e.verts[1].co - e.verts[0].co) / L; pts += [c + d * (L * (i / k - 0.5) * 0.96) for k in (ceil(L / 0.4),) for i in range(k + 1)]
        if f.calc_area() > 1.0: pts += [v.co.lerp(c, 0.5) for v in f.verts]
        if L > 2.5:                                                                                  # a strip of wall mostly behind a sign: its two long edges as well
            s = n.cross(d); w = max(abs((v.co - c).dot(s)) for v in f.verts) * 0.9; pts += [c + d * (L * (i / k - 0.5) * 0.98) + s * w * q for k in (ceil(L / 0.4),) for i in range(k + 1) for q in (-1, 1)]
        if all(tree.ray_cast(p + n * 0.004, t * x + b * y + n * z)[0] is not None for p in pts for x, y, z in HEMI): gone.append(f)
    k = len(gone); bmesh.ops.delete(bm, geom=gone, context='FACES'); bm.to_mesh(me); bm.free(); me.update(); return k


def vertex_ao(ob, only_tiny, reach=1.2, floor_=0.5):
    """Occlusion by face into the vertex colours, for what has no room in the atlas."""
    me = ob.data; bm = bmesh.new(); bm.from_mesh(me); tree = BVHTree.FromBMesh(bm); bm.free(); col = me.color_attributes['Col']; ty = me.attributes['tiny']
    for p in me.polygons:
        if only_tiny and not ty.data[p.index].value: continue
        if 0.01 < col.data[p.loop_start].color[3] < 0.99: continue
        n = p.normal; t = n.orthogonal().normalized(); b = n.cross(t); o = p.center + n * 0.012; h = 0.0
        for x, y, z in HEMI[::2]:
            r = tree.ray_cast(o, t * x + b * y + n * z, reach)
            if r[0] is not None: h += 1 - r[3] / reach
        k = max(floor_, 1 - 0.8 * h / 16)
        for li in p.loop_indices: c = col.data[li].color; col.data[li].color = (c[0] * k, c[1] * k, c[2] * k, c[3])


def cycles_gpu(sc):
    sc.render.engine = 'CYCLES'
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        for t in ('OPTIX', 'CUDA'):
            try:
                pr.compute_device_type = t; pr.get_devices()
                if any(d.type == t for d in pr.devices):
                    for d in pr.devices: d.use = d.type == t
                    sc.cycles.device = 'GPU'; return t
            except Exception: pass
    except Exception: pass
    return 'CPU'


def wp(name, p):
    """A lamp's place: the building's frame to Blender."""
    return Vector(B(p))


def lamps():
    """What burns at night on each building: (building, kind, place, aim, watts, size or cone)."""
    L = []
    for k in (-1, 1): L.append(('po', 'POINT', (8.02 * sin(radians(k * 50.5)), FL + 2.72, CZ + 8.02 * cos(radians(k * 50.5))), None, 130, 0.2))
    for a in (-56, 0, 56): L.append(('po', 'POINT', (6.55 * sin(radians(a)), 7.3, CZ + 6.55 * cos(radians(a))), None, 60, 0.15))
    for a in DOORS: L.append(('po', 'POINT', (6.6 * sin(radians(a)), 7.2, CZ + 6.6 * cos(radians(a))), None, 70, 0.12))
    for s in (-1, 1): L.append(('po', 'SPOT', (s * 10.9, 0.15, 1.9), (s * 10.9, 7.5, -0.2), 420, 62))
    for a in (0, 90, 180, 270): L.append(('po', 'POINT', (1.5 * sin(radians(a)), 13.3, CZ + 1.5 * cos(radians(a))), None, 14, 0.05))
    for z in (-24.2, -26.2): L.append(('po', 'POINT', (-RW - 0.55, 2.75, z), None, 26, 0.1))
    for z in (-24, -28.6): L.append(('po', 'SPOT', (-RW - 0.5, 4.9, z), (-RW, 3.6, z), 40, 110))
    c0, c1 = 12 * P_ - 0.42, 19 * P_ + 0.42
    for x in (c0 + 1.3, c0 + 2.85, (c0 + c1) / 2, c1 - 2.85, c1 - 1.3):
        for z in (0.6, 1.6): L.append(('ho', 'SPOT', (x, 3.7, z), (x, 0, z), 60, 105))
        L.append(('ho', 'POINT', (x, 3.35, -0.7), None, 14, 0.1))
        L.append(('ho', 'POINT', (x, 1.6, 1.3), None, 10, 0.3))
    for x in (1.0, 6.0, 20.0, 25.0, 39.0):
        for y, t in ((2.8, 9.0), (2.3, -2.0)): L.append(('ho', 'SPOT', (x * P_, y, 0.15), (x * P_, t, 0.05 if t > 0 else 0.1), 120 if t > 0 else 60, 70))
    for x in (25.6, 26.94, 28.3): L.append(('ho', 'SPOT', (x, 5.0, 0.55), (x, 4.4, 0.1), 26, 130))
    for x in (29, 32, 35): L.append(('ho', 'POINT', (x, 3.4, 0.3), None, 10, 0.2))
    for z in (-3.9,): L.append(('ho', 'SPOT', (HW + 1.2, 0.1, z - 2), (HW, 9, z - 2), 160, 60))
    for i in range(14): L.append(('ar', 'SPOT', (2.3 + i * 3.0, AF - 0.02, 0.85), (2.3 + i * 3.0, 0, 0.8), 60, 120))
    for z in (-2.5, -5.5): L.append(('ar', 'SPOT', (AW + 0.7, AF - 0.02, z), (AW + 0.7, 0, z), 60, 120))
    for i in range(7): L.append(('ar', 'SPOT', (3.0 + i * 6.2, AF + 0.42, 1.3), (3.0 + i * 6.2, 9.0, -0.2), 70, 100))             # washing the brick over the canopy
    for x in (8.4, 10.6, 12.8): L.append(('ar', 'SPOT', (AW - x, 2.74, -AD - 0.8), (AW - x, 0, -AD - 0.8), 40, 120))
    for i in range(14): L.append(('dm', 'SPOT', (1.8 + i * 3.65, DC - 0.03, 0.5), (1.8 + i * 3.65, 0, 0.55), 46, 120))
    for z in (-2.0, -5.0, -8.5): L.append(('dm', 'SPOT', (-0.5, DC - 0.03, z), (-0.55, 0, z), 46, 120)); L.append(('dm', 'SPOT', (DW + 0.5, DC - 0.03, z), (DW + 0.55, 0, z), 46, 120))
    for p, q in (((1.0, DC + 0.5, 1.5), (1.0, 12, 0.3)), ((5.8, DC + 0.5, 1.5), (5.8, 12, 0.3)), ((-1.5, DC + 0.5, -1.2), (-0.3, 12, -1.2)), ((-1.5, DC + 0.5, -5.6), (-0.3, 12, -5.6))): L.append(('dm', 'SPOT', p, q, 90, 80))
    for x in (10.2, 46.2): L.append(('dm', 'POINT', (DW - x, 2.9, -DD - 0.45), None, 22, 0.08))
    return L


def bake(obs, big='downtown2_o', small='downtown2_l'):
    """R: occlusion. G: the lamps' light, square root. One atlas for the near and middle levels of two buildings; its two file names."""
    sc = bpy.context.scene; dev = cycles_gpu(sc); sc.cycles.use_denoising = False
    w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = 2.2; w.use_nodes = True
    bg = next((n for n in w.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg: bg.inputs[1].default_value = 0.0
    img = {k: bpy.data.images.new('b' + k, AO_N, AO_N, alpha=False, float_buffer=True) for k in 'RG'}
    for i in img.values(): i.colorspace_settings.name = 'Non-Color'
    for i in img.values(): i.pixels.foreach_set(np.full(AO_N * AO_N * 4, -1.0, np.float32))                        # -1: nothing baked here
    mat = bpy.data.materials.new('bake'); mat.use_nodes = True; nt = mat.node_tree; nd = nt.nodes.new('ShaderNodeTexImage'); nt.nodes.active = nd
    bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); bs.inputs['Base Color'].default_value = (0.6, 0.6, 0.6, 1); bs.inputs['Roughness'].default_value = 1
    for ob in obs:
        ob.data.materials.clear(); ob.data.materials.append(mat); l = ob.data.uv_layers.new(name='AO'); ob.data.uv_layers.active = l; l.active_render = True
        ob.data.attributes.active = ob.data.attributes['tiny']
    bpy.ops.object.select_all(action='DESELECT')
    for ob in obs: ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    for ob in obs:
        a = ob.data.attributes['tiny']; g = ob.data.color_attributes['Col']
        for p in ob.data.polygons: p.select = not a.data[p.index].value and not 0.01 < g.data[p.loop_start].color[3] < 0.99
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    bpy.ops.uv.select_all(action='SELECT') if bpy.ops.uv.select_all.poll() else None
    bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=0.0008)
    try: bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.0009, shape_method='CONCAVE')
    except TypeError: bpy.ops.uv.pack_islands(rotate=True, margin=0.0009)
    bpy.ops.object.mode_set(mode='OBJECT'); print('unwrapped', round(time.time() - T0)); used = 0
    for ob in obs:
        a = ob.data.attributes['tiny']; g = ob.data.color_attributes['Col']; l = ob.data.uv_layers['AO']
        for p in ob.data.polygons:
            off = a.data[p.index].value or 0.01 < g.data[p.loop_start].color[3] < 0.99
            for li in p.loop_indices: u = l.data[li].uv; l.data[li].uv = (0.0095 if a.data[p.index].value == 2 else 0.003, 0.004) if off else (0.014 + 0.984 * u.x, 0.014 + 0.984 * u.y)
    gm = bpy.data.meshes.new('gr'); gm.from_pydata([(-200, -200, -0.01), (200, -200, -0.01), (200, 200, -0.01), (-200, 200, -0.01)], [], [(0, 1, 2, 3)]); gr = bpy.data.objects.new('gr', gm); sc.collection.objects.link(gr); gm.materials.append(mat)
    ls = []
    for bld, kind, p, aim, watt, size in lamps():
        d = bpy.data.lights.new('l', kind); d.energy = watt; o = bpy.data.objects.new('l', d); o.location = wp(bld, p); o['b'] = bld; sc.collection.objects.link(o)
        if kind == 'SPOT': d.spot_size = radians(size); d.spot_blend = 0.8; d.shadow_soft_size = 0.05; o.rotation_euler = (wp(bld, aim) - wp(bld, p)).to_track_quat('-Z', 'Y').to_euler()
        else: d.shadow_soft_size = size
        ls.append(o)
    for ob in obs:
        for o in bpy.data.objects: o.hide_render = not (o is ob or o is gr or (o in ls and o['b'] == ob.name[:2]))
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
        nd.image = img['R']; sc.cycles.samples = 64; bpy.ops.object.bake(type='AO', margin=3, use_clear=False)
        nd.image = img['G']; sc.cycles.samples = 160; sc.cycles.max_bounces = 3; bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=3, use_clear=False)
        print('baked', ob.name, dev, round(time.time() - T0))
    for o in ls + [gr]: bpy.data.objects.remove(o)
    for o in bpy.data.objects: o.hide_render = False
    px = {}
    for k, i in img.items(): a = np.zeros(AO_N * AO_N * 4, np.float32); i.pixels.foreach_get(a); px[k] = a.reshape(AO_N, AO_N, 4)
    void = px['R'][..., 0] < 0.03                                                          # never baked, or a texel whose middle sits inside the next stone
    def fill(A):
        """Spread what was baked into the gaps: mouldings thinner than a texel read their neighbours, not black."""
        A = A.copy(); ok = ~void
        for _ in range(12):
            s2 = np.zeros_like(A); w2 = np.zeros_like(A)
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): q = np.roll(ok, (dy, dx), (0, 1)); s2 += np.roll(A, (dy, dx), (0, 1)) * q; w2 += q
            new = ~ok & (w2 > 0); A[new] = s2[new] / w2[new]; ok = ok | new
        A[~ok] = A[~void].mean(); return A
    R = fill(px['R'][..., 0]).clip(0, 1); G = fill(px['G'][..., :3].mean(-1)).clip(0, None); print('baked texels', round(1 - void.mean(), 3)); lit = G[G > 0.02]; print('light 50/90/99 %', np.percentile(lit, (50, 90, 99)))
    def soft(A):                                                                     # one light pass over the lamplight's grain
        k = A.copy()
        for ax in (0, 1): k = (np.roll(k, 1, ax) + 2 * k + np.roll(k, -1, ax)) / 4
        return k
    G = np.sqrt(np.clip(soft(G) / 2.2, 0, 1)); R[:24, :24] = 0.92; G[:26, :13] = 0; G[:26, 13:26] = 0.36
    out = np.ones((AO_N, AO_N, 4), np.float32); out[..., 0] = R; out[..., 1] = G; out[..., 2] = R
    for n, q in ((AO_N, big), (1024, small)):
        a = out if n == AO_N else out.reshape(n, 2, n, 2, 4).mean((1, 3)); im = bpy.data.images.new(q, n, n, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(a.astype(np.float32).ravel())
        im.filepath_raw = os.path.join(OUT, q + '.webp'); im.file_format = 'WEBP'; im.save(quality=86)
    for ob in obs: ob.data.uv_layers['uv'].active_render = True


def write_glb(obs, path):
    """The meshes as they are: position, normal, two uvs and a colour with alpha, one plain material."""
    chunks, views, acc, meshes, nodes, off = [], [], [], [], [], 0
    def add(a, ct, ty, norm=False, target=34962, mm=False):
        nonlocal off
        b = a.tobytes(); b += b'\0' * (-len(b) % 4); views.append(dict(buffer=0, byteOffset=off, byteLength=len(b), target=target)); off += len(b); chunks.append(b)
        d = dict(bufferView=len(views) - 1, componentType=ct, count=len(a), type=ty)
        if norm: d['normalized'] = True
        if mm: d['min'] = [float(v) for v in a.min(0)]; d['max'] = [float(v) for v in a.max(0)]
        acc.append(d); return len(acc) - 1
    st = {}
    for ob in obs:
        me = ob.data; me.calc_loop_triangles(); nl = len(me.loops); T = np.zeros(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('loops', T)
        vi = np.zeros(nl, np.int32); me.loops.foreach_get('vertex_index', vi); co = np.zeros(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)[vi]
        no = np.zeros(nl * 3, np.float32); me.corner_normals.foreach_get('vector', no); no = no.reshape(-1, 3)
        def uv(n):
            a = np.zeros(nl * 2, np.float32); me.uv_layers[n].data.foreach_get('uv', a); a = a.reshape(-1, 2); a[:, 1] = 1 - a[:, 1]; return a
        c = np.zeros(nl * 4, np.float32); me.color_attributes['Col'].data.foreach_get('color', c); c = c.reshape(-1, 4)
        g = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
        P, N = g(co), g(no); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9); U = uv('uv'); A = uv('AO') if 'AO' in me.uv_layers else np.full((nl, 2), (0.004, 0.996), np.float32); C = (np.clip(c, 0, 1) * 65535 + 0.5).astype(np.uint16)
        # Strips tile sideways, so each piece starts within the sheet's first turn; steps of 1/16384 and the atlas in 16 bits pack far smaller.
        ls_ = np.zeros(len(me.polygons), np.int32); me.polygons.foreach_get('loop_start', ls_); lt = np.zeros(len(ls_), np.int32); me.polygons.foreach_get('loop_total', lt)
        poly = np.repeat(np.arange(len(ls_)), lt); vk = np.unique(np.concatenate([vi[:, None], np.round(U * 1e4)], 1).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
        lab = poly.copy()
        for _ in range(400):                                                                                  # faces that share a corner and its place on the sheet move together
            m1 = np.full(vk.max() + 1, nl); np.minimum.at(m1, vk, lab); m2 = np.full(len(ls_), nl); np.minimum.at(m2, poly, m1[vk]); new = m2[poly]
            if (new == lab).all(): break
            lab = new
        lo = np.full(len(ls_), 1e9); np.minimum.at(lo, lab, U[:, 0]); U[:, 0] -= np.floor(lo[lab] + 1e-4); U = (np.round(U * 16384) / 16384).astype(np.float32)
        A = (np.clip(A, 0, 1) * 65535 + 0.5).astype(np.uint16)
        key = np.concatenate([np.round(P * 5000), np.round(N * 500), np.round(U * 1e5), A, C], 1).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
        idx = inv[T].reshape(-1, 3); idx = idx[(idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])].astype(np.uint32)
        at = dict(POSITION=add(P[first].astype(np.float32), 5126, 'VEC3', mm=True), NORMAL=add(N[first].astype(np.float32), 5126, 'VEC3'), TEXCOORD_0=add(U[first], 5126, 'VEC2'), TEXCOORD_1=add(A[first], 5123, 'VEC2', True), COLOR_0=add(C[first], 5123, 'VEC4', True))
        meshes.append(dict(name=ob.name, primitives=[dict(attributes=at, indices=add(idx.reshape(-1).astype(np.uint16) if len(first) < 65536 else idx.reshape(-1), 5123 if len(first) < 65536 else 5125, 'SCALAR', target=34963), material=0)])); nodes.append(dict(name=ob.name, mesh=len(meshes) - 1)); st[ob.name] = (len(idx), len(first))
    J = dict(asset=dict(version='2.0', generator='downtown2.py'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, materials=[dict(name='downtown2', pbrMetallicRoughness=dict(metallicFactor=0.0, roughnessFactor=0.9))], accessors=acc, bufferViews=views, buffers=[dict(byteLength=off)])
    j = json.dumps(J, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); b = b''.join(chunks)
    with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(b)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(b), 0x004E4942) + b)
    return st


# ── Pictures ─────────────────────────────────────────────────────────────────────────────────────────────────────────

VIEWS = {  # building, eye, aim, lens
    'po_front': ('po', (4, 1.7, 26), (0, 6, 0), 28), 'po_porch': ('po', (-3.6, 1.7, 13.2), (0.8, 4.6, 0), 24), 'po_cap': ('po', (0.3, 4.6, 9.4), (1.9, 7.2, 5.7), 45), 'po_door': ('po', (3.4, 3.2, 7.2), (2.4, 4.1, 3.0), 26),
    'po_side': ('po', (-34, 1.7, -14), (-12, 4, -14), 26), 'po_cafe': ('po', (-20.5, 1.7, -28.5), (-12.8, 2.6, -25.6), 30), 'po_air': ('po', (-28, 26, 26), (0, 5, -10), 30), 'po_wing': ('po', (13.5, 1.7, 9.5), (10.4, 4.6, 0), 28),
    'ho_street': ('ho', (-16, 1.7, 15), (17, 7.5, 0), 26), 'ho_across': ('ho', (17, 1.7, 21), (18, 7, 0), 20), 'ho_entry': ('ho', (10.2, 1.65, 7.0), (15.4, 2.9, 0), 22), 'ho_diner': ('ho', (25.0, 1.65, 6.2), (30.5, 2.8, 0), 22),
    'ar_street': ('ar', (-14, 1.7, 13.5), (20, 5.5, 0), 26), 'ar_across': ('ar', (33, 1.7, 20), (31, 6, 0), 20), 'ar_entry': ('ar', (33.5, 1.65, 6.5), (38.5, 3.2, 0), 22), 'ar_corner': ('ar', (62, 1.7, 13), (38, 5.5, -5), 26),
    'ar_square': ('ar', (52, 1.7, -46), (26, 6, -20), 24), 'ar_hall': ('ar', (12, 1.65, 6), (8, 2.4, 0), 24), 'dm_corner': ('dm', (-15, 1.7, 17), (9, 8, 0), 22), 'dm_street': ('dm', (56, 1.7, 13), (26, 8, 0), 24),
    'dm_across': ('dm', (24, 1.7, 21), (24, 8, 0), 20), 'dm_door': ('dm', (22.5, 1.65, 6.5), (28.0, 3.2, 0), 22), 'dm_back': ('dm', (56, 10, -45), (24, 7, -11), 26), 'dm_bank': ('dm', (0.5, 1.65, 8.5), (6.5, 3.2, 0), 22),
    'ho_up': ('ho', (7.0, 1.6, 4.0), (10.0, 8.5, 0), 22), 'ho_corner': ('ho', (58, 1.7, 14), (34, 7.5, -6), 26), 'ho_back': ('ho', (52, 14, -50), (20, 7, -14), 28)}


def look(obs):
    sc = bpy.context.scene; cycles_gpu(sc); sc.cycles.samples = 96; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = 1600, 900; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = 0.1
    w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (0.42, 0.56, 0.8, 1); bg.inputs[1].default_value = 0.85
    s = bpy.data.lights.new('sun', 'SUN'); s.energy = 4.2; s.angle = 0.01; s.color = (1, 0.94, 0.84); so = bpy.data.objects.new('sun', s); so.rotation_euler = (radians(48), 0, radians(-38)); sc.collection.objects.link(so)
    mat = bpy.data.materials.new('look'); mat.use_nodes = True; nt = mat.node_tree; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    def tex(n, cs):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(OUT, n)); t.image.colorspace_settings.name = cs; u = nt.nodes.new('ShaderNodeUVMap'); u.uv_map = 'uv'; nt.links.new(u.outputs[0], t.inputs[0]); return t
    c, nrm = tex('downtown2_c.webp', 'sRGB'), tex('downtown2_n.webp', 'Non-Color'); vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    mx = nt.nodes.new('ShaderNodeVectorMath'); mx.operation = 'MULTIPLY'; nt.links.new(c.outputs[0], mx.inputs[0]); nt.links.new(vc.outputs[0], mx.inputs[1]); nt.links.new(mx.outputs[0], bs.inputs['Base Color'])
    nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = 'uv'; nt.links.new(nrm.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], bs.inputs['Normal'])
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 0.9; mr.inputs['To Max'].default_value = 0.32; nt.links.new(vc.outputs[1], mr.inputs[0]); nt.links.new(mr.outputs[0], bs.inputs['Roughness'])
    gm = bpy.data.meshes.new('gr'); gm.from_pydata([(-200, -200, -0.005), (200, -200, -0.005), (200, 200, -0.005), (-200, 200, -0.005)], [], [(0, 1, 2, 3)]); gr = bpy.data.objects.new('gr', gm); sc.collection.objects.link(gr); g = bpy.data.materials.new('g'); g.use_nodes = True; next(n for n in g.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (0.13, 0.13, 0.125, 1); gm.materials.append(g)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    for ob in obs: ob.data.materials.clear(); ob.data.materials.append(mat); ob.data.uv_layers['uv'].active_render = True
    only = next((f[7:].split(',') for f in FLAGS if f.startswith('--only=')), None)
    for n, (b, eye, aim, lens) in VIEWS.items():
        if only and n not in only: continue
        for lv in ((0, 1) if '--lods' in FLAGS else (0,)):
            for ob in obs: ob.hide_render = ob.name != f'{b}_{lv}'
            cam.location = B(eye); cam.rotation_euler = (Vector(B(aim)) - Vector(B(eye))).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = lens
            sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 92; sc.render.filepath = os.path.join(SHOTS, f'dt2_{n}{"_lod1" if lv else ""}.jpg'); bpy.ops.render.render(write_still=True); print('shot', n, round(time.time() - T0))


def main():
    DRAFT = '--draft' in FLAGS
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob)
    os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True); obs, info = [], {}
    for name, fn in (('po', po), ('ho', ho), ('ar', ar), ('dm', dm)):
        if DRAFT and name not in ('ar', 'dm'): continue
        for lod in (0, 1, 2):
            ob = to_object(fn(lod), f'{name}_{lod}'); k = drop_hidden(ob) if lod < 2 else 0; obs.append(ob); info[ob.name] = dict(faces=len(ob.data.polygons), hidden=k)
            vertex_ao(ob, lod < 2, 1.2 if lod < 2 else 3.0); print(ob.name, info[ob.name], round(time.time() - T0))
    for ob in obs: ob.hide_set(ob.name not in ('po_0', 'ho_0'))
    blend = os.path.join(SHOTS, 'downtown2_draft.blend' if DRAFT else 'downtown2.blend'); bpy.ops.wm.save_as_mainfile(filepath=blend)
    for ob in obs: ob.hide_set(False)
    near = [o for o in obs if not o.name.endswith('_2')]
    if '--no-bake' not in FLAGS: bake([o for o in near if o.name[:2] in ('po', 'ho')]); bake([o for o in near if o.name[:2] in ('ar', 'dm')], 'downtown2_p', 'downtown2_k')
    if '--no-export' not in FLAGS:
        info['near'] = write_glb(obs, os.path.join(OUT, 'downtown2.glb')); info['far'] = write_glb([o for o in obs if not o.name.endswith('_0')], os.path.join(OUT, 'downtown2_far.glb'))
        info['KB'] = {f: os.path.getsize(os.path.join(OUT, f)) // 1000 for f in ('downtown2.glb', 'downtown2_far.glb', 'downtown2_o.webp', 'downtown2_l.webp', 'downtown2_p.webp', 'downtown2_k.webp') if os.path.exists(os.path.join(OUT, f))}
    if '--no-bake' not in FLAGS: bpy.ops.wm.save_as_mainfile(filepath=blend)
    if '--look' in FLAGS: look(obs)
    print('DT2 ' + json.dumps(info))
    with open(os.path.join(SHOTS, 'downtown2_meta.json'), 'w') as f: json.dump(info, f, indent=1)


try: main()
except Exception:
    import traceback; traceback.print_exc()
if '--stay' not in FLAGS:
    sys.stdout.flush(); os._exit(0)                 # wm.quit_blender can stop on a question about unsaved changes
