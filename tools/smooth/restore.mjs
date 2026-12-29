// The browser takes the graphics card away and gives it back, as it does when a driver restarts: everything drawn before
// must be drawn again, shadows with it, twice over. On each quality, in real play.
//   node tools/smooth/restore.mjs [high,medium,low]
import { boot } from '../pw.mjs';
let bad = 0;
for (const q of (process.argv[2] ?? 'high,medium,low').split(',')) {
  const t = await boot({ start: false, width: 640, height: 360, timeout: 240000, query: `q=${q}&save=0&net=0&promo=0&bridge=8&stage=4` });
  await t.page.waitForFunction(() => window.__game.boot.playableAt > 0, null, { timeout: 240000 });
  const r = await t.page.evaluate(async () => {
    const H = window.__game, G = H.game, R = G.renderer, gl = R.getContext(), wait = (ms) => new Promise((f) => setTimeout(f, ms));
    H.start(); H.setTime(15); H.teleport(-22, 284, Math.PI);
    let shadow = false, shadows = 0, draws = 0;
    const draw = R.renderBufferDirect;
    R.renderBufferDirect = function (...a) { shadow = !!a[3].isMeshDepthMaterial; draw.apply(R, a); shadow = false; };
    for (const k of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']) { const f = gl[k]; gl[k] = function (...a) { draws++; if (shadow) shadows++; return f.apply(gl, a); }; }
    const count = async () => { const f = G.frame; shadows = draws = 0; await wait(3000); const n = Math.max(1, G.frame - f); return { frames: n, shadows: +(shadows / n).toFixed(1), draws: +(draws / n).toFixed(1) }; };
    await wait(6000);
    const out = [await count()], e = gl.getExtension('WEBGL_lose_context');
    for (let i = 0; i < 2; i++) { e.loseContext(); await wait(1000); e.restoreContext(); await wait(8000); out.push(await count()); }
    return out;
  });
  const [was, ...now] = r;
  // (Cars and people come and go, so not to the last one.)
  const ok = now.every((x) => x.frames > 5 && x.shadows >= was.shadows * 0.7 && x.draws >= was.draws * 0.7);
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${q}: draws a frame ${r.map((x) => x.draws).join(' -> ')}, shadows ${r.map((x) => x.shadows).join(' -> ')}`);
  await t.close();
}
process.exit(bad ? 1 : 0);
