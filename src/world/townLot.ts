// The Holding Pattern as it is laid out: the big parking lot behind Main Street's west row, and the smaller one across Dutch
// Elm St. Rows of stalls, planted islands with maples and black globe lamps, paver walks, grass at the edges.
//
// This file is only the plan: outlines and lists, in world metres. streetMeshes.ts lays the asphalt, grass, pavers, kerbs
// and paint into the streets' own batches (no draw call of its own), streetGround.ts asks onIsland() so people and cars
// stand on a raised island, streets.ts takes the stalls as kerb places (so the cars in them are real ones, to be stolen or
// towed), and ground.ts plants the trees and stands the lamps.
//
// Holding Pattern Ln runs through the lot: inside it the lane is the aisle, with no sidewalks of its own (openLane()).

import type { RoadEdge } from './plan';
import type { StreetGraph } from './streets';

export type Pt = readonly [number, number];
/** A raised outline, counter-clockwise or not: its points, what it is planted or paved with, and which sides have no kerb (a side is named by the point it starts at). */
export interface Island { p: Pt[]; kind: 'grass' | 'pavers' | 'walk'; open?: ReadonlySet<number> }
export interface Stall { x: number; z: number; h: number }

const HALF = 6, D = 5, PITCH = 2.75;
/** Holding Pattern Ln's three lengths inside the lot, north to south, as streetData.ts has them. */
const MID: Pt = [37.8, -1863.3];
const UP: Pt[] = [[34.64, -1934.9], MID], DOWN: Pt[] = [MID, [38.4, -1849.8], [34.38, -1767]], OVER: Pt[] = [MID, [26.8, -1854.1], [18.1, -1835.2], [15, -1801.1]];

/** True for the lane where it is the lot's aisle. */
export function openLane(e: RoadEdge, g: StreetGraph): boolean {
  if (e.name !== 'Holding Pattern Ln') return false;
  const a = g.nodes[e.a], b = g.nodes[e.b];
  return Math.max(a.x, b.x) < 45 && Math.max(a.z, b.z) < -1760 && Math.min(a.z, b.z) > -1940;
}

/** x of a lane's middle at height z (they all run north to south). */
function xAt(l: readonly Pt[], z: number): number {
  for (let i = 0; i + 1 < l.length; i++) {
    const [ax, az] = l[i], [bx, bz] = l[i + 1];
    if ((z >= az && z <= bz) || i + 2 === l.length || (i === 0 && z < az)) return ax + ((bx - ax) * (z - az)) / (bz - az);
  }
  return l[0][0];
}

/** The line `d` to the right of a polyline (left, if negative), mitred at its bends as the carriageway is. */
function beside(l: readonly Pt[], d: number): Pt[] {
  return l.map((p, i) => {
    const a = l[Math.max(0, i - 1)], b = l[Math.min(l.length - 1, i + 1)];
    const n = (q: Pt, r: Pt): Pt => { const x = r[0] - q[0], z = r[1] - q[1], L = Math.hypot(x, z) || 1; return [-z / L, x / L]; };
    const u = i > 0 ? n(a, p) : n(p, b), v = i < l.length - 1 ? n(p, b) : u;
    let x = u[0] + v[0], z = u[1] + v[1];
    const L = Math.hypot(x, z) || 1; x /= L; z /= L;
    const m = d / Math.max(0.55, x * u[0] + z * u[1]);
    return [p[0] + x * m, p[1] + z * m] as Pt;
  });
}

/** The corners of an outline rounded off, each by its own radius (0: left sharp). */
function rounded(p: readonly Pt[], r: readonly number[]): Pt[] {
  const out: Pt[] = [];
  p.forEach((c, i) => {
    const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length], la = Math.hypot(a[0] - c[0], a[1] - c[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const R = Math.min(r[i] ?? 0, la * 0.49, lb * 0.49);
    if (R < 0.05) { out.push(c); return; }
    const s: Pt = [c[0] + ((a[0] - c[0]) / la) * R, c[1] + ((a[1] - c[1]) / la) * R], e: Pt = [c[0] + ((b[0] - c[0]) / lb) * R, c[1] + ((b[1] - c[1]) / lb) * R];
    const n = R > 1.5 ? 6 : 4;
    for (let k = 0; k <= n; k++) { const t = k / n, u = 1 - t; out.push([u * u * s[0] + 2 * u * t * c[0] + t * t * e[0], u * u * s[1] + 2 * u * t * c[1] + t * t * e[1]]); }
  });
  return out;
}

export interface Lot {
  /** Asphalt, as four-cornered pieces. */
  tar: [Pt, Pt, Pt, Pt][];
  isles: Island[];
  stalls: Stall[];
  /** Painted lines, end to end. */
  lines: [Pt, Pt][];
  /** Maples (x, z, size) and globe lamps (x, z). */
  trees: [number, number, number][];
  lamps: Pt[];
  /** Ways in across a sidewalk: x0, z0, x1, z1. */
  ways: [number, number, number, number][];
}

/**
 * Stalls along a line of tails from a to b, `n` of them, noses toward (dx, dz); `skip` leaves places out. Lines both sides
 * of each. The odd one is backed in, as somebody always has.
 */
function row(L: Lot, a: Pt, b: Pt, dx: number, dz: number, skip: ReadonlySet<number> = new Set()): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(len / PITCH), ux = (b[0] - a[0]) / n, uz = (b[1] - a[1]) / n;
  const had = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (skip.has(i)) continue;
    const x = a[0] + ux * (i + 0.5), z = a[1] + uz * (i + 0.5), back = (Math.abs(Math.sin(x * 12.9 + z * 78.2)) * 43758.5) % 1 < 0.16;
    L.stalls.push({ x: x + dx * D / 2, z: z + dz * D / 2, h: back ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz) });
    had.add(i); had.add(i + 1);
  }
  for (const i of had) { const x = a[0] + ux * i, z = a[1] + uz * i; L.lines.push([[x + dx * 0.05, z + dz * 0.05], [x + dx * D, z + dz * D]]); }
}

/** An island across a row: from the nose line out to the tails, its outer end round. (nx, nz) points from the noses to the tails. */
function finger(L: Lot, a: Pt, b: Pt, nx: number, nz: number, kind: Island['kind'], reach = D - 0.35, r = 1.25): void {
  const p = rounded([a, [a[0] + nx * reach, a[1] + nz * reach], [b[0] + nx * reach, b[1] + nz * reach], b], [0, r, r, 0]);
  L.isles.push({ p, kind, open: new Set([p.length - 1]) });
}

function build(): Lot {
  const L: Lot = { tar: [], isles: [], stalls: [], lines: [], trees: [], lamps: [], ways: [] };
  const tar = (x0: number, z0: number, x1: number, z1: number): void => { L.tar.push([[x0, z0], [x0, z1], [x1, z1], [x1, z0]]); };
  const WALK = 25.5;

  // ── East lot: the lane's two sides, and along the backs of the west row ───────────────────────────────────────────

  const tail = 4.05;
  // The backs: stalls between the dumpsters, noses to the wall. (Tails at 42.45; the bears keep their bins.)
  for (const [z0, n] of [[-1925.9, 2], [-1914.7, 4], [-1854.4, 3], [-1842.0, 4], [-1823.6, 2], [-1813.9, 3], [-1801.4, 3]] as const) { const t = z0 < -1900 ? 42.1 : 42.45; row(L, [t, z0], [t, z0 + n * PITCH], 1, 0); }
  tar(36, -1937.6, 48.5, -1774.2);
  // West of the lane's upper length, noses to the strip along Dutch Elm St.
  const nw = (z: number): number => xAt(UP, z) - tail, sw = (z: number): number => xAt(DOWN, z) - tail;
  const N0 = -1907.4, N1 = -1868.9, S0 = -1832.6, S1 = -1791.35;
  row(L, [nw(N0), N0], [nw(N1), N1], -1, 0, new Set([6, 7]));
  row(L, [sw(S0), S0], [sw(S1), S1], -1, 0, new Set([7]));
  tar(WALK - 0.2, -1913.4, 36, -1862); tar(29.4, -1924, 36, -1913.4); tar(20, -1866, 36, -1777.5); tar(26, -1777.5, 36, -1774.2);

  // The strip along the walk, upper length: grass, a paver walk through it at the middle island, maples and lamps.
  const nose = (f: (z: number) => number, z: number): number => f(z) - D;
  {
    const zA = -1911.6, zB = -1864.2;
    const p = rounded([[WALK, zA], [27.0, -1912.9], [31.2, -1910.2], [nose(nw, N0) + D - 0.4, N0], [nose(nw, N0), N0], [nose(nw, N1), N1], [nw(N1) - 0.4, N1], [nw(N1) - 1.0, -1865.4], [30.6, zB + 0.6], [WALK, -1862.6]], [0, 0.6, 1.2, 1.2, 0, 0, 1.6, 1.8, 2.2, 0]);
    L.isles.push({ p, kind: 'grass', open: new Set([p.length - 1]) });
    const m0 = N0 + 6 * PITCH, m1 = m0 + 2 * PITCH;
    finger(L, [nose(nw, m0), m0], [nose(nw, m1), m1], 1, 0, 'grass', D - 0.35, 2.2);
    // Pavers from the walk along Dutch Elm St through to the aisle.
    const c = (m0 + m1) / 2;
    L.isles.push({ p: [[WALK, c - 0.9], [WALK, c + 0.9], [nose(nw, c) + D - 0.36, c + 0.9], [nose(nw, c) + D - 0.36, c - 0.9]], kind: 'pavers', open: new Set([0, 1, 3]) });
    L.trees.push([27.2, -1909.8, 0.8], [26.7, -1899.2, 0.7], [27.2, -1880.6, 0.74], [28.6, -1866.6, 0.86], [30.2, m0 + 0.7, 0.62], [30.4, m1 - 0.7, 0.6]);
    L.lamps.push([29.6, -1909.2], [26.9, -1893.4], [27.6, -1873.4], [32.2, -1866.9]);
  }
  // Between the lane that swings off to Dutch Elm St and the one straight on: the long curved one.
  {
    const over = beside(OVER, -(HALF + 0.05)).slice(1), out: Pt[] = [];
    // Its west side runs along the swinging lane, eased at the bends.
    const w = rounded([over[0], over[1], over[2]], [0, 6, 0]);
    const cut = (x: number, z: number): Pt => [x, z];
    out.push(cut(sw(S0) - 0.4, S0), cut(xAt(DOWN, -1843) - HALF - 0.05, -1843), cut(xAt(DOWN, -1852) - HALF - 0.05, -1851.4));
    const top = out.length - 1;
    out.push(...w);
    const s = -1786.5;
    // Down the lane as far as the lane lies clear of the walk, then along the walk itself.
    out[out.length - 1] = [xAt(OVER, -1806) + HALF + 0.05, -1806];
    out.push([WALK - 3.6, -1797.6], [WALK, -1793.5], [WALK, s], [WALK, -1777.6], [27.2, -1777.6], [xAt(DOWN, -1778.5) - HALF - 0.6, -1778.2], [xAt(DOWN, s) - HALF - 0.4, s], [sw(S1) - 0.4, S1], [nose(sw, S1), S1], [nose(sw, S0), S0]);
    const R = out.map(() => 0);
    R[0] = 1.2; R[top] = 1.1; R[top + 1] = 1.4; R[out.length - 5] = 1.6; R[out.length - 4] = 1.4; R[out.length - 3] = 1.2;
    const p = rounded(out, R);
    const open = new Set<number>();
    p.forEach((q, i) => { const r = p[(i + 1) % p.length]; if ((Math.abs(q[0] - WALK) < 0.01 && Math.abs(r[0] - WALK) < 0.01) || (q[1] > -1777.7 && r[1] > -1777.7)) open.add(i); });
    L.isles.push({ p, kind: 'grass', open });
    const m0 = S0 + 7 * PITCH, m1 = m0 + PITCH;
    finger(L, [nose(sw, m0), m0], [nose(sw, m1), m1], 1, 0, 'grass');
    // A paver walk down the lane's side, from the crossing at the top to the corner of Tarnish St.
    const near = beside([[26.8, -1854.1], [18.1, -1835.2], [15, -1801.1]], -(HALF + 0.75)), far = beside([[26.8, -1854.1], [18.1, -1835.2], [15, -1801.1]], -(HALF + 2.35));
    const a: Pt[] = [near[1], [near[1][0] - 1.55, -1818], [xAt(OVER, -1806) + HALF + 0.75, -1806]], b: Pt[] = [far[1], [far[1][0] - 1.5, -1818], [xAt(OVER, -1806) + HALF + 2.35, -1806]];
    L.isles.push({ p: [...a, [WALK - 1.6, -1796.5], [WALK - 1.6, -1795], [WALK + 0.3, -1795], ...b.slice().reverse()], kind: 'pavers', open: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) });
    // And across the corner green, the way people cut through.
    L.isles.push({ p: [[WALK, -1790.6], [xAt(DOWN, -1788) - HALF - 0.45, -1787.4], [xAt(DOWN, -1784) - HALF - 0.45, -1784.2], [WALK, -1787.4]], kind: 'pavers', open: new Set([0, 1, 2, 3]) });
    L.trees.push([31.1, -1847.6, 0.85], [28.0, -1841.0, 0.95], [28.6, -1835.0, 0.8], [27.4, -1827.0, 0.66], [26.4, -1817.6, 0.7], [29.2, m0 + 1.35, 0.62], [25.6, -1805.4, 0.66], [27.4, -1781.0, 0.72]);
    L.lamps.push([30.0, -1838.4], [26.9, -1821.8], [30.9, m0 + 1.35], [25.4, -1799.8], [28.6, -1783.4]);
  }
  // The south end of the backs' row, by Tarnish St: a corner bed, and the walk along to the alley.
  {
    const p = rounded([[48.5, -1777.6], [42.2, -1777.6], [42.6, -1779.6], [48.5, -1779.9]], [0, 0.4, 1.2, 0]);
    L.isles.push({ p, kind: 'walk', open: new Set([p.length - 1, 0]) });
  }
  // Lamps against the backs, between the dumpsters.
  L.lamps.push([47.95, -1915.2], [47.95, -1830.9], [47.95, -1792.9]);

  // ── West lot, across Dutch Elm St ─────────────────────────────────────────────────────────────────────────────────

  const X = 4.5, T1 = -3.2, T2 = -10, ZN = -1860.2, ZS = -1806.6;
  // The two ways in cross the walk between its lamps and mailboxes.
  const IN: [number, number][] = [[-1858.1, -1852.0], [-1814.6, -1808.4]];
  tar(-19.2, ZN, X, ZS);
  for (const [a, b] of IN) L.ways.push([X, a, 8, b]);
  const a0 = IN[0][1] + 0.9, a1 = IN[1][0] - 0.9, na = Math.floor((a1 - a0) / PITCH), a2 = a0 + na * PITCH;
  row(L, [T1, a0], [T1, a2], 1, 0, new Set([6]));
  // Its strip of grass along the walk, with round ends that turn into the ways in.
  {
    const x1 = T1 + D;
    const p = rounded([[X, IN[0][1]], [T1 + 0.4, IN[0][1]], [T1 + 0.4, a0], [x1, a0], [x1, a2], [T1 + 0.4, a2], [T1 + 0.4, IN[1][0]], [X, IN[1][0]]], [1.4, 0.45, 0, 0, 0, 0, 0.45, 1.4]);
    const open = new Set<number>(); p.forEach((q, i) => { const r = p[(i + 1) % p.length]; if (Math.abs(q[0] - X) < 0.2 && Math.abs(r[0] - X) < 0.2) open.add(i); });
    L.isles.push({ p, kind: 'grass', open });
    const m0 = a0 + 6 * PITCH;
    finger(L, [x1, m0 + PITCH], [x1, m0], -1, 0, 'grass');
    L.trees.push([3.2, a0 + 4.6, 0.72], [3.2, a0 + 25.4, 0.7], [-0.4, m0 + 1.35, 0.6]);
    L.lamps.push([3.3, a0 + 0.9], [3.2, m0 + 1.35], [3.3, a2 - 1.0]);
  }
  // The far row, noses to the backs of the block behind, and the green along it.
  {
    const b0 = ZN + 1.6, nb = Math.floor((ZS - 1.4 - b0) / PITCH), b1 = b0 + nb * PITCH, x0 = T2 - D;
    row(L, [T2, b0], [T2, b1], -1, 0, new Set([5, 12]));
    const p = rounded([[x0, b0], [T2 - 0.4, b0], [T2 - 0.4, ZN], [-19.2, ZN], [-19.2, ZS], [T2 - 0.4, ZS], [T2 - 0.4, b1], [x0, b1]], [0, 1.1, 0, 0, 0, 0, 1.1, 0]);
    L.isles.push({ p, kind: 'grass' });
    for (const i of [5, 12]) { const m = b0 + i * PITCH; finger(L, [x0, m], [x0, m + PITCH], 1, 0, 'grass'); L.trees.push([x0 + 1.0, m + 1.35, 0.64]); L.lamps.push([x0 + 3.0, m + 1.35]); }
    L.isles.push({ p: [[x0 - 1.9, b0 + 1], [x0 - 0.5, b0 + 1], [x0 - 0.5, b1 - 1], [x0 - 1.9, b1 - 1]], kind: 'walk', open: new Set([0, 1, 2, 3]) });
    L.trees.push([-17.6, -1848.5, 0.78], [-17.9, -1830.6, 0.85], [-17.4, -1816.2, 0.8]);
  }
  // The ends: a bed at the north by the house, grass and the path people take at the south.
  {
    const n = rounded([[X, ZN], [X, IN[0][0]], [-1.5, IN[0][0]], [-3.4, ZN]], [0, 1.2, 0.8, 0.3]);
    L.isles.push({ p: n, kind: 'grass' });
    const s = rounded([[X, IN[1][1]], [-1.4, IN[1][1]], [-3.4, ZS], [X, ZS]], [1.2, 0.8, 0.3, 0]);
    L.isles.push({ p: s, kind: 'grass' });
  }
  return L;
}

/** Where the lanes' own street lamps stood until the lot was laid out (ground.ts). */
export const LANE_LAMPS: readonly Pt[] = [[41.91, -1921], [31.09, -1836.43], [42.73, -1801.83]];

let lot: Lot | null = null;
export function townLot(): Lot { return (lot ??= build()); }

const BOX = { x0: -19.3, z0: -1938, x1: 48.6, z1: -1777 };
/** True within the two lots (their asphalt, not only the islands). */
export function inTownLot(x: number, z: number, m = 0): boolean {
  if (x < BOX.x0 - m || x > BOX.x1 + m || z < BOX.z0 - m || z > BOX.z1 + m) return false;
  return x > 21 ? x < 48.6 + m : x < 4.6 + m && z > -1860.3 - m && z < -1806.5 + m;
}

/** Whether the plough's ridge at (x, z) would lie across the lot's stalls or one of its ways in: beside the lanes it is left only along the green, which is at (ox, oz) from it. */
export function bankInLot(e: RoadEdge, g: StreetGraph, x: number, z: number, ox: number, oz: number, half: number): boolean {
  if (openLane(e, g)) {
    const l = Math.hypot(ox, oz), ax = (oz / l) * half, az = (-ox / l) * half;
    return !(onIsland(x + ox + ax, z + oz + az) && onIsland(x + ox - ax, z + oz - az));
  }
  return townLot().ways.some(([x0, z0, x1, z1]) => x > x0 && x < x1 + 4 && z > z0 - half - 0.6 && z < z1 + half + 0.6);
}

let boxes: { p: Pt[]; x0: number; z0: number; x1: number; z1: number }[] | null = null;
/** True on a raised island, bed or walk of the lot. */
export function onIsland(x: number, z: number): boolean {
  if (x < BOX.x0 || x > BOX.x1 || z < BOX.z0 || z > BOX.z1) return false;
  boxes ??= townLot().isles.map(({ p }) => ({ p, x0: Math.min(...p.map((q) => q[0])), z0: Math.min(...p.map((q) => q[1])), x1: Math.max(...p.map((q) => q[0])), z1: Math.max(...p.map((q) => q[1])) }));
  for (const b of boxes) {
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    let on = false;
    const p = b.p;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) on = !on;
    if (on) return true;
  }
  return false;
}
