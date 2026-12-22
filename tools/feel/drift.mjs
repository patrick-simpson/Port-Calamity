// Drift pictures and motion numbers (lane FEEL, Dec 21): drive a real car with the real keys, frame by frame.
//
//   node tools/feel/drift.mjs --out <folder> [--q high] [--hour 15] [--weather clear|rain] [--road dry|wet] [--set main,seq,wet,...]
//
//   main   a handbrake turn and power slide on a wide paved lot: the chase camera at five moments
//   seq    twelve frames of the same slide, 1/12 s apart, on one sheet (seq_00.png .. seq_11.png)
//   top    the same slide from above (tyre marks and the shape of the smoke)
//   soft   the same on sand and on grass; wet: on a wet road
//   cam    no pictures: how evenly the camera moves (jerk) at 60, 30, 144 and uneven frame rates
// Browsers are muted (pw.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { boot } from '../pw.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'scratch/drift'), Q = arg('q', 'high'), HOUR = +arg('hour', 15), WX = arg('weather', 'clear'), SET = arg('set', 'main,seq,top').split(',');
const W = +arg('w', 1920), H = +arg('h', 1080), EXTRA = arg('query', '');
fs.mkdirSync(OUT, { recursive: true });
const t = await boot({ query: `net=0&save=0&stage=4&road=${arg('road', 'dry')}&season=summer&q=${Q}${EXTRA ? '&' + EXTRA : ''}`, width: W, height: H });
await t.page.evaluate(() => {
  const G = window.__game, g = G.game;
  let s = 12345; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const css = document.createElement('style'); css.textContent = '.tt,.tut,.tt-tab,.tt-hd,.tut,[id*="tut"],[class^="tut"],.hud-names,[class*="name"],#hud,[class*="hud"],[class*="toast"],[class*="touch"]{visibility:hidden!important}'; document.head.appendChild(css);
  const keys = (list) => { for (const a of ['forward', 'back', 'left', 'right', 'handbrake']) if (list.includes(a)) g.input.held.add(a); else g.input.held.delete(a); for (const [a, k] of [['forward', 'KeyW'], ['back', 'KeyS'], ['left', 'KeyA'], ['right', 'KeyD']]) if (list.includes(a)) g.input.keys.add(k); else g.input.keys.delete(k); };
  window.__keys = keys;
  // The run: up to speed, then flick, then hold the slide on the power. dt list or a number.
  window.__car = (x, z, h, kind = 'muscle') => {
    if (g.player.vehicle) g.player.exit();
    for (const o of [...g.vehicles.list]) if (o === window.__v || Math.hypot(o.x - x, o.z - z) < 75) g.vehicles.remove(o);
    G.teleport(x, z, h); G.step(2);
    const id = G.drive(kind), v = g.vehicles.list.find((c) => c.id === id);
    v.color = 0xe8e8e4; v.x = x; v.z = z; v.h = h; G.step(4);
    return (window.__v = v);
  };
  window.__phase = (T) => T < 0.05 ? ['forward'] : T < 0.75 ? ['forward', 'left', 'handbrake'] : T < 1.5 ? ['forward', 'left'] : T < 1.9 ? ['forward', 'left', 'handbrake'] : T < 3.1 ? ['forward', 'left'] : T < 3.4 ? ['forward', 'left', 'handbrake'] : ['forward', 'left'];
  window.__launch = (sp) => { const v = window.__v; v.vx = Math.sin(v.h) * sp; v.vz = Math.cos(v.h) * sp; };
  window.__T = 0;
  window.__run = (secs, dt = 1 / 60, rec = null) => { let left = secs; while (left > 1e-6) { const d = typeof dt === 'function' ? dt() : dt; keys(window.__phase(window.__T)); g.tick(d); window.__T += d; left -= d; if (rec) rec(d); } };
});
for (let i = 0; i < 40; i++) { if (await t.game((G) => G.game.fx.fxSheet && G.game.fx.flipbook)) break; await t.page.waitForTimeout(400); }
const sky = async () => { await t.game((G, a) => { G.game.sky.ask(a[0], a[1], true); }, [HOUR, WX]); };
await sky();
const SPOT = { x: +arg('x', -552), z: +arg('z', -76), h: +arg('face', 1.2) };
const begin = async (s = SPOT, sp = 17) => { await t.game((G, a) => { window.__car(a[0], a[1], a[2]); }, [s.x, s.z, s.h]); await sky(); await t.page.waitForTimeout(1200); await t.game((G, sp) => { G.step(20); window.__keys([]); window.__launch(sp); window.__T = 0; }, sp); };
const snap = async (n) => { await t.game((G) => G.game.render()); await t.page.screenshot({ path: path.join(OUT, n) }); };
await begin(); await t.page.waitForTimeout(6000);
if (SET.includes('main')) {
  await begin();
  let k = 0; for (const d of [0.5, 0.6, 0.7, 0.8, 1.0]) { await t.game((G, d) => window.__run(d), d); await snap(`main_${k++}.png`); }
  console.log(await t.game(() => { const v = window.__v; return JSON.stringify({ x: v.x, z: v.z, slip: v.slip, sp: Math.hypot(v.vx, v.vz) }); }));
}
if (SET.includes('seq')) {
  await begin(); await t.game(() => window.__run(1.6));
  for (let k = 0; k < 12; k++) { await snap(`seq_${String(k).padStart(2, '0')}.png`); await t.game(() => window.__run(5 / 60)); }
}
if (SET.includes('top')) {
  await begin(); await t.game(() => window.__run(3));
  await t.game((G) => { const v = window.__v; G.view(v.x - 14, 17, v.z - 14, v.x, 0, v.z); G.step(1); }); await snap('top.png');
  await t.game((G) => { const v = window.__v; G.view(v.x - 5, 1.6, v.z + 9, v.x - 2, 0.8, v.z); G.step(1); }); await snap('low.png');
  await t.game((G, a) => { const v = window.__v; window.__keys([]); v.vx = v.vz = 0; for (let i = 0; i < 4500; i++) { G.game.tick(1 / 60); } G.view(a.x + 8, 11, a.z - 30, a.x + 22, 0, a.z - 2); G.step(1); }, SPOT); await snap('marks.png');
  await t.game((G) => G.view());
}
if (SET.includes('soft')) {
  for (const [n, x, z, h] of [['sand', +arg('sx', 200), +arg('sz', 432), 1.57], ['grass', +arg('gx', -396), +arg('gz', 278), 1.57]]) {
    await begin({ x, z, h }, 14);
    await t.game(() => window.__run(1.5)); await snap(`soft_${n}.png`);
    console.log(n, await t.game(() => JSON.stringify({ soft: window.__v.soft, slip: window.__v.slip, x: window.__v.x, z: window.__v.z })));
  }
}
if (SET.includes('cam')) {
  const res = await t.game((G, S) => {
    const g = G.game, out = {};
    const rates = { 60: 1 / 60, 144: 1 / 144, 30: 1 / 30, uneven: (() => { let i = 0; return () => [1 / 60, 1 / 60, 1 / 30, 1 / 60, 1 / 60, 1 / 60, 1 / 20][i++ % 7]; })() };
    for (const k in rates) {
      window.__car(S.x, S.z, S.h); G.step(30); window.__launch(17); window.__T = 0;
      const P = []; let T = 0;
      window.__run(4, rates[k], (d) => { T += d; const c = g.camera, v = window.__v, e = c.matrixWorld.elements; c.updateMatrixWorld(); const dir = Math.atan2(-e[8], -e[10]);
        // Where the car sits in the picture.
        const p = c.position.clone().set(v.x, v.y + 0.7, v.z).project(c); P.push([T, c.position.x, c.position.z, dir, p.x, p.y, d]); });
      // How evenly things move: per-frame velocity, and its change from frame to frame (what the eye calls judder).
      const dv = (i, j) => { let a = P[i][j] - P[i - 1][j]; if (j === 3) a = Math.atan2(Math.sin(a), Math.cos(a)); return a / P[i][6]; };
      const rms = (j, s) => { let n = 0, q = 0, m = 0; for (let i = 2; i < P.length; i++) { const a = (dv(i, j) - dv(i - 1, j)) * s; q += a * a; n++; m = Math.max(m, Math.abs(a)); } return [+(Math.sqrt(q / n)).toFixed(3), +m.toFixed(3)]; };
      const v = window.__v;
      out[k] = { end: [v.x, v.z].map((a) => +a.toFixed(2)), camX: rms(1, 1), camZ: rms(2, 1), yawDeg: rms(3, 57.3), carXpx: rms(4, 960 / 60), carYpx: rms(5, 540 / 60) };
    }
    return out;
  }, SPOT);
  console.log(JSON.stringify(res, null, 1));
}
const errs = t.errors.filter((e) => !/fontsource/.test(e));
console.log('errors', errs.length, errs.slice(0, 3));
await t.close();
