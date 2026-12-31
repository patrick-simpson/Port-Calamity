// Three brick buildings of the streets round the square, as Blender models (lb, ap and fs in tools/blender/downtown3.py; drawn by downtown3.ts).
//
//   The Library of Mild Interest, on Dutch Elm St at the corner of Applejack St: red brick and rough pale stone, slate roofs, a round tower with a small
//     copper bell on it, three arches over a flight of eight steps you can walk up.
//   The Benefit of the Doubt: five storeys of flats in dark brick on the west side of the slanting street, over an arched ground floor.
//   The fire station at the top junction: a square tower under a green pyramid, five doors for the engines, the way in for people beside them, and at
//     the far end the shop that was always to let.
//
// Here: where each stands, what is solid, and what becomes of the lots they took. Those lots stay in mainlandLots() with their numbers, and their old
// builders still run, drawing nothing (mainlandBuildings.ts): every name, die and door after them falls as it always did, and shops in saves are known
// by the order of the doors. Only the doors move. In step with downtown3.py: x left to right along the front, z out of it, from the front left corner.

import type { Colliders } from './collide';
import type { Door, Ori } from './mainlandBuildings';
import { CIVIC_ON } from './civicAssets';
import { obbSlices } from './obbSlices';
import type { Rect } from './plan';
import { STREETS_NEW } from './streets';

export const ELM_ON = STREETS_NEW && CIVIC_ON && (typeof location === 'undefined' || new URLSearchParams(location.search).get('osm') !== '0');
export type ElmName = 'lb' | 'ap' | 'fs';

const slant = (deg: number): [number, number] => [Math.sin(deg * Math.PI / 180), Math.cos(deg * Math.PI / 180)];
/** The front left corner, the way the front faces, the size on the ground, a plain colour, and the lot whose place it takes (a point near its middle). */
export const ELM: Record<ElmName, { x: number; z: number; n: [number, number]; w: number; d: number; hex: number; lot: [number, number] }> = {
  lb: { x: 1.4, z: -1935.3, n: [1, 0], w: 26, d: 13, hex: 0x8a4a3c, lot: [-0.6, -1941.1] },
  ap: { x: -54.14, z: -1873.21, n: slant(73.6), w: 35, d: 13, hex: 0x6b3a33, lot: [-65.27, -1888.36] },
  fs: { x: 112.813, z: -2112.637, n: [Math.sin(-2.14238898), Math.cos(-2.14238898)], w: 37.8, d: 21, hex: 0x7e483d, lot: [112.35, -2090.5] },
};
/** The sidewalks' height: the ground floors are level with them, the lots under them a kerb lower. */
export const ELM_Y = 5.16;

/** From a building's own frame to the town's. */
export function elmPoint(b: ElmName, x: number, z: number): [number, number] { const e = ELM[b], [nx, nz] = e.n; return [e.x + nz * x + nx * z, e.z - nx * x + nz * z]; }

/** Which of the three has taken a lot. */
export function elmLot(r: Rect): ElmName | null {
  if (!ELM_ON) return null;
  for (const b of ['lb', 'ap', 'fs'] as ElmName[]) if (Math.hypot((r.x0 + r.x1) / 2 - ELM[b].lot[0], (r.z0 + r.z1) / 2 - ELM[b].lot[1]) < 1) return b;
  return null;
}

/** Their ground, for whoever plants trees. */
export const ELM_GROUND: Ori[] = ELM_ON ? (['lb', 'ap', 'fs'] as ElmName[]).map((b) => {
  const e = ELM[b], [cx, cz] = elmPoint(b, e.w / 2, -e.d / 2);
  return { cx, cz, h: Math.atan2(e.n[0], e.n[1]), w: e.w, d: e.d };
}) : [];

/** Whether a tree here would stand before the door of the flats. */
export function elmDoorway(x: number, z: number): boolean {
  if (!ELM_ON) return false;
  const [cx, cz] = elmPoint('ap', 17.5, 0), [nx, nz] = ELM.ap.n, out = (x - cx) * nx + (z - cz) * nz, side = (x - cx) * nz - (z - cz) * nx;
  return out > 0 && out < 9 && Math.abs(side) < 5;
}

/** The doors of a lot the models took, moved to where the models have them. */
export function elmDoors(b: ElmName, doors: Door[]): void {
  const put = (d: Door, x: number, z: number, bare: boolean): void => {
    [d.x, d.z] = elmPoint(b, x, z); [d.nx, d.nz] = ELM[b].n;
    d.bare = bare;
  };
  if (b === 'lb') for (const d of doors) put(d, 21, 1.9, true);                  // the foot of the steps; the name is cut in the wall
  if (b === 'fs' && doors.length > 1) {
    const [shop, desk] = doors.slice(-2).reverse();
    for (const d of doors) d.bare = d !== shop;                                    // the shopfronts before those two are engine doors now
    put(desk, 26, 0.4, true);                                                      // under the green porch; the letters are on the wall
    put(shop, 31.3, 0, false);                                                     // the shop to let: its board on the dark band over the window
    [shop.sx, shop.sz] = elmPoint(b, 33.07, 0.14); shop.sy = ELM_Y + 3.15;
  }
}

/** The church the library's old lot-mate has moved to (mainlandBuildings.ts MOVED): where a visitor stands, and the front wall beside the tower, where its sign hangs. */
export const ELM_DOORS = new Map<string, { x: number; z: number; wx: number; wz: number }>(ELM_ON ? [['Runner-Up Baptist Church', { x: -53, z: -1969.3, wx: -47.2, wz: -1963.1 }]] : []);

/** What stops people and cars. */
export function elmSolids(col: Colliders): void {
  const Y = ELM_Y;
  /** A block from (x0, z0) to (x1, z1) in a building's own frame, heights over its floor. */
  const box = (b: ElmName, x0: number, x1: number, z0: number, z1: number, top: number, foot = -1, fine?: number): void => {
    obbSlices([...elmPoint(b, x0, z0), ...elmPoint(b, x1, z0), ...elmPoint(b, x1, z1), ...elmPoint(b, x0, z1)], (ax, az, bx, bz) => col.addBox(ax, az, bx, bz, Y + top, Y + foot), fine);
  };
  const post = (b: ElmName, x: number, z: number, r: number, h: number): void => { const [px, pz] = elmPoint(b, x, z); col.addProp(px, pz, r, Y + h, 'post', false); };

  // The library: the wing, the tall block, the tower in strips, the porch (open, with a roof over it), its piers, the steps and their walls.
  const F = 1.36, RISE = F / 8, TREAD = 0.32, zf = -0.36;
  box('lb', 0, 6.4, -13, -2.6, 6.6); box('lb', 6.4, 15.8, -11, 0, 9); box('lb', 7.7, 12.9, 0, 0.4, 9);
  for (let i = -8; i < 8; i++) { const a = i * 0.21, o = Math.max(-a, a + 0.21), h = Math.sqrt(Math.max(0, 1.7 * 1.7 - o * o)); if (h > 0.76) box('lb', 14.65 + a, 14.86 + a, -0.75, -0.75 + h, 12.4); }
  box('lb', 15.8, 26, -8.3, -3.1, 8.2); box('lb', 15.8, 26, -3.1, zf, F); box('lb', 15.8, 26, -3.1, -0.5, 8.2, 5.7);
  box('lb', 15.8, 16.25, -3.1, -0.5, 5.7);
  for (const [a, b] of [[15.8, 16.84], [19.16, 19.84], [22.16, 22.84], [25.16, 26]]) box('lb', a, b, -1.12, -0.44, 5.7);
  box('lb', 25.38, 26, -3.1, -2.74, 5.7); box('lb', 25.6, 25.9, -2.74, -0.9, F + 0.95);
  for (let i = 1; i < 8; i++) box('lb', 16.55, 25.5, zf + TREAD * (i - 1), zf + TREAD * i, F - RISE * i);
  for (const a of [16.13, 25.5]) { box('lb', a, a + 0.42, -0.5, zf + 0.92, F + 0.14); box('lb', a, a + 0.42, zf + 0.92, zf + 2.4, F * 0.52 + 0.12); }
  for (const x of [16.95, 19.5, 22.5, 25.1]) for (let z = zf; z < 2.1; z += 0.5) box('lb', x - 0.04, x + 0.04, z - 0.04, z + 0.04, F + 0.92 - Math.max(0, z - zf) * 0.55);
  box('lb', 15.9, 26.1, 1.88, 3.3, 0.01);

  // The flats: the block, the ends that stand out, the white doorway and its step.
  box('ap', 0, 35, -13, 0, 17.6); box('ap', 0, 7.1, 0, 0.35, 17.6); box('ap', 27.9, 35, 0, 0.35, 17.6); box('ap', 15.5, 19.5, -11.3, -7.3, 19.6);
  for (const k of [-1, 1]) box('ap', 17.5 + k * 1.31 - 0.31, 17.5 + k * 1.31 + 0.31, 0, 0.46, 5.2);
  box('ap', 16.2, 18.8, 0, 0.95, 0.16); box('ap', 15.55, 19.45, 0, 0.9, 5.2, 4.95);

  // The fire station: tower, engine hall with its piers, the way in under its porch, the shop, and the concrete in front.
  box('fs', 0, 5, -4.6, 0.4, 14.6); box('fs', 5, 23.6, -21, -0.38, 8.65); box('fs', 5, 23.6, -0.38, 0.04, 9.4, 4.1); box('fs', 23.6, 28.35, -21, -2.4, 8.2); box('fs', 28.35, 37.8, -21, 0, 9.4);
  let x = 5;
  for (let i = 0; i < 5; i++) { const c = 6.86 + 3.72 * i; box('fs', x, c - 1.43, -0.38, 0.04, 4.2); x = c + 1.43; }
  box('fs', x, 23.6, -0.38, 0.04, 4.2);
  box('fs', 23.35, 28.3, -2.4, 0.75, 4.4, 2.95); box('fs', 0, 37.8, -0.4, 2.1, 0.01); box('fs', 23.6, 28.35, -2.6, 0, 0.01);
  // (Turned walls are cut into strips a metre wide that stop short of their slant: narrow ones behind the doors, so nobody stands in them.)
  box('fs', 5, 23.6, -1.3, -0.38, 4.2, -1, 0.3); box('fs', 23.6, 28.35, -3.3, -2.4, 8.2, -1, 0.3); box('fs', 28.35, 37.8, -0.9, 0, 9.4, -1, 0.3);
  for (const px of [23.85, 27.95]) post('fs', px, 0.53, 0.16, 3);
  for (let i = 0; i < 6; i++) { const c = i === 0 ? 5.3 : i === 5 ? 23.3 : 6.86 + 3.72 * (i - 1) + 1.86; for (const q of i === 0 ? [0.12] : i === 5 ? [-0.12] : [-0.25, 0.25]) post('fs', c + q, 0.5, 0.1, 1.02); }
}

/** Plain blocks for when the file does not come: name, left, right, back, front, height. */
export const ELM_PLAIN: [ElmName, number, number, number, number, number][] = [
  ['lb', 0, 6.4, -13, -2.6, 6.6], ['lb', 6.4, 15.8, -11, 0, 9], ['lb', 15.8, 26, -8.3, -3.1, 8.2], ['ap', 0, 35, -13, 0, 17.6],
  ['fs', 0, 5, -4.6, 0.4, 14.6], ['fs', 5, 23.6, -21, 0, 8.65], ['fs', 23.6, 28.35, -21, -2.4, 8.2], ['fs', 28.35, 37.8, -21, 0, 9.4],
];
