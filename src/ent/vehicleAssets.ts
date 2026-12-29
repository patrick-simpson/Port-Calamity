// The cars as files. tools/blender/cars.py writes public/models/<kind>.glb; this
// reads one and turns it into the few merged geometries the vehicle code draws.
//
// What a file holds: nodes with no transforms, LOD0 .. LOD2 and WHEEL0 ..
// WHEEL2 (two levels in the older files), each a mesh with one primitive per
// material. Materials are told apart by NAME: paint, trim, chrome, glass, lens,
// interior, tire, rim and the lamp sections in LAMP below. Every primitive has
// position, normal and COLOR_0 (linear albedo times baked ambient occlusion;
// paint and glass carry occlusion only; alpha is how opaque a pane is). Empties
// named HEAD* / TAIL* mark where the glow sprites go.
//
// Textures: a kind listed in TEX_KINDS has UVs on its two near levels and two
// pictures beside its file, <kind>_n.webp (tangent-space normals) and
// <kind>_o.webp (ambient occlusion, which those levels then do NOT carry in
// their vertex colours). Tires of every kind share cars_wheel_n/_o.webp, which
// repeats round the wheel. The far level has neither, and phones draw only it.
// So the far levels of every kind are also gathered in ONE small file, cars_far.glb
// (tools/blender/cars.py pack_far: the same bytes, nodes named <kind>_LOD2 and so on):
// it is all a phone fetches (0.7 MB against 17.7), and what the other presets show,
// in place of the code-built block cars, until a kind's own file has arrived.
// (The far wheel is not in it: one wheel made in vehicleModels.ts farWheelGeometry
// serves every kind there, in one draw.)
// Every kind's pictures are copied into ONE pair of sheets, a cell each (half a
// cell for two of them: carsheet.json), and the kind's UVs are moved into its
// cell here: with a texture of its own each kind needed materials of its own,
// and thirty parked cars then spent more time changing material than drawing
// (measured: 0.9 ms a frame at high).
// The frame is already the
// game's: +Z forward, Y up, y = 0 the road, origin midway between the axles,
// +X the car's left. A wheel has its hub at the origin, axle along X, outer
// face toward +X, and is modelled at its real size.
//
// What comes out, per level of detail, is at most four geometries, so a kind
// costs four draw calls however many materials the modeller used:
//   paint   the body shell; the per-instance colour multiplies the occlusion
//   detail  everything else opaque (trim, chrome, lamps, interior), told apart
//           in the shader by a per-vertex `aPbr` = roughness, metalness, lamp
//           section (0 none, then LAMP below; an indicator is 5 on the car's
//           left and 6 on its right)
//   glass   the windows, with the `aSky` height the glass sheen wants
//   wheel   tire and rim, in `aPbr` form too, scaled to radius 1 and width 1
//           so the wheel matrices the game already builds fit it unchanged
//
// Which kinds have a file is known, not probed: a 404 is written to the browser
// console whatever the code does with the response, and the dev server answers a
// missing file with index.html and a 200. The first fourteen are a list. The real
// cars that came after them (LATE_KINDS) are looked up in the table of the folder
// that vite.config.ts writes into the code, so their files only have to be put in
// public/models: until then such a car is drawn as its base kind (vehicle.ts,
// borrow()). Their far levels have a file of their own, cars_far2.glb, so that the
// first download of a phone does not grow; it and their own files are fetched only
// once the game is being played (late() below). A file that is missing or broken
// is skipped quietly and the kind keeps what it had.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assets, inModels } from '../core/assets';
import { inSlices, type Slices } from '../core/slices';
import { KTX_ON, ktxUrl, loadKtx } from '../core/ktx';
import { isRealKind, KINDS, SPECS, type VehicleKind } from './vehicleSpecs';
import LAYOUT from './carsheet.json';

/** Kinds with a file in public/models, wanted from the start. Keep in step with that folder. */
export const GLB_KINDS: readonly VehicleKind[] = [
  'sedan', 'hatch', 'coupe', 'muscle', 'sports', 'pickup', 'van', 'taxi', 'tow', 'bus', 'cruiser', 'bolt', 'cmax', 'engine',
];

/** The real cars that came later, those of them whose file is in public/models: nothing to list by hand. Fetched only once the game is played (late). */
export const LATE_KINDS: readonly VehicleKind[] = KINDS.filter((k) => isRealKind(k) && inModels(k + '.glb'));

/** Kinds with <kind>_n.webp and <kind>_o.webp beside the model. */
export const TEX_KINDS: readonly VehicleKind[] = [...GLB_KINDS, ...LATE_KINDS.filter((k) => inModels(k + '_n.webp') && inModels(k + '_o.webp'))];
/** cars_wheel_n.webp and cars_wheel_o.webp are in the folder. */
const WHEEL_TEX: boolean = true;

/** Every kind's far level in one file. Keep in step with the folder: cars.py rewrites it after every export. */
export const FAR_FILE = 'models/cars_far.glb';
/** The far levels of the LATE_KINDS, in the same form (tools/blender/farpack.py writes both). */
export const FAR2_FILE = 'models/cars_far2.glb';
/** The kinds parked where the game opens (Game.placeStart): their own files are fetched first and the title card waits for them. */
export const OPENING_KINDS: readonly VehicleKind[] = ['tow', 'coupe', 'bolt'];

/** The order the kinds' own files are wanted in: the three at the start, then the commonest in traffic. */
export function kindsByNeed(): VehicleKind[] {
  const rest = GLB_KINDS.filter((k) => !OPENING_KINDS.includes(k)).sort((a, b) => SPECS[b].common - SPECS[a].common);
  return [...OPENING_KINDS.filter((k) => GLB_KINDS.includes(k)), ...rest];
}

/** Whether the baked maps are fetched at all: not on phones, and not for a video card too small for the shared sheet. */
export function wantsCarMaps(low: boolean, maxTextureSize: number): boolean {
  return !low && maxTextureSize >= SHEET_TEXELS && new URLSearchParams(location.search).get('cartex') !== '0';
}

/**
 * The same sheets made offline (tools/assets/carsheet.mjs, run by cars.py): the build compresses them to KTX2, which the
 * card keeps compressed (about half the video memory of the raw sheets below, and no pixel copying at run time). Used
 * only where a .ktx2 exists; otherwise every kind's own pair of pictures is gathered at run time as before.
 */
const SHEET_N = 'models/cars_sheet_n.webp', SHEET_O = 'models/cars_sheet_o.webp';
const hasReadySheets = (): boolean => KTX_ON && ktxUrl(SHEET_N) !== SHEET_N && ktxUrl(SHEET_O) !== SHEET_O;

/** What loadVehicleAssets will ask for, in its order, for the download queue: the far file, the opening view's files, the rest. */
export function carFiles(far: CarLoad['far'], textures: boolean): { far: string[]; opening: string[]; later: string[] } {
  const out = { far: far === 'none' ? [] : [FAR_FILE], opening: [] as string[], later: [] as string[] };
  if (far === 'only') return out;
  if (textures && WHEEL_TEX) out.opening.push('models/cars_wheel_n.webp', 'models/cars_wheel_o.webp');
  const ready = textures && hasReadySheets();
  if (ready) out.opening.push(SHEET_N, SHEET_O);
  kindsByNeed().forEach((k, i) => {
    const to = i < OPENING_KINDS.length ? out.opening : out.later;
    to.push(`models/${k}.glb`);
    if (textures && !ready && TEX_KINDS.includes(k)) to.push(`models/${k}_n.webp`, `models/${k}_o.webp`);
  });
  return out;
}

/** The sheet all kinds' maps are gathered on: a square of CELL texels for each kind, or half of one (carsheet.json). */
const COLS = LAYOUT.cols, ROWS = LAYOUT.rows, CELL = LAYOUT.cell;
/** Column and row, and which half if the kind has only half the square (0 left, 1 right). */
const PLACES: Partial<Record<VehicleKind, number[]>> = LAYOUT.at;
/** The longer side of that sheet in texels: a video card that cannot hold a texture this size must not be sent it. */
export const SHEET_TEXELS = Math.max(COLS, ROWS) * CELL;

/** Baked maps for one unwrap: normals as two channels (z is rebuilt in the shader), occlusion as one. */
export interface CarMaps { normal: THREE.Texture; ao: THREE.Texture }

export interface VehicleLod {
  paint: THREE.BufferGeometry;
  detail: THREE.BufferGeometry | null;
  glass: THREE.BufferGeometry | null;
  /** Unit wheel (radius 1, width 1, outer face +X), or null: the far level, whose wheel all kinds share. */
  wheel: THREE.BufferGeometry | null;
}

export interface VehicleAsset {
  kind: VehicleKind;
  /** Nearest first: one, two or three levels, as many as the file has. */
  lods: VehicleLod[];
  /** The file lights its brake lamps as their own section; without it the tail lenses do both jobs. */
  sections: boolean;
  /** Lamp centers, from nodes named HEAD* / TAIL* if the file has them, else from the lens meshes. May be empty. */
  head: THREE.Vector3[];
  tail: THREE.Vector3[];
  /** The baked maps of the near levels, where the kind has them and the preset wants them. */
  maps: CarMaps | null;
  /** The shared tire maps, likewise. */
  wheelMaps: CarMaps | null;
  /** From nodes named SEAT / BEACON, if present. */
  seat: THREE.Vector3 | null;
  beacon: THREE.Vector3 | null;
  /** Things found wrong with the file and corrected here, for the modeller. */
  notes: string[];
}

/** Roughness, metalness, lamp class for the materials the file's own numbers do not cover. */
const LAMP: Record<string, number> = { lamp_head: 1, lamp_tail: 2, lamp_brake: 3, lamp_rev: 4, lamp_ind: 5, lamp_drl: 7 };

const _v = new THREE.Vector3();
/** Vertices poured, or read, between two yields (core/slices.ts): about half a millisecond's worth. */
const PIECE = 1500;

/** Kinds whose sides are a few big flat panels, too few points for a dent to show, with the first level that is so; and how far from the middle (m) their skin is. */
const BIG_PANELS: Partial<Record<VehicleKind, number>> = { engine: 0, bus: 2 };
const SKIN = 1.1, ACROSS = 0.36;
/**
 * What of the trim lies hidden behind the paint of a side (backs()): the size of a cell of the map of the skin, m; how far behind
 * the skin a face half hidden still matters; how long the pieces are that such a face is cut into (a fuel door, 21 cm from corner to corner, and the plate behind it stay whole and bend alike); and how far behind other trim (not paint) one must lie to count.
 */
const CELL_M = 0.02, REACH = 0.3, BIT = 0.22, WELL_IN = 0.01;
/**
 * The lamp class such a face carries, which is no lamp: a dent pushes it in deeper than the skin, and leaves out what would still come through that
 * (carDamage.ts). In it is how far out the skin is there, m: HIDDEN - HIDDEN_M times that, never as low as -0.5.
 */
const HIDDEN = -0.12, HIDDEN_M = 0.25;
/** The same for what lies behind the trim of the nose: the dark plate a grille and its chrome stand on (grille()). */
const BACKING = -0.6;
/**
 * The class of the trim that does not stand on the paint: the linings of the wheel arches, the cabin, on a far level also what lies behind the paint.
 * No lamp either, and never let through a dent (carDamage.ts STICK). What does stand on it has paint right beneath it, no farther in than ON;
 * or it closes an opening in the side (a bus door), no deeper in than SUNK under the paint round it, which is found in cells of RIM of the map's. The faces of one strip lie no farther apart than BESIDE (the back of the muscle car's rail, a tube, is 5 cm behind its face).
 */
const UNDER = -0.05, ON = 0.15, SUNK = 0.08, RIM = 8, BESIDE = 0.055;
/** Chrome no farther behind the paint than this, m, is not hidden by it. */
const FLUSH = 0.005;

/**
 * One face (its corners at a, b and c of `q`) drawn from the side into the map of how far out the skin is (Bin.backs), one map
 * for the left side and one for the right, if it looks out that way. Returns about how much work it was.
 */
function stamp(skin: Float32Array[], nz: number, ny: number, z0: number, y0: number, q: number[], a: number, b: number, c: number): number {
  const s = q[a] + q[b] + q[c] > 0 ? 1 : -1;
  const az = (q[a + 2] - z0) / CELL_M, ay = (q[a + 1] - y0) / CELL_M, bz = (q[b + 2] - z0) / CELL_M - az, by = (q[b + 1] - y0) / CELL_M - ay, cz = (q[c + 2] - z0) / CELL_M - az, cy = (q[c + 1] - y0) / CELL_M - ay;
  const area = bz * cy - cz * by;
  if (area * s >= -1e-6) return 20;
  const map = skin[s > 0 ? 0 : 1], v1 = Math.min(ny - 1, ay + Math.max(0, by, cy)), u0 = Math.max(0, Math.ceil(az + Math.min(0, bz, cz))), u1 = Math.min(nz - 1, Math.floor(az + Math.max(0, bz, cz)));
  // How far out it is, and the weights of its second and third corner, all change evenly along a row.
  const x0 = q[a] * s, x1 = q[b] * s - x0, x2 = q[c] * s - x0, e1 = cy / area, e2 = -by / area, e0 = -e1 - e2, dx = e1 * x1 + e2 * x2;
  let work = 60;
  for (let v = Math.max(0, Math.ceil(ay + Math.min(0, by, cy))); v <= v1; v++) {
    const w1 = -cz * (v - ay) / area - az * e1, w2 = bz * (v - ay) / area - az * e2, w0 = 1 - w1 - w2;
    let from = u0, to = u1;
    if (e1 > 1e-9) from = Math.max(from, Math.ceil(-w1 / e1)); else if (e1 < -1e-9) to = Math.min(to, Math.floor(-w1 / e1)); else if (w1 < 0) continue;
    if (e2 > 1e-9) from = Math.max(from, Math.ceil(-w2 / e2)); else if (e2 < -1e-9) to = Math.min(to, Math.floor(-w2 / e2)); else if (w2 < 0) continue;
    if (e0 > 1e-9) from = Math.max(from, Math.ceil(-w0 / e0)); else if (e0 < -1e-9) to = Math.min(to, Math.floor(-w0 / e0)); else if (w0 < 0) continue;
    for (let u = from, x = x0 + (w1 + e1 * from) * x1 + (w2 + e2 * from) * x2, k = v * nz + from; u <= to; u++, k++, x += dx) if (x > map[k]) map[k] = x;
    work += 8 + Math.max(0, to - from);
  }
  return work;
}

/** Several primitives poured into one geometry. */
class Bin {
  pos: number[] = []; nor: number[] = []; col: number[] = []; pbr: number[] = []; idx: number[] = []; uv: number[] = [];
  /** Every primitive poured in so far had texture coordinates. */
  hasUv = true;
  /** Colours carry alpha (the glass: how opaque each pane is). */
  constructor(readonly alpha = false) {}

  *add(g: THREE.BufferGeometry, m: THREE.Matrix4, rough: number, metal: number, lamp: number): Slices<void> {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color'), u = g.getAttribute('uv');
    if (!p) return;
    if (!u) this.hasUv = false;
    const base = this.pos.length / 3;
    // Not shared scratch: other code runs at each yield. (_v is, but is never carried over one.)
    m = m.clone();
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      if (i % PIECE === PIECE - 1) yield;
      _v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(_v.x, _v.y, _v.z);
      if (u) this.uv.push(u.getX(i), u.getY(i)); else this.uv.push(0, 0);
      const px = _v.x;
      if (n) _v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); else _v.set(0, 1, 0);
      this.nor.push(_v.x, _v.y, _v.z);
      // getX undoes the 16-bit normalisation the exporter packs colours in.
      if (c) this.col.push(c.getX(i), c.getY(i), c.getZ(i)); else this.col.push(1, 1, 1);
      if (this.alpha) this.col.push(c && c.itemSize > 3 ? c.getW(i) : 1);
      // An indicator lens belongs to the side of the car it is on.
      this.pbr.push(rough, metal, lamp === 5 && px < 0 ? 6 : lamp);
    }
    const ix = g.getIndex(), count = ix ? ix.count : p.count, flip = m.determinant() < 0;
    for (let i = 0; i + 2 < count; i += 3) {
      if (i % (PIECE * 6) === PIECE * 6 - 3) yield;
      const a = base + (ix ? ix.getX(i) : i), b = base + (ix ? ix.getX(i + 1) : i + 1), d = base + (ix ? ix.getX(i + 2) : i + 2);
      if (flip) this.idx.push(a, d, b); else this.idx.push(a, b, d);
    }
  }

  /**
   * Big flat sides in smaller pieces: a panel four corners big has nothing in its middle for a dent to push in (dents.ts).
   * On the skin (|x| over `skin`) every edge longer than ACROSS along the car is cut, at the same upright planes whatever the
   * layer, so the layers of a side bend alike. Two faces that share an edge cut it at the same place, so no gap opens, and
   * an undented car looks the same as before. Tall panels are cut at level planes too, `up` apart; with `plates` the dark ones a
   * centimeter behind the shutters are marked (lamp class -1, which is no lamp), for the dents to push them in farther.
   */
  *slice(up: number, skin = SKIN, plates = false): Slices<void> {
    const p = this.pos, lists: [number[], number][] = [[p, 3], [this.nor, 3], [this.col, this.alpha ? 4 : 3], [this.pbr, 3], [this.uv, 2]];
    // The tall panels: the corners of each, and what is cut from it, under how high and how long it is and whether it is such a plate.
    const tall = new Map<number, number[]>(), same = new Map<string, number[]>();
    for (let i = 0; i < this.idx.length && !this.alpha; i += 3) {
      if (i % (PIECE * 6) === PIECE * 6 - 3) yield;
      const f = this.idx.slice(i, i + 3), y = f.map((k) => p[k * 3 + 1]), z = f.map((k) => p[k * 3 + 2]);
      if (Math.max(...y) - Math.min(...y) < 1.2 || Math.max(...z) - Math.min(...z) < 0.6 || f.some((k) => Math.abs(p[k * 3]) < skin)) continue;
      // (Both halves of a panel share the one.)
      let box = [Math.min(...y), Math.max(...y), Math.min(...z), Math.max(...z), this.pbr[f[0] * 3] > 0 && this.col[f[0] * 3] < 0.1 ? 1 : 0];
      const key = box.join() + Math.sign(p[f[0] * 3]);
      box = same.get(key) ?? (same.set(key, box), box);
      for (const k of f) tall.set(k, box);
    }
    for (let pass = 0, more = true; more && pass < 12; pass++) {
      const made = new Map<number, number>(), out: number[] = [], ix = this.idx;
      const cut = (a: number, b: number): number => {
        const xa = p[a * 3], xb = p[b * 3], box = tall.get(a);
        if (Math.min(Math.abs(xa), Math.abs(xb)) < skin || xa * xb < 0) return -1;
        let ax = 2, step = ACROSS;
        if (Math.abs(p[a * 3 + 2] - p[b * 3 + 2]) <= step + 1e-3) {
          if (!box || box !== tall.get(b) || Math.abs(p[a * 3 + 1] - p[b * 3 + 1]) <= up + 1e-3) return -1;
          ax = 1; step = up;
        }
        const key = Math.min(a, b) * 1e6 + Math.max(a, b);
        let m = made.get(key);
        if (m === undefined) {
          const [lo, hi] = p[a * 3 + ax] < p[b * 3 + ax] ? [a, b] : [b, a], l = p[lo * 3 + ax], h = p[hi * 3 + ax];
          const at = Math.round((l + h) / 2 / step) * step, t = (at - l) / (h - l);
          made.set(key, m = p.length / 3);
          for (const [q, n] of lists) for (let k = 0; k < n; k++) q.push(q[lo * n + k] + (q[hi * n + k] - q[lo * n + k]) * t);
          if (box && box === tall.get(b)) tall.set(m, box);
        }
        return m;
      };
      for (let i = 0; i < ix.length; i += 3) {
        if (i % PIECE === PIECE - 3) yield;
        let a = ix[i], b = ix[i + 1], c = ix[i + 2], ab = cut(a, b), bc = cut(b, c), ca = cut(c, a);
        // Turned until the cut edges come first.
        for (let k = 0; k < 2 && (ab < 0 || (ca >= 0 && bc < 0)); k++) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
        if (ab < 0) out.push(a, b, c);
        else if (bc < 0) out.push(a, ab, c, ab, b, c);
        else if (ca < 0) out.push(ab, b, bc, a, ab, bc, a, bc, c);
        else out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      }
      this.idx = out;
      more = made.size > 0;
    }
    for (const [k, box] of tall) if (plates && box[4]) this.pbr[k * 3 + 2] = -1;
  }

  /**
   * The taxi's far level, the one phones draw: the black band behind its white checks is one flat piece from door to door, two
   * faces a side. Cut into twenty columns, as long as a check each, it bends with them.
   */
  band(): void {
    const p = this.pos, lists: [number[], number][] = [[p, 3], [this.nor, 3], [this.col, this.alpha ? 4 : 3], [this.pbr, 3], [this.uv, 2]], out: number[] = [], sides: Set<number>[] = [new Set(), new Set()];
    for (let i = 0; i < this.idx.length; i += 3) {
      const f = this.idx.slice(i, i + 3), y = f.map((k) => p[k * 3 + 1]), z = f.map((k) => p[k * 3 + 2]);
      const on = f.every((k) => Math.abs(p[k * 3]) >= 0.9) && Math.min(...y) >= 0.55 && Math.max(...y) <= 0.85;
      if (!on || Math.max(...z) - Math.min(...z) < 1.2) out.push(...f);
      else for (const k of f) sides[p[k * 3] > 0 ? 0 : 1].add(k);
    }
    if (sides.some((s) => s.size !== 4)) return;
    for (const s of sides) {
      // Its corners, back to front, the lower of two first.
      const [a, b, c, d] = [...s].sort((q, r) => Math.sign(p[q * 3 + 2] - p[r * 3 + 2]) * (Math.abs(p[q * 3 + 2] - p[r * 3 + 2]) > 0.1 ? 1 : 0) || p[q * 3 + 1] - p[r * 3 + 1]);
      const from = p.length / 3;
      for (let i = 0; i <= 20; i++) for (const [u, v] of [[a, c], [b, d]]) for (const [q, n] of lists) for (let k = 0; k < n; k++) q.push(q[u * n + k] + (q[v * n + k] - q[u * n + k]) * i / 20);
      for (let i = from; i < from + 40; i += 2) if (p[a * 3] > 0) out.push(i, i + 1, i + 3, i, i + 3, i + 2); else out.push(i, i + 3, i + 1, i, i + 2, i + 3);
    }
    this.idx = out;
  }

  /**
   * Marks the faces that lie behind the skin of a side: the lining, the plate behind the fuel door, the ends of the dark
   * trim that run on under the panels. They are few and big, so a dent that bends the paint leaves them standing, and they
   * came through it as black holes. The skin is drawn from the side into a map of how far out it is, and every face of
   * the side is held against it. One that is partly hidden is cut up first, with its neighbors at the shared edges; what of
   * it is in plain sight stays as it was, though marked too if it does not stand on the paint (UNDER). Where faces of two sorts meet, their corners are doubled.
   * Long pieces of trim that do stand on it are cut across, to bend with it (`strips`; not where slice() has cut everything already). `far`: a far level, where nothing is cut and a hidden face is only told from one in sight (UNDER).
   */
  *backs(paint: Bin, far = false, strips = true): Slices<void> {
    const P = paint.pos;
    let z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) { y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
    const nz = Math.ceil((z1 - z0) / CELL_M) + 2, ny = Math.ceil((y1 - y0) / CELL_M) + 2, skin = [new Float32Array(nz * ny), new Float32Array(nz * ny)];
    // First the paint, with what of the trim is as good as painted, white and no metal (the police car's doors); then, in a copy, all the
    // other trim over it: a seat well in behind a steel panel is hidden as well, though that is no reason to cut it up.
    let every = skin, rims = skin;
    const nr = Math.ceil(nz / RIM);
    for (let layer = 0; layer < (far ? 1 : 3); layer++) {
      const q = layer ? this.pos : P, ix = layer ? this.idx : paint.idx;
      if (layer === 2) every = skin.map((m) => m.slice());
      for (let i = 0, work = 0; i < ix.length; i += 3) {
        const a = ix[i] * 3;
        if (layer && (Math.abs(this.pbr[a + 2]) > 0.5 || (this.col[a] > 0.6 && this.pbr[a + 1] < 0.3) !== (layer === 1))) continue;
        if ((work += stamp(every, nz, ny, z0, y0, q, a, ix[i + 1] * 3, ix[i + 2] * 3)) > 60000) { work = 0; yield; }
      }
      // How far out the paint comes in each larger cell or one beside it.
      if (!layer) rims = skin.map((m) => {
        const r = new Float32Array(nr * Math.ceil(ny / RIM));
        for (let v = 0; v < ny; v++) for (let u = 0; u < nz; u++) { const k = Math.floor(v / RIM) * nr + Math.floor(u / RIM); if (m[v * nz + u] > r[k]) r[k] = m[v * nz + u]; }
        return r.map((x, k) => { for (let v = -nr; v <= nr; v += nr) for (let u = -1; u < 2; u++) x = Math.max(x, r[k + v + u] ?? 0); return x; });
      });
    }
    yield;
    const p = this.pos, n = this.nor, lists: [number[], number][] = [[p, 3], [n, 3], [this.col, this.alpha ? 4 : 3], [this.pbr, 3], [this.uv, 2]];
    const long = (a: number, b: number): number => { const x = p[a * 3] - p[b * 3], y = p[a * 3 + 1] - p[b * 3 + 1], z = p[a * 3 + 2] - p[b * 3 + 2]; return Math.sqrt(x * x + y * y + z * z); };
    // How much of a face is hidden, 0 to 1, and how close behind the skin it comes, and how far at most.
    let close = 0, on = 0, deep = 0, most = 0;
    const hidden = (i: number, j: number, k: number, size: number, maps = skin): number => {
      const a = i * 3, b = j * 3, c = k * 3, m = Math.min(24, Math.max(2, Math.ceil(size / 0.03)));
      // (Its slope along the car and up it, to weigh it against the skin at the very middle of the map's cell: half a cell off, the slanted
      // top of a door is 5 mm behind itself.)
      const by = p[b + 1] - p[a + 1], bz = p[b + 2] - p[a + 2], cy = p[c + 1] - p[a + 1], cz = p[c + 2] - p[a + 2], bx = p[b] - p[a], cx = p[c] - p[a], area = by * cz - bz * cy, flat = Math.abs(area) < 0.3 * Math.hypot(area, bz * cx - bx * cz, bx * cy - by * cx) || !area;
      const sy = flat ? 0 : (bx * cz - bz * cx) / area, sz = flat ? 0 : (by * cx - bx * cy) / area;
      let under = 0, all = 0;
      close = Infinity; on = deep = most = 0;
      for (let u = 0; u < m; u++) {
        for (let v = 0; u + v < m; v++) {
          const A = (u + 1 / 3) / m, B = (v + 1 / 3) / m, C = 1 - A - B;
          const v1 = (A * p[a + 1] + B * p[b + 1] + C * p[c + 1] - y0) / CELL_M, u1 = (A * p[a + 2] + B * p[b + 2] + C * p[c + 2] - z0) / CELL_M, iy = Math.round(v1), iz = Math.round(u1);
          all++;
          if (iy < 0 || iz < 0 || iy >= ny || iz >= nz) continue;
          const x = A * p[a] + B * p[b] + C * p[c] + ((iy - v1) * sy + (iz - u1) * sz) * CELL_M, d = x > 0 ? maps[0][iy * nz + iz] - x : maps[1][iy * nz + iz] + x;
          if (d > 0.0005) { under++; close = Math.min(close, d); most = Math.max(most, d); } else if (d > -ON) on++;
          deep = Math.max(deep, rims[x > 0 ? 0 : 1][Math.floor(iy / RIM) * nr + Math.floor(iz / RIM)] - Math.abs(x));
        }
      }
      on /= all;
      return under / all;
    };
    // Corners at the same place, whatever their normals, have the same number: a shared edge is cut on both its sides.
    const seat: number[] = [], seats = new Map<number, number>();
    const sit = function* (from: number): Slices<void> {
      for (let i = from; i < p.length / 3; i++) {
        if (i % PIECE === PIECE - 1) yield;
        const key = (Math.round(p[i * 3] * 2000) * 65536 + Math.round(p[i * 3 + 1] * 2000)) * 65536 + Math.round(p[i * 3 + 2] * 2000);
        let k = seats.get(key);
        if (k === undefined) seats.set(key, k = seats.size);
        seat[i] = k;
      }
    };
    const edge = (a: number, b: number): number => { const s = seat[a], t = seat[b]; return s < t ? s * 1e6 + t : t * 1e6 + s; };
    // Of each face: 0 not looked at yet, 1 in sight, 2 hidden.
    let what = new Uint8Array(this.idx.length / 3);
    yield* sit(0);
    // Halves every one of these edges, on all the faces it belongs to; the pieces are what the face was.
    const split = function* (this: Bin, cuts: Set<number>): Slices<void> {
      const ix = this.idx;
      // (Most corners are on no such edge, which is quicker asked.)
      const on = new Uint8Array(seats.size);
      for (const e of cuts) { on[Math.floor(e / 1e6)] = 1; on[e % 1e6] = 1; }
      const made = new Map<number, number>(), out: number[] = [], is: number[] = [], first = p.length / 3;
      const cut = (a: number, b: number): number => {
        if (a >= first || b >= first || !on[seat[a]] || !on[seat[b]] || !cuts.has(edge(a, b))) return -1;
        const key = Math.min(a, b) * 1e6 + Math.max(a, b);
        let m = made.get(key);
        if (m === undefined) {
          made.set(key, m = p.length / 3);
          for (const [q, k] of lists) for (let e = 0; e < k; e++) q.push((q[a * k + e] + q[b * k + e]) / 2);
        }
        return m;
      };
      for (let i = 0; i < ix.length; i += 3) {
        if (i % PIECE === PIECE - 3) yield;
        let a = ix[i], b = ix[i + 1], c = ix[i + 2], ab = cut(a, b), bc = cut(b, c), ca = cut(c, a);
        // Turned until the cut edges come first.
        for (let k = 0; k < 2 && (ab < 0 || (ca >= 0 && bc < 0)); k++) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
        const from = out.length;
        if (ab < 0) out.push(a, b, c);
        else if (bc < 0) out.push(a, ab, c, ab, b, c);
        else if (ca < 0) out.push(ab, b, bc, a, ab, bc, a, bc, c);
        else out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
        for (let k = from; k < out.length; k += 3) is.push(what[i / 3]);
      }
      this.idx = out; what = Uint8Array.from(is);
      yield* sit(first);
    }.bind(this);
    for (let pass = 0; pass < 7; pass++) {
      yield;
      const cuts = new Set<number>(), ix = this.idx;
      for (let i = 0; i < ix.length; i += 3) {
        if (i % PIECE === PIECE - 3) yield;
        if (what[i / 3]) continue;
        const a = ix[i], b = ix[i + 1], c = ix[i + 2], x = p[a * 3] + p[b * 3] + p[c * 3], nx = n[a * 3] + n[b * 3] + n[c * 3];
        // (Facing in, or nowhere near a side, or a lamp.)
        if ((nx * x < 0 && Math.abs(nx) >= 1) || Math.max(Math.abs(p[a * 3]), Math.abs(p[b * 3]), Math.abs(p[c * 3])) < 0.3 || Math.abs(this.pbr[a * 3 + 2]) > 0.5) { what[i / 3] = 1; continue; }
        const ab = long(a, b), bc = long(b, c), ca = long(c, a), size = Math.max(ab, bc, ca), h = hidden(a, b, c, size);
        // (One that lies flat or stands across the car is seen from the side only once a dent has gone past its edge: no cutting up.)
        if (Math.abs(nx) < 1) { what[i / 3] = h > 0.05 ? 2 : 1; continue; }
        // (The chrome lip of a window, slanted, lies in the very top of the door and is seen: the tow truck's broke up into dashes in a dent.)
        if (!far && most < FLUSH && this.pbr[a * 3 + 1] > 0.5 && Math.abs(nx) < 2.76) { what[i / 3] = 1; continue; }
        if (far || pass === 6 || size <= BIT || h < 0.05 || h > 0.95 || close > REACH) { what[i / 3] = h >= 0.5 || (!far && hidden(a, b, c, size, every) >= 0.5 && close > WELL_IN) ? 2 : 1; continue; }
        const from = Math.max(BIT, size * 0.6);
        if (ab > from) cuts.add(edge(a, b));
        if (bc > from) cuts.add(edge(b, c));
        if (ca > from) cuts.add(edge(c, a));
      }
      if (!cuts.size) break;
      yield* split(cuts);
    }
    yield;
    // 3: in sight, but not standing on the paint.
    let ix = this.idx;
    for (let i = 0; i < ix.length; i += 3) {
      if (i % PIECE === PIECE - 3) yield;
      const a = ix[i], b = ix[i + 1], c = ix[i + 2];
      if (what[i / 3] === 2 || Math.abs(this.pbr[a * 3 + 2]) > 0.5) continue;
      const out = (n[a * 3] + n[b * 3] + n[c * 3]) * Math.sign(p[a * 3] + p[b * 3] + p[c * 3]);
      if (out < 1 || hidden(a, b, c, Math.max(long(a, b), long(b, c), long(c, a))) > 0.02 || (on < 0.5 && deep > SUNK)) what[i / 3] = 3;
    }
    // What stands on the paint and is long and all one piece (a strip along the doors, a rail along the sill) stayed straight where the paint went in.
    // So is what makes up its edges and its back, seen or hidden (4 and 6): what runs along it, within BESIDE of it.
    const isLong = (a: number, b: number): boolean => Math.abs(p[a * 3 + 2] - p[b * 3 + 2]) > ACROSS;
    let more = !far && strips;
    if (more) {
      const runs = new Map<string, number[]>(), near = (a: number, b: number, r: number[]): boolean => { const c = p[a * 3 + 2] < p[b * 3 + 2] ? a * 3 : b * 3, d = a * 3 + b * 3 - c; return Math.abs(p[c] - r[0]) < BESIDE && Math.abs(p[c + 1] - r[1]) < BESIDE && Math.abs(p[c + 2] - r[2]) < BESIDE && Math.abs(p[d] - r[3]) < BESIDE && Math.abs(p[d + 1] - r[4]) < BESIDE && Math.abs(p[d + 2] - r[5]) < BESIDE; };
      for (let i = 0; i < ix.length; i += 3) for (let e = 0; e < 3 && what[i / 3] < 2 && Math.abs(this.pbr[ix[i] * 3 + 2]) <= 0.5; e++) {
        const a = ix[i + e], b = ix[i + (e + 1) % 3], c = p[a * 3 + 2] < p[b * 3 + 2] ? a * 3 : b * 3, d = a * 3 + b * 3 - c;
        if (isLong(a, b)) { const r = [p[c], p[c + 1], p[c + 2], p[d], p[d + 1], p[d + 2]]; runs.set(r.map((x) => Math.round(x * 100)).join(), r); }
      }
      yield;
      const all = [...runs.values()];
      for (let i = 0; i < ix.length; i += 3) {
        if (i % PIECE === PIECE - 3) yield;
        for (let e = 0; e < 3 && (what[i / 3] === 2 || what[i / 3] === 3) && Math.abs(this.pbr[ix[i] * 3 + 2]) <= 0.5; e++) { const a = ix[i + e], b = ix[i + (e + 1) % 3]; if (isLong(a, b) && all.some((r) => near(a, b, r))) what[i / 3] = what[i / 3] === 2 ? 6 : 4; }
      }
    }
    while (more) {
      yield;
      const cuts = new Set<number>();
      for (let i = 0; i < ix.length; i += 3) {
        if (what[i / 3] === 2 || what[i / 3] === 3 || Math.abs(this.pbr[ix[i] * 3 + 2]) > 0.5) continue;
        for (let e = 0; e < 3; e++) { const a = ix[i + e], b = ix[i + (e + 1) % 3]; if (isLong(a, b)) cuts.add(edge(a, b)); }
      }
      more = cuts.size > 0;
      if (more) { yield* split(cuts); ix = this.idx; }
    }
    yield;
    what = what.map((w) => w === 6 ? 2 : Math.min(w, 3));
    // How far out the paint of the side is at a corner; where there is none (a window, below the sill), or only the inside of a wheel arch,
    // as between what there is above and below.
    const side = (a: number): number => {
      const s = p[a] > 0 ? 0 : 1, u = Math.max(0, Math.min(nz - 1, Math.round((p[a + 2] - z0) / CELL_M))), v = Math.max(0, Math.min(ny - 1, Math.round((p[a + 1] - y0) / CELL_M)));
      let out = 0, lo = v, hi = v;
      for (let k = u; k < nz * ny; k += nz) out = Math.max(out, skin[s][k]);
      const at = (v: number): number => { const x = skin[s][v * nz + u]; return x > 0.75 * out ? x : 0; };
      while (lo >= 0 && !at(lo)) lo--;
      while (hi < ny && !at(hi)) hi++;
      const l = lo < 0 ? 0 : at(lo), h = hi >= ny ? 0 : at(hi);
      return !l || !h || hi === lo ? Math.max(l, h) || Math.abs(p[a]) : l + (h - l) * (v - lo) / (hi - lo);
    };
    // (What stands on the paint keeps the corners it shares with the rest; so then does what is in sight of those it shares with what is hidden.)
    const kept = new Uint8Array(p.length / 3).fill(9), twin = new Map<number, number>();
    for (let i = 0; i < ix.length; i++) { const w = what[(i / 3) | 0], r = w === 2 ? 2 : w === 3 ? 1 : 0; if (r < kept[ix[i]]) kept[ix[i]] = r; }
    for (let i = 0; i < ix.length; i++) {
      const w = what[(i / 3) | 0];
      if (w < 2) continue;
      let v = ix[i];
      if (kept[v] < (w === 2 ? 2 : 1)) {
        const key = v * 4 + w;
        let t = twin.get(key);
        if (t === undefined) {
          twin.set(key, t = p.length / 3);
          for (const [q, k] of lists) for (let e = 0; e < k; e++) q.push(q[v * k + e]);
        }
        ix[i] = v = t;
      }
      this.pbr[v * 3 + 2] = w === 3 || far ? UNDER : HIDDEN - HIDDEN_M * Math.min(1.5, side(v * 3));
    }
  }

  /**
   * Marks the big dark faces of the nose that lie a little behind finer trim, seen from ahead: a dent bends the many small faces of a
   * chrome bar and leaves the plate behind it as good as straight, so the plate came through. The shader pushes those in deeper (BACKING).
   */
  *grille(): Slices<void> {
    const p = this.pos, ix = this.idx, W = 128, H = 100, near = new Float32Array(W * H).fill(-Infinity), front: number[] = [];
    let nose = -Infinity;
    for (let i = 2; i < p.length; i += 3) if (p[i] > nose) nose = p[i];
    for (let i = 0; i < ix.length; i += 3) if (Math.min(p[ix[i] * 3 + 2], p[ix[i + 1] * 3 + 2], p[ix[i + 2] * 3 + 2]) > nose - 0.6 && this.nor[ix[i] * 3 + 2] + this.nor[ix[i + 1] * 3 + 2] + this.nor[ix[i + 2] * 3 + 2] > 1.5) front.push(i);
    yield;
    const walk = (i: number, see: (k: number, z: number) => void): void => {
      const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, m = Math.min(40, Math.max(2, Math.ceil(Math.max(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1]), Math.hypot(p[b] - p[c], p[b + 1] - p[c + 1]), Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1])) / 0.012)));
      for (let u = 0; u < m; u++) for (let v = 0; u + v < m; v++) {
        const A = (u + 1 / 3) / m, B = (v + 1 / 3) / m, C = 1 - A - B, x = Math.floor((A * p[a] + B * p[b] + C * p[c]) * 50) + W / 2, y = Math.floor((A * p[a + 1] + B * p[b + 1] + C * p[c + 1]) * 50);
        if (x >= 0 && x < W && y >= 0 && y < H) see(y * W + x, A * p[a + 2] + B * p[b + 2] + C * p[c + 2]);
      }
    };
    for (let j = 0; j < front.length; j++) { if (j % 300 === 299) yield; walk(front[j], (k, z) => { if (z > near[k]) near[k] = z; }); }
    for (let j = 0; j < front.length; j++) {
      if (j % 300 === 299) yield;
      const i = front[j], a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
      if (Math.max(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1]), Math.hypot(p[b] - p[c], p[b + 1] - p[c + 1])) < 0.1 || (Math.abs(this.pbr[a + 2]) > 0.5 && this.pbr[a + 2] !== BACKING) || this.pbr[a + 1] > 0.5 || this.col[a] > 0.1) continue;
      let under = 0, all = 0;
      walk(i, (k, z) => { all++; if (near[k] > z + 0.006 && near[k] < z + 0.15) under++; });
      if (under > 0.2 * all) for (let e = 0; e < 3; e++) this.pbr[ix[i + e] * 3 + 2] = BACKING;
    }
  }

  *build(pbr: boolean, sky: boolean): Slices<THREE.BufferGeometry | null> {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    yield;
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    yield;
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, this.alpha ? 4 : 3));
    if (pbr) g.setAttribute('aPbr', new THREE.Float32BufferAttribute(this.pbr, 3));
    yield;
    if (this.hasUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (sky) {
      // How far up the glass each vertex is: the top of a windshield shows sky, the bottom the dash.
      let lo = Infinity, hi = -Infinity;
      for (let i = 1; i < this.pos.length; i += 3) { lo = Math.min(lo, this.pos[i]); hi = Math.max(hi, this.pos[i]); }
      const a = new Float32Array(this.pos.length / 3);
      for (let i = 0; i < a.length; i++) a[i] = hi > lo ? (this.pos[i * 3 + 1] - lo) / (hi - lo) : 0.5;
      g.setAttribute('aSky', new THREE.BufferAttribute(a, 1));
    }
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    yield;
    g.computeBoundingSphere();
    yield;
    return g;
  }
}

interface Part { mesh: THREE.Mesh; name: string; rough: number; metal: number; box: THREE.Box3 }

/** The meshes under one named node, with their material names and world-space bounds. */
function parts(root: THREE.Object3D): Part[] {
  const out: Part[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    mesh.geometry.computeBoundingBox();
    out.push({
      mesh, name: (mat.name || 'trim').toLowerCase(), rough: mat.roughness ?? 0.6, metal: mat.metalness ?? 0,
      box: mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld),
    });
  });
  return out;
}

/** Left and right lamp centers from the lens meshes: the middle of each half. (The glow shader pulls its sprites toward the eye, so they need not sit proud of the lens.) */
function lampPoints(ps: Part[], name: string, fix: THREE.Matrix4): THREE.Vector3[] {
  const L = new THREE.Box3(), R = new THREE.Box3(), m = new THREE.Matrix4();
  for (const p of ps) {
    if (p.name !== name) continue;
    const pos = p.mesh.geometry.getAttribute('position');
    m.multiplyMatrices(fix, p.mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) { _v.fromBufferAttribute(pos, i).applyMatrix4(m); (_v.x >= 0 ? L : R).expandByPoint(_v); }
  }
  const out: THREE.Vector3[] = [];
  for (const b of [L, R]) {
    if (b.isEmpty()) continue;
    out.push(b.getCenter(new THREE.Vector3()));
  }
  return out;
}

function* buildLod(body: THREE.Object3D, wheel: THREE.Object3D | null, fix: THREE.Matrix4, big: boolean, kind: VehicleKind): Slices<VehicleLod | null> {
  const paint = new Bin(), detail = new Bin(), glass = new Bin(true), m = new THREE.Matrix4();
  for (const p of parts(body)) {
    m.multiplyMatrices(fix, p.mesh.matrixWorld);
    if (p.name === 'paint') yield* paint.add(p.mesh.geometry, m, 0, 0, 0);
    else if (p.name === 'glass' || p.name === 'lens') yield* glass.add(p.mesh.geometry, m, 0, 0, 0);
    else yield* detail.add(p.mesh.geometry, m, p.rough, p.metal, LAMP[p.name] ?? 0);
  }
  if (big) {
    // (No plates on a far level: there it is the bus's own door that is tall and dark.)
    for (const b of [paint, detail, glass]) yield* b.slice(wheel ? 0.2 : 0.4, SKIN, !!wheel);
  }
  // (The pickup's bed has painted boxes over its wheels, a yard long and four corners each: a dent in the fender beside one went past it.)
  if (kind === 'pickup') yield* paint.slice(9, 0.55);
  // (On the far level the foot of the bed's sides, 74 cm up, showed over the wheel, out past the lining of the arch: 9 cm farther in.)
  if (!wheel && kind === 'pickup') for (let i = 0, p = paint.pos; i < p.length; i += 3) if (Math.abs(p[i + 1] - 0.74) < 0.01 && Math.abs(Math.abs(p[i]) - 0.837) < 0.005) p[i] *= 0.89;
  // (The painted edges of the rail under their doors are one piece from wheel to wheel: they stayed behind, a thin line in the air.)
  if (wheel && (kind === 'coupe' || kind === 'muscle')) yield* paint.slice(9, 0.8);
  // (A dent took the white checks in and left the band behind them straight, over them.)
  if (!wheel && kind === 'taxi') detail.band();
  yield* detail.backs(paint, !wheel, !big);
  if (wheel) yield* detail.grille();
  const pg = yield* paint.build(false, false);
  if (!pg) return null;
  let wg: THREE.BufferGeometry | null = null;
  if (wheel) {
    const wp = parts(wheel), box = new THREE.Box3(), rim = new THREE.Box3(), bin = new Bin();
    for (const p of wp) { box.union(p.box); if (p.name === 'rim') rim.union(p.box); }
    if (!box.isEmpty()) {
      const w = box.max.x - box.min.x, r = Math.max(box.max.y, -box.min.y, box.max.z, -box.min.z);
      // Outer face toward +X is the contract; a rim that sits on the -X side is turned round.
      const turned = !rim.isEmpty() && rim.min.x + rim.max.x < -1e-4;
      const s = new THREE.Matrix4().makeScale(1 / w, 1 / r, 1 / r);
      if (turned) s.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
      for (const p of wp) { m.multiplyMatrices(s, p.mesh.matrixWorld); yield* bin.add(p.mesh.geometry, m, p.rough, p.metal, 0); }
      wg = yield* bin.build(true, false);
    }
  }
  return { paint: pg, detail: yield* detail.build(true, false), glass: yield* glass.build(false, true), wheel: wg };
}

/** Every named node under a root, by its name in capitals. */
function namesIn(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const named = new Map<string, THREE.Object3D>();
  root.traverse((o) => { if (o.name) named.set(o.name.toUpperCase(), o); });
  return named;
}

/** `named`: the kind's nodes. A kind's own file starts at LOD0; the far file holds one level, under the number it had there. */
function* buildAsset(kind: VehicleKind, scene: THREE.Object3D, named = namesIn(scene)): Slices<VehicleAsset | null> {
  scene.updateMatrixWorld(true);
  let first = 0;
  while (first < 2 && !named.has('LOD' + first)) first++;
  const lod0 = named.get('LOD' + first);
  if (!lod0) return null;
  const notes: string[] = [];
  const p0 = parts(lod0);

  // The frame is checked, not trusted: long axis along Z, head lamps ahead of tail lamps.
  const fix = new THREE.Matrix4(), all = new THREE.Box3(), hb = new THREE.Box3(), tb = new THREE.Box3();
  for (const p of p0) { all.union(p.box); if (p.name === 'lamp_head') hb.union(p.box); if (p.name === 'lamp_tail') tb.union(p.box); }
  if (all.max.x - all.min.x > (all.max.z - all.min.z) * 1.15) {
    fix.makeRotationY(Math.PI / 2);
    notes.push('long axis is X, expected Z; turned 90 degrees at load');
    hb.applyMatrix4(fix); tb.applyMatrix4(fix);
  }
  if (!hb.isEmpty() && !tb.isEmpty() && hb.min.z + hb.max.z < tb.min.z + tb.max.z) {
    fix.premultiply(new THREE.Matrix4().makeRotationY(Math.PI));
    notes.push('faces -Z, expected +Z; turned round at load');
  }
  if (Math.abs(all.min.y) > 0.6) notes.push(`lowest point is y = ${all.min.y.toFixed(2)}, expected the road at 0`);

  const lods: VehicleLod[] = [];
  for (let i = first; i < 3; i++) {
    const body = named.get('LOD' + i);
    if (!body) break;
    // (The far level's wheel is every kind's: vehicleModels.ts farWheelGeometry. One in the file is not looked at.)
    const l = yield* buildLod(body, i === 2 ? null : named.get('WHEEL' + i) ?? named.get('WHEEL' + (i - 1)) ?? named.get('WHEEL0') ?? null, fix, i >= (BIG_PANELS[kind] ?? 9), kind);
    if (!l) { if (i === first) return null; break; }
    lods.push(l);
  }
  if (!lods.length) return null;

  const at = (prefix: string): THREE.Vector3[] => {
    const out: THREE.Vector3[] = [];
    for (const [name, o] of named) {
      if (name.startsWith(prefix) && !(o as THREE.Mesh).isMesh && !o.children.length) out.push(o.getWorldPosition(new THREE.Vector3()).applyMatrix4(fix));
    }
    // Left first, as the procedural models have it.
    return out.sort((a, b) => b.x - a.x);
  };
  let head = at('HEAD'), tail = at('TAIL');
  if (!head.length) head = lampPoints(p0, 'lamp_head', fix);
  if (!tail.length) tail = lampPoints(p0, 'lamp_tail', fix);
  return { kind, lods, maps: null, wheelMaps: null, sections: p0.some((p) => p.name === 'lamp_brake'), head, tail, seat: at('SEAT')[0] ?? null, beacon: at('BEACON')[0] ?? null, notes };
}

interface Pix { w: number; h: number; d: Uint8Array<ArrayBuffer> }

/**
 * One baked map's texels, `channels` bytes each (1: occlusion, 2: the x and y of a normal), unpacked through a canvas:
 * a twelve-car fleet of full RGBA maps is four times the video memory for nothing. Never throws; null if the file is
 * missing or is not a picture.
 */
async function pixels(url: string, channels: 1 | 2): Promise<Pix | null> {
  try {
    const blob = await assets.blob(url);
    // The dev server answers a missing file with the index page.
    if (!blob || !blob.type.startsWith('image')) return null;
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    // Read the size BEFORE closing: a closed bitmap reports 0 by 0, and a 0 by 0 texture samples as opaque black.
    const w = bmp.width, h = bmp.height;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true })!;
    cx.drawImage(bmp, 0, 0);
    const d = cx.getImageData(0, 0, w, h).data;
    bmp.close();
    if (!w || !h || d.length !== w * h * 4) return null;
    const out = new Uint8Array(w * h * channels);
    for (let i = 0, j = 0; i < d.length; i += 4) { out[j++] = d[i]; if (channels === 2) out[j++] = d[i + 1]; }
    return { w, h, d: out };
  } catch {
    return null;
  }
}

/**
 * A picture at half its width, for a kind that has half a square of the sheet. A normal's x then has to grow: the shader
 * measures x along the picture, and across a squeezed one its step along u is half as long as its step along v, so x would
 * count for half. (2x, y, z) made one long again is the very same direction there. (tools/assets/carsheet.mjs does as much.)
 */
function squeeze(p: Pix, channels: 1 | 2): Pix {
  const w = p.w / 2, d = new Uint8Array(w * p.h * channels), s = p.d;
  for (let i = 0, a = 0; i < w * p.h; i++, a += 2 * channels) {
    if (channels === 1) { d[i] = (s[a] + s[a + 1] + 1) >> 1; continue; }
    const x = ((s[a] + s[a + 2]) / 2 - 128) / 127, y = ((s[a + 1] + s[a + 3]) / 2 - 128) / 127;
    const k = 127 / (Math.hypot(2 * x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))) || 1);
    d[i * 2] = Math.round(128 + 2 * x * k); d[i * 2 + 1] = Math.round(128 + y * k);
  }
  return { w, h: p.h, d };
}

function texture(d: Uint8Array<ArrayBuffer>, w: number, h: number, channels: 1 | 2, repeat: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(d, w, h, channels === 1 ? THREE.RedFormat : THREE.RGFormat);
  // Row 0 of the picture is v = 0 in a glTF's coordinates, which is how a DataTexture already reads.
  t.unpackAlignment = 1;
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  if (repeat) t.wrapS = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** The tires' maps: a pair of textures of their own, repeating round the wheel. */
async function wheelTextures(): Promise<CarMaps | null> {
  const [n, o] = await Promise.all([pixels('models/cars_wheel_n.webp', 2), pixels('models/cars_wheel_o.webp', 1)]);
  return n && o ? { normal: texture(n.d, n.w, n.h, 2, true), ao: texture(o.d, o.w, o.h, 1, true) } : null;
}

/**
 * Hands one cell's texels to the video card: `texels` (a square of `size`, in the sheet's own format) go into `sheet`
 * with their corner at texel (x, y). `blank` is the byte an empty texel of that sheet holds, for a sender that has to
 * fill the sheet's fresh storage itself. The loader has no renderer of its own, so whoever draws the cars supplies this.
 */
export type SendCell = (sheet: THREE.DataTexture, texels: Uint8Array<ArrayBuffer>, size: number, x: number, y: number, blank: number) => void;

let sheet: { maps: { normal: THREE.DataTexture; ao: THREE.DataTexture }; n: Uint8Array<ArrayBuffer>; o: Uint8Array<ArrayBuffer> } | null = null;

/**
 * The shared sheets, made on first use: flat normals and no occlusion until a kind's pictures are copied in. With a
 * sender the video card is asked for the sheets' storage only: each cell crosses on its own as its kind arrives, and
 * the 36 MB of blank sheet never crosses at all.
 */
function sheets(send: SendCell | null): NonNullable<typeof sheet> {
  if (!sheet) {
    const W = COLS * CELL, H = ROWS * CELL;
    const n = new Uint8Array(W * H * 2).fill(128), o = new Uint8Array(W * H).fill(255);
    sheet = { maps: { normal: texture(n, W, H, 2, false), ao: texture(o, W, H, 1, false) }, n, o };
    if (send) sheet.maps.normal.source.dataReady = sheet.maps.ao.source.dataReady = false;
  }
  return sheet;
}

/**
 * Give a kind its cell of the sheets (or its half of one): move the UVs of its unwrapped levels there, then copy its two pictures in. A
 * picture that is missing or the wrong size leaves the cell blank (smooth and unshaded), which is a car with no
 * occlusion, not a broken one.
 */
async function place(asset: VehicleAsset, send: SendCell | null, ready: CarMaps | null = null): Promise<void> {
  const at = TEX_KINDS.includes(asset.kind) ? PLACES[asset.kind] : undefined;
  if (!at) return;
  const [cx, cy, half] = at as [number, number, number?], s = ready ? null : sheets(send);
  const span = half === undefined ? 1 : 0.5, from = cx + (half ? 0.5 : 0);
  await inSlices((function* () {
    for (const l of asset.lods) {
      for (const g of [l.paint, l.detail]) {
        const uv = g?.getAttribute('uv') as THREE.BufferAttribute | undefined;
        if (!uv) continue;
        // getX / setXY, not the array: in the shipped models (tools/assets) the coordinates are normalized 16 bit integers.
        for (let k = 0; k < uv.count; k++) {
          if (k % (PIECE * 2) === PIECE * 2 - 1) yield;
          uv.setXY(k, (Math.min(1, Math.max(0, uv.getX(k))) * span + from) / COLS, (Math.min(1, Math.max(0, uv.getY(k))) + cy) / ROWS);
        }
        uv.needsUpdate = true;
      }
    }
  })());
  if (ready || !s) { asset.maps = ready; return; }
  asset.maps = s.maps;
  const [n, o] = await Promise.all([pixels(`models/${asset.kind}_n.webp`, 2), pixels(`models/${asset.kind}_o.webp`, 1)]);
  const W = COLS * CELL, w = CELL * span, x0 = from * CELL;
  const fit = (p: Pix | null, ch: 1 | 2): Uint8Array<ArrayBuffer> | null => p && p.w === CELL && p.h === CELL ? (span < 1 ? squeeze(p, ch) : p).d : null;
  let nd = fit(n, 2), od = fit(o, 1);
  // The sheets' own copies are kept whole: they are what a full send (after a lost context, say) would take.
  if (nd) for (let y = 0; y < CELL; y++) s.n.set(nd.subarray(y * w * 2, (y + 1) * w * 2), ((cy * CELL + y) * W + x0) * 2);
  if (od) for (let y = 0; y < CELL; y++) s.o.set(od.subarray(y * w, (y + 1) * w), (cy * CELL + y) * W + x0);
  if (span < 1) {
    // A square is sent whole, so the half beside this one goes along with whatever has been put there by now.
    const square = (a: Uint8Array<ArrayBuffer>, ch: number): Uint8Array<ArrayBuffer> => {
      const d = new Uint8Array(CELL * CELL * ch);
      for (let y = 0; y < CELL; y++) { const f = ((cy * CELL + y) * W + cx * CELL) * ch; d.set(a.subarray(f, f + CELL * ch), y * CELL * ch); }
      return d;
    };
    if (send) { nd = nd && square(s.n, 2); od = od && square(s.o, 1); }
  }
  if (send) {
    // Only this kind's cell crosses to the video card (3 MB). Marking the sheets changed instead re-sent all 36 MB
    // and rebuilt both sheets' chains of smaller copies for every kind that arrived: twelve hitches of 3 to 13 ms
    // while the cars load, and now and then one of 120.
    if (nd) send(s.maps.normal, nd, CELL, cx * CELL, cy * CELL, 128);
    if (od) send(s.maps.ao, od, CELL, cx * CELL, cy * CELL, 255);
    // From here on a full send, should one ever be asked for, takes the whole copy kept above.
    s.maps.normal.source.dataReady = s.maps.ao.source.dataReady = true;
  } else {
    if (nd) s.maps.normal.needsUpdate = true;
    if (od) s.maps.ao.needsUpdate = true;
  }
}

/** The ready-made sheets as compressed textures, or null (no .ktx2, ?ktx=0, decode failed): then each kind gathers its own cell. */
async function readySheets(): Promise<CarMaps | null> {
  if (!hasReadySheets()) return null;
  const [n, o] = await Promise.all([loadKtx(SHEET_N, { srgb: false, flip: false, anisotropy: 4 }), loadKtx(SHEET_O, { srgb: false, flip: false, anisotropy: 4 })]);
  if (!n || !o) { n?.dispose(); o?.dispose(); return null; }
  // A cell's edge must not borrow its neighbour's texels.
  for (const t of [n, o]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return { normal: n, ao: o };
}

const isGlb = (buf: ArrayBuffer | null): buf is ArrayBuffer => !!buf && buf.byteLength >= 20 && new DataView(buf).getUint32(0, true) === 0x46546c67;

/** How the cars are fetched: `far` is 'only' on phones (the one small file and nothing else), 'first' elsewhere, 'none' for the old way. */
export interface CarLoad { textures: boolean; send: SendCell | null; far: 'only' | 'first' | 'none' }

/** The far levels of `kinds`, from their one small file. A kind whose own file is already in (`skip`) is left alone. */
async function loadFar(onLoad: (a: VehicleAsset) => void, skip: Set<VehicleKind>, file: string, kinds: readonly VehicleKind[]): Promise<void> {
  try {
    const buf = await assets.bytes(file);
    // "glTF". The dev server answers a missing file with the index page.
    if (!isGlb(buf)) return;
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    const all = namesIn(gltf.scene);
    for (const kind of kinds) {
      const pre = kind.toUpperCase() + '_', named = new Map<string, THREE.Object3D>();
      for (const [n, o] of all) if (n.startsWith(pre)) named.set(n.slice(pre.length), o);
      const asset = await inSlices(buildAsset(kind, gltf.scene, named));
      if (asset && !skip.has(kind)) onLoad(asset);
    }
  } catch (e) {
    console.warn(`${file} did not load; the cars keep what they had until their own files arrive`, e);
  }
}

/**
 * Fetch and build the cars: first every kind's far level from the one small file, then (unless that is all the
 * preset draws) each kind's own file, one after another so no frame carries two parses, in order of need.
 * `onLoad` runs once for a kind's far level and again when its own file is in; nothing runs for one that does not
 * arrive. Never throws and never logs an error. `send` is how a kind's cell of the shared sheets reaches the video
 * card (see place); without it the whole sheets are marked changed, which costs a hitch for every kind.
 * `opening` settles when the far levels and the kinds parked at the start are in the scene, `all` when everything is.
 * `late(kinds)` is for the LATE_KINDS, any time later and as often as wanted: the far levels of them all at once (their one
 * small file, fetched the first time), then, above the phone preset and after everything else, those kinds' own files.
 */
export function loadVehicleAssets(onLoad: (a: VehicleAsset) => void, o: CarLoad): { opening: Promise<void>; all: Promise<void>; late: (kinds: readonly VehicleKind[]) => Promise<void> } {
  const full = new Set<VehicleKind>(), asked = new Set<VehicleKind>();
  let wheelMaps: CarMaps | null = null, ready: CarMaps | null = null, far2: Promise<void> | null = null;
  const loader = new GLTFLoader();
  const own = async (kind: VehicleKind): Promise<void> => {
    try {
      const buf = await assets.bytes(`models/${kind}.glb`);
      // "glTF". The dev server answers a missing file with the index page.
      if (!isGlb(buf)) return;
      const gltf = await loader.parseAsync(buf, '');
      const asset = await inSlices(buildAsset(kind, gltf.scene));
      if (!asset) { console.warn(`models/${kind}.glb: no LOD0 with a paint mesh; the ${kind} keeps what it had`); return; }
      for (const n of asset.notes) console.warn(`models/${kind}.glb: ${n}`);
      // The maps come before the car is shown: its near levels have no occlusion of their own to fall back on.
      if (o.textures) await place(asset, o.send, ready);
      asset.wheelMaps = wheelMaps;
      full.add(kind);
      onLoad(asset);
    } catch (e) {
      console.warn(`models/${kind}.glb did not load; the ${kind} keeps what it had`, e);
    }
  };
  const late = async (kinds: readonly VehicleKind[]): Promise<void> => {
    const mine = kinds.filter((k) => LATE_KINDS.includes(k) && !asked.has(k));
    for (const k of mine) asked.add(k);
    far2 ??= LATE_KINDS.length && inModels(FAR2_FILE.replace(/^.*\//, '')) && o.far !== 'none' ? loadFar(onLoad, full, FAR2_FILE, LATE_KINDS) : Promise.resolve();
    await far2;
    if (o.far === 'only' || !mine.length) return;
    // One after another, behind whatever is still coming.
    all = all.then(async () => { for (const k of mine) await own(k); });
    await all;
  };
  const far = o.far === 'none' ? Promise.resolve() : loadFar(onLoad, full, FAR_FILE, GLB_KINDS);
  let all: Promise<void> = far;
  if (o.far === 'only') return { opening: far, all, late };
  let opened!: () => void;
  const opening = new Promise<void>((r) => { opened = r; });
  all = (async (): Promise<void> => {
    wheelMaps = o.textures && WHEEL_TEX ? await wheelTextures() : null;
    ready = o.textures ? await readySheets() : null;
    let i = 0;
    for (const kind of kindsByNeed()) {
      if (i++ === OPENING_KINDS.length) opened();
      await own(kind);
    }
    opened();
  })();
  return { opening: Promise.all([far, opening]).then(() => undefined), all, late };
}
