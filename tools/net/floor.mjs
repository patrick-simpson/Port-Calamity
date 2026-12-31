// The whole bridge and all of Tepid Falls are everybody's for good (world/progress.ts FLOOR), in town as well as alone.
// Headless browsers against LOCAL services (never run two of these tests at once). Single player: tools/bridge/solo.mjs.
//
//   node tools/net/floor.mjs
//
// The main service is started on a stored town fact of an older page's: [3, 0, 200, 0], three spans and 200 held. The screens
// are read many times a second all the way through, and must never once show less than 8 spans and stage 4.
//  1. A, an old save at 5 spans, arrives alone: it is shown the whole of it, the town's 200 is kept, the fact is put right once,
//     nobody is told a span was finished.
//  2. P, a page that still has 3 spans (?bridge=3, as an older page would), leads the town and writes the old fact again: B, an
//     ordinary guest, sees the whole bridge all the same, tells the host, and the town is put right again.
//  3. Points: B earns 40. The town counts them; what B's browser saves is B's own.
//  4. The service stops: the bridge stays on both screens. It starts again: the same.
//  5. B loaded again without the town: the whole bridge and its own 40.
//  6. On the backup, where the bridge is each player's own: the whole of it, and nothing sent.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot } from '../pw.mjs';

const MAIN = 8861, LOOKUP = 8862, BACKUP = 8863, KEY = 'portcalamity.progress.v1';
const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const tmp = mkdtempSync(path.join(tmpdir(), 'pc-floor-'));
const kids = [];
const up = async (port) => { for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return true; } catch { /* not yet */ } await sleep(300); } return false; };
function startHome(port, dir) {
  const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(serverDir, 'home', 'main.ts')], { stdio: 'ignore', env: { ...process.env, PC_PORT: String(port), PC_STATE: path.join(tmp, dir) } });
  kids.push(c);
  return c;
}
const stop = async (c) => { if (c.exitCode === null) { const gone = new Promise((r) => c.once('exit', r)); try { c.kill('SIGTERM'); } catch { /* gone */ } await Promise.race([gone, sleep(5000)]); } };
const stored = (dir) => { try { return JSON.parse(readFileSync(path.join(tmp, dir, 'facts.json'), 'utf8')).bridge; } catch { return null; } };
const lookup = createServer((req, res) => {
  if (req.url.split('?')[0] !== '/main') { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': req.headers.origin ?? '*' }).end(JSON.stringify({ u: `http://127.0.0.1:${MAIN}` }));
}).listen(LOOKUP, '127.0.0.1');
const viaMain = `net=${encodeURIComponent(`ws://127.0.0.1:${BACKUP}`)}&netmain=${encodeURIComponent(`http://127.0.0.1:${LOOKUP}`)}`;
const viaBackup = `net=${encodeURIComponent(`ws://127.0.0.1:${BACKUP}`)}`;
const NOISE = /WebSocket connection to 'ws:\/\/127\.0\.0\.1:\d+\/.*failed|ERR_CONNECTION_REFUSED|Failed to load resource|request failed/;

const open = [];
async function visitor(tag, query, save) {
  const t = await boot({ start: false, query: 'net=0&q=low&card=1', width: 480, height: 270 });
  open.push(t);
  t.tag = tag; t.bridgeFacts = [];
  t.page.on('websocket', (ws) => ws.on('framesent', (f) => { if (typeof f.payload === 'string' && /"k":"bridge"/.test(f.payload)) t.bridgeFacts.push(f.payload); }));
  t.load = async (q, s) => {
    // (From a plain file: a page of the game writes its own save as it closes, over one put there.)
    await t.page.goto(`${new URL(t.url).origin}/notes.json`);
    if (s) await t.page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(s)]);
    await t.page.goto(`${new URL(t.url).origin}/index.html?q=low&season=summer&xmas=0&${q}`, { waitUntil: 'load' });
    await t.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 90000 });
    // The least this screen ever shows, and every notice about it.
    await t.page.evaluate(() => {
      const p = window.__game.progress, h = window.__game.game.hud;
      window.__least = [p.spans, p.stage]; window.__said = [];
      setInterval(() => { window.__least = [Math.min(window.__least[0], p.spans), Math.min(window.__least[1], p.stage)]; }, 20);
      for (const k of ['toast', 'tag', 'stamp']) { const f = h[k].bind(h); h[k] = (...a) => { window.__said.push(a.slice(0, 2).join(' / ')); return f(...a); }; }
      window.__game.start();
    });
  };
  t.net = () => t.page.evaluate(() => window.__game.net());
  t.town = async () => (await t.net()).town;
  t.until = async (fn, ms = 60000) => { for (const end = Date.now() + ms; ;) { const n = await t.net(); if (fn(n)) return n; if (Date.now() > end) return null; await sleep(200); } };
  t.pin = () => t.page.evaluate(() => Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }));
  t.never = async () => t.page.evaluate(() => ({ least: window.__least, said: window.__said.filter((s) => /finished|span|perpetual|open to/i.test(s)) }));
  await t.load(query, save);
  return t;
}
const quiet = (v) => same(v.least, [8, 4]) && v.said.length === 0;

mkdirSync(path.join(tmp, 'main'), { recursive: true });
writeFileSync(path.join(tmp, 'main', 'facts.json'), JSON.stringify({ bridge: [3, 0, 200, 0] }));
let home = startHome(MAIN, 'main');
const backup = startHome(BACKUP, 'backup');
try {
  if (!(await up(MAIN)) || !(await up(BACKUP))) throw new Error('the local services did not start (run `npm install` in server/ once)');

  // ── 1. An old save, alone, in a town that remembers three spans ──
  const A = await visitor('A', viaMain, { spans: 5, stage: 0, bank: 60, total: 3000 });
  let n = await A.until((x) => x.status === 'online' && x.town.host && same(x.town.bridge?.slice(0, 3), [8, 4, 200]));
  let a = await A.town();
  await sleep(1500);
  check(!!n && same(a.shown, [8, 4, 200]) && same(a.own, [8, 4, 60]), 'an old save at 5 spans joins a town of 3: the whole bridge and town, the town\'s 200 held, its own 60 kept', JSON.stringify({ shown: a.shown, own: a.own, fact: a.bridge }));
  check(A.bridgeFacts.length === 1 && same(stored('main')?.slice(0, 3), [8, 4, 200]), 'the town\'s fact is put right, once', `${A.bridgeFacts.join(' ')}; stored ${JSON.stringify(stored('main'))}`);
  let v = await A.never();
  check(quiet(v), 'the screen never showed less, and nothing was announced', JSON.stringify(v));
  open.splice(open.indexOf(A), 1); await A.close();

  // ── 2. An older page leads the town ──
  await stop(home);
  writeFileSync(path.join(tmp, 'main', 'facts.json'), JSON.stringify({ bridge: [3, 0, 200, 0] }));
  home = startHome(MAIN, 'main');
  await up(MAIN);
  const P = await visitor('P', `${viaMain}&bridge=3`);
  await P.until((x) => x.status === 'online' && x.town.host);
  await sleep(1500);
  const p0 = (await P.town()).shown;
  const B = await visitor('B', viaMain, null);
  await B.pin();
  n = await B.until((x) => x.status === 'online' && !x.town.host && same(x.town.bridge?.slice(0, 2), [8, 4]));
  const b = await B.town(), p1 = (await P.town()).shown;
  check(same(p0, [3, 0, 200]) && !!n && same(b.shown.slice(0, 2), [8, 4]) && same(p1.slice(0, 2), [8, 4]), 'a town led by a page with 3 spans: the guest has them all, and the town has them once the host is told', JSON.stringify({ hostBefore: p0, guest: b.shown, hostAfter: p1 }));
  check(B.bridgeFacts.length === 0, 'the guest wrote no fact', B.bridgeFacts.join(' '));

  // ── 3. Points ──
  const bank0 = (await B.town()).shown[2];
  await B.page.evaluate(() => window.__game.progress.add(40));
  n = await P.until((x) => x.town.shown[2] === bank0 + 40, 20000);
  const saved = JSON.parse(await B.page.evaluate((k) => { window.__game.progress.save(); return localStorage.getItem(k); }, KEY));
  check(!!n && same(saved, { spans: 8, stage: 4, bank: 40, total: 40 }), 'the guest\'s 40 points count for the town, and what it saves is its own', JSON.stringify({ town: n?.town.shown, saved }));

  // ── 4. The connection drops ──
  const before = (await B.town()).shown;
  await stop(home);
  n = await B.until((x) => x.status !== 'online' || x.home !== 'main', 40000);
  await sleep(4000);
  let c = await B.town();
  check(!!n && same(c.shown, before) && !c.inTown, 'the service stops: the bridge and the town stay as they were', JSON.stringify({ before, after: c.shown, own: c.own }));
  home = startHome(MAIN, 'main');
  await up(MAIN);
  n = await B.until((x) => x.status === 'online' && x.home === 'main' && x.town.inTown && !!x.town.bridge, 180000);
  await sleep(2000);
  c = await B.town();
  check(!!n && same(c.shown, before), 'it starts again: the same', JSON.stringify(c.shown));
  v = await B.never();
  check(quiet(v), 'the guest\'s screen never showed less all the while, and nothing was announced', JSON.stringify(v));

  // ── 5. Alone again ──
  await B.load('net=0');
  await sleep(1000);
  c = await B.town(); v = await B.never();
  check(same(c.shown, [8, 4, 40]) && quiet(v), 'loaded again without the town: the whole bridge and its own 40', JSON.stringify({ shown: c.shown, ...v }));

  // ── 6. The backup ──
  B.bridgeFacts.length = 0;
  await B.load(viaBackup, { spans: 2, stage: 0, bank: 10, total: 900 });
  n = await B.until((x) => x.status === 'online' && x.home === 'backup');
  await sleep(3000);
  c = await B.town(); v = await B.never();
  check(!!n && same(c.shown, [8, 4, 10]) && B.bridgeFacts.length === 0 && quiet(v), 'on the backup: the whole bridge, its own points, nothing sent about it', JSON.stringify({ shown: c.shown, ...v }));
  const errs = [...P.errors, ...B.errors].filter((e) => !NOISE.test(e));
  check(errs.length === 0, 'no errors from the game', errs.slice(0, 2).join(' | ').slice(0, 300));
} catch (e) {
  check(false, 'the test ran to the end', String(e && e.stack || e).slice(0, 600));
} finally {
  for (const t of open.splice(0)) await t.close().catch(() => {});
  lookup.close();
  await stop(home); await stop(backup);
  for (const c of kids) await stop(c);
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
