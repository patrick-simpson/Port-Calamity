// The F-150, the Outback and the RAV4 as files: what the game does without them, and that dropping them in is all it takes.
//
//   PW_GPU=low node tools/cars/late.mjs            (about five minutes; exits 1 on a FAIL)
//
// The files are made up here: each new kind gets its base kind's own model under its name, and cars_far2.glb is cars_far.glb
// with the nodes renamed. They are laid over public/models by the test browser only, and so is the switch; nothing is written.
// Files of these kinds that are in the folder already make no difference here.
//  1. No file: nothing is asked for, no error; the car stands in the base kind's own draws, so it costs none; it has its own
//     size and wheels; with no base file either (?glb=0) the stand-in shape is drawn.
//  2. Files there, the switch (REAL_CARS) off: still nothing asked for until such a car is in the scene, then the far file and
//     its own, in that order, and it draws itself.
//  3. The switch on: nothing asked for on the title card, cars_far2.glb as soon as the game is played.
//  4. A phone: cars_far2.glb and never a car's own file; with ?lowbase=1 not even that, and the base kind is drawn.
import fs from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const M = path.join(ROOT, 'public', 'models'), BASE = { f150: 'pickup', outback: 'sedan', rav4: 'cmax' }, REAL = Object.keys(BASE);
let bad = 0, n = 0;
const check = (ok, what, detail = '') => { n++; if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail !== '' ? '  [' + detail + ']' : ''}`); };

/** cars_far.glb with a base kind's nodes under the new kind's name, and only those in the scene. */
function far2() {
  const d = fs.readFileSync(path.join(M, 'cars_far.glb')), len = d.readUInt32LE(12), g = JSON.parse(d.subarray(20, 20 + len).toString('utf8')), bin = d.subarray(20 + len);
  const keep = [];
  g.nodes.forEach((x, i) => { for (const k of REAL) if (x.name.startsWith(BASE[k] + '_')) { x.name = k + x.name.slice(BASE[k].length); keep.push(i); break; } });
  g.scenes[0].nodes = keep;
  let js = Buffer.from(JSON.stringify(g)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + js.length + bin.length, 8); head.writeUInt32LE(js.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, js, bin]);
}
const TRIAL = { 'cars_far2.glb': far2() };
for (const k of REAL) for (const e of ['.glb', '_n.webp', '_o.webp']) TRIAL[k + e] = fs.readFileSync(path.join(M, BASE[k] + e));

async function open({ query = '', files = false, real = false } = {}) {
  const t = await boot({ start: false, wait: false, width: 960, height: 540, query: `net=0&save=0&xmas=0&season=summer&stage=4&fetchworker=0&have=${Object.keys(TRIAL).map((f) => (files ? '' : '-') + f).join(',')}${query ? '&' + query : ''}` });
  t.asked = [];
  t.page.on('request', (r) => { const f = /\/models\/([^/?]+)/.exec(r.url())?.[1]; if (f && (f === 'cars_far2.glb' || REAL.some((k) => f.startsWith(k)))) t.asked.push(f); });
  if (files) await t.page.route(/\/models\/(cars_far2|f150|outback|rav4)/, (r) => { const f = /\/models\/([^/?]+)/.exec(r.request().url())[1]; return TRIAL[f] ? r.fulfill({ body: TRIAL[f], contentType: f.endsWith('.glb') ? 'model/gltf-binary' : 'image/webp' }) : r.fulfill({ status: 404 }); });
  await t.page.route('**/src/ent/vehicleSpecs.ts*', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/REAL_CARS(: boolean)? = (false|true)/, `REAL_CARS = ${real}`) }); });
  t.errors.length = 0;
  await t.page.goto(t.url, { waitUntil: 'load' });
  await t.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 180000 });
  await t.page.waitForTimeout(3000);
  t.play = async () => { await t.page.evaluate(() => { window.__game.start(); window.__game.freeze(true); window.__game.step(3); }); await t.game((g) => { g.setTime(13); g.setWeather('clear'); g.teleport(-44, 30, 0); g.step(10); }); };
  // One of a kind on the open street with the camera on it, everything else gone.
  t.stand = (kind) => t.game((g, k) => { const V = g.game.vehicles; for (const v of [...V.list]) V.remove(v); const v = V.spawn(k, -30, 60, 0); g.view(-23, 1.6, 66, -30, 0.8, 60); g.step(4); for (const o of [...V.list]) if (o !== v) V.remove(o); g.step(1); }, kind);
  t.of = (kind) => t.game((g, k) => {
    const V = g.game.vehicles, b = V.batches.get(k), a = V.assets.get(k), all = V.batchList.flatMap((x) => x.sets), v = V.list.find((c) => c.spec.kind === k);
    const s = v && b ? b.draw[v.lod] : null;
    return { own: b ? b.sets.length : -1, lods: a ? a.lods.length : 0, maps: !!a?.maps, from: s ? V.batchList.find((x) => x.sets.includes(s))?.kind : null, drawn: s ? s.n : 0, cars: V.list.length, fit: v ? (b.fit[v.lod]?.toArray().map((q) => +q.toFixed(3)) ?? null) : null, sets: all.length, wheels: V.wheelSets.map((w) => w.n).filter(Boolean), seat: b ? +b.model.seat.z.toFixed(2) : null, calls: all.filter((x) => x.n).reduce((q, x) => q + x.body.length, 0) + V.wheelSets.filter((w) => w.n).length, meshes: all.reduce((q, x) => q + x.body.length, 0) + V.wheelSets.length };
  }, kind);
  t.until = (kind, own, ms = 60000) => t.page.waitForFunction(([k, own]) => { const b = window.__game.game.vehicles.batches.get(k); return b && b.sets.length === own; }, [kind, own], { timeout: ms, polling: 300 }).then(() => true, () => false);
  t.bad = () => t.errors.filter((e) => !/403|font/.test(e));
  return t;
}

{ // 1
  const t = await open({ query: 'q=high' });
  await t.play();
  await t.page.waitForFunction(() => { const a = window.__game.game.vehicles.assets; return ['pickup', 'sedan', 'cmax'].every((k) => a.get(k)?.lods.length === 3); }, null, { timeout: 180000, polling: 500 });
  await t.page.waitForTimeout(2500);
  for (const k of REAL) {
    await t.stand(BASE[k]); await t.step(3); const was = await t.of(BASE[k]);
    await t.stand(k); await t.step(3); const r = await t.of(k);
    check(r.own === 0 && r.from === BASE[k] && r.drawn === 1, `no file: a ${k} is drawn as the ${BASE[k]}, in its own draws`, `stretched ${r.fit?.join(' x ')}`);
    check(r.calls === was.calls && r.meshes === was.meshes, `no file: a ${k} costs no draw more than a ${BASE[k]}, and no mesh of its own`, `${was.calls} and ${r.calls} draws`);
  }
  await t.page.waitForTimeout(1500); await t.step(3);
  check(!t.asked.length, 'no file: none is asked for', t.asked.join(' '));
  check(!t.bad().length, 'no file: no error on the page', t.bad().slice(0, 2).join(' | '));
  await t.close();
  const g = await open({ query: 'q=low&glb=0' });
  await g.play(); await g.stand('f150'); const r = await g.of('f150');
  check(r.own === 1 && r.from === 'f150' && r.drawn === 1 && !g.bad().length, 'no model files at all (?glb=0): the stand-in shape is drawn', JSON.stringify(r));
  await g.close();
}
{ // 2
  const t = await open({ query: 'q=high', files: true });
  await t.play();
  await t.page.waitForTimeout(6000); await t.step(5);
  check(!t.asked.length, 'files there, switch off: none is asked for while no such car is about', t.asked.join(' '));
  for (const k of REAL) {
    await t.stand(k); const first = await t.of(k); await t.step(2);
    const ok = await t.until(k, 3, 180000);
    await t.step(3); const r = await t.of(k);
    check(ok && r.lods === 3 && r.maps && r.from === k && r.fit === null, `files there: a ${k} draws itself, with its pictures`, `at first as the ${first.from ?? '?'}; asked for ${t.asked.join(' ')}`);
  }
  check(t.asked[0] === 'cars_far2.glb' && t.asked.filter((f) => f === 'cars_far2.glb').length === 1, 'files there: the far file first, and once', t.asked.join(' '));
  check(!t.bad().length, 'files there: no error on the page', t.bad().slice(0, 2).join(' | '));
  await t.close();
}
{ // 3
  const t = await open({ query: 'q=low', files: true, real: true });
  check(!t.asked.length, 'switch on, a phone: nothing is asked for on the title card', t.asked.join(' '));
  await t.play(); await t.page.waitForTimeout(4000); await t.step(3);
  check(t.asked.join() === 'cars_far2.glb', 'switch on, a phone: the far file as soon as the game is played, and nothing else', t.asked.join(' '));
  for (const k of REAL) { await t.stand(k); await t.step(3); const r = await t.of(k); check(r.own === 1 && r.from === k && r.lods === 1, `a phone: a ${k} is its own far level`, JSON.stringify(r.wheels)); }
  await t.page.waitForTimeout(1500); await t.step(3);
  check(t.asked.join() === 'cars_far2.glb' && !t.bad().length, 'a phone: no car\'s own file, no error', t.asked.concat(t.bad()).join(' '));
  await t.close();
}
{ // 4
  const t = await open({ query: 'q=low&lowbase=1', files: true, real: true });
  await t.play(); await t.stand('outback'); await t.page.waitForTimeout(3000); await t.step(3); const r = await t.of('outback');
  check(!t.asked.length && r.from === 'sedan' && r.own === 0, 'the phone switch: the base kind is drawn and nothing is fetched', t.asked.join(' ') + ' ' + JSON.stringify(r.fit));
  await t.close();
}
console.log(`\n${n - bad} of ${n} passed`);
process.exit(bad ? 1 : 0);
