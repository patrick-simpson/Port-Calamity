# Pardon's from the inside: where the lamps hang, and the light they give (models/pardons_lm.webp), baked in Cycles.
# Called by buildings.py: lamps() by both `-- --store` and `-- --stock`, bake() by `-- --stock` (`--no-export`: the light alone).
#
#   R  the floor, with everything in the store standing on it (0.5 = the middle value of the same floor laid bare)
#   G  a metre up, with only the walls and the low ceiling there: what lights the goods, the fixtures and the walls (0.5 = its middle)
#   B  the ceiling, the low one over the front too: lit from below by floor and goods (0.5 = its middle)
# u = x / SW, v = (z + SD) / (SD + SBZ), about 15 pixels a metre; the size is a multiple of four both ways, which compresses clean.
# The lamps are 0.6 x 1.2 m on one grid, x 2.4 + 3.6 k, z -1.2 - 2.4 k, each in the place of a whole ceiling tile. The game works
# out their shine on the floor and on the fixtures from the same numbers (pardonsStock.ts, pardonsFinish.ts, pardonsFront.ts).

import os, time
from math import sin, cos
import bpy
import numpy as np

SW, SD, SEW, SBZ, SCH = 82.0, 62.0, 23.0, 1.6, 4.3
LOW, LOW_X, LOW_Z = 3.3, 60.0, -9.0                # the low ceiling over the front: how high, how far west, how far back
W_, H_ = 1232, 952


def lamps():
    """Every lamp's middle: x, the ceiling it is in, z."""
    out = []
    for k in range(22):
        x = 2.4 + 3.6 * k; j = 0
        while (z := -1.2 - 2.4 * j) > -SD + 1.5:
            j += 1; low = x < LOW_X + 0.4 and z > LOW_Z
            if low and (x > LOW_X - 0.4 or z < -7): continue          # (it would stick out past the lip)
            out.append((x, LOW if low else SCH, z))
    return out


# What stands on the floor. Things with legs, and soft ones, are their own models; the rest are full of goods and as good as solid.
SIZE = {'pk_gond': (1.2, 1.83, 1.22), 'pk_gondp': (1.2, 2.13, 1.22), 'pk_end': (1.2, 1.83, 0.5), 'pk_rround': (1.25, 1.35, 1.25), 'pk_rline': (1.6, 1.4, 0.65),
        'pk_low': (1.2, 1.1, 1.22), 'pk_rugbin': (2.4, 1.6, 0.8), 'pk_candy': (0.36, 1.6, 1.6)}
OFF = {'pk_rround': 0.42, 'pk_rline': 0.42, 'pk_low': 0.55}           # clothes and tables: open below
OWN = ('pk_sofa', 'pk_recl', 'pk_matt', 'pk_dress', 'pk_table')


def bake(Mesh, fx, kit, columns, lanes, coll, samples, path, gpu):
    sc = bpy.context.scene; dev = gpu(sc)
    sc.cycles.samples = samples; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 8; sc.cycles.diffuse_bounces = 6
    w = bpy.data.worlds.new('dark'); sc.world = w; w.use_nodes = True
    for n in w.node_tree.nodes:
        if n.type == 'BACKGROUND': n.inputs[1].default_value = 0.0
    i0, i1, d0, Z, F = 0.3, SW - 0.3, -SD + 0.3, SBZ - 0.12, -0.3
    up, down = (0, 1, 0), (0, -1, 0)

    def flat(m, x0, x1, y, z0, z1, n): m.face([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], 0xffffff, 0, n)

    def plan(m, y, n):
        flat(m, i0, i1, y, d0, F, n); flat(m, i0, SEW - 0.3, y, F, Z, n)
    floor, waist, over, room, posts, stock, li, day = (Mesh() for _ in range(8))
    plan(floor, 0, up); plan(waist, 1.0, up)
    e = 0.05                                                         # the sheets that catch the light hang just under the lamps, so the lamps leave no holes in it
    flat(over, i0, i1, SCH - e, d0, LOW_Z, down); flat(over, LOW_X, i1, SCH - e, LOW_Z, F, down); flat(over, i0, LOW_X, LOW - e, LOW_Z, F, down); flat(over, i0, SEW - 0.3, SCH - e, F, Z, down)
    # The room, seen from within.
    plan(room, SCH, down); room.face([(i0, 0, d0), (i1, 0, d0), (i1, SCH, d0), (i0, SCH, d0)], 0xffffff, 0, (0, 0, 1))
    for x, a, b, n in ((i0, d0, Z, 1), (i1, d0, F, -1), (SEW - 0.3, F, Z, -1)): room.face([(x, 0, a), (x, 0, b), (x, SCH, b), (x, SCH, a)], 0xffffff, 0, (n, 0, 0))
    room.face([(SEW - 0.3, 0, F), (i1, 0, F), (i1, SCH, F), (SEW - 0.3, SCH, F)], 0xffffff, 0, (0, 0, -1)); room.face([(i0, 0, Z), (SEW - 0.3, 0, Z), (SEW - 0.3, SCH, Z), (i0, SCH, Z)], 0xffffff, 0, (0, 0, -1))
    room.box(i0, LOW_X, LOW, SCH, LOW_Z, F, 0xffffff)
    for cx, cz in columns: posts.box(cx - 0.15, cx + 0.15, 0, SCH, cz - 0.15, cz + 0.15, 0xffffff, skip='tb')
    for x in lanes:
        posts.box(x, x + 0.82, 0, 0.93, -7.2, -3.0, 0xffffff, skip='b'); posts.box(x, x + 0.8, 0, 1.12, -3.0, -2.3, 0xffffff, skip='b'); posts.box(x + 0.8, x + 1.5, 0, 0.82, -3.6, -2.3, 0xffffff, skip='b')
    posts.box(1.0, 7.0, 0, 1.1, -6.4, -5.6, 0xffffff, skip='b'); posts.box(6.2, 7.0, 0, 1.1, -9.0, -6.35, 0xffffff, skip='b')
    own = []
    for k, x, z, r, _ in fx:
        if k in OWN:
            o = kit[k].copy(); coll.objects.link(o); o.location = (x, -z, 0); o.rotation_euler = (0, 0, r); own.append(o); continue
        if k == 'pk_rack': stock.box(x - 1.2, x + 1.2, 0.05, 2.2, z - 3.6, z, 0xffffff); continue
        if k == 'pk_cart': stock.box(x - 0.42, x + 0.3, 0.3, 0.42, z - 0.24, z + 0.24, 0xffffff); continue          # (wire: only its load of other carts throws a shadow)
        if k not in SIZE: continue
        sx, sy, sz = SIZE[k]
        if abs(sin(r)) > 0.7: sx, sz = sz, sx
        y0 = OFF.get(k, 0.0); stock.box(x - sx / 2, x + sx / 2, y0, sy, z - sz / 2, z + sz / 2, 0xffffff, skip='' if y0 else 'b')
        if k == 'pk_low':
            for ax in (-0.55, 0.55): stock.box(x + ax - 0.02, x + ax + 0.02, 0, 0.55, z - 0.02, z + 0.02, 0xffffff, skip='tb')
        elif y0: stock.box(x - 0.03, x + 0.03, 0, y0, z - 0.03, z + 0.03, 0xffffff, skip='b')
    low = Mesh()
    for x, y, z in lamps(): flat(low if y == LOW else li, x - 0.3, x + 0.3, y - 0.02, z - 0.6, z + 0.6, down)
    day.face([(0.7, 0.1, Z - 0.02), (SEW - 0.7, 0.1, Z - 0.02), (SEW - 0.7, 3.7, Z - 0.02), (0.7, 3.7, Z - 0.02)], 0xffffff, 0, (0, 0, -1))          # what comes in at the front, day or night

    def mat(name, col, emit=0.0):
        m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
        b = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (col, col, col, 1); b.inputs['Roughness'].default_value = 0.9
        if emit:          # Downward only: a sheet that shines does so on both sides.
            b.inputs['Emission Color'].default_value = (1, 1, 1, 1)
            g = nt.nodes.new('ShaderNodeNewGeometry'); a = nt.nodes.new('ShaderNodeMath'); a.operation = 'MULTIPLY_ADD'; a.inputs[1].default_value = -emit; a.inputs[2].default_value = emit
            nt.links.new(g.outputs['Backfacing'], a.inputs[0]); nt.links.new(a.outputs[0], b.inputs['Emission Strength'])
        return m
    obs = {}
    for name, m, mt in (('floor', floor, mat('f', 0.62)), ('waist', waist, mat('w', 0.6)), ('over', over, mat('o', 0.8)), ('room', room, mat('r', 0.78)), ('posts', posts, mat('p', 0.5)), ('stock', stock, mat('s', 0.5)),
                        ('lamps', li, mat('l', 0.8, 40.0)), ('lamps low', low, mat('ll', 0.8, 52.0)), ('day', day, mat('d', 0.1, 9.0))):
        o = m.to_object('lm ' + name, coll); o.data.materials.clear(); o.data.materials.append(mt); obs[name] = o
    soft = mat('soft', 0.4)
    for o in own: o.data.materials.clear(); o.data.materials.append(soft)
    for o in kit.values(): o.hide_render = True
    for o in own: o.hide_render = False
    for n in ('floor', 'waist', 'over'):
        me = obs[n].data; uv = me.uv_layers.new(name='LM')
        for lp in me.loops: co = me.vertices[lp.vertex_index].co; uv.data[lp.index].uv = (co.x / SW, (-co.y + SD) / (SD + SBZ))
    for n in ('waist', 'over'):          # they catch the light and are in nobody's way
        o = obs[n]; o.visible_diffuse = o.visible_glossy = o.visible_transmission = o.visible_shadow = o.visible_camera = False
    out = {'device': dev, 'px': [W_, H_], 'samples': samples, 'lamps': len(lamps())}

    def sheet(tag, on, bare, r, scale=1):
        """One bake, softened by r pixels either way."""
        for n in ('stock',): obs[n].hide_render = bare
        for o in own: o.hide_render = bare
        obs['posts'].hide_render = bare
        for n in ('waist', 'over'): obs[n].hide_render = n != on
        w, h = W_ // scale, H_ // scale; tgt = obs[on]
        img = bpy.data.images.new('lm' + tag, w, h, alpha=False, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
        nt = tgt.data.materials[0].node_tree; nd = nt.nodes.new('ShaderNodeTexImage'); nd.image = img
        for x in nt.nodes: x.select = False
        nd.select = True; nt.nodes.active = nd
        bpy.ops.object.select_all(action='DESELECT'); tgt.select_set(True); bpy.context.view_layer.objects.active = tgt
        try: bpy.ops.wm.redraw_timer(type='DRAW_WIN_SWAP', iterations=1)
        except Exception: pass
        t0 = time.time(); bk = sc.render.bake; bk.use_pass_direct = bk.use_pass_indirect = True; bk.use_pass_color = False; bk.margin_type = 'EXTEND'
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=48 // scale, margin_type='EXTEND', use_clear=True)
        out['s_' + tag] = round(time.time() - t0, 1)
        a = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(a); a = a.reshape(h, w, 4)[:, :, :3].mean(axis=2); nt.nodes.remove(nd)
        if r:
            p = np.pad(a, r, 'edge'); a = sum(p[r + dy:r + dy + h, r + dx:r + dx + w] for dy in range(-r, r + 1) for dx in range(-r, r + 1)) / (2 * r + 1) ** 2
        return a
    mid = lambda a: float(np.median(a[a > 1e-4]))
    bare = mid(sheet('bare', 'floor', True, 0, 4))
    R, G, C = sheet('R', 'floor', False, 1) / bare, sheet('G', 'waist', True, 5), sheet('B', 'over', False, 4)
    rgb = np.ones((H_, W_, 4), dtype=np.float32)
    for i, a in enumerate((R, G / mid(G), C / mid(C))):
        rgb[:, :, i] = np.clip(a * 0.5, 0, 1); out['RGB'[i] + '_5_50_95'] = [round(float(np.percentile(rgb[:, :, i], q)), 3) for q in (5, 50, 95)]
    # (Outside, along the front past the entrance, nothing reads it: one plain grey.)
    rgb[int((SD + 0.6) / (SD + SBZ) * H_):, int((SEW + 0.6) / SW * W_):, :3] = 0.5
    im = bpy.data.images.new('pardons_lm', W_, H_, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(rgb.ravel())
    im.filepath_raw = path; im.file_format = 'WEBP'; im.save(quality=96); out['lm_kB'] = round(os.path.getsize(path) / 1000)
    return out
