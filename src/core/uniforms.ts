// Sending numbers to shaders without leaving garbage behind.
//
// Before each thing is drawn three compares its matrices and colours with what the shader was last given, number by number,
// and sends what changed. It does that through a few helpers shared by every kind of value, plain lists and typed arrays
// alike, and the browser wraps each number read or passed that way in an object of its own: 280 KB a frame downtown on
// high, a third of all the garbage the game made. Here each shader value of the common kinds keeps its last numbers in a
// typed array of its own and is sent from there, so nothing is wrapped. The numbers sent are the same ones: a graphics card
// takes 32-bit numbers, which is what these are. The sun's shadow matrix, which three sends again for every material,
// goes only when it has changed.

import * as THREE from 'three';

interface Uni { addr: WebGLUniformLocation; type?: number; size?: number; seq?: Uni[]; setValue: (gl: WebGL2RenderingContext, v: never, textures?: unknown) => void }
interface Prog { getUniforms(): Uni }
type Nums = ArrayLike<number>;

const round = Math.fround;

/** Copy n numbers in; true when any was different. Nothing is equal to NaN, so the first time always is. */
function take(c: Float32Array, v: Nums, n: number): boolean {
  let diff = false;
  for (let i = 0; i < n; i++) { const x = round(v[i]); if (c[i] !== x) { c[i] = x; diff = true; } }
  return diff;
}
/** The same for matrices alone, whose numbers are always a plain list: kept apart so that it stays fast. */
function takeM(c: Float32Array, v: number[], n: number, at: number): boolean {
  let diff = false;
  for (let i = 0; i < n; i++) { const x = round(v[i]); if (c[at + i] !== x) { c[at + i] = x; diff = true; } }
  return diff;
}

function vec3(u: Uni): void {
  const c = new Float32Array(3).fill(NaN), addr = u.addr;
  u.setValue = (gl, v: THREE.Vector3 & THREE.Color & Nums) => {
    let x: number, y: number, z: number;
    if (v.x !== undefined) { x = round(v.x); y = round(v.y); z = round(v.z); }
    else if (v.r !== undefined) { x = round(v.r); y = round(v.g); z = round(v.b); }
    else { if (take(c, v, 3)) gl.uniform3fv(addr, c); return; }
    if (c[0] === x && c[1] === y && c[2] === z) return;
    c[0] = x; c[1] = y; c[2] = z;
    gl.uniform3fv(addr, c);
  };
}

function vec4(u: Uni): void {
  const c = new Float32Array(4).fill(NaN), addr = u.addr;
  u.setValue = (gl, v: THREE.Vector4 & Nums) => {
    if (v.x === undefined) { if (take(c, v, 4)) gl.uniform4fv(addr, c); return; }
    const x = round(v.x), y = round(v.y), z = round(v.z), w = round(v.w);
    if (c[0] === x && c[1] === y && c[2] === z && c[3] === w) return;
    c[0] = x; c[1] = y; c[2] = z; c[3] = w;
    gl.uniform4fv(addr, c);
  };
}

function mat(u: Uni, n: 9 | 16): void {
  const c = new Float32Array(n).fill(NaN), addr = u.addr;
  u.setValue = (gl, v: THREE.Matrix4 & Nums) => {
    if (!(v.elements === undefined ? take(c, v, n) : takeM(c, v.elements, n, 0))) return;
    if (n === 16) gl.uniformMatrix4fv(addr, false, c); else gl.uniformMatrix3fv(addr, false, c);
  };
}

function mats(u: Uni): void {
  const size = u.size ?? 0, c = new Float32Array(size * 16).fill(NaN), addr = u.addr, plain = u.setValue;
  u.setValue = (gl, v: THREE.Matrix4[]) => {
    if (size === 0 || v[0]?.elements === undefined) { c.fill(NaN); plain.call(u, gl, v as never); return; }
    let diff = false;
    for (let i = 0; i < size; i++) if (takeM(c, v[i].elements, 16, i * 16)) diff = true;
    if (diff) gl.uniformMatrix4fv(addr, false, c);
  };
}

/** WebGL's own numbers for the kinds of value; lists of matrices are told by their size. */
const VEC3 = 0x8b51, VEC4 = 0x8b52, MAT3 = 0x8b5b, MAT4 = 0x8b5c;
function change(u: Uni): void {
  if (u.seq) { for (const x of u.seq) change(x); return; }
  if (u.size !== undefined) { if (u.type === MAT4) mats(u); return; }
  if (u.type === VEC3) vec3(u); else if (u.type === VEC4) vec4(u); else if (u.type === MAT3) mat(u, 9); else if (u.type === MAT4) mat(u, 16);
}

/** Every shader the renderer makes from now on. A shader's values are only known once it is first used, so that is when they are changed over. */
export function lightUniforms(r: THREE.WebGLRenderer): void {
  const all = r.info.programs as unknown as Prog[] | null;
  if (!all) return;
  all.push = (...ps: Prog[]): number => {
    for (const p of ps) {
      const get = p.getUniforms;
      p.getUniforms = () => { const u = get.call(p); change(u); p.getUniforms = get; return u; };
      all[all.length] = p;
    }
    return all.length;
  };
}
