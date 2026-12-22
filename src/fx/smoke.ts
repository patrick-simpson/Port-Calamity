// Tyre smoke, road spray and dirt off the wheels, drawn as one lit body and not as separate cards (high and medium).
//
// Each wheel lays puffs close together along its own path. They are not drawn into the picture. They go, sorted far to
// near, into a small pair of off-screen targets that hold what the cloud is made of at each pixel: which way its surface
// faces, how much smoke there is, how far off it is, its colour, and how much open air is above it. One quad then lights
// that whole surface at once: the sun on one side, the sky on top, a shaded belly, a shadow marched through the smoke
// toward the sun, and light coming through the thin edges. So there are no card edges to see and nothing to flicker when
// two puffs change places, and the many overlapping layers are paid for at a quarter of the pixels and with no
// multisampling (the old puffs were blended straight into the multisampled picture).
//
// The quad carries the cloud's own depth (gl_FragDepth), so cars, posts and people in front of it cut it cleanly this
// very frame; and it thins out softly where it meets the road or a car, from last frame's depth (see particles.ts).
//
// Order in a frame: step() with the simulation; pack() when the camera is final; draw() before the scene is drawn.

import * as THREE from 'three';
import { flip, sendRange } from '../core/flip';
import { clamp01, noise2 } from '../core/util';

const CELL = 128;
/** What a puff is made of. */
export const RUBBER = 0, SPRAY = 1, SAND = 2, TURF = 3, SNOW = 4;
/** Albedo: how pale it is, and how far it goes from grey toward the soil's brown (below 0: toward snow, which is lit its own way). */
const TONE = [0.8, 0.8, 0.86, 0.4, 0.95], TINT = [0, 0, 0.62, 1, -1];

/** A lumpy ball of smoke, four of them: red, green = which way its surface faces, blue = thickness, alpha = open air in the folds. */
function paintPuffs(): THREE.DataTexture {
  const N = CELL * 2, d = new Uint8Array(N * N * 4);
  let seed = 40961;
  const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const h = new Float32Array(CELL * CELL), low = new Float32Array(CELL * CELL), th = new Float32Array(CELL * CELL), tmp = new Float32Array(CELL * CELL);
  const fbm = (x: number, y: number): number => (noise2(x, y) + 0.5 * noise2(x * 2.1 + 5.3, y * 2.1 + 1.7) + 0.25 * noise2(x * 4.3 + 2.9, y * 4.3 + 8.1) + 0.12 * noise2(x * 8.7 + 6.1, y * 8.7 + 3.3)) / 1.87;
  for (let cell = 0; cell < 4; cell++) {
    const L: number[] = [0, 0, 0, 0.6];
    for (let k = 0; k < 26; k++) {
      // Lobes over the near half of the ball, big ones in the middle and small ones toward the rim.
      const a = rnd() * 6.2832, r = Math.sqrt(rnd()) * 0.66, z = Math.sqrt(Math.max(0, 0.45 - r * r));
      L.push(Math.cos(a) * r, Math.sin(a) * r, z * (0.75 + rnd() * 0.3), 0.16 + rnd() * 0.17 * (1.35 - r));
    }
    const nx = rnd() * 50, ny = rnd() * 50;
    for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) {
      const x0 = (i + 0.5) / CELL * 2 - 1, y0 = (j + 0.5) / CELL * 2 - 1, o = j * CELL + i;
      const x = x0 + 0.22 * (fbm(x0 * 2.6 + nx, y0 * 2.6 + ny) - 0.5), y = y0 + 0.22 * (fbm(x0 * 2.6 + ny, y0 * 2.6 + nx) - 0.5);
      let s = 1;
      for (let k = 0; k < L.length; k += 4) {
        const dx = x - L[k], dy = y - L[k + 1], q = L[k + 3] * L[k + 3] - dx * dx - dy * dy;
        if (q > 0) s += Math.exp((L[k + 2] + Math.sqrt(q)) * 8) - 1;
      }
      const v = Math.log(s) / 8, n = fbm(x0 * 5 + ny, y0 * 5 + nx);
      h[o] = v + 0.16 * (n - 0.5);
      low[o] = Math.sqrt(Math.max(0, 0.72 - x0 * x0 - y0 * y0));
      // How thick it is: a ragged ball with long soft shoulders and holes in it. Nothing in it is a circle.
      const rc = Math.hypot(x0, y0), rim = 0.5 + 0.62 * fbm(x0 * 2.1 + nx + 9, y0 * 2.1 + ny + 4);
      th[o] = clamp01((rim - rc) / 0.5) * (0.5 + 0.35 * clamp01(v / 0.8) + 0.5 * (n - 0.35)) * clamp01((0.98 - rc) / 0.12);
    }
    // The normals come from a softened copy: folds, not creases.
    for (let pass = 0; pass < 3; pass++) {
      for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) {
        let t = 0, c = 0;
        for (let q = -1; q <= 1; q++) for (let w = -1; w <= 1; w++) { const jj = j + q, ii = i + w; if (jj >= 0 && ii >= 0 && jj < CELL && ii < CELL) { t += h[jj * CELL + ii]; c++; } }
        tmp[j * CELL + i] = t / c;
      }
      h.set(tmp);
    }
    const ox = (cell & 1) * CELL, oy = (cell >> 1) * CELL;
    const at = (i: number, j: number): number => h[Math.min(CELL - 1, Math.max(0, j)) * CELL + Math.min(CELL - 1, Math.max(0, i))];
    for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) {
      const k = CELL / 2 / 4, o = j * CELL + i;
      let gx = (at(i - 2, j) - at(i + 2, j)) * k * 0.66, gy = (at(i, j - 2) - at(i, j + 2)) * k * 0.66;
      const l = Math.sqrt(gx * gx + gy * gy + 1);
      gx /= l; gy /= l;
      const p = ((oy + j) * N + ox + i) * 4;
      d[p] = Math.round((gx * 0.5 + 0.5) * 255); d[p + 1] = Math.round((gy * 0.5 + 0.5) * 255);
      d[p + 2] = Math.round(clamp01(th[o] * 1.15) * 255);
      d[p + 3] = Math.round(Math.max(0.46, clamp01(0.74 + (h[o] - low[o]) * 0.95)) * 255);
    }
  }
  const tex = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const PUFF_VS = /* glsl */ `
in vec4 aPos;   // xyz, size (m)
in vec4 aA;     // strength, turn, cell + life fraction, seed
in vec4 aB;     // tone, tint, height of the ground under it, how sharply it is eaten away
out vec2 vQ;
out vec2 vUv;
out vec4 vA;    // strength, erosion, cos, sin
out vec4 vB;    // tone, tint, height above the ground (m), size
out vec2 vZ;    // view distance, seed + age
void main() {
  float c = cos(aA.y), s = sin(aA.y);
  vec2 q = position.xy * 2.0;
  vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
  float dist = max(-mv.z, 0.01), size = min(aPos.w, dist * 0.95);
  mv.xy += q * size * 0.5;
  // Turned in the texture, not on the screen: the card's bottom edge stays level with the road.
  vQ = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
  float cell = floor(aA.z), t = fract(aA.z);
  vUv = vec2(mod(cell, 2.0), floor(cell / 2.0));
  vA = vec4(aA.x * smoothstep(0.7, 2.6, dist), t * aB.w, c, s);
  // Up on the screen is up in the world for this camera's roll: the height of this corner of the card.
  vB = vec4(aB.xy, aPos.y + (viewMatrix[1].y * q.y + viewMatrix[1].x * q.x) * size * 0.5 - aB.z, size);
  vZ = vec2(dist, aA.w + t * 5.0);
  gl_Position = projectionMatrix * mv;
}`;

const PUFF_FS = /* glsl */ `
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
uniform sampler2D map;
in vec2 vQ;
in vec2 vUv;
in vec4 vA;
in vec4 vB;
in vec2 vZ;
void main() {
  // The ball turns over slowly inside its outline: a slow warp of the texture as it ages.
  vec2 q = vQ + 0.055 * sin(vQ.yx * 4.3 + vZ.y + vec2(0.0, 2.1));
  if (dot(q, q) > 0.999) discard;
  vec4 t = texture(map, (vUv + q * 0.5 + 0.5) * 0.5);
  float a = smoothstep(vA.y, vA.y + 0.5, t.b) * vA.x;
  // Into the road: thinned out over a hand's breadth, so no card ever shows a straight cut.
  // Lower than the road's own height, so that it spills off a kerb; the lit quad's depth stops it at whatever is there.
  a *= smoothstep(-0.3, 0.06 + 0.16 * vB.w, vB.z);
  if (a < 0.003) discard;
  vec2 n = t.rg * 2.0 - 1.0;
  // Lumps, on the ball they sit on.
  n = vec2(vA.z * n.x - vA.w * n.y, vA.w * n.x + vA.z * n.y);
  float open = t.a * (0.56 + 0.44 * smoothstep(0.0, 1.7, vB.z));
  o0 = vec4(n * a, open * a, a);
  o1 = vec4((vZ.x - t.b * vB.w * 0.3) * a, vB.x * a, vB.y * a, a);
}`;

const LIT_VS = /* glsl */ `
uniform vec4 uRect;
uniform float uOn;
out vec2 vUv;
void main() {
  vec2 p = mix(uRect.xy, uRect.zw, uv);
  vUv = p * 0.5 + 0.5;
  gl_Position = uOn > 0.5 ? vec4(p, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const LIT_FS = /* glsl */ `
layout(location = 0) out highp vec4 outCol;
uniform sampler2D t0;
uniform sampler2D t1;
uniform sampler2D tDepth;
uniform float uSoft;
uniform vec2 uNearFar;
uniform vec2 uProj;     // 1 / tan(half the field of view), across and up
uniform vec3 uSun, uSky, uGnd, uL, uUp;
uniform vec3 uSoil;
uniform vec3 fogColor;
uniform float fogDensity;
in vec2 vUv;
void main() {
  vec4 A = texture(t0, vUv);
  if (A.a < 0.006) discard;
  vec4 B = texture(t1, vUv);
  float a = A.a, k = 1.0 / a, z = max(B.x * k, uNearFar.x * 1.01);
  vec2 nf = uNearFar;
  gl_FragDepth = clamp(nf.y * (z - nf.x) / (z * (nf.y - nf.x)), 0.0, 1.0);
  if (uSoft > 0.5) {
    float d = texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).x;
    float s = nf.x * nf.y / (nf.y - (nf.y - nf.x) * d);
    a *= smoothstep(0.0, 0.7, s - z);
    if (a < 0.004) discard;
  }
  vec3 n;
  n.xy = A.xy * k * 1.1;
  float l2 = dot(n.xy, n.xy);
  if (l2 > 0.96) { n.xy *= sqrt(0.96 / l2); l2 = 0.96; }
  n.z = sqrt(1.0 - l2);
  float open = clamp(A.z * k, 0.0, 1.0);
  // The smoke between here and the sun, three steps of the way across the picture.
  vec2 st = uL.xy * uProj * 0.5 / z;
  float th = 0.0;
  if (dot(uL.xy, uL.xy) > 0.002) th = texture(t0, vUv + st * 0.45).a * 0.45 + texture(t0, vUv + st * 1.1).a * 0.65 + texture(t0, vUv + st * 2.2).a * 1.1;
  float sh = exp(-0.85 * th * length(uL.xy));
  float nl = dot(n, uL);
  float lit = smoothstep(-0.5, 1.0, nl) * (0.24 + 0.76 * sh) * (0.5 + 0.5 * open);
  // Light coming through: strongest at thin edges with the sun behind them.
  vec3 v = normalize(vec3((vUv * 2.0 - 1.0) / uProj, -1.0));
  float fwd = pow(max(dot(v, uL), 0.0), 5.0) * (1.0 - 0.75 * A.a) * 1.1;
  float up = dot(n, uUp) * 0.5 + 0.5;
  vec3 amb = mix(uGnd * 0.9, uSky, up) * (0.45 + 0.62 * open);
  // Snow powder: light bounces about in it and comes back off the white ground, so it is as bright as the snow it came
  // from, with only a faint blue shade in its folds. Never a dark smudge.
  float snow = clamp(-B.z * k, 0.0, 1.0);
  amb = mix(amb, uSky * (1.0 + 0.45 * open + 0.2 * up), snow);
  lit = mix(lit, 0.2 + 0.68 * lit, snow);
  vec3 alb = B.y * k * mix(vec3(1.0, 1.0, 1.015), uSoil, clamp(B.z * k, 0.0, 1.0));
  // Smoke passes light on inside itself, so the shaded side is never dead: a tenth of the sun comes through anywhere.
  vec3 col = alb * (uSun * (lit * 0.98 + 0.08 * sh + fwd) + amb);
  float fogF = 1.0 - exp(-fogDensity * fogDensity * z * z);
  outCol = vec4(mix(col, fogColor, fogF), min(a * 1.04, 0.985));
  #define gl_FragColor outCol
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Light { sun: THREE.IUniform; sky: THREE.IUniform; gnd: THREE.IUniform }

export class TyreSmoke {
  live = 0;
  private head = 0;
  private readonly p: Float32Array; private readonly v: Float32Array;
  /** age, life, size at birth, size at the end; strength, turn, turn rate, seed; ground height, kind, cell, gravity. */
  private readonly s: Float32Array;
  private readonly aPos: THREE.InstancedBufferAttribute; private readonly aA: THREE.InstancedBufferAttribute; private readonly aB: THREE.InstancedBufferAttribute;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly scene = new THREE.Scene();
  /** What the cloud is made of at each pixel (see the top). The post pass reads it as well: no occlusion from behind the smoke is drawn over it. */
  readonly rt: THREE.WebGLRenderTarget;
  /** The lit cloud: one quad in the game's scene. */
  readonly mesh: THREE.Mesh;
  private readonly uni: Record<string, THREE.IUniform>;
  private readonly order: Int32Array; private readonly depth: Float32Array;
  private n = 0;
  /** There is smoke in this frame's picture. */
  get shown(): boolean { return this.n > 0; }
  private time = 0;
  private readonly size = new THREE.Vector2();
  private readonly clear = new THREE.Color();
  private cam: THREE.PerspectiveCamera | null = null;
  /** The first few frames draw one invisible puff: on ANGLE the first draw of a program is a stall, better behind the title. */
  private warm = 4;

  constructor(readonly cap: number, private readonly scale: number, light: Light, private readonly lightDir: THREE.Vector3) {
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3); this.s = new Float32Array(cap * 12);
    this.order = new Int32Array(cap); this.depth = new Float32Array(cap);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    const attr = (name: string): THREE.InstancedBufferAttribute => {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, at); flip.geo(this.geo, name);
      return at;
    };
    this.aPos = attr('aPos'); this.aA = attr('aA'); this.aB = attr('aB');
    this.geo.instanceCount = 0;
    const puff = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: PUFF_VS, fragmentShader: PUFF_FS, uniforms: { map: { value: paintPuffs() } },
      depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }));
    puff.frustumCulled = false; puff.matrixAutoUpdate = false;
    this.scene.add(puff);
    this.scene.matrixWorldAutoUpdate = false;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.uni = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      t0: { value: this.rt.textures[0] }, t1: { value: this.rt.textures[1] }, tDepth: { value: null }, uSoft: { value: 0 }, uOn: { value: 0 },
      uNearFar: { value: new THREE.Vector2(0.4, 4000) }, uProj: { value: new THREE.Vector2(1, 1) }, uRect: { value: new THREE.Vector4(-1, -1, 1, 1) },
      uSun: light.sun, uSky: light.sky, uGnd: light.gnd, uL: { value: new THREE.Vector3(0, 1, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) },
      uSoil: { value: new THREE.Color(1.0, 0.8, 0.55) },
    };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: LIT_VS, fragmentShader: LIT_FS, uniforms: this.uni, transparent: true, depthWrite: false, fog: true,
    }));
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 20.5;
    // Only in the player's own picture: not in the mirrors', the sky cube's or the map's.
    this.mesh.onBeforeRender = (r, _s, camera) => {
      const rt = r.getRenderTarget(), ok = rt !== null && rt.samples > 0 && rt.depthTexture !== null;
      this.uni.uOn.value = camera === this.cam && this.n > 0 ? 1 : 0;
      this.uni.tDepth.value = ok ? rt.depthTexture : null;
      this.uni.uSoft.value = ok ? 1 : 0;
    };
  }

  /** `back`: seconds ago it left the wheel (several are laid in one frame, each where the wheel was then). */
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, a: number, back: number): void {
    const i = this.head, p = this.p, v = this.v, s = this.s, o = i * 3, k = i * 12;
    this.head = i + 1 === this.cap ? 0 : i + 1;
    if (s[k + 1] === 0) this.live++;
    p[o] = x + vx * back; p[o + 1] = y + vy * back; p[o + 2] = z + vz * back; v[o] = vx; v[o + 1] = vy; v[o + 2] = vz;
    s[k] = back; s[k + 1] = life; s[k + 2] = s0; s[k + 3] = s1;
    s[k + 4] = a; s[k + 5] = Math.random() * 6.2832; s[k + 6] = (Math.random() - 0.5) * 0.7; s[k + 7] = Math.random() * 40;
    s[k + 8] = y; s[k + 9] = kind; s[k + 10] = (Math.random() * 4) | 0; s[k + 11] = kind === SPRAY ? 3.2 : kind >= SAND ? 0.7 : -0.26 - Math.random() * 0.3;
  }

  private static grow(kind: number, u: number, life: number): number { return 1 - Math.exp(-(kind === SPRAY ? 2.6 : 1.55) * u * life); }

  step(dt: number, wx: number, wz: number): void {
    if (this.live === 0) return;
    this.time += dt;
    const { p, v, s, cap } = this, T = this.time;
    // Nearly full: the oldest burn away a little sooner instead of being cut off when their place is taken.
    const rush = 1 + 2.5 * clamp01((this.live / cap - 0.72) / 0.28);
    for (let i = 0; i < cap; i++) {
      const k = i * 12, life = s[k + 1];
      if (life === 0) continue;
      const u0 = s[k] / life, age = (s[k] += dt * (u0 > 0.3 ? rush : 1));
      if (age >= life) { s[k + 1] = 0; this.live--; continue; }
      const o = i * 3, kind = s[k + 9], x = p[o], z = p[o + 2];
      // The air it hangs in: the wind, and slow eddies a car's length or two across that neighbours share, so the cloud
      // folds and billows as one thing.
      const e = 0.55 * Math.min(1, age * 1.2);
      const ax = wx + e * (Math.sin(z * 0.9 + T * 0.8 + s[k + 7] * 0.05) + 0.6 * Math.sin(x * 1.7 - T * 1.1));
      const az = wz + e * (Math.sin(x * 0.8 - T * 0.7) + 0.6 * Math.sin(z * 1.9 + T * 1.3));
      const dk = 1 - Math.exp(-(kind === SPRAY ? 1.5 : 2.4) * dt);
      v[o] += (ax - v[o]) * dk; v[o + 2] += (az - v[o + 2]) * dk;
      v[o + 1] = (v[o + 1] - s[k + 11] * dt) * (1 - dk * 0.55);
      p[o] += v[o] * dt; p[o + 1] += v[o + 1] * dt; p[o + 2] += v[o + 2] * dt;
      // It rolls up off the road as it swells; the road holds it up.
      const sz = s[k + 2] + (s[k + 3] - s[k + 2]) * TyreSmoke.grow(kind, age / life, life), lo = s[k + 8] + sz * 0.26;
      if (p[o + 1] < lo) { p[o + 1] = lo; if (v[o + 1] < 0) v[o + 1] = 0; }
      s[k + 5] += s[k + 6] * dt * (1 - 0.6 * age / life);
    }
  }

  /** Sort and pack for this camera, before the frame's buffers change hands (Game.render: flip.swap). */
  pack(cam: THREE.PerspectiveCamera): void {
    this.cam = cam;
    this.n = 0;
    if (this.live === 0 && this.warm <= 0) { this.mesh.visible = false; return; }
    cam.updateMatrixWorld();
    const m = cam.matrixWorldInverse.elements, { p, s, cap, order, depth } = this;
    const fx = cam.projectionMatrix.elements[0], fy = cam.projectionMatrix.elements[5];
    let n = 0, x0 = 1, y0 = 1, x1 = -1, y1 = -1;
    for (let i = 0; i < cap; i++) {
      const k = i * 12, life = s[k + 1];
      if (life === 0) continue;
      const o = i * 3, x = p[o], y = p[o + 1], z = p[o + 2];
      const d = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
      if (d < 0.6) continue;
      const r = (s[k + 2] + (s[k + 3] - s[k + 2]) * TyreSmoke.grow(s[k + 9], s[k] / life, life)) * 0.5;
      const sx = (m[0] * x + m[4] * y + m[8] * z + m[12]) * fx / d, sy = (m[1] * x + m[5] * y + m[9] * z + m[13]) * fy / d;
      const rx = r * fx / d, ry = r * fy / d;
      if (sx - rx > 1 || sx + rx < -1 || sy - ry > 1 || sy + ry < -1) continue;
      if (sx - rx < x0) x0 = sx - rx; if (sx + rx > x1) x1 = sx + rx;
      if (sy - ry < y0) y0 = sy - ry; if (sy + ry > y1) y1 = sy + ry;
      depth[i] = d; order[n++] = i;
    }
    if (n === 0 && this.warm > 0) {
      this.warm--;
      (this.aPos.array as Float32Array).fill(0, 0, 4); (this.aA.array as Float32Array).fill(0, 0, 4); (this.aB.array as Float32Array).fill(0, 0, 4);
      this.n = this.geo.instanceCount = 1; this.mesh.visible = true;
      sendRange(this.aPos, 4); sendRange(this.aA, 4); sendRange(this.aB, 4);
      (this.uni.uRect.value as THREE.Vector4).set(-1, -1, -0.99, -0.99);
      return;
    }
    this.n = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    order.subarray(0, n).sort((a, b) => depth[b] - depth[a]);
    const oP = this.aPos.array as Float32Array, oA = this.aA.array as Float32Array, oB = this.aB.array as Float32Array;
    for (let j = 0; j < n; j++) {
      const i = order[j], k = i * 12, o = i * 3, q = j * 4, age = s[k], life = s[k + 1], kind = s[k + 9], u = Math.min(0.999, age / life);
      oP[q] = p[o]; oP[q + 1] = p[o + 1]; oP[q + 2] = p[o + 2]; oP[q + 3] = s[k + 2] + (s[k + 3] - s[k + 2]) * TyreSmoke.grow(kind, u, life);
      const w = 1 - u;
      oA[q] = s[k + 4] * Math.min(1, age * 16) * w * Math.sqrt(w); oA[q + 1] = s[k + 5]; oA[q + 2] = s[k + 10] + u; oA[q + 3] = s[k + 7];
      oB[q] = TONE[kind]; oB[q + 1] = TINT[kind]; oB[q + 2] = s[k + 8]; oB[q + 3] = kind === SPRAY ? 0.5 : 0.34;
    }
    this.geo.instanceCount = n;
    sendRange(this.aPos, n * 4); sendRange(this.aA, n * 4); sendRange(this.aB, n * 4);
    (this.uni.uRect.value as THREE.Vector4).set(Math.max(-1, x0), Math.max(-1, y0), Math.min(1, x1), Math.min(1, y1));
    (this.uni.uProj.value as THREE.Vector2).set(fx, fy);
    (this.uni.uNearFar.value as THREE.Vector2).set(cam.near, cam.far);
    (this.uni.uL.value as THREE.Vector3).copy(this.lightDir).transformDirection(cam.matrixWorldInverse);
    (this.uni.uUp.value as THREE.Vector3).set(0, 1, 0).transformDirection(cam.matrixWorldInverse);
  }

  /** Draw the puffs into the small targets, before the scene itself. */
  draw(r: THREE.WebGLRenderer): void {
    if (this.n === 0 || !this.cam) return;
    r.getDrawingBufferSize(this.size);
    const w = Math.max(2, Math.round(this.size.x * this.scale)), h = Math.max(2, Math.round(this.size.y * this.scale));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    const old = r.getRenderTarget(), auto = r.autoClear, a = r.getClearAlpha();
    r.getClearColor(this.clear);
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.autoClear = false;
    r.clear(true, false, false);
    const sm = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    r.render(this.scene, this.cam);
    r.shadowMap.autoUpdate = sm;
    r.autoClear = auto;
    r.setClearColor(this.clear, a);
    r.setRenderTarget(old);
  }
}
