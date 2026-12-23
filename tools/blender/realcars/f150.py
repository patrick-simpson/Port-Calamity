# The 2018 F-150 SuperCrew at game size. See cars/RECIPE.md for the order of work; bolt.py is the worked example.
# level(0) near, level(1) street, wheel(0..2), far() the phone level.
import sys, os
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, box
from kit import *
from record import quicken

DESIGN = os.environ.get('REALCARS_DESIGN', 'C:/Users/User/Claude Work/new-model-dec21/design/portcalamity/cars')
BUILD = 'f150/frozen/build'
KEEP = ('LOW LOWB s_of XS DOOR HOOD WING ROOF WS CABSIDE FCAB wsx wsz backx roofz G cz ZD ZF YM FR FF FDC RDC BC DLOF DLOR LAMP TAILL FRAME_T FRAME_B HCUT3 TOP BTM BUMP RBB RB_ RL Lc '
        'SP WN WQ WQN WD RW_ YL F section RT LR rounded fil sm onto Off Plane').split()

BLEND = 'f150/frozen/f150_v06b.blend'      # inside the design folder, see realcars.py
BACK, TRACK, RADIUS, TIRE, RIM = 1.8415, 1.717, .3945, .275, .2304       # front axle to the middle, between the wheels, tire radius (loaded: hub height) and width, where the tire meets the rim
BENDS = ('Hood', 'Door_F', 'Door_R', 'Wing')        # the skins a crash can bend: no edge over 4 in


def run():
    import mesher; mesher.save = lambda *a, **k: None
    import body_main as B
    for g in 'hood wing doorf doorr cab bed gate val'.split(): B.main(g)
    import front as FR_, rear as RE, side as SI, cabin as CA, bed as BE, wheel as WH
    FR_.grille(); FR_.band(); FR_.lamps(); FR_.bumper(); FR_.dam()
    RE.tail(); RE.chmsl(); RE.gatebits(); RE.bumper(); RE.under(); RE.decals()
    SI.glass(); SI.cowl(); SI.mirrors(); SI.handles(); SI.badge(); SI.boards(); SI.corner(); SI.fin()
    CA.seats(); CA.dash(); CA.linings()
    BE.rails(); BE.tub(); BE.arches(); BE.frame(); BE.sheets()
    WH.rim(); WH.brakes(False)


# -- what the bake needs to know (realcars.py) --
CLEAR = {'glass', 'glass_side', 'glass_dark', 'lens', 'lensin', 'redclear', 'amberclear', 'ribclear', 'frit', 'lensmark', 'mirror', 'tyre', 'tyreplain', 'tyrewhite'}      # see-through or not the car's
SKIP = r'(FL|FR|RL|RR)_.*|Ground|Backdrop|Stone.*|Trees|(Badge_[FR]|Cap_Badge|Wheel_Badge)_.*|Wing_(Figs|XLT|Badge)_.*|Decal.*|Plate_(Char|Screw).*'        # the wheels (placed four times), the setting, and the maker's badges, the figures on wing and bed and the plate's own characters: they must not leave a shadow either
BARE = True         # bake the normals without the detailed car's materials: its paint carries flakes and orange peel, which come out as a rough skin at this size
TWIN = {'Bed_side': ('Bed_side', 'Fuel_door'), 'Pad': (), 'Arch_Liner_F_Out': ('Arch_Liner_F',), 'Arch_Liner_R_Out': ('Arch_Liner_R',), 'Bed_Front_Out': ('Bed_Front',), 'Plate': (), 'Plate_No': (), 'Tow_Hook': ()}                   # small part -> the detailed objects it stands for
REACH = [(('Seat_', 'Rear_', 'Headrest', 'Console', 'Room_Mirror', 'Camera_Pod'), .040, .100)]
PLAIN = {}
# the driver's hips: across (left), up (CUSHION in vehicleSpecs.ts gives the real height), forward of the middle of the wheels. The seat base runs x -1.89 to -1.33 in the big car's frame.
DRIVER = (.39, .55, .24)
SHIFT = {}
SNOWFREE = ('Lamp_', 'Fog_', 'Tail_', 'Rev_', 'Stop_', 'Amber', 'Head', 'Side_Bar', 'Pocket_', 'Mid_', 'Dam_Back', 'Tow_Hook')


def bn(n):
    """the detailed car's name for a part the recording called name.N (Blender counts duplicates .001, .002, ...)"""
    import re
    m = re.match(r'(.*)\.(\d+)$', n); return n if not m else '%s.%03d' % (m.group(1), int(m.group(2)) - 1)


def source(p):
    """names of the detailed car's objects this small part stands for"""
    n = p['name']; return tuple(bn(x) for x in (TWIN[n] if n in TWIN else (n,)))


SHARP = {3.: 'Lamp_Pan Amber Tail_Up_Cover Tail_Lo_Cover Rev_Clear Fog_Lens Pocket_Mesh', 1.6: 'Badge_Surround Pull_Surround Pull_Paddle Pull_Well', 1.: 'Hood Wing Door_F Door_R Bed_side Cab_side Roof Tailgate Valance Bumper_F Bumper_R Band Bumper_R_Centre',
         .7: 'Grille_Frame_0 Pad Lamp_Edge Lamp_Bezel Tail_Seal Tail_Rim Tail_Red_0 Tail_Band_0 Handle_0 Handle_1 Handle_Base_0 Handle_Base_1 Mirror_Shell Mirror_Foot Mirror_Arm Applique_F Applique_R Air_Dam Step_Pad Fog_Bezel Fog_Well Rail_Cap Gate_Cap Belt_F Belt_R',
         .4: 'Seat_Base Seat_Back Headrest Rear_Base Rear_Back Rear_Headrest Dash_Top Dash_Front Door_Mid_F Door_Mid_R Door_Low_F Door_Low_R Bed_Tub Bed_Front Step_Board Step_Cap Plate Wing_Badge_L Wing_Badge_R Trim_A Trim_B Trim_C'}
SHARP = {n: k for k, v in SHARP.items() for n in v.split()}


def weight(chart):
    """how sharp each panel is on the picture sheet, 1 = as the painted skin. What nobody looks at gets next to nothing."""
    return SHARP.get(chart, .16)


def marks(L):
    """where the glow of the lamps sits, left side"""
    at = lambda n: np.mean([p['V'].mean(0) for p in L[1] if p['name'] == n and not p.get('side')], 0); return dict(HEAD=at('Lamp_Pan'), TAIL=at('Tail_Rim'))


# Colours are linear albedo. Paint takes its colour from the game.
CLAD, GLOSS, DARK, CHROME, RUBBER = .024, .010, .004, .85, .012
SILVER = (.62, .63, .64); LIGHT = (.30, .29, .27); SEAT = (.30, .285, .26)
AMBER = (1., .36, .03); RED = (.42, .010, .008); REDHOT = (.80, .022, .016); REDDARK = (.075, .003, .003)


def kit_unit(N): return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)


def kit_pick(sec, n):
    """n indices along a half-section (radius, y) that lose the least shape when the rest is drawn straight"""
    from kit import pick
    return pick(np.c_[sec, np.zeros(len(sec))][:, None, :], n, False)


def facing(V, F, N):
    """the triangles, each turned to the side its points' normals look to"""
    F = np.array(F); f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * N[F].sum(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]; return F


STROKES = dict(STROKES, F='0 0 0 1 0 1 1 1 0 .52 .82 .52', **{'-': '.12 .5 .88 .5'})       # plain straight strokes: the name in letters that are nobody's design


def strokes(text, c, z, h, w, pitch, t):
    """the four corners of every stroke of a word: middle at (c, z), letters h high and w wide, pitch apart, strokes t thick"""
    Q = []
    for k, ch in enumerate(text):
        for x0, y0, x1, y1 in np.array(STROKES.get(ch, '').split(), float).reshape(-1, 4):
            a, b = np.array([x0 * w, y0 * h]), np.array([x1 * w, y1 * h]); d = (b - a) / np.hypot(*(b - a)); n = np.array([-d[1], d[0]]) * t / 2; a, b = a - d * t / 2, b + d * t / 2
            Q.append(np.array([a - n, b - n, b + n, a + n]) + [c + (k - (len(text) - 1) / 2) * pitch - w / 2, z - h / 2])
    return Q


def figures(name, S, text, c, z, h, w, gap, t, off, tint, mat='trim'):
    """a word in plain strokes on a surface (its first parameter runs to the reader's right)"""
    V, N, F = [], [], []
    for q in strokes(text, c, z, h, w, w + gap, t): i = len(V); n = S.normal(q[:, 0], q[:, 1]) * S.sign; V += list(S.ev(q[:, 0], q[:, 1]) + n * off); N += list(n); F += [(i, i + 1, i + 2), (i, i + 2, i + 3)]
    V, N = np.array(V), np.array(N); return raw(name, mat, V, facing(V, F, N), N=N, mirror=False, tint=tint, flat=False)


def recipe(sp, g):
    quicken(g['LOW'])

    def edge_of(k, tilt, along, look, axis=0):
        """where the skin k turns through a tilt of so many degrees (90 = level): for every place `along` one axis of its sheet, the last one on the way `look` along the other"""
        NM = evaluator(dict(sp[k], bump=None), wide=.004)[1]; pts = []
        for a in along: q = np.c_[np.full(len(look), a), look]; q = q[:, ::-1] if axis else q; i = np.nonzero(np.degrees(np.arcsin(np.clip(NM(q)[:, 2], -1, 1))) > tilt)[0]; pts.append(q[i[-1]] if len(i) else q[0])
        return np.array(pts)
    rf = np.linspace(0, .62, 12); EDGES = dict(Wing=edge_of('Wing', 52, np.linspace(-.33, .74, 28), np.arange(-.06, -.34, -.004)), Hood=edge_of('Hood', 60, np.linspace(0, .74, 26), np.arange(.30, .70, .004), 1),
                                               Roof=[np.c_[np.interp(rf, [0, .30, .50, .62], [a - 2.159, a - 2.156, a - 2.147, a - 2.121]), rf] for a in (.026, .066)] + [np.c_[np.interp(rf, [0, .121, .262, .402, .53, .62], np.array([-.39, -.392, -.398, -.409, -.425, -.44]) - .085), rf]])
    # the round corner of the cab beside the bed: rows of points where it starts to turn, half way and where it has turned. Without them
    # the skin cuts the corner, and the bake finds the inside of the cab there: a black stripe down the pillar
    cab = sp['Cab_side']['S']; u_ = np.linspace(2.0, 2.56, 400); EDGES['Cab'] = [np.array([(u_[np.argmax(np.degrees(np.arctan2(-n_[:, 0], n_[:, 1])) > t_)], v_) for v_ in np.linspace(-1.02, .06, 14) for n_ in [cab.normal(u_, np.full(400, v_)) * cab.sign]]) for t_ in (8, 42, 74)]
    # the front end of the bed starts behind that corner: on the big car the two run through each other at the bottom
    q = np.array(sp['Bed_side']['poly'], float); low_ = (q[:, 0] < 4.51) & (q[:, 1] < .84); q[low_, 0] = np.maximum(q[low_, 0], np.interp(q[low_, 1], [.475, .84], [4.512, 4.472])); sp['Bed_side'] = dict(sp['Bed_side'], poly=q)
    LOW, s_of, L = g['LOW'], g['s_of'], g['LOWB'].L; GROUPS = os.environ.get('F150_GROUPS', '').split()

    def level(lod):
        near = lod == 0; sp['Tailgate']['bump'] = None; out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]
        tol, tolf = (.0016, .0024) if near else (.0026, .0034); edge = {'ROUND': ROUND, 'FOLD': FOLD, 'FLAT': FLAT}[os.environ.get('SKINR', 'FOLD' if near else 'FLAT')]; gapmin = .0044
        fine = dict(tol=tol, h=.092, emax=.092, rings=edge); rest = dict(tol=tol if near else .0034, h=.15 if near else .20, emax=.16 if near else .22, rings=FLAT)

        # On the street the picture's dark line is the gap: an open one is thinner than a pixel there and comes out as a row of light dashes.
        def P(key, mat=None, tint=None, base=rest, **k):
            s = sp[key]; k = dict(base, **k); k.setdefault('gap', (max(s['gap'], gapmin) if near else .0006) if s['gap'] > .0015 else s['gap']); return add(panel(s, mat=mat, tint=tint, **k))

        def forward(p):
            """a sheet across the nose: all of it looks ahead"""
            f = p['V'][p['F']]; w = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])[:, 0] < 0; p['F'] = np.where(w[:, None], p['F'][:, ::-1], p['F']); p['N'] = np.where(p['N'][:, :1] < 0, -p['N'], p['N']); return p

        def Gd(key, nu, nv, mat, tint=None, **k): return add(grid(sp[key], nu, nv, mat=mat, tint=tint, **k))

        def oval(name, S, c, a, b, off, mirror=False, k=.80, n=0, sink=.55):
            """a plain oval where the maker's badge would sit: chrome rim, dark middle (swap this one function for a real mark)"""
            n = n or (12 if near else 8); t = np.linspace(0, 2 * np.pi, n, endpoint=False); e = lambda q: np.c_[c[0] + a * q * np.cos(t), c[1] + b * q * np.sin(t)]; P_ = []
            N = np.repeat(unit(S.normal(c[0] + a * np.cos(t), c[1] + b * np.sin(t)).mean(0))[None], n, 0); W = lambda p, o: S.ev(p[:, 0], p[:, 1]) + N * o
            r0, r1, r2, r3 = W(e(1.), 0.), W(e(.97), off), W(e(k), off), W(e(k - .04), off * sink); out_ = unit(r1 - r1.mean(0)); j = np.roll(np.arange(n), -1)
            V = np.r_[r0, r1, r2, r3]; Nn = np.r_[out_, unit(N + out_ * .5), unit(N - out_ * .5), -out_]; F = [f for q in range(3) for i in range(n) for f in ((q * n + i, q * n + j[i], (q + 1) * n + j[i]), (q * n + i, (q + 1) * n + j[i], (q + 1) * n + i))]
            F = np.array(F); f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * Nn[F].mean(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]
            uv = lambda q: np.c_[a * q * np.cos(t) + a, b * q * np.sin(t) + b]; P_.append(raw(name + '_Rim', 'chrome', V, F, N=Nn, UV=np.r_[uv(1.), uv(.97), uv(k), uv(k - .04)], mirror=mirror, tint=CHROME, flat=False))
            q = np.r_[r3, [r3.mean(0)]]; F = np.array([[i, j[i], n] for i in range(n)]); f = q[F]
            if (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) @ N[0]).sum() < 0: F = F[:, ::-1]
            P_.append(raw(name + '_Face', 'grille', q, F, N=np.repeat(N[:1], n + 1, 0), UV=np.r_[uv(k - .04), [[a, b]]], mirror=mirror, tint=.05, flat=False)); return P_

        def ovalof(key, name, off, **k):
            q = sp[key]['poly']; c = (q.max(0) + q.min(0)) / 2; a, b = np.ptp(q, axis=0) / 2; return oval(name, sp[key]['S'], c, a, b, off, **k)

        def plate():
            # a made-up plate: a pale sheet and my own letters, seen from behind (never the recorded characters)
            pt = sp['Plate_R']; c = (pt['poly'].max(0) + pt['poly'].min(0)) / 2; p0 = pt['S'].ev(c[:1], c[1:])[0]
            lo, hi = pt['poly'].min(0), pt['poly'].max(0); uu, vv = np.meshgrid(np.linspace(lo[0], hi[0], 5), np.linspace(lo[1], hi[1], 5)); X = pt['S'].ev(uu.ravel(), vv.ravel())
            co = np.linalg.lstsq(np.c_[np.ones(len(X)), X[:, 1], X[:, 2]], X[:, 0], rcond=None)[0]; plane = lambda y_, z_: co[0] + co[1] * y_ + co[2] * z_ - .010
            add(panel(dict(pt, holes=[], off=.004), mat='trim', tint=(.72, .73, .74), tol=.002, h=.4, emax=.5, rings=FLAT, name='Plate', gap=0))
            if not near: return
            V, Fc = [], []; w, h, pitch, t = .026, .056, .0355, .0055; text = 'MTL 2670'
            for k, ch in enumerate(text):
                if ch == ' ': continue
                yc = p0[1] - (k - (len(text) - 1) / 2) * pitch
                for x0, y0, x1, y1 in np.array(STROKES[ch].split(), float).reshape(-1, 4):
                    a, b = np.array([x0 * w, y0 * h]), np.array([x1 * w, y1 * h]); d = (b - a) / np.hypot(*(b - a)); n = np.array([-d[1], d[0]]) * t / 2; a, b = a - d * t / 2, b + d * t / 2; q = np.array([a - n, b - n, b + n, a + n]); i = len(V)
                    V += [(plane(yc - (u - w / 2), p0[2] - h / 2 + v), yc - (u - w / 2), p0[2] - h / 2 + v) for u, v in q]; Fc += [(i, i + 1, i + 2), (i, i + 2, i + 3)]
            V = np.array(V); Fc = np.array(Fc); f = V[Fc]; bad = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])[:, 0] > 0; Fc[bad] = Fc[bad][:, ::-1]
            add(raw('Plate_No', 'trim', V, Fc, N=np.tile([-1., 0, 0], (len(V), 1)), mirror=False, tint=(.02, .03, .10), flat=False))

        def wall():
            # the engine bay's side, out to the front corner: from the front, through a wheel arch, one must not see the other side's inner skin
            add(grid(np.array([[(-.38, .60, .42), (-.38, .60, 1.12)], [(.62, .60, .42), (.62, .60, 1.12)]]), 2, 2, name='Nose_Side', mat='trim', tint=DARK, out='dir:0,1,0', mirror=True))
            add(raw('Dam_Rear', 'trim', [(.66, 0., .275), (.40, .76, .29), (.40, .76, .47), (.66, 0., .50)], [(0, 1, 2, 3)], tint=DARK))        # the back of the air dam, for a camera low behind the truck
            a = np.array([.60, .80, .95, 1.085]); G = np.stack([(lambda S, p, q: S.ev(p, q) - S.normal(p, q) * S.sign * .022)(sp[k]['S'], a * f, np.full(4, z)) for k, f, z in (('Air_Dam', .95, .275), ('Bumper_F', 1., .70))], 1); add(grid(G, 4, 2, name='Bumper_In', mat='trim', tint=DARK, out='in:0,0,.5', mirror=True))        # and of the bumper's ends, in front of the wheel
            add(raw('Cab_Gap', 'trim', [(-2.90, .85, .50), (-3.07, .955, .50), (-3.07, .988, .90), (-2.90, .85, .90), (-3.07, .938, 1.30), (-2.90, .85, 1.30)], [(0, 1, 2, 3), (3, 2, 4, 5)], tint=DARK))        # between cab and bed one saw the street on the other side
            q = raw('Cab_Back', 'trim', [(-2.965, 0., 1.29), (-2.925, .87, 1.27), (-2.895, .87, 1.50), (-2.925, .775, 1.395), (-2.955, 0., 1.395)], [(3, 2, 1, 0, 4)], tint=DARK, chart='Cab_Gap'); q['UV'] = q['UV'] * .03 + .01; add(q)        # and under the rear window, over the front of the bed

        def shell():
            # dark sheets behind the openings, so that nothing shows daylight through the nose
            Gd('Firewall', 4, 3, 'trim', DARK, out='dir:1,0,0'); Gd('Radiator', 4, 3, 'trim', DARK, out='dir:1,0,0'); Gd('Nose_Top', 3, 3, 'trim', DARK, out='up'); wall(); P('Air_Dam', mat='trim', tint=CLAD, h=.3, tol=.004, rings=FLAT, emax=.3, gap=0); P('Bumper_Filler', mat='trim', tint=DARK, h=.3, tol=.004, rings=FLAT, emax=.3, gap=0)
            forward(P('Dam_Back', mat='trim', tint=DARK, h=.4, tol=.012, rings=FLAT, emax=.5, gap=0))          # right behind the front bumper: its lower opening and the holes for the tow hooks are dark, not open

        def rows(k, *want):
            """rows of points along the pressings of a skin: (number of the big car's own line, how far beside it) or (an edge from edge_of(), how far beside it)"""
            out_ = []
            for l, ofs in want:
                l = np.asarray(sp[k]['lines'][l][0] if isinstance(l, int) else l, float); out_.append((l[::4] if len(l) > 80 else l, ofs))
            return dict(creases=out_, tie=True)

        def skin():
            soft = dict(wide=.004, blur=.02); wing, hood, roof = EDGES['Wing'], EDGES['Hood'], EDGES['Roof']
            P('Wing', base=dict(fine, emax=.088), holes=[], **soft, **rows('Wing', (wing, (-.024, .024)), (1, (0.,))))
            for k, m_ in (('Door_F', DOOR_L), ('Door_R', 0)): P(k, base=fine, mark=m_, holes=[], **soft, **rows(k, (1, (-.022, .022))))
            mid_ = [([(x, 0.), (x, .004)], (0.,)) for x in np.arange(*np.sort(sp['Hood']['poly'][:, 0])[[0, -1]] + [.05, 0], .088)]; P('Hood', base=fine, mark=HOOD, **soft, **rows('Hood', (0, (-.016, .016)), (hood, (0.,)), *mid_))        # mid_: points along the car's middle, close enough to bend
            P('Cab_side', **soft, **rows('Cab_side', *[(q, (0.,)) for q in EDGES['Cab']]))
            sp['Roof']['bump'] = None; P('Roof', base=dict(rest, h=.27, emax=.30), **soft, **rows('Roof', (roof[0], (0.,)), (roof[1], (0.,)), (roof[2], (0.,))))
            P('Bed_side', holes=[], **soft, **rows('Bed_side', (4, (-.016, .026)), (1, (0.,)))); P('Valance', **soft)
            P('Tailgate', base=dict(rest, rings=FOLD, h=.24, emax=.26), **soft); Gd('Seal_Gate', 4, 2, 'trim', DARK, out='dir:-1,-.3,0')
            for k in ('Seal_A2', 'Seal_C'): Gd(k, 5, 2, 'trim', DARK, out='dir:0,1,.2')          # the body behind the gaps of the doors: dark, not the street on the other side
            # and a dark strip, 12 cm wide, close behind every seam (wider between the doors, where the black panels on the pillar end): along the side one looks far in under the edge of a door, past the narrow seals of the big car
            def seam(name, S, Z): S, Z = np.asarray(S), np.asarray(Z); w = np.array([-1, 1]) * (.165 if name == 'Seam_B' else .06); a, b = (S[:, None] + w).ravel(), np.repeat(Z, 2); add(grid((LOW.ev(a, b) - LOW.normal(a, b) * LOW.sign * .016).reshape(-1, 2, 3), len(S), 2, name=name, mat='trim', tint=DARK, out='dir:0,1,.2', mirror=True))
            for k, z0, z1 in (('Seal_A', .485, 1.27), ('Seal_B', .49, 1.81), ('Seal_C', .515, 1.40)):
                c = LOW.inv(sp[k]['G'][:, 2]); c = c[np.argsort(c[:, 1])]; Z = np.linspace(z0, z1, 7); seam('Seam_' + k[-1], np.interp(Z, c[:, 1], c[:, 0]), Z)
            a, b = np.repeat([1.00, 1.12, 1.25], 2), np.array([.765, .835, .77, .845, .785, .855]); add(grid((LOW.ev(a, b) - LOW.normal(a, b) * LOW.sign * .016).reshape(3, 2, 3), 3, 2, name='Seam_V', mat='trim', tint=DARK, out='dir:0,1,0', mirror=True))        # between front wing and the panel under the lamp
            Gd('Seal_Hood', 4, 2, 'trim', DARK, out='dir:0,.5,1')

        def glass():
            gl = dict(mat='glass', rings=FLAT, h=.28, emax=.32, tol=.003, gap=-.02)
            P('Windscreen', **gl, off=-.0045); P('Glass_Side_F', **gl, off=-.0100, mark=DOOR_L); a = P('Glass_Side_R', **gl, off=-.0100); a['alpha'] = 1.3; a = P('Back_Glass', **gl, off=-.0045); a['alpha'] = 1.3

        def trim():
            fr = dict(mat='grille', tint=.012, h=.2, tol=.0036, rings=FOLD, emax=.2)       # satin, not piano black: a narrow flat strip of that mirrors one brick wall and looks like copper
            P('Applique_F', **fr, mark=DOOR_L); P('Applique_R', **fr)
            rb = dict(mat='trim', tint=RUBBER, h=.2, tol=.0034, rings=FLAT, emax=.16)
            P('Glass_Run_F', **rb, mark=DOOR_L); P('Glass_Run_R', **rb)
            Gd('Belt_F', 14 if near else 9, 2, 'trim', RUBBER, mark=DOOR_L, out='dir:0,1,0'); Gd('Belt_R', 12 if near else 8, 2, 'trim', RUBBER, out='dir:0,1,0')
            q = Gd('Roof_Ditch', 14 if near else 10, 2, 'trim', RUBBER, out='up', su=slice(0, 119), sv=slice(0, 7)); q['V'][:, 2] -= np.interp(q['V'][:, 0], [-2.86, -2.70], [.030, 0.]);        # its end stood out of the roof's back corner
            Gd('Screen_Trim', 8 if near else 6, 2, 'trim', RUBBER, out='up'); Gd('Screen_Trim_T', 10 if near else 6, 2, 'trim', RUBBER, out='up')
            Gd('Back_Seal', 2, 22 if near else 14, 'trim', RUBBER, out='dir:-1,0,.2', su=slice(1, 4))

        def chrome():
            ch = dict(mat='chrome', tint=CHROME, h=.22, tol=.0030 if near else .0036, rings=FOLD if near else FLAT, hrings=FOLD)
            P('Band', **ch); P('Bumper_F', **ch); P('Bumper_R', **ch)
            for q, m_ in ((0, DOOR_L), (1, 0)):
                Gd('Handle_%d' % q, 0, 4 if near else 3, 'chrome', CHROME, mark=m_, iu=(0, 3, 18, 45, 60, 63) if near else (1, 10, 53, 62)); Gd('Handle_Base_%d' % q, 5 if near else 3, 3, 'trim', .02, mark=m_, out='dir:0,1,0')

        def bars(k):
            """the upright bars of a grille opening, each a front and (near) two sides"""
            V, N, T, F = [], [], [], []; w, d0, d1 = .0024, -.010, -.040
            for q in sorted(q for q in sp if q.startswith('Grille_%s_Bar' % k)):
                G = sp[q]['G'].mean(1)[[0, -1]]; n = LOW.normal(*LOW.inv(G).T); s_ = unit(np.cross(n, [0, 0, 1.])); f, r = G + n * (d0 + .020), G + n * (d1 + .020)
                for a_, c_, nn, t_ in [(f - s_ * w, f + s_ * w, n, .34)] + ([(f + s_ * w, r + s_ * w, s_, .10), (r - s_ * w, f - s_ * w, -s_, .10)] if near else []):
                    i = len(V); V += [a_[0], c_[0], c_[1], a_[1]]; N += [nn[0], nn[0], nn[1], nn[1]]; T += [t_] * 4; F += [(i, i + 1, i + 2), (i, i + 2, i + 3)]
            V, N = np.array(V), np.array(N); T = np.array(T)[:, None] * [1., 1.01, 1.03]; add(raw('Grille_%s_Bars' % k, 'grille', V, facing(V, F, N), N=N, tint=T, flat=False))

        def face():
            P('Grille_Frame_0', off=-.004, mat='trim', tint=.016, h=.3, tol=.005 if near else .007, rings=FLAT, emax=.25)
            for k in 'UL':
                add(panel(dict(sp['Grille_%s_Back' % k], S=LOW), mat='trim', tint=.007, h=.3, tol=.01, emax=.3, rings=FLAT, gap=0, off=-.075 if near else -.040)); bars(k); Gd('Grille_%s_Chrome' % k, 4 if near else 3, 0, 'chrome', CHROME, out='dir:1,0,.1', iv=(1, 14, 30, 46, 58, 70, 82, 94, 110, 126, 139) if near else (1, 26, 50, 70, 90, 114, 139))
                if near:         # the thin bright edge round the opening
                    X = sp['Grille_%s_Line' % k]['G'].mean(1); i = pick(X[:, None], 15, False); n = LOW.normal(*LOW.inv(X).T); t_ = unit(np.gradient(X, axis=0)); s_ = np.cross(t_, n) * .0024; f = X + n * .0135; q = np.stack([f - s_, f + s_], 1); q[[0, -1], :, 1] = 0.
                    add(grid(q[i], 0, 0, iu=range(15), iv=(0, 1), name='Grille_%s_Edge' % k, mat='grille', tint=.42, out='dir:1,.1,0'))
            Gd('Badge_Surround', 3, 14 if near else 10, 'trim', .012, out='dir:1,0,.1', su=slice(1, 8))
            # behind the black middle of the bumper: five slats, a pad on either side; on the dam the tow hooks
            forward(P('Mid_Back', mat='trim', tint=DARK, h=.4, tol=.01, emax=.5, rings=FLAT, gap=0))
            for k in [k for k in sp if k.startswith('Mid_Slat')]: Gd(k, 5 if near else 3, 3 if near else 2, 'trim', CLAD, sv=[9, 0, 3] if near else [10, 2], out='dir:1,0,.1')
            P('Pad', mat='trim', tint=.020, h=.2, tol=.003 if near else .005, emax=.3, rings=FOLD, gap=0)
            Gd('Tow_Hook', 7 if near else 6, 3, 'trim', (.16, .13, .11))

        def lamps():
            # An open lamp: no glass over it (glass is one flat plate here), a black edge, a bright bezel with a deep inner fold, and the
            # reflectors as one sheet set back in it. Its picture is drawn from the big car's own reflectors: repaint().
            ring = dict(h=.3, tol=.0042 if near else .006, emax=.25, gap=0)
            P('Lamp_Edge', mat='gloss', tint=.008, rings=FLAT, **ring); P('Lamp_Bezel', mat='chrome', tint=.75, rings=FLAT, hrings=((0, 0, 0, 1.), (0, .030, .9, .30)), **ring)
            P('Lamp_Back', mat='lamp_head', tint=(.78, .80, .82), h=.2, emax=.25, tol=.003, rings=FLAT, gap=0, off=.050, name='Lamp_Pan')
            P('Amber', mat='lamp_ind', tint=AMBER, h=.2, tol=.0016, rings=FOLD if near else FLAT, gap=0)
            for k, nm in (('Side_Rail', 'Side_Bar'), ('Side_Rail.2', 'Side_Bar.2')): Gd(k, 6 if near else 4, 2, 'chrome', .8, name=nm, chart='Side_Bar', sv=slice(1, 8), out='dir:.6,.8,0')
            # the window in the chrome band over each lamp: a bright slope down to a dark mesh at its outer end
            ws = dict(h=.3, tol=.004, emax=.3, rings=FLAT)
            P('Pocket_slope', mat='chrome', tint=.8, gap=-.010, **ws); P('Pocket_back', mat='trim', tint=.045, gap=-.012, name='Pocket_Mesh', **ws)
            if near: Gd('Pocket_wall', 2, 9, 'gloss', .02, out='in:.80,.60,.937')
            P('Fog_Well_floor', mat='trim', tint=.010, h=.3, tol=.012, emax=.3, rings=FLAT, gap=-.006, name='Fog_Well'); P('Fog_Bezel', mat='trim', tint=CLAD, h=.2, tol=.004, rings=FLAT, hrings=FOLD); P('Fog_Lens', mat='lamp_head', tint=(.72, .74, .76), h=.2, tol=.002, rings=FLAT, gap=0)

        def tail():
            tl = dict(h=.3, tol=.005 if near else .007, rings=FLAT, emax=.25)
            P('Tail_Seal', mat='gloss', tint=GLOSS, **tl); P('Tail_Rim', mat='lamp_tail', tint=RED, **tl); P('Tail_Red_0', mat='lamp_tail', tint=(.20, .006, .005), **tl); P('Tail_Band_0', mat='lamp_tail', tint=(.66, .48, .47), **tl)
            lt = dict(h=.2, tol=.002, rings=FLAT, gap=0); P('Tail_Up_Cover', mat='lamp_brake', tint=REDHOT, **lt); P('Tail_Lo_Cover', mat='lamp_brake', tint=REDHOT, **lt); P('Rev_Clear', mat='lamp_rev', tint=(.85, .86, .88), **lt)
            add(panel(dict(name='Tail_Well', S=LOW, poly=np.array([(6.06, .885), (6.438, .885), (6.438, 1.258), (6.06, 1.258)]), holes=[], off=-.030), mat='trim', tint=DARK, h=.3, tol=.01, emax=.3, rings=FLAT, gap=0)); add(ovalof('Badge_R_field', 'Badge_Rear', .011, sink=.86)); add(ovalof('Badge_F_field', 'Badge_Front', .006)); plate()
            # the pull of the tailgate, the brake lamp over the rear glass
            P('Pull_Surround', mat='trim', tint=CLAD, h=.3, tol=.003, emax=.3, rings=FOLD if near else FLAT, hrings=FOLD, gap=0); P('Pull_Well_floor', mat='trim', tint=DARK, h=.3, tol=.006, emax=.3, rings=FLAT, gap=-.012, off=.012, name='Pull_Well'); P('Pull_Paddle', mat='chrome', tint=.7, h=.3, tol=.0016, emax=.12, rings=FLAT, gap=0)
            P('Stop_Base', off=.013, mat='trim', tint=CLAD, h=.06, tol=.003, emax=.09, rings=FOLD, gap=0); [P('Stop_%d' % k, off=.022, mat='trim', tint=(.55, .56, .58), h=.3, tol=.003, emax=.09, rings=FLAT, gap=0) for k in (1, 2)]; P('Stop_0', off=.022, mat='lamp_brake', tint=(.45, .012, .010), h=.3, tol=.003, emax=.09, rings=FLAT, gap=0)
            # the rear bumper between its two chrome ends: the black middle with the plate's pocket, the step on top, and dark behind and below
            P('Bumper_R_Centre', mat='trim', tint=CLAD, h=.2, tol=.004, emax=.3, rings=FOLD, gap=0); Gd('Pocket_Walls', 2, 7, 'trim', .014, out='in:-4.86,0,.70'); Gd('Pocket_Back', 2, 7, 'trim', .010, out='dir:-1,0,0')
            Gd('Step_Pad', 6 if near else 4, 7 if near else 5, 'trim', .020, out='dir:-.5,0,1'); Gd('Bumper_R_Back', 4 if near else 3, 5, 'trim', DARK, out='dir:0,0,-1'); Gd('Bumper_R_Gap', 2, 6, 'trim', .006, out='dir:-1,0,.3'); add(raw('Bumper_R_Wall', 'trim', [(-4.705, 0., .50), (-4.705, .92, .50), (-4.705, .92, .84), (-4.705, 0., .84)], [(0, 3, 2, 1)], tint=DARK)); add(raw('Bumper_R_In', 'trim', [(-4.786, .60, .540), (-4.786, .978, .555), (-4.786, .978, .735), (-4.786, .60, .735)], [(0, 1, 2, 3)], tint=DARK))        # In: seen from beside the front wheel, one looked into the hollow chrome

        def side():
            # mirrors: black housing, a glass, an arm and a foot; the door carries them
            Gd('Mirror_Shell', 8 if near else 7, 5 if near else 4, 'trim', CLAD, mark=DOOR_L); P('Mirror_Glass', mat='chrome', tint=.55, h=.2, tol=.003, rings=FLAT, mark=DOOR_L, gap=0)
            Gd('Mirror_Arm', 4, 4, 'trim', CLAD, mark=DOOR_L); P('Mirror_Foot', mat='trim', tint=CLAD, h=.2, tol=.003, rings=FLAT, mark=DOOR_L); P('Mirror_Back', mat='trim', tint=CLAD, h=.2, tol=.004, rings=FLAT, mark=DOOR_L); P('Sail', mat='trim', tint=CLAD, h=.3, tol=.003, emax=.3, rings=FLAT, mark=DOOR_L)
            if near:
                for q in 'LR': P('Wing_Badge_' + q, mat='trim', tint=.012, h=.3, tol=.002, emax=.3, rings=FOLD); add(figures('Wing_Name_' + q, sp['Wing_Badge_' + q]['S'], 'F-150', .125, .0275, .0335, .030, .0145, .0054, .0060, (.62, .63, .64)))
                for k in sorted(sp):
                    if k.startswith('Decal'): P(k, mat='trim', tint=(.30, .30, .32) if sp[k]['mat'] == 'decalgrey' else (.42, .010, .008) if sp[k]['mat'] == 'decalred' else (.02, .02, .02), h=.2, tol=.0012, rings=FLAT, off=.001, gap=0, min_edge=.002, deg=40)
                for i in (0, 1): Gd('Wiper_Arm_%d' % i, 4, 3, 'trim', .016); Gd('Wiper_Blade_%d' % i, 3, 3, 'trim', RUBBER)
            Gd('Cowl', 3, 7 if near else 5, 'trim', .016, out='up'); Gd('Aerial', 3, 5 if near else 4, 'gloss', GLOSS, out='in:-1.37,0,1.85', flip=None) if near else None

        def boards():
            Gd('Step_Board', 10 if near else 8, 4, 'trim', .03)
            for x in (-.95, -1.80, -2.62): add(raw('Step_Bracket', 'trim', [(x + .03, .80, .372), (x - .03, .80, .372), (x - .03, .74, .50), (x + .03, .74, .50)], [(0, 1, 2, 3)], tint=.02))

        def bed():
            Gd('Bed_Tub', 8 if near else 6, 8 if near else 6, 'trim', .026, out='in:-3.9,.4,1.1'); Gd('Bed_Front', 5, 4, 'trim', .026, out='in:-3.9,.4,1.1'); Gd('Bed_Front', 4, 4, 'trim', .026, out=(-3.9, .4, 1.1), name='Bed_Front_Out', chart='Bed_Front'); Gd('Gate_Inner', 4, 3, 'trim', .026, out='dir:1,0,0')
            Gd('Rail_Cap', 4 if near else 3, 11 if near else 8, 'trim', CLAD, out='up'); Gd('Gate_Cap', 5 if near else 4, 6 if near else 5, 'trim', CLAD, out='up'); Gd('Bed_Post', 3, 3, 'trim', .03, out='in:-4.5,.2,1.1')
            add(raw('Rail_In', 'trim', [(-2.95, .812, 1.352), (-4.70, .806, 1.388), (-4.70, .84, 1.24), (-2.95, .84, 1.21)], [(0, 1, 2, 3)], tint=.022, N=None))        # under the inner lip of the rail: one could look across the bed, past the top of its wall, to the back of the far side

        def under():
            Gd('Frame', 5, 3, 'trim', .03); Gd('Rear_Axle', 4, 5, 'trim', .03); Gd('Exhaust', 6, 4, 'trim', .06); Gd('Exhaust_Tip', 0, 7, 'chrome', .5, iu=(1, 2, 4, 5), out=None, flip=None) if near else None; Gd('Spare', 5, 6, 'trim', .02); Gd('Hitch_Tube', 2, 4, 'trim', .02) if near else None
            Gd('Bed_Under', 5, 3, 'trim', .02, out='dir:0,0,-1'); Gd('Floor_Pan', 6, 3, 'trim', .02, out='dir:0,0,-1')
            def rim_(cx):
                # the outer rim of a lining goes out behind the skin all the way round (it ends short of it on the big car, and one sees past it), and stays inside where the front corner draws in
                def f(G): d = (G - [cx, 0, .45]) * [1, 0, 1]; w = np.clip((G[..., 1:2] - .88) / .10, 0, 1); G = G + d / np.maximum(np.linalg.norm(d, axis=-1, keepdims=True), 1e-6) * .055 * w; G[..., 1] = np.minimum(G[..., 1], np.interp(G[..., 0], [.20, .27, .32, .42, .49, .6], [.985, .965, .945, .90, .88, .85])); return G
                return f
            for k in ('Arch_Liner_F', 'Arch_Liner_R'):
                x_ = 0. if k[-1] == 'F' else -3.683; Gd(k, 4 if near else 3, 10 if near else 8, 'trim', .008, out='in:%f,.7,.4' % x_, xf=rim_(x_)); Gd(k, 3, 8 if near else 7, 'trim', .008, out=(x_, .7, .4), xf=rim_(x_), name=k + '_Out', chart=k)

        def cabin():
            c_ = lambda k: (lambda c: (c.max(0) + c.min(0)) / 2)(sp[k]['G'].reshape(-1, 3))
            # cushions: two points to every corner of their section, or they come out as tents
            for k in ('Seat_Base', 'Seat_Back', 'Rear_Base', 'Rear_Back', 'Headrest', 'Rear_Headrest'):
                small = 'Head' in k; Gd(k, 0, 0, 'seat', SEAT, out=c_(k), iu=((0, 5, 60, 115, 121) if small else (0, 4, 100, 116, 121)) if near else (0, 8, 112, 121), iv=(8, 20, 36, 48, 64, 76, 92, 104) if near and not small and k[0] == 'S' else (8, 20, 42, 64, 76, 98) if near or not small else (14, 42, 70, 98))
            Gd('Dash_Top', 5 if near else 4, 5, 'interior', .022, out='up'); Gd('Dash_Front', 5 if near else 3, 4, 'interior', (.10, .10, .10), out='in:-1.6,0,1.2')
            Gd('Headlining', 5 if near else 4, 4 if near else 3, 'interior', LIGHT, out='in:-2,0,1.0'); Gd('Carpet', 4, 3, 'interior', .012, out='up'); Gd('Console', 5, 6, 'interior', .016, out=c_('Console'))
            Gd('Wheel_Rim', 10 if near else 8, 3, 'interior', .018, out=None)
            for q in 'FR':
                for k in ('Top', 'Mid', 'Low'): Gd('Door_%s_%s' % (k, q), 5 if near else 4, 2, 'interior', .02 if k != 'Mid' else .12, out='in:-1.6,0,1.0', mark=DOOR_L if q == 'F' else 0)
            for k in 'ABC': Gd('Trim_' + k, 8 if near else 5, 3, 'interior', LIGHT, out='in:-1.9,0,1.2')

        fn = dict(shell=shell, skin=skin, glass=glass, trim=trim, chrome=chrome, face=face, lamps=lamps, tail=tail, side=side, boards=boards, bed=bed, under=under, cabin=cabin)
        for k in (GROUPS or fn): fn[k]()
        return out

    # -- the wheel: X forward, Y outward, Z up, hub at the origin. The tire is drawn at its loaded radius (.968 of the detailed car's),
    #    the rim parts shrink with it, so that the game's own scaling of the wheel to its radius leaves everything where it was. --
    def wheel(lod):
        out = []; add = out.append; K = .968; kk = np.array([K, 1., K]); seg = (32, 20, 8)[lod]; ALLOY = (.44, .445, .455); SPk = g['SP']; sec = g['section']()
        pk = kit_pick(sec, (8, 6, 4)[lod]); half = [(float(r) * K, float(y)) for r, y in sec[pk]]
        full = half + [(r, -y) for r, y in half[-2::-1]]
        add(lathe(full[::-1], seg, 'Tyre', 'tire', smooth=30 if lod == 0 else 45, tint=.014, chart='tyre'))
        if lod == 0: add(sidewall([('GRIPWELL CALAMITY', 0.), ('275/65 R18', np.pi)], .286, half, h=.022, w=.0155))
        # closed on the inner side: seen from underneath or behind it is a wheel, not a hoop
        if lod < 2: add(lathe([(.2304, -.0975), (.0001, -.0975)], seg, 'Inner', 'trim', tint=.012, flip=True))
        if lod == 2:
            for nm, yy, sg in (('Inner', -.0975, -1.), ('Well', .080, 1.)):
                t_ = np.linspace(0, 2 * np.pi, 8, endpoint=False); q = np.r_[np.c_[.2304 * np.cos(t_), np.full(8, yy), .2304 * np.sin(t_)], [[0, yy, 0]]]
                F = np.array([[8, i, (i + 1) % 8] for i in range(8)]); f = q[F]; w = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])[:, 1] * sg < 0; F[w] = F[w][:, ::-1]
                add(raw(nm, 'trim' if sg < 0 else 'tire', q, F, N=np.tile([0, sg, 0.], (9, 1)), mirror=False, tint=.012, flat=False))
            V = [(0., .092, 0.)]; F = []; r_ = .226 * K
            for c in SPk: V += [(.05 * np.cos(c + s_), .093, .05 * np.sin(c + s_)) for s_ in (-.36, .36)] + [(r_ * np.cos(c + s_), .104, r_ * np.sin(c + s_)) for s_ in (-.17, .17)]
            for i in range(len(SPk)): b = 1 + 4 * i; F += [(0, b + 1, b), (b, b + 1, b + 3), (b, b + 3, b + 2)]
            V = np.array(V); F = np.array(F); f = V[F]; w = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])[:, 1] < 0; F[w] = F[w][:, ::-1]
            add(raw('Spokes', 'rim', V, F, N=np.tile([0, 1., 0], (len(V), 1)), mirror=False, tint=ALLOY, flat=False)); t_ = np.linspace(0, 2 * np.pi, 12, endpoint=False); q = np.c_[.226 * K * np.cos(t_), np.full(12, .080), .226 * K * np.sin(t_)]; F = np.array([[0, i + 1, i] for i in range(1, 11)])
            return out
        fc = sp['Wheel_Face']; n_ = 24 if lod == 0 else 16; t_ = np.linspace(0, 2 * np.pi, n_, endpoint=False); a = np.c_[.2385 * np.cos(t_), .2385 * np.sin(t_)]
        add(panel(dict(fc, poly=a, holes=fc['holes'][:6], mirror=False), deg=8, mat='rim', tint=ALLOY, tol=.0016 if lod == 0 else .0055, h=.05 if lod == 0 else .075, emax=.07 if lod == 0 else .11, min_edge=.003, gap=-.004, hgap=0, rings=FLAT,
                  hrings=((0, 0, 0, 1.), (0, .026, .9, .35)) if lod == 0 else FLAT, wide=.0025, blur=.007, blurall=True, name='Face'))
        n_ = 30 if lod == 0 else 14; ia = np.arange(n_) * 240 // n_
        add(grid(sp['Wheel_Lip'], 0, 0, iu=(0, 2, 5, 7) if lod == 0 else (0, 3, 7), iv=ia, mat='rim', tint=ALLOY, name='Lip'))
        add(grid(sp['Wheel_Barrel'], 0, 0, iu=(0, 3, 6, 9) if lod == 0 else (0, 4, 9), iv=ia, mat='rim', tint=.22, name='Barrel', flip=True, occ=.7))
        add(lathe([(.0001, .0125), (.175, .0125), (.175, -.0145)][::-1], 18 if lod == 0 else 8, 'Disc', 'rim', tint=.30)); add(lathe([(.0985, .0118), (.0945, .029), (.0001, .0305)][::-1], 10 if lod == 0 else 6, 'Hat', 'trim', tint=.06, flip=True))
        # the shield closes the wheel for whoever looks in between the spokes (the game leaves out the back of Inner): its corners reach out through the barrel, which ends behind it
        add(lathe([(.217 if lod == 0 else .229, -.030), (.05, -.034)][::-1], 14 if lod == 0 else 8, 'Shield', 'trim', tint=.004, flip=True)); add(grid(sp['Caliper'], 6 if lod == 0 else 4, 5 if lod == 0 else 4, mat='trim', tint=.10, out=(0, -.02, 0)))
        add(lathe([(.033, .073), (.029, .085), (.0001, .0845)][::-1], 14 if lod == 0 else 7, 'Cap', 'rim', tint=.5, smooth=80, flip=True))
        if lod == 0:
            for i, c in enumerate(SPk): add(lathe([(.0105, .084), (.0100, .090), (.0001, .0915)][::-1], 6, 'Lug_%d' % i, 'chrome', c=(.0675 * np.cos(c), 0, .0675 * np.sin(c)), tint=.5, chart='Lug', smooth=30, flip=True))
        for p in out:
            if p['name'] not in ('Tyre', 'Lettering', 'Inner'): p['V'] = p['V'] * kk
        return out

    def far():
        """the phone's truck: one closed skin cut into colours, so nothing lies on anything, and everything else welded to its edges"""
        from shapely.ops import unary_union
        out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]
        def lowpoly(k): q = sp[k]; return LOW.inv(q['S'].ev(q['poly'][:, 0], q['poly'][:, 1]))
        PG = lambda k: Polygon(lowpoly(k)).buffer(0); U = lambda b, *ks: unary_union([PG(k).buffer(b) for k in ks]).buffer(-b * .8)
        ends = lambda q: (q[:, 0] < 1.5e-3) | (q[:, 0] > L - 1.5e-3); clamp = lambda q: q.intersection(box(0, 0, L, 3)); shut = lambda q, r: q.buffer(r, join_style='mitre').buffer(-r, join_style='mitre')
        whole = clamp(unary_union([U(.016, 'Wing', 'Door_F', 'Door_R', 'Cab_side', 'Bed_side', 'Valance', 'Band', 'Bumper_F', 'Air_Dam', 'Bumper_R', 'Grille_Frame_0', 'Lamp_Lens', 'Tail_Rim'), box(6.35, .56, L, 1.40), box(0, .46, .95, 1.15), box(6.90, .529, L, .6)]).buffer(.01).buffer(-.01))
        firm = lambda q: shapely.set_precision(q, 1e-3); whole = firm(Polygon(biggest(whole).exterior).buffer(.03).buffer(-.03).difference(box(4.432, 1.392, 5, 3)).simplify(.016))      # the sheet folds in sharply behind the cab's corner: it ends on the corner
        grille = Polygon(np.r_[np.asarray(g['FRAME_T']), np.asarray(g['FRAME_B'])]).buffer(0); lamp = PG('Lamp_Lens'); tail = PG('Tail_Rim'); band = Polygon(PG('Band').union(box(0, .85, .5, 1.02)).exterior); panes = [PG('Glass_Side_F'), PG('Glass_Side_R')]
        post = shut(unary_union(panes + [PG('Applique_F'), PG('Applique_R')]), .06).intersection(box(3.15, 1.2, 3.56, 1.9))
        def rail(k):        # the bright bar across an opening of the grille
            q = LOW.inv(sp['Grille_%s_Chrome' % k]['G'].reshape(-1, 3)); z = float(np.median(q[:, 1])); return box(0, z - .009, float(q[:, 0].max()) - .01, z + .009)
        areas = [('Rail_U', rail('U'), 'trim', (.44, .45, .46)), ('Rail_L', rail('L'), 'trim', (.44, .45, .46)), ('Glass_F', panes[0], 'glass', None), ('Glass_R', panes[1], 'glass', None), ('Pillar', post, 'trim', .016),
                 ('Pocket', box(.565, .885, .70, .985), 'trim', .012), ('Slot', box(0, .925, .47, .952), 'trim', .012), ('Band', band, 'chrome', CHROME), ('Amber', box(.775, .855, .818, 1.022), 'lamp_ind', AMBER), ('Head', lamp.buffer(-.011).difference(box(0, .85, .775, 1.022)), 'lamp_head', (.62, .66, .70)),
                 ('Grille', shut(unary_union([grille, lamp, band]), .022).intersection(box(0, .70, 1.1, 1.16)), 'trim', .014),
                 ('Rev', box(6.274, 1.032, 6.45, 1.108).intersection(tail.buffer(-.012)), 'lamp_rev', (.62, .63, .64)), ('Tail_Lo', tail.buffer(-.012).intersection(box(6, .8, 6.5, 1.032)), 'lamp_brake', REDHOT), ('Tail', tail.buffer(-.012), 'lamp_tail', RED), ('Tail_Seal', tail, 'trim', .012),
                 ('Mouth', box(0, .500, .50, .632), 'trim', .012), ('Fog', box(.63, .538, .86, .634), 'trim', .012), ('Chrome', PG('Bumper_F').union(box(0, .47, .10, .655)), 'chrome', CHROME), ('Clad', box(0, .2, 1.12, .52), 'trim', CLAD),
                 ('Pull', box(7.10, 1.29, L, 1.45), 'trim', .012), ('Bed_Gap', box(4.396, .3, 4.414, 1.45), 'trim', .012), ('Middle_R', box(6.92, .40, L, .78), 'trim', CLAD), ('Chrome_R', box(6.30, .40, 6.93, .712), 'chrome', CHROME)]
        areas = [(nm, firm(q), mat, t) for nm, q, mat, t in areas]
        s_ = np.array([2.0, 2.8, 3.5, 4.2, 4.6, 5.4, 6.05]); shell = add(regions(LOW, whole, areas, ('paint', None), lines=[np.c_[s_, [1.17, 1.175, 1.185, 1.225, 1.25, 1.255, 1.25]]], h=.80, blur=.06, tol=.0145, emax=.8, open_=ends))      # a row of edges along the shoulder: the light runs straight there
        F_ = dict(rings=FLAT, h=.55, emax=.80, tol=.010, min_edge=.02, blur=.02, blurall=True, wide=.006, gap=-.012); sp['Roof']['bump'] = None; half = np.array([(0., -.2), (.9, -.2), (.9, .4), (0., .4)]); q = sp['Back_Glass']; side_ = np.sign(q['S'].ev(np.array([.5]), np.array([0.]))[0, 1])
        hood, roof = (add(panel(sp[k], mat='paint', **F_)) for k in ('Hood', 'Roof')); front = add(panel(sp['Windscreen'], mat='glass', **dict(F_, off=0.))); back = add(panel(dict(q, poly=np.array(Polygon(q['poly']).buffer(0).intersection(Polygon(half * [side_, 1])).exterior.coords)[:-1], mirror=True, open_=lambda q: np.abs(q[:, 0]) < 1.5e-3), mat='glass', **dict(F_, off=0.)))
        E_ = brink(shell); near_ = lambda P, x: P[np.linalg.norm(P - x, axis=1).argmin()]

        def pin(p, to, x=None, r=1e-4):
            """the points of p's open edge at x (or the nearest one to `to`), and all within r of it, move to `to`"""
            q = near_(brink([p]), to if x is None else x); p['V'][np.linalg.norm(p['V'] - q, axis=1) < r] = to
        top_, foot = near_(E_, (-2.905, .758, 1.833)), near_(E_, (-2.94, .873, 1.383))        # where roof, rear glass and side meet, and where the glass ends on the bed
        pin(roof, top_, r=.03); pin(back, top_, r=.035); pin(back, foot, r=.05); pin(hood, near_(E_, (.858, 0., 1.15)), (.86, 0, 1.14)); pin(hood, near_(E_, (-.45, .826, 1.326)), (-.45, .83, 1.32)); pin(front, near_(E_, (-.544, .826, 1.351)), (-.52, .826, 1.34), r=.05)
        for p in (roof, front): pin(p, near_(E_, (-1.118, .747, 1.799)), (-1.118, .75, 1.79))
        snap([hood, roof, front, back], shell); lip = brink([roof])
        for p in (front, back):      # the glass ends behind the lip of the roof
            for x in brink([p]):
                if np.linalg.norm(lip - x, axis=1).min() < .12 and np.linalg.norm(E_ - x, axis=1).min() > 1e-4 and x[2] > 1.75: i = np.linalg.norm(p['V'] - x, axis=1) < 1e-4; n_ = p['N'][i][0]; p['V'][i] += kit_unit(np.array([[0, 0, 1.] - n_ * n_[2]]))[0] * (.012 if p is back else .03) * [1, 0, 1] - n_ * [.007, 0, .007]        # the rear one a little only: further up it came out through the roof's round end

        def stitch(name, mat, tint, A, B, look):
            """a strip between two rows of points, both from the car's middle outward: its corners are those very points, so no line can open"""
            i = j = 0; F = []; na, nb = len(A), len(B); V = np.r_[A, B]
            while i < na - 1 or j < nb - 1:
                if j == nb - 1 or (i < na - 1 and np.linalg.norm(A[i + 1] - B[j]) <= np.linalg.norm(A[i] - B[j + 1])): F.append((i, i + 1, na + j)); i += 1
                else: F.append((i, na + j + 1, na + j)); j += 1
            f = V[np.array(F)]; F = np.array(F)[np.linalg.norm(np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]), axis=1) > 1e-6]; N = np.tile(kit_unit(np.array([look], float)), (len(V), 1)); return add(dict(raw(name, mat, V, facing(V, F, N), N=N, tint=tint, flat=False), centre=True))
        row = lambda P, ok: (lambda q: q[np.argsort(q[:, 1])])(np.unique(P[[bool(ok(x)) for x in P]], axis=0))
        side = lambda P, ok: (lambda q: q[np.argsort(-q[:, 2])])(np.unique(P[[bool(ok(x)) for x in P]], axis=0)); q_ = LOW.inv(E_)
        stitch('Post_R', 'paint', None, side(E_[np.abs(q_[:, 0] - 4.432) < .004], lambda x: x[2] > 1.38), side(brink([back]), lambda x: x[1] > .70), (-1, .3, 0))        # the back of the cab beside the glass
        stitch('Cowl', 'trim', CLAD, row(brink([hood]), lambda x: x[0] < -.10 and x[2] > 1.325 and x[1] < .84), row(brink([front]), lambda x: x[2] < 1.36), (0, 0, 1))
        # the bed: from the skin's top edge over the rail, down its side and across the floor; the cab's back wall hangs from the foot of the rear glass
        rail = E_[(E_[:, 0] < -2.89) & (E_[:, 0] > -4.81) & (E_[:, 2] > 1.34) & (E_[:, 2] < 1.40) & (E_[:, 1] > .7)]; rail = rail[np.argsort(rail[:, 0])]; n = len(rail); x_ = np.clip(rail[:, 0], -4.79, -3.03); y_ = np.where(np.abs(x_ + 2 * BACK) < .62, .55, .80); V = np.r_[rail, np.c_[rail[:, 0], np.full(n, .80), rail[:, 2]], np.c_[x_, y_, np.full(n, .845)], np.c_[x_, np.zeros(n), np.full(n, .845)]]
        N = np.repeat(kit_unit(np.array([(0, .1, 1.), (0, -.6, .8), (0, -.6, .8), (0, 0, 1.)])), n, 0); F = [f for k in range(3) for i in range(n - 1) for a in [k * n + i] for f in ((a, a + 1, a + n + 1), (a, a + n + 1, a + n))]; add(dict(raw('Bed', 'trim', V, facing(V, F, N), N=N, tint=.026, flat=False), centre=True))
        wall = lambda A, x: np.array([(x, 0., .845), (x, .82, .845)]); g_ = row(brink([back]), lambda x: x[2] < 1.45); stitch('Bed_Front', 'trim', .022, g_, wall(g_, -3.04), (-1, 0, .1))
        t_ = row(E_, lambda x: x[0] < -4.77 and x[2] > 1.38); c_ = t_ * [0, 1, 1] + [-4.79, 0, 0]; c_[-1, 1] = .80; stitch('Gate_Cap', 'trim', CLAD, t_, c_, (0, 0, 1)); stitch('Gate_Inner', 'trim', .026, c_, wall(t_, -4.785), (1, 0, 0))

        # the lower edge of the skin, from the middle of the rear bumper round to the middle of the nose, read off the skin itself:
        # arch linings and underside start at these very points, so no line can open between them
        a, b = rim_mid(brink(shell)); low = brink(shell, a, b); floor_ = []; done = set()
        for cx, reach, out_ in ((-2 * BACK, .515, .85), (0., .50, .74)):
            at_ = [i for i in range(len(low)) if abs(low[i, 0] - cx) < reach and (low[i, 2] > .52 or abs(low[i, 0] - cx) > .38) and low[i, 1] > out_]; at_ = list(range(at_[0], at_[-1] + 1)); R = low[at_]; n = len(R)
            Q = np.c_[R[:, 0], np.full(n, .56), R[:, 2] + .05 * np.clip((R[:, 2] - .5) / .5, 0, 1)]; c = np.array([cx, 0, .45]); V = np.r_[R, Q]; t = (c - R) * [1, 0, 1]; N = np.r_[kit_unit(t), kit_unit(kit_unit(t) + [0, 1, 0])]
            F = [f for i in range(n - 1) for f in ((i, i + 1, n + i + 1), (i, n + i + 1, n + i))]; F += [(n, n + i, n + i + 1) for i in range(1, n - 1)]
            add(raw('Arch_%s' % ('R' if cx < 0 else 'F'), 'trim', V, facing(V, F, N), N=N, tint=.008, flat=False)); done |= set(at_[1:-1])
            if cx < 0: up = [f for f in F if V[list(f), 2].max() > .90]; ix = sorted({i for f in up for i in f}); W_ = V[ix]; M_ = kit_unit(-np.r_[kit_unit(t), kit_unit(kit_unit(t) + [0, 1, 0])][ix] + [0, 0, .3]); add(raw('Wheelhouse', 'trim', W_, facing(W_, [[ix.index(i) for i in f] for f in up], M_), N=M_, tint=.026, flat=False))        # its back stands in the bed
            floor_ += [(at_[0] + .5, Q[0]), (at_[-1] - .5, Q[-1])]
        ch = np.array([v for _k, v in sorted([(i, low[i]) for i in range(len(low)) if i not in done] + floor_, key=lambda t: t[0])]); mid = np.abs(ch[:, 1]) < 1e-3; ch = ch[~mid]; n = len(ch)
        V = np.r_[[a], ch, ch * [1, -1, 1], [b]]; l_, r_ = lambda i: 1 + i, lambda i: 1 + n + i; F = [(0, l_(0), r_(0)), (2 * n + 1, r_(n - 1), l_(n - 1))]
        for i in range(n - 1): F += [(l_(i), r_(i), l_(i + 1)), (r_(i), r_(i + 1), l_(i + 1))]
        N = np.tile([0., 0, -1], (len(V), 1)); add(raw('Underside', 'trim', V, facing(V, F, N), N=N, mirror=False, tint=.006, flat=False))

        Gd = lambda k, nu, nv, mat, tint=None, **kw: add(grid(sp[k], nu, nv, mat=mat, tint=tint, **kw))
        # step boards: top, outer edge and both ends
        X = np.array([(-.70, .87, .905), (-.90, .83, 1.018), (-2.88, .80, 1.005)]); V = np.array([v for x, y0, y1 in X for v in ((x, y0, .376), (x, y1, .376), (x, y1 - .03, .330))]); N = np.tile([(0, 0, 1.), (0, .6, .8), (0, 1., -.2)], (3, 1))
        F = [f for i in (0, 3) for f in ((i, i + 1, i + 4), (i, i + 4, i + 3), (i + 1, i + 2, i + 5), (i + 1, i + 5, i + 4))] + [(0, 1, 2), (6, 7, 8)]; under_ = [f for i in (0, 3) for f in ((i + 2, i, i + 3), (i + 2, i + 3, i + 5))]; N[:3] += [.6, 0, 0]; N[6:] -= [.6, 0, 0]
        F = np.r_[facing(V, F, N), facing(V, under_, np.tile([0, -.6, -1.], (9, 1)))]; add(raw('Step_Board', 'trim', V, F, N=N, tint=.03, flat=False))
        # the blank ovals front and rear (eight corners, no middle point), the plate with its dark rim
        for nm, S, c, a_, b_, off, tint in (('Badge_Front', sp['Badge_F_field']['S'], (0., .938), .112, .049, .012, .05), ('Badge_Rear', sp['Badge_R_field']['S'], None, .116, .049, .010, .05)):
            pl = sp['Badge_F_field' if 'F' in nm else 'Badge_R_field']['poly']; c = (pl.max(0) + pl.min(0)) / 2; t = np.linspace(0, 2 * np.pi, 8, endpoint=False) + np.pi / 8
            e_ = lambda k: np.c_[c[0] + a_ * k * np.cos(t) * 1.06, c[1] + b_ * k * np.sin(t) * 1.06]; n_ = kit_unit(np.asarray(S.normal(e_(1.)[:, 0], e_(1.)[:, 1])).mean(0)[None]); V = np.r_[S.ev(*e_(1.).T) + n_ * off, S.ev(*e_(.78).T) + n_ * off]; N = np.repeat(n_, 16, 0)
            add(raw(nm + '_Rim', 'chrome', V, facing(V, [f for i in range(8) for f in ((i, (i + 1) % 8, 8 + (i + 1) % 8), (i, 8 + (i + 1) % 8, 8 + i))], N), N=N, mirror=False, tint=CHROME, flat=False)); add(raw(nm, 'trim', V[8:], facing(V[8:], [(0, i, i + 1) for i in range(1, 7)], N), N=N[8:], mirror=False, tint=tint, flat=False))
        pt = sp['Plate_R']; c = (pt['poly'].max(0) + pt['poly'].min(0)) / 2; y_, z_ = (float(v) for v in pt['S'].ev(c[:1], c[1:])[0][1:]); x_ = float(LOW.ev(np.array([L]), np.array([z_]))[0, 0]) - .012; W_ = lambda w, h, x: np.array([(x, y_ - w, z_ - h), (x, y_ + w, z_ - h), (x, y_ + w, z_ + h), (x, y_ - w, z_ + h)]); N = np.tile([-1., 0, 0], (4, 1))
        for nm, w, h, x, t in (('Plate_Rim', .172, .094, x_, .012), ('Plate', .148, .070, x_ - .004, (.60, .61, .63))): V = W_(w, h, x); add(raw(nm, 'trim', V, facing(V, [(0, 1, 2), (0, 2, 3)], N), N=N, mirror=False, tint=t, flat=False))
        m_ = Gd('Mirror_Shell', 5, 3, 'trim', CLAD, mark=DOOR_L, out=(lambda c: (c.max(0) + c.min(0)) / 2)(sp['Mirror_Shell']['G'].reshape(-1, 3)))
        # the housing is a cone open at the back: a glass across it, or from behind one looks in
        r_ = m_['V'][m_['V'][:, 0] < m_['V'][:, 0].min() + 1e-3]; r_ = np.unique(np.round(r_, 4), axis=0); r_ = r_[np.argsort(np.arctan2(r_[:, 2] - r_[:, 2].mean(), r_[:, 1] - r_[:, 1].mean()))]; k_ = len(r_); N = np.tile([-1., 0, 0], (k_, 1))
        add(raw('Mirror_Glass', 'trim', r_, facing(r_, [(0, i, i + 1) for i in range(1, k_ - 1)], N), N=N, tint=.05, mark=DOOR_L, flat=False))
        # points close to the middle were moved onto it, and a few paint triangles between them now stand upright in the car's middle: seen edge on, a dotted bright line down the bumper
        for p in shell: p['F'] = p['F'][(np.abs(p['V'][p['F']][:, :, 1]) > 1e-6).any(1)]
        return out
    return dict(level=level, wheel=wheel, far=far)


def brink(ps, a=None, b=None):
    """the points on the open edge of a sheet made of several parts. With a and b: in their order along the edge, from a to b, below the height of the lamps"""
    V = np.concatenate([p['V'] for p in ps]); o = np.cumsum([0] + [len(p['V']) for p in ps[:-1]]); F = np.concatenate([p['F'] + k for p, k in zip(ps, o)]); _u, first, inv = np.unique(np.round(V * 1e4).astype(np.int64), axis=0, return_index=True, return_inverse=True); f = inv.ravel()[F]
    u, n = np.unique(np.sort(np.r_[f[:, :2], f[:, 1:], f[:, [2, 0]]], axis=1), axis=0, return_counts=True); e = u[n == 1]
    if a is None: return V[first[np.unique(e)]]
    P = V[first]; way = {}; import heapq
    for i, j in e:
        if max(P[i, 2], P[j, 2]) < 1.07: way.setdefault(int(i), []).append(int(j)); way.setdefault(int(j), []).append(int(i))
    at_ = lambda x: min(way, key=lambda i: np.linalg.norm(P[i] - x)); s, t = at_(a), at_(b); heap = [(0., s, (s,))]; seen = set()
    while heap:
        d, i, row = heapq.heappop(heap)
        if i == t: return P[list(row)]
        if i in seen: continue
        seen.add(i); [heapq.heappush(heap, (d + float(np.linalg.norm(P[i] - P[j])), j, row + (j,))) for j in way[i] if j not in seen]
    raise ValueError('the lower edge of the skin is not one line')


def rim_mid(rim):
    """the lowest points of a sheet's edge on the car's middle line: behind and in front"""
    m = rim[np.abs(rim[:, 1]) < 1e-3]; return [q[q[:, 2].argmin()] for q in (m[m[:, 0] < -2], m[m[:, 0] > 0])]


def snap(parts, shell, reach=.10):
    """weld: the loose panels (roof, hood, glass, tailgate) lie a centimeter or two inside the opening they fill, and from a low or a high
    camera that is a line of daylight. Every point on a panel's outer edge within reach of the shell's own edge moves onto it, and where the
    shell's edge bends between two of them, the corner points of the shell are added to the panel's edge, so that no wedge opens."""
    def edges(ps):
        V = np.concatenate([p['V'] for p in ps]); o = np.cumsum([0] + [len(p['V']) for p in ps[:-1]]); F = np.concatenate([p['F'] + k for p, k in zip(ps, o)])
        key = np.round(V * 1e4).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); E = np.sort(np.r_[inv[F[:, :2]], inv[F[:, 1:]], inv[F[:, [2, 0]]]], axis=1)
        u, n = np.unique(E, axis=0, return_counts=True); return V, inv, u[n == 1]
    V, inv, E = edges(shell); first = np.zeros(inv.max() + 1, int); first[inv[::-1]] = np.arange(len(inv))[::-1]; A, B = V[first[E[:, 0]]], V[first[E[:, 1]]]; D = B - A; L2 = np.maximum((D * D).sum(1), 1e-12); W = V[first[np.unique(E)]]
    for p in parts:
        Vp, ip, Ep = edges([p]); first_p = np.zeros(ip.max() + 1, int); first_p[ip[::-1]] = np.arange(len(ip))[::-1]; moved = set()
        for k in np.unique(Ep):
            i = np.nonzero(ip == k)[0]; q = Vp[i[0]]
            if abs(q[1]) < 1e-3: continue
            t = np.clip(((q - A) * D).sum(1) / L2, 0, 1); c = A + D * t[:, None]; d = np.linalg.norm(c - q, axis=1); j = d.argmin()
            if d[j] <= reach:
                moved.add(int(k))
                if d[j] > 1e-5: p['V'][i] = c[j]
        n0 = len(p['V']); new = {k: [] for k in PER_POINT}; F = []; nrm = p['N'][p['F']].mean((0, 1))
        for u_, v_ in Ep:
            if u_ not in moved or v_ not in moved: continue
            a, b = first_p[u_], first_p[v_]; pa, pb = p['V'][a], p['V'][b]; e = pb - pa; L = e @ e
            if L < 1e-9: continue
            t = ((W - pa) @ e) / L; c = pa + e * t[:, None]; d = np.linalg.norm(W - c, axis=1); w = np.nonzero((t > .02) & (t < .98) & (d > 2e-3) & (d < .06))[0]
            if not len(w): continue
            w = w[np.argsort(t[w])]; ids = []
            for q in w:
                ids.append(n0 + len(new['V'])); tt = t[q]
                for k in PER_POINT: new[k].append(np.asarray(p[k])[a] * (1 - tt) + np.asarray(p[k])[b] * tt)
                new['V'][-1] = W[q]
            ring = [a] + ids + [b]
            for x, y in zip(ring[1:-1], ring[2:]):
                P_ = lambda i: p['V'][i] if i < n0 else new['V'][i - n0]
                f = (a, x, y); nn = np.cross(P_(f[1]) - P_(f[0]), P_(f[2]) - P_(f[0])); F.append(f if nn @ nrm >= 0 else f[::-1])
        if F:
            for k in PER_POINT: p[k] = np.concatenate([np.asarray(p[k]), np.array(new[k])])
            if p.get('tint') is not None and np.ndim(p['tint']) == 2: p['tint'] = np.concatenate([p['tint'], np.zeros((len(new['V']), 3))])
            p['F'] = np.r_[p['F'], F]
            for k in ('N',): p[k] = kit_unit(p[k])


def colours(parts):
    """fills in the colour of anything left open (paint and glass are white: the game colours them)"""
    for p in parts:
        t = p['tint']; p['tint'] = np.broadcast_to(np.asarray(1. if t is None else t, float), (len(p['V']), 3)).copy()
    return parts


def repaint(n, o, D):
    """The insides of the lamps, and the tailgate's name, drawn from the recording (redraw.py). The bake looks at a lamp's flat sheet and finds
    its clear cover or its empty can; and the name pressed into the big car's tailgate is in the maker's own letters: here it is in plain strokes."""
    import cv2
    from record import cached
    from redraw import Picture, onto
    sp, g = cached(os.path.join(DESIGN, BUILD), run, os.path.join(DESIGN, 'f150', 'work', 'spec.pkl'), KEEP); LOW, L = g['LOW'], g['LOWB'].L; quicken(LOW)
    of = lambda *names: [p for ps in D['levels'] for p in ps if p['name'] in names and not p.get('side')]
    # head lamp: rows of mirrors in a dark can, the projector, satin pieces and bright tips; and the amber strip
    p = Picture(LOW, .54, 1.09, .77, 1.115).add(sp, ('Refl_Up', 'Refl_Low', 'Side_Refl', 'Slope_Lo', 'Beam_Bowl'), .95).add(sp, ('Bezel_Satin', 'Shoulder_Up'), .52).add(sp, ('Beam_Cap', 'Beam_Leg', 'Tip', 'Side_Rail'), 1.).add(sp, ('Lamp_Back',), .02)
    n, o = onto(n, o, of('Lamp_Pan'), p, p.shade(low=.22, deep=.55), slope=.7)
    p = Picture(LOW, .76, .83, .84, 1.04).add(sp, ('Amber_Refl',), .80).add(sp, ('Amber_Line', 'Amber_Tooth'), 1.); n, o = onto(n, o, of('Amber'), p, .25 + .75 * p.shade(low=.35))
    # the mesh in the window over the lamp, the fog lamp
    p = Picture(LOW, .55, .72, .87, 1.0).add(sp, ('Pocket_h', 'Pocket_v'), 1.); n, o = onto(n, o, of('Pocket_Mesh'), p, p.shade(low=.6), slope=.4)
    S = sp['Fog_Lens']['S'].S; p = Picture(S, .765, .865, .545, .645).add(sp, ('Fog_Can',), .55).add(sp, ('Fog_Refl',), .90).add(sp, ('Fog_Bulb',), 1.); n, o = onto(n, o, of('Fog_Lens'), p, p.shade(low=.15, deep=.4), slope=.7)
    # tail lamps: red mirrors with a bulb between two fins, and the clear one
    p = Picture(LOW, 6.06, 6.44, .885, 1.26).add(sp, ('Tail_Up_Refl', 'Tail_Lo_Refl', 'Tail_Up_Box', 'Tail_Lo_Box'), .85).add(sp, ('Tail_Up_Fin', 'Tail_Lo_Fin', 'Tail_Up_Bulb', 'Tail_Lo_Bulb', 'Rev_Refl'), 1.); n, o = onto(n, o, of('Tail_Up_Cover', 'Tail_Lo_Cover', 'Rev_Clear'), p, .12 + .88 * p.shade(low=.15, deep=.35), slope=.6)
    # the name on the tailgate: raised plain strokes, 3 mm high, in the smooth lower part of the pressing
    t = sp['Tailgate']; full = t['S']; full.inv = lambda X: (lambda q: np.c_[np.where(np.asarray(X)[:, 1] < 0, 2 * L - q[:, 0], q[:, 0]), q[:, 1]])(LOW.inv(X)); word = shapely.unary_union([Polygon(q) for q in strokes('F-150', L, .938, .070, .080, .140, .0170)]); face = Picture(full, L - .52, L + .52, .858, .985); A, B = face.q[..., 0], face.q[..., 1]; pts = shapely.points(A, B); d = np.where(shapely.contains(word, pts), 1, -1) * shapely.distance(pts, word.boundary)
    x = np.clip((d + .0016) / .0036, 0, 1); h = .0030 * x * x * (3 - 2 * x) - .0; X = face.P + face.out * h[..., None]; face.N = face._slope(X, slice(None), slice(None)); wall = np.exp(-(d / .0030) ** 2) * (d < .0035)
    keep = np.median(np.concatenate([o[r, c][w] for q in of('Tailgate') for r, c, s_, z_ in [_spots(q, full, len(o))] for w in [(np.abs(s_ - L) < .5) & (np.abs(z_ - .92) < .055)]]))
    face.c[:] = 1.; n, o = onto(n, o, of('Tailgate'), face, keep * (1 - .42 * wall), where=lambda a, b: (np.abs(a - L) < .515) & (b > .860) & (b < .983), slope=1.4)
    # the seam round the fuel door: half a picture point wide, so the bake left a broken row of dots. One even line instead.
    ring = shapely.LinearRing(np.array(sp['Fuel_door']['poly'], float)[:, :2])
    for q in of('Bed_side'):
        r, c, s_, z_ = _spots(q, sp['Bed_side']['S'], len(o)); d = shapely.distance(shapely.points(s_, z_), ring); w = d < .013; far = (d >= .013) & (d < .03)
        o[r[w], c[w]] = np.median(o[r[far], c[far]], axis=0) * (1 - .45 * np.exp(-(d[w] / .0042) ** 2)).reshape((-1,) + (1,) * (o.ndim - 2))
    # one black spot on the rear roof post, where the bake's look met the roof's end underneath
    from sheet import raster
    for q in of('Cab_side'):
        X = [raster(q, q['V'][:, k], len(o)) for k in range(3)]; r, c = X[0][0], X[0][1]; d = np.linalg.norm(np.stack([x[2] for x in X], 1) - (-2.769, .710, 1.834), axis=1); w = d < .020; far = (d >= .020) & (d < .032); o[r[w], c[w]] = np.median(o[r[far], c[far]], axis=0)
    return n, o


def _spots(p, S, size):
    from sheet import raster
    X = [raster(p, p['V'][:, k], size) for k in range(3)]; q = S.inv(np.stack([x[2] for x in X], 1)); return X[0][0], X[0][1], q[:, 0], q[:, 1]
