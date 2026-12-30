// Doreen's list: a fetch job against the clock on the sales floor of Pardon's (the things, the places and the walking
// distances are world/pardonsFetch.ts; the store is world/pardonsStore.ts).
//
//   the desk   Doreen stands behind the service desk inside the first door, a sign over her and a ring to stand in. On foot, G.
//   the list   3 things, then 5 in five departments, then 8, one from each. Filling one moves you up, running out does not move
//              you down, and leaving the store starts you at 3 again. The things and their places are new every time.
//   the hunt   the strip names one thing at a time, its department (the signs hang from the ceiling) and where in the store that
//              is; the slip by the clock says cold to hot by the walk that is left, round the shelves. Close to it the strip says
//              what it is lying on and a red tag shows. Walk up to it and it goes in the cart: no button, so it cannot be taken
//              for Pardon's Finds (gold star, F).
//   the clock  worked out from the walk itself: the shortest round at an easy 3.2 m/s, and time to look for each thing, then
//              cut (`tight`), a little for the short list and more for the long one. A quarter more on a touch screen. Kid mode is
//              not cut but gets two thirds more, and the first time it runs out Doreen stops it once.
//   the money  a base by length and up to 40% more for time left, less each time as with every job. Losing costs nothing.
//
// Everything is this browser's own: nothing of it goes to the town. Away from the store it is one distance check a frame.

import * as THREE from 'three';
import type { Game } from '../core/game';
import type { Person } from '../core/api';
import { kid } from '../core/kid';
import { money } from '../core/util';
import { progress } from '../world/progress';
import { PD } from '../world/pardonsSite';
import { pardonsStore } from '../world/pardonsStore';
import { bakedLight } from '../world/pardonsStock';
import { activeFinds } from '../world/pardonsFinds';
import { DEPTS, Floor, GOODS, goodGeometry, put, type Place } from '../world/pardonsFetch';
import type { Blip } from '../ui/hud';
import { taper } from './activities';
import { save } from './save';
import { clock, type Markers } from './script';

/** The ring at the desk, Doreen behind it (to one side, or whoever stands in the ring would hide her) and the sign, store frame. */
const MARK = { x: 3.8, z: -4.5 }, CLERK = { x: 5.25, z: -7.05 }, SIGN = 4.5;
export const SIZES = [
  { name: 'short list', n: 3, cash: 45, points: 8, look: 12, tight: 0.75 },
  { name: 'regular list', n: 5, cash: 100, points: 16, look: 11, tight: 0.65 },
  { name: 'long list', n: 8, cash: 190, points: 30, look: 10, tight: 0.6 },
] as const;
const ASK = SIZES.map((s) => `[G] Take Doreen's ${s.name}: ${s.n} things`);
/** The short list keeps to the departments nearer the doors and the ones with something to see. */
const SHORT = [0, 2, 4, 5, 6];
const PACE = 3.2, BONUS = 0.4, AWAY = 8, GRACE = 45;
const HEAT = ['Hot', 'Warm', 'Cool', 'Cold'] as const, HEAT_AT = [7, 16, 30, Infinity];
/** The cart: straight on, then further and further round to one side and the other. */
const SWING = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1, 2.7, -2.7];

const TAKE = [
  ['Three things. They were here yesterday.', 'Three things. I would go, but I am leaning.', 'Three things. Someone is paying cash for this.'],
  ['Five things, five departments. My knees have retired.', 'Five. The signs are on the ceiling. We ran out of floor.', 'Five things. Nobody asked what for.'],
  ['Eight. One from every department. Wear the good shoes.', 'Eight things. The last person is still in Flooring.', 'Eight. If you pass yourself, wave.'],
];
const DONE = ['Every one of them. I had money on you getting lost.', 'All of it. I will act like I found it.', 'That was quick. The customer left anyway.', 'Well, look at you. Do not tell the manager it can be done.'];
const LATE = ['Time. I sold them a candle instead.', 'Time. The customer has moved on. So should we.', 'Time. Leave it all. Somebody will buy it there.'];
const LATE_KID = ['Time! That was close. Want to go again?', 'Time! Good hunting, though. I have another list.'];
const EARLY = 'Changed your mind? The list has not.';

interface Item { good: number; at: Place; stand: [number, number]; field: Uint16Array; got: boolean; close: boolean; walk: number; mesh: THREE.Mesh; tag: THREE.Sprite; reach: number }
interface Run { size: number; items: Item[]; got: number; left: number; total: number; t: number; tour: number; away: number; graced: boolean; sure: number; target: Item | null; since: number; heat: number }

export class Fetch {
  prompt: string | null = null;
  run: Run | null = null;
  /** The next list's length (0 to 2). */
  size = 0;
  /** What the last list came to, for the tests. */
  last: { won: boolean; size: number; cash: number; secs: number; best: boolean } | null = null;

  private readonly root = new THREE.Group();
  private readonly rig = new THREE.Group();
  private built = false;
  private clerk: Person | null = null;
  private floor: Floor | null = null;
  private readonly fields: Uint16Array[] = [];
  private home: Uint16Array | null = null;
  private mat: THREE.MeshBasicMaterial | null = null;
  private readonly tagMat: THREE.SpriteMaterial[] = [];
  private readonly recent: number[] = [];
  private lines = 0;
  private scanT = 0; private strip = ''; private slip = '';
  private shownS = -1; private shownClock = '';
  private side = 0; private sideTo = 0; private sideT = 0;
  private readonly pt = { x: 0, z: 0 };
  private readonly mark = { x: PD.XE - MARK.x, z: PD.ZF - MARK.z };
  private panel: HTMLDivElement | null = null;

  constructor(private readonly game: Game, private readonly markers: Markers, private readonly free: () => boolean, private readonly setBusy: (id: string | null) => void) {
    this.root.name = 'doreens-list';
    game.on('booked', () => this.stop('The list is off. The Harbor Patrol has one of its own.'));
  }

  // ── The desk ───────────────────────────────────────────────────────────────

  /** Doreen's sign and the cart, once, when the store has been stocked. */
  private build(stock: THREE.Object3D): void {
    this.built = true;
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
    const c = cv.getContext('2d') as CanvasRenderingContext2D;
    c.fillStyle = '#b3202a'; c.fillRect(0, 0, 512, 128);
    c.strokeStyle = '#f6efdc'; c.lineWidth = 5; c.strokeRect(8, 8, 496, 112);
    c.fillStyle = '#f6efdc'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 58px "Arial Black", Arial, sans-serif'; c.fillText('DOREEN’S LIST', 256, 50, 470);
    c.font = '600 27px Arial, sans-serif'; c.fillText('You fetch. She times. Cash paid.', 256, 98, 470);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.625), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
    sign.position.set(SIGN, 2.72, -5.98);
    const back = sign.clone(); back.rotation.y = Math.PI; back.position.z -= 0.02;
    const wire = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.3, 0.012), new THREE.MeshBasicMaterial({ color: 0x5a5a58, fog: false }));
    const wires = [-1.1, 1.1].map((dx) => { const w = wire.clone(); w.position.set(SIGN + dx, 3.17, -5.99); return w; });
    this.root.add(sign, back, ...wires);
    this.mat = bakedLight(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), 'obj');
    const cart = pardonsStore?.goods?.cart();
    if (cart) this.rig.add(cart);
    this.rig.visible = false;
    this.root.add(this.rig);
    stock.add(this.root);
  }

  private tagFor(i: number): THREE.SpriteMaterial {
    if (!this.tagMat[i]) {
      let map = this.tagMat[0]?.map ?? null;
      if (!map) {
        // A red price tag: nothing like the finds' gold star.
        const cv = document.createElement('canvas'); cv.width = cv.height = 96;
        const c = cv.getContext('2d') as CanvasRenderingContext2D;
        c.fillStyle = '#d3222a'; c.strokeStyle = '#ffffff'; c.lineWidth = 5;
        c.beginPath(); c.moveTo(48, 90); c.lineTo(32, 70); c.lineTo(8, 70); c.lineTo(8, 14); c.lineTo(88, 14); c.lineTo(88, 70); c.lineTo(64, 70); c.closePath(); c.fill(); c.stroke();
        c.fillStyle = '#ffffff'; c.font = '900 31px "Arial Black", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('LIST', 48, 43, 70);
        map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
      }
      this.tagMat[i] = new THREE.SpriteMaterial({ map, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false });
    }
    return this.tagMat[i];
  }

  private showClerk(on: boolean): void {
    let c = this.clerk;
    if (!on) { if (c) c.visible = false; return; }
    if (c && !(c.health > 0)) { this.game.people.remove(c); c = this.clerk = null; }
    if (!c) {
      c = this.clerk = this.game.people.spawn(PD.XE - CLERK.x, PD.ZF - CLERK.z, Math.PI, { skin: 0xd9a27e, hair: 0xc9c4bb, top: 0xb3202a, bottom: 0x2b3038, shoes: 0x1c1c1e, hat: null, height: 0.96, build: 1.08 });
      c.y = pardonsStore?.floorY ?? c.y; c.pose = 'stand';
    }
    const p = this.game.player;
    c.visible = true;
    c.x = PD.XE - CLERK.x; c.z = PD.ZF - CLERK.z;
    // She keeps an eye on whoever is near, and otherwise on the doors.
    c.h = Math.hypot(p.x - c.x, p.z - c.z) < 7 ? Math.atan2(p.x - c.x, p.z - c.z) : Math.PI;
  }

  // ── A list ─────────────────────────────────────────────────────────────────

  private start(): boolean {
    const g = this.game, st = pardonsStore, L = st?.goods?.layout;
    if (!st || !L) return false;
    this.floor ??= new Floor(g.col, st.floorY);
    if (!this.home) { this.home = new Uint16Array(Floor.SIZE); this.floor.from(MARK.x, MARK.z, this.home); }
    const size = this.size, S = SIZES[size], r = Math.random;
    const pool = size === 0 ? SHORT.slice() : DEPTS.map((_, i) => i), items: Item[] = [];
    while (items.length < S.n && pool.length) {
      const dept = pool.splice(Math.floor(r() * pool.length), 1)[0], it = this.place(dept, items.length, L, r);
      if (it) items.push(it);
    }
    if (items.length < 2) { for (const it of items) this.unplace(it); g.hud.toast('Doreen has lost the list. Try her again.', 4); return false; }
    // The shortest round, near enough: always the nearest thing next, and back to the desk.
    let tour = 0, x = MARK.x, z = MARK.z;
    for (const left = items.slice(); left.length;) {
      let k = 0, bd = Infinity;
      for (let i = 0; i < left.length; i++) { const d = this.floor.walk(left[i].field, x, z); if (d < bd) { bd = d; k = i; } }
      tour += bd; [x, z] = left[k].stand; left.splice(k, 1);
    }
    tour += this.floor.walk(this.home, x, z);
    const ease = (g.input.touch ? 1.25 : 1) * (kid.on ? 1.65 : S.tight);
    const total = Math.ceil((tour / PACE + items.length * S.look + 12) * ease / 5) * 5;
    this.run = { size, items, got: 0, left: total, total, t: 0, tour, away: 0, graced: false, sure: 0, target: null, since: 0, heat: -1 };
    this.setBusy('fetch');
    this.scanT = 0; this.side = this.sideTo = 0; this.strip = this.slip = '';
    this.rig.visible = true;
    g.hud.hideKeys();
    this.say(TAKE[size], 5);
    if (save.count('fetch') < 2) g.hud.toast('Walk right up to a thing and it goes in the cart. The department signs hang from the ceiling.', 7);
    this.drawPanel();
    return true;
  }

  private place(dept: number, n: number, L: Parameters<typeof put>[1], r: () => number): Item | null {
    let goods: number[] = [];
    for (let i = 0; i < GOODS.length; i++) if (GOODS[i].dept === dept) goods.push(i);
    const fresh = goods.filter((i) => !this.recent.includes(i));
    if (fresh.length) goods = fresh;
    const good = goods[Math.floor(r() * goods.length)];
    const field = this.fields[n] ??= new Uint16Array(Floor.SIZE), fl = this.floor as Floor;
    for (let tries = 0; tries < 60; tries++) {
      const at = put(dept, L, r);
      // Clear of today's Finds, so there is never one thing with two marks on it.
      if (activeFinds?.placed.some((f) => Math.hypot(f.spot.x - at.x, f.spot.z - at.z) < 3)) continue;
      const stand = fl.from(at.x, at.z, field);
      if (!stand || !Number.isFinite(fl.walk(field, MARK.x, MARK.z))) continue;
      const geo = goodGeometry(good), b = geo.boundingSphere as THREE.Sphere;
      const mesh = new THREE.Mesh(geo, this.mat as THREE.Material);
      mesh.position.set(at.x, at.y + 0.01, at.z); mesh.rotation.y = at.rot; mesh.name = 'fetch-' + good;
      const tag = new THREE.Sprite(this.tagFor(n));
      tag.position.set(at.x, at.y + b.center.y + b.radius + 0.16, at.z); tag.scale.setScalar(0.36); tag.visible = false; tag.renderOrder = 6;
      this.root.add(mesh, tag);
      this.recent.push(good); if (this.recent.length > 11) this.recent.shift();
      return { good, at, stand, field, got: false, close: false, walk: 999, mesh, tag, reach: Math.max(1.5, Math.hypot(stand[0] - at.x, stand[1] - at.z) + 0.45) };
    }
    return null;
  }

  private unplace(it: Item): void { it.mesh.removeFromParent(); it.tag.removeFromParent(); }

  private pick(it: Item): void {
    const r = this.run as Run, i = r.got++;
    it.got = true; it.tag.visible = false;
    // Into the cart, in two layers of four.
    it.mesh.removeFromParent();
    it.mesh.position.set(i % 4 < 2 ? 0.2 : -0.14, 0.5 + (i > 3 ? 0.24 : 0), i % 2 ? 0.12 : -0.12);
    it.mesh.rotation.set(0, i * 1.3, 0); it.mesh.scale.setScalar(0.62);
    this.rig.add(it.mesh);
    r.target = null; this.scanT = 0;
    this.game.input.rumble(0.25);
    this.drawPanel();
  }

  /** The list is over: everything it put out goes, and the floor is free for the next job. */
  private clear(): void {
    const r = this.run;
    if (!r) return;
    this.run = null;
    for (const it of r.items) this.unplace(it);
    this.rig.visible = false;
    this.game.hud.objective(null); this.game.hud.timer(null);
    this.drawPanel();
    this.setBusy(null);
  }

  /** Called off, by the player or by events. It costs nothing. */
  stop(why?: string): void {
    if (!this.run) return;
    this.clear();
    if (why) this.game.hud.toast(why, 5);
  }

  private win(): void {
    const g = this.game, r = this.run as Run, S = SIZES[r.size], n = r.items.length / S.n;
    const k = taper(save.count('fetch')), cash = Math.round(S.cash * n * (1 + BONUS * r.left / r.total) * k.cash), pts = Math.max(1, Math.round(S.points * n * k.points));
    const secs = Math.round(r.t * 10) / 10;
    // (A list that came up short for want of room is paid, but is no record.)
    const had = save.data.best['fetch.' + r.size] !== undefined, best = n === 1 && save.record('fetch.' + r.size, secs, true);
    save.bump('fetch');
    g.player.money += cash; save.credit(cash); save.data.stats.earned += cash;
    progress.add(pts);
    this.last = { won: true, size: r.size, cash, secs, best };
    this.size = Math.min(2, r.size + 1);
    const spare = clock(Math.floor(r.left));
    this.clear();
    g.hud.stamp('LIST FILLED', `${money(cash)} · ${spare} to spare${best && had ? ' · your fastest' : ''}`);
    this.say(DONE, 5);
  }

  private lose(): void {
    const r = this.run as Run;
    this.last = { won: false, size: r.size, cash: 0, secs: r.t, best: false };
    const got = r.got, n = r.items.length;
    this.clear();
    this.game.hud.stamp('OUT OF TIME', `${got} of ${n} found · no charge, new list any time`);
    this.say(kid.on ? LATE_KID : LATE, 5);
  }

  private say(pool: readonly string[], secs: number): void { this.game.hud.subtitle('DOREEN', pool[this.lines++ % pool.length], secs); }

  // ── Per frame ──────────────────────────────────────────────────────────────

  update(dt: number): void {
    this.prompt = null;
    const g = this.game, p = g.player;
    if (Math.abs(p.x - (PD.XE - PD.SW / 2)) > 140 || Math.abs(p.z - (PD.ZF + PD.SD / 2)) > 140) {
      if (this.run) this.stop('The list went back to Doreen.');
      this.size = 0;
      if (this.clerk?.visible) this.showClerk(false);
      return;
    }
    const stock = pardonsStore?.floor ?? null;
    if (stock && !this.built) this.build(stock);
    this.showClerk(!!stock);
    const x = PD.XE - p.x, z = PD.ZF - p.z, inside = x > -0.5 && x < PD.SW + 0.5 && z < 0.4 && z > -PD.SD - 0.5;
    if (this.run) { this.tick(dt, this.run, x, z, inside && !!stock); return; }
    if (z > 6) this.size = 0;
    if (!stock || !inside || !this.free() || p.vehicle || p.seated || !(p.health > 0)) return;
    this.markers.put(this.mark.x, this.mark.z, 'job', 1.05, 2.2, 0);
    if (Math.hypot(x - MARK.x, z - MARK.z) > 1.9) return;
    this.prompt = ASK[this.size];
    if (g.input.eat('interact')) { this.prompt = null; this.start(); }
  }

  private tick(dt: number, r: Run, x: number, z: number, inside: boolean): void {
    const g = this.game, p = g.player, hud = g.hud, fl = this.floor as Floor;
    if (!(p.health > 0)) { this.stop('The list is off. Get well soon, says Doreen.'); return; }
    if (p.vehicle) { this.stop('No cars on the sales floor. The list went back to Doreen.'); return; }
    r.t += dt; r.left -= dt; r.since += dt;
    if (inside) r.away = 0;
    else {
      if (r.away === 0) hud.toast('The list stays in the store. Back inside, or it goes to somebody else.', 5);
      if ((r.away += dt) > AWAY) { this.stop('The list went back to Doreen. No hard feelings, no pay.'); return; }
    }
    if (r.left <= 0) {
      if (!kid.on || r.graced) { this.lose(); return; }
      r.graced = true; r.left = GRACE;
      hud.subtitle('DOREEN', 'I stopped the clock to sneeze. Keep going, you are doing fine.', 5);
    }
    // What is in reach goes in the cart.
    for (const it of r.items) {
      if (it.got) continue;
      const d = Math.hypot(it.at.x - x, it.at.z - z);
      if (d < it.reach && inside && fl.walk(it.field, x, z) < it.reach + 0.9) { this.pick(it); continue; }
      const on = d < (kid.on ? 15 : 9) && it.walk < (kid.on ? 20 : 11);
      if (on !== it.tag.visible) it.tag.visible = on;
      if (on) it.tag.material.opacity = 0.7 + 0.25 * Math.sin(r.t * 4);
    }
    this.push(dt, x, z);
    const all = r.got === r.items.length, home = Math.hypot(x - MARK.x, z - MARK.z);
    if (all) {
      this.markers.put(this.mark.x, this.mark.z, 'goal', 1.05, 2.2, 0);
      if (home < 1.9) { this.win(); return; }
    } else if (home < 1.9 && r.t > 5) {
      // Asked twice: it is the same button that took the list.
      const sure = r.sure > r.t;
      this.prompt = sure ? '[G] Yes, give it back' : '[G] Give the list back';
      if (g.input.eat('interact')) {
        if (sure) { this.prompt = null; this.stop(EARLY); return; }
        r.sure = r.t + 4;
      }
    }
    if ((this.scanT -= dt) <= 0) { this.scanT = 0.2; this.scan(r, x, z, all); }
    hud.objective(this.strip);
    const s = Math.max(0, Math.ceil(r.left));
    if (s !== this.shownS) { this.shownS = s; this.shownClock = clock(s); }
    hud.timer(this.slip, this.shownClock, r.left < 15);
  }

  /** Five times a second: how far each thing is on foot, which one the strip names, and how warm that is. */
  private scan(r: Run, x: number, z: number, all: boolean): void {
    const fl = this.floor as Floor;
    if (all) { this.strip = 'That is all of it. Back to Doreen, by the front doors.'; this.slip = `${r.got} of ${r.items.length}`; return; }
    let best: Item | null = null;
    for (const it of r.items) if (!it.got) { it.walk = fl.walk(it.field, x, z); if (!best || it.walk < best.walk) best = it; }
    if (!best) return;
    // It stays with the thing it named until another is a good deal nearer: a strip that changes its mind is no help.
    if (!r.target || (best !== r.target && r.since > 3 && best.walk < 12 && best.walk < r.target.walk * 0.5)) { r.target = best; r.since = 0; r.heat = -1; }
    const t = r.target;
    // (A little slack going back down, so it does not flicker at a line.)
    let h = 0;
    while (h < 3 && t.walk > HEAT_AT[h] + (h === r.heat ? 1.5 : 0)) h++;
    if (h === 0 && !t.close) { t.close = true; r.heat = -1; }
    if (h !== r.heat || !this.strip) {
      r.heat = h;
      const D = DEPTS[GOODS[t.good].dept];
      this.strip = `Find ${GOODS[t.good].name}. ${t.close ? `Look ${t.at.near}.` : `${D.name}: ${D.at}.`}`;
      this.slip = `${HEAT[h]} · ${r.got} of ${r.items.length}`;
    }
  }

  /** The cart goes ahead of her, and swings to whichever side has room when there is a shelf in the way. */
  private push(dt: number, x: number, z: number): void {
    const g = this.game, p = g.player;
    if ((this.sideT -= dt) <= 0) {
      this.sideT = 0.1;
      for (let i = 0; i < SWING.length; i++) {
        const o = SWING[i] * (this.sideTo < 0 ? -1 : 1), a = p.h + o;
        this.pt.x = p.x + Math.sin(a) * 1.1; this.pt.z = p.z + Math.cos(a) * 1.1;
        if (!g.col.resolveCircle(this.pt, 0.36, p.y)) { this.sideTo = o; break; }
      }
    }
    this.side += (this.sideTo - this.side) * Math.min(1, dt * 9);
    const a = p.h + this.side, s = Math.sin(a), c = Math.cos(a);
    // (Store frame: turned half round from the world, and the cart's handle is at its -x end.)
    this.rig.position.set(x - s * 0.95, 0.04, z - c * 0.95);
    this.rig.rotation.y = Math.atan2(c, -s);
  }

  // ── The page ───────────────────────────────────────────────────────────────

  /** The whole list, top left, on a computer (hud.css hides it on a phone, where the strip and the count do). */
  private drawPanel(): void {
    const r = this.run;
    if (!r) { this.panel?.remove(); this.panel = null; return; }
    if (!this.panel) {
      const host = document.querySelector('.hud-keys')?.parentElement;
      if (!host) return;
      this.panel = host.appendChild(document.createElement('div'));
      this.panel.className = 'hud-slip hud-list';
    }
    this.panel.innerHTML = `<div class="hud-lbl">Doreen’s ${SIZES[r.size].name}</div>` + r.items.map((it) => {
      const G = GOODS[it.good];
      return `<div class="hud-list-row${it.got ? ' got' : ''}"><i>${it.got ? '✓' : ''}</i><span>${G.name[0].toUpperCase()}${G.name.slice(1)}</span><small>${DEPTS[G.dept].name.replace('&', '&amp;')}</small></div>`;
    }).join('');
  }

  blips(out: Blip[]): void {
    const p = this.game.player, r = this.run;
    if (r) { if (r.got === r.items.length) out.push({ x: this.mark.x, z: this.mark.z, kind: 'goal' }); return; }
    if (this.free() && pardonsStore?.goods && Math.hypot(p.x - this.mark.x, p.z - this.mark.z) < 120) out.push({ x: this.mark.x, z: this.mark.z, kind: 'job', label: 'D' });
  }

  /** The way to the thing the strip names (or the desk) as world points, nearest first (the tests walk it). */
  wayForTest(): [number, number][] {
    const r = this.run, p = this.game.player;
    if (!r || !this.floor || !this.home) return [];
    return this.floor.path(r.target?.field ?? this.home, PD.XE - p.x, PD.ZF - p.z).map(([a, b]) => [PD.XE - a, PD.ZF - b]);
  }
}
