# Hidden-face audit, run inside the open MifBlender Blender (inspection only, never saved).
# For each mesh object: a face is HIDDEN when every one of 16 hemisphere rays from just above it hits the same design
# within 300 m (enclosed: inside walls, under roofs, between touching parts), or it faces straight down at the base.
import os, tempfile
import bpy, math, json, os
from mathutils import Vector
from mathutils.bvhtree import BVHTree
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', '')
files = os.environ.get('HID_FILES', 'riverfront,civic,mainst,houses').split(',')
K = 16
dirs = []
for i in range(K):  # cosine-ish spiral over the hemisphere around +Z
    z = 0.05 + 0.95 * (i + 0.5) / K; r = math.sqrt(1 - z * z); a = i * 2.39996
    dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
out = {}
for f in files:
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=ROOT + f + '.glb')
    res = {}
    for ob in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
        name = ob.data.name if ob.data.name else ob.name
        lvl = name[-1] if name[-2:-1] == '_' and name[-1].isdigit() else '-'
        if lvl not in ('0', '1'): continue
        me = ob.data
        bvh = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices[:] for p in me.polygons])
        minz = min(v.co.z for v in me.vertices)
        tris_h = tris_all = 0; area_h = area_all = 0.0; bottom = 0; side = {'x': 0, 'y': 0}; side_all = {'x': 0, 'y': 0}
        for p in me.polygons:
            nt = len(p.vertices) - 2; tris_all += nt; area_all += p.area
            n = p.normal
            ax = 'x' if abs(n.x) > 0.95 else 'y' if abs(n.y) > 0.95 else None
            if ax: side_all[ax] += nt
            if n.z < -0.99 and p.center.z < minz + 0.05:
                tris_h += nt; area_h += p.area; bottom += nt; continue
            t = n.orthogonal().normalized(); b = n.cross(t)
            o = p.center + n * 0.004
            hid = True
            for d in dirs:
                w = t * d.x + b * d.y + n * d.z
                if bvh.ray_cast(o, w, 300.0)[0] is None: hid = False; break
            if hid:
                tris_h += nt; area_h += p.area
                if ax: side[ax] += nt
        r = res.setdefault(lvl, {'tris': 0, 'hidden': 0, 'area': 0.0, 'harea': 0.0, 'bottom': 0, 'designs': {}})
        r['tris'] += tris_all; r['hidden'] += tris_h; r['area'] += area_all; r['harea'] += area_h; r['bottom'] += bottom
        r['designs'][name] = [tris_all, tris_h, side_all, side]
    out[f] = res
bpy.ops.wm.read_homefile(use_empty=True)
json.dump(out, open(os.path.join(tempfile.gettempdir(), 'hidden_faces.json'), 'w'), indent=1)
result = {f: {l: [v['tris'], v['hidden'], round(100 * v['hidden'] / max(1, v['tris']), 1), v['bottom'], round(100 * v['harea'] / max(1e-9, v['area']), 1)] for l, v in r.items()} for f, r in out.items()}
