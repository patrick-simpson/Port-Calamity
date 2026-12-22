// What one frame costs the main thread, build against build: node tools/smooth/framecost.mjs [q] [rounds] [builds] [wait s]
// All the builds are open at once at the same place downtown, clocks stopped, and take turns at forty hand-stepped frames
// each, so whatever else the computer is doing falls on all of them alike. The number to read is the last column: each
// turn against the first build's turn next to it. A build may carry switches: dist-after?skipm=0
import { chromium } from 'playwright';
import { preview } from 'vite';
import path from 'node:path';
import { ROOT } from '../pw.mjs';
const [q = 'high', rounds = '30', dirs = 'dist-before,dist-after', wait = '30'] = process.argv.slice(2);
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], open = [];
for (const dir of dirs.split(',')) {
  const server = await preview({ root: ROOT, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir.split('?')[0]) }, preview: { port: 0, host: '127.0.0.1' } });
  const b = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', q === 'low' ? '--force_low_power_gpu' : '--force_high_performance_gpu'] });
  const page = await (await b.newContext(q === 'low' ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 960, height: 540 } })).newPage();
  await page.addInitScript(() => { let s = 7; Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=${q}&save=0&net=0&bridge=8&stage=4&promo=0&season=summer&${dir.split('?')[1] ?? ''}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__game?.boot?.playableAt > 0, null, { timeout: 180000 });
  await page.evaluate(async (s) => {
    const H = window.__game, G = H.game; H.start(); H.setTime(13); H.teleport(-25.5, 120, Math.PI); await new Promise((r) => setTimeout(r, s * 1000)); H.freeze(true);
    const draw = G.render.bind(G); G.render = () => {}; // idle while another build has its turn
    window.__turn = async (n) => { const T = [], D = []; for (let i = 0; i < n; i++) { const t = performance.now(); G.tick(1 / 60); const m = performance.now(); draw(); const e = performance.now(); if (i > 4) { T.push(m - t); D.push(e - m); } if (i % 2) await new Promise((r) => setTimeout(r, 8)); } const md = (a) => a.sort((x, y) => x - y)[a.length >> 1]; return [md(T), md(D), G.renderer.info.render.calls, G.renderer.info.render.triangles, G.vehicles.list.length, G.people.list?.length ?? 0]; };
  }, Number(wait));
  open.push({ dir, b, server, page, t: [], d: [], x: null });
}
for (let r = 0; r < Number(rounds); r++) for (const o of r % 2 ? [...open].reverse() : open) { const x = await o.page.evaluate(() => window.__turn(45)); o.t.push(x[0]); o.d.push(x[1]); o.x = x.slice(2); }
const a = open[0], sum = (o, i) => o.t[i] + o.d[i];
for (const o of open) console.log(o.dir.padEnd(26), `tick ${med(o.t).toFixed(2)}  draw ${med(o.d).toFixed(2)}  both ${med(o.t.map((_, i) => sum(o, i))).toFixed(2)} ms   against the first: tick ${med(o.t.map((_, i) => o.t[i] - a.t[i])).toFixed(2)}  draw ${med(o.d.map((_, i) => o.d[i] - a.d[i])).toFixed(2)}  both ${med(o.t.map((_, i) => sum(o, i) - sum(a, i))).toFixed(2)} ms   calls,tris,cars,people ${o.x}`);
for (const o of open) { await o.b.close(); o.server.httpServer.close(); o.server.httpServer.closeAllConnections?.(); }
process.exit(0);
