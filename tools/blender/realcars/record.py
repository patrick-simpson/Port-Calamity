# Runs a detailed car's own build scripts without meshing anything, and keeps what every part was asked to be:
# its outline, the surface it lies on, its holes, creases and bump, or (for a grid) its points. kit.py then meshes
# the same outlines on the same surfaces at game size, so the small car has the big one's curves and seams.
#
# Works for every car whose panels come from mesher.panel() / mesher.grid() (Bolt, F-150, Outback, RAV4). The C-Max has
# its own panel maker and needs an adapter that fills the same dictionary.
import contextlib, io, os, sys
import numpy as np


def record(build_dir, run):
    """build_dir: the frozen copy of the car's scripts. run(): imports them and calls their build functions.
    Returns {name: spec}. A panel's spec holds the arguments of panel(); a grid's has G (nu, nv, 3), closeu, closev."""
    os.chdir(build_dir)
    if build_dir not in sys.path: sys.path.insert(0, build_dir)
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
