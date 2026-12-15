// Render the whole trailer, shot by shot in TIMELINE order (S01 .. S19, so an early cut is possible), at final settings:
// 1920x1080, each shot's engine from shots.json, Cycles 128 spp adaptive threshold 0.015, EEVEE 64 samples.
//
//   node tools/trailer/batch_all.mjs [--only S12_mainst,S13_tornado] [--from S05_tower]
//   (testing the machinery only: --frames C:/Users/User/trailer/redo/t3/batchtest --pct 25 --cysamples 8 --eesamples 4)
//
// Frames go to C:/Users/User/trailer/frames/<id>/f0001.png ... ; progress lines (shot, frames done/total, mean s/frame,
// ETA) are appended to C:/Users/User/trailer/frames/progress.log every few minutes and at the end of each shot.
//
// House rules: ONE Blender at a time (it waits while any other blender.exe is running, so it never shares the GPU),
// window always visible (never -b), no sound. Each shot is one visible Blender running blender/render.py, which skips
// frames already on disk (resumable) and renders a Cycles shot's LAST frame in a second pass with persistent data off
// (the Dec 15 volume bug: a last frame rendered after the others in one session loses its volumes).
// After each shot: framecheck.mjs --fix (deletes empty/wrong-size/flat/one-frame-pop frames), the shot is rendered again
// once to fill them, and checked again. Frames still flagged after that are left on disk and written to the log as
// NEEDS A LOOK: a person looks; a real fault is deleted and the batch re-run, a frame that is fine (a lightning flash)
// goes in <shot>/framecheck-ok.txt. cut.mjs refuses a shot with flagged frames either way.
//
// Stop:   create C:/Users/User/trailer/frames/STOP (the batch closes its Blender and exits within ~10 s; the frame being
//         rendered is lost, nothing else). Or kill the node process in frames/batch.pid and its Blender.
// Resume: delete STOP and run the same command again; finished shots are skipped after a quick framecheck.

import { spawn, spawnSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { checkFrames } from './framecheck.mjs';

const BLENDER = 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';
const ROOT = 'C:/Users/User/trailer';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const argv = process.argv.slice(2);
const opt = {};
for (let i = 0; i < argv.length; i++) { const k = argv[i].replace(/^--/, ''); opt[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; }
const FR = String(opt.frames ?? `${ROOT}/frames`).replace(/\\/g, '/');
const LOG = `${FR}/progress.log`;
const STOP = `${FR}/STOP`;
const PCT = +(opt.pct ?? 100);
const W = Math.round(1920 * PCT / 100), H = Math.round(1080 * PCT / 100);   // the size the frames come out at
const CYS = String(opt.cysamples ?? 128), EES = String(opt.eesamples ?? 64);

fs.mkdirSync(FR, { recursive: true });
fs.writeFileSync(`${FR}/batch.pid`, String(process.pid));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const log = (s) => { const line = `${stamp()}  ${s}`; console.log(line); fs.appendFileSync(LOG, line + '\n'); };
const hm = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`; };
const clock = (s) => { const d = new Date(Date.now() + s * 1000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` + (d.getDate() !== new Date().getDate() ? ` on the ${d.getDate()}th` : ''); };

// Timeline (shot ids and frame counts) from cut.mjs --list, so the two can never disagree.
const list = spawnSync(process.execPath, [path.join(here, 'cut.mjs'), '--list'], { encoding: 'utf8' }).stdout;
const TL = [...list.matchAll(/^(\S+)\s+frames \d+-\d+ \((\d+)\)/gm)].map((m) => ({ id: m[1], n: +m[2] }));
const shotsDef = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(here, 'shots.json'), 'utf8')).shots.map((s) => [s.id, s]));
let todo = TL;
if (opt.only) { const set = new Set(String(opt.only).split(',')); todo = TL.filter((t) => set.has(t.id)); }
if (opt.from) todo = todo.slice(Math.max(0, todo.findIndex((t) => t.id === opt.from)));
if (!TL.length) { console.log('no timeline from cut.mjs --list'); process.exit(2); }

const engineOf = (id) => String(shotsDef[id]?.engine ?? 'CYCLES').toUpperCase() === 'EEVEE' ? 'EEVEE' : 'CYCLES';
const framesOn = (dir, n) => { let k = 0; for (let f = 1; f <= n; f++) { const p = `${dir}/f${String(f).padStart(4, '0')}.png`; if (fs.existsSync(p) && fs.statSync(p).size > 0) k++; } return k; };

// Seconds per frame: measured in this batch (frames/<id>/batch.json) or, before that, the T2 final-settings stills.
function measured(id) { try { return JSON.parse(fs.readFileSync(`${FR}/${id}/batch.json`, 'utf8')).s; } catch { return []; } }
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
function estimate(id) {
  const m = measured(id);
  if (m.length >= 3) return mean(m);
  for (const t of ['T2c', 'T2b', 'T2a']) {
    try { const j = JSON.parse(fs.readFileSync(`${ROOT}/redo/stills_${t}/${id}/f_times.json`, 'utf8')); if (j.res?.[0] === 1920 && j.res?.[2] === 100) return mean(j.s); } catch {}
  }
  return engineOf(id) === 'EEVEE' ? 25 : 80;
}
function progress(cur, sessionTimes, what = '') {
  const dir = `${FR}/${cur.id}`;
  const done = framesOn(dir, cur.n);
  const m = [...measured(cur.id), ...sessionTimes];
  const spf = m.length ? mean(m) : estimate(cur.id);
  let rest = (cur.n - done) * spf, allDone = 0, all = 0;
  let after = false;
  for (const t of TL) {
    const d = framesOn(`${FR}/${t.id}`, t.n);
    allDone += d; all += t.n;
    if (after && todo.includes(t)) rest += (t.n - d) * estimate(t.id);
    if (t.id === cur.id) after = true;
  }
  log(`${cur.id} ${engineOf(cur.id)} ${done}/${cur.n}  mean ${m.length ? spf.toFixed(1) + ' s/frame' : '(no frames timed yet)'}  | all shots ${allDone}/${all} ` +
      `(${(100 * allDone / all).toFixed(1)}%)  ETA shot ${hm((cur.n - done) * spf)}, batch ${hm(rest)} (about ${clock(rest)})${what ? '  ' + what : ''}`);
}

function blenderCount() { try { return (execSync('tasklist /FI "IMAGENAME eq blender.exe" /NH', { encoding: 'utf8' }).match(/blender\.exe/gi) || []).length; } catch { return 0; } }
async function waitForGpu() {
  let said = false;
  while (blenderCount() > 0) {
    if (!said) { log('another Blender is open: waiting for it to close (one heavy GPU job at a time)'); said = true; }
    if (fs.existsSync(STOP)) return false;
    await sleep(30000);
  }
  return true;
}

// One visible Blender running render.py over the whole shot (it skips frames on disk). Resolves with its exit code;
// polls the STOP file and writes a progress line every 5 minutes.
async function renderShot(t) {
  const dir = `${FR}/${t.id}`;
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (/^f\d+\.png$/.test(f) && fs.statSync(path.join(dir, f)).size === 0) fs.unlinkSync(path.join(dir, f));   // placeholders of a cut-off run
  const eng = engineOf(t.id);
  const args = [`${ROOT}/blend/${t.id}.blend`, '--python', path.join(here, 'blender/render.py'), '--', '--out', dir, '--engine', eng,
    '--w', '1920', '--h', '1080', '--pct', String(PCT), '--tag', 'final', '--samples', eng === 'CYCLES' ? CYS : EES, ...(eng === 'CYCLES' ? ['--threshold', '0.015'] : [])];
  const timing = `${dir}/timing-final.json`;
  try { fs.unlinkSync(timing); } catch {}
  const out = fs.openSync(`${dir}.render.log`, 'a');
  fs.writeSync(out, `\n===== ${stamp()} ${t.id} ${eng}\n`);
  const p = spawn(BLENDER, args, { stdio: ['ignore', out, out], windowsHide: false });
  let code = null;
  p.on('exit', (c) => { code = c ?? 1; });
  let last = Date.now();
  const session = () => { try { return JSON.parse(fs.readFileSync(timing, 'utf8')).frames.map((x) => x.s); } catch { return []; } };
  while (code === null) {
    await sleep(10000);
    if (fs.existsSync(STOP)) { try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: 'ignore' }); } catch {} while (code === null) await sleep(500); break; }
    if (Date.now() - last > 5 * 60000) { last = Date.now(); progress(t, session()); }
  }
  fs.closeSync(out);
  // keep this session's timings (the first frame of a session carries the scene sync; it is kept, it is real cost)
  const s = session();
  if (s.length) { const all = [...measured(t.id), ...s]; fs.writeFileSync(`${dir}/batch.json`, JSON.stringify({ s: all })); }
  return code;
}

log(`batch start: ${todo.map((t) => t.id).join(' ')}  (pid ${process.pid}; stop: create ${STOP})`);
if (fs.existsSync(STOP)) { log('STOP file present: delete it to run'); process.exit(0); }
const needsLook = [];
for (const t of todo) {
  const dir = `${FR}/${t.id}`;
  if (!fs.existsSync(`${ROOT}/blend/${t.id}.blend`)) { log(`${t.id}: no blend, skipped`); continue; }
  // Done already? (all frames there and the frame check clean)
  if (framesOn(dir, t.n) === t.n) {
    const r = await checkFrames(dir, { w: W, h: H });
    if (!r.bad.length) { log(`${t.id}: ${t.n}/${t.n} on disk, framecheck clean, skipped`); continue; }
  }
  let pass = 0;
  for (;;) {
    if (!(await waitForGpu())) break;
    if (fs.existsSync(STOP)) break;
    progress(t, [], pass ? `(re-render ${pass})` : '(start)');
    let code = await renderShot(t);
    if (fs.existsSync(STOP)) break;
    if (code !== 0) {
      // A crash (GPU out of memory, driver reset): render.py is resumable, so try again twice.
      for (let k = 1; k <= 2 && code !== 0 && !fs.existsSync(STOP); k++) {
        log(`${t.id}: Blender exit ${code}, see ${dir}.render.log / ${dir}/error.txt; trying again (${k} of 2)`);
        if (!(await waitForGpu())) break;
        code = await renderShot(t);
      }
      if (code !== 0) { log(`${t.id}: FAILED (exit ${code}), going on to the next shot`); needsLook.push(t.id); break; }
    }
    const have = framesOn(dir, t.n);
    if (have < t.n) { log(`${t.id}: only ${have}/${t.n} frames after the render (blend frame range?)`); needsLook.push(t.id); break; }
    const r = await checkFrames(dir, { w: W, h: H, fix: pass === 0 });
    if (!r.bad.length) { progress(t, [], 'shot done, framecheck clean'); break; }
    if (pass === 0) {
      log(`${t.id}: framecheck flagged ${r.bad.join(' ')} (deleted, rendering them again): ` + r.bad.map((n) => `f${n}: ${r.why[n].join('; ')}`).join(' | '));
      pass++;
      continue;
    }
    log(`${t.id}: NEEDS A LOOK, still flagged after re-render: ` + r.bad.map((n) => `f${n}: ${r.why[n].join('; ')}`).join(' | ') +
        `  (fine -> list in ${dir}/framecheck-ok.txt; broken -> delete and re-run)`);
    needsLook.push(t.id);
    break;
  }
  if (fs.existsSync(STOP)) { log('STOP file: stopped (resume: delete it and run the same command)'); break; }
}
if (!fs.existsSync(STOP)) log(`batch end` + (needsLook.length ? `; needs a look: ${needsLook.join(' ')}` : '; every shot clean'));
try { fs.unlinkSync(`${FR}/batch.pid`); } catch {}
