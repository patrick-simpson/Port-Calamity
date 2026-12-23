# realcars.py <kind> check: the numbers and rules a small car must meet, from <work>/<kind>.pkl, and quick pictures of every
# level (<work>/look_*.jpg) drawn without Blender or the game. Magenta in a picture is the back of a face: a hole in the game.
import numpy as np

# triangles / points: near, street, far; triangles of one wheel at the three levels; shipped bytes of <kind>.glb
BUDGET = dict(bolt=((15583, 16230), (12332, 11984), (1606, 1435), 612928), cmax=((14908, 14690), (11188, 10217), (1646, 1365), 554816), f150=((13482, 13572), (9344, 8488), (1504, 1203), 560000),
              outback=((14163, 14832), (10190, 9739), (1562, 1257), 560000), rav4=((13744, 13962), (9802, 9181), (1478, 1158), 560000))
WHEEL = (2340, 950, 132)
BEND, BENDS = .1016, ('Hood', 'Door_Front', 'Door_Rear', 'Wing_L', 'Wing_R')      # 4 in: skins a crash can bend


def normals(p, k=6):
    """the shortest a normal gets anywhere inside each triangle: near zero gives the game's shader a broken pixel, which its
    reflections spread into black blocks"""
    B = np.array([(i / k, j / k, 1 - (i + j) / k) for i in range(k + 1) for j in range(k + 1 - i)]); return np.linalg.norm(np.einsum('bk,fkc->bfc', B, p['N'][p['F']]), axis=2).min(0)


def check(kind, D, work, m):
    import kit, look
    from PIL import Image
    bad = []; say = lambda ok, *t: (print('ok  ' if ok else 'BAD ', *t), bad.append(' '.join(map(str, t))) if not ok else 0); b = BUDGET[kind]
    for n, ps, (t, v) in zip(('near', 'street', 'far'), D['levels'] + [D['far']], b): a = kit.count(ps); say(a[0] <= t and a[1] <= v, n, 'triangles / points', *a, 'allowed', t, v)
    for i, ps in enumerate(D['wheels']): say(kit.count(ps)[0] <= WHEEL[i], 'wheel', i, 'triangles', kit.count(ps)[0], 'allowed', WHEEL[i])
    bends = getattr(m, 'BENDS', BENDS)
    for i, ps in enumerate(D['levels']):
        e = {p['name']: float(kit.longest(p)) for p in ps if p['name'] in bends and p.get('side') != -1}; say(len(e) and max(e.values()) <= BEND, f'level {i} longest edge, m', {k: round(x, 4) for k, x in e.items()}, 'allowed', BEND)
        k = {int(p.get('mark', 0)) for p in ps}; say({1, 2, 3} <= k or {1, 2} <= k, f'level {i} part marks (1 hood, 2 left front door, 3 right)', sorted(k))
    for n, ps in [('level 0', D['levels'][0]), ('level 1', D['levels'][1]), ('far', D['far'])] + [(f'wheel {i}', w) for i, w in enumerate(D['wheels'])]:
        lo = min((normals(p).min(), p['name']) for p in ps); say(lo[0] > .1 and all(np.isfinite(p['V']).all() and np.isfinite(p['N']).all() for p in ps), n, 'shortest normal', round(float(lo[0]), 3), lo[1])
        f = [np.linalg.norm(np.cross(p['V'][p['F'][:, 1]] - p['V'][p['F'][:, 0]], p['V'][p['F'][:, 2]] - p['V'][p['F'][:, 0]]), axis=1).min() for p in ps]; say(min(f) > 0, n, 'flat triangles', sum(x == 0 for x in f))
    for i, ps in enumerate(D['levels']): u = np.concatenate([p['UV01'] for p in ps]); say(u.min() >= 0 and u.max() <= 1, f'level {i} on the sheet', u.min().round(3), u.max().round(3))
    wheels = lambda i: [kit.moved(p, (np.eye(3) if s > 0 else np.diag([-1., -1., 1.]), np.array([x, s * m.TRACK / 2, m.RADIUS]))) for x in (0., -2 * m.BACK) for s in (1, -1) for p in D['wheels'][i]]
    for i, (n, ps) in enumerate(zip(('near', 'street', 'far'), D['levels'] + [D['far']])): print(n); look.views(ps + wheels(i), work(kind, f'look_{n}.jpg'), mid=-m.BACK)
    seen = look.inside(D['far'], kind, m.BACK); say(not seen, 'dashboard view, parts of the far level that show on the inside of the doors (pixels)', seen or 'none')
    # not a pass or fail: a handful of pixels along an edge is nothing, hundreds in one place are an opening. look_open.jpg shows the worst view
    eyes = [(-m.BACK + x, y, z) for z in (.3, 1.5, 2.6) for x, y in ((-5., 0), (-4., -2.), (4., -2.), (-1.5, -4.), (1.5, -4.))]; print('far, daylight through the car:', look.leaks(D['far'] + wheels(2), eyes, (-m.BACK, 0, .75), path=work(kind, 'look_open.jpg')), 'pixels in', len(eyes), 'views')
    im = Image.new('RGB', (2400, 800)); [im.paste(look.shot(D['wheels'][i], (.25, .9, .25), (0, 0, 0), 42, (800, 800), names=[]), (800 * i, 0)) for i in range(3)]; im.save(work(kind, 'look_wheels.jpg'), quality=92)
    print('CHECK', 'all right' if not bad else f'{len(bad)} to fix'); return bad
