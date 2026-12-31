// Where the town's utility poles stand (src/world/poleData.ts): run it again when streets, drives or street furniture move.
//
//   node tools/town/poles.mjs [--keep other/keepclear.json]
//
// Down one side of every street with sidewalks but Main Street between the hotel and the top junction, about 35 m apart, in
// the kerb strip. A pole stands clear of roads, junctions, drives, front walks, lamps, trees, bins and walls (as the game
// builds them on High and on Low), and of everything in keepclear.json. Wires join poles no more than 52 m apart, never
// through a wall, over a raised road or across a launcher's run.

import fs from 'node:fs';
import { boot } from '../pw.mjs';

const STEP = 1, WANT = 35, OFF = 0.55, R = 0.2;
const arg = process.argv.indexOf('--keep');
const keep = [...JSON.parse(fs.readFileSync(new URL('./keepclear.json', import.meta.url), 'utf8')), ...(arg > 0 ? JSON.parse(fs.readFileSync(process.argv[arg + 1], 'utf8')) : [])];

/** In the page: the chains of streets, and every metre of both kerbs with whether a pole could stand there. */
async function survey(q) {
  const t = await boot({ query: `net=0&stage=4&save=0&season=summer&xmas=0&cuts=1&nopoles=1&q=${q}`, timeout: 240000 });
  const out = await t.page.evaluate(async ([STEP, OFF, R]) => {
    const plan = await import('/src/world/plan.ts'), mb = await import('/src/world/mainlandBuildings.ts'), rail = await import('/src/world/railway.ts'), ml = await import('/src/world/mainland.ts');
    const g = window.__game.game, G = g.plan.streets, S = plan.streetSurface(), col = g.col, cuts = mb.KERB_CUTS;
    const eligible = (e) => {
      if (!S.walks(e) || e.deck || e.divided || (e.kind !== 'local' && e.kind !== 'arterial')) return false;
      const m = G.pointAt(e, e.len / 2);
      if (m.z > -1110) return false;
      return !(e.name === 'Main St' && m.z > -2090 && m.z < -1690) && !(e.name === 'Holding Pattern Ln');
    };
    const edges = S.edges.filter(eligible), at = new Map(), used = new Set(), chains = [];
    for (const e of edges) for (const n of [e.a, e.b]) at.set(n + e.name, [...(at.get(n + e.name) ?? []), e]);
    const dir = (e, node) => { const p = e.a === node ? G.pointAt(e, 0.5) : G.pointAt(e, e.len - 0.5), k = e.a === node ? 1 : -1; return [p.dx * k, p.dz * k]; };
    const grow = (e0, node0) => {
      // From e0 out through node0, taking the straightest edge of the same name.
      const list = []; let e = e0, node = node0;
      for (;;) {
        const inn = dir(e, node), opts = (at.get(node + e.name) ?? []).filter((x) => !used.has(x.id));
        let best = null, bd = -0.35;
        for (const x of opts) { const d = dir(x, node), k = -(d[0] * inn[0] + d[1] * inn[1]); if (k > bd) { bd = k; best = x; } }
        if (!best) return list;
        used.add(best.id); list.push([best.id, best.a === node]); node = best.a === node ? best.b : best.a; e = best;
      }
    };
    const near = (x, z) => {
      if (!G.clearOfRoads(x, z, 0.35) || S.probe(x, z).kind !== 'walk' || (rail.railNear?.(x, z, 7) ?? false) || ml.waterDist(x, z) < 6) return 0;
      let hit = 0;
      col.forProps(x, z, 3, (p) => { const d = Math.hypot(p.x - x, p.z - z); if (d < (p.kind === 'tree' ? 1.7 : p.kind === 'signal' ? 2.2 : 0.75) + p.r + R) hit = 1; });
      if (hit) return 0;
      col.forBoxes(x, z, 1.2, (b) => { if (x > b.x0 - 1 && x < b.x1 + 1 && z > b.z0 - 1 && z < b.z1 + 1 && b.y1 > 5.2) hit = 1; });
      if (hit) return 0;
      for (const [ax, az, bx, bz, r] of cuts) {
        if (Math.abs(ax - x) > 9 || Math.abs(az - z) > 9) continue;
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, u = l2 ? Math.max(0, Math.min(1.3, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        if (Math.hypot(ax + dx * u - x, az + dz * u - z) < r + R + (r > 1 ? 1.5 : 0.75)) return 0; // a drive wants room to turn in
      }
      return 1;
    };
    for (const e of edges.slice().sort((a, b) => b.len - a.len)) {
      if (used.has(e.id)) continue;
      used.add(e.id);
      const back = grow(e, e.a).reverse().map(([id, f]) => [id, !f]), ahead = grow(e, e.b);
      const list = [...back, [e.id, true], ...ahead], pts = [[], []]; let s0 = 0;
      for (const [id, fwd] of list) {
        const ed = G.edges[id], m0 = Math.max(S.mouth(ed, !fwd), S.trim(ed, !fwd)) + 2.5, m1 = Math.max(S.mouth(ed, fwd), S.trim(ed, fwd)) + 2.5;
        for (let s = m0; s < ed.len - m1; s += STEP) {
          const p = G.pointAt(ed, fwd ? s : ed.len - s), dx = fwd ? p.dx : -p.dx, dz = fwd ? p.dz : -p.dz;
          for (const k of [0, 1]) { const sg = k ? 1 : -1, x = p.x - dz * sg * (ed.hw + OFF), z = p.z + dx * sg * (ed.hw + OFF); pts[k].push([+(s0 + s).toFixed(1), +x.toFixed(2), +z.toFixed(2), near(x, z)]); }
        }
        s0 += ed.len;
      }
      chains.push({ name: e.name, big: e.kind === 'arterial', pts });
    }
    const boxes = []; col.forBoxes(0, -2000, 1400, (b) => { if (b.y1 > 11) boxes.push([b.x0, b.z0, b.x1, b.z1, b.y0, b.y1]); });
    // Raised roads and ramps, so no wire hangs over one.
    const high = []; for (const e of S.edges) if (e.kind === 'highway' || e.kind === 'ramp' || S.raised(e)) for (let s = 0; s < e.len; s += 6) { const p = G.pointAt(e, s); high.push([p.x, p.z, e.hw + 5]); }
    return { chains, boxes, high, cuts: cuts.length };
  }, [STEP, OFF, R]);
  console.log(q, out.chains.length, 'streets', out.cuts, 'drives and walks', t.errors.slice(0, 2));
  await t.close();
  return out;
}

const H = await survey('high'), L = await survey('low');
if (H.chains.length !== L.chains.length) throw new Error('High and Low have different streets');

const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0; return Math.hypot(ax + dx * u - x, az + dz * u - z); };
function kept(x, z) {
  for (const k of keep) {
    // (A bus's own way and a race's are in the road; what matters of them is the kerb.)
    const m = /^kerb for/.test(k.what) ? Math.min(k.r, 1.2) : /way|race/.test(k.what) ? Math.min(k.r ?? 0, 2.4) : k.r ?? 0;
    if (k.rect) { const [a, b, c, d] = k.rect; if (x > a - 1 && x < c + 1 && z > b - 1 && z < d + 1) return true; }
    else if (k.line) { for (let i = 0; i + 3 < k.line.length; i += 2) if (segD(x, z, k.line[i], k.line[i + 1], k.line[i + 2], k.line[i + 3]) < m + 0.4) return true; }
    else if (Math.hypot(k.x - x, k.z - z) < m + 0.4) return true;
  }
  return false;
}
const fly = keep.filter((k) => /launcher/.test(k.what));
function wireOk(a, b) {
  const l = Math.hypot(b[1] - a[1], b[2] - a[2]);
  for (let i = 0; i <= l; i += 1) {
    const x = a[1] + (b[1] - a[1]) * (i / l), z = a[2] + (b[2] - a[2]) * (i / l);
    for (const o of [H, L]) for (const q of o.boxes) if (x > q[0] - 1.3 && x < q[2] + 1.3 && z > q[1] - 1.3 && z < q[3] + 1.3) return false;
    for (const q of H.high) if (Math.hypot(q[0] - x, q[1] - z) < q[2]) return false;
    for (const k of fly) { if (k.line) { for (let j = 0; j + 3 < k.line.length; j += 2) if (segD(x, z, k.line[j], k.line[j + 1], k.line[j + 2], k.line[j + 3]) < (k.r ?? 0) + 12) return false; } else if (k.x !== undefined && Math.hypot(k.x - x, k.z - z) < (k.r ?? 0) + 15) return false; }
  }
  return true;
}

const all = [], runs = [];
let gaps = 0;
H.chains.forEach((c, ci) => {
  const tries = [0, 1].map((k) => {
    const ok = c.pts[k].filter((p, i) => p[3] && L.chains[ci].pts[k][i]?.[3] && !kept(p[1], p[2]) && !all.some((q) => Math.hypot(q[1] - p[1], q[2] - p[2]) < 9));
    const list = []; let run = [], cut = 0;
    for (let i = 0; i < ok.length;) {
      if (!run.length) { run.push(ok[i]); }
      const last = run[run.length - 1]; let best = -1, bd = 1e9;
      for (let j = i + 1; j < ok.length && ok[j][0] < last[0] + 53; j++) { const d = Math.hypot(ok[j][1] - last[1], ok[j][2] - last[2]); if (d < 24 || d > 52) continue; const w = Math.abs(d - WANT); if (w < bd && wireOk(last, ok[j])) { bd = w; best = j; } }
      if (best >= 0) { run.push(ok[best]); i = best; continue; }
      if (run.length > 1) list.push(run);
      const end = last[0]; run = []; cut++;
      while (i < ok.length && ok[i][0] < end + 24) i++;
    }
    return { list, n: list.reduce((a, r) => a + r.length, 0), cut };
  });
  const [a, b] = tries, best = a.n - a.cut * 1.5 >= b.n - b.cut * 1.5 ? a : b;
  for (const r of best.list) { runs.push({ big: c.big, name: c.name, r }); all.push(...r); }
  gaps += best.cut;
});
const enc = runs.map(({ big, r }) => { const v = [big ? 1 : 0]; let x = 0, z = 0; for (const p of r) { const a = Math.round(p[1] * 20), b = Math.round(p[2] * 20); v.push(a - x, b - z); x = a; z = b; } return `[${v.join(',')}]`; });
fs.writeFileSync(new URL('../../src/world/poleData.ts', import.meta.url), ['// Made by tools/town/poles.mjs. Do not edit by hand.', '// The town\'s utility poles, one run of wire to a line: 1 for a through street (a crossarm and three wires on top) or 0, then x, z of', '// each pole from the one before it, in twentieths of a metre.', `export const POLES: readonly (readonly number[])[] = [`, enc.join(',\n') + ',', '];', ''].join('\r\n').replace(/([^\r])\n/g, '$1\r\n'));
console.log(all.length, 'poles', runs.length, 'runs', gaps, 'breaks;', (runs.reduce((a, { r }) => a + r.slice(1).reduce((s, p, i) => s + Math.hypot(p[1] - r[i][1], p[2] - r[i][2]), 0), 0) / 1000).toFixed(1), 'km of wire; names', [...new Set(runs.map((r) => r.name))].length);
process.exit(0);
