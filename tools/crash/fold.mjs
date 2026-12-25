// How a crash is SEEN (src/ent/crumple.ts, src/fx/replay.ts), on the desktop page and on the phones' preset, no network.
//
//   node tools/crash/fold.mjs [--only high|low]
//
//  1. The metal folds over 3 to 7 frames at 60 a second (2 to 5 at 30), the drawn nose stays within 2 inches of the wall
//     meanwhile, the body never jumps, and within two seconds it is drawn just where it is, as damaged as it is.
//  2. The end is the same at 20, 60 and 144 frames a second.
//  3. Things go in turn: lamps, the bumper hanging, glass, the bonnet, the bumper gone (once the body has rolled back and there
//     is room for it to fall: before, it would be seen through the wheels); and a part is not seen in the road while it is
//     still seen on the car.
//  4. The driver stays in the seat while the body slides and dips.
//  5. A car repaired or taken away in the middle of it is drawn as it is at once, and leaves nothing behind.
//  6. Another player's car, from the eight bytes: a new dent folds, a car first seen already hurt does not and drops nothing.
//  7. The replay of a crash: whole on the way in, no parts in the road, then folded; and the real car is not touched by it.
// What a crash costs is bench.mjs's.

import { boot } from '../pw.mjs';

let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const at = process.argv.indexOf('--only'), pages = at > 0 ? [process.argv[at + 1]] : ['high', 'low'];

for (const q of pages) {
  const t = await boot({ mobile: q === 'low', query: 'net=0&stage=4&road=dry&season=summer&xmas=0&save=0&replay=0&q=' + q, width: q === 'low' ? undefined : 720, height: q === 'low' ? undefined : 400 });
  await t.game((g) => { g.setTime(13); g.setWeather('clear'); g.teleport(574, -1694, 0.8); g.step(30); });
  await t.page.waitForFunction(() => window.__game.game.cam.replay.tape && window.__game.game.vehicles.folder, null, { timeout: 30000 });
  const r = await t.page.evaluate(async () => {
    const g = window.__game, G = g.game, V = G.vehicles, plan = await import('/src/world/plan.ts'), cd = await import('/src/ent/carDamage.ts'), cr = await import('/src/ent/crumple.ts'), oc = await import('/src/ent/occupants.ts'), dn = await import('/src/ent/dents.ts');
    const S = { x: 582, z: -1686, y: plan.groundAt(582, -1686) }, out = {}, MPH = 0.44704;
    G.col.forProps(S.x, S.z, 70, (p) => { p.h = -100; });
    let dead = [];
    const clear = () => { for (const f of dead) f(); dead = []; for (const c of V.list.slice()) if (c !== G.player.vehicle) V.remove(c); V.loose.clear(); V.fxSeed = 777; V.update(1 / 60); };
    const mk = (k, h = 1.5708) => { const c = V.spawn(k, S.x, S.z, h); c.vx = 1e-4; V.update(1 / 60); V.update(1 / 60); c.vx = c.vz = 0; c.driver = 'ai'; c.ctl.accel = 0; return c; };
    const wall = (c, gap = 0.4) => { const x = c.x + c.hl + gap, b = G.col.addBox(x, S.z - 9, x + 1, S.z + 9, S.y + 3); dead.push(() => { b.y1 = -100; }); return x; };
    const bits = (d) => d ? [d.lamps, d.glass, d.bumpF, d.bumpR, d.doorL, d.doorR, d.hood, d.wheelOff, d.tyres] : [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const shape = (c) => V.shapeOf(c), deep = (c) => { const d = c.seen; let m = 0; if (d) for (let i = 0; i < d.dents.n; i++) m = Math.max(m, dn.depthDrawn(d.dents.a[i * 6 + 5], d.dents.a[i * 6 + 3], shape(c))); return m; };
    // The driver's place in the body as it is drawn.
    const seat = (c) => { const p = { x: 0, y: 0, z: 0 }, m = (V.pose(c), c.mat); oc.driverSpot(c, p); const d = [p.x - m[12], p.y - m[13], p.z - m[14]]; return [0, 4, 8].map((i) => d[0] * m[i] + d[1] * m[i + 1] + d[2] * m[i + 2]); };
    const crash = (kind, mph, fps, secs = 2.2) => {
      clear(); const c = mk(kind), wx = wall(c), rest = seat(c), rows = []; c.vx = mph * MPH; c.asleep = false;
      for (let i = 0; i < secs * fps; i++) {
        const x0 = c.x + c.offX; V.update(1 / fps); const p = seat(c);
        rows.push({ hit: !!c.dmg, x: c.x, D: deep(c), nose: wx - (c.x + c.offX + c.hl - deep(c)), off: Math.hypot(c.offX, c.offZ), jump: Math.abs(c.x + c.offX - x0), b: bits(c.seen), live: bits(c.dmg), tip: c.tip, seat: Math.hypot(p[0] - rest[0], p[1] - rest[1], p[2] - rest[2]), wait: V.loose.pools.reduce((n, pl) => n + pl.pieces.filter((q) => q.live && q.wait).length, 0) });
      }
      return { c, rows, first: rows.findIndex((q) => q.hit) };
    };
    // 1, 3, 4
    out.crash = [];
    for (const [k, mph, fps] of [['sedan', 20, 60], ['sedan', 35, 60], ['sedan', 60, 60], ['sedan', 35, 30], ['cmax', 35, 60], ['bolt', 35, 60], ['pickup', 45, 60], ['bus', 45, 60]]) {
      const { c, rows, first } = crash(k, mph, fps), full = rows[rows.length - 1], h = rows.slice(first), n = h.findIndex((q) => q.D > full.D * 0.995) + 1;
      const when = (f) => { const i = h.findIndex(f); return i < 0 ? 99 : i; };
      out.crash.push({ k, mph, fps, frames: n, first: +(h[0].D / full.D).toFixed(2), up: h.every((q, i) => !i || q.D >= h[i - 1].D - 1e-6), nose: Math.max(...h.slice(0, n).map((q) => Math.abs(q.nose))), jump: Math.max(...h.map((q) => q.jump)) * fps / (mph * MPH), end: full.off, same: c.seen === c.dmg && c.fold === null, tip: Math.min(...h.map((q) => q.tip)) * 57.3, tipEnd: full.tip, seat: Math.max(...h.map((q) => q.seat)),
        order: [when((q) => q.b[0] > 0), when((q) => q.b[2] > 0), when((q) => q.b[1] > 0), when((q) => q.b[6] > 0), when((q) => q.b[2] === 2)], room: (() => { const i = h.findIndex((q) => q.b[2] === 2 || q.b[3] === 2); return i < 0 ? 0 : h[i].off / Math.max(...h.map((q) => q.off)); })(), live: h[0].live, hid: h.every((q) => q.wait === 0 || q.b[2] < 2 || q.b[6] < q.live[6] || q.b[7] < q.live[7]), waitEnd: h[h.length - 1].wait, waited: h[0].wait });
    }
    // 2
    out.rate = [20, 60, 144].map((f) => { const { c } = crash('sedan', 40, f); const o = new Float32Array(cr.DMG_N); cr.readDamage(c.seen, o, 0); return [...o].map((v) => +v.toFixed(2)); });
    // 5
    { clear(); const c = mk('sedan'); wall(c); c.vx = 16; c.asleep = false; while (!c.dmg) V.update(1 / 60); const mid = c.fold.on; V.repair(c); const a = c.seen; V.update(1 / 60); const b = c.seen; for (let i = 0; i < 120; i++) V.update(1 / 60); out.repair = { mid, a: a === null, b: b === null, left: V.folds.length, off: c.offX, waiting: V.loose.pools.some((p) => p.pieces.some((q) => q.live && q.wait)) }; }
    { clear(); const c = mk('sedan'); wall(c); c.vx = 20; c.asleep = false; while (!c.dmg) V.update(1 / 60); V.remove(c); V.update(1 / 60); out.gone = { left: V.folds.length, waiting: V.loose.pools.some((p) => p.pieces.some((q) => q.live && q.wait)) }; }
    // 6: what net/dents.ts does with the bytes: with the dents behind them, and without, as an older page sends them
    { const { c: src } = crash('sedan', 45, 60); const dw = await import('/src/ent/dentWire.ts'), nd = await import('/src/net/dents.ts'), T = new nd.TownDents(G, {}, new Map(), { mode: '' }, {});
      const all = new Uint8Array(8 + dw.DENTS_MAX_BYTES); cd.pack(src.dmg, new DataView(all.buffer), 0);
      const real = all.slice(0, 8 + dw.writeDents(src.dmg, all, 8)), zones = new Uint8Array(11); zones.set(all.subarray(0, 8)); zones[8] = dw.DENTS_UNKNOWN; clear();
      const tell = (fresh, bytes) => { const v = V.ghost('sedan', 0x8899aa); V.ghostPose(v, S.x, S.y, S.z, 1.5708, 0, 0, 0, 0, false, false, 1 / 60);
        T.put(v, bytes, !fresh); const n = v.dmg.dents.n;
        const D = [], off = []; for (let i = 0; i < 90; i++) { V.update(1 / 60); D.push(+v.seen.z[0].toFixed(3)); off.push(v.offX); } const parts = V.loose.alive; V.unghost(v); V.loose.clear(); return { D: D.slice(0, 7), last: D[89], off: Math.max(...off), end: off[89], parts, n }; };
      out.net = { told: tell(false, real), old: tell(false, zones), fresh: tell(true, real) }; }
    // 7
    { clear(); g.freeze(true); g.step(5); const c = g.drive('sedan') && G.player.seated; c.x = S.x - 12; c.z = S.z; c.h = 1.5708; c.y = c.yF = c.yR = S.y; c.vx = c.vz = 0; g.step(2);
      const x = S.x + 12, b = G.col.addBox(x, S.z - 9, x + 1, S.z + 9, S.y + 3); dead.push(() => { b.y1 = -100; });
      const w = G.cam.replay.tape; for (let i = 0; i < 20; i++) { c.h = 1.5708; c.vx = 22; c.vz = 0; c.dmg = null; g.step(1); if (c.x + c.hl > x - 1) break; }
      for (let i = 0; i < 200 && !c.dmg; i++) { c.h = 1.5708; c.vz = 0; g.step(1); }
      const hurt = !!c.dmg; g.step(110);
      const me = c, bytes = () => { const o = new Float32Array(cr.DMG_N); cr.readDamage(me.dmg, o, 0); return [...o].join() + '|' + me.dmg.dents.rev + '|' + [me.x, me.z, me.h, me.pitchV, me.rollV, me.susp, me.offX, me.color, me.wreck, me.then].join(); };
      const seen = [], up = V.update.bind(V), pools = V.loose.pools; let parts = 0;
      for (const pl of pools) { const wr = pl.write; pl.write = function (...a) { parts++; wr.apply(this, a); }; } // (drawn just before the cars)
      V.update = (dt) => { up(dt); if (dt === 0 && w.playing && me.then !== undefined) { // (not the first moments, before she had this car)
        const f = w.focusAt(w.playT, G.camera.position.clone()); seen.push({ x: me.x + me.offX, D: deep(me), b: bits(me.seen), parts, clean: me.seen === null, f: f.x }); } };
      const live = V.loose.list().map((p) => [p.kind, p.x, p.y, p.z].join()).join(';');
      w.rewatch(); let same = true, n = 0; const playing = w.playing;
      while (w.playing && n++ < 900) { w.play(1 / 60); if (!w.playing) break; const a = bytes(); parts = 0; G.render(); same = same && a === bytes(); }
      V.update = up; for (const pl of pools) delete pl.write;
      out.replay = { hurt, playing, n: seen.length, same, live: live === V.loose.list().map((p) => [p.kind, p.x, p.y, p.z].join()).join(';'), parts: V.loose.alive, wall: x - c.hl, seen: seen.map((q) => [+q.x.toFixed(2), +q.D.toFixed(3), q.b[0], q.b[2], q.b[6], q.parts, q.clean ? 1 : 0]), after: c.then === undefined && c.seen === c.dmg };
      w.stop(); }
    clear(); return out;
  });
  const p = (s) => `${q}: ${s}`;
  for (const c of r.crash) {
    const what = `${c.k} at ${c.mph} mph, ${c.fps} frames a second`, most = c.fps === 60 ? 7 : 5, least = c.fps === 60 ? 3 : 2;
    check(c.frames >= least && c.frames <= most && c.first < 0.8 && c.up, p(`${what}: folds over a few frames`), `${c.frames} frames, ${c.first} of it in the first`);
    check(c.nose < 0.0508 && c.jump < 1.3, p(`${what}: the nose stays on the wall and nothing jumps`), `off by ${(c.nose / 0.0254).toFixed(1)} in, fastest ${c.jump.toFixed(2)} of its speed`);
    check(c.end === 0 && c.same && Math.abs(c.tipEnd) < 0.002 && c.tip < -1 && c.tip > -7, p(`${what}: dips and comes back`), `${c.tip.toFixed(1)} degrees`);
    check(c.seat < 0.13, p(`${what}: the driver stays in the seat`), `${(c.seat * 39.37).toFixed(1)} in`);
    const o = c.order.filter((v) => v < 99);
    check(o.every((v, i) => !i || v >= o[i - 1]) && c.waitEnd === 0 && c.hid && c.room < 0.65, p(`${what}: things go in turn`), c.order.join(' ') + `, ${c.room.toFixed(2)} of the slide left as the bumper falls`);
  }
  check(r.crash.some((c) => c.waited > 0 && c.order[4] < 99 && c.order[4] > c.order[1] && c.order[1] > c.order[0]), p('the bumper hangs before it falls'));
  // (The dents themselves differ a little with the place a frame puts the car in at the hit; the damage does not.)
  check(r.rate.every((a) => a.every((v, i) => Math.abs(v - r.rate[0][i]) <= 0.03)), p('the same end at 20, 60 and 144 frames a second'));
  check(r.repair.mid && r.repair.a && r.repair.b && r.repair.left === 0 && r.repair.off === 0 && !r.repair.waiting, p('repaired in the middle of it: whole at once'), JSON.stringify(r.repair));
  check(r.gone.left === 0 && !r.gone.waiting, p('taken away in the middle of it: nothing left behind'), JSON.stringify(r.gone));
  for (const [k, what] of [['told', "another player's new dent folds here too"], ['old', 'and so does one of which an older page sends only the zones']]) {
    const n = r.net[k];
    check(n.D[0] < n.last * 0.8 && n.D[6] === n.last && n.off > 0.1 && n.end === 0 && n.parts > 0 && n.n === (k === 'told' ? 1 : 0), p(what), JSON.stringify(n));
  }
  check(r.net.fresh.D[0] === r.net.fresh.last && r.net.fresh.off === 0 && r.net.fresh.parts === 0, p('one first seen hurt is just hurt'), JSON.stringify(r.net.fresh));
  const R = r.replay, before = R.seen.filter((s) => s[0] < R.wall - 0.05 && R.seen.indexOf(s) < R.seen.findIndex((e) => e[0] >= R.wall - 0.05)), mid = R.seen.filter((s, i) => s[1] > 0 && s[1] < R.seen[R.seen.length - 1][1] * 0.98);
  check(R.hurt && R.playing && before.length > 5 && before.every((s) => s[6] === 1 && s[5] === 0), p('replay: whole on the way in, nothing in the road'), `${before.length} pictures of ${R.n}; ${JSON.stringify(before.filter((s) => s[6] !== 1 || s[5] !== 0).slice(0, 4))}, wall at ${R.wall.toFixed(2)}`);
  check(mid.length >= 3 && R.seen[R.seen.length - 1][1] > 0.2 && R.seen[R.seen.length - 1][5] > 0, p('replay: folds where it hits, and the parts come off'), `${mid.length} pictures of it folding`);
  check(R.same && R.live && R.after, p('replay: the real car is untouched'), JSON.stringify({ same: R.same, live: R.live, after: R.after }));
  check(t.errors.length === 0, p('no errors'), t.errors.slice(0, 3).join(' | ').slice(0, 400));
  await t.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
