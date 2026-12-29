// A car's number is used again for another car, and the list of cars in a paint of their own (protocol.ts, Paints) must not
// hand the first one's paint to it. LOCAL services.
//
//   node tools/net/paints.mjs
//
// Winter, when no visitors' cars are about: the only car in such a paint is the one B leaves. A hosts, B and C are guests.
//  1. C drops out, the painted car goes, C comes back: C's list is empty again, and the next car with that number has the
//     same colour for everybody.
//  2. The same with a host that never sends an empty list (an older page sends none at all): C has forgotten by itself.
//  3. C stays. B hosts for a while as an older page does (no lists), the car goes, A hosts again: the same.
// Prints PASS or FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import net from 'node:net';
import { createServer } from 'node:http';
import { services, check, failures, sleep, wait, rolesSoon, modes } from './hardlib.mjs';

const MAIN = 8941, LOOKUP = 8942, BACKUP = 8943, RELAY = 8944, CLOOKUP = 8945;
const S = services({ main: MAIN, lookup: LOOKUP, backup: BACKUP });
const via = `${S.viaMain}&season=winter&xmas=0&netprobe=3&stage=4`;
// C's way to main, which can be cut (as in back.mjs).
const relay = { cut: false, conns: new Set() };
const relayServer = net.createServer((client) => {
  if (relay.cut) { client.destroy(); return; }
  const up = net.connect(MAIN, '127.0.0.1');
  relay.conns.add(client);
  client.pipe(up); up.pipe(client);
  for (const [a, b] of [[client, up], [up, client]]) { a.on('error', () => {}); a.on('close', () => { relay.conns.delete(client); b.destroy(); }); }
}).listen(RELAY, '127.0.0.1');
const cLookup = createServer((req, res) => {
  if (req.url.split('?')[0] !== '/main') { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': req.headers.origin ?? '*' }).end(JSON.stringify({ u: `http://127.0.0.1:${RELAY}` }));
}).listen(CLOOKUP, '127.0.0.1');

const VISITOR = 0x9b59b6;
/** The town's car with this number on a page. */
const numbered = (t, n) => t.ask((g, n) => { const s = g.net.cars.shared, v = s.mode === 'guest' ? s.carOf(n) : s.findCar(n); return v && !v.removed ? `${v.spec.kind} ${v.color.toString(16)}` : 'nothing'; }, n);
const told = (t) => t.ask((g) => [...g.net.cars.shared.paints.keys()]);

S.startMain(); S.startBackup();
try {
  if (!(await S.up(MAIN)) || !(await S.up(BACKUP))) throw new Error('the local services did not start');
  const A = await S.visitor('A', via);
  await A.until((x) => x.status === 'online');
  const B = await S.visitor('B', via), C = await S.visitor('C', via.replace(String(LOOKUP), String(CLOOKUP))), all = [A, B, C];
  await B.pin(true); await C.pin(true);
  const together = async (host) => {
    await wait(async () => (await Promise.all(all.map((t) => t.net()))).every((x) => x.home === 'main' && x.status === 'online' && x.count === 3), 120000, 500);
    return wait(async () => { const r = await rolesSoon(all, 5000); return r && r.host === host ? r : null; }, 60000);
  };
  check(!!(await together(A)), 'three in town: A the host, B and C its guests', await modes(all));
  const lawn = { x: -300, z: 330 };
  await A.go(lawn.x + 20, lawn.z + 12); await B.go(lawn.x, lawn.z); await C.go(lawn.x + 16, lawn.z + 15); await sleep(3000);

  /** B leaves a purple hatchback: its place and its number, once everybody has it. */
  const leave = async () => {
    await B.go(lawn.x, lawn.z); await sleep(1500);
    await B.ask((g, c) => { const p = g.player, v = g.vehicles.spawn('hatch', p.x, p.z, p.h, c); p.enter(v, true); }, VISITOR);
    await sleep(2500);
    const at = await B.car();
    await B.ask((g) => { g.player.exit(true); }); await B.go(at.x - 6, at.z + 3);
    const n = await wait(() => A.ask((g, [x, z, c]) => { let n = 0; g.net.cars.shared.sim.eachShared((w, v) => { if (v.color === c && Math.hypot(v.x - x, v.z - z) < 3) n = w; }); return n; }, [at.x, at.z, VISITOR]), 15000);
    let ls = [];
    const ok = n && await wait(async () => { ls = await Promise.all(all.map((t) => numbered(t, n))); return ls.every((l) => l === `hatch ${VISITOR.toString(16)}`); }, 15000);
    check(!!ok, 'B leaves a car in a paint of its own: the same for everybody', `number ${n}: ${ls.join(' || ')}`);
    return n;
  };
  /** The host's own copy goes off the street, as when it is driven away or towed. */
  const gone = async (host, n) => { await host.ask((g, n) => { const v = g.net.cars.shared.findCar(n); if (v) g.vehicles.remove(v); }, n); return wait(() => host.ask((g, n) => !g.net.cars.shared.findCar(n) && !g.net.cars.shared.sim.widUsed[n], n), 10000); };
  /** The next car the host numbers gets this number (its counter put just before it, instead of waiting for it to come round). */
  const again = async (n, what) => {
    const got = await A.ask((g, [n, x, z]) => { const t = g.net.cars.shared.sim, v = g.vehicles.spawn('sedan', x, z, 0); t.lastWid = n === 1 ? 255 : n - 1; return t.abandon(v); }, [n, lawn.x + 8, lawn.z + 4]);
    let ls = [];
    await wait(async () => { ls = await Promise.all(all.map((t) => numbered(t, n))); return ls.every((l) => l.startsWith('sedan')); }, 15000);
    await sleep(1000); ls = await Promise.all(all.map((t) => numbered(t, n)));
    check(got === n && ls[0].startsWith('sedan') && ls.every((l) => l === ls[0]), what, `number ${got}, was ${n}: ${ls.join(' || ')}`);
    await gone(A, n); await sleep(1500);
  };

  for (const older of [false, true]) {
    const n = await leave(), as = older ? ' (a host that sends no empty list)' : '';
    const had = await told(C);
    relay.cut = true; for (const c of relay.conns) c.destroy();
    const out = await wait(async () => { const x = await C.net(); return x.home === 'backup' && x.status === 'online'; }, 60000);
    await wait(async () => (await A.net()).count === 2, 20000);
    await gone(A, n); await sleep(2000);
    if (older) await A.ask((g) => { g.net.cars.shared.sendPaints = () => {}; });
    relay.cut = false;
    const r = await together(A);
    await sleep(2500);
    const now = await told(C);
    check(had.includes(n) && !!out && !!r && now.length === 0, `C drops out, that car goes, C comes back and has forgotten its paint${as}`, `C's list ${JSON.stringify(had)}, now ${JSON.stringify(now)}`);
    await again(n, `the next car with that number has one colour on all three screens${as}`);
    if (older) await A.ask((g) => { delete g.net.cars.shared.sendPaints; });
  }
  {
    const n = await leave();
    await B.ask((g) => { g.net.cars.shared.sendPaints = () => {}; });
    await B.pin(false); await A.pin(true);
    const b = await together(B);
    await gone(B, n); await sleep(1500);
    await A.pin(false); await B.pin(true);
    const a = await together(A);
    await sleep(2500);
    const now = await told(C);
    check(!!b && !!a && now.length === 0, 'B hosts for a while without lists, the car goes, A hosts again: C has forgotten its paint', `C's list ${JSON.stringify(now)}`);
    await again(n, 'and the next car with that number has one colour on all three screens');
  }
  for (const t of all) check(!t.errs().length, `${t.tag}: no errors`, t.errs().slice(0, 2).join(' | ').slice(0, 400));
} catch (e) { check(false, 'the test ran to the end', String(e?.stack || e).slice(0, 600)); } finally { await S.end(); relayServer.close(); cLookup.close(); for (const c of relay.conns) c.destroy(); }
console.log(`${failures() ? failures() + ' FAILED' : 'ALL PASS'} (${((Date.now() - S.t0) / 60000).toFixed(1)} min)`);
process.exit(failures() ? 1 : 0);
