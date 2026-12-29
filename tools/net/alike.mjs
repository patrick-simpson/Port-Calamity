// The town's cars are the same cars on every screen (Dec 24): their colour, what they are, and once each. LOCAL services.
//
//   node tools/net/alike.mjs            (by itself it asks for summer, when a third of the traffic is visitors' cars)
//
// A hosts, B and C are guests.
//  1. visitors: their cars come in paints that are in no kind's list; A, B and C see the same colour on every one.
//  2. North of z -2400 (a third of a mile of Tepid Falls, and two bicycle docks) cars and people are where the host has them.
//     B drives a car in such a paint and gets out: it is the town's now, there once, in that paint for everybody.
//  3. B rides an e-scooter and gets off, then a bicycle and leaves town on it: both stand there as what they are, for everybody.
//     C can take the bicycle and leave it again, and a new host shows the same two.
//  4. Cars standing in the street when the main service goes away for a while: everybody plays on, and when the town is
//     back each stands there once (a guest kept its own copy inside the one it was shown).
//  5. Two players meet head on from 44 m: fast enough that both are thrown from their cars (ent/player.ts DRIVER_THROW). The
//     cars still do not pass through each other, and stand in the street once each on both screens.
// Prints PASS or FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import { services, check, failures, sleep, wait, rolesSoon, modes, look, lookText } from './hardlib.mjs';

const MAIN = 8921, LOOKUP = 8922, BACKUP = 8923;
const S = services({ main: MAIN, lookup: LOOKUP, backup: BACKUP });
const via = `${S.viaMain}&season=summer&xmas=0&netprobe=5&stage=4`; // stage 4: every street open, or nothing drives up north
const VISITOR = 0x9b59b6;
/** The town's cars within r of a place on a page, as [kind, colour, standing?]. */
const near = (t, at, r = 3) => t.ask((g, [x, z, r]) => [...g.vehicles.list, ...g.vehicles.ghostList].filter((v) => !v.removed && Math.hypot(v.x - x, v.z - z) < r).map((v) => ({ kind: v.spec.kind, color: v.color.toString(16), driver: v.driver ?? 'nobody', x: +v.x.toFixed(1), z: +v.z.toFixed(1) })), [at.x, at.z, r]);
const only = (l, kind, color) => l.length === 1 && l[0].kind === kind && l[0].color === color.toString(16);
/** Two of a kind in one place (cycles in a rack stand 0.9 m apart, so hardlib's look() will not do here). */
const twice = (t, at, r) => t.ask((g, [x, z, r]) => { const l = g.vehicles.list.filter((v) => !v.removed && Math.hypot(v.x - x, v.z - z) < r), out = []; l.forEach((a, i) => l.slice(i + 1).forEach((b) => { if (Math.hypot(a.x - b.x, a.z - b.z) < 0.5) out.push(`${a.spec.kind}${a.shared ? ' (town)' : ''} and ${b.spec.kind}${b.shared ? ' (town)' : ''}`); })); return out; }, [at.x, at.z, r]);
/** Everybody sees one car there, this kind and colour. */
async function alike(ts, at, kind, color, what) {
  let ls = [];
  const ok = await wait(async () => { ls = await Promise.all(ts.map((t) => near(t, at))); return ls.every((l) => only(l, kind, color)); }, 15000);
  check(!!ok, what, ts.map((t, i) => `${t.tag}: ${ls[i].map((c) => `${c.kind} ${c.color}`).join(' + ') || 'nothing'}`).join('; '));
}
/** A vehicle of this kind made beside the player, and the player on it. */
const mount = (t, kind, color) => t.ask((g, [kind, color]) => { const p = g.player, v = g.vehicles.spawn(kind, p.x, p.z, p.h, color ?? undefined); p.enter(v, true); return { ok: p.vehicle === v, color: v.color, x: v.x, z: v.z }; }, [kind, color]);
const down = async (t) => { const at = await t.car(); await t.ask((g) => { g.player.exit(true); }); return at; };

S.startMain(); S.startBackup();
try {
  if (!(await S.up(MAIN)) || !(await S.up(BACKUP))) throw new Error('the local services did not start (run `npm install` in server/ once)');
  const A = await S.visitor('A', via);
  await A.until((x) => x.status === 'online');
  let B = await S.visitor('B', via), C = await S.visitor('C', via);
  await B.pin(true); await C.pin(true);
  const all = [A, B, C];
  await Promise.all(all.map((t) => t.until((x) => x.status === 'online' && x.count === 3, 60000)));
  let r = await wait(async () => { const x = await rolesSoon(all, 5000); return x && x.host === A ? x : null; }, 60000);
  check(!!r && r.host === A, 'three in town: A the host, B and C its guests', await modes(all));
  const ids = (n) => n.traffic.cars;

  // ── 1. The visitors ──
  {
    const lists = await A.page.evaluate(async () => { const { SPECS } = await import('/src/ent/vehicleSpecs.ts'); return Object.fromEntries(Object.entries(SPECS).map(([k, s]) => [k, s.colors])); });
    const at = await A.me();
    await B.go(at.x + 4, at.z + 1.5); await C.go(at.x - 4, at.z + 1.5);
    await sleep(4000);
    let wrong = 0, same = 0; const odd = new Set(), bad = new Set();
    for (const end = Date.now() + 45000; Date.now() < end;) {
      const [a, b, c] = (await Promise.all(all.map((t) => t.net()))).map(ids);
      for (const h of a) for (const g of [b, c]) {
        const o = g.find((k) => k.id === h.id);
        if (!o) continue;
        if (!lists[h.kind].includes(h.color)) odd.add(h.id);
        if (o.kind === h.kind && o.color === h.color) same++; else { wrong++; bad.add(`${h.kind} ${h.color.toString(16)} shown as ${o.kind} ${o.color.toString(16)}`); }
      }
      if (odd.size >= 3 && same > 60) break;
      await sleep(400);
    }
    const st = (await A.net()).traffic;
    check(odd.size >= 1 && same > 0 && wrong === 0, 'visitors: every car has one colour, on all three screens', `${odd.size} visitors' cars, ${same} looks alike, ${wrong} not${bad.size ? ': ' + [...bad].slice(0, 4).join('; ') : ''}; told in ${st.paintsSent ?? 0} messages, ${st.paintBytesSent ?? 0} bytes, beside ${st.framesSent} of traffic, ${st.bytesSent} bytes`);
  }

  // ── 2. The far north, past z -2400 ──
  {
    // Beside the longest street up there.
    const st = await A.ask((g) => { const G = g.plan.streets; let best = null; for (const e of G.edges) { const p = G.pointAt(e, e.len / 2); if (p.z > -2480 || e.closed || e.deck || (best && e.len < best.len)) continue; best = { len: e.len, x: p.x - p.dz * (e.hw + 2), z: p.z + p.dx * (e.hw + 2) }; } return best; });
    await A.go(st.x, st.z); await B.go(st.x + 3, st.z); await C.go(st.x - 3, st.z);
    let cars = 0, people = 0, far = [];
    await sleep(9000);
    for (let k = 0; k < 30 && (cars < 40 || people < 40); k++) {
      const [a, b, c] = await Promise.all(all.map((t) => t.net()));
      for (const g of [b, c]) {
        for (const h of a.traffic.cars) { const o = g.traffic.cars.find((q) => q.id === h.id); if (!o || h.z > -2410) continue; cars++; const d = Math.hypot(o.x - h.x, o.z - h.z); if (d > 12) far.push(`${h.kind} at z ${h.z} shown at ${o.z}`); }
        for (const h of a.people.people ?? []) { const o = (g.people.people ?? []).find((q) => q.id === h.id); if (!o || h.z > -2410) continue; people++; const d = Math.hypot(o.x - h.x, o.z - h.z); if (d > 12) far.push(`somebody at z ${h.z} shown at ${o.z}`); }
      }
      await sleep(500);
    }
    check(cars > 5 && people > 5 && far.length === 0, 'the streets north of z -2400: cars and people are where A has them', `${cars} looks at cars, ${people} at people, ${far.length} in the wrong place${far.length ? ': ' + far.slice(0, 3).join('; ') : ''}`);
  }
  {
    // The athletics lawn (tools/net/cycles.mjs), by one of the bicycle docks.
    const dock = { x: -523, z: -2602 };
    await A.go(dock.x + 20, dock.z + 12); await B.go(dock.x, dock.z); await C.go(dock.x + 24, dock.z + 12);
    await sleep(3000);
    const n0 = (await B.net()).cars.lefts, b = await mount(B, 'bike');
    await sleep(2000);
    const at = await down(B);
    await B.go(at.x - 5, at.z);
    await wait(async () => (await B.net()).cars.lefts > n0, 12000);
    await alike(all, at, 'bike', b.color, 'and a bicycle left up there stands where it was left');
  }
  // ── 2b. A car in a paint of its own, left ── (Between the container flats: no street runs through.)
  const lawn = { x: -300, z: 330 };
  await A.go(lawn.x + 20, lawn.z + 12); await B.go(lawn.x, lawn.z); await C.go(lawn.x + 24, lawn.z + 12);
  await sleep(4000);
  {
    const l0 = (await B.net()).cars.lefts;
    await mount(B, 'hatch', VISITOR);
    await sleep(2500);
    const at = await down(B);
    await B.go(at.x - 8, at.z);
    await wait(async () => (await B.net()).cars.lefts > l0, 12000);
    await alike(all, at, 'hatch', VISITOR, 'a car in a paint of its own, left by B: there once, in that paint, for everybody');
  }
  // ── 3. A scooter left, a bicycle left behind ──
  const stood = [];
  {
    await B.go(lawn.x + 10, lawn.z, 0);
    await sleep(1500);
    const l0 = (await B.net()).cars.lefts, s = await mount(B, 'scooter');
    await sleep(2500);
    const at = await down(B);
    await B.go(at.x - 5, at.z - 6);
    await wait(async () => (await B.net()).cars.lefts > l0, 12000);
    await alike(all, at, 'scooter', s.color, 'an e-scooter B got off: an e-scooter for everybody');
    stood.push({ at, kind: 'scooter', color: s.color });
    await B.go(lawn.x - 34, lawn.z, 0); // well clear of the car and the scooter
    await sleep(1500);
    const b = await mount(B, 'bike');
    // (Rented, it stays its rider's when they get off for a moment: world/rentals.ts, net/held.ts.)
    await B.ask((g) => { g.player.vehicle.held = true; });
    await sleep(1500);
    const rt = await down(B);
    await B.go(rt.x - 5, rt.z);
    await sleep(3000);
    await alike(all, rt, 'bike', b.color, "a rented bicycle B has got off, still B's: a bicycle for everybody, where B left it");
    await B.ask((g) => { const v = g.vehicles.list.find((q) => q.held && q.spec.kind === 'bike'); g.player.enter(v, true); });
    await sleep(2500);
    const bt = await B.car();
    await B.leave();
    await wait(async () => (await A.net()).count === 2, 20000);
    await sleep(1500);
    await alike([A, C], bt, 'bike', b.color, 'a bicycle B left town on: a bicycle for everybody still there');
    // C takes it for a ride, and leaves it.
    await C.go(bt.x + 1.6, bt.z, -Math.PI / 2);
    await sleep(800);
    await C.key('KeyF');
    const on = await wait(async () => { const v = await C.car(); return v && v.kind === 'bike' ? v : null; }, 15000);
    check(!!on, 'C can get on it, and it is a bicycle', JSON.stringify(await C.car()));
    if (on) {
      const n0 = (await C.net()).cars.lefts;
      const ct = await down(C);
      await C.go(ct.x + 7, ct.z + 6);
      await wait(async () => (await C.net()).cars.lefts > n0, 12000);
      await alike([A, C], ct, 'bike', b.color, 'and it is one again when C gets off');
      stood.push({ at: ct, kind: 'bike', color: b.color });
    }
    // Another host.
    await C.pin(false); await A.pin(true);
    r = await wait(async () => { const x = await rolesSoon([A, C], 5000); return x && x.host === C ? x : null; }, 40000);
    check(!!r, 'C is made the host', await modes([A, C]));
    for (const s of stood) await alike([A, C], s.at, s.kind, s.color, `with C the host the ${s.kind} is still one`);
  }

  // ── 4. Main away for a while ──
  {
    const before = await Promise.all([A, C].map((t) => twice(t, lawn, 90)));
    await S.stopMain();
    const fell = await wait(async () => (await Promise.all([A, C].map((t) => t.net()))).every((x) => x.status === 'online' && x.home === 'backup'), 90000, 1000);
    await sleep(3000);
    S.startMain();
    if (!(await S.up(MAIN))) throw new Error('main did not start again');
    const back = await wait(async () => (await Promise.all([A, C].map((t) => t.net()))).every((x) => x.status === 'online' && x.home === 'main' && x.count === 2), 120000, 1000);
    r = await rolesSoon([A, C], 60000);
    await sleep(4000);
    const after = await Promise.all([A, C].map((t) => twice(t, lawn, 90)));
    check(!!fell && !!back && !!r, 'main goes away and comes back: both play on, and are in one town again', await modes([A, C]));
    check(after.every((l) => l.length === 0), 'and no car stands there twice', `before ${before.map((l) => l.join(', ') || 'none').join(' || ')}; after ${after.map((l) => l.join(', ') || 'none').join(' || ')}`);
    for (const s of stood) await alike([A, C], s.at, s.kind, s.color, `the ${s.kind} is there once, still one`);
  }

  // ── 5. Head on, fast ──
  {
    const x0 = -340, z = 291.8, both = [A, C];
    for (const t of both) await t.calm();
    await A.go(x0, z, Math.PI / 2); await C.go(x0 + 44, z, -Math.PI / 2);
    await sleep(2500);
    for (const t of both) await t.ask((g) => { window.__thrown = 0; g.on('impact', (e) => { const v = g.player.vehicle; if (v && (e.vehicle === v || e.other === v)) window.__thrown = Math.max(window.__thrown, e.speed); }); });
    for (const t of both) await t.page.evaluate(() => window.__game.drive('sedan'));
    for (const t of both) await t.until((n) => n.remotes.some((q) => q.vehicle === 'sedan'), 20000);
    await Promise.all(both.map((t) => t.page.keyboard.down('KeyW')));
    let gap = 99;
    const out = await wait(async () => { const [a, c] = await Promise.all(both.map((t) => t.car())); if (a && c) gap = Math.min(gap, c.x - a.x); return !a && !c; }, 30000, 100);
    await Promise.all(both.map((t) => t.page.keyboard.up('KeyW')));
    const sp = await Promise.all(both.map((t) => t.page.evaluate(() => +window.__thrown.toFixed(1))));
    check(!!out, 'head on from 44 m: both players are thrown from their cars', `the crash as each felt it: ${sp.join(' and ')} m/s`);
    await sleep(9000);
    const ls = await Promise.all(both.map((t) => t.ask(look, [x0 + 22, z, 30])));
    const cars = await Promise.all(both.map((t) => t.ask((g, [x, z]) => g.vehicles.list.filter((v) => !v.removed && v.spec.kind === 'sedan' && v.driver === null && Math.abs(v.z - z) < 12 && Math.abs(v.x - x) < 30).map((v) => +v.x.toFixed(1)).sort((a, b) => a - b), [x0 + 22, z])));
    check(gap > 2.5 && ls.every((l) => l.doubles.length === 0) && cars.every((c) => c.length >= 2), 'neither car went through the other, and both stand in the street once', `never under ${gap.toFixed(1)} m middle to middle at the wheel; standing at x ${cars.map((c) => c.join(' and ')).join(' || ')}; ${ls.map(lookText).join(' || ')}`);
  }
  const errs = [A, C].flatMap((t) => t.errs().map((e) => `${t.tag}: ${e}`));
  check(errs.length === 0, 'no errors from the game on any page', errs.slice(0, 3).join(' | ').slice(0, 500) || '"errors": []');
} catch (e) {
  check(false, 'the test ran to the end', String(e && e.stack || e).slice(0, 600));
} finally { await S.end(); }
console.log(`${failures() ? failures() + ' FAILED' : 'ALL PASS'} (${((Date.now() - S.t0) / 60000).toFixed(1)} min)`);
process.exit(failures() ? 1 : 0);
