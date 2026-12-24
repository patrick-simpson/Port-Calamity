// Crash marks, sound and rumble that change how a crash looks and sounds but never what it costs (the owner's rule of Dec 22).
//
//   node tools/crash/marks.mjs [--noshots]
//
//  1. A car that lands nose first gets a drawn mark on the nose, tail first on the tail (CarDamage.ex); the zone that takes the
//     hit, health, power and grip are what they were (tools/crash/bench.mjs proves that part for every scene).
//  2. A second wall at another angle inside the 0.2 s window (an inside corner) leaves one drawn mark (that it costs nothing
//     more is bench.mjs's: its corner scenes keep the saved numbers); one long wall hit again and again leaves none.
//  3. A drawn mark never reaches the wire: pack() writes the same eight bytes with or without it.
//  4. A tyre that bursts in a crash is announced once ('tyreBurst'), and only then.
//  5. A crash rumbles the pad when the player's car is either of the two cars, and not when it is neither.
//  6. With the dents not drawn (?dmg=0, and phones), a hard front hit sends no bumper or bonnet into the road (the car still
//     wears them in the picture, so that was a double); a wheel still comes off. With them drawn, both fall as before.
// Pictures (unless --noshots) in shots/crash-marks-*.png: the same wrecked car without and with the drawn mark.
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
    return { dmgOn: V.dmgOn };
  },
  car(g, a) { const V = g.game.vehicles, s = window.__m.spot; const c = V.spawn(a.kind || 'sedan', s.x + (a.dx || 0), s.z + (a.dz || 0), a.h ?? 1.5708); window.__m.c = c; V.update(1 / 60); c.vx = c.vz = 0; return c.id; },
  wall(g, a) { const G = g.game, s = window.__m.spot; const b = G.col.addBox(s.x + a.x0, s.z + a.z0, s.x + a.x1, s.z + a.z1, s.y + 3); (window.__m.dead ??= []).push(b); },
  fire(g, a) { const c = window.__m.c; c.vx = a.vx; c.vz = a.vz; c.asleep = false; c.driver = 'ai'; c.ctl.accel = 0; for (let i = 0; i < a.n; i++) g.game.vehicles.update(1 / 120); },
  info() { const c = window.__m.c, d = c.dmg; return d ? { hp: c.health, z: Array.from(d.z), ex: Array.from(d.ex), power: d.power(), grip: d.grip(), bumpF: d.bumpF, hood: d.hood } : null; },
  cleanup(g) { for (const b of window.__m.dead || []) b.y1 = -100; window.__m.dead = []; for (const c of g.game.vehicles.list.slice()) if (c !== g.game.player.vehicle) g.game.vehicles.remove(c); },
};`;

async function open(query) {
  const t = await boot({ query: 'net=0&stage=4&road=dry&season=summer&xmas=0&save=0' + query, width: 1100, height: 620 });
  t.page.on('console', (m) => { if (m.type() === 'error') console.log('NOTE  console error: ' + m.text().slice(0, 200)); });
  await t.game((g) => { g.setTime(13); g.setWeather('clear'); g.teleport(-30, 285, 1.57); g.step(30); });
  await t.page.evaluate(`(async () => { window.__plan = await import('/src/world/plan.ts'); })()`);
  await t.page.evaluate(SETUP);
  if (SHOTS) await t.page.addStyleTag({ content: '#hud,#touch,#title{display:none!important}' });
  const G = (fn, arg) => t.page.evaluate(`(${fn.toString()})(window.__game, ${JSON.stringify(arg ?? null)})`);
  const M = (name, arg) => G((g, a) => window.__m[a.n](g, a.a), { n: name, a: arg });
  return { t, G, M };
}

// ── the page with the dents drawn ──
{
  const { t, G, M } = await open('');
  const on = await M('init');
  check(on.dmgOn === true, 'dents are drawn on this page (the desktop path)');
  // Pictures: the player stands at the open ground so the town round it is drawn, and the camera looks at the car.
  const toSpot = () => G((g) => { const s = window.__m.spot; g.view(); g.teleport(s.x - 8, s.z - 8, 0.8); g.step(90); }, null);
  const shot = async (name) => { if (SHOTS) await t.shot(`shots/crash-marks-${name}.png`); };

  // 1. landing, nose first and tail first (the nose 0.6 m lower than the tail, 7 m up, rolling forward)
  const land = async (pitch) => {
    await M('cleanup'); await M('car', {});
    await G((g, a) => { const c = window.__m.c, s = window.__m.spot; c.y = c.yF = c.yR = s.y + 7; c.yF += a; c.yR -= a; c.vy = c.vyF = c.vyR = 0; c.vx = 8; c.asleep = false; c.onGround = c.onF = c.onR = false; c.driver = 'ai'; c.ctl.accel = 0; for (let i = 0; i < 360; i++) g.game.vehicles.update(1 / 120); }, pitch);
    return M('info');
  };
  const nose = await land(-0.9), tail = await land(0.9);
  check(nose && nose.ex[0] > 0.01 && nose.ex[1] === 0 && nose.ex[2] === 0 && nose.ex[3] === 0, 'landing nose first marks the nose', JSON.stringify(nose?.ex.map((v) => +v.toFixed(3))));
  check(tail && tail.ex[1] > 0.01 && tail.ex[0] === 0 && tail.ex[2] === 0 && tail.ex[3] === 0, 'landing tail first marks the tail', JSON.stringify(tail?.ex.map((v) => +v.toFixed(3))));
  check(nose && nose.z[3] > 0 && nose.z[0] === 0, 'the zone that takes the fall is still the right side, as it always was', JSON.stringify(nose?.z.map((v) => +v.toFixed(3))));
  if (SHOTS) {
    await toSpot();
    await land(-0.9);
    await G((g) => { const c = window.__m.c, s = window.__m.spot; g.view(c.x + 3.4, s.y + 1.7, c.z - 4.6, c.x, s.y + 0.6, c.z); g.step(2); });
    await G(() => { const d = window.__m.c.dmg; window.__m.keep = Array.from(d.ex); d.ex.fill(0); window.__game.step(25); });
    await shot('landing-before');
    await G(() => { const d = window.__m.c.dmg; d.ex.set(window.__m.keep); window.__game.step(25); });
    await shot('landing-after');
  }

  // 2. an inside corner: a second wall inside the window
  const corner = async (wallsAt) => {
    await M('cleanup'); await M('car', { dx: 3, dz: 1, h: 0.7853 });
    for (const w of wallsAt) await M('wall', w);
    await M('fire', { vx: 9.5, vz: 9.5, n: 120 });
    return M('info');
  };
  const two = await corner([{ x0: 10, z0: -6, x1: 11, z1: 8 }, { x0: -6, z0: 8, x1: 11, z1: 9 }]);
  const one = await corner([{ x0: 10, z0: -20, x1: 11, z1: 30 }]);
  const sum = (a) => a.reduce((p, q) => p + q, 0);
  check(two && sum(two.ex) > 0.01, 'an inside corner leaves a drawn mark for the second wall', JSON.stringify(two?.ex.map((v) => +v.toFixed(3))));
  check(one && sum(one.ex) === 0, 'one wall hit again and again leaves none', JSON.stringify(one?.ex.map((v) => +v.toFixed(3))));
  // (That the second wall costs nothing is bench.mjs's: its inside corner scenes keep the saved health, zones, power and grip.)
  if (SHOTS) {
    await corner([{ x0: 10, z0: -6, x1: 11, z1: 8 }, { x0: -6, z0: 8, x1: 11, z1: 9 }]);
    await G((g) => { const c = window.__m.c, s = window.__m.spot; g.view(c.x + 4.5, s.y + 2.4, c.z - 5, c.x, s.y + 0.6, c.z); g.step(2); });
    await G(() => { const d = window.__m.c.dmg; window.__m.keep = Array.from(d.ex); d.ex.fill(0); window.__game.step(25); });
    await shot('corner-before');
    await G(() => { const d = window.__m.c.dmg; d.ex.set(window.__m.keep); window.__game.step(25); });
    await shot('corner-after');
  }

  // 3. the wire carries nothing of it
  const wire = await G(async (g) => {
    const cd = await import('/src/ent/carDamage.ts');
    const d = new cd.CarDamage(); cd.dent(d, 0.2, 2.2, 2.3, 0.9, 12, () => 0.9, 7);
    const a = new DataView(new ArrayBuffer(8)), b = new DataView(new ArrayBuffer(8));
    cd.pack(d, a, 0); cd.mark(d, 0.9, 0, 2.3, 0.9, 14); cd.mark(d, 0, -2.3, 2.3, 0.9, 14); cd.pack(d, b, 0);
    let same = true; for (let i = 0; i < 8; i++) if (a.getUint8(i) !== b.getUint8(i)) same = false;
    const o = new Float32Array(8); cd.shaderValues(d, 2.3, 0.9, o, 0);
    return { same, ex: Array.from(d.ex), drawn: Array.from(o.slice(0, 4)), z: Array.from(d.z) };
  });
  check(wire.same && wire.ex[2] > 0 && wire.ex[1] > 0, 'a drawn mark changes none of the eight bytes sent to others', JSON.stringify(wire.ex.map((v) => +v.toFixed(3))));
  check(wire.drawn.every((v, i) => Math.abs(v - Math.min(1, wire.z[i] + wire.ex[i])) < 1e-6), 'the shader is given the zone plus the mark, never more than 1');

  // 4. tyre bursts are announced, once each
  const burst = await G((g) => {
    const G2 = g.game, V = G2.vehicles; let n = 0, made = 0; const seen = [];
    G2.on('tyreBurst', (e) => { n++; seen.push(e.vehicle.id); });
    const s = window.__m.spot; let tyres = 0, hits = 0;
    for (let i = 0; i < 80; i++) {
      V.fxSeed = 1000 + i * 37;
      const c = V.spawn('sedan', s.x + (i % 8) * 6, s.z + 30 + ((i / 8) | 0) * 6, 0); V.update(1 / 60);
      c.hitT = 0; V.impact(c, 15, null, c.x + 0.9, c.z + 1.4, 0); hits++;
      const d = c.dmg; if (d && d.tyres) tyres++;
      V.remove(c);
    }
    return { n, tyres, hits, unique: new Set(seen).size };
  });
  check(burst.tyres > 5 && burst.n === burst.tyres && burst.unique === burst.n, 'a burst tyre is announced once, and only then', JSON.stringify(burst));

  // 5. rumble
  const rumble = await G((g) => {
    const G2 = g.game, V = G2.vehicles; let n = 0; const old = G2.input.rumble; G2.input.rumble = () => { n++; };
    const id = g.drive('sedan'); const mine = V.list.find((c) => c.id === id);
    const other = V.spawn('sedan', mine.x + 20, mine.z + 20, 0);
    const out = {};
    n = 0; G2.emit('impact', { vehicle: mine, speed: 10, other: null, x: 0, z: 0 }); out.driver = n;
    n = 0; G2.emit('impact', { vehicle: other, speed: 10, other: mine, x: 0, z: 0 }); out.struck = n;
    n = 0; G2.emit('impact', { vehicle: other, speed: 10, other: null, x: 0, z: 0 }); out.neither = n;
    n = 0; G2.emit('impact', { vehicle: other, speed: 4, other: mine, x: 0, z: 0 }); out.soft = n;
    G2.input.rumble = old; V.remove(other); G2.player.exit();
    return out;
  });
  check(rumble.driver === 1 && rumble.struck === 1 && rumble.neither === 0 && rumble.soft === 0, 'the pad rumbles when the player\'s car is either car, and not for a bump or a stranger\'s crash', JSON.stringify(rumble));

  // 6a. dents drawn: parts fall as they always did
  await M('cleanup');
  const parts = await G((g) => {
    const V = g.game.vehicles, s = window.__m.spot, count = () => { const n = {}; for (const p of V.loose.list()) n[p.kind] = (n[p.kind] ?? 0) + 1; return n; };
    const before = count(), c = V.spawn('sedan', s.x, s.z + 60, 0); V.update(1 / 60); c.hitT = 0; V.impact(c, 18, null, c.x, c.z + 2.3, 0);
    const after = count(); return [0, 2].map((k) => (after[k] ?? 0) - (before[k] ?? 0)).join(',');
  });
  check(parts === '1,1', 'with the dents drawn a hard front hit still drops the bumper and the bonnet', parts);
  await t.close();
}

// ── the page with the dents not drawn ──
{
  const { t, G, M } = await open('&dmg=0');
  const on = await M('init');
  check(on.dmgOn === false, 'dents are not drawn on this page (?dmg=0, as on a phone)');
  const parts = await G((g) => {
    const V = g.game.vehicles, s = window.__m.spot; const out = {};
    const c = V.spawn('sedan', s.x, s.z + 60, 0); V.update(1 / 60); c.hitT = 0; V.impact(c, 18, null, c.x, c.z + 2.3, 0);
    out.front = V.loose.list().map((p) => p.kind).sort().join(','); out.bumpF = c.dmg.bumpF; out.hood = c.dmg.hood;
    const w = V.spawn('sedan', s.x + 20, s.z + 60, 0); V.update(1 / 60);
    // A corner hard enough to take a wheel (try a few starts: the wheel is a 60 % chance).
    out.wheel = false;
    for (let i = 0; i < 12 && !out.wheel; i++) { V.fxSeed = 5 + i * 101; w.dmg = null; w.hitT = 0; const before = V.loose.list().length; V.impact(w, 22, null, w.x + 0.8, w.z + 2.1, 0); out.wheel = V.loose.list().length > before && w.dmg.wheelOff !== 0; }
    return out;
  });
  check(parts.front === '' && parts.bumpF === 2 && parts.hood === 1, 'with the dents not drawn no bumper or bonnet lies in the road, and the damage record is as before', JSON.stringify(parts));
  check(parts.wheel, 'with the dents not drawn a wheel still comes off');
  if (SHOTS) {
    await G((g) => { const s = window.__m.spot; g.view(); g.teleport(s.x - 8, s.z - 8, 0.8); g.step(90); });
    await G((g) => { const V = g.game.vehicles, s = window.__m.spot; V.list.slice().forEach((c) => V.remove(c)); const c = V.spawn('sedan', s.x, s.z, 1.5708); V.update(1 / 60); window.__m.c = c; c.hitT = 0; V.impact(c, 18, null, c.x + 2.3, c.z, 0); g.view(s.x + 6, s.y + 2.0, s.z - 6, s.x + 1, s.y + 0.6, s.z); for (let i = 0; i < 90; i++) V.update(1 / 60); g.step(2); });
    await t.shot('shots/crash-marks-phone-after.png');
    // What it looked like: the same crash with the second bumper (and the bonnet) in the road as well.
    await G((g) => { const V = g.game.vehicles, c = window.__m.c; V.loose.drop(c.x + 2.4, c.y, c.z, c.h, true, c.hl, c.spec.width, 3, 0, c.color, () => 0.5); V.loose.hood(c, c.hl, c.hw, c.spec.height, c.color, () => 0.5); for (let i = 0; i < 90; i++) V.update(1 / 60); g.step(2); });
    await t.shot('shots/crash-marks-phone-before.png');
  }
  await t.close();
}

console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
