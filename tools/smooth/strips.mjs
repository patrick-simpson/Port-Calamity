// Before and after, in pictures: node tools/smooth/strips.mjs --dir dist-before,dist-after --out <folder>
// From built copies, the frames the browser really showed while the game starts, the menu opens and closes, and the view
// jumps across town, as one contact sheet each; and the same still views from both, to see that nothing else changed.
import { chromium } from 'playwright';
import { preview } from 'vite';
import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs';
import { ROOT } from '../pw.mjs';
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i += 2) opt[args[i].slice(2)] = args[i + 1];
const out = path.resolve(opt.out ?? 'shots'); fs.mkdirSync(out, { recursive: true });
for (const dir of String(opt.dir ?? 'dist').split(',')) {
  const tag = dir.replace('dist-', ''), server = await preview({ root: ROOT, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir) }, preview: { port: 0, host: '127.0.0.1' } });
  const b = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--force_high_performance_gpu'] });
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(), sleep = (ms) => page.waitForTimeout(ms);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?q=high&save=0&net=0&bridge=8&stage=4&promo=0&fs=0&season=summer`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__game?.boot?.playableAt > 0, null, { timeout: 180000 });
  await sleep(4000);
  const c = await page.context().newCDPSession(page);
  const strip = async (name, act, ms) => {
    const got = []; let t0 = 0;
    const on = (f) => { got.push([f.metadata.timestamp * 1000, f.data]); void c.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); };
    c.on('Page.screencastFrame', on);
    await c.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 }); await sleep(300);
    t0 = await page.evaluate((s) => { const at = Date.now(); (0, eval)(s); return at; }, act);
    await sleep(ms + 400); await c.send('Page.stopScreencast'); c.off('Page.screencastFrame', on);
    // The last frame before, then twelve through the change.
    const before = got.filter((g) => g[0] < t0).pop(), rest = got.filter((g) => g[0] >= t0 && g[0] < t0 + ms), pick = [];
    for (let i = 0; i < 11 && rest.length; i++) { const at = t0 + ms * (i + 0.5) / 11; pick.push(rest.reduce((a, g) => Math.abs(g[0] - at) < Math.abs(a[0] - at) ? g : a)); }
    const cells = [...(before ? [before] : []), ...pick], W = 480, H = 270;
    const imgs = await Promise.all(cells.map(async ([t, d], i) => ({ left: (i % 4) * W, top: Math.floor(i / 4) * H, input: await sharp(Buffer.from(d, 'base64')).resize(W, H).composite([{ input: Buffer.from(`<svg width="110" height="24"><rect width="110" height="24" fill="#000a"/><text x="6" y="17" font-size="15" fill="#fff" font-family="Arial">${Math.round(t - t0)} ms</text></svg>`), left: 0, top: 0 }]).png().toBuffer() })));
    await sharp({ create: { width: W * 4, height: H * 3, channels: 3, background: '#000' } }).composite(imgs).jpeg({ quality: 90 }).toFile(path.join(out, `${name}-${tag}.jpg`));
    console.log(`${name}-${tag}: ${rest.length} frames in ${ms} ms`);
  };
  await strip('start', 'window.__game.start()', 900);
  await sleep(6000);
  await strip('menu-open', 'window.__game.game.setPaused(true)', 330); await sleep(500);
  await strip('menu-close', 'window.__game.game.setPaused(false)', 330); await sleep(1500);
  await strip('jump', 'window.__game.teleport(140, -110, 1.57)', 440);
  await sleep(12000);
  for (const [name, x, z, h] of [['downtown', -25.5, 120, Math.PI], ['strand', -200, 291.8, Math.PI / 2]]) {
    await page.evaluate(([x, z, h]) => { const H = window.__game; H.setTime(16.5); H.teleport(x, z, h); }, [x, z, h]); await sleep(6000);
    await page.evaluate(() => { const H = window.__game; H.freeze(true); H.step(2); }); await sleep(300);
    await page.screenshot({ path: path.join(out, `${name}-${tag}.png`) });
    await page.evaluate(() => window.__game.freeze(false));
  }
  await b.close(); await new Promise((r) => { server.httpServer.close(r); server.httpServer.closeAllConnections?.(); });
}
