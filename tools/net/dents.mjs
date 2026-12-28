// The dents of cars as the others see them (net/dents.ts, ent/dentWire.ts): the real ones, wherever the car goes.
// Headless browsers against LOCAL services.
//
//   node tools/net/dents.mjs                    three of this page and a late fourth on the main service, then two on the backup
//   node tools/net/dents.mjs --old <folder>     an older page (the folder that holds its dist/) between two of this one; by hand
//   ... --shots                                 and pictures of each screen into shots/net/
//
// This page with itself: a car driven into a wall by a guest, and by the host; the same car left in the street by each; one
// of the town's parked cars rammed by a guest; one of the traffic's knocked; a car a job has standing, and one it lets go of; a car somebody
// takes over (dented, but driving and costing as before); one repaired; somebody who arrives later; how often and how much is
// sent. With an older page: each is shown what the older one can know (the four zones), both ways, with either as host.
// Prints PASS or FAIL per check, ALL PASS at the end; exits 1 on a FAIL.

import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../pw.mjs';
import { services, wait, sleep, check, note, failures, rolesSoon, modes, pickParked } from './hardlib.mjs';

const arg = process.argv.indexOf('--old'), OLD = arg > 0 ? path.resolve(process.argv[arg + 1] ?? '') : null, SHOTS = process.argv.includes('--shots');
if (OLD && !existsSync(path.join(OLD, 'dist', 'index.html'))) { console.error('usage: node tools/net/dents.mjs [--old <folder of a built older page>] [--shots]'); process.exit(2); }
const dir = path.join(ROOT, 'shots', 'net');
if (SHOTS) mkdirSync(dir, { recursive: true });
const X = 582, Z = -1686, TOWN = { x: 313.5, z: 262 };
const S = services({ main: 8941, lookup: 8942, backup: 8943 });

// ── In the page ──
const HOOKS = () => {
  const G = window.__game.game, V = G.vehicles;
  const show = (v) => {
    if (!v) return null;
    const d = v.dmg, n = d && d.dents ? d.dents.n : 0;
    return { kind: v.spec.kind, x: +v.x.toFixed(2), z: +v.z.toFixed(2), shared: !!v.shared, health: +v.health.toFixed(1), clean: !d || d.clean(), zones: d ? [...d.z].map((q) => +q.toFixed(2)) : [0, 0, 0, 0], own: !!(d && d.dents && d.dents.own),
      dents: Array.from({ length: n }, (_, i) => [...d.dents.a.slice(i * 6, i * 6 + 6)].map((q) => +q.toFixed(3))), drive: !!(d && d.drive) };
  };
  const near = (list, x, z, r) => { let b = null, m = r; for (const v of list) { if (v.removed) continue; const e = Math.hypot(v.x - x, v.z - z); if (e < m) { m = e; b = v; } } return b; };
  window.__d = {
    show, near, walls: [],
    open(x, z) { G.col.forProps(x, z, 70, (p) => { p.h = -100; }); for (const c of V.list.slice()) if (c !== G.player.vehicle && !c.shared && Math.hypot(c.x - x, c.z - z) < 70) V.remove(c); },
    mine() { return show(G.player.vehicle); },
    street(x, z, r) { return show(near(V.list, x, z, r)); },
    ghost(x, z, r) { return show(near(V.ghostList, x, z, r)); },
    drive(kind, x, z) { if (G.player.vehicle) G.player.exit(); window.__game.teleport(x, z - 3, 1.5708); const c = V.spawn(kind, x, z, 1.5708); G.player.enter(c, true); return G.player.vehicle === c; },
    wall(x, z) { this.walls.push(G.col.addBox(x, z - 4, x + 1, z + 4, G.player.y + 4)); },
    noWalls() { for (const b of this.walls.splice(0)) b.y1 = -100; },
    // Keeps the player's car going that way until it is hurt more than it was.
    ram(speed, h) { const c = G.player.vehicle, was = c.health, s = Math.sin(h), k = Math.cos(h), end = performance.now() + 4000; c.asleep = false; let on = 2; const go = () => { if (c.health < was || performance.now() > end) return; if (on-- > 0) { c.h = h; c.vx = speed * s; c.vz = speed * k; } requestAnimationFrame(go); }; go(); },
    knock(v, vx, vz, rx, rz) { V.knock(v, null, vx, vz, rx, rz); },
    frames: [], watching: false,
    watch(on) { this.watching = on; if (!on) return; this.frames = []; const f = () => { if (!this.watching) return; for (const v of V.ghostList) this.frames.push(v.fold ? 1 : 0); requestAnimationFrame(f); }; f(); },
  };
};
const D = (t, code, ...a) => t.page.evaluate(`(async (g, a) => { const d = window.__d; ${code} })(window.__game.game, ${JSON.stringify(a)})`);

// The same dents, as nearly as six bytes each can say it.
const same = (a, b) => !!a && !!b && a.dents.length === b.dents.length && a.dents.length > 0 && a.dents.every((p, i) => { const q = b.dents[i]; return Math.abs(p[0] - q[0]) < 0.04 && Math.abs(p[1] - q[1]) < 0.04 && Math.abs(p[2] - q[2]) < 0.04 && Math.abs(p[3] - q[3]) < 0.04 && Math.abs(p[4] - q[4]) < 0.01 && Math.abs(p[5] - q[5]) < 0.01; });
const said = (v) => v ? `${v.kind} zones ${v.zones.join('/')}, ${v.dents.length} dents${v.own ? '' : ' (made up)'} deepest ${Math.max(0, ...v.dents.map((d) => d[5])).toFixed(2)}` : 'no car';
const until = async (get, ok, ms = 12000) => { let v = null; const t0 = Date.now(); await wait(async () => ok(v = await get()), ms, 150); return { v, ok: ok(v), ms: Date.now() - t0 }; };
const street = (t, p, r = 3) => () => D(t, 'return d.street(a[0], a[1], a[2]);', p.x, p.z, r);
const ghost = (t, p, r = 6) => () => D(t, 'return d.ghost(a[0], a[1], a[2]);', p.x, p.z, r);
const held = (t, p) => t.page.evaluate(([x, z]) => window.__d.show(window.__d.near(window.__game.game.net.held.list(), x, z, 6)), [p.x, p.z]);
const mine = (t) => D(t, 'return d.mine();');
const stats = async (t) => (await t.net()).dents;
const shot = async (t, name, p) => {
  if (!SHOTS) return;
  await t.page.evaluate(([x, z]) => { const g = window.__game.game; if (!g.player.vehicle) { window.__game.teleport(x + 4.5, z + 4.5, Math.PI * 1.25); g.cam.snap(); } }, [p.x, p.z]);
  await sleep(1200); await t.page.screenshot({ path: path.join(dir, `dents-${name}.png`) });
};
const hosting = async (all, who) => { for (const t of all) await t.pin(t !== who); for (let i = 0; i < 12; i++) { const r = await rolesSoon(all, 15000); if (r && r.host === who) return true; await sleep(500); } return false; };
const ready = async (t) => { await t.page.evaluate(`(${HOOKS.toString()})()`); await t.page.evaluate(() => window.__game.game.sky.ask(13, 'clear', true)); await D(t, 'd.open(a[0], a[1]);', X, Z); };
const SIZE = SHOTS ? [960, 540] : [480, 270];
const ENV = '&save=0&season=summer&road=dry&xmas=0';

/** `t` drives a car of `kind` in row z into a wall; returns it as its own screen has it when all has settled. */
async function crash(t, kind, z, speed = 17) {
  await D(t, 'd.drive(a[0], a[1], a[2]);', kind, X - 12, z);
  await sleep(2500);
  await D(t, 'd.wall(a[0], a[1]); d.ram(a[2], 1.5708);', X, z, speed);
  await sleep(3000);
  await D(t, 'd.noWalls(); const v = g.player.vehicle; v.vx = v.vz = 0;');
  await sleep(500);
  return mine(t);
}
const out = (t) => D(t, 'if (g.player.vehicle) g.player.exit();');

try {
  S.startMain(); S.startBackup();
  if (!(await S.up(8941)) || !(await S.up(8943))) throw new Error('the local services did not start (run `npm ci` in server/ once)');
  const A = await S.visitor('A', S.viaMain + ENV, SIZE);
  const B = await S.visitor('B', S.viaMain + ENV, SIZE, false, OLD ? { dist: true, root: OLD } : {});
  const C = await S.visitor('C', S.viaMain + ENV, SIZE);
  const all = [A, B, C], NEW = OLD ? [A, C] : all;
  if (!(await Promise.all(all.map((t) => t.until((x) => x.status === 'online' && x.count === 3, 120000)))).every(Boolean)) throw new Error('not online: ' + await modes(all));
  let i = 0;
  for (const t of all) await t.go(X - 6, Z + 14 + 3 * i++);
  await sleep(3000);
  for (const t of all) await ready(t);
  check(await hosting(all, A), 'A hosts', await modes(all));
  for (const t of all) await D(t, 'd.open(a[0], a[1]);', X, Z);
  check(!!(await wait(async () => (await Promise.all(NEW.map(stats))).every(Boolean), 20000)), 'the dents code is here once somebody else is in town');

  if (!OLD) {
    // 1. A guest's crash, and the car left.
    for (const t of [A, C]) await D(t, 'd.watch(true);');
    let b = await crash(B, 'cmax', Z);
    check(!!b && b.dents.length > 0, 'B drives into a wall', said(b));
    for (const t of [A, C]) {
      const r = await until(ghost(t, b), (v) => same(v, b));
      const f = await D(t, 'd.watch(false); return d.frames.reduce((n, v) => n + v, 0);');
      check(r.ok, `B's car has the same dents on ${t.tag}`, said(r.v)); check(f > 0, `and they folded there as they came, on ${t.tag}`, `${f} frames`);
    }
    await shot(B, 'own', b); await shot(C, 'theirs', b);
    const s0 = await stats(B);
    await D(B, 'const v = g.player.vehicle; let k = 0; const f = () => { if (g.player.vehicle !== v || k++ > 100) return; v.asleep = false; v.x += (k & 32 ? 0.02 : -0.02); setTimeout(f, 100); }; f();');
    await sleep(10000); const s1 = await stats(B); await sleep(500); b = await mine(B);
    const extra = (s1.tails - s0.tails) * (4 + 6 * b.dents.length) / 10;
    check(extra <= 100, 'moving about dented, with nothing hit, costs under 0.1 KB/s', `${extra.toFixed(0)} bytes/s, ${s1.tails - s0.tails} times in 10 s`);
    await out(B);
    for (const t of all) { const r = await until(street(t, b), (v) => same(v, b)); check(r.ok, `B gets out: the car keeps its dents on ${t.tag}`, `${said(r.v)}, ${r.ms} ms`); }
    // 2. The host's crash, and the car left.
    const a = await crash(A, 'sedan', Z - 7);
    check(!!a && a.dents.length > 0, 'A, the host, drives into a wall', said(a));
    for (const t of [B, C]) { const r = await until(ghost(t, a), (v) => same(v, a)); check(r.ok, `A's car has the same dents on ${t.tag}`, said(r.v)); }
    await out(A);
    for (const t of all) { const r = await until(street(t, a), (v) => same(v, a)); check(r.ok, `A gets out: the car keeps its dents on ${t.tag}`, `${said(r.v)}, ${r.ms} ms`); }
    // 3. A guest rams the car B left. It is dented by the host, and told to both.
    await D(C, 'd.drive("pickup", a[0], a[1]);', b.x - 14, b.z);
    await sleep(2000);
    const t0 = await street(A, b)();
    await D(C, 'd.ram(14, 1.5708);'); await sleep(3500);
    const hit = await until(street(A, b, 7), (v) => !!v && !same(v, t0) && v.dents.length > 0);
    check(hit.ok, 'C rams the car B left: the host dents it', `${said(t0)} to ${said(hit.v)}`);
    await sleep(1500);
    const h1 = await street(A, hit.v)();
    for (const t of [B, C]) { const r = await until(street(t, h1), (v) => same(v, h1)); check(r.ok, `and ${t.tag} is shown the same`, said(r.v)); }
    await out(C); await sleep(1500);
    // 4. The driver takes the dented car: dents stay, what it does and costs is a whole car's.
    await C.page.evaluate(([x, z]) => { const v = window.__d.near(window.__game.game.vehicles.list, x, z, 3); window.__game.teleport(v.x - Math.cos(v.h) * -1.7, v.z - Math.sin(v.h) * 1.7, v.h); }, [a.x, a.z]);
    await sleep(1200); await C.key('KeyF');
    const got = await until(() => mine(C), (v) => !!v && v.kind === 'sedan', 15000);
    const f = await D(C, 'const v = g.player.vehicle, m = v && v.dmg; return m && m.drive ? { power: m.drive.power(), grip: m.drive.grip(), wear: m.drive.wear() } : null;');
    check(got.ok && same(got.v, a), "C takes the car A left: its dents are in the picture", said(got.v));
    check(!!f && f.power === 1 && f.grip === 1 && f.wear === 0, 'and it drives, and costs to mend, as a whole one, as before', JSON.stringify(f));
    for (const t of [A, B]) { const r = await until(ghost(t, a), (v) => same(v, a)); check(r.ok, `${t.tag} sees C drive it dented`, said(r.v)); }
    await D(C, 'g.vehicles.repair(g.player.vehicle);');
    for (const t of [A, B]) { const r = await until(ghost(t, a), (v) => !!v && v.clean && v.dents.length === 0); check(r.ok, `C has it repaired: whole on ${t.tag}`, said(r.v)); }
    await out(C); await sleep(1500);
    for (const t of all) { const r = await until(street(t, a), (v) => !!v && v.clean); check(r.ok, `and it is left whole, on ${t.tag}`, said(r.v)); }
    // 5. A car a job has standing about.
    const j = { x: X + 14, z: Z + 6 };
    await D(A, 'const v = g.vehicles.spawn("van", a[0], a[1], 0); v.driver = null; v.held = true; window.__held = v;', j.x, j.z);
    await wait(async () => !!(await B.ask((g, [x, z]) => g.net.held.list().some((v) => Math.hypot(v.x - x, v.z - z) < 3), [j.x, j.z])), 10000);
    await D(A, 'd.knock(window.__held, 9, 0, -window.__held.hw, 0.6);'); await sleep(2500);
    const h = await D(A, 'return d.show(window.__held);');
    for (const t of [B, C]) { const get = () => t.page.evaluate(([x, z]) => window.__d.show(window.__d.near(window.__game.game.net.held.list(), x, z, 6)), [j.x, j.z]); const r = await until(get, (v) => same(v, h)); check(r.ok, `a job's van that is knocked has its dents on ${t.tag}`, `${said(h)}; ${said(r.v)}`); }
    // 6. Somebody arrives.
    const L = await S.visitor('D', S.viaMain + ENV, SIZE);
    await L.until((x) => x.status === 'online' && x.count === 4, 120000);
    await L.go(X - 4, Z + 14); await L.page.evaluate(`(${HOOKS.toString()})()`);
    const h2 = await street(A, h1)();
    const first = await until(street(L, h2), (v) => !!v, 30000), then = await until(street(L, h2), (v) => same(v, h2), 10000);
    check(first.ok && then.ok && then.ms < 3000, 'somebody who arrives sees the dented car as it is within 3 s of seeing it', `${then.ms} ms, ${said(then.v)}`);
    {
      const get = () => L.page.evaluate(([x, z]) => window.__d.show(window.__d.near(window.__game.game.net.held.list(), x, z, 6)), [j.x, j.z]);
      const r = await until(get, (v) => same(v, h)); check(r.ok, "and the job's van", said(r.v));
    }
    await L.leave();
    // The job takes that van away and stands a whole one of the same kind and color there: at once, and after a moment without any.
    for (const gap of [0, 300, 1500]) {
      const dented = await until(() => held(B, j), (v) => !!v && v.dents.length > 0);
      if (gap === 0) await D(A, 'const o = window.__held, v = g.vehicles.spawn("van", a[0], a[1], 0, o.color); v.driver = null; v.held = true; o.held = false; g.vehicles.remove(o); window.__held = v;', j.x, j.z);
      else { await D(A, 'const o = window.__held; o.held = false; g.vehicles.remove(o);'); await sleep(gap); await D(A, 'const v = g.vehicles.spawn("van", a[0], a[1], 0, a[2]); v.driver = null; v.held = true; window.__held = v;', j.x, j.z, await D(A, 'return window.__held.color;')); }
      await sleep(1500);
      for (const t of [B, C]) { const v = await held(t, j); check(dented.ok && !!v && v.clean, `a job stands a new van where its dented one was, ${gap ? `${gap} ms later` : 'at once'}: it is whole on ${t.tag}`, said(v)); }
      await D(A, 'd.knock(window.__held, 9, 0, -window.__held.hw, 0.6);'); await sleep(1500);
    }
    await D(A, 'window.__held.held = false; ');
    // A guest's job lets go of its cars: one it got out of long ago, one nobody ever drove, and a whole one. All are the town's from then on.
    const g1 = { x: X - 30, z: Z + 40 }, g2 = { x: X - 18, z: Z + 40 }, g3 = { x: X - 42, z: Z + 40 };
    await D(B, 'd.drive("cmax", a[0], a[1]); window.__let = [g.player.vehicle]; g.player.vehicle.held = true; for (const [x, z] of [a.slice(2, 4), a.slice(4, 6)]) { const v = g.vehicles.spawn("cmax", x, z, 0); v.driver = null; v.held = true; window.__let.push(v); }', g1.x, g1.z, g2.x, g2.z, g3.x, g3.z);
    await sleep(2000); await D(B, 'for (const v of window.__let.slice(0, 2)) { const s = Math.sin(v.h), c = Math.cos(v.h); d.knock(v, -11 * s, -11 * c, v.hl * s, v.hl * c); v.vx = v.vz = v.yawRate = 0; }');
    await sleep(1500); await out(B); await sleep(17000);
    const let3 = await D(B, 'return window.__let.map((v) => { v.held = false; return d.show(v); });');
    await sleep(3000);
    for (const [k, w] of ['one it got out of 17 s ago', 'one nobody drove', 'a whole one'].entries()) for (const t of all) {
      const r = await until(street(t, let3[k], 4), (v) => !!v && (k === 2 ? v.clean : same(v, let3[k])), 6000);
      check(r.ok && let3[k].clean === (k === 2), `a guest's job lets go of ${w}: ${k === 2 ? 'whole' : 'the same dents'} on ${t.tag}`, `${said(let3[k])}; ${said(r.v)}`);
    }
    // One of the town's is taken off a guest's own street (Start Over) just after the host has said where it stands: it is dented when it is back.
    {
      const at = await street(A, let3[1], 4)();
      const told = await D(A, 'const v = d.near(g.vehicles.list, a[0], a[1], 1), s = g.net.shared; let n = 0; s.eachMine((w, c) => { if (c === v) n = w; }); const at = s.sent.get(n)?.at; for (let i = 0; i < 1200; i++) { await new Promise((r) => setTimeout(r, 10)); if (s.sent.get(n)?.at !== at) return n; } return 0;', at.x, at.z);
      await sleep(250);
      const was = await street(C, at, 1.5)(); await D(C, 'g.vehicles.remove(d.near(g.vehicles.list, a[0], a[1], 1.5));', at.x, at.z);
      const back = await until(street(C, at, 1.5), (v) => !!v, 15000); const r = await until(street(C, at, 1.5), (v) => same(v, at), 3000);
      check(told > 0 && same(was, at) && back.ok && r.ok, 'a dented car taken off a guest\'s own street is dented when it is back', `after ${back.ms} ms, ${said(r.v)}`);
    }
    // 7. The town's own: a parked car a guest rams, and one of the traffic's.
    { let k = 0; for (const t of all) await t.go(TOWN.x, TOWN.z + 2 * k++); }
    await wait(async () => !!(await B.ask(pickParked, [TOWN.x, TOWN.z, 5, 120, []])), 20000);
    const pk = await B.ask(pickParked, [TOWN.x, TOWN.z, 5, 120, []]);
    check(!!pk, 'there is a parked car in that street');
    if (pk) {
      const back = { x: pk.x - 9 * Math.sin(pk.h), z: pk.z - 9 * Math.cos(pk.h) };
      let k = 0; for (const t of [A, C]) await t.go(pk.x + 5 * Math.cos(pk.h) + k, pk.z - 5 * Math.sin(pk.h) + 2 * k++);
      await B.go(back.x, back.z, pk.h); await sleep(4000);
      const clean = await street(B, pk, 1.5)();
      await D(B, 'const [x, z, h] = a; g.col.forProps(x, z, 20, (p) => { p.h = -100; }); const c = g.vehicles.spawn("sedan", x, z, h); g.player.enter(c, true); c.h = h; d.ram(13, h);', back.x, back.z, pk.h);
      await sleep(4000);
      const host = await until(street(A, pk, 8), (v) => !!v && v.dents.length > 0);
      check(!!clean && host.ok, "B rams one of the town's parked cars: the host dents it", said(host.v));
      if (host.ok) { await sleep(1000); const p1 = await street(A, host.v)(); for (const t of [B, C]) { const r = await until(street(t, p1), (v) => same(v, p1)); check(r.ok, `and ${t.tag} is shown the same`, said(r.v)); } }
      await out(B);
    }
    let tr = null;
    await wait(async () => tr = await D(A, 'let best = null, m = 1e9; g.net.shared.eachMine((n, v) => { const e = Math.hypot(v.x - g.player.x, v.z - g.player.z); if (v.driver === "ai" && !v.dmg && e < m) { m = e; best = [n, v]; } }); if (!best) return null; const v = best[1]; window.__tr = v; d.knock(v, -9 * Math.sin(v.h), -9 * Math.cos(v.h), v.hl * Math.sin(v.h), v.hl * Math.cos(v.h)); return { n: best[0], v: d.show(v) };'), 30000, 500);
    check(!!tr && tr.v.dents.length > 0, "one of the traffic's cars is hit", tr ? said(tr.v) : 'none came by');
    if (tr) for (const t of [B, C]) {
      const get = () => t.page.evaluate((n) => window.__d.show(window.__game.game.net.shared.carOf(n)), tr.n);
      const r = await until(get, (v) => same(v, tr.v)); check(r.ok, `a traffic car that is hit has its dents on ${t.tag}`, `${said(tr.v)}; ${said(r.v)}`);
    }
    // 8. The derby's locals: shown to who plays it, and to who drives past.
    {
      const G = { x: -476, z: -70 }, info = (t) => t.page.evaluate(() => window.__game.game.todo.derby.info());
      const till = (t, ok, ms) => wait(async () => ok(await info(t)), ms, 200);
      let k = 0;
      for (const t of [A, B]) { await D(t, 'if (g.player.vehicle) g.player.exit(); window.__game.teleport(a[0], a[1], 1.57); const v = g.vehicles.spawn("sedan", a[0], a[1], 1.57); g.player.enter(v, true); g.todo.derby.testRound = 14;', G.x - 12 * k, G.z); k++; }
      await C.go(-421, -30); await sleep(3000);
      await A.key('KeyG'); await till(A, (r) => r.phase === 'calling', 5000); await till(B, (r) => r.invites.length === 1, 8000);
      await D(B, 'const v = g.player.vehicle; v.x = a[0]; v.z = a[1]; v.vx = v.vz = 0;', G.x - 8, G.z + 4);
      await till(B, (r) => r.phase === 'joined', 8000); await A.key('KeyG');
      const fight = await till(B, (r) => r.phase === 'fight', 20000);
      check(!!fight, 'A and B are in a derby');
      const locals = (t) => D(t, 'const o = {}; for (const e of g.todo.derby.ents.values()) if (e.ai && e.car) o[e.id] = d.show(e.car); return o;');
      await sleep(9000);
      const dbl = await B.page.evaluate(() => { const g = window.__game.game, h = g.net.held.list(); return [...g.todo.derby.ents.values()].filter((e) => e.ai && e.car && h.some((v) => v.visible !== false && Math.hypot(v.x - e.car.x, v.z - e.car.z) < 1.5)).length; });
      check(dbl === 0, 'none of the locals is drawn twice on B', `${dbl}; events ${JSON.stringify(await stats(A))}`);
      const past = await C.page.evaluate(() => window.__game.game.net.held.list().filter((v) => Math.hypot(v.x + 421, v.z + 70) < 40).map((v) => window.__d.show(v)));
      check(past.length > 0 && past.every((v) => v.own && v.dents.length > 0), 'C, who only drives past, is shown them with their dents', `${past.filter((v) => v.dents.length > 0).length} of ${past.length}`);
      await till(A, (r) => r.phase === 'podium', 40000); await sleep(1500);
      let la, lb, ids, ok; const t0 = Date.now();
      await wait(async () => { la = await locals(A); lb = await locals(B); ids = Object.keys(la); ok = ids.filter((n) => same(lb[n], la[n]) || (la[n].dents.length === 0 && lb[n] && lb[n].dents.length === 0)); return ids.length > 0 && ok.length === ids.length; }, 8000, 400);
      if (ids.length === 0) note('the podium has no cars to compare');
      check(ids.length > 0 && ok.length === ids.length, "after the round the locals' dents are the same on B", `${ok.length} of ${ids.length} after ${Date.now() - t0} ms: ${ids.filter((n) => !ok.includes(n)).map((n) => said(la[n]) + ' / ' + said(lb[n])).join('; ')}`);
      for (const t of [A, B]) await t.key('KeyG');
      await sleep(1500); for (const t of [A, B]) await out(t);
    }
    // 9. A pile-up: never more than 4 in a second.
    const e0 = await stats(A), w0 = Date.now(); let most = 0; const seen = [[w0, e0.sent]];
    await D(A, 'window.__pile = []; for (let i = 0; i < 8; i++) { const v = g.vehicles.spawn("sedan", a[0] + i * 7, a[1], 0); v.driver = null; v.held = i < 6; window.__pile.push(v); }', X - 30, Z + 30);
    await A.go(X - 6, Z + 20); await sleep(1500);
    for (let q = 0; q < 24; q++) { await D(A, 'for (const v of window.__pile) if (!v.removed) { v.hitT = 0; d.knock(v, 0, 8, (a[0] % 3 - 1) * 0.6, -v.hl); v.vx = v.vz = v.yawRate = 0; }', q); await sleep(200); seen.push([Date.now(), (await stats(A)).sent]); }
    for (const [ta, na] of seen) for (const [tb, nb] of seen) if (tb > ta && tb - ta <= 1000) most = Math.max(most, nb - na);
    check(most <= 4, 'cars hit all the time: at most 4 messages in a second', `${most} at most, ${seen.at(-1)[1] - e0.sent} in ${((Date.now() - w0) / 1000).toFixed(0)} s, ${((await stats(A)).bytesSent - e0.bytesSent)} bytes`);
    await D(A, 'for (const v of window.__pile) { v.held = false; if (!v.removed) g.vehicles.remove(v); }');
    const cnt = await Promise.all(all.map(stats)); note(`counts: ${JSON.stringify(cnt)}`);
  } else {
    const zones = (v, b) => !!v && !!b && v.zones.some((q) => q > 0) && v.zones.every((q, k) => Math.abs(q - b.zones[k]) < 0.05);
    for (const host of [A, B]) {
      const how = host === A ? 'this page hosts' : 'the older page hosts';
      if (host === B) { check(await hosting(all, B), 'B, the older page, hosts', await modes(all)); await sleep(2500); for (const t of all) await D(t, 'd.open(a[0], a[1]);', X, Z); }
      const row = host === A ? 0 : -21;
      const a = await crash(A, 'cmax', Z + row);
      check(!!a && a.dents.length > 0, `${how}: A crashes`, said(a));
      let r = await until(ghost(C, a), (v) => same(v, a)); check(r.ok, 'C sees the same dents', said(r.v));
      r = await until(ghost(B, a), (v) => zones(v, a)); check(r.ok, 'the older page sees the same zones', said(r.v));
      await shot(B, `old-sees-${host.tag}`, a); await shot(C, `new-sees-${host.tag}`, a);
      await out(A);
      for (const t of [A, C]) { r = await until(street(t, a), (v) => !!v && (host === A ? same(v, a) : !v.clean)); (host === A || r.ok ? check : (o, w, d) => note(`${w}: no [${d}]`))(r.ok, `A gets out: the car keeps its dents on ${t.tag}`, `${said(r.v)}, ${same(r.v, a) ? 'the same' : 'not the same'}`); }
      r = await until(street(B, a), (v) => !!v); check(r.ok, 'and it stands there on the older page', said(r.v));
      const b = await crash(B, 'sedan', Z + row - 7);
      check(!!b && b.zones.some((q) => q > 0), `${how}: B, the older page, crashes`, said(b));
      for (const t of [A, C]) { r = await until(ghost(t, b), (v) => zones(v, b)); check(r.ok && !r.v.own, `${t.tag} sees its zones, with dents made up from them`, said(r.v)); }
      await shot(C, `new-sees-old-${host.tag}`, b);
      await out(B);
      for (const t of all) { r = await until(street(t, b), (v) => !!v, 15000); check(r.ok, `B gets out: the car stands there on ${t.tag}`, said(r.v)); }
      // The older page takes the dented one and drives it.
      await B.page.evaluate(([x, z]) => { const v = window.__d.near(window.__game.game.vehicles.list, x, z, 3); if (v) window.__game.teleport(v.x - Math.cos(v.h) * -1.7, v.z - Math.sin(v.h) * 1.7, v.h); }, [a.x, a.z]);
      await sleep(1200); await B.key('KeyF');
      const got = await until(() => mine(B), (v) => !!v && v.kind === 'cmax', 15000); check(got.ok, 'the older page can take the car A left', said(got.v));
      r = await until(ghost(A, a), (v) => !!v && v.kind === 'cmax'); check(r.ok, 'and A sees it at the wheel', said(r.v));
      await out(B); await sleep(2000);
    }
    // One of this page's joins in a town the older one hosts.
    const L = await S.visitor('D', S.viaMain + ENV, SIZE);
    check(!!(await L.until((x) => x.status === 'online' && x.count === 4, 120000)), 'a fourth player arrives in the older page\'s town');
    check(L.errs().length === 0, 'D: no page errors', L.errs().slice(0, 3).join(' | '));
  }
  for (const t of all) check(t.errs().length === 0, `${t.tag}: no page errors`, t.errs().slice(0, 3).join(' | '));

  if (!OLD) {
    for (const t of all) await t.leave();
    // On the backup: no town of cars, but a driver's dents go with their own frames.
    const E = await S.visitor('E', S.viaBackup + ENV, SIZE), F = await S.visitor('F', S.viaBackup + ENV, SIZE);
    await Promise.all([E, F].map((t) => t.until((x) => x.status === 'online' && x.count === 2, 120000)));
    let k = 0; for (const t of [E, F]) await t.go(X - 6, Z + 14 + 3 * k++);
    await sleep(3000); for (const t of [E, F]) await ready(t);
    await wait(async () => (await Promise.all([E, F].map(stats))).every(Boolean), 20000);
    const e = await crash(E, 'sedan', Z), r = await until(ghost(F, e), (v) => same(v, e), 15000);
    check(!!e && e.dents.length > 0 && r.ok, 'on the backup: the same dents on the other screen', said(r.v));
    for (const t of [E, F]) check(t.errs().length === 0, `${t.tag}: no page errors`, t.errs().slice(0, 3).join(' | '));
  }
} catch (e) { check(false, 'the test ran to its end', String(e && e.stack || e)); }
finally { await S.end(); }
console.log(failures() ? `${failures()} FAILED` : 'ALL PASS');
process.exit(failures() ? 1 : 0);
