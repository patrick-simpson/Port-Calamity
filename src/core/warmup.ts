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
import { lightUniforms } from './uniforms';
import { forDraw, forgetShapes, shapeFor, watchShapes } from './variants';

const EVERY_MS = 1000;
/** How many frames a drawOnce() stand-in stays in the scene. */
const ONCE_FRAMES = 3;
/** Once the game is being played: objects looked at a frame by the scan, and objects sent for compiling a frame. */
const LOOK = 260, SEND = 2;
/** The longest a thing nobody has seen yet is kept back while its shader is made, ms; and a stand-in, frames. */
const HOLD_MS = 3000, ONCE_WAIT = 240;
/** The same for a thing further off than this, m: the far shore's buildings come in while most players are still on the island, and nobody misses them. */
const FAR_M = 500, FAR_HOLD_MS = 30000;
/**
 * Behind the title card: objects sent for compiling at a time and the main-thread time a frame for it, ms; new shaders let
 * into the picture a frame (each one's first draw costs); the longest one is waited for; and pictures sent, ms a frame.
 */
const OPEN_SEND = 6, OPEN_MS = 50, OPEN_IN = 24, OPEN_HOLD_MS = 8000, OPEN_TX_MS = 8;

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

/** Drawn in two passes: three turns `side` round for each, so while one is being drawn it does not say so itself. */
const twos = new WeakSet<THREE.Material>();
const twoPass = (m: THREE.Material): boolean => {
  if (!m.transparent || m.forceSinglePass) return false;
  if (m.side === THREE.DoubleSide) { twos.add(m); return true; }
  return twos.has(m);
};

/**
 * A see-through, double-sided, unlit material that does not write depth looks the same drawn in one pass as in three's
 * two (back faces, then front): its layers are one colour, and alpha blending of equal layers does not depend on
 * order. One pass halves its draws and stops three re-resolving its program twice per draw (the side flip bumps
 * needsUpdate). Glow beams, rings and cards are like this; lit glass keeps its two passes.
 */
function single(m: THREE.Material): void {
  if (twoPass(m) && !m.depthWrite && (m as THREE.MeshBasicMaterial).isMeshBasicMaterial) m.forceSinglePass = true;
}

/** By object id: the material (its id, plus one) the gate below last let it through with. Kept here and not on the objects, which three reads faster when they are all alike. */
let passed = new Int32Array(16384);
function letThrough(o: THREE.Object3D, m: THREE.Material): void {
  if (o.id >= passed.length) { const a = new Int32Array(Math.max(passed.length * 2, o.id + 1)); a.set(passed); passed = a; }
  passed[o.id] = m.id + 1;
}
interface Held { o: THREE.Object3D; m: THREE.Material; s: number; since: number; sent: boolean; v: number; tx: THREE.Texture[] }

export class ShaderWarmup {
  private seen = new WeakMap<THREE.Material, { v: number; s: number[] }>();
  /** Materials whose programs are made: the version they were made for, and the variants. */
  private made = new WeakMap<THREE.Material, { v: number; s: number[] }>();
  private readonly root = new THREE.Object3D();
  /** Found by the scan, waiting to be sent for compiling. */
  private readonly list: THREE.Object3D[] = [];
  /** The scan's place in the scene: what is still to be looked at. */
  private readonly todo: THREE.Object3D[] = [];
  private readonly held: Held[] = [];
  /** By object id: the material (its id, plus one) it is waiting at the gate with, so that asking again costs nothing. */
  private waits = new Int32Array(16384);
  /** The game's own loop has begun (Game.run), and it is still drawing behind the title card (until boot.ts says it may lift). */
  began = false;
  opening = false;
  /** Things are being drawn ahead of time, out of the picture (core/extras.ts): nothing waits at the gate. */
  free = false;
  private readonly ok: boolean;
  private busy = 0;
  private next = 0;
  private scans = 0;
  /** For the tests: programs asked for so far, batches sent, first appearances kept back until their shader was made, and those that ran out of time. */
  asked = 0;
  batches = 0;
  kept = 0;
  late = 0;
  /** What core/variants.ts keeps for materials and for shapes (to measure them: ?forms=0 has neither). */
  forms = true;
  shapes = true;
  /** Main-thread time spent here, ms. */
  ms = 0;

  constructor(private readonly game: Game) {
    let on = false;
    const qs = new URLSearchParams(location.search);
    try { on = !!game.renderer.getContext().getExtension('KHR_parallel_shader_compile') && qs.get('warm') !== '0'; } catch { /* no context */ }
    this.ok = on;
    const light = qs.get('uniforms') !== '0';
    if (light) lightUniforms(game.renderer);
    // The browser can take the graphics card away and give it back (its driver restarted, a phone slept). Every shader is
    // gone then and three starts new lists (it was listening first), so what is noted here about shaders made is no longer true.
    game.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.seen = new WeakMap(); this.made = new WeakMap(); this.asking = new WeakMap();
      this.own.length = 0;
      forgetShapes();
      if (light) lightUniforms(game.renderer);
      this.flush();
    });
    this.gate(on && qs.get('gate') !== '0', qs.get('forms') !== '0');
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
   * been on screen is always drawn. Nothing waits under the title card, and nothing waits longer than HOLD_MS
   * (FAR_HOLD_MS while it is a long way off).
   */
  private gate(on: boolean, forms: boolean): void {
    const r = this.game.renderer, draw = r.renderBufferDirect;
    this.forms = this.shapes = forms;
    if (forms) watchShapes(r.getContext() as WebGL2RenderingContext);
    r.renderBufferDirect = (cam, scene, geo, mat, o, group): void => {
      // (Shadows ahead of time too with the one shader the town will use for each form: three's own notes about its one shadow
      // material do not say which side it was made for, so a two-sided wall could be drawn with the one-sided shader, and its own was not made.)
      if (this.free) { draw.call(r, cam, scene, geo, this.forms && (mat as THREE.MeshDepthMaterial).isMeshDepthMaterial ? forDraw(r, mat, o) : mat, o, group); return; }
      const own = (mat as THREE.MeshDepthMaterial).isMeshDepthMaterial || (mat as THREE.ShaderMaterial).isShaderMaterial;
      if (on && !own && (passed[o.id] !== mat.id + 1 || (this.opening && this.changed(o, mat))) && !this.pass(o, mat)) return;
      const m = this.forms ? forDraw(r, mat, o) : mat;
      if (on && own && this.drawing && this.live() && (this.open || (mat as THREE.MeshDepthMaterial).isMeshDepthMaterial) && !this.ready(m, o, cam, scene as THREE.Scene | null)) return;
      draw.call(r, cam, scene, this.shapes ? shapeFor(geo, o) : geo, m, o, group);
    };
  }

  private pass(o: THREE.Object3D, m: THREE.Material): boolean {
    // (Behind the title card what has been drawn may still go missing for a frame or two: a car whose own pictures have just come in.)
    if (passed[o.id] && !this.open) { letThrough(o, m); return true; }
    const s = variant(o);
    if (!this.live()) { letThrough(o, m); this.done(m, s, m.version); return true; }
    if (this.isMade(m, s) && !this.open) { letThrough(o, m); return true; }
    if (this.waits[o.id] === m.id + 1) return false;
    for (const h of this.held) if (h.o === o && h.m === m) return false;
    if (o.id >= this.waits.length) { const a = new Int32Array(Math.max(this.waits.length * 2, o.id + 1)); a.set(this.waits); this.waits = a; }
    this.waits[o.id] = m.id + 1;
    this.kept++;
    this.held.push({ o, m, s, since: performance.now(), sent: false, v: m.version, tx: this.pictures(m) });
    return false;
  }

  /**
   * The same for what is not an object's own material: shadows (a handful of shaders), and behind the title card the full-screen passes.
   * Only while the game draws its frame: a picture made once, for keeping (the sky's reflection), cannot be left out.
   */
  private ready(m: THREE.Material, o: THREE.Object3D, cam: THREE.Camera, scene: THREE.Scene | null): boolean {
    const r = this.game.renderer, prog = (r.properties.get(m) as { currentProgram?: { isReady?: () => boolean } }).currentProgram;
    if (prog && (!prog.isReady || prog.isReady())) return true;
    const now = performance.now(), since = this.asking.get(m);
    // Asked for long ago and still not here: it is drawn all the same and made there and then, so that nothing stays away for good.
    if (since !== undefined && now - since > (this.open ? OPEN_HOLD_MS : HOLD_MS)) return true;
    this.unready = true;
    if (!prog && since === undefined) { this.asking.set(m, now); this.own.push({ m, o, cam, scene, rt: r.getRenderTarget() }); }
    return false;
  }
  private readonly own: { m: THREE.Material; o: THREE.Object3D; cam: THREE.Camera; scene: THREE.Scene | null; rt: THREE.WebGLRenderTarget | null }[] = [];
  /** When each was first asked for. */
  private asking = new WeakMap<THREE.Material, number>();
  private drawing = false;
  private unready = false;
  /** Round the game's frame (Game.render). */
  frame(on: boolean): void { if (on) this.unready = false; this.drawing = on; }

  /** Send for the shaders of shadows and full-screen passes, each with the scene and the target it was met with: they are part of what tells shaders apart. */
  private sendOwn(): void {
    const r = this.game.renderer, before = r.getRenderTarget();
    for (const w of this.own.splice(0)) {
      const c = Object.create(w.o) as THREE.Mesh, scene = w.scene ?? this.game.scene, fog = scene.fog;
      c.children = []; c.material = w.m;
      this.root.children = [c];
      // Shadows know no haze.
      if (!w.scene) scene.fog = null;
      r.setRenderTarget(w.rt);
      try { r.compile(this.root, w.cam, scene); } catch { /* made when it is drawn, then */ }
      scene.fog = fog;
    }
    this.root.children = [];
    r.setRenderTarget(before);
  }

  /** Real frames are being drawn and first appearances wait: in play, and behind the title card. Tests stepping by hand draw everything at once. */
  private live(): boolean { return !this.game.frozen && (this.game.state === 'play' || (this.began && this.game.state === 'title')); }
  private get open(): boolean { return this.opening && this.game.state === 'title' && !this.game.frozen; }

  /**
   * Behind the title card: true once everything the first frames wanted has its shader and its pictures and is in the
   * picture. Until Dec 23 the first frame made every shader itself, one after another, each waited for: 2.5 to 7 s with
   * the page standing still. Asked for together, the browser's own threads make several at a time while the page goes on.
   */
  get settled(): boolean { return !this.ok || !this.live() || (this.held.length === 0 && this.list.length === 0 && this.todo.length === 0 && this.busy === 0 && upload.length === 0 && !this.unready && this.own.length === 0 && this.frames > 2); }
  private frames = 0;

  private done(m: THREE.Material, s: number, v: number): void {
    const a = this.made.get(m);
    if (!a || a.v !== v) this.made.set(m, { v, s: [s] }); else if (!a.s.includes(s)) a.s.push(s);
  }
  private isMade(m: THREE.Material, s: number): boolean {
    const a = this.made.get(m);
    return !!a && (a.v === m.version || twoPass(m)) && a.s.includes(s);
  }
  /** Behind the title card: something already in the picture whose material has been given a new shader since (the cars, when their pictures and the street's reflection come in). */
  private changed(o: THREE.Object3D, m: THREE.Material): boolean {
    if (!this.open || twoPass(m)) return false;
    const a = this.made.get(m);
    return !!a && a.v !== m.version && !this.isMade(m, variant(o));
  }

  /** The material's pictures that are here but not yet on the graphics card, put on the list to go up one a frame. */
  private pictures(m: THREE.Material): THREE.Texture[] {
    const out: THREE.Texture[] = [];
    for (const v of Object.values(m)) {
      const t = v as THREE.Texture | null;
      if (!t?.isTexture || !t.image || t.version === 0 || (t as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) continue;
      if ((this.game.renderer.properties.get(t) as { __version?: number }).__version === t.version) continue;
      out.push(t);
      const i = upload.indexOf(t);
      if (i > 0) upload.splice(i, 1);
      if (i !== 0) upload.unshift(t);
    }
    return out;
  }

  /** Those waiting at the gate: sent for, and let through when they are ready. */
  private letIn(now: number): void {
    const H = this.held, open = this.open;
    const quiet = this.busy === 0 && this.list.length === 0;
    let send: Held[] | null = null, room = open ? OPEN_IN : 1e9;
    for (let i = H.length - 1; i >= 0; i--) {
      const h = H[i];
      // One of a kind is sent, not every tree and lamp that shares the shader.
      if (!h.sent) { h.sent = true; if (!open || this.fresh(h.m, h.s)) (send ??= []).push(h); }
      // Changed while it waited (its pictures came in): the shader it was sent for is not the one it wants now.
      else if (h.v !== h.m.version && !twoPass(h.m)) { h.v = h.m.version; if (!open || this.fresh(h.m, h.s)) (send ??= []).push(h); }
      // Nothing is being made any more, so nothing is coming for it.
      else if (quiet && !this.isMade(h.m, h.s)) this.done(h.m, h.s, h.m.version);
      const waited = now - h.since, late = waited > (open ? OPEN_HOLD_MS : HOLD_MS) && (open || waited > FAR_HOLD_MS || !this.far(h.o));
      if (late || (this.isMade(h.m, h.s) && !h.tx.some((t) => upload.includes(t)))) {
        const first = !this.shown.has(h.m);
        if (first && room <= 0) continue;
        if (first) { room--; this.shown.add(h.m); }
        if (late) this.late++;
        this.waits[h.o.id] = 0;
        letThrough(h.o, h.m);
        H.splice(i, 1);
      }
    }
    if (send) { if (open) this.list.unshift(...send.map((h) => h.o)); else this.compile(send.map((h) => h.o)); }
  }

  /** Materials that have been let into the picture. */
  private readonly shown = new WeakSet<THREE.Material>();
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
    // One picture a frame; behind the title card as many as fit in a few milliseconds.
    const open = this.open, tx0 = performance.now();
    while (upload.length) {
      const tx = upload.shift() as THREE.Texture;
      if (!tx.image || tx.version === 0 || (tx as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) continue;
      if ((this.game.renderer.properties.get(tx) as { __version?: number }).__version === tx.version) continue;
      try { this.game.renderer.initTexture(tx); } catch { /* not uploadable yet */ }
      if (!open || performance.now() - tx0 > OPEN_TX_MS) break;
    }
    if (stand.length) pending.push(stand.shift() as THREE.Object3D);
    if (primed) { primed = false; this.next = 0; }
    if (!this.ok) return;
    const t0 = performance.now();
    if (this.held.length) this.letIn(t0);
    this.scan(t0);
    if (this.own.length) this.sendOwn();
    if (open) {
      this.frames++;
      while (this.list.length && performance.now() - t0 < OPEN_MS) this.compile(this.list.splice(0, OPEN_SEND));
    } else if (this.list.length && this.busy === 0 && (this.began || this.game.state !== 'title' || this.game.frozen)) this.compile(this.list.splice(0, this.live() ? SEND : this.list.length));
    this.ms += performance.now() - t0;
  }

  /** By where it stands: something built around the middle of the map counts as near. */
  private far(o: THREE.Object3D): boolean {
    const e = o.matrixWorld.elements, c = this.game.camera.matrixWorld.elements;
    return (e[12] || e[14]) !== 0 && Math.hypot(e[12] - c[12], e[14] - c[14]) > FAR_M;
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
    let n = this.live() && !this.open ? LOOK : 1e9;
    while (todo.length && n-- > 0) {
      const o = todo.pop() as THREE.Object3D, c = o.children;
      for (let i = c.length - 1; i >= 0; i--) todo.push(c[i]);
      const m = (o as THREE.Mesh).material;
      if (!m || !((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite)) continue;
      // One material on a plain mesh and an instanced one, or on geometries with and without vertex alpha, needs a
      // program for each: the variants of each material are told apart by what of the object goes into the key.
      const s = variant(o);
      let fresh = false;
      if (Array.isArray(m)) for (const x of m) { single(x); if (this.fresh(x, s)) fresh = true; } else { single(m); fresh = this.fresh(m, s); }
      if (!fresh) continue;
      this.list.push(o);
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
    const keys: { m: THREE.Material; s: number; v: number }[] = [];
    for (const o of objs) { const m = (o as THREE.Mesh).material; for (const x of Array.isArray(m) ? m : [m]) keys.push({ m: x, s: variant(o), v: x.version }); }
    // Each is let go as soon as it is ready, not with the last of its batch.
    const done = (): void => {
      for (let i = keys.length - 1; i >= 0; i--) if (!mats.has(keys[i].m)) { this.done(keys[i].m, keys[i].s, keys[i].v); keys.splice(i, 1); }
      if (mats.size === 0) this.busy--;
    };
    const poll = (): void => {
      try {
        for (const m of mats) {
          const prog = (r.properties.get(m) as { currentProgram?: { isReady?: () => boolean } }).currentProgram;
          if (!prog || !prog.isReady || prog.isReady()) mats.delete(m);
        }
      } catch { mats.clear(); }
      done();
      if (mats.size > 0) setTimeout(poll, 10);
    };
    poll();
  }
}
