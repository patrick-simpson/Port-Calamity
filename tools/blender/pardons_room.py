# Pardon's from the inside, all but the shelving and the furniture (those: pardons_in.py). Called by buildings.py.
#
#   kit()    for `-- --stock`: what stands at the checkouts and at the back, near and far (<name>_f), each at the origin
#              pk_cart, pk_cart_m, pk_cart_f   a shopping cart, nose to -x: one being pushed, one in a row of them, one across the lot
#              pk_reg pk_bags pk_candy         a till on its stand (1.12), bags on their stand (on the shelf at 0.82), a rack for sweets
#              pk_rround pk_rline              the two clothes racks; pk_rugbin the bin rugs stand in; pk_rack a bay for rolls of carpet
#   room()   for `-- --store`: pd_int, the walls, columns, front ceiling, checkouts, service desk and what hangs on the walls
#
# The light is painted in as pardons_in.py does it. What is printed (lane numbers, screens, signs, the sweets, pictures) is put
# on by src/world/pardonsFront.ts, which has these numbers again: change them in both.
# The colour's alpha is a finish. For kit(): the list in pardons_in.py, and PLASTIC. On a cart SIDE, END and FLOOR are wire mesh,
# cut out by the game. For room() a list of its own (ROOM in src/world/pardonsFinish.ts): 0 plain, then those below.

from math import sin, cos, pi
from mathutils import Vector, Matrix
from pardons_out import Shape
from pardons_in import PLAIN, SLOT, STEEL, WOOD_X, WOOD_Y, light_of
PLASTIC = 14
SIDE, END, FLOOR = 11, 12, 13
BLOCK, LAMINATE, STEELR, BELT, GLASS, RUBBER, DOOR, PAINT, WRAP, CARTON = 1, 3, 4, 5, 6, 8, 9, 10, 11, 12

SW, SD, SEW, SBZ, SCH = 82.0, 62.0, 23.0, 1.6, 4.3
LANES = [27.0 + 3.6 * k for k in range(8)]
CHROME, ZINC, RED, CHAR, INK, GREY = 0xd0cfca, 0xbab9b4, 0xa4262b, 0x56544f, 0x33312e, 0x918f8a


# ── Shapes ───────────────────────────────────────────────────────────────────

def pipe(s, pts, r, hex_, code, n=5, closed=False, cap=False):
    """A bent tube, one skin round every bend."""
    P = [Vector(p) for p in pts]; m = len(P); T = []
    for i in range(m):
        a = (P[i] - P[i - 1]).normalized() if i or closed else Vector()
        b = (P[(i + 1) % m] - P[i]).normalized() if i < m - 1 or closed else Vector()
        T.append((a + b).normalized())
    u = Vector((0, 1, 0)) if abs(T[0].y) < 0.8 else Vector((0, 0, 1)); rows = []
    for p, t in zip(P, T):
        u = (u - t * u.dot(t)).normalized(); v = t.cross(u); row = []
        for i in range(n):
            a = 2 * pi * (i + 0.5) / n; q = u * cos(a) + v * sin(a); row.append((p + q * r, q))
        rows.append(row)
    for i in range(m if closed else m - 1):
        A, B = rows[i], rows[(i + 1) % m]
        for k in range(n):
            q = (A[k], A[(k + 1) % n], B[(k + 1) % n], B[k])
            s.face([x[0] for x in q], hex_, code, sum((x[1] for x in q), Vector()), [x[1] for x in q])
    if cap:
        for R, t in ((rows[0], -T[0]), (rows[-1], T[-1])): s.face([x[0] for x in R], hex_, code, t)


def oblong(x0, x1, z0, z1, r, seg=2):
    """A rectangle on the floor with round corners: (x, z, normal x, normal z), once round."""
    out = []
    for cx, cz, a0 in ((x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180), (x1 - r, z0 + r, 270)):
        for i in range(seg + 1): a = (a0 + 90 * i / seg) * pi / 180; out.append((cx + r * cos(a), cz + r * sin(a), cos(a), sin(a)))
    return out


def prism(s, ring, y0, y1, hex_, code, top=None, inset=0.0):
    """Walls up a ring. top: (colour, finish) of a lid on it. inset: how far its upper edge is drawn in, for a rounded-over top."""
    m = len(ring)
    for i in range(m):
        a, b = ring[i], ring[(i + 1) % m]
        if abs(a[0] - b[0]) + abs(a[1] - b[1]) < 1e-6: continue
        pts = [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0] - b[2] * inset, y1, b[1] - b[3] * inset), (a[0] - a[2] * inset, y1, a[1] - a[3] * inset)]
        if inset: ns = [(a[2], 0.5, a[3]), (b[2], 0.5, b[3]), (b[2] * 0.4, 1, b[3] * 0.4), (a[2] * 0.4, 1, a[3] * 0.4)]
        else: ns = [(a[2], 0, a[3]), (b[2], 0, b[3]), (b[2], 0, b[3]), (a[2], 0, a[3])]
        s.face(pts, hex_, code, (a[2] + b[2], 0.9 if inset else 0, a[3] + b[3]), ns)
    if top: s.face([(p[0] - p[2] * inset, y1, p[1] - p[3] * inset) for p in ring], top[0], top[1], (0, 1, 0))


def placed(s, sub, at, yaw=0.0, tip=0.0):
    """Put `sub` (made facing +z round its own middle) into s: tipped back by `tip`, turned by `yaw` (degrees), moved to `at`."""
    R = Matrix.Rotation(yaw * pi / 180, 3, 'Y') @ Matrix.Rotation(-tip * pi / 180, 3, 'X'); o = Vector(at)
    for pts, ns, col, code in sub.f: s.f.append(([tuple(R @ Vector(p) + o) for p in pts], [tuple(R @ Vector(n)) for n in ns], col, code))


def slab(w, h, d, hex_, code, r=0.006, skip='k'):
    b = Shape(); b.box(-w / 2, w / 2, -h / 2, h / 2, -d / 2, d / 2, hex_, code, skip=skip, r=r); return b


def wheel(s, x, y, z, r, w, n, tyre, hub, both=True):
    ring = [(cos(2 * pi * i / n), sin(2 * pi * i / n)) for i in range(n)]
    for i in range(n):
        (a, b), (c, d) = ring[i], ring[(i + 1) % n]
        s.face([(x + a * r, y + b * r, z - w / 2), (x + c * r, y + d * r, z - w / 2), (x + c * r, y + d * r, z + w / 2), (x + a * r, y + b * r, z + w / 2)], tyre, PLASTIC,
               (a + c, b + d, 0), [(a, b, 0), (c, d, 0), (c, d, 0), (a, b, 0)])
    for k in (-1, 1):
        if not both and k * z < 0: continue
        s.face([(x + a * r, y + b * r, z + k * w / 2) for a, b in ring], tyre, PLASTIC, (0, 0, k))
        if both: s.face([(x + a * r * 0.55, y + b * r * 0.55, z + k * (w / 2 + 0.002)) for a, b in ring[::2]], hub, PLASTIC, (0, 0, k))


# ── The cart ─────────────────────────────────────────────────────────────────

def cart(level=0):
    """0.97 m long, 0.58 wide, 1.03 high. The basket floor is at 0.46; what is fetched is stood on it from x -0.3 to 0.36."""
    s = Shape()
    T = [(-0.46, 0.895, -0.222), (-0.46, 0.895, 0.222), (0.4, 0.94, 0.268), (0.4, 0.94, -0.268)]
    B = [(-0.385, 0.455, -0.18), (-0.385, 0.455, 0.18), (0.36, 0.465, 0.235), (0.36, 0.465, -0.235)]
    s.face([B[1], B[2], T[2], T[1]], CHROME, SIDE, (0, 0, 1)); s.face([B[0], B[3], T[3], T[0]], CHROME, SIDE, (0, 0, -1))
    s.face([B[0], B[1], T[1], T[0]], CHROME, END, (-1, 0, 0)); s.face(B, CHROME, FLOOR, (0, 1, 0))
    if not level: s.face([B[3], B[2], T[2], T[3]], CHROME, END, (1, 0, 0))          # (In a row of them the back is swung up out of the way.)
    if level == 2:
        for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
            p, q = T[a], T[b]
            s.face([(p[0], p[1] - 0.018, p[2]), (q[0], q[1] - 0.018, q[2]), (q[0], q[1] + 0.012, q[2]), (p[0], p[1] + 0.012, p[2])], CHROME, STEEL, (p[0] + q[0], 0, p[2] + q[2]))
        s.box(0.455, 0.49, 0.99, 1.025, -0.27, 0.27, RED, PLASTIC, skip='bkf')
        for sz in (-1, 1):
            s.face([(0.385, 0.18, sz * 0.24), (0.415, 0.18, sz * 0.24), (0.485, 1.0, sz * 0.27), (0.455, 1.0, sz * 0.27)], CHROME, STEEL, (0, 0, sz))
            s.face([(-0.36, 0.145, sz * 0.165), (0.4, 0.145, sz * 0.24), (0.4, 0.18, sz * 0.24), (-0.36, 0.18, sz * 0.165)], CHROME, STEEL, (0, 0, sz))
            s.face([(-0.37, 0.15, sz * 0.165), (-0.34, 0.15, sz * 0.165), (-0.385, 0.46, sz * 0.18), (-0.415, 0.46, sz * 0.18)], CHROME, STEEL, (0, 0, sz))
            for x, z in ((0.345, 0.238), (-0.325, 0.166)):
                s.face([(x - 0.045, 0, sz * z), (x + 0.045, 0, sz * z), (x + 0.03, 0.14, sz * z), (x - 0.03, 0.14, sz * z)], INK, PLASTIC, (0, 0, sz))
        s.face([(0.37, 0.62, -0.2), (0.37, 0.62, 0.2), (0.33, 0.89, 0.2), (0.33, 0.89, -0.2)], RED, PLASTIC, (1, 0, 0))
        return s
    n = 5 if level == 0 else 3
    if level == 0:
        # The rim, its corners bent; the frame of the floor; a stouter wire round the middle.
        mid = [tuple(a + (b - a) * 0.52 for a, b in zip(p, q)) for p, q in zip(B, T)]
        for loop, r, c, k in ((T, 0.0062, 0.06, 5), (B, 0.0048, 0.045, 3), (mid, 0.0036, 0.05, 3)):
            pts = []
            for i in range(4):
                p = Vector(loop[i]); a, b = (Vector(loop[i - 1]) - p).normalized(), (Vector(loop[(i + 1) % 4]) - p).normalized()
                pts += [p + a * c, p + (a + b) * c * 0.29, p + b * c]
            pipe(s, pts, r, CHROME, STEEL, k, True)
    else:
        pipe(s, T, 0.007, CHROME, STEEL, 3, True)
        for i in (1, 0): pipe(s, [B[i], B[3 - i]], 0.006, CHROME, STEEL, 3)
    for sz in (-1, 1):
        # One tube: down from the handle, round over the back wheel, along, and up to the nose.
        way = [(0.475, 1.006, 0.268), (0.44, 0.93, 0.275), (0.408, 0.52, 0.252), (0.4, 0.235, 0.24), (0.372, 0.172, 0.236), (-0.32, 0.162, 0.166), (-0.375, 0.2, 0.166), (-0.398, 0.46, 0.178)]
        if level: way = [way[i] for i in (0, 1, 3, 4, 5, 7)]
        pipe(s, [(x, y, sz * z) for x, y, z in way], 0.0105, CHROME, STEEL, n)
        for x, z in ((0.345, 0.238), (-0.325, 0.166)):
            wheel(s, x, 0.052, sz * z, 0.052, 0.026, 10 if not level else 7, 0x4a4844, GREY, not level)
            if level: continue
            for k in (-1, 1): s.box(x - 0.017, x + 0.017, 0.045, 0.13, *sorted((sz * z + k * 0.017, sz * z + k * 0.02)), ZINC, STEEL, skip='b' + ('k' if k > 0 else 'f'))
            s.box(x - 0.019, x + 0.019, 0.108, 0.16, sz * z - 0.02, sz * z + 0.02, ZINC, STEEL, skip='bt')
    for x, y, z in ((0.396, 0.24, 0.24), (-0.32, 0.162, 0.166)) + (((0.05, 0.166, 0.203),) if not level else ()): pipe(s, [(x, y, -z), (x, y, z)], 0.0075, CHROME, STEEL, n)
    if level:
        s.box(0.458, 0.492, 0.99, 1.026, -0.28, 0.28, RED, PLASTIC, skip='')
        for k in (0, 1): s.face([(0.37 + k * 0.004, 0.62, -0.2), (0.37 + k * 0.004, 0.62, 0.2), (0.33 + k * 0.004, 0.89, 0.2), (0.33 + k * 0.004, 0.89, -0.2)], RED, PLASTIC, (2 * k - 1, 0, 0))
        return s
    s.face([(-0.31, 0.172, -0.162), (-0.31, 0.172, 0.162), (0.36, 0.176, 0.228), (0.36, 0.176, -0.228)], CHROME, FLOOR, (0, 1, 0))
    pipe(s, [(0.476, 1.008, -0.225), (0.48, 1.012, 0), (0.476, 1.008, 0.225)], 0.0165, RED, PLASTIC, 6)
    for sz in (-1, 1): pipe(s, [(0.476, 1.008, sz * 0.222), (0.474, 1.005, sz * 0.284)], 0.0195, INK, PLASTIC, 6, cap=True)
    # The seat, folded up against the back: a red flap with two holes for legs.
    flap = slab(0.4, 0.27, 0.012, RED, PLASTIC, 0.005, '')
    for sx in (-1, 1):
        hole = oblong(sx * 0.095 - 0.055, sx * 0.095 + 0.055, -0.11, 0.0, 0.03, 1)
        for k in (-1, 1): flap.face([(x, y, k * 0.0068) for x, y, _, _ in hole], 0x8a8780, PLAIN, (0, 0, k))
    placed(s, flap, (0.345, 0.76, 0), 90, -8)
    for sz in (-1, 1): placed(s, slab(0.07, 0.03, 0.03, RED, PLASTIC, 0.008), (-0.458, 0.9, sz * 0.212), -90 + sz * 45)
    return s


# ── At the checkouts ─────────────────────────────────────────────────────────

# Where the printed faces go, for the game too: (middle, yaw, tip), store metres from the till's own place.
SCREEN = ((0.05, 1.585, 0.02), 150, 14)
POLE = ((-0.13, 1.7, 0.2), 90, 6)
READER = ((0.24, 1.275, -0.24), 105, 48)


def till(far=False):
    s = Shape(); C, D = CHAR, 0x474540
    if far:
        s.box(-0.2, 0.21, 1.12, 1.225, -0.21, 0.24, C, PLASTIC); s.box(-0.2, -0.02, 1.225, 1.36, -0.02, 0.2, D, PLASTIC, skip='b')
        placed(s, slab(0.36, 0.27, 0.035, D, PLASTIC, 0, 'b'), *SCREEN); placed(s, slab(0.2, 0.08, 0.04, D, PLASTIC, 0, 'b'), *POLE); placed(s, slab(0.085, 0.17, 0.03, D, PLASTIC, 0, 'b'), *READER)
        return s
    # The drawer, its front to the cashier.
    s.box(-0.2, 0.21, 1.127, 1.225, -0.2, 0.24, C, PLASTIC, r=0.008)
    s.box(-0.192, 0.202, 1.138, 1.214, -0.212, -0.2, 0x5a5b5f, PLASTIC, skip='f', r=0.005)
    s.box(-0.05, 0.06, 1.186, 1.2, -0.221, -0.21, ZINC, STEEL, skip='f', r=0.003); s.tube(0.15, -0.213, 0.009, 1.17, 1.188, ZINC, STEEL, 6)
    # The receipt printer, with a curl of paper out of it.
    s.box(-0.195, -0.03, 1.225, 1.35, -0.015, 0.2, D, PLASTIC, r=0.018); s.box(-0.175, -0.05, 1.35, 1.356, 0.0, 0.05, INK, PLAIN)
    for z0, y0, z1, y1, up in ((0.025, 1.352, 0.018, 1.4, 0.1), (0.018, 1.4, -0.008, 1.436, 0.8), (-0.008, 1.436, -0.045, 1.444, 3.0)):
        for d in (1, -1): s.face([(-0.155, y0, z0 + d * 4e-4), (-0.07, y0, z0 + d * 4e-4), (-0.07, y1 + d * 4e-4, z1 + d * 4e-4), (-0.155, y1 + d * 4e-4, z1 + d * 4e-4)], 0xf2f1ec, PLAIN, (0, up * d, d))
    # The screen on its neck.
    pipe(s, [(0.05, 1.225, 0.1), (0.05, 1.42, 0.1), (0.05, 1.53, 0.085), (0.05, 1.575, 0.05)], 0.017, D, PLASTIC, 6)
    s.tube(0.05, 0.1, 0.075, 1.225, 1.24, D, PLASTIC, 10, r1=0.06)
    b = slab(0.365, 0.275, 0.03, D, PLASTIC, 0.008, ''); b.box(-0.09, 0.09, -0.08, 0.08, -0.04, -0.015, C, PLASTIC, skip='f', r=0.01); placed(s, b, *SCREEN)
    # What the customer sees of it: a line of figures on a pole.
    pipe(s, [(-0.13, 1.35, 0.17), (-0.13, 1.5, 0.19), (-0.13, 1.66, 0.19)], 0.011, C, PLASTIC, 5); placed(s, slab(0.205, 0.085, 0.045, D, PLASTIC, 0.01, ''), *POLE)
    # The card reader on a stalk.
    s.tube(0.235, -0.235, 0.05, 1.12, 1.132, D, PLASTIC, 10, r1=0.042); pipe(s, [(0.235, 1.13, -0.235), (0.235, 1.2, -0.235), (0.24, 1.262, -0.238)], 0.012, D, PLASTIC, 5)
    placed(s, slab(0.09, 0.175, 0.03, D, PLASTIC, 0.009, ''), *READER)
    # The hand scanner in its cradle.
    s.box(-0.33, -0.25, 1.12, 1.15, -0.29, -0.2, D, PLASTIC, r=0.01); pipe(s, [(-0.29, 1.145, -0.235), (-0.29, 1.24, -0.255), (-0.29, 1.285, -0.25)], 0.017, INK, PLASTIC, 6)
    placed(s, slab(0.062, 0.05, 0.11, INK, PLASTIC, 0.012, ''), (-0.29, 1.3, -0.275), 180, -20)
    pipe(s, [(-0.29, 1.15, -0.2), (-0.27, 1.13, -0.12), (-0.2, 1.135, -0.03)], 0.005, INK, PLAIN, 3)
    return s


def bags(far=False):
    s = Shape(); W = 0xf0efeb
    if far: s.box(-0.015, 0.015, 0.82, 1.42, -0.015, 0.015, ZINC, STEEL, skip='tb')
    else: s.tube(0, 0, 0.1, 0.82, 0.832, CHAR, PLASTIC, 10, r1=0.092); s.tube(0, 0, 0.012, 0.832, 1.42, ZINC, STEEL, 6)
    for a in range(3):
        t = a * 2 * pi / 3 + 0.35; c, d = cos(t), sin(t)

        def P(u, v, y): return (c * u - d * v, y, d * u + c * v)                    # u out from the post, v across
        if far:
            for k in (-1, 1): s.face([P(0.2 + k * 0.03, -0.13, 0.96), P(0.2 + k * 0.03, 0.13, 0.96), P(0.18 + k * 0.01, 0.115, 1.34), P(0.18 + k * 0.01, -0.115, 1.34)], W, PLAIN, (c * k, 0, d * k))
            continue
        for v in (-0.075, 0.075): pipe(s, [P(0, 0, 1.385), P(0.06, v, 1.392), P(0.255, v, 1.392), P(0.27, v, 1.41)], 0.0045, ZINC, STEEL, 3)

        # A bag: limp, pinched at its corners, two loops over the wires.
        def at(i, j):          # j: 0 the bottom .. 3 the mouth; i once round
            y, hw, hd = ((0.955, 0.1, 0.03), (0.985, 0.132, 0.062), (1.16, 0.126, 0.05), (1.3, 0.118, 0.022))[j]
            u, v = ((1, -1), (1.25, 0), (1, 1), (-1, 1), (-1.25, 0), (-1, -1))[i % 6]
            return P(0.165 + hd * u + 0.006 * sin((i % 6) * 2.1 + j + a), hw * v, y + (0.012 * cos((i % 6) * 1.7 + a) if j == 3 else 0))

        def nn(i, j):
            u, v = ((1, -0.5), (1, 0), (1, 0.5), (-1, 0.5), (-1, 0), (-1, -0.5))[i % 6]
            return Vector((c * u - d * v, (-0.6, -0.15, 0.1, 0)[j], d * u + c * v))
        for j in range(3):
            for i in range(6): s.face([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], W, PLASTIC, nn(i, j) + nn(i + 1, j) + nn(i, j + 1) + nn(i + 1, j + 1), [nn(i, j), nn(i + 1, j), nn(i + 1, j + 1), nn(i, j + 1)])
        for v in (-1, 1):
            for k in (-1, 1): s.face([P(0.165 + k * 0.012, v * 0.116, 1.295), P(0.165 + k * 0.012, v * 0.06, 1.295), P(0.165, v * 0.066, 1.4), P(0.165, v * 0.092, 1.4)], W, PLASTIC, (c * k, 0, d * k))
    return s


TIERS = (0.2, 0.52, 0.84, 1.16)


def candy(far=False):
    """The rack between two lanes, 0.36 x 1.6 x 1.6; both long sides face shoppers. The game fills it (pardonsFront.ts)."""
    s = Shape()
    if far:
        s.box(-0.18, 0.18, 0, 0.11, -0.8, 0.8, INK, PLASTIC, skip='bt'); s.box(-0.175, 0.175, 1.45, 1.6, -0.8, 0.8, RED, PLASTIC, skip='b')
        for sz in (-1, 1): s.box(-0.17, 0.17, 0.11, 1.45, *sorted((sz * 0.785, sz * 0.8)), CHAR, PLASTIC, skip='tblr')
        for sx in (-1, 1):
            s.face([(sx * 0.02, 0.11, -0.785), (sx * 0.02, 0.11, 0.785), (sx * 0.02, 1.45, 0.785), (sx * 0.02, 1.45, -0.785)], CHAR, PLAIN, (sx, 0, 0))
            for y in TIERS: s.face([(sx * 0.17, y - 0.03, -0.785), (sx * 0.17, y - 0.03, 0.785), (sx * 0.172, y + 0.02, 0.785), (sx * 0.172, y + 0.02, -0.785)], 0xdedcd5, PLAIN, (sx, 0, 0))
        return s
    prism(s, oblong(-0.165, 0.165, -0.785, 0.785, 0.02, 1), 0, 0.075, INK, PLASTIC); prism(s, oblong(-0.18, 0.18, -0.8, 0.8, 0.03, 2), 0.075, 0.11, CHAR, PLASTIC, (CHAR, PLASTIC))
    for sz in (-1, 1): s.box(-0.17, 0.17, 0.11, 1.452, *sorted((sz * 0.782, sz * 0.8)), CHAR, PLASTIC, skip='tb', r=0.005)
    for sx in (-1, 1):
        s.face([(sx * 0.012, 0.11, -0.782), (sx * 0.012, 0.11, 0.782), (sx * 0.012, 1.45, 0.782), (sx * 0.012, 1.45, -0.782)], 0x6a6b6d, PLAIN, (sx, 0, 0))
        for y in TIERS:
            # The shelf, tipped to the front, and its lip.
            for u, v, u2, v2, m, h, k in ((0.012, y + 0.012, 0.163, y - 0.004, (0, 1), 0x9a9c9e, PLASTIC), (0.163, y - 0.004, 0.167, y + 0.024, (-1, 0.2), 0xe6e4dd, PLAIN), (0.167, y + 0.024, 0.172, y + 0.024, (0, 1), 0xe6e4dd, PLAIN),
                                          (0.172, y + 0.024, 0.176, y - 0.03, (1, 0.05), 0xe6e4dd, PLAIN), (0.012, y - 0.004, 0.176, y - 0.03, (0, -1), 0x77797b, PLAIN)):
                s.face([(sx * u, v, -0.782), (sx * u2, v2, -0.782), (sx * u2, v2, 0.782), (sx * u, v, 0.782)], h, k, (sx * m[0], m[1], 0))
    R = oblong(-0.178, 0.178, -0.8, 0.8, 0.03, 2); prism(s, R, 1.45, 1.582, RED, PLASTIC); prism(s, R, 1.582, 1.6, RED, PLASTIC, (RED, PLASTIC), 0.014)
    s.face([(p[0], 1.45, p[1]) for p in R], 0x7a1a20, PLAIN, (0, -1, 0))
    return s


# ── Clothes, rugs, carpet ────────────────────────────────────────────────────

def round_rack(far=False):
    """The ring at 1.3, 0.6 out; clothes hang from 1.33 on it. In the middle a round top at 1.36, where things are put."""
    s = Shape(); n = 12 if far else 20
    ring = [(cos(2 * pi * i / n), sin(2 * pi * i / n)) for i in range(n)]
    if far:
        for (a, b), (c, d) in zip(ring, ring[1:] + ring[:1]):
            s.face([(a * 0.612, 1.285, b * 0.612), (c * 0.612, 1.285, d * 0.612), (c * 0.612, 1.318, d * 0.612), (a * 0.612, 1.318, b * 0.612)], CHROME, STEEL, (a + c, 0, b + d))
        s.box(-0.02, 0.02, 0.03, 1.33, -0.02, 0.02, CHROME, STEEL, skip='tb')
        for a in (0.25 * pi, 0.75 * pi):
            c, d = cos(a), sin(a)
            for y, r, w in ((1.305, 0.6, 0.01), (0.04, 0.56, 0.022)):
                s.face([(c * r - d * w, y, d * r + c * w), (c * r + d * w, y, d * r - c * w), (-c * r + d * w, y, -d * r - c * w), (-c * r - d * w, y, -d * r + c * w)], CHROME, STEEL, (0, 1, 0))
        s.tube(0, 0, 0.35, 1.335, 1.36, 0xdcdad4, PLASTIC, 8)
        return s
    pipe(s, [(c * 0.6, 1.3, d * 0.6) for c, d in ring], 0.0125, CHROME, STEEL, 4, True)
    s.tube(0, 0, 0.02, 0.05, 1.33, CHROME, STEEL, 8, top=False); s.tube(0, 0, 0.032, 0.72, 0.76, INK, PLASTIC, 8)       # (the clamp it is raised by)
    for k in range(4):
        a = pi / 4 + k * pi / 2; c, d = cos(a), sin(a)
        pipe(s, [(c * 0.018, 1.3, d * 0.018), (c * 0.592, 1.3, d * 0.592)], 0.008, CHROME, STEEL, 4)
        pipe(s, [(c * 0.018, 0.085, d * 0.018), (c * 0.3, 0.06, d * 0.3), (c * 0.55, 0.034, d * 0.55)], 0.015, CHROME, STEEL, 4); s.tube(c * 0.55, d * 0.55, 0.024, 0, 0.03, INK, PLASTIC, 6)
    s.tube(0, 0, 0.35, 1.334, 1.354, 0xdcdad4, PLASTIC, 14, top=False); s.tube(0, 0, 0.35, 1.354, 1.36, 0xdcdad4, PLASTIC, 14, r1=0.344)
    return s


def line_rack(far=False):
    """Two rails 1.5 m along x at 1.345, 0.27 either side of the posts; clothes hang from 1.37."""
    s = Shape()
    if far:
        for sx in (-1, 1):
            s.box(sx * 0.75 - 0.017, sx * 0.75 + 0.017, 0.04, 1.35, -0.017, 0.017, CHROME, STEEL, skip='tb'); s.box(sx * 0.75 - 0.02, sx * 0.75 + 0.02, 0.0, 0.05, -0.34, 0.34, CHROME, STEEL, skip='bkf')
            s.face([(sx * 0.77, 1.32, -0.28), (sx * 0.77, 1.32, 0.28), (sx * 0.77, 1.355, 0.28), (sx * 0.77, 1.355, -0.28)], CHROME, STEEL, (sx, 0, 0))
        for sz in (-1, 1): s.box(-0.78, 0.78, 1.33, 1.358, sz * 0.27 - 0.012, sz * 0.27 + 0.012, CHROME, STEEL, skip='blr')
        s.face([(-0.75, 0.12, 0.016), (0.75, 0.12, 0.016), (0.75, 0.15, 0.016), (-0.75, 0.15, 0.016)], CHROME, STEEL, (0, 0, 1))
        return s
    for sx in (-1, 1):
        x = sx * 0.75
        s.box(x - 0.018, x + 0.018, 0.045, 1.34, -0.018, 0.018, CHROME, STEEL, skip='tb', r=0.005); s.tube(x, 0, 0.026, 0.84, 0.88, INK, PLASTIC, 6)
        pipe(s, [(x, 0.02, -0.33), (x, 0.045, -0.27), (x, 0.045, 0.27), (x, 0.02, 0.33)], 0.018, CHROME, STEEL, 4)
        for sz in (-1, 1): s.tube(x, sz * 0.325, 0.026, 0, 0.024, INK, PLASTIC, 6)
        pipe(s, [(x, 1.345, -0.27), (x, 1.345, 0.27)], 0.011, CHROME, STEEL, 5)
    for sz in (-1, 1): pipe(s, [(-0.785, 1.345, sz * 0.27), (0.785, 1.345, sz * 0.27)], 0.0125, CHROME, STEEL, 5, cap=True)
    pipe(s, [(-0.75, 0.135, 0), (0.75, 0.135, 0)], 0.011, CHROME, STEEL, 5)
    return s


def rug_bin(far=False):
    """2.4 x 0.8, 0.6 high, floor at 0.08: planks on corner posts, four stalls."""
    s = Shape(); P, Q = 0xcaa878, 0xb8946a
    s.face([(-1.18, 0.08, -0.38), (1.18, 0.08, -0.38), (1.18, 0.08, 0.38), (-1.18, 0.08, 0.38)], 0x8a6e4c, PLAIN, (0, 1, 0))
    for sx in (-1, 1): s.box(*sorted((sx * 1.18, sx * 1.2)), 0.03, 0.6, -0.378, 0.378, P, WOOD_Y, skip='bkf', r=0 if far else 0.004)
    for x in (-0.6, 0, 0.6): s.box(x - 0.009, x + 0.009, 0.08, 0.56, -0.375, 0.375, Q, WOOD_Y, skip='bkf')
    for sz in (-1, 1):
        a, b = sorted((sz * 0.378, sz * 0.398))
        if far: s.box(-1.2, 1.2, 0.03, 0.6, a, b, P, WOOD_X, skip='blr'); continue
        for y0, y1 in ((0.03, 0.205), (0.222, 0.397), (0.414, 0.6)): s.box(-1.2, 1.2, y0, y1, a, b, P, WOOD_X, skip='blr' + ('t' if y0 < 0.1 else ''), r=0.004)
        for x in (-1.15, 0, 1.15): s.box(x - 0.03, x + 0.03, 0.0, 0.585, *sorted((sz * 0.35, sz * 0.378)), Q, WOOD_Y, skip='b' + ('f' if sz > 0 else 'k'))
    return s


def carpet_rack(far=False):
    """2.4 x 3.6 (z from 0 back), 2.5 high; the rolls lie on beams whose tops are at 0.15, 0.75, 1.35, 1.95."""
    s = Shape(); O, B = 0xcf6428, 0x2f527f
    for sx in (-1, 1):
        x = sx * 1.2
        for z in (0.0, -3.6):
            if far or z: s.box(x - 0.04, x + 0.04, 0, 2.5, z - 0.04, z + 0.04, B, PLASTIC if z else SLOT, skip='b' + ('' if z else 'k') + ('k' if z else ''))
            else: s.box(x - 0.04, x + 0.04, 0.01, 2.5, z - 0.035, z + 0.035, B, SLOT, skip='b', r=0.007); s.box(x - 0.05, x + 0.05, 0, 0.012, z - 0.045, z + 0.05, ZINC, STEEL, skip='bk')
        for a, b in (((0.25, -0.03), (2.3, -3.57)),) if far else (((0.25, -0.03), (1.2, -3.57)), ((1.2, -3.57), (2.3, -0.03))):
            for n in (-1, 1): s.face([(x + n * 0.012, a[0], a[1]), (x + n * 0.012, b[0], b[1]), (x + n * 0.012, b[0] + 0.05, b[1]), (x + n * 0.012, a[0] + 0.05, a[1])], B, PLASTIC, (n, 0, 0))
    for y in (0.15, 0.75, 1.35, 1.95, 2.5):
        for z in (0.0, -1.8, -3.6) if y < 2.4 else (0.0, -1.8):
            if far or z: s.box(-1.16, 1.16, y - 0.1, y, z - 0.022, z + 0.022, O, PLASTIC, skip='lrk' + ('b' if far or z < -3 else '')); continue
            # A box beam, and the plates that hook it on.
            s.box(-1.16, 1.16, y - 0.1, y, -0.022, 0.026, O, PLASTIC, skip='lr', r=0.006)
            for k in (-1, 1): s.box(k * 1.2 - 0.036, k * 1.2 + 0.036, y - 0.125, min(y + 0.025, 2.5), 0.035, 0.04, O, PLASTIC, skip='bk')
    return s


def kit(coll):
    """As objects, with the light painted in, and how many triangles each has."""
    makes = {'pk_cart': cart, 'pk_cart_m': lambda: cart(1), 'pk_cart_f': lambda: cart(2)}
    for name, make in (('pk_reg', till), ('pk_bags', bags), ('pk_candy', candy), ('pk_rround', round_rack), ('pk_rline', line_rack), ('pk_rugbin', rug_bin), ('pk_rack', carpet_rack)):
        makes[name] = make; makes[name + '_f'] = lambda make=make: make(True)
    obs, tris = {}, {}
    for name, make in makes.items():
        s = make(); stand = [p[0] for p in s.f if not ('cart' in name and p[3] in (SIDE, END, FLOOR))]
        up = 1.12 if 'reg' in name else 0.82 if 'bags' in name else 0          # what it stands on
        if up: stand.append([(-0.4, up, -0.35), (0.4, up, -0.35), (0.4, up, 0.35), (-0.4, up, 0.35)])
        obs[name] = s.to_object(name, coll, light_of(stand, reach=0.5, least=0.35)); tris[name] = s.tris()
    return obs, tris


# ── The room ─────────────────────────────────────────────────────────────────

DOORS = ((6.0, 1.0), (20.0, 2.4), (41.0, 2.4), (66.0, 2.4))          # in the back wall: from x, how wide. The second and the last are hung with plastic strips (the game's)


def cuts(a, b, step=4.0):
    n = max(1, round(abs(b - a) / step)); return [a + (b - a) * i / n for i in range(n + 1)]


def lane(s, x):
    """0.82 wide, z -7.22 to -2.3; the belt runs from the back. (A cashier stands at x + 1.2, z -4.1.)"""
    z0, z1 = -7.2, -3.0; ST = 0xc3c1ba
    prism(s, oblong(x + 0.05, x + 0.77, z0 + 0.05, -2.33, 0.04, 1), 0, 0.09, INK, RUBBER)
    prism(s, oblong(x, x + 0.8, z0, z1, 0.07, 2), 0.09, 0.875, RED, LAMINATE)
    # A strip of rubber where carts bump it.
    for sx in (-1, 1):
        wall, out = x + (0 if sx < 0 else 0.8), x + (-0.008 if sx < 0 else 0.808); e = z1 if sx < 0 else -3.6
        for a, y0, b, y1, n0, n1 in ((wall, 0.4, out, 0.415, -1, 0), (out, 0.415, out, 0.465, 0, 0), (out, 0.465, wall, 0.48, 0, 1)):
            s.face([(a, y0, z0 + 0.07), (a, y0, e), (b, y1, e), (b, y1, z0 + 0.07)], INK, RUBBER, (sx, 0, 0), [(sx, n0, 0), (sx, n0, 0), (sx, n1, 0), (sx, n1, 0)])
    T = oblong(x - 0.018, x + 0.818, z0 - 0.018, z1, 0.08, 2)
    prism(s, T, 0.875, 0.922, ST, STEELR); prism(s, T, 0.922, 0.93, ST, STEELR, (0x7b7871, PAINT), 0.008)
    # The belt between steel rails, over a roller at each end.
    B0, B1 = -6.9, -4.62; row = [(B0, 0.93, -1), (B0 + 0.03, 0.947, -0.35), (B1 - 0.03, 0.947, 0.35), (B1, 0.93, 1)]
    for (a, ya, na), (b, yb, nb) in zip(row, row[1:]): s.face([(x + 0.12, ya, a), (x + 0.68, ya, a), (x + 0.68, yb, b), (x + 0.12, yb, b)], 0x54524d, BELT, (0, 1, 0), [(0, 1, na), (0, 1, na), (0, 1, nb), (0, 1, nb)])
    for u in (0.085, 0.685): s.box(x + u, x + u + 0.03, 0.93, 0.958, B0 - 0.02, B1 + 0.02, ST, STEELR)
    # The scanner: a pane in a steel plate, and one stood up beside it.
    s.box(x + 0.16, x + 0.66, 0.93, 0.938, -4.56, -4.12, 0xcdcbc4, STEELR, skip='b', r=0.003); s.face([(x + 0.27, 0.9395, -4.46), (x + 0.55, 0.9395, -4.46), (x + 0.55, 0.9395, -4.22), (x + 0.27, 0.9395, -4.22)], 0x1c2024, GLASS, (0, 1, 0))
    s.box(x + 0.03, x + 0.13, 0.93, 1.16, -4.54, -4.14, CHAR, PAINT, skip='b', r=0.012); s.face([(x + 0.1315, 0.98, -4.47), (x + 0.1315, 0.98, -4.21), (x + 0.1315, 1.11, -4.21), (x + 0.1315, 1.11, -4.47)], 0x1c2024, GLASS, (1, 0, 0))
    # The till's stand, and the shelf the bags stand on.
    S = oblong(x, x + 0.8, -3.0, -2.3, 0.06, 2); prism(s, S, 0.09, 1.09, 0x83807a, PAINT); prism(s, S, 1.09, 1.12, INK, RUBBER, (0x7b7871, PAINT), 0.008)
    G = oblong(x + 0.8, x + 1.5, -3.6, -2.3, 0.05, 1); prism(s, G, 0.0, 0.78, RED, LAMINATE); prism(s, G, 0.78, 0.82, ST, STEELR, (ST, STEELR))
    # The lane's number, up on a post (the figures are the game's).
    s.tube(x + 0.4, -7.1, 0.028, 0.93, 2.62, ST, STEELR, 6, top=False); s.tube(x + 0.4, -7.1, 0.055, 0.93, 0.95, ST, STEELR, 6)
    s.box(x + 0.1, x + 0.7, 2.6, 3.15, -7.145, -7.055, RED, PAINT, skip='')


def desk(s):
    """The service desk, an L. Its top is at 1.1; Doreen stands behind it at 5.25, -7.05."""
    for x0, x1, z0, z1 in ((1.0, 7.0, -6.4, -5.6), (6.2, 7.0, -9.0, -6.35)):
        prism(s, oblong(x0 + 0.05, x1 - 0.05, z0 + 0.05, z1 - 0.05, 0.03, 1), 0, 0.1, INK, RUBBER); prism(s, oblong(x0, x1, z0, z1, 0.05, 2), 0.1, 1.05, RED, LAMINATE)
        T = oblong(x0 - 0.045, x1 + 0.045, z0 - 0.045, z1 + 0.045, 0.06, 2); prism(s, T, 1.05, 1.09, INK, RUBBER); prism(s, T, 1.09, 1.1, INK, RUBBER, (0x7f7c74, PAINT), 0.008)
    # Panels: a groove every 1.2 m along the front, and a steel strip.
    for x in (2.2, 3.4, 4.6, 5.8): s.face([(x - 0.004, 0.1, -5.5985), (x + 0.004, 0.1, -5.5985), (x + 0.004, 1.05, -5.5985), (x - 0.004, 1.05, -5.5985)], 0x5a1016, PLAIN, (0, 0, 1))
    s.box(1.06, 6.94, 0.9, 0.93, -5.6, -5.588, 0xc3c1ba, STEELR, skip='k', r=0.004)
    # On it: a screen seen from behind, a bell, a tray of slips.
    placed(s, slab(0.42, 0.28, 0.03, CHAR, PAINT, 0.008, ''), (1.75, 1.36, -6.05), 20, -8); s.tube(1.75, -6.07, 0.02, 1.1, 1.3, CHAR, PAINT, 6); s.tube(1.75, -6.07, 0.1, 1.1, 1.112, CHAR, PAINT, 10)
    s.tube(2.72, -5.8, 0.045, 1.1, 1.112, INK, RUBBER, 10); s.tube(2.72, -5.8, 0.04, 1.112, 1.125, 0xc8c2a8, STEELR, 12, r1=0.037, dome=0.022); s.tube(2.72, -5.8, 0.006, 1.145, 1.158, 0xc8c2a8, STEELR, 6)
    s.box(2.2, 2.45, 1.1, 1.13, -6.15, -5.8, CHAR, PAINT, skip='b', r=0.005); s.box(2.215, 2.435, 1.13, 1.142, -6.13, -5.82, 0xf0eee6, PLAIN)


def column(s, x, z):
    R = oblong(x - 0.15, x + 0.15, z - 0.15, z + 0.15, 0.03, 1); ST = 0xc3c1ba
    for y0, y1 in ((0.1, 1.2), (1.2, SCH)): prism(s, R, y0, y1, 0xe4e3dd, PAINT)
    # Corner guards, as high as a cart, and a rubber base.
    for sx in (-1, 1):
        for sz in (-1, 1):
            X, Z = x + sx * 0.153, z + sz * 0.153
            for p, q, n in (((X, Z), (X, Z - sz * 0.05), (sx, 0, 0)), ((X, Z), (X - sx * 0.05, Z), (0, 0, sz))):
                s.face([(p[0], 0.1, p[1]), (q[0], 0.1, q[1]), (q[0], 1.2, q[1]), (p[0], 1.2, p[1])], ST, STEELR, n, [(sx, 0, sz), n, n, (sx, 0, sz)])
    B = oblong(x - 0.166, x + 0.166, z - 0.166, z + 0.166, 0.03, 1); prism(s, B, 0, 0.1, INK, RUBBER, None, 0.006)


def wrapped(s, x, y, z, h, turn, seed):
    """A pallet of something in stretch film."""
    b = Shape(); w, d = 0.55, 0.47
    for k in (-1, 0, 1): b.box(k * 0.5 - 0.05, k * 0.5 + 0.05, 0.0, 0.1, -0.5, 0.5, 0xa98a62, PLAIN, skip='bt')
    b.box(-0.6, 0.6, 0.1, 0.125, -0.5, 0.5, 0xb99a70, PLAIN)
    low = 0.125 + h * (0.55 + 0.12 * seed)
    prism(b, oblong(-w - 0.006, w + 0.006, -d - 0.006, d + 0.006, 0.05, 1), 0.09, low, 0xb3a78f, WRAP)
    prism(b, oblong(-w, w, -d, d, 0.05, 1), low, 0.125 + h, 0xc2a277, CARTON, (0xb5966c, CARTON))
    placed(s, b, (x, y, z), turn)


def room(coll, words):
    """words(shape, text, height, widest, place): the store's name, cut out and stood off a wall."""
    s = Shape(); i0, i1, d0, Z = 0.3, SW - 0.3, -SD + 0.3, SBZ - 0.12
    BASE, LOW, MID, BAND, TOP = 0x5a5b5c, 0xdedcd4, 0xe9e7e0, 0xa8272c, 0xdddbd4

    part = {}

    def mark(name): part[name] = s.tris() - sum(part.values())

    def wall(at, n, a, b):
        """at(along, off): a place on the floor `off` out from the wall."""
        us = cuts(a, b)

        def P(u, y, o=0): q = at(u, o); return (q[0], y, q[1])
        for y0, y1, h in ((0.115, 1.2, LOW), (1.2, 3.0, MID), (3.0, 3.45, BAND), (3.45, SCH, TOP)): s.grid(P, us, (y0, y1), h, BLOCK, n)
        s.face([P(a, 0, 0.013), P(b, 0, 0.013), P(b, 0.103, 0.013), P(a, 0.103, 0.013)], BASE, RUBBER, n); s.face([P(a, 0.103, 0.013), P(b, 0.103, 0.013), P(b, 0.115), P(a, 0.115)], BASE, RUBBER, (n[0], 1, n[2]))
    wall(lambda u, o: (i0 + o, u), (1, 0, 0), d0, Z); wall(lambda u, o: (i1 - o, u), (-1, 0, 0), d0, -0.3); wall(lambda u, o: (u, d0 + o), (0, 0, 1), i0, i1)
    wall(lambda u, o: (u, -0.3 - o), (0, 0, -1), SEW - 0.3, i1); wall(lambda u, o: (SEW - 0.3 - o, u), (-1, 0, 0), -0.3, Z)
    s.grid(lambda u, v: (u, v, Z), cuts(i0, SEW - 0.3), (3.75, SCH), TOP, PLAIN, (0, 0, -1))
    for x0, x1 in ((i0, 0.66), (SEW - 0.66, SEW - 0.3)): s.face([(x0, 0, Z), (x1, 0, Z), (x1, 3.75, Z), (x0, 3.75, Z)], TOP, PLAIN, (0, 0, -1))
    # The overhead door at the far end of the front wall: ribbed sections in a track.
    for k in range(8):
        y0, y1 = k * 0.48, k * 0.48 + 0.48
        s.face([(73.06, y0, -0.32), (76.94, y0, -0.32), (76.94, y1 - 0.03, -0.32), (73.06, y1 - 0.03, -0.32)], 0xc0beb7, DOOR, (0, 0, -1)); s.face([(73.06, y1 - 0.03, -0.32), (76.94, y1 - 0.03, -0.32), (76.94, y1, -0.306), (73.06, y1, -0.306)], 0x969389, DOOR, (0, 0.6, -1))
    for x in (73.0, 77.0): s.box(x - 0.05, x + 0.05, 0, 3.95, -0.36, -0.3, 0x9a978f, STEELR, skip='bf')
    s.box(72.95, 77.05, 3.84, 4.2, -0.5, -0.3, 0x9a978f, STEELR, skip='f', r=0.02)
    # The doors in the back wall: frames, and leaves with kick plates and a pane.
    for k, (x, w) in enumerate(DOORS):
        F = 0x7a7770
        for a, b in ((x - 0.06, x), (x + w, x + w + 0.06)): s.box(a, b, 0, 2.36, d0, d0 + 0.05, F, DOOR, skip='bk', r=0.006)
        s.box(x, x + w, 2.3, 2.36, d0, d0 + 0.05, F, DOOR, skip='klr', r=0.006)
        if k in (1, 3): continue
        for a, b in (((x, x + w),) if w < 2 else ((x, x + w / 2 - 0.004), (x + w / 2 + 0.004, x + w))):
            s.box(a, b, 0.012, 2.296, d0, d0 + 0.025, 0x9d9b94, DOOR, skip='kb', r=0.004)
            s.box(a + 0.04, b - 0.04, 0.05, 0.75 if w > 2 else 0.3, d0 + 0.025, d0 + 0.028, 0xc3c1ba, STEELR, skip='kb')
            m = (a + b) / 2; s.box(m - 0.17, m + 0.17, 1.32, 1.92, d0 + 0.025, d0 + 0.033, 0x55585b, RUBBER, skip='k'); s.face([(m - 0.14, 1.35, d0 + 0.0345), (m + 0.14, 1.35, d0 + 0.0345), (m + 0.14, 1.89, d0 + 0.0345), (m - 0.14, 1.89, d0 + 0.0345)], 0x23282c, GLASS, (0, 0, 1))
        if w < 2: s.box(x + 0.86, x + 0.95, 1.0, 1.02, d0 + 0.05, d0 + 0.07, 0xc3c1ba, STEELR, skip='')
    mark('doors')
    for x in (11, 23, 35, 47, 59, 71):
        for z in (-14, -26, -38, -50): column(s, x, z)
    mark('columns')
    # The low ceiling over the front, its lip rounded, the name on the side that faces the store and on the side that faces the doors.
    FZ, C, r = -9.0, 0xebe9e3, 0.05
    s.grid(lambda u, v: (u, 3.3, v), cuts(i0, 60, 5), (FZ + r, -4.6, -0.3), 0xe8e6e0, PLAIN, (0, -1, 0))
    for k in range(3):
        (z0, y0, c0, s0), (z1, y1, c1, s1) = ((FZ + r - r * sin(t), 3.3 + r - r * cos(t), cos(t), sin(t)) for t in (k * pi / 6, (k + 1) * pi / 6))
        s.face([(i0, y0, z0), (60, y0, z0), (60, y1, z1), (i0, y1, z1)], BAND, PAINT, (0, -c0 - c1, -s0 - s1), [(0, -c0, -s0), (0, -c0, -s0), (0, -c1, -s1), (0, -c1, -s1)])
    s.face([(i0, 3.35, FZ), (60, 3.35, FZ), (60, 3.55, FZ), (i0, 3.55, FZ)], BAND, PAINT, (0, 0, -1)); s.grid(lambda u, v: (u, v, FZ), cuts(i0, 60, 5), (3.55, SCH), C, PLAIN, (0, 0, -1))
    s.face([(60, 3.3, FZ), (60, 3.3, -0.3), (60, SCH, -0.3), (60, SCH, FZ)], C, PLAIN, (1, 0, 0))
    s.face([(i0, 3.55, -0.3), (SEW - 0.3, 3.55, -0.3), (SEW - 0.3, SCH, -0.3), (i0, SCH, -0.3)], C, PLAIN, (0, 0, 1)); s.face([(i0, 3.3, -0.29), (SEW - 0.3, 3.3, -0.29), (SEW - 0.3, 3.55, -0.29), (i0, 3.55, -0.29)], BAND, PAINT, (0, 0, 1))
    mark('walls')
    for cx in (14, 44): words(s, "PARDON'S", 0.55, 6.0, lambda x, y, z, cx=cx: (cx - x, 3.95 + y, FZ - 0.04 - z))
    words(s, "PARDON'S", 0.5, 6.0, lambda x, y, z: (11.5 + x, 3.95 + y, -0.27 + z))
    mark('names')
    for x in LANES: lane(s, x)
    mark('lanes')
    desk(s)
    # Fire extinguishers, on the back wall and on two columns.
    for x, z, n in ((18.9, d0, 1), (45.2, d0, 1), (35, -14.15, -1), (59, -26.15, -1)):
        q = z + n * 0.085; s.tube(x, q, 0.07, 0.86, 1.28, 0xa81e24, PAINT, 8, dome=0.05); s.tube(x, q, 0.022, 1.32, 1.4, INK, RUBBER, 6); s.box(x - 0.015, x + 0.075, 1.39, 1.415, q - 0.012, q + 0.012, INK, RUBBER, skip='')
        pipe(s, [(x + 0.02, 1.37, q), (x + 0.1, 1.33, q + n * 0.02), (x + 0.088, 1.05, q + n * 0.02)], 0.009, INK, RUBBER, 3)
    # Up on the carpet racks, what there was no room for in the back.
    for i, (x, z, h, t) in enumerate(((64.2, -54.75, 1.0, 4), (65.6, -54.8, 0.75, -3), (69.7, -54.7, 1.05, 2), (74.3, -54.8, 0.6, -5), (76.8, -54.75, 1.0, 3))): wrapped(s, x, 2.5, z, h, t, i % 3)
    mark('desk and the rest'); print('BLD_ROOM', part)
    return s.to_object('pd_int', coll, light_of([p[0] for p in s.f], reach=1.1, rays=90, least=0.3, wide=100)), s.tris()
