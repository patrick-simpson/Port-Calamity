// Two builds make the same town: every mesh in the scene (its numbers, its instances), the walls, the lots, the parking
// places and the streets, hashed as the world stands when it has just been built.
//   node tools/smooth/same.mjs dist-before dist-after [--q high,medium,low] [--query x=1]
// Exits 1 if anything differs. Hand-made dice, so what is scattered at random falls the same way in both.
import { chromium } from 'playwright';
import { preview } from 'vite';
import path from 'node:path';
import { ROOT } from '../pw.mjs';
const args = process.argv.slice(2), opt = {}, dirs = [];
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i]; else dirs.push(args[i]);
let bad = 0;
for (const q of String(opt.q ?? 'high').split(',')) {
  const res = [];
  for (const dir of dirs) {
    const server = await preview({ root: ROOT, configFile: false, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir) }, preview: { port: 0, host: '127.0.0.1' } });
    const b = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--force_low_power_gpu'] });
    const page = await (await b.newContext({ viewport: { width: 640, height: 360 } })).newPage();
    await page.addInitScript(() => {
      let s = 7; Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      // Held at the moment `ready` is set, before the first real frame.
      let G; Object.defineProperty(window, '__game', { configurable: true, get: () => G, set(v) { G = v; let r = false; Object.defineProperty(v, 'ready', { get: () => r, set(x) { r = x; v.freeze(true); if (x) window.__same = window.__hash(v); } }); } });
      window.__hash = (H) => {
        const out = {}, fnv = (a, h = 2166136261) => { if (!a) return 0; const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619); return h >>> 0; };
        const str = (x) => fnv(new TextEncoder().encode(JSON.stringify(x))), g = H.game, seen = new Map();
        const put = (k, v) => { const n = seen.get(k) ?? 0; seen.set(k, n + 1); out[`${k}#${n}`] = v; };
        g.scene.updateMatrixWorld(true);
        g.scene.traverse((o) => {
          if (!o.geometry) return;
          const ge = o.geometry, at = Object.keys(ge.attributes).sort().map((k) => k + fnv(ge.attributes[k].array ?? ge.attributes[k].data?.array)).join();
          let p = o, name = []; while (p && name.length < 4) { name.push(p.name || p.type); p = p.parent; }
          put('mesh ' + name.join('<'), [at, ge.index ? fnv(ge.index.array) : 0, o.instanceMatrix ? fnv(o.instanceMatrix.array) : 0, o.count ?? 0, o.visible, str(o.matrixWorld.elements), ge.drawRange.start + ':' + ge.drawRange.count].join('|'));
        });
        put('parking', str(g.plan.parking)); put('spots', str(g.parkSpots.map((s) => [s.x, s.z, s.h, s.kind, s.color, s.roll])));
        const S = g.plan.streets; if (S) { put('lots', str(S.lots)); put('street parking', str(S.parking)); put('edges', str(S.edges)); }
        for (const [k, v] of Object.entries(g.col)) { try { put('col ' + k, str(v instanceof Map ? [...v.entries()].map(([a, b]) => [a, b instanceof Set ? [...b].length : b]) : v)); } catch { /* holds the game */ } }
        return out;
      };
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=${q}&save=0&net=0&promo=0${opt.query ? '&' + opt.query : ''}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__same || window.__game?.error, null, { timeout: 240000 });
    res.push(await page.evaluate(() => window.__same ?? { error: window.__game.error }));
    await b.close(); server.httpServer.close(); server.httpServer.closeAllConnections?.();
  }
  const [a, b] = res, keys = new Set([...Object.keys(a), ...Object.keys(b)]); let n = 0;
  for (const k of keys) if (a[k] !== b[k]) { n++; if (n < 9) console.log('DIFFERENT', k, '\n  ', a[k], '\n  ', b[k]); }
  console.log(`${q}: ${keys.size} things compared, ${n} different`); bad += n;
}
process.exit(bad ? 1 : 0);
