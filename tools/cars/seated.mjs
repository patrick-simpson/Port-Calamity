// Whoever sits in a car keeps their feet, shoes and clothes inside it: nothing hangs below the floor.
//
//   node tools/cars/seated.mjs [--q high|medium]
//
// For every car kind with a floor (FLOOR in src/ent/vehicleSpecs.ts) a driver is drawn in it wearing a dress (tall and short),
// a skirt, jeans and shorts, and the lowest point of every worn part is worked out the way the people shader does (the pose's
// bones, the dress shortened for sitting) and compared with the car's floor. Nothing may be more than 2 cm under it; the soles
// must be within 4 cm of it (not floating). Prints PASS or FAIL per car, ALL PASS at the end; exits 1 on a FAIL.

import { boot } from '../pw.mjs';

const q = process.argv.includes('--q') ? process.argv[process.argv.indexOf('--q') + 1] : 'high';
const LOOKS = {
  'a dress, short': { top: 0xb03060, bottom: 0xb03060, topKind: 'dress', bottomKind: 'skirt', shoeKind: 'sneakers', cut: 'long', body: 'f', height: 0.9, build: 0.95 },
  'a dress, tall': { top: 0x3060b0, bottom: 0x3060b0, topKind: 'dress', bottomKind: 'skirt', shoeKind: 'boots', cut: 'bun', body: 'f', height: 1.04, build: 1.1 },
  'a skirt': { top: 0xe0d0a0, bottom: 0x305040, topKind: 'shirt', bottomKind: 'skirt', shoeKind: 'boots', cut: 'bob', body: 'f', height: 1.0, build: 1.0 },
  'jeans, tall': { top: 0xc04030, bottom: 0x2a3a60, topKind: 'hoodie', bottomKind: 'jeans', shoeKind: 'sneakers', cut: 'crop', body: 'm', height: 1.09, build: 1.1 },
  'shorts, short': { top: 0x40a060, bottom: 0x806040, topKind: 'tee', bottomKind: 'shorts', shoeKind: 'boots', cut: 'part', body: 'm', height: 0.9, build: 0.95 },
};
const base = { skin: 0xc99b79, hair: 0x302418, shoes: 0x222222, hat: null };

let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

const t = await boot({ query: `q=${q}&net=0&stage=4&season=summer&tutorial=0&xmas=0&traffic=0`, width: 900, height: 480 });
await t.game((g) => { g.setTime(14); g.setWeather('clear'); g.step(10); });
const kinds = await t.page.evaluate(async () => { const { FLOOR } = await import('/src/ent/vehicleSpecs.ts'); return Object.keys(FLOOR).filter((k) => k !== 'bus' && k !== 'engine'); });
for (const kind of kinds) {
  await t.game((g, a) => {
    const G = g.game;
    for (const v of [...G.vehicles.list]) if (v.driver !== 'ai') G.vehicles.remove(v);
    if (G.player.vehicle) G.player.exit(true);
    g.teleport(-30, 285, 1.57); g.step(30); g.drive(a.kind); g.step(40);
    const v = G.player.vehicle; v.vx = v.vz = 0;
  }, { kind });
  await t.page.waitForTimeout(1500); await t.step(10);
  const worst = { hang: 9, float: -9, what: '', fwhat: '' };
  for (const [name, look] of Object.entries(LOOKS)) {
    const r = await t.page.evaluate(async ({ look, kind }) => {
      const g = window.__game, G = g.game; const { PARTS, BONES } = await import('/src/ent/characterAssets.ts');
      const { CUSHION, FLOOR } = await import('/src/ent/vehicleSpecs.ts');
      G.player.person.look = look; g.step(8);
      const v = G.player.vehicle, P = G.people, p = G.occupants.seats.get(v)?.p;
      if (!p) return { err: 'nobody drawn at the wheel' };
      let row = -1; const orig = P.skin;
      P.skin = function (b, rw, J) { if (b === p) row = rw; return orig.call(this, b, rw, J); };
      g.step(2); P.skin = orig;
      if (row < 0) return { err: 'no row for the driver' };
      const as = P.assets[p.kind], geo = as.lods[Math.min(1, as.lods.length - 1)];
      const pos = geo.getAttribute('position'), sk = geo.getAttribute('aSkin');
      const TEXW = P.tex.image.width, D = P.data, o = row * TEXW * 4, PAL0 = BONES.length * 3, SIT = (TEXW - 1) * 4;
      const lo = {}, m = new Float64Array(12);
      for (let i = 0; i < pos.count; i++) {
        const part = Math.round(sk.getW(i)); if (D[o + (PAL0 + part) * 4 + 3] < 0.5) continue;
        const a = Math.round(sk.getX(i)) * 3, b = Math.round(sk.getY(i)) * 3, z = sk.getZ(i);
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) m[r * 4 + c] = D[o + (b + r) * 4 + c] * (1 - z) + D[o + (a + r) * 4 + c] * z;
        let y = pos.getY(i);
        if ((part === 12 || part === 16) && y < 0.9) y = 0.9 + (y - 0.9) * Math.min(1, D[o + SIT]);
        const wy = m[4] * pos.getX(i) + m[5] * y + m[6] * pos.getZ(i) + m[7], n = PARTS[part];
        if (lo[n] === undefined || wy < lo[n]) lo[n] = wy;
      }
      const floor = p.y - CUSHION[kind] + FLOOR[kind], low = {};
      for (const n of ['sneakers', 'boots', 'dress', 'skirt', 'shorts', 'trousers', 'jeans', 'leg']) if (lo[n] !== undefined) low[n] = lo[n] - floor;
      return { low };
    }, { look: { ...base, ...look }, kind });
    if (r.err) { check(false, `${kind}: ${name}`, r.err); continue; }
    const all = Object.values(r.low), shoes = Math.min(r.low.sneakers ?? 9, r.low.boots ?? 9);
    const hang = Math.min(...all), what = Object.entries(r.low).sort((a, b) => a[1] - b[1])[0][0];
    if (hang < worst.hang) { worst.hang = hang; worst.what = `${name}: ${what}`; }
    if (shoes > worst.float) { worst.float = shoes; worst.fwhat = name; }
  }
  check(worst.hang > -0.02, `${kind}: nothing hangs below the floor`, `lowest ${worst.hang.toFixed(3)} m (${worst.what || 'ok'})`);
  check(worst.float < 0.04, `${kind}: the soles are on the floor`, `highest ${worst.float.toFixed(3)} m (${worst.fwhat})`);
}
if (t.errors.length) { console.log('NOTE  page errors: ' + t.errors.join(' | ').slice(0, 300)); failed++; }
await t.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
