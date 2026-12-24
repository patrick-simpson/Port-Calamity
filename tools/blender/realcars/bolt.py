# The Bolt at game size: which recorded parts go into which level, how finely, in which game material and colour.
# See cars/RECIPE.md for the order of work. level(0) near, level(1) street, wheel(0..2), far() the phone level.
import sys, os
import numpy as np
from shapely.geometry import LineString, Polygon, box
from kit import *
from record import quicken

DESIGN = os.environ.get('REALCARS_DESIGN', 'C:/Users/User/Claude Work/new-model-dec21/design/portcalamity/cars')
BUILD = 'bolt/frozen/build'
KEEP = ('WH SH ANG '
        'LOW HOOD ROOF WS SIDE HG RAIL CV LOWB s_of creasez DB hoodL hll gll lip rcl hsl hbl intake turn refl arch_f arch_r af_i ar_i fdf bp rdr ffs strip dbot '
        'hlp gr tl tw hgp wsp shut hsr g spTE qbs tll tlu tls top bot EY EZ ZC corner fuel hand_f hand_r L TE').split()


BLEND = 'bolt/frozen/bolt_v07_final.blend'      # inside the design folder, see realcars.py
BACK, TRACK, RADIUS, TIRE, RIM = 1.3, 1.50, .3225, .215, .229        # front axle to the middle, between the wheels, tire radius and width, where the tire meets the rim
# ── what the bake needs to know (realcars.py) ──
CLEAR = {'glass', 'glass_side', 'glass_hatch', 'lens', 'redlens', 'redlens2', 'drl_clear', 'amberclear', 'bulbamber', 'glassball', 'lensmark', 'frit', 'gold', 'tarmac', 'backwall', 'tyre', 'tyre_text'}      # see-through or not the car's
TWIN = {'Headlamp_Mask': ('HL_Mask', 'HL_Border', 'HL_Lip', 'HL_Rim_Wall'), 'HL_DRL': ('HL_DRL_Bar', 'HL_DRL_Refl'), 'HL_Well': ('HL_Well_Wall',), 'Turn': ('TL_F_Floor', 'TL_F_Wall', 'TL_F_Divider', 'TL_F_Out_Wall', 'TL_F_Out_Floor'), 'Turn_Bulb': ('TL_F_Bulb', 'TL_F_BulbCore'),
        'Rev': ('RV_Floor', 'RV_Wall', 'RV_Rib'), 'Turn_Rear': ('RV_Floor', 'RV_Rib'), 'Refl_Red': ('Refl_Red', 'Refl_Prism'), 'Plaque_Edge': ('Plaque_Frame',), 'Plaque_Face': ('Plaque_Base',), 'Seat_Belt': ('Belt_Front.001',),
        'Wheel_Spoke.2': ('Wheel_Spoke.001',), 'Wheel_Spoke.3': ('Wheel_Spoke.002',), 'Wheel_Spoke.4': ('Wheel_Spoke.003',), 'Tail_Main': (), 'Tail_Wedge': (), 'Shell': (), 'Frame_Back': (), 'Floor': (), 'Badge_Tail_1': (), 'Badge_WingL_1': (), 'Badge_WingR_1': (), 'HL_Amber': ('HL_Amber_Refl', 'HL_Amber_Oval', 'HL_Amber')}


SKIP = r'.*_(FL|FR|RL|RR)$|(Wheel_(F|RR|RL)|C_|Tarmac|Backwall|Badge_Front|Badge_Rear|Heater|Defrost|Sensor).*'        # objects the bake does not load

# Soft and coarse parts lie further from the big car's than the skin does: how far out the bake starts and how deep it looks, in m.
REACH = [(('Seat_Base', 'Seat_Back', 'Headrest', 'Rear_', 'Console', 'Room_Mirror', 'Camera_Pod'), .040, .100)]
# Not baked at all: one flat shade (the big car has nothing there that a small sheet could follow).
PLAIN = {'Headlining': .62, 'Rail_Inner': .60, 'Frame_Inner': .62, 'Pillar_Inner': .50, 'Seat_Belt': .55, 'Carpet': .35, 'Floor': .5}
# Where the driver's hips are, in the game's frame (across, up, forward from the middle of the wheels). The game reads across and
# forward; the height is CUSHION in src/ent/vehicleSpecs.ts. The front seats go back a little behind them after the bake.
DRIVER = (.37, .55, 0.)
SHIFT = {k: (-.08, 0, 0) for k in ('Seat_Base', 'Seat_Back', 'Headrest', 'Seat_Belt')}
# Parts (names begin with) that stay free of snow: the lamps, and the lower grille with the dark behind it. Without it a snowed-in car has no face.
SNOWFREE = ('Headlamp', 'HL_', 'Turn', 'Rev', 'Refl', 'TAIL_', 'Tail', 'CHMSL', 'Slat', 'Grille_Dark')

# Parts without the big car's bumps: a grille bar is only two pixels of the picture wide, and its round top edge, two pixels blended
# into one, looked up into the falling snow again: light snow drew a dotted white line on every bar.
SMOOTH = ('Slat',)


PLAIN_O = ('Badge_Tail_1', 'Badge_WingL_1', 'Badge_WingR_1')


def source(p):
    """names of the detailed car's objects this small part stands for"""
    n = p['name']
    if n in TWIN: return TWIN[n]
    for k in ('Top', 'Mid', 'Low'):
        if n.startswith('Trim_' + k): return ('Door_Trim_' + k,)
    return (n,)


def weight(chart):
    """how sharp each panel is on the picture sheet, 1 = as the painted skin"""
    c = chart
    if c.startswith(('Badge_Tail', 'Badge_WingL', 'Badge_WingR', 'Plate_No')): return .8
    if c.startswith(('Grille_U', 'Grille_L')): return 2.8
    if c.startswith(('HL_', 'Headlamp', 'TAIL_', 'Turn', 'Rev', 'Refl', 'Badge_', 'Plaque')): return 1.9
    if c.startswith(('Glass', 'Windscreen', 'Hatch_Glass')): return .06
    if c.startswith(('Shell', 'Floor', 'Frame_Back', 'Frame_Inner', 'Rail_Inner', 'Nose_Back', 'Tail_Back', 'Cowl_Plug', 'Pillar_Inner', 'Grille_Dark', 'Carpet', 'Headlining', 'Bumper_Shelf')): return .13
    if c.startswith(('Seat', 'Rear', 'Head', 'Dash', 'Trim', 'Wheel_', 'Tail_Trim', 'Console', 'Room', 'Camera', 'Screen', 'Cluster', 'Arch', 'Wiper', 'RWiper')): return .5
    if c.startswith(('Frame', 'Chrome', 'Belt', 'Strip', 'Rocker', 'Slat', 'Wedge', 'Tail_M', 'Tail_W')): return .75
    return 1.


def touch(ao, D):
    """the pressed pattern of the two grille panels, from the big car's own height pictures: grooves dark, leaves bright"""
    import cv2
    from PIL import Image
    from scipy.ndimage import map_coordinates
    from sheet import raster
    for name, f, z0, z1 in (('Grille_Upper', 'grille_u', .66, .85), ('Grille_Lower', 'grille_l', .46, .64)):
        h = np.array(Image.open(os.path.join(DESIGN, 'bolt/frozen/tex', f + '_8.png')).convert('L'), np.float32) / 255; h = np.where(h < .30, 0., np.where(h > .52, 1., .62)).astype(np.float32); h = cv2.GaussianBlur(h, (0, 0), 3.2)
        for p in D['levels'][0]:
            if p['name'] != name or p.get('side'): continue
            r, c, u = raster(p, p['UV'][:, 0], len(ao)); _r, _c, z = raster(p, p['V'][:, 2], len(ao))
            g = map_coordinates(h, [(z1 - z) / (z1 - z0) * h.shape[0], u / .64 * h.shape[1]], order=1, mode='nearest'); ao[r, c] = np.clip(ao[r, c] * .25 + .75, 0, 1) * (.30 + .70 * g)
    for p in D['levels'][0]:            # not the bake's: the ledge under the tailgate carries its shade in its points, and the plain O of the name is not on the big car
        if p['name'] == 'Bumper_Shelf' and not p.get('side') or p['name'] in PLAIN_O: r, c, _u = raster(p, p['UV'][:, 0], len(ao)); [ao.__setitem__((np.clip(r + i, 0, len(ao) - 1), np.clip(c + j, 0, len(ao) - 1)), 1.) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    return ao


def marks(L):
    """where the glow of the lamps sits, left side"""
    at = lambda n: np.mean([p['V'].mean(0) for p in L[1] if p['name'] == n and not p.get('side')], 0); return dict(HEAD=at('HL_Proj'), TAIL=at('TAIL_S1'))


def run():
    import cabin as C
    C.build(); C.build_house(); C.shell(); C.build_detail(); C.lamps(); C.undersides(); C.trim(); C.cabin()
    import wheels as W
    W.rim(); W.brakes(False)


# Colours are linear albedo. Paint takes its colour from the game.
GRILLE = (.185, .19, .205)
CLAD, GLOSS, DULL, DARK, CHROME, RUBBER = .024, .010, .012, .004, .85, .012
SILVER = (.62, .63, .64); BLUE = (.02, .16, .42); LIGHT = (.30, .29, .27); SEAT = (.40, .385, .355)
AMBER = (1., .36, .03); CLEAR = (.85, .87, .9); RED = (.42, .010, .008); REDHOT = (.80, .022, .016); REDDARK = (.075, .003, .003)


def facing(V, F, N):
    """the triangles, each turned to the side its points' normals look to"""
    F = np.array(F); f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * N[F].sum(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]; return F


def recipe(sp, g):
    LOW, L = g['LOW'], g['L']; quicken(LOW); s_of = g['s_of']; sp['Pillar_Rail']['S'].sign = -1

    def ribbon(name, a=1, b=-2, n=60):
        """the outline, on the lower skin, of a strip the big car has as a grid"""
        G = sp[name]['G']; i = np.linspace(0, len(G) - 1, n).astype(int); return np.r_[LOW.inv(G[i, a]), LOW.inv(G[i, b])[::-1]]

    def on(poly, S=LOW, name='x', open_=None, mirror=True, off=0., bump=None): return dict(name=name, mat='trim', S=S, poly=np.asarray(poly, float), holes=[], off=off, gap=0., mirror=mirror, open_=open_, bump=bump)

    def plain_o(pre):
        """The real name badge has a lightning bolt for its O, which is the maker's design. A plain O takes its place, in the slant,
        height and stroke of the L beside it (its six corners: stem top twice, inside, foot top, foot bottom, heel)."""
        q = sp[pre + '3']['poly']; up, along = q[0] - q[5], unit(q[4] - q[5]); at_ = lambda P: np.linalg.solve(np.c_[along, up], (P - q[5]).T).T; b = at_(sp[pre + '0']['poly'])
        w = np.ptp(b[:, 0]); stem = np.linalg.norm(q[1] - q[0]); bar = np.linalg.norm(q[3] - q[4]) / np.linalg.norm(up); x = b[:, 0].max() / 2; t = np.linspace(0, 2 * np.pi, 24, endpoint=False)
        ring = lambda dx, dy: q[5] + np.c_[x + (w * .54 - dx) * np.sign(np.cos(t)) * np.abs(np.cos(t)) ** .72, .5 + (.5 - dy) * np.sign(np.sin(t)) * np.abs(np.sin(t)) ** .72] @ np.c_[along, up].T
        sp[pre + '1'] = dict(sp[pre + '0'], name=pre + '1', poly=ring(0, 0), holes=[ring(stem, bar)]); sp.pop(pre + '2', None)
    for k in ('Badge_Tail_', 'Badge_WingL_', 'Badge_WingR_'): plain_o(k)

    def oval(name, S, c, a, b, off, near, mirror=False, k=.80, n=0):
        """a plain oval where the maker's badge would sit: chrome rim, silver middle (swap this one function for a real mark)"""
        n = n or (16 if near else 12); t = np.linspace(0, 2 * np.pi, n, endpoint=False); e = lambda q: np.c_[c[0] + a * q * np.cos(t), c[1] + b * q * np.sin(t)]; P = []
        N = np.repeat(unit(S.normal(c[0] + a * np.cos(t), c[1] + b * np.sin(t)).mean(0))[None], n, 0); W = lambda p, o: S.ev(p[:, 0], p[:, 1]) + N * o
        r0, r1, r2, r3 = W(e(1.), 0.), W(e(.97), off), W(e(k), off), W(e(k - .04), off * .55); out = unit(r1 - r1.mean(0)); j = np.roll(np.arange(n), -1)
        V = np.r_[r0, r1, r2, r3]; Nn = np.r_[out, unit(N + out * .5), unit(N - out * .5), -out]; F = [f for q in range(3) for i in range(n) for f in ((q * n + i, q * n + j[i], (q + 1) * n + j[i]), (q * n + i, (q + 1) * n + j[i], (q + 1) * n + i))]
        F = np.array(F); f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * Nn[F].mean(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]
        uv = lambda q: np.c_[a * q * np.cos(t) + a, b * q * np.sin(t) + b]; P.append(raw(name + '_Rim', 'chrome', V, F, N=Nn, UV=np.r_[uv(1.), uv(.97), uv(k), uv(k - .04)], mirror=mirror, tint=CHROME, flat=False))
        q = np.r_[r3, [r3.mean(0)]]; F = np.array([[i, j[i], n] for i in range(n)]); f = q[F]
        if (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) @ N[0]).sum() < 0: F = F[:, ::-1]
        P.append(raw(name + '_Face', 'grille', q, F, N=np.repeat(N[:1], n + 1, 0), UV=np.r_[uv(k - .04), [[a, b]]], mirror=mirror, tint=.34, flat=False)); return P

    def liner(q, nu, nv, tint, k=1.05, hug=None):     # the big car's, a little larger: with few corners its straight edges would cut inside the flare
        c = np.array([0. if q == 'F' else -2.601, 0, .3225]); k = np.array([k, k, k, k - .01, 1., 1.])[None, :, None]

        def xf(G):
            G = np.where([True, False, True], c + (G - c) * k, G); r = G[..., 1] > .81
            if hug: G[r] = LOW.ev(*LOW.inv(G[r]).T) - LOW.normal(*LOW.inv(G[r]).T) * hug       # the rim goes out to the back of the skin, this far behind it
            return G
        return grid(sp['Arch_Liner_' + q], nu, nv, mat='trim', tint=tint, out='in:%f,.7,.33' % c[0], xf=xf)

    def floor(far=False):   # narrow beside the wheels: a floor seen from above through a wheel arch would be missing
        r = [(.70, .60), (.40, .74), (.395, .44), (-.395, .44), (-.40, .80), (-2.20, .80), (-2.205, .44), (-3.0, .44), (-3.005, .70), (-3.16, .66)]; r = [(.70, .60), (.40, .44), (-.40, .44), (-.44, .80), (-2.16, .80), (-2.20, .44), (-3.0, .44), (-3.16, .66)] if far else r; z = np.interp([-a[0] for a in r], [-.7, -.4, 2.2, 3.16], [.26, .215, .215, .335])
        return grid(np.array([[(x, 0., h), (x, y, h)] for (x, y), h in zip(r, z)]), 10, 2, name='Floor', mat='trim', tint=.006, out=(0, 0, 3))

    def level(lod):
        near = lod == 0; out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]
        tol, tolf = (.0016, .0024) if near else (.0026, .0034); edge = ROUND if near else FOLD; gapmin = .0044 if near else .0060
        # Hood, doors and front wings: no edge over 4 in (10 cm), so a crash can bend them. The rest may be coarser.
        fine = dict(tol=tol, h=.084, emax=.088, rings=edge); rest = dict(tol=tol if near else .003, h=.125 if near else .15, emax=.14 if near else .17, rings=FOLD)

        flipped = lambda k: k == 'Wing_R' or k.startswith('Badge_WingR')      # drawn on the left by the big car's script, then moved over
        def P(key, mat=None, tint=None, base=rest, **k):
            s = sp[key]; k = dict(base, **k); k.setdefault('gap', max(s['gap'], gapmin) if s['gap'] > .0015 else s['gap']); p = panel(s, mat=mat, tint=tint, **k); return add(dict(mirrored(p), side=0) if flipped(key) else p)

        def G(key, nu, nv, mat, tint=None, **k): return add(grid(sp[key], nu, nv, mat=mat, tint=tint, **k))
        # the shoulder line through both handles, and the hollow above the chrome strip: rows of points along them
        x0, x1 = s_of(-.50), s_of(-2.18); u = np.linspace(-.02, 1.05, 60); hs = np.linspace(2.0, 4.2, 200)
        crease = [(np.c_[hs, g['creasez'](hs)], (-.0065, .0065) if near else (-.007, .007)), (np.c_[x0 + (x1 - x0) * u, .462 + .092 * u - .018 * u * u], (-.034, 0., .055))]
        # ── painted skin ──
        prow = [(np.array([[.045, .15], [.045, .95]]), (0.,))]        # the nose is folded along the middle: a row of points close by keeps the fold narrow
        silver = lambda k: 'silver' in sp[k]['mat']
        letter = lambda k, t_, o_=.003: P(k, 'chrome' if silver(k) else 'trim', SILVER if silver(k) else BLUE, tol=t_, h=.2, emax=.2, rings=FLAT, off=o_, min_edge=.0015, deg=40)
        P('Wing_L', base=fine, wide=.004, blur=.02, rings=FOLD); P('Wing_R', base=fine, wide=.004, blur=.02, rings=FOLD)
        P('Charge_Door', base=fine, h=.085, rings=FOLD, gap=.0036)
        P('Door_Front', base=dict(fine, rings=FOLD), creases=crease, mark=DOOR_L, hrings=FLAT); P('Door_Rear', base=dict(fine, rings=FOLD), creases=crease, hrings=FLAT)
        P('Hood', base=dict(fine, rings=FOLD), mark=HOOD, wide=.004)
        P('Quarter', wide=.004, creases=crease if near else None)
        # Creases that run along the bumpers get rows of points of their own: the reflections follow them without steps.
        q = np.linspace(0, 1.05, 80); row = lambda xs, ys: np.c_[q, np.interp(q, xs, ys)]; ridge = row([0, .40, .46, .50, .55, .60, .65, .72, .79, .85, .90, 1.0], [.366, .366, .374, .408, .455, .494, .516, .530, .541, .553, .565, .57]); foot = row([0, .3, .40, .47, .55, .65, .75, .85, .92, .95], [.318, .322, .332, .340, .334, .328, .325, .326, .334, .342])
        mid = np.c_[q, ridge[:, 1] - .30 * (ridge[:, 1] - foot[:, 1])]; upto = lambda P, a, b=9.: P[(P[:, 0] > a) & (P[:, 0] < b)]
        P('Fascia', h=.11, wide=.004, blur=.035, blurall=True, creases=prow + [(foot, (-.004, .010) if near else (.0,)), (upto(ridge, .42), (-.010, .012) if near else (0.,)), (upto(mid, .44), (0.,))])
        # the seam between hatch and bumper sits in a fold of the skin: rows along both its sides
        seam = lambda k, top, a, b: np.array([(x, getattr(np, 'max' if top else 'min')([c[1] for c in biggest(Polygon(sp[k]['poly']).buffer(0)).intersection(LineString([(x, 0), (x, 3)])).coords])) for x in np.linspace(a, b, 40)])
        lo, up = seam('Hatch_Lower', False, 4.56, 5.33), seam('Bumper_Rear', True, 4.56, 5.33); two = (.014, .050) if near else (.018, .060)
        level_ = lambda a, z: np.c_[np.linspace(a, L, 30), np.full(30, z)]
        old = lambda k: [l for l, _ in sp[k]['lines']]; P('Bumper_Rear', h=.13, wide=.003, blur=.055, blurall=True, calm=True, creases=[(l, (0.,)) for l in old('Bumper_Rear')] + [(up - [0, d], (0.,)) for d in two] + [(level_(4.99, z), (0.,)) for z in ((.570, .602) if near else (.590,))]); P('Hatch_Lower', h=.13, wide=.004, blur=.055, blurall=True, calm=True, creases=[(lo + [0, d], (0.,)) for d in two] + [(level_(4.80, z), (0.,)) for z in ((.80, .87, .94) if near else (.82, .92))])
        # the ledge between tailgate and bumper: in shadow under the tailgate, open where it meets the bumper (its two long edges carry the shade)
        p = add(panel(sp['Bumper_Shelf'], tol=.004, emax=.25, h=.3, rings=FLAT, gap=0)); a = sp['Bumper_Shelf']['poly']; q = p['UV'] / (np.ptp(p['UV'], axis=0) / np.ptp(a, axis=0)); body = Polygon(a).buffer(0)
        hh = np.array([[f(c[1] for c in body.intersection(LineString([(s, 0), (s, 3)])).coords) for f in (min, max)] for s in np.clip(q[:, 0], a[:, 0].min() + 1e-4, a[:, 0].max() - 1e-4)]); p['occ'] = np.clip(1 - .94 * (q[:, 1] - hh[:, 0]) / (hh[:, 1] - hh[:, 0]), .06, 1.)
        sp['Pillar_Rail']['bump'] = sp['Roof']['bump'] = None; P('Pillar_Rail', h=.14, emax=.17 if near else .2); P('Roof', h=.2, emax=.19 if near else .22)
        G('Spoiler', 7, 11 if near else 8, 'paint', keepu=(3,), keepv=(3,)); G('Spoiler_Under', 3, 8 if near else 6, 'paint', out='in:-2.9,0,1.0')
        # ── black plastic ──
        cl = dict(tint=CLAD, mat='trim', rings=FOLD if near else FLAT); fl = dict(cl, rings=((0, 0, .15, 1.), (0, .028, .95, .35)))
        P('Flare_Front', **fl, h=.2, tol=.004); P('Flare_Rear', **fl, h=.2, tol=.004)
        P('DoorClad_F', **cl, base=fine if near else rest, h=.2, emax=.1, mark=DOOR_L); P('DoorClad_R', **cl, h=.2)
        P('Rocker', h=.2, mat='trim', tint=CLAD, rings=FOLD); P('Chin', **dict(cl, rings=FOLD), gap=-.010, off=-.0025, h=.15, wide=.005, blur=.02, creases=prow); P('Valance', **dict(cl, rings=FOLD), gap=-.008, off=-.0025, h=.14, wide=.005, blur=.03, creases=[(sp['Valance']['lines'][0][0], (-.007, .007) if near else (0.,))])
        # ── windows ──
        fr = dict(mat='gloss', tint=GLOSS, tol=.0036, h=.2, rings=FOLD, hrings=FOLD if near else FLAT)
        P('Frame_Front', **fr, mark=DOOR_L, emax=.1); P('Frame_Rear', **fr); P('Frame_Tri', **fr)
        gl = dict(mat='glass', rings=FLAT, h=.28, emax=.32, tol=.003, gap=-.02, off=-.0045); P('Glass_Side_F', **gl, mark=DOOR_L); a = P('Glass_Side_R', **gl); a['alpha'] = 1.3; P('Glass_Side_T', **gl)
        P('Windscreen', **gl); a = P('Hatch_Glass', **gl); a['alpha'] = 1.3
        rb = dict(mat='trim', tint=RUBBER, h=.2, tol=tolf, rings=FLAT, emax=.14)
        P('Belt_Front', **dict(rb, emax=.1), mark=DOOR_L); P('Belt_Rear', **rb)
        ch = dict(mat='chrome', tint=CHROME, h=.2, tol=.0024 if near else .003, rings=((.0022, .0, .25, 1.), (.0, .004, .9, .7)) if near else ((0, 0, .15, 1.),))
        P('Chrome_Tri', **ch); P('Chrome_Front', **dict(ch, emax=.1), mark=DOOR_L); P('Chrome_Rear', **ch); P('Chrome_Quarter', **ch)
        P('Quarter_Black', mat='gloss', tint=GLOSS, h=.2, rings=FOLD); P('Hatch_Fin', mat='gloss', tint=GLOSS, h=.2, rings=FOLD); P('Wedge', mat='gloss', tint=GLOSS, h=.2, rings=FOLD); P('Sail', mat='gloss', tint=GLOSS, h=.2, rings=FOLD if near else FLAT, mark=DOOR_L)
        # ── chrome strips on the sills and across the tail ──
        P('Strip_F', **dict(ch, emax=.1), mark=DOOR_L, off=.004); P('Strip_R', **ch, off=.004); P('Strip_Tail', **ch, off=.004)
        # ── face ──
        add(panel(dict(sp['Grille_Upper'], bump=None), mat='grille', tint=GRILLE, tol=.0024, h=.12, emax=.16, rings=FOLD, off=-.004, gap=.004, chart='Grille_Upper', blur=.03, blurall=True, creases=prow))
        if near:
            add(panel(sp['Grille_Dark'], mat='trim', tint=DARK, tol=.004, h=.2, emax=.25, rings=FLAT, off=-.050)); P('Intake_Bezel', mat='gloss', tint=.014, h=.2, calm=True, blur=.01, blurall=True, tol=.0026, rings=FOLD, gap=.003)
            P('Grille_Lower', mat='grille', tint=GRILLE, h=.15, tol=.003, rings=FOLD, blur=.03, blurall=True, creases=prow)
            for i in range(5): sp[f'Slat_{i}'].update(closev=False, G=sp[f'Slat_{i}']['G'][:, :7]); G(f'Slat_{i}', 6, 3, 'trim', .020, iv=[6, 1, 3], out='dir:1,0,0')
            for i in range(3): sp[f'Slat_V{i}'].update(closev=True, G=sp[f'Slat_V{i}']['G'][:, :4]); G(f'Slat_V{i}', 2, 4, 'trim', .014)
        else:
            for i in range(5): sp[f'Slat_{i}'].update(closev=False, G=sp[f'Slat_{i}']['G'][:, :7]); G(f'Slat_{i}', 4, 3, 'trim', .020, iv=[6, 1, 3], out='dir:1,0,0')
            add(panel(sp['Grille_Dark'], mat='trim', tint=DARK, tol=.004, h=.2, emax=.25, rings=FLAT, off=-.050)); P('Intake_Bezel', mat='gloss', tint=.014, h=.2, calm=True, blur=.01, blurall=True, tol=.0045, rings=FOLD, gap=.003); P('Grille_Lower', mat='grille', tint=GRILLE, h=.15, tol=.004, rings=FOLD, blur=.03, blurall=True, creases=prow)
        add(oval('Badge_Front', sp['Badge_Front_Gold']['S'], (0., .757), .066, .030, .0055, near))
        for nm, a, b_, bx, dp in (('Nose_Back', 'Grille_Upper', 'Headlamp_Lens', box(0, 0, 1.12, 2), -.080), ('Tail_Back', 'Tail_Main', 'Tail_Wedge', box(4.05, 0, 9, 2), -.045)):      # the big car has lamp housings here: a plain dark sheet closes the holes
            q = biggest(Polygon(sp[a]['poly']).buffer(.012 if a[0] == 'G' else .002).union(Polygon(sp[b_]['poly']).buffer(.012 if a[0] == 'G' else .002)).buffer(.018 if a[0] == 'G' else .002).intersection(bx)); add(panel(on(np.array(q.exterior.coords)[:-1], open_=(lambda q: q[:, 0] < 1e-3) if a[0] == 'G' else None), mat='trim', tint=DARK, off=dp, tol=.01, h=.3, emax=.35, rings=FLAT, name=nm))
        # ── headlamp ──
        G_ = lambda k: sp[k]; deep = -.016 if near else -.005; pr = LOW.inv(sp['HL_Proj_Lens']['G'][0].mean(0)[None])[0]
        lens = sp['Headlamp_Lens']; well = sp['HL_Mask']['holes'][0]
        add(panel(lens, holes=[well] if near else [], mat='gloss', tint=.012, tol=tol, h=.13, emax=.16, rings=((0, 0, 0., 1.), (0, .016, .9, .3)), hrings=((0, 0, 0., 1.), (0, .026, .9, .4)), off=-.0045, gap=.006, hgap=0, chart='Headlamp', name='Headlamp_Mask'))
        lf = dict(tol=.0014 if near else .0018, h=.2, emax=.12, rings=FLAT); lo = -.0012
        bar = Polygon(ribbon('HL_DRL_Bar', 1, -2)).buffer(0)
        add(panel(on(np.array(biggest(bar).exterior.coords)[:-1]), mat='lamp_drl', tint=(.93, .96, 1.), off=lo, name='HL_DRL', **lf))
        add(panel(on(sp['HL_Amber']['poly']), mat='lamp_ind', tint=AMBER, off=lo, name='HL_Amber', **lf))
        for k, a_, b_, t_ in (('HL_Blade_Out', 1, -2, .55), ('HL_Blade_In', 1, -2, .5)) if near else ():
            add(panel(on(ribbon(k, a_, b_, 40)), mat='chrome', tint=t_, off=lo - .0006, name=k, **dict(lf, rings=FLAT)))
        if near:
            add(grid(sp['HL_Well_Wall'], 2, 13, mat='gloss', tint=.010, name='HL_Well', out='in:3,1.2,1.0')); P('HL_Well_Floor', mat='gloss', tint=.008, h=.2, tol=.003, rings=FLAT)
            G('HL_Proj_Shroud', 2, 12, 'gloss', .016, out='in:3,1.2,.8'); G('HL_Proj_Ring', 2, 12, 'chrome', .55, out='in:3,1.2,.8'); G('HL_Proj_Lens', 3, 8, 'lamp_head', (.80, .84, .88), sv=None, out=(.2, .55, .78)); add(panel(sp['HL_Shelf'], mat='chrome', tint=.6, tol=.0015, h=.2, emax=.1, rings=FLAT, gap=0))
        else:
            t = np.linspace(0, 2 * np.pi, 10, endpoint=False); add(panel(on(np.c_[pr[0] + .034 * np.cos(t), pr[1] + .031 * np.sin(t)]), mat='lamp_head', tint=(.62, .66, .7), off=lo, name='HL_Proj', tol=.002, h=.2, emax=.1, rings=FLAT, deg=80))
        # turn lamp in the bumper corner: bright bowl, amber bulb end
        add(panel(sp['Turn_Lens'], mat='trim', tint=.55, tol=.0014 if near else .0025, h=.2, rings=FLAT, off=-.006, gap=-.008, name='Turn', emax=.14)); c = sp['TL_F_Bulb']['G'].reshape(-1, 3).mean(0); c = LOW.inv(c[None])[0]
        tp = Polygon(sp['Turn_Lens']['poly']).buffer(-.006); q = biggest(tp.intersection(box(c[0] - .024, 0, c[0] + .024, 2))); add(panel(on(np.array(q.exterior.coords)[:-1]), mat='lamp_ind', tint=(.95, .52, .20), off=-.0025, name='Turn_Bulb', tol=.0016 if near else .0025, h=.2, emax=.12, rings=FLAT))
        # ── tail lamps: dark red lens, the lit shapes laid in it ──
        tk = dict(mat='lamp_tail', tint=REDDARK, h=.12, emax=.15, rings=((.003, .0, 0, 1.), (0, .003, .7, 1.), (0, .02, 1., .4)) if near else FOLD, off=.004)
        P('Tail_Main', **tk); P('Tail_Wedge', **tk); T = Polygon(sp['Tail_Main']['poly']).buffer(-.004); lt = dict(tol=.0018, h=.2, emax=.11, rings=FLAT)
        for k, m, t_ in (('TAIL_Blade', 'lamp_tail', RED), ('TAIL_Guide', 'lamp_tail', RED), ('TAIL_S1', 'lamp_brake', REDHOT), ('TAIL_S2', 'lamp_brake', REDHOT)):
            q = Polygon(ribbon(k)).buffer(0).buffer(.0012 if k in ('TAIL_S1', 'TAIL_S2') else 0).intersection(T)
            if k == 'TAIL_Guide': q = q.difference(Polygon(ribbon('TAIL_S1')).buffer(.004))
            if k == 'TAIL_S2': continue
            if k == 'TAIL_S1': q = q.buffer(.006).buffer(-.006)
            add(panel(on(np.array(biggest(q).exterior.coords)[:-1]), mat=m, tint=t_, off=.0085, name=k, **lt))
        # lower lamps in the bumper: red reflector, reversing lamp, rear turn signal
        r = Polygon(sp['Reflector']['poly']).buffer(0); lw = dict(tol=.0016 if near else .003, h=.2, emax=.14, rings=FLAT); add(panel(on(sp['Reflector']['poly']), mat='lamp_rev', tint=(.50, .51, .52), off=-.0060, gap=-.008, name='Rev', **lw))
        for nm, bx, m, t_ in (('Refl_Red', box(0, 0, 4.744, 2), 'trim', RED), ('Turn_Rear', box(4.750, 0, 4.800, 2), 'lamp_ind', (.95, .55, .25))):
            add(panel(on(np.array(biggest(r.intersection(bx)).exterior.coords)[:-1]), mat=m, tint=t_, off=-.0025, name=nm, gap=.002, **lw))
        a = G('CHMSL', 2, 5, 'lamp_brake', REDHOT, out=(-2, 0, 1.45))
        # ── tail badge, name, plate ──
        rs = sp['Badge_Rear_Gold']; add(oval('Badge_Rear', rs['S'], (0., 1.0665), .076, .031, .006, near))
        for k in [k for k in sp if k.startswith('Badge_Tail_')]: letter(k, .0009 if near else .002)
        # the plaque behind each front lamp: bright edge, black middle, the name
        pl = Polygon(sp['Plaque_Frame']['poly']).buffer(0); add(panel(on(np.array(pl.exterior.coords)[:-1]), mat='chrome', tint=.7, off=.0022, name='Plaque_Edge', tol=.0014, h=.3, emax=.3, rings=((0, 0, 0, 1.), (0, .004, .9, .5)))); add(panel(on(np.array(pl.buffer(-.0035).exterior.coords)[:-1]), mat='gloss', tint=.008, off=.0036, name='Plaque_Face', tol=.0014, h=.3, emax=.3, rings=FLAT))
        if near:
            for k in [k for k in sp if k.startswith('Badge_Wing')]: letter(k, .0007, .0050)
        pt = sp['Plate']; add(panel(dict(pt, holes=[], off=.004), mat='trim', tint=(.72, .73, .74), tol=.002, h=.4, emax=.5, rings=FLAT, name='Plate'))
        for k in [k for k in sp if k.startswith('Plate_No_')]: add(panel(sp[k], mat='trim', tint=(.02, .03, .10), tol=.0012 if near else .003, h=.2, emax=.2, rings=FLAT, off=.0065, min_edge=.002, deg=40))
        # ── handles, mirrors, aerial, wipers ──
        for q, m in (('F', DOOR_L), ('R', 0)):
            G('Handle_Cup_' + q, 3, 10 if near else 7, 'paint', mark=m, occ=.8, out='in:%f,3,1.2' % (-1.33 if q == 'F' else -2.35)); G('Handle_Bar_' + q, 6 if near else 4, 5 if near else 4, 'paint', mark=m, out=(-1.33 if q == 'F' else -2.35, .6, .9))
        mc = (-.63, .92, 1.08)
        G('Mirror_Cap', 7 if near else 6, 7 if near else 6, 'paint', mark=DOOR_L, out=mc); G('Mirror_Body', 5, 5, 'gloss', GLOSS, mark=DOOR_L, out=mc); G('Mirror_Under', 6, 5, 'gloss', GLOSS, mark=DOOR_L, out=mc)
        G('Mirror_Glass', 2, 10, 'chrome', .8, mark=DOOR_L, out=(0, .92, 1.08)); G('Mirror_Foot', 3, 8, 'gloss', GLOSS, mark=DOOR_L, out=(-.6, .84, 1.015))
        G('Mirror_Strip', 6, 2, 'chrome', CHROME, mark=DOOR_L, out=mc); G('Mirror_Bezel', 3 if near else 2, 10, 'gloss', GLOSS, mark=DOOR_L, out=(0, .92, 1.08))
        G('Aerial', 5 if near else 4, 4 if near else 3, 'paint', out=(-2.5, 0, 1.5)); G('Aerial_Back', 2, 4, 'paint', out=(-2, 0, 1.55))
        G('Scuttle', 3, 9 if near else 5, 'trim', .014, out='up')
        if near:
            for q in 'LR': G(f'Wiper{q}_Rubber', 5, 3, 'trim', RUBBER); G(f'Wiper{q}_Arm', 4, 4, 'trim', .016)
        G('RWiper_Arm', 6 if near else 3, 4 if near else 3, 'gloss', GLOSS); G('RWiper_Rubber', 3, 3, 'trim', RUBBER)
        # ── the dark structure behind every gap, wheel arches, floor ──
        q = Polygon(sp['Shell_0']['poly'], sp['Shell_0']['holes']).buffer(0); q = biggest(q.union(q.buffer(.022).intersection(box(1.2, .7, 4.2, 2)))); add(panel(dict(sp['Shell_0'], poly=np.array(q.exterior.coords)[:-1], holes=[np.array(i.coords)[:-1] for i in q.interiors]), tol=.016, emax=.30, h=.30, rings=FLAT, off=-.050, gap=0, mat='trim', tint=.002, name='Shell'))
        fb = np.array(biggest(Polygon(sp['Frame_Back']['poly']).buffer(.030)).exterior.coords)[:-1]; add(panel(sp['Frame_Back'], poly=fb, tol=.008, emax=.4, h=.4, rings=FLAT, mat='trim', tint=.002, off=-.016, name='Frame_Back'))
        add(raw('Cowl_Plug', 'trim', [(.02, .74, .925), (-.05, .685, .98), (-.60, .715, .96), (-.60, .775, .945), (-.05, .778, .915)], [(0, 4, 3, 2, 1)], tint=.012))
        for q in 'FR': add(liner(q, 11, 4, .006))
        add(floor()); G('Cowl_Corner', 2, 5, 'trim', RUBBER, out=(-1, 0, .9))
        # ── cabin ──
        se = lambda a, b: (a, b) if near else (a, max(b - 1, 6))
        for k, a_, b_ in (('Seat_Base', 5, 8), ('Seat_Back', 6, 8), ('Headrest', 5, 6), ('Rear_Base', 4, 7), ('Rear_Back', 4, 7), ('Rear_Headrest', 4, 5)):
            c = sp[k]['G'].reshape(-1, 3); G(k, *se(a_, b_), 'seat', SEAT, out=(c.max(0) + c.min(0)) / 2)
        G('Dash_Top', 6 if near else 5, 5, 'interior', .022, out='up'); G('Dash_Front', 5 if near else 3, 4, 'interior', (.10, .10, .10), out='in:-1.6,0,1.2')
        G('Headlining', 6 if near else 4, 5 if near else 3, 'interior', LIGHT, out='in:-1.6,0,.8'); add(panel(sp['Pillar_Rail'], mat='interior', tint=LIGHT, off=-.014, tol=.008, h=.3, emax=.32, rings=FLAT, flip=True, gap=-.01, name='Rail_Inner'))
        add(panel(sp['Frame_Back'], tol=.008, emax=.4, h=.4, rings=FLAT, mat='interior', tint=LIGHT, off=-.021, flip=True, name='Frame_Inner', gap=0, hgap=.006))
        # the back corner of the cabin, between the side window, the trim and the rear glass: without it one looks out through the car
        c = np.array([(-2.34, .690, 1.19), (-2.62, .628, 1.29), (-2.80, .588, 1.305), (-2.75, .562, 1.39), (-2.85, .560, 1.385), (-2.925, .590, 1.262), (-2.995, .618, 1.145), (-3.04, .600, 1.05), (-2.995, .625, .965), (-2.83, .650, 1.06), (-2.62, .632, 1.165), (-2.40, .700, 1.09), (-2.735, .490, 1.450), (-2.845, .440, 1.448)])
        F = np.array([(0, 10, 11), (3, 12, 13), (3, 13, 4), (0, 1, 10), (1, 2, 10), (2, 3, 4), (2, 4, 5), (10, 2, 5), (10, 5, 9), (9, 5, 6), (9, 6, 7), (9, 7, 8)]); f = c[F]; w = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); F[w[:, 1] > 0] = F[w[:, 1] > 0][:, ::-1]
        w = -unit(np.where(w[:, 1:2] > 0, w, -w)); N = np.array([w[(F == i).any(1)].sum(0) for i in range(len(c))]); add(raw('Pillar_Inner', 'interior', c, F, N=N, tint=LIGHT, flat=False))
        xs = sp['Door_Trim_Top']['G'][:, 0, 0]; k = int(np.abs(xs + 1.58).argmin())
        for q, nv, t_ in (('Top', 4 if near else 2, .02), ('Mid', 2, (.10, .10, .10)), ('Low', 2, .02)):
            G('Door_Trim_' + q, 7 if near else 4, nv, 'interior', t_, su=slice(0, k + 1), out='in:-1.6,0,.9', mark=DOOR_L, name=f'Trim_{q}_F'); G('Door_Trim_' + q, 5 if near else 3, nv, 'interior', t_, su=slice(k, None), out='in:-1.6,0,.9', name=f'Trim_{q}_R')
        G('Carpet', 6 if near else 3, 3, 'interior', .012, out='up'); G('Tail_Trim', 7 if near else 4, 3 if near else 2, 'interior', .02, out='in:-1.6,0,1.1', xf=lambda G: G - [0, 0, .035])
        G('Wheel_Rim', 12, 4, 'interior', .018, out=None)
        if near:
            for k in ('Screen', 'Cluster'): add(panel(sp[k], mat='gloss', tint=.012, tol=.003, h=.4, emax=.4, rings=FOLD))
            P('Wheel_Hub_Pad', mat='interior', tint=.02, h=.3, tol=.004, rings=FLAT)
            for i in ('', '.2', '.3', '.4'): G('Wheel_Spoke' + i, 2, 4, 'interior', .03 if i in ('', '.2') else .3, name='Wheel_Spoke' + i)
            G('Room_Mirror', 5, 6, 'interior', .012); G('Camera_Pod', 4, 5, 'interior', .012); G('Console', 5, 6, 'interior', .016); G('Belt_Front.2', 3, 3, 'interior', .03, name='Seat_Belt')
        else: G('Room_Mirror', 3, 4, 'interior', .012)
        return out
    # ── the wheel: X forward, Y outward, Z up, hub at the origin ──
    def inner(r, y, n):
        """a plain dark disc that closes a wheel on the car's side: from low behind or in front one looks at that side of the wheels
        across, and an open one shows the backs of its spokes and the road. Its rim lies inside the tire, so no corner shows."""
        t = np.linspace(0, 2 * np.pi, n, endpoint=False); return raw('Inner', 'tire', np.c_[r * np.cos(t), np.full(n, y), r * np.sin(t)], [(0, i, i + 1) for i in range(1, n - 1)], N=np.tile([0, -1., 0], (n, 1)), mirror=False, tint=.010, flat=False)

    def wheel(lod):
        out = []; add = out.append; k = np.array([1.021, 1., 1.021]); seg = (40, 20, 12)[lod]; ALLOY = (.44, .445, .455)
        # the tyre: tread corners stay sharp enough to read, the wall bulges
        half = {0: [(.2290, .0830), (.2385, .0925), (.2450, .1014), (.2720, .1064), (.2990, .1002), (.3130, .0880), (.3215, .0690)], 1: [(.2290, .0830), (.2450, .1014), (.2720, .1064), (.3080, .0945), (.3215, .0690)], 2: [(.2290, .0860), (.2720, .1064), (.3180, .0830), (.3180, -.1064)]}[lod]
        t = lathe((half + ([(r, -y) for r, y in half[::-1]] if lod < 2 else []))[::-1], seg, 'Tyre', 'tire', smooth=30 if lod == 0 else 45, tint=.014, chart='tyre'); add(t)
        if lod == 0: add(sidewall([('GRIPWELL CALAMITY', 0.), ('215/50 R17', np.pi)], .2755, half))        # a made-up brand, as on the other cars
        if lod == 2:
            add(lathe([(.2322, .0845), (.216, .0850)][::-1], 12, 'Lip', 'rim', tint=ALLOY, smooth=80, flip=True)); a = np.array(g['ANG']); r_ = .226; V = [(0., .070, 0.)]; F = []
            for c in a: V += [(.05 * np.cos(c + s_), .071, .05 * np.sin(c + s_)) for s_ in (-.63, .63)] + [(r_ * np.cos(c + s_), .086, r_ * np.sin(c + s_)) for s_ in (-.29, .29)]
            for i in range(5): b = 1 + 4 * i; F += [(0, b + 1, b), (b, b + 1, b + 3), (b, b + 3, b + 2)]
            V = np.array(V); F = np.array(F); f = V[F]; w = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])[:, 1] < 0; F[w] = F[w][:, ::-1]
            add(raw('Spokes', 'rim', V, F, N=np.tile([0, 1., 0], (len(V), 1)), mirror=False, tint=ALLOY, flat=False)); t_ = np.linspace(0, 2 * np.pi, 12, endpoint=False); q = np.c_[.27 * np.cos(t_), np.full(12, .062), .27 * np.sin(t_)]; F = np.array([[0, i + 1, i] for i in range(1, 11)]); add(raw('Well', 'tire', q, F, N=np.tile([0, 1., 0], (12, 1)), mirror=False, tint=.02, flat=False))
            add(inner(.318, -.1064, 12)); return out
        near = lod == 0; fc = sp['Wheel_Face']; hs = fc['holes'][:10]; n_ = 34 if near else 16; il = np.arange(n_) * 200 // n_; a = sp['Wheel_Lip']['G'][il, 0]; a = a[:, [0, 2]] / np.hypot(a[:, 0], a[:, 2])[:, None] * .2243     # face and lip share their corners
        add(panel(dict(fc, poly=a, holes=hs, mirror=False), deg=8, mat='rim', tint=ALLOY, tol=.0016 if near else .0058, h=.055 if near else .070, emax=.075 if near else .10, min_edge=.003, gap=-.005, hgap=0, rings=FLAT, hrings=((0, 0, 0, 1.), (0, .028, .9, .35)), wide=.0025, blur=.007, blurall=True, name='Face'))
        root = lambda G: np.where(np.arange(G.shape[1])[None, :, None] == 0, G * [.990, .80, .990], G)        # its foot goes under the face, so the two meet in a clean ring
        add(grid(sp['Wheel_Lip'], 0, 0, iu=il, iv=(0, 2, 5, 8) if near else (0, 3, 7), xf=root, out='dir:0,1,0', mat='rim', tint=ALLOY, name='Lip')); low = lambda G: np.where([False, True, False], np.minimum(G, .036), G)      # its front ring stays under the sloping face; it ends behind the shield, which nobody can look past
        add(grid(sp['Wheel_Barrel'], 20 if near else 11, 0, iv=(0, 4, 8) if near else (0, 8), xf=low, mat='rim', tint=.22, name='Barrel', out='in:0,.0,0', occ=.7))
        add(lathe([(.0001, .0125), (.138, .0125), (.138, -.0085)][::-1], 18 if near else 8, 'Disc', 'rim', tint=.30)); add(lathe([(.0760, .012), (.0725, .030), (.0001, .030)], 9 if near else 5, 'Hat', 'trim', tint=.06, flip=False))
        add(lathe([(.215 if near else .222, -.030), (.0001, -.032)][::-1], 14 if near else 8, 'Shield', 'trim', tint=.004, flip=True)); add(grid(sp['Caliper'], 5 if near else 3, 5 if near else 4, mat='trim', tint=.10, out=(0, -.02, 0)))
        add(lathe([(.0300, .0700), (.0275, .0732), (.0001, .0743)], 14 if near else 7, 'Cap', 'rim', tint=.5, smooth=80))
        add(inner(.2385, -.0835, 16 if near else 12))
        if near:
            for i, a in enumerate(g['ANG']): add(lathe([(.0105, .062), (.0100, .0700), (.0001, .0712)], 6, f'Lug_{i}', 'chrome', c=(.0525 * np.cos(a), 0, .0525 * np.sin(a)), tint=.5, chart='Lug', smooth=30))
        for p in out[1:]: p['V'] = p['V'] * (k if p['name'] in ('Face', 'Lip', 'Barrel', 'Cap') or p['name'].startswith('Lug') else 1.)
        return out

    # ── the phone level: closed skins cut into materials, no gaps, no cabin ──
    def far():
        from shapely.affinity import translate
        from shapely.ops import unary_union
        out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]; PG = lambda k: Polygon(sp[k]['poly']).buffer(0); U = lambda b, *ks: unary_union([PG(k).buffer(b) for k in ks]).buffer(-b * .8)
        ends = lambda q: (q[:, 0] < 1.5e-3) | (q[:, 0] > L - 1.5e-3); clamp = lambda q: q.intersection(box(0, 0, L, 3)); rib = lambda k, b=0.: biggest(Polygon(ribbon(k)).buffer(0).buffer(b))
        painted = ('Fascia', 'Wing_L', 'Door_Front', 'Door_Rear', 'Quarter', 'Bumper_Rear', 'Bumper_Shelf', 'Hatch_Lower', 'Intake', 'Charge_Door', 'Grille_Upper', 'Headlamp_Lens', 'Turn_Lens', 'Tail_Main', 'Tail_Wedge', 'Reflector')
        black = ('Flare_Front', 'Flare_Rear', 'DoorClad_F', 'DoorClad_R', 'Rocker', 'Chin', 'Valance')
        whole = clamp(U(.010, *painted, *black)); whole = Polygon(biggest(whole).exterior); hs = np.linspace(1.5, 4.35, 60); cz = g['creasez']
        r = PG('Reflector'); hb = lambda c0, c1: Polygon([(c0 + .112 * np.cos(t), c1 + .027 * np.sin(t)) for t in np.linspace(0, 2 * np.pi, 5)[:-1]])
        b_ = U(.012, *black); notch = b_.buffer(.07).buffer(-.07).intersection(box(s_of(-.25), 0, s_of(-.60), .5))        # behind the front wheel the sill meets the arch
        areas = [('HL_DRL', rib('HL_DRL_Bar', .001), 'lamp_head', (.88, .91, .95)), ('HL_Amber', PG('HL_Amber'), 'lamp_ind', AMBER), ('Headlamp', PG('Headlamp_Lens'), 'gloss', .012), ('Turn', PG('Turn_Lens'), 'trim', .5),
                 ('Grille_Upper', PG('Grille_Upper').buffer(.004), 'trim', GRILLE), ('Grille_Lower', PG('Grille_Lower'), 'trim', GRILLE), ('Intake', PG('Intake').buffer(.002), 'trim', .008),
                 ('TAIL_S1', rib('TAIL_S1', .003), 'lamp_brake', REDHOT), ('Tail', unary_union([PG('Tail_Main').buffer(.004), PG('Tail_Wedge').buffer(.004)]).buffer(-.002), 'lamp_tail', REDDARK),
                 ('Refl_Red', r.intersection(box(0, 0, 4.747, 2)), 'trim', RED),
                 ('Strip_Tail', PG('Strip_Tail').buffer(.001), 'chrome', CHROME), ('Strip', U(.006, 'Strip_F', 'Strip_R'), 'chrome', CHROME), ('Clad', unary_union([U(.012, *black).buffer(.002), notch]), 'trim', CLAD)]
        rows = [np.c_[hs, cz(hs)], np.c_[hs, cz(hs) - .16], np.c_[hs, .50 + 0 * hs], np.c_[np.linspace(.42, 1.05, 30), np.interp(np.linspace(.42, 1.05, 30), [.42, .50, .60, .72, 1.0], [.368, .408, .494, .53, .57])]] + [np.asarray(l) for l, _o in sp['Bumper_Rear']['lines']]
        F_ = dict(rings=FLAT, h=.42, emax=.60, tol=.0055, min_edge=.02, blur=.02, blurall=True, wide=.006); top = dict(F_, tol=.0068, gap=-.014)
        hood = add(panel(sp['Hood'], mat='paint', **top)); q = hood['V']; q = q[(q[:, 0] > .58) & (q[:, 1] > .1)]       # the corners of its front edge: the grille gets points there too, and tuck() lays them just under it
        skin = add(regions(LOW, whole, areas, ('paint', None), lines=rows, pts=LOW.inv(q), h=.62, blur=.08, tol=.0150, emax=.8, open_=ends))
        sp['Pillar_Rail']['bump'] = sp['Roof']['bump'] = None; rail = add(panel(sp['Pillar_Rail'], mat='paint', **top)); roof = add(panel(sp['Roof'], mat='paint', **top))
        glass = {k: add(panel(sp[k], mat='glass', **dict(F_, gap=g_, off=0., tol=.0065))) for k, g_ in (('Windscreen', -.012), ('Hatch_Glass', -.030))}
        tuck(roof, [glass['Windscreen']], .001)
        # The spoiler grows out of the back edges of roof and pillar: it starts at their own points (same place, same normal, so
        # they become one point in the file and no line of daylight can open between them), runs to the big car's back edge and
        # its outer end to the corner of the rear glass, and is closed underneath as far as the glass. The normals of the back
        # edge lean backward: that shows the round lip it has on the big car.
        back = lambda p: p['V'][:, 0] < -2.6; a, b = np.nonzero(back(roof))[0], np.nonzero(back(rail))[0]; a, b = a[np.argsort(roof['V'][a, 1])], b[np.argsort(rail['V'][b, 1])][1:]; q = grid(sp['Spoiler'], 0, 0, iu=(23, 29), iv=(117, 73, 43, 22, 0)); n, N1 = len(a) + len(b), q['N'][:5]
        g_ = glass['Hatch_Glass']['V']; g_ = g_[(g_[:, 2] > 1.39) & (g_[:, 1] > -1e-6)]; g_ = g_[np.argsort(g_[:, 1])]; V = np.r_[roof['V'][a], rail['V'][b], q['V'][5:9], g_[-1:] + [0, .003, -.008]]; N = np.r_[roof['N'][a], rail['N'][b], unit(N1 * np.sign(N1[:1, 2:]) - [.5, 0, 0])]; V[n, 1] = N[n, 1] = 0; F = [(0, n + 1, n), (0, 1, n + 1), (1, n + 2, n + 1), (1, 2, n + 2), (2, 3, n + 2), (3, n + 3, n + 2), (3, 4, n + 3), (4, n + 4, n + 3), (4, 5, n + 4)]
        assert n == 6 and len(V) == 11, 'the corners below are counted for these points'
        add(dict(raw('Spoiler', 'paint', V, facing(V, F, N), N=N, flat=False), centre=True)); V = np.r_[V[n:n + 4], g_]
        N = np.tile([0., 0, -1], (len(V), 1)); add(dict(raw('Spoiler_Under', 'trim', V, facing(V, [(0, 1, 4), (1, 5, 4), (1, 2, 5), (2, 6, 5), (2, 3, 6), (3, 7, 6)], N), N=N, tint=.008, flat=False), centre=True))
        # side windows: one sheet, black round the panes, the bright line along the top
        band = Polygon(biggest(U(.010, 'Frame_Front', 'Frame_Rear', 'Frame_Tri', 'Quarter_Black', 'Hatch_Fin', 'Chrome_Front', 'Chrome_Rear', 'Chrome_Tri', 'Chrome_Quarter')).exterior).buffer(.008)
        more = lambda dx, dz, *b: translate(band.intersection(box(*b)), dx, dz); band = unary_union([band, more(0, -.03, -1., 0, 0, 3), more(0, -.012, -2.62, 0, -1., 3), more(.018, 0, -3.1, 1.15, -2.6, 1.32)])      # it reaches in behind the painted skins round it: one could look between the two
        # The bright line round the panes is light gray plastic here, not chrome: so close to black a mirror shows the warm street in it, and it turned copper on dark cars.
        # The black round it and at the foot of the pillar is dull for the same reason: big flat triangles of piano black mirror one patch of the brick street each.
        band = add(regions(g['SIDE'], band, [('Bright', U(.006, 'Chrome_Front', 'Chrome_Rear', 'Chrome_Quarter', 'Chrome_Tri').buffer(.001), 'trim', (.44, .45, .46))] + [('Glass_' + k, PG('Glass_Side_' + k), 'glass', None) for k in 'FRT'], ('trim', DULL), h=.6, tol=.0132, emax=.8, name='Band'))
        wedge = add(panel(sp['Wedge'], mat='trim', tint=DULL, **dict(F_, tol=.004, gap=-.006))); tuck(hood, [*skin, wedge], .001)       # no row of dashes along the front edge of the hood
        for q in (oval('Badge_Front', sp['Badge_Front_Gold']['S'], (0., .757), .066, .030, .010, False, n=8)[1], oval('Badge_Rear', sp['Badge_Rear_Gold']['S'], (0., 1.0665), .076, .031, .010, False, n=8)[1]):
            q['mat'] = 'trim'; e = [q['F'][i][q['F'][i] != 8] for i in range(8)]; q['F'] = np.array([(0, *f) for f in e if 0 not in f]); add(tidy(q))       # eight corners and no middle point
        # the plate: light, with a dark rim, or a white car would swallow it
        p = panel(dict(sp['Plate'], holes=[], off=.010), tol=.004, h=.4, emax=.5, rings=FLAT); q = p['V']; q = q[np.argsort(np.arctan2(q[:, 2] - q[:, 2].mean(), q[:, 1]))]; e = np.sign(q - q.mean(0)) * [0, .016, .014]; N = np.repeat(unit(p['N'].mean(0))[None], 8, 0)
        add(raw('Plate', 'trim', np.r_[q + e, q], facing(np.r_[q + e, q], [f for i in range(4) for j in [(i + 1) % 4] for f in ((i, j, 4 + j), (i, 4 + j, 4 + i))] + [(4, 5, 6), (4, 6, 7)], N), N=N, tint=np.array([(.02, .02, .022)] * 4 + [(.60, .61, .63)] * 4), mirror=False, flat=False))
        # the mirror: a closed six-cornered cup with a blunt nose (the big one's outline at its glass), painted above, black below, dark glass
        c = np.array([.918, 1.076]); R = np.array([(1.018, 1.070), (.964, 1.147), (.848, 1.160), (.821, 1.070), (.848, 1.002), (.984, 1.014)]) - c; cup = lambda x, k: np.c_[np.full(6, x), c + R * k]; out_ = np.c_[np.zeros(6), unit(R)]
        V = np.r_[cup(-.722, 1.), cup(-.605, .92), [(-.548, *c)]]; N = np.r_[out_, unit(out_ + [.55, 0, 0]), [(1., 0, 0)]]
        for nm, ix, mat, t_ in (('Mirror_Cap', (0, 1, 2), 'paint', None), ('Mirror_Body', (3, 4, 5), 'gloss', GLOSS)):
            F = np.array([f for i in ix for j in [(i + 1) % 6] for f in ((i, i + 6, j + 6), (i, j + 6, j), (i + 6, 12, j + 6))]); f = V[F]; w = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * N[F].mean(1)).sum(1) < 0; F[w] = F[w][:, ::-1]; add(raw(nm, mat, V, F, N=N, tint=t_, flat=False))
        F = np.array([(0, i, i + 1) for i in range(1, 5)]); f = V[F]; F = F[:, ::-1] if np.cross(f[0, 1] - f[0, 0], f[0, 2] - f[0, 0])[0] > 0 else F; add(raw('Mirror_Glass', 'chrome', V, F, N=np.tile([-1., 0, 0], (13, 1)), tint=.16, flat=False))
        # Its foot. In the dashboard view the game draws this level round the driver behind a plain cab, whose door panel is further
        # out than the skin here: a foot that begins at the skin stood out of the panel. So it begins inside the panel, and the
        # last stretch to the skin is a collar that slopes up and back so steeply that the driver only gets to see its back,
        # which is not drawn. `check` tells (look.inside).
        V = sp['Mirror_Foot']['G'][[3, -1]][:, [0, 11, 21]].reshape(-1, 3); N = np.array([(.97, .24, 0), (-.24, .2, .95), (-.35, .3, -.88)])
        V = np.r_[V, [(-.475, .736, 1.050), (-.715, .732, 1.085), (-.715, .760, .965)]]; N = np.r_[N, N, N]
        add(raw('Mirror_Foot', 'trim', V, facing(V, [(0, 1, 4), (0, 4, 3), (1, 2, 5), (1, 5, 4), (2, 0, 3), (2, 3, 5), (0, 1, 7), (0, 7, 6), (1, 2, 8), (1, 8, 7)], N), N=N, tint=DULL, flat=False))
        add(grid(sp['Aerial'], 3, 2, mat='paint', out=(-2.5, 0, 1.5)))
        add(raw('Foot_Back', 'trim', np.array([(.02, .715, .925), (-.76, .715, .995), (-.76, .715, 1.04), (-.03, .685, 1.02)]), np.array([(0, 1, 2), (0, 2, 3)]), N=np.tile([0., 1., 0], (4, 1)), tint=.012, flat=False))      # dark behind the small holes at the foot of the front pillar
        # a dark wall across the car just inside the rear shoulders, showing both ways: from behind one looked in between body and side window and out at the front
        q = np.array([(-2.65, .785, 1.0), (-2.65, .752, 1.08), (-2.65, .641, 1.3)]); f = [(0, 1, 3), (3, 1, 4), (1, 2, 4), (4, 2, 5)]; add(raw('Tail_Wall', 'trim', np.r_[q, q * [1, -1, 1]], np.array(f + [t[::-1] for t in f]), N=np.tile([0., 0, -1], (6, 1)), mirror=False, tint=.004, flat=False))
        for q in 'FR': add(liner(q, 6, 3, .004, 1.20, .008))       # its rim right behind the skin: one could see daylight past it from low behind
        add(floor(True)); add(grid(sp['Scuttle'], 2, 3, mat='trim', tint=.012, out='up'))
        return out
    return dict(level=level, wheel=wheel, far=far)


def colours(parts):
    """fills in the colour of anything left open (paint and glass are white: the game colours them)"""
    for p in parts:
        t = p['tint']; p['tint'] = np.broadcast_to(np.asarray(1. if t is None else t, float), (len(p['V']), 3)).copy()
    return parts
