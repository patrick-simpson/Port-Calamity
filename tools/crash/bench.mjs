// The crash bench: what a crash costs a car, in numbers, saved from the game as it was before the damage work began.
//
//   node tools/crash/bench.mjs            run every scene and compare with tools/crash/bench-baseline.json (PASS or FAIL)
//   node tools/crash/bench.mjs --save     run every scene and write the baseline (only ever from code whose numbers are the
//                                         ones to keep: the owner's rule of Dec 22 is that damage stays exactly as forgiving
//                                         as it was, so the saved file is from commit c979499 and is not to be re-saved
//                                         after a change to the damage itself)
//   node tools/crash/bench.mjs --out f.json   also write what this run found
//   node tools/crash/bench.mjs --only phone   one page only: desktop or phone
//   node tools/crash/bench.mjs --real     as if REAL_CARS were on (src/ent/vehicleSpecs.ts; the page is served that line changed, the file is not)
//
// The scenes are run twice, on the desktop page and on the phones' preset (q=low), against the same saved numbers: a crash
// must cost the same on both. (They once came apart: phones skipped the lost bumpers, and with them the random numbers those
// use up, so another tyre burst in the next hit.)
//
// Every scene is fresh (its own walls, its own cars, the effects' random numbers set to the same start), because a
// leftover wall or a different random start once gave a wrong answer. Only the vehicle step (Vehicles.update(dt)) is run,
// with every other car taken off the street first: traffic would otherwise use up the effects' random numbers (which pick
// the tyre that bursts) in a different order each start. Nothing is drawn between steps, so the cost is the laptop's
// processor, not its graphics card.
//
// What is compared, to four places: health left, the four zones, glass, lamps, tyres, bumpers, doors, bonnet, the wheel
// that came off, power(), grip(), severity(), the speed at the end and soon after the hit, and the impact events (how many
// and how hard). Drawn-only marks (carDamage.ts `ex`) are not in it on purpose: nothing that drives the car may read them.
//
// Scenes: a wall head on at 5 to 60 mph at several frame rates; every kind of car into a wall; glancing blows; an offset
// hit and an inside corner (a second wall inside the 0.2 s window); lamp posts and solid posts; car into car at several
// angles and weights; drops; a scrape; six hits in a row.

import fs from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const HERE = path.join(ROOT, 'tools', 'crash');
const BASE = path.join(HERE, 'bench-baseline.json');
const SAVE = process.argv.includes('--save');
const REAL = process.argv.includes('--real');
const outAt = process.argv.indexOf('--out');
const OUT = outAt > 0 ? process.argv[outAt + 1] : '';
const onlyAt = process.argv.indexOf('--only');
const PAGES = [['desktop', 'high'], ['phone', 'low']].filter(([n]) => onlyAt > 0 ? n === process.argv[onlyAt + 1] : !SAVE || n === 'desktop');
if (!PAGES.length) { console.log('--only desktop or --only phone'); process.exit(1); }

/** Runs in the page: every scene, and what each cost. */
const SCENES = async () => {
  const H = window.__game, G = H.game, V = G.vehicles;
  const plan = await import('/src/world/plan.ts');
  const MPH = 0.44704, out = {};
  const mps = (m) => m * MPH, r4 = (v) => Math.round(v * 1e4) / 1e4;
  const ev = []; let rec = false, tick = 0, first = -1;
  G.on('impact', (e) => { if (rec) { if (first < 0) first = tick; ev.push([e.vehicle.id, e.other ? e.other.id : 0, r4(e.speed)]); } });

  // A fixed patch of open ground (found once by scanning for flat land with nothing built on it). The trees and posts the
  // world puts there differ from one start to the next, so every scene first lowers them out of reach.
  const spot = { x: 582, z: -1686, y: plan.groundAt(582, -1686), rad: 30 };
  const flatDev = (x, z, ext, g0) => { let dev = 0; for (let k = -ext; k <= ext; k += 6) for (let m = -ext; m <= ext; m += 6) dev = Math.max(dev, Math.abs(plan.groundAt(x + k, z + m) - g0)); return dev; };
  if (flatDev(spot.x, spot.z, 26, spot.y) > 0.08) { out.spot = null; return out; }
  const clearProps = () => G.col.forProps(spot.x, spot.z, 70, (p) => { p.h = -100; });
  out.spot = { x: spot.x, z: spot.z };

  // ── scene tools ──
  let made = [], dead = [];
  const mk = (kind, x, z, h) => {
    const c = V.spawn(kind, x, z, h); made.push(c);
    c.vx = 1e-4; V.update(1 / 60); V.update(1 / 60); V.update(1 / 60);
    c.vx = 0; c.vz = 0; return c;
  };
  const coast = (c) => { c.driver = 'ai'; c.ctl.accel = 0; c.ctl.steer = 0; c.ctl.handbrake = false; };
  const wall = (x0, z0, x1, z1, tall = 3) => { const b = G.col.addBox(x0, z0, x1, z1, spot.y + tall); dead.push(() => { b.y1 = -100; }); return b; };
  const post = (x, z, r, hard) => { const p = G.col.addProp(x, z, r, spot.y + 5, 'post', false); p.hard = hard; dead.push(() => { p.alive = false; }); return p; };
  const half = (kind) => { const p = V.spawn(kind, 0, 0, 0); const o = { hl: p.hl, hw: p.hw }; V.remove(p); return o; };
  const fresh = () => { for (const c of made) V.remove(c); made = []; for (const f of dead) f(); dead = []; };
  const snap = (c) => { const d = c.dmg; return {
    hp: r4(c.health), z: d ? Array.from(d.z, r4) : [0, 0, 0, 0], glass: d ? d.glass : 0, lamps: d ? d.lamps : 0, tyres: d ? d.tyres : 0,
    bumpF: d ? d.bumpF : 0, bumpR: d ? d.bumpR : 0, doorL: d ? d.doorL : 0, doorR: d ? d.doorR : 0, hood: d ? d.hood : 0, wheelOff: d ? d.wheelOff : 0,
    scrL: d ? r4(d.scrL) : 0, scrR: d ? r4(d.scrR) : 0, power: d ? r4(d.power()) : 1, grip: d ? r4(d.grip()) : 1, sev: d ? r4(d.severity()) : 0 }; };
  const spd = (c) => Math.hypot(c.vx, c.vz);
  // Run `secs` at `dt`; the speed of every car at the end and six ticks after its first impact.
  const run = (cars, dt, secs) => {
    ev.length = 0; rec = true; first = -1;
    const n = Math.round(secs / dt), hist = cars.map(() => []);
    for (let i = 0; i < n; i++) { tick = i; cars.forEach((c, k) => hist[k].push(spd(c))); V.update(dt); }
    rec = false; cars.forEach((c, k) => hist[k].push(spd(c)));
    return hist;
  };
  const scene = (name, fn) => { for (const c of V.list.slice()) V.remove(c); clearProps(); V.fxSeed = 777; fresh(); try { out[name] = fn(); } catch (e) { out[name] = { error: String(e && e.stack || e).slice(0, 300) }; } fresh(); };
  const report = (cars, hist, extra = {}) => ({
    ...extra, events: ev.map((e) => [cars.findIndex((c) => c.id === e[0]), cars.findIndex((c) => c.id === e[1]), e[2]]),
    cars: cars.map((c, k) => ({ ...snap(c), end: r4(hist[k][hist[k].length - 1]), soon: first < 0 ? -1 : r4(hist[k][Math.min(first + 6, hist[k].length - 1)]), px: r4(c.x), pz: r4(c.z), ph: r4(c.h) })),
  });
  const wx = spot.x + 10, wz = spot.z;

  // ── a wall head on, and at an angle ──
  const wallHit = (kind, mph, dt, headDeg = 0, off = 0) => {
    wall(wx, wz - 22, wx + 1, wz + 22);
    const { hl } = half(kind), h = 1.5708 - headDeg * Math.PI / 180;
    const c = mk(kind, wx - hl - 0.3 - (headDeg ? 2 : 0), wz + off, h);
    const v = mps(mph); c.vx = Math.sin(h) * v; c.vz = Math.cos(h) * v; c.asleep = false; coast(c); V.fxSeed = 777;
    const hist = run([c], dt, 0.8);
    return report([c], hist, { kind, mph, fps: Math.round(1 / dt), headDeg });
  };
  for (const m of [5, 6, 8, 10, 15, 20, 30, 45, 60]) scene(`wall sedan ${m} 120fps`, () => wallHit('sedan', m, 1 / 120));
  for (const f of [60, 240]) for (const m of [20, 30, 45, 60]) scene(`wall sedan ${m} ${f}fps`, () => wallHit('sedan', m, 1 / f));
  for (const k of ['hatch', 'pickup', 'bus', 'cmax', 'bolt', 'f150', 'outback', 'rav4', 'sports', 'coupe', 'muscle', 'van', 'taxi', 'cruiser', 'tow'])
    for (const m of [20, 45]) scene(`wall ${k} ${m}`, () => wallHit(k, m, 1 / 120));
  for (const deg of [3, 10, 30, 60]) for (const m of [30, 60]) scene(`glance ${deg}deg ${m}`, () => wallHit('sedan', m, 1 / 120, deg));
  for (const off of [0.6, 0.9]) scene(`wall offset ${off} 30`, () => wallHit('sedan', 30, 1 / 120, 0, off));
  for (const [kind, deg] of [['sedan', 20], ['bus', 15], ['f150', 25]]) scene(`glance ${kind} ${deg}deg 45`, () => wallHit(kind, 45, 1 / 120, deg));

  // ── an inside corner: the second wall comes inside the 0.2 s window ──
  for (const m of [15, 30, 45]) scene(`inside corner ${m}`, () => {
    const x0 = spot.x - 1, z0 = spot.z + 9;
    wall(x0 + 10, z0 - 6, x0 + 11, z0 + 8); wall(x0 - 6, z0 + 8, x0 + 11, z0 + 9);
    const c = mk('sedan', x0 + 3, z0 + 1, 0.7853), v = mps(m); c.vx = Math.sin(0.7853) * v; c.vz = Math.cos(0.7853) * v; c.asleep = false; coast(c); V.fxSeed = 777;
    return report([c], run([c], 1 / 120, 1.0), { mph: m });
  });
  for (const k of ['sedan', 'bus', 'cmax']) scene(`inside corner head ${k}`, () => {
    // straight into the one wall with the other close beside: the second wall touches the flank
    const x0 = spot.x + 6, z0 = spot.z - 10, { hl, hw } = half(k);
    wall(x0, z0 - 6, x0 + 1, z0 + 6); wall(x0 - 14, z0 + hw + 0.7, x0, z0 + hw + 1.7);
    const c = mk(k, x0 - hl - 0.4, z0 + 0.3, 1.5708 - 0.18), v = mps(30); c.vx = Math.sin(c.h) * v; c.vz = Math.cos(c.h) * v; c.asleep = false; coast(c); V.fxSeed = 777;
    return report([c], run([c], 1 / 120, 0.8), { mph: 30 });
  });

  // ── posts ──
  const postHit = (kind, mph, r, hard, lateral = 0) => {
    const px = spot.x - 14, pz = spot.z, p = post(px, pz, r, hard), { hl } = half(kind);
    const c = mk(kind, px - hl - 0.3 - r, pz + lateral, 1.5708); c.vx = mps(mph); c.asleep = false; coast(c); V.fxSeed = 777;
    const hist = run([c], 1 / 120, 0.6);
    return report([c], hist, { kind, mph, r, hard, broke: !p.alive });
  };
  for (const m of [10, 15, 18, 20, 20.4, 20.6, 20.8, 21, 22, 25, 30, 45, 60]) scene(`lamp sedan ${m}`, () => postHit('sedan', m, 0.15, true));
  for (const [k, ms] of [['hatch', [18, 20, 25, 30]], ['bus', [6, 8, 10, 20]], ['f150', [15, 25]], ['rav4', [15, 25]], ['bolt', [15, 25]]]) for (const m of ms) scene(`lamp ${k} ${m}`, () => postHit(k, m, 0.15, true));
  for (const m of [10, 20, 30, 45, 60]) scene(`solid sedan ${m}`, () => postHit('sedan', m, 0.3, false));
  for (const m of [30, 45]) scene(`solid offset sedan ${m}`, () => postHit('sedan', m, 0.3, false, 0.7));

  // ── car into car ──
  const carHit = (kA, kB, mph, mode, dt = 1 / 120, lat = 0) => {
    const bx = spot.x - 6, bz = spot.z + 12, A = half(kA), B = half(kB);
    let b, a;
    if (mode === 'front-rear' || mode === 'offset-rear') { b = mk(kB, bx, bz, 1.5708); a = mk(kA, bx - B.hl - A.hl - 0.3, bz + (mode === 'offset-rear' ? lat : 0), 1.5708); }
    else if (mode === 'front-side') { b = mk(kB, bx, bz, 0); a = mk(kA, bx - B.hw - A.hl - 0.3, bz + lat, 1.5708); }
    else { b = mk(kB, bx, bz, -1.5708); a = mk(kA, bx - B.hl - A.hl - 0.3, bz, 1.5708); }
    a.vx = mps(mph); a.asleep = false; coast(a); V.fxSeed = 777;
    return report([a, b], run([a, b], dt, 0.6), { kA, kB, mph, mode });
  };
  for (const m of [10, 20, 30, 45]) { scene(`car rear ${m}`, () => carHit('sedan', 'sedan', m, 'front-rear')); scene(`car tbone ${m}`, () => carHit('sedan', 'sedan', m, 'front-side')); }
  for (const m of [20, 30, 45]) scene(`car offset ${m}`, () => carHit('sedan', 'sedan', m, 'offset-rear', 1 / 120, 0.9));
  for (const m of [20, 30]) scene(`car head-on ${m}`, () => carHit('sedan', 'sedan', m, 'head-on'));
  for (const m of [20, 30, 45]) for (const [a, b] of [['hatch', 'pickup'], ['hatch', 'bus'], ['pickup', 'hatch'], ['bus', 'hatch'], ['bolt', 'f150'], ['rav4', 'outback'], ['cmax', 'bolt']]) scene(`car ${a}>${b} ${m}`, () => carHit(a, b, m, 'front-rear'));
  scene('car hatch>bus tbone 30', () => carHit('hatch', 'bus', 30, 'front-side'));
  scene('car f150>cmax tbone 30', () => carHit('f150', 'cmax', 30, 'front-side'));
  for (const f of [60, 240]) { scene(`car rear 30 ${f}fps`, () => carHit('sedan', 'sedan', 30, 'front-rear', 1 / f)); scene(`car tbone 30 ${f}fps`, () => carHit('sedan', 'sedan', 30, 'front-side', 1 / f)); }

  // ── drops ──
  const drop = (hM, kind, fwd = 0, pitch = 0) => {
    const c = mk(kind, spot.x - 6, spot.z - 12, 1.5708);
    c.y = c.yF = c.yR = spot.y + hM; c.yF += pitch; c.yR -= pitch; c.vy = c.vyF = c.vyR = 0; c.vx = mps(fwd); c.asleep = false; c.onGround = c.onF = c.onR = false; V.fxSeed = 777;
    return report([c], run([c], 1 / 120, hM > 12 ? 2.6 : 1.4), { kind, hM, fwd });
  };
  for (const h of [0.5, 1, 2, 3, 4, 6, 8, 12, 20]) scene(`drop sedan ${h}`, () => drop(h, 'sedan'));
  for (const k of ['bus', 'f150', 'bolt']) scene(`drop ${k} 8`, () => drop(8, k));
  scene('drop sedan 6 nose', () => drop(6, 'sedan', 20, 0.5));
  scene('drop sedan 6 tail', () => drop(6, 'sedan', 20, -0.5));

  // ── a scrape along a wall ──
  const scrape = (mph, deg, kind = 'sedan') => {
    wall(wx, wz - 40, wx + 1, wz + 40); const c = mk(kind, wx - 1.2, wz - 15, deg * Math.PI / 180), h = c.h, v = mps(mph);
    c.x = wx - half(kind).hw - 0.3; c.vx = Math.sin(h) * v; c.vz = Math.cos(h) * v; c.asleep = false; coast(c); V.fxSeed = 777;
    return report([c], run([c], 1 / 120, 0.6), { mph, deg });
  };
  for (const [m, d] of [[30, 2], [30, 5], [60, 2], [60, 5], [60, 8], [60, 15]]) scene(`scrape ${m} ${d}`, () => scrape(m, d));

  // ── six hits in a row ──
  scene('six hits 25', () => {
    wall(wx, wz - 22, wx + 1, wz + 22);
    const { hl } = half('sedan'), c = mk('sedan', wx - hl - 0.3, wz, 1.5708), rows = []; V.fxSeed = 777;
    for (let k = 0; k < 6; k++) { c.x = wx - hl - 0.3; c.z = wz; c.h = 1.5708; c.vx = mps(25); c.vz = 0; c.yawRate = 0; c.hitT = 0; c.asleep = false; coast(c); const h = run([c], 1 / 120, 0.35); rows.push(report([c], h, { hit: k + 1 })); }
    return rows;
  });
  scene('six hits 45 bus', () => {
    wall(wx, wz - 22, wx + 1, wz + 22);
    const { hl } = half('bus'), c = mk('bus', wx - hl - 0.3, wz, 1.5708), rows = []; V.fxSeed = 777;
    for (let k = 0; k < 6; k++) { c.x = wx - hl - 0.3; c.z = wz; c.h = 1.5708; c.vx = mps(45); c.vz = 0; c.yawRate = 0; c.hitT = 0; c.asleep = false; coast(c); const h = run([c], 1 / 120, 0.35); rows.push(report([c], h, { hit: k + 1 })); }
    return rows;
  });
  return out;
};
const runs = {};
for (const [page, quality] of PAGES) {
  const t = await boot({ start: false, wait: !REAL, query: 'net=0&stage=4&road=dry&season=summer&xmas=0&q=' + quality, width: 640, height: 360 });
  if (REAL) {
    let on = false;
    await t.page.route('**/src/ent/vehicleSpecs.ts*', async (q) => { const res = await q.fetch(), was = await res.text(), now = was.replace(/REAL_CARS(: boolean)? = false/, 'REAL_CARS = true'); on = now !== was; await q.fulfill({ response: res, body: now }); });
    await t.page.goto(t.url, { waitUntil: 'load' });
    await t.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 180000 });
    if (!on) { console.log('FAIL  the REAL_CARS switch was not found'); process.exit(1); }
  }
  await t.page.evaluate(() => { window.__game.start(); window.__game.freeze(true); window.__game.step(2); });
  await t.game((g) => { g.setTime(13); g.setWeather('clear'); g.teleport(-30, 285, 1.57); g.step(30); });
  const low = await t.page.evaluate(() => window.__game.game.quality.name === 'low');
  runs[page] = await t.page.evaluate(SCENES);
  await t.close();
  if (low !== (page === 'phone')) { console.log(`FAIL  the ${page} page came up on the wrong preset`); process.exit(1); }
  if (!runs[page].spot) { console.log('FAIL  no flat open ground found'); process.exit(1); }
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify(runs, null, 1));
if (SAVE) { const R = runs.desktop; fs.writeFileSync(BASE, JSON.stringify(R, null, 1)); console.log(`saved ${Object.keys(R).length - 1} scenes to ${path.relative(ROOT, BASE)}`); process.exit(0); }

const base = JSON.parse(fs.readFileSync(BASE, 'utf8'));
let failed = 0, passed = 0;
// Speeds and places wobble in the fourth place from one start to the next even in code that has not changed (something in
// the step reads the real clock), so those four may differ by a hair; health, zones, parts, power and grip may not at all.
const LOOSE = new Set(['end', 'soon', 'px', 'pz', 'ph']), HAIR = 0.003;
// Paint worn off a flank by scraping (scrL, scrR) is only a picture: no health, zone, power, grip or part reads it (owner, Dec 22, "scrapes"
// are kept as looks). Dec 28 it is worn by the distance dragged instead of by the number of steps, so the saved amounts no longer apply;
// they are still printed, and everything that drives the car is still compared exactly.
const DRAWN = new Set(['scrL', 'scrR']);
const diffs = (a, b, at = '') => {
  if (a === b) return [];
  if (DRAWN.has(at.split('.').pop())) return [];
  if (typeof a === 'number' && typeof b === 'number' && LOOSE.has(at.split('.').pop()) && Math.abs(a - b) <= HAIR) return [];
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return [`${at}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]), o = [];
  for (const k of keys) o.push(...diffs(a[k], b[k], at ? `${at}.${k}` : k));
  return o;
};
for (const [page, R] of Object.entries(runs)) {
let here = 0;
for (const name of Object.keys(base)) {
  if (name === 'spot') continue;
  const d = diffs(base[name], R[name], '');
  if (R[name]?.error) { failed++; here++; console.log(`FAIL  ${page}: ${name}  [error ${R[name].error}]`); continue; }
  if (d.length) { failed++; here++; console.log(`FAIL  ${page}: ${name}  [${d.slice(0, 4).join('; ')}${d.length > 4 ? `; and ${d.length - 4} more` : ''}]`); } else passed++;
}
for (const name of Object.keys(R)) if (!(name in base)) { failed++; here++; console.log(`FAIL  ${page}: ${name}  [not in the baseline]`); }
const same = JSON.stringify(base.spot) === JSON.stringify(R.spot);
if (!same) { failed++; here++; console.log(`FAIL  ${page}: the open ground moved: ${JSON.stringify(base.spot)} -> ${JSON.stringify(R.spot)}`); }
console.log(`${here ? 'FAIL' : 'PASS'}  ${page}: ${passed} of ${Object.keys(base).length - 1} scenes match the saved numbers`);
passed = 0;
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
