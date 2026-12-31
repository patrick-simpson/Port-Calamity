# What the sofas, recliners and dressers at Pardon's are covered in, close up: public/models/pardons_fix.webp, 1024 x 256, grey.
# Four squares, each repeating: woven cloth (0.12 m of it), the height and the tone; pebbled hide (0.17 m), the height; oak (0.9 m along
# the grain by 0.24 m across), the tone. src/world/pardonsFinish.ts makes three layers of them, slopes and all, when the store is
# stocked. Self-made, from numbers alone.
#
#   python tools/blender/pardons_fix.py [out.webp]

import os, sys
import numpy as np
from PIL import Image

N = 256
rs = np.random.RandomState(12)
Y, X = np.mgrid[0:N, 0:N].astype(float) / N


def noise(ax, ay, p=1.0, seed=0):
    """Even noise that repeats: random waves under a soft lid of ax by ay turns to a tile."""
    r = np.random.RandomState(seed); f = np.fft.fft2(r.randn(N, N)); k = np.fft.fftfreq(N) * N; kx, ky = np.meshgrid(k, k)
    d = np.sqrt((kx / ax) ** 2 + (ky / ay) ** 2); m = 1 / (1 + d ** (2 * p + 1)); m[0, 0] = 0
    v = np.real(np.fft.ifft2(f * m)); return v / v.std()


def at(v, x, y):
    """v read at x, y (turns), between pixels."""
    x = (x % 1) * N; y = (y % 1) * N; i, j = x.astype(int), y.astype(int); u, w = x - i, y - j; i1, j1 = (i + 1) % N, (j + 1) % N; i %= N; j %= N
    return (v[j, i] * (1 - u) + v[j, i1] * u) * (1 - w) + (v[j1, i] * (1 - u) + v[j1, i1] * u) * w


norm = lambda v, s=2.4: np.clip(0.5 + 0.5 * v / s, 0, 1)


def weave():
    n = 40; x = X + 0.0022 * noise(5, 5, 1, 1); y = Y + 0.0022 * noise(5, 5, 1, 2)
    a, b = x * n, y * n; i, j = np.floor(a).astype(int) % n, np.floor(b).astype(int) % n; u, v = a % 1 - 0.5, b % 1 - 0.5
    fat = 1 + 0.16 * noise(3, 60, 1, 3); thin = 1 + 0.16 * noise(60, 3, 1, 4)
    up = np.cos(np.pi * (a - 0.5)) * np.cos(np.pi * (b - 0.5)); over = np.where((i + j) % 2 == 0, 1, -1)
    warp = np.sqrt(np.clip(1 - (u * 2.05 / thin) ** 2, 0, 1)) * (0.62 + 0.38 * over * np.cos(np.pi * v)); weft = np.sqrt(np.clip(1 - (v * 2.05 / fat) ** 2, 0, 1)) * (0.62 - 0.38 * over * np.cos(np.pi * u))
    h = np.maximum(warp, weft); t1, t2 = rs.randn(n), rs.randn(n)
    tone = np.where(warp > weft, t1[i], t2[j] * 0.8) * 0.5 + 0.55 * np.where(warp > weft, noise(90, 7, 1, 5), noise(7, 90, 1, 6)) + 0.35 * noise(120, 120, 1, 7)
    return h, norm(tone, 3) * (0.55 + 0.45 * h)


def hide():
    n = 44; j = np.arange(n * n); px = ((j % n) + 0.5 + 0.92 * (rs.rand(n * n) - 0.5) + 0.5 * (j // n % 2)) / n; py = ((j // n) + 0.5 + 0.92 * (rs.rand(n * n) - 0.5)) / n
    x = X + 0.0045 * noise(3, 3, 2, 11); y = Y + 0.0045 * noise(3, 3, 2, 12); d1 = np.full((N, N), 9.0); d2 = d1.copy(); size = np.zeros((N, N))
    for k in range(n * n):
        dx = np.abs(x - px[k]) % 1; dx = np.minimum(dx, 1 - dx); dy = np.abs(y - py[k]) % 1; dy = np.minimum(dy, 1 - dy); d = np.sqrt(dx * dx + dy * dy) * n
        c = d < d1; d2 = np.where(c, d1, np.minimum(d2, d)); size = np.where(c, k, size); d1 = np.where(c, d, d1)
    edge = np.clip((d2 - d1) / 0.55, 0, 1); own = rs.rand(n * n)[size.astype(int)]
    crease = np.clip(1 - np.abs(noise(5, 9, 1.4, 13)) / 0.1, 0, 1) * np.clip(noise(3, 3, 1, 14), 0, 1)
    h = (edge ** 0.6) * (0.72 + 0.28 * own) * (1 - 0.7 * crease)
    return h


def oak():
    # Rings cut lengthways: long loops where the board runs through the heart, straight lines toward its edges.
    # (Even at both ends and both edges, so that boards can be laid on without a seam.)
    c = (Y - 0.5) * 2; bend = 0.1 * noise(1.6, 1.2, 3, 21) + 0.012 * noise(6, 5, 3, 22)
    loops = 3.1 * np.cos(2 * np.pi * X) * np.exp(-(c / 0.5) ** 2); r = 10 * np.sqrt(c * c + 0.02) + loops + bend * 9
    ring = (r % 1); late = np.where(ring < 0.75, (ring / 0.75) ** 2.2, 1 - (ring - 0.75) / 0.25)
    wipe = np.clip((1 - np.abs(c)) / 0.06, 0, 1); late = late * wipe + 0.4 * (1 - wipe)
    pore = np.clip(noise(9, 118, 1.6, 23) - 1.0, 0, 1.4) * (0.35 + 0.65 * (1 - late)); fibre = noise(3.5, 90, 1, 24); fleck = np.clip(noise(7, 40, 1.5, 25) - 1.6, 0, 1)
    tone = 0.74 - 0.27 * late + 0.045 * fibre + 0.07 * noise(1.6, 3, 1, 26) - 0.3 * pore + 0.1 * fleck
    return np.clip(tone, 0, 1)


im = np.hstack([*weave(), hide(), oak()])
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'pardons_fix.webp')
Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype('uint8')).convert('RGB').save(out, quality=34, method=6)
print(out, os.path.getsize(out))
