// Per-frame work the renderer was doing over and over with nothing to show for it. Three habits of three.js, put right
// from outside; the picture is the same to the pixel (tools/smooth/same.mjs compares it).
//
//  1. MATRICES. Every object's matrix was composed and multiplied out again every frame, moved or not: about 1,500 of
//     the town's 3,100 objects, most of them houses. Now an object that has not moved, turned, grown or changed parents
//     since last time keeps what it has. (Its children are still visited: something further down may have moved.)
//  2. THE ORDER THINGS ARE DRAWN IN. One material on single meshes and on instanced ones needs a program for each, and
//     every time the draws swap from one to the other three works out the program's whole key again (some twenty
//     thousandths of a millisecond and a kilobyte of garbage a time). Sorted by distance alone they swapped over and over;
//     now the two kinds go one after the other within a material.
//  3. THE SHADOW'S ONE MATERIAL. Every caster shares one depth material, so its program was looked up again at most casters:
//     43 times a frame downtown. Now there is one for each kind of mesh, handed out by the warm-up's scan (warmup.ts).

import * as THREE from 'three';

interface Kept extends THREE.Object3D { /** Where it was: position, quaternion, scale. */ pcAt?: Float64Array; pcIn?: THREE.Object3D | null }

/** `?skipm=0`, `?kinds=0`, `?depthkinds=0`: the old way, for measuring. */
const on = (k: string): boolean => { try { return new URLSearchParams(location.search).get(k) !== '0'; } catch { return true; } };

function unmoved(o: Kept): boolean {
  const p = o.position, q = o.quaternion as unknown as { _x: number; _y: number; _z: number; _w: number }, s = o.scale, at = o.pcAt;
  if (at === undefined || at.length !== 10) {
    o.pcAt = Float64Array.of(p.x, p.y, p.z, q._x, q._y, q._z, q._w, s.x, s.y, s.z);
    o.pcIn = o.parent;
    return false;
  }
  if (at[0] === p.x && at[1] === p.y && at[2] === p.z && at[3] === q._x && at[4] === q._y && at[5] === q._z && at[6] === q._w
    && at[7] === s.x && at[8] === s.y && at[9] === s.z && o.pcIn === o.parent) return true;
  at[0] = p.x; at[1] = p.y; at[2] = p.z; at[3] = q._x; at[4] = q._y; at[5] = q._z; at[6] = q._w; at[7] = s.x; at[8] = s.y; at[9] = s.z;
  o.pcIn = o.parent;
  return false;
}

/**
 * The same for an object that is placed by writing its matrix. three asks for a flag to be set after that, and much of the
 * town never set it: it did not show, because an ancestor always counted as moved and carried everything along.
 */
function unwritten(o: Kept): boolean {
  const e = o.matrix.elements;
  let at = o.pcAt, same = at !== undefined && at.length === 16 && o.pcIn === o.parent;
  if (at === undefined || at.length !== 16) at = o.pcAt = new Float64Array(16);
  for (let i = 0; same && i < 16; i++) if (at[i] !== e[i]) same = false;
  if (same) return true;
  at.set(e);
  o.pcIn = o.parent;
  return false;
}

/** 1. The same as three's own updateMatrixWorld but for the first test. */
function patchMatrices(): void {
  const P = THREE.Object3D.prototype;
  P.updateMatrixWorld = function (this: Kept, force?: boolean): void {
    if (this.matrixAutoUpdate) { if (!unmoved(this)) this.updateMatrix(); } else if (!unwritten(this)) this.matrixWorldNeedsUpdate = true;
    if (this.matrixWorldNeedsUpdate || force) {
      if (this.matrixWorldAutoUpdate === true) {
        if (this.parent === null) this.matrixWorld.copy(this.matrix);
        else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      }
      this.matrixWorldNeedsUpdate = false;
      force = true;
    }
    const c = this.children;
    for (let i = 0, l = c.length; i < l; i++) c[i].updateMatrixWorld(force);
  };
  // Asked for one object's place out of turn (a hit test, a door's position), three works out that object alone. Its children
  // used to catch up by being worked out every frame regardless; now they have to be told.
  const world = P.updateWorldMatrix;
  P.updateWorldMatrix = function (this: Kept, up: boolean, down: boolean): void {
    world.call(this, up, down);
    this.matrixWorldNeedsUpdate = true;
  };
}

/** Which program a mesh asks of a material it shares: plain, instanced, instanced with a colour each. */
const kindOf = (o: THREE.Object3D): number => {
  const m = o as THREE.InstancedMesh;
  return m.isInstancedMesh ? (m.instanceColor ? 2 : 1) : 0;
};

interface Item { id: number; object: THREE.Object3D; material: THREE.Material; z: number; renderOrder: number; groupOrder: number }
/** 2. three's own order for solid things, with the kind of mesh between the material and the distance. */
function solidOrder(a: Item, b: Item): number {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  if (a.material.id !== b.material.id) return a.material.id - b.material.id;
  const k = kindOf(a.object) - kindOf(b.object);
  return k !== 0 ? k : a.z !== b.z ? a.z - b.z : a.id - b.id;
}

const depth = on('depthkinds') ? [1, 2].map(() => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })) : null;
/** 3. An instanced caster with an ordinary solid material gets its kind's own depth material. Safe to call again. */
export function shadowKind(o: THREE.Object3D): void {
  const m = o as THREE.InstancedMesh;
  if (!depth || !m.isInstancedMesh || !m.castShadow) return;
  const mat = m.material as THREE.MeshStandardMaterial, cur = m.customDepthMaterial;
  if (cur !== undefined && cur !== depth[0] && cur !== depth[1]) return;
  // Cut-outs (leaves) and bent surfaces: three makes each of those a depth material of its own already.
  const plain = !Array.isArray(mat) && !(mat.map && mat.alphaTest > 0) && !(mat.alphaMap && mat.alphaTest > 0) && !mat.displacementMap && !m.morphTexture;
  m.customDepthMaterial = plain ? depth[m.instanceColor ? 1 : 0] : undefined;
}

export function smoothRenderer(r: THREE.WebGLRenderer): void {
  if (on('skipm')) patchMatrices();
  if (on('kinds')) r.setOpaqueSort(solidOrder as unknown as Parameters<THREE.WebGLRenderer['setOpaqueSort']>[0]);
  // Asking whether a program compiled makes the page wait for the graphics process, several times a program. A shipped
  // build's shaders are known to compile; the dev server and `?glcheck` still ask.
  r.debug.checkShaderErrors = import.meta.env.DEV || new URLSearchParams(location.search).has('glcheck');
}
