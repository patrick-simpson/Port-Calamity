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
import { DentCar, encodeDents, decodeDents, frameSender } from './protocol';
import type { Connection } from './conn';
import { INTERP_MS, type Remote } from './remote';
import type { SharedTraffic } from './shared';
import type { TownHeld } from './held';

/** What of ent/vehicle.ts this needs. */
interface Cars { brace(v: Vehicle): void; showDamage(v: Vehicle, dropped: number, burst: number, was: ArrayLike<number>, at: number): void }
const EVENTS_PER_S = 4;
/** A car being dented goes again no sooner than this after the last time, ms. */
const AGAIN_MS = 400;
const REFRESH_MS = 2000;
/** Dents of a car that is not shown here (yet) are kept this long, ms. */
const WAIT_MS = 6000;
/** Eight bytes of zones and parts, then the dents. */
const MAX = DAMAGE_BYTES + DENTS_MAX_BYTES;

type Hurt = Vehicle & { dmg: CarDamage | null; hurtAt: number; puppet: boolean };
/** A car dented this lately (game seconds) when it is first looked at was dented just now. */
const JUST_S = 0.5;

const _b = new Uint8Array(MAX), _v = new DataView(_b.buffer), _z = new Float32Array(4), _a = new Float32Array(MAX_DENTS * DENT_N);

/** All of a car's damage as it goes to the others, into _b. Returns how many bytes. */
function whole(d: CarDamage | null): number { pack(d, _v, 0); return DAMAGE_BYTES + writeDents(d, _b, DAMAGE_BYTES); }
const differs = (a: Uint8Array, b: Uint8Array, n: number): boolean => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return true; return false; };
/** Nothing wrong with it at all. */
const spotless = (b: Uint8Array): boolean => { for (let i = 0; i < DAMAGE_BYTES + 3; i++) if (b[i] !== 0 && !(i === DAMAGE_BYTES && b[i] === DENTS_UNKNOWN)) return false; return true; };

/** Whose, where in the list, and what was last said of one car. */
interface Mine { v: Vehicle; cls: number; car: number; sent: Uint8Array; n: number; at: number; era: number; news: boolean; due: boolean; far: number; seen: number }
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
  private readonly times = new Float64Array(EVENTS_PER_S).fill(-1e9);
  private lookAt = 0;
  // This player's own car.
  private ownV: Vehicle | null = null;
  private readonly own = new Uint8Array(DENTS_MAX_BYTES);
  private ownN = 0; private ownAt = 0; private newN = 0;
  // The others'.
  private readonly told = new Map<string, Told>();
  private mode = '';

  constructor(private readonly game: Game, private readonly conn: Connection, private readonly remotes: Map<number, Remote>,
    private readonly shared: SharedTraffic, private readonly held: TownHeld) {}

  clear(): void { this.mine.clear(); this.told.clear(); this.seen.clear(); this.ownV = null; }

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
    if (!('dmg' in c)) return;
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
    if (!m || !this.remotes.has(from) || m.bytes.length < DAMAGE_BYTES || dentsLength(m.bytes, DAMAGE_BYTES) !== m.bytes.length - DAMAGE_BYTES) return;
    // The town's cars from its host alone; the other two are looked up among the sender's own.
    if (m.cls === DentCar.Traffic && (from !== this.conn.host || this.shared.mode !== 'guest')) return;
    this.stats.got++; this.stats.bytesGot += buf.byteLength;
    const key = `${m.cls}.${m.cls === DentCar.Traffic ? 0 : from}.${m.car}`, old = this.told.get(key);
    // (What has just happened is shown when the car is shown there: as far in the past as everything else.)
    const t: Told = { cls: m.cls, from, car: m.car, b: m.bytes, v: old?.v ?? null, last: old?.last ?? null, at: now, due: 0, news: m.news || (!!old && old.due > now && old.news) };
    t.due = old && old.due > now ? old.due : t.news ? now + INTERP_MS : now;
    // (Nobody saw it happen to a car that is not shown here yet.)
    if (t.news && this.find(t) === null) t.news = false;
    this.told.set(key, t);
  }

  private find(t: Told): Vehicle | null {
    if (t.cls === DentCar.Traffic) return this.shared.carOf(t.car);
    if (t.cls === DentCar.Held) return this.held.shownAt(t.from, t.car);
    return this.game.todo.derby.localCar(t.from, t.car);
  }

  private show(now: number): void {
    for (const [k, t] of this.told) {
      if (t.cls !== DentCar.Traffic && !this.remotes.has(t.from)) { this.told.delete(k); continue; }
      if (t.due > now) continue;
      const v = this.find(t), o = t.last;
      if (v !== null && v === t.v && t.due === 0) continue;
      if (v === null) {
        // Gone, or not here yet.
        if (t.v !== null) { t.v = null; t.at = now; }
        if (now - t.at > WAIT_MS) this.told.delete(k);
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
    const d = damageOf(v), key = cls * 1000 + car;
    let m = this.mine.get(key);
    if (m && m.v !== v) {
      // Another car under that number: the others must forget the last one's dents.
      m.v = v; m.news = false; m.era = 0;
    } else if (!m) {
      if (d === null) return;
      this.mine.set(key, m = { v, cls, car, sent: new Uint8Array(MAX), n: 0, at: -1e9, era: 0, news: this.game.time - (v as Hurt).hurtAt < JUST_S, due: false, far: 0, seen: 0 });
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
    if (this.shared.town) this.held.eachMine((car, v) => this.look(DentCar.Held, car, v));
    this.game.todo.derby.eachLocal((car, v) => this.look(DentCar.Derby, car, v));
    for (const [k, m] of this.mine) if (m.seen !== this.seq) this.mine.delete(k);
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
