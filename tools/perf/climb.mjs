// Quality that adds to itself (src/core/governor.ts, src/core/extras.ts), single player.
//
//   node tools/perf/climb.mjs           the governor on made-up frames: an hour of play in a second, nothing timed for real
//   node tools/perf/climb.mjs --real    a page really slowed down and let go again (it needs a quiet laptop, about five
//                                       minutes each; --case 0, 1 or 2 for one of the three): more is added, stays, goes when the page is made slow, comes back
//
//  1. Room to spare: everything is added, one thing at a time, every shader made before its switch, then nothing changes.
//  2. Half enough room: some of it is added, and it stays there.
//  3. A phone that warms up: what was added goes first, then pixels; when it cools it comes back; an hour has few changes.
//  4. Something that costs more than it should is tried, taken back, and left alone.
//     A processor that cannot keep up is not answered with a softer picture, over and over.
//     A busy computer, whose other programs make frames late while the game needs little of them, still gets more, and nothing is softened.
//     A graphics card far over its time goes on being eased: four steps that seem to buy nothing are not the end of it.
//  5. A fast display keeps its pace: 120 frames a second are never traded for more.
//  6. A preset picked in the menu gets nothing added, and what was added goes at once. The same for an option turned down.
//  7. A phone with little memory gets less; one whose graphics card was taken away gets nothing more.
//  8. The next visit starts from what this one settled on: on the second visit already, when the short measurement is taken once more.
// Prints PASS or FAIL per check; exits 1 on a FAIL.

import { boot } from '../pw.mjs';

const REAL = process.argv.includes('--real');
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const ready = (t) => t.page.waitForFunction(() => window.__game?.ready || window.__game?.error, null, { timeout: 120000 });

/** The made-up machine. `cost` is ms of the processor and the graphics card for the plain preset; `heat` multiplies it by the second. */
const install = (t) => t.page.evaluate(() => {
  const G = window.__game.game, V = G.gov, X = V.extras, M = V.meter, frame = V.frame.bind(V);
  V.frame = () => false; G.frozen = false;
  let now = performance.now() + 10000;
  const S = window.__sim = {
    links: 0,
    /** Every rung's shaders made, as the governor would have it done: a little a frame. */
    async ready() { for (let i = 0; i < X.rungs.length; i++) for (let k = 0; k < 3000 && !X.prepare(i); k++) await new Promise((r) => requestAnimationFrame(r)); return X.readied; },
    reset() { X.to(0); V.step = 0; V.log.length = 0; V.fails.length = 0; V.restUntil = 0; V.lostAt = -1e9; V.restNext = V.handheld ? 180 : 45; V.known = 0; V.capped = false; V.capHold = 60; V.capUntil = 0; V.demoted = null; V.budget = 1000 / 60; V.upWait.fill(V.upBase); V.descent.length = 0; V.quietUntil = 0; V.paces.length = 0; V.pace = 1000 / 60; V.test = null; M.clear(); V.okRun = V.slowRun = V.roomRun = 0; V.changedAt = V.raisedAt = -1e9; V.apply(); },
    run(secs, o) {
      const beat = o.beat ?? 1000 / 60, t0 = now, start = V.log.length; let top = 0, low = 0, long = 0, n = 0;
      while (now - t0 < secs * 1000) {
        let c = o.cpu, g = o.gpu;
        for (let i = 0; i < X.level; i++) { c *= X.rungs[i].cpu; g *= X.rungs[i].gpu * (o.liar === X.rungs[i].key ? 1.6 : 1); }
        if (o.jag && n % 5 < 2) c *= o.jag; const s = V.steps[V.step]; g *= 0.3 + 0.7 * s.scale ** 2;
        const h = o.heat ? o.heat((now - t0) / 1000, X.level) : 1; c *= h; g *= h;
        const wob = 1 + 0.06 * Math.sin(n * 0.7) + (n % 97 === 0 ? 0.3 : 0), dt = Math.max(1, Math.ceil(Math.max(c, g) * wob / beat - 1e-6)) * beat + (o.others ? o.others((now - t0) / 1000, n) * beat : 0);
        now += dt; n++; if (dt > beat * 1.5) long++;
        M.cpus.add(c * wob); if (n % 4 === 0) M.gpus.add(g * wob);
        frame(now); top = Math.max(top, X.level); low = Math.max(low, V.step);
      }
      const log = V.log.slice(start);
      let turns = 0; for (let i = 1; i < log.length; i++) if ((log[i].to < log[i].from) !== (log[i - 1].to < log[i - 1].from)) turns++;
      return { level: X.level, of: X.rungs.length, step: V.step, top, low, changes: log.length, turns, long: long / n, names: X.names, ratio: +G.renderRatio.toFixed(2), log: log.map((e) => `${Math.round(e.t - t0 / 1000)}s ${e.from}>${e.to}`).join(' '), pace: V.pace, reason: V.reason, bars: [...V.fails] };
    },
  };
});
const sim = (t, secs, o) => t.page.evaluate(([secs, o]) => window.__sim.run(secs, { ...o, heat: o.heat ? new Function('s', 'level', 'return ' + o.heat) : null, others: o.others ? new Function('s', 'n', 'return ' + o.others) : null }), [secs, o]);
// (Shaders are made in real time, and an hour here is a second: whatever came into the town since is made first.)
const reset = (t) => t.page.evaluate(async () => { const S = window.__sim; S.reset(); for (let k = 0; k < 90; k++) { window.__game.game.gov.extras.update(0.1); await new Promise((r) => requestAnimationFrame(r)); } await S.ready(); S.reset(); });

if (!REAL) {
  for (const [q, mobile] of [['medium', true], ['low', true], ['low', false]]) {
    const who = `${q}, ${mobile ? 'phone' : 'computer'}`;
    const t = await boot({ query: `net=0&q=auto&from=${q}`, mobile });
    await t.page.waitForTimeout(12000); // the last models arrive after the start: they are met on the way like anything else
    await t.game((g) => g.step(60));
    await install(t);
    const made = await t.page.evaluate(() => window.__sim.ready());
    await reset(t);
    const progs = await t.page.evaluate(() => {
      // (What only a longer view shows is met on the way, as when driving: that is not the switch.)
      { const G = window.__game.game, d = G.quality.drawDist; G.quality.drawDist = 1100; window.__game.step(20); G.quality.drawDist = d; window.__game.step(20); }
      const G = window.__game.game, X = G.gov.extras; const seen = new Set(), n = [0];
      // At 0 nothing is switched: a shader that is new there came with something the town had only just loaded.
      for (let i = 0; i <= X.rungs.length; i++) { X.to(i); G.gov.apply(); for (let k = 0; k < 40; k++) { X.update(0.1); if (k % 8 < 3) window.__game.step(1); } for (const p of G.renderer.info.programs) if (!seen.has(p.cacheKey)) { seen.add(p.cacheKey); if (!i) n[0]++; else n.push(`at ${i}: ${p.name} ${p.type} ${p.cacheKey.slice(0, 60)}`); } }
      X.to(0); G.gov.apply(); return n;
    });
    check(progs.length === 1, `${who}: no shader is made at any switch`, `${made} made ahead, programs ${progs.join(' ')}`);
    if (q === 'low') {
      // The trees change over where nobody is looking: none that is near and in the middle of the picture, until the player turns round.
      const tr = await t.page.evaluate(async () => {
        const H = window.__game, G = H.game, X = G.gov.extras, L = (await import('/src/world/floraAssets.ts')).liveTrees.it, C = G.camera, n = L.on.length, m = L.plan.m;
        const near = () => { const e = C.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1, out = []; for (let i = 0; i < n; i++) { const x = m[i * 16 + 12] - e[12], z = m[i * 16 + 14] - e[14], d = Math.hypot(x, z); if (d < 200 && d > 20 && (-x * e[8] - z * e[10]) / l / d > 0.9) out.push(i); } return out; };
        H.teleport(-100, -1500, 2); X.to(X.rungs.length - 1); G.gov.apply(); H.step(30);
        const seen = near(); X.to(X.rungs.length); H.step(240);
        const early = seen.filter((i) => L.on[i]).length, others = L.count;
        H.teleport(-100, -1500, 2 + Math.PI); H.step(60); H.teleport(300, 300, 0); H.step(60);
        const all = L.count, blank = [...L.was.keys()].every((q) => q.instanceMatrix.array.every((v) => v === 0));
        const drawn = L.field.meshes.some((q) => q.visible);
        X.to(0); L.wantAt = -1e9; H.step(240);
        const back = L.count, same = [...L.was].every(([q, a]) => a.every((v, i) => q.instanceMatrix.array[i] === v));
        return { n, seen: seen.length, early, others, all, blank, drawn, back, same, idle: L.field.idle };
      });
      check(tr.seen > 0 && tr.early === 0 && tr.others > 0, `${who}: no tree changes over in front of the player`, JSON.stringify(tr));
      check(tr.all === tr.n && tr.drawn && tr.back === 0 && tr.same && tr.idle, `${who}: all of them change over, and all come back as they were`);
    }
    await reset(t);
    let r = await sim(t, 600, { cpu: 3, gpu: 3 });
    check(r.level === r.of && r.changes === r.of, `${who}: with room to spare all ${r.of} are added, one at a time`, r.log);
    r = await sim(t, 1800, { cpu: 3, gpu: 3 });
    check(r.changes === 0, `${who}: and nothing changes in the next half hour`, r.log || 'no change');
    const note = await t.page.evaluate(() => JSON.parse(localStorage.getItem('pc.save') ?? 'null')?.gfx ?? Object.entries(localStorage).filter(([, v]) => v.includes('"town"')).map(([, v]) => JSON.parse(v))[0] ?? null);
    check(note?.town?.gain === r.of, `${who}: the next visit is told`, JSON.stringify(note));

    await reset(t);
    const half = await t.page.evaluate(() => 0.68 * 1000 / 60 / Math.sqrt(window.__game.game.gov.extras.rungs.reduce((p, r) => p * r.gpu, 1)));
    r = await sim(t, 1800, { cpu: 5, gpu: half });
    check(r.top > 0 && r.top < r.of && r.level === r.top && r.turns <= 2, `${who}: half enough room adds some and stays there`, `${r.level} of ${r.of}; ${r.log}`);
    r = await sim(t, 1800, { cpu: 5, gpu: half });
    check(r.changes === 0, `${who}: still there after another half hour`, r.log || 'no change');

    await reset(t);
    await sim(t, 400, { cpu: 4, gpu: 4 });
    r = await sim(t, 300, { cpu: 4, gpu: 4, heat: '1 + Math.min(3.6, s / 40)' });
    check(r.level === 0 && r.low > 0, `${who}: getting slower, what was added goes first and then pixels`, r.log);
    r = await sim(t, 1500, { cpu: 4, gpu: 4 });
    check(r.step === 0 && r.level > 0, `${who}: cool again, it comes back`, `${r.level} of ${r.of}; ${r.log}`);
    // A phone's own thermostat: every thing added warms it, and warm it is slower.
    await reset(t);
    await t.page.evaluate(() => { window.__warm = 0; });
    r = await sim(t, 3600, { cpu: 5, gpu: 6, heat: '(window.__warm += (level / 8 - window.__warm) / (60 * 90), 1 + Math.max(0, window.__warm - 0.3) * 2.6)' });
    check(r.changes <= 16 && r.turns <= 6, `${who}: an hour on a phone that warms with every addition does not see-saw`, `${r.changes} changes, ${r.turns} turns, ${(r.long * 100).toFixed(1)}% long frames; ${r.log}`);

    for (const [exact, most] of [[true, 0], [false, 40]]) {
      await reset(t);
      await t.page.evaluate((e) => { const M = window.__game.game.gov.meter; M.was ??= M.ext; M.ext = e ? M.was ?? {} : null; }, exact);
      r = await sim(t, 900, { cpu: 7.5, gpu: 3, jag: 3.1, beat: 1000 / 120 });
      check(r.changes <= most && r.step <= 1, `${who}: a processor that cannot keep up does not make the picture swing (${exact ? 'with' : 'without'} the card's stopwatch)`, `${r.changes} changes in 15 minutes; ${r.reason}; ${r.log.slice(0, 200)}`);
    }
    if (mobile) {
      await t.page.evaluate(() => { const M = window.__game.game.gov.meter; M.ext = M.was ?? {}; });
      await reset(t); await sim(t, 58, { cpu: 4, gpu: 2.5 });
      const had = await t.page.evaluate(() => window.__game.game.gov.extras.level);
      r = await sim(t, 20, { cpu: 34, gpu: 2.5 });
      check(had > 0 && r.level === had, `${who}: extra pixels are not taken back for a processor that is late`, `${had}, ${r.level}; ${r.reason}`);
    }
    await t.page.evaluate(() => { const M = window.__game.game.gov.meter; M.ext = M.was; });

    // Other programs: one frame in ten late all the time, and now and then two seconds in which most are.
    const others = '(n % 10 === 3 ? 1 : 0) + (s % 90 > 88 && n % 3 ? 1.5 : 0)';
    await t.page.evaluate(() => { const M = window.__game.game.gov.meter; M.was ??= M.ext; M.ext = M.was ?? {}; });
    await reset(t);
    r = await sim(t, 1500, { cpu: 4, gpu: 2, others });
    check(r.level > 0 && r.low === 0 && r.turns <= 6, `${who}: other programs making frames late do not keep the picture plain, nor soften it`, `${r.level} of ${r.of}, step ${r.low}; ${r.log}; ${r.reason}`);
    await reset(t);
    r = await sim(t, 12, { cpu: 4, gpu: 45, others: 's * 0.2' });
    check(r.low > 4 && !/not the picture/.test(r.reason), `${who}: a graphics card far over its time is eased on past four steps`, `${r.log}; ${r.reason}`);

    await reset(t);
    const liar = q === 'low' ? 'shadows' : 'mirrors';
    r = await sim(t, 3600, { cpu: 4, gpu: q === 'low' ? 6.6 : 5.6, liar });
    check(r.turns <= 5, `${who}: ${liar} costing far more than it should are not tried for ever`, `${r.changes} changes, ${(r.long * 100).toFixed(1)}% long; ${r.log}; bars ${r.bars}`);

    await reset(t);
    r = await sim(t, 1200, { cpu: 4.5, gpu: 6.3, beat: 1000 / 120 });
    check(r.long < 0.03 && r.pace < 9, `${who}: 120 frames a second are kept`, `level ${r.level}, ${(r.long * 100).toFixed(1)}% long, pace ${r.pace.toFixed(1)}; ${r.log}`);

    await reset(t);
    await sim(t, 600, { cpu: 3, gpu: 3 });
    const pick = await t.page.evaluate((q) => { const V = window.__game.game.gov; V.forced = false; const was = V.extras.level; V.setPick(q); return [was, V.extras.level, V.enabled]; }, q);
    r = await sim(t, 600, { cpu: 3, gpu: 3 });
    check(pick[0] > 0 && pick[1] === 0 && r.top === 0, `${who}: a preset picked in the menu takes it all away and gets nothing`, `${pick}`);
    await t.page.evaluate(() => { window.__game.game.gov.setPick('auto'); });
    const opt = await t.page.evaluate(async () => { const { gfx } = await import('/src/core/gfx.ts'); gfx.half = true; window.__game.game.gov.apply(); return 1; });
    r = await sim(t, 600, { cpu: 3, gpu: 3 });
    check(opt && r.top === 0, `${who}: nothing is added over an option the player turned down`);
    await t.page.evaluate(async () => { const { gfx } = await import('/src/core/gfx.ts'); gfx.half = false; });

    if (mobile) {
      await reset(t);
      const mb = await t.page.evaluate(() => { const V = window.__game.game.gov; const was = V.choice.hints.mem; V.choice.hints.mem = 4; return [was, V.memory, V.extras.mb(0), V.extras.mb(V.extras.rungs.length)].map((x) => Math.round(x ?? 0)); });
      r = await sim(t, 900, { cpu: 3, gpu: 3 });
      check(await t.page.evaluate(() => { const V = window.__game.game.gov; return V.extras.level === 0 || V.extras.mb() <= V.memory; }), `${who}: with 4 GB what is added stays inside the memory allowed`, `level ${r.level} of ${r.of}; allowed ${mb[1]} MB, plain ${mb[2]}, all ${mb[3]}`);
      await t.page.evaluate(() => { window.__game.game.gov.choice.hints.mem = 8; });
    }
    await reset(t);
    await sim(t, 300, { cpu: 3, gpu: 3 });
    await t.page.evaluate(() => { window.__game.game.renderer.domElement.dispatchEvent(new Event('webglcontextlost', { cancelable: true })); });
    r = await sim(t, 900, { cpu: 3, gpu: 3 });
    check(r.top === 0, `${who}: after the graphics card was taken away nothing more is added`);
    check(!t.errors.length, `${who}: no page errors`, t.errors.join(' | ').slice(0, 300));
    await t.close();
  }
  // The next visit, for real: what was held comes back behind the title card, without being waited for.
  const t = await boot({ query: 'net=0', mobile: true, start: false });
  await t.page.waitForTimeout(500);
  const key = await t.page.evaluate(async () => { const s = await import('/src/game/save.ts'), V = window.__game.game.gov; const n = s.readGfx(); s.writeGfx({ ...(n ?? { gpu: V.gpu, score: 4, n: 2, when: Date.now() }), n: 5, up: undefined, town: { q: window.__game.game.quality.name, step: 2, gain: 0, cpu: 5, gpu: 5, px: 1 } }); return V.enabled; });
  await t.page.goto(t.url); await ready(t);
  const st = await t.page.evaluate(() => { const V = window.__game.game.gov; return [V.choice.notch, V.reason]; });
  check(key && st[0] === 2, 'a visit starts at the steps the last one settled on', String(st));
  check(!t.errors.length, 'no page errors', t.errors.join(' | ').slice(0, 300));
  await t.close();
  // The second visit, when the measurement may be taken once more: what the first found out in the town must not be lost.
  for (const [who, mobile, n, score, town, more, want] of [
    ['a phone\'s second visit starts one preset higher', true, 2, 40, { q: 'low', step: 0, gain: 4 }, { up: 'medium' }, { q: 'medium', raised: true }],
    ['a computer\'s second visit starts one preset higher', false, 1, 10, { q: 'medium', step: 0, gain: 4 }, { up: 'high' }, { q: 'high', raised: true }],
    ['a phone\'s second visit keeps what the first held, and the bar', true, 2, 60, { q: 'low', step: 0, gain: 4 }, { upBar: 1 }, { known: 4, upBar: true }],
    ['a computer\'s second visit keeps what the first held, and the bar', false, 1, 10, { q: 'medium', step: 0, gain: 3 }, { upBar: 1 }, { known: 3, upBar: true }],
    ['a visit that held the full picture is not begun softer', false, 5, 12, { q: 'medium', step: 0, gain: 2 }, {}, { q: 'medium', notch: 0 }],
  ]) {
    const v = await boot({ query: 'net=0', mobile, start: false });
    await v.page.evaluate(async ([n, score, town, more]) => {
      const s = await import('/src/game/save.ts'), V = window.__game.game.gov; V.enabled = false; V.test = null;
      s.writeGfx({ gpu: V.gpu, score, n, when: Date.now(), town: { cpu: 5, gpu: 5, px: 1, ...town }, ...more, ...(more.upBar ? { upBar: Date.now() } : {}) });
    }, [n, score, town, more]);
    await v.page.goto(v.url); await ready(v);
    const got = await v.page.evaluate(async () => { const s = await import('/src/game/save.ts'), V = window.__game.game.gov, n = s.readGfx(); return { q: window.__game.game.quality.name, raised: !!V.choice.raised, known: V.known, notch: V.choice.notch, upBar: !!n?.upBar, n: n?.n, why: V.choice.why }; });
    // (The new measurement may itself come out better: then it is another preset, and what was held on the one below does not count.)
    const ok = Object.entries(want).every(([k, w]) => got[k] === w || (k === 'known' && got.q !== town.q));
    check(ok, who, JSON.stringify(got));
    await v.close();
  }
} else await real();

async function real() {
  // `load`: ms the graphics card is kept busy a frame with nothing anyone sees; the processor is slowed by the browser itself.
  process.env.PW_VSYNC ??= '1';
  const extra = process.argv.find((a) => a.startsWith('--query='))?.slice(8) ?? '';
  for (const [q, mobile] of [['low', true], ['low', false], ['medium', false]].filter((_, i) => !process.argv.includes('--case') || i === +process.argv[process.argv.indexOf('--case') + 1])) {
    const t = await boot({ query: `net=0&q=auto&from=${q}${extra ? '&' + extra : ''}`, mobile, start: false, dist: process.argv.includes('--dist'), root: process.env.DIST_ROOT });
    // (This browser's screen shows 120 a second. All but one case are given 60, like most: a frame then has twice the time.)
    if (q !== 'low' || mobile) await t.page.evaluate(() => { const raf = window.requestAnimationFrame.bind(window); let at = 0; window.requestAnimationFrame = (f) => raf(function go(t) { if (t - at < 12 && t !== at) raf(go); else { at = t; f(t); } }); });
    const cdp = await t.page.context().newCDPSession(t.page);
    await t.page.evaluate(() => {
      const G = window.__game.game, gl = G.renderer.getContext(), V = G.gov, M = V.meter, close = M.close.bind(M);
      const sh = (k, s) => { const x = gl.createShader(k); gl.shaderSource(x, '#version 300 es\nprecision highp float;' + s); gl.compileShader(x); return x; };
      const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, 'void main(){vec2 v=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(v,0,1);}'));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'uniform int n;out vec4 o;void main(){float a=gl_FragCoord.x;for(int i=0;i<n;i++)a=sin(a*1.7+gl_FragCoord.y)+cos(a);o=vec4(a);}')); gl.linkProgram(p);
      const n = gl.getUniformLocation(p, 'n'), fb = gl.createFramebuffer(), tx = gl.createTexture(), va = gl.createVertexArray();
      gl.bindTexture(gl.TEXTURE_2D, tx); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 512, 512); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0); G.renderer.resetState();
      const L = window.__load = { n: 0, r0: G.renderRatio, frames: [], from: performance.now() };
      M.close = (ms, d) => {
        if (L.n > 0) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.useProgram(p); gl.bindVertexArray(va); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.STENCIL_TEST); gl.colorMask(true, true, true, true); gl.viewport(0, 0, 512, 512); gl.uniform1i(n, Math.ceil(L.n * (G.renderRatio / L.r0) ** 2)); /* as a slow card is: by the pixel */ gl.drawArrays(gl.TRIANGLES, 0, 3); G.renderer.resetState(); }
        close(ms, d);
      };
      let last = 0; const f = (t) => { if (last) L.frames.push([t, t - last, V.extras.level, V.step]); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f);
    });
    const report = (name) => t.page.evaluate((name) => {
      const L = window.__load, V = window.__game.game.gov, by = new Map(), out = [], pc = (a, s) => a[Math.min(a.length - 1, Math.floor(a.length * s))];
      for (const [, d, l, s] of L.frames) { const k = s ? `step ${s}` : `extra ${l}`; (by.get(k) ?? by.set(k, []).get(k)).push(d); }
      out.push(`-- ${name}: now ${V.step ? 'step ' + V.step : 'extra ' + V.extras.level + ' of ' + V.extras.rungs.length}, cpu ${V.meter.cpu.toFixed(1)} gpu ${V.meter.gpu.toFixed(1)}, ratio ${window.__game.game.renderRatio.toFixed(2)}, ${V.reason}`);
      for (const [k, a] of by) { a.sort((x, y) => x - y); if (a.length > 20) out.push(`   ${k}: ${a.length} frames, median ${pc(a, .5).toFixed(1)}, p95 ${pc(a, .95).toFixed(1)}, p99 ${pc(a, .99).toFixed(1)}, longest ${a[a.length - 1].toFixed(0)}`); }
      for (const e of V.log.filter((e) => e.t * 1000 >= L.from).slice(0, 24)) { const w = L.frames.filter(([t]) => t > e.t * 1000 - 60 && t < e.t * 1000 + 1500).map((x) => x[1]); out.push(`   ${(e.t - L.from / 1000).toFixed(0)}s ${e.from}>${e.to} longest frame in the second and a half after ${Math.max(0, ...w).toFixed(0)} ms; ${e.why}`); }
      L.frames = []; L.from = performance.now();
      return { text: out.join('\n'), level: V.extras.level, of: V.extras.rungs.length, step: V.step };
    }, name);
    const wait = (s) => t.page.waitForTimeout(s * 1000);
    console.log(`== ${q}, ${mobile ? 'phone' : 'computer'}`);
    await t.page.waitForFunction(() => window.__game.game.gov.looked, null, { timeout: 20000 }).catch(() => undefined);
    console.log('   opening test: ' + JSON.stringify(await t.page.evaluate(() => window.__game.game.gov.looked)));
    await t.page.evaluate(() => { window.__game.start(); window.__game.setTime(13); window.__game.teleport(0, 655, 0); }); // the end of the pier: a quiet place, so that this laptop has room to spare
    await wait(mobile ? 260 : 130); let r = await report('left alone'); console.log(r.text); const top = r.level;
    check(top > 0, 'left alone, more is added', `${top} of ${r.of}`);
    await t.page.evaluate(async () => { const L = window.__load, V = window.__game.game.gov, g = V.meter.gpu; for (L.n = 100; L.n < 60000; L.n = Math.ceil(L.n * 1.2)) { V.meter.clear(); await new Promise((r) => setTimeout(r, 350)); if (V.meter.gpu > g + 13) break; } });
    await wait(25); r = await report('the graphics card made slow'); console.log(r.text); check(r.level < top, 'the graphics card made slow: it goes', `${top} > ${r.level}, step ${r.step}`);
    await t.page.evaluate(() => { window.__load.n = 0; });
    await wait(mobile ? 260 : 150); r = await report('let go'); console.log(r.text); const again = r.level; check(r.step === 0 && again >= 1, 'let go: it comes back', `${again} of ${r.of}, step ${r.step}`);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 5 });
    await wait(30); r = await report('the processor made slow'); console.log(r.text); 
    // Extra pixels ask nothing of the processor, so those may stay; whatever does ask must be gone.
    const heavy = await t.page.evaluate((n) => window.__game.game.gov.extras.rungs.slice(0, n).filter((x) => x.cpu >= 1.03).map((x) => x.name), r.level);
    check(!heavy.length, 'the processor made slow: what asks more of it goes', `${again} > ${r.level}, step ${r.step} ${heavy}`);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    check(!t.errors.length, 'no page errors', t.errors.join(' | ').slice(0, 300));
    await t.close();
  }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
