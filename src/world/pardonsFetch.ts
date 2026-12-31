// Doreen's list, the store's side of it (the job itself is game/fetch.ts): what can be on the list, where each thing is put
// down, and how far it is to walk to it round the shelves.
//
//   GOODS     three things a department, each a handful of primitives merged into one vertex-coloured shape (as the finds are,
//             pardonsItems.ts), built when it is wanted.
//   put()     one place in a department, against the fixtures the layout file says are there (models/pardons_stock.json).
//   Floor     the sales floor as half-metre squares, blocked where a wall, shelf, rack or counter is, and a walking distance
//             from any square to a thing: the clock is worked out from it, and "warm" and "cold" are read from it.

import * as THREE from 'three';
import type { Colliders } from './collide';
import { PD } from './pardonsSite';
import { clearOfSign } from './pardonsFinds';
import { buildParts, bx, co, cy, sp, to, type Part } from './pardonsItems';

const P = Math.PI;
const WOOD = 0x9b6a3c, DK = 0x5a3a22, STEEL = 0x9aa0a6, BLACK = 0x1e1e20, WHITE = 0xf2f0e8, BRASS = 0xc9a13a, RED = 0xc62f2a, GREEN = 0x2f7a4a, PINK = 0xe86aa0, BLUE = 0x2b5fae;

/** The departments in the layout file's order: the words on the sign over it, and where that is as you come in at the doors. */
export const DEPTS: readonly { name: string; at: string }[] = [
  { name: 'Grocery', at: 'straight ahead' },
  { name: 'Health & Beauty', at: 'straight ahead, all the way back' },
  { name: 'Housewares', at: 'middle of the store, front' },
  { name: 'Hardware', at: 'middle of the store, back' },
  { name: 'Clothing', at: 'right of the middle' },
  { name: 'Fabric', at: 'far right, front' },
  { name: 'Furniture', at: 'far right, halfway back' },
  { name: 'Flooring & Rugs', at: 'far right, back corner' },
];

export interface Good { dept: number; name: string; parts: Part[] }

export const GOODS: readonly Good[] = [
  // Grocery
  { dept: 0, name: 'creamed corn, one dent', parts: [cy(0xf0c63a, 0.15, 0.15, 0.36, [0, 0.19, 0], undefined, 18), cy(STEEL, 0.155, 0.155, 0.02, [0, 0.01, 0], undefined, 18), cy(STEEL, 0.155, 0.155, 0.02, [0, 0.37, 0], undefined, 18), cy(GREEN, 0.152, 0.152, 0.1, [0, 0.2, 0], undefined, 18), bx(0xb98f1e, 0.12, 0.1, 0.03, [0, 0.3, 0.138], [0.3, 0, 0])] },
  { dept: 0, name: 'a wheel of cheese, mostly round', parts: [cy(0xe9b23c, 0.24, 0.24, 0.16, [0, 0.08, 0], undefined, 22), cy(RED, 0.245, 0.245, 0.05, [0, 0.08, 0], undefined, 22), bx(0xf6dc8a, 0.2, 0.165, 0.1, [0.13, 0.081, 0.16], [0, 0.7, 0])] },
  { dept: 0, name: 'pickles, family size, wrong family', parts: [cy(0x7fae4a, 0.14, 0.14, 0.32, [0, 0.16, 0], undefined, 16), cy(0x4f7d2c, 0.03, 0.03, 0.24, [0.07, 0.16, 0.11], [0, 0, 0.12]), cy(0x4f7d2c, 0.03, 0.03, 0.24, [-0.06, 0.16, 0.115], [0, 0, -0.1]), cy(RED, 0.135, 0.135, 0.05, [0, 0.345, 0], undefined, 16), bx(WHITE, 0.16, 0.1, 0.01, [0, 0.18, 0.145])] },
  // Health and beauty
  { dept: 1, name: 'shampoo for very tall hair', parts: [cy(0x8b4fc0, 0.07, 0.08, 0.44, [0, 0.22, 0], undefined, 14), cy(WHITE, 0.035, 0.05, 0.08, [0, 0.48, 0]), bx(WHITE, 0.02, 0.02, 0.1, [0, 0.53, 0.04]), cy(0xf6d84a, 0.081, 0.083, 0.14, [0, 0.22, 0], undefined, 14)] },
  { dept: 1, name: 'one crutch, lightly leaned on', parts: [cy(0xc99a5c, 0.018, 0.018, 0.62, [0.05, 0.36, 0], [0, 0, 0.1]), cy(0xc99a5c, 0.018, 0.018, 0.62, [-0.05, 0.36, 0], [0, 0, -0.1]), bx(WHITE, 0.24, 0.05, 0.06, [0, 0.68, 0]), bx(DK, 0.13, 0.03, 0.04, [0, 0.42, 0]), cy(BLACK, 0.03, 0.035, 0.06, [0, 0.03, 0])] },
  { dept: 1, name: 'a loofah with a past', parts: [sp(0x3fb6a8, 0.15, [0, 0.14, 0], [1.1, 0.95, 1]), sp(0x6fd6ca, 0.09, [0.1, 0.2, 0.07]), sp(0x2f9488, 0.09, [-0.1, 0.12, 0.09]), sp(0x6fd6ca, 0.08, [-0.04, 0.24, -0.05]), to(WHITE, 0.07, 0.01, [0, 0.33, 0])] },
  // Housewares
  { dept: 2, name: 'a lamp that is afraid of the dark', parts: [cy(BLUE, 0.06, 0.1, 0.2, [0, 0.1, 0]), cy(BRASS, 0.012, 0.012, 0.12, [0, 0.24, 0]), cy(0xfff0c0, 0.09, 0.19, 0.2, [0, 0.4, 0], undefined, 18), cy(RED, 0.192, 0.192, 0.015, [0, 0.305, 0], undefined, 18)] },
  { dept: 2, name: 'a rooster cookie jar, empty', parts: [sp(WHITE, 0.15, [0, 0.15, 0], [1, 1, 1.15]), sp(WHITE, 0.08, [0, 0.33, 0.08]), bx(RED, 0.02, 0.08, 0.1, [0, 0.42, 0.07]), co(0xf2a93b, 0.025, 0.06, [0, 0.32, 0.18], [P / 2, 0, 0]), sp(RED, 0.025, [0, 0.27, 0.15]), bx(GREEN, 0.03, 0.2, 0.08, [0, 0.26, -0.18], [-0.5, 0, 0]), sp(BLACK, 0.011, [0.055, 0.35, 0.13]), sp(BLACK, 0.011, [-0.055, 0.35, 0.13])] },
  { dept: 2, name: 'a clock, right twice a day', parts: [bx(WOOD, 0.34, 0.06, 0.14, [0, 0.03, 0]), cy(WOOD, 0.16, 0.16, 0.12, [0, 0.2, 0], [P / 2, 0, 0], 22), cy(WHITE, 0.13, 0.13, 0.125, [0, 0.2, 0], [P / 2, 0, 0], 22), bx(BLACK, 0.012, 0.1, 0.01, [0, 0.24, 0.066]), bx(BLACK, 0.07, 0.012, 0.01, [0.03, 0.2, 0.066])] },
  // Hardware
  { dept: 3, name: 'a left-handed hammer', parts: [cy(0xf2a93b, 0.022, 0.026, 0.44, [0, 0.04, 0], [0, 0, P / 2]), bx(STEEL, 0.07, 0.07, 0.2, [0.22, 0.045, 0]), cy(STEEL, 0.045, 0.045, 0.05, [0.22, 0.045, 0.12], [P / 2, 0, 0]), bx(BLACK, 0.14, 0.05, 0.05, [-0.17, 0.04, 0])] },
  { dept: 3, name: 'paint, in the color Regret', parts: [cy(STEEL, 0.15, 0.15, 0.3, [0, 0.15, 0], undefined, 18), cy(0x7d6f92, 0.153, 0.153, 0.2, [0, 0.15, 0], undefined, 18), cy(0x7d6f92, 0.12, 0.12, 0.02, [0, 0.305, 0], undefined, 18), to(STEEL, 0.15, 0.008, [0, 0.3, 0], [0.25, 0, 0]), bx(0x7d6f92, 0.05, 0.14, 0.01, [0.05, 0.22, 0.152])] },
  { dept: 3, name: 'a bucket with one screw in it', parts: [cy(0xe07b1a, 0.17, 0.13, 0.28, [0, 0.14, 0], undefined, 18), cy(0x8a4a10, 0.15, 0.15, 0.01, [0, 0.278, 0], undefined, 18), to(STEEL, 0.17, 0.008, [0, 0.28, 0], [0.5, 0, 0]), cy(STEEL, 0.012, 0.012, 0.1, [0.02, 0.32, 0], [0, 0, 0.3]), cy(STEEL, 0.03, 0.03, 0.014, [0.005, 0.37, 0], [0, 0, 0.3])] },
  // Clothing
  { dept: 4, name: 'rubber boots, both left', parts: [-0.1, 0.1].flatMap((x): Part[] => [cy(0xf2c21c, 0.065, 0.06, 0.34, [x, 0.2, 0]), bx(0xf2c21c, 0.11, 0.1, 0.24, [x, 0.06, 0.07]), bx(BLACK, 0.12, 0.03, 0.26, [x, 0.015, 0.07])]) },
  { dept: 4, name: 'a straw hat that seats two', parts: [cy(0xe6c878, 0.32, 0.34, 0.025, [0, 0.02, 0], undefined, 24), cy(0xe6c878, 0.13, 0.17, 0.15, [0, 0.1, 0], undefined, 20), cy(RED, 0.166, 0.176, 0.045, [0, 0.055, 0], undefined, 20)] },
  { dept: 4, name: 'eleven wool socks', parts: [bx(0x8a3030, 0.3, 0.09, 0.2, [0, 0.045, 0]), bx(WHITE, 0.29, 0.07, 0.2, [0, 0.12, 0.005]), bx(BLUE, 0.3, 0.09, 0.19, [0.005, 0.2, 0]), bx(0xf2a93b, 0.06, 0.26, 0.215, [0, 0.13, 0]), bx(GREEN, 0.09, 0.05, 0.2, [0.16, 0.26, 0.03], [0, 0.5, 0.2])] },
  // Fabric
  { dept: 5, name: 'a giant button, no coat', parts: [cy(RED, 0.2, 0.2, 0.05, [0, 0.2, 0], [P / 2, 0, 0], 24), to(RED, 0.19, 0.03, [0, 0.2, 0.01]), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => cy(BLACK, 0.028, 0.028, 0.06, [a * 0.055, 0.2 + b * 0.055, 0], [P / 2, 0, 0], 10))] },
  { dept: 5, name: 'a ball of yarn, armed', parts: [sp(0xd8433b, 0.16, [0, 0.16, 0]), to(0xf07a70, 0.155, 0.012, [0, 0.16, 0], [0.5, 0.4, 0]), to(0xf07a70, 0.155, 0.012, [0, 0.16, 0], [-0.6, 0.9, 0]), to(0xf07a70, 0.155, 0.012, [0, 0.16, 0], [1.3, 0, 0]), cy(0xe8dcc0, 0.01, 0.01, 0.5, [0.03, 0.26, 0], [0, 0, 0.7]), cy(0xe8dcc0, 0.01, 0.01, 0.5, [-0.03, 0.26, 0], [0, 0, -0.7]), sp(BLACK, 0.02, [-0.13, 0.45, 0]), sp(BLACK, 0.02, [0.13, 0.45, 0])] },
  { dept: 5, name: 'two yards of flamingo', parts: [cy(PINK, 0.09, 0.09, 0.56, [0, 0.09, 0], [0, 0, P / 2], 16), cy(WHITE, 0.035, 0.035, 0.62, [0, 0.09, 0], [0, 0, P / 2], 10), bx(PINK, 0.5, 0.012, 0.18, [0, 0.01, 0.12]), ...[-0.16, 0, 0.16].map((x) => bx(0xffd0e2, 0.05, 0.014, 0.1, [x, 0.015, 0.14]))] },
  // Furniture
  { dept: 6, name: 'a throw pillow, already thrown', parts: [sp(0x2a9d8f, 0.22, [0, 0.12, 0], [1, 0.42, 1]), bx(0x2a9d8f, 0.36, 0.09, 0.36, [0, 0.12, 0]), sp(0xf2c21c, 0.04, [0, 0.21, 0], [1, 0.5, 1])] },
  { dept: 6, name: 'a footstool for one foot', parts: [bx(0x8a2f3c, 0.3, 0.1, 0.24, [0, 0.24, 0]), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => cy(WOOD, 0.02, 0.014, 0.2, [a * 0.12, 0.1, b * 0.09])), sp(BRASS, 0.02, [0, 0.29, 0])] },
  { dept: 6, name: 'a globe with no Ohio', parts: [cy(WOOD, 0.1, 0.12, 0.04, [0, 0.02, 0], undefined, 16), cy(BRASS, 0.012, 0.012, 0.1, [0, 0.08, 0]), sp(0x3f86c9, 0.15, [0, 0.27, 0]), sp(0x5da04a, 0.09, [0.06, 0.31, 0.08], [1, 1.1, 0.7]), sp(0x5da04a, 0.08, [-0.08, 0.22, 0.07], [1, 1.2, 0.8]), to(BRASS, 0.17, 0.008, [0, 0.27, 0])] },
  // Flooring and rugs
  { dept: 7, name: 'a welcome mat that says Maybe', parts: [bx(0x9a6b35, 0.56, 0.05, 0.36, [0, 0.19, 0], [1.15, 0, 0]), bx(DK, 0.46, 0.052, 0.03, [0, 0.29, 0.05], [1.15, 0, 0]), bx(DK, 0.46, 0.052, 0.03, [0, 0.09, -0.04], [1.15, 0, 0]), bx(DK, 0.28, 0.056, 0.07, [0, 0.19, 0.003], [1.15, 0, 0])] },
  { dept: 7, name: 'one tile, very confident', parts: [bx(WHITE, 0.32, 0.32, 0.03, [0, 0.17, 0], [-0.2, 0, 0]), bx(BLUE, 0.16, 0.16, 0.034, [0, 0.17, 0], [-0.2, 0, P / 4]), bx(BRASS, 0.05, 0.05, 0.038, [0, 0.17, 0], [-0.2, 0, P / 4])] },
  { dept: 7, name: 'a bath mat shaped like a fish', parts: [sp(0xf08a3c, 0.2, [0, 0.16, 0], [1.3, 0.75, 0.28]), bx(0xf08a3c, 0.14, 0.14, 0.05, [-0.29, 0.16, 0], [0, 0, P / 4]), sp(WHITE, 0.035, [0.15, 0.2, 0.045]), sp(BLACK, 0.017, [0.155, 0.2, 0.075]), bx(0xffc48a, 0.02, 0.2, 0.06, [0.06, 0.16, 0]), bx(0xffc48a, 0.02, 0.22, 0.06, [-0.04, 0.16, 0])] },
];

const geos = new Map<number, THREE.BufferGeometry>();
export function goodGeometry(i: number): THREE.BufferGeometry {
  let g = geos.get(i);
  if (!g) geos.set(i, (g = buildParts(GOODS[i].parts)));
  return g;
}

// ── Where a thing is put down ────────────────────────────────────────────────

/** Store frame. `near`: what the clue says of it once you are hot. */
export interface Place { x: number; y: number; z: number; rot: number; near: string }
export interface Layout { runs: readonly number[][]; fx: readonly (readonly [string, number, number, number, number])[] }

const pick = <T,>(a: readonly T[], r: () => number): T => a[Math.floor(r() * a.length)];

export function put(dept: number, L: Layout, r: () => number): Place {
  const side = r() < 0.5 ? -1 : 1, q = (r() - 0.5), of = (...k: string[]) => L.fx.filter((f) => f[4] === dept && k.includes(f[0]));
  if (dept <= 3) {
    const run = pick(L.runs.filter((n) => n[3] === dept), r), z = run[1] + 0.8 + r() * (run[2] - run[1] - 1.6), rot = side * P / 2;
    // (Up on the tall hardware runs a thing in the middle of the top shelf cannot be seen from the floor: it goes near the edge.)
    if (r() < 0.45) return { x: run[0] + (run[4] > 2 ? side * 0.32 : 0), y: run[4], z: clearOfSign(z, run), rot, near: run[4] > 2 ? 'on top of the shelves, on this side' : 'on top of the shelves' };
    // Right at the edge of the shelf, in front of the goods on it, about waist or chest high. (Hardware has hooks where the others have the upper shelf.)
    const waist = r() < 0.5;
    return { x: run[0] + side * 0.6, y: waist || dept === 3 ? 0.565 : 0.965, z, rot, near: 'on a shelf' };
  }
  if (dept === 5) { const run = pick(L.runs.filter((n) => n[3] === 5), r); return { x: run[0] + side * 0.35, y: run[4] + 0.22, z: run[1] + 0.6 + r() * (run[2] - run[1] - 1.2), rot: side * P / 2, near: 'on top of the bolts' }; }
  if (dept === 4) {
    // On the arms where they cross at the post. (A straight rack has two rails and nothing between them to stand on.)
    const f = pick(of('pk_rround'), r);
    return { x: f[1], y: 1.36, z: f[2], rot: r() * 6.28, near: 'on top of a round rack' };
  }
  if (dept === 6) {
    const f = pick(of('pk_sofa', 'pk_table', 'pk_dress', 'pk_matt', 'pk_sofa', 'pk_table'), r);
    switch (f[0]) {
      case 'pk_sofa': return { x: f[1] + q * 1.1, y: 0.46, z: f[2] + 0.1, rot: q, near: 'on a sofa' };
      case 'pk_table': return { x: f[1] + side * 0.4, y: 0.76, z: f[2] + q * 0.4, rot: side * P / 2, near: 'on a table' };
      case 'pk_dress': return { x: f[1] + q * 0.8, y: 0.88, z: f[2], rot: q, near: 'on a dresser' };
      default: return { x: f[1] + q * 0.6, y: 0.64, z: f[2] + 0.55, rot: q, near: 'on a mattress' };
    }
  }
  const f = pick(of('pk_rugbin'), r);
  return { x: f[1] + q * 1.6, y: 0.04, z: f[2] + 0.72, rot: q * 0.8, near: 'on the floor by the rolled rugs' };
}

// ── The floor ────────────────────────────────────────────────────────────────

const CELL = 0.5, W = Math.ceil(PD.SW / CELL), H = Math.ceil((PD.SD + 1) / CELL), FAR = 65535;
const NB: [number, number, number][] = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14]];

/** The sales floor in half-metre squares. Made when a list is taken, kept for the next. */
export class Floor {
  private readonly wall = new Uint8Array(W * H);
  private readonly queue = new Uint32Array(W * H);
  private readonly inQ = new Uint8Array(W * H);

  constructor(col: Colliders, floorY: number) {
    // Everything as tall as a knee and lower than a head, grown by a little under her shoulders' width.
    const cx = PD.XE - PD.SW / 2, cz = PD.ZF + PD.SD / 2, grow = 0.33;
    col.forBoxes(cx, cz, PD.SW / 2 + 2, (b) => {
      if (b.y1 < floorY + 0.4 || b.y0 > floorY + 1.7) return;
      const x0 = PD.XE - b.x1 - grow, x1 = PD.XE - b.x0 + grow, z0 = PD.ZF - b.z1 - grow, z1 = PD.ZF - b.z0 + grow;
      const i0 = Math.max(0, Math.ceil(x0 / CELL - 0.5)), i1 = Math.min(W - 1, Math.floor(x1 / CELL - 0.5));
      const j0 = Math.max(0, Math.ceil(-z1 / CELL - 0.5)), j1 = Math.min(H - 1, Math.floor(-z0 / CELL - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.wall[j * W + i] = 1;
    });
  }

  private at(x: number, z: number): number {
    return Math.min(H - 1, Math.max(0, Math.floor(-z / CELL))) * W + Math.min(W - 1, Math.max(0, Math.floor(x / CELL)));
  }

  /** Walking distance from every square to (x, z), in tenths of a square, written into `out` (one Uint16Array(Floor.SIZE) a thing).
   *  Returns the nearest open square to stand on, or null where nobody can get within reach. */
  static readonly SIZE = W * H;
  from(x: number, z: number, out: Uint16Array): [number, number] | null {
    out.fill(FAR);
    const { wall, queue: q, inQ } = this, n = q.length;
    let head = 0, tail = 0, held = 0, at = -1, near = 1e9;
    const add = (c: number, d: number): void => { if (d >= out[c]) return; out[c] = d; if (inQ[c]) return; inQ[c] = 1; q[tail] = c; tail = (tail + 1) % n; held++; };
    // Seeds: the open squares an arm's length round it (it lies on something, so its own square is not one).
    for (let r = 1; r <= 4 && !held; r++) {
      const reach = 0.8 + r * 0.3;
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
        const px = x + i * CELL, pz = z + j * CELL;
        if (px < 0 || px >= PD.SW || pz > 0 || pz <= -H * CELL) continue;
        const c = this.at(px, pz), dx = (c % W + 0.5) * CELL - x, dz = -(Math.floor(c / W) + 0.5) * CELL - z, d = Math.hypot(dx, dz);
        if (wall[c] || d > reach) continue;
        add(c, Math.round(d * 20));
        if (d < near) { near = d; at = c; }
      }
    }
    while (held) {
      const c = q[head]; head = (head + 1) % n; held--; inQ[c] = 0;
      const i = c % W, j = (c - i) / W, d = out[c];
      for (let k = 0; k < 8; k++) {
        const nb = NB[k], a = i + nb[0], b = j + nb[1];
        if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const e = b * W + a;
        if (wall[e] || (k > 3 && (wall[j * W + a] || wall[b * W + i]))) continue;
        add(e, d + nb[2]);
      }
    }
    return at < 0 ? null : [(at % W + 0.5) * CELL, -(Math.floor(at / W) + 0.5) * CELL];
  }

  /** Metres to walk from (x, z) to what `field` was made for; Infinity when there is no way. Pressed against a shelf counts from the square beside it. */
  walk(field: Uint16Array, x: number, z: number): number {
    let best = field[this.at(x, z)];
    if (best === FAR) for (let k = 0; k < 8; k++) best = Math.min(best, field[this.at(x + NB[k][0] * CELL, z + NB[k][1] * CELL)]);
    return best === FAR ? Infinity : best * CELL / 10;
  }

  /** The way on foot from (x, z) to what `field` was made for, as store-frame points (the tests walk it). */
  path(field: Uint16Array, x: number, z: number): [number, number][] {
    const out: [number, number][] = [];
    let c = this.at(x, z);
    if (field[c] === FAR) { let b = FAR; for (const [i, j] of NB) { const e = this.at(x + i * CELL, z + j * CELL); if (field[e] < b) { b = field[e]; c = e; } } if (b === FAR) return out; }
    for (let guard = 0; guard < 2000; guard++) {
      const i = c % W, j = (c - i) / W;
      out.push([(i + 0.5) * CELL, -(j + 0.5) * CELL]);
      let b = field[c], to = -1;
      for (let k = 0; k < 8; k++) {
        const a = i + NB[k][0], e = j + NB[k][1];
        if (a < 0 || e < 0 || a >= W || e >= H || (k > 3 && (this.wall[j * W + a] || this.wall[e * W + i]))) continue;
        if (field[e * W + a] < b) { b = field[e * W + a]; to = e * W + a; }
      }
      if (to < 0) break;
      c = to;
    }
    return out;
  }
}
