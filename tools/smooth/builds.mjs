// Two builds make the same things: every named geometry's numbers hashed (Pardon's stock, every car kind's draw sets),
// after everything has loaded in play. node tools/smooth/builds.mjs dist-before dist-after
import { chromium } from 'playwright';
import { preview } from 'vite';
import path from 'node:path';
import { ROOT } from '../pw.mjs';
const res = [];
for (const dir of process.argv.slice(2)) {
  const server = await preview({ root: ROOT, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir) }, preview: { port: 0, host: '127.0.0.1' } });
  const b = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio'] });
  const page = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=high&save=0&net=0&bridge=8&stage=4&promo=0&season=summer`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game?.boot?.playableAt > 0, null, { timeout: 180000 });
  await page.evaluate(() => window.__game.start());
  await page.waitForTimeout(45000);
  res.push(await page.evaluate(() => {
    const out = {}, hash = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let h = 2166136261; for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619); return (h >>> 0).toString(16); };
    const geo = (g) => Object.keys(g.attributes).sort().filter((k) => g.attributes[k].array && !g.attributes[k].isInstancedBufferAttribute).map((k) => k + hash(g.attributes[k].array)).join() + (g.index ? 'i' + hash(g.index.array) : '');
    const G = window.__game.game; let cars = [];
    const seen = new Set();
    G.scene.traverse((o) => {
      if (!o.geometry) return;
      if (o.name.startsWith('pk-')) out[o.name] = geo(o.geometry) + (o.instanceMatrix && !o.name.includes('pk_cart') ? hash(o.instanceMatrix.array) : '') + (o.geometry.attributes.aCell ? hash(o.geometry.attributes.aCell.array) : '');
      if (o.isInstancedMesh && o.geometry.attributes.aPbr && !seen.has(o.geometry)) { seen.add(o.geometry); cars.push(geo(o.geometry)); }
    });
    cars = [...new Set(cars)].sort(); cars.forEach((c, i) => { out['car' + i] = c; });
    return out;
  }));
  if (errors.length) console.log(dir, errors);
  await b.close(); server.httpServer.close(); server.httpServer.closeAllConnections?.();
}
const [a, b] = res, keys = new Set([...Object.keys(a), ...Object.keys(b)]);
let bad = 0; for (const k of keys) if (a[k] !== b[k]) { bad++; if (bad < 8) console.log('DIFFERENT', k, a[k]?.slice(0, 90), b[k]?.slice(0, 90)); }
console.log(`${keys.size} geometries (${Object.keys(a).filter((k) => k.startsWith('car')).length} of cars), ${bad} different`);
process.exit(bad ? 1 : 0);
