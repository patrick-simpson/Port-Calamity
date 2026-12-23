// How many draw calls the cars cost, on Low, Medium and High, always at the same places with the same dice, so a before
// and an after can be set side by side.
//   PW_GPU=low node tools/cars/draws.mjs [--q low,medium,high] [--out file.json] [--shots <dir>] [--real 1] [--query lowbase=1]
//
// --real 1   as if REAL_CARS were on (src/ent/vehicleSpecs.ts): the page is served that one line changed, the file is not.
// Places: "row" is two of every kind of car stood in two rows down one street, seen from its end (nothing left to
// chance); "town", "heights" and "tepid" are three busy places with the traffic that happens there, the mean of 20
// pictures over ten seconds. `cars` counts what the vehicle code itself draws, `wheels` the wheels in that; the shadow
// pass is counted in both. `all` is the whole picture.
import fs from 'node:fs';
import path from 'node:path';
import { boot } from '../pw.mjs';

const a = process.argv.slice(2), opt = {};
for (let i = 0; i < a.length; i++) { const k = a[i].replace(/^--/, ''); opt[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : '1'; }
const ROW = ['sedan', 'hatch', 'coupe', 'muscle', 'sports', 'pickup', 'van', 'taxi', 'tow', 'bus', 'cruiser', 'bolt', 'cmax', 'engine', ...(opt.real ? ['f150', 'outback', 'rav4'] : [])];
const PLACES = { town: [-30, 0, 3.14], heights: [-240, -320, 3.14], tepid: [70, -1560, 3.14] };
const DICE = () => {
  let s = 20261222;
  window.__dice = () => { s = 20261222; };
  Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};
/** One picture, counted by whose mesh each draw is. */
const COUNT = () => {
  const G = window.__game.game, R = G.renderer, V = G.vehicles, own = new Map();
  for (const b of V.batchList) for (const s of b.sets) { for (const m of s.body) own.set(m, 'body'); if (s.wheels) own.set(s.wheels, 'wheels'); }
  for (const w of V.wheelSets ?? []) own.set(w.mesh, 'wheels');
  const r = { all: 0, cars: 0, wheels: 0, shadow: 0, tris: 0 }, orig = R.renderBufferDirect;
  R.renderBufferDirect = function (cam, sc, geo, mat, obj, grp) {
    const k = own.get(obj);
    if (k && !(obj.isInstancedMesh && obj.count === 0)) {
      r.cars++; if (k === 'wheels') r.wheels++;
      if (mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial) r.shadow++;
      r.tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3 * (obj.isInstancedMesh ? obj.count : 1);
    }
    return orig.call(this, cam, sc, geo, mat, obj, grp);
  };
  try { G.render(); } finally { delete R.renderBufferDirect; if (R.renderBufferDirect !== orig) R.renderBufferDirect = orig; }
  r.all = R.info.render.calls;
  r.kinds = V.batchList.filter((b) => b.sets.some((s) => s.n > 0)).length;
  return r;
};

const out = {};
for (const q of (opt.q ?? 'low,medium,high').split(',')) {
  const t = await boot({ start: false, wait: false, width: 1280, height: 720, query: `net=0&save=0&xmas=0&season=summer&road=dry&stage=4&q=${q}${opt.query ? '&' + opt.query : ''}` });
  await t.page.addInitScript(DICE);
  if (opt.real) await t.page.route('**/src/ent/vehicleSpecs.ts*', async (r) => {
    const res = await r.fetch(), was = await res.text(), now = was.replace(/REAL_CARS(: boolean)? = false/, 'REAL_CARS = true');
    if (now === was) console.log('NOTE the switch was not found');
    await r.fulfill({ response: res, body: now });
  });
  t.errors.length = 0;
  await t.page.goto(t.url, { waitUntil: 'load' });
  await t.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 180000 });
  await t.page.evaluate(() => { window.__game.start(); window.__game.freeze(true); window.__game.step(2); });
  // Every car's file is in (on phones the far levels) before anything is counted.
  await t.page.waitForFunction((ks) => { const g = window.__game.game, v = g.vehicles; return ks.every((k) => { const s = v.assets.get(k); return s && (g.quality.name === 'low' || s.lods.length === 3); }); }, ROW.slice(0, 14), { timeout: 180000, polling: 500 }).catch(() => console.log('NOTE some files never arrived'));
  await t.page.waitForTimeout(3000);
  const rows = {};
  await t.game((g) => { g.setTime(13); g.setWeather('clear'); g.teleport(-44, 30, 0); g.step(30); });
  await t.game((g, kinds) => {
    const V = g.game.vehicles; for (const v of [...V.list]) V.remove(v);
    kinds.forEach((k, i) => { V.spawn(k, -33, 40 + i * 13, 0); V.spawn(k, -27, 40 + i * 13, 0); });
    g.view(-30, 9, 22, -30, 0, 110); g.step(3);
    for (const v of [...V.list]) if (Math.abs(v.x + 30) > 4) V.remove(v);
    g.step(1);
  }, ROW);
  rows.row = await t.page.evaluate(COUNT);
  if (opt.shots) await t.shot(path.resolve(opt.shots, `${q}_row.png`));
  for (const [name, at] of Object.entries(PLACES)) {
    await t.game((g, p) => { const V = g.game.vehicles; g.view(); for (const v of [...V.list]) V.remove(v); window.__dice(); g.teleport(p[0], p[1], p[2]); g.step(120); }, at);
    await t.page.waitForTimeout(1500);
    const sum = {}; let n = 0;
    for (let i = 0; i < 20; i++) { await t.step(30); const r = await t.page.evaluate(COUNT); for (const k in r) sum[k] = (sum[k] ?? 0) + r[k]; n++; }
    rows[name] = Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, +(v / n).toFixed(1)]));
    if (opt.shots) await t.shot(path.resolve(opt.shots, `${q}_${name}.png`));
  }
  out[q] = rows;
  for (const [n, r] of Object.entries(rows)) console.log(`${q.padEnd(7)}${n.padEnd(8)} all ${String(r.all).padStart(6)}  cars ${String(r.cars).padStart(6)}  wheels ${String(r.wheels).padStart(5)}  shadow ${String(r.shadow).padStart(5)}  car triangles ${String(Math.round(r.tris)).padStart(8)}  kinds in the picture ${r.kinds}`);
  if (t.errors.length) console.log('errors', JSON.stringify(t.errors.filter((e) => !/403|font/.test(e)).slice(0, 5)));
  await t.close();
}
if (opt.out) { fs.mkdirSync(path.dirname(path.resolve(opt.out)), { recursive: true }); fs.writeFileSync(path.resolve(opt.out), JSON.stringify(out, null, 1)); }
process.exit(0);
