// U9: moving traffic and parked cars per km of road around several spots, island vs mainland, and the stage barriers.
//   node tools/lead/trafficcount.mjs [--q high] [--secs 40] [--out shots/before.json]
import { boot } from '../pw.mjs';
import fs from 'node:fs';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const q = String(opt.q ?? 'high'), secs = +(opt.secs ?? 40);
if (opt.move) process.env.U9MOVE = '1';
const t = await boot({ start: true, query: `q=${q}&save=0&bridge=8&stage=4&net=0`, args: ['--mute-audio'] });
const R = 185;
if (opt.move) await t.page.evaluate(() => { window.__u9move = true; });
const spots = await t.page.evaluate(() => {
  const g = window.__game.game, sg = g.plan.streets;
  // District centroids of the mainland street nodes.
  const acc = {};
  for (const n of sg.nodes) { if (!n.land) continue; const d = sg.districtAt(n.x, n.z); if (!d) continue; (acc[d] ??= [0, 0, 0]); acc[d][0] += n.x; acc[d][1] += n.z; acc[d][2]++; }
  const c = {}; for (const [d, [x, z, k]] of Object.entries(acc)) c[d] = [x / k, z / k];
  return c;
});
const list = [
  ['island downtown', -30, 0], ['island heights', 0, -320],
  ['bridge approach', -30, -1110], ['Main St', 70, -1800], ['the square', ...(spots.square ?? [70, -1700])],
  ['Lesser Tepid', ...(spots.sister ?? [410, -1340])], ['The Exits', -600, -1300], ['Thruway south', -300, -2800],
  ['mill', ...(spots.mill ?? [150, -1300])], ['lake', ...(spots.lake ?? [0, -2600])], ['college', ...(spots.college ?? [0, -2200])],
];
const out = { q, secs, spots: [] };
for (const [name, x, z] of list) {
  const r = await t.page.evaluate(([x, z, secs, R]) => {
    const H = window.__game, g = H.game;
    // Snap to the nearest open road point so the player stands on a street.
    const land = z < -830, sg = g.plan.streets;
    let px = x, pz = z;
    if (land && sg) { const ne = sg.nearestEdge(x, z, (e) => !e.closed && !e.deck); const p = sg.pointAt(ne.edge, ne.s); px = p.x; pz = p.z; }
    H.teleport(px, pz, 0);
    // Moving: carried along the nearest street at 22 m/s (about 50 mph) for `secs`, after 8 s to settle; the counts are
    // the average of a sample every second (what a driver sees going through). Standing: `secs` in place, then one count.
    const samples = [];
    const count = () => {
      let m = 0, pk = 0;
      for (const v of g.vehicles.list) { if ((v.x - g.player.x) ** 2 + (v.z - g.player.z) ** 2 >= R * R) continue; if (v.driver === 'ai') m++; else if (v.driver === null && !v.sunk) pk++; }
      samples.push([m, pk, roadAt(g.player.x, g.player.z)]);
    };
    if (window.__u9move) {
      for (let k = 0; k < 8; k++) H.step(60, 1 / 60);
      // A walk along the street graph: from the nearest node, always on to an open edge that is not the one we came by.
      const G = land && sg ? sg : g.plan;
      const ne = G.nearestEdge(px, pz, (e) => !e.closed && !e.deck && (land ? !!e.land : !e.land));
      let e = ne.edge, dir = 1, s = ne.s, prev = -1;
      const ptsOf = (e) => e.pts ?? [G.nodes[e.a].x, G.nodes[e.a].z, G.nodes[e.b].x, G.nodes[e.b].z];
      const at = (e, s) => { const p = ptsOf(e); let acc = 0; for (let k = 2; k < p.length; k += 2) { const L = Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]); if (acc + L >= s || k === p.length - 2) { const u = Math.min(1, Math.max(0, (s - acc) / (L || 1))); return [p[k - 2] + (p[k] - p[k - 2]) * u, p[k - 1] + (p[k + 1] - p[k - 1]) * u, Math.atan2(p[k] - p[k - 2], p[k + 1] - p[k - 1])]; } acc += L; } return [p[0], p[1], 0]; };
      for (let f = 0; f < secs * 60; f++) {
        s += dir * 22 / 60;
        const len = e.len ?? Math.hypot(G.nodes[e.b].x - G.nodes[e.a].x, G.nodes[e.b].z - G.nodes[e.a].z);
        if (s > len || s < 0) {
          const node = G.nodes[s > len ? e.b : e.a];
          const opts = node.edges.map((id) => G.edges[id]).filter((o) => o.id !== e.id && !o.closed && !o.deck && (land ? !!o.land : !o.land));
          const nx = opts.length ? opts[Math.floor(Math.random() * opts.length)] : e;
          prev = e.id; e = nx;
          const L2 = e.len ?? Math.hypot(G.nodes[e.b].x - G.nodes[e.a].x, G.nodes[e.b].z - G.nodes[e.a].z);
          if (e.a === node.id) { dir = 1; s = 0; } else { dir = -1; s = L2; }
        }
        const [x2, z2, h2] = at(e, s);
        g.player.teleport(x2, z2, dir > 0 ? h2 : h2 + Math.PI);
        g.tick(1 / 60);
        if (f % 60 === 59) count();
      }
      H.step(1);
      px = g.player.x; pz = g.player.z;
    } else for (let k = 0; k < secs; k++) H.step(60, 1 / 60);
    // Road length within R: sample every edge's polyline (new streets) or straight edges (island grid).
    const inR = (ax, az) => (ax - px) ** 2 + (az - pz) ** 2 < R * R;
    const road = roadAt(px, pz);
    function roadAt(px, pz) {
    let road = 0;
    const inR = (ax, az) => (ax - px) ** 2 + (az - pz) ** 2 < R * R;
    const plan = land && sg ? sg : g.plan;
    for (const e of plan.edges) {
      if (e.deck || (land ? !e.land : e.land)) continue;
      if (e.pts) { for (let k = 2; k < e.pts.length; k += 2) { const ax = e.pts[k - 2], az = e.pts[k - 1], bx = e.pts[k], bz = e.pts[k + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 4)); for (let j = 0; j < n; j++) { const u = (j + 0.5) / n; if (inR(ax + (bx - ax) * u, az + (bz - az) * u)) road += L / n; } } }
      else { const A = plan.nodes[e.a], B = plan.nodes[e.b], L = Math.hypot(B.x - A.x, B.z - A.z), n = Math.ceil(L / 4); for (let j = 0; j < n; j++) { const u = (j + 0.5) / n; if (inR(A.x + (B.x - A.x) * u, A.z + (B.z - A.z) * u)) road += L / n; } }
    }
    return road;
    }
    let moving = 0, parked = 0, bolts = 0, boltP = 0;
    const kinds = {};
    for (const v of g.vehicles.list) {
      if (!inR(v.x, v.z)) continue;
      const k = v.spec.kind;
      if (v.driver === 'ai') { moving++; kinds[k] = (kinds[k] ?? 0) + 1; if (k === 'bolt') bolts++; }
      else if (v.driver === null && !v.sunk) { parked++; if (k === 'bolt') boltP++; }
    }
    const roadM = samples.length ? samples.reduce((a, b) => a + b[2], 0) / samples.length : road;
    if (samples.length) { moving = +(samples.reduce((a, b) => a + b[0], 0) / samples.length).toFixed(1); parked = +(samples.reduce((a, b) => a + b[1], 0) / samples.length).toFixed(1); }
    return { x: +px.toFixed(0), z: +pz.toFixed(0), roadKm: +(roadM / 1000).toFixed(2), moving, parked, bolts, boltParked: boltP, perKmMoving: +(moving / (roadM / 1000 || 1)).toFixed(1), perKmParked: +(parked / (roadM / 1000 || 1)).toFixed(1), district: land && sg ? sg.districtAt(px, pz) : g.plan.districtAt(px, pz), kinds };
  }, [x, z, secs, R]);
  out.spots.push({ name, ...r });
  console.log(name.padEnd(16), JSON.stringify(r));
}
// Barriers at each stage.
out.barriers = {};
for (const s of [0, 1, 2, 3, 4]) {
  out.barriers[s] = await t.page.evaluate((s) => { const H = window.__game; H.stage(s); const w = H.game.systems.find((o) => o && o.constructor && o.constructor.name === 'ProgressWorks'); return w.info().barriers.length; }, s);
}
console.log('barriers by stage', JSON.stringify(out.barriers), 'errors', JSON.stringify(t.errors));
if (opt.out) fs.writeFileSync(String(opt.out), JSON.stringify(out, null, 1));
await t.close();
