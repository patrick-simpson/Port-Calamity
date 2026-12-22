// U5: GPU time of whole frames (EXT_disjoint_timer_query_webgl2), interleaved boots, car-heavy street views.
//   node tools/lead/gpu.mjs --q high --rounds 3 "off:ssr=0" "on:"
import { boot } from '../pw.mjs';
const a = process.argv.slice(2);
let q = 'high', rounds = 3; const labels = [];
for (let i = 0; i < a.length; i++) { if (a[i] === '--q') q = a[++i]; else if (a[i] === '--rounds') rounds = +a[++i]; else if (a[i].includes(':')) labels.push(a[i]); }
const res = {};
for (let r = 0; r < rounds; r++) for (const l of labels) {
  const name = l.slice(0, l.indexOf(':')), query = l.slice(l.indexOf(':') + 1);
  const t = await boot({ query: [`q=${q}`, 'save=0', 'net=0', 'stage=4', 'road=dry', 'season=summer', query].filter(Boolean).join('&'), width: 1920, height: 1080 });
  try {
    const st = await t.game((G) => {
      const g = G.game; g.sky.ask(13, 'clear', true);
      const SG = g.plan.streets; let best = null;
      for (const e of SG.edges) {
        if (e.deck || e.closed || e.oneWay || e.divided || e.len < 120) continue;
        const c = SG.pointAt(e, e.len / 2), d = Math.hypot(c.x - g.player.x, c.z - g.player.z);
        if (d > 160 && d < 400 && (!best || d < best.d)) best = { e, d };
      }
      const e = best.e, c = SG.pointAt(e, e.len / 2), off = e.hw - 1.4, h = Math.atan2(c.dx, c.dz);
      for (const o of [...g.vehicles.list]) if (Math.hypot(o.x - c.x, o.z - c.z) < 60) g.vehicles.remove(o);
      const kinds = ['sedan', 'bolt', 'cmax', 'hatch', 'sedan', 'taxi', 'bolt', 'cmax', 'sedan', 'hatch', 'bolt', 'sedan'];
      kinds.forEach((k, i) => {
        const side = i % 2 ? 1 : -1, a = -6 + Math.floor(i / 2) * 7;
        try { const id = G.spawnVehicle(k, c.x + c.dx * a - c.dz * off * side, c.z + c.dz * a + c.dx * off * side, side > 0 ? h : h + Math.PI, [0x1d2e4a, 0x101214, 0x474a48, 0xb3261e, 0xe8e8e4, 0x6d7378][i % 6]);
          const v = g.vehicles.list.find((o) => o.id === id); if (v) v.driver = null; } catch (err) { /* kind may not exist */ }
      });
      G.teleport(c.x - c.dz * (e.hw + 3), c.z + c.dx * (e.hw + 3), h);
      return { x: c.x, z: c.z, dx: c.dx, dz: c.dz, nx: -c.dz, nz: c.dx, hw: e.hw };
    });
    await t.step(60); await t.page.waitForTimeout(20000); await t.step(240);
    const views = [
      [st.x - st.dx * 14, 1.8, st.z - st.dz * 14, st.x + st.dx * 30, 0.6, st.z + st.dz * 30],
      [st.x - st.dx * 4 - st.nx * 4, 1.6, st.z - st.dz * 4 - st.nz * 4, st.x + st.dx * 6 + st.nx * 3, 0.5, st.z + st.dz * 6 + st.nz * 3],
    ];
    const ms = [];
    for (const v of views) {
      await t.game((G, v) => { G.view(v[0], v[1], v[2], v[3], v[4], v[5]); G.step(2); }, v);
      await t.step(30); await t.page.waitForTimeout(300);
      ms.push(await t.page.evaluate(async () => {
        const G = window.__game, gl = G.game.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
        if (!ext) return null;
        const out = [];
        for (let k = 0; k < 40; k++) {
          const qq = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, qq); G.step(1); gl.endQuery(ext.TIME_ELAPSED_EXT);
          await new Promise((res) => { const p = () => (gl.getQueryParameter(qq, gl.QUERY_RESULT_AVAILABLE) ? res() : setTimeout(p, 2)); p(); });
          if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) out.push(gl.getQueryParameter(qq, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(qq);
        }
        // V4: the mean, not the median: a picture drawn every few frames must count in full.
        return out.reduce((x, y) => x + y, 0) / out.length;
      }));
    }
    const info = await t.info();
    (res[name] ??= []).push(ms);
    console.log(`r${r} ${name.padEnd(6)} ${ms.map((x) => x == null ? '-' : x.toFixed(2)).join(' ')} calls ${info.calls} errors ${JSON.stringify(t.errors).slice(0, 200)}`);
    if (process.argv.includes('--shot')) await t.shot(`shots/gpu_${name}.png`);
  } finally { await t.close(); }
}
for (const k in res) {
  const tot = res[k].map((v) => v.reduce((x, y) => x + y, 0) / v.length);
  console.log(`${k.padEnd(6)} mean ${(tot.reduce((x, y) => x + y, 0) / tot.length).toFixed(2)} ms [${Math.min(...tot).toFixed(2)}-${Math.max(...tot).toFixed(2)}] per view ${[0, 1].map((i) => (res[k].reduce((s, v) => s + v[i], 0) / res[k].length).toFixed(2)).join(' ')}`);
}
