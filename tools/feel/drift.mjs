// Drift pictures and motion numbers (lane FEEL, Dec 21): drive a real car with the real keys, frame by frame.
//
//   node tools/feel/drift.mjs --out <folder> [--q high] [--hour 15] [--weather clear|rain] [--road dry|wet] [--set main,seq,wet,...]
//
//   main   a handbrake turn and power slide on a wide paved lot: the chase camera at five moments
//   seq    twelve frames of the same slide, 1/12 s apart, on one sheet (seq_00.png .. seq_11.png)
//   top    the same slide from above (tyre marks and the shape of the smoke)
//   soft   the same on sand and on grass; wet: on a wet road
//   winter (with --season winter) a slide in falling snow by day and night, then driving straight and sliding on the snowy beach, park and road
//   slope  no pictures: cars left on slopes; do they all go to sleep?
//   lean   the body: squat on the power, dive on the brakes, roll in a bend, from outside
//   wall   no pictures: a minute of rough driving down streets and into walls; is the lens ever in one, or cut off by one
//   gpu    no pictures: milliseconds of GPU and script per frame, in a slide full of smoke and on a clean straight
//   pair   no pictures: what the smoke and the marks themselves cost: one frozen moment drawn over and over with each hidden in turn,
//          so other work on the machine falls on every case alike
//   cam    no pictures: how evenly the camera moves (jerk) at 60, 30, 144 and uneven frame rates
// Browsers are muted (pw.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { boot } from '../pw.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'scratch/drift'), Q = arg('q', 'high'), HOUR = +arg('hour', 15), WX = arg('weather', 'clear'), SET = arg('set', 'main,seq,top').split(',');
const W = +arg('w', 1920), H = +arg('h', 1080), EXTRA = arg('query', '');
fs.mkdirSync(OUT, { recursive: true });
const t = await boot({ query: `net=0&save=0&stage=4&road=${arg('road', 'dry')}&season=${arg('season', 'summer')}&q=${Q}${EXTRA ? '&' + EXTRA : ''}`, width: W, height: H });
await t.page.evaluate(() => {
  const G = window.__game, g = G.game;
  let s = 12345; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const css = document.createElement('style'); css.textContent = '.tt,.tut,.tt-tab,.tt-hd,.tut,[id*="tut"],[class^="tut"],.hud-names,[class*="name"],#hud,[class*="hud"],[class*="toast"],[class*="touch"]{visibility:hidden!important}'; document.head.appendChild(css);
  const keys = (list) => { for (const a of ['forward', 'back', 'left', 'right', 'handbrake']) if (list.includes(a)) g.input.held.add(a); else g.input.held.delete(a); for (const [a, k] of [['forward', 'KeyW'], ['back', 'KeyS'], ['left', 'KeyA'], ['right', 'KeyD']]) if (list.includes(a)) g.input.keys.add(k); else g.input.keys.delete(k); };
  window.__keys = keys;
  // The run: up to speed, then flick, then hold the slide on the power. dt list or a number.
  window.__car = (x, z, h, kind = 'muscle') => {
    if (g.player.vehicle) g.player.exit();
    for (const o of [...g.vehicles.list]) if (o === window.__v || Math.hypot(o.x - x, o.z - z) < 75) g.vehicles.remove(o);
    G.teleport(x, z, h); G.step(2);
    const id = G.drive(kind), v = g.vehicles.list.find((c) => c.id === id);
    v.color = 0xe8e8e4; v.x = x; v.z = z; v.h = h; G.step(4);
    return (window.__v = v);
  };
  window.__phase = (T) => T < 0.05 ? ['forward'] : T < 0.75 ? ['forward', 'left', 'handbrake'] : T < 1.5 ? ['forward', 'left'] : T < 1.9 ? ['forward', 'left', 'handbrake'] : T < 3.1 ? ['forward', 'left'] : T < 3.4 ? ['forward', 'left', 'handbrake'] : ['forward', 'left'];
  window.__launch = (sp) => { const v = window.__v; v.vx = Math.sin(v.h) * sp; v.vz = Math.cos(v.h) * sp; };
  window.__T = 0;
  window.__run = (secs, dt = 1 / 60, rec = null) => { let left = secs; while (left > 1e-6) { const d = typeof dt === 'function' ? dt() : dt; keys(window.__phase(window.__T)); g.tick(d); window.__T += d; left -= d; if (rec) rec(d); } };
});
for (let i = 0; i < 40; i++) { if (await t.game((G) => G.game.fx.fxSheet && G.game.fx.flipbook)) break; await t.page.waitForTimeout(400); }
const sky = async () => { await t.game((G, a) => { G.game.sky.ask(a[0], a[1], true); }, [HOUR, WX]); };
await sky();
const SPOT = { x: +arg('x', -552), z: +arg('z', -76), h: +arg('face', 1.2) };
const begin = async (s = SPOT, sp = 17) => { await t.game((G, a) => { window.__car(a[0], a[1], a[2]); }, [s.x, s.z, s.h]); await sky(); await t.page.waitForTimeout(1200); await t.game((G, sp) => { G.step(20); window.__keys([]); window.__launch(sp); window.__T = 0; }, sp); };
const snap = async (n) => { await t.game((G) => G.game.render()); await t.page.screenshot({ path: path.join(OUT, n) }); };
await begin(); await t.page.waitForTimeout(6000);
if (SET.includes('main')) {
  await begin();
  let k = 0; for (const d of [0.5, 0.6, 0.7, 0.8, 1.0]) { await t.game((G, d) => window.__run(d), d); await snap(`main_${k++}.png`); }
  console.log(await t.game(() => { const v = window.__v; return JSON.stringify({ x: v.x, z: v.z, slip: v.slip, sp: Math.hypot(v.vx, v.vz) }); }));
}
if (SET.includes('seq')) {
  await begin(); await t.game(() => window.__run(1.6));
  for (let k = 0; k < 12; k++) { await snap(`seq_${String(k).padStart(2, '0')}.png`); await t.game(() => window.__run(5 / 60)); }
}
if (SET.includes('top')) {
  await begin(); await t.game(() => window.__run(3));
  await t.game((G) => { const v = window.__v; G.view(v.x - 14, 17, v.z - 14, v.x, 0, v.z); G.step(1); }); await snap('top.png');
  await t.game((G) => { const v = window.__v; G.view(v.x - 5, 1.6, v.z + 9, v.x - 2, 0.8, v.z); G.step(1); }); await snap('low.png');
  await t.game((G, a) => { const v = window.__v; window.__keys([]); v.vx = v.vz = 0; for (let i = 0; i < 4500; i++) { G.game.tick(1 / 60); } G.view(a.x + 8, 11, a.z - 30, a.x + 22, 0, a.z - 2); G.step(1); }, SPOT); await snap('marks.png');
  await t.game((G) => G.view());
}
if (SET.includes('soft')) {
  for (const [n, x, z, h] of [['sand', +arg('sx', 200), +arg('sz', 432), 1.57], ['grass', +arg('gx', 130), +arg('gz', -160), 1.57]]) {
    await begin({ x, z, h }, 14);
    await t.game(() => window.__run(1.5)); await snap(`soft_${n}.png`);
    console.log(n, await t.game(() => JSON.stringify({ soft: window.__v.soft, slip: window.__v.slip, x: window.__v.x, z: window.__v.z })));
  }
}
if (SET.includes('winter')) {
  const say = async (n) => console.log(n, await t.game((G) => { const g = G.game, v = window.__v, c = (o) => o.value.toArray().map((x) => +x.toFixed(2)), u = g.fx.uni; return JSON.stringify({ cover: +g.sky.snowCover.toFixed(2), slick: +g.sky.slick.toFixed(2), wet: +g.sky.wet.toFixed(2), slip: +v.slip.toFixed(2), soft: v.soft, sun: c(u.uSun), sky: c(u.uSky), gnd: c(u.uGnd) }); }));
  const hold = (keys, s) => t.game((G, a) => { for (let i = 0; i < a[1] * 60; i++) { window.__keys(a[0]); G.game.tick(1 / 60); } }, [keys, s]);
  for (const [n, h, w] of [['snowfall', 14, 'snow'], ['snowfall_night', 23, 'snow'], ['rain', 14, 'rain']]) {
    await begin(); await t.game((G, a) => { G.game.sky.ask(a[0], a[1], true); }, [h, w]); await t.page.waitForTimeout(500); await t.game(() => window.__run(2.4)); await snap(`winter_${n}.png`); await say(n);
  }
  // Back to the snow a winter's day starts with.
  await t.game((G) => { G.game.sky.setSnowCover(0.45); }); await sky();
  for (const [n, x, z, h] of [['sand', 200, 432, 1.57], ['grass', 130, -160, 1.57], ['road', SPOT.x, SPOT.z, SPOT.h]]) {
    await begin({ x, z, h }, 14); await t.game((G) => { G.game.sky.setSnowCover(0.45); });
    await hold(['forward'], 1); await snap(`winter_${n}_straight.png`); await say(n); await hold(['forward', 'left', 'handbrake'], 1); await snap(`winter_${n}_slide.png`); await say(n);
  }
}
if (SET.includes('slope')) {
  console.log('slope', await t.game((G) => {
    const g = G.game, C = [], out = []; for (let x = -1200; x <= 1200; x += 40) for (let z = -1500; z <= 700; z += 40) C.push([x, z]);
    for (const [x, z] of C.sort(() => Math.random() - 0.5).slice(0, 60)) {
      window.__car(x, z, 0); g.player.exit(); G.step(480); const v = window.__v; if (v.sunk || v.dead) continue;
      out.push([x, z, +((v.yF - v.yR) / v.spec.wheelbase * 100).toFixed(1), v.asleep ? 1 : 0, +v.pitchV.toFixed(4), +Math.hypot(v.vx, v.vz).toFixed(2)]);
    }
    return JSON.stringify({ stood: out.length, awake: out.filter((o) => !o[3]), asleepOnSlope: out.filter((o) => o[3] && Math.abs(o[2]) > 4) });
  }));
}
if (SET.includes('lean')) {
  const shot = async (n, side) => { await t.game((G, side) => { const v = window.__v, s = Math.sin(v.h), c = Math.cos(v.h); const [a, b] = side ? [0, 6.2] : [-7.5, 0]; G.view(v.x + s * a + c * b, 1.1, v.z + c * a - s * b, v.x, 0.75, v.z); G.step(0); }, side); await snap(n); console.log(n, await t.game(() => { const v = window.__v; return [v.pitchV, v.rollV].map((x) => (x * 57.3).toFixed(2)).join(' '); })); await t.game((G) => G.view()); };
  const go = (keys, n) => t.game((G, a) => { for (let i = 0; i < a[1]; i++) { window.__keys(a[0]); G.game.tick(1 / 60); } }, [keys, n]);
  await begin(SPOT, 0); await go([], 60); await shot('lean_0_still.png', true); await go(['forward'], 22); await shot('lean_1_squat.png', true);
  await go(['forward'], 60); await go(['back'], 16); await shot('lean_2_dive.png', true);
  await begin(SPOT, 15); await go(['forward', 'left'], 32); await shot('lean_3_roll.png', false);
}
if (SET.includes('wall')) {
  console.log('wall', await t.game((G) => {
    const g = G.game, SG = g.plan.streets, nodes = [];
    for (const e of g.plan.edges ?? SG.edges) nodes.push(e);
    let s = 77; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    let n = 0, inside = 0, cut = 0, cutRun = 0, run = 0, jump = 0, jumps = 0;
    const blocks = g.plan.blocks.filter((b) => b.district === 'oldtown' || b.district === 'downtown' || b.district === 'industrial');
    for (let k = 0; k < 14; k++) {
      const b = blocks[(k * 5) % blocks.length].rect, h = [0, 1.57, 3.14, 4.71][k % 4];
      const v = window.__car(k % 2 ? b.x0 - 3 : (b.x0 + b.x1) / 2, k % 2 ? (b.z0 + b.z1) / 2 : b.z0 - 3, h + 0.5); G.step(20); window.__launch(12);
      let keys = ['forward'], cam = g.camera.position, px = cam.x, py = cam.y, pz = cam.z, vx = v.x, vz = v.z; run = 0;
      for (let i = 0; i < 480; i++) {
        if (i % 40 === 0) { const q = r(); keys = [q < 0.75 ? 'forward' : 'back']; const w = r(); if (w < 0.4) keys.push('left'); else if (w < 0.8) keys.push('right'); if (r() < 0.25) keys.push('handbrake'); }
        window.__keys(keys); g.tick(1 / 60); n++;
        if (g.player.vehicle !== v) break;
        if (g.col.pointBlocked(cam.x, cam.z, cam.y)) inside++;
        const dx = cam.x - v.x, dy = cam.y - (v.y + 1.1), dz = cam.z - v.z, L = Math.hypot(dx, dy, dz);
        if (g.col.raycast(v.x, v.y + 1.1, v.z, dx / L, dy / L, dz / L, L) < L - 0.05) { cut++; run++; cutRun = Math.max(cutRun, run); } else run = 0;
        const j = Math.hypot(cam.x - px - (v.x - vx), cam.y - py, cam.z - pz - (v.z - vz)); jump = Math.max(jump, j); if (j > 0.35) jumps++;
        px = cam.x; py = cam.y; pz = cam.z; vx = v.x; vz = v.z;
      }
    }
    return JSON.stringify({ frames: n, insideWall: inside, carHidden: cut, longestHidden: cutRun, biggestStep_m: +jump.toFixed(2), stepsOver35cm: jumps });
  }));
}
if (SET.includes('gpu')) {
  for (const [name, sp] of [['slide', 17], ['straight', 0]]) for (let k = 0; k < 3; k++) {
    await begin(SPOT, sp); await t.game((G, a) => { if (a) window.__run(1.6); else window.__keys([]); }, sp);
    console.log('gpu', name, JSON.stringify(await t.page.evaluate(async (slide) => {
      const G = window.__game, g = G.game, gl = g.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), gpu = [], cpu = []; let calls = 0;
      for (let i = 0; i < 100; i++) {
        const a = performance.now(); if (slide) window.__run(1 / 60); else g.tick(1 / 60);
        const q = ext && gl.createQuery(); if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        g.render(); if (q) gl.endQuery(ext.TIME_ELAPSED_EXT); const b = performance.now(); calls = Math.max(calls, g.renderer.info.render.calls);
        if (q) { await new Promise((res) => { const p = () => (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) ? res() : setTimeout(p, 1)); p(); }); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
        if (i > 4) cpu.push(b - a);
      }
      const st = (l) => { l.sort((x, y) => x - y); return [l[l.length >> 1], l[Math.floor(l.length * 0.99)]].map((x) => x === undefined ? null : +x.toFixed(2)); };
      return { gpu: st(gpu), cpu: st(cpu), calls, live: g.fx.live };
    }, sp > 0)));
  }
}
if (SET.includes('pair')) for (let k = 0; k < 3; k++) {
  await begin(); await t.game(() => window.__run(2.6));
  console.log('pair', Q, JSON.stringify(await t.page.evaluate(async () => {
    const G = window.__game, g = G.game, gl = g.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), cl = g.fx.cloud, marks = [];
    g.scene.traverse((o) => { if (o.isMesh && o.renderOrder === 3 && o.material.uniforms?.uTint) marks.push(o); });
    const smoke = cl ? [cl.mesh] : [g.fx.A.mesh], draw = cl && cl.draw.bind(cl);
    const show = (l, on) => { for (const m of l) m.layers.mask = on ? 1 : 0; };
    const T = { all: [], noSmoke: [], noMarks: [] }, C = { all: [], noSmoke: [], noMarks: [] }, calls = {};
    const names = Object.keys(T);
    for (let i = 0; i < 180; i++) {
      const n = names[(i + ((i / 3) | 0)) % 3];
      show(smoke, n !== 'noSmoke'); show(marks, n !== 'noMarks'); if (cl) cl.draw = n === 'noSmoke' ? () => {} : draw;
      const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); const a = performance.now(); g.render(); const b = performance.now(); gl.endQuery(ext.TIME_ELAPSED_EXT);
      calls[n] = g.renderer.info.render.calls;
      await new Promise((res) => { const p = () => (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) ? res() : setTimeout(p, 1)); p(); });
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && i > 8) { T[n].push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); C[n].push(b - a); } gl.deleteQuery(q);
    }
    show(smoke, true); show(marks, true); if (cl) delete cl.draw;
    // Script of a tick's share for the smoke, over many goes: a clock tick is too coarse for one.
    let st = 0; { const p = cl ?? g.fx.A, a = performance.now(); for (let i = 0; i < 400; i++) p.step(1e-6, 0, 0); st = (performance.now() - a) / 400; }
    let pk = 0; if (cl) { const a = performance.now(); for (let i = 0; i < 400; i++) cl.pack(g.camera); pk = (performance.now() - a) / 400; }
    // The quarter-way value: the least disturbed frames without trusting the single luckiest.
    const at = (l, f) => { l.sort((x, y) => x - y); return +l[Math.floor(l.length * f)].toFixed(3); };
    const o = { live: cl ? cl.live : g.fx.A.live, stepMs: +st.toFixed(3), packMs: +pk.toFixed(3), calls };
    for (const n of names) o[n] = { gpuQ1: at(T[n], 0.25), gpuMed: at(T[n], 0.5), gpu99: at(T[n], 0.99), cpuMed: at(C[n], 0.5) };
    return o;
  })));
}
if (SET.includes('cam')) {
  const res = await t.game((G, S) => {
    const g = G.game, out = {};
    const rates = { 60: 1 / 60, 144: 1 / 144, 30: 1 / 30, uneven: (() => { let i = 0; return () => [1 / 60, 1 / 60, 1 / 30, 1 / 60, 1 / 60, 1 / 60, 1 / 20][i++ % 7]; })() };
    for (const k in rates) {
      window.__car(S.x, S.z, S.h); G.step(30); window.__launch(17); window.__T = 0;
      const P = []; let T = 0;
      window.__run(4, rates[k], (d) => { T += d; const c = g.camera, v = window.__v, e = c.matrixWorld.elements; c.updateMatrixWorld(); const dir = Math.atan2(-e[8], -e[10]);
        // Where the car sits in the picture.
        const p = c.position.clone().set(v.x, v.y + 0.7, v.z).project(c); P.push([T, c.position.x, c.position.z, dir, p.x, p.y, d]); });
      // How evenly things move: per-frame velocity, and its change from frame to frame (what the eye calls judder).
      const dv = (i, j) => { let a = P[i][j] - P[i - 1][j]; if (j === 3) a = Math.atan2(Math.sin(a), Math.cos(a)); return a / P[i][6]; };
      const rms = (j, s) => { let n = 0, q = 0, m = 0; for (let i = 2; i < P.length; i++) { const a = (dv(i, j) - dv(i - 1, j)) * s; q += a * a; n++; m = Math.max(m, Math.abs(a)); } return [+(Math.sqrt(q / n)).toFixed(3), +m.toFixed(3)]; };
      const v = window.__v;
      out[k] = { end: [v.x, v.z].map((a) => +a.toFixed(2)), camX: rms(1, 1), camZ: rms(2, 1), yawDeg: rms(3, 57.3), carXpx: rms(4, 960 / 60), carYpx: rms(5, 540 / 60) };
    }
    return out;
  }, SPOT);
  console.log(JSON.stringify(res, null, 1));
}
const errs = t.errors.filter((e) => !/fontsource/.test(e));
console.log('errors', errs.length, errs.slice(0, 3));
await t.close();
