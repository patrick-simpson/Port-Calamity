// Holds every building added to Tepid Falls (footprintData.ts ADDED_FOOTPRINTS) against the keep-clear list (keepclear.json) and against each other.
//
//   node tools/town/check.mjs                     the rows in the game
//   node tools/town/check.mjs --try rows.json     rows not in the game yet (one flat list, seven numbers a building): says which to drop or shift
//   node tools/town/check.mjs --all               what stood before too, for information (those are not failures)
import fs from 'node:fs';
import path from 'node:path';
import { HERE, ROOT, dump, oriOf, toOri } from './lib.mjs';

const args = process.argv.slice(2), i = args.indexOf('--try'), rows = i < 0 ? null : JSON.parse(fs.readFileSync(args[i + 1], 'utf8'));
const KEEP = JSON.parse(fs.readFileSync(path.join(HERE, 'keepclear.json'), 'utf8')), town = await dump(ROOT, rows);
/** Metres from a building to a stretch of a way: looked at every half metre. */
function toLine(o, l) {
  let d = 1e9;
  for (let k = 0; k + 3 < l.length; k += 2) {
    const [ax, az, bx, bz] = l.slice(k, k + 4), len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len * 2)), reach = Math.hypot(o.w, o.d) / 2 + len / 2;
    if (Math.hypot((ax + bx) / 2 - o.cx, (az + bz) / 2 - o.cz) - reach > d) continue;
    for (let j = 0; j <= n; j++) d = Math.min(d, toOri(o, ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n));
  }
  return d;
}
const corners = (o) => { const fx = Math.sin(o.h), fz = Math.cos(o.h); return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [o.cx + fx * a * o.d / 2 + fz * b * o.w / 2, o.cz + fz * a * o.d / 2 - fx * b * o.w / 2]); };
function hits(o) {
  const out = [];
  for (const e of KEEP) {
    let d, r = e.r ?? 0;
    if (e.rect) { const [x0, z0, x1, z1] = e.rect, q = corners(o), c = corners({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, h: 0, w: x1 - x0, d: z1 - z0 });
      d = q.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1) ? 0 : Math.min(toLine(o, [...c, c[0]].flat()), 1e9); r = 0.01; }
    else d = e.line ? toLine(o, e.line) : toOri(o, e.x, e.z);
    if (d < r) out.push(`${e.what} (${d.toFixed(1)} m, wants ${r})`);
  }
  return out;
}
let bad = 0, n = 0;
const stand = town.lots.filter((l) => l.added);
for (const l of town.lots) {
  if (!l.added && (!args.includes('--all') || l.gone)) continue;
  n++;
  const o = oriOf(l), h = hits(o);
  if (!h.length) continue;
  if (l.added) bad++;
  console.log(`${l.added ? `row ${l.osm.i - 8000}` : 'stood before:'} at ${o.cx.toFixed(1)}, ${o.cz.toFixed(1)} (${l.district} kit ${l.osm?.t ?? '-'}): ${h.slice(0, 5).join('; ')}${h.length > 5 ? ` and ${h.length - 5} more` : ''}`);
}
if (rows) { const up = new Set(stand.map((l) => l.osm.i - 8000)), no = []; for (let k = 0; k < rows.length / 7; k++) if (!up.has(k)) no.push(k); console.log(`no free ground for ${no.length} of ${rows.length / 7} rows: ${no.join(', ')}`); }
console.log(bad ? `\nFAIL: ${bad} of ${stand.length} added buildings stand on something` : `\nok: ${stand.length} added buildings, ${n} looked at, ${KEEP.length} things kept clear`);
process.exit(bad ? 1 : 0);
