// Out of town and back again (Dec 24): the cars a player takes or leaves while the connection is away are one car for everybody
// once they are back. LOCAL services.
//
//   node tools/net/back.mjs
//
// A hosts, B and C are guests (or, on a slow machine, B does: it is all the same to these).
//  1. The main service stops, and everybody plays on. B gets into a car that was left standing in the street, and C leaves a car
//     of C's own there. Main is back: B sits in the one car there is, and C's stands there for everybody. B gets out: still one.
//  2. C alone drops out, at the wheel. The host stands C's car where it was last seen; C drives on, and comes back in it.
//  3. C alone drops out on foot, gets into a car parked at the kerb, and comes back in it.
//  4. C alone drops out at the wheel, gets out while away, and comes back on foot.
//  5. C alone drops out, takes one of the town's MOVING cars, and comes back in it: the town's own, which drove on, is gone.
//  6. The same, but C gets out of it while away and comes back on foot: the town's drives on, and C's is not there as well.
//  7. A hydrant or the like that B knocks over north of z -2400 is down for everybody.
// Prints PASS or FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import net from 'node:net';
import { createServer } from 'node:http';
import { services, check, failures, sleep, wait, rolesSoon, modes, onFoot, propsNear, knock, pickParked } from './hardlib.mjs';

const MAIN = 8931, LOOKUP = 8932, BACKUP = 8933, RELAY = 8934, CLOOKUP = 8935;
const S = services({ main: MAIN, lookup: LOOKUP, backup: BACKUP });
const via = `${S.viaMain}&season=summer&xmas=0&netprobe=3&stage=4`;
const viaC = via.replace(String(LOOKUP), String(CLOOKUP));
// C's way to main, as in hard2.mjs. cut: no way through. hold: nothing gets through either way, and nobody is told.
const relay = { cut: false, hold: false, conns: new Set() };
const relayServer = net.createServer((client) => {
  if (relay.cut) { client.destroy(); return; }
  const c = { client, up: net.connect(MAIN, '127.0.0.1'), toUp: [], toClient: [], upGone: false };
  relay.conns.add(c);
  client.on('data', (d) => { if (relay.hold) c.toUp.push(d); else c.up.write(d); });
  c.up.on('data', (d) => { if (relay.hold) c.toClient.push(d); else client.write(d); });
  c.up.on('close', () => { c.upGone = true; if (!relay.hold) client.destroy(); });
  c.up.on('error', () => {});
  client.on('close', () => { relay.conns.delete(c); c.up.destroy(); });
  client.on('error', () => {});
}).listen(RELAY, '127.0.0.1');
const release = () => { relay.hold = false; for (const c of relay.conns) { if (c.upGone) { c.client.resetAndDestroy(); continue; } for (const d of c.toUp.splice(0)) c.up.write(d); for (const d of c.toClient.splice(0)) c.client.write(d); } };
const cLookup = createServer((req, res) => {
  if (req.url.split('?')[0] !== '/main') { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': req.headers.origin ?? '*' }).end(JSON.stringify({ u: `http://127.0.0.1:${RELAY}` }));
}).listen(CLOOKUP, '127.0.0.1');
/** Every car of this kind and colour within r of a place on a page, somebody else's included. */
const near = (t, at, r, kind, color) => t.ask((g, [x, z, r, kind, color]) => [...g.vehicles.list, ...g.vehicles.ghostList].filter((v) => !v.removed && v.spec.kind === kind && v.color === color && Math.hypot(v.x - x, v.z - z) < r)
  .map((v) => `${v.x.toFixed(1)},${v.z.toFixed(1)}${v.shared ? ' town' : ''}${v.driver ? ' ' + v.driver : ''}`), [at.x, at.z, r, kind, color]);
async function once(ts, at, r, kind, color, what) {
  let ls = [];
  const ok = await wait(async () => { ls = await Promise.all(ts.map((t) => near(t, at, r, kind, color))); return ls.every((l) => l.length === 1); }, 20000, 500);
  // (And it stays so.)
  if (ok) { await sleep(2500); ls = await Promise.all(ts.map((t) => near(t, at, r, kind, color))); }
  check(!!ok && ls.every((l) => l.length === 1), what, ts.map((t, i) => `${t.tag}: ${ls[i].join(' + ') || 'nothing'}`).join(' || '));
}
// (Each in a paint nothing else in town has: a parked car of the same kind and colour is another car, not this one twice.)
let paint = 0x31a7c0;
const mount = (t, kind) => t.ask((g, [kind, color]) => { const p = g.player, v = g.vehicles.spawn(kind, p.x, p.z, p.h, color); p.enter(v, true); return { kind, color: v.color }; }, [kind, paint += 0x050301]);
const down = async (t) => { const at = await t.car(); await t.ask((g) => { g.player.exit(true); }); return at; };
/** Into the car standing there, as the door would let them. */
const into = (t, at) => t.ask((g, [x, z]) => { const v = g.vehicles.list.find((q) => !q.removed && q.driver === null && Math.hypot(q.x - x, q.z - z) < 1.5); if (!v) return null; g.player.enter(v, true); return { kind: v.spec.kind, color: v.color }; }, [at.x, at.z]);
/** The car this player is in, put down some meters on. */
const shift = (t, dx, dz) => t.ask((g, [dx, dz]) => { const v = g.player.vehicle; v.x += dx; v.z += dz; v.vx = v.vz = 0; return { x: v.x, z: v.z }; }, [dx, dz]);

S.startMain(); S.startBackup();
try {
  if (!(await S.up(MAIN)) || !(await S.up(BACKUP))) throw new Error('the local services did not start');
  const A = await S.visitor('A', via);
  await A.until((x) => x.status === 'online');
  const B = await S.visitor('B', via), C = await S.visitor('C', viaC), all = [A, B, C];
  await B.pin(true); await C.pin(true);
  const together = async () => {
    await wait(async () => (await Promise.all(all.map((t) => t.net()))).every((x) => x.home === 'main' && x.status === 'online' && x.count === 3), 120000, 500);
    return rolesSoon(all, 60000);
  };
  /** C's connection falls, and finds only the backup until back() is called. */
  const away = async (at = null) => {
    relay.cut = true;
    for (const c of relay.conns) c.client.destroy();
    // (Something C does in the first moment alone, while the street is still as the town had it.)
    if (at) { await wait(async () => (await C.net()).traffic.mode === 'local', 20000, 60); await at(); }
    const on = await wait(async () => { const n = await C.net(); return n.home === 'backup' && n.status === 'online'; }, 60000);
    await wait(async () => (await A.net()).count === 2, 20000);
    await sleep(4000);
    check(!!on, 'C is out of town', await modes(all));
    return async () => { relay.cut = false; return together(); };
  };
  let r = await together();
  check(!!r, 'three in town: one the host, the others its guests', await modes(all));
  const lawn = { x: -300, z: 330 };

  // ── 1 ──
  await A.go(lawn.x + 20, lawn.z + 30); await C.go(lawn.x + 24, lawn.z + 30); await B.go(lawn.x + 10, lawn.z + 4);
  await sleep(3000);
  const coupe = await mount(B, 'coupe'); await sleep(1500);
  const p1 = await down(B); await B.go(p1.x + 6, p1.z + 4);
  await once(all, p1, 8, 'coupe', coupe.color, 'B leaves a car in the street: it is there once');
  await S.stopMain();
  await wait(async () => (await Promise.all(all.map((t) => t.net()))).every((x) => x.home === 'backup' && x.status === 'online'), 90000, 500);
  await sleep(2000);
  const got = await into(B, p1);
  await C.go(lawn.x - 20, lawn.z + 4); await sleep(500);
  const muscle = await mount(C, 'muscle'); await sleep(1500);
  const p3 = await down(C); await C.go(p3.x + 6, p3.z + 5); await sleep(1500);
  S.startMain(); await S.up(MAIN);
  r = await together();
  check(!!got && !!r, 'the town goes away and comes back; meanwhile B has got into that car and C has left another', await modes(all));
  await once(all, p1, 12, 'coupe', coupe.color, 'the car B sits in is there once, for everybody');
  check((await B.car())?.kind === 'coupe', 'and B is still in it');
  await once(all, p3, 8, 'muscle', muscle.color, 'the car C left while the town was away stands there for everybody');
  const p2 = await down(B); await B.go(p2.x + 6, p2.z + 5); await sleep(4000);
  await once(all, p1, 14, 'coupe', coupe.color, 'B gets out: still one');

  // ── 2 ──
  await C.go(lawn.x - 34, lawn.z + 8); await A.go(lawn.x - 20, lawn.z + 34); await sleep(2500);
  const pick = await mount(C, 'pickup'); await sleep(2500);
  const q1 = await C.car();
  // (As a dropped Wi-Fi does it: C hears nothing for a minute, and is not told why.)
  relay.hold = true;
  await sleep(4000); await shift(C, 0, 14);
  await wait(async () => (await A.net()).count === 2, 90000);
  await sleep(4000);
  await once([A, B], q1, 10, 'pickup', pick.color, 'C drops out at the wheel: the car stands where it was last seen');
  release();
  await sleep(2000); await together(); await sleep(1500);
  await once(all, q1, 40, 'pickup', pick.color, 'C comes back in it, some way on: there is one');
  const q2 = await down(C); await C.go(q2.x + 6, q2.z); await sleep(3000);
  await once(all, q1, 40, 'pickup', pick.color, 'and one when C gets out');

  // ── 3 ──
  const spot = await C.ask(pickParked, [lawn.x, lawn.z, 0, 250, []]);
  await C.go(spot.x + 3, spot.z); await sleep(2500);
  let back = await away();
  const own = await into(C, spot); await sleep(500);
  await back(); await sleep(1500);
  if (own) await once(all, spot, 4, own.kind, own.color, 'C comes back in a car that was parked at the kerb: there is one'); else check(false, 'C gets into the parked car', JSON.stringify(spot));
  const s2 = await down(C); await C.go(s2.x + 5, s2.z + 5); await sleep(3000);
  await once(all, spot, 4, own.kind, own.color, 'and one when C gets out');

  // ── 4 ──
  await C.go(lawn.x - 34, lawn.z - 8); await sleep(2500);
  const van = await mount(C, 'van'); await sleep(2500);
  const v1 = await C.car();
  back = await away();
  await shift(C, 0, -9); await sleep(500);
  await down(C); await sleep(1500);
  await back(); await sleep(1500);
  await once(all, v1, 30, 'van', van.color, 'C drops out at the wheel, gets out, and comes back on foot: there is one');

  // ── 5 and 6 ──
  /** Is the town's car with this number on this screen, and what is it? */
  const numbered = (t, n) => t.ask((g, n) => { const s = g.net.cars.shared, v = s.mode === 'guest' ? s.carOf(n) : s.findCar(n); return v && !v.removed ? { kind: v.spec.kind, color: v.color, driver: v.driver, x: +v.x.toFixed(1), z: +v.z.toFixed(1) } : null; }, n);
  for (const out of [false, true]) {
    let done = false, why = '';
    for (let k = 0; k < 4 && !done; k++) {
      // (By a street that has traffic; and not a car the host has given up on by the time C is back: then another try.)
      await A.go(-300, 330); await B.go(-290, 330); await C.go(-300, 300); await sleep(4000);
      const cars = await C.ask((g) => { const o = []; g.net.cars.shared.eachShown((n, v) => { if (v.driver === 'ai' && !v.wreck && !/police|cruiser|bus|fire|engine|truck/.test(v.spec.kind)) o.push([n, Math.hypot(v.x - g.player.x, v.z - g.player.z)]); }); return o.sort((a, b) => a[1] - b[1]).map((q) => q[0]); });
      const known = await C.ask((g, ns) => { window.__took = new Map(ns.map((n) => [n, g.net.cars.shared.carOf(n)])); return ns.length; }, cars);
      let took = null, town = null;
      const home = await away(async () => { took = await C.ask((g) => { for (const [n, v] of window.__took) if (v && !v.removed && v.driver === 'ai') { g.player.enter(v, true); v.vx = v.vz = 0; v.ctl.accel = 0; return { n, kind: v.spec.kind, color: v.color }; } return null; }); await C.calm(); town = took ? await numbered(A, took.n) : null; });
      // (A driver thrown out of a car is a wanted star, and the Patrol arrests whoever sits still in it: C would wake up at the station, on foot.)
      await C.calm();
      const at = took ? await C.car() : null;
      if (took && at && out) { await down(C); await C.go(at.x + 4, at.z + 4); await sleep(1000); }
      const last = took ? await numbered(A, took.n) : null;
      const asked = (await C.net()).cars.copiesGone;
      await home(); await sleep(1500);
      if (!took || !at || !town || (!last && !out) || town.driver !== 'ai' || town.kind !== took.kind || town.color !== took.color) { why = `${known} moving cars; took ${JSON.stringify(took)}, the town had ${JSON.stringify(last)}`; await onFoot(C); continue; }
      if (!out) {
        let ls = [];
        await wait(async () => { ls = await Promise.all(all.map((t) => numbered(t, took.n))); return ls.every((v) => !v); }, 15000, 500);
        await sleep(2500); ls = await Promise.all(all.map((t) => numbered(t, took.n)));
        // (Out of the traffic, which would push it along while it is looked for.)
        // (Gone because the host was asked, not because it gave the car up by itself, as it does with one nobody can see.)
        const byAsking = (await C.net()).cars.copiesGone > asked;
        if (!byAsking && ls.every((v) => !v)) { why = 'the host never took the town\'s own away for C, or gave it up first'; console.log(`NOTE  ${why}`); await down(C); continue; }
        const mine = await C.ask((g) => { const v = g.player.vehicle; if (!v) return null; v.x = -334; v.z = 338; v.vx = v.vz = 0; g.vehicles.wake(v); return { kind: v.spec.kind, x: v.x, z: v.z }; });
        check(ls.every((v) => !v) && mine?.kind === took.kind, 'C takes a moving car while away and comes back in it: the town no longer has one as well', `the town's drove at ${town.x},${town.z}; C came back in the ${mine?.kind ?? 'nothing'} at ${mine?.x.toFixed(1)},${mine?.z.toFixed(1)}; still the town's: ${all.map((t, i) => `${t.tag} ${ls[i] ? JSON.stringify(ls[i]) : 'no'}`).join(', ')}`);
        await once(all, mine ?? at, 5, took.kind, took.color, 'and C\'s is there once for everybody');
        await down(C); await sleep(4000);
        await once(all, mine ?? at, 8, took.kind, took.color, 'C gets out: still one');
        done = true;
      } else {
        // (Unless the town's own has come to stand just there. Or the host has given it up by now, out of everybody's sight: then there is none.)
        const ls = await Promise.all(all.map((t) => near(t, at, 6, took.kind, took.color))), own = await numbered(A, took.n);
        if (own && Math.hypot(own.x - at.x, own.z - at.z) < 12) { why = `the town's own is at ${own.x},${own.z}; C left it at ${at.x.toFixed(1)},${at.z.toFixed(1)}`; console.log(`NOTE  ${why}`); continue; }
        check(ls.every((l) => l.length === 0), 'C takes a moving car while away, gets out and comes back on foot: the town\'s drives on, and there is no second one', `C left it at ${at.x.toFixed(1)},${at.z.toFixed(1)}, the town's is ${own ? `at ${own.x},${own.z}` : 'gone by now'}; there: ${all.map((t, i) => `${t.tag}: ${ls[i].join(' + ') || 'nothing'}`).join(' || ')}`);
        done = true;
      }
    }
    if (!done) check(false, `C takes a moving car while away${out ? ' and leaves it' : ''}`, `no such car in four tries: ${why}`);
  }

  // ── 7 ──
  const dock = { x: -523, z: -2602 };
  await A.go(dock.x + 12, dock.z + 8); await B.go(dock.x, dock.z); await C.go(dock.x + 16, dock.z + 10); await sleep(4000);
  const p = (await B.ask(propsNear, [dock.x, dock.z, 90])).find((q) => q.z < -2410);
  await B.go(p.x + 2, p.z); await sleep(2500);
  await B.ask(knock, [p.x, p.z, 3, 0]);
  const stands = (t) => t.ask((g, [x, z]) => { let up = false; g.col.forProps(x, z, 0.3, (q) => { if (Math.hypot(q.x - x, q.z - z) < 0.05) up = true; }); return up; }, [p.x, p.z]);
  let st = [];
  const fell = await wait(async () => { st = await Promise.all(all.map(stands)); return st.every((s) => !s); }, 10000);
  check(!!fell, 'something B knocks over in the far north is down for everybody', `${p.kind} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}; still standing: ${all.filter((_, i) => st[i]).map((t) => t.tag).join(', ') || 'nowhere'}`);
  // Two things in one place on the wire (one far north, one far south) would be mistaken for each other.
  const same = await A.ask((g) => { const seen = new Map(), out = []; g.col.forProps(0, -1000, 4000, (q) => { if (!q.breakable && !q.hard) return; const k = `${Math.round(q.x * 2)},${Math.round((q.z < -2400 ? q.z + 3276.8 : q.z) * 2)}`, had = seen.get(k); if (had !== undefined && Math.abs(had - q.z) > 3000) out.push(k); seen.set(k, q.z); }); return { n: seen.size, out }; });
  check(same.n > 100 && same.out.length === 0, 'and nothing in the far south goes by the same number', `${same.n} things looked at, ${same.out.length} shared`);
  const c = (await C.net()).cars, h = (await A.net()).cars;
  console.log(`NOTE  C asked for ${c.copyAsks} copies, ${c.copiesGone} gone; handed over ${c.awayHanded}; the host refused ${h.refused} (${h.lastRefused || 'none'})`);
  for (const t of all) check(!t.errs().length, `${t.tag}: no errors`, t.errs().slice(0, 2).join(' | ').slice(0, 400));
} catch (e) { check(false, 'the test ran to the end', String(e?.stack || e).slice(0, 600)); } finally { await S.end(); relayServer.close(); cLookup.close(); for (const c of relay.conns) { c.client.destroy(); c.up.destroy(); } }
console.log(`${failures() ? failures() + ' FAILED' : 'ALL PASS'} (${((Date.now() - S.t0) / 60000).toFixed(1)} min)`);
process.exit(failures() ? 1 : 0);
