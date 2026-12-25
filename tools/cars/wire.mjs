// The F-150, the Outback and the RAV4 (Dec 22) in every message that names a car, both ways between this page and the last
// page that did not know them (OLD: the live one of Dec 21). Plain functions, no browser, a second or two.
//
//   node tools/cars/wire.mjs
//
// The two files a page packs and reads its cars with (src/net/protocol.ts and src/ent/vehicleSpecs.ts) import nothing, so the
// old pair is taken from git and run as it was. Without that commit (a copy with no history) the old half is SKIPPED, and said so.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transformSync } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OLD = '5fe84f5';
let bad = 0, n = 0;
const check = (ok, what, detail = '') => { n++; if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); };
const tmp = mkdtempSync(path.join(tmpdir(), 'pc-wire-'));
const load = async (name, text) => {
  const f = path.join(tmp, name + '.mjs');
  writeFileSync(f, transformSync(text, { loader: 'ts', format: 'esm' }).code);
  return import(pathToFileURL(f).href);
};
const FILES = { net: 'src/net/protocol.ts', cars: 'src/ent/vehicleSpecs.ts' };
const now = {}, old = {};
let haveOld = true;
for (const [k, f] of Object.entries(FILES)) {
  now[k] = await load('now-' + k, readFileSync(path.join(ROOT, f), 'utf8'));
  try { old[k] = await load('old-' + k, execFileSync('git', ['show', `${OLD}:${f}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { haveOld = false; }
}
const N = now.net, C = now.cars, REAL = ['f150', 'outback', 'rav4'], AS = { f150: 'pickup', outback: 'sedan', rav4: 'cmax' };
const bytes = (b) => Buffer.from(b instanceof ArrayBuffer ? new Uint8Array(b) : b).toString('hex');
const at = { x: 120.5, y: 3.2, z: -88.25, yaw: 1.25 };

// Each message: the page's own way of packing a car of `kind` in its paint number `p` (as src/net does it), and of reading it.
// A reader answers { kind, color }, or a text where the message carries only that.
const wheelOf = (A, code) => { const real = !!A.cars.REAL_BIT && code >= A.cars.REAL_BIT; return { index: real ? code & ~A.cars.REAL_BIT : code, real }; };
const codeOf = (A, kind) => A.cars.kindCode ? A.cars.kindCode(kind) : A.cars.KINDS.indexOf(kind);
const kindOf = (A, index, real) => A.cars.kindFrom ? A.cars.kindFrom(index, real) : A.cars.KINDS[index];
const paint = (A, w) => { const k = A.cars.fromWire(w.kind, w.paint), cols = A.cars.SPECS[k].colors; return { kind: k, color: cols[A.cars.paintFromWire ? A.cars.paintFromWire(w.kind, w.paint) : w.paint] ?? cols[0] }; };
const M = {
  traffic: {
    put: (A, kind, p) => {
      const w = A.cars.wireKind(kind, p), c = { ...A.net.blankTrafficCar(), ...at, id: 7, kind: w.kind, paint: w.paint, speed: 9, steer: 0.2, flags: 0x31 };
      const out = new Uint8Array(A.net.TRAFFIC_HEADER_BYTES + A.net.TRAFFIC_CAR_BYTES + 1), len = A.net.encodeTraffic(1234, [c], 1, [9], 1, out);
      return out.slice(0, len).buffer;
    },
    get: (A, b) => { const f = A.net.blankTrafficFrame(); if (!A.net.decodeTraffic(b, f) || f.n !== 1 || f.nStill !== 1 || f.cars[0].flags !== 0x31 || Math.abs(f.cars[0].x - at.x) > 0.06) return null; return paint(A, f.cars[0]); },
  },
  'a car left': {
    put: (A, kind, p) => { const w = A.cars.wireKind(kind, p); return A.net.encodeLeave(5, { ...A.net.blankTrafficCar(), ...at, id: 7, kind: w.kind, paint: w.paint }, 61); },
    get: (A, b) => { const l = A.net.decodeLeave(b); return l && l.health === 61 && l.token === 5 ? paint(A, l.car) : null; },
  },
  'a player driving': {
    put: (A, kind, p, damage = 9) => {
      const w = wheelOf(A, codeOf(A, kind));
      return A.net.encodePlayerState({ ...A.net.blankPlayerState(), ...at, mode: A.net.PlayerMode.Driving, vehicle: w.index + 1, real: w.real, color: A.cars.SPECS[kind].colors[p], pose: 5, damage });
    },
    get: (A, b) => { const s = A.net.decodePlayerState(b); return s && s.pose === 5 && s.damage === 9 && s.vehicle ? { kind: kindOf(A, s.vehicle - 1, s.real), color: s.color } : null; },
  },
  'cars held by a player': {
    put: (A, kind, p) => {
      const w = wheelOf(A, codeOf(A, kind)), c = { ...A.net.blankHeldCar(), ...at, slot: 7, damage: 13, kind: w.index, real: w.real, color: A.cars.SPECS[kind].colors[p] };
      return A.net.encodeHeld([c, { ...c, slot: 2 }], 2);
    },
    get: (A, b) => { const h = A.net.decodeHeld(b), c = h?.cars[0]; return c && h.cars.length === 2 && c.slot === 7 && h.cars[1].slot === 2 && c.damage === 13 ? { kind: kindOf(A, c.kind, c.real), color: c.color } : null; },
  },
};
const each = (A, f) => { const out = []; for (const k of A.cars.KINDS) A.cars.SPECS[k].colors.forEach((_, p) => { const e = f(k, p); if (e) out.push(`${k} paint ${p}: ${e}`); }); return out; };
const say = (r) => r ? `${r.kind} ${r.color?.toString(16)}` : 'unreadable';

// ── This page to this page: every kind in every paint ──
for (const [name, m] of Object.entries(M)) {
  // (A traffic record has sixteen kinds. The four newer cars and, since Dec 24, the bicycle and the scooter go as another; nothing else is past them.)
  const four = name === 'traffic' || name === 'a car left';
  const wrong = each(now, (k, p) => { if (four && C.wireKind(k, p).kind > 15) return ''; const r = m.get(now, m.put(now, k, p)); return r && r.kind === k && r.color === C.SPECS[k].colors[p] ? '' : `read as ${say(r)}`; });
  check(!wrong.length, `${name}: every kind and paint comes back as it was sent`, wrong.slice(0, 3).join('; '));
}
{
  // The bits by themselves: pose, damage and the real-car bit never touch one another; nor slot, damage and the bit.
  let clash = 0;
  for (let pose = 0; pose < 8; pose++) for (let damage = 0; damage < 16; damage++) for (const real of [false, true]) {
    const s = N.decodePlayerState(N.encodePlayerState({ ...N.blankPlayerState(), vehicle: 7, pose, damage, real }));
    if (s.pose !== pose || s.damage !== damage || s.real !== real) clash++;
    const h = N.decodeHeld(N.encodeHeld([{ ...N.blankHeldCar(), slot: pose, damage, real, kind: 6 }], 1)).cars[0];
    if (h.slot !== pose || h.damage !== damage || h.real !== real) clash++;
  }
  check(clash === 0, 'the real-car bit, the pose or slot, and the damage never disturb one another');
  // A ragdoll tail behind the 34 bytes.
  const buf = new ArrayBuffer(N.PLAYER_STATE_BYTES + N.RAG_TAIL_BYTES);
  N.encodePlayerState({ ...N.blankPlayerState(), vehicle: 7, real: true, damage: 4 }, buf);
  new Uint8Array(buf).fill(0x5a, N.PLAYER_STATE_BYTES);
  const s = N.decodePlayerState(buf);
  check(s.real && s.damage === 4 && s.vehicle === 7, 'a longer player frame (a tail behind it) reads the same');
}
{
  // The traffic record's 4 + 4 bits: no two cars in the game share a pair.
  const seen = new Map(), twice = each(now, (k, p) => { const w = C.wireKind(k, p), key = w.kind << 4 | w.paint, had = seen.get(key); seen.set(key, k + p); return had ? `the same as ${had}` : ''; });
  const own = twice.filter((t) => REAL.some((r) => t.startsWith(r + ' ')) || t.startsWith('engine '));
  check(!own.length, 'the engine and the real cars each have a kind and paint number to themselves in the traffic', own.join('; '));
  check(REAL.every((k) => C.SPECS[k].colors.every((_, p) => { const w = C.wireKind(k, p); return w.kind <= 15 && w.paint <= 15; })), 'and it fits the four bits each');
  check(REAL.every((k) => C.fromWire(C.wireKind(k, 99).kind, C.wireKind(k, 99).paint) === k), 'a paint number out of range still says the right car');
}
{
  // The two cycles (Dec 24): a number of their own in the traffic, which was a sedan's and a hatchback's until then.
  const own = new Map(), clash = each(now, (k, p) => { const w = C.wireKind(k, p), key = w.kind << 4 | w.paint, had = own.get(key); own.set(key, `${k} ${p}`); return w.kind > 15 || w.paint > 15 ? 'does not fit' : had && had !== `${k} ${p}` ? `the same as ${had}` : ''; });
  check(!clash.length, 'every kind the game has fits a traffic record, and no two cars share one', clash.slice(0, 3).join('; '));
  check(C.kindFrom(C.kindCode('bike'), false) === 'bike' && C.kindFrom(C.kindCode('scooter'), false) === 'scooter' && C.kindCode('bike') === C.KINDS.indexOf('bike'), 'and where a message has a whole byte the cycles keep their own numbers');
  // A colour no paint number says: beside the traffic, and behind a car that is left.
  const list = new Map([[7, 0xe85d75], [255, 0x000001], [1, 0xffffff]]), f = N.encodePaints(list), got = new Map([[3, 3]]);
  const u8 = new Uint8Array(f); u8[1] = 4;
  check(N.decodePaints(u8.buffer, got) && got.size === 3 && [...list].every(([k, v]) => got.get(k) === v) && f.length === 16, 'cars in a colour of their own: the list comes back as it was sent', `${f.length} bytes for three`);
  check(N.decodePaints(N.encodePaints(new Map()).buffer, got) && got.size === 0 && !N.decodePaints(u8.slice(0, 11).buffer, new Map()), 'an empty list empties it, a cut one is refused');
  const car = { ...N.blankTrafficCar(), ...at, kind: 0, paint: 0 }, l = N.decodeLeave(N.encodeLeave(5, car, 61, 0x9b59b6)), q = N.decodeLeave(N.encodeLeave(5, car, 61));
  check(l.color === 0x9b59b6 && l.health === 61 && l.token === 5 && q.color === -1 && N.encodeLeave(5, car, 61).byteLength === N.LEAVE_BYTES, 'a car left in a colour of its own says so; any other is as short as before');
}
{
  // North of z -2400, where sixteen bits end (Dec 24): cars, held cars and people come back where they are, on both sides of the line.
  const zs = [-2915.2, -2602.35, -2400.05, -2400, -2399.95, -1905, 61.5, 400, 870], off = [];
  const kept = (what, z, y, g) => { if (!g || Math.abs(g.z - z) > 0.03 || Math.abs((g.y ?? y) - y) > 0.011) off.push(`${what} at ${z}: ${g ? `${g.z.toFixed(2)}, ${g.y?.toFixed(2)}` : 'unreadable'}`); };
  for (const z of zs) for (const y of [-6, 0, 16.9]) {
    kept('left', z, y, N.decodeLeave(N.encodeLeave(1, { ...N.blankTrafficCar(), x: -523, y, z }, 100)).car);
    kept('held', z, y, N.decodeHeld(N.encodeHeld([{ ...N.blankHeldCar(), x: -523, y, z }], 1)).cars[0]);
  }
  const recs = zs.concat(zs).map((z, i) => { const p = { ...N.blankPed(), id: i + 1, x: 12, z, h: 1, speed: 1 }; N.quantPed(p); return p; }), out = new Uint8Array(4096);
  const len = N.encodePeople(true, recs, recs.length, out), f = { whole: false, n: 0, recs: [] }, ok = N.decodePeople(out.slice(0, len).buffer, f);
  recs.forEach((p, i) => kept('person', zs[i % zs.length], 0, ok ? { z: f.recs[i].z } : null));
  const south = N.encodePeople(true, recs.slice(3, 9), 6, out);
  check(!off.length, 'a car, a held car and a person are where they are, north of z -2400 too', off.slice(0, 4).join('; ') || `${len} bytes for ${recs.length} people`);
  check(south === N.PEOPLE_HEADER_BYTES + 6 * N.PED_BYTES, 'and people south of it cost what they did');
  if (haveOld) check(old.net.decodePeople(out.slice(0, len).buffer, { whole: false, n: 0, recs: [] }) !== false, 'an older page still reads the frame');
}
{
  // The rest of the messages with a place in them (Dec 24): both sides of the line; as long as ever south of it; and an older page has what it had.
  const heli = (z, lamp) => ({ ...N.blankHeli(), x: 5, y: 60, z, h: 1, lamp, who: 3, sx: 15, sz: z + 20 });
  const beat = (A, z, lamp) => { const out = new Uint8Array(600); return out.slice(0, A.net.encodePoliceBeat(2, [{ officer: 230, x: 5, y: 9, z }, { officer: 231, x: 5, y: 1, z: 40 }], 2, out, heli(z, lamp))).buffer; };
  const mark = (z) => ({ x: 5, z, r: 3, kind: 1, blip: true, target: false, tall: 8 }), thing = (z) => ({ step: 2, x: 5, z, yaw: 1, down: true }), hit = { target: 2, damage: 5, h: 1, flags: 1 };
  const PLACES = {
    bang: [(A, z) => A.net.encodeBang(5, z, 30), (A, b) => A.net.decodeBang(b)?.z],
    'wanted level': [(A, z) => A.net.encodeHeat(3, 8, 5, z), (A, b) => A.net.decodeHeat(b)?.z],
    crime: [(A, z) => A.net.encodePoliceCrime(2, 0, 1, 5, z), (A, b) => A.net.decodePoliceCrime(b)?.z],
    rocket: [(A, z) => A.net.encodeRocket(5, 3, z, 1, 2, 3), (A, b) => A.net.decodeRocket(b)?.z],
    bottle: [(A, z) => A.net.encodeSplash(5, 3, z, 1), (A, b) => A.net.decodeSplash(b)?.z],
    flame: [(A, z) => A.net.encodeFlame(true, 5, 3, z), (A, b) => A.net.decodeFlame(b)?.z],
    blast: [(A, z) => A.net.encodeBlast(5, 3, z, 8, 90, 2), (A, b) => A.net.decodeBlast(b)?.z],
    'taxi rider': [(A, z) => A.net.encodeJob({ ...N.blankJob(), job: 1, state: 1, x: 5, z }), (A, b) => A.net.decodeJob(b)?.z],
    firework: [(A, z) => A.net.encodeFirework({ type: 1, x: 5, y: 2, z, h: 50, c1: 1, c2: 2, scale: 1 }), (A, b) => A.net.decodeFirework(b)?.z],
    rounds: [(A, z) => A.net.encodeFire(2, Array.from({ length: 7 }, (_, i) => ({ end: 1, x: 5, y: i * 40, z: i === 3 ? 10 : z })), 7, [hit, hit, hit], 3), (A, b) => { const m = A.net.decodeFire(b); return m && m.hits.length === 3 && Math.abs(m.shots[3].z - 10) < 0.03 && m.shots.every((q, i) => Math.abs(q.y - i * 40) < 0.02) ? m.shots[6].z : undefined; }],
    'mission marks': [(A, z) => A.net.encodeCrewShow({ mission: 1, step: 2, what: 2, arg: 0, label: 0, mode: 0, urgent: false, value: 0, marks: Array.from({ length: 13 }, (_, i) => mark(i === 1 ? 10 : z)), rate: 1 }), (A, b) => { const m = A.net.decodeCrewShow(b)?.marks; return m && m.length >= 10 && Math.abs(m[1].z - 10) < 0.03 ? m[0].z : undefined; }],
    'mission people': [(A, z) => A.net.encodeCrewThings(1, Array.from({ length: 8 }, () => thing(z)), 8), (A, b) => { const m = A.net.decodeCrewThings(b)?.things; return m?.length === 8 && m[7].down ? m[7].z : undefined; }],
    "officer's round": [(A, z) => beat(A, z, 0), (A, b) => { const s = A.net.decodePoliceBeat(b)?.shots; return s && Math.abs(s[1].z - 40) < 0.03 && Math.abs(s[0].y - 9) < 0.02 ? s[0].z : undefined; }],
  };
  for (const lamp of [0, 1, 2]) PLACES[`helicopter, lamp ${lamp}`] = [(A, z) => beat(A, z, lamp), (A, b) => { const h = A.net.decodePoliceBeat(b)?.heli; return h && h.lamp === lamp && (lamp !== 1 || h.who === 3) && (lamp !== 2 || Math.abs(h.sz - h.z - 20) < 0.6) ? h.z : undefined; }];
  const off = [], big = [], other = [], unread = [];
  for (const [name, [put, get]] of Object.entries(PLACES)) for (const z of [-2914.9, -2602.35, -2400.05, -2400, -1905, 61.5, 870]) {
    const b = put(now, z), g = get(now, b);
    if (!(Math.abs(g - z) < 0.06)) off.push(`${name} at ${z}: ${g}`);
    if (b.byteLength > (name.startsWith('heli') || name.startsWith('officer') ? N.MAX_HOST_FRAME_BYTES : N.MAX_PLAYER_FRAME_BYTES)) big.push(`${name} ${b.byteLength}`);
    if (!haveOld) continue;
    if (z >= -2400 && bytes(b) !== bytes(put(old, z))) other.push(`${name} at ${z}`);
    // (Its helicopter is out of the sky up there, and an officer's round lands somewhere high over the sea; the rest is ON the line, as it was.)
    if (z < -2400.1 && !/^heli|^officer/.test(name) && !(Math.abs(get(old, b) + 2400) < 0.03)) unread.push(`${name} at ${z}: ${get(old, b)}`);
    if (z < -2400.1 && /^heli/.test(name)) { const m = old.net.decodePoliceBeat(b); if (!m || m.heli || m.shots.length !== 2) unread.push(`${name}: ${JSON.stringify(m?.heli)}`); }
  }
  check(!off.length, 'blasts, fires, rounds, searches, the helicopter, mission marks and a waiting rider are where they are, north of z -2400 too', off.slice(0, 4).join('; '));
  check(!big.length, 'and never too long for the service', big.join('; '));
  if (haveOld) { check(!other.length, 'south of it every one is sent byte for byte as before', other.slice(0, 4).join('; ')); check(!unread.length, 'and an older page reads them as it did', unread.slice(0, 4).join('; ')); }
  const keys = [-2914.9, -2533.9, -2401, -2399, 61.5, 361.9, 870].filter((z) => { const k = N.propKey(-549.1, z); return Math.min(Math.abs(N.propKeyZ(k) - z), Math.abs(N.propKeyNorthZ(k) - z)) > 0.03 || N.propKeyZ(k) > 877; });
  check(!keys.length, 'a hydrant or a bin has a number of its own up there', keys.join(', '));
}
check(N.PROTOCOL_VERSION === 6, 'the protocol version is still 6');
{
  const code = (k) => C.kindCode(k), k = (b) => C.kindFrom(b & ~C.REAL_BIT, b >= C.REAL_BIT);
  check(C.KINDS.every((x) => k(code(x)) === x), "a helper's \"get back in the car\" line names every car");
}

// ── This page and the old one ──
if (!haveOld) console.log(`SKIP  the old page (${OLD}) is not in this copy's history: nothing was checked against it`);
else {
  const O = old.cars, known = O.KINDS;
  check(known.every((k, i) => C.KINDS[i] === k) && C.KINDS.length === known.length + 3, 'the old kinds keep their numbers', `${known.length} then ${C.KINDS.length}`);
  check(known.every((k) => JSON.stringify(O.SPECS[k]) === JSON.stringify(C.SPECS[k])), 'and their sizes, paints and odds');
  const dice = []; for (let i = 0; i < 20000; i++) if (O.commonKind(i / 20000) !== C.commonKind(i / 20000)) dice.push(i);
  check(!dice.length, 'the dice for a parked or passing car mean what they did');
  for (const [name, m] of Object.entries(M)) {
    // (The cycles never fitted a traffic record: they arrived as whatever their number's low half meant. The page of Dec 24 is told a cycle, an older one a hatchback.)
    const cycle = (k) => (k === 'bike' || k === 'scooter') && !name.includes('player');
    if (!name.includes('player')) {
      const odd = ['bike', 'scooter'].flatMap((k) => C.SPECS[k].colors.map((_, p) => m.get(old, m.put(now, k, p)))).filter((x) => !x || x.kind !== 'hatch' || x.color !== O.SPECS.hatch.colors[0]);
      check(!odd.length, `${name}, new to old: a cycle is a hatchback in its first paint to it`, odd.map(say).slice(0, 3).join('; '));
    }
    const diff = each(old, (k, p) => cycle(k) ? '' : bytes(m.put(old, k, p)) === bytes(m.put(now, k, p)) ? '' : 'other bytes');
    check(!diff.length, `${name}: every car the old page knows is sent byte for byte as before`, diff.slice(0, 3).join('; '));
    const back = each(old, (k, p) => { const a = m.get(old, m.put(old, k, p)), b = m.get(now, m.put(old, k, p)); return say(a) === say(b) && b ? '' : `old reads ${say(a)}, this page ${say(b)}`; });
    check(!back.length, `${name}, old to new: read as the old page reads it`, back.slice(0, 3).join('; '));
    const size = m.put(old, 'pickup', 0).byteLength, lines = [];
    let ok = true;
    for (const k of REAL) C.SPECS[k].colors.forEach((c, p) => {
      const b = m.put(now, k, p), r = m.get(old, b), whole = name.includes('player');
      if (b.byteLength !== size) { ok = false; lines.push(`${k}: ${b.byteLength} bytes, not ${size}`); }
      if (!r || r.kind !== AS[k] || r.color !== (whole ? c : O.SPECS[AS[k]].colors[0])) { ok = false; lines.push(`${k} paint ${p} is ${say(r)} to it`); }
    });
    check(ok, `${name}, new to old: a pickup, a sedan and a C-Max, ${name.includes('player') ? 'in the right paint' : "in that kind's first paint"}, in ${size} bytes`, lines.slice(0, 3).join('; '));
  }
  {
    const car = { ...N.blankTrafficCar(), ...at, kind: 1, paint: 2 }, l = old.net.decodeLeave(N.encodeLeave(5, car, 61, 0x9b59b6));
    check(!!l && l.health === 61 && l.token === 5 && paint(old, l.car).color === O.SPECS.hatch.colors[2], 'an old host reads a car left in a colour of its own by its paint number');
    check(!old.net.decodeTraffic(N.encodePaints(new Map([[7, 1]])).buffer, old.net.blankTrafficFrame()) && !Object.values(old.net.WorldKind).includes(N.WorldKind.Paints), 'and the list of colours is nothing it knows');
  }
  // An old host reads the car a player leaves, and tells everybody about the one it made of it: a plain older car, on all screens alike.
  const passed = REAL.map((k) => { const l = old.net.decodeLeave(M['a car left'].put(now, k, 2)), r = paint(old, l.car); const w = O.wireKind(r.kind, O.SPECS[r.kind].colors.indexOf(r.color)); return paint(now, w).kind === AS[k]; });
  check(passed.every(Boolean), "through an old page's town a left F-150 comes back as the plain pickup it made of it (known and accepted)");
  // The crew's two frames.
  const show = { mission: 1, step: 2, what: 2, arg: 0, label: 0, mode: 0, urgent: false, value: 0, marks: [], rate: 1 };
  const args = C.KINDS.map((k) => old.net.decodeCrewShow(N.encodeCrewShow({ ...show, arg: C.kindCode(k) })).arg);
  check(known.every((k, i) => args[i] === i) && REAL.every((k) => O.KINDS[args[C.KINDS.indexOf(k)]] === undefined), 'an old helper reads "get back in the car" for the three, and every older car by name');
  const back = { flags: 1, health: 80, x: 1, y: 2, z: 3, yaw: 1, vx: 0, vz: 0 };
  check(REAL.every((k) => { const r = old.net.decodeCrewBack(N.encodeCrewBack(3, { ...back, kind: C.kindCode(k) & ~C.REAL_BIT })); return r && O.KINDS[r.kind] === AS[k] && r.health === 80; }), 'a lent car handed back to an old page is the kind it goes by');
  const sizes = ['PLAYER_STATE_BYTES', 'RAG_TAIL_BYTES', 'TRAFFIC_HEADER_BYTES', 'TRAFFIC_CAR_BYTES', 'HELD_HEADER_BYTES', 'HELD_CAR_BYTES', 'CREW_SHOW_BYTES', 'CREW_BACK_BYTES', 'MAX_PLAYER_FRAME_BYTES', 'PROTOCOL_VERSION'].filter((k) => old.net[k] !== N[k]);
  check(!sizes.length, 'message sizes, the service\'s cap and the version are the old page\'s', sizes.join(', '));
}

// ── Which kerbs and lanes get one (vehicleSpecs.ts realCar): off, none; on, a share, by place alone ──
{
  const spots = []; for (let i = 0; i < 40000; i++) spots.push([(i * 7.31) % 1900 - 950, (i * 13.77) % 2100 - 900]);
  check(C.REAL_CARS === false, 'the three are switched off (REAL_CARS)');
  check(C.KINDS.every((k) => spots.slice(0, 500).every(([x, z]) => C.realCar(k, x, z, false) === k)), 'off, every car is what the dice said');
  const share = (k) => spots.filter(([x, z]) => C.realCar(k, x, z, true) !== k).length / spots.length;
  const s = { pickup: share('pickup'), sedan: share('sedan'), hatch: share('hatch') };
  check(Math.abs(s.pickup - 0.4) < 0.02 && Math.abs(s.sedan - 0.25) < 0.02 && Math.abs(s.hatch - 0.3) < 0.02, 'on, that share of the pickups, sedans and hatches', Object.entries(s).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`).join(', '));
  const others = C.KINDS.filter((k) => !(k in s));
  check(others.every((k) => spots.slice(0, 2000).every(([x, z]) => C.realCar(k, x, z, true) === k)), 'and no other kind, the C-Max too');
  check(spots.every(([x, z]) => C.realCar('pickup', x, z, true) === C.realCar('pickup', x + 1e-7, z - 1e-7, true)), "a last decimal's difference does not change the answer");
  const all = (C.SPECS.pickup.common * s.pickup + C.SPECS.sedan.common * s.sedan + C.SPECS.hatch.common * s.hatch) / Object.values(C.SPECS).reduce((a, v) => a + v.common, 0);
  console.log(`NOTE  on, ${(all * 100).toFixed(1)}% of all ordinary cars would be one of the three`);
  for (const f of ['src/core/game.ts', 'src/world/progress.ts', 'src/sim/traffic.ts', 'src/sim/streetTraffic.ts', 'src/sim/farTraffic.ts']) {
    if (!/realCar\((kind|dice), /.test(readFileSync(path.join(ROOT, f), 'utf8'))) check(false, `${f} asks realCar for its cars`);
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(`\n${n - bad} of ${n} passed`);
process.exit(bad ? 1 : 0);
