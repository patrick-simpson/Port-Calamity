// What is met for the first time in the middle of play: every shader program made inside a frame (not by the warm-up in
// core/warmup.ts), and every texture and big buffer sent inside one, with the object that asked for it. Counts and names,
// not times, so a busy machine does not spoil it.
//
//   node tools/smooth/firsts.mjs [--q high] [--mobile] [--query "x=1"] [--all]
//
// The player is carried along the line of tools/smooth/drive.mjs at 30 m/s, then a crash, a night, rain, and a police chase.
import { boot } from '../pw.mjs';
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const t = await boot({ start: false, mobile: !!opt.mobile, width: opt.mobile ? 844 : 1280, height: opt.mobile ? 390 : 720, timeout: 240000, query: `q=${opt.q ?? 'high'}&save=0&net=0&bridge=8&stage=4&promo=0&season=summer${opt.query ? '&' + opt.query : ''}` });
await t.page.waitForFunction(() => window.__game.boot.playableAt > 0, null, { timeout: 240000 });
const res = await t.page.evaluate(async (all) => {
  const H = window.__game, G = H.game, gl = G.renderer.getContext(), R = G.renderer, out = [];
  let warm = false, phase = 'open', t0 = performance.now(), obj = null;
  const wc = G.warmup.compile; G.warmup.compile = function (o) { warm = true; try { return wc.call(this, o); } finally { warm = false; } };
  // Who is being drawn: three calls renderBufferDirect for everything, shadow pass included.
  const rbd = R.renderBufferDirect; R.renderBufferDirect = function (cam, sc, geo, mat, o, gr) { obj = { o, mat, cam, geo }; const r = rbd.call(R, cam, sc, geo, mat, o, gr); obj = null; return r; };
  const who = () => { if (!obj) return '(no object)'; let p = obj.o, s = []; while (p && s.length < 5) { s.push(p.name || p.type); p = p.parent; } return `${obj.mat.type}:${obj.mat.name || '-'} on ${s.join('<')} side${obj.mat.side} ${obj.cam.isOrthographicCamera ? 'ortho' : 'persp'}`; };
  const say = (k, n) => out.push({ k, t: +((performance.now() - t0) / 1000).toFixed(1), phase, n, who: who() });
  const lp = gl.linkProgram; gl.linkProgram = function (p) { if (!warm) say('PROGRAM', 1); else if (all) say('warm', 1); return lp.call(gl, p); };
  for (const f of ['texImage2D', 'texStorage2D', 'texStorage3D']) { const o = gl[f]; gl[f] = function (...a) { const w = f === 'texImage2D' ? (a.length > 6 ? a[3] : a[5]?.width ?? 0) : a[3], h = f === 'texImage2D' ? (a.length > 6 ? a[4] : a[5]?.height ?? 0) : a[4]; if (w * h >= 512 * 512) say('texture', `${w}x${h}`); return o.apply(gl, a); }; }
  const bd = gl.bufferData; gl.bufferData = function (...a) { const n = a[1]?.byteLength ?? a[1]; if (n > 1.5e6) say('buffer', (n / 1e6).toFixed(1) + ' MB'); return bd.apply(gl, a); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  H.start(); H.setTime(13);
  const id = H.spawnVehicle('coupe', -330, 294, Math.PI / 2, 0xf0a202), v = G.vehicles.list.find((c) => c.id === id);
  phase = 'enter'; H.drive(id); await sleep(3000);
  const go = async (ax, az, bx, bz, name) => {
    phase = name; const L = Math.hypot(bx - ax, bz - az), a = performance.now();
    for (;;) { const s = (performance.now() - a) / 1000 * 30; if (s > L) break; v.x = ax + (bx - ax) * s / L; v.z = az + (bz - az) * s / L; v.h = Math.atan2(bx - ax, bz - az); v.vx = (bx - ax) / L * 30; v.vz = (bz - az) / L * 30; await new Promise((r) => requestAnimationFrame(r)); }
  };
  await go(-330, 294, -40, 294, 'strand'); await go(-25.5, 280, -25.5, -400, 'downtown'); await go(-25.5, -400, -25.5, -1100, 'bridge'); await go(74, -1100, 74, -1540, 'mainst');
  phase = 'crash'; v.vx = -30; await sleep(1500); v.health = 15; await sleep(6000);
  phase = 'on foot'; if (G.player.vehicle) G.player.exit(); await sleep(3000);
  phase = 'night'; H.teleport(-30, 0, Math.PI); H.setTime(22); await sleep(5000);
  phase = 'rain'; H.setWeather('rain'); await sleep(5000);
  phase = 'police'; H.setHeat(4); await sleep(9000);
  phase = 'menu'; G.setPaused(true); await sleep(1000); G.setPaused(false); await sleep(500);
  return { out, asked: G.warmup.asked, progs: R.info.programs.length };
}, !!opt.all);
const seen = new Map();
for (const r of res.out) { const k = `${r.k} ${r.phase} ${r.n} ${r.who}`; const e = seen.get(k); if (e) e.c++; else seen.set(k, { ...r, c: 1 }); }
for (const r of seen.values()) console.log(`${String(r.t).padStart(6)} ${r.phase.padEnd(9)} ${r.k} ${r.n}${r.c > 1 ? ' x' + r.c : ''}  ${r.who}`);
console.log('programs in frames:', res.out.filter((r) => r.k === 'PROGRAM').length, 'warmed objects:', res.asked, 'programs:', res.progs, 'errors:', t.errors.slice(0, 5));
await t.close();
