// Unit 7: walk toward Main St, Postponement Hall and a house street in the PRODUCTION build and look for level pops.
//   node tools/lead/popsweep.mjs [tag]       (npm run build first). Writes shots/popsweep/*.png and sheet_*.png.
// For THREE.LOD buildings: stills straddling each switch distance (camera on the building's front axis at eye height),
// plus the same view at the switch distance with the level forced to the near and the far one (a pure pop picture),
// and the mean pixel difference of each pair (sharp).
import { boot } from '../pw.mjs';
import fs from 'node:fs';
import sharp from 'sharp';
const OUT = 'shots/popsweep/';
fs.mkdirSync(OUT, { recursive: true });
const tag = process.argv[2] || '';
const diff = async (a, b) => {
  const [x, y] = await Promise.all([a, b].map((f) => sharp(f).removeAlpha().raw().toBuffer()));
  let s = 0; for (let i = 0; i < x.length; i++) s += Math.abs(x[i] - y[i]); return +(s / x.length).toFixed(2);
};
const t = await boot({ dist: true, query: 'q=high&net=0' });
const log = [];
// Main St is walked along the street's middle (x = 70), at the LOD distance d from the building's origin.
const at = (T, label, d) => label === 'mainst' ? [70, T.o[2] - Math.sqrt(Math.max(d * d - (70 - T.o[0]) ** 2, 0))] : [T.o[0] + T.f[0] * d, T.o[2] + T.f[1] * d];
const ground = async (x, z) => { await t.game((g, a) => { g.teleport(a.x, a.z, 0); g.step(8); }, { x, z }); return (await t.info()).y; };
async function still(name, c, tg, force) {
  await t.game((g, a) => {
    g.view(a.c[0], a.c[1], a.c[2], a.tg[0], a.tg[1], a.tg[2]); g.step(30);
    const L = window.__u7;
    if (L) { L.autoUpdate = a.force == null; if (a.force != null) L.levels.forEach((l, i) => { l.object.visible = i === a.force; }); }
    g.step(2);
  }, { c, tg, force });
  await t.page.waitForTimeout(900); await t.step(4);
  const f = `${OUT}${name}${tag}.png`; await t.shot(f); return f;
}
async function sheet(name, files, labels) {
  const p = await t.page.context().newPage();
  const img = (f, l) => `<div style="width:33.3%;display:inline-block;position:relative"><img src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}" style="width:100%"><div style="position:absolute;left:4px;top:2px;color:#ff0;font:bold 15px monospace;text-shadow:0 0 3px #000">${l}</div></div>`;
  await p.setContent(`<body style="margin:0;background:#000;width:1500px">${files.map((f, i) => img(f, labels[i])).join('')}</body>`);
  await p.setViewportSize({ width: 1500, height: 400 });
  await p.screenshot({ path: `${OUT}sheet_${name}${tag}.png`, fullPage: true }); await p.close();
}
await t.game((g) => { g.setWeather('clear'); g.setTime(13); g.teleport(76, -1700, 0); g.step(30); });
await t.page.waitForTimeout(16000); await t.step(30); await t.page.keyboard.press('KeyK');
const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
// The LOD buildings: [label, level distances to match, point to pick the nearest]
for (const [label, dists, near] of [['mainst', [0, 48, 150], [70, -1700]], ['ph', [0, 60, 210], [131, -1820]]]) {
  const T = await t.page.evaluate((a) => {
    const scene = window.__game.game.scene; let best = null, bd = 1e9;
    scene.traverse((o) => {
      if (!o.isLOD || o.levels.length !== 3 || o.levels.some((l, i) => l.distance !== a.dists[i])) return;
      o.updateMatrixWorld(true); const e = o.matrixWorld.elements, d = Math.hypot(e[12] - a.near[0], e[14] - a.near[1]);
      if (d < bd) { bd = d; best = o; }
    });
    if (!best) return null;
    window.__u7 = best; const e = best.matrixWorld.elements, fl = Math.hypot(e[8], e[10]);
    const g0 = best.levels[0].object.geometry; g0.computeBoundingBox(); const c = g0.boundingBox.getCenter(new (g0.boundingBox.min.constructor)());
    c.applyMatrix4(best.matrixWorld);
    const f = a.label === 'mainst' ? [Math.sign(70 - e[12]), 0] : [e[8] / fl, e[10] / fl];
    return { o: [e[12], e[13], e[14]], f, c: [c.x, c.y, c.z] };
  }, { dists, near, label });
  if (!T) { console.log('no LOD for', label); continue; }
  if (ONLY && !ONLY.includes(label)) continue;
  const [, s1, s2] = dists;
  const ds = [...new Set([s2 + 10, s2, s2 - 10, 120, s1 + 20, s1 + 10, s1, s1 - 10, s1 - 20].filter((d) => d >= 20 && d <= 210))].sort((a, b) => b - a);
  const files = [], labels = [];
  for (const d of ds) {
    const [x, z] = at(T, label, d), y = (await ground(x, z)) + 1.7;
    const lv = await t.page.evaluate(() => window.__u7.getCurrentLevel());
    const f = await still(`${label}_${d}`, [x, y, z], [T.c[0], Math.max(T.c[1], y), T.c[2]], null);
    const lv2 = await t.page.evaluate(() => window.__u7.getCurrentLevel());
    files.push(f); labels.push(`${label} ${d} m  L${lv2}`);
  }
  for (let i = 1; i < files.length; i++) log.push(`${labels[i - 1]} -> ${labels[i]}: diff ${await diff(files[i - 1], files[i])}`);
  await sheet(label, files, labels);
  // Pure pop: same camera at each switch distance, level forced near/far.
  const pf = [], pl = [];
  for (const [s, a, b] of [[s1 + 1, 0, 1], [s2 + 1, 1, 2]]) {
    const [x, z] = at(T, label, s), y = (await ground(x, z)) + 1.7;
    const tg = [T.c[0], Math.max(T.c[1], y), T.c[2]];
    const fa = await still(`${label}_pop${s}_L${a}`, [x, y, z], tg, a), fb = await still(`${label}_pop${s}_L${b}`, [x, y, z], tg, b);
    log.push(`${label} at ${s} m, L${a} vs L${b}: diff ${await diff(fa, fb)}`);
    pf.push(fa, fb); pl.push(`${s} m L${a}`, `${s} m L${b}`);
  }
  await t.page.evaluate(() => { const L = window.__u7; L.autoUpdate = true; L.levels.forEach((l) => { l.object.visible = true; }); window.__u7 = null; });
  await sheet(`${label}_pop`, pf, pl);
}
if (!ONLY || ONLY.includes('houses'))
// Houses: instanced, regrouped by distance from the camera (55 / 170 m). The td_a pair from scratch/houses-dec7.
{
  const M = [-421.4, -1288.7], n = [-0.96, -0.29];
  await t.game((g, a) => { g.teleport(a.M[0] + a.n[0] * 40, a.M[1] + a.n[1] * 40, 0); g.step(30); }, { M, n });
  await t.page.waitForTimeout(9000); await t.step(20);
  const Y = await ground(M[0] + n[0] * 8, M[1] + n[1] * 8);
  const files = [], labels = [];
  for (const d of [190, 180, 170, 160, 150, 75, 65, 55, 45, 35]) {
    const x = M[0] + n[0] * d, z = M[1] + n[1] * d, y = (await ground(x, z)) + 1.7;
    files.push(await still(`house_${d}`, [x, y, z], [M[0], Y + 4, M[1]], null)); labels.push(`houses ${d} m`);
  }
  for (let i = 1; i < files.length; i++) log.push(`${labels[i - 1]} -> ${labels[i]}: diff ${await diff(files[i - 1], files[i])}`);
  await sheet('houses', files, labels);
}
console.log(log.join('\n'));
console.log('errors', JSON.stringify(t.errors));
await t.close();
