// Two BUILT versions open side by side and timed in turns, a few frames each, so whatever else the machine does falls on both alike.
//   node tools/cars/pair.mjs <folder of the older build> <folder of the newer build> [--q high,medium,low] [--rounds 60]
// A still: rounds of 8 renders with a one-pixel read-back. Moving: rounds of 12 ticks and renders along the same street.
// Printed: the median of each, and the median and middle half of newer / older taken round by round.
import { boot } from '../pw.mjs';
const [A, B] = process.argv.slice(2), arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const R = +arg('rounds', 60), SC = [['downtown', [-30, 0, 3.14], [-30, 60, -30, -200]], ['heights', [0, -320, 1.57], [-240, -320, 300, -320]]];
const q50 = (v, f = 0.5) => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) * f)];
let bad = 0;
for (const q of arg('q', 'high,medium,low').split(',')) {
  const t = [];
  try {
    for (const root of [A, B]) {
      const p = await boot({ dist: true, root, query: `q=${q}&save=0&season=summer&xmas=0`, width: 1920, height: 1080, start: false, timeout: 180000 }); t.push(p);
      await p.page.evaluate(() => { window.__game.start(); window.__game.freeze(true); window.__game.step(2); });
      for (let i = 0; i < 6; i++) { await p.page.waitForTimeout(1500); await p.step(4); }
    }
    for (const [name, at, line] of SC) {
      for (const p of t) { await p.game((g) => g.setWeather('clear')); await p.game((g) => g.setTime(13)); await p.game((g, a) => g.teleport(a[0], a[1], a[2]), at); await p.game((g) => g.setHeat(0)); await p.step(90); await p.page.waitForTimeout(1500); await p.step(10); }
      const still = (p) => p.page.evaluate(() => { const g = window.__game.game, gl = g.renderer.getContext(), px = new Uint8Array(4), f = (k) => { const s = performance.now(); for (let i = 0; i < k; i++) g.render(); g.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - s) / k; }; f(3); return f(8); });
      const move = (p, r) => p.page.evaluate(([l, r, R]) => { const g = window.__game.game, gl = g.renderer.getContext(), px = new Uint8Array(4), n = 12; let s = 0; for (let i = -2; i < n; i++) { if (i === 0) s = performance.now(); const f = Math.max(0, (r * n + i) / (R * n)); g.player.teleport(l[0] + (l[2] - l[0]) * f, l[1] + (l[3] - l[1]) * f, Math.atan2(l[2] - l[0], l[3] - l[1])); if (r === 0 && i === -2) g.cam.snap(); g.tick(1 / 60); g.render(); g.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - s) / n; }, [line, r, R]);
      for (const [what, fn] of [['still', still], ['moving', move]]) {
        const a = [], b = [];
        for (let r = 0; r < R; r++) { if (r % 2) { b.push(await fn(t[1], r)); a.push(await fn(t[0], r)); } else { a.push(await fn(t[0], r)); b.push(await fn(t[1], r)); } }
        const k = a.map((x, i) => b[i] / x);
        console.log(`${q} ${name} ${what}: older ${q50(a).toFixed(2)} ms, newer ${q50(b).toFixed(2)} ms; newer/older ${q50(k).toFixed(3)} (${q50(k, 0.25).toFixed(2)} to ${q50(k, 0.75).toFixed(2)}); best tenth ${q50(a, 0.1).toFixed(2)} / ${q50(b, 0.1).toFixed(2)}`);
      }
    }
    for (const [i, p] of t.entries()) if (p.errors.length) { bad++; console.log(`${q} ${i ? 'newer' : 'older'}: ${p.errors.slice(0, 3).join(' | ')}`); }
  } finally { for (const p of t) await p.close(); }
}
process.exit(bad ? 1 : 0);
