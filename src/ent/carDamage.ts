// Progressive, location-based car damage (Nov 23).
//
// Every car carries a CarDamage once it is first hit (null until then, so a clean car costs nothing). A hit adds
// crumple to the zone it struck (front, rear, left, right) by the closing speed: light dings first, then dents, then
// crumpled panels. On the way the zone's lamps break, its glass cracks and then shatters, its bumper sags and then
// falls off into the road, the bonnet buckles up, a tyre can blow; scraping along a wall wears the paint to bare metal.
//
// How it is drawn: two records, kept apart (owner, Dec 22: damage may look better, never cost more). The zones above are
// what drives the car and what is sent; the DENTS (dents.ts) are where, from which side, how wide and how deep each hit
// was, and are only drawn. A hurt car on screen has a row in a small table on the video card (dentTex.ts): its broken
// parts and its dents. The shared car materials read that row in the vertex shader and push the metal in along each dent,
// rucking the hood up behind it, and turn the normals with it; the fragment step adds the creases and bare-metal
// scratches from the damage sheet, cracked and shattered glass, dark lamp lenses and the holes lost parts leave. The
// sheet, public/models/car_damage.webp, is baked in Blender by tools/blender/damage.py: R dent relief, G scrapes, B glass
// cracks, A shatter cells. The four deepest dents are drawn, on every preset. Phones run the same on their one model,
// without the sheet (DMG_LITE). A clean car's row is 0: one comparison, and nothing of it is any different.
//
// Item 44 (parts): a hard enough hit also tears loose a door (side hit), the bonnet (head-on) or, very hard at a corner,
// a wheel. Each is a flag in the same eight bytes (byte 6's four spare bits), so the frame and the protocol are as they were.
// The shader paints the hole it leaves (a dark patch, the side glass gone); LooseParts below swings the part on its hinge
// for a moment and then lets it fall as debris.
//
// Multiplayer: pack() and unpack() write eight bytes; src/net carries them as a tail on the player's state frame, and the
// dents behind them (dentWire.ts, net/dents.ts), also for cars nobody drives. What comes from the network is only drawn.

import * as THREE from 'three';
import { flip } from '../core/flip';
import { Dents, dentRow, fold, foldZone, ROW_HEAD, WIDE, type CarShape } from './dents';
import { loadKtx } from '../core/ktx';

export const FRONT = 0, REAR = 1, LEFT = 2, RIGHT = 3;
/** Glass panes, two bits each in CarDamage.glass: 0 whole, 1 cracked, 2 shattered. */
export const PANE_FRONT = 0, PANE_REAR = 1, PANE_LEFT = 2, PANE_RIGHT = 3;
/** Bits of CarDamage.lamps. */
export const HEAD_L = 1, HEAD_R = 2, TAIL_L = 4, TAIL_R = 8;
/** What a kind of vehicle can lose (dent()'s `caps`): doors, bonnet, wheels. Cars only; bus, tow truck, cycles and the rest keep what they had. */
export const CAP_DOORS = 1, CAP_HOOD = 2, CAP_WHEEL = 4;
const PART_CAPS: Record<string, number> = {
  sedan: 7, hatch: 7, coupe: 7, muscle: 7, sports: 7, pickup: 7, taxi: 7, cruiser: 7, bolt: 7, cmax: 7, f150: 7, outback: 7, rav4: 7,
  van: CAP_WHEEL | CAP_HOOD,
};
export function partCaps(kind: string): number { return PART_CAPS[kind] ?? 0; }
/** The front door of each kind's model, m: its front and rear seams along the car (z) and its foot (y). Read off the models (tools/blender/cars.py `doors`, and the real cars' own). */
const DOORS: Record<string, readonly [number, number, number]> = {
  sedan: [0.84, -0.17, 0.36], taxi: [0.84, -0.17, 0.36], cruiser: [0.84, -0.17, 0.36], hatch: [0.72, -0.49, 0.36], coupe: [0.62, -0.56, 0.36],
  muscle: [0.55, -0.68, 0.36], sports: [0.85, -0.31, 0.32], pickup: [1.02, -0.45, 0.58],
  bolt: [0.84, -0.21, 0.36], cmax: [0.85, -0.23, 0.33], f150: [1.22, 0, 0.48], outback: [0.87, -0.21, 0.36], rav4: [0.84, -0.2, 0.46],
};
/** The real cars whose grille stands down in a painted bumper (the VERT below). */
export function smoothNose(kind: string): boolean { return kind === 'bolt' || kind === 'cmax' || kind === 'outback' || kind === 'rav4'; }
export function doorOf(kind: string): readonly [number, number, number] { return DOORS[kind] ?? DOORS.sedan; }
/** Bits in dent()'s `dropped` (1, 2 the bumpers): doors, bonnet, and 32 << wheel (front left, front right, rear left, rear right). */
export const DROP_DOOR_L = 4, DROP_DOOR_R = 8, DROP_HOOD = 16, DROP_WHEEL = 32;
/** Bytes pack() writes. */
export const DAMAGE_BYTES = 8;
/** Added to the scrapes for a burnt-out car (they use the low 8 bits). */
const BURNT = 512;

export class CarDamage {
  /** Crumple per zone, 0 (straight) to 1 (folded up). */
  readonly z = new Float32Array(4);
  /**
   * Front and rear: how far landings have folded that end. Only DRAWN, like `dents`: nothing that drives the car reads
   * either (health, power(), grip(), parts, the wire), so they can never make a crash cost more.
   */
  readonly ex = new Float32Array(2);
  /** Where it was hit and by what, for the picture alone (dents.ts). */
  readonly dents = new Dents();
  glass = 0;
  lamps = 0;
  /** Bits: front left, front right, rear left, rear right. */
  tyres = 0;
  /** 0 on, 1 hanging, 2 gone. */
  bumpF = 0;
  bumpR = 0;
  /** Item 44: 1 once gone. Left is +x, the driver's side. */
  doorL = 0;
  doorR = 0;
  hood = 0;
  /** The one wheel that has come off, as a bit of `tyres` (1 front left, 2 front right, 4 rear left, 8 rear right), or 0. Its tyre bit is set too, alone. */
  wheelOff = 0;
  /** Bare metal along each flank, 0 to 1. */
  scrL = 0;
  scrR = 0;
  /** It has been dragged along something, which the repair shop has always charged for (a scuff or a drawn mark costs nothing). */
  rubbed = false;
  /**
   * Set on a car that got what is above, or some of it, from another browser (net/dents.ts): the zones and parts that
   * count here, for driving it, for what the next hit breaks and for the repair bill. What was only shown costs nothing
   * (owner, Dec 22: a crash costs what it always did). Null: they are one and the same.
   */
  drive: CarDamage | null = null;

  /** Packed for the shader: glass, lamps, bumpers. */
  bits(): number { return this.glass + this.lamps * 256 + this.bumpF * 4096 + this.bumpR * 16384 + (this.doorL | (this.doorR << 1) | (this.hood << 2)) * 65536; }
  pane(i: number): number { return (this.glass >> (i * 2)) & 3; }
  setPane(i: number, s: number): boolean {
    if (this.pane(i) >= s) return false;
    this.glass = (this.glass & ~(3 << (i * 2))) | (s << (i * 2));
    return true;
  }
  /** How badly the car is hurt, for its handling: 0 to 1. */
  severity(): number {
    const z = this.z;
    return Math.min(1, (z[FRONT] * 1.2 + z[REAR] * 0.6 + z[LEFT] * 0.45 + z[RIGHT] * 0.45) / 1.6);
  }
  /** Mean crumple, for the far level's darkening. */
  wear(): number { const z = this.z; return (z[0] + z[1] + z[2] + z[3]) * 0.25; }
  /** Engine power left. */
  power(): number { return 1 - 0.25 * this.severity() - (this.wheelOff ? 0.15 : 0); }
  /** Tyre grip left. */
  grip(): number {
    let blown = 0;
    for (let i = 0; i < 4; i++) if (this.tyres & (1 << i)) blown++;
    return 1 - 0.12 * this.severity() - 0.12 * blown - (this.wheelOff ? 0.12 : 0);
  }
  /** Which way a flat pulls: + toward the car's left. */
  pull(): number {
    const t = this.tyres;
    return (((t & 1) ? 1 : 0) - ((t & 2) ? 1 : 0) + 0.5 * (((t & 4) ? 1 : 0) - ((t & 8) ? 1 : 0))) * (this.wheelOff ? 2 : 1);
  }
  /** Only marks that never cost anything: drawn dents, landings and scuffs. The repair shop takes them out for nothing. */
  marksOnly(): boolean {
    const z = this.z;
    return !this.rubbed && z[0] + z[1] + z[2] + z[3] === 0 && !this.glass && !this.lamps && !this.tyres && !this.bumpF && !this.bumpR && !this.doorL && !this.doorR && !this.hood && !this.wheelOff;
  }
  clean(): boolean {
    const z = this.z;
    return z[0] + z[1] + z[2] + z[3] + this.ex[0] + this.ex[1] === 0 && this.dents.n === 0 && !this.glass && !this.lamps && !this.tyres && !this.bumpF && !this.bumpR && !this.doorL && !this.doorR && !this.hood && !this.wheelOff && this.scrL + this.scrR === 0;
  }
}

/** A car's damage, or null when it is clean (any Vehicle: the field lives on ent/vehicle.ts's Car). */
export function damageOf(v: object): CarDamage | null {
  return (v as { dmg?: CarDamage | null }).dmg ?? null;
}
/** The damage that counts for driving `d`'s car and for its bill: its own, not what is only drawn. */
export function countsOf(d: CarDamage): CarDamage { return d.drive ?? d; }
/** The zones, glass and parts of `a` into `b`; the dents, landings and scrapes, which are only drawn, stay as they are. */
export function copyHurt(a: CarDamage, b: CarDamage): void {
  b.z.set(a.z); b.glass = a.glass; b.lamps = a.lamps; b.tyres = a.tyres; b.bumpF = a.bumpF; b.bumpR = a.bumpR;
  b.doorL = a.doorL; b.doorR = a.doorR; b.hood = a.hood; b.wheelOff = a.wheelOff;
}
/** After a hit on `d.drive`: whatever it did is drawn too, on top of what was already. Out of `dropped`, what comes off now that was not off in the picture. */
export function drawHurt(d: CarDamage, dropped: number): number {
  const a = d.drive;
  if (!a) return dropped;
  const off = (d.bumpF === 2 ? 1 : 0) | (d.bumpR === 2 ? 2 : 0) | (d.doorL ? DROP_DOOR_L : 0) | (d.doorR ? DROP_DOOR_R : 0) | (d.hood ? DROP_HOOD : 0) | (d.wheelOff ? DROP_WHEEL * 15 : 0);
  for (let i = 0; i < 4; i++) { d.z[i] = Math.max(d.z[i], a.z[i]); d.setPane(i, a.pane(i)); }
  d.lamps |= a.lamps; d.bumpF = Math.max(d.bumpF, a.bumpF); d.bumpR = Math.max(d.bumpR, a.bumpR);
  d.doorL |= a.doorL; d.doorR |= a.doorR; d.hood |= a.hood;
  if (!d.wheelOff) { d.wheelOff = a.wheelOff; d.tyres = a.wheelOff || d.tyres | a.tyres; }
  return dropped & ~off;
}
/** Panels, glass, lamps, bumpers and tyres made good (the repair shop). */
export function repairDamage(v: object): void {
  if ('dmg' in v) (v as { dmg: CarDamage | null }).dmg = null;
}

/** What one hit broke, for the caller to throw about (glass bits, a bumper in the road). */
export interface DentResult {
  /** Panes, lamps and bumpers that broke: local points (x left, z forward) and what. */
  glass: number[];
  lamps: number[];
  /** What came off: 1 front bumper, 2 rear, DROP_DOOR_L, DROP_DOOR_R, DROP_HOOD, DROP_WHEEL << wheel (any mix). */
  dropped: number;
  tyre: boolean;
}
const _res: DentResult = { glass: [], lamps: [], dropped: 0, tyre: false };

/**
 * A hit on `d` at local point (lx left, lz forward) of a car with half length hl and half width hw, at `speed` m/s
 * closing. Returns what broke (the same object each time).
 */
export function dent(d: CarDamage, lx: number, lz: number, hl: number, hw: number, speed: number, rand: () => number, caps = 0): DentResult {
  const r = _res;
  r.glass.length = 0; r.lamps.length = 0; r.dropped = 0; r.tyre = false;
  // A tap at walking pace is a ding; thirty mph folds the panel; sixty takes most of the zone at once.
  const amt = Math.min(0.7, Math.max(0.02, (speed - 2.5) / 26));
  const u = Math.max(-1, Math.min(1, lz / hl)), s = Math.max(-1, Math.min(1, lx / hw));
  const endOn = Math.abs(u) > Math.abs(s) * 0.85;
  const main = endOn ? (u > 0 ? FRONT : REAR) : (s > 0 ? LEFT : RIGHT);
  add(d, main, amt);
  // Corners fold both ways.
  if (endOn && Math.abs(s) > 0.6) add(d, s > 0 ? LEFT : RIGHT, amt * 0.35);
  if (!endOn && Math.abs(u) > 0.6) add(d, u > 0 ? FRONT : REAR, amt * 0.35);
  const z = d.z;
  for (const end of [FRONT, REAR]) {
    const c = z[end], f = end === FRONT;
    const left = f ? HEAD_L : TAIL_L, right = f ? HEAD_R : TAIL_R;
    const near = main === end || (main === (s > 0 ? LEFT : RIGHT) && (f ? u > 0.6 : u < -0.6));
    if (c > 0.18 && near) {
      const want = (s > 0.2 || c > 0.42 ? left : 0) | (s < -0.2 || c > 0.42 ? right : 0) | (Math.abs(s) <= 0.2 && c > 0.3 ? left | right : 0);
      for (const b of [left, right]) if (want & b && !(d.lamps & b)) { d.lamps |= b; r.lamps.push(b === left ? 0.7 : -0.7, f ? 0.95 : -0.95); }
    }
    const bump = f ? d.bumpF : d.bumpR;
    let nb = bump;
    if (c > 0.6 || (c > 0.42 && amt > 0.4)) nb = 2; else if (c > 0.28) nb = Math.max(nb, 1);
    if (nb !== bump) {
      if (f) d.bumpF = nb; else d.bumpR = nb;
      if (nb === 2) r.dropped |= f ? 1 : 2;
    }
    const pane = f ? PANE_FRONT : PANE_REAR;
    if (c > 0.85 ? d.setPane(pane, 2) : c > 0.4 ? d.setPane(pane, 1) : false) r.glass.push(0, f ? 0.35 : -0.5);
  }
  for (const side of [LEFT, RIGHT]) {
    const c = z[side], pane = side === LEFT ? PANE_LEFT : PANE_RIGHT;
    // Side windows are toughened: they craze, then go all at once.
    if (c > 0.5 || (c > 0.3 && amt > 0.3) ? d.setPane(pane, 2) : c > 0.26 ? d.setPane(pane, 1) : false) r.glass.push(side === LEFT ? 0.9 : -0.9, 0);
  }
  // Parts (item 44). A side hit that has folded the door takes it off; a head-on that has folded the nose takes the bonnet.
  if (caps & CAP_DOORS) {
    if (main === LEFT && !d.doorL && amt >= 0.26 && z[LEFT] >= 0.35) { d.doorL = 1; r.dropped |= DROP_DOOR_L; }
    if (main === RIGHT && !d.doorR && amt >= 0.26 && z[RIGHT] >= 0.35) { d.doorR = 1; r.dropped |= DROP_DOOR_R; }
  }
  if (caps & CAP_HOOD && main === FRONT && !d.hood && amt >= 0.3 && z[FRONT] >= 0.55) { d.hood = 1; r.dropped |= DROP_HOOD; }
  // A very hard knock at a corner takes the wheel itself (one at a time); the tyre bit stays on, alone, so the wire needs no more.
  const corner = (u > 0 ? 0 : 2) + (s > 0 ? 0 : 1);
  if (caps & CAP_WHEEL && !d.wheelOff && amt >= 0.5 && Math.abs(u) > 0.45 && Math.abs(s) > 0.45 && rand() < 0.6) {
    d.wheelOff = 1 << corner; d.tyres = d.wheelOff; r.dropped |= DROP_WHEEL << corner;
  } else if (!d.wheelOff && amt > 0.22 && Math.abs(u) > 0.4 && rand() < (endOn ? 0.15 : 0.45)) {
    // A hard knock at a wheel can burst its tyre.
    const bit = corner;
    if (!(d.tyres & (1 << bit))) { d.tyres |= 1 << bit; r.tyre = true; }
  }
  return r;
}

function add(d: CarDamage, zone: number, a: number): void {
  // A panel already folded gives less: the next hit meets the frame.
  d.z[zone] = Math.min(1, d.z[zone] + a * (1 - 0.35 * d.z[zone]));
}

/** The most a fall can fold an end in the picture: the bonnet buckles, but a car that still drives never looks written off by its jumps. */
export const LAND_MAX = 0.5;
/**
 * The end that came down first after a fall, drawn only: `land` is how hard the car came down (m/s of its springs
 * and tyres; a landing begins to count at 6.5). Every height has its own limit, which the first such fall nearly reaches:
 * any number of hops off a ramp leave the nose as good as straight, and one drop off a roof folds it.
 */
export function landMark(d: CarDamage, front: boolean, land: number): void {
  const k = Math.min(1, Math.max(0, (land - 6.5) / 6.5)), zone = front ? FRONT : REAR, e = d.ex, most = LAND_MAX * k * Math.sqrt(k);
  if (e[zone] < most) e[zone] += (most - e[zone]) * 0.9;
}

/** Rubbing along a wall: paint wears off that flank. */
export function scrape(d: CarDamage, left: boolean, amount: number): void {
  if (left) d.scrL = Math.min(1, d.scrL + amount); else d.scrR = Math.min(1, d.scrR + amount);
}

const _all = new Dents();
/**
 * A car's row of the dent table (dentTex.ts), ROW_N numbers: half length, half width, the packed glass/lamp/bumper bits,
 * scrapes; where the windows begin, how many dents, the foot of the windshield; where the cracks start in each pane; how high
 * they start and how far they run beside a sedan's, whether its nose is a smooth one, and the front door's seams, back and front (with its foot, in cm, times 8 on top); then the dents. (hl, hw) the car's, `m` the model it is drawn with and (sx, sz) that model's stretch to this car.
 */
export function rowValues(d: CarDamage | null, hl: number, hw: number, m: CarShape, sx: number, sz: number, out: Float32Array, burnt = false): void {
  out.fill(0);
  out[0] = hl / sz; out[1] = hw / sx; out[4] = m.belt; out[6] = m.cf; out[7] = m.smooth ? 1 : 0;
  out[10] = out[11] = 99;
  // A bus has a windshield three times as tall: its star sits higher and is larger.
  out[12] = m.belt + 0.4 * (m.top - m.belt); out[13] = Math.max(1, Math.min(3, (m.top - m.belt) / 0.5));
  const door = m.door ?? DOORS.sedan;
  out[14] = door[1]; out[15] = door[0] + 8 * Math.round(door[2] * 100);
  // Burnt out (weapons.ts charCar): drawn with every pane gone and every lamp dead whatever the car's own damage says.
  // A picture only: CarDamage, pack() and the wire are untouched.
  out[2] = burnt ? (d ? d.bits() - d.glass - d.lamps * 256 : 0) + 170 + 15 * 256 : d!.bits();
  out[3] = (burnt ? BURNT : 0) + (d ? Math.round(d.scrL * 15) * 16 + Math.round(d.scrR * 15) : 0);
  if (!d) return;
  let e = d.dents;
  if (!e.own || d.ex[0] + d.ex[1] > 0) {
    const t = _all;
    if (e.own) { t.a.set(e.a); t.n = e.n; } else {
      // Only the zones are known (another player's car): a broad dent for each.
      t.n = 0;
      for (let i = 0; i < 4; i++) if (d.z[i] > 0) foldZone(t, i, d.z[i], hl, hw);
    }
    // A landing: the whole end a hand's breadth in, and the hood up.
    for (let i = 0; i < 2; i++) if (d.ex[i] > 0.004) fold(t, 0, i ? 1 : -1, 0, WIDE, 2.2 + d.ex[i] * 12, hl, hw);
    e = t;
  }
  out[5] = dentRow(e, m, sx, sz, out);
  for (let k = out[5] - 1; k >= 0; k--) {
    const p = ROW_HEAD + k * 8, x = out[p], z = out[p + 1], nz = out[p + 3];
    if (nz < -0.5) out[8] = Math.max(-0.5, Math.min(0.5, x * 0.7)); else if (nz > 0.5) out[9] = Math.max(-0.5, Math.min(0.5, x * 0.7)); else out[x > 0 ? 10 : 11] = z;
  }
}

// ── The wire ─────────────────────────────────────────────────────────────────

/** Eight bytes: the four zones, the glass, lamps | tyres << 4, front | rear bumper << 2 | door L, door R, hood, wheel-off flag << 4, scrapes (left low nibble). */
export function pack(d: CarDamage | null, out: DataView, o: number): void {
  if (!d) { for (let i = 0; i < DAMAGE_BYTES; i++) out.setUint8(o + i, 0); return; }
  for (let i = 0; i < 4; i++) out.setUint8(o + i, Math.round(d.z[i] * 255));
  out.setUint8(o + 4, d.glass & 255);
  out.setUint8(o + 5, (d.lamps & 15) | (((d.wheelOff || d.tyres) & 15) << 4));
  out.setUint8(o + 6, (d.bumpF & 3) | ((d.bumpR & 3) << 2) | (d.doorL << 4) | (d.doorR << 5) | (d.hood << 6) | (d.wheelOff ? 128 : 0));
  out.setUint8(o + 7, Math.round(d.scrL * 15) | (Math.round(d.scrR * 15) << 4));
}

/** Read pack()'s bytes into `d`. Returns what newly came off (dent()'s `dropped` bits: bumpers, doors, bonnet, wheel), for the debris. */
export function unpack(d: CarDamage, v: DataView, o: number): number {
  let any = 0;
  for (let i = 0; i < 4; i++) { d.z[i] = v.getUint8(o + i) / 255; any += d.z[i]; }
  // Straight again: repaired.
  if (any === 0) { d.dents.clear(); d.ex.fill(0); }
  d.glass = v.getUint8(o + 4);
  const lt = v.getUint8(o + 5), b = v.getUint8(o + 6), sc = v.getUint8(o + 7);
  d.lamps = lt & 15; d.tyres = lt >> 4;
  const f = b & 3, r = (b >> 2) & 3;
  let dropped = (f === 2 && d.bumpF !== 2 ? 1 : 0) | (r === 2 && d.bumpR !== 2 ? 2 : 0);
  d.bumpF = f; d.bumpR = r;
  const dl = (b >> 4) & 1, dr = (b >> 5) & 1, hd = (b >> 6) & 1, wo = b & 128 ? d.tyres & 15 : 0;
  if (dl && !d.doorL) dropped |= DROP_DOOR_L;
  if (dr && !d.doorR) dropped |= DROP_DOOR_R;
  if (hd && !d.hood) dropped |= DROP_HOOD;
  if (wo && wo !== d.wheelOff) dropped |= DROP_WHEEL * wo;
  d.doorL = dl; d.doorR = dr; d.hood = hd; d.wheelOff = wo;
  d.scrL = (sc & 15) / 15; d.scrR = (sc >> 4) / 15;
  return dropped;
}

// ── The shaders ──────────────────────────────────────────────────────────────

let sheet: THREE.Texture | null = null;
/** The Blender sheet, shared by every car material. Until it arrives a flat grey stands in (no relief, no cracks). */
function damageSheet(): THREE.Texture {
  if (sheet) return sheet;
  const blank = new THREE.DataTexture(new Uint8Array([128, 0, 0, 0]), 1, 1);
  blank.needsUpdate = true;
  sheet = blank;
  const use = (tex: THREE.Texture): void => { sheet = tex; for (const u of users) u.value = tex; };
  // The compressed copy when the build has one (src/core/ktx.ts), else the picture.
  void loadKtx('models/car_damage.webp', { srgb: false, flip: false }).then((k) => {
    if (k) { use(k); return; }
    const tex = new THREE.TextureLoader().load('models/car_damage.webp', () => use(tex));
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = 4;
  });
  return blank;
}
const users: { value: THREE.Texture }[] = [];

const NOISE = /* glsl */ `
float dmgH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dmgN(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dmgH(i), dmgH(i + vec3(1, 0, 0)), f.x), mix(dmgH(i + vec3(0, 1, 0)), dmgH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(dmgH(i + vec3(0, 0, 1)), dmgH(i + vec3(1, 0, 1)), f.x), mix(dmgH(i + vec3(0, 1, 1)), dmgH(i + vec3(1, 1, 1)), f.x), f.y), f.z) * 2.0 - 1.0;
}`;

/** How far to the side the dents of row `ry` push the point p of a car: the vertex step's own sum (VERT), for one point of a face instead of its corners. */
const PUSH = /* glsl */ `
float dmgIn(vec3 o, int ry) {
  vec4 d1 = texelFetch(tDent, ivec2(1, ry), 0);
  float x = clamp((o.y - d1.x + 0.05) / 0.4, 0.0, 1.0), up = 0.92 * x * x * (3.0 - 2.0 * x);
  vec2 p = o.xz;
  for (int i = 0; i < DMG_DENTS; i++) {
    if (i >= int(d1.y)) break;
    vec4 a = texelFetch(tDent, ivec2(4 + 2 * i, ry), 0), b = texelFetch(tDent, ivec2(5 + 2 * i, ry), 0);
    vec2 r = p - a.xy;
    float D = b.y, L = b.z, s = max(-0.4, dot(r, a.zw)), q = clamp((abs(r.x * a.w - r.y * a.z) - b.x) / (0.35 + 0.5 * D), 0.0, 1.0), e = max(0.0, 1.0 - s / L);
    p += a.zw * (D * (s < 0.0 ? 1.0 - 2.0 * s / L : e * e) * (1.0 - q * q * (3.0 - 2.0 * q)) * (1.0 - b.w * up));
  }
  return p.x - o.x;
}`;

// Local frame: +z forward, +x the car's left, y up from the road. (aDirt is declared by the hooks this one is chained onto.)
// Each dent moves the point the one before it left, so however many there are no part of the skin passes through another.
// A move along `dir` by h(p) turns the normal N into N (1 + dir.grad h) - grad h (dir.N).
const VERT = /* glsl */ `
vDmgP = vec4(position, 0.0); vDmgS = vec4(0.0); vDmgN = objectNormal; vDmgQ = vec4(0.0); vDmgB = vec2(0.0);
#if defined(DMG_DETAIL) && !defined(DMG_LITE)
vDmgI = vec3(0.0);
#endif
float dRow = floor(aDirt * 0.125);
vec3 dSunk = vec3(0.0);
if (dRow > 0.5) {
  int ry = int(dRow) - 1;
  vec4 d0 = texelFetch(tDent, ivec2(0, ry), 0), d1 = texelFetch(tDent, ivec2(1, ry), 0);
  float hl = d0.x, hw = d0.y, bits = d0.z, scr = d0.w, belt = d1.x;
  if (scr > 511.5) { vDmgB.x = 1.0; scr -= 512.0; }
  vDmgQ = vec4(mod(floor(bits / 65536.0), 8.0), hl, 0.0, 0.0);
#ifndef DMG_GLASS
  // (z, w: where on the front door, -1 to 1 from its rear seam to its front one, and 0 to 1 from its foot to the windows.)
  if (vDmgQ.x > 0.5) {
    vec2 dr = texelFetch(tDent, ivec2(3, ry), 0).zw; float foot = floor(dr.y * 0.125 + 0.5), dz1 = dr.y - 8.0 * foot;
    foot *= 0.01;
    vDmgQ.zw = vec2(2.0 * (position.z - dr.x) / max(dz1 - dr.x, 0.1) - 1.0, (position.y - foot) / max(belt - foot, 0.1));
  }
#endif
  float u = position.z / hl, sd = clamp(position.x / hw, -1.2, 1.2);
  vec3 p = position, N = objectNormal;
  float crush = 0.0;
  int nd = int(d1.y);
  for (int i = 0; i < DMG_DENTS; i++) {
    if (i >= nd) break;
    vec4 a = texelFetch(tDent, ivec2(4 + 2 * i, ry), 0), b = texelFetch(tDent, ivec2(5 + 2 * i, ry), 0);
    vec3 dir = vec3(a.z, 0.0, a.w), tan = vec3(a.w, 0.0, -a.z);
    vec2 r = p.xz - a.xy;
    float D = b.y, L = b.z, F = 0.35 + 0.5 * D;
    float s = max(-0.4, dot(r, a.zw)), t = r.x * a.w - r.y * a.z;
    // Most of a car is out of reach of most of its dents.
    if (s >= L || abs(t) >= b.x + F) continue;
    float q = clamp((abs(t) - b.x) / F, 0.0, 1.0), f = 1.0 - q * q * (3.0 - 2.0 * q), df = -6.0 * q * (1.0 - q) / F * sign(t);
    float y = clamp((p.y - belt + 0.05) / 0.4, 0.0, 1.0), fy = 1.0 - 0.92 * b.w * y * y * (3.0 - 2.0 * y), dfy = -13.8 * b.w * y * (1.0 - y);
    float e = max(0.0, 1.0 - s / L), k = s < 0.0 ? 1.0 - 2.0 * s / L : e * e, dk = s < 0.0 ? -2.0 / L : -2.0 * e / L;
    float amt = D * k * f * fy;
    vec3 g = D * (dir * (dk * f * fy) + tan * (k * df * fy) + vec3(0.0, k * f * dfy, 0.0));
    N = N * (1.0 + dot(dir, g)) - g * dot(dir, N);
    p += dir * amt;
    crush += (length(g) * 0.9 + 0.35 * amt) * min(1.0, D * 6.0);
    // Pushed back from an end, the metal has to go somewhere: the hood rucks up in a fold, the fenders bow out beside it.
    float R = (1.0 - b.w) * 0.36 * D;
    if (R > 0.004) {
      float c = 0.4 * L + 0.07 * sin(t * 4.6 + a.x * 9.0), wd = 0.34 * L, w = max(0.0, 1.0 - abs(s - c) / wd);
      float wy = smoothstep(belt - 0.42, belt - 0.14, position.y), out1 = 0.3 * (1.0 - wy) * smoothstep(0.55, 0.9, abs(sd)) * sign(sd);
      vec3 gr = dir * (R * f * 2.0 * w * (s > c ? -1.0 : 1.0) / wd);
      float h = R * f * w * w;
      N -= gr * (wy * N.y + out1 * N.x);
      p.y += h * wy; p.x += h * out1;
      crush += w * w * f * min(1.0, D * 3.0) * wy * 0.6;
    }
  }
  vec3 d = p - position;
  dSunk = d;
#if defined(DMG_DETAIL) && !defined(DMG_LITE)
  // What lies hidden behind the paint of a side (vehicleAssets.ts backs()) goes in deeper than the paint does, by up to 3 cm; and FRAG_COLOR
  // is told how far in it is drawn and how far out the paint beside it was, to leave out what would come through that.
  if (nd > 0 && aPbr.z < -0.1 && aPbr.z > -0.5) {
    float si = sign(position.x);
    d.x -= si * clamp(-3.0 * d.x * si, 0.0, 0.03);
    vDmgI = vec3(dRow, d.x, (-0.12 - aPbr.z) * 4.0);
  }
  // And so does the plate behind a grille (vehicleAssets.ts grille()), of a few big faces too: it came through the bent chrome as black triangles.
  if (nd > 0 && aPbr.z <= -0.5 && aPbr.z > -0.75) d.z -= min(0.05, 1.5 * length(d.xz));
#endif
#ifndef DMG_GLASS
  float bz = smoothstep(0.84, 0.93, abs(u)) * (1.0 - smoothstep(0.62, 0.8, position.y));
  float bst = u > 0.0 ? mod(floor(bits / 4096.0), 4.0) : mod(floor(bits / 16384.0), 4.0);
  if (bz > 0.0 && bst > 0.5) {
    if (bst < 1.5) { d.y -= bz * (0.04 + 0.14 * (0.5 + 0.5 * sd)); d.z += sign(u) * bz * 0.07; }
#ifdef DMG_LITE
    else if (d1.w < 0.5)
#else
    else
#endif
    { d.z += (sign(u) * 0.84 * hl - position.z) * bz; d.x -= position.x * 0.06 * bz; vDmgB.y = bz; }
  }
#ifdef DMG_LITE
  // The real cars' noses are smooth, with a grille down in the bumper: on a phone's few corners the push took the grille along and left a smudge.
  // So theirs stays, and the edge of what is gone is for FRAG_COLOR to draw, at the end this is below 0.
  if (d1.w > 0.5 && bst > 1.5) vDmgB.y = clamp(2.0 - 4.0 * abs(u), -1.0, 0.0);
#endif
#endif
#ifdef DMG_DETAIL
  // A plate right behind shutters (vehicleAssets.ts slice()): farther in than they go, or it would show through them.
  if (aPbr.z < -0.75 && nd > 0) d.x -= sign(position.x) * 0.09;
#endif
  transformed += d;
#ifndef FLAT_SHADED
  if (nd > 0) {
    vec3 tn = N;
    #ifdef USE_INSTANCING
      mat3 dim = mat3(instanceMatrix);
      tn = dim * (tn / vec3(dot(dim[0], dim[0]), dot(dim[1], dim[1]), dot(dim[2], dim[2])));
    #endif
    vNormal = normalize(normalMatrix * tn);
  }
#endif
  vDmgP.w = clamp(crush, 0.0, 1.0);
  vDmgS = vec4(floor(scr / 16.0) / 15.0, mod(scr, 16.0) / 15.0, mod(bits, 256.0), 0.0);
  float lb = mod(floor(bits / 256.0), 16.0);
  float bit = (u > 0.0 ? 0.0 : 2.0) + (sd > 0.0 ? 0.0 : 1.0);
  bool dead = mod(floor(lb / exp2(bit)), 2.0) > 0.5;
#ifdef DMG_DETAIL
  if (aPbr.z > 0.5 && aPbr.z < 6.5 && dead) { vPbr.z = 0.0; vDmgS.w = 1.0; }
  if (vDmgB.x > 0.5) vPbr.z = 0.0;
#endif
#ifdef DMG_GLASS
  // A lamp's cover, which is glass too: it breaks with its lamp and not with the windshield. For a window: where its cracks start.
  if (position.z > d1.z + 0.12) vDmgS.w = dead ? 1.0 : 0.5;
  vec4 d2 = texelFetch(tDent, ivec2(2, ry), 0);
  vDmgQ.y = abs(objectNormal.z) > abs(objectNormal.x) ? (objectNormal.z > 0.0 ? d2.x : d2.y) : (objectNormal.x > 0.0 ? d2.z : d2.w);
  vec4 d3 = texelFetch(tDent, ivec2(3, ry), 0);
  vDmgB = vec2(vDmgB.x > 0.5 ? 1.0 : 0.1 * d3.y, d3.x);
#endif
}
`;

/**
 * What stands on the paint (a vent, a strip, a bus door and its windows) has other corners than the paint under it, so in a dent the paint, bent
 * a little less there, came through it, and so did one piece of trim through another. Each point of it is weighed as near (but for a centimeter) as where the line
 * of sight to it goes in through the side as that was before the dent: then all of it wins or loses as it did then, whatever its corners, and still
 * loses to the rim of the dent in front of it, which that line goes through no later. Of the trim only what does stand on the paint
 * (vehicleAssets.ts UNDER), of the glass only that of the sides.
 */
const STICK = /* glsl */ `
#ifdef DMG_GLASS
if (dRow > 0.5 && dot(dSunk, dSunk) > 1e-6 && abs(objectNormal.x) > 0.7 && abs(position.x) > 0.75 * texelFetch(tDent, ivec2(0, int(dRow) - 1), 0).y) {
#else
if (dRow > 0.5 && dot(dSunk, dSunk) > 1e-6 && abs(aPbr.z) < 0.01) {
#endif
  vec3 dOut = abs(objectNormal.x) >= abs(objectNormal.z) ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
  float dIn = dot(dSunk, dOut), dFar;
  #ifdef USE_INSTANCING
  dOut = mat3(instanceMatrix) * dOut;
  #endif
  dOut = normalize(mat3(modelViewMatrix) * dOut);
  dFar = dot(mvPosition.xyz, dOut);
  // (Seen nearly along the side that is very far off: no more than three times as far as it was pushed.)
  float near = min(mvPosition.z + clamp(-mvPosition.z * dIn / (abs(dFar) < 1e-3 ? 1e-3 : dFar) - 0.01, 0.0, 3.0 * length(dSunk)), -0.05);
  gl_Position.z = (projectionMatrix[2][2] * near + projectionMatrix[3][2]) * gl_Position.w / -near;
}
#if defined(DMG_LITE) && defined(DMG_DETAIL)
// On a phone, which has no HIDDEN of its own, the linings of the wheel arches count as 2 cm farther off in a dent: they showed through the paint as a dotted line.
if (dRow > 0.5 && aPbr.z < -0.01 && aPbr.z > -0.32 && position.y < texelFetch(tDent, ivec2(1, int(dRow) - 1), 0).x - 0.1) {
  float back = mvPosition.z - min(0.02, 2.0 * length(dSunk));
  gl_Position.z = (projectionMatrix[2][2] * back + projectionMatrix[3][2]) * gl_Position.w / -back;
}
#endif
`;

const FRAG_COLOR = /* glsl */ `
float dMetal = 0.0, dHole = 0.0, dShine = 1.0;
// How the sheet's relief rises to the next pixel on the right and to the one above (FRAG_NORMAL).
vec2 dSlope = vec2(0.0);
#if defined(DMG_DETAIL) && !defined(DMG_LITE)
// The lining and what else is hidden behind the paint of a side stands on a few big faces, whose corners are often out of a dent's reach: where
// the dent pushes the paint in past where such a face is drawn, it would come through as a black hole. So there, and up to 3 cm behind the paint, it is left out.
// (Only there: the floor and the seats, which are such faces too, show through the windows. Nor a ceiling or the top of a seat: hardly any dent reaches up there.)
if (vDmgI.x > 0.5) {
  int ry = int(vDmgI.x + 0.5) - 1;
  float si = sign(vDmgP.x);
  if ((vDmgI.y - dmgIn(vDmgP.xyz, ry)) * si > 0.004 && (abs(vDmgN.x) > 0.3 || vDmgP.y < texelFetch(tDent, ivec2(1, ry), 0).x + 0.05)
    && (vDmgP.x + vDmgI.y - dmgIn(vec3(si * vDmgI.z, vDmgP.yz), ry)) * si > vDmgI.z - 0.03) discard;
}
#endif
if (vDmgP.w > 0.001 || vDmgS.x + vDmgS.y + vDmgS.z + vDmgS.w + vDmgQ.x + vDmgB.x + abs(vDmgB.y) > 0.0) {
#ifdef DMG_GLASS
#ifndef DMG_LITE
  // Burnt out: the glass has slumped and fallen in.
  if (vDmgB.x > 0.5) discard;
#endif
  float gb = floor(vDmgS.z + 0.5), pq = floor(vDmgQ.x + 0.5);
  float pane = abs(vDmgN.z) > abs(vDmgN.x) ? (vDmgN.z > 0.0 ? 0.0 : 1.0) : (vDmgN.x > 0.0 ? 2.0 : 3.0);
  float st = mod(floor(gb / exp2(pane * 2.0)), 4.0);
  // A door that has come off takes its side's glass with it.
  if (pq > 0.5 && abs(vDmgN.x) > 0.6 && ((mod(pq, 2.0) > 0.5 && vDmgP.x > 0.0) || (mod(floor(pq / 2.0), 2.0) > 0.5 && vDmgP.x < 0.0))) st = 3.0;
#ifdef DMG_LITE
  // The far model has no cabin behind its glass: a pane that is out is the dark of the inside, one that is cracked a paler one.
  // Either way there are cracks in it, and of one that is out some pointed bits still stand, more of them low down.
  if (st > 0.5) {
    vec2 gp = pane < 1.5 ? vDmgP.xy : vDmgP.zy;
    vec3 wv = abs(fract(vec3(dot(gp, vec2(1.9, 0.8)), dot(gp, vec2(-1.3, 2.3)) + 0.3, dot(gp, vec2(3.1, 1.2)) + 0.6)) - 0.5);
    vec3 cw = abs(fract(wv.yzx * 3.0 + wv * 2.0) - 0.5);
    float px = length(fwidth(gp)), line = (1.0 - smoothstep(0.012, 0.04 + 10.0 * px, min(cw.x, min(cw.y, cw.z)))) * (0.35 + 0.65 * exp(-60.0 * px));
    vec3 craze = mix(diffuseColor.rgb, vec3(0.6, 0.64, 0.66), (st > 1.5 ? 0.5 : 0.28) + 0.36 * line);
    float gone = st > 1.5 && pane > 0.5 ? smoothstep(-0.02, 0.02 + 3.0 * px, wv.x + wv.y + wv.z - 0.6 + 2.4 * (vDmgP.y - vDmgB.y)) : 0.0;
    diffuseColor.rgb = mix(craze, diffuseColor.rgb * 0.16, gone);
    dShine = 1.0 - 0.8 * gone;
  }
#else
  if (st > 2.5) discard;
  if (vDmgS.w > 0.25) {
    if (vDmgS.w > 0.75) {
      // A lamp's cover, smashed: jagged bits left round the edge.
      vec4 cl = texture2D(tDmg, vDmgP.xy * 1.9 + vDmgP.z);
      if (cl.a > 0.3) discard;
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.5, vec3(0.6, 0.63, 0.65), cl.b * 0.5);
      dMetal = -cl.b * 0.5;
    }
  } else if (st > 0.5) {
    vec2 gp = pane < 1.5 ? vDmgP.xy : vDmgP.zy, cq = gp - vec2(vDmgQ.y, vDmgB.y);
    vec4 cr = texture2D(tDmg, (gp - vec2(0.15, 1.15)) * 0.55 + vec2(pane * 0.29, 0.0));
    if (st > 1.5 && pane > 0.5 && cr.a > 0.14) discard;
    float line;
    if (pane > 1.5) line = st > 1.5 ? max(cr.b, 0.6) : cr.b;
    else {
      // Laminated: a star from where the blow came through, rings across its rays, and still a window to see out of.
      float big = max(1.0, vDmgB.x * 10.0), cR = length(cq) / big, px = max(length(fwidth(gp)) / big, 0.0012), ang = atan(cq.y, cq.x) * 2.0690 + 0.22 * sin(cR * 13.0) + 0.1 * sin(cR * 31.0 + 1.7);
      float ray = floor(ang), off = abs(fract(ang) - 0.5) * cR * 0.4833, long1 = (st > 1.5 ? 0.75 : 0.42) * (0.45 + 0.55 * fract(sin(ray * 12.9898) * 43.7585));
      float star = (1.0 - smoothstep(0.0012, 0.0012 + px * 1.2, off)) * (1.0 - smoothstep(long1 * 0.75, long1, cR));
      float rr = cR * (1.0 + 0.09 * cos((fract(ang) - 0.5) * 6.2832)), at = floor(rr / 0.085), ring = abs(rr - (at + 0.5) * 0.085);
      float web = (1.0 - smoothstep(0.001, 0.001 + px * 1.2, ring)) * step(0.35 + 0.16 * at, fract(sin((ray + at * 7.0) * 78.233) * 43.7585) + (st > 1.5 ? 0.45 : 0.1));
      line = max(max(star, web * 0.8), 0.75 * (1.0 - smoothstep(0.02, 0.06, cR)));
      line = max(line, cr.b * (st > 1.5 ? 0.7 : 0.35) * (1.0 - smoothstep(0.25, st > 1.5 ? 1.0 : 0.5, cR)));
      // Thinner than a pixel, they are a haze.
      line = max(line * min(1.0, 0.0035 / px + 0.35), (st > 1.5 ? 0.16 : 0.05) * (1.0 - smoothstep(0.1, 0.7, cR)));
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.82, 0.84), line * 0.85);
    diffuseColor.a = max(diffuseColor.a, line);
    dMetal = -line;
  }
#endif
#else
  vec3 an = abs(vDmgN);
#ifndef DMG_LITE
  if (vDmgP.w > 0.001) {
    vec3 dPx = dFdx(vDmgP.xyz), dPy = dFdy(vDmgP.xyz);
    vec2 uvD, uvX, uvY;
    if (an.x > 0.6) { uvD = vDmgP.zy; uvX = dPx.zy; uvY = dPy.zy; } else if (an.y > 0.6) { uvD = vDmgP.xz; uvX = dPx.xz; uvY = dPy.xz; } else { uvD = vDmgP.xy; uvX = dPx.xy; uvY = dPy.xy; }
    uvD *= 0.6; uvX *= 0.6; uvY *= 0.6;
    float dRel = texture2D(tDmg, uvD, 1.6).r;
    diffuseColor.rgb *= 1.0 - vDmgP.w * (0.1 + 0.34 * (1.0 - dRel));
    // The slope is the sheet's own, from here to a texel or so along and up (of the copy that is read here: three pixels wide at this
    // bias, never finer than the sheet). Taken from pixel to pixel instead, it is the same for four pixels at a time, and what
    // shines showed it as small squares that swarmed as the car went by. Too far off to see, it is not asked for.
    float dStep = max(4.0 * sqrt(max(dot(uvX, uvX), dot(uvY, uvY))), 0.003);
    if (vDmgP.w > 0.01 && dStep < 0.09) {
      vec2 g = (vec2(texture2D(tDmg, uvD + vec2(dStep, 0.0), 1.6).r, texture2D(tDmg, uvD + vec2(0.0, dStep), 1.6).r) - dRel) * ((1.0 - smoothstep(0.045, 0.09, dStep)) / dStep);
      dSlope = vec2(dot(g, uvX), dot(g, uvY));
    }
  }
#else
  diffuseColor.rgb *= 1.0 - 0.26 * vDmgP.w;
#endif
  float dScr = vDmgN.x > 0.0 ? vDmgS.x : vDmgS.y;
  if (dScr > 0.0) {
    // A band at bumper and door-handle height, streaky, and patchier along the car than across it.
    float side = smoothstep(0.45, 0.75, an.x) * smoothstep(0.3, 0.42, vDmgP.y) * (1.0 - smoothstep(0.78, 0.95, vDmgP.y));
#ifndef DMG_LITE
    float sg = texture2D(tDmg, vec2(vDmgP.z * 0.3, vDmgP.y * 0.8)).g;
    // The sheet's relief drawn out forty times as long as it is high: long smears, the paint going first where they are brightest.
    float smear = texture2D(tDmg, vec2(vDmgP.z * 0.13 + 0.5, vDmgP.y * 5.2 + vDmgP.z * 0.04)).r;
    float bare = side * smoothstep(-0.22, 0.22, smear + 0.5 * sg - mix(1.05, 0.3, dScr));
    // Down to the primer, darker than a pale paint and paler than a dark one, so it shows on any car; and the bright steel of the gouges in it.
    float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(mix(0.3, 0.17, smoothstep(0.05, 0.2, lum))) * (0.6 + 0.6 * smear), 0.9 * bare);
    float steel = side * smoothstep(0.35 - dScr * 0.27, 0.5 - dScr * 0.27, sg);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.73, 0.75), steel);
    dMetal = max(0.35 * bare, steel);
#else
    // (No sheet here: waves of three lengths that never fall into step make the streaks, broken up along the car.)
    float wv = sin(vDmgP.y * 61.0 + 2.0 * sin(vDmgP.z * 1.7)) + sin(vDmgP.y * 113.0 + 1.6 * sin(vDmgP.z * 2.9 + 1.0)) + sin(vDmgP.y * 37.0 + 1.5 * sin(vDmgP.z * 1.1 + 2.0)) + 0.9 * sin(vDmgP.z * 5.3 + vDmgP.y * 47.0);
    float bare = side * smoothstep(-0.5, 0.5, 0.45 * wv + mix(-1.35, 0.8, dScr)), lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(mix(0.36, 0.2, smoothstep(0.05, 0.2, lum))) * (1.0 + 0.12 * wv), 0.9 * bare);
#endif
  }
#ifdef DMG_DETAIL
  if (vDmgS.w > 0.5) diffuseColor.rgb = diffuseColor.rgb * 0.15 + vec3(0.015);
#ifndef DMG_LITE
  // Burnt out: chrome, rubber, plastic and lenses all one soot, browned where the heat was worst.
  if (vDmgB.x > 0.5) {
    float bh = smoothstep(-0.2, 0.6, dmgN(vDmgP.xyz * 2.3) + 0.4 * (vDmgP.y - 0.8));
    diffuseColor.rgb = mix(vec3(0.016, 0.015, 0.014), vec3(0.13, 0.06, 0.028), bh * 0.6) * (0.75 + 0.25 * dmgN(vDmgP.xyz * 13.0));
  }
#endif
#endif
  // A bumper that has come off leaves the crash beam and its foam showing: dark, matte, no paint.
  if (vDmgB.y > 0.01) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.036, 0.04), vDmgB.y); dMetal = 0.0; }
#if defined(DMG_LITE) && !defined(DMG_DETAIL)
  // (A torn edge, in the paint alone: what stands in it, a grille or a plate, stays.)
  if (vDmgB.y < -0.5) {
    float px = fwidth(vDmgP.y) + 0.004, top = 0.47 + 0.09 * abs(fract(vDmgP.x * 2.3 + 0.2) - 0.5) + 0.05 * abs(fract(vDmgP.x * 7.1) - 0.5);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.036, 0.04), smoothstep(px, -px, vDmgP.y - top) * smoothstep(0.85, 0.87, abs(vDmgP.z) / max(vDmgQ.y, 0.1)));
  }
#endif
  // Parts that have come off (item 44): the hole they leave is the dark of the inside.
  if (vDmgQ.x > 0.5) {
    float uu = vDmgP.z / max(vDmgQ.y, 0.1), pq = floor(vDmgQ.x + 0.5);
    // The front door, cut out along its own seams (rowValues): how far inside its edge, in meters, the corners rounded. Above the foot
    // of the windows its front edge leans back with the windshield. The bent flange left round the hole is still a dull edge of paint.
    float up = max(0.0, vDmgQ.w - 1.0) * 0.6;
    vec2 di = vec2(min((1.0 - vDmgQ.z) * 0.55 - 1.2 * up, (1.0 + vDmgQ.z) * 0.55), min(vDmgQ.w, 1.5 - vDmgQ.w) * 0.6);
    float dIn = 0.07 - length(max(vec2(0.07) - di, vec2(0.0)));
#ifndef DMG_LITE
    dIn += 0.008 * dmgN(vec3(vDmgP.z * 14.0, vDmgP.y * 14.0, vDmgP.x * 3.0));
#endif
    // (Of the trim, what stands on the door goes with it whichever way it faces: the handle, the rub strip.)
#ifdef DMG_DETAIL
    bool onSide = an.x > 0.45 || abs(vDmgP.x) > 0.7;
#else
    bool onSide = an.x > 0.45;
#endif
    bool doorSide = onSide && ((mod(pq, 2.0) > 0.5 && vDmgP.x > 0.0) || (mod(floor(pq / 2.0), 2.0) > 0.5 && vDmgP.x < 0.0));
    bool lostDoor = doorSide && dIn > 0.03;
    if (doorSide && dIn > 0.0 && dIn <= 0.03) { diffuseColor.rgb *= 0.45; dMetal = 0.0; }
    bool lostHood = pq > 3.5 && vDmgN.y > 0.5 && uu > 0.26 && uu < 0.95 && vDmgP.y > 0.5;
    if (lostDoor || lostHood) { diffuseColor.rgb = vec3(0.022, 0.023, 0.027) * (0.7 + 0.6 * smoothstep(0.3, 1.2, vDmgP.y)); dMetal = 0.0; dHole = 1.0; }
  }
#endif
}
`;

/** The creases: the sheet's relief as a bump a centimeter or so deep, by its slope (dSlope, above), and a little of the flat facets of torn-straight metal. */
const FRAG_NORMAL = /* glsl */ `
if (vDmgP.w > 0.01) {
  vec3 dfx = dFdx(-vViewPosition), dfy = dFdy(-vViewPosition);
  vec3 r1 = cross(dfy, normal), r2 = cross(normal, dfx);
  float dDet = dot(dfx, r1);
  float dHs = 0.035 * min(1.0, vDmgP.w * 1.4);
  vec3 dGr = sign(dDet) * (dSlope.x * r1 + dSlope.y * r2) * dHs;
  float dLim = 0.8 * abs(dDet) / max(length(dGr), 1e-9);
  normal = normalize(max(abs(dDet), 1e-12) * normal - dGr * min(1.0, dLim));
  vec3 dfn = normalize(cross(dfx, dfy));
  normal = normalize(mix(normal, dfn, vDmgP.w * 0.2));
}
`;

const FRAG_LIGHT = /* glsl */ `
#ifndef DMG_GLASS
  roughnessFactor = mix(roughnessFactor, 0.42, dMetal);
  metalnessFactor = mix(metalnessFactor, 1.0, dMetal);
#ifndef DMG_LITE
  // Crumpled metal is a duller mirror than straight metal: a sharp one in every crease is a swarm of sparks as the car goes by.
  roughnessFactor = max(roughnessFactor, 0.2 * min(1.0, vDmgP.w * 2.0));
#endif
  if (vDmgB.x > 0.5) { roughnessFactor = 0.9; metalnessFactor = 0.1; }
  if (dHole > 0.5) { roughnessFactor = 0.95; metalnessFactor = 0.0; }
#else
  roughnessFactor = mix(roughnessFactor, 0.6, -dMetal);
#endif
`;

const FRAG_COAT = /* glsl */ `
#ifdef USE_CLEARCOAT
  material.clearcoat *= 1.0 - max(dMetal, 0.0);
  material.clearcoat *= (1.0 - max(vDmgB.y, 0.0)) * (1.0 - dHole);
  if (vDmgB.x > 0.5) material.clearcoat = 0.0;
  if (vDmgP.w > 0.01) clearcoatNormal = normalize(mix(clearcoatNormal, normal, min(1.0, vDmgP.w * 2.0)));
#ifndef DMG_LITE
  material.clearcoatRoughness = max(material.clearcoatRoughness, 0.28 * min(1.0, vDmgP.w * 2.0));
#endif
#endif
`;

/**
 * Give one of the shared car materials the damage: `part` says which (the body and its trim are displaced alike;
 * the trim also darkens broken lamps; glass cracks and shatters). `lite`: the phones' step, and the far model's glass (no
 * cabin behind it, so a broken pane is dark and not a hole). `dents` is the table of dentTex.ts. Chains onto what the
 * material already does, which must include the per-car number aDirt.
 */
export function damageShader(mat: THREE.Material, part: 'paint' | 'detail' | 'glass', lite: boolean, dents: { value: THREE.Texture }): void {
  // world/snowCover.ts hangs its own step on every material's getter: reading onBeforeCompile returns the material's
  // hook with the snow already chained on, and the setter chains it on again. Chain onto the material's own hook only.
  type Hook = (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => void;
  const own = (mat as unknown as { _obc?: Hook })._obc ?? mat.onBeforeCompile;
  const prev: Hook = (sh, r) => own.call(mat, sh, r);
  const key = mat.customProgramCacheKey.bind(mat);
  let uni: { value: THREE.Texture } | null = null;
  // (Phones never fetch the sheet.)
  if (!lite) { uni = { value: damageSheet() }; users.push(uni); }
  const def = '#define DMG_DENTS 4\n' + (part === 'glass' ? '#define DMG_GLASS\n' : part === 'detail' ? '#define DMG_DETAIL\n' : '') + (lite ? '#define DMG_LITE\n' : '');
  const vary = 'varying vec4 vDmgP;\nvarying vec4 vDmgS;\nvarying vec4 vDmgQ;\nvarying vec3 vDmgN;\nvarying vec2 vDmgB;\n' + (part === 'detail' && !lite ? 'varying vec3 vDmgI;\n' : '');
  // (A hole shines like nothing: the paint's own step, already in there, puts the sky's gloss on last of all.)
  mat.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    if (uni) sh.uniforms.tDmg = uni;
    sh.uniforms.tDent = dents;
    sh.vertexShader = def + 'uniform highp sampler2D tDent;\n' + vary + sh.vertexShader.replace('#include <project_vertex>', VERT + '#include <project_vertex>\n' + (part !== 'paint' ? STICK : ''));
    sh.fragmentShader = def + (lite ? '' : 'uniform sampler2D tDmg;\n') + vary + (lite ? '' : NOISE + '\n') + (part === 'detail' && !lite ? 'uniform highp sampler2D tDent;\n' + PUSH + '\n' : '') + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <clearcoat_normal_fragment_begin>', (lite ? '' : FRAG_NORMAL) + '#include <clearcoat_normal_fragment_begin>')
      .replace('#include <lights_physical_fragment>', FRAG_LIGHT + '#include <lights_physical_fragment>\n' + FRAG_COAT)
      .replace('#include <opaque_fragment>', (part !== 'glass' ? 'if (dHole > 0.5) outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;\n' : lite ? 'outgoingLight *= dShine;\n' : '') + '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => key() + (lite ? '-dmgl' : '-dmg');
  mat.needsUpdate = true;
}

// ── Parts in the road ────────────────────────────────────────────────────────

/** What a part hangs on while it still hangs, and gets its first push from: a car's pose and speed. */
export interface Anchor { x: number; y: number; z: number; h: number; vx: number; vz: number; /** Where its body is drawn, from there (crumple.ts). */ offX?: number; offZ?: number }

const BUMPER = 0, DOOR = 1, HOOD = 2, WHEEL = 3;
export interface Piece {
  i: number; live: boolean; rest: boolean; kind: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  h: number; spin: number; tilt: number; roll: number; tiltT: number; rollT: number; spinA: number;
  /** Extents in meters (a wheel: width, then its diameter twice). */
  sx: number; sy: number; sz: number;
  /** Seconds lived; seconds it is still held on its hinge, and how long it has been; and the hinge in the car's frame (+x left, +z forward). */
  t: number; hang: number; hangT: number; side: number; ax: number; ay: number; az: number; len: number;
  car: Anchor | null; kick: number;
  /** Not drawn yet: the car it is still seen on (crumple.ts), and how long that has been. It lives and falls all the same, so a crash comes out as it always did. */
  wait: Anchor | null; late: number; color: number;
}
/** Seconds a part lies in the road before it shrinks away, and how long the shrinking takes. */
export const LIFE = 30, FADE = 2.5;
export const MAX_PARTS = 24;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _ew = new THREE.Euler(0, 0, 0, 'YZX');
const _v = new THREE.Vector3(), _s = new THREE.Vector3();
const _c = new THREE.Color();
const HALF_PI = Math.PI / 2;

/** One kind of part: an instanced mesh and its slots (all made up front, so nothing is allocated while playing). */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  readonly pieces: Piece[] = [];
  private next = 0;
  alive = 0;
  /** False: the pieces of this pool are worked out as ever but nothing of them is drawn or sent to the video card (LooseParts). */
  private shown = true;
  /** The car the next piece is still seen on, or null: drawn at once. */
  wait: Anchor | null = null;
  show(on: boolean): void { this.shown = on; this.mesh.visible = on; }
  /** (gx, gy, gz): the dimensions of the unit geometry, which the instance scale is taken from. */
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, readonly cap: number, readonly gx: number, readonly gy: number, readonly gz: number, colored: boolean, shadows: boolean) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadows; this.mesh.receiveShadow = shadows;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const mesh = this.mesh;
    if (colored) {
      mesh.setColorAt(0, _c.setHex(0xffffff));
      flip.add(mesh.instanceColor!, (x) => { mesh.instanceColor = x as THREE.InstancedBufferAttribute; });
    }
    flip.add(mesh.instanceMatrix, (x) => { mesh.instanceMatrix = x as THREE.InstancedBufferAttribute; });
    for (let i = 0; i < cap; i++) {
      this.pieces.push({
        i, live: false, rest: true, kind: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, h: 0, spin: 0, tilt: 0, roll: 0, tiltT: 0, rollT: 0, spinA: 0,
        sx: 1, sy: 1, sz: 1, t: 0, hang: 0, hangT: 0, side: 1, ax: 0, ay: 0, az: 0, len: 1, car: null, kick: 0, wait: null, late: 0, color: 0xffffff,
      });
    }
    scene.add(mesh);
  }
  /** A free slot, or the oldest one's. */
  take(kind: number): Piece {
    let p: Piece | null = null;
    for (let i = 0; i < this.cap; i++) if (!this.pieces[i].live) { p = this.pieces[i]; break; }
    if (!p) { p = this.pieces[this.next++ % this.cap]; this.alive--; }
    this.alive++;
    p.live = true; p.rest = false; p.kind = kind; p.t = 0; p.hang = 0; p.hangT = 0; p.car = null; p.kick = 0; p.wait = this.wait; p.late = 0;
    p.vx = p.vy = p.vz = 0; p.spin = 0; p.tilt = p.roll = p.tiltT = p.rollT = p.spinA = 0; p.side = 1;
    if (p.i >= this.mesh.count) this.mesh.count = p.i + 1;
    return p;
  }
  paint(p: Piece, color: number): void {
    p.color = color;
    this.tint(p.i, color);
  }
  tint(i: number, color: number): void {
    if (!this.shown) return;
    if (!this.mesh.instanceColor) return;
    this.mesh.setColorAt(i, _c.setHex(color));
    this.mesh.instanceColor!.needsUpdate = true;
  }
  write(p: Piece, f: number): void {
    if (!this.shown) return;
    if (p.wait !== null) f = 0.0001;
    if (p.kind === WHEEL) _q.setFromEuler(_ew.set(p.spinA, p.h, p.roll)); else _q.setFromEuler(_e.set(-p.tilt, p.h, p.roll));
    _m.compose(_v.set(p.x, p.y, p.z), _q, _s.set(p.sx / this.gx * f, p.sy / this.gy * f, p.sz / this.gz * f));
    this.mesh.setMatrixAt(p.i, _m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  hide(p: Piece): void {
    if (!this.shown) return;
    _m.compose(_v.set(0, -200, 0), _q.identity(), _s.set(0.0001, 0.0001, 0.0001));
    this.mesh.setMatrixAt(p.i, _m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/**
 * Parts that came off a car (item 44): bumpers, doors, bonnets and wheels. A door or bonnet is held on its hinge a moment (it
 * swings open and flaps), then it and every bumper and wheel is thrown, bounces, slides and settles in the road, can be driven
 * through, and shrinks away after half a minute. At most MAX_PARTS at once (the oldest goes first); three instanced draws, and
 * nothing at all to do while none is out.
 */
export class LooseParts {
  private readonly bumpers: Pool;
  private readonly panels: Pool;
  readonly wheels: Pool;
  /** (fx/replay.ts reads and draws them.) */
  readonly pools: Pool[];

  /**
   * `worn`: whether a car is drawn without the bumper, door or bonnet it has lost. Where it is not (`?dmg=0`), a
   * second one in the road would be a double, so those are not drawn. They are still worked out exactly as before: they take
   * their turns at the random numbers that also pick which tyre bursts, and a crash must come out the same everywhere.
   */
  constructor(scene: THREE.Scene, shadows: boolean, private readonly worn = true) {
    // A bar the width of a car, curved round its ends, with a darker lower lip.
    // (Unit 7: wrapped harder round the corners and rounded top and bottom, so a hanging one reads as a moulding, not a plank.)
    const g = new THREE.BoxGeometry(1, 0.26, 0.16, 12, 4, 1);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i) / 0.13, z = pos.getZ(i);
      pos.setZ(i, (z > 0 ? z * (1 - 0.45 * y * y) : z) - x * x * 0.9 - Math.pow(Math.abs(x) * 2, 6) * 0.12);
    }
    g.computeVertexNormals();
    this.bumpers = new Pool(scene, g, new THREE.MeshStandardMaterial({ metalness: 0.35, roughness: 0.45 }), 8, 1, 0.26, 0.16, true, shadows);
    // A door or a bonnet: a plain slab in the car's own paint, sized per car.
    this.panels = new Pool(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ metalness: 0.35, roughness: 0.4 }), 12, 1, 1, 1, true, shadows);
    // A wheel that looks like the ones on the cars: a tyre with a rounded shoulder and a sidewall, and a dished alloy rim
    // with ten spokes (the gaps between them dark), axle along x. A turned profile: no more than a few hundred points, and
    // the four of them come from one geometry.
    const prof = [[0, -0.4], [0.1, -0.4], [0.14, -0.45], [0.3, -0.46], [0.33, -0.5], [0.36, -0.5], [0.44, -0.47], [0.49, -0.4], [0.5, -0.3],
      [0.5, 0.3], [0.49, 0.4], [0.44, 0.47], [0.36, 0.5], [0.33, 0.5], [0.3, 0.46], [0.14, 0.45], [0.1, 0.4], [0, 0.4]];
    const SEG = 40, w = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), SEG);
    w.rotateZ(HALF_PI);
    const wp = w.getAttribute('position') as THREE.BufferAttribute;
    const col = new Float32Array(wp.count * 3);
    for (let i = 0; i < wp.count; i++) {
      const seg = Math.floor(i / prof.length), pt = i % prof.length, r = prof[pt][0];
      // The rim is everything inside the tyre's inner edge; its face (between the hub and the lip) has the spokes.
      let k = r < 0.345 && pt !== 5 && pt !== 12 ? 0.62 : 0.07;
      if (k > 0.5 && r > 0.15 && r < 0.31 && (seg >> 1) % 2 === 1) k = 0.14;
      col[i * 3] = col[i * 3 + 1] = k; col[i * 3 + 2] = k * 1.03;
    }
    w.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.wheels = new Pool(scene, w, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.7 }), 4, 1, 1, 1, false, shadows);
    this.pools = [this.bumpers, this.panels, this.wheels];
    this.bumpers.show(worn); this.panels.show(worn);
  }

  /** How many parts are out (hanging or lying). */
  get alive(): number { return this.bumpers.alive + this.panels.alive + this.wheels.alive; }
  /** Every part out: kind (0 bumper, 1 door, 2 bonnet, 3 wheel), where, whether it still hangs on its car, whether it has settled and whether it is drawn. For tests. */
  list(): { kind: number; x: number; y: number; z: number; hang: boolean; rest: boolean; t: number; shown: boolean }[] {
    const out: { kind: number; x: number; y: number; z: number; hang: boolean; rest: boolean; t: number; shown: boolean }[] = [];
    for (const pl of this.pools) for (const p of pl.pieces) if (p.live) out.push({ kind: p.kind, x: p.x, y: p.y, z: p.z, hang: p.hang > 0, rest: p.rest, t: p.t, shown: this.worn || p.kind === WHEEL });
    return out;
  }

  /** The parts made next stay unseen until free() lets them go: their car is still drawn with them on. */
  waitFor(car: Anchor | null): void { for (const pl of this.pools) pl.wait = car; }
  /** What `car` has shed is off it in the picture too: `what` as DentResult.dropped. */
  free(car: Anchor, what: number): void {
    for (const pl of this.pools) for (const p of pl.pieces) {
      if (!p.live || p.wait !== car) continue;
      if (!(what & (p.kind === BUMPER ? 3 : p.kind === DOOR ? p.side > 0 ? DROP_DOOR_L : DROP_DOOR_R : p.kind === HOOD ? DROP_HOOD : -DROP_WHEEL))) continue;
      p.wait = null; p.late = p.t;
      if (p.hang > 0) this.pose(p); else pl.write(p, 1);
    }
  }

  /** A bumper off a car at (x, y, z) heading h: `front` says which end, w the car's width. */
  drop(x: number, y: number, z: number, h: number, front: boolean, hl: number, w: number, vx: number, vz: number, color: number, rand: () => number): void {
    const s = Math.sin(h), c = Math.cos(h), k = (front ? 1 : -1) * (hl - 0.1);
    const p = this.bumpers.take(BUMPER);
    p.x = x + s * k; p.y = y + 0.45; p.z = z + c * k;
    p.vx = vx * 0.6 + (rand() - 0.5) * 2; p.vy = 1.5 + rand() * 1.5; p.vz = vz * 0.6 + (rand() - 0.5) * 2;
    p.h = h + (front ? 0 : Math.PI); p.spin = (rand() - 0.5) * 6; p.tiltT = 1.45;
    p.sx = w * 0.95; p.sy = 0.26; p.sz = 0.16;
    this.bumpers.paint(p, color);
    this.bumpers.write(p, 1);
  }

  /** A door on its hinge: it swings open on the car for a moment, then falls. `left` is the driver's side (+x). */
  door(car: Anchor, left: boolean, hw: number, seam: readonly [number, number, number], belt: number, color: number, rand: () => number): void {
    const p = this.panels.take(DOOR);
    p.side = left ? 1 : -1; p.car = car;
    // As large as the hole it leaves (the shader), and hinged at its front seam.
    p.sx = 0.07; p.sy = Math.max(0.5, belt - seam[2]); p.sz = seam[0] - seam[1]; p.len = p.sz;
    p.ax = p.side * (hw + 0.01); p.ay = seam[2] + p.sy / 2; p.az = seam[0];
    p.hang = 0.9 + rand() * 0.5;
    this.panels.paint(p, color);
    this.pose(p);
  }

  /** The bonnet pops up on its hinge at the windscreen end, flaps, then flies off. */
  hood(car: Anchor, hl: number, hw: number, height: number, color: number, rand: () => number): void {
    const p = this.panels.take(HOOD);
    p.car = car;
    p.sx = 2 * hw * 0.8; p.sy = 0.05; p.sz = 0.69 * hl; p.len = p.sz;
    p.ax = 0; p.ay = height * 0.55; p.az = 0.26 * hl;
    p.hang = 0.7 + rand() * 0.4;
    this.panels.paint(p, color);
    this.pose(p);
  }

  /** A wheel that has come off at (lx, lz) of the car: it bounds away on its own, rolling, and falls over. */
  wheel(car: Anchor, lx: number, lz: number, r: number, w: number, rand: () => number): void {
    const s = Math.sin(car.h), c = Math.cos(car.h), p = this.wheels.take(WHEEL);
    p.x = car.x + lx * c + lz * s; p.y = car.y + r; p.z = car.z - lx * s + lz * c;
    const side = lx > 0 ? 1 : -1;
    p.side = side;
    p.vx = car.vx * 0.95 + c * side * (1 + rand() * 1.5); p.vz = car.vz * 0.95 - s * side * (1 + rand() * 1.5);
    p.vy = 2 + rand() * 2;
    p.h = Math.hypot(car.vx, car.vz) > 1 ? Math.atan2(p.vx, p.vz) : car.h;
    p.spinA = rand() * 6; p.sx = w; p.sy = p.sz = 2 * r;
    this.wheels.write(p, 1);
  }

  /** A part still on its hinge: drawn where its car's body is drawn, and swinging only since it was seen to come loose. */
  pose(p: Piece): void {
    const car = p.car!, x = car.offX ?? 0, z = car.offZ ?? 0;
    if (p.late > 0 || x !== 0 || z !== 0) {
      this.seat(p, p.hangT - p.late);
      p.x += x; p.z += z;
      this.panels.write(p, 1);
      this.seat(p, p.hangT);
    } else { this.seat(p, p.hangT); this.panels.write(p, 1); }
  }

  /** Where its car puts it `t` seconds after it came loose. */
  seat(p: Piece, t: number): void {
    const car = p.car!, s = Math.sin(car.h), c = Math.cos(car.h);
    const hx = car.x + p.ax * c + p.az * s, hy = car.y + p.ay, hz = car.z - p.ax * s + p.az * c;
    if (p.kind === DOOR) {
      // Swings outward about the hinge at its front edge, overshoots and rattles.
      const phi = 1.05 * (1 - Math.exp(-5 * t)) + 0.14 * Math.sin(9 * t) * Math.exp(-2 * t);
      const cp = Math.cos(phi), sp = Math.sin(phi);
      const fx = s * cp - p.side * c * sp, fz = c * cp + p.side * s * sp;
      p.x = hx - fx * p.len / 2; p.y = hy; p.z = hz - fz * p.len / 2;
      p.h = Math.atan2(fx, fz); p.tilt = 0; p.roll = 0;
    } else {
      // Hinged at the windscreen end, the front edge flung up.
      const th = 0.95 * (1 - Math.exp(-6 * t)) + 0.12 * Math.sin(11 * t) * Math.exp(-3 * t);
      p.x = hx + s * Math.cos(th) * p.len / 2; p.y = hy + Math.sin(th) * p.len / 2; p.z = hz + c * Math.cos(th) * p.len / 2;
      p.h = car.h; p.tilt = th; p.roll = 0;
    }
  }

  /** The hinge lets go. */
  private release(p: Piece, rand: () => number): void {
    const car = p.car!, s = Math.sin(car.h), c = Math.cos(car.h);
    p.hang = 0; p.car = null; p.rest = false;
    if (p.kind === DOOR) {
      p.vx = car.vx * 0.75 + c * p.side * (2 + rand() * 2); p.vz = car.vz * 0.75 - s * p.side * (2 + rand() * 2);
      p.vy = 2.5 + rand() * 1.5; p.spin = p.side * (1 + rand() * 2);
      p.tiltT = 0; p.rollT = (rand() < 0.7 ? 1 : -1) * HALF_PI;
    } else {
      p.vx = car.vx + s * 3; p.vz = car.vz + c * 3;
      p.vy = 5 + rand() * 2; p.spin = (rand() - 0.5) * 6;
      p.tiltT = 0.05; p.rollT = rand() < 0.5 ? 0 : Math.PI;
    }
  }

  /** A car at (x, z) heading h, speed (vx, vz), drives through whatever lies under it: the parts are kicked aside. */
  kick(x: number, z: number, h: number, hl: number, hw: number, vx: number, vz: number, rand: () => number): void {
    const sp = Math.hypot(vx, vz);
    if (sp < 1.5) return;
    const s = Math.sin(h), c = Math.cos(h);
    for (const pl of this.pools) {
      if (!pl.alive) continue;
      for (const p of pl.pieces) {
        if (!p.live || p.hang > 0 || p.kick > 0 || p.t > LIFE - FADE) continue;
        const dx = p.x - x, dz = p.z - z, lz = dx * s + dz * c, lx = dx * c - dz * s;
        if (Math.abs(lz) > hl + 0.2 || Math.abs(lx) > hw + 0.2) continue;
        p.rest = false; p.kick = 0.5;
        p.vx = vx * 1.05 + (rand() - 0.5) * 2 + c * lx * 1.5; p.vz = vz * 1.05 + (rand() - 0.5) * 2 - s * lx * 1.5;
        p.vy = 1.2 + sp * 0.12; p.spin += (rand() - 0.5) * 5;
      }
    }
  }

  update(dt: number, ground: (x: number, z: number) => number, rand: () => number = Math.random): void {
    for (const pl of this.pools) {
      if (!pl.alive) continue;
      for (const p of pl.pieces) {
        if (!p.live) continue;
        p.t += dt;
        // (Its car's fold is over long before this, unless the car has gone.)
        if (p.wait !== null && p.t > 0.8) { p.wait = null; p.late = p.t; }
        if (p.kick > 0) p.kick -= dt;
        if (p.hang > 0) {
          p.hangT += dt; p.hang -= dt;
          // (A car taken away or sunk under it lets go at once, or the panel hangs on the air where it was.)
          const gone = (p.car as { removed?: boolean; sunk?: boolean } | null);
          if (p.hang <= 0 || gone?.removed || gone?.sunk) this.release(p, rand); else { this.pose(p); continue; }
        }
        if (p.t > LIFE) { p.live = false; pl.alive--; pl.hide(p); continue; }
        const fading = p.t > LIFE - FADE;
        if (p.rest && !fading) continue;
        if (!p.rest) this.fall(p, dt, ground);
        pl.write(p, fading ? Math.max(0.0001, (LIFE - p.t) / FADE) : 1);
      }
    }
  }

  /** One step of a free part: gravity, the road, friction, and turning toward the way it lies. */
  private fall(p: Piece, dt: number, ground: (x: number, z: number) => number): void {
    p.vy -= 9.8 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    const wheel = p.kind === WHEEL, speed = Math.hypot(p.vx, p.vz);
    if (wheel) {
      // A wheel keeps rolling the way it is going, then wobbles over when it slows.
      if (speed > 0.5) p.h = Math.atan2(p.vx, p.vz);
      p.spinA += speed * dt / (p.sy / 2);
      p.rollT = speed > 2.2 ? 0 : p.side * HALF_PI;
    } else p.h += p.spin * dt;
    const rate = (wheel ? 1.6 : p.kind === BUMPER ? 2.5 : 4) * dt;
    p.tilt += Math.max(-rate, Math.min(rate, p.tiltT - p.tilt));
    p.roll += Math.max(-rate, Math.min(rate, p.rollT - p.roll));
    // How far the middle sits above the road in this attitude.
    _q.setFromEuler(wheel ? _ew.set(p.spinA, p.h, p.roll) : _e.set(-p.tilt, p.h, p.roll));
    const el = _m.makeRotationFromQuaternion(_q).elements;
    const off = wheel ? p.sy / 2 * Math.sqrt(Math.max(0, 1 - el[1] * el[1])) + p.sx / 2 * Math.abs(el[1])
      : 0.5 * (Math.abs(el[1]) * p.sx + Math.abs(el[5]) * p.sy + Math.abs(el[9]) * p.sz);
    const g = ground(p.x, p.z) + off + 0.01;
    let grounded = false;
    if (p.y < g) {
      p.y = g;
      if (Math.abs(p.vy) > 2) p.vy = -p.vy * (wheel ? 0.45 : 0.25); else { p.vy = 0; grounded = true; }
      const f = Math.exp(-(wheel ? (speed > 2.2 ? 0.3 : 3) : p.kind === BUMPER ? 6 : 4) * dt);
      p.vx *= f; p.vz *= f; p.spin *= f;
    }
    if (grounded && p.vx * p.vx + p.vz * p.vz < 0.01 && Math.abs(p.tilt - p.tiltT) < 0.02 && Math.abs(p.roll - p.rollT) < 0.02) p.rest = true;
  }

  clear(): void {
    for (const pl of this.pools) { for (const p of pl.pieces) if (p.live) { p.live = false; p.car = null; pl.hide(p); } pl.alive = 0; }
  }
}
