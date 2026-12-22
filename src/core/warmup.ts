// Shader warm-up: compile every material's program in the background before it is first seen, instead of in the
// frame that first draws it.
//
// three compiles a program the first time a material is drawn, and on ANGLE/D3D11 (every Windows Chrome) each one
// costs 50-150 ms of the main thread. With the snow-cover term in every lit shader, the SpeedScan tower's LODs, Pardon's
// and Tepid Falls all streaming in, a drive downtown on Nov 23 met 13 new programs in one frame (1.1 s frozen) and 7 more
// a few seconds later (0.85 s), on the RTX as on the Iris Xe (scratch/perf/progs.mjs). Here, about once a second, the
// scene is scanned for materials not seen before (or changed since: needsUpdate bumps the version); the objects that
// carry them go to renderer.compileAsync, which with KHR_parallel_shader_compile compiles and links on the browser's
// own threads and only reports back when they are ready. Without that extension (some phones), it does nothing: a
// synchronous compile up front would just move the stall.
//
// The programs must match what the frame will ask for, so the compile runs with the scene's own lights, fog and
// environment, and with the render target the scene is drawn into (Post's linear target, or the screen without Post):
// tone mapping and colour space are part of a program's key.

import * as THREE from 'three';
import type { Game } from './game';
import { shadowKind } from './smooth';

const EVERY_MS = 1000;
/** How many frames a drawOnce() stand-in stays in the scene. */
const ONCE_FRAMES = 3;
/** Once the game is being played: objects looked at a frame by the scan, and objects sent for compiling a frame. */
const LOOK = 260, SEND = 2;
/** The longest a thing nobody has seen yet is kept back while its shader is made, ms; and a stand-in, frames. */
const HOLD_MS = 3000, ONCE_WAIT = 240;

const pending: THREE.Object3D[] = [];
/**
 * Draw this object once, out of sight, a few frames from now, then take it away. A warm program is not enough on ANGLE
 * over D3D11 (every Windows Chrome): the first DRAW of a material with a given vertex layout still costs 100-300 ms of
 * the main thread, as the executable for that draw is made then. Things that first appear in the middle of play (a
 * police light bar, another player's gun, sparks) were paying that at the worst moment: in a fight, on every screen
 * that saw it (tools/net/hitlag.mjs). Give a stand-in of its own: its children are shown and never culled, and it is
 * removed afterwards. Callable before the game's ShaderWarmup exists.
 */
export function drawOnce(o: THREE.Object3D): void { pending.push(o); }

const upload: THREE.Texture[] = [];
const stand: THREE.Object3D[] = [];
let primed = false;
/**
 * Something was just built out of sight (an interior near its door, a store's stock): scan for its programs on the next
 * update instead of up to three seconds later, and send its textures to the GPU one per frame from now, so the frame
 * that first shows it does not upload them all at once (a library entry was 160-200 ms of that).
 */
export function prime(o: THREE.Object3D): void {
  primed = true;
  const keys = new Set<string>();
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material;
    if (!m) return;
    // One stand-in per material and vertex layout, drawn out of sight one a frame (see drawOnce): ANGLE makes the
    // executable for a draw at its first draw, 100-300 ms for a room's worth at once, a few ms each spread out.
    const mesh = c as THREE.Mesh;
    if (mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(m)) {
      const k = m.uuid + ':' + variant(c);
      if (!keys.has(k)) {
        keys.add(k);
        const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
        const s = inst ? new THREE.InstancedMesh(mesh.geometry, m, 1) : new THREE.Mesh(mesh.geometry, m);
        if (inst?.instanceColor) (s as THREE.InstancedMesh).instanceColor = inst.instanceColor;
        s.castShadow = mesh.castShadow; s.renderOrder = mesh.renderOrder;
        stand.push(s);
      }
    }
    for (const x of Array.isArray(m) ? m : [m]) for (const v of Object.values(x)) if ((v as THREE.Texture)?.isTexture && !upload.includes(v as THREE.Texture)) upload.push(v as THREE.Texture);
  });
}

const staged = new Set<string>();
/**
 * Something that will be drawn for the first time in the middle of play (a car kind's draw sets, built when its file
 * arrives, are first drawn when a car of that kind first comes within a few tens of metres): give its first draw to a
 * stand-in now, one a frame, out of sight (see drawOnce). One stand-in per material, vertex layout and instancing, as
 * the first draw of each costs 100-300 ms on ANGLE, and the rest of that layout's meshes then draw at once. `soon`: ahead
 * of the others waiting (what is certain to be on screen within seconds of the game opening: the crowd).
 */
export function stage(mesh: THREE.Mesh, soon = false): void {
  const m = mesh.material;
  if (!m || Array.isArray(m)) return;
  const g = mesh.geometry;
  let lay = '';
  for (const k in g.attributes) lay += k + g.attributes[k].itemSize + ',';
  const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
  const key = m.uuid + '|' + lay + '|' + (inst ? 1 : 0) + (inst?.instanceColor ? 1 : 0) + (mesh.castShadow ? 1 : 0) + (mesh.receiveShadow ? 1 : 0);
  if (staged.has(key)) return;
  staged.add(key);
  // A geometry that says how many instances it draws itself (the crowd's) is drawn once, from a copy that shares its buffers.
  let sg = g;
  if ((g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) {
    const c = new THREE.InstancedBufferGeometry();
    c.index = g.index;
    for (const k in g.attributes) c.setAttribute(k, g.attributes[k]);
    c.instanceCount = 1;
    sg = c;
  }
  const s = inst ? new THREE.InstancedMesh(sg, m, 1) : new THREE.Mesh(sg, m);
  s.customDepthMaterial = mesh.customDepthMaterial;
  if (inst?.instanceColor) (s as THREE.InstancedMesh).instanceColor = inst.instanceColor;
  s.castShadow = mesh.castShadow; s.receiveShadow = mesh.receiveShadow; s.renderOrder = mesh.renderOrder;
  if (soon) stand.unshift(s); else stand.push(s);
}

/** What of an object goes into its program's key besides the material (three's WebGLPrograms.getParameters). */
function variant(o: THREE.Object3D): number {
  const x = o as THREE.InstancedMesh & THREE.SkinnedMesh & { isBatchedMesh?: boolean };
  const g = x.geometry as THREE.BufferGeometry | undefined, a = g?.attributes, mo = g?.morphAttributes;
  return (x.isInstancedMesh ? 1 : 0) | (x.instanceColor ? 2 : 0) | (x.isSkinnedMesh ? 4 : 0) | (x.isBatchedMesh ? 8 : 0)
    | (mo?.position ? 16 : 0) | (mo?.normal ? 32 : 0) | (mo?.color ? 64 : 0) | (a?.color ? (a.color.itemSize === 4 ? 128 : 256) : 0)
    | (a?.uv1 ? 512 : 0) | (a?.uv2 ? 1024 : 0) | (a?.uv3 ? 2048 : 0) | (a?.tangent ? 4096 : 0) | ((o as THREE.Points).isPoints ? 8192 : 0) | ((o as THREE.Sprite).isSprite ? 16384 : 0);
}

const twoPass = (m: THREE.Material): boolean => m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass;

/**
 * A see-through, double-sided, unlit material that does not write depth looks the same drawn in one pass as in three's
 * two (back faces, then front): its layers are one colour, and alpha blending of equal layers does not depend on
 * order. One pass halves its draws and stops three re-resolving its program twice per draw (the side flip bumps
 * needsUpdate). Glow beams, rings and cards are like this; lit glass keeps its two passes.
 */
function single(m: THREE.Material): void {
  if (twoPass(m) && !m.depthWrite && (m as THREE.MeshBasicMaterial).isMeshBasicMaterial) m.forceSinglePass = true;
}

/** An object the gate below has let through, and with which material. */
interface Passed extends THREE.Object3D { pcMat?: THREE.Material }
interface Held { o: THREE.Object3D; m: THREE.Material; s: number; since: number; sent: boolean; tx: THREE.Texture[] }

export class ShaderWarmup {
  private readonly seen = new WeakMap<THREE.Material, { v: number; s: number[] }>();
  /** Materials whose programs are made, by variant. */
  private readonly made = new WeakMap<THREE.Material, number[]>();
  private readonly root = new THREE.Object3D();
  /** Found by the scan, waiting to be sent for compiling. */
  private readonly list: THREE.Object3D[] = [];
  /** The scan's place in the scene: what is still to be looked at. */
  private readonly todo: THREE.Object3D[] = [];
  private readonly held: Held[] = [];
  private readonly ok: boolean;
  private busy = 0;
  private next = 0;
  private scans = 0;
  /** For the tests: programs asked for so far, batches sent, first appearances kept back until their shader was made, and those that ran out of time. */
  asked = 0;
  batches = 0;
  kept = 0;
  late = 0;
  /** Main-thread time spent here, ms. */
  ms = 0;

  constructor(private readonly game: Game) {
    let on = false;
    const qs = new URLSearchParams(location.search);
    try { on = !!game.renderer.getContext().getExtension('KHR_parallel_shader_compile') && qs.get('warm') !== '0'; } catch { /* no context */ }
    this.ok = on;
    if (on && qs.get('gate') !== '0') this.gate();
  }

  /** True when no compile is in flight (a fast-travel arrival waits for it; always true where the extension is missing). */
  get idle(): boolean { return this.busy === 0 && this.held.length === 0 && this.list.length === 0; }

  /** Scan the scene on the next update instead of at the next second (fast travel has just moved the view). */
  flush(): void { this.next = 0; }

  /**
   * The gate. The scan looks round once a second or so, and what arrives between two scans (a file that has just come
   * in, a car kind first met) used to be drawn at once, its shader made there and then: a quarter of a second frozen on
   * ANGLE. Now a mesh that has never been drawn waits, unseen, for the few frames its program takes on the browser's own
   * threads and its pictures take to go up one a frame, and then appears. Only first appearances wait: anything that has
   * been on screen is always drawn. Nothing waits under the title card, and nothing waits longer than HOLD_MS.
   */
  private gate(): void {
    const r = this.game.renderer, draw = r.renderBufferDirect;
    r.renderBufferDirect = (cam, scene, geo, mat, o, group): void => {
      if ((o as Passed).pcMat !== mat && !this.pass(o, mat)) return;
      draw.call(r, cam, scene, geo, mat, o, group);
    };
  }

  private pass(o: THREE.Object3D, m: THREE.Material): boolean {
    // Shadows are drawn with materials of their own (a handful, met under the title card); full-screen passes are ShaderMaterials.
    if ((m as THREE.MeshDepthMaterial).isMeshDepthMaterial || (m as THREE.ShaderMaterial).isShaderMaterial) return true;
    const p = o as Passed;
    if (p.pcMat !== undefined) { p.pcMat = m; return true; }
    const s = variant(o);
    if (this.game.state !== 'play' || this.game.frozen) { p.pcMat = m; this.done(m, s); return true; }
    if (this.made.get(m)?.includes(s)) { p.pcMat = m; return true; }
    for (const h of this.held) if (h.o === o && h.m === m) return false;
    this.kept++;
    this.held.push({ o, m, s, since: performance.now(), sent: false, tx: this.pictures(m, true) });
    return false;
  }

  private done(m: THREE.Material, s: number): void {
    const a = this.made.get(m);
    if (!a) this.made.set(m, [s]); else if (!a.includes(s)) a.push(s);
  }

  /** The material's pictures that are here but not yet on the graphics card, put on the list to go up one a frame. */
  private pictures(m: THREE.Material, first: boolean): THREE.Texture[] {
    const out: THREE.Texture[] = [];
    for (const v of Object.values(m)) {
      const t = v as THREE.Texture | null;
      if (!t?.isTexture || !t.image || t.version === 0 || (t as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) continue;
      if ((this.game.renderer.properties.get(t) as { __version?: number }).__version === t.version) continue;
      out.push(t);
      const i = upload.indexOf(t);
      if (i < 0) { if (first) upload.unshift(t); else upload.push(t); } else if (first && i > 0) { upload.splice(i, 1); upload.unshift(t); }
    }
    return out;
  }

  /** Those waiting at the gate: sent for, and let through when they are ready. */
  private letIn(now: number): void {
    const H = this.held;
    let send: Held[] | null = null;
    for (let i = H.length - 1; i >= 0; i--) {
      const h = H[i];
      if (!h.sent) { h.sent = true; (send ??= []).push(h); }
      const late = now - h.since > HOLD_MS;
      if (late || (this.made.get(h.m)?.includes(h.s) && !h.tx.some((t) => upload.includes(t)))) {
        if (late) this.late++;
        (h.o as Passed).pcMat = h.m;
        H.splice(i, 1);
      }
    }
    if (send) this.compile(send.map((h) => h.o));
  }

  private readonly once: { o: THREE.Object3D; n: number; age: number }[] = [];

  update(): void {
    // Stand-ins to draw once (drawOnce): in for ONCE_FRAMES frames once the gate has let them through, far under the town, then out.
    for (let i = this.once.length - 1; i >= 0; i--) {
      const e = this.once[i];
      e.age++;
      if (this.held.length && e.age < ONCE_WAIT && this.waiting(e.o)) continue;
      if (--e.n <= 0) { e.o.removeFromParent(); this.once.splice(i, 1); }
    }
    while (pending.length) {
      const o = pending.shift() as THREE.Object3D;
      o.position.set(0, -900, 0);
      o.traverse((c) => { c.visible = true; c.frustumCulled = false; });
      this.game.scene.add(o);
      this.once.push({ o, n: ONCE_FRAMES, age: 0 });
    }
    // One picture a frame.
    while (upload.length) {
      const tx = upload.shift() as THREE.Texture;
      if (!tx.image || tx.version === 0 || (tx as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) continue;
      if ((this.game.renderer.properties.get(tx) as { __version?: number }).__version === tx.version) continue;
      try { this.game.renderer.initTexture(tx); } catch { /* not uploadable yet */ }
      break;
    }
    if (stand.length) pending.push(stand.shift() as THREE.Object3D);
    if (primed) { primed = false; this.next = 0; }
    if (!this.ok) return;
    const t0 = performance.now();
    if (this.held.length) this.letIn(t0);
    this.scan(t0);
    if (this.list.length && this.busy === 0) this.compile(this.list.splice(0, this.game.state === 'play' && !this.game.frozen ? SEND : this.list.length));
    this.ms += performance.now() - t0;
  }

  private waiting(o: THREE.Object3D): boolean {
    for (const h of this.held) for (let p: THREE.Object3D | null = h.o; p; p = p.parent) if (p === o) return true;
    return false;
  }

  /** Once a second while the town streams in, then every three: the whole scene, a few hundred objects a frame while the game is being played. */
  private scan(now: number): void {
    const todo = this.todo;
    if (todo.length === 0) {
      if (now < this.next) return;
      this.next = now + (this.scans++ < 60 ? EVERY_MS : 3 * EVERY_MS);
      todo.push(this.game.scene);
    }
    const pictures = this.game.quality.name !== 'low' && !this.game.quality.lean;
    let n = this.game.state === 'play' && !this.game.frozen ? LOOK : 1e9;
    while (todo.length && n-- > 0) {
      const o = todo.pop() as THREE.Object3D, c = o.children;
      for (let i = c.length - 1; i >= 0; i--) todo.push(c[i]);
      const m = (o as THREE.Mesh).material;
      if (!m || !((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite)) continue;
      shadowKind(o);
      // One material on a plain mesh and an instanced one, or on geometries with and without vertex alpha, needs a
      // program for each: the variants of each material are told apart by what of the object goes into the key.
      const s = variant(o);
      let fresh = false;
      if (Array.isArray(m)) for (const x of m) { single(x); if (this.fresh(x, s)) fresh = true; } else { single(m); fresh = this.fresh(m, s); }
      if (!fresh) continue;
      this.list.push(o);
      if (pictures) for (const x of Array.isArray(m) ? m : [m]) this.pictures(x, false);
    }
  }

  /** True the first time this material is met in this variant (or again after its version changed). */
  private fresh(m: THREE.Material, s: number): boolean {
    let e = this.seen.get(m);
    // three draws a transparent double-sided material twice (back faces, then front) and flips `side` with
    // needsUpdate for each pass, so its version climbs every frame: that is not a change of program. Without this the
    // glass and glow materials were sent for compiling again at every scan (845 objects in 30 s at the plaza).
    if (e && e.v !== m.version && twoPass(m)) e.v = m.version;
    if (!e || e.v !== m.version) { e = { v: m.version, s: [] }; this.seen.set(m, e); }
    if (e.s.includes(s)) return false;
    e.s.push(s);
    return true;
  }

  private compile(objs: THREE.Object3D[]): void {
    const g = this.game, r = g.renderer;
    // A stand-in parent that lists the objects without adopting them (compile only walks children).
    const root = this.root;
    root.children = objs.map((o) => { const c = Object.create(o) as THREE.Object3D; c.children = []; return c; });
    const before = r.getRenderTarget();
    const post = g.post as unknown as { enabled?: boolean; sceneRT?: THREE.WebGLRenderTarget } | null;
    r.setRenderTarget(post?.enabled && post.sceneRT ? post.sceneRT : null);
    this.busy++;
    this.batches++;
    this.asked += objs.length;
    // compile() then our own readiness poll, not compileAsync(): three's poll reads `currentProgram.isReady()` and throws
    // (an uncaught page error, and `busy` stuck for good) when a material is disposed before its program is ready, as the
    // SpeedScan floors do when the lift leaves a floor (hunt, Dec 6). A material whose program is gone counts as done.
    let mats: Set<THREE.Material>;
    try { mats = r.compile(root, g.camera, g.scene) as Set<THREE.Material>; } catch { mats = new Set(); }
    r.setRenderTarget(before);
    root.children = [];
    const keys = objs.map((o) => ({ m: (o as THREE.Mesh).material, s: variant(o) }));
    const done = (): void => {
      this.busy--;
      for (const k of keys) for (const m of Array.isArray(k.m) ? k.m : [k.m]) this.done(m, k.s);
    };
    const poll = (): void => {
      try {
        for (const m of mats) {
          const prog = (r.properties.get(m) as { currentProgram?: { isReady?: () => boolean } }).currentProgram;
          if (!prog || !prog.isReady || prog.isReady()) mats.delete(m);
        }
      } catch { mats.clear(); }
      if (mats.size === 0) done(); else setTimeout(poll, 10);
    };
    poll();
  }
}
