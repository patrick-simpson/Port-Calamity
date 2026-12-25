// The drawn dents of a car (dents.ts) as bytes, for the other players' screens. A picture and nothing else on both ends.
// Fetched with src/net/dents.ts, once there is somebody to play with: not part of the opening download.
//
//   0 how many dents u8 (0 to 6; DENTS_UNKNOWN: none are known, make broad ones up from the zones)
//   1 front, 2 rear: how far landings have folded that end (CarDamage.ex), u8 / 255
//   3.. six bytes a dent: contact x i8, z i8 (5 cm), the way it was pushed u8 (a turn / 256), depth u8 (0.9 m / 255),
//       half width u8 (1.2 m / 255), flags u8 (0; for what comes later)
// What was read and is written again gives the same bytes: that is how a page sees that it has a car's dents already.

import type { CarDamage } from './carDamage';
import { DENT_N, MAX_DENTS, WIDE } from './dents';

export const DENTS_UNKNOWN = 0xff, DENTS_HEAD = 3, DENT_WIRE = 6;
/** The most writeDents() writes. */
export const DENTS_MAX_BYTES = DENTS_HEAD + MAX_DENTS * DENT_WIRE;
const STEP = 0.05, DEEP = 0.9, TURN = Math.PI * 2 / 256;

const u8 = (v: number): number => Math.max(0, Math.min(255, Math.round(v) || 0));
const i8 = (v: number): number => Math.max(-127, Math.min(127, Math.round(v) || 0)) & 0xff;

/** The dents of `d` into `out` from `o`. Returns how many bytes. */
export function writeDents(d: CarDamage | null, out: Uint8Array, o: number): number {
  const t = d ? d.dents : null;
  out[o] = d === null ? 0 : t!.own ? t!.n : DENTS_UNKNOWN;
  out[o + 1] = d ? u8(d.ex[0] * 255) : 0; out[o + 2] = d ? u8(d.ex[1] * 255) : 0;
  if (!t || !t.own) return DENTS_HEAD;
  let p = o + DENTS_HEAD;
  for (let i = 0; i < t.n; i++, p += DENT_WIRE) {
    const k = i * DENT_N, a = t.a;
    out[p] = i8(a[k] / STEP); out[p + 1] = i8(a[k + 1] / STEP);
    out[p + 2] = Math.round(Math.atan2(a[k + 2], a[k + 3]) / TURN) & 0xff;
    out[p + 3] = Math.max(1, u8(a[k + 5] / DEEP * 255)); out[p + 4] = u8(a[k + 4] / WIDE * 255); out[p + 5] = 0;
  }
  return p - o;
}

/** How many bytes the dents at `o` of `b` take; 0 when they are not well formed. */
export function dentsLength(b: Uint8Array, o: number): number {
  if (o + DENTS_HEAD > b.length) return 0;
  const n = b[o] === DENTS_UNKNOWN ? 0 : b[o], l = DENTS_HEAD + n * DENT_WIRE;
  return n > MAX_DENTS || o + l > b.length ? 0 : l;
}

/** The dents at `o` of `b` (dentsLength() has passed them) into `d`, every number held to what a dent can be. */
export function readDents(d: CarDamage, b: Uint8Array, o: number): void {
  const t = d.dents, n = b[o];
  d.ex[0] = b[o + 1] / 255; d.ex[1] = b[o + 2] / 255;
  t.clear();
  if (n === DENTS_UNKNOWN) return;
  t.own = true; t.n = n;
  for (let i = 0, p = o + DENTS_HEAD; i < n; i++, p += DENT_WIRE) {
    const k = i * DENT_N, a = t.a, w = b[p + 2] * TURN, nx = Math.sin(w), nz = Math.cos(w);
    a[k] = Math.max(-127, b[p] << 24 >> 24) * STEP; a[k + 1] = Math.max(-127, b[p + 1] << 24 >> 24) * STEP; a[k + 2] = nx; a[k + 3] = nz;
    // (A side as deep as an end can be is held to what the car has room for when it is drawn: depthDrawn.)
    a[k + 4] = Math.max(0.1, b[p + 4] / 255 * WIDE); a[k + 5] = b[p + 3] / 255 * DEEP;
  }
}
