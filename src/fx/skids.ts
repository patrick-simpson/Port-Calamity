// Rubber on the road. A ring of ribbon quads: while a tyre is sliding on something hard, each stretch it covers becomes
// one quad that shares its leading edge with the next, so a strip is continuous through a curve. The last quad always
// reaches to the tyre itself and is redrawn as it stretches, so a mark grows out from under the wheel and never in jumps.
// Both ends feather out over a metre or two.
//
// Marks stay for about five minutes and weather in the shader, from the time each was laid: nothing is rewritten to fade
// them. The ring is cut into chunks, each its own small mesh, so that laying a mark sends only that chunk to the GPU
// (a rewritten buffer is sent from its start, core/flip.ts) and streets out of view are not drawn.

import * as THREE from 'three';
import { flip } from '../core/flip';
import type { Game } from '../core/game';
import type { Vehicle } from '../core/api';
import { BRIDGE, WATER_Y, groundAt, terrainAt } from '../world/plan';
import { clamp01, smooth } from '../core/util';

/** Quads in a chunk, and chunks (fewer on q=low). */
const PER = 750, CHUNKS = 8, CHUNKS_LOW = 4;
/** Seconds until a mark is gone; it holds most of its strength for the first two thirds. */
const LIFE = 300;
/** Height above the surface; the depth bias in the shader and polygonOffset do the rest. */
const LIFT = 0.02;
/** Metres a mark takes to come up to strength and to feather out. */
const FEATHER = 1.8;
/** Quads remembered per strip, to feather its end. */
const TAIL = 8;

const VS = /* glsl */ `
attribute vec4 aM;   // 0..1 across the strip, alpha, when it was laid, metres along the strip
uniform float uNow;
varying vec4 vM;
varying float vDist;
void main() {
  float t = (uNow - aM.z) / ${LIFE}.0;
  float k = aM.z > 0.0 ? (1.0 - 0.25 * clamp(t, 0.0, 1.0)) * (1.0 - smoothstep(0.62, 1.0, t)) : 0.0;
  vM = vec4(aM.x, aM.y * k, aM.w, 0.0);
  vec4 mv = viewMatrix * vec4(position, 1.0);
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
  // A hair nearer than the road at any distance, so the two never fight.
  gl_Position.z -= 0.00004 * gl_Position.w;
}`;

const FS = /* glsl */ `
uniform vec3 fogColor;
uniform float fogDensity;
uniform vec3 uTint;
varying vec4 vM;
varying float vDist;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float u = vM.x, w = fwidth(u);
  // Soft shoulders, never narrower than a pixel; four tread ribs and streaks drawn out along the road, which melt into
  // their own average before they are too small to draw.
  float edge = smoothstep(0.0, 0.2 + w, u) * smoothstep(0.0, 0.2 + w, 1.0 - u);
  float fine = 1.0 - smoothstep(0.04, 0.16, w);
  float rib = 0.9 + 0.1 * cos(u * 25.13) * fine;
  float streak = mix(0.86, 0.7 + 0.32 * noise(vec2(u * 9.0, vM.z * 1.3)), fine);
  float patchy = 0.86 + 0.14 * noise(vec2(3.0, vM.z * 0.45));
  float a = vM.y * edge * rib * streak * patchy;
  if (a < 0.004) discard;
  float fogF = 1.0 - exp(-fogDensity * fogDensity * vDist * vDist);
  gl_FragColor = vec4(mix(uTint, fogColor, fogF), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** One tyre's strip in progress. */
interface Strip {
  on: boolean;
  /** False until the first quad is laid: there is no direction of travel to square the edge to yet. */
  edge: boolean;
  /** Wheel centre at the last finished edge, and metres laid up to it. */
  cx: number; cz: number; run: number;
  /** The last finished edge: left point, right point, alpha. */
  lx: number; ly: number; lz: number; rx: number; ry: number; rz: number;
  a: number;
  /** The quad still growing under the tyre (-1: none), and the last few finished ones with their birth times. */
  seg: number;
  tail: number[]; tailBorn: number[];
}
const strip = (): Strip => ({ on: false, edge: false, cx: 0, cz: 0, run: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, a: 0, seg: -1, tail: [], tailBorn: [] });

/** One stretch of the ring: its own mesh, its own buffers, its own bounds. */
interface Chunk { pos: Float32Array; m: Float32Array; aPos: THREE.BufferAttribute; aM: THREE.BufferAttribute; mesh: THREE.Mesh; box: THREE.Box3; until: number }

export class Skids {
  private readonly chunks: Chunk[] = [];
  private readonly segs: number;
  private readonly now = { value: 0 };
  private readonly cars = new WeakMap<Vehicle, Strip[]>();
  private head = 0;

  constructor(private game: Game) {
    const n = game.quality.name === 'low' ? CHUNKS_LOW : CHUNKS;
    this.segs = n * PER;
    const idx = new Uint16Array(PER * 6);
    for (let i = 0; i < PER; i++) {
      const v = i * 4, o = i * 6;
      idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2; idx[o + 3] = v + 2; idx[o + 4] = v + 1; idx[o + 5] = v + 3;
    }
    const index = new THREE.BufferAttribute(idx, 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTint: { value: new THREE.Color(0.011, 0.011, 0.012) }, uNow: this.now },
      vertexShader: VS, fragmentShader: FS, fog: true,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    for (let c = 0; c < n; c++) {
      const pos = new Float32Array(PER * 12), m = new Float32Array(PER * 16), geo = new THREE.BufferGeometry();
      for (let i = 0; i < PER; i++) m[i * 16 + 4] = m[i * 16 + 12] = 1;
      const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), aM = new THREE.BufferAttribute(m, 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', aPos); geo.setAttribute('aM', aM);
      flip.geo(geo, 'position'); flip.geo(geo, 'aM');
      geo.setIndex(index);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      // Over the road and its paint, under every car's blob shadow, glow and smoke.
      mesh.renderOrder = 3;
      mesh.visible = false;
      game.scene.add(mesh);
      this.chunks.push({ pos, m, aPos, aM, mesh, box: new THREE.Box3(), until: 0 });
    }
  }

  /** Segments currently showing. Walks the ring: for tests, not for every frame. */
  get count(): number {
    let n = 0;
    for (const c of this.chunks) if (c.mesh.visible) for (let i = 0; i < PER; i++) { const b = c.m[i * 16 + 2]; if (b > 0 && this.game.time - b < LIFE) n++; }
    return n;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const g = this.game, cam = g.camera.position, list = g.vehicles.list, now = this.now.value = g.time;
    const wet = 1 - 0.5 * g.sky.wet;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      const dx = v.x - cam.x, dz = v.z - cam.z;
      let st = this.cars.get(v);
      const v2 = v.vx * v.vx + v.vz * v.vz;
      const sliding = v.onGround && !v.sunk && v.slip > 0.33 && v2 > 6 && v.y > WATER_Y && dx * dx + dz * dz < 40000 && !this.soft(v);
      if (!sliding) {
        if (st) for (const s of st) this.end(s);
        continue;
      }
      if (!st) { st = [strip(), strip(), strip(), strip()]; this.cars.set(v, st); }
      const s = Math.sin(v.h), c = Math.cos(v.h), sp = v.spec, half = sp.wheelbase * 0.5, ht = sp.track * 0.5, speed = Math.sqrt(v2);
      const rear = 0.86 * clamp01((v.slip - 0.26) * 2.4) * wet;
      // Well round in a slide the front tyres are scrubbing sideways too.
      const over = Math.abs(v.vx * c - v.vz * s) / speed;
      const front = sp.track > 0 && v.spec.wheelbase > 1.8 ? 0.62 * clamp01((over - 0.38) * 3) * clamp01((v.slip - 0.4) * 2.5) * wet : 0;
      // A quad every 0.3 m at a crawl, 0.7 m at 45 mph.
      const gap = 0.3 + speed * 0.02;
      for (let w = 0; w < 4; w++) {
        const side = w & 1 ? -1 : 1, a = w < 2 ? rear : front, fb = w < 2 ? -half : half;
        if (a < 0.03 && w > 1) { this.end(st[w]); continue; }
        this.lay(st[w], v.x + s * fb + c * ht * side, v.z + c * fb - s * ht * side, v.y, s, c, sp.wheelW, a, gap, now);
      }
    }
    for (const c of this.chunks) if (c.mesh.visible && now > c.until) c.mesh.visible = false;
  }

  /** Sand and turf take ruts, not rubber. Same test the physics uses for soft ground. */
  private soft(v: Vehicle): boolean {
    return (v.x < -610 || v.x > 610 || v.z < -440 || v.z > 410)
      && !(v.z < -430 && Math.abs(v.x - BRIDGE.x) <= BRIDGE.hw + 2) && Math.abs(v.y - terrainAt(v.x, v.z)) < 0.05;
  }

  private lay(st: Strip, x: number, z: number, carY: number, sh: number, ch: number, wheelW: number, alpha: number, gap: number, now: number): void {
    if (!st.on) { st.on = true; st.edge = false; st.cx = x; st.cz = z; st.run = 0; st.a = 0; st.seg = -1; st.tail.length = st.tailBorn.length = 0; return; }
    const dx = x - st.cx, dz = z - st.cz, d2 = dx * dx + dz * dz;
    // Too short to have a direction yet.
    if (d2 < 0.0064) return;
    // Meters in one frame is a teleport, not a slide.
    if (d2 > 16) { this.end(st); return; }
    const d = Math.sqrt(d2), ux = dx / d, uz = dz / d;
    // A tire sliding sideways paints the length of its contact patch; one sliding straight on paints its width.
    const along = Math.abs(ux * sh + uz * ch);
    const hw = 0.5 * (wheelW * along + 0.21 * (1 - along)) + 0.012;
    const px = uz * hw, pz = -ux * hw;
    if (!st.edge) {
      // The strip's first edge, square to the first stretch of travel, at zero alpha so it feathers in.
      st.lx = st.cx + px; st.lz = st.cz + pz; st.ly = this.height(st.lx, st.lz, carY);
      st.rx = st.cx - px; st.rz = st.cz - pz; st.ry = this.height(st.rx, st.rz, carY);
      st.edge = true;
    }
    if (st.seg < 0) { st.seg = this.head; this.head = st.seg + 1 === this.segs ? 0 : st.seg + 1; }
    const run = st.run + d;
    // How dark it is follows the slide smoothly along the road, and comes up from nothing at the start.
    const a = Math.min(smooth(run / FEATHER), 1) * (st.a + (alpha - st.a) * Math.min(1, d / 0.9));
    const nlx = x + px, nlz = z + pz, nly = this.height(nlx, nlz, carY);
    const nrx = x - px, nrz = z - pz, nry = this.height(nrx, nrz, carY);

    const k = Math.floor(st.seg / PER), c = this.chunks[k], j = st.seg - k * PER, p = c.pos, m = c.m, o = j * 12, q = j * 16;
    p[o] = st.lx; p[o + 1] = st.ly; p[o + 2] = st.lz; p[o + 3] = st.rx; p[o + 4] = st.ry; p[o + 5] = st.rz;
    p[o + 6] = nlx; p[o + 7] = nly; p[o + 8] = nlz; p[o + 9] = nrx; p[o + 10] = nry; p[o + 11] = nrz;
    const t = now + 1e-3, a0 = Math.min(smooth(st.run / FEATHER), 1) * st.a;
    m[q + 1] = m[q + 5] = a0; m[q + 9] = m[q + 13] = a;
    m[q + 2] = m[q + 6] = m[q + 10] = m[q + 14] = t;
    m[q + 3] = m[q + 7] = st.run; m[q + 11] = m[q + 15] = run;
    c.aPos.addUpdateRange(o, 12); c.aPos.needsUpdate = true;
    this.touch(c, j);
    const box = c.box, sph = (c.mesh.geometry.boundingSphere as THREE.Sphere);
    if (!c.mesh.visible) box.makeEmpty();
    for (let e = 0; e < 12; e += 3) {
      const X = p[o + e], Y = p[o + e + 1], Z = p[o + e + 2];
      if (X < box.min.x) box.min.x = X; if (X > box.max.x) box.max.x = X;
      if (Y < box.min.y) box.min.y = Y; if (Y > box.max.y) box.max.y = Y;
      if (Z < box.min.z) box.min.z = Z; if (Z > box.max.z) box.max.z = Z;
    }
    box.getBoundingSphere(sph);
    c.until = now + LIFE;
    c.mesh.visible = true;

    if (d < gap) return;
    // Long enough: finished, and the next one starts at its leading edge.
    st.lx = nlx; st.ly = nly; st.lz = nlz; st.rx = nrx; st.ry = nry; st.rz = nrz;
    st.cx = x; st.cz = z; st.a += (alpha - st.a) * Math.min(1, d / 0.9); st.run = run;
    st.tail.push(st.seg); st.tailBorn.push(m[q + 2]);
    if (st.tail.length > TAIL) { st.tail.shift(); st.tailBorn.shift(); }
    st.seg = -1;
  }

  private touch(c: Chunk, j: number): void { c.aM.addUpdateRange(j * 16, 16); c.aM.needsUpdate = true; }

  /** The surface under a point, unless that is a different level from the one the car is on (under the bridge, beside a deck). */
  private height(x: number, z: number, carY: number): number {
    const gy = groundAt(x, z);
    return (Math.abs(gy - carY) < 0.4 ? gy : carY) + LIFT;
  }

  /** Close a strip: its last couple of metres feather out instead of stopping square. */
  private end(st: Strip): void {
    if (!st.on) return;
    st.on = false; st.edge = false;
    if (st.seg >= 0) { const k = Math.floor(st.seg / PER), c = this.chunks[k]; st.tail.push(st.seg); st.tailBorn.push(c.m[(st.seg - k * PER) * 16 + 2]); st.seg = -1; }
    let stop = -1;
    for (let i = st.tail.length - 1; i >= 0; i--) {
      const s = st.tail[i], k = Math.floor(s / PER), c = this.chunks[k], j = s - k * PER, m = c.m, q = j * 16;
      if (m[q + 2] !== st.tailBorn[i]) break;
      if (stop < 0) stop = m[q + 11];
      const f0 = smooth((stop - m[q + 3]) / FEATHER), f1 = smooth((stop - m[q + 11]) / FEATHER);
      if (f1 >= 1) break;
      m[q + 1] *= f0; m[q + 5] *= f0; m[q + 9] *= f1; m[q + 13] *= f1;
      this.touch(c, j);
    }
    st.tail.length = st.tailBorn.length = 0;
  }
}
