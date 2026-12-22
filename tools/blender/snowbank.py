# Port Calamity's snowbanks: what a plough leaves along a kerb, sculpted by script.
#
#   blender --factory-startup --python tools/blender/snowbank.py          (add `-- sheet` for a lit picture)
#
# Writes public/models/snowbank.glb: bank0, bank1 (close up) and bankfar (beyond), each a ridge along x from -0.5 to 0.5,
# 1 high and 1 wide before src/fx/snow.ts scales it to its length, height and width, open underneath. Each vertex carries
#   POSITION float, NORMAL 8-bit, COLOR_0 8-bit linear: r the light that reaches it (occlusion, baked by casting rays at
#   the ridge and the road), g how much road grit is in it, b unused.
# Built at true size: a high-resolution heap (a windrow with a crest that wanders, slumps on both sides, the clods the
# blade rolled up lying at its foot and half sunk in its flanks), fused into one skin by a voxel remesh, then reduced.
# After an export: node tools/models/check.mjs public/models/snowbank.glb

import bpy, bmesh, os, sys, json, struct, math, random
import numpy as np
from mathutils import Vector, noise, Matrix
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'models', 'snowbank.glb')
L, H, W = 3.4, 0.62, 1.1


def heap(seed, clods, detail):
    """In Blender's frame: x along the kerb, z up."""
    off = Vector((seed * 13.7, seed * 5.1, 0)); rng = random.Random(seed)
    bm = bmesh.new(); NX, NY = 120, 48; grid = []
    for i in range(NX + 1):
        row = []
        u = i / NX; end = math.sin(math.pi / 2 * min(1, min(u, 1 - u) * 4.5)) ** 0.8; x = (u - 0.5) * L
        crest = 0.09 * noise.noise(Vector((x * 0.9, 0, 0)) + off); tall = 0.86 + 0.3 * noise.noise(Vector((x * 1.3, 4, 0)) + off)
        for j in range(NY + 1):
            v = j / NY * 2 - 1; y = v * W / 2 * (0.72 + 0.28 * end)
            t = min(1, abs(y - crest * end * 2) / (W / 2 * (0.72 + 0.28 * end)))
            # Steep near the top where the blade cut it, slumped out flat at the foot.
            prof = (1 - t ** 1.5) ** 1.15
            p = Vector((x, y, 0)) + off
            lump = noise.fractal(p * 3.2, 0.9, 2.1, 4) * 0.075 + abs(noise.noise(p * 7.0)) * 0.04 * detail
            z = H * end * tall * prof + lump * end * (0.35 + 0.65 * prof) - 0.03
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    lo = [[bm.verts.new((v.co.x, v.co.y, -0.22)) for v in row] for row in grid]
    for i in range(NX):
        for j in range(NY):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
            bm.faces.new((lo[i][j], lo[i][j + 1], lo[i + 1][j + 1], lo[i + 1][j]))
    for i in range(NX):
        for j, s in ((0, 1), (NY, -1)):
            q = (grid[i][j], lo[i][j], lo[i + 1][j], grid[i + 1][j]); bm.faces.new(q if s > 0 else q[::-1])
    for j in range(NY):
        for i, s in ((0, -1), (NX, 1)):
            q = (grid[i][j], lo[i][j], lo[i][j + 1], grid[i][j + 1]); bm.faces.new(q if s > 0 else q[::-1])
    top = [[v.co.z for v in row] for row in grid]
    for k in range(clods):
        side = 1 if k % 2 else -1; x = rng.uniform(-0.44, 0.44) * L; low = rng.random() < 0.6
        y = side * W * (rng.uniform(0.34, 0.47) if low else rng.uniform(0.12, 0.3))
        i = min(NX, max(0, round((x / L + 0.5) * NX))); j = min(NY, max(0, round((y / W + 0.5) * NY)))
        r = rng.uniform(0.045, 0.1) * (0.8 if low else 1.15); z = max(0.0, top[i][j]) + r * 0.25
        got = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r)['verts']
        sc = Vector((rng.uniform(0.8, 1.3), rng.uniform(0.8, 1.2), rng.uniform(0.65, 0.95))); o2 = Vector((k * 3.1, seed, 0))
        for v in got:
            c = v.co * (1 + 0.45 * noise.noise(v.co * (0.9 / r) + o2)); v.co = Vector((c.x * sc.x + x, c.y * sc.y + y, c.z * sc.z + z))
    me = bpy.data.meshes.new('heap'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('heap%d' % seed, me); bpy.context.scene.collection.objects.link(ob)
    return ob


def apply(ob, kind, **kw):
    m = ob.modifiers.new(kind, kind)
    for k, v in kw.items(): setattr(m, k, v)
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data; ob.modifiers.clear(); ob.data = me; bpy.data.meshes.remove(old)


def cut_floor(ob, z=-0.1):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z), plane_no=(0, 0, -1), clear_outer=True)
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(ob.data); bm.free()


def tris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def reduce(ob, want):
    apply(ob, 'DECIMATE', ratio=want / tris(ob)); cut_floor(ob)


def bake(ob, fine):
    """Normals and occlusion from the fine heap, onto the reduced one."""
    me = ob.data; bv = BVHTree.FromPolygons([v.co[:] for v in fine.vertices] + [(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)],
                                            [tuple(p.vertices) for p in fine.polygons] + [tuple(len(fine.vertices) + k for k in range(4))])
    kd = BVHTree.FromPolygons([v.co[:] for v in fine.vertices], [tuple(p.vertices) for p in fine.polygons])
    rng = np.random.default_rng(3); R = 64; u1, u2 = rng.random(R), rng.random(R)
    loc = np.stack([np.sqrt(u1) * np.cos(math.tau * u2), np.sqrt(u1) * np.sin(math.tau * u2), np.sqrt(1 - u1)], 1)
    P = []; N = []; C = []
    for v in me.vertices:
        co, n, _, _ = kd.find_nearest(v.co)
        n = (n * 0.55 + v.normal * 0.8).normalized(); t = n.orthogonal().normalized(); b = n.cross(t); o = v.co + n * 0.02
        hit = 0.0
        for l in loc:
            h = bv.ray_cast(o, t * l[0] + b * l[1] + n * l[2], 0.8)
            if h[0] is not None: hit += 1 - 0.7 * h[3] / 0.8
        ao = 1 - hit / R
        z = v.co.z / H; g = max(0, 1 - z / 0.45) * 0.75 + 0.35 * max(0, noise.fractal(v.co * 4 + Vector((9, 2, 5)), 1, 2, 3))
        P.append((v.co.x / L, v.co.z / H, -v.co.y / W)); nn = Vector((n.x, n.z, -n.y)); N.append(nn[:]); C.append((ao, min(1, max(0, g)), 0))
    I = [i for p in me.polygons for i in p.vertices]
    return np.array(P, np.float32), np.array(N), np.array(C), np.array(I, np.uint16)


class Glb:
    def __init__(self): self.bin = bytearray(); self.views = []; self.acc = []; self.meshes = []; self.nodes = []

    def put(self, a, ct, ty, norm=False, target=34962, box=False):
        while len(self.bin) % 4: self.bin.append(0)
        v = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': a.nbytes, 'target': target}
        if ct in (5120, 5121): v['byteStride'] = 4
        self.views.append(v); self.bin += a.tobytes()
        d = {'bufferView': len(self.views) - 1, 'componentType': ct, 'count': int(a.shape[0]), 'type': ty}
        if norm: d['normalized'] = True
        if box: d['min'] = [float(x) for x in a.min(0)]; d['max'] = [float(x) for x in a.max(0)]
        self.acc.append(d); return len(self.acc) - 1

    def mesh(self, name, P, N, C, I):
        n4 = np.zeros((len(P), 4), np.int8); n4[:, :3] = np.round(N * 127); c4 = np.full((len(P), 4), 255, np.uint8); c4[:, :3] = np.round(np.clip(C, 0, 1) * 255)
        at = {'POSITION': self.put(P, 5126, 'VEC3', box=True), 'COLOR_0': self.put(c4, 5121, 'VEC4', True)}
        i = len(self.acc); at['NORMAL'] = self.put(n4, 5120, 'VEC3', True)
        self.meshes.append({'name': name, 'primitives': [{'attributes': at, 'indices': self.put(I, 5123, 'SCALAR', target=34963)}]})
        self.nodes.append({'name': name, 'mesh': len(self.meshes) - 1})

    def write(self, path):
        while len(self.bin) % 4: self.bin.append(0)
        doc = {'asset': {'version': '2.0', 'generator': 'tools/blender/snowbank.py'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
               'scene': 0, 'scenes': [{'nodes': list(range(len(self.nodes)))}], 'nodes': self.nodes, 'meshes': self.meshes, 'accessors': self.acc,
               'bufferViews': self.views, 'buffers': [{'byteLength': len(self.bin)}]}
        js = json.dumps(doc, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546c67, 2, 28 + len(js) + len(self.bin)))
            f.write(struct.pack('<II', len(js), 0x4e4f534a)); f.write(js); f.write(struct.pack('<II', len(self.bin), 0x004e4942)); f.write(bytes(self.bin))


def main():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    g = Glb(); made = []
    for name, seed, clods, want in (('bank0', 1, 26, 760), ('bank1', 2, 30, 760), ('bankfar', 1, 0, 110)):
        ob = heap(seed, clods, 1.0 if clods else 0.3); apply(ob, 'REMESH', mode='VOXEL', voxel_size=0.022, use_smooth_shade=True)
        cut_floor(ob); fine = ob.data.copy(); reduce(ob, want); P, N, C, I = bake(ob, fine)
        g.mesh(name, P, N, C, I); made.append(ob)
        print('%-8s %4d verts %4d tris, height %.2f' % (name, len(P), len(I) // 3, P[:, 1].max()))
    g.write(OUT); print('wrote', OUT, os.path.getsize(OUT), 'bytes')
    for i, o in enumerate(made):
        o.location.y = i * 1.8
        for p in o.data.polygons: p.use_smooth = True


main()
