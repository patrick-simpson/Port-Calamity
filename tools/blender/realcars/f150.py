# The 2018 F-150 SuperCrew at game size. See cars/RECIPE.md for the order of work; bolt.py is the worked example.
# level(0) near, level(1) street, wheel(0..2), far() the phone level.
import sys, os
import numpy as np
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
SKIP = r'(FL|FR|RL|RR)_.*|Ground|Backdrop|Stone.*|Trees'        # the wheels (placed four times) and the setting
TWIN = {'Arch_Liner_F_Out': ('Arch_Liner_F',), 'Arch_Liner_R_Out': ('Arch_Liner_R',), 'Bed_Front_Out': ('Bed_Front',), 'Plate': ('Plate_R',), 'Plate_No': (), 'Lamp_Window': ()}                   # small part -> the detailed objects it stands for
REACH = [(('Seat_', 'Rear_', 'Headrest', 'Console', 'Room_Mirror', 'Camera_Pod'), .040, .100)]
PLAIN = {}
# the driver's hips: across (left), up (CUSHION in vehicleSpecs.ts gives the real height), forward of the middle of the wheels. The seat base runs x -1.89 to -1.33 in the big car's frame.
DRIVER = (.40, .55, .22)
SHIFT = {}
SNOWFREE = ('Lamp_', 'Fog_', 'Tail_', 'Rev_', 'Stop_', 'Amber', 'Side_Clear', 'Grille_Shut')


def bn(n):
    """the detailed car's name for a part the recording called name.N (Blender counts duplicates .001, .002, ...)"""
    import re
    m = re.match(r'(.*)\.(\d+)$', n); return n if not m else '%s.%03d' % (m.group(1), int(m.group(2)) - 1)


def source(p):
    """names of the detailed car's objects this small part stands for"""
    n = p['name']; return tuple(bn(x) for x in (TWIN[n] if n in TWIN else (n,)))


def weight(chart):
    """how sharp each panel is on the picture sheet, 1 = as the painted skin"""
    c = chart
    if c.startswith(('Badge', 'Plate', 'Wing_Figs')): return .8
    if c.startswith(('Grille', 'Lamp', 'Tail', 'Amber', 'Fog')): return 2.0
    if c.startswith(('Windscreen', 'Glass', 'Back_Glass')): return .06
    if c.startswith(('Shell', 'Floor', 'Firewall', 'Frame', 'Bed_Under', 'Bed_Side_In', 'Arch_Liner', 'Headlining', 'Carpet')): return .13
    if c.startswith(('Seat', 'Rear', 'Head', 'Dash', 'Trim', 'Door_', 'Console', 'Room', 'Steer')): return .5
    if c.startswith(('Bed_Tub', 'Bed_Front')): return .6
    return 1.


def marks(L):
    """where the glow of the lamps sits, left side"""
    at = lambda n: np.mean([p['V'].mean(0) for p in L[1] if p['name'] == n and not p.get('side')], 0); return dict(HEAD=at('Lamp_Lens'), TAIL=at('Tail_Rim'))


# Colours are linear albedo. Paint takes its colour from the game.
CLAD, GLOSS, DARK, CHROME, RUBBER = .024, .010, .004, .85, .012
SILVER = (.62, .63, .64); LIGHT = (.30, .29, .27); SEAT = (.30, .285, .26)
AMBER = (1., .36, .03); RED = (.42, .010, .008); REDHOT = (.80, .022, .016); REDDARK = (.075, .003, .003)


def kit_unit(N): return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)


def kit_pick(sec, n):
    """n indices along a half-section (radius, y) that lose the least shape when the rest is drawn straight"""
    from kit import pick
    return pick(np.c_[sec, np.zeros(len(sec))][:, None, :], n, False)


def recipe(sp, g):
    LOW, s_of, L = g['LOW'], g['s_of'], g['LOWB'].L; GROUPS = os.environ.get('F150_GROUPS', '').split()

    def level(lod):
        near = lod == 0; out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]
        tol, tolf = (.0016, .0024) if near else (.0026, .0034); edge = {'ROUND': ROUND, 'FOLD': FOLD, 'FLAT': FLAT}[os.environ.get('SKINR', 'FOLD' if near else 'FLAT')]; gapmin = .0044 if near else .0060
        fine = dict(tol=tol, h=.084, emax=.088, rings=edge); rest = dict(tol=tol if near else .0034, h=.125 if near else .18, emax=.14 if near else .20, rings=FLAT)

        def P(key, mat=None, tint=None, base=rest, **k):
            s = sp[key]; k = dict(base, **k); k.setdefault('gap', max(s['gap'], gapmin) if s['gap'] > .0015 else s['gap']); return add(panel(s, mat=mat, tint=tint, **k))

        def Gd(key, nu, nv, mat, tint=None, **k): return add(grid(sp[key], nu, nv, mat=mat, tint=tint, **k))

        def oval(name, S, c, a, b, off, mirror=False, k=.80, n=0):
            """a plain oval where the maker's badge would sit: chrome rim, dark middle (swap this one function for a real mark)"""
            n = n or (12 if near else 8); t = np.linspace(0, 2 * np.pi, n, endpoint=False); e = lambda q: np.c_[c[0] + a * q * np.cos(t), c[1] + b * q * np.sin(t)]; P_ = []
            N = np.repeat(unit(S.normal(c[0] + a * np.cos(t), c[1] + b * np.sin(t)).mean(0))[None], n, 0); W = lambda p, o: S.ev(p[:, 0], p[:, 1]) + N * o
            r0, r1, r2, r3 = W(e(1.), 0.), W(e(.97), off), W(e(k), off), W(e(k - .04), off * .55); out_ = unit(r1 - r1.mean(0)); j = np.roll(np.arange(n), -1)
            V = np.r_[r0, r1, r2, r3]; Nn = np.r_[out_, unit(N + out_ * .5), unit(N - out_ * .5), -out_]; F = [f for q in range(3) for i in range(n) for f in ((q * n + i, q * n + j[i], (q + 1) * n + j[i]), (q * n + i, (q + 1) * n + j[i], (q + 1) * n + i))]
            F = np.array(F); f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * Nn[F].mean(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]
            uv = lambda q: np.c_[a * q * np.cos(t) + a, b * q * np.sin(t) + b]; P_.append(raw(name + '_Rim', 'chrome', V, F, N=Nn, UV=np.r_[uv(1.), uv(.97), uv(k), uv(k - .04)], mirror=mirror, tint=CHROME, flat=False))
            q = np.r_[r3, [r3.mean(0)]]; F = np.array([[i, j[i], n] for i in range(n)]); f = q[F]
            if (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) @ N[0]).sum() < 0: F = F[:, ::-1]
            P_.append(raw(name + '_Face', 'grille', q, F, N=np.repeat(N[:1], n + 1, 0), UV=np.r_[uv(k - .04), [[a, b]]], mirror=mirror, tint=.05, flat=False)); return P_

        def ovalof(key, name, off):
            q = sp[key]['poly']; c = (q.max(0) + q.min(0)) / 2; a, b = np.ptp(q, axis=0) / 2; return oval(name, sp[key]['S'], c, a, b, off)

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

        def shell():
            # dark sheets behind the openings, so that nothing shows daylight through the nose
            Gd('Firewall', 4, 3, 'trim', DARK, out='dir:1,0,0'); Gd('Radiator', 4, 3, 'trim', DARK, out='dir:1,0,0'); Gd('Nose_Top', 3, 3, 'trim', DARK, out='up'); wall(); P('Air_Dam', mat='trim', tint=CLAD, h=.3, tol=.004, rings=FLAT, emax=.3, gap=0); P('Bumper_Filler', mat='trim', tint=DARK, h=.3, tol=.004, rings=FLAT, emax=.3, gap=0)

        def skin():
            P('Wing', base=fine, wide=.004, blur=.02, holes=[])
            P('Door_F', base=fine, mark=DOOR_L, holes=[], wide=.004); P('Door_R', base=fine, holes=[], wide=.004)
            P('Hood', base=fine, mark=HOOD, wide=.004, blur=.02)
            P('Cab_side', blur=.02, wide=.004); P('Roof', blur=.02, wide=.004); P('Bed_side', holes=[], blur=.02, wide=.004); P('Valance', blur=.02, wide=.004)
            sp['Tailgate']['bump'] = None; P('Tailgate', blur=.02, wide=.004)

        def glass():
            gl = dict(mat='glass', rings=FLAT, h=.28, emax=.32, tol=.003, gap=-.02)
            P('Windscreen', **gl, off=-.0045); P('Glass_Side_F', **gl, off=-.0100, mark=DOOR_L); a = P('Glass_Side_R', **gl, off=-.0100); a['alpha'] = 1.3; a = P('Back_Glass', **gl, off=-.0045); a['alpha'] = 1.3

        def trim():
            fr = dict(mat='gloss', tint=GLOSS, h=.2, tol=.0036, rings=FOLD if near else FLAT, emax=.2)
            P('Applique_F', **fr, mark=DOOR_L); P('Applique_R', **fr)
            rb = dict(mat='trim', tint=RUBBER, h=.2, tol=tolf, rings=FLAT, emax=.14)
            P('Glass_Run_F', **rb, mark=DOOR_L); P('Glass_Run_R', **rb)
            Gd('Belt_F', 14 if near else 9, 2, 'trim', RUBBER, mark=DOOR_L, out='dir:0,1,0'); Gd('Belt_R', 12 if near else 8, 2, 'trim', RUBBER, out='dir:0,1,0')
            Gd('Roof_Ditch', 14 if near else 10, 2, 'trim', RUBBER, out='up'); Gd('Screen_Trim', 8 if near else 6, 2, 'trim', RUBBER, out='up'); Gd('Screen_Trim_T', 10 if near else 6, 2, 'trim', RUBBER, out='up')
            Gd('Back_Seal', 14 if near else 8, 2, 'trim', RUBBER, out=(-1, 0, 1))

        def chrome():
            ch = dict(mat='chrome', tint=CHROME, h=.2, tol=.0024 if near else .003, rings=FOLD if near else FLAT)
            P('Band', **ch); P('Bumper_F', **ch); P('Bumper_R', **ch)
            for q, m_ in ((0, DOOR_L), (1, 0)):
                Gd('Handle_%d' % q, 6 if near else 4, 4 if near else 3, 'chrome', CHROME, mark=m_); Gd('Handle_Base_%d' % q, 5 if near else 3, 3, 'trim', .02, mark=m_, out='dir:0,1,0')

        def face():
            P('Grille_Frame_0', mat='gloss', tint=.03, h=.3, tol=.005, rings=FLAT, emax=.25)
            for k in ('U', 'L'): P('Grille_%s_Back' % k, mat='grille', tint=(.185, .19, .205), h=.15, tol=.003, rings=FLAT, chart='Grille_' + k)

        def lamps():
            P('Lamp_Back', mat='chrome', tint=.42, h=.2, tol=.003, rings=FLAT)
            P('Lamp_Lens', mat='lamp_head', tint=(.62, .66, .70), h=.13, emax=.16, tol=tol, rings=FLAT, gap=0)
            P('Lamp_Edge', mat='chrome', tint=.5, h=.3, tol=.004, rings=FLAT, emax=.25); P('Lamp_Bezel', mat='chrome', tint=CHROME, h=.3, tol=.004, rings=FLAT, emax=.25)
            # the window in the chrome band over each lamp: the big car shows a dark mesh behind it, not the empty engine bay
            add(panel(dict(sp['Band'], poly=np.asarray(sp['Band']['holes'][0], float), holes=[], off=-.02), mat='grille', tint=(.11, .115, .125), h=.3, tol=.004, rings=FLAT, emax=.3, gap=0, name='Lamp_Window'))
            P('Amber', mat='lamp_ind', tint=AMBER, h=.2, tol=.002, rings=FLAT, gap=0)
            P('Fog_Bezel', mat='trim', tint=CLAD, h=.2, tol=.002, rings=FLAT); P('Fog_Lens', mat='lamp_head', tint=(.62, .66, .70), h=.2, tol=.002, rings=FLAT, gap=0)

        def tail():
            P('Tail_Seal', mat='gloss', tint=GLOSS, h=.3, tol=.004, rings=FLAT, emax=.25); P('Tail_Rim', mat='lamp_tail', tint=RED, h=.3, tol=.004, rings=FLAT, emax=.25); P('Tail_Red_0', mat='lamp_tail', tint=REDDARK, h=.3, tol=.004, rings=FLAT, emax=.25)
            P('Tail_Up_Cover', mat='lamp_brake', tint=REDHOT, h=.2, tol=.002, rings=FLAT, gap=0); P('Tail_Lo_Cover', mat='lamp_brake', tint=REDHOT, h=.2, tol=.002, rings=FLAT, gap=0)
            P('Rev_Clear', mat='lamp_rev', tint=(.85, .86, .88), h=.2, tol=.002, rings=FLAT, gap=0)
            add(ovalof('Badge_R_field', 'Badge_Rear', .006)); add(ovalof('Badge_F_field', 'Badge_Front', .006)); plate()

        def side():
            # mirrors: black housing, a glass, an arm and a foot; the door carries them
            Gd('Mirror_Shell', 9 if near else 7, 5 if near else 4, 'trim', CLAD, mark=DOOR_L); P('Mirror_Glass', mat='chrome', tint=.55, h=.2, tol=.003, rings=FLAT, mark=DOOR_L, gap=0)
            Gd('Mirror_Arm', 4, 5 if near else 4, 'trim', CLAD, mark=DOOR_L); P('Mirror_Foot', mat='trim', tint=CLAD, h=.2, tol=.003, rings=FLAT, mark=DOOR_L); P('Mirror_Back', mat='trim', tint=CLAD, h=.2, tol=.004, rings=FLAT, mark=DOOR_L)
            if near:
                for k in sorted(sp):
                    if k.startswith('Wing_Figs_'): P(k, mat='chrome', tint=CHROME, h=.2, tol=.0009, rings=FLAT, off=.003, min_edge=.0015, deg=40)
                for k in ('Wing_Badge_L', 'Wing_Badge_R'): P(k, mat='gloss', tint=GLOSS, h=.2, tol=.002, rings=FLAT)
                for k in sorted(sp):
                    if k.startswith('Decal'): P(k, mat='trim', tint=(.30, .30, .32) if sp[k]['mat'] == 'decalgrey' else (.42, .010, .008) if sp[k]['mat'] == 'decalred' else (.02, .02, .02), h=.2, tol=.0012, rings=FLAT, off=.001, gap=0, min_edge=.002, deg=40)

        def boards():
            Gd('Step_Board', 14 if near else 8, 4, 'trim', .03); Gd('Step_Cap', 4, 4, 'trim', .03); Gd('Step_Cap.2', 4, 4, 'trim', .03)
            for k in ('Step_Bracket', 'Step_Bracket.2', 'Step_Bracket.3'): Gd(k, 4, 3, 'trim', .02, out='dir:0,1,0')

        def bed():
            Gd('Bed_Tub', 10 if near else 7, 10 if near else 7, 'trim', .026, out='in:-3.9,.4,1.1'); Gd('Bed_Front', 6, 5, 'trim', .026, out='in:-3.9,.4,1.1'); Gd('Bed_Front', 6, 5, 'trim', .026, out=(-3.9, .4, 1.1), name='Bed_Front_Out', chart='Bed_Front'); Gd('Gate_Inner', 5, 5, 'trim', .026, out='dir:1,0,0')
            Gd('Rail_Cap', 14 if near else 10, 3, 'trim', CLAD, out='up'); Gd('Gate_Cap', 8, 3, 'trim', CLAD, out='up'); Gd('Bed_Post', 3, 3, 'trim', .03, out='in:-4.5,.2,1.1')

        def under():
            Gd('Frame', 8, 4, 'trim', .03); Gd('Rear_Axle', 6, 7, 'trim', .03); Gd('Exhaust', 8, 5, 'trim', .06); Gd('Spare', 7 if near else 6, 8 if near else 6, 'trim', .02)
            Gd('Bed_Under', 10, 4, 'trim', .02, out='dir:0,0,-1'); Gd('Floor_Pan', 8, 3, 'trim', .02, out='dir:0,0,-1')
            for k in ('Arch_Liner_F', 'Arch_Liner_R'):
                x_ = 0. if k[-1] == 'F' else -3.683; Gd(k, 7 if near else 6, 7 if near else 5, 'trim', .008, out='in:%f,.7,.4' % x_); Gd(k, 7 if near else 6, 7 if near else 5, 'trim', .008, out=(x_, .7, .4), name=k + '_Out', chart=k)

        def cabin():
            c_ = lambda k: (lambda c: (c.max(0) + c.min(0)) / 2)(sp[k]['G'].reshape(-1, 3))
            se = lambda a, b: (a, b) if near else (max(a - 1, 3), max(b - 2, 4))
            for k, a_, b_ in (('Seat_Base', 5, 6), ('Seat_Back', 5, 6), ('Headrest', 4, 5), ('Rear_Base', 5, 6), ('Rear_Back', 5, 6), ('Rear_Headrest', 4, 4)): Gd(k, *se(a_, b_), 'seat', SEAT, out=c_(k))
            Gd('Dash_Top', 6 if near else 5, 5, 'interior', .022, out='up'); Gd('Dash_Front', 5 if near else 3, 4, 'interior', (.10, .10, .10), out='in:-1.6,0,1.2')
            Gd('Headlining', 5 if near else 4, 4 if near else 3, 'interior', LIGHT, out='in:-2,0,1.0'); Gd('Carpet', 5, 3, 'interior', .012, out='up'); Gd('Console', 5, 6, 'interior', .016, out=c_('Console'))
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
        add(grid(sp['Wheel_Barrel'], 0, 0, iu=(0, 3, 6, 9, 12, 14) if lod == 0 else (0, 4, 9, 14), iv=ia, mat='rim', tint=.22, name='Barrel', flip=True, occ=.7))
        add(lathe([(.0001, .0125), (.175, .0125), (.175, -.0145)][::-1], 18 if lod == 0 else 8, 'Disc', 'rim', tint=.30)); add(lathe([(.0985, .0118), (.0945, .029), (.0001, .0305)][::-1], 10 if lod == 0 else 6, 'Hat', 'trim', tint=.06, flip=True))
        add(lathe([(.183, -.018), (.05, -.034)][::-1], 14 if lod == 0 else 8, 'Shield', 'trim', tint=.004, flip=True)); add(grid(sp['Caliper'], 6 if lod == 0 else 4, 5 if lod == 0 else 4, mat='trim', tint=.10, out=(0, -.02, 0)))
        add(lathe([(.033, .073), (.029, .085), (.0001, .0845)][::-1], 14 if lod == 0 else 7, 'Cap', 'rim', tint=.5, smooth=80, flip=True))
        if lod == 0:
            for i, c in enumerate(SPk): add(lathe([(.0105, .084), (.0100, .090), (.0001, .0915)][::-1], 6, 'Lug_%d' % i, 'chrome', c=(.0675 * np.cos(c), 0, .0675 * np.sin(c)), tint=.5, chart='Lug', smooth=30, flip=True))
        for p in out:
            if p['name'] not in ('Tyre', 'Lettering', 'Inner'): p['V'] = p['V'] * kk
        return out

    def far():
        from shapely.ops import unary_union
        out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]
        def lowpoly(k): q = sp[k]; return LOW.inv(q['S'].ev(q['poly'][:, 0], q['poly'][:, 1]))
        PG = lambda k: Polygon(lowpoly(k)).buffer(0); U = lambda b, *ks: unary_union([PG(k).buffer(b) for k in ks]).buffer(-b * .8)
        ends = lambda q: (q[:, 0] < 1.5e-3) | (q[:, 0] > L - 1.5e-3); clamp = lambda q: q.intersection(box(0, 0, L, 3))
        whole = clamp(unary_union([U(.016, 'Wing', 'Door_F', 'Door_R', 'Cab_side', 'Bed_side', 'Valance', 'Band', 'Bumper_F', 'Air_Dam', 'Bumper_R', 'Grille_Frame_0', 'Lamp_Lens', 'Tail_Rim'), box(6.35, .56, L, 1.40), box(0, .46, .95, 1.15)]).buffer(.01).buffer(-.01))
        whole = Polygon(biggest(whole).exterior)
        areas = [('Glass_F', PG('Glass_Side_F'), 'glass', None), ('Glass_R', PG('Glass_Side_R'), 'glass', None), ('Head', PG('Lamp_Lens'), 'lamp_head', (.62, .66, .70)), ('Amber', PG('Amber'), 'lamp_ind', AMBER),
                 ('TailUp', PG('Tail_Up_Cover'), 'lamp_brake', REDHOT), ('Tail', PG('Tail_Rim'), 'lamp_tail', RED), ('Grille', PG('Grille_Frame_0'), 'trim', .05),
                 ('Chrome', unary_union([PG('Band'), PG('Bumper_F'), PG('Bumper_R')]), 'chrome', CHROME), ('Clad', unary_union([PG('Valance'), PG('Air_Dam')]), 'trim', CLAD)]
        shell = add(regions(LOW, whole, areas, ('paint', None), h=.62, blur=.08, tol=.0150, emax=.8, open_=ends))
        # the same sheet seen from inside, above the sills: the pillars and rails of the far side must not let the sky through a window
        up = whole.intersection(unary_union([box(2.1, 1.12, 4.58, 3), box(1.85, 1.40, 4.58, 3)]))
        for q in regions(LOW, up, [('Hole_F', PG('Glass_Side_F').buffer(.008), 'trim', .1), ('Hole_R', PG('Glass_Side_R').buffer(.008), 'trim', .1)], ('trim', .03), h=.62, blur=.08, tol=.0150, emax=.8, open_=ends, name='Pillar_In', off=-.06):
            if q['name'].startswith('Hole'): continue
            q['F'] = q['F'][:, ::-1]; q['N'] = -q['N']; q['name'] = 'Pillar_In'; q['chart'] = 'Skin'; q['mat'] = 'trim'; add(q)
        F_ = dict(rings=FLAT, h=.42, emax=.60, tol=.0055, min_edge=.02, blur=.02, blurall=True, wide=.006); top = dict(F_, tol=.0068, gap=-.014)
        sp['Roof']['bump'] = None; sp['Tailgate']['bump'] = None
        for k in ('Hood', 'Roof'): add(panel(sp[k], mat='paint', **top))
        for k in ('Windscreen', 'Back_Glass'): add(panel(sp[k], mat='glass', **dict(F_, gap=-.012, off=0., tol=.0065)))
        add(panel(sp['Tailgate'], mat='paint', **dict(top, gap=0)))
        def sheet(name, mat, tint, V, quads, centre=False):
            # a loose sheet that shows from both sides (a thin rim, a lid): one normal up, every face drawn twice
            V = np.asarray(V, float); F = [t for q in quads for t in ((q[0], q[1], q[2]), (q[0], q[2], q[3]))]; F = np.array(F + [t[::-1] for t in F])
            return add(dict(raw(name, mat, V, F, N=np.tile([0., 0, 1], (len(V), 1)), tint=tint, flat=False), centre=centre))

        def rails():
            # the top of the bed's sides, from the skin's own edge inward, and the top of the tailgate across
            E = np.array([(-4.8, .822, 1.4), (-4.764, .864, 1.397), (-4.597, .831, 1.393), (-3.834, .894, 1.375), (-3.388, .904, 1.365), (-2.945, .893, 1.361)]); I = E - [0, .10, -.004]; n = len(E)
            sheet('Rail_Cap', 'trim', CLAD, np.r_[E, I], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)])
            # the cowl: the open strip between the foot of the windscreen and the back edge of the hood
            C_ = [(-.34, 0., 1.341), (-.352, .243, 1.341), (-.389, .47, 1.341), (-.453, .678, 1.341), (-.507, .824, 1.342), (-.162, 0., 1.356), (-.21, .258, 1.357), (-.332, .528, 1.357), (-.398, .672, 1.335), (-.434, .818, 1.328)]
            sheet('Cowl', 'trim', CLAD, C_, [(i, i + 1, 6 + i, 5 + i) for i in range(4)], centre=True)
            sheet('Gate_Cap', 'trim', CLAD, [(-4.87, 0., 1.396), (-4.813, .793, 1.392), (-4.795, .777, 1.4), (-4.795, 0., 1.4)], [(0, 1, 2, 3)], centre=True)

        def under():
            # the underside, one dark sheet from side to side, seen from below and from above: the car stands high, and from the road
            # a low camera looks under the sills. Its edge is the lower edge of the skin (points read off the shell: rear bumper, the
            # sill between the wheels, the front valance); it runs straight across the two arches, where the wheel hides it.
            ch = [(-4.865, .811, .543), (-4.791, .92, .543), (-4.179, 1.014, .518), (-3.183, 1.014, .473), (-3.094, .945, .476), (-2.909, .978, .473), (-2.82, .994, .486), (-2.064, .996, .479), (-1.304, .987, .464), (-.548, .971, .44), (-.459, 1.014, .439),
                  (.488, .904, .439), (.421, .802, .297), (.685, .702, .272), (.874, .544, .263), (.937, .377, .26)]; n = len(ch); a, b = np.array([(-4.888, 0., .56), (.97, 0., .259)])
            V = np.r_[[a], ch, np.array(ch) * [1, -1, 1], [b]]; L, R = lambda i: 1 + i, lambda i: 1 + n + i; F = [(0, L(0), R(0)), (2 * n + 1, R(n - 1), L(n - 1))]
            for i in range(n - 1): F += [(L(i), R(i), L(i + 1)), (R(i), R(i + 1), L(i + 1))]
            F = np.array(F + [f[::-1] for f in F]); add(raw('Underside', 'trim', V, F, N=np.tile([0., 0, -1], (len(V), 1)), mirror=False, tint=.006, flat=False))

        Gd = lambda k, nu, nv, mat, tint=None, **kw: add(grid(sp[k], nu, nv, mat=mat, tint=tint, **kw))
        two = lambda q: (q.update(F=np.r_[q['F'], q['F'][:, ::-1]]), q)[1]      # one set of points, drawn from both sides
        Gd('Headlining', 2, 2, 'interior', LIGHT, out='in:-2,0,1.0'); Gd('Dash_Top', 3, 2, 'interior', .022, out='up'); under()
        for q in 'FR': Gd('Door_Mid_' + q, 3, 2, 'interior', .12, out='in:-1.6,0,1.0')
        Gd('Bed_Tub', 4, 4, 'trim', .026, out='in:-3.9,.4,1.1'); bf = two(Gd('Bed_Front', 3, 3, 'trim', .026, out='in:-3.9,.4,1.1')); bf['V'][bf['V'][:, 2] > 1.3, 2] = 1.39; bf['V'][bf['V'][:, 1] > .8, 1] = .90;      # the cab's back wall reaches up to the rear glass and out to the corner posts
        Gd('Gate_Inner', 2, 2, 'trim', .026, out='dir:1,0,0'); rails()
        Gd('Firewall', 3, 2, 'trim', DARK, out='dir:1,0,0'); Gd('Radiator', 3, 2, 'trim', DARK, out='dir:1,0,0')
        add(grid(np.array([[(-.38, .60, .42), (-.38, .60, 1.12)], [(.62, .60, .42), (.62, .60, 1.12)]]), 2, 2, name='Nose_Side', mat='trim', tint=DARK, out='dir:0,1,0', mirror=True))
        for k in ('Arch_Liner_F', 'Arch_Liner_R'):
            x_ = 0. if k[-1] == 'F' else -3.683; two(Gd(k, 4, 4, 'trim', .008, out='in:%f,.7,.4' % x_))
        m_ = Gd('Mirror_Shell', 5, 3, 'trim', CLAD, mark=DOOR_L, out=(lambda c: (c.max(0) + c.min(0)) / 2)(sp['Mirror_Shell']['G'].reshape(-1, 3)))
        # the housing is a cone open at the back: a glass across it, or from behind one looks in
        r_ = m_['V'][m_['V'][:, 0] < m_['V'][:, 0].min() + 1e-3]; r_ = np.unique(np.round(r_, 4), axis=0); r_ = r_[np.argsort(np.arctan2(r_[:, 2] - r_[:, 2].mean(), r_[:, 1] - r_[:, 1].mean()))]; k_ = len(r_)
        F_ = np.array([(i, (i + 1) % k_, k_) for i in range(k_)]); add(raw('Mirror_Glass', 'trim', np.r_[r_, [r_.mean(0)]], np.r_[F_, F_[:, ::-1]], N=np.tile([-1., 0, 0], (k_ + 1, 1)), tint=.05, mark=DOOR_L, flat=False))
        snap([q for q in out if q['name'] in ('Hood', 'Roof', 'Windscreen', 'Back_Glass', 'Tailgate')], shell)
        return out
    return dict(level=level, wheel=wheel, far=far)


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
