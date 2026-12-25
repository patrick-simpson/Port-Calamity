// The modelled trees on Low, brought in while the game runs (core/extras.ts, the last thing Auto adds there). Low is built
// with simple trees, blobs on a trunk, and never fetches the models at the start. When a device has shown room to spare for
// a good while they are fetched, put together a little a frame, and then change places with the simple ones, tree by tree:
// out of the picture, or so far off that nobody sees it. Going back is the same, only quicker.

import * as THREE from 'three';
import type { Game } from '../core/game';
import { sendRange } from '../core/flip';
import { TreeField, loadFlora, floraEnv, type Planting } from './floraAssets';

/** One piece of a simple tree (its trunk, or one blob of its crown): the mesh it is in, and which one there. `of` is the tree. */
export interface StandIn { of: number; i: number; mesh: () => THREE.InstancedMesh | null }

/** A tree this far off may change though it is in the picture, m; how many change in a frame, and are looked at. */
const FAR = 240, SWAPS = 24, LOOK = 700;
/** Going back: seconds after which those in the picture go as well. */
const HURRY = 3;
const NOTHING = new Float32Array(16);

export class LiveTrees {
  /** The files could not be had: the simple trees stay. */
  failed = false;
  private field: TreeField | null = null;
  private asked = false;
  private pieces: { mesh: THREE.InstancedMesh; i: number }[][] = [];
  /** The simple trees' places as they were, by mesh. */
  private readonly was = new Map<THREE.InstancedMesh, Float32Array>();
  private readonly on: Uint8Array;
  private want = false;
  private wantAt = 0;
  private left = 0;
  private at = 0;
  private readonly p = new THREE.Vector3();
  private readonly d = new THREE.Vector3();

  constructor(private readonly game: Game, private readonly root: THREE.Object3D, private readonly plan: Planting, private readonly stand: StandIn[]) {
    this.on = new Uint8Array(plan.kind.length);
  }

  /** Every frame while they are wanted: fetches them, then builds a little. True when there is nothing left to do. */
  build(): boolean {
    if (this.failed) return true;
    if (!this.asked) {
      this.asked = true;
      void loadFlora(true).then((file) => {
        if (!file) { this.failed = true; return; }
        this.pieces = this.plan.kind.map(() => []);
        for (const s of this.stand) { const mesh = s.mesh(); if (mesh) this.pieces[s.of].push({ mesh, i: s.i }); }
        this.field = new TreeField(this.root, file, this.plan, this.game.quality.drawDist, this.on);
      });
    }
    return !!this.field && this.field.build(3);
  }

  /** All their meshes, to be drawn once ahead of time. */
  get meshes(): THREE.Mesh[] { return this.field?.meshes ?? []; }
  /** How many stand there now, for the tests. */
  get count(): number { return this.on.reduce((n, v) => n + v, 0); }

  show(on: boolean): void {
    if (on === this.want || !this.field) return;
    this.want = on;
    this.wantAt = performance.now();
    this.left = this.on.length;
  }

  update(cam: THREE.PerspectiveCamera, env: THREE.Texture | null): void {
    const f = this.field;
    if (!f || (!this.want && !this.left && f.idle)) return;
    floraEnv(env);
    if (this.left > 0 && this.change(cam)) f.refresh();
    f.drawDist = this.game.quality.drawDist;
    f.update(cam);
  }

  /** Some of the trees change over. True if any did. */
  private change(cam: THREE.PerspectiveCamera): boolean {
    const n = this.on.length, to = this.want ? 1 : 0, m = this.plan.m, p = cam.getWorldPosition(this.p), d = cam.getWorldDirection(this.d);
    const flat = Math.hypot(d.x, d.z), fx = d.x / (flat || 1), fz = d.z / (flat || 1);
    // Half the picture's width, and the width of a crown and its shadow. Looking steeply down or up, all of it may be in the picture.
    const half = Math.min(1.5, Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect) + 0.3), cos = Math.cos(half);
    const hurry = !this.want && performance.now() - this.wantAt > HURRY * 1000;
    const touched = new Set<THREE.InstancedMesh>();
    let did = 0;
    for (let k = 0; k < Math.min(LOOK, n) && did < SWAPS; k++) {
      const i = this.at = (this.at + 1) % n;
      if (this.on[i] === to) { this.left--; if (this.left <= 0) break; continue; }
      const x = m[i * 16 + 12] - p.x, z = m[i * 16 + 14] - p.z, r = Math.hypot(x, z);
      const seen = r < FAR && (flat < 0.55 || r < 16 || x * fx + z * fz > cos * r);
      if (seen && !hurry) { this.left = n; continue; }
      this.on[i] = to; did++; this.left = n;
      for (const q of this.pieces[i]) {
        const a = q.mesh.instanceMatrix.array as Float32Array;
        let old = this.was.get(q.mesh);
        if (!old) this.was.set(q.mesh, old = a.slice());
        a.set(to ? NOTHING : old.subarray(q.i * 16, q.i * 16 + 16), q.i * 16);
        touched.add(q.mesh);
      }
    }
    for (const q of touched) sendRange(q.instanceMatrix, q.instanceMatrix.array.length);
    return did > 0;
  }
}

/** The town's, once its woods are planted: Low only. */
export const liveTrees: { it: LiveTrees | null } = { it: null };
