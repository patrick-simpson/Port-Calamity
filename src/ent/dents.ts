// The drawn dents of a car: up to six, each with a place, a direction, a width and a depth taken from what was hit.
//
// THE RULE (owner, Dec 22): these are a picture and nothing else. Health, power, grip and lost parts come from CarDamage's
// zones, which are worked out exactly as before; nothing that drives a car may read anything in this file. They are sent
// to other players (dentWire.ts) to be drawn there too. (tools/crash/bench.mjs proves the driving side, unit.mjs this one.)
//
// Car frame: +x the car's left, +z forward, meters. The normal of a dent points INTO the car. No allocation per hit.

/** Dents a car keeps; numbers each takes: contact x, z; inward normal x, z; half width; depth. */
export const MAX_DENTS = 6, DENT_N = 6;
/** The widest half width a dent has: a flat wall. Under NARROW it is a post, and digs deeper. */
export const WIDE = 1.2, NARROW = 0.35;
const END_MAX = 0.9, SIDE_MAX = 0.38;

/** As bytes for the others (dentWire.ts): the count that says none are known, the bytes before the dents, and the bytes of each. */
export const DENTS_UNKNOWN = 0xff, DENTS_HEAD = 3, DENT_WIRE = 6;
/** How many bytes the dents at `o` of `b` take; 0 when they are not well formed. */
export function dentsLength(b: Uint8Array, o: number): number {
  if (o + DENTS_HEAD > b.length) return 0;
  const n = b[o] === DENTS_UNKNOWN ? 0 : b[o], l = DENTS_HEAD + n * DENT_WIRE;
  return n > MAX_DENTS || o + l > b.length ? 0 : l;
}

export class Dents {
  readonly a = new Float32Array(MAX_DENTS * DENT_N);
  n = 0;
  /** Hits on this car have been seen here. Until then (another player's car, of which only the zones are sent) dents are made up from the zones. */
  own = false;
  /** Goes up with every change, so a row already worked out is known to be still good (dentTex.ts same()). */
  rev = 0;
  clear(): void { this.n = 0; this.own = false; this.rev++; }
}

/** Depth (m) for the car's own change of speed `v` (m/s), by how much the hit was on an end (1) or a side (0). */
export function dentDepth(v: number, end: number, narrow: boolean): number {
  const e = Math.max(0, v - 2.2) * 0.045 * (narrow ? 1.5 : 1), s = Math.max(0, v - 1.5) * 0.026 * (narrow ? 1.4 : 1);
  return end * END_MAX * (1 - Math.exp(-e / END_MAX)) + (1 - end) * SIDE_MAX * (1 - Math.exp(-s / SIDE_MAX));
}

/**
 * Add one hit. (nx, nz) the inward normal; `t` where along the struck face its middle lies, measured from the car's middle
 * along (nz, -nx); `w` half the width of what was struck; `v` the car's own change of speed. Returns which dent it is, or -1.
 */
export function fold(d: Dents, nx: number, nz: number, t: number, w: number, v: number, hl: number, hw: number): number {
  const l = Math.hypot(nx, nz);
  if (!(l > 1e-3) || !Number.isFinite(l + t + w + v)) return -1;
  t = Math.max(-hl - hw, Math.min(hl + hw, t));
  nx /= l; nz /= l;
  d.own = true; d.rev++;
  w = Math.max(0.1, Math.min(WIDE, w));
  let depth = dentDepth(Math.min(v, 60), nz * nz, w < NARROW);
  if (depth < 0.008) return -1;
  const s = hl * Math.abs(nz) + hw * Math.abs(nx);
  let x = -nx * s + nz * t, z = -nz * s - nx * t;
  const a = d.a, most = nz * nz * END_MAX + nx * nx * SIDE_MAX;
  let at = -1, low = Infinity, lowAt = 0;
  for (let i = 0; i < d.n; i++) {
    const o = i * DENT_N;
    if (a[o + 5] < low) { low = a[o + 5]; lowAt = i; }
    // The same place from the same side by something of the same sort: one dent, deeper. (A post after a wall keeps its V.)
    if (at < 0 && Math.hypot(a[o] - x, a[o + 1] - z) < 0.4 && a[o + 2] * nx + a[o + 3] * nz > 0.866 && Math.max(w, a[o + 4]) < 2.2 * Math.min(w, a[o + 4])) at = i;
  }
  if (at >= 0) {
    const o = at * DENT_N, k = depth / (depth + a[o + 5]);
    x = a[o] + (x - a[o]) * k; z = a[o + 1] + (z - a[o + 1]) * k;
    nx = a[o + 2] + (nx - a[o + 2]) * k; nz = a[o + 3] + (nz - a[o + 3]) * k;
    const m = Math.hypot(nx, nz); nx /= m; nz /= m;
    w = Math.max(w, a[o + 4]);
    depth = Math.max(a[o + 5], Math.min(most, Math.hypot(depth, a[o + 5])));
  } else if (d.n < MAX_DENTS) at = d.n++;
  else if (depth > low) at = lowAt;
  else return -1;
  const o = at * DENT_N;
  a[o] = x; a[o + 1] = z; a[o + 2] = nx; a[o + 3] = nz; a[o + 4] = w; a[o + 5] = depth;
  return at;
}

/** The same for a caller who knows only the point: the face it lies on is the one the zones would pick (carDamage.ts dent()). */
export function foldAt(d: Dents, lx: number, lz: number, hl: number, hw: number, v: number, w = 0.6): number {
  const u = Math.max(-1, Math.min(1, lz / hl)), s = Math.max(-1, Math.min(1, lx / hw));
  if (Math.abs(u) > Math.abs(s) * 0.85) { const k = u > 0 ? -1 : 1; return fold(d, 0, k, k * s * hw, w, v, hl, hw); }
  const k = s > 0 ? -1 : 1;
  return fold(d, k, 0, -k * u * hl, w, v, hl, hw);
}

/** Zone 0 to 3 (front, rear, left, right) pushed in by `z`, broadly: all there is to go by when only the zones are known. */
export function foldZone(d: Dents, zone: number, z: number, hl: number, hw: number): void {
  const v = z * 26 + 2.5;
  if (zone < 2) fold(d, 0, zone === 0 ? -1 : 1, 0, WIDE, v, hl, hw); else fold(d, zone === 2 ? -1 : 1, 0, 0, 0.7, v, hl, hw);
}

/** Where a model's metal and glass are, in its own frame: nose and tail, the foot of the windshield and of the rear window, half its width, how high the windows begin and end, and half the way between its axles (below zero: its lining is made of small faces, which bend with its skin). */
export interface CarShape { zf: number; zr: number; cf: number; cr: number; hw: number; belt: number; top: number; axle: number; /** Its front door's front seam, rear seam and foot (carDamage.ts doorOf). */ door?: readonly [number, number, number] }

/** Numbers in one car's row of the dent texture, and those before the first dent. */
export const ROW_TEXELS = 16, ROW_N = ROW_TEXELS * 4, ROW_HEAD = 16;

/** How deep a dent of depth `D` is drawn: held to what the model has room for (see dentRow). `nz`: its normal's part along the car. */
export function depthDrawn(D: number, nz: number, m: CarShape): number {
  const nz2 = nz * nz, end = nz < 0 ? m.zf - m.cf : m.zr - m.cr;
  const room = nz2 * Math.max(0.8, end + 0.25) + (1 - nz2) * 1.3, cap = Math.min(0.45 * room, nz2 * END_MAX + (1 - nz2) * SIDE_MAX);
  const q = D / cap;
  return D / Math.sqrt(Math.sqrt(1 + q * q * q * q));
}

const _order = new Int32Array(MAX_DENTS), _depth = new Float32Array(MAX_DENTS);

/**
 * The dents as the shader wants them, from number ROW_HEAD of `out` on, deepest first, eight numbers each: the contact, the
 * normal, half width, depth, reach, and how much it leaves the car above the windows alone. Returns how many. The depths
 * are held here to what the model has room for: the crush of a nose ends at the windshield, so the pillars and the roof stay.
 * (sx, sz): what stretches the model to this car, when it is drawn as another kind.
 */
export function dentRow(d: Dents, m: CarShape, sx: number, sz: number, out: Float32Array): number {
  const a = d.a, R = 0.3;
  for (let i = 0; i < d.n; i++) {
    _depth[i] = depthDrawn(a[i * DENT_N + 5], a[i * DENT_N + 3], m);
    let k = i;
    while (k > 0 && _depth[_order[k - 1]] < _depth[i]) { _order[k] = _order[k - 1]; k--; }
    _order[k] = i;
  }
  for (let k = 0; k < d.n; k++) {
    const i = _order[k], o = i * DENT_N, p = ROW_HEAD + k * 8, nx = a[o + 2], nz = a[o + 3], nz2 = nz * nz, D = _depth[i];
    const ez = nz < 0 ? m.zf : m.zr, end = nz < 0 ? m.zf - m.cf : m.zr - m.cr, room = nz2 * Math.max(0.8, end + 0.25) + (1 - nz2) * 1.3;
    // Along the face the contact is where it was; along the normal it is put on the model's own skin, whose corners are round.
    const t = a[o] / sx * nz - a[o + 1] / sz * nx, s = (ez - R) * Math.abs(nz) + (m.hw - R) * Math.abs(nx) + R;
    out[p] = -nx * s + nz * t; out[p + 1] = -nz * s - nx * t; out[p + 2] = nx; out[p + 3] = nz;
    out[p + 4] = a[o + 4]; out[p + 5] = D; out[p + 6] = Math.max(2.22 * D, Math.min(0.25 + 2.2 * D, room));
    out[p + 7] = end < 0.5 ? 1 : 1 - nz2;
  }
  return d.n;
}

/** How far the deepest dent on the front end is, m (0 with none): what the steam is told by. Drawn only. */
export function frontPush(d: Dents): number {
  let m = 0;
  for (let i = 0; i < d.n; i++) { const o = i * DENT_N; if (d.a[o + 3] < -0.5 && d.a[o + 5] > m) m = d.a[o + 5]; }
  return m;
}

/** How far the dents have pushed what stands at (x, z), into out: a wheel goes back with the arch round it, or it is left standing out in the open. Drawn only. */
export function pushAt(d: Dents, x: number, z: number, out: { x: number; z: number }): void {
  const a = d.a;
  out.x = out.z = 0;
  for (let i = 0; i < d.n; i++) {
    const o = i * DENT_N, rx = x - a[o], rz = z - a[o + 1], nx = a[o + 2], nz = a[o + 3], D = a[o + 5], s = Math.max(0, rx * nx + rz * nz), L = 0.25 + 2.2 * D;
    if (s >= L) continue;
    const q = Math.max(0, Math.min(1, (Math.abs(rx * nz - rz * nx) - a[o + 4]) / (0.35 + 0.5 * D))), k = Math.min(0.3, D * (1 - s / L) ** 2 * (1 - q * q * (3 - 2 * q)));
    out.x += nx * k; out.z += nz * k;
  }
}

/** How far one dent of a row moves a point at (x, y, z), as the shader does it (kept in step by tools/crash/unit.mjs). For tests. */
export function dentPush(row: Float32Array, k: number, belt: number, x: number, y: number, z: number): number {
  const p = ROW_HEAD + k * 8, rx = x - row[p], rz = z - row[p + 1], nx = row[p + 2], nz = row[p + 3], D = row[p + 5], L = row[p + 6];
  const s = Math.max(-0.4, rx * nx + rz * nz), t = Math.abs(rx * nz - rz * nx), ss = (v: number): number => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); };
  const k1 = s < 0 ? 1 - 2 * s / L : s < L ? (1 - s / L) ** 2 : 0;
  return D * k1 * (1 - ss((t - row[p + 4]) / (0.35 + 0.5 * D))) * (1 - 0.92 * row[p + 7] * ss((y - belt + 0.05) / 0.4));
}
