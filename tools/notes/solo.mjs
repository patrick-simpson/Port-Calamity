// The end of the Settings page: the trailers and the release notes (src/ui/notes.ts, src/ui/promo.ts), single player.
//
//   node tools/notes/solo.mjs [--only=notes|trailers|early|start|phone|upright] [--shots=folder]
//
// notes     nothing fetched before it is asked for; a line that fails and one that works; the newest open, the rest under
//           their months; keyboard and gamepad; markup in the file stays text; the running build's own news on top
// trailers  two in the list (the newest's end card moved to 2 s, here only): the right file and end card each
//           time, sound and pause put back, skipped by key, tap and pad, a file that fails, two presses at once, nothing seen
// early     skipped by key, click or tap before its file can play, on a line of several speeds: nothing is left over the game
// start     ?promo=1 still plays the newest at the start and marks it; none of it for an automated browser otherwise
// phone, upright   what is on the screen is big enough, inside it, and opens to a tap

import fs from 'node:fs';
import path from 'node:path';
import { boot, ROOT } from '../pw.mjs';

const ONLY = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7);
const SHOTS = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').slice(8);
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail !== '' ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const want = (p) => !ONLY || ONLY.split(',').includes(p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FILE = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/notes.json'), 'utf8')).releases;

async function open(query, o = {}) {
  const t = await boot({ query: `net=0&stage=4&save=0&q=low&${query}`, ...o });
  t.asked = [];
  t.page.on('request', (r) => { if (/notes\.json|\/promo\//.test(r.url())) t.asked.push(new URL(r.url()).pathname + new URL(r.url()).search); });
  t.pic = async (name) => { if (SHOTS) await t.shot(`${SHOTS}/${name}.png`); };
  t.settings = async () => {
    await t.game((g) => { g.game.setPaused(true); g.game.todo.menu.setTab(3); });
    await t.page.waitForSelector('#mn-trailers [data-trailer]', { state: 'attached' });
  };
  t.see = (sel, block = 'start') => t.page.evaluate(([s, b]) => document.querySelector(s).scrollIntoView({ block: b }), [sel, block]);
  return t;
}
/** A gamepad of our own: t.pad(0) presses A for a moment. */
const padIn = (t) => t.page.evaluate(() => { const p = { connected: true, mapping: 'standard', index: 0, id: 'test', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; window.__pad = p; navigator.getGamepads = () => [p, null, null, null]; });
const press = async (t, i) => { for (const on of [true, false]) { await t.page.evaluate(([i, on]) => { window.__pad.buttons[i] = { pressed: on, value: on ? 1 : 0 }; }, [i, on]); await sleep(130); } };
const text = (t, sel) => t.page.evaluate((s) => document.querySelector(s)?.innerText ?? '', sel);
const others = (t) => t.errors.filter((e) => !/notes\.json|promo\//.test(e));

if (want('notes')) {
  const t = await open('promo=0');
  let mode = 'block';
  const nasty = { releases: [{ date: '2026-12-30', title: 'Test <img src=x onerror="window.__bad=1"> title', items: ['<b>bold</b> & <script>window.__bad=1</script>'], covers: [FILE[0].title, ...(FILE[0].covers ?? [])] }, { date: 'soon', title: 'No date', items: ['x'] }, null, ...FILE.slice(1)] };
  await t.page.route(/notes\.json/, (r) => mode === 'block' ? r.abort() : mode === 'nasty' ? r.fulfill({ json: nasty }) : mode === 'slow' ? sleep(900).then(() => r.continue()) : r.continue());
  await t.settings();
  await sleep(300);
  check(t.asked.length === 0, 'notes: nothing fetched by opening Settings', t.asked.join(' '));
  await t.see('#mn-notes');
  await t.page.click('.nt-show');
  await t.page.waitForSelector('.nt-again');
  check(/did not load/.test(await text(t, '#mn-notes [role=status]')), 'notes: a line that fails is said plainly');
  await t.pic('desktop-notes-failed');
  mode = 'pass';
  await t.page.click('.nt-again');
  await t.page.waitForSelector('.nt-new');
  check(/notes\.json\?v=\w+/.test(t.asked.at(-1)), 'notes: Try again works, with the build in the address', t.asked.at(-1));
  check(await t.page.evaluate(() => document.activeElement?.classList.contains('nt-show')), 'notes: and the focus is still on the page');
  const s = await t.page.evaluate(() => ({ top: document.querySelector('.nt-new h4').textContent, items: document.querySelectorAll('.nt-new li').length, months: [...document.querySelectorAll('.nt-month > h4')].map((e) => e.innerText.replace(/\s+/g, ' ')), li: document.querySelectorAll('.nt-items').length }));
  check(s.items > 0 && s.li === 1, 'notes: the newest is open and only that', s.top);
  check(s.months.length === new Set(FILE.map((r) => r.date.slice(0, 7))).size, 'notes: the rest are under their months', s.months.join(' | '));
  await t.see('#mn-trailers');
  await t.pic('desktop-notes');
  // The keyboard: Tab to the month, Enter, Tab to an entry, Space.
  await t.page.focus('.nt-show');
  await t.page.keyboard.press('Tab'); await t.page.keyboard.press('Enter');
  check(await t.page.evaluate(() => document.activeElement.getAttribute('aria-expanded') === 'true' && document.querySelectorAll('.nt-one').length > 0), 'notes: Tab and Enter open a month');
  await t.page.keyboard.press('Tab'); await t.page.keyboard.press('Space');
  const one = await t.page.evaluate(() => { const b = document.activeElement, u = document.getElementById(b.getAttribute('aria-controls')); return { on: b.getAttribute('aria-expanded'), n: u?.querySelectorAll('li').length, label: b.innerText.replace(/\s+/g, ' ') }; });
  check(one.on === 'true' && one.n > 0, 'notes: Tab and Space open an entry', one.label);
  check(await t.game((g) => g.game.state) === 'paused', 'notes: none of that closed the menu');
  await t.see('.nt-month');
  await t.pic('desktop-notes-open');
  // Another setting redraws the page; what she opened stays open.
  await t.page.evaluate(() => document.querySelector('[data-set="invertY"]').click());
  await t.page.evaluate(() => document.querySelector('[data-set="invertY"]').click());
  check(await t.page.evaluate(() => document.querySelectorAll('.nt-one .nt-items').length === 1 && document.querySelectorAll('#mn-notes').length === 1), 'notes: still as she left it after another setting changed');
  // The two buttons at the top of the page go there.
  for (const id of ['mn-trailers', 'mn-notes']) {
    await t.page.evaluate(() => { document.querySelector('.mn-pane.on').scrollTop = 0; });
    await t.page.click(`[data-set="jump"][data-v="${id}"]`);
    check(await t.page.evaluate((id) => { const e = document.getElementById(id), p = document.querySelector('.mn-pane.on').getBoundingClientRect(), b = e.querySelector('h3').getBoundingClientRect(); return b.top >= p.top - 1 && b.bottom <= p.bottom && e.contains(document.activeElement); }, id), `notes: the button at the top of Settings goes to ${id}`);
  }
  // The gamepad walks down onto the page's buttons and A shuts and opens.
  await padIn(t);
  await t.page.focus('.nt-show');
  await press(t, 13); await press(t, 0);
  check(await t.page.evaluate(() => document.activeElement.closest('.nt-month') && document.activeElement.getAttribute('aria-expanded') === 'false' && !document.querySelector('.nt-one')), 'notes: down and A on a gamepad shut the month');
  await press(t, 0); await press(t, 13); await press(t, 13);
  check(await t.page.evaluate(() => !!document.activeElement.closest('.nt-one')), 'notes: open again, and down goes through the entries');
  await t.page.evaluate(() => { window.__pad.axes[3] = 1; }); const y0 = await t.page.evaluate(() => document.querySelector('.mn-pane.on').scrollTop); await sleep(200);
  await t.page.evaluate(() => { window.__pad.axes[3] = 0; });
  check(await t.page.evaluate(() => document.querySelector('.mn-pane.on').scrollTop) > y0, 'notes: the right stick scrolls it');
  // A slow line: the page stays where she has gone meanwhile, and goes to the notes if she waited.
  for (const away of [true, false]) {
    mode = 'slow';
    await t.page.evaluate(() => { const n = window.__game.game.todo.menu.notes; n.all = null; if (n.on) n.show.click(); });
    await t.see('.nt-show', 'end');
    await t.page.click('.nt-show');
    if (away) await t.page.evaluate(() => { document.querySelector('.mn-pane.on').scrollTop = 0; });
    await t.page.waitForSelector('.nt-new', { state: 'attached' }); await sleep(100);
    const at = await t.page.evaluate(() => { const p = document.querySelector('.mn-pane.on'); return { top: p.scrollTop, off: document.querySelector('.nt-new').getBoundingClientRect().top < p.getBoundingClientRect().bottom }; });
    check(away ? at.top === 0 : at.off, away ? 'notes: come late, they do not pull her back' : 'notes: come late, they are in sight if she waited', JSON.stringify(at));
  }
  // Words are words.
  mode = 'nasty';
  const w = await t.page.evaluate(async (file) => {
    const { NotesPages, unfiled } = await import('/src/ui/notes.ts');
    const p = new NotesPages(); document.body.append(p.el); p.el.querySelector('.nt-show').click();
    for (let i = 0; i < 50 && !p.el.querySelector('.nt-new'); i++) await new Promise((r) => setTimeout(r, 50));
    const out = { h: p.el.querySelector('.nt-new h4').textContent, li: p.el.querySelector('.nt-new li').textContent, made: p.el.querySelectorAll('img, script, li b').length, bad: window.__bad ?? 0, months: p.el.querySelectorAll('.nt-month').length };
    p.el.remove();
    const all = [{ date: '2026-12-29', title: 'Short one', items: ['x'], covers: ['The long title of it'] }];
    out.own = [unfiled({ title: 'Snow plows for hire', notes: 'One\nline.\n\nTwo.' }, all), unfiled({ title: 'the long title of  it.', notes: '' }, all), unfiled({ title: 'Short one', notes: '' }, all), unfiled({ title: 'Behind the scenes: x', notes: '' }, all), unfiled({ title: '', notes: '' }, all)];
    return out;
  });
  check(/^Test <img/.test(w.h) && /^<b>bold/.test(w.li) && w.made === 0 && !w.bad, 'notes: markup in the file is shown as written');
  check(w.months > 0, 'notes: an entry that is not in order is passed over, the rest are there');
  check(w.own[0]?.title === 'Snow plows for hire' && w.own[0].items.join('|') === 'One line.|Two.', 'notes: this build\'s own news goes on top when the file has not got it', JSON.stringify(w.own[0]));
  check(w.own.slice(1).every((x) => x === null), 'notes: not when the file has it, under its own title or another, nor what is behind the scenes');
  check(others(t).length === 0, 'notes: no page errors', others(t).slice(0, 3).join(' | '));
  await t.close();
}

/** What is playing. */
const on = (t) => t.page.evaluate(() => { const v = document.querySelector('.pr-root video'); return { open: window.__game.promo.playing, n: document.querySelectorAll('.pr-root').length, src: v?.currentSrc.replace(/.*\/promo\//, '') ?? '', at: v?.currentTime ?? -1, paused: v?.paused, card: !!document.querySelector('.pr-end.on'), frozen: window.__game.game.frozen }; });
const until = async (t, fn, ms = 20000) => { const end = Date.now() + ms; let s; do { s = await on(t); if (fn(s)) return s; await sleep(60); } while (Date.now() < end); return s; };

if (want('trailers')) {
  const t = await open('promo=0');
  let mode = '';
  await t.page.route(/\/promo\//, (r) => {
    const u = r.request().url();
    if (mode === 'none' || (mode === 'webm' && /\.webm/.test(u))) return r.abort();
    // The test browser has no H.264: the mp4 is the webm under that name.
    return /\.mp4/.test(u) ? r.continue({ url: u.replace('.mp4', '.webm') }) : r.continue();
  });
  await t.page.evaluate(async () => { (await import('/src/ui/promo.ts')).TRAILERS[0].hit = 2; });
  await t.page.mouse.click(640, 360); await t.game((g) => g.step(20));
  await t.settings();
  await sleep(300);
  check(t.asked.length === 0, 'trailers: nothing fetched before Watch', t.asked.join(' '));
  check((await t.page.$$eval('#mn-trailers [data-trailer]', (b) => b.map((x) => x.dataset.trailer))).join() === 'promo-4,promo-3', 'trailers: both are listed, newest first');
  await t.see('#mn-trailers');
  await t.pic('desktop-trailers-two');
  await t.game((g) => g.freeze(false));
  const gain = () => t.game((g) => { const c = g.game.audio?.core; return c ? { v: c.master.gain.value, state: c.master.context.state } : null; });
  const g0 = await gain();
  // The new one: its own file, its own end card.
  await t.page.click('[data-trailer="promo-4"]');
  let s = await until(t, (s) => s.at > 0.2);
  check(s.open && /^cars_720\.webm/.test(s.src) && s.frozen && !s.card, 'trailers: the first plays its own file, the game held', JSON.stringify(s));
  s = await until(t, (s) => s.card);
  check(s.card && s.at >= 2 && s.at < 3.2, 'trailers: its end card comes at its own time', s.at.toFixed(2));
  await t.page.keyboard.press('KeyM');
  s = await on(t);
  check(!s.open && !s.frozen && await t.game((g) => g.game.state) === 'paused' && await t.page.evaluate(() => window.__game.game.todo.menu.tab === 3), 'trailers: a key ends it, the menu is as it was');
  // The old one at once, while the first is still fading.
  await t.page.evaluate(() => document.querySelector('[data-trailer="promo-3"]').click());
  s = await until(t, (s) => s.at > 3);
  check(s.open && /^promo_720\.webm/.test(s.src) && s.n === 1 && !s.card && !s.paused, 'trailers: the other right after it: the right file, no end card at 3 s', JSON.stringify(s));
  await t.page.evaluate(() => { document.querySelector('.pr-root video').currentTime = 54.3; });
  s = await until(t, (s) => s.card);
  check(s.card && s.at >= 54.75, 'trailers: its card comes at 54.75', s.at.toFixed(2));
  const v = await t.page.evaluateHandle(() => document.querySelector('.pr-root video'));
  await t.page.mouse.click(640, 100);
  await sleep(500);
  check(await v.evaluate((v) => !v.isConnected && v.paused && !v.getAttribute('src') && v.networkState === 0) && (await on(t)).n === 0, 'trailers: a tap ends it and the video is let go');
  // Twice at once.
  const before = await t.game((g) => g.promo.stats.played);
  await t.page.evaluate(() => { document.querySelector('[data-trailer="promo-3"]').click(); document.querySelector('[data-trailer="promo-4"]').click(); document.querySelector('[data-trailer="promo-3"]').click(); });
  s = await until(t, (s) => s.at > 0.2);
  check(/^promo_/.test(s.src) && s.n === 1 && await t.game((g) => g.promo.stats.played) === before + 1, 'trailers: pressed three times at once: one plays, the first pressed');
  // The gamepad: a press ends it and does nothing underneath.
  await padIn(t); await sleep(100);
  await press(t, 1);
  check(!(await on(t)).open && await t.game((g) => g.game.state) === 'paused', 'trailers: B on a gamepad ends it and does not close the menu');
  await t.page.focus('[data-trailer="promo-4"]'); await press(t, 0);
  s = await until(t, (s) => s.at > 0.2);
  check(s.open && /^cars_/.test(s.src), 'trailers: A on a gamepad starts it, and letting go of A does not end it');
  await press(t, 9); await sleep(150);
  check(!(await on(t)).open && await t.game((g) => g.game.state) === 'paused', 'trailers: Start ends it, still in the menu');
  // Enter held down.
  await t.page.focus('[data-trailer="promo-4"]');
  await t.page.keyboard.down('Enter'); await sleep(200); await t.page.keyboard.down('Enter'); await t.page.keyboard.down('Enter');
  check((await on(t)).open, 'trailers: Enter held down does not end what it started');
  await t.page.keyboard.up('Enter'); await t.page.keyboard.press('Escape');
  check(!(await on(t)).open && await t.game((g) => g.game.state) === 'paused', 'trailers: Esc ends the trailer only');
  await sleep(450);
  // Files that fail.
  mode = 'webm';
  await t.page.click('[data-trailer="promo-4"]');
  s = await until(t, (s) => s.at > 0.2);
  check(s.open && /^cars_720\.mp4/.test(s.src), 'trailers: when the first file fails the second plays', JSON.stringify(s));
  await t.page.keyboard.press('Escape');
  mode = 'none';
  await t.page.click('[data-trailer="promo-3"]');
  s = await until(t, (s) => !s.open);
  check(!s.open && !s.frozen && /Around town.*did not load/.test(await text(t, '#mn-trailers [role=status]')), 'trailers: when none load it says so and the menu is back', await text(t, '#mn-trailers [role=status]'));
  await t.pic('desktop-trailers-failed');
  await sleep(450);
  await t.page.click('.pr-menu');
  await until(t, (s) => !s.open);
  check(/try again/i.test(await text(t, '.pr-menu')), 'trailers: the footer button says so too', await text(t, '.pr-menu'));
  mode = '';
  await sleep(450);
  check(await t.page.evaluate(() => localStorage.getItem('pc-promo-seen')) === null, 'trailers: none of this counts as having seen the newest');
  await t.page.click('.pr-menu');
  s = await until(t, (s) => s.at > 0.2);
  check(/^cars_/.test(s.src) && await text(t, '.pr-menu') .then((x) => /^watch the trailer$/i.test(x)), 'trailers: the footer plays the newest');
  await t.page.keyboard.press('Escape');
  check(await t.page.evaluate(() => localStorage.getItem('pc-promo-seen')) === 'promo-4', 'trailers: and that one counts');
  // Back in the game: sound where the sliders say, and running.
  await t.game((g) => g.game.setPaused(false)); await sleep(900);
  const g1 = await gain(), vol = await t.page.evaluate(async () => (await import('/src/game/save.ts')).save.data.settings.volMaster);
  check(!!g1 && Math.abs(g1.v - vol * vol) < 0.01, 'trailers: the game\'s sound is back where the slider has it', JSON.stringify({ g0, g1, vol }));
  check(await t.game(async (g) => { const a = g.game.time; await new Promise((r) => setTimeout(r, 400)); return g.game.time > a; }), 'trailers: and the game runs');
  check(others(t).length === 0, 'trailers: no page errors', others(t).slice(0, 3).join(' | '));
  await t.close();
}

/**
 * Skipped before it can play. The files wait `late` ms; the skip comes `gap` ms after the start, so the file turns up
 * before, during and after the layer's fade. Then nothing may be on the page, and no video left running.
 */
async function early(t, name, start, skip, at) {
  await t.game((g) => g.freeze(false));
  let late = 0;
  await t.page.route(/\/promo\//, async (r) => { await sleep(late); await r.continue().catch(() => {}); });
  // Every video there is, on the page or off it.
  await t.page.evaluate(() => { const make = document.createElement.bind(document); window.__vids = []; document.createElement = (n, o) => { const e = make(n, o); if (n === 'video') window.__vids.push(e); return e; }; });
  const bad = [];
  let before = 0;
  for (const [l, gap] of [[0, 30], [0, 60], [0, 120], [100, 30], [200, 60], [350, 60], [700, 60]]) {
    late = l;
    await start(); await sleep(gap);
    if (await t.page.evaluate(() => { const v = document.querySelector('.pr-root video'); return !!v && v.readyState < 3; })) before++;
    await skip(); await sleep(1300);
    const s = await on(t), left = await t.page.evaluate(() => window.__vids.filter((v) => !v.paused).length);
    if (s.open || s.n || s.frozen || left) bad.push(JSON.stringify({ l, gap, open: s.open, layers: s.n, frozen: s.frozen, left }));
    if (s.n) await t.page.evaluate(() => { for (const e of document.querySelectorAll('.pr-root')) e.remove(); for (const v of window.__vids) v.pause(); });
  }
  check(before > 2, `${name}: skipped before the file could play`, `${before} of 7`);
  check(bad.length === 0, `${name}: and nothing is left over the game`, bad.join(' '));
  check(await t.page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#menu'), at), `${name}: a press reaches the menu again`);
}

if (want('early')) {
  const t = await open('promo=0');
  await t.settings(); await t.see('#mn-trailers', 'center');
  const mid = await t.page.evaluate(() => { const b = document.querySelector('[data-trailer]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await early(t, 'early, two clicks', () => t.page.mouse.click(...mid), () => t.page.mouse.click(...mid), mid);
  check(others(t).length === 0, 'early: no page errors', others(t).slice(0, 3).join(' | '));
  await t.close();
  const p = await open('promo=0', { mobile: true, width: 844, height: 390 });
  await p.game((g) => { g.game.input.touch = true; });
  await p.settings(); await p.see('#mn-trailers', 'center');
  const at = await p.page.evaluate(() => { const b = document.querySelector('[data-trailer]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await early(p, 'early, two taps', () => p.page.touchscreen.tap(...at), () => p.page.touchscreen.tap(...at), at);
  await p.close();
  // At the start: the file is still on its way when the game begins, and a key passes it up.
  const u = await open('promo=1', { start: false });
  await u.page.waitForFunction(() => window.__game.boot.playableAt > 0, null, { timeout: 120000 });
  let go;
  const held = new Promise((r) => { go = r; });
  await u.page.route(/\/promo\//, async (r) => { await held; await r.continue().catch(() => {}); });
  await u.page.evaluate(() => { const p = window.__game.promo; p.free(p.ready); p.ready = null; });
  await u.page.keyboard.press('Space');
  let s = await until(u, (s) => s.open);
  check(s.open && s.frozen, 'early, start: the game waits for the file');
  await u.page.keyboard.press('Space'); go(); await sleep(1500);
  s = await on(u);
  check(!s.open && !s.n && !s.frozen && await u.game((g) => g.game.state) === 'play', 'early, start: a key passes it up, and the game is on with nothing over it', JSON.stringify(s));
  check(await u.page.evaluate(() => localStorage.getItem('pc-promo-seen')) === null, 'early, start: it is offered again next time');
  await u.close();
}

if (want('start')) {
  const t = await open('promo=1', { start: false });
  const lifted = (t) => t.page.waitForFunction(() => window.__game.boot.playableAt > 0, null, { timeout: 120000 });
  /** What the title card has a video for. */
  const early = (t) => t.page.evaluate(() => window.__game.promo.ready?.v.currentSrc.replace(/.*\//, '') ?? '');
  await lifted(t);
  check(/^cars_720/.test(await early(t)), 'start: with ?promo=1 the newest is fetched under the title card', await early(t));
  await t.page.keyboard.press('Space');
  let s = await until(t, (s) => s.at > 0.2);
  check(s.open && /^cars_720\.webm/.test(s.src) && s.frozen, 'start: the key that starts the game starts it');
  await t.page.evaluate(() => { document.querySelector('.pr-root video').currentTime = 48.4; });
  s = await until(t, (s) => s.card);
  check(s.card && s.at >= 48.9 && s.at < 50, 'start: the name comes up over the town at dusk, at 48.9', s.at.toFixed(2));
  await sleep(900); await t.pic('start-card');
  await t.page.keyboard.press('Space'); await sleep(500);
  s = await on(t);
  check(!s.open && !s.frozen && s.n === 0 && await t.game((g) => g.game.state) === 'play', 'start: a key ends it and the game is on');
  check(await t.page.evaluate(() => localStorage.getItem('pc-promo-seen')) === 'promo-4', 'start: and it has been seen');
  check(others(t).length === 0, 'start: no page errors', others(t).slice(0, 3).join(' | '));
  await t.close();
  const u = await open('', { start: false });
  await lifted(u);
  const none = await early(u);
  await u.page.keyboard.press('Space'); await sleep(800);
  check(none === '' && !(await on(u)).open && await u.game((g) => g.game.state) === 'play', 'start: an automated browser gets none and fetches none');
  await u.close();
}

for (const [name, w, h] of [['phone', 844, 390], ['upright', 390, 844]]) if (want(name)) {
  const t = await open('promo=0', { mobile: true, width: w, height: h });
  await t.game((g) => { g.game.input.touch = true; });
  await t.settings();
  await t.see('#mn-trailers');
  await t.pic(`${name}-trailers`);
  await t.page.tap('.nt-show');
  await t.page.waitForSelector('.nt-new');
  await t.see('#mn-notes');
  await t.pic(`${name}-notes`);
  await t.page.tap('.nt-month .nt-fold');
  await t.page.tap('.nt-one:nth-child(2) .nt-fold');
  await t.see('.nt-month');
  await t.pic(`${name}-notes-open`);
  const r = await t.page.evaluate(() => {
    const pane = document.querySelector('.mn-pane.on'), box = pane.getBoundingClientRect(), out = { small: [], wide: [], low: [], side: pane.scrollWidth - pane.clientWidth };
    for (const e of document.querySelectorAll('#mn-trailers b, #mn-trailers small, #mn-notes li, #mn-notes .nt-lead, #mn-notes h4 b, .nt-new h4, .nt-one b')) if (parseFloat(getComputedStyle(e).fontSize) < 15) out.small.push(e.className + e.tagName + getComputedStyle(e).fontSize);
    for (const e of document.querySelectorAll('#mn-more *')) { const b = e.getBoundingClientRect(); if (b.width && (b.right > box.right + 1 || b.left < box.left - 1)) out.wide.push(e.className + e.tagName); }
    for (const e of document.querySelectorAll('#mn-more button')) if (e.getBoundingClientRect().height < 43.5) out.low.push(e.innerText);
    return out;
  });
  check(r.small.length === 0, `${name}: what there is to read is 15 px or more`, r.small.slice(0, 3).join(' '));
  check(r.wide.length === 0 && r.side <= 0, `${name}: nothing runs off the side`, r.wide.slice(0, 3).join(' '));
  check(r.low.length === 0, `${name}: every button is big enough for a thumb`, r.low.slice(0, 3).join(' '));
  check(await t.page.evaluate(() => document.querySelectorAll('.nt-one .nt-items li').length > 0), `${name}: a tap opens a month and an entry`);
  await t.see('#mn-trailers', 'center');
  await t.page.tap('[data-trailer="promo-4"]');
  let s = await until(t, (s) => s.at > 0.2);
  check(s.open && /^cars_720/.test(s.src), `${name}: Watch plays the lighter file`);
  await t.page.touchscreen.tap(w / 2, h / 2); await sleep(500);
  s = await on(t);
  check(!s.open && s.n === 0 && await t.game((g) => g.game.state) === 'paused', `${name}: a tap ends it, back in Settings`);
  check(others(t).length === 0, `${name}: no page errors`, others(t).slice(0, 3).join(' | '));
  await t.close();
}

console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
