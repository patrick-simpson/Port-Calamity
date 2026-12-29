// One material, several shaders: remember what three worked out for each, so it stops working it out again at every draw.
//
// three keeps one "current" shader for a material. When the next thing drawn with it needs another one (an instanced mesh
// after a plain one, the back of a pane of glass before its front), it works the choice out again from nothing: some 120
// settings gathered, written into one long line of text and looked up, and the list of its uniforms made anew. Seventy
// times a frame downtown on high, nearly all of it the one material every shadow is drawn with. The picture was always
// right; it was a millisecond and 150 KB of garbage a frame.
//
// So three's notes about a material are put aside when it is next met in another form, and laid back when that form comes
// round again. three still checks them as it always does: if anything else has changed, it looks the shader up as before.
// (A stand-in object for each form was tried first and was slower: every setting read through it cost more.)

import * as THREE from 'three';

/** Everything three notes about the shader a material was last drawn with (WebGLRenderer's getProgram and updateCommonMaterialProperties). */
const NOTES = ['uniforms', 'currentProgram', 'uniformsList', 'environment', 'fog', 'envMap', 'envMapRotation', 'needsLights', 'lightsStateVersion', 'outputColorSpace',
  'batching', 'batchingColor', 'instancing', 'instancingColor', 'instancingMorph', 'skinning', 'morphTargets', 'morphNormals', 'morphColors', 'morphTargetsCount',
  'numClippingPlanes', 'numIntersection', 'vertexAlphas', 'vertexTangents', 'toneMapping'] as const;
type Notes = Record<string, unknown>;
interface Aside { v: unknown[]; age: number }

interface Rec {
  /** The form it was last met in, the side it was drawn from, and the version it had then. */
  form: number; side: THREE.Side; version: number;
  /** Goes up when the game changes the material: notes put aside before that are no use. */
  age: number;
  /** three's list of the material's shaders, a new one when the material has been thrown away and used again. */
  programs: unknown;
  /** By form: the notes put aside, once there has been more than one form. */
  by: Map<number, Aside> | null;
}

const recs = new WeakMap<THREE.Material, Rec>();
const shadows = new Map<number, THREE.MeshDepthMaterial>();

/** What of an object three looks at when it asks whether a material's shader still fits (setProgram), as one number. */
function form(o: THREE.Object3D, m: THREE.Material): number {
  const x = o as THREE.InstancedMesh & { isSkinnedMesh?: boolean; isBatchedMesh?: boolean };
  const g = x.geometry as THREE.BufferGeometry | undefined, a = g?.attributes, mo = g?.morphAttributes;
  const morphs = mo ? (mo.position ?? mo.normal ?? mo.color)?.length ?? 0 : 0;
  return (x.isInstancedMesh ? 1 : 0) | (x.isInstancedMesh && x.instanceColor !== null ? 2 : 0) | (x.isInstancedMesh && x.morphTexture ? 4 : 0) | (x.isSkinnedMesh ? 8 : 0)
    | (x.isBatchedMesh ? 16 : 0) | (a?.color && a.color.itemSize === 4 && m.vertexColors ? 32 : 0) | (a?.tangent ? 64 : 0) | (mo?.position ? 128 : 0) | (mo?.normal ? 256 : 0) | (mo?.color ? 512 : 0) | (m.side << 10) | (morphs << 12);
}

/** Drawn in two passes by three (back faces, then front), which turns `side` and raises the version for each. */
const twoPass = (m: THREE.Material): boolean => m.transparent && !m.forceSinglePass;

/** Before three draws `o` with `m`: lay out the notes for this form. Returns the material to draw with (shadows have their own). */
export function forDraw(r: THREE.WebGLRenderer, m: THREE.Material, o: THREE.Object3D): THREE.Material {
  if ((m as THREE.ShaderMaterial).isShaderMaterial) return m;
  if ((m as THREE.MeshDepthMaterial).isMeshDepthMaterial) return shadow(m as THREE.MeshDepthMaterial, o);
  const f = form(o, m), e = recs.get(m);
  if (!e) { recs.set(m, { form: f, side: m.side, version: m.version, age: 0, programs: null, by: null }); return m; }
  // Changed by the game since it was last drawn (needsUpdate), over and above the step three takes for each pass.
  const age = e.age;
  if (m.version !== e.version + (twoPass(m) && m.side !== e.side ? 1 : 0)) e.age++;
  if (f !== e.form) {
    const n = r.properties.get(m) as Notes;
    if (n.programs !== e.programs) { e.programs = n.programs; e.by = null; }
    const by = e.by ??= new Map<number, Aside>();
    let a = by.get(e.form);
    if (!a) by.set(e.form, a = { v: [], age: 0 });
    for (let i = 0; i < NOTES.length; i++) a.v[i] = n[NOTES[i]];
    a.age = n.__version === e.version ? age : -1;
    const b = by.get(f);
    if (b && b.age === e.age) { for (let i = 0; i < NOTES.length; i++) n[NOTES[i]] = b.v[i]; n.__version = m.version; }
    e.form = f;
  }
  e.version = m.version; e.side = m.side;
  return m;
}

/**
 * Shadows: three draws them all with one material whose side it turns, and whose picture it swaps, for each thing. Without
 * a cut-out (those have a copy of their own already) the picture has no say in a shadow, so it is left out: one plain
 * shader for each form.
 */
function shadow(m: THREE.MeshDepthMaterial, o: THREE.Object3D): THREE.Material {
  if (m.alphaTest > 0 || m.displacementMap || m.wireframe || (o as THREE.Mesh).customDepthMaterial !== undefined || m.clippingPlanes?.length || m.depthPacking !== THREE.RGBADepthPacking) return m;
  const f = form(o, m);
  let p = shadows.get(f);
  if (!p) { p = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: m.side }); shadows.set(f, p); }
  return p;
}

// The same for shapes. three notes, for each shape and shader, which buffers it was last drawn with, and sets up all of them
// again when one is different. Two sets of instances of one shape (the same wheel under two kinds of car, a lamp post in two
// quarters of town) differ in one, where each instance stands, and so does a set that takes turns between two copies of it
// (the cars), so they undid each other's notes at every draw: 160 times a frame downtown on high, 1,300 calls to the graphics
// card's driver. Each list of places after a shape's first gets a stand-in for the shape, which reads everything from it and
// has a number of its own.

interface Stand { by: THREE.BufferGeometry; owner: number; vaos: WebGLVertexArrayObject[] }
interface Shape { first: THREE.BufferAttribute; by: WeakMap<THREE.BufferAttribute, Stand>; all: Set<Stand>; card: number }
let shapes = new WeakMap<THREE.BufferGeometry, Shape>();
const watched = new WeakSet<THREE.Object3D>();
let making: WebGLVertexArrayObject[] | null = null;
let gl: WebGL2RenderingContext | null = null;
/** Goes up when the browser takes the graphics card away and gives it back: what was made before that is gone already. */
let card = 0;

/** Note the vertex arrays three makes for stand-ins, to take them away with the shape or the set of instances. */
export function watchShapes(ctx: WebGL2RenderingContext): void {
  const make = ctx.createVertexArray;
  gl = ctx;
  ctx.createVertexArray = (): WebGLVertexArrayObject => { const v = make.call(ctx) as WebGLVertexArrayObject; if (making) making.push(v); return v; };
}

/** The graphics card was taken away and given back: begin again. */
export function forgetShapes(): void { card++; shapes = new WeakMap(); making = null; }

/** Take the stand-ins of a shape away: all of them, or one set of instances' own. */
function clear(r: Shape, owner = -1): void {
  for (const s of r.all) if (owner < 0 || s.owner === owner) { if (r.card === card) for (const v of s.vaos) gl?.deleteVertexArray(v); r.all.delete(s); }
}

// (Apart from shapeFor(), which is asked at every draw: a function that makes functions leaves something behind each time.)
function firstMet(g: THREE.BufferGeometry, first: THREE.BufferAttribute): void {
  const r: Shape = { first, by: new WeakMap(), all: new Set(), card };
  shapes.set(g, r);
  g.addEventListener('dispose', () => clear(r));
}
function stand(r: Shape, g: THREE.BufferGeometry, mesh: THREE.InstancedMesh): Stand {
  const by = Object.create(g) as THREE.BufferGeometry, s: Stand = { by, owner: mesh.id, vaos: [] };
  Object.defineProperty(by, 'id', { value: new THREE.BufferGeometry().id });
  r.by.set(mesh.instanceMatrix, s);
  r.all.add(s);
  if (!watched.has(mesh)) { watched.add(mesh); mesh.addEventListener('dispose', () => { const q = shapes.get(mesh.geometry); if (q) clear(q, mesh.id); }); }
  return s;
}

/** The shape to hand to three in place of `g` for this object. */
export function shapeFor(g: THREE.BufferGeometry, o: THREE.Object3D): THREE.BufferGeometry {
  making = null;
  if (!(o as THREE.InstancedMesh).isInstancedMesh || !gl) return g;
  const at = (o as THREE.InstancedMesh).instanceMatrix, r = shapes.get(g);
  if (!r) { firstMet(g, at); return g; }
  if (r.first === at) return g;
  let s = r.by.get(at);
  if (!s || !r.all.has(s)) {
    if (g.morphAttributes.position || g.morphAttributes.normal || g.morphAttributes.color) return g;
    s = stand(r, g, o as THREE.InstancedMesh);
  }
  making = s.vaos;
  return s.by;
}
