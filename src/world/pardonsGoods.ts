// What stands on the shelves at Pardon's: the shapes (cans, jars, bottles, bags, boxes, pots, clothes, rolls, bolts, signs), put
// together here, in the clothes that pardonsLabels.ts draws for them (two sheets of labels, cloth and signs). Both are fetched by
// pardonsStock.ts when the store is stocked, so neither is in what the game loads before play.
//
// An instance carries its own cell of its sheet (aCell: [x, y, w, h] in units of a sixteenth, from the BOTTOM left). Within its cell
// every kind has a fixed layout:
//   box    the front, and right of it the side panel with the top flap above
//   can    the label once round the front, and above it two lids seen from above, one behind the other
//   lathe  (jars, bottles, pots, lamps) once round the front, by height
//   roll   the outside, and right of it the end
//   cloth  the body, and right of it the sleeve
//   bolt   the cloth, and right of it the end of the bolt
//
// Everything indoors is unlit, so the roundness of a can and the dark behind the front row are in the vertex colours here.

import * as THREE from 'three';

export type Rect = [number, number, number, number];
type V3 = [number, number, number];

/** The part of a cell (fractions, from the bottom left), a little inside its edges. */
export const part = (r: Rect, f: Rect, pad = 0.02): Rect => [r[0] + r[2] * f[0] + pad, r[1] + r[3] * f[1] + pad, r[2] * f[2] - 2 * pad, r[3] * f[3] - 2 * pad];
export const WHOLE: Rect = [0, 0, 1, 1];
export const BOX = { front: [0, 0, 0.68, 1] as Rect, side: [0.69, 0, 0.31, 0.74] as Rect, top: [0.69, 0.76, 0.31, 0.24] as Rect };
export const CAN = { label: [0, 0, 1, 0.72] as Rect, lids: [0, 0.735, 0.489, 0.265] as Rect, lid: [0, 0.735, 0.2445, 0.265] as Rect };
export const ROLL = { side: [0, 0, 0.6, 1] as Rect, end: [0.61, 0, 0.385, 1] as Rect };
export const CLOTH = { body: [0, 0, 0.72, 1] as Rect, sleeve: [0.74, 0, 0.26, 1] as Rect };
export const BOLT = { cloth: [0, 0, 0.74, 1] as Rect, end: [0.76, 0.5, 0.24, 0.5] as Rect };

/** Corners shared, with a shade at each. */
class Shape {
  pos: number[] = []; uv: number[] = []; col: number[] = []; ix: number[] = [];
  v(p: V3, u: number, w: number, s: number): number { this.pos.push(...p); this.uv.push(u, w); this.col.push(s, s, s); return this.pos.length / 3 - 1; }
  q(a: number, b: number, c: number, d: number): void { this.ix.push(a, b, c, a, c, d); }
  quad(p: V3[], f: Rect, s: number[] = [1, 1, 1, 1]): void {
    const e = 0.012, t = [[f[0] + e, f[1] + e], [f[0] + f[2] - e, f[1] + e], [f[0] + f[2] - e, f[1] + f[3] - e], [f[0] + e, f[1] + f[3] - e]];
    const [a, b, c, d] = p.map((k, i) => this.v(k, t[i][0], t[i][1], s[i]));
    this.q(a, b, c, d);
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setIndex(this.ix);
    return g;
  }
}
/** How dark it is toward the back of a shelf. */
const BACK = 0.34;

/** x -0.5..0.5, y 0..1, z -1..0; no bottom or back. */
function boxGeo(): THREE.BufferGeometry {
  const s = new Shape();
  s.quad([[-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0]], BOX.front, [0.9, 0.9, 1.02, 1.02]);
  s.quad([[0.5, 0, 0], [0.5, 0, -1], [0.5, 1, -1], [0.5, 1, 0]], BOX.side, [0.7, 0.24, BACK, 0.84]);
  s.quad([[-0.5, 0, -1], [-0.5, 0, 0], [-0.5, 1, 0], [-0.5, 1, -1]], BOX.side, [0.24, 0.7, 0.84, BACK]);
  s.quad([[-0.5, 1, 0], [0.5, 1, 0], [0.5, 1, -1], [-0.5, 1, -1]], BOX.top, [1.12, 1.12, 0.42, 0.42]);
  return s.done();
}

/** Light on something round, by the angle round from the front: dark at the sides, a soft shine left of the middle. */
const round = (a: number, gloss: number): number => 0.4 + 0.6 * Math.pow(Math.max(0, Math.cos(a * 0.86)), 0.75) + gloss * Math.exp(-(((a + 0.62) / 0.3) ** 2));
/** How far round from the front it is made, each way: past what can be seen. */
const ARC = 1.88;
/** The front of something turned: profile [radius, y, shade], the cell wrapped once round the front, by height. */
function turned(prof: [number, number, number][], n: number, gloss: number, more?: (s: Shape) => void): THREE.BufferGeometry {
  const s = new Shape(), m = prof.length, at = (i: number): number => (i / n * 2 - 1) * ARC;
  for (const [rad, y, k] of prof) for (let i = 0; i <= n; i++) s.v([rad * Math.sin(at(i)), y, -0.5 + rad * Math.cos(at(i))], 0.012 + 0.976 * i / n, 0.012 + 0.976 * y, k * round(at(i), gloss));
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; s.q(a, a + 1, b + 1, b); }
  // Closed on top, for a camera that looks down.
  const [rt, yt] = prof[m - 1], t: number[] = [];
  for (let i = 0; i <= n; i++) t.push(s.v([rt * Math.sin(at(i)), yt, -0.5 + rt * Math.cos(at(i))], 0.5, 0.985, 1.1));
  for (let i = 1; i < n; i++) s.ix.push(t[0], t[i], t[i + 1]);
  more?.(s);
  return s.done();
}
/** The two ears of a pot, each a plate standing out from its side. */
const ears = (s: Shape): void => { for (const k of [-1, 1]) for (const [y, z, c] of [[0.55, -0.5, 1]] as const) { const x0 = k * 0.42, x1 = k * 0.5, a: V3 = [Math.min(x0, x1), y, z + 0.12], b: V3 = [Math.max(x0, x1), y, z + 0.12]; s.quad([a, b, [b[0], y + 0.07, z + 0.12], [a[0], y + 0.07, z + 0.12]], [0.3, 0.9, 0.1, 0.06], [c, c, c, c]); s.quad([[a[0], y + 0.07, z + 0.12], [b[0], y + 0.07, z + 0.12], [b[0], y + 0.07, z - 0.12], [a[0], y + 0.07, z - 0.12]], [0.3, 0.9, 0.1, 0.06], [1.7, 1.7, 1.4, 1.4]); } };

function canGeo(n = 6): THREE.BufferGeometry {
  const s = new Shape(), f = CAN.label, e = 0.01, at = (i: number): number => (i / n * 2 - 1) * ARC;
  for (const y of [0, 1]) for (let i = 0; i <= n; i++) s.v([0.5 * Math.sin(at(i)), y, -0.5 + 0.5 * Math.cos(at(i))], f[0] + e + (f[2] - 2 * e) * i / n, f[1] + e + (f[3] - 2 * e) * y, (y ? 1.02 : 0.86) * round(at(i), 0.2));
  for (let i = 0; i < n; i++) s.q(i, i + 1, i + n + 2, i + n + 1);
  // Its lid, and the lids of the two behind it.
  const L = CAN.lids, k = L[2] / 2, t: number[] = [];
  for (let i = 0; i <= n; i++) { const x = 0.5 * Math.sin(at(i)), z = 0.5 * Math.cos(at(i)); t.push(s.v([x, 1, -0.5 + z], L[0] + k * (0.5 + x * 0.97), L[1] + L[3] * (0.5 + z * 0.97), 1.08)); }
  for (let i = 1; i < n; i++) s.ix.push(t[0], t[i], t[i + 1]);
  const z0 = -0.5 + 0.5 * Math.cos(ARC), z1 = z0 - 1.36, z2 = z1 + 0.34, u0 = L[0] + k * 0.64, u1 = L[0] + L[2] - 0.004, v0 = L[1] + 0.01, v1 = L[1] + L[3] - 0.01;
  // (Its far corners cut off, as the last lid is round.)
  const w = (v1 - v0) / 4, uz = u1 - (u1 - u0) * 0.25, a = s.v([-0.48, 0.996, z0], u0, v0, 0.8), b = s.v([0.48, 0.996, z0], u0, v1, 0.8), c = s.v([0.48, 0.996, z2], uz, v1, 0.52), d = s.v([0.24, 0.996, z1], u1, v1 - w, 0.42), g = s.v([-0.24, 0.996, z1], u1, v0 + w, 0.42), h = s.v([-0.48, 0.996, z2], uz, v0, 0.52);
  s.q(a, b, c, h); s.q(h, c, d, g);
  // The sides of those two, for the end of a shelf: without them the lids hang in the air.
  for (const x of [-0.45, 0.45]) {
    const zs = x < 0 ? [z2, z0] : [z0, z2], us = x < 0 ? [f[0] + 0.03, f[0] + 0.3] : [f[0] + f[2] - 0.3, f[0] + f[2] - 0.03], sh = x < 0 ? [0.26, 0.5] : [0.5, 0.26];
    s.q(s.v([x, 0, zs[0]], us[0], f[1] + e, sh[0] * 0.8), s.v([x, 0, zs[1]], us[1], f[1] + e, sh[1] * 0.8), s.v([x, 0.996, zs[1]], us[1], f[1] + f[3] - e, sh[1]), s.v([x, 0.996, zs[0]], us[0], f[1] + f[3] - e, sh[0]));
  }
  return s.done();
}

/** A bag standing up: fat low down, flat crimps at both ends. */
function bagGeo(): THREE.BufferGeometry {
  const X = [-0.5, -0.26, 0.26, 0.5], Y = [0, 0.075, 0.46, 0.93, 1], B = [0.16, 0.42, 1, 0.42, 0.12], E = [0.05, 0.2, 0.34, 0.14, 0.05], W = [0.95, 0.98, 1, 0.98, 0.96];
  const g = new THREE.BufferGeometry(), pos: number[] = [], uv: number[] = [], ix: number[] = [], col: number[] = [];
  Y.forEach((y, j) => X.forEach((x, i) => { pos.push(x * W[j], y, -0.95 + 0.95 * (i === 0 || i === 3 ? E[j] : B[j])); uv.push(0.012 + 0.976 * (x + 0.5), 0.012 + 0.976 * y); }));
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) { const a = j * 4 + i; ix.push(a, a + 1, a + 5, a, a + 5, a + 4); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
  // Shaded at the size it is on the shelf.
  g.scale(0.25, 0.31, 0.12); g.computeVertexNormals();
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) { const s = 0.5 + 0.42 * Math.max(0, n.getZ(i)) + 0.3 * n.getY(i) - 0.06 * n.getX(i); col.push(s, s, s); }
  g.deleteAttribute('normal'); g.scale(4, 1 / 0.31, 1 / 0.12);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** A bolt of cloth on its end: the fold rounded over the board. */
function boltGeo(): THREE.BufferGeometry {
  const s = new Shape(), P = [[-0.5, -1, 0.02, 0.3], [-0.5, -0.12, 0.3, 0.72], [-0.28, 0, 0.35, 1], [0.28, 0, 0.42, 1], [0.5, -0.12, 0.47, 0.72], [0.5, -1, 0.74, 0.3]], K = BOLT.cloth[2] / 0.76;
  for (const y of [0, 1]) for (const [x, z, u, k] of P) s.v([x, y, z], u * K, 0.012 + 0.976 * y, k * (y ? 1.03 : 0.72));
  for (let i = 0; i < 5; i++) s.q(i, i + 1, i + 7, i + 6);
  s.quad([[-0.5, 1, -0.02], [0.5, 1, -0.02], [0.5, 1, -1], [-0.5, 1, -1]], BOLT.end, [1.02, 1.02, 0.7, 0.7]);
  return s.done();
}

/**
 * A garment on its hanger: x -0.5..0.5 (shoulders), y -1..0 (the hook at 0), z -0.5..0.5 (its thickness). The body one soft tube, flat
 * at the shoulders and full at the hem, the sleeves hanging a little forward and closed at the cuff. The one at +x is out in the aisle and
 * made with care; the one at -x hangs in the middle of the rack. `far`: for across the store.
 */
function garmentGeo(long: boolean, far = false): THREE.BufferGeometry {
  const s = new Shape(), B = CLOTH.body, S = CLOTH.sleeve, NB = far ? 6 : 10, topOf = (a: number): number => -0.07 - 0.1 * Math.abs(a) ** 1.4;
  const half = (v: number): number => (v < 0.2 ? 0.42 - 0.45 * v : 0.33 + 0.035 * (v - 0.2)), V = far ? [0.04, 1] : [0, 0.16, 0.56, 1];
  // The front from the left round to the right, then the back: a seam at each side, so the cloth's picture is whole on both.
  for (const side of [1, -1]) {
    const o = s.pos.length / 3, n = NB / 2;
    for (const v of V) for (let i = 0; i <= n; i++) {
      const th = Math.PI * (1 - i / n), a = Math.cos(th), out = Math.max(0, Math.sin(th)) ** 0.5, top = topOf(a), fold = Math.sin(6.2 * a + 1.1 + (side < 0 ? 2 : 0)) * v, full = v < 0.1 ? 0.15 : 0.27 + 0.08 * v;
      s.v([a * half(v), top + (-1 - top) * v + (v === 1 ? 0.006 * Math.sin(5 * a + side) : 0), side * out * full + 0.05 * fold * out], B[0] + 0.01 + (B[2] - 0.02) * (side > 0 ? (a + 1) / 2 : (1 - a) / 2), 0.012 + 0.976 * (1 - v),
        (0.66 + 0.34 * out) * (1 + 0.1 * fold) * (1.04 - 0.14 * v) * (side > 0 ? 1 : 0.94));
    }
    for (let j = 0; j < V.length - 1; j++) for (let i = 0; i < n; i++) { const p = o + j * (n + 1) + i, q = p + n + 1; if (side > 0) s.q(q, q + 1, p + 1, p); else s.q(p, p + 1, q + 1, q); }
  }
  const L = long ? 0.77 : 0.27;
  for (const sx of [1, -1]) {
    const best = sx > 0 && !far, R = far ? (sx > 0 ? [0, 0.13, 1] : [0.06, 1]) : best ? (long ? [0, 0.035, 0.13, 0.42, 0.72, 1, 1.004] : [0, 0.1, 0.36, 1, 1.01]) : [0, 0.12, 1], NA = best ? 6 : far && sx < 0 ? 2 : 4, o = s.pos.length / 3;
    for (const v of R) for (let i = 0; i <= NA; i++) {
      // Closed over at the shoulder by a short ridge at the seam, and at the cuff by the dark inside of it.
      const an = ((i / NA) * 2 - 1) * 1.8, cap = v > 0.02, cuff = v > 1, w = Math.min(v, 1), bend = long ? Math.sin(w * 2.7) : 0, crease = best && cap ? Math.sin(w * 15 + an * 1.7) : 0;
      const dome = Math.min(1, Math.sqrt(w / (long ? 0.13 : 0.36)));      // (it goes on from the slope of the shoulder, and rounds over)
      const rx = cuff ? 0.03 : (0.035 + 0.09 * dome - 0.04 * w) * (1 + 0.1 * crease), rz = cuff ? 0.16 : (0.2 + 0.21 * dome - 0.12 * w) * (1 + 0.05 * crease), cx = 0.325 + 0.03 * dome - (long ? 0.03 : -0.015) * w + 0.014 * bend;
      s.v([sx * (cx + rx * Math.cos(an)), -0.128 - L * w + 0.05 * (1 - dome) * Math.cos(an) - 0.03 * (1 - dome) + (cuff ? 0.012 : 0), rz * Math.sin(an) + 0.11 * bend], S[0] + 0.01 + (S[2] - 0.02) * (i / NA), 0.012 + 0.976 * (1 - w),
        cuff ? 0.22 : (0.5 + 0.54 * Math.max(0, Math.cos(an * 0.84)) ** 0.8) * (1.07 - 0.2 * w) * (1 + 0.1 * Math.cos(w * 15 + an * 1.7) * (best ? 1 : 0)));
    }
    for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < NA; i++) { const a = o + j * (NA + 1) + i, b = a + NA + 1; s.q(a, a + 1, b + 1, b); }
  }
  if (!far) for (const p of [[[-0.01, -0.08, 0.02], [0.012, -0.08, 0.02], [0.012, 0.045, 0.02], [-0.01, 0.045, 0.02]], [[-0.055, 0.045, 0.02], [0.012, 0.045, 0.02], [0.012, 0.032, 0.02], [-0.055, 0.032, 0.02]]] as V3[][]) s.quad(p, [0.3, 0.5, 0.05, 0.05], [0.7, 0.7, 0.9, 0.9]);
  return s.done();
}

/** A roll of carpet or a rug, standing: its light comes from local +z, which is up once it lies down. */
function rollGeo(n: number, soft = false): THREE.BufferGeometry {
  const s = new Shape(), S = ROLL.side, E = ROLL.end, at = (i: number): number => (i / n) * Math.PI * 2, cap = soft ? 0.445 : 0.5;
  // (`soft`: the edge at either end turned over, as carpet's is.)
  const rows = soft ? [[0, 0.445], [0.007, 0.5], [0.993, 0.5], [1, 0.445]] : [[0, 0.5], [1, 0.5]];
  for (const [y, R] of rows) for (let i = 0; i <= n; i++) s.v([R * Math.sin(at(i)), y, -0.5 + R * Math.cos(at(i))], S[0] + 0.01 + (S[2] - 0.02) * i / n, 0.012 + 0.976 * y, 0.58 + 0.44 * Math.max(0, Math.cos(at(i)) * 0.75 + 0.25));
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; s.q(a, a + 1, a + n + 2, a + n + 1); }
  for (const y of [0, 1]) {
    const t: number[] = [];
    for (let i = 0; i < n; i++) { const x = Math.sin(at(i)), z = Math.cos(at(i)); t.push(s.v([cap * x, y, -0.5 + cap * z], E[0] + E[2] * (0.5 + 0.49 * x), E[1] + E[3] * (0.5 + 0.49 * z), 0.98 + 0.08 * z)); }
    for (let i = 1; i < n - 1; i++) s.ix.push(...(y ? [t[0], t[i], t[i + 1]] : [t[0], t[i + 1], t[i]]));
  }
  return s.done();
}

/** A card in a holder on a short post: the card y 0.3..1, both faces. */
function signGeo(): THREE.BufferGeometry {
  const s = new Shape(), P: Rect = [0.02, 0.35, 0.03, 0.05];
  s.quad([[-0.5, 0.3, 0.012], [0.5, 0.3, 0.012], [0.5, 1, 0.012], [-0.5, 1, 0.012]], WHOLE);
  s.quad([[0.5, 0.3, -0.012], [-0.5, 0.3, -0.012], [-0.5, 1, -0.012], [0.5, 1, -0.012]], WHOLE, [0.92, 0.92, 0.95, 0.95]);
  for (const [a, b] of [[1, 0], [0, 1]]) for (const k of [1, -1]) s.quad([[-0.022 * a * k, 0, -0.022 * b * k], [0.022 * a * k, 0, 0.022 * b * k], [0.022 * a * k, 0.3, 0.022 * b * k], [-0.022 * a * k, 0.3, -0.022 * b * k]], P, [0.5, 0.5, 0.62, 0.62]);
  return s.done();
}
/** A department's sign: a panel a hand thick hung from the ceiling, y -0.5..0.5, its two wires up to `top`. */
function hangGeo(top: number): THREE.BufferGeometry {
  const s = new Shape(), t = 0.045, e: Rect = [0.004, 0.3, 0.026, 0.1];
  s.quad([[-0.5, -0.5, t], [0.5, -0.5, t], [0.5, 0.5, t], [-0.5, 0.5, t]], WHOLE); s.quad([[0.5, -0.5, -t], [-0.5, -0.5, -t], [-0.5, 0.5, -t], [0.5, 0.5, -t]], WHOLE, [0.95, 0.95, 0.95, 0.95]);
  for (const k of [1, -1]) s.quad([[0.5 * k, -0.5, t * k], [0.5 * k, -0.5, -t * k], [0.5 * k, 0.5, -t * k], [0.5 * k, 0.5, t * k]], e, [0.7, 0.7, 0.7, 0.7]);
  s.quad([[-0.5, -0.5, -t], [0.5, -0.5, -t], [0.5, -0.5, t], [-0.5, -0.5, t]], e, [0.5, 0.5, 0.5, 0.5]);
  for (const x of [-0.42, 0.42]) for (const k of [1, -1]) s.quad([[x - 0.0025 * k, 0.5, 0], [x + 0.0025 * k, 0.5, 0], [x + 0.0025 * k, top, 0], [x - 0.0025 * k, top, 0]], e, [0.35, 0.35, 0.35, 0.35]);
  return s.done();
}

export const SHAPES = (): Record<string, THREE.BufferGeometry> => {
  const card = new Shape(); card.quad([[-0.5, -1, 0], [0.5, -1, 0], [0.5, 0, 0], [-0.5, 0, 0]], WHOLE, [0.92, 0.92, 1.04, 1.04]);
  return {
    box: boxGeo(), bag: bagGeo(), can: canGeo(), bolt: boltGeo(), card: card.done(),
    jar: turned([[0.5, 0, 0.85], [0.5, 0.72, 1.02], [0.41, 0.83, 1.05], [0.41, 1, 1.05]], 8, 0.3),
    soda: turned([[0.5, 0, 0.8], [0.5, 0.6, 1], [0.17, 0.91, 1.08], [0.17, 1, 1.05]], 4, 0.4),
    wash: turned([[0.5, 0, 0.84], [0.5, 0.72, 1.02], [0.26, 0.83, 1.08], [0.24, 1, 1.05]], 4, 0.24),
    squat: turned([[0.46, 0, 0.84], [0.5, 0.62, 1], [0.36, 0.83, 1.12], [0.36, 1, 1.05]], 4, 0.24),
    pot: turned([[0.4, 0, 0.74], [0.425, 0.06, 0.9], [0.425, 0.66, 1.02], [0.445, 0.67, 1.1], [0.3, 0.81, 1.16], [0.07, 0.865, 1.1], [0.08, 0.99, 1.2]], 8, 0.34, ears),
    lamp: turned([[0.17, 0, 0.8], [0.25, 0.09, 0.9], [0.26, 0.2, 1], [0.17, 0.31, 1.06], [0.06, 0.37, 1], [0.06, 0.44, 0.6], [0.5, 0.445, 0.92], [0.32, 1, 1.12]], 8, 0.1),
    garment: garmentGeo(true), garmentS: garmentGeo(false), garmentF: garmentGeo(true, true), garmentSF: garmentGeo(false, true),
    roll: rollGeo(14, true), rollF: rollGeo(8), sign: signGeo(), hang: hangGeo(1.45),
  };
};
