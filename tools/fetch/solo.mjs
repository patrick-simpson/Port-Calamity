// Doreen's list at Pardon's (src/game/fetch.ts, src/world/pardonsFetch.ts), single player.
//
//   node tools/fetch/solo.mjs [--only=desk|lists|off|finds|kid|phone|upright] [--shots=folder]
//
// desk    Doreen, her sign, ring, badge and prompt; nothing of it out on the street
// lists   the short, regular and long list, each filled on foot with the W key round the shelves, handed in and paid; best times
// off     the clock runs out; she walks out of the doors in the middle; the list is given back; death, a car, a new game
// finds   today's Pardon's Finds still file with F in the middle of a list, one prompt at a time
// kid     more time, and one more chance when it runs out
// phone   Low, sideways: the store opens when she comes up to it, the USE button takes the list, one list is filled
// upright the strip and the clock on a phone held upright

import { boot } from '../pw.mjs';

const ONLY = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7);
const SHOTS = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').slice(8);
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail !== '' ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const want = (p) => !ONLY || ONLY.split(',').includes(p);

const SETUP = async () => {
  const [{ PD }, finds, sto, { save }, { kid }, { GOODS }] = await Promise.all([import('/src/world/pardonsSite.ts'), import('/src/world/pardonsFinds.ts'), import('/src/world/pardonsStore.ts'), import('/src/game/save.ts'), import('/src/core/kid.ts'), import('/src/world/pardonsFetch.ts')]);
  const G = window.__game.game;
  window.__f = {
    G, PD, finds, sto, save, kid, GOODS, fetch: G.todo.fetch,
    go(x, z, h = Math.PI) { window.__game.teleport(PD.XE - x, PD.ZF - z, h + Math.PI); window.__game.step(8); },
    at() { return { x: PD.XE - G.player.x, z: PD.ZF - G.player.z }; },
    // The W key is down: turn the view along the way there, as a player would, and take steps until it is done.
    walk(until, secs, way) {
      let n = 0;
      while (n < secs * 20 && !until()) {
        const w = way(); let i = 0;
        while (i < w.length - 1 && Math.hypot(w[i][0] - G.player.x, w[i][1] - G.player.z) < 0.9) i++;
        if (w.length) G.cam.yaw = Math.atan2(w[i][0] - G.player.x, w[i][1] - G.player.z);
        window.__game.step(3); n++;
      }
      return until();
    },
    state() { const f = this.fetch, r = f.run; return { busy: G.todo.busy, prompt: G.hud.promptLine, size: f.size, run: r && { got: r.got, n: r.items.length, left: r.left, total: r.total, t: r.t, tour: r.tour, goods: r.items.map((i) => i.good) }, last: f.last, money: G.player.money, obj: document.querySelector('.hud-objective.on .hud-objective-tx')?.textContent ?? '', timer: document.querySelector('.hud-timer.on')?.innerText.replace(/\s+/g, ' ') ?? '' }; },
  };
};

async function open(query, o = {}) {
  const t = await boot({ query: `net=0&stage=4&save=0&${query}`, ...o });
  await t.page.evaluate(SETUP);
  t.f = (fn, a) => t.page.evaluate(`(${fn})(window.__f, ${JSON.stringify(a ?? null)})`);
  t.pic = async (name) => { if (SHOTS) await t.shot(`${SHOTS}/${name}.png`); };
  await t.game((g) => { g.setTime(12); g.setWeather('clear'); });
  await t.f((f) => f.go(5, 9));
  for (let i = 0; i < 200; i++) {
    if (await t.f((f) => !!f.sto.pardonsStore?.goods && !!f.finds.activeFinds?.layoutForTest())) break;
    await t.step(2); await t.page.waitForTimeout(300);
  }
  return t;
}
const key = async (t, k, n = 3) => { await t.page.keyboard.down(k); await t.step(n); await t.page.keyboard.up(k); await t.step(2); };
const desk = async (t) => { await t.f((f) => f.go(3.8, -4.3)); await t.step(20); };

/** Take the next list and fill it on foot. */
async function fill(t, take, label) {
  const before = await t.f((f) => ({ ...f.state(), pts: f.save.data.counts.fetch ?? 0 }));
  await take();
  const s = await t.f((f) => f.state());
  check(s.busy === 'fetch' && s.run?.got === 0, `${label}: taken`, `${s.run?.n} things, ${s.run?.total} s, about ${Math.round(s.run?.tour ?? 0)} m to walk`);
  check(new Set(s.run.goods).size === s.run.n, `${label}: all different`);
  check(await t.f(() => { const c = document.querySelector('.hud-timer').getBoundingClientRect(), e = document.elementsFromPoint(c.x + c.width / 2, c.y + c.height / 2); return !e.some((q) => q.closest('.tt-card, [class*="tt-"]')); }), `${label}: nothing hangs over the clock`);
  await t.pic(`${label}-start`);
  await t.page.keyboard.down('KeyW');
  let ok = true, shot = false;
  for (let k = 0; k < s.run.n && ok; k++) {
    ok = await t.f((f, k) => f.walk(() => !f.fetch.run || f.fetch.run.got > k || (k === 0 && !window.__near && f.fetch.run.items.some((i) => i.close) && (window.__near = true)), 90, () => f.fetch.wayForTest()), k);
    if (!shot) { shot = true; const near = await t.f((f) => f.state()); check(/ Look /.test(near.obj) || near.run?.got > 0, `${label}: close to it the strip says what it is lying on`, near.obj); await t.pic(`${label}-near`); ok = await t.f((f, k) => f.walk(() => !f.fetch.run || f.fetch.run.got > k, 90, () => f.fetch.wayForTest()), k); }
    if (k === Math.min(2, s.run.n - 1)) await t.pic(`${label}-cart`);
  }
  const all = await t.f((f) => f.state());
  check(ok && all.run?.got === s.run.n, `${label}: everything found by walking to it`, all.run ? `${all.run.got} of ${all.run.n}, ${all.run.left.toFixed(0)} s left` : JSON.stringify(all.last));
  check(/Doreen/.test(all.obj), `${label}: then back to the desk`, all.obj);
  await t.step(20);
  await t.pic(`${label}-back`);
  await t.f((f) => f.walk(() => !f.fetch.run, 60, () => f.fetch.wayForTest()));
  await t.page.keyboard.up('KeyW');
  await t.step(20);
  const done = await t.f((f) => ({ ...f.state(), n: f.save.data.counts.fetch ?? 0, best: f.save.data.best['fetch.' + f.fetch.last?.size] }));
  await t.pic(`${label}-paid`);
  check(done.last?.won && !done.busy && !done.run, `${label}: handed in`, done.last ? `${done.last.secs} s of ${s.run.total}, $${done.last.cash}` : '');
  check(done.money - before.money === done.last?.cash && done.last.cash > 0, `${label}: paid`, `$${done.money - before.money}`);
  check(done.best === done.last?.secs && done.n === before.pts + 1, `${label}: the time is on file`, done.best);
  if (done.last) check(done.last.secs < s.run.total * 0.75, `${label}: going straight there leaves time to look`, `${Math.round(100 * done.last.secs / s.run.total)}% of the clock used`);
  return done;
}

if (want('desk') || want('lists') || want('off') || want('finds')) {
  const t = await open('q=medium');
  if (want('desk')) {
    const out = await t.f((f) => { const G = f.G; return { d: G.hud.nav.blips.some((b) => b.label === 'D'), p: G.hud.promptLine }; });
    check(out.d, 'desk: a D on the radar from the lot');
    await t.f((f) => f.go(5, -0.5)); await t.step(30);
    await t.pic('desk-in');
    await desk(t);
    const s = await t.f((f) => f.state());
    check(/^\[G\] Take Doreen's short list: 3 things/.test(s.prompt ?? ''), 'desk: the prompt at the ring', s.prompt);
    check(await t.f((f) => f.G.people.list.some((p) => p === f.fetch.clerk && p.visible)), 'desk: Doreen is behind it');
    await t.pic('desk-at');
    await t.f((f) => { f.go(41, 60); }); await t.step(40);
    await t.game((g) => { g.teleport(0, 300); g.step(40); });
    check(await t.f((f) => !f.fetch.clerk.visible && !f.sto.pardonsStore.floor && !f.fetch.prompt), 'desk: nothing of it is drawn or said across the bridge');
  }
  if (want('lists')) {
    await desk(t);
    await fill(t, () => key(t, 'KeyG'), 'short');
    await fill(t, () => key(t, 'KeyG'), 'regular');
    await fill(t, () => key(t, 'KeyG'), 'long');
    check(await t.f((f) => [0, 1, 2].every((i) => f.save.data.best['fetch.' + i] > 0)), 'lists: a best time for each length');
  }
  if (want('off')) {
    await desk(t); await key(t, 'KeyG');
    const a = await t.f((f) => f.state());
    await t.step(180);
    const b = await t.f((f) => f.state());
    check(Math.abs(a.run.left - b.run.left - 3) < 0.2, 'off: the clock runs with the game', (a.run.left - b.run.left).toFixed(2));
    const m0 = b.money;
    await t.f((f) => { f.go(20, -12); f.fetch.run.left = 2; }); await t.step(60);
    check(await t.f((f) => document.querySelector('.hud-timer')?.classList.contains('urgent')), 'off: the clock goes red at the end');
    await t.step(80);
    const c = await t.f((f) => f.state());
    await t.pic('off-late');
    check(!c.run && c.last && !c.last.won && c.money === m0 && !c.busy, 'off: out of time costs nothing and frees the floor');
    check(await t.f((f) => !f.fetch.root.children.some((m) => m.name.startsWith('fetch-'))), 'off: its things are off the shelves');
    await desk(t); await key(t, 'KeyG');
    check((await t.f((f) => f.state())).busy === 'fetch', 'off: another list at once');
    await t.f((f) => f.go(5, -4));
    await t.page.keyboard.down('KeyW');
    const p = await t.f((f) => { const z0 = f.PD.ZF; const out = f.walk(() => f.at().z > 6, 12, () => [[f.PD.XE - 5, z0 - 9]]); return out; });
    await t.page.keyboard.up('KeyW');
    check(p && (await t.f((f) => f.state())).busy === 'fetch', 'off: out of the doors, a few seconds to come back');
    await t.step(60 * 9);
    const d = await t.f((f) => f.state());
    check(!d.run && !d.busy && d.money === m0 && d.size === 0, 'off: stayed out, called off, no charge, short list next');
    await desk(t); await key(t, 'KeyG'); await t.step(320);
    check(/Give the list back/.test((await t.f((f) => f.state())).prompt ?? ''), 'off: G at the desk gives it back');
    await key(t, 'KeyG'); await t.step(3);
    const q = await t.f((f) => f.state());
    check(q.busy === 'fetch' && /Yes, give it back/.test(q.prompt ?? ''), 'off: she asks first', q.prompt);
    await key(t, 'KeyG');
    check(!(await t.f((f) => f.state())).busy, 'off: given back');
    await key(t, 'KeyG');
    await t.f((f) => { f.G.player.health = 0; }); await t.step(3);
    check(!(await t.f((f) => f.state())).run, 'off: knocked out ends it');
    await t.f((f) => { f.G.player.health = 100; }); await t.step(400);
    await desk(t); await key(t, 'KeyG');
    const had = (await t.f((f) => f.state())).busy;
    await t.f((f) => f.G.todo.newGame()); await t.step(5);
    const e = await t.f((f) => f.state());
    check(had === 'fetch' && !e.run && !e.busy && e.timer === '' && e.obj === '', 'off: a new game ends it');
    await t.f((f) => f.go(5, 9));
  }
  if (want('finds')) {
    await desk(t); await key(t, 'KeyG');
    const near = await t.f((f) => {
      const l = f.finds.activeFinds.current.find((q) => !q.gone);
      f.fetch.run.left = f.fetch.run.total = 200; f.G.player.money = Math.max(50, f.G.player.money);
      f.go(l.spot.stand[0], l.spot.stand[1]); window.__game.step(10);
      return { p: f.G.hud.promptLine, apart: Math.min(...f.finds.activeFinds.placed.flatMap((q) => f.fetch.run.items.map((i) => Math.hypot(i.at.x - q.spot.x, i.at.z - q.spot.z)))), n: f.finds.activeFinds.left };
    });
    check(/^\[F\] File it/.test(near.p ?? ''), 'finds: the F prompt in the middle of a list', near.p);
    check(near.apart >= 3, 'finds: no find within 3 m of a thing on the list', near.apart.toFixed(1));
    await t.pic('finds');
    await key(t, 'KeyF');
    const s = await t.f((f) => ({ n: f.finds.activeFinds.left, ...f.state() }));
    check(s.n === near.n - 1 && s.busy === 'fetch', 'finds: filed, and the list goes on');
  }
  check(t.errors.length === 0, 'no page errors', t.errors.slice(0, 3).join(' | '));
  await t.close();
}

if (want('upright')) {
  const t = await open('q=low', { mobile: true, width: 390, height: 844 });
  await desk(t); await key(t, 'KeyG'); await t.step(60);
  const s = await t.f((f) => f.state());
  const r = await t.page.evaluate(() => ['.hud-objective', '.hud-timer'].map((q) => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left, b.right, b.width]; }));
  check(s.busy === 'fetch' && r.every((b) => b[0] >= 0 && b[1] <= 390 && b[2] > 0), 'upright: the strip and the clock are on the screen', JSON.stringify(r.map((b) => b.map(Math.round))));
  check(await t.page.evaluate(() => getComputedStyle(document.querySelector('.hud-list')).display === 'none'), 'upright: no list card on a phone');
  await t.pic('upright');
  await t.close();
}

if (want('kid')) {
  const t = await open('q=medium&kid=1');
  await desk(t); await key(t, 'KeyG');
  const s = await t.f((f) => f.state());
  const plain = (s.run.tour / 3.2 + 36 + 12);
  check(s.run.total >= plain * 1.6, 'kid: more time', `${s.run.total} s, ${plain.toFixed(0)} otherwise`);
  await t.f((f) => { f.fetch.run.left = 0.5; }); await t.step(60);
  const b = await t.f((f) => f.state());
  check(b.run?.left > 40, 'kid: the first time it runs out she stops the clock', b.run?.left.toFixed(0));
  await t.f((f) => { f.fetch.run.left = 0.5; }); await t.step(60);
  check(!(await t.f((f) => f.state())).run, 'kid: the second time it is over');
  check(t.errors.length === 0, 'kid: no page errors', t.errors.slice(0, 3).join(' | '));
  await t.close();
}

if (want('phone')) {
  const t = await open('q=low', { mobile: true });
  check(await t.f((f) => !!f.sto.pardonsStore?.goods && !f.sto.pardonsStore.shutBoxes.length), 'phone: Low opens the store when she comes up to it');
  await t.pic('phone-door');
  // In at the door on foot.
  await t.page.keyboard.down('KeyW');
  check(await t.f((f) => f.walk(() => f.at().z < -3.5, 12, () => [[f.PD.XE - 4.6, f.PD.ZF + 5]])), 'phone: she walks in at the door');
  await t.page.keyboard.up('KeyW');
  await desk(t);
  await t.f((f) => { f.G.input.touch = true; });
  await t.step(10);
  await t.pic('phone-desk');
  const use = async () => {
    const b = await t.page.evaluate(() => { const e = [...document.querySelectorAll('#touch *')].find((q) => /^use/i.test(q.textContent.trim()) && q.getBoundingClientRect().width > 20 && getComputedStyle(q).visibility !== 'hidden'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    if (!b) { check(false, 'phone: a USE button for the list'); return key(t, 'KeyG'); }
    const c = await t.page.context().newCDPSession(t.page);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [b] }); await t.step(3);
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await t.step(3);
  };
  await fill(t, use, 'phone');
  check(t.errors.length === 0, 'phone: no page errors', t.errors.slice(0, 3).join(' | '));
  await t.close();
}

console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
