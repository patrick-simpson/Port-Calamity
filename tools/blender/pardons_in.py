# Pardon's from the inside: the shelving and the furniture, near and far. Called by buildings.py `-- --stock`.
#
#   pk_gond, pk_gondp   a section of shelving (1.22 m along z), and the one with pegs for the hardware
#   pk_end, pk_low      the end of a run, facing +z; a section of fabric table
#   pk_sofa, pk_recl, pk_matt, pk_dress, pk_table   the furniture, its front to +z
#   <name>_f            the same from across the store: all of it that still shows, in a tenth of the triangles
#
# Everything indoors is drawn without lights, so the light is painted in: each corner looks up at a white ceiling full of
# troffers, darker walls and a floor that gives some of it back, past whatever stands in the way (light_of). What is finer
# than a finger (weave, grain, peg holes, slots, quilting, scuffs) is drawn by the game in the store's own metres, by the
# finish in the colour's ALPHA, in sixteenths. Keep this list the same as the one in src/world/pardonsFinish.ts.
# CLOTH, HIDE and the two woods take the tint the game gives each piece; the rest never does.
PLAIN, ENAMEL, PEG, SLOT, KICK, STEEL, CLOTH = range(7)
HIDE, WOOD_X, WOOD_Y, QUILT, BORDER, TICK = range(8, 14)          # (7 is the store's roof in Shape.to_object, left unshaded)

import random
from math import sin, cos, pi, sqrt, exp
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from pardons_out import Shape

GL = 1.22                                  # one section
HZ = GL / 2
RED, WHITE, DECK, RAIL, POST = 0xb32029, 0xe9e8e2, 0xe2e1db, 0xf0efe9, 0xc6c7c5
ZINC, DARK = 0xb4b7b9, 0x2a2724
OAK = 0xa8855f


# ── Shelving ─────────────────────────────────────────────────────────────────

def run(s, segs, side, z0, z1, swap=False):
    """Bent steel along z. segs: (hex, code, out, y, out2, y2, n, n2), with n a normal (out, up); side: which way is out."""
    for hex_, code, u, v, u2, v2, a, b in segs:
        pt = (lambda p, q, z: (z, q, p)) if swap else (lambda p, q, z: (side * p, q, z))
        nv = (lambda n: (0, n[1], n[0])) if swap else (lambda n: (side * n[0], n[1], 0))
        s.face([pt(u, v, z0), pt(u2, v2, z0), pt(u2, v2, z1), pt(u, v, z1)], hex_, code, nv((a[0] + b[0], a[1] + b[1])), [nv(a), nv(b), nv(b), nv(a)])


def shelf(y, back, far=False, floor=False):
    """A shelf with its price rail, 0.605 out; the goods' fronts stand at 0.575."""
    U, O, D = (0, 1), (1, 0), (0, -1)
    top = [(DECK, ENAMEL, back, y, 0.581, y, U, U)]
    if far: return top + [(RAIL, ENAMEL, 0.581, y + 0.012, 0.605, y + 0.012, U, U), (RAIL, ENAMEL, 0.605, y + 0.012, 0.605, y - 0.06, O, O)]
    c = (0.7, 0.7)
    out = top + [(RAIL, ENAMEL, 0.581, y, 0.584, y + 0.012, (-1, 0.4), (-0.5, 0.9)), (RAIL, ENAMEL, 0.584, y + 0.012, 0.597, y + 0.012, U, c),
                 (RAIL, ENAMEL, 0.597, y + 0.012, 0.605, y + 0.005, c, O), (RAIL, ENAMEL, 0.605, y + 0.005, 0.605, y - 0.053, O, O),
                 (RAIL, ENAMEL, 0.605, y - 0.053, 0.597, y - 0.061, O, (0.5, -0.9))]
    if not floor: out += [(DECK, ENAMEL, 0.597, y - 0.061, 0.565, y - 0.03, (-0.4, -0.9), D), (DECK, ENAMEL, 0.565, y - 0.03, back, y - 0.03, D, D)]
    return out


def top_shelf(y, far=False):
    U, O, D = (0, 1), (1, 0), (0, -1)
    if far: return [(DECK, ENAMEL, 0, y, 0.45, y, U, U), (RAIL, ENAMEL, 0.45, y, 0.45, y - 0.022, O, O), (DECK, ENAMEL, 0.45, y - 0.022, 0, y - 0.022, D, D)]
    return [(DECK, ENAMEL, 0, y, 0.443, y, U, U), (RAIL, ENAMEL, 0.443, y, 0.45, y - 0.006, U, O), (RAIL, ENAMEL, 0.45, y - 0.006, 0.45, y - 0.022, O, O),
            (DECK, ENAMEL, 0.45, y - 0.022, 0, y - 0.022, D, D)]


def bracket(s, x0, x1, y, z, n, deep=0.075, swap=False):
    """The tapered plate a shelf hangs on, seen from the bay it stands in."""
    p = [(x0, y - 0.03), (x1, y - 0.03), (x1, y - 0.044), (x0, y - 0.03 - deep)]
    s.face([(z, b, a) if swap else (a, b, z) for a, b in p], DECK, ENAMEL, (n, 0, 0) if swap else (0, 0, n))


def hook(s, sx, y, z):
    """A peg hook: a wire three-sided, its end turned up."""
    r = 0.0036
    ring = [(0, r), (-0.87 * r, -0.5 * r), (0.87 * r, -0.5 * r)]                    # (z, y)
    a, b, t = 0.03, 0.292, 0.318
    for (z0, y0), (z1, y1) in zip(ring, ring[1:] + ring[:1]):
        s.face([(sx * a, y + y0, z + z0), (sx * b, y + y0, z + z0), (sx * b, y + y1, z + z1), (sx * a, y + y1, z + z1)], ZINC, STEEL, (0, y0 + y1, z0 + z1),
               [(0, y0, z0), (0, y0, z0), (0, y1, z1), (0, y1, z1)])
    for zz, nz in ((-0.8 * r, -1), (0.8 * r, 1)):
        s.face([(sx * (b - 0.004), y - r, z + zz), (sx * (t + 0.006), y + 0.02, z + zz), (sx * t, y + 0.024, z + zz), (sx * (b - 0.004), y + r, z + zz)], ZINC, STEEL, (0, 0, nz))
    s.face([(sx * b, y - r, z - r), (sx * b, y - r, z + r), (sx * (t + 0.006), y + 0.021, z + r), (sx * (t + 0.006), y + 0.021, z - r)], ZINC, STEEL, (sx, -0.6, 0))


def gond(pegs, far=False):
    s = Shape(); H = 2.13 if pegs else 1.83; levels = (0.55,) if pegs else (0.55, 0.95, 1.35)
    for sx in (-1, 1):
        s.face([(sx * 0.03, 0.15, -HZ), (sx * 0.03, 0.15, HZ), (sx * 0.03, H - 0.02, HZ), (sx * 0.03, H - 0.02, -HZ)], WHITE, PEG, (sx, 0, 0))
        for y in levels: run(s, shelf(y, 0.03, far), sx, -HZ, HZ)
        run(s, shelf(0.15, 0.03, far, True), sx, -HZ, HZ)
        s.face([(sx * 0.587, 0, -HZ), (sx * 0.587, 0, HZ), (sx * 0.587, 0.1, HZ), (sx * 0.587, 0.1, -HZ)], RED, KICK, (sx, 0, 0))
        run(s, top_shelf(H, far), sx, -HZ, HZ)
        for sz in (-1, 1):
            z0, z1 = sorted((sz * HZ, sz * (HZ - 0.016)))
            s.face([(sx * 0.046, 0.15, z0), (sx * 0.046, 0.15, z1), (sx * 0.046, H - 0.022, z1), (sx * 0.046, H - 0.022, z0)], POST, SLOT, (sx, 0, 0))
            if far: continue
            zi = sz * (HZ - 0.016)
            s.face([(sx * 0.03, 0.15, zi), (sx * 0.046, 0.15, zi), (sx * 0.046, H - 0.022, zi), (sx * 0.03, H - 0.022, zi)], POST, PLAIN, (0, 0, -sz))
            for y in levels: bracket(s, sx * 0.046, sx * 0.44, y, sz * (HZ - 0.009), -sz)
            bracket(s, sx * 0.046, sx * 0.36, H + 0.008, sz * (HZ - 0.009), -sz)
        if pegs and not far:
            for y in (1.0, 1.32, 1.64, 1.96):
                for i in range(5): hook(s, sx, y, -HZ + 0.16 + i * 0.225)
    return s


def end(far=False):
    """The end of a run. (Its shelves run along x: the same bent steel, turned.)"""
    s = Shape(); X = 0.585; H = 1.83
    lift = lambda segs: [(h, c, u - 0.35, v, u2 - 0.35, v2, a, b) for h, c, u, v, u2, v2, a, b in segs]          # its rail at z 0.255
    for y in (0.55, 0.95, 1.35): run(s, lift(shelf(y, 0.13, far)), 1, -X, X, True)
    run(s, lift(shelf(0.15, 0.13, far, True)), 1, -X, X, True)
    s.face([(-X, 0, 0.237), (X, 0, 0.237), (X, 0.1, 0.237), (-X, 0.1, 0.237)], RED, KICK, (0, 0, 1))
    s.face([(-X, 0.15, -0.22), (X, 0.15, -0.22), (X, H, -0.22), (-X, H, -0.22)], WHITE, PEG, (0, 0, 1))
    s.face([(-0.6, 0, -0.248), (0.6, 0, -0.248), (0.6, H, -0.248), (-0.6, H, -0.248)], WHITE, PLAIN, (0, 0, -1))
    if far:
        for sx in (-1, 1):
            s.face([(sx * 0.6, 0, -0.248), (sx * 0.6, 0, -0.2), (sx * 0.6, H + 0.012, -0.2), (sx * 0.6, H + 0.012, -0.248)], POST, PLAIN, (sx, 0, 0))
            s.face([(sx * 0.6, 0, -0.2), (sx * 0.57, 0, -0.2), (sx * 0.57, H + 0.012, -0.2), (sx * 0.6, H + 0.012, -0.2)], POST, SLOT, (0, 0, 1))
            s.face([(sx * X, 0, -0.2), (sx * X, 0, 0.237), (sx * X, 0.15, 0.255), (sx * X, 0.15, -0.2)], RED, KICK, (sx, 0, 0))
        s.face([(-0.6, H, -0.248), (0.6, H, -0.248), (0.6, H, -0.2), (-0.6, H, -0.2)], POST, PLAIN, (0, 1, 0))
        return s
    s.box(-0.57, 0.57, H - 0.03, H, -0.248, -0.205, POST, PLAIN, skip='lr', r=0.004)
    for sx in (-1, 1):
        a, b = sorted((sx * 0.57, sx * 0.6))
        s.box(a, b, 0, H + 0.012, -0.248, -0.2, POST, SLOT, skip='bk', r=0.004)
        for y in (0.55, 0.95, 1.35):
            for x, n in ((0.578, -sx), (0.583, sx)): bracket(s, -0.2, 0.17, y, sx * x, n, swap=True)
            # The turned-down side of the shelf.
            s.face([(sx * X, y, -0.2), (sx * X, y, 0.231), (sx * X, y - 0.03, 0.231), (sx * X, y - 0.03, -0.2)], DECK, ENAMEL, (sx, 0, 0))
        for y in (0.15, 0.55, 0.95, 1.35):          # the rail's own end
            s.face([(sx * X, y + 0.012, 0.234), (sx * X, y + 0.012, 0.247), (sx * X, y + 0.005, 0.255), (sx * X, y - 0.053, 0.255), (sx * X, y - 0.061, 0.247), (sx * X, y - 0.03, 0.215)], RAIL, PLAIN, (sx, 0, 0))
        s.face([(sx * X, 0.1, -0.2), (sx * X, 0.1, 0.24), (sx * X, 0.15, 0.24), (sx * X, 0.15, -0.2)], RAIL, PLAIN, (sx, 0, 0))
        s.face([(sx * (X - 0.012), 0, -0.2), (sx * (X - 0.012), 0, 0.237), (sx * (X - 0.012), 0.1, 0.237), (sx * (X - 0.012), 0.1, -0.2)], RED, KICK, (sx, 0, 0))
    return s


def low(far=False):
    """A section of fabric table: the bolts stand on it at 0.75, up against a board to 1.10."""
    s = Shape(); U, O, D = (0, 1), (1, 0), (0, -1)
    apron = [(DECK, ENAMEL, 0.013, 0.75, 0.603, 0.75, U, U)]
    if far: apron += [(RED, KICK, 0.603, 0.764, 0.616, 0.764, U, U), (RED, KICK, 0.616, 0.764, 0.616, 0.6, O, O)]
    else:
        c = (0.7, 0.7)
        apron += [(RED, KICK, 0.603, 0.75, 0.604, 0.762, (-1, 0), (-0.6, 0.8)), (RED, KICK, 0.604, 0.762, 0.61, 0.764, (-0.3, 1), c), (RED, KICK, 0.61, 0.764, 0.617, 0.756, c, O),
                  (RED, KICK, 0.617, 0.756, 0.617, 0.61, O, O), (RED, KICK, 0.617, 0.61, 0.609, 0.6, O, D), (RED, KICK, 0.609, 0.6, 0.6, 0.6, D, D),
                  (DARK, PLAIN, 0.6, 0.71, 0.0, 0.71, D, D)]
    for sx in (-1, 1):
        run(s, apron, sx, -HZ, HZ)
        s.face([(sx * 0.013, 0.75, -HZ), (sx * 0.013, 0.75, HZ), (sx * 0.013, 1.095, HZ), (sx * 0.013, 1.095, -HZ)], WHITE, PEG, (sx, 0, 0))
        s.face([(0, 1.1, -HZ), (0, 1.1, HZ), (sx * 0.013, 1.095, HZ), (sx * 0.013, 1.095, -HZ)], POST, PLAIN, (0, 1, 0))
        # A low rack for the remnants, on the legs.
        run(s, [(0xa9aaa8, ENAMEL, 0.0, 0.14, 0.53, 0.14, U, U), (POST, PLAIN, 0.53, 0.14, 0.53, 0.112, O, O)], sx, -HZ, HZ)
        for sz in (-1, 1):
            s.face([(0, 0.6, sz * HZ), (sx * 0.612, 0.6, sz * HZ), (sx * 0.6165, 0.61, sz * HZ), (sx * 0.6165, 0.756, sz * HZ), (sx * 0.61, 0.764, sz * HZ), (0, 0.764, sz * HZ)], RED, KICK, (0, 0, sz))
            if far: s.box(*sorted((sx * 0.535, sx * 0.575)), 0, 0.71, *sorted((sz * 0.53, sz * 0.57)), ZINC, STEEL, skip='tb' + ('l' if sx > 0 else 'r'))
            else:
                s.tube(sx * 0.555, sz * 0.545, 0.021, 0.02, 0.71, ZINC, STEEL, 6, top=False)
                s.tube(sx * 0.555, sz * 0.545, 0.03, 0.0, 0.02, DARK, PLAIN, 6, r1=0.026)
    return s


# ── Upholstery ───────────────────────────────────────────────────────────────

def soft(s, c, h, r, hex_, code, n=(2, 1, 2), crown=(0, 0, 0), skip='', warp=None, arcs=(1, 1, 1)):
    """
    A cushion: a box (middle c, half sizes h) with its edges rounded to r, its faces swelling by `crown`, and then bent by
    warp(x, y, z). n: how many times each way it is cut between the rounded edges; arcs: 2 the ways its corners show. One skin, shaded smooth all over.
    Returns seam(face), the edge round a face as places with their normals, for a cord to be sewn along.
    """
    def cuts(H, k, a):
        rim = [H - r + r * q for q in ((1.0,) if a == 1 else (0.45, 1.0))]
        return [-q for q in reversed(rim)] + [(H - r) * (2 * i / k - 1) for i in range(k + 1)] + rim
    st = [cuts(h[a], n[a], arcs[a]) for a in range(3)]
    P, at = [], {}

    def place(p):
        k = tuple(round(q, 5) for q in p)
        if k in at: return at[k]
        i = [max(-(h[a] - r), min(h[a] - r, p[a])) for a in range(3)]
        d = [p[a] - i[a] for a in range(3)]; L = sqrt(sum(q * q for q in d)) or 1
        o = [i[a] + d[a] / L * r for a in range(3)]
        g = [max(0.0, 1 - (o[a] / h[a]) ** 2) for a in range(3)]
        for a in range(3):
            if crown[a]: o[a] += (o[a] / h[a]) * crown[a] * (g[(a + 1) % 3] * g[(a + 2) % 3]) ** 0.8
        q = [o[a] + c[a] for a in range(3)]
        if warp: q = warp(*q)
        at[k] = len(P); P.append(Vector(q)); return at[k]
    F = []
    for ax in range(3):
        u, v = (ax + 1) % 3, (ax + 2) % 3
        for sg in (-1, 1):
            for i in range(len(st[u]) - 1):
                for j in range(len(st[v]) - 1):
                    q = []
                    for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                        p = [0, 0, 0]; p[ax] = sg * h[ax]; p[u] = st[u][a]; p[v] = st[v][b]; q.append(place(p))
                    F.append((q if sg > 0 else q[::-1], 'lbkrtf'[ax + (3 if sg > 0 else 0)]))
    N = [Vector() for _ in P]
    for q, _ in F:
        m = (P[q[2]] - P[q[0]]).cross(P[q[3]] - P[q[1]])
        for i in q: N[i] += m
    N = [m.normalized() for m in N]
    for q, k in F:
        if k in skip: continue
        s.face([P[i] for i in q], hex_, code, sum((N[i] for i in q), Vector()), [N[i] for i in q])

    def seam(face):
        ax, sg = 'lbkrtf'.index(face) % 3, 1 if face in 'rtf' else -1
        u, v = (ax + 1) % 3, (ax + 2) % 3; A, B = len(st[u]) - 1, len(st[v]) - 1
        ring = [(a, 0) for a in range(A)] + [(A, b) for b in range(B)] + [(a, B) for a in range(A, 0, -1)] + [(0, b) for b in range(B, 0, -1)]
        out = []
        for a, b in ring:
            p = [0, 0, 0]; p[ax] = sg * h[ax]; p[u] = st[u][a]; p[v] = st[v][b]; i = place(p); out.append((P[i], N[i]))
        return out
    return seam


def cord(s, ring, r, hex_, code, keep=None):
    """A welt sewn along a seam: the round of it that shows, two faces wide. keep(place): leave out what nobody sees."""
    m = len(ring); rows = []
    for i, (p, n) in enumerate(ring):
        t = (ring[(i + 1) % m][0] - ring[i - 1][0]).normalized(); b = n.cross(t).normalized()
        rows.append([(p - n * r * 0.4 - b * r, (n * 0.2 - b).normalized()), (p + n * r * 0.8, n), (p - n * r * 0.4 + b * r, (n * 0.2 + b).normalized())])
    for i in range(m):
        a, b = rows[i], rows[(i + 1) % m]
        if keep and not (keep(ring[i][0]) and keep(ring[(i + 1) % m][0])): continue
        for k in (0, 1):
            q = (a[k], b[k], b[k + 1], a[k + 1])
            s.face([x[0] for x in q], hex_, code, sum((x[1] for x in q), Vector()), [x[1] for x in q])


def leg(s, x, z, y0, y1, w0, w1, hex_, code, lean=(0, 0), n=4):
    """A square tapered leg, with its corners taken off if n is 8: w0 at the foot, w1 at the top; lean: how far its foot stands out."""
    ring = [(1, 0.7), (0.7, 1), (-0.7, 1), (-1, 0.7), (-1, -0.7), (-0.7, -1), (0.7, -1), (1, -0.7)] if n == 8 else [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    m = len(ring)
    for i in range(m):
        (a, b), (c, d) = ring[i], ring[(i + 1) % m]
        q = [(x + lean[0] + a * w0 / 2, y0, z + lean[1] + b * w0 / 2), (x + lean[0] + c * w0 / 2, y0, z + lean[1] + d * w0 / 2), (x + c * w1 / 2, y1, z + d * w1 / 2), (x + a * w1 / 2, y1, z + b * w1 / 2)]
        s.face(q, hex_, code, (a + c, 0, b + d), None if n == 4 else [(a, 0, b), (c, 0, d), (c, 0, d), (a, 0, b)])


CLOTHC, HIDEC = 0xd6d3cd, 0xd2cdc6


def sofa(far=False):
    s = Shape()
    if far:
        for sx in (-1, 1):
            s.box(*sorted((sx * 0.865, sx * 1.048)), 0.09, 0.65, -0.44, 0.45, CLOTHC, CLOTH, skip='bk', r=0.03)
            for z in (-0.38, 0.38): s.box(sx * 0.95 - 0.03, sx * 0.95 + 0.03, 0, 0.1, z - 0.03, z + 0.03, 0x3a2a1f, PLAIN, skip='tb')
        s.box(-0.87, 0.87, 0.09, 0.31, -0.4, 0.44, CLOTHC, CLOTH, skip='lrtbk')
        s.box(-1.03, 1.03, 0.2, 0.875, -0.45, -0.27, CLOTHC, CLOTH, skip='b', r=0.035)
        for i in (-1, 0, 1):
            s.box(i * 0.58 - 0.286, i * 0.58 + 0.286, 0.3, 0.46, -0.2, 0.455, CLOTHC, CLOTH, skip='bk', r=0.035)
            s.box(i * 0.58 - 0.283, i * 0.58 + 0.283, 0.45, 0.85, -0.25, -0.06, CLOTHC, CLOTH, skip='bk', r=0.045)
        return s
    r = random.Random(7)
    for sx in (-1, 1):
        for z in (-0.37, 0.37): leg(s, sx * 0.94, z, 0, 0.1, 0.036, 0.058, 0x4a3324, PLAIN, (sx * 0.012, 0.012 if z > 0 else -0.012), 8)
    soft(s, (0, 0.2, 0.0), (1.035, 0.115, 0.435), 0.022, CLOTHC, CLOTH, (3, 1, 1), skip='bk')
    soft(s, (0, 0.535, -0.36), (1.03, 0.34, 0.092), 0.05, CLOTHC, CLOTH, (2, 1, 1), skip='b')
    for sx in (-1, 1):
        # The arm: padded over the top, and fuller to the front.
        at = soft(s, (sx * 0.955, 0.37, 0.0), (0.09, 0.28, 0.445), 0.042, CLOTHC, CLOTH, (1, 2, 3), (0.006, 0.012, 0.01), skip='bk')
        cord(s, at('f'), 0.0065, CLOTHC, CLOTH, lambda p: p.y > 0.1)
    for i in (-1, 0, 1):
        x0, dip = i * 0.58, r.uniform(0.004, 0.011)

        def sat(x, y, z, x0=x0, dip=dip):       # where people have sat: lower at the back of the middle, the front pushed out
            u, w = (x - x0) / 0.29, (z + 0.05) / 0.3
            return (x, y - (dip * exp(-(u * u * 2 + w * w * 3)) if y > 0.42 else 0), z + (0.008 * (1 - u * u) if z > 0.4 else 0))
        at = soft(s, (x0, 0.379, 0.122), (0.287, 0.077, 0.326), 0.04, CLOTHC, CLOTH, (2, 1, 2), (0, 0.011, 0.004), skip='bk', warp=sat, arcs=(2, 1, 2))
        for f in 'tb': cord(s, at(f), 0.0065, CLOTHC, CLOTH, (lambda p: p.z > -0.12) if f == 't' else (lambda p: p.z > 0.4))
        tilt = r.uniform(-0.012, 0.012)

        def lean(x, y, z, x0=x0, tilt=tilt, i=i):
            w = (y - 0.45) / 0.4
            return (x + tilt * w, y + 0.006 * sin((x - x0) * 9 + i), z - 0.055 * w + (0.012 * (1 - w) if z > -0.15 else 0))
        at = soft(s, (x0, 0.652, -0.165), (0.284, 0.2, 0.075), 0.06, CLOTHC, CLOTH, (2, 2, 1), (0.004, 0.014, 0.036), skip='bk', warp=lean, arcs=(2, 2, 1))
        cord(s, at('f'), 0.0065, CLOTHC, CLOTH, lambda p: p.y > 0.5)
    return s


def recliner(far=False):
    s = Shape(); C, K = HIDEC, HIDE
    if far:
        s.box(-0.4, 0.4, 0, 0.06, -0.38, 0.38, DARK, PLAIN, skip='tb')
        for sx in (-1, 1): s.box(*sorted((sx * 0.265, sx * 0.448)), 0.05, 0.68, -0.4, 0.42, C, K, skip='b', r=0.05)
        s.box(-0.27, 0.27, 0.05, 0.32, 0.2, 0.41, C, K, skip='lrbkt')
        s.box(-0.27, 0.27, 0.31, 0.5, -0.25, 0.42, C, K, skip='lrbk', r=0.05)
        lean = lambda y: -0.22 * (y - 0.5)
        ys, zf = [0.46, 0.7, 0.88, 1.03, 1.045], [-0.05, -0.1, -0.13, -0.19, -0.27]
        ns = [(0, 0.2, 1), (0, 0.2, 1), (0, 0.25, 1), (0, 0.6, 0.8), (0, 1, 0)]
        for a in range(4):
            s.face([(-0.29, ys[a], zf[a]), (0.29, ys[a], zf[a]), (0.29, ys[a + 1], zf[a + 1]), (-0.29, ys[a + 1], zf[a + 1])], C, K, (0, 0.3, 1), [ns[a], ns[a], ns[a + 1], ns[a + 1]])
            for sx in (-1, 1): s.face([(sx * 0.29, ys[a], zf[a]), (sx * 0.29, ys[a], -0.3 + lean(ys[a])), (sx * 0.29, ys[a + 1], -0.3 + lean(ys[a + 1])), (sx * 0.29, ys[a + 1], zf[a + 1])], C, K, (sx, 0, 0))
        s.face([(-0.29, 1.045, -0.27), (0.29, 1.045, -0.27), (0.29, 1.03, -0.42), (-0.29, 1.03, -0.42)], C, K, (0, 1, -0.2))
        s.face([(-0.29, 0.06, -0.33), (0.29, 0.06, -0.33), (0.29, 1.03, -0.42), (-0.29, 1.03, -0.42)], C, K, (0, 0, -1))
        return s
    s.box(-0.39, 0.39, 0, 0.07, -0.37, 0.36, DARK, PLAIN, skip='tb')
    s.box(-0.28, 0.28, 0.07, 0.43, -0.3, 0.31, 0x4a433d, PLAIN, skip='lrkb')          # what shows down the gaps
    s.box(-0.28, 0.28, 0.05, 0.4, -0.375, -0.3, C, K, skip='lrfb')
    tip = lambda x, y, z: (x, y, z - 0.23 * (y - 0.5))
    soft(s, (0, 0.62, -0.262), (0.292, 0.4, 0.05), 0.045, C, K, (2, 3, 1), skip='b', warp=tip)
    for sx in (-1, 1):
        soft(s, (sx * 0.352, 0.312, 0.0), (0.082, 0.272, 0.405), 0.03, C, K, (1, 2, 2), skip='b')

        def pad(x, y, z):                       # full at the front, worn thinner to the back
            w = (z + 0.38) / 0.8
            return (x, y - 0.018 * (1 - w) ** 2 - 0.02 * max(0.0, w - 0.8) / 0.2, z)
        at = soft(s, (sx * 0.353, 0.605, 0.022), (0.095, 0.062, 0.4), 0.055, C, K, (1, 1, 4), (0, 0.016, 0.01), warp=pad)
        cord(s, at('b'), 0.006, C, K, lambda p: p.z > -0.3)
    s.box(0.435, 0.449, 0.36, 0.385, 0.05, 0.2, 0x3b3a38, PLAIN, skip='l', r=0.006)          # the lever

    def seat(x, y, z):
        u, w = x / 0.27, (z - 0.02) / 0.34
        return (x, y - (0.014 * exp(-(u * u * 1.5 + w * w * 3)) if y > 0.44 else 0) - 0.02 * max(0.0, w - 0.55), z)
    soft(s, (0, 0.405, 0.075), (0.27, 0.082, 0.335), 0.065, C, K, (3, 1, 3), (0, 0.022, 0.012), skip='bk', warp=seat)
    soft(s, (0, 0.195, 0.345), (0.262, 0.128, 0.055), 0.04, C, K, (3, 2, 1), (0, 0, 0.016), skip='tk')
    # Three fat rolls up the back, a tuck between each.
    for y, hy, z, sw in ((0.585, 0.118, -0.115, 0.05), (0.79, 0.112, -0.135, 0.04), (0.955, 0.092, -0.14, 0.046)):
        def roll(x, yy, zz, y=y): return tip(x, yy - 0.012 * (x / 0.28) ** 2 + 0.004 * sin(x * 21 + y * 40), zz)
        soft(s, (0, y, z), (0.282, hy, 0.085), 0.07, C, K, (4, 1, 1), (0.004, 0.01, sw), skip='' if y > 0.9 else 'k', warp=roll)
    return s


def mattress(far=False):
    s = Shape(); W, TAPE, BASE = 0xeeebe4, 0x9fa9b5, 0x98968f
    if far:
        s.box(-0.74, 0.74, 0, 0.1, -0.99, 0.99, 0x16171a, PLAIN, skip='tb')
        s.box(-0.765, 0.765, 0.1, 0.345, -1.015, 1.015, BASE, TICK, skip='tb')
        s.box(-0.758, 0.758, 0.345, 0.55, -1.008, 1.008, W, BORDER, skip='tb')
        s.box(-0.755, 0.755, 0.55, 0.64, -1.005, 1.005, W, QUILT, skip='b', r=0.03)
        s.face([(0.5, 0.25, 1.02), (0.72, 0.25, 1.02), (0.72, 0.5, 1.02), (0.5, 0.5, 1.02)], 0xe9e7e0, PLAIN, (0, 0, 1))
        s.face([(0.5, 0.5, 1.02), (0.72, 0.5, 1.02), (0.72, 0.575, 1.02), (0.5, 0.575, 1.02)], RED, PLAIN, (0, 0, 1))
        return s
    for sx in (-1, 1):
        for z in (-0.9, 0, 0.9): s.tube(sx * 0.68, z, 0.02, 0, 0.1, 0x222326, PLAIN, 6, r1=0.022, top=False)
        a, b = sorted((sx * 0.72, sx * 0.745)); s.box(a, b, 0.07, 0.1, -0.98, 0.98, 0x2c2d30, STEEL, skip='t')
    for sz in (-1, 1):
        a, b = sorted((sz * 0.965, sz * 0.99)); s.box(-0.72, 0.72, 0.07, 0.1, a, b, 0x2c2d30, STEEL, skip='tlr')
    at = soft(s, (0, 0.22, 0), (0.766, 0.125, 1.016), 0.022, BASE, TICK, (2, 1, 3), skip='t')
    cord(s, at('t'), 0.007, TAPE, TICK)
    at = soft(s, (0, 0.45, 0), (0.76, 0.108, 1.01), 0.03, W, BORDER, (2, 1, 3), (0.008, 0, 0.008), skip='tb')
    for f in 'tb': cord(s, at(f), 0.009, TAPE, TICK)
    at = soft(s, (0, 0.586, 0), (0.757, 0.052, 1.007), 0.036, W, QUILT, (3, 1, 4), (0, 0.003, 0), skip='b')
    cord(s, at('t'), 0.007, 0xd9d5cb, TICK)
    # The ticket, hung over the foot of it.
    s.face([(0.5, 0.25, 1.034), (0.72, 0.25, 1.032), (0.72, 0.505, 1.0285), (0.5, 0.505, 1.0295)], 0xf1efe8, PLAIN, (0, 0, 1))
    s.face([(0.5, 0.505, 1.0295), (0.72, 0.505, 1.0285), (0.72, 0.575, 1.027), (0.5, 0.575, 1.029)], RED, PLAIN, (0, 0, 1))
    for y, x in ((0.45, 0.69), (0.41, 0.66), (0.37, 0.67), (0.31, 0.6)): s.face([(0.525, y, 1.036), (x, y, 1.036), (x, y + 0.014, 1.036), (0.525, y + 0.014, 1.036)], 0x55534f, PLAIN, (0, 0, 1))
    return s


def dresser(far=False):
    s = Shape(); W = OAK
    rows = [(0.123, 0.355), (0.363, 0.595), (0.603, 0.835)]
    if far:
        s.box(-0.75, 0.75, 0.05, 0.85, -0.25, 0.245, W, WOOD_Y, skip='bft')
        s.box(-0.77, 0.77, 0.85, 0.88, -0.27, 0.27, W, WOOD_X)
        s.face([(-0.75, 0.05, 0.245), (0.75, 0.05, 0.245), (0.75, 0.85, 0.245), (-0.75, 0.85, 0.245)], 0x3a2618, PLAIN, (0, 0, 1))
        for x0 in (-0.735, 0.006):
            for y0, y1 in rows:
                s.face([(x0, y0, 0.262), (x0 + 0.729, y0, 0.262), (x0 + 0.729, y1, 0.262), (x0, y1, 0.262)], W, WOOD_X, (0, 0, 1))
                s.box(x0 + 0.3, x0 + 0.43, y0 + 0.113, y0 + 0.126, 0.27, 0.286, 0x9a9486, STEEL, skip='lrbk')
        s.face([(-0.75, 0.05, 0.262), (0.75, 0.05, 0.262), (0.75, 0.115, 0.262), (-0.75, 0.115, 0.262)], W, WOOD_X, (0, 0, 1))
        return s
    for sx in (-1, 1):
        a, b = sorted((sx * 0.728, sx * 0.75)); s.box(a, b, 0.05, 0.85, -0.25, 0.25, W, WOOD_Y, skip='btk', r=0.004)
        for z in (-0.2, 0.2): leg(s, sx * 0.7, z, 0, 0.06, 0.034, 0.055, 0x4a3324, PLAIN, (sx * 0.006, 0.006 if z > 0 else -0.006), 8)
    s.box(-0.728, 0.728, 0.05, 0.85, -0.25, 0.236, 0x3a2618, PLAIN, skip='tlr')
    s.box(-0.728, 0.728, 0.055, 0.115, 0.2, 0.25, W, WOOD_X, skip='lrk', r=0.004)
    s.box(-0.77, 0.77, 0.85, 0.88, -0.27, 0.27, W, WOOD_X, skip='', r=0.008)
    for x0 in (-0.722, 0.004):
        for y0, y1 in rows:
            s.box(x0, x0 + 0.718, y0, y1, 0.236, 0.262, W, WOOD_X, skip='k', r=0.006)
            cx, y = x0 + 0.359, (y0 + y1) / 2 + 0.01
            for sx in (-1, 1): s.rail([(cx + sx * 0.052, y, 0.262), (cx + sx * 0.052, y, 0.284)], 0.0045, 0x8a8578, STEEL, 4)
            s.rail([(cx - 0.07, y, 0.286), (cx + 0.07, y, 0.286)], 0.0055, 0x9a9486, STEEL, 5)
    return s


def table(far=False):
    """A table and four chairs, the chairs half pushed in."""
    s = Shape(); W = OAK; PAD = 0x4b4038; seats = [(sx * 0.35, f) for sx in (-1, 1) for f in (-1, 1)]
    if far:
        s.box(-0.75, 0.75, 0.725, 0.76, -0.45, 0.45, W, WOOD_X)
        s.box(-0.68, 0.68, 0.63, 0.725, -0.39, 0.39, W, WOOD_X, skip='tb')
        for sx in (-1, 1):
            for sz in (-1, 1): leg(s, sx * 0.67, sz * 0.37, 0, 0.7, 0.045, 0.06, W, WOOD_Y)
        for cx, f in seats:
            cz = f * 0.6
            s.box(cx - 0.2, cx + 0.2, 0.41, 0.48, cz - 0.19, cz + 0.19, PAD, TICK, skip='b')
            for n in (1, -1): s.face([(cx - 0.19, 0.6, cz + f * 0.18 + n * 0.006), (cx + 0.19, 0.6, cz + f * 0.18 + n * 0.006), (cx + 0.19, 0.95, cz + f * 0.19 + n * 0.006), (cx - 0.19, 0.95, cz + f * 0.19 + n * 0.006)], W, WOOD_X, (0, 0, n))
            for sx in (-1, 1):
                for za, zb in ((0.165, 0.2), (-0.18, -0.145)): s.box(cx + sx * 0.18 - 0.014, cx + sx * 0.18 + 0.014, 0, 0.95 if za > 0 else 0.41, *sorted((cz + f * za, cz + f * zb)), W, WOOD_Y, skip='tb' + ('l' if sx > 0 else 'r') + ('k' if za * f > 0 else 'f'))
        return s
    s.box(-0.75, 0.75, 0.727, 0.76, -0.45, 0.45, W, WOOD_X, skip='', r=0.009)
    for sz in (-1, 1):
        a, b = sorted((sz * 0.375, sz * 0.392)); s.box(-0.65, 0.65, 0.635, 0.727, a, b, W, WOOD_X, skip='tlr')
    for sx in (-1, 1):
        a, b = sorted((sx * 0.675, sx * 0.692)); s.box(a, b, 0.635, 0.727, -0.36, 0.36, W, WOOD_X, skip='tkf')
        for sz in (-1, 1): leg(s, sx * 0.668, sz * 0.368, 0, 0.727, 0.036, 0.062, W, WOOD_Y, (0, 0), 8)
    for cx, f in seats:
        cz = f * 0.6
        s.box(cx - 0.195, cx + 0.195, 0.4, 0.445, cz - 0.185, cz + 0.185, W, WOOD_X, skip='t', r=0.006)
        soft(s, (cx, 0.455, cz), (0.19, 0.022, 0.18), 0.02, PAD, TICK, (2, 1, 2), (0, 0.006, 0), skip='b')
        for sx in (-1, 1):
            x = cx + sx * 0.172
            leg(s, x, cz - f * 0.162, 0, 0.4, 0.024, 0.034, W, WOOD_Y)
            leg(s, x, cz + f * 0.162, 0, 0.42, 0.026, 0.034, W, WOOD_Y, (0, f * 0.012))
            leg(s, x, cz + f * 0.182, 0.42, 0.95, 0.034, 0.026, W, WOOD_Y, (0, -f * 0.02))
        # The back: a crest rail and two slats, each a shallow curve.
        for y0, y1 in ((0.865, 0.95), (0.74, 0.8), (0.62, 0.68)):
            xs = [-0.16, -0.055, 0.055, 0.16]; bow = [0, 0.011, 0.011, 0]
            zc = cz + f * (0.165 + 0.02 * (y0 - 0.42) / 0.53)
            for i in range(3):
                za, zb = zc + f * bow[i], zc + f * bow[i + 1]; tilt = -(zb - za) / 0.107
                for n in (1, -1):
                    s.face([(cx + xs[i], y0, za + n * 0.008), (cx + xs[i + 1], y0, zb + n * 0.008), (cx + xs[i + 1], y1, zb + n * 0.008), (cx + xs[i], y1, za + n * 0.008)], W, WOOD_X, (tilt * n, 0, n))
                s.face([(cx + xs[i], y1, za - 0.008), (cx + xs[i + 1], y1, zb - 0.008), (cx + xs[i + 1], y1, zb + 0.008), (cx + xs[i], y1, za + 0.008)], W, WOOD_X, (0, 1, 0))
    return s


# ── The light painted in ─────────────────────────────────────────────────────

def light_of(stand, reach=1.1, rays=120, least=0.0, shut=0.2, wide=9):
    """The light a corner gets, 1 on an open table top. stand: polygons in its way. least: how dark it can get. shut: what a thing close by gives back. wide: how far the floor goes."""
    V, F = [], []
    for pts in stand: F.append(list(range(len(V), len(V) + len(pts)))); V.extend(pts)
    g = len(V); V += [(-wide, 0, -wide), (wide, 0, -wide), (wide, 0, wide), (-wide, 0, wide)]; F.append([g, g + 3, g + 2, g + 1])
    tree = BVHTree.FromPolygons([Vector(p) for p in V], F)
    ga = pi * (3 - sqrt(5)); dirs = []
    for i in range(rays):
        u = (i + 0.5) / rays; r = sqrt(u); dirs.append((r * cos(ga * i), r * sin(ga * i), sqrt(1 - u)))
    sky = lambda y: 0.5 + 0.62 * y ** 0.7 if y > 0 else 0.5 + 0.14 * y      # walls and far lamps, the lamps above, the floor
    whole = sum(sky(z) for _, _, z in dirs) / rays

    def light(p, n):
        t = n.orthogonal().normalized(); b = n.cross(t); o = p + n * 0.006; got = 0.0
        for x, y, z in dirs:
            d = t * x + b * y + n * z; q = tree.ray_cast(o, d, reach)
            free = 1.0 if q[0] is None or q[0].y < 0.001 else min(1.0, q[3] / reach)
            got += sky(d.y) * free + shut * (1 - free)
        return max(least, got / rays / whole)
    return light


def objects(coll):
    """Every piece as an object, near and far, and how many triangles each has."""
    makes = {'pk_gond': lambda f: gond(False, f), 'pk_gondp': lambda f: gond(True, f), 'pk_end': end, 'pk_low': low, 'pk_sofa': sofa,
             'pk_recl': recliner, 'pk_matt': mattress, 'pk_dress': dresser, 'pk_table': table}
    obs, tris = {}, {}
    for name, make in makes.items():
        for tag, s in (('', make(False)), ('_f', make(True))):
            stand = [p[0] for p in s.f]
            # Sections stand in a row: the next one either side is in the way too.
            if name in ('pk_gond', 'pk_gondp', 'pk_low'): stand = [[(x, y, z + k * GL) for x, y, z in p] for k in (0, -1, 1) for p in stand]
            # Shelving: the dark at the back of each shelf is the game's, with the goods on it (pardonsStock.ts).
            shelves = name in ('pk_gond', 'pk_gondp', 'pk_end')
            light = light_of(stand, reach=0.16, least=0.5) if shelves else light_of(stand)
            if shelves:
                # (The backs are one sheet from floor to top: what its corners get is not what the middle of it does.)
                back = (lambda p: p.z < -0.21) if name == 'pk_end' else (lambda p: abs(p.x) < 0.04)
                obs[name + tag] = s.to_object(name + tag, coll, lambda p, n: 0.86 if back(p) and abs(n.y) < 0.1 else light(p, n))
            else: obs[name + tag] = s.to_object(name + tag, coll, light)
            tris[name + tag] = s.tris()
    return obs, tris
