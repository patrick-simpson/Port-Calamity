# Postponement Hall's walls, Quorum Square in front of it, and three brick buildings of the streets round about: the library, the flats, the fire station.
#
#   blender --factory-startup --no-window-focus --python tools/blender/downtown3.py [-- flags]
#       --no-bake     leave the occlusion atlas alone          --no-export   write no glb
#       --look        render close-ups to shots/blender/dt3_*  --only=a,b    just those renders      --lods   the middle level too
#       --just=lb,ap  build only those, for a look (never with an export)
#
# Writes public/models/downtown3.glb (th_0..2 the hall, sq_0..2 the square: near, mid and far; fl_0 its flowers, sh_2 what throws its shadow), downtown3_far.glb (phones:
# levels 1 and 2, and fl_1), with lb_0..2, ap_0..2 and fs_0..2 in both, and downtown3_o.webp (R occlusion, G the lamplight on walls and walks at night, square root; _l the same at half size; _p and _k the same two for the three brick buildings).
# The square's colour sheet is painted by downtown3_sheet.py: run that first. The hall wears the sheet of downtown2_sheet.py.
#
# The mesh kit, the bake and the writer are downtown2.py's, read as text and run once for each sheet. The clock tower is buildings.py's ph(), taken
# as it is (its place, size and shape are not this file's to change): only its bricks take the hall's own.
#
# Frames: x left to right for someone facing the front, y up, z out of the front; metres. The hall's origin is its front left corner at the ground
# (40 x 24 m, the middle bays 1.5 m proud); the square's is the middle of the bandstand, x east and z south.
# The contract with src/world/downtown3.ts is downtown2.py's (uv, uv1, alpha); alpha 0.6 is a clock dial. LAMPS, TREES and the bandstand's
# numbers are repeated there.
# After an export: node tools/models/check.mjs downtown3 downtown3_far

import bpy, sys, os, json, time
from math import sin, cos, pi, radians, degrees, sqrt, atan2, hypot

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, 'downtown2.py'), encoding='utf8').read(); _src = _src[:_src.index('\ntry: main()')]
# Coarser steps than downtown2's, all finer than the eye: a quarter of a texel on both sheets, ten bits of colour. The file packs smaller.
for _a, _b in (('np.round(U * 16384) / 16384', 'np.round(U * 8192) / 8192'), ('(np.clip(A, 0, 1) * 65535 + 0.5).astype(np.uint16)', '(np.round(np.clip(A, 0, 1) * 8192) / 8192 * 65535 + 0.5).astype(np.uint16)'),
               ('(np.clip(c, 0, 1) * 65535 + 0.5).astype(np.uint16)', '(np.round(np.clip(c, 0, 1) * 1023) / 1023 * 65535 + 0.5).astype(np.uint16)')):
    assert _a in _src; _src = _src.replace(_a, _b)
exec(compile(_src, 'downtown2.py', 'exec'), globals())                                            # the hall's kit: this file's own names
_sq = {'__file__': os.path.join(HERE, 'downtown2.py'), '__name__': 'sq'}; exec(compile(_src, 'downtown2.py', 'exec'), _sq)      # the square's


def square_sheet():
    s = open(os.path.join(HERE, 'downtown3_sheet.py'), encoding='utf8').read(); d = {}; exec(s[s.index('REG = {'):s.index('COL = ')], d); return d['REG'], d['CELL']


_r, _c = square_sheet()
_sq.update(REG=_r, CELL=_c, SN=1024, SV=1024, PAD=4, FIT=set(), STRETCH=set(), STEP={'paver': 0.2, 'slab': 1.6, 'roof': 0.5},
           MEAN={'paver': 0x845748, 'slab': 0xb6b0a4, 'granite': 0xa5a199, 'mulch': 0x402c1f, 'hedge': 0x2b3e1c, 'board': 0xd9d5ca, 'roof': 0x405a4c, 'wood': 0x805433})
SM = _sq['M']

# What is turned or clipped round is shaded round, however few sides it has: each such piece takes a number of its own, and soften() smooths the
# edges between faces of one number. ROUND is a post (its rings stay crisp), ROUND + BALL is round every way.
ROUND, BALL = 1000, 10 ** 6; _count = [0]


def rounded(m, start, every=False):
    """Give the faces written since `start` one number."""
    _count[0] += 1
    for i in range(start, len(m.g)): m.g[i] = ROUND + _count[0] + (BALL if every else 0)


for _K in (M, SM):
    def _wrap(K, lathe=_K.lathe, ball=_K.ball):
        def turned(s, cx, cz, prof, reg, *a, **k): i = len(s.g); lathe(s, cx, cz, prof, reg, *a, **k); rounded(s, i, reg in ('hedge', LAMP))
        def globe(s, *a, **k): i = len(s.g); ball(s, *a, **k); rounded(s, i, True)
        K.lathe, K.ball = turned, globe
    _wrap(_K)


def soften(ob):
    """Smooth the round pieces, and give their corners one shade of occlusion where faces meet."""
    me = ob.data; bm = bmesh.new(); bm.from_mesh(me); g = bm.faces.layers.int['grp']; col = bm.loops.layers.float_color['Col']; ty = bm.faces.layers.int['tiny']
    for e in bm.edges:
        if len(e.link_faces) != 2: continue
        a, b = e.link_faces
        if a[g] >= ROUND and a[g] == b[g] and e.calc_face_angle(4) < radians(95) and (a[g] > BALL or abs(a.normal.z - b.normal.z) < 0.03): e.smooth = True
    for v in bm.verts:
        by = {}
        for l in v.link_loops:
            if l.face[g] >= ROUND and l.face[ty] and l[col][3] > 0.99: by.setdefault(l.face[g], []).append(l)
        for ls in by.values():
            if len(ls) > 1:
                c = [sum(l[col][k] for l in ls) / len(ls) for k in range(4)]
                for l in ls: l[col] = c
    bm.to_mesh(me); bm.free(); me.update()

PLAN['th'] = [(0, 40, 0, 24), (14, 26, -1.5, 0)]

# ── The hall ─────────────────────────────────────────────────────────────────────────────────────────────────────────

W_, D_, PV0, PV1, PVZ = 40.0, 24.0, 14.0, 26.0, 1.5
RED, DEEP, TERRA, LEAD, ROCK, SAND = tint('rbrick', 0x7e4a3e), tint('rbrick', 0x65392f), tint('rbrick', 0x8b5a48), 0x8d908e, tint('ashlar', 0xa39a90), tint('stone', 0xa48b78)
TRIM = 0xe9e5da
Y1, YB, YB2, YS, YS2, YC = 1.55, 6.1, 6.6, 12.3, 12.8, 15.3       # base, belt, its top, the white course, its top, the cornice
ARCHES = (16.4, 20.0, 23.6); COLX = (18.2, 21.8); RECESS = 0.5
FP = [(0, 0), (PV0, 0), (PV0, PVZ), (PV1, PVZ), (PV1, 0), (W_, 0), (W_, -D_), (0, -D_)]


def apts(xc, yc, r, n, a0=0.0, a1=180.0): return [(xc + r * cos(radians(a0 + (a1 - a0) * i / n)), yc + r * sin(radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def seg(m, big=12): return (big, 7, 4)[m.lod]


def spandrel(m, xc, yc, r, ytop, z, reg, col):
    """The wall round an arch's head, in the rectangle that was left out for it."""
    p = apts(xc, yc, r, seg(m))
    for (xa, ya), (xb, yb) in zip(p, p[1:]): m.poly([(xa, ya, z), (xb, yb, z), (xb, ytop, z), (xa, ytop, z)], reg, (0, 0, 1), None, 0, col)


def intrados(m, xc, y0, yc, r, z, d, reg, col, sill=True):
    p = apts(xc, yc, r, seg(m)); u = 0
    for (xa, ya), (xb, yb) in zip(p, p[1:]):
        l = hypot(xb - xa, yb - ya); m.poly([(xa, ya, z), (xb, yb, z), (xb, yb, z - d), (xa, ya, z - d)], reg, (xc - (xa + xb) / 2, yc - (ya + yb) / 2, 0), [(0, u), (0, u + l), (d, u + l), (d, u)], 0, col); u += l
    for k in (-1, 1): m.poly([(xc + k * r, y0, z), (xc + k * r, yc, z), (xc + k * r, yc, z - d), (xc + k * r, y0, z - d)], reg, (-k, 0, 0), None, 0, col)
    if sill: m.poly([(xc - r, y0, z), (xc + r, y0, z), (xc + r, y0, z - d), (xc - r, y0, z - d)], 'stone', (0, 1, 0), None, 0, SAND)


def ring(m, xc, yc, r0, r1, z0, z1, reg, col=None, a=0.0, n=None, a0=0.0, a1=180.0, inner=True):
    """A raised band round an arch: its face and its two edges."""
    n = n or seg(m); p, q = apts(xc, yc, r0, n, a0, a1), apts(xc, yc, r1, n, a0, a1); u = 0
    for i in range(n):
        l = r1 * radians((a1 - a0) / n); (ax, ay), (bx, by), (cx, cy), (dx, dy) = p[i], p[i + 1], q[i + 1], q[i]
        m.poly([(ax, ay, z1), (bx, by, z1), (cx, cy, z1), (dx, dy, z1)], reg, (0, 0, 1), [(0, u), (0, u + l), (r1 - r0, u + l), (r1 - r0, u)], a, col)
        if m.lod: u += l; continue
        out = ((cx + dx) / 2 - xc, (cy + dy) / 2 - yc, 0)
        m.poly([(dx, dy, z0), (cx, cy, z0), (cx, cy, z1), (dx, dy, z1)], reg, out, None, a, col)
        if inner and m.lod == 0: m.poly([(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)], reg, (-out[0], -out[1], 0), None, a, col)
        u += l


def win(m, x, y0, w, h, lit, z=0.0, d=0.2, tr=0.24, sill=True):
    """A tall sash under a clear transom, in a hole already cut."""
    x0, x1, y1 = x - w / 2, x + w / 2, y0 + h; yt = y1 - h * tr if tr else y1
    if m.lod == 2: m.qz(x0, x1, y0, y1, z + 0.02, TRIM); m.pane(x0 + 0.1, x1 - 0.1, y0 + 0.1, y1 - 0.1, z + 0.05, lit); return
    m.reveal(x0, x1, y0, y1, d, 'rbrick', col=DEEP, z=z, skip='b'); m.poly([(x0, y0, z), (x1, y0, z), (x1, y0, z - d), (x0, y0, z - d)], 'stone', (0, 1, 0), None, 0, SAND); zp = z - d; t = 0.085
    m.pane(x0 + t * 0.5, x1 - t * 0.5, y0 + t * 0.5, y1 - t * 0.5, zp, lit); ym = (y0 + yt) / 2
    if sill: m.box(x0 - 0.12, x1 + 0.12, y0 - 0.19, y0, z, z + 0.12, 'stone', col=SAND, skip='kb' if m.lod == 0 else 'kblr')
    if m.lod == 1:
        m.frame(x0, x1, y0, y1, zp, zp + 0.05, t + 0.02, TRIM, flat=True)
        with m.small():
            if tr: m.qz(x0 + t, x1 - t, yt - 0.055, yt + 0.055, zp + 0.06, TRIM, 1)
            m.qz(x0 + t, x1 - t, ym - 0.035, ym + 0.035, zp + 0.045, TRIM, 1); m.qz(x - 0.02, x + 0.02, y0 + t, yt, zp + 0.035, TRIM, 1)
        return
    m.frame(x0, x1, y0, y1, zp, zp + 0.13, t, TRIM)
    with m.small():
        if tr: m.box(x0 + t, x1 - t, yt - 0.06, yt + 0.06, zp, zp + 0.12, TRIM, 1, skip='klr')
        for lo, hi, zz in ((y0 + t, ym + 0.03, zp + 0.045), (ym - 0.03, yt - (0.06 if tr else t), zp + 0.085)):
            m.frame(x0 + t, x1 - t, lo, hi, zp, zz, 0.05, TRIM, flat=True); m.qz(x - 0.013, x + 0.013, lo + 0.05, hi - 0.05, zz - 0.01, TRIM, 1)


def awin(m, x, y0, ys, r, lit, z=0.0, d=0.25, cols=2, reg='rbrick', col=None):
    """A round-headed window: a fan of clear glass over a transom, and tall lights below."""
    if m.lod == 2:
        m.qz(x - r, x + r, y0, ys, z + 0.02, TRIM); m.poly([(a, b, z + 0.02) for a, b in apts(x, ys, r, 6)], TRIM, (0, 0, 1))
        m.pane(x - r + 0.12, x + r - 0.12, y0 + 0.1, ys - 0.08, z + 0.05, lit); m.poly([(a, b, z + 0.05) for a, b in apts(x, ys + 0.08, r - 0.14, 6)], GLASS, (0, 0, 1), None, 0.7 if lit else 0.2); return
    intrados(m, x, y0, ys, r, z, d, reg, col or DEEP); zp = z - d; t = 0.11; n = seg(m, 14)
    m.pane(x - r + 0.05, x + r - 0.05, y0 + 0.05, ys - 0.05, zp, lit); m.poly([(a, b, zp) for a, b in apts(x, ys + 0.05, r - 0.05, n)], GLASS, (0, 0, 1), None, 0.7 if lit else 0.2)
    f = 0.13 if m.lod == 0 else 0.05; zf = zp + f
    ring(m, x, ys, r - t, r, zp, zf, TRIM, n=n, inner=m.lod == 0)
    for k in (-1, 1): m.box(min(x + k * r, x + k * (r - t)), max(x + k * r, x + k * (r - t)), y0, ys, zp, zf, TRIM, skip='ktb' + ('l' if k < 0 else 'r'))
    m.box(x - r + t, x + r - t, y0, y0 + t, zp, zf, TRIM, skip='kblr'); m.box(x - r + t, x + r - t, ys - 0.1, ys + 0.1, zp, zf + 0.03, TRIM, skip='klr' if m.lod == 0 else 'klrtb')
    yt = y0 + (ys - y0) * 0.7
    with m.small():
        for i in range(1, cols): xx = x - r + 2 * r * i / cols; m.box(xx - 0.05, xx + 0.05, y0 + t, ys - 0.1, zp, zf - 0.02, TRIM, 1, skip='ktb' if m.lod == 0 else 'ktblr')
        m.box(x - r + t, x + r - t, yt - 0.045, yt + 0.045, zp, zf - 0.01, TRIM, 1, skip='klr' if m.lod == 0 else 'klrtb')
        for i in range(cols):
            a, b = x - r + 2 * r * i / cols + 0.05, x - r + 2 * r * (i + 1) / cols - 0.05; c = (a + b) / 2; m.qz(c - 0.014, c + 0.014, y0 + t, ys - 0.1, zp + 0.04, TRIM, 1); m.qz(a, b, (y0 + yt) / 2 - 0.025, (y0 + yt) / 2 + 0.025, zp + 0.045, TRIM, 1)
        for a in (45, 90, 135): m.bar((x, ys + 0.1, zp + 0.03), (x + (r - t) * cos(radians(a)), ys + (r - t) * sin(radians(a)), zp + 0.03), 0.03, TRIM) if m.lod == 0 else m.poly([(x - 0.02, ys + 0.1, zp + 0.03), (x + 0.02, ys + 0.1, zp + 0.03), (x + (r - t) * cos(radians(a)) + 0.02, ys + (r - t) * sin(radians(a)), zp + 0.03), (x + (r - t) * cos(radians(a)) - 0.02, ys + (r - t) * sin(radians(a)), zp + 0.03)], TRIM, (0, 0, 1), None, 1)


def lintel(m, x, w, y, h, z=0.0):
    """A flat arch of soldier bricks, wider at the top, with a deeper key."""
    if m.lod == 2: return
    b, t = w / 2, w / 2 + h * 0.42; p = [(x - b, y), (x + b, y), (x + t, y + h), (x - t, y + h)]; o = 0.035
    m.poly([(a, c, z + o) for a, c in p], 'rbrick', (0, 0, 1), [(c * 1.0, a) for a, c in p], 0, TERRA)
    if m.lod == 0:
        for (ax, ay), (bx, by) in zip(p, p[1:] + p[:1]): m.poly([(ax, ay, z), (bx, by, z), (bx, by, z + o), (ax, ay, z + o)], 'rbrick', (by - ay, -(bx - ax), 0), None, 0, TERRA)
        m.poly([(x - 0.1, y - 0.03, z + 0.07), (x + 0.1, y - 0.03, z + 0.07), (x + 0.16, y + h + 0.05, z + 0.07), (x - 0.16, y + h + 0.05, z + 0.07)], 'stone', (0, 0, 1), None, 0, SAND)
        for k in (-1, 1): m.poly([(x + k * 0.1, y - 0.03, z), (x + k * 0.1, y - 0.03, z + 0.07), (x + k * 0.16, y + h + 0.05, z + 0.07), (x + k * 0.16, y + h + 0.05, z)], 'stone', (k, 0, 0), None, 0, SAND)


def courses(m, x0, x1, holes, z=0.0):
    """The ground floor's brick, laid in raised bands with a groove between."""
    if m.lod == 2: return []
    y = 1.76; over = []
    while y < YB - 0.2:
        yb = min(y + 0.46, YB); x = x0
        for h in sorted([h for h in holes if h[2] < yb and h[3] > y]) + [(x1, x1, 0, 0)]:
            a, b = x, h[0]; x = max(x, h[1])
            if b - a < 0.08: continue
            if m.lod == 0:
                over.append((a, b, y, yb)); m.qz(a, b, y, yb, z + 0.05, 'rbrick', 0, RED)
                for yy, ny in ((y, -1),): m.poly([(a, yy, z), (b, yy, z), (b, yy, z + 0.05), (a, yy, z + 0.05)], 'rbrick', (0, ny, 0), None, 0, RED if ny > 0 else DEEP)
                for xx, k in ((a, -1), (b, 1)): m.poly([(xx, y, z), (xx, yb, z), (xx, yb, z + 0.05), (xx, y, z + 0.05)], 'rbrick', (k, 0, 0), None, 0, RED)
            elif yb < YB - 0.05: m.qz(a, b, yb, yb + 0.1, z + 0.012, 'rbrick', 0, tint('rbrick', 0x4a2a23))
        y += 0.56
    return over


def oculus(m, x, y, r, z=0.0):
    n = (14, 8, 8)[m.lod]; m.poly([(a, b, z + 0.03) for a, b in apts(x, y, r * 0.88, n, 0, 360)[:-1]], GLASS, (0, 0, 1), None, 0.2)
    ring(m, x, y, r * 0.86, r + 0.17, z, z + 0.1, TRIM, n=n, a0=0, a1=360)
    if m.lod == 0:
        with m.small(): m.qz(x - 0.018, x + 0.018, y - r * 0.86, y + r * 0.86, z + 0.05, TRIM, 1); m.qz(x - r * 0.86, x + r * 0.86, y - 0.018, y + 0.018, z + 0.05, TRIM, 1)


def facade(m, L, xs, seed, door=None, first=1.5, ends=(True, True), plain=False):
    """One side in its own frame: windows at xs on every floor. door: the bay with a door in it. ends: a brick pier at each corner."""
    lod = m.lod; lit = lambda i, f: rnd(seed, i, f) < 0.42
    bw = [(x - 0.5, x + 0.5, 0.42, 1.12) for i, x in enumerate(xs) if i != door]; w1 = [(x - first / 2, x + first / 2, 2.55, 5.1) for i, x in enumerate(xs) if i != door]; w2 = [(x - 0.72, x + 0.72, 7.55, 10.95) for x in xs]
    dr = [(xs[door] - 1.0, xs[door] + 1.0, 0.0, 4.6)] if door is not None else []; cut = lod < 2; dc = [(dr[0][0], dr[0][1], 0.0, 4.6)] if dr else []
    m.wall(0, L, -0.3, Y1, (bw + dc) if lod == 0 else dc if cut else [], 'ashlar', 0.1, 0, ROCK); m.wall(0, L, YB, YC, w2 if cut else [], 'rbrick', 0, 0, RED)
    for a, b, c, d in bw:
        if lod == 0: m.reveal(a, b, c, d, 0.24, 'ashlar', col=ROCK, z=0.1); m.pane(a, b, c, d, -0.12, False); m.frame(a, b, c, d, -0.12, -0.08, 0.06, TRIM, flat=True)
        else: m.pane(a, b, c, d, 0.13, False)
    pad = [(a - 0.26, b + 0.26, d - 0.02, d + 0.5) for a, b, c, d in w1]
    m.wall(0, L, Y1, YB, w1 + dc + courses(m, 0, L, w1 + pad + [(a - 0.3, b + 0.3, c, d + 0.3) for a, b, c, d in dc]) if cut else [], 'rbrick', 0, 0, RED)
    for i, (a, b, c, d) in enumerate(w1): x = (a + b) / 2; win(m, x, c, b - a, d - c, lit(i, 1)); lintel(m, x, b - a, d, 0.46)
    for i, x in enumerate(xs):
        win(m, x, 7.55, 1.44, 3.4, lit(i, 2)); lintel(m, x, 1.44, 10.95, 0.42)
        if not (plain and lod == 1): ring(m, x, 10.95, 0.98, 1.24, 0, 0.09, 'rbrick', TERRA, inner=False); ring(m, x, 10.95, 1.24, 1.34, 0, 0.14, 'rbrick', DEEP) if lod == 0 else None
        if not plain: oculus(m, x, 14.05, 0.4)
        elif lod < 2: m.box(x - 0.62, x + 0.62, 13.75, 14.35, 0, 0.05, 'rbrick', 0, TERRA, skip='k'); m.pane(x - 0.5, x + 0.5, 13.84, 14.26, 0.055, False)
    # the arches stand on a corbelled band that runs from window to window
    if lod < 2:
        e = [0] + [v for x in xs for v in (x - 1.24 if True else x, x + 1.24)] + [L]
        for a, b in zip(e[::2], e[1::2]):
            if b - a < 0.1: continue
            for ya, yb, o in (((10.62, 10.74, 0.05), (10.74, 10.86, 0.1), (10.86, 10.98, 0.15)) if lod == 0 else ((10.62, 10.98, 0.11),)): m.box(a, b, ya, yb, 0, o, 'rbrick', 0, DEEP, skip='kt' if lod == 0 else 'ktlr')
    for k, on_ in enumerate(ends):
        if not on_ or lod == 2: continue
        a, b = ((-0.14, 1.15), (L - 1.15, L + 0.14))[k]
        for ya, yb in ((YB2 - 0.05, YS + 0.05), (YS2 - 0.05, YC + 0.02)): m.box(a, b, ya, yb, 0, 0.14, 'rbrick', 0, RED, skip='ktb' + 'lr'[k])
        m.box(a - 0.08, b + 0.075, YB2 - 0.05, YB2 + (0.42 if k else 0.415), 0, 0.212 if k else 0.22, LEAD, 0, skip='kb'); m.box(a, b, YS - 0.3, YS, 0, 0.2, 'rbrick', 0, DEEP, skip='kt')
        m.box(a - (0 if k else 0.12), b + (0.115 if k else 0), -0.3, Y1, 0.1, 0.255 if k else 0.26, 'ashlar', 0, ROCK, skip='kb')
    if door is not None: side_door(m, xs[door])


def side_door(m, x):
    """The way up to the opera house: a pair of white doors under a fan light, five steps, two lamps."""
    y0, yd, r = 0.87, 3.2, 0.92; h = 1.0
    if m.lod == 2: m.qz(x - h, x + h, 0, 4.4, 0.12, TRIM); m.pane(x - 0.7, x + 0.7, 3.2, 4.0, 0.15, True); return
    m.qz(x - h, x + h, -0.3, y0, 0.0, 'granite'); m.reveal(x - h, x + h, y0, 4.6, 0.3, 'rbrick', col=DEEP, skip='b', z=0.1); m.poly([(x - h, y0, 0.1), (x + h, y0, 0.1), (x + h, y0, -0.2), (x - h, y0, -0.2)], 'granite', (0, 1, 0)); z = -0.2
    m.qz(x - h, x + h, yd, 4.6, z, TRIM); m.poly([(a, b, z + 0.02) for a, b in apts(x, yd + 0.16, r - 0.1, 8)], GLASS, (0, 0, 1), None, 0.7); ring(m, x, yd + 0.16, r - 0.1, r + 0.02, z, z + 0.09, TRIM, n=8 if m.lod else 12)
    m.box(x - h, x + h, yd, yd + 0.13, z, z + 0.12, TRIM, skip='klr')
    for k in (-1, 1):
        a, b = sorted((x + k * 0.02, x + k * 0.88)); m.qz(a, b, y0, yd, z, 0xdad5c8, 1); m.box(*sorted((x + k * 0.88, x + k * h)), y0, yd, z, z + 0.1, TRIM, skip='ktb')
        with m.small(True): m.pane(a + 0.16, b - 0.16, y0 + 1.15, yd - 0.18, z + 0.01, True); m.frame(a + 0.11, b - 0.11, y0 + 1.1, yd - 0.13, z, z + 0.03, 0.05, TRIM, flat=True); m.frame(a + 0.14, b - 0.14, y0 + 0.2, y0 + 0.95, z, z + 0.03, 0.04, TRIM, flat=True); m.box(x + k * 0.09 - 0.02, x + k * 0.09 + 0.02, y0 + 0.95, y0 + 1.25, z, z + 0.06, 0x9a7c40, 1)
        lantern(m, x + k * 1.45, 3.35, 0.05)
    for i in range(5): m.box(x - 1.35, x + 1.35, -0.1, y0 - i * 0.174, 0.1 + i * 0.3, 0.4 + i * 0.3, 'granite', skip='kb')
    for k in (-1, 1):
        with m.small(): m.bar((x + k * 1.25, y0 + 0.95, 0.2), (x + k * 1.25, 0.3 + 0.8, 1.5), 0.045); [m.bar((x + k * 1.25, y0 + 0.95 - (z0 - 0.2) * 0.555, z0), (x + k * 1.25, y0 - (z0 - 0.1) * 0.58, z0), 0.035) for z0 in (0.2, 0.85, 1.5)]


def lantern(m, x, y, z):
    """An iron arm with a round glass on it."""
    with m.small(): m.bar((x, y + 0.2, z), (x, y + 0.24, z + 0.5), 0.035); m.box(x - 0.07, x + 0.07, y + 0.05, y + 0.4, z, z + 0.04, IRON, 1); m.ball(x, y, z + 0.5, 0.15, LAMP, 0.92, n=10 if m.lod == 0 else 6); m.box(x - 0.06, x + 0.06, y + 0.13, y + 0.2, z + 0.44, z + 0.56, IRON, 1)


def ribbon(m, pts, w0, w1, z, d, reg=TRIM, a=0.0):
    """A carved band along a line: raised down the middle, tapering from w0 to w1."""
    n = len(pts); E = []
    for i, (x, y) in enumerate(pts):
        (ax, ay), (bx, by) = pts[max(0, i - 1)], pts[min(n - 1, i + 1)]; l = hypot(bx - ax, by - ay) or 1; w = (w0 + (w1 - w0) * i / (n - 1)) / 2; nx, ny = -(by - ay) / l * w, (bx - ax) / l * w; E.append(((x + nx, y + ny), (x, y), (x - nx, y - ny)))
    for p, q in zip(E, E[1:]):
        m.poly([(*p[0], z), (*p[1], z + d), (*q[1], z + d), (*q[0], z)], reg, (0, 0, 1), None, a); m.poly([(*p[1], z + d), (*p[2], z), (*q[2], z), (*q[1], z + d)], reg, (0, 0, 1), None, a)


def spiral(cx, cy, r0, r1, a0, a1, n): return [(cx + (r0 + (r1 - r0) * i / n) * cos(radians(a0 + (a1 - a0) * i / n)), cy + (r0 + (r1 - r0) * i / n) * sin(radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def crest(m):
    """Over the middle bays: a name board between scrolled brackets, two halves of a low curved pediment, and a carved shield standing in the gap."""
    lod = m.lod; B0 = 17.0; bw, X0, X1, b0, b1 = 3.12, 3.16, 3.84, 0.24, 1.12
    with m.at(Matrix.Translation((20.0, B0, PVZ + 0.14)) @ Matrix.Scale(0.82, 4)):
        m.box(-4.05, 4.05, 0, b0, -0.6, 0.12, TRIM, skip='b'); m.box(-bw, bw, b0, b1, -0.55, 0.0, 0x1b2740, 1.0 if lod < 2 else 0.0, skip='b')
        if lod == 2: m.box(-3.8, 3.8, b1, 1.5, -0.5, 0.1, TRIM, skip='b'); m.box(-1.9, 1.9, 1.5, 1.85, -0.5, 0.1, TRIM, skip='b'); m.box(-0.55, 0.55, 1.85, 2.9, -0.4, 0.1, TRIM, skip='b'); m.qz(-2.7, 2.7, 0.55, 0.85, 0.02, 0xc8a660); return
        m.frame(-bw, bw, b0, b1, 0, 0.06, 0.07, TRIM)
        text(m, 'POSTPONEMENT HALL', 0.35, Matrix.Translation((0, 0.505, 0.012)), 0xd9b768, 1.0, extrude=0.03 if lod == 0 else 0.0, res=1 if lod == 0 else 0, font='georgiab.ttf', side=0x9a7a3c, space=0.95)
        m.box(-4.05, 4.05, b1, b1 + 0.12, -0.6, 0.2, TRIM); m.box(-4.14, 4.14, b1 + 0.12, b1 + 0.19, -0.65, 0.28, TRIM)
        for k in (-1, 1):
            a, b = sorted((k * X0, k * X1)); m.box(a, b, b0, b1, -0.55, 0.16, TRIM, skip='kb')
            if lod == 0:
                xm = (a + b) / 2; m.frame(a + 0.07, b - 0.07, b0 + 0.07, b1 - 0.06, 0.16, 0.2, 0.05, TRIM, flat=True)
                ribbon(m, spiral(xm, b1 - 0.27, 0.17, 0.03, -90, 400, 11), 0.09, 0.04, 0.16, 0.06); ribbon(m, spiral(xm, b0 + 0.25, 0.12, 0.02, 90, -300, 9), 0.08, 0.03, 0.16, 0.05); ribbon(m, [(xm, b1 - 0.43), (xm, b0 + 0.36)], 0.14, 0.1, 0.16, 0.05)
            # half of a round pediment, drawn out flat and cut short beside the shield, with a curl on its end
            y0 = b1 + 0.19; n = 8 if lod == 0 else 4; W = 1.28; P = lambda r, t: (k * r * cos(t) * W, y0 - 1.45 + (r * sin(t)) * 0.9)
            T = [radians(27.5 + 41 * i / n) for i in range(n + 1)]
            for (r0, r1, zf) in (((3.16, 3.36, 0.12), (3.36, 3.5, 0.24), (3.5, 3.62, 0.34)) if lod == 0 else ((3.16, 3.62, 0.26),)):
                for t0, t1 in zip(T, T[1:]):
                    m.poly([(*P(r0, t0), zf), (*P(r1, t0), zf), (*P(r1, t1), zf), (*P(r0, t1), zf)], TRIM, (0, 0, 1)); m.poly([(*P(r1, t0), zf), (*P(r1, t1), zf), (*P(r1, t1), -0.4 if r1 > 3.6 else zf - 0.12), (*P(r1, t0), -0.4 if r1 > 3.6 else zf - 0.12)], TRIM, (k * cos(t0), sin(t0), 0))
                    m.poly([(*P(r0, t0), zf), (*P(r0, t1), zf), (*P(r0, t1), zf - 0.17 if r0 > 3.2 else -0.05), (*P(r0, t0), zf - 0.17 if r0 > 3.2 else -0.05)], TRIM, (-k * cos(t0), -sin(t0), 0))
            for t, e in ((T[0], -1), (T[-1], 1)): m.poly([(*P(3.16, t), -0.4), (*P(3.16, t), 0.26), (*P(3.62, t), 0.26), (*P(3.62, t), -0.4)], TRIM, (-k * e * sin(t), e * cos(t), 0))
            for t0, t1 in zip(T, T[1:]): m.poly([(P(3.16, t0)[0], y0, -0.05), (P(3.16, t1)[0], y0, -0.05), (*P(3.16, t1), -0.05), (*P(3.16, t0), -0.05)], TRIM, (0, 0, 1)); m.poly([(P(3.16, t0)[0], y0, -0.38), (P(3.16, t1)[0], y0, -0.38), (*P(3.62, t1), -0.38), (*P(3.62, t0), -0.38)], TRIM, (0, 0, -1))
            if lod == 0:
                ex, ey = P(3.38, T[-1]); q = lambda a: a if k > 0 else 180 - a
                ribbon(m, spiral(ex - k * 0.02, ey - 0.04, 0.26, 0.04, q(60), q(-400), 13), 0.13, 0.05, 0.2, 0.1)
                for j, (r, w) in enumerate(((1.15, 0.22), (1.7, 0.15))): ribbon(m, [(k * (0.6 + r * t), 1.74 - 0.5 * sin(t * 2.6) + 0.2 * t - 0.1 * j) for t in [i / 7 for i in range(8)]], w, 0.05, 0.02, 0.13)      # swags
        # the shield: a bulging oval in a rolled frame, scrolls down its sides, a shell on top
        cy, rx, ry = 2.1, 0.42, 0.54; n = 14 if lod == 0 else 8
        out = [(0.66, 1.31), (0.8, 1.65), (0.72, 2.1), (0.68, 2.55), (0.36, 2.9), (0, 3.0)]; sil = out + [(-x, y) for x, y in out[-2::-1]]
        for z_, nz in ((0.0, 1), (-0.3, -1)): m.poly([(x, y, z_) for x, y in sil], TRIM, (0, 0, nz))
        for (ax, ay), (bx, by) in zip(sil, sil[1:] + sil[:1]): m.poly([(ax, ay, -0.3), (bx, by, -0.3), (bx, by, 0.0), (ax, ay, 0.0)], TRIM, (by - ay, -(bx - ax), 0))
        E = lambda q, t: (rx * q * cos(t), cy + ry * q * sin(t)); lv = [(1.0, 0.08), (0.65, 0.2), (0.0, 0.26)]
        for (q0, z0), (q1, z1) in zip(lv, lv[1:]):
            for i in range(n):
                t0, t1 = 2 * pi * i / n, 2 * pi * (i + 1) / n; p = [(*E(q0, t0), z0), (*E(q0, t1), z0), (*E(q1, t1), z1)] + ([(*E(q1, t0), z1)] if q1 else []); m.poly(p, TRIM, (0, 0, 1))
        ribbon(m, [(1.17 * rx * cos(t), cy + 1.13 * ry * sin(t)) for t in [2 * pi * i / n for i in range(n + 1)]], 0.15, 0.15, 0.03, 0.17)
        if lod == 0:
            for k in (-1, 1):
                q = lambda a: a if k > 0 else 180 - a
                ribbon(m, spiral(k * 0.6, 2.66, 0.19, 0.03, q(-120), q(300), 11), 0.13, 0.05, 0.02, 0.15); ribbon(m, spiral(k * 0.64, 1.5, 0.2, 0.03, q(100), q(-320), 11), 0.14, 0.05, 0.02, 0.15)
                ribbon(m, [(k * 0.56, 1.7), (k * 0.72, 1.92), (k * 0.64, 2.16), (k * 0.72, 2.36), (k * 0.56, 2.5)], 0.1, 0.12, 0.02, 0.14)
            for i in range(7): t = radians(-66 + 22 * i); ribbon(m, [(0.05 * sin(t), 2.66), (0.36 * sin(t), 2.66 + 0.42 * cos(t))], 0.05, 0.14, 0.04, 0.12)
            for i in range(5): t = radians(-60 + 30 * i); ribbon(m, [(0, 1.56), (0.3 * sin(t), 1.56 - 0.28 * cos(t))], 0.13, 0.04, 0.06, 0.12)
            # what is on it: an hourglass
            for y, e in ((cy + 0.25, 1), (cy - 0.25, -1)): m.poly([(-0.14, y, 0.262), (0.14, y, 0.262), (0.015, cy, 0.3), (-0.015, cy, 0.3)], 0xc8a660, (0, 0, 1), None, 1.0); m.box(-0.19, 0.19, y - 0.03, y + 0.03, 0.2, 0.3, 0xc8a660, 1.0)


def th_column(m, x, z, y0, y1, r):
    n = (18, 10, 6)[m.lod]; r1 = r * 0.84; k = 0.55
    m.box(x - k, x + k, y0, y0 + 0.36, z - k, z + k, LEAD, skip='b'); y0 += 0.36
    if m.lod == 2: m.lathe(x, z, [(r, y0), (r1, y1)], TRIM, n); return
    pr = [(r + 0.1, y0), (r + 0.12, y0 + 0.05), (r + 0.1, y0 + 0.11), (r + 0.03, y0 + 0.14), (r, y0 + 0.2)] if m.lod == 0 else [(r + 0.1, y0), (r + 0.09, y0 + 0.1), (r, y0 + 0.17)]
    H = y1 - y0; pr += [(r - (r - r1) * t ** 1.7, y0 + 0.2 + (H - 0.85) * t) for t in (0.3, 0.55, 0.8, 1.0)]; yc = y1 - 0.65
    pr += [(r1 + 0.045, yc + 0.02), (r1 + 0.045, yc + 0.07), (r1, yc + 0.09), (r1, yc + 0.3), (r1 + 0.04, yc + 0.33), (r1 + 0.13, yc + 0.43), (r1 + 0.15, yc + 0.48)] if m.lod == 0 else [(r1 + 0.05, yc + 0.05), (r1, yc + 0.1), (r1, yc + 0.3), (r1 + 0.14, yc + 0.48)]
    m.lathe(x, z, pr, TRIM, n); q = r1 + 0.18; m.box(x - q, x + q, y1 - 0.17, y1, z - q, z + q, TRIM, skip='t')


def stairs(m):
    """The landing before the door, with a flight down each side, a granite front with iron on it, and two pots."""
    FLOOR = 1.75; x0, x1, z0, z1 = 17.7, 22.3, PVZ + 0.1, 3.35; n = 10; rise, tread = FLOOR / n, 0.31; CUT = tint('ashlar', 0xaaa69e)
    m.box(x0, x1, -0.1, FLOOR, z0, z1 + 0.06, 'granite', skip='kblrf' if m.lod < 2 else 'kbf', col=(0.92,) * 3); m.qz(x0, x1, -0.1, FLOOR, z1 + 0.06, 'ashlar', 0, CUT)
    for k in (-1, 1):
        e = x0 if k < 0 else x1
        if m.lod == 2:
            m.poly([(e, FLOOR, z1), (e + k * 3, 0, z1), (e, 0, z1)], 'granite', (0, 0, 1)); m.poly([(e, FLOOR, z0), (e + k * 3, 0, z0), (e + k * 3, 0, z1), (e, FLOOR, z1)], 'granite', (k, 1, 0)); continue
        for i in range(1, n): a, b = sorted((e + k * tread * (i - 1), e + k * tread * i)); m.box(a, b, -0.1, FLOOR - rise * i, z0, z1 - 0.26, 'granite', skip='kbf' + ('r' if k < 0 else 'l'))
        # the cheek wall follows the flight in two steps
        for a, b, y in ((e, e + k * 1.4, FLOOR + 0.12), (e + k * 1.4, e + k * 3.05, 0.95)): a, b = sorted((a, b)); m.box(a, b, -0.1, y, z1 - 0.26, z1 + 0.06, 'ashlar', col=CUT, skip='bt'); m.box(a - 0.04, b + 0.04, y, y + 0.1, z1 - 0.3, z1 + 0.1, 'granite', col=(1.05,) * 3, skip='')
        with m.small():                                                                                         # rails: down the wall side, and on the cheeks
            r = [(e, FLOOR + 0.92), (e + k * 2.9, 0.98)]; m.bar((*r[0], z1 - 0.1), (*r[1], z1 - 0.1), 0.045); m.bar((*r[1], z1 - 0.1), (r[1][0] + k * 0.14, 0.0, z1 - 0.1), 0.045)
            for i in range(9 if m.lod == 0 else 4): t = (i + 0.4) / (9 if m.lod == 0 else 4); x = e + k * 2.9 * t; m.bar((x, FLOOR + 0.92 - (FLOOR - 0.06) * t, z1 - 0.1), (x, (FLOOR + 0.2) if t < 0.48 else 1.03, z1 - 0.1), 0.024)
        px = e + k * 0.32                                                                                       # a pot with a clipped bush at each corner
        if m.lod == 0: m.lathe(px, z1 - 0.1, [(0.13, FLOOR + 0.22), (0.2, FLOOR + 0.27), (0.24, FLOOR + 0.5), (0.27, FLOOR + 0.52)], 0x2f3231, 8); m.ball(px, FLOOR + 0.66, z1 - 0.1, 0.27, 0x35502a, 0, n=10)
    if m.lod == 2: return
    m.box(x0 - 0.02, x1 + 0.02, FLOOR, FLOOR + 0.12, z1 - 0.26, z1 + 0.1, 'granite', skip='')
    with m.small():
        m.bar((x0, FLOOR + 0.95, z1 - 0.1), (x1, FLOOR + 0.95, z1 - 0.1), 0.045); c = 34 if m.lod == 0 else 12
        for i in range(c + 1): x = x0 + (x1 - x0) * i / c; m.bar((x, FLOOR + 0.12, z1 - 0.1), (x, FLOOR + 0.95, z1 - 0.1), 0.05 if i in (0, c) else 0.022)


def pavilion(m):
    """The middle three bays: a deep round doorway between two wide windows, then white columns before tall round-headed ones."""
    lod = m.lod; z = PVZ; r1, ys1 = 1.12, 3.95; FL_ = 1.75
    bays = (16.1, 23.9); h1 = [(x - r1, x + r1, 2.5, ys1 + r1) for x in bays] + [(20 - 1.3, 20 + 1.3, FL_, ys1 + 1.3)]; cut = lod < 2
    m.wall(PV0 - 0.1, PV1 + 0.1, -0.3, Y1, [], 'ashlar', z + 0.1, 0, ROCK)
    m.wall(PV0, PV1, Y1, YB, h1 + courses(m, PV0, PV1, [(x - r1 - 0.5, x + r1 + 0.5, 2.3, ys1 + r1 + 0.52) for x in bays] + [(18.15, 21.85, 1.0, ys1 + 1.87)], z) if cut else [], 'rbrick', z, 0, RED)
    for x in bays:
        if cut: spandrel(m, x, ys1, r1, ys1 + r1, z, 'rbrick', RED)
        awin(m, x, 2.5, ys1, r1, x > 20, z, 0.28)
        ring(m, x, ys1, r1 + 0.02, r1 + 0.5, z, z + 0.06, 'rbrick', TERRA); m.box(x - r1 - 0.12, x + r1 + 0.12, 2.3, 2.5, z, z + 0.12, 'stone', col=SAND, skip='kb') if cut else None
    if cut:
        spandrel(m, 20, ys1, 1.3, ys1 + 1.3, z, 'rbrick', RED); d = 1.25; intrados(m, 20, FL_, ys1, 1.3, z, d, 'rbrick', DEEP, False); m.poly([(18.7, FL_, z), (21.3, FL_, z), (21.3, FL_, z - d), (18.7, FL_, z - d)], 'granite', (0, 1, 0)); zd = z - d
        m.qz(18.7, 21.3, FL_, ys1, zd, TRIM); m.poly([(a, b, zd) for a, b in apts(20, ys1, 1.3, seg(m))], TRIM, (0, 0, 1)); m.poly([(a, b, zd + 0.03) for a, b in apts(20, 4.1, 1.02, 10)], GLASS, (0, 0, 1), None, 0.7); ring(m, 20, 4.1, 0.96, 1.08, zd, zd + 0.1, TRIM, n=12 if lod == 0 else 8)
        with m.small(True):
            for a in (45, 90, 135): m.bar((20, 4.1, zd + 0.05), (20 + cos(radians(a)), 4.1 + sin(radians(a)), zd + 0.05), 0.035, TRIM)
            for k in (-1, 1): m.pane(*sorted((20 + k * 0.93, 20 + k * 1.2)), FL_ + 0.6, 3.75, zd + 0.02, True)
        m.cellz(19.15, 20.85, FL_, FL_ + 2.1, zd + 0.05, 'door', 1.0, (0.95, 0.95, 0.95)); m.box(19.0, 21.0, FL_ + 2.1, FL_ + 2.24, zd, zd + 0.13, TRIM, skip='k')
        for k in (-1, 1): m.box(*sorted((20 + k * 0.85, 20 + k * 0.95)), FL_, FL_ + 2.1, zd, zd + 0.1, TRIM, skip='ktb'); lantern(m, 20 + k * 1.72, 3.5, z + 0.04)
        ring(m, 20, ys1, 1.32, 1.85, z, z + 0.08, 'rbrick', TERRA); m.poly([(19.86, ys1 + 1.28, z + 0.14), (20.14, ys1 + 1.28, z + 0.14), (20.22, ys1 + 2.0, z + 0.14), (19.78, ys1 + 2.0, z + 0.14)], 'stone', (0, 0, 1), None, 0, SAND)
        for k, x in ((-1, PV0), (1, PV1)): m.poly([(x, Y1, 0), (x, Y1, z), (x, YB, z), (x, YB, 0)], 'rbrick', (k, 0, 0), None, 0, RED); m.poly([(x + k * 0.1, -0.3, 0.1), (x + k * 0.1, -0.3, z + 0.1), (x + k * 0.1, Y1, z + 0.1), (x + k * 0.1, Y1, 0.1)], 'ashlar', (k, 0, 0), None, 0, ROCK)
    else:
        m.qz(18.7, 21.3, FL_, 5.0, z + 0.02, TRIM); m.pane(19.2, 20.8, 3.9, 4.8, z + 0.05, True); m.qz(19.15, 20.85, FL_, 3.8, z + 0.05, 0x4a2c1c)
        for k, x in ((-1, PV0), (1, PV1)): m.poly([(x, -0.3, 0), (x, -0.3, z), (x, YB, z), (x, YB, 0)], 'rbrick', (k, 0, 0), None, 0, RED)
    # the loggia
    zr = RECESS; p0, p1 = PV0 + 1.15, PV1 - 1.15; ys, r, yb = 10.2, 1.08, 7.3
    hs = [(x - r, x + r, yb, ys + r) for x in ARCHES]; m.wall(p0, p1, YB2 - 0.1, YS, hs if cut else [], 'rbrick', zr, 0, RED)
    for i, x in enumerate(ARCHES):
        if cut: spandrel(m, x, ys, r, ys + r, zr, 'rbrick', RED)
        awin(m, x, yb, ys, r, i != 1, zr, 0.24); ring(m, x, ys, r + 0.02, r + 0.34, zr, zr + 0.08, 'rbrick', TERRA)
        if cut: ring(m, x, ys, r + 0.34, r + 0.44, zr, zr + 0.13, 'rbrick', DEEP); m.box(x - r - 0.1, x + r + 0.1, yb - 0.2, yb, zr, zr + 0.13, 'stone', col=SAND, skip='kb')
    if cut:
        for a, b in ((p0, ARCHES[0] - r - 0.02), (ARCHES[0] + r + 0.02, ARCHES[1] - r - 0.02), (ARCHES[1] + r + 0.02, ARCHES[2] - r - 0.02), (ARCHES[2] + r + 0.02, p1)):
            for ya, yb_, o in ((9.86, 9.98, 0.06), (9.98, 10.1, 0.11), (10.1, 10.2, 0.16)) if lod == 0 else ((9.86, 10.2, 0.12),): m.box(a, b, ya, yb_, zr, zr + o, 'rbrick', 0, DEEP, skip='k')
    for a, b, k in ((PV0, p0, 1), (p1, PV1, -1)):
        m.qz(a, b, YB2 - 0.1, YS, z, 'rbrick', 0, RED); e = b if k > 0 else a; m.poly([(e, YB2 - 0.1, zr), (e, YB2 - 0.1, z), (e, YS, z), (e, YS, zr)], 'rbrick', (k, 0, 0), None, 0, RED)
        o = a if k > 0 else b; m.poly([(o, YB, 0), (o, YB, z), (o, YC, z), (o, YC, 0)], 'rbrick', (-k, 0, 0), None, 0, RED)
        if cut: m.box(a - (0.08 if k > 0 else -0.0), b + (0.08 if k < 0 else 0), YB2 - 0.05, YB2 + 0.42, z - 0.5, z + 0.12, LEAD, skip='kb'); m.box(a - (0.05 if k > 0 else -0.02), b + (0.05 if k < 0 else -0.02), YS - 0.32, YS, z, z + 0.07, 'rbrick', 0, DEEP, skip='kt'); m.box(a + 0.32, b - 0.32, 7.6, 11.4, z, z + 0.05, 'rbrick', 0, RED, skip='k')
    m.poly([(p0, YB2 + 0.02, zr), (p1, YB2 + 0.02, zr), (p1, YB2 - 0.02, z), (p0, YB2 - 0.02, z)], LEAD, (0, 1, 0)); m.poly([(p0, YS, zr), (p1, YS, zr), (p1, YS, z), (p0, YS, z)], TRIM, (0, -1, 0))
    for x in COLX: th_column(m, x, 1.02, YB2, YS, 0.44)
    # over it: brick with three small windows in raised frames
    aw = [(x - 0.72, x + 0.72, 13.75, 14.4) for x in ARCHES]; m.wall(PV0, PV1, YS, YC, aw if cut else [], 'rbrick', z, 0, RED)
    for a, b, c, d in aw:
        if cut: m.reveal(a, b, c, d, 0.16, 'rbrick', col=DEEP, z=z); m.pane(a, b, c, d, z - 0.16, False); m.frame(a, b, c, d, z - 0.16, z - 0.1, 0.07, TRIM); m.qz((a + b) / 2 - 0.03, (a + b) / 2 + 0.03, c + 0.07, d - 0.07, z - 0.11, TRIM)
        else: m.pane(a, b, c, d, z + 0.03, False)
        m.outframe(a, b, c, d, z, z + 0.07, 0.24, 'rbrick', 0, TERRA) if cut else None


def cornices(m):
    lod = m.lod; w = TRIM
    if lod < 2: m.sweep([(0, -10.95)] + FP + [(0, -13.05)], [(0.1, Y1 - 0.12), (0.2, Y1 - 0.1), (0.24, Y1), (0.22, Y1 + 0.1), (0.0, Y1 + 0.24)] if lod == 0 else [(0.1, Y1 - 0.12), (0.23, Y1), (0.0, Y1 + 0.24)], 'stone', col=SAND, cap=True)
    m.sweep(FP, [(0, YB), (0.08, YB + 0.02), (0.1, YB + 0.12), (0.2, YB + 0.2), (0.24, YB + 0.3), (0.32, YB + 0.33), (0.32, YB + 0.42), (0.0, YB2)] if lod == 0 else [(0, YB), (0.12, YB + 0.12), (0.32, YB + 0.33), (0.32, YB + 0.42), (0.0, YB2)], LEAD, closed=True)
    m.sweep(FP, [(0, YS), (0.06, YS), (0.06, YS + 0.18), (0.12, YS + 0.21), (0.14, YS + 0.28), (0.28, YS + 0.32), (0.28, YS + 0.4), (0, YS2)] if lod == 0 else [(0, YS), (0.08, YS), (0.08, YS + 0.22), (0.28, YS + 0.32), (0.28, YS + 0.4), (0, YS2)] if lod == 1 else [(0, YS), (0.2, YS + 0.1), (0.2, YS + 0.4), (0, YS2)], w, closed=True)
    c = YC
    if lod == 2: m.sweep(FP, [(0, c), (0.1, c), (0.1, c + 0.75), (0.85, c + 1.02), (0.95, c + 1.5), (0.0, c + 1.75), (-0.1, c + 2.55), (-0.6, c + 2.75)], w, closed=True)
    else:
        P = [(0, c), (0.05, c), (0.05, c + 0.24), (0.1, c + 0.27), (0.12, c + 0.36), (0.12, c + 0.56), (0.17, c + 0.6), (0.22, c + 0.68), (0.22, c + 1.0), (0.84, c + 1.03), (0.84, c + 1.24), (0.88, c + 1.28), (0.93, c + 1.42), (0.96, c + 1.5), (0.96, c + 1.56), (0.0, c + 1.75)]
        Q = [(0, c), (0.05, c), (0.05, c + 0.27), (0.12, c + 0.36), (0.12, c + 0.56), (0.22, c + 0.68), (0.22, c + 1.0), (0.84, c + 1.03), (0.84, c + 1.24), (0.96, c + 1.5), (0.96, c + 1.56), (0.0, c + 1.75)]
        pr = P if lod == 0 else Q; R = [w] * (len(pr) - 1); R[4 if lod == 0 else 3] = ('dentil', (1.0, 1.0, 1.0)); R[-1] = LEAD; m.sweep(FP, pr, R, closed=True)
        t = c + 1.72; b = ('rbrick', RED); q = [(-0.05, t), (-0.05, t + 0.2), (-0.1, t + 0.22), (-0.1, t + 0.8), (0.0, t + 0.84), (0.02, t + 0.95), (-0.02, t + 1.03), (-0.55, t + 1.06), (-0.55, t + 0.2)]; m.sweep(FP, q, [w, w, b, w, w, w, w, b], closed=True)
        # scrolled blocks under the eaves; from afar the dentils do
        n = len(FP)
        for i in range(n):
            (x0, z0), (x1, z1) = FP[i], FP[(i + 1) % n]; L = hypot(x1 - x0, z1 - z0); k = max(1, round((L - 0.3) / (0.74 if lod == 0 else 1.25))); ang = atan2(-(z1 - z0), x1 - x0)
            if (lod and i in (5, 6)) or i == 6: continue
            with m.at(Matrix.Translation((x0, 0, z0)) @ Matrix.Rotation(ang, 4, 'Y')):
                for j in range(k):
                    x = 0.15 + (L - 0.3) * (j + 0.5) / k
                    if lod == 0: [m.poly([(xx, c + 0.74, 0.2), (xx, c + 0.86, 0.76), (xx, c + 1.03, 0.76), (xx, c + 1.0, 0.2)], w, (kk, 0, 0)) for xx, kk in ((x - 0.1, -1), (x + 0.1, 1))]; m.poly([(x - 0.1, c + 0.74, 0.2), (x + 0.1, c + 0.74, 0.2), (x + 0.1, c + 0.86, 0.76), (x - 0.1, c + 0.86, 0.76)], w, (0, -1, 0)); m.qz(x - 0.1, x + 0.1, c + 0.86, c + 1.03, 0.76, w)
                    else: m.box(x - 0.13, x + 0.13, c + 0.76, c + 1.02, 0.2, 0.74, w, skip='kt')


def marquee(m):
    """The lit board on the corner, with black letters somebody changes from a ladder."""
    if m.lod == 2: return
    with m.at(turn(-0.1, 0, 0.1, -45)):
        w, y0, y1, z0, z1 = 1.35, 3.0, 4.7, 0.55, 0.85; m.box(-w, w, y0, y1, z0, z1, 0xd8d3c4, 1.0, skip=''); m.poly([(-w + 0.06, y0 + 0.06, z1 + 0.004), (w - 0.06, y0 + 0.06, z1 + 0.004), (w - 0.06, y1 - 0.06, z1 + 0.004), (-w + 0.06, y1 - 0.06, z1 + 0.004)], 0xf1ecd9, (0, 0, 1), None, 0.92); K = 0x141414
        for t, h, y, f in (('OPERA HOUSE', 0.2, 4.34, 'georgiab.ttf'), ('TONIGHT', 0.16, 3.98, 'arialbd.ttf'), ('POSTPONED', 0.22, 3.62, 'arialbd.ttf'), ('SATURDAY: ALSO', 0.16, 3.26, 'arialbd.ttf')):
            if m.lod == 1 and h < 0.18: continue
            text(m, t, h, Matrix.Translation((0, y, z1 + 0.008)), K, 0.0, extrude=0.0, res=1, font=f, space=1.05)
        with m.small():
            for x in (-0.7, 0.7): m.bar((x, y1, 0.7), (x, y1 + 0.35, 0.0), 0.05); m.bar((x, y0 + 0.2, z0), (x, y0 + 0.2, 0.0), 0.05)


def tower(m):
    """The clock tower exactly as it always stood: buildings.py's own, everything above the roof in the middle of the hall."""
    s = open(os.path.join(HERE, 'buildings.py'), encoding='utf8').read(); ns = {'__file__': os.path.join(HERE, 'buildings.py'), '__name__': 'bld'}; exec(compile(s[:s.index("if '--civic' in FLAGS")], 'buildings.py', 'exec'), ns)
    src = ns['ph'](m.lod); x, y, w, h = CELL['white']; u = ((x + w / 2) / SN, 1 - (y + h / 2) / SV); n = 0
    for f, c in zip(src.f, src.c):
        p = [tuple(src.v[i]) for i in f]
        if not all(abs(q[0] - 20) < 3.9 and abs(q[2] + 12) < 3.9 and q[1] > 18.4 for q in p): continue
        V = [Vector(q) for q in p]
        if sum((V[i] - V[0]).cross(V[i + 1] - V[0]).length for i in range(1, len(V) - 1)) < 1e-6: continue
        n += 1
        if c[3] > 0.995: m.poly(p, 'rbrick', None, None, 0.0, RED)
        else: m.raw(p, [u] * len(p), c[:3], c[3])
    if m.lod == 2:                                                                                                  # the belfry's eight posts, which buildings.py leaves out from afar
        for i in range(8):
            a = 2 * pi * (i + 0.5) / 8; q = lambda r, da: (20 + r * cos(a + da), -12 + r * sin(a + da)); (xa, za), (xb, zb) = q(2.15, 0.11), q(2.15, -0.11); xc, zc = q(1.75, 0)
            for (ax, az), (bx, bz) in (((xa, za), (xb, zb)), ((xb, zb), (xc, zc)), ((xc, zc), (xa, za))): mx, mz = (ax + bx) / 2, (az + bz) / 2; gx, gz = (xa + xb + xc) / 3, (za + zb + zc) / 3; m.poly([(ax, 28.0, az), (bx, 28.0, bz), (bx, 31.6, bz), (ax, 31.6, az)], TRIM, (mx - gx, 0, mz - gz))
    print('tower', m.lod, n)


def tris(m): return sum(len(f) - 2 for f in m.f)


def th(lod):
    m = M(lod); wing = (2.95, 7.0, 11.05)
    facade_split = lambda x0, seed, ends: facade(m, 14.0, wing, seed, None, 1.5, ends)
    facade_split(0, 1, (True, False))
    with m.at(Matrix.Translation((26, 0, 0))): facade_split(26, 2, (False, True))
    xs5 = [24 * (i + 0.5) / 5 for i in range(5)]; xs8 = [40 * (i + 0.5) / 8 for i in range(8)]
    with m.at(turn(W_, 0, 0, 90)): facade(m, D_, xs5, 3)
    with m.at(turn(W_, 0, -D_, 180)): m.lod = max(lod, 1); facade(m, W_, xs8, 4, plain=True); m.lod = lod
    with m.at(turn(0, 0, -D_, -90)): facade(m, D_, xs5, 5, door=2)
    for part in (pavilion, cornices, crest, stairs, marquee, tower): n = tris(m); part(m); print('  ', part.__name__, tris(m) - n)
    # the roof behind the parapet: the same low hip the tower always stood on
    x0, x1, z0, z1, ye, rise = 0.5, W_ - 0.5, -D_ + 0.5, -0.5, 17.25, 3.1; h = (z1 - z0) / 2; zc = (z0 + z1) / 2; yr = ye + rise; Z = tint('zinc', 0x565c60)
    for p, n in (([(x0, ye, z1), (x1, ye, z1), (x1 - h, yr, zc), (x0 + h, yr, zc)], (0, h, rise)), ([(x1, ye, z0), (x0, ye, z0), (x0 + h, yr, zc), (x1 - h, yr, zc)], (0, h, -rise)), ([(x0, ye, z0), (x0, ye, z1), (x0 + h, yr, zc)], (-rise, h, 0)), ([(x1, ye, z1), (x1, ye, z0), (x1 - h, yr, zc)], (rise, h, 0)), ([(PV0 + 0.5, ye, -0.5), (PV1 - 0.5, ye, -0.5), (PV1 - 0.5, ye, 1.0), (PV0 + 0.5, ye, 1.0)], (0, 1, 0))): m.poly(p, 'zinc', n, None, 0, Z)
    return m


# ── The square ───────────────────────────────────────────────────────────────────────────────────────────────────────
# From the bandstand's middle, x east, z south. The lawn (3 cm up) is the game's.

UP = 0.05
PLAZA, SW = 8.6, 1.6
LAMPS = [(-3.3, -13.2), (3.3, -20.2), (3.3, -9.6), (-3.3, 11.4), (3.3, 14.2), (-13.4, 2.6), (12.9, -2.6), (21.5, 2.7), (-9.2, -13.2), (10.2, 13.2), (22.6, 19.4), (-23.2, -8.6), (-23.2, 6.6), (-23.2, 26.0), (-15.5, -25.0), (15.5, -25.0)]
TREES = [(-11.0, 26.5), (12.5, 27.0), (24.6, -8.0), (23.5, -23.5), (-20.0, -17.5)]
BENCH = [(9.0, a) for a in (113, 134, 155, 341, 249, 291, 313)]
MEM = (17.0, -20.5)


def strip(m, a, b, w, brick=0.45, y=UP, slab_=True):
    """A walk from a to b: concrete slabs w wide between two bands of brick."""
    (ax, az), (bx, bz) = a, b; L = hypot(bx - ax, bz - az); dx, dz = (bx - ax) / L, (bz - az) / L; nx, nz = -dz, dx
    P = lambda s, t: (ax + dx * s + nx * t, y, az + dz * s + nz * t); h = w / 2
    m.poly([P(0, -h), P(L, -h), P(L, h), P(0, h)], 'slab', (0, 1, 0), [(0, 0), (0, L), (w, L), (w, 0)])
    for s0, s1 in ((-h - brick, -h), (h, h + brick)): m.poly([P(0, s0), P(L, s0), P(L, s1), P(0, s1)], 'paver', (0, 1, 0), [(0, s0), (L, s0), (L, s1), (0, s1)] if m.lod < 2 else None)


def disc(m, cx, cz, r0, r1, reg, y=UP, a0=0.0, a1=360.0, n=None, rows=None, col=None):
    """A ring of paving (angles from +x toward +z); rows: courses that follow the curve."""
    n = n or (48, 32, 16)[m.lod]; rows = rows or 1; q = lambda r, t: (cx + r * cos(t), y, cz + r * sin(t))
    for i in range(n):
        t0, t1 = (radians(a0 + (a1 - a0) * (i + e) / n) for e in (0, 1)); u0, u1 = t0 * r1, t1 * r1
        p = [q(r0, t0), q(r0, t1), q(r1, t1), q(r1, t0)] if r0 > 1e-4 else [q(0, t0), q(r1, t1), q(r1, t0)]
        m.poly(p, reg, (0, 1, 0), [(u0, r0), (u1, r0), (u1, r1), (u0, r1)] if rows > 1 and r0 > 1e-4 else None, 0, col)


def kerb(m, pts, closed, h=0.14, w=0.13):
    """A granite edging along a line (outside on the left hand of travel)."""
    n = len(pts)
    if m.lod == 2: return
    m.sweep(pts, [(0, -0.05), (0, h), (-w, h), (-w, 0.02)], 'granite', closed=closed)


def mound(m, x, z, r, h, y=0.08, seed=0, col=None, n=9):
    """A clipped bush: a dome that is not quite even."""
    n = (n, 7, 5)[m.lod]; lv = [(1.0, 0.0), (1.06, 0.34), (0.82, 0.74), (0.42, 0.95), (0, 1.0)] if m.lod == 0 else [(1.0, 0.0), (0.96, 0.5), (0.5, 0.92), (0, 1.0)] if m.lod == 1 else [(1.0, 0.0), (0.88, 0.7), (0, 1.0)]; R = lambda i, j: 1 + 0.14 * (rnd(seed, i % n, j) - 0.5); start = len(m.g)
    for j, ((q0, h0), (q1, h1)) in enumerate(zip(lv, lv[1:])):
        for i in range(n):
            t0, t1 = 2 * pi * i / n, 2 * pi * (i + 1) / n; P = lambda q, t, k, l, yy: (x + r * q * cos(t) * R(k, l), y + h * yy, z + r * q * sin(t) * R(k, l)); p = [P(q0, t0, i, j, h0), P(q0, t1, i + 1, j, h0)] + ([P(q1, t1, i + 1, j + 1, h1), P(q1, t0, i, j + 1, h1)] if q1 else [(x, y + h, z)])
            m.poly(p, 'hedge', (cos((t0 + t1) / 2), 0.6 + j, sin((t0 + t1) / 2)), [(t0 * r + seed, h0 * h), (t1 * r + seed, h0 * h), (t1 * r + seed, h1 * h), (t0 * r + seed, h1 * h)][:len(p)], 0, col or (1.0 + 0.5 * rnd(seed, 1), 1.0 + 0.4 * rnd(seed, 1), 1.0 + 0.3 * rnd(seed, 2)))
    rounded(m, start, True)


def hedge(m, pts, w=0.7, h=0.8, y=0.05):
    """A clipped hedge along a line, its sides leaning in."""
    L = hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]); a = atan2(-(pts[1][1] - pts[0][1]), pts[1][0] - pts[0][0]); n = max(1, round(L / (0.55 if m.lod == 0 else 2.5)))
    with m.at(Matrix.Translation((pts[0][0], y, pts[0][1])) @ Matrix.Rotation(a, 4, 'Y')):
        J = lambda i, k, s: s * (rnd(i, k, L) - 0.5) * (0.09 if m.lod == 0 else 0.0); X = [L * i / n for i in range(n + 1)]
        S = lambda i: [(X[i], 0, w / 2 + J(i, 1, 1)), (X[i], h * 0.55, w / 2 + 0.02 + J(i, 2, 1)), (X[i], h * 0.93 + J(i, 3, 1), w * 0.41), (X[i], h + J(i, 4, 1), 0), (X[i], h * 0.93 + J(i, 5, 1), -w * 0.41), (X[i], h * 0.55, -w / 2 - 0.02 + J(i, 6, 1)), (X[i], 0, -w / 2 + J(i, 7, 1))]
        G = [S(i) for i in range(n + 1)]; V = [0, h * 0.55, h * 0.95, h * 0.95 + w * 0.4, h * 0.95 + w * 0.8, h * 1.35 + w * 0.8, h * 1.9 + w * 0.8]; c = (1.15, 1.15, 1.05)
        for A, B_ in zip(G, G[1:]):
            for k in range(6): m.poly([A[k], B_[k], B_[k + 1], A[k + 1]], 'hedge', None, [(A[k][0], V[k]), (B_[k][0], V[k]), (B_[k][0], V[k + 1]), (A[k][0], V[k + 1])], 0, c)
        for g, k in ((G[0], -1), (G[-1], 1)): m.poly(g, 'hedge', (k, 0, 0), None, 0, c)


PLANTS = []                                     # where the flowers go: x, z, height of the soil, which bed


def bed(m, cx, cz, r0, r1, a0, a1, seed):
    """A curved bed of bark behind a granite edge, low bushes in it and room for flowers between."""
    n = max(3, int((a1 - a0) / (5 if m.lod == 0 else 9))); mid = (r0 + r1) / 2; A = [radians(a0 + (a1 - a0) * i / n) for i in range(n + 1)]; q = lambda r, t: (cx + r * cos(t), cz + r * sin(t))
    for t0, t1 in zip(A, A[1:]):
        for (ra, ya), (rb, yb) in (((r0, 0.09), (mid, 0.19)), ((mid, 0.19), (r1, 0.09))): m.poly([(q(ra, t0)[0], ya, q(ra, t0)[1]), (q(ra, t1)[0], ya, q(ra, t1)[1]), (q(rb, t1)[0], yb, q(rb, t1)[1]), (q(rb, t0)[0], yb, q(rb, t0)[1])], 'mulch', (0, 1, 0))
    kerb(m, [q(r0, t) for t in A][::1] + [q(r1, t) for t in A][::-1], True) if m.lod < 2 else None
    L = radians(a1 - a0) * mid; k = max(2, round(L / 1.75))
    for i in range(k):
        t = radians(a0) + radians(a1 - a0) * (i + 0.5) / k; x, z = q(r1 - 0.45, t); mound(m, x, z, 0.4 + 0.1 * rnd(seed, i), 0.5 + 0.2 * rnd(seed, i, 2), 0.1, seed * 10 + i)
        if m.lod == 0:
            for j in range(4): u = t + radians(a1 - a0) / k * (j / 4 - 0.4 + 0.1 * rnd(seed, i, j)); PLANTS.append((*q(r0 + 0.28 + 0.36 * rnd(seed, i, j, 4), u), 0.14, seed))


def rect_bed(m, x0, x1, z0, z1, seed, back='n'):
    """A straight bed: taller bushes at the back, flowers in front."""
    m.poly([(x0, 0.12, z0), (x1, 0.12, z0), (x1, 0.12, z1), (x0, 0.12, z1)], 'mulch', (0, 1, 0)); kerb(m, [(x0, z1), (x1, z1), (x1, z0), (x0, z0)], True) if m.lod < 2 else None
    k = max(2, round((x1 - x0) / 1.5)); zb, zf = (z0 + 0.62, z1 - 0.42) if back == 'n' else (z1 - 0.62, z0 + 0.42)
    for i in range(k):
        x = x0 + (x1 - x0) * (i + 0.5) / k; mound(m, x, zb, 0.52 + 0.1 * rnd(seed, i), (0.85 if i % 2 else 1.15) + 0.15 * rnd(seed, i, 3), 0.1, seed * 10 + i)
        if m.lod == 0:
            for j in range(4): PLANTS.append((x + (j - 1.5) * 0.36 + 0.1 * rnd(seed, i, j), zf + 0.3 * (rnd(seed, j, i) - 0.5), 0.12, seed))


def seat(m, x, z, deg):
    """A park bench: iron ends with a curl to them, eight varnished slats. Faces +z before turning."""
    with m.at(turn(x, UP, z, deg)):
        if m.lod == 2: m.box(-0.9, 0.9, 0.38, 0.46, -0.2, 0.25, 0x6d4a30, skip='b'); m.box(-0.9, 0.9, 0.46, 0.85, -0.27, -0.21, 0x6d4a30, skip='b'); return
        back = [(-0.19, 0.5), (-0.215, 0.6), (-0.245, 0.7), (-0.28, 0.8)]; st = [(-0.12, 0.425), (-0.02, 0.43), (0.08, 0.435), (0.18, 0.44)]
        if m.lod == 0:
            for sz, y in st: m.box(-0.92, 0.92, y, y + 0.032, sz - 0.04, sz + 0.045, 'wood', 1.0, skip='')
            for sz, y in back: m.poly([(-0.92, y, sz + 0.02), (0.92, y, sz + 0.02), (0.92, y + 0.085, sz - 0.005), (-0.92, y + 0.085, sz - 0.005)], 'wood', (0, 0.2, 1), None, 1.0); m.poly([(-0.92, y, sz - 0.01), (0.92, y, sz - 0.01), (0.92, y + 0.085, sz - 0.035), (-0.92, y + 0.085, sz - 0.035)], 'wood', (0, -0.2, -1), None, 1.0); m.poly([(-0.92, y + 0.085, sz - 0.005), (0.92, y + 0.085, sz - 0.005), (0.92, y + 0.085, sz - 0.035), (-0.92, y + 0.085, sz - 0.035)], 'wood', (0, 1, 0), None, 1.0)
        else:
            for z0, z1 in ((-0.16, -0.05), (-0.025, 0.085), (0.11, 0.22)): m.box(-0.92, 0.92, 0.43, 0.47, z0, z1, 'wood', 1.0, skip='kblr')
            for y0, z0, y1, z1 in ((0.5, -0.18, 0.67, -0.23), (0.71, -0.24, 0.89, -0.29)):
                for nz in (1, -1): o = -0.02 * (nz < 0); m.poly([(-0.92, y0, z0 + o), (0.92, y0, z0 + o), (0.92, y1, z1 + o), (-0.92, y1, z1 + o)], 'wood', (0, 0, nz), None, 1.0)
        with m.small():
            for sx in (-0.74, 0.74):
                I = 0x1b1d1e
                for p, q in (((0.24, 0.0), (0.17, 0.2)), ((0.17, 0.2), (0.2, 0.42)), ((-0.26, 0.0), (-0.15, 0.22)), ((-0.15, 0.22), (-0.17, 0.42)), ((-0.17, 0.42), (-0.31, 0.92)), ((-0.17, 0.41), (0.2, 0.41)), ((0.2, 0.42), (0.23, 0.62)), ((0.23, 0.63), (-0.22, 0.66))) if m.lod == 0 else (((0.22, 0.0), (0.22, 0.62)), ((-0.24, 0.0), (-0.17, 0.42)), ((0.22, 0.62), (-0.22, 0.65))): m.bar((sx, p[1], p[0]), (sx, q[1], q[0]), 0.045, I)


def bandstand(m):
    """Eight posts on a granite drum, a boarded ceiling, a green metal roof with a lantern: the stage. Four steps, to the south and a little east."""
    lod = m.lod; F = 1.1; RY = 4.15; V = [2 * pi * i / 8 for i in range(9)]; q = lambda r, t: (r * cos(t), r * sin(t)); ST = 1
    ring8 = [q(4.2, t) for t in V[:8]][::-1]
    m.sweep(ring8, [(0.12, -0.1), (0.12, 0.22), (0.06, 0.26), (0.0, 0.28), (0.0, F - 0.16), (0.1, F - 0.13), (0.14, F - 0.1), (0.14, F - 0.02), (0.1, F)] if lod == 0 else [(0.08, -0.1), (0.0, F - 0.16), (0.14, F - 0.1), (0.12, F)], 'granite', closed=True)
    m.poly([(*q(4.31, t)[:1], F, q(4.31, t)[1]) for t in V[:8]], 'board', (0, 1, 0), None, 1.0, 0x8e8b83)
    for i in range(8):
        t = V[i]; x, z = q(3.9, t)
        with m.at(turn(x, 0, z, 90 - degrees(t))):
            m.box(-0.085, 0.085, F, RY, -0.085, 0.085, TRIM, 1.0, skip='tb')
            if lod < 2: m.box(-0.13, 0.13, F, F + 0.22, -0.13, 0.13, TRIM, 1.0, skip='b'); m.box(-0.13, 0.13, RY - 0.42, RY - 0.3, -0.13, 0.13, TRIM, 1.0)
        a, b = q(3.9, V[i]), q(3.9, V[i + 1]); L = hypot(b[0] - a[0], b[1] - a[1]); an = atan2(-(b[1] - a[1]), b[0] - a[0])
        with m.at(Matrix.Translation((a[0], 0, a[1])) @ Matrix.Rotation(an, 4, 'Y')):
            m.box(0, L, RY - 0.3, RY, -0.07, 0.07, TRIM, 1.0, skip='tlr')
            if lod < 2:
                for x0, k in ((0.085, 1), (L - 0.085, -1)):                                                            # sunburst brackets, seen from both sides
                    for zz in (0.02, -0.02):
                        p = [(x0, RY - 0.3 - 0.55, zz), (x0 + k * 0.62, RY - 0.3, zz), (x0, RY - 0.3, zz)]; cx, cy, cw, ch = _sq['CELL']['fan']; f = lambda u, v: ((cx + 1 + (ch - 2) * u) / 1024, 1 - (cy + ch - 1 - (ch - 2) * v) / 1024)
                        if k * zz < 0: p = p[::-1]
                        m.raw(p, [f(abs(px - x0) / 0.62, (RY - 0.3 - py) / 0.55) for px, py, _ in p], (1, 1, 1), 1.0)
            if i == ST: continue
            if lod == 2: m.box(0, L, F + 0.86, F + 0.95, -0.04, 0.04, TRIM, skip='lr'); continue
            m.box(0.08, L - 0.08, F + 0.88, F + 0.95, -0.06, 0.06, TRIM, 1.0, skip='lr'); m.box(0.08, L - 0.08, F + 0.1, F + 0.16, -0.035, 0.035, TRIM, 1.0, skip='lr'); k = 21 if lod == 0 else 11
            with m.small():
                for j in range(k): xx = 0.085 + (L - 0.17) * (j + 0.5) / k; m.box(xx - 0.02, xx + 0.02, F + 0.16, F + 0.88, -0.02, 0.02, TRIM, 1.0, skip='tb' + ('lr' if lod else ''))
    m.poly([(*q(5.0, t)[:1], RY - 0.04, q(5.0, t)[1]) for t in V[:8]][::-1], 'board', (0, -1, 0), None, 0.0, (1.0, 1.0, 1.0))
    pr = [(5.0, RY - 0.04), (5.12, RY + 0.08), (3.4, RY + 0.72), (1.9, RY + 1.5), (0.72, RY + 2.3)] if lod == 0 else [(5.0, RY - 0.04), (5.12, RY + 0.08), (3.2, RY + 0.8), (0.72, RY + 2.3)] if lod == 1 else [(5.1, RY), (0.6, RY + 2.3)]
    for i in range(8):
        t0, t1 = V[i], V[i + 1]; v = 0.0
        for j, ((r0, y0), (r1, y1)) in enumerate(zip(pr, pr[1:])):
            l = hypot(r1 - r0, y1 - y0); a, b, c, d = q(r0, t0), q(r0, t1), q(r1, t1), q(r1, t0); s = 0.765; p = [(a[0], y0, a[1]), (b[0], y0, b[1]), (c[0], y1, c[1]), (d[0], y1, d[1])]
            if j == 0 and lod < 2: m.poly(p, TRIM, (cos((t0 + t1) / 2), 0.1, sin((t0 + t1) / 2)), None, 1.0)
            else: m.poly(p, 'roof', (0, 1, 0), [(-r0 * s / 2 + i, v), (r0 * s / 2 + i, v), (r1 * s / 2 + i, v + l), (-r1 * s / 2 + i, v + l)], 0.0); v += l
    if lod < 2: m.lathe(0, 0, [(0.56, RY + 2.2), (0.5, RY + 2.75), (0.62, RY + 2.78), (0.62, RY + 2.85)], TRIM, 8, a=1.0); m.lathe(0, 0, [(0.66, RY + 2.85), (0.4, RY + 3.15), (0.12, RY + 3.4), (0.04, RY + 3.5), (0.03, RY + 4.2), (0, RY + 4.22)], 0x3c5247, 8, a=1.0); m.ball(0, RY + 3.75, 0, 0.1, 0xb8913f, 1.0, n=8)
    if lod < 2:
        with m.small(): m.ball(0, RY - 0.34, 0, 0.17, LAMP, 0.92, n=8); m.bar((0, RY - 0.2, 0), (0, RY, 0), 0.03, IRON)
    # the steps on the open side: the floor's edge is 3.88 out there
    t = (V[ST] + V[ST + 1]) / 2
    with m.at(turn(0, 0, 0, 90 - degrees(t))):
        for i in range(4): m.box(-1.2, 1.2, 0, F - 0.22 * (i + 1), 3.9 + 0.36 * i, 4.26 + 0.36 * i, 'granite', skip='kb')
        for k in (-1, 1):
            m.box(*sorted((k * 1.2, k * 1.42)), 0, 0.62, 3.9, 5.36, 'granite', skip='kb')
            if lod < 2:
                with m.small(): m.bar((k * 1.31, F + 0.95, 3.85), (k * 1.31, 1.3, 5.15), 0.05, IRON); m.bar((k * 1.31, 1.3, 5.15), (k * 1.31, 0.62, 5.15), 0.05, IRON)


def flagpole(m, x, z):
    m.lathe(x, z, [(0.34, 0.0), (0.34, 0.12), (0.16, 0.2)], 'granite', 8) if m.lod < 2 else None; m.lathe(x, z, [(0.075, 0.1), (0.045, 10.4)], 0xe6e6e2, (8, 6, 4)[m.lod], a=1.0); m.ball(x, 10.5, z, 0.11, 0xb8913f, 1.0, n=6)
    n = (12, 6, 1)[m.lod]; w, h, y = 2.3, 1.4, 8.85; cx, cy, cw, ch = _sq['CELL']['flag']
    G = [(x + 0.07 + w * i / n * 0.96, z + (0.17 * sin(i / n * 7.5) * (i / n) ** 0.7 if n > 1 else 0), -0.16 * (i / n) ** 1.5) for i in range(n + 1)]
    for i in range(n):
        (xa, za, da), (xb, zb, db) = G[i], G[i + 1]; p = [(xa, y + da, za), (xb, y + db, zb), (xb, y + h + db, zb), (xa, y + h + da, za)]; f = lambda u, v: ((cx + 1 + (cw - 2) * u) / 1024, 1 - (cy + 1 + (ch - 2) * (1 - v)) / 1024); uv = [f(i / n, 0), f((i + 1) / n, 0), f((i + 1) / n, 1), f(i / n, 1)]
        for s in (0, 1): m.raw(p if not s else [(a, b, c - 0.004) for a, b, c in p[::-1]], uv if not s else uv[::-1], (1, 1, 1), 0.0)


def planter(m, x, z, l, seed):
    """A long granite trough on the terrace."""
    m.box(x - 0.42, x + 0.42, 0, 0.55, z - l / 2, z + l / 2, 'granite', skip='bkt' if m.lod == 9 else 'bt'); m.poly([(x - 0.42, 0.55, z - l / 2), (x + 0.42, 0.55, z - l / 2), (x + 0.42, 0.55, z + l / 2), (x - 0.42, 0.55, z + l / 2)], 'granite', (0, 1, 0), None, 0, (0.95,) * 3)
    m.box(x - 0.32, x + 0.32, 0.55, 0.57, z - l / 2 + 0.1, z + l / 2 - 0.1, 'mulch', skip='b'); m.poly([(x - 0.42, 0, z - l / 2), (x + 0.42, 0, z - l / 2), (x + 0.42, 0.55, z - l / 2), (x - 0.42, 0.55, z - l / 2)], 'granite', (0, 0, -1)) if m.lod < 2 else None
    k = max(2, round(l / 1.0))
    for i in range(k):
        zz = z - l / 2 + l * (i + 0.5) / k; mound(m, x, zz, 0.27, 0.42 + 0.14 * rnd(seed, i), 0.55, seed * 10 + i)
        if m.lod == 0: PLANTS.extend((x + s * 0.2, zz + 0.45 * (rnd(seed, i, s) - 0.1), 0.57, seed) for s in (-1, 1))


def loft(m, secs, n, col, a=1.0):
    """A tube through ellipses (x, y, z, rx, rz), closed at the top."""
    P = lambda s, i: (s[0] + s[3] * cos(2 * pi * i / n), s[1], s[2] + s[4] * sin(2 * pi * i / n)); start = len(m.g)
    for s, t in zip(secs, secs[1:]):
        for i in range(n): m.poly([P(s, i), P(s, i + 1), P(t, i + 1), P(t, i)], col, (cos(2 * pi * (i + 0.5) / n), 0.05, sin(2 * pi * (i + 0.5) / n)), None, a)
    rounded(m, start)
    m.poly([P(secs[-1], i) for i in range(n)], col, (0, 1, 0), None, a)


def monument(m, cx, cz):
    """The soldier: granite steps, a die with bronze on four sides, a tapered shaft, a private in a greatcoat with both hands on his rifle."""
    lod = m.lod; LT, BZ, Y = (1.12, 1.11, 1.08), 0x46574c, 6.86
    with m.at(turn(cx, 0, cz, 0)):
        for h, y0, y1 in ((2.2, 0, 0.4), (1.7, 0.4, 0.8)): m.box(-h, h, y0, y1, -h, h, 'granite', skip='b')
        sq4 = lambda h: [(-h, h), (h, h), (h, -h), (-h, -h)]; die = [(0.14, 0.8), (0.14, 1.02), (0.0, 1.14), (0.0, 2.92), (0.06, 2.96), (0.2, 3.1), (0.2, 3.2), (0.0, 3.3)] if lod == 0 else [(0.14, 0.8), (0.0, 1.14), (0.0, 2.92), (0.2, 3.1), (0.2, 3.2), (-0.1, 3.3)]
        m.sweep(sq4(1.1), die, 'granite', closed=True, col=LT); sh = [(0.12, 3.3), (0.12, 3.46), (0.0, 3.56), (-0.24, 6.45), (-0.2, 6.5), (-0.08, 6.6), (-0.08, 6.74), (-0.2, 6.84)] if lod == 0 else [(0.1, 3.3), (0.0, 3.56), (-0.24, 6.45), (-0.08, 6.6), (-0.2, 6.84)] if lod == 1 else [(0.1, 3.3), (-0.24, 6.45), (-0.1, 6.84)]
        m.sweep(sq4(0.8), sh, 'granite', closed=True, col=LT); m.poly([(x, 6.84, z) for x, z in sq4(0.62)], 'granite', (0, 1, 0), None, 0, LT)
        for k in range(4):
            with m.at(turn(0, 0, 0, 90 * k)):
                m.box(-0.62, 0.62, 1.4, 2.44, 1.1, 1.13, BZ, 1.0)
                if lod == 0: m.frame(-0.62, 0.62, 1.4, 2.44, 1.13, 1.15, 0.05, 0x5d6b52, flat=True)
                if lod == 0 and k == 0: text(m, 'HE WENT', 0.13, Matrix.Translation((0, 1.99, 1.137)), 0xb8a878, 1.0, extrude=0, res=1, font='georgiab.ttf', space=1.05); text(m, 'ON TIME', 0.13, Matrix.Translation((0, 1.74, 1.137)), 0xb8a878, 1.0, extrude=0, res=1, font='georgiab.ttf', space=1.05)
        if lod == 2: m.box(-0.28, 0.28, Y, Y + 1.6, -0.18, 0.18, BZ, 1.0, skip='b'); m.box(-0.12, 0.12, Y + 1.6, Y + 2.05, -0.12, 0.12, BZ, 1.0, skip='b'); return
        n = 10 if lod == 0 else 6
        with m.small():
            m.box(-0.42, 0.42, Y - 0.02, Y + 0.05, -0.36, 0.36, BZ, 1.0, skip='b')
            for k in (-1, 1): loft(m, [(k * 0.13, Y + 0.05, 0.05 - 0.03 * k, 0.085, 0.17), (k * 0.13, Y + 0.13, 0.0, 0.085, 0.1), (k * 0.12, Y + 0.6, 0.0, 0.1, 0.11)], max(5, n - 3), BZ)
            loft(m, [(0, Y + 0.42, 0, 0.34, 0.27), (0, Y + 0.8, 0, 0.27, 0.21), (0, Y + 0.98, 0, 0.215, 0.165), (0, Y + 1.25, 0.01, 0.26, 0.185), (0, Y + 1.46, 0, 0.27, 0.165), (0, Y + 1.57, 0, 0.16, 0.12), (0, Y + 1.6, 0, 0.09, 0.09), (0, Y + 1.7, 0.01, 0.085, 0.09)], n, BZ)       # coat, belt, shoulders, collar
            loft(m, [(0, Y + 1.13, 0, 0.29, 0.215), (0, Y + 1.36, 0, 0.345, 0.225), (0, Y + 1.52, 0, 0.22, 0.17), (0, Y + 1.58, 0, 0.13, 0.12)], n, BZ)                                       # the cape on his shoulders
            loft(m, [(0, Y + 1.66, 0.02, 0.07, 0.08), (0, Y + 1.74, 0.02, 0.1, 0.12), (0, Y + 1.86, 0.015, 0.105, 0.125), (0, Y + 1.93, 0.01, 0.11, 0.13), (0, Y + 2.03, 0.05, 0.09, 0.1)], n, BZ)     # head and cap
            m.poly([(-0.09, Y + 1.9, 0.12), (0.09, Y + 1.9, 0.12), (0.06, Y + 1.87, 0.22), (-0.06, Y + 1.87, 0.22)], BZ, (0, 1, 0.3), None, 1.0)
            for k in (-1, 1): loft(m, [(k * 0.3, Y + 1.0, 0.14, 0.04, 0.05), (k * 0.315, Y + 1.07, 0.12, 0.075, 0.085), (k * 0.29, Y + 1.42, 0.0, 0.08, 0.09)], max(5, n - 3), BZ); m.bar((k * 0.32, Y + 1.07, 0.13), (k * 0.03, Y + 1.12 + 0.05 * k, 0.33), 0.09, BZ); m.box(k * 0.03 - 0.055, k * 0.03 + 0.055, Y + 1.07 + 0.05 * k, Y + 1.17 + 0.05 * k, 0.28, 0.39, BZ, 1.0)                  # arms, hands on the barrel
            m.bar((0.0, Y + 0.05, 0.31), (0.0, Y + 1.36, 0.34), 0.05, 0x3a4640); m.bar((0.0, Y + 0.05, 0.3), (0.0, Y + 0.4, 0.31), 0.09, 0x3a4640)


def memorial(m, cx, cz):
    """The names of the war: dark polished stone on a granite platform, two wings swung back."""
    lod = m.lod; DK = 0x2c2e30
    with m.at(Matrix.Translation((cx, 0.0, cz))):
        m.box(-4.4, 4.4, 0, 0.34, -1.8, 1.8, 'granite', skip='b'); m.box(-0.8, 0.8, 0.34, 3.55, -0.3, 0.3, DK, 1.0, skip=''); m.slab([(-0.36, 3.55), (0.36, 3.55), (0.36, 3.67), (0.0, 3.78), (-0.36, 3.67)], -0.88, 0.88, 'granite') if lod < 2 else None
        if lod < 2:
            m.box(-0.98, 0.98, 0.34, 0.5, -0.42, 0.42, 'granite', skip='b'); m.frame(-0.68, 0.68, 0.75, 3.4, 0.3, 0.31, 0.03, 0xa89a6a, flat=True)
        for t, y, w in (('THEY', 2.7, 0.3), ('WENT', 2.35, 0.36), ('WHEN', 2.0, 0.37), ('ASKED', 1.65, 0.41)):
            if lod < 2: text(m, t, 0.2, Matrix.Translation((0, y, 0.306)), 0xb9a872 if lod == 0 else 0xcdb877, 1.0, extrude=0, res=1 - lod, font='georgiab.ttf', space=1.05)
            else: m.qz(-w, w, y + 0.03, y + 0.17, 0.306, 0x85795a, 1.0)                                               # too far to read
        for k in (-1, 1):
            with m.at(turn(k * 0.85, 0, 0, 18 * k)):
                a, b = sorted((0.0, k * 3.0)); m.box(a, b, 0.34, 1.86, -0.2, 0.2, DK, 1.0, skip='b')
                if lod < 2: m.box(a - 0.04, b + 0.04, 1.86, 1.94, -0.24, 0.24, 'granite', skip='')
                with m.small():
                    for c in range(3):
                        for r in range(9 if lod == 0 else 5 if lod == 1 else 0):
                            x = k * (0.22 + 0.93 * c); w = k * (0.45 + 0.3 * rnd(r, c, k)); h = 0.034 if lod == 0 else 0.06; y = 1.72 - r * (0.135 if lod == 0 else 0.243); m.qz(min(x, x + w), max(x, x + w), y - h, y, 0.206, 0x8f9090, 1.0)       # rows of names, too small to read


def lamp(m, x, z, i):
    """A cast-iron post: fluted foot, a slim shaft, a glass globe under a finial, a basket on an arm."""
    lod = m.lod; K = 0x1b1e1d; n = (9, 6, 4)[lod]; y = UP
    with m.small(), m.at(turn(x, y, z, 90 * (i % 4))):
        if lod == 2: m.lathe(0, 0, [(0.2, 0), (0.07, 1.1), (0.065, 4.0)], K, 4, a=1.0); m.ball(0, 4.3, 0, 0.29, LAMP, 0.92, n=6); return
        m.lathe(0, 0, [(0.24, 0.0), (0.24, 0.1), (0.18, 0.16), (0.17, 0.62), (0.2, 0.68), (0.085, 1.08), (0.056, 3.62), (0.1, 3.68), (0.06, 3.76), (0.16, 4.02)] if lod == 0 else [(0.24, 0.0), (0.18, 0.16), (0.17, 0.66), (0.08, 1.05), (0.056, 3.7), (0.16, 4.02)], K, n, a=1.0)
        k = 6 if lod == 0 else 5; m.lathe(0, 0, [(0.13 if j == 0 else 0.0 if j == k else 0.3 * cos(-1.1 + 2.67 * j / k), 4.3 + 0.3 * sin(-1.1 + 2.67 * j / k)) for j in range(k + 1)], LAMP, 10, a=0.92)
        m.lathe(0, 0, [(0.12, 4.57), (0.035, 4.65), (0.05, 4.71), (0.0, 4.86)] if lod == 0 else [(0.1, 4.57), (0.0, 4.86)], K, 6 if lod == 0 else 4, a=1.0)
        m.bar((0.05, 3.42, 0), (0.62, 3.42, 0), 0.028, K); m.bar((0.05, 3.18, 0), (0.42, 3.41, 0), 0.02, K) if lod == 0 else None
        for q in (-0.17, 0.17): m.bar((0.6, 3.41, 0), (0.6 + q, 3.1, 0), 0.012, K) if lod == 0 else None
        if lod == 1: m.bar((0.6, 3.42, 0), (0.6, 3.2, 0), 0.02, K)
        m.lathe(0.6, 0, [(0.05, 2.82), (0.2, 2.92), (0.25, 3.08)], 0x4b3b28, 8 if lod == 0 else 7)
        m.lathe(0.6, 0, [(0.27, 3.03), (0.24, 3.2), (0.0, 3.27)] if lod == 0 else [(0.26, 3.05), (0.0, 3.25)], 'hedge', 8 if lod == 0 else 7, col=(1.3, 1.25, 1.1))


def standing(m):
    """What rises off the ground: the stage, hedges, bushes, benches, the pole. Its far version throws the square's shadow."""
    x, z = MEM; hedge(m, [(x - 5.4, z - 3.35), (x - 1.6, z - 3.35)]); hedge(m, [(x + 1.6, z - 3.35), (x + 5.4, z - 3.35)])
    monument(m, 0, 21.0); memorial(m, x, z)
    for i, (x, z) in enumerate(LAMPS): lamp(m, x, z, i)
    bandstand(m); hedge(m, [(-22.6, 3.4), (-22.6, 16.0)], 0.75, 0.75); hedge(m, [(-22.6, 21.6), (-22.6, 29.6)], 0.75, 0.75)
    for i, (z, l) in enumerate(((-9.5, 2.6), (3.3, 3.0), (11.5, 3.0), (26.5, 3.0))): planter(m, -24.9, z, l, 14 + i)
    for r, a in BENCH: t = radians(a); seat(m, r * cos(t), r * sin(t), -90 - a)
    for z in (-3.0, 7.4, 15.6): seat(m, -25.0, z, 90)
    for k, z in ((-1, -17.0), (1, -14.5), (-1, 15.2), (1, 26.0)): seat(m, k * 2.75, z, 90 if k < 0 else -90)
    for i, (x, z, r) in enumerate(((21.2, 3.9, 0.95), (21.0, -4.2, 0.85), (-15.8, -9.2, 0.9), (5.4, -23.6, 0.8), (-5.4, -23.6, 0.8))): mound(m, x, z, r, r * 1.35, 0.0, 200 + i, n=14)
    flagpole(m, 20.4, -11.5)
    return m


def sh(lod): return standing(SM(2))


def sq(lod):
    m = SM(lod); N0, S0 = -26.0, 30.5
    # walks: from the hall to the south street through the middle, from the bus stop to the arts center, and the two short cuts people take
    strip(m, (0, N0), (0, -PLAZA + 0.25), 3.2); strip(m, (0, PLAZA - 0.25), (0, S0), 3.2)
    strip(m, (PLAZA - 0.25, 0), (28.5, 0), SW, y=UP - 0.002); strip(m, (-24.0, 0), (-PLAZA + 0.25, 0), SW, y=UP - 0.002)
    for (ax, az), (bx, bz) in (((-19.0, N0 + 0.1), (-5.9, -6.3)), ((6.0, 6.0), (27.0, 27.6))): strip(m, (ax, az), (bx, bz), SW, y=UP - 0.006)
    # round the bandstand: brick in rings with two lines of granite
    disc(m, 0, 0, 3.6, 5.6, 'slab' if lod == 2 else 'paver', rows=2, y=UP + 0.004); disc(m, 0, 0, 5.6, 5.85, 'granite', rows=2, y=UP + 0.004); disc(m, 0, 0, 5.85, PLAZA - 0.25, 'paver', rows=2, y=UP + 0.004); disc(m, 0, 0, PLAZA - 0.25, PLAZA, 'granite', rows=2, y=UP + 0.004)
    # the soldier's circle
    disc(m, 0, 21.0, 2.0, 4.3, 'paver', rows=2, y=UP + 0.004); disc(m, 0, 21.0, 4.3, 4.55, 'granite', rows=2, y=UP + 0.004)
    # the forecourt under the hall's steps, and the terrace along the glass of the arts center
    m.poly([(-22.4, UP, -32.45), (22.4, UP, -32.45), (22.4, UP, N0), (-22.4, UP, N0)], 'slab', (0, 1, 0)); m.poly([(-22.4, UP + 0.004, N0), (22.4, UP + 0.004, N0), (22.4, UP + 0.004, N0 - 0.45), (-22.4, UP + 0.004, N0 - 0.45)], 'paver', (0, 1, 0))
    m.poly([(-28.45, UP, -14.0), (-24.4, UP, -14.0), (-24.4, UP, S0), (-28.45, UP, S0)], 'slab', (0, 1, 0)); m.poly([(-24.4, UP, -14.0), (-23.95, UP, -14.0), (-23.95, UP, S0), (-24.4, UP, S0)], 'paver', (0, 1, 0), [(-14, 0), (-14, 0.45), (S0, 0.45), (S0, 0)])
    # the names of the war, moved out of the hall's way to a place of their own
    x, z = MEM; m.poly([(x - 5.6, UP, z - 2.8), (x + 5.6, UP, z - 2.8), (x + 5.6, UP, z + 3.6), (x - 5.6, UP, z + 3.6)], 'paver', (0, 1, 0)); strip(m, (x, z - 2.8), (x, N0 + 0.1), SW, y=UP - 0.002)
    standing(m)
    for i, (a0, a1) in enumerate(((114, 162), (13, 35), (240, 260), (281, 311))): bed(m, 0, 0, 11.9, 13.3, a0, a1, i + 1)
    for k in (-1, 1): rect_bed(m, *sorted((k * 6.6, k * 19.6)), -32.35, -30.75, 6 + k)
    for k in (-1, 1): rect_bed(m, *sorted((k * 3.4, k * 8.2)), 28.2, 29.9, 10 + k, 's')
    for i, (x, z) in enumerate(TREES): disc(m, x, z, 0, 1.15, 'mulch', y=UP + 0.01, n=(14, 10, 6)[lod])
    if lod < 2:                                                                                                     # a small bronze by the south walk
        with m.at(turn(-3.0, 0, 16.9, 40)): m.box(-0.5, 0.5, 0, 0.5, -0.32, 0.32, 'granite', skip='b'); m.cell((-0.46, 0.52, 0.28), (0.46, 0.52, 0.28), (0.46, 0.66, -0.1), (-0.46, 0.66, -0.1), 'plaque', 1.0); m.poly([(-0.46, 0.5, 0.28), (0.46, 0.5, 0.28), (0.46, 0.52, 0.28), (-0.46, 0.52, 0.28)], 0x4a3c28, (0, 0, 1))
    return m


def fl(lod):
    """What flowers in the beds, out of the ground from spring to fall. A tuft of leaves and a few heads for each plant."""
    m = SM(lod); P = {1: (0xd8a33a, 0xc9552c), 2: (0x8a5aa8, 0xd9d3e6), 3: (0xc24a6a, 0xe8b7c4), 4: (0xd8a33a, 0xe7dcc0), 5: (0xe4e0d4, 0xb9c3df), 7: (0xe4e0d4, 0xc9a0bf), 9: (0xc9552c, 0xd8a33a), 11: (0xc9552c, 0xd8a33a)}
    with m.small():
        for i, (x, z, y, b) in enumerate(PLANTS):
            if lod and i % 2: continue
            c = P.get(b, (0xc24a6a, 0x8a5aa8)); h = 0.24 + 0.12 * rnd(i, 1); k = 1.5 if lod else 1.0
            for j in range(3 if lod == 0 else 2):                                                                   # leaves
                a = j * 2.1 + i; r = 0.15 * k; dx, dz = cos(a) * r, sin(a) * r; g = 0.8 + 0.4 * rnd(i, j)
                p = [(x - dx * 0.4, y, z - dz * 0.4), (x + dz * 0.5, y + h * 0.45, z - dx * 0.5), (x + dx, y + h * 1.0, z + dz), (x - dz * 0.5, y + h * 0.45, z + dx * 0.5)]; m.cell(*p, 'leaf', 0.0, (g, g, g)); m.cell(*p[::-1], 'leaf', 0.0, (g * 0.7,) * 3)
            for j in range(4 if lod == 0 else 3):                                                                   # heads: six-sided, tipped this way and that
                a, r = 2.4 * j + i, 0.02 + 0.12 * rnd(i, j, 7); fx, fz, fy, s = x + cos(a) * r, z + sin(a) * r, y + h * (0.62 + 2.4 * r + 0.12 * rnd(i, j, 3)), (0.032 + 0.016 * rnd(i, j, 5)) * k; tx, tz = cos(a) * r * 5, sin(a) * r * 5; n = 5 if lod == 0 else 4
                m.poly([(fx + s * cos(2 * pi * q / n), fy - s * (cos(2 * pi * q / n) * tx + sin(2 * pi * q / n) * tz), fz + s * sin(2 * pi * q / n)) for q in range(n)], c[j % 3 == 2], (0, 1, 0))
    return m


# ── The library, the flats and the fire station ──────────────────────────────────────────────────────────────────────
# Three brick buildings north and west of the square, in the hall's sheet; their occlusion and lamplight have an atlas of their own
# (downtown3_p, phones _k). Origin: the front left corner at the ground. Places, collision and doors are in src/world/elmStreet.ts: keep the
# numbers in step.

LBR, FLR, STR = tint('rbrick', 0x844538), tint('rbrick', 0x6b3a33), tint('rbrick', 0x7e483d)
PALEST, FRAME, GUT, CAPG, PINE, BLOCK = tint('ashlar', 0xaaa59b), 0x2f2926, 0x3a2f29, 0x7c9484, 0x3f6f58, tint('ashlar', 0xa59a8c)
CREAM, REV = 0xe4dfd2, tint('stone', 0xa39d92)


def slope(m, pts, reg='slate', a=0.0, col=None, down=False):
    """A flat piece of roof, its courses level whichever way it faces."""
    V = [Vector(p) for p in pts]; n = Vector((0, 0, 0))
    for i in range(1, len(V) - 1): n += (V[i] - V[0]).cross(V[i + 1] - V[0])
    n.normalize()
    if (n.y < 0) != down: n = -n
    if isinstance(reg, int): m.poly(pts, reg, n, None, a); return
    t = Vector((0, 1, 0)).cross(n).normalized(); b = n.cross(t); b = b if b.y > 0 else -b; lo = min(v.dot(b) for v in V); m.poly(pts, reg, n, [(v.dot(t), v.dot(b) - lo) for v in V], a, col)


def rock(m, pts, z, o, k, edge=0.035, reg='granite'):
    """A rough-faced stone in a wall: an outline in (x, y), its face standing o proud with split edges. No two the same shade."""
    g = 0.84 + 0.16 * rnd(k, pts[0][0], pts[0][1]); c = (g, g * 0.99, g * 0.965)
    if m.lod: m.poly([(x, y, z + o * 0.7) for x, y in pts], reg, (0, 0, 1), None, 0, c); return
    cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts); q = []
    for x, y in pts: l = hypot(x - cx, y - cy); e = min(edge, l * 0.3) / l; q.append((x + (cx - x) * e, y + (cy - y) * e, z + o))
    m.poly(q, reg, (0, 0, 1), None, 0, c)
    for i in range(len(pts)):
        j = (i + 1) % len(pts); (ax, ay), (bx, by) = pts[i], pts[j]; ox, oy = by - ay, -(bx - ax)
        if ox * ((ax + bx) / 2 - cx) + oy * ((ay + by) / 2 - cy) < 0: ox, oy = -ox, -oy
        m.poly([(ax, ay, z - 0.01), (bx, by, z - 0.01), q[j], q[i]], reg, (ox, oy, 0.01), None, 0, c)


def rockbox(m, x0, x1, y0, y1, z, o, k, edge=0.035): rock(m, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z, o * (0.8 + 0.4 * rnd(k, x0, 5)), k, edge)


def rockrun(m, x0, x1, y0, y1, z, o, k, l=0.95):
    """A course of them, end to end."""
    if m.lod == 2: m.qz(x0, x1, y0, y1, z + 0.02, 'granite'); return
    if m.lod == 1: m.box(x0, x1, y0, y1, z, z + o * 0.7, 'granite', skip='kb'); return
    n = max(1, round((x1 - x0) / l)); X = [x0 + (x1 - x0) * (i + (0.22 * (rnd(k, i) - 0.5) if 0 < i < n else 0)) / n for i in range(n + 1)]
    for a, b in zip(X, X[1:]): rockbox(m, a + 0.004, b - 0.004, y0, y1, z, o, k)


def quoins(m, x, side, y0, y1, z, k, o=0.045, w=(0.2, 0.36), h=0.34):
    """Long and short stones up an edge at x; side: which way they reach into the wall."""
    n = max(1, round((y1 - y0) / h)); h = (y1 - y0) / n
    if m.lod == 2: return
    if m.lod == 1: a, b = sorted((x, x + side * sum(w) / 2)); m.qz(a, b, y0, y1, z + o * 0.7, 'granite'); return
    for i in range(n): a, b = sorted((x, x + side * w[i % 2])); rockbox(m, a, b, y0 + i * h + 0.004, y0 + (i + 1) * h - 0.004, z, o, k + i, 0.025)


def voussoirs(m, xc, yc, r0, r1, z, k, n=11, o=0.06):
    """A round arch of rough stones: every other one longer and prouder."""
    if m.lod: ring(m, xc, yc, r0, r1 + 0.06, z, z + (0.03 if m.lod == 2 else 0.05), 'granite', n=8 if m.lod == 1 else 5, inner=False); return
    for i in range(n):
        big = i % 2 == 0; a0, a1 = radians(180 * i / n + 0.35), radians(180 * (i + 1) / n - 0.35); s = 0.035 if big else 0.0; r = r1 + (0.17 if big else 0.0)
        rock(m, [(xc + q * cos(t), yc + q * sin(t)) for q, t in ((r0, a0), (r0, (a0 + a1) / 2), (r0, a1), (r, a1 + s * 0.6), (r, a0 - s * 0.6))], z, o * (1.6 if big else 1.0), k + i)


def gutter(m, x0, x1, y, z, dent=True):
    """The dark wooden cornice under a roof's edge, on the front of a wall in this frame."""
    if m.lod == 2: m.box(x0, x1, y - 0.3, y + 0.02, z, z + 0.3, GUT, skip='k'); return
    if dent: m.qz(x0, x1, y - 0.5, y - 0.3, z + 0.03, 'dentil', 0, tint('dentil', 0x4a3a31)); m.poly([(x0, y - 0.5, z), (x1, y - 0.5, z), (x1, y - 0.5, z + 0.03), (x0, y - 0.5, z + 0.03)], GUT, (0, -1, 0))
    for a, b, o in ((0.3, 0.17, 0.1), (0.17, 0.0, 0.3)) if m.lod == 0 else ((0.3, 0.0, 0.28),): m.box(x0, x1, y - a, y - b, z, z + o, GUT, 1.0, skip='k')
    if m.lod == 0:
        with m.small(): m.box(x0, x1, y - 0.03, y + 0.05, z + 0.24, z + 0.36, GUT, 1.0, skip='kb')


def coping(m, a, b, z0, z1, h=0.2):
    """A stone slope along a gable from its foot a to its top b (x, y), between z0 and z1, with a block at the foot."""
    (ax, ay), (bx, by) = a, b; l = hypot(bx - ax, by - ay); nx, ny = -(by - ay) / l, (bx - ax) / l; nx, ny = (nx, ny) if ny > 0 else (-nx, -ny)
    p = [(ax - nx * 0.03, ay - ny * 0.03), (bx - nx * 0.03, by - ny * 0.03), (bx + nx * h, by + ny * h), (ax + nx * h, ay + ny * h)]
    m.poly([(x, y, z1) for x, y in p], 'granite', (0, 0, 1)); m.poly([(x, y, z0) for x, y in p], 'granite', (0, 0, -1))
    slope(m, [(*p[3], z0), (*p[2], z0), (*p[2], z1), (*p[3], z1)], 'granite'); m.poly([(*p[0], z0), (*p[1], z0), (*p[1], z1), (*p[0], z1)], 'granite', (-nx, -ny, 0)); m.poly([(*p[0], z0), (*p[3], z0), (*p[3], z1), (*p[0], z1)], 'granite', (ax - bx, ay - by, 0))
    if m.lod < 2: s = 1 if bx > ax else -1; x0, x1 = sorted((ax - s * 0.1, ax + s * 0.42)); m.box(x0, x1, ay - 0.55, ay + 0.26, z0 - 0.02, z1 + 0.03, 'granite', skip='')


def bigwin(m, x0, x1, y0, y1, parts, rows, lit, z, seed, stone=0.3, d=0.26):
    """The library's windows: dark timber, stone sill, a head of rough stones that steps up in the middle."""
    hwin(m, x0, x1, y0, y1, d, parts, lit, rows, z=z, col=FRAME, rv='stone', rc=REV, sill=False)
    if m.lod == 2: m.qz(x0 - 0.15, x1 + 0.15, y1, y1 + stone, z + 0.03, 'granite'); return
    m.box(x0 - 0.12, x1 + 0.12, y0 - 0.2, y0, z - 0.02, z + 0.1, 'granite', skip='k')
    if m.lod: m.qz(x0 - 0.2, x1 + 0.2, y1, y1 + stone, z + 0.04, 'granite'); return
    w = x1 - x0 + 0.44; n = max(1, round(w / 0.55)); n += 1 - n % 2
    for i in range(n): a = x0 - 0.22 + w * i / n; rockbox(m, a + 0.004, a + w / n - 0.004, y1, y1 + stone + (0 if n < 3 else 0.18 if i == n // 2 else 0.07 if i in (0, n - 1) else 0), z, 0.05 + (0.03 if i == n // 2 else 0), seed + i)


def cellar(m, H, z):
    """Low windows in the stone of the base, whose face is at z."""
    for h in H:
        if m.lod == 0: m.reveal(*h, 0.2, 'ashlar', col=PALEST, z=z); m.pane(*h, z - 0.18, False); m.frame(*h, z - 0.18, z - 0.12, 0.05, FRAME, flat=True)
        elif m.lod == 1: m.pane(*h, z + 0.02, False)


# the library: a low wing on the left, a tall block with a gable to the street, the round tower, the three arches

LB_FL, LB_X, LB_BASE = 1.36, 26.0, 1.2
LB_ARCH, LB_R, LB_SP, LB_ZP, LB_ZB = (18.0, 21.0, 24.0), 1.16, 3.86, -0.5, -3.1      # arches: middles, half width, spring; the face of the porch and its back wall
LB_TW = (14.65, -0.75, 1.6)                                                               # the tower: middle, half width


def lb_wing(m):
    """The low wing: a slate hip, two broad windows to the street."""
    x1, z0, z1, ye, yr = 6.4, -2.6, -13.0, 5.5, 9.0; Lz = z0 - z1; zc = (z0 + z1) / 2; cut = m.lod < 2
    H = [(0.75, 2.75, 2.35, 4.6), (3.75, 5.75, 2.35, 4.6)]; C = [(1.2, 2.3, 0.4, 0.95), (4.2, 5.3, 0.4, 0.95)]
    m.wall(0, x1, LB_BASE, ye, H if cut else [], 'rbrick', z0, 0, LBR); m.wall(-0.06, x1, -0.3, LB_BASE, C if m.lod == 0 else [], 'ashlar', z0 + 0.06, 0, PALEST); cellar(m, C, z0 + 0.06)
    for i, h in enumerate(H): bigwin(m, *h, (0.5,), (3.9,), i == 0, z0, 10 + i)
    rockrun(m, -0.08, x1, LB_BASE - 0.02, LB_BASE + 0.2, z0, 0.1, 3); gutter(m, -0.25, x1, ye, z0)
    with m.at(turn(0, 0, z1, -90)):
        S = [(1.6, 3.2, 2.35, 4.6), (4.4, 6.0, 2.35, 4.6), (7.2, 8.8, 2.35, 4.6)]
        m.wall(0, Lz, LB_BASE, ye, S if cut else [], 'rbrick', 0, 0, LBR); m.wall(0, Lz + 0.06, -0.3, LB_BASE, [], 'ashlar', 0.06, 0, PALEST); rockrun(m, 0, Lz + 0.08, LB_BASE - 0.02, LB_BASE + 0.2, 0, 0.1, 5, 1.2); gutter(m, -0.25, Lz + 0.25, ye, 0)
        for i, h in enumerate(S): bigwin(m, *h, (0.5,), (3.9,), i == 1, 0, 20 + i)
    with m.at(turn(x1, 0, z1, 180)):
        S = [(1.2, 2.4, 2.5, 4.4), (4.0, 5.2, 2.5, 4.4)]; m.wall(0, x1, -0.3, ye, S if cut else [], 'rbrick', 0, 0, LBR); m.box(0, x1 + 0.06, -0.3, LB_BASE + 0.1, 0, 0.07, 'ashlar', 0, PALEST, skip='kb'); gutter(m, -0.2, x1 + 0.25, ye, 0, False)
        for i, h in enumerate(S): bigwin(m, *h, (0.5,), (3.8,), i == 0, 0, 30 + i)
    m.poly([(x1, -0.3, z1), (x1, -0.3, -11), (x1, ye, -11), (x1, ye, z1)], 'rbrick', (1, 0, 0), None, 0, LBR)
    e = 0.34; a, b, c, hx, y = -e, z0 + e, z1 - e, 3.6, ye - 0.02
    slope(m, [(a, y, b), (x1, y, b), (x1, yr, zc), (hx, yr, zc)]); slope(m, [(x1, y, c), (a, y, c), (hx, yr, zc), (x1, yr, zc)]); slope(m, [(a, y, c), (a, y, b), (hx, yr, zc)]); m.poly([(x1, y, c), (x1, y, b), (x1, yr, zc)], 'rbrick', (1, 0, 0), None, 0, LBR)
    if cut: m.bar((hx, yr + 0.02, zc), (x1, yr + 0.02, zc), 0.2, 0x5b6063, 1.0, d=0.1)


def lb_hall(m):
    """The tall block: slate from end to end, a gable to the street with the great window in it, a gable on the left with a round one."""
    lod = m.lod; cut = lod < 2; x0, x1, D, ye, yr = 6.4, 15.8, -11.0, 7.0, 12.0; zc = D / 2
    g0, g1, gz, gx, ga = 7.7, 12.9, 0.35, 10.3, 11.6                                                          # the gable to the street
    big = (gx - 1.75, gx + 1.75, 2.65, 6.7); C = [(gx - 1.6, gx - 0.75, 0.42, 1.0), (gx - 0.42, gx + 0.42, 0.42, 1.0), (gx + 0.75, gx + 1.6, 0.42, 1.0)]; yg = ye + 0.1
    m.wall(x0, g0, LB_BASE, ye, [], 'rbrick', 0, 0, LBR); m.wall(x0, g0, -0.3, LB_BASE, [], 'ashlar', 0.06, 0, PALEST); rockrun(m, x0 - 0.05, g0, LB_BASE - 0.02, LB_BASE + 0.2, 0, 0.1, 41); gutter(m, x0, g0, ye, 0)
    m.wall(g0, g1, LB_BASE, yg, [big] if cut else [], 'rbrick', gz, 0, LBR); m.wall(g0 - 0.04, g1, -0.3, LB_BASE, C if lod == 0 else [], 'ashlar', gz + 0.06, 0, PALEST); cellar(m, C, gz + 0.06); rockrun(m, g0 - 0.06, g1, LB_BASE - 0.02, LB_BASE + 0.2, gz, 0.1, 43)
    bigwin(m, *big, (0.27, 0.73), (5.35,), True, gz, 50, 0.42, 0.3); m.poly([(g0, yg, gz), (g1, yg, gz), (gx, ga, gz)], 'rbrick', (0, 0, 1), None, 0, LBR)
    if cut:
        for k in (-1, 1): quoins(m, gx + k * 1.75, k, 2.65, 6.7, gz, 60 + k, 0.05, (0.14, 0.28), 0.5)
        m.pane(gx - 0.17, gx + 0.17, 8.2, 9.3, gz + 0.02, False); m.frame(gx - 0.2, gx + 0.2, 8.17, 9.33, gz, gz + 0.05, 0.04, FRAME, flat=True)      # a slit in the gable
        for k in (-1, 1): quoins(m, gx + k * 0.2, k, 8.1, 9.4, gz, 72 + k * 3, 0.05, (0.1, 0.2), 0.26)
        rockbox(m, gx - 0.42, gx + 0.42, 9.4, 9.66, gz, 0.07, 77); rockbox(m, gx - 0.34, gx + 0.34, 7.94, 8.1, gz, 0.06, 78); rockrun(m, g0 + 0.3, g1 - 0.3, yg + 0.12, yg + 0.29, gz, 0.05, 80, 0.8)
    for x, k in ((g0, -1), (g1, 1)): m.poly([(x, -0.3, 0), (x, -0.3, gz), (x, yg, gz), (x, yg, 0)], 'rbrick', (k, 0, 0), None, 0, LBR)
    for a in ((g0 - 0.22, yg - 0.37), (g1 + 0.22, yg - 0.37)): coping(m, a, (gx, ga), gz - 0.28, gz + 0.1, 0.16)
    if cut: m.lathe(gx, gz - 0.09, [(0.13, ga), (0.16, ga + 0.36), (0.06, ga + 0.44), (0.12, ga + 0.56), (0.0, ga + 0.72)], 'granite', 6 if lod else 8)
    # the left gable, over the wing's roof
    with m.at(turn(x0, 0, D, -90)):
        L = -D; cy = 10.15; m.wall(0, L, -0.3, ye, [], 'rbrick', 0, 0, LBR); m.poly([(0, ye, 0), (L, ye, 0), (L / 2, yr, 0)], 'rbrick', (0, 0, 1), None, 0, LBR)
        if cut: m.poly([(a, b, 0.03) for a, b in apts(L / 2, cy, 0.4, 14 if lod == 0 else 8, 0, 360)[:-1]], GLASS, (0, 0, 1), None, 0.2)
        if lod == 0:
            for i in range(10): t0, t1 = radians(36 * i + 0.6), radians(36 * (i + 1) - 0.6); rock(m, [(L / 2 + q * cos(t), cy + q * sin(t)) for q, t in ((0.4, t0), (0.4, t1), (0.74, t1), (0.74, t0))], 0, 0.07, 90 + i)
        elif cut: ring(m, L / 2, cy, 0.4, 0.74, 0, 0.05, 'granite', n=8, a0=0, a1=360, inner=False)
        for a in ((-0.2, ye - 0.18), (L + 0.2, ye - 0.18)): coping(m, a, (L / 2, yr), -0.36, 0.08, 0.17)
    # the back: two rows of plain windows
    with m.at(turn(LB_X, 0, D, 180)):
        a, b = LB_X - x1, LB_X - x0; H = [(a + 0.9 + 2.15 * i, a + 2.1 + 2.15 * i, y, y + 2.0) for i in range(4) for y in (2.0, 4.6)]
        m.wall(a, b, -0.3, ye, H if cut else [], 'rbrick', 0, 0, LBR); m.box(a, b, -0.3, LB_BASE + 0.1, 0, 0.07, 'ashlar', 0, PALEST, skip='kb'); gutter(m, a, b, ye, 0, False)
        for i, h in enumerate(H): hwin(m, *h, 0.2, (0.5,), rnd(i, 4) > 0.6, (), z=0, col=FRAME, rv='stone', rc=REV, sill=False); m.box(h[0] - 0.12, h[1] + 0.12, h[2] - 0.18, h[2], 0, 0.08, 'granite', skip='k') if cut else None
    m.poly([(x1, -0.3, D), (x1, -0.3, 0), (x1, ye, 0), (x1, yr, zc), (x1, ye, D)], 'rbrick', (1, 0, 0), None, 0, LBR); m.wall(g1, x1, -0.3, ye, [], 'rbrick', 0, 0, LBR)
    e = 0.3; k = (yr - ye) / (-zc); y = ye - e * k; xa = x0 + 0.3
    slope(m, [(xa, y, e), (x1, y, e), (x1, yr, zc), (xa, yr, zc)]); slope(m, [(x1, y, D - e), (xa, y, D - e), (xa, yr, zc), (x1, yr, zc)])
    zb = zc + (yr - ga) / k; ze = -(yg - ye) / k                                                             # the street gable's roof runs back into the big one
    for xe in (g0, g1): slope(m, [(xe, yg, gz - 0.25), (gx, ga, gz - 0.25), (gx, ga, zb - 0.3), (xe, yg, ze - 0.3)])
    if cut: m.bar((xa, yr + 0.02, zc), (x1, yr + 0.02, zc), 0.22, 0x5b6063, 1.0, d=0.1); m.bar((gx, ga + 0.02, gz - 0.25), (gx, ga + 0.02, zb), 0.18, 0x5b6063, 1.0, d=0.08)
    with m.at(Matrix.Translation((13.9, 0, -8.6))):                                                          # a chimney
        m.box(-0.55, 0.55, 8.0, 13.2, -0.42, 0.42, 'rbrick', 0, LBR, skip='b'); m.box(-0.64, 0.64, 13.2, 13.45, -0.51, 0.51, 'granite', skip='')


def lb_tower(m):
    """The round tower: brick to the eaves, two storeys of narrow windows, a small copper bell on top with a spike."""
    lod = m.lod; cx, cz, r = LB_TW; n = (32, 16, 8)[lod]; yt = 10.3; cut = lod < 2; w = 13
    P = lambda t, y, q: (cx + q * sin(radians(t)), y, cz + q * cos(radians(t)))
    H = [(c - w, c + w, y0, y1) for c in (-24, 24) for y0, y1 in ((3.0, 5.7), (7.1, 8.7))]
    m.lathe(cx, cz, [(r + 0.08, -0.3), (r + 0.08, LB_BASE - 0.02)], 'ashlar', n, col=PALEST); m.lathe(cx, cz, [(r + 0.08, LB_BASE - 0.02), (r + 0.13, LB_BASE + 0.02), (r + 0.1, LB_BASE + 0.18), (r, LB_BASE + 0.22)] if cut else [(r + 0.1, LB_BASE - 0.02), (r + 0.1, LB_BASE + 0.2), (r, LB_BASE + 0.2)], 'granite', n)
    m.drum(cx, cz, r, LB_BASE + 0.2, yt, H if cut else [], 'rbrick', n, -180, 180, 0, LBR)
    for i, h in enumerate(H):
        hw = r * sin(radians(w)); q = r * cos(radians(w))
        with m.at(turn(cx, 0, cz, (h[0] + h[1]) / 2) @ Matrix.Translation((0, 0, q))): bigwin(m, -hw, hw, h[2], h[3], (), ((h[2] + h[3]) / 2,), i % 3 == 0, 0.0 if cut else r - q, 130 + 4 * i, 0.26, 0.16)
    if cut:
        for y, h, o in ((6.2, 0.2, 0.06), (9.35, 0.18, 0.06)): m.lathe(cx, cz, [(r, y), (r + o, y + 0.02), (r + o, y + h), (r, y + h + 0.02)], 'granite', n)
        m.lathe(cx, cz, [(r, yt - 0.42), (r + 0.06, yt - 0.42), (r + 0.06, yt - 0.24), (r + 0.16, yt - 0.18), (r + 0.18, yt - 0.02), (r + 0.3, yt + 0.02), (r + 0.33, yt + 0.12)] if lod == 0 else [(r, yt - 0.42), (r + 0.08, yt - 0.3), (r + 0.33, yt + 0.08)], CAPG, n, a=1.0)
    bell = [(r + 0.33, yt + 0.12), (r + 0.13, yt + 0.28), (r - 0.06, yt + 0.52), (r - 0.19, yt + 0.88), (r - 0.27, yt + 1.28), (r - 0.41, yt + 1.64), (r - 0.66, yt + 1.94), (r - 0.98, yt + 2.14), (r - 1.26, yt + 2.36), (r - 1.4, yt + 2.75)]
    m.lathe(cx, cz, bell if lod == 0 else [bell[i] for i in (0, 2, 4, 6, 9)] if lod == 1 else [(r + 0.3, yt), (r - 0.1, yt + 0.6), (r - 0.35, yt + 1.5), (0.2, yt + 2.4)], CAPG, n, a=1.0)
    if lod == 0:                                                                                              # the seams in the copper
        with m.small():
            for i in range(12):
                for (ra, ya), (rb, yb) in zip(bell[1:8], bell[2:9]): m.bar(P(30 * i, ya, ra + 0.01), P(30 * i, yb, rb + 0.01), 0.035, 0x6f8778)
    yb = yt + 2.7
    if cut: m.lathe(cx, cz, [(0.2, yb), (0.24, yb + 0.06), (0.12, yb + 0.14), (0.09, yb + 0.3), (0.19, yb + 0.42), (0.2, yb + 0.52), (0.1, yb + 0.66), (0.05, yb + 0.8), (0.035, yb + 1.7), (0.0, yb + 2.3)], CAPG, 8 if lod == 0 else 5, a=1.0); m.ball(cx, yb + 1.5, cz, 0.09, 0xb8913f, 1.0, n=6)
    else: m.lathe(cx, cz, [(0.2, yb - 0.2), (0.0, yb + 2.3)], CAPG, 4)


def caged(m, x, y, z):
    """A square iron lantern on a short chain."""
    with m.small(): m.bar((x, y, z), (x, y - 0.35, z), 0.025); m.box(x - 0.11, x + 0.11, y - 0.8, y - 0.42, z - 0.11, z + 0.11, LAMP, 0.92, skip=''); m.lathe(x, z, [(0.21, y - 0.43), (0.05, y - 0.33)], IRON, 4, a=1.0); m.box(x - 0.13, x + 0.13, y - 0.84, y - 0.8, z - 0.13, z + 0.13, IRON, 1.0, skip='')
    if m.lod == 0:
        with m.small():
            for i, j in ((-1, -1), (-1, 1), (1, -1), (1, 1)): m.bar((x + i * 0.115, y - 0.8, z + j * 0.115), (x + i * 0.115, y - 0.42, z + j * 0.115), 0.03)


def lb_porch(m):
    """Three round arches of rough pale stone over a broad flight of steps, a porch behind them, the name above."""
    lod = m.lod; cut = lod < 2; x0, x1, z, zb, D, ye, yr = 15.8, LB_X, LB_ZP, LB_ZB, -8.3, 6.6, 10.2; zc = (z + D) / 2; r, ys, F = LB_R, LB_SP, LB_FL
    holes = [(x - r, x + r, F, ys + r) for x in LB_ARCH]; m.wall(x0, x1, F if cut else -0.3, ye, holes, 'rbrick', z, 0, LBR)
    if cut: m.wall(x0, x1, -0.3, F, [], 'ashlar', z, 0, PALEST)
    for i, x in enumerate(LB_ARCH):
        spandrel(m, x, ys, r, ys + r, z, 'rbrick', LBR); voussoirs(m, x, ys, r - 0.015, r + 0.27, z, 200 + 12 * i)
        if cut: intrados(m, x, F, ys, r, z, 0.62, 'stone', tint('stone', 0xa9a49a), False)
    ps = [(x0 + 0.35, LB_ARCH[0] - r)] + [(a + r, b - r) for a, b in zip(LB_ARCH, LB_ARCH[1:])] + [(LB_ARCH[2] + r, x1)]
    for i, (a, b) in enumerate(ps):                                                                           # the piers: a plinth, quoins up both edges, a moulded block under the arches
        if not cut: m.qz(a, b, ys - 0.3, ys, z + 0.03, 'granite'); continue
        m.box(a - 0.05, min(b + 0.05, x1 + 0.06), F - 0.02, F + 0.5, z - 0.3, z + 0.1, 'granite', skip='kb'); q = (0.16, 0.28) if b - a < 1 else (0.22, 0.4)
        if i: quoins(m, a, 1, F + 0.5, ys - 0.32, z, 240 + 9 * i, 0.05, q, 0.3)
        if i < 3: quoins(m, b, -1, F + 0.5, ys - 0.32, z, 270 + 9 * i, 0.05, q, 0.3)
        for ya, yb, o in (((ys - 0.32, ys - 0.24, 0.08), (ys - 0.24, ys - 0.1, 0.06), (ys - 0.1, ys, 0.13)) if lod == 0 else ((ys - 0.3, ys, 0.1),)): m.box(a - 0.02, min(b + 0.02, x1 + 0.08), ya, yb, z - 0.3, z + o, 'granite', skip='k')
    # behind the arches
    ia, ib, yc = x0 + 0.4, x1 - 0.62, 5.7; ax, rr = 1.32, 0.92                                               # (the side arch: its middle from the front, its half width)
    if cut:
        W = [(x - 0.6, x + 0.6, F + 0.75, 4.75) for x in (LB_ARCH[0], LB_ARCH[2])]; x = LB_ARCH[1]; dr = (x - 0.95, x + 0.95, F, 4.75); w = z - 0.62
        m.wall(ia, ib, F, yc, W + [dr], 'rbrick', zb, 0, LBR); m.poly([(ia, F, zb), (ia, F, w), (ia, yc, w), (ia, yc, zb)], 'rbrick', (1, 0, 0), None, 0, LBR)
        with m.at(Matrix.Translation((0, 0, w)) @ Matrix.Rotation(pi, 4, 'Y')):
            m.wall(-ib, -ia, F, yc, [(-b, -a, c, d) for a, b, c, d in holes], 'rbrick', 0, 0, LBR)
            for q in LB_ARCH: spandrel(m, -q, ys, r, ys + r, 0, 'rbrick', LBR)
        with m.at(turn(ib, 0, z, -90)): m.wall(zb - z, -0.62, F, yc, [(-ax - rr, -ax + rr, F, ys + rr)], 'rbrick', 0, 0, LBR); spandrel(m, -ax, ys, rr, ys + rr, 0, 'rbrick', LBR)
        m.poly([(ia, F, zb), (ib, F, zb), (ib, F, z), (ia, F, z)], 'granite', (0, 1, 0)); m.poly([(ia, yc, zb), (ib, yc, zb), (ib, yc, w), (ia, yc, w)], 'wood', (0, -1, 0), None, 0, tint('wood', 0x6a4a30))
        for i, h in enumerate(W): bigwin(m, *h, (), (4.0,), True, zb, 300 + 5 * i, 0.3, 0.2)
        hwin(m, dr[0], dr[1], 3.72, dr[3], 0.25, (0.5,), True, (), z=zb, col=FRAME, rv='stone', rc=REV, sill=False); m.reveal(dr[0], dr[1], F, 3.72, 0.25, 'stone', col=REV, z=zb, skip='tb'); m.qz(dr[0], dr[1], F, 3.72, zb - 0.25, FRAME, 1.0); rockrun(m, dr[0] - 0.22, dr[1] + 0.22, 4.75, 5.05, zb, 0.05, 330, 0.55)
        with m.small(True):
            for k in (-1, 1):
                a, b = sorted((x + k * 0.03, x + k * 0.9)); m.box(a, b, F + 0.02, 3.64, zb - 0.25, zb - 0.18, 0x34483c, 1.0, skip='kb'); m.pane(a + 0.17, b - 0.17, F + 1.05, 3.45, zb - 0.172, True); m.frame(a + 0.13, b - 0.13, F + 1.0, 3.5, zb - 0.18, zb - 0.15, 0.05, 0x2a3a31, flat=True); m.frame(a + 0.13, b - 0.13, F + 0.22, F + 0.85, zb - 0.18, zb - 0.155, 0.04, 0x2a3a31, flat=True); m.box(x + k * 0.1 - 0.02, x + k * 0.1 + 0.02, F + 0.95, F + 1.3, zb - 0.18, zb - 0.11, 0xa8873f, 1.0, skip='k')
        for q in LB_ARCH: caged(m, q, yc, (z + zb) / 2 - 0.2)
    else:
        m.qz(x0, x1, -0.3, ys + r + 0.1, z - 0.6, 0x3a241e); m.poly([(x0, F, z - 0.6), (x1, F, z - 0.6), (x1, F, z), (x0, F, z)], 'granite', (0, 1, 0))
        for q in (LB_ARCH[0], LB_ARCH[2]): m.pane(q - 0.55, q + 0.55, 2.1, 4.7, z - 0.55, True)
    # the name between two shields
    y0, y1 = 5.52, 6.02; cx = 21.0
    if cut:
        m.box(cx - 2.95, cx + 2.95, y0, y1, z, z + 0.05, 'granite', skip='k'); m.frame(cx - 2.95, cx + 2.95, y0, y1, z + 0.05, z + 0.075, 0.04, 'granite', 0, flat=True)
        text(m, 'LIBRARY OF MILD INTEREST', 0.25, Matrix.Translation((cx, 5.645, z + (0.056 if lod == 0 else 0.07))), 0x5c574f, 0.0, extrude=0.012 if lod == 0 else 0.0, res=1 if lod == 0 else 0, font='georgiab.ttf', space=1.02)
        for k in (-1, 1):
            c = cx + k * 3.25; rockbox(m, c - 0.3, c + 0.3, y0 - 0.09, y1 + 0.07, z, 0.08, 340 + k)
            if lod == 0: m.poly([(c + a, 5.77 + b, z + 0.12) for a, b in ((-0.15, 0.2), (0.15, 0.2), (0.15, -0.05), (0, -0.23), (-0.15, -0.05))], 'granite', (0, 0, 1), None, 0, (0.7, 0.69, 0.67))
    else: m.qz(cx - 3.5, cx + 3.5, y0, y1, z + 0.03, 'granite')
    gutter(m, x0 + 0.4, x1 - 0.3, ye + 0.02, z)
    if cut:
        with m.small(): m.bar((x1 - 0.42, -0.1, z + 0.17), (x1 - 0.42, ye - 0.35, z + 0.17), 0.09, GUT); m.box(x1 - 0.53, x1 - 0.31, ye - 0.4, ye - 0.15, z, z + 0.24, GUT, 1.0, skip='k')
    # the right end: a gable with stone up its slopes, one more arch into the porch, a row of lights
    with m.at(turn(x1, 0, z, 90)):
        L = z - D; W5 = [(L / 2 + 0.6 + 0.62 * i, L / 2 + 1.06 + 0.62 * i, 2.6, 4.5) for i in range(4)]; hole = (ax - rr, ax + rr, F, ys + rr)
        m.wall(0, L, F if cut else -0.3, ye, [hole] + (W5 if cut else []), 'rbrick', 0, 0, LBR); m.poly([(0, ye, 0), (L, ye, 0), (L / 2, yr, 0)], 'rbrick', (0, 0, 1), None, 0, LBR); spandrel(m, ax, ys, rr, ys + rr, 0, 'rbrick', LBR); voussoirs(m, ax, ys, rr - 0.015, rr + 0.25, 0, 350, 9)
        if cut:
            m.wall(0, L, -0.3, F, [], 'ashlar', 0, 0, PALEST); intrados(m, ax, F, ys, rr, 0, 0.62, 'stone', tint('stone', 0xa9a49a), False); m.poly([(ax - rr, F, 0), (ax + rr, F, 0), (ax + rr, F, -0.62), (ax - rr, F, -0.62)], 'granite', (0, 1, 0))
            for k in (-1, 1): quoins(m, ax + k * rr, k, F, ys, 0, 372 + 9 * k, 0.05, (0.14, 0.26), 0.36)
            fence(m, [(ax - rr, F, -0.27), (ax + rr, F, -0.27)], 0.0, 0.92, step=0.16 if lod == 0 else 0.4)
            for i, h in enumerate(W5): hwin(m, *h, 0.18, (), i in (1, 2), (3.9,), z=0, col=FRAME, rv='stone', rc=REV, sill=False)
            rockrun(m, W5[0][0] - 0.2, W5[-1][1] + 0.2, 4.5, 4.78, 0, 0.05, 380, 0.6); m.box(W5[0][0] - 0.12, W5[-1][1] + 0.12, 2.42, 2.6, 0, 0.09, 'granite', skip='k'); rockrun(m, ax + rr + 0.3, L, LB_BASE, LB_BASE + 0.2, 0, 0.09, 385)
            m.pane(L / 2 - 0.2, L / 2 + 0.2, 7.5, 8.6, 0.02, False); m.frame(L / 2 - 0.24, L / 2 + 0.24, 7.46, 8.64, 0, 0.05, 0.05, FRAME, flat=True); rockbox(m, L / 2 - 0.45, L / 2 + 0.45, 8.64, 8.9, 0, 0.06, 390); rockbox(m, L / 2 - 0.4, L / 2 + 0.4, 7.28, 7.46, 0, 0.06, 391)
            m.lathe(L / 2, -0.12, [(0.14, yr), (0.17, yr + 0.4), (0.0, yr + 0.58)], 'granite', 6)
        else: m.qz(ax - rr, ax + rr, F, ys + rr, -0.5, 0x3a241e); m.pane(W5[0][0], W5[-1][1], 2.6, 4.5, 0.04, True)
        for a in ((-0.24, ye - 0.22), (L + 0.24, ye - 0.22)): coping(m, a, (L / 2, yr), -0.34, 0.09, 0.18)
    # the back
    with m.at(turn(x1, 0, D, 180)):
        L = x1 - x0; H = [(0.9 + 1.75 * i, 1.95 + 1.75 * i, 2.5, 4.5) for i in range(5)]; m.wall(0, L, -0.3, ye, H if cut else [], 'rbrick', 0, 0, LBR); m.box(0, L, -0.3, LB_BASE + 0.1, 0, 0.07, 'ashlar', 0, PALEST, skip='kb'); gutter(m, 0.3, L, ye, 0, False)
        for i, h in enumerate(H): hwin(m, *h, 0.2, (0.5,), i in (1, 4), (3.8,) if cut else (), z=0, col=FRAME, rv='stone', rc=REV, sill=False)
    e = 0.3; k = (yr - ye) / ((z - D) / 2); y = ye - e * k; xe = x1 - 0.3
    slope(m, [(x0, y, z + e), (xe, y, z + e), (xe, yr, zc), (x0, yr, zc)]); slope(m, [(xe, y, D - e), (x0, y, D - e), (x0, yr, zc), (xe, yr, zc)])
    if cut: m.bar((x0, yr + 0.02, zc), (xe, yr + 0.02, zc), 0.2, 0x5b6063, 1.0, d=0.1)
    m.box(x0 + 0.1, x1 + 0.1, -0.2, 0.012, 1.7, 3.3, 'granite', 0, (0.86, 0.85, 0.83), skip='kb')
    # the flight: eight steps of 17 cm between low walls, four iron rails
    n, tr = 8, 0.32; rise = F / n; s0, s1, zf = 16.55, 25.5, z + 0.14; ze = zf + (n - 1) * tr
    if not cut:
        m.poly([(s0, F, zf), (s1, F, zf), (s1, 0, ze), (s0, 0, ze)], 'granite', (0, 1, 1))
        for x, q in ((s0, -1), (s1, 1)): m.poly([(x, 0, z), (x, F, z), (x, F, zf), (x, 0, ze)], 'granite', (q, 0, 0))
        return
    m.box(s0, s1, F - rise, F, z, zf, 'granite', skip='kblr')
    for i in range(1, n): m.box(s0, s1, -0.1, F - rise * i, zf + tr * (i - 1), zf + tr * i, 'granite', skip='kblr')
    for a, b in ((s0 - 0.42, s0), (s1, s1 + 0.42)):
        for za, zb_, y in ((z, zf + 0.9, F + 0.02), (zf + 0.9, ze + 0.1, F * 0.52)): m.box(a, b, -0.1, y, za, zb_, 'ashlar', 0, PALEST, skip='kb'); m.box(a - 0.05, b + 0.05, y, y + 0.12, za, zb_ + 0.05, 'granite', skip='k' if y < 1 else '')
    with m.small():
        for x in (16.95, 19.5, 22.5, 25.1):
            p = [(x, F + 0.92, zf - 0.1), (x, F + 0.92, zf + 0.15), (x, 0.98, ze + 0.05), (x, 0.86, ze + 0.3)]
            for a, b in zip(p, p[1:]): m.bar(a, b, 0.05)
            m.bar((x, F, zf + 0.02), (x, F + 0.92, zf + 0.02), 0.045); m.bar((x, 0.0, ze + 0.05), (x, 0.98, ze + 0.05), 0.045)
            if lod == 0: m.bar((x, F * 0.5, (zf + ze) / 2), (x, F * 0.5 + 0.93, (zf + ze) / 2), 0.035)


def lb(lod):
    m = M(lod)
    for part in (lb_wing, lb_hall, lb_tower, lb_porch): n = tris(m); part(m); print('  ', part.__name__, tris(m) - n)
    if lod == 0:                                                                                              # clipped yews along the foot of the wall
        with m.small():
            for i, (x, z, r) in enumerate(((1.2, -1.75, 0.5), (3.3, -1.7, 0.55), (5.3, -1.8, 0.48), (8.3, 1.2, 0.5), (12.3, 1.2, 0.45))): m.lathe(x, z, [(r * 0.8, -0.05), (r * 1.02, r * 0.45), (r * 0.9, r * 1.0), (r * 0.5, r * 1.4), (0, r * 1.5)], (0x2c4425, 0x34502b)[i % 2], 9)
    return m


# the flats: five storeys of dark brick, white bands, an arched ground floor, a white doorway

AP_W, AP_D, AP_B, AP_1, AP_T, AP_P = 35.0, 13.0, 1.05, 4.55, 16.15, 0.35      # width, depth, top of the base, top of the ground floor, foot of the cornice, how far the ends stand out
AP_F = [4.55 + 2.9 * i for i in range(4)]; AP_DOOR = 17.5


def swin(m, x, y0, w, h, lit, z=0.0, key=True, ac=False):
    """A white sash with a white sill and a white keystone."""
    if m.lod == 2: win(m, x, y0, w, h, lit, z, tr=0); return
    if m.lod == 1:
        x0, x1, y1, ym = x - w / 2, x + w / 2, y0 + h, y0 + h / 2; zp = z - 0.1; m.reveal(x0, x1, y0, y1, 0.1, 'rbrick', col=FLR, z=z, skip='b'); m.qz(x0, x1, y0, y1, zp, CREAM)
        for a, b in ((y0 + 0.08, ym - 0.03), (ym + 0.03, y1 - 0.08)): m.pane(x0 + 0.08, x1 - 0.08, a, b, zp + 0.025, lit)
        m.box(x0 - 0.1, x1 + 0.1, y0 - 0.13, y0, zp, z + 0.08, CREAM, skip='kblr')
        if key: m.qz(x - 0.1, x + 0.1, y1, y1 + 0.3, z + 0.03, CREAM)
        return
    zp = z - 0.16; x0, x1, y1 = x - w / 2, x + w / 2, y0 + h; ym = y0 + h * 0.5; t = 0.07; m.reveal(x0, x1, y0, y1, 0.16, 'rbrick', col=FLR, z=z, skip='b')
    m.pane(x0 + 0.03, x1 - 0.03, y0 + 0.03, y1 - 0.03, zp, lit); m.box(x0 - 0.1, x1 + 0.1, y0 - 0.13, y0, zp, z + 0.08, CREAM, skip='kb')
    with m.small():
        m.frame(x0, x1, y0, y1, zp, zp + 0.1, t, CREAM, flat=True); m.frame(x0 + t, x1 - t, ym - 0.03, y1 - t, zp, zp + 0.075, 0.045, CREAM, flat=True); m.frame(x0 + t, x1 - t, y0 + t, ym + 0.02, zp, zp + 0.04, 0.045, CREAM, flat=True)
        if key: keystone(m, x, y1, z)
        if ac: m.box(x - 0.3, x + 0.3, y0 + 0.02, y0 + 0.42, zp, z + 0.32, 0xc9c7bf, 1.0, skip='k'); m.cellz(x - 0.27, x + 0.27, y0 + 0.06, y0 + 0.38, z + 0.325, 'louvre', 1.0)


def keystone(m, x, y, z):
    m.poly([(x - 0.075, y - 0.02, z + 0.06), (x + 0.075, y - 0.02, z + 0.06), (x + 0.12, y + 0.32, z + 0.06), (x - 0.12, y + 0.32, z + 0.06)], CREAM, (0, 0, 1))
    if m.lod == 0:
        for k in (-1, 1): m.poly([(x + k * 0.075, y - 0.02, z), (x + k * 0.075, y - 0.02, z + 0.06), (x + k * 0.12, y + 0.32, z + 0.06), (x + k * 0.12, y + 0.32, z)], CREAM, (k, 0, 0))


def ap_side(m, x0, x1, xs, small, z, seed, door=None, plain=False, pad=(0, 0)):
    """One length of wall in its frame. xs: middles of the full windows; small: of the narrow ones; door: the middle of the white doorway."""
    lod = m.lod; cut = lod < 2; r, y0, ys = 0.6, 1.85, 3.2; lit = lambda x, f: rnd(seed, x, f) < 0.4; clear = lambda x, d: door is None or abs(x - door) > d
    up = [(x - w / 2, x + w / 2, f + 0.75, f + 0.75 + h) for f in AP_F for l, w, h in ((xs, 1.12, 1.72), (small, 0.62, 1.2)) for x in l]
    g = [(x - 0.56, x + 0.56, 1.95, 3.65) for x in xs] if plain else [(x - r, x + r, y0, ys + r) for x in xs if clear(x, 1.6)]
    s = [(x - 0.31, x + 0.31, 2.2, 3.4) for x in small if clear(x, 1.6)]; bw = [(x - 0.45, x + 0.45, 0.3, 0.8) for x in xs if clear(x, 1.9)]
    m.wall(x0, x1, AP_1, AP_T + 0.2, up if cut else [], 'rbrick', z, 0, FLR); m.wall(x0, x1, AP_B, AP_1, g + s + ([(door - 1.0, door + 1.0, AP_B, 4.02)] if door else []) if cut else [], 'rbrick', z, 0, FLR); m.wall(x0 - pad[0], x1 + pad[1], -0.3, AP_B, (bw if lod == 0 else []) + ([(door - 1.0, door + 1.0, -0.3, AP_B)] if door else []) if cut else [], 'rbrick', z + 0.05, 0, tint('rbrick', 0x5a322d))
    if cut and not plain:
        for q in g: spandrel(m, (q[0] + q[1]) / 2, ys, r, ys + r, z, 'rbrick', FLR)
    for q in bw:
        if lod == 0: m.reveal(*q, 0.18, 'rbrick', col=FLR, z=z + 0.05); m.pane(*q, z - 0.1, False); m.frame(*q, z - 0.1, z - 0.06, 0.05, CREAM, flat=True)
        elif cut: m.pane(*q, z + 0.07, False)
    for q in up: x = (q[0] + q[1]) / 2; f = round(q[2]); big = q[1] - q[0] > 1; swin(m, x, q[2], q[1] - q[0], q[3] - q[2], lit(x, f), z, big and not plain, big and rnd(x, f, 8) > 0.9)
    for q in g:
        x = (q[0] + q[1]) / 2
        if plain: swin(m, x, 1.95, 1.12, 1.7, lit(x, 0), z, False)
        elif not cut: m.qz(x - r, x + r, y0, ys + r * 0.8, z + 0.02, CREAM); m.pane(x - r + 0.1, x + r - 0.1, y0 + 0.1, ys + r * 0.7, z + 0.05, lit(x, 0))
        else:
            awin(m, x, y0, ys, r, lit(x, 0), z, 0.18, 2, 'rbrick', FLR); m.box(x - r - 0.1, x + r + 0.1, y0 - 0.13, y0, z, z + 0.08, CREAM, skip='kb'); keystone(m, x, ys + r, z)
            if lod == 0: ring(m, x, ys, r + 0.01, r + 0.24, z, z + 0.03, 'rbrick', tint('rbrick', 0x5c322c), inner=False)
    for q in s: swin(m, (q[0] + q[1]) / 2, 2.2, 0.62, 1.2, lit(q[0], 1), z, False)
    if cut and not plain:
        for f in AP_F[1:3]:                                                                                   # pale panels between the pairs, two floors up
            for a, b in zip(xs, xs[1:]):
                if 2.6 < b - a < 3.4: m.box((a + b) / 2 - 0.42, (a + b) / 2 + 0.42, f + 0.02, f + 0.4, z, z + 0.04, 'stone', col=tint('stone', 0xb8b0a2), skip='k')


def ap_bands(m, path):
    """The white courses and the cornice, along the front and round both ends."""
    i = path.index((7.1, 0)) + 1; low = [path[:i] + [(AP_DOOR - 1.3, 0)], [(AP_DOOR + 1.3, 0)] + path[i:]]
    if m.lod == 2:
        for y, h, o, P in ((AP_B - 0.12, 0.3, 0.12, low), (AP_1 - 0.3, 0.32, 0.1, [path])):
            for q in P: m.sweep(q, [(0, y), (o, y), (o, y + h), (0, y + h)], CREAM)
        m.sweep(path, [(0, AP_T), (0.62, AP_T + 0.5), (0.68, AP_T + 0.95), (0, AP_T + 1.0)], CREAM); return
    n = m.lod == 0; y = AP_F[3] + 0.28; T = AP_T
    for q in low: m.sweep(q, [(0.05, AP_B - 0.12), (0.12, AP_B - 0.1), (0.12, AP_B + 0.1), (0, AP_B + 0.18)], CREAM)
    m.sweep(path, [(0, y), (0.05, y), (0.05, y + 0.14), (0, y + 0.16)], CREAM)
    m.sweep(path, [(0, AP_1 - 0.34), (0.05, AP_1 - 0.34), (0.05, AP_1 - 0.12), (0.12, AP_1 - 0.08), (0.12, AP_1 + 0.02), (0, AP_1 + 0.06)] if n else [(0, AP_1 - 0.34), (0.08, AP_1 - 0.3), (0.12, AP_1), (0, AP_1 + 0.06)], CREAM)
    C = [(0, T), (0.05, T), (0.05, T + 0.24), (0.1, T + 0.28), (0.1, T + 0.48), (0.5, T + 0.52), (0.5, T + 0.7), (0.56, T + 0.74), (0.66, T + 0.92), (0.68, T + 0.98), (0, T + 1.06)] if n else [(0, T), (0.07, T + 0.04), (0.1, T + 0.48), (0.5, T + 0.52), (0.68, T + 0.95), (0, T + 1.05)]
    R = [CREAM] * (len(C) - 1); R[3 if n else 1] = ('dentil', tint('dentil', 0x857f74)); m.sweep(path, C, R)


def ap(lod):
    m = M(lod); cut = lod < 2; P = AP_P; e0, e1 = 7.1, 27.9; T = AP_T + 1.0; pr = T + 0.45
    ap_side(m, 0, e0, (1.9, 5.2), (3.55,), P, 1, pad=(0.05, 0.05)); ap_side(m, e0, e1, (8.8, 11.75, 14.7, AP_DOOR, 20.3, 23.25, 26.2), (10.28, 13.2, 21.8, 24.7), 0.0, 2, door=AP_DOOR); ap_side(m, e1, AP_W, (29.8, 33.1), (31.45,), P, 3, pad=(0.05, 0.05))
    for x, k in ((e0, 1), (e1, -1)): m.poly([(x, -0.3, 0), (x, -0.3, P), (x, T, P), (x, T, 0)], 'rbrick', (k, 0, 0), None, 0, FLR)
    front = [(0, -AP_D), (0, P), (e0, P), (e0, 0), (e1, 0), (e1, P), (AP_W, P), (AP_W, -AP_D)]; ap_bands(m, front)
    with m.at(turn(0, 0, -AP_D, -90)): ap_side(m, 0, AP_D + P, (2.0, 4.9, 8.4, 11.3), (6.65,), 0, 4, pad=(0.05, 0.05))
    with m.at(turn(AP_W, 0, 0, 90)): ap_side(m, -P, AP_D, (2.0, 4.9, 8.4, 11.3), (6.65,), 0, 5, pad=(0.05, 0.05))
    with m.at(turn(AP_W, 0, -AP_D, 180)):
        m.lod = min(lod + 1, 2); ap_side(m, 0, AP_W, (2.2, 5.0, 8.6, 11.4, 23.6, 26.4, 30.0, 32.8), (14.6, 20.4), 0, 6, plain=True, pad=(0.05, 0.05)); m.lod = lod
        if cut:                                                                                               # the back stair: its landings' windows fall between the floors; one door
            for i in range(4): m.pane(16.9, 18.1, 3.5 + 2.9 * i, 5.2 + 2.9 * i, 0.03, i % 2 == 0); m.frame(16.84, 18.16, 3.44 + 2.9 * i, 5.26 + 2.9 * i, 0, 0.05, 0.07, CREAM, flat=True)
            m.box(16.9, 18.1, 0.05, 2.25, 0.05, 0.09, 0x4a5053, 1.0, skip='k'); m.box(16.6, 18.4, 2.5, 2.62, 0, 0.95, 0x3a3d3f, 1.0, skip='k'); m.box(16.6, 18.4, -0.1, 0.1, 0.05, 1.0, 'granite', skip='kb')
            for x in (0.5, 14.0, 21.2, AP_W - 0.5): m.bar((x, 0.1, 0.12), (x, T, 0.12), 0.11, 0x5a4a42)
    # the parapet and the roof behind it
    B_ = [('rbrick', FLR), 'granite', ('rbrick', FLR)]; m.sweep(front, [(0, T), (0, pr), (-0.32, pr), (-0.32, T - 0.35)], B_, cap=True); m.sweep([(AP_W, -AP_D), (0, -AP_D)], [(0, AP_T + 0.2), (0, pr), (-0.32, pr), (-0.32, T - 0.35)], B_)
    flat_roof(m, 0.2, AP_W - 0.2, -AP_D + 0.2, 0.0, T - 0.3, *((8, 3) if cut else (1, 1)))
    m.box(15.5, 19.5, T - 0.3, T + 2.4, -11.3, -7.3, 'rbrick', 0, FLR, skip='b')
    if cut: m.box(15.35, 19.65, T + 2.4, T + 2.55, -11.45, -7.15, 'granite', skip=''); m.qz(17.0, 18.0, T - 0.2, T + 1.8, -7.27, 0x4a5053, 1.0)
    for x in (5.2, 29.6): m.box(x - 0.5, x + 0.5, T - 0.3, T + 2.2, -9.9, -9.1, 'rbrick', 0, FLR, skip='b')
    if cut:
        with m.small():
            for x, z, w, h in ((10, -5.5, 1.6, 1.0), (24.5, -4.8, 1.3, 0.9), (22.2, -8.8, 0.9, 0.7)): m.box(x - w / 2, x + w / 2, T - 0.15, T - 0.15 + h, z - w / 2, z + w / 2, 0xaeb0ad, 1.0, skip='b'); m.cellz(x - w * 0.42, x + w * 0.42, T - 0.05, T - 0.25 + h, z + w / 2 + 0.012, 'louvre', 1.0)
    ap_door(m); c = AP_DOOR; m.box(c - 1.6, c + 1.6, -0.2, 0.012, 0.3, 1.7, 'granite', 0, (0.8, 0.79, 0.77), skip='kb'); return m


def ap_door(m):
    """A white doorway as tall as the ground floor: two flat columns, a bracketed shelf, glass doors under a clear transom; the name on the frieze."""
    c = AP_DOOR; lod = m.lod
    if lod == 2: m.box(c - 1.75, c + 1.75, 0, 5.0, 0, 0.5, CREAM, skip='kb'); m.qz(c - 0.9, c + 0.9, 0.16, 2.6, 0.52, 0x3a2c24); m.pane(c - 0.85, c + 0.85, 2.75, 3.85, 0.53, True); return
    zz = 0.42; yb, yt = 4.02, 4.95; m.box(c - 1.3, c + 1.3, -0.2, 0.16, -0.5, 0.95, 'granite', skip='kb'); m.box(c - 1.6, c + 1.6, -0.2, 0.06, 0.95, 1.35, 'granite', skip='kb')
    for k in (-1, 1):
        a, b = sorted((c + k * 1.0, c + k * 1.62)); m.box(a, b, 0.0, 0.5, 0, zz + 0.05, CREAM, skip='kb'); m.box(a + 0.04, b - 0.04, 0.5, yb - 0.3, 0, zz, CREAM, skip='kbt'); m.box(a - 0.03, b + 0.03, yb - 0.3, yb, 0, zz + 0.06, CREAM, skip='k')
        if lod == 0: m.frame(a + 0.14, b - 0.14, 0.7, yb - 0.5, zz, zz + 0.02, 0.05, CREAM, 0, flat=True); m.box(a + 0.12, b - 0.12, yt - 0.33, yt, zz, zz + 0.4, CREAM, skip='kt')
        m.poly([(c + k * 1.0, 0.16, -0.45), (c + k * 1.0, 0.16, zz), (c + k * 1.0, yb, zz), (c + k * 1.0, yb, -0.45)], CREAM, (-k, 0, 0))
    m.box(c - 1.7, c + 1.7, yb, yt - 0.02, 0, zz + 0.02, CREAM, skip='k'); m.box(c - 1.95, c + 1.95, yt, yt + 0.16, 0, zz + 0.5, CREAM, skip='k'); m.box(c - 2.02, c + 2.02, yt + 0.16, yt + 0.26, 0, zz + 0.58, CREAM, skip='k'); m.poly([(c - 1.0, yb, -0.45), (c + 1.0, yb, -0.45), (c + 1.0, yb, 0), (c - 1.0, yb, 0)], CREAM, (0, -1, 0))
    text(m, 'THE BENEFIT OF THE DOUBT', 0.142, Matrix.Translation((c, 4.28, zz + (0.028 if lod == 0 else 0.038))), 0x2b3b33, 1.0, extrude=0.0, res=1, font='georgiab.ttf', space=0.98)
    curtain(m, c - 1.0, c + 1.0, 2, (0.16, 2.75, yb), -0.4, lambda i, j: True, 0x4a3224)
    with m.at(Matrix.Translation((0, 0.16, 0))): doors(m, c, 1.7, 2.3, -0.4, 0x4a3224, pull=0xa8873f)
    with m.small(): m.bar((c, yb, 0.1), (c, yb - 0.22, 0.1), 0.03); m.ball(c, yb - 0.36, 0.1, 0.15, LAMP, 0.92, n=10 if lod == 0 else 6)


# the fire station: a square tower under a green pyramid, five white doors in pale block, a green porch roof, a shop at the far end

FS_W, FS_D, FS_TW, FS_H1, FS_L1 = 37.8, 21.0, 5.0, 23.6, 28.35            # width, depth, the tower's right edge, the engine hall's, the entrance link's
FS_BAY = [6.86 + 3.72 * i for i in range(5)]; FS_DOOR = 26.0; FS_SHOP = 31.3
FS_TOP = [(5.0, 8.7, 9.0), (8.7, 12.4, 9.7), (12.4, 16.2, 10.35), (16.2, 19.9, 9.7), (19.9, 23.6, 9.0)]


def fs_tower(m):
    lod = m.lod; cut = lod < 2; w, H = FS_TW, 14.6; h = w / 2; n = (24, 12, 8)[lod]; R, cy = 1.12, 12.0; e = h + 0.85; y, yp = H - 0.05, H + 3.5; EDGE = 0x35604c
    with m.at(Matrix.Translation((h, 0, 0.4 - h))):
        for k in range(4):
            with m.at(turn(0, 0, 0, 90 * k) @ Matrix.Translation((0, 0, h))):
                m.wall(-h, h, -0.3, H, [], 'rbrick', 0, 0, STR)
                for y0, y1 in (((-0.3, 0.75),) if cut else ()) + ((3.15, 3.45), (6.55, 6.85), (10.1, 10.4)): m.box(-h - 0.045, h + 0.045, y0, y1, 0, 0.045, 'ashlar', 0, BLOCK, skip='klr' if cut else 'klrtb')
                m.poly([(a, b, 0.03) for a, b in apts(0, cy, R, n, 0, 360)[:-1]], GLASS, (0, 0, 1), None, 0.7 if k in (0, 3) else 0.2); ring(m, 0, cy, R - 0.12, R + 0.1, 0, 0.09, CREAM, n=n, a0=0, a1=360)
                if not cut: continue
                m.box(-0.11, 0.11, cy - R, cy + R, 0.03, 0.1, CREAM, skip='ktb'); m.box(-R, R, cy - 0.11, cy + 0.11, 0.03, 0.102, CREAM, skip='klr'); m.box(-h - 0.08, h + 0.08, H - 0.35, H, 0, 0.08, CREAM, skip='klrt')
                if k == 0:
                    for x in (-1.0, 1.0): m.pane(x - 0.4, x + 0.4, 4.2, 5.7, 0.03, x > 0); m.frame(x - 0.47, x + 0.47, 4.13, 5.77, 0, 0.06, 0.08, CREAM, flat=True); m.qz(x - 0.4, x + 0.4, 4.92, 4.98, 0.04, CREAM)
        for k in range(4):
            with m.at(turn(0, 0, 0, 90 * k)):
                slope(m, [(-e, y, e), (e, y, e), (0, yp, 0)], 'zinc', 0.0, tint('zinc', PINE)); m.qz(-e, e, y - 0.24, y, e, EDGE); m.poly([(-e, y - 0.24, e), (e, y - 0.24, e), (0, y - 0.24, 0)], CREAM, (0, -1, 0))
                if lod == 0:
                    with m.small():
                        m.bar((e, y + 0.02, e), (0, yp + 0.02, 0), 0.09, EDGE, 0.0)
                        for i in range(1, 14): x = -e + e * i / 7; m.bar((x, y + 0.015, e), (x, y + (yp - y) * (1 - abs(x) / e), abs(x) + 0.02), 0.035, 0x4a7c64, 0.0)
        if cut: m.lathe(0, 0, [(0.12, yp - 0.08), (0.05, yp + 0.15), (0.03, yp + 1.3), (0, yp + 1.35)], EDGE, 6, a=1.0)


def fs_hall(m):
    """The engine hall: five doors under flat arches, pale block round them that steps up to the windows, dark letters under a stepped parapet."""
    lod = m.lod; cut = lod < 2; a, b = FS_TW, FS_H1; h, w, ys, rise = 9.0, 2.86, 3.7, 0.42; yb = 4.75; n = (10, 5, 2)[lod]
    holes = [(c - w / 2, c + w / 2, 0.0, ys + rise) for c in FS_BAY]; ups = [(c - 0.86, c + 0.86, 5.72, 7.15) for c in FS_BAY]
    m.wall(a, b, 0 if cut else -0.3, yb, holes if cut else [], 'ashlar', 0.05, 0, BLOCK); m.wall(a, b, yb, h, ups if cut else [], 'rbrick', 0, 0, STR)
    if cut: m.poly([(a, yb, 0), (b, yb, 0), (b, yb, 0.05), (a, yb, 0.05)], 'ashlar', (0, 1, 0), None, 0, BLOCK)
    for i, c in enumerate(FS_BAY):
        p = [(c - w / 2 + w * j / n, ys + rise * (1 - (2 * j / n - 1) ** 2)) for j in range(n + 1)]
        if cut:
            for (xa, ya), (xb, y2) in zip(p, p[1:]): m.poly([(xa, ya, 0.05), (xb, y2, 0.05), (xb, ys + rise, 0.05), (xa, ys + rise, 0.05)], 'ashlar', (0, 0, 1), None, 0, BLOCK); m.poly([(xa, ya, 0.05), (xb, y2, 0.05), (xb, y2, -0.4), (xa, ya, -0.4)], 'ashlar', (0, -1, 0), None, 0, BLOCK)
            m.reveal(c - w / 2, c + w / 2, 0, ys, 0.45, 'ashlar', col=BLOCK, z=0.05, skip='tb')
            for y0, y1, q in ((yb, 5.12, 1.5), (5.12, 5.5, 1.2), (5.5, 5.72, 0.95)): m.box(c - q, c + q, y0, y1, 0, 0.05, 'ashlar', 0, BLOCK, skip='kb')      # the block steps up to the sill
            hwin(m, *ups[i], 0.18, (0.5,), rnd(i, 61) > 0.45, (6.45,), z=0.0, col=CREAM, rv='stone', rc=REV, sill=False)
            if lod == 0: m.outframe(*ups[i], 0, 0.05, 0.1, CREAM)
        else: m.qz(c - 0.95, c + 0.95, 5.6, 7.2, 0.03, CREAM); m.pane(c - 0.8, c + 0.8, 5.75, 7.1, 0.06, i % 2 == 0)
        fs_door(m, c, w, ys, p, i)
    for y in (7.62, 8.62): m.box(a, b, y, y + 0.12, 0, 0.04 if cut else 0.02, 'ashlar', 0, BLOCK, skip='klr' if cut else 'klrtb')
    if cut: text(m, 'FIRE & MILD RESCUE', 0.56, Matrix.Translation(((a + b) / 2, 7.9, 0.03)), CREAM, 1.0, extrude=0.05 if lod == 0 else 0.0, res=1 if lod == 0 else 0, font='georgiab.ttf', space=1.25)
    for i, (x0, x1, t) in enumerate(FS_TOP):                                                                  # the parapet in five steps
        m.wall(x0, x1, h - 0.02, t, [], 'rbrick', 0, 0, STR); m.box(x0, x1, h - 0.8, t, -0.35, -0.34, 'rbrick', 0, STR, skip='flrtb'); m.box(x0 - (0.08 if i in (1, 2) else 0), x1 + (0.08 if i in (2, 3) else 0), t, t + 0.14, -0.42, 0.08, 'ashlar', 0, BLOCK, skip='')
        for x, k, on in ((x0, -1, i in (1, 2)), (x1, 1, i in (2, 3))):
            if on: m.poly([(x, h - 0.5, -0.35), (x, h - 0.5, 0), (x, t, 0), (x, t, -0.35)], 'rbrick', (k, 0, 0), None, 0, STR)
    if cut:
        m.box(13.8, 14.8, 9.05, 10.0, 0, 0.05, 'ashlar', 0, BLOCK, skip='k')
        for i, x in enumerate((5.3, *[c + 1.86 for c in FS_BAY[:4]], 23.3)):                                  # a lamp on each pier and posts beside each door
            fs_lamp(m, x, 5.65)
            with m.small():
                for q in (0.12,) if i == 0 else (-0.12,) if i == 5 else (-0.25, 0.25): m.lathe(x + q, 0.5, [(0.09, -0.1), (0.09, 0.95), (0.05, 1.02), (0, 1.03)], 0x3b4a42, 8 if lod == 0 else 5, a=1.0)
    # the roof, the sides that show and the back
    y = 8.6; flat_roof(m, a, b, -FS_D, -0.35, y, *((5, 5) if cut else (1, 1))); cap = lambda L0, L1: m.box(L0, L1, h, h + 0.12, -0.36, 0.05, 'ashlar', 0, BLOCK, skip='')
    with m.at(turn(a, 0, -FS_D, -90)): 
        S = [(1.6 + 3.7 * i, 3.3 + 3.7 * i, 5.5, 7.1) for i in range(4)]; m.wall(0, FS_D - 0.35, -0.3, h, S if cut else [], 'rbrick', 0, 0, STR); cap(0, FS_D - 4.6)
        for i, q in enumerate(S):
            hwin(m, *q, 0.18, (0.5,), i == 2, (), z=0, col=CREAM, rv='stone', rc=REV, sill=False)
            if cut: m.box(q[0] - 0.1, q[1] + 0.1, q[2] - 0.17, q[2], 0, 0.08, 'ashlar', 0, BLOCK, skip='k'); m.box(q[0] - 0.12, q[1] + 0.12, q[3], q[3] + 0.24, 0, 0.04, 'ashlar', 0, BLOCK, skip='k')
        if cut: m.box(0, FS_D - 5, 4.6, 4.75, 0, 0.04, 'ashlar', 0, BLOCK, skip='k')
    with m.at(turn(b, 0, 0, 90)): m.wall(0, FS_D, 0, h, [], 'rbrick', 0, 0, STR); cap(0.4, FS_D)
    for x, k, d in ((a, 1, -4.6), (b, -1, -0.35)): m.poly([(x + k * 0.35, y, -FS_D), (x + k * 0.35, y, d), (x + k * 0.35, h, d), (x + k * 0.35, h, -FS_D)], 'rbrick', (k, 0, 0), None, 0, STR)
    with m.at(turn(b, 0, -FS_D, 180)):
        m.wall(0, b - a, -0.3, h, [], 'rbrick', 0, 0, STR); cap(0, b - a)
        for i in range(3):
            c = 3.2 + 6.1 * i; m.box(c - 1.6, c + 1.6, 0, 4.0, 0, 0.03, CREAM, 1.0, skip='kb')
            if cut:
                m.pane(c - 1.3, c + 1.3, 1.7, 2.3, 0.04, False)
                for j in range(1, 5): m.qz(c - 1.6, c + 1.6, 0.8 * j - 0.02, 0.8 * j + 0.02, 0.036, 0xb8b4a8)
            for q in (-1.1, 1.1): m.pane(c + q - 0.55, c + q + 0.55, 5.6, 7.0, 0.03, i == 1); m.frame(c + q - 0.62, c + q + 0.62, 5.53, 7.07, 0, 0.05, 0.08, CREAM, flat=True) if cut else None
    if cut:
        with m.small():
            for x, z, w_, h_ in ((9, -9, 2.2, 1.3), (17, -12, 2.6, 1.4), (12, -16, 1.4, 1.0)): m.box(x - w_ / 2, x + w_ / 2, y + 0.1, y + 0.1 + h_, z - w_ / 2, z + w_ / 2, 0xaeb0ad, 1.0, skip='b'); m.cellz(x - w_ * 0.42, x + w_ * 0.42, y + 0.2, y + h_, z + w_ / 2 + 0.012, 'louvre', 1.0)
            m.bar((20.5, y, -14), (20.5, y + 6.5, -14), 0.05, 0x8a8d8c)                                      # the radio mast
            for h2, q in ((5.6, 0.7), (5.0, 0.5), (4.4, 0.35)): m.bar((20.5 - q, y + h2, -14), (20.5 + q, y + h2, -14), 0.03, 0x8a8d8c)


def fs_door(m, c, w, ys, head, i):
    """A white sectional door with two rows of glass across it."""
    z = -0.38 if m.lod < 2 else 0.08; a, b = c - w / 2, c + w / 2; lit = i in (1, 2, 4); W = 0xe9e8e2
    if m.lod == 2: m.qz(a, b, 0, ys + 0.3, z, W, 1.0); m.pane(a + 0.12, b - 0.12, 1.55, 2.5, z + 0.03, lit); return
    m.poly([(a, 0, z), (b, 0, z)] + [(x, y, z) for x, y in head[::-1]], W, (0, 0, 1), None, 1.0)
    if m.lod == 0:
        for y in (0.52, 1.02, 2.98, 3.44): m.box(a, b, y - 0.012, y + 0.012, z, z + 0.012, 0xb9b8b2, 1.0, skip='klr')
        text(m, str(i + 1), 0.3, Matrix.Translation((c, 3.06, z + 0.012)), 0x7a2a22, 1.0, extrude=0, res=1, font='georgiab.ttf')
    n = 5 if m.lod == 0 else 4; q = (w - 0.24) / n
    for y0, y1 in ((1.52, 1.98), (2.04, 2.5)):
        for j in range(n): m.pane(a + 0.15 + q * j, a + 0.09 + q * (j + 1), y0, y1, z + 0.014, lit)
    with m.small(): m.box(a, b, -0.02, 0.07, z, z + 0.04, BLACK, skip='kblr'); m.box(c - 0.12, c + 0.12, 0.62, 0.68, z, z + 0.05, 0x8a8d8c, 1.0, skip='k')


def fs_lamp(m, x, y):
    """A dark bracket with a bell of glass."""
    n = 8 if m.lod == 0 else 5
    with m.small(): m.box(x - 0.07, x + 0.07, y - 0.1, y + 0.55, 0.0, 0.05, IRON, 1.0, skip='k'); m.bar((x, y + 0.45, 0.04), (x, y + 0.52, 0.32), 0.035); m.lathe(x, 0.32, [(0.13, y + 0.1), (0.17, y + 0.3), (0.05, y + 0.45), (0, y + 0.52)], IRON, n, a=1.0); m.ball(x, y + 0.08, 0.32, 0.12, LAMP, 0.92, n=n)


def fs_link(m):
    """The way in for people: a plain set-back wall, glass doors under a green tin roof on two posts, and the flag."""
    lod = m.lod; cut = lod < 2; a, b, z, h = FS_H1, FS_L1, -2.4, 8.3; col = tint('stone', 0x9b927f); c = FS_DOOR; up = (a + 1.3, a + 3.4, 5.4, 7.1); g = (a + 0.9, b - 0.9, 0.0, 2.9); DG = 0x3a4a42; EDGE = 0x35604c
    m.wall(a, b, -0.3, h, [up, g] if cut else [], 'stone', z, 0, col); m.box(a, b, h, h + 0.14, z - 0.36, z + 0.05, 0x5a5f58, 1.0, skip='')
    if cut: hwin(m, *up, 0.16, (0.5,), True, (), z=z, col=FRAME, rv='stone', rc=col, sill=False); m.reveal(*g, 0.2, 'stone', col=col, z=z, skip='b'); curtain(m, g[0], g[1], 3, (0.0, 2.35, 2.9), z - 0.2, lambda i, j: True, DG); doors(m, c, 1.7, 2.2, z - 0.2, DG); m.poly([(a, 0.02, z - 0.2), (b, 0.02, z - 0.2), (b, 0.02, 0.6), (a, 0.02, 0.6)], 'granite', (0, 1, 0))
    else: m.pane(g[0], g[1], 0.1, 2.8, z + 0.03, True); m.pane(*up, z + 0.03, True)
    zf, yf, yb = 0.75, 3.15, 4.75; x0, x1 = a - 0.25, b - 0.05
    slope(m, [(x0, yf, zf), (x1, yf, zf), (x1, yb, z), (x0, yb, z)], 'zinc', 0.0, tint('zinc', PINE)); slope(m, [(x0, yf - 0.2, zf), (x1, yf - 0.2, zf), (x1, yb - 0.2, z), (x0, yb - 0.2, z)], CREAM, down=True); m.qz(x0, x1, yf - 0.2, yf, zf, EDGE, 1.0)
    for x, k in ((x0, -1), (x1, 1)): m.poly([(x, yf - 0.2, zf), (x, yf, zf), (x, yb, z), (x, yb - 0.2, z)], EDGE, (k, 0, 0), None, 1.0)
    for x in (a + 0.25, b - 0.4): m.box(x - 0.13, x + 0.13, 0, yf - 0.1, 0.4, 0.66, 'rbrick', 0, STR, skip='tb')
    if lod == 0:
        with m.small():
            for i in range(12): x = x0 + (x1 - x0) * i / 11; m.bar((x, yf + 0.015, zf), (x, yb + 0.015, z), 0.035, 0x4a7c64, 0.0)
    if cut: m.box(c - 0.9, c + 0.9, yf - 0.32, yf - 0.2, 0.1, 0.35, LAMP, 0.92, skip='t')
    flat_roof(m, a, b, -FS_D, z - 0.3, h - 0.3, *((1, 3) if cut else (1, 1)))
    with m.at(turn(b, 0, -FS_D, 180)): m.wall(0, b - a, -0.3, h, [], 'stone', 0, 0, col); m.box(0, b - a, h, h + 0.14, -0.36, 0.05, 0x5a5f58, 1.0, skip='')
    x, zz = b - 0.7, z - 1.4; m.lathe(x, zz, [(0.07, h - 0.3), (0.035, h + 7.0)], 0xd8d8d4, (8, 5, 3)[lod], a=1.0)                                # the flag
    if cut: m.ball(x, h + 7.06, zz, 0.09, 0xb8913f, 1.0, n=6)
    k = (7, 4, 1)[lod]; F = lambda t: (x - 0.04 - 1.85 * t, 0.16 * sin(t * 5.0) * t, zz + 0.32 * sin(t * 6.2) * (0.3 + t))
    for i in range(k):
        t0, t1 = i / k, (i + 1) / k; (xa, ya, za), (xb, yc, zb) = F(t0), F(t1); y0, y1 = h + 5.7, h + 6.85
        m.cell((xb, y0 - yc, zb), (xa, y0 - ya, za), (xa, y1 - ya, za), (xb, y1 - yc, zb), 'flag', 0.0, crop=(1 - t1, 1 - t0, 0, 1)); m.cell((xa, y0 - ya, za - 0.004), (xb, y0 - yc, zb - 0.004), (xb, y1 - yc, zb - 0.004), (xa, y1 - ya, za - 0.004), 'flag', 0.0, crop=(t0, t1, 0, 1))


def fs_shop(m):
    """The far end: a two-storey brick shop, its board and its door where the town's list has them."""
    lod = m.lod; cut = lod < 2; a, b, h, HS = FS_L1, FS_W, 8.9, 4.35; d0, d1 = FS_SHOP - 0.95, FS_SHOP + 0.95; g0, g1 = a + 0.55, b - 0.55; ups = [(a + 0.9 + 2.85 * i, a + 2.75 + 2.85 * i, 5.45, 7.2) for i in range(3)]; DK = 0x2c3a40
    m.wall(a, b, HS, h, ups if cut else [], 'rbrick', 0, 0, STR); m.wall(a, b, -0.3, HS, [(g0, g1, 0.0, 3.05)] if cut else [], 'rbrick', 0, 0, STR); course = lambda x0, x1, y0, y1, o: m.box(x0, x1, y0, y1, 0, o, 'ashlar', 0, BLOCK, skip='k')
    if cut:
        m.reveal(g0, g1, 0, 3.05, 0.3, 'rbrick', col=STR, skip='b'); m.poly([(g0, 0.03, -0.3), (g1, 0.03, -0.3), (g1, 0.03, 0.05), (g0, 0.03, 0.05)], 'granite', (0, 1, 0))
        for x0, x1, n in ((g0, d0, 1), (d1, g1, 2)): m.box(x0, x1, 0, 0.5, -0.3, -0.16, DK, 1.0, skip='kb'); curtain(m, x0, x1, n, (0.5, 2.4, 3.05), -0.27, lambda i, j: j > 0 or n > 1, DK)
        curtain(m, d0, d1, 1, (2.4, 3.05), -0.27, lambda i, j: True, DK); m.qz(d0, d1, 0, 2.4, -0.3, DK, 1.0); doors(m, FS_SHOP, 1.7, 2.25, -0.3, DK)
        m.box(a + 0.35, b - 0.35, 3.05, 4.3, 0, 0.07, DK, 1.0, skip='k'); course(a + 0.25, b - 0.25, 4.3, 4.45, 0.22); course(a, b, 7.62, 7.74, 0.04)
        for i, q in enumerate(ups): hwin(m, *q, 0.18, (0.5,), rnd(i, 71) > 0.5, (6.4,), z=0, col=CREAM, rv='stone', rc=REV, sill=False); course(q[0] - 0.1, q[1] + 0.1, q[2] - 0.17, q[2], 0.08); course(q[0] - 0.12, q[1] + 0.12, q[3], q[3] + 0.24, 0.04)
        fs_lamp(m, a + 0.3, 4.75); fs_lamp(m, b - 0.3, 4.75)
    else:
        m.pane(g0, g1, 0.5, 3.0, 0.03, True); m.qz(a + 0.35, b - 0.35, 3.05, 4.3, 0.03, DK)
        for q in ups: m.qz(q[0] - 0.08, q[1] + 0.08, q[2] - 0.08, q[3] + 0.08, 0.03, CREAM); m.pane(*q, 0.06, q[0] > 31)
    with m.at(turn(b, 0, 0, 90)):
        S = [(2.2 + 4.6 * i, 3.9 + 4.6 * i, y, y + 1.7) for i in range(4) for y in (1.5, 5.45)]; m.wall(0, FS_D, -0.3, h, S if cut else [], 'rbrick', 0, 0, STR)
        for i, q in enumerate(S): hwin(m, *q, 0.18, (0.5,), rnd(i, 72) > 0.6, (), z=0, col=CREAM, rv='stone', rc=REV, sill=False); course(q[0] - 0.1, q[1] + 0.1, q[2] - 0.17, q[2], 0.08) if cut else None
    with m.at(turn(a, 0, -FS_D, -90)): m.wall(0, FS_D, 0, h, [], 'rbrick', 0, 0, STR)
    pr = h + 0.55
    with m.at(turn(b, 0, -FS_D, 180)):
        m.wall(0, b - a, -0.3, pr, [], 'rbrick', 0, 0, STR); m.box(1.2, 2.3, 0, 2.2, 0, 0.04, 0x4a5053, 1.0, skip='kb'); m.box(0, b - a, pr, pr + 0.14, -0.38, 0.06, 'ashlar', 0, BLOCK, skip='')
        for x in (3.4, 6.2):
            for y in (1.5, 5.45): m.pane(x, x + 1.5, y, y + 1.6, 0.03, y > 5 and x > 5); m.frame(x - 0.07, x + 1.57, y - 0.07, y + 1.67, 0, 0.05, 0.08, CREAM, flat=True) if cut else None
    B_, S_ = ('rbrick', STR), ('ashlar', BLOCK); m.sweep([(a, -FS_D), (a, 0), (b, 0), (b, -FS_D)], [(0, h - 0.02), (0, pr), (0.06, pr), (0.06, pr + 0.14), (-0.38, pr + 0.14), (-0.38, h - 0.3)] if cut else [(0, h - 0.02), (0, pr + 0.14), (-0.38, pr + 0.14), (-0.38, h - 0.3)], [B_, S_, S_, S_, B_] if cut else [B_, S_, B_])
    flat_roof(m, a + 0.3, b - 0.3, -FS_D + 0.3, -0.3, h - 0.1, *((2, 4) if cut else (1, 1)))
    if cut:
        with m.small(): m.box(32, 33.8, h, h + 1.2, -9, -7.4, 0xaeb0ad, 1.0, skip='b'); m.box(34.5, 35.3, h, h + 2.0, -14, -13.2, 'rbrick', 0, STR, skip='b')


def fs(lod):
    m = M(lod)
    for part in (fs_tower, fs_hall, fs_link, fs_shop): n = tris(m); part(m); print('  ', part.__name__, tris(m) - n)
    m.box(0, FS_W, -0.2, 0.012, -0.4, 2.2, 'granite', 0, (0.78, 0.77, 0.75), skip='kb'); return m


PLAN['lb'] = [(0, 15.8, 2.6, 13.0), (6.4, 15.8, 0, 11), (15.8, 26, 0.5, 8.3)]; PLAN['ap'] = [(0, AP_W, 0, AP_D)]; PLAN['fs'] = [(0, 5, -0.4, 4.6), (5, 23.6, 0, 21), (23.6, 28.35, 2.4, 21), (28.35, 37.8, 0, 21)]


def lamps():
    L = []
    for k in (-1, 1): L.append(('th', 'POINT', (20 + k * 1.72, 3.4, PVZ + 0.76), None, 110, 0.06)); L.append(('th', 'POINT', (k and (20 + k * 0.6), 4.6, 0.9), None, 16, 0.15))
    for x in COLX: L.append(('th', 'SPOT', (x, YB2 + 0.3, PVZ + 0.55), (x, 12, 0.7), 260, 75))
    for x in (16.4, 20.0, 23.6): L.append(('th', 'SPOT', (x, YB2 + 0.25, PVZ - 0.05), (x, 12, 0.35), 90, 80))
    for x in (17.6, 20.0, 22.4): L.append(('th', 'SPOT', (x, 17.1, PVZ + 0.8), (x, 18.6, 1.4), 45, 120))
    for x in (4.97, 9.03, 30.97, 35.03): L.append(('th', 'SPOT', (x, 0.2, 1.3), (x, 12, -0.4), 420, 58))
    z = -12.0
    for k in (-1, 1): L.append(('th', 'POINT', (-0.76, 3.25, z + k * 1.45), None, 70, 0.06))
    L.append(('th', 'SPOT', (-1.6, 4.0, 1.6), (0, 3.6, 0), 40, 120))
    for x, z in LAMPS: L.append(('sq', 'POINT', (x + 0.3, 3.8, z), None, 520, 0.06))
    L.append(('sq', 'POINT', (0, 3.5, 0), None, 190, 0.06))
    for k in (-1, 1): L.append(('sq', 'SPOT', (k * 6, 0.4, -29.2), (k * 6, 0, -31), 10, 120))
    for x in LB_ARCH: L.append(('lb', 'POINT', (x, 4.72, -1.95), None, 70, 0.06))
    L += [('lb', 'SPOT', (10.3, 0.2, 3.6), (10.3, 8, 0.3), 260, 70), ('lb', 'SPOT', (13.6, 0.2, 2.4), (14.65, 8.5, -1.0), 200, 55), ('lb', 'SPOT', (3.2, 0.2, -0.6), (3.2, 5, -2.6), 70, 90)]
    L += [('ap', 'POINT', (AP_DOOR, 3.3, 0.45), None, 90, 0.08)] + [('ap', 'SPOT', (x, 0.2, 2.2), (x, 13, 0.2), 340, 60) for x in (3.55, AP_W - 3.55)]
    for x in (5.3, *[c + 1.86 for c in FS_BAY[:4]], 23.3, FS_L1 + 0.3, FS_W - 0.3): L.append(('fs', 'POINT', (x, 5.5 if x < 24 else 4.62, 0.55), None, 46, 0.06))
    L += [('fs', 'POINT', (FS_DOOR, 2.6, 0.2), None, 60, 0.08), ('fs', 'SPOT', (2.5, 0.2, 3.0), (2.5, 12, 0.4), 300, 50)]
    return L


VIEWS = {'th_front': ('th', (20, 1.7, 34), (20, 8.5, 0), 26), 'th_steps': ('th', (13.0, 1.7, 10), (20.5, 4.5, 0), 24), 'th_crest': ('th', (18.0, 14.5, 9.5), (20, 18.2, 1), 40), 'th_loggia': ('th', (13.5, 1.7, 13), (20, 10.5, 0), 34), 'th_corner': ('th', (-9, 1.7, 11), (3, 6.5, -4), 24),
         'th_side': ('th', (-13, 1.7, -4), (0, 6, -13), 22), 'th_back': ('th', (56, 6, -44), (24, 7, -20), 26), 'th_wing': ('th', (33, 1.7, 9), (33, 7, 0), 24),
         'sq_air': ('sq', (-26, 22, 38), (0, 0, 0), 28), 'sq_stage': ('sq', (7, 1.7, 14), (0, 2.4, 0), 26), 'sq_soldier': ('sq', (3.5, 1.7, 29), (0, 4.6, 21), 30), 'sq_man': ('sq', (2.0, 7.4, 26), (0, 7.9, 21), 60), 'sq_names': ('sq', (13, 1.7, -12), (17, 1.8, -20.5), 32), 'sq_lamp': ('sq', (5.5, 1.7, 9.5), (3.4, 3.0, 14.2), 34), 'sq_bench': ('sq', (-4.0, 1.5, 6.4), (-7.5, 0.4, 7.2), 30), 'sq_north': ('sq', (8, 1.7, -22), (-6, 1, -14), 24), 'sq_bed': ('sq', (-6.0, 1.4, 8.0), (-9.5, 0.3, 9.5), 30), 'sq_terrace': ('sq', (-20, 1.7, 22), (-26, 0.8, 6), 26), 'sq_rail': ('sq', (2.0, 1.7, 7.4), (0.4, 2.2, 3), 28),
         'lb_street': ('lb', (30, 1.7, 14), (14.5, 5.6, -1), 22), 'lb_across': ('lb', (12, 1.7, 22), (13, 5.8, 0), 24), 'lb_steps': ('lb', (20.5, 1.7, 8), (21, 3.6, 0), 24), 'lb_porch': ('lb', (17.5, 3.0, 1.2), (22.0, 3.0, -3), 20), 'lb_tower': ('lb', (15.8, 1.7, 9), (14.0, 8.5, -1), 26), 'lb_left': ('lb', (-14, 1.7, 9), (6, 5, -4), 24), 'lb_side': ('lb', (40, 1.7, -2), (25, 5, -4), 28), 'lb_back': ('lb', (-14, 13, -34), (12, 5, -7), 26),
         'ap_front': ('ap', (17.5, 1.7, 26), (17.5, 8, 0), 20), 'ap_corner': ('ap', (-11, 1.7, 16), (10, 8, 0), 22), 'ap_door': ('ap', (15.0, 1.7, 7.5), (17.8, 3.0, 0), 26), 'ap_top': ('ap', (8, 12, 14), (3, 15, 0), 34), 'ap_back': ('ap', (46, 12, -40), (18, 7, -8), 26),
         'fs_front': ('fs', (18, 1.7, 27), (18, 6.5, 0), 20), 'fs_left': ('fs', (-9, 1.7, 17), (8, 7, 0), 22), 'fs_bay': ('fs', (11.5, 1.7, 9), (13.5, 4.4, 0), 24), 'fs_link': ('fs', (24.5, 1.7, 9.5), (27.5, 3.6, -1), 24), 'fs_shop': ('fs', (40, 1.7, 13), (31, 4.5, 0), 26), 'fs_tower': ('fs', (-6, 9, 17), (2, 13, -1), 32), 'fs_back': ('fs', (52, 14, -44), (20, 5, -10), 26)}
BRICK = ('lb', 'ap', 'fs')


def main():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob)
    os.makedirs(OUT, exist_ok=True); os.makedirs(SHOTS, exist_ok=True); H, S, info = [], [], {}
    just = next((f[7:].split(',') for f in FLAGS if f.startswith('--just=')), None)
    for name, fn, lods in (('th', th, (0, 1, 2)), ('lb', lb, (0, 1, 2)), ('ap', ap, (0, 1, 2)), ('fs', fs, (0, 1, 2)), ('sq', sq, (0, 1, 2)), ('fl', fl, (0, 1)), ('sh', sh, (2,))):
        if just and name not in just: continue
        for lod in lods:
            ob = to_object(fn(lod), f'{name}_{lod}'); k = drop_hidden(ob) if name in ('th', *BRICK) and lod < 2 else 0; (H if name in ('th', *BRICK) else S).append(ob); info[ob.name] = dict(tris=sum(len(p.vertices) - 2 for p in ob.data.polygons), hidden=k)
            if name not in ('fl', 'sh'): vertex_ao(ob, lod < 2, 1.2 if lod < 2 else 2.5)
            soften(ob)
            print(ob.name, info[ob.name], round(time.time() - T0), flush=True)
    obs = H + S
    for ob in obs: ob.hide_set(ob.name not in ('th_0', 'sq_0')); ob.location = (0, 0, 0)
    blend = os.path.join(SHOTS, 'downtown3.blend'); bpy.ops.wm.save_as_mainfile(filepath=blend)
    for ob in obs: ob.hide_set(False)
    if '--no-bake' not in FLAGS:
        bake([o for o in obs if o.name in ('th_0', 'th_1', 'sq_0', 'sq_1')], 'downtown3_o', 'downtown3_l'); bake([o for o in obs if o.name[:2] in BRICK and o.name[-1] != '2'], 'downtown3_p', 'downtown3_k')
    if '--no-export' not in FLAGS:
        info['near'] = write_glb([o for o in obs if o.name != 'fl_1'], os.path.join(OUT, 'downtown3.glb')); info['far'] = write_glb([o for o in obs if not o.name.endswith('_0')], os.path.join(OUT, 'downtown3_far.glb'))
        info['KB'] = {f: os.path.getsize(os.path.join(OUT, f)) // 1000 for f in ('downtown3.glb', 'downtown3_far.glb', 'downtown3_o.webp', 'downtown3_l.webp', 'downtown3_p.webp', 'downtown3_k.webp') if os.path.exists(os.path.join(OUT, f))}
    if '--no-bake' not in FLAGS: bpy.ops.wm.save_as_mainfile(filepath=blend)
    if '--look' in FLAGS:
        views = dict(VIEWS); only = next((f[7:].split(',') for f in FLAGS if f.startswith('--only=')), None)
        for sheet, group in (('downtown2_c.webp', ('th', *BRICK)), ('downtown3_c.webp', ('sq',))):
            g = {n: v for n, v in views.items() if v[0] in group and (not only or n in only)}
            if not g: continue
            globals()['VIEWS'] = g; show(obs, sheet)
    print('DT3 ' + json.dumps(info))
    with open(os.path.join(SHOTS, 'downtown3_meta.json'), 'w') as f: json.dump(info, f, indent=1)


def show(obs, sheet):
    """downtown2.py's pictures, with this sheet on. (The square has no relief sheet.)"""
    src = _src[_src.index('def look(obs):'):_src.index('\ndef main():')].replace("'downtown2_c.webp'", repr(sheet)).replace('dt2_', 'dt3_')
    if sheet.startswith('downtown3'): src = src.replace("nt.links.new(nm.outputs[0], bs.inputs['Normal'])", 'pass').replace("ob.name != f'{b}_{lv}'", "ob.name not in (f'{b}_{lv}', f'fl_{lv}')")
    ns = dict(globals()); exec(compile(src, 'look', 'exec'), ns)
    for o in list(bpy.data.objects):
        if o not in obs and o.type in ('LIGHT', 'CAMERA'): bpy.data.objects.remove(o)
    ns['look'](obs)
    for o in list(bpy.data.objects):
        if o not in obs: bpy.data.objects.remove(o)


try: main()
except Exception:
    import traceback; traceback.print_exc()
if '--stay' not in FLAGS:
    sys.stdout.flush(); os._exit(0)
