# Runs a detailed car's own build scripts without meshing anything, and keeps what every part was asked to be:
# its outline, the surface it lies on, its holes, creases and bump, or (for a grid) its points. kit.py then meshes
# the same outlines on the same surfaces at game size, so the small car has the big one's curves and seams.
#
# Works for every car whose panels come from mesher.panel() / mesher.grid() (Bolt, F-150, Outback, RAV4). The C-Max has
# its own panel maker, panels.py: record_panels() fills the same dictionary from it.
import contextlib, io, os, sys
import numpy as np


def record(build_dir, run):
    """build_dir: the frozen copy of the car's scripts. run(): imports them and calls their build functions.
    Returns {name: spec}. A panel's spec holds the arguments of panel(); a grid's has G (nu, nv, 3), closeu, closev."""
    os.chdir(build_dir)
    if build_dir not in sys.path: sys.path.insert(0, build_dir)
    if os.path.exists('panels.py') and not os.path.exists('mesher.py'): return record_panels(run)
    import mesher
    spec = {}

    def uniq(name):
        k, i = name, 1
        while k in spec: i += 1; k = f'{name}.{i}'
        return k

    def dummy(name, mat, n=3):
        p = dict(name=name, mat=mat, v=np.zeros((n, 3), np.float32), n=np.zeros((n, 3), np.float32), t=np.zeros((0, 3), int),
                 q=np.zeros((0, 4), int), mirror=True, group='body', uv=None)
        mesher.PARTS.append(p); return p

    def panel(name, mat, S, poly, holes=(), gap=.0036, r=.0016, depth=.012, off=0., h=.010, hb=.006, rc=.006, open_=None,
              bump=None, mirror=True, flange=True, flip=False, group='body', hgap=None, lines=(), draft=0., keepuv=False, **_fine):      # (_fine: a later car's settings for edges too small to matter here)
        spec[uniq(name)] = dict(kind='panel', name=name, mat=mat, S=S, poly=np.array(poly, float), holes=[np.array(q, float) for q in holes],
                                gap=gap, off=off, open_=open_, bump=bump, mirror=mirror, rc=rc, group=group, lines=list(lines), flip=flip)
        return dummy(name, mat)

    def grid(name, mat, G, mirror=True, closeu=False, closev=False, group='body', N=None, flip=False, uv=None):
        G = np.array(G, float)
        spec[uniq(name)] = dict(kind='grid', name=name, mat=mat, G=G, mirror=mirror, closeu=closeu, closev=closev, flip=flip, group=group)
        p = dummy(name, mat); p['v'] = G.reshape(-1, 3).astype(np.float32); return p

    def raw(name, mat, V, F, **k):
        spec[uniq(name)] = dict(kind='raw', name=name, mat=mat, V=np.array(V, float), F=F, mirror=k.get('mirror', True))
        return dummy(name, mat)
    mesher.panel, mesher.grid, mesher.raw = panel, grid, raw
    with contextlib.redirect_stdout(io.StringIO()): run()
    return spec


class Turned:
    """A surface of the other panel maker, P(uv), N(uv) -> normal and both derivatives, to(points), with the methods the first
    maker's surfaces have. Its scripts look at the car from the other end (X backward, Y to the right): half a turn about Z."""
    T = np.array([-1., -1., 1.])

    def __init__(self, F, slide=None): self.F, self.slide, self.sign = F, slide, F.sgn

    def ev(self, u, v):
        X = self.F.P(np.stack([np.asarray(u, float), np.asarray(v, float)], -1))
        if self.slide is not None: X[..., 1] += np.interp(X[..., 0], *self.slide)
        return X * self.T

    def jac(self, u, v): _n, a, b = self.F.N(np.stack([np.asarray(u, float), np.asarray(v, float)], -1)); return a * self.T, b * self.T
    def normal(self, u, v): return self.F.N(np.stack([np.asarray(u, float), np.asarray(v, float)], -1))[0] * self.T
    def inv(self, P): return self.F.to(np.asarray(P, float) * self.T)


class OnLine:
    """whether a point of an outline lies on the car's middle line, where the panel only meets its own mirror image"""
    def __init__(self, cen): self.cen = list(cen)
    def __call__(self, q): q = np.asarray(q, float); return np.any([np.abs(q[:, a] - v) < .004 for a, v in self.cen], 0) if self.cen else np.zeros(len(q), bool)


def record_panels(run):
    """The second maker (C-Max): its script panels.py cuts the car's surfaces along lines, then calls panel(name, F, poly, ...) for
    each piece. The script runs up to there as it is; the calls land here. run(module, spec, panel, main): the recipe's own turn,
    main() makes the script's calls. The gap is told per side there, inset3 is how far a sheet lies under the surface."""
    from shapely.geometry import MultiPolygon, Polygon
    from shapely.ops import unary_union
    spec = {}
    with contextlib.redirect_stdout(io.StringIO()): import panels as M

    def rounded(poly, rnd, cen):    # as panel() there does it: the corners, but not where the panel crosses the car's middle
        big = lambda q: max(q.geoms, key=lambda a: a.area) if isinstance(q, MultiPolygon) else q
        if rnd and cen:
            ax, val = cen[0]; mr = lambda q: Polygon(np.array(q.exterior.coords) * ([-1, 1] if ax == 0 else [1, -1]) + ([2 * val, 0] if ax == 0 else [0, 2 * val]), [np.array(i.coords) * ([-1, 1] if ax == 0 else [1, -1]) + ([2 * val, 0] if ax == 0 else [0, 2 * val]) for i in q.interiors])
            b = big(poly); c = b.representative_point().coords[0][ax]; lo, hi = (val, val + 9) if c > val else (val - 9, val); half = Polygon([(lo, -9), (hi, -9), (hi, 9), (lo, 9)]) if ax == 0 else Polygon([(-9, lo), (9, lo), (9, hi), (-9, hi)])
            poly = unary_union([b.buffer(.00002), mr(b).buffer(.00002)]).buffer(-rnd).buffer(2 * rnd).buffer(-rnd).intersection(half)
        elif rnd: poly = poly.buffer(-rnd).buffer(2 * rnd).buffer(-rnd)
        return big(poly)

    def panel(name, F, poly, gap=.0018, roll=.0016, flange=.012, h=.007, hf=.0032, cen=(), rnd=.003, inset3=0., fine=True, rowsf=3, flat=None):
        q = rounded(poly, rnd, cen); ring = np.array(q.exterior.coords)[:-1]
        for a, v in cen: ring[np.abs(ring[:, a] - v) < .004, a] = v
        spec[name] = dict(kind='panel', name=name, mat=name, S=Turned(F), poly=ring, holes=[np.array(i.coords)[:-1] for i in q.interiors], gap=2 * gap, off=-inset3, open_=OnLine(cen) if cen else None,
                          bump=None, mirror=True, rc=roll, group='body', lines=[], flip=False)
        g = np.stack(np.meshgrid(np.linspace(*q.bounds[::2], 9), np.linspace(*q.bounds[1::2], 9)), -1).reshape(-1, 2); M.OUT[name] = dict(V=F.P(g), N=F.N(g)[0], T=np.zeros((0, 3), int), uv=g, tag=np.zeros(len(g), int))

    def main():     # the part of the script that runs only when it is started itself, without its last lines, which save the meshes
        M.open = lambda f, mode='r', *a, **k: open(os.devnull if 'w' in mode else f, mode, *a, **k)       # it writes a file on the way as well
        src = open('panels.py', encoding='utf8').read().split("if __name__=='__main__':\n", 1)[1].split('    np.savez(', 1)[0]
        import textwrap; M.panel = panel; exec(compile(textwrap.dedent(src), 'panels.py', 'exec'), vars(M)); del M.open
        if 'sill' in spec: spec['sill']['S'].slide = (vars(M)['p_'][:, 0].copy(), vars(M)['dl'].copy())       # the script straightens this one after it is made
    with contextlib.redirect_stdout(io.StringIO()): run(M, spec, panel, main)
    return spec


class Memo:
    # functools.lru_cache does not travel in a file; this does
    def __init__(self, f): self.f, self.d = f, {}
    def __call__(self, *a):
        if a not in self.d: self.d[a] = self.f(*a)
        return self.d[a]


def quicken(surface):
    """The big car's scripts build the same small splines again on every call (surfs.tab); keep them."""
    G = type(surface).ev.__globals__; k = {}
    if 'tab' not in G or 'FEATS' not in G: return
    from scipy.interpolate import PchipInterpolator

    def tab(s, xs, ys):
        q = (tuple(xs), tuple(ys))
        if q not in k: k[q] = PchipInterpolator(xs, ys)
        return k[q](np.clip(s, xs[0], xs[-1]))
    G['tab'] = tab
    for f in G['FEATS']: f.__globals__['tab'] = tab


def cached(build_dir, run, cache, keep=()):
    """record(), remembered in a file: the big car's scripts take a minute or two to start, the small car is meshed many
    times. Delete the file (or change the scripts) to record again. keep: names of globals to hand over as well."""
    import cloudpickle, glob, pickle
    new = max(os.path.getmtime(f) for f in glob.glob(os.path.join(build_dir, '*.py')))
    if os.path.exists(cache) and os.path.getmtime(cache) > new:
        with open(cache, 'rb') as f: return pickle.load(f)
    got = record(build_dir, run)
    here = os.path.normcase(os.path.abspath(build_dir))
    for m in list(sys.modules.values()):
        f = getattr(m, '__file__', None)
        if f and os.path.normcase(os.path.abspath(f)).startswith(here) and m.__name__ != '__main__': cloudpickle.register_pickle_by_value(m)
    cloudpickle.register_pickle_by_value(sys.modules[__name__])
    for m in list(sys.modules.values()):
        f = getattr(m, '__file__', None)
        if f and os.path.normcase(os.path.abspath(f)).startswith(here):
            for k, v in list(vars(m).items()):
                if hasattr(v, 'cache_info') and hasattr(v, '__wrapped__'): setattr(m, k, Memo(v.__wrapped__))
    g = {}
    for m in list(sys.modules.values()):
        f = getattr(m, '__file__', None)
        if f and os.path.normcase(os.path.abspath(f)).startswith(here):
            for k in keep:
                if k in vars(m): g[k] = vars(m)[k]
    with open(cache, 'wb') as f: cloudpickle.dump((got, g), f)
    return got, g
