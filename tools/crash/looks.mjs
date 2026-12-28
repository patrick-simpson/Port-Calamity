// Marks, scuffs, steam, a bent wheel, sounds and feel that change how a crash looks, sounds and feels but never what it costs
// (the owner's rule of Dec 22).
//
//   node tools/crash/looks.mjs [--noshots]
//
//  1. A hydrant (or any breakable thing) hit at speed leaves a small drawn dent and nothing else: health 100, no zone, no
//     'impact' event; at a crawl, no dent at all.
//  2. A person run down (Vehicles.pedStruck): from 12 mph a dent in the hood of the end that was going first; not slower, not
//     the side of the car, not the wrong end, and never in kid mode (nor does a hydrant then).
//  3. A tap against a wall from 2 mph scuffs that flank of the player's car, costs nothing and tells nobody ('impact'); a
//     bang at 1 mph or on an AI car does not.
//  4. Dragged along a wall, the paint wears by the distance, the same at 60 and 120 steps a second, and the flank is bare after
//     about a hundred feet: on her own car too, at 20 to 120 frames a second. Taps add a scuff a second at most, up to a third.
//     The 'scrape' event comes at most four times a second.
//  5. A front pushed in 14 inches steams at full health (and one pushed in less does not); nor does anything without a radiator; the wheel beside a deep dent is
//     tipped in at the top, the one at the far end is not.
//  6. A hard hit that takes the bonnet announces 'partDrop' once.
//  7. The camera leans along a hit on the player's car (not with the Calmer screen on); a phone buzzes 20 to 80 ms (not with
//     it on, and not at a keyboard).
//  8. A van and a bus pushed sideways into a wall at 20 and 34 mph, square and off center: the dented panel stays paint, with no block
//     of the dark lining behind it showing through (counted in the picture, the same car with its dents and without).
// Pictures (unless --noshots) in shots/crash-looks-*.png.
// Prints PASS or FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const SHOTS = !process.argv.includes('--noshots');
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
if (SHOTS) mkdirSync(path.join(ROOT, 'shots'), { recursive: true });

const SETUP = `
window.__m = {
  init(g) {
    const G = g.game, V = G.vehicles, plan = window.__plan;
    const spot = { x: 582, z: -1686, y: plan.groundAt(582, -1686) };
    window.__m.spot = spot;
    G.col.forProps(spot.x, spot.z, 70, (p) => { p.h = -100; });
    for (const c of V.list.slice()) if (c !== G.player.vehicle) V.remove(c);
    window.__m.impacts = 0; G.on('impact', () => { window.__m.impacts++; });
    window.__m.scrapes = 0; G.on('scrape', () => { window.__m.scrapes++; });
    window.__m.drops = 0; G.on('partDrop', () => { window.__m.drops++; });
    return { dmgOn: V.dmgOn };
  },
  car(g, a) { const V = g.game.vehicles, s = window.__m.spot; const c = V.spawn(a.kind || 'sedan', s.x + (a.dx || 0), s.z + (a.dz || 0), a.h ?? 1.5708); window.__m.c = c; V.update(1 / 60); c.vx = c.vz = 0; window.__m.impacts = 0; window.__m.scrapes = 0; window.__m.drops = 0; return c.id; },
  wall(g, a) { const G = g.game, s = window.__m.spot; const b = G.col.addBox(s.x + a.x0, s.z + a.z0, s.x + a.x1, s.z + a.z1, s.y + 3); (window.__m.dead ??= []).push(b); },
  fire(g, a) { const c = window.__m.c; c.vx = a.vx; c.vz = a.vz || 0; c.asleep = false; c.driver = a.driver || 'ai'; c.ctl.accel = 0; for (let i = 0; i < a.n; i++) g.game.vehicles.update(1 / (a.fps || 120)); },
  info() { const c = window.__m.c, d = c.dmg; const m = window.__m; return d ? { hp: c.health, z: Array.from(d.z), dents: d.dents.n, deep: Array.from({ length: d.dents.n }, (_, i) => +d.dents.a[i * 6 + 5].toFixed(3)), scrL: d.scrL, scrR: d.scrR, impacts: m.impacts, scrapes: m.scrapes, drops: m.drops, hood: d.hood } : { hp: c.health, z: [0, 0, 0, 0], dents: 0, deep: [], scrL: 0, scrR: 0, impacts: m.impacts, scrapes: m.scrapes, drops: m.drops, hood: 0 }; },
  cleanup(g) { for (const b of window.__m.dead || []) b.y1 = -100; window.__m.dead = []; for (const p of window.__m.props || []) { p.alive = false; p.h = -100; } window.__m.props = []; for (const c of g.game.vehicles.list.slice()) if (c !== g.game.player.vehicle) g.game.vehicles.remove(c); },
};`;

async function open(query, q = 'high') {
  const t = await boot({ query: 'net=0&stage=4&road=dry&season=summer&xmas=0&save=0&q=' + q + query, width: 1100, height: 620 });
  t.page.on('console', (m) => { if (m.type() === 'error') console.log('NOTE  console error: ' + m.text().slice(0, 200)); });
  await t.game((g) => { g.setTime(13); g.setWeather('clear'); g.teleport(-30, 285, 1.57); g.step(30); });
  await t.page.evaluate(`(async () => { window.__plan = await import('/src/world/plan.ts'); })()`);
  await t.page.evaluate(SETUP);
  if (SHOTS) await t.page.addStyleTag({ content: '#hud,#touch,#title,#tut-card{display:none!important}' });
  const G = (fn, arg) => t.page.evaluate(`(${fn.toString()})(window.__game, ${JSON.stringify(arg ?? null)})`);
  const M = (name, arg) => G((g, a) => window.__m[a.n](g, a.a), { n: name, a: arg });
  return { t, G, M };
}

// (LOOKS_Q=low: the phones' preset, which draws the same marks on its one model; the pictures then carry -phone in their names.)
const Q = process.env.LOOKS_Q || 'high', TAG = Q === 'low' ? '-phone' : '';
const { t, G, M } = await open('', Q);
const on = await M('init');
check(on.dmgOn === true, 'dents are drawn on this page' + (TAG ? ' (the phones\' preset)' : ''));
const toSpot = () => G((g) => { const s = window.__m.spot; g.view(); g.teleport(s.x - 60, s.z + 60, 0.8); g.step(90); }, null);
const shot = async (name) => { if (SHOTS) await t.shot(`shots/crash-looks-${name}${TAG}.png`); };
// The same car without and with a drawn thing: `off` takes it away and `on` puts it back (the pictures of the owner's rule: nothing may look worse).
const pair = async (name, view, off, on) => {
  await G(() => { const c = window.__m.c; c.vx = c.vz = c.yawRate = 0; }, null);
  await G(off, null); await look(...view); await G((g) => { window.__m.c.stale = true; g.step(25); }, null); await shot(name + '-before');
  await G(on, null); await G((g) => { window.__m.c.stale = true; g.step(25); }, null); await shot(name + '-after');
};
const dentsOff = () => { const d = window.__m.c.dmg.dents; window.__m.keepN = d.n; d.n = 0; d.rev++; };
const dentsOn = () => { const d = window.__m.c.dmg.dents; d.n = window.__m.keepN; d.rev++; };
const scrOff = () => { const d = window.__m.c.dmg; window.__m.keepS = [d.scrL, d.scrR]; d.scrL = d.scrR = 0; };
const scrOn = () => { const d = window.__m.c.dmg; d.scrL = window.__m.keepS[0]; d.scrR = window.__m.keepS[1]; };
const look = (...a) => G((g, a) => { const c = window.__m.c, s = window.__m.spot; g.view(c.x + a[0], s.y + a[1], c.z + a[2], c.x + a[3], s.y + a[4], c.z + a[5]); g.step(2); }, a);

// 1. a hydrant
const hydrant = async (vx, kind = 'hydrant') => {
  await M('cleanup'); await M('car', {});
  await G((g, a) => { const s = window.__m.spot; const p = g.game.col.addProp(s.x + 3.4, s.z, 0.25, s.y + 0.8, a, true); (window.__m.props ??= []).push(p); window.__m.p = p; }, kind);
  await M('fire', { vx, n: vx < 5 ? 200 : 90 });
  return { ...(await M('info')), gone: await G(() => !window.__m.p.alive) };
};
const fast = await hydrant(15), slow = await hydrant(3);
check(fast.gone && fast.dents >= 1 && fast.deep[0] > 0.02 && fast.deep[0] < 0.2 && fast.hp === 100 && fast.z.every((v) => v === 0) && fast.impacts === 0, 'a hydrant hit at 34 mph leaves a small drawn dent and costs nothing', JSON.stringify(fast));
check(slow.gone && slow.dents === 0 && slow.hp === 100, 'a hydrant brushed at 7 mph leaves none', JSON.stringify(slow));
const kidHyd = await (async () => {
  await G(async () => { (await import('/src/core/kid.ts')).kid.on = true; }, null);
  const r = await hydrant(15);
  await G(async () => { (await import('/src/core/kid.ts')).kid.on = false; }, null);
  return r;
})();
check(kidHyd.gone && kidHyd.dents === 0 && kidHyd.hp === 100, 'in kid mode a hydrant leaves no mark', JSON.stringify(kidHyd));
if (SHOTS) {
  await toSpot();
  await hydrant(16);
  await G(() => { const c = window.__m.c; c.vx = c.vz = 0; });
  await pair('hydrant', [4.6, 1.5, -3.6, 1.6, 0.5, 0], dentsOff, dentsOn);
}

// 2. people
const ped = async (a) => {
  await M('cleanup'); await M('car', { kind: a.kind });
  return G(async (g, a) => {
    const V = g.game.vehicles, c = window.__m.c, s = Math.sin(c.h), co = Math.cos(c.h);
    const k = await import('/src/core/kid.ts');
    k.kid.on = !!a.kid; c.vx = s * (a.rev ? -a.sp : a.sp); c.vz = co * (a.rev ? -a.sp : a.sp);
    const x = c.x + s * a.f + co * -a.r, z = c.z + co * a.f - s * a.r;
    V.pedStruck(c, a.sp, x, z); k.kid.on = false;
    const d = c.dmg; return { dents: d ? d.dents.n : 0, deep: d ? Array.from({ length: d.dents.n }, (_, i) => +d.dents.a[i * 6 + 5].toFixed(3)) : [], nz: d && d.dents.n ? +d.dents.a[3].toFixed(2) : 0, hp: c.health, z: d ? Array.from(d.z) : [0, 0, 0, 0] };
  }, a);
};
const mph = (v) => v / 2.2369;
const p1 = await ped({ sp: mph(25), f: 2.3, r: 0.2 }), p0 = await ped({ sp: mph(10), f: 2.3, r: 0.2 }), pSide = await ped({ sp: mph(25), f: 0, r: 1 }), pKid = await ped({ sp: mph(25), f: 2.3, r: 0.2, kid: true });
const pRev = await ped({ sp: mph(15), f: -2.3, r: 0, rev: true }), pWrong = await ped({ sp: mph(25), f: -2.3, r: 0 });
check(p1.dents === 1 && p1.deep[0] > 0.02 && p1.deep[0] < 0.2 && p1.nz < 0 && p1.hp === 100 && p1.z.every((v) => v === 0), 'a person hit at 25 mph leaves a small dent in the hood and costs the car nothing', JSON.stringify(p1));
check(p0.dents === 0 && pSide.dents === 0 && pWrong.dents === 0, 'not at 10 mph, not by the car\'s side, and not on the end that was not going first', JSON.stringify([p0.dents, pSide.dents, pWrong.dents]));
check(pKid.dents === 0, 'nothing in kid mode', JSON.stringify(pKid));
check(pRev.dents === 1 && pRev.nz > 0, 'reversing into somebody marks the trunk', JSON.stringify(pRev));
if (SHOTS) {
  await toSpot();
  await ped({ sp: mph(30), f: 2.3, r: 0.2, kind: 'sedan' });
  await pair('person', [4.6, 1.5, -3.6, 1.6, 0.5, 0], dentsOff, dentsOn);
}

// 3. a tap
const tap = async (a) => {
  await M('cleanup'); await M('car', { h: 1.5708 });
  // the car's left flank is -z at this heading; the wall is a hand's breadth from it
  await M('wall', { x0: -3, z0: -3, x1: 3, z1: -1.1 });
  await G(() => { const c = window.__m.c; c.z -= 0.08; }, null);
  await M('fire', { vx: 0, vz: -a.v, n: 50, driver: a.driver });
  return M('info');
};
const t1 = await tap({ v: 1.6, driver: 'player' }), t0 = await tap({ v: 0.5, driver: 'player' }), tAi = await tap({ v: 1.6, driver: 'ai' });
check(t1.scrL > 0.04 && t1.scrR === 0 && t1.hp === 100 && t1.z.every((v) => v === 0) && t1.impacts === 0 && t1.dents === 0, 'a tap at 3.5 mph scuffs that flank and nothing else', JSON.stringify(t1));
check(t0.scrL === 0 && tAi.scrL === 0, 'a bump at 1 mph, or on a traffic car, scuffs nothing', JSON.stringify([t0.scrL, tAi.scrL]));
if (SHOTS) {
  await toSpot();
  await tap({ v: 2.8, driver: 'player' });
  await pair('scuff', [0.3, 1.2, -4.6, 0, 0.55, 0], scrOff, scrOn);
}

// 4. a drag along a wall
const drag = async (fps, long, every = 1) => {
  await M('cleanup'); await M('car', { h: 1.5708 });
  await M('wall', { x0: -5, z0: -2.2, x1: 60, z1: -1.2 });
  await G(() => { const c = window.__m.c; c.z -= 0.2; }, null);
  await G((g, a) => { const c = window.__m.c; c.vx = a.v; c.vz = -0.6; c.asleep = false; c.driver = 'ai'; c.ctl.accel = 0; const x0 = c.x; for (let i = 0; i < a.n; i++) { c.vx = a.v; if (i % a.every === 0) c.vz = -0.6; g.game.vehicles.update(1 / a.fps); } window.__m.dist = c.x - x0; }, { fps, v: 12, n: Math.round(long / 12 * fps), every });
  return { ...(await M('info')), dist: await G(() => window.__m.dist) };
};
const d60 = await drag(60, 15), d120 = await drag(120, 15), dSome = await drag(120, 15, 7);
check(d120.scrL > 0.25 && d120.scrL < 0.8 && Math.abs(d60.scrL - d120.scrL) < 0.25 * d120.scrL + 0.03, 'fifty feet of wall wears the flank by the distance, at 60 and at 120 steps a second alike', JSON.stringify({ d60: +d60.scrL.toFixed(3), d120: +d120.scrL.toFixed(3), dist: +d120.dist.toFixed(1) }));
check(Math.abs(dSome.scrL - d120.scrL) < 0.4 * d120.scrL, 'and the same when the wall only pushes back now and then', JSON.stringify({ steady: +d120.scrL.toFixed(3), now_and_then: +dSome.scrL.toFixed(3) }));
check(d120.scrapes >= 2 && d120.scrapes <= 4 * 2 + 2, 'the scrape is announced at most four times a second', JSON.stringify([d120.scrapes, +d120.dist.toFixed(1)]));
// The car she drives, steered along the wall with its side pushed at it once a frame: as far at any frame rate, and no scuffs on top.
const own = async (fps, push, driver = 'player') => {
  await M('cleanup'); await M('car', { h: 1.5708 });
  await M('wall', { x0: -5, z0: -2.2, x1: 60, z1: -1.2 });
  await G(() => { window.__m.c.z -= 0.2; }, null);
  return G((g, a) => { const c = window.__m.c, x0 = c.x; c.driver = a.driver; c.asleep = false; for (let i = 0; c.x - x0 < 15 && i < 2000; i++) { c.vx = 12; c.vz = -a.push; g.game.vehicles.update(1 / a.fps); } c.driver = null; return +c.dmg.scrL.toFixed(3); }, { fps, push, driver });
};
const worn = []; for (const fps of [20, 30, 60, 120]) worn.push(await own(fps, 1.2));
const other = await own(60, 1.2, 'ai');
check(Math.min(...worn) > 0.25 && Math.max(...worn) < 1.25 * Math.min(...worn) && Math.abs(other - worn[2]) < 0.03, 'her own car wears as much in fifty feet at 20, 30, 60 and 120 frames a second, and as much as anybody\'s', JSON.stringify({ worn, other }));
const taps = await (async () => {
  await M('cleanup'); await M('car', { h: 1.5708 }); await M('wall', { x0: -3, z0: -3, x1: 3, z1: -1.1 });
  return G((g) => { const c = window.__m.c, z = c.z - 0.08; let one = 0; for (let k = 0; k < 40; k++) { c.z = z; c.vx = 0; c.vz = -2.5; c.yawRate = 0; c.h = 1.5708; c.asleep = false; c.driver = 'player'; for (let i = 0; i < 30; i++) g.game.vehicles.update(1 / 120); if (k === 1) one = c.dmg.scrL; } const d = c.dmg; return { two_in_half_a_second: +one.toFixed(3), forty: +d.scrL.toFixed(3), free: d.marksOnly(), hp: c.health }; }, null);
})();
check(taps.two_in_half_a_second < 0.18 && taps.forty > 0.2 && taps.forty <= 0.351 && taps.free && taps.hp === 100, 'tap after tap scuffs once a second at most and never bares the flank, and the shop charges nothing for it', JSON.stringify(taps));
if (SHOTS) {
  await toSpot();
  await drag(120, 15);
  await pair('scrape-50ft', [0.3, 1.2, -4.6, 0, 0.55, 0], scrOff, scrOn);
  await drag(120, 31);
  await pair('scrape-100ft', [0.3, 1.2, -4.6, 0, 0.55, 0], scrOff, scrOn);
}

// 5. steam and a bent wheel
const wreck = async (v, kind) => {
  await M('cleanup'); await M('car', { h: 1.5708, kind });
  await M('wall', { x0: 8, z0: -6, x1: 9, z1: 8 });
  await M('fire', { vx: v, n: 90 });
  await G(() => { const c = window.__m.c; c.vx = c.vz = c.yawRate = 0; c.driver = null; c.health = 100; }, null);
};
const steamed = () => G(async (g) => {
  const fx = g.game.fx, c = window.__m.c; let n = 0; const old = fx.steam; fx.steam = (...a) => { n++; return old.apply(fx, a); };
  g.teleport(c.x - 7, c.z - 4, 1.2);
  for (let i = 0; i < 20; i++) g.step(6);
  fx.steam = old; const dm = c.dmg;
  const fm = await import('/src/ent/dents.ts');
  return { n, hp: c.health, push: dm ? +fm.frontPush(dm.dents).toFixed(3) : 0 };
}, null);
await wreck(10); const mild = await steamed();
await wreck(19); const hard = await steamed();
check(mild.push < 0.36 && mild.n === 0, 'a front pushed in less than 14 inches does not steam at full health', JSON.stringify(mild));
check(hard.push >= 0.36 && hard.hp > 50 && hard.n > (TAG ? 0 : 3), 'a front pushed in 14 inches or more steams, though the car is still healthy', JSON.stringify(hard));
const cold = []; for (const k of ['bike', 'scooter', 'jetski', 'bolt']) { await wreck(19, k); cold.push((await steamed()).n); }
check(cold.every((n) => n === 0), 'what has no radiator up front never steams: a bicycle, a scooter, a jet ski, the electric Bolt', JSON.stringify(cold));
await wreck(19);
await G((g) => { g.teleport(window.__m.c.x - 7, window.__m.c.z - 4, 1.2); g.step(120); }, null);
const camber = await G(() => { const c = window.__m.c, w = c.wmat, out = []; for (let i = 0; i < 4; i++) out.push(+(Math.abs(w[i * 16 + 1]) / Math.hypot(w[i * 16], w[i * 16 + 1], w[i * 16 + 2])).toFixed(3)); return out; }, null);
check(Math.max(camber[0], camber[1]) > 0.02 && Math.max(camber[0], camber[1]) < 0.25 && Math.max(camber[2], camber[3]) < 0.01, 'the wheel beside a deep front dent is tipped in at the top (never more than twelve degrees), the one at the back is not', JSON.stringify(camber));
if (SHOTS) {
  await wreck(19);
  await toSpot();
  await pair('bent-wheel', [3.6, 1.0, -4.4, 1.2, 0.4, 0], dentsOff, dentsOn);
  await G((g) => { g.step(40); }, null);
  await look(5.2, 2.3, -4.2, 1.6, 1.1, 0);
  await shot('steam');
}

// 6. a part off the car
const dropped = await (async () => {
  await M('cleanup'); await M('car', { h: 1.5708 });
  await M('wall', { x0: 8, z0: -6, x1: 9, z1: 8 });
  await M('fire', { vx: 24, n: 120 });
  return M('info');
})();
check(dropped.hood === 1 && dropped.drops === 1, 'taking the bonnet off announces one partDrop', JSON.stringify(dropped));

// 7. the camera and the buzz
const feel = await G(async (g) => {
  const G2 = g.game, V = G2.vehicles, out = {};
  const acc = await import('/src/core/access.ts');
  const id = g.drive('sedan'); const mine = V.list.find((c) => c.id === id);
  G2.cam.jolt = 0; G2.emit('impact', { vehicle: mine, speed: 14, other: null, x: mine.x + 2, z: mine.z + 0.1 });
  out.lean = +G2.cam.jolt.toFixed(2); out.dir = [+G2.cam.jx.toFixed(2), +G2.cam.jz.toFixed(2)];
  acc.ACC.calm = true; G2.cam.jolt = 0; G2.emit('impact', { vehicle: mine, speed: 14, other: null, x: mine.x + 2, z: mine.z }); out.calm = G2.cam.jolt;
  acc.ACC.calm = false;
  const other = V.spawn('sedan', mine.x + 30, mine.z, 0); G2.cam.jolt = 0; G2.emit('impact', { vehicle: other, speed: 14, other: null, x: other.x, z: other.z }); out.stranger = G2.cam.jolt; V.remove(other);
  const calls = []; Object.defineProperty(navigator, 'vibrate', { value: (ms) => { calls.push(ms); return true; }, configurable: true });
  Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: true }, configurable: true });
  const inp = G2.input; inp.device = 'touch'; inp.rumble(0.5); inp.rumble(1); inp.rumble(0);
  acc.ACC.calm = true; inp.rumble(1); acc.ACC.calm = false;
  inp.device = 'key'; inp.rumble(1);
  out.buzz = calls; G2.player.exit(); return out;
}, null);
check(feel.lean > 0.3 && Math.abs(feel.dir[0] - 1) < 0.05 && feel.calm === 0 && feel.stranger === 0, 'the camera leans along a hit on the player\'s car, not on a stranger\'s and not with the Calmer screen', JSON.stringify(feel));
check(feel.buzz.join() === '50,80,20', 'a phone buzzes 20 to 80 ms, not with the Calmer screen and not at a keyboard', JSON.stringify(feel.buzz));

// 8. the long flat sides
const flank = async (kind, v, o) => {
  await M('cleanup'); await M('car', { h: 1.5708, kind });
  await G((g, a) => { const c = window.__m.c, s = window.__m.spot; c.color = 0xf2f2f0; c.stale = true; const b = g.game.col.addBox(s.x + a.o - 0.7, s.z - c.hw - 1.6, s.x + a.o + 0.7, s.z - c.hw - 0.6, s.y + 3); (window.__m.dead ??= []).push(b); }, { o });
  await M('fire', { vx: 0, vz: -v, n: 240 });
  return G((g, a) => {
    const c = window.__m.c, s = window.__m.spot, R = g.game.renderer, gl = R.getContext(), d = c.dmg.dents;
    for (const b of window.__m.dead) b.y1 = -100;
    c.vx = c.vz = c.yawRate = 0; c.driver = null; c.h = 1.5708;
    // Square on to the middle of the dent, a meter each way and under the windows.
    g.view(c.x + a.o, s.y + 0.85, c.z - c.hw - 3, c.x + a.o, s.y + 0.85, c.z);
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, k = H / 2 / (3 * Math.tan(g.game.camera.fov * Math.PI / 360)), w = Math.round(1.8 * k), h = Math.round(0.5 * k), px = new Uint8Array(w * h * 4);
    const dark = () => { c.stale = true; g.step(3); gl.readPixels(Math.round((W - w) / 2), Math.round((H - h) / 2), w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] < 75) n++; return n / (w * h); };
    g.step(60); const on = dark(), n = d.n; d.n = 0; d.rev++; const off = dark(); d.n = n; d.rev++; c.stale = true; g.step(3);
    return { lod: c.lod, on: +on.toFixed(3), off: +off.toFixed(3), dents: n };
  }, { o });
};
await toSpot();
for (const kind of ['van', 'bus']) {
  // (The near model, with the lining in it, comes a moment after the first of its kind is seen.)
  await M('cleanup'); await M('car', { h: 1.5708, kind }); await look(0, 1, -4, 0, 1, 0);
  let near = false; for (let i = 0; i < 120 && !near; i++) { await G((g) => g.step(10)); near = await G((g, a) => { const V = g.game.vehicles, x = V.assets.get(a.kind), b = window.__m.c.batch; return !!x && (a.phone || (x.lods.length === 3 && b.draw[0] !== b.draw[2])); }, { kind, phone: !!TAG }); if (!near) await new Promise((r) => setTimeout(r, 500)); }
  const seen = []; for (const v of [9, 15]) for (const o of [-0.5, 0.4]) { seen.push(await flank(kind, v, o)); if (v === 9 && o < 0) await shot('side-' + kind); }
  check(near && seen.every((x) => x.dents > 0 && (TAG || x.lod === 0) && x.on < x.off + 0.03), `a ${kind} pushed in at the side at 20 and 34 mph shows dented paint, no dark block`, JSON.stringify(seen));
}

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
await t.close();
process.exit(failed ? 1 : 0);
