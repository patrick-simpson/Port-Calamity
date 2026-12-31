# The light picture of the discount store (public/models/pardons_lm.webp) was baked with the counters and columns standing in
# the room, so its green layer (what fixtures and walls read) is black where they stand. This fills those shapes from the light
# round them. Red (floor) and blue (ceiling) are left as they are. 20 px a metre, top left = store x 0, z 1.6.
# Run once after a bake:  python tools/assets/lmfill.py
import numpy as np
from PIL import Image
P = 'public/models/pardons_lm.webp'
im = np.asarray(Image.open(P).convert('RGB')).astype(np.float64)
g = im[:, :, 1].copy(); H, W = g.shape
m = np.zeros((H, W), bool)
def box(x0, x1, z0, z1, pad):  # store metres
    m[max(0, int((1.6 - z1) * 20 - pad)):int((1.6 - z0) * 20 + pad), max(0, int(x0 * 20 - pad)):int(x1 * 20 + pad)] = True
for k in range(8): box(27 + 3.6 * k - 0.05, 28.5 + 3.6 * k, -7.22, -2.3, 12)
box(1.0, 7.05, -6.45, -5.5, 14); box(6.2, 7.0, -9.0, -5.5, 14)
box(23, 82, 0, 1.6, 12)
for x in range(11, 82, 12):
    for z in (-14, -26, -38, -50): box(x - 0.15, x + 0.15, z - 0.15, z + 0.15, 9)
print('darkest left outside the mask:', g[60:-20, 20:-20][~m[60:-20, 20:-20]].min())
# Laplace fill, coarse to fine
def fill(a, k):
    if min(a.shape) > 40:
        h, w = (a.shape[0] + 1) // 2, (a.shape[1] + 1) // 2
        pa = np.pad(np.where(k, 0, a), ((0, h * 2 - a.shape[0]), (0, w * 2 - a.shape[1])), 'edge'); pk = np.pad(~k, ((0, h * 2 - a.shape[0]), (0, w * 2 - a.shape[1])), 'edge').astype(float)
        s = pa.reshape(h, 2, w, 2).sum((1, 3)); n = pk.reshape(h, 2, w, 2).sum((1, 3))
        c = fill(np.where(n > 0, s / np.maximum(n, 1), 0), n == 0)
        up = np.repeat(np.repeat(c, 2, 0), 2, 1)[:a.shape[0], :a.shape[1]]
        a = np.where(k, up, a)
    for _ in range(60):
        q = np.pad(a, 1, 'edge'); a = np.where(k, (q[:-2, 1:-1] + q[2:, 1:-1] + q[1:-1, :-2] + q[1:-1, 2:]) / 4, a)
    return a
im[:, :, 1] = fill(g, m)
Image.fromarray(np.clip(im + 0.5, 0, 255).astype(np.uint8)).save(P, quality=94, method=6)
