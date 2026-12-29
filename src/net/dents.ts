// The damage of every car, as the others see it: the real dents (ent/dents.ts), not broad ones made up from the four zones.
//
// Fetched when this player is playing and somebody else is in town (index.ts): not part of the opening download.
//
// - A car a player drives: its state frame has the eight bytes of ent/carDamage.ts pack() behind it, as since Nov 23, and now
//   and then the dents behind those (protocol.ts DENT_MARK): when they change, when the player changes cars, when somebody
//   arrives, and every REFRESH_MS. An older page reads the eight bytes and no further, and one that sends no dents
//   is shown with dents made up from its zones, as before.
// - A car nobody drives, or one of the traffic's: an Event of its own (protocol.ts, Dents). The host's cars from the host, a
//   car a mission or a job has standing about from its player, the derby's locals from whoever called it. When a car's
//   damage changes, and once more for somebody who has just arrived, those nearest a player first; EVENTS_PER_S in all.
//   (A parked car that is hit is one of the host's standing cars from that moment: cars.ts.)
//
// THE RULE (owner, Dec 22): damage that arrives here is only ever DRAWN. A car that this browser may one day drive keeps
// what counts for driving it apart (CarDamage.drive), so taking a dented car costs exactly what it did before.

import type { Game } from '../core/game';
import type { Vehicle } from '../core/api';
import { CarDamage, DAMAGE_BYTES, copyHurt, damageOf, pack, unpack } from '../ent/carDamage';
import { DENTS_MAX_BYTES, DENTS_UNKNOWN, dentsLength, readDents, writeDents } from '../ent/dentWire';
import { DENT_N, MAX_DENTS, foldZone } from '../ent/dents';
import { baseKind, type VehicleKind } from '../ent/vehicleSpecs';
import { FRAME_HEADER_BYTES, Frame, MAX_PLAYER_FRAME_BYTES, PlayerEvent, frameSender, makeFrame } from './protocol';
import type { Connection } from './conn';
import { INTERP_MS, type Remote } from './remote';
import type { SharedTraffic } from './shared';
import type { TownHeld } from './held';

// The event (Dec 24), 6 + 8 + 3 to 39 bytes: the damage of a car nobody in town is driving, drawn and nothing else.
//   0 kind  1 id  2 PlayerEvent.Dents  3 whose list u8 (DentCar; bit 7: it has happened just now, so show it happening)
//   4 the car's number in that list u16  6 ent/carDamage.ts pack(), 8 bytes  14 ent/dentWire.ts, up to 39 bytes
// A page that does not know code 30 hands it to the weapons code, which ignores codes it does not know: no new version.
export const DentCar = { /** The host's, by their number in the traffic frames. */ Traffic: 1, /** The sender's held cars, by slot. */ Held: 2, /** The locals in the sender's derby: their number, and above it (times 256) one more than their slot among the held cars, 0 without one. */ Derby: 3 } as const;
const DENT_CAR_HEAD = 6, DENT_NEWS = 0x80;
export function encodeDents(cls: number, car: number, news: boolean, bytes: Uint8Array, n: number): ArrayBuffer {
  const buf = makeFrame(Frame.Event, DENT_CAR_HEAD - FRAME_HEADER_BYTES + n), d = new DataView(buf);
  d.setUint8(2, PlayerEvent.Dents); d.setUint8(3, cls | (news ? DENT_NEWS : 0)); d.setUint16(4, car, true);
  new Uint8Array(buf, DENT_CAR_HEAD).set(bytes.subarray(0, n));
  return buf;
}
/** `bytes` is a copy; whether they are well formed is the reader's to see (dentsLength). */
export function decodeDents(buf: ArrayBuffer): { id: number; cls: number; news: boolean; car: number; bytes: Uint8Array } | null {
  if (buf.byteLength <= DENT_CAR_HEAD || buf.byteLength > MAX_PLAYER_FRAME_BYTES) return null;
  const d = new DataView(buf), c = d.getUint8(3), cls = c & ~DENT_NEWS;
  if (d.getUint8(0) !== Frame.Event || d.getUint8(2) !== PlayerEvent.Dents || cls < 1 || cls > 3) return null;
  return { id: d.getUint8(1), cls, news: c >= DENT_NEWS, car: d.getUint16(4, true), bytes: new Uint8Array(buf.slice(DENT_CAR_HEAD)) };
}

/** What of ent/vehicle.ts this needs. */
interface Cars { brace(v: Vehicle): void; showDamage(v: Vehicle, dropped: number, burst: number, was: ArrayLike<number>, at: number): void }
const EVENTS_PER_S = 4;
/** A car being dented goes again no sooner than this after the last time, ms. */
const AGAIN_MS = 400;
const REFRESH_MS = 2000;
/** Dents of a car that is not shown here (yet) are kept this long, ms: longer than the host waits to say again where a car stands (shared.ts, REFRESH_LEFT_MS and a little). */
const WAIT_MS = 10000;
/** A player's held car that has left its place here stays known this long, ms: it may be rolling on to where it is left to the town (cars.ts, ROLL_MS). */
const GONE_MS = 7000;
/** A car left to the town is the held one shown within this of there, or the one that went from within that. Meters. */
const NEAR = 5, ROLLED = 60;
/** Eight bytes of zones and parts, then the dents. */
const MAX = DAMAGE_BYTES + DENTS_MAX_BYTES;

type Hurt = Vehicle & { dmg: CarDamage | null; hurtAt: number; puppet: boolean };
/** A car dented this lately (game seconds) when it is first looked at was dented just now. */
const JUST_S = 0.5;
/** Dents of a car its driver got out of this lately may not have come yet as those of a standing one, ms. */
const JUST_LEFT_MS = 1500;

const _b = new Uint8Array(MAX), _v = new DataView(_b.buffer), _z = new Float32Array(4), _a = new Float32Array(MAX_DENTS * DENT_N);

/** All of a car's damage as it goes to the others, into _b. Returns how many bytes. */
function whole(d: CarDamage | null): number { pack(d, _v, 0); return DAMAGE_BYTES + writeDents(d, _b, DAMAGE_BYTES); }
const differs = (a: Uint8Array, b: Uint8Array, n: number): boolean => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return true; return false; };
/** Is it eight bytes and then dents, and nothing else? Whatever comes from another browser is asked this before it is read. */
const formed = (b: Uint8Array): boolean => b.length > DAMAGE_BYTES && dentsLength(b, DAMAGE_BYTES) === b.length - DAMAGE_BYTES;
/** Nothing wrong with it at all. */
const spotless = (b: Uint8Array): boolean => { for (let i = 0; i < DAMAGE_BYTES + 3; i++) if (b[i] !== 0 && !(i === DAMAGE_BYTES && b[i] === DENTS_UNKNOWN)) return false; return true; };

/** Whose, where in the list, and what was last said of one car. `gone`: when it was last there, if it is not now. */
interface Mine { gone: number; v: Vehicle; cls: number; car: number; sent: Uint8Array; n: number; at: number; era: number; news: boolean; due: boolean; far: number; seen: number }
/** `v`: the car it is on, `last` the one it was on last. `due`: when to put it there, 0 once done. */
interface Told { cls: number; from: number; car: number; b: Uint8Array; v: Vehicle | null; last: Vehicle | null; at: number; due: number; news: boolean }

export class TownDents {
  readonly stats = { sent: 0, bytesSent: 0, got: 0, bytesGot: 0, tails: 0, put: 0 };
  // Sending.
  private readonly mine = new Map<number, Mine>();
  /** Goes up when somebody new is seen in town (their first state frame: they are playing, and can take it in): then all is told once more. */
  private era = 1;
  private readonly seen = new Set<number>();
  private seq = 0;
  private readonly locals = new Set<Vehicle>();
  private readonly times = new Float64Array(EVENTS_PER_S).fill(-1e9);
  private lookAt = 0;
  // This player's own car.
  private ownV: Vehicle | null = null;
  private readonly own = new Uint8Array(DENTS_MAX_BYTES);
  private ownN = 0; private ownAt = 0; private newN = 0;
  // The others'.
  private readonly told = new Map<string, Told>();
  /** Dented held cars of the others' that are no longer in their lists. */
  private gone: { from: number; v: Vehicle; at: number }[] = [];
  private mode = '';

  constructor(private readonly game: Game, private readonly conn: Connection, private readonly remotes: Map<number, Remote>,
    private readonly shared: SharedTraffic, private readonly held: TownHeld) {}

  clear(): void { this.mine.clear(); this.told.clear(); this.seen.clear(); this.gone.length = 0; this.ownV = null; }

  // ── This player's own car (index.ts pump) ───────────────────────────────────

  /**
   * The dents of the car this player drives, to go behind its state frame: into `out` from `o`, returning how many bytes; 0
   * when there is nothing to say. `news`: they have changed, so a frame must go. `all`: somebody has just arrived.
   */
  news = false;
  tail(v: Vehicle, now: number, all: boolean, out: Uint8Array, o: number): number {
    const n = this.newN = writeDents(damageOf(v), out, o), a = this.own;
    this.news = v !== this.ownV || n !== this.ownN;
    for (let i = 0; i < n && !this.news; i++) this.news = a[i] !== out[o + i];
    // (A clean car says so once, when somebody gets into it, and not again.)
    const bare = n === 3 && out[o] % DENTS_UNKNOWN === 0 && out[o + 1] === 0 && out[o + 2] === 0;
    return this.news || all || (!bare && now - this.ownAt >= REFRESH_MS) ? n : 0;
  }
  /** That tail has gone. */
  tailSent(v: Vehicle, now: number, out: Uint8Array, o: number): void {
    this.ownV = v; this.ownN = this.newN; this.ownAt = now; this.stats.tails++;
    this.own.set(out.subarray(o, o + this.newN));
  }

  // ── Showing it ──────────────────────────────────────────────────────────────

  /**
   * Put damage that came from another browser on a car drawn here: `b` the eight bytes, then the dents. `news`: it has just
   * happened, so it folds here as it did there and what broke falls into the road; else the car is simply seen that way.
   */
  put(v: Vehicle, b: Uint8Array, news: boolean): void {
    const c = v as Hurt;
    if (!('dmg' in c) || !formed(b)) return;
    let d = c.dmg;
    const bare = spotless(b), vs = this.game.vehicles as unknown as Cars;
    if (d === null ? bare : whole(d) === b.length && !differs(_b, b, b.length)) return;
    this.stats.put++;
    if (bare && d !== null && (d.drive === null ? c.puppet : d.drive.clean())) { c.dmg = null; return; }
    if (news) vs.brace(v);
    if (d === null) d = c.dmg = new CarDamage();
    // Not another player's to drive for good: one of these may be this player's to take. What counts for that is what counted till now.
    if (!c.puppet && d.drive === null) copyHurt(d, d.drive = new CarDamage());
    const was = d.dents.own ? d.dents.n : 0, flat = d.tyres;
    _z.set(d.z); _a.set(d.dents.a);
    const dropped = unpack(d, new DataView(b.buffer, b.byteOffset, DAMAGE_BYTES), 0);
    readDents(d, b, DAMAGE_BYTES);
    if (news) vs.showDamage(v, dropped, d.tyres & ~flat & ~d.wheelOff, _z, d.dents.own ? deeper(d, was) : -2);
  }

  /**
   * The host is about to stand a car of that kind there, which player `r` has left to the town: its damage as it is shown here.
   * One a script of theirs has let go of has long been standing, or was never driven, so it is looked for among their held cars
   * first; else it is the car they have just got out of.
   */
  leftBy(r: Remote, kind: VehicleKind, x: number, z: number, now: number): CarDamage | null {
    const k = baseKind(kind), l = r.left;
    let best: Vehicle | null = null, m = NEAR;
    for (const v of this.held.list()) {
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < m && baseKind(v.spec.kind) === k && this.held.shownSlot(v)?.id === r.id) { m = d; best = v; }
    }
    if (best) {
      const d = damageOf(best);
      // (Whole, but they got out of one a moment ago: this is that one, and its dents are still on their way.)
      return d || !l || now - l.at > JUST_LEFT_MS ? d : r.leftDamage(kind, now);
    }
    m = ROLLED;
    for (const g of this.gone) {
      const d = Math.hypot(g.v.x - x, g.v.z - z);
      if (d < m && g.from === r.id && now - g.at < GONE_MS && baseKind(g.v.spec.kind) === k && !(l && l.at > g.at)) { m = d; best = g.v; }
    }
    return best ? damageOf(best) : r.leftDamage(kind, now);
  }

  /** The damage of a car another player has got out of, for the town's copy of it that this browser now stands there. */
  handOn(from: CarDamage | null, v: Vehicle): void {
    if (!from || !('dmg' in v) || from.clean()) return;
    whole(from);
    const d = (v as Hurt).dmg = new CarDamage();
    d.drive = new CarDamage();
    unpack(d, _v, 0);
    readDents(d, _b, DAMAGE_BYTES);
    // (From an older page only the zones came. Made dents of now, or the first knock it takes here would wipe them.)
    if (!d.dents.own) for (let i = 0; i < 4; i++) if (d.z[i] > 0) foldZone(d.dents, i, d.z[i], v.hl, v.hw);
  }

  // ── An event: a car nobody drives ───────────────────────────────────────────

  event(buf: ArrayBuffer, now: number): void {
    const m = decodeDents(buf), from = frameSender(buf);
    if (!m || !this.remotes.has(from) || !formed(m.bytes)) return;
    // The town's cars from its host alone; the other two are looked up among the sender's own.
    if (m.cls === DentCar.Traffic && (from !== this.conn.host || this.shared.mode !== 'guest')) return;
    this.stats.got++; this.stats.bytesGot += buf.byteLength;
    const key = `${m.cls}.${m.cls === DentCar.Traffic ? 0 : from}.${m.cls === DentCar.Derby ? m.car & 255 : m.car}`, old = this.told.get(key);
    // (What has just happened is shown when the car is shown there: as far in the past as everything else.)
    const t: Told = { cls: m.cls, from, car: m.car, b: m.bytes, v: old?.v ?? null, last: old?.last ?? null, at: now, due: 0, news: m.news || (!!old && old.due > now && old.news) };
    // (Nobody saw it happen to a car that is not shown here yet. A held one that is may be about to give its slot to another: held.ts
    // shows its lists as late as that, and these are the dents of whichever is there by then.)
    const here = this.find(t) !== null;
    if (!here) t.news = false;
    t.due = old && old.due > now ? old.due : t.news || (here && t.cls === DentCar.Held) ? now + INTERP_MS : now;
    this.told.set(key, t);
  }

  private find(t: Told): Vehicle | null {
    if (t.cls === DentCar.Traffic) return this.shared.carOf(t.car);
    if (t.cls === DentCar.Held) return this.held.shownAt(t.from, t.car);
    // A derby's local: as the derby draws it for who is in it, and as a held car for who drives past.
    return this.game.todo.derby.localCar(t.from, t.car & 255) ?? (t.car > 255 ? this.held.shownAt(t.from, (t.car >> 8) - 1) : null);
  }
  /** Is that held car of another player's a local in a derby this player is in, so drawn already (held.ts)? */
  inDerby(id: number, slot: number): boolean {
    for (const t of this.told.values()) if (t.cls === DentCar.Derby && t.from === id && t.car >> 8 === slot + 1 && this.game.todo.derby.localCar(id, t.car & 255)) return true;
    return false;
  }

  private show(now: number): void {
    for (const [k, t] of this.told) {
      if (t.cls !== DentCar.Traffic && !this.remotes.has(t.from)) { this.told.delete(k); continue; }
      const v = this.find(t), o = t.last;
      if (t.cls === DentCar.Held && t.v !== null && t.v !== v && damageOf(t.v)) {
        this.gone = this.gone.filter((g) => now - g.at < GONE_MS);
        this.gone.push({ from: t.from, v: t.v, at: now });
        if (t.due > now) t.v = null;
      }
      if (t.due > now) continue;
      if (v !== null && v === t.v && t.due === 0) continue;
      if (v === null) {
        // Gone, or not here yet.
        if (t.v !== null) { t.v = null; t.at = now; }
        // (One of a player's own that has left the list: whatever stands in that slot next is told of afresh.)
        if (now - t.at > WAIT_MS || (t.due === 0 && t.cls !== DentCar.Traffic)) this.told.delete(k);
        continue;
      }
      // The same car put here afresh (this player's own reset, a crew joined) is dented again; another one that has got its number is not.
      if (t.due === 0 && o !== null && v !== o && (v.spec.kind !== o.spec.kind || v.color !== o.color || (t.cls === DentCar.Traffic && Math.hypot(v.x - o.x, v.z - o.z) > 3))) { this.told.delete(k); continue; }
      this.put(v, t.b, t.news);
      t.v = t.last = v; t.at = now; t.due = 0; t.news = false;
    }
  }

  // ── The cars that are this browser's to speak for ───────────────────────────

  private readonly look = (cls: number, car: number, v: Vehicle): void => {
    const d = damageOf(v), key = cls * 65536 + (cls === DentCar.Derby ? car & 255 : car);
    let m = this.mine.get(key);
    if (m && (m.v !== v || m.gone || m.car !== car)) {
      // Another car under that number, or the same one back: the others must forget the last one's dents, or have forgotten them.
      m.v = v; m.car = car; m.gone = 0; m.news = false; m.era = 0;
    } else if (!m) {
      if (d === null) return;
      this.mine.set(key, m = { gone: 0, v, cls, car, sent: new Uint8Array(MAX), n: 0, at: -1e9, era: 0, news: this.game.time - (v as Hurt).hurtAt < JUST_S, due: false, far: 0, seen: 0 });
    }
    m.seen = this.seq;
    const n = whole(d), changed = n !== m.n || differs(_b, m.sent, n);
    if (changed && m.n > 0 && m.era > 0) m.news = true;
    // (Nothing was ever wrong with it, as far as anybody was told.)
    const nothing = spotless(_b) && (m.n === 0 || spotless(m.sent));
    m.due = !nothing && (changed || m.era !== this.era);
    if (!m.due) return;
    let far = 1e9;
    for (const r of this.remotes.values()) if (r.seen) far = Math.min(far, Math.hypot(r.x - v.x, r.z - v.z));
    m.far = far;
  };

  private send(now: number, company: boolean): void {
    const c = this.conn, times = this.times, seen = this.seen;
    if (c.status !== 'online' || this.remotes.size === 0) { this.mine.clear(); return; }
    // (The backup bills messages: there it goes only in one that is going anyway.)
    if (now - this.lookAt < 90 || (c.home !== 'main' && !company)) return;
    this.lookAt = now; this.seq++;
    for (const r of this.remotes.values()) if (r.seen && !seen.has(r.id)) { seen.add(r.id); this.era++; }
    for (const id of seen) if (!this.remotes.has(id)) seen.delete(id);
    if (this.shared.mode === 'host') this.shared.eachMine((car, v) => this.look(DentCar.Traffic, car, v));
    // (A derby's locals are held cars too: told of once, with their slot in that list.)
    const inTown = this.shared.town, locals = this.locals;
    locals.clear();
    this.game.todo.derby.eachLocal((n, v) => { locals.add(v); this.look(DentCar.Derby, n | (inTown ? this.held.slotOf(v) + 1 & 255 : 0) << 8, v); });
    if (inTown) this.held.eachMine((car, v) => { if (!locals.has(v)) this.look(DentCar.Held, car, v); });
    for (const [k, m] of this.mine) if (m.seen !== this.seq) {
      // A dented one of this player's own that has gone is kept in mind a while: a whole one in its slot is news to the others.
      m.due = false; m.gone ||= now;
      if (m.cls !== DentCar.Held || now - m.gone > WAIT_MS + 2000 || spotless(m.sent)) this.mine.delete(k);
    }
    while (now - times[0] >= 1000) {
      // What has just happened first, the one that has waited longest; then what somebody who has arrived must be told, the nearest first.
      let best: Mine | null = null, rank = Infinity;
      for (const m of this.mine.values()) {
        if (!m.due || now - m.at < AGAIN_MS) continue;
        const r = m.news ? m.at - 1e12 : m.far;
        if (r < rank) { rank = r; best = m; }
      }
      if (!best) return;
      const n = whole(damageOf(best.v)), f = encodeDents(best.cls, best.car, best.news, _b, n);
      if (!c.send(f)) return;
      best.sent.set(_b); best.n = n; best.at = now; best.era = this.era; best.due = false; best.news = false;
      times.copyWithin(0, 1); times[EVENTS_PER_S - 1] = now;
      this.stats.sent++; this.stats.bytesSent += f.byteLength;
    }
  }

  /** Once a frame, when everything has been placed and the traffic frame has gone. `company`: a state frame goes with this frame's message. */
  update(now: number, company: boolean): void {
    if (this.mode !== this.shared.mode) {
      // The cars have changed hands: those told of by the last host are this browser's own now, or nobody's.
      const was = this.mode;
      this.mode = this.shared.mode;
      if (was === 'guest') for (const [k, t] of this.told) if (t.cls === DentCar.Traffic) this.told.delete(k);
      if (was === 'host') for (const [k, m] of this.mine) if (m.cls === DentCar.Traffic) this.mine.delete(k);
    }
    if (this.told.size) this.show(now);
    this.send(now, company);
  }

  info(): Record<string, unknown> { return { ...this.stats, mine: this.mine.size, told: this.told.size }; }
}

/** The dent that has grown most since `_a` (of which `was` counted), or -1. */
function deeper(d: CarDamage, was: number): number {
  const a = d.dents.a;
  let at = -1, most = 0.005;
  for (let i = 0; i < d.dents.n; i++) {
    const o = i * DENT_N, same = i < was && Math.abs(a[o] - _a[o]) + Math.abs(a[o + 1] - _a[o + 1]) < 0.6 && a[o + 2] * _a[o + 2] + a[o + 3] * _a[o + 3] > 0.8;
    const g = a[o + 5] - (same ? _a[o + 5] : 0);
    if (g > most) { most = g; at = i; }
  }
  return at;
}
