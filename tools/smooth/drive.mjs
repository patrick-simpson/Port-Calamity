// Frame pacing during a fast drive: Strand Blvd, Calamity Ave through downtown, onto the bridge, into its rail.
//
//   node tools/smooth/drive.mjs --dir dist [--q high|low] [--runs 3] [--mobile] [--trace] [--hz free] [--secs 60] [--gpu high|low]
//        [--query "x=1"] [--out file.json] [--light]
//
// A built copy of the game (--dir) in a browser that paces frames at the display's 60 a second. The car is driven by
// its own controls along a fixed line (real physics, traffic and people), so streaming, crashes and the shadow all
// happen as they do for a player. Every run is a fresh browser and a fresh profile: nothing is warm that a first visit
// would not have warm. Every frame over 25 ms is listed with where its time went:
//   shader (compile, link, first asking), texture, buffer, target (framebuffers), draw (the draw calls themselves),
//   js:<system> (its update), other (outside the game's frame: a decoded file, a timer), gc (from --trace).
// "machine" counts the frames over 100 ms during which a second, idle thread of the same page was held up too (it does
//   nothing but look at the clock every few milliseconds): the computer was busy elsewhere, not the game.
// --light leaves the GL wrappers out: pacing numbers only, for a before/after that owes nothing to the instruments.
import { chromium } from 'playwright';
import { preview } from 'vite';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { ROOT } from '../pw.mjs';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const q = String(opt.q ?? 'high'), dirs = String(opt.dir ?? 'dist').split(','), runs = Number(opt.runs ?? 1), secs = Number(opt.secs ?? 40);
const mobile = !!opt.mobile;

async function one(dir) {
  const server = await preview({ root: ROOT, logLevel: 'error', build: { outDir: path.resolve(ROOT, dir) }, preview: { port: 0, host: '127.0.0.1' } });
  const port = server.httpServer.address().port;
  const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', '--enable-precise-memory-info',
    ...(opt.hz === 'free' ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), ...(opt.gpu === 'low' ? ['--force_low_power_gpu'] : opt.gpu === 'high' ? ['--force_high_performance_gpu'] : [])] });
  const ctx = await browser.newContext(mobile ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(), errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  // Seeded, so the traffic and the people are close to the same from run to run.
  await page.addInitScript(() => { let s = 20261221; Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
  if (opt.load) await page.addInitScript(() => { window.__locs = true; });
  try {
    await page.goto(`http://127.0.0.1:${port}/?q=${q}&save=0&net=0&bridge=8&stage=4&promo=0&season=summer${opt.query ? '&' + opt.query : ''}`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.__game && (window.__game.boot?.playableAt > 0 || window.__game.error), null, { timeout: 180000 });
    if (opt.trace) await browser.startTracing(page, { categories: ['v8', 'v8.gc', 'devtools.timeline', 'disabled-by-default-v8.gc', 'blink.user_timing', 'gpu'], path: path.join(os.tmpdir(), 'pc-drive-trace.json') });
    const res = await page.evaluate(async ({ secs, light }) => {
      const H = window.__game, G = H.game, gl = G.renderer.getContext();
      const cur = {}, add = (k, ms) => { cur[k] = (cur[k] ?? 0) + ms; };
      const now = () => performance.now();
      let inFrame = false;
      if (!light) {
        const wrap = (names, tag) => { for (const n of names) { const f = gl[n]; if (typeof f !== 'function') continue; gl[n] = function () { const t = now(); const r = f.apply(gl, arguments); const d = now() - t; if (d > 0) { add(tag, d); if (d > 4) cur.big = (cur.big ?? '') + ` ${n}:${d.toFixed(0)}`; } return r; }; } };
        wrap(['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getUniformLocation', 'getActiveUniform', 'getActiveAttrib', 'getAttribLocation', 'shaderSource', 'useProgram'], 'shader');
        wrap(['texImage2D', 'texSubImage2D', 'texStorage2D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'texImage3D', 'texSubImage3D', 'texStorage3D', 'compressedTexSubImage3D', 'generateMipmap'], 'texture');
        wrap(['bufferData', 'bufferSubData'], 'buffer');
        wrap(['renderbufferStorage', 'renderbufferStorageMultisample', 'checkFramebufferStatus', 'blitFramebuffer', 'framebufferTexture2D'], 'target');
        wrap(['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear'], 'draw');
        wrap(['readPixels', 'finish', 'flush', 'getParameter', 'getError', 'fenceSync', 'clientWaitSync', 'getQueryParameter'], 'wait');
        const upd = (o, name, fn = 'update') => { if (!o || typeof o[fn] !== 'function') return; const f = o[fn]; o[fn] = function (...a) { const t = now(); try { return f.apply(o, a); } finally { add('js:' + name, now() - t); } }; };
        upd(G.player, 'player'); upd(G.vehicles, 'vehicles'); upd(G.people, 'people'); upd(G.cam, 'cam'); upd(G.sky, 'sky'); upd(G.hud, 'hud');
        G.world.parts.forEach((p, i) => upd(p, 'world:' + (p.constructor?.name !== 'Object' ? p.constructor.name : '') + i));
        G.systems.forEach((p, i) => upd(p, 'sys:' + (p.constructor?.name ?? '') + i));
        const sm = G.renderer.shadowMap, sr = sm.render; sm.render = function (...a) { const t = now(); sr.apply(sm, a); add('shadow', now() - t); };
      }
      const long = [];
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push({ t: e.startTime, b: Math.round(e.scripts.reduce((a, s) => a + s.duration, 0)), d: Math.round(e.duration), s: e.scripts.map((s) => `${s.invokerType}|${s.invoker}|${s.sourceFunctionName}|${Math.round(s.duration)}${window.__locs ? "@" + s.sourceURL.split("/").pop() + ":" + s.sourceCharPosition : ""}`.slice(0, 220)) }); }).observe({ type: "long-animation-frame", buffered: !!window.__locs }); } catch { /* not this browser */ }

      // The line, on the right-hand side of the road.
      const P = [[-210, 294], [-60, 294], [-34, 288], [-26, 262], [-25.5, -400], [-25.5, -560]];
      const started = Math.round(now()); H.start(); H.setTime(13);
      const id = H.spawnVehicle('coupe', P[0][0], P[0][1], Math.PI / 2, 0xf0a202);
      const v = G.vehicles.list.find((c) => c.id === id);
      H.drive(id);
      G.vehicles.list.filter((c) => c !== v && c.driver === null && Math.abs(c.x - v.x) < 5 && Math.abs(c.z - v.z) < 5).forEach((c) => G.vehicles.remove?.(c));
      await new Promise((r) => setTimeout(r, 2500)); // the start's own swoop
      let k = 1, stuck = 0, hops = 0, crashed = 0;
      const outs = window.__outs = []; let was = true; const look = () => { const on = G.player.vehicle === v; if (was && !on) outs.push([Math.round(now()), G.player.mode, G.player.vehicle?.kind ?? null, Math.round(v.x), v.dead ?? null, Math.round(v.health), G.state, G.player.health, document.querySelector('#hud')?.innerText.slice(0, 200)]); was = on; };
      const frames = [], marks = [], vu = G.vehicles.update;
      G.player.exit = G.player.eject = () => {}; // (thrown out by a crash, the rest of the run would be a parked view)
      G.vehicles.update = function (dt) { look();
        if (G.player.vehicle === v) {
          const [ax, az] = P[k - 1], [bx, bz] = P[Math.min(k, P.length - 1)];
          const L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L;
          const s = (v.x - ax) * ux + (v.z - az) * uz;
          if (s > L - 3 && k < P.length - 1) k++;
          const last = k === P.length - 1 && s > L - 5;
          const look = Math.min(6 + v.speed * 0.45, 24);
          let tx = ax + ux * (s + look), tz = az + uz * (s + look);
          if (s + look > L && k < P.length - 1) { const [cx, cz] = P[k + 1], M = Math.hypot(cx - bx, cz - bz), o = s + look - L; tx = bx + (cx - bx) / M * o; tz = bz + (cz - bz) / M * o; }
          if (last || crashed) { tx = v.x - 60; tz = v.z - 20; crashed ||= now(); } // off the road and into whatever stands there
          let e = Math.atan2(tx - v.x, tz - v.z) - v.h; e = Math.atan2(Math.sin(e), Math.cos(e));
          const corner = !crashed && k < 4 && L - s < 45 ? 13 : 33;
          v.ctl.steer = Math.max(-1, Math.min(1, -e * 2.2)); v.ctl.accel = v.speed < corner ? 1 : v.speed > corner + 3 ? -0.6 : 0; v.ctl.handbrake = false;
          v.health = Math.max(v.health, 60); G.player.health = 100; G.player.heat = 0; if (v.fuel !== undefined) v.fuel = 1;
          stuck = v.speed < 2.5 && !crashed ? stuck + dt : 0;
          if (stuck > 0.8 && !crashed) { stuck = 0; hops++; const n = Math.min(s + 9, L - 1); v.x = ax + ux * n; v.z = az + uz * n; v.h = Math.atan2(ux, uz); v.vx = ux * 14; v.vz = uz * 14; v.pitch = v.roll = 0; }
        }
        return vu.call(this, dt);
      };
      const clock = new Worker(URL.createObjectURL(new Blob(['const G=[];let l=performance.timeOrigin+performance.now();setInterval(()=>{const n=performance.timeOrigin+performance.now();if(n-l>40)G.push([l,n]);l=n;},4);onmessage=()=>postMessage(G);'])));
      let lastT = 0, lastRun = 0, heap = performance.memory?.usedJSHeapSize ?? 0;
      const pr = G.renderer.info;
      const cams = [];
      await new Promise((done) => {
        const t0 = now();
        window.__t0 = t0; performance.mark('drive-start');
        const loop = (t) => {
          // Ours was asked for after the game's own, so it runs straight after the game's frame.
          const n = now(), hp = performance.memory?.usedJSHeapSize ?? 0;
          if (lastT) {
            const f = { t: +(t - t0).toFixed(1), dt: +(t - lastT).toFixed(2), cpu: +(n - t).toFixed(1), prog: pr.programs?.length ?? 0, tex: pr.memory.textures, calls: pr.render.calls, heap: +((hp - heap) / 1e6).toFixed(2), x: Math.round(v.x), z: Math.round(v.z), hp: Math.round(v.health), st: G.state + (G.player.vehicle === v ? "" : "-out"), sp: +v.speed.toFixed(1), step: G.gov.step };
            f.parts = Object.fromEntries(Object.entries(cur).filter(([, x]) => typeof x === 'string' || x > 0.8).map(([a, x]) => [a, typeof x === 'string' ? x : +x.toFixed(1)]));
            frames.push(f);
            cams.push([t, G.camera.position.x, G.camera.position.z, v.x, v.z]);
          }
          for (const a in cur) delete cur[a];
          lastT = t; heap = hp;
          if (t - t0 < secs * 1000) requestAnimationFrame(loop); else done();
        };
        requestAnimationFrame(loop);
      });
      const held = await new Promise((r) => { clock.onmessage = (e) => { r(e.data.map((g) => g.map((x) => x - performance.timeOrigin))); clock.terminate(); }; clock.postMessage(0); });
      for (const f of frames) { const b = f.t + window.__t0, a = b - f.dt; f.held = Math.round(held.reduce((n, [p, q]) => n + Math.max(0, Math.min(b + 60, q) - Math.max(a - 60, p)), 0)); }
      // Off the end of what was asked: how even the picture's own motion was (the camera's speed, frame to frame).
      const e = gl.getExtension('WEBGL_debug_renderer_info');
      return { outs: window.__outs, t0: window.__t0, playable: Math.round(H.boot?.playableAt ?? 0), started, gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?', frames, long, hops, crashedAt: crashed ? Math.round(crashed) : 0, z: v.z, x: v.x, origin: performance.timeOrigin, warm: G.warmup ? { asked: G.warmup.asked, ms: Math.round(G.warmup.ms) } : null, cams: cams.length };
    }, { secs, light: !!opt.light });
    if (opt.trace) {
      const buf = JSON.parse((await browser.stopTracing()).toString()), ev = buf.traceEvents;
      const m = ev.find((x) => x.name === 'drive-start');
      if (m) for (const g of ev.filter((x) => /^(MinorGC|MajorGC|V8\.GC_MC_BACKGROUND|BlinkGC\.AtomicPhase)$/.test(x.name) && x.dur > 1000 && x.tid === m.tid && x.pid === m.pid)) {
        const a = (g.ts - m.ts) / 1000, f = res.frames.find((x) => x.t >= a); if (f) f.parts['gc:' + g.name] = +((f.parts['gc:' + g.name] ?? 0) + g.dur / 1000).toFixed(1);
      }
    }
    return { ...res, errors };
  } finally { await browser.close(); await new Promise((r) => server.httpServer.close(r)); server.httpServer.closeAllConnections?.(); }
}

const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
export const stats = (frames) => {
  const d = frames.map((f) => f.dt).sort((a, b) => a - b), c = frames.map((f) => f.cpu).sort((a, b) => a - b), w = d.slice(-Math.max(1, Math.round(d.length / 100)));
  return { frames: d.length, median: +pct(d, 0.5).toFixed(1), p95: +pct(d, 0.95).toFixed(1), worst1: +(w.reduce((a, b) => a + b, 0) / w.length).toFixed(1), max: +d[d.length - 1].toFixed(0), over25: d.filter((x) => x > 25).length, over50: d.filter((x) => x > 50).length, over100: d.filter((x) => x > 100).length, machine: frames.filter((f) => f.dt > 100 && f.held > 40).length, own100: frames.filter((f) => f.dt > 100 && !(f.held > 40)).length, lost: Math.round(d.reduce((a, x) => a + Math.max(0, x - 25), 0)), cpuMed: +pct(c, 0.5).toFixed(1), cpuP99: +pct(c, 0.99).toFixed(1) };
};
// The main thread's own share, which a busy graphics card does not blur: every stretch of script over 100 ms while driving (in the frame or
// between frames), from the moment the player has the car.
const block = (x) => { const b = x.long.filter((l) => l.t >= x.t0 - 2500 && l.b > 100).map((l) => l.b); return { blocks: b.length, blockMs: b.reduce((a, y) => a + y, 0), blockMax: Math.max(0, ...b) }; };
const all = {};
for (let r = 0; r < runs; r++) for (const dir of dirs) {
  const x = await one(dir);
  (all[dir] ??= []).push(x);
  console.log(`\n== ${dir} ${q}${mobile ? ' phone' : ''} run ${r + 1}: ${JSON.stringify({ ...stats(x.frames), ...block(x) })} hops ${x.hops} crash@${x.crashedAt} end ${x.x.toFixed(0)},${x.z.toFixed(0)} warm ${JSON.stringify(x.warm)}`);
  if (r === 0) console.log(x.gpu);
  if (opt.load) console.log("  playable at", x.playable, "ms, started at", x.started, "ms");
  if (x.outs.length) console.log('  LEFT THE CAR', JSON.stringify(x.outs));
  if (x.errors.length) console.log('errors', x.errors.slice(0, 5));
  // On a busy machine most frames are over 25 ms: --over 60 (or 2.2 times the median, --over x2.2) keeps the list to the hitches.
  const med = stats(x.frames).median, over = opt.over ? (String(opt.over).startsWith('x') ? Math.max(25, med * Number(String(opt.over).slice(1))) : Number(opt.over)) : 25;
  // Where the time over the usual went: per cause, the sum over the listed frames of what it took above its own median.
  const base = {}, all_ = {}; for (const f of x.frames) for (const [k, n] of Object.entries(f.parts)) if (typeof n === 'number') (all_[k] ??= []).push(n);
  for (const k in all_) base[k] = all_[k].length > x.frames.length / 2 ? all_[k].sort((a, b) => a - b)[Math.floor(all_[k].length - x.frames.length / 2)] : 0;
  const sum = {}; for (let i = 0; i < x.frames.length; i++) if (x.frames[i].dt > over) for (const g of [x.frames[i], x.frames[i - 1]]) if (g) for (const [k, n] of Object.entries(g.parts)) if (typeof n === 'number' && n - base[k] > 2) sum[k] = Math.round((sum[k] ?? 0) + n - base[k]);
  console.log('  hitch causes (ms above usual, this frame and the one before):', JSON.stringify(Object.fromEntries(Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 14))));
  if (!opt.quiet) for (const f of x.frames.filter((f) => f.dt > over)) console.log(`  ${(f.t / 1000).toFixed(1)}s ${f.dt.toFixed(0)}ms cpu ${f.cpu} held ${f.held} z${f.z} prog${f.prog} tex${f.tex} heap${f.heap} ${JSON.stringify(f.parts)}`);
  if (!opt.quiet) for (const l of x.long.slice(0, 400)) if (l.s.some((s) => !s.includes('FrameRequestCallback'))) console.log('  loaf', Math.round(l.t), l.d, l.s.join(' ; '));
}
if (opt.out) fs.writeFileSync(String(opt.out), JSON.stringify(all));
for (const dir of dirs) { const s = all[dir].map((x) => ({ ...stats(x.frames), ...block(x) })), med = (k) => s.map((y) => y[k]).sort((a, b) => a - b)[s.length >> 1]; console.log(`MEDIAN OF ${runs} ${dir}:`, JSON.stringify(Object.fromEntries(Object.keys(s[0]).map((k) => [k, med(k)])))); }
