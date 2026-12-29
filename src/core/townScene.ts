// The scene, which places only what can be seen. Three places every object below the scene again for every picture: the
// rooms nobody is in, the far copies of near houses, the cars' spare parts. Here a branch that is switched off is left
// out, two thirds of them all. It is placed in the first picture after it is switched on, like anything else.

import * as THREE from 'three';

const plain = THREE.Object3D.prototype.updateMatrixWorld;

function place(parent: THREE.Object3D, all: boolean): void {
  const list = parent.children;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (!o.visible && !all) continue;
    // (Something with its own way of doing it, a skinned mesh or a camera, does it its own way.)
    if (o.updateMatrixWorld !== plain) { o.updateMatrixWorld(true); continue; }
    if (o.matrixAutoUpdate) o.updateMatrix();
    if (o.matrixWorldAutoUpdate) o.matrixWorld.multiplyMatrices(parent.matrixWorld, o.matrix);
    o.matrixWorldNeedsUpdate = false;
    // (Three picks which copy of an LOD to show in the middle of drawing, after this: all of its copies have to be in place.)
    place(o, (o as THREE.LOD).isLOD === true);
  }
}

export class TownScene extends THREE.Scene {
  override updateMatrixWorld(): void {
    if (this.matrixAutoUpdate) this.updateMatrix();
    this.matrixWorld.copy(this.matrix);
    this.matrixWorldNeedsUpdate = false;
    place(this, false);
  }
}
