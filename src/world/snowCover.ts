// Snow lying on everything that faces the sky: roofs, ground, lawns, tree crowns, parked cars, benches, the tops of
// lamp posts. No geometry changes and no per-object work: one term in the lit shaders of every standard, Lambert and
// Phong material, from the surface's world normal (with its normal map) and the one accumulation value the sky keeps
// (Sky.snowCover, 0 bare to 1 deep). The term sits behind a uniform branch, so on a day without snow it costs one
// comparison a pixel.
//
// How it reaches every material without touching the files that make them: Material.prototype.onBeforeCompile
// becomes an accessor. A material that sets its own hook (materials.ts, floraAssets.ts, vehicle.ts ...) stores it
// through the setter and the getter hands three a wrapper that runs that hook and then this one. The default program
// cache key is replaced to match (the material's own hook's text, so two materials with different hooks never share
// a program); a material with its own customProgramCacheKey keeps it, and its programs still get the term because
// the term's text does not change.
//
// Opt out: material.userData.noSnow = true (the snowbanks, which are snow already). Roads: userData.snowRoad, a
// slushier, patchier cover that traffic keeps thin: bare wet wheel tracks where the lanes run (userData.snowLanes: the
// road's width and its lane centres' distances from the middle, in metres, u being across the road), slush between them. Interiors that face up would take snow too: mark their floors noSnow.

import * as THREE from 'three';
import { URB } from './urbanDetail';

/** x: cover 0..1. y: 1 on the presets that can afford the noise, else 0. */
export const SNOW_U = { value: new THREE.Vector2(0, 1) };

const SNOW_FRAG = /* glsl */ `
#ifndef SNOW_SKIP
if ( uSnow.x > 0.003 ) {
  vec3 sN = inverseTransformDirection( normal, viewMatrix );
  vec3 sW = ( - vViewPosition - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix );
  float c = uSnow.x;
  #ifdef SNOW_SCALE
    // A material's own say per pixel (vehicle.ts: none on a burnt-out car).
    c *= SNOW_SCALE;
  #endif
  #ifdef SNOW_ROOF
    // Under a roof (character.ts: people in a store).
    if ( SNOW_ROOF( sW ) ) c = 0.0;
  #endif
  // Too steep to hold any, whatever the noise says (most of a town is walls): the noise is not worked out there.
  // (Not as urbanDetail.ts's one-pass loop: written so, the road lost its broken edges and the lawns their hollows.)
  #ifdef SNOW_ROAD
    float sOn = 1.0;
  #else
    float sOn = step( 1.02 - 0.72 * c - 0.25 * ( 1.2 - c ), sN.y ) * step( 0.001, c );
  #endif
  // The noise only where the preset affords it (uSnow.y): without it the cover is even, and the eight hashes are skipped
  // (they used to run and then be mixed away).
  float sn = 0.5; vec2 sG = vec2( 0.0 );
  #ifndef SNOW_LITE
  #ifndef SNOW_ROAD
  if ( uSnow.y > 0.5 && sOn > 0.5 )
  #endif
  {
    vec2 sp = sW.xz * 0.37;
    vec2 si = floor( sp ), sf = fract( sp );
    sf = sf * sf * ( 3.0 - 2.0 * sf );
    sn = mix( mix( snowHash( si ), snowHash( si + vec2( 1.0, 0.0 ) ), sf.x ), mix( snowHash( si + vec2( 0.0, 1.0 ) ), snowHash( si + vec2( 1.0, 1.0 ) ), sf.x ), sf.y );
    vec2 sq = sW.xz * 1.9 + 7.3, sqi = floor( sq ), sqf = fract( sq );
    vec2 sqd = 6.0 * sqf * ( 1.0 - sqf );
    sqf = sqf * sqf * ( 3.0 - 2.0 * sqf );
    float h00 = snowHash( sqi ), h10 = snowHash( sqi + vec2( 1.0, 0.0 ) ), h01 = snowHash( sqi + vec2( 0.0, 1.0 ) ), h11 = snowHash( sqi + vec2( 1.0, 1.0 ) );
    float sn2 = mix( mix( h00, h10, sqf.x ), mix( h01, h11, sqf.x ), sqf.y );
    // Which way the drifts slope: the same noise's own gradient, so snow has soft hollows for the light to catch.
    sG = vec2( mix( h10 - h00, h11 - h01, sqf.y ), mix( h01 - h00, h11 - h10, sqf.x ) ) * sqd;
    sn = sn * 0.7 + 0.3 * sn2;
  }
  #endif
  // Steeper faces hold snow only once it is deep; patchy at first, from the noise.
  float up = sN.y + ( sn - 0.5 ) * 0.5 * ( 1.2 - c );
  float above = step( -0.6, sW.y );
  #ifdef SNOW_LITE
    // Low's roads: dark asphalt with white snow along the kerbs and a few clean-edged scraps between the wheels. The shapes come from
    // the blotches in the phones' street sheet, read at two sizes and turned so that they never line up with the road: cheaper than
    // the hashes below, and without their squares.
    float side = 0.12, rut = 0.0, clear = 0.0, sFar = length( vViewPosition );
    #ifdef USE_MAP
    if ( uSnowLane.x > 0.0 ) {
      float lx = abs( vMapUv.x - 0.5 ) * uSnowLane.x;
      float ld = min( abs( abs( lx - uSnowLane.y ) - 0.82 ), abs( abs( lx - uSnowLane.z ) - 0.82 ) );
      rut = 1.0 - smoothstep( 0.2, 0.62, ld );
      side = smoothstep( 1.9, 0.5, 0.5 * uSnowLane.x - lx );
      // The yellow line stays clear of all but deep snow.
      clear = 0.4 * ( 1.0 - smoothstep( 0.35, 0.8, lx ) );
    }
    #endif
    float n1 = texture2D( uSnowTex, mat2( 0.8, 0.6, - 0.6, 0.8 ) * sW.xz / 11.0 ).r - 0.5;
    float n2 = texture2D( uSnowTex, mat2( 0.6, - 0.8, 0.8, 0.6 ) * sW.xz / 37.0 ).r - 0.5;
    float keep = c * 1.35 - 0.62 + 0.62 * side - 0.85 * rut + 1.5 * n1 + 1.7 * n2 - ( 0.2 + clear ) * ( 1.0 - smoothstep( 0.45, 0.95, c ) );
    float s = smoothstep( 0.0, 0.05 + 0.002 * sFar, keep ) * smoothstep( 0.55, 0.8, sN.y ) * smoothstep( 0.0, 0.18, c ) * above;
    vec3 sCol = mix( vec3( 0.5, 0.51, 0.53 ), vec3( 0.80, 0.83, 0.88 ), smoothstep( 0.02, 0.16, keep ) );
    // In deep snow the wheel tracks are slush, not black stripes.
    s = max( s, 0.24 * smoothstep( 0.5, 0.8, c ) * above );
    diffuseColor.rgb *= 1.0 - 0.38 * smoothstep( 0.02, 0.3, c ) * above;
  #elif defined( SNOW_ROAD )
    // Ploughed and driven on: the wheels keep two tracks a lane down to wet asphalt, grey slush lies between them and
    // along the middle, and the snow the plough missed stays white toward the kerbs.
    float rut = 0.0, side = 0.35, rough = 1.0, dirt = 0.0, slush = 0.34;
    #ifdef USE_MAP
    if ( uSnowLane.x > 0.0 ) {
      float lx = abs( vMapUv.x - 0.5 ) * uSnowLane.x;
      float ld = min( abs( abs( lx - uSnowLane.y ) - 0.82 ), abs( abs( lx - uSnowLane.z ) - 0.82 ) );
      rut = 1.0 - smoothstep( 0.12, 0.62, ld + ( sn - 0.5 ) * 0.5 );
      side = smoothstep( 1.9, 0.5, 0.5 * uSnowLane.x - lx );
      dirt = 1.0 - smoothstep( 0.35, 1.5, ld + ( sn - 0.5 ) * 0.9 );
    }
    #endif
    // Town streets, junctions and lots have no lanes to go by: thin old snow in broad soft patches on wet asphalt.
    // No slush there: with no wheel tracks to end it, it lay as a grey film over the whole crossing.
    if ( uSnowLane.x <= 0.0 ) { side = 0.12; rough = 0.45; slush = 0.0; }
    float keep = c * 1.35 - 0.62 + 0.62 * side - 0.85 * rut + ( sn - 0.5 ) * 0.9, grain = 0.0, sFar = length( vViewPosition );
    // (0.31 is the most the grain can add: in a bare wheel track, or under whole snow, it cannot show.)
    if ( sFar < 60.0 && keep > -0.31 && keep < 0.93 ) {
      // Broken edges, for as far as they are wider than a pixel.
      vec2 g = sW.xz * 6.3, gi = floor( g ), gf = fract( g ); gf = gf * gf * ( 3.0 - 2.0 * gf );
      grain = 0.62 * ( mix( mix( snowHash( gi ), snowHash( gi + vec2( 1.0, 0.0 ) ), gf.x ), mix( snowHash( gi + vec2( 0.0, 1.0 ) ), snowHash( gi + vec2( 1.0, 1.0 ) ), gf.x ), gf.y ) - 0.5 ) * ( 1.0 - smoothstep( 15.0, 60.0, sFar ) );
      if ( sFar < 24.0 ) {
        g = sW.xz * 17.0 + 3.1; gi = floor( g ); gf = fract( g );
        grain += 0.6 * ( mix( mix( snowHash( gi ), snowHash( gi + vec2( 1.0, 0.0 ) ), gf.x ), mix( snowHash( gi + vec2( 0.0, 1.0 ) ), snowHash( gi + vec2( 1.0, 1.0 ) ), gf.x ), gf.y ) - 0.5 ) * ( 1.0 - smoothstep( 8.0, 24.0, sFar ) );
      }
    }
    keep += grain * 0.5 * rough;
    float s = smoothstep( 0.0, 0.18, keep ) * smoothstep( 0.55, 0.8, sN.y ) * smoothstep( 0.0, 0.18, c ) * above;
    vec3 sCol = mix( vec3( 0.36, 0.36, 0.37 ), vec3( 0.80, 0.83, 0.88 ), smoothstep( 0.12, 0.62, keep ) );
    // Snow beside the wheels is splashed grey-brown, and thin slush lies in its broken edges.
    sCol *= mix( vec3( 1.0 ), vec3( 0.86, 0.84, 0.81 ), dirt );
    s = max( s, smoothstep( 0.0, 0.18, c ) * above * slush * smoothstep( -0.06, 0.02, keep ) );
    // What shows between is wet.
    float melt = smoothstep( 0.02, 0.3, c ) * above;
    diffuseColor.rgb *= 1.0 - 0.38 * melt;
    #ifdef STANDARD
      roughnessFactor *= 1.0 - 0.45 * melt;
    #endif
  #else
    float sLo = 1.02 - 0.72 * c, sHi = 1.12 - 0.55 * c;
    #ifdef SNOW_SCALE
      // Cars on phones: with no noise to break it up, a thin cover drew the few big triangles of a bonnet's nose as hard
      // wedges. A wider edge while the snow is thin lets it fade out instead.
      sLo -= 0.26 * ( 1.0 - c ) * ( 1.0 - uSnow.y ); sHi += 0.14 * ( 1.0 - c ) * ( 1.0 - uSnow.y );
    #endif
    float s = smoothstep( sLo, sHi, up ) * smoothstep( 0.0, 0.18, c ) * above;
    vec3 sCol = vec3( 0.84, 0.87, 0.93 ) * ( 0.86 + 0.14 * sn );
  #endif
  diffuseColor.rgb = mix( diffuseColor.rgb, sCol, s );
  #ifdef STANDARD
    roughnessFactor = mix( roughnessFactor, 0.72, s );
    metalnessFactor = mix( metalnessFactor, 0.0, s );
  #endif
  normal = normalize( mix( normal, nonPerturbedNormal, s * 0.8 ) );
  // Soft hollows and wind ripples on what lies flat, so a snowed-over lawn is not a sheet of paper.
  if ( uSnow.y > 0.5 ) normal = normalize( normal - ( viewMatrix * vec4( sG.x, 0.0, sG.y, 0.0 ) ).xyz * ( 0.16 * s * max( sN.y, 0.0 ) ) );
  totalEmissiveRadiance *= 1.0 - s;
}
#endif
`;

const SNOW_HEAD = /* glsl */ `
uniform vec2 uSnow;
float snowHash( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
`;

const POINTS = ['#include <lights_physical_fragment>', '#include <lights_lambert_fragment>', '#include <lights_phong_fragment>'];

type Hook = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void;
interface Hooked { _obc?: Hook; _obcW?: Hook; userData: Record<string, unknown> }

function snowHook(this: THREE.Material, sh: THREE.WebGLProgramParametersWithUniforms): void {
  const m = this as unknown as Hooked & THREE.Material;
  if (m.userData.noSnow || !enabled) return;
  if (!(m as THREE.MeshStandardMaterial).isMeshStandardMaterial && !(m as THREE.MeshLambertMaterial).isMeshLambertMaterial
    && !(m as THREE.MeshPhongMaterial).isMeshPhongMaterial) return;
  const f = sh.fragmentShader;
  const at = POINTS.find((p) => f.includes(p));
  if (!at || !f.includes('#include <normal_fragment_begin>') && !f.includes('nonPerturbedNormal')) return;
  sh.uniforms.uSnow = SNOW_U;
  const lite = SNOW_U.value.y < 0.5;
  if (m.userData.snowRoad) {
    const l = m.userData.snowLanes as number[] | undefined;
    sh.uniforms.uSnowLane = { value: new THREE.Vector3(l?.[0] ?? 0, l?.[1] ?? 0, l?.[2] ?? l?.[1] ?? 0) };
    if (lite) sh.uniforms.uSnowTex = URB.tex;
  }
  sh.fragmentShader = (m.userData.snowRoad ? '#define SNOW_ROAD\nuniform vec3 uSnowLane;\n' + (lite ? '#define SNOW_LITE\nuniform sampler2D uSnowTex;\n' : '') : '') + SNOW_HEAD
    + f.replace(at, SNOW_FRAG + at);
}

let installed = false;
let enabled = true;

/** Once, before any material compiles. `on` false (a preset that cannot afford it): the hook adds nothing. */
export function installSnowCover(on: boolean): void {
  enabled = on;
  if (installed) return;
  installed = true;
  const proto = THREE.Material.prototype as unknown as Hooked & { customProgramCacheKey(): string };
  Object.defineProperty(proto, 'onBeforeCompile', {
    configurable: true,
    get(this: Hooked): Hook {
      const own = this._obc;
      if (!own) return snowHook as unknown as Hook;
      if (!this._obcW) {
        const self = this as unknown as THREE.Material;
        this._obcW = (sh, r) => { own.call(self, sh, r); snowHook.call(self, sh); };
      }
      return this._obcW;
    },
    set(this: Hooked, fn: Hook) { this._obc = fn; this._obcW = undefined; },
  });
  // The key says whether snow went in, so an opted-out material (userData.noSnow) never shares a program with a snowy
  // one that has the same settings (audit WLD1-BUG-06; fauna/plow/cabView had worked round it with keys of their own).
  proto.customProgramCacheKey = function (this: Hooked): string {
    const tag = !enabled || this.userData.noSnow ? '|noSnow' : this.userData.snowRoad ? '|snowR' : '|snow';
    return (this._obc ? this._obc.toString() : '') + tag;
  };
}
