// The town's utility poles and the wires between them, down one side of the streets (where they stand: poleData.ts).
//
// Two instanced meshes of poles, near and far, and one of wires: four or five draw calls wherever you stand. Every pole is
// one model with everything on it (a crossarm, a transformer can, a coil of spare cable, a stub of the old pole beside it, a
// conduit); a number on the instance says which of those it has, and the rest fold away to nothing. A wire is a ribbon that
// turns to face the camera, soft at its edges, and never gets thinner than a pixel, only fainter, so it does not shimmer; past a couple of
// hundred metres it is gone, and the pole with it a little farther out.

import * as THREE from 'three';
import type { Game } from '../core/game';
import type { Prop } from './collide';
import { groundAt } from './plan';
import { RNG } from '../core/util';
import { POLES } from './poleData';

const ARM = 1, SPIKE = 2, CAN = 4, COIL = 8, STUB = 16, PIPE = 32, CANS3 = 64;
const H = 11;
const WOOD = 0xffffff, STEEL = 0x9aa0a2, DARK = 0x17181a, PORC = 0x6d5a50;

interface Pole { x: number; y: number; z: number; h: number; k: number; lean: number; way: number; has: number; big: boolean; up: boolean; prop: Prop; wires: number[] }

/** Triangles with a paint, a place on the wood sheet (u < 0: plain metal) and the part they belong to. */
class Bits {
  p: number[] = []; n: number[] = []; c: number[] = []; uv: number[] = []; part: number[] = [];
  private col = new THREE.Color();
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, na: THREE.Vector3, nb: THREE.Vector3, nc: THREE.Vector3, hex: number, part: number, uv?: number[]): void {
    this.col.setHex(hex);
    for (const [v, m, i] of [[a, na, 0], [b, nb, 1], [c, nc, 2]] as const) { this.p.push(v.x, v.y, v.z); this.n.push(m.x, m.y, m.z); this.c.push(this.col.r, this.col.g, this.col.b); this.uv.push(uv ? uv[i * 2] : 0.985, uv ? uv[i * 2 + 1] : 0.5); this.part.push(part); }
  }
  /** A tapered tube from a to b. `wood`: the grain along it, `turns` of the sheet round it. */
  tube(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number, hex: number, part: number, wood = false, cap = true, seed = 0): void {
    const d = b.clone().sub(a), L = d.length(); d.divideScalar(L);
    const u = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), s = new THREE.Vector3().crossVectors(d, u).normalize(), t = new THREE.Vector3().crossVectors(d, s);
    const at = (q: THREE.Vector3, r: number, i: number): [THREE.Vector3, THREE.Vector3] => { const w = (i / sides) * Math.PI * 2, m = s.clone().multiplyScalar(Math.cos(w)).addScaledVector(t, Math.sin(w)); return [q.clone().addScaledVector(m, r), m]; };
    for (let i = 0; i < sides; i++) {
      const [p0, n0] = at(a, ra, i), [p1, n1] = at(a, ra, i + 1), [q0] = at(b, rb, i), [q1] = at(b, rb, i + 1);
      const u0 = (i / sides) * 0.94 + 0.01, u1 = ((i + 1) / sides) * 0.94 + 0.01, v0 = seed, v1 = seed + L / 5.5;
      this.tri(p0, q0, p1, n0, n0, n1, hex, part, wood ? [u0, v0, u0, v1, u1, v0] : undefined); this.tri(p1, q0, q1, n1, n0, n1, hex, part, wood ? [u1, v0, u0, v1, u1, v1] : undefined);
      if (cap) this.tri(b, q1, q0, d, d, d, wood ? 0xb9b2a6 : hex, part, wood ? [0.5, 0.5, 0.52, 0.5, 0.5, 0.52] : undefined);
    }
  }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, hex: number, part: number, wood = false): void {
    const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed(), p = g.getAttribute('position'), n = g.getAttribute('normal'), V = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(a as THREE.BufferAttribute, i);
    for (let i = 0; i < p.count; i += 3) {
      const v = [0, 1, 2].map((k) => V(p, i + k)), m = V(n, i), uv = wood ? v.flatMap((q) => [((sx > sz ? q.z + q.y : q.x + q.y) * 0.9 + 0.4) % 0.94, (sx > sz ? q.x : q.z) / 5.5 + 0.3]) : undefined, o = new THREE.Vector3(cx, cy, cz);
      this.tri(v[0].add(o), v[1].add(o), v[2].add(o), m, m, m, hex, part, uv);
    }
    g.dispose();
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    return g;
  }
}

/** Height of each wire on the pole, how far out (across the street), how thick and how much it sags over 35 m. */
const WIRES: readonly { y: number; out: number; r: number; sag: number; big: 0 | 1 | 2 }[] = [
  { y: 10.62, out: -1.0, r: 0.013, sag: 0.55, big: 1 }, { y: 10.62, out: 1.0, r: 0.013, sag: 0.55, big: 1 }, { y: 11.28, out: 0, r: 0.013, sag: 0.55, big: 2 },
  { y: 8.45, out: 0.16, r: 0.021, sag: 0.8, big: 2 }, { y: 7.0, out: 0.17, r: 0.032, sag: 0.95, big: 2 }, { y: 6.55, out: 0.17, r: 0.024, sag: 1.15, big: 2 }, { y: 6.25, out: 0.16, r: 0.017, sag: 0.85, big: 1 },
];

/** The pole, foot at 0, +z to the street, wires along x. */
function poleGeo(level: 'fine' | 'plain' | 'far'): THREE.BufferGeometry {
  const fine = level === 'fine', far = level === 'far';
  const b = new Bits(), V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z), n = fine ? 10 : 5;
  b.tube(V(0, -0.3, 0), V(0, H, 0), 0.165, 0.11, n, WOOD, 0, true, !far);
  // The crossarm on a through street: a beam, its two braces, an insulator at each end.
  b.box(0, 10.35, 0.15, 0.09, 0.12, 2.3, 0xd8d2c8, ARM, true);
  // The pin on top, for the middle wire.
  const pin = (x: number, y: number, z: number, part: number): void => { if (fine) { b.tube(V(x, y - 0.22, z), V(x, y - 0.08, z), 0.014, 0.014, 5, STEEL, part, false, false); b.tube(V(x, y - 0.1, z), V(x, y, z), 0.062, 0.03, 7, PORC, part); } else b.tube(V(x, y - 0.22, z), V(x, y, z), 0.05, 0.03, 4, PORC, part); };
  if (!far) { pin(0, 10.62, 1.0, ARM); pin(0, 10.62, -1.0, ARM); pin(0, 11.28, 0, 0); }
  if (fine) for (const s of [-1, 1]) b.tube(V(0.06, 9.75, 0.02), V(0.06, 10.3, s * 0.72 + 0.1), 0.014, 0.014, 4, STEEL, ARM, false, false);
  // Clamps for the wires that run along the pole's side.
  for (const w of WIRES) if (w.y < 9) { if (fine) b.box(0, w.y, 0.12, 0.1, 0.09, 0.14, DARK, 0); }
  // Transformer cans: one on the far side from the street, or three round a through street's pole.
  const can = (x: number, z: number, part: number): void => {
    // (From fifty metres a can is a grey drum a few pixels wide, and the insulators are not to be seen.)
    if (far) { b.tube(V(x, 8.72, z), V(x, 9.7, z), 0.24, 0.23, part === CAN ? 6 : 4, 0x8d9496, part); return; }
    const m = fine ? 12 : 6;
    b.tube(V(x, 8.75, z), V(x, 9.62, z), 0.235, 0.235, m, 0x8d9496, part, false, false); b.tube(V(x, 9.62, z), V(x, 9.7, z), 0.255, 0.16, m, 0x9fa6a8, part);
    if (fine) { b.tube(V(x, 8.7, z), V(x, 8.76, z), 0.18, 0.25, m, 0x7f8688, part, false, false); for (const q of [-0.09, 0.09]) b.tube(V(x + q, 9.66, z), V(x + q * 1.3, 9.92, z), 0.03, 0.02, 6, PORC, part); b.box(x * 0.5, 9.2, z * 0.5, x ? 0.2 : 0.07, 0.07, x ? 0.07 : 0.24, STEEL, part); b.tube(V(x, 9.9, z), V(0, 10.9, 0.05), 0.008, 0.008, 3, DARK, part, false, false); }
  };
  can(0, -0.4, CAN);
  can(0.38, -0.16, CANS3); can(-0.38, -0.16, CANS3); can(0, 0.42, CANS3);
  // Spare cable, hung in a long loop on the lowest line.
  if (fine) {
    const ring = 18, at = (i: number, r: number): THREE.Vector3 => { const a = (i / ring) * Math.PI * 2; return V(1.5 + Math.cos(a) * (0.62 + r) - 0.12 * Math.sin(a), 6.45 + Math.sin(a) * (0.2 + r * 0.5) - 0.1, 0.17 + 0.03 * Math.sin(a * 2)); };
    for (const r of [0, 0.045]) for (let i = 0; i < ring; i++) b.tube(at(i, r), at(i + 1, r), 0.017, 0.017, 4, DARK, COIL, false, false);
    b.box(0.72, 6.42, 0.17, 0.34, 0.15, 0.13, DARK, COIL);
    // A numbered tag, a strap, and the pipe a cable goes down in.
    b.box(0, 1.75, 0.156, 0.07, 0.16, 0.012, 0xb9bcb8, 0);
    b.tube(V(0.17, 0, 0.02), V(0.15, 5.6, 0.02), 0.04, 0.04, 6, 0x7d8285, PIPE); for (const y of [1.2, 3.2, 5.0]) b.box(0.1, y, 0.02, 0.2, 0.05, 0.12, STEEL, PIPE);
  }
  // What was left of the last pole when this one went up: sawn off and strapped to it.
  b.tube(V(-0.34, -0.3, -0.05), V(-0.3, 7.6, -0.03), 0.155, 0.125, fine ? 9 : 4, 0xd9d2c4, STUB, true, !far, 0.4);
  if (fine) for (const y of [2.6, 6.9]) b.box(-0.16, y, -0.02, 0.62, 0.06, 0.34, 0x5d6164, STUB);
  return b.build();
}

/** Weathered pine, drawn here: long grey-brown grain with checks in it. The last strip is plain white, for the metal. */
function woodSheet(): THREE.CanvasTexture {
  const W = 128, T = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = T;
  const c = cv.getContext('2d')!, r = new RNG(515);
  c.fillStyle = '#6f6a62'; c.fillRect(0, 0, W, T);
  for (let i = 0; i < 900; i++) {
    const x = r.range(0, W - 4), y = r.range(-80, T), l = r.range(40, 260), v = r.range(-1, 1), g = v < 0 ? [52, 48, 43] : [148, 143, 134];
    c.strokeStyle = `rgba(${g[0]},${g[1]},${g[2]},${r.range(0.05, 0.22)})`; c.lineWidth = r.range(0.5, 1.8);
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + r.range(-1.2, 1.2), y + l); c.stroke();
    if (y + l > T) { c.beginPath(); c.moveTo(x, y - T); c.lineTo(x, y + l - T); c.stroke(); }
  }
  for (let i = 0; i < 46; i++) { const x = r.range(2, W - 6), y = r.range(0, T - 120), l = r.range(20, 120); c.strokeStyle = `rgba(28,23,19,${r.range(0.45, 0.85)})`; c.lineWidth = r.range(0.6, 1.7); c.beginPath(); c.moveTo(x, y); c.lineTo(x + r.range(-1, 1), y + l); c.stroke(); }
  for (let i = 0; i < 240; i++) { c.fillStyle = `rgba(${r.next() < 0.5 ? '30,26,22' : '190,184,172'},${r.range(0.15, 0.5)})`; c.fillRect(r.range(0, W - 5), r.range(0, T), r.range(0.6, 1.8), r.range(0.8, 3)); }
  c.fillStyle = '#ffffff'; c.fillRect(W - 4, 0, 4, T);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

const MASK = 'attribute float aPart;\nattribute float aHas;\n', FOLD = '#include <begin_vertex>\n if ( aPart > 0.5 && mod( floor( aHas / aPart ), 2.0 ) < 0.5 ) transformed = vec3( 0.0, 1.0, 0.0 );';
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), A = new THREE.Vector3(), TILT = new THREE.Quaternion();

export class TownUtilities {
  private poles: Pole[] = [];
  private near: THREE.InstancedMesh; private far: THREE.InstancedMesh; private wires: THREE.Mesh;
  private nearHas: THREE.InstancedBufferAttribute; private farHas: THREE.InstancedBufferAttribute;
  private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private s: THREE.InstancedBufferAttribute;
  private spans: { i: number; j: number; big: boolean }[] = [];
  private lastX = 1e9; private lastZ = 1e9; private dirty = true;
  private uH = { value: 720 }; private uLim: { value: number };
  /** How far each goes, by preset: the near model, the far one, the wires. */
  private readonly R: { near: number; far: number; wire: number };

  constructor(private readonly game: Game, root: THREE.Object3D) {
    const low = game.quality.name === 'low' || game.quality.lean === true;
    this.R = low ? { near: 24, far: 190, wire: 85 } : { near: 48, far: 340, wire: 190 };
    const rng = new RNG(6107);
    for (const run of POLES) {
      let x = 0, z = 0; const first = this.poles.length, big = run[0] === 1;
      for (let i = 1; i + 1 < run.length; i += 2) {
        x += run[i] / 20; z += run[i + 1] / 20;
        const d = [rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next()], n = (i - 1) / 2;
        let has = big ? ARM : 0;
        if (n % 4 === 2) has |= big && d[0] < 0.4 ? CANS3 : CAN;
        if (d[1] < 0.3) has |= COIL;
        if (d[2] < 0.1) has |= STUB;
        if (d[3] < 0.12) has |= PIPE;
        const y = groundAt(x, z), prop = game.col.addProp(x, z, 0.2, y + 9, 'post', false);
        prop.hard = true;
        this.poles.push({ x, y, z, h: 0, k: 0.96 + d[4] * 0.07, lean: (d[5] - 0.5) * 0.045, way: d[4] * 6.28, has, big, up: true, prop, wires: [] });
      }
      // Each stands square to its wires: along the line from the one before to the one after.
      for (let i = first; i < this.poles.length; i++) {
        const p = this.poles[i], q = this.poles[Math.max(first, i - 1)], r = this.poles[Math.min(this.poles.length - 1, i + 1)];
        p.h = Math.atan2(-(r.z - q.z), r.x - q.x);
        // The street is on +z of it, or the pole is turned about.
        const zx = Math.sin(p.h), zz = Math.cos(p.h);
        if (!this.streetAt(p.x + zx * 2.2, p.z + zz * 2.2) && this.streetAt(p.x - zx * 2.2, p.z - zz * 2.2)) p.h += Math.PI;
        if (i > first) { this.poles[i - 1].wires.push(this.spans.length); p.wires.push(this.spans.length); this.spans.push({ i: i - 1, j: i, big }); }
      }
    }
    const map = woodSheet(), mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.86, metalness: 0 });
    mat.onBeforeCompile = (sh) => { sh.vertexShader = MASK + sh.vertexShader.replace('#include <begin_vertex>', FOLD); };
    mat.customProgramCacheKey = () => 'town-poles';
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (sh) => { sh.vertexShader = MASK + sh.vertexShader.replace('#include <begin_vertex>', FOLD); };
    depth.customProgramCacheKey = () => 'town-poles-depth';
    const make = (level: 'fine' | 'plain' | 'far', cap: number): [THREE.InstancedMesh, THREE.InstancedBufferAttribute] => {
      const fine = level === 'fine', g = poleGeo(level), has = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      g.setAttribute('aHas', has);
      const m = new THREE.InstancedMesh(g, mat, cap);
      m.name = level === 'far' ? 'poles-far' : 'poles-near'; m.count = 0; m.visible = false; m.frustumCulled = false; m.receiveShadow = fine; m.castShadow = fine && game.quality.shadows; m.customDepthMaterial = depth;
      root.add(m);
      return [m, has];
    };
    [this.near, this.nearHas] = make(low ? 'plain' : 'fine', 48); [this.far, this.farHas] = make('far', 160);

    // The wires: one ribbon, eight pieces long, an instance for each wire.
    const g = new THREE.InstancedBufferGeometry(), N = low ? 5 : 8, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= N; i++) pos.push(i / N, -1, 0, i / N, 1, 0);
    for (let i = 0; i < N; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const CAP = 512;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3); this.b = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3); this.s = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2);
    g.setAttribute('aA', this.a); g.setAttribute('aB', this.b); g.setAttribute('aS', this.s); g.instanceCount = 0;
    const wm = new THREE.MeshBasicMaterial({ color: 0x141517, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.uLim = { value: this.R.wire };
    wm.onBeforeCompile = (sh) => {
      sh.uniforms.uH = this.uH; sh.uniforms.uLim = this.uLim;
      sh.vertexShader = 'attribute vec3 aA;\nattribute vec3 aB;\nattribute vec2 aS;\nuniform float uH;\nuniform float uLim;\nvarying float vThin;\nvarying float vHalf;\nvarying float vAcross;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', `float wt = position.x;
          vec3 transformed = mix( aA, aB, wt ); transformed.y -= aS.x * 4.0 * wt * ( 1.0 - wt );
          vec3 wDir = aB - aA; wDir.y -= aS.x * 4.0 * ( 1.0 - 2.0 * wt );`)
        .replace('#include <project_vertex>', `vec4 mvPosition = viewMatrix * vec4( transformed, 1.0 );
          { vec3 td = ( viewMatrix * vec4( wDir, 0.0 ) ).xyz, side = cross( td, mvPosition.xyz );
            side /= max( length( side ), 1e-5 );
            float d = length( mvPosition.xyz ), px = 2.0 * max( -mvPosition.z, 0.1 ) / ( projectionMatrix[ 1 ][ 1 ] * uH ), rp = aS.y / px;
            vHalf = max( rp, 0.5 ); vAcross = position.y * ( vHalf + 0.5 );
            float w = ( vHalf + 0.5 ) * px;
            vThin = min( 1.0, rp * 2.3 ) * ( 1.0 - smoothstep( uLim * 0.62, uLim * 0.97, d ) );
            mvPosition.xyz += side * w * position.y; }
          gl_Position = projectionMatrix * mvPosition;`);
      sh.fragmentShader = 'varying float vThin;\nvarying float vHalf;\nvarying float vAcross;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= vThin * clamp( vHalf + 0.5 - abs( vAcross ), 0.0, 1.0 );');
    };
    wm.customProgramCacheKey = () => 'town-wires';
    this.wires = new THREE.Mesh(g, wm); this.wires.name = 'wires'; this.wires.frustumCulled = false; this.wires.visible = false; this.wires.renderOrder = 1;
    root.add(this.wires);

    // Hit hard enough, a pole goes over and its wires come down with it.
    const of = new Map(this.poles.map((p) => [p.prop, p])), earlier = game.col.onBreak;
    game.col.onBreak = (p, vx, vz, quiet) => {
      const q = of.get(p);
      if (q) { q.up = false; q.way = Math.atan2(vx, vz); this.dirty = true; }
      earlier?.(p, vx, vz, quiet);
    };
  }

  private streetAt(x: number, z: number): boolean { return this.game.plan.streets ? !this.game.plan.streets.clearOfRoads(x, z, 0) : false; }

  private matrix(p: Pole): THREE.Matrix4 {
    Q.setFromEuler(E.set(p.up ? Math.cos(p.way) * p.lean : 0, p.h, p.up ? Math.sin(p.way) * p.lean : 0));
    if (!p.up) Q.premultiply(TILT.setFromAxisAngle(A.set(Math.cos(p.way), 0, -Math.sin(p.way)), 1.52));
    return M.compose(P.set(p.x, p.y + (p.up ? 0 : 0.18), p.z), Q, S.setScalar(p.k));
  }

  /** Where a wire hangs on a pole. */
  private hook(p: Pole, y: number, out: number, flip: number): THREE.Vector3 { const m = this.matrix(p); return A.set(0, y, out * flip).applyMatrix4(m); }

  update(): void {
    const cam = this.game.camera.position, R = this.R;
    if (cam.z > -1000 + R.far) { this.near.visible = this.far.visible = this.wires.visible = false; this.lastX = 1e9; return; }
    this.game.renderer.getDrawingBufferSize(SIZE); this.uH.value = SIZE.y;
    if (!this.dirty && (cam.x - this.lastX) ** 2 + (cam.z - this.lastZ) ** 2 < 16) return;
    this.lastX = cam.x; this.lastZ = cam.z; this.dirty = false;
    let n = 0, f = 0, w = 0;
    const nr = R.near * R.near, fr = R.far * R.far, wr = (R.wire + 4) * (R.wire + 4);
    for (const p of this.poles) {
      const d = (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2;
      if (d < nr && n < 48) { this.matrix(p).toArray(this.near.instanceMatrix.array, n * 16); this.nearHas.array[n++] = p.has; }
      else if (d < fr && f < 160) { this.matrix(p).toArray(this.far.instanceMatrix.array, f * 16); this.farHas.array[f++] = p.has & ~COIL & ~PIPE; }
    }
    for (const s of this.spans) {
      const p = this.poles[s.i], q = this.poles[s.j];
      if (!p.up || !q.up) continue;
      // By the middle of the span: near enough, with the fade.
      const dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz), t = Math.max(0, Math.min(1, ((cam.x - p.x) * dx + (cam.z - p.z) * dz) / (L * L)));
      if ((p.x + dx * t - cam.x) ** 2 + (p.z + dz * t - cam.z) ** 2 > wr) continue;
      // The two poles may face opposite ways where a street's side changed: the wires keep to one hand.
      const turn = Math.cos(p.h - q.h) < 0 ? -1 : 1;
      for (const k of WIRES) {
        if (k.big === 1 && !s.big) continue;
        if (w >= 512) break;
        this.hook(p, k.y, k.out, 1).toArray(this.a.array, w * 3); this.hook(q, k.y, k.out, turn).toArray(this.b.array, w * 3);
        this.s.array[w * 2] = k.sag * (L / 35) ** 2 * (0.85 + 0.3 * ((s.i * 0.37 + k.y) % 1)); this.s.array[w * 2 + 1] = k.r; w++;
      }
    }
    this.near.count = n; this.near.visible = n > 0; this.far.count = f; this.far.visible = f > 0;
    this.near.instanceMatrix.needsUpdate = this.nearHas.needsUpdate = this.far.instanceMatrix.needsUpdate = this.farHas.needsUpdate = true;
    (this.wires.geometry as THREE.InstancedBufferGeometry).instanceCount = w; this.wires.visible = w > 0;
    this.a.needsUpdate = this.b.needsUpdate = this.s.needsUpdate = true;
  }

  /** For the checks: how many of everything. */
  info(): { poles: number; spans: number; near: number; far: number; wires: number } { return { poles: this.poles.length, spans: this.spans.length, near: this.near.count, far: this.far.count, wires: (this.wires.geometry as THREE.InstancedBufferGeometry).instanceCount }; }
}
const SIZE = new THREE.Vector2();
