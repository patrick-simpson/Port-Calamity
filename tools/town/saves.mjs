// A save may stand where the town has a building now (a new one, or one she was on the roof of). Loads such saves, on foot and in vehicles of every
// length, and checks that she comes back in the open: out of every wall, dry, off the rails, able to walk or drive away. A save on open ground must
// come back exactly where it was. The first two are loaded for real (the page is reloaded on them).
//
//   node tools/town/saves.mjs
import { boot } from '../pw.mjs';
import { dump, oriOf, ROOT } from './lib.mjs';

let bad = 0;
const ok = (c, s) => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${s}`); };
const town = await dump(ROOT), up = town.lots.filter((l) => !l.gone && l.osm && l.osm.t !== 0), added = up.filter((l) => l.added);
// Every added building, and one in twelve of the ones that stood before; the middle of each and a spot by a corner.
const inside = [...added, ...up.filter((l, i) => !l.added && i % 12 === 0)].map(oriOf).flatMap((o) => [[o.cx, o.cz], [o.cx + Math.sin(o.h) * o.d * 0.4 + Math.cos(o.h) * o.w * 0.4, o.cz + Math.cos(o.h) * o.d * 0.4 - Math.sin(o.h) * o.w * 0.4]]);
inside.push([407.5, -1452.6]); // (and the blockhouse, where a house stood)
const t = await boot({ query: 'net=0&stage=4&season=summer&xmas=0&q=low', timeout: 240000 });
try {
  const state = () => t.page.evaluate(async () => {
    const g = window.__game.game, p = g.player, v = p.vehicle, { groundAt, isWater } = await import('/src/world/plan.ts'), x = v ? v.x : p.x, z = v ? v.z : p.z, y = groundAt(x, z);
    return { x, z, car: v ? v.spec.kind : '', wall: g.col.pointBlocked(x, z, y + 0.6) || g.col.pointBlocked(x, z, y + 1.2), wet: isWater(x, z), health: p.health, carHealth: v?.health };
  });
  // For real: written to storage, page reloaded.
  for (const [car, what] of [[null, 'on foot'], [{ kind: 'sedan', color: 0x3355aa, health: 90, fuel: 0.5 }, 'in a car']]) {
    const [x, z] = inside[0];
    await t.page.evaluate(async ([x, z, car]) => {
      const { save, capture } = await import('/src/game/save.ts');
      window.__game.teleport(70, -1700, 0); window.__game.step(2); capture(window.__game.game);
      Object.assign(save.data.player, { x, z, h: 0.4, car });
      save.hold = true; save.write(); // (hold: leaving the page must not write where she stands over it)
    }, [x, z, car]);
    await t.page.reload({ waitUntil: 'load' });
    await t.page.waitForFunction(() => window.__game && window.__game.ready, null, { timeout: 240000 });
    await t.page.evaluate(() => { window.__game.start(); window.__game.freeze(true); window.__game.step(60); });
    const s = await state(), d = Math.hypot(s.x - x, s.z - z);
    ok(!s.wall && !s.wet && d > 1 && d < 80 && !!s.car === !!car, `a save inside a building, ${what}: back in the open ${d.toFixed(1)} m away (${s.x.toFixed(1)}, ${s.z.toFixed(1)}), health ${s.health}`);
  }
  // Many, by the same step alone.
  const r = await t.page.evaluate(async (inside) => {
    const { openGround } = await import('/src/game/save.ts'), { SPECS } = await import('/src/ent/vehicleSpecs.ts'), { groundAt, isWater } = await import('/src/world/plan.ts'), { railNear } = await import('/src/world/railway.ts');
    const g = window.__game.game, out = { tried: 0, moved: 0, stayed: 0, far: [], wrong: [], worst: 0, ms: 0 };
    const sizes = [['foot', 0, 0], ...['scooter', 'sedan', 'van', 'bus', 'semi'].filter((k) => SPECS[k]).map((k) => [k, SPECS[k].width / 2, SPECS[k].length / 2])];
    for (const [x, z] of inside) for (const [k, hw, hl] of sizes) {
      out.tried++;
      const t0 = performance.now(), at = openGround(g, x, z, 0.4, hw, hl); out.ms = Math.max(out.ms, performance.now() - t0);
      const y = groundAt(x, z);
      if (!at) { if (g.col.pointBlocked(x, z, y + 0.6)) out.wrong.push([k, x, z, 'left in a wall']); else out.stayed++; continue; }
      out.moved++;
      const d = Math.hypot(at.x - x, at.z - z), gy = groundAt(at.x, at.z);
      out.worst = Math.max(out.worst, d);
      if (d > 60) out.far.push([k, Math.round(x), Math.round(z), Math.round(d)]);
      if (g.col.pointBlocked(at.x, at.z, gy + 0.6) || isWater(at.x, at.z) || railNear(at.x, at.z, 4)) out.wrong.push([k, x, z, 'put somewhere bad']);
      // Again from there: it must be content with its own answer.
      if (openGround(g, at.x, at.z, at.h, hw, hl)) out.wrong.push([k, x, z, 'not content with its own answer']);
    }
    // Open ground, streets, bridges and the square: nobody is moved.
    out.open = [];
    for (const [x, z] of [[70, -1700], [137, -1812], [242, -1635], [-30, -1000], [410, -1435], [22, 290], [0, 500], [-381, -2250], [454, -1300]]) for (const [k, hw, hl] of sizes.slice(0, 3)) { const at = openGround(g, x, z, 0, hw, hl); if (at) out.open.push([k, x, z, at]); }
    // Real cars where people really leave them: driven nose first into a building, and scraped along it, all round the town. They stay put.
    out.pressed = 0; out.nudged = [];
    const H = window.__game, p = g.player;
    for (const [x, z] of inside.filter((_, i) => i % 6 === 0).slice(0, 14)) for (const k of ['sedan', 'van', 'bus']) {
      H.teleport(x, z, 0); // (the streets round it load)
      const a = openGround(g, x, z, 0, SPECS[k].width / 2 + 1, SPECS[k].length / 2 + 1); if (!a) continue;
      const v = g.vehicles.spawn(k, a.x, a.z, Math.atan2(x - a.x, z - a.z)); p.teleport(a.x + 3, a.z + 3, 0); p.enterVehicle?.(v); if (p.vehicle !== v) { p.vehicle = v; v.driver = 'player'; }
      for (let i = 0; i < 150; i++) { v.ctl.accel = 0.35; v.ctl.steer = i > 90 ? 0.4 : 0; const { x: vx, z: vz } = v; H.step(1); v.ctl.accel = 0.35; if (i > 60 && Math.hypot(v.x - vx, v.z - vz) < 0.001) break; }
      out.pressed++;
      const at = openGround(g, +v.x.toFixed(2), +v.z.toFixed(2), +v.h.toFixed(3), v.spec.width / 2, v.spec.length / 2);
      if (at) out.nudged.push([k, +v.x.toFixed(1), +v.z.toFixed(1), +Math.hypot(at.x - v.x, at.z - v.z).toFixed(1)]);
      p.vehicle = null; g.vehicles.remove(v);
    }
    return out;
  }, inside);
  ok(r.wrong.length === 0, `${r.tried} saves inside buildings: ${r.moved} moved into the open, ${r.stayed} already clear, furthest ${r.worst.toFixed(0)} m, slowest ${r.ms.toFixed(0)} ms ${JSON.stringify(r.wrong.slice(0, 5))}`);
  ok(r.far.length === 0, `none sent further than 60 m ${JSON.stringify(r.far.slice(0, 5))}`);
  ok(r.open.length === 0, `saves on open ground come back where they were ${JSON.stringify(r.open.slice(0, 3))}`);
  ok(r.nudged.length === 0, `${r.pressed} cars pushed up against buildings: none moved ${JSON.stringify(r.nudged.slice(0, 6))}`);
  ok(t.errors.length === 0, `no page errors ${JSON.stringify(t.errors.slice(0, 2))}`);
} finally { await t.close(); }
process.exit(bad ? 1 : 0);
