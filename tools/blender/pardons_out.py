# Pardon's from the outside: the front, the walls, the roof and the dock. Called by buildings.py `-- --store`.
#
# Same frame as store_build() there: x along the storefront from the east end, y up, z out toward the lot.
#   pd_ext    the entrance block (panels, red cap, canopy, letters, frames), copings, roof, walk, bollards, wall fittings
#   pd_cmu    the block walls, plain faces: the game draws the blocks, joints, stripe and dirt over them by position
#   pd_glass  the storefront panes, each a hair out of true so that each reflects its own bit of sky
#   pd_dock   everything behind the store that is not a block wall: doors, seals, bumpers, plates, steps, apron, bin
#
# Unlike buildings.py's Mesh, corners are shared and carry their own normal, so round things are round; the shade in
# every corner (rays, for that corner) is multiplied into its colour. The colour's ALPHA is a finish, in sixteenths,
# read by src/world/pardonsOutside.ts (keep the two lists the same):
MATTE, PANEL, LETTER, LIGHT, LAMP, CONCRETE, BRONZE, ROOF, RIB, GALV, RUBBER, SLEEVE, DOMES, LOUVRE = range(14)
# (14 and 15, a sign's lit face and painted posts, are in pardons_lot.py.)
# On pd_cmu: 1.0 the store's walls (the red stripe is painted on them), 0.75 the raised parapet, 0.5 the dock's (no stripe).

import bpy, random
from math import sin, cos, pi, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SW, SD, SH, SEW, SBZ = 82.0, 62.0, 6.8, 23.0, 1.6
DOORS = [(3.5, 6.5), (16.5, 19.5)]
WHITE, RED, REDD, COPE = 0xf1f0eb, 0xc41f27, 0x5e1114, 0x7d8082
BRONZEC, CONC, CMU, CMU2 = 0x34302b, 0xaca89e, 0xb4b6b3, 0xc3c5c2
ANNEX = dict(x0=54.0, x1=80.0, d=2.6, h=5.4, doors=(59, 65, 71))
CAN_D, CAN_Y0, CAN_Y1 = 1.4, 3.85, 4.45


def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def unit(v):
    l = sqrt(sum(a * a for a in v)) or 1.0
    return tuple(a / l for a in v)


class Shape:
    """Polygons with a normal at every corner. Corners that agree in place, normal and colour are one corner in the file."""

    def __init__(self): self.f = []

    def face(self, pts, hex_, code, n, ns=None):
        """n: which way it looks (the winding is turned to match). ns: a normal for each corner, if it is not flat."""
        a, b, c = (Vector(p) for p in pts[:3])
        cr = (b - a).cross(c - a)
        if cr.length < 1e-10 and len(pts) > 3: cr = (c - a).cross(Vector(pts[3]) - a)
        ns = [unit(q) for q in ns] if ns else [unit(n)] * len(pts)
        if cr.dot(Vector(n)) < 0: pts, ns = pts[::-1], ns[::-1]
        self.f.append(([tuple(p) for p in pts], ns, lin(hex_), code))

    def grid(self, at, us, vs, hex_, code, n):
        """A flat sheet cut at us and vs, so that the shade has somewhere to change. at(u, v) gives the place."""
        for u0, u1 in zip(us, us[1:]):
            for v0, v1 in zip(vs, vs[1:]): self.face([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], hex_, code, n)

    def box(self, x0, x1, y0, y1, z0, z1, hex_, code=MATTE, skip='b', r=0.0):
        """A box; with r its edges are eased (one cut, shaded round). skip: faces left out, of l r b t k f."""
        lo, hi = (x0, y0, z0), (x1, y1, z1)
        names = {(0, -1): 'l', (0, 1): 'r', (1, -1): 'b', (1, 1): 't', (2, -1): 'k', (2, 1): 'f'}
        gone = {k for k, v in names.items() if v in skip}

        def end(ax, s, ease): return (hi if s > 0 else lo)[ax] - (s * r if ease else 0)
        for (ax, s) in names:
            if (ax, s) in gone: continue
            o = [a for a in range(3) if a != ax]
            pts = []
            for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = [0, 0, 0]; p[ax] = end(ax, s, False)
                p[o[0]] = end(o[0], su, r and (o[0], su) not in gone); p[o[1]] = end(o[1], sv, r and (o[1], sv) not in gone)
                pts.append(tuple(p))
            n = [0, 0, 0]; n[ax] = s
            self.face(pts, hex_, code, n)
        if not r: return
        keys = [k for k in names if k not in gone]
        for i, a in enumerate(keys):
            for b in keys[i + 1:]:
                if a[0] == b[0]: continue
                c = 3 - a[0] - b[0]
                na, nb = [0, 0, 0], [0, 0, 0]; na[a[0]] = a[1]; nb[b[0]] = b[1]

                def pt(on, off, sc):
                    p = [0, 0, 0]; p[on[0]] = end(on[0], on[1], False); p[off[0]] = end(off[0], off[1], True)
                    p[c] = end(c, sc, (c, sc) not in gone); return tuple(p)
                self.face([pt(a, b, -1), pt(a, b, 1), pt(b, a, 1), pt(b, a, -1)], hex_, code, [q + w for q, w in zip(na, nb)], [na, na, nb, nb])

    def bar(self, seg, place, a0, a1, hex_, code, cuts=()):
        """A drawn-out outline. seg: (u, v, u2, v2, nu, nv, nu2, nv2) pieces; place(u, v, a) puts them in the store."""
        st = [a0, *cuts, a1]
        o = Vector(place(0, 0, 0))

        def N(u, v): return tuple(Vector(place(u, v, 0)) - o)
        for u, v, u2, v2, nu, nv, nu2, nv2 in seg:
            for s, t in zip(st, st[1:]):
                self.face([place(u, v, s), place(u2, v2, s), place(u2, v2, t), place(u, v, t)], hex_, code, N(nu + nu2, nv + nv2), [N(nu, nv), N(nu2, nv2), N(nu2, nv2), N(nu, nv)])

    def tube(self, cx, cz, r, y0, y1, hex_, code, n=16, r1=None, top=True, dome=0):
        """An upright round thing; dome: how high its rounded top stands above y1."""
        r1 = r if r1 is None else r1
        ring = [(cos(2 * pi * i / n), sin(2 * pi * i / n)) for i in range(n)]
        rows = [(r, y0, 0.0), (r1, y1, 0.0)]
        if dome: rows += [(r1 * 0.8, y1 + dome * 0.6, 0.6), (r1 * 0.42, y1 + dome * 0.92, 0.9)]
        for (ra, ya, ta), (rb, yb, tb) in zip(rows, rows[1:]):
            for i in range(n):
                (ax, az), (bx, bz) = ring[i], ring[(i + 1) % n]
                na, nb = sqrt(1 - ta * ta), sqrt(1 - tb * tb)
                self.face([(cx + ax * ra, ya, cz + az * ra), (cx + bx * ra, ya, cz + bz * ra), (cx + bx * rb, yb, cz + bz * rb), (cx + ax * rb, yb, cz + az * rb)],
                          hex_, code, (ax + bx, ta + tb + 0.001, az + bz), [(ax * na, ta, az * na), (bx * na, ta, bz * na), (bx * nb, tb, bz * nb), (ax * nb, tb, az * nb)])
        if top:
            rt, yt, _ = rows[-1]
            q = 0.48 if dome else 0
            self.face([(cx + x * rt, yt, cz + z * rt) for x, z in ring], hex_, code, (0, 1, 0), [(x * q, 1, z * q) for x, z in ring])

    def rail(self, pts, r, hex_, code, n=6):
        """A pipe along pts; each length runs on a little, which closes the corners."""
        for a, b in zip(pts, pts[1:]):
            a, b = Vector(a), Vector(b); d = (b - a).normalized(); a, b = a - d * r * 0.6, b + d * r * 0.6
            s = d.cross(Vector((0, 1, 0))) if abs(d.y) < 0.9 else Vector((1, 0, 0))
            s.normalize(); t = d.cross(s)
            ns = [s * cos(2 * pi * i / n) + t * sin(2 * pi * i / n) for i in range(n)]
            for i in range(n):
                p, q = ns[i], ns[(i + 1) % n]
                self.face([a + p * r, a + q * r, b + q * r, b + p * r], hex_, code, p + q, [p, q, q, p])

    def to_object(self, name, coll, shade=None):
        """shade: a function (place, normal) -> 0..1 multiplied into the colour, or None."""
        vid, V, F, N, C = {}, [], [], [], []
        for pts, ns, col, code in self.f:
            idx = []
            for p in pts:
                k = tuple(round(a, 4) for a in p)
                if k not in vid: vid[k] = len(V); V.append(p)
                idx.append(vid[k])
            F.append(idx)
        lit = {}
        key = lambda i, n: (i, tuple(round(a, 2) + 0.0 for a in n))
        if shade:
            # A corner is looked at from a little way in on each face that has it, and they share the mean.
            for (pts, ns, col, code), idx in zip(self.f, F):
                mid = Vector((0, 0, 0))
                for p in pts: mid += Vector(p)
                mid /= len(pts)
                for p, n, i in zip(pts, ns, idx):
                    d = mid - Vector(p); L = d.length
                    lit.setdefault(key(i, n), []).append(shade(Vector(p) + (d * (min(0.05, 0.25 * L) / L) if L > 1e-6 else d), Vector(n)))
            lit = {k: sum(v) / len(v) for k, v in lit.items()}
        for (pts, ns, col, code), idx in zip(self.f, F):
            a = code if isinstance(code, float) else code / 16
            for n, i in zip(ns, idx):
                k = 1.0 if code == ROOF else lit.get(key(i, n), 1.0)
                N.append((n[0], -n[2], n[1])); C.extend((col[0] * k, col[1] * k, col[2] * k, a))
        me = bpy.data.meshes.new(name)
        me.from_pydata([(x, -z, y) for x, y, z in V], [], F)
        if len(me.polygons) != len(F): raise SystemExit(name + ': faces were lost')
        me.shade_smooth()
        me.normals_split_custom_set(N)
        att = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        att.data.foreach_set('color', C); me.color_attributes.active_color = att
        ob = bpy.data.objects.new(name, me); coll.objects.link(ob)
        return ob

    def tris(self): return sum(len(f[0]) - 2 for f in self.f)


def shader_of(shapes, rays=56, reach=2.6, floor=0.34):
    """Shade for the parts together: how much of the sky over a corner they and the ground take away."""
    V, F = [], []
    for s in shapes:
        for pts, *_ in s.f: F.append(list(range(len(V), len(V) + len(pts)))); V.extend(pts)
    g = len(V); V += [(-60, 0, -120), (140, 0, -120), (140, 0, 60), (-60, 0, 60)]; F.append([g, g + 1, g + 2, g + 3])
    tree = BVHTree.FromPolygons([Vector(p) for p in V], F)
    ga = pi * (3 - sqrt(5)); dirs = []
    for i in range(rays):
        u = (i + 0.5) / rays; r = sqrt(u); dirs.append((r * cos(ga * i), r * sin(ga * i), sqrt(1 - u)))

    def shade(p, n):
        t = n.orthogonal().normalized(); b = n.cross(t); o = p + n * 0.012; hit = 0.0
        for x, y, z in dirs:
            q = tree.ray_cast(o, t * x + b * y + n * z, reach)
            if q[0] is not None: hit += 1 - q[3] / reach
        return max(floor, 1 - 0.95 * hit / rays)
    return shade


def letters(s, word, height, maxw, cx, cy, z, depth, face, side, font, res=3, ease=0.014):
    """Cut letters standing off the wall: a flat face, a small eased edge, dark sides. Nothing at the back."""
    cu = bpy.data.curves.new('txt', 'FONT'); cu.body = word
    if font: cu.font = font
    ez = ease
    cu.size = 1.0; cu.resolution_u = res; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    ob = bpy.data.objects.new('txt', cu); bpy.context.scene.collection.objects.link(ob)

    def shape():
        bpy.context.view_layer.update()
        return ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    me = shape(); xs, ys = [v.co.x for v in me.vertices], [v.co.y for v in me.vertices]
    cu.size = min(height / (max(ys) - min(ys)), maxw / (max(xs) - min(xs)))
    cu.extrude = depth / 2 - ez; cu.bevel_depth = ez; cu.bevel_resolution = 0; cu.offset = -ez
    me = shape()
    xs, ys, zs = ([v.co[a] for v in me.vertices] for a in range(3))
    mx, my, top, bot = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2, max(zs), min(zs)
    key = lambda c: (round(c.x, 3), round(c.y, 3))
    side_n = {}
    for p in me.polygons:
        if abs(p.normal.z) < 0.2:
            for i in p.vertices: side_n.setdefault(key(me.vertices[i].co), []).append((p.normal.x, p.normal.y))

    def around(c, n):
        # The normal of the outline here, kept apart where the outline turns a corner.
        a = Vector((n[0], n[1], 0)).normalized(); t = Vector((0, 0, 0))
        for q in side_n.get(key(c), []):
            q = Vector((q[0], q[1], 0))
            if q.dot(a) > 0.86: t += q
        return tuple(t.normalized()) if t.length > 0.1 else tuple(a)
    for p in me.polygons:
        if p.normal.z < -0.2: continue
        co = [me.vertices[i].co for i in p.vertices]
        pts = [(cx + c.x - mx, cy + c.y - my, z + c.z - bot) for c in co]
        n = tuple(p.normal)
        if n[2] > 0.95: s.face(pts, face, LETTER, (0, 0, 1))
        elif n[2] > 0.2: s.face(pts, face, LETTER, n, [(0, 0, 1) if c.z > top - 1e-4 else (n[0], n[1], 0.25) for c in co])
        else: s.face(pts, side, MATTE, n, [around(c, n) for c in co])
    bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)


def ring_of(out, rect, prof, hex_, code, open_back=False):
    """A profile (d out, y, normal) taken round a rectangle (x0, x1, z0, z1) with square mitres. open_back: no back run."""
    x0, x1, z0, z1 = rect

    def C(d):
        b = 0 if open_back else d
        return [(x0 - d, z0 - b), (x0 - d, z1 + d), (x1 + d, z1 + d), (x1 + d, z0 - b)]
    runs = [((-1, 0), 0, 1), ((0, 1), 1, 2), ((1, 0), 2, 3)] + ([] if open_back else [((0, -1), 3, 0)])
    for (d, y, nd, ny), (d2, y2, nd2, ny2) in prof:
        for (nx, nz), a, b in runs:
            P, Q, R, S = C(d)[a], C(d)[b], C(d2)[b], C(d2)[a]
            n1, n2 = (nx * nd, ny, nz * nd), (nx * nd2, ny2, nz * nd2)
            out.face([(P[0], y, P[1]), (Q[0], y, Q[1]), (R[0], y2, R[1]), (S[0], y2, S[1])], hex_, code, tuple(p + q for p, q in zip(n1, n2)), [n1, n1, n2, n2])


def coping(ext, rect, y, width=0.3):
    """A folded metal cap on a parapet whose outer face is the rectangle: a drip edge out, a top falling inward, a lip in."""
    ring_of(ext, rect, [((0.0, y - 0.17, 0, -1), (0.05, y - 0.17, 0, -1)), ((0.05, y - 0.17, 1, 0), (0.05, y + 0.03, 1, 0)),
                        ((0.05, y + 0.03, 0.7, 0.7), (0.035, y + 0.05, 0.1, 1)), ((0.035, y + 0.05, 0.1, 1), (-width, y + 0.02, 0, 1)),
                        ((-width, y + 0.02, -1, 0), (-width, y - 0.12, -1, 0))], COPE, GALV)


def eased(w, d, r=0.01):
    """The outline of a w x d bar its outer corners eased, as bar() takes it; centred on u = 0, v from -d to 0."""
    h = w / 2
    return [(-h + r, 0, h - r, 0, 0, 1, 0, 1), (h - r, 0, h, -r, 0, 1, 1, 0), (h, -r, h, -d, 1, 0, 1, 0),
            (h, -d, -h, -d, 0, -1, 0, -1), (-h, -d, -h, -r, -1, 0, -1, 0), (-h, -r, -h + r, 0, -1, 0, 0, 1)]


def lamp(s, x, y, z, nx, nz):
    """A wall lamp: a cast housing and a lens that looks down and out. (nx, nz) is the way the wall faces."""
    tx, tz = nz, -nx
    P = lambda a, b, c: (x + tx * a + nx * c, y + b, z + tz * a + nz * c)
    w, D, H = 0.17, 0.19, 0x3a3835
    s.face([P(-w, 0.24, 0), P(w, 0.24, 0), P(w - 0.02, 0.2, D), P(-w + 0.02, 0.2, D)], H, BRONZE, (nx * 0.2, 1, nz * 0.2))
    s.face([P(-w + 0.02, 0.2, D), P(w - 0.02, 0.2, D), P(w - 0.02, 0.13, D), P(-w + 0.02, 0.13, D)], H, BRONZE, (nx, 0, nz))
    s.face([P(-w + 0.02, 0.13, D), P(w - 0.02, 0.13, D), P(w - 0.02, 0.0, 0.05), P(-w + 0.02, 0.0, 0.05)], 0xf4f0e2, LAMP, (nx, -1, nz))
    for e in (-1, 1): s.face([P(e * w, 0.24, 0), P(e * (w - 0.02), 0.2, D), P(e * (w - 0.02), 0.13, D), P(e * (w - 0.02), 0, 0.05), P(e * w, 0, 0)], H, BRONZE, (tx * e, 0, tz * e))


def front(ext, gl, font):
    Z, W = SBZ, SEW
    side = [0, 0.4, 3.0, CAN_Y0, CAN_Y1, 5.0, 8.0, 8.42]
    # The band: eight white panels wide. The game rules the joints; the cuts here are for the shade under the cap and over the canopy.
    ext.grid(lambda x, y: (x, y, Z), [0, 0.6, 5.75, 11.5, 17.25, W - 0.6, W], [4.42, 4.6, 5.0, 5.8, 7.6, 8.25, 8.42], WHITE, PANEL, (0, 0, 1))
    ext.grid(lambda z, y: (0, y, z), [-2, 0, Z], side, WHITE, PANEL, (-1, 0, 0))
    ext.grid(lambda z, y: (W, y, z), [0, 0.5, Z], side, WHITE, PANEL, (1, 0, 0))
    ext.grid(lambda z, y: (W, y, z), [-2, 0], [SH - 0.2, 7.9, 8.42], WHITE, PANEL, (1, 0, 0))
    ext.grid(lambda x, y: (x, y, -2), [0, W], [6.6, 8.42], WHITE, PANEL, (0, 0, -1))
    for x0, x1 in ((0, 0.6), (W - 0.6, W)):
        ext.grid(lambda x, y: (x, y, Z), [x0, x1], [0, 0.4, 2.2, 3.2, 3.87], WHITE, PANEL, (0, 0, 1))
        ext.box(x0 - (0.02 if x0 == 0 else 0), x1 + (0.02 if x1 == W else 0), 0, 0.22, Z - 0.02, Z + 0.02, 0x77746e, CONCRETE, skip='bk')
    ext.grid(lambda x, y: (x, y, Z), [0.6, 5.75, 11.5, 17.25, W - 0.6], [3.75, 3.87], WHITE, PANEL, (0, 0, 1))
    # The red cap: a flat face, five steps of a quarter round, a flat top; it goes round all four sides.
    R = 0.2
    arc = [(0.1 - R + R * cos(a), 8.84 - R + R * sin(a), cos(a), sin(a)) for a in (pi / 2 * i / 5 for i in range(6))]
    prof = [((0.0, 8.42, 0, -1), (0.1, 8.42, 0, -1)), ((0.1, 8.42, 1, 0), (0.1, 8.84 - R, 1, 0))] + list(zip(arc, arc[1:]))
    prof += [((0.1 - R, 8.84, 0, 1), (-0.3, 8.84, 0, 1)), ((-0.3, 8.84, -1, 0), (-0.3, 8.45, -1, 0))]
    ring_of(ext, (0, W, -2, Z), prof, RED, PANEL)
    ext.face([(0.3, 8.45, Z - 0.3), (W - 0.3, 8.45, Z - 0.3), (W - 0.3, 8.45, -1.7), (0.3, 8.45, -1.7)], 0x8f9190, ROOF, (0, 1, 0))
    # The canopy: a red fascia with a drip edge, a white underside with six lights let into it, a top that sheds back to the wall.
    r, e, F = 0.05, 0.05, Z + CAN_D
    edge = [(-0.06, CAN_Y0 + 0.02, 0, -1), (-0.05, CAN_Y0, 0, -1), (-0.012, CAN_Y0, 0, -1), (0, CAN_Y0 + 0.012, 1, 0), (0, CAN_Y1 - r, 1, 0),
            (-r * 0.3, CAN_Y1 - r * 0.3, 0.7, 0.7), (-r, CAN_Y1, 0, 1), (-0.12, CAN_Y1, 0, 1)]
    ring_of(ext, (-e, W + e, -0.05, F), list(zip(edge, edge[1:])), RED, PANEL, True)
    ext.face([(-e + 0.12, CAN_Y1, F - 0.12), (W + e - 0.12, CAN_Y1, F - 0.12), (W + e - 0.12, CAN_Y1, Z), (-e + 0.12, CAN_Y1, Z)], 0x8f9190, ROOF, (0, 1, 0))
    ys = CAN_Y0 + 0.02
    xs = [-e + 0.06]
    for k in range(6): xs += [W * (k + 0.5) / 6 - 0.62, W * (k + 0.5) / 6 + 0.62]
    xs.append(W + e - 0.06); zs = [Z, Z + 0.42, Z + 1.02, F - 0.06]
    under = lambda x, z: (x, ys, z)
    for i, (a, b) in enumerate(zip(xs, xs[1:])):
        for j, (c, d) in enumerate(zip(zs, zs[1:])):
            if not (i % 2 and j == 1): ext.grid(under, [a, b], [c, d], 0xe9e8e3, MATTE, (0, -1, 0)); continue
            t = 0.03
            ext.face([(a + t, ys + 0.004, c + t), (b - t, ys + 0.004, c + t), (b - t, ys + 0.004, d - t), (a + t, ys + 0.004, d - t)], 0xfffaf0, LIGHT, (0, -1, 0))
            for q in ([(a, c), (b, c), (b - t, c + t), (a + t, c + t)], [(a, d), (b, d), (b - t, d - t), (a + t, d - t)],
                      [(a, c), (a, d), (a + t, d - t), (a + t, c + t)], [(b, c), (b, d), (b - t, d - t), (b - t, c + t)]):
                ext.face([(x, ys - 0.004, z) for x, z in q], 0xd9d9d5, GALV, (0, -1, 0))
    for a, b in ((-e + 0.06, 0), (W, W + e - 0.06)):
        if b > a: ext.grid(under, [a, b], [-0.05, Z], 0xe9e8e3, MATTE, (0, -1, 0))
    letters(ext, "PARDON'S", 2.3, 20.0, W / 2, 6.25, Z + 0.025, 0.14, 0xcf2029, REDD, font)
    # The storefront: bronze bars, even bays each side of the doors, a transom row right across.
    bx0, bx1 = 0.6, W - 0.6
    bays = [(bx0, DOORS[0][0], 2), (DOORS[0][1], DOORS[1][0], 6), (DOORS[1][1], bx1, 2)]
    lower, posts = [], {}
    for a, b, n in bays:
        c = [a + (b - a) * k / n for k in range(n + 1)]
        for k, x in enumerate(c): posts[round(x, 3)] = 0.1 if (k in (0, n) and x not in (bx0, bx1)) else 0.062
        lower += list(zip(c, c[1:]))
    upper = lower + DOORS
    F0 = Z + 0.03
    for x, w in posts.items():
        w0 = x + (w / 2 if x == bx0 else -w / 2 if x == bx1 else 0)
        ext.bar(eased(w, 0.15), lambda u, v, a, w0=w0: (w0 + u, a, F0 + v), 0.0, 3.75, BRONZEC, BRONZE, (3.2,))

    def across(x0, x1, y, h, d=0.138, z=F0 - 0.006):
        ext.bar(eased(h, d), lambda u, v, a: (a, y + u, z + v), x0, x1, BRONZEC, BRONZE)
    across(bx0, bx1, 3.685, 0.13); across(bx0, bx1, 2.45, 0.1)
    for a, b, _ in bays: across(a, b, 0.07, 0.14)
    for d0, d1 in DOORS:
        # The operator: a long box inside the bar over the doors, the eye that sees you coming, the track in the floor.
        ext.box(d0 - 1.45, d1 + 1.45, 2.29, 2.5, Z - 0.34, Z - 0.13, BRONZEC, BRONZE, skip='')
        across(d0, d1, 2.34, 0.12)
        m = (d0 + d1) / 2
        ext.box(m - 0.13, m + 0.13, 2.31, 2.375, F0 - 0.01, F0 + 0.055, 0x17181a, RUBBER, skip='k')
        ext.grid(lambda x, z: (x, 0.045, z), [d0 - 1.45, d1 + 1.45], [Z - 0.3, Z - 0.13], 0x8f9294, GALV, (0, 1, 0))
        ext.grid(lambda x, z: (x, 0.045, z), [d0, d1], [Z - 0.13, Z + 0.06], 0x9a9c9d, GALV, (0, 1, 0))
    # Glass. Real panes sit a little crooked and bow a little: each leans its own way.
    rnd = random.Random(77)
    for cells, y0, y1 in ((lower, 0.14, 2.4), (upper, 2.5, 3.62)):
        for a, b in cells:
            tx, ty, bow = rnd.uniform(-0.006, 0.006), rnd.uniform(-0.005, 0.007), rnd.uniform(0.002, 0.006)
            ns = [(tx + sx * bow, ty + sy * bow, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            gl.face([(a, y0, Z - 0.05), (b, y0, Z - 0.05), (b, y1, Z - 0.05), (a, y1, Z - 0.05)], 0x8fa3aa, 0.5, (0, 0, 1), ns)


def walk(ext):
    Z, W, y = SBZ, SEW, 0.03
    flat = lambda x, z: (x, y, z)
    ext.grid(flat, [W, W + 1.5, SW + 1.35], [0, 0.35, 1.2, 3.85], CONC, CONCRETE, (0, 1, 0))
    ext.grid(flat, [-1.35, 0.6, 3.5, 6.5, 11.5, 16.5, 19.5, W - 0.6, W], [Z, Z + 0.5, Z + 1.4, Z + 2.4, Z + 4.05], CONC, CONCRETE, (0, 1, 0))
    ext.grid(flat, [-1.35, -0.3, 0], [-SD, -2, Z], CONC, CONCRETE, (0, 1, 0))
    # The kerb, a lighter line flush with the lot, with a face where it stands above it.
    K = 0xc0bcb1

    def kerb(x0, x1, z0, z1, n):
        t = y + 0.006
        ext.grid(lambda x, z: (x, t, z), [x0, x1], [z0, z1], K, CONCRETE, (0, 1, 0))
        a, b = ((x0, z1), (x1, z1)) if n[1] > 0 else ((x1, z0), (x1, z1)) if n[0] > 0 else ((x0, z0), (x0, z1))
        ext.face([(a[0], 0, a[1]), (b[0], 0, b[1]), (b[0], t, b[1]), (a[0], t, a[1])], K, CONCRETE, (n[0], 0, n[1]))
    kerb(-1.5, W + 0.15, Z + 4.05, Z + 4.2, (0, 1)); kerb(W, SW + 1.5, 3.85, 4.0, (0, 1))
    kerb(W, W + 0.15, 4.0, Z + 4.05, (1, 0)); kerb(-1.5, -1.35, -SD, Z + 4.05, (-1, 0)); kerb(SW + 1.35, SW + 1.5, 0, 3.85, (1, 0))
    # The studded mats where the crossings meet the walk.
    for d0, d1 in DOORS: ext.grid(lambda x, z: (x, y + 0.008, z), [d0 - 0.4, d1 + 0.4], [Z + 2.55, Z + 3.2], 0xb98f2c, DOMES, (0, 1, 0))
    # (The middle of each entrance falls between two of them; the same numbers as POSTS in pardonsSite.ts.)
    for k in range(10): ext.tube(1.75 + k * 13 / 6, Z + 3.7, 0.15, y, 1.04, 0xb92026, SLEEVE, 14, dome=0.12)


def walls(ext, cmu):
    W, A = SEW, ANNEX

    def q(p, n, c=1.0, h=CMU): cmu.face(p, h, c, n)
    q([(W, 0, 0), (SW, 0, 0), (SW, SH, 0), (W, SH, 0)], (0, 0, 1))
    q([(SW, 0, 0), (SW, 0, -SD), (SW, SH, -SD), (SW, SH, 0)], (1, 0, 0))
    q([(0, 0, -SD), (SW, 0, -SD), (SW, SH, -SD), (0, SH, -SD)], (0, 0, -1))
    q([(0, 0, -2), (0, 0, -SD), (0, SH, -SD), (0, SH, -2)], (-1, 0, 0))
    # The parapet's inner faces, the raised piece beside the entrance, the dock's walls.
    q([(W, 6.5, -0.3), (SW - 0.3, 6.5, -0.3), (SW - 0.3, SH, -0.3), (W, SH, -0.3)], (0, 0, -1), 0.5)
    q([(0.3, 6.5, -SD + 0.3), (SW - 0.3, 6.5, -SD + 0.3), (SW - 0.3, SH, -SD + 0.3), (0.3, SH, -SD + 0.3)], (0, 0, 1), 0.5)
    q([(0.3, 6.5, -2), (0.3, 6.5, -SD + 0.3), (0.3, SH, -SD + 0.3), (0.3, SH, -2)], (1, 0, 0), 0.5)
    q([(SW - 0.3, 6.5, -0.3), (SW - 0.3, 6.5, -SD + 0.3), (SW - 0.3, SH, -SD + 0.3), (SW - 0.3, SH, -0.3)], (-1, 0, 0), 0.5)
    q([(W, SH, 0), (W + 10, SH, 0), (W + 10, 7.9, 0), (W, 7.9, 0)], (0, 0, 1), 0.75, CMU2)
    q([(W, 6.5, -0.6), (W + 10, 6.5, -0.6), (W + 10, 7.9, -0.6), (W, 7.9, -0.6)], (0, 0, -1), 0.75, CMU2)
    q([(W + 10, 6.7, 0), (W + 10, 6.7, -0.6), (W + 10, 7.9, -0.6), (W + 10, 7.9, 0)], (1, 0, 0), 0.75, CMU2)
    zb = -SD - A['d']
    q([(A['x0'], 0, zb), (A['x1'], 0, zb), (A['x1'], A['h'], zb), (A['x0'], A['h'], zb)], (0, 0, -1), 0.5)
    for x, n in ((A['x0'], -1), (A['x1'], 1)): q([(x, 0, zb), (x, 0, -SD), (x, A['h'], -SD), (x, A['h'], zb)], (n, 0, 0), 0.5)
    n0 = len(ext.f)
    coping(ext, (0, SW, -SD, 0), SH)
    # It stops where the entrance block starts: the run up the east side at the block's back, the run along the front inside it.
    for i in range(n0, len(ext.f)):
        pts, *rest = ext.f[i]
        if min(p[2] for p in pts) < -SD + 1: pts = [(x, y, -2.0) if x < 1 and z > -1 else (x, y, z) for x, y, z in pts]
        else: pts = [(W - 1.0, y, z) if x < 1 else (x, y, z) for x, y, z in pts]
        ext.f[i] = (pts, *rest)
    coping(ext, (W, W + 10, -0.6, 0), 8.0, 0.28)
    # The roof and what stands on it.
    top = lambda x, z: (x, 6.6, z)
    ext.grid(top, [0.3, W], [-SD + 0.3, -2], 0x8f9190, ROOF, (0, 1, 0)); ext.grid(top, [W, SW - 0.3], [-SD + 0.3, -0.3], 0x8f9190, ROOF, (0, 1, 0))
    U = 0xb9bbb7
    for ux, uz in ((37, -9.5), (52, -13), (66, -9)):
        ext.box(ux, ux + 4.6, 6.6, 6.95, uz, uz + 2.3, 0x7d7f7d, GALV, skip='bt')
        ext.box(ux - 0.05, ux + 4.65, 6.95, 8.65, uz - 0.05, uz + 2.35, U, LOUVRE, skip='bt')
        ext.box(ux - 0.09, ux + 4.69, 8.65, 8.74, uz - 0.09, uz + 2.39, U, GALV, skip='')
        ext.box(ux + 4.65, ux + 5.35, 7.4, 8.5, uz + 0.3, uz + 2.0, 0xa9aba7, GALV, skip='l')
        for fx in (1.25, 3.2):
            ext.tube(ux + fx, uz + 1.15, 0.62, 8.74, 8.92, 0x9b9d9a, GALV, 12, top=False)
            ext.face([(ux + fx + 0.6 * cos(2 * pi * i / 12), 8.88, uz + 1.15 + 0.6 * sin(2 * pi * i / 12)) for i in range(12)], 0x2b2d2f, LOUVRE, (0, 1, 0))
    for vx, vz, r, h in ((45, -24, 0.3, 0.55), (71, -26, 0.3, 0.55), (14, -30, 0.3, 0.55), (26, -44, 0.3, 0.55), (62, -48, 0.3, 0.55)):
        ext.tube(vx, vz, r, 6.6, 6.6 + h, 0x9ea09d, GALV, 8)
        ext.tube(vx, vz, r * 1.6, 6.66 + h, 6.8 + h, 0xa9aba8, GALV, 8, r1=r * 0.9)
    ext.tube(30, -6, 0.04, 6.6, 12.6, 0xc4c6c4, GALV, 6)
    # Lamps down the walls, one every twelve metres (pardonsOutside.ts washes the block under each).
    for x in (28, 40, 52, 64, 76): lamp(ext, x, 5.1, 0, 0, 1)
    for x in (4, 16, 28, 40, 52): lamp(ext, x, 5.1, -SD, 0, -1)
    for k in range(5): lamp(ext, SW, 5.1, -4 - 12 * k, 1, 0)
    for k in range(1, 5): lamp(ext, 0, 5.1, -4 - 12 * k, -1, 0)

    # Rain: a head under the coping, a square pipe down the block, a shoe at the foot. Two straps.
    def spout(x, z, n):
        f = lambda a, b: (min(z + a * n, z + b * n), max(z + a * n, z + b * n))
        D, bk = 0xa7a9a7, 'k' if n > 0 else 'f'
        ext.box(x - 0.17, x + 0.17, 6.1, 6.42, *f(0, 0.2), D, GALV, skip=bk)
        ext.box(x - 0.055, x + 0.055, 0.22, 6.1, *f(0.02, 0.12), D, GALV, skip=bk + 'tb')
        ext.box(x - 0.055, x + 0.055, 0.12, 0.24, *f(0.02, 0.24), D, GALV, skip=bk)
        for y in (1.6, 4.3): ext.box(x - 0.09, x + 0.09, y, y + 0.05, *f(0, 0.13), D, GALV, skip=bk + 'b')
    for x in (34.5, 46.5, 58.5, 70.5): spout(x, 0, 1)
    for x in (10.5, 22.5, 34.5, 49.0): spout(x, -SD, -1)
    # The front's west end: an overhead door, a steel door, the meter and its pipe, two vents.
    ext.grid(lambda x, y: (x, y, 0.03), [73, 77], [0, 0.6, 3.3, 3.9], 0xdcdbd5, RIB, (0, 0, 1))
    ext.box(73, 77, 0, 0.09, 0.02, 0.07, 0x1d1e20, RUBBER, skip='bk')
    for x in (72.86, 77.0): ext.box(x, x + 0.14, 0, 4.0, 0, 0.11, 0x76797b, GALV, skip='bk', r=0.012)
    ext.box(72.86, 77.14, 3.9, 4.12, 0, 0.2, 0x76797b, GALV, skip='k', r=0.02)
    door(ext, 61, 0, 1, 0x7f858b)
    ext.box(59.4, 59.95, 1.1, 2.05, 0, 0.2, 0x8b8f90, GALV, skip='k', r=0.012)
    ext.box(59.64, 59.71, 2.05, 6.6, 0.01, 0.08, 0x8b8f90, GALV, skip='kbt')
    for x in (31, 43): ext.box(x, x + 0.9, 5.55, 6.05, 0, 0.05, 0xa4a6a2, LOUVRE, skip='k')


def door(s, x, z, n, hex_, y=0.0):
    """A steel door a metre wide in its frame: leaf, bar handle, kick plate, a drip cap over it."""
    f = lambda a, b: (min(z + a * n, z + b * n), max(z + a * n, z + b * n))
    bk, H, FR = 'k' if n > 0 else 'f', 2.15, 0x5f6468
    for a in (x - 0.07, x + 1.0): s.box(a, a + 0.07, y, y + H + 0.07, *f(0, 0.07), FR, GALV, skip=bk + 'b', r=0.008)
    s.box(x, x + 1, y + H, y + H + 0.07, *f(0, 0.066), FR, GALV, skip=bk)
    s.box(x - 0.1, x + 1.1, y + H + 0.1, y + H + 0.13, *f(0, 0.12), FR, GALV, skip=bk)
    zf, zk = z + 0.03 * n, z + 0.034 * n
    s.grid(lambda a, b: (a, b, zf), [x, x + 1], [y, y + 0.27, y + 1.9, y + H], hex_, SLEEVE, (0, 0, n))
    s.grid(lambda a, b: (a, b, zk), [x + 0.05, x + 0.95], [y + 0.03, y + 0.26], 0x9ea2a4, GALV, (0, 0, n))
    s.box(x + 0.09, x + 0.14, y + 0.98, y + 1.12, *f(0.03, 0.09), 0xa9adaf, GALV, skip=bk)
    s.box(x + 0.09, x + 0.22, y + 1.03, y + 1.06, *f(0.08, 0.1), 0xa9adaf, GALV, skip='')


def dock():
    s = Shape(); A = ANNEX; zb = -SD - A['d']; x0, x1, h = A['x0'], A['x1'], A['h']
    ring_of(s, (x0, x1, zb, -SD), [((0.0, h - 0.12, 0, -1), (0.05, h - 0.12, 0, -1)), ((0.05, h - 0.12, 1, 0), (0.05, h + 0.09, 1, 0)),
                                   ((0.05, h + 0.09, 0.7, 0.7), (0.03, h + 0.11, 0, 1)), ((0.03, h + 0.11, 0, 1), (-0.25, h + 0.08, 0, 1))], COPE, GALV)
    s.grid(lambda x, z: (x, h + 0.06, z), [x0 + 0.2, x1 - 0.2], [zb + 0.2, -SD], 0x8f9190, ROOF, (0, 1, 0))
    B = 0x232528
    pad = [1.0, 2.6, 4.26]
    for dx in A['doors']:
        zd, zf = zb - 0.012, zb - 0.5
        s.grid(lambda x, y: (x, y, zd), [dx - 1.36, dx, dx + 1.36], [1.2, 1.7, 3.6, 4.22], 0xd9d7cf, RIB, (0, 0, -1))
        s.box(dx - 0.35, dx + 0.35, 1.23, 1.3, zd - 0.05, zd, 0x55585a, GALV, skip='f')
        # The pads a trailer backs into, closing in toward the truck.
        for e in (-1, 1):
            a, b, c = dx + e * 1.36, dx + e * 1.88, dx + e * 1.72
            s.grid(lambda t, y: (a, y, zb - 0.5 * t), [0, 0.5, 1], pad, B, RUBBER, (-e, 0, 0))
            s.grid(lambda x, y: (x, y, zf), sorted((a, c)), pad, B, RUBBER, (0, 0, -1))
            s.grid(lambda t, y: (c + (b - c) * t, y, zf + 0.5 * t), [0, 0.2, 1], pad, B, RUBBER, (e, 0, -0.3))
            s.face([(a, 1.0, zb), (a, 1.0, zf), (c, 1.0, zf), (b, 1.0, zb)], B, RUBBER, (0, -1, 0))
            # A stripe up the pad to back in by, and the laminated bumper under it.
            xa, xb = sorted((dx + e * 1.47, dx + e * 1.56))
            s.grid(lambda x, y: (x, y, zf - 0.004), [xa, xb], [1.35, 3.95], 0xd8a72a, MATTE, (0, 0, -1))
            xa, xb = sorted((dx + e * 0.98, dx + e * 1.3))
            s.box(xa, xb, 0.68, 1.13, zb - 0.17, zb, 0x1b1c1d, LOUVRE, skip='f')
            s.box(xa - 0.03, xb + 0.03, 0.62, 0.68, zb - 0.12, zb, 0x66696b, GALV, skip='f')
        s.box(dx - 1.72, dx + 1.72, 4.2, 4.62, zf - 0.005, zb, B, RUBBER, skip='flr', r=0.05)
        for e in (-1, 1): s.face([(dx + e * 1.72, 4.2, zf), (dx + e * 1.88, 4.2, zb), (dx + e * 1.88, 4.62, zb), (dx + e * 1.72, 4.62, zf)], B, RUBBER, (e, 0, -0.3))
        s.face([(dx - 1.88, 4.62, zb), (dx + 1.88, 4.62, zb), (dx + 1.72, 4.62, zb - 0.45), (dx - 1.72, 4.62, zb - 0.45)], B, RUBBER, (0, 1, 0))
        # The leveller: a plate at the sill with its lip hanging down, hazard ends.
        s.box(dx - 0.95, dx + 0.95, 1.14, 1.2, zb - 0.1, zb, 0x6b6e6f, GALV, skip='f', r=0.01)
        s.box(dx - 0.9, dx + 0.9, 0.72, 1.14, zb - 0.075, zb - 0.02, 0x5c5f60, GALV, skip='ft', r=0.01)
        for e in (-1, 1):
            xa, xb = sorted((dx + e * 0.9, dx + e * 0.97)); s.box(xa, xb, 0.72, 1.2, zb - 0.08, zb, 0xd8a72a, SLEEVE, skip='f')
        lamp(s, dx, 4.85, zb, 0, -1)
    # Steel guards painted yellow at the foot of the wall, inside a hand's breadth of it.
    for x in (56.6, 62, 68, 73.4): s.tube(x, zb - 0.13, 0.085, 0.03, 1.0, 0xd2a024, SLEEVE, 7, dome=0.05)
    # Up to the staff door: a concrete stoop and two steps, a pipe rail.
    C, P = 0xb1ada3, 0xd2a024
    s.box(x1 - 2.6, x1 - 0.4, 0, 1.2, zb - 1.5, zb, C, CONCRETE, skip='bf', r=0.02)
    for i in (1, 2): s.box(x1 - 2.6, x1 - 1.8, 0, 1.2 - 0.4 * i, zb - 1.5 - 0.5 * i, zb - 1.0 - 0.5 * i, C, CONCRETE, skip='bf', r=0.02)
    door(s, x1 - 1.9, zb, -1, 0x7f858b, 1.2); lamp(s, x1 - 1.4, 3.8, zb, 0, -1)
    a, b, c = (x1 - 0.46, zb - 0.05), (x1 - 0.46, zb - 1.44), (x1 - 1.74, zb - 1.44)
    for y in (1.72, 2.2): s.rail([(x, y, z) for x, z in (a, b, c)], 0.024, P, SLEEVE, 5)
    for x, z in (a, b, c): s.rail([(x, 1.2, z), (x, 2.2, z)], 0.024, P, SLEEVE, 5)
    # The concrete the trailers stand on, and the pad under the bin and the pallets.
    pave = lambda x, z: (x, 0.034, z)
    s.grid(pave, [x0 - 1.0, 57, 63, 69, 75, x1 + 0.6], [zb - 9.0, zb - 1.5, zb - 0.4, zb], 0x9d998f, CONCRETE, (0, 1, 0))
    s.grid(pave, [45.6, x0 - 1.0], [-SD - 2.4, -SD - 0.2, -SD], 0x9d998f, CONCRETE, (0, 1, 0))
    s.grid(pave, [x0 - 1.0, x0], [zb, -SD], 0x9d998f, CONCRETE, (0, 1, 0))
    # The bin: pressed ribs, a lip, two plastic lids, pockets for the truck's forks, four feet.
    G = 0x2f5a3a; bx0, bx1, z0, z1 = 50.5, 52.5, -SD - 1.55, -SD - 0.3
    s.face([(bx0 + 0.02, 0.16, z0 + 0.2), (bx1 - 0.02, 0.16, z0 + 0.2), (bx1, 1.1, z0), (bx0, 1.1, z0)], G, SLEEVE, (0, -0.2, -1))
    for x, n in ((bx0, -1), (bx1, 1)): s.face([(x - 0.02 * n, 0.16, z0 + 0.2), (x - 0.02 * n, 0.16, z1), (x, 1.3, z1), (x, 1.1, z0)], G, SLEEVE, (n, 0, 0))
    for k in range(5):
        x = bx0 + 0.14 + k * 0.43
        s.face([(x - 0.045, 0.18, z0 + 0.15), (x + 0.045, 0.18, z0 + 0.15), (x + 0.045, 1.05, z0 - 0.035), (x - 0.045, 1.05, z0 - 0.035)], G, SLEEVE, (0, -0.2, -1))
        for e in (-1, 1): s.face([(x + e * 0.045, 0.18, z0 + 0.15), (x + e * 0.07, 0.18, z0 + 0.2), (x + e * 0.07, 1.05, z0 + 0.01), (x + e * 0.045, 1.05, z0 - 0.035)], G, SLEEVE, (e, 0, -0.6))
    s.box(bx0 - 0.03, bx1 + 0.03, 1.05, 1.12, z0 - 0.05, z0 + 0.03, G, SLEEVE, skip='f', r=0.012)
    for x, n in ((bx0, -1), (bx1, 1)): s.box(*sorted((x, x + 0.1 * n)), 0.5, 0.68, z0 + 0.25, z1 - 0.25, G, SLEEVE, skip='l' if n > 0 else 'r', r=0.012)
    for a, b in ((bx0 - 0.02, 51.49), (51.51, bx1 + 0.02)):
        s.face([(a, 1.13, z0 - 0.04), (b, 1.13, z0 - 0.04), (b, 1.33, z1), (a, 1.33, z1)], 0x26282a, RUBBER, (0, 1, -0.15))
        s.face([(a, 1.13, z0 - 0.04), (b, 1.13, z0 - 0.04), (b, 1.09, z0 - 0.05), (a, 1.09, z0 - 0.05)], 0x26282a, RUBBER, (0, 0, -1))
    for x in (bx0 + 0.2, bx1 - 0.2): s.box(x - 0.04, x + 0.04, 0.03, 0.18, z0 + 0.24, z0 + 0.4, 0x1b1c1d, RUBBER, skip='bt')
    # Three pallets.
    for k in range(3):
        y, j = 0.034 + k * 0.142, (0, 0.05, -0.03)[k]
        for i in range(3): s.box(46.2 + j, 47.4 + j, y, y + 0.118, -SD - 1.3 + i * 0.44, -SD - 1.18 + i * 0.44, 0x86694a, MATTE, skip='bt')
        for i in range(6):
            end = i in (0, 5)
            s.box(46.2 + j + i * 0.216, 46.32 + j + i * 0.216, y + 0.118, y + 0.142, -SD - 1.31, -SD - 0.29, 0x9b7b55, MATTE, skip='bf' + ('' if k == 2 or end else 't') + ('' if end else 'lr'))
    return s


def objects(font, coll):
    """The four parts as objects, and how many triangles each has."""
    ext, cmu, gl = Shape(), Shape(), Shape()
    front(ext, gl, font); walk(ext); walls(ext, cmu)
    parts = dict(pd_ext=ext, pd_cmu=cmu, pd_glass=gl, pd_dock=dock())
    shade = shader_of([parts['pd_ext'], parts['pd_cmu'], parts['pd_dock']])
    obs = {n: s.to_object(n, coll, shade if n in ('pd_ext', 'pd_dock') else None) for n, s in parts.items()}
    return obs, {n: s.tris() for n, s in parts.items()}
