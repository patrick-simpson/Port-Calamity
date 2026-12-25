// What the picture may be given on top of its preset while the game runs (core/governor.ts says when): more pixels, sun
// shadows, reflections of the street in the cars, a finer finish, a longer view. Each is one rung on a short ladder,
// added and taken away live.
//
// Nothing here may cost a hitch where it is switched. Two things make sure of it:
//   prepare()  makes every shader a rung needs while the rung is still off: compiled on the browser's own threads, then
//              drawn once on a scrap of a target nobody sees, one thing a frame (on ANGLE over D3D11 the first DRAW with a
//              shader is what costs 100-300 ms). Until it says true, the rung is not climbed. A device with no room to
//              spare never prepares anything.
//   update()   brings the rung in over a second or more: shadows and reflections fade in, the fog draws back a few
//              metres a second.
// Taking a rung away leaves its shaders made, so it can come back for nothing.

import * as THREE from 'three';
import type { Game } from './game';
import { liveTrees } from '../world/floraAssets';

export type RungKey = 'pixels' | 'shadows' | 'mirrors' | 'finish' | 'view' | 'trees';
export interface Rung {
  key: RungKey;
  /** As the menu says it. */
  name: string;
  /**
   * What it does to a frame: times the processor's share, times the graphics card's. Measured on the laptop (Iris Xe, Dec 24, off
   * and on in turns at four sizes; good to a tenth or so) and rounded up. For the pixels it is reckoned from their number,
   * which is more than was measured there: a phone's card has less to spare for them.
   */
  cpu: number;
  gpu: number;
  /** The pixels' share of the preset's ratio, the view in metres, the shadow map's edge. */
  to: number;
  /** Megabytes of graphics memory it adds, about. */
  mb: number;
}

/** The most pixels per CSS pixel anything is drawn with: what `high` draws. */
export const TOP_RATIO = 2;
/** Bytes a pixel of the town takes with the post targets (two samples of half-float colour and depth, their resolve, the halves), and drawn straight. */
const POST_BYTES = 40, PLAIN_BYTES = 12;
/**
 * How dark the sun's shadows get where the preset had none. Low has no finish that lifts the shade: at full strength a street in the
 * shade of its buildings came out darker than Medium's (18, 42, 53 against 34, 53, 62); at this it is a little lighter.
 */
const SHADE = 0.8;

export class Extras {
  readonly rungs: Rung[] = [];
  /** How many of them are on, from the first. */
  level = 0;
  /** The pixels' share of the preset's own ratio: 1 or more. */
  pixels = 1;
  /** Shaders made ahead of time, for the tests. */
  readied = 0;

  private readonly dist0: number;
  private dist: number;
  private sunWant = 0;
  private sunK = 0;
  private sunReach = 1;
  private sunNew = 0;
  private mirrorWant = 0;
  private readonly done = new Set<RungKey>();
  private rehearsal: Rehearsal | null = null;
  /** The rung it is for. */
  private forKey: RungKey | '' = '';
  /** What has been drawn ahead of time under the sun's shadows. */
  private readonly metSun = new Set<string>();

  constructor(private readonly game: Game) {
    const q = game.quality;
    this.dist0 = this.dist = q.drawDist;
    if (q.name === 'high') return;
    const dpr = devicePixelRatio || 1, base = Math.min(dpr, q.pixelRatio), top = Math.min(dpr, TOP_RATIO);
    const mpx = innerWidth * innerHeight / 1e6, bytes = game.post ? POST_BYTES : PLAIN_BYTES;
    const R = this.rungs;
    // Three equal steps to the top ratio; a screen with nearly that already gets none.
    if (top > base * 1.04) {
      let was = 1;
      for (let i = 1; i <= 3; i++) {
        const k = 1 + (top / base - 1) * i / 3, a = (k / was) ** 2;
        R.push({ key: 'pixels', name: 'a sharper picture', to: +k.toFixed(4), cpu: 1, gpu: 0.25 + 0.75 * a, mb: mpx * base * base * (k * k - was * was) * bytes });
        was = k;
      }
    }
    if (!q.sunShadows) {
      R.push({ key: 'shadows', name: 'sun shadows', to: 1024, cpu: 1.2, gpu: 1.35, mb: 8 });
      R.push({ key: 'shadows', name: 'sharper sun shadows', to: 2048, cpu: 1.05, gpu: 1.2, mb: 24 });
    }
    if (game.post) {
      R.push({ key: 'mirrors', name: 'the street in the car paint', to: 1, cpu: 1.02, gpu: 1.12, mb: 1 });
      R.push({ key: 'finish', name: 'finer edges and glow', to: 1, cpu: 1.02, gpu: 1.15, mb: 1 });
    }
    const next = q.name === 'low' ? 800 : 1100;
    for (let i = 1; i <= 2; i++) R.push({ key: 'view', name: 'a longer view', to: Math.round(this.dist0 + (next - this.dist0) * i / 2), cpu: 1.06, gpu: 1.05, mb: 4 });
    // The last, as it has to be fetched: not where the player has asked the browser to save data.
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (q.name === 'low' && !saver && new URLSearchParams(location.search).get('flora') !== '0') R.push({ key: 'trees', name: 'fuller trees', to: 1, cpu: 1.06, gpu: 1.35, mb: 24 });
  }

  /** What is on, in words, each once. */
  get names(): string[] { return [...new Set(this.rungs.slice(0, this.level).map((r) => r.name))].filter((n, _i, a) => !(n === 'sun shadows' && a.includes('sharper sun shadows'))); }

  /** Megabytes the targets take at this level. */
  mb(level = this.level): number {
    const g = this.game, r = Math.min(devicePixelRatio || 1, g.quality.pixelRatio);
    let n = innerWidth * innerHeight / 1e6 * r * r * (g.post ? POST_BYTES : PLAIN_BYTES) + (g.quality.sunShadows ? 32 : 0);
    for (let i = 0; i < level; i++) n += this.rungs[i].mb;
    return n;
  }

  /** Called every frame while the next rung is wanted: makes what it needs, a little a frame. True once it may be switched on. */
  prepare(level: number): boolean {
    const r = this.rungs[level];
    if (!r) return false;
    const g = this.game;
    // (Begun for another rung, before the picture stepped back: that one is not the next any more.)
    if (this.rehearsal && this.forKey !== r.key) this.rest();
    this.forKey = r.key;
    // Shadows that are off again, or not on yet: what has come into the town since has not been met under them.
    const again = r.key === 'shadows' && this.done.has(r.key) && !this.sunWant && !this.rehearsal && this.sunK === 0;
    if (again) {
      const late = sunlit(g.scene).filter((m) => unmet(m, this.metSun));
      if (!late.length) return true;
      this.done.delete(r.key);
      this.rehearsal = new Rehearsal(g, true, late, this.metSun);
    }
    if (this.done.has(r.key)) return true;
    if (r.key === 'pixels' || r.key === 'view') { this.done.add(r.key); return true; }
    if (r.key === 'trees' && !this.rehearsal) {
      // (With the sun casting shadows: that rung is under this one.)
      const t = liveTrees.it;
      if (!t) {
        const load = liveTrees.load;
        liveTrees.load = null;
        load?.().catch((e: unknown) => { liveTrees.failed = true; console.warn('the fuller trees did not load', e); });
        return liveTrees.failed;
      }
      if (!t.build()) return false;
      if (t.failed) return true;
      this.rehearsal = new Rehearsal(g, true, t.meshes, new Set(), true);
    }
    if (r.key === 'finish') { if (!g.post!.makeFine()) return false; this.done.add(r.key); return true; }
    if (!this.rehearsal) {
      const sun = r.key === 'shadows';
      this.rehearsal = new Rehearsal(g, sun, sun ? sunlit(g.scene) : g.vehicles.mirrorTwins(), sun ? this.metSun : new Set());
    }
    if (!this.rehearsal.step()) return false;
    // Things that arrived while the others were being made.
    if (r.key === 'shadows' && this.rehearsal.more(sunlit(g.scene))) return false;
    if (r.key === 'mirrors' && !g.vehicles.mirrorsOn()) return false;
    this.readied += this.rehearsal.count;
    this.rehearsal.dispose();
    this.rehearsal = null;
    this.done.add(r.key);
    return true;
  }

  /** Nothing more is wanted: whatever was half made is put away. */
  rest(): void { if (this.rehearsal) { this.rehearsal.forget(); this.rehearsal.dispose(); this.rehearsal = null; } }

  /** Go to a level. Pixels change at once (the governor asks for a picture of that size next), the rest comes in or goes over the following frames. */
  to(level: number): void {
    this.level = Math.max(0, Math.min(this.rungs.length, level));
    const on = this.rungs.slice(0, this.level), last = (k: RungKey): Rung | undefined => on.filter((r) => r.key === k).pop();
    this.pixels = last('pixels')?.to ?? 1;
    this.dist = last('view')?.to ?? this.dist0;
    this.mirrorWant = last('mirrors') ? 1 : 0;
    if (this.done.has('finish')) this.game.post?.setFine(!!last('finish'));
    if (this.done.has('trees')) liveTrees.it?.show(!!last('trees'));
    const sun = last('shadows')?.to ?? 0;
    if (sun !== this.sunWant) {
      this.sunWant = sun;
      if (sun && this.sunK === 0) this.sunReach = 0.3;
      if (sun) {
        // The first frame lays out the lights without drawing a map: three.js counts them only after its shadow pass, and would
        // make a whole set of shadow shaders for that one frame.
        if (!this.game.sky.sun.castShadow) { this.sunNew = 2; this.game.renderer.shadowMap.autoUpdate = false; }
        this.game.sky.sunShadows(sun, this.sunReach, this.sunK * SHADE);
      }
    }
  }

  /** Once a frame. */
  update(dt: number): void {
    const g = this.game, q = g.quality;
    if (q.drawDist !== this.dist) {
      // The fog draws back 25 m a second, and comes in faster: it is asked to only when frames run long.
      const s = (q.drawDist < this.dist ? 25 : 120) * dt;
      q.drawDist = Math.abs(this.dist - q.drawDist) <= s ? this.dist : q.drawDist + Math.sign(this.dist - q.drawDist) * s;
    }
    if (g.post && g.post.mirrorK !== this.mirrorWant) g.post.mirrorK = this.mirrorWant > g.post.mirrorK ? Math.min(1, g.post.mirrorK + dt / 2) : Math.max(0, g.post.mirrorK - dt * 2);
    if (this.sunNew > 0) { if (--this.sunNew === 0) g.renderer.shadowMap.autoUpdate = true; }
    else if (!q.sunShadows) {
      if (this.sunWant && this.sunReach < 1) {
        // Unseen still: the box grows to its full size over half a second, so that not every shape in it is met at once.
        this.sunReach = Math.min(1, this.sunReach + dt * 1.5);
        g.sky.sunShadows(this.sunWant, this.sunReach, 0);
      } else if (this.sunWant ? this.sunK < 1 : this.sunK > 0) {
        this.sunK = this.sunWant ? Math.min(1, this.sunK + dt / 2) : Math.max(0, this.sunK - dt * 2);
        g.sky.sunShadows(this.sunWant || 1024, 1, this.sunK * SHADE);
      }
    }
  }

  /** Whether everything has come in or gone. */
  get still(): boolean {
    return this.game.quality.drawDist === this.dist && (this.game.post?.mirrorK ?? 0) === this.mirrorWant && this.sunK === (this.sunWant ? 1 : 0);
  }
}

/** Everything in the town the sun lights: one of a kind for each material and way of laying out its corners. */
function sunlit(scene: THREE.Scene): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh, m = mesh.material;
    if (!mesh.isMesh || !m || !mesh.geometry?.attributes.position) return;
    for (const x of Array.isArray(m) ? m : [m]) if (lit(x)) { out.push(mesh); return; }
  });
  return out;
}
const lit = (m: THREE.Material): boolean => {
  const x = m as THREE.MeshStandardMaterial & THREE.MeshLambertMaterial & THREE.MeshPhongMaterial & THREE.ShaderMaterial & THREE.ShadowMaterial;
  return !!(x.isMeshStandardMaterial || x.isMeshLambertMaterial || x.isMeshPhongMaterial || (x.isShaderMaterial && x.lights));
};

/** What tells the shaders of two things apart, near enough: the material, how the corners are laid out, and what kind of thing it is. */
function layout(mesh: THREE.Mesh): string {
  const g = mesh.geometry;
  let lay = '';
  for (const k in g.attributes) lay += k + g.attributes[k].itemSize + (g.attributes[k].normalized ? 'n' : '') + ',';
  for (const k in g.morphAttributes) lay += k + g.morphAttributes[k]!.length;
  return lay;
}
function keyOf(mesh: THREE.Mesh, m: THREE.Material, lay: string): string {
  const inst = (mesh as THREE.InstancedMesh).isInstancedMesh;
  return `${m.uuid}|${m.version > 0 && !m.transparent ? m.version : 0}|${lay}|${inst ? 1 : 0}${inst && (mesh as THREE.InstancedMesh).instanceColor ? 1 : 0}${(mesh as THREE.SkinnedMesh).isSkinnedMesh ? 1 : 0}${mesh.castShadow ? 1 : 0}`;
}
const unmet = (mesh: THREE.Mesh, met: Set<string>): boolean => {
  const lay = layout(mesh);
  return Array.isArray(mesh.material) ? mesh.material.some((m) => !met.has(keyOf(mesh, m, lay))) : !met.has(keyOf(mesh, mesh.material, lay));
};

interface Prog { isReady?: () => boolean }

/**
 * Things drawn once ahead of time, out of the picture, under the light they are going to have: what makes their shaders.
 * `sun`: with the sun casting shadows, which is a different shader for everything it lights.
 */
class Rehearsal {
  count = 0;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(60, 1, 0.4, 100);
  private readonly rt: THREE.WebGLRenderTarget | null;
  private readonly list: THREE.Mesh[] = [];
  /** Sent off to be made, each with its own program: in the town the same material goes on with its old one meanwhile. */
  private readonly sent: { o: THREE.Mesh; at: number; p: Prog | undefined }[] = [];
  private lamp: THREE.DirectionalLight | null = null;
  private readonly mine: string[] = [];

  constructor(private readonly game: Game, private readonly sun: boolean, from: THREE.Mesh[], private readonly keys: Set<string>,
    /** Every shape is drawn, not one of each kind of shader: they go to the graphics card that way too. */
    private readonly each = false) {
    const s = this.scene;
    // The town's own lights stand in by reference: how many of each there are is part of what tells shaders apart.
    game.scene.traverseVisible((o) => {
      const l = o as THREE.DirectionalLight;
      if (!l.isLight) return;
      if (sun && l === game.sky.sun) {
        const c = this.lamp = l.clone() as THREE.DirectionalLight;
        c.castShadow = true; c.shadow.mapSize.set(64, 64); c.shadow.map = null;
        s.add(c, c.target);
      } else {
        const c = l.clone() as THREE.Light;
        c.castShadow = l.castShadow;
        if (l.castShadow) (c as THREE.DirectionalLight).shadow.map = null;
        s.add(c);
      }
    });
    const post = game.post;
    this.rt = post ? new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, samples: post.baseSamples, depthBuffer: true, generateMipmaps: false }) : null;
    this.more(from);
  }

  /** Add what has not been met yet. True if there was any. */
  more(from: THREE.Mesh[]): boolean {
    let n = 0;
    for (const mesh of from) {
      const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null, lay = layout(mesh) + (this.each ? mesh.geometry.id : '');
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const key = keyOf(mesh, m, lay);
        if (this.keys.has(key)) continue;
        this.keys.add(key);
        this.mine.push(key);
        // The object itself, seen from here: no copy of its bones or its instances, no parent, no children.
        const c = Object.create(mesh) as THREE.Mesh;
        c.material = m; c.children = []; c.visible = true; c.frustumCulled = false; c.layers = new THREE.Layers();
        c.onBeforeRender = c.onAfterRender = c.onBeforeShadow = c.onAfterShadow = () => undefined;
        if (inst) (c as THREE.InstancedMesh).count = 1;
        this.list.push(c);
        n++;
      }
    }
    return n > 0;
  }

  /** A little of the work. True when there is none left. */
  step(): boolean {
    const g = this.game, r = g.renderer, w = g.warmup, s = this.scene;
    if (!this.list.length && !this.sent.length) return true;
    s.fog = g.scene.fog; s.environment = g.scene.environment; s.environmentIntensity = g.scene.environmentIntensity;
    const target = r.getRenderTarget(), auto = r.autoClear, on = r.shadowMap.enabled, was = r.shadowMap.autoUpdate;
    const view = r.getViewport(new THREE.Vector4());
    if (this.sun) { r.shadowMap.enabled = true; r.shadowMap.autoUpdate = true; }
    r.setRenderTarget(this.rt);
    const base = s.children.length;
    w.free = true;
    try {
      const now = performance.now();
      // One that is ready is drawn, with its shadow where it casts one; when none is, the next is sent to the browser's own
      // threads, not more than a dozen at a time. Never both in one frame.
      const i = this.sent.findIndex((e) => now - e.at > 8000 || !e.p?.isReady || e.p.isReady());
      if (i >= 0) {
        s.children.push(this.sent.splice(i, 1)[0].o);
        r.autoClear = false;
        if (!this.rt) r.setViewport(0, 0, 1, 1);
        r.render(s, this.cam);
        this.count++;
      } else if (this.list.length && this.sent.length < 12) {
        const o = this.list.shift() as THREE.Mesh;
        s.children.push(o);
        r.compile(s, this.cam);
        this.sent.push({ o, at: now, p: this.program(o.material as THREE.Material) });
      }
    } catch (err) { console.warn('extras: could not be made ahead', err); this.sent.length = 0; }
    s.children.length = base;
    w.free = false;
    r.autoClear = auto; r.shadowMap.enabled = on; r.shadowMap.autoUpdate = was;
    if (!this.rt) r.setViewport(view);
    r.setRenderTarget(target);
    return !this.list.length && !this.sent.length;
  }

  private program(m: THREE.Material): Prog | undefined { return (this.game.renderer.properties.get(m) as { currentProgram?: Prog }).currentProgram; }

  /** Left half done: what was on the list has not been met after all. */
  forget(): void { for (const k of this.mine) this.keys.delete(k); }

  dispose(): void {
    this.rt?.dispose();
    this.lamp?.shadow.map?.dispose();
    this.lamp?.dispose();
    this.list.length = this.sent.length = 0;
  }
}
