// Frame check for a rendered shot: finds the frames that must never reach the cut.
//
//   node tools/trailer/framecheck.mjs C:/Users/User/trailer/frames/S01_dawn [--fix] [--w 1920 --h 1080] [--json] [--quiet]
//
// Flags a frame (f0001.png ...) that is
//   empty      0 bytes, or a PNG that will not decode (cut off mid-write)
//   size       not the expected size (--w/--h, else the size most frames have)
//   flat       the whole picture one colour (black, white, grey), or a large block of it exactly flat while the
//              frames either side are not (a broken render or a denoiser fault: S01's grey-blue sky box, Nov 25)
//   pop        differs from BOTH neighbours far more than the neighbours differ from each other: a one-frame flash,
//              box or line (whole picture, any block, any single column or row: S01's thin line at the left edge).
//              The first and last frame are judged against the next two (or the previous two), which also catches
//              Cycles' last-frame volume loss (a last frame with the tornado or the fog gone).
// Prints the bad frame numbers and exits 1 if any. --fix deletes the flagged frames so a resumed batch renders them again.
//
// A frame that really is meant to pop (a lightning flash, a shell's first instant) is allowed by writing its number on a
// line of <dir>/framecheck-ok.txt after a person has looked at it; those are reported but not flagged.
//
// Also usable from code: import { checkFrames } from './framecheck.mjs'; const r = await checkFrames(dir) -> { bad: [...], ... }

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const SW = 480, SH = 270;          // analysis size (quarter of 1080p): a 2 px line at 1080p is still half a column here
const GX = 16, GY = 9;             // block grid for local pops and flat regions (30 x 30 px blocks)

async function load(file) {
  const st = fs.statSync(file);
  if (st.size === 0) return { err: 'empty (0 bytes)' };
  try {
    const img = sharp(file, { failOn: 'truncated' });
    const meta = await img.metadata();
    const raw = await img.removeAlpha().resize(SW, SH, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer();
    return { w: meta.width, h: meta.height, px: raw };
  } catch (e) {
    return { err: 'unreadable: ' + String(e.message || e).split('\n')[0] };
  }
}

// The pop map: a pixel "pops" when it differs from BOTH references far more than the references differ from each other
// (min(|f-a|, |f-b|) > RATIO * |a-c| + PIX_FLOOR, RGB mean, 8-bit levels). Police strobes, sparks and headlights pop
// too, but only in small patches, so the map is judged by shape: a column or row that pops along most of its length is
// a LINE, many blocks that pop over most of their area are a BOX, and a whole-picture jump in level is a FLASH.
const RATIO = 2.5, PIX_FLOOR = 20;
const LINE_COVER = 0.6;            // share of a column's (row's) length that must pop
const BLOCK_COVER = 0.6, BOX_BLOCKS = 12;  // blocks (of 144) popping over 60% of their area: about 8% of the picture
// A fast foreground (a T-posed ped running past the lens in S15, 8-11 blocks) pops too; a glitch box is bigger, and a
// first/last frame is judged against two frames on one side, where a moving foreground does not pop, so 5 blocks do
// (S15's blown last frame, Dec 15 bench: 9 blocks). A glitch LINE is thin: the columns 4 analysis px (16 px at 1080p) either side of it must NOT pop along their length.
const FLASH_FLOOR = 4;             // whole-picture mean difference, levels
function pops(f, a, b, c) {  // b === a for the first/last frame
  const col = new Uint16Array(SW), row = new Uint16Array(SH), blk = new Uint16Array(GX * GY);
  let fa = 0, fb = 0, ac = 0;
  for (let y = 0; y < SH; y++) {
    const by = Math.min(GY - 1, (y * GY / SH) | 0);
    for (let x = 0; x < SW; x++) {
      const i = (y * SW + x) * 3;
      const d1 = (Math.abs(f[i] - a[i]) + Math.abs(f[i + 1] - a[i + 1]) + Math.abs(f[i + 2] - a[i + 2])) / 3;
      const d2 = b === a ? d1 : (Math.abs(f[i] - b[i]) + Math.abs(f[i + 1] - b[i + 1]) + Math.abs(f[i + 2] - b[i + 2])) / 3;
      const d0 = (Math.abs(a[i] - c[i]) + Math.abs(a[i + 1] - c[i + 1]) + Math.abs(a[i + 2] - c[i + 2])) / 3;
      fa += d1; fb += d2; ac += d0;
      if (Math.min(d1, d2) > RATIO * d0 + PIX_FLOOR) { col[x]++; row[y]++; blk[by * GX + Math.min(GX - 1, (x * GX / SW) | 0)]++; }
    }
  }
  const n = SW * SH, bn = n / (GX * GY);
  let lineC = 0, lineCi = -1, lineR = 0, lineRi = -1, box = 0;
  const thin = (arr, i, len) => (i < 4 || arr[i - 4] / len < 0.3) && (i + 4 >= arr.length || arr[i + 4] / len < 0.3);
  for (let x = 0; x < SW; x++) if (col[x] / SH > lineC && thin(col, x, SH)) { lineC = col[x] / SH; lineCi = x; }
  for (let y = 0; y < SH; y++) if (row[y] / SW > lineR && thin(row, y, SW)) { lineR = row[y] / SW; lineRi = y; }
  for (let k = 0; k < GX * GY; k++) if (blk[k] / bn >= BLOCK_COVER) box++;
  return { all: Math.min(fa, fb) / n, ref: ac / n, lineC, lineCi, lineR, lineRi, box };
}

// Flatness: standard deviation of the whole picture, and the share of blocks that are (almost) exactly one colour.
// Blender dithers its 8-bit output, so even a black night sky has some spread; a block with none is not a render.
function flatness(px) {
  const n = SW * SH;
  let s = 0, s2 = 0;
  const bs = new Float64Array(GX * GY), bs2 = new Float64Array(GX * GY);
  for (let y = 0; y < SH; y++) {
    const by = Math.min(GY - 1, (y * GY / SH) | 0);
    for (let x = 0; x < SW; x++) {
      const i = (y * SW + x) * 3;
      const v = (px[i] + px[i + 1] + px[i + 2]) / 3;
      s += v; s2 += v * v;
      const k = by * GX + Math.min(GX - 1, (x * GX / SW) | 0);
      bs[k] += v; bs2[k] += v * v;
    }
  }
  const bn = n / (GX * GY);
  let flat = 0;
  for (let k = 0; k < GX * GY; k++) { const m = bs[k] / bn; if (bs2[k] / bn - m * m < 0.02) flat++; }
  const mean = s / n;
  return { mean, std: Math.sqrt(Math.max(0, s2 / n - mean * mean)), flat: flat / (GX * GY) };
}

export async function checkFrames(dir, o = {}) {
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^f\d{4}\.png$/.test(f)).sort() : [];
  const fr = names.map((f) => ({ n: +f.slice(1, 5), file: path.join(dir, f) }));
  const okFile = path.join(dir, 'framecheck-ok.txt');
  const allowed = new Set(fs.existsSync(okFile) ? fs.readFileSync(okFile, 'utf8').split(/\s+/).filter(Boolean).map(Number) : []);
  const why = new Map();
  const flag = (n, s) => { if (!why.has(n)) why.set(n, []); why.get(n).push(s); };
  for (const f of fr) Object.assign(f, await load(f.file));
  for (const f of fr) if (f.err) flag(f.n, f.err);
  const good = fr.filter((f) => !f.err);
  // size
  const sizes = new Map();
  for (const f of good) { const k = `${f.w}x${f.h}`; sizes.set(k, (sizes.get(k) || 0) + 1); }
  const want = o.w && o.h ? `${o.w}x${o.h}` : [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const f of good) if (`${f.w}x${f.h}` !== want) flag(f.n, `size ${f.w}x${f.h}, want ${want}`);
  // flat
  for (const f of good) f.fl = flatness(f.px);
  good.forEach((f, i) => {
    if (f.fl.std < 1.5) flag(f.n, `flat picture (mean ${f.fl.mean.toFixed(0)}, spread ${f.fl.std.toFixed(2)})`);
    const nb = [good[i - 1], good[i + 1]].filter(Boolean);
    const nbFlat = nb.length ? Math.max(...nb.map((g) => g.fl.flat)) : 0;
    if (f.fl.flat >= 0.12 && f.fl.flat > nbFlat + 0.08) flag(f.n, `flat block over ${(f.fl.flat * 100).toFixed(0)}% of the picture (neighbours ${(nbFlat * 100).toFixed(0)}%)`);
  });
  // pops: judged on consecutive decodable frames (a gap in the numbering is a missing frame, not a neighbour)
  const test = (f, a, b, c, what) => {
    // f against a and b, judged against a vs c (the references' own difference)
    const m = pops(f.px, a.px, b.px, c.px);
    const hit = [];
    if (m.all > RATIO * m.ref + FLASH_FLOOR) hit.push(`flash (level jump ${m.all.toFixed(1)} vs ${m.ref.toFixed(1)})`);
    if (m.box >= (b === a ? 5 : BOX_BLOCKS)) hit.push(`box (${m.box} blocks)`);
    if (m.lineC >= LINE_COVER) hit.push(`vertical line at x ${Math.round((m.lineCi + 0.5) * f.w / SW)} (${(m.lineC * 100).toFixed(0)}% of its height)`);
    if (m.lineR >= LINE_COVER) hit.push(`horizontal line at y ${Math.round((m.lineRi + 0.5) * f.h / SH)} (${(m.lineR * 100).toFixed(0)}% of its width)`);
    if (hit.length) flag(f.n, `${what}: ${hit.join(', ')}`);
    if (o.debug) console.log(f.n, what.split(' ')[0], JSON.stringify(m, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
  };
  const cons = (a, b) => a && b && b.n === a.n + 1;
  for (let i = 0; i < good.length; i++) {
    const f = good[i], p = good[i - 1], q = good[i + 1];
    if (cons(p, f) && cons(f, q)) test(f, p, q, q, 'one-frame pop');                   // a vs c: p vs q
    else if (!cons(p, f) && cons(f, q) && cons(q, good[i + 2])) test(f, q, q, good[i + 2], 'first frame differs from the next two');
    else if (cons(p, f) && !cons(f, q) && cons(good[i - 2], p)) test(f, p, p, good[i - 2], 'last frame differs from the previous two');
  }
  const bad = [...why.keys()].filter((n) => !allowed.has(n)).sort((a, b) => a - b);
  const ok = [...why.keys()].filter((n) => allowed.has(n)).sort((a, b) => a - b);
  const res = { dir, frames: fr.length, size: want, bad, allowed: ok, why: Object.fromEntries([...why.entries()].sort((a, b) => a[0] - b[0])) };
  if (o.fix) for (const n of bad) { const f = fr.find((x) => x.n === n); try { fs.unlinkSync(f.file); } catch {} }
  res.fixed = !!o.fix && bad.length > 0;
  return res;
}

// CLI
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))) {
  const argv = process.argv.slice(2);
  const o = {}, dirs = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { dirs.push(argv[i]); continue; }
    const k = argv[i].slice(2);
    o[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  if (!dirs.length) { console.log('usage: node framecheck.mjs <frames dir> [more dirs] [--fix] [--w 1920 --h 1080] [--json]'); process.exit(2); }
  let any = 0;
  for (const dir of dirs) {
    const r = await checkFrames(dir, { debug: !!o.debug, fix: !!o.fix, w: o.w ? +o.w : 0, h: o.h ? +o.h : 0 });
    if (o.json) { console.log(JSON.stringify(r)); any += r.bad.length; continue; }
    const name = path.basename(dir);
    if (!r.frames) console.log(`${name}: no frames`);
    else if (!r.bad.length) console.log(`${name}: ${r.frames} frames ${r.size}, clean` + (r.allowed.length ? ` (allowed by framecheck-ok.txt: ${r.allowed.join(' ')})` : ''));
    else {
      console.log(`${name}: ${r.frames} frames, BAD: ${r.bad.join(' ')}` + (o.fix ? '  (deleted)' : ''));
      if (!o.quiet) for (const n of r.bad) console.log(`  f${String(n).padStart(4, '0')}: ${r.why[n].join('; ')}`);
    }
    any += r.bad.length;
  }
  process.exit(any ? 1 : 0);
}
