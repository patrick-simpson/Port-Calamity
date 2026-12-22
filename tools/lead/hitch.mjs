// U9: what is going on in the long frames while driving the mainland (real rAF loop, q=high).
import { boot } from '../pw.mjs';
const t = await boot({ start: true, query: 'q=high&save=0&bridge=8&stage=4&net=0' });
const MODE = process.argv[2] ?? '';
await t.game((g, mode) => {
  const G = g.game;
  if (mode.includes('kerb')) { const w = G.systems.find((o) => o && o.constructor && o.constructor.name === 'ProgressWorks'); w.parked = w.parked.filter((s) => s.roll < 0.5); }
  if (mode.includes('cars')) { const tr = G.systems.find((o) => o && o.constructor && o.constructor.name === 'Ambient').traffic; tr.drivers.length = 24; }
  g.teleport(80, -1300, 3.14); g.step(30);
}, MODE);
await t.page.evaluate(() => {
  const G = window.__game.game, V = G.vehicles;
  window.__h = [];
  const snap = () => { let sets = 0, cap = 0; for (const b of V.batchList) for (const s of b.sets) { sets++; cap += s.cap; } return { kinds: V.batchList.length, sets, cap, n: V.list.length, progs: G.renderer.info.programs?.length ?? 0 }; };
  let last = performance.now(), prev = snap(), t0 = last;
  window.__game.freeze(false);
  const loop = () => {
    const now = performance.now(), dt = now - last; last = now;
    const s = snap();
    const d = (now - t0) / 1000 * 22 % 920, back = d > 460, f = (back ? 920 - d : d) / 460;
    G.player.teleport(80, -1100 - 460 * f, back ? 0 : Math.PI);
    if (dt > 90) window.__h.push({ at: +((now - t0) / 1000).toFixed(1), ms: Math.round(dt), before: prev, after: s });
    prev = s;
    if (now - t0 < 25000) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});
await t.page.waitForTimeout(27000);
console.log(MODE, JSON.stringify((await t.page.evaluate(() => window.__h)).filter((h) => h.at > 3).map((h) => [h.at, h.ms, h.after.n])));
await t.close();
