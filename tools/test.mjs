// Runs the checks in tools/ and server/test and says which failed. Every check is an ordinary script that exits 1 on a
// failure, so each can still be run alone; this only gathers them.
//
//   npm test                    quick: rules, models and the message service. No browser, about two minutes.
//   npm run test:game           the single-player checks in a real browser, one after another (about two hours on the laptop)
//   npm run test:net            the shared-town checks, against services started here
//   node tools/test.mjs game --only fuel,taxi     just these (matched against the file's path)
//   node tools/test.mjs game --jobs 2             two at a time (checks that time real frames want 1, the default)
//
// Muted, and nothing touches the live site or its service. A browser check that fails is tried once more on its own; one
// that passes then is listed as FLAKY, not as a pass. The whole output of a failed check is in shots/test/<name>.log.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'server');
const t = (file, ...args) => ({ name: [file.replace(/^tools\//, '').replace(/\.mjs$/, ''), ...args].join(' '), cmd: [file, ...args], cwd: ROOT });
const s = (file, ...args) => ({ name: ['server/' + file.replace(/\.mjs$/, ''), ...args].join(' '), cmd: ['test/' + file, ...args], cwd: SERVER });

// The game follows the real calendar: from October 20 to February 25 its roads have snow and ice on them, and in December the
// decorations are up. A check that doesn't ask for a season gets summer, so it means the same thing all year (tools/pw.mjs).
const ENV = { ...process.env, PW_QUERY: process.env.PW_QUERY ?? 'season=summer&xmas=0' };

// Every script in a folder of checks is run unless it is named here, so a new check joins by existing.
const NOT_CHECKS = new Set([
  'net/hardlib',                                     // shared code
  'net/cost', 'net/soak', 'net/hostbot',             // measurements that run for a long while
]);
const under = (dir, keep = () => true) => fs.readdirSync(path.join(ROOT, 'tools', dir)).filter((f) => f.endsWith('.mjs') && keep(f))
  .map((f) => `tools/${dir}/${f}`).filter((f) => !NOT_CHECKS.has(f.slice(6, -4)));
const solos = () => fs.readdirSync(path.join(ROOT, 'tools')).filter((d) => fs.existsSync(path.join(ROOT, 'tools', d, 'solo.mjs')) && d !== 'net').map((d) => `tools/${d}/solo.mjs`);

const SETS = {
  quick: { retry: false, limit: 5, list: () => [
    t('tools/casino/poker.mjs'), t('tools/casino/rtp.mjs'), t('tools/casino/vt.mjs'), t('tools/cars/wire.mjs'), t('tools/crash/unit.mjs'), t('tools/events/calendar.mjs'), t('tools/models/check.mjs'), t('tools/notes/check.mjs'),
    ...(fs.existsSync(path.join(SERVER, 'node_modules')) ? [
      s('local.mjs'), s('local.mjs', '--home'), s('saves.mjs'), s('saves.mjs', '--worker'), s('telnet.mjs'), s('telnet.mjs', '--worker')] : []),
  ] },
  game: { retry: true, limit: 20, list: () => [
    ...solos(), ...under('crash', (f) => f !== 'unit.mjs'), ...under('fire', (f) => !/net\.mjs$/.test(f)), 'tools/fuel/fuel.mjs', 'tools/weather/roads.mjs', 'tools/audio/surface.mjs',
    'tools/camera/cab.mjs', 'tools/cars/seated.mjs', 'tools/peds/react.mjs', 'tools/radio/react.mjs', 'tools/race/rivals.mjs', 'tools/traffic/bridge.mjs', 'tools/travel/grace.mjs',
    ...under('interiors'), 'tools/casino/sit.mjs', 'tools/casino/newgame.mjs', 'tools/casino/reload.mjs', 'tools/perf/presets.mjs', 'tools/perf/climb.mjs', 'tools/smooth/restore.mjs', 'tools/touch/overlap.mjs',
    'tools/phone/powertip.mjs', 'tools/fx/effects.mjs', 'tools/voices/play.mjs', 'tools/smooth/cuts.mjs', 'tools/smooth/motion.mjs', 'tools/cars/late.mjs', 'tools/casino/pokerplay.mjs',
    'tools/world/ghostwalls.mjs',
  ].map((f) => t(f)) },
  net: { retry: true, limit: 15, list: () => [...under('net'), 'tools/fire/net.mjs', 'tools/fire/flamer-net.mjs', 'tools/fire/molotov-net.mjs'].map((f) => t(f)) },
};

const args = process.argv.slice(2);
// A mistyped flag must not start an hour of checks.
const odd = args.filter((a) => a.startsWith('--') && !['--only', '--jobs'].includes(a));
if (odd.length) { console.error(`Usage: node tools/test.mjs [${Object.keys(SETS).join('|')}] [--only a,b] [--jobs N]`); process.exit(2); }
const flag = (k) => { const i = args.indexOf('--' + k); return i < 0 ? '' : args[i + 1] ?? ''; };
const setName = args[0] && !args[0].startsWith('--') ? args[0] : 'quick';
const set = SETS[setName];
if (!set) { console.error(`No set called ${setName}: ${Object.keys(SETS).join(', ')}`); process.exit(2); }
const only = flag('only').split(',').filter(Boolean);
const list = set.list().filter((x) => !only.length || only.some((o) => x.name.includes(o)));
if (!list.length) { console.error('Nothing matches.'); process.exit(2); }
const jobs = Math.max(1, Number(flag('jobs')) || 1);
const LOGS = path.join(ROOT, 'shots', 'test');
fs.mkdirSync(LOGS, { recursive: true });

/** Stops a check that hangs, with the browsers and services it started. */
function stop(p) {
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
  else try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ }
}
// A few of the shared-town checks (two, looks, emotes, social, spectate) expect a message service at this address and don't start
// one themselves: each gets a fresh one of its own from here, one check at a time, with nothing left from the one before.
const SERVICE = 8787;
const wants = (x) => x.cwd === ROOT && fs.readFileSync(path.join(ROOT, x.cmd[0]), 'utf8').includes(`'ws://127.0.0.1:${SERVICE}'`);
const answers = async () => { try { return (await fetch(`http://127.0.0.1:${SERVICE}/`)).ok; } catch { return false; } };
let before = Promise.resolve();
async function run(x) {
  if (!wants(x)) return once(x);
  const mine = before.then(async () => {
    // (One already running there, `wrangler dev` say, is used as it is.)
    if (await answers()) return once(x);
    const state = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-test-'));
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(SERVER, 'home', 'main.ts')], { stdio: 'ignore', windowsHide: true, env: { ...process.env, PC_PORT: String(SERVICE), PC_STATE: state } });
    const gone = new Promise((r) => p.once('exit', r));
    for (let i = 0; i < 100 && p.exitCode === null && !(await answers()); i++) await new Promise((r) => setTimeout(r, 300));
    try { return await once(x); } finally { p.kill(); await gone; fs.rmSync(state, { recursive: true, force: true }); }
  });
  before = mine.catch(() => {});
  return mine;
}
function once(x) {
  return new Promise((done) => {
    const from = Date.now();
    const p = spawn(process.execPath, x.cmd, { cwd: x.cwd, env: ENV, detached: process.platform !== 'win32', windowsHide: true });
    let out = '', late = false;
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { late = true; stop(p); }, set.limit * 60000);
    p.on('close', (code) => { clearTimeout(timer); done({ ok: code === 0 && !late, late, out, secs: Math.round((Date.now() - from) / 1000) }); });
  });
}

const failed = [], flaky = [], queue = [...list];
const say = (word, x, r) => console.log(`${word.padEnd(5)} ${x.name}  ${r.secs}s${r.late ? '  (stopped: over ' + set.limit + ' minutes)' : ''}`);
const keep = (x, r) => fs.writeFileSync(path.join(LOGS, x.name.replace(/[^\w-]+/g, '_') + '.log'), r.out);
const why = (r) => r.out.split('\n').filter((l) => /\bFAIL|Error|✗|not ok/i.test(l)).slice(0, 4).map((l) => '        ' + l.trim().slice(0, 200)).join('\n');
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let x = queue.shift(); x; x = queue.shift()) {
    const r = await run(x);
    if (r.ok) { say('ok', x, r); continue; }
    keep(x, r); failed.push(x); say(set.retry ? 'again' : 'FAIL', x, r);
    const w = why(r); if (w) console.log(w);
  }
}));
if (set.retry) for (const x of [...failed]) {
  const r = await run(x);
  if (r.ok) { failed.splice(failed.indexOf(x), 1); flaky.push(x); say('FLAKY', x, r); } else { keep(x, r); say('FAIL', x, r); }
}
console.log(`\n${list.length - failed.length - flaky.length} of ${list.length} passed` + (flaky.length ? `, ${flaky.length} only at the second try: ${flaky.map((x) => x.name).join(', ')}` : '')
  + (failed.length ? `\nFAILED: ${failed.map((x) => x.name).join(', ')}\nLogs: shots/test/` : ''));
process.exit(failed.length ? 1 : 0);
