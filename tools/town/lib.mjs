// Shared by the checks in this folder: read a town out of the game's own code, here or as it was at some commit, without a browser.
import { build } from 'esbuild';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
/** The live town the work on Tepid Falls' buildings started from (Dec 30 2026). */
export const BASE = 'b28603c';

/** A copy of the whole game as it was at `rev`, under scratch/ (not in git; node finds this checkout's packages from there). Made once. */
export function checkoutOf(rev) {
  const id = execFileSync('git', ['rev-parse', '--short=9', `${rev}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).trim();
  const dir = path.join(ROOT, 'scratch', 'town-' + id);
  if (fs.existsSync(path.join(dir, '.whole'))) return dir;
  fs.mkdirSync(dir, { recursive: true });
  const tar = path.join(ROOT, 'scratch', `town-${id}.tar`);
  execFileSync('git', ['archive', '--format=tar', '-o', tar, id], { cwd: ROOT });
  execFileSync('tar', ['-xf', path.basename(tar), '-C', path.basename(dir)], { cwd: path.join(ROOT, 'scratch') });
  fs.unlinkSync(tar);
  // Its build tool copies the picture decoder out of node_modules, which the copy does not have: point it at this checkout's.
  const opt = path.join(dir, 'tools', 'assets', 'optimize.mjs');
  if (fs.existsSync(opt)) fs.writeFileSync(opt, fs.readFileSync(opt, 'utf8').replace("const from = path.join(root, 'node_modules'", `const from = path.join(${JSON.stringify(ROOT)}, 'node_modules'`));
  fs.writeFileSync(path.join(dir, '.whole'), id);
  return dir;
}

// Just enough of a page for the modules to load: nothing in them draws until the game is built.
const PAGE = "globalThis.location={search:'',href:'http://x/',hostname:'x'};const _el=()=>new Proxy(function(){},{get:(t,k)=>k===Symbol.toPrimitive?()=>0:k==='then'?undefined:_el(),set:()=>true,apply:()=>_el(),construct:()=>_el()});globalThis.window??=globalThis;globalThis.addEventListener??=()=>{};globalThis.document??=_el();globalThis.localStorage??={getItem:()=>null,setItem(){},removeItem(){}};globalThis.matchMedia??=()=>({matches:false,addEventListener(){}});";

/** What dump.ts prints for the checkout at `root`. `added`: rows to use as ADDED_FOOTPRINTS instead of the file's own (to try some out). */
export async function dump(root, added = null) {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pc-town-')), 'dump.mjs');
  const swap = { name: 'added', setup(b) {
    if (added) b.onLoad({ filter: /footprintData\.ts$/ }, (a) => ({ loader: 'ts', contents: fs.readFileSync(a.path, 'utf8').replace(/(ADDED_FOOTPRINTS: readonly number\[\] = \[)[^\]]*\]/, (_, k) => k + added.join(',') + ']') }));
  } };
  await build({ entryPoints: [path.join(HERE, 'dump.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out, alias: { GAME: path.join(root, 'src') }, nodePaths: [path.join(ROOT, 'node_modules')],
    loader: { '.png': 'dataurl', '.css': 'empty' }, define: { 'import.meta.env': '{}' }, banner: { js: PAGE }, logLevel: 'error', external: ['node:*'], plugins: [swap] });
  const r = spawnSync(process.execPath, [out], { encoding: 'utf8', maxBuffer: 1 << 28 });
  fs.rmSync(path.dirname(out), { recursive: true, force: true });
  if (r.status !== 0) throw new Error(r.stderr);
  if (r.stderr.trim()) console.log(r.stderr.trim());
  return JSON.parse(r.stdout);
}

/** The oriented rectangle a lot's building stands on. */
export const oriOf = (l) => l.ori ?? { cx: (l.rect.x0 + l.rect.x1) / 2, cz: (l.rect.z0 + l.rect.z1) / 2, h: 0, w: l.rect.x1 - l.rect.x0, d: l.rect.z1 - l.rect.z0 };
/** Metres from a point to an oriented rectangle (0 inside). */
export function toOri(o, x, z) {
  const fx = Math.sin(o.h), fz = Math.cos(o.h), ex = x - o.cx, ez = z - o.cz;
  return Math.hypot(Math.max(Math.abs(ex * fz - ez * fx) - o.w / 2, 0), Math.max(Math.abs(ex * fx + ez * fz) - o.d / 2, 0));
}
