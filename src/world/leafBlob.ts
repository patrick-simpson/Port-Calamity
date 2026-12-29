// The simple trees of Low, made leafy. A crown is still a few lumps on a trunk, one instanced mesh for all of them, and nothing
// is downloaded: the leaves are painted here, on a picture of 256 texels a side. Each lump is a leafy core and a coat of loose sprays
// round it. The sprays are a mesh of their own (Sprays) that holds the lumps round the camera only: there are thousands of lumps
// in town, and sprays on all of them cost more than the rest of the trees. A far tree costs less than the plain lump did.
// In winter a tree that drops its leaves shows the same sprays as bare branches (floraAssets.ts says when).
//
// Low has no sun shadows either (unless core/extras.ts brings them), so every tree gets a patch of shade on the ground, laid
// away from the sun: TreeShade. It gives way to the real shadows as they come.

import * as THREE from 'three';
import { RNG, TAU, clamp01, hash2 } from '../core/util';
import { sendRange } from '../core/flip';
import { floraWind, treeSeason } from './floraAssets';
import { groundAt } from './plan';

/** Added to the red of a lump's colour on a tree that drops its leaves: the shader takes it off again. */
export const DROPS = 4;
/** The sprays draw into the core between these distances, m. */
const CARDS = [55, 85], SPRAYS = 20;
/** How far the camera goes before the sprays are picked again, m, and the most lumps that have them at once. */
const STEP = 10, MOST = 1200;
const PX = 128;

/** Low has them; `?leaves=0` keeps the plain lumps, for comparing. */
export const leafyFor = (quality: string): boolean => quality === 'low' && new URLSearchParams(location.search).get('leaves') !== '0';

/** A bough with its twigs, from (x, y) at angle `a` from straight up. */
function limb(c: CanvasRenderingContext2D, r: RNG, x: number, y: number, a: number, l: number, w: number): void {
  const x1 = x + Math.sin(a) * l, y1 = y - Math.cos(a) * l;
  c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(x1, y1); c.stroke();
  if (w < 1.3) return;
  for (let k = 0; k < 3; k++) limb(c, r, x + (x1 - x) * (0.45 + 0.27 * k), y + (y1 - y) * (0.45 + 0.27 * k), a + (k - 1) * 0.55 + r.range(-0.25, 0.25), l * r.range(0.55, 0.8), w * 0.66);
}

/** Four cells: a spray of leaves and a wall of leaves; under them a bare branch and a tangle of twigs. */
function leafPicture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = PX * 2;
  const c = cv.getContext('2d')!, r = new RNG(77);
  const leaf = (x: number, y: number, s: number, g: number): void => {
    c.fillStyle = `rgb(${g * r.range(0.9, 1.04) | 0},${g | 0},${g * r.range(0.7, 0.92) | 0})`;
    c.beginPath(); c.ellipse(x, y, s, s * 0.52, r.range(0, TAU), 0, TAU); c.fill();
  };
  // Dark ones first, so the light ones lie on top.
  for (let i = 0; i < 120; i++) {
    const a = r.range(0, TAU), d = Math.sqrt(r.next()) * PX * 0.39 * (0.8 + 0.2 * Math.sin(a * 5));
    leaf(PX / 2 + Math.cos(a) * d, PX / 2 + Math.sin(a) * d, r.range(4.5, 8), 120 + i * 1.05);
  }
  // (Kept a little off the other cells: what lies at a cell's rim bleeds into its neighbour from afar.)
  c.save(); c.beginPath(); c.rect(PX + 3, 0, PX - 3, PX - 3); c.clip();
  c.fillStyle = '#5c6650'; c.fillRect(PX, 0, PX, PX);
  for (let i = 0; i < 300; i++) leaf(PX + r.next() * PX, r.next() * PX, r.range(5, 9), 90 + i * 0.45);
  c.restore();
  c.strokeStyle = '#fff'; c.lineCap = 'round';
  c.save(); c.beginPath(); c.rect(2, PX + 2, PX - 4, PX - 2); c.clip();
  limb(c, r, PX / 2, PX * 2, 0, PX * 0.3, 4.6);
  c.restore();
  c.save(); c.beginPath(); c.rect(PX + 2, PX + 2, PX - 4, PX - 4); c.clip();
  for (let i = 0; i < 90; i++) {
    const x = PX + r.next() * PX, y = PX + r.next() * PX, a = r.range(-0.9, 0.9), l = r.range(14, 40);
    c.lineWidth = r.range(0.8, 2); c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l); c.stroke();
  }
  c.restore();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let geo: THREE.BufferGeometry[] | null = null, mat: THREE.MeshLambertMaterial | null = null;
/** The core of a lump; Sprays draws what goes round it. */
export const leafGeo = (): THREE.BufferGeometry => (geo ??= makeGeo())[0];
export const leafMaterial = (): THREE.MeshLambertMaterial => mat ??= makeMaterial();

/** One lump of a crown, core and sprays, a ball of about 1 m: `aBare` is where a corner goes on a bare tree, and 1 for a spray, 0 for the core. */
function makeGeo(): THREE.BufferGeometry[] {
  let pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], bare: number[] = [], idx: number[] = [];
  const r = new RNG(4711);
  const done = (): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aBare', new THREE.Float32BufferAttribute(bare, 4));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
    pos = []; nor = []; uv = []; col = []; bare = []; idx = [];
    return g;
  };
  const put = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, shade: number, b: THREE.Vector3, w: number): void => {
    pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(u, v); col.push(shade, shade, shade); bare.push(b.x, b.y, b.z, w);
  };
  const up = (y: number): number => 0.85 + 0.75 * clamp01(y * 0.55 + 0.55), p = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3();
  // The core's twenty faces share twelve corners: with thousands of lumps in view it is the corners that cost.
  const ico = new THREE.IcosahedronGeometry(1, 0).getAttribute('position'), at = new Map<string, number>(), corners: THREE.Vector3[] = [];
  for (let i = 0; i < ico.count; i++) {
    n.fromBufferAttribute(ico, i);
    const key = `${Math.round(n.x * 40)},${Math.round(n.y * 40)},${Math.round(n.z * 40)}`;
    if (!at.has(key)) { at.set(key, corners.length); corners.push(n.clone()); }
    idx.push(at.get(key)!);
  }
  // Where each corner lies on the wall of leaves: of many throws, the one whose narrowest face is the widest, so none is smeared.
  let best = 0, uvs: number[] = [];
  for (let k = 0; k < 1500; k++) {
    const q = corners.flatMap(() => [r.range(0.52, 0.98), r.range(0.52, 0.98)]);
    let least = 1;
    for (let i = 0; i < idx.length && least > best; i += 3) {
      const [a, b, c] = [idx[i] * 2, idx[i + 1] * 2, idx[i + 2] * 2];
      least = Math.min(least, Math.abs((q[b] - q[a]) * (q[c + 1] - q[a + 1]) - (q[c] - q[a]) * (q[b + 1] - q[a + 1])));
    }
    if (least > best) { best = least; uvs = q; }
  }
  corners.forEach((c, i) => {
    p.copy(c).multiplyScalar(0.86 + 0.3 * hash2(Math.round(c.x * 40) + Math.round(c.z * 40) * 131, Math.round(c.y * 40))); p.y *= 0.94;
    put(p, c, uvs[i * 2], uvs[i * 2 + 1], up(p.y) * 0.84, b.copy(p).multiplyScalar(0.9), 0);
  });
  const core = done();
  const d = new THREE.Vector3(), s = new THREE.Vector3(), t = new THREE.Vector3(), q = new THREE.Vector3(), o = new THREE.Vector3();
  for (let i = 0; i < SPRAYS; i++) {
    // Evenly round the ball, each turned well out of true so the outline is ragged.
    const y = 1 - 2 * (i + 0.5) / SPRAYS, a = i * 2.399963, m = Math.sqrt(1 - y * y);
    d.set(Math.cos(a) * m, y, Math.sin(a) * m);
    q.set(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)).normalize();
    n.copy(d).addScaledVector(q, 0.85).normalize();
    s.crossVectors(n, Math.abs(n.y) > 0.9 ? t.set(1, 0, 0) : t.set(0, 1, 0)).normalize(); t.crossVectors(n, s);
    const turn = r.range(0, TAU), cs = Math.cos(turn), sn = Math.sin(turn), h = r.range(0.42, 0.56), base = pos.length / 3, reach = r.range(1.05, 1.3);
    const side = q.cross(d).normalize();
    for (let c = 0; c < 4; c++) {
      const u = c === 1 || c === 2 ? 1 : -1, v = c > 1 ? 1 : -1;
      p.copy(d).multiplyScalar(0.8).addScaledVector(s, (u * cs - v * sn) * h).addScaledVector(t, (u * sn + v * cs) * h);
      // Bare: a branch from the lump's middle outward, bending up.
      b.copy(d).multiplyScalar(v > 0 ? reach : -0.12).addScaledVector(side, u * 0.5); b.y += v > 0 ? 0.25 : -0.2;
      o.copy(p).normalize().addScaledVector(d, 0.6).normalize();
      // Inside its cell, never at the rim: there the wall of leaves next door showed as a dotted line in the sky.
      put(p, o, 0.25 + u * 0.23, 0.75 + v * 0.23, up(p.y) * (0.78 + 0.26 * clamp01(p.length() - 0.55)), b, 1);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return [core, done()];
}

/** Every mesh of lumps (leafGeo) in town, placed in the world's own metres: whoever builds one hands it in. */
const LUMPS: THREE.InstancedMesh[] = [];
export const lumps = (...m: THREE.InstancedMesh[]): void => { LUMPS.push(...m); };

/** The loose sprays of the lumps round the camera, picked again every STEP metres and when a tree among them changes. */
export class Sprays {
  readonly mesh: THREE.InstancedMesh;
  private x = 1e9; private z = 1e9; private seen = -1;

  constructor(parent: THREE.Object3D) {
    leafGeo();
    const m = this.mesh = new THREE.InstancedMesh(geo![1], leafMaterial(), MOST);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.count = 0; m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true; m.name = 'leaf-sprays';
    parent.add(m);
  }

  update(cam: THREE.Vector3): void {
    let v = LUMPS.length;
    for (const m of LUMPS) v += m.parent ? m.instanceMatrix.version : 0.5;
    if (v === this.seen && (cam.x - this.x) ** 2 + (cam.z - this.z) ** 2 < STEP * STEP) return;
    this.seen = v; this.x = cam.x; this.z = cam.z;
    const R2 = (CARDS[1] + STEP) ** 2, out = this.mesh.instanceMatrix.array as Float32Array, col = this.mesh.instanceColor!.array as Float32Array;
    let n = 0;
    for (const m of LUMPS) if (m.parent) {
      const a = m.instanceMatrix.array as Float32Array, c = m.instanceColor!.array as Float32Array;
      for (let i = 0; i < m.count && n < MOST; i++) {
        const o = i * 16;
        // (A tree that has its full model now has lumps of no size.)
        if ((a[o + 12] - cam.x) ** 2 + (a[o + 14] - cam.z) ** 2 > R2 || a[o + 5] === 0) continue;
        for (let k = 0; k < 16; k++) out[n * 16 + k] = a[o + k];
        for (let k = 0; k < 3; k++) col[n * 3 + k] = c[i * 3 + k];
        n++;
      }
    }
    this.mesh.count = n;
    sendRange(this.mesh.instanceMatrix, n * 16); sendRange(this.mesh.instanceColor!, n * 3);
  }
}

function makeMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: leafPicture(), vertexColors: true, alphaTest: 0.42, fog: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSeason = treeSeason.u; sh.uniforms.uWind = floraWind;
    sh.vertexShader = 'attribute vec4 aBare;\nuniform vec2 uSeason, uWind;\nvarying float vBare;\n' + sh.vertexShader
      .replace('#include <color_vertex>', `
        float drops = step( 2.0, instanceColor.r );
        vec3 at = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        vBare = drops * uSeason.y;
        vColor = vec3( instanceColor.r - ${DROPS}.0 * drops, instanceColor.gb );
        vColor = mix( vColor, mix( vec3( 0.42, 0.1, 0.03 ), vec3( 0.6, 0.36, 0.05 ), fract( at.x * 0.37 + at.z * 0.61 ) ), 0.85 * drops * uSeason.x );
        vColor = color * mix( vColor, vec3( 0.13, 0.095, 0.075 ), vBare );
        vMapUv.y -= 0.5 * vBare;
        // Once its sprays go, a bare lump shows the tangle of twigs flat to the eye: folded round its twenty faces the twigs met in rings, like a target.
        if ( vBare * ( 1.0 - aBare.w ) > 0.5 && distance( at, cameraPosition ) > ${CARDS[0]}.0 ) vMapUv = vec2( 0.75, 0.25 ) + 0.2 * ( viewMatrix * modelMatrix * instanceMatrix * vec4( position, 0.0 ) ).xy / vec2( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ) );`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = mix( position, aBare.xyz, vBare );
        float away = smoothstep( ${CARDS[0]}.0, ${CARDS[1]}.0, distance( at, cameraPosition ) );
        if ( aBare.w > 0.5 ) {
          transformed += ( 0.02 + 0.03 * uWind.y ) * sin( uWind.x * vec3( 1.7, 2.3, 1.3 ) + at.zxy + position * 4.0 );
          transformed *= away < 1.0 ? 1.0 - 0.35 * away : 0.0;
        } else transformed *= mix( 0.82, 1.0, away );`);
    // A tree without leaves is dark whatever lies on it. Leaves and twigs thicken with distance, or they would thin out and glitter.
    sh.fragmentShader = '#define SNOW_SCALE ( 1.0 - vBare )\nvarying float vBare;\n' + sh.fragmentShader
      .replace('#include <alphatest_fragment>', `diffuseColor.a *= 1.0 + 0.03 * vFogDepth;
        // A spray seen edge on is read from the picture's smaller sizes, where leaves and gaps are one: it drew a dotted line in the sky.
        vec2 dx = dFdx( vMapUv ), dy = dFdy( vMapUv );
        float most = max( dot( dx, dx ), dot( dy, dy ) );
        if ( vMapUv.x < 0.5 ) diffuseColor.a *= max( smoothstep( 0.07, 0.2, abs( dx.x * dy.y - dx.y * dy.x ) / most ), 1.0 - smoothstep( 16.0, 100.0, most * 65536.0 ) );
        #include <alphatest_fragment>`);
  };
  return m;
}

/** The way the shade falls at 9, 11, 13, 15 and 17 o'clock, and how far for each metre of height (as TreeShade.uSun). */
const SHADE_WAYS = [[-0.9, -0.43, 1.3], [-0.6, -0.8, 0.88], [0.08, -1, 0.7], [0.65, -0.76, 0.93], [0.9, -0.43, 1.3]] as const;
/**
 * Tilts a patch of shade (`m`, already in its place) to the ground it lies on, or on a slope it sinks into the hill and ends in a
 * hard line. The two slopes go where the shader looks for them; over a hollow the patch is lifted a little instead.
 */
export function layShade(m: THREE.Matrix4): THREE.Matrix4 {
  const e = m.elements, x = e[12], z = e[14], D = 3.5, y = groundAt(x, z), a = groundAt(x - D, z), b = groundAt(x + D, z), c = groundAt(x, z - D), d = groundAt(x, z + D);
  const steep = (v: number): number => Math.max(-0.7, Math.min(0.7, v / (2 * D)));
  e[4] = steep(b - a); e[6] = steep(d - c);
  e[13] += Math.min(0.35, Math.max(0, (a + b) / 2 - y, (c + d) / 2 - y));
  // Where the ground bends or a building's step stands in the way at any hour, the flat patch would end in a hard line: no shade there.
  for (const [sx, sz, far] of SHADE_WAYS) for (const k of [-0.6, 0, 0.6]) {
    const l = k * e[0] * (1 + 0.4 * far) + e[5] * far;
    if (groundAt(x + sx * l, z + sz * l) > e[13] + sx * l * e[4] + sz * l * e[6]) { e[0] = 0; return m; }
  }
  return m;
}

let shadeOf: TreeShade | null = null;
/** The one shade every simple tree's patch is drawn with. */
export const treeShade = (): TreeShade => shadeOf ??= new TreeShade();

/**
 * The shade under the simple trees: one soft patch each, thrown away from the sun. A tree that has dropped its leaves throws its
 * boughs instead, from the foot of the trunk. Instances: x scale the crown's radius, y scale its height, z scale 2 on a tree that drops its leaves; layShade adds the slope.
 */
export class TreeShade {
  readonly geo = new THREE.PlaneGeometry(2, 2);
  readonly mat: THREE.ShaderMaterial;
  private readonly u = { uMap: { value: null as THREE.Texture | null }, uSun: { value: new THREE.Vector3(0, 1, 1) }, uK: { value: 0 }, uSeason: treeSeason.u };

  constructor() {
    const S = 64, cv = document.createElement('canvas'), r = new RNG(31);
    cv.width = S * 2; cv.height = S;
    const c = cv.getContext('2d')!;
    // A soft round, then a scatter of soft leaves round its rim.
    const dab = (x: number, y: number, s: number, a: number): void => {
      const g = c.createRadialGradient(x, y, 0, x, y, s);
      g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.75})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(0, 0, S, S);
    };
    dab(S / 2, S / 2, S * 0.4, 0.75);
    for (let i = 0; i < 26; i++) { const a = r.range(0, TAU), d = S * r.range(0.12, 0.34); dab(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, S * r.range(0.07, 0.14), 0.45); }
    c.strokeStyle = 'rgba(0,0,0,0.8)'; c.lineCap = 'round';
    limb(c, r, S * 1.5, S - 1, 0, S * 0.3, 3.4);
    this.u.uMap.value = new THREE.CanvasTexture(cv);
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      vertexShader: /* glsl */ `
uniform vec3 uSun;
uniform vec2 uSeason;
varying vec2 vUv;
varying float vK, vWin;
void main() {
  vec3 at = instanceMatrix[ 3 ].xyz;
  float r = instanceMatrix[ 0 ][ 0 ], d = distance( at, cameraPosition );
  vK = 1.0 - smoothstep( 110.0, 190.0, d );
  // (Shade on snow is blue.)
  vWin = uSeason.y;
  float bare = uSeason.y * step( 1.5, instanceMatrix[ 2 ][ 2 ] );
  vUv = vec2( 0.5 * ( uv.x + bare ), uv.y );
  float wide = r * ( 1.0 + 0.4 * uSun.z ), flung = instanceMatrix[ 1 ][ 1 ] * uSun.z;
  // uSun.xy: the way the shade falls, uSun.z: how far for each metre of height.
  at.xz += uSun.xy * mix( position.y * wide + flung, uv.y * ( wide + flung ), bare ) + vec2( uSun.y, - uSun.x ) * position.x * r;
  at.y += dot( at.xz - instanceMatrix[ 3 ].xz, instanceMatrix[ 1 ].xz );
  gl_Position = projectionMatrix * viewMatrix * vec4( at, 1.0 );
  if ( d > 190.0 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D uMap;
uniform float uK;
varying vec2 vUv;
varying float vK, vWin;
void main() { gl_FragColor = vec4( mix( vec3( 0.012, 0.02, 0.035 ), vec3( 0.1, 0.16, 0.27 ), vWin ), texture2D( uMap, vUv ).a * uK * vK ); }`,
    });
  }

  /** `k`: how strong the sun is, 0..1, less what real shadows there are. */
  update(light: THREE.Vector3, k: number): void {
    const l = Math.hypot(light.x, light.z) || 1;
    this.u.uSun.value.set(-light.x / l, -light.z / l, Math.min(1.3, l / Math.max(light.y, 0.05)));
    // (Laid over the finished picture, where 0.4 leaves about the third of the light that real shade does.)
    this.u.uK.value = 0.42 * k;
    this.mat.visible = k > 0.03;
  }
}
