// What stands still behind the title card: every stretch the main thread is held before the card says "start", and how long
// the start took. node tools/smooth/startup.mjs --dir a,b [--q high] [--mobile] [--runs 3] [--cpu] [--slow 1.6] [--throttle 4] [--query x=1]
//   --cpu       one run each with the browser's profiler: the heaviest functions of each stretch over 150 ms (a build with
//               its names kept reads best)
//   --progs     the shaders a frame had to stand and wait for: what was being drawn, and how long
//   --slow      the network held to this many Mbit/s, --throttle: the processor made this many times slower
// Builds take turns, so whatever else the computer does falls on all alike. Every run is a fresh browser.
import { chromium } from 'playwright';
import { preview } from 'vite';
import path from 'node:path';
import { ROOT } from '../pw.mjs';
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const dirs = String(opt.dir ?? 'dist').split(','), runs = Number(opt.runs ?? 1), q = String(opt.q ?? 'high'), mobile = !!opt.mobile;
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const gpu = process.env.PW_GPU === 'high' ? ['--force_high_performance_gpu'] : ['--force_low_power_gpu'];
async function one(dir) {
  const server = await preview({ root: ROOT, configFile: false, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir) }, preview: { port: 0, host: '127.0.0.1' } });
  const b = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', ...gpu] });
  try {
    const page = await (await b.newContext(mobile ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1920, height: 1080 } })).newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e.stack || e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    let bytes = 0, before = 0;
    const c = await page.context().newCDPSession(page);
    await c.send('Network.enable'); c.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
    if (opt.slow) await c.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: Number(opt.slow) * 125000, uploadThroughput: 1e6 });
    if (opt.throttle) await c.send('Emulation.setCPUThrottlingRate', { rate: Number(opt.throttle) });
    await page.addInitScript(() => { window.__long = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); });
    if (opt.progs) await page.addInitScript(() => {
      window.__waits = []; let cur = '', t9 = 0;
      const P = WebGL2RenderingContext.prototype, gp = P.getProgramParameter;
      P.getProgramParameter = function (p, k) { const t = performance.now(), r = gp.call(this, p, k), d = performance.now() - t; if (k === 0x8B86 && d > 4) window.__waits.push([Math.round(t), Math.round(d), cur || p.__src || '(outside a draw)']); return r; };
      const cp = P.linkProgram; P.linkProgram = function (p) { t9++; p.__src = '#' + t9; return cp.call(this, p); };
      let G; Object.defineProperty(window, '__game', { configurable: true, get: () => G, set(v) { G = v; const R = v.game.renderer, d = R.renderBufferDirect; R.renderBufferDirect = function (cam, sc, geo, m, o, g) { const b = cur; let p = o, n = []; while (p && n.length < 4) { n.push(p.name || p.type); p = p.parent; } cur = `${m.type} ${m.name || ''} on ${n.join('<')} inst${+!!o.isInstancedMesh} col${+!!o.instanceColor} ${cam.isOrthographicCamera ? 'ortho' : ''} v:${m.vertexShader ? m.vertexShader.length : ''}`; const r = d.call(R, cam, sc, geo, m, o, g); cur = b; return r; }; } });
    });
    if (opt.cpu) { await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 1000 }); await c.send('Profiler.start'); }
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=${q}&save=0&net=0&promo=0${opt.query ? '&' + opt.query : ''}`, { waitUntil: 'commit', timeout: 240000 });
    await page.waitForFunction(() => window.__game?.boot?.playableAt > 0, null, { timeout: 300000, polling: 50 });
    before = bytes;
    let prof = null; if (opt.cpu) prof = (await c.send('Profiler.stop')).profile;
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({ built: window.__game.boot.builtAt, play: window.__game.boot.playableAt, title: window.__game.boot.titleAt, long: window.__long, waits: window.__waits, progs: window.__game.game.renderer.info.programs.length, opening: window.__game.boot.openingIn }));
    const L = r.long.filter((x) => x[0] < r.play);
    return { dir, ...r, bytes: before, max: Math.max(0, ...L.map((x) => x[1])), over: L.filter((x) => x[1] > 500).length, tbt: L.reduce((a, x) => a + x[1] - 50, 0), L, prof, errors };
  } finally { await b.close(); await new Promise((r) => { server.httpServer.close(r); server.httpServer.closeAllConnections?.(); }); }
}
const all = Object.fromEntries(dirs.map((d) => [d, []]));
for (let i = 0; i < runs; i++) for (const d of i % 2 ? [...dirs].reverse() : dirs) {
  const x = await one(d); all[d].push(x);
  console.log(`${path.basename(d)} ${q}: title ${x.title} built ${x.built} playable ${x.play} ms, ${(x.bytes / 1e6).toFixed(2)} MB, longest ${x.max}, over 500: ${x.over}, blocked ${x.tbt}, progs ${x.progs}  long: ${x.L.filter((l) => l[1] > 120).map((l) => l.join('+')).join(' ')}`);
  if (x.errors.length) console.log('  errors', x.errors.slice(0, 4));
  if (x.waits) console.log(`  waited for ${x.waits.length} shaders, ${x.waits.reduce((a, w) => a + w[1], 0)} ms\n` + x.waits.map((w) => '   ' + w.join('  ')).join('\n'));
  if (x.prof) {
    const p = x.prof, by = new Map(p.nodes.map((n) => [n.id, n])), up = new Map();
    for (const n of p.nodes) for (const k of n.children ?? []) up.set(k, n.id);
    const nm = (n) => `${n.callFrame.functionName || 'anon'}:${n.callFrame.lineNumber + 1}`;
    let t = 0, cur = null; const out = [];
    // A stretch ends at an idle sample.
    p.samples.forEach((id, i) => { const d = p.timeDeltas[i] / 1000; t += d; const n = by.get(id); if (n.callFrame.functionName === '(idle)') { cur = null; return; } if (!cur) { cur = { at: t, ms: 0, incl: new Map(), self: new Map() }; out.push(cur); } cur.ms += d; const s = new Set(); for (let k = id; k !== undefined; k = up.get(k)) s.add(nm(by.get(k))); for (const f of s) cur.incl.set(f, (cur.incl.get(f) ?? 0) + d); cur.self.set(nm(n), (cur.self.get(nm(n)) ?? 0) + d); });
    const top = (m, k) => [...m].filter(([f]) => !/^\(root/.test(f)).sort((a, b) => b[1] - a[1]).slice(0, k).map(([f, v]) => `${f}=${v.toFixed(0)}`).join(' ');
    for (const s of out.filter((s) => s.ms > 150)) console.log(`\n@${s.at.toFixed(0)} ${s.ms.toFixed(0)} ms\n  incl ${top(s.incl, 60)}\n  self ${top(s.self, 25)}`);
  }
}
for (const d of dirs) console.log(`MEDIAN ${path.basename(d)}: playable ${med(all[d].map((x) => x.play))} built ${med(all[d].map((x) => x.built))} longest ${med(all[d].map((x) => x.max))} over500 ${med(all[d].map((x) => x.over))} blocked ${med(all[d].map((x) => x.tbt))} MB ${(med(all[d].map((x) => x.bytes)) / 1e6).toFixed(2)}`);
process.exit(0);
