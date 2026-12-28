// The drawn dents (src/ent/dents.ts) and their table (src/ent/dentTex.ts), as plain numbers: no browser, a second or two.
//
//   node tools/crash/unit.mjs
//
//  1. How deep a hit is: the plan's table of Dec 22 (inches by speed for a wall, a pole and a door), within 5 %.
//  2. A wall, a pole, a pole off to one side and a slanted wall leave four different records; the same hit twice is one deeper
//     dent; six at most, the shallowest giving way; none ever past its limit.
//  3. On every car model as it is in public/models: the roof and the pillars move no more than 2 inches in a crash, and no
//     part of the skin is pushed through another by six dents at once.
//  4. Nonsense in never makes nonsense out, and a hit makes no garbage.
//  6. As bytes for the other players (src/ent/dentWire.ts, src/net/protocol.ts, src/net/dents.ts): right to 3.5 inches, the same bytes when written
//     again, short enough for the service, nonsense held to what a dent can be, and an older page's reader is not disturbed.
//  7. What takes them in behind another player's state frame (src/net/remote.ts, src/net/dents.ts), with made-up bytes: what is not
//     dents is as if nothing had been sent, and the car shown never gets a dent that cannot be nor bytes too long to hand on.
//     And whose dents the town's copy of a left car gets.
//  5. The row number, paint finish and dust come back out of the one number they share; a car is never given another's row.
// What drives a car is bench.mjs's: nothing here may touch it.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync, transformSync } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let bad = 0;
const check = (ok, what, detail = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); };
const tmp = mkdtempSync(path.join(tmpdir(), 'pc-dents-'));
const load = async (name) => {
  // (The table needs three only for the textures themselves.)
  const text = readFileSync(path.join(ROOT, `src/${name.includes('/') ? name : 'ent/' + name}.ts`), 'utf8').replace("import * as THREE from 'three';", 'const THREE = { DataTexture: class { constructor(d) { this.image = d; } } };').replace("'./dents'", "'./dents.mjs'");
  const f = path.join(tmp, path.basename(name) + '.mjs');
  writeFileSync(f, transformSync(text, { loader: 'ts', format: 'esm' }).code);
  return import(pathToFileURL(f).href);
};
const D = await load('dents'), T = await load('dentTex'), W = await load('dentWire'), P = await load('net/protocol');
const { Dents, fold, foldAt, foldZone, dentRow, dentPush, pushAt, ROW_N, ROW_HEAD, DENT_N, MAX_DENTS } = D;
const MPH = 0.44704, IN = 0.0254, HL = 2.3, HW = 0.92;
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// 1. depth
{
  const rows = [[10, 3.8, 5.5, 2.8], [20, 10.1, 14.1, 6.0], [35, 17.3, 22.5, 9.3], [45, 21.0, 26.2, 10.8], [60, 25.1, 29.8, 12.3]];
  const got = rows.map(([mph]) => [D.dentDepth(mph * MPH, 1, false), D.dentDepth(mph * MPH, 1, true), D.dentDepth(mph * MPH, 0, false)].map((v) => v / IN));
  check(rows.every((r, i) => got[i].every((v, j) => Math.abs(v / r[j + 1] - 1) < 0.05)), 'wall, pole and door dents are as deep as planned at 10, 20, 35, 45 and 60 mph', got.map((g) => g.map((v) => v.toFixed(1)).join('/')).join(' '));
  check(D.dentDepth(2.2, 1, false) === 0 && D.dentDepth(1.5, 0, true) === 0, 'a tap leaves no dent');
}

// 2. records
{
  const one = (nx, nz, t, w, v) => { const d = new Dents(); fold(d, nx, nz, t, w, v, HL, HW); return d; };
  const v = 35 * MPH, wall = one(0, -1, 0, 1.2, v), pole = one(0, -1, 0, 0.15, v), off = one(0, -1, 0.6, 0.15, v), slant = one(Math.sin(0.7), -Math.cos(0.7), -0.7, 1.2, v);
  const all = [wall, pole, off, slant], key = (d) => Array.from(d.a.slice(0, DENT_N)).map((x) => x.toFixed(2)).join();
  check(all.every((d) => d.n === 1) && new Set(all.map(key)).size === 4 && pole.a[4] < 0.2 && pole.a[5] > wall.a[5] && Math.abs(off.a[0]) > 0.5, 'a wall, a pole, a pole off to one side and a slanted wall leave four different dents', all.map(key).join(' | '));
  const twice = one(0, -1, 0.1, 0.2, 9), first = twice.a[5]; fold(twice, 0, -1, 0.2, 0.2, 9, HL, HW);
  check(twice.n === 1 && twice.a[5] > first && twice.a[5] < 2 * first, 'the same place hit twice is one dent, deeper', `${first.toFixed(2)} then ${twice.a[5].toFixed(2)} m`);
  const both = one(0, -1, 0, 1.2, 9); fold(both, 0, -1, 0, 0.15, 9, HL, HW);
  check(both.n === 2, 'a pole after a wall keeps its own mark');
  const six = new Dents(); for (let i = 0; i < 6; i++) fold(six, i & 1 ? 1 : -1, 0, -1.8 + i * 0.7, 0.3, 6 + i, HL, HW);
  const low = Math.min(...[0, 1, 2, 3, 4, 5].map((i) => six.a[i * DENT_N + 5])); fold(six, 0, 1, 0, 1.2, 20, HL, HW);
  const after = [0, 1, 2, 3, 4, 5].map((i) => six.a[i * DENT_N + 5]);
  check(six.n === MAX_DENTS && !after.includes(low) && Math.max(...after) > 0.5, 'a seventh dent takes the place of the shallowest');
  let over = 0;
  for (let k = 0; k < 400; k++) { const d = new Dents(); for (let i = 0; i < 20; i++) foldAt(d, (rnd() * 2 - 1) * HW, (rnd() * 2 - 1) * HL, HL, HW, 60, 0.1 + rnd()); for (let i = 0; i < d.n; i++) if (d.a[i * DENT_N + 5] > (Math.abs(d.a[i * DENT_N + 3]) > 0.5 ? 0.9001 : 0.3801)) over++; }
  check(over === 0, 'twenty hits at 134 mph never go past the limits (0.9 m at an end, 0.38 m at a side)');
}

/** What vehicle.ts carShape() takes from a model: the boxes round the far level's paint and glass, out of the file's own header. */
function shapeOf(kind) {
  const f = path.join(ROOT, 'public/models', kind + '.glb');
  if (!existsSync(f)) return null;
  const b = readFileSync(f), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')), names = ['LOD2', 'LOD1', 'LOD0'];
  const node = names.map((n) => j.nodes.find((o) => o.name === n)).find(Boolean), box = {}, div = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535, 5126: 1 };
  for (const p of j.meshes[node.mesh].primitives) {
    const m = j.materials[p.material]?.name, a = j.accessors[p.attributes.POSITION], q = a.normalized ? div[a.componentType] : 1, s = node.scale ?? [1, 1, 1], t = node.translation ?? [0, 0, 0];
    const o = (box[m] ??= { lo: [9, 9, 9], hi: [-9, -9, -9] });
    for (let i = 0; i < 3; i++) { o.lo[i] = Math.min(o.lo[i], a.min[i] / q * s[i] + t[i]); o.hi[i] = Math.max(o.hi[i], a.max[i] / q * s[i] + t[i]); }
  }
  const p = box.paint, g = box.glass;
  return { zf: p.hi[2], zr: -p.lo[2], cf: g.hi[2], cr: -g.lo[2], hw: Math.min(p.hi[0], 1.3), belt: g.lo[1], top: g.hi[1], axle: 1.35 };
}
/** Where six dents put a point, one after the other as the shader does (the hood's fold aside). */
function put(row, n, belt, p) {
  const q = p.slice();
  for (let k = 0; k < n; k++) { const h = dentPush(row, k, belt, q[0], q[1], q[2]), o = ROW_HEAD + k * 8; q[0] += row[o + 2] * h; q[2] += row[o + 3] * h; }
  return q;
}

// 3. the models
{
  const kinds = ['sedan', 'hatch', 'coupe', 'muscle', 'sports', 'pickup', 'van', 'taxi', 'cruiser', 'bus', 'tow', 'engine', 'bolt', 'cmax', 'f150', 'outback', 'rav4'];
  const row = new Float32Array(ROW_N), roof = {}, thin = {}; let seen = 0;
  for (const kind of kinds) {
    const m = shapeOf(kind); if (!m) continue; seen++;
    const hl = Math.max(m.zf, m.zr);
    for (const [name, a] of Object.entries({ wall: [0, -1, 0, 1.2], pole: [0, -1, 0, 0.15], corner: [0, -1, 0.7, 0.15], slant: [0.64, -0.77, -0.7, 1.2], rear: [0, 1, 0, 1.2], door: [-1, 0, 0, 0.15], bus: [-1, 0, 0, 1.2] })) {
      const d = new Dents(); fold(d, ...a, 45 * MPH, hl, m.hw);
      const n = dentRow(d, m, 1, 1, row);
      // The top rail: from a foot behind the foot of the windshield to the same before the rear window's, and the posts below it.
      for (const y of [m.top, (m.top + m.belt) / 2 + 0.1]) for (let i = 0; i <= 20; i++) for (const x of [-m.hw * 0.8, 0, m.hw * 0.8]) {
        const lean = 0.3 + (y - m.belt) * 0.5, z0 = -m.cr + lean, p = [x, y, z0 + (m.cf - lean - z0) * i / 20], q = put(row, n, m.belt, p), h = Math.hypot(q[0] - p[0], q[2] - p[2]) / IN;
        if (h > (roof[kind]?.[0] ?? 0)) roof[kind] = [h, name];
      }
    }
    let least = 9;
    for (let k = 0; k < 60; k++) {
      const d = new Dents(); for (let i = 0; i < 9; i++) foldAt(d, (rnd() * 2 - 1) * m.hw, (rnd() * 2 - 1) * hl, hl, m.hw, 8 + rnd() * 25, 0.1 + rnd());
      const n = dentRow(d, m, 1, 1, row), e = 0.002;
      for (let i = 0; i < 40; i++) {
        const p = [(rnd() * 2 - 1) * m.hw, 0.2 + rnd() * (m.top - 0.2), (rnd() * 2 - 1) * hl], o = put(row, n, m.belt, p), a = put(row, n, m.belt, [p[0] + e, p[1], p[2]]), b = put(row, n, m.belt, [p[0], p[1], p[2] + e]);
        least = Math.min(least, ((a[0] - o[0]) * (b[2] - o[2]) - (a[2] - o[2]) * (b[0] - o[0])) / (e * e));
      }
    }
    thin[kind] = least;
  }
  const worst = Object.entries(roof).sort((a, b) => b[1][0] - a[1][0]);
  check(seen > 12 && worst.every(([, r]) => r[0] <= 2), 'at 45 mph no roof or pillar moves more than 2 inches, on any model', worst.slice(0, 5).map(([k, r]) => `${k} ${r[0].toFixed(1)} (${r[1]})`).join(', '));
  check(Object.values(thin).every((v) => v > 0), 'with six dents at once no part of the skin passes through another', 'least room left ' + Math.min(...Object.values(thin)).toFixed(3));
}

// 4. nonsense, and garbage
{
  const m = shapeOf('sedan'), row = new Float32Array(ROW_N), odd = [NaN, Infinity, -Infinity, 0, 1e9, -1e9, 1e-30], out = { x: 0, z: 0 };
  let wrong = 0;
  const any = () => rnd() < 0.3 ? odd[(rnd() * odd.length) | 0] : (rnd() - 0.5) * 20;
  for (let k = 0; k < 4000; k++) {
    const d = new Dents();
    for (let i = 0; i < 8; i++) { if (i & 1) fold(d, any(), any(), any(), any(), any(), HL, HW); else foldAt(d, any(), any(), HL, HW, any(), any()); foldZone(d, i & 3, rnd(), HL, HW); }
    dentRow(d, m, 1, 1, row); pushAt(d, 0.7, 1.4, out);
    if (![...d.a, ...row, out.x, out.z].every((v) => Number.isFinite(v) && Math.abs(v) < 1e4)) wrong++;
  }
  check(wrong === 0, 'no numbers that are none come out of 32,000 made-up hits', `${wrong} bad`);
  const d = new Dents(), go = (n) => { for (let i = 0; i < n; i++) { fold(d, 0, -1, (i % 7) * 0.2 - 0.6, 0.2, 8, HL, HW); dentRow(d, m, 1, 1, row); pushAt(d, 0.7, 1.4, out); } };
  go(200000); const from = process.memoryUsage().heapUsed; go(50000); const grew = (process.memoryUsage().heapUsed - from) / 50000;
  check(grew < 12, 'a hit makes no garbage (the smallest object is 16 bytes)', `${grew.toFixed(2)} bytes a hit`);
}

// 5. the row number, and whose row it is
{
  const f = new Float32Array(1); let off = 0;
  for (let row = 0; row <= 64; row++) for (let fin = 0; fin < 4; fin++) for (let i = 0; i <= 20; i++) {
    const dust = i / 20 * 0.97; f[0] = dust + 2 * fin + 8 * row;
    const v = f[0], r = Math.floor(v * 0.125), rest = v - 8 * r, g = Math.floor(rest * 0.5);
    if (r !== row || g !== fin || Math.abs(rest - 2 * g - dust) > 1e-4) off++;
  }
  check(off === 0, 'row, paint finish and dust come back out of the one number they share, for 64 rows');
  const t = new T.DentTable(8, null), cars = Array.from({ length: 30 }, (_, i) => ({ dentRow: 0, d2: i * 10 }));
  let clash = 0, near = 0, steady = 0, had = null;
  for (let frame = 1; frame < 400; frame++) {
    const drawn = frame < 100 ? cars.slice(0, 6) : cars.filter(() => rnd() < 0.6), used = new Map();
    for (const c of drawn) { const r = t.row(c, frame, c.d2); if (!r) continue; if (r < 1 || r > 8) clash++; used.set(c, r); }
    if (new Set(used.values()).size !== used.size) clash++;
    if (frame < 100) { near += used.size === 6 ? 0 : 1; const k = [...used.values()].join(); if (had !== null && had !== k) steady++; had = k; }
  }
  check(clash === 0 && near === 0 && steady === 0, 'six hurt cars keep their rows, and no two drawn together ever share one', `clash ${clash}, without ${near}, moved ${steady}`);
  const sent = t.sent, v = new Float32Array(ROW_N).fill(1); t.write(1, v); t.flush(); t.write(1, v); t.flush(); t.flush();
  check(t.sent === sent + 1, 'the table goes to the video card only when something in it has changed');
  // A row is worked out again only when it must be: every way a car's damage changes has to be noticed.
  const u = new T.DentTable(1, null), mk = () => ({ z: new Float32Array(4), ex: new Float32Array(2), dents: new Dents(), scrL: 0, scrR: 0, b: 0, bits() { return this.b; } });
  const d = mk(), A = {}, B = {}, c1 = { dentRow: 0 }, c2 = { dentRow: 0 }; u.row(c1, 1, 1);
  const seen = (m = A, st = 1, burnt = false, dm = d) => u.same(1, dm, m, st, burnt), missed = [];
  const changes = { 'a dent': () => fold(d.dents, 0, -1, 0, 1, 12, HL, HW), 'the same dent deeper': () => fold(d.dents, 0, -1, 0, 1, 12, HL, HW), 'a zone': () => { d.z[2] = 0.3; }, 'a landing': () => { d.ex[1] = 0.2; }, 'a broken part': () => { d.b = 5; },
    'a scrape': () => { d.scrR = 0.2; }, 'dents cleared': () => d.dents.clear() };
  seen();
  for (const [k, f2] of Object.entries(changes)) { if (!seen()) missed.push('worked out again before ' + k); f2(); if (seen()) missed.push(k); }
  seen(); if (seen(B)) missed.push('another model'); if (seen(B, 1.1)) missed.push('another stretch'); if (seen(B, 1.1, true)) missed.push('burnt'); if (seen(B, 1.1, true, mk())) missed.push('repaired and hurt again');
  seen(); u.row(c2, 5, 1); if (seen()) missed.push('another car');
  check(!missed.length, 'a row is worked out again after every kind of change, and not otherwise', missed.join(', '));
}

// 6. the wire
{
  const hurt = () => ({ dents: new Dents(), ex: new Float32Array(2) }), m = shapeOf('sedan'), ra = new Float32Array(ROW_N), rb = new Float32Array(ROW_N), buf = new Uint8Array(W.DENTS_MAX_BYTES + 4), again = new Uint8Array(W.DENTS_MAX_BYTES + 4);
  let worst = 0, unlike = 0, longest = 0, off = 0;
  for (let k = 0; k < 3000; k++) {
    const d = hurt(), e = hurt(); d.dents.own = true; d.ex[0] = rnd() * 0.5;
    for (let i = 0; i < 1 + k % 8; i++) { const a = rnd() * 6.283; if (i & 1) foldAt(d.dents, (rnd() * 2 - 1) * HW, (rnd() * 2 - 1) * HL, HL, HW, 4 + rnd() * 25, 0.1 + rnd()); else fold(d.dents, Math.sin(a), Math.cos(a), (rnd() - 0.5) * 2, 0.1 + rnd() * 1.1, 4 + rnd() * 25, HL, HW); }
    const n = W.writeDents(d, buf, 2); longest = Math.max(longest, n);
    if (W.dentsLength(buf.subarray(0, 2 + n), 2) !== n) off++;
    W.readDents(e, buf, 2);
    if (W.writeDents(e, again, 2) !== n || again.subarray(2, 2 + n).some((v, i) => v !== buf[2 + i])) unlike++;
    const na = dentRow(d.dents, m, 1, 1, ra), nb = dentRow(e.dents, m, 1, 1, rb);
    // (Each dent alone: the plan's measure of how far the rounding moves a point.)
    for (let j = 0; j < 6; j++) { const p = [(rnd() * 2 - 1) * HW, rnd() * 1.4, (rnd() * 2 - 1) * HL], i = Math.floor(rnd() * d.dents.n), one = (t) => { const q = hurt().dents; q.a.set(t.a.subarray(i * DENT_N, (i + 1) * DENT_N)); q.n = 1; return q; };
      if (!d.dents.n) continue;
      dentRow(one(d.dents), m, 1, 1, ra); dentRow(one(e.dents), m, 1, 1, rb); const a = put(ra, 1, m.belt, p), b = put(rb, 1, m.belt, p); worst = Math.max(worst, Math.hypot(a[0] - b[0], a[2] - b[2]) / IN); }
    if (na !== nb) off++;
  }
  check(worst <= 3.5 && off === 0, 'sent and read, a dent moves no point by more than 3.5 inches', `${worst.toFixed(2)} in`);
  check(unlike === 0, 'what was read is written as the same bytes again', `${unlike} not`);
  let wrong = 0, taken = 0;
  for (let k = 0; k < 20000; k++) {
    const b = Uint8Array.from({ length: (rnd() * 45) | 0 }, () => rnd() * 256); if (b.length && rnd() < 0.8) b[0] = rnd() * 8;
    const l = W.dentsLength(b, 0); if (!l) continue; taken++;
    const e = hurt(); W.readDents(e, b, 0); dentRow(e.dents, m, 1, 1, rb);
    const a = e.dents.a, n = e.dents.n;
    if (l > b.length || n > MAX_DENTS || ![...a, ...rb, ...e.ex].every(Number.isFinite)) wrong++;
    for (let i = 0; i < n; i++) { const o = i * DENT_N; if (Math.abs(Math.hypot(a[o + 2], a[o + 3]) - 1) > 1e-5 || a[o + 5] < 0 || a[o + 5] > 0.931 || a[o + 4] < 0.09 || a[o + 4] > 1.2001 || Math.abs(a[o]) > 6.36 || Math.abs(a[o + 1]) > 6.36) wrong++; }
  }
  check(wrong === 0 && taken > 2000, 'made-up bytes never give a dent that cannot be', `${taken} taken, ${wrong} wrong`);
  const st = new ArrayBuffer(P.DENT_FRAME_MAX), eight = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]), out = new Uint8Array(8), s = P.blankPlayerState(); s.x = 12; s.mode = 2; s.vehicle = 3;
  P.encodePlayerState(s, st); P.writeDmgTail(st, eight); new Uint8Array(st).fill(0xaa, P.DENT_AT + 1); new Uint8Array(st)[P.DENT_AT] = P.DENT_MARK;
  check(P.readDmgTail(st, out) && out.join() === eight.join() && P.decodePlayerState(st).x === 12, 'an older page reads the same eight bytes from the longer frame');
}

// 7. taking them in (loaded only here: the garbage counted above must be the hits' own)
const N = await (async () => {
  const f = path.join(tmp, 'net.mjs');
  buildSync({ stdin: { contents: "export { Remote } from './src/net/remote'; export { TownDents, DentCar, encodeDents, decodeDents } from './src/net/dents'; export { CarDamage } from './src/ent/carDamage';", resolveDir: ROOT, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: f, logLevel: 'error', define: { 'import.meta.env': '{}' }, loader: { '.css': 'empty' } });
  globalThis.location ??= { search: '', hostname: '', href: 'http://localhost/' };
  return import(pathToFileURL(f).href);
})();
rmSync(tmp, { recursive: true, force: true });
{
  const longest = W.writeDents(((d) => { d.dents.own = true; d.dents.n = MAX_DENTS; return d; })(new N.CarDamage()), new Uint8Array(99), 0), f = N.encodeDents(N.DentCar.Traffic, 200, true, new Uint8Array(8 + longest).fill(7), 8 + longest), g = N.decodeDents(f);
  check(longest === W.DENTS_MAX_BYTES && f.byteLength <= P.MAX_PLAYER_FRAME_BYTES && P.DENT_FRAME_MAX === P.DENT_AT + 1 + longest && P.DENT_FRAME_MAX <= 87 && g.cls === 1 && g.car === 200 && g.news && g.bytes.length === 8 + longest, 'the longest messages fit', `${P.DENT_FRAME_MAX} bytes behind a state, ${f.byteLength} by themselves, of ${P.MAX_PLAYER_FRAME_BYTES}`);
  const { Remote, TownDents, CarDamage } = N, all8 = [100, 0, 0, 0, 0, 0, 0, 0];
  const heard = () => ({ dmg: null, dmgNew: false, dmgDue: 0, hear(tail, eight = all8) { const b = new Uint8Array(P.DENT_AT + tail.length); b[P.PLAYER_STATE_BYTES] = P.DMG_MARK; b.set(eight, P.PLAYER_STATE_BYTES + 1); b.set(tail, P.DENT_AT); Remote.prototype.hearDamage.call(this, b.buffer, 0); return this.dmg; } });
  const M = P.DENT_MARK, dent = [10, 40, 0, 200, 100, 0], good = [M, 1, 0, 0, ...dent];
  const h = heard(), is = (a, b) => !!a && a.join() === b.join();
  check(is(h.hear([]), [...all8, 255, 0, 0]) && is(h.hear(good), [...all8, 1, 0, 0, ...dent]) && is(h.hear([], [90, 0, 0, 0, 0, 0, 0, 0]), [90, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, ...dent]) && is(h.hear([], [0, 0, 0, 0, 0, 0, 0, 0]), [0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0]), "a player's dents are kept from frame to frame until all is well again");
  const lies = [[M, 200, 0, 0, ...dent], [M, 6, 255, 255, 9, 9], [M, 7, 0, 0, ...Array(42).fill(9)], [M], [M, 1], [M, 0, 0], [M + 1, 1, 0, 0, ...dent]], wrong = [];
  for (const t of lies) { const q = heard(); if (!is(q.hear(t), [...all8, 255, 0, 0])) wrong.push(t.slice(0, 4).join()); q.hear(good); if (!is(q.hear(t), [...all8, 1, 0, 0, ...dent])) wrong.push('after good ones ' + t.slice(0, 4).join()); }
  if (!is(heard().hear([...good, 1, 2, 3, 4, 5]), [...all8, 1, 0, 0, ...dent])) wrong.push('more behind them');
  check(wrong.length === 0, 'what is not dents is as if none had been sent, and what is behind them is dropped', wrong.join(' | '));
  const town = Object.create(TownDents.prototype); Object.assign(town, { stats: { put: 0 }, game: { vehicles: { brace() {}, showDamage() {} } } });
  const fine = (c) => { const d = c.dmg; if (!d) return true; const n = W.writeDents(d, new Uint8Array(4000), 0); return d.dents.n <= MAX_DENTS && [...d.dents.a, ...d.ex, ...d.z].every(Number.isFinite) && n <= W.DENTS_MAX_BYTES; };
  let off = 0, put = 0;
  for (let k = 0; k < 20000; k++) {
    const c = { dmg: null, hurtAt: 0, puppet: !!(k & 1) }, q = heard();
    for (let j = 0; j < 3; j++) {
      const t = Uint8Array.from({ length: (rnd() * 60) | 0 }, () => rnd() * 256); if (rnd() < 0.9) t[0] = M; if (rnd() < 0.7) t[1] = rnd() * 9;
      const b = q.hear(t, Array.from({ length: 8 }, () => rnd() * 256)); if (b.length > 8 + W.DENTS_MAX_BYTES) off++;
      town.put(c, b, !!(j & 1)); town.put(c, Uint8Array.from([...all8, ...t.subarray(1)]), false); if (c.dmg && c.dmg.dents.n) put++;
      if (!fine(c)) off++;
    }
  }
  const whole = { dmg: new CarDamage(), hurtAt: 0, puppet: true };
  for (const t of lies) town.put(whole, Uint8Array.from([...all8, ...t.slice(1)]), false);
  // (A count of 1 behind a wrong mark is dents all the same when it is handed over bare.)
  check(off === 0 && put > 5000 && whole.dmg.dents.n <= 1, 'made-up bytes behind a state frame never put a dent on a car that cannot be, or more than can be sent on', `${put} put, ${off} wrong`);
}
{
  // Whose dents a car gets that a player has left to the town (the host's side).
  const { Remote, TownDents, CarDamage } = N, car = (kind, x, dmg) => ({ spec: { kind }, x, z: 0, dmg }), d1 = new CarDamage(), d2 = new CarDamage();
  const ask = (shown, gone, left, kind = 'van', x = 0, now = 60000) => {
    const r = Object.assign(Object.create(Remote.prototype), { id: 3, car: null, left });
    return Object.assign(Object.create(TownDents.prototype), { held: { list: () => shown.map((s) => s[1]), shownSlot: (v) => ({ id: shown.find((s) => s[1] === v)[0], slot: 0 }) }, gone }).leftBy(r, kind, x, 0, now);
  };
  const left = (d, ago, kind = 'van') => ({ d, kind, at: 60000 - ago });
  const got = {
    'a held one left long ago': ask([[3, car('van', 1, d1)]], [], left(d2, 20000)) === d1,
    'a whole held one, another left just before': ask([[3, car('van', 1, null)]], [], left(d2, 5000)) === null,
    'one they got out of this moment': ask([[3, car('van', 1, null)]], [], left(d2, 200)) === d2,
    "another player's held one": ask([[4, car('van', 1, d1)]], [], null) === null,
    'another kind there': ask([[3, car('bus', 1, d1)]], [], left(d2, 5000)) === d2,
    'one that rolled on': ask([], [{ from: 3, v: car('van', 20, d1), at: 57000 }], left(d2, 9000)) === d1,
    'one they drove off in and left': ask([], [{ from: 3, v: car('van', 20, d1), at: 55000 }], left(d2, 1000)) === d2,
    'one that went long ago': ask([], [{ from: 3, v: car('van', 2, d1), at: 40000 }], null) === null,
    'their own, no job': ask([], [], left(d2, 9000)) === d2 && ask([], [], left(d2, 16000)) === null,
  };
  const bad = Object.keys(got).filter((k) => !got[k]);
  check(bad.length === 0, 'a car left to the town keeps the dents of that car, not of another', bad.join('; '));
}

console.log(bad ? `${bad} FAILED` : 'ALL PASS');
process.exit(bad ? 1 : 0);
