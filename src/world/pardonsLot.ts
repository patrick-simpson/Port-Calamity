// Pardon's lot and what the store looks like from far off. Loaded with the store's models (pardonsStore.ts), never before play.
//   lotMaterial()   the paving, its lines and its snow, worked out by place
//   snowHeaps()     what the plough left on the islands and round the lamps
//   farMaterial()   phones: the store and the lot's things with one picture over them (tools/blender/pardons_lot.py)
//   insidePicture() the sales floor through the front glass, for when the real one is not drawn

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assets } from '../core/assets';
import { loadKtx } from '../core/ktx';
import { LOT_COLS, LOT_LAMPS, PD, STALL } from './pardonsSite';
import { SNOW_U } from './snowCover';
import { URB } from './urbanDetail';

/** The light a wall lamp throws down the wall it hangs on: dx metres aside of it, dy below. Soft to its very end. */
export const WALL_WASH = /* glsl */ `
vec3 wallWash( float dx, float dy, float n ) {
  float e = max( dy, 0.0 ), r2 = dx * dx + e * e + 0.4, c = e / sqrt( r2 );
  return vec3( 1.0, 0.86, 0.66 ) * ( n * n * n * 2.6 * c * c * c / ( 0.6 + 0.34 * r2 ) );
}`;

/**
 * What the lot's lamps lay on the ground at p (world x, z), worked out on the ground itself: it shows the paving, and it is the
 * same from the road as from under the lamp. Two lamps count, the nearest and the next in its row; the rows are 47 m apart.
 */
const LAMPS = /* glsl */ `
uniform float uNight, uWet;
vec3 lotLamps( vec2 p, vec3 c ) {
  float rx = p.x - ${PD.LOT.x0.toFixed(2)}, i = clamp( floor( ( rx - 9.25 ) / 18.5 ), 0.0, 3.0 ), u = rx - 18.5 * ( i + 1.0 ), s = u < 0.0 ? - 1.0 : 1.0;
  float z = min( abs( p.y - ${LOT_LAMPS[0][1].toFixed(1)} ), abs( p.y - ${LOT_LAMPS[1][1].toFixed(1)} ) ), v = u - 18.5 * s, zz = z * z + 72.0;
  float a = 72.0 / ( u * u + zz ), b = i + s < 0.0 || i + s > 3.0 ? 0.0 : 72.0 / ( v * v + zz );
  vec3 l = c * vec3( 1.0, 0.94, 0.81 ) * ( uNight * uNight * 0.95 * ( a * a + b * b ) );
  return l / ( 1.0 + 1.3 * l );
}`;

/**
 * The lot's paving, stalls and crossings, worked out by place (world metres): faded asphalt, sealed cracks, patches, oil
 * where cars stand, worn yellow paint ruled to a pixel's width at least so that it holds together far off. In snow the
 * lanes are ploughed to wet asphalt and the stalls keep theirs, but for the ones somebody has just left.
 */
export function lotMaterial(lite: boolean, night: { value: number }, wetness: { value: number }): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
  // (It fills half the screen: phones get the plain matt light, which is a good deal cheaper and looks the same on asphalt.)
  const off = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 };
  const m = lite ? new THREE.MeshLambertMaterial(off) : new THREE.MeshStandardMaterial({ roughness: 0.95, ...off });
  const n = Math.floor((STALL.z1 - STALL.z0) / STALL.w), x0 = PD.LOT.x0, f = (v: number) => v.toFixed(2);
  if (lite) m.defines = { ...(m.defines ?? {}), LITE: '' };
  m.userData.noSnow = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSheet = URB.tex; sh.uniforms.uSnowAt = SNOW_U; sh.uniforms.uNight = night; sh.uniforms.uWet = wetness;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLot = position.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vLot; uniform sampler2D uSheet; uniform vec2 uSnowAt;${LAMPS}
float lHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float lLine( float d, float w, float f ) { return ( 1.0 - smoothstep( w, w + f, d ) ) * min( 1.0, 2.0 * w / f ); }`)
      .replace('#include <map_fragment>', `
vec2 w = max( fwidth( vLot ), vec2( 1e-4 ) );
#ifdef LITE
vec4 g = texture2D( uSheet, vLot / 20.0 ); float tone = g.r, soil = g.a, grit = texture2D( uSheet, vLot / 2.3 ).a; vec2 lean = vec2( 0.0 );
#else
vec4 g = texture2D( uSheet, vLot / 1.7 ); float tone = texture2D( uSheet, vLot / 27.0 ).a, soil = texture2D( uSheet, vLot / 6.1 ).a, grit = g.b; vec2 lean = g.rg - 0.5;
#endif
vec3 tar = vec3( 0.142, 0.14, 0.134 ) * ${lite ? '1.5' : '1.0'} * ( 0.79 + 0.42 * tone ) * ( 0.6 + 0.8 * grit );
vec2 cell = floor( vLot / vec2( 13.0, 17.0 ) ), in2 = vLot / vec2( 13.0, 17.0 ) - cell; float h = lHash( cell );
if ( h > 0.8 ) {
  // A repair: cut out by eye, a finer mix, gone nearly as grey as the rest, a bead of tar round it that has crept.
  vec2 half2 = vec2( 2.6, 2.1 + 2.5 * fract( h * 9.0 ) ), pd2 = abs( ( in2 - vec2( 0.42, 0.5 ) ) * vec2( 13.0, 17.0 ) ) - half2 + 0.45;
  float edge = length( max( pd2, 0.0 ) ) + min( max( pd2.x, pd2.y ), 0.0 ) - 0.45 + 0.3 * ( soil - 0.5 ) + 0.16 * ( g.a - 0.5 ), aa = max( w.x, w.y );
  tar *= 1.0 - smoothstep( aa + 0.03, - aa - 0.03, edge ) * ( 0.1 + 0.16 * soil ) * ( 1.3 - 0.6 * grit );
  tar *= 1.0 - 0.38 * lLine( abs( edge ), 0.012 + 0.05 * soil * g.a, aa );
}
// Cracks somebody has run a line of tar along: one way with the paving, and across it.
float wob = 0.5 * ( soil - 0.5 ) + 0.16 * ( g.a - 0.5 );
float a1 = vLot.x + 0.13 * sin( vLot.y * 0.31 ) + wob, a2 = vLot.y + 0.16 * sin( vLot.x * 0.27 + 1.0 ) + wob;
float seal = max( lLine( abs( fract( a1 / 9.25 ) - 0.5 ) * 9.25, 0.008 + 0.026 * g.a, w.x ) * step( 0.45, lHash( vec2( floor( a1 / 9.25 ), floor( vLot.y / 15.0 ) ) ) ),
  lLine( abs( fract( a2 / 21.0 ) - 0.5 ) * 21.0, 0.008 + 0.026 * g.a, w.y ) * step( 0.4, lHash( vec2( floor( vLot.x / 12.0 ), floor( a2 / 21.0 ) + 40.0 ) ) ) );
tar *= 1.0 - 0.45 * seal;
// The rows: how far along one (x), and the stall (z).
float rx = vLot.x - ${f(x0)}, d = rx - 13.0, k = d < - 3.0 ? rx + 5.5 : mod( d, 18.5 ), row = d < - 7.5 || ( d > 0.0 && k < 11.0 ) ? 1.0 : 0.0;
float sz = ( vLot.y - ${f(STALL.z0)} ) / ${f(STALL.w)}, inz = step( - 0.03, sz ) * step( sz, ${n}.03 ), paint = 0.0, dx = 9.0, at = 0.0;
// Tyres have polished the lanes along the middle of each half, and the oil has gone where the engines stand.
if ( row < 0.5 && inz > 0.0 ) { float lane = d < 0.0 ? rx - 5.5 : k - 11.0; tar *= 1.0 - 0.08 * smoothstep( 0.6, 0.1, abs( abs( abs( lane - 3.75 ) - 1.85 ) - 0.78 ) ); }
if ( row * inz > 0.0 ) {
  dx = min( abs( k - 2.9 ), abs( k - 8.1 ) ); at = lHash( vec2( floor( sz ), floor( rx / 5.5 ) ) );
  tar *= 1.0 - 0.5 * smoothstep( 0.55, 0.1, length( vec2( dx + 0.5 * ( at - 0.5 ), ( fract( sz ) - 0.5 ) * 2.74 ) ) - 0.5 * ( soil - 0.4 ) ) * smoothstep( 0.45, 0.95, at );
  paint = max( lLine( abs( fract( sz + 0.5 ) - 0.5 ) * 2.74, 0.05, w.y ) * step( 0.3, k < 5.5 ? k : 11.0 - k + step( rx, 6.0 ) * 9.0 ) , d > 0.0 ? lLine( abs( k - 5.5 ), 0.05, w.x ) : 0.0 );
}
// The two crossings.
float cx = ${f(PD.XE)} - vLot.x, cz = ${f(PD.ZF - PD.SBZ)} - vLot.y; cx = min( abs( cx - 5.0 ), abs( cx - 18.0 ) );
if ( cz > 4.4 && cz < 12.0 && cx < 2.95 ) paint = max( paint, lLine( abs( fract( cx / 0.9 + 0.5 ) - 0.5 ) * 0.9, 0.23, w.x ) );
paint *= 1.0 - 0.85 * smoothstep( 0.42, 0.62, 0.55 * soil + 0.45 * grit );
diffuseColor.rgb = mix( tar, vec3( 0.52, 0.355, 0.07 ) * ( 0.62 + 0.62 * grit ), paint * 0.88 );
// The shade each lamp's drum stands in.
if ( d > 0.0 ) diffuseColor.rgb *= 1.0 - 0.5 * smoothstep( 0.72, 0.3, length( vec2( k - 5.5, min( abs( vLot.y + 1199.0 ), abs( vLot.y + 1246.0 ) ) ) ) );
float snw = 0.0, wet = 0.0;
if ( uSnowAt.x > 0.003 ) {
  // How far in from the edge of what the plough took (metres, less than nothing in the lanes), and that edge as a blade leaves it: ragged.
  float c = uSnowAt.x, some = smoothstep( 0.0, 0.18, c ), lane = d < 0.0 ? rx - 5.5 : k - 11.0;
  float deep = min( row > 0.5 ? ( d < 0.0 ? 5.5 - rx : min( k, 11.0 - k ) ) : - min( lane, 7.5 - lane ), min( sz, ${n}.0 - sz ) * ${f(STALL.w)} );
  float e = deep - 0.25 + 1.5 * ( soil - 0.5 ) + 0.9 * ( g.a - 0.5 ) + 0.35 * ( grit - 0.5 );
  // (Deepest where two cars' noses meet; trodden and thin where one stood through the storm.)
  float keep = mix( - 0.62, 0.22, smoothstep( - 0.35, 0.45, e ) ) + 0.34 * smoothstep( 0.3, 3.2, e );
  if ( at > 0.84 ) {
    vec2 car = vec2( dx / 2.5, abs( fract( sz ) - 0.5 ) / 0.42 ); car *= car;
    keep -= ( 0.45 + 1.6 * ( at - 0.84 ) ) * smoothstep( 1.15, 0.35, sqrt( dot( car, car ) ) + 0.9 * ( soil - 0.5 ) + 0.7 * ( g.a - 0.5 ) );
  }
  // (Two ruts where a car came and went.)
  else if ( at > 0.5 && row > 0.5 ) keep -= 0.5 * smoothstep( 0.17, 0.07, abs( abs( fract( sz ) - 0.5 + 0.12 * ( at - 0.65 ) + 0.05 * ( soil - 0.5 ) ) - 0.27 ) ) * ( 0.6 + 0.8 * g.a );
  keep += ( c - 0.6 ) * 0.8 + 0.8 * ( tone - 0.5 ) + 0.5 * ( soil - 0.5 ) + 0.4 * ( grit - 0.5 );
  snw = max( smoothstep( 0.0, 0.16, keep ), 0.3 * smoothstep( - 0.42, - 0.05, keep ) ) * some; wet = some * ( 1.0 - snw );
  vec3 pack = mix( vec3( 0.3, 0.295, 0.29 ), vec3( 0.6, 0.63, 0.68 ), smoothstep( 0.0, 0.6, keep - 0.25 * smoothstep( 0.9, 0.1, abs( e - 0.35 ) ) ) );
  diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.4 * some ), pack * ( 0.62 + 0.4 * soil + 0.22 * grit + 0.14 * tone ), snw );
}
// Rain: all of it dark, and water standing where the paving has sunk.
float film = 0.0;
if ( uWet > 0.003 ) {
  film = uWet * ( 1.0 - snw ) * smoothstep( 0.03, 0.12, ${lite ? '0.7 * tone + 0.3 * soil' : '0.65 * tone + 0.35 * soil'} - 0.62 + 0.06 * uWet );
  diffuseColor.rgb *= 1.0 - uWet * ( 1.0 - snw ) * ( 0.34 + 0.2 * film ); wet = max( wet, uWet * ( 1.0 - snw ) );
}`)
      .replace('#include <emissivemap_fragment>', 'if ( uNight > 0.01 ) totalEmissiveRadiance += lotLamps( vLot, diffuseColor.rgb );')
      .replace('#include <opaque_fragment>', /* glsl */ `#ifdef USE_FOG
if ( uWet > 0.003 ) {
  // The water throws back the sky low down, which is the fog's colour: no picture to look up.
  float fr = pow( 1.0 - saturate( dot( normalize( vViewPosition ), normalize( normal ) ) ), 5.0 );
  outgoingLight = mix( outgoingLight, fogColor * 0.9, saturate( uWet * ( 1.0 - snw ) * fr * ${lite ? '0.4' : '0.3'} + film * ( 0.05 + 0.5 * fr ) ) );
}
#endif
#include <opaque_fragment>`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( mix( mix( 0.96 - 0.1 * tone, 0.75, paint ) * ( 1.0 - 0.5 * wet ), 0.06, film ), 0.72, snw );')
      .replace('#include <normal_fragment_maps>', lite ? '' : '{ vec2 b = lean * mix( 0.8, 0.5, max( snw, wet ) ) * ( 1.0 - 0.94 * film ) * smoothstep( 0.03, 0.006, max( w.x, w.y ) ); normal = normalize( normal + ( viewMatrix * vec4( b.x, 0.0, b.y, 0.0 ) ).xyz ); }');
  };
  m.customProgramCacheKey = () => 'pd-lot' + (lite ? '-lite' : '');
  return m;
}

/** The islands: a cast kerb and rough grass, told apart by which way is up and how high. */
export function islandMaterial(Y: number, lite: boolean, night: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSheet = URB.tex; sh.uniforms.uNight = night; sh.uniforms.uWet = { value: 0 };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vH; uniform sampler2D uSheet;' + LAMPS)
      .replace('#include <emissivemap_fragment>', 'if ( uNight > 0.01 ) totalEmissiveRadiance += lotLamps( vH.xz, diffuseColor.rgb );')
      .replace('#include <color_fragment>', `
vec4 i1 = texture2D( uSheet, vH.xz / 1.1 ), i2 = texture2D( uSheet, vH.xz / 4.7 );
if ( vH.y > ${(Y + 0.165).toFixed(3)} ) {
  // Lawn that nobody waters: thin where people cut across, clover here and there.
  diffuseColor.rgb = mix( vec3( 0.085, 0.125, 0.038 ), vec3( 0.2, 0.18, 0.085 ), smoothstep( 0.4, 0.75, i2.a ) ) * ( 0.45 + 1.1 * i1.b ) * ( 0.8 + 0.4 * i1.a ) * ${lite ? '1.9' : '1.15'};
} else {
  float j = abs( fract( ( vH.x + vH.z ) / 3.0 ) - 0.5 ) * 3.0, f = fwidth( vH.x + vH.z );
  diffuseColor.rgb = vec3( 0.46, 0.44, 0.4 ) * ( 0.75 + 0.4 * i1.b ) * ( 0.8 + 0.35 * i2.a ) * ( 1.0 - 0.5 * ( 1.0 - smoothstep( 0.01, 0.01 + f, j ) ) * min( 1.0, 0.02 / f ) ) * mix( 0.6, 1.0, smoothstep( ${(Y + 0.02).toFixed(3)}, ${(Y + 0.12).toFixed(3)}, vH.y ) );
}`);
  };
  m.customProgramCacheKey = () => 'pd-island';
  return m;
}

/** What the plough and the shovels left: a ridge on each island by the avenue, a collar round every lamp. World metres; show(cover) each frame. */
export function snowHeaps(Y: number, lite: boolean, night: { value: number }): { mesh: THREE.Mesh; show: (cover: number) => void } {
  let seed = 7; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lump = (x: number, z: number): number => 0.5 + 0.25 * Math.sin(x * 2.3 + z * 1.1) + 0.15 * Math.sin(x * 5.1 - z * 3.7) + 0.1 * Math.sin(z * 7.9 + x * 0.7);
  const heap = (nu: number, nv: number, round: boolean, at: (u: number, v: number) => [number, number, number]): THREE.BufferGeometry => {
    const pos: number[] = [], col: number[] = [], idx: number[] = [], w = nu + 1;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const [x, h, z] = at(i / nu, j / nv); pos.push(x, h, z);
      // Grit and salt show at the foot and on whatever the plough pushed last.
      const d = Math.min(1, Math.max(0, 0.75 - h * 1.1 + 0.45 * (lump(x * 1.7, z * 1.7) - 0.5) + 0.2 * rnd())) * Math.min(1, h / 0.16);
      col.push(0.62 - 0.26 * d, 0.65 - 0.3 * d, 0.7 - 0.36 * d);
      if (i < nu && j < nv) { const a = j * w + i; idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    if (round) { // One normal where the ring closes.
      const n = g.getAttribute('normal') as THREE.BufferAttribute;
      for (let j = 0; j <= nv; j++) { const a = j * w, b = a + nu, v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
    }
    return g;
  };
  const parts: THREE.BufferGeometry[] = [];
  for (const c of LOT_COLS) {
    if (c.kind !== 'D') continue;
    const mx = (c.x0 + c.x1) / 2 + (rnd() - 0.5), zc = STALL.z0 - 1.3, L = 4 + rnd(), W = 1.35, H = 0.75 + 0.35 * rnd();
    parts.push(heap(lite ? 9 : 22, lite ? 4 : 8, false, (u, v) => {
      const a = u * 2 - 1, b = v * 2 - 1, x = mx + a * L, z = zc + b * W * (0.85 + 0.3 * lump(x * 0.8, 3));
      return [x, Math.max(0, (1 - a * a * a * a) * (1 - b * b) * H * (0.65 + 0.7 * lump(x, z)) + 0.14) - 0.02, z];
    }));
  }
  for (const [lx, lz] of LOT_LAMPS) {
    const R = 1 + 0.35 * rnd(), H = 0.26 + 0.16 * rnd(), o = rnd() * 6;
    parts.push(heap(lite ? 7 : 14, lite ? 2 : 4, true, (u, v) => {
      const a = -u * Math.PI * 2, r = 0.28 + v * R * (0.75 + 0.5 * lump(Math.cos(a) + o, Math.sin(a)));
      const x = lx + Math.cos(a) * r, z = lz + Math.sin(a) * r;
      return [x, Math.max(-0.02, H * (1 - v * v) * (0.7 + 0.6 * lump(x, z)) - 0.02 * v), z];
    }));
  }
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  m.userData.noSnow = true;
  {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSheet = URB.tex; sh.uniforms.uNight = night; sh.uniforms.uWet = { value: 0 };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vH;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vH; uniform sampler2D uSheet;' + LAMPS)
        .replace('#include <emissivemap_fragment>', 'if ( uNight > 0.01 ) totalEmissiveRadiance += lotLamps( vH.xz, diffuseColor.rgb );');
      if (!lite) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nvec4 hs = texture2D( uSheet, ( vH.xz + vH.y * 0.7 ) / 1.3 ); diffuseColor.rgb *= 0.86 + 0.28 * hs.b;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize( normal + ( viewMatrix * vec4( hs.r - 0.5, 0.0, hs.g - 0.5, 0.0 ) ).xyz * 0.7 * smoothstep( 0.03, 0.006, fwidth( vH.x ) + fwidth( vH.z ) ) );');
    };
    m.customProgramCacheKey = () => 'pd-heaps' + (lite ? '-lite' : '');
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), m);
  mesh.name = 'pardons-heaps'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.visible = false;
  let was = -1;
  return { mesh, show: (cover) => {
    if (Math.abs(cover - was) < 0.02) return;
    was = cover; mesh.visible = cover > 0.12;
    const h = Math.min(1, 0.35 + cover);
    mesh.matrix.makeScale(1, h, 1).setPosition(0, Y + 0.03, 0); mesh.matrixWorldNeedsUpdate = true;
  } };
}

/** The far shapes' picture; a grey stand-in if it will not come. */
export async function farPicture(): Promise<THREE.Texture | null> {
  const url = 'models/pardons_out_lo.webp', k = await loadKtx(url, { srgb: true, flip: false, anisotropy: 2 });
  if (k) return k;
  const b = await assets.blob(url);
  if (!b || b.size < 100 || !b.type.startsWith('image')) return null;
  const at = URL.createObjectURL(b);
  try {
    const t = await new THREE.TextureLoader().loadAsync(at);
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2; t.needsUpdate = true;
    return t;
  } catch { return null; } finally { URL.revokeObjectURL(at); }
}

/** Phones, from afar: the picture, and at night what in it is lit (the colour's alpha, in sixteenths: GLOW_ in pardons_lot.py). */
export function farMaterial(map: THREE.Texture | null, night: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.85 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform float uNight;' + WALL_WASH)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
float lit = floor( vColor.a * 16.0 + 0.5 ), day = 1.0 - uNight; diffuseColor.a = 1.0; vec3 oE = vec3( 0.0 );
if ( lit == 4.0 ) {
  float red = smoothstep( 0.12, 0.3, diffuseColor.r - diffuseColor.g );
  if ( vP.y < 3.7 ) oE = diffuseColor.rgb * 0.1 * day + ( diffuseColor.rgb * 3.2 + vec3( 0.1, 0.095, 0.08 ) ) * uNight * step( 0.6, vP.x ) * step( vP.x, ${(PD.SEW - 0.6).toFixed(1)} );
  else oE = diffuseColor.rgb * ( 0.2 * day + uNight * ( vP.y < 4.46 ? 0.2 : 0.14 + 0.72 * red ) );
} else if ( lit == 8.0 ) oE = vec3( 1.0, 0.93, 0.8 ) * mix( 0.06, 2.0, uNight );
else if ( lit == 12.0 ) oE = diffuseColor.rgb * ( 0.14 * day + 0.85 * uNight );
else if ( lit == 14.0 && uNight > 0.01 ) {
  bool dock = vP.z < - 63.0, end = vP.x < 0.01 || vP.x > ${(PD.SW - 0.01).toFixed(2)};
  float per = dock ? 6.0 : 12.0, x = ( dock ? vP.x - 59.0 : end ? vP.z + 4.0 : vP.x - 4.0 ) / per, dy = ( dock ? 4.8 : 5.05 ) - vP.y;
  x = abs( fract( x + 0.5 ) - 0.5 ) * per;
  oE = diffuseColor.rgb * wallWash( x, dy, uNight );
}`).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += oE;');
  };
  m.customProgramCacheKey = () => 'pd-far';
  return m;
}

/** The sales floor as it is seen from out in the lot: lamps in rows under a pale ceiling, shelf ends, a bright floor. Drawn once; no download. */
export function insidePicture(): THREE.CanvasTexture {
  const W = 1024, H = 144, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!, vy = 74; let seed = 23; const r = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const fill = (col: string, x: number, y: number, w: number, h: number): void => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  let g = c.createLinearGradient(0, 0, 0, vy); g.addColorStop(0, '#b9bab6'); g.addColorStop(1, '#d6d5cf'); c.fillStyle = g; c.fillRect(0, 0, W, vy);
  g = c.createLinearGradient(0, vy, 0, H); g.addColorStop(0, '#c9c4b7'); g.addColorStop(1, '#8f8a7e'); c.fillStyle = g; c.fillRect(0, vy, W, H - vy);
  // Lamps: a row for every few metres in, smaller and closer together toward the back.
  for (let k = 1; k < 9; k++) { const s = 1 / (0.6 + k * 0.55), y = vy - 82 * s; if (y < 0) continue; for (let x = -12; x <= 12; x++) fill('#fffdf2', W / 2 + x * 118 * s - 17 * s, y, 34 * s, Math.max(1.2, 9 * s)); }
  fill('#dcdbd6', 0, vy - 14, W, 20); fill('#a83238', 0, vy - 5, W, 3);
  // Shelf ends, three rows of them, the far ones first.
  const goods = ['#8c8068', '#74403c', '#4c5e70', '#a8946a', '#b9b4a6', '#5f7258', '#6c5f54', '#96705a'];
  for (const [s, y] of [[0.42, 90], [0.62, 101], [0.9, 117]]) {
    for (let x = (s * 97) % 30 - 20; x < W; x += 88 * s + 26 * s * (1 + r())) {
      const w = 62 * s, h = 46 * s; if (r() < 0.12) continue;
      fill('#7d7a73', x, y - h, w, h); fill('rgba(60,54,46,0.35)', x - 3, y, w + 6, 3 * s);
      for (let i = 0; i < 4; i++) { const t = y - h + (i + 0.2) * h / 4.3; fill('#5a5751', x + 1, t, w - 2, h / 5.2); for (let u = x + 2; u < x + w - 3;) { const q = (3 + 6 * r()) * s; fill(goods[Math.floor(r() * goods.length)], u, t + h / 5.2 * (0.1 + 0.3 * r()), Math.min(q * 0.9, x + w - 2 - u), h / 5.2 * 0.72); u += q; } }
      fill('#8c2a2e', x, y - 2.5 * s, w, 2.5 * s);
    }
  }
  // The service desk, the front ceiling with its red edge.
  fill('#8d2329', 30, 100, 270, 28); fill('#26272a', 26, 97, 278, 4);
  fill('#c9c9c4', 0, 0, W, 9); fill('#a02027', 0, 9, W, 7);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
