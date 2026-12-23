# A quick look at a list of parts without Blender or the game: a small z-buffer drawer. The backs of faces show in magenta
# (the game does not draw them), so a wrong winding or a hole is seen at once.
import numpy as np
from numba import njit

COL = dict(paint=(.02, .02, .025), clad=(.05, .05, .05), trim=(.05, .05, .05), gloss=(.012, .012, .012), chrome=(.6, .6, .6), glass=(.05, .07, .08), grille=(.03, .03, .03),
           lamp_head=(.8, .8, .8), lamp_drl=(1, 1, 1), lamp_ind=(.9, .4, .05), lamp_tail=(.5, .02, .02), lamp_brake=(.8, .05, .05), lamp_rev=(.8, .8, .8), interior=(.12, .12, .12),
           seat=(.2, .2, .2), tire=(.02, .02, .02), rim=(.5, .5, .5))


@njit(cache=True, fastmath=True)
def _draw(P, Z, N, C, A, F, W, H, img, zb, nb, cb, ib):
    for t in range(F.shape[0]):
        a, b, c = F[t]; x0, y0 = P[a]; x1, y1 = P[b]; x2, y2 = P[c]
        if Z[a] < .05 or Z[b] < .05 or Z[c] < .05: continue
        ar = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)
        if ar == 0: continue
        for y in range(max(0, int(min(y0, y1, y2))), min(H - 1, int(max(y0, y1, y2)) + 1) + 1):
            for x in range(max(0, int(min(x0, x1, x2))), min(W - 1, int(max(x0, x1, x2)) + 1) + 1):
                w0 = ((x1 - x) * (y2 - y) - (y1 - y) * (x2 - x)) / ar; w1 = ((x2 - x) * (y0 - y) - (y2 - y) * (x0 - x)) / ar; w2 = 1 - w0 - w1
                if w0 < 0 or w1 < 0 or w2 < 0: continue
                iz = w0 / Z[a] + w1 / Z[b] + w2 / Z[c]
                if iz <= zb[y, x] or (A[t] < 1 and (x + y) % 2): continue
                zb[y, x] = iz; ib[y, x] = t; img[y, x] = 2 if ar > 0 else 1
                for k in range(3):
                    nb[y, x, k] = (w0 * N[a, k] / Z[a] + w1 * N[b, k] / Z[b] + w2 * N[c, k] / Z[c]) / iz; cb[y, x, k] = (w0 * C[a, k] / Z[a] + w1 * C[b, k] / Z[b] + w2 * C[c, k] / Z[c]) / iz


def shot(parts, eye, at, fov=30, size=(1200, 800), path=None, wire=False, paint=None, cull=False, ss=2, names=None, zebra=False):
    """wire: draw the triangles. cull: leave the backs of faces out, as the game does. zebra: mirrored stripes, which show every ripple."""
    W, H = size[0] * ss, size[1] * ss; eye = np.asarray(eye, float); f = np.asarray(at, float) - eye; f /= np.linalg.norm(f); r = np.cross(f, [0, 0, 1.]); r /= np.linalg.norm(r); u = np.cross(r, f); k = H / 2 / np.tan(np.radians(fov) / 2)
    V, N, C, F, A = [], [], [], [], []; n0 = 0
    for p in parts:
        t = p.get('tint'); c = np.array((paint or COL['paint']) if p['mat'] == 'paint' else COL.get(p['mat'], (.3, .3, .3)) if t is None else t, float); c = np.broadcast_to(c, (len(p['V']), 3)) * np.asarray(p['occ'])[:, None]
        V.append(p['V']); N.append(p['N']); C.append(c); F.append(p['F'] + n0); A.append(np.full(len(p['F']), .5 if p['mat'] == 'glass' else 1.)); n0 += len(p['V'])
    V, N, C, F, A = (np.concatenate(x) for x in (V, N, C, F, A)); d = V - eye; z = d @ f; zz = np.maximum(z, 1e-6); P = np.stack([W / 2 + k * (d @ r) / zz, H / 2 - k * (d @ u) / zz], 1)
    if cull:
        a, b, c = (P[F[:, i]] for i in range(3)); keep = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]) < 0; F = F[keep]; A = A[keep]
    hit = np.zeros((H, W), np.int32); zb = np.zeros((H, W)); nb = np.zeros((H, W, 3)); cb = np.zeros((H, W, 3)); ib = np.full((H, W), -1, np.int64); _draw(P, z, N, C, A, F.astype(np.int64), W, H, hit, zb, nb, cb, ib)
    n = nb / np.maximum(np.linalg.norm(nb, axis=2, keepdims=True), 1e-9); yy, xx = np.mgrid[0:H, 0:W]; vd = f + r * ((xx - W / 2) / k)[..., None] - u * ((yy - H / 2) / k)[..., None]; vd /= np.linalg.norm(vd, axis=2, keepdims=True)
    dn = (vd * n).sum(2, keepdims=True); rf = vd - 2 * dn * n; fres = .05 + .95 * (1 - np.clip(-dn[..., 0], 0, 1)) ** 5
    # a sky with a band of cloud over a dark horizon: straight lines in it show ripples in the skin
    el = rf[..., 2]; env = np.where(el > 0, .55 + .45 * np.clip(el, 0, 1), .10) * (1 - .35 * np.exp(-((el - .10) / .06) ** 2)) + 1.6 * np.exp(-((el - .45) / .05) ** 2)
    if zebra: env = np.where(np.sin(rf[..., 2] * 45) > 0, 1.6, .05); fres = .7; cb = cb * .3
    L = np.array([.4, .35, .85]); L /= np.linalg.norm(L); dif = .35 + .75 * np.clip((n * L).sum(2), 0, 1) + .15 * n[..., 2]
    im = cb * dif[..., None] + (fres * env)[..., None] * .8; im = im / (1 + im * .3); im = np.where((hit == 0)[..., None], np.array([.42, .46, .5]), im); im = np.where((hit == 2)[..., None], np.array([1, 0, 1.]), im)
    from PIL import Image, ImageDraw
    I = Image.fromarray((np.clip(im, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8))
    if wire:
        D = ImageDraw.Draw(I); iz = 1 / zz
        for t in F:
            p = P[t]; c = p.mean(0)
            if (z[t] < .05).any() or not (0 <= c[0] < W and 0 <= c[1] < H): continue
            if (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[1, 1] - p[0, 1]) * (p[2, 0] - p[0, 0]) > 0 or iz[t].mean() < zb[int(c[1]), int(c[0])] * .995: continue
            D.polygon([tuple(map(float, q)) for q in p], outline=(80, 220, 120))
    if names is not None and not cull:            # whose backs show, and (names = a list of pixels) what is at each of them
        own = np.concatenate([np.full(len(p['F']), i) for i, p in enumerate(parts)]); b = np.bincount(own[ib[hit == 2]], minlength=len(parts)) if (hit == 2).any() else np.zeros(len(parts), int)
        print('  backs:', ' '.join(f"{parts[i]['name']}{'(R)' if parts[i].get('side') else ''}:{b[i]}" for i in np.argsort(-b)[:9] if b[i] > 60))
        for x, y in names: t = ib[int(y * ss), int(x * ss)]; print('  at', (x, y), parts[own[t]]['name'] if t >= 0 else '-')
    I = I.resize(size, Image.LANCZOS)
    if path: I.save(path)
    return I


def views(parts, path, w=1000, mid=-1.3, **k):
    """front three-quarter, side, rear three-quarter, from above: one sheet"""
    from PIL import Image
    c = np.array([mid, 0, .72]); S = [shot(parts, c * [1, 0, 0] + e, c, 26, (w, int(w * .55)), names=[], **k) for e in ((4.8, 3.6, 1.5), (0, 6.6, 1.0), (-4.8, 3.6, 1.5), (3.6, 1.7, 4.4))]
    im = Image.new('RGB', (w * 2, S[0].size[1] * 2))
    for i, s in enumerate(S): im.paste(s, ((i % 2) * w, (i // 2) * s.size[1]))
    im.save(path, quality=92)


def dash(kind, wz=(.58, .64)):
    """the plain cab the game draws round the driver in the dashboard view (src/fx/cabView.ts buildDash), read off the game's own
    tables: the eye, how far out the inside of the doors is, where the dash begins and ends ahead. The game's frame, m."""
    import os, re
    src = lambda f: open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'src', f), encoding='utf8').read(); num = lambda t: {k: float(v) for k, v in re.findall(r'(\w+): (-?[\d.]+)', t)}
    ts = src('fx/cabView.ts'); c = num(re.search(r'\n  %s: \{ (cw: [^}]*)\}' % kind, ts)[1]); w = float(re.search(r"kind: '%s'.*?width: ([\d.]+)" % kind, src('ent/vehicleSpecs.ts'), re.S)[1]); truck = "'%s'" % kind in re.search(r'TRUCK_KINDS[^\n]*', ts)[0]
    eye = np.array([.37 * (w / 2) / .917, min(1.2 + c['e'], c['roof'] - .215), c['cw'] - .98]); return eye, w / 2 - .10, (eye[2] + wz[truck] + .16, max(c['cw'] + .1, eye[2] + wz[truck] + .5))


def inside(parts, kind, back, step=.012):
    """In the dashboard view the driver's own car is the far level, behind the plain cab of dash(). What of it stands in front of the
    doors' inside, with its front to the driver, shows on the door panel. Returns {part: pixels on a 1080 screen}; {} is right."""
    eye, wall, front = dash(kind); out = {}
    for p in parts:
        V = np.stack([p['V'][:, 1], p['V'][:, 2], p['V'][:, 0] + back], 1); T = V[p['F']]; n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); T = T[((eye - T[:, 0]) * n).sum(1) > 0]
        for t in T:
            k = int(np.ceil(max(np.linalg.norm(t - np.roll(t, 1, 0), axis=1)) / step)) + 1; i, j = np.meshgrid(np.arange(k), np.arange(k)); q = i + j < k; u, v = (i[q] + 1 / 3) / k, (j[q] + 1 / 3) / k
            x = t[0] + u[:, None] * (t[1] - t[0]) + v[:, None] * (t[2] - t[0]); d = eye - x; r = np.linalg.norm(d, axis=1); n = np.cross(t[1] - t[0], t[2] - t[0]); a = np.abs(d @ n) / 2 / len(x) / r ** 3
            x = (np.abs(x[:, 0]) < wall) & (np.abs(x[:, 0]) > wall - .2) & (x[:, 1] > eye[1] - .7) & (x[:, 1] < eye[1]) & (x[:, 2] > eye[2] - .3) & (x[:, 2] < front[0])
            if x.any(): out[p['name']] = out.get(p['name'], 0) + float(a[x].sum()) * (540 / np.tan(np.radians(36))) ** 2
    return {k: round(v) for k, v in out.items() if v >= 1}


def leaks(parts, eyes, at=(-1.3, 0, .8), fov=34, size=(1500, 1000), path=None, most=6):
    """Looks for openings: from every eye it counts the pixels where the road or the sky shows through the car, because only the
    back of a face is there (the game leaves backs out) or nothing at all. Glass counts as solid. Prints the worst views and the
    parts round the openings; path: a picture of the worst one, openings in magenta. Returns the sum over all views."""
    import cv2
    parts = [dict(p, mat='trim') if p['mat'] == 'glass' else p for p in parts]; W, H = size; found = []; own = np.concatenate([np.full(len(p['F']), i) for i, p in enumerate(parts)]); V, F, n0 = [], [], 0
    for p in parts: V.append(p['V']); F.append(p['F'] + n0); n0 += len(p['V'])
    V, F = np.concatenate(V), np.concatenate(F).astype(np.int64); none = np.zeros((len(V), 3)); solid = np.ones(len(F)); buf = np.zeros((H, W, 3)); at = np.asarray(at, float)
    for e in eyes:
        eye = np.asarray(e, float); f = at - eye; f /= np.linalg.norm(f); r = np.cross(f, [0, 0, 1.]); r /= np.linalg.norm(r); u = np.cross(r, f); k = H / 2 / np.tan(np.radians(fov) / 2); d = V - eye; z = d @ f; zz = np.maximum(z, 1e-6)
        P = np.stack([W / 2 + k * (d @ r) / zz, H / 2 - k * (d @ u) / zz], 1); a, b, c = (P[F[:, i]] for i in range(3)); front = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0]) < 0; hits = []
        for q in (np.ones(len(F), bool), front): hit = np.zeros((H, W), np.int32); ib = np.full((H, W), -1, np.int64); _draw(P, z, none, none, solid, F[q], W, H, hit, np.zeros((H, W)), buf, buf, ib); hits.append((hit > 0, ib))
        (all_, ia), (seen, _i) = hits; n, lab, st, _c = cv2.connectedComponentsWithStats((~all_).astype(np.uint8), connectivity=4)
        hole = np.isin(lab, [q for q in range(1, n) if st[q, 4] < .01 * W * H and st[q, 0] > 0 and st[q, 1] > 0 and st[q, 0] + st[q, 2] < W and st[q, 1] + st[q, 3] < H]) | all_ & ~seen
        b = np.bincount(own[ia[(cv2.dilate(hole.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & (ia >= 0)]], minlength=len(parts)); found.append((int(hole.sum()), tuple(round(float(x), 2) for x in eye), {parts[i]['name']: int(b[i]) for i in np.argsort(-b)[:5] if b[i]}, hole, seen))
    found.sort(key=lambda q: -q[0])
    for q in found[:most]: print(f'  open: {q[0]} pixels, seen from {q[1]}', q[2])
    if path: from PIL import Image; q = found[0]; im = np.where(q[4][..., None], 190, 90).astype(np.uint8).repeat(3, 2); im[q[3]] = (255, 0, 255); Image.fromarray(im).save(path)
    return sum(q[0] for q in found)
