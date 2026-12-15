# Blender-native effects for the trailer shots: what the game export cannot carry (tools/trailer/PLAN.md).
#
#   vehicle lights   headlights, tail lights and police light bars on the cars the exporter recorded (anim.veh)
#   searchlight      the police helicopter's beam (anim.rec[].heli -> the player's car), visible in the night haze
#   fireworks        shells timed to the beat grid (anim.beats): rising tails, bursts of sparks with trails (geometry
#                    nodes, ballistic with drag, from Scene Time), a flash light per burst, smoke lit from inside
#   tornado          a rotating funnel volume with a dust skirt, a cloud ceiling, orbiting debris, lightning on the beats
#   puffs            soft noisy volumes: the falls' spray, the speedboat's wake spray, derby dust, breath
#
# Used by build_shot.py: fx.apply(shot_def, anim, L, cam_pts). A shot lists its effects in shots.json "fx".
# Game frame -> Blender: (x, y, z) -> (x, -z, y); a game heading h faces (sin h, cos h) in x, z.

import bpy, math, random
import numpy as np
from mathutils import Vector, Matrix, Euler
import look
from look import NB, sock, world_pos, make_box


def pt(v):
    return Vector((v[0], -v[2], v[1]))


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def fcurves_of(idb):
    act = idb.animation_data.action
    try:
        return list(act.fcurves)
    except Exception:
        return [fc for layer in act.layers for strip in layer.strips for cb in strip.channelbags for fc in cb.fcurves]


def key_series(ob, path, values, interp='LINEAR'):
    """values: (n, k) array -> keys on frames 1..n."""
    values = np.asarray(values, np.float32)
    if values.ndim == 1:
        values = values[:, None]
    n, k = values.shape
    for c in range(k):
        ob.keyframe_insert(path, index=c, frame=1) if k > 1 else ob.keyframe_insert(path, frame=1)
    for fc in [fc for fc in fcurves_of(ob) if fc.data_path == path]:
        c = fc.array_index
        fc.keyframe_points.clear(); fc.keyframe_points.add(n)
        co = np.empty(n * 2, np.float32); co[0::2] = np.arange(1, n + 1); co[1::2] = values[:, c]
        fc.keyframe_points.foreach_set('co', co)
        for kp in fc.keyframe_points:
            kp.interpolation = interp
        fc.update()


def key_vis(ob, vis):
    """vis: per-frame booleans -> keyed hide_render (and viewport)."""
    prev = None
    for f, v in enumerate(vis):
        if prev is None or bool(v) != prev:
            ob.hide_render = not bool(v); ob.keyframe_insert('hide_render', frame=f + 1)
            prev = bool(v)


def emit_mat(name, color, strength):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type == 'BSDF_PRINCIPLED':
            nt.nodes.remove(n)
    out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*color, 1); e.inputs['Strength'].default_value = strength
    nt.links.new(e.outputs[0], out.inputs['Surface'])
    return m


def blob(name, mat, radius=0.08, scale=(1, 1, 1)):
    import bmesh
    key = f'blob-{mat.name}'
    me = bpy.data.meshes.get(key)
    if me is None:
        me = bpy.data.meshes.new(key); bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0); bm.to_mesh(me); bm.free()
        me.materials.append(mat)
    ob = link(bpy.data.objects.new(name, me))
    ob.scale = (radius * scale[0], radius * scale[1], radius * scale[2])
    try:
        ob.visible_shadow = False
    except Exception:
        pass
    return ob


# ---------------------------------------------------------------------------------------------------------------------
# Tracks and rigs.

def vehicle_tracks(anim):
    tr = {}
    for f, lst in enumerate(anim.get('veh') or []):
        for v in lst:
            d = tr.setdefault(v[0], dict(kind=v[1], L=v[6], W=v[7], H=v[8], player=v[9], fr={}, moved=False))
            d['fr'][f] = (v[2], v[3], v[4], v[5])
            if v[10] > 0.6 or v[9]:
                d['moved'] = True
    return tr


def rig(name, fr, frames):
    """An empty that follows a recorded track: fr = {frame: (x, y, z, h)} in the game's frame. Local +Y is forward."""
    ob = link(bpy.data.objects.new(name, None)); ob.empty_display_size = 0.5
    have = sorted(fr)
    locs = np.zeros((frames, 3), np.float32); rz = np.zeros(frames, np.float64)
    for f in range(frames):
        g = min(have, key=lambda q: abs(q - f))
        x, y, z, h = fr[g]
        locs[f] = (x, -z, y); rz[f] = math.pi + h
    rz = np.unwrap(rz)
    ob.rotation_mode = 'XYZ'
    key_series(ob, 'location', locs)
    key_series(ob, 'rotation_euler', np.stack([np.zeros(frames), np.zeros(frames), rz], axis=1))
    if len(have) < frames:
        key_vis(ob, [f in fr for f in range(frames)])
    return ob


def child(ob, parent, loc, rot=(0, 0, 0)):
    ob.parent = parent; ob.location = loc; ob.rotation_euler = rot
    return ob


def car_lights(name, parent, d, head=True, power=1.0, frames=1, vis=None, night=True):
    L, W = d['L'], d['W']
    out = []
    if head:
        # Dec 15: the lamp a camera sees is the lens (a real headlamp's size, about 18 x 9 cm, glowing), never the
        # light's own tiny source: at 500 W in 6 cm that was thousands of times the scene and bloomed into a white disc
        # over half the frame (S12/S14/S15/S17). The light still lights the road; its glints come from the lens.
        lens = emit_mat('fx-headlamp', (1.0, 0.93, 0.80), 38.0) if night else emit_mat('fx-headlamp-day', (1.0, 0.93, 0.80), 220.0)
        for sx in (-1, 1):
            ld = bpy.data.lights.new(name + '-head', 'SPOT'); ld.energy = (420.0 if night else 500.0) * power; ld.spot_size = math.radians(60 if night else 72); ld.spot_blend = 0.6 if night else 0.55
            ld.shadow_soft_size = 0.06; ld.color = (1.0, 0.93, 0.82)
            lo = child(link(bpy.data.objects.new(name + '-head', ld)), parent, (sx * W * 0.33, L * 0.5 + (0.06 if night else 0.02), 0.66), (math.radians(84 if night else 86), 0, 0))
            try:
                if night:
                    lo.visible_camera = False; lo.visible_glossy = False
            except Exception:
                pass
            b = child(blob(name + '-lens', lens, 0.075, (1.2, 0.3, 0.6)) if night else blob(name + '-lens', lens, 0.085, (1.3, 0.35, 0.8)), parent, (sx * W * 0.33, L * 0.5 - 0.01, 0.66))
            out += [lo, b]
        red = emit_mat('fx-taillamp', (1.0, 0.03, 0.02), 30.0)
        for sx in (-1, 1):
            out.append(child(blob(name + '-tail', red, 0.07, (1.6, 0.3, 0.7)), parent, (sx * W * 0.34, -L * 0.5 + 0.01, 0.80)))
        pd = bpy.data.lights.new(name + '-tailglow', 'POINT'); pd.energy = 14.0 * power; pd.color = (1.0, 0.05, 0.03); pd.shadow_soft_size = 0.2
        tg_ = child(link(bpy.data.objects.new(name + '-tailglow', pd)), parent, (0, -L * 0.5 - 0.25, 0.8))
        try:
            if night:
                tg_.visible_camera = False; tg_.visible_glossy = False
        except Exception:
            pass
        out.append(tg_)
    if vis is not None:
        for o in out:
            key_vis(o, vis)
    return out


def light_bar(name, parent, d, frames, night, phase=0):
    """Police light bar: red and blue flashing in turn (three frames each), as emissive lenses and real lights."""
    H, W = d['H'], d['W']
    for k, (col, sx) in enumerate((((1.0, 0.02, 0.02), -1), ((0.03, 0.12, 1.0), 1))):
        m = emit_mat(f'fx-bar{k}', col, 400.0 if night < 0.5 else 70.0)
        b = child(blob(f'{name}-bar{k}', m, 0.11, (2.2, 1.0, 0.7)), parent, (sx * W * 0.2, -0.15, H + 0.06))
        pd = bpy.data.lights.new(f'{name}-bar{k}', 'POINT'); pd.energy = 900.0 + 700.0 * night; pd.color = col; pd.shadow_soft_size = 0.12
        lo = child(link(bpy.data.objects.new(f'{name}-barl{k}', pd)), parent, (sx * W * 0.2, -0.15, H + 0.22))
        if night >= 0.5:
            lo.visible_camera = False      # the lens is what the camera sees (Dec 15: no blown discs)
        vis = [((f + phase) // 3) % 2 == k for f in range(frames)]
        key_vis(b, vis); key_vis(lo, vis)


def vehicle_lights(anim, L, cam_pts, force=False, clear=0.0):
    frames = anim['frames']
    night = L.get('night', 0.0)
    tr = vehicle_tracks(anim)
    cops = set()
    for r in anim.get('rec') or []:
        for c in (r or {}).get('cops') or []:
            cops.add(c)
    cams = np.array(cam_pts, np.float32)
    n = 0
    for vid, d in tr.items():
        if d['kind'] in ('speedboat', 'jetski', 'train', 'bike', 'scooter'):
            continue
        # Near the camera at some point?
        near = False
        for f, (x, y, z, h) in d['fr'].items():
            c = cams[min(f, len(cams) - 1)]
            if (x - c[0]) ** 2 + (-z - c[1]) ** 2 < (120.0 if d['moved'] else 60.0) ** 2:
                near = True; break
        if not near:
            continue
        if clear > 0 and any((x - cams[min(f, len(cams) - 1)][0]) ** 2 + (-z - cams[min(f, len(cams) - 1)][1]) ** 2 < clear ** 2 for f, (x, y, z, h) in d['fr'].items()):
            continue          # drives through the lens: left out (build_shot.py drops its body the same way)
        is_cop = vid in cops or d['kind'] == 'cruiser'
        if not (night >= 0.3 or force or is_cop):
            continue
        # Parked cars are dark: only cars that drive (or wait in traffic, when the shot asks) have their lamps on.
        if not is_cop and not d['moved'] and not force:
            continue
        r = rig(f'veh{vid}', d['fr'], frames)
        vis = [f in d['fr'] for f in range(frames)] if len(d['fr']) < frames else None
        if night >= 0.3 or force:
            car_lights(f'veh{vid}', r, d, frames=frames, vis=vis, night=night >= 0.5)
        if is_cop:
            light_bar(f'veh{vid}', r, d, frames, night, phase=vid % 5)
        n += 1
    return n


def searchlight(anim, L):
    frames = anim['frames']
    rec = anim.get('rec') or []
    hp = [r.get('heli') for r in rec]
    if not any(hp):
        return False
    first = next(h for h in hp if h)
    locs = np.array([pt((h or first)[:3]) + Vector((0, 0, -1.2)) for h in hp], np.float32)
    ld = bpy.data.lights.new('searchlight', 'SPOT'); ld.energy = 1.5e5; ld.spot_size = math.radians(6.5); ld.spot_blend = 0.25
    ld.shadow_soft_size = 0.35; ld.color = (0.86, 0.92, 1.0)
    ob = link(bpy.data.objects.new('searchlight', ld))
    key_series(ob, 'location', locs)
    tg = link(bpy.data.objects.new('searchlight-aim', None))
    tl = np.array([pt(r['pl']) for r in rec], np.float32)
    f = np.arange(frames)
    tl[:, 0] += np.sin(f * 0.21) * 3.0 + np.sin(f * 0.07 + 1.0) * 2.0
    tl[:, 1] += np.cos(f * 0.17 + 0.5) * 3.0
    key_series(tg, 'location', tl)
    c = ob.constraints.new('TRACK_TO'); c.target = tg; c.track_axis = 'TRACK_NEGATIVE_Z'; c.up_axis = 'UP_Y'
    # The beam: a cone of thin haze along the light (the shot's haze is done in the compositor, so the beam has its own).
    import bmesh
    LEN = 140.0
    me = bpy.data.meshes.new('searchlight-beam'); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=LEN * math.tan(ld.spot_size * 0.5) * 1.25, radius2=0.5, depth=LEN)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, -LEN * 0.5 - 0.6)); bm.to_mesh(me); bm.free()
    beam = link(bpy.data.objects.new('searchlight-beam', me)); beam.parent = ob
    bmat = bpy.data.materials.new('searchlight-beam'); bmat.use_nodes = True
    bt = bmat.node_tree
    for n_ in list(bt.nodes):
        if n_.type == 'BSDF_PRINCIPLED':
            bt.nodes.remove(n_)
    bout = [n_ for n_ in bt.nodes if n_.type == 'OUTPUT_MATERIAL'][0]
    # Dec 15: the beam was a scattering volume lit only by a 6-degree spot; even at 128 spp the denoiser left it a
    # blotchy speckle (S15, first frame). An emitting haze shaped like the lit cone is noise-free and reads the same:
    # brightest at the lamp, fading down the beam, a little drifting dust.
    tcb = bt.nodes.new('ShaderNodeTexCoord'); spb = bt.nodes.new('ShaderNodeSeparateXYZ'); bt.links.new(tcb.outputs['Object'], spb.inputs[0])
    fd = bt.nodes.new('ShaderNodeMapRange'); bt.links.new(spb.outputs['Z'], fd.inputs['Value'])
    fd.inputs['From Min'].default_value = -LEN - 0.6; fd.inputs['From Max'].default_value = -0.6; fd.inputs['To Min'].default_value = 0.3; fd.inputs['To Max'].default_value = 1.0
    nzb = bt.nodes.new('ShaderNodeTexNoise'); nzb.inputs['Scale'].default_value = 0.08; nzb.inputs['Detail'].default_value = 3.0
    wcb = bt.nodes.new('ShaderNodeTexCoord'); bt.links.new(wcb.outputs['Object'], nzb.inputs['Vector'])
    dust = bt.nodes.new('ShaderNodeMapRange'); bt.links.new(nzb.outputs['Fac'], dust.inputs['Value']); dust.inputs['To Min'].default_value = 0.6; dust.inputs['To Max'].default_value = 1.25
    m1 = bt.nodes.new('ShaderNodeMath'); m1.operation = 'MULTIPLY'; bt.links.new(fd.outputs[0], m1.inputs[0]); bt.links.new(dust.outputs[0], m1.inputs[1])
    m2 = bt.nodes.new('ShaderNodeMath'); m2.operation = 'MULTIPLY'; bt.links.new(m1.outputs[0], m2.inputs[0]); m2.inputs[1].default_value = 0.022
    bv = bt.nodes.new('ShaderNodeEmission'); bv.inputs['Color'].default_value = (0.86, 0.92, 1.0, 1.0)
    bt.links.new(m2.outputs[0], bv.inputs['Strength'])
    bt.links.new(bv.outputs[0], bout.inputs['Volume'])
    me.materials.append(bmat)
    try:
        beam.visible_shadow = False
    except Exception:
        pass
    lens = blob('searchlight-lens', emit_mat('fx-search', (0.9, 0.95, 1.0), 4000.0), 0.3)
    lens.parent = ob; lens.location = (0, 0, 0.5)
    return True


# ---------------------------------------------------------------------------------------------------------------------
# Volumes.

def volume_material(name, color, density, noise_scale=0.4, speed=0.3, lo=0.35, hi=0.75, aniso=0.3, emission=None, falloff=True):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nb = NB(nt)
    out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    for n in list(nt.nodes):
        if n.type == 'BSDF_PRINCIPLED':
            nt.nodes.remove(n)
    tc = nb.n('ShaderNodeTexCoord')
    wd = nb.n('ShaderNodeValue'); wd.outputs[0].driver_add('default_value').driver.expression = f'frame / 24.0 * {speed}'
    nz = nb.maprange(nb.noise(world_pos(nb), scale=noise_scale, detail=2.0, rough=0.5, w=wd.outputs[0]), lo, hi, 0.0, 1.0, smooth=True)
    dens = nz
    if falloff:
        # Object coordinates of the unit box: -0.5..0.5; fade to nothing at the faces.
        ln = nb.n('ShaderNodeVectorMath', operation='LENGTH'); nb.link(tc.outputs['Object'], ln.inputs[0])
        dens = nb.math('MULTIPLY', nz, nb.maprange(ln.outputs['Value'], 0.12, 0.5, 1.0, 0.0, smooth=True))
    vol = nb.n('ShaderNodeVolumePrincipled')
    vol.inputs['Color'].default_value = (*color, 1); vol.inputs['Anisotropy'].default_value = aniso
    nb.link(nb.math('MULTIPLY', dens, density), vol.inputs['Density'])
    if emission:
        vol.inputs['Emission Color'].default_value = (*emission[:3], 1)
        nb.link(nb.math('MULTIPLY', dens, emission[3]), vol.inputs['Emission Strength'])
    nb.link(vol.outputs[0], out.inputs['Volume'])
    return m


def puff(name, loc, size, color=(1, 1, 1), density=0.1, noise_scale=0.4, speed=0.3, parent=None, **kw):
    ob = make_box(name, loc); ob.scale = size
    ob.data.materials.append(volume_material(name, color, density, noise_scale, speed, **kw))
    if parent is not None:
        ob.parent = parent
    return ob


# ---------------------------------------------------------------------------------------------------------------------
# Fireworks.

PALETTE = [(1.0, 0.10, 0.06), (1.0, 0.55, 0.12), (0.18, 1.0, 0.22), (0.22, 0.42, 1.0), (1.0, 0.18, 0.75), (1.0, 0.92, 0.78), (0.2, 0.95, 1.0), (1.0, 0.78, 0.25)]
G = 5.5       # effective gravity on sparks, m/s^2 (they are light and draggy)


def fireworks(anim, shells, smoke=None, strength=9.0):
    """shells: dicts with tb (burst time, game seconds from the shot's start), pos (game x, y, z), col (palette index),
    kind ('peony' | 'chrys' | 'willow' | 'palm'), n, speed, life, base (game x, y, z of the launcher).

    Dec 15 rebuild (the old cut had thin perfect rings that read as UI circles, and every flash light was a white disc):
    real aerial shells. Each star is a short chain of points drawn as a tapering tube (its trail); stars slow under drag
    and droop under gravity. Peony: coloured stars, short trails. Chrysanthemum: stars that leave long sparkling gold-white
    trails behind a coloured tip. Willow: long drooping gold trails that hang. Palm: a few thick comet arms. Every shell
    leaves falling glitter (twinkling sparks drifting down after the stars burn out) and a puff of smoke that the burst's
    own flash lights from inside."""
    ts = float(anim.get('timeScale') or 1.0)
    frames = anim['frames']
    rnd = random.Random(11)
    Bs, Vs, T0, LIFE, LAG, KD, COL, WID, DLY, TW = [], [], [], [], [], [], [], [], [], []
    edges = []
    lights = []

    def add(B, V, t0, life, kd, col, wid, tail, J=6, dly=0.0, tw=0.0):
        i0 = len(Bs)
        for j in range(J):
            Bs.append(B); Vs.append(V); T0.append(t0); LIFE.append(life); LAG.append(j * tail / (J - 1)); KD.append(kd)
            COL.append((*col, 1.0)); WID.append(wid); DLY.append(dly); TW.append(tw)
            if j:
                edges.append((i0 + j - 1, i0 + j))

    GOLD = (1.0, 0.66, 0.26)
    for s in shells:
        b = pt(s['pos']); col = PALETTE[s.get('col', 0) % len(PALETTE)]
        kind = s.get('kind', 'peony')
        if kind == 'ring':
            kind = 'chrys'
        n = s.get('n', 200); sp = s.get('speed', 46.0); life = s.get('life', 2.0)
        # The shell's climb: from the launcher to the burst, arriving with little speed left; a gold spark tail.
        base = pt(s.get('base', (s['pos'][0] * 0.6, 1.0, s['pos'][2])))
        h = max(5.0, b.z - base.z); rise = math.sqrt(2 * h / G)
        v0 = Vector(((b.x - base.x) / rise, (b.y - base.y) / rise, G * rise))
        add(tuple(base), tuple(v0), s['tb'] - rise, rise, 1e-4, GOLD, 0.16, 0.45, J=8, tw=0.6)
        if kind == 'palm':
            n_ = max(8, n // 22)
        elif kind == 'willow':
            n_ = int(n * 0.6)
        else:
            n_ = n
        # A burst is a sphere of stars thrown out at nearly one speed (the break), a little ragged.
        for k in range(n_):
            z = rnd.uniform(-1, 1); a = rnd.uniform(0, math.tau); rr = math.sqrt(1 - z * z)
            dvec = Vector((rr * math.cos(a), rr * math.sin(a), z))
            if kind == 'peony':
                v = dvec * sp * rnd.uniform(0.9, 1.06)
                c = col if rnd.random() > 0.25 else PALETTE[(s.get('col', 0) + 3) % len(PALETTE)]
                add(tuple(b), tuple(v), s['tb'], life * rnd.uniform(0.75, 1.0), 1.0, c, 0.24, 0.22, J=5, tw=0.08)
            elif kind == 'chrys':
                v = dvec * sp * rnd.uniform(0.92, 1.05)
                # Long sparkling trail: gold-white sparks behind a coloured tip (two chains: tip and trail).
                add(tuple(b), tuple(v), s['tb'], life * rnd.uniform(0.8, 1.0), 1.0, col, 0.2, 0.18, J=4)
                add(tuple(b), tuple(v), s['tb'] - 0.05, life * rnd.uniform(0.65, 0.85), 1.0, (1.0, 0.80, 0.52), 0.12, 0.75, J=9, tw=0.85)
            elif kind == 'willow':
                v = dvec * sp * 0.8 * rnd.uniform(0.85, 1.05)
                add(tuple(b), tuple(v), s['tb'], life * rnd.uniform(1.5, 1.9), 1.7, GOLD, 0.15, 1.1, J=10, tw=0.5)
            else:      # palm: a few heavy comets with thick trails
                v = dvec * sp * 0.9 * rnd.uniform(0.95, 1.05)
                v.z += sp * 0.25
                add(tuple(b), tuple(v), s['tb'], life * 1.25, 0.8, GOLD if rnd.random() < 0.5 else col, 0.42, 0.9, J=10, tw=0.3)
        # Falling glitter: when the stars burn out, sparks drift down twinkling.
        ng = int(n_ * (0.5 if kind != 'palm' else 4.0))
        for k in range(ng):
            z = rnd.uniform(-1, 1); a = rnd.uniform(0, math.tau); rr = math.sqrt(1 - z * z)
            dvec = Vector((rr * math.cos(a), rr * math.sin(a), z))
            v = dvec * sp * rnd.uniform(0.5, 0.95)
            add(tuple(b), tuple(v), s['tb'], life * rnd.uniform(1.5, 2.2), 1.6, (1.0, 0.86, 0.62), 0.09, 0.12, J=2, dly=life * rnd.uniform(0.45, 0.8), tw=1.0)
        lights.append((s['tb'], b, col, s.get('flash', 1.0) * (n / 200.0), sp))

    me = bpy.data.meshes.new('fireworks')
    nv = len(Bs)
    me.vertices.add(nv); me.edges.add(len(edges))
    me.vertices.foreach_set('co', np.array(Bs, np.float32).ravel())
    me.edges.foreach_set('vertices', np.array(edges, np.int32).ravel())
    for nm, typ, key, arr in (('B', 'FLOAT_VECTOR', 'vector', Bs), ('V', 'FLOAT_VECTOR', 'vector', Vs), ('t0', 'FLOAT', 'value', T0), ('life', 'FLOAT', 'value', LIFE),
                              ('lag', 'FLOAT', 'value', LAG), ('kd', 'FLOAT', 'value', KD), ('col', 'FLOAT_COLOR', 'color', COL), ('wid', 'FLOAT', 'value', WID),
                              ('dly', 'FLOAT', 'value', DLY), ('tw', 'FLOAT', 'value', TW)):
        a = me.attributes.new(nm, typ, 'POINT'); a.data.foreach_set(key, np.array(arr, np.float32).ravel())
    me.update()
    ob = link(bpy.data.objects.new('fireworks', me))
    gn = bpy.data.node_groups.new('fireworks-gn', 'GeometryNodeTree')
    gn.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    gn.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    nb = NB(gn, x=-1800)
    gi = nb.n('NodeGroupInput'); go = nb.n('NodeGroupOutput')

    def attr(nm, typ='FLOAT'):
        a = nb.n('GeometryNodeInputNamedAttribute', data_type=typ); a.inputs['Name'].default_value = nm
        return a.outputs['Attribute']
    tm = nb.n('GeometryNodeInputSceneTime')
    t = nb.math('MULTIPLY', nb.math('SUBTRACT', tm.outputs['Frame'], 1.0), ts / 24.0)
    age = nb.math('SUBTRACT', nb.math('SUBTRACT', t, attr('t0')), attr('lag'))
    agec = nb.math('MAXIMUM', age, 0.0)
    kd = attr('kd')
    e = nb.math('DIVIDE', nb.math('SUBTRACT', 1.0, nb.math('EXPONENT', nb.math('MULTIPLY', nb.math('MULTIPLY', kd, agec), -1.0))), kd)
    vs = nb.n('ShaderNodeVectorMath', operation='SCALE'); nb.link(attr('V', 'FLOAT_VECTOR'), vs.inputs[0]); nb.link(e, vs.inputs['Scale'])
    drop = nb.n('ShaderNodeCombineXYZ'); nb.link(nb.math('MULTIPLY', nb.math('MULTIPLY', agec, agec), -0.5 * G), drop.inputs['Z'])
    p1 = nb.n('ShaderNodeVectorMath', operation='ADD'); nb.link(attr('B', 'FLOAT_VECTOR'), p1.inputs[0]); nb.link(vs.outputs[0], p1.inputs[1])
    p2 = nb.n('ShaderNodeVectorMath', operation='ADD'); nb.link(p1.outputs[0], p2.inputs[0]); nb.link(drop.outputs[0], p2.inputs[1])
    setp = nb.n('GeometryNodeSetPosition'); nb.link(gi.outputs[0], setp.inputs['Geometry']); nb.link(p2.outputs[0], setp.inputs['Position'])
    life = attr('life')
    fade = nb.math('POWER', nb.math('SUBTRACT', 1.0, nb.math('DIVIDE', agec, life), clamp=True), 1.3)
    lagk = nb.maprange(attr('lag'), 0.0, 1.0, 1.0, 0.12)
    # Glitter is dark until its delay; twinkle: a share of the sparks blink off each frame (per point, per frame).
    on = nb.math('GREATER_THAN', age, attr('dly'))
    rv = nb.n('FunctionNodeRandomValue', data_type='FLOAT')
    idn = nb.n('GeometryNodeInputIndex'); nb.link(idn.outputs[0], rv.inputs['ID'])
    try:
        nb.link(tm.outputs['Frame'], rv.inputs['Seed'])
    except Exception:
        pass
    blink = nb.mixf(attr('tw'), 1.0, nb.math('ADD', 0.08, nb.math('MULTIPLY', nb.math('GREATER_THAN', sock(rv.outputs, 'Value', 'VALUE'), 0.5), 1.4)))
    glow = nb.math('MULTIPLY', nb.math('MULTIPLY', nb.math('MULTIPLY', fade, lagk), nb.math('GREATER_THAN', age, 0.0)), nb.math('MULTIPLY', on, blink))
    st = nb.n('GeometryNodeStoreNamedAttribute', data_type='FLOAT', domain='POINT'); st.inputs['Name'].default_value = 'glow'
    nb.link(setp.outputs[0], st.inputs['Geometry']); nb.link(glow, st.inputs['Value'])
    # Hot only in the first instant after the break (white), coloured after.
    hotv = nb.math('POWER', nb.math('SUBTRACT', 1.0, nb.math('DIVIDE', agec, 0.18), clamp=True), 2.0)
    st2 = nb.n('GeometryNodeStoreNamedAttribute', data_type='FLOAT', domain='POINT'); st2.inputs['Name'].default_value = 'hot'
    nb.link(st.outputs[0], st2.inputs['Geometry']); nb.link(hotv, st2.inputs['Value'])
    # Sparks not yet born or burnt out are NOT deleted: a vertex count that changes inside the shutter makes motion
    # blur pair the wrong vertices (one frame smeared across the sky). They shrink to nothing instead.
    alive = nb.math('MULTIPLY', nb.math('MULTIPLY', nb.math('GREATER_THAN', age, 0.0), nb.math('LESS_THAN', age, life)), on)
    m2c = nb.n('GeometryNodeMeshToCurve'); nb.link(st2.outputs[0], m2c.inputs['Mesh'])
    rad = nb.math('MULTIPLY', nb.math('MULTIPLY', attr('wid'), nb.math('ADD', 0.3, nb.math('MULTIPLY', nb.math('MINIMUM', glow, 1.0), 0.7))), alive)
    setr = nb.n('GeometryNodeSetCurveRadius'); nb.link(m2c.outputs[0], setr.inputs['Curve']); nb.link(rad, setr.inputs['Radius'])
    circ = nb.n('GeometryNodeCurvePrimitiveCircle'); circ.inputs['Resolution'].default_value = 4; circ.inputs['Radius'].default_value = 1.0
    c2m = nb.n('GeometryNodeCurveToMesh'); nb.link(setr.outputs[0], c2m.inputs['Curve']); nb.link(circ.outputs['Curve'], c2m.inputs['Profile Curve'])
    try:
        nb.link(rad, c2m.inputs['Scale'])
    except Exception:
        pass
    mat = bpy.data.materials.new('fireworks'); mat.use_nodes = True
    mt = mat.node_tree; mnb = NB(mt)
    for n in list(mt.nodes):
        if n.type == 'BSDF_PRINCIPLED':
            mt.nodes.remove(n)
    out = [n for n in mt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    em = mnb.n('ShaderNodeEmission')
    ca = mnb.n('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name='col')
    ga = mnb.n('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name='glow')
    ha = mnb.n('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name='hot')
    hot = mnb.mixc(mnb.math('MULTIPLY', ha.outputs['Fac'], 0.85), ca.outputs['Color'], (1, 0.95, 0.85, 1))
    mnb.link(hot, em.inputs['Color'])
    mnb.link(mnb.math('MULTIPLY', ga.outputs['Fac'], mnb.math('ADD', strength, mnb.math('MULTIPLY', ha.outputs['Fac'], strength * 0.8))), em.inputs['Strength'])
    mnb.link(em.outputs[0], out.inputs['Surface'])
    setm = nb.n('GeometryNodeSetMaterial'); nb.link(c2m.outputs[0], setm.inputs['Geometry']); setm.inputs['Material'].default_value = mat
    nb.link(setm.outputs[0], go.inputs[0])
    mod = ob.modifiers.new('fw', 'NODES'); mod.node_group = gn
    ob.data.materials.append(mat)
    try:
        ob.visible_shadow = False
    except Exception:
        pass
    # A flash of coloured light per burst: lights the water, the smoke from inside, the crowd's faces. The camera
    # never sees the light itself (the old cut: a 14 m white disc per burst, and its reflection a white column).
    smk = None
    if smoke is None or smoke.get('puffs', True):
        smk = volume_material('fw-smoke-puff', (0.62, 0.62, 0.66), 1.0, noise_scale=0.05, speed=0.08, lo=0.38, hi=0.8, aniso=0.35)
        # Each puff's density is keyed per shell through the object's colour alpha (Object Info > Alpha).
        snt = smk.node_tree
        vol = [n_ for n_ in snt.nodes if n_.type == 'PRINCIPLED_VOLUME'][0]
        src = vol.inputs['Density'].links[0].from_socket
        oi = snt.nodes.new('ShaderNodeObjectInfo')
        mul = snt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
        snt.links.new(src, mul.inputs[0]); snt.links.new(oi.outputs['Alpha'], mul.inputs[1]); snt.links.new(mul.outputs[0], vol.inputs['Density'])
    for k, (tb, b, col, pw, sp) in enumerate(lights):
        f0 = tb / ts * 24.0 + 1.0
        if f0 > frames + 2:
            continue
        ld = bpy.data.lights.new(f'fw-flash{k}', 'POINT'); ld.color = tuple(0.35 + 0.65 * c for c in col); ld.shadow_soft_size = 6.0
        lo = link(bpy.data.objects.new(f'fw-flash{k}', ld)); lo.location = b
        try:
            lo.visible_camera = False; lo.visible_glossy = False
        except Exception:
            pass
        E0 = 1.6e5 * pw * min(1.0, 2.5 / math.sqrt(len(lights)))
        for f in range(1, frames + 1):
            a = (f - f0) / 24.0 * ts
            e_ = 0.0 if a < -0.02 else E0 * (0.25 + 0.75 * math.exp(-a * 4.0)) * math.exp(-a * 0.9) * (1.0 if a > 0.04 else 0.5)
            ld.energy = e_; ld.keyframe_insert('energy', frame=f)
        if smk is not None:
            # The smoke a shell leaves: a ragged puff the size of the burst, growing and drifting downwind.
            R = sp * 1.2
            pu = make_box(f'fw-puff{k}', b); pu.data.materials.append(smk)
            for f in range(1, frames + 1):
                a = (f - f0) / 24.0 * ts
                g = 0.0 if a < 0.0 else min(1.0, a / 0.5)
                pu.scale = (R * (1.2 + 0.5 * g),) * 3
                pu.location = (b.x + 2.5 * max(a, 0.0), b.y + 0.8 * max(a, 0.0), b.z - 1.5 * max(a, 0.0))
                pu.color = (1, 1, 1, 0.006 * g * math.exp(-max(a, 0.0) * 0.12) * (smoke or {}).get('puff_k', 1.0))
                pu.keyframe_insert('scale', frame=f); pu.keyframe_insert('location', frame=f); pu.keyframe_insert('color', frame=f)
            try:
                pu.visible_shadow = False
            except Exception:
                pass
    if smoke and smoke.get('density', 0) > 0:
        c = pt(smoke['pos'])
        sm = make_box('fw-smoke', c); sm.scale = tuple(smoke.get('size', (420, 160, 150)))
        sm.data.materials.append(volume_material('fw-smoke', (0.75, 0.75, 0.8), smoke.get('density', 0.012), noise_scale=0.012, speed=0.05, lo=0.3, hi=0.8, aniso=0.2))
    return nv


def show(beats, mode, ts=1.0):
    """The shell lists of the three fireworks shots, on the shot's beats (seconds from the cut, in film time)."""
    rnd = random.Random(5)
    S = []
    b = [x * ts for x in beats]      # game seconds
    kinds = ['peony', 'chrys', 'peony', 'willow', 'chrys', 'palm']
    if mode == 'first':
        # The first shells climb from the barge: a burst on each beat after the cut, tails rising between them.
        for k, tb in enumerate(b[1:] + [b[-1] + 0.5, b[-1] + 1.0]):
            S.append(dict(tb=tb, pos=(-40 + (k * 53) % 90, 62 + (k % 3) * 14, 800 + (k % 2) * 25), col=[5, 0, 3, 2, 4, 1][k % 6], kind=['chrys', 'peony', 'willow', 'peony', 'chrys', 'palm'][k % 6], n=220, speed=42, life=2.2))
        return S, dict(pos=(0, 70, 810), size=(420, 160, 150), density=0.0)
    if mode == 'drop':
        # Quarter speed: bursts already blooming behind the car as the shot opens, one more on each beat.
        c = (608, 0, 426)
        for k, tb in enumerate([-0.22, -0.1, -0.05] + b[1:]):
            S.append(dict(tb=tb, pos=(c[0] - 55 + k * 26 + rnd.uniform(-6, 6), 72 + (k % 3) * 20, c[2] - 18 + ((k * 37) % 5 - 2) * 16), col=[1, 4, 6, 0, 2, 3, 5][k % 7], kind=['peony', 'chrys', 'willow', 'peony', 'chrys'][k % 5], n=260, speed=44, life=2.4,
                          base=(c[0] - 40 + k * 20, 0, c[2] + 120), flash=0.1))
        return S, dict(pos=(608, 80, 426), size=(320, 240, 140), density=0.0)
    # finale: a volley on every beat, bigger each time, and a wall of willows to end on.
    for k, tb in enumerate(b[1:] + [b[-1] + 0.26]):
        vol = 3 + k
        for j in range(vol):
            S.append(dict(tb=tb + rnd.uniform(-0.03, 0.05) + (j % 2) * 0.12, pos=(-150 + (j + 0.5) * 300 / vol + rnd.uniform(-14, 14), 64 + ((j * 7 + k * 3) % 5) * 15, 790 + rnd.uniform(-30, 40)),
                          col=(k * 2 + j) % 8, kind=kinds[(k + j) % len(kinds)], n=230, speed=40 + ((j + k) % 3) * 6, life=2.3))
    # Shells already in the air as the shot opens.
    for j in range(4):
        S.append(dict(tb=-0.25 - j * 0.12, pos=(-120 + j * 80, 70 + (j % 2) * 30, 800), col=(j * 3 + 1) % 8, kind=kinds[j % len(kinds)], n=230, speed=44, life=2.4))
    return S, dict(pos=(0, 80, 810), size=(560, 190, 190), density=0.0012)


# ---------------------------------------------------------------------------------------------------------------------
# Tornado.

def tornado(anim, L, cam_pts, height=260.0):
    frames = anim['frames']
    rec = anim.get('rec') or []
    tw = [r.get('tw') for r in rec if r and r.get('tw')]
    if not tw:
        return False
    locs = np.array([pt(p) for p in tw], np.float32)
    if len(locs) < frames:
        locs = np.concatenate([locs, np.repeat(locs[-1:], frames - len(locs), axis=0)])
    root = link(bpy.data.objects.new('tornado', None))
    key_series(root, 'location', locs)
    gz = float(locs[0][2])
    # The funnel: a volume in a cylinder; density from the distance to a wobbling axis against a radius profile.
    import bmesh
    me = bpy.data.meshes.new('funnel'); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=170.0, radius2=170.0, depth=height)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, height * 0.5)); bm.to_mesh(me); bm.free()
    fo = link(bpy.data.objects.new('funnel', me)); fo.parent = root
    m = bpy.data.materials.new('funnel'); m.use_nodes = True
    nt = m.node_tree; nb = NB(nt)
    out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    for n in list(nt.nodes):
        if n.type == 'BSDF_PRINCIPLED':
            nt.nodes.remove(n)
    tc = nb.n('ShaderNodeTexCoord')
    sp = nb.n('ShaderNodeSeparateXYZ'); nb.link(tc.outputs['Object'], sp.inputs[0])
    z = sp.outputs['Z']
    zt = nb.math('DIVIDE', z, height)
    tdrv = nb.n('ShaderNodeValue'); tdrv.outputs[0].driver_add('default_value').driver.expression = 'frame / 24.0'
    tt = tdrv.outputs[0]
    # The axis leans and snakes with height.
    ax = nb.math('MULTIPLY', nb.math('SINE', nb.math('ADD', nb.math('MULTIPLY', z, 0.021), nb.math('MULTIPLY', tt, 0.9))), nb.math('ADD', 3.0, nb.math('MULTIPLY', zt, 16.0)))
    ay = nb.math('MULTIPLY', nb.math('SINE', nb.math('ADD', nb.math('MULTIPLY', z, 0.017), nb.math('ADD', nb.math('MULTIPLY', tt, 0.7), 1.7))), nb.math('ADD', 3.0, nb.math('MULTIPLY', zt, 12.0)))
    dx = nb.math('SUBTRACT', sp.outputs['X'], ax); dy = nb.math('SUBTRACT', sp.outputs['Y'], ay)
    rr = nb.math('SQRT', nb.math('ADD', nb.math('MULTIPLY', dx, dx), nb.math('MULTIPLY', dy, dy)))
    # Radius: a rope near the ground, widening, flaring into the wall cloud at the top.
    R = nb.math('ADD', nb.math('ADD', 8.0, nb.math('MULTIPLY', zt, 30.0)), nb.math('MULTIPLY', nb.math('POWER', zt, 4.0), 75.0))
    # Swirl: the noise is sampled in coordinates rotated about the axis, faster near the core.
    ang = nb.math('ADD', nb.math('MULTIPLY', tt, -2.6), nb.math('MULTIPLY', z, 0.035))
    rot = nb.n('ShaderNodeVectorRotate', rotation_type='Z_AXIS'); nb.link(tc.outputs['Object'], rot.inputs['Vector']); nb.link(ang, rot.inputs['Angle'])
    mp = nb.n('ShaderNodeMapping'); nb.link(rot.outputs[0], mp.inputs['Vector']); mp.inputs['Scale'].default_value = (1.0, 1.0, 0.35)
    rise = nb.n('ShaderNodeCombineXYZ'); nb.link(nb.math('MULTIPLY', tt, -5.0), rise.inputs['Z']); nb.link(rise.outputs[0], mp.inputs['Location'])
    nz = nb.noise(mp.outputs[0], scale=0.022, detail=3.0, rough=0.5)
    edge = nb.math('MULTIPLY', R, nb.maprange(nz, 0.25, 0.75, 0.75, 1.3))
    core = nb.maprange(nb.math('DIVIDE', rr, edge), 0.45, 1.0, 1.0, 0.0, smooth=True)
    # Dust skirt at the foot: wide, low, ragged.
    skirt = nb.math('MULTIPLY', nb.math('MULTIPLY', nb.maprange(z, 0.0, 26.0, 1.0, 0.0, smooth=True), nb.maprange(rr, 12.0, 62.0, 1.0, 0.0, smooth=True)), nb.maprange(nz, 0.35, 0.7, 0.0, 0.5, smooth=True))
    dens = nb.math('ADD', nb.math('MULTIPLY', core, 0.035), nb.math('MULTIPLY', skirt, 0.03))
    # Mostly absorption (a dark column against the pale sky), with a little scattering so the flashes light it.
    va = nb.n('ShaderNodeVolumeAbsorption'); va.inputs['Color'].default_value = (0.02, 0.022, 0.024, 1)
    nb.link(nb.math('MULTIPLY', dens, 1.6), va.inputs['Density'])
    vs_ = nb.n('ShaderNodeVolumeScatter'); vs_.inputs['Color'].default_value = (0.5, 0.5, 0.5, 1)
    nb.link(nb.math('MULTIPLY', dens, 0.25), vs_.inputs['Density'])
    addv = nb.n('ShaderNodeAddShader'); nb.link(va.outputs[0], addv.inputs[0]); nb.link(vs_.outputs[0], addv.inputs[1])
    nb.link(addv.outputs[0], out.inputs['Volume'])
    me.materials.append(m)
    # The ceiling: a low mottled cloud deck the funnel hangs from (a plane that glows faintly, as an overcast does).
    pm = bpy.data.meshes.new('ceiling'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=7000.0); bm.to_mesh(pm); bm.free()
    co = link(bpy.data.objects.new('ceiling', pm)); co.location = (float(locs[0][0]), float(locs[0][1]), gz + height - 6.0)
    cm = bpy.data.materials.new('ceiling'); cm.use_nodes = True
    ct = cm.node_tree; cnb = NB(ct)
    for n in list(ct.nodes):
        if n.type == 'BSDF_PRINCIPLED':
            ct.nodes.remove(n)
    cout = [n for n in ct.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    wp = world_pos(cnb)
    cd = cnb.n('ShaderNodeValue'); cd.outputs[0].driver_add('default_value').driver.expression = 'frame / 24.0 * 0.04'
    big = cnb.noise(wp, scale=0.0022, detail=7.0, rough=0.62, w=cd.outputs[0])
    # Darker toward the funnel (the wall cloud), paler away from it.
    dv = cnb.n('ShaderNodeVectorMath', operation='DISTANCE'); cnb.link(wp, dv.inputs[0]); dv.inputs[1].default_value = co.location
    wall = cnb.maprange(dv.outputs['Value'], 120.0, 1500.0, 0.25, 1.0, smooth=True)
    lum = cnb.math('MULTIPLY', cnb.maprange(big, 0.3, 0.72, 0.25, 1.0, smooth=True), wall)
    cc = cnb.mixc(lum, (0.035, 0.04, 0.042, 1), (0.36, 0.40, 0.39, 1))
    ce = cnb.n('ShaderNodeEmission'); cnb.link(cc, ce.inputs['Color']); ce.inputs['Strength'].default_value = L.get('ceiling', 1.6)
    cnb.link(ce.outputs[0], cout.inputs['Surface'])
    pm.materials.append(cm)
    # Debris: boards, shingles and brush orbiting the foot (geometry nodes from Scene Time; hashes on the points).
    N = 1100
    rnd = np.random.default_rng(3)
    dm = bpy.data.meshes.new('debris-pts'); dm.vertices.add(N)
    hh = rnd.random((N, 4)).astype(np.float32)
    a = dm.attributes.new('h', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', hh.ravel())
    do = link(bpy.data.objects.new('debris', dm)); do.parent = root
    bme = bpy.data.meshes.new('debris-board'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bm.to_mesh(bme); bm.free()
    bmat = bpy.data.materials.new('debris'); bmat.use_nodes = True
    bnb = NB(bmat.node_tree); P = look.principled(bmat.node_tree)
    oi = bnb.n('ShaderNodeObjectInfo')
    ramp = bnb.mixc(oi.outputs['Random'], (0.02, 0.014, 0.01, 1), (0.30, 0.25, 0.18, 1))
    bnb.link(ramp, P.inputs['Base Color']); P.inputs['Roughness'].default_value = 0.9
    bme.materials.append(bmat)
    bo = link(bpy.data.objects.new('debris-board', bme)); bo.hide_render = True; bo.hide_viewport = True
    gn = bpy.data.node_groups.new('debris-gn', 'GeometryNodeTree')
    gn.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    gn.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    g = NB(gn, x=-1600)
    gi = g.n('NodeGroupInput'); go = g.n('NodeGroupOutput')
    ha = g.n('GeometryNodeInputNamedAttribute', data_type='FLOAT_COLOR'); ha.inputs['Name'].default_value = 'h'
    hs = g.n('FunctionNodeSeparateColor'); g.link(ha.outputs['Attribute'], hs.inputs[0])
    h0, h1, h2 = hs.outputs[0], hs.outputs[1], hs.outputs[2]
    tmn = g.n('GeometryNodeInputSceneTime'); t = tmn.outputs['Seconds']
    cyc = g.math('ADD', 4.0, g.math('MULTIPLY', h1, 7.0))
    u = g.math('FRACT', g.math('ADD', g.math('DIVIDE', t, cyc), h0))
    hmax = g.math('MULTIPLY', 38.0, g.math('ADD', 0.2, g.math('MULTIPLY', g.math('MULTIPLY', h2, h2), 1.4)))
    y = g.math('MULTIPLY', g.math('POWER', u, 0.8), hmax)
    r = g.math('ADD', g.math('ADD', 6.0, g.math('MULTIPLY', h1, 20.0)), g.math('MULTIPLY', y, 0.3))
    an = g.math('ADD', g.math('MULTIPLY', h2, 6.283), g.math('ADD', g.math('MULTIPLY', g.math('MULTIPLY', t, -1.0), g.math('ADD', 1.2, g.math('DIVIDE', 26.0, g.math('ADD', r, 4.0)))), g.math('MULTIPLY', u, 2.0)))
    pos = g.n('ShaderNodeCombineXYZ'); g.link(g.math('MULTIPLY', g.math('COSINE', an), r), pos.inputs[0]); g.link(g.math('MULTIPLY', g.math('SINE', an), r), pos.inputs[1]); g.link(g.math('ADD', y, 0.8), pos.inputs[2])
    sp_ = g.n('GeometryNodeSetPosition'); g.link(gi.outputs[0], sp_.inputs['Geometry']); g.link(pos.outputs[0], sp_.inputs['Position'])
    m2p = g.n('GeometryNodeMeshToPoints'); g.link(sp_.outputs[0], m2p.inputs['Mesh'])
    oin = g.n('GeometryNodeObjectInfo'); oin.inputs['Object'].default_value = bo
    rotv = g.n('ShaderNodeCombineXYZ'); g.link(g.math('MULTIPLY', t, g.math('ADD', 1.0, g.math('MULTIPLY', h0, 5.0))), rotv.inputs[0]); g.link(g.math('MULTIPLY', t, g.math('ADD', 2.0, g.math('MULTIPLY', h1, 4.0))), rotv.inputs[1]); g.link(g.math('MULTIPLY', h2, 6.0), rotv.inputs[2])
    sz = g.math('MULTIPLY', g.math('ADD', 0.25, g.math('MULTIPLY', g.math('MULTIPLY', h0, h0), 1.1)), g.math('SUBTRACT', 1.0, g.math('POWER', u, 6.0)))
    scl = g.n('ShaderNodeCombineXYZ'); g.link(g.math('MULTIPLY', sz, g.math('ADD', 0.3, h2)), scl.inputs[0]); g.link(g.math('MULTIPLY', sz, g.math('ADD', 0.06, g.math('MULTIPLY', h1, 0.2))), scl.inputs[1]); g.link(g.math('MULTIPLY', sz, g.math('ADD', 0.8, g.math('MULTIPLY', h2, 2.0))), scl.inputs[2])
    iop = g.n('GeometryNodeInstanceOnPoints'); g.link(m2p.outputs[0], iop.inputs['Points']); g.link(oin.outputs['Geometry'], iop.inputs['Instance'])
    g.link(rotv.outputs[0], iop.inputs['Rotation']); g.link(scl.outputs[0], iop.inputs['Scale'])
    g.link(iop.outputs[0], go.inputs[0])
    mod = do.modifiers.new('debris', 'NODES'); mod.node_group = gn
    # Lightning on the beats: a flash that lights the whole scene, and a jagged bolt for three frames.
    beats = [b for b in (anim.get('beats') or []) if b > 0.2][1::2][:4] or [1.0, 2.6]
    # No strike in the last few frames (Dec 15: S13 ended on a white frame with the funnel washed out by the flash).
    beats = [b for b in beats if int(round(b * 24)) + 1 <= frames - 10]
    fl = bpy.data.lights.new('lightning', 'SUN'); fl.energy = 0.0; fl.color = (0.82, 0.88, 1.0); fl.angle = math.radians(20)
    flo = link(bpy.data.objects.new('lightning', fl)); flo.rotation_euler = (math.radians(50), 0, math.radians(200))
    fl.keyframe_insert('energy', frame=1)
    cmat = cm.node_tree.nodes
    rb = random.Random(9)
    for k, bt in enumerate(beats):
        f = int(round(bt * 24)) + 1
        for df, e_ in ((-1, 0.0), (0, 9.0), (1, 3.0), (2, 7.0), (3, 1.5), (5, 0.0)):
            fl.energy = e_; fl.keyframe_insert('energy', frame=f + df)
            ce.inputs['Strength'].default_value = L.get('ceiling', 1.6) * (1.0 + e_ * 0.9); ce.inputs['Strength'].keyframe_insert('default_value', frame=f + df)
        # The bolt: from the ceiling to the ground, off to one side of the funnel.
        bx = float(locs[min(f, frames - 1)][0]) + rb.choice((-1, 1)) * rb.uniform(90, 190); by = float(locs[min(f, frames - 1)][1]) + rb.uniform(-60, 120)
        cu = bpy.data.curves.new(f'bolt{k}', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.7; cu.bevel_resolution = 1
        spn = cu.splines.new('POLY'); NP = 18; spn.points.add(NP - 1)
        x, y_ = bx + rb.uniform(-40, 40), by
        for i in range(NP):
            q = i / (NP - 1)
            spn.points[i].co = (x, y_, gz + height - 8 - q * (height - 8), 1.0)
            x += rb.uniform(-13, 13) + (bx - x) * 0.2; y_ += rb.uniform(-9, 9)
        cu.materials.append(emit_mat('fx-bolt', (0.85, 0.9, 1.0), 220.0))      # (Dec 15: 900 washed half the frame white)
        bob = link(bpy.data.objects.new(f'bolt{k}', cu))
        key_vis(bob, [f - 1 <= fr < f + 2 for fr in range(1, frames + 1)])
    return True


# ---------------------------------------------------------------------------------------------------------------------

def apply(shot, anim, L, cam_pts, log):
    frames = anim['frames']
    rec = anim.get('rec') or []
    fxs = shot.get('fx') or {}
    ts = float(anim.get('timeScale') or 1.0)
    n = vehicle_lights(anim, L, cam_pts, force=bool(fxs.get('headlights')), clear=float(shot.get('clear', 0)))
    if n:
        log('vehicle lights', rigs=n)
    if fxs.get('searchlight') and searchlight(anim, L):
        log('searchlight')
    if fxs.get('fireworks'):
        shells, smoke = show(anim.get('beats') or [0, 0.5, 1.0, 1.5, 2.0], fxs['fireworks'], ts)
        nv = fireworks(anim, shells, smoke, strength=float(fxs.get('fwStrength', 9.0)))
        log('fireworks', shells=len(shells), verts=nv)
    if fxs.get('tornado') and tornado(anim, L, cam_pts):
        log('tornado')
    for k, p in enumerate(fxs.get('puffs') or []):
        parent = None
        loc = pt(p['pos']) if 'pos' in p else Vector((0, 0, 0))
        if p.get('follow') and rec and rec[0].get(p['follow']):
            fr = {f: tuple(r[p['follow']][:4]) for f, r in enumerate(rec) if r.get(p['follow'])}
            parent = rig('puff-rig%d' % k, fr, frames)
            o = p.get('offset', (0, 0, 0)); loc = Vector((o[0], o[2], o[1]))        # right, up, forward -> local x, z, y
        elif p.get('ref') and rec and rec[0].get(p['ref']):
            r0 = rec[0][p['ref']]
            loc = pt((r0[0] + p['pos'][0], r0[1] + p['pos'][1], r0[2] + p['pos'][2]))
        s = p.get('size', (10, 10, 4))
        puff('puff%d' % k, loc, (s[0], s[2], s[1]), tuple(p.get('color', (1, 1, 1))), p.get('density', 0.1), p.get('noise', 0.4), p.get('speed', 0.4), parent=parent,
             lo=p.get('lo', 0.35), hi=p.get('hi', 0.75), aniso=p.get('aniso', 0.4))
        log('puff', name=p.get('name', k))
    if fxs.get('heroBoat'):
        hero_boat(shot, anim, L, log)
    if fxs.get('fur'):
        log('fur', mats=fur(fxs['fur']))
    if fxs.get('oil'):
        log('oil floor', mats=oil_floor(fxs['oil']))
    # A synthetic car (the moose shot's headlights round the bend): a straight track given in the shot.
    car = fxs.get('car')
    if car and rec and rec[0].get(car.get('ref', 'site')):
        r0 = rec[0][car.get('ref', 'site')]
        a, b = car['from'], car['to']
        fr = {}
        for f in range(frames):
            u = f / max(1, frames - 1)
            x = r0[0] + a[0] + (b[0] - a[0]) * u; z = r0[2] + a[2] + (b[2] - a[2]) * u
            fr[f] = (x, r0[1] + a[1], z, math.atan2(b[0] - a[0], b[2] - a[2]))
        rg = rig('fxcar', fr, frames)
        car_lights('fxcar', rg, dict(L=4.5, W=1.8, H=1.45), power=car.get('power', 1.0), frames=frames, night=L.get('night', 0.0) >= 0.5)
        log('fx car')


# ---------------------------------------------------------------------------------------------------------------------
# Hero speedboat (S06): the game's hull is a low-poly box. A look-side rebuild in the game boat's own frame (local -Y is
# the bow, +Z up, the hull bottom at z = -0.34, the gunwale near 0.8), parented to the game boat so it rides its keyed
# path; the game mesh is hidden. Plus the water it throws: spray and a rooster tail as droplet points (ballistic, from
# Scene Time), white water piled against the hull (a bow-wave sheet), and the wake as foam on the sea (the V arms and
# the churned centre, laid along the boat's path and aged from the frame the boat passed).

def _mat(name, base, rough=0.4, coat=0.0, metal=0.0, trans=0.0, ior=1.5):
    m = bpy.data.materials.new(name); m.use_nodes = True
    P = look.principled(m.node_tree)
    P.inputs['Base Color'].default_value = (*base, 1); P.inputs['Roughness'].default_value = rough
    P.inputs['Metallic'].default_value = metal
    P.inputs['Transmission Weight'].default_value = trans; P.inputs['IOR'].default_value = ior
    if coat:
        P.inputs['Coat Weight'].default_value = coat; P.inputs['Coat Roughness'].default_value = 0.03
    return m


def _hull_material():
    """White gelcoat with a navy band and a red pinstripe (the game's cream-and-navy boat), dark bottom paint."""
    m = _mat('boat-gelcoat', (0.80, 0.78, 0.72), rough=0.18, coat=0.8)
    nt = m.node_tree; nb = NB(nt, x=-900); P = look.principled(nt)
    tc = nb.n('ShaderNodeTexCoord'); sp = nb.n('ShaderNodeSeparateXYZ'); nb.link(tc.outputs['Object'], sp.inputs[0])
    z = sp.outputs['Z']
    col = nb.mixc(nb.maprange(z, 0.05, 0.07), (0.02, 0.03, 0.06, 1), (0.80, 0.78, 0.72, 1))
    col = nb.mixc(nb.math('MULTIPLY', nb.math('GREATER_THAN', z, 0.10), nb.math('LESS_THAN', z, 0.27)), col, (0.015, 0.03, 0.10, 1))
    col = nb.mixc(nb.math('MULTIPLY', nb.math('GREATER_THAN', z, 0.31), nb.math('LESS_THAN', z, 0.34)), col, (0.45, 0.02, 0.02, 1))
    nb.link(col, P.inputs['Base Color'])
    nz = nb.noise(tc.outputs['Object'], scale=40.0, detail=3.0, rough=0.5)
    nb.link(nb.maprange(nz, 0.3, 0.7, 0.12, 0.28), P.inputs['Roughness'])
    return m


def _loft(name, sections, mat, close_stern=True):
    """sections: list (stern -> bow) of point lists (same count) in local coords -> a skinned surface."""
    import bmesh
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    rows = [[bm.verts.new(p) for p in sec] for sec in sections]
    for a, b in zip(rows[:-1], rows[1:]):
        for k in range(len(a) - 1):
            try:
                bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
            except ValueError:
                pass
    if close_stern:
        try:
            bm.faces.new(list(reversed(rows[0])))
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    return link(bpy.data.objects.new(name, me))


def _box(name, lo, hi, mat, bevel=0.03, parent=None):
    import bmesh
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=tuple(b - a for a, b in zip(lo, hi)), verts=bm.verts)      # in the mesh: the bevel stays round
    bm.to_mesh(me); bm.free()
    me.materials.append(mat)
    ob = link(bpy.data.objects.new(name, me))
    ob.location = tuple((a + b) / 2 for a, b in zip(lo, hi))
    if bevel:
        md = ob.modifiers.new('bevel', 'BEVEL'); md.width = bevel; md.segments = 3
        md.limit_method = 'NONE'
        try:
            md.use_clamp_overlap = True
        except Exception:
            pass
    for p in me.polygons:
        p.use_smooth = True
    if parent is not None:
        ob.parent = parent
    return ob


def _tube(name, pts, radius, mat, parent=None):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = radius; cu.bevel_resolution = 3
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
    for k, p in enumerate(pts):
        sp.points[k].co = (*p, 1)
    cu.materials.append(mat)
    ob = link(bpy.data.objects.new(name, cu))
    if parent is not None:
        ob.parent = parent
    return ob


def _hull_shape(u):
    """u = 0 at the transom, 1 at the stem -> half-beam at the gunwale, sheer z, keel z, chine half-beam, chine z."""
    wg = 1.12 if u < 0.5 else 1.12 * math.sqrt(max(0.0, 1.0 - ((u - 0.5) / 0.5) ** 2.2))
    wg = max(wg, 0.015)
    zg = 0.74 + 0.24 * u * u
    zk = -0.34 + (0.0 if u < 0.55 else ((u - 0.55) / 0.45) ** 1.9 * (zg - 0.12 + 0.34))
    wc = 0.90 * wg if u < 0.55 else wg * (0.90 - 0.5 * (u - 0.55) / 0.45)
    zc = zk + wc * math.tan(math.radians(21.0)) + (0.0 if u < 0.6 else (u - 0.6) * 0.5)
    zc = min(zc, zg - 0.05)
    return wg, zg, zk, wc, zc


S0, S1 = 3.30, -3.20          # transom and stem, local y (the bow is -y)


def speedboat(parent):
    import bmesh
    white = _hull_material()
    deck_m = _mat('boat-deck', (0.70, 0.69, 0.64), rough=0.55)
    nt = deck_m.node_tree; nb = NB(nt, x=-700); P = look.principled(nt)
    tc = nb.n('ShaderNodeTexCoord')
    bp = nb.n('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.25; bp.inputs['Distance'].default_value = 0.002
    nb.link(nb.noise(tc.outputs['Object'], scale=220.0, detail=2.0), bp.inputs['Height']); nb.link(bp.outputs['Normal'], P.inputs['Normal'])
    vinyl = _mat('boat-vinyl', (0.62, 0.60, 0.55), rough=0.45)
    navy_vinyl = _mat('boat-vinyl-navy', (0.02, 0.035, 0.09), rough=0.4)
    steel = _mat('boat-steel', (0.85, 0.86, 0.88), rough=0.12, metal=1.0)
    black = _mat('boat-black', (0.012, 0.012, 0.014), rough=0.25, coat=1.0)
    glass = _mat('boat-screen', (0.55, 0.62, 0.64), rough=0.02, trans=1.0, ior=1.49)
    rub = _mat('boat-rubrail', (0.015, 0.015, 0.016), rough=0.5)
    obs = []
    N = 34
    secs = []
    for k in range(N + 1):
        u = k / N
        y = S0 + (S1 - S0) * u
        wg, zg, zk, wc, zc = _hull_shape(u)
        mid = (wc + 0.55 * (wg - wc) + 0.03, zc + 0.5 * (zg - zc))
        half = [(wg, zg), mid, (wc + 0.05, zc + 0.012), (wc, zc), (wc * 0.5, zk + (zc - zk) * 0.48), (0.0, zk)]
        secs.append([(-x, y, z) for x, z in half] + [(x, y, z) for x, z in reversed(half[:-1])])
    hull = _loft('boat-hull', secs, white); obs.append(hull)
    sd = hull.modifiers.new('solid', 'SOLIDIFY'); sd.thickness = 0.045; sd.offset = -1.0

    def deck(name, u0, u1, inset=0.0, flat=None):
        ss = []
        for k in range(13):
            u = u0 + (u1 - u0) * k / 12
            y = S0 + (S1 - S0) * u
            wg, zg, _, _, _ = _hull_shape(u)
            zz = flat if flat is not None else zg
            w_ = max(0.01, wg - inset)
            cr = 0.0 if flat is not None else 0.05
            ss.append([(-w_, y, zz), (-w_ * 0.5, y, zz + cr * 0.75), (0.0, y, zz + cr), (w_ * 0.5, y, zz + cr * 0.75), (w_, y, zz)])
        return _loft(name, ss, deck_m, close_stern=False)
    uf = (S0 - (-0.25)) / (S0 - S1)          # the foredeck starts just ahead of the console
    ua = (S0 - 2.55) / (S0 - S1)
    obs.append(deck('boat-foredeck', uf, 1.0))
    obs.append(deck('boat-aftdeck', 0.0, ua))
    obs.append(deck('boat-floor', ua, uf, inset=0.30, flat=0.18))
    for sgn in (-1, 1):
        pts = []
        for k in range(41):
            u = k / 40
            wg, zg, _, _, _ = _hull_shape(u)
            pts.append((sgn * (wg + 0.012), S0 + (S1 - S0) * u, zg - 0.01))
        obs.append(_tube('boat-rubrail', pts, 0.028, rub))
    obs.append(_box('boat-console', (-0.42, -0.25, 0.18), (0.42, 0.55, 1.02), white, 0.06))
    obs.append(_box('boat-dash', (-0.40, -0.05, 1.0), (0.40, 0.50, 1.08), black, 0.03))
    ws = bpy.data.meshes.new('boat-screen'); bm = bmesh.new()
    pts = []
    for k in range(9):
        a = -1.0 + 2.0 * k / 8
        x = a * 0.62; yb = -0.12 + 0.18 * a * a; yt = yb + 0.26
        pts.append(((x, yb, 1.03), (x * 0.92, yt, 1.40)))
    vs = [(bm.verts.new(b), bm.verts.new(t)) for b, t in pts]
    for (b0, t0), (b1, t1) in zip(vs[:-1], vs[1:]):
        bm.faces.new((b0, b1, t1, t0))
    bm.to_mesh(ws); bm.free(); ws.materials.append(glass)
    wso = link(bpy.data.objects.new('boat-screen', ws))
    s_ = wso.modifiers.new('solid', 'SOLIDIFY'); s_.thickness = 0.008
    obs.append(wso)
    obs.append(_tube('boat-screen-frame', [p[1] for p in pts], 0.012, steel))
    for sx in (-0.48, 0.48):
        obs.append(_box('boat-seat', (sx - 0.26, 1.25, 0.18), (sx + 0.26, 1.80, 0.62), navy_vinyl, 0.07))
        obs.append(_box('boat-seatback', (sx - 0.26, 1.72, 0.55), (sx + 0.26, 1.88, 1.10), navy_vinyl, 0.06))
    obs.append(_box('boat-bench', (-0.95, 2.25, 0.18), (0.95, 2.60, 0.66), vinyl, 0.06))
    for sgn in (-1, 1):
        pts = []
        for k in range(13):
            u = uf + (0.97 - uf) * k / 12
            wg, zg, _, _, _ = _hull_shape(u)
            pts.append((sgn * max(0.02, wg - 0.08), S0 + (S1 - S0) * u, zg + 0.30))
        obs.append(_tube('boat-bowrail', pts, 0.014, steel))
        for k in range(0, 13, 4):
            p = pts[k]
            obs.append(_tube('boat-stanchion', [(p[0], p[1], p[2] - 0.31), p], 0.012, steel))
    obs.append(_box('boat-cowl', (-0.30, 3.36, 0.62), (0.30, 4.02, 1.30), black, 0.12))
    obs.append(_box('boat-cowl-band', (-0.305, 3.40, 0.86), (0.305, 3.98, 0.92), _mat('boat-decal', (0.55, 0.03, 0.02), rough=0.2, coat=1.0), 0.02))
    obs.append(_box('boat-midsection', (-0.13, 3.42, -0.30), (0.13, 3.76, 0.64), black, 0.05))
    obs.append(_box('boat-plate', (-0.22, 3.36, -0.34), (0.22, 3.95, -0.31), steel, 0.01))
    obs.append(_box('boat-gearcase', (-0.07, 3.36, -0.62), (0.07, 3.82, -0.34), black, 0.04))
    obs.append(_tube('boat-pylon', [(0, 2.95, 0.7), (0, 2.95, 1.55)], 0.03, steel))
    obs.append(_box('boat-pylon-cap', (-0.07, 2.88, 1.52), (0.07, 3.02, 1.62), black, 0.02))
    for ob in obs:
        ob.parent = parent
        ob.matrix_parent_inverse = Matrix.Identity(4)
    return obs


def _boat_frames(boat, frames, pre):
    """World matrices of the boat for frames 1-pre .. frames (before the shot: run back along its first heading)."""
    sc = bpy.context.scene
    Ms = []
    for f in range(1, frames + 1):
        sc.frame_set(f); Ms.append(boat.matrix_world.copy())
    n = min(5, frames - 1)
    v = (Ms[n].translation - Ms[0].translation) / max(1, n)
    pre_ms = []
    for k in range(pre, 0, -1):
        M = Ms[0].copy(); M.translation = Ms[0].translation - v * k; pre_ms.append(M)
    sc.frame_set(1)
    return pre_ms + Ms, v * 24.0


def _water_points(name, P0, V, T0, LIFE, R, OP, TAU, GR, GW, seaz):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(P0))
    me.vertices.foreach_set('co', np.array(P0, np.float32).ravel())
    for nm, typ, key, arr in (('B', 'FLOAT_VECTOR', 'vector', P0), ('V', 'FLOAT_VECTOR', 'vector', V), ('t0', 'FLOAT', 'value', T0),
                              ('life', 'FLOAT', 'value', LIFE), ('r', 'FLOAT', 'value', R), ('op', 'FLOAT', 'value', OP),
                              ('tau', 'FLOAT', 'value', TAU), ('gr', 'FLOAT', 'value', GR), ('gw', 'FLOAT', 'value', GW)):
        a = me.attributes.new(nm, typ, 'POINT'); a.data.foreach_set(key, np.array(arr, np.float32).ravel())
    me.update()
    ob = link(bpy.data.objects.new(name, me))
    gn = bpy.data.node_groups.new(name + '-gn', 'GeometryNodeTree')
    gn.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    gn.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    nb = NB(gn, x=-1800)
    gi = nb.n('NodeGroupInput'); go = nb.n('NodeGroupOutput')

    def attr(nm, typ='FLOAT'):
        a = nb.n('GeometryNodeInputNamedAttribute', data_type=typ); a.inputs['Name'].default_value = nm
        return a.outputs['Attribute']
    tm = nb.n('GeometryNodeInputSceneTime')
    age = nb.math('DIVIDE', nb.math('SUBTRACT', tm.outputs['Frame'], attr('t0')), 24.0)
    agec = nb.math('MAXIMUM', age, 0.0)
    tau = attr('tau')
    # Drag: x = V tau (1 - e^(-t/tau)); gravity gr (droplets fall, mist hangs).
    ex = nb.math('EXPONENT', nb.math('DIVIDE', nb.math('MULTIPLY', agec, -1.0), tau))
    e = nb.math('MULTIPLY', tau, nb.math('SUBTRACT', 1.0, ex))
    vs = nb.n('ShaderNodeVectorMath', operation='SCALE'); nb.link(attr('V', 'FLOAT_VECTOR'), vs.inputs[0]); nb.link(e, vs.inputs['Scale'])
    drop = nb.n('ShaderNodeCombineXYZ'); nb.link(nb.math('MULTIPLY', nb.math('MULTIPLY', nb.math('MULTIPLY', agec, agec), attr('gr')), -0.5), drop.inputs['Z'])
    p1 = nb.n('ShaderNodeVectorMath', operation='ADD'); nb.link(attr('B', 'FLOAT_VECTOR'), p1.inputs[0]); nb.link(vs.outputs[0], p1.inputs[1])
    p2 = nb.n('ShaderNodeVectorMath', operation='ADD'); nb.link(p1.outputs[0], p2.inputs[0]); nb.link(drop.outputs[0], p2.inputs[1])
    vv = nb.n('ShaderNodeVectorMath', operation='SCALE'); nb.link(attr('V', 'FLOAT_VECTOR'), vv.inputs[0]); nb.link(ex, vv.inputs['Scale'])
    gz = nb.n('ShaderNodeCombineXYZ'); nb.link(nb.math('MULTIPLY', nb.math('MULTIPLY', agec, attr('gr')), -1.0), gz.inputs['Z'])
    vel = nb.n('ShaderNodeVectorMath', operation='ADD'); nb.link(vv.outputs[0], vel.inputs[0]); nb.link(gz.outputs[0], vel.inputs[1])
    setp = nb.n('GeometryNodeSetPosition'); nb.link(gi.outputs[0], setp.inputs['Geometry']); nb.link(p2.outputs[0], setp.inputs['Position'])
    life = attr('life')
    sep = nb.n('ShaderNodeSeparateXYZ'); nb.link(p2.outputs[0], sep.inputs[0])
    # Alive: born, not burnt out, above the sea. The dead shrink to nothing (a changing point count breaks motion blur).
    alive = nb.math('MULTIPLY', nb.math('MULTIPLY', nb.math('GREATER_THAN', age, 0.0), nb.math('LESS_THAN', age, life)),
                    nb.math('GREATER_THAN', sep.outputs['Z'], seaz - 0.02))
    fade = nb.math('SUBTRACT', 1.0, nb.math('POWER', nb.math('DIVIDE', agec, life), 2.0), clamp=True)
    rad = nb.math('MULTIPLY', nb.math('MULTIPLY', attr('r'), nb.math('ADD', 1.0, nb.math('MULTIPLY', agec, attr('gw')))), alive)
    m2p = nb.n('GeometryNodeMeshToPoints'); nb.link(setp.outputs[0], m2p.inputs['Mesh']); nb.link(rad, m2p.inputs['Radius'])
    sv = nb.n('GeometryNodeStoreNamedAttribute', data_type='FLOAT_VECTOR', domain='POINT'); sv.inputs['Name'].default_value = 'velocity'
    nb.link(m2p.outputs[0], sv.inputs['Geometry']); nb.link(vel.outputs[0], sv.inputs['Value'])
    so = nb.n('GeometryNodeStoreNamedAttribute', data_type='FLOAT', domain='POINT'); so.inputs['Name'].default_value = 'opf'
    nb.link(sv.outputs[0], so.inputs['Geometry']); nb.link(nb.math('MULTIPLY', attr('op'), fade), so.inputs['Value'])
    mat = bpy.data.materials.get('spray')
    if mat is None:
        mat = bpy.data.materials.new('spray'); mat.use_nodes = True
        mt = mat.node_tree; mnb = NB(mt)
        for nd in list(mt.nodes):
            if nd.type == 'BSDF_PRINCIPLED':
                mt.nodes.remove(nd)
        out = [nd for nd in mt.nodes if nd.type == 'OUTPUT_MATERIAL'][0]
        # Spray is white because a cloud of droplets scatters light every way: translucent + diffuse white with a glint,
        # see-through by 'opf' (fine mist faint, droplets near solid).
        tr = mnb.n('ShaderNodeBsdfTranslucent'); tr.inputs['Color'].default_value = (0.95, 0.97, 1.0, 1)
        df = mnb.n('ShaderNodeBsdfDiffuse'); df.inputs['Color'].default_value = (0.92, 0.94, 0.96, 1)
        gl = mnb.n('ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = 0.15
        a1 = mnb.n('ShaderNodeMixShader'); a1.inputs[0].default_value = 0.45
        mnb.link(df.outputs[0], a1.inputs[1]); mnb.link(tr.outputs[0], a1.inputs[2])
        a2 = mnb.n('ShaderNodeMixShader'); a2.inputs[0].default_value = 0.12
        mnb.link(a1.outputs[0], a2.inputs[1]); mnb.link(gl.outputs[0], a2.inputs[2])
        ts_ = mnb.n('ShaderNodeBsdfTransparent')
        oa = mnb.n('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name='opf')
        a3 = mnb.n('ShaderNodeMixShader'); mnb.link(oa.outputs['Fac'], a3.inputs[0])
        mnb.link(ts_.outputs[0], a3.inputs[1]); mnb.link(a2.outputs[0], a3.inputs[2])
        mnb.link(a3.outputs[0], out.inputs['Surface'])
    setm = nb.n('GeometryNodeSetMaterial'); nb.link(so.outputs[0], setm.inputs['Geometry']); setm.inputs['Material'].default_value = mat
    nb.link(setm.outputs[0], go.inputs[0])
    mod = ob.modifiers.new('spray', 'NODES'); mod.node_group = gn
    ob.data.materials.append(mat)
    return ob


def _foam_material(name, kind):
    """kind 'wake': on the sea along the path (attributes tpass, lat, spd); 'bow': white water against the hull (UV)."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nb = NB(nt, x=-1400); P = look.principled(nt)
    P.inputs['Base Color'].default_value = (0.86, 0.89, 0.90, 1); P.inputs['Roughness'].default_value = 0.35
    out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'][0]
    pos = world_pos(nb)
    tdrv = nb.n('ShaderNodeValue'); tdrv.outputs[0].driver_add('default_value').driver.expression = 'frame'
    t = tdrv.outputs[0]
    fine = nb.noise(pos, scale=2.2, detail=8.0, rough=0.7, w=nb.math('MULTIPLY', t, 0.03))
    coarse = nb.noise(pos, scale=0.35, detail=3.0, rough=0.5, w=nb.math('MULTIPLY', t, 0.01))
    lace = nb.math('MULTIPLY', nb.maprange(fine, 0.38, 0.62), nb.maprange(coarse, 0.3, 0.6, 0.4, 1.0))
    if kind == 'wake':
        def ga(nm):
            return nb.n('ShaderNodeAttribute', attribute_type='GEOMETRY', attribute_name=nm).outputs['Fac']
        tp, lat, sp = ga('tpass'), nb.math('ABSOLUTE', ga('lat')), ga('spd')
        age = nb.math('DIVIDE', nb.math('SUBTRACT', t, tp), 24.0)
        born = nb.math('GREATER_THAN', age, 0.0)
        cw = nb.math('ADD', 0.85, nb.math('MULTIPLY', age, 0.55))
        centre = nb.math('MULTIPLY', nb.maprange(nb.math('SUBTRACT', lat, cw), -0.6, 0.3, 1.0, 0.0, smooth=True),
                         nb.math('EXPONENT', nb.math('MULTIPLY', age, -0.45)))
        ad = nb.math('ADD', 1.0, nb.math('MULTIPLY', nb.math('MULTIPLY', age, sp), 0.354))
        aw = nb.math('ADD', 0.25, nb.math('MULTIPLY', age, 0.45))
        arm = nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.math('DIVIDE', nb.math('ABSOLUTE', nb.math('SUBTRACT', lat, ad)), aw), clamp=True),
                      nb.math('MULTIPLY', nb.math('EXPONENT', nb.math('MULTIPLY', age, -0.7)), 0.8))
        f = nb.math('MULTIPLY', nb.math('MAXIMUM', nb.math('MULTIPLY', centre, nb.math('ADD', 0.35, lace)), nb.math('MULTIPLY', arm, lace)), born)
        f = nb.math('MULTIPLY', f, 1.6, clamp=True)
    else:
        uvs = nb.n('ShaderNodeSeparateXYZ'); nb.link(nb.n('ShaderNodeUVMap').outputs[0], uvs.inputs[0])
        across = nb.maprange(uvs.outputs['X'], 0.0, 1.0, 1.0, 0.0)
        f = nb.math('MULTIPLY', nb.math('ADD', 0.45, lace), nb.math('MULTIPLY', across, 1.6), clamp=True)
        f = nb.math('MULTIPLY', f, nb.maprange(uvs.outputs['Y'], 0.0, 0.12, 0.0, 1.0), clamp=True)
    bp = nb.n('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.6; bp.inputs['Distance'].default_value = 0.03
    nb.link(fine, bp.inputs['Height']); nb.link(bp.outputs['Normal'], P.inputs['Normal'])
    ts_ = nb.n('ShaderNodeBsdfTransparent')
    mx = nb.n('ShaderNodeMixShader'); nb.link(f, mx.inputs[0]); nb.link(ts_.outputs[0], mx.inputs[1]); nb.link(P.outputs[0], mx.inputs[2])
    nb.link(mx.outputs[0], out.inputs['Surface'])
    return m


def hero_boat(shot, anim, L, log):
    import bmesh
    cfg = (shot.get('fx') or {}).get('heroBoat') or {}
    match = cfg.get('match', 'speedboat')
    boat = next((o for o in bpy.data.objects if match in o.name.lower() and o.type == 'MESH' and o.animation_data), None)
    if boat is None:
        log('hero boat: no boat'); return False
    seaz = None
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.get('cls') == 'water' and o.name.split('|')[-1] == 'sea':
            seaz = max((o.matrix_world @ Vector(c)).z for c in o.bound_box)
    seaz = -0.8 if seaz is None else seaz
    frames = anim['frames']
    obs = speedboat(boat)
    boat.hide_render = True
    try:
        boat.visible_camera = False; boat.visible_shadow = False
    except Exception:
        pass
    pre = 48
    Ms, vb = _boat_frames(boat, frames, pre)
    speed = vb.length
    rnd = random.Random(7)
    P0, V, T0, LIFE, R, OP, TAU, GR, GW = [], [], [], [], [], [], [], [], []

    def emit(f, M, loc, vel, r, op, life, tau, g, n, gw=0.0):
        for _ in range(n):
            P0.append(tuple(M @ Vector(loc()))); V.append(tuple(vel()))
            T0.append(f + rnd.random()); LIFE.append(life * rnd.uniform(0.6, 1.0)); R.append(r * rnd.uniform(0.5, 1.5))
            OP.append(op * rnd.uniform(0.6, 1.0)); TAU.append(tau * rnd.uniform(0.7, 1.3)); GR.append(g); GW.append(gw)

    # Droplets are a few millimetres: alone each is a speck, in their thousands they make the white sheet. Mist rides
    # with them: big, faint, growing, hanging in the air.
    dens = float(cfg.get('density', 1.0))
    up = Vector((0, 0, 1))
    for k, M in enumerate(Ms):
        f = k + 1 - pre
        R3 = M.to_3x3().normalized()
        fwd = -(R3 @ Vector((0, 1, 0))); fwd.z = 0; fwd.normalize()
        side = R3 @ Vector((1, 0, 0)); side.z = 0; side.normalize()
        zl = (M.inverted() @ Vector((M.translation.x, M.translation.y, seaz))).z      # the waterline in local z
        for sgn in (-1, 1):
            def loc_side(sgn=sgn):
                y = rnd.uniform(-1.8, 1.2); u = (S0 - y) / (S0 - S1)
                wc = _hull_shape(u)[3]
                return (sgn * (wc + 0.06), y, zl + 0.02)
            # The sheet: fast and flat near the bow end of the strip, slower and higher aft.
            emit(f, M, loc_side, lambda sgn=sgn: side * sgn * rnd.uniform(2.5, 6.5) + up * rnd.uniform(0.8, 3.2) + fwd * speed * rnd.uniform(0.1, 0.4),
                 0.006 if sgn < 0 else 0.011, 1.0, 1.0, 0.7, 9.8, int((1700 if sgn > 0 else 420) * dens))
            emit(f, M, loc_side, lambda sgn=sgn: side * sgn * rnd.uniform(1.0, 3.5) + up * rnd.uniform(0.5, 2.0) + fwd * speed * rnd.uniform(0.15, 0.35),
                 0.07, 0.30, 1.6, 0.3, 0.8, int((220 if sgn > 0 else 90) * dens), gw=1.4)
        loc_tail = lambda: (rnd.gauss(0.0, 0.12), rnd.uniform(3.7, 4.1), zl + 0.02)
        emit(f, M, loc_tail, lambda: up * rnd.uniform(1.5, 5.0) + fwd * speed * rnd.uniform(0.3, 0.75) + side * rnd.gauss(0.0, 0.5),
             0.006, 1.0, 1.1, 1.0, 9.8, int(650 * dens))
        emit(f, M, loc_tail, lambda: up * rnd.uniform(0.8, 2.6) + fwd * speed * rnd.uniform(0.35, 0.6) + side * rnd.gauss(0.0, 0.8),
             0.08, 0.12, 2.0, 0.35, 0.6, int(90 * dens), gw=1.5)
        if (k % 11) in (0, 1):          # the stem slapping a wave: a burst every half second
            def loc_bow():
                y = rnd.uniform(-2.4, -1.4); u = (S0 - y) / (S0 - S1)
                return (rnd.choice((-1, 1)) * _hull_shape(u)[3], y, zl + 0.05)
            emit(f, M, loc_bow, lambda: side * rnd.uniform(-4.5, 4.5) + up * rnd.uniform(2.0, 5.0) + fwd * speed * rnd.uniform(0.3, 0.6),
                 0.006, 1.0, 1.1, 0.8, 9.8, int(900 * dens))
    _water_points('boat-spray', P0, V, T0, LIFE, R, OP, TAU, GR, GW, seaz)
    # Wake: a ribbon on the sea along the transom's path (per vertex: frame passed, lateral metres, speed).
    tr = [M @ Vector((0.0, 3.4, 0.0)) for M in Ms]
    lats = [-26.0, -14.0, -7.0, -3.5, -1.6, -0.6, 0.0, 0.6, 1.6, 3.5, 7.0, 14.0, 26.0]
    me = bpy.data.meshes.new('boat-wake'); bm = bmesh.new()
    lay_t = bm.verts.layers.float.new('tpass'); lay_l = bm.verts.layers.float.new('lat'); lay_s = bm.verts.layers.float.new('spd')
    rows = []
    for k, c in enumerate(tr):
        d = tr[min(k + 1, len(tr) - 1)] - tr[max(k - 1, 0)]; d.z = 0
        if d.length < 1e-4:
            d = Vector((0, 1, 0))
        d.normalize(); sd_ = Vector((d.y, -d.x, 0))
        row = []
        for la in lats:
            v_ = bm.verts.new(Vector((c.x, c.y, seaz + 0.012)) + sd_ * la)
            v_[lay_t] = k + 1 - pre; v_[lay_l] = la; v_[lay_s] = speed
            row.append(v_)
        rows.append(row)
    for a, b in zip(rows[:-1], rows[1:]):
        for j in range(len(lats) - 1):
            bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
    bm.to_mesh(me); bm.free()
    me.materials.append(_foam_material('boat-wake', 'wake'))
    wk = link(bpy.data.objects.new('boat-wake', me))
    try:
        wk.visible_shadow = False
    except Exception:
        pass
    # Bow wave: white water piled against each side, flaring out aft; in the boat's frame at frame 1's waterline.
    M1 = Ms[pre]
    zl = (M1.inverted() @ Vector((M1.translation.x, M1.translation.y, seaz))).z
    me = bpy.data.meshes.new('boat-bowwave'); bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    for sgn in (-1, 1):
        rows = []
        NS = 18
        for k in range(NS + 1):
            v_ = k / NS
            y = -2.3 + (3.4 + 2.3) * v_
            u = (S0 - y) / (S0 - S1)
            w0 = max(_hull_shape(u)[3], 0.15)
            out_w = 0.15 + 0.9 * v_
            prof = [(0.0, 0.16 + 0.06 * (1 - v_)), (0.35, 0.20 * (1 - 0.5 * v_)), (0.7, 0.08), (1.0, 0.0)]
            rows.append([(bm.verts.new((sgn * (w0 - 0.02 + out_w * a), y, zl + h)), a, v_) for a, h in prof])
        for a, b in zip(rows[:-1], rows[1:]):
            for j in range(3):
                q = (a[j], a[j + 1], b[j + 1], b[j]) if sgn > 0 else (a[j], b[j], b[j + 1], a[j + 1])
                fc = bm.faces.new([x[0] for x in q])
                for lp, x in zip(fc.loops, q):
                    lp[uvl].uv = (x[1], x[2])
    bm.to_mesh(me); bm.free()
    me.materials.append(_foam_material('boat-bowwave', 'bow'))
    for p in me.polygons:
        p.use_smooth = True
    bw = link(bpy.data.objects.new('boat-bowwave', me)); bw.parent = boat; bw.matrix_parent_inverse = Matrix.Identity(4)
    log('hero boat', parts=len(obs), spray=len(P0), speed=round(speed, 1), sea=round(seaz, 2))
    return True


# ---------------------------------------------------------------------------------------------------------------------
# Fur (S03's moose read as a flat dark cut-out, Dec 15) and the derby's oil (soft black blotches on the dirt).

def fur(cfg):
    """cfg: {"match": "bull"}: meshes whose name holds it get a hide: the game's colours lifted a little and warmed, a
    soft sheen that catches the light along the silhouette, a fine hair mottle and bump on the mesh's own UVs (the mesh
    is re-skinned every frame, so world-space noise would crawl over it)."""
    names = [cfg['match']] if isinstance(cfg.get('match'), str) else cfg.get('match', [])
    done = []
    for ob in bpy.data.objects:
        if ob.type != 'MESH' or not any(n in ob.name.lower() for n in names):
            continue
        for ms in ob.material_slots:
            m = ms.material
            if not m or m.name in done or not m.use_nodes:
                continue
            nt = m.node_tree; P = look.principled(nt)
            if P is None:
                continue
            nb = NB(nt, x=-2200)
            src = look.linked_from(P.inputs['Base Color'])
            base = src if src is not None else tuple(P.inputs['Base Color'].default_value)
            has_uv = len(ob.data.uv_layers) > 0
            us = float(cfg.get('uv_scale', 160.0))
            if has_uv:
                tc = nb.n('ShaderNodeTexCoord').outputs['UV']
                hair = nb.maprange(nb.noise(tc, scale=us, detail=2.0, rough=0.6), 0.3, 0.7, 0.8, 1.15)
                patch = nb.maprange(nb.noise(tc, scale=6.0, detail=3.0), 0.3, 0.7, 0.85, 1.1)
                k = nb.math('MULTIPLY', nb.math('MULTIPLY', hair, patch), float(cfg.get('lift', 1.5)))
            else:
                k = float(cfg.get('lift', 1.5))
            kc = nb.n('ShaderNodeCombineXYZ')
            for i in range(3):
                nb.val(kc.inputs[i], k)
            warm = nb.mixc(1.0, base, tuple(cfg.get('tint', (1.08, 1.0, 0.86, 1))), 'MULTIPLY')
            nb.link(nb.mixc(1.0, warm, kc.outputs[0], 'MULTIPLY'), P.inputs['Base Color'])
            for l in list(P.inputs['Roughness'].links):
                nt.links.remove(l)
            P.inputs['Roughness'].default_value = 0.82
            P.inputs['Specular IOR Level'].default_value = 0.3
            P.inputs['Sheen Weight'].default_value = float(cfg.get('sheen', 1.0))
            P.inputs['Sheen Roughness'].default_value = 0.45
            P.inputs['Sheen Tint'].default_value = tuple(cfg.get('sheen_tint', (0.85, 0.7, 0.52, 1)))
            if has_uv:
                bp = nb.n('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.35; bp.inputs['Distance'].default_value = 0.01
                nb.link(nb.noise(tc, scale=us * 2.5, detail=2.0), bp.inputs['Height'])
                nsrc = look.linked_from(P.inputs['Normal'])
                if nsrc is not None:
                    nb.link(nsrc, bp.inputs['Normal'])
                nb.link(bp.outputs['Normal'], P.inputs['Normal'])
            done.append(m.name)
    return done


def oil_floor(cfg):
    """cfg: {"match": "685|", "keep": 0.45}: the derby floor's oil patches are vertex colours lerped 85% to near-black
    over a few metres (derby.ts dirtFloor); rendered they were soft black holes. Keep part of the stain, rag its edges
    with noise, and give the oil its look: smooth and glossy where it is darkest."""
    done = []
    for ob in bpy.data.objects:
        if ob.type != 'MESH' or not ob.name.startswith(cfg['match']):
            continue
        for ms in ob.material_slots:
            m = ms.material
            if not m or m.name in done or not m.use_nodes:
                continue
            nt = m.node_tree; P = look.principled(nt)
            src = look.linked_from(P.inputs['Base Color'])
            if P is None or src is None:
                continue
            nb = NB(nt, x=-2200)
            lum = nb.n('ShaderNodeRGBToBW'); nb.link(src, lum.inputs[0])
            oil = nb.maprange(lum.outputs[0], float(cfg.get('lo', 0.03)), float(cfg.get('hi', 0.09)), 1.0, 0.0, smooth=True)
            pos = world_pos(nb)
            ragged = nb.maprange(nb.noise(pos, scale=0.9, detail=6.0, rough=0.65), 0.35, 0.65, 0.5, 1.3)
            oilr = nb.math('MULTIPLY', oil, ragged, clamp=True)
            keep = float(cfg.get('keep', 0.45))
            dirt = tuple(cfg.get('dirt', (0.12, 0.065, 0.032, 1)))
            lifted = nb.mixc(nb.math('MULTIPLY', oil, 1.0 - keep), src, dirt)
            stained = nb.mixc(nb.math('MULTIPLY', oilr, keep), lifted, tuple(cfg.get('oil', (0.022, 0.016, 0.011, 1))))
            nb.link(stained, P.inputs['Base Color'])
            rsrc = look.linked_from(P.inputs['Roughness'])
            r0 = rsrc if rsrc is not None else P.inputs['Roughness'].default_value
            nb.val(P.inputs['Roughness'], nb.mixf(nb.math('MULTIPLY', oilr, 0.9, clamp=True), r0, float(cfg.get('gloss', 0.45))))
            done.append(m.name)
    return done
