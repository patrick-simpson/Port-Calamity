// Main St's four big buildings as Blender models (tools/blender/downtown2.py; its header is the contract).
//
//   The old post office at the top of the street: pale limestone, a round porch of six columns facing the junction, a low copper
//     dome with an eagle on it. The mail has moved out; Brewed Under Protest keeps the rear wing, on the Main St side.
//   The Stillwood Hotel: four storeys of smooth pale panels, tall dark windows, a steel canopy lined with boards, and the Side
//     Door's glass front.
//   The Fair to Middling Art Center: thin red brick over a street level of glass and a long pale canopy, a wall of glass toward
//     Quorum Square. The Second Feature Picture House and the Hall of Minor Grievances have their doors in it.
//   Undeclared Hall: Dithers' dorm downtown. Five storeys, orange-red brick, a grey metal top floor and a taller corner of metal
//     and glass; Tepid Savings & Trust keeps the shopfront on the corner.
//
// As civicAssets.ts: fetched once the mainland is wanted. High and medium get downtown2.glb (three levels of detail), phones
// downtown2_far.glb (the middle and far levels) with the half-size sheet. One kind of material draws all: the sheet (downtown2_c, its
// relief downtown2_n), and an atlas to each pair (downtown2_o and _p; phones downtown2_l and _k) whose red is occlusion and whose green is the light the
// building's own lamps throw on its stone after dark, worked out in Blender. Level 2 is a closed shell, and casts the shadow.
// Collision comes from the numbers below, so it stands before the model arrives. `?town2=0` puts the old brick rows back.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Game } from '../core/game';
import { assets } from '../core/assets';
import { obbSlices } from './obbSlices';
import { plantExtra } from './floraAssets';
import { progress } from './progress';
import { BRIDGE_SPANS, type Rect } from './plan';
import { loadTexture, modelHi, modelLite, modelQuality } from './mainStreetAssets';
import { URBM_ON, glassBld, urbanModelHook, windowUV } from './urbanDetail';
import { STREETS_NEW } from './streets';

export const TOWN2_ON = STREETS_NEW && (typeof location === 'undefined' || new URLSearchParams(location.search).get('town2') !== '0');

/** The middle of the post office's front wall (it faces north, up the street), the front corners at the north end of the hotel and the arts center (they face west), and at the south end of the dorm (it faces east). */
const PO = { x: 43.5, y: 5, z: -2027 }, HO = { x: 80.5, y: 5.16, z: -1717.7 };
const AR = { x: 80.5, y: 5.16, z: -1820.2 }, DM = { x: 59.5, y: 5.16, z: -1885 };
/** Main St frontages these take over: the brick row is not built between these two z. What is left of a lot is still filled. */
const TAKEN: { side: 'w' | 'e'; z0: number; z1: number }[] = [
  { side: 'w', z0: -2048.5, z1: -1990.5 },
  { side: 'e', z0: -1717.9, z1: -1679.1 },
  { side: 'e', z0: -1820.6, z1: -1776.6 },
  { side: 'w', z0: -1936.5, z1: -1884.5 },
];

/** What is left of a lot on Main St once the landmarks have their ground; null: nothing. The same rectangle when they do not touch it. */
export function leftOf(r: Rect, side: 'w' | 'e'): Rect | null {
  if (!TOWN2_ON) return r;
  let { z0, z1 } = r;
  for (const t of TAKEN) {
    if (t.side !== side || t.z1 <= z0 || t.z0 >= z1) continue;
    if (t.z0 <= z0) z0 = Math.min(z1, t.z1); else z1 = t.z0;
  }
  if (z0 === r.z0 && z1 === r.z1) return r;
  return z1 - z0 < 6 ? null : { x0: r.x0, z0, x1: r.x1, z1 };
}

/** The doors in the new fronts (business.ts): where a visitor stands, the wall behind the door, and along the wall to where the hanging sign goes. */
export const NEW_DOORS = new Map<string, { x: number; z: number; wx: number; wz: number }>(TOWN2_ON ? [
  ['Brewed Under Protest', { x: 58.8, z: -2001.7, wx: 56.3, wz: -2004.4 }],
  ['Stillwood Hotel', { x: 78, z: -1702.9, wx: 80.5, wz: -1698.9 }],
  ['Side Door Restaurant', { x: 78, z: -1691.1, wx: 80.5, wz: -1693.15 }],
  ['Second Feature Picture House', { x: 78, z: AR.z + 37.5, wx: 80.5, wz: AR.z + 35 }],
  ['Tepid Falls Hall of Minor Grievances', { x: 78, z: AR.z + 8, wx: 80.5, wz: AR.z + 5.5 }],
] : []);

const NIGHT = { value: 0 };
const FL = 1.55, RISE = FL / 9, TREAD = 0.34, CZ = -1.6;      // the porch, in step with downtown2.py
const NEAR: Record<string, [number, number]> = { po: [62, 190], ho: [55, 180], ar: [55, 180], dm: [60, 185] };

/** The night level for the hall and the square (downtown3.ts), which wear the same material. */
export function setTown2Night(n: number): void { NIGHT.value = n; }

/** walls: a building, with weather on it and rooms behind its panes; false for paving and planting (downtown3.ts). */
export function material(level: number, low: boolean, c: THREE.Texture | null, n: THREE.Texture | null, ao: THREE.Texture | null, walls = true): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, map: c });
  if (n && level < 2) { m.normalMap = n; m.normalScale.set(1, 1); }
  if (ao) { ao.wrapS = ao.wrapT = THREE.ClampToEdgeWrapping; ao.channel = 1; m.aoMap = ao; }
  if (!m.map) m.defines = { ...m.defines, USE_UV: '' };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = NIGHT;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      // Paint, varnish and metal (alpha 1) take a shine; stone does not.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif ( vColor.a > 0.97 ) roughnessFactor = 0.42;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float a = vColor.a;
        // Lit rooms, as the rest of Main St lights them (urbanModelHook puts the room in the light).
        float lit = a < 0.89 ? smoothstep( 0.42, 0.5, a ) : 0.0;
        if ( a > 0.55 && a < 0.65 ) lit *= 0.22;      // clock dials (alpha 0.6): lit from behind, not a lamp
        totalEmissiveRadiance += uNight * lit * vec3( 1.0, 0.72, 0.42 ) * ( 0.06 + diffuseColor.rgb * 1.3 );
        // Globe lamps, lit letters and the lamps in the canopy.
        float bulb = step( 0.89, a ) * step( a, 0.96 );
        totalEmissiveRadiance += uNight * bulb * vec3( 1.0, 0.88, 0.68 ) * diffuseColor.rgb * 1.15;
        #ifdef USE_AOMAP
        // What the lamps throw on the stone, the steps and the boards (baked; square root in the atlas).
        float glow = texture2D( aoMap, vAoMapUv ).g;
        totalEmissiveRadiance += uNight * glow * glow * vec3( 1.0, 0.76, 0.5 ) * diffuseColor.rgb * 1.5;
        #endif
      }`);
    if (URBM_ON && walls) urbanModelHook(sh, { lite: modelLite(low ? 2 : level), hi: modelHi(), glow: 12, macro: 0.3, streak: 0.22 });
  };
  m.customProgramCacheKey = () => 'downtown2' + (walls ? '' : 'g') + (low ? 'l' : level);
  return m;
}

export class Downtown2 {
  readonly group = new THREE.Group();
  private state: 'idle' | 'loading' | 'done' = 'idle';
  private tries = 0;
  private again = 0;                                                                 // when to ask for the file once more
  private plain: THREE.Group | null = null;
  private low: boolean;
  private mats: THREE.MeshStandardMaterial[] = [];
  private shown = true;
  private cam = new THREE.Vector3();
  private at: Record<string, THREE.Matrix4>;

  constructor(private game: Game, parent: THREE.Object3D, private env: () => THREE.Texture | null) {
    modelQuality(game.quality.name);
    this.low = game.quality.name === 'low';
    this.group.name = 'downtown2-models';
    parent.add(this.group);
    const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z), up = V(0, 1, 0);
    this.at = {
      po: new THREE.Matrix4().makeBasis(V(-1, 0, 0), up, V(0, 0, -1)).setPosition(PO.x, PO.y, PO.z),
      ho: new THREE.Matrix4().makeBasis(V(0, 0, 1), up, V(-1, 0, 0)).setPosition(HO.x, HO.y, HO.z),
      ar: new THREE.Matrix4().makeBasis(V(0, 0, 1), up, V(-1, 0, 0)).setPosition(AR.x, AR.y, AR.z),
      dm: new THREE.Matrix4().makeBasis(V(0, 0, -1), up, V(1, 0, 0)).setPosition(DM.x, DM.y, DM.z),
    };
    this.postOffice(); this.hotel(); this.artsCenter(); this.dorm();
  }

  /** Walls, columns and steps of the post office, and what grows round it. */
  private postOffice(): void {
    const c = this.game.col, X = (x: number): number => PO.x - x, Z = (z: number): number => PO.z - z, y = PO.y;
    const box = (x0: number, x1: number, z0: number, z1: number, top: number, foot = -1): void => { c.addBox(X(x0), Z(z0), X(x1), Z(z1), y + top, y + foot); };
    /** A standing slab from (x0, z0) to (x1, z1) in the model's plan, w thick. */
    const slab = (x0: number, z0: number, x1: number, z1: number, w: number, top: number): void => {
      const l = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / l * w / 2, nz = (x1 - x0) / l * w / 2;
      obbSlices([X(x0 + nx), Z(z0 + nz), X(x1 + nx), Z(z1 + nz), X(x1 - nx), Z(z1 - nz), X(x0 - nx), Z(z0 - nz)], (ax, az, bx, bz) => c.addBox(ax, az, bx, bz, y + top, y - 1));
    };
    const P = (r: number, deg: number): [number, number] => [r * Math.sin(deg * Math.PI / 180), CZ + r * Math.cos(deg * Math.PI / 180)];
    box(-14, 14, -22, 0, 10.14); box(-12.8, 12.8, -34, -22, 7.8);
    // The round wall behind the columns, in rows; the dome's drum stands on the roof.
    for (let d = 1.6; d < 5.45; d += 0.35) { const w = Math.sqrt(5.5 * 5.5 - (d + 0.1) ** 2) || 0; if (w > 0.2) box(-w, w, CZ + d, CZ + Math.min(5.5, d + 0.35), 10.9); }
    box(-4, 4, CZ - 4, CZ + 1.6, 11.3, 9);
    // Platform and steps: each step is a stack of rows as wide as its curve, a riser at a time (17 cm: walked up, not climbed).
    const T = Math.tan(49 * Math.PI / 180), H = 0.25;
    for (let i = 0; i < 9; i++) {
      const r = 8.35 + TREAD * i, from = i === 0 ? 1.6 : (r - TREAD) * Math.cos(49 * Math.PI / 180);
      for (let d = r; d > from; d -= H) {
        const lo = Math.max(from, d - H), mid = (lo + d) / 2, w = Math.min(Math.sqrt(Math.max(0, r * r - mid * mid)), i ? mid * T : 99);
        box(-w, w, CZ + lo, CZ + d, FL - RISE * i);
      }
    }
    for (const k of [-1, 1]) {
      const [ax, az] = P(8.1, k * 49.6), [bx, bz] = P(9.8, k * 49.6), [ex, ez] = P(11.52, k * 49.6);
      slab(ax, az, bx, bz, 0.52, 1.7); slab(bx, bz, ex, ez, 0.52, 0.85);
      for (const [a, b] of [[52.5, 60.5], [60.5, 68.5], [68.5, 76]]) slab(...P(8.12, k * a), ...P(8.12, k * b), 0.12, FL + 0.95);
      // The rail down the steps: a post every half metre (too close to squeeze between).
      for (let r = 8.32; r < 11.3; r += 0.57) { const [x, z] = P(r, k * 14); box(x - 0.05, x + 0.05, z - 0.05, z + 0.05, FL + 0.95 - Math.max(0, r - 8.35) * 0.51); }
      const [lx, lz] = P(8.02, k * 50.5); c.addProp(X(lx), Z(lz), 0.14, 4.3, 'post', false);
    }
    for (const a of [-70, -42, -14, 14, 42, 70]) { const [x, z] = P(7.6, a); box(x - 0.36, x + 0.36, z - 0.36, z + 0.36, 7.5); }
    c.addProp(X(5.4), Z(14.6), 0.34, 13, 'post', false);
    slab(-11.4 - 0.97, 14 - 0.24, -11.4 + 0.97, 14 + 0.24, 0.16, 1.8);
    // A big tree on the lawn, evergreens at the feet of the walls.
    // (Phones do not draw these plantings, so there is no trunk to walk into either.)
    plantExtra('elm', X(11.6), y, Z(14.4), 1.1, 0.95, 0x55793c);
    if (!this.low) c.addProp(X(11.6), Z(14.4), 0.4, 6, 'tree', false);
    const G = [0x3f6235, 0x4c7040, 0x466a38];
    let i = 0;
    for (const [x, z] of [[-9.4, 0.95], [-12.3, 0.95], [-13.4, 1.0], [9.4, 0.95], [12.3, 0.95], [13.4, 1.0], ...[4.7, 8.9, 13.1, 17.3, 20.9].flatMap((s) => [[-14.95, -s], [14.95, -s]])]) {
      plantExtra('shrub', X(x), y, Z(z), i * 1.7, 0.72 + 0.12 * (i % 3), G[i % 3]); i++;
    }
  }

  private hotel(): void {
    const c = this.game.col, X = (z: number): number => HO.x - z, Z = (x: number): number => HO.z + x, y = HO.y, W = 38.4, D = 24, top = y + 16.12;
    const box = (x0: number, x1: number, z0: number, z1: number, t: number, foot = y - 1): void => { c.addBox(X(z0), Z(x0), X(z1), Z(x1), t, foot); };
    // The front stands back 1.35 m at the entrance: the doors are under cover.
    box(0, 11.52, -D, 0, top); box(18.24, W, -D, 0, top); box(11.52, 18.24, -D, -1.35, top); box(11.52, 18.24, -1.4, 0, top, y + 3.7);
    box(11.52, 18.24, -1.35, 0, y);                                                   // its floor is level with the sidewalk; the lot under it is lower
    box(11.2, 18.5, 0, 2.3, y + 4.04, y + 3.7);
    let i = 0;
    for (const [x, w] of [[1.46, 1.5], [19.2, 1.5], [30.8, 1.9], [35.3, 1.9]]) {
      box(x - w / 2, x + w / 2, 0.12, 0.6, y + 0.56);
      for (const u of [-0.3, 0, 0.3]) plantExtra('shrub', X(0.36), y + 0.46, Z(x + u * w), i++ * 2.3, 0.3, 0x3f6235);
    }
  }

  private artsCenter(): void {
    const y = AR.y, box = (x0: number, x1: number, z0: number, z1: number, top: number, foot = -1): void => { this.game.col.addBox(AR.x - z0, AR.z + x0, AR.x - z1, AR.z + x1, y + top, y + foot); };
    box(0, 43.2, -22, 0, 12.44);
    box(0, 44.55, 0, 1.75, 4.53, 4.25); box(43.2, 44.55, -8.8, 0, 4.53, 4.25);      // the canopy, and the one toward the square
    box(29.1, 36.3, -23.6, -22, 2.92, 2.78);
  }

  private dorm(): void {
    const y = DM.y, box = (x0: number, x1: number, z0: number, z1: number, top: number, foot = -1): void => { this.game.col.addBox(DM.x + z0, DM.z - x0, DM.x + z1, DM.z - x1, y + top, y + foot); };
    box(0, 51, -11, 0, 17.7);
    box(-0.45, 7.2, -7.2, 0.45, 18.88, 4.2);                                          // the metal corner, the bays, the brick stair at the back
    box(25.9, 29.3, 0, 0.85, 17.65, 4.6); box(45.2, 48.6, 0, 0.5, 17.65, 4.6); box(31.4, 36, -11.35, -8.4, 18.7);
    box(-0.95, 51.95, 0, 0.95, 4.44, 4.15); box(-0.95, 0, -11, 0, 4.44, 4.15); box(51, 51.95, -11, 0, 4.44, 4.15);
  }

  update(): void {
    const cam = this.game.camera.getWorldPosition(this.cam);
    if (this.state === 'idle' && performance.now() >= this.again && (progress.spans >= BRIDGE_SPANS - 1 || cam.z < -900)) { this.state = 'loading'; this.load().catch(() => this.missing()); }
    const see = cam.z < -975 + this.game.quality.drawDist + 60;
    if (see !== this.shown) { this.shown = see; this.group.visible = see; }
    const env = this.env();
    if (this.mats.length && this.mats[0].envMap !== env) for (const m of this.mats) { m.envMap = env; m.envMapIntensity = 0.9; m.needsUpdate = true; }
  }

  setNight(n: number): void { NIGHT.value = n; }

  /** The file did not come: plain blocks where the walls are, so nobody walks into nothing, and another try in a while. */
  private missing(): void {
    this.state = 'idle';
    this.again = performance.now() + Math.min(60000, 5000 * 2 ** this.tries++);
    if (this.plain) return;
    this.plain = new THREE.Group();
    this.plain.name = 'downtown2-plain';
    // Left, right, back, front, top in each building's own frame, and a colour.
    const B: [string, number, number, number, number, number, number][] = [
      ['po', -14, 14, -22, 0, 10.14, 0xc0b7a4], ['po', -12.8, 12.8, -34, -22, 7.8, 0xc0b7a4], ['po', -5.5, 5.5, 0, 3.9, 10.9, 0xc0b7a4], ['ho', 0, 38.4, -24, 0, 16.12, 0xd0c7b7],
      ['ar', 0, 43.2, -22, 0, 12.44, 0xa35e49], ['dm', 0, 51, -11, 0, 17.7, 0x9c5d48],
    ];
    for (const [k, x0, x1, z0, z1, h, color] of B) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, h + 0.3, z1 - z0).translate((x0 + x1) / 2, h / 2 - 0.15, (z0 + z1) / 2), new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
      m.applyMatrix4(this.at[k]); m.castShadow = m.receiveShadow = true;
      this.plain.add(m);
    }
    this.group.add(this.plain);
  }

  private clearPlain(): void {
    if (!this.plain) return;
    this.group.remove(this.plain);
    for (const o of this.plain.children as THREE.Mesh[]) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    this.plain = null;
  }

  private async load(): Promise<void> {
    const low = this.low;
    const half = low || this.game.quality.lean;
    const [buf, col, nrm, ao, ao2] = await Promise.all([
      // (A file that failed is remembered as failed under its name, so each new try asks under another.)
      assets.bytes((low ? 'models/downtown2_far.glb' : 'models/downtown2.glb') + (this.tries ? '?try=' + this.tries : '')),
      loadTexture(low ? 'models/downtown2_s.webp' : 'models/downtown2_c.webp', false, true),
      low ? null : loadTexture('models/downtown2_n.webp', false, false),
      loadTexture(half ? 'models/downtown2_l.webp' : 'models/downtown2_o.webp', false, false),
      loadTexture(half ? 'models/downtown2_k.webp' : 'models/downtown2_p.webp', false, false),
    ]);
    if (!buf || buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) { this.missing(); return; }
    const gltf = await new GLTFLoader().parseAsync(buf, ''), geo = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (URBM_ON) windowUV(mesh.geometry, glassBld);
      mesh.geometry.computeBoundingSphere();
      geo.set(o.name, mesh.geometry);
    });
    this.clearPlain();
    const [first, second] = [ao, ao2].map((a) => [0, 1, 2].map((l) => { const m = material(l, low, col, nrm, a); this.mats.push(m); return m; }));
    const shade = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    for (const [name, at] of Object.entries(this.at)) {
      const lod = new THREE.LOD(), mat = name === 'ar' || name === 'dm' ? second : first;
      lod.name = 'downtown2-' + name;
      lod.matrixAutoUpdate = false; lod.matrix.copy(at); lod.matrixWorldNeedsUpdate = true;
      for (const l of low ? [1, 2] : [0, 1, 2]) {
        const g = geo.get(`${name}_${l}`);
        if (!g) continue;
        const mesh = new THREE.Mesh(g, mat[l]);
        mesh.receiveShadow = true;
        lod.addLevel(mesh, l === 0 || (low && l === 1) ? 0 : low ? 75 : NEAR[name][l - 1]);
      }
      this.group.add(lod);
      const g = geo.get(name + '_2');
      if (!g) continue;
      const caster = new THREE.Mesh(g, shade);
      caster.name = 'downtown2-shadow'; caster.castShadow = true;
      caster.matrixAutoUpdate = false; caster.matrix.copy(at); caster.matrixWorldNeedsUpdate = true;
      this.group.add(caster);
    }
    this.state = 'done';
  }
}
