# The RAV4 at game size: which recorded parts go into which level, how finely, in which game material and colour.
# See cars/RECIPE.md for the order of work, and bolt.py for the worked example this follows. level(0) near, level(1) street,
# wheel(0..2), far() the phone level.
import os, sys
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, box
from scipy.spatial import cKDTree
from shapely.ops import unary_union
from kit import *
from record import quicken

BENDS = ('Hood', 'Door_Front', 'Door_Rear', 'Wing')        # a crash bends these: no edge over 4 in (10 cm)
DESIGN = os.environ.get('REALCARS_DESIGN', 'C:/Users/User/Claude Work/new-model-dec21/design/portcalamity/cars')
BUILD = 'rav4/frozen/build'
sys.path.insert(0, os.path.join(DESIGN, 'rav4/frozen/fit'))      # the recorded surfaces refer to the fit scripts by name
KEEP = 'LOW CANT ROOF HOOD WS HG L s_of g ANG CV CRE K B0 TAIL Off sstep sdf dline offs sm hit resample rounded LUG FH DROP WIN POCK SEAMZ'.split()

BLEND = 'rav4/frozen/rav4_v06_final.blend'      # inside the design folder, see realcars.py
BACK, TRACK, RADIUS, TIRE, RIM = 1.345, 1.60, .362, .225, .226        # front axle to the middle, between the wheels, tire radius and width, where the tire meets the rim
LIFT = .009        # the big car stands on tires pressed flat (hubs at .353); the game's stand on round ones, so its body goes up by this after the bake

# ── what the bake needs to know (realcars.py) ──
CLEAR = {'glass', 'glass_dark', 'screen', 'lens', 'redlens', 'smoke', 'foglens', 'barclear', 'amberclear', 'frit', 'heater', 'tarmac', 'backwall', 'tyre'}      # see-through or not the car's
SKIP = r'.*_(FL|FR|RL|RR)(\.\d+)?$|(Wheel_(F|RR|RL)|C_|Tarmac|Backwall|Badge_Front|Badge_Rear|Wheel_Badge|Heater|Frit|Name_XLE|Name_AWD).*'        # objects the bake does not load
SHUT = ('Wing', 'Door_Front', 'Door_Rear', 'Quarter', 'Nose', 'Bumper_Rear', 'Tailgate', 'Clad_Door_F', 'Clad_Door_R')        # their dark flanges are objects of their own
TWIN = {'Frame_F': ('Pillar_F0', 'Pillar_F1', 'Pillar_F2', 'Seal_Front'), 'Frame_R': ('Pillar_R0', 'Pillar_R1', 'Pillar_R2', 'Seal_Rear', 'Seal_Rear_Fixed'), 'Frame_Q': ('Pillar_Q0', 'Seal_Quarter'),
        'Headlamp_Mask': ('HL_Border', 'HL_Brow', 'HL_Shell_Wall'), 'HL_DRL': ('HL_DRL_Top', 'HL_DRL_Elbow', 'HL_DRL_Elbow_Low', 'HL_DRL_Foot', 'HL_DRL_Foot2'), 'HL_Ribs': ('HL_Ribs_Up', 'HL_Ribs_Low'), 'HL_Amber': ('HL_Amber_Refl',),
        'HL_Face1': ('HL_Cell1',), 'HL_Face2': ('HL_Cell2',), 'HL_Face3': ('HL_Cell3',), 'HL_Face4': ('HL_Turn', 'HL_Turn_Bulb'), 'Fog_Face': ('Fog_Louvre', 'Fog_Tunnel', 'Fog_Refl'),
        'TB_Bar': ('Tail_Bar_B', 'Tail_Rim_B'), 'TB_Band': ('Tail_Band_B',), 'TB_Side': ('Tail_Side',), 'TB_Foot': ('Tail_Foot', 'Tail_Back_B_Floor'), 'TB_Black': ('Tail_B_Black',), 'TB_Turn': ('Tail_Turn_Wall', 'Tail_Turn_Floor', 'Tail_Turn_Bulb', 'Tail_Rib0', 'Tail_Rib1', 'Tail_Rib2', 'Tail_Rib3', 'Tail_Turn_Line0', 'Tail_Turn_Line1', 'Tail_Turn_Line2', 'Tail_Turn_Line3'),
        'TB_Rim': ('Tail_Rim_B', 'Tail_Back_B_Floor'), 'TB_Sliver': ('Tail_Sliver',), 'TH_Bar': ('Tail_Bar_H',), 'TH_Band': ('Tail_Band_H',), 'TH_Rev': ('Tail_Rev_Wall', 'Tail_Rev_Floor', 'Tail_Rev2_Wall', 'Tail_Rev2_Floor', 'Tail_Rev_Base'), 'TH_Clear': ('Tail_Rev_Base', 'Tail_Blade0', 'Tail_Blade1', 'Tail_Blade2'), 'TH_Rim': ('Tail_Rim_H', 'Tail_Back_H_Floor'),
        'TB_Wall': ('Tail_Wall_B',), 'TH_Wall': ('Tail_Wall_H',), 'Grille': ('Grille_Row1', 'Grille_Row2', 'Grille_Row3', 'Grille_Row4', 'Grille_Band1', 'Grille_Band2', 'Grille_Band3'),
        'Shell': (), 'Frame_Inner': (), 'Tail_Back': (), 'Joint_Back_0': (), 'Joint_Back_1': (), 'Floor': (), 'Nose_Mark': (), 'Rear_Mark': (), 'Lamp_Back': (), 'Rail_Inner': ('Side_Lining',), 'Seat_Belt': ('Belt_Front',), 'Headrest_C': ('Rear_Headrest.001',),
        'Spoke_Side.2': ('Spoke_Side.001',)}

# Soft and coarse parts lie further from the big car's than the skin does: how far out the bake starts and how deep it looks, in m.
REACH = [(('Seat_Base', 'Seat_Back', 'Headrest', 'Rear_Base', 'Rear_Back', 'Rear_Headrest', 'Console', 'Room_Mirror'), .040, .100), (('HL_Face', 'Fog_Face'), .012, .075)]
# Not baked at all: one flat shade (the big car has nothing there that a small sheet could follow).
PLAIN = {'Headlining': .62, 'Rail_Inner': .60, 'Seat_Belt': .55, 'Carpet': .35, 'Floor': .5, 'Shell': .5, 'Frame_Inner': .62, 'Tail_Back': .5, 'Lamp_Back': .5, 'Joint_Back_0': .5, 'Joint_Back_1': .5, 'Wheel_Wall': .5, 'Tail_Trim_Corner': .5, 'Tail_Tip': .8}
# Where the driver's hips are, in the game's frame (across, up, forward from the middle of the wheels). The game reads across and
# forward; the height is CUSHION in src/ent/vehicleSpecs.ts. The front seats go back a little behind them after the bake.
DRIVER = (.37, .57, .02)


class Raised(dict):
    """SHIFT for every part: up by LIFT, and what the part has of its own."""
    def __contains__(self, k): return True

    def __getitem__(self, k): return np.add(self.get(k, (0, 0, 0)), (0, 0, LIFT))


SHIFT = Raised({k: (-.07, 0, 0) for k in ('Seat_Base', 'Seat_Back', 'Headrest', 'Seat_Belt')})
# Parts (names begin with) that stay free of snow: the lamps, and the grille with the dark behind it. Without it a snowed-in car has no face.
SNOWFREE = ('Headlamp', 'HL_', 'TB_', 'TH_', 'CHMSL', 'Reflector', 'Fog_', 'Grille', 'Intake_', 'Nose_Slot',
            'Dash_', 'Carpet', 'Load_Cover', 'Seat_', 'Headrest', 'Rear_B', 'Rear_Headrest', 'Console', 'Trim_', 'Tail_Trim', 'Wheel_Rim', 'Wheel_Pad', 'Spoke_', 'Screen_Body', 'Cluster', 'Room_Mirror')        # and nothing inside: through the windscreen the dash and the seats lay white
# Parts without the big car's bumps: two pixels wide in the picture, they would only glitter, and light snow lay on them as white specks.
SMOOTH = ('Intake_Slat', 'Intake_Post', 'Grille_Back', 'Grille_Row')


def source(p):
    """names of the detailed car's objects this small part stands for"""
    n = p['name']
    if n in TWIN: return TWIN[n]
    if n.startswith('Trim_'): return ('Door_Trim_' + n[5:8],)
    return (n, n + '_Shut') if n in SHUT else (n,)


def weight(c):
    """how sharp each panel is on the picture sheet, 1 = as the painted skin"""
    if c.startswith(('Name_', 'Plate_No')): return .8
    if c.startswith(('HL_', 'Headlamp', 'TB_', 'TH_', 'Fog_Face', 'Nose_Mark', 'Rear_Mark')): return 1.8
    if c.startswith(('Grille_Row', 'Grille')) and not c.startswith(('Grille_Back', 'Grille_Surround')): return 1.6
    if c.startswith(('Glass', 'Windscreen')): return .06
    if c.startswith(('Shell', 'Floor', 'Frame_Inner', 'Tail_Back', 'Joint_Back', 'Lamp_Back', 'Rail_Inner', 'Grille_Back', 'Intake_Back', 'Carpet', 'Headlining', 'Sill_Under', 'Rear_Under', 'Arch_Liner')): return .13
    if c.startswith(('Seat', 'Rear_B', 'Rear_H', 'Head', 'Dash', 'Trim', 'Wheel_', 'Tail_Trim', 'Console', 'Room', 'Screen', 'Cluster', 'Wiper', 'RWiper', 'Intake', 'Load', 'Spoke', 'Column')): return .5
    if c.startswith(('Frame', 'Chrome', 'Window_M', 'Roof_Rail', 'Scuttle')): return .75
    return 1.


# Colours are linear albedo. Paint takes its colour from the game.
CLAD, PLASTIC, GLOSS, DULL, DARK, CHROME, RUBBER = .030, .020, .010, .012, .003, .85, .012
LIGHT = (.30, .29, .27); SEAT = (.052, .052, .055); GRAYLAMP = (.105, .11, .12); BRIGHT = (.84, .86, .89)
AMBER = (1., .36, .03); RED = (.40, .010, .008); REDHOT = (.80, .022, .016); REDDARK = (.085, .003, .003)


def facing(V, F, N):
    """the triangles, each turned to the side its points' normals look to"""
    F = np.array(F); f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * N[F].sum(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]; return F


def rims(parts):
    """the closed edges of several parts taken together: lists of (part, point), so that something can be hung on them"""
    P, own, at_ = {}, [], {}
    for i, p in enumerate(parts):
        for j, v in enumerate(p['V']): at_[(i, j)] = P.setdefault(tuple(np.round(v, 5)), len(P)); own.append((i, j))
    first = {}
    for k, v in at_.items(): first.setdefault(v, k)
    E = {}
    for i, p in enumerate(parts):
        for f in p['F']:
            q = [at_[(i, int(a))] for a in f]
            for a, b in zip(q, q[1:] + q[:1]): E[(a, b)] = 1
    nx = {a: b for a, b in E if (b, a) not in E}; out = []
    while nx:
        a = next(iter(nx)); r = [a]; b = nx.pop(a)
        while b != a and b in nx: r.append(b); b = nx.pop(b)
        out.append([first[k] for k in r])
    return sorted(out, key=lambda r: -len(r))


def skirt(parts, depth, name, mat, tint, lean=.75, back=None):
    """a wall hung on the outer edge of a sheet, down into the body: no gap at its rim from any side. back: the surface to go down to"""
    r = rims(parts)[0]; V = np.array([parts[i]['V'][j] for i, j in r]); N = np.array([parts[i]['N'][j] for i, j in r]); n = len(r); e = unit(np.roll(V, -1, 0) - np.roll(V, 1, 0)); o = unit(np.cross(e, N)); low = V - N * depth if back is None else back(V)
    s = arcs(close(V)); X = np.r_[V, V[:1], low, low[:1]]; nn = unit(N * (1 - lean) + o * lean); NN = np.r_[nn, nn[:1], o, o[:1]]; i = np.arange(n); F = np.r_[np.c_[i, i + 1, i + n + 2], np.c_[i, i + n + 2, i + n + 1]]
    return raw(name, mat, X, facing(X, F, NN), N=NN, UV=np.r_[np.c_[s, 0 * s], np.c_[s, 0 * s + max(depth, .012)]], tint=tint, flat=False)


def regroup(p, label):
    """hard edges: every triangle belongs to a group (label), points are shared inside a group only, and take its mean normal"""
    V, F = p['V'], p['F']; f = V[F]; fn = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); new = {}; P = []; G = np.zeros_like(F)
    for i, t in enumerate(F):
        for k, v in enumerate(t):
            q = (int(v), int(label[i]))
            if q not in new: new[q] = len(P); P.append(int(v))
            G[i, k] = new[q]
    N = np.zeros((len(P), 3)); [np.add.at(N, G[:, k], fn) for k in range(3)]; return dict(p, V=V[P], N=unit(N), F=G, UV=p['UV'][P], occ=p['occ'][P])


# ── Folds. This car's nose, bumpers, tailgate and sills are flat fields that meet in sharp folds. Rows of points beside a fold are not
# enough: triangles that run across it bend the light in zigzags. So here a fold is a row of edges, and every field keeps its own normals
# right up to it. The baked picture then rounds the fold as the big car does.

def foot(S, X, q=None, n=6):
    """where on a surface the points X stand (their feet along its normal); S.inv alone looks along one axis, which is off for sunken parts"""
    X = np.asarray(X, float); q = np.asarray(S.inv(X), float) if q is None else q
    for _ in range(n):
        J = np.stack(S.jac(q[:, 0], q[:, 1]), -1); d = X - S.ev(q[:, 0], q[:, 1]); q = q + np.clip(np.linalg.solve(np.einsum('nki,nkj->nij', J, J), np.einsum('nki,nk->ni', J, d)[..., None])[..., 0], -.02, .02)
    return q


def knots(S, M, folds, tol, emax, snap=.007):
    """the folds, thinned: lists of points. Where one fold ends on another, both have the same point there."""
    L = [dense(np.asarray(l, float) * M, .004) for l in folds]; ends = []
    for l in L:
        for e in (0, -1):
            k = next((x for x in ends if np.linalg.norm(x - l[e]) < snap), None)
            if k is None: ends.append(l[e].copy())
            else: l[e] = k
    out = []
    for l in L:
        X = S.ev(*(l / M).T); keep = {0, len(l) - 1}
        for x in ends:
            d = np.linalg.norm(l - x, axis=1); i = int(d.argmin())
            if d[i] < snap and all(abs(i - k) > 2 for k in keep): l[i] = x; keep.add(i)
        a = unit(np.gradient(l, axis=0)); turn = [i for i in range(4, len(l) - 4) if a[i - 3] @ a[i + 3] < .92]
        for i in turn:
            if all(abs(i - k) > 6 for k in keep): keep.add(i)
        keep = sorted(keep); ix = []
        for i, j in zip(keep, keep[1:]): ix += [i + t for t in (simplify(np.r_[X[i:j + 1], X[i:j + 1][::-1][1:-1]], [0, j - i], tol, emax) if j - i > 1 else [0, 1]) if t <= j - i]
        out.append(l[sorted(set(ix))])
    return out


class Outline(Exception): pass


def spread(P, nb, EV, M, region, edge=.1006, want=.0945):
    """points spread evenly over a panel whose outline (the first nb of P) and folds (the rest of P) stand fixed: springs between them, then
    one point after another is taken out as long as no edge gets longer than `edge`. Crash damage needs short edges in doors, hood and
    wings, and this gets by with a quarter fewer triangles than a plain grid."""
    from scipy.interpolate import RegularGridInterpolator
    from scipy.spatial import Delaunay
    x0, y0, x1, y1 = region.bounds; ax, ay = np.linspace(x0 - .01, x1 + .01, 70), np.linspace(y0 - .01, y1 + .01, 70); X, Y = np.meshgrid(ax, ay, indexing='ij'); at_ = RegularGridInterpolator((ax, ay), EV(np.c_[X.ravel(), Y.ravel()] / M).reshape(70, 70, 3), bounds_error=False, fill_value=None)
    n = len(P); shapely.prepare(region); inside = lambda q: shapely.contains_xy(region, q[:, 0], q[:, 1]); fence = cKDTree(P)

    def net(Q):
        T = Delaunay(Q).simplices; T = T[inside(Q[T].mean(1))]; e = np.unique(np.sort(np.r_[T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]], 1), axis=0); X = at_(Q); l = np.linalg.norm(X[e[:, 0]] - X[e[:, 1]], axis=1); free = (e[:, 1] >= n); return e, l, free

    def relax(Q, steps, w=want):
        for _ in range(steps):
            e, l, free = net(Q); d = Q[e[:, 1]] - Q[e[:, 0]]; f = d * np.where(l > edge * .97, .30, .16)[:, None] * ((l - w) / l)[:, None]; m = np.zeros_like(Q); np.add.at(m, e[:, 0], f); np.add.at(m, e[:, 1], -f); m[:n] = 0; new = Q + np.clip(m, -.012, .012); ok = inside(new); ok[:n] = False; Q = np.where(ok[:, None], new, Q)
        return Q

    def worst(Q): e, l, free = net(Q); return l[free].max() if free.any() else 9.
    G = np.array([(x, y) for j, y in enumerate(np.arange(y0 + .03, y1, want * .866)) for x in np.arange(x0 + want * (.2 if j % 2 else .7), x1, want)]); G = G[inside(G)]; G = G[fence.query(G)[0] > .040]; Q = relax(np.r_[P, G], 60)
    for _ in range(30):
        e, l, free = net(Q); l = np.where(free, l, 0)
        if l.max() <= edge: break
        i = int(l.argmax()); Q = relax(np.r_[Q, [Q[e[i]].mean(0)]], 14)
    best = Q; bad = set()
    for _ in range(260):
        e, l, free = net(best); s = np.zeros(len(best)); c = np.zeros(len(best)); [(np.add.at(s, e[:, k], l), np.add.at(c, e[:, k], 1)) for k in (0, 1)]; s = s / np.maximum(c, 1); s[:n] = 9; key = [tuple(np.round(q, 2)) for q in best]; o = [i for i in np.argsort(s) if i >= n and key[i] not in bad][:1]
        if not o or len(bad) > 60: break
        Q = relax(np.delete(best, o[0], 0), 24)
        if worst(Q) <= edge: best = Q
        else: bad.add(key[o[0]])
    return best[n:]


def folded(sp, folds=(), soft_=(), look_in=.012, tolf=.002, emaxf=.16, calmer=1, even=False, **k):
    """panel() with folds (sharp) and soft_ (the same rows of edges, but one normal for both sides)"""
    import kit
    S = sp['S']; bump = sp.get('bump') if not k.get('calm') else None; poly = sp['poly'] if k.get('poly') is None else k['poly']; holes = sp.get('holes', []) if k.get('holes') is None else k['holes']; pg = biggest(Polygon(poly).buffer(0))
    for H in holes: pg = biggest(pg.difference(Polygon(H).buffer(0)))
    c = np.array(pg.representative_point().coords[0]); a, b = S.jac(c[:1], c[1:]); M = np.array([np.linalg.norm(a), np.linalg.norm(b)]); K = knots(S, M, list(folds) + list(soft_), tolf, emaxf); ns = len(folds)
    pm = shapely.affinity.scale(pg, M[0], M[1], origin=(0, 0)); fence = pm.exterior.union(shapely.MultiLineString([i for i in pm.interiors])) if pm.interiors else pm.exterior; shapely.prepare(pm)
    clear = .009; use = [np.array([q for q in l if pm.contains(shapely.Point(q)) and fence.distance(shapely.Point(q)) > clear]).reshape(-1, 2) for l in K]; allk = np.unique(np.round(np.concatenate(use), 7), axis=0) if use else np.zeros((0, 2)); real, real_c, real_s = kit.cdt, kit.corners, kit.simplify; pairs = []

    def corn(ring, metric, deg=28, span=.012):        # every fold that runs out to the edge gets a point there
        out = real_c(ring, metric, deg, span); R = ring * metric
        for l in K:
            for end in (l[0], l[-1]):
                d = np.linalg.norm(R - end, axis=1); i = int(d.argmin())
                if d[i] < .024 and all(min(abs(i - j), len(R) - abs(i - j)) > 1 for j in out): out.append(i)
        return out

    def few(X, keep, *a):        # across the middle of the car the folds' own points are enough: steps of a few mm beside them would be there and nowhere else
        ix = real_s(X, keep, *a); return [i for i in ix if i in keep or abs(X[i, 1]) > 6e-3 or min(np.linalg.norm(X[i] - X[k]) for k in keep) > .035]

    def split(P, x, y):          # the points that lie on the way from x to y
        d = P[y] - P[x]; l = np.linalg.norm(d) + 1e-12; t = (P - P[x]) @ d / l; h = np.abs((P - P[x]) @ np.array([-d[1], d[0]])) / l; on = np.nonzero((t > 1e-5) & (t < l - 1e-5) & (h < 1e-4))[0]; return [x, *on[np.argsort(t[on])].tolist(), y]

    def cut(P, E):
        P = np.asarray(P); tr = cKDTree(P); nb = len({i for e in E for i in e}); more = []; pairs.clear()
        for f, (l, u) in enumerate(zip(K, use)):
            i_ = [int(tr.query(q)[1]) for q in u if tr.query(q)[0] < 1e-5]
            for e, end in ((0, l[0]), (-1, l[-1])):        # the way out to the edge
                if fence.distance(shapely.Point(end)) < .03 and nb and i_:
                    d = np.linalg.norm(P[:nb] - end, axis=1); j = int(d.argmin())
                    if d[j] < .030 and j not in i_: i_ = [j] + i_ if e == 0 else i_ + [j]
            for x, y in [(a, b) for x, y in zip(i_, i_[1:]) if x != y for w in [split(P, x, y)] for a, b in zip(w, w[1:])]:
                if x != y: more.append((x, y)); pairs.append((tuple(P[x]), tuple(P[y]), f))
        if even is True: raise Outline(P[:nb].copy())
        return real(P, list(E) + more)
    tight = bool(even); kit.cdt, kit.corners, kit.simplify = cut, corn, few; also = np.asarray(k.pop('pts', np.zeros((0, 2)))).reshape(-1, 2)
    if even:
        try: kit.panel(sp, pts=np.r_[allk / M, also], **k)
        except Outline as o: ring = o.args[0]
        finally: kit.cdt, kit.corners, kit.simplify = real, real_c, real_s
        e0 = evaluator(sp, k.get('off'))[0]; also = np.r_[also, spread(np.r_[ring, allk], len(ring), e0, M, pm) / M]; even = None; k['h'] = 99.; kit.cdt, kit.corners, kit.simplify = cut, corn, few
    try:
        for _ in range(4):
            p = kit.panel(sp, pts=np.r_[allk / M, also], **k); e = np.sort(np.r_[p['F'][:, [0, 1]], p['F'][:, [1, 2]], p['F'][:, [2, 0]]], 1); e, twice = np.unique(e, axis=0, return_counts=True)
            d = np.linalg.norm(p['V'][e[:, 0]] - p['V'][e[:, 1]], axis=1); long_ = [i for i in np.argsort(-d) if d[i] > .1012 and twice[i] == 2]
            if not tight or not long_: break
            also = np.r_[also, [p['UV'][e[long_[0]]].mean(0) / M]]          # between two points of folds the springs cannot help: one more in the middle
    finally: kit.cdt, kit.corners, kit.simplify = real, real_c, real_s
    EV, NM, _s = evaluator(dict(sp, bump=bump), k.get('off')); top = np.linalg.norm(evaluator(sp, k.get('off'))[0](p['UV'] / M) - p['V'], axis=1) < 2e-3
    p = fields(p, M, NM, [(x, y) for x, y, f in pairs if f < ns], top, look_in, sg=-1 if k.get('flip') else 1); p = calmed(p, calmer) if calmer else p
    if k.get('open_') or sp.get('open_'): c = np.abs(p['V'][:, 1]) < 3e-4; p['N'][c, 1] = 0; p['N'] = unit(p['N'])       # both halves alike in the middle
    return p


def fields(p, M, NM, sharp, top=None, look_in=.012, sg=1, edges=True):
    """every field between the folds (sharp: pairs of points in the flat measure) gets points and normals of its own; edges: the points of
    the outline take the normal a little inside it, so that a rolled lip does not smear over the whole field"""
    V, F, UV = p['V'], p['F'], p['UV']; top = np.ones(len(V), bool) if top is None else top; own = {}
    for i in np.nonzero(top)[0]: own.setdefault(tuple(np.round(UV[i], 5)), int(i))
    cut = {frozenset((own.get(tuple(np.round(x, 5)), -1), own.get(tuple(np.round(y, 5)), -1))) for x, y in sharp}; cut = {c for c in cut if len(c) == 2 and -1 not in c}; at_ = {v for c in cut for v in c}; new = {k: [np.asarray(p[k])] for k in PER_POINT}; F = F.copy(); n = len(V); round_ = {}
    tint2 = p.get('tint') is not None and np.ndim(p['tint']) == 2; T2 = [p['tint']] if tint2 else None
    for i, f in enumerate(F):
        for v in f:
            if v in at_: round_.setdefault(int(v), []).append(i)
    N = p['N'].copy(); flat = top[F].all(1); C = UV[F].mean(1); E = {}
    for f in F[flat]:
        for a, b in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])): E[(int(a), int(b))] = E.get((int(a), int(b)), 0) + 1
    ask, put = [], []

    def seen(uv, d, l, then):        # the mean normal of a field, looked up at three depths inside it; all of them at once in the end
        ask.extend(uv + d * min(x, l * .55) for x in (look_in * .7, look_in, look_in * 1.5)); put.append(then)

    def into(v, fs):        # from a point into its field, and how far that goes; on the middle line of the car straight along it, as the other half would have it
        w = np.array([C[i] - UV[v] for i in fs]); mid = abs(V[v][1]) < 3e-4
        if mid: w = w * [0, 1]
        return unit(unit(w + 1e-12).mean(0)), np.linalg.norm(w, axis=1).max()
    if edges:
        rim = {a for a, b in E if (b, a) not in E} - at_; fan = {}
        for i, f in enumerate(F):
            if flat[i]:
                for v in f:
                    if v in rim: fan.setdefault(int(v), []).append(i)
        for v, fs in fan.items():
            seen(UV[v], *into(v, fs), (v, True))
    new['N'][0] = N
    F0 = p['F']; foot_of = lambda v, a: not top[a] and np.linalg.norm(UV[a] - UV[v]) < .004       # the folded rim below the point itself: where a fold runs over the edge, the rim breaks too
    for v, fs in round_.items():
        left = set(fs); groups = []
        while left:
            g = {left.pop()}; todo = list(g)
            while todo:
                i = todo.pop()
                for a in map(int, F0[i]):
                    if a == v or frozenset((v, a)) in cut or foot_of(v, a): continue
                    for j in [j for j in left if a in F0[j]]: left.discard(j); g.add(j); todo.append(j)
            groups.append(sorted(g))
        groups.sort(key=lambda g: -len(g)); first = True
        for g in groups:
            fl = [i for i in g if flat[i]]
            if fl: seen(UV[v], *into(v, fl), (v if first else n, False))
            m = N[v]
            if first: first = False; continue
            for k in PER_POINT: new[k].append(np.asarray(p[k])[v][None] if k != 'N' else m[None])
            if tint2: T2.append(p['tint'][v][None])
            for i in g: F[i][p['F'][i] == v] = n
            n += 1
    r = dict(p, F=F, **{k: np.concatenate(new[k]) for k in PER_POINT})
    if ask:
        m = unit(NM(np.array(ask) / M).reshape(-1, 3, 3).sum(1)) * sg
        for (i, mild), w in zip(put, m):
            if not mild or r['N'][i] @ w > .5: r['N'][i] = w
    if tint2: r['tint'] = np.concatenate(T2)
    return r


def calmed(p, k=1, w=.5):
    """normals averaged with their neighbours', k times. Points are split along the folds, so no field takes from another."""
    F = p['F']; N = p['N'].copy(); f = p['V'][F]; n = unit(np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])); ok = (n[:, None] * N[F]).sum(2).min(1) > .5; F = F[ok]        # not over the rim that is folded in
    for _ in range(k):
        S = np.zeros_like(N); C = np.zeros(len(N))
        for a, b in ((0, 1), (1, 2), (2, 0)):
            for x, y in ((a, b), (b, a)): np.add.at(S, F[:, x], N[F[:, y]]); np.add.at(C, F[:, x], 1)
        m = C > 0; N[m] = unit(N[m] * (1 - w) + w * S[m] / C[m][:, None])
    return dict(p, N=N)


BOWLS = ('HL_Face', 'HL_Turn', 'HL_Vane', 'Fog_Face', 'TB_Turn', 'TH_Rev', 'TH_Clear', 'CHMSL', 'Mirror_Lamp')


def touch(ao, D):
    """what the big car draws as a dark line or an opening and the small one has not: the fuel door's joint, and the cells of the street level's grille"""
    from sheet import raster
    from scipy.ndimage import gaussian_filter
    lit = set()
    for p in [p for L in D['levels'] for p in L if not p.get('side') and p['name'].startswith(BOWLS)]:         # the bowls of the lamps are bright inside, under the little light that falls into them
        if p['chart'] not in lit: lit.add(p['chart']); r, c, _u = raster(p, p['UV'][:, 0], len(ao)); ao[r, c] = .55 + .45 * ao[r, c]
    for L in D['levels']:
        for p in L:
            if p.get('side') or 'dark' not in p: continue
            r, c, u = raster(p, p['UV'][:, 0], len(ao)); _r, _c, v = raster(p, p['UV'][:, 1], len(ao)); how, shapes = p['dark'][0], shapely.from_wkb(p['dark'][1]); k = np.array(p['UV'][0]) - p['flat'][0]; q = shapely.points(u - k[0], v - k[1])
            if how == 'line': d = shapely.distance(q, shapes); ao[r, c] *= np.clip((d - .0009) / .0016, .16, 1)
            else: d = np.where(shapely.contains(shapes, q), shapely.distance(q, shapes.boundary), -shapely.distance(q, shapes.boundary)); ao[r, c] = np.minimum(ao[r, c], 1) * np.clip(.5 - d / .003, .06, 1)
    return ao


def marks(L):
    """where the glow of the lamps sits, left side"""
    at_ = lambda *n: np.mean([p['V'].mean(0) for p in L[1] if p['name'] in n and not p.get('side')], 0) + [0, 0, LIFT]; return dict(HEAD=at_('HL_Face2'), TAIL=at_('TB_Bar'))


def run():
    import body, clad
    body.build(); clad.cladding()
    import lamps; lamps.lamps()
    import trim; trim.trim()
    import cabin; cabin.cabin()
    import wheels as W
    W.rim(); W.brakes(False)


def warped(p):
    """The big car's last correction (its all.py, fine()): the nose 8 mm back, the tail 36 mm forward, the flanks 4 mm out. The recorded
    shapes are from before it, the .blend from after it."""
    st = lambda t: (lambda u: u * u * (3 - 2 * u))(np.clip(t, 0, 1)); e = 1e-3
    fx = lambda x: x - .0085 * st((x - .55) / .37) + .0365 * st((-3.08 - x) / .635); fy = lambda y: y + np.sign(y) * .0044 * st((np.abs(y) - .76) / .14)
    V, N = p['V'].copy(), p['N'].copy(); N[:, 0] /= (fx(V[:, 0] + e) - fx(V[:, 0] - e)) / (2 * e); N[:, 1] /= (fy(V[:, 1] + e) - fy(V[:, 1] - e)) / (2 * e); V[:, 0], V[:, 1] = fx(V[:, 0]), fy(V[:, 1]); return dict(p, V=V, N=unit(N))


def unwarped(X):
    """points given where they stand on the finished car, as recorded: before warped()"""
    X = np.asarray(X, float); q = X.copy()
    for _ in range(8): q = q + X - warped(dict(V=q, N=np.tile([0., 0, 1], (len(q), 1))))['V']
    return q


def recipe(sp, g):
    LOW, CANT, TAIL, HG, L, G_ = g['LOW'], g['CANT'], g['TAIL'], g['HG'], g['L'], g['g']; quicken(LOW); s_of = g['s_of']; SEAMZ = g['SEAMZ']

    def halved(s):
        """the left half of a part the big car draws in one piece across the middle; the kit joins the halves again"""
        tail = type(s['S']).__name__ == 'MirL'; q = biggest(Polygon(s['poly'], s['holes']).buffer(0).intersection(box(-9, -9, L, 9) if tail else box(0, -9, 9, 9)))
        return dict(s, poly=np.array(q.exterior.coords)[:-1], holes=[np.array(i.coords)[:-1] for i in q.interiors], mirror=True, open_=(lambda q: q[:, 0] > L - 3e-4) if tail else (lambda q: q[:, 0] < 3e-4),
                    lines=[(l, o) for l, o in s['lines'] if (np.mean(l[:, 0]) < L if tail else np.mean(l[:, 0]) > 0)])
    for k in ['Nose', 'Clad_Front', 'Clad_Rear', 'Tailgate_Trim', 'Nose_Slot'] + [k for k in sp if k.startswith(('Grille_Row', 'Grille_Band'))]: sp[k] = halved(sp[k])
    # The gray cladding stands 14 mm proud of the paint and rises to that in a narrow step. The small car takes the plateau and lets
    # the edge of the panel be the step; the picture brings what is left of it.
    for k in ('Clad_Arch_F0', 'Clad_Arch_R0', 'Clad_Arch_R1'): sp[k]['bump'] = lambda s, z: .0145 + 0 * np.asarray(s, float)
    q_ = G_['cladD']; f_ = sp['Clad_Door_F']['bump']; top_ = lambda s: np.interp(s, q_[:, 0], q_[:, 1]) - .017
    for k in ('Clad_Door_F', 'Clad_Door_R'): sp[k]['bump'] = lambda s, z: f_(s, np.minimum(z, top_(s)))
    PG = lambda k: Polygon(sp[k]['poly']).buffer(0)
    U = lambda b, *ks: unary_union([PG(k).buffer(b) for k in ks]).buffer(-b)

    def ribbon(name, a=1, b=-2, n=60, S=LOW):
        """the outline, on a skin, of a strip the big car has as a grid"""
        G = sp[name]['G']; i = np.linspace(0, len(G) - 1, n).astype(int); f = S.inv if S is TAIL else lambda X: foot(S, X); return Polygon(np.r_[f(G[i, a]), f(G[i, b])[::-1]]).buffer(0)
    ring = lambda name, i=0, S=LOW: Polygon(foot(S, sp[name]['G'][i])).buffer(0)
    outer = lambda q: np.array(biggest(q).exterior.coords)[:-1]

    def on(poly, S=LOW, name='x', open_=None, mirror=True, off=0., bump=None, holes=()):
        return dict(name=name, mat='trim', S=S, poly=outer(poly) if hasattr(poly, 'geom_type') else np.asarray(poly, float), holes=list(holes), off=off, gap=0., mirror=mirror, open_=open_, bump=bump)

    def oval(name, c, rt, up, a, b, off, n, k=.80, faces=True):
        """a plain oval where the maker's badge would sit: chrome rim, silver middle (swap this one function for a real mark)"""
        f = np.cross(rt, up); f = f * np.sign(f[0] * c[0]); t = np.linspace(0, 2 * np.pi, n, endpoint=False); W = lambda q, h: c + np.outer(a * q * np.cos(t), rt) + np.outer(b * q * np.sin(t), up) + f * h
        r0, r1, r2, r3 = W(1.02, -.012), W(.97, off), W(k, off), W(k - .04, off * .5); o = unit(r1 - r1.mean(0)); N = np.repeat(f[None], n, 0); V = np.r_[r0, r1, r2, r3]; Nn = np.r_[o, unit(N + o * .6), unit(N - o * .5), unit(N - o)]; j = np.roll(np.arange(n), -1)
        F = [x for q in range(3) for i in range(n) for x in ((q * n + i, q * n + j[i], (q + 1) * n + j[i]), (q * n + i, (q + 1) * n + j[i], (q + 1) * n + i))]; uv = lambda q: np.c_[a * q * np.cos(t) + a, b * q * np.sin(t) + b]
        m = np.r_[r3, [r3.mean(0)]]; Nm = np.repeat(f[None], n + 1, 0); return [raw(name, 'chrome', V, facing(V, F, Nn), N=Nn, UV=np.r_[uv(1.1), uv(.97), uv(k), uv(k - .04)], mirror=False, tint=CHROME, flat=False), raw(name + '_Face', 'grille', m, facing(m, [(i, j[i], n) for i in range(n)], Nm), N=Nm, UV=np.r_[uv(k - .04), [[a, b]]], mirror=False, tint=.34, flat=False)]
    a_ = np.radians(11); FRONT = dict(c=np.array([.8935, 0, .8565]), rt=np.array([0, 1., 0]), up=np.array([-np.sin(a_), 0, np.cos(a_)]))
    q = LOW.ev(np.array([L, L]), np.array([1.0785, 1.1185])); q[:, 1] = 0; REAR = dict(c=LOW.ev(np.array([L]), np.array([1.0985]))[0] * [1, 0, 1], rt=np.array([0, -1., 0]), up=unit(q[1] - q[0]))

    def left(G):
        """the left half of a ring that runs across the middle, from its top (y = 0) round the left side to its foot (y = 0)"""
        n = G.shape[1]; y = G[0, :, 1]; i = int(np.nonzero((y >= 0) & (np.roll(y, 1) < 0))[0][0]); H = np.roll(G, -i, 1)[:, :int((y >= 0).sum())].copy(); H[:, 0, 1] = H[:, -1, 1] = 0; return H

    def liner(q, nu, nv, tint, k=1.03, hug=.010):     # the big car's, a little larger: with few corners its straight edges would cut inside the flare
        c = np.array([0. if q == 'F' else -2.690, 0, .353]); k = np.array([1., k, k, k - .01, 1., 1.])[None, :, None]

        def xf(G):
            G = np.where([True, False, True], c + (G - c) * k, G); r = np.zeros(G.shape[:2], bool); r[:, 0] = True; G[r] = LOW.ev(*LOW.inv(G[r]).T) - LOW.normal(*LOW.inv(G[r]).T) * hug       # the rim goes out to the back of the skin, this far behind it
            return G
        return grid(sp['Arch_Liner_' + q], nu, nv, mat='trim', tint=tint, out='in:%f,.7,.36' % c[0], xf=xf)

    def floor(far=False):   # narrow beside the wheels: a floor seen from above through a wheel arch would be missing
        r = [(.78, .56), (.44, .74), (.435, .46), (-.435, .46), (-.44, .69), (-2.24, .69), (-2.245, .46), (-3.13, .46), (-3.135, .70), (-3.56, .60)]; r = [(.72, .74), (-.43, .64), (-.47, .83), (-2.24, .83), (-2.28, .56), (-3.50, .67)] if far else r
        z = np.interp([-a[0] for a in r], [-.78, -.4, .436, .439, 2.2, 2.3, 3.16, 3.56], [.285, .264, .284, .292, .328, .30, .345, .385]); z = [.244, .302, .305, .322, .322, .338] if far else z; return grid(np.array([[(x, -y if far else 0., h), (x, y, h)] for (x, y), h in zip(r, z)]), 10, 2, name='Floor', mat='trim', tint=.006, out=(0, 0, 3), mirror=not far)

    def weld(a, b, tell=lambda V: np.abs(V[:, 2] - SEAMZ) < 1.5e-3):
        """two skins that meet in one line without a joint: the same points and normals on both sides of it"""
        i, j = np.nonzero(tell(a['V']))[0], np.nonzero(tell(b['V']))[0]; d = np.linalg.norm(a['V'][i][:, None] - b['V'][j][None], axis=2)
        for x, y in enumerate(j):
            k = i[d[:, x].argmin()]
            if d[:, x].min() < .02: m = (a['V'][k] + b['V'][y]) / 2; n = unit(a['N'][k] + b['N'][y]); a['V'][k] = b['V'][y] = m; a['N'][k] = b['N'][y] = n

    # ── folds: lines on the skin where two flat fields meet (see folded). Numbers in plain brackets are (along the skin, height). ──
    row = lambda *q: np.array(q, float); pl = lambda k, *i: [np.asarray(sp[k]['lines'][j][0]) for j in i]
    NOSE = [row(*pl('Nose', 0)[0][pl('Nose', 0)[0][:, 0] >= 0])] + pl('Nose', 8, 1, 2) + [np.r_[pl('Nose', 3)[0], [(1.139, .8435)]]] + pl('Nose', 5, 7, 6, 9, 10, 12, 13, 14, 15)
    q = pl('Tailgate', 0, 1); GATE = [q[0][q[0][:, 0] > 5.25], q[1], row((5.250, .800), (5.458, 1.050), (L, 1.050)), row((5.310, .800), (5.518, 1.050))]
    q = pl('Bumper_Rear', 0)[0]; q = q[q[:, 1] > .50]; n_ = unit(np.c_[-np.gradient(q[:, 1]), np.gradient(q[:, 0])]); BUMP = [q, q + n_ * .052]
    q = pl('Clad_Front', 2, 6, 7); LIPF = [q[0][(q[0][:, 0] >= 0) & (q[0][:, 1] > .405)], q[1][(q[1][:, 0] >= 0) & (q[1][:, 1] > .405)], row((.492, .382), (1.045, .382)), row((.470, .367), (1.045, .367)), q[2]]
    q = pl('Clad_Rear', 0)[0]; q = np.r_[q[q[:, 0] < L - 1e-3], [(L, .583)]]; q = np.r_[[(q[0, 0], .330)], q]; LIPR = [q]; LIPR_ = [row((4.576, .466), (5.0175, .533), (5.089, .621))]
    SILL = [row((1.93, .346), (2.3, .343), (2.7, .348), (3.2, .358), (3.5, .355), (3.72, .350)), row((2.55, .430), (2.72, .428), (3.0, .445), (3.2, .450), (3.5, .418), (3.72, .392))]

    # ── outlines worked out once ──
    W_ = G_['W']; panes = G_['panes']; tl = lambda P: P[P[:, 0].argsort()]
    frame = {k: Polygon(biggest(unary_union([PG(n).buffer(.004) for n in ns]).buffer(-.003)).exterior) for k, ns in (('F', ('Pillar_F0', 'Pillar_F1', 'Pillar_F2', 'Seal_Front', 'Glass_Front')), ('R', ('Pillar_R0', 'Pillar_R1', 'Pillar_R2', 'Seal_Rear', 'Seal_Rear_Fixed', 'Glass_Rear', 'Glass_Rear_Fixed')), ('Q', ('Pillar_Q0', 'Seal_Quarter', 'Glass_Quarter')))}
    on_low = lambda X: foot(LOW, X)
    drl = unary_union([ribbon(k, 1, -2).buffer(.0014) for k in ('HL_DRL_Top', 'HL_DRL_Elbow', 'HL_DRL_Elbow_Low', 'HL_DRL_Foot')]).buffer(.0015).buffer(-.0024)
    cell = {i: ring(k) for i, k in ((1, 'HL_Cell1'), (2, 'HL_Cell2'), (3, 'HL_Cell3'), (4, 'HL_Turn'))}
    ribs = unary_union([ribbon('HL_Ribs_Up', 1, -2, 4), ribbon('HL_Ribs_Low', 1, -2, 6)]).buffer(.001)
    lens = PG('Headlamp_Lens'); amber = PG('HL_Amber').buffer(.0005)
    well = Polygon(biggest(unary_union([drl.buffer(.004), *[c.buffer(.006) for c in cell.values()], ribs, ribbon('HL_Comb', 1, -2, 30).buffer(.004)]).buffer(.03).buffer(-.0305)).exterior).intersection(lens.buffer(-.0055)).difference(amber.buffer(.004)); well = Polygon(biggest(well.buffer(-.002).buffer(.002)).exterior)
    T_ = lambda k: Polygon(TAIL.inv(sp[k]['S'].ev(*sp[k]['poly'].T))).buffer(0)
    tb = Polygon(TAIL.inv(sp['Tail_Wall_B']['G'][0])).buffer(0); th = Polygon(TAIL.inv(sp['Tail_Wall_H']['G'][0])).buffer(0)

    def tuck(G):
        """the pillar beside the rear glass reaches on under the quarter and under the spoiler: no light through the joints"""
        G = G.copy(); n = unit(np.array([-.6, 1, .3])); G[:, 0] += unit(G[:, 3] - G[:, -4]) * .020 - n * .010; G[0] += unit(G[0] - G[8]) * .018 - n * .014; return G

    def under(p, lo, hi):
        """the outer edge of the rear glass, pressed in under the pillar beside it (hi at the top, lo at the lamps)"""
        V = p['V']; V += (V[:, 1:2] > .55) * np.interp(V[:, 2:], [1.20, 1.46], [lo, hi]) * [.755, -.252, -.605]

    def level(lod):
        near = lod == 0; out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]
        tol, tolf = (.0016, .0024) if near else (.0026, .0034); gapmin = .0044 if near else .0060; one = lambda *o: o if near else (0.,)
        # Hood, doors and front wings: no edge over 4 in (10 cm), so a crash can bend them. The rest may be coarser.
        fine = dict(tol=.0020 if near else .0028, h=.0975, emax=.0982, rings=FOLD, wide=.004, blur=.02, even=True); rest = dict(tol=tol if near else .003, h=.125 if near else .15, emax=.14 if near else .17, rings=FOLD, wide=.004)

        def P(key, mat=None, tint=None, base=rest, **k):
            s = sp[key]; k = dict(base, **k); k.setdefault('gap', max(s['gap'], gapmin) if s['gap'] > .0015 else s['gap']); return add(panel(s, mat=mat, tint=tint, **k))

        def G(key, nu, nv, mat, tint=None, **k): return add(grid(sp[key], nu, nv, mat=mat, tint=tint, **k))
        rows = lambda key, *o, pick_=None: [(np.asarray(l), o) for i, (l, _o) in enumerate(sp[key]['lines']) if pick_ is None or i in pick_]
        # ── painted skin ──
        F_ = lambda key, folds=(), soft_=(), base=rest, **k: add(folded(sp[key], folds, soft_, **{'gap': max(sp[key]['gap'], gapmin) if sp[key]['gap'] > .0015 else sp[key]['gap'], **base, **k}))
        F_('Hood', soft_=pl('Hood', 0), emaxf=.09, base=fine, mark=HOOD)
        F_('Wing', base=fine)
        crease = pl('Door_Front', 0); F_('Door_Front', soft_=crease, emaxf=.09, base=fine, mark=DOOR_L, hrings=FLAT); F_('Door_Rear', base=fine, hrings=FLAT)
        pins = [LOW.inv(CANT.ev(np.full(1, x), np.full(1, np.interp(SEAMZ, *(lambda w: (CANT.ev(np.full(200, x), w)[:, 2], w))(np.linspace(.1, .6, 200))))))[0] for x in np.linspace(-2.70, -3.20, 5)]
        a = P('Quarter', h=.13, tol=.002 if near else .003, blur=.02, rings=FLAT, creases=rows('Quarter', *one(-.014, 0., .014)) + [(np.array([p, p]), ()) for p in pins])
        b = P('Pillar_Rear', h=.15, blur=.02, tol=.002 if near else .003, rings=FLAT, creases=rows('Pillar_Rear', *one(-.014, 0., .014)) + [(CANT.inv(LOW.ev(*np.array([p, p]).T)), ()) for p in pins]); weld(a, b)
        P('Side_Upper', h=.2, emax=.24, blur=.01, tol=.0026 if near else .0036, rings=FLAT); P('Roof', h=.27 if near else .33, emax=.28 if near else .34, tol=.0024 if near else .0034, rings=FLAT)
        sm = dict(tolf=.0024 if near else .004)
        F_('Bumper_Rear', soft_=BUMP, h=.15, emax=.16, blur=.02, emaxf=.15, calmer=2, tol=.002 if near else .003, **sm); F_('Tailgate', GATE, h=.17, emax=.18, blur=.012, emaxf=.22, tol=.002 if near else .003, rings=FLAT, **sm)
        F_('Nose', NOSE, h=.18, emax=.18, blur=.008, tol=.0026 if near else .0036, hrings=((0, 0, 0, 1.), (0, .020, .9, .2)), **sm)
        P('Nose_Lip', h=.25, emax=.25, tol=.003 if near else .004, blur=.02, blurall=True)
        G('Spoiler_Top', 9 if near else 7, 4 if near else 3, 'paint', out='up'); G('Spoiler_Edge', 9 if near else 7, 3 if near else 2, 'paint', out='dir:-1,0.3,0'); G('Spoiler_Under', 7 if near else 5, 3 if near else 2, 'gloss', .012, out='dir:-1,0,-.6')
        G('Hatch_Pillar', 7 if near else 5, 4 if near else 3, 'gloss', GLOSS, out='dir:-.6,1,.2', xf=tuck, iv=[0, 3, 13, 16] if near else [0, 3, 14])
        # ── gray cladding ──
        cl = dict(tint=CLAD, mat='trim', rings=FOLD); fl = dict(cl, rings=((.0, .0, .55, 1.), (0, .034, .95, .35)))
        for k in ('Clad_Arch_F0', 'Clad_Arch_R0', 'Clad_Arch_R1'): P(k, **fl, h=.25, tol=.0036 if near else .0055, emax=.25, off=0., blur=.02, blurall=True)
        ck = dict(cl, h=.26, emax=.22, blur=.012, blurall=True, tol=.0026 if near else .004, tolf=.004, emaxf=.22); F_('Clad_Door_F', soft_=SILL, mark=DOOR_L, **ck); F_('Clad_Door_R', soft_=SILL, **ck)
        F_('Clad_Front', LIPF if near else LIPF[:4], **cl, h=.24, emax=.24, blur=.012, tol=.0032 if near else .0045, emaxf=.24, hrings=FOLD, tolf=.004 if near else .006); F_('Clad_Rear', LIPR, LIPR_, **cl, h=.24, emax=.24, blur=.02, blurall=True, look_in=.018, calmer=2, tol=.0028 if near else .004, emaxf=.22, hrings=FLAT, tolf=.003 if near else .005)
        F_('Tailgate_Trim', **dict(cl, rings=FLAT), h=.24, emax=.24, tol=.0028 if near else .004, blur=.02, look_in=.030, calmer=2); add(panel(sp['Reflector'], mat='trim', tint=RED, tol=.0014 if near else .003, h=.2, rings=FLAT, off=-.001, gap=-.001))
        G('Sill_Under', 5, 2, 'trim', PLASTIC * .6, out='dir:0,.3,-1'); G('Rear_Under', 6 if near else 4, 3 if near else 2, 'trim', PLASTIC * .6, out='dir:-.3,.3,-1')
        # ── windows ──
        fr = dict(mat='gloss', tint=GLOSS, tol=.0032 if near else .0044, h=.34, emax=.4, rings=FLAT, hrings=FOLD, gap=0., hgap=0.)
        for k, s, gl, m in (('F', 'Pillar_F0', ('Front',), DOOR_L), ('R', 'Pillar_R0', ('Rear', 'Rear_Fixed'), 0), ('Q', 'Pillar_Q0', ('Quarter',), 0)):
            q = frame[k]
            hs = [np.array(biggest(panes[w].buffer(-.002)).exterior.coords)[:-1] for w in gl]; add(panel(dict(on(q, sp[s]['S']), holes=hs), name='Frame_' + k, off=-.0010, mark=m, **fr))
        gl = dict(mat='glass', rings=FLAT, h=.34, emax=.4, tol=.003 if near else .004, gap=-.012, off=-.0045); P('Glass_Front', **gl, mark=DOOR_L)
        for k in ('Glass_Rear', 'Glass_Rear_Fixed', 'Glass_Quarter'): a = P(k, **gl); a['alpha'] = 1.5
        P('Windscreen', **dict(gl, off=-.003)); a = P('Glass_Tailgate', **dict(gl, off=-.004)); a['alpha'] = 1.5; under(a, .004, .015); a = P('Sunroof', mat='gloss', tint=.008, h=.3, emax=.35, tol=.003, rings=FLAT, gap=-.004, off=-.003)
        rb = dict(mat='trim', tint=RUBBER, h=.2, tol=tolf, rings=((0, 0, .2, 1.),), emax=.14, off=.0004)
        for k, m in (('Window_Moulding_1', DOOR_L), ('Window_Moulding_2', 0), ('Window_Moulding_3', 0)): P(k, **dict(rb, emax=.2), mark=m)
        ch = dict(mat='chrome', tint=CHROME, h=.2, tol=.0018 if near else .003, rings=((0, 0, .3, 1.),), off=.0022)
        P('Chrome_Strip_1', **ch, mark=DOOR_L); P('Chrome_Strip_2', **ch); P('Chrome_Strip_3', **ch)
        P('Roof_Strip', mat='gloss', tint=GLOSS, h=.3, emax=.35, tol=.003, rings=FLAT, off=-.0015, gap=-.004); P('Pillar_Foot', mat='trim', tint=PLASTIC, h=.2, rings=FLAT, tol=.002)
        # ── face: the rows of the grille stand behind each other, their cells are open ──
        add(grid(left(sp['Grille_Surround']['G']), 3, 20 if near else 14, name='Grille_Surround', mat='trim', tint=.020, out='in:2,0,.75'))
        thin = lambda h: np.array(Polygon(h).buffer(-.0015).buffer(.0015).simplify(.0026).exterior.coords)[:-1]
        for i in range(1, 5):
            s = sp[f'Grille_Row{i}']; hs = [h for h in s['holes'] if np.ptp(h[:, 0]) > .012]
            p = add(panel(dict(s, holes=[]), holes=[thin(h) for h in hs] if near else [], mat='trim', tint=.034, tol=.0022 if near else .0036, h=.4, emax=.45, deg=20, rings=FLAT, hrings=((0, 0, 0., 1.), (0, .006, .9, .12)), gap=0, hgap=0, min_edge=.0025))
            if not near: M = p['M'] = np.array([np.linalg.norm(x[0]) for x in s['S'].jac(np.array([.2]), np.array([np.mean(s['poly'][:, 1])]))]); p['cells'] = unary_union([Polygon(h) for h in hs])
        for i in range(1, 4): P(f'Grille_Band{i}', mat='trim', tint=.016, h=.3, emax=.35, tol=.003, rings=FLAT, gap=-.006)
        G('Grille_Back', 2, 5 if near else 3, 'trim', DARK, sv=slice(39, None), out='dir:1,0,0', mirror=True)
        P('Nose_Slot', mat='trim', tint=.014, h=.2, tol=.003, rings=FLAT, gap=-.008)
        G('Badge_Mount', 4, 11 if near else 9, 'paint', out=(-.4, 0, .85)); add(oval('Nose_Mark', FRONT['c'], FRONT['rt'], FRONT['up'], .0745, .0515, .0055, 16 if near else 12)); add(oval('Rear_Mark', REAR['c'], REAR['rt'], REAR['up'], .0605, .0420, .0062, 14 if near else 10))
        # ── lower intake: bars standing in a tunnel ──
        q = left(sp['Intake_Tunnel']['G']).copy(); q[0] += (q[0] - [q[0, :, 0].mean(), 0, .442]) * [0, .020, .06]; add(grid(q, 3, 18 if near else 12, name='Intake_Tunnel', mat='trim', tint=.012, out='in:2,0,.44'))       # its rim hides behind the edge of the opening
        for k in [k for k in sp if k.startswith('Intake_Post')]: G(k, 2, 3 if near else 3, 'trim', .024, out='dir:1,0,0', iv=(1, 2, 3))
        for k in ('Intake_Slat0', 'Intake_Slat1'): G(k, 6 if near else 4, 3, 'trim', .024, out='dir:1,0,0', iv=(1, 2, 4), su=slice(79, None), mirror=True)
        G('Intake_Back', 2, 4, 'trim', DARK, sv=slice(99, None), out='dir:1,0,0', mirror=True, xf=lambda G: G * [1, 1, 1] + np.where(G[:, :, 2:] < .48, [0, 0, -.07], [0, 0, .03]))
        # ── fog lamp in its pocket ──
        G('Fog_Pocket_Wall', 2, 14 if near else 9, 'trim', PLASTIC, out='in:%f,%f,.62' % tuple(LOW.ev(np.array([.85]), np.array([.62]))[0][:2] + [.3, .1])); fo = sp['Fog_Louvre']
        add(panel(dict(fo, holes=[]), mat='trim', tint=PLASTIC, tol=.004, h=.4, emax=.4, min_edge=.01, rings=FLAT, gap=-.006, name='Fog_Louvre'))
        n = 10 if near else 8; q = sp['Fog_Tunnel']['G']; a = unit(q[2].mean(0) - q[5].mean(0)); G('Fog_Tunnel', 3 if near else 2, n, 'trim', PLASTIC, iu=(0, 2, 4) if near else (2, 4), iv=(np.arange(n) * 96) // n, out='dir:%f,%f,%f' % tuple(a))        # the collar
        r = q[4][(np.arange(n) * 96) // n] + a * .0055; c = r.mean(0); e = unit(np.cross([0, 0, 1.], a)); f = np.cross(a, e); d = np.r_[[c], r]        # the lamp: a round face whose normals are a bowl's
        N = unit(a - .75 * unit(d - c + 1e-9) * (np.arange(n + 1) > 0)[:, None]); k = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]; add(raw('Fog_Face', 'chrome', d, facing(d, k, np.tile(a, (n + 1, 1))), N=N, UV=np.c_[(d - c) @ e, (d - c) @ f], tint=.9, flat=False))
        # ── headlamp: black border, the white frame, a gray plate sunk behind it with three bowls and the turn lamp ──
        lf = dict(tol=.0010 if near else .0018, h=.2, emax=.12, rings=FLAT, min_edge=.0025); eye = 'in:3,2.2,1.0'
        if near:
            hw = np.array(well.exterior.coords)[:-1]; add(panel(sp['Headlamp_Lens'], holes=[hw], mat='gloss', tint=.010, tol=.0020, h=.24, emax=.24, rings=((0, 0, 0., 1.), (0, .016, .9, .3)), hrings=((0, 0, .1, 1.), (0, .021, .9, .3)), off=-.0045, gap=.005, hgap=0, chart='Headlamp', name='Headlamp_Mask', deg=24))
            add(panel(on(drl), mat='lamp_drl', tint=(.90, .92, .95), off=-.0055, name='HL_DRL', **dict(lf, tol=.0018, min_edge=.005, rings=((0, 0, .25, 1.), (0, .013, .95, .55)))))
            rim_ = {i: pick(sp[k]['G'].transpose(1, 0, 2)[:, :1], 9, True) for i, k in ((1, 'HL_Cell1'), (2, 'HL_Cell2'), (3, 'HL_Cell3'), (4, 'HL_Turn'))}
            DEEP = -.0205; at_rim = {i: on_low(sp['HL_Cell%d' % i if i < 4 else 'HL_Turn']['G'][0]) for i in (1, 2, 3, 4)}
            def seat(i):
                def xf(G): G = G.copy(); q = at_rim[i]; G[0] = LOW.ev(*q.T) + LOW.normal(*q.T) * DEEP; return G
                return xf
            plate = well.buffer(.003); add(panel(on(plate, holes=[at_rim[i][rim_[i]] for i in (1, 2, 3, 4)]), mat='gloss', tint=GRAYLAMP, off=DEEP, name='HL_Housing', **dict(lf, tol=.0012, deg=10)))
            for i in (1, 2, 3): G('HL_Cell%d' % i, 0, 0, 'lamp_head', BRIGHT, iu=(0, 26, 67), iv=rim_[i], out=eye, name='HL_Face%d' % i, xf=seat(i))
            G('HL_Turn', 0, 0, 'lamp_ind', (.80, .74, .66), iu=(0, 26, 67), iv=rim_[4], out=eye, name='HL_Face4', xf=seat(4)); G('HL_Turn_Bulb', 3, 6, 'lamp_ind', (.95, .33, .05), out=(.70, .50, .85))
            for i in (0, 1, 2): G('HL_Shade%d' % i, 2, 2, 'gloss', .012, out=eye)
            for i in (0, 1): G('HL_Vane%d' % i, 5, 3, 'chrome', .30, out=eye)
            add(panel(on(ribbon('HL_Comb', 1, -2, 24)), mat='chrome', tint=.62, off=-.0165, name='HL_Comb', **lf)); q = [x for x in (ribs.geoms if hasattr(ribs, 'geoms') else [ribs])]
            add(panel(on(biggest(ribs.buffer(.004).buffer(-.004))), mat='chrome', tint=.70, off=-.0150, name='HL_Ribs', **lf))
        else:
            A = [('HL_DRL', drl.buffer(.0008), 'lamp_drl', (.90, .92, .95))] + [('HL_Face%d' % i, cell[i], 'lamp_head', BRIGHT) for i in (1, 2, 3)] + [('HL_Face4', cell[4], 'lamp_ind', (.80, .72, .62)), ('HL_Housing', well, 'gloss', GRAYLAMP)]
            add(regions(LOW, lens.buffer(-.0022), A, ('gloss', .010), h=.3, tol=.0028, emax=.25, off=-.0045, name='Headlamp_Mask', blur=.004)); add(skirt(out[-7:], .016, 'Lamp_Back', 'gloss', .006))
        add(panel(on(amber), mat='lamp_ind', tint=AMBER, off=-.0035, name='HL_Amber', **lf))
        # ── tail lamps: one closed sheet each, cut into its colours, with a wall down to the body all round ──
        bar, band = T_('Tail_Bar_B').buffer(.002), T_('Tail_Band_B').buffer(.001); turn = Polygon(TAIL.inv(sp['Tail_Turn_Wall']['G'][0])).buffer(0); hb, hd = T_('Tail_Bar_H').buffer(.002), T_('Tail_Band_H').buffer(.001); rv = unary_union([Polygon(TAIL.inv(sp[k]['G'][0])).buffer(.0015) for k in ('Tail_Rev_Wall', 'Tail_Rev2_Wall')])
        rs = dict(h=.14 if near else .3, tol=.0018 if near else .0026, emax=.12 if near else .2, blur=.004)
        A = [('TB_Turn', turn, 'lamp_ind', (.74, .62, .50)), ('TB_Bar', bar, 'lamp_brake', REDHOT), ('TB_Band', band, 'lamp_tail', RED), ('TB_Side', T_('Tail_Side').buffer(.002), 'lamp_tail', RED), ('TB_Foot', T_('Tail_Foot').buffer(.004).union(T_('Tail_B_Red').intersection(box(0, 0, 9, 1.115))), 'lamp_tail', REDDARK)]
        if near: A.insert(0, ('TB_Sliver', ribbon('Tail_Sliver', 1, -2, 12, TAIL), 'chrome', .8))
        k0 = len(out); add(regions(TAIL, tb, A, ('gloss', .007), name='TB_Black', **rs)); add(skirt(out[k0:], .030, 'TB_Wall', 'gloss', .006, back=lambda V: LOW.ev(*LOW.inv(V).T) - LOW.normal(*LOW.inv(V).T) * .014))
        A = [('TH_Bar', hb, 'lamp_brake', REDHOT), ('TH_Band', hd, 'lamp_tail', RED), ('TH_Rev', rv, 'lamp_rev', (.80, .81, .83)), ('TH_Clear', T_('Tail_H_Clear0').buffer(.001), 'lamp_rev', (.36, .37, .39))]
        k0 = len(out); add(regions(TAIL, th, A, ('gloss', .007), name='TH_Rim', **rs)); add(skirt(out[k0:], .030, 'TH_Wall', 'gloss', .006, back=lambda V: LOW.ev(*LOW.inv(V).T) - LOW.normal(*LOW.inv(V).T) * .014))
        G('Brake_Lamp_High', 2, 4 if near else 3, 'lamp_brake', REDHOT, out='dir:-1,0,0', name='CHMSL')
        # ── name and plate ──
        for k in [k for k in sp if k.startswith('Name_RAV4')]: add(panel(sp[k], mat='chrome', tint=.70, tol=.0007 if near else .0016, h=.2, emax=.2, rings=FLAT, off=.0032, min_edge=.0015, deg=40))
        add(panel(dict(sp['Plate_Holder'], holes=[]), mat='trim', tint=PLASTIC, tol=.002, h=.4, emax=.5, rings=((0, 0, 0, 1.), (0, .010, .9, .4)))); add(panel(dict(sp['Plate'], holes=[]), mat='trim', tint=(.72, .73, .74), tol=.0014, h=.4, emax=.5, rings=FLAT, off=.0008))
        for k in [k for k in sp if k.startswith('Plate_No_')]: add(panel(sp[k], mat='trim', tint=(.02, .03, .10), tol=.0012 if near else .003, h=.2, emax=.2, rings=FLAT, off=.0026, min_edge=.002, deg=40))
        G('Lid_Handle', 4 if near else 3, 3, 'trim', PLASTIC, out='dir:-1,0,-1')
        # ── handles, mirrors, rails, aerial, wipers ──
        for q, m in (('F', DOOR_L), ('R', 0)):
            G('Handle_Cup_' + q, 3, 10 if near else 7, 'paint', mark=m, occ=.8, out='in:%f,3,1.2' % (-1.39 if q == 'F' else -2.40)); G('Handle_Bar_' + q, 5 if near else 4, 5 if near else 4, 'paint', mark=m)
        if near: G('Handle_End_F', 3, 5, 'paint', mark=DOOR_L, out='dir:0,1,0')
        mc = (-.77, .93, 1.19)
        G('Mirror_Cap', 6, 6 if near else 5, 'paint', mark=DOOR_L, out=mc); G('Mirror_Under', 6 if near else 5, 5 if near else 4, 'trim', PLASTIC, mark=DOOR_L, out=mc); G('Mirror_Bezel', 2, 11 if near else 9, 'trim', PLASTIC, mark=DOOR_L, out=(0, .93, 1.19), xf=lambda G: (G - [0, .935, 1.196]) * [1, .975, .965] + [0, .935, 1.196])
        G('Mirror_Glass', 2, 12 if near else 9, 'chrome', .8, mark=DOOR_L, out=(0, .93, 1.19)); G('Mirror_Foot', 3, 8 if near else 6, 'trim', PLASTIC, mark=DOOR_L)
        if near: G('Mirror_Lamp', 5, 2, 'chrome', .55, mark=DOOR_L, out=mc)
        G('Roof_Rail', 11 if near else 8, 5, 'gloss', .016, out=(-2., .55, 1.5)); G('Aerial_Fin', 6 if near else 4, 5, 'paint', out=(-2.80, 0, 1.62))
        G('Scuttle', 3, 6 if near else 5, 'trim', .014, out='up')
        for q in 'LR':
            G(f'Wiper{q}_Rubber', 4 if near else 3, 3, 'trim', RUBBER)
            if near: G(f'Wiper{q}_Arm', 3, 3, 'trim', .016)
        G('RWiper_Arm', 4 if near else 3, 3, 'trim', .014); G('RWiper_Rubber', 4 if near else 3, 3, 'trim', RUBBER)
        if near: G('RWiper_Pivot', 3, 6, 'trim', .014, out=(-3.4, 0, 1.2))
        # ── the dark structure behind every gap, wheel arches, floor ──
        skin = unary_union([PG(k).buffer(.012) for k in ('Wing', 'Door_Front', 'Door_Rear', 'Quarter', 'Bumper_Rear', 'Tailgate', 'Nose', 'Clad_Arch_F0', 'Clad_Arch_R0', 'Clad_Arch_R1', 'Clad_Door_F', 'Clad_Door_R', 'Clad_Rear', 'Clad_Front', 'Tailgate_Trim')]).buffer(-.004)
        openings = unary_union([lens.buffer(-.012), Polygon(outer(PG('Fog_Louvre') if False else Polygon(LOW.inv(sp['Fog_Pocket_Wall']['G'][0])).buffer(0))).buffer(.006), box(0, .632, .56, .885), Polygon(np.array(G_['open'].exterior.coords)).buffer(.012), tb.buffer(-.03), th.buffer(-.03)])
        q = biggest(skin.intersection(box(0, .30, L, 3))); q = Polygon(q.exterior, [i for i in q.interiors if Polygon(i).area > .02]).difference(openings).buffer(-.004).buffer(.004); q = biggest(q); e = lambda q: (q[:, 0] < 3e-4) | (q[:, 0] > L - 3e-4)
        add(panel(dict(on(q, open_=e), holes=[np.array(i.coords)[:-1] for i in q.interiors]), tol=.030, emax=.6, h=.6, min_edge=.03, rings=FLAT, off=-.050, mat='trim', tint=.002, name='Shell'))
        # dark collars behind both lamps, so that the joint round them is black from every side
        add(panel(on(lens.buffer(.034), holes=[outer(lens.buffer(-.010))]), mat='trim', tint=.002, off=-.026, tol=.006, h=.4, emax=.4, min_edge=.012, rings=FLAT, name='Lamp_Back'))
        tails = unary_union([Polygon(LOW.inv(sp[k]['G'][0])).buffer(.020) for k in ('Tail_Wall_B', 'Tail_Wall_H')]); add(panel(on(tails), mat='trim', tint=.002, off=-.022, tol=.006, h=.2, emax=.2, min_edge=.012, rings=FLAT, name='Tail_Back'))
        for k, s, gl in (('F', 'Pillar_F0', ('Front',)), ('R', 'Pillar_R0', ('Rear', 'Rear_Fixed')), ('Q', 'Pillar_Q0', ('Quarter',))):      # the frames as seen from the seats
            add(panel(on(frame[k].buffer(.008), sp[s]['S'], holes=[outer(panes[w].buffer(-.002)) for w in gl]), tol=.007 if near else .009, emax=.6, h=.6, min_edge=.012, rings=FLAT, mat='interior', tint=LIGHT, off=-.0175, flip=True, name='Frame_Inner'))
        for i in (0, 1): G('Joint_Back_%d' % i, 3, 2, 'trim', .002, out='dir:0,1,.3'); G('Joint_Back_%d' % i, 3, 2, 'interior', LIGHT, out='dir:0,-1,-.3', name='Frame_Inner', chart='Joint_In%d' % i)
        for q in 'FR': add(liner(q, 10 if near else 8, 4, .006))
        # behind each wheel, from the lining down to the floor: without it one looked past the tire and under the car's middle to the other side
        for a, b, h in ((.436, -.520, (.264, .280)), (-2.214, -3.160, (.312, .343))): q = np.array([(a, .458, h[0]), (b, .458, h[1]), (b, .458, .62), (a, .458, .62)]); add(raw('Wheel_Wall', 'trim', q, facing(q, [(0, 1, 2), (0, 2, 3)], np.tile([0, 1., 0], (4, 1))), N=np.tile([0, 1., 0], (4, 1)), UV=(q[:, [0, 2]] - [b, .2]) * .5, tint=.006, flat=False, chart='Floor'))
        # beside the foot of the rear pillar, between the linings and the lamp: from above one saw the road there
        q = unwarped([(-3.270, .634, 1.365), (-3.325, .694, 1.212), (-3.510, .668, 1.120), (-3.505, .672, 1.203), (-3.030, .756, 1.143)]); N = np.tile(unit(np.array([-.2, -.95, .1])), (5, 1)); add(raw('Tail_Trim_Corner', 'trim', q, facing(q, [(0, 1, 3), (1, 2, 3), (1, 4, 2)], N), N=N, UV=(q[:, [0, 2]] + [3.7, -1.]) * .5, tint=.008, flat=False, chart='Floor'))
        # the ends of the two exhaust pipes, open at the top where the bumper hides them
        c = sp['Tail_Tip']['G'].reshape(-1, 3); a, b = c.min(0), c.max(0); n = 5 if near else 4; t = np.radians((90 if near else 135) + 360 / n * np.arange(n)); o = np.c_[np.zeros(n), np.cos(t), np.sin(t)]; c = (a + b) / 2; r = (b[2] - a[2]) / 2
        q = np.r_[c * [0, 1, 1] + o * r + [b[0], 0, 0], c * [0, 1, 1] + o * r + [a[0], 0, 0]]; uv = lambda k: np.full((k, 2), .1) + np.arange(2 * k).reshape(k, 2) * 1e-3; k = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]; N = np.r_[o, o]; add(raw('Tail_Tip', 'chrome', q, facing(q, [(x[0], x[i], x[i + 1]) for x in k for i in (1, 2)], N), N=N, UV=uv(2 * n), tint=.55, flat=False, chart='Floor'))
        q = np.r_[q[n:], [c * [0, 1, 1] + [a[0], 0, 0]]]; N = np.tile([-1., 0, 0], (n + 1, 1)); add(raw('Tail_Tip', 'trim', q, facing(q, [(i, i + 1, n) for i in range(n - 1)] if near else [(0, 1, 2), (0, 2, 3)], N), N=N, UV=uv(n + 1), tint=np.r_[np.full((n, 3), .30 if near else .03), [[.003] * 3]], flat=False, chart='Floor'))
        add(floor()); G('Bumper_End', 3, 2, 'trim', .008, out='dir:-1,0,0')
        for i in (0, 1, 2): G('Skirt_%d' % i, 2, 2, 'trim', DARK, out='dir:%d,0,0' % (-1 if i == 1 else 1), name='Skirt_%d' % i, xf=(lambda G: G * [1, 1, 1] + np.where(G[:, :, 1:2] > .6, [0, .030, 0], 0) + np.where(G[:, :, 2:] < .45, [0, 0, 1.] * ([.310, .325][i] - G[:, :, 2:]), 0)) if i < 2 else None)
        # ── cabin ──
        def edge(G):        # the carpet's outer edge climbs to the foot of the door trim, and over the rear wheel to the trim of the boot: from above, through the windows, one saw the road beside the seats
            G = np.where(G[:, :, :1] < -2.2, np.minimum(G, [9, .49, 9]), G); x = -G[:, 5, 0]; G[:, 5, 1:] = np.c_[np.interp(x, [.34, .50, 1.1, 2.2, 2.43, 2.9, 3.2], [.80, .82, .812, .815, .83, .83, .53]), np.interp(x, [.34, .50, 1.1, 1.63, 2.2, 2.35, 2.9, 3.2], [.74, .64, .635, .665, .70, .80, .80, .68])]; G[0] = G[0] * [0, 1.1, 0] + [-.225, 0, .93]; return G
        se = lambda a, b: (a, b) if near else (4 if 'head' in k.lower() else max(a - 1, 3), max(b - 2, 5))
        for k, a_, b_ in (('Seat_Base', 4, 7), ('Seat_Back', 5, 8), ('Headrest', 4, 6), ('Rear_Base', 3, 6), ('Rear_Back', 4, 6), ('Rear_Headrest', 4, 5)):
            c = sp[k]['G'].reshape(-1, 3); G(k, *se(a_, b_), 'seat', SEAT, out=(c.max(0) + c.min(0)) / 2)
        G('Dash_Top', 5, 4, 'interior', .022, out='up'); G('Dash_Front', 3, 4, 'interior', (.10, .10, .10), out='in:-1.6,0,1.2')
        G('Headlining', 5 if near else 3, 4 if near else 3, 'interior', LIGHT, out='in:-1.6,0,.8'); s = sp['Side_Lining']; add(panel(s, mat='interior', tint=LIGHT, tol=.010, h=.5, emax=.5, rings=FLAT, flip=not s['flip'], gap=-.004, name='Rail_Inner')); q = dict(out[-1], V=out[-1]['V'] - out[-1]['N'] * .003, F=out[-1]['F'][:, ::-1], N=-out[-1]['N'], name='Frame_Inner', chart='Rail_Out'); add(q)     # its back shows through the glass from outside
        xs = sp['Door_Trim_Top']['G'][:, 0, 0]; k = int(np.abs(xs + 1.60).argmin())
        for q, nv, t_ in (('Top', 3 if near else 2, .02), ('Mid', 2, (.10, .10, .10)), ('Low', 2, .02)):
            G('Door_Trim_' + q, 6 if near else 4, nv, 'interior', t_, su=slice(0, k + 1) if xs[0] > xs[-1] else slice(k, None), out='in:-1.6,0,.9', mark=DOOR_L, name=f'Trim_{q}_F'); G('Door_Trim_' + q, 5 if near else 3, nv, 'interior', t_, su=slice(k, None) if xs[0] > xs[-1] else slice(0, k + 1), out='in:-1.6,0,.9', name=f'Trim_{q}_R')
        G('Carpet', 6 if near else 4, 0, 'interior', .012, out='up', iv=(0, 4, 5), xf=edge); G('Tail_Trim', 6 if near else 4, 3 if near else 2, 'interior', .02, out='in:-1.6,0,1.1'); G('Load_Cover', 3, 2, 'interior', .016, out='up')
        G('Wheel_Rim', 11 if near else 9, 4 if near else 3, 'interior', .018, out=None)
        if near:
            for k in ('Screen_Body', 'Cluster'): add(panel(sp[k], mat='gloss', tint=.012, tol=.003, h=.4, emax=.4, rings=FOLD if k[0] == 'S' else FLAT))
            P('Wheel_Pad', mat='interior', tint=.02, h=.3, tol=.004, rings=FLAT)
            for k in ('Spoke_Side', 'Spoke_Side.2', 'Spoke_Low'): G(k, 2, 4, 'interior', .03, name=k)
            G('Room_Mirror', 4, 6, 'interior', .012); G('Console', 4, 5, 'interior', .016); G('Belt_Front', 3, 3, 'interior', .03, name='Seat_Belt'); G('Rear_Headrest.2', 0, 0, 'seat', SEAT, iu=(19, 130, 151), iv=(15, 30, 45, 75, 90, 105), out=(-2.49, 0, 1.26), name='Headrest_C')
        else: G('Room_Mirror', 4, 4, 'interior', .012)
        for p in out:       # the sheet behind the grille leans back and the two bars of the intake are round: both would lie white with snow inside a dark opening
            if p['name'].startswith(('Grille_Back', 'Intake_Slat')): p['N'] = np.tile(unit(np.array([1., 0, .1])), (len(p['V']), 1))
        dark(out, near); return [warped(p) for p in out]

    def dark(out, near):
        """hands touch() what to draw on the picture: in the panel's own flat measure, before the sheet moves it"""
        for p in out:
            if p['name'] == 'Quarter' and near:
                q = np.array([.0, .0]); c = np.array(PG('Quarter').representative_point().coords[0]); a, b = LOW.jac(c[:1], c[1:]); M = np.array([np.linalg.norm(a), np.linalg.norm(b)]); f = G_['fuel']; p['dark'] = ('line', shapely.to_wkb(LineString(close(f) * M))); p['flat'] = p['UV']
            if 'cells' in p: M = p.pop('M'); p['dark'] = ('cells', shapely.to_wkb(shapely.affinity.scale(p.pop('cells'), M[0], M[1], origin=(0, 0)))); p['flat'] = p['UV']        # as bytes: Blender's Python has no shapely, and it reads these too

    # ── the wheel: X forward, Y outward, Z up, hub at the origin ──
    ALLOY = (.44, .445, .455)

    def inner(r, y, n):
        """a plain dark disc that closes a wheel on the car's side: from low behind or in front one looks at that side of the wheels
        across, and an open one shows the backs of its spokes and the road. Its rim lies inside the tire, so no corner shows."""
        t = np.linspace(0, 2 * np.pi, n, endpoint=False); return raw('Inner', 'tire', np.c_[r * np.cos(t), np.full(n, y), r * np.sin(t)], [(0, i, i + 1) for i in range(1, n - 1)], N=np.tile([0, -1., 0], (n, 1)), mirror=False, tint=.010, flat=False)

    turned = lambda P, a: np.asarray(P) @ np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]])

    def star(near):
        """The face of the wheel, laid out by hand: half a spoke in its own frame (u along the spoke, v across it), then mirrored and
        turned. The spoke is a flat blade with a sharp edge B, a chamfer down to a groove C, a web that rises again beside it and rolls
        over into the window E, and a long pocket P round the nut. Folds have a normal for each side, for the wheels have no picture."""
        S = sp['Wheel_Face']['S']; a0 = g['ANG'][0]; FH, DROP = g['FH'], g['DROP']; half = np.pi / 5; c, s = np.cos(half), np.sin(half); d36 = np.array([c, s]); back = np.array([[np.cos(a0), 0, np.sin(a0)], [0, 1, 0], [-np.sin(a0), 0, np.cos(a0)]])
        ev = lambda q: S.ev(*turned(q, a0).T) @ back.T; nm = lambda q: S.normal(*turned(q, a0).T) @ back.T
        B = lambda *u: [(x, float(FH(x))) for x in u]; C = lambda *u: [(x, float(FH(x) + DROP(x) / 1.25)) for x in u]; polar = lambda r, t: (r * np.cos(np.radians(t)), r * np.sin(np.radians(t)))
        w = np.array(g['WIN'].exterior.coords)[:-1]; w = w[(w @ [-s, c] < 1e-9)]; w = w[np.argsort(np.unwrap(np.arctan2(*(w - [.150 * c, .150 * s]).T[::-1])))]; w = w if np.hypot(*w[0]) < np.hypot(*w[-1]) else w[::-1]; w = np.r_[[d36 * np.hypot(*w[0])], w, [d36 * np.hypot(*w[-1])]]
        ix = simplify(np.c_[np.r_[w, w[::-1][1:-1]], np.zeros(2 * len(w) - 2)], [0, len(w) - 1], (.0016 if near else .0046), .07 if near else .12); E = w[sorted({i for i in ix if i < len(w)})]
        tip = (.2130, float(FH(.2130)))
        if near:
            po = [(.0422, 0), (.0458, .0096), (.0572, .0150), (.0790, .0150), (.0893, .0109), (.0940, 0)]; fl = [(.0458, 0), (.0572, .0114), (.0790, .0114), (.0904, 0)]; co = [(.1000, 0), (.0985, .0115), (.0945, float(FH(.0945)))]
            b = [co[-1]] + B(.120, .150, .182) + [tip]; k = C(.0520, .0610, .0740, .0920, .1200, .1550, .1900) + [tip]; folds = [po, fl, co, b, k]; soft = [polar(.0285, t) for t in (0, 18, 36)] + [polar(.0352, t) for t in (0, 18, 36)] + [polar(.2262, t) for t in (0, 12, 24, 36)] + [(.150, 0), tuple(d36 * .060), (.0440, .0190)]
            q = np.array(k[2:-1]); e = np.array([E[np.linalg.norm(E - x, axis=1).argmin()] for x in q]); soft += [tuple(x) for x in (q + (np.array([shapely.ops.nearest_points(g['WIN'].exterior, shapely.Point(x))[0].coords[0] for x in q]) - q) * .5)]
        else:
            po = [(.0430, 0), (.0500, .0128), (.0860, .0134), (.0950, 0)]; co = []; b = po[1:3] + B(.135, .175) + [tip]; k = [po[1]] + C(.0680, .0950, .1350, .1750) + [tip]; folds = [po, b, k]; soft = [polar(.0285, 0), polar(.0285, 36), polar(.0360, 18), polar(.2262, 0), polar(.2262, 18), polar(.2262, 36)]
        P = []; at_ = lambda q: next((i for i, x in enumerate(P) if np.hypot(x[0] - q[0], x[1] - q[1]) < 1e-6), None) if any(np.hypot(x[0] - q[0], x[1] - q[1]) < 1e-6 for x in P) else (P.append((float(q[0]), float(q[1]))), len(P) - 1)[1]
        rims_ = [[at_(q) for q in E]]; lines = [[at_(q) for q in l] for l in folds if len(l)]; [at_(q) for q in soft]; P = np.array(P); r = np.hypot(*P.T); th = np.degrees(np.arctan2(P[:, 1], P[:, 0])); on_axis, on_side = np.abs(P[:, 1]) < 1e-7, np.abs(th - 36) < 1e-4; order = lambda m, k: list(np.nonzero(m)[0][np.argsort(k[m])])
        ring = order(on_axis, r); rimo = order(r > .2261, th); side = order(on_side, r); hub = order(r < .0286, th); inn = [i for i in side if r[i] <= np.hypot(*E[0]) + 1e-7]; outn = [i for i in side if r[i] >= np.hypot(*E[-1]) - 1e-7]
        bd = ring + rimo[1:] + outn[::-1][1:] + rims_[0][::-1][1:] + inn[::-1][1:] + hub[::-1][1:-1]; loop = P[bd]; ed = [(x, y) for x, y in zip(bd, bd[1:] + bd[:1])]; sharp = [(x, y) for l in lines for x, y in zip(l, l[1:])]; pg = Polygon(loop); T = cdt(P, ed + sharp); T = np.array([t for t in T if pg.contains(shapely.Point(P[list(t)].mean(0)))]); x = P[T]; T = T[np.abs(np.cross(np.c_[x[:, 1] - x[:, 0], np.zeros(len(x))], np.c_[x[:, 2] - x[:, 0], np.zeros(len(x))])[:, 2]) > 1e-9]
        V, N = ev(P), nm(P); inside = np.isin(np.arange(len(P)), rims_[0]); d = P[inside] - np.array([.150 * c, .150 * s]); N[inside] = unit(nm(P[inside] + unit(np.c_[d, np.zeros(len(d))])[:, :2] * .0035) + [0, .3, 0])
        p = dict(name='Face', V=V, N=N, F=np.array(facing(V, T, np.tile([0., 1., 0], (len(V), 1)))), UV=P.copy(), occ=np.ones(len(V)), tint=None); p = fields(p, np.ones(2), nm, [(P[x], P[y]) for x, y in sharp], None, .006, edges=False); p = calmed(p, 1)
        q, n = p['UV'], p['N']; cen = q[p['F']].mean(1); top = np.unique(p['F'][(cen[:, 0] > .1) & (cen[:, 1] < FH(cen[:, 0].clip(.02, .23)))]); n[top] = nm(np.c_[q[top, 0].clip(.104, .21), 0 * top])        # the blade is one flat face
        ax = np.abs(q[:, 1]) < 1e-7; n[ax, 2] = 0; sd = np.abs(q @ [-s, c]) < 1e-6; o = np.array([-s, 0, c]); n[sd] -= (n[sd] @ o)[:, None] * o; p['N'] = unit(n); cen = q[p['F']].mean(1); hole = shapely.contains_xy(Polygon(po + [(x, -y) for x, y in po[::-1]]).buffer(-1e-6), cen[:, 0], cen[:, 1])

        def ten(V, N, F):
            A, Nn, G = [], [], []; k = 0
            for a in g['ANG']:
                R = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
                for m in (1, -1): A.append(V * [1, 1, m] @ R); Nn.append(N * [1, 1, m] @ R); G.append((F if m > 0 else F[:, ::-1]) + k); k += len(V)
            return np.concatenate(A), np.concatenate(Nn), np.concatenate(G)
        out = []; full = lambda F, name, mat, tint: (lambda t: raw(name, mat, t[0], t[2], N=t[1], mirror=False, tint=tint, flat=False))(ten(p['V'], p['N'], F))
        if near: out.append(full(p['F'], 'Face', 'rim', ALLOY))
        else: out += [full(p['F'][~hole], 'Face', 'rim', ALLOY), full(p['F'][hole], 'Pocket', 'trim', .045)]
        e = ev(E); d = np.gradient(np.r_[E[:2][::-1] * 0 + E[:2][::-1], E], axis=0)[2:] if len(E) < 3 else np.gradient(E, axis=0); o = np.c_[-d[:, 1], d[:, 0]]; o *= np.sign(((np.array([.150 * c, .150 * s]) - E) * o).sum(1))[:, None]; o = unit(np.c_[o[:, 0], np.zeros(len(o)), o[:, 1]]); o[[0, -1]] = [[c, 0, s], [-c, 0, -s]]        # into the window
        deep = [(0., 0.), (-.0040, -.0230)]; V = np.concatenate([e + o * i + [0, y, 0] for i, y in deep]); N = np.concatenate([unit(o + [0, y, 0]) for y in (.6, 0)]); m = len(E)
        F = np.array([t for l in range(len(deep) - 1) for i in range(m - 1) for t in ((l * m + i, l * m + i + 1, l * m + m + i + 1), (l * m + i, l * m + m + i + 1, l * m + m + i))]); t = ten(V, N, facing(V, F, N)); out.append(raw('Wall', 'rim', t[0], t[2], N=t[1], mirror=False, tint=ALLOY, flat=False, occ=.85)); return out

    def wheel(lod):
        out = []; add = out.append; seg = (36, 20, 12)[lod]; ANG = np.array(g['ANG'])
        # the tyre: tread corners stay sharp enough to read, the wall bulges
        half = {0: [(.2240, .0855), (.2378, .0960), (.2520, .1078), (.2880, .1140), (.3260, .1056), (.3475, .0912), (.3590, .0600)], 1: [(.2240, .0855), (.2500, .1070), (.2880, .1140), (.3400, .0980), (.3590, .0640)], 2: [(.2240, .0880), (.2880, .1140), (.3560, .0880), (.3560, -.1140)]}[lod]
        away = {0: [(.3590, -.0600), (.3260, -.1056), (.2880, -.1140), (.2520, -.1078), (.2240, -.0855)], 1: [(.3590, -.0640), (.2880, -.1140), (.2240, -.0855)], 2: []}[lod]        # the side turned to the car
        add(lathe((half + away)[::-1], seg, 'Tyre', 'tire', smooth=30 if lod == 0 else 45, tint=.014, chart='tyre'))
        if lod == 0: add(sidewall([('GRIPWELL CALAMITY', 0.), ('225/65 R17', np.pi)], .2790, half))        # a made-up brand, as on the other cars
        if lod == 2:
            add(lathe([(.2300, .0880), (.2150, .0890)][::-1], 12, 'Lip', 'rim', tint=ALLOY, smooth=80, flip=True)); V = [(0., .062, 0.)]; F = []; r_ = .224
            for c in ANG: V += [(.055 * np.cos(c + s_), .066, .055 * np.sin(c + s_)) for s_ in (-.60, .60)] + [(r_ * np.cos(c + s_), .091, r_ * np.sin(c + s_)) for s_ in (-.30, .30)]
            for i in range(5): b = 1 + 4 * i; F += [(0, b + 1, b), (b, b + 1, b + 3), (b, b + 3, b + 2)]
            V = np.array(V); N = np.tile([0, 1., 0], (len(V), 1)); add(raw('Spokes', 'rim', V, facing(V, F, N), N=N, mirror=False, tint=ALLOY, flat=False)); t_ = np.linspace(0, 2 * np.pi, 12, endpoint=False); q = np.c_[.285 * np.cos(t_), np.full(12, .050), .285 * np.sin(t_)]; N = np.tile([0, 1., 0], (12, 1)); add(raw('Well', 'tire', q, facing(q, [[0, i + 1, i] for i in range(1, 11)], N), N=N, mirror=False, tint=.02, flat=False))
            add(inner(.355, -.1140, 12)); return out
        near = lod == 0; n_ = 30 if near else 20; il = np.arange(n_) * 240 // n_; out += star(near)
        add(grid(sp['Wheel_Lip'], 0, 0, iu=il, iv=(0, 5), out='dir:0,1,0', mat='rim', tint=ALLOY, name='Lip'))
        add(grid(sp['Wheel_Barrel'], 20 if near else 11, 0, iv=(1, 5, 8), mat='rim', tint=.20, name='Barrel', out='in:0,.0,0', occ=.7, xf=None if near else lambda G: np.where(G[:, :, 1:2] > .07, G * [1.04, 1, 1.04], G)))
        add(lathe([(.0001, .024), (.1575, .024), (.1575, .0)][::-1], 14 if near else 9, 'Disc', 'rim', tint=.26)); add(lathe([(.0862, .024), (.0830, .042), (.0001, .043)], 8 if near else 6, 'Hat', 'trim', tint=.05))
        add(lathe([(.213, -.022), (.0001, -.026)][::-1], 10 if near else 7, 'Shield', 'trim', tint=.004, flip=True)); add(grid(sp['Caliper'], 5 if near else 3, 5 if near else 4, mat='trim', tint=.10, out=(-.13, 0, .03)))
        add(lathe([(.0302, .0580), (.0296, .0612), (.0001, .0620)], 12 if near else 8, 'Cap', 'gloss', tint=.012, smooth=60)); add(inner(.2360, -.0850, 14 if near else 12))
        if near:
            for q in oval('Cap_Mark', np.array([0, .0620, 0]), np.array([1., 0, 0]), np.array([0, 0, 1.]), .0165, .0115, .0010, 8): pass
            t = np.linspace(0, 2 * np.pi, 10, endpoint=False); q = np.c_[.0170 * np.cos(t), np.full(10, .0626), .0118 * np.sin(t)]; N = np.tile([0, 1., 0], (10, 1)); add(raw('Cap_Mark', 'chrome', q, facing(q, [(0, i, i + 1) for i in range(1, 9)], N), N=unit(N + q * [6, 0, 6]), mirror=False, tint=.7, flat=False))
            for i, a in enumerate(ANG):
                add(lathe([(.0106, .0425), (.0102, .0645), (.0001, .0668)], 6, f'Lug_{i}', 'chrome', c=(g['LUG'] * np.cos(a), 0, g['LUG'] * np.sin(a)), tint=.55, chart='Lug', smooth=30))
        return out

    # ── the phone level: closed skins cut into materials, no gaps, no cabin ──
    def far():
        out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]; ends = lambda q: (q[:, 0] < 1.5e-3) | (q[:, 0] > L - 1.5e-3); rect = lambda s0, s1, z0, z1: box(s0, z0, s1, z1); poly = lambda *q: Polygon(q)
        easy = lambda q, t: q.simplify(t).buffer(0); black = ('Clad_Front', 'Clad_Rear', 'Clad_Arch_F0', 'Clad_Arch_R0', 'Clad_Arch_R1', 'Clad_Door_F', 'Clad_Door_R', 'Tailgate_Trim'); painted = ('Nose', 'Wing', 'Door_Front', 'Door_Rear', 'Quarter', 'Bumper_Rear', 'Tailgate', 'Headlamp_Lens')

        def cut(parts, S, folds, look_in):
            """folds on a finished sheet: a normal for each side, in every material by itself"""
            nm = evaluator(dict(S=S))[1]; r = []; c = np.array(biggest(whole).representative_point().coords[0]); a, b = S.jac(c[:1], c[1:]); M = np.array([np.linalg.norm(a), np.linalg.norm(b)]); K = [LineString(np.asarray(f) * M) for f in folds]
            for p in parts:
                near_ = [shapely.distance(k, shapely.points(p['UV'])) < 2e-4 for k in K]; e = {tuple(sorted((int(f[i]), int(f[i - 1])))) for f in p['F'] for i in range(3)}; pr = [(p['UV'][x], p['UV'][y]) for x, y in e if any(n[x] and n[y] for n in near_)]; q = fields(p, M, nm, pr, None, look_in, edges=False)
                if 'centre' in p: c_ = np.abs(q['V'][:, 1]) < 1e-6; q['N'][c_, 1] = 0; q['N'] = unit(q['N'])
                if q['name'] in ('Clad', 'Intake'):         # the chin's hollows are too small for so few points: there the shade of the whole chin
                    i = (np.abs(q['V'][:, 1]) < .62) & (q['V'][:, 0] > .5) & (q['V'][:, 2] < .60); q['N'][i] = hush(q['UV'][i], np.sign(q['V'][i, 1]))
                r.append(q)
            return r

        def hush(uv, side, d=.11):
            n = 0
            for a in np.arange(12) * np.pi / 6:
                s = uv[:, 0] + d * np.cos(a); m_ = LOW.normal(np.abs(s), np.clip(uv[:, 1] + d * np.sin(a), .30, .62)); n = n + m_ * np.c_[np.ones(len(s)), np.sign(s), np.ones(len(s))]
            n[uv[:, 0] < 1e-6, 1] = 0; return unit(n * np.c_[np.ones(len(uv)), np.where(side < 0, -1, 1), np.ones(len(uv))])

        def well(c, whole):        # a wheel arch: six corners just outside the skin's own edge (its straight edges must not cut inside the flare), and one deep inside
            e = [q for q in shapely.segmentize(whole.exterior, .02).coords]; X = LOW.ev(*np.array(e).T); X = X[(np.hypot(X[:, 0] - c[0], X[:, 2] - c[1]) < .60) & (X[:, 2] < .92) & (X[:, 2] > .36) & (X[:, 1] > .7)]; t = np.arctan2(X[:, 2] - c[1], X[:, 0] - c[0]); r = np.hypot(X[:, 0] - c[0], X[:, 2] - c[1]) + .014
            front = c[0] == 0; T = np.array([-8. if front else -3., 36, 72, 108, 144, 186 if front else 182.5]) * np.pi / 180; R = np.full(6, .40)
            for _ in range(60):
                i = np.clip(np.searchsorted(T, t) - 1, 0, 4); a, b = R[i], R[i + 1]; u, v = t - T[i], T[i + 1] - t; have = a * b * np.sin(u + v) / (a * np.sin(u) + b * np.sin(v)); lack = np.clip(r / have - 1, 0, None)
                for j in range(6): m_ = (i == j) | (i == j - 1); R[j] *= 1 + (lack[m_].max() * .5 if m_.any() else 0)
            P = np.c_[c[0] + R * np.cos(T), np.full(6, .87), c[1] + R * np.sin(T)]; q = LOW.inv(P); P = LOW.ev(*q.T) - LOW.normal(*q.T) * np.array([.014, .007, .007, .007, .013, .020])[:, None]; V = np.r_[P, [(c[0], .48, c[1] - (.050 if front else .022))]]; N = unit(np.r_[np.c_[-np.cos(T), np.full(6, .3), -np.sin(T) - .4], [(0, 1., -.3)]])
            return raw('Arch_Liner', 'trim', V, facing(V, [(j, j + 1, 6) for j in range(5)], np.tile([0, 1., 0], (7, 1))), N=N, tint=.004, flat=False)
        # ── nose, sides and tail in one sheet ──
        hx = sp['Hood']['poly']; X = sp['Hood']['S'].ev(*hx.T); X = X[(X[:, 0] > .35) & (X[:, 2] < 1.02)]; hq = LOW.inv(X); hq = hq[np.argsort(hq[:, 0])]; hq = hq[hq[:, 0] > 0]; brow = Polygon(np.r_[[(-.05, .86)], [(-.05, hq[0, 1] + .014)], hq + np.c_[0 * hq[:, 0], np.interp(hq[:, 0], [.58, .72], [.014, .001])], [(hq[-1, 0], .86)]])
        tl_ = lambda q: Polygon(LOW.inv(TAIL.ev(*np.array(biggest(q).exterior.coords)[:-1].T))).buffer(0); lamps = poly((4.579, 1.0245), (4.814, 1.190), (4.900, 1.203), (5.068, 1.2125), (5.392, 1.181), (5.276, 1.105), (5.068, 1.0535), (4.917, 1.046))
        flip_ = lambda q, x: shapely.affinity.scale(q, -1, 1, origin=(x, 0)); whole = unary_union([PG(k).buffer(.010) for k in painted + black] + [brow, rect(-.05, .62, .36, .90), lamps.buffer(.012), poly((4.4, 1.2), (4.4, 1.1), (4.579, 1.02), (4.85, 1.2)), poly((5.24, 1.06), (5.24, 1.19), (5.392, 1.194), (5.46, 1.194), (5.46, 1.06))]).buffer(-.008).intersection(rect(0, L, .2, SEAMZ)); whole = unary_union([whole.buffer(1e-6), flip_(whole, 0), flip_(whole, L)]); whole = unary_union([easy(Polygon(biggest(whole).exterior), .012), lamps, poly((-.02, .93), (-.02, .9930), (.55, .9890), (.64, .9800), (.64, .95))]).intersection(rect(0, L, .2, 2)); whole = Polygon(biggest(whole).exterior)
        paint = unary_union([PG(k).buffer(.014) for k in painted] + [brow, rect(-.05, .60, .62, .90), lamps]).buffer(-.008); paint = Polygon(biggest(unary_union([paint, flip_(paint, 0), flip_(paint, L)])).exterior); clad = rect(-1, 9, .1, .95).difference(easy(paint, .013))

        def proud(s, z):        # the tail lamps stand out of the body, but their rim stays in the skin: nothing to look behind
            f = LOW.ev(s, z); X = TAIL.ev(*TAIL.inv(f).T); return np.where(shapely.contains(lamps.buffer(-.003), shapely.points(s, z)), ((X - f) * LOW.normal(s, z)).sum(1), 0.)
        FN = [row((.546, .788), (.826, .823), (1.139, .8435)), row((.546, .788), (.594, .758), (.694, .729), (.808, .724)), row((.547, .706), (.694, .729)), row((.547, .706), (.538, .595)), row((.538, .595), (.790, .628)), row((.36, .634), (.551, .545), (.732, .429))]
        gr = np.array([(-.1, .662), (.377, .662), (.500, .638), (.516, .676), (.492, .722), (.360, .856), (-.1, .862)]); grille = Polygon(gr); bars = [poly((-.1, z), (x, z), (x - .015, z + .018), (-.1, z + .018)) for x, z in ((.462, .716), (.400, .780))]
        folds = FN + [row((5.250, .800), (5.458, 1.050), (L + .1, 1.050))]
        # The lamps are laid out by hand, corner by corner: parts that touch share their corners, and none is spent where nobody sees it.
        A, B_, C_, D_ = (.457, .9245), (.990, .993), (1.001, .945), (.590, .8225)
        lens_ = poly((.440, .924), (.700, .99), (1.10, 1.04), (1.144, 1.027), (1.008, .938), (.812, .867), (.585, .814)); frame_ = poly(A, (.705, .957), B_, C_, (.812, .877), D_, (.812, .889), (.982, .950), (.968, .979), (.705, .945))
        cells = [poly((.636, .918), (.748, .932), (.728, .876), (.655, .862)), poly((.761, .934), (.842, .943), (.808, .892), (.7365, .877)), poly((.855, .944), (.934, .959), (.936, .940), (.818, .8985))]; beige = poly((.502, .9028), (.590, .9130), (.6104, .848), (.576, .842))
        fog = poly((.790, .628), (.808, .724), (.853, .725), (.882, .683), (.898, .545), (.856, .497)); disc = poly(*[(.846 + .025 * np.cos(t), .618 + .032 * np.sin(t)) for t in np.arange(5) * 2 * np.pi / 5 + .3]); slot = poly((-.1, .910), (.3, .908), (.452, .899), (.36, .932), (-.1, .942)); op = poly((-.1, .512), (.375, .512), (.488, .412), (.468, .374), (-.1, .372))
        areas = [('HL_Amber', poly((1.004, .9906), (1.104, 1.008), (1.012, .957)), 'lamp_ind', AMBER)] + [('HL_Face%d' % i, q, 'lamp_head', BRIGHT) for i, q in enumerate(cells)] + [('HL_Turn', beige, 'lamp_ind', (.80, .72, .62)), ('HL_DRL', frame_, 'lamp_drl', (.90, .92, .95)), ('Headlamp', lens_, 'gloss', .012)]
        areas += [('Grille_Bar%d' % i, q, 'trim', .040) for i, q in enumerate(bars)] + [('Grille', grille, 'trim', .006), ('Slot', slot, 'trim', .010), ('Fog_Lamp', disc, 'lamp_drl', (.40, .42, .44)), ('Fog', fog, 'trim', .010), ('Intake', op, 'trim', .006), ('Refl_Red', poly((5.185, .622), (5.34, .622), (5.362, .647), (5.19, .645)), 'trim', RED)]
        J, K_, M_, R_ = (4.997, 1.186), (4.909, 1.109), (5.099, 1.1506), (5.334, 1.1454)
        areas += [('TB_Band', poly((4.751, 1.0967), (4.897, 1.185), J, K_), 'lamp_tail', RED), ('TB_Bar', poly(J, (5.048, 1.190), (5.047, 1.150), (4.975, 1.058), (4.885, 1.053), K_), 'lamp_brake', REDHOT), ('TB_Turn', poly((5.067, 1.147), (5.070, 1.063), (4.988, 1.059)), 'lamp_ind', (.74, .62, .50)),
                  ('TH_Bar', poly((5.074, 1.189), (5.372, 1.174), R_, M_), 'lamp_tail', (.62, .016, .012)), ('TH_Rev', poly(M_, R_, (5.0985, 1.0706)), 'lamp_rev', (.62, .63, .65)), ('Tail_Black', lamps, 'gloss', .007), ('Clad', clad, 'trim', CLAD)]
        k0 = regions(LOW, whole, areas, ('paint', None), lines=folds + [row((.812, .867), (.812, .877))], h=.80, blur=.03, tol=.022, emax=.95, open_=ends, lift=proud); add(cut(k0, LOW, folds, .03))
        # ── the upper side: pillars, black strip, window band with its panes and the bright line, in one sheet ──
        # (x along the car, w up the side.) The black goes on down behind the doors' top edge; the paint behind the rear door does too, a little sunk.
        tip, joint = (-2.988, .662), (-2.729, .592); up = poly((-3.575, .342), (-3.3125, .485), (-3.050, .628), tip, (-2.973, .739), (-2.990, .777), (-3.015, .815), (-2.300, .790), (-1.646, .766), (-1.250, .728), (-1.080, .674), (-.462, .318), (-.360, .300), (-.400, .245), (-.735, .188), (-1.690, .208), (-2.560, .262), (-2.900, .262), (-3.150, .225), (-3.575, .275))
        dark_ = unary_union([poly((-2.918, .428), joint, (-2.640, .6377), (-2.550, .684), (-2.313, .698), (-1.717, .659), (-1.250, .615), (-1.080, .568), (-.896, .480), (-.557, .274), (-.462, .318), (-.2, .3), (-.2, .1), (-2.590, .1), (-2.590, .318), (-2.800, .333), (-2.888, .378)), poly(joint, (-2.640, .6377), tip, (-3.10, .67), (-3.050, .628))])
        panes_ = dict(Front=poly((-1.632, .628), (-1.437, .614), (-.977, .500), (-.779, .386), (-.795, .242), (-1.539, .252)), Rear=poly((-2.566, .333), (-2.440, .675), (-2.296, .677), (-1.783, .641), (-1.743, .270)), Quarter=poly((-2.896, .423), (-2.700, .585), (-2.485, .666), (-2.588, .339), (-2.806, .356)))
        tp = np.array([(1.97, 1.146), (2.03, 1.1305), (2.12, 1.1193), (2.28, 1.1122), (2.45, 1.1172), (2.70, 1.1325), (3.03, 1.1568), (3.49, 1.1846), (3.98, 1.19), (5.3, 1.19)]); tx = LOW.ev(*tp.T)[:, 0]; o_ = np.argsort(tx)
        sink = lambda x, w: -np.where(np.asarray(x) < -2.50, .012, .035) * np.clip((np.interp(x, tx[o_], tp[o_, 1]) + .004 - CANT.ev(np.asarray(x, float), np.asarray(w, float))[..., 2]) / .012, 0, 1)     # below the skin's top edge this sheet lies behind the skin
        add(regions(CANT, up, [('Glass_' + k, q, 'glass', None) for k, q in panes_.items()] + [('Black', dark_, 'trim', DULL)], ('paint', None), h=1.2, tol=.016, emax=1.3, blur=.02, lift=sink, name='Upper')); upper = [q for q in out if q['name'] == 'Upper'][-1]
        # ── hood, roof, glass, spoiler ──
        F_ = dict(rings=FLAT, h=.42, emax=.60, tol=.0055, min_edge=.02, blur=.02, blurall=True, wide=.006)
        add(folded(sp['Hood'], (), pl('Hood', 0), mat='paint', emaxf=.5, tolf=.008, **dict(F_, gap=-.010, h=.44, emax=.7, tol=.012))); S_ = sp['Roof']['S']; add(regions(S_, Polygon(PG('Roof').convex_hull).buffer(.010, join_style=2).simplify(.012).intersection(box(0, -9, 9, 9)), [('Sunroof', poly((-.1, -1.965), (.392, -1.965), (.392, -1.145), (-.1, -1.145)), 'gloss', .008)], ('paint', None), h=.6, tol=.016, emax=.9, blur=.02, open_=lambda q: q[:, 0] < 1.5e-3, name='Roof'))
        for k, w, o in (('Windscreen', .014, 0.), ('Glass_Tailgate', .028, -.022)): q = add(panel(sp[k], mat='glass', **dict(F_, gap=-w, off=o, tol=.022))); under(q, .014, .042) if k[0] == 'G' else 0; q['V'] += (q['V'][:, 2:] > 1.40) * (k[0] == 'G') * np.interp(np.abs(q['V'][:, 1:2]), [.30, .52], [.075, .060]) * [.747, 0, .665]        # up under the spoiler: from low behind one looked in over the glass
        at_ = lambda p, x: int(np.linalg.norm(p['V'] - x, axis=1).argmin()); low_ = at_(upper, (-3.541, .704, 1.100)); upper['V'][low_] = unwarped([(-3.517, .674, 1.210)])[0]      # its lowest corner goes to the corner of the lamps, just under it
        q = [q for q in out if q['name'] == 'Glass_Tailgate'][-1]['V']
        for s_ in (1, -1):
            for x in unwarped([(-3.524, .612 * s_, 1.194), (-3.560, .415 * s_, 1.182)]): i = int(np.linalg.norm(q - x, axis=1).argmin()); q[i] = x if np.linalg.norm(q[i] - x) < .12 else q[i]        # its lower edge reaches back to the lamps and the tailgate: the road showed between them
        skin, hood, glass_ = [[q for q in out if q['name'] == n][-1] for n in ('Skin', 'Hood', 'Windscreen')]; w_ = glass_['V']; i = (w_[:, 2] < 1.20) & (np.abs(w_[:, 1]) > .70); w_[i] -= np.c_[0 * w_[i, 1], .018 * np.sign(w_[i, 1]), np.full(i.sum(), .012)]        # the glass ends under the foot of the pillar
        for x in ((-.271, .729, 1.148), (-.089, .788, 1.079)):         # the hood's back corner is the wing's own
            for s_ in (1, -1):
                y = np.array(x) * [1, s_, 1]; j = at_(hood, y); k = at_(skin, y)
                if np.linalg.norm(hood['V'][j] - y) < .03 and np.linalg.norm(skin['V'][k] - y) < .01: hood['V'][j] = skin['V'][k]
        q = add(grid(sp['Spoiler_Top'], 4, 3, mat='paint', out='up', xf=lambda G: G + np.linspace(1, 0, G.shape[1])[None, :, None] ** 8 * [.02, 0, -.004])); tip_ = CANT.ev(*np.array([[tip[0]], [tip[1]]]))[0]
        roof = [p for p in out if p['name'] == 'Roof'][-1]; i, j, k = at_(roof, (-3.010, 0, 1.614)), at_(roof, (-3.007, .458, 1.593)), at_(upper, (-2.973, .543, 1.588))        # its front edge is the roof's and the upper sheet's own edge points, normals too, and its outer end one point
        for x, (p, y) in zip((0, 3, 6), ((roof, i), (roof, j), (upper, k))): q['V'][x], q['N'][x] = p['V'][y], p['N'][y]
        x = at_(upper, tip_); q['V'][9:12] = tip_; q['N'][9:12] = upper['N'][x]; m_ = at_(upper, (-2.990, .50, 1.597)); upper['V'][m_] = q['V'][3] * .5 + q['V'][6] * .5 + [-.012, 0, -.002]; m_ = at_(upper, (-3.015, .441, 1.594)); upper['V'][m_] = q['V'][3] + [-.012, -.010, -.004]
        e = q['V'].reshape(4, 3, 3)[:, -1]; q = add(grid(sp['Spoiler_Under'], 4, 2, mat='trim', tint=.008, out='dir:-1,0,-.6', xf=lambda G: G + [-.012, 0, -.004])); q['V'][::2] = e; q['V'][1::2, 0] += [.055, .085, .090, .095]        # the very points of the edge above: no line can open there; and its inner edge reaches the glass, or the sky showed over it from low behind
        
        V = np.r_[[upper['V'][at_(upper, x)] for x in CANT.ev(np.array([-3.050, -3.3125, -3.575]), np.array([.628, .485, .342]))], [(-3.204, .556, 1.520), (-3.362, .592, 1.326), *unwarped([(-3.524, .624, 1.205)])], [tip_]]; V[2] = upper['V'][low_]; N = np.tile([-.15, .87, .49], (7, 1))        # the pillar beside the rear glass starts on the quarter's own edge points and goes from the roof's corner to the upper edge of the lamps
        add(raw('Hatch_Pillar', 'trim', V, facing(V, [(0, 1, 4), (0, 4, 3), (1, 2, 5), (1, 5, 4), (6, 0, 3)], N), N=N, tint=DULL, flat=False))
        q = V[[3, 4, 5]]; q = np.r_[q, q + [.045, -.015, -.036] + [(.075, -.090, -.012), (.03, -.015, -.02), (0, 0, -.02)]]; q[5] = unwarped([(-3.530, .660, 1.100)])[0]; N = np.tile(unit(np.array([-.3, -.9, .3])), (6, 1)); add(raw('Pillar_Inner', 'trim', q, facing(q, [(0, 1, 4), (0, 4, 3), (1, 2, 5), (1, 5, 4)], N), N=N, tint=.006, flat=False))        # its inner side goes on down past the edge of the glass: from the other side of the car one looked through between the two
        R_ = sp['Roof_Rail']['G']; q = []        # five cuts of the rail: with fewer its long middle piece dived into the roof
        for x in (-1.125, -1.40, -2.05, -2.65, -2.985):
            c = R_[int(np.abs(R_[:, :, 0].mean(1) - x).argmin())]; lo, hi = c.min(0), c.max(0); q += [(x, lo[1], lo[2]), (x, lo[1] + .006, hi[2]), (x, hi[1] - .006, hi[2]), (x, hi[1], lo[2])]
        N = np.tile([(0, -.95, .3), (0, -.5, .85), (0, .5, .85), (0, .95, .3)], (5, 1)); N[:4, 0], N[16:, 0] = .6, -.6; N = unit(N); f = [t for i in range(4) for j in range(3) for t in ((4 * i + j, 4 * i + j + 1, 4 * i + j + 5), (4 * i + j, 4 * i + j + 5, 4 * i + j + 4))]; add(raw('Roof_Rail', 'trim', q, facing(np.array(q), f + [(0, 1, 2), (0, 2, 3), (16, 17, 18), (16, 18, 19)], N), N=N, tint=.012, flat=False))
        # ── ovals with eight corners, the plate with a dark rim (or a white car would swallow it) ──
        for q in (oval('Badge_Front', FRONT['c'], FRONT['rt'], FRONT['up'], .0745, .0515, .012, 8)[1], oval('Badge_Rear', REAR['c'], REAR['rt'], REAR['up'], .0605, .0420, .012, 8)[1]):
            q['V'] = q['V'] + (q['N'][0] * .010); q['mat'] = 'trim'; q['tint'] = .34; e = [q['F'][i][q['F'][i] != 8] for i in range(8)]; q['F'] = np.array([(0, *f) for f in e if 0 not in f]); add(tidy(q))
        p = panel(dict(sp['Plate'], holes=[], off=.010), tol=.004, h=.4, emax=.5, rings=FLAT); q = p['V']; q = q[np.argsort(np.arctan2(q[:, 2] - q[:, 2].mean(), q[:, 1]))]; q = q[[int(np.argmax((q - q.mean(0)) @ [0, a, b * 1.5])) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]]; e = np.sign(q - q.mean(0)) * [0, .016, .014]; N = np.repeat(unit(p['N'].mean(0))[None], 8, 0)
        add(raw('Plate', 'trim', np.r_[q + e, q], facing(np.r_[q + e, q], [f for i in range(4) for j in [(i + 1) % 4] for f in ((i, j, 4 + j), (i, 4 + j, 4 + i))] + [(4, 5, 6), (4, 6, 7)], N), N=N, tint=np.array([(.02, .02, .022)] * 4 + [(.60, .61, .63)] * 4), mirror=False, flat=False))
        # ── the mirror: a closed six-cornered cup, painted above, black below ──
        c = np.array([.935, 1.200]); R = np.array([(1.056, 1.200), (1.024, 1.274), (.850, 1.284), (.830, 1.205), (.842, 1.124), (1.016, 1.120)]) - c; cup = lambda x, k: np.c_[np.full(6, x), c + R * k]; out_ = np.c_[np.zeros(6), unit(R)]
        V = np.r_[cup(-.850, 1.), cup(-.745, .90), [(-.690, *c)]]; N = np.r_[out_, unit(out_ + [.55, 0, 0]), [(1., 0, 0)]]
        for nm, ix, mat, t_ in (('Mirror_Cap', (0, 1, 2), 'paint', None), ('Mirror_Body', (3, 4, 5), 'trim', DULL)): add(raw(nm, mat, V, facing(V, [f for i in ix for j in [(i + 1) % 6] for f in ((i, i + 6, j + 6), (i, j + 6, j), (i + 6, 12, j + 6))], N), N=N, tint=t_, flat=False))
        N = np.tile([-1., 0, 0], (13, 1)); add(raw('Mirror_Glass', 'chrome', V, facing(V, [(0, i, i + 1) for i in range(1, 5)], N), N=N, tint=.16, flat=False)); add(grid(sp['Mirror_Foot'], 2, 3, mat='trim', tint=DULL, xf=lambda G: G + np.clip(.829 - G[..., 1:2], 0, 1) * [0, 1, -1.]))        # nothing further in than the inside of the doors: in the dashboard view the game draws this car behind a plain cab; add(grid(sp['Aerial_Fin'], 3, 3, mat='paint', out=(-2.80, 0, 1.62)))
        # ── what lies behind: a dark wall in front of the tail, wheel arches, floor ──
        q = np.array([(-2.62, .770, 1.0), (-2.62, .740, 1.20), (-2.62, .590, 1.56)]); f = [(0, 1, 3), (3, 1, 4), (1, 2, 4), (4, 2, 5)]; add(raw('Tail_Wall', 'trim', np.r_[q, q * [1, -1, 1]], np.array(f + [t[::-1] for t in f]), N=np.tile([0., 0, -1], (6, 1)), mirror=False, tint=.004, flat=False))
        for q in (0., -2.690): add(well((q, .353), whole))
        q = floor(True); q['F'] = np.r_[q['F'], q['F'][:, ::-1]]; add(q); add(grid(sp['Scuttle'], 2, 3, mat='trim', tint=.012, out='up')); return [warped(p) for p in out]
    return dict(level=level, wheel=wheel, far=far)


def colours(parts):
    """fills in the colour of anything left open (paint and glass are white: the game colours them)"""
    for p in parts:
        t = p['tint']; p['tint'] = np.broadcast_to(np.asarray(1. if t is None else t, float), (len(p['V']), 3)).copy()
    return parts
