// Lays the big parking lot (townLot.ts) into the streets' own batches: asphalt, kerbed islands of grass, paver and concrete
// walks, painted stalls. No meshes and no draw calls of its own, and wet, snowy and worn like the streets round it.

import * as THREE from 'three';
import type { Batch } from './batch';
import { MARKS, TILE_M } from './textures';
import type { CityMaterials } from './materials';
import { CURB_H, type StreetSurface } from './streetGround';
import type { StreetBatches } from './streetMeshes';
import { GRANITE, PAVER_M } from './mainStreetDress';
import { townLot, type Pt } from './townLot';

type V3 = [number, number, number];

/** An upward triangle whose texture lies by position, as the streets' does. */
function up(b: Batch, p: V3, q: V3, r: V3, tile: number, hex = 0xffffff): void {
  if ((q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]) < 0) { const t = q; q = r; r = t; }
  b.tri(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2], hex);
  b.uv.splice(b.uv.length - 6, 6, p[0] / tile, p[2] / tile, q[0] / tile, q[2] / tile, r[0] / tile, r[2] / tile);
}

export function layTownLot(S: StreetSurface, B: StreetBatches, mats: CityMaterials): void {
  if (!S.edges.some((e) => S.lane(e))) return;
  const L = townLot(), simple = mats.quality.lean === true, y = (x: number, z: number): number => S.flat(x, z);
  const at = (p: Pt, dy: number): V3 => [p[0], y(p[0], p[1]) + dy, p[1]];
  const four = (b: Batch, q: readonly Pt[], dy: number | readonly number[], tile: number, hex?: number): void => {
    const v = q.map((p, i) => at(p, typeof dy === 'number' ? dy : dy[i]));
    up(b, v[0], v[1], v[2], tile, hex); up(b, v[0], v[2], v[3], tile, hex);
  };
  for (const q of L.tar) four(B.asphalt, q, 0.02, TILE_M.asphalt);
  // The ways in: over the walk on a slab of asphalt with a lip to the road and one to the lot.
  for (const [x0, z0, x1, z1] of L.ways) {
    const t = CURB_H + 0.02;
    const band = (a: number, b: number, ha: number, hb: number): void => four(B.asphalt, [[a, z0], [a, z1], [b, z1], [b, z0]], [ha, ha, hb, hb], TILE_M.asphalt);
    band(x0 - 0.8, x0, 0.024, t); band(x0, x1 - 0.35, t, t); band(x1 - 0.35, x1 + 0.45, t, 0.026);
  }

  for (const isle of L.isles) {
    const p = isle.p, n = p.length, dy = isle.kind === 'grass' ? CURB_H : CURB_H + 0.02;
    const b = isle.kind === 'grass' ? B.grass : isle.kind === 'pavers' ? B.pavers : B.sidewalk, tile = isle.kind === 'grass' ? TILE_M.grass : isle.kind === 'pavers' ? PAVER_M : TILE_M.sidewalk;
    const shape = p.map((q) => new THREE.Vector2(q[0], q[1]));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(shape, [])) up(b, at(p[i], dy), at(p[j], dy), at(p[k], dy), tile);
    // Its kerb: granite, stone by stone, the face toward the asphalt and a hand's width of top.
    const turn = THREE.ShapeUtils.area(shape) > 0 ? 1 : -1;
    const inward = (i: number): Pt => { const a = p[i], c = p[(i + 1) % n], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(-(c[1] - a[1]) / l) * turn, ((c[0] - a[0]) / l) * turn]; };
    const inner = (i: number, own: number): Pt => {
      // The kerb's inner corner: along both sides' own insides, or straight in where the next side has no kerb.
      const o = i === own ? (own + n - 1) % n : i % n, u = inward(own), v = isle.open?.has(o) ? u : inward(o), q = p[i % n];
      let x = u[0] + v[0], z = u[1] + v[1]; const l = Math.hypot(x, z) || 1; x /= l; z /= l;
      const m = GRANITE / Math.max(0.5, x * u[0] + z * u[1]);
      return [q[0] + x * m, q[1] + z * m];
    };
    for (let i = 0; i < n; i++) {
      if (isle.open?.has(i)) continue;
      const a = p[i], c = p[(i + 1) % n], len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 0.03) continue;
      const ia = inner(i, i), ic = inner(i + 1, i), [ox, oz] = inward(i), k = simple ? 1 : Math.max(1, Math.round(len / 2.1));
      for (let q = 0; q < k; q++) {
        const f = q / k, g = (q + 1) / k, mix = (s: Pt, t: Pt, w: number): Pt => [s[0] + (t[0] - s[0]) * w, s[1] + (t[1] - s[1]) * w];
        const a0 = mix(a, c, f), a1 = mix(a, c, g), b0 = mix(ia, ic, f), b1 = mix(ia, ic, g);
        const r = Math.abs(Math.sin(a0[0] * 12.99 + a0[1] * 78.23) * 43758.5) % 1, hex = r < 0.4 ? 0xb9b5ad : r < 0.75 ? 0xaaa69f : 0xc6c1b7;
        const lo0 = at(a0, -0.05), lo1 = at(a1, -0.05), h0 = at(a0, dy + 0.012), h1 = at(a1, dy + 0.012);
        const nx = -(lo1[2] - lo0[2]), nz = lo1[0] - lo0[0];
        // quad() shades by its winding: the face looks away from the island.
        if (nx * -ox + nz * -oz > 0) B.curb.quad(...lo1, ...lo0, ...h0, ...h1, hex, 0, 0, 1, 1, 0.8);
        else B.curb.quad(...lo0, ...lo1, ...h1, ...h0, hex, 0, 0, 1, 1, 0.8);
        const t0 = at(b0, dy + 0.012), t1 = at(b1, dy + 0.012);
        up(B.curb, h0, h1, t1, 1, hex); up(B.curb, h0, t1, t0, 1, hex);
      }
    }
  }

  // Paint: a line each side of every stall.
  const solid = mats.tex.marks.rect('solid'), W = 0.07;
  for (const [a, b] of L.lines) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (-(b[1] - a[1]) / l) * W, nz = ((b[0] - a[0]) / l) * W;
    const q = [at([a[0] + nx, a[1] + nz], 0.035), at([a[0] - nx, a[1] - nz], 0.035), at([b[0] - nx, b[1] - nz], 0.035), at([b[0] + nx, b[1] + nz], 0.035)];
    // (The strip of paint in the sheet runs along u. Up is up: turned over if the ends came the other way about.)
    const u0 = (a[0] * 0.37 + a[1] * 0.11) % 1, u1 = u0 + l / MARKS.tileM, hex = 0xe9e6dc;
    if ((q[3][2] - q[0][2]) * (q[1][0] - q[0][0]) - (q[3][0] - q[0][0]) * (q[1][2] - q[0][2]) >= 0) B.marks.quad(...q[0], ...q[3], ...q[2], ...q[1], hex, u0, solid.v0, u1, solid.v1);
    else B.marks.quad(...q[1], ...q[2], ...q[3], ...q[0], hex, u0, solid.v0, u1, solid.v1);
  }
}
