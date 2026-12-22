// What one frame costs the main thread, build against build: the same seeded 400 frames downtown, stepped by hand with the
// clock stopped, so neither traffic nor the display's rate decides. node tools/smooth/framecost.mjs [q] [rounds] [dirs]  (a build may carry switches: dist?skipm=0)
import { chromium } from 'playwright';
import { preview } from 'vite';
import path from 'node:path';
import { ROOT } from '../pw.mjs';
const [q = 'high', rounds = '3', dirs = 'dist-before,dist-after'] = process.argv.slice(2), all = {};
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (let r = 0; r < Number(rounds); r++) for (const dir of r % 2 ? dirs.split(',').reverse() : dirs.split(',')) {
  const server = await preview({ root: ROOT, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir.split('?')[0]) }, preview: { port: 0, host: '127.0.0.1' } });
  const b = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', q === 'low' ? '--force_low_power_gpu' : '--force_high_performance_gpu'] });
  const page = await (await b.newContext(q === 'low' ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 960, height: 540 } })).newPage();
  await page.addInitScript(() => { let s = 7; Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=${q}&save=0&net=0&bridge=8&stage=4&promo=0&season=summer&${dir.split('?')[1] ?? ''}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__game?.boot?.playableAt > 0, null, { timeout: 180000 });
  const x = await page.evaluate(async () => {
    const H = window.__game; H.start(); H.setTime(13); H.teleport(-25.5, 120, Math.PI); await new Promise((r) => setTimeout(r, 14000)); H.freeze(true);
    const G = H.game, tick = [], draw = [], all = [];
    for (let i = 0; i < 460; i++) { const t = performance.now(); G.tick(1 / 60); const m = performance.now(); G.render(); const e = performance.now(); if (i >= 60) { tick.push(m - t); draw.push(e - m); all.push(e - t); } if (i % 3 === 2) await new Promise((r) => setTimeout(r, 12)); }
    return { tick, draw, all, calls: G.renderer.info.render.calls };
  });
  const row = [med(x.tick), med(x.draw), med(x.all), [...x.all].sort((a, b) => a - b)[x.all.length >> 2], [...x.all].sort((a, b) => a - b)[Math.floor(x.all.length * 0.99)]].map((n) => +n.toFixed(2));
  (all[dir] ??= []).push(row); console.log(dir, 'tick/draw/all/quarter/p99 ms', row.join('  '), 'calls', x.calls);
  await b.close(); await new Promise((r) => { server.httpServer.close(r); server.httpServer.closeAllConnections?.(); });
}
for (const d in all) console.log('MEDIAN', d, all[d][0].map((_, i) => med(all[d].map((x) => x[i]))).join('  '));
