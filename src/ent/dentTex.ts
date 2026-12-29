// The dents of the cars on screen, as one small table on the video card: a row of sixteen texels a car, read in the
// vertex shader (carDamage.ts). A car's row number rides on its dust number (aDirt = dust + 2 * finish + 8 * row); row 0
// is a clean car, which reads nothing here. Two copies of the table take turns, as core/flip.ts does with the buffers:
// writing into one the card drew from a moment ago would make the frame wait for it.

import * as THREE from 'three';
import { ROW_N, ROW_TEXELS, type CarShape } from './dents';
import type { CarDamage } from './carDamage';

/** Numbers a car's row follows from, apart from the car and the model themselves: see same(). */
const KEY = 12;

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
  private readonly key: Float64Array;
  private readonly of: (CarDamage | null)[];
  private readonly drawn: (CarShape | null)[];
  /** The table as the materials read it. */
  readonly uniform: { value: THREE.Texture };
  /** Times the table was sent to the card, for the tests. */
  sent = 0;

  constructor(readonly rows: number, renderer: THREE.WebGLRenderer | null) {
    this.data = new Float32Array(rows * ROW_N);
    this.owner = new Array<RowOwner | null>(rows).fill(null);
    this.seen = new Int32Array(rows).fill(-9);
    this.dist = new Float32Array(rows);
    this.key = new Float64Array(rows * KEY).fill(-1);
    this.of = new Array<CarDamage | null>(rows).fill(null);
    this.drawn = new Array<CarShape | null>(rows).fill(null);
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
      this.drawn[r] = null;
    }
    this.seen[r] = frame; this.dist[r] = d2;
    return r + 1;
  }

  /**
   * Whether `row` already holds this damage drawn on this model: most hurt cars are as they were a frame ago, and working a
   * row out costs more than looking. Remembers what it is asked, so a false must be followed by write().
   */
  same(row: number, d: CarDamage | null, m: CarShape, stretch: number, burnt: boolean): boolean {
    const r = row - 1, k = this.key, o = r * KEY;
    let ok = this.of[r] === d && this.drawn[r] === m;
    this.of[r] = d; this.drawn[r] = m;
    const put = (i: number, v: number): void => { if (k[o + i] !== v) { k[o + i] = v; ok = false; } };
    put(0, burnt ? 1 : 0); put(11, stretch);
    if (d) {
      const z = d.z;
      put(1, d.bits()); put(2, d.dents.rev); put(3, d.scrL); put(4, d.scrR);
      put(5, z[0]); put(6, z[1]); put(7, z[2]); put(8, z[3]); put(9, d.ex[0]); put(10, d.ex[1]);
    }
    return ok;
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
