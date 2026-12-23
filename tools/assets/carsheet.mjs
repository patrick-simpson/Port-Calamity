// Gathers the cars' baked maps into two ready-made sheets, offline, so the asset pipeline can compress them to KTX2:
//   public/models/cars_sheet_n.webp  (x, y of tangent normals in red and green)
//   public/models/cars_sheet_o.webp  (occlusion in all three channels)
// Layout = src/ent/carsheet.json, which the game reads too: 4 x 4 squares of 1024 texels, one per kind, or half a square
// for the two that share one (their pictures are squeezed to half the width here; the files beside the models stay whole).
// A kind without its pictures leaves a flat square (normal 128,128; occlusion 255), exactly as the runtime does.
// cars.py runs this after every export; run it alone after editing any <kind>_n.webp / <kind>_o.webp:
//   node tools/assets/carsheet.mjs
// CARS_OUT=<folder>: write the two sheets there, and take a kind's pictures from there first where it has them.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const M = path.join(ROOT, 'public', 'models'), OUT = process.env.CARS_OUT || M;
const { cols: COLS, rows: ROWS, cell: CELL, at: AT } = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'ent', 'carsheet.json'), 'utf8'));
const W = COLS * CELL, H = ROWS * CELL;
const n = Buffer.alloc(W * H * 3), o = Buffer.alloc(W * H * 3, 255);
for (let i = 0; i < W * H; i++) { n[i * 3] = 128; n[i * 3 + 1] = 128; n[i * 3 + 2] = 255; }

async function read(file) {
  const f = [path.join(OUT, file), path.join(M, file)].find((p) => fs.existsSync(p));
  if (!f) return null;
  const { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== CELL || info.height !== CELL || info.channels !== 3) { console.warn(file, 'is', info.width, 'x', info.height, 'x', info.channels, '- left flat'); return null; }
  return data;
}
/**
 * Half the width: each pair of texels becomes one. A normal's x then has to grow: the shader measures x along the picture,
 * and across a squeezed picture its step along u is half as long as its step along v, so x would count for half
 * (vehicleAssets.ts squeeze() does the same at run time). (2x, y, z) made one long again is the very same direction there.
 */
function squeeze(data, normal) {
  const w = CELL / 2, out = Buffer.alloc(w * CELL * 3);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < w; x++) {
    const a = (y * CELL + x * 2) * 3, d = (y * w + x) * 3;
    for (let c = 0; c < 3; c++) out[d + c] = Math.round((data[a + c] + data[a + 3 + c]) / 2);
    if (!normal) continue;
    const nx = ((data[a] + data[a + 3]) / 2 - 128) / 127, ny = ((data[a + 1] + data[a + 4]) / 2 - 128) / 127, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const l = Math.hypot(2 * nx, ny, nz) || 1;
    out[d] = Math.round(128 + 2 * nx / l * 127); out[d + 1] = Math.round(128 + ny / l * 127);
  }
  return out;
}
function put(sheet, data, [cx, cy, half], normal) {
  const w = half === undefined ? CELL : CELL / 2, x0 = cx * CELL + (half ? w : 0);
  if (half !== undefined) data = squeeze(data, normal);
  for (let y = 0; y < CELL; y++) {
    const dst = ((cy * CELL + y) * W + x0) * 3, src = y * w * 3;
    data.copy(sheet, dst, src, src + w * 3);
    if (normal) for (let x = 0; x < w; x++) sheet[dst + x * 3 + 2] = 255;
  }
}
let have = 0;
for (const [kind, at] of Object.entries(AT)) {
  const [nd, od] = [await read(kind + '_n.webp'), await read(kind + '_o.webp')];
  if (nd) { put(n, nd, at, true); have++; }
  if (od) { put(o, od, at, false); have++; }
}
await sharp(n, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 96, smartSubsample: false, effort: 6 }).toFile(path.join(OUT, 'cars_sheet_n.webp'));
await sharp(o, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 92, effort: 6 }).toFile(path.join(OUT, 'cars_sheet_o.webp'));
console.log('cars_sheet_n.webp and cars_sheet_o.webp written from', have, 'pictures');
