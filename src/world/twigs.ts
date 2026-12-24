// Bare branches for the phones' stand-in trees in winter (ground.ts, dithersProps.ts).
import * as THREE from 'three';
import { hash2 } from '../core/util';

/**
 * What is left of a crown in winter: a spray of bare boughs and forks in the same unit ball a canopy mass fills (tinted
 * dark per instance). Twenty thin blades of one triangle each, which is what the leafy ball costs too, so winter is no
 * dearer than summer. Drawn from both sides; the blades are turned by turns so that no one side shows them all edge-on.
 */
export function twigGeo(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  const up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), w = new THREE.Vector3(), n = new THREE.Vector3();
  let turn = 0;
  const blade = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number): void => {
    d.set(x1 - x0, y1 - y0, z1 - z0).normalize();
    w.crossVectors(d, up).normalize().applyAxisAngle(d, (turn++ % 2 ? 1 : -1) * Math.PI / 4).multiplyScalar(r);
    n.crossVectors(w, d).normalize();
    if (n.y < 0) { n.negate(); w.negate(); }
    pos.push(x0 - w.x, y0 - w.y, z0 - w.z, x0 + w.x, y0 + w.y, z0 + w.z, x1, y1, z1);
    for (let k = 0; k < 3; k++) nor.push(n.x, n.y, n.z);
  };
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, e = 0.7 + 0.3 * hash2(i, 3), h = 0.35 + 0.65 * hash2(i, 7);
    const tx = Math.cos(a) * 0.85 * e, tz = Math.sin(a) * 0.85 * e, ty = 0.05 + 0.75 * h;
    blade(0, -0.6, 0, tx, ty, tz, 0.045);
    for (const k of i < 6 ? [-1, 1] : [1]) {
      const at = k < 0 ? 0.42 : 0.6, fy = -0.6 + (ty + 0.6) * at, b = a + k * 0.55;
      blade(tx * at, fy, tz * at, tx * at + Math.cos(b) * 0.55, fy + 0.5, tz * at + Math.sin(b) * 0.55, 0.032);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
  return g;
}
