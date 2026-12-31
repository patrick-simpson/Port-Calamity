# The texture sheet of Quorum Square (downtown3.py): painted here from numbers, nothing photographed, nothing downloaded.
#
#   python tools/blender/downtown3_sheet.py          (plain Python with numpy and Pillow; no Blender)
#
# Writes public/models/downtown3_c.webp (colour) and downtown3_s.webp (the same at half size, for phones). As downtown2_sheet.py: the strips tile
# sideways every 8 m and never up and down; the cells in the bottom rows do not tile. REG and CELL are the contract with downtown3.py.
# (The hall wears downtown2's sheet.)
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
N, NV, PAD = 1024, 1024, 4
# strip: y of its top row, rows, metres up, metres round the sheet
REG = {
    'paver': (0, 168, 1.2, 8.0),        # brick pavers, 0.1 x 0.2, running bond
    'slab': (168, 208, 1.6, 8.0),       # brushed concrete walk, scored every 1.6 m
    'granite': (376, 72, 0.5, 8.0),     # kerbs, steps, the bandstand's drum
    'mulch': (448, 136, 1.0, 8.0),      # bark on the beds
    'hedge': (584, 136, 1.0, 8.0),      # small leaves, clipped
    'board': (720, 72, 0.5, 8.0),       # painted boards, four of them
    'roof': (792, 104, 1.0, 8.0),       # green sheet metal with standing seams every half metre
    'wood': (896, 56, 0.3, 8.0),        # bench slats: varnished boards
}
CELL = {'white': (0, 960, 32, 56), 'flag': (40, 960, 112, 60), 'plaque': (160, 960, 200, 60), 'bronze': (368, 960, 64, 56), 'leaf': (440, 960, 56, 56), 'fan': (504, 956, 72, 64)}
COL = np.full((NV, N, 3), 0.6)


def noise(h, w, beta, seed, lo=0.0):
    r = np.random.default_rng(seed)
    f = np.hypot(np.fft.fftfreq(h)[:, None] * 1.0, np.fft.fftfreq(w)[None, :]); f[0, 0] = 1
    a = f ** (-beta / 2)
    if lo: a[f < 1.0 / lo] = 0
    a[0, 0] = 0
    s = np.fft.ifft2(np.fft.fft2(r.normal(size=(h, w))) * a).real
    return (s - s.mean()) / s.std()


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def srgb(*c): return np.array(c, float) / 255


def grid(name):
    y, h, m, u = REG[name]; n = h - 2 * PAD; return n, (np.arange(n) + 0.5) / n * m, (np.arange(N) + 0.5) / N * u


def put(name, c):
    y, h, *_ = REG[name]; COL[y:y + h] = np.pad(np.clip(c, 0, 1), ((PAD, PAD), (0, 0), (0, 0)), 'edge')


def paver():
    n, y, x = grid('paver'); r = np.random.default_rng(1); c = np.zeros((n, N, 3)); g = noise(n, N, 0.8, 2); big = noise(n, N, 2.4, 3)
    pal = [srgb(146, 92, 74), srgb(134, 84, 70), srgb(156, 104, 84), srgb(122, 86, 76), srgb(142, 98, 84)]
    for k in range(12):
        rows = np.where((y >= k * 0.1) & (y < (k + 1) * 0.1))[0]; yy = y[rows] - k * 0.1; d = (x - (k % 2) * 0.1) % 8; j = np.minimum((d / 0.2).astype(int), 39); dx = d - j * 0.2
        base = np.array([pal[i] for i in r.integers(0, 5, 40)]) * (1 + r.normal(0, 0.05, 40))[:, None]
        dist = np.minimum(np.minimum(dx, 0.2 - dx)[None, :], np.minimum(yy, 0.1 - yy)[:, None])
        q = sm(0.001, 0.008, dist)[..., None]; c[rows] = base[j][None] * (0.55 + 0.45 * q)
    put('paver', c * (1 + 0.045 * g + 0.045 * big)[..., None])


def slab():
    n, y, x = grid('slab'); r = np.random.default_rng(4); g = noise(n, N, 0.5, 5); big = noise(n, N, 2.6, 6); st = noise(n, N, 1.6, 7)
    c = np.ones((n, N, 1)) * srgb(184, 178, 166)[None, None]; t = (1 + r.normal(0, 0.028, 5))[np.minimum((x / 1.6).astype(int), 4)]
    dx = np.minimum(x % 1.6, 1.6 - x % 1.6)[None, :]; dy = np.minimum(y, 1.6 - y)[:, None]; d = np.minimum(dx, dy)
    c = c * t[None, :, None] * (1 + 0.03 * g + 0.035 * big - 0.05 * sm(1.0, 2.4, st))[..., None] * (1 - 0.42 * (1 - sm(0.004, 0.013, d)) + 0.03 * np.exp(-((d - 0.03) / 0.015) ** 2))[..., None]
    put('slab', c)


def granite():
    n, y, x = grid('granite'); a, b = noise(n, N, 0.3, 8), noise(n, N, 0.3, 9)
    c = srgb(168, 164, 156)[None, None] * (1 + 0.05 * noise(n, N, 1.6, 10))[..., None]; c = c * (1 - 0.32 * sm(1.0, 1.9, a))[..., None]; c = c + (srgb(214, 209, 200) - c) * (0.45 * sm(1.2, 2.0, b))[..., None]
    put('granite', c)


def mulch():
    y0, h, m, u = REG['mulch']; n = h - 2 * PAD; r = np.random.default_rng(11); im = Image.new('RGB', (N * 3, n * 3), (44, 31, 23)); d = ImageDraw.Draw(im)
    for _ in range(5200):
        X, Y, a, L = r.uniform(0, N * 3), r.uniform(0, n * 3), r.uniform(0, 6.28), r.uniform(6, 26); t = r.uniform(0.6, 1.35); col = tuple(int(v * t) for v in ((92, 62, 42), (74, 50, 36), (108, 78, 54))[r.integers(0, 3)])
        for o in (-N * 3, 0, N * 3): d.line([X + o - np.cos(a) * L, Y - np.sin(a) * L, X + o + np.cos(a) * L, Y + np.sin(a) * L], fill=col, width=int(r.integers(3, 7)))
    put('mulch', np.asarray(im.resize((N, n), Image.LANCZOS), float) / 255)


def leaves(h, w, seed, count, pal, bg, S=4, size=(5, 9), wrap=True):
    r = np.random.default_rng(seed); im = Image.new('RGB', (w * S, h * S), bg); d = ImageDraw.Draw(im)
    for i in range(count):
        X, Y, a, L = r.uniform(0, w * S), r.uniform(0, h * S), r.uniform(0, 6.28), r.uniform(*size) * S / 4; W = L * 0.42; t = (0.42 + 0.75 * i / count) * r.uniform(0.85, 1.15); col = tuple(int(min(255, v * t)) for v in pal[r.integers(0, len(pal))])
        ca, sa = np.cos(a), np.sin(a); p = [(L, 0), (L * 0.2, W), (-L * 0.8, W * 0.6), (-L, 0), (-L * 0.8, -W * 0.6), (L * 0.2, -W)]
        for o in ((-w * S, 0, w * S) if wrap else (0,)):
            d.polygon([(X + o + u * ca - v * sa, Y + u * sa + v * ca) for u, v in p], fill=col)
            d.line([X + o - L * ca, Y - L * sa, X + o + L * ca, Y + L * sa], fill=tuple(int(v * 0.86) for v in col), width=1)
    return np.asarray(im.resize((w, h), Image.LANCZOS), float) / 255


def hedge():
    n = REG['hedge'][1] - 2 * PAD; c = leaves(n, N, 12, 26000, ((70, 104, 46), (82, 116, 52), (58, 92, 42), (96, 126, 60)), (20, 30, 14)); put('hedge', c * (1 + 0.07 * noise(n, N, 2.2, 13))[..., None])


def board():
    n, y, x = grid('board'); g = noise(n, N, 1.4, 14); c = np.ones((n, N, 1)) * srgb(226, 222, 211)[None, None] * (1 + 0.018 * g)[..., None]
    yy = y % 0.125; d = np.minimum(yy, 0.125 - yy)[:, None]; put('board', c * (1 - 0.4 * (1 - sm(0.002, 0.008, d)))[..., None])


def roof():
    n, y, x = grid('roof'); pat, run = noise(n, N, 2.0, 15), np.repeat(noise(n, N, 1.0, 16)[:1], n, 0)
    c = np.ones((n, N, 1)) * srgb(66, 92, 78)[None, None] * (1 + 0.06 * pat + 0.035 * run)[..., None]; dx = np.minimum(x % 0.5, 0.5 - x % 0.5)[None, :]
    put('roof', c * (1 + 0.16 * np.exp(-(dx / 0.012) ** 2) - 0.32 * np.exp(-((dx - 0.024) / 0.012) ** 2))[..., None])


def wood():
    n, y, x = grid('wood'); c = np.zeros((n, N, 3)); r = np.random.default_rng(17); g = np.repeat(noise(8, N, 1.8, 18), int(np.ceil(n / 8)), 0)[:n]; g2 = noise(n, N, 1.2, 19)
    c[:] = srgb(134, 88, 54)[None, None] * (1 + 0.09 * g + 0.05 * g2)[..., None]; yy = y % 0.1; d = np.minimum(yy, 0.1 - yy)[:, None]; put('wood', c * (1 - 0.5 * (1 - sm(0.001, 0.006, d)))[..., None])


def cell(name, c):
    x, y, w, h = CELL[name]; COL[y:y + h, x:x + w] = np.broadcast_to(c, (h, w, 3))
    for k in (1, 2, 3):
        if y + h + k - 1 < NV: COL[y + h + k - 1, x:x + w] = COL[y + h - 1, x:x + w]
        if x + w + k - 1 < N: COL[y:y + h, x + w + k - 1] = COL[y:y + h, x + w - 1]


def cells():
    cell('white', srgb(250, 250, 250))
    x, y, w, h = CELL['flag']; S = 6; im = Image.new('RGB', (w * S, h * S)); d = ImageDraw.Draw(im)
    for i in range(13): d.rectangle([0, i * h * S / 13, w * S, (i + 1) * h * S / 13], fill=(164, 32, 44) if i % 2 == 0 else (230, 228, 222))
    d.rectangle([0, 0, w * S * 0.4, h * S * 7 / 13], fill=(34, 42, 82))
    for j in range(9):
        for i in range(6 if j % 2 == 0 else 5): px, py = (i * 2 + 1 + j % 2) * w * S * 0.4 / 12, (j + 1) * h * S * 7 / 130; d.ellipse([px - 7, py - 7, px + 7, py + 7], fill=(236, 235, 230))
    cell('flag', np.asarray(im.resize((w, h), Image.LANCZOS), float) / 255)
    x, y, w, h = CELL['plaque']; S = 6; im = Image.new('RGB', (w * S, h * S), (70, 56, 38)); d = ImageDraw.Draw(im); f = lambda px: ImageFont.truetype('C:/Windows/Fonts/georgiab.ttf', px * S)
    d.rectangle([2 * S, 2 * S, (w - 2) * S, (h - 2) * S], outline=(190, 158, 98), width=S)
    for t, px, cy in (('QUORUM SQUARE', 17, 0.3), ('LAID OUT WHEN ENOUGH OF US', 8, 0.6), ('HAD SHOWN UP TO VOTE ON IT', 8, 0.78)): d.text((w * S / 2, h * S * cy), t, font=f(px), fill=(206, 176, 116), anchor='mm')
    cell('plaque', np.asarray(im.resize((w, h), Image.LANCZOS), float) / 255)
    x, y, w, h = CELL['bronze']; cell('bronze', srgb(84, 70, 48) * (1 + 0.1 * noise(h, w, 1.8, 20))[..., None])
    x, y, w, h = CELL['leaf']; cell('leaf', leaves(h, w, 21, 420, ((84, 112, 58), (100, 128, 66), (70, 98, 50)), (30, 44, 20), 4, (12, 22), False))
    # the sunburst in the bandstand's brackets
    x, y, w, h = CELL['fan']; Y, X = np.mgrid[0:h, 0:w] / float(h); a = np.arctan2(1 - Y, X); q = np.hypot(X, 1 - Y); m = ((np.cos(a * 22) > 0.1) & (q > 0.22) & (q < 0.84)) | ((q > 0.84) & (q < 1.0)) | (q < 0.22)
    cell('fan', srgb(226, 222, 211) * np.where(m, 1.0, 0.3)[..., None])


if __name__ == '__main__':
    paver(); slab(); granite(); mulch(); hedge(); board(); roof(); wood(); cells()
    out = os.environ.get('BLD_OUT') or os.path.join(ROOT, 'public', 'models'); im = Image.fromarray((np.clip(COL, 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(os.path.join(out, 'downtown3_c.webp'), quality=88, method=6); im.resize((512, 512), Image.LANCZOS).save(os.path.join(out, 'downtown3_s.webp'), quality=88, method=6)
    print({k: '0x%02x%02x%02x' % tuple(int(v * 255) for v in COL[y + PAD:y + h - PAD].mean((0, 1))) for k, (y, h, _, _) in REG.items()})
    for f in 'cs': print(f, os.path.getsize(os.path.join(out, f'downtown3_{f}.webp')) // 1000, 'KB')
