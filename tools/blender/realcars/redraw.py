# Pictures drawn from the recording instead of baked. A lamp is a flat sheet on the small car, and a ray from a flat sheet
# finds a clear cover, a wall or nothing at all; here the big car's own small parts (reflectors, bowls, ribs) are laid on the
# surface they sit under, the outermost one wins, and shade and slope go into the two pictures where that sheet lies.
import numpy as np
import shapely
from kit import evaluator, unit
from sheet import raster


class Picture:
    """what one sees looking straight at a surface S: height over it, slope and brightness on an even grid of its two parameters"""
    def __init__(self, S, a0, a1, b0, b1, step=.0005):
        self.S, self.a0, self.b0, self.step = S, a0, b0, step; self.a, self.b = np.arange(a0, a1, step), np.arange(b0, b1, step); A, B = np.meshgrid(self.a, self.b, indexing='ij'); self.q = np.stack([A, B], -1); sh = A.shape
        self.P = S.ev(A.ravel(), B.ravel()).reshape(*sh, 3); self.out = (S.normal(A.ravel(), B.ravel()) * S.sign).reshape(*sh, 3); self.h = np.full(sh, -9.); self.N = self.out.copy(); self.c = np.zeros(sh)

    def _slope(self, X, i, j):
        w = unit(np.cross(np.gradient(X, axis=0), np.gradient(X, axis=1)).reshape(-1, 3)).reshape(X.shape); return np.where((w * self.out[i, j]).sum(-1, keepdims=True) < 0, -w, w)

    def _lay(self, i, j, ok, h, N, c):
        k = ok & (h > self.h[i, j]); s = np.zeros(self.h.shape, bool); s[i, j] = k; self.h[s] = h[k]; self.N[s] = N[k]; self.c[s] = c

    def panel(self, sp, c):
        area = shapely.Polygon(sp['poly'], [q for q in sp['holes'] if len(q) > 2]).buffer(0); x0, y0, x1, y1 = area.bounds; i, j = (slice(max(int((lo - o) / self.step), 0), max(int((hi - o) / self.step) + 2, 0)) for lo, hi, o in ((x0, x1, self.a0), (y0, y1, self.b0)))
        q = self.q[i, j]
        if min(q.shape[:2]) < 3: return
        X = evaluator(sp)[0](q.reshape(-1, 2)).reshape(q.shape[:2] + (3,)); self._lay(i, j, shapely.contains_xy(area, q[..., 0], q[..., 1]), ((X - self.P[i, j]) * self.out[i, j]).sum(-1), self._slope(X, i, j), c)

    def grid(self, sp, c):
        G = sp['G']; G = np.concatenate([G, G[:1]]) if sp.get('closeu') else G; G = np.concatenate([G, G[:, :1]], 1) if sp.get('closev') else G; V = G.reshape(-1, 3); q = self.S.inv(V); h = ((V - self.S.ev(q[:, 0], q[:, 1])) * self.S.normal(q[:, 0], q[:, 1]) * self.S.sign).sum(1)
        n, m = G.shape[:2]; k = np.arange(n * m).reshape(n, m); Q = np.stack([k[:-1, :-1], k[1:, :-1], k[1:, 1:], k[:-1, 1:]], -1).reshape(-1, 4); T = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]); x = (q - [self.a0, self.b0]) / self.step
        for t in T:
            a, b, d = x[t]; lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), d)).astype(int), 0); hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), d)).astype(int) + 1, self.h.shape); area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
            if (hi <= lo).any() or abs(area) < 1e-6: continue
            X, Y = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]), indexing='ij'); u = ((X - a[0]) * (d[1] - a[1]) - (Y - a[1]) * (d[0] - a[0])) / area; v = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / area; ok = (u > -.01) & (v > -.01) & (u + v < 1.01)
            w = np.cross(V[t[1]] - V[t[0]], V[t[2]] - V[t[0]]); w = w / max(np.linalg.norm(w), 1e-12); i, j = slice(lo[0], hi[0]), slice(lo[1], hi[1]); w = np.where((self.out[i, j] @ w)[..., None] < 0, -w, w); self._lay(i, j, ok, h[t[0]] * (1 - u - v) + h[t[1]] * u + h[t[2]] * v, w, c)

    def add(self, sp, names, c):
        """every recorded part whose name (without its number) is in names, with brightness c"""
        for k, s in sp.items():
            if s['name'] in names: (self.panel if s['kind'] == 'panel' else self.grid)(s, c)
        return self

    def shade(self, light=(.35, 0., .94), low=.35, deep=0., reach=.006):
        """brightness times how far each spot looks to the light (forward of the surface and up), and darker down between walls"""
        import cv2
        up = unit(np.gradient(self.P, axis=1).reshape(-1, 3)).reshape(self.P.shape); l = unit((self.out * light[2] + up * light[0]).reshape(-1, 3)).reshape(self.P.shape); s = low + (1 - low) * np.clip((self.N * l).sum(-1), 0, 1)
        if deep: h = np.where(self.h < -1, self.h[self.h > -1].min(), self.h); s = s * np.clip(1 - deep * np.maximum(cv2.GaussianBlur(h, (0, 0), reach / self.step) - h, 0) / reach, .15, 1)
        return self.c * s


def onto(n, o, parts, pic, shade, where=None, slope=1.):
    """the picture goes on every spot of these parts' sheets. where(a, b): only there."""
    from scipy.ndimage import map_coordinates
    size = len(o)
    for p in parts:
        X = np.stack([raster(p, p['V'][:, k], size)[2] for k in range(3)], 1); r, c, _v = raster(p, p['V'][:, 0], size); q = pic.S.inv(X); k = np.ones(len(q), bool) if where is None else where(q[:, 0], q[:, 1]); r, c, X, q = r[k], c[k], X[k], q[k]
        at = ((q - [pic.a0, pic.b0]) / pic.step).T; take = lambda f: map_coordinates(f, at, order=1, mode='nearest'); o[r, c] = take(shade)
        # the slopes, in the frame of the sheet: along its two directions and out of the surface
        f = p['V'][p['F']]; u = p['UV01'][p['F']]; e1, e2, d1, d2 = f[:, 1] - f[:, 0], f[:, 2] - f[:, 0], u[:, 1] - u[:, 0], u[:, 2] - u[:, 0]; det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; det = np.where(np.abs(det) < 1e-14, 1e-14, det)[:, None]
        T, B = (e1 * d2[:, 1:] - e2 * d1[:, 1:]) / det, (e2 * d1[:, :1] - e1 * d2[:, :1]) / det; flat = dict(p, V=None); Tn, Bn = (np.stack([raster_faces(flat, W[:, k], size) for k in range(3)], 1)[k_] for W, k_ in ((unit(T), k), (unit(B), k)))
        Nn = unit(np.stack([raster(p, p['N'][:, k_], size)[2] for k_ in range(3)], 1)[k]); Tn = unit(Tn - Nn * (Tn * Nn).sum(1)[:, None]); Bn = unit(Bn - Nn * (Bn * Nn).sum(1)[:, None] - Tn * (Bn * Tn).sum(1)[:, None])
        base = unit(np.stack([take(pic.out[..., k_]) for k_ in range(3)], 1)); w = unit(np.stack([take(pic.N[..., k_]) for k_ in range(3)], 1)); w = unit(Nn + (w - base) * slope)       # how far the part leans from the surface, on the small car's own rounding
        t = np.c_[(w * Tn).sum(1), (w * Bn).sum(1), np.maximum((w * Nn).sum(1), .3)]; n[r, c] = np.clip(np.round((unit(t) + 1) * 127.5), 0, 255).astype(np.uint8)
    return n, o


def raster_faces(p, val, size):
    """as raster(), with one number for each triangle"""
    F = p['F']; q = dict(UV01=p['UV01'][F].reshape(-1, 2), F=np.arange(len(F) * 3).reshape(-1, 3)); return raster(q, np.repeat(val, 3), size)[2]
