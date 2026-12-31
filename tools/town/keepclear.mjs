// The keep-clear list: everything in Tepid Falls that must have no building put on it. Read out of the running game (nothing here is typed in by
// hand, so nothing is forgotten when a mission moves) and written to keepclear.json, which check.mjs holds every added building against.
//
//   node tools/town/keepclear.mjs            write the list again (after a change to missions, races, launchers, buses, finds, townsfolk ...)
//   node tools/town/keepclear.mjs --check    only say whether the list in the file is still the game's
//
// Entries: { what, x, z, r } a spot and the metres round it; { what, line: [x, z, x, z, ...], r } a way and the metres either side of it;
// { what, rect: [x0, z0, x1, z1] }. Only the mainland (z below -950).
import fs from 'node:fs';
import path from 'node:path';
import { boot } from '../pw.mjs';
import { HERE } from './lib.mjs';

const FILE = path.join(HERE, 'keepclear.json');
const t = await boot({ query: 'net=0&save=0&stage=4&season=summer&xmas=0&q=low', timeout: 240000 });
let list;
try {
  list = await t.page.evaluate(async () => {
    const src = (f) => import('/src/' + f + '.ts');
    const g = window.__game.game, td = g.todo, G = g.plan.streets, out = [], n = (v) => Math.round(v * 10) / 10;
    const land = (z) => z < -950;
    const spot = (what, p, r) => { if (p && Number.isFinite(p.x) && Number.isFinite(p.z) && land(p.z)) out.push({ what, x: n(p.x), z: n(p.z), r }); };
    const way = (what, pts, r) => { const l = pts.filter((p) => land(p.z)); if (l.length > 1) out.push({ what, line: l.flatMap((p) => [n(p.x), n(p.z)]), r }); };
    const rect = (what, q, m = 0) => { if (land(q.z0)) out.push({ what, rect: [n(q.x0 - m), n(q.z0 - m), n(q.x1 + m), n(q.z1 + m)] }); };
    const part = (test) => [...g.world.parts, ...g.systems].find(test);
    const need = (v, what) => { if (!v) throw new Error('keep-clear list: cannot find ' + what); return v; };
    /** A street with its sidewalks, from corner to corner by the shortest way. */
    const streetWay = (what, pts) => {
      for (let k = 0; k + 1 < pts.length; k++) {
        if (!land(pts[k].z) || !land(pts[k + 1].z)) continue;
        const ids = G.findPath(G.nearestNode(pts[k].x, pts[k].z).id, G.nearestNode(pts[k + 1].x, pts[k + 1].z).id, 9);
        for (let i = 0; i + 1 < ids.length; i++) {
          const e = G.nodes[ids[i]].edges.map((q) => G.edges[q]).find((q) => (q.a === ids[i] && q.b === ids[i + 1]) || (q.b === ids[i] && q.a === ids[i + 1]));
          if (e) roads.add(e.id);
        }
      }
      for (const id of roads) { const e = G.edges[id], q = []; for (let s = 0; s <= e.len; s += Math.max(6, e.len / 60)) q.push(G.pointAt(e, s)); q.push(G.pointAt(e, e.len)); way(what, q, n(e.hw + 1.5)); }
      roads.clear();
    };
    const roads = new Set();

    // Finds and things to pick up.
    const F = await src('game/findsData');
    F.DUCK_SPOTS.forEach(([x, z], i) => spot('small duck ' + i, { x, z }, 2.5));
    F.RECEIPT_SPOTS.forEach(([x, z], i) => spot('receipt ' + i, { x, z }, 2.5));
    td.jobs.ducks.forEach((d, i) => spot('golden duck ' + i, d, 3));
    // Missions: every point any step names, with its own reach; the routes that are worked out when they are needed too.
    const S = await src('game/missions'), st = S.story(g);
    for (const [k, v] of Object.entries(st.givers)) spot('mission giver ' + k, v.at, 4);
    for (const m of st.missions) {
      const walk = (v, r, key) => {
        if (typeof v === 'function') { if (key === 'route' || key === 'at' || key === 'cps' || key === 'items') { let q = null; try { q = v(g); } catch { return; } if (Array.isArray(q)) { way(`mission ${m.id} way`, q, 5); } else walk(q, r, key); } return; }
        if (!v || typeof v !== 'object') return;
        if (typeof v.x === 'number' && typeof v.z === 'number') { spot(`mission ${m.id}`, v, Math.min(12, Math.max(4, r))); return; }
        for (const [k, q] of Object.entries(v)) walk(q, typeof v.r === 'number' ? v.r : r, k);
      };
      walk(m.steps, 4, '');
    }
    // Races: start, checkpoints and the streets between them, as the game works them out.
    for (const r of td.jobs.races) { const pts = [r.start, ...r.cps]; pts.forEach((p) => spot(`race ${r.name}`, p, 9)); streetWay(`race ${r.name}`, pts); }
    // Launchers: the machine, its target, and the air between.
    const L = need(part((p) => Array.isArray(p.sites) && p.sites[0]?.aimV !== undefined), 'the launchers');
    for (const s of L.sites) { spot('launcher ' + s.id, s, 9); if (s.target) { spot('launcher target ' + s.id, { x: s.tx, z: s.tz }, 12); if (land(s.z)) way('launcher run ' + s.id, [s, { x: s.tx, z: s.tz }], 7); } }
    // Buses: stops, and the way they drive.
    for (const s of g.bus.stations) spot('bus stop ' + s.name, s, 4);
    for (const r of g.bus.routes) for (const s of r.stops) spot('bus standing', s, 7);
    for (const r of g.bus.routes) { for (const id of r.edges) if (G.edges[id].land === 1) roads.add(id); streetWay('bus way ' + r.def.short, []); }
    // Trains: the line, the platforms, the yard.
    const R = await src('world/railway');
    if (R.RAILWAY) {
      const thin = (a, k) => { const q = []; for (let i = 0; i < a.length / 2; i += k) q.push({ x: a[i * 2], z: a[i * 2 + 1] }); q.push({ x: a[a.length - 2], z: a[a.length - 1] }); return q; };
      way('railway', thin(R.RAILWAY.main, 12), 6); way('railway yard', thin(R.RAILWAY.lead, 12), 6);
      R.RAILWAY.sidings.forEach((q) => way('railway siding', thin(q, 12), 6));
      for (const s of R.STATIONS) if (land(s.z)) way('station ' + s.name, [-28, 28].map((u) => ({ x: s.x + Math.sin(s.h) * u, z: s.z + Math.cos(s.h) * u })), 14);
    }
    // Filling stations.
    const P = await src('world/stationSites');
    for (const s of P.STATIONS) rect('filling station ' + s.name, P.siteRect(s, 2));
    // Townsfolk: where they stop and every walk between.
    const T = await src('game/townsfolkData');
    for (const f of T.TF_ROUTES) { for (const s of f.stops) spot(`${f.id} at ${s.name}`, s, 2); for (const l of f.legs) { const q = []; for (let i = 0; i < l.length; i += 2) q.push({ x: l[i], z: l[i + 1] }); way(f.id + ' walking', q, 1.5); } }
    // Doreen, and Pardon's round her: the store, its lot and a margin.
    const D = (await src('world/pardonsSite')).PD;
    rect("Doreen and Pardon's", { x0: Math.min(-690, D.LOT.x0), z0: Math.min(-1285, D.LOT.z0), x1: Math.max(-590, D.XE), z1: Math.max(-1086, D.ZF + D.SD) }, 6);
    // Shared project, notice boards, bikes, fishing, snowball grounds, cab stops and ranks, shops to rent.
    const J = await src('game/project');
    rect('Millpond Promenade', J.SITE, 3); spot('project board', J.BOARD, 4);
    for (const b of (await src('game/notice')).BOARDS) spot('notice board ' + b.name, b, 4);
    window.__game.teleport(70, -1900, 0); window.__game.step(150);
    if (!g.rentals.docks.length) throw new Error('keep-clear list: the bike docks are not built');
    for (const d of g.rentals.docks) spot('bike dock ' + (d.short ?? ''), d, 7);
    for (const s of (await src('game/fishData')).SPOTS) spot('fishing ' + s.name, s, Math.min(s.r, 14));
    for (const h of (await src('game/travel')).hubs(g)) spot('cab stop ' + h.name, h, 4);
    for (const q of (await src('game/cabRank')).rankPoints(g.plan, 1)) spot('cab rank', q, 5);
    for (const s of td.stores.list()) spot('shop to rent ' + s.id, s, 3);
    for (const e of td.events.rows()) spot('event ' + e.id, e, 25);
    // The set pieces that are not on the builders' reserved list.
    spot('the blockhouse', { x: 410, z: -1452 }, 12);
    // Business doors, and where a car stops for the ones off the street.
    const Z = await src('world/business');
    for (const p of Z.places(g.plan)) if (p.placed) { spot('door of ' + p.name, p, p.open ? 3 : 1.8); const c = Z.carStop(g.plan, p); if (c) spot('kerb for ' + p.name, c, 4); }
    // Moose cross the country roads from 31 m one side to 31 m the other, anywhere along the middle of the straight.
    for (const s of need(g.moose, 'the moose').sites) if (s.land === 1) way('moose crossing ' + s.name, [-31, 31].map((d) => ({ x: s.x - s.dz * d, z: s.z + s.dx * d })), n(Math.min(40, s.len * 0.25) + 2));
    // Animals that stand in one place.
    const A = await src('world/faunaData');
    A.DEER_SITES.forEach(([x, z]) => spot('deer', { x, z }, 5)); A.GEESE_SITES.forEach(([x, z]) => spot('geese', { x, z }, 5)); A.BEAR_SITES.forEach(([x, z]) => spot('bear', { x, z }, 3));
    return out;
  });
} finally { await t.close(); }
if (t.errors.length) { console.log(t.errors.slice(0, 5)); process.exit(1); }
const seen = new Set(), rows = list.map((e) => JSON.stringify(e)).filter((s) => !seen.has(s) && seen.add(s)).sort();
const text = '[\n' + rows.join(',\n') + '\n]\n', kinds = {};
for (const e of list) { const k = e.what.split(' ').slice(0, 1)[0]; kinds[k] = (kinds[k] ?? 0) + 1; }
console.log(rows.length, 'entries', JSON.stringify(kinds));
if (process.argv.includes('--check')) {
  const same = fs.readFileSync(FILE, 'utf8').replace(/\r/g, '') === text;
  console.log(same ? 'ok: the list is up to date' : 'FAIL: the game has moved on; run this without --check, then check.mjs');
  process.exit(same ? 0 : 1);
}
fs.writeFileSync(FILE, text);
