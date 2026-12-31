// Pardon's from out in the lot: what shows of the sales floor through the glass from 14 to 45 m, where the real stock is not drawn
// (pardonsStore.ts update). Made from the same layout, no download: each run of shelving a plain box with its shelf edges ruled on it,
// and on the ones by the glass the same cards the real floor wears from across the store, so that nothing jumps when it takes over.
// Two draws and under 2,500 triangles, and the signs and carts by the doors (pardonsStock.ts stockUp); past 45 m a picture stands in.

import * as THREE from 'three';

/** A run of shelving, as pardons_stock.json has it: x, z from, z to, department, height. */
type Run = readonly [number, number, number, number, number];
/** Seen through the glass at all (store frame), and near enough to it for goods. */
const SEEN_X = 45, GOODS_X = 24, GOODS_Z = -18.2;

/** Whether a card of goods is one to show: it faces the glass or an aisle there, on the runs nearest it. */
export const seenGoods = (x: number, z: number, rot: number): boolean => x < GOODS_X && z > GOODS_Z && Math.cos(rot) > -0.5;

/** The boxes of every run in sight, as one piece in the store frame. Colours are what the kit wears, under the same light. */
export function shells(runs: readonly Run[]): THREE.BufferGeometry {
  const p: number[] = [], n: number[] = [], c: number[] = [];
  const quad = (a: number[], b: number[], d: number[], e: number[], nx: number, ny: number, nz: number, col: readonly number[]): void => {
    p.push(...a, ...b, ...d, ...a, ...d, ...e); for (let i = 0; i < 6; i++) { n.push(nx, ny, nz); c.push(...col); }
  };
  const BACK = [0.2, 0.195, 0.18], EDGE = [0.6, 0.59, 0.55], KICK = [0.3, 0.035, 0.04], TOP = [0.5, 0.49, 0.46];
  for (const [x, z0, z1, dept, h] of runs) {
    if (x > SEEN_X || dept > 3) continue;
    const w = 0.55, W = 0.605, near = z1 > -12;
    const side = (s: number, d: number, y0: number, y1: number, col: readonly number[]): void => {
      const a = [x + s * d, y0, z0], b = [x + s * d, y0, z1], e = [x + s * d, y1, z1], f = [x + s * d, y1, z0];
      if (s > 0) quad(b, a, f, e, 1, 0, 0, col); else quad(a, b, e, f, -1, 0, 0, col);
    };
    const end = (z: number, d: number, y0: number, y1: number, col: readonly number[]): void => quad([x - d, y0, z], [x + d, y0, z], [x + d, y1, z], [x - d, y1, z], 0, 0, 1, col);
    side(-1, w, 0, h, BACK); side(1, w, 0, h, BACK); end(z1 - 0.06, w, 0, h, BACK);
    quad([x - w, h, z1 - 0.06], [x + w, h, z1 - 0.06], [x + w, h, z0], [x - w, h, z0], 0, 1, 0, TOP);
    if (!near) continue;
    for (const y of [0.09, 0.49, 0.89, 1.29]) { side(-1, W, y, y + 0.071, EDGE); side(1, W, y, y + 0.071, EDGE); end(z1, W, y, y + 0.071, EDGE); }
    side(-1, W, 0, 0.09, KICK); side(1, W, 0, 0.09, KICK); end(z1, W, 0, 0.09, KICK);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.computeBoundingSphere();
  return g;
}
