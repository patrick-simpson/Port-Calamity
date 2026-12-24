// How a crash looks while it happens. The physics stops a car within one step (the same at any frame rate, and the
// network relies on it); this stretches what is SEEN of it over a few frames: the metal folds from what it was to what it
// is, the body slides on by as much as it gives, so the nose stays on the wall, and eases back; it dips on its springs;
// and what broke goes in turn: lamps, the bumper's fixings, glass, then whatever comes off.
//
// THE RULE (owner, Dec 22) is that of dents.ts: a picture and nothing else. CarDamage has the whole hit from the first
// step, and nothing that drives a car, or is sent, may read anything in this file.
//
// This file is not part of the opening download: Vehicles fetches it once she starts to play. A car hit before it is here is
// drawn with the whole of its damage at once.

import { CarDamage } from './carDamage';
import { DENT_N, dentDepth, depthDrawn, MAX_DENTS, type CarShape } from './dents';

// ── As a row of numbers (for the fold below and fx/replay.ts): what a car looked like at one moment, and between two ──────

const D_END = MAX_DENTS * DENT_N;
/** Numbers readDamage() writes: the dents, how many, whether they are its own; zones, landings, scrapes; then what is whole or broken. */
export const DMG_N = D_END + 19;

/** All of `d` that is drawn, into `o` from `at`; null is a clean car. */
export function readDamage(d: CarDamage | null, o: Float32Array, at: number): void {
  if (!d) { o.fill(0, at, at + DMG_N); return; }
  o.set(d.dents.a, at);
  let k = at + D_END;
  o[k++] = d.dents.n; o[k++] = d.dents.own ? 1 : 0;
  for (let i = 0; i < 4; i++) o[k++] = d.z[i];
  o[k++] = d.ex[0]; o[k++] = d.ex[1]; o[k++] = d.scrL; o[k++] = d.scrR;
  o[k++] = d.glass; o[k++] = d.lamps; o[k++] = d.tyres; o[k++] = d.bumpF; o[k++] = d.bumpR;
  o[k++] = d.doorL; o[k++] = d.doorR; o[k++] = d.hood; o[k] = d.wheelOff;
}

/** Into `d`: a car `k` of the way from the damage at A[a] to that at B[b]. Metal goes gradually; what breaks is as in A until the end. */
export function mixDamage(d: CarDamage, A: Float32Array, a: number, B: Float32Array, b: number, k: number): void {
  const t = d.dents, was = A[a + D_END], n = B[b + D_END], mix = (i: number): number => A[a + i] + (B[b + i] - A[a + i]) * k;
  t.n = n; t.own = B[b + D_END + 1] === 1; t.rev++;
  for (let i = 0; i < n; i++) {
    const o = i * DENT_N;
    // The same dent, grown (it may have moved a little), or a new one in its place, which grows from nothing.
    if (i < was && Math.abs(A[a + o] - B[b + o]) + Math.abs(A[a + o + 1] - B[b + o + 1]) < 0.6 && A[a + o + 2] * B[b + o + 2] + A[a + o + 3] * B[b + o + 3] > 0.8) for (let j = 0; j < DENT_N; j++) t.a[o + j] = mix(o + j);
    else { for (let j = 0; j < DENT_N - 1; j++) t.a[o + j] = B[b + o + j]; t.a[o + DENT_N - 1] = B[b + o + DENT_N - 1] * k; }
  }
  let i = D_END + 2;
  for (let j = 0; j < 4; j++) d.z[j] = mix(i++);
  d.ex[0] = mix(i++); d.ex[1] = mix(i++); d.scrL = mix(i++); d.scrR = mix(i++);
  const S = k < 1 ? A : B, s = (k < 1 ? a : b) + i;
  d.glass = S[s]; d.lamps = S[s + 1]; d.tyres = S[s + 2]; d.bumpF = S[s + 3]; d.bumpR = S[s + 4];
  d.doorL = S[s + 5]; d.doorR = S[s + 6]; d.hood = S[s + 7]; d.wheelOff = S[s + 8];
}

// ── The fold ──────

/** Seconds a fold takes, least and most; how long the body then takes to roll back; and the most a side hit slides it (its windows stand in from its doors). */
const FOLD_MIN = 0.067, FOLD_MAX = 0.12, BACK = 0.6, SIDE_SLIDE = 0.25;
/** When things go, as a share of the fold, and what tears off after it, in seconds. */
const LAMPS = 0.15, HANG = 0.5, GLASS = 0.7, DOOR_S = 0.02, HOOD_S = 0.045;
/** A bumper hangs on until the body has rolled back this long: before that its nose is flat on the wall, with no room for one to fall. */
const BUMP_S = 0.3;
/** The rock on the springs from the car's change of speed (m/s): rad/s for each, and the most, forward and to a side. */
const TIP = 0.1, TIP_MAX = 1.7, LEAN_MAX = 1.3;
const _live = new Float32Array(DMG_N);

export class Crumple {
  /** What to draw while `on`: the car somewhere between what it was and what it is. */
  readonly show = new CarDamage();
  on = false;
  /** The damage it is folding toward: the car's own. Another one, or none, means it was repaired. */
  of: CarDamage | null = null;
  /** Where the body is drawn, from where it is: the car's frame, +x left, +z forward. And its nod and lean, as pitchV and rollV. */
  x = 0; z = 0;
  tip = 0; lean = 0;
  /** Bits of glass and lamp still to be thrown (local points, pairs). */
  readonly glass: number[] = [];
  readonly lamps: number[] = [];
  /** What has just come loose, as DentResult.dropped: set by step(), for the caller to let go. */
  freed = 0;
  private readonly was = new Float32Array(DMG_N);
  private readonly pre = new Float32Array(DMG_N);
  private t = 0; private T = FOLD_MIN; private fresh = false; private slid = false;
  private x0 = 0; private z0 = 0; private nx = 0; private nz = 0; private at = -1; private D0 = 0; private wx = NaN; private wz = NaN;
  /** The slide at the end of the fold. */
  private tx = 0; private tz = 0;
  private tipW = 0; private leanW = 0;

  /** Just before a hit: remember what is drawn now. (In the middle of a fold, that is where the next one starts from.) */
  brace(seen: CarDamage | null): void { readDamage(seen, this.pre, 0); }

  /**
   * Just after it. (nx, nz): which way it pushed the car, in the car's frame (0, 0: a landing); `v` the car's own change of
   * speed; `at` its dent, -1 for none, or -2 less the zone if that is all that is known. `len` its half length. (wx, wz): where the car is in the world, if what
   * it hit does not move: it is then held against it until the fold is done, and only then seen to bounce off.
   */
  hit(d: CarDamage, nx: number, nz: number, v: number, at: number, m: CarShape, len: number, tall: number, wx = NaN, wz = NaN): void {
    this.wx = wx; this.wz = wz;
    this.was.set(this.pre); this.x0 = this.x; this.z0 = this.z;
    this.of = d; this.on = true; this.fresh = true; this.t = 0; this.slid = false;
    this.nx = nx; this.nz = nz; this.at = at;
    this.draw(1);
    const D = this.depth(m);
    this.T = Math.min(FOLD_MAX, Math.max(FOLD_MIN, 2 * D / Math.max(v, 1)));
    // (A long car's nose is farther from its middle, and a tall one's springs are slower: neither goes down farther for it.)
    const k = Math.min(TIP_MAX, TIP * Math.max(0, v - 1)) / tall;
    this.tipW += nz * k * Math.min(1, 2.3 / len); this.leanW += Math.max(-LEAN_MAX, Math.min(LEAN_MAX, nx * k * 0.8));
    this.draw(0);
    this.D0 = this.depth(m);
  }

  /** How far the metal is in where this hit struck, as it is drawn just now. */
  private depth(m: CarShape): number {
    const s = this.show, a = s.dents.a, o = this.at * DENT_N, z = this.at < -1 ? s.z[-2 - this.at] : 0;
    const D = this.at < 0 ? z > 0 ? depthDrawn(dentDepth(z * 26 + 2.5, this.nz * this.nz, false), this.nz, m) : 0 : this.at < s.dents.n ? depthDrawn(a[o + 5], a[o + 3], m) : 0;
    return Math.min(D, SIDE_SLIDE + (1 - SIDE_SLIDE) * this.nz * this.nz);
  }

  /** The damage to draw, `k` of the way there. */
  private draw(k: number): void {
    const d = this.of!, s = this.show, f = this.t / this.T, late = this.t - this.T;
    readDamage(d, _live, 0);
    // (Short of 1, what was whole is still whole; each thing then goes at its own moment.)
    mixDamage(s, this.was, 0, _live, 0, Math.min(k, 0.99999));
    s.scrL = d.scrL; s.scrR = d.scrR;
    if (f >= LAMPS) s.lamps = d.lamps;
    if (f >= HANG) { s.bumpF = Math.max(s.bumpF, Math.min(1, d.bumpF)); s.bumpR = Math.max(s.bumpR, Math.min(1, d.bumpR)); }
    if (f >= GLASS) s.glass = d.glass;
    if (late >= 0) s.wheelOff = d.wheelOff;
    if (late >= 0 || d.wheelOff === s.wheelOff) s.tyres = d.tyres;
    if (late >= DOOR_S) { s.doorL = d.doorL; s.doorR = d.doorR; }
    if (late >= HOOD_S) s.hood = d.hood;
    if (late >= BUMP_S) { s.bumpF = d.bumpF; s.bumpR = d.bumpR; }
  }

  /** On by `dt`. `now` the car's damage, (x, z, sin, cos) where it is and the sine and cosine of its heading; false once there is nothing left to show. */
  step(dt: number, now: CarDamage | null, m: CarShape, tall: number, x: number, z: number, sin: number, cos: number): boolean {
    // (The hit fell somewhere in the frame just gone: half of it, on the whole.)
    this.t += this.fresh ? dt / 2 : dt;
    this.fresh = false; this.freed = 0;
    const t = this.t, T = this.T, late = t - T;
    if (this.on) {
      if (now === null || now !== this.of) { this.on = false; this.glass.length = this.lamps.length = 0; this.freed = ~0; }
      else {
        const k = late >= 0 ? 1 : 1 - (1 - t / T) ** 2, dx = x - this.wx, dz = z - this.wz;
        const back = this.wx === this.wx ? Math.min(0.15, Math.max(0, (dx * cos - dz * sin) * this.nx + (dx * sin + dz * cos) * this.nz)) : 0;
        // (Only the bumper is left to go after the bonnet: no need to work it all out, and send it to the video card, each frame till then.)
        const s = this.show;
        if (!this.slid || late >= BUMP_S || now.scrL !== s.scrL || now.scrR !== s.scrR || now.tyres !== s.tyres) this.draw(k);
        // (Hit there before, the nose was already short of the wall by D0 when the car stopped: that is made up on the way.)
        const D = Math.max(0, this.depth(m) - this.D0 * (1 - k)) + back;
        this.x = this.x0 * (1 - k) - this.nx * D; this.z = this.z0 * (1 - k) - this.nz * D;
        if (!this.slid) { this.tx = -this.nx * D; this.tz = -this.nz * D; }
        if (late >= 0) this.freed = ~31;
        if (late >= DOOR_S) this.freed |= 12;
        if (late >= HOOD_S) { this.freed |= 16; this.slid = true; }
        if (late >= (now.bumpF > Math.max(1, this.show.bumpF) || now.bumpR > Math.max(1, this.show.bumpR) ? BUMP_S : HOOD_S)) { this.freed = ~0; this.on = false; }
      }
    }
    if (late >= 0) { const e = Math.min(1, late / BACK), k = 1 - e * e * (3 - 2 * e); this.x = this.tx * k; this.z = this.tz * k; }
    // The springs, as Vehicles.sway has them: fixed small steps, one soft overshoot.
    const w = 9.2 / tall, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.tipW -= (this.tip * w * w + this.tipW * 1.2 * w) * h; this.tip += this.tipW * h;
      this.leanW -= (this.lean * w * w + this.leanW * 1.15 * w) * h; this.lean += this.leanW * h;
    }
    if (this.on || late < BACK || Math.abs(this.tip) + Math.abs(this.lean) > 0.002 || Math.abs(this.tipW) + Math.abs(this.leanW) > 0.02) return true;
    this.clear();
    return false;
  }
  /** Which bits it is time to throw: 1 the lamps', 2 the glass's. */
  get due(): number { return this.on ? (this.t >= LAMPS * this.T ? 1 : 0) | (this.t >= GLASS * this.T ? 2 : 0) : 3; }

  clear(): void {
    this.on = false; this.of = null; this.glass.length = this.lamps.length = 0;
    this.t = 0;
    this.x = this.z = this.tx = this.tz = this.tip = this.lean = this.tipW = this.leanW = 0;
  }
}
