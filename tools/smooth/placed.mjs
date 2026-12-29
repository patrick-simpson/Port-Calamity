// Everything drawn stands where it belongs (src/core/townScene.ts leaves what is switched off out of the placing). A tour of the town,
// the rooms, a night and a crash; for every draw of every picture the object's place is worked out again from the top and compared.
// node tools/smooth/placed.mjs [low|high] [--mobile] [--three]   (--three: with three's own placing, to see what this check says of that)
import { boot } from '../pw.mjs';
const q = process.argv.includes('high') ? 'high' : 'low';
const t = await boot({ query: `q=${q}&net=0&replay=0`, mobile: process.argv.includes('--mobile') });
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
await t.page.evaluate((three) => {
  const G = window.__game.game, R = G.renderer, W = window.__placed = { draws: 0, bad: {}, seen: new Set(), skipped: 0 }, f = R.renderBufferDirect;
  let inside = false; const M4 = G.scene.matrix.constructor, seen = new Map();
  if (three) G.scene.updateMatrixWorld = Object.getPrototypeOf(Object.getPrototypeOf(Object.getPrototypeOf(G.scene))).updateMatrixWorld;
  const world = (o) => { let m = seen.get(o); if (m) return m; const own = o.matrixAutoUpdate ? new M4().compose(o.position, o.quaternion, o.scale) : o.matrix; m = o.parent ? new M4().multiplyMatrices(world(o.parent), own) : own; seen.set(o, m); return m; };
  R.renderBufferDirect = function (cam, sc, geo, mat, ob, gr) {
    let top = ob; while (top.parent) top = top.parent;
    if (!inside) seen.clear(); // (a reflection made between two frames: things have moved since)
    if (top === G.scene) {
      const a = world(ob).elements, b = ob.matrixWorld.elements; W.draws++; W.seen.add(ob.uuid);
      for (let i = 0; i < 16; i++) if (!(Math.abs(a[i] - b[i]) < 1e-3)) { const k = `${ob.name || ob.parent?.name || ob.type}/${cam.isOrthographicCamera ? 'shadow' : 'eye'}/${inside ? 'frame' : 'between'}/${i}`; W.bad[k] = (W.bad[k] ?? 0) + 1; break; }
    }
    return f.apply(this, arguments);
  };
  const draw = G.render.bind(G); G.render = () => { seen.clear(); inside = true; draw(); inside = false; seen.clear(); };
}, process.argv.includes('--three'));
const stage = async (what, fn, arg) => {
  await t.page.evaluate(() => { const W = window.__placed; W.draws = 0; W.bad = {}; W.seen.clear(); });
  await t.page.evaluate(fn, arg);
  const r = await t.page.evaluate(() => { const W = window.__placed; return { draws: W.draws, kinds: W.seen.size, bad: W.bad }; });
  check(r.draws > 50 && !Object.keys(r.bad).length, what, `${r.draws} draws of ${r.kinds} things${Object.keys(r.bad).length ? ', out of place: ' + JSON.stringify(r.bad).slice(0, 300) : ''}`);
};
const go = async ([list, hour]) => { const g = window.__game, G = g.game, wait = () => new Promise((r) => setTimeout(r, 60)); g.setTime(hour); for (const [x, z] of list) for (const h of [0, 2.1, 4.2]) { g.teleport(x, z, h); for (let i = 0; i < 4; i++) { g.step(3); G.render(); await wait(); } } };
// Shops, the hall and the station of Main St, the tower, the casino, the college, the depot, the river front, the pier, the bridge.
const SPOTS = [[-30, 285], [-31, 120], [-26, -200], [76, -1790], [72, -1700], [0, 0], [120, 60], [-120, -60], [580, -1690], [100, -1900], [-200, 290], [0, -600], [300, -1700], [-300, -1800], [200, 200]];
await stage('the town by day', go, [SPOTS, 13]);
await stage('the town at night', go, [SPOTS, 22]);
await stage('driving, a crash, back on foot', async () => {
  const g = window.__game, G = g.game; g.teleport(-25.5, 200, Math.PI); g.drive('coupe'); const v = G.player.vehicle;
  for (let i = 0; i < 60; i++) { v.vx = 0; v.vz = -22; v.h = Math.PI; g.step(4); G.render(); }
  for (const s of [12, 20, 25]) { G.vehicles.impact(v, s, null, v.x, v.z - v.hl, 6, 0, 1); for (let i = 0; i < 12; i++) { g.step(2); G.render(); } }
  G.player.exit(); for (let i = 0; i < 20; i++) { g.step(3); G.render(); }
});
await stage('the diner, the pub, the library, the museum, the depot', async () => {
  const g = window.__game, G = g.game, n = G.todo.nightlife, c = G.todo.civic, look = async () => { for (let i = 0; i < 10; i++) { g.step(3); G.render(); await new Promise((r) => setTimeout(r, 80)); } };
  for (const k of ['diner', 'pub']) if (n.v[k]) { n.enter(n.v[k]); await look(); n.leave(); await look(); }
  for (const k of Object.keys(c.v)) { for (let i = 0; i < 60 && c.inside !== k; i++) { c.enter(c.v[k]); await new Promise((r) => setTimeout(r, 100)); } await look(); c.leave(); await look(); }
});
check(!t.errors.length, 'no page errors', JSON.stringify(t.errors).slice(0, 300));
await t.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
