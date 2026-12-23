# The C-Max at game size: which recorded parts go into which level, how finely, in which game material and colour.
# See cars/RECIPE.md for the order of work. level(0) near, level(1) street, wheel(0..2), far() the phone level.
# bolt.py is the plain example. What is different here:
# - The panels come from the second maker (record.record_panels), so run() has four arguments. Everything that is no panel lies in the
#   frozen .npz files as points and faces: run() lays the swept and round ones out as grids again (sweep, dome, tube).
# - This kind wears marks on every car: a dent low on the left rear corner is real shape, so the two halves of the rear bumper are two
#   parts with a place of their own on the sheet. Rust, scrapes and the sticker are small raised pieces (mark), because the game gives a
#   car one paint. Their pattern comes from the detailed car's own marks and goes into the shading picture (touch).
# - `parts` and `mesh` need the detailed car's own Python (work/venv: pypardiso, skimage); `check` and `write` run on either.
import sys, os
import numpy as np
from shapely.geometry import LineString, Polygon, Point, box
from shapely.ops import unary_union
from kit import *

DESIGN = os.environ.get('REALCARS_DESIGN', 'C:/Users/User/Claude Work/new-model-dec21/design/portcalamity/cars')
BUILD = 'cmax/frozen/work'
KEEP = ('SMALL', 'R', 'F', 'LE', 'WL', 'U2', 'U4', 'U5', 'dvl', '_pc', '_lA', '_lB', '_lC')
BLEND = 'cmax/frozen/cmax_v07.blend'      # inside the design folder, see realcars.py
BACK, TRACK, RADIUS, TIRE, RIM = 1.3245, 1.54, .328, .225, .2290        # front axle to the middle, between the wheels, tire radius and width, where the tire meets the rim
HALF = np.array([-1., -1., 1.])           # the detailed car's scripts look at it from the other end
# ── what the bake needs to know (realcars.py) ──
TURN = True                                 # so does its .blend: the bake turns it half round
CLEAR = {'clear', 'tailclear', 'glass', 'wsglass', 'bulbglass', 'lensmark', 'frit'}      # see-through
# Objects the bake does not load: wheels, the maker's marks, letters, the plates' numbers, the lamps on the right (the small car shares
# the left ones), the small wear marks (they come from their own pictures, see touch), and the bumper half without the dent.
SKIP = r'(.*_(FL|FR|RL|RR)(_\w+)?|(cap|oval)\w*|w_(?!bumper_r_worn).*|bumper_r_L|(bC|bMAX|bSE|bH)\w*|(platetxt|bolt).*|(hl|tl|tx|tw|tb|mir)\w*_R)$'
LEAN = True                                 # eight million triangles: for the occlusion Blender aims only at the parts that have a small twin (the others still cast their shade)
_L = lambda *n: tuple(k + '_L' for k in n)
_B = lambda k: (k + '_L', k + '_R')         # a part that is one piece across the middle needs both halves: without the right one the bake writes 'nothing here' over the left
TWIN = {'Fascia': _B('bumper_f'), 'Wing_L': _L('fender'), 'Door_Front': _L('door_f'), 'Door_Rear': _L('door_r'), 'Quarter': _L('quarter'), 'Hood': _B('hood'), 'Roof': _B('roof'), 'Spoiler': _B('spoiler'), 'Hatch': _B('hatch'), 'Hatch_Recess': _L('hatch'),
        'Bumper_L': ('w_bumper_r_worn',), 'Bumper_R': ('bumper_r_R',), 'Sill': _L('sill'), 'Lip': _L('lip'), 'Valance': _B('valance'), 'Frame_Tri': _L('dlo'), 'Frame_Front': _L('dlo'), 'Frame_Rear': _L('dlo'), 'Frame_Quarter': _L('dlo'),
        'Grille_Rim': _L('mg_rim'), 'Upper_Rim': _L('ug_rim'), 'Upper_Bar': _L('ug_bar0'), 'Upper_Blade1': _L('ug_bar1'), 'Upper_Blade2': _L('ug_bar2'), 'Fog_Recess': _L('fog_0trim', 'fog_mesh', 'fog_1void'), **{f'Bar_{i}': _L(f'mg_bar{i}') for i in range(6)}, **{f'Slat_{i}': _L(f'lg_bl{i}') for i in range(3)},
        'Headlamp_Rim': _L('hl_0rubber', 'hl_1satin'), 'Headlamp': _L('hl_1satin'), 'HL_Ring': _L('hl_8silver', 'hl_1satin'), 'HL_Dish': _L('hl_1satin', 'hl_lip'), 'HL_Bowl_Rim': _L('hl_lip', 'hl_1satin'), 'HL_Bowl': _L('hl_bowl'), 'HL_Bulb': _L('hl_base', 'hl_cap'), 'HL_Cup': _L('hl_2reflector'), 'HL_Cup_In': _L('hl_2reflector', 'hl_b2'),
        'HL_Pocket': _L('hl_1satin', 'hl_2reflector'), 'HL_Angle': _L('hl_6gloss'), 'HL_Amber': _L('hl_3lampred', 'hl_1satin'), 'HL_Amber_Ribs': _L('hl_7ambchrome', 'hl_4lampamber'), 'HL_Amber_Tip': _L('hl_4lampamber', 'hl_7ambchrome'), 'HL_Strip': _L('hl_2reflector', 'hl_1satin'),
        **{f'Tail_{a}{q}': _L(*(f'{k % b}' for k in ks)) for a, b in (('Out', 'ro'), ('In', 'ri')) for q, ks in (('', ('tx_%s_0tailred',)), ('_Clear', ('tw_%s_1optic', 'tl_%s_2silver')), ('_Bulb', ('tl_%s_3reflector', 'tw_%s_1optic')), ('_Reflex', ('tl_%s_1tailrefl',)), ('_Brake', ('tl_%s_1tailrefl', 'tl_%s_0tailband')))},
        'CHMSL': _L('chmsl'), 'Handle_Cup_F': _L('door_f'), 'Handle_Cup_R': _L('door_r'), 'Handle_Bar_F': _L('handle0'), 'Handle_Bar_R': _L('handle1'), 'Mirror_Cap': _L('mir0', 'mir2'), 'Mirror_Body': _L('mir1'), 'Mirror_Bezel': _L('mir1'), 'Mirror_Turn': _L('mir2', 'mir3'), 'Mirror_Foot': _L('mir1'), 'Aerial_Base': _L('aerbase'), 'Aerial': _L('aerial'),
        'RWiper_Arm': _L('rwip'), 'RWiper_Rubber': _L('rwipb'), 'RWiper_Cap': _L('rwippiv'), 'Cowl_Seal': _L('cowlseal'), 'Cowl': _L('cowl', 'jet'), 'Spoiler_Edge': _L('spoiler'), 'Spoiler_Under': _L('spunder'), 'Arch_F': _L('arF'), 'Arch_R': _L('arR'),
        **{f'{a}_{q}': _L(*(f'{b}{k}' for k in ks)) for a, b in (('Seat', 'sf'), ('Rear', 'sr'), ('Middle', 'sm')) for q, ks in (('Cushion', ('cu_0', 'cu_1')), ('Back', ('bk_0', 'bk_1')), ('Head', ('hr',)))},
        'Dash': _L('dash', 'dashtrim', 'stack', 'stackb', 'screen', 'screenf', 'vent1', 'vent-1', 'ventf1', 'ventf-1', 'ventd1', 'ventd-1', 'ventdf1', 'ventdf-1', *(f'slat{s}{i}' for s in ('1', '-1') for i in range(5))), 'Trim_F': _L('card', 'arm1.05', 'pull1.05', 'lever1.05'), 'Trim_R': _L('card', 'arm1.95', 'pull1.95', 'lever1.95'),
        'Wheel_Rim': _L('swheel'), 'Wheel_Pad': _L('swpad', 'swpadline'), **{f'Wheel_Spoke{i}': _L(f'swsp{i}') for i in range(4)}, 'Console': _L('console', 'shifter'), 'Room_Mirror': _L('inmir', 'inmirs'), 'Binnacle': _L('binnacle')}
# Soft and coarse parts lie further from the detailed car's than the skin does: how far out the bake starts and how deep it looks, in m.
REACH = [(('Seat_', 'Rear_', 'Middle_', 'Console', 'Room_Mirror', 'Trim_', 'Binnacle', 'Wheel_Pad', 'Spoiler_Under', 'Arch_'), .040, .100)]
MARKS = tuple(f'Rust_{k}{e}' for k in ('LR', 'LF', 'RF', 'LL', 'RL', 'LS', 'RH') for e in ('', '_Rim')) + ('Scrape_Bar', 'Scrape_Glue', 'Scrape_Strip', 'Scrape_A', 'Scrape_B', 'Scrape_Dent', 'Chip_Rear', 'Chip_Front', 'Sticker', 'Sticker_Green')
# Not baked at all: one flat shade (nothing on the detailed car that a small sheet could follow, or a picture of its own).
PLAIN = {'Headlining': .62, 'Frame_Inner': .62, 'Carpet': .35, 'Parcel': .4, 'Floor': .5, 'Floor_Wall': .5, 'Shell': .3, 'Tunnel_mg': .6, 'Tunnel_ug': .6, 'Tunnel_lg': .6, 'Hood_Back': .3, 'Roof_Back': .3, 'Frame_Back': .3, 'Seat_Belt': .55, 'Frit_Screen': .9, 'Frit_Rear': .9, 'Mirror_Glass': 1., 'Fuel_Seam': 1., 'Grille_Ribs': .5,
         **{k: 1. for k in ('Name_CMAX', 'Name_HYBRID_L', 'Name_HYBRID_R', 'Name_HYBRID_S', 'Name_SE', 'Plate_Rear', 'Plate_Rear_Edge', 'Plate_Rear_No', 'Plate_Front', 'Plate_Front_Edge', 'Plate_Front_No', 'Badge_Rear_Rim', 'Badge_Rear_Face', 'Badge_Front_Rim', 'Badge_Front_Face') + MARKS}}
# The detailed lamps are closed boxes with a lens: the occlusion picture is black in there. Their shade is set by hand (touch).
LAMPS = {'Headlamp_Rim': .8, 'Headlamp': .84, 'HL_Ring': 1., 'HL_Dish': .96, 'HL_Bowl': .94, 'HL_Bowl_Rim': 1., 'HL_Cup': .95, 'HL_Cup_In': .9, 'HL_Pocket': .80, 'HL_Angle': .8, 'HL_Amber': .9, 'HL_Amber_Ribs': .94, 'HL_Amber_Tip': .9, 'HL_Strip': .92, 'Tail_Out_Clear': .92, 'Tail_In_Clear': .92, 'Tail_Out_Bulb': .84, 'Tail_In_Bulb': .84}
DRIVER = (.37, .56, .05)                    # the driver's hips in the game's frame: across, up, forward from the middle of the wheels
LIFT = np.array([0, 0, 10 / 1024])          # the detailed car's wheels are 1 cm smaller than the game's: after the bake the whole body goes up by as much, and the wheels fill the arches as on the real one


class Lift(dict):
    def __contains__(self, k): return True

    def __getitem__(self, k): return self.get(k, 0.) + LIFT


SHIFT = Lift()
# The detailed skin follows photographs and is a little wavy: 1 to 4 degrees, which on dark paint in the game's street looks like a crumpled
# car. calm() works out how the normals turn when the waves are taken out and the pressed lines stay; finish() turns the paint's and the
# windows' points by it after the bake, and bumps() takes the same small waves out of the bump picture.
CALM = dict(skin=('Fascia', 'Wing_L', 'Door_', 'Quarter', 'Hatch', 'Bumper_', 'Frame_', 'Glass_', 'Skin', 'Dent'), hood=('Hood',), roof=('Roof',), spoiler=('Spoiler',)); NOTCALM = ('Hatch_Recess', 'Hatch_Glass', 'Frame_Back', 'Frame_Inner', 'Hood_Back', 'Roof_Back', 'Spoiler_')
WAVES = os.path.join(DESIGN, 'cmax/work/calm.npz')
# Parts (names begin with) that stay free of snow: the lamps and the grilles. Without it a snowed-in car has no face.
SNOWFREE = ('Headlamp', 'HL_', 'Tail', 'CHMSL', 'Slat', 'Bar', 'Grille', 'Upper', 'Lower', 'Fog', 'Badge')
SMOOTH = ('Slat',)
FLATTER = ('Tail_', 'Fog_Recess')           # their bumps lean 5 degrees at most
BLOT = .3                                   # the doors' long crease is darker than that in places, and is no blot


# ── what the detailed car hands over ──

def run(M, spec, panel, main):
    """the panels, then the rest: sweeps laid out as rows of points again, round things measured by rays from a middle point"""
    import json, glyph
    from numba import njit
    from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
    from shapely import affinity
    main(); R = M.R; N = {}
    for f in 'abcdefg': N.update(np.load(f'parts_{f}.npz'))

    def put(name, G, mat, mirror, closeu=False, closev=True): spec[name] = dict(kind='grid', name=name, mat=mat, G=np.asarray(G, float), mirror=bool(mirror), closeu=closeu, closev=closev, flip=False, group='body')

    def sweep(name, m, closeu=False, closev=True): V = N[name + '|V'] * HALF; put(name, V[:len(V) // m * m].reshape(-1, m, 3), str(N[name + '|mat']), N[name + '|mir'], closeu, closev)

    @njit(fastmath=True)
    def hits(A, e1, e2, O, D):
        """how far each ray goes to the last face it meets, 0 for none"""
        out = np.zeros(len(O))
        for i in range(len(O)):
            ox, oy, oz = O[i]; dx, dy, dz = D[i]
            for j in range(len(A)):
                ax, ay, az = e1[j]; bx, by, bz = e2[j]; px, py, pz = dy * bz - dz * by, dz * bx - dx * bz, dx * by - dy * bx; d = ax * px + ay * py + az * pz
                if abs(d) < 1e-14: continue
                sx, sy, sz = ox - A[j, 0], oy - A[j, 1], oz - A[j, 2]; u = (sx * px + sy * py + sz * pz) / d
                if u < -1e-6 or u > 1 + 1e-6: continue
                qx, qy, qz = sy * az - sz * ay, sz * ax - sx * az, sx * ay - sy * ax; v = (dx * qx + dy * qy + dz * qz) / d
                if v < -1e-6 or u + v > 1 + 1e-6: continue
                t = (bx * qx + by * qy + bz * qz) / d
                if t > out[i]: out[i] = t
        return out

    def rays(names, O, D): V = [N[k + '|V'] * HALF for k in names]; T = np.concatenate([v[N[k + '|F']] for v, k in zip(V, names)]); return O + D * hits(T[:, 0].copy(), T[:, 1] - T[:, 0], T[:, 2] - T[:, 0], O.reshape(-1, 3).copy(), D.reshape(-1, 3).copy()).reshape(O.shape[:-1])[..., None]

    def dome(name, names, c, pole, side, nu, nv, turn=2 * np.pi, lo=0., mat='trim', mirror=True):
        """half a round thing seen from a point inside: rows from its rim (angle lo) to the pole, columns round it, the first at `side`"""
        c, p, s = (np.array(x, float) for x in (c, pole, side)); p /= np.linalg.norm(p); s -= p * (s @ p); s /= np.linalg.norm(s); q = np.cross(p, s); a, t = np.meshgrid(np.linspace(lo, np.pi / 2 - 1e-3, nu), np.linspace(0, turn, nv, endpoint=turn < 6), indexing='ij')
        D = np.cos(a)[..., None] * (np.cos(t)[..., None] * s + np.sin(t)[..., None] * q) + np.sin(a)[..., None] * p; put(name, rays(names, np.broadcast_to(c, D.shape), D), mat, mirror, closev=turn > 6)

    def tube(name, names, a, b, up, nu, nv, mat='seat', mirror=True, ends=.012):
        """something long, cut across at nu places from a to b; each cut is measured by nv rays from the line between them. up: where the first ray goes"""
        a, b, up = (np.array(x, float) for x in (a, b, up)); d = b - a; L = np.linalg.norm(d); d /= L; up -= d * (up @ d); up /= np.linalg.norm(up); w = np.cross(d, up); s = L * (.5 - .5 * np.cos(np.linspace(0, np.pi, nu))); t = np.linspace(0, 2 * np.pi, nv, endpoint=False)
        O = np.repeat((a + d * s[:, None])[:, None], nv, 1); D = np.repeat((np.cos(t)[:, None] * up + np.sin(t)[:, None] * w)[None], nu, 0); G = rays(names, O, D); e = lambda i, k: G[i].mean(0) + (G[i] - G[i].mean(0)) * k
        put(name, np.concatenate([e(0, 0.)[None], e(0, .6)[None], G, e(-1, .6)[None], e(-1, 0.)[None]]), mat, mirror)
    for k, m in dict(mg_rim=11, mg_bar0=8, mg_bar1=8, mg_bar2=8, mg_bar3=8, mg_bar4=8, mg_bar5=8, ug_rim=11, ug_bar0=14, ug_bar1=4, ug_bar2=4, lg_bl0=4, lg_bl1=4, lg_bl2=4, handle0=22, handle1=22, cowlseal=4, cowl=4, ditch=5, aerial=8, rwip=12, rwipb=4, chmsl=16, dash=40, headliner=14, swheel=14, binnacle=60, swsp0=14, swsp1=14, swsp2=14, swsp3=14, belt=4, beltr=4, jet=32, aerbase=48, rwippiv=56, inmir=56, console=56).items(): sweep(k, m, closev=k not in ('dash', 'headliner', 'binnacle', 'mg_rim', 'ug_rim'), closeu=k == 'swheel')
    dome('mirror', ('mir0', 'mir1', 'mir2', 'mir3'), (-.786, .932, 1.0600), (1, 0, 0), (0, 1, .010), 28, 64, mat='paint')
    for k, c, h, y in (('sf', (-1.16, .37, .57), (-1.505, .37, .90), .24), ('sr', (-2.08, .40, .59), (-2.445, .40, .90), .22), ('sm', (-2.10, 0., .59), (-2.465, 0., .90), .155)):
        m = k != 'sm'; tube(k + '_cushion', (k + 'cu_0', k + 'cu_1'), np.add(c, (0, -y, 0)), np.add(c, (0, y, 0)), (0, 0, 1), 26, 44, mirror=m); tube(k + '_back', (k + 'bk_0', k + 'bk_1'), np.add(h, (0, -y, 0)), np.add(h, (0, y, 0)), (0, 0, 1), 26, 44, mirror=m)
        q = N[k + 'hr|V'] * HALF; q = (q.min(0) + q.max(0)) / 2; tube(k + '_head', (k + 'hr',), q - [0, .125, 0], q + [0, .125, 0], (0, 0, 1), 20, 32, mirror=m)
    # lamp shapes, traced on two photos: their outlines on the car's own skin
    L = {}; reg = {k: Polygon(v) for k, v in json.load(open('regions.json')).items()}; proj = M.proj; ZH = lambda uv: (proj('w11', R.P(uv)) - [330, 360]) * 3.; ZT = lambda uv: (proj('w12', R.P(uv)) - [1040, 330]) * 3.409

    def onto(fun, areas, grow=.02):
        b = unary_union([reg[k] for k in areas]).buffer(grow).bounds; g = np.stack(np.meshgrid(np.linspace(b[0], b[2], 220), np.linspace(b[1], b[3], 220)), -1).reshape(-1, 2); p = fun(g); f, n = LinearNDInterpolator(p, g), NearestNDInterpolator(p, g)
        def back(P, step=8.):
            q = np.array(Polygon(P).exterior.segmentize(step).coords)[:-1] if not hasattr(P, 'exterior') else np.array(P.exterior.segmentize(step).coords)[:-1]; r = f(q); k = np.isnan(r[:, 0]); r[k] = n(q[k]); return r
        return back
    import plamps as PL
    E = PL.spl([(610, 500), (632, 440), (695, 385), (800, 342), (890, 328), (955, 345), (982, 400), (985, 470), (966, 540), (915, 592), (830, 610), (720, 618), (650, 598), (618, 555)])
    Pk = PL.rp([(362, 604), (455, 518), (575, 456), (700, 420), (700, 640), (425, 668)], 9).difference(E.buffer(5)); Pk = M_big(Pk).buffer(-3).buffer(3); Cv = LineString([(640, 440), (508, 580), (545, 660)]); cup = affinity.rotate(affinity.scale(Point(700, 525).buffer(1, 40), 33, 60), -8)
    top = lambda x: 347 - (x - 975) * .21; far_ = 2000.; right = box(900, 0, far_, far_).difference(E.buffer(2)); under = Polygon([(900, top(900) + 3), (far_, top(far_) + 3), (far_, far_), (900, far_)]); round_ = Point(870, 470); strip = Polygon([(1262 + .55 * 285, 0), (far_, 0), (far_, far_), (1262 + .55 * 285 - .55 * far_, far_)])
    h = onto(ZH, ['lamp_f']); lens = Polygon(ZH(np.array(reg['lamp_f'].buffer(-.0150).exterior.coords))).buffer(0); shapes = dict(frame=E, shell=E.buffer(-16), pocket=Pk.buffer(-4), chevron=Cv.buffer(9, cap_style=2, join_style=2).intersection(Pk.buffer(-4)), cup=cup,
             reflex=right.intersection(under).intersection(round_.buffer(214, 60)), ribs=right.intersection(under).difference(round_.buffer(222, 60)).difference(strip), tip=right.intersection(under).difference(round_.buffer(222, 60)).intersection(strip), band=Polygon([(1000, top(1000) - 3), (far_, top(far_) - 3), (far_, 0), (1000, 0)]))
    for k, P in shapes.items(): L['h_' + k] = h(M_big(P.intersection(lens) if k not in ('frame', 'shell', 'cup') else P))
    t = onto(ZT, ['lamp_ro', 'lamp_ri'])
    for k, P in dict(Wo=PL.rp([(222, 263), (380, 196), (545, 146), (640, 118), (884, 110), (914, 262)], 4), Bo=PL.rp([(548, 252), (556, 180), (585, 145), (640, 130), (858, 124), (884, 252)], 12), Wi=PL.rp([(872, 116), (990, 122), (1332, 184), (1300, 268), (884, 264)], 4), Bi=PL.rp([(1028, 138), (1322, 194), (1290, 257), (1046, 253)], 7),
                     RL=Polygon([(212, 276), (592, 272), (512, 412), (330, 392)]), BL=Polygon([(600, 274), (884, 276), (896, 448), (520, 436), (516, 415)]), RR=Polygon([(898, 276), (1052, 276), (1046, 456), (902, 456)]), BR=Polygon([(1060, 276), (1278, 280), (1196, 446), (1056, 458)])).items(): L['t_' + k] = t(P)
    # the bowl of the headlamp: middle, axis, two directions across (points of the detailed one: its outer ring comes first)
    V = N['hl_bowl|V'].reshape(200, 1500, 3) * HALF; L['bowl'] = V[np.r_[0:200:20, 199]][:, ::15]
    # words, in plain letters, a capital one high, and where the detailed car carries its own
    say = lambda s, **k: [(np.array(g.exterior.coords)[:-1], [np.array(i.coords)[:-1] for i in g.interiors]) for g in (lambda P: P.geoms if hasattr(P, 'geoms') else [P])(glyph.text(s, **k))]
    words = {k: say(s, **a) for k, s, a in (('name', 'C-MAX', dict(sp=.16, sx=1.25, wght=600)), ('hybrid', 'HYBRID', dict(sp=.14, sx=1.20, wght=600)), ('se', 'SE', dict(sp=.14, sx=1.20, wght=600)), ('plate', 'CMAX 15', dict(sp=.10, wght=500)), ('sticker', 'QUILLBROOK', dict(sp=.10, wght=700)), ('auto', 'AUTO', dict(sp=.10, wght=600)))}
    marks = np.load('worn.npz'); W = {}
    for k in {f.split('|')[0] for f in marks.files}:
        if k + '|C' in marks.files: W[k] = (marks[k + '|V'] * HALF, marks[k + '|C'])
    # how deep the black pieces beside the lower grille lie under the skin, and where the inside of the doors is
    S = spec['fender']['S']; b = reg['fog'].bounds; us, vs = np.linspace(b[0], b[2], 64), np.linspace(b[1], b[3], 48); q = np.stack(np.meshgrid(us, vs, indexing='ij'), -1).reshape(-1, 2); n = S.normal(*q.T); k = ['fog_0trim', 'fog_1void', 'fog_mesh']; P0 = S.ev(*q.T) - n * .10
    t = ((rays(k, P0, n) - P0) * n).sum(1); ok = t > 0; d = np.full(len(q), np.nan); d[ok] = .10 - t[ok]; d[~ok] = NearestNDInterpolator(q[ok], d[ok])(q[~ok]); fog = (us, vs, d.reshape(64, 48))
    q = np.stack(np.meshgrid(np.linspace(-.51, -2.41, 80), np.linspace(.335, 1.095, 30), indexing='ij'), -1); O = np.stack([q[..., 0], np.full(q.shape[:2], 1.2), q[..., 1]], -1); G = rays(['card'], O, np.broadcast_to([0., -1, 0], O.shape)); y = G[..., 1]; ok = y < 1.19; j = np.stack(np.nonzero(ok), 1); y[~ok] = NearestNDInterpolator(j, y[ok])(np.stack(np.nonzero(~ok), 1)); put('card', G, 'plastic', True, closev=False)
    M.SMALL = dict(lamp=L, fog=fog, words=words, regions={k: np.array(v.exterior.coords) for k, v in reg.items()}, marks=W, outlines=json.load(open('marks.json')), fin=N['fin_0gloss|V'] * HALF)


def M_big(P): return max(P.geoms, key=lambda q: q.area) if hasattr(P, 'geoms') else P


class Skin:
    """the ring surface as the small car uses it: without the pressed-in plate recess and door cups (they are parts of their own
    here), and with the dent where it is asked for (it lies on the left only)"""
    def __new__(cls, S, dent=False): import copy; q = copy.copy(S); q.F = copy.copy(S.F); q.F.add = False; q.F.dent = dent; return q


class Plane:
    """a flat place for a badge, a plate, a word: its middle, across, up; outward is across x up"""
    sign = 1.

    def __init__(self, c, e1, n): self.c = np.array(c, float); self.n = unit(np.array(n, float)); self.e = unit(np.array(e1, float)); self.f = np.cross(self.n, self.e)
    def ev(self, u, v): return self.c + np.multiply.outer(u, self.e) + np.multiply.outer(v, self.f)
    def normal(self, u, v): return np.broadcast_to(self.n, (*np.shape(u), 3)).copy()
    def jac(self, u, v): return np.broadcast_to(self.e, (*np.shape(u), 3)).copy(), np.broadcast_to(self.f, (*np.shape(u), 3)).copy()


def facing(V, F, N):
    """the triangles, each turned to the side its points' normals look to"""
    F = np.array(F); f = V[F]; bad = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * N[F].sum(1)).sum(1) < 0; F[bad] = F[bad][:, ::-1]; return F


def cut(rings):
    """points and triangles of a flat shape: rings = [outline, hole, hole ...]"""
    P = np.concatenate(rings); E = []; k = 0
    for r in rings: E += [(k + i, k + (i + 1) % len(r)) for i in range(len(r))]; k += len(r)
    T = cdt(P, E); import shapely; g = Polygon(rings[0], rings[1:]); c = P[T].mean(1); return P, T[shapely.contains_xy(g, c[:, 0], c[:, 1])]


# Colours are linear albedo. Paint takes its colour from the game.
CLAD, GLOSS, DULL, DARK, CHROME, RUBBER = .024, .010, .012, .004, .80, .012
LIP, LIPTOP = .105, .22         # the worn grey lip under the rear bumper, and its palest worn spots (touch)
SILVER = (.66, .67, .68); INK = (.012, .025, .12); LIGHT = (.30, .275, .25); SEAT = (.050, .050, .052); ALLOY = (.52, .525, .53)
ORANGE = (.74, .265, .085); AMBER = (.92, .47, .17); RED = (.46, .017, .011); REDHOT = (.66, .030, .019); REDDARK = (.36, .013, .010); WHITE = (.78, .79, .80)


def lay(P, d, base, lift, reach=.12):
    """points brought along d (one direction, or one for each) onto the small car's own faces, then lifted off them: where they land and the face's normal there"""
    T = np.concatenate([p['V'][p['F']] for p in base]); NN = np.concatenate([p['N'][p['F']] for p in base]); A, e1, e2 = T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; V, N = [], []
    for q, w in zip(P, np.broadcast_to(d, P.shape)):
        h = np.cross(w, e2); a = (e1 * h).sum(1); a = np.where(np.abs(a) < 1e-14, 1e-14, a); s = q - A; u = (s * h).sum(1) / a; k = np.cross(s, e1); v = (w * k).sum(1) / a; t = (e2 * k).sum(1) / a; ok = np.nonzero((u > -1e-3) & (v > -1e-3) & (u + v < 1.001) & (np.abs(t) < reach))[0]
        if not len(ok): ok = np.array([np.abs(np.linalg.norm(T.mean(1) - q, axis=1)).argmin()]); t[ok] = 0
        i = ok[np.abs(t[ok]).argmin()]; b = np.clip([1 - u[i] - v[i], u[i], v[i]], 0, 1); n = unit(b @ NN[i]); V.append(q + w * t[i] + n * lift); N.append(n)
    return np.array(V), np.array(N)


def right(p):
    """a part that stands on the car's right side only"""
    return dict(mirrored(p), side=0, mirror=False, centre=False)


def calm(S, box, step=.012, along=.09, up=.05, keep=5., times=2):
    """points on the surface S, and what to add to the normal there. A mean over neighbors, in which one counts less the further off it lies and the more it leans another way (keep, degrees): so a pressed line stays a line"""
    from numba import njit

    @njit(fastmath=True)
    def mean(N, a, b, ka, kb, c):
        O = np.zeros_like(N); h, w, _k = N.shape
        for i in range(h):
            for j in range(w):
                x = y = z = 0.
                for k in range(max(i - a, 0), min(i + a + 1, h)):
                    for l in range(max(j - b, 0), min(j + b + 1, w)): g = np.exp(-.5 * ((k - i) * ka) ** 2 - .5 * ((l - j) * kb) ** 2 - c * ((N[i, j, 0] - N[k, l, 0]) ** 2 + (N[i, j, 1] - N[k, l, 1]) ** 2 + (N[i, j, 2] - N[k, l, 2]) ** 2)); x += g * N[k, l, 0]; y += g * N[k, l, 1]; z += g * N[k, l, 2]
                r = 1 / max(np.sqrt(x * x + y * y + z * z), 1e-12); O[i, j, 0] = x * r; O[i, j, 1] = y * r; O[i, j, 2] = z * r
        return O
    G = np.stack(np.meshgrid(np.arange(box[0], box[2] + step, step), np.arange(box[1], box[3] + step, step), indexing='ij'), -1); q = G.reshape(-1, 2); N0 = np.nan_to_num(evaluator(dict(S=S, off=0.), None, .004)[1](q).reshape(*G.shape[:2], 3)); N = N0
    for _ in range(times): N = mean(N, int(2.2 * along / step), int(2.2 * up / step), step / along, step / up, 1 / (2 * np.radians(keep) ** 2))
    P = S.ev(*q.T); ok = np.isfinite(P).all(1) & (P[:, 1] > -.03); return P[ok].astype('f4'), (N - N0).reshape(-1, 3)[ok].astype('f4')


def recipe(sp, g):
    SM = g['SMALL']; RS = Skin(sp['fender']['S']); RD = Skin(sp['fender']['S'], dent=True); L = g['U5']; U2 = g['U2']; LE = g['LE']; pc = g['_pc']; LA, REG = SM['lamp'], SM['regions']
    for k in sp:
        if sp[k]['kind'] == 'panel' and hasattr(sp[k]['S'].F, 'dent'): sp[k]['S'] = RS
    grid_u = np.linspace(U2 - .3, 4.7, 400)

    def ux(x, v): return np.interp(x, -RS.ev(grid_u, np.full(400, float(v)))[:, 0], grid_u) if np.ndim(v) == 0 else np.array([ux(a, b) for a, b in zip(x, v)])       # where along the skin a point x meters behind the front axle lies
    PG = lambda k: Polygon(sp[k]['poly']).buffer(0); ring_ = lambda q: np.array(biggest(q).exterior.coords)[:-1]; circle = lambda c, a, b, n, t0=0.: np.c_[c[0] + a * np.cos(np.linspace(0, 2 * np.pi, n, endpoint=False) + t0), c[1] + b * np.sin(np.linspace(0, 2 * np.pi, n, endpoint=False) + t0)]

    def on(poly, S=RS, name='x', open_=None, mirror=True, off=0., holes=(), bump=None): return dict(name=name, mat='trim', S=S, poly=ring_(poly) if hasattr(poly, 'exterior') or hasattr(poly, 'geoms') else np.asarray(poly, float), holes=list(holes), off=off, gap=0., mirror=mirror, open_=open_, bump=bump)
    mid0, midL = (lambda q: np.abs(q[:, 0]) < 1.5e-3), (lambda q: np.abs(q[:, 0] - L) < 1.5e-3)

    def word(name, key, S, c, high, way, off, tint, mat, near, mirror=False, wide=1., first=None):
        """a word in plain letters that follows the surface: c = its middle, high = a capital, way = +1 or -1, where the surface's u runs as one reads; first: the color of the first letter"""
        gl = SM['words'][key]; x0, x1 = min(o[:, 0].min() for o, _h in gl), max(o[:, 0].max() for o, _h in gl); c = np.array(c, float); a, b = S.jac(c[:1], c[1:]); M = np.array([np.linalg.norm(a), np.linalg.norm(b)]); V, F, N, C, n0 = [], [], [], [], 0
        for o, hs in gl:
            q = Polygon(o, hs).simplify((.018 if high > .03 else .036) if near else .05); q = biggest(q); P, T = cut([np.array(q.exterior.coords)[:-1]] + [np.array(i.coords)[:-1] for i in q.interiors]); uv = c + np.c_[way * wide * (P[:, 0] - (x0 + x1) / 2), P[:, 1] - .5] * high / M; n = S.normal(uv[:, 0], uv[:, 1]); V.append(S.ev(uv[:, 0], uv[:, 1]) + n * off); N.append(n); F.append(T + n0); C += [first if first and o[:, 0].min() == x0 else tint] * len(P); n0 += len(P)
        V, N, F = np.concatenate(V), np.concatenate(N), np.concatenate(F); return raw(name, mat, V, facing(V, F, N), N=N, UV=np.c_[V @ unit(a[0]), V @ unit(b[0])], mirror=mirror, tint=np.array(C, float), flat=False)

    def oval(name, S, a, b, off, near, k=.80, n=0):
        """a plain oval where the maker's badge would sit: chrome rim, dark middle (swap this one function for a real mark)"""
        n = n or (14 if near else 10); e = lambda q: circle((0, 0), a * q, b * q, n); N = np.repeat(S.n[None], n, 0); W = lambda p, o: S.ev(p[:, 0], p[:, 1]) + N * o; r0, r1, r2, r3 = W(e(1.), -.004), W(e(.97), off), W(e(k), off), W(e(k - .04), off * .55); out = unit(r1 - r1.mean(0)); j = np.roll(np.arange(n), -1)
        V = np.r_[r0, r1, r2, r3]; Nn = np.r_[out, unit(N + out * .5), unit(N - out * .5), -out]; F = facing(V, [f for q in range(3) for i in range(n) for f in ((q * n + i, q * n + j[i], (q + 1) * n + j[i]), (q * n + i, (q + 1) * n + j[i], (q + 1) * n + i))], Nn); uv = lambda q: e(q) + [a, b]
        V2 = np.r_[r3, [r3.mean(0)]]; N2 = np.repeat(N[:1], n + 1, 0)
        return [raw(name + '_Rim', 'chrome', V, F, N=Nn, UV=np.r_[uv(1.), uv(.97), uv(k), uv(k - .04)], mirror=False, tint=CHROME, flat=False), raw(name + '_Face', 'grille', V2, facing(V2, [(i, j[i], n) for i in range(n)], N2), N=N2, UV=np.r_[uv(k - .04), [[a, b]]], mirror=False, tint=.045, flat=False)]
    PLATE_R = Plane((-3.4327, 0, .8230), (0, -1, 0), (-.9677, 0, .2521)); PLATE_F = Plane((.9425, 0, .475), (0, 1, 0), (1, 0, .06)); OVAL_R = Plane((-3.4443, 0, .9293), (0, -1, 0), (-.93, 0, .36)); OVAL_F = Plane((.8301, 0, .7705), (0, 1, 0), (.909, 0, .416))

    def slab(name, S, w, h, off, tint, near, r=.010, mat='trim', deep=.004):
        """a thin plate: its face, and near by its edge as well"""
        c = np.array([(w / 2 - r * (1 - np.cos(a)), h / 2 - r * (1 - np.sin(a))) for a in np.radians((0, 90))]) if near else np.array([(w / 2, h / 2)]); q = np.concatenate([c, (c * [-1, 1])[::-1], c * [-1, -1], (c * [1, -1])[::-1]]); n = len(q); V = S.ev(q[:, 0], q[:, 1]) + S.n * off; N = np.repeat(S.n[None], n, 0); P = [raw(name, mat, V, facing(V, [(0, i, i + 1) for i in range(1, n - 1)], N), N=N, UV=q - q.min(0), mirror=False, tint=tint, flat=False)]
        if near: j = np.roll(np.arange(n), -1); o = unit(V - V.mean(0)); W = np.r_[V, V - S.n * deep]; o = np.r_[o, o]; P.append(raw(name + '_Edge', mat, W, facing(W, [f for i in range(n) for f in ((i, j[i], n + j[i]), (i, n + j[i], n + i))], o), N=o, mirror=False, tint=np.asarray(tint) * .8, flat=False))
        return P

    def plate(name, S, high, wide, near):
        """the license plate, with its letters cut out of its face: letters lying on a face of four corners sank into it wherever a crash bent the two"""
        c = np.array([(.1525 - .01 * (1 - np.cos(a)), .076 - .01 * (1 - np.sin(a))) for a in np.radians((0, 90))]) if near else np.array([(.1525, .076)]); q = np.concatenate([c, (c * [-1, 1])[::-1], c * [-1, -1], (c * [1, -1])[::-1]])
        gl = SM['words']['plate']; x0, x1 = min(o[:, 0].min() for o, _h in gl), max(o[:, 0].max() for o, _h in gl); G = [biggest(Polygon((np.asarray(o) - [(x0 + x1) / 2, .5]) * [wide * high, high] + [0, .004], [(np.asarray(h) - [(x0 + x1) / 2, .5]) * [wide * high, high] + [0, .004] for h in hs]).simplify(high * (.034 if near else .05))) for o, hs in gl]
        rings = [q] + [np.array(i.coords)[:-1] for g_ in G for i in (g_.exterior, *g_.interiors)]; P = np.concatenate(rings); E, k = [], 0
        for r in rings: E += [(k + i, k + (i + 1) % len(r)) for i in range(len(r))]; k += len(r)
        T = cdt(P, E); import shapely; m = P[T].mean(1); T, m = (x[shapely.contains_xy(Polygon(q), m[:, 0], m[:, 1])] for x in (T, m)); ink = shapely.contains_xy(shapely.union_all(G), m[:, 0], m[:, 1]); out = []
        for nm, t, tint in ((name, T[~ink], (.66, .67, .69)), (name + '_No', T[ink], INK)): ix, f = np.unique(t, return_inverse=True); f = f.reshape(-1, 3); V = S.ev(P[ix, 0], P[ix, 1]) + S.n * .004; N = np.repeat(S.n[None], len(ix), 0); out.append(raw(nm, 'trim', V, facing(V, f, N), N=N, UV=P[ix] + [.1525, .076], mirror=False, tint=tint, flat=False))
        return out + (slab(name, S, .305, .152, .004, (.66, .67, .69), near)[1:] if near else [])

    # rows of points along the pressed lines: the shoulder, the line low on the doors, the folds of the two bumpers
    xs = np.linspace(.60, 2.95, 70); shoulder = lambda: np.c_[ux(xs, np.polyval(pc, xs)), np.polyval(pc, xs)]; xl = np.linspace(.4252, 2.12, 60); low = lambda k, d=0.: np.c_[ux(xl, g[k](xl)), g[k](xl) + d]
    SH = shoulder(); LOWA, LOWB, LOWC = low('_lA'), low('_lB'), low('_lC'); ur = np.linspace(4.19, L, 50); cv = lambda d=0.: np.c_[ur, np.interp(ur, LE['cu'], LE['cv']) + d]; ut = np.linspace(4.40, L, 40); tv = lambda d=0.: np.c_[ut, np.interp(ut, LE['tu'], LE['tv']) + d]
    uf = np.linspace(0, .93, 60); nose = np.c_[uf, np.interp(uf, [0, .2, .33, .45, .6, .75, .93], [.435, .450, .485, .500, .520, .525, .53])]; chin = np.c_[uf, np.interp(uf, [0, .33, .6, .93], [.262, .262, .264, .266])]; hollow = np.c_[uf, np.interp(uf, [0, .2, .33, .45, .6, .75, .93], [.325, .325, .333, .338, .338, .345, .35])]
    fold = lambda d=0.: np.array([(4.245, .632), (4.30, .626), (4.36, .618), (4.44, .607), (4.478, .600), (4.50, .584)]) + [0, d]        # above the bumper's shelf, beside the tailgate

    def dent_pts(near):
        from scipy.interpolate import PchipInterpolator as C
        mid = C([.40, .4275, .445, .4635, .49, .52, .55, .60], [4.380, 4.388, 4.397, 4.407, 4.405, 4.397, 4.386, 4.382]); a = C([.40, .44, .49, .53, .60], [.044, .044, .036, .028, .026]); b = C([.40, .462, .480, .492, .53, .56, .60], [.082, .094, .072, .052, .046, .044, .042])
        vs, ss_ = ((.414, .428, .441, .455, .468, .481, .494, .507, .521, .535, .548, .562, .580), (-1.45, -.95, -.45, -.08, .10, .45, .85, 1.25, 1.7)) if near else ((.416, .436, .456, .474, .494, .514, .536, .560, .582), (-1.3, -.7, -.05, .15, .7, 1.3)); return np.array([(mid(v) + t * (a(v) if t < 0 else b(v)), v) for v in vs for t in ss_])
    upto = lambda P, a, b=9.: P[(P[:, 0] > a) & (P[:, 0] < b)]
    REC = Polygon([(4.6739, .8931), (4.7154, .7862), (4.7312, .7528), (2 * L - 4.7312, .7528), (2 * L - 4.7154, .7862), (2 * L - 4.6739, .8931)]).buffer(-.012).buffer(.012).intersection(box(0, 0, L, 2))      # where the number plate sits, half of it
    bx, bt = [4.6739, 4.6938, 4.7276, 4.77, 4.8777, 5.0133], [.8941, .9237, .9565, .968, .9682, .9661]; ss = lambda x, a, b: (lambda q: q * q * (3 - 2 * q))(np.clip((x - a) / (b - a), 0, 1))

    def bar(u, v): t = np.interp(u, bx, bt, left=.8931); return np.where((v > .8925) & (u > 4.6739), .016 * np.clip((t - .8931) / .058, 0, 1) * ss((t - v) / np.maximum(t - .8931, 1e-6), 0, .55), 0.)       # the strip above it stands out from the tailgate, less and less towards its ends
    GAPS = {k: g['dvl'](k) for k in ('t', 'bgap', 'cgap')}
    between = lambda a, b, d=.002: Polygon(np.r_[GAPS[a] + [d, 0], (GAPS[b] - [d, 0])[::-1]]) if a and b else Polygon(np.r_[GAPS[b] - [d, 0], [[0, 1.8], [0, .5]]]) if b else Polygon(np.r_[GAPS[a] + [d, 0], [[9, 1.8], [9, .5]]])

    def liner(q, nu, nv, tint, k=1.02, hug=None, at=None):
        """a wheel arch from inside, half a barrel; hug: its rim goes out to the back of the skin, this far behind it"""
        c = np.array([0. if q == 'F' else -2.649, 0, .328]); y = np.array([.50, .60, .74, .845, .858]); r = np.array([.285, .384, .386, .386, .380]) * k; t = np.radians(np.linspace(-17, 197, 44)); G = np.stack([c[0] + r * np.cos(t)[:, None], np.repeat(y[None], 44, 0), c[2] + r * np.sin(t)[:, None]], -1)
        q_ = RS.inv(G[:, -1]); G[:, -1] = RS.ev(*q_.T) - RS.normal(*q_.T) * (hug or .016); G[:, -2, 1] = np.minimum(G[:, -2, 1], G[:, -1, 1] - .01)
        return grid(G, nu, nv, name='Arch_' + q, mat='trim', tint=tint, out='in:%f,.7,.33' % c[0], keepv=(4,), iu=None if at is None else [int(np.abs(np.degrees(t) - a).argmin()) for a in at])

    def floor(skin, up=(.007, .012)):
        """the car's underside, faces down; narrow beside the wheels, and at both ends along the lower edge of the bumpers (skin: the outline of the whole skin; up: how far inside and above the rear bumper's edge)"""
        foot = lambda u_: (lambda v: RS.ev(np.array([u_]), np.array([v]))[0] + ([-.012, -.012, .004] if u_ < 2 else [.002, -.008, .004] if u_ < 4.3 else [.004, -.004, .009] if u_ < 4.35 else [.006, -.006, .024] if u_ < 4.5 else [up[0], -up[0], up[1]]))(skin.intersection(LineString([(u_, 0), (u_, 1)])).bounds[1])
        r = [foot(q) for q in (.22, .42, .62)] + [(.42, .46, .195), (-.42, .46, .195), (-.46, .79, .195), (-2.19, .79, .195), (-2.23, .46, .197), (-3.055, .46, .25), (-3.065, .845, .236)] + [foot(q) for q in (4.275, 4.33, 4.39, 4.505, 4.605, 4.74)]
        wall = np.array([[(-3.10, 0, .238), (-3.10, .74, .232), (-3.075, .824, .222)], [(-3.10, 0, .50), (-3.10, .74, .50), (-3.075, .846, .50)]])       # who looks in under the rear bumper must not see the road ahead
        return [dict(q, centre=True) for q in (grid(np.array([[(x, 0., h), (x, y, h)] for x, y, h in r]), 0, 0, iu=range(len(r)), iv=(0, 1), name='Floor', mat='trim', tint=.006, out=(0, 0, 3)), grid(wall, 0, 0, iu=(0, 1), iv=(0, 1, 2), name='Floor_Wall', mat='trim', tint=.004, out='dir:-1,0,0'))]

    # ── the marks this kind wears ──
    # Each is cut out along the triangles it lies on, so it follows them exactly, and lifted a hair. p['pic'] is its own small picture
    # (how light it is, taken from the detailed car's mark): touch() puts it on the sheet.
    def stain(keys, flip, res=.0005):
        """the detailed marks laid flat, in meters on the skin: how light, how much covered; and where that picture lies"""
        if (*keys, flip) in seen_: q = seen_[(*keys, flip)]; return dict(q, lum=q['lum'].copy())
        V = [SM['marks'][k][0] * [1, flip, 1] for k in keys]; uv = [RD.inv(v) if k in ('sA', 'd_gouge') else RS.inv(v) for k, v in zip(keys, V)]; c = np.concatenate(uv).mean(0); a, b = RS.jac(c[:1], c[1:]); M = np.array([np.linalg.norm(a), np.linalg.norm(b)]); al = np.concatenate(uv) * M; lo, hi = al.min(0) - .004, al.max(0) + .004
        w, h = ((hi - lo) / res).astype(int) + 1; lum, cov = np.zeros((h, w)), np.zeros((h, w))
        for q, k in zip(uv, keys):
            C = SM['marks'][k][1]; o = np.argsort(C[:, 3]); x, y = ((q[o] * M - lo) / res).astype(int).T; e = C[o, 3]; lum[y, x] = lum[y, x] * (1 - e) + C[o, :3].mean(1) * e; cov[y, x] = np.maximum(cov[y, x], e)
        q = seen_[(*keys, flip)] = dict(M=M, lo=lo, hi=hi, res=res, lum=lum, cov=cov); return dict(q, lum=lum.copy())
    seen_ = {}
    if not os.path.exists(WAVES):
        W_ = dict(skin=calm(RS, (-.25, .2, L + .25, 1.62)));
        for k in ('hood', 'roof', 'spoiler'): b = np.array(sp[k]['poly']); W_[k] = calm(sp[k]['S'], (*(b.min(0) - .02), *(b.max(0) + [.02, .25])))
        np.savez_compressed(WAVES, **{f'{k}|{q}': v[i] for k, v in W_.items() for i, q in enumerate('PD')})

    def shape(mask, q, simp, least=4e-5):
        """a yes-or-no picture as polygons, in meters on the skin"""
        import cv2
        cs, _h = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE); P = [Polygon(c[:, 0] * q['res'] + q['lo'] + q['res'] / 2).buffer(0) for c in cs if len(c) > 5]; return unary_union([biggest(p.simplify(simp)) for p in P if p.area > least])

    def legless(w):
        """the film without the smear that runs down from its right half: at this size the two made the outline of a leaping animal"""
        x0, y0, x1, y1 = w.bounds; return biggest(w.difference(box(x0 + .37 * (x1 - x0), y0 - 1, x1 + 1, y0 + .50 * (y1 - y0))))

    def decal(name, shp, q, base, lift, tint, flip=1, mat='trim', chart=None, S=RS, least=6e-7):
        """the shape shp (meters on the skin, as in q) cut out of the faces of the parts in base"""
        V, N, U, F, n0 = [], [], [], [], 0; x0, y0, x1, y1 = shp.bounds; c = S.ev(*(np.array([[(x0 + x1) / 2, (y0 + y1) / 2]]) / q['M']).T)[0]; R_ = np.hypot(x1 - x0, y1 - y0) + .25
        for p in base:
            p = mirrored(p) if p['V'][:, 1].mean() * 1 < 0 and p.get('side') == 0 else p; near_ = np.linalg.norm(p['V'] - c, axis=1) < R_ * 2; f = p['F'][near_[p['F']].all(1) & (p['occ'][p['F']].min(1) > .99)]
            if not len(f): continue
            ix = np.unique(f); uv = np.zeros((len(p['V']), 2)); uv[ix] = S.inv(p['V'][ix]) * q['M']
            for t in f:
                T_ = uv[t]
                if T_[:, 0].max() < x0 or T_[:, 0].min() > x1 or T_[:, 1].max() < y0 or T_[:, 1].min() > y1: continue
                tri = Polygon(T_)
                if tri.area < 1e-8: continue
                g_ = tri.buffer(0).intersection(shp); D_ = np.linalg.inv(np.c_[T_[1] - T_[0], T_[2] - T_[0]])
                for k in getattr(g_, 'geoms', [g_]):
                    if k.geom_type != 'Polygon' or k.area < least: continue
                    P, f3 = cut([np.array(k.exterior.coords)[:-1]] + [np.array(i.coords)[:-1] for i in k.interiors]); b = (P - T_[0]) @ D_.T; b = np.c_[1 - b.sum(1), b]; n = unit(b @ p['N'][t]); V.append(b @ p['V'][t] + n * lift); N.append(n); U.append(P); F.append(f3 + n0); n0 += len(P)
        if not V: print('  no place for', name); return []
        V, N, U, F = (np.concatenate(x) for x in (V, N, U, F)); k = np.unique(np.round(np.c_[V, N * .02] * 2e4), axis=0, return_index=True, return_inverse=True); V, N, U, F = V[k[1]], N[k[1]], U[k[1]], k[2].ravel()[F]; F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
        o = dict(raw(name, mat, V, facing(V, F, N), N=N, UV=U, mirror=False, tint=tint, chart=chart, flat=False), pic=dict(lo=q['lo'], hi=q['hi'], img=q['lum'])); return [right(o)] if flip < 0 else [o]

    def marks_(near, out):
        import cv2
        part = {p['name']: p for p in out}; B = lambda *k: [part[x] for x in k if x in part]; up = .0016 if near else .0032; L_ = []; sm = .0016 if near else .0036; soft = lambda im, k: cv2.GaussianBlur(im, (0, 0), k)
        for nm, k, fl, on_ in (('Rust_LR', 'r_lr_seam', 1, ('Quarter',)), ('Rust_LF', 'r_lf_seam', 1, ('Wing_L',)), ('Rust_RF', 'r_rf_seam', -1, ('Wing_L',)), ('Rust_LL', 'r_lr_lip', 1, ('Quarter',)), ('Rust_RL', 'r_rr_lip', -1, ('Quarter',)), ('Rust_LS', 'r_lf_sill', 1, ('Wing_L', 'Sill')), ('Rust_RH', 'r_rh_corner', -1, ('Hatch',))):
            if not near and nm in ('Rust_LS', 'Rust_RH'): continue
            q = stain([k], fl); full = cv2.morphologyEx((q['cov'] > .3).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)); pale = cv2.morphologyEx(((q['lum'] > .33) & (full > 0)).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)); top_ = [mirrored(p) if fl > 0 and p['V'][:, 1].mean() < 0 else p for p in B(*on_)]
            for nm_, mask, t_, lift in (('_Rim', full, (.56, .55, .50), up - .0006), ('', (full > 0) & (pale == 0), (.40, .205, .075), up)):
                if nm_ and not near: continue
                w = biggest(shape(cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)), q, .0024 if near else .0040, 1e-5)); P_, T_ = cut([np.array(w.exterior.coords)[:-1]]); uv = P_ / q['M']; V, N = lay(RS.ev(*uv.T), RS.normal(*uv.mean(0)[:, None])[0], top_, lift, .03); o = dict(raw(nm + nm_, 'trim', V, facing(V, T_, N), N=N, UV=P_, mirror=False, tint=t_, chart=nm, flat=False), pic=dict(lo=q['lo'], hi=q['hi'], img=q['lum'])); L_.append(right(o) if fl < 0 else o)
        # the strip over the number plate: film scraped off its left end and white scratches on it, a lump of old glue
        q = stain(['film', 'smear'], 1); w = shape(cv2.morphologyEx(((soft((q['lum'] * (q['lum'] > .22)).astype(np.float32), 5.) > .085) | (q['cov'] * (q['lum'] < .2) > .10)).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((13, 13), np.uint8)), q, sm * 1.8, 4e-4); q['lum'] = np.clip(.47 + .7 * q['lum'], 0, .70); L_ += decal('Scrape_Bar', legless(w), q, B('Hatch'), up, (.70, .70, .68))        # pale all over: with dark grays in it the film looked like a hole on a white car
        q = stain(['glue'], 1); L_ += decal('Scrape_Glue', shape(q['cov'] > .4, q, sm * 1.4), q, B('Hatch', 'Hatch_Recess'), up + .0008, (.50, .46, .17))
        q = stain(['strip_edge', 'strip'], 1); L_ += decal('Scrape_Strip', shape(cv2.morphologyEx((q['cov'] > .3).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)), q, .0014 if near else .003), q, B('Hatch', 'Frit_Rear'), up, (.66, .61, .54))
        for nm, k, fl, on_, S_ in (('Scrape_A', 'sA', 1, 'Bumper_L', RD), ('Scrape_B', 'sB', -1, 'Bumper_R', RS)): q = stain([k], fl); L_ += decal(nm, shape(soft((q['cov'] * q['lum']).astype(np.float32), 4.) > .10, q, sm * 1.6, 1e-4), q, B(on_), up, (.52, .51, .49), fl, S=S_)
        if near:
            for nm, k, on_, S_, t_ in (('Chip_Rear', 'nick_lr_door', 'Door_Rear', RS, (.55, .51, .42)), ('Chip_Front', 'chip_lf_door', 'Door_Front', RS, (.50, .43, .29)), ('Scrape_Dent', 'd_gouge', 'Bumper_L', RD, (.45, .45, .43))): q = stain([k], 1); L_ += decal(nm, shape(soft(q['cov'].astype(np.float32), 1.5) > .28, q, sm, 1e-5), q, B(on_), up, t_, S=S_)
        # the dealer's sticker (a made-up one): three rows, the middle one green, words and all in the picture
        uv = RS.inv(SM['marks']['st_card'][0]); a, b = RS.jac(*uv.mean(0)[:, None]); M = np.array([np.linalg.norm(a), np.linalg.norm(b)]); c = np.array(Polygon(uv * M).convex_hull.minimum_rotated_rectangle.exterior.coords)[:-1]; m = c.mean(0); c = c[np.argsort(np.arctan2(*(c - m).T[::-1]))]; ex, ey = c[1] - c[0], c[3] - c[0]; k = 5000; w, h = (int(np.linalg.norm(x) * k) for x in (ex, ey)); im = np.full((h, w), .72, np.float32)

        def say(key, x, y, high):
            gl = SM['words'][key]; x0, x1 = min(o[:, 0].min() for o, _h in gl), max(o[:, 0].max() for o, _h in gl); f = lambda P: np.int32(np.c_[(P[:, 0] - (x0 + x1) / 2) * high * k + x * w, (P[:, 1] - .5) * high * k + y * h])
            for o, hs in gl: cv2.fillPoly(im, [f(o)] + [f(i) for i in hs], .02)
        say('sticker', .5, .765, .0115); say('auto', .5, .44, .0078); im[int(h * .16):int(h * .19), int(w * .30):int(w * .70)] = .35
        xs_, ys_ = (0, .35, .65, 1), (0, .33, .55, 1); at_ = np.array([[c[0] + ex * x + ey * y for x in xs_] for y in ys_]); D3, Nn = lay(RS.ev(*(at_.reshape(-1, 2) / M).T), RS.normal(*uv.mean(0)[:, None])[0], B('Hatch'), .0028 if near else .0042); loc = np.array([[(x * w / k, y * h / k) for x in xs_] for y in ys_]).reshape(-1, 2); pic = dict(lo=np.zeros(2), hi=np.array([w, h]) / k, img=im)
        for nm, cells, t_ in (('Sticker', ((0, 0), (1, 0), (2, 0), (1, 1), (0, 2), (1, 2), (2, 2)), (.72, .72, .70)), ('Sticker_Green', ((0, 1), (2, 1)), (.02, .165, .09))):
            F = [f for i, j in cells for f in ((j * 4 + i, j * 4 + i + 1, j * 4 + 5 + i), (j * 4 + i, j * 4 + 5 + i, j * 4 + 4 + i))]
            L_.append(dict(raw(nm, 'trim', D3, facing(D3, F, Nn), N=Nn, UV=loc, mirror=False, tint=t_, chart='Sticker', flat=False), pic=pic if nm == 'Sticker' else None))
        return L_

    def level(lod):
        near = lod == 0; out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]
        tol = .0016 if near else .0026; gapmin = .0036 if near else .0052; a_ = lambda n, s: n if near else s
        fine = dict(tol=tol, h=.088, emax=.0922, rings=FOLD); rest = dict(tol=.0020 if near else .0034, h=.14 if near else .17, emax=.155 if near else .19, rings=FOLD)

        def P(key, mat=None, tint=None, base=rest, s=None, **k): s = s or sp[key]; k = dict(base, **k); k.setdefault('gap', max(s['gap'], gapmin) if s['gap'] > .0015 else s['gap']); return add(panel(s, mat=mat, tint=tint, **k))
        def G(key, nu, nv, mat, tint=None, **k): return add(grid(sp[key], nu, nv, mat=mat, tint=tint, **k))
        # ── painted skin ──
        smooth = dict(mat='paint', wide=.004, blur=.030, tie=True); edge = (-.0062, .0062) if near else (-.0075, .0075); line = [(SH, edge), (LOWA, (.0035,)), (np.c_[LOWA[:, 0], (LOWA[:, 1] + LOWB[:, 1]) / 2], (0.,)), (LOWB, (-.0065,))] if near else [(SH, edge), (LOWA, (.003,)), (np.c_[LOWA[:, 0], (LOWA[:, 1] + LOWB[:, 1]) / 2], (0.,)), (LOWB, (-.0065,))]
        P('bumper_f', name='Fascia', **dict(smooth, blur=.045, blurall=True), h=.125, creases=[(nose, (0.,)), (chin, (0.,)), (hollow, (0.,))])
        P('fender', name='Wing_L', base=fine, **smooth, creases=line[:1]); cups = {k: circle(c, .0665, .0475, a_(10, 8)) for k, c in (('F', (ux(1.352, .879), .8785)), ('R', (ux(2.312, .960), .9595)))}
        P('door_f', name='Door_Front', base=fine, mark=DOOR_L, **smooth, creases=line, holes=[cups['F']], hrings=FLAT, hgap=0); P('door_r', name='Door_Rear', base=fine, **smooth, creases=line, holes=[cups['R']], hrings=FLAT, hgap=0)
        P('quarter', name='Quarter', **smooth, tol=.0026 if near else .0042, h=.105 if near else .15, emax=.12 if near else .17, creases=line[:1]); P('hood', name='Hood', base=fine, mark=HOOD, **smooth); P('roof', name='Roof', **smooth); P('spoiler', name='Spoiler', **smooth)
        P('hatch', s=dict(sp['hatch'], bump=bar, holes=[ring_(REC)]), name='Hatch', **dict(smooth, blur=.03), hrings=((0, 0, 0, 1.), (.001, .034, .9, .5)), hgap=0, creases=[(np.array([[4.58, .552], [L, .546]]), (0.,)), (np.array([[4.54, .572], [L, .570]]), (0.,)), (np.array([(4.655, .884), (4.664, .914), (4.690, .943), (4.722, .968), (4.77, .9785), (4.8777, .979), (L, .977)]), (0.,)), (np.array([[4.66, 1.018], [L, 1.018]]), (0.,)), (np.c_[bx[1:], np.array(bt[1:]) - .034], (0.,)), ])
        rows = [(fold(.006), (0.,)), (fold(-.016), (0.,)), (cv(.021), (0.,)), (cv(.003), (0.,)), (cv(-.012), (0.,)), (tv(-.012), (0.,)), (np.c_[np.linspace(4.30, L, 40), np.full(40, .4255)], (0.,))] if near else [(fold(-.004), (0.,)), (cv(.021), (0.,)), (cv(-.002), (0.,)), (tv(-.012), (0.,))]; back = dict(smooth, wide=.0016, blur=.030, h=.13)
        # left: the dent. Its points follow it, along the bottom of the trough and up both walls; the rows of the plain bumper stop beside it
        P('bumper_r', s=dict(sp['bumper_r'], S=RD, mirror=False), name='Bumper_L', **back, pts=dent_pts(near), creases=[q for l, o in rows for q in ((upto(l, 0, 4.30), o), (upto(l, 4.53), o)) if len(q[0]) > 1]); add(dict(right(P('bumper_r', name='Bumper_R', **back, creases=rows)), centre=True)); out.remove(out[-2])
        # ── black plastic, windows ──
        cl = dict(mat='trim', tie=True, rings=FOLD if near else FLAT, h=.25, emax=.25, tol=.0045 if near else .006); P('sill', name='Sill', tint=.052, **dict(cl, rings=FOLD)); worn = tuple(np.concatenate([SM['marks'][k][i] for k in ('lipedge1', 'rib10', 'rib11', 'rib12', 'ribn10', 'ribn11', 'ribn12')]) for i in (0, 1)); P('lip', name='Lip', tint=LIPTOP, **cl)['worn'] = worn; P('valance', s=dict(sp['valance'], S=RS), name='Valance', tint=LIPTOP, **cl)['worn'] = worn
        # ── windows: black between the panes, front and rear door each with its own frame ──
        fr = dict(mat='gloss', tint=GLOSS, tol=.0034 if near else .0046, h=.2, rings=FLAT, hrings=FOLD if near else FLAT, gap=.0024, hgap=0); D_ = sp['dlo']
        for nm, a, b, m, em in (('Frame_Tri', None, 't', 0, .2), ('Frame_Front', 't', 'bgap', DOOR_L, .16), ('Frame_Rear', 'bgap', 'cgap', 0, .16), ('Frame_Quarter', 'cgap', None, 0, .2)): P('dlo', name=nm, clip=between(a, b), mark=m, **dict(fr, emax=em))
        gl = dict(mat='glass', rings=FLAT, h=.28, emax=.32, tol=.003, gap=-.012)
        for nm, k, m in (('Glass_Tri', 'g_tri', 0), ('Glass_Front', 'g_fg', DOOR_L), ('Glass_Rear', 'g_rg', 0), ('Glass_Quarter', 'g_qg', 0)): q = P(k, name=nm, mark=m, **dict(gl, emax=.1 if m and False else .32)); q['alpha'] = 1.3 if nm in ('Glass_Rear', 'Glass_Quarter') else 1.
        # windscreen and rear glass: the black edge is a part of its own, in one plane with the pane
        ws = PG('wsglass'); wi = biggest(ws.buffer(-.032).buffer(-.03).buffer(.03)); wi = biggest(unary_union([wi, box(ws.bounds[0] + .034, -.2, ws.bounds[2] - .034, 1).intersection(ws)]).intersection(ws)); mid = lambda q: np.abs(q[:, 1]) < 2e-3
        P('wsglass', s=dict(sp['wsglass'], poly=ring_(wi), open_=mid), name='Windscreen', **dict(gl, gap=0))
        P('wsglass', s=dict(sp['wsglass'], poly=ring_(ws.difference(wi)), open_=mid), name='Frit_Screen', mat='gloss', tint=GLOSS, rings=FLAT, h=.4, emax=.4, tol=.003, gap=-.004)
        hw = np.array([(0, 1.102), (.10, 1.103), (.24, 1.106), (.34, 1.114), (.405, 1.130), (.442, 1.158), (.470, 1.205), (.484, 1.270), (.487, 1.330), (.478, 1.385), (.440, 1.418), (.36, 1.424), (0, 1.428)]); rg = PG('rearglass'); ri = Polygon(np.c_[L - hw[:, 0], hw[:, 1]]).intersection(rg)
        q = P('rearglass', s=dict(sp['rearglass'], poly=ring_(ri), open_=midL), name='Hatch_Glass', **dict(gl, gap=0)); q['alpha'] = 1.3; P('rearglass', s=dict(sp['rearglass'], poly=ring_(rg.difference(ri)), open_=midL), name='Frit_Rear', mat='gloss', tint=GLOSS, rings=FLAT, h=.3, emax=.3, tol=.003, gap=-.004)
        # ── face ──
        G('mg_rim', a_(18, 14), a_(4, 3), 'chrome', .72, name='Grille_Rim', out=(.70, .0, .53)); G('ug_rim', a_(10, 7), a_(4, 3), 'chrome', .72, name='Upper_Rim', out=(.74, 0, .86))
        for i in range(6): G(f'mg_bar{i}', a_(6, 4), a_(4, 3), 'chrome', CHROME, name=f'Bar_{i}')
        G('ug_bar0', a_(4, 3), a_(5, 4), 'chrome', CHROME, name='Upper_Bar'); G('ug_bar1', 4, a_(4, 3), 'gloss', .012, name='Upper_Blade1') if near else 0; G('ug_bar2', 4, a_(4, 3), 'gloss', .012, name='Upper_Blade2') if near else 0
        for i in range(3): G(f'lg_bl{i}', a_(5, 4), a_(4, 3), 'trim', .018, name=f'Slat_{i}')
        for k in ('mg', 'ug', 'lg'):        # the walls of the three openings, or one looks past the grille from the side
            q = ring_(Polygon(REG[k]).buffer(.004).intersection(box(0, 0, 9, 9)).simplify(.010 if near else .018)); n = len(q); j = np.roll(np.arange(n), -1); wall = [i for i in range(n) if q[i, 0] > 1e-3 or q[j[i], 0] > 1e-3]; o = RS.normal(*q.T); V = np.r_[RS.ev(*q.T) - o * .004, RS.ev(*q.T) - o * .058]; N = np.tile(unit(V[:n].mean(0) - V[:n]), (2, 1))
            add(raw('Tunnel_' + k, 'trim', V, facing(V, [f for i in wall for f in ((i, j[i], n + j[i]), (i, n + j[i], n + i))], N), N=N, tint=.008, flat=False))
        if near:        # thin uprights behind the bars
            V, F = [], []
            for y in (.045, .135, .225, .315, .40): z1 = np.interp(y, [.36, .45], [.630, .55]); z0 = np.interp(y, [.30, .45], [.440, .47]); x = .86 - .10 * (y / .45) ** 2; n = len(V); V += [(x - .035, y, z0), (x, y, z0), (x - .005, y, z1), (x - .045, y, z1)]; F += [(n, n + 1, n + 2, n + 3), (n, n + 3, n + 2, n + 1)]
            add(raw('Grille_Ribs', 'trim', V, F, tint=.020))
        # the black triangle beside it, pressed in towards the middle of the car
        us, vs, dp = SM['fog']; from scipy.interpolate import RegularGridInterpolator as RG; deep = RG((us, vs), dp, bounds_error=False, fill_value=None); fog = Polygon(REG['fog']).buffer(0); fb = lambda u, v: -deep(np.c_[np.clip(u, us[0], us[-1]), np.clip(v, vs[0], vs[-1])])
        add(panel(on(fog.buffer(.003), bump=fb), mat='trim', tint=CLAD, tol=.003, h=.06 if near else .10, emax=.1 if near else .15, rings=FLAT, name='Fog_Recess', refine=a_(10, 0), blur=.006, blurall=True, wide=.003))
        G('frontlip', 0, 0, 'trim', CLAD) if 'frontlip' in sp else 0
        # ── headlamp: bright and layered, like the one in the photo: black rim, satin bezel, an oval chrome ring with the big faceted
        # bowl and a small cup in it, a pocket with a black angle on it towards the nose, orange outside, a bright strip on top ──
        la = lambda k: Polygon(LA[k]).buffer(0); lens = PG('lamp_f'); inn = lens.buffer(-.0075, join_style=1); E_, Sh = la('h_frame'), la('h_shell'); bw = SM['lamp']['bowl']; bc = RS.inv(bw[0].mean(0)[None])[0]; lm = dict(tol=.0018 if near else .0028, h=.2, emax=.13, rings=FLAT)
        add(panel(dict(sp['lamp_f'], holes=[ring_(inn)]), mat='gloss', tint=.012, tol=.0018 if near else .0030, h=.2, emax=.16, rings=FLAT, hrings=((0, 0, 0, 1.), (0, .012, .95, .45)) if near else FLAT, hgap=0, gap=.0030, off=-.0010, name='Headlamp_Rim'))
        pk = la('h_pocket').buffer(-.002); amb = {k: la('h_' + k) for k in ('reflex', 'ribs', 'tip')}; c0 = bw[0].mean(0); ax = unit(np.cross(bw[0, 25] - c0, bw[0, 0] - c0)); ax = ax * np.sign(ax[0]); cc = la('h_cup')
        sil = dict(mat='rim', tint=.60); hol = [ring_(Sh)] + ([ring_(pk)] if near else [])
        add(panel(on(inn.buffer(.0005), holes=hol), off=-.0105 if near else -.007, name='Headlamp', **dict(lm, **sil, h=.16, emax=.16), hrings=((0, 0, 0, 1.), (0, .016, .9, .55)) if near else FLAT, wide=.004, blur=.02, blurall=True))
        add(panel(on(E_, holes=[ring_(Sh)]), mat='chrome', tint=.88, off=-.0060 if near else -.0035, name='HL_Ring', **dict(lm, tol=.0024 if near else .0034, rings=((0, 0, .45, 1.), (0, .008, .9, .8)) if near else FLAT), hrings=((0, 0, .35, 1.), (0, .012, .9, .7))))
        # the funnel between the ring and the bowl, which sits deep and looks straight ahead
        n_ = a_(16, 12); e1 = unit(bw[0, 0] - c0); e2 = np.cross(ax, e1); q = np.array(biggest(Sh).buffer(.0006 if near else .005).exterior.coords)[:-1]; O = RS.ev(*q.T) - RS.normal(*q.T) * (.017 if near else .008); t = np.arctan2((O - c0) @ e2, (O - c0) @ e1); k = np.argsort(t); ts = np.linspace(-np.pi, np.pi, n_ + 1)
        outer = np.stack([np.interp(ts, np.r_[t[k] - 2 * np.pi, t[k], t[k] + 2 * np.pi], np.tile(O[k, a], 3)) for a in range(3)], 1); t2 = np.arctan2((bw[0] - c0) @ e2, (bw[0] - c0) @ e1); k = np.argsort(t2); inner_ = np.stack([np.interp(ts, np.r_[t2[k] - 2 * np.pi, t2[k], t2[k] + 2 * np.pi], np.tile(bw[0][k, a], 3)) for a in range(3)], 1)
        dish = add(grid(np.stack([outer, inner_]), 0, 0, iu=(0, 1), iv=range(n_ + 1), name='HL_Dish', mat='rim', tint=.70, out=tuple(c0 - ax * .3)))
        lip = c0 + (inner_ - c0) * 1.09 + ax * .004; add(grid(np.stack([lip - ax * .010, lip, inner_ + ax * .002]), 0, 0, iu=(0, 1, 2) if near else (1, 2), iv=range(n_ + 1), name='HL_Bowl_Rim', mat='chrome', tint=.8, out=tuple(c0 - ax * .3)))
        bowl = np.stack([np.stack([np.interp(ts, np.r_[t2[k] - 2 * np.pi, t2[k], t2[k] + 2 * np.pi], np.tile(b[k, a], 3)) for a in range(3)], 1) for b in (bw[0], bw[3], bw[7], bw[10])]); add(grid(bowl, 0, 0, iu=range(4) if near else (0, 1, 3), iv=range(n_ + 1), name='HL_Bowl', mat='lamp_head', tint=.80, out='in:%f,%f,%f' % tuple(c0 + ax * .3)))
        q = bw[10].mean(0); t = np.linspace(0, 2 * np.pi, 7)[:-1]; V = np.r_[[q + ax * .012], [q + (e1 * np.cos(k) + e2 * np.sin(k)) * .0135 + ax * .001 for k in t]]; N = np.r_[[ax], [unit(ax * .3 + e1 * np.cos(k) + e2 * np.sin(k)) for k in t]]; add(raw('HL_Bulb', 'lamp_head', V, facing(V, [(0, i + 1, (i + 1) % 6 + 1) for i in range(6)], N), N=N, tint=.35, flat=False))
        q = np.array(cc.simplify(.0016 if near else .003).exterior.coords)[:-1]; V, N = lay(RS.ev(*q.T), RS.normal(*q.mean(0)[:, None])[0], [dish], .0025); add(raw('HL_Cup', 'lamp_head', V, facing(V, cut([q])[1], N), N=N, UV=(q - q.min(0)), tint=.75, flat=False)); V2 = V.mean(0) + (V - V.mean(0)) * .80; add(raw('HL_Cup_In', 'gloss', V2 + ax * .0012, facing(V2, cut([q])[1], N), N=N, UV=(q - q.min(0)), tint=.30, flat=False)) if near else 0
        if near: add(panel(on(pk.buffer(.001)), mat='lamp_head', tint=.86, off=-.0255, name='HL_Pocket', **lm)); add(panel(on(la('h_chevron')), mat='gloss', tint=.10, off=-.0225, name='HL_Angle', **lm))
        else: add(panel(on(pk), mat='lamp_head', tint=.86, off=-.0035, name='HL_Pocket', **lm)); add(panel(on(la('h_chevron')), mat='gloss', tint=.10, off=-.0005, name='HL_Angle', **lm))
        o_ = -.0045 if near else -.0035
        for nm, k, t_ in (('HL_Amber', 'reflex', ORANGE), ('HL_Amber_Ribs', 'ribs', AMBER), ('HL_Amber_Tip', 'tip', ORANGE)): add(panel(on(amb[k].intersection(inn.buffer(-.002))), mat='lamp_ind', tint=t_, off=o_, name=nm, **lm))
        add(panel(on(la('h_band').intersection(inn.buffer(-.003))), mat='chrome', tint=.86, off=o_, name='HL_Strip', **lm))
        # ── tail lamps: smooth red all round, a clear window above, ribbed red below; two pieces, parted by the tailgate's seam ──
        tk = dict(mat='lamp_tail', tint=RED, h=.12, emax=.14, tol=.0014 if near else .0024, rings=((0, 0, .15, 1.), (0, .015, .9, .3)) if near else FLAT, off=-.0005, gap=.0030 if near else .0044); lt = dict(tol=.0014 if near else .0024, h=.2, emax=.12, rings=FLAT, off=.0032 if near else .0036)
        for nm, k, inner_, items in (('Tail_Out', 'lamp_ro', 't_Wo', (('t_Bo', 'lamp_ind', (.66, .63, .60)), ('t_RL', 'lamp_tail', REDDARK), ('t_BL', 'lamp_brake', REDHOT))), ('Tail_In', 'lamp_ri', 't_Wi', (('t_Bi', 'lamp_rev', (.62, .63, .64)), ('t_BR', 'lamp_tail', REDDARK), ('t_RR', 'lamp_brake', REDHOT)))):
            P(k, name=nm, **tk); T = PG(k).buffer(-.004); w = la(inner_).intersection(T); b = la(items[0][0]).intersection(w.buffer(-.0015))
            add(panel(on(w, holes=[ring_(b)] if near else []), mat='trim', tint=WHITE, name=nm + '_Clear', **lt)); add(panel(on(b.buffer(0 if near else 0)), mat=items[0][1], tint=items[0][2], name=nm + '_Bulb', **dict(lt, off=lt['off'] - (.0025 if near else -.0032))))
            for (kk, mt, t_), s_ in zip(items[1:], ('_Reflex', '_Brake')): add(panel(on(la(kk).intersection(T)), mat=mt, tint=t_, name=nm + s_, **lt))
        G('chmsl', a_(5, 3), a_(5, 4), 'lamp_brake', REDHOT, name='CHMSL')
        # ── plates, badges, names ──
        add(panel(dict(sp['hatch'], poly=ring_(REC.buffer(.002)), holes=[], open_=midL), mat='paint', off=-.0235, tol=.003, h=.3, emax=.3, rings=FLAT, gap=0, name='Hatch_Recess'))
        for S_, nm in ((PLATE_R, 'Plate_Rear'), (PLATE_F, 'Plate_Front')): add(plate(nm, S_, .056, .80, near))
        G('holder', 0, 0, 'trim', CLAD) if 'holder' in sp else 0
        add(oval('Badge_Rear', OVAL_R, .0625, .0245, .004, near)); add(oval('Badge_Front', OVAL_F, .090, .0345, .004, near))
        rs = lambda y, z: (float(np.interp(-y, -RS.ev(np.linspace(4.35, L, 300), np.full(300, z))[:, 1], np.linspace(4.35, L, 300))) if y >= 0 else 2 * L - float(np.interp(y, -RS.ev(np.linspace(4.35, L, 300), np.full(300, z))[:, 1], np.linspace(4.35, L, 300))), z)
        lt_ = dict(tint=SILVER, mat='chrome', near=near); add(word('Name_CMAX', 'name', RS, rs(.507, .657), .031, 1, .003 if near else .004, first=(.62, .020, .014), **lt_))
        if near: add(word('Name_HYBRID_R', 'hybrid', RS, rs(-.471, .6435), .0190, 1, .003 if near else .004, **lt_)); add(word('Name_SE', 'se', RS, rs(-.4785, .672), .0190, 1, .003 if near else .004, **lt_))
        if near: add(word('Name_HYBRID_L', 'hybrid', RS, (ux(.618, .489), .489), .0255, 1, .003 if near else .004, **lt_)); add(dict(mirrored(word('Name_HYBRID_S', 'hybrid', RS, (ux(.655, .4945), .4945), .0255, -1, .003 if near else .004, **lt_)), side=0))
        # ── handles, mirrors, aerial, wiper, cowl ──
        for q, m, x_, z_, i in (('F', DOOR_L, 1.352, .8785, 0), ('R', 0, 2.312, .9595, 1)):
            c = np.array([ux(x_, z_), z_]); n_ = a_(10, 8); t = np.linspace(0, 2 * np.pi, n_ + 1); r_ = np.array([(1., 0.), (.86, .010), (.60, .021), (0., .0245)] if near else [(1., 0.), (.70, .018), (0., .0245)]); uv = np.stack([c[0] + .0665 * r_[:, :1] * np.cos(t), c[1] + .0475 * r_[:, :1] * np.sin(t)], -1).reshape(-1, 2); C = (RS.ev(*uv.T) - RS.normal(*uv.T) * np.repeat(r_[:, 1], n_ + 1)[:, None]).reshape(len(r_), n_ + 1, 3)
            add(grid(C, 0, 0, iu=range(len(r_)), iv=range(n_ + 1), name='Handle_Cup_' + q, mat='paint', mark=m, occ=.8, out='in:%f,3,%f' % (-x_, z_ + .1))); G(f'handle{i}', a_(6, 4), a_(5, 4), 'paint', name='Handle_Bar_' + q, mark=m)
        M_ = sp['mirror']['G']; half = slice(0, 33); add(grid(dict(sp['mirror'], G=M_[:, :33], closev=False), a_(5, 4), a_(8, 6), name='Mirror_Cap', mat='paint', mark=DOOR_L, out=(-.79, .93, 1.06))); add(grid(dict(sp['mirror'], G=np.concatenate([M_[:, 32:], M_[:, :1]], 1), closev=False), a_(5, 4), a_(7, 5), name='Mirror_Body', mat='trim', tint=CLAD, mark=DOOR_L, out=(-.79, .93, 1.06)))
        rim = M_[0]; mc = rim.mean(0); g1 = mc + (rim - mc) * .90; add(grid(np.stack([np.r_[rim, rim[:1]], np.r_[g1, g1[:1]]], 0), 0, 0, iu=(0, 1), iv=np.linspace(0, 64, a_(17, 11)).astype(int), name='Mirror_Bezel', mat='trim', tint=.012, mark=DOOR_L, out='dir:-1,0,0')); g2 = g1[np.linspace(0, 64, a_(16, 10), endpoint=False).astype(int)] + [.001, 0, 0]; add(raw('Mirror_Glass', 'chrome', g2, facing(g2, [(0, i, i + 1) for i in range(1, len(g2) - 1)], np.tile([-1., 0, 0], (len(g2), 1))), N=np.tile([-1., 0, 0], (len(g2), 1)), tint=.80, mark=DOOR_L, flat=False))
        q = M_[:, 1:24].reshape(-1, 3); q = q[(q[:, 2] > 1.0605) & (q[:, 2] < 1.0935) & (q[:, 1] > .915)]; from scipy.interpolate import NearestNDInterpolator as NN, LinearNDInterpolator as LI; f, f2 = LI(q[:, 1:], q[:, 0]), NN(q[:, 1:], q[:, 0]); y_ = np.linspace(.925, 1.036, a_(6, 4)); C = np.array([[(0, y, z) for y in y_] for z in (1.0630, 1.0890)]); x_ = f(C[..., 1], C[..., 2]); C[..., 0] = np.where(np.isnan(x_), f2(C[..., 1], C[..., 2]), x_) + .0025; C[:, -1, 1] += .002; add(grid(C, 0, 0, iu=(0, 1), iv=range(len(y_)), name='Mirror_Turn', mat='lamp_ind', tint=(.62, .58, .54), mark=DOOR_L, out=(-.85, .90, 1.075)))
        C = np.array([[(-.765, y, z0), (-.655, y - .01, z0), (-.655, y - .01, z1), (-.765, y, z1)] for y, z0, z1 in ((.755, 1.000, 1.060), (.815, 1.012, 1.052), (.872, 1.018, 1.060))]); add(grid(np.concatenate([C, C[:, :1]], 1), 0, 0, iu=(0, 1, 2) if near else (0, 2), iv=range(5), name='Mirror_Foot', mat='trim', tint=CLAD, mark=DOOR_L, out=(-.71, .81, 1.03)))
        G('aerbase', a_(5, 4), a_(6, 4), 'gloss', GLOSS, name='Aerial_Base'); G('aerial', a_(4, 3), a_(4, 3), 'trim', RUBBER, name='Aerial')
        G('rwip', a_(6, 4), a_(4, 3), 'trim', .014, name='RWiper_Arm'); G('rwipb', 3, 3, 'trim', RUBBER, name='RWiper_Rubber'); G('rwippiv', 4, 5, 'trim', .014, name='RWiper_Cap')
        G('cowlseal', a_(7, 5), 4, 'trim', .008, out='up', name='Cowl_Seal'); G('cowl', a_(6, 4), a_(4, 3), 'trim', .014, out='up', name='Cowl')
        # the spoiler's back edge and underside
        sb = [p for p in out if p['name'] == 'Spoiler'][0]; q = sb['V']; q = q[(q[:, 0] < -2.90)]; ys = np.linspace(0, .5745, a_(10, 7)); B = sp['spoiler']['S']; hull = PG('spoiler'); xb = np.array([hull.intersection(LineString([(2.5, -y), (3.5, -y)])).bounds[2] for y in np.clip(ys, 1e-4, .5744)]) - .0018; top_ = B.ev(xb, -ys); g_ = np.stack([L - np.where(ys < .2, ys, .2 + (ys - .2) * .82), np.full(len(ys), 1.475)], -1); low_ = RS.ev(*g_.T) + [.02, 0, 0]
        dn = np.interp(ys, [0, .45, .5745], [.036, .030, .012]); r1 = top_ + np.c_[0 * dn - .0005, 0 * dn, -dn * .35]; r2 = top_ + np.c_[dn * .22, 0 * dn, -dn]; add(grid(np.stack([top_ + [0, 0, -.0005], r1, r2]), 0, 0, iu=(0, 1, 2), iv=range(len(ys)), name='Spoiler_Edge', mat='paint', out='dir:-1,0,0')); add(grid(np.stack([r2, low_ + [0, 0, -.004]]), 0, 0, iu=(0, 1), iv=range(len(ys)), name='Spoiler_Under', mat='gloss', tint=GLOSS, out='dir:0,0,-1'))
        # the filler flap, on the right side only: its seam
        if near: q = np.array(circle((ux(2.961, .858), .858), .0765, .0765, 16)); k = q - q.mean(0); k = q.mean(0) + k / np.maximum(np.abs(k / .0765) ** 5, 1e-9).sum(1)[:, None] ** .2; add(right(panel(on(k, holes=[ring_(Polygon(k).buffer(-.0026))]), mat='trim', tint=DARK, off=.0008, name='Fuel_Seam', tol=.0025, h=.4, emax=.4, rings=FLAT)))
        # ── the dark structure behind every gap, wheel arches, floor ──
        U = lambda b, *ks: unary_union([PG(k).buffer(b) for k in ks]); body = U(.006, 'bumper_f', 'fender', 'door_f', 'door_r', 'quarter', 'bumper_r', 'hatch', 'valance', 'lip', 'sill', 'lamp_f', 'lamp_ro', 'lamp_ri').union(unary_union([Polygon(REG[k]).buffer(.01) for k in ('ug', 'mg', 'lg', 'fog')])).buffer(-.004).intersection(box(0, 0, L, 1.10)); body = Polygon(biggest(body).exterior).difference(unary_union([Polygon(RS.inv(b.mean(0) + (b - b.mean(0)) * 1.15)).buffer(.010) for b in (bw[0], bw[3], bw[7])]).convex_hull.intersection(PG('lamp_f').buffer(-.010))).difference(PG('dlo').buffer(-.01)).difference(PG('rearglass').buffer(-.01)).difference(box(1.30, 1.02, 1.75, 2)); ends = lambda q: (np.abs(q[:, 0]) < 1.5e-3) | (np.abs(q[:, 0] - L) < 1.5e-3)
        body = biggest(body); add(panel(on(body, open_=ends, holes=[np.array(q.coords)[:-1] for q in body.interiors]), tol=.014, emax=.42, h=.42, rings=FLAT, off=-.055, mat='trim', tint=.002, name='Shell', tie=True, creases=[(np.array([[4.30, z], [L, z]]), (0.,)) for z in (.500, .565)]))
        for nm, k, o in (('Hood_Back', 'hood', -.030), ('Roof_Back', 'roof', -.024)): add(panel(sp[k], poly=ring_(PG(k).buffer(.028).intersection(box(-9, -9, 9, 0))), tol=.010, emax=.45, h=.45, rings=FLAT, off=o, gap=0, mat='trim', tint=.002, name=nm))
        up = Polygon(PG('quarter').union(PG('dlo')).exterior).buffer(.012).intersection(box(1.3, .93, 5, 1.9)); add(panel(on(biggest(up), holes=[ring_(PG(k).buffer(.010)) for k in ('g_tri', 'g_fg', 'g_rg', 'g_qg')]), tol=.012, emax=.45, h=.45, rings=FLAT, mat='trim', tint=.002, off=-.018, name='Frame_Back'))
        for q in 'FR': add(liner(q, 11, 4, .006))
        add(floor(Polygon(body.exterior), (.010, .021) if near else (.007, .012)))
        # ── cabin ──
        for k, nm, m in (('sf', 'Seat', 1), ('sr', 'Rear', 1), ('sm', 'Middle', 0)):
            for part, a, b in (('cushion', 4, 7), ('back', 5, 8), ('head', 5, 6)):
                if near or m or part != 'cushion': G(f'{k}_{part}', a if near and k != 'sr' else a - 1, b if near and k != 'sr' else b - 2, 'seat', SEAT, name=f'{nm}_{part.title()}')
        G('dash', 5 if near else 4, 6 if near else 4, 'interior', .022, out='in:-1.4,0,1.6', name='Dash'); G('headliner', 6 if near else 4, 4 if near else 3, 'interior', LIGHT, out='in:-1.6,0,.8', name='Headlining')
        add(panel(on(biggest(up), holes=[ring_(PG(k).buffer(.010)) for k in ('g_tri', 'g_fg', 'g_rg', 'g_qg')]), tol=.012, emax=.45, h=.45, rings=FLAT, mat='interior', tint=LIGHT, off=-.024, flip=True, name='Frame_Inner'))
        k = int(np.abs(sp['card']['G'][:, 0, 0] + 1.58).argmin())
        for nm, su, nu in (('Trim_F', slice(0, k + 1), a_(6, 4)), ('Trim_R', slice(k, None), a_(5, 3))): G('card', nu, a_(5, 3), 'interior', .022, su=su, out='in:-1.4,0,.9', name=nm, mark=DOOR_L if nm[-1] == 'F' else 0)
        G('swheel', a_(12, 9), a_(4, 3), 'interior', .018, name='Wheel_Rim', out=None); G('console', a_(4, 3), 5, 'interior', .016, name='Console')
        if near:
            G('inmir', 4, 6, 'interior', .012, name='Room_Mirror'); G('binnacle', 3, 5, 'interior', .014, out='up', name='Binnacle')
            for i in range(4): G(f'swsp{i}', 2, 4, 'interior', .03 if i < 2 else .25, name=f'Wheel_Spoke{i}')
            q = np.array([(-.838, .37 + .066 * np.cos(t), .955 + .056 * np.sin(t)) for t in np.linspace(0, 2 * np.pi, 9)[:-1]]) ; q[:, 0] += (q[:, 2] - .955) * .5; add(raw('Wheel_Pad', 'interior', q, facing(q, [(0, i, i + 1) for i in range(1, 7)], np.tile([-1., 0, .4], (8, 1))), N=np.tile([-1., 0, .4], (8, 1)), mirror=False, tint=.02, flat=False))
            G('belt', 3, 3, 'interior', .03, name='Seat_Belt')
        add(raw('Carpet', 'interior', [(-.45, .70, .30), (-.45, 0, .30), (-2.62, 0, .30), (-2.62, .70, .30)], [(0, 1, 2, 3)], tint=.012)); add(raw('Parcel', 'interior', [(-2.44, .60, .80), (-2.44, 0, .80), (-3.08, 0, .82), (-3.08, .54, .82)], [(0, 1, 2, 3)], tint=.016))
        for p in out[-2:]:
            if p['N'][0, 2] < 0: p['N'] = -p['N']; p['F'] = p['F'][:, ::-1]
        return out + marks_(near, out)
    # ── wheel ──
    def inner(r, y, n):
        """the inner side of the wheel, closed: a plain dark disc, its rim hidden inside the tire"""
        t = np.linspace(0, 2 * np.pi, n, endpoint=False); return raw('Inner', 'trim', np.c_[r * np.cos(t), np.full(n, y), r * np.sin(t)], np.array([(0, i, i + 1) for i in range(1, n - 1)]), N=np.tile([0., -1, 0], (n, 1)), mirror=False, tint=.004, flat=False)

    def wheel(lod):
        out = []; add = lambda p: (out.append(p), p)[1]; seg = (38, 20, 12)[lod]; near = lod == 0; FACE = .0965        # where the rim's face lies, out from the middle of the tire
        half = {0: [(.2290, .0885), (.2360, .1010), (.2520, .1095), (.2700, .1117), (.2980, .1050), (.3160, .0905), (.3270, .0670)], 1: [(.2290, .0885), (.2480, .1080), (.2700, .1117), (.3110, .0960), (.3270, .0670)], 2: [(.2290, .0900), (.2720, .1117), (.3240, .0850), (.3240, -.1117)]}[lod]
        add(lathe((half + ([(q, -y) for q, y in half[::-1]] if lod < 2 else []))[::-1], seg, 'Tyre', 'tire', smooth=30 if lod == 0 else 45, tint=.014, chart='tyre'))
        if near: add(sidewall([('GRIPWELL CALAMITY', 0.), ('225/50 R17', np.pi)], .2775, half))        # a made-up brand, as on the other cars
        if lod == 2:        # only for the pictures of `check`: the game has one far wheel for every kind
            add(lathe([(.2322, .0895), (.216, .0900)][::-1], 12, 'Lip', 'rim', tint=ALLOY, smooth=80, flip=True)); r_ = .226; V = [(0., .080, 0.)]; F = []
            for c in np.radians(90 + 72 * np.arange(5)): V += [(.05 * np.cos(c + q), .081, .05 * np.sin(c + q)) for q in (-.63, .63)] + [(r_ * np.cos(c + q), .092, r_ * np.sin(c + q)) for q in (-.29, .29)]
            for i in range(5): b = 1 + 4 * i; F += [(0, b + 1, b), (b, b + 1, b + 3), (b, b + 3, b + 2)]
            N = np.tile([0., 1, 0], (len(V), 1)); V = np.array(V); add(raw('Spokes', 'rim', V, facing(V, F, N), N=N, mirror=False, tint=ALLOY, flat=False)); t = np.linspace(0, 2 * np.pi, 12, endpoint=False); q = np.c_[.27 * np.cos(t), np.full(12, .070), .27 * np.sin(t)]
            add(raw('Well', 'tire', q, [(0, i + 1, i) for i in range(1, 11)], N=np.tile([0., 1, 0], (12, 1)), mirror=False, tint=.02, flat=False)); add(inner(.318, -.1117, 12)); return out
        # the rim: its face, the ledge behind the ends of the spokes, the barrel
        add(lathe([(.2316, FACE - .0065), (.2302, FACE - .0004), (.2060, FACE - .0030), (.2045, FACE - .0130), (.1890, FACE - .0190), (.1885, FACE - .0330)] if near else [(.2310, FACE - .0040), (.2055, FACE - .0030), (.1890, FACE - .0190)], 40 if near else 20, 'Lip', 'rim', tint=ALLOY, smooth=50 if near else 30))
        add(lathe([(.1890, FACE - .0190), (.2030, .0365), (.2010, -.0300)] if near else [(.1890, FACE - .0190), (.2010, -.0300)], 20 if near else 12, 'Barrel', 'rim', tint=.20, smooth=60))
        # fifteen spokes: five to the middle, a pair along either side of each nut
        rays = [(np.radians(90 + 72 * i), None, 1) for i in range(5)] + [(np.radians(126 + 72 * i), None, k) for i in range(5) for k in (-1, 1)]; V, N, F = [], [], []
        for i, (a, _n, k) in enumerate(rays):
            e, l = np.array([np.cos(a), 0, np.sin(a)]), np.array([-np.sin(a), 0, np.cos(a)]); main = i < 5; o = lambda q: 0. if main else k * (.0244 + (q - .091) * .204); d = unit(e + l * (0. if main else k * .204)); w = np.cross([0., 1, 0], d); n0 = len(V)
            for q, hw, bw_, up, dn in (((.036 if main else .063), .0072, .0105, None, .026), (.2215, .0078, .0108, None, .024), (.2297, .0060, .0070, -.0008, .0040)):
                c = e * q + l * o(q); y = FACE + (np.interp(q, [.036, .2215], [-.0052, .0056]) if up is None else up)
                for x, dy, nr in ((-bw_, -dn, (-1., .12)), (-hw, 0., (-.42, .90)), (hw, 0., (.42, .90)), (bw_, -dn, (1., .12))): V.append(c + w * x + [0, y + dy, 0]); N.append(unit(w * nr[0] + np.array([0, nr[1], 0]) + (d * .5 if up is not None else 0)))
            for j in range(2):
                for m in range(3): a_, b_ = n0 + j * 4 + m, n0 + j * 4 + 4 + m; F += [(a_, a_ + 1, b_ + 1), (a_, b_ + 1, b_)] if near or j == 0 or m == 1 else []
        V, N = np.array(V), np.array(N); add(raw('Spokes', 'rim', V, facing(V, F, N), N=N, mirror=False, tint=ALLOY, flat=False))
        add(lathe([(.0915, FACE - .046), (.0915, FACE - .0215), (.0640, FACE - .0140), (.0440, FACE - .0064), (.0284, FACE - .0064)] if near else [(.0915, FACE - .0300), (.0915, FACE - .0215), (.0440, FACE - .0064), (.0284, FACE - .0064)], 20 if near else 10, 'Hub', 'rim', tint=ALLOY, smooth=60))
        add(lathe([(.0284, FACE - .0075), (.0268, FACE - .0052), (.0001, FACE - .0040)], 16 if near else 8, 'Cap', 'gloss', tint=(.006, .010, .030), smooth=80))        # plain, no mark on it
        for i in range(5):
            a = np.radians(126 + 72 * i); c = (.054 * np.cos(a), 0, .054 * np.sin(a))
            if near: add(lathe([(.0108, FACE - .0200), (.0102, FACE - .0050), (.0001, FACE - .0030)], 6, f'Lug_{i}', 'chrome', c=c, tint=.42, chart='Lug', smooth=50))
            else: t = np.linspace(0, 2 * np.pi, 5, endpoint=False); q = np.c_[c[0] + .0125 * np.cos(t), np.full(5, FACE - .0045), c[2] + .0125 * np.sin(t)]; N5 = np.tile([0., 1, 0], (5, 1)); add(raw(f'Lug_{i}', 'chrome', q, facing(q, [(0, 1, 2), (0, 2, 3), (0, 3, 4)], N5), N=N5, mirror=False, tint=.22, chart='Lug', flat=False))
        # what one sees between the spokes: disc, its middle, caliper, shield
        add(lathe([(.149, -.0265), (.149, -.0035), (.0800, -.0035)] if near else [(.149, -.0035), (.0800, -.0035)], 20 if near else 10, 'Disc', 'rim', tint=.30)); add(lathe([(.0825, -.0035), (.0800, .0215), (.0001, .0215)], 10 if near else 6, 'Hat', 'trim', tint=.075)); add(lathe([(.218, -.0290), (.0001, -.0300)], 14 if near else 9, 'Shield', 'trim', tint=.004))
        t = np.radians(172) + np.linspace(-.36, .36, 4 if near else 2); add(grid(np.array([[(q * np.cos(a), y, q * np.sin(a)) for q, y in ((.166, -.010), (.166, .024), (.158, .031), (.110, .031), (.098, .0))] for a in t]), 0, 0, iu=range(len(t)), iv=range(5) if near else (0, 1, 3, 4), name='Caliper', mat='trim', tint=.11, mirror=False, out=(0., -.03, 0)))
        add(inner(.2385, -.0885, 16 if near else 12)); return out

    # ── the phone level: closed skins cut into materials, no gaps, no cabin ──
    def far():
        out = []; add = lambda p: (out.extend(p) if isinstance(p, list) else out.append(p), p)[1]; ends = lambda q: (q[:, 0] < 1.5e-3) | (q[:, 0] > L - 1.5e-3); U = lambda b, *ks: unary_union([PG(k).buffer(b) for k in ks]); la = lambda k: Polygon(LA[k]).buffer(0); G_ = lambda k: across(Polygon(REG[k]).buffer(0)); from shapely.affinity import scale
        across = lambda q: unary_union([q, scale(q, -1, 1, origin=(0, 0)), scale(q, -1, 1, origin=(L, 0))]).buffer(.005).buffer(-.005)        # a shape and its mirror image are one across the car's middle
        side = ('bumper_f', 'fender', 'door_f', 'door_r', 'quarter', 'bumper_r', 'hatch', 'valance', 'lip', 'sill', 'lamp_f', 'lamp_ro', 'lamp_ri', 'dlo', 'rearglass'); whole = Polygon(biggest(unary_union([U(.012, *side)] + [G_(k).buffer(.012) for k in ('ug', 'mg', 'lg', 'fog')]).buffer(-.010).intersection(box(0, 0, L, 3))).exterior)
        lens = PG('lamp_f').buffer(.003); inn = lens.buffer(-.012); mg, ug = G_('mg'), G_('ug'); b = mg.bounds; bars = unary_union([box(-1, z - .013, 1, z + .013) for z in b[1] + (b[3] - b[1]) * np.array([.33, .70])]).intersection(mg.buffer(-.016)); tail = U(.004, 'lamp_ro', 'lamp_ri').buffer(-.001); white = unary_union([la('t_Wo'), la('t_Wi')]).buffer(.004).buffer(-.004); hot = unary_union([la('t_BL'), la('t_RR')]).buffer(.006).buffer(-.006)
        tips = lambda k, fl, g_=.001: Polygon((lambda q: q * [1, 1])(RS.inv(SM['marks'][k][0][::40] * [1, fl, 1]))).convex_hull.buffer(g_).simplify(.012)
        ri = Polygon(np.c_[L - np.array([0, .34, .442, .484, .478, .40, 0]), [1.103, 1.114, 1.158, 1.270, 1.385, 1.424, 1.428]]).intersection(PG('rearglass')); ri = across(ri)
        areas = [('HL_Bowl', la('h_frame').buffer(-.004).intersection(inn), 'lamp_head', (.86, .87, .88)), ('HL_Amber', unary_union([la('h_reflex'), la('h_ribs'), la('h_tip')]).buffer(.004).buffer(-.004).intersection(inn), 'lamp_ind', ORANGE), ('HL_Bezel', inn, 'trim', (.25, .26, .27)), ('Headlamp', lens, 'trim', .012),
                 ('Bars', bars, 'trim', (.50, .51, .52)), ('Grille', mg.buffer(-.004), 'trim', .010), ('Grille_Rim', mg.buffer(.010), 'trim', (.44, .45, .46)), ('Upper_Bar', ug.intersection(box(-1, .5 * (ug.bounds[1] + ug.bounds[3]) - .008, 1, .5 * (ug.bounds[1] + ug.bounds[3]) + .010)), 'trim', (.50, .51, .52)), ('Upper', ug.buffer(.002), 'trim', .010), ('Lower', G_('lg').buffer(.002), 'trim', .012), ('Fog', G_('fog'), 'trim', CLAD),
                 ('Tail_White', white.intersection(tail.buffer(-.006)), 'lamp_rev', (.62, .62, .62)), ('Tail_Hot', hot.intersection(tail.buffer(-.004)), 'lamp_brake', REDHOT), ('Tail', tail, 'lamp_tail', RED),
                 ('Rust', unary_union([tips('r_lr_seam', 1), tips('r_lf_seam', 1), tips('r_rr_lip', -1)]), 'trim', (.27, .135, .05)),
                 ('Lip', across(U(.004, 'valance', 'lip')), 'trim', LIP), ('Recess', across(REC), 'paint', None), ('Sill', U(.004, 'sill'), 'trim', .040)] + [('Glass_' + k, PG(k).buffer(-.002), 'glass', None) for k in ('g_tri', 'g_fg', 'g_rg', 'g_qg')] + [('Glass_Back', ri, 'glass', None), ('Band', unary_union([PG('dlo').buffer(.002), across(PG('rearglass').buffer(.012))]), 'trim', DULL)]
        rows = [SH, nose[nose[:, 0] > .30], cv(.004)[::2], np.array([(4.34, .565), (4.50, .545), (L, .532)]), np.array([(4.16, .645), (4.36, .632), (4.44, .620), (4.50, .598), (4.60, .578), (L, .570)])]
        F_ = dict(rings=FLAT, h=.42, emax=.60, tol=.0055, min_edge=.02, blur=.02, blurall=True, wide=.006); top = dict(F_, tol=.0068, gap=-.014)
        hood = add(panel(sp['hood'], mat='paint', name='Hood', **dict(top, blur=.06))); q = hood['V']; q = q[(q[:, 0] > .30) & (q[:, 1] > .05)]
        skin = add(regions(RS, whole, areas, ('paint', None), lines=rows, pts=None, h=.62, blur=.06, tol=.0135, emax=.8, open_=ends, name='Skin'))
        roof = add(panel(sp['roof'], mat='paint', name='Roof', **top)); ws = add(panel(sp['wsglass'], mat='glass', name='Windscreen', **dict(F_, gap=-.016, off=-.003))); sb = add(panel(sp['spoiler'], mat='paint', name='Spoiler', **dict(top, gap=-.006)))
        q = np.array([[(u_, v) for u_ in (0., .20, .372)] for v in (.758, .850)]); P = RS.ev(q[..., 0], q[..., 1]) - RS.normal(q[..., 0], q[..., 1]) * np.array([.020, .050])[:, None, None]; P[:, 0, 1] = 0; bk = dict(grid(P, 0, 0, iu=(0, 1), iv=range(3), name='Upper_Back', mat='trim', tint=.008, out='dir:1,0,0'), centre=True); add(bk)      # dark, on up under the edge of the hood
        tuck(hood, skin, .001); tuck(hood, [bk], .005, .10); tuck(roof, [ws], .001)
        for q in skin:
            if q['name'] == 'Recess': q['occ'] = np.where(q['V'][:, 2] > .86, .35, .72)       # in the shade of the strip above it
        # the roof's spoiler: a painted lip along its own back edge, black underneath as far as the glass, the third brake lamp in it
        V = sb['V']; xb = lambda y: PG('spoiler').intersection(LineString([(2.5, -y), (3.5, -y)])).bounds[2]; e = [i for i in range(len(V)) if V[i, 1] < .5744 and abs(-V[i, 0] - xb(max(V[i, 1], 1e-4))) < .012]; e = np.array(sorted(e, key=lambda i: V[i, 1])); top_ = V[e]; ys = top_[:, 1]
        g_ = np.stack([L - np.where(ys < .2, ys, .2 + (ys - .2) * .82), np.full(len(ys), 1.470)], -1); low_ = RS.ev(*g_.T) + [.03, 0, 0]; dn = np.interp(ys, [0, .45, .5745], [.036, .030, .012]); low1 = top_ + np.c_[dn * .22, 0 * dn, -dn]; k = len(e); up_, bk, un = np.tile([[-.5, 0, .85]], (k, 1)), np.tile([[-1., 0, -.1]], (k, 1)), np.tile([[0., 0, -1]], (k, 1))
        quad = lambda n: [f for i in range(n - 1) for f in ((i, i + 1, n + i + 1), (i, n + i + 1, n + i))]; low_[:, 1] = np.where(ys < 1e-5, 0, low_[:, 1])
        for nm, A, B, N, mt, t_ in (('Spoiler_Edge', top_, low1, np.r_[up_, bk], 'paint', None), ('Spoiler_Under', low1, low_, np.r_[un, un], 'trim', .008)): Q = np.r_[A, B]; add(dict(raw(nm, mt, Q, facing(Q, quad(k), unit(N)), N=unit(N), tint=t_, flat=False), centre=True))
        c = RS.ev(np.array([L]), np.array([1.475]))[0]; q = np.array([(xq, y, z) for (xq, z) in ((0, -.006), (.004, -.024)) for y in (-.155, .155)]) + [sb['V'][e[0], 0] - .006, 0, sb['V'][e[0], 2]]; N = np.tile([-1., 0, 0], (4, 1)); add(raw('CHMSL', 'lamp_brake', q, facing(q, [(0, 1, 3), (0, 3, 2)], N), N=N, mirror=False, tint=REDHOT, flat=False))
        # badges and plates; the plate has a dark rim, or a white car would swallow it
        for nm, S_, a, b in (('Badge_Front', OVAL_F, .094, .037), ('Badge_Rear', OVAL_R, .066, .027)): q = circle((0, 0), a, b, 8); V = np.r_[S_.ev(q[:, 0], q[:, 1]), [S_.c]] + S_.n * .010; N = np.repeat(S_.n[None], 9, 0); add(raw(nm, 'trim', V, facing(V, [(i, (i + 1) % 8, 8) for i in range(8)], N), N=N, mirror=False, tint=np.array([(.46, .47, .48)] * 8 + [(.0, .0, .0)]), flat=False))
        for nm, S_ in (('Plate_Rear', Plane(PLATE_R.c + PLATE_R.n * .026, (0, -1, 0), PLATE_R.n)), ('Plate_Front', PLATE_F)): q = np.array([(-.1525, -.076), (.1525, -.076), (.1525, .076), (-.1525, .076)]); V = np.r_[S_.ev(*(q * [1.10, 1.18]).T), S_.ev(*q.T)] + S_.n * .008; N = np.repeat(S_.n[None], 8, 0); add(raw(nm, 'trim', V, facing(V, [f for i in range(4) for j in [(i + 1) % 4] for f in ((i, j, 4 + j), (i, 4 + j, 4 + i))] + [(4, 5, 6), (4, 6, 7)], N), N=N, tint=np.array([(.02, .02, .022)] * 4 + [(.60, .61, .63)] * 4), mirror=False, flat=False))
        # the mirror: a closed six-cornered cup, painted above, black below, dark glass; its foot begins outside the inner door panel of the dashboard view
        M_ = sp['mirror']['G']; ix = [0, 10, 22, 32, 43, 54]; mid = M_[0].mean(0); V = np.r_[M_[0][ix], M_[13][ix], [M_[-1].mean(0)]]; o_ = unit((M_[0][ix] - mid) * [0, 1, 1]); N = np.r_[o_, unit(o_ + [.6, 0, 0]), [(1., 0, 0)]]
        for nm, k, mt, t_ in (('Mirror_Cap', (0, 1, 2), 'paint', None), ('Mirror_Body', (3, 4, 5), 'trim', CLAD)): add(raw(nm, mt, V, facing(V, [f for i in k for j in [(i + 1) % 6] for f in ((i, i + 6, j + 6), (i, j + 6, j), (i + 6, 12, j + 6))], N), N=N, tint=t_, flat=False))
        N = np.tile([-1., 0, 0], (13, 1)); add(raw('Mirror_Glass', 'chrome', V, facing(V, [(0, i, i + 1) for i in range(1, 5)], N), N=N, tint=.16, flat=False))
        V = np.array([(x_, y, z) for y, z0, z1 in ((.817, 1.004, 1.060), (.880, 1.018, 1.060)) for x_, z in ((-.650, z0), (-.770, z0), (-.710, z1))]); N = np.tile([(.8, 0, -.5), (-.8, 0, -.5), (0, 0, 1.)], (2, 1)); add(raw('Mirror_Foot', 'trim', V, facing(V, [f for i in range(3) for j in [(i + 1) % 3] for f in ((i, j, 3 + j), (i, 3 + j, 3 + i))], unit(N)), N=unit(N), tint=DULL, flat=False))
        add(grid(sp['aerial'], 2, 3, mat='trim', tint=RUBBER, name='Aerial'))
        # the wear marks, left side only: the dent's shade, the pale scrape over the plate, the sticker
        vs, ts = (.415, .462, .508, .556, .600), (-1.5, -.5, .35, 1.5); mid = lambda v: np.interp(v, [.40, .4635, .60], [4.380, 4.407, 4.382]); q = np.array([(mid(v) + t * (.036 if t < 0 else .066), v) for v in vs for t in ts]); n_ = RS.normal(*q.T); dp = np.linalg.norm(RS.ev(*q.T) - RD.ev(*q.T), axis=1); P, _n = lay(RS.ev(*q.T), n_, skin, .006); edge_ = np.array([(i in (0, 4)) or (j in (0, 3)) for i in range(5) for j in range(4)]); nd = evaluator(dict(S=RD, off=0.), None, .022)[1](q); N = np.where(edge_[:, None], n_, unit(n_ * .5 + nd * .5)); T_ = [f for i in range(4) for j in range(3) for f in ((i * 4 + j, i * 4 + j + 1, i * 4 + j + 5), (i * 4 + j, i * 4 + j + 5, i * 4 + j + 4))]
        d_ = raw('Dent', 'paint', P, facing(P, T_, N), N=N, mirror=False, flat=False); d_['occ'] = np.where(edge_, 1., 1 - .72 * np.clip(dp / .040, 0, 1)); add(d_)
        q = stain(['film', 'smear'], 1); import cv2
        w = biggest(shape(cv2.morphologyEx((cv2.GaussianBlur((q['lum'] * (q['lum'] > .10)).astype(np.float32), (0, 0), 5.) > .05).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8)), q, .004, 4e-4).buffer(.030).buffer(-.034)); lo_, hi_ = np.reshape(w.bounds, (2, 2))
        # (Two plain blotches inside that patch: with so few corners its own outline looked like a thing, an animal or a pistol.)
        for ring in (((0, .25), (.12, .60), (.24, .72), (.31, .50), (.20, .22), (.07, .08)), ((.31, .95), (.35, .60), (.50, .52), (.68, .62), (.82, .77), (.54, .88))):
            P_, T_ = cut([lo_ + np.array(ring) * (hi_ - lo_)]); uv = P_ / q['M']; V, N = lay(RS.ev(*uv.T), RS.normal(*uv.T), skin, .007); add(raw('Scrape', 'trim', V, facing(V, T_, N), N=N, mirror=False, tint=(.36, .36, .35), flat=False))
        uv = RS.inv(SM['marks']['st_card'][0]); a, b = uv.min(0), uv.max(0); q = np.array([(x, a[1] + (b[1] - a[1]) * y) for y in (0, .33, .33, .55, .55, 1) for x in (a[0], b[0])]); V, N = lay(RS.ev(*q.T), RS.normal(*q.T), skin, .007); add(raw('Sticker', 'trim', V, facing(V, [f for i in (0, 4, 8) for f in ((i, i + 1, i + 3), (i, i + 3, i + 2))], N), N=N, mirror=False, tint=np.array([(.55, .55, .53)] * 4 + [(.06, .19, .12)] * 4 + [(.42, .42, .40)] * 4), flat=False))
        # what keeps daylight out: arch linings, floor, dark walls behind the rear shoulders and the foot of the pillar
        for q in 'FR': add(liner(q, 7, 3, .004, 1.05, .008, at=(-17, 13, 55, 97, 139, 167, 197)))
        add(floor(whole))
        for p in out:       # mesh() puts the points on a grid of 1/1024 m: a sliver that becomes a line there goes
            q = np.round(p['V'] * 1024)[p['F']]; p['F'] = p['F'][np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > .5]
        return out
    return dict(level=level, wheel=wheel, far=far, SM=SM)


def colours(parts):
    """fills in the colour of anything left open (paint and glass are white: the game colours them)"""
    for p in parts:
        t = p['tint']; p['tint'] = np.broadcast_to(np.asarray(1. if t is None else t, float), (len(p['V']), 3)).copy()
    return parts


def source(p):
    """names of the detailed car's objects this small part stands for"""
    return TWIN.get(p['name'], ())


def weight(chart):
    """how sharp each panel is on the picture sheet, 1 = as the painted skin"""
    c = chart
    if c.startswith('Sticker'): return 6.
    if c.startswith(('Rust', 'Scrape', 'Chip')): return 2.6
    if c.startswith(('HL_', 'Headlamp', 'Tail_', 'Mirror_Turn', 'CHMSL')): return 1.9
    if c.startswith(('Glass', 'Windscreen', 'Hatch_Glass', 'Shell', 'Floor', 'Frame_Back', 'Frame_Inner', 'Hood_Back', 'Roof_Back', 'Headlining', 'Carpet', 'Parcel', 'Seat_Belt', 'Frit', 'Mirror_Glass', 'Fuel', 'Name', 'Plate', 'Badge', 'Grille_Ribs', 'Tunnel')): return .06
    if c.startswith(('Seat', 'Rear', 'Middle', 'Dash', 'Trim', 'Wheel_', 'Console', 'Room', 'Binnacle', 'Arch', 'RWiper', 'Aerial', 'Cowl')): return .45
    if c.startswith(('Frame', 'Sill', 'Bar', 'Slat', 'Upper', 'Grille', 'Lip', 'Valance')): return .8
    return 1.


def touch(ao, D):
    """what the bake cannot know: the pictures of the wear marks (the color is the lightest one, the picture darkens it), and the pale worn edges of the grey lip under the bumper"""
    from sheet import raster
    from scipy.ndimage import map_coordinates, distance_transform_edt
    from scipy.spatial import cKDTree
    n = len(ao)
    for p in D['levels'][0]:         # pressed lines: soft shade on the doors, and no black hair along the slot in the rear bumper (it would look like a stray dash on a white car)
        if p.get('side') == -1 or not p['name'].startswith(('Door_', 'Bumper_')): continue
        k = np.zeros((n, n), bool); k[raster(p, p['UV'][:, 0], n)[:2]] = True; w = np.clip((distance_transform_edt(k) - 3.5) / 8, 0, 1); ao[k] = (1 - (1 - .4 * w) * (1 - ao))[k] if p['name'].startswith('Door_') else np.maximum(ao, .72 * (w > .2))[k]
    lamps = [p for l in D['levels'][:2] for p in l if p['name'] in LAMPS and p.get('side') != -1]; free = np.ones((n, n), bool)
    for p in D['levels'][0]:
        if p.get('side') != -1 and p['mat'] != 'glass' and np.ptp(p['UV01'], 0).min() * n > 1: free[raster(p, p['UV'][:, 0], n)[:2]] = False
    for p in lamps:         # and three pixels round each, as far as no other part lies there
        r, c, _x = raster(p, p['UV'][:, 0], n)
        for i, j in np.ndindex(7, 7): y, x = np.clip(r + i - 3, 0, n - 1), np.clip(c + j - 3, 0, n - 1); k = free[y, x]; ao[y[k], x[k]] = LAMPS[p['name']]
    wave = lambda x, pitch, dark: dark + (1 - dark) * (.5 + .5 * np.cos(2 * np.pi * x / pitch))
    for p in lamps:         # and what is pressed into them: the bowl's facets, the beads of the bright strip, the ribs of the orange and red parts
        r, c, x = raster(p, p['V'][:, 0], n); y, z = (raster(p, p['V'][:, k], n)[2] for k in (1, 2)); v = LAMPS[p['name']]; q = np.stack([x, y, z], 1)
        if p['name'] == 'HL_Bowl':
            m = p['V'].mean(0); ax = np.linalg.svd(p['V'] - m)[2][2]; e = unit(np.cross(ax, [0, 0, 1.])); g = np.cross(ax, e); a, b = (q - m) @ e, (q - m) @ g; k = np.floor(np.arctan2(b, a) * 20 / (2 * np.pi)) + np.floor(np.hypot(a, b) / .017); v = np.where(k % 2 == 0, 1., .68)
        elif p['name'] == 'HL_Strip': v = v * wave(y - x * .3, .012, .55)
        elif p['name'] == 'HL_Amber_Ribs': v = v * wave(z, .0115, .42) * wave(x, .030, .75)
        elif p['name'] == 'HL_Amber': v = v * wave(z, .006, .93)
        elif p['name'] == 'HL_Pocket': v = np.where(z - .25 * x > np.median(z - .25 * x), .66, .96)
        elif p['name'].endswith('_Bulb'): v = v * wave(z, .008, .8) * wave(y, .008, .85)
        ao[r, c] = v
    for p in D['levels'][0]:
        if p['name'].startswith('Tail_') and p['name'].endswith(('_Reflex', '_Brake')) and p.get('side') != -1: r, c, z = raster(p, p['V'][:, 2], n); ao[r, c] = wave(z, .009, .70)
    for p in D['levels'][0]:
        q = p.get('pic')
        if q is None or p.get('side') == -1: continue
        im = q['img']; t = float(np.mean(p['tint'].max(0))); (r, c, x), (_r, _c, y) = (raster(p, p['UV'][:, k], n) for k in (0, 1)); w = (np.stack([y, x]) - q['lo'][::-1, None]) / (q['hi'] - q['lo'])[::-1, None] * (np.array(im.shape)[:, None] - 1)
        v = map_coordinates(im.astype(np.float32), w, order=1, mode='nearest'); ao[r, c] = np.clip((v / t - .22) / .78, 0, 1)
    for p in D['levels'][0]:
        if 'worn' not in p or p.get('side') == -1: continue
        P, C = p['worn']; tree = cKDTree(P); r, c, _x = raster(p, p['V'][:, 0], n); at = np.stack([raster(p, p['V'][:, k], n)[2] for k in range(3)], 1); d, i = tree.query(at, k=200); w = np.exp(-(d / .003) ** 2) * C[i, 3]; e = np.clip(w.sum(1) / np.exp(-(d / .003) ** 2).sum(1).clip(12., None) * .6, 0, .3); lum = (w * C[i, :3].mean(2)).sum(1) / w.sum(1).clip(1e-6, None)       # the mean of the marks about each pixel: the nearest one alone comes out as rows of dots
        ao[r, c] = np.clip(((LIP * (.22 + .78 * ao[r, c]) * (1 - e) + lum * e) / LIPTOP - .22) / .78, 0, 1)
    return ao


def waves(p):
    """what calm() found, at the points of this part (either side of the car)"""
    from scipy.spatial import cKDTree
    k = next((k for k, n in CALM.items() if p['name'].startswith(n)), None)
    if k is None or p['name'].startswith(NOTCALM): return None
    if k not in TREES: z = np.load(WAVES); TREES[k] = cKDTree(z[k + '|P']), z[k + '|D']
    t, D = TREES[k]; s = np.where(p['V'][:, 1] < 0, -1., 1.)[:, None] * [0, 1, 0] + [1, 0, 1]; d, i = t.query(p['V'] * s, k=4); w = 1 / (d + 1e-4); return (D[i] * (w / w.sum(1, keepdims=True))[..., None]).sum(1) * s


TREES = {}


def finish(D):
    """after the bake: the paint and the windows without the waves"""
    for ps in D['levels'] + [D['far']]:
        for p in ps:
            d = waves(p)
            if d is None: continue
            k = p['occ'] > .3; p['N'] = unit(p['N'] + d * k[:, None])
            if ps is D['far']: p['N'] = unit(np.round(p['N'] * 32))


def bumps(n, D):
    """the same waves out of the bump picture: what leans less than about 3 degrees on a painted part goes, more than 6 stays"""
    from sheet import raster
    v = n.astype(float) / 127.5 - 1; v /= np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-6); a = np.degrees(np.arccos(np.clip(v[..., 2], -1, 1))); t = np.clip((a - 2.5) / 3.5, 0, 1); f = t * t * (3 - 2 * t); on = np.zeros(a.shape, bool); size = len(n)
    for p in D['levels'][0]:
        if p['mat'] != 'paint' or p.get('side') == -1 or not p.get('cut'): continue
        r, c, x = raster(p, p['V'][:, 0], size); on[r, c] = True
        if p['name'] == 'Bumper_L': y, z = raster(p, p['V'][:, 1], size)[2], raster(p, p['V'][:, 2], size)[2]; k = (x > -3.52) & (x < -3.10) & (y > .45) & (z > .38) & (z < .64); on[r[k], c[k]] = False       # the dent keeps everything
    for p in D['levels'][0]:         # and no bump of the tail lamps and the fog lamp's hollow leans far enough for snow to lie on it (kit.shed has turned their points already)
        if p['name'].startswith(FLATTER) and p.get('side') != -1: r, c, _x = raster(p, p['V'][:, 0], size); l = np.hypot(v[r, c, 0], v[r, c, 1]); v[r, c, :2] *= np.minimum(1, np.sin(np.radians(5)) / np.maximum(l, 1e-6))[:, None]
    v[..., :2] *= np.where(on, f, 1.)[..., None]; v[..., 2] = np.sqrt(np.clip(1 - v[..., 0] ** 2 - v[..., 1] ** 2, 0, 1)); w = np.uint8(np.clip(np.round((v + 1) * 127.5), 0, 255)); w[a > 89] = n[a > 89]; return w


def marks(L):
    """where the glow of the lamps sits, left side"""
    at = lambda n: np.mean([p['V'].mean(0) for p in L[1] if p['name'] == n and not p.get('side')], 0) + LIFT; return dict(HEAD=at('HL_Bowl'), TAIL=at('Tail_Out_Brake'))
