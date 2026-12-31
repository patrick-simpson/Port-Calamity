// Pardon's Surplus & Salvage: the big box on Second Thought Ave, its lot, and the store shell you can walk into.
// Where everything stands: pardonsSite.ts. The models: tools/blender/buildings.py `-- --store` (its header lists the
// objects in models/pardons.glb and what each is for). Unit 1 of the store: the place, the shell, the checkouts.
// Unit 2 (pardonsStock.ts): the stocked sales floor, the baked floor light (the floor material here reads it too),
// carts, shoppers and cashiers; the stock is drawn only from inside or right at the glass.
//
// Loaded through the download queue only once the mainland is wanted, like Main St's models:
//   high / medium: models/pardons.glb (exterior, interior, props); low (phones): models/pardons_far.glb alone, a closed
//   box, until somebody comes up to the doors (OPEN_AT): then the same files as the others, with every shelf drawn as its
//   far cards, fewer shoppers and a smaller packaging picture. From the lot's far side the plain box is drawn again.
// Collision, the lot's paint and the shadow box exist from the start, so the store is solid before it is drawn.
// The interior is drawn only with the camera inside or close in front of the glass; its light is in its vertex
// colours (unlit materials), so it costs no lights. The roof is a collision box from the ceiling up, which keeps the
// camera under the ceiling (camera.ts ducks under anything solid above it).

import * as THREE from 'three';
import { prime } from '../core/warmup';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Game } from '../core/game';
import { assets } from '../core/assets';
import { progress } from './progress';
import { BRIDGE_SPANS, groundAt } from './plan';
import { CORRALS, DRIVES_N, LOT_COLS, LOT_LAMPS, PD, ROAD_SIGN, STALL, pdRect } from './pardonsSite';
import { PardonsStock, bakedLight } from './pardonsStock';
import { PardonsFinds } from './pardonsFinds';
import type { Box } from './collide';
import { nightBloom } from '../core/post';
import { plantExtra } from './floraAssets';
import { indoors } from './indoors';
import { URB } from './urbanDetail';

const NIGHT = { value: 0 };
/** Low: the store is fetched and opened this near the doors, and drawn as the plain box again past the second (metres). */
const OPEN_AT = 90, PLAIN_AT = 130;

/** The store, for what is played in it (game/fetch.ts). Null before the mainland's buildings are made. */
export let pardonsStore: PardonsStore | null = null;

/** What stands at the top of the scene and is never inside the store (cover()). */
const BESIDE = new Set(['shop-signs', 'shop-boards', 'store-signs', 'snowbanks', 'rental-docks', 'boat dock', 'fishing']);
const PV = new THREE.Matrix4(), ZOOM = new THREE.Matrix4(), VIEW = new THREE.Frustum(), WIDE = new THREE.PerspectiveCamera(), AT = new THREE.Vector3(), BALL = new THREE.Sphere();
const HOLE = { x0: 0, x1: 0, y0: 0, y1: 0 }, CL = [new THREE.Vector4(), new THREE.Vector4()], NEAR_W = 0.05;
const SHADE = [0, 1, 2, 3].map(() => new THREE.Vector4());

function canvasTex(n: number, draw: (c: CanvasRenderingContext2D, n: number) => void, srgb = true): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = cv.height = n;
  const c = cv.getContext('2d')!;
  draw(c, n);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}
function rnd(seed: number): () => number { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** Vinyl composition tile, 16 x 16 tiles of 0.305 m per repeat: cream, each a shade off its neighbour and its flecks turned a quarter from it. */
const VCT_M = 0.305 * 16;
function vctTex(n = 1024): THREE.CanvasTexture {
  return canvasTex(n, (c) => {
    const r = rnd(11), t = 64;
    c.scale(n / 1024, n / 1024);
    c.fillStyle = '#beb8a8'; c.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      const x = i * t, y = j * t, k = r() < 0.05 ? 7 + r() * 5 : r() * 7, turn = (i + j) % 2 === 1;
      c.save(); c.beginPath(); c.rect(x + 0.6, y + 0.6, t - 1.2, t - 1.2); c.clip();
      c.fillStyle = `rgb(${Math.round(231 - k)},${Math.round(225 - k)},${Math.round(211 - k * 1.1)})`; c.fillRect(x, y, t, t);
      for (let s = 0; s < 70; s++) {
        const l = 1 + r() * 3.6, w = 0.4 + r() * 0.7, a = 0.08 + r() * 0.16, px = x + r() * t, py = y + r() * t;
        c.fillStyle = r() < 0.62 ? `rgba(168,157,134,${a})` : `rgba(252,249,240,${a + 0.1})`;
        c.beginPath(); c.ellipse(px, py, turn ? w : l, turn ? l : w, (r() - 0.5) * 0.9, 0, 7); c.fill();
      }
      c.fillStyle = 'rgba(255,253,246,0.35)'; c.fillRect(x + 0.6, y + 0.6, t, 0.8); c.fillStyle = 'rgba(110,98,76,0.2)'; c.fillRect(x, y + t - 1.6, t, 1);
      c.restore();
    }
  });
}
/** Drop ceiling: two 0.6 x 1.2 m tiles per 1.2 m repeat, white T-bar grid, fissured tile. */
const CEIL_M = 1.2;
function ceilTex(): THREE.CanvasTexture {
  return canvasTex(256, (c, n) => {
    const r = rnd(5);
    c.fillStyle = '#e6e5e0'; c.fillRect(0, 0, n, n);
    for (let i = 0; i < 1600; i++) { const v = 196 + r() * 40; c.fillStyle = `rgba(${v},${v},${v - 4},0.6)`; c.fillRect(r() * n, r() * n, 1 + r() * 3, 1); }
    c.fillStyle = '#c9c8c3';
    c.fillRect(0, 0, n, 4); c.fillRect(0, 0, 4, n); c.fillRect(n / 2 - 2, 0, 4, n);
  });
}
/** The lot's paving, stalls and crossings, worked out by place (world metres): faded asphalt, sealed cracks, patches, oil where cars stand, worn yellow paint ruled to a pixel's width at least so that it holds together far off. */
function lotMaterial(lite: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const n = Math.floor((STALL.z1 - STALL.z0) / STALL.w), x0 = PD.LOT.x0, f = (v: number) => v.toFixed(2);
  if (lite) m.defines = { ...(m.defines ?? {}), LITE: '' };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSheet = URB.tex;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLot = position.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vLot; uniform sampler2D uSheet;
float lHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float lLine( float d, float w, float f ) { return ( 1.0 - smoothstep( w, w + f, d ) ) * min( 1.0, 2.0 * w / f ); }`)
      .replace('#include <map_fragment>', `
vec2 w = max( fwidth( vLot ), vec2( 1e-4 ) );
#ifdef LITE
vec4 g = texture2D( uSheet, vLot / 20.0 ); float tone = g.r, soil = g.a, grit = texture2D( uSheet, vLot / 2.3 ).a; vec2 lean = vec2( 0.0 );
#else
vec4 g = texture2D( uSheet, vLot / 1.7 ); float tone = texture2D( uSheet, vLot / 27.0 ).a, soil = texture2D( uSheet, vLot / 6.1 ).a, grit = g.b; vec2 lean = g.rg - 0.5;
#endif
vec3 tar = vec3( 0.142, 0.14, 0.134 ) * ( 0.72 + 0.56 * tone ) * ( 0.62 + 0.76 * grit );
vec2 cell = floor( vLot / vec2( 13.0, 17.0 ) ), in2 = vLot / vec2( 13.0, 17.0 ) - cell; float h = lHash( cell );
float patched = h > 0.8 ? step( 0.22, in2.x ) * step( in2.x, 0.62 ) * step( 0.3, in2.y ) * step( in2.y, 0.55 + 0.3 * fract( h * 9.0 ) ) : 0.0;
tar *= 1.0 - 0.3 * patched;
// Cracks somebody has run a line of tar along: one way with the paving, and across it.
float a1 = vLot.x + 0.3 * sin( vLot.y * 0.43 ) + 0.05 * sin( vLot.y * 1.7 ) + 0.02 * sin( vLot.y * 5.3 ), a2 = vLot.y + 0.35 * sin( vLot.x * 0.37 + 1.0 ) + 0.05 * sin( vLot.x * 1.9 ) + 0.02 * sin( vLot.x * 6.1 );
float seal = max( lLine( abs( fract( a1 / 9.25 ) - 0.5 ) * 9.25, 0.035, w.x ) * step( 0.45, lHash( vec2( floor( a1 / 9.25 ), floor( vLot.y / 15.0 ) ) ) ),
  lLine( abs( fract( a2 / 21.0 ) - 0.5 ) * 21.0, 0.035, w.y ) * step( 0.4, lHash( vec2( floor( vLot.x / 12.0 ), floor( a2 / 21.0 ) + 40.0 ) ) ) );
tar *= 1.0 - 0.55 * seal;
// The rows: how far along one (x), and the stall (z).
float rx = vLot.x - ${f(x0)}, d = rx - 13.0, k = d < - 3.0 ? rx + 5.5 : mod( d, 18.5 ), row = d < - 7.5 || ( d > 0.0 && k < 11.0 ) ? 1.0 : 0.0;
float sz = ( vLot.y - ${f(STALL.z0)} ) / ${f(STALL.w)}, inz = step( - 0.03, sz ) * step( sz, ${n}.03 ), paint = 0.0;
if ( row * inz > 0.0 ) {
  float dx = min( abs( k - 2.9 ), abs( k - 8.1 ) ), at = lHash( vec2( floor( sz ), floor( rx / 5.5 ) ) );
  tar *= 1.0 - 0.5 * smoothstep( 0.55, 0.1, length( vec2( dx + 0.5 * ( at - 0.5 ), ( fract( sz ) - 0.5 ) * 2.74 ) ) - 0.5 * ( soil - 0.4 ) ) * smoothstep( 0.45, 0.95, at );
  paint = max( lLine( abs( fract( sz + 0.5 ) - 0.5 ) * 2.74, 0.05, w.y ) * step( 0.3, k < 5.5 ? k : 11.0 - k + step( rx, 6.0 ) * 9.0 ) , d > 0.0 ? lLine( abs( k - 5.5 ), 0.05, w.x ) : 0.0 );
}
// The two crossings.
float cx = ${f(PD.XE)} - vLot.x, cz = ${f(PD.ZF - PD.SBZ)} - vLot.y; cx = min( abs( cx - 5.0 ), abs( cx - 18.0 ) );
if ( cz > 4.4 && cz < 12.0 && cx < 2.95 ) paint = max( paint, lLine( abs( fract( cx / 0.9 + 0.5 ) - 0.5 ) * 0.9, 0.23, w.x ) );
paint *= 1.0 - 0.85 * smoothstep( 0.46, 0.66, 0.55 * soil + 0.45 * grit );
diffuseColor.rgb = mix( tar, vec3( 0.6, 0.4, 0.045 ) * ( 0.7 + 0.5 * grit ), paint * 0.92 );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.96 - 0.1 * tone, 0.75, paint );')
      .replace('#include <normal_fragment_maps>', lite ? '' : '{ vec2 b = lean * 0.8 * smoothstep( 0.03, 0.006, max( w.x, w.y ) ); normal = normalize( normal + ( viewMatrix * vec4( b.x, 0.0, b.y, 0.0 ) ).xyz ); }');
  };
  m.customProgramCacheKey = () => 'pd-lot' + (lite ? '-lite' : '');
  return m;
}

/** World-space coordinates in units of `m` meters, from position and normal (the meshes are placed by matrix, so give it). */
function planarUV(g: THREE.BufferGeometry, m: number, mat: THREE.Matrix4): void {
  const p = g.getAttribute('position'), nr = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2), v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mat);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mat); n.fromBufferAttribute(nr, i).applyMatrix3(nm);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    let u: number, w: number;
    if (ay > 0.7) { u = v.x / m; w = v.z / m; } else if (ax > az) { u = v.z / m; w = v.y / m; } else { u = v.x / m; w = v.y / m; }
    uv[i * 2] = u; uv[i * 2 + 1] = w;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** The loading annex on the back wall (store frame) and the flag pole on the walk east of the entrances. */
const ANNEX = { x0: 54, x1: 80, d: 2.6, h: 5.4, doors: [59, 65, 71] };
/** The trucks' yard behind it (world): asphalt, and no trees (ground.ts). */
const YARD = PD.YARD;
const FLAG = { x: -1.6, z: 4.0, h: 9.5 };
const FLAG_T = { value: 0 };

/** The flag: a canvas of thirteen stripes and the canton, rippling along its fly (the hoist stays on the pole). */
function flagMaterial(): THREE.MeshStandardMaterial {
  const t = canvasTex(256, (c, n) => {
    const h = n / 13;
    for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#f4f2ee' : '#b3243a'; c.fillRect(0, i * h, n, h + 0.5); }
    c.fillStyle = '#2b3268'; c.fillRect(0, 0, n * 0.4, h * 7);
    c.fillStyle = '#f4f2ee';
    for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) { c.beginPath(); c.arc(n * 0.4 * ((k + (r % 2 ? 1 : 0.5)) / 6), h * 7 * ((r + 0.5) / 9), 2.2, 0, 7); c.fill(); }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = FLAG_T;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ float f = uv.x; float w = sin(f * 7.0 - uT * 5.5) * 0.13 + sin(f * 13.0 - uT * 8.3 + uv.y * 2.0) * 0.04;
  transformed.z += w * f; transformed.y -= 0.12 * f * f; transformed.x -= 0.06 * f * abs(w) * 4.0; }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
{ float f = uv.x; objectNormal = normalize(vec3(-cos(f * 7.0 - uT * 5.5) * 0.9 * f, 0.0, 1.0)); }`);
  };
  m.customProgramCacheKey = () => 'pd-flag';
  return m;
}

export class PardonsStore {
  readonly group = new THREE.Group();
  private interior = new THREE.Group();
  private state: 'idle' | 'loading' | 'done' = 'idle';
  private low: boolean;
  /** Low: what is seen from afar and what is built at the doors; on the other presets `root` is the group itself and `plain` stays empty. */
  private root: THREE.Object3D = this.group;
  private plain = new THREE.Group();
  private opening = false;
  private shutBoxes: Box[] = [];
  private Y: number;
  private M: THREE.Matrix4;
  private inv: THREE.Matrix4;
  private cam = new THREE.Vector3();
  private loc = new THREE.Vector3();
  private shown = true;
  private glass: THREE.MeshStandardMaterial | null = null;
  private stdMats: THREE.MeshStandardMaterial[] = [];
  private lens: THREE.MeshBasicMaterial | null = null;
  private leaves: { mesh: THREE.Object3D; x0: number; dir: number; open: number }[] = [];
  private doorAt: { x: number; z: number }[] = [];
  private stock: PardonsStock | null = null;
  private finds: PardonsFinds | null = null;
  private last = 0;
  /** Whether the camera is inside the store (for the rest of the game: sound, weather). */
  inside = false;

  constructor(private game: Game, parent: THREE.Object3D, private env: () => THREE.Texture | null) {
    pardonsStore = this;
    game.cover = (on) => this.cover(on);
    this.low = game.quality.name === 'low';
    this.group.name = 'pardons'; this.interior.name = 'pardons-interior';
    this.Y = groundAt(PD.XE - PD.SW / 2, PD.ZF + PD.SD / 2);
    this.M = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(PD.XE, this.Y, PD.ZF);
    this.inv = this.M.clone().invert();
    for (const [x, y] of [[0.3, 0], [PD.SEW - 0.3, 0], [PD.SEW - 0.3, PD.SCH], [0.3, PD.SCH]]) this.front.push(new THREE.Vector3(x, y, PD.SBZ).applyMatrix4(this.M));
    parent.add(this.group);
    if (this.low) { const full = new THREE.Group(); full.visible = false; this.root = full; this.group.add(full, this.plain); }
    this.solid(this.low);
    this.lot();
    this.shadowBox();
    for (const [d0, d1] of PD.DOORS) this.doorAt.push({ x: (d0 + d1) / 2, z: PD.SBZ });
    // Trees at the store ends of the lot's islands, as the real lot has young maples: not on the last, which stands in front of the
    // doors and the name over them.
    const green = [0x6f9a50, 0x82aa5a, 0x5e8b4b, 0x7f9c54];
    LOT_COLS.filter((c) => c.kind === 'D').slice(0, -1).forEach((c, i) => plantExtra(i % 2 ? 'redoak' : 'maple', (c.x0 + c.x1) / 2, this.Y + 0.17, STALL.z1 + 1.3, i * 1.7, 0.55 + 0.08 * (i % 3), green[i % 4]));
  }

  /** Walls, the storefront with its door gaps, the roof from the ceiling up, the soffit, columns, counters, bollards, lot furniture. */
  private solid(shut: boolean): void {
    const col = this.game.col, Y = this.Y;
    const box = (x0: number, z0: number, x1: number, z1: number, y1: number, y0 = -1) => { const r = pdRect(x0, z0, x1, z1); return col.addBox(r.x0, r.z0, r.x1, r.z1, Y + y1, Y + y0); };
    const { SW, SD, SH, SEW, SBZ, SEH, SCH } = PD;
    const lot = (): void => {
      // The lot: lamp bases, corrals, the road sign's posts.
      for (const [lx, lz] of LOT_LAMPS) col.addBoxC(lx, lz, 0.7, 0.7, Y + 0.7, Y - 1);
      for (const q of CORRALS) col.addBoxC(q.x, q.z, 6.1, 1.4, Y + 1.05, Y - 1);
      for (const s of [-1.7, 1.7]) col.addBoxC(ROAD_SIGN.x, ROAD_SIGN.z + s, 0.6, 0.6, Y + 9.4, Y - 1);
      col.addBoxC(ROAD_SIGN.x, ROAD_SIGN.z, 1.2, 5.8, Y + 0.6, Y - 1);
    };
    if (shut) {
      // Phones draw pd_far alone (a closed box, the storefront a dark panel) and lowLot()'s stand-ins: solid as drawn,
      // no walk-in shell with nothing inside it, until open() has something to put there.
      this.shutBoxes.push(box(0, -SD - 0.1, SW, 0.1, SH), box(0, -2, SEW, SBZ + 0.05, SEH));
      box(ANNEX.x0, -SD - ANNEX.d, ANNEX.x1, -SD + 0.1, ANNEX.h);
      lot();
      return;
    }
    box(0, -SD - 0.1, SW, -SD + 0.3, SH);
    box(SW - 0.3, -SD, SW + 0.1, 0.1, SH);
    box(-0.1, -SD, 0.3, SBZ + 0.05, SEH);
    box(SEW - 0.3, -0.3, SW, 0.1, SH);
    box(SEW - 0.3, -0.3, SEW, SBZ + 0.05, SEH);
    let x = 0;
    for (const [d0, d1] of PD.DOORS) { box(x, SBZ - 0.15, d0, SBZ + 0.05, SEH); box(d0, SBZ - 0.15, d1, SBZ + 0.05, SEH, 2.3); x = d1; }
    box(x, SBZ - 0.15, SEW, SBZ + 0.05, SEH);
    box(0, -SD, SW, 0, SEH, SCH);
    box(0, 0, SEW, SBZ, SEH, SCH);
    box(0.3, PD.SOFFIT_Z, 60, -0.3, SCH, PD.SOFFIT_Y);
    for (const cx of PD.COLS_X) for (const cz of PD.COLS_Z) box(cx - 0.17, cz - 0.17, cx + 0.17, cz + 0.17, SCH);
    for (const lx of PD.LANES) { box(lx, -7.22, lx + 0.82, -2.3, 1.12); box(lx + 0.8, -3.6, lx + 1.5, -2.3, 0.82); }
    // Outside: the loading annex on the back wall and its dumpster, the flag pole on the east walk.
    if (!this.low) box(ANNEX.x0, -SD - ANNEX.d, ANNEX.x1, -SD + 0.1, ANNEX.h);
    box(50.5, -SD - 1.6, 52.5, -SD - 0.25, 1.3);
    box(FLAG.x - 0.12, FLAG.z - 0.12, FLAG.x + 0.12, FLAG.z + 0.12, FLAG.h);
    box(1.0, -6.45, 7.05, -5.55, 1.1); box(6.2, -9.0, 7.0, -6.4, 1.05);
    for (let k = 0; k < 11; k++) { const bx = 1.1 + k * 2.08; box(bx - 0.16, SBZ + 3.54, bx + 0.16, SBZ + 3.86, 1.16); }
    if (!this.low) lot();
  }

  /** Phones: plain stand-ins for what pardons.glb would bring and the lot's solids stand for (lamps, corrals, the road sign, the annex). */
  private lowLot(): void {
    const Y = this.Y, parts: THREE.BufferGeometry[] = [];
    const add = (w: number, h: number, d: number, x: number, y: number, z: number, m?: THREE.Matrix4) => {
      const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
      if (m) g.applyMatrix4(m);
      parts.push(g);
    };
    for (const [lx, lz] of LOT_LAMPS) { add(0.7, 0.7, 0.7, lx, Y, lz); add(0.2, 8.3, 0.2, lx, Y + 0.7, lz); add(1.4, 0.25, 0.5, lx, Y + 8.8, lz); }
    for (const q of CORRALS) for (const dz of [-0.62, 0.62]) { add(6.1, 0.08, 0.08, q.x, Y + 0.97, q.z + dz); add(6.1, 0.08, 0.08, q.x, Y + 0.45, q.z + dz); for (const dx of [-3, 0, 3]) add(0.08, 1.05, 0.08, q.x + dx, Y, q.z + dz); }
    for (const q of CORRALS) add(0.08, 1.05, 1.32, q.x - 3 * q.open, Y, q.z);
    for (const s of [-1.7, 1.7]) add(0.3, 9.4, 0.3, ROAD_SIGN.x, Y, ROAD_SIGN.z + s);
    add(1.2, 0.6, 5.8, ROAD_SIGN.x, Y, ROAD_SIGN.z); add(0.35, 3.2, 5.4, ROAD_SIGN.x, Y + 6, ROAD_SIGN.z);
    add(ANNEX.x1 - ANNEX.x0, ANNEX.h, ANNEX.d, (ANNEX.x0 + ANNEX.x1) / 2, 0, -PD.SD - ANNEX.d / 2, this.M);
    const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()));
    for (const g of parts) g.dispose();
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8d8f8c, roughness: 0.7, metalness: 0.2 }));
    mesh.name = 'pd_lowlot'; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    this.plain.add(mesh);
  }

  /** Asphalt over the block with its painted stalls, curbed islands at the row ends, aprons over the walks at the driveways. */
  private lot(): void {
    const Y = this.Y, L = PD.LOT;
    const quad = (out: number[], x0: number, z0: number, x1: number, z1: number, y: number) => out.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
    const asp: number[] = [];
    quad(asp, L.x0, L.z0, L.x1, L.z1, Y + 0.02);
    // Round the west end, wide enough for a truck, to the yard behind the dock.
    quad(asp, L.x0 - 3.5, L.z1, PD.XE - PD.SW, PD.ZF + PD.SD, Y + 0.02);
    quad(asp, L.x0 - 3.5, L.z1 - 6, L.x0, L.z1, Y + 0.02);
    // (Round the concrete the trailers and the bin stand on, never under it: the asphalt is pulled forward and would show through.)
    const back = PD.ZF + PD.SD, wall = back + ANNEX.d, end = wall + 9, w = PD.XE - ANNEX.x1, e = PD.XE - ANNEX.x0, o = 0.04;
    quad(asp, YARD.x0, back, w, wall, Y + 0.02); quad(asp, YARD.x0, wall, w - 0.6 + o, end, Y + 0.02);
    quad(asp, YARD.x0, end - o, YARD.x1, YARD.z1, Y + 0.02); quad(asp, e + 1 - o, back + 2.4 - o, YARD.x1, end, Y + 0.02);
    quad(asp, e + 8.4 - o, back, YARD.x1, back + 2.4, Y + 0.02);
    // Up to the edge of the front walk: 4.2 m out from the entrance block, 4 m along the block wall.
    quad(asp, PD.XE - PD.SEW, L.z1, L.x1, PD.ZF - PD.SBZ - 4.2, Y + 0.02);
    quad(asp, PD.XE - PD.SW, L.z1, PD.XE - PD.SEW, PD.ZF - 4, Y + 0.02);
    for (const [a, b] of DRIVES_N) quad(asp, a, L.z0 - 3.6, b, L.z0, Y + 0.025);
    quad(asp, L.x1, -1172, L.x1 + 3.6, -1164, Y + 0.025);
    const geo = (a: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.computeVertexNormals(); return g; };
    const am = new THREE.Mesh(geo(asp), lotMaterial(this.low));
    am.receiveShadow = true; am.name = 'pardons-lot'; am.renderOrder = -1;
    // Islands: a curb and grass at each end of the double rows.
    const isl: THREE.BufferGeometry[] = [], grass: THREE.BufferGeometry[] = [];
    for (const c of LOT_COLS) {
      if (c.kind !== 'D') continue;
      for (const zc of [STALL.z0 - 1.3, STALL.z1 + 1.3]) {
        isl.push(new THREE.BoxGeometry(c.x1 - c.x0 - 0.6, 0.16, 2.2).translate((c.x0 + c.x1) / 2, Y + 0.08, zc));
        grass.push(new THREE.BoxGeometry(c.x1 - c.x0 - 0.9, 0.02, 1.9).translate((c.x0 + c.x1) / 2, Y + 0.17, zc));
      }
    }
    const im = new THREE.Mesh(mergeGeometries(isl), new THREE.MeshStandardMaterial({ color: 0xc8c3b8, roughness: 0.9 }));
    const gm = new THREE.Mesh(mergeGeometries(grass), new THREE.MeshStandardMaterial({ color: 0x5d7a3a, roughness: 1 }));
    for (const m of [am, im, gm]) { m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); }
  }

  private shadowBox(): void {
    const { SW, SD, SH, SEW, SBZ, SEH } = PD;
    const g = mergeGeometries([
      new THREE.BoxGeometry(SW, SH, SD).translate(SW / 2, SH / 2, -SD / 2),
      new THREE.BoxGeometry(SEW, SEH, SBZ + 2).translate(SEW / 2, SEH / 2, (SBZ - 2) / 2),
    ].map((b) => b.deleteAttribute('uv').deleteAttribute('normal').applyMatrix4(this.M)));
    const caster = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    caster.castShadow = true; caster.name = 'pardons-shadow'; caster.matrixAutoUpdate = false;
    this.group.add(caster);
  }

  update(): void {
    const cam = this.game.camera.getWorldPosition(this.cam);
    if (this.state === 'idle' && (progress.spans >= BRIDGE_SPANS - 1 || cam.z < -900)) { this.state = 'loading'; void this.load(); }
    const dx = cam.x - (PD.XE - PD.SW / 2), dz = cam.z - (PD.ZF + PD.SD / 2);
    const see = dx * dx + dz * dz < (this.game.quality.drawDist + 120) ** 2;
    if (see !== this.shown) { this.shown = see; this.group.visible = see; }
    if (!see) { nightBloom.scale = 1; this.inside = indoors.in = indoors.shut = false; this.cullOutside(false); return; }
    const l = this.loc.copy(cam).applyMatrix4(this.inv);
    const clx = l.x, clz = l.z;
    this.inside = l.x > -0.5 && l.x < PD.SW + 0.5 && l.z > -PD.SD - 0.5 && l.z < PD.SBZ && l.y < PD.SEH;
    const front = l.z >= PD.SBZ && l.z < PD.SBZ + 45 && l.x > -20 && l.x < PD.SEW + 20;
    if (this.low) {
      const dd = Math.hypot(cam.x - (PD.XE - 11), cam.z - PD.ZF);
      if (!this.opening && this.state === 'done' && dd < OPEN_AT) { this.opening = true; void this.open(); }
      const full = !this.shutBoxes.length && dd < PLAIN_AT;
      this.root.visible = full; this.plain.visible = !full;
    }
    this.interior.visible = (!this.low || !this.shutBoxes.length) && (this.inside || front);
    nightBloom.scale = this.inside ? 0 : 1;
    indoors.in = this.inside && l.z < -1.5;
    this.cullOutside(indoors.in);
    // (For who and which cars are drawn next frame, so with 15 degrees to spare on every side; cover() has the last word.)
    const pc = this.game.camera as THREE.PerspectiveCamera;
    WIDE.fov = Math.min(150, pc.fov + 30); WIDE.aspect = pc.aspect; WIDE.near = 0.1; WIDE.updateProjectionMatrix();
    indoors.shut = this.inside && this.interior.visible && !this.glassSeen(WIDE);
    // The doors open for whoever is near: the player (or the camera) within 4 m of the opening.
    const p = this.game.player;
    const pl = this.loc.set(p ? p.x : cam.x, this.Y, p ? p.z : cam.z).applyMatrix4(this.inv);
    const now = performance.now(), dt = Math.min(0.1, this.last ? (now - this.last) / 1000 : 1 / 60); this.last = now;
    const near = this.stock ? this.stock.nearDoors : [];
    // The stock (most of the interior's triangles) only from inside or right at the glass: from the lot it is not drawn.
    const stockOn = this.interior.visible && (this.inside || clz < PD.SBZ + 14);
    if (this.stock) { this.stock.group.visible = stockOn; this.stock.update(dt, stockOn, clx, clz, pl.x, pl.z); }
    if (this.finds) this.finds.update(stockOn, this.inside, pl.x, pl.z);
    for (const lf of this.leaves) {
      let d = this.doorAt.reduce((m, q) => Math.min(m, Math.hypot(pl.x - q.x, pl.z - q.z)), 1e9);
      for (const s of near) for (const q of this.doorAt) d = Math.min(d, Math.hypot(s.x - q.x, s.z - q.z));
      const want = d < 4.2 ? 1 : 0;
      lf.open += Math.sign(want - lf.open) * Math.min(Math.abs(want - lf.open), dt * 1.6);
      lf.mesh.position.x = lf.x0 + lf.dir * 1.4 * (lf.open * lf.open * (3 - 2 * lf.open));
    }
    FLAG_T.value = now / 1000;
    // The glow behind the storefront stands in for the interior when it is not drawn (from the lot, at night).
    if (this.glow) this.glow.visible = !this.interior.visible && NIGHT.value > 0.02;
    const env = this.env();
    if (this.glass && this.glass.envMap !== env) {
      this.glass.envMap = env; this.glass.needsUpdate = true;
      for (const m of this.stdMats) { m.envMap = env; m.envMapIntensity = 0.7; m.needsUpdate = true; }
    }
  }

  /**
   * Inside, past the vestibule, the walls hide everything but the lot through the storefront glass: draw the world only
   * to 260 m (the lot and the far side of the avenue) and leave the sun's shadow map as it is (nothing inside is lit by
   * it). Both are put back the moment the camera is in the vestibule or outside.
   */
  private culled = false;
  private farWas = 0;
  private cullOutside(on: boolean): void {
    if (on === this.culled) return;
    this.culled = on;
    const cam = this.game.camera as THREE.PerspectiveCamera, r = this.game.renderer;
    if (on) { this.farWas = cam.far; cam.far = Math.min(cam.far, 260); r.shadowMap.autoUpdate = false; }
    else { cam.far = this.farWas || cam.far; r.shadowMap.autoUpdate = true; r.shadowMap.needsUpdate = true; }
    cam.updateProjectionMatrix();
  }

  /**
   * How much of this lens (standing where the game's camera stands) the storefront glass, the one way to see out, takes up:
   * its box on the screen, -1..1 both ways, into HOLE. False: none of it is in view.
   */
  private readonly front: THREE.Vector3[] = [];
  private glassSeen(lens: THREE.PerspectiveCamera): boolean {
    const cam = this.game.camera;
    cam.updateMatrixWorld();
    PV.multiplyMatrices(lens.projectionMatrix, cam.matrixWorldInverse);
    HOLE.x0 = HOLE.y0 = 1; HOLE.x1 = HOLE.y1 = -1;
    for (let i = 0; i < 4; i++) {
      const q = this.front[(i + 1) % 4], a = CL[0].set(this.front[i].x, this.front[i].y, this.front[i].z, 1).applyMatrix4(PV), b = CL[1].set(q.x, q.y, q.z, 1).applyMatrix4(PV);
      // The edge from a to b, as far as it is in front of the eye.
      if (a.w < NEAR_W && b.w < NEAR_W) continue;
      if (a.w < NEAR_W) a.lerp(b, (NEAR_W - a.w) / (b.w - a.w)); else if (b.w < NEAR_W) b.lerp(a, (NEAR_W - b.w) / (a.w - b.w));
      for (const c of CL) { const x = c.x / c.w, y = c.y / c.w; HOLE.x0 = Math.min(HOLE.x0, x); HOLE.x1 = Math.max(HOLE.x1, x); HOLE.y0 = Math.min(HOLE.y0, y); HOLE.y1 = Math.max(HOLE.y1, y); }
    }
    HOLE.x0 = Math.max(-1, HOLE.x0); HOLE.x1 = Math.min(1, HOLE.x1); HOLE.y0 = Math.max(-1, HOLE.y0); HOLE.y1 = Math.min(1, HOLE.y1);
    return HOLE.x0 < HOLE.x1 && HOLE.y0 < HOLE.y1;
  }

  /**
   * Just before a frame is drawn, what this building hides is taken away, and put back right after it (nobody else sees it
   * gone, so nothing else has to know):
   *   inside, no front glass in view    the town, the lot and the outside of the building
   *   inside, some glass in view        whatever of the town is not in line with the glass
   *   outside, near the front           whatever of the town stands right behind the building
   */
  private readonly away: THREE.Object3D[] = [];
  private shadowsWere: [boolean, boolean] | null = null;
  private town: THREE.Mesh[] = [];
  private townAt = 0;
  private cover(on: boolean): void {
    const sm = this.game.renderer.shadowMap, off = this.away;
    if (!on) {
      for (const o of off) o.visible = true;
      off.length = 0;
      if (this.shadowsWere) { [sm.autoUpdate, sm.needsUpdate] = this.shadowsWere; this.shadowsWere = null; }
      return;
    }
    if (!this.shown || !this.interior.visible) return;
    const cam = this.game.camera as THREE.PerspectiveCamera, scene = this.game.scene;
    cam.updateMatrixWorld();
    const e = AT.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(this.inv);
    const within = e.x > 0.3 && e.x < PD.SW - 0.3 && e.z > -PD.SD && e.z < PD.SBZ - 0.1 && e.y < PD.SCH;
    const hide = (o: THREE.Object3D): void => { if (o.visible) { o.visible = false; off.push(o); } };
    if (within && !this.glassSeen(cam)) {
      for (const o of scene.children) {
        if (BESIDE.has(o.name)) hide(o);
        // (The season's hats and snowballs go where people go; they are the ones drawn wherever they are.)
        else if (o.name === 'christmas') { for (const q of o.children) if (q.frustumCulled) hide(q); }
      }
      // Down from the scene to this building, everything standing beside the way there (the lights, and whoever may be in here, are at the top).
      for (let o: THREE.Object3D = this.group; o.parent && o.parent !== scene; o = o.parent) for (const q of o.parent.children) if (q !== o) hide(q);
      for (const g of new Set([this.group, this.root])) for (const o of g.children) if (o !== this.interior && o !== this.root && o.name !== 'pd_ext') hide(o);
      this.shadowsWere = [sm.autoUpdate, sm.needsUpdate];
      sm.autoUpdate = sm.needsUpdate = false;
      return;
    }
    if (within) {
      const sx = 2 / (HOLE.x1 - HOLE.x0), sy = 2 / (HOLE.y1 - HOLE.y0);
      VIEW.setFromProjectionMatrix(PV.premultiply(ZOOM.set(sx, 0, 0, -sx * (HOLE.x0 + HOLE.x1) / 2, 0, sy, 0, -sy * (HOLE.y0 + HOLE.y1) / 2, 0, 0, 1, 0, 0, 0, 0, 1)));
    } else {
      if (e.z < PD.SBZ + 0.5 || e.y > PD.SH - 1) return;
      // Behind the front wall (z), under a line over its top (y) and between lines past its two ends (x): what is there is hidden.
      const T = PD.SH - 0.2;
      SHADE[0].set(0, 0, -1, -2);
      SHADE[1].set(0, -e.z, e.y - T, e.z * T);
      SHADE[2].set(e.z, 0, -e.x, 0);
      SHADE[3].set(-e.z, 0, e.x - PD.SW, e.z * PD.SW);
    }
    const now = performance.now();
    if (now - this.townAt > 1500) {
      this.townAt = now; this.town.length = 0;
      // (Nothing of the sales floor's own: the finds, Doreen's sign, what is on her list.)
      const walk = (o: THREE.Object3D): void => {
        if (o === this.interior) return;
        for (const q of o.children) walk(q);
        if ((o as THREE.Mesh).isMesh && o.frustumCulled && !o.children.length && !o.name.startsWith('pd_') && !o.name.startsWith('pardons')) this.town.push(o as THREE.Mesh);
      };
      const world = scene.getObjectByName('world');
      if (world) walk(world);
    }
    for (const o of this.town) {
      if (!o.visible) continue;
      const own = (o as THREE.InstancedMesh).boundingSphere, bs = own !== undefined ? own : o.geometry.boundingSphere;
      if (!bs) continue;
      BALL.copy(bs).applyMatrix4(o.matrixWorld);
      if (within) { if (!VIEW.intersectsSphere(BALL)) hide(o); continue; }
      // (Near enough to throw a shadow round the building it stays.)
      if (o.castShadow && sm.enabled && BALL.center.distanceTo(cam.position) - BALL.radius < 220) continue;
      const c = BALL.center.applyMatrix4(this.inv);
      if (SHADE.every((n) => n.x * c.x + n.y * c.y + n.z * c.z + n.w > BALL.radius * Math.hypot(n.x, n.y, n.z))) hide(o);
    }
  }

  setNight(n: number): void {
    NIGHT.value = n;
    if (this.lens) this.lens.color.setScalar(0.25 + 1.6 * n);
    for (const m of this.nightMats) { m.opacity = n; m.visible = n > 0.02; }
    this.wordsNight?.(n);
  }

  /** The sales floor when it is stocked and drawn now: the stock's group, in the store frame. Null otherwise. */
  get floor(): THREE.Object3D | null { return this.stock?.layout && this.finds && this.interior.visible && this.stock.group.visible ? this.stock.group : null; }
  /** The stock, once its layout is in (the fixtures, the cart). */
  get goods(): PardonsStock | null { return this.stock?.layout ? this.stock : null; }
  get floorY(): number { return this.Y; }

  /** Low, somebody at the doors: the real store is fetched and built, and only then does the closed box come away. */
  private async open(): Promise<void> {
    this.state = 'loading';
    await this.load(true);
    // It did not come: the box stays shut, and coming back later asks again (unless half of it is already standing).
    if (!this.stock?.layout) { if (!this.stock) setTimeout(() => { this.opening = false; }, 20000); return; }
    this.solid(false);
    for (const b of this.shutBoxes) b.y0 = b.y1 = -1e4;
    this.shutBoxes.length = 0;
    if (this.finds) this.finds.setLayout(this.stock.layout);
  }

  private async load(full = !this.low): Promise<void> {
    const buf = await assets.bytes(full ? 'models/pardons.glb' : 'models/pardons_far.glb');
    if (!buf || buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) { this.state = 'done'; return; }
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    const geo = new Map<string, THREE.BufferGeometry>();
    gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.computeBoundingSphere(); geo.set(o.name, m.geometry); } });
    const std = (extra: THREE.MeshStandardMaterialParameters = {}) => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, ...extra }); this.stdMats.push(m); return m; };
    const put = (name: string, mat: THREE.Material, into: THREE.Object3D, matrix = this.M, shadow = false) => {
      const g = geo.get(name);
      if (!g) return null;
      const mesh = new THREE.Mesh(g, mat);
      mesh.matrixAutoUpdate = false; mesh.matrix.copy(matrix); mesh.matrixWorldNeedsUpdate = true;
      mesh.receiveShadow = shadow; mesh.castShadow = false; mesh.name = name;
      into.add(mesh);
      return mesh;
    };
    if (!full) { put('pd_far', std(), this.plain, this.M, true); this.lowLot(); this.state = 'done'; return; }
    const out = await import('./pardonsOutside'), ou = out.outUniforms(NIGHT);
    const ext = out.outside('out', std(), ou, this.low);
    const eg = geo.get('pd_ext');
    if (eg) ou.uHalo.value = out.halo(eg);
    void out.blockSheet(this.low ? 256 : 512).then((t) => { ou.uBlock.value = t; });
    put('pd_ext', ext, this.root, this.M, true);
    put('pd_cmu', out.outside('block', std({ color: new THREE.Color(1.2, 1.2, 1.2) }), ou, this.low), this.root, this.M, true);
    const dock = put('pd_dock', ext, this.root, this.M, true);
    if (dock) dock.castShadow = true;
    const w = out.words(this.low ? 2 : 8); w.mesh.matrixAutoUpdate = false; w.mesh.matrix.copy(this.M); this.root.add(w.mesh); this.wordsNight = w.night;
    this.glass = out.shopGlass(ou);
    const gm = put('pd_glass', this.glass, this.root);
    if (gm) gm.renderOrder = 2;
    // Interior: unlit, its light in the vertex colours.
    put('pd_int', bakedLight(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), 'obj'), this.interior);
    const fg = geo.get('pd_floor'), ceg = geo.get('pd_ceil');
    if (fg) planarUV(fg, VCT_M, this.M);
    if (ceg) planarUV(ceg, CEIL_M, this.M);
    put('pd_floor', bakedLight(new THREE.MeshBasicMaterial({ vertexColors: true, map: vctTex(this.low ? 512 : 1024), color: 0xeeeeee, fog: false }), 'floor'), this.interior, new THREE.Matrix4().makeTranslation(0, 0.04, 0).multiply(this.M));
    put('pd_ceil', bakedLight(new THREE.MeshBasicMaterial({ vertexColors: true, map: ceilTex(), color: 0xc2c4c6, fog: false }), 'ceil'), this.interior);
    put('pd_lights', new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.88, 1.8), fog: false }), this.interior);
    this.root.add(this.interior);
    this.stock = new PardonsStock(this.game, this.M, this.Y, this.root, this.low);
    this.stock.group.matrixWorldNeedsUpdate = true;
    this.interior.add(this.stock.group);
    this.finds = new PardonsFinds(this.game);
    this.stock.group.add(this.finds.group);
    prime(this.interior);
    const stocked = this.stock.load().then(() => { if (this.stock?.layout && !this.low) this.finds?.setLayout(this.stock.layout); if (this.interior) prime(this.interior); });
    this.doors();
    // Props: the road sign, corrals, lamp standards (one geometry each, placed by matrix).
    const at = (x: number, z: number, rot: number) => new THREE.Matrix4().makeRotationY(rot).setPosition(x, this.Y, z);
    const pm = std();
    put('pd_sign', pm, this.root, at(ROAD_SIGN.x, ROAD_SIGN.z, Math.PI / 2), true);
    // All of a kind in one draw.
    const all = (name: string, mat: THREE.Material, spots: THREE.Matrix4[], shadow: boolean) => {
      const g = geo.get(name); if (!g) return;
      geo.set(name, mergeGeometries(spots.map((m) => g.clone().applyMatrix4(m)))); geo.get(name)!.computeBoundingSphere();
      put(name, mat, this.root, new THREE.Matrix4(), shadow);
    };
    all('pd_corral', pm, CORRALS.map((q) => at(q.x, q.z, q.open > 0 ? Math.PI / 2 : -Math.PI / 2)), true);
    this.lens = new THREE.MeshBasicMaterial({ color: 0x404040 });
    this.setNight(NIGHT.value);
    const lamps = LOT_LAMPS.map(([lx, lz]) => at(lx, lz, 0));
    all('pd_lamp', pm, lamps, true); all('pd_lens', this.lens, lamps, false);
    this.outside();
    this.state = 'done';
    if (this.low) await stocked;
  }

  private nightMats: THREE.MeshBasicMaterial[] = [];
  private wordsNight: ((n: number) => void) | null = null;
  private glow: THREE.Mesh | null = null;

  /**
   * Outside: the flag on its pole by the east entrance, the lot lamps' pools of light on the asphalt at night, the light
   * from under the canopy and the wall lamps on the ground, and a glow behind the storefront glass that stands in for
   * the interior when it is not drawn. (The dock and the rest of the walls' fittings are in the models.)
   */
  private outside(): void {
    const { SD } = PD, A = ANNEX;
    // The flag: an aluminium pole with a ball, and the flag rippling in the wind (vertex shader).
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, FLAG.h, 10).translate(FLAG.x, FLAG.h / 2, FLAG.z), new THREE.MeshStandardMaterial({ color: 0xc9cccf, roughness: 0.3, metalness: 0.8 }));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8).translate(FLAG.x, FLAG.h + 0.08, FLAG.z), new THREE.MeshStandardMaterial({ color: 0xc9a13a, roughness: 0.3, metalness: 0.9 }));
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.0, 16, 4).translate(0.95 + 0.06, 0, 0).translate(FLAG.x, FLAG.h - 0.62, FLAG.z), flagMaterial());
    for (const m of [pole, ball, flag]) { m.matrixAutoUpdate = false; m.matrix.copy(this.M); m.castShadow = true; m.frustumCulled = m !== flag; this.root.add(m); }
    // Night: pools of light under the lot lamps and outside the doors, and the storefront's glow.
    const pool = canvasTex(128, (c, n) => {
      const g = c.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(0.7, 'rgba(255,255,255,0.15)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, n, n);
    });
    pool.wrapS = pool.wrapT = THREE.ClampToEdgeWrapping;
    const nightMat = (hex: number) => { const m = new THREE.MeshBasicMaterial({ map: pool, color: hex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }); this.nightMats.push(m); return m; };
    const pg: THREE.BufferGeometry[] = [];
    for (const [lx, lz] of LOT_LAMPS) for (const s of [-1, 1]) pg.push(new THREE.PlaneGeometry(22, 22).rotateX(-Math.PI / 2).translate(lx + s * 1.6, this.Y + 0.06, lz));
    const pools = new THREE.Mesh(mergeGeometries(pg), nightMat(0x6c695d)); pools.renderOrder = 1; pools.name = 'pardons-lamp-pools';
    this.root.add(pools);
    const dg: THREE.BufferGeometry[] = [];
    const pad = (w: number, d: number, x: number, z: number) => dg.push(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(PD.XE - x, this.Y + 0.07, PD.ZF - z));
    for (let k = 0; k < 6; k++) pad(8, 8.5, PD.SEW * (k + 0.5) / 6, PD.SBZ + 2.2);
    for (const x of [28, 40, 52, 64, 76]) pad(5, 5, x, 1.2);
    for (const dx of A.doors) pad(7, 6, dx, -SD - A.d - 2.4);
    const spill = new THREE.Mesh(mergeGeometries(dg), nightMat(0x8a8272)); spill.renderOrder = 1;
    this.root.add(spill);
    const gtex = canvasTex(64, (c, n) => { const g = c.createLinearGradient(0, 0, 0, n); g.addColorStop(0, '#fffdf4'); g.addColorStop(0.35, '#e9e6dc'); g.addColorStop(1, '#8f8a7e'); c.fillStyle = g; c.fillRect(0, 0, n, n); });
    gtex.wrapS = gtex.wrapT = THREE.ClampToEdgeWrapping;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(PD.SEW - 0.8, 3.0).translate(PD.SEW / 2, 1.6, PD.SBZ - 0.9).rotateY(0), new THREE.MeshBasicMaterial({ map: gtex, color: 0xd8d4c8, fog: false }));
    // The plane faces +z in the store frame, out of the glass toward the lot.
    glow.matrixAutoUpdate = false; glow.matrix.copy(this.M); glow.visible = false; glow.name = 'pardons-glow';
    this.glow = glow; this.root.add(glow);
  }

  /** Four sliding glass leaves in bronze frames, sliding sideways behind the fixed glass. */
  private doors(): void {
    const frame = new THREE.MeshStandardMaterial({ color: 0x34302b, roughness: 0.4, metalness: 0.6 });
    const W = 1.5, H = 2.28, T = 0.05;
    const fr = mergeGeometries([
      new THREE.BoxGeometry(W, 0.1, T).translate(0, 0.05, 0), new THREE.BoxGeometry(W, 0.12, T).translate(0, H - 0.06, 0),
      new THREE.BoxGeometry(0.08, H, T).translate(-W / 2 + 0.04, H / 2, 0), new THREE.BoxGeometry(0.08, H, T).translate(W / 2 - 0.04, H / 2, 0),
      new THREE.BoxGeometry(W, 0.06, T * 1.2).translate(0, 1.0, 0),
    ]);
    const pane = new THREE.PlaneGeometry(W - 0.16, H - 0.22).translate(0, H / 2, 0);
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false; holder.matrix.copy(this.M);
    for (const [d0, d1] of PD.DOORS) {
      for (const [x0, dir] of [[d0 + W / 2, -1], [d1 - W / 2, 1]] as [number, number][]) {
        const leaf = new THREE.Group();
        leaf.position.set(x0, 0, PD.SBZ - 0.22);
        leaf.add(new THREE.Mesh(fr, frame));
        const p = new THREE.Mesh(pane, this.glass!); p.renderOrder = 2; leaf.add(p);
        holder.add(leaf);
        this.leaves.push({ mesh: leaf, x0, dir, open: 0 });
      }
    }
    this.root.add(holder);
  }
}
