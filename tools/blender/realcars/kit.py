# Meshes a real car's panels at game size, on the big car's own surfaces (see record.py), with exact normals and a
# picture-sheet chart per panel. Plain Python (numpy, scipy, shapely): nothing here needs Blender.
#
# Frame: the big car's. X forward, Y to the car's left, Z up, origin on the road under the front axle, meters.
# A part is a dict: name, mat, V (n,3), N (n,3), F (m,3), UV (n,2 in meters, before packing), chart (parts with the same
# chart name share one piece of the picture sheet), tint (None, a colour, or one per point), occ (n: hand-set darkness,
# 1 = open), mark (0 none, 1 hood, 2 left front door, 3 right front door), alpha, mirror (has a twin on the right).
import numpy as np, shapely
from shapely.geometry import Polygon, MultiPolygon
from scipy.spatial import Delaunay, cKDTree

HOOD, DOOR_L, DOOR_R = 1, 2, 3
PER_POINT = ('V', 'N', 'UV', 'occ')
SPLIT = PER_POINT + ('tint', 'uv', 'UV01', 'C')        # what a point carries once the sheet is packed


def unit(a): return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)


# ── Triangulation ────────────────────────────────────────────────────────────

def _cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def cdt(P, edges):
    """Delaunay triangles of P (n,2) in which every edge of `edges` is present (Sloan's flips)."""
    P = [tuple(map(float, p)) for p in P]
    T = [[int(x) for x in t] for t in Delaunay(np.array(P)).simplices]
    E = {}

    def put(i):
        t = T[i]
        if _cross(P[t[0]], P[t[1]], P[t[2]]) < 0: t[1], t[2] = t[2], t[1]
        for k in range(3): E[(t[k], t[(k + 1) % 3])] = i

    def pull(i):
        t = T[i]
        for k in range(3): E.pop((t[k], t[(k + 1) % 3]), None)
    for i in range(len(T)): put(i)

    def crosses(a, b, c, d):
        return len({a, b, c, d}) == 4 and _cross(P[a], P[b], P[c]) * _cross(P[a], P[b], P[d]) < 0 and _cross(P[c], P[d], P[a]) * _cross(P[c], P[d], P[b]) < 0

    def across(u, v):
        i, j = E[(u, v)], E[(v, u)]
        return i, j, next(x for x in T[i] if x != u and x != v), next(x for x in T[j] if x != u and x != v)

    def flip(u, v):
        i, j, a, b = across(u, v)
        if _cross(P[a], P[b], P[u]) * _cross(P[a], P[b], P[v]) >= 0: return None
        pull(i); pull(j); T[i], T[j] = [a, u, b], [b, v, a]; put(i); put(j)
        return a, b
    fixed = {frozenset(e) for e in edges}; missed = 0
    for a, b in edges:
        if a == b or (a, b) in E or (b, a) in E: continue
        q = [(u, v) for (u, v) in E if u < v and (v, u) in E and crosses(a, b, u, v)]; n = 0
        while q and n < 4000:
            n += 1; u, v = q.pop(0)
            if (u, v) not in E or (v, u) not in E: continue
            r = flip(u, v)
            if r is None: q.append((u, v))
            elif crosses(a, b, *r): q.append(r)
        if not ((a, b) in E or (b, a) in E): missed += 1

    def angle(c, u, v):
        x1, y1, x2, y2 = P[u][0] - P[c][0], P[u][1] - P[c][1], P[v][0] - P[c][0], P[v][1] - P[c][1]
        return np.arctan2(abs(x1 * y2 - y1 * x2), x1 * x2 + y1 * y2)
    for _ in range(12):         # back to Delaunay wherever no wanted edge stands in the way
        ch = 0
        for (u, v) in list(E):
            if u > v or frozenset((u, v)) in fixed or (u, v) not in E or (v, u) not in E: continue
            _i, _j, a, b = across(u, v)
            if angle(a, u, v) + angle(b, u, v) > np.pi + 1e-6 and flip(u, v): ch += 1
        if not ch: break
    if missed: print('   cdt: missed', missed, 'edges')
    return np.array(T)


# ── Outlines ─────────────────────────────────────────────────────────────────

def close(P): return np.r_[P, P[:1]]


def arcs(P): return np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]


def at(P, s, t): return np.stack([np.interp(t, s, P[:, i]) for i in range(P.shape[1])], 1)


def dense(P, h):
    P = np.asarray(P, float); s = arcs(P); n = max(int(np.ceil(s[-1] / h)), 1)
    return at(P, s, np.unique(np.round(np.r_[np.linspace(0, s[-1], n + 1), s], 6)))


def simplify(X, keep, tol, emax):
    """Indices of a closed 3-D polyline X to keep: the corners in `keep`, no point further than tol from the result, no
    step longer than emax."""
    n = len(X); k = sorted(set(keep))
    if len(k) < 2: k = sorted({(k or [0])[0], ((k or [0])[0] + n // 2) % n})
    X2 = np.r_[X, X]; out = []

    def rec(a, b):
        if b - a < 2: return
        p, q = X2[a], X2[b]; d = q - p; w = X2[a + 1:b] - p
        t = np.clip((w @ d) / max(d @ d, 1e-18), 0, 1); e = np.linalg.norm(w - t[:, None] * d, axis=1); i = int(e.argmax())
        if e[i] > tol: m = a + 1 + i; rec(a, m); out.append(m % n); rec(m, b); return
        s = arcs(X2[a:b + 1]); c = int(np.ceil(s[-1] / emax))
        for j in range(1, c): out.append((a + int(np.abs(s - s[-1] * j / c).argmin())) % n)
    for a, b in zip(k, k[1:] + [k[0] + n]): out.append(a); rec(a, b)
    return sorted(set(out))


def corners(ring, metric, deg=28, span=.012):
    """Indices of a closed ring where its direction turns by more than deg within span meters."""
    P = close(ring * metric); s = arcs(P); L = s[-1]; t = s[:-1]; f = lambda x: at(P, s, x % L)
    a = unit(f(t) - f(t - span)); b = unit(f(t + span) - f(t)); ang = np.degrees(np.arccos(np.clip((a * b).sum(1), -1, 1))); out = []
    for i in np.argsort(-ang):
        if ang[i] < deg: break
        if all(min(abs(t[i] - t[j]), L - abs(t[i] - t[j])) > span for j in out): out.append(int(i))
    return out


def biggest(g):
    return max((q for q in g.geoms if q.area > 0), key=lambda q: q.area) if hasattr(g, 'geoms') else g


# ── A panel ──────────────────────────────────────────────────────────────────

def evaluator(sp, off=None, wide=1.2e-3):
    S, bump = sp['S'], sp.get('bump'); off = sp.get('off', 0.) if off is None else off

    def EV(p):
        P = S.ev(p[:, 0], p[:, 1])
        if off or bump:
            o = np.full(len(p), float(off)) if bump is None else off + bump(p[:, 0], p[:, 1]); P = P + S.normal(p[:, 0], p[:, 1]) * o[:, None]
        return P

    def NM(p, e=wide):          # wider than the big car's: a crease is averaged over what one small triangle can show
        ex = e / 3.3 if hasattr(S, 'pts') else e
        a = EV(p + [ex, 0]) - EV(p - [ex, 0]); b = EV(p + [0, e]) - EV(p - [0, e]); return S.sign * unit(np.cross(a, b))

    def soft(p, rad, M):        # the mean over a disc of radius rad: what a point of a coarse mesh stands for
        s = NM(p)
        for k, q in ((8, 1.), (5, .5)):
            for a in np.arange(k) * 2 * np.pi / k: s = s + NM(p + rad * q * np.array([np.cos(a), np.sin(a)]) / M)
        return unit(s)
    return EV, NM, soft


# How an edge is folded, from the surface outward and down: (how far back from the gap's edge, how deep), normal lean, darkness
ROUND = ((.0024, .0, 0., 1.), (.0, .0024, .7, .75), (.0, .017, 1., .10))
FOLD = ((.0, .0, .0, 1.), (.0, .017, .9, .10))
FLAT = ((.0, .0, 0., 1.),)


def panel(sp, tol=.0012, emax=.085, h=.085, gap=None, hgap=None, rings=ROUND, hrings=None, poly=None, holes=None, creases=None, pts=None, refine=0, rtol=.06,
          off=None, name=None, mat=None, chart=None, mark=0, tint=None, clip=None, min_edge=.004, flip=False, deg=28, open_=None, wide=1.2e-3, blur=0., blurall=False, calm=False, tie=False):
    """sp: a recorded panel, or a dict with at least S and poly. creases: [(polyline, offsets)]: rows of points along a
    sharp feature. refine: how many extra points may go where the normals turn fastest. blur: radius over which
    a grid point's normal is averaged (points on creases and edges keep their own), so that small features between the points
    do not leave blotches in the reflections (blurall: every point). calm: normals of the plain surface, without the panel's bump.
    tie: the points of a row are joined by edges, out to the outline. Rows closer together than their points are apart need it:
    without it triangles reach across a row, and the reflections run in zigzags there. Rows may not cross then."""
    S = sp['S']; EV, NM, soft = evaluator(sp, off, wide)
    if calm: _e, NM, soft = evaluator(dict(sp, bump=None), off, wide)
    poly = sp['poly'] if poly is None else np.asarray(poly, float); holes = sp.get('holes', []) if holes is None else holes
    gap = (sp.get('gap', 0.) if gap is None else gap) / 2; hgap = gap if hgap is None else hgap / 2; isopen = open_ or sp.get('open_')
    pg = biggest(Polygon(poly).buffer(0))
    if clip is not None: pg = biggest(pg.intersection(clip))
    for H in holes: pg = biggest(pg.difference(Polygon(H).buffer(0)))
    outl = [(np.array(pg.exterior.coords)[:-1], 1)] + [(np.array(r.coords)[:-1], -1) for r in pg.interiors]
    c = np.array(pg.representative_point().coords[0]); a, b = S.jac(c[:1], c[1:]); M = np.array([np.linalg.norm(a), np.linalg.norm(b)])
    L = []
    for ring, sg in outl:
        ar = np.sum(ring[:, 0] * np.roll(ring[:, 1], -1) - np.roll(ring[:, 0], -1) * ring[:, 1]); ring = ring if ar * sg > 0 else ring[::-1]    # interior on the left
        rd = dense(close(ring) * M, .004)[:-1] / M; P3 = EV(rd); keep = corners(rd, M, deg)
        op = np.zeros(len(rd), bool) if isopen is None else np.asarray(isopen(rd))
        if op.any() and not op.all(): keep += [i for i in range(len(rd)) if op[i] and not (op[i - 1] and op[(i + 1) % len(rd)])]
        for ln, _o in (creases or []):            # a crease that runs out to the edge gets a point there
            for e in (0, -1):
                d = np.linalg.norm((rd - np.asarray(ln, float)[e]) * M, axis=1); i = int(d.argmin())
                if d[i] < .03 and all(min(abs(i - k), len(rd) - abs(i - k)) > (1 if tie else 6) for k in keep): keep.append(i)
        ix = simplify(P3, keep, tol, emax); ix = [i for i in ix if i in keep or not (op[i - 1] and op[i] and op[(i + 1) % len(rd)])] if tie and creases else ix       # along the car's middle only the rows have points
        q = rd[ix]; q = q[np.linalg.norm(np.diff(close(EV(q)), axis=0), axis=1) > min_edge]; nx = np.roll(q, -1, 0)
        so = np.zeros(len(q), bool) if isopen is None else np.asarray(isopen(q)) & np.asarray(isopen(nx)) & np.asarray(isopen((q + nx) / 2)); po = np.roll(so, 1)      # open: the segment after / before
        a, b = S.jac(q[:, 0], q[:, 1]); J = np.stack([a, b], -1); X = EV(q); n = NM(q); es = unit(np.roll(X, -1, 0) - X); ep = np.roll(es, 1, 0)

        def outward(e, dq):
            o = unit(np.cross(e, n)); ref = (J @ np.c_[dq[:, 1], -dq[:, 0]][..., None])[..., 0]; return o * np.sign((o * ref).sum(1))[:, None]
        o1, o2 = outward(ep, q - np.roll(q, 1, 0)), outward(es, nx - q); w1, w2 = (~po)[:, None], (~so)[:, None]
        o = unit(o1 * w1 + o2 * w2); k = np.where(so | po, 1., np.minimum(1 / np.sqrt(np.clip((1 + (o1 * o2).sum(1)) / 2, .2, 1)), 1.6))
        L.append(dict(q=q, o=o, k=np.where(so & po, 0., k), so=so, mid=so | po, n=n, J=J, g=gap if sg > 0 else hgap, r=rings if sg > 0 or hrings is None else hrings))

    def shift(l, w):            # the outline moved w meters into the panel
        d = -l['o'] * (w * l['k'])[:, None]; J = l['J']; dq = np.linalg.solve(np.einsum('nki,nkj->nij', J, J), np.einsum('nki,nk->ni', J, d)[..., None])[..., 0]; return l['q'] + dq
    inner = [shift(l, l['g'] + l['r'][0][0]) for l in L]; allb = np.concatenate(inner); nb = len(allb); mid = np.concatenate([l['mid'] for l in L])
    reg = Polygon(inner[0]).buffer(0)
    for q in inner[1:]: reg = reg.difference(Polygon(q).buffer(0))
    shapely.prepare(reg); inside = lambda Q: shapely.contains_xy(reg, Q[:, 0], Q[:, 1]) if len(Q) else np.zeros(0, bool)
    x0, y0, x1, y1 = reg.bounds; hx, hy = h / M[0], h * .866 / M[1]; X = np.zeros((0, 2)); tb = cKDTree(allb * M); knots = []
    for ln, ofs in (creases or []):
        l = dense(np.asarray(ln, float) * M, .01); s = arcs(l); t = np.linspace(0, s[-1], max(int(round(s[-1] / (h * .9))), 1) + 1); c = at(l, s, t); d = np.gradient(c, axis=0); nl = unit(np.c_[-d[:, 1], d[:, 0]])
        for o in ofs:
            q = (c + nl * o) / M; ok = inside(q) & (tb.query(q * M)[0] > .016)
            if tie:
                no = np.cumsum(ok) - 1 + len(X) + nb; knots += [(no[i], no[i + 1]) for i in range(len(q) - 1) if ok[i] and ok[i + 1] and reg.covers(shapely.LineString(q[i:i + 2]))]
                for i in np.nonzero(ok)[0]:         # and where the row stops, with the point of the outline it runs into
                    for j in (i - 1, i + 1):
                        if 0 <= j < len(q) and ok[j]: continue
                        d = q[i] - q[2 * i - j] if not 0 <= j < len(q) and 0 <= 2 * i - j < len(q) else q[min(max(j, 0), len(q) - 1)] - q[i]; hit = reg.boundary.intersection(shapely.LineString([q[i], q[i] + 1.02 * d]))
                        if hit.is_empty: continue
                        e = np.array(shapely.shortest_line(shapely.Point(q[i]), hit).coords[1]); d_, b_ = tb.query(e * M)
                        if d_ < .045 and reg.buffer(1e-7).covers(shapely.LineString([q[i], allb[b_]])): knots.append((no[i], int(b_)))
            X = np.r_[X, q[ok]]
    if pts is not None and len(pts): X = np.r_[X, np.asarray(pts, float)[inside(np.asarray(pts, float))]]
    nx = len(X); G = np.array([(x, y) for j, y in enumerate(np.arange(y0 + hy * .5, y1, hy)) for x in np.arange(x0 + hx * (.25 if j % 2 else .75), x1, hx)]).reshape(-1, 2); G = G[inside(G)]
    if len(G): G = G[tb.query(G * M)[0] > .52 * h]
    if len(G) and len(X): G = G[cKDTree(X * M).query(G * M)[0] > .5 * h]
    E = []; k0 = 0
    for q in inner: n = len(q); E += [(k0 + i, k0 + (i + 1) % n) for i in range(n)]; k0 += n
    E += knots

    def mesh(X):
        P2 = np.r_[allb, X]; T = cdt(P2 * M, E); T = T[inside(P2[T].mean(1))]; v = P2[T] * M
        ar = (v[:, 1, 0] - v[:, 0, 0]) * (v[:, 2, 1] - v[:, 0, 1]) - (v[:, 1, 1] - v[:, 0, 1]) * (v[:, 2, 0] - v[:, 0, 0]); return P2, T[np.abs(ar) > 1e-9]
    X = np.r_[X, G]; P2, T = mesh(X); left = refine
    while left > 0:
        V = EV(P2); N = NM(P2); c2 = P2[T].mean(1); cN = NM(c2); v = V[T]; sz = np.sqrt(np.linalg.norm(np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]), axis=1) / 2)
        dev = np.arccos(np.clip((unit(N[T].mean(1)) * cN).sum(1), -1, 1)); dist = np.abs(((EV(c2) - v.mean(1)) * cN).sum(1)); sc = dev * np.sqrt(sz / .05) + dist / .004 * rtol; sc[sz < .012] = 0
        o = np.argsort(-sc); o = o[sc[o] > rtol][:max(1, min(left, len(T) // 10 + 1))]; new = []; tr = cKDTree(P2 * M)
        for i in o:
            if tr.query(c2[i] * M)[0] > .011 and all(np.linalg.norm((c2[i] - r) * M) > .5 * sz[i] for r in new): new.append(c2[i])
        if not new: break
        X = np.r_[X, new]; left -= len(new); P2, T = mesh(X)
    for _ in range(5):          # split any edge the triangulation made longer than allowed
        V = EV(P2); e = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); l_ = np.linalg.norm(V[e[:, 0]] - V[e[:, 1]], axis=1); ring = {frozenset(p) for p in E}
        bad = [(l_[i], a, b) for i, (a, b) in enumerate(e) if l_[i] > emax * 1.1 and frozenset((a, b)) not in ring]
        if not bad: break
        add = []
        for _l, a, b in sorted(bad, reverse=True):
            q = (P2[a] + P2[b]) / 2
            if all(np.linalg.norm((q - r) * M) > .5 * emax for r in add): add.append(q)
        X = np.r_[X, add]; P2, T = mesh(X)
    V = EV(P2); N = NM(P2); UV = P2 * M
    k = 0 if blurall else nb + nx
    if blur and len(P2) > k: N[k:] = soft(P2[k:], blur, M)
    VV, NN, FF, UU = [V], [N], [T], [UV]; OC = [np.ones(len(V)) * rings[0][3]]; ct = [np.r_[mid, np.zeros(len(V) - nb, bool)]]; nv = len(V); k0 = 0
    for l, q0 in zip(L, inner):
        m = len(q0); lp = np.arange(k0, k0 + m); k0 += m; lean = l['r'][0][2]
        if lean: N[lp] = np.where((l['so'] & np.roll(l['so'], 1))[:, None], N[lp], unit(l['n'] + l['o'] * lean))
        edge = EV(shift(l, l['g'] + 0.)); j = np.roll(np.arange(m), -1); solid = ~l['so']; prev = lp; dv = unit(np.c_[(np.roll(q0, -1, 0) - np.roll(q0, 1, 0))[:, 1] * M[1], -(np.roll(q0, -1, 0) - np.roll(q0, 1, 0))[:, 0] * M[0]])
        for r, (ins, dep, ln, oc) in enumerate(l['r'][1:]):
            cur = np.arange(nv, nv + m); nv += m; VV.append(edge - l['o'] * ins - l['n'] * dep); NN.append(unit(l['n'] * (1 - ln) + l['o'] * ln)); OC.append(np.full(m, oc)); ct.append(l['mid']); UU.append(q0 * M + dv * .0025 * (r + 1))
            FF += [np.c_[prev, prev[j], cur[j]][solid], np.c_[prev, cur[j], cur][solid]]; prev = cur
    V, N, F, UV, O, ct = (np.concatenate(x) for x in (VV, NN, FF, UU, OC, ct))
    f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * N[F].mean(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]
    centre = isopen is not None and bool(ct.any()) and np.abs(V[ct, 1]).max() < .03
    if centre: V[ct, 1] = 0; N[ct, 1] = 0; N = unit(N)
    if flip: F = F[:, ::-1]; N = -N
    nm = name or sp['name']; return tidy(dict(name=nm, mat=mat or sp['mat'], V=V, N=N, F=F, UV=UV, chart=chart or nm, tint=tint, occ=O, mark=mark, mirror=sp.get('mirror', True), alpha=1., centre=centre, cut=True))


# ── A skin in several materials, for the far level ───────────────────────────

def regions(S, outline, areas, base, lines=(), pts=None, h=.42, tol=.005, emax=.6, blur=.02, wide=.006, off=0., deg=30, open_=None, name='Skin', mirror=True, merge=2e-4, calm=True, lift=None):
    """One closed sheet cut into materials: nothing lies on top of anything, so nothing can flicker or poke through.
    areas: [(name, polygon, mat, tint)], the first one wins where they overlap; base: (mat, tint) of the rest. lines: rows of edges
    to follow (creases). lift: optional function of (p, q) -> extra height. Returns one part per (name, material)."""
    from shapely.geometry import LineString
    from shapely.ops import unary_union, linemerge, polygonize
    EV, NM, soft = evaluator(dict(S=S, off=off, bump=lift)); O = biggest(outline); c = np.array(O.representative_point().coords[0]); a, b = S.jac(c[:1], c[1:]); M = np.array([np.linalg.norm(a), np.linalg.norm(b)])
    used = None; A = []
    for nm, pg, mat, tint in areas:
        q = pg.buffer(0).intersection(O); q = q if used is None else q.difference(used)
        if q.is_empty: continue
        used = q if used is None else used.union(q); A.append((nm, q, mat, tint))
    W = unary_union([O.boundary] + [q.boundary for _n, q, _m, _t in A] + [LineString(l).intersection(O) for l in lines]); W = shapely.set_precision(W, 1e-5); W = linemerge(unary_union(W)) if hasattr(W, 'geoms') else W
    out = []
    for g in (W.geoms if hasattr(W, 'geoms') else [W]):
        if g.geom_type != 'LineString' or g.length < 1e-4: continue
        co = np.round(np.array(g.coords), 5); q = np.round(dense(co * M, .006) / M, 5); q[0], q[-1] = co[0], co[-1]; X = EV(q); n = len(q); ring = np.linalg.norm(q[0] - q[-1]) < 1e-7
        if ring:
            k = corners(q[:-1], M, deg); ix = simplify(X[:-1], k, tol, emax); q = q[ix + ix[:1]]
        else:
            s = arcs(q * M); at_ = lambda x: at(q * M, s, np.clip(x, 0, s[-1])); a_ = unit(at_(s) - at_(s - .012)); b_ = unit(at_(s + .012) - at_(s)); ang = np.degrees(np.arccos(np.clip((a_ * b_).sum(1), -1, 1))); ang[(s < .012) | (s > s[-1] - .012)] = 0; keep = [0, n - 1]
            for i in np.argsort(-ang):
                if ang[i] < deg: break
                if all(abs(s[i] - s[j]) > .02 for j in keep): keep.append(int(i))
            keep = sorted(keep); idx = []
            for i, j in zip(keep, keep[1:]):          # an open stretch: close it by its own way back
                r_ = simplify(np.r_[X[i:j + 1], X[i:j + 1][::-1][1:-1]], [0, j - i], tol, emax) if j - i > 1 else [0, 1]; idx += [i + t for t in r_ if t <= j - i]
            q = q[sorted(set(idx))]
        if len(q) > 1: out.append(LineString(q))
    U = unary_union(out); faces = list(polygonize(U)); P2 = []; ID = {}; E = set()

    def pid(p):
        k = (round(p[0], 5), round(p[1], 5))
        if k not in ID: ID[k] = len(P2); P2.append(p)
        return ID[k]
    for g in (U.geoms if hasattr(U, 'geoms') else [U]):
        co = list(g.coords)
        for p, q in zip(co, co[1:]):
            i, j = pid(p), pid(q)
            if i != j: E.add((min(i, j), max(i, j)))
    P2 = np.array(P2); body = unary_union(faces); x0, y0, x1, y1 = body.bounds; hx, hy = h / M[0], h * .866 / M[1]; tb = cKDTree(P2 * M); shapely.prepare(body)
    G = np.array([(x, y) for j, y in enumerate(np.arange(y0 + hy * .5, y1, hy)) for x in np.arange(x0 + hx * (.25 if j % 2 else .75), x1, hx)]).reshape(-1, 2); G = G[shapely.contains_xy(body, G[:, 0], G[:, 1])] if len(G) else G
    if len(G): d = np.array([U.distance(shapely.Point(*g)) for g in G]); G = G[(d * M.min() > .28 * h) & (tb.query(G * M)[0] > .45 * h)]
    if pts is not None: G = np.r_[G, np.asarray(pts, float).reshape(-1, 2)]
    P2 = np.r_[P2, G]; T = cdt(P2 * M, sorted(E)); c = P2[T].mean(1); T = T[shapely.contains_xy(body, c[:, 0], c[:, 1])]; v = P2[T] * M; T = T[np.abs((v[:, 1, 0] - v[:, 0, 0]) * (v[:, 2, 1] - v[:, 0, 1]) - (v[:, 1, 1] - v[:, 0, 1]) * (v[:, 2, 0] - v[:, 0, 0])) > 1e-8]
    tag = np.full(len(T), -1); c = P2[T].mean(1); lab = []
    for f in faces:
        p = f.representative_point(); i = next((i for i, a_ in enumerate(A) if a_[1].contains(p)), -1); lab.append(i); shapely.prepare(f); tag[shapely.contains_xy(f, c[:, 0], c[:, 1])] = i
    V = EV(P2); N = (evaluator(dict(S=S, off=off), None, wide)[2] if calm else soft)(P2, blur, M); f = V[T]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * N[T].mean(1)).sum(1) < 0; T[bad] = T[bad][:, ::-1]
    if open_ is not None: e = np.asarray(open_(P2)) & (np.abs(V[:, 1]) < .03); V[e, 1] = 0; N[e, 1] = 0; N = unit(N)
    R = []
    for i in range(-1, len(A)):
        if not (tag == i).any(): continue
        nm, mat, tint = (name, *base) if i < 0 else (A[i][0], A[i][2], A[i][3]); R.append(tidy(dict(name=nm, mat=mat, V=V.copy(), N=N.copy(), F=T[tag == i].copy(), UV=P2 * M, chart=nm, tint=tint, occ=np.ones(len(V)), mark=0, mirror=mirror, alpha=1., centre=open_ is not None)))
    return R


# ── A grid ───────────────────────────────────────────────────────────────────

def pick(C, n, closed, keep=()):
    """n indices along axis 0 of C (nu, k, 3) that lose the least shape when the rest is drawn straight."""
    m = len(C)
    if n >= m: return np.arange(m)
    idx = {int(round(i * m / 3)) % m for i in range(3)} if closed else {0, m - 1}
    idx |= {k % m for k in keep}; C2 = np.concatenate([C, C]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C2, axis=0), axis=2).max(1))]
    while len(idx) < n:
        k = sorted(idx); best = (-1, None)
        for a, b in zip(k, k[1:] + ([k[0] + m] if closed else [])):
            if b - a < 2: continue
            i = np.arange(a + 1, b); p, q = C2[a], C2[b]; d = q - p; w = C2[i] - p; t = np.clip((w * d).sum(-1) / np.maximum((d * d).sum(-1), 1e-12), 0, 1); e = np.linalg.norm(w - t[..., None] * d, axis=-1).max(1)
            e = e + 3e-4 * (s[b] - s[a]) * (1 - np.abs(2 * (s[i] - s[a]) / max(s[b] - s[a], 1e-9) - 1)); j = int(e.argmax())
            if e[j] > best[0]: best = (e[j], int(i[j]) % m)
        if best[1] is None: break
        idx.add(best[1])
    return np.array(sorted(idx))


def grid(sp, nu, nv, name=None, mat=None, chart=None, tint=None, mark=0, flip=None, keepu=(), keepv=(), su=None, sv=None, out=None, xf=None, occ=1., mirror=None, iu=None, iv=None):
    """A recorded grid (or a bare (nu,nv,3) array) thinned to nu x nv points, with the dense grid's normals. out: a point
    the faces must turn away from ('up': turn upward, 'in:x,y,z': turn toward it), when the big car's winding cannot be
    trusted (Blender draws both sides of a face; the game does not)."""
    rec = isinstance(sp, dict); G = np.asarray(sp['G'] if rec else sp, float); cu = rec and sp['closeu'] and su is None; cv = rec and sp['closev'] and sv is None
    G = G[su or slice(None)][:, sv or slice(None)]
    if xf is not None: G = xf(G)
    du = (np.roll(G, -1, 0) - np.roll(G, 1, 0)) if cu else np.gradient(G, axis=0); dv = (np.roll(G, -1, 1) - np.roll(G, 1, 1)) if cv else np.gradient(G, axis=1); N = unit(np.cross(du, dv))
    for ax in (0, 1):                           # a pole: one normal for all of it
        for e, i in ((0, 1), (-1, -2)):
            if G.shape[ax] > 2 and np.ptp(np.take(G, e, ax), axis=0).max() < 1e-3: m = np.take(N, i, ax).mean(0); sl = [slice(None)] * 2; sl[ax] = e; N[tuple(sl)] = unit(m) if np.linalg.norm(m) > .1 else np.take(N, i, ax)
    iu = pick(G, nu, cu, keepu) if iu is None else np.asarray(iu); iv = pick(G.transpose(1, 0, 2), nv, cv, keepv) if iv is None else np.asarray(iv); V = G[iu][:, iv]; N = N[iu][:, iv]
    if cu: V = np.concatenate([V, V[:1]]); N = np.concatenate([N, N[:1]])           # a seam, for the picture sheet
    if cv: V = np.concatenate([V, V[:, :1]], 1); N = np.concatenate([N, N[:, :1]], 1)
    a, b = V.shape[:2]; pu = np.r_[0, np.cumsum(np.linalg.norm(np.diff(V, axis=0), axis=2).max(1))]; pv = np.r_[0, np.cumsum(np.linalg.norm(np.diff(V, axis=1), axis=2).max(0))]
    UV = np.stack(np.meshgrid(pu, pv, indexing='ij'), -1).reshape(-1, 2); I, J = (x.ravel() for x in np.meshgrid(np.arange(a - 1), np.arange(b - 1), indexing='ij')); V = V.reshape(-1, 3); N = N.reshape(-1, 3)
    p0, p1, p2, p3 = I * b + J, I * b + b + J, I * b + b + J + 1, I * b + J + 1; d = (np.linalg.norm(V[p0] - V[p2], axis=1) <= np.linalg.norm(V[p1] - V[p3], axis=1))[:, None]       # the shorter diagonal
    F = np.concatenate([np.where(d, np.c_[p0, p1, p2], np.c_[p0, p1, p3]), np.where(d, np.c_[p0, p2, p3], np.c_[p1, p2, p3])]); f = V[F]; fn = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); ok = np.linalg.norm(fn, axis=1) > 1e-9; F, f, fn = F[ok], f[ok], fn[ok]
    fl = bool(rec and sp.get('flip')) if flip is None else bool(flip)
    if out is not None:
        if isinstance(out, str) and out.startswith('dir:'): w = np.array([float(x) for x in out[4:].split(',')])
        elif isinstance(out, str) and out.startswith('in:'): w = np.array([float(x) for x in out[3:].split(',')]) - f.mean(1)
        else: w = np.array([0, 0, 1.]) if isinstance(out, str) else f.mean(1) - np.asarray(out, float)
        fl = (fn * w).sum() < 0
    elif rec and flip is None and (cv or cu) and not (cu and cv and False):     # a tube: away from its own middle line
        Q = V.reshape(a, b, 3); mid = Q.mean(1, keepdims=True) if cv else Q.mean(0, keepdims=True); w = (Q - mid).reshape(-1, 3)[F].mean(1); fl = (fn * w).sum() < 0
    if fl: F = F[:, ::-1]; fn = -fn
    if (fn * N[F].mean(1)).sum() < 0: N = -N
    nm = name or sp['name']; return tidy(dict(name=nm, mat=mat or sp['mat'], V=V, N=N, F=F, UV=UV, chart=chart or nm, tint=tint, occ=np.full(len(V), float(occ)), mark=mark, mirror=(sp['mirror'] if rec else True) if mirror is None else mirror, alpha=1.))


def tidy(p):
    """Drops points no triangle uses."""
    u = np.unique(p['F']); m = np.full(len(p['V']), -1); m[u] = np.arange(len(u)); p['F'] = m[p['F']]
    for k in PER_POINT: p[k] = np.asarray(p[k])[u]
    if p.get('tint') is not None and np.ndim(p['tint']) == 2: p['tint'] = np.asarray(p['tint'])[u]
    return p


def raw(name, mat, V, F, N=None, UV=None, mirror=True, tint=None, chart=None, mark=0, occ=1., flat=True):
    """Free faces (triangles or quads). flat: every face keeps its own points and one normal."""
    V = np.asarray(V, float); T = [];
    for f in F: T += [[f[0], f[i], f[i + 1]] for i in range(1, len(f) - 1)]
    if flat:
        VV, FF, NN, UU = [], [], [], []; u0 = 0.
        for f in F:
            q = V[list(f)]; n = unit(np.sum([np.cross(q[i] - q[0], q[i + 1] - q[0]) for i in range(1, len(q) - 1)], 0)); e = unit(q[1] - q[0]); g = np.cross(n, e); k = sum(map(len, VV)); VV.append(q); NN.append(np.repeat(n[None], len(q), 0))
            uv = np.c_[(q - q[0]) @ e, (q - q[0]) @ g]; uv -= uv.min(0); uv[:, 0] += u0; u0 = uv[:, 0].max() + .004; UU.append(uv); FF += [[k, k + i, k + i + 1] for i in range(1, len(q) - 1)]
        V, N, UV, T = np.concatenate(VV), np.concatenate(NN), np.concatenate(UU), FF
    T = np.array(T); UV = np.zeros((len(V), 2)) if UV is None else np.asarray(UV, float)
    return tidy(dict(name=name, mat=mat, V=V, N=unit(np.asarray(N, float)), F=T, UV=UV, chart=chart or name, tint=tint, occ=np.full(len(V), float(occ)), mark=mark, mirror=mirror, alpha=1.))


def shed(p, most=.16, ahead=(1., 0., 0.)):
    """Snow in the game lies wherever a surface looks up (world/snowCover.ts: from about .30 on, in deep snow). Lamps are warm and
    their glass is smooth: no normal of such a part looks up by more than `most`. ahead: where one that looks straight up turns."""
    N = p['N'].copy(); k = N[:, 2] > most; h = N[k] * [1, 1, 0]; l = np.linalg.norm(h, axis=1, keepdims=True); h = unit(h + np.asarray(ahead) * np.maximum(.35 - l, 0)); N[k] = h * np.sqrt(1 - most ** 2) + [0, 0, most]; return dict(p, N=N)


def sane(parts, least=.3):
    """No normal may be zero, and none may pass through zero between two points of a face (points looking opposite ways):
    such a pixel is 'not a number', and the game's reflections, which read the last picture, spread it into a black hole."""
    k = 8; B = np.array([(i / k, j / k, 1 - (i + j) / k) for i in range(k + 1) for j in range(k + 1 - i)])
    for p in parts:
        f = p['V'][p['F']]; fn = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); big = np.linalg.norm(fn, axis=1) > 1e-9; p['F'] = p['F'][big]; fn = fn[big]
        s = np.zeros_like(p['V']); [np.add.at(s, p['F'][:, i], fn) for i in range(3)]; z = np.linalg.norm(p['N'], axis=1) < .5; p['N'] = p['N'].copy(); p['N'][z] = unit(s[z] + 1e-12); fn = unit(fn)
        for _ in range(6):
            n = p['N'][p['F']]; bad = np.nonzero(np.linalg.norm(np.einsum('bk,fkc->bfc', B, n), axis=2).min(0) < least)[0]
            if not len(bad): break
            i = p['F'][bad].ravel(); a = len(p['V'])
            for q in SPLIT:
                if isinstance(p.get(q), np.ndarray) and len(p[q]) == a: p[q] = np.concatenate([p[q], p[q][i]])
            p['N'][a:] = unit(p['N'][a:] + .6 * np.repeat(fn[bad], 3, 0)); p['F'] = p['F'].copy(); p['F'][bad] = a + np.arange(len(i)).reshape(-1, 3)
        used = np.unique(p['F']); new = np.zeros(len(p['V']), int); new[used] = np.arange(len(used)); a = len(p['V']); p['F'] = new[p['F']]
        for q in SPLIT:
            if isinstance(p.get(q), np.ndarray) and len(p[q]) == a: p[q] = p[q][used]
    return parts


STROKES = {     # capitals and figures as straight strokes on a field 0..1 wide, 0..1 high: x0 y0 x1 y1
    'A': '0 0 .5 1 .5 1 1 0 .2 .33 .8 .33', 'C': '0 0 0 1 0 1 1 1 0 0 1 0', 'E': '0 0 0 1 0 1 1 1 0 .5 .8 .5 0 0 1 0', 'G': '0 0 0 1 0 1 1 1 0 0 1 0 1 0 1 .5', 'I': '.5 0 .5 1', 'L': '0 0 0 1 0 0 1 0',
    'M': '0 0 0 1 0 1 .5 .3 .5 .3 1 1 1 0 1 1', 'P': '0 0 0 1 0 1 1 1 1 1 1 .5 0 .5 1 .5', 'R': '0 0 0 1 0 1 1 1 1 1 1 .5 0 .5 1 .5 .5 .5 1 0', 'T': '0 1 1 1 .5 0 .5 1', 'W': '0 1 .25 0 .25 0 .5 .7 .5 .7 .75 0 .75 0 1 1', 'Y': '0 1 .5 .5 1 1 .5 .5 .5 0 .5 .5',
    '/': '0 0 1 1', '0': '0 0 0 1 0 1 1 1 1 1 1 0 0 0 1 0', '1': '.5 0 .5 1', '2': '0 1 1 1 1 1 1 .5 0 .5 1 .5 0 .5 0 0 0 0 1 0', '5': '0 1 1 1 0 .5 0 1 0 .5 1 .5 1 .5 1 0 0 0 1 0', '7': '0 1 1 1 1 1 .4 0', '6': '0 0 0 1 0 1 1 1 0 .5 1 .5 1 .5 1 0 0 0 1 0', '8': '0 0 0 1 1 0 1 1 0 1 1 1 0 .5 1 .5 0 0 1 0'}


def sidewall(words, r, prof, h=.018, w=.013, t=.0030, off=.0022, tint=.075):
    """raised lettering on a tire: words = [(text, angle from the top)], r = radius of the letters' feet, prof = the tire's own (radius, across)"""
    V, F = [], []; pr = np.array(sorted(prof)); y = lambda q: np.interp(q, pr[:, 0], pr[:, 1]) + off
    for word, mid in words:
        for k, ch in enumerate(word):
            if ch == ' ': continue
            q = np.array(STROKES[ch].split(), float).reshape(-1, 4); at = (k - (len(word) - 1) / 2) * (w + .0065)
            for x0, y0, x1, y1 in q:
                a, b = np.array([x0 * w, y0 * h]), np.array([x1 * w, y1 * h]); d = (b - a) / np.hypot(*(b - a)); n = np.array([-d[1], d[0]]) * t / 2; a, b = a - d * t / 2, b + d * t / 2; c = np.array([a - n, b - n, b + n, a + n])
                th = mid + (at + c[:, 0] - w / 2) / (r + h / 2); R = r + c[:, 1]; i = len(V); V += np.c_[-np.sin(th) * R, y(R), np.cos(th) * R].tolist(); F += [(i, i + 2, i + 1), (i, i + 3, i + 2)]
    V = np.array(V); F = np.array(F); f = V[F]; bad = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])[:, 1] < 0; F[bad] = F[bad][:, ::-1]; u = V / np.hypot(V[:, 0], V[:, 2])[:, None]
    return raw('Lettering', 'tire', V, F, N=np.c_[u[:, 0] * .25, np.ones(len(V)), u[:, 2] * .25], mirror=False, tint=tint, flat=False)


def lathe(prof, segs, name, mat, c=(0, 0, 0), a0=0., a1=2 * np.pi, smooth=40, tint=None, chart=None, mirror=False, flip=False):
    """Turned shape round the Y axis: prof = [(radius, along y)], walked so that the solid is on its left. Corners sharper
    than `smooth` get two normals."""
    P = np.asarray(prof, float); runs = [[0]]
    for i in range(1, len(P) - 1):
        sharp = np.degrees(np.arccos(np.clip(unit(P[i] - P[i - 1]) @ unit(P[i + 1] - P[i]), -1, 1))) > smooth; runs[-1].append(i)
        if sharp: runs.append([i])
    runs[-1].append(len(P) - 1); t = np.linspace(a0, a1, segs + 1); rm = P[:, 0].max(); V, N, U, F = [], [], [], []; n0 = 0; v0 = 0.
    for ix in runs:
        q = P[ix]; d = unit(np.gradient(q, axis=0)); nn = np.c_[d[:, 1], -d[:, 0]]; a, b = len(q), len(t); ring = lambda r, y: np.stack([r[:, None] * np.cos(t), np.repeat(y[:, None], b, 1), r[:, None] * np.sin(t)], -1).reshape(-1, 3)
        V.append(ring(q[:, 0], q[:, 1])); N.append(ring(nn[:, 0], nn[:, 1])); s = v0 + arcs(q); v0 = s[-1]; U.append(np.stack([np.repeat((t * rm)[None], a, 0), np.repeat(s[:, None], b, 1)], -1).reshape(-1, 2))
        for i in range(a - 1):
            for j in range(b - 1): k = n0 + i * b + j; F += [(k, k + 1, k + b + 1), (k, k + b + 1, k + b)]
        n0 += a * b
    V, N, U, F = np.concatenate(V), np.concatenate(N), np.concatenate(U), np.array(F); f = V[F]; fn = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); ok = np.linalg.norm(fn, axis=1) > 1e-10; F, fn = F[ok], fn[ok]
    bad = (fn * N[F].mean(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]
    if flip: F = F[:, ::-1]; N = -N
    return tidy(dict(name=name, mat=mat, V=V + np.asarray(c, float), N=N, F=F, UV=U, chart=chart or name, tint=tint, occ=np.ones(len(V)), mark=0, mirror=mirror, alpha=1.))


# ── Joining ──────────────────────────────────────────────────────────────────

def mirrored(p):
    q = dict(p); q['V'] = p['V'] * [1, -1, 1]; q['N'] = p['N'] * [1, -1, 1]; q['F'] = p['F'][:, ::-1]; q['side'] = -1
    if p['mark'] == DOOR_L: q['mark'] = DOOR_R
    return q


def both(parts):
    """Left parts plus their mirror images. The two share a chart; a part that meets the car's middle is welded there."""
    out = []
    for p in parts:
        if not p['mirror']: out.append(p); continue
        q = mirrored(p)
        if not p.get('centre'): out += [p, q]; continue
        n = len(p['V']); mid = np.abs(p['V'][:, 1]) < 1e-6; m = np.arange(n) + n; m[mid] = np.where(mid)[0]; r = dict(p, mirror=False, F=np.r_[p['F'], m[q['F']]])
        for k in PER_POINT: r[k] = np.concatenate([p[k], q[k]])
        if p.get('tint') is not None and np.ndim(p['tint']) == 2: r['tint'] = np.r_[p['tint'], p['tint']]
        out.append(tidy(r))
    return out


def count(parts): return sum(len(p['F']) for p in parts), sum(len(p['V']) for p in parts)


def longest(p): f = p['V'][p['F']]; return max(np.linalg.norm(f[:, i] - f[:, (i + 1) % 3], axis=1).max() for i in range(3))


# ── Occlusion at the points (the phone level has no pictures, so it carries its shade in its colours) ──

def shade_points(parts, others=(), reach=.5, floor=.12, ground=True):
    """Multiplies each part's occ by how open its points are, as tools/blender/cars.py bake() does."""
    from numba import njit, prange
    d = [(0., 0., 1.)] + [(np.cos(np.radians(e)) * np.cos(2 * np.pi * (i + .5 * k) / 8), np.cos(np.radians(e)) * np.sin(2 * np.pi * (i + .5 * k) / 8), np.sin(np.radians(e))) for k, e in enumerate((12, 35, 60)) for i in range(8)]; D = np.array(d)
    solid = [p for p in list(parts) + list(others) if p['mat'] != 'glass']; T = np.concatenate([p['V'][p['F']] for p in solid])
    if ground: T = np.r_[T, [[(-30, -30, 0), (30, -30, 0), (30, 30, 0)], [(-30, -30, 0), (30, 30, 0), (-30, 30, 0)]]]

    @njit(parallel=True, fastmath=True)
    def run(O, N, T, D, reach):
        out = np.zeros(len(O)); A = T[:, 0]; E1 = T[:, 1] - A; E2 = T[:, 2] - A
        for i in prange(len(O)):
            n = N[i]; a = np.array([1., 0., 0.]) if abs(n[0]) < .8 else np.array([0., 1., 0.]); t = np.cross(n, a); t /= np.sqrt((t * t).sum()); b = np.cross(n, t); occ = 0.
            for k in range(len(D)):
                d = t * D[k, 0] + b * D[k, 1] + n * D[k, 2]; best = reach
                for j in range(len(A)):
                    px = d[1] * E2[j, 2] - d[2] * E2[j, 1]; py = d[2] * E2[j, 0] - d[0] * E2[j, 2]; pz = d[0] * E2[j, 1] - d[1] * E2[j, 0]; det = E1[j, 0] * px + E1[j, 1] * py + E1[j, 2] * pz
                    if abs(det) < 1e-12: continue
                    s0 = O[i, 0] - A[j, 0]; s1 = O[i, 1] - A[j, 1]; s2 = O[i, 2] - A[j, 2]; u = (s0 * px + s1 * py + s2 * pz) / det
                    if u < 0 or u > 1: continue
                    q0 = s1 * E1[j, 2] - s2 * E1[j, 1]; q1 = s2 * E1[j, 0] - s0 * E1[j, 2]; q2 = s0 * E1[j, 1] - s1 * E1[j, 0]; v = (d[0] * q0 + d[1] * q1 + d[2] * q2) / det
                    if v < 0 or u + v > 1: continue
                    h = (E2[j, 0] * q0 + E2[j, 1] * q1 + E2[j, 2] * q2) / det
                    if .001 < h < best: best = h
                occ += 1 - best / reach
            out[i] = occ / len(D)
        return out
    for p in parts:
        if p['mat'] == 'glass': continue
        o = run(p['V'] + p['N'] * .016, p['N'], T, D, reach); ao = floor + (1 - floor) * np.maximum(0, 1 - o * 1.25) ** 1.2; p['occ'] = p['occ'] * (.3 + .7 * ao if p['mat'] == 'paint' else ao)
    return parts


def tuck(top, parts, d=.004, reach=.04):
    """Far level: moves the points of `parts` that lie under the sheet `top`, or stick up through it, to d below it. Where two
    sheets overlap with few corners each, their straight edges run now above, now under one another, and the lower one shows
    in a row of dashes along the edge of the upper one. Points on the car's middle line stay on it."""
    T = top['V'][top['F']]; A, e1, e2 = T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; n = unit(np.cross(e1, e2)); n[(n * top['N'][top['F']].sum(1)).sum(1) < 0] *= -1; de = (np.cross(e1, e2) * n).sum(1)
    for p in parts:
        V = p['V'] = p['V'].copy()
        for i, q in enumerate(V.copy()):
            s = q - A; h = (s * n).sum(1); u, v = (np.cross(s, e2) * n).sum(1) / de, (np.cross(e1, s) * n).sum(1) / de; k = np.nonzero((u > -1e-6) & (v > -1e-6) & (u + v < 1 + 1e-6) & (np.abs(h) < reach))[0]
            if len(k): k = k[np.abs(h[k]).argmin()]; V[i] = q - n[k] * max(h[k] + d, 0) * [1, abs(q[1]) > 1e-5, 1]


def moved(p, f):
    """a copy of a part with its points sent through a rigid move (R, t)"""
    R, t = f; q = dict(p); q['V'] = p['V'] @ np.asarray(R).T + t; q['N'] = p['N'] @ np.asarray(R).T; return q
