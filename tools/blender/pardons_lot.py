# Pardon's lot and its far shapes. Called by buildings.py `-- --store`, after pardons_out.py (same frame, same finishes).
#
#   pd_sign      the road sign, name both ways along z; its small words are drawn by the game (pardonsOutside.ts, words())
#   pd_corral    a cart corral, 6 m long, open at z = +3; pd_lamp, pd_lens a lot lamp and its two lenses. All at the origin.
# And for phones, in pardons_far.glb, one material with one picture (pardons_out_lo.webp, 512 x 512) laid over it:
#   pd_far       the store from outside; pd_sign_f pd_corral_f pd_lamp_f the same props, far
# The picture is taken from the near models straight on (rays, no renderer), with the finishes of pardonsOutside.ts worked
# out again here at that size: change one, change the other. In the far shapes the colour's alpha says what glows (GLOW_).

import bpy, os, random
import numpy as np
from math import sin, cos, pi
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import pardons_out as po
from pardons_out import (Shape, letters, shader_of, lin, MATTE, PANEL, LETTER, LIGHT, LAMP, CONCRETE, RIB, GALV, RUBBER,
                         SLEEVE, LOUVRE, SW, SD, SEW, SBZ, ANNEX)

FACE, PAINT = 14, 15            # a sign's lit plastic face; painted steel posts
GLOW_NONE, GLOW_FRONT, GLOW_LAMP, GLOW_SIGN, GLOW_WALL = 0, 4, 8, 12, 14
FRAME, POST, RED, YELLOW, PIPE = 0x2b2c2e, 0x46423b, 0xc41f27, 0xc79a26, 0xa3a7a9


def pipe(s, pts, r, hex_, code, n=6):
    """A bent pipe: one skin along pts, its rings cut square to the bend, round all the way."""
    P = [Vector(p) for p in pts]
    d = [(b - a).normalized() for a, b in zip(P, P[1:])]
    up = Vector((0, 1, 0)) if abs(d[0].y) < 0.9 else Vector((1, 0, 0))
    a = (up - d[0] * up.dot(d[0])).normalized()
    rings = []
    for i, p in enumerate(P):
        t = d[0] if i == 0 else d[-1] if i == len(P) - 1 else (d[i - 1] + d[i]).normalized()
        a = (a - t * a.dot(t)).normalized(); b = t.cross(a)
        rings.append([(p + (a * cos(q) + b * sin(q)) * r, a * cos(q) + b * sin(q)) for q in (2 * pi * k / n for k in range(n))])
    for A, B in zip(rings, rings[1:]):
        for k in range(n):
            j = (k + 1) % n
            s.face([A[k][0], A[j][0], B[j][0], B[k][0]], hex_, code, A[k][1] + A[j][1], [A[k][1], A[j][1], B[j][1], B[k][1]])


def bend(pts, r, steps=3):
    """The path through pts with its corners rounded to radius r."""
    P = [Vector(p) for p in pts]; out = [P[0]]
    for a, b, c in zip(P, P[1:], P[2:]):
        u, v = (a - b).normalized(), (c - b).normalized()
        m = b + (u + v) * r
        out += [m + (-v * cos(t) - u * sin(t)) * r for t in (pi / 2 * i / steps for i in range(steps + 1))]
    return out + [P[-1]]


def turned(s, t):
    """All of t, turned half round, added to s."""
    q = lambda p: (-p[0], p[1], -p[2])
    for pts, ns, col, code in t.f: s.f.append(([q(p) for p in pts], [q(n) for n in ns], col, code))


CASES = ((2.9, 6.2, 9.32, 0.33, RED), (2.56, 4.22, 5.86, 0.27, 0xf3f1e8))     # the name's cabinet, the message board: half width, y, half depth


def road_sign(font):
    s, side = Shape(), Shape()
    s.box(-2.9, 2.9, 0, 0.52, -0.6, 0.6, 0xa09c92, CONCRETE, skip='bt', r=0.03)
    s.box(-2.96, 2.96, 0.52, 0.6, -0.66, 0.66, 0xb3afa5, CONCRETE, skip='b', r=0.02)
    for px in (-1.7, 1.7):
        s.box(px - 0.24, px + 0.24, 0.6, 6.25, -0.17, 0.17, POST, PAINT, skip='bt', r=0.025)
        s.box(px - 0.29, px + 0.29, 0.6, 0.66, -0.22, 0.22, POST, PAINT, skip='b')
    # A dark case, a lip round each face, the lit face set back in it.
    for x, y0, y1, d, hx in CASES:
        s.box(-x, x, y0, y1, -d, d, FRAME, PAINT, skip='kf', r=0.03)
        e = 0.1
        side.face([(-x + e, y0 + e, d - 0.025), (x - e, y0 + e, d - 0.025), (x - e, y1 - e, d - 0.025), (-x + e, y1 - e, d - 0.025)], hx, FACE, (0, 0, 1))
        for a, b in (((-x, y0), (x, y0 + e)), ((-x, y1 - e), (x, y1)), ((-x, y0 + e), (-x + e, y1 - e)), ((x - e, y0 + e), (x, y1 - e))):
            side.box(a[0], b[0], a[1], b[1], d - 0.03, d, FRAME, PAINT, skip='k')
    letters(side, "PARDON'S", 1.3, 5.1, 0, 8.12, 0.33 - 0.022, 0.05, 0xfaf7ee, 0x8f8a80, font, res=2, ease=0)
    s.f += side.f; turned(s, side)
    return s


def corral():
    s = Shape()
    W, top, mid, R = 0.62, 1.0, 0.5, 0.18
    pipe(s, bend([(-W, 0, 2.96), (-W, top, 2.96), (-W, top, -2.96), (W, top, -2.96), (W, top, 2.96), (W, 0, 2.96)], R), 0.03, PIPE, GALV, 7)
    pipe(s, bend([(-W, mid, 2.96), (-W, mid, -2.96), (W, mid, -2.96), (W, mid, 2.96)], R), 0.024, PIPE, GALV, 6)
    for z in (-2.7, -0.9, 1.05):
        for x in (-W, W): pipe(s, [(x, 0, z), (x, top, z)], 0.027, PIPE, GALV, 6)
    for z in (-2.7, -0.9, 1.05, 2.96):
        for x in (-W, W): s.box(x - 0.08, x + 0.08, 0, 0.012, z - 0.08, z + 0.08, 0x8d9091, GALV, skip='b')
    pipe(s, [(0, 0.45, -2.985), (0, 2.12, -2.985)], 0.026, PIPE, GALV, 6)
    s.box(-0.45, 0.45, 1.54, 2.14, -2.955, -2.94, 0xe9e7df, GALV, skip='')
    return s


def lot_lamp():
    s, lens = Shape(), Shape()

    def ring(r0, y0, r1, y1, hx, code, ny, n=14):
        for i in range(n):
            a, b = 2 * pi * i / n, 2 * pi * (i + 1) / n
            s.face([(r0 * cos(a), y0, r0 * sin(a)), (r0 * cos(b), y0, r0 * sin(b)), (r1 * cos(b), y1, r1 * sin(b)), (r1 * cos(a), y1, r1 * sin(a))], hx, code,
                   (cos(a) + cos(b), ny * 2, sin(a) + sin(b)), [(cos(q), ny, sin(q)) for q in (a, b, b, a)])
    # A drum of concrete with worn yellow paint; the pole on its flange, tapering; an arm, two flat heads.
    ring(0.34, 0, 0.33, 0.66, YELLOW, SLEEVE, 0); ring(0.33, 0.66, 0.3, 0.7, YELLOW, SLEEVE, 1); ring(0.3, 0.7, 0.08, 0.71, 0xa8a498, CONCRETE, 30)
    s.box(-0.17, 0.17, 0.7, 0.735, -0.17, 0.17, POST, PAINT, skip='b')
    s.tube(0, 0, 0.1, 0.735, 9.96, POST, PAINT, 12, r1=0.062)
    s.box(-0.9, 0.9, 9.8, 9.87, -0.04, 0.04, POST, PAINT, skip='lr')
    for e in (-1, 1):
        a, b = sorted((e * 0.78, e * 1.72))
        s.box(a, b, 9.79, 9.9, -0.2, 0.2, 0x3b3a37, PAINT, skip='', r=0.02)
        lens.face([(a + 0.06, 9.785, -0.16), (b - 0.06, 9.785, -0.16), (b - 0.06, 9.785, 0.16), (a + 0.06, 9.785, 0.16)], 0xf4f0e2, LAMP, (0, -1, 0))
    return s, lens


# ── The picture and the far shapes ─────────────────────────────────────────────────────────────────────────────
N = 512
# name: (px, py, w, h) from the top left, then where the store lies in it: the top left corner, right and down, and the way a ray goes.
REG = {
    'front': (0, 0, 512, 196, (0, 8.84, 7), (SEW, 0, 0), (0, -8.84, 0), (0, 0, -1)),
    'wall': (0, 200, 512, 64, (SEW, 8.05, 1.5), (SW - SEW, 0, 0), (0, -8.05, 0), (0, 0, -1)),
    'back': (0, 268, 512, 48, (SW, 6.86, -90), (-SW, 0, 0), (0, -6.86, 0), (0, 0, 1)),
    'west': (0, 320, 512, 44, (90, 6.86, 0), (0, 0, -SD), (0, -6.86, 0), (-1, 0, 0)),
    'east': (0, 368, 512, 44, (-9, 6.86, -SD), (0, 0, SD), (0, -6.86, 0), (1, 0, 0)),
    'sign': (0, 416, 104, 92, (-2.96, 9.4, 3), (5.92, 0, 0), (0, -5.25, 0), (0, 0, -1)),
    'cart': (108, 416, 48, 32, (-0.45, 2.14, 3), (0.9, 0, 0), (0, -0.6, 0), (0, 0, -1)),
    'unit': (160, 416, 96, 44, (36.9, 8.92, -3), (4.8, 0, 0), (0, -2.32, 0), (0, 0, -1)),
    'flag': (260, 416, 56, 32, None, None, None, None),
}
SWATCH = (500, 500)            # white: for what is only a colour


def uv_of(reg, p):
    px, py, w, h, o, r, d, _ = REG[reg]
    q = [a - b for a, b in zip(p, o)]
    u = sum(a * b for a, b in zip(q, r)) / sum(a * a for a in r); v = sum(a * b for a, b in zip(q, d)) / sum(a * a for a in d)
    u, v = min(1, max(0, u)), min(1, max(0, v))
    return ((px + 0.5 + u * (w - 1)) / N, (py + 0.5 + v * (h - 1)) / N)


class Far(Shape):
    """A Shape whose faces also know their place in the picture."""

    def __init__(self): super().__init__(); self.uv = []; self.reg = None

    def face(self, pts, hex_, code, n, ns=None):
        super().face(pts, hex_, code, n, ns)
        self.uv.append([(SWATCH[0] / N, SWATCH[1] / N)] * len(pts) if self.reg is None else [uv_of(self.reg, p) for p in self.f[-1][0]])

    def pic(self, reg, pts, n, glow=GLOW_NONE, at=None):
        """A face that wears its part of the picture. at: where in the store a corner's bit of picture is, if not where it stands."""
        self.reg = reg; self.face(pts, 0xffffff, glow, n); self.reg = None
        if at: self.uv[-1] = [uv_of(reg, at(p)) for p in self.f[-1][0]]

    def to_object(self, name, coll, shade=None):
        ob = super().to_object(name, coll, shade)
        lay = ob.data.uv_layers.new(name='UVMap')
        lay.data.foreach_set('uv', [c for f in self.uv for u, v in f for c in (u, 1 - v)])
        return ob


def far_store():
    s = Far(); W, Z, F = SEW, SBZ, SBZ + po.CAN_D
    zq = lambda x0, x1, y0, y1, z: [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    xq = lambda x, z0, z1, y0, y1: [(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)]
    yq = lambda y, x0, x1, z0, z1: [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]
    s.pic('wall', zq(W, SW, 0, 6.85, 0), (0, 0, 1), GLOW_WALL); s.pic('wall', zq(W, W + 10, 6.85, 8.05, 0), (0, 0, 1), GLOW_WALL)
    s.pic('back', zq(0, SW, 0, 6.85, -SD), (0, 0, -1), GLOW_WALL)
    s.pic('west', xq(SW, -SD, 0, 0, 6.85), (1, 0, 0), GLOW_WALL); s.pic('east', xq(0, -SD, -2, 0, 6.85), (-1, 0, 0), GLOW_WALL)
    R, C, up = 0x8f9190, 0x6d7072, (0, 1, 0)
    s.face(yq(6.62, 0.3, SW - 0.3, -SD + 0.3, -0.3), R, 0, up)
    for z0, z1 in ((-0.3, 0.05), (-SD - 0.05, -SD + 0.3)): s.face(yq(6.86, 0, SW, z0, z1), C, 0, up)
    for x0, x1 in ((-0.05, 0.3), (SW - 0.3, SW + 0.05)): s.face(yq(6.86, x0, x1, -SD, 0), C, 0, up)
    s.box(W, W + 10, 6.86, 8.05, -0.6, -0.005, 0x9c9e9a, 0, skip='blf')
    # The entrance block: the picture on its flat faces, the cap and the canopy standing out of it.
    s.pic('front', zq(0, W, po.CAN_Y1, 8.42, Z), (0, 0, 1), GLOW_FRONT)
    s.pic('front', zq(0, W, 0, po.CAN_Y0, Z), (0, 0, 1), GLOW_FRONT)
    s.face(xq(0, -2, Z, 0, 8.42), 0xe4e3de, 0, (-1, 0, 0)); s.face(xq(W, -2, Z, 6.8, 8.42), 0xe4e3de, 0, (1, 0, 0)); s.face(xq(W, 0, Z, 0, 6.8), 0xd2d1cc, 0, (1, 0, 0))
    s.face(zq(0, W, 6.6, 8.42, -2), 0xe4e3de, 0, (0, 0, -1))
    r = 0.2; arc = [(0.1 - r + r * cos(a), 8.84 - r + r * sin(a), cos(a), sin(a)) for a in (pi / 2 * i / 2 for i in range(3))]
    po.ring_of(s, (0, W, -2, Z), [((0.1, 8.42, 1, 0), (0.1, 8.84 - r, 1, 0))] + list(zip(arc, arc[1:])), RED, 0)
    s.face(yq(8.8, 0, W, -2, Z), R, 0, up)
    s.pic('front', zq(-0.05, W + 0.05, po.CAN_Y0, po.CAN_Y1, F), (0, 0, 1), GLOW_FRONT)
    for x, n in ((-0.05, -1), (W + 0.05, 1)): s.face(xq(x, -0.05, F, po.CAN_Y0, po.CAN_Y1), RED, 0, (n, 0, 0))
    s.face(yq(po.CAN_Y1, -0.05, W + 0.05, Z, F), R, 0, up); s.face(yq(po.CAN_Y0, -0.05, W + 0.05, Z, F), 0xb9b6ae, GLOW_FRONT, (0, -1, 0))
    # The dock, its three doors' pads, the bin; the roof units; the walk with its posts; the flag.
    A = ANNEX; zb = -SD - A['d']
    s.pic('back', zq(A['x0'], A['x1'], 0, 5.49, zb), (0, 0, -1), GLOW_WALL)
    for x, n in ((A['x0'], -1), (A['x1'], 1)): s.face(xq(x, zb, -SD, 0, 5.49), 0xa3a5a2, 0, (n, 0, 0))
    s.face(yq(5.49, A['x0'], A['x1'], zb, -SD), R, 0, up)
    for dx in A['doors']:
        for e in (-1, 1): s.box(*sorted((dx + e * 1.36, dx + e * 1.8)), 1.0, 4.26, zb - 0.5, zb, 0x232528, 0, skip='bft')
        s.box(dx - 1.8, dx + 1.8, 4.2, 4.62, zb - 0.5, zb, 0x232528, 0, skip='f')
    s.box(50.5, 52.5, 0.1, 1.2, -SD - 1.55, -SD - 0.3, 0x2f5a3a, 0, skip='bf'); s.box(A['x1'] - 2.6, A['x1'] - 0.4, 0, 1.2, zb - 1.5, zb, 0x9f9b92, 0, skip='bf')
    for ux, uz in ((37, -9.5), (52, -13), (66, -9)):
        for z, n in ((uz + 2.35, 1), (uz - 0.05, -1)): s.pic('unit', zq(ux - 0.05, ux + 4.65, 6.62, 8.74, z), (0, 0, n), at=lambda p: (p[0] - ux + 37, p[1], 0))
        for x, n in ((ux - 0.05, -1), (ux + 4.65, 1)): s.face(xq(x, uz - 0.05, uz + 2.35, 6.62, 8.74), 0x8f918e, 0, (n, 0, 0))
        s.face(yq(8.74, ux - 0.09, ux + 4.69, uz - 0.09, uz + 2.39), 0xaeb0ac, 0, up)
    K = 0xa09c93
    for x0, x1, z0, z1 in ((-1.5, W + 0.15, Z, Z + 4.2), (W, SW + 1.5, 0, 4.0), (-1.5, 0, -SD, Z), (A['x0'] - 1.0, A['x1'] + 0.6, zb - 9.0, zb)): s.face(yq(0.036, x0, x1, z0, z1), K, 0, up)
    for k in range(10): s.tube(1.75 + k * 13 / 6, Z + 3.7, 0.15, 0.03, 1.12, 0xb92026, 0, 5)
    s.tube(-1.6, 4.0, 0.06, 0, 9.5, 0xb4b7b9, 0, 3, top=False)
    fx, fy, fw, fh, *_ = REG['flag']
    for n in (1, -1):
        s.face(zq(-1.54, 0.36, 8.38, 9.38, 4.0 + 0.01 * n), 0xffffff, 0, (0, 0, n))
        s.uv[-1] = [((fx + 0.5 + (p[0] + 1.54) / 1.9 * (fw - 1)) / N, (fy + 0.5 + (9.38 - p[1]) * (fh - 1)) / N) for p in s.f[-1][0]]
    return s


def far_props():
    sg, co, la = Far(), Far(), Far()
    back = lambda p: (-p[0], p[1], 0)
    sg.box(-2.96, 2.96, 0, 0.6, -0.66, 0.66, 0xa9a59b, 0, skip='b')
    for px in (-1.7, 1.7): sg.box(px - 0.24, px + 0.24, 0.6, 6.2, -0.17, 0.17, POST, 0, skip='bt')
    for x, y0, y1, d, _ in CASES:
        sg.box(-x, x, y0, y1, -d, d, FRAME, 0, skip='kf')
        for n in (1, -1): sg.pic('sign', [(-x, y0, n * d), (x, y0, n * d), (x, y1, n * d), (-x, y1, n * d)], (0, 0, n), GLOW_SIGN, None if n > 0 else back)
    W = 0.62
    for y in (0.5, 1.0): co.rail([(-W, y, 2.96), (-W, y, -2.96), (W, y, -2.96), (W, y, 2.96)], 0.035, PIPE, 0, 3)
    for z in (-2.9, -0.9, 1.05, 2.96):
        for x in (-W, W): co.rail([(x, 0, z), (x, 1.0, z)], 0.035, PIPE, 0, 3)
    co.rail([(0, 1.0, -2.98), (0, 1.6, -2.98)], 0.03, PIPE, 0, 3)
    for n, z in ((1, -2.94), (-1, -2.96)): co.pic('cart', [(-0.45, 1.54, z), (0.45, 1.54, z), (0.45, 2.14, z), (-0.45, 2.14, z)], (0, 0, n), 0, None if n > 0 else back)
    la.tube(0, 0, 0.34, 0, 0.7, YELLOW, 0, 7); la.tube(0, 0, 0.1, 0.7, 9.9, POST, 0, 5, r1=0.07, top=False)
    la.box(-0.8, 0.8, 9.8, 9.87, -0.04, 0.04, POST, 0, skip='lr')
    for e in (-1, 1):
        a, b = sorted((e * 0.78, e * 1.72)); la.box(a, b, 9.79, 9.9, -0.2, 0.2, 0x3b3a37, 0)
        la.face([(a + 0.05, 9.78, -0.17), (b - 0.05, 9.78, -0.17), (b - 0.05, 9.78, 0.17), (a + 0.05, 9.78, 0.17)], 0xf4f0e2, GLOW_LAMP, (0, -1, 0))
    return dict(pd_sign_f=sg, pd_corral_f=co, pd_lamp_f=la)


def triangles(obs):
    """All triangles of the objects in the store's frame: corners, colours, and which object."""
    P, C, K = [], [], []
    for k, ob in enumerate(obs):
        me = ob.data; me.calc_loop_triangles()
        co = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        co = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)
        col = np.empty(len(me.loops) * 4, 'f'); me.color_attributes['Col'].data.foreach_get('color', col); col = col.reshape(-1, 4)
        n = len(me.loop_triangles); tv = np.empty(n * 3, 'i'); tl = np.empty(n * 3, 'i')
        me.loop_triangles.foreach_get('vertices', tv); me.loop_triangles.foreach_get('loops', tl)
        P.append(co[tv].reshape(-1, 3, 3)); C.append(col[tl].reshape(-1, 3, 4)); K.append(np.full(n, k))
    return np.concatenate(P), np.concatenate(C), np.concatenate(K)


def cast(P, C, K, reg, ss):
    """What each ray meets, h*ss x w*ss: colour, finish, place, object."""
    px, py, w, h, o, r, d, ray = REG[reg]; w, h = w * ss, h * ss
    tree = BVHTree.FromPolygons([Vector(p) for p in P.reshape(-1, 3).tolist()], [(i * 3, i * 3 + 1, i * 3 + 2) for i in range(len(P))])
    idx = np.full(h * w, -1, 'i'); hit = np.zeros((h * w, 3), 'f'); dv = Vector(ray)
    o, r, d = Vector(o), Vector(r), Vector(d); i = 0
    for y in range(h):
        row = o + d * ((y + 0.5) / h)
        for x in range(w):
            q = tree.ray_cast(row + r * ((x + 0.5) / w), dv)
            if q[2] is not None: idx[i] = q[2]; hit[i] = q[0]
            i += 1
    ok = idx >= 0; T = P[np.maximum(idx, 0)].astype('d'); c = C[np.maximum(idx, 0)]
    a, b, e = T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; v = hit - a
    bb, be, ee, vb, ve = (np.einsum('ij,ij->i', *q) for q in ((b, b), (b, e), (e, e), (v, b), (v, e)))
    den = np.maximum(bb * ee - be * be, 1e-12); g1 = np.clip((ee * vb - be * ve) / den, 0, 1); g2 = np.clip((bb * ve - be * vb) / den, 0, 1)
    g = np.stack([np.clip(1 - g1 - g2, 0, 1), g1, g2], 1)[:, :, None]
    col = (c * g).sum(1)
    return col[:, :3].reshape(h, w, 3), c[:, 0, 3].reshape(h, w), hit.reshape(h, w, 3), np.where(ok, K[np.maximum(idx, 0)], -1).reshape(h, w)


RND = np.random.default_rng(9)
LAT = [RND.random((64, 64)) for _ in range(4)]


def noise(u, v, k=0):
    i, j = np.floor(u).astype(int), np.floor(v).astype(int); a, b = u - i, v - j; a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b); L = LAT[k]
    g = lambda p, q: L[p % 64, q % 64]
    return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b


def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def blur(m, r):
    for ax in (0, 1):
        for _ in range(2):
            c = np.cumsum(np.pad(m, [(r + 1, r) if a == ax else (0, 0) for a in (0, 1)], 'edge'), ax); n = c.shape[ax]
            m = (np.take(c, range(2 * r + 1, n), ax) - np.take(c, range(0, n - 2 * r - 1), ax)) / (2 * r + 1)
    return m


def finish(reg, col, a, p, k, names, glass):
    """The finishes of pardonsOutside.ts, at this picture's size."""
    X = p[..., 2] if reg in ('west', 'east') else p[..., 0]; Y, Z = p[..., 1], p[..., 2]
    out = col.astype('d'); near = lambda x, per: np.abs((x / per + 0.5) % 1 - 0.5) * per
    tone, streak = 0.6 * noise(X * 0.5, Y * 0.5) + 0.4 * noise(X * 2.1, Y * 2.1, 1), noise(X * 2.6, Y * 0.17, 2) * 0.7 + 0.3 * noise(X * 7, Y * 0.3, 3)
    obj = lambda n: k == names.index(n)

    def mul(m, f): out[m] *= f[m][:, None] if f.ndim == 2 else f[m]
    cmu = obj('pd_cmu')
    row = np.floor(Y / 0.2); cell = np.floor(X / 0.4 + 0.5 * (row % 2)); one = LAT[0][cell.astype(int) % 64, row.astype(int) % 64]
    joint = np.maximum(near(Y, 0.2) < 0.016, near(X + 0.2 * (row % 2), 0.4) < 0.014)
    mul(cmu, 1.08 * (1 + 0.16 * (one - 0.5)) * (0.93 + 0.15 * tone) * (1 - 0.2 * joint))
    s = cmu & (a > 0.9) & (np.abs(Y - 2.525) < 0.175); out[s] = np.array([0.43, 0.017, 0.022]) * (0.92 + 0.12 * tone[s][:, None])
    down = np.where(a > 0.9, 6.8, np.where(a > 0.6, 7.9, 5.4)) - Y
    run = step(0.45, 0.72, streak) * (1 - step(0, 1, down / (0.5 + 5 * tone * tone)))
    mul(cmu, (1 - 0.32 * run) * (1 - 0.3 * (1 - step(0.1, 0.42, down))) * (1 - 0.5 * (near(X - 3, 8) < 0.02)))
    mul(cmu, 1 - (1 - step(0, 1, Y / (0.35 + 0.9 * streak)))[..., None] * np.array([0.3, 0.34, 0.42]))
    code = np.where(obj('pd_ext') | obj('pd_dock'), np.round(a * 16), -1).astype(int)
    pan = code == PANEL; white = step(0.35, 0.55, col @ np.array([0.3, 0.5, 0.2])); j = np.floor(X / 2.875).astype(int)
    mul(pan, (1 - 0.35 * (near(X, 2.875) < 0.022)) * (0.965 + 0.035 * LAT[1][j % 64, 3]) * (1 - 0.1 * step(0.46, 0.72, streak) * step(4.6, 8.4, Y) * white))
    if (code == LETTER).any(): mul(pan, 1 - 0.25 * blur((code == LETTER).astype(float), 14) * white * (Y > 4.46))
    mul(code == CONCRETE, 0.86 + 0.2 * tone); mul(code == GALV, 0.86 + 0.28 * tone); mul(code == RUBBER, 0.9 + 0.8 * tone)
    mul(code == RIB, (0.96 - 0.35 * (near(Y - 0.06, 0.6) < 0.02)) * (0.9 + 0.12 * tone) * (1 - 0.25 * (1 - step(0, 1.2, Y - (1.2 if reg == 'back' else 0)))))
    mul(code == LOUVRE, np.where((Y / 0.11) % 1 > 0.5, 0.45, 1.0) * (0.88 + 0.2 * tone))
    out[(code == LIGHT) | (code == LAMP)] = [0.95, 0.9, 0.8]
    out[k < 0] = [0.45, 0.46, 0.45]
    if reg == 'front':
        # Glass: the lot's dark and the trees over it, then sky, laid thinly on the store behind it.
        door = np.zeros(Y.shape, bool); bars = door.copy()
        ys = np.broadcast_to(np.linspace(8.84, 0, Y.shape[0])[:, None], Y.shape); xs = np.broadcast_to(np.linspace(0, SEW, Y.shape[1])[None], Y.shape)
        back = np.where((ys > 2.2 + 0.7 * noise(xs * 0.35, ys * 0, 1))[..., None], np.array([0.3, 0.36, 0.42]), np.array([0.05, 0.065, 0.05]))
        for a0, a1 in po.DOORS:
            q = (xs > a0) & (xs < a1) & (ys < 2.3) & (Z < SBZ - 0.06); door |= q
            bars |= q & ((np.abs(xs - (a0 + a1) / 2) < 0.07) | (xs < a0 + 0.07) | (xs > a1 - 0.07) | (ys < 0.1) | (np.abs(ys - 1) < 0.03))
        g = (glass | door) & (Z < SBZ - 0.06)
        # (By day the store is the darker side of the glass; the game turns it up at night.)
        out[g] = (0.75 * out[g] + 0.25 * out[g].mean(1, keepdims=True)) * 0.45 + back[g] * 0.2; out[bars] = lin(0x34302b)
        mul((Y < 3.9) & (Z > SBZ - 0.4) & ~g, np.full(Y.shape, 0.82))
    return out


def word(s, height, maxw, cx, cy, z, hx, font):
    """Flat words for the picture (the game draws its own)."""
    t = Shape(); letters(t, s, height, maxw, cx, cy, z, 0.01, hx, hx, font, res=2, ease=0); return t.f


def put(sheet, reg, big, ss):
    """Shrink, and lay in with three pixels of its own edge around it."""
    x, y, w, h, *_ = REG[reg]
    b = np.pad(big.reshape(h, ss, w, ss, 3).mean((1, 3)), [(3, 3), (3, 3), (0, 0)], 'edge')
    y0, x0 = max(0, y - 3), max(0, x - 3); y1, x1 = min(N, y + h + 3), min(N, x + w + 3)
    sheet[y0:y1, x0:x1] = b[y0 - y + 3:y1 - y + 3, x0 - x + 3:x1 - x + 3]


def picture(obs, coll, path, ss=4):
    """pardons_out_lo.webp, from the near parts."""
    f = 'C:/Windows/Fonts/impact.ttf'; imp = bpy.data.fonts.load(f) if os.path.exists(f) else None
    sheet = np.ones((N, N, 3)) * 0.5; tmp = []

    def add(name, shape): ob = shape.to_object(name, coll); tmp.append(ob); return ob
    # (Behind the glass: the store's own shell, and a row of shelves with something on them.)
    shelves = Shape(); r = random.Random(4)
    for i in range(16):
        x = 0.9 + i * 1.42
        for y in (0.15, 0.55, 0.95, 1.35):
            u = x
            while u < x + 1.0: w = r.uniform(0.1, 0.24); shelves.box(u, u + w * 0.93, y, y + r.uniform(0.2, 0.33), -11, -10.8, r.choice((0xa89a80, 0x8a4038, 0x46617c, 0xc9b26a, 0xd8d2c4, 0x5c7a58, 0x7a6a5c)), MATTE); u += w
        shelves.box(x - 0.05, x + 1.1, 0, 1.84, -11.4, -11.1, 0x8f8c85, MATTE); shelves.box(x - 0.05, x + 1.1, 0, 0.13, -11.1, -10.75, 0x9a2a2c, MATTE)
    words = Shape(); words.f += word('SURPLUS & SALVAGE', 0.3, 9, SEW / 2, 4.15, SBZ + po.CAN_D + 0.006, 0xfbfaf6, imp)
    names = ['pd_ext', 'pd_cmu', 'pd_dock', 'pd_int', 'shelves', 'words']
    P, C, K = triangles([obs[n] for n in names[:4]] + [add('shelves', shelves), add('words', words)])
    # The posts on the walk stand in the far shapes too: not in the picture. Nor is the canopy's inside, behind its red face.
    keep = ~((K == 0) & (P[:, :, 2].min(1) > SBZ + 2.5) & (P[:, :, 1].min(1) < 1.2))
    keep &= ~((K == 0) & (P[:, :, 1].min(1) >= po.CAN_Y0 - 0.02) & (P[:, :, 1].max(1) < po.CAN_Y1 + 0.02) & (P[:, :, 2].max(1) < SBZ + po.CAN_D - 0.12) & (P[:, :, 2].min(1) > SBZ - 0.1))
    P, C, K = P[keep], C[keep], K[keep]
    for reg in ('front', 'wall', 'back', 'west', 'east', 'unit'):
        g = cast(*triangles([obs['pd_glass']]), reg, ss)[3] >= 0 if reg == 'front' else None
        put(sheet, reg, finish(reg, *cast(P, C, K, reg, ss), names, g), ss)
    # The road sign and the corral's sign, with their words.
    sw = Shape(); sw.f += word('SURPLUS & SALVAGE', 0.36, 4.6, 0, 6.74, 0.33, 0xfaf7ee, imp)
    sw.f += word('NEW STUFF EVERY DAY', 0.42, 4.4, 0, 5.36, 0.27, 0x1d1d1f, imp) + word("PRICES YOU WON'T REGRET", 0.38, 4.5, 0, 4.73, 0.27, 0x1d1d1f, imp)
    put(sheet, 'sign', cast(*triangles([obs['pd_sign'], add('sw', sw)]), 'sign', ss)[0], ss)
    cw = Shape(); cw.f += word('CARTS', 0.2, 0.7, 0, 1.97, -2.935, RED, imp) + word('GO HERE', 0.17, 0.7, 0, 1.7, -2.935, RED, imp)
    put(sheet, 'cart', cast(*triangles([obs['pd_corral'], add('cw', cw)]), 'cart', ss)[0], ss)
    x, y, w, h, *_ = REG['flag']
    V, U = np.mgrid[0:h * ss, 0:w * ss]; U = U / (w * ss); V = V / (h * ss)
    f = np.where((np.floor(V * 13) % 2 == 0)[..., None], np.array(lin(0xb3243a)), np.array(lin(0xf4f2ee)))
    c = (U < 0.4) & (V < 7 / 13); f[c] = lin(0x2b3268); f[c & ((U * 27 % 1 - 0.5) ** 2 + (V * 17 % 1 - 0.5) ** 2 < 0.07)] = lin(0xf4f2ee)
    put(sheet, 'flag', f, ss)
    sheet[SWATCH[1] - 12:, SWATCH[0] - 12:] = 1.0
    s = np.clip(sheet, 0, 1); s = np.where(s <= 0.0031308, s * 12.92, 1.055 * s ** (1 / 2.4) - 0.055)
    im = bpy.data.images.new('pardons_out_lo', N, N, alpha=False)
    px = np.ones((N, N, 4), 'f'); px[..., :3] = s[::-1]; im.pixels.foreach_set(px.ravel()); im.update()
    im.filepath_raw = path; im.file_format = 'WEBP'; im.save(quality=95)
    for ob in tmp: bpy.data.objects.remove(ob)


def objects(font, coll):
    """The near props and the far shapes as objects, and how many triangles each has."""
    lamp, lens = lot_lamp(); near = dict(pd_sign=road_sign(font), pd_corral=corral(), pd_lamp=lamp, pd_lens=lens)
    far = dict(pd_far=far_store(), **far_props())
    obs = {n: s.to_object(n, coll, None if n == 'pd_lens' else shader_of([s], reach=1.2)) for n, s in near.items()}
    obs.update({n: s.to_object(n, coll) for n, s in far.items()})
    return obs, {n: s.tris() for n, s in (*near.items(), *far.items())}
