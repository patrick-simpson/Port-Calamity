// Which functions make garbage while driving, and which take the time: the browser's own sampling profilers over the line of
// tools/smooth/drive.mjs. Shares, not milliseconds, so a busy machine does not spoil it.
//   node tools/smooth/alloc.mjs [--q high] [--mobile] [--secs 25] [--top 40] [--cpu]
import { boot } from '../pw.mjs';
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const t = await boot({ start: false, mobile: !!opt.mobile, width: opt.mobile ? 844 : 1280, height: opt.mobile ? 390 : 720, timeout: 240000, query: `q=${opt.q ?? 'high'}&save=0&net=0&bridge=8&stage=4&promo=0&season=summer${opt.query ? '&' + opt.query : ''}` });
await t.page.waitForFunction(() => window.__game.boot.playableAt > 0, null, { timeout: 240000 });
await t.page.evaluate(async () => {
  const H = window.__game, G = H.game; H.start(); H.setTime(13);
  const id = H.spawnVehicle('coupe', -25.5, 280, Math.PI, 0xf0a202), v = G.vehicles.list.find((c) => c.id === id); H.drive(id);
  await new Promise((r) => setTimeout(r, 12000));
  const a = performance.now(); window.__f0 = G.frame;
  const go = () => { const s = ((performance.now() - a) / 1000 * 25) % 1200; const f = s > 600 ? 1200 - s : s; v.x = -25.5; v.z = 280 - f; v.h = s > 600 ? 0 : Math.PI; v.vx = 0; v.vz = s > 600 ? 25 : -25; requestAnimationFrame(go); }; go();
});
const c = await t.page.context().newCDPSession(t.page);
await c.send('HeapProfiler.enable'); await c.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
if (opt.cpu) { await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 }); await c.send('Profiler.start'); }
await t.page.waitForTimeout(Number(opt.secs ?? 25) * 1000);
const { profile } = await c.send('HeapProfiler.stopSampling');
const frames = await t.page.evaluate(() => window.__game.game.frame - window.__f0);
const by = new Map(), walk = (n) => { const f = n.callFrame, k = `${f.functionName || '(anon)'} ${f.url.replace(/^.*?\/(src|node_modules)\//, '$1/').replace(/\?.*/, '')}:${f.lineNumber + 1}`; by.set(k, (by.get(k) ?? 0) + n.selfSize); n.children.forEach(walk); };
walk(profile.head);
const tot = [...by.values()].reduce((a, b) => a + b, 0);
console.log(`frames ${frames}, allocated ${(tot / frames / 1024).toFixed(0)} KB a frame`);
for (const [k, n] of [...by].sort((a, b) => b[1] - a[1]).slice(0, Number(opt.top ?? 40))) console.log(`${(n / frames / 1024).toFixed(1).padStart(7)} KB  ${k}`);
if (opt.cpu) {
  const { profile: p } = await c.send('Profiler.stop'), id = new Map(p.nodes.map((n) => [n.id, n])), self = new Map(); let all = 0;
  p.samples.forEach((s, i) => { const n = id.get(s), f = n.callFrame, k = `${f.functionName || '(anon)'} ${f.url.replace(/^.*?\/(src|node_modules)\//, '$1/').replace(/\?.*/, '')}:${f.lineNumber + 1}`, d = p.timeDeltas[i]; if (f.functionName === '(idle)') return; all += d; self.set(k, (self.get(k) ?? 0) + d); });
  console.log('\nself time, share of busy time, ms a frame'); for (const [k, n] of [...self].sort((a, b) => b[1] - a[1]).slice(0, Number(opt.top ?? 40))) console.log(`${(100 * n / all).toFixed(1).padStart(6)}% ${(n / 1000 / frames).toFixed(2).padStart(7)}  ${k}`);
}
await t.close();
