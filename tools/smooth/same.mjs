// The renderer savings of core/smooth.ts must not change the picture: the same instant drawn with them, and again with every
// matrix worked out afresh, three's own draw order and the one shared shadow material, compared pixel by pixel.
//   node tools/smooth/same.mjs [--q high]
import { boot } from '../pw.mjs';
const q = process.argv[2] === '--q' ? process.argv[3] : 'high';
const t = await boot({ start: true, timeout: 240000, width: 960, height: 540, query: `q=${q}&save=0&net=0&bridge=8&stage=4&promo=0&aa=fxaa&ssr=0&rev=0` });
await t.page.waitForTimeout(9000);
let bad = 0;
const at = [['start', null, 13], ['downtown', [-30, 0, Math.PI], 13], ['park', [140, -110, 1.57], 17], ['night', [-30, 0, 3.14], 22], ['mainst', [80, -1300, Math.PI], 13], ['bridge', [-30, -800, Math.PI], 9], ['drive', [-30, 60, Math.PI], 15], ['back', [140, 300, 0], 13]];
for (const [name, p, hour] of at) {
  const r = await t.page.evaluate(async ([p, hour, drive]) => {
    const H = window.__game, G = H.game, R = G.renderer, gl = R.getContext();
    H.setTime(hour); if (p) H.teleport(p[0], p[1], p[2]);
    if (drive) { H.drive('coupe'); }
    for (let i = 0; i < 40; i++) { if (drive && G.player.vehicle) G.player.vehicle.ctl.accel = 1; H.step(3); if (i % 5 === 0) await new Promise((r) => setTimeout(r, 60)); }
    const grab = () => { const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
    const cmp = (a, b) => { let n = 0, max = 0; for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); if (d > 3) n++; if (d > max) max = d; } return { n, max }; };
    G.render(); const a0 = grab(); G.render(); const a = grab(); // twice: what two draws of one instant differ by anyway
    const calls = R.info.render.calls;
    // The slow way.
    const keep = new Map(); let stale = 0; const names = [];
    G.scene.traverse((o) => { { const e = o.matrixWorld.elements.slice(); if (o.matrixAutoUpdate) o.updateMatrix(); keep.set(o, e); } if (o.customDepthMaterial && o.isInstancedMesh && !o.customDepthMaterial.onBeforeCompile.toString().includes('=>')) { o.__cd = o.customDepthMaterial; o.customDepthMaterial = undefined; } });
    G.scene.updateMatrixWorld(true);
    for (const [o, e] of keep) for (let i = 0; i < 16; i++) if (Math.abs(e[i] - o.matrixWorld.elements[i]) > 1e-9) { stale++; if (names.length < 4) { const s = []; for (let q = o; q && s.length < 5; q = q.parent) s.push(q.name || q.type); names.push(s.join('<') + ' ' + [12, 13, 14].map((j) => e[j].toFixed(2) + '>' + o.matrixWorld.elements[j].toFixed(2)).join(' ')); } break; }
    R.setOpaqueSort(null); G.render(); const b = grab();
    G.scene.traverse((o) => { if (o.__cd) { o.customDepthMaterial = o.__cd; delete o.__cd; } });
    return { twice: cmp(a0, a), slow: cmp(a, b), stale, names, objects: keep.size, calls, callsSlow: R.info.render.calls };
  }, [p, hour, name === 'drive']);
  const ok = r.stale === 0 && r.slow.n <= r.twice.n + 60;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name.padEnd(9), JSON.stringify(r));
}
console.log('errors', t.errors.filter((e) => !/woff|403/.test(e)).slice(0, 5));
await t.close(); process.exit(bad ? 1 : 0);
