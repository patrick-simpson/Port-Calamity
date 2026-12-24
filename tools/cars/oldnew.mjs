// An older page and two of today's in one town, on LOCAL services: what each is shown of the F-150, the Outback and the RAV4.
// (Dec 22. The same in plain functions, every paint: tools/cars/wire.mjs. This one is by hand: it wants a built older page.)
//
//   git archive <commit> | tar -x -C <folder>, then `vite build` in it (the live page of Dec 21 was 5fe84f5); then
//   node tools/cars/oldnew.mjs <folder>            (the folder that holds dist/)
//   node tools/cars/oldnew.mjs <folder> --shots    and pictures into shots/cars/
//   node tools/cars/oldnew.mjs <folder> --knows    the older page is one that knows the three by name (from cc575fd, Dec 23) but has no model of them: themselves there too
//
// A and C are this page, B the older one. First A hosts, then B does. Checks: each of the three driven by A, and standing
// as a job's car of A's, is a pickup, a sedan and a C-Max to B in the right paint, and itself to C; one that A or C gets out of
// is the town's, there once, itself on this page's screens and the older kind on B's; B can get into it; B's own pickup is
// a pickup to all; with B the host one left in the street comes back to everybody as B's plain older car, once; no page errors.

import { mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { services, wait, sleep, check, note, failures, rolesSoon, look, modes } from '../net/hardlib.mjs';

const root = process.argv[2], SHOTS = process.argv.includes('--shots'), KNOWS = process.argv.includes('--knows');
if (!root || !existsSync(path.join(root, 'dist', 'index.html'))) { console.error('usage: node tools/cars/oldnew.mjs <folder of a built older page> [--shots]'); process.exit(2); }
const dir = path.join('shots', 'cars');
if (SHOTS) mkdirSync(dir, { recursive: true });
const REAL = ['f150', 'outback', 'rav4'], AS = KNOWS ? { f150: 'f150', outback: 'outback', rav4: 'rav4' } : { f150: 'pickup', outback: 'sedan', rav4: 'cmax' };

const S = services({ main: 8971, lookup: 8972, backup: 8973 });
S.startMain(); S.startBackup();
try {
  if (!(await S.up(8971)) || !(await S.up(8973))) throw new Error('the local services did not start (run `npm ci` in server/ once)');
  const A = await S.visitor('A', S.viaMain, [640, 360]), B = await S.visitor('B', S.viaMain, [640, 360], false, { dist: true, root: path.resolve(root) }), C = await S.visitor('C', S.viaMain, [640, 360]);
  const all = [A, B, C], NEW = [A, C];
  if (!(await Promise.all(all.map((t) => t.until((x) => x.status === 'online' && x.count === 3, 120000)))).every(Boolean)) throw new Error('not online: ' + await modes(all));
  for (const t of all) await t.page.evaluate(() => { const g = window.__game.game; g.sky.ask(13, 'clear', true); });

  /** `who` is made host (the others say they cannot be). */
  const hosting = async (who) => { for (const t of all) await t.pin(t !== who); for (let i = 0; i < 12; i++) { const r = await rolesSoon(all, 15000); if (r && r.host === who) return true; await sleep(500); } return false; };
  // A quiet street near the start; everybody stands on its pavement.
  const spot = await A.page.evaluate(() => {
    const G = window.__game, g = G.game, SG = g.plan.streets, p = g.player; let best = null;
    for (const e of SG.edges) { if (e.deck || e.closed || e.oneWay || e.divided || e.len < 90) continue; const c = SG.pointAt(e, e.len / 2), d = Math.hypot(c.x - p.x, c.z - p.z); if (!best || d < best.d) best = { e, d }; }
    const e = best.e, c = SG.pointAt(e, e.len / 2);
    return { x: c.x, z: c.z, dx: c.dx, dz: c.dz, hw: e.hw };
  });
  const lane = spot.hw - 1.25;
  // A place at the kerb, `along` m from the middle of the street.
  const kerb = (along) => ({ x: spot.x + spot.dx * along - spot.dz * lane, z: spot.z + spot.dz * along + spot.dx * lane, h: Math.atan2(spot.dx, spot.dz) });
  const stand = async () => { let i = 0; for (const t of all) { const s = (i++ - 1) * 3, x = spot.x + spot.dx * s + spot.dz * (spot.hw + 3), z = spot.z + spot.dz * s - spot.dx * (spot.hw + 3); await t.go(x, z, Math.atan2(-spot.dz, spot.dx)); } };
  // The street cleared of what a page has there, in its own hands or the town's.
  const clear = (t) => t.page.evaluate(([x, z]) => { const g = window.__game.game; for (const o of [...g.vehicles.list]) if (o !== g.player.vehicle && !o.shared && Math.hypot(o.x - x, o.z - z) < 40) g.vehicles.remove(o); }, [spot.x, spot.z]);
  const drive = (t, kind, paint, at) => t.page.evaluate(async ([kind, paint, at]) => {
    const g = window.__game.game, S = g.vehicles;
    const v = S.spawn(kind, at.x, at.z, at.h); v.driver = null;
    const c = v.spec.colors[paint % v.spec.colors.length]; S.repaint ? S.repaint(v, c) : (v.color = c);
    g.player.enter(v, true); window.__mine = v;
    return { kind: v.spec.kind, color: v.color, at: g.player.vehicle === v };
  }, [kind, paint, at]);
  const out = (t) => t.page.evaluate(() => { const g = window.__game.game; if (g.player.vehicle) g.player.exit(); });
  // Cars standing or driven within 4 m of a place on a page: the players' (ghosts) and the street's.
  const seen = (t, at) => t.page.evaluate(([x, z]) => {
    const g = window.__game.game, f = (l, p) => l.filter((v) => !v.removed && Math.hypot(v.x - x, v.z - z) < 4).map((v) => ({ kind: v.spec.kind, color: v.color, first: v.spec.colors[0], player: p, shared: !!v.shared, meshed: v.visible !== false }));
    return [...f(g.vehicles.ghostList, true), ...f(g.vehicles.list, false)];
  }, [at.x, at.z]);
  const soon = async (t, at, ok, ms = 20000) => { let l = null; await wait(async () => ok(l = await seen(t, at)), ms, 300); return l; };
  const hex = (l) => l.map((c) => `${c.kind} ${c.color.toString(16)}${c.player ? " (a player's)" : c.shared ? " (the town's)" : ''}`).join(' + ') || 'nothing';
  const shot = async (t, name, at) => { if (!SHOTS) return; await t.page.evaluate(([x, z]) => { const g = window.__game.game; g.player.h = Math.atan2(x - g.player.x, z - g.player.z); }, [at.x, at.z]).catch(() => {}); await t.page.screenshot({ path: path.join(dir, name + '.png') }); };

  check(await hosting(A), 'A (this page) hosts', await modes(all));
  await stand(); await sleep(4000);
  for (const t of all) await clear(t);
  let n = 0;
  for (const kind of REAL) {
    const at = kerb((n++ - 1) * 14);
    const car = await drive(A, kind, 2, at);
    const one = (k, color) => (l) => l.length === 1 && l[0].kind === k && l[0].color === color;
    let b = await soon(B, at, one(AS[kind], car.color)), c = await soon(C, at, one(kind, car.color));
    check(one(AS[kind], car.color)(b), `${kind}, driven by A: ${AS[kind]} in the same paint on the older page`, hex(b));
    check(one(kind, car.color)(c), `${kind}, driven by A: itself on C`, hex(c));
    if (kind === 'f150') { await shot(B, 'driven-old', at); await shot(C, 'driven-new', at); }
    // A job's car: held, with nobody in it.
    await A.page.evaluate(() => { window.__mine.held = true; });
    await sleep(600); await out(A); await sleep(1500);
    b = await soon(B, at, one(AS[kind], car.color)); c = await soon(C, at, one(kind, car.color));
    check(one(AS[kind], car.color)(b), `${kind}, a job's car standing: ${AS[kind]} in the same paint on the older page`, hex(b));
    check(one(kind, car.color)(c), `${kind}, a job's car standing: itself on C`, hex(c));
    // The job lets go: the town's, from its host.
    await A.page.evaluate(() => { window.__mine.held = false; });
    const town = (k, first) => (l) => l.length === 1 && l[0].kind === k && l[0].shared && (first ? l[0].color === l[0].first : l[0].color === car.color);
    b = await soon(B, at, town(AS[kind], !KNOWS)); c = await soon(C, at, town(kind, false));
    check(town(AS[kind], !KNOWS)(b), `${kind}, left to the town by A: one ${AS[kind]} in its first paint on the older page`, hex(b));
    check(town(kind, false)(c), `${kind}, left to the town by A: itself in its own paint on C`, hex(c));
    if (kind === 'rav4') { await shot(B, 'left-old', at); await shot(C, 'left-new', at); }
  }
  // C (a guest) takes the F-150 the town has and leaves it again 1: itself on A.
  {
    const at = kerb(-14);
    // Through the door, as a player does: the page asks the town's host for the car and only then gets in.
    const door = async (t) => {
      const kind = await t.page.evaluate(([x, z]) => { const g = window.__game.game, v = g.vehicles.nearest(x, z, 5); if (v) g.player.teleport(v.x - Math.cos(v.h) * -1.7, v.z - Math.sin(v.h) * 1.7, v.h); return v ? v.spec.kind : null; }, [at.x, at.z]);
      await sleep(1200); await t.key('KeyF'); return kind;
    };
    const got = await door(C);
    const inside = await wait(async () => (await C.car())?.kind === 'f150', 15000);
    check(got === 'f150' && !!inside, 'C gets into the F-150 the town had', `nearest: ${got}; in: ${JSON.stringify(await C.car())}`);
    let b = await soon(B, at, (l) => l.length === 1 && l[0].kind === AS.f150 && l[0].player);
    check(b.length === 1 && b[0].kind === AS.f150 && b[0].player, 'and the older page is shown one pickup, C driving', hex(b));
    await out(C);
    const ok = (k) => (l) => l.length === 1 && l[0].kind === k && !l[0].player;
    const a = await soon(A, at, ok('f150')); b = await soon(B, at, ok(AS.f150));
    check(ok('f150')(a), 'C gets out: one F-150 on A, the host', hex(a));
    check(ok(AS.f150)(b), 'and one pickup on the older page', hex(b));
    // B takes it: a plain pickup from then on.
    await door(B);
    const inB = await wait(async () => (await B.car())?.kind === AS.f150, 15000);
    const a2 = await soon(A, at, (l) => l.length === 1 && l[0].player);
    check(!!inB && a2.length === 1 && a2[0].player && a2[0].kind === AS.f150, 'the older page can take it and drives a pickup, and that is what A is shown', hex(a2));
    await out(B); const a3 = await soon(A, at, (l) => l.length === 1 && l[0].kind === AS.f150 && !l[0].player);
    check(a3.length === 1 && a3[0].kind === AS.f150, 'B gets out: one pickup on A', hex(a3));
  }
  // The older page is the host.
  check(await hosting(B), 'B (the older page) hosts', await modes(all));
  await stand(); await sleep(3000);
  n = 0;
  for (const kind of REAL) {
    const at = kerb((n++ - 1) * 14 + 7);
    const l0 = await seen(A, at); if (l0.length) note(`already there: ${hex(l0)}`);
    const car = await drive(A, kind, 3, at);
    const drv = (k) => (l) => l.length === 1 && l[0].kind === k && l[0].color === car.color && l[0].player;
    const b0 = await soon(B, at, drv(AS[kind])), c0 = await soon(C, at, drv(kind));
    check(drv(AS[kind])(b0) && drv(kind)(c0), `older host, ${kind} driven by A: ${AS[kind]} on B, itself on C`, `${hex(b0)}; ${hex(c0)}`);
    await out(A);
    const town = (l) => l.length === 1 && l[0].kind === AS[kind] && !l[0].player;
    const ls = []; for (const t of all) ls.push(await soon(t, at, town, 25000));
    check(ls.every(town), `older host, ${kind} left by A: one plain ${AS[kind]} on every screen`, ls.map(hex).join('; '));
  }
  // And the older page hands the town back with those cars in it.
  check(await hosting(C), 'C hosts again', await modes(all));
  await sleep(3000);
  for (const t of all) { const l = await t.ask(look, [spot.x, spot.z, 60]); check(l.doubles.length === 0, `${t.tag}: no car is there twice`, l.doubles.join('; ') || `${l.cars} cars`); }
  // Its own cars, to this page.
  {
    const at = kerb(28), car = await drive(B, 'pickup', 3, at), ok = (l) => l.some((c) => c.kind === 'pickup' && c.player && c.color === car.color) && l.length === 1;
    const a = await soon(A, at, ok); check(ok(a), "the older page's own pickup is a pickup here", hex(a));
  }
  for (const t of all) { const e = t.errs(); check(e.length === 0, `${t.tag}: no page errors`, e.slice(0, 3).join(' | ').slice(0, 600)); }
} catch (e) {
  check(false, 'ran', String(e && e.stack || e));
} finally {
  await S.end();
}
console.log(failures() ? `${failures()} FAILED` : 'ALL PASS');
process.exit(failures() ? 1 : 0);
