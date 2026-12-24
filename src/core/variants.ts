// One material, several shaders: a stand-in for each, so three stops looking the shader up again at every draw.
//
// three keeps one "current" shader for a material. When the next thing drawn with it needs another one (an instanced mesh
// after a plain one, the back of a pane of glass before its front), it works the choice out again from nothing: some 120
// settings gathered, written into one long line of text and looked up, and the list of its uniforms made anew. Seventy
// times a frame downtown on high, nearly all of it the one material every shadow is drawn with. The picture was always
// right; it was a millisecond and 150 KB of garbage a frame.
//
// So a material that is met in a second form gets a stand-in for each form: an object that reads everything from the
// material it stands for (its colour, its pictures, a change made to it later) and keeps only what differs, which side is
// drawn and three's own notes about its shader. The shaders are the same ones, shared, not made twice.

import * as THREE from 'three';

interface Rec {
  /** The form it was last met in, the side it was drawn from, and the version it had then. */
  form: number; side: THREE.Side; version: number;
  /** By form: the stand-ins, once there has been more than one form. */
  by: Map<number, THREE.Material> | null;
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

function standIn(m: THREE.Material): THREE.Material {
  const p = Object.create(m) as THREE.Material;
  Object.defineProperty(p, 'id', { value: new THREE.Material().id });
  Object.defineProperty(p, 'version', { value: 0, writable: true });
  Object.defineProperty(p, 'side', { value: m.side, writable: true });
  Object.defineProperty(p, '_listeners', { value: {}, writable: true });
  return p;
}

/** The material to hand to three in place of `m` for this object. */
export function forDraw(m: THREE.Material, o: THREE.Object3D): THREE.Material {
  if ((m as THREE.ShaderMaterial).isShaderMaterial) return m;
  if ((m as THREE.MeshDepthMaterial).isMeshDepthMaterial) return shadow(m as THREE.MeshDepthMaterial, o);
  const f = form(o, m);
  let r = recs.get(m);
  if (!r) { recs.set(m, { form: f, side: m.side, version: m.version, by: null }); return m; }
  // Changed by the game since it was last drawn (needsUpdate), over and above the step three takes for each pass.
  const changed = m.version !== r.version + (twoPass(m) && m.side !== r.side ? 1 : 0);
  r.version = m.version; r.side = m.side;
  if (!r.by) {
    if (f === r.form) return m;
    r.by = new Map();
    const by = r.by;
    m.addEventListener('dispose', () => { for (const p of by.values()) p.dispose(); by.clear(); });
  }
  if (changed) for (const p of r.by.values()) p.version++;
  let p = r.by.get(f);
  if (!p) { p = standIn(m); r.by.set(f, p); }
  return p;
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
