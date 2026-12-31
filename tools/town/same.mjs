// Proves that work on Tepid Falls left the rest of the town alone: compares it with the town at a commit (b28603c, live on Dec 30 2026).
//
//   node tools/town/same.mjs                       the plan: every lot, business, road, junction and parking place. No browser, seconds.
//   node tools/town/same.mjs --built high          the built town too: every wall, tree, post, shop door and hidden thing, in a browser.
//   node tools/town/same.mjs --built low           (the phone picture plants fewer trees, so it is its own check)
//   node tools/town/same.mjs --try rows.json       with these rows as ADDED_FOOTPRINTS: does anything already there move?
//   --built high --xmas                            with the December decorations up: the presents too
//   --base <commit>                                compare with another commit
//
// What is meant to have changed is in changes.json beside this file; anything else that differs is a failure. Nothing here goes online.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BASE, HERE, ROOT, checkoutOf, dump, oriOf, toOri } from './lib.mjs';

const args = process.argv.slice(2), flag = (k) => { const i = args.indexOf('--' + k); return i < 0 ? '' : args[i + 1] ?? ''; };
const base = flag('base') || BASE, built = flag('built'), tryFile = flag('try'), xmas = args.includes('--xmas');
const CH = JSON.parse(fs.readFileSync(path.join(HERE, 'changes.json'), 'utf8'));
const near = (list, x, z) => list.some((s) => Math.hypot(s.x - x, s.z - z) <= s.r);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Main Street's kerbs, where new lamp posts and bike hoops stand (nothing may be missing there).
const STRIPS = [{ x0: 61.9, x1: 62.7, z0: -2062, z1: -1633 }, { x0: 77.3, x1: 78.1, z0: -2062, z1: -1633 }];
// The big parking lot behind Main Street and the one across from it (townLot.ts): its own stalls, islands, lamps and maples.
const LOTS = [{ x0: 21, x1: 48.4, z0: -1938, z1: -1774 }, { x0: -22.4, x1: 5.5, z0: -1861.5, z1: -1805.5 }];
const inside = (list, x, z) => list.some((s) => x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1);
// The utility poles (poleData.ts): new posts, and only where the table says.
const POLES = [];
for (const [, v] of fs.readFileSync(path.join(ROOT, 'src/world/poleData.ts'), 'utf8').matchAll(/^\[([-\d,]+)\]/gm)) { const q = v.split(',').map(Number); let x = 0, z = 0; for (let i = 1; i + 1 < q.length; i += 2) { x += q[i] / 20; z += q[i + 1] / 20; POLES.push({ x, z, r: 0.03 }); } }
let bad = 0, meant = 0;
const fail = (s) => { if (++bad <= 40) console.log('  DIFFERS ' + s); };
const note = (s) => { meant++; console.log('  meant   ' + s); };
const line = (what, n) => console.log(`${what}: ${n} compared`);

const old = await dump(checkoutOf(base)), now = await dump(ROOT, tryFile ? JSON.parse(fs.readFileSync(tryFile, 'utf8')) : null);

// Lots: the old list must be the start of the new one, entry for entry (their looks are seeded by their place in it).
line('lots', old.lots.length);
for (let i = 0; i < old.lots.length; i++) {
  const a = old.lots[i], b = now.lots[i];
  if (!b) { fail(`lot ${i} is missing`); continue; }
  const { gone, added, ...bare } = b, o = oriOf(a);
  if (!eq(a, bare) || added) fail(`lot ${i} at ${o.cx.toFixed(1)}, ${o.cz.toFixed(1)}`);
  else if (gone) (CH.gone.some((g) => toOri(o, g.x, g.z) === 0) ? note : fail)(`lot ${i} at ${o.cx.toFixed(1)}, ${o.cz.toFixed(1)} is taken down`);
}
for (const g of CH.gone) if (!now.lots.some((l) => l.gone && toOri(oriOf(l), g.x, g.z) === 0)) fail(`nothing is taken down at ${g.x}, ${g.z}`);
const extra = now.lots.slice(old.lots.length);
for (const l of extra) if (!l.added) fail(`a new lot in the list that is not one of ADDED_FOOTPRINTS: ${JSON.stringify(l).slice(0, 160)}`);
console.log(`lots added at the end: ${extra.length}`);

line('businesses', old.places.length);
if (old.places.length !== now.places.length) fail(`${old.places.length} businesses then, ${now.places.length} now`);
old.places.forEach((a, i) => {
  const b = now.places[i], m = CH.moved.find((q) => q.name === a.name);
  if (m && b && b.name === a.name && b.id === a.id && b.placed && Math.hypot(b.x - m.x, b.z - m.z) < 12) { note(`${a.name}: ${a.x.toFixed(1)}, ${a.z.toFixed(1)} to ${b.x.toFixed(1)}, ${b.z.toFixed(1)}`); return; }
  if (!eq(a, b)) fail(`business ${a.name}: ${JSON.stringify(a)} is now ${JSON.stringify(b)}`);
});
console.log(`  placed: ${now.places.filter((p) => p.placed && !p.open).length} at buildings, ${now.places.filter((p) => p.placed && p.open).length} on open ground, ${now.places.filter((p) => !p.placed).length} not placed`);
for (const k of ['island', 'nodes', 'edges', 'gridEdges', 'parking', 'parkingOld', 'reserved']) {
  line({ island: 'island lots', nodes: 'junctions', edges: 'roads', gridEdges: 'old-plan streets', parking: 'parking places', parkingOld: 'other parking places', reserved: 'set-piece sites' }[k], old[k].length);
  // (A stall of the parking lot may be new at the end, or take the place of one that was in the lot before.)
  const lot = k === 'parking' ? now[k].filter((p, i) => inside(LOTS, p[0], p[1]) && !eq(p, old[k][i]) && (i >= old[k].length || inside(LOTS, old[k][i][0], old[k][i][1]))) : [];
  if (lot.length) note(`${lot.length} stalls in the parking lot`);
  if (old[k].length !== now[k].length - lot.filter((p) => now[k].indexOf(p) >= old[k].length).length) fail(`${k}: ${old[k].length} then, ${now[k].length} now`);
  old[k].forEach((a, i) => { if (!eq(a, now[k][i]) && !lot.includes(now[k][i])) fail(`${k} ${i}`); });
}

if (built) {
  const [A, B] = [await stand(checkoutOf(base)), await stand(ROOT)];
  // Things are compared as a set: the same thing in the same place, however many were built before it.
  for (const k of ['walls', 'things', 'trees', 'doors', 'finds']) {
    const left = new Map(), at = new Map();
    for (const q of A[k]) { const s = JSON.stringify(q); left.set(s, (left.get(s) ?? 0) + 1); at.set(s, q); }
    const more = [];
    for (const q of B[k]) { const s = JSON.stringify(q), n = left.get(s) ?? 0; if (n) left.set(s, n - 1); else more.push(q); }
    const less = [...left].flatMap(([s, n]) => Array(n).fill(at.get(s)));
    line({ walls: 'walls', things: 'trees, posts, lamps and benches one can walk into', trees: 'trees', doors: 'street doors', finds: 'shops to rent, machines, targets, docks, ducks, presents, sign sheets' }[k], A[k].length);
    const pos = (q) => k === 'walls' ? [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2] : k === 'doors' || k === 'things' ? [q[0], q[1]] : [q[1], q[2]];
    for (const [list, word] of [[less, 'no longer there'], [more, 'new']]) {
      const ok = list.filter((q) => near(CH.sites, ...pos(q)) || ((k === 'things' || k === 'trees') && inside(LOTS, ...pos(q))) || (list === more && q[4] === 'post' && near(POLES, ...pos(q))) || (list === more && STRIPS.some((s) => pos(q)[0] > s.x0 && pos(q)[0] < s.x1 && pos(q)[1] > s.z0 && pos(q)[1] < s.z1)) || (k === 'doors' && near(CH.moved.map((m) => ({ ...m, r: 4 })), ...pos(q))) || extra.some((l) => toOri(oriOf(l), ...pos(q)) < 3));
      if (ok.length) note(`${ok.length} ${k} ${word} at the sites that changed`);
      for (const q of list) if (!ok.includes(q)) fail(`${k} ${word}: ${JSON.stringify(q)}`);
    }
  }
  if (A.errors.length || B.errors.length) fail('page errors: ' + JSON.stringify([...A.errors, ...B.errors]).slice(0, 600));
}
console.log(bad ? `\nFAIL: ${bad} differences that are not in changes.json` : `\nok: the same as ${base}, but for ${meant} meant changes`);
process.exit(bad ? 1 : 0);

/** Build the town in a browser and list what stands in it. */
async function stand(root) {
  const { boot } = await import(pathToFileURL(path.join(root, 'tools', 'pw.mjs')).href);
  const t = await boot({ query: `net=0&save=0&stage=4&season=${xmas ? 'winter' : 'summer'}&xmas=${xmas ? 1 : 0}&q=${built}`, mobile: built === 'low', timeout: 240000 });
  try {
    const r = await t.page.evaluate(async () => {
      const g = window.__game.game, n = (v) => Math.round(v * 100) / 100, { mainlandLots } = await import('/src/world/mainlandBuildings.ts');
      let ground = null;
      window.__game.teleport(70, -1900, 0); window.__game.step(150); // (the bike docks are put out when somebody comes near)
      for (const p of g.world.parts) if (Array.isArray(p.stood)) ground = p;
      return {
        walls: g.col.allBoxes.map((b) => [n(b.x0), n(b.z0), n(b.x1), n(b.z1), n(b.y0), n(b.y1)]),
        things: g.col.allProps.map((p) => [n(p.x), n(p.z), n(p.r), n(p.h), p.kind]),
        trees: ground ? ground.stood.map(([s, x, z]) => [s, n(x), n(z)]) : [],
        doors: mainlandLots(g.plan).flatMap((l) => (l.doors ?? []).map((d) => [n(d.x), n(d.z), n(d.nx), n(d.nz), n(d.sw), !!d.opt, !!d.used])),
        finds: [
          ...g.todo.stores.list().map((s) => ['shop ' + s.id, n(s.x), n(s.z)]),
          ...(g.world.parts.find((p) => Array.isArray(p.sites))?.sites ?? []).flatMap((s) => [['machine ' + s.id, n(s.x), n(s.z)], ['target ' + s.id, n(s.tx), n(s.tz)]]),
          ...(g.rentals?.docks ?? []).map((d) => ['dock', n(d.x), n(d.z)]), ...g.todo.jobs.ducks.map((d) => ['duck', n(d.x), n(d.z)]),
          ...(g.christmas?.presents ?? []).map((d, i) => ['present ' + i, n(d.x), n(d.z)]),
          // The lettered sheets are painted beforehand for these lists of names (paintFiles.ts): a new list means painting them again.
          ...['shop-boards', 'shop-signs'].map((k) => [k + ' ' + String(g.scene.getObjectByName(k)?.userData.paintKey).split(':').slice(1).join(':'), 0, 0]),
        ],
      };
    });
    if (!r.trees.length) t.errors.push('no trees found');
    return { ...r, errors: t.errors };
  } finally { await t.close(); }
}
