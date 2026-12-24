// How much garbage a frame makes, and who makes it, build against build, on the game's own clock so that a busy machine does
// not come into it: the car is carried down the avenue in hand-made frames of a sixtieth of a second, first --warm of them (the
// browser has the game's code ready by then), then --frames of them counted.
//   node tools/smooth/garbage.mjs --dir a,b [--q high] [--mobile] [--warm 1500] [--frames 600] [--top 30] [--query x=1]
import { chromium } from 'playwright';
import { preview } from 'vite';
import path from 'node:path';
import { ROOT } from '../pw.mjs';
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const q = String(opt.q ?? 'high'), warm = Number(opt.warm ?? 1500), n = Number(opt.frames ?? 600);
for (const dir of String(opt.dir ?? 'dist').split(',')) {
  const server = await preview({ root: ROOT, configFile: false, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir) }, preview: { port: 0, host: '127.0.0.1' } });
  const b = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--force_low_power_gpu'] });
  const page = await (await b.newContext(opt.mobile ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true } : { viewport: { width: 640, height: 360 } })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=${q}&save=0&net=0&promo=0&bridge=8&stage=4${opt.query ? '&' + opt.query : ''}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__game?.boot?.playableAt > 0, null, { timeout: 240000 });
  await page.evaluate(async () => {
    const H = window.__game, G = H.game; H.start(); H.setTime(13);
    const id = H.spawnVehicle('coupe', -25.5, 280, Math.PI, 0xf0a202), v = G.vehicles.list.find((c) => c.id === id); H.drive(id);
    await new Promise((r) => setTimeout(r, 9000)); H.freeze(true);
    let k = 0;
    window.__go = async (n) => { for (let i = 0; i < n; i++) { const s = (k++ / 60 * 18) % 1200, f = s > 600 ? 1200 - s : s; v.x = -25.5; v.z = 280 - f; v.h = s > 600 ? 0 : Math.PI; v.vx = 0; v.vz = s > 600 ? 18 : -18; v.health = 100; G.tick(1 / 60); G.render(); if (i % 4 === 3) { G.renderer.getContext().finish(); await new Promise((r) => setTimeout(r, 0)); } } };
  });
  await page.evaluate((n) => window.__go(n), warm);
  const c = await page.context().newCDPSession(page);
  await c.send('HeapProfiler.enable'); await c.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await page.evaluate((n) => window.__go(n), n);
  const { profile } = await c.send('HeapProfiler.stopSampling');
  const by = new Map(), walk = (x) => { const f = x.callFrame, k = `${f.functionName || '(anon)'} ${f.url.replace(/^.*\//, '')}:${f.lineNumber + 1}:${f.columnNumber}`; by.set(k, (by.get(k) ?? 0) + x.selfSize); x.children.forEach(walk); };
  walk(profile.head);
  const at = await page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1e6));
  console.log(`${path.basename(dir)} ${q}: heap ${at} MB, ${([...by.values()].reduce((a, x) => a + x, 0) / n / 1024).toFixed(0)} KB a frame`, errors.slice(0, 3));
  for (const [k, x] of [...by].sort((a, c) => c[1] - a[1]).slice(0, Number(opt.top ?? 0))) console.log(`${(x / n / 1024).toFixed(1).padStart(7)} KB  ${k}`);
  await b.close(); server.httpServer.close(); server.httpServer.closeAllConnections?.();
}
process.exit(0);
