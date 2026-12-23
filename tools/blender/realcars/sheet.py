# The picture sheet (which panel sits where on the kind's one 1024 x 1024 picture) and the .glb writer.
# numpy only: used by plain Python to pack, and inside Blender to write the finished file.
import json, struct
import numpy as np

SIZE = 1024
# The game's material table (tools/blender/cars.py make_materials): name -> metalness, roughness. The game reads both.
MATS = dict(paint=(.6, .28), trim=(0., .6), chrome=(1., .08), glass=(0., .03), lamp_head=(.9, .14), lamp_tail=(0., .1), lamp_brake=(0., .1), lamp_rev=(0., .1), lamp_ind=(0., .1),
            lamp_drl=(0., .1), interior=(0., .8), gloss=(0., .06), grille=(.25, .38), seat=(0., .9), tire=(0., .85), rim=(.85, .24))


# ── Packing ──────────────────────────────────────────────────────────────────

def fit_charts(levels):
    """levels: [parts of LOD0, parts of LOD1]. Moves every chart to start at (0, 0); a street part whose chart the near level
    has too is laid over it. Returns {chart: (uv triangles of both levels, meters)}."""
    box0 = {}; tris = {}
    for lod, parts in enumerate(levels):
        got = {}
        for p in parts:
            if p.get('side'): continue
            b = got.setdefault(p['chart'], [np.full(2, 9e9), np.full(2, -9e9)]); b[0] = np.minimum(b[0], p['UV'].min(0)); b[1] = np.maximum(b[1], p['UV'].max(0))
        for p in parts:
            c = p['chart']; lo, hi = got[c]; uv = p['UV'] - lo
            if c in box0:
                k = box0[c] / np.maximum(hi - lo, 1e-9)
                if (np.abs(k - 1) > .004).any(): uv = uv * k
            p['uv'] = uv
            if not p.get('side'): tris.setdefault(c, []).append(uv[p['F']])
        for c, (lo, hi) in got.items(): box0.setdefault(c, hi - lo)
    return {c: np.concatenate(t) for c, t in tris.items()}


def _mask(tri, k, g, turn):
    """the chart drawn k cells to the meter, one cell of margin all round"""
    import cv2
    t = tri[..., ::-1] * [1, 1] if turn else tri; w, h = (np.ceil(t.reshape(-1, 2).max(0) * k) + 1).astype(int) + 2; m = np.zeros((h, w), np.uint8); q = np.round((t * k + 1.5) * 16).astype(np.int32)
    for a in q: cv2.fillConvexPoly(m, a, 1, lineType=cv2.LINE_8, shift=4); cv2.polylines(m, [a], True, 1, 1, cv2.LINE_8, shift=4)
    return cv2.dilate(m, np.ones((3, 3), np.uint8))


def pack(charts, weight, grid=512, tries=9, tall=.0):
    """charts from fit_charts; weight(name) -> how much sharper than plain this chart should be. Returns {chart: (scale, turn, x, y)}:
    uv01 = (uv [turned] * scale + (x, y)), and prints how full the sheet is. Biggest first, each at the lowest place it fits."""
    from scipy.fft import rfft2, irfft2
    W = {c: weight(c) for c in charts}; area = lambda t: np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 1, 1] - t[:, 0, 1]) * (t[:, 2, 0] - t[:, 0, 0])).sum() / 2

    def attempt(k):
        occ = np.zeros((grid, grid), np.float32); out = {}; order = sorted(charts, key=lambda c: -np.ptp(charts[c].reshape(-1, 2), axis=0).max() * W[c])
        for c in order:
            best = None; FO = rfft2(occ)
            for turn in (0, 1):
                m = _mask(charts[c], k * W[c], grid, turn); h, w = m.shape
                if h > grid or w > grid: continue
                free = irfft2(FO * np.conj(rfft2(m.astype(np.float32), (grid, grid))), (grid, grid))[:grid - h + 1, :grid - w + 1] < .5; ys, xs = np.nonzero(free)
                if not len(ys): continue
                sc = ys * 1. + h * .5 + xs * .15; i = int(sc.argmin())
                if best is None or sc[i] < best[0]: best = (sc[i], turn, xs[i], ys[i], m)
            if best is None: return None
            _s, turn, x, y, m = best; occ[y:y + m.shape[0], x:x + m.shape[1]] += m; out[c] = (k * W[c] / grid, turn, (x + 1.5) / grid, (y + 1.5) / grid)
        return out, float((occ > 0).mean())
    lo = np.sqrt(.25 * grid * grid / sum(area(t) * W[c] ** 2 for c, t in charts.items())); hi = lo * 2.2; best = None
    for _ in range(tries):
        mid = (lo + hi) / 2 if best or _ else lo; r = attempt(mid)
        if r: best = (mid, r); lo = mid
        else: hi = mid
        if best is None and _ > 3: lo *= .7
    for f in (1.12, 1.09, 1.06, 1.04, 1.02):       # the search is greedy: a little more may still fit
        r = attempt(best[0] * f)
        if r: best = (best[0] * f, r); break
    k, (out, full) = best; print(f'sheet: {len(out)} charts, {k * SIZE / grid:.0f} pixels to the meter, {full:.0%} full'); return out


def place(parts, spots):
    for p in parts:
        s, turn, x, y = spots[p['chart']]; uv = p['uv'][:, ::-1] if turn else p['uv']; p['UV01'] = np.clip(uv * s + [x, y], 0, 1)


def raster(p, val, size=SIZE):
    """picture (row, column) of every pixel this part covers, and val (one number for each point) there"""
    q = np.c_[p['UV01'][:, 0], 1 - p['UV01'][:, 1]] * size - .5; R, C, X = [], [], []
    for f in p['F']:
        a, b, c = q[f]; lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int), 0); hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int), size - 1); x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1)); x, y = x.ravel(), y.ravel()
        d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(d) < 1e-9: continue
        s = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / d; t = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / d; k = (s > -.02) & (t > -.02) & (s + t < 1.02); R.append(y[k]); C.append(x[k]); X.append(val[f[0]] * (1 - s - t)[k] + val[f[1]] * s[k] + val[f[2]] * t[k])
    return np.concatenate(R), np.concatenate(C), np.concatenate(X)


def smooth(n, parts, size=SIZE):
    """takes the bumps of these parts out of the picture n, one pixel past their edges as well"""
    for p in parts:
        r, c, _v = raster(p, p['UV'][:, 0], size)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1): n[np.clip(r + i, 0, size - 1), np.clip(c + j, 0, size - 1)] = (128, 128, 255)
    return n


def past_middle(m, ps, size=SIZE, reach=8):
    """the filled chart m carried on `reach` pixels past the car's middle line, where it meets its own mirror image: no edge there"""
    import cv2
    for p in ps:
        q = np.c_[p['UV01'][:, 0], 1 - p['UV01'][:, 1]] * size; mid = np.abs(p['V'][:, 1]) < 1e-5
        for f in p['F'][mid[p['F']].sum(1) == 2] if p.get('centre') else ():
            a, b, c = q[f[mid[f]][0]], q[f[mid[f]][1]], q[f[~mid[f]][0]]; n = np.array([a[1] - b[1], b[0] - a[0]]) / max(np.hypot(*(b - a)), 1e-9); n = n * (-reach if n @ (c - a) > 0 else reach); cv2.fillConvexPoly(m, np.round(np.array([a, b, b + n, a + n]) * 16 - 8).astype(np.int32), 1, shift=4)
    return m


def clean(n, o, levels, size=SIZE, blot_=.6):
    """The rim of every cut panel, about 3 pixels, takes the value just inside it: there the small car's straight edge runs
    now inside, now outside the big car's curved one, and the bake comes out as a dotted line. Painted panels get an even
    dark line for the gap instead, but not along the middle of the car, where a panel only meets its own mirror image. Normals that point into the car (the big car's face was wound the other way) are turned round."""
    import cv2
    from scipy.ndimage import distance_transform_edt
    v = n.astype(float) / 127.5 - 1; back = v[..., 2] < -.05; v[back] *= -1; n = np.clip(np.round((v + 1) * 127.5), 0, 255).astype(np.uint8); n[v[..., 2] < .25] = (128, 128, 255); charts = {}
    for ps in levels:
        for p in ps:
            if not p.get('side') and p.get('cut') and p['mat'] != 'glass': charts.setdefault(p['chart'], []).append(p)
    for c, ps in charts.items():
        m = np.zeros((size, size), np.uint8); q = [np.round(np.c_[p['UV01'][:, 0], 1 - p['UV01'][:, 1]][p['F']] * size * 16 - 8).astype(np.int32) for p in ps]
        for t in np.concatenate(q): cv2.fillConvexPoly(m, t, 1, shift=4)
        r, k = np.nonzero(m); b = slice(max(r.min() - 6, 0), r.max() + 7), slice(max(k.min() - 6, 0), k.max() + 7); d = cv2.distanceTransform(np.pad(past_middle(m.copy(), ps, size)[b], 1), cv2.DIST_L2, 5)[1:-1, 1:-1]; m = m[b]; core = (d > 3.2) & (m > 0); rim = (cv2.dilate(m, np.ones((9, 9), np.uint8)) > 0) & ~core
        if core.sum() < 12: rim = m > 0; n[b][rim] = (128, 128, 255); continue
        i, j = distance_transform_edt(~core, return_distances=False, return_indices=True); far = np.hypot(*np.meshgrid(*(np.arange(s) for s in m.shape), indexing='ij') - np.array([i, j])) > 9; O, N = o[b], n[b]
        N[rim] = N[i, j][rim]; O[rim] = O[i, j][rim]; N[rim & far] = (128, 128, 255)
        if ps[0]['mat'].startswith('lamp') or ps[0]['name'].startswith('Turn'): O[m > 0] = .55 + .45 * O[m > 0]        # a lamp's bowl is bright inside
        if ps[0]['mat'] == 'paint':         # a small black blot in the middle of a skin: there the bake reached something inside the car
            k_, spot, st, _c = cv2.connectedComponentsWithStats(cv2.dilate((core & (O < blot_)).astype(np.uint8), np.ones((5, 5), np.uint8)), connectivity=8); near_rim = np.unique(spot[~(d > 5.5)])
            blot = np.isin(spot, [q for q in range(1, k_) if q not in near_rim and max(st[q, 2:4]) < 40]) & core
            if blot.any(): i, j = distance_transform_edt(blot | ~core, return_distances=False, return_indices=True); O[blot] = O[i, j][blot]; N[blot] = N[i, j][blot]; print('  blot taken out:', c, int(blot.sum()), 'pixels')
        if ps[0]['mat'] == 'paint': O[rim & (d < 2.6)] *= .82; O[rim & (d < 1.5)] *= .7
    return n, o


# ── Writing ──────────────────────────────────────────────────────────────────

def to_game(V, back):
    """big car's frame (X forward, Y left, Z up, origin under the front axle) -> the game's (X left, Y up, Z forward, origin midway)"""
    return np.stack([V[:, 1], V[:, 2], V[:, 0] + back], 1)


class Glb:
    def __init__(self): self.bin = bytearray(); self.j = dict(asset=dict(version='2.0', generator='realcars.py'), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[], accessors=[], bufferViews=[], extensionsUsed=['KHR_materials_clearcoat']); self.mat = {}

    def _acc(self, a, kind, target, norm=False, bounds=False):
        ct = {np.dtype('f4'): 5126, np.dtype('u2'): 5123, np.dtype('u1'): 5121, np.dtype('u4'): 5125}[a.dtype]
        while len(self.bin) % 4: self.bin.append(0)
        b = a.tobytes(); v = dict(buffer=0, byteOffset=len(self.bin), byteLength=len(b), target=target); stride = a.strides[0]
        if target == 34962 and a.dtype == np.dtype('u1'): v['byteStride'] = stride
        self.bin += b; self.j['bufferViews'].append(v); r = dict(bufferView=len(self.j['bufferViews']) - 1, componentType=ct, count=len(a), type=kind)
        if norm: r['normalized'] = True
        if bounds: r['min'] = [float(x) for x in a.min(0)]; r['max'] = [float(x) for x in a.max(0)]
        self.j['accessors'].append(r); return len(self.j['accessors']) - 1

    def material(self, n):
        if n not in self.mat:
            m, r = (float(np.float32(x)) for x in MATS[n]); d = dict(name=n, pbrMetallicRoughness=dict(metallicFactor=m, roughnessFactor=r))
            if n == 'glass': d['pbrMetallicRoughness']['baseColorFactor'] = [1, 1, 1, .45]; d['alphaMode'] = 'BLEND'
            if n == 'paint': d['extensions'] = dict(KHR_materials_clearcoat=dict(clearcoatFactor=1, clearcoatRoughnessFactor=.04))
            self.j['materials'].append(d); self.mat[n] = len(self.j['materials']) - 1
        return self.mat[n]

    def mesh(self, name, parts, back=0., marks=False, uv=True):
        """one node with one primitive per material (v turned over: a .glb counts it from the top). parts: V, N, F, C (n,4 linear 0..1), UV01, mark"""
        prims = []; tris = pts = 0
        for m in [m for m in MATS if any(p['mat'] == m for p in parts)]:
            q = [p for p in parts if p['mat'] == m]; V = np.concatenate([to_game(p['V'], back) for p in q]); N = np.concatenate([to_game(p['N'], 0) for p in q]); C = np.concatenate([p['C'] for p in q]); U = np.concatenate([p['UV01'] for p in q]) * [1, -1] + [0, 1]; M = np.concatenate([np.full(len(p['V']), p['mark']) for p in q])
            off = np.cumsum([0] + [len(p['V']) for p in q[:-1]]); F = np.concatenate([p['F'] + o for p, o in zip(q, off)]); C = np.round(np.clip(C, 0, 1) * 65535).astype('u2')
            # points that agree in everything are one point
            key = np.c_[np.round(V * 5e4), np.round(N * 500), np.round(U * 8192), C // 64, M].astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); F = inv[F]; F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
            V, N, C, U, M = V[first], N[first], C[first], U[first], M[first]; N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
            at = dict(POSITION=self._acc(V.astype('f4'), 'VEC3', 34962, bounds=True), NORMAL=self._acc(N.astype('f4'), 'VEC3', 34962), COLOR_0=self._acc(C, 'VEC4', 34962, norm=True))
            if uv: at['TEXCOORD_0'] = self._acc(U.astype('f4'), 'VEC2', 34962)
            if marks and M.any(): at['_PART'] = self._acc(np.c_[M, M * 0, M * 0, M * 0].astype('u1'), 'VEC4', 34962)
            idx = F.astype('u2').ravel() if len(V) < 65535 else F.astype('u4').ravel(); prims.append(dict(attributes=at, indices=self._acc(idx, 'SCALAR', 34963), material=self.material(m))); tris += len(F); pts += len(V)
        self.j['meshes'].append(dict(name=name, primitives=prims)); self.node(name, mesh=len(self.j['meshes']) - 1); return tris, pts

    def node(self, name, **k): self.j['nodes'].append(dict(name=name, **k)); self.j['scenes'][0]['nodes'].append(len(self.j['nodes']) - 1)

    def write(self, path):
        while len(self.bin) % 4: self.bin.append(0)
        self.j['buffers'] = [dict(byteLength=len(self.bin))]; t = json.dumps(self.j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4); n = 28 + len(t) + len(self.bin)
        with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, n) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(self.bin), 0x004E4942) + bytes(self.bin))
        return n
