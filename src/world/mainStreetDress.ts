// Main Street's dress in Tepid Falls: what the town puts on its own downtown and on no other street. Black fluted lamp
// posts with one acorn globe (ground.ts stands them where the arm lamps stood, with one more across from each), a strip of
// small grey-brown pavers behind a granite kerb and the paint on the road (streetMeshes.ts lays them), and on the posts,
// by season, baskets of petunias, flags and the town's own banners; blue litter barrels, blue bike hoops, iron grates
// round the trees.
//
// Everything is drawn by code, the pictures too. What it costs: one mesh for the pavers, one instanced mesh for the posts
// (two up close), one for the barrels, and one for the ironwork (hoops and grates), the cloth and the flowers.

import * as THREE from 'three';
import { RNG, TAU, clamp } from '../core/util';
import { floraWind } from './floraAssets';
import { season } from './season';
import type { CityMaterials } from './materials';

/** The dressed stretch of Main St, from Trestle St up to Spindle St (z, north to south). */
export const DRESS = { x: 70, z0: -2062, z1: -1633 } as const;
/** In the road, the kerb strip or on the walk of the dressed stretch. */
export const dressed = (x: number, z: number): boolean => Math.abs(x - DRESS.x) < 9.6 && z > DRESS.z0 && z < DRESS.z1;
/** The kerb strip: how wide the granite is, then how far from the kerb's face the pavers reach. */
export const GRANITE = 0.17, PAVED = 1.37;
/** The globe's middle and the top of the post, above its foot. */
export const GLOBE_H = 4.06, ACORN_TOP = 4.72;

/** Where a door gives on the walk (z, west side and east side): nothing new stands in front of one. */
const DOORS: readonly [number[], number[]] = [
  [-2001.7, -1973.5, -1794.2, -1751.8, -1734.7, -1698, -1697.4, -1688.9],
  [-1990.5, -1886.5, -1861.5, -1855.1, -1812.2, -1806.8, -1805.3, -1782.7, -1754.5, -1747.3, -1702.9, -1691.1],
];
/** Clear of every door on this side of the street by `m` metres, along the walk. */
export const offDoors = (x: number, z: number, m: number): boolean => DOORS[x < DRESS.x ? 0 : 1].every((d) => Math.abs(d - z) > m);
/** Where the bus stands (z), and where the three-hoop bike racks are wanted: the side of the street (-1 west), z. */
export const BUS_Z = -1816.6;
export const RACKS: readonly [number, number][] = [[-1, -1662], [1, -1712], [-1, -1800], [1, -1838], [-1, -1912], [1, -1936], [-1, -1990], [1, -2032]];

const BLACK = 0x15171a, BLUE = 0x2453ab, IRON = 0x2b2d30;

/** What the small models need of ground.ts's Parts. */
export interface PartsLike {
  add(g: THREE.BufferGeometry, hex: number, rough: number, metal: number, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number): PartsLike;
  lathe(profile: number[], seg: number, hex: number, rough: number, metal: number, x?: number, y?: number, z?: number): PartsLike;
  build(): THREE.BufferGeometry;
}

/** A fluted shaft from y0 to y1, radius r0 to r1: twelve hollows with a flat between. */
function fluted(y0: number, y1: number, r0: number, r1: number): THREE.BufferGeometry {
  const PER = 4, N = 12 * PER, g = new THREE.CylinderGeometry(1, 1, 1, N, 1, true), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const k = i % (N + 1), a = (k / N) * TAU, up = p.getY(i) > 0, r = (up ? r1 : r0) * (k % PER === 2 ? 0.84 : k % PER === 0 ? 1 : 0.93);
    p.setXYZ(i, Math.sin(a) * r, up ? y1 : y0, Math.cos(a) * r);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * The lamp post. `fine`: the one for close up, with its flutes; the other stands beyond that, on phones, and in the shadow
 * pass. A roughness over 1 marks the globe: ground.ts's furniture paint lights it at night.
 */
export function acornGeo(p: PartsLike, fine: boolean): THREE.BufferGeometry {
  const s = fine ? 20 : 8, R = 0.42, M = 0.35;
  // A stepped, belled foot; the shaft; two rings; the cup the globe sits in.
  p.lathe(fine
    ? [0.215, 0, 0.215, 0.06, 0.2, 0.085, 0.2, 0.2, 0.185, 0.225, 0.165, 0.25, 0.15, 0.33, 0.118, 0.5, 0.1, 0.62, 0.108, 0.65, 0.108, 0.69, 0.086, 0.72]
    : [0.215, 0, 0.2, 0.2, 0.15, 0.33, 0.1, 0.62, 0.086, 0.72], s, BLACK, R, M);
  if (fine) p.add(fluted(0.7, 3.5, 0.084, 0.06), BLACK, R, M);
  else p.add(new THREE.CylinderGeometry(0.057, 0.08, 2.8, 6, 1, true), BLACK, R, M, 0, 2.1, 0);
  p.lathe(fine
    ? [0.06, 3.48, 0.085, 3.5, 0.085, 3.54, 0.06, 3.57, 0.058, 3.63, 0.075, 3.66, 0.15, 3.71, 0.168, 3.74, 0.168, 3.79, 0.13, 3.81]
    : [0.06, 3.48, 0.06, 3.62, 0.165, 3.74, 0.14, 3.81], s, BLACK, R, M);
  // The globe: an acorn, widest above its middle, drawn in to the neck.
  p.lathe(fine
    ? [0.125, 3.8, 0.17, 3.86, 0.212, 3.96, 0.232, 4.08, 0.228, 4.18, 0.205, 4.27, 0.175, 4.32]
    : [0.125, 3.8, 0.22, 3.98, 0.228, 4.18, 0.175, 4.32], s, 0xe9ead9, 1.12, 0);
  // The cap over it, a ring, and the finial.
  p.lathe(fine
    ? [0.2, 4.29, 0.206, 4.33, 0.185, 4.38, 0.13, 4.45, 0.07, 4.5, 0.04, 4.53, 0.035, 4.56, 0.05, 4.585, 0.05, 4.61, 0.022, 4.64, 0.012, 4.7, 0, ACORN_TOP]
    : [0.206, 4.31, 0.13, 4.45, 0.04, 4.53, 0.045, 4.6, 0, ACORN_TOP], s, BLACK, R, M);
  return p.build();
}

/** The town's litter barrel: blue steel, two hoops, a flared rim, a dark inside. */
export function barrelGeo(p: PartsLike, fine: boolean): THREE.BufferGeometry {
  const s = fine ? 24 : 10, R = 0.4, M = 0.2;
  p.lathe([0.28, 0, 0.3, 0.03, 0.3, 0.09, 0.32, 0.12, 0.335, 0.45, 0.33, 0.8, 0.35, 0.85, 0.35, 0.89, 0.3, 0.9, 0.29, 0.6], s, BLUE, R, M);
  if (fine) for (const [y, r] of [[0.2, 0.325], [0.72, 0.333]]) p.lathe([r, y, r + 0.012, y + 0.008, r + 0.012, y + 0.042, r, y + 0.05], s, 0x1a48a8, R, M);
  p.add(new THREE.CircleGeometry(0.295, s), 0x101216, 0.95, 0, 0, 0.62, 0, -Math.PI / 2);
  // The town's mark on two sides: the falls, three white strokes.
  for (const f of [0, Math.PI]) for (const [u, h] of [[-0.075, 0.2], [0, 0.25], [0.075, 0.2]]) {
    const a = f + u / 0.335;
    p.add(new THREE.PlaneGeometry(0.036, h), 0xe8ecef, 0.6, 0, Math.sin(a) * 0.339, 0.47, Math.cos(a) * 0.339, 0, a, 0);
  }
  return p.build();
}

/** A bike hoop, its width along heading h, on two flanges. */
export function hoopTo(p: PartsLike, x: number, y: number, z: number, h: number, fine: boolean): void {
  const W = 0.34, H = 0.86, s = Math.sin(h), c = Math.cos(h), at = (u: number, v: number): THREE.Vector3 => new THREE.Vector3(x + s * u, y + v, z + c * u);
  const pts: THREE.Vector3[] = [at(-W, 0), at(-W, H - W)], n = fine ? 9 : 4;
  for (let i = 1; i < n; i++) { const a = Math.PI - (Math.PI * i) / n; pts.push(at(Math.cos(a) * W, H - W + Math.sin(a) * W)); }
  pts.push(at(W, H - W), at(W, 0));
  p.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.2), fine ? 18 : 9, 0.03, fine ? 7 : 5, false), BLUE, 0.35, 0.25);
  if (fine) for (const u of [-W, W]) { const q = at(u, 0); p.lathe([0.075, 0, 0.075, 0.012, 0.035, 0.016], 12, BLUE, 0.4, 0.25, q.x, q.y, q.z); }
}

/** A square iron grate round a tree, flush with the pavers: a frame, a ring at the trunk and bars between, over dark earth. */
export function grateTo(p: PartsLike, x: number, y: number, z: number, fine: boolean): void {
  const S = 1.16, h = S / 2, flat = -Math.PI / 2;
  p.add(new THREE.PlaneGeometry(S, S), 0x17130f, 0.98, 0, x, y + 0.012, z, flat);
  for (const [w, d, u, v] of [[S, 0.06, 0, h - 0.03], [S, 0.06, 0, 0.03 - h], [0.06, S, h - 0.03, 0], [0.06, S, 0.03 - h, 0]]) p.add(new THREE.PlaneGeometry(w, d), IRON, 0.6, 0.5, x + u, y + 0.026, z + v, flat);
  const bars = fine ? 32 : 16;
  for (let i = 0; i < bars; i++) {
    // Bars run straight out from the ring to the frame.
    const a = ((i + 0.5) / bars) * TAU, sx = Math.sin(a), cz = Math.cos(a), r0 = 0.27, L = (h - 0.04) / Math.max(Math.abs(sx), Math.abs(cz)) - r0;
    const bar = new THREE.PlaneGeometry(fine ? 0.042 : 0.085, L); bar.rotateX(flat); bar.rotateY(a);
    p.add(bar, IRON, 0.6, 0.5, x + sx * (r0 + L / 2), y + 0.022, z + cz * (r0 + L / 2));
  }
  for (const [a, b] of fine ? [[0.24, 0.31], [0.42, 0.45]] : [[0.24, 0.31]]) p.add(new THREE.RingGeometry(a, b, fine ? 28 : 14), IRON, 0.6, 0.5, x, y + 0.028, z, flat);
}

// ── Pictures ─────────────────────────────────────────────────────────────────

function sheet(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  return [cv, cv.getContext('2d') as CanvasRenderingContext2D];
}

/** Metres one repeat of the pavers' picture covers. */
export const PAVER_M = 1.6;

/** Small concrete pavers, 20 x 10 cm, in a running bond: greys, browns and the odd charcoal, tight sanded joints. */
export function paverMaterial(mats: CityMaterials): THREE.Material {
  const low = !mats.pbr, S = low ? 256 : 512, [cv, c] = sheet(S, S), r = new RNG(8801), cols = 8, rows = 16, w = S / cols, h = S / rows, px = S / 512;
  const tone = ['#8d867c', '#847a6e', '#96907f', '#7b756e', '#8f8172', '#79706a', '#9a9287', '#6d6862'];
  c.fillStyle = '#4d4740'; c.fillRect(0, 0, S, S);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (i + (j % 2) * 0.5) * w, y = j * h, t = r.pick(tone);
    for (const ox of x + w > S ? [0, -S] : [0]) {
      c.fillStyle = t; c.fillRect(x + ox + 1.6 * px, y + 1.6 * px, w - 3.2 * px, h - 3.2 * px);
      c.fillStyle = 'rgba(255,250,240,0.16)'; c.fillRect(x + ox + 1.6 * px, y + 1.6 * px, w - 3.2 * px, 1.6 * px);
      c.fillStyle = 'rgba(20,16,12,0.2)'; c.fillRect(x + ox + 1.6 * px, y + h - 3.4 * px, w - 3.2 * px, 1.8 * px);
    }
  }
  // Grit in the faces.
  for (let i = 0; i < (low ? 1500 : 9000); i++) { c.fillStyle = r.chance(0.5) ? `rgba(255,248,235,${r.range(0.05, 0.18)})` : `rgba(25,20,15,${r.range(0.06, 0.22)})`; c.fillRect(r.next() * S, r.next() * S, 1.4 * px, 1.4 * px); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = low ? 4 : 8;
  return mats.paving(t);
}

// The sheet for what hangs from the posts: flowers and stems on the left, the flag top right, the two banners below it.
const SHEET = 512, FLOWER = [0, 0], LEAFY = [0, 256], FLAG = [264, 8, 240, 126], BANNERS = [[264, 142, 120, 240], [390, 142, 120, 240]], BLACKCELL = [16, 408], WHITECELL = [16, 456], COIR = [40, 400, 96, 96];

function clothSheet(low: boolean): THREE.CanvasTexture {
  const K = low ? 1 : 2, [cv, c] = sheet(SHEET * K, SHEET * K), r = new RNG(5520);
  c.scale(K, K);
  const leaf = (x: number, y: number, a: number, l: number, hex: string): void => {
    c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = hex;
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(l * 0.32, -l * 0.5, 0, -l); c.quadraticCurveTo(-l * 0.32, -l * 0.5, 0, 0); c.fill();
    c.strokeStyle = 'rgba(200,225,150,0.35)'; c.lineWidth = 0.7; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -l * 0.9); c.stroke();
    c.restore();
  };
  const GREEN = ['#3f6b2c', '#4f7f35', '#355d28', '#628f41', '#2c4d22'];
  const bloom = (x: number, y: number, s: number, hex: readonly [string, string]): void => {
    // A petunia: five soft lobes run together, a darker throat, fine veins.
    c.save(); c.translate(x, y); c.rotate(r.range(0, TAU)); c.scale(1, r.range(0.72, 1));
    c.fillStyle = hex[0];
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; c.beginPath(); c.ellipse(Math.cos(a) * s * 0.52, Math.sin(a) * s * 0.52, s * 0.5, s * 0.46, a, 0, TAU); c.fill(); }
    c.strokeStyle = hex[1]; c.lineWidth = s * 0.05; c.globalAlpha = 0.55;
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * s * 0.8, Math.sin(a) * s * 0.8); c.stroke(); }
    c.globalAlpha = 1;
    const g = c.createRadialGradient(0, 0, 0, 0, 0, s * 0.5); g.addColorStop(0, hex[1]); g.addColorStop(1, hex[1] + '00');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, s * 0.5, 0, TAU); c.fill();
    c.restore();
  };
  const PINK: [string, string][] = [['#e268a4', '#a03068'], ['#eda0c4', '#bd5088'], ['#d4528f', '#8c2558']], PURPLE: [string, string][] = [['#8f5cb4', '#55307a'], ['#b08ac8', '#6f4a94'], ['#774698', '#432560']];
  // Four clumps, two pink and two purple, each inside its own 128 px cell.
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2) * 128 + 64, oy = (k >> 1) * 128 + 64, set = k === 0 || k === 3 ? PINK : PURPLE;
    c.save(); c.beginPath(); c.rect(ox - 63, oy - 63, 126, 126); c.clip();
    for (let i = 0; i < 74; i++) { const a = r.range(0, TAU), d = Math.sqrt(r.next()) * 44; leaf(ox + Math.cos(a) * d, oy + Math.sin(a) * d, a + Math.PI / 2 + r.range(-0.7, 0.7), r.range(13, 22), r.pick(GREEN)); }
    for (let i = 0; i < 17; i++) { const a = r.range(0, TAU), d = Math.sqrt(r.next()) * 43; bloom(ox + Math.cos(a) * d, oy + Math.sin(a) * d, r.range(10, 14.5), r.chance(0.86) ? r.pick(set) : r.pick(set === PINK ? PURPLE : PINK)); }
    c.restore();
  }
  // Trailing stems: green, with a bloom here and there, hung from the top edge.
  for (let k = 0; k < 2; k++) {
    c.save(); c.beginPath(); c.rect(k * 128 + 1, 257, 126, 126); c.clip();
    for (let s = 0; s < 9; s++) {
      let x = k * 128 + 14 + s * 12.4 + r.range(-3, 3);
      const L = r.range(60, 118);
      for (let y = 0; y < L; y += 6) { x += r.range(-2.2, 2.2); leaf(x, 258 + y, r.range(1.3, 5), r.range(9, 15), r.pick(GREEN)); if (r.chance(y < 45 ? 0.13 : 0.03)) bloom(x, 262 + y, r.range(7, 10), r.pick(k ? PURPLE : PINK)); }
    }
    c.restore();
  }
  // The flag.
  {
    const [x, y, w, h] = FLAG, st = h / 13;
    for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#e9e6df' : '#a5233a'; c.fillRect(x, y + i * st, w, st + 0.4); }
    c.fillStyle = '#26315c'; c.fillRect(x, y, w * 0.4, st * 7);
    c.fillStyle = '#eceae4';
    for (let j = 0; j < 9; j++) for (let i = 0; i < (j % 2 ? 5 : 6); i++) {
      const sx = x + w * 0.4 * ((i * 2 + (j % 2 ? 2 : 1)) / 12), sy = y + st * 7 * ((j + 1) / 10);
      c.beginPath();
      for (let q = 0; q < 10; q++) { const a = -Math.PI / 2 + (q * Math.PI) / 5, d = q % 2 ? 1.1 : 2.7; c.lineTo(sx + Math.cos(a) * d, sy + Math.sin(a) * d); }
      c.fill();
    }
  }
  // The town's banners.
  BANNERS.forEach(([x, y, w, h], k) => {
    const pale = '#e8e3d3', deep = k ? '#2d5c52' : '#2a5580';
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    c.fillStyle = deep; c.fillRect(x, y, w, h);
    c.fillStyle = pale;
    if (!k) {
      // The falls between two banks.
      c.beginPath(); c.moveTo(x, y + 62); c.lineTo(x + 34, y + 58); c.lineTo(x + 38, y + 138); c.lineTo(x, y + 142); c.fill();
      c.beginPath(); c.moveTo(x + w, y + 54); c.lineTo(x + 84, y + 58); c.lineTo(x + 80, y + 138); c.lineTo(x + w, y + 142); c.fill();
      c.strokeStyle = '#bcd6e4'; c.lineWidth = 4.5; c.lineCap = 'round';
      for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(x + 44 + i * 10.5, y + 64); c.bezierCurveTo(x + 42 + i * 10.5, y + 90, x + 47 + i * 10.5, y + 108, x + 44 + i * 10.5, y + 134); c.stroke(); }
      for (let i = 0; i < 2; i++) { c.beginPath(); for (let u = 0; u <= 100; u += 4) c.lineTo(x + 10 + u, y + 150 + i * 11 + Math.sin(u * 0.19 + i) * 2.6); c.stroke(); }
    } else {
      // A brick block with its shopfront.
      c.fillRect(x + 28, y + 60, 64, 88); c.fillRect(x + 23, y + 52, 74, 8);
      c.fillStyle = deep;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) c.fillRect(x + 36 + i * 18, y + 70 + j * 24, 11, 16);
      c.fillRect(x + 34, y + 122, 20, 18); c.fillRect(x + 58, y + 122, 9, 26); c.fillRect(x + 71, y + 122, 15, 18);
    }
    c.fillStyle = pale; c.textAlign = 'center'; c.textBaseline = 'middle';
    const word = (s: string, cy: number, size: number, wt = 700): void => { c.font = `${wt} ${size}px "Barlow Semi Condensed","Arial Narrow",Arial,sans-serif`; c.fillText(s, x + w / 2, cy, w - 14); };
    if (k) { word('MAIN', y + 172, 27); word('STREET', y + 197, 27); word('Mostly open', y + 222, 15, 600); word('DOWNTOWN', y + 28, 20); } else { word('TEPID', y + 27, 28); word('FALLS', y + 193, 30); word('Mind the river', y + 221, 14, 600); }
    c.restore();
    // Its hems.
    c.fillStyle = 'rgba(0,0,0,0.2)'; c.fillRect(x, y, w, 5); c.fillRect(x, y + h - 5, w, 5);
  });
  c.fillStyle = '#17191c'; c.fillRect(0, 392, 32, 32);
  c.fillStyle = '#ffffff'; c.fillRect(0, 440, 32, 32);
  {
    const [x, y, w, h] = COIR;
    c.fillStyle = '#6a4a30'; c.fillRect(x - 4, y - 4, w + 8, h + 8);
    for (let i = 0; i < 700; i++) { c.strokeStyle = r.chance(0.5) ? 'rgba(150,112,76,0.5)' : 'rgba(45,28,16,0.45)'; c.lineWidth = 0.8; const q = x + r.next() * w, v = y + r.next() * h, a = r.range(0, TAU); c.beginPath(); c.moveTo(q, v); c.lineTo(q + Math.cos(a) * 9, v + Math.sin(a) * 9); c.stroke(); }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = low ? 2 : 4;
  return t;
}

// ── What hangs from the posts ────────────────────────────────────────────────

/** A post that has things hung on it: its foot, which way the road is (x, -1 or 1), and whether a bus stands in front of it (no flag over the lane there). */
export interface Post { x: number; y: number; z: number; road: number; bus: boolean }

/** The iron in the walks, and flags, banners and baskets, in one mesh: which show follows the season. The wind moves them, in the vertex shader. */
export class PostDress {
  readonly mesh: THREE.Mesh;
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private col: number[] = []; private sway: number[] = []; private idx: number[] = [];
  /** Indices: the iron first, then the cloth, then the baskets, so what is out of season can be left off the end. */
  private iron = 0;
  private cloth = 0;
  private total = 0;
  private readonly runs: [number, number][][];
  private look = '';

  constructor(posts: readonly Post[], iron: THREE.BufferGeometry, mats: CityMaterials) {
    const low = !mats.pbr;
    this.runs = posts.map(() => []);
    const run = (i: number, fn: () => void): void => { const a = this.pos.length / 3; fn(); this.runs[i].push([a, this.pos.length / 3]); };
    {
      const p = iron.getAttribute('position'), n = iron.getAttribute('normal'), c = iron.getAttribute('color'), ix = iron.index;
      for (let i = 0; i < p.count; i++) {
        this.vert(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), WHITECELL[0], WHITECELL[1], 1);
        this.col.splice(-3, 3, c.getX(i), c.getY(i), c.getZ(i));
      }
      if (ix) for (let i = 0; i < ix.count; i++) this.idx.push(ix.getX(i));
      this.iron = this.idx.length;
      iron.dispose();
    }
    // Every third post flies a flag, every third the town's banner, and the one between has its baskets alone.
    posts.forEach((p, i) => run(i, () => { if (i % 3 === 0 && !p.bus) this.flag(p, i); else if (i % 3 === 1 || (i % 3 === 0 && p.bus)) this.banner(p, i); }));
    this.cloth = this.idx.length;
    posts.forEach((p, i) => run(i, () => { if (i % 3 !== 1) for (const s of [-1, 1]) this.basket(p, s, i * 2 + (s > 0 ? 1 : 0), low); }));
    this.total = this.idx.length;
    const g = new THREE.BufferGeometry();
    for (const [n, a, k] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['color', this.col, 3], ['aSway', this.sway, 3]] as [string, number[], number][]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const opt = { map: clothSheet(low), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, fog: true };
    const m = low ? new THREE.MeshLambertMaterial(opt) : new THREE.MeshStandardMaterial({ ...opt, roughness: 0.8, metalness: 0, envMapIntensity: 0.6 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = floraWind;
      // aSway: how far the wind takes this point (along x and along z, metres on a windy day) and where in its flutter it is.
      sh.vertexShader = 'attribute vec3 aSway;\nuniform vec2 uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float amp = 0.35 + uWind.y, ph = uWind.x * 2.3 - aSway.z;
          float w1 = sin( ph ) + 0.45 * sin( ph * 2.17 + 1.3 );
          transformed.xz += aSway.xy * amp * w1;
          transformed.y += 0.22 * length( aSway.xy ) * amp * cos( ph * 0.83 );
        }`);
    };
    m.customProgramCacheKey = () => 'post-dress';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'main-street-dress';
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.pos = []; this.nor = []; this.uv = []; this.col = []; this.sway = []; this.idx = [];
  }

  /** `seen`: the far shore is drawn at all. The iron stays. Winter: bare posts. Mud season and fall: cloth, no flowers. Spring and summer: everything. */
  update(seen: boolean, env: THREE.Texture | null): void {
    const ph = season.phase, m = this.mesh.material as THREE.MeshStandardMaterial;
    this.mesh.visible = seen;
    if (m.isMeshStandardMaterial && m.envMap !== env) m.envMap = env;
    if (ph === this.look) return;
    this.look = ph;
    this.mesh.geometry.setDrawRange(0, ph === 'winter' ? this.iron : ph === 'spring' || ph === 'summer' ? this.total : this.cloth);
  }

  /** The post has been knocked down: what hung on it goes with it. */
  drop(i: number): void {
    const a = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (const [s, e] of this.runs[i] ?? []) for (let k = s; k < e; k++) a.setXYZ(k, a.getX(s), -900, a.getZ(s));
    a.needsUpdate = true;
  }

  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, px: number, py: number, sh: number, sx = 0, sz = 0, ph = 0): void {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(px / SHEET, 1 - py / SHEET); this.col.push(sh, sh, sh); this.sway.push(sx, sz, ph);
  }

  /** A thin black pipe from a to b. */
  private bar(a: THREE.Vector3, b: THREE.Vector3, r: number): void {
    const d = b.clone().sub(a).normalize(), u = new THREE.Vector3(0, 1, 0).cross(d);
    if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
    u.normalize();
    const v = d.clone().cross(u), N = 5, first = this.pos.length / 3;
    for (const q of [a, b]) for (let i = 0; i <= N; i++) {
      const t = (i / N) * TAU, n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t));
      this.vert(q.x + n.x * r, q.y + n.y * r, q.z + n.z * r, n.x, n.y, n.z, BLACKCELL[0], BLACKCELL[1], 1);
    }
    for (let i = 0; i < N; i++) { const o = first + i, w = N + 1; this.idx.push(o, o + 1, o + w, o + 1, o + w + 1, o + w); }
  }

  /** A grid of cloth over f(u, v): u 0..1 along the picture, v 0..1 down it; f gives the point, its sway in x and z, and its phase. */
  private grid(cell: readonly number[], nu: number, nv: number, f: (u: number, v: number) => [THREE.Vector3, number, number, number], mirror = false): void {
    const first = this.pos.length / 3, e = 0.02;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, [p, sx, sz, ph] = f(u, v);
      const a = f(Math.min(1, u + e), v)[0].clone().sub(f(Math.max(0, u - e), v)[0]), b = f(u, Math.min(1, v + e))[0].clone().sub(f(u, Math.max(0, v - e))[0]);
      const n = b.cross(a).normalize();
      this.vert(p.x, p.y, p.z, n.x, n.y, n.z, cell[0] + (mirror ? 1 - u : u) * cell[2], cell[1] + v * cell[3], 1, sx, sz, ph);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const o = first + j * (nu + 1) + i, w = nu + 1; this.idx.push(o, o + w, o + 1, o + 1, o + w, o + w + 1); }
  }

  /** A flag on a short staff over the parking lane, hanging in soft folds. */
  private flag(p: Post, i: number): void {
    const dx = p.road * 0.8, dz = i % 2 ? 0.6 : -0.6, L = 1.5, foot = new THREE.Vector3(p.x + dx * 0.06, p.y + 2.82, p.z + dz * 0.06);
    const tip = new THREE.Vector3(foot.x + dx * L * 0.72, foot.y + L * 0.69, foot.z + dz * L * 0.72), d = tip.clone().sub(foot).divideScalar(L);
    this.bar(foot, tip, 0.013);
    // The hoist is bound along the outer end of the staff. In light air the fly falls straight down from it, drawn into folds.
    const H = 0.72, W = 1.24;
    this.grid(FLAG, 10, 5, (u, v) => {
      const on = 1.47 - v * H, fold = 0.07 * Math.sin(u * 7.6 + v * 2.2 + i) * Math.min(1, u * 2.5);
      const q = new THREE.Vector3().copy(foot).addScaledVector(d, on + (0.5 - v) * -0.16 * u);
      q.x += dz * fold - dx * 0.1 * u; q.y -= W * u * (0.92 - 0.1 * v); q.z += -dx * fold - dz * 0.1 * u;
      return [q, (dz * 0.8 + dx * 0.4) * 0.09 * u, (-dx * 0.8 + dz * 0.4) * 0.09 * u, u * 3.2 + i * 1.7];
    });
  }

  /** The town's banner between two arms on the walk's side of the post, square to the street. Read from both ways. */
  private banner(p: Post, i: number): void {
    const s = -p.road, w = 0.6, h = 1.2, y1 = p.y + 3.42, x0 = p.x + s * 0.09;
    for (const y of [y1, y1 - h]) this.bar(new THREE.Vector3(p.x, y, p.z), new THREE.Vector3(x0 + s * (w + 0.06), y, p.z), 0.012);
    for (const f of [-1, 1]) this.grid(BANNERS[Math.floor(i / 3) % 2], 3, 5, (u, v) => {
      const belly = Math.sin(v * Math.PI) * (0.3 + 0.7 * u);
      return [new THREE.Vector3(x0 + s * w * u, y1 - h * v, p.z + f * 0.004 + 0.025 * belly * Math.sin(i * 2.1)), 0, 0.03 * belly, i * 1.3 + v];
    }, f * s < 0);
  }

  /** A coir bowl of petunias on an arm: blooms over the rim, stems trailing below. */
  private basket(p: Post, side: number, k: number, low: boolean): void {
    const r = new RNG(9100 + k), cx = p.x, cz = p.z + side * 0.47, cy = p.y + 2.52, R = 0.24, seg = low ? 7 : 12;
    // The arm, and a stay under it.
    this.bar(new THREE.Vector3(p.x, cy + 0.06, p.z), new THREE.Vector3(cx, cy + 0.06, cz + side * 0.2), 0.013);
    this.bar(new THREE.Vector3(p.x, cy - 0.3, p.z), new THREE.Vector3(cx, cy + 0.04, cz - side * 0.2), 0.01);
    const first = this.pos.length / 3;
    for (const [q, y] of [[R, 0], [R * 0.9, -0.1], [R * 0.55, -0.19], [0.02, -0.22]]) for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU, c = Math.cos(a), s = Math.sin(a), up = (y + 0.22) / 0.22;
      this.vert(cx + c * q, cy + y, cz + s * q, c * 0.8, -0.45, s * 0.8, COIR[0] + (i / seg) * COIR[2], COIR[1] + (1 - up) * COIR[3], 0.62 + 0.3 * up);
    }
    for (let j = 0; j < 3; j++) for (let i = 0; i < seg; i++) { const o = first + j * (seg + 1) + i, w = seg + 1; this.idx.push(o, o + 1, o + w, o + 1, o + w + 1, o + w); }
    const card = (px: number, py: number, m: THREE.Vector3, n: THREE.Vector3, w: number, h: number, roll: number, sh: number, hang: number): void => {
      const u = new THREE.Vector3(0, 1, 0).cross(n);
      if (u.lengthSq() < 1e-3) u.set(1, 0, 0);
      u.normalize();
      const v = n.clone().cross(u).normalize(), cu = Math.cos(roll), su = Math.sin(roll), o = this.pos.length / 3;
      const U = u.clone().multiplyScalar(cu).addScaledVector(v, su), V = v.clone().multiplyScalar(cu).addScaledVector(u, -su);
      // Lit as one round bush, not as flat cards.
      const nn = new THREE.Vector3(m.x - cx, (m.y - cy) * 1.1 + 0.22, m.z - cz).normalize();
      for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
        const foot = b < 0 ? hang : 0;
        this.vert(m.x + U.x * a * w + V.x * b * h, m.y + U.y * a * w + V.y * b * h, m.z + U.z * a * w + V.z * b * h, nn.x, nn.y, nn.z,
          px + 1 + ((a + 1) / 2) * 126, py + 1 + ((1 - b) / 2) * 126, sh * (1 - 0.25 * foot), foot * 0.03, foot * 0.02, k + a * 0.4);
      }
      this.idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
    };
    // Blooms: cards laid over a dome, tipped every way; then the stems over the rim.
    const blooms = low ? 11 : 30, trails = low ? 6 : 13;
    for (let i = 0; i < blooms; i++) {
      const el = Math.asin(clamp(1 - ((i + 0.5) / blooms) * 1.12, -1, 1)), a = i * 2.39996 + k, ce = Math.cos(el), q = R * 1.18;
      const m = new THREE.Vector3(cx + Math.cos(a) * ce * q, cy + 0.03 + Math.sin(el) * q * 0.86, cz + Math.sin(a) * ce * q);
      const n = new THREE.Vector3(Math.cos(a) * ce + r.range(-0.4, 0.4), Math.sin(el) + r.range(-0.2, 0.45), Math.sin(a) * ce + r.range(-0.4, 0.4)).normalize();
      const c = r.int(0, 3), s = r.range(0.12, 0.165) * (low ? 1.35 : 1);
      card(FLOWER[0] + (c % 2) * 128, FLOWER[1] + (c >> 1) * 128, m, n, s, s, r.range(0, TAU), 0.72 + 0.34 * Math.max(0, Math.sin(el)), 0);
    }
    for (let i = 0; i < trails; i++) {
      const a = (i / trails) * TAU + r.range(-0.2, 0.2), h = r.range(0.1, 0.19), q = R * 1.06;
      card(LEAFY[0] + r.int(0, 1) * 128, LEAFY[1], new THREE.Vector3(cx + Math.cos(a) * q, cy - h * 0.72, cz + Math.sin(a) * q), new THREE.Vector3(Math.cos(a), -0.12, Math.sin(a)).normalize(), low ? 0.14 : 0.1, h, 0, 0.8, 1);
    }
  }
}
