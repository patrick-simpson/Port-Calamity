// Pictures of one car kind in the game, always from the same cameras, for a before and an after side by side.
//   PW_GPU=low node tools/photo/cars.mjs <outdir> [--kind bolt] [--models <dir>] [--q high] [--only near,wet] [--w 1920 --h 1080]
// --kind           any kind, also one the streets do not have yet: f150, outback and rav4 can be photographed while their
//                  switch (REAL_CARS) is off. The game fetches their files when the first one stands there; while public/models
//                  has none, the pictures show the older kind each stands in for, and a NOTE says so.
// --models <dir>   files in that folder stand in for the same names in public/models (an older car, or a trial export), or join
//                  them where public/models has none: a trial f150.glb with its two pictures, and cars_far2.glb for --q low
// --room 1.3       the "near" cameras that much further back, for a car longer than the Bolt they were set up for
// --q low|medium|high
// --paint f1f2f0   the paint of every set but colors, in place of black (white shows a bad spot in the shading, black hides it)
// --steps 3       game steps after each camera move (more lets the screen reflections settle)
// --dist 1         the built game in dist/ (compressed models and texture sheets) in place of the source
// --build <dir>  the built game in <dir>/dist instead (tools/lead/verify.ps1 leaves one in scratch/verify)
// --cams <json>    also these cameras, saved as match_<name>.png: { "side": [[eye], [target], lens in mm] } in the car's own frame
//                  (x left, y up, z forward from the middle of the wheels), to set beside a render of the detailed car
// Sets (--only): near (six cameras, black), close (lamp, tail, wheel, cabin, grille, badge), street, far, pop (the same
// camera just inside and outside each switch of level), night, wet, winter, crash, driver (at the wheel, and
// what the driver sees, ahead, to both sides and down), colors (white, orange, black), gaps (where a car can be open: from behind, over the roof's back
// edge, low from behind, from the front and past the wheels; white, black, orange), gapsstreet (low from behind and from
// the front at the street level; small in the picture, so give --w 3840 --h 2160), flakes (light snow, front and grille), december (snow and the
// town's Christmas). crash ends with the wreck repaired and then resprayed.
import fs from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const a = process.argv.slice(2), out = path.resolve(a[0]), opt = {};
for (let i = 1; i < a.length; i++) { const k = a[i].replace(/^--/, ''); opt[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : '1'; }
const kind = opt.kind ?? 'bolt', only = opt.only ? opt.only.split(',') : null, want = (n) => !only || only.includes(n);
fs.mkdirSync(out, { recursive: true });
const BLACK = opt.paint ? parseInt(opt.paint, 16) : 0x0b0c0e, WHITE = 0xf1f2f0, ORANGE = 0xd9581c;
// A straight, open bit of kerbside road; the car faces +z (h = 0) unless a set says otherwise.
const X = +(opt.x ?? -30), Z = +(opt.z ?? 60), H = +(opt.head ?? 0.0);

const laid = opt.models ? fs.readdirSync(opt.models) : [], MODELS = path.join(ROOT, 'public', 'models');
const there = (f) => laid.includes(f) || fs.existsSync(path.join(MODELS, f));
// The real cars that came late: which older kind stands in for each until its own file is there.
const BASE = { f150: 'pickup', outback: 'sedan', rav4: 'cmax' }[kind], LOW = opt.q === 'low';
const own = !BASE || (there(kind + '.glb') && (!LOW || there('cars_far2.glb')));
if (!own) console.log(`NOTE no ${there(kind + '.glb') ? 'cars_far2.glb' : kind + '.glb'} yet: these pictures show the ${BASE} in its place`);

async function open(query) {
  const t = await boot({ start: false, wait: false, dist: !!(opt.dist || opt.build), root: opt.build, width: +(opt.w ?? 1920), height: +(opt.h ?? 1080), query: `net=0&save=0&${/xmas=/.test(query) ? '' : 'xmas=0&'}stage=4&${query}${opt.q ? '&q=' + opt.q : ''}${laid.length ? '&have=' + laid.join(',') : ''}${opt.query ? '&' + opt.query : ''}` });
  if (opt.models) {
    for (const f of laid) await t.page.route(`**/models/${f}*`, (r) => r.fulfill({ path: path.join(opt.models, f), contentType: f.endsWith('.glb') ? 'model/gltf-binary' : 'image/webp' }));
    t.errors.length = 0;
    await t.page.goto(t.url, { waitUntil: 'load' });
  }
  await t.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 180000 });
  await t.page.evaluate(() => { window.__game.start(); window.__game.freeze(true); window.__game.step(2); });
  await t.game((g, [x, z]) => { g.setTime(13); g.setWeather('clear'); g.teleport(x - 14, z - 30, 0); g.step(30); }, [X, Z]);
  // The cars' reflection of the street was taken where the player stood when the first frames ran, here or a street away,
  // and is good for four seconds: have it taken again now, or the first pictures differ from one run to the next.
  await t.game((g) => { g.game.vehicles.envWait = 0; g.step(12); });
  // Traffic off the set: everything already here goes.
  await t.game((g, [x, z]) => { for (const v of [...g.game.vehicles.list]) if (Math.hypot(v.x - x, v.z - z) < 130) g.game.vehicles.remove(v); }, [X, Z]);
  // Nobody walks through the picture; the player may still sit at the wheel.
  await t.game((g) => { const me = g.game.player.person ?? g.game.player.body; for (const p of g.game.people.list) if (p !== me && !p.occupant) Object.defineProperty(p, 'visible', { get: () => false, set() {}, configurable: true }); });
  // A late kind's files are fetched when one is first wanted, so want it.
  await t.game((g, k) => { g.game.vehicles.batch(k); g.step(2); }, kind);
  // Wait for the kind's own file (three levels) or, on phones, the far file.
  await t.page.waitForFunction((k) => { const v = window.__game.game.vehicles, q = window.__game.game.quality.name; const s = v.assets?.get(k); return s && (q === 'low' || s.lods.length === 3); }, own ? kind : BASE, { timeout: 120000, polling: 500 }).catch(() => console.log('NOTE the kind never arrived'));
  await t.page.waitForTimeout(2500);
  // The picture only: no cards, map or keys.
  await t.page.addStyleTag({ content: 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important; }' });
  return t;
}
const T = {};
async function car(t, color, h = H, x = X, z = Z) {
  return t.game((g, [k, x, z, h, c]) => {
    const vs = g.game.vehicles;
    for (const v of [...vs.list]) if (Math.hypot(v.x - x, v.z - z) < 130) vs.remove(v);
    const v = vs.spawn(k, x, z, h, c); v.color = c; v.dirt = 0.05; window.__car = v; g.step(20);
    return [v.x, v.y, v.z, v.h];
  }, [kind, x, z, h, color]);
}
// A camera given in the car's own frame: x left, y up, z forward.
async function snap(t, name, eye, at, zoom = 1) {
  await t.game((g, [e, a, n]) => {
    const v = window.__car, s = Math.sin(v.h), c = Math.cos(v.h), w = (p) => [v.x + p[0] * c + p[2] * s, v.y + p[1], v.z - p[0] * s + p[2] * c];
    const list = g.game.vehicles.list; for (const o of [...list]) if (o !== v && !(window.__keep ?? []).includes(o) && Math.hypot(o.x - v.x, o.z - v.z) < 90) g.game.vehicles.remove(o);
    g.view(...w(e), ...w(a)); g.step(n);
  }, [eye, at, +(opt.steps ?? 3)]);
  // The middle half of the frame: what a player sees at that size, without the empty road round it.
  const W = +(opt.w ?? 1920), h = +(opt.h ?? 1080);
  await t.page.screenshot({ path: path.join(out, name + '.png'), clip: { x: W / 2 - W / 4 / zoom, y: h / 2 - h / 4 / zoom, width: W / 2 / zoom, height: h / 2 / zoom } });
}
const NEAR = { front34: [[2.9, 1.35, 4.6], [0.1, 0.72, 0.3]], front: [[0, 1.0, 6.2], [0, 0.72, 0]], side: [[6.6, 1.1, 0], [0, 0.78, 0]], rear34: [[-3.0, 1.5, -4.7], [0, 0.78, -0.3]], rear: [[0, 1.15, -6.0], [0, 0.8, 0]], high: [[3.2, 3.6, 4.2], [0, 0.7, 0]] };
const CLOSE = { lamp: [[1.6, 1.0, 3.1], [0.62, 0.78, 1.75]], tail: [[1.7, 1.1, -3.1], [0.6, 0.9, -1.8]], wheel: [[1.9, 0.55, 1.9], [0.8, 0.35, 1.3]], cabin: [[2.0, 1.5, 1.5], [0, 1.0, 0.1]], grille: [[0.7, 0.8, 3.4], [0.1, 0.6, 2.0]], badge: [[1.5, 1.2, 2.2], [0.8, 0.9, 1.1]], roof: [[1.6, 2.4, -2.2], [0, 1.4, -0.8]] };
// The F-150 is 1.3 m longer than the Bolt these were set up for: its own close views (game frame: x left, y up, z forward from the middle of the wheels).
if (kind === 'f150') Object.assign(CLOSE, { lamp: [[1.7, 1.15, 4.3], [0.66, 0.95, 2.5]], tail: [[2.0, 1.25, -4.6], [0.7, 1.05, -3.0]], wheel: [[2.2, 0.5, 3.5], [0.86, 0.4, 1.84]], cabin: [[2.3, 1.75, 1.7], [0, 1.3, 0.3]], grille: [[0.7, 0.95, 4.6], [0, 0.9, 2.75]], badge: [[1.0, 1.35, -4.7], [0, 1.1, -3.0]], roof: [[1.8, 3.0, -1.6], [0, 1.9, -0.8]] });
const GAPS = { chase: [[0, 2.6, -7.1], [0, 1.0, 0]], tail: [[-1.7, 1.7, -3.7], [-0.25, 1.3, -1.5]], roof: [[1.6, 2.4, -3.0], [0.1, 1.45, -1.2]], lowrear: [[1.7, 0.3, -4.2], [0, 0.5, -0.5]], lowfront: [[1.7, 0.3, 4.2], [0, 0.5, 0.5]], lowside: [[2.7, 0.3, 0.6], [-0.7, 0.35, -1.0]] };
const scale = (v, k) => [v[1].map((q, i) => q + (v[0][i] - q) * k), v[1]];
async function set(t, pre, views, k = 1, zoom = 1) { for (const n of Object.keys(views)) await snap(t, `${pre}_${n}`, ...scale(views[n], k), zoom); }

let errs = [];
let t = await open('season=summer&road=dry');
await car(t, BLACK);
if (want('near')) await set(t, 'near', NEAR, +(opt.room ?? 1));
if (want('close')) await set(t, 'close', CLOSE);
if (want('street')) await set(t, 'street', { front34: NEAR.front34, side: NEAR.side, rear34: NEAR.rear34 }, 3.1, 3);
if (want('far')) await set(t, 'far', { front34: [[5, 3, 70], [0, 0.7, 0]], rear34: [[-5, 3, -70], [0, 0.7, 0]] }, 1, 6);
if (want('pop')) for (const [n, d] of [['in', 12.6], ['out', 16.4]]) await snap(t, `pop_near_${n}`, [d * 0.5, 1.6, d * 0.85], [0, 0.7, 0]);
if (opt.cams) {
  const fov = await t.game((g) => g.game.camera.fov), wide = Math.tan(fov * Math.PI / 360) * +(opt.w ?? 1920) / +(opt.h ?? 1080);
  for (const [n, [eye, at, mm]] of Object.entries(JSON.parse(fs.readFileSync(opt.cams, 'utf8')))) await snap(t, 'match_' + n, eye, at, 0.5 * wide / (18 / mm));
}
if (want('driver')) {
  await t.game((g) => { const v = window.__car; g.teleport(v.x + 2, v.z, 0); g.step(5); g.drive(v.id); g.step(20); });
  // --drivers 1: also a small driver, and a tall one in a cap (look.height runs from 0.9 to 1.14 in the game)
  const people = opt.drivers ? [['', null], ['_small', { height: 0, hat: 0 }], ['_tall', { height: 255, hat: 1, hatColor: 2 }]] : [['', null]];
  for (const [nm, patch] of people) {
    if (patch) await t.game((g, pt) => { g.look(pt); g.step(12); }, patch);   // the game's own wardrobe call (boot.ts look)
    await set(t, 'driver' + nm, { side: [[4.0, 1.3, 0.8], [0, 1.0, 0]], front: [[1.6, 1.5, 4.2], [0, 0.95, 0]] });
  }

  // The view from the driver's seat: three presses of the camera key.
  await t.game((g) => { const c = g.game.cam; g.view(); for (let i = 0; i < 6 && !c.cabv; i++) { g.game.input.pressed.add('camera'); g.step(2); } g.step(40); });
  await t.page.screenshot({ path: path.join(out, 'driver_view.png') });
  // And looking about: round the driver the game draws the car's far level behind a plain cab, and nothing of it may come through.
  for (const [n, yaw, pitch] of [['left', 0.8, 0.12], ['leftdown', 1.1, 0.45], ['right', -0.8, 0.12], ['rightdown', -1.1, 0.35], ['down', 0, 0.45]]) {
    await t.game((g, [y, p]) => { const c = g.game.cam; for (let i = 0; i < 20; i++) { c.freeYaw = y; c.freePitch = p; c.lookIdle = 0; g.step(2); } }, [yaw, pitch]);
    await t.page.screenshot({ path: path.join(out, `driver_view_${n}.png`) });
  }
  // The driver gets out and leaves the set.
  await t.game((g, [x, z]) => { g.teleport(x - 14, z - 30, 0); window.__car = null; g.step(5); }, [X, Z]);
}
if (want('colors')) for (const [n, c] of [['white', WHITE], ['orange', ORANGE], ['black', BLACK]]) { await car(t, c); await set(t, 'color_' + n, { front34: NEAR.front34, rear34: NEAR.rear34, side: NEAR.side }); await set(t, 'colorstreet_' + n, { front34: NEAR.front34 }, 3.1, 3); }
if (want('gaps') || want('gapsstreet')) for (const [n, c] of [['white', WHITE], ['black', BLACK], ['orange', ORANGE]]) {
  await car(t, c); if (want('gaps')) await set(t, 'gaps_' + n, GAPS);
  if (want('gapsstreet') && opt.q !== 'low') await set(t, 'gapsstreet_' + n, { lowrear: [[3.4, 0.3, -17], [0, 0.6, 0]], lowfront: [[3.4, 0.3, 17], [0, 0.6, 0]] }, 1, 3.6);
}
if (want('crash')) {
  for (const [n, lx, lz, sp] of [['front', 0.2, 2.1, 14], ['side', 0.88, 0.3, 14], ['hard', 0, 2.1, 22]]) {
    await car(t, ORANGE);
    await t.game((g, [lx, lz, sp]) => { const c = window.__car, s = Math.sin(c.h), co = Math.cos(c.h); c.hitT = 0; g.game.vehicles.impact(c, sp, null, c.x + (lx * co + lz * s), c.z + (-lx * s + lz * co), 0); g.step(240); }, [lx, lz, sp]);
    await set(t, 'crash_' + n, { front34: NEAR.front34, side: NEAR.side });
  }
  // The wreck of the last picture goes through Bent & Dented (game/shops.ts) and then through Fresh Coat (sim/police.ts).
  await t.game((g) => { const v = window.__car; v.health = 100; g.game.vehicles.repair(v); g.step(30); });
  await set(t, 'crash_repaired', { front34: NEAR.front34, side: NEAR.side });
  await t.game((g) => { const v = window.__car; v.color = 0x2f5d8a; g.step(30); });
  await set(t, 'crash_repainted', { front34: NEAR.front34, rear34: NEAR.rear34 });
}
if (want('night')) {
  await car(t, BLACK);
  await t.game((g) => { g.setTime(22); const v = window.__car; v.lights = true; g.step(10); });
  await t.game((g) => { Object.defineProperty(window.__car, 'lights', { get: () => true, set() {}, configurable: true }); g.step(10); });
  await set(t, 'night', { front34: NEAR.front34, rear34: NEAR.rear34 });
  await set(t, 'nightclose', { lamp: CLOSE.lamp, tail: CLOSE.tail });
  await set(t, 'nightstreet', { front34: NEAR.front34 }, 3.1, 3);
}
errs.push(...t.errors); await t.close();
if (want('wet')) { t = await open('season=summer'); await car(t, BLACK); await t.game((g) => { g.setWeather('rain', true); g.step(600); }); await set(t, 'wet', { front34: NEAR.front34, side: NEAR.side }); errs.push(...t.errors); await t.close(); }
if (want('winter')) { t = await open('season=winter&snow=1'); await car(t, BLACK); await t.game((g) => g.step(300)); await set(t, 'winter', { front34: NEAR.front34, high: NEAR.high }); errs.push(...t.errors); await t.close(); }
if (want('december')) { t = await open('season=winter&snow=' + (opt.snow ?? '0.75') + '&xmas=1'); await car(t, WHITE); await t.game((g) => g.step(300)); await set(t, 'december', { front34: NEAR.front34, rear34: NEAR.rear34, high: NEAR.high }); errs.push(...t.errors); await t.close(); }
if (want('flakes')) { t = await open('season=winter&snow=' + (opt.snow ?? '0.45')); await car(t, BLACK); await t.game((g) => g.step(300)); await set(t, 'flakes', { front: [[0.5, 0.75, 4.6], [0, 0.6, 2.0]], grille: [[0.35, 0.6, 3.3], [0, 0.52, 2.0]] }); errs.push(...t.errors); await t.close(); }
// Where the car lives: hooked behind the tow truck (the rigid tow of game/activities.ts), parked at a kerb between two other cars,
// and driven through downtown with traffic. --only tow,parked,town
if (want('tow')) {
  t = await open('season=summer&road=dry'); await car(t, BLACK);
  // the truck stands ahead of the car, as in tickTow: the car rides one half-length of each plus 0.7 m behind it
  await t.game((g) => { const vs = g.game.vehicles, c = window.__car, tr = vs.spawn('tow', c.x, c.z, c.h, 0xe4572e), d = tr.hl + c.hl + 0.7; tr.x = c.x + Math.sin(c.h) * d; tr.z = c.z + Math.cos(c.h) * d; window.__keep = [tr]; g.step(5); });
  await set(t, 'tow', { side: [[10, 1.6, 3.4], [0, 1.1, 3.4]], front34: [[6.5, 2.6, 11.5], [0, 1.0, 1.5]], rear34: [[-3.2, 1.8, -6.8], [0, 1.1, 0]], high: [[4, 5, -3], [0, 1, 3]] });
  errs.push(...t.errors); await t.close();
}
if (want('parked')) {
  t = await open('season=summer&road=dry'); await car(t, WHITE);
  const spot = await t.game((g, [x, z]) => {
    const P = g.game.plan.parking, vs = g.game.vehicles; g.teleport(-30, 0, 3.14); g.step(60);
    const s = [...P].sort((a, b) => Math.hypot(a.x + 30, a.z) - Math.hypot(b.x + 30, b.z))[0];
    for (const v of [...vs.list]) if (Math.hypot(v.x - s.x, v.z - s.z) < 40) vs.remove(v);
    const near = P.filter((o) => o !== s && Math.hypot(o.x - s.x, o.z - s.z) < 26).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z)).slice(0, 2);
    const c = vs.spawn('f150', s.x, s.z, s.h, 0xf1f2f0); window.__car = c; window.__keep = near.map((o, i) => vs.spawn(i ? 'hatch' : 'sedan', o.x, o.z, o.h, i ? 0x2f5d8a : 0x8a8d8f));
    g.step(20); return [s.x, s.z, s.h, near.length, near.map((o) => Math.hypot(o.x - s.x, o.z - s.z).toFixed(1)).join(',')];
  }, [X, Z]);
  console.log('parked spot', JSON.stringify(spot));
  await set(t, 'parked', { side: [[9, 1.5, 0], [0, 0.9, 0]], front34: [[3.5, 1.6, 8], [0, 0.8, 0]], high: [[3, 10, 3], [0, 0, 0]], rear34: [[-3.5, 1.6, -8], [0, 0.8, 0]] });
  errs.push(...t.errors); await t.close();
}
if (want('town')) {
  t = await open('season=summer&road=dry');
  await t.game((g) => { const V = g.game.vehicles; for (const v of [...V.list]) V.remove(v); g.teleport(-30, -40, 3.14); g.step(150); });
  await t.page.waitForTimeout(1500);
  await t.game((g) => { g.spawnVehicle('f150', -30, -40, 3.14, 0xd9581c); const id = g.game.vehicles.list.find((v) => v.spec.kind === 'f150')?.id; g.drive(id ?? 'f150'); g.step(10); g.game.input.held.add('forward'); g.step(90); });
  for (let i = 0; i < 3; i++) {
    await t.game((g) => { g.step(110); });
    await t.page.screenshot({ path: path.join(out, 'town_' + i + '.png') });
  }
  await t.game((g) => { g.game.input.held.delete('forward'); g.step(5); });
  errs.push(...t.errors); await t.close();
}
console.log(JSON.stringify({ out, errors: errs.filter((e) => !/403|font/.test(e)).slice(0, 8) }));
