# A real car, from its detailed Blender model into the game: public/models/<kind>.glb, <kind>_n.webp, <kind>_o.webp.
# The generic cars are drawn by cars.py; a real car has a recipe instead, realcars/<kind>.py. The written instructions for
# the next car are in the design folder, cars/RECIPE.md. Several steps, two programs:
#
#   python  tools/blender/realcars.py <kind> parts         lists what the detailed car is made of
#   python  tools/blender/realcars.py <kind> mesh          builds every level, packs the picture sheet -> <work>/<kind>.pkl
#   blender --factory-startup --python tools/blender/realcars.py -- <kind> bake
#                                                          bakes the two pictures from the detailed .blend (graphics card, about ten minutes)
#   python  tools/blender/realcars.py <kind> check         budgets, edge lengths, normals; quick pictures in <work>/look_*.jpg
#   python  tools/blender/realcars.py <kind> write         writes the three files into public/models (or CARS_OUT)
#   python  tools/blender/farpack.py                       gathers the far levels again (cars_far.glb, cars_far2.glb); no Blender needed
#   node    tools/assets/carsheet.mjs                      gathers the pictures again on the two shared sheets (cars_sheet_n, cars_sheet_o)
#
# python is one with numpy, scipy, shapely, numba, opencv, pillow and cloudpickle (the detailed car's own .venv has them).
# After a change to shapes only, `mesh --keep-sheet` keeps every panel where it was on the picture, so no new bake is needed.
import os, pickle, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, 'realcars'))
import numpy as np
MODELS = os.environ.get('CARS_OUT') or os.path.join(HERE, '..', '..', 'public', 'models')
DESIGN = os.environ.get('REALCARS_DESIGN', 'C:/Users/User/Claude Work/new-model-dec21/design/portcalamity/cars')      # <kind>/frozen, <kind>/work
WREP = 8        # repeats of the shared tire picture round the wheel, as in cars.py


def car(kind):
    import importlib
    return importlib.import_module(kind)


def work(kind, *f): return os.path.join(DESIGN, kind, 'work', *f)


# ── Step 1: shapes and the sheet ─────────────────────────────────────────────

def tire_uv(p, R, half, rr):
    """tires lie on the shared strip every kind uses (cars.py wheel_uv): tread and sidewall have their own bands"""
    V, F = p['V'], p['F']; r = np.hypot(V[:, 0], V[:, 2]); tread = r[F].mean(1) > R * .96; P, new, F2 = [], {}, np.zeros_like(F)
    for i, f in enumerate(F):
        for k, v in enumerate(f):
            q = (int(v), bool(tread[i]))
            if q not in new: new[q] = len(P); P.append(q)
            F2[i, k] = new[q]
    ix = np.array([q[0] for q in P]); tr = np.array([q[1] for q in P]); u = p['UV'][ix, 0] / np.ptp(p['UV'][:, 0]) * WREP
    v = np.where(tr, .02 + .68 * np.clip(V[ix, 1] / half * .5 + .5, 0, 1), .76 + .23 * np.clip((r[ix] - rr) / (R - rr), 0, 1))
    q = dict(p, V=V[ix], N=p['N'][ix], F=F2, occ=p['occ'][ix], tint=p['tint'][ix]); q['UV01'] = np.c_[u, v]; q['UV'] = q['UV01']; return q


def parts(kind):
    """every part of the detailed car: name, material, how it is made, its box in m (X forward from the front axle, Y left, Z up)"""
    import kit
    m = car(kind); from record import cached; os.makedirs(work(kind), exist_ok=True); sp, g = cached(os.path.join(DESIGN, m.BUILD), m.run, work(kind, 'spec.pkl'), m.KEEP)
    for n, s in sorted(sp.items(), key=lambda a: (a[1]['mat'], a[0])):
        V = kit.evaluator(s)[0](s['poly']) if s['kind'] == 'panel' else s['G'].reshape(-1, 3) if s['kind'] == 'grid' else s['V']; a, b = V.min(0), V.max(0)
        print(f"{s['mat']:14} {n:24} {s['kind']:5} {'x'.join(map(str, s['G'].shape[:2])) if s['kind'] == 'grid' else len(s['holes']) if s['kind'] == 'panel' else '':>9}  x {a[0]:6.2f} {b[0]:6.2f}  y {a[1]:5.2f} {b[1]:5.2f}  z {a[2]:4.2f} {b[2]:4.2f}{'' if s['mirror'] else '  one side only'}")


def mesh(kind, keep=False, same=False):
    import kit, sheet
    m = car(kind); os.makedirs(work(kind), exist_ok=True); from record import cached; shapes = work(kind, 'shapes.pkl'); out = work(kind, kind + '.pkl')
    if same: L, W, far = pickle.load(open(shapes, 'rb'))
    else:
        sp, g = cached(os.path.join(DESIGN, m.BUILD), m.run, work(kind, 'spec.pkl'), m.KEEP); R = m.recipe(sp, g)
        L = [m.colours(kit.both(R['level'](i))) for i in (0, 1)]; W = [m.colours(R['wheel'](i)) for i in range(3)]; far = m.colours(kit.both(R['far']())); pickle.dump((L, W, far), open(shapes, 'wb'))
    for ps in L + W[:2]: kit.sane(ps)
    kit.sane(far, .12); kit.sane(W[2], .12)
    plain = getattr(m, 'PLAIN', {})
    for ps in L:
        for p in ps:
            if p['name'] in plain: p['occ'] = np.full(len(p['V']), plain[p['name']])
    charts = sheet.fit_charts(L); old = pickle.load(open(out, 'rb')) if keep and os.path.exists(out) else None
    if old and set(charts) <= set(old['spots']): spots = old['spots']; print('sheet: kept')
    else: spots = sheet.pack(charts, m.weight)
    for ps in L: sheet.place(ps, spots)
    wheels = [dict(kit.moved(p, (np.eye(3) if s > 0 else np.diag([-1., -1., 1.]), np.array([x, s * m.TRACK / 2, m.RADIUS]))), side=0) for x in (0., -2 * m.BACK) for s in (1, -1) for p in W[2]]
    for p in far: p['V'] = np.round(p['V'] * 1024) / 1024       # a grid of 1 mm: the numbers that say where each part lies get short, and the phone downloads them all
    for p in far: f = p['V'][p['F']]; p['F'] = p['F'][np.linalg.norm(np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]), axis=1) > 1e-9]; kit.tidy(p)        # a few triangles are flat on that grid
    kit.shade_points(far, wheels)
    for p in far:                   # fewer different numbers pack smaller
        p['occ'] = np.round(p['occ'] * 8) / 8
        p['N'] = kit.unit(np.round(p['N'] * (32 if p['mat'] in ('paint', 'glass') else 12)))
    for i, ps in enumerate(W):
        kit.shade_points(ps, reach=.25, floor=.5, ground=False)
        if i == 2:
            for p in ps: p['occ'] = np.round(p['occ'] * 10) / 10
        W[i] = [tire_uv(p, m.RADIUS, m.TIRE / 2, m.RIM) if p['name'] == 'Tyre' else dict(p, UV01=np.tile([.5, .74], (len(p['V']), 1))) for p in ps]
    for p in far: p['UV01'] = np.zeros((len(p['V']), 2))
    for ps, solid in [(L[0], False), (L[1], False), (far, True)] + [(w, False) for w in W]:
        for p in ps:
            a = np.ones(len(p['V'])) if p['mat'] != 'glass' or solid else np.full(len(p['V']), min(.5 * p.get('alpha', 1.), 1.)); p['C'] = np.c_[(p['tint'] if p['mat'] not in ('paint', 'glass') else 1.) * p['occ'][:, None] * np.ones(3), a]
    # the bake runs in Blender, whose Python cannot read the recipe: hand over what it needs to know
    facts = dict(blend=m.BLEND, clear=m.CLEAR, skip=m.SKIP, twins={p['name']: tuple(m.source(p)) for ps in L for p in ps}, back=m.BACK, track=m.TRACK, radius=m.RADIUS, reach=getattr(m, 'REACH', []), plain=set(plain), turn=getattr(m, 'TURN', False), lean=getattr(m, 'LEAN', False), bare=getattr(m, 'BARE', False))
    pickle.dump(dict(levels=L, wheels=W, far=far, spots=spots, marks=m.marks(L), facts=facts), open(out, 'wb'))
    for n, ps in zip(('LOD0', 'LOD1', 'LOD2', 'WHEEL0', 'WHEEL1', 'WHEEL2'), L + [far] + W): print(n, *kit.count(ps))


# ── Step 2: the pictures, in Blender ─────────────────────────────────────────

def bake(kind):
    import bpy, math, mathutils, re, time
    import cars
    from mathutils import Matrix
    D = pickle.load(open(work(kind, kind + '.pkl'), 'rb')); m = D['facts']; twins = m['twins']; t0 = time.time(); sc = bpy.context.scene
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    with bpy.data.libraries.load(os.path.join(DESIGN, m['blend']), link=False) as (src, dst): dst.objects = [n for n in src.objects if not re.match(m['skip'], n)]
    high = {}; plain = bpy.data.materials.new('low')
    plain.use_nodes = True
    for o in dst.objects:
        if o is None or o.type != 'MESH' or not len(o.data.polygons): continue
        if any(s.material and s.material.name.split('.')[0] in m['clear'] for s in o.material_slots): bpy.data.objects.remove(o); continue
        if m.get('turn'): o.matrix_world = Matrix.Rotation(math.pi, 4, 'Z') @ o.matrix_world       # a detailed car that looks the other way
        sc.collection.objects.link(o); high.setdefault(o.name, []).append(o)
    print('detailed parts:', len(high), 'names', sum(map(len, high.values())), 'objects', sum(len(o.data.polygons) for q in high.values() for o in q), 'faces', flush=True)
    for q in high.values():         # only the left half has a place on the sheet, the right half shares it
        for o in q: o.parent = None

    def low(name, parts, shift=None):
        me = bpy.data.meshes.new(name); V = np.concatenate([p['V'] + (0 if shift is None else shift[p['name']]) for p in parts]); off = np.cumsum([0] + [len(p['V']) for p in parts[:-1]]); F = np.concatenate([p['F'] + o for p, o in zip(parts, off)])
        me.from_pydata(V.tolist(), [], F.tolist()); uv = me.uv_layers.new(name='UVMap'); U = np.concatenate([p['UV01'] for p in parts]).copy(); li = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', li); uv.data.foreach_set('uv', U[li].astype('f4').ravel())
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); N = np.concatenate([p['N'] for p in parts]); me.normals_split_custom_set_from_vertices(N.tolist()); me.materials.append(plain); me.update()
        ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); return ob
    sc = cars._bake_setup(.6)
    imgs = {}
    for k, c in (('n', (.5, .5, 1., 1.)), ('o', (1., 1., 1., 1.))): im = bpy.data.images.new(f'{kind}_{k}', 1024, 1024, alpha=False); im.generated_color = c; im.colorspace_settings.name = 'Non-Color'; imgs[k] = im
    # BAKE_STAGE splits the slow occlusion over turns of the machine: ao1 (first group), ao2 (the rest and the lone parts), n (normals); the occlusion picture is saved between them. Default: all in one go.
    ST = os.environ.get('BAKE_STAGE', 'all')
    if ST in ('ao2', 'n'): im = bpy.data.images.load(work(kind, f'{kind}_o.png')); im.colorspace_settings.name = 'Non-Color'; imgs['o'] = im
    b = sc.render.bake; b.use_selected_to_active = True; b.use_cage = False; b.margin = 3
    nt = plain.node_tree; tex = nt.nodes.new('ShaderNodeTexImage'); nt.nodes.active = tex; tex.select = True

    def run(ob, picks, img, typ, samples, ext, far_):
        for o in bpy.context.selected_objects: o.select_set(False)
        for o in picks: o.select_set(True)
        ob.select_set(True); bpy.context.view_layer.objects.active = ob; tex.image = img; sc.cycles.samples = samples; b.cage_extrusion = ext; b.max_ray_distance = far_; t = time.time()
        bpy.ops.object.bake(type=typ, normal_space='TANGENT', use_clear=False, margin=3, use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=far_); print(f'  {typ} {ob.name}: {time.time() - t:.0f} s', flush=True)
    done = set(); left = []; lone = []
    for lod in (0, 1):
        for p in D['levels'][lod]:
            if p.get('side') or p['mat'] == 'glass' or p['name'] in m['plain'] or p['chart'] in done and lod: continue
            (left if any(s in high for s in twins[p['name']]) else lone).append(p)
        done |= {p['chart'] for p in D['levels'][lod]}
    print('no detailed twin:', sorted({p['name'] for p in lone}), flush=True)
    # A part of the big car may be wound the other way, its faces looking into the car: Blender draws both sides, but the bake
    # of its occlusion comes out black. Each is held against the small part that stands for it, and turned round.
    turned = set(); mark = {}; bpy.context.view_layer.update()
    for p in left:
        f = p['V'][p['F']]; c = f.mean(1); n = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; k = np.unique(np.linspace(0, len(c) - 1, 60).astype(int))
        for s in twins[p['name']]:
            for o in high.get(s, []):
                w = o.matrix_world.copy(); back = w.inverted(); flip = -1 if w.determinant() < 0 else 1
                for i in k:
                    ok, at, face, _i = o.closest_point_on_mesh(back @ mathutils.Vector(c[i]), distance=.03)
                    if ok: mark.setdefault(o.data.name, []).append(flip * float(np.dot((w.to_3x3() @ face).normalized(), n[i])))
    for q in high.values():
        for o in q:
            v = np.array(mark.get(o.data.name, [])); v = v[abs(v) > .4]
            if len(v) and (v < 0).mean() > .7 and o.data.name not in turned: turned.add(o.data.name); o.data.flip_normals()
    print('turned round:', len(turned), sorted(turned), flush=True)
    if os.environ.get('BAKE_ONLY') == 'turned':         # a second bake of those parts alone, into the pictures there are
        left = [p for p in left if any(o.data.name in turned for s in twins[p['name']] for o in high.get(s, []))]; lone = []; print('only', sorted({p['name'] for p in left}), flush=True)
        for k in imgs: im = bpy.data.images.load(work(kind, f'{kind}_{k}.png')); im.colorspace_settings.name = 'Non-Color'; imgs[k] = im
    # Occlusion first, everything in its place. Then normals with every panel moved off on its own, so that no ray can
    # land on a neighbour.
    from mathutils import Vector
    obs = [o for q in high.values() for o in q]; bpy.ops.mesh.primitive_plane_add(size=60, location=(-1.3, 0, 0)); ground = bpy.context.object; wh = []
    for x in (0., -2 * m['back']):
        for s in (1, -1): o = low('wheel', [dict(p, UV01=p['UV01']) for p in D['wheels'][1]]) if not wh else wh[0].copy(); (sc.collection.objects.link(o) if wh else None); o.location = (x, s * m['track'] / 2, m['radius']); o.rotation_euler = (0, 0, 0 if s > 0 else np.pi); wh.append(o)
    solid = bpy.data.materials.new('solid'); slots = [(s, s.material) for o in obs for s in o.material_slots]        # glowing and see-through materials would color the occlusion
    for s, _ in slots: s.material = solid
    groups = {}
    for p in left: groups.setdefault(next(((e, f) for names, e, f in m['reach'] if p['name'].startswith(tuple(names))), None), []).append(p)
    for gi, (q, ps) in enumerate(groups.items()):
        if ST == 'all' or (ST == 'ao1' and gi == 0) or (ST == 'ao2' and gi > 0): a = low('occlusion', ps); run(a, [o for n in {n for p in ps for n in twins[p['name']]} for o in high.get(n, [])] if m.get('lean') else obs, imgs['o'], 'AO', int(os.environ.get('BAKE_AO', 192)), *(q or (.014, .045))); bpy.data.objects.remove(a)
    if lone and ST in ('all', 'ao2'): a = low('occlusion_lone', lone); b.use_selected_to_active = False; [o.select_set(False) for o in bpy.context.selected_objects]; a.select_set(True); bpy.context.view_layer.objects.active = a; tex.image = imgs['o']; bpy.ops.object.bake(type='AO', use_clear=False, margin=3, use_selected_to_active=False); bpy.data.objects.remove(a); b.use_selected_to_active = True
    if not m.get('bare'):           # BARE in the recipe: the normals come from the shapes alone. The paint's own flakes and orange peel are far too fine for this sheet and come out as roughness
        for s, q in slots: s.material = q
    for o in wh + [ground]: bpy.data.objects.remove(o)
    cell = {}; used = []
    for p in left: cell.setdefault(p['name'], np.array([0., 0., 0.]) + [12. * (len(cell) % 12), 12. * (len(cell) // 12), 0.])
    for p in {p['name']: p for p in left}.values():
        for s in twins[p['name']]:
            for o in high.get(s, []): q = o.copy(); sc.collection.objects.link(q); q.matrix_world.translation = o.matrix_world.translation + Vector(cell[p['name']]); used.append(q)
    for o in obs: o.hide_render = True
    for q, ps in (groups.items() if ST in ('all', 'n') else ()): a = low('normals', ps, cell); run(a, used, imgs['n'], 'NORMAL', 16, *(q or (.014, .05))); bpy.data.objects.remove(a)
    for k, im in imgs.items():
        if (k == 'o' and ST != 'n') or (k == 'n' and ST in ('all', 'n')): im.filepath_raw = work(kind, f'{kind}_{k}.png'); im.file_format = 'PNG'; im.save()
    print(f'BAKED {time.time() - t0:.0f} s', flush=True)


# ── Step 3: the files ────────────────────────────────────────────────────────

def finished(kind):
    """the packed car with what the recipe changes after the bake: parts moved a little (seats, to make room for a person), and
    parts no snow stays on (after the bake, or the bake would turn their normals back up)"""
    import kit
    m = car(kind); D = pickle.load(open(work(kind, kind + '.pkl'), 'rb')); shift, bare = getattr(m, 'SHIFT', {}), tuple(getattr(m, 'SNOWFREE', ()))
    if hasattr(m, 'finish'): m.finish(D)
    for L in D['levels'] + [D['far']]:
        for i, p in enumerate(L):
            if p['name'] in shift: p['V'] = p['V'] + np.array(shift[p['name']], float)
            if bare and p['name'].startswith(bare): L[i] = kit.sane([kit.shed(p)], .12 if L is D['far'] else .3)[0]
    return D


def write(kind):
    import sheet
    from PIL import Image
    m = car(kind); D = finished(kind); g = sheet.Glb(); os.makedirs(MODELS, exist_ok=True)
    for i in (0, 1): print(f'LOD{i}', *g.mesh(f'LOD{i}', D['levels'][i], m.BACK, marks=True))
    print('LOD2', *g.mesh('LOD2', D['far'], m.BACK, uv=False))
    # (Two wheels: the far level's is the game's own, one for every kind. wheel(2) only stands in for it in the pictures of check.)
    for i in (0, 1): print(f'WHEEL{i}', *g.mesh(f'WHEEL{i}', D['wheels'][i]))
    for n, q in D['marks'].items():
        x, y, z = sheet.to_game(np.array([q], float), m.BACK)[0]
        for s, k in (('L', 1), ('R', -1)): g.node(f'{n}_{s}', translation=[round(float(v), 3) for v in (k * x, y, z)])
    if hasattr(m, 'DRIVER'): g.node('SEAT', translation=list(m.DRIVER))
    size = g.write(os.path.join(MODELS, kind + '.glb')); print(kind + '.glb', size)
    if os.path.exists(work(kind, kind + '_n.png')):
        n = Image.open(work(kind, kind + '_n.png')).convert('RGB'); o = Image.open(work(kind, kind + '_o.png')).convert('L')
        n, o = sheet.clean(np.array(n), np.array(o, float) / 255, D['levels'], blot_=getattr(m, 'BLOT', .6)); o = m.touch(o, D) if hasattr(m, 'touch') else o; n = m.bumps(n, D) if hasattr(m, 'bumps') else n; n, o = m.repaint(n, o, D) if hasattr(m, 'repaint') else (n, o); n = sheet.smooth(n, [p for L in D['levels'] for p in L if p['name'].startswith(tuple(getattr(m, 'SMOOTH', ()))) and not p.get('side')]); n, o = Image.fromarray(n), Image.fromarray(np.uint8(np.clip(o, 0, 1) * 255 + .5))
        n.save(os.path.join(MODELS, kind + '_n.webp'), quality=90, method=6); o.convert('RGB').save(os.path.join(MODELS, kind + '_o.webp'), quality=80, method=6)
        print('pictures', os.path.getsize(os.path.join(MODELS, kind + '_n.webp')), os.path.getsize(os.path.join(MODELS, kind + '_o.webp')))


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]; kind, step = a[0], a[1]
    if step == 'parts': parts(kind)
    elif step == 'mesh': mesh(kind, '--keep-sheet' in a, '--same-shapes' in a)
    elif step == 'write': write(kind)
    elif step == 'check': from check import check; check(kind, finished(kind), work, car(kind))
    elif step == 'bake':
        import bpy
        sys.path.insert(0, HERE)

        def go():
            code = 0
            try:
                import cars
                with cars._ctx(): bake(kind)
            except Exception:
                import traceback; traceback.print_exc(); code = 1
            sys.stdout.flush(); sys.stderr.flush(); os._exit(code)
        bpy.app.timers.register(go, first_interval=1.)
