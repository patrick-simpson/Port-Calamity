// The dents of the cars on screen, as one small table on the video card: a row of sixteen texels a car, read in the
// vertex shader (carDamage.ts). A car's row number rides on its dust number (aDirt = dust + 2 * finish + 8 * row); row 0
// is a clean car, which reads nothing here. Two copies of the table take turns, as core/flip.ts does with the buffers:
// writing into one the card drew from a moment ago would make the frame wait for it.

import * as THREE from 'three';
import { ROW_N, ROW_TEXELS } from './dents';

/** What holds a row. */
export interface RowOwner { dentRow: number }

export class DentTable {
  private readonly data: Float32Array<ArrayBuffer>;
  private readonly tex: THREE.DataTexture[] = [];
  private on = 0;
  private dirty = false;
  private readonly owner: (RowOwner | null)[];
  private readonly seen: Int32Array;
  private readonly dist: Float32Array;
  /** The table as the materials read it. */
  readonly uniform: { value: THREE.Texture };
  /** Times the table was sent to the card, for the tests. */
  sent = 0;

  constructor(readonly rows: number, renderer: THREE.WebGLRenderer | null) {
    this.data = new Float32Array(rows * ROW_N);
    this.owner = new Array<RowOwner | null>(rows).fill(null);
    this.seen = new Int32Array(rows).fill(-9);
    this.dist = new Float32Array(rows);
    for (let i = 0; i < 2; i++) {
      const t = new THREE.DataTexture(this.data, ROW_TEXELS, rows, THREE.RGBAFormat, THREE.FloatType);
      t.name = 'car dents'; t.needsUpdate = true;
      this.tex.push(t);
      // Both are made now, not in the frame of the first crash.
      renderer?.initTexture(t);
    }
    this.uniform = { value: this.tex[0] };
  }

  /**
   * The row (1 and up) for a hurt car drawn in this frame at squared distance d2. When all are taken, one whose car is no
   * longer drawn, else that of a car farther off; 0 if there is none: that car is drawn without its dents, never with another's.
   */
  row(c: RowOwner, frame: number, d2: number): number {
    let r = c.dentRow - 1;
    if (r < 0 || this.owner[r] !== c) {
      r = -1;
      let old = frame - 1, far = d2;
      for (let i = 0; i < this.rows; i++) {
        if (this.owner[i] === null) { r = i; break; }
        const s = this.seen[i];
        if (s < old) { old = s; r = i; } else if (old === frame - 1 && s !== frame && this.dist[i] > far) { far = this.dist[i]; r = i; }
      }
      if (r < 0) { c.dentRow = 0; return 0; }
      this.owner[r] = c; c.dentRow = r + 1;
    }
    this.seen[r] = frame; this.dist[r] = d2;
    return r + 1;
  }

  write(row: number, v: Float32Array): void {
    const a = this.data, o = (row - 1) * ROW_N;
    for (let j = 0; j < ROW_N; j++) if (a[o + j] !== v[j]) { a[o + j] = v[j]; this.dirty = true; }
  }

  /** Once a frame, after the last write: a changed table goes to the copy not drawn last. */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false; this.sent++;
    this.on ^= 1;
    const t = this.tex[this.on];
    t.needsUpdate = true;
    this.uniform.value = t;
  }
}
