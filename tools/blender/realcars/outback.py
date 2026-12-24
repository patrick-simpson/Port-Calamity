# The 2018 Outback at game size. See cars/RECIPE.md; the worked example is bolt.py. level(0) near, level(1) street, wheel(0..2), far() the phone level.
import sys, os
import numpy as np
from shapely.geometry import LineString, Polygon, box
from kit import *
from record import quicken

DESIGN = os.environ.get('REALCARS_DESIGN', 'C:/Users/User/Claude Work/new-model-dec21/design/portcalamity/cars')
BUILD = 'outback/frozen/build'
sys.path.insert(0, os.path.join(DESIGN, 'outback/frozen/fit'))      # the recorded surfaces refer to the fit scripts by name
KEEP = 'LOW CANT ROOF HOOD WS HG L s_of g ANG creasez sstep CV LOWB FOG Off HC CUP sm offs A hit clean resample rounded sdf FF FR'.split()
BLEND = 'outback/frozen/outback_v07.blend'
BACK, TRACK, RADIUS, TIRE, RIM = 1.373, 1.575, .362, .225, .226
# ── what the bake needs to know (realcars.py) ──
CLEAR = {'glass', 'glass_dark', 'screen', 'lens', 'barclear', 'amberclear', 'amberbulb', 'drl_clear', 'glassball', 'foglens', 'redlens', 'frit', 'tarmac', 'backwall'}      # see-through or not the car's
TWIN = {'Headlamp_Mask': ('HL_Lens', 'HL_Mask', 'HL_Border'), 'Rev': ('Tail_Chamber_H_Floor', 'Tail_Chamber_H_Wall', 'Tail_Frame_H'), 'Turn_Rear': ('Tail_Chamber_B_Floor', 'Tail_Chamber_B_Wall', 'Tail_Frame_B', 'Tail_Bulb'), 'Refl_Red': ('Reflector',),
        'Rear_Headrest_C': ('Rear_Headrest.2',), 'Tail_Lens_B': (), 'Tail_Lens_H': (), 'Badge_Front_Rim': (), 'Badge_Front_Face': (), 'Badge_Rear_Rim': (), 'Badge_Rear_Face': (), 'Plate': ('Plate',)}
SKIP = r'.*_(FL|FR|RL|RR)$|Wheel_(FL|FR|RL|RR)$|(Heater|Frit|Tarmac|Backwall|Name_|Side_Name_|Badge_(Front|Rear)_(Blue|Ring|Stars)|Badge_Pod|Cap_Emblem|Wheel_Badge|Sensor|Tow_Ring|Fuel_Ring).*'        # objects the bake does not load (the lettering is real geometry here; baked as well it showed again, mirrored, on the other half)
# Soft and coarse parts lie further from the big car's than the skin does: how far out the bake starts and how deep it looks, in m.
REACH = [(('Seat_Base', 'Seat_Back', 'Headrest', 'Rear_', 'Armrest', 'Console', 'Room_Mirror'), .040, .100),
         (('Tailgate', 'Quarter', 'Bumper_Rear', 'Clad_Rear', 'Nose'), .022, .060),      # the coarse ends lie up to a centimeter or two under the big car's skin: start the rays further out, or the paint shades itself
         (('Rev', 'Turn_Rear'), .012, .070)]      # the clear panes: down to the reflectors behind them
# Not baked at all: one flat shade (the big car has nothing there that a small sheet could follow).
PLAIN = {'HL_Cheek': .95, 'HL_Bar': .85, 'HL_Refl_U_Floor': .8, 'HL_Refl_L_Floor': .8, 'HL_Refl_U_Wall': .8, 'HL_Refl_L_Wall': .8, 'Fog_Refl': .85, 'Fog_Lens': .9, 'Fog_Tunnel': .5, 'Fog_Case': .5, 'Rib': .7, 'Intake_Back': .5, 'Intake_Floor': .5, 'Intake_Roof': .5, 'Intake_Side': .5, 'Intake_End': .5,
         'Badge_Front_Face': .95, 'Badge_Rear_Face': .95, 'Lid_Handle': .8, 'Spoiler_Under': .6, 'Spoiler_Corner': .6, 'Headlining': .62, 'Side_Lining': .50, 'Pillar_B_Lining': .50, 'Carpet': .35, 'Floor': .5, 'Load_Cover': .35, 'Inner_Door': .08, 'Inner_Wing': .08, 'Engine_Lid': .08}
# Where the driver's hips are, in the game's frame (across, up, forward from the middle of the wheels). The game reads across and
# forward; the height is CUSHION in src/ent/vehicleSpecs.ts. The front seats go back a little behind them after the bake.
DRIVER = (.375, .46, .10)
SHIFT = {k: (-.07, 0, -.09) for k in ('Seat_Base', 'Seat_Back', 'Headrest')}
# Parts (names begin with) that stay free of snow: the lamps, the grille with the dark behind it, and the black plastic low on
# both ends and the sides, whose grooves caught it in hard-edged white blots. Without them a snowed-in car has no face.
SNOWFREE = ('Headlamp', 'HL_', 'Tail_', 'TAIL_', 'Rev', 'Turn', 'Refl', 'Brake', 'Slat', 'Grille', 'Wing_', 'Rib', 'Intake', 'Fog', 'Clad_', 'Sill', 'Lip_Front', 'Lid_Handle')
SMOOTH = ('Slat', 'Intake_Slat', 'Grille_Frame', 'Wing_Chrome', 'Chrome_Window', 'Clad_Front', 'Clad_Rear', 'Refl', 'Headlamp', 'HL_')
# Parts (names begin with) whose shade the bake got wrong: on the big car their faces are wound inside out, so it measured how
# open they are on the inside and answered black. touch() works it out from the small car itself. The grille's frame and wings
# are there because their thin edges came out dashed.
INSIDE_OUT = ('Mirror_', 'Handle_', 'Slat', 'Intake_Slat', 'Grille_Frame', 'Wing_Chrome', 'Seat_', 'Headrest', 'Rear_Base', 'Rear_Back', 'Rear_Headrest', 'Room_Mirror', 'Wheel_Rim', 'Spoke_')
BENDS = ('Hood', 'Door_Front', 'Door_Rear', 'Wing')


def source(p):
    """names of the detailed car's objects this small part stands for"""
    n = p['name']
    if n in TWIN: return TWIN[n]
    for k in ('Top', 'Mid', 'Low'):
        if n.startswith('Trim_' + k): return ('Door_Trim_' + k,)
    return (n,)


def facing(V, F, N):
    """the faces, each wound so that it looks the way its points' normals do"""
    V, N = np.asarray(V, float), np.asarray(N, float); return [tuple(f) if np.cross(V[f[1]] - V[f[0]], V[f[2]] - V[f[0]]) @ N[list(f)].mean(0) > 0 else tuple(f)[::-1] for f in F]


def touch(ao, D):
    """after the bake: the shade of the inside-out parts, and the blots where a ray missed the skin and met something behind it"""
    import kit
    from scipy.ndimage import binary_dilation, distance_transform_edt, find_objects, label
    from sheet import raster
    near = D['levels'][0]; size = len(ao)

    def cover(p, val):
        r, c, v = raster(p, val, size)
        for i, j in ((-1, 0), (1, 0), (0, -1), (0, 1), (0, 0)): ao[np.clip(r + i, 0, size - 1), np.clip(c + j, 0, size - 1)] = v

    def split(p):
        V, N, U, F = p['V'], p['N'], p['UV01'], p['F']; most = max(.030, np.ptp(V, axis=0).max() / 9)
        while np.linalg.norm(V[F] - V[np.roll(F, 1, 1)], axis=2).max() > most:
            k = len(F); a, b, c = F.T; m = [len(V) + i * k + np.arange(k) for i in range(3)]; mid = lambda X: np.r_[X, (X[a] + X[b]) / 2, (X[b] + X[c]) / 2, (X[c] + X[a]) / 2]; V, N, U = mid(V), unit(mid(N)), mid(U); F = np.concatenate([np.c_[a, m[0], m[2]], np.c_[m[0], b, m[1]], np.c_[m[2], m[1], c], np.c_[m[0], m[1], m[2]]])
            _, first, inv = np.unique(np.round(np.c_[V * 1e4, N * 50, U * 8192]).astype(np.int64), axis=0, return_index=True, return_inverse=True); V, N, U, F = V[first], N[first], U[first], inv.ravel()[F]
        return dict(p, V=V, N=N, UV01=U, F=F, occ=np.ones(len(V)))
    for p in [split(p) for p in near if not p.get('side') and p['name'].startswith(INSIDE_OUT)]:
        lo, hi = p['V'].min(0) - .3, p['V'].max(0) + .3; kit.shade_points([p], [q for q in near if (q['V'].max(0) > lo).all() and (q['V'].min(0) < hi).all()], reach=.3); cover(p, p['occ'])
    for p in near:
        if p.get('side') or p['name'].startswith(INSIDE_OUT): continue
        if p['name'].startswith(('Chrome_Window', 'HL_Proj_Lens', 'HL_Proj_Ring')): cover(p, np.full(len(p['V']), .95)); continue
        if p['mat'] != 'paint': continue
        r, c, z = raster(p, p['V'][:, 2], size); m = np.zeros((size, size), bool); m[r, c] = True; dark = m & (ao < .3); q, n = label(dark, np.ones((3, 3))); small = [i + 1 for i, s_ in enumerate(find_objects(q)) if max(x.stop - x.start for x in s_) < 64]; bad = binary_dilation(np.isin(q, small), np.ones((3, 3)), iterations=2) & m
        if p['name'] == 'Tailgate':       # its upper edge lies under the glass: no dark line there, it showed in short pieces. The strip under the badge is one even shade.
            k = z > 1.115; ao[r[k], c[k]] = 1.; bad[r[k], c[k]] = False; ao[m] = 1 - .45 * (1 - ao[m])
        i, j = distance_transform_edt(bad | ~m, return_distances=False, return_indices=True); ao[bad] = ao[i, j][bad]
    return ao


def eased(p):
    """The big car's last step (build/all.py, fine): its bumpers were eased 13 mm toward the middle and its flanks 13 mm out, to the
    published length and width. It comes after everything the recorder sees, so the recorded surfaces lack it: without it every
    side panel, handle and mirror lay a centimeter off the car it is baked from, and the bake shaded it as if it were buried."""
    st = lambda t: (lambda u: u * u * (3 - 2 * u))(np.clip(t, 0, 1)); e = 1e-3; V, N = p['V'].copy(), p['N'].copy()
    fx = lambda x: x - .0130 * st((x - .62) / .38) + .0132 * st((-3.30 - x) / .54); fy = lambda y: y + np.sign(y) * .0132 * st((np.abs(y) - .66) / .25)
    N[:, 0] /= (fx(V[:, 0] + e) - fx(V[:, 0] - e)) / (2 * e); N[:, 1] /= (fy(V[:, 1] + e) - fy(V[:, 1] - e)) / (2 * e); V[:, 0] = fx(V[:, 0]); V[:, 1] = fy(V[:, 1]); p['V'], p['N'] = V, unit(N); return p


def weight(chart):
    """how sharp each panel is on the picture sheet, 1 = as the painted skin"""
    c = chart
    if c.startswith(('Name_', 'Side_Name', 'Plate_No')): return .8
    if c.startswith('Grille_Dark'): return .5
    if c.startswith(('Grille', 'Slat', 'Wing_')): return 2.2
    if c.startswith(('Rib', 'Intake', 'Fog_Tunnel', 'Fog_Case', 'Spoiler_Under', 'Spoiler_Corner')): return .4
    if c.startswith(('HL_', 'Headlamp', 'Tail_', 'Rev', 'Turn', 'Refl', 'Badge_', 'Fog', 'Brake')): return 1.9
    if c.startswith(('Glass', 'Windscreen')): return .06
    if c.startswith(('Floor', 'Inner_', 'Engine_Lid', 'Carpet', 'Headlining', 'Side_Lining', 'Pillar_B', 'Load_Cover', 'Arch_Liner')): return .13
    if c.startswith(('Seat', 'Rear', 'Head', 'Dash', 'Trim', 'Wheel_', 'Tail_Trim', 'Console', 'Room', 'Cluster', 'Stack', 'Wiper', 'RWiper', 'Armrest', 'Spoke', 'Door_Trim')): return .5
    if c.startswith(('Pillar', 'Chrome', 'Sill', 'Roof_Rail', 'Cross_Bar', 'Scuttle', 'Mirror')): return .75
    return 1.


def marks(L):
    """where the glow of the lamps sits, left side"""
    at = lambda n: np.mean([p['V'].mean(0) for p in L[1] if p['name'] == n and not p.get('side')], 0); return dict(HEAD=at('HL_Proj'), TAIL=at('Tail_Stop'))


def run():
    # house.spoiler() reads the real points of two painted panels (to lay the seam along the roof corner); the recorder only keeps outlines
    import importlib.util, mesher
    sp_ = importlib.util.spec_from_file_location('mesher_real', mesher.__file__); real = importlib.util.module_from_spec(sp_); sp_.loader.exec_module(real); rec = mesher.panel

    def panel(name, *a, **k):
        p = rec(name, *a, **k)
        if name in ('Roof', 'Side_Upper'): real.PARTS.clear(); p['v'] = real.panel(name, *a, **k)['v']
        return p
    mesher.panel = panel
    from lamps import build, glasshouse, spoiler, cladding, grille, headlamp, fog, taillamp
    build(); glasshouse(); spoiler(); cladding(); grille(); headlamp(); fog(); taillamp()
    import trim; trim.trim()
    import cabin; cabin.cabin()
    import wheels as W
    W.rim(); W.brakes(False)


def recipe(sp, g):
    LOW, L, s_of = g['LOW'], g['L'], g['s_of']
    CLAD, GLOSS, DARK, CHROME, RUBBER, SLAT, MOUTH, FIN = .024, .010, .004, .85, .012, .030, .010, .014

    SILVER = (.62, .63, .64); LIGHT = (.30, .29, .27); SEAT = (.40, .385, .355)
    AMBER = (1., .36, .03); RED = (.42, .010, .008); REDHOT = (.80, .022, .016); REDDARK = (.075, .003, .003)

    def ribbon(name, a=1, b=-2, n=60):
        """the outline, on the lower skin, of a strip the big car has as a grid"""
        G = sp[name]['G']; i = np.linspace(0, len(G) - 1, n).astype(int); return np.r_[LOW.inv(G[i, a]), LOW.inv(G[i, b])[::-1]]

    def on(poly, S=LOW, name='x', open_=None, mirror=True, off=0., bump=None): return dict(name=name, mat='trim', S=S, poly=np.asarray(poly, float), holes=[], off=off, gap=0., mirror=mirror, open_=open_, bump=bump)

    class TailS:
        """the tail's centre, in the lower skin's own terms: u across (either side), v height"""
        sign = 1
        def ev(self, u, v): u = np.asarray(u, float); P = LOW.ev(L - 1e-3 - np.abs(u), v); P[..., 1] = P[..., 1] * np.where(u < 0, -1, 1); return P
        def normal(self, u, v):
            u = np.atleast_1d(np.asarray(u, float)); v = np.atleast_1d(np.asarray(v, float)); e = 2e-3; n = unit(np.cross(self.ev(u + e, v) - self.ev(u - e, v), self.ev(u, v + e) - self.ev(u, v - e))); return np.where(n[..., :1] > 0, -n, n)

    def oval(name, S, c, a, b, off, near, mirror=False, k=.80, n=0):
        """a plain oval where the maker's badge would sit: chrome rim, silver middle"""
        n = n or (16 if near else 12); t = np.linspace(0, 2 * np.pi, n, endpoint=False); e = lambda q: np.c_[c[0] + a * q * np.cos(t), c[1] + b * q * np.sin(t)]; P = []
        N = np.repeat(unit(S.normal(c[0] + a * np.cos(t), c[1] + b * np.sin(t)).mean(0))[None], n, 0); W = lambda p, o: S.ev(p[:, 0], p[:, 1]) + N * o
        r0, r1, r2, r3 = W(e(1.), 0.), W(e(.97), off), W(e(k), off), W(e(k - .04), off * .55); out = unit(r1 - r1.mean(0)); j = np.roll(np.arange(n), -1)
        V = np.r_[r0, r1, r2, r3]; Nn = np.r_[out, unit(N + out * .5), unit(N - out * .5), -out]; F = [f for q in range(3) for i in range(n) for f in ((q * n + i, q * n + j[i], (q + 1) * n + j[i]), (q * n + i, (q + 1) * n + j[i], (q + 1) * n + i))]
        F = np.array(F); f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * Nn[F].mean(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]
        uv = lambda q: np.c_[a * q * np.cos(t) + a, b * q * np.sin(t) + b]; P.append(raw(name + '_Rim', 'chrome', V, F, N=Nn, UV=np.r_[uv(1.), uv(.97), uv(k), uv(k - .04)], mirror=mirror, tint=CHROME, flat=False))
        q = np.r_[r3, [r3.mean(0)]]; F = np.array([[i, j[i], n] for i in range(n)]); f = q[F]
        if (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) @ N[0]).sum() < 0: F = F[:, ::-1]
        P.append(raw(name + '_Face', 'grille', q, F, N=np.repeat(N[:1], n + 1, 0), UV=np.r_[uv(k - .04), [[a, b]]], mirror=mirror, tint=.34, flat=False)); return P

    xs = np.linspace(.8, -3.6, 400); ss = np.array([float(s_of(x)) for x in xs])

    def liner(q, nu, nv, tint, k=1.05, y=0., back=.010):
        c = np.array([0. if q == 'F' else -2.746, 0, RADIUS]); k = np.array([k, k, k, k, k - .01, k - .01, 1., 1.])[None, :, None]
        def xf(G):
            G = np.where([True, False, True], c + (G - c) * k, np.where(G > .81, G + y, G)); s = np.interp(G[..., 0], xs[::-1], ss[::-1]); G[..., 1] = np.minimum(G[..., 1], LOW.ev(s.ravel(), np.maximum(G[..., 2], .42).ravel())[:, 1].reshape(s.shape) - back); return G       # the fender is narrower at the top of the arch than beside the wheel: its rim stays behind the skin everywhere
        return grid(sp['Arch_Liner_' + q], nu, nv, mat='trim', tint=tint, out='in:%f,.7,.36' % c[0], xf=xf)

    def floor(far=False):
        r = [(.94, .35), (.80, .60), (.55, .78), (.45, .47), (-.45, .47), (-.50, .80), (-2.25, .80), (-2.30, .62), (-3.20, .62), (-3.25, .82), (-3.58, .80), (-3.78, .45)]      # narrow beside the wheels, as wide as the skin elsewhere
        if far: r = [(.94, .35), (.55, .78), (.45, .47), (-.45, .47), (-.50, .81), (-2.25, .81), (-2.30, .55), (-3.20, .55), (-3.25, .82), (-3.46, .86), (-3.61, .75), (-3.74, .45)]
        zf = lambda x: np.interp(-x, [-.95, -.45, -.44, .44, .45, 2.3, 3.2, 3.5, 3.8], [.34, .34, .32, .32, .292, .296, .355, .42, .47])      # just above the skin's lower edge, so seen from low behind it is a ceiling, not a floor
        if far: zf = lambda x: np.interp(-x, [-.95, -.45, .45, 2.3, 3.2, 3.5, 3.8], [.312, .300, .289, .296, .350, .385, .425])       # few corners: right at the lower edge
        p = grid(np.array([[(x, 0., zf(x)), (x, y, zf(x))] for x, y in r]), len(r) if far else 10, 2, name='Floor', mat='trim', tint=.006, out=(0, 0, 3)); p['centre'] = True; return p

    def level(lod):
        near = lod == 0; ribs = []; out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]
        tol, tolf = (.0016, .0024) if near else (.0026, .0034); edge = ROUND if near else FOLD; gapmin = .0044 if near else .0060
        fine = dict(tol=tol, h=.084, emax=.088, rings=edge); rest = dict(tol=.0026 if near else .003, h=.125 if near else .15, emax=.14 if near else .17, rings=FOLD)

        def P(key, mat=None, tint=None, base=rest, **k):
            s = sp[key]; k = dict(base, **k); k.setdefault('gap', max(s['gap'], gapmin) if s['gap'] > .0015 else s['gap']); p = panel(s, mat=mat, tint=tint, **k); return add(p)

        def G(key, nu, nv, mat, tint=None, **k): return add(grid(sp[key], nu, nv, mat=mat, tint=tint, **k))
        crease = [(np.c_[hs, g['creasez'](hs)], (-.0065, .0065) if near else (-.007, .007)) for hs in [np.linspace(s_of(-.02), s_of(-3.2), 200)]]
        # ── painted skin ──
        P('Wing', base=fine, wide=.004, blur=.02, rings=FOLD)
        P('Door_Front', base=dict(fine, rings=FOLD), creases=crease, mark=DOOR_L, hrings=FLAT, hgap=-.004); P('Door_Rear', base=dict(fine, rings=FOLD), creases=crease, hrings=FLAT, hgap=-.004)
        P('Hood', base=dict(fine, rings=FOLD), mark=HOOD, wide=.004)
        P('Nose', emax=.26, h=.2 if near else .2, wide=.004, blur=.035, blurall=True)
        P('Quarter', emax=.18, h=.09 if near else .13, wide=.004, blur=.07, blurall=True, calm=True, creases=crease if near else None)
        P('Side_Upper', h=.22 if near else .3, emax=.26 if near else .34); P('Roof', h=.32, emax=.34)
        # The tailgate has a sharp ledge under the badge (3 cm deep, 1 cm high) and the bumper a shelf that comes 5 cm out: without rows of points there the faces ran straight through them, up to 3 cm off, and the tail looked dented.
        ledge = np.array([(L - .37, .966), (L - .325, .983), (L - .01, .983)]); shelf = np.array([(L - .52, .640), (L - .44, .622), (L - .01, .616)])
        P('Tailgate', emax=.24, h=.115 if near else .19, wide=.004, blur=.09, blurall=True, creases=[(ledge, (-.0115, .0095)), (np.array([(L - .42, 1.055), (L - .01, 1.060)]), (0.,))], calm=True); P('Bumper_Rear', emax=.24, h=.120 if near else .19, wide=.003, blur=.09, blurall=True, creases=[(shelf, (0.,))], calm=True)
        # ── black plastic ──
        cl = dict(tint=CLAD, mat='trim', rings=FLAT, base=dict(rest, h=.28, tol=.005, emax=.3))
        # The fog lamp sits in a dish. On the big car the dish runs on behind the lamp's collar; here it ends at the collar's front ring, at
        # that ring's own twelve corners, and the collar starts at the very same points.
        ring_ = sp['Fog_Tunnel']['G']; ring_ = ring_[0 if np.ptp(ring_[0, :, 2]) > np.ptp(ring_[-1, :, 2]) else -1, ::8]; fh = LOW.inv(ring_); fc = fh.mean(0); deep = float(((LOW.ev(fh[:, 0], fh[:, 1]) - ring_) * LOW.normal(fh[:, 0], fh[:, 1])).sum(1).mean()); dish = sp['Clad_Front_0']['bump']; n_ = 12 if near else 8; t = np.arange(n_) * 2 * np.pi / n_
        fogs = dict(sp['Clad_Front_0'], bump=lambda u, v: np.maximum(dish(u, v), -deep), holes=[fh], gap=0.); add(panel(fogs, mat='trim', tint=CLAD, name='Clad_Front_0', hrings=FLAT, gap=-.014, hgap=0, off=-.0035, wide=.005, blur=.03, blurall=True, rings=FLAT, h=.26, tol=.0034, emax=.3, pts=fc + .118 * np.c_[np.cos(t), np.sin(t)])); front = evaluator(fogs, -.0035)[0](fh)
        P('Lip_Front', **dict(cl, base=dict(rest, h=.2, tol=.0028), tint=.014, rings=((0, 0, 0, 1.), (0, .055, .9, .2))), gap=-.003)
        P('Clad_Door_F', **cl, mark=DOOR_L, gap=-.006); P('Clad_Door_R', **cl, gap=-.006); P('Clad_Foot', **cl, gap=-.006); P('Sill', **dict(cl, base=dict(rest, h=.22, tol=.004)))
        P('Clad_Rear', **dict(cl, base=dict(rest, h=.26, tol=.0034, emax=.3)), gap=-.014, hgap=0, off=-.0035, wide=.004, blur=.04, blurall=True)
        # ── windows ──
        fr = dict(mat='gloss', tint=GLOSS, tol=.004 if near else .008, h=.3, rings=FOLD if near else FLAT, hrings=FLAT)
        P('Pillar_F', **fr, mark=DOOR_L); P('Pillar_R', **fr); P('Pillar_Q', **fr)
        gl = dict(mat='glass', rings=FLAT, h=.28, emax=.32, tol=.003, gap=-.02, off=-.0045)
        P('Glass_Front', **gl, mark=DOOR_L); P('Glass_Front_Vent', **gl, mark=DOOR_L); a = P('Glass_Rear', **gl); a['alpha'] = 1.3; P('Glass_Rear_Fixed', **gl); a = P('Glass_Quarter', **gl); a['alpha'] = 1.3
        P('Windscreen', **gl); a = P('Glass_Tailgate', **dict(gl, off=-.0085)); a['alpha'] = 1.3; tuck(next(p for p in out if p['name'] == 'Tailgate'), [a], .003, .05)       # its foot goes in behind the tailgate, which is a little hollow there
        ch = dict(mat='chrome', tint=CHROME, h=.5, emax=.26 if near else .5, tol=.0022 if near else .005, off=.0048 if near else .0055, rings=((.0022, .0, .25, 1.), (.0, .0060, .9, .7)) if near else ((0, 0, .15, 1.),))      # well proud of the black under it: both follow the curve in straight steps, and where the strip's dipped under the black's it broke up into dashes
        for i in range(4): P(f'Chrome_Window_{i}', **dict(ch, tol=.0013 if near and i == 3 else ch['tol']), mark=DOOR_L if i == 0 else 0)

        # ── lettering and badges: the model name in plain letters, a blank oval where the maker's mark would be ──
        # The big car stamps both of these on the left and mirrors them over (flipy): the word on the right doors, and the tailgate's, which stands right of the plate.
        flipped = lambda k: k.startswith(('Side_Name_R', 'Name_Outback'))
        def letter(k, t_):
            p = panel(sp[k], mat='chrome', tint=SILVER, tol=t_, h=.2, emax=.2, rings=FLAT, off=sp[k]['off'] + .0004, min_edge=.0015, deg=40, gap=0, hgap=0); return add(dict(mirrored(p), side=0) if flipped(k) else p)
        gate = next(p for p in out if p['name'] == 'Tailgate'); T = gate['V'][gate['F']]

        def lay(V, d):          # points moved back to d behind the tailgate as it is: its few corners cut across its curves, and what sits on it sank in
            y, z = np.abs(V[:, 1]), V[:, 2]; a, b, c = T[:, 0], T[:, 1], T[:, 2]; q = (b[:, 1] - a[:, 1]) * (c[:, 2] - a[:, 2]) - (b[:, 2] - a[:, 2]) * (c[:, 1] - a[:, 1])
            with np.errstate(all='ignore'): u = ((y[:, None] - a[:, 1]) * (c[:, 2] - a[:, 2]) - (z[:, None] - a[:, 2]) * (c[:, 1] - a[:, 1])) / q; v = ((b[:, 1] - a[:, 1]) * (z[:, None] - a[:, 2]) - (b[:, 2] - a[:, 2]) * (y[:, None] - a[:, 1])) / q
            x = np.where((u > -.001) & (v > -.001) & (u + v < 1.001), a[:, 0] + u * (b[:, 0] - a[:, 0]) + v * (c[:, 0] - a[:, 0]), 9.).min(1); V[:, 0] = np.where(x < 0, x - d, V[:, 0])
        for k in [k for k in sp if k.startswith('Name_Outback_')]: lay(letter(k, .0009 if near else .002)['V'], .0022)
        for k in [k for k in sp if k.startswith('Side_Name_')]: letter(k, .0007 if near else .0025)
        add(oval('Badge_Rear', TailS(), (0., 1.0635), .075, .036, .006, near))
        add(oval('Badge_Front', sp['Grille_Frame']['S'], (0., .79), .080, .040, .008, near))
        pt = sp['Plate']; add(panel(dict(pt, holes=[], off=.004), mat='trim', tint=(.72, .73, .74), tol=.002, h=.4, emax=.5, rings=FLAT, name='Plate'))
        for k in [k for k in sp if k.startswith('Plate_No_')]: add(panel(sp[k], mat='trim', tint=(.02, .03, .10), tol=.0012 if near else .003, h=.2, emax=.2, rings=FLAT, off=.0065, min_edge=.002, deg=40, gap=0, hgap=0))
        # ── face: grille, intake, fog lamp ──
        fr_ = sp['Grille_Frame']; inn = np.asarray(fr_['holes'][0])
        add(panel(fr_, mat='chrome', tint=CHROME, tol=.002 if near else .004, h=.16, emax=.2, rings=FOLD, gap=0, hgap=0, name='Grille_Frame'))
        add(panel(dict(fr_, poly=np.array(biggest(Polygon(fr_['poly']).buffer(.006)).exterior.coords)[:-1], holes=[]), mat='trim', tint=DARK, tol=.004, h=.16, emax=.2, rings=FLAT, off=-.030, gap=0, name='Grille_Dark'))
        # two dark slats, and the chrome wing with its slot on either side of the badge
        for i in (0, 1): G(f'Slat{i}_Bar', 8 if near else 5, 4 if near else 3, 'trim', SLAT, out='in:3,.3,.7')
        w_ = dict(tol=.0014 if near else .003, h=.2, emax=.2, gap=0, deg=24)
        add(panel(sp['Wing_Chrome'], mat='chrome', tint=CHROME, rings=((0, 0, 0, 1.), (0, .016, .8, .5)), hrings=((0, 0, 0, 1.), (0, .006, .8, .5)), hgap=0, **w_)); add(panel(sp['Wing_Slot'], mat='trim', tint=DARK, rings=FLAT, off=-.0045, **w_))
        if near:
            for k in ('Grille_Rib_01', 'Grille_Rib_11', 'Grille_Rib_21', 'Grille_Rib_00', 'Grille_Rib_10', 'Grille_Rib_20'): V = sp[k]['G']; a_ = V[0, 0] if V[0, 0][0] > V[0, -1][0] else V[0, -1]; e_ = V[-1, 0] if V[-1, 0][0] > V[-1, -1][0] else V[-1, -1]; ribs.append((a_, e_))
        # the mouth: floor, roof and ends close it back to the dark at its rear, or the road shows between the bars and over the lip
        G('Intake_Back', 2, 8, 'trim', DARK, out='dir:1,0,0'); G('Intake_Floor', 5, 2, 'trim', MOUTH, out='up'); G('Intake_Roof', 5, 2, 'trim', MOUTH, out='dir:0,0,-1'); G('Intake_Side', 4, 2, 'trim', MOUTH, out='in:1.5,-1,.44')
        q = np.array([(.800, .330, .345), (.775, .580, .345), (.775, .580, .465), (.800, .330, .465)]); add(raw('Intake_End', 'trim', q, facing(q, [(0, 1, 2), (0, 2, 3)], np.tile([1., 0, 0], (4, 1))), N=np.tile([1., 0, 0], (4, 1)), tint=.004, flat=False))      # behind the sharp lower corners of the mouth
        for i in (0, 1): G(f'Intake_Slat{i}', 8 if near else 5, 3, 'trim', .02, out='dir:1,0,0')
        for i in range(6 if near else 0): ribs.append((sp[f'Intake_Up{i}']['G'][0, 0], sp[f'Intake_Up{i}']['G'][-1, 0]))
        if ribs:
            V = np.concatenate([[a_ - [.004, .0022, 0], a_ + [-.004, .0022, 0], e_ + [-.004, .0022, 0], e_ - [.004, .0022, 0]] for a_, e_ in ribs]); add(raw('Rib', 'trim', V, facing(V, [(4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 3) for i in range(len(ribs))], np.tile([1., 0, 0], (len(V), 1))), N=np.tile([1., 0, 0], (len(V), 1)), tint=.012, flat=False))
        # fog lamp: every ring on the same twelve corners as the hole in the bumper
        fk = dict(iv=np.arange(0, 96, 8), out='in:2,2.4,.42'); case = sp['Fog_Case']['G']; case = case[-1 if np.ptp(case[-1, :, 2]) > np.ptp(case[0, :, 2]) else 0, ::8]; add(grid(np.stack([np.r_[front, front[:1]], np.r_[case, case[:1]]]), 2, 13, name='Fog_Tunnel', mat='trim', tint=MOUTH, out='in:%f,%f,%f' % tuple(front.mean(0) * 2 - case.mean(0)))); G('Fog_Case', 2, 0, 'trim', MOUTH, **fk)
        if near: G('Fog_Refl', 3, 0, 'chrome', .85, **dict(fk, iv=np.arange(0, 360, 30))); G('Fog_Lens', 3, 0, 'glass', None, **fk)
        else: G('Fog_Lens', 2, 0, 'chrome', .7, **dict(fk, xf=lambda G: G.mean((0, 1)) + (G - G.mean((0, 1))) * 1.08))
        # ── headlamp ──
        lens = sp['HL_Lens']; mask = sp['HL_Mask']; pr = LOW.inv(sp['HL_Proj_Lens']['G'].reshape(-1, 3).mean(0)[None])[0]
        add(panel(lens, holes=[np.asarray(h) for h in mask['holes']] if near else [], mat='gloss', tint=.012, tol=.0032 if near else tol, h=.26, emax=.3, rings=((0, 0, 0., 1.), (0, .016, .9, .3)), hrings=((0, 0, 0., 1.), (0, .026, .9, .4)), off=-.0045, gap=-.002, hgap=0, chart='Headlamp', name='Headlamp_Mask'))
        lf = dict(tol=.0014 if near else .0018, h=.2, emax=.12, rings=FLAT); lo = -.0012
        for k in ('HL_DRL_Bar', 'HL_DRL2_Bar'):
            bar = Polygon(ribbon(k, 1, -2)).buffer(0)
            if bar.area > 1e-6: add(panel(on(np.array(biggest(bar).exterior.coords)[:-1]), mat='lamp_drl', tint=(.93, .96, 1.), off=lo, name=k, **lf))
        add(panel(on(sp['HL_Amber']['poly']), mat='lamp_ind', tint=AMBER, off=lo, name='HL_Amber', **lf))
        ck = sp['HL_Cheek']; add(panel(on(LOW.inv(ck['S'].ev(ck['poly'][:, 0], ck['poly'][:, 1]))), mat='trim', tint=(.80, .81, .82), off=lo, name='HL_Cheek', **lf))      # the white upright beside the lamp
        if near:
            for k in ('HL_Refl_U_Wall', 'HL_Refl_L_Wall'): G(k, 2, 16, 'chrome', .85, out='in:3,1.2,.8')
            G('HL_Shell_Wall', 2, 24, 'gloss', .010, out='in:3,1.2,.8')
            for k in ('HL_Shell_Floor',): add(panel(sp[k], mat='gloss', tint=.008, tol=.004, h=.2, emax=.2, rings=FLAT, gap=0))
            for k in ('HL_Refl_U_Floor', 'HL_Refl_L_Floor'): add(panel(sp[k], mat='chrome', tint=.9, tol=.002, h=.2, emax=.1, rings=FLAT, gap=0))
            p = G('HL_Bar', 4, 4, 'trim', (.50, .51, .52), out='in:3,1.2,1.2'); p['N'] = unit(p['N'] * [.5, .5, .15] + [.8, .5, 0])       # all of it looks out of the lamp, or snow lay on its corners in white specks
            G('HL_Proj_Shroud', 2, 12, 'gloss', .016, out='in:3,1.2,.8'); G('HL_Proj_Ring1', 2, 12, 'chrome', .55, out='in:3,1.2,.8'); G('HL_Proj_Lens', 3, 8, 'lamp_head', (.80, .84, .88), sv=None, out=(.2, .55, .78))
        else:
            t = np.linspace(0, 2 * np.pi, 10, endpoint=False); add(panel(on(np.c_[pr[0] + .034 * np.cos(t), pr[1] + .031 * np.sin(t)]), mat='lamp_head', tint=(.62, .66, .7), off=lo, name='HL_Proj', tol=.002, h=.2, emax=.1, rings=FLAT, deg=80))
        # ── tail lamps: dark red lens, the lit shapes laid in it ──
        tk = dict(mat='lamp_tail', tint=REDDARK, h=.2, emax=.22, rings=FOLD, off=.004)
        P('Tail_Lens_B', **tk); P('Tail_Lens_H', **tk); lt = dict(tol=.0018, h=.2, emax=.11, rings=FLAT)
        for k, m_, t_ in (('Tail_Stop', 'lamp_brake', REDHOT), ('Tail_Blade', 'lamp_tail', RED), ('Tail_C_Floor', 'lamp_tail', RED), ('Tail_C2_Floor', 'lamp_tail', RED)):
            add(panel(on(sp[k]['poly']), mat=m_, tint=t_, off=.0085, name=k, **lt))
        add(panel(on(sp['Tail_Clear_H']['poly']), mat='lamp_rev', tint=(.62, .63, .64), off=.0030, name='Rev', **lt)); add(panel(on(sp['Tail_Clear_B']['poly']), mat='lamp_ind', tint=(.62, .60, .57), off=.0030, name='Turn_Rear', **lt))        # both clear, as on the real one: the amber is in the bulb
        add(panel(on(sp['Reflector']['poly'], bump=sp['Clad_Rear']['bump']), mat='trim', tint=RED, off=.0010, name='Refl_Red', tol=.0016 if near else .003, h=.2, emax=.14, rings=((0, 0, 0, 1.), (0, .016, .8, .6)), gap=-.002, hgap=0))      # over the edge of its hole, with a rim that runs back through it
        for k in ('Tail_Back_B_Floor', 'Tail_Back_H_Floor'): add(panel(sp[k], mat='trim', tint=DARK, off=-.03, tol=.006, h=.25, emax=.3, rings=FLAT, gap=0))
        G('Brake_Lamp_High', 3, 5, 'lamp_brake', REDHOT, out=(-3.36, .05, 1.52), name='Brake_Lamp_High')
        # ── spoiler: painted top out of the back edge of the roof, its joint, the black lip, the hollow under it and the fins at its ends ──
        su_ = dict(iu=(0, 14, 28, 42, 55, 66, 74, 80, 85, 89) if near else (0, 24, 48, 66, 78, 89))       # paint and lip on the same columns, or the black stood out over the paint between them
        G('Spoiler_Top', 0, 4 if near else 3, 'paint', out='up', **su_); G('Spoiler_Seam', 7 if near else 5, 3 if near else 2, 'paint', out=(-3.0, .3, 1.3)); G('Spoiler_Edge2', 0, 2, 'trim', FIN, out='dir:-1,0,0', **su_)
        G('Spoiler_Under', 8 if near else 5, 4 if near else 3, 'trim', FIN, out='dir:-1,0,-.4'); G('Spoiler_Blade', 7 if near else 5, 3, 'trim', FIN, out=(-3.1, .3, 1.35)); G('Spoiler_Corner', 7 if near else 5, 4 if near else 3, 'trim', FIN, out='dir:-1,0,-.3')
        # ── handles, mirrors, wipers, rails ──
        for q, m_, xq in (('F', DOOR_L, -1.44), ('R', 0, -2.44)):
            G('Handle_Cup_' + q, 3, 10 if near else 7, 'paint', mark=m_, occ=.8, out='in:%f,3,1.2' % xq); G('Handle_Bar_' + q, 6 if near else 4, 5 if near else 4, 'paint', mark=m_, out=(xq, .6, .9))
        mc = (-.75, .89, 1.10)
        G('Mirror_Cap', 6 if near else 5, 6 if near else 5, 'paint', mark=DOOR_L, out=mc); G('Mirror_Under', 6 if near else 4, 5, 'gloss', GLOSS, mark=DOOR_L, out=mc)
        G('Mirror_Glass', 2, 10, 'chrome', .8, mark=DOOR_L, out=(0, .89, 1.11)); G('Mirror_Foot', 3, 8, 'gloss', GLOSS, mark=DOOR_L); G('Mirror_Bezel', 3 if near else 2, 10, 'gloss', GLOSS, mark=DOOR_L)
        G('Scuttle', 3, 9 if near else 5, 'trim', .014, out='up')
        sp['Roof_Rail']['closev'] = True; sp['Cross_Bar']['closev'] = True
        G('Roof_Rail', 14 if near else 8, 6 if near else 5, 'trim', .03); G('Cross_Bar', 5, 5 if near else 4, 'trim', .03)
        for q in 'LR':
            G(f'Wiper{q}_Rubber', 5, 3, 'trim', RUBBER); G(f'Wiper{q}_Arm', 4, 4, 'trim', .016)
            if near: G(f'Wiper{q}_Spine', 5, 4, 'trim', .016)
        G('RWiper_Arm', 6 if near else 3, 4 if near else 3, 'trim', .016); G('RWiper_Rubber', 3, 3, 'trim', RUBBER)
        # ── the dark structure behind every gap, wheel arches, floor ──
        for k, o_ in (('Inner_Door', (-1.41, 0, .65)), ('Inner_Wing', (-.13, 0, .84))): G(k, 5, 3, 'trim', .002, out=o_)
        G('Engine_Lid', 4, 4, 'trim', .004, out='up')
        for q in 'FR': add(liner(q, 11 if near else 10, 4, .006, 1.05, .045))
        add(floor()); G('Load_Cover', 4, 3, 'interior', .02, out='up')
        # ── cabin ──
        se = lambda a, b: (a, b) if near else (a, max(b - 1, 6))
        for k, a_, b_ in (('Seat_Base', 5, 8), ('Seat_Back', 6, 8), ('Headrest', 5, 6), ('Rear_Base', 4, 7), ('Rear_Back', 4, 7), ('Rear_Headrest', 4, 5), ('Rear_Headrest.2', 4, 5)):
            c = sp[k]['G'].reshape(-1, 3); G(k, *se(a_, b_), 'seat', SEAT, out=(c.max(0) + c.min(0)) / 2, name=k.replace('.2', '_C'))
        G('Armrest', 5, 6, 'seat', SEAT, out=(-1.38, 0, .6))
        G('Dash_Top', 6 if near else 5, 5, 'interior', .022, out='up'); G('Dash_Front', 5 if near else 3, 4, 'interior', (.10, .10, .10), out='in:-1.6,0,1.2')
        G('Headlining', 6 if near else 4, 5 if near else 3, 'interior', LIGHT, out='in:-1.6,0,.8')
        for k, t_ in (('Side_Lining', 0), ('Pillar_B_Lining', 0)):
            add(panel(sp[k], mat='interior', tint=LIGHT, tol=.008, h=.3, emax=.32, rings=FLAT, flip=True, gap=0, hgap=0, name=k))
        xs = sp['Door_Trim_Top']['G'][:, 0, 0]; k = int(np.abs(xs + 1.58).argmin())
        for q, nv, t_ in (('Top', 4 if near else 2, .02), ('Mid', 2, (.10, .10, .10)), ('Low', 2, .02)):
            G('Door_Trim_' + q, 7 if near else 4, nv, 'interior', t_, su=slice(0, k + 1), out='in:-1.6,0,.9', mark=DOOR_L, name=f'Trim_{q}_F'); G('Door_Trim_' + q, 5 if near else 3, nv, 'interior', t_, su=slice(k, None), out='in:-1.6,0,.9', name=f'Trim_{q}_R')
        def sill(G):       # the carpet runs up to the foot of the door trim: between the two one saw the road, beside the front seats
            G = G.copy(); k = (G[:, -1, 0] < -.5) & (G[:, -1, 0] > -2.3); G[k, -1, 1] = .805; G[k, -1, 2] = np.interp(-G[k, -1, 0], [.5, 1.57, 2.3], [.515, .590, .655]); return G
        G('Carpet', 6 if near else 3, 3, 'interior', .012, out='up', xf=sill, iv=(0, 4, 5)); G('Tail_Trim', 7 if near else 4, 3 if near else 2, 'interior', .02, out='in:-1.6,0,1.1')
        G('Wheel_Rim', 12, 4, 'interior', .018, out=None); G('Console', 5, 6, 'interior', .016)
        if near:
            for k in ('Cluster', 'Stack_Glass'): add(panel(sp[k], mat='gloss', tint=.012, tol=.003, h=.4, emax=.4, rings=FOLD))
            add(panel(sp['Stack_Frame'], mat='chrome', tint=.5, tol=.003, h=.4, emax=.4, rings=FLAT)); G('Room_Mirror', 5, 6, 'interior', .012)
            for k in ('Spoke_Side', 'Spoke_Side.2', 'Spoke_Low'): G(k, 3, 4, 'interior', .03, name=k)
        else: G('Room_Mirror', 3, 4, 'interior', .012)
        if near:       # the black strip over the plate that one lifts the tailgate by; it carries its own shade and sits on a spare spot of the sheet
            y = np.array([0, .060, .112, .150, .230, .315]); G_ = np.stack([LOW.ev(L - y, np.full(6, .969)) + LOW.normal(L - y, np.full(6, .969)) * a + [0, 0, b] for a, b in ((-.006, .013), (.0250, .003))]); G_[:, 0, 1] = 0
            V = G_.reshape(-1, 3); lay(V, np.repeat([-.002, .023], 6)); q = next(p for p in out if p['name'] == 'Spoiler_Corner'); add(raw('Lid_Handle', 'trim', V, facing(V, [f for i in range(5) for f in ((i, i + 1, i + 7), (i, i + 7, i + 6))], np.tile([-.6, 0, .8], (12, 1))), N=np.r_[np.tile([-.3, 0, .95], (6, 1)), np.tile([-.95, 0, .3], (6, 1))], UV=np.tile(q['UV'].mean(0), (12, 1)), chart='Spoiler_Corner', tint=.010, flat=False))
        return [eased(p) for p in out]
    # ── the wheel: X forward, Y outward, Z up, hub at the origin ──
    def wheel(lod):
        out = []; add = out.append; SC = 1.012; k = np.array([SC, 1., SC]); seg = (40, 24, 12)[lod]; ALLOY = (.60, .605, .615)
        # The rubber starts under the metal lip (SC * .2277 across, .0875 to .092 out). Tire, lip and face have their corners at the
        # same angles: with different ones the two ran in and out of one another and the rim's edge was a saw.
        half = {0: [(.2262, .0825), (.2335, .0918), (.2450, .1041), (.2700, .1127), (.2880, .1140), (.3130, .1103), (.3320, .1028), (.3475, .0912), (.3560, .0700)],
                1: [(.2262, .0825), (.2450, .1041), (.2880, .1140), (.3320, .1028), (.3560, .0700)]}

        def inner(r, y, n):          # a plain dark disc across the inner side: seen from behind it is a wheel, not a hoop, and nobody looks through it at the road
            t = np.linspace(0, 2 * np.pi, n, endpoint=False); q = np.c_[r * np.cos(t), np.full(n, y), r * np.sin(t)]; return raw('Inner', 'tire', q, [(0, i, i + 1) for i in range(1, n - 1)], N=np.tile([0, -1., 0], (n, 1)), mirror=False, tint=.010, flat=False)
        if lod < 2:
            h_ = half[lod]; prof = (h_ + [(.3620, 0.)] + [(r, -y) for r, y in half[1][::-1]])[::-1]        # the side toward the car is under the car: coarse
            add(lathe(prof, seg, 'Tyre', 'tire', smooth=30 if lod == 0 else 45, tint=.014, chart='tyre'))
            if lod == 0: add(sidewall([('GRIPWELL CALAMITY', 0.), ('225/65 R17', np.pi)], .2755, h_))        # a made-up brand, as on the other cars
        else:
            add(lathe([(.2210, .0860), (.2880, .1140), (.3620, .0500), (.3620, -.1140)][::-1], seg, 'Tyre', 'tire', smooth=60, tint=.014, chart='tyre'))
            add(lathe([(.2322, .0870), (.2150, .0880)][::-1], 12, 'Lip', 'rim', tint=ALLOY, smooth=80, flip=True)); r_ = .226; V = [(0., .075, 0.)]; F = []
            for c in g['ANG']: V += [(.05 * np.cos(c + s_), .076, .05 * np.sin(c + s_)) for s_ in (-.63, .63)] + [(r_ * np.cos(c + s_), .091, r_ * np.sin(c + s_)) for s_ in (-.29, .29)]
            for i in range(5): b = 1 + 4 * i; F += [(0, b + 1, b), (b, b + 1, b + 3), (b, b + 3, b + 2)]
            V = np.array(V); F = np.array(F); f = V[F]; w = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])[:, 1] < 0; F[w] = F[w][:, ::-1]
            add(raw('Spokes', 'rim', V, F, N=np.tile([0, 1., 0], (len(V), 1)), mirror=False, tint=ALLOY, flat=False)); t_ = np.linspace(0, 2 * np.pi, 12, endpoint=False); q = np.c_[.222 * np.cos(t_), np.full(12, .066), .222 * np.sin(t_)]; F = np.array([[0, i + 1, i] for i in range(1, 11)]); add(raw('Well', 'tire', q, F, N=np.tile([0, 1., 0], (12, 1)), mirror=False, tint=.02, flat=False))
            add(inner(.362, -.1140, 12)); return out
        near = lod == 0; fc = sp['Wheel_Face']; hs = fc['holes'][:10]; a = np.arange(seg) * 2 * np.pi / seg; a = np.c_[np.cos(a), np.sin(a)] * .2260
        add(panel(dict(fc, poly=a, holes=hs, mirror=False), deg=8 if near else 14, mat='rim', tint=ALLOY, tol=.0016 if near else .0058, h=.055 if near else .070, emax=.075 if near else .10, min_edge=.003, gap=-.001, hgap=0, rings=FLAT, hrings=((0, 0, 0, 1.), (0, .008, .9, .8)), wide=.0025, blur=.007, blurall=True, name='Face'))
        q = out[-1]; w = q['N'][:, 1] > .64; q['N'][w] = unit(q['V'][w] * [.5, 0, .5] + [0, 1., 0])       # one even, slightly hollow face: rounded toward every slot, with so few corners it looked like melted wax
        add(lathe([(.2235, .0800), (.2277, .0880), (.2272, .0930), (.2250, .0934)] if near else [(.2235, .0800), (.2277, .0890), (.2250, .0934)], seg, 'Lip', 'rim', tint=ALLOY, smooth=80, flip=False)); low = lambda G: np.where([False, True, False], np.minimum(G, .068), G)      # the barrel's front ring stays under the face; it ends behind the shield, which nobody can look past
        add(grid(sp['Wheel_Barrel'], 20 if near else 11, 0, iv=(0, 4, 8) if near else (0, 8), xf=low, mat='rim', tint=.22, name='Barrel', out='in:0,.0,0', occ=.7))
        add(lathe([(.0001, .024), (.158, .024), (.158, .000)][::-1], 18 if near else 8, 'Disc', 'rim', tint=.30)); add(lathe([(.0840, .024), (.0800, .044), (.0001, .044)], 9 if near else 5, 'Hat', 'trim', tint=.06, flip=False))
        add(lathe([(.2140, -.030), (.0001, -.032)][::-1], 14 if near else 8, 'Shield', 'trim', tint=.004, flip=True)); add(grid(sp['Caliper'], 5 if near else 3, 5 if near else 4, xf=lambda G: np.where([False, True, False], np.minimum(G, .034), G), mat='trim', tint=.10, out=(0, -.02, 0)))
        add(lathe([(.0300, .0700), (.0275, .0732), (.0001, .0743)], 12 if near else 7, 'Cap', 'gloss', tint=.02, smooth=80)); add(inner(.2370, -.0850, 16 if near else 12))
        if near:
            for i, a in enumerate(g['ANG']): add(lathe([(.0105, .062), (.0100, .0700), (.0001, .0712)], 6, f'Lug_{i}', 'chrome', c=(.055 * np.cos(a), 0, .055 * np.sin(a)), tint=.5, chart='Lug', smooth=30))
        for p in out[1:]: p['V'] = p['V'] * (k if p['name'] in ('Face', 'Lip', 'Barrel', 'Cap') or p['name'].startswith('Lug') else 1.)
        return out

    # ── the phone level: closed skins cut into materials, no gaps, no cabin ──
    def far():
        from shapely.ops import unary_union
        out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]; PG = lambda k: Polygon(sp[k]['poly']).buffer(0); U = lambda b, *ks: unary_union([PG(k).buffer(b) for k in ks]).buffer(-b * .8)
        ends = lambda q: (q[:, 0] < 1.5e-3) | (q[:, 0] > L - 1.5e-3); clamp = lambda q: q.intersection(box(0, 0, L, 3)); rib = lambda k, b=0.: biggest(Polygon(ribbon(k)).buffer(0).buffer(b))
        painted = ('Nose', 'Wing', 'Door_Front', 'Door_Rear', 'Quarter', 'Bumper_Rear', 'Tailgate', 'HL_Lens', 'Tail_Lens_B', 'Tail_Lens_H', 'Reflector')
        black = ('Clad_Front_0', 'Lip_Front', 'Clad_Door_F', 'Clad_Door_R', 'Clad_Foot', 'Sill', 'Clad_Rear')
        # the grille in one sheet with the nose: bright frame, dark mesh, the two wings that run from the badge to the frame, two slats
        fr_ = sp['Grille_Frame']; front = box(0, 0, 3, 3); hole = Polygon(fr_['holes'][0]).buffer(0).intersection(front); gall = Polygon(fr_['poly']).buffer(0).intersection(front); ring = gall.difference(hole)
        bar = lambda x0, x1, z0, z1, dz=0.: Polygon([(x0, z0), (x1, z0 + dz), (x1, z1 + dz), (x0, z1)]).intersection(hole)
        # cut to the car's half last: rounded off after that, the corner in the middle of the tailgate went missing and with it a wedge of the tailgate
        whole = clamp(unary_union([U(.010, *painted, *black), gall.buffer(.004), box(-.05, .30, .62, .64), PG('Nose').buffer(.030).intersection(box(.36, .80, .80, 1.1))]).buffer(.02).buffer(-.02)); whole = Polygon(biggest(whole).exterior); hs = np.linspace(s_of(-.02), s_of(-3.2), 60); cz = g['creasez']
        mouth = whole.difference(unary_union([PG(k).buffer(.004) for k in painted + black] + [gall.buffer(.004)])).intersection(box(0, 0, .66, .56)); mouth = biggest(mouth) if not mouth.is_empty else mouth
        stop = PG('Tail_Stop').buffer(.003); tails = unary_union([PG('Tail_Lens_B').buffer(.004), PG('Tail_Lens_H').buffer(.004)]).buffer(-.002)
        areas = [('HL_DRL', rib('HL_DRL_Bar', .004), 'lamp_head', (.88, .91, .95)), ('HL_Amber', PG('HL_Amber'), 'lamp_ind', AMBER), ('Headlamp', PG('HL_Lens'), 'gloss', .012),
                 ('Wing_Chrome', bar(.04, .5, .764, .797), 'chrome', CHROME), ('Grille_Slat', unary_union([bar(0, .5, .704, .722, .010), bar(0, .5, .656, .672, .010)]), 'trim', .05), ('Grille', ring, 'chrome', CHROME), ('Grille_Mesh', hole, 'trim', DARK), ('Intake', mouth, 'trim', .006), ('Fog', Polygon(LOW.inv(sp['Fog_Lens']['G'].reshape(-1, 3).mean(0)[None])[0] + .046 * np.c_[np.cos(t_ := np.arange(5) * 2 * np.pi / 5), np.sin(t_)]), 'trim', (.62, .63, .64)),
                 ('TAIL_S1', stop, 'lamp_brake', REDHOT), ('Rev', PG('Tail_Clear_H'), 'lamp_rev', (.62, .63, .64)), ('TAIL_L', tails, 'lamp_tail', REDDARK), ('Refl_Red', PG('Reflector'), 'trim', RED), ('Clad', unary_union([U(.012, *black).buffer(.002), whole.difference(whole.buffer(-.02)).intersection(box(0, 0, L, .44))]), 'trim', CLAD)]       # with the lowest rim: a thread of paint showed under the black
        t_ = np.linspace(L - .36, L, 20); rows = [np.c_[hs, cz(hs)], np.c_[hs, cz(hs) - .16], np.c_[hs, .44 + 0 * hs], np.c_[t_, .996 + 0 * t_], np.c_[t_, .982 + 0 * t_], np.c_[np.linspace(L - .60, L, 30), np.full(30, .635)]]       # the last three: both edges of the ledge under the badge and the step down to the bumper
        F_ = dict(rings=FLAT, h=.42, emax=.60, tol=.0055, min_edge=.02, blur=.02, blurall=True, wide=.006); top = dict(F_, tol=.0068, gap=-.014)
        hood = add(panel(sp['Hood'], mat='paint', **top)); q = hood['V']; q = q[(q[:, 0] > .60) & (q[:, 1] > .1)]       # the corners of its front edge: the skin gets points there too, and tuck() lays them just under it
        skin = add(regions(LOW, whole, areas, ('paint', None), lines=rows, pts=LOW.inv(q), h=.62, blur=.08, tol=.0174, emax=.8, open_=ends))
        side = add(panel(sp['Side_Upper'], mat='paint', **dict(top, tol=.0110))); roof = add(panel(sp['Roof'], mat='paint', **top)); glass = {k: add(panel(sp[k], mat='glass', **dict(F_, gap=g_, off=0., tol=.0100))) for k, g_ in (('Windscreen', -.012), ('Glass_Tailgate', -.030))}
        tuck(roof, [glass['Windscreen']], .001); tuck(side, [glass['Windscreen'], glass['Glass_Tailgate']], .002); tuck(skin[0], [glass['Glass_Tailgate']], .002)
        # The spoiler grows out of the back edges of the roof and of the upper side: it starts at their own points (same place, same
        # normal, so no line of daylight can open between them), runs to the big car's back edge, drops straight from there as the
        # black back face to where that meets the rear glass, and its ends lie on the back edge of the upper side again.
        a = np.nonzero(roof['V'][:, 0] < -3.1)[0]; a = a[np.argsort(roof['V'][a, 1])]; b = np.nonzero((side['V'][:, 0] < -3.115) & (side['V'][:, 2] > 1.42))[0]; b = b[np.argsort(side['V'][b, 1])]; b = b[side['V'][b, 1] > roof['V'][a[-1], 1]]
        T_ = sp['Spoiler_Top']['G']; iu = (0, 26, 52, 66, 80, 89); lip = T_[iu, -1]; Nl = unit(np.c_[np.full(6, -.55), .5 * np.linspace(0, 1, 6) ** 2, np.ones(6)]); A = np.r_[roof['V'][a], side['V'][b]]; NA = np.r_[roof['N'][a], side['N'][b]]; V = np.r_[A, lip]; N = np.r_[NA, Nl]; i = j = 0; F = []; n = len(A)
        while i < n - 1 or j < 5:       # a strip between two rows of unequal length, stepping where the row across lies further behind
            if j == 5 or (i < n - 1 and A[i + 1, 1] <= lip[j + 1, 1]): F.append((i, i + 1, n + j)); i += 1
            else: F.append((i, n + j + 1, n + j)); j += 1
        k = side['V'][:, 2].argmax(); V = np.r_[V, side['V'][k:k + 1]]; N = np.r_[N, side['N'][k:k + 1]]; F.append((len(a) - 1, len(a), len(V) - 1))       # the small corner between roof, upper side and spoiler, at the end of the rail
        V[np.abs(V[:, 1]) < 1e-6, 1] = 0; add(dict(raw('Spoiler', 'paint', V, facing(V, F, N), N=N, flat=False), centre=True))
        low = np.array([sp['Spoiler_Under']['G'][0, -1], sp['Spoiler_Under']['G'][28, -1], sp['Spoiler_Under']['G'][-1, -1], sp['Spoiler_Corner']['G'][-1, 7], sp['Spoiler_Corner']['G'][-1, 0]]); V = np.r_[lip, low]; N = unit(np.r_[np.c_[-np.ones(6), np.linspace(0, .5, 6), np.zeros(6)], np.c_[-np.ones(5), np.linspace(0, .5, 5), -.1 * np.ones(5)]])
        V[np.abs(V[:, 1]) < 1e-6, 1] = 0; N[V[:, 1] == 0, 1] = 0; add(dict(raw('Spoiler_Back', 'trim', V, facing(V, [(0, 1, 7), (0, 7, 6), (1, 2, 7), (2, 8, 7), (2, 3, 8), (3, 9, 8), (3, 4, 9), (4, 10, 9), (4, 5, 10)], N), N=N, tint=.008, flat=False), centre=True))
        # side windows: one sheet on the upper side, black round the panes, the bright line round the black (light gray plastic: so close to black a mirror shows the warm street in it)
        CANT = g['CANT']; inn = g['g']['inn']; DULL = .010
        onc = lambda k: Polygon(CANT.inv(sp[k]['S'].ev(sp[k]['poly'][:, 0], sp[k]['poly'][:, 1]))).buffer(0)
        panes = [('Glass_Front', biggest(onc('Glass_Front')), 'glass', None), ('Glass_Rear', biggest(unary_union([onc('Glass_Rear').buffer(.03), onc('Glass_Rear_Fixed').buffer(.03)]).buffer(-.03)), 'glass', None), ('Glass_Quarter', biggest(onc('Glass_Quarter')), 'glass', None)]        # the thin bar in the rear door is left out
        band = Polygon(inn.exterior).buffer(.024)       # it reaches in behind the painted skins round it: one could look between the two
        band = add(regions(CANT, band, panes + [('Band_Black', Polygon(inn.exterior).buffer(-.009), 'trim', DULL)], ('trim', (.44, .45, .46)), h=.6, tol=.0120, emax=.8, name='Band')); tuck(side, band, .001); tuck(hood, skin, .003)
        # The side glass leans in enough for deep snow to lie on it, and did so in uneven patches between the dark pillars; so did the step
        # in the tail under the plate. Real side windows stay clear.
        for p in band: p['N'] = shed(p, .25)['N']
        for p in skin: k = (p['V'][:, 0] < -3.45) & (p['V'][:, 2] < .75); p['N'][k] = shed(dict(p, N=p['N'][k]), .2, (-1., 0, 0))['N']
        # the nose starts at the very corners of the hood's front edge: a few millimeters behind them, one looked in between the two from below
        e = np.sort(np.concatenate([hood['F'][:, [0, 1]], hood['F'][:, [1, 2]], hood['F'][:, [2, 0]]]), 1); e, c = np.unique(e, axis=0, return_counts=True); e = hood['V'][e[c == 1]]; e = e[(e[:, :, 0] > .10).all(1)]; a, b = e[:, 0], e[:, 1]; e = np.unique(e.reshape(-1, 3), axis=0)
        for p in skin:
            d = np.linalg.norm(p['V'][:, None] - e, axis=2); k = d.min(1) < .010; p['V'][k] = e[d[k].argmin(1)]
            for i in np.nonzero(~k)[0]:       # and what lies between two corners comes out to the edge itself
                w = p['V'][i] - a; t = np.clip((w * (b - a)).sum(1) / ((b - a) ** 2).sum(1), 0, 1); q = a + t[:, None] * (b - a); j = np.linalg.norm(p['V'][i] - q, axis=1).argmin()
                if np.linalg.norm(p['V'][i] - q[j]) < .012 and .02 < t[j] < .98: p['V'][i] = q[j] + [.001, 0, .001]
        # roof rail: both humps and the low stretch between them, open only underneath, its ends run out on the roof
        add(grid(dict(sp['Roof_Rail'], closev=False), 0, 0, iu=(0, 40, 160, 200, 300, 340, 440, 495), iv=(0, 34, 40), mat='trim', tint=.03))
        for q in (oval('Badge_Front', sp['Grille_Frame']['S'], (0., .79), .080, .040, .010, False, n=8)[1], oval('Badge_Rear', TailS(), (0., 1.0635), .075, .036, .010, False, n=8)[1]):
            q['mat'] = 'trim'; e = [q['F'][i][q['F'][i] != 8] for i in range(8)]; q['F'] = np.array([(0, *f) for f in e if 0 not in f]); add(tidy(q))       # eight corners and no middle point
        # the plate: light, with a dark rim, or a white car would swallow it
        p = panel(dict(sp['Plate'], holes=[], off=.010), tol=.004, h=.4, emax=.5, rings=FLAT); q = p['V']; q = q[np.argsort(np.arctan2(q[:, 2] - q[:, 2].mean(), q[:, 1]))]; e = np.sign(q - q.mean(0)) * [0, .016, .014]; N = np.repeat(unit(p['N'].mean(0))[None], 8, 0)
        add(raw('Plate', 'trim', np.r_[q + e, q], facing(np.r_[q + e, q], [f for i in range(4) for j in [(i + 1) % 4] for f in ((i, j, 4 + j), (i, 4 + j, 4 + i))] + [(4, 5, 6), (4, 6, 7)], N), N=N, tint=np.array([(.02, .02, .022)] * 4 + [(.60, .61, .63)] * 4), mirror=False, flat=False))
        # The mirror: a closed six-cornered cup with a blunt nose, painted above, black below, dark glass. In the dashboard view the
        # game draws this level round the driver behind a plain cab, whose door panel stands .10 inside the car's width: nothing of
        # the mirror may be further in than that, or it hangs in the cab.
        c = np.array([.925, 1.116]); R = np.array([(1.026, 1.112), (.985, 1.180), (.848, 1.188), (.822, 1.112), (.846, 1.050), (.990, 1.058)]) - c; cup = lambda x, k: np.c_[np.full(6, x), c + R * k]; out_ = np.c_[np.zeros(6), unit(R)]
        V = np.r_[cup(-.858, 1.), cup(-.76, .92), [(-.650, *c)]]; N = np.r_[out_, unit(out_ + [.55, 0, 0]), [(1., 0, 0)]]
        for nm, ix, mat, t_ in (('Mirror_Cap', (0, 1, 2), 'paint', None), ('Mirror_Body', (3, 4, 5), 'gloss', GLOSS)):
            F = np.array([f for i in ix for j in [(i + 1) % 6] for f in ((i, i + 6, j + 6), (i, j + 6, j), (i + 6, 12, j + 6))]); f = V[F]; w = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * N[F].mean(1)).sum(1) < 0; F[w] = F[w][:, ::-1]; add(raw(nm, mat, V, F, N=N, tint=t_, flat=False))
        F = np.array([(0, i, i + 1) for i in range(1, 5)]); f = V[F]; F = F[:, ::-1] if np.cross(f[0, 1] - f[0, 0], f[0, 2] - f[0, 0])[0] > 0 else F; add(raw('Mirror_Glass', 'chrome', V, F, N=np.tile([-1., 0, 0], (13, 1)), tint=.16, flat=False))
        # its foot, from the door up to the cup: two faces that look outward only, so from the driver's seat (this level again) their backs show, which are not drawn
        at_ = lambda x, z, d: (x, float(LOW.ev(np.array([s_of(x)]), np.array([z]))[0, 1]) + d, z); V = np.array([(-.655, .838, 1.062), (-.700, .876, 1.062), (-.800, .840, 1.062), at_(-.615, .985, -.010), at_(-.680, .965, .012), at_(-.790, .990, -.010)]); N = unit(np.array([(.75, .6, -.2), (.1, 1., -.2), (-.35, .9, -.2)] * 2)); add(raw('Mirror_Foot', 'trim', V, facing(V, [(0, 1, 4), (0, 4, 3), (1, 2, 5), (1, 5, 4)], N), N=N, tint=DULL, flat=False))
        q = sp['Brake_Lamp_High']['G']; V = np.array([q[-1, 0], q[-1, -1], q[-1, -1] * [1, -1, 1], q[-1, 0] * [1, -1, 1]]) + [-.030, 0, 0]; add(raw('Brake_Lamp_High', 'lamp_brake', V, facing(V, [(0, 1, 2), (0, 2, 3)], np.tile([-1., 0, 0], (4, 1))), N=np.tile([-1., 0, .1], (4, 1)), tint=REDHOT, mirror=False, flat=False))
        for q in 'FR':       # its rim right behind the skin and its ends down to the floor: one could see daylight past it from low behind
            p = add(liner(q, 6, 3, .004, 1.18, .06, .006)); V = p['V']; V[(V[:, 2] > .80) & (V[:, 1] > .7), 1] -= .010; V[(V[:, 2] < .41) & (np.abs(V[:, 0] - (0. if q == 'F' else -2.746)) > .3), 2] -= .095; V[(V[:, 0] < -3.2) & (V[:, 2] < .31), 2] += .06
        fl = add(floor(True)); V = fl['V']; clad = next(p for p in skin if p['name'] == 'Clad'); low = clad['V'][clad['V'][:, 2] < .43]      # its two ends hang on the lower edge of the bumpers, corner to corner: no bright line between them, and no looking in behind the rear wheels
        for i in (0, 1, -5, -3, -2, -1): V[i] = low[np.linalg.norm(low - V[i], axis=1).argmin()]
        tuck(glass['Windscreen'], [add(grid(sp['Scuttle'], 2, 3, mat='trim', tint=.012, out='up'))], .004, .08)
        return [eased(p) for p in out]
    return dict(level=level, wheel=wheel, far=far)


def colours(parts):
    """fills in the colour of anything left open (paint and glass are white: the game colours them)"""
    for p in parts:
        t = p['tint']; p['tint'] = np.broadcast_to(np.asarray(1. if t is None else t, float), (len(p['V']), 3)).copy()
    return parts
