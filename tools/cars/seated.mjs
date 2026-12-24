// Whoever sits in a car is in it: nothing hangs below the floor, no head comes through the roof, no hand through the glass.
//
//   node tools/cars/seated.mjs [--q high|medium] [--only sedan,bus] [--roofs]
//
// For every car kind with a floor (FLOOR in src/ent/vehicleSpecs.ts) people of several sizes and outfits are drawn at the wheel
// and in every passenger seat, and every point of what they wear is worked out the way the people shader does it (the pose's
// bones, a dress laid along the thighs) and held against the car:
//   - nothing is more than 2 cm under the floor, and the soles are on it, not floating;
//   - above every point there is some of the car (roof, glass, bonnet), so nobody sits outside it or sticks out of it (a handful
//     of points may fall in the hairline gaps between two panes, where there is nothing to hit);
//   - the thighs are near level: seated, not hanging from the seat;
//   - nobody's clothes or feet are in a wheel's housing, where they would show round the tyre
//     (a shoe's edge up to 6 cm through its inner wall, deep behind the wheel, is let be).
// Prints PASS or FAIL per car, ALL PASS at the end; exits 1 on a FAIL. `--roofs` prints instead how high the car is over each
// head, which is where HEADROOM's numbers come from.

import { boot } from '../pw.mjs';

const arg = (k) => { const i = process.argv.indexOf('--' + k); return i < 0 ? '' : process.argv[i + 1] ?? ''; };
const q = arg('q') || 'high', only = arg('only').split(',').filter(Boolean), roofs = process.argv.includes('--roofs');
/** Points that may lie in the gaps between panes. */
const GAPS = 6;
const base = { skin: 0xc99b79, hair: 0x302418, shoes: 0x222222, hat: null };
const LOOKS = {
  'a dress, short': { top: 0xb03060, bottom: 0xb03060, topKind: 'dress', bottomKind: 'skirt', shoeKind: 'sneakers', cut: 'long', body: 'f', height: 0.9, build: 0.95 },
  'a dress, tall': { top: 0x3060b0, bottom: 0x3060b0, topKind: 'dress', bottomKind: 'skirt', shoeKind: 'boots', cut: 'bun', body: 'f', height: 1.04, build: 1.1 },
  'a skirt': { top: 0xe0d0a0, bottom: 0x305040, topKind: 'shirt', bottomKind: 'skirt', shoeKind: 'boots', cut: 'bob', body: 'f', height: 1.0, build: 1.0 },
  'jeans, tall': { top: 0xc04030, bottom: 0x2a3a60, topKind: 'hoodie', bottomKind: 'jeans', shoeKind: 'sneakers', cut: 'crop', body: 'm', height: 1.1, build: 1.1 },
  'a cap, tall': { top: 0xc04030, bottom: 0x2a3a60, topKind: 'hoodie', bottomKind: 'jeans', shoeKind: 'sneakers', cut: 'crop', body: 'm', height: 1.1, build: 1.0, hat: 0x3060b0, hatKind: 'cap' },
  'big hair, tall': { top: 0xc04030, bottom: 0x2a3a60, topKind: 'jacket', bottomKind: 'trousers', shoeKind: 'boots', cut: 'afro', body: 'f', height: 1.1, build: 1.0 },
  'shorts, short': { top: 0x40a060, bottom: 0x806040, topKind: 'tee', bottomKind: 'shorts', shoeKind: 'boots', cut: 'part', body: 'm', height: 0.9, build: 0.95 },
};
for (const k of Object.keys(LOOKS)) LOOKS[k] = { ...base, ...LOOKS[k] };

let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };

/** In the page: everybody in kind's seats in each look, one record a person. */
async function measure({ kind, looks }) {
  const g = window.__game, G = g.game, P = G.people, demo = G.occupants.demo;
  const { PARTS, BONES } = await import('/src/ent/characterAssets.ts');
  const { PASSENGER_SEATS, FLOOR } = await import('/src/ent/vehicleSpecs.ts');
  const v = G.player.vehicle, out = [];
  // The body at its nearest level, sorted into 4 cm squares seen from above.
  const B = 0.04, bins = new Map();
  for (const m of v.batch.sets[0].body) {
    const pos = m.geometry.getAttribute('position'), ix = m.geometry.index, n = ix ? ix.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const t = [];
      for (let c = 0; c < 3; c++) { const j = ix ? ix.getX(i + c) : i + c; t.push(pos.getX(j), pos.getY(j), pos.getZ(j)); }
      const a1 = Math.floor(Math.max(t[0], t[3], t[6]) / B), b1 = Math.floor(Math.max(t[2], t[5], t[8]) / B);
      for (let a = Math.floor(Math.min(t[0], t[3], t[6]) / B); a <= a1; a++) for (let b = Math.floor(Math.min(t[2], t[5], t[8]) / B); b <= b1; b++) {
        const k = a + ',' + b; let l = bins.get(k); if (!l) bins.set(k, l = []); l.push(t);
      }
    }
  }
  const top = (x, z) => {
    let y = -9;
    for (const t of bins.get(Math.floor(x / B) + ',' + Math.floor(z / B)) ?? []) {
      const d = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8]); if (Math.abs(d) < 1e-10) continue;
      const a = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / d, b = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / d, c = 1 - a - b;
      if (a > -0.001 && b > -0.001 && c > -0.001) y = Math.max(y, a * t[1] + b * t[4] + c * t[7]);
    }
    return y;
  };
  const crew = window.__crew ??= [], rows = new Map(), skin = P.skin;
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const THL = BONES.indexOf('thigh_l') * 3, THR = BONES.indexOf('thigh_r') * 3, DRESS = PARTS.indexOf('dress'), SKIRT = PARTS.indexOf('skirt');
  for (const [look, L] of Object.entries(looks)) {
    G.player.person.look = L; demo.length = 0;
    PASSENGER_SEATS[kind].forEach((_, i) => {
      const p = crew[i] ??= P.spawn(0, -1000, 0, L);
      p.occupant = true; p.look = L; p.visible = true; demo.push({ v, seat: i, p });
    });
    g.step(30);
    rows.clear(); P.skin = function (b, rw, J) { rows.set(b, rw); return skin.call(this, b, rw, J); };
    g.step(2); P.skin = skin;
    for (const [who, p] of [['driver', G.occupants.seats.get(v)?.p], ...demo.map((d, i) => ['seat ' + (i + 1), d.p])]) {
      if (!p || !rows.has(p)) { out.push({ look, who, err: 'nobody drawn' }); continue; }
      const as = P.assets[p.kind], geo = as.lods[Math.min(1, as.lods.length - 1)], pos = geo.getAttribute('position'), sk = geo.getAttribute('aSkin');
      const W = P.tex.image.width, D = P.data, o = rows.get(p) * W * 4, PAL0 = BONES.length * 3, sit = D[o + (W - 1) * 4] > 0.5;
      const s = Math.sin(v.h), c = Math.cos(v.h), m = new Float64Array(12), y0 = v.y + (v.lift ?? 0) - (v.susp ?? 0);
      const r = { look, who, low: 9, lowPart: '', sole: 9, over: 0, worst: -9, worstPart: '', head: -9, room: 9, thigh: 0, arch: 0, archPart: '' };
      for (let i = 0; i < pos.count; i++) {
        const part = Math.round(sk.getW(i)); if (D[o + (PAL0 + part) * 4 + 3] < 0.5) continue;
        const a = Math.round(sk.getX(i)) * 3, b = Math.round(sk.getY(i)) * 3, z = sk.getZ(i), X = pos.getX(i), Y = pos.getY(i), Z = pos.getZ(i);
        const cloth = sit && (part === DRESS || part === SKIRT) && Y < 0.9, w = cloth ? smooth(0.9, 0.76, Y) : 0, l = smooth(-0.06, 0.06, X);
        for (let e = 0; e < 12; e++) {
          const rr = e >> 2, cc = e & 3, at = (bone) => D[o + (bone + rr) * 4 + cc];
          m[e] = at(b) * (1 - z) + at(a) * z;
          if (w) m[e] = m[e] * (1 - w) + (at(THR) * (1 - l) + at(THL) * l) * w;
        }
        const wx = m[0] * X + m[1] * Y + m[2] * Z + m[3] - v.x, wy = m[4] * X + m[5] * Y + m[6] * Z + m[7] - y0, wz = m[8] * X + m[9] * Y + m[10] * Z + m[11] - v.z;
        const lx = wx * c - wz * s, lz = wx * s + wz * c, roof = top(lx, lz), n = PARTS[part];
        if (Math.abs(lx) > 0.56 && Math.hypot(wy - v.spec.wheelR, Math.abs(lz) - v.spec.wheelbase / 2) < v.spec.wheelR + 0.05) { r.arch++; r.archPart = n; }
        if (wy < r.low) { r.low = wy; r.lowPart = n; }
        if ((n === 'sneakers' || n === 'boots') && wy < r.sole) r.sole = wy;
        if (wy > roof) r.over++;
        if (wy - roof > r.worst) { r.worst = wy - roof; r.worstPart = n; }
        if (wy > r.head) r.head = wy;
        if (/^(hair|head|cap|beanie|brim)/.test(n) && roof > 0) r.room = Math.min(r.room, roof);
      }
      // How far a thigh points down: 0 level, 1 straight down.
      for (const t of [THL, THR]) { const f = (e) => D[o + (t + e) * 4 + 1]; r.thigh = Math.max(r.thigh, f(1) / Math.hypot(f(0), f(1), f(2))); }
      // (The soles against the floor or step this seat has.)
      r.low -= FLOOR[kind]; r.sole -= p.y - y0 - (p.drop ?? 9);
      out.push(r);
    }
  }
  demo.length = 0; for (const p of crew) p.visible = false;
  return out;
}

const t = await boot({ query: `q=${q}&net=0&stage=4&season=summer&tutorial=0&xmas=0&traffic=0`, width: 900, height: 480 });
await t.game((g) => { g.setTime(14); g.setWeather('clear'); g.step(10); });
const kinds = await t.page.evaluate(async () => Object.keys((await import('/src/ent/vehicleSpecs.ts')).FLOOR));
for (const kind of kinds.filter((k) => !only.length || only.includes(k))) {
  await t.game((g, a) => {
    const G = g.game;
    for (const v of [...G.vehicles.list]) if (v.driver !== 'ai') G.vehicles.remove(v);
    if (G.player.vehicle) G.player.exit(true);
    g.teleport(-30, 285, 1.57); g.step(30); g.drive(a.kind); g.step(40);
    const v = G.player.vehicle; v.vx = v.vz = 0;
  }, { kind });
  await t.page.waitForTimeout(1500); await t.step(10);
  const all = await t.page.evaluate(measure, { kind, looks: LOOKS });
  if (roofs) {
    for (const who of new Set(all.map((r) => r.who))) { const l = all.filter((r) => r.who === who); console.log(`${kind} ${who}: roof over the head ${Math.min(...l.map((r) => r.room)).toFixed(3)}, highest head ${Math.max(...l.map((r) => r.head)).toFixed(3)}`); }
    continue;
  }
  const lost = all.filter((r) => r.err), is = all.filter((r) => !r.err), by = (f) => is.reduce((a, b) => (f(b) > f(a) ? b : a));
  check(!lost.length && is.length, `${kind}: somebody is drawn in every seat`, lost.map((r) => `${r.who}, ${r.look}`).join('; ') || `${is.length / Object.keys(LOOKS).length} seats`);
  if (!is.length) continue;
  let w = by((r) => -r.low);
  check(w.low > -0.02, `${kind}: nothing hangs below the floor`, `lowest ${w.low.toFixed(3)} m, ${w.lowPart} (${w.who}, ${w.look})`);
  w = by((r) => r.sole);
  check(w.sole < 0.06, `${kind}: the soles are on the floor`, `highest ${w.sole.toFixed(3)} m (${w.who}, ${w.look})`);
  w = by((r) => r.over);
  check(w.over <= GAPS, `${kind}: nobody sticks out of the car`, w.over ? `${w.over} points, worst ${w.worst > 1 ? 'outside it altogether' : w.worst.toFixed(3) + ' m'}, ${w.worstPart} (${w.who}, ${w.look})` : 'none');
  w = by((r) => r.arch);
  check(w.arch <= GAPS, `${kind}: nobody is in a wheel housing`, w.arch ? `${w.arch} points, ${w.archPart} (${w.who}, ${w.look})` : 'none');
  w = by((r) => r.thigh);
  check(w.thigh < 0.6, `${kind}: they sit, not hang`, `steepest thigh ${Math.round(Math.asin(Math.min(1, w.thigh)) * 57.3)} degrees below level (${w.who}, ${w.look})`);
}
if (t.errors.length) { console.log('NOTE  page errors: ' + t.errors.join(' | ').slice(0, 300)); failed++; }
await t.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
