// The cars standing in a parking lot's rows, from forty metres off: one small body drawn in code for every one of them, in one
// draw call. A lot holds dozens at once, and at the street's own distances (Vehicles.sync) they came to more triangles than
// the block in front of them. Closer in each is its own model, as everywhere: this is only what stands behind those.
//
// One geometry of about 260 triangles with three shapes on it (a sedan, a tall one, a pickup): each instance says which, and
// is stretched to its kind's length, width and height. Paint is the instance's colour; glass, tyres and lamps keep theirs.

import * as THREE from 'three';
import { SPECS, type VehicleKind } from './vehicleSpecs';

/** Closer than IN a row's car is its own far model, and the street's within NEAR; the gap is so that one at the line stays put. */
export const ROW = { near2: 17 * 17, nearOut2: 20 * 20, in2: 36 * 36, out2: 40 * 40 };

/** One cross-section: along the car (-0.5 the tail), shoulder and top heights (of the car's height), half widths there. */
type Sec = [z: number, ys: number, yt: number, ws: number, wt: number];
const SHAPES: readonly (readonly Sec[])[] = [
  [[-0.5, 0.46, 0.5, 0.42, 0.4], [-0.47, 0.62, 0.66, 0.48, 0.42], [-0.35, 0.65, 0.7, 0.5, 0.42], [-0.2, 0.65, 0.98, 0.5, 0.34], [0.04, 0.64, 1, 0.5, 0.35], [0.21, 0.62, 0.68, 0.5, 0.42], [0.4, 0.55, 0.6, 0.49, 0.42], [0.47, 0.48, 0.52, 0.46, 0.4], [0.5, 0.38, 0.42, 0.4, 0.38]],
  [[-0.5, 0.5, 0.54, 0.44, 0.42], [-0.485, 0.61, 0.65, 0.48, 0.43], [-0.46, 0.62, 0.68, 0.5, 0.42], [-0.4, 0.62, 0.97, 0.5, 0.37], [0.07, 0.61, 1, 0.5, 0.37], [0.23, 0.6, 0.66, 0.5, 0.43], [0.42, 0.55, 0.59, 0.49, 0.42], [0.475, 0.48, 0.52, 0.46, 0.4], [0.5, 0.38, 0.42, 0.42, 0.38]],
  [[-0.5, 0.5, 0.52, 0.46, 0.45], [-0.49, 0.57, 0.575, 0.48, 0.44], [-0.115, 0.58, 0.585, 0.49, 0.44], [-0.1, 0.58, 0.97, 0.49, 0.37], [0.08, 0.58, 1, 0.49, 0.38], [0.19, 0.57, 0.65, 0.5, 0.43], [0.43, 0.56, 0.62, 0.49, 0.43], [0.485, 0.5, 0.54, 0.47, 0.42], [0.5, 0.36, 0.4, 0.44, 0.4]],
];
const PAINT = 0, GLASS = 1, DARK = 2, HEAD = 3, TAIL = 4, RIM = 5;

type P = [number, number, number];
function shape(k: number): { pos: number[]; nor: number[]; cls: number[] } {
  const S = SHAPES[k], pos: number[] = [], nor: number[] = [], cls: number[] = [];
  const ring = (s: Sec): P[] => {
    const [z, ys, yt, ws, wt] = s, half: P[] = [[ws * 0.9, 0.15, z], [ws, 0.36, z], [ws * 0.985, ys, z], [wt, yt, z], [0, yt + 0.012, z]];
    return [...half, ...half.slice(0, 4).reverse().map(([x, y, q]): P => [-x, y, q])];
  };
  const R = S.map(ring), N = R[0].length;
  // Smooth normals along the body, from the neighbours; the glass and the shoulder keep a crease by leaning to the face's own.
  const nAt = (i: number, j: number): THREE.Vector3 => {
    const a = R[Math.max(0, i - 1)][j], b = R[Math.min(R.length - 1, i + 1)][j], c = R[i][Math.max(0, j - 1)], d = R[i][Math.min(N - 1, j + 1)];
    return new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(d[0] - c[0], d[1] - c[1], d[2] - c[2])).normalize();
  };
  const tri = (a: P, b: P, c: P, out: P, k0: number, na?: THREE.Vector3, nb?: THREE.Vector3, nc?: THREE.Vector3): void => {
    const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), v = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]), n = u.cross(v).normalize(), o = new THREE.Vector3(...out);
    if (n.dot(o) < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; n.negate(); }
    for (const [p, q] of [[a, na], [b, nb], [c, nc]] as const) {
      pos.push(...p); cls.push(k0);
      const m = q ? q.clone().multiplyScalar(q.dot(n) < 0 ? -1 : 1).lerp(n, 0.45).normalize() : n;
      nor.push(m.x, m.y, m.z);
    }
  };
  for (let i = 0; i + 1 < R.length; i++) for (let j = 0; j + 1 < N; j++) {
    const m = Math.min(j, N - 2 - j), cabin = i === 3 || i === 4 || (i === 2 && k === 1);
    // m 0 the sill, 1 the doors, 2 the side windows, 3 the roof, the lids and the screens.
    let c = PAINT;
    if (m === 2 && cabin) c = GLASS;
    if (m === 3 && (i === 2 || i === 4)) c = GLASS;
    if (k === 2 && m === 3 && i === 1) c = DARK;
    const a = R[i][j], b = R[i + 1][j], d = R[i + 1][j + 1], e = R[i][j + 1], mid: P = [(a[0] + d[0]) / 2, m === 3 ? 1 : m === 0 ? -0.05 : 0.15, 0];
    tri(a, b, d, mid, c, nAt(i, j), nAt(i + 1, j), nAt(i + 1, j + 1)); tri(a, d, e, mid, c, nAt(i, j), nAt(i + 1, j + 1), nAt(i, j + 1));
  }
  for (const [i, d] of [[0, -1], [R.length - 1, 1]] as const) for (let j = 1; j + 1 < N; j++) tri(R[i][0], R[i][j], R[i][j + 1], [0, 0, d], j > 3 && j < 5 ? DARK : PAINT);
  // Lamps, a finger off the corners.
  for (const [i, d, c] of [[0, -1, TAIL], [R.length - 1, 1, HEAD]] as const) for (const sg of [-1, 1]) {
    const s = S[i], t = S[i + (d > 0 ? -1 : 1)], y1 = s[1] + (d > 0 ? 0.06 : 0.04), y0 = s[1] - (d > 0 ? 0.05 : 0.09), z0 = s[0] + d * 0.003, z1 = t[0] + d * 0.006;
    const q: P[] = [[sg * s[3] * 0.55, y0, z0], [sg * (s[3] + 0.004), y0, z0], [sg * (s[3] + 0.01), y1, (z0 + z1) / 2], [sg * s[3] * 0.55, y1, (z0 + z1) / 2]];
    tri(q[0], q[1], q[2], [0, 0.2, d], c); tri(q[0], q[2], q[3], [0, 0.2, d], c);
  }
  // Wheels: the dark of the arch, the tyre, the rim, and the tread under the sill.
  const r = [0.226, 0.215, 0.208][k], rz = [0.071, 0.077, 0.069][k], disc = (sg: number, x: number, z: number, f: number, n: number, c: number): void => {
    for (let q = 1; q + 1 < n; q++) { const at = (g: number): P => { const a = (g / n) * Math.PI * 2 + 0.2; return [sg * x, r + Math.sin(a) * r * f, z + Math.cos(a) * rz * f]; }; tri(at(0), at(q), at(q + 1), [sg, 0, 0], c); }
  };
  for (const sg of [-1, 1]) for (const z of [-0.285, 0.305]) {
    disc(sg, 0.502, z, 1.17, 9, DARK); disc(sg, 0.506, z, 1, 9, DARK); disc(sg, 0.509, z, 0.62, 7, RIM);
    for (const g of [-1, 1]) { const a: P = [sg * 0.5, 0, z + g * rz * 0.35], b: P = [sg * 0.38, 0, z + g * rz * 0.35], c: P = [sg * 0.38, 0.17, z + g * rz * 0.95], d: P = [sg * 0.5, 0.17, z + g * rz * 0.95]; tri(a, b, c, [0, 0, g], DARK); tri(a, c, d, [0, 0, g], DARK); }
  }
  return { pos, nor, cls };
}

function geometry(): THREE.BufferGeometry {
  const [a, b, c] = [shape(0), shape(1), shape(2)], g = new THREE.BufferGeometry(), n = a.cls.length, cls = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { cls[i * 3] = a.cls[i]; cls[i * 3 + 1] = b.cls[i]; cls[i * 3 + 2] = c.cls[i]; }
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nor, 3));
  g.setAttribute('aPos1', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('aNor1', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('aPos2', new THREE.Float32BufferAttribute(c.pos, 3)); g.setAttribute('aNor2', new THREE.Float32BufferAttribute(c.nor, 3));
  g.setAttribute('aCls', new THREE.BufferAttribute(cls, 3));
  return g;
}

const DECL = 'attribute vec3 aPos1;\nattribute vec3 aPos2;\nattribute float aShape;\n';
const POS = 'vec3 transformed = aShape < 0.5 ? position : aShape < 1.5 ? aPos1 : aPos2;';

const TALL: Partial<Record<VehicleKind, 0 | 1 | 2>> = { pickup: 2, f150: 2, van: 1, outback: 1, rav4: 1, cmax: 1, hatch: 1 };
/** Which of the three bodies stands for a kind. */
export function rowShape(kind: VehicleKind): 0 | 1 | 2 { return TALL[kind] ?? (SPECS[kind].height > 1.55 ? 1 : 0); }

const CAP = 96, _m = new THREE.Matrix4(), _s = new THREE.Vector3();

export class RowCars {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  /** How many of them, first in the list, are near enough to throw a shadow into view. */
  private near = 0;
  private readonly shapes = new Float32Array(CAP);
  private readonly aShape: THREE.InstancedBufferAttribute;
  /** Who stands in each place of the list, so nothing is worked out or sent again for cars that stand still. */
  private readonly who = new Int32Array(CAP).fill(-1);
  private dirty = false;

  constructor(shadows: boolean, plain: boolean) {
    const g = geometry();
    this.aShape = new THREE.InstancedBufferAttribute(this.shapes, 1);
    g.setAttribute('aShape', this.aShape);
    const mat = plain ? new THREE.MeshLambertMaterial() : new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.05 });
    mat.name = 'row-cars';
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = DECL + 'attribute vec3 aNor1;\nattribute vec3 aNor2;\nattribute vec3 aCls;\n' + sh.vertexShader
        .replace('#include <color_vertex>', `#include <color_vertex>
          { float k = aShape < 0.5 ? aCls.x : aShape < 1.5 ? aCls.y : aCls.z;
            if ( k > 0.5 ) vColor.rgb = k < 1.5 ? vec3( 0.022, 0.028, 0.034 ) : k < 2.5 ? vec3( 0.012 ) : k < 3.5 ? vec3( 0.62, 0.64, 0.64 ) : k < 4.5 ? vec3( 0.3, 0.012, 0.01 ) : vec3( 0.3, 0.31, 0.32 ); }`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = aShape < 0.5 ? normal : aShape < 1.5 ? aNor1 : aNor2;')
        .replace('#include <begin_vertex>', POS);
    };
    mat.customProgramCacheKey = () => 'row-cars';
    const m = (this.mesh = new THREE.InstancedMesh(g, mat, CAP));
    m.name = 'row-cars';
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (sh) => { sh.vertexShader = DECL + sh.vertexShader.replace('#include <begin_vertex>', POS); };
    depth.customProgramCacheKey = () => 'row-cars-depth';
    m.customDepthMaterial = depth;
    m.castShadow = shadows; m.receiveShadow = shadows; m.frustumCulled = false; m.visible = false; m.count = 0;
    m.onBeforeShadow = () => { m.count = this.near; };
    m.onAfterShadow = () => { m.count = this.n; };
  }

  begin(): void { this.n = this.near = 0; }
  /** Those added so far may throw a shadow into view; the ones after them do not (Vehicles.sync puts the near ones first). */
  mark(): void { this.near = this.n; }

  /** One car, by its body's matrix (its foot at the road, as Vehicles.pose leaves it) and paint, linear. False when full. */
  add(id: number, kind: VehicleKind, mat: Float32Array, r: number, g: number, b: number): boolean {
    if (this.n >= CAP) return false;
    const i = this.n++, sp = SPECS[kind], a = this.mesh.instanceMatrix.array, c = this.mesh.instanceColor!.array, o = i * 16, F = Math.fround;
    if (this.who[i] === id && a[o + 12] === mat[12] && a[o + 13] === mat[13] && a[o + 14] === mat[14] && Math.abs(a[o] - mat[0] * sp.width) < 1e-5 && c[i * 3] === F(r) && c[i * 3 + 1] === F(g) && c[i * 3 + 2] === F(b)) return true;
    this.who[i] = id; this.dirty = true;
    _m.fromArray(mat).scale(_s.set(sp.width, sp.height, sp.length));
    _m.toArray(a, o);
    c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b;
    this.shapes[i] = rowShape(kind);
    return true;
  }

  end(env: THREE.Texture | null, envK: number): void {
    const m = this.mesh, mt = m.material as THREE.MeshStandardMaterial;
    m.count = this.n; m.visible = this.n > 0;
    if (mt.isMeshStandardMaterial && (mt.envMap !== env || mt.envMapIntensity !== envK)) { if (!mt.envMap !== !env) mt.needsUpdate = true; mt.envMap = env; mt.envMapIntensity = envK; }
    if (!this.dirty) return;
    this.dirty = false;
    m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; this.aShape.needsUpdate = true;
  }
}
