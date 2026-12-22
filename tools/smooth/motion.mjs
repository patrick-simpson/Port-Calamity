// State changes, watched: the jump detector and its dissolve, the menu's fades under fast repeated taps, the gate that keeps
// first appearances back, and the same drive at 60, 90, 120 and 144 frames a second. Pictures with --shots <folder>.
//   node tools/smooth/motion.mjs [--shots dir] [--mobile]
import { boot } from '../pw.mjs';
import path from 'node:path';
import fs from 'node:fs';
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
let bad = 0;
const check = (ok, what, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what, more); };
const t = await boot({ start: false, mobile: !!opt.mobile, timeout: 240000, query: `q=${opt.mobile ? 'low' : 'high'}&save=0&net=0&bridge=8&stage=4&promo=0&fs=0` });
const pg = t.page, sleep = (ms) => pg.waitForTimeout(ms);
await pg.waitForFunction(() => window.__game.boot.playableAt > 0, null, { timeout: 240000 });
const strip = async (name, act, n = 8, gap = 40) => {
  if (!opt.shots) { await act(); return; }
  const d = path.resolve(String(opt.shots)); fs.mkdirSync(d, { recursive: true });
  const c = await pg.context().newCDPSession(pg), got = [];
  c.on('Page.screencastFrame', (f) => { got.push([f.metadata.timestamp, f.data]); void c.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  await c.send('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 1 }); await sleep(250);
  await act(); await sleep(n * gap + 900); await c.send('Page.stopScreencast');
  got.forEach(([, b], i) => fs.writeFileSync(path.join(d, `${name}-${String(i).padStart(3, '0')}.jpg`), Buffer.from(b, 'base64')));
  console.log(`     ${name}: ${got.length} frames`);
};
await sleep(1500);
await strip('start', () => pg.evaluate(() => { window.__game.start(); }), 16);
check(await pg.evaluate(() => (window.__game.game.cut?.count ?? 0) === 1 && getComputedStyle(document.getElementById('dissolve')).pointerEvents === 'none'), 'the title melts into the game, and the sheet takes no taps');
check(await pg.waitForFunction(() => document.getElementById('dissolve').style.display === 'none', null, { timeout: 9000 }).then(() => true, () => false), 'the sheet is gone after');

// The menu, tapped fast: whatever the last tap asked for is what is on screen.
await strip('menu-open', () => pg.evaluate(() => window.__game.game.setPaused(true)));
await strip('menu-close', () => pg.evaluate(() => window.__game.game.setPaused(false)));
for (const n of [7, 8]) {
  await pg.evaluate(async (n) => { const G = window.__game.game; for (let i = 0; i < n; i++) { G.setPaused(i % 2 === 0); await new Promise((r) => setTimeout(r, 35)); } }, n);
  await sleep(400);
  const s = await pg.evaluate(() => { const m = document.getElementById('menu'), c = getComputedStyle(m), k = getComputedStyle(m.querySelector('.mn-card')); return { state: window.__game.game.state, d: c.display, o: c.opacity, k: k.opacity, cls: m.className }; });
  check(n % 2 ? s.state === 'paused' && s.d === 'flex' && s.o === '1' && s.k === '1' : s.state === 'play' && s.d === 'none', `${n} fast taps leave it ${n % 2 ? 'open' : 'closed'}`, JSON.stringify(s));
  if (n % 2) await pg.evaluate(() => window.__game.game.setPaused(false));
}
await sleep(400);

// Closed from the Wardrobe, whose card is docked at the side: it fades there, and does not jump to the middle first.
const card = () => pg.evaluate(() => { const r = document.querySelector('#menu .mn-card').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; });
await pg.evaluate(() => { window.__game.game.setPaused(true); [...document.querySelectorAll('#menu .mn-tab')].find((b) => b.textContent.includes('Wardrobe')).click(); });
await sleep(600);
const docked = await card(), fading = await pg.evaluate(async () => { window.__game.game.setPaused(false); await new Promise((r) => setTimeout(r, 60)); const m = document.getElementById('menu'), r = m.querySelector('.mn-card').getBoundingClientRect(); return { cls: m.className, at: [Math.round(r.left), Math.round(r.width)] }; });
check(fading.cls.includes('bye') && String(fading.at) === String(docked), 'closing from the Wardrobe fades where the card stands', JSON.stringify({ docked, fading }));
await sleep(400);
check(await pg.evaluate(() => { const m = document.getElementById('menu'); return getComputedStyle(m).display === 'none' && !m.classList.contains('wd'); }), 'and leaves nothing behind');
await pg.evaluate(() => { window.__game.game.setPaused(true); document.querySelector('#menu .mn-tab').click(); window.__game.game.setPaused(false); });
await sleep(400);

// A jump: once, and not for driving fast or looking behind.
const count = () => pg.evaluate(() => window.__game.game.cut?.count ?? 0);
let c0 = await count();
await strip('jump', () => pg.evaluate(() => window.__game.teleport(140, -110, 1.57)));
await sleep(500);
check(await count() === c0 + (opt.mobile ? 0 : 1), opt.mobile ? 'a jump across town is a plain cut without post effects' : 'a jump across town is one dissolve', `${await count() - c0}`);
c0 = await count();
await pg.evaluate(() => { const H = window.__game; H.teleport(-25.5, 200, Math.PI); H.drive('coupe'); });
await sleep(600); c0 = await count();
await pg.evaluate(async () => { const G = window.__game.game, v = G.player.vehicle, u = G.vehicles.update; G.vehicles.update = function (dt) { v.vz = -48; v.vx = 0; v.ctl.accel = 1; return u.call(this, dt); }; await new Promise((r) => setTimeout(r, 2500)); G.vehicles.update = u; });
check(await count() === c0, 'driving at 107 mph is none', `${await count() - c0}`);
await pg.evaluate(async () => { const G = window.__game.game; G.player.exit(); await new Promise((r) => setTimeout(r, 1500)); });
check(await count() === c0, 'getting out is none (the camera swings by itself)', `${await count() - c0}`);

// The gate: a material nobody has met, put in front of the lens in mid-play.
const gate = await pg.evaluate(async () => {
  const G = window.__game.game, gl = G.renderer.getContext(), B = G.player.person && G.scene; let mesh = null;
  B.traverse((o) => { if (!mesh && o.isMesh && !o.isInstancedMesh && o.visible && o.material.isMeshStandardMaterial && !Array.isArray(o.material) && o.geometry.attributes.normal && o.geometry.attributes.uv) mesh = o; });
  const m = mesh.material.clone(); m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= 0.987654;'); }; m.customProgramCacheKey = () => 'smooth-test';
  const o = new mesh.constructor(mesh.geometry, m); o.frustumCulled = false; const f = G.cam.focus; o.position.set(f.x, f.y + 1, f.z); o.scale.setScalar(0.01);
  let inFrame = 0, inWarm = 0, warm = false; const c = G.warmup.compile; G.warmup.compile = function (x) { warm = true; try { return c.call(this, x); } finally { warm = false; } };
  const lp = gl.linkProgram; gl.linkProgram = function (p) { if (warm) inWarm++; else inFrame++; return lp.call(gl, p); };
  const k0 = G.warmup.kept ?? 0, f0 = G.frame, t0 = performance.now(); G.scene.add(o);
  while (!(o.pcMat === m) && performance.now() - t0 < 9000) await new Promise((r) => requestAnimationFrame(r));
  const out = { inFrame, inWarm, kept: G.warmup.kept - k0, frames: G.frame - f0, ms: Math.round(performance.now() - t0), late: G.warmup.late };
  o.removeFromParent(); gl.linkProgram = lp; G.warmup.compile = c; return out;
});
check(opt.mobile || (gate.inFrame === 0 && gate.inWarm > 0 && gate.kept >= 1 && gate.late === 0), 'a new material is made off to the side, not in the frame', JSON.stringify(gate));

// The same drive at four rates, stepped by hand: where the car and the lens end, and how even the lens is.
const hz = await pg.evaluate(() => {
  const H = window.__game, G = H.game; H.freeze(true); const out = [];
  for (const n of [30, 60, 90, 120, 144]) {
    if (G.player.vehicle) G.player.exit();
    H.step(60);
    G.systems.find((x) => x.traffic).update = () => {}; // no traffic in the way
    for (const v of [...G.vehicles.list]) G.vehicles.remove(v);
    H.teleport(-25.5, 255, Math.PI);
    const id = H.spawnVehicle('coupe', -25.5, 250, Math.PI), v = G.vehicles.list.find((c) => c.id === id); H.drive(id);
    const u = G.vehicles.update, step = []; let s = 0;
    G.vehicles.update = function (dt) { v.ctl.accel = 1; v.ctl.steer = 0; s += dt; return u.call(this, dt); };
    let last = null, worst = 0;
    for (let i = 0; i < n * 4; i++) { G.tick(1 / n); const gap = Math.hypot(G.camera.position.x - v.x, G.camera.position.z - v.z); if (i > n) { if (last !== null) step.push(gap - last); last = gap; } }
    for (let i = 1; i < step.length; i++) worst = Math.max(worst, Math.abs(step[i] - step[i - 1]));
    G.vehicles.update = u; out.push({ hz: n, went: +(250 - v.z).toFixed(2), lens: +last.toFixed(3), judderMm: +(worst * 1000).toFixed(2) });
  }
  H.freeze(false); return out.slice(1); // (the first is only for settling in)
});
console.log('     ', JSON.stringify(hz));
const w = hz.map((x) => x.went), l = hz.map((x) => x.lens);
check(Math.max(...w) - Math.min(...w) < 1.2 && Math.max(...l) - Math.min(...l) < 0.15 && hz.every((x) => x.judderMm < 25), 'the same drive at 60, 90, 120 and 144 a second ends in the same place, and the lens rides evenly');
const e = t.errors.filter((x) => !/woff|403/.test(x)); check(e.length === 0, 'no console errors', e.slice(0, 3).join(' | '));
await t.close(); process.exit(bad ? 1 : 0);
