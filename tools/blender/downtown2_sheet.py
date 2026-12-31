# The one texture sheet of Main St's big buildings (downtown2.py): painted here from numbers, nothing photographed, nothing downloaded.
#
#   python tools/blender/downtown2_sheet.py          (plain Python with numpy and Pillow; no Blender)
#
# Writes public/models/downtown2_c.webp (colour), downtown2_n.webp (relief) and downtown2_s.webp (colour at half size, for phones). U runs round the sheet:
# the strips tile sideways every 8 m (the hotel's panels every 7.68 m) and never up and down; the cells in the bottom rows
# do not tile. The lower third holds what the arts center and the dorm need: two bricks, grey sheet metal, their signs; over it lies the slate of downtown3.py's library. REG and CELL below are the contract with downtown2.py, which cuts every wall into bands one strip high.
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
N, NV, PAD = 2048, 3072, 6       # the sheet is 2048 wide and 3072 high
# strip: y of its top row, rows, metres up, metres round the sheet
REG = {
    'ashlar': (0, 512, 2.0, 8.0),       # limestone blocks, four courses, thin joints
    'panel': (512, 448, 1.675, 7.68),   # the hotel's big smooth panels, one course of eight
    'granite': (960, 192, 0.75, 8.0),   # base, steps, kerbs
    'stone': (1152, 192, 0.75, 8.0),    # plain limestone: columns, trim (tinted for anything matt)
    'wood': (1344, 160, 0.8, 8.0),      # the canopy's underside: eight boards
    'key': (1504, 96, 0.42, 8.0),       # the key pattern band
    'dentil': (1600, 48, 0.2, 8.0),     # a row of small blocks under a cornice
    'slate': (1984, 64, 0.9, 8.0),      # the library's roof: six courses, 32 slates round
    'roman': (2048, 320, 1.2, 8.0),     # long thin bricks, some courses standing proud: 24 courses, 25 bricks round
    'rbrick': (2368, 320, 1.2, 8.0),    # orange-red brick in running bond: 16 courses, 36 bricks round
    'zinc': (2688, 192, 1.575, 8.0),    # weathered grey sheet metal: panels half a floor high, 16 round
}
# cell: x, y, w, h in texels
CELL = {
    'door': (0, 1656, 256, 328), 'grille': (264, 1656, 184, 184), 'transom': (456, 1656, 280, 136), 'bronze': (456, 1800, 280, 100),
    'leaf': (264, 1848, 120, 136), 'name': (744, 1656, 1040, 64), 'cafe': (744, 1728, 640, 80), 'square': (744, 1816, 400, 168),
    'blade': (1792, 1656, 112, 328), 'flag': (1152, 1816, 232, 128), 'diner': (1392, 1728, 392, 80), 'pilaster': (1392, 1816, 184, 136),
    'membrane': (1584, 1816, 200, 168), 'white': (1912, 1656, 128, 64), 'louvre': (1912, 1728, 128, 128), 'brick': (1912, 1864, 128, 120),
    'arts': (0, 2888, 1200, 72), 'artsv': (0, 2968, 560, 96), 'bank': (576, 2968, 616, 72), 'post0': (1212, 2888, 116, 172), 'post1': (1340, 2888, 116, 172), 'post2': (1468, 2888, 116, 172),
    'hall': (1604, 2888, 436, 80), 'pict': (1604, 2980, 436, 80),
}


def noise(h, w, beta, seed, lo=0.0):
    """Tiling noise with a 1/f^beta spectrum, mean 0, deviation 1. lo: drop waves longer than this many texels."""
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


COL = np.full((NV, N, 3), 0.7); HGT = np.zeros((NV, N))       # sRGB colour; relief in metres
PXM = np.full(NV, N / 8.0)                                   # texels a metre, by row (for the slopes)


def put(name, col, hgt):
    """A strip: drawn PAD rows short at each end, its edge rows repeated into the gutter."""
    y, h, m, u = REG[name]; n = h - 2 * PAD
    assert col.shape[0] == n, (name, col.shape, n)
    COL[y:y + h] = np.pad(col, ((PAD, PAD), (0, 0), (0, 0)), 'edge'); HGT[y:y + h] = np.pad(hgt, ((PAD, PAD), (0, 0)), 'edge')
    PXM[y:y + h] = n / m


def limestone(h, w, base, seed, spots=1.0):
    """Sawn limestone: a fine grain, faint beds, a few shell flecks and small pits."""
    g, bed, big = noise(h, w, 0.7, seed), noise(h, w, 2.0, seed + 1), noise(h, w, 2.8, seed + 2)
    bed = np.roll(bed, 3, 1) * 0.5 + noise(h, w, 1.5, seed + 3) * 0.5
    k = 1 + 0.022 * g + 0.016 * bed + 0.025 * big
    pit = noise(h, w, 0.5, seed + 4, 14); p = sm(2.5, 3.4, pit) * spots; fl = sm(2.7, 3.6, noise(h, w, 0.4, seed + 5, 10)) * spots
    k = k * (1 - 0.22 * p) * (1 + 0.09 * fl)
    c = base[None, None] * k[..., None]
    c[..., 0] *= 1 + 0.004 * big; c[..., 2] *= 1 - 0.008 * big
    return c, 0.00022 * g + 0.0002 * bed - 0.0011 * p


def ashlar():
    n = 512 - 2 * PAD; pm = n / 2.0; ph = N / 8.0
    c, h = limestone(n, N, srgb(199, 189, 170), 11)
    r = np.random.default_rng(5); y = (np.arange(n) + 0.5) / pm; x = (np.arange(N) + 0.5) / ph
    grime = noise(n, N, 2.4, 40)
    for k in range(4):
        rows = np.where((y >= k * 0.5) & (y < (k + 1) * 0.5))[0]; yy = y[rows] - k * 0.5
        L = r.uniform(0.85, 1.15, 8); L = L / L.sum() * 8; e = np.concatenate([[0], np.cumsum(L)]) + (k % 2) * 0.5 + 0.13 * (k // 2)
        for j in range(8):
            d = (x - e[j]) % 8; inb = d < L[j]; cols = np.where(inb)[0]
            tone = 1 + r.normal(0, 0.03); warm = r.normal(0, 0.005); lift = r.normal(0, 0.0005)
            q = np.ix_(rows, cols)
            c[q] *= tone * np.array([1 + warm, 1, 1 - 2 * warm]); h[q] += lift
            dx = np.minimum(d[cols], L[j] - d[cols])[None, :]; dy = np.minimum(yy, 0.5 - yy)[:, None]
            dist = np.minimum(np.broadcast_to(dx, (len(rows), len(cols))), np.broadcast_to(dy, (len(rows), len(cols))))
            j0 = 1 - sm(0.0022, 0.0062, dist)                                          # the joint, 5 mm and a little eased
            soot = np.exp(-dist / 0.03) * np.clip(0.5 + 0.5 * grime[q], 0, 1.4)
            c[q] *= (1 - 0.34 * j0 - 0.075 * soot)[..., None]; h[q] -= 0.0032 * j0 + 0.0009 * np.exp(-dist / 0.006)
    put('ashlar', c, h)


def panel():
    n = 448 - 2 * PAD; pm = n / 1.675
    c, h = limestone(n, N, srgb(214, 205, 189), 71, 0.6)
    r = np.random.default_rng(9); y = (np.arange(n) + 0.5) / pm; x = (np.arange(N) + 0.5) / (N / 7.68)
    vein = noise(n, N, 2.2, 74)
    c *= (1 - 0.035 * np.exp(-(vein / 0.05) ** 2))[..., None]
    for j in range(8):
        d = x - j * 0.96; cols = np.where((d >= 0) & (d < 0.96))[0]
        tone, warm, tilt = 1 + r.normal(0, 0.02), r.normal(0, 0.004), r.normal(0, 0.0016)
        c[:, cols] *= tone * np.array([1 + warm, 1, 1 - 1.5 * warm])
        dx = np.minimum(d[cols], 0.96 - d[cols])[None, :]; dy = np.minimum(y, 1.675 - y)[:, None]
        dist = np.minimum(np.broadcast_to(dx, (n, len(cols))), np.broadcast_to(dy, (n, len(cols))))
        j0 = 1 - sm(0.0025, 0.0065, dist)
        c[:, cols] *= (1 - 0.5 * j0 - 0.03 * np.exp(-dist / 0.02))[..., None]
        h[:, cols] += (d[cols] - 0.48)[None, :] * tilt - 0.006 * j0
    put('panel', c, h)


def granite():
    n = 192 - 2 * PAD
    a, b, big = noise(n, N, 0.35, 21, 12), noise(n, N, 0.35, 22, 8), noise(n, N, 2.4, 23)
    c = srgb(188, 184, 176)[None, None] * (1 + 0.05 * noise(n, N, 0.6, 24) + 0.05 * big)[..., None]
    dark, pale = sm(1.2, 1.9, a), sm(1.3, 2.0, b)
    c = c * (1 - 0.36 * dark)[..., None]; c = c + (srgb(222, 218, 210) - c) * (0.55 * pale)[..., None]
    put('granite', c, 0.0005 * noise(n, N, 0.9, 25))


def stone():
    c, h = limestone(192 - 2 * PAD, N, srgb(203, 193, 174), 31)
    m = c.mean((0, 1)); c = m + (c - m) * 0.55                                       # quieter: a column is one stone, its lengths must not show
    put('stone', c, h)


def wood():
    n = 160 - 2 * PAD; pm = n / 0.8; r = np.random.default_rng(3)
    c = np.zeros((n, N, 3)); h = np.zeros((n, N)); y = (np.arange(n) + 0.5) / pm
    for k in range(8):
        rows = np.where((y >= k * 0.1) & (y < (k + 1) * 0.1))[0]; m = len(rows); yy = y[rows] - k * 0.1
        g = noise(256, N, 1.6, 50 + k)[:m * 8:8][:m]                                      # stretched along the board: grain
        g2 = noise(256, N // 1, 2.6, 80 + k)[:m]
        x = np.arange(N) / N * 8; cut = r.uniform(0, 8); seg = ((x - cut) % 8) > r.uniform(3, 5)
        tone = np.where(seg, 1 + r.normal(0, 0.09), 1 + r.normal(0, 0.09))[None, :]
        ring = np.sin(yy[:, None] * 260 + 2.4 * g2 + 1.3 * np.sin(x * 1.7 + k)[None, :])
        t = tone * (1 + 0.055 * ring + 0.05 * g)
        c[rows] = srgb(176, 118, 68)[None, None] * t[..., None]
        c[rows][..., 2] *= 0.98
        gap = 1 - sm(0.002, 0.006, np.minimum(yy, 0.1 - yy))[:, None]; end = 1 - sm(0.001, 0.004, np.abs(((x - cut + 4) % 8) - 4))[None, :]
        j = np.maximum(gap, end * 0.7)
        c[rows] *= (1 - 0.72 * j)[..., None]; h[rows] = -0.004 * j + 0.0001 * ring
    put('wood', c, h)


def bricks(name, seed, base, course, brick, joint, vary, proud=0.0):
    """A running bond: `course` and `brick` in metres with their joints. proud: every few courses one stands out this far."""
    m = REG[name][2]; n = REG[name][1] - 2 * PAD; pm, ph = n / m, N / 8.0; r = np.random.default_rng(seed)
    nc, nb = round(m / course), round(8 / brick); y = (np.arange(n) + 0.5) / pm; x = (np.arange(N) + 0.5) / ph
    g, big, soot = noise(n, N, 0.8, seed + 1), noise(n, N, 2.6, seed + 2), noise(n, N, 1.6, seed + 3)
    c = np.zeros((n, N, 3)); h = np.zeros((n, N)); mortar = srgb(150, 138, 124) if not proud else srgb(142, 108, 92)
    for k in range(nc):
        rows = np.where((y >= k * course) & (y < (k + 1) * course))[0]; yy = y[rows] - k * course
        d = (x - (k % 2) * brick / 2 - (0.17 * brick if proud and k % 3 == 1 else 0)) % 8; j = np.minimum((d / brick).astype(int), nb - 1); dx = d - j * brick
        tone = (1 + r.normal(0, vary, nb))[j]; warm = r.normal(0, vary * 0.35, nb)[j]; burnt = (r.random(nb) < 0.07)[j]; lift = r.normal(0, 0.0009, nb)[j]
        t = (tone * np.where(burnt, 0.85, 1.0))[None, :] * (1 + 0.05 * g[rows] + 0.03 * big[rows])
        col = base[None, None] * t[..., None] * np.stack([1 + warm * 0.4, 1 - warm, 1 - warm * 1.3], -1)[None]
        dd = np.minimum(np.minimum(dx, brick - dx)[None, :], np.minimum(yy, course - yy)[:, None])
        q = sm(joint * 0.35, joint * 0.5 + 0.0025, dd)[..., None]
        out = proud * (1.0 if k % 6 == 0 else 0.35 if k % 6 == 3 else 0.0)
        c[rows] = mortar[None, None] * (1 + 0.05 * g[rows])[..., None] * (1 - q) + col * q
        h[rows] = q[..., 0] * (0.0045 + lift[None, :] + out + 0.0004 * g[rows])
        if out and len(rows): c[rows[-1]] *= 0.82; c[rows[0]] *= 1.05                         # its own small shadow
    c *= (1 - 0.05 * np.clip(soot, 0, 2))[..., None]
    put(name, c[::1], h)


def zinc():
    n = 192 - 2 * PAD; pm = n / 1.575; r = np.random.default_rng(41); y = (np.arange(n) + 0.5) / pm; x = (np.arange(N) + 0.5) / (N / 8.0)
    pat, run, g = noise(n, N, 2.0, 42), noise(n, N, 1.2, 43), noise(n, N, 0.6, 44)
    run = np.repeat(run[:1], n, 0) * 0.6 + pat * 0.4
    c = np.ones((n, N, 1)) * srgb(141, 147, 151)[None, None]; h = np.zeros((n, N))
    c *= (1 + 0.055 * pat + 0.03 * run + 0.012 * g)[..., None]
    for j in range(16):
        d = x - j * 0.5; cols = np.where((d >= 0) & (d < 0.5))[0]; c[:, cols] *= (1 + r.normal(0, 0.028)) * np.array([1, 1, 1 + r.normal(0, 0.006)])
        dx = np.minimum(d[cols], 0.5 - d[cols])[None, :]; seam = np.exp(-(dx / 0.009) ** 2); c[:, cols] *= (1 - 0.30 * np.exp(-((dx - 0.014) / 0.008) ** 2) + 0.06 * seam)[..., None]; h[:, cols] += 0.012 * seam
    lap = np.exp(-(y / 0.012) ** 2)[:, None]; c *= (1 - 0.34 * lap)[..., None]; h += 0.004 * (1 - np.exp(-y / 0.02))[:, None]
    put('zinc', c, h)


def slate():
    n = 64 - 2 * PAD; m = REG['slate'][2]; S = 6; r = np.random.default_rng(171); y = (np.arange(n * S) + 0.5) / (n * S) * m; x = (np.arange(N) + 0.5) / (N / 8.0)
    g, big = noise(n * S, N, 1.1, 172), noise(n * S, N, 2.4, 173); c = np.zeros((n * S, N, 3)); h = np.zeros((n * S, N))
    pal = [srgb(96, 100, 106), srgb(86, 92, 100), srgb(106, 107, 108), srgb(92, 98, 98), srgb(100, 96, 102)]
    for k in range(6):
        rows = np.where((y >= k * 0.15) & (y < (k + 1) * 0.15))[0]; yy = y[rows] - k * 0.15; d = (x - (k % 2) * 0.125 - 0.03 * r.random()) % 8; j = np.minimum((d / 0.25).astype(int), 31); dx = d - j * 0.25
        base = np.array([pal[i] for i in r.integers(0, 5, 32)]) * (1 + r.normal(0, 0.07, 32))[:, None]; lift = r.normal(0, 0.0012, 32)[j]
        side = 1 - sm(0.002, 0.007, np.minimum(dx, 0.25 - dx))[None, :]; foot = np.exp(-(0.15 - yy) / 0.013)[:, None]; lip = np.exp(-yy / 0.02)[:, None]       # the shadow under the course above, the pale edge at the foot
        c[rows] = base[j][None] * ((1 + 0.05 * g[rows] + 0.05 * big[rows]) * (1 - 0.45 * side) * (1 - 0.5 * lip) * (1 + 0.12 * foot))[..., None]; h[rows] = 0.009 * yy[:, None] / 0.15 + lift[None] - 0.004 * side
    put('slate', c.reshape(n, S, N, 3).mean(1), h.reshape(n, S, N).mean(1))


def relief(mask, depth, edge=1.2):
    """A height field from a 0..1 mask with rounded edges, and the shade that gathers at its foot."""
    im = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8))
    soft = np.asarray(im.filter(ImageFilter.GaussianBlur(edge)), float) / 255; wide = np.asarray(im.filter(ImageFilter.GaussianBlur(edge * 4)), float) / 255
    return soft * depth, np.clip(wide - soft, 0, 1)


def wrapdraw(w, h, fn, S=4):
    im = Image.new('L', (w * S, h * S), 0); fn(ImageDraw.Draw(im), S); return np.asarray(im.resize((w, h), Image.LANCZOS), float) / 255


def key():
    n = 96 - 2 * PAD; u = N // 16                                                         # sixteen keys round the strip, half a metre each
    def one(d, S):
        w = 8 * S; g = lambda i, j: ((i + 0.5) * u * S / 9.0, (j * 9.2 + 13) * S)
        for a, b in (((0, 6), (0, 0)), ((0, 0), (6.4, 0)), ((6.4, 0), (6.4, 4)), ((6.4, 4), (2.4, 4)), ((2.4, 4), (2.4, 2)), ((2.4, 2), (4.4, 2)), ((0, 6), (9, 6)), ((-1, 6), (0, 6))):
            (x0, y0), (x1, y1) = g(*a), g(*b); d.rectangle([min(x0, x1) - w / 2, min(y0, y1) - w / 2, max(x0, x1) + w / 2, max(y0, y1) + w / 2], fill=255)
    m = np.tile(wrapdraw(u, n, one), (1, 16)); m[:4] = 1; m[-4:] = 1
    hh, sh = relief(np.tile(m, (1, 1)), 0.014); c, h = limestone(n, N, srgb(196, 186, 167), 61)
    put('key', c * (1 - 0.95 * sh)[..., None] * (0.86 + 0.14 * m)[..., None], h + hh)


def dentil():
    n = 48 - 2 * PAD; x = np.arange(N) % 32; y = np.arange(n)
    m = ((x >= 6) & (x < 27))[None, :] & (y < n * 0.86)[:, None]
    hh, sh = relief(np.tile(m.astype(float), 1), 0.03, 0.9); c, h = limestone(n, N, srgb(196, 186, 167), 62)
    put('dentil', c * np.where(m, 1.0, 0.42)[..., None] * (1 - 0.5 * sh)[..., None], h + hh)


def cell(name, col, hgt=None, pm=180.0):
    x, y, w, h = CELL[name]
    col = np.asarray(col, float); col = np.broadcast_to(col, (h, w, 3))
    COL[y:y + h, x:x + w] = col
    if hgt is not None: HGT[y:y + h, x:x + w] = hgt * (N / 8.0) / pm              # the slopes below assume the strips' scale
    # a little bleed round the cell, so that small copies of the sheet do not mix it with its neighbours
    b = 3
    for k in range(1, b + 1):
        if y + h + k - 1 < NV: COL[y + h + k - 1, x:x + w] = COL[y + h - 1, x:x + w]
        if y - k >= 1650: COL[y - k, x:x + w] = COL[y, x:x + w]
    for k in range(1, b + 1):
        if x + w + k - 1 < N: COL[y:y + h, x + w + k - 1] = COL[y:y + h, x + w - 1]
        if x - k >= 0: COL[y:y + h, x - k] = COL[y:y + h, x]


def font(name, px):
    for f in (name, 'georgiab.ttf', 'arialbd.ttf', 'DejaVuSans-Bold.ttf'):
        try: return ImageFont.truetype(os.path.join('C:/Windows/Fonts', f), px)
        except OSError: pass
    return ImageFont.load_default(px)


def letters(w, h, s, name, px, track=0.0, cy=0.5, S=4):
    """A mask of one line of capitals, spaced by `track` of its size, centred."""
    im = Image.new('L', (w * S, h * S), 0); d = ImageDraw.Draw(im); f = font(name, px * S); ws = [d.textlength(ch, font=f) for ch in s]
    tot = sum(ws) + track * px * S * (len(s) - 1); x = (w * S - tot) / 2
    for ch, cw in zip(s, ws): d.text((x, h * S * cy), ch, font=f, fill=255, anchor='lm'); x += cw + track * px * S
    return np.asarray(im.resize((w, h), Image.LANCZOS), float) / 255


def cells():
    # the old doors: two oak leaves gone dark, three panels each, a glazed top panel, bronze plates and pulls
    x, y, w, h = CELL['door']; g = noise(h, w, 1.8, 91); gr = np.repeat(noise(8, w, 1.0, 92)[:1], h, 0)
    c = srgb(74, 43, 28)[None, None] * (1 + 0.07 * gr + 0.05 * g)[..., None]; H = np.zeros((h, w)); yy, xx = np.mgrid[0:h, 0:w]
    for L in (0, 128):
        def rect(x0, y0, x1, y1): return np.minimum(np.minimum(xx - L - x0, x1 - (xx - L)), np.minimum(yy - y0, y1 - yy)).astype(float)
        for (x0, y0, x1, y1), glass in (((22, 24, 106, 170), 1), ((22, 188, 106, 232), 0), ((22, 250, 106, 306), 0)):
            r = rect(x0, y0, x1, y1); inn = r > 0
            H -= 0.012 * sm(0, 7, r) * inn
            if glass: c = np.where((r > 7)[..., None], srgb(24, 28, 30)[None, None] * (1 + 0.5 * sm(170, 20, yy))[..., None], c)
            else: H += 0.012 * sm(12, 20, r)
            c *= (1 - 0.45 * np.exp(-((r - 3) / 3.0) ** 2))[..., None]
        for q in (rect(-2, -9, 3, h + 9), rect(125, -9, 130, h + 9)): c *= (1 - 0.75 * (q > 0))[..., None]
        px = 112 if L == 0 else 10; pl = rect(px, 160, px + 7, 222) > 0; c = np.where(pl[..., None], srgb(150, 118, 62), c); H += 0.02 * pl
        kick = rect(8, 310, 120, 324) > 0; c = np.where(kick[..., None], srgb(118, 92, 52), c)
    cell('door', c, H, 150)
    # the carved lattice over the side windows
    x, y, w, h = CELL['grille']; q = (np.mgrid[0:h, 0:w] + 0.5 - h / 2) / (h / 2); Y, X = q; R = np.hypot(X, Y)
    line = lambda d, t: 1 - sm(t, t + 0.03, np.abs(d))
    m = np.max([line(R - 0.46, 0.05), line(X - Y, 0.055) * (R > 0.16), line(X + Y, 0.055) * (R > 0.16), line(X, 0.045), line(Y, 0.045), 1 - sm(0.17, 0.2, R), line(np.maximum(abs(X), abs(Y)) - 0.93, 0.07),
                line(np.hypot(abs(X) - 0.93, abs(Y) - 0.93) - 0.42, 0.045)], 0)
    hh, sh = relief(m, 0.05, 1.6); st, _ = limestone(h, w, srgb(192, 182, 163), 93); cell('grille', st * m[..., None] * (1 - 0.6 * sh)[..., None] + srgb(34, 31, 28) * (1 - m)[..., None], hh, 200)
    # the metal lattice in the light over the doors
    x, y, w, h = CELL['transom']; Y, X = np.mgrid[0:h, 0:w].astype(float); cw = w / 4; ch = h / 2
    lx, ly = (X % cw) / cw * 2 - 1, (Y % ch) / ch * 2 - 1
    m = np.max([line(lx - ly, 0.05), line(lx + ly, 0.05), line(np.hypot(lx, ly) - 0.42, 0.06), line(abs(lx) - 1, 0.05), line(abs(ly) - 1, 0.05)], 0)
    hh, sh = relief(m, 0.02, 1.0); cell('transom', srgb(178, 170, 150) * m[..., None] + srgb(26, 32, 37) * (1 - m)[..., None], hh, 160)
    x, y, w, h = CELL['bronze']; g = noise(h, w, 1.6, 94); g2 = noise(h, w, 2.6, 95); mix = sm(0.2, 1.6, g2)[..., None]
    cell('bronze', srgb(92, 76, 56) * (1 + 0.08 * g)[..., None] * (1 - mix) + srgb(110, 140, 122) * mix, 0.0004 * g)
    # one leaf of a capital: ribs from the foot, a curled lip
    x, y, w, h = CELL['leaf']; Y, X = np.mgrid[0:h, 0:w].astype(float); X = (X / w - 0.5) * 2; Y = 1 - Y / h
    rib = np.abs(np.sin(X * (5.5 - 2 * Y) * 1.6)); rr = sm(0.0, 0.55, rib); st, _ = limestone(h, w, srgb(201, 191, 172), 96)
    cell('leaf', st * (0.62 + 0.38 * rr)[..., None] * (0.74 + 0.26 * sm(0.0, 0.4, Y))[..., None], 0.02 * rr + 0.02 * (1 - X * X), 330)
    # cut into the frieze over the porch, a century of weather in the letters
    x, y, w, h = CELL['name']; m = letters(w, h, 'TEPID FALLS POST OFFICE', 'georgiab.ttf', 38, 0.34); hh, sh = relief(m, 0.012, 0.8); st, sh2 = limestone(h, w, srgb(203, 193, 174), 97)
    cell('name', st * (1 - 0.42 * m)[..., None], -hh, 200)
    # signs
    x, y, w, h = CELL['cafe']; m = letters(w, h, 'BREWED UNDER PROTEST', 'georgiab.ttf', 36, 0.08)[..., None]; b = np.zeros((h, w, 1)); b[5:8, 6:-6] = b[-8:-5, 6:-6] = 1; b[5:-5, 6:9] = b[5:-5, -9:-6] = 1
    g = (1 + 0.03 * noise(h, w, 1.6, 98))[..., None]; k = np.maximum(m, b); cell('cafe', (srgb(44, 58, 46) * (1 - k) + srgb(226, 208, 160) * k) * g, relief(m[..., 0], 0.004, 0.7)[0])
    x, y, w, h = CELL['square']; m = np.maximum(letters(w, h, 'STAMP SUBCOMMITTEE', 'georgiab.ttf', 25, 0.04, 0.26), np.maximum(letters(w, h, 'SQUARE', 'georgiab.ttf', 40, 0.22, 0.52), letters(w, h, 'THE MAIL HAS MOVED. THE BUILDING STAYED.', 'georgiai.ttf', 15, 0.0, 0.82)))[..., None]
    b = np.zeros((h, w, 1)); b[7:10, 8:-8] = b[-10:-7, 8:-8] = 1; b[7:-7, 8:11] = b[7:-7, -11:-8] = 1; b[116:117, 120:-120] = 1; k = np.maximum(m, b)
    cell('square', (srgb(98, 30, 34) * (1 - k) + srgb(232, 214, 162) * k) * (1 + 0.03 * noise(h, w, 1.6, 99))[..., None], relief(m[..., 0], 0.004, 0.7)[0])
    x, y, w, h = CELL['blade']; k = np.zeros((h, w))
    for i, ch in enumerate('STILLWOOD'): k = np.maximum(k, letters(w, h, ch, 'bahnschrift.ttf', 30, 0, (22 + i * 29.0) / h))
    k = np.maximum(k, letters(w, h, 'HOTEL', 'bahnschrift.ttf', 21, 0.16, 301 / h)); k[280:282, 24:-24] = 1
    cell('blade', srgb(26, 27, 29) * (1 - k)[..., None] + srgb(238, 236, 230) * k[..., None])
    x, y, w, h = CELL['diner']; k = letters(w, h, 'SIDE DOOR', 'bahnschrift.ttf', 46, 0.16); k[6:9, 6:-6] = k[-9:-6, 6:-6] = 1; k[6:-6, 6:9] = k[6:-6, -9:-6] = 1
    cell('diner', srgb(27, 28, 30) * (1 - k)[..., None] + srgb(236, 233, 224) * k[..., None])
    # a flag, thirteen stripes and a field of small stars
    x, y, w, h = CELL['flag']; yy, xx = np.mgrid[0:h, 0:w]; s = (yy * 13 // h) % 2; c = np.where(s[..., None] == 0, srgb(168, 34, 46), srgb(232, 230, 224)); can = (yy < h * 7 / 13) & (xx < w * 0.4)
    c = np.where(can[..., None], srgb(34, 42, 82), c); im = Image.fromarray((c * 255).astype(np.uint8)); d = ImageDraw.Draw(im)
    for j in range(9):
        for i in range(6 if j % 2 == 0 else 5): px, py = (i * 2 + 1 + j % 2) * w * 0.4 / 12, (j + 1) * h * 7 / 13 / 10; d.ellipse([px - 1.6, py - 1.6, px + 1.6, py + 1.6], fill=(236, 235, 230))
    cell('flag', np.asarray(im, float) / 255 * (1 + 0.02 * noise(h, w, 0.6, 100))[..., None])
    # the fan of leaves at the head of a corner pilaster
    x, y, w, h = CELL['pilaster']; Y, X = np.mgrid[0:h, 0:w].astype(float); X = (X / w - 0.5) * 2; Y = 1 - Y / h; m = np.zeros((h, w))
    for cx in (-0.6, 0.0, 0.6):
        A = np.arctan2(X - cx, np.maximum(Y - 0.2, 1e-3)); R = np.hypot((X - cx) * 1.55, Y - 0.2)
        m = np.maximum(m, np.maximum((R > 0.1) * (R < 0.56 * np.cos(A * 0.6)) * (np.abs(np.cos(A * 5.0)) > 0.45), R < 0.09) * (Y > 0.2) * (np.abs(A) < 1.3))
    m = np.max([m, (Y < 0.14) * 1.0, (Y > 0.86) * 1.0, 1 - sm(0.06, 0.09, np.abs(Y - 0.2))], 0); hh, sh = relief(m, 0.03, 1.4); st, _ = limestone(h, w, srgb(199, 189, 170), 101)
    cell('pilaster', st * (0.72 + 0.28 * m)[..., None] * (1 - 0.6 * sh)[..., None], hh, 200)
    x, y, w, h = CELL['membrane']; cell('membrane', srgb(196, 196, 194) * (1 + 0.03 * noise(h, w, 1.0, 102) + 0.05 * noise(h, w, 2.4, 103))[..., None], 0.0004 * noise(h, w, 1.0, 102))
    x, y, w, h = CELL['white']; cell('white', np.full((h, w, 3), 250 / 255.0))
    x, y, w, h = CELL['louvre']; yy = np.arange(h) % 16 / 16.0; cell('louvre', srgb(200, 200, 198) * (0.35 + 0.65 * sm(0.1, 0.7, yy))[:, None, None] * np.ones((h, w, 1)), np.repeat((0.01 * yy)[:, None], w, 1))
    # the walk's pavers: a running bond of small grey-red blocks
    x, y, w, h = CELL['brick']; r = np.random.default_rng(8); c = np.zeros((h, w, 3))
    for j in range(10):
        for i in range(-1, 6):
            x0 = i * 25.6 + (j % 2) * 12.8; t = r.normal(0, 0.07); xs = (np.arange(w) >= x0 + 0.8) & (np.arange(w) < x0 + 24.8)
            c[j * 12 + 1:j * 12 + 11, xs] = srgb(150, 118, 104) * (1 + t)
    c[c.sum(-1) == 0] = srgb(98, 92, 86); cell('brick', c * (1 + 0.04 * noise(h, w, 0.6, 104))[..., None], relief((c[..., 0] > 0.45).astype(float), 0.004, 0.7)[0])

    # the arts center: thin letters on a pale metal board, the tall sign (lying on its side here), three posters, two door signs
    metal = lambda h, w, sd, b=(150, 155, 158): srgb(*b) * (1 + 0.02 * noise(h, w, 1.8, sd))[..., None]
    x, y, w, h = CELL['arts']; k = letters(w, h, 'FAIR TO MIDDLING ART CENTER', 'bahnschrift.ttf', 40, 0.36)[..., None]; cell('arts', metal(h, w, 110, (84, 90, 94)) * (1 - k) + srgb(236, 238, 238) * k, relief(k[..., 0], 0.012, 0.8)[0])
    x, y, w, h = CELL['artsv']; k = np.zeros((w, h))
    for i, ch in enumerate('ARTS'): k = np.maximum(k, letters(h, w, ch, 'bahnschrift.ttf', 78, 0, (0.17 + i * 0.22)))
    k = np.rot90(k)[..., None]; cell('artsv', srgb(64, 52, 50) * (1 - k) + srgb(238, 236, 230) * k)
    x, y, w, h = CELL['bank']; k = letters(w, h, 'TEPID SAVINGS & TRUST', 'georgiab.ttf', 40, 0.05)[..., None]; cell('bank', srgb(28, 54, 52) * (1 - k) + srgb(236, 230, 210) * k)
    x, y, w, h = CELL['hall']; k = np.maximum(letters(w, h, 'HALL OF MINOR GRIEVANCES', 'bahnschrift.ttf', 29, 0.04, 0.36), letters(w, h, 'TAKE A NUMBER. TAKE A SEAT.', 'bahnschrift.ttf', 17, 0.06, 0.74))[..., None]; cell('hall', srgb(34, 38, 42) * (1 - k) + srgb(232, 230, 222) * k)
    x, y, w, h = CELL['pict']; k = np.maximum(letters(w, h, 'SECOND FEATURE', 'bahnschrift.ttf', 40, 0.1, 0.38), letters(w, h, 'PICTURE HOUSE', 'bahnschrift.ttf', 18, 0.3, 0.79))[..., None]; cell('pict', srgb(96, 26, 30) * (1 - k) + srgb(240, 226, 186) * k)
    for i, (bg, ink, lines) in enumerate((((214, 162, 62), (52, 34, 30), (('ALSO', 34, 0.62), ('SHOWING', 21, 0.76), ('ALL WEEK, UNFORTUNATELY', 7.5, 0.88))),
                                         ((38, 72, 92), (238, 228, 200), (('OPEN', 34, 0.62), ('REHEARSAL', 18, 0.76), ('IT STAYS OPEN', 9.5, 0.88))),
                                         ((158, 60, 44), (244, 234, 212), (('POTTERY', 23, 0.62), ('MISTAKES', 20, 0.76), ('MOSTLY BOWLS', 9.5, 0.88))))):
        x, y, w, h = CELL[f'post{i}']; Y, X = np.mgrid[0:h, 0:w].astype(float); X = X / w - 0.5; Y = Y / w; c = np.ones((h, w, 1)) * srgb(*bg); k = np.zeros((h, w))
        if i == 0: k = np.maximum(sm(0.27, 0.262, np.hypot(X, Y - 0.42)) * (np.hypot(X, Y - 0.42) > 0.075) * np.min([np.hypot(X - 0.16 * np.cos(a), Y - 0.42 - 0.16 * np.sin(a)) > 0.05 for a in np.arange(5) * 1.2566], 0), 0)    # a reel
        elif i == 1: k = (np.abs(X) < 0.34) * (Y > 0.16) * (Y < 0.66) * (np.sin(X * 46) > -0.2) * (np.hypot(X, Y - 0.72) > 0.26)                                                                                              # a curtain
        else: t = np.clip((Y - 0.2) / 0.44, 0, 1); k = (np.abs(X + 0.22 * (Y - 0.42)) < 0.085 + 0.17 * np.sin(np.clip(t * 1.25 - 0.2, 0, 1) * 3.0) + 0.05 * (t < 0.07)) * (Y > 0.2) * (Y < 0.64)      # a pot that leans
        c = c * (1 - 0.92 * k[..., None]) + srgb(*ink) * 0.92 * k[..., None]
        for t, px, cy in lines: q = letters(w, h, t, 'bahnschrift.ttf', px, 0.03, cy)[..., None]; c = c * (1 - q) + srgb(*ink) * q
        c[:3] = c[-3:] = 0.93; c[:, :3] = c[:, -3:] = 0.93; cell(f'post{i}', c)


def main():
    COL[1648:] = srgb(150, 144, 132)
    ashlar(); panel(); granite(); stone(); wood(); key(); dentil()
    bricks('roman', 131, srgb(186, 104, 76), 0.05, 0.32, 0.007, 0.055, 0.012); bricks('rbrick', 151, srgb(178, 98, 66), 0.075, 8 / 36, 0.009, 0.085); zinc(); slate(); cells()
    out = os.environ.get('BLD_OUT') or os.path.join(ROOT, 'public', 'models')
    im = Image.fromarray((np.clip(COL, 0, 1) * 255 + 0.5).astype(np.uint8)); im.save(os.path.join(out, 'downtown2_c.webp'), quality=88, method=6)
    im.resize((1024, 1536), Image.LANCZOS).save(os.path.join(out, 'downtown2_s.webp'), quality=86, method=6)
    # Tangent-space normals (+Y up the picture). Slopes across a strip's edge are cut off, so no strip leans at its seam.
    gx = (np.roll(HGT, -1, 1) - np.roll(HGT, 1, 1)) / 2 * (N / 8.0); gy = np.zeros_like(HGT); gy[1:-1] = (HGT[2:] - HGT[:-2]) / 2 * PXM[1:-1, None]
    for y, h, *_ in REG.values(): gy[y] = gy[y + h - 1] = 0
    n = np.stack([-gx, gy, np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    nm = Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8)); nm.save(os.path.join(out, 'downtown2_n.webp'), quality=90, method=6)
    for f in ('c', 's', 'n'): print(f, os.path.getsize(os.path.join(out, f'downtown2_{f}.webp')) // 1000, 'KB')
    # What each strip is on average (sRGB), for anyone who must match a colour.
    print({k: [int(v) for v in (COL[y:y + h].mean((0, 1)) * 255)] for k, (y, h, _, _) in REG.items()})


if __name__ == '__main__': main()
