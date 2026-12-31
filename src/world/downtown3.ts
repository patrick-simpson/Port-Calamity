// Postponement Hall and Quorum Square as Blender models (tools/blender/downtown3.py; its header is the contract).
//
//   The hall: red brick over a granite base, white columns before three tall arched windows, a carved crest with the hall's name,
//     the opera house's lit board on the corner. The clock tower is the one that always stood there; its dials, its hands and
//     the walls you walk into are still civicAssets.ts's.
//   The square: concrete walks edged in brick, a brick round for the bandstand, benches that face it, beds, hedges, a flag, a
//     terrace along the glass side of the arts center, globe lamps, the soldier, and the names of the war.
//
// As downtown2.ts: high and medium get downtown3.glb (three levels of detail), phones downtown3_far.glb (the middle and far
// levels) with the half-size sheets. The hall wears downtown2's sheet, the square its own (downtown3_c); one atlas
// (downtown3_o, phones _l) holds the occlusion and what the lamps throw at night. The flowers are a small mesh of their own, up
// from spring to fall. Collision comes from the numbers below, so it stands before the models arrive.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Game } from '../core/game';
import { assets } from '../core/assets';
import { obbSlices } from './obbSlices';
import { progress } from './progress';
import { BRIDGE_SPANS } from './plan';
import { loadTexture, modelQuality } from './mainStreetAssets';
import { URBM_ON, glassBld, windowUV } from './urbanDetail';
import { material, setTown2Night } from './downtown2';
import { CIVIC_ON } from './civicAssets';
import { STREETS_NEW } from './streets';
import { season } from './season';

/** The middle of the bandstand. */
export const SQUARE = { x: 131, z: -1807 };
// In step with downtown3.py (from the bandstand's middle, x east and z south).
const LAMPS = [[-3.3, -13.2], [3.3, -20.2], [3.3, -9.6], [-3.3, 11.4], [3.3, 14.2], [-13.4, 2.6], [12.9, -2.6], [21.5, 2.7], [-9.2, -13.2], [10.2, 13.2], [22.6, 19.4], [-23.2, -8.6], [-23.2, 6.6], [-23.2, 26], [-15.5, -25], [15.5, -25]];
const MEMORIAL = [17, -20.5], MONUMENT = [0, 21];
/** Trees on the lawn (ground.ts plants them), each in a ring of bark: kind, place, size. */
export const SQUARE_TREES: ['sugarmaple' | 'elm' | 'redoak', number, number, number][] = STREETS_NEW && CIVIC_ON ? [
  ['sugarmaple', -20.5, 24, 0.9], ['elm', -11, 26.5, 0.85], ['sugarmaple', 12.5, 27, 0.9], ['redoak', 24.5, 9.5, 0.85], ['sugarmaple', 24.6, -8, 0.9], ['elm', 23.5, -23.5, 0.8], ['sugarmaple', -20, -17.5, 0.9],
].map(([k, x, z, s]) => [k, SQUARE.x + (x as number), SQUARE.z + (z as number), s] as ['sugarmaple' | 'elm' | 'redoak', number, number, number]) : [];

const NEAR: Record<string, [number, number]> = { th: [48, 150], sq: [31, 85] }, NEAR_LOW: Record<string, number> = { th: 46, sq: 30 };

export class Downtown3 {
  readonly group = new THREE.Group();
  private state: 'idle' | 'loading' | 'done' = 'idle';
  private tries = 0;
  private again = 0;
  private plain: THREE.Mesh | null = null;
  private low: boolean;
  private mats: THREE.MeshStandardMaterial[] = [];
  private shown = true;
  private cam = new THREE.Vector3();
  private at = new Map<string, THREE.Vector3>();
  private flowers: THREE.Object3D | null = null;

  constructor(private game: Game, parent: THREE.Object3D, private env: () => THREE.Texture | null) {
    modelQuality(game.quality.name);
    this.low = game.quality.name === 'low';
    this.group.name = 'downtown3-models';
    parent.add(this.group);
  }

  /** The hall, its front left corner at (x, y, z), facing south. */
  hall(x: number, y: number, z: number): void { this.at.set('th', new THREE.Vector3(x, y, z)); }

  /** The square: what stands on it, and what is solid. */
  square(y: number): void {
    const { x: cx, z: cz } = SQUARE, col = this.game.col, TAU = Math.PI * 2;
    this.at.set('sq', new THREE.Vector3(cx, y, cz));
    /** A block w wide and d deep about (x, z), turned by a. */
    const block = (x: number, z: number, w: number, d: number, a: number, top: number): void => {
      const c = Math.cos(a), s = Math.sin(a), q: number[] = [];
      for (const [u, v] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) q.push(cx + x + u * c + v * s, cz + z - u * s + v * c);
      if (Math.abs(s) < 1e-3 || Math.abs(c) < 1e-3) { const e = Math.abs(s) < 1e-3; col.addBox(cx + x - (e ? w : d) / 2, cz + z - (e ? d : w) / 2, cx + x + (e ? w : d) / 2, cz + z + (e ? d : w) / 2, y + top, y - 1); return; }
      obbSlices(q, (ax, az, bx, bz) => col.addBox(ax, az, bx, bz, y + top, y - 1));
    };
    // The bandstand: the drum to its floor in strips, eight posts, four steps up. It is open; the rail is too low to stop anybody.
    for (let i = -10; i < 10; i++) {
      const x = i * 0.42, o = Math.max(-x, x + 0.42), h = o <= 2.97 ? 4.2 - 0.414 * o : (4.2 - o) * 2.414;
      if (h > 0.05) col.addBox(cx + x, cz - h, cx + x + 0.42, cz + h, y + 1.1, y - 1);
    }
    for (let i = 0; i < 8; i++) col.addProp(cx + Math.cos((i / 8) * TAU) * 3.9, cz + Math.sin((i / 8) * TAU) * 3.9, 0.12, y + 4.1, 'post', false);
    const sa = (1.5 / 8) * TAU;
    // The steps lie askew to the axes, and turned boxes a tread deep stop her at the first riser (player.ts STEP_BOX): a slope
    // of 10 cm rises through the middle of the treads instead, in strips 30 cm wide.
    const ca = Math.cos(sa), si = Math.sin(sa);
    for (let x = 0.3; x < 3.1; x += 0.3) {
      const m = x + 0.15, lo = Math.max((3.5 - m * ca) / si, (m * si - 1.2) / ca), side = (m * si + 1.2) / ca;
      for (let k = 0; k < 11; k++) {
        const hi = Math.min((5.36 - 0.164 * k - m * ca) / si, side);
        if (hi - lo > 0.05) col.addBox(cx + x, cz + lo, cx + x + 0.3, cz + hi, y + 0.1 * (k + 1), y - 1);
      }
    }
    // The soldier's monument, and the names of the war on their own ground east of the walk: steps, die and shaft; platform, stone and two wings swung back.
    const [ox, oz] = MONUMENT, [wx, wz] = MEMORIAL;
    for (const [h, top] of [[2.2, 0.4], [1.7, 0.8], [1.3, 3.3], [0.7, 8.8]]) block(ox, oz, h * 2, h * 2, 0, top);
    block(wx, wz, 8.8, 3.6, 0, 0.34); block(wx, wz, 1.6, 0.6, 0, 3.6);
    for (const k of [-1, 1]) { const a = Math.PI / 10; block(wx + k * (0.85 + 1.5 * Math.cos(a)), wz - 1.5 * Math.sin(a), 3, 0.44, k * a, 1.94); col.addProp(cx + wx + k * 2.9, cz + wz - 1.3, 0.12, y + 9.5, 'post', false); }
    for (const [x, z] of LAMPS) col.addProp(cx + x, cz + z, 0.24, y + 4.6, 'post', false);
    // Benches, long planters, hedges, the flagpole and the bronze by the south walk.
    const seat = (x: number, z: number): void => { col.addProp(cx + x, cz + z, 0.7, y + 0.9, 'bench', false); };
    for (const a of [113, 134, 155, 341, 249, 291, 313]) seat(9 * Math.cos(a * TAU / 360), 9 * Math.sin(a * TAU / 360));
    for (const z of [-3, 7.4, 15.6]) seat(-25, z);
    for (const [k, z] of [[-1, -17], [1, -14.5], [-1, 15.2], [1, 26]]) seat(k * 2.75, z);
    for (const [z, l] of [[-9.5, 2.6], [3.3, 3], [11.5, 3], [26.5, 3]]) block(-24.9, z, 0.84, l, 0, 0.6);
    for (const [x, z, w, d] of [[-22.6, 9.7, 0.7, 12.6], [-22.6, 25.6, 0.7, 8], [13.5, -23.85, 3.8, 0.7], [20.5, -23.85, 3.8, 0.7]]) block(x, z, w, d, 0, 0.8);
    block(-3, 16.9, 1, 0.64, 40 * Math.PI / 180, 0.66);
    col.addProp(cx + 20.4, cz - 11.5, 0.16, y + 10.5, 'post', false);
  }

  update(): void {
    if (!this.at.size) return;
    const cam = this.game.camera.getWorldPosition(this.cam);
    if (this.state === 'idle' && performance.now() >= this.again && (progress.spans >= BRIDGE_SPANS - 1 || cam.z < -900)) { this.state = 'loading'; this.load().catch(() => this.missing()); }
    const see = cam.z < -975 + this.game.quality.drawDist + 60;
    if (see !== this.shown) { this.shown = see; this.group.visible = see; }
    if (this.flowers) this.flowers.visible = season.phase !== 'winter' && season.phase !== 'mud';
    const env = this.env();
    if (this.mats.length && this.mats[0].envMap !== env) for (const m of this.mats) { m.envMap = env; m.envMapIntensity = 0.9; m.needsUpdate = true; }
  }

  setNight(n: number): void { setTown2Night(n); }

  /** The file did not come: a plain block where the hall is, and another try in a while. */
  private missing(): void {
    this.state = 'idle';
    this.again = performance.now() + Math.min(60000, 5000 * 2 ** this.tries++);
    const p = this.at.get('th');
    if (this.plain || !p) return;
    this.plain = new THREE.Mesh(new THREE.BoxGeometry(40, 17.9, 24).translate(20, 8.95, -12), new THREE.MeshStandardMaterial({ color: 0x8c4537, roughness: 0.95 }));
    this.plain.position.copy(p); this.plain.castShadow = this.plain.receiveShadow = true;
    this.group.add(this.plain);
  }

  private async load(): Promise<void> {
    const low = this.low, half = low || this.game.quality.lean;
    const [buf, hc, hn, sc, ao] = await Promise.all([
      // (A file that failed is remembered as failed under its name, so each new try asks under another.)
      assets.bytes((low ? 'models/downtown3_far.glb' : 'models/downtown3.glb') + (this.tries ? '?try=' + this.tries : '')),
      loadTexture(low ? 'models/downtown2_s.webp' : 'models/downtown2_c.webp', false, true),
      low ? null : loadTexture('models/downtown2_n.webp', false, false),
      loadTexture(low ? 'models/downtown3_s.webp' : 'models/downtown3_c.webp', false, true),
      loadTexture(half ? 'models/downtown3_l.webp' : 'models/downtown3_o.webp', false, false),
    ]);
    if (!buf || buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) { this.missing(); return; }
    const gltf = await new GLTFLoader().parseAsync(buf, ''), geo = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (URBM_ON && o.name.startsWith('th')) windowUV(mesh.geometry, glassBld);
      mesh.geometry.computeBoundingSphere();
      geo.set(o.name, mesh.geometry);
    });
    if (this.plain) { this.group.remove(this.plain); this.plain.geometry.dispose(); (this.plain.material as THREE.Material).dispose(); this.plain = null; }
    const cast: THREE.BufferGeometry[] = [];
    for (const [name, p] of this.at) {
      const lod = new THREE.LOD(), wall = name === 'th';
      lod.name = 'downtown3-' + name;
      lod.position.copy(p);
      for (const l of low ? [1, 2] : [0, 1, 2]) {
        const g = geo.get(`${name}_${l}`);
        if (!g) continue;
        const mat = material(l, low, wall ? hc : sc, wall ? hn : null, ao, wall);
        this.mats.push(mat);
        const mesh = new THREE.Mesh(g, mat);
        mesh.receiveShadow = true;
        lod.addLevel(mesh, l === 0 || (low && l === 1) ? 0 : low ? NEAR_LOW[name] : NEAR[name][l - 1]);
        const f = l < 2 && !wall && !this.flowers ? geo.get('fl_' + l) : null;
        if (f) {
          // The flowers go with the nearest level the machine draws.
          const fm = new THREE.Mesh(f, mat);
          fm.receiveShadow = true; this.flowers = fm; mesh.add(fm);
        }
      }
      this.group.add(lod);
      const g = geo.get(wall ? 'th_2' : 'sh_2');
      if (g) cast.push(bare(g, p));
    }
    // One mesh throws the shadow of both.
    const caster = new THREE.Mesh(mergeGeometries(cast), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    caster.name = 'downtown3-shadow'; caster.castShadow = true;
    this.group.add(caster);
    this.state = 'done';
  }
}

/** A geometry's triangles alone, moved to p. */
function bare(g: THREE.BufferGeometry, p: THREE.Vector3): THREE.BufferGeometry {
  const a = g.getAttribute('position'), o = new THREE.BufferGeometry(), v = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) { v[i * 3] = a.getX(i) + p.x; v[i * 3 + 1] = a.getY(i) + p.y; v[i * 3 + 2] = a.getZ(i) + p.z; }
  o.setAttribute('position', new THREE.BufferAttribute(v, 3));
  if (g.index) o.setIndex(Array.from(g.index.array));
  return o;
}

/** The one Downtown3 of the mainland (made by buildMainlandBuildings before the places are drawn); null with `?civic=0`. */
export let downtown3: Downtown3 | null = null;
export function makeDowntown3(game: Game, parent: THREE.Object3D, env: () => THREE.Texture | null): Downtown3 | null {
  downtown3 = CIVIC_ON ? new Downtown3(game, parent, env) : null;
  return downtown3;
}
