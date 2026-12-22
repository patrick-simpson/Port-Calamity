// Pictures of normal play for looking at the picture itself: the same places, hour and cameras every time.
//   node tools/photo/picture.mjs <outdir> [--only a,b] [--query q=high] [--w 1920 --h 1080]
// Stills from the player's own camera (on foot and at the wheel), and `seq` places: consecutive frames of a camera
// gliding along a street, with a map of how much each pixel flickers (its change from frame to frame that then
// changes back), which is what shimmer and crawl are. A still cannot show either. The glide is 2 cm a frame, so what
// really moves hardly changes a pixel and what is left is the crawl.
//   --glide 0.004   a slower glide: at 2 cm a frame a twig or a grain of asphalt close by does cross whole pixels
//   --ss 2          draw at twice the size and scale down: the flicker a perfect picture would have, the floor to judge by
//   --dist <folder> the built game in that folder's dist/ in place of the source here (1: this one's), for a before and an after
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { boot } from '../pw.mjs';

const args = process.argv.slice(2), out = args[0], opt = {};
for (let i = 1; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : '1'; }
const only = opt.only ? opt.only.split(',') : null;
const PLACES = [
  { n: 'downtown-drive', at: [-30, 60, 3.14], hour: 13, drive: 'sports', keys: 'KeyW', steps: 70 },
  { n: 'downtown-foot', at: [-18, 40, 3.14], hour: 15 },
  { n: 'park-foot', at: [140, -110, 1.57], hour: 10 },
  { n: 'heights-drive', at: [-200, -320, 1.57], hour: 16, drive: 'sedan', keys: 'KeyW', steps: 60 },
  { n: 'heights-foot', at: [0, -311, 1.57], hour: 14 },
  { n: 'mainst-foot', land: 1, at: [72, -1300, 3.14], hour: 14 },
  { n: 'mainst-drive', land: 1, at: [80, -1180, 3.14], hour: 11, drive: 'sedan', keys: 'KeyW', steps: 60 },
  { n: 'road-above', at: [-30, 0, 3.14], hour: 13, view: [-22, 14, 22, -31, 0, -6] },
  { n: 'night-foot', at: [-18, 40, 3.14], hour: 22 },
];
const SEQ = [
  { n: 'seq-downtown', at: [-30, 0, 3.14], hour: 13, a: [-32, 2.6, 60, -32, 1.6, -40], d: [0, 0, -0.02] },
  { n: 'seq-park', at: [140, -110, 1.57], hour: 10, a: [100, 2.6, -118, 200, 2, -112], d: [0.02, 0, 0] },
  { n: 'seq-heights', at: [0, -320, 1.57], hour: 16, a: [-60, 2.6, -320, 40, 1.6, -320], d: [0.02, 0, 0] },
];
const SS = +(opt.ss ?? 1), GLIDE = +(opt.glide ?? 0.02) / 0.02;
fs.mkdirSync(out, { recursive: true });
let t = null, land = null;
const errs = [];
async function open(l) {
  if (t && land === l) return;
  if (t) { errs.push(...t.errors); await t.close(); }
  land = l;
  t = await boot({ width: +(opt.w ?? 1920) * SS, height: +(opt.h ?? 1080) * SS, dist: !!opt.dist, root: opt.dist && opt.dist !== '1' ? opt.dist : undefined, mobile: !!opt.mobile, query: (opt.query ?? 'q=high') + (l ? '&bridge=8&stage=4' : '') + '&save=0&net=0' });   // net=0: the town would bring its own weather back
  // The town's storms and floods go by the real date: always the same one here, a dry one.
  await t.game(() => { const now = Date.now, off = Date.UTC(2026, 11, 22, 1, 30) - now(); Date.now = () => now() + off; });
  // Pictures of the town, so no panels, notices or map over it (--hud keeps them).
  if (!opt.hud) await t.page.addStyleTag({ content: '#hud, #touch, #title, body > div { display: none !important; }' });
}
const settle = async () => { for (let i = 0; i < 7; i++) { await t.page.waitForTimeout(1200); await t.step(4); } };
for (const p of [...PLACES, ...SEQ].filter((p) => !only || only.some((o) => p.n.startsWith(o))).sort((a, b) => (a.land ?? 0) - (b.land ?? 0))) {
  await open(p.land ?? 0);
  await t.game((g) => { g.view(); if (g.game.player.vehicle) g.game.player.exit(); });
  await t.game((g, w) => { g.setTime(w.hour); g.setWeather('clear'); g.teleport(...w.at); }, p);
  if (p.drive) await t.game((g, k) => { g.drive(k); }, p.drive);
  await t.step(30); await settle();
  if (p.keys) { await t.page.keyboard.down(p.keys); await t.step(p.steps); await t.page.keyboard.up(p.keys); }
  await t.game((g, w) => g.setTime(w.hour), p); await t.step(3);
  if (p.view) { await t.game((g, v) => g.view(...v), p.view); await t.step(1); }
  if (!p.a) { await t.shot(path.resolve(out, p.n + '.png')); console.log(p.n, t.errors.length); continue; }
  // Frames of a still town and a moving eye: anything that jumps there and back is shimmer.
  const F = +(opt.frames ?? 12), raw = [];
  for (let f = 0; f < F; f++) {
    const v = p.a.map((c, i) => c + p.d[i % 3] * GLIDE * f);
    await t.game((g, v) => { g.view(...v); g.step(1, 1e-6); }, v);
    let png = await t.page.screenshot();
    if (SS > 1) png = await sharp(png).resize(+(opt.w ?? 1920), +(opt.h ?? 1080), { kernel: 'lanczos2' }).png().toBuffer();
    if (f < 6) fs.writeFileSync(path.join(out, `${p.n}-${f}.png`), png);
    raw.push(await sharp(png).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true }));
  }
  const { width: W, height: H } = raw[0].info, map = Buffer.alloc(W * H); let sum = 0, hot = 0;
  for (let i = 0; i < W * H; i++) {
    let s = 0;
    for (let f = 1; f < F - 1; f++) { const a = raw[f - 1].data[i], b = raw[f].data[i], c = raw[f + 1].data[i]; const u = b - a, v = b - c; if (u * v > 0) s += Math.min(Math.abs(u), Math.abs(v)); }
    s /= F - 2; sum += s; if (s > 8) hot++; map[i] = Math.min(255, s * 8);
  }
  await sharp(map, { raw: { width: W, height: H, channels: 1 } }).png().toFile(path.join(out, p.n + '-flicker.png'));
  console.log(p.n, 'flicker', (sum / W / H).toFixed(3), 'hot %', (100 * hot / W / H).toFixed(3));
}
errs.push(...(t?.errors ?? []));
await t?.close();
if (errs.length) { console.log('errors', errs.slice(0, 6)); process.exitCode = 1; }
