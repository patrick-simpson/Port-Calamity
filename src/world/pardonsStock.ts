// Pardon's Surplus & Salvage, store unit 2: the sales floor stocked, lit and peopled.
//
// The layout and the fixture kit come from tools/blender/buildings.py `-- --stock` (its header has the contract):
//   models/pardons_stock.json  fixtures [kit, x, z, rot, dept] and gondola runs [x, z0, z1, dept, height], store frame
//   models/pardons_kit.glb     one mesh per fixture (gondolas, endcaps, racks, furniture, roll racks, carts, registers) and one for across the store (<name>_f)
//   models/pardons_lm.webp     the floor light baked in Cycles: R the floor with its contact shadows, G what the goods get a metre up, B the ceiling (tools/blender/pardons_light.py)
// The goods on the shelves are put out here: a few unit shapes (pardonsGoods.ts) instanced by department, each instance
// wearing one cell of a sheet of labels drawn in the browser (pardonsLabels.ts, invented brands only); both files are
// fetched when the store is stocked. Everything inside is unlit (MeshBasicMaterial) with its light read from the baked map
// by world position, so the whole interior costs no lights and nothing at all once the interior group is hidden.
// The floor adds a glossy reflection of the troffer grid worked out in the shader (no reflection pass).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Game } from '../core/game';
import type { Look, Person } from '../core/api';
import { assets } from '../core/assets';
import { loadKtx } from '../core/ktx';
import { inSlices, type Slices } from '../core/slices';
import { RNG } from '../core/util';
import { CORRALS, LOOSE, PD, pdRect } from './pardonsSite';
import type { Rect } from './pardonsGoods';

type Fx = [string, number, number, number, number];
type Run = [number, number, number, number, number];
interface StockFile { fx: Fx[]; runs: Run[]; depts: string[] }

function rnd(seed: number): () => number { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ── Baked light, shared by every interior material ─────────────────────────────
export const LM = {
  uLm: { value: null as THREE.Texture | null },
  uLmT: { value: new THREE.Vector4(PD.XE, PD.ZF, 1 / PD.SW, 1 / (PD.SD + PD.SBZ)) },
  uLmY: { value: 0 },
  uLmK: { value: 1.0 },
  uGloss: { value: 1.0 },
  /** Floor wear in the store frame (same mapping as uLm): R the worn traffic paths, G scuffs and cart-wheel marks. */
  uWear: { value: null as THREE.Texture | null },
};
const W_LIGHT = new THREE.DataTexture(new Uint8Array([200, 200, 0, 255]), 1, 1);
W_LIGHT.needsUpdate = true;
LM.uLm.value = W_LIGHT;
const NO_WEAR = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
NO_WEAR.needsUpdate = true;
LM.uWear.value = NO_WEAR;

/**
 * Make an unlit material read the baked light: 'floor' (R, a pool under each troffer, the worn paths and scuffs, and the
 * troffers' reflection), 'obj' (G, darker low down: fixtures, goods, the walls) or 'ceil' (B, the ceiling's own light).
 *
 * With `fix` (pardonsFinish.ts) the pieces are drawn in what they are made of; `what`: 'cart' (its wires are cut out) or 'room' (the
 * walls and counters: another list of finishes, and no aIn, only the colour's alpha).
 */
export function bakedLight<T extends THREE.MeshBasicMaterial>(mat: T, kind: 'floor' | 'obj' | 'ceil', atlas: boolean | 'tray' | 'shelf' = false, fix: typeof import('./pardonsFinish') | null = null, close = false, lite = false, what: '' | 'cart' | 'room' = ''): T {
  mat.defines = { ...(mat.defines ?? {}), ...(kind === 'floor' ? { LM_FLOOR: '' } : {}), ...(kind === 'ceil' ? { LM_CEIL: '' } : {}), ...(atlas === true ? { USE_ATLAS: '' } : {}), ...(atlas === 'tray' ? { USE_TRAY: '' } : {}), ...(atlas === 'shelf' ? { USE_SHELF: '' } : {}), ...(close ? { FX_NEAR: '' } : {}), ...(lite ? { FX_LITE: '' } : {}), ...(what ? { ['FX_' + what.toUpperCase()]: '' } : {}) };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LM); if (fix) { sh.uniforms.uSheet = fix.SHEET; sh.uniforms.uFix = fix.FIX; }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform vec4 uLmT; varying vec2 vLmUv; varying vec3 vLmW;
#ifdef USE_ATLAS
attribute vec4 aCell;
#endif
#ifdef USE_TRAY
attribute vec4 aCell; attribute vec4 aTop; attribute vec4 aRep; varying vec4 vTrU; varying vec3 vTrT; varying vec4 vTrA; varying vec4 vTrB; varying vec3 vTrP; varying vec3 vTrC; varying vec3 vTrN;
#endif
#ifdef USE_SHELF
#ifndef FX_ROOM
attribute vec4 aIn;
#endif
varying vec3 vIn; varying vec2 vKd;
#ifdef FX_NEAR
varying vec3 vNw;
#endif
#endif`)
      .replace('#include <color_vertex>', atlas !== 'shelf' ? '#include <color_vertex>' : `#include <color_vertex>
#ifdef FX_ROOM
vIn = position; vKd = vec2(0.0, floor(color.a * 16.0 + 0.5));
#else
vIn = aIn.xyz * 4.0; { float k = floor(aIn.w * 32767.0 + 0.5); vKd = vec2(floor(k / 16.0), mod(k, 16.0)); }
#endif
#ifdef USE_INSTANCING_COLOR
// Only cloth, hide and oak come in the colour this one was given (TINTED in pardonsFinish.ts).
if (vKd.y != 6.0 && (vKd.y < 8.0 || vKd.y > 10.0)) vColor.rgb = color.rgb;
#endif`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_ATLAS
vMapUv = (aCell.xy + uv * aCell.zw) / 16.0;
#endif
#ifdef USE_TRAY
{ float deep = aRep.z == 1.0 ? 3.0 : 1.0;
  vTrA = aCell; vTrB = aTop;
  if (uv.y > 3.5) {                  // an end of the row: the side panels of boxes, the cans behind
    vTrU = vec4(uv.x * deep, (uv.y - 4.0) * aRep.y, aRep.zw); vTrT = vec3(2.0, -position.z, 0.0);
    float cw = (aCell.z + 0.04) / 0.68; vTrB = aRep.z == 1.0 ? aCell : vec4(aCell.x + cw * 0.69, aCell.y, cw * 0.31 - 0.04, (aCell.w + 0.04) * 0.74 - 0.04);
  } else if (uv.y > 1.5) { vTrU = vec4(uv.x * aRep.x, (uv.y - 2.0) * deep, aRep.zw); vTrT = vec3(1.0, uv.y - 2.0, 0.0); }
  else { vTrU = vec4(uv * aRep.xy, aRep.zw); vTrT = vec3(0.0); }
  // The place and the eye in facings: x along the row, y up the stack, z out of it, a facing's width to one.
  mat4 tm = modelMatrix * instanceMatrix; vec3 e = cameraPosition - tm[3].xyz; float cw = length(tm[0].xyz) / aRep.x; vec3 k = vec3(aRep.xy, length(tm[2].xyz) / cw);
  vTrP = vec3(position.x + 0.5, position.yz) * k; vTrN = vec3(aRep.xy, floor(k.z + 0.5));
  vTrC = (vec3(dot(e, tm[0].xyz) / dot(tm[0].xyz, tm[0].xyz) + 0.5, dot(e, tm[1].xyz) / dot(tm[1].xyz, tm[1].xyz), dot(e, tm[2].xyz) / dot(tm[2].xyz, tm[2].xyz))) * k; }
#endif
`)
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 lw = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
lw = instanceMatrix * lw;
#endif
#ifdef FX_NEAR
vNw = normal;
#ifdef USE_INSTANCING
vNw = mat3(instanceMatrix) * vNw;
#endif
vNw = mat3(modelMatrix) * vNw;
#endif
lw = modelMatrix * lw; vLmW = lw.xyz; vLmUv = vec2((uLmT.x - lw.x) * uLmT.z, (uLmT.y - lw.z + 62.0) * uLmT.w); }`);
    if (atlas === 'tray') sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vTrU; varying vec3 vTrT; varying vec4 vTrA; varying vec4 vTrB; varying vec3 vTrP; varying vec3 vTrC; varying vec3 vTrN;
float tagHash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** How wide what stands here is at height y (0 to 1), its widest 1: a can, a jar or a bottle by its shoulder and neck, a pot, a lamp. */
float trWide(float y) {
  if (vTrU.z == 1.0) return 1.0;
  if (vTrU.z > 3.5) return y < 0.09 ? mix(0.34, 0.5, y / 0.09) : y < 0.2 ? 0.52 : y < 0.37 ? mix(0.52, 0.12, (y - 0.2) / 0.17) : y < 0.44 ? 0.12 : mix(1.0, 0.64, (y - 0.44) / 0.56);
  if (vTrU.w < 0.25) return y < 0.66 ? 0.87 : y < 0.69 ? 0.92 : y < 0.81 ? mix(0.92, 0.6, (y - 0.69) / 0.12) : y < 0.865 ? mix(0.6, 0.15, (y - 0.81) / 0.055) : 0.17;
  return y < vTrU.z ? 1.0 : mix(1.0, vTrU.w, clamp((y - vTrU.z) / ((1.0 - vTrU.z) * (vTrU.w < 0.4 ? 0.78 : 0.4)), 0.0, 1.0));
}`)
      // A row of facings on one flat card: the cell repeated along it and up its stack (mip level from the unbroken coordinates), with
      // the outline and the roundness of what it stands for: vTrU.z is 2 a box, 3 a bag, 4 a lamp, else how high its shoulder is; w its neck.
      .replace('#include <map_fragment>', `{
  vec2 f = fract(vTrU.xy); bool top = vTrT.x > 0.5 && vTrT.x < 1.5, side = vTrT.x > 1.5;
  vec4 rc = top || side ? vTrB : vTrA; vec2 k = rc.zw / 16.0, gx = dFdx(vTrU.xy), gy = dFdy(vTrU.xy);
  vec3 pw = fwidth(vTrP); float px = max(pw.x, pw.z);
  bool turned = vTrU.z < 1.5 || vTrU.z > 3.5;
  if (turned && px < 0.2) {
    // Near enough to count them: each stands there round, found by following the eye into the row, so that a card has the
    // sides, shoulders and lids of what it stands for from anywhere. What the eye goes between is the shelf.
    vec3 D = vTrP - vTrC; D /= max(length(D.xz), 1e-3) * vec3(1.0); bool can = vTrU.z == 1.0, hit = false;
    float t = 0.0, sh = 1.0; vec2 uv = vec2(0.0); vec4 cel = vTrA; const float R = 0.487;
    vec2 dx = abs(D.xz) + 1e-5, st = vec2(D.x < 0.0 ? 0.0 : 1.0, D.z < 0.0 ? 0.0 : 1.0);
    for (int i = 0; i < 5; i++) {
      vec3 p = vTrP + D * (t + 0.002); float col = floor(p.x), row = floor(p.z);        // row -1 is the front one
      if (col < 0.0 || col >= vTrN.x || row >= 0.0 || row < - vTrN.z || p.y < 0.0) break;
      vec2 o = vTrP.xz - vec2(col + 0.5, row + 0.5); float b = dot(o, D.xz), c = dot(o, o) - b * b, lay = can ? floor(vTrP.y) : 0.0, r = R, y = 0.0, at = 0.0; bool on = c < R * R;
      float own = tagHash2(vec2(col, row) + vTrA.xy * 7.0);
      if (i == 0 && top && dot(o, o) < pow(R * trWide(1.0), 2.0)) {
        hit = true; cel = vTrB; uv = 0.5 + vec2(o.x, o.y) * 0.97; sh = 1.06 * pow(0.62, - row - 1.0);
        if (!can) { cel = vTrA; uv = vec2(0.5, 0.985); sh = 1.08; }
        break;
      }
      for (int j = 0; j < 5 && on; j++) {
        at = - b - sqrt(max(0.0, r * r - c)); y = vTrP.y + D.y * at;
        if (can) break;
        r = R * trWide(clamp(y, 0.0, 1.0)); on = j < 3 || c < r * r;
      }
      bool far = false;
      if (!on && c < R * R && D.y < 0.0 && vTrU.z < 1.0) {        // past the neck and down on the shoulder behind it
        at = - b + sqrt(R * R - c); y = vTrP.y + D.y * at; far = on = y < vTrU.z; r = R; if (far) y = vTrU.z + 0.03;
      }
      if (on && y >= 0.0 && y <= vTrN.y + 0.01 && at > - 0.02) {
        vec2 n = (o + D.xz * at) / r; float a = atan(n.x, n.y) + (own - 0.5) * 0.3, f1 = can ? fract(min(y, vTrN.y - 0.001)) : clamp(y, 0.0, 1.0), g = (atan(n.x, n.y) + 0.62) / 0.3;
        hit = true; uv = vec2(0.5 + clamp(a / 3.76, - 0.488, 0.488), 0.012 + 0.976 * f1);
        sh = (0.36 + 0.64 * pow(max(0.0, cos(atan(n.x, n.y) * 0.86)), 0.75) + 0.2 * exp(- g * g)) * (0.84 + 0.18 * f1) * (0.95 + 0.1 * own) * pow(0.6, - row - 1.0);
        if (far) sh = 0.72 * pow(0.6, - row - 1.0);
        break;
      }
      vec2 w = (vec2(col, row) + st - vTrP.xz) * sign(D.xz + 1e-6) / dx; t = min(w.x, w.y);
    }
    if (!hit) discard;
    vec2 q = cel.zw / 16.0; float ey = max(pw.y, 0.3 * px);
    diffuseColor.rgb *= textureGrad(map, (cel.xy + uv * cel.zw) / 16.0, vec2(px * 0.55 * q.x, 0.0), vec2(0.0, ey * q.y)).rgb * sh;
  } else {
  if (turned && vTrU.z != 1.0 && (top || side)) discard;       // (from far off a row of jars is its front alone)
  float wide = smoothstep(0.1, 0.45, abs(gx.x) + abs(gy.x)), u = f.x * 2.0 - 1.0, s, out1 = 0.0;
  if (top) s = mix(1.06, 0.36, vTrT.y);
  else if (side && vTrU.z > 1.5) s = mix(0.72, 0.3, vTrT.y);
  else if (vTrU.z < 1.5 || vTrU.z > 3.5) {
    float hw = vTrU.z > 3.5 ? (f.y < 0.3 ? 0.5 : f.y < 0.44 ? 0.16 : mix(1.0, 0.64, (f.y - 0.44) / 0.56)) : f.y < vTrU.z ? 1.0 : mix(1.0, vTrU.w, clamp((f.y - vTrU.z) / max(0.001, (1.0 - vTrU.z) * 0.65), 0.0, 1.0));
    float q = clamp(u / hw, -0.999, 0.999), e = (abs(gx.x) + abs(gy.x)) * 2.0;
    // Round things seen from above: the foot of each a curve, as deep as the eye is high.
    vec3 V = cameraPosition - vLmW; float dip = (1.0 - sqrt(1.0 - q * q)) * 0.34 * clamp(V.y / length(V), 0.0, 1.0), cut = max(smoothstep(hw - e, hw + e * 0.2, abs(u)), vTrU.z > 3.5 ? 0.0 : step(f.y, dip));
    if (cut > 0.5 && wide < 0.5 && (vTrU.y < 1.0 || vTrU.z != 1.0)) discard;
    out1 = mix(cut, 1.0 - hw, wide);
    s = mix(0.34 + 0.66 * pow(1.0 - 0.96 * q * q, 0.5) + 0.2 * exp(-pow((q + 0.56) / 0.24, 2.0)), 0.86, wide) * (0.86 + 0.16 * f.y);
    if (side) s *= mix(0.8, 0.3, vTrT.y);
    f.x = mix(0.5 + asin(q) / 3.76, f.x, wide);
  } else if (vTrU.z < 2.5) s = (1.0 - mix(0.45 * smoothstep(0.965, 1.0, abs(u)), 0.03, wide)) * (0.9 + 0.12 * f.y);
  else s = mix(0.5 + 0.5 * pow(1.0 - 0.92 * u * u, 0.5), 0.84, wide) * (0.8 + 0.22 * f.y);
  vec3 tc = textureGrad(map, (rc.xy + f * rc.zw) / 16.0, gx * k, gy * k).rgb * s;
  diffuseColor.rgb *= mix(tc, vec3(0.2, 0.195, 0.185), out1);
  }
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
// Fixtures and walls read the light 0.6 m in from the wall: right at it the picture holds the wall's own shadow, streaks and all.
#if defined(LM_FLOOR) || defined(LM_CEIL)
#define LM_IN vec2(0.001)
#else
#define LM_IN vec2(0.6 * uLmT.z, 0.6 * uLmT.w)
#endif
uniform sampler2D uLm; uniform sampler2D uWear; uniform vec4 uLmT; uniform float uLmY; uniform float uLmK; uniform float uGloss; varying vec2 vLmUv; varying vec3 vLmW;
#ifdef LM_FLOOR
float tagHash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
#endif
#ifdef USE_SHELF
varying vec3 vIn; varying vec2 vKd;${fix ? fix.HEAD : ''}
float tagHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }${what === 'cart' && fix ? fix.WIRE : ''}
#endif`)
      // What each piece is made of (pardonsFinish.ts), then the price tags along the edges of the shelves (vIn: how far out from the back,
      // the height, how far along; vKd: 1 shelves, 2 shelves under pegboard, 3 the end of a run).
      .replace('#include <color_fragment>', `#include <color_fragment>
#ifdef USE_SHELF${fix ? (what === 'room' ? fix.ROOM : fix.BODY) : ''}
if (vKd.x > 0.5 && vKd.y == 1.0 && abs(vIn.x) > 0.6 && vIn.y > 0.08 && vIn.y < 1.4) {
  float v = mod(vIn.y - 0.0905, 0.4) / 0.071, along = vLmW.x + vLmW.z, px = fwidth(along), far = smoothstep(0.004, 0.012, px);
  along *= dFdx(along) < 0.0 ? -1.0 : 1.0;                       // it reads from left to right on either side
  if (v < 0.985) {
    vec3 rail = vec3(0.8, 0.79, 0.755) * (0.9 + 0.12 * smoothstep(0.0, 0.2, v) * smoothstep(1.0, 0.86, v));
    float id = floor(along / 0.17), n = tagHash(vec2(id, floor(vIn.y / 0.4))), m = tagHash(vec2(n * 91.0, id));
    vec2 t = vec2((fract(along / 0.17) - 0.5) * 0.17 + (m - 0.5) * 0.07, (v - 0.5) * 0.071);
    if (n < 0.86) {
      vec2 hs = vec2(0.028, 0.026), a = abs(t) - hs; float in1 = 1.0 - smoothstep(-px, px, max(a.x, a.y));
      vec3 tag = m < 0.1 ? vec3(0.86, 0.74, 0.36) : vec3(0.93, 0.92, 0.88);
      // The price (made of bars: the last figure a 9), and under it a bar code.
      vec2 q = (t + vec2(0.021, 0.004)) / vec2(0.014, 0.022); q.x = q.x < 1.0 ? q.x : max(0.99, q.x - 0.32); float k = floor(q.x), ink = 0.0; q.x = fract(q.x) * 1.4; vec2 e = vec2(0.24, 0.15);
      if (k >= 0.0 && k < 3.0 && q.y > 0.0 && q.y < 1.0 && q.x < 1.0) {
        int d = k > 1.5 ? 9 : k > 0.5 ? int(4.0 + 6.0 * m) : int(1.0 + 8.0 * fract(n * 13.7)), b = d == 1 ? 6 : d == 2 ? 91 : d == 3 ? 79 : d == 4 ? 102 : d == 5 ? 109 : d == 6 ? 125 : d == 7 ? 7 : d == 8 ? 127 : 111;
        bool up = q.y > 0.5, l = q.x < e.x, r = q.x > 1.0 - e.x;
        if ((q.y > 1.0 - e.y && (b & 1) > 0) || (q.y < e.y && (b & 8) > 0) || (abs(q.y - 0.5) < e.y * 0.5 && (b & 64) > 0) || (r && up && (b & 2) > 0) || (r && !up && (b & 4) > 0) || (l && !up && (b & 16) > 0) || (l && up && (b & 32) > 0)) ink = 1.0;
      }
      ink = max(ink, step(length(t - vec2(-0.0045, -0.002)), 0.0016));
      if (t.y < -0.009 && t.y > -0.02 && abs(t.x) < 0.021) ink = 0.75 * step(0.45, tagHash(vec2(floor(t.x * 1100.0), id)));
      tag = mix(tag, vec3(0.13), mix(ink, 0.24, far) * 0.9);
      rail = mix(rail, tag, in1); rail *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.004, abs(max(a.x, a.y)))) * (1.0 - far);
    }
    diffuseColor.rgb = rail;
  }
}
#endif`)
      .replace('#include <opaque_fragment>', `{ vec3 lm = min(texture2D(uLm, clamp(vLmUv, LM_IN, 1.0 - LM_IN)).rgb, vec3(0.6, 0.62, 0.57));   // (right at the storefront the day comes in too: no brighter than white paint)
#ifdef LM_FLOOR
  vec2 sp = vec2(uLmT.x - vLmW.x, uLmT.y - vLmW.z);
  vec2 gp = vec2(mod(sp.x - 0.6, 3.6) - 1.8, mod(sp.y + 12.0, 2.4) - 1.2);
  float pool = exp(-dot(gp, gp) / 2.2) * step(sp.y, -0.3);
  vec3 wear = texture2D(uWear, vLmUv).rgb;
  // The mats inside the doors: ribbed, dark, and nothing shines on them.
  float mt = step(vColor.r, 0.3), rib = 0.5 + 0.5 * sin(sp.y * 420.0) * smoothstep(0.008, 0.003, fwidth(sp.y));
  if (mt > 0.5) { outgoingLight = vec3(0.12, 0.117, 0.112) * (0.6 + 0.8 * rib); wear = vec3(0.3 * wear.r, 0.0, 0.0); }
  float lit = pow(lm.r * 2.0, 1.45) * (0.8 + 0.38 * pool);
  outgoingLight *= lit * uLmK * (1.0 - 0.16 * wear.r) * (1.0 - 0.5 * wear.g);
  outgoingLight *= mix(vec3(1.0), vec3(0.97, 0.95, 0.9), wear.r);
  vec3 V = normalize(vLmW - cameraPosition);
  // (The lamps over the front hang a metre lower, as far back as z -9; the grid is the same one.)
  float t = (uLmY + 3.29 - vLmW.y) / max(-V.y, 0.04);
  vec2 s = vec2(uLmT.x - vLmW.x - V.x * t, uLmT.y - vLmW.z - V.z * t);
  bool low = s.y > -9.0 && s.x < 60.0; float tro0;
  // (No two tiles lie quite level, so a lamp comes back in pieces, and not every lamp alike.)
  vec2 tid = floor(vLmW.xz / 0.305), off = vec2(tagHash2(tid), tagHash2(tid + 17.0)) - 0.5; s += off * 0.075 * t * smoothstep(0.12, 0.04, max(fwidth(vLmW.x), fwidth(vLmW.z)));
  if (!low) { t = (uLmY + 4.29 - vLmW.y) / max(-V.y, 0.04); s = vec2(uLmT.x - vLmW.x - V.x * t, uLmT.y - vLmW.z - V.z * t) + off * 0.075 * t * smoothstep(0.12, 0.04, max(fwidth(vLmW.x), fwidth(vLmW.z))); }
  tro0 = 0.62 + 0.62 * tagHash2(floor((s + vec2(-0.6, 12.0)) / vec2(3.6, 2.4)) + 5.0);
  vec2 g = vec2(mod(s.x - 0.6, 3.6) - 1.8, mod(s.y + 12.0, 2.4) - 1.2);
  float b = 0.05 + 0.025 * t;
  float tro = (1.0 - smoothstep(0.3 - b, 0.3 + b, abs(g.x))) * (1.0 - smoothstep(0.6 - b, 0.6 + b, abs(g.y)));
  tro *= step(s.y, low ? -0.3 : s.x < 60.4 ? -10.0 : -0.3) * step(low ? -7.2 : -61.0, s.y) * step(1.8, s.x) * step(s.x, 79.0);
  tro *= tro0;
  float fr = 0.025 + 0.5 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 5.0);
  outgoingLight += (vec3(0.92, 0.94, 0.97) * tro * 1.5 + 0.08) * fr * uGloss * smoothstep(0.12, 0.42, lm.r) * (1.0 + 0.6 * wear.r) * (1.0 - 0.85 * mt);
#elif defined(LM_CEIL)
  // The tiles, 0.6 x 1.2 (the lamps take the place of some): no two quite the same white, a leak here and there, vents and sprinklers.
  {
    vec2 sp = (vec2(uLmT.x - vLmW.x, uLmT.y - vLmW.z) - vec2(0.3, -10.2)) / vec2(0.6, 1.2), id = floor(sp), f = (fract(sp) - 0.5) * vec2(0.6, 1.2);
    vec3 h3 = fract(vec3(id.xyx) * 0.1031 + 0.37); h3 += dot(h3, h3.yzx + 33.33); float h = fract((h3.x + h3.y) * h3.z), pw = fwidth(f.x) + fwidth(f.y);
    outgoingLight *= 0.955 + 0.06 * h;
    if (h < 0.014) {
      vec2 o = f - vec2(0.08, 0.2) * (h * 140.0 - 1.0); float a = atan(o.y, o.x), r = length(o * vec2(1.0, 0.7)) / (0.13 + 0.03 * sin(a * 3.0 + h * 900.0) + 0.014 * sin(a * 7.0));
      outgoingLight *= mix(vec3(1.0), vec3(0.86, 0.74, 0.56), 0.55 * smoothstep(1.05, 0.8, r) + 0.6 * smoothstep(0.12, 0.0, abs(r - 0.96)));
    }
    if (mod(id.x, 12.0) == 0.0 && mod(id.y, 8.0) == 2.0) {
      float e = max(abs(f.x) - 0.27, abs(f.y) - 0.27), s = 0.5 + 0.5 * sin(max(abs(f.x), abs(f.y)) * 170.0) * smoothstep(0.03, 0.01, pw);
      outgoingLight = mix(outgoingLight, outgoingLight * (0.35 + 0.75 * s), 1.0 - smoothstep(-pw, pw, e));
    } else if (mod(id.x, 6.0) == 0.0 && mod(id.y, 3.0) == 0.0) {
      float r = length(f); outgoingLight *= 1.0 - 0.3 * smoothstep(0.075, 0.03, r) - 0.45 * (1.0 - smoothstep(0.012 - pw, 0.012 + pw, r)) - 0.3 * (1.0 - smoothstep(0.0, 0.004 + pw, abs(r - 0.034)));
    }
  }
  float cb = max(lm.b, 0.3);
  outgoingLight *= pow(cb * 2.0, 1.6) * uLmK * 0.97;
#else
  outgoingLight *= pow(lm.g * 2.0, 1.3) * uLmK * mix(0.7, 1.0, smoothstep(0.0, 1.9, vLmW.y - uLmY)) * mix(1.0, 0.86, smoothstep(2.6, 4.3, vLmW.y - uLmY));
#ifdef USE_SHELF
  // Shelving is darker toward its back, most of all close under the shelf above (and the last one has the top shelf over it, only half as deep).
  if (vKd.x > 0.5 && vIn.y < 2.12) {
    float y = vIn.y - 0.146, back = 1.0 - smoothstep(0.1, 0.6, abs(vIn.x)), lid = 0.4;
    float t = fract(max(y, 0.0) / lid);
    bool pegs = abs(vKd.x - 2.0) < 0.5;
    if (y > (pegs ? 0.4 : 1.2)) { t = pegs ? smoothstep(1.4, 1.95, y) : (y - 1.2) / 0.47; back *= pegs ? 0.4 : 0.8; }
    if (!pegs && vIn.y > 1.822) back = 0.0;
    outgoingLight *= 1.0 - back * (0.3 + 0.4 * smoothstep(0.2, 1.0, t));
  }
  outgoingLight += fxS * pow(lm.g * 2.0, 1.3) * uLmK;
#ifdef FX_CART
  diffuseColor.a = fxA;
#endif
#endif
#endif
}
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'pdlm-' + kind + (atlas ? '-' + atlas : '') + (fix ? '-fx' : '') + what;
  return mat;
}

// ── Floor wear: traffic paths and scuffs, 5 px a meter over the store frame ─────────
export function* drawWear(runs: Run[]): Slices<THREE.CanvasTexture> {
  const K = 5, W = Math.round(PD.SW * K), H = Math.round((PD.SD + PD.SBZ) * K);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d', { willReadFrequently: true })!; // read back below: on the card that would mean waiting for it
  const r = rnd(9127);
  const X = (x: number) => x * K, Y = (z: number) => (PD.SBZ - z) * K;
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  c.filter = 'blur(6px)';
  const path = (pts: [number, number][], w: number, a: number) => {
    c.strokeStyle = `rgba(255,0,0,${a})`; c.lineWidth = w * K; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)))); c.stroke();
  };
  // The way in from both doors to the front aisle, the front aisle (action alley), the checkout lanes, the back aisle.
  path([[5, 1.4], [5.5, -4], [8, -10.2]], 2.2, 0.9); path([[18, 1.4], [18, -4], [16, -10.2]], 2.2, 0.9);
  path([[1.5, -10.3], [60, -10.3], [80, -10.6]], 2.6, 0.85);
  for (const lx of PD.LANES) path([[lx + 1.6, -1.6], [lx + 1.6, -8.5]], 0.9, 0.6);
  path([[2, -58.6], [80, -58.6]], 1.8, 0.45); path([[59.5, -10], [59.5, -58]], 2.0, 0.6); path([[46.5, -10], [46.5, -58]], 1.6, 0.45);
  const xs = new Set<number>();
  for (const [x, z0, z1] of runs) for (const ax of [x - 1.8, x + 1.8]) { const k = Math.round(ax * 10); if (xs.has(k)) continue; xs.add(k); path([[ax, Math.min(-10.5, z1 + 0.5)], [ax, z0 - 0.5]], 1.1, 0.35 + r() * 0.25); c.getImageData(0, 0, 1, 1); yield; } // (the read makes it draw now, not all of them at the read below)
  c.filter = 'none';
  yield;
  // Scuffs: short dark strokes (heels, cart wheels) thickest where the traffic is, and a few long wheel arcs.
  c.globalCompositeOperation = 'lighter';
  const img = c.getImageData(0, 0, W, H).data;
  for (let k = 0; k < 2600; k++) {
    if (k % 200 === 199) yield;
    const x = r() * W, y = r() * H, tr = img[(Math.floor(y) * W + Math.floor(x)) * 4] / 255;
    if (r() > 0.15 + tr) continue;
    c.strokeStyle = `rgba(0,${Math.round(40 + r() * 90)},0,${0.25 + r() * 0.4})`; c.lineWidth = 0.5 + r() * 1.2;
    const a = r() * Math.PI, l = 1 + r() * 4;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l + (r() - 0.5) * 2, x + Math.cos(a) * l * 2, y + Math.sin(a) * l * 2); c.stroke();
  }
  for (let k = 0; k < 40; k++) {
    const x = X(2 + r() * 76), y = Y(-10 - r() * 46);
    c.strokeStyle = 'rgba(0,30,0,0.5)'; c.lineWidth = 0.7;
    c.beginPath(); c.arc(x, y, 8 + r() * 30, r() * 6, r() * 6 + 0.6 + r()); c.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  return t;
}

/** Where on its piece each corner is, in metres (of shelving: how far out from the back, the height, how far along), and 16 x the kind of shelving (1 shelves, 2 under pegboard, 3 the end of a run, 0 none) + its finish. */
function shelfIn(g: THREE.BufferGeometry, k: string): THREE.BufferGeometry {
  if (g.getAttribute('aIn')) return g;
  const p = g.getAttribute('position'), c = g.getAttribute('color'), a = new Int16Array(p.count * 4), end = k === 'pk_end', kind = k === 'pk_gond' ? 1 : k === 'pk_gondp' ? 2 : end ? 3 : 0;
  // (The rail of a run's end stands 0.255 out from its middle, a shelf's 0.605.)
  for (let i = 0; i < p.count; i++) a.set([end ? p.getZ(i) + 0.35 : p.getX(i), p.getY(i), end ? p.getX(i) : p.getZ(i)].map((v) => Math.round(v * 8191.75)), i * 4), a[i * 4 + 3] = kind * 16 + (c.itemSize > 3 ? Math.round(c.getW(i) * 16) : 0);
  g.setAttribute('aIn', new THREE.BufferAttribute(a, 4, true));
  return g;
}
type Shopper = {
  p: Person; path: [number, number, number][]; i: number; wait: number; kind: 'aisle' | 'door' | 'still' | 'queue'; ax: number[];
  /** Index of the cart this one pushes, or -1. */
  cart: number;
  /** Checkout line: the lane, the place in line (0 = at the register), and what they are doing. */
  lane?: number; slot?: number; st?: 'line' | 'pay' | 'leave' | 'away';
};

// ── The stocker ───────────────────────────────────────────────────────────────
interface Batch { m: number[]; cell: number[]; col: number[] }
type Goods = typeof import('./pardonsGoods');
type Labels = typeof import('./pardonsLabels');
type Finish = typeof import('./pardonsFinish');
const KIT_TINT: Record<string, number[]> = {
  pk_sofa: [0xa9acb0, 0x7385a3, 0xc4ad8d, 0x97a68c, 0xa5666a, 0x828284, 0xd8d1c4],
  pk_recl: [0x9a7355, 0x7b675d, 0xa99682, 0x6d6e73],
  pk_dress: [0xffffff, 0xc49a74, 0x8a6a50, 0xf0ece4], pk_table: [0xffffff, 0xb08460, 0x6a4a35],
};

export class PardonsStock {
  readonly group = new THREE.Group();
  /** What stands in for all this from out in the lot (pardonsWindow.ts), in the same frame. */
  readonly window = new THREE.Group();
  private shoppers: Shopper[] = [];
  /** Carts pushed by shoppers: one instance each, placed every frame ahead of whoever pushes it. */
  private carts: THREE.Mesh[] = [];
  private cartMat: THREE.Material | null = null;
  /** The cart: whole, plainer (in a row of them, on phones, in the lot), a few cards (from across the store). */
  private cartKit: THREE.BufferGeometry[] = [];
  private rows: THREE.Object3D[] = [];
  private eye = [0, 0];
  private r = rnd(458);
  private lookRng = new RNG(458);
  private aisles: { x: number; z0: number; z1: number }[] = [];
  /** Store-frame positions of shoppers by the doors (for the sliding doors). */
  readonly nearDoors: { x: number; z: number }[] = [];
  /** The fixture layout once loaded (pardonsFinds.ts hides its finds against it). */
  layout: StockFile | null = null;
  private art!: Goods & Labels & Finish & typeof import('./pardonsWindow');

  constructor(private game: Game, private M: THREE.Matrix4, private Y: number, private exterior: THREE.Object3D, private low = false) {
    this.group.name = 'pardons-stock';
    this.window.name = 'pardons-window';
    for (const g of [this.group, this.window]) { g.matrixAutoUpdate = false; g.matrix.copy(M); }
    LM.uLmY.value = Y;
  }

  async load(): Promise<void> {
    const lk = await loadKtx('models/pardons_lm.webp', { srgb: false, flip: false });
    if (lk) LM.uLm.value = lk;
    const [jb, kb, lb] = await Promise.all([assets.bytes('models/pardons_stock.json'), assets.bytes('models/pardons_kit.glb'), lk ? Promise.resolve(null) : assets.blob('models/pardons_lm.webp')]);
    if (lb && lb.size > 100 && lb.type.startsWith('image')) {
      const url = URL.createObjectURL(lb);
      try {
        const t = await new THREE.TextureLoader().loadAsync(url);
        t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; LM.uLm.value = t;
      } catch { /* the white stand-in stays */ } finally { URL.revokeObjectURL(url); }
    }
    if (!jb || !kb || new DataView(kb).getUint32(0, true) !== 0x46546c67) return;
    let stock: StockFile;
    try { stock = JSON.parse(new TextDecoder().decode(jb)) as StockFile; } catch { return; }
    const gltf = await new GLTFLoader().parseAsync(kb, '');
    const kit = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) kit.set(o.name, m.geometry); });
    const { front } = await import('./pardonsFront');
    this.art = { ...await import('./pardonsGoods'), ...await import('./pardonsLabels'), ...await import('./pardonsFinish'), ...await import('./pardonsWindow') };
    await Promise.all([this.art.fixSheet(), this.art.pictures()]);
    LM.uWear.value = await inSlices(drawWear(stock.runs));
    await inSlices(this.stockUp(stock, kit, front));
  }

  private *stockUp(stock: StockFile, kit: Map<string, THREE.BufferGeometry>, front: typeof import('./pardonsFront').front): Slices<void> {
    this.layout = stock;
    this.collide(stock);
    yield;
    this.fixtures(stock, kit);
    yield;
    yield* this.goods(stock);
    const f = front(this.low); this.group.add(f);
    // The signs over the aisles and by the doors and the carts inside them show from the lot too.
    for (const o of [f.children.find((c) => c.name === 'pk-front:walls'), this.group.children.find((c) => c.name.startsWith('pk-hang')), this.rows[1]]) if (o) { const c = o.clone(); c.visible = true; this.window.add(c); }
    yield;
    this.lotCarts();
    yield;
    this.people(stock);
  }

  private collide(s: StockFile): void {
    const col = this.game.col, Y = this.Y;
    const box = (x0: number, z0: number, x1: number, z1: number, h: number) => { const r = pdRect(x0, z0, x1, z1); col.addBox(r.x0, r.z0, r.x1, r.z1, Y + h, Y - 1); };
    for (const [x, z0, z1, , h] of s.runs) box(x - 0.62, z0, x + 0.62, z1, h);
    const SZ: Record<string, [number, number, number]> = { pk_rround: [1.25, 1.25, 1.4], pk_rline: [1.6, 0.7, 1.4], pk_sofa: [2.1, 0.92, 0.9], pk_recl: [0.9, 0.9, 1.05],
      pk_matt: [1.56, 2.06, 0.64], pk_dress: [1.54, 0.54, 0.88], pk_table: [1.5, 1.6, 0.8], pk_rugbin: [2.4, 0.8, 1.6], pk_candy: [0.36, 1.6, 1.6] };
    for (const [k, x, z, rot] of s.fx) {
      if (k === 'pk_rack') { box(x - 1.25, z - 3.65, x + 1.25, z + 0.05, 2.5); continue; }
      const d = SZ[k]; if (!d) continue;
      const sw = Math.abs(Math.sin(rot)) > 0.7, w = sw ? d[1] : d[0], dd = sw ? d[0] : d[1];
      box(x - w / 2, z - dd / 2, x + w / 2, z + dd / 2, d[2]);
    }
    box(8.0, 0.7, 13.6, 1.3, 1.0); box(8.6, -0.05, 14.2, 0.55, 1.0);
  }

  private fixtures(s: StockFile, kit: Map<string, THREE.BufferGeometry>): void {
    const by = new Map<string, Batch>();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    for (const [k, x, z, rot] of s.fx) {
      if (!kit.has(k)) continue;
      const key = k + ':' + this.chunkOf(x, z);
      let b = by.get(key); if (!b) by.set(key, b = { m: [], cell: [], col: [] });
      m4.compose(p.set(x, 0, z), q.setFromAxisAngle(up, rot), one).toArray(b.m, b.m.length);
      const tints = KIT_TINT[k], c = new THREE.Color(tints ? tints[Math.floor(this.r() * tints.length)] : 0xffffff);
      b.col.push(c.r, c.g, c.b);
    }
    // (Medium does without the shine and the bumps on the fixtures: with them a shelf close up cost it 1 to 2 ms more than before.)
    const plain = this.low || this.game.quality.name === 'medium', make = (close: boolean) => bakedLight(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), 'obj', 'shelf', this.art, close, plain || !close), mat = make(true), matFar = make(false);
    // The carts by the doors, two rows in one draw, whole wires close by; the ones being pushed and Doreen's: people() and cart().
    this.cartKit = ['pk_cart', 'pk_cart_m', 'pk_cart_f'].flatMap((k) => { const g = kit.get(k); return g ? [shelfIn(g, k)] : []; });
    const cm = this.cartMat = this.cartPaint(!this.low), rows: Batch = { m: [], cell: [], col: [] };
    for (const [key, b] of [...by]) if (key.startsWith('pk_cart:')) { rows.m.push(...b.m); by.delete(key); }
    if (this.cartKit.length === 3 && rows.m.length) this.rows = [this.inst(this.cartKit[1], cm, rows, 'pk_cart-row'), this.inst(this.cartKit[2], this.cartPaint(false), rows, 'pk_cart-row-far')];
    this.group.add(...this.rows);
    // Close by, one draw for each kind in a square; from further off, everything that stands in the square as one plain shape.
    const far = new Map<string, { p: number[]; c: number[]; a: number[] }>(), v = new THREE.Vector3();
    for (const [key, b] of by) {
      const [k, ck] = key.split(':'), im = this.inst(shelfIn(kit.get(k)!, k), mat, b, key);
      this.group.add(im); this.chunk(ck).fx.push(im);
      const g = shelfIn(kit.get(k + '_f') ?? kit.get(k)!, k), ga = g.getAttribute('aIn').array as Int16Array, gp = g.getAttribute('position'), gc = g.getAttribute('color'), gi = g.index, n = gi ? gi.count : gp.count;
      let f = far.get(ck); if (!f) far.set(ck, f = { p: [], c: [], a: [] });
      for (let i = 0; i < b.m.length / 16; i++) {
        m4.fromArray(b.m, i * 16);
        for (let j = 0; j < n; j++) {
          const q = gi ? gi.getX(j) : j;
          v.fromBufferAttribute(gp, q).applyMatrix4(m4); f.p.push(v.x, v.y, v.z); f.a.push(ga[q * 4], ga[q * 4 + 1], ga[q * 4 + 2], ga[q * 4 + 3]);
          const dyed = this.art.TINTED.has(ga[q * 4 + 3] % 16), dye = (n: number): number => (dyed ? b.col[i * 3 + n] : 1);
          f.c.push(gc.getX(q) * dye(0), gc.getY(q) * dye(1), gc.getZ(q) * dye(2));
        }
      }
    }
    for (const [ck, f] of far) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(f.p, 3));
      g.setAttribute('color', new THREE.BufferAttribute(Uint16Array.from(f.c, (c) => Math.round(Math.min(1, c) * 65535)), 3, true));
      g.setAttribute('aIn', new THREE.BufferAttribute(Int16Array.from(f.a), 4, true));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, matFar); m.matrixAutoUpdate = false; m.name = 'pk-far:' + ck; m.visible = false;
      this.group.add(m); this.chunk(ck).fxFar.push(m);
    }
  }

  /** What a cart is drawn in, indoors: see-through between its wires. */
  private cartPaint(close: boolean): THREE.Material {
    return bakedLight(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, side: THREE.DoubleSide, forceSinglePass: true }), 'obj', 'shelf', this.art, true, !close, 'cart');
  }

  private inst(g: THREE.BufferGeometry, mat: THREE.Material, b: Batch, name: string, atlas = false): THREE.InstancedMesh {
    const n = b.m.length / 16;
    const geom = atlas ? g.clone() : g;
    if (atlas) geom.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(b.cell), 4));
    const im = new THREE.InstancedMesh(geom, mat, n);
    im.instanceMatrix.array.set(b.m); im.instanceMatrix.needsUpdate = true;
    if (b.col.length) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(b.col), 3);
    im.matrixAutoUpdate = false; im.name = name;
    im.computeBoundingSphere();
    return im;
  }

  /** Stock every shelf, rack, table and bay, by department, and hang the signs. */
  private *goods(s: StockFile): Slices<void> {
    const { SHAPES, drawSheets, part, BOX, CAN, WHOLE, SIGN } = this.art;
    const geos = SHAPES(), art = yield* drawSheets(this.low ? 0.5 : 1), C = art.cells;
    /** The two sheets: a for grocery and health and beauty, b for the rest of the store and every sign. */
    const sheet = { a: art.a, b: art.b };
    const tex = (cv: HTMLCanvasElement): THREE.CanvasTexture => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const map = { a: tex(sheet.a), b: tex(sheet.b) };
    const flat = (m: THREE.Texture, side: THREE.Side = THREE.FrontSide) => bakedLight(new THREE.MeshBasicMaterial({ map: m, fog: false, vertexColors: true, side }), 'obj', true);
    const mat = { a: flat(map.a), b: flat(map.b) }, cloth = flat(map.b, THREE.DoubleSide);
    const batches = new Map<string, Batch>();
    type Tray = Batch & { rep: number[]; top: number[] };
    const trays = new Map<string, Tray>(), seen: Tray = { m: [], cell: [], col: [], rep: [], top: [] };
    const r = rnd(7753);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    // (The signs are few and light: one draw for all of them in the store.)
    /** Small shelf goods go in the chunk's near set (drawn only close by); everything else is drawn wherever its chunk is in view. */
    let nearOnly: boolean | 'f' | 'xn' | 'xf' = false;
    const put = (g: string, sh: 'a' | 'b', cell: Rect, x: number, y: number, z: number, rot: number, w: number, h: number, d: number, tilt = 0, shade = 1, tx = 0) => {
      const key = g + ':' + (g === 'sign' || g === 'hang' ? 'all' : this.chunkOf(x, z)) + ':' + (typeof nearOnly === 'string' ? nearOnly : nearOnly ? 'n' : '') + ':' + sh;
      let b = batches.get(key); if (!b) batches.set(key, b = { m: [], cell: [], col: [] });
      m4.compose(p.set(x, y, z), q.setFromEuler(e.set(tx, rot, tilt, 'YXZ')), sc.set(w, h, d)).toArray(b.m, b.m.length);
      b.cell.push(...cell);
      const k = shade * (0.94 + r() * 0.1); b.col.push(k, k, k);
    };
    /** The same thing twice, for close by and for across the store: these change over with the fixtures, on phones too. */
    const both = (g: string, far: string, cell: Rect, x: number, y: number, z: number, rot: number, w: number, h: number, d: number, tilt: number, tx = 0) => {
      const seed = 0.94 + r() * 0.1;
      nearOnly = 'xn'; put(g, 'b', cell, x, y, z, rot, w, h, d, tilt, seed, tx); nearOnly = 'xf'; put(far, 'b', cell, x, y, z, rot, w, h, d, tilt, seed, tx); nearOnly = false;
    };
    /**
     * What goes on shelves. `w`, `h` and `d` in metres (the first two a little different for each design, always the same for one);
     * `far` is how its far card is drawn: 2 a box, 3 a bag, 4 a lamp, else the height of its shoulder and the width of its neck.
     */
    interface Fam { g: string; cells: Rect[]; w: [number, number]; h: [number, number]; d: number; stack?: number; far: [number, number]; run: number; turn?: number }
    const FAM: Record<string, Fam> = {
      tall: { g: 'box', cells: C.tall, w: [0.19, 0.215], h: [0.275, 0.31], d: 0.3, far: [2, 0], run: 3 },
      wide: { g: 'box', cells: C.wide, w: [0.235, 0.265], h: [0.165, 0.182], d: 0.3, stack: 2, far: [2, 0], run: 3 },
      cans: { g: 'can', cells: C.can, w: [0.088, 0.103], h: [0.112, 0.124], d: 0.092, stack: 2, far: [1, 1], run: 6, turn: 0.3 },
      bags: { g: 'bag', cells: C.bag, w: [0.22, 0.25], h: [0.28, 0.315], d: 0.13, far: [3, 0], run: 4 },
      jar: { g: 'jar', cells: C.jar, w: [0.098, 0.116], h: [0.165, 0.195], d: 0.107, far: [0.72, 0.82], run: 5, turn: 0.3 },
      soda: { g: 'soda', cells: C.soda, w: [0.082, 0.094], h: [0.26, 0.3], d: 0.088, far: [0.6, 0.34], run: 6, turn: 0.3 },
      wash: { g: 'wash', cells: C.wash, w: [0.075, 0.092], h: [0.19, 0.235], d: 0.055, far: [0.72, 0.5], run: 7, turn: 0.1 },
      squat: { g: 'squat', cells: C.wash, w: [0.082, 0.1], h: [0.15, 0.185], d: 0.062, far: [0.62, 0.7], run: 6, turn: 0.1 },
      care: { g: 'box', cells: C.care, w: [0.13, 0.17], h: [0.085, 0.105], d: 0.22, stack: 3, far: [2, 0], run: 5 },
      carton: { g: 'box', cells: C.carton, w: [0.34, 0.42], h: [0.26, 0.31], d: 0.42, far: [2, 0], run: 2 },
      kit: { g: 'box', cells: C.kit, w: [0.36, 0.42], h: [0.27, 0.31], d: 0.27, far: [2, 0], run: 2 },        // (clear of the cards on the hooks behind)
      towel: { g: 'box', cells: C.towel, w: [0.3, 0.33], h: [0.095, 0.108], d: 0.36, stack: 3, far: [2, 0], run: 2 },
      pot: { g: 'pot', cells: C.pot, w: [0.24, 0.29], h: [0.2, 0.235], d: 0.26, far: [0.67, 0.2], run: 2, turn: 0.2 },
      lamp: { g: 'lamp', cells: C.lamp, w: [0.24, 0.26], h: [0.325, 0.345], d: 0.25, far: [4, 0], run: 2 },
      paint: { g: 'can', cells: C.paint, w: [0.168, 0.168], h: [0.19, 0.19], d: 0.168, far: [1, 1], run: 3, turn: 0.3 },
    };
    // What stands together: a bay is three sections of one kind of thing, from the bottom shelf up. `*` is that square's bottle
    // (one shape of bottle to a 10 m square, so that it stays one draw).
    const BAYS: string[][][] = [
      [['*', 'cans', 'cans', '*'], ['tall', 'wide', 'tall', 'wide'], ['bags', 'bags', 'wide', 'bags'], ['cans', 'cans', 'cans', '*'], ['wide', 'tall', 'wide', 'tall'], ['*', '*', 'cans', '*']],
      [['care', '*', '*', 'care'], ['*', '*', 'care', '*'], ['care', 'care', '*', '*'], ['*', 'care', 'care', '*']],
      [['carton', 'carton', 'pot', 'lamp'], ['towel', 'towel', 'towel', 'towel'], ['carton', 'pot', 'pot', 'carton'], ['carton', 'carton', 'lamp', 'pot'], ['pot', 'towel', 'carton', 'carton']],
    ];
    const BOTTLE = [['jar', 'soda'], ['wash', 'squat']];
    const bay = (dept: number, x: number, z: number, side: number): string[] => {
      const n = Math.abs(Math.round(x * 7) * 31 + Math.floor(z / 3.6) * 17 + (side > 0 ? 11 : 0));
      return BAYS[dept][n % BAYS[dept].length];
    };
    const famOf = (name: string, dept: number, x: number, z: number): Fam => FAM[name === '*' ? BOTTLE[dept][Math.abs(Math.floor(x / 10) + Math.floor(z / 10)) % 2] : name];
    /** The far stand-in for a group of facings: a flat card at the shelf edge, the front repeated across and up, and the tops of it behind. */
    const tray = (sh: 'a' | 'b', fam: Fam, cell: Rect, x: number, y: number, z: number, rot: number, w: number, h: number, nx: number, ny: number, shade: number) => {
      const key = 't:' + this.chunkOf(x, z) + '::' + sh, box = fam.g === 'box', can = fam.g === 'can';
      let b = trays.get(key); if (!b) trays.set(key, b = { m: [], cell: [], col: [], rep: [], top: [] });
      const from = b.col.length / 3;
      m4.compose(p.set(x, y, z), q.setFromEuler(e.set(0, rot, 0, 'YXZ')), sc.set(w, h, box ? fam.d : fam.far[0] === 3 ? 0.0005 : (w / nx) * (can ? 3 : 1))).toArray(b.m, b.m.length);
      b.cell.push(...(box ? part(cell, BOX.front) : can ? part(cell, CAN.label) : part(cell, WHOLE)));
      b.top.push(...(box ? part(cell, BOX.top) : can ? part(cell, CAN.lid, 0.004) : part(cell, [0.4, 0.96, 0.2, 0.03], 0)));
      b.rep.push(nx, ny, ...fam.far);
      b.col.push(shade, shade, shade);
      if (sh === 'a' && this.art.seenGoods(x, z, rot)) for (const [k, n] of [['m', 16], ['cell', 4], ['top', 4], ['rep', 4], ['col', 3]] as const) seen[k].push(...b[k].slice(from * n));
    };
    /** One shelf's facings, left to right along the section, fronts near the shelf edge. `only`: one thing the whole way. */
    const facing = (dept: number, fam: Fam, cx: number, cz: number, rot: number, y: number, len: number, clear: number, edge: number, only = -1) => {
      // Local frame: along = (cos rot, -sin rot) (x after rotY), front = (sin rot, cos rot).
      const fx = Math.sin(rot), fz = Math.cos(rot), ax = Math.cos(rot), az = -Math.sin(rot), sh = dept <= 1 ? 'a' : 'b';
      let u = -len / 2 + 0.008 + r() * 0.02;
      while (u < len / 2 - 0.05) {
        const k0 = only >= 0 ? only % fam.cells.length : Math.floor(r() * fam.cells.length), cell = fam.cells[k0], t = ((k0 * 7) % 10) / 9;
        const w = fam.w[0] + t * (fam.w[1] - fam.w[0]), h = Math.min(clear - 0.03, fam.h[0] + (((k0 * 3) % 10) / 9) * (fam.h[1] - fam.h[0]));
        const rep = only >= 0 ? 99 : Math.max(1, Math.round(fam.run * (0.35 + r())));
        if (u + w >= len / 2) break;
        const full = fam.stack ? Math.max(1, Math.min(fam.stack, Math.floor(clear / (h + 0.005)))) : 1, stack = full > 1 && r() < 0.16 ? full - 1 : full;
        const sunk = r() < 0.18 ? 0.05 + r() * 0.07 : r() * 0.012, shade = 0.93 + r() * 0.07;       // how far in this lot was pushed
        let u0 = u, k = 0;
        const card = () => {
          if (!k) return;
          const tc = (u0 + u) / 2, tw = u - u0;
          tray(sh, fam, cell, cx + ax * tc + fx * (edge - sunk - 0.008), y, cz + az * tc + fz * (edge - sunk - 0.008), rot, tw, stack * (h + 0.003), k, stack, shade);
          k = 0;
        };
        for (let n = 0; n < rep && u + w < len / 2; n++) {
          if (r() < 0.045) { card(); u += w; u0 = u; continue; }      // a gap where something sold
          const back = sunk + r() * r() * 0.03, uc = u + w / 2, top = r() < 0.05 ? stack - 1 : stack;
          nearOnly = true;
          for (let i = 0; i < Math.max(1, top); i++) {
            const bx = cx + ax * uc + fx * (edge - back), bz = cz + az * uc + fz * (edge - back);
            put(fam.g, sh, cell, bx, y + i * (h + 0.003), bz, rot + (r() - 0.5) * (fam.turn ?? 0.05), w, h, fam.d, 0, shade);
          }
          nearOnly = false;
          u += w + 0.004; k++;
        }
        card();
        if (r() < 0.12) u += 0.03 + r() * 0.08;
      }
    };
    const sign = (i: number, x: number, y: number, z: number, rot: number, w: number, h: number) => put('sign', 'b', C.sign[i], x, y, z, rot, w, h, 1);
    const one = (a: readonly number[]): number => a[Math.floor(r() * a.length)];
    let sec = 0, bill = 0;
    const LEVELS: [number, number][] = [[0.15, 0.38], [0.55, 0.38], [0.95, 0.38], [1.35, 0.45]];
    for (const [k, x, z, rot, dept] of s.fx) {
      if (sec++ % 4 === 3) yield;
      if (k === 'pk_gond' || k === 'pk_gondp') {
        for (const side of [-1, 1]) {
          const rr = side * Math.PI / 2;
          if (k === 'pk_gond') {
            const b = bay(dept, x, z, side);
            // (Here and there a shelf of something else, as it came off the truck.)
            LEVELS.forEach(([y, cl], li) => facing(dept, famOf(r() < 0.07 ? BAYS[dept][sec % BAYS[dept].length][li] : b[li], dept, x, z), x, z, rr, y, 1.2, cl, 0.575));
          } else {
            facing(dept, FAM.paint, x, z, rr, 0.15, 1.2, 0.38, 0.575);
            facing(dept, FAM.kit, x, z, rr, 0.55, 1.2, 0.42, 0.575);
            for (const hy of [1.0, 1.32, 1.64, 1.96]) for (let i = 0; i < 5; i++) {
              if (r() < 0.1) continue;
              const hz = z - 0.61 + 0.16 + i * 0.225, cell = C.card[(Math.floor(i / 2) + Math.floor(r() * 2) + sec * 3 + Math.round(hy * 6)) % C.card.length], n = 2 + Math.floor(r() * 3);
              const w = 0.155 + r() * 0.012;
              for (let c = 0; c < n; c++) put('card', 'b', cell, x + side * (0.27 - c * 0.05), hy + 0.01, hz + (r() - 0.5) * 0.008, rr, w, w * 1.5, 1, (r() - 0.5) * 0.05, 1 - c * 0.16);
            }
          }
        }
      } else if (k === 'pk_end') {
        // The end of a run: one buy, stacked the whole way up.
        const name = dept === 3 ? ['paint', 'kit'][sec % 2] : ([['cans', 'tall', '*', 'bags', 'wide'], ['*', 'care'], ['carton', 'towel', 'pot']][dept][sec % (dept === 0 ? 5 : dept === 1 ? 2 : 3)]), only = Math.floor(r() * 40);
        LEVELS.forEach(([y, cl], li) => facing(dept, famOf(name, dept, x, z), x, z, rot, y, 1.16, cl, 0.25, only + (dept === 0 && li > 1 ? 1 : 0)));
        sign(one(SIGN.shelf), x - Math.sin(rot) * 0.235, 1.84, z - Math.cos(rot) * 0.235, rot, 0.56, 0.52);
      } else if (k === 'pk_low') {
        // Fabric bolts stood on end in two rows a side, the fold to the aisle, two or three of a print together.
        for (const side of [-1, 1]) for (const [ox, oy, hh] of [[0.5, 0.75, 0.53], [0.22, 0.75, 0.6]] as [number, number, number][]) {
          let u = -0.6, left = 0, cell = C.fabric[0];
          while (u < 0.55) {
            if (left-- <= 0) { cell = C.fabric[Math.floor(r() * C.fabric.length)]; left = Math.floor(r() * 3); }
            const t = 0.05 + r() * 0.03, back = r() * 0.02;
            put('bolt', 'b', cell, x + side * (ox + 0.1 - back), oy, z + u + t / 2, side * Math.PI / 2, t, hh + r() * 0.035, 0.19, (r() - 0.5) * 0.06);
            u += t + 0.005;
          }
        }
      } else if (k === 'pk_rround' || k === 'pk_rline') {
        // One kind to a rack, as the real store sorts them: tees, shirts or coats, in two or three neighbouring designs.
        const kind = Math.floor(r() * 3), [lo, n0] = [[0, 5], [5, 5], [10, 4]][kind], ci = Math.floor(r() * n0), tint = 0.92 + r() * 0.12;
        const g = kind === 0 ? 'garmentS' : 'garment', gh = [0.7, 0.8, 0.94][kind];
        // (Alike hang together: the design changes a few times round the rack.)
        const cellAt = (t: number): Rect => C.cloth[lo + (ci + Math.floor(t * 4 + r() * 0.25) % 3) % n0];
        // (No two hang alike: some fuller, some a little askew on the hanger. Phones have the whole ones too, at the rack she stands at.)
        const hang = (t: number, gx: number, gy: number, gz: number, ro: number, d: number) => {
          const h = gh * (0.96 + r() * 0.06), cc = cellAt(t), tl = (r() - 0.5) * 0.09, sh = tint * (0.93 + r() * 0.12), dd = d * (0.84 + r() * 0.32), tx = (r() - 0.5) * 0.08;
          nearOnly = this.low ? 'xn' : true; put(g, 'b', cc, gx, gy, gz, ro, 0.52, h, dd, tl, sh, tx);
          nearOnly = this.low ? 'xf' : 'f'; put(g + 'F', 'b', cc, gx, gy, gz, ro, 0.52, h, dd, tl, sh, tx); nearOnly = false;
        };
        if (k === 'pk_rround') {
          const n = 40;
          for (let i = 0; i < n; i++) { if (r() < 0.06) continue; const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.04; hang(i / n, x + Math.cos(a) * 0.6, 1.33, z + Math.sin(a) * 0.6, -a + (r() - 0.5) * 0.12, 0.118); }
        } else {
          const along = Math.abs(Math.sin(rot)) < 0.5;
          for (const off of [-0.27, 0.27]) for (let u = -0.7; u <= 0.7; u += 0.064) { if (r() < 0.06) continue; hang((u + 0.7) / 1.41, along ? x + u : x + off, 1.37, along ? z + off : z + u, (along ? Math.PI / 2 : 0) + (off < 0 === along ? 0 : Math.PI) + (r() - 0.5) * 0.14, 0.1); }
        }
      } else if (k === 'pk_rack') {
        for (const ly of [0.15, 0.75, 1.35, 1.95]) for (let i = 0; i < 4; i++) {
          if (ly > 1.9 && r() < 0.5) continue;
          const rad = 0.24 + r() * 0.04;
          both('roll', 'rollF', C.floor[Math.floor(r() * C.floor.length)], x - 0.9 + i * 0.6, ly + rad * 2, z + 0.02 - r() * 0.06, 0, rad * 2, 3.5, rad * 2, 0, -Math.PI / 2);
        }
      } else if (k === 'pk_rugbin') {
        for (let c = 0; c < 4; c++) for (let i = 0; i < 6; i++) {
          const rad = 0.08 + r() * 0.035, hh = 1.45 + r() * 0.8;
          // Standing on end in the bin, two and two between its boards, each with room of its own: none goes through another.
          const rx = x - 0.9 + c * 0.6 + (i < 3 ? -0.13 : 0.13) + (r() - 0.5) * 0.03, rz = z + ((i % 3) - 1) * 0.235 + (r() - 0.5) * 0.02, ro = r() * 6.28;
          both('roll', 'rollF', C.rug[Math.floor(r() * C.rug.length)], rx + Math.sin(ro) * rad, 0.08, rz + Math.cos(ro) * rad, ro, rad * 2, hh, rad * 2, (r() - 0.5) * 0.018);
        }
      } else if (k === 'pk_sofa' && sec % 2 === 0) sign(SIGN.sofa[bill++ % 3 ? 0 : 1], x + 0.7, 0.86, z - 0.3, 0, 0.42, 0.4);
      else if (k === 'pk_matt' && sec % 2 === 1) sign(SIGN.bed[bill++ % 3], x, 0.64, z + 0.6, 0, 0.42, 0.4);
      else if (k === 'pk_dress' && sec % 3 === 0) sign(SIGN.dress, x - 0.45, 0.88, z - 0.05, 0, 0.3, 0.29);
      else if (k === 'pk_table' && sec % 2 === 0) sign(SIGN.table, x, 0.76, z, 0, 0.3, 0.29);
    }
    // The departments' signs, over an aisle and clear of the columns, with nothing before them as you come in.
    const DS = [[9.6, -13], [9.6, -41], [31.2, -13], [31.2, -35.2], [53, -13], [67.2, -12.4], [66.8, -31], [75.6, -50.4]];
    DS.forEach(([sx, sz], i) => put('hang', 'a', C.dept[i], sx, 3.3, sz, 0, 2.8, 0.7, 1));
    // Floor signs in clothing and rugs; a sign on some runs' tops, in the middle, where nothing else is put.
    for (const [x, z0, z1, dept, h] of s.runs) if (r() < 0.3) sign(dept === 5 ? SIGN.fabric : one(SIGN.shelf), x, h, (z0 + z1) / 2, Math.PI / 2, 0.56, 0.52);
    for (let i = 0; i < 6; i++) sign(i % 3 === 1 ? SIGN.shelf[3] : SIGN.shirts, 51.3 + (i % 2) * 3.3, 0, -14 - i * 7, 0, 0.5, 1.5);
    for (const [x, i] of [[64.5, SIGN.rugs], [75.5, SIGN.rug]]) sign(i, x, 0, -50.3, 0, 0.6, 1.4);
    for (const [key, b] of batches) {
      const [g, ck, n, sh] = key.split(':') as [string, string, string, 'a' | 'b'];
      if (this.low && n === 'n') continue;             // phones: the shelves stay their far cards, however near
      yield;
      const im = this.inst(geos[g], g === 'card' || g.startsWith('garment') ? cloth : mat[sh], b, 'pk-' + g + ':' + ck + (n ? ':' + n : ''), true);
      this.group.add(im);
      // (The square may have changed over already: somebody can be on the floor while it is being stocked.)
      if (!n) continue;
      const c = this.chunk(ck);
      if (n === 'n') { im.visible = c.on; c.near.push(im); }
      else if (n === 'f') { im.visible = this.low || !c.on; c.far.push(im); }
      else if (n === 'xn') { im.visible = c.fxOn; c.fx.push(im); }
      else if (n === 'xf') { im.visible = !c.fxOn; c.fxFar.push(im); }
    }
    const card = (m: THREE.Texture) => bakedLight(new THREE.MeshBasicMaterial({ map: m, fog: false }), 'obj', 'tray');
    const trayMat = { a: card(map.a), b: card(map.b) };
    // The front, the tops behind it (uv y from 2) and the two ends (from 4): the shader tells them apart by it.
    const trayGeo = new THREE.BufferGeometry();
    trayGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, -0.5, 1, 0, 0.5, 1, 0, 0.5, 1, -1, -0.5, 1, -1, -0.5, 0, -1, -0.5, 0, 0, -0.5, 1, 0, -0.5, 1, -1, 0.5, 0, 0, 0.5, 0, -1, 0.5, 1, -1, 0.5, 1, 0], 3));
    trayGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 2, 1, 2, 1, 3, 0, 3, 0, 4, 1, 4, 1, 5, 0, 5, 0, 4, 1, 4, 1, 5, 0, 5], 2));
    trayGeo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15]);
    for (const [key, b] of trays) {
      yield;
      const [, ck, , sh] = key.split(':') as [string, string, string, 'a' | 'b'], g = trayGeo.clone();
      g.setAttribute('aRep', new THREE.InstancedBufferAttribute(new Float32Array(b.rep), 4));
      g.setAttribute('aTop', new THREE.InstancedBufferAttribute(new Float32Array(b.top), 4));
      const im = this.inst(g, trayMat[sh], b, 'pk-t:' + ck, true);
      const c = this.chunk(ck);
      im.visible = this.low || !c.on;
      this.group.add(im);
      c.far.push(im);
    }
    // From the lot: the fronts alone.
    const fg = trayGeo.clone(); fg.setIndex([0, 1, 2, 0, 2, 3]);
    fg.setAttribute('aRep', new THREE.InstancedBufferAttribute(new Float32Array(seen.rep), 4)); fg.setAttribute('aTop', new THREE.InstancedBufferAttribute(new Float32Array(seen.top), 4));
    const runs = new THREE.Mesh(this.art.shells(s.runs), bakedLight(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), 'obj'));
    runs.name = 'pk-window:runs'; runs.matrixAutoUpdate = false;
    this.window.add(runs, this.inst(fg, trayMat.a, seen, 'pk-window:goods', true));
  }

  // ── Chunks: goods and fixtures are batched per 10 m square so that whole squares out of view are skipped, and the
  // small shelf goods of a square are swapped for its trays beyond NEAR_D. ──
  private static CH = 10;
  private chunks = new Map<string, { x: number; z: number; near: THREE.Object3D[]; far: THREE.Object3D[]; on: boolean; fx: THREE.Object3D[]; fxFar: THREE.Object3D[]; fxOn: boolean }>();
  private chunkOf(x: number, z: number): string { return Math.floor(x / PardonsStock.CH) + ',' + Math.floor(z / PardonsStock.CH); }
  private chunk(k: string) {
    let c = this.chunks.get(k);
    if (!c) { const [i, j] = k.split(',').map(Number); this.chunks.set(k, c = { x: (i + 0.5) * PardonsStock.CH, z: (j + 0.5) * PardonsStock.CH, near: [], far: [], on: true, fx: [], fxFar: [], fxOn: true }); }
    return c;
  }
  /** Near goods within this many meters of the camera (to the nearest edge of their square). */
  nearD = 7;
  /** The goods' own: their cards are round (the tray shader), so they can take over sooner. */
  goodsD = 5;
  private lod(cx: number, cz: number): void {
    const H = PardonsStock.CH / 2, fx2 = (this.low ? 2.5 : this.nearD) ** 2;
    for (const c of this.chunks.values()) {
      const dx = Math.max(0, Math.abs(cx - c.x) - H), dz = Math.max(0, Math.abs(cz - c.z) - H), d2 = dx * dx + dz * dz;
      // The fixtures have their own changeover: phones, where the shelf goods are always their far cards, do it too, at arm's length.
      if (d2 < fx2 !== c.fxOn) { c.fxOn = !c.fxOn; for (const o of c.fx) o.visible = c.fxOn; for (const o of c.fxFar) o.visible = !c.fxOn; }
      if (this.low) continue;
      const on = d2 < this.goodsD * this.goodsD;
      if (on === c.on) continue;
      c.on = on;
      for (const o of c.near) o.visible = on;
      for (const o of c.far) o.visible = !on;
    }
    this.eye = [cx, cz];
    const by = Math.hypot(Math.max(0, Math.abs(cx - 11) - 3), cz - 0.6) < (this.low ? 5 : 10);
    this.rows.forEach((o, k) => { o.visible = by === (k === 0); });
  }

  /** Carts nested in the lot corrals and a couple left loose in the stalls (lit like the lot, not the store). */
  private lotCarts(): void {
    const g = this.cartKit[1], far = this.cartKit[2], { WIRE } = this.art; if (!far) return;
    const ms: THREE.Matrix4[] = [];
    const rot = new THREE.Matrix4();
    for (const c of CORRALS) {
      const a = c.open > 0 ? Math.PI / 2 : -Math.PI / 2;
      const base = new THREE.Matrix4().makeRotationY(a).setPosition(c.x, this.Y, c.z);
      for (let i = 0; i < 5; i++) ms.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -2.3 + i * 0.32)).multiply(rot.makeRotationY(-Math.PI / 2)));
    }
    for (const [x, z, a] of LOOSE) ms.push(new THREE.Matrix4().makeRotationY(a).setPosition(x, this.Y, z));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.45, transparent: true, side: THREE.DoubleSide, forceSinglePass: true });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aIn; varying vec4 vWire;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWire = vec4(aIn.xyz * 4.0, mod(floor(aIn.w * 32767.0 + 0.5), 16.0));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vWire;${WIRE}`)
        .replace('#include <color_fragment>', '#include <color_fragment>\n{ float k = floor(vWire.w + 0.5); diffuseColor.a = k > 10.5 && k < 13.5 ? fxMesh(k, vWire.xyz) : 1.0; if (diffuseColor.a < 0.2) discard; }');
    };
    mat.customProgramCacheKey = () => 'pd-lot-cart';
    this.lotIm = [g, far].map((q, k) => {
      const im = new THREE.InstancedMesh(q, mat, ms.length);
      ms.forEach((m, i) => im.setMatrixAt(i, m));
      im.computeBoundingSphere(); im.name = 'pardons-lot-carts' + (k ? '-far' : ''); im.visible = !!k;
      this.exterior.add(im);
      return im;
    });
    this.lotMs = ms;
    this.lotAt = ms.map((m) => [PD.XE - m.elements[12], PD.ZF - m.elements[14]]);
  }
  private lotIm: THREE.InstancedMesh[] = [];
  private lotAt: [number, number][] = [];
  private lotMs: THREE.Matrix4[] = [];
  private lotNear = 0;

  /** Shoppers on the aisles and at the checkouts, cashiers, and one or two going in and out of the doors. */
  private people(s: StockFile): void {
    const ppl = this.game.people; if (!ppl) return;
    const r = this.r;
    for (const [x, z0, z1, dept] of s.runs) {
      if (dept >= 4 && dept !== 5) continue;
      for (const ax of [x - 1.8, x + 1.8]) if (!this.aisles.some((a) => Math.abs(a.x - ax) < 0.1)) this.aisles.push({ x: ax, z0: z0 + 0.4, z1: Math.min(-10.6, z1) });
    }
    this.aisles = this.aisles.filter((a) => !PD.COLS_X.some((cx) => Math.abs(cx - a.x) < 0.6));
    this.aisles.push({ x: 51.35, z0: -55, z1: -10.6 }, { x: 54.65, z0: -55, z1: -10.6 }, { x: 59.5, z0: -55, z1: -10.6 }, { x: 70.2, z0: -49, z1: -10.6 });
    // The store's own people wear its red. (Changed after the dice are rolled, or every shopper after them would look different.)
    const spawn = (x: number, z: number, h: number, staff = false): Person => {
      const [wx, wz] = this.toWorld(x, z), look: Look & { topKind?: string } = ppl.randomLook(this.lookRng);
      if (staff) { look.top = 0xa3222a; if (look.topKind !== 'tee') look.topKind = 'shirt'; }
      const p = ppl.spawn(wx, wz, h + Math.PI, look);
      p.y = this.Y; p.visible = false; return p;
    };
    for (let i = 0; i < (this.low ? 5 : 11); i++) {
      const a = this.aisles[Math.floor(r() * this.aisles.length)];
      const z = a.z0 + r() * (a.z1 - a.z0);
      this.shoppers.push({ p: spawn(a.x, z, 0), path: [[a.x, z, 0]], i: 0, wait: r() * 3, kind: 'aisle', ax: [], cart: i % 2 === 0 ? 0 : -1 });
    }
    const doorPaths: [number, number, number][][] = [[[8, -10, 3], [8, -2, 0], [5, -0.8, 0], [5, 6.5, 5], [5, -0.8, 0], [8, -2, 0]], [[18, -10, 3], [18, -0.8, 0], [18, 6.5, 7], [18, -0.8, 0]]];
    doorPaths.forEach((path, i) => this.shoppers.push({ p: spawn(path[0][0], path[0][1], 0), path, i: 0, wait: i * 6, kind: 'door', ax: [], cart: i === 0 ? 0 : -1 }));
    // Cashiers at lanes 1, 3, 4 and 6, and a line at each that moves up as each customer pays and goes out.
    for (const li of this.low ? [0, 3] : [0, 2, 3, 5]) {
      const lx = PD.LANES[li];
      const c = spawn(lx + 1.2, -4.1, 0, true); this.face(c, -1, 0); c.pose = 'stand';
      this.shoppers.push({ p: c, path: [], i: 0, wait: 0, kind: 'still', ax: [], cart: -1 });
      for (let k = 0; k < 2 + (li % 2); k++) {
        const [qx, qz] = this.qPos(li, k);
        const q = spawn(qx, qz, 0); this.face(q, 0, 1); q.pose = 'stand';
        this.shoppers.push({ p: q, path: [], i: 0, wait: 2 + r() * 6, kind: 'queue', ax: [], cart: (k + li) % 2 === 0 ? 0 : -1, lane: li, slot: k, st: k === 0 ? 'pay' : 'line' });
      }
    }
    // Number the carts and make their instances (the kit's cart, lit like the fixtures).
    let n = 0;
    for (const s of this.shoppers) if (s.cart >= 0) s.cart = n++;
    if (this.cartMat && this.cartKit.length && n) {
      // Separate meshes, not instances: moving an instance means re-uploading its buffer every frame, which stalls the
      // Iris Xe (about 4 ms); a mesh's matrix is a uniform.
      for (let i = 0; i < n; i++) { const m = new THREE.Mesh(this.cartKit[1], this.cartMat); m.matrixAutoUpdate = false; m.name = 'pk-pushed-cart'; this.carts.push(m); this.group.add(m); }
    }
  }

  /** Where the k-th in line stands at a lane (store frame): in the lane's aisle, back from the register. */
  private qPos(li: number, k: number): [number, number] { return [PD.LANES[li] + 2.25, -4.8 - k * 1.9]; }

  private toWorld(x: number, z: number): [number, number] { return [PD.XE - x, PD.ZF - z]; }
  /** Point a person along a store-frame direction. */
  private face(p: Person, dx: number, dz: number): void { p.h = Math.atan2(-dx, -dz); }

  update(dt: number, shown: boolean, cx = 0, cz = 0, px = 1e9, pz = 1e9): void {
    this.nearDoors.length = 0;
    if (shown) this.lod(cx, cz);
    if (this.lotIm.length) {
      // Each cart in the lot by itself: the full one within a few steps, the plain one from there on.
      let near = 0;
      this.lotAt.forEach(([x, z], i) => { if (Math.hypot(x - cx, z - cz) < 20) near |= 1 << i; });
      if (near !== this.lotNear) {
        this.lotNear = near;
        this.lotIm.forEach((im, k) => { let n = 0; this.lotMs.forEach((m, i) => { if ((near >> i & 1) === 1 - k) im.setMatrixAt(n++, m); }); im.count = n; im.visible = n > 0; im.instanceMatrix.needsUpdate = true; });
      }
    }
    const r = this.r;
    for (const s of this.shoppers) {
      s.p.visible = (shown || s.kind === 'door') && s.st !== 'away';
      if (s.kind === 'still') continue;
      const lx = PD.XE - s.p.x, lz = PD.ZF - s.p.z;
      if (s.kind !== 'aisle' && lz > -3 && s.p.visible) this.nearDoors.push({ x: lx, z: lz });
      if (!shown && s.kind !== 'door') { this.cartAt(s); continue; }
      if (s.kind === 'queue') { this.queueStep(s, dt, lx, lz, px, pz); this.cartAt(s); continue; }
      if (s.wait > 0) { s.wait -= dt; s.p.speed = 0; s.p.pose = 'stand'; this.cartAt(s); continue; }
      const tgt = s.path[s.i];
      const dx = tgt[0] - lx, dz = tgt[1] - lz, d = Math.hypot(dx, dz);
      if (d < 0.15) {
        s.wait = tgt[2] * (0.5 + r());
        if (s.kind === 'door') { s.i = (s.i + 1) % s.path.length; continue; }
        // Aisle shoppers: browse along the aisle, now and then go round by the front aisle to another one.
        if (s.ax.length === 0) {
          const a = this.aisles.find((q) => Math.abs(q.x - lx) < 0.2);
          if (a && r() < 0.75) {
            s.path = [[a.x, a.z0 + r() * (a.z1 - a.z0), 2 + r() * 4]]; s.i = 0;
            if (r() < 0.5 && s.cart < 0) this.face(s.p, r() < 0.5 ? 1 : -1, 0);
          } else {
            const b = this.aisles[Math.floor(r() * this.aisles.length)];
            s.path = [[lx, -10.2, 0], [b.x, -10.2, 0], [b.x, b.z0 + r() * (b.z1 - b.z0), 3]]; s.i = 0; s.ax = [1];
          }
        } else if (s.i < s.path.length - 1) s.i++;
        else s.ax = [];
        continue;
      }
      this.walk(s, lx, lz, dx, dz, d, dt, s.cart >= 0 ? 0.95 : 1.15, px, pz);
      this.cartAt(s);
    }
  }

  /**
   * One step toward (lx + dx, lz + dz), stepping round the player: within reach ahead they veer to the side away from
   * the player, and right in front of the player they stop and wait.
   */
  private walk(s: Shopper, lx: number, lz: number, dx: number, dz: number, d: number, dt: number, sp: number, px: number, pz: number): void {
    let ux = dx / d, uz = dz / d;
    const ox = px - lx, oz = pz - lz, od = Math.hypot(ox, oz), ahead = ox * ux + oz * uz;
    const reach = s.cart >= 0 ? 2.4 : 1.7;
    if (od < reach && ahead > -0.2) {
      if (od < (s.cart >= 0 ? 1.5 : 0.75) && ahead > 0.25) { s.p.speed = 0; s.p.pose = 'stand'; return; }
      const cross = ux * oz - uz * ox, k = (1 - od / reach) * 1.8;
      const sx = cross > 0 ? uz : -uz, sz = cross > 0 ? -ux : ux;      // away from the side the player is on
      ux += sx * k; uz += sz * k;
      const n = Math.hypot(ux, uz); ux /= n; uz /= n;
    }
    const step = Math.min(d, sp * dt);
    const [wx, wz] = this.toWorld(lx + ux * step, lz + uz * step);
    s.p.x = wx; s.p.z = wz; s.p.y = this.Y;
    this.face(s.p, ux, uz);
    s.p.speed = sp; s.p.pose = 'walk';
  }

  /** The checkout line: move up to your place, pay at the front, go out by the nearer door, come back to the end of a line. */
  private queueStep(s: Shopper, dt: number, lx: number, lz: number, px: number, pz: number): void {
    const li = s.lane!, r = this.r;
    if (s.st === 'away') {
      s.wait -= dt; if (s.wait > 0) return;
      // Back in from the aisles to the end of this lane's line.
      s.slot = this.shoppers.filter((o) => o.kind === 'queue' && o.lane === li && (o.st === 'line' || o.st === 'pay')).length;
      s.st = 'line';
      const [qx] = this.qPos(li, 0), [wx, wz] = this.toWorld(qx + (r() - 0.5) * 0.4, -12.5);
      s.p.x = wx; s.p.z = wz;
      return;
    }
    if (s.st === 'leave') {
      const tgt = s.path[s.i], dx = tgt[0] - lx, dz = tgt[1] - lz, d = Math.hypot(dx, dz);
      if (d < 0.2) { if (++s.i >= s.path.length) { s.st = 'away'; s.wait = 4 + r() * 8; s.p.speed = 0; } return; }
      this.walk(s, lx, lz, dx, dz, d, dt, 1.1, px, pz);
      return;
    }
    const [tx, tz] = this.qPos(li, s.slot!);
    const dx = tx - lx, dz = tz - lz, d = Math.hypot(dx, dz);
    if (d > 0.12) { this.walk(s, lx, lz, dx, dz, d, dt, 0.9, px, pz); return; }
    this.face(s.p, 0, 1); s.p.speed = 0; s.p.pose = 'stand';
    if (s.slot !== 0) return;
    if (s.st !== 'pay') { s.st = 'pay'; s.wait = 6 + r() * 8; return; }
    s.wait -= dt; if (s.wait > 0) return;
    // Paid: out through the end of the lane to the nearer door, and everyone behind moves up one.
    const door = tx > 34 ? 18 : 5;
    s.st = 'leave'; s.i = 0; s.slot = -1;
    s.path = [[tx, -1.6, 0], [door + (r() - 0.5), -1.0, 0], [door, 3.2, 0]];
    for (const o of this.shoppers) if (o.kind === 'queue' && o.lane === li && o.st === 'line' && o.slot! > 0) o.slot!--;
  }

  /** A cart of the player's own (game/fetch.ts), lit like the others; its long side runs along x, the handle at the -x end. Not in the scene yet. */
  cart(): THREE.Mesh | null {
    if (!this.cartMat || !this.cartKit.length) return null;
    const m = new THREE.Mesh(this.cartKit[0].clone(), this.cartMat);
    m.matrixAutoUpdate = false; m.name = 'pk-fetch-cart';
    return m;
  }

  /** Put this shopper's cart in front of them, handle at their hands (hidden with them). */
  private cartAt(s: Shopper): void {
    const cm = this.carts[s.cart];
    if (s.cart < 0 || !cm) return;
    cm.visible = s.p.visible;
    if (!s.p.visible) return;
    const lx = PD.XE - s.p.x, lz = PD.ZF - s.p.z;
    if (!this.low) cm.geometry = this.cartKit[Math.hypot(lx - this.eye[0], lz - this.eye[1]) < 6 ? 0 : 1];
    const fx = -Math.sin(s.p.h), fz = -Math.cos(s.p.h);
    cm.matrix.makeRotationY(Math.atan2(fz, -fx)).setPosition(lx + fx * 0.8, 0, lz + fz * 0.8);
    cm.matrixWorldNeedsUpdate = true;
  }
}
