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
//  8. Every kind of car pushed sideways into a wall 4.6 feet wide at 20 and 34 mph and into a pole a foot thick at 22 and 36, at four
//     places along it: the dented side stays paint, with no black hole or slit where what lies behind it shows
//     through (looked for in the picture, the same car in white with its dents and without, from level with the dent and from above). LOOKS_KINDS=hatch,cmax tries those alone.
//     And what is dark on that side of its own accord stays whole: the sports car's air intake behind the door, the taxi's checkered stripe
//     and the bus's middle door, which the paint under them used to come through.
//     And whoever looks in from above through a broken side window still sees the floor and the seats, and no grass where they were. (A phone's model has no cabin.)
//  9. A few pixels in view that are not a number (the tip of the casino's searchlight was one) stay a few: mirrored in the lacquer
//     from frame to frame they used to grow into black holes all along a door. (Not on a phone, which mirrors no frame.)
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

// 8. nothing black through a dented side
const flank = async (kind, w, v, o) => {
  await M('cleanup'); await M('car', { h: 1.5708, kind });
  await G((g, a) => { const c = window.__m.c, s = window.__m.spot; c.color = 0xf2f2f0; c.stale = true; const z = s.z - c.hw - 0.6, b = g.game.col.addBox(s.x + a.o - a.w, z - (a.w < 0.3 ? 0.3 : 1), s.x + a.o + a.w, z, s.y + 3); (window.__m.dead ??= []).push(b); }, { o, w });
  await M('fire', { vx: 0, vz: -v, n: 160 });
  return G((g, a) => {
    const c = window.__m.c, s = window.__m.spot, gl = g.game.renderer.getContext(), d = c.dmg, dn = d.dents, D = 3.4;
    for (const b of window.__m.dead) b.y1 = -100;
    c.vx = c.vz = c.yawRate = 0; c.driver = null; c.h = 1.5708;
    // (What fell off would lie in the picture.)
    g.game.vehicles.loose.clear();
    // (A door that came off leaves a dark hole of its own, which would hide one beside it: put back for the count.)
    const keep = [d.doorL, d.doorR]; d.doorL = d.doorR = 0;
    // Square on to the middle of the dent, 1.2 m each way, from the sills up to the windows.
    const m = c.batch.draw[1].parts.shape, top = Math.min(1.5, (m?.belt ?? 0.95) - 0.08), low = Math.max(0.35, (m?.door?.[2] ?? 0.36) - 0.1) + a.up, mid = (top + low) / 2;
    g.view(c.x + a.o, s.y + mid, c.z - c.hw - D, c.x + a.o, s.y + mid, c.z);
    const H = gl.drawingBufferHeight, W = gl.drawingBufferWidth, k = H / 2 / (D * Math.tan(g.game.camera.fov * Math.PI / 360)), w = Math.min(W, Math.round(2.4 * k)), h = Math.min(H, Math.round((top - low) * k)), px = new Uint8Array(w * h * 4);
    // Where it is dark, as sums, so that any square of the picture is counted at once.
    const dark = () => { dn.rev++; c.stale = true; g.step(3); gl.readPixels(Math.round((W - w) / 2), Math.round((H - h) / 2), w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); const t = new Int32Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) for (let x = 0, r = 0; x < w; x++) { const i = (y * w + x) * 4; r += px[i] + px[i + 1] + px[i + 2] < 90 ? 1 : 0; t[(y + 1) * (w + 1) + x + 1] = t[y * (w + 1) + x + 1] + r; } return t; };
    const share = (t, x, y, r) => { const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1), q = w + 1; return (t[y1 * q + x1] - t[y0 * q + x1] - t[y1 * q + x0] + t[y0 * q + x0]) / ((x1 - x0) * (y1 - y0)); };
    g.step(100); const on = dark(), onPx = px.slice(), n = dn.n; dn.n = 0; const off = dark(), offPx = px.slice(); dn.n = n; dark();
    const white = (t, i) => Math.min(t[i], t[i + 1], t[i + 2]) > 110 && Math.max(t[i], t[i + 1], t[i + 2]) - Math.min(t[i], t[i + 1], t[i + 2]) < 45;
    // A hole: a patch an inch across all dark, where the straight car is paint for two inches round (seams and the edge of the fuel door aside).
    // Under it, within six inches, there is paint on both: under a sill bent up is the ground, and under a wheel arch the tire.
    let hole = 0, mx = 0, my = 0; const r1 = Math.round(0.013 * k), r2 = Math.round(0.05 * k);
    for (let y = r1; y < h - r1; y++) for (let x = r1; x < w - r1; x++) if (share(on, x, y, r1) > 0.999 && share(off, x, y, r2) < 0.25) {
      let under = false; for (let i = r1, end = Math.min(y, Math.round(0.15 * k)); i <= end && !under; i++) { const j = ((y - i) * w + x) * 4; under = white(onPx, j) && white(offPx, j); }
      if (!under) continue;
      hole++; mx += x; my += y;
    }
    // A slit: 4 inches of dark, half an inch high or more, that has bare paint (as good as white) right above it and below it and is paint on the
    // straight car. (Nor by a wheel, whose arch moves with the dent: from there to the paint above and below, the straight car must be paint all the way, its thin seams aside, with no wheel within 8 inches.) Looked for from as high as a player sees the car from, down to the sills: a floor or a shelf in the car comes through edge on.
    g.view(c.x + a.o, s.y + 1.7, c.z - c.hw - D, c.x + a.o, s.y + 0.5, c.z - c.hw); g.step(6);
    const lit = dark(), was = px.slice(); dn.n = 0; const flat = dark(), even = px.slice(); dn.n = n; dark();
    let slit = 0, sx = 0, sy = 0; const half = Math.round(0.05 * k), up = Math.round(0.12 * k), thin = Math.max(1, Math.round(0.006 * k));
    const paint = (x, y) => { const i = (y * w + x) * 4; return white(was, i) && white(even, i); };
    const box = (t, x, y, rx, ry) => { const x0 = Math.max(0, x - rx), y0 = Math.max(0, y - ry), x1 = Math.min(w, x + rx + 1), y1 = Math.min(h, y + ry + 1), q = w + 1; return (t[y1 * q + x1] - t[y0 * q + x1] - t[y1 * q + x0] + t[y0 * q + x0]) / ((x1 - x0) * (y1 - y0)); };
    for (let y = up; y < h - up; y++) for (let x = half; x < w - half; x++) {
      // (Not on the bumpers, which have a dark strip of their own.)
      if (Math.abs(a.o - (x - w / 2) / k) > c.hl - 0.6) continue;
      if (box(lit, x, y, 0, thin) < 0.999 || box(lit, x, y, half, 0) < 0.8 || box(flat, x, y, half, up >> 1) > 0.1 || box(flat, x, y, 4 * half, 2 * up) > 0.12) continue;
      let above = false, under = false, tyre = 0;
      for (let i = 1; i <= up; i++) { above ||= paint(x, y + i); under ||= paint(x, y - i); tyre += white(even, ((y + i) * w + x) * 4) ? 0 : 1; tyre += white(even, ((y - i) * w + x) * 4) ? 0 : 1; }
      if (tyre > up * 0.4) continue;
      if (above && under) { slit++; sx += x; sy += y; }
    }
    d.doorL = keep[0]; d.doorR = keep[1]; dn.rev++; c.stale = true; g.step(3);
    // (Square centimeters; and its middle, how far along from the dent's and how high, m.)
    return { lod: c.lod, hole: +(hole / k / k * 1e4).toFixed(0), dents: n, ...(hole ? { at: [+((mx / hole - w / 2) / k).toFixed(2), +(mid + (my / hole - h / 2) / k).toFixed(2)] } : {}), slit: +(slit / k / k * 1e4).toFixed(1), ...(slit ? { slitAt: [+((sx / slit - w / 2) / k).toFixed(2), +(0.5 + (sy / slit - h / 2) / k).toFixed(2)] } : {}) };
    // (On a phone from a little higher: that model's sill is one long face, which a dent bends up from the dark under the car.)
  }, { o, up: TAG ? 0.17 : 0 });
};
await toSpot();
const every = await G((g) => [...g.game.vehicles.assets.keys()], null), kinds = process.env.LOOKS_KINDS ? process.env.LOOKS_KINDS.split(',') : ['sedan', 'hatch', 'coupe', 'muscle', 'sports', 'pickup', 'van', 'taxi', 'tow', 'bus', 'cruiser', 'engine', 'bolt', 'cmax', 'f150', 'outback', 'rav4'];
check(every.length >= 10 && every.every((k) => process.env.LOOKS_KINDS || kinds.includes(k)), 'every kind of car that has a model is looked at', every.join());
for (const kind of kinds) {
  // (The near model, with the lining in it, comes a moment after the first of its kind is seen.)
  await M('cleanup'); await M('car', { h: 1.5708, kind }); await look(0, 1, -4, 0, 1, 0);
  let near = false; for (let i = 0; i < 120 && !near; i++) { await G((g) => g.step(10)); near = await G((g, a) => { const V = g.game.vehicles, x = V.assets.get(a.kind), b = window.__m.c.batch; return !!x && (a.phone || (x.lods.length === 3 && b.draw[0] !== b.draw[2])); }, { kind, phone: !!TAG }); if (!near) await new Promise((r) => setTimeout(r, 500)); }
  // (All of them at one o'clock on a clear day: dusk and rain are dark by themselves.)
  await G((g) => { g.setTime(13); g.setWeather('clear'); g.step(30); }, null);
  const seen = [];
  for (const [w, v] of [[0.7, 9], [0.7, 15], [0.15, 10], [0.15, 16]]) for (const o of [-1.4, -0.7, 0, 1.2]) {
    seen.push({ w: w * 2, v, o, ...(await flank(kind, w, v, o)) });
    if (o === 0 || seen.at(-1).hole > 15 || seen.at(-1).slit > 5) await shot(`side-${kind}-${w < 0.3 ? 'pole' : 'wall'}-${v}-${o}`);
  }
  // (The strip along a door, moved a little by the dent, can count for 3 square centimeters of slit. A real one is 5 to 400.)
  const bad = seen.filter((x) => x.dents < 1 || (!TAG && x.lod !== 0) || x.hole > 15 || x.slit > 5);
  check(near && !bad.length, `a ${kind} pushed in at the side by a wall and by a pole shows dented paint, no black hole`, JSON.stringify(bad.length ? bad : { most: Math.max(...seen.map((x) => x.hole)), slit: Math.max(...seen.map((x) => x.slit)) }) + (near ? '' : ' no near model'));
}

// 8b. what stands on the paint is not swallowed by it: where it is, back and front, foot and top (m, in the car's frame), the way the car
// faces (the bus has its doors on the right) and the blows
for (const [kind, h, box, hits] of [
  ['sports', 1.5708, [-0.92, -0.48, 0.38, 0.7], [[0.15, 9.8, -1.1], [0.7, 15, -1.1], [0.15, 16, -0.5]]],
  ['taxi', 1.5708, [-0.9, 0.9, 0.55, 0.85], [[0.15, 16, 0.3], [0.7, 15, 0]]],
  ['bus', -1.5708, [-1.52, -0.3, 0.42, 0.95], [[0.7, 15, -1.4], [0.15, 16, -0.6], [0.7, 9, 0]]],
]) {
  if (!kinds.includes(kind)) continue;
  const kept = [];
  for (const [w, v, o] of hits) {
    await M('cleanup'); await M('car', { h, kind });
    // (Along x of the place, the car's front is where it faces.)
    await G((g, a) => { const c = window.__m.c, s = window.__m.spot, x = s.x + a.o * Math.sin(a.h); c.color = 0xf2f2f0; c.stale = true; const z = s.z - c.hw - 0.6, b = g.game.col.addBox(x - a.w, z - (a.w < 0.3 ? 0.3 : 1), x + a.w, z, s.y + 3); (window.__m.dead ??= []).push(b); }, { o, w, h });
    await M('fire', { vx: 0, vz: -v, n: 160 });
    kept.push(await G((g, a) => {
      const c = window.__m.c, s = window.__m.spot, gl = g.game.renderer.getContext(), dn = c.dmg.dents, D = 3.4, f = Math.sin(a.h), [z0, z1, y0, y1] = a.box, cx = c.x + f * (z0 + z1) / 2, cy = s.y + (y0 + y1) / 2;
      for (const b of window.__m.dead) b.y1 = -100;
      c.vx = c.vz = c.yawRate = 0; c.driver = null; c.h = a.h; c.dmg.doorL = c.dmg.doorR = 0; g.game.vehicles.loose.clear();
      g.view(cx, cy, c.z - c.hw - D, cx, cy, c.z); g.step(100);
      const H = gl.drawingBufferHeight, W = gl.drawingBufferWidth, k = H / 2 / (D * Math.tan(g.game.camera.fov * Math.PI / 360)), w = Math.round((z1 - z0) * k), hh = Math.round((y1 - y0) * k), px = new Uint8Array(w * hh * 4);
      const dark = () => { dn.rev++; c.stale = true; g.step(3); gl.readPixels(Math.round((W - w) / 2), Math.round((H - hh) / 2), w, hh, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] < 200) n++; return n; };
      const on = dark(), n = dn.n; dn.n = 0; const off = dark(); dn.n = n; dark();
      return { dents: n, of: +(off / w / hh).toFixed(2), kept: +(on / Math.max(1, off)).toFixed(2) };
    }, { h, box }));
    await shot(`trim-${kind}-${w < 0.3 ? 'pole' : 'wall'}-${v}-${o}`);
  }
  check(kept.every((x) => x.dents > 0 && x.of > 0.2 && x.kept > 0.8), `the dark trim on the side of a ${kind} stays whole in a dent`, JSON.stringify(kept));
}

// 8c. the floor and the seats are still there behind the broken windows of a dented side: seen from 2.2 and 2.6 m up beside the dent, with all the
// glass out, how much grass there is where the straight car shows the dark of its inside (square centimeters; the van has no window at the back, the fire engine none at all there)
if (!TAG) for (const kind of kinds) {
  await M('cleanup'); await M('car', { h: 1.5708, kind }); await look(0, 1, -4, 0, 1, 0);
  let near = false; for (let i = 0; i < 120 && !near; i++) { await G((g) => g.step(10)); near = await G((g, a) => { const x = g.game.vehicles.assets.get(a), b = window.__m.c.batch; return !!x && x.lods.length === 3 && b.draw[0] !== b.draw[2]; }, kind); if (!near) await new Promise((r) => setTimeout(r, 500)); }
  const seen = [];
  for (const o of [-1.4, 0]) {
    await flank(kind, 0.7, 15.2, o);
    for (const [up, out] of [[2.2, 0.9], [2.6, 1.1]]) seen.push(await G((g, a) => {
      const c = window.__m.c, s = window.__m.spot, gl = g.game.renderer.getContext(), d = c.dmg, dn = d.dents, keep = [d.doorL, d.doorR, d.glass], y = a.up + Math.max(0, (c.batch.draw[1].parts.shape?.belt ?? 0.95) - 1), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4);
      d.doorL = d.doorR = 0;
      g.view(c.x + a.o - 0.4, s.y + y, c.z - c.hw - a.out, c.x + a.o, s.y + 0.7, c.z - c.hw * 0.6);
      const take = (glass, steps) => { d.glass = glass; dn.rev++; c.stale = true; g.step(steps); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px.slice(); };
      const on = take(255, 40), onIn = take(0, 3), n = dn.n; dn.n = 0; const off = take(255, 3), offIn = take(0, 3); dn.n = n;
      // (Where a window is, on the dented car and on the straight one: what its glass makes different.)
      const pane = (t, u, i) => Math.abs(t[i] - u[i]) + Math.abs(t[i + 1] - u[i + 1]) + Math.abs(t[i + 2] - u[i + 2]) > 15;
      const grass = (t, i) => t[i + 1] > 24 && t[i + 1] > 1.25 * t[i] && t[i + 1] > 1.15 * t[i + 2];
      const k = H / 2 / (Math.hypot(a.out + c.hw * 0.4, y - 0.7) * Math.tan(g.game.camera.fov * Math.PI / 360)), r = Math.round(0.1 * k), open = new Uint8Array(W * H);
      // (The real cars are open under the dash, dent or no dent, and a dent moves the wheel and the seats in front of that a little: not within 4 inches of such a place.)
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (grass(off, i) && pane(off, offIn, i)) for (let v = Math.max(0, y - r); v <= Math.min(H - 1, y + r); v++) open.fill(1, v * W + Math.max(0, x - r), v * W + Math.min(W, x + r + 1)); }
      let gone = 0, dark = 0; for (let i = 0; i < px.length; i += 4) if (off[i] + off[i + 1] + off[i + 2] < 200 && !open[i / 4] && !grass(off, i) && pane(off, offIn, i) && pane(on, onIn, i)) { dark++; if (grass(on, i)) gone++; }
      [d.doorL, d.doorR, d.glass] = keep; dn.rev++; c.stale = true;
      return { o: a.o, up: a.up, gone: +(gone / k / k * 1e4).toFixed(0), of: +(dark / k / k * 1e4).toFixed(0) };
    }, { o, up, out }));
    await shot(`inside-${kind}-${o}`);
  }
  check(near && (kind === 'engine' || seen.some((x) => x.of > 2000)) && seen.every((x) => x.gone < 40), `the floor and seats of a ${kind} are still there behind the windows of a dented side`, JSON.stringify(seen));
}

// 9. a bad pixel does not spread over a car
if (!TAG) {
  await flank('coupe', 0.15, 10, 0);
  const bad = await G(async (g) => {
    const dome = g.game.sky.dome, Mesh = dome.constructor, Box = dome.geometry.constructor, Shader = dome.material.constructor, c = window.__m.c, s = window.__m.spot, P = g.game.post, rt = P.sceneRT, r = g.game.renderer;
    const mat = new Shader({ uniforms: { u: { value: 1 } }, vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform float u; void main() { gl_FragColor = vec4(vec3(log(-u)), 1.0); }' });
    const geo = new Box(0.08, 0.08, 0.02), dots = [];
    for (let i = 0; i < 7; i++) { const m = new Mesh(geo, mat); m.position.set(c.x - 2.4 + 0.8 * i, s.y + 1.75, c.z + 1.5); m.frustumCulled = false; g.game.scene.add(m); dots.push(m); }
    g.view(c.x + 1.2, s.y + 1.35, c.z - 3.6, c.x, s.y + 0.8, c.z);
    const px = new Uint16Array(rt.width * rt.height * 4), count = () => { r.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px); let n = 0; for (let i = 0; i < px.length; i += 4) if ((px[i] & 0x7c00) === 0x7c00) n++; return n; };
    g.step(1); const out = { mirrors: !!P.ssr, first: count() }; g.step(90); out.later = count();
    for (const m of dots) g.game.scene.remove(m);
    g.step(3); out.after = count(); return out;
  }, null);
  check(bad.first > 0 && bad.later <= bad.first * 1.5 && bad.after === 0, 'pixels that are not a number do not spread over the paint', JSON.stringify(bad));
}

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
await t.close();
process.exit(failed ? 1 : 0);
