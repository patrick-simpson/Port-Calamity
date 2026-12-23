// The rest of RECIPE.md step 6 for one car kind: pictures cars.mjs does not take.
//   PW_GPU=low node tools/photo/carsmore.mjs <outdir> [--kind outback] [--models <dir>] [--q high] [--only drivers,snow,parked,tow,town] [--w 1920 --h 1080] [--steps 3]
// Sets (--only):
//   drivers  three different drivers (short and bare-headed, ordinary and capped, tall and capped and broad) at the wheel of a car
//            driven by the town: from the side, through the windscreen, from the back, from above. High and Medium only (Low draws nobody).
//   passengers  a driver and four passengers (front seat, back left, middle, right), from the side, from behind and from above
//   snow     deep snow (?snow=1), the first days of snow (?snow=0.45) and December (snow falling, the Christmas dressing):
//            the face, the lamps, the wheels and the roof
//   parked   the car in a kerb place next to the town's own cars, seen the way a player walks up to it
//   tow      behind a tow truck, as the tow job hauls a car (a rigid bar, game/activities.ts tickTow)
//   town     driven down downtown's street by the player, with the town's traffic, in the chase camera
// The same arguments mean the same as in cars.mjs (--models, --w, --h, --steps, --q).
import fs from 'node:fs';
import path from 'node:path';
import { boot } from '../pw.mjs';

const a = process.argv.slice(2), out = path.resolve(a[0]), opt = {};
for (let i = 1; i < a.length; i++) { const k = a[i].replace(/^--/, ''); opt[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : '1'; }
const kind = opt.kind ?? 'outback', only = opt.only ? opt.only.split(',') : null, want = (n) => !only || only.includes(n);
fs.mkdirSync(out, { recursive: true });
const BLACK = 0x0b0c0e, WHITE = 0xf1f2f0, X = -30, Z = 60;
const laid = opt.models ? fs.readdirSync(opt.models) : [];
const W = +(opt.w ?? 1920), H = +(opt.h ?? 1080);

async function open(query, pos) {
  const t = await boot({ start: false, wait: false, width: W, height: H, query: `net=0&save=0&stage=4&${query}${opt.q ? '&q=' + opt.q : ''}${laid.length ? '&have=' + laid.join(',') : ''}` });
  if (opt.models) {
    for (const f of laid) await t.page.route(`**/models/${f}*`, (r) => r.fulfill({ path: path.join(opt.models, f), contentType: f.endsWith('.glb') ? 'model/gltf-binary' : 'image/webp' }));
    t.errors.length = 0;
    await t.page.goto(t.url, { waitUntil: 'load' });
  }
  await t.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 180000 });
  await t.page.evaluate(() => { window.__game.start(); window.__game.freeze(true); window.__game.step(2); });
  const [px, pz] = pos ?? [X - 14, Z - 30];
  await t.game((g, [x, z]) => { g.setTime(13); g.setWeather('clear'); g.teleport(x, z, 0); g.step(30); g.game.vehicles.envWait = 0; g.step(12); }, [px, pz]);
  await t.game((g, k) => { g.game.vehicles.batch(k); g.step(2); }, kind);
  await t.page.waitForFunction((k) => { const v = window.__game.game.vehicles, q = window.__game.game.quality.name; const s = v.assets?.get(k); return s && (q === 'low' || s.lods.length === 3); }, kind, { timeout: 120000, polling: 500 }).catch(() => console.log('NOTE the kind never arrived'));
  await t.page.waitForTimeout(2500);
  await t.page.addStyleTag({ content: 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important; }' });
  return t;
}
/** Nothing else on the set: no traffic, nobody walking. */
const clearSet = (t) => t.game((g, [x, z]) => {
  for (const v of [...g.game.vehicles.list]) if (Math.hypot(v.x - x, v.z - z) < 130) g.game.vehicles.remove(v);
  const me = g.game.player.person ?? g.game.player.body;
  for (const p of g.game.people.list) if (!p.occupant && p !== me) Object.defineProperty(p, 'visible', { get: () => false, set() {}, configurable: true });
}, [X, Z]);
const spawn = (t, k, color, x = X, z = Z, h = 0) => t.game((g, [k, x, z, h, c]) => {
  if (window.__car) g.game.vehicles.remove(window.__car);
  const v = g.game.vehicles.spawn(k, x, z, h, c); v.dirt = 0.05; window.__car = v; g.step(20); return v.id;
}, [k, x, z, h, color]);
const shot = (t, name, zoom = 1) => t.page.screenshot({ path: path.join(out, name + '.png'), clip: { x: W / 2 - W / 4 / zoom, y: H / 2 - H / 4 / zoom, width: W / 2 / zoom, height: H / 2 / zoom } });
/** A camera in the frame of window.__car (x left, y up, z forward from the middle of the wheels). */
async function snap(t, name, eye, at, zoom = 1, steps = +(opt.steps ?? 3)) {
  await t.game((g, [e, ta, n]) => {
    const v = window.__car, s = Math.sin(v.h), c = Math.cos(v.h), w = (p) => [v.x + p[0] * c + p[2] * s, v.y + p[1], v.z - p[0] * s + p[2] * c];
    g.view(...w(e), ...w(ta)); g.step(n);
  }, [eye, at, steps]);
  await shot(t, name, zoom);
}
const NEAR = { front34: [[2.9, 1.35, 4.6], [0.1, 0.72, 0.3]], front: [[0, 1.0, 6.2], [0, 0.72, 0]], rear34: [[-3.0, 1.5, -4.7], [0, 0.78, -0.3]], high: [[3.2, 3.6, 4.2], [0, 0.7, 0]] };
const room = +(opt.room ?? 1.15);
const scale = (v, k) => [v[1].map((q, i) => q + (v[0][i] - q) * k), v[1]];
const errs = [];

if (want('drivers')) {
  const t = await open('season=summer&road=dry&xmas=0');
  await clearSet(t);
  // Three people: the smallest the game makes, the middle, and the biggest, with a hat or none.
  const LOOKS = [
    ['short', { skin: 0xe0b08c, hair: 0x3a2a1c, top: 0x3d6f8f, bottom: 0x2b2f36, shoes: 0x222222, hat: null, height: 0.92, build: 0.9 }],
    ['middle', { skin: 0xc58c5f, hair: 0x1c1410, top: 0xb04a3a, bottom: 0x35383f, shoes: 0x222222, hat: 0x2c3a4c, height: 1.0, build: 1.0 }],
    ['tall', { skin: 0x8d5a3b, hair: 0x120c08, top: 0x5a7a3a, bottom: 0x2b2f36, shoes: 0x222222, hat: 0x7a6a3a, height: 1.08, build: 1.15 }],
  ];
  for (const [n, look] of LOOKS) {
    await spawn(t, kind, WHITE);
    await t.game((g, look) => { const v = window.__car; v.driver = 'ai'; g.game.occupants.looks.set(v.id, look); g.step(10); }, look);
    await snap(t, `driver_${n}_side`, [3.3, 1.35, 0.5], [0, 1.05, 0.0], 1.6);
    await snap(t, `driver_${n}_door`, [2.2, 1.25, 0.9], [0, 1.0, 0.0], 1);
    await snap(t, `driver_${n}_front`, [1.3, 1.5, 3.4], [0, 1.05, 0.2], 1.6);
    await snap(t, `driver_${n}_rear`, [-1.2, 1.55, -3.2], [0, 1.1, 0.2], 1.3);
    await snap(t, `driver_${n}_high`, [1.2, 3.0, 1.4], [0, 1.0, 0.1], 1.6);
    await snap(t, `driver_${n}_arch`, [2.2, 0.35, 1.4], [0.3, 0.45, 0.4], 1.3);
  }
  errs.push(...t.errors); await t.close();
}

if (want('passengers')) {
  const t = await open('season=summer&road=dry&xmas=0');
  await clearSet(t);
  await spawn(t, kind, WHITE);
  await t.game((g) => {
    const v = window.__car; v.driver = 'ai';
    for (let i = 0; i < 4; i++) { const p = g.game.people.spawn(0, -1000, 0); p.occupant = true; p.pose = 'sit'; g.game.occupants.demo.push({ v, seat: i, p }); }
    g.step(20);
  });
  await snap(t, 'pass_side', [3.4, 1.4, -0.4], [0, 1.0, -0.4], 1.2);
  await snap(t, 'pass_door', [2.4, 1.3, -0.4], [0, 1.0, -0.4], 1);
  await snap(t, 'pass_rear', [-1.0, 1.7, -3.6], [0, 1.0, -0.6], 1.3);
  await snap(t, 'pass_high', [1.4, 3.6, -0.2], [0, 1.0, -0.4], 1.3);
  await snap(t, 'pass_front', [1.2, 1.6, 3.8], [0, 1.0, 0], 1.5);
  errs.push(...t.errors); await t.close();
}

for (const [n, query, weather] of [['deep', 'season=winter&snow=1&xmas=0', null], ['early', 'season=winter&snow=0.45&xmas=0', null], ['december', 'season=winter&xmas=1', 'snow']]) {
  if (!want('snow')) break;
  const t = await open(query);
  await clearSet(t);
  if (weather) await t.game((g, w) => { g.setWeather(w, true); g.step(300); }, weather);
  await spawn(t, kind, WHITE);
  await t.game((g) => g.step(300));
  await snap(t, `snow_${n}_front34`, ...scale(NEAR.front34, room));
  await snap(t, `snow_${n}_front`, ...scale(NEAR.front, room));
  await snap(t, `snow_${n}_rear34`, ...scale(NEAR.rear34, room));
  await snap(t, `snow_${n}_high`, ...scale(NEAR.high, room));
  await snap(t, `snow_${n}_wheel`, [1.9, 0.55, 1.9], [0.8, 0.35, 1.3]);
  await snap(t, `snow_${n}_street`, ...scale(NEAR.front34, 3.1), 3);
  await spawn(t, kind, BLACK);
  await t.game((g) => g.step(60));
  await snap(t, `snow_${n}_black_front34`, ...scale(NEAR.front34, room));
  errs.push(...t.errors); await t.close();
}

if (want('parked')) {
  const t = await open('season=summer&road=dry&xmas=0', [-30, 0]);
  const spot = await t.game((g) => {
    const P = g.game.plan.parking, p = g.game.player;
    const s = P.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 160).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    return s.slice(0, 8).map((q) => [q.x, q.z, q.h]);
  });
  console.log('parking places', spot.length);
  let n = 0;
  for (const [x, z, h] of spot.slice(2, 5)) {
    await t.game((g, [x, z, h]) => {
      const V = g.game.vehicles;
      g.teleport(x - Math.sin(h) * 22, z - Math.cos(h) * 22, h); g.step(60);
      for (const v of [...V.list]) if (Math.hypot(v.x - x, v.z - z) < 4) V.remove(v);
      if (window.__car) V.remove(window.__car);
      const c = V.spawn('outback', x, z, h, 0x34373a); window.__car = c; c.dirt = 0.1; g.step(30);
    }, [x, z, h]);
    await snap(t, `parked_${n}_walk`, [5.5, 1.7, -7.5], [0, 0.8, 0], 1, 6);
    await snap(t, `parked_${n}_front34`, [5, 1.7, 7], [0, 0.8, 0], 1, 6);
    await snap(t, `parked_${n}_street`, [11, 3.2, -16], [0, 0.8, 0], 1, 6);
    n++;
  }
  errs.push(...t.errors); await t.close();
}

if (want('tow')) {
  const t = await open('season=summer&road=dry&xmas=0');
  await clearSet(t);
  await t.game((g, [k, x, z]) => {
    const V = g.game.vehicles, truck = V.spawn('tow', x, z, 0, 0xd9a21c), c = V.spawn(k, x, z - 9, 0, 0x2f4a3c);
    c.held = true; window.__truck = truck; window.__car = c;
    // As tickTow carries it: straight behind the truck, a hand's width off the bed.
    const back = truck.hl + c.hl + 0.7;
    for (let i = 0; i < 40; i++) { c.h = truck.h; c.x = truck.x - Math.sin(truck.h) * back; c.z = truck.z - Math.cos(truck.h) * back; c.y = truck.y; c.vx = 0; c.vz = 0; g.step(1); }
  }, [kind, X, Z]);
  await snap(t, 'tow_side', [7.5, 2.0, 0.5], [0, 1.0, 1.5], 1);
  await snap(t, 'tow_front34', [4.4, 2.2, 3.2], [0, 1.1, -2.0], 1);
  await snap(t, 'tow_rear34', [-4.5, 1.8, -5.0], [0, 1.0, 0.5], 1);
  await snap(t, 'tow_high', [4, 6.0, -5], [0, 0.8, 0.5], 1);
  errs.push(...t.errors); await t.close();
}

if (want('town')) {
  const t = await open('season=summer&road=dry&xmas=0', [-30, 0]);
  await t.game((g, k) => { g.teleport(-30, 0, Math.PI); g.step(60); g.drive(k); g.step(20); }, kind);
  console.log('driving', await t.game((g) => g.game.player.vehicle?.spec.kind));
  await t.page.keyboard.down('KeyW');
  for (let i = 0; i < 6; i++) { await t.game((g) => g.step(90)); await shot(t, `town_${i}`, 1); }
  await t.page.keyboard.up('KeyW');
  errs.push(...t.errors); await t.close();
}
console.log(JSON.stringify({ out, errors: errs.filter((e) => !/403|font/.test(e)).slice(0, 8) }));
