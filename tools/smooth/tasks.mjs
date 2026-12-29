// The long tasks outside the frame in the first seconds of play, by function: node tools/smooth/tasks.mjs <dir> [q] [secs] [tour]
// tour: carried through both towns meanwhile, so that everything built when it is first come near is built (secs: 90).
// (a build made with --minify false keeps the names). Prints, for every main-thread stretch over 40 ms, its call tree's heaviest path.
import { chromium } from 'playwright';
import { preview } from 'vite';
import path from 'node:path';
import { ROOT } from '../pw.mjs';
const [dir = 'dist', q = 'high', secs = '8', tour = ''] = process.argv.slice(2);
const server = await preview({ root: ROOT, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir) }, preview: { port: 0, host: '127.0.0.1' } });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--force_high_performance_gpu'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=${q}&save=0&net=0&bridge=8&stage=4&promo=0&season=summer`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__game?.boot?.playableAt > 0, null, { timeout: 180000 });
  const c = await page.context().newCDPSession(page);
  await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 1000 }); await c.send('Profiler.start');
  await page.evaluate(() => window.__game.start());
  if (tour) await page.evaluate((secs) => {
    const H = window.__game, G = H.game, at = performance.now(), P = [[-330, 294], [-40, 294], [-25.5, 280], [-25.5, -400], [-25.5, -1100], [74, -1100], [74, -1540], [-620, -1200], [-420, -2440], [455, -2190], [140, -110], [27, -20], [-200, -320]];
    const L = P.slice(1).map((p, i) => Math.hypot(p[0] - P[i][0], p[1] - P[i][1])), all = L.reduce((a, b) => a + b, 0);
    const go = () => { let s = Math.min(1, (performance.now() - at) / (secs * 950)) * all, i = 0; while (i < L.length - 1 && s > L[i]) s -= L[i++]; const f = Math.min(1, s / L[i]); G.player.teleport(P[i][0] + (P[i + 1][0] - P[i][0]) * f, P[i][1] + (P[i + 1][1] - P[i][1]) * f, Math.PI); requestAnimationFrame(go); }; go();
  }, Number(secs));
  await page.waitForTimeout(Number(secs) * 1000);
  const { profile: p } = await c.send('Profiler.stop');
  const by = new Map(p.nodes.map((n) => [n.id, n])), up = new Map();
  for (const n of p.nodes) for (const k of n.children ?? []) up.set(k, n.id);
  const chain = (id) => { const o = []; for (let i = id; i !== undefined; i = up.get(i)) o.unshift(by.get(i).callFrame.functionName || '(anon)' + by.get(i).callFrame.lineNumber); return o; };
  // A stretch: samples in a row that share the same outermost function and are not idle.
  let t = p.startTime, cur = null; const out = [];
  p.samples.forEach((id, i) => {
    t += p.timeDeltas[i];
    const ch = chain(id).filter((x) => x !== '(root)'), top = ch[0];
    if (top === '(idle)' || top === '(program)') { if (cur && top === '(idle)') cur = null; return; }
    if (top === '(garbage collector)') { if (cur) cur.ms += p.timeDeltas[i] / 1000; return; }
    if (!cur || cur.top !== top) { cur = { top, at: (t - p.startTime) / 1000, ms: 0, f: new Map() }; out.push(cur); }
    cur.ms += p.timeDeltas[i] / 1000;
    for (const x of new Set(ch)) cur.f.set(x, (cur.f.get(x) ?? 0) + p.timeDeltas[i] / 1000);
  });
  for (const s of out.filter((s) => s.ms > 40 && !/^loop$|^t$/.test(s.top))) console.log(`${s.at.toFixed(0)} ms: ${s.ms.toFixed(0)} ms  ${[...s.f].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v.toFixed(0)}`).join(' ')}`);
} finally { await browser.close(); await new Promise((r) => { server.httpServer.close(r); server.httpServer.closeAllConnections?.(); }); }
