// The simple trees of Low, made leafy. A crown is still a few lumps on a trunk, one instanced mesh for all of them, and nothing
// is downloaded: the leaves are painted here, on a picture of 256 texels a side. Each lump is a leafy core and a coat of loose sprays
// round it. Beyond CARDS the sprays draw into the core and are not drawn at all, so a far tree costs what the plain lump did.
// In winter a tree that drops its leaves shows the same sprays as bare branches (floraAssets.ts says when).
//
// Low has no sun shadows either (unless core/extras.ts brings them), so every tree gets a patch of shade on the ground, laid
// away from the sun: TreeShade. It gives way to the real shadows as they come.

import * as THREE from 'three';
import { RNG, TAU, clamp01, hash2 } from '../core/util';
import { floraWind, treeSeason } from './floraAssets';

/** Added to the red of a lump's colour on a tree that drops its leaves: the shader takes it off again. */
export const DROPS = 4;
/** The sprays draw into the core between these distances, m. */
const CARDS = [55, 85], SPRAYS = 20;
const PX = 128;

/** Low has them; `?leaves=0` keeps the plain lumps, for comparing. */
export const leafyFor = (quality: string): boolean => quality === 'low' && new URLSearchParams(location.search).get('leaves') !== '0';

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
    const a = r.range(0, TAU), d = Math.sqrt(r.next()) * PX * 0.42 * (0.8 + 0.2 * Math.sin(a * 5));
    leaf(PX / 2 + Math.cos(a) * d, PX / 2 + Math.sin(a) * d, r.range(4.5, 8), 120 + i * 1.05);
  }
  c.save(); c.beginPath(); c.rect(PX, 0, PX, PX); c.clip();
  c.fillStyle = '#5c6650'; c.fillRect(PX, 0, PX, PX);
  for (let i = 0; i < 300; i++) leaf(PX + r.next() * PX, r.next() * PX, r.range(5, 9), 90 + i * 0.45);
  c.restore();
  c.strokeStyle = '#fff'; c.lineCap = 'round';
  const limb = (x: number, y: number, a: number, l: number, w: number): void => {
    const x1 = x + Math.sin(a) * l, y1 = y - Math.cos(a) * l;
    c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(x1, y1); c.stroke();
    if (w < 1.3) return;
    for (let k = 0; k < 3; k++) limb(x + (x1 - x) * (0.45 + 0.27 * k), y + (y1 - y) * (0.45 + 0.27 * k), a + (k - 1) * 0.55 + r.range(-0.25, 0.25), l * r.range(0.55, 0.8), w * 0.66);
  };
  c.save(); c.beginPath(); c.rect(2, PX + 2, PX - 4, PX - 2); c.clip();
  limb(PX / 2, PX * 2, 0, PX * 0.36, 4.6);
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

let geo: THREE.BufferGeometry | null = null, mat: THREE.MeshLambertMaterial | null = null;
export const leafGeo = (): THREE.BufferGeometry => geo ??= makeGeo();
export const leafMaterial = (): THREE.MeshLambertMaterial => mat ??= makeMaterial();

/** One lump of a crown, a ball of about 1 m: `aBare` is where a corner goes on a bare tree, and 1 for a spray, 0 for the core. */
function makeGeo(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], bare: number[] = [], idx: number[] = [], r = new RNG(4711);
  const put = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, shade: number, b: THREE.Vector3, w: number): void => {
    pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(u, v); col.push(shade, shade, shade); bare.push(b.x, b.y, b.z, w);
  };
  const up = (y: number): number => 0.85 + 0.75 * clamp01(y * 0.55 + 0.55), p = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3();
  const ico = new THREE.IcosahedronGeometry(1, 0).getAttribute('position');
  for (let i = 0; i < ico.count; i++) {
    n.fromBufferAttribute(ico, i);
    const k = 0.86 + 0.3 * hash2(Math.round(n.x * 40) + Math.round(n.z * 40) * 131, Math.round(n.y * 40)), f = Math.floor(i / 3);
    p.copy(n).multiplyScalar(k); p.y *= 0.94;
    // Each face takes its own triangle of the wall of leaves.
    const ox = 0.52 + 0.2 * hash2(f, 3), oy = 0.52 + 0.2 * hash2(f, 9), c = i % 3;
    put(p, n, ox + (c === 1 ? 0.24 : 0), oy + (c === 2 ? 0.24 : 0), up(p.y) * 0.84, b.copy(p).multiplyScalar(0.9), 0);
    idx.push(i);
  }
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
      put(p, o, (u + 1) * 0.25, 0.5 + (v + 1) * 0.25, up(p.y) * (0.78 + 0.26 * clamp01(p.length() - 0.55)), b, 1);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aBare', new THREE.Float32BufferAttribute(bare, 4));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  return g;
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
        vMapUv.y -= 0.5 * vBare;`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = mix( position, aBare.xyz, vBare );
        float away = smoothstep( ${CARDS[0]}.0, ${CARDS[1]}.0, distance( at, cameraPosition ) );
        if ( aBare.w > 0.5 ) {
          transformed += ( 0.02 + 0.03 * uWind.y ) * sin( uWind.x * vec3( 1.7, 2.3, 1.3 ) + at.zxy + position * 4.0 );
          transformed *= away < 1.0 ? 1.0 - 0.35 * away : 0.0;
        } else transformed *= mix( 0.82, 1.0, away );`);
    // A tree without leaves is dark whatever lies on it. Leaves and twigs thicken with distance, or they would thin out and glitter.
    sh.fragmentShader = '#define SNOW_SCALE ( 1.0 - vBare )\nvarying float vBare;\n' + sh.fragmentShader
      .replace('#include <alphatest_fragment>', 'diffuseColor.a *= 1.0 + 0.03 * vFogDepth;\n#include <alphatest_fragment>');
  };
  return m;
}

/** The shade under the simple trees: one soft patch each, thrown away from the sun. Instances: x scale the crown's radius, y scale its height. */
export class TreeShade {
  readonly geo = new THREE.PlaneGeometry(2, 2);
  readonly mat: THREE.ShaderMaterial;
  private readonly u = { uMap: { value: null as THREE.Texture | null }, uSun: { value: new THREE.Vector3(0, 1, 1) }, uK: { value: 0 } };

  constructor() {
    const S = 64, cv = document.createElement('canvas'), r = new RNG(31);
    cv.width = cv.height = S;
    const c = cv.getContext('2d')!;
    // A soft round, then a scatter of soft leaves round its rim.
    const dab = (x: number, y: number, s: number, a: number): void => {
      const g = c.createRadialGradient(x, y, 0, x, y, s);
      g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.75})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(0, 0, S, S);
    };
    dab(S / 2, S / 2, S * 0.4, 0.75);
    for (let i = 0; i < 26; i++) { const a = r.range(0, TAU), d = S * r.range(0.12, 0.34); dab(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, S * r.range(0.07, 0.14), 0.45); }
    this.u.uMap.value = new THREE.CanvasTexture(cv);
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      vertexShader: /* glsl */ `
uniform vec3 uSun;
varying vec2 vUv;
varying float vK;
void main() {
  vec3 at = instanceMatrix[ 3 ].xyz;
  float r = instanceMatrix[ 0 ][ 0 ], d = distance( at, cameraPosition );
  vK = 1.0 - smoothstep( 110.0, 190.0, d );
  vUv = uv;
  // uSun.xy: the way the shade falls, uSun.z: how far for each metre of height.
  at.xz += uSun.xy * ( position.y * r * ( 1.0 + 0.4 * uSun.z ) + instanceMatrix[ 1 ][ 1 ] * uSun.z ) + vec2( uSun.y, - uSun.x ) * position.x * r;
  gl_Position = projectionMatrix * viewMatrix * vec4( at, 1.0 );
  if ( d > 190.0 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D uMap;
uniform float uK;
varying vec2 vUv;
varying float vK;
void main() { gl_FragColor = vec4( 0.012, 0.02, 0.035, texture2D( uMap, vUv ).a * uK * vK ); }`,
    });
  }

  /** `k`: how strong the sun is, 0..1, less what real shadows there are. */
  update(light: THREE.Vector3, k: number): void {
    const l = Math.hypot(light.x, light.z) || 1;
    this.u.uSun.value.set(-light.x / l, -light.z / l, Math.min(1.3, l / Math.max(light.y, 0.05)));
    this.u.uK.value = 0.72 * k;
    this.mat.visible = k > 0.03;
  }
}
