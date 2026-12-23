// Phone keys never overlap (Fixes, U1), real Chromium touch, in both layouts of Settings > Buttons on the screen: All, then Few.
//
//   node tools/touch/overlap.mjs [--shot=scratch/touch13/name.png]
//
// For 844x390, 932x430, 740x360, 667x375, 1024x768 (landscape) and 390x844 (portrait), on foot and in a car, with and without a
// weapon, and with Large buttons: reads every visible touch key's rect, asserts no two overlap and all sit inside the viewport.
// Then proves a real touch (CDP) at FIRE's centre fires and does not open chat, and a tap at chat's centre opens chat.
// Few (the default) also with Small buttons, left-handed, 870x390, a prompt of two lines up, GET IN beside a car, MORE shut and open;
// and there the keys may not sit on the radar, the cash, the speed or the weapon slip either, the middle of the picture (where the
// car is) stays empty with MORE shut, and nothing is shorter or narrower than a thumb needs.
// Then Few with everything up at once: a two-line errand and its clock, the next turn, a three-line notice, heat, snow, a knock, the
// longest thing anybody says, a prompt. No piece of the HUD may lie on another or on a key, no words are cut off, and what she drives
// (a pickup, a bus) or she herself stands clear of the keys and the bar. Held upright, the card about turning the phone comes and goes.
// Prints PASS/FAIL per check; exits 1 on a FAIL.
import { boot } from '../pw.mjs';

const shotArg = process.argv.find((a) => a.startsWith('--shot='))?.slice(7);
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const t = await boot({ query: 'net=0&stage=4', mobile: true });
const ev = (fn, a) => t.page.evaluate(fn, a);
// (No automatic replays: they put the keys away for a few seconds whenever a car takes a knock.)
await t.game((g) => { g.game.cam.replay.auto = false; g.setTime(14); g.setWeather('clear'); g.step(30); });
const cdp = await t.page.context().newCDPSession(t.page);
const tap = async (x, y, hold = 80) => {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await t.page.waitForTimeout(hold);
  await ev(() => window.__game.step(3));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await ev(() => window.__game.step(3));
};
const keys = () => ev(() => [...document.querySelectorAll('#touch .t-key')].filter((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; })
  .map((e) => { const r = e.getBoundingClientRect(); return { n: (e.className.split(' ').find((c) => /^t-/.test(c) && c !== 't-key') || e.id).slice(2), x: r.x, y: r.y, w: r.width, h: r.height }; }));
const chatOpen = () => ev(() => window.__game.game.chat.open);
const SIZES = [[844, 390], [932, 430], [740, 360], [667, 375], [1024, 768], [390, 844]];
const setFoot = (armed, drive) => ev(([armed, drive]) => {
  const g = window.__game.game, w = g.player.weapons;
  if (g.player.vehicle) g.player.exit(); window.__game.step(5);
  w.clear(); if (armed) { w.give('molotov', 2); w.select(5); }
  // Her earlier Molotovs light her own street; start every state on fresh ground at full health.
  const p = g.player; window.__home = window.__home || [p.x, p.z]; window.__game.teleport(window.__home[0], window.__home[1]); g.player.health = 100; window.__game.step(10);
  if (drive) { const p = g.player; const id = g.vehicles.spawn('sedan', p.x + 3.2, p.z, p.h).id; window.__game.step(10); window.__game.drive(id); }
  window.__game.step(20);
}, [armed, drive]);
const setSize = (big) => ev((big) => { const s = JSON.parse(localStorage.getItem('pc.touch') || '{}'); s.size = big ? 'large' : 'normal'; localStorage.setItem('pc.touch', JSON.stringify(s)); window.dispatchEvent(new StorageEvent('storage')); }, big);
let shot = false;
// She must be able to throw before a throw can be missed: traffic (these keys are tried on a real street) may just have knocked her down.
const ready = () => ev(() => { const g = window.__game.game, p = g.player; for (let i = 0; i < 60 && !p.canFight; i++) { if (i % 20 === 19) window.__game.teleport(window.__home[0], window.__home[1]); p.health = 100; window.__game.step(10); } g.vehicles.list.filter((v) => Math.hypot(v.x - p.x, v.z - p.z) < 40).forEach((v) => g.vehicles.remove(v)); p.health = 100; window.__game.step(1); return p.canFight; });
const overlaps = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
// ── All ──
await ev(() => { window.__game.game.touchUI.prefs.set({ few: false }); window.__game.step(3); });
for (const big of [false, true]) {
  if (big) {
    await ev(() => { window.__game.game.setPaused(true); window.__game.game.todo.menu.setTab(3); window.__game.step(2); });
    await ev(() => { const b = [...document.querySelectorAll('#mn-touch button')].find((x) => /large/i.test(x.textContent)); b?.click(); });
    await ev(() => { window.__game.game.setPaused(false); window.__game.step(3); });
  }
  for (const [w, h] of SIZES) {
    await t.page.setViewportSize({ width: w, height: h });
    await t.page.waitForTimeout(150);
    for (const [armed, drive] of [[false, false], [true, false], [false, true], [true, true]]) {
      await setFoot(armed, drive);
      await t.page.waitForTimeout(60);
      const ks = await keys();
      const tag = `${w}x${h}${big ? ' large' : ''} ${drive ? 'car' : 'foot'} ${armed ? 'armed' : 'bare'}`;
      const bad = [];
      for (let i = 0; i < ks.length; i++) {
        const a = ks[i];
        if (a.x < -0.5 || a.y < -0.5 || a.x + a.w > w + 0.5 || a.y + a.h > h + 0.5) bad.push(`${a.n} outside`);
        for (let j = i + 1; j < ks.length; j++) { const b = ks[j]; if (a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5) bad.push(`${a.n}x${b.n}`); }
      }
      check(bad.length === 0, `${tag}: ${ks.length} keys, no overlap, all inside`, bad.join(' '));
      if (!big && w === 844 && armed && !drive && shotArg && !shot) { shot = true; await t.page.screenshot({ path: shotArg }); }
      // Real touches, landscape only (portrait shows the turn-sideways card).
      if (w > h && armed && !drive) {
        const fire = ks.find((k) => k.n === 'fire'), chat = ks.find((k) => k.n === 'chat');
        if (!fire || !chat) { check(false, `${tag}: fire and chat keys present`); continue; }
        await ev(() => { const g = window.__game.game; g.chat.close(); window.__game.teleport(window.__home[0], window.__home[1]); g.player.health = 100; window.__game.step(8); });
        await ready();
        // Thumb down on FIRE's centre: the game must see FIRE held (and nothing else), chat must stay shut, a throw follows when she can fight.
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fire.x + fire.w / 2, y: fire.y + fire.h / 2 }] });
        await t.page.waitForTimeout(100);
        const held = await ev(() => { const g = window.__game.game; const o = { held: [...g.input.held].join(','), t0: g.player.weapons.molotov.stats.thrown }; window.__game.step(3); o.chat = g.chat.open; o.can = g.player.canFight; o.threw = g.player.weapons.molotov.stats.thrown - o.t0; return o; });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await ev(() => window.__game.step(3));
        check(held.threw === 1 && !held.chat, `${tag}: touch at FIRE's centre throws a Molotov, chat stays shut`, JSON.stringify(held));
        await ev(() => window.__game.step(40));
        await tap(chat.x + chat.w / 2, chat.y + chat.h / 2);
        const opened2 = await chatOpen();
        check(opened2, `${tag}: tap at chat's centre opens chat`, `chat=${opened2}`);
        await ev(() => { window.__game.game.chat.close(); window.__game.step(5); });
      }
    }
  }
}

// ── Few ──
const few = (p) => ev((p) => { const s = window.__game.game.touchUI.prefs; s.resetAll(); if (Object.keys(p).length) s.set(p); window.__game.step(3); }, p);
/** The HUD's own pieces, where they are up. */
const hud = () => ev(() => ['.hud-radar', '.hud-cash', '.hud-speed', '.hud-arm', '.hud-turn'].map((q) => { const e = document.querySelector('#hud ' + q); if (!e) return null; const r = e.getBoundingClientRect(); return e.offsetParent !== null && r.width ? { n: 'hud ' + q.slice(5), x: r.x, y: r.y, w: r.width, h: r.height } : null; }).filter(Boolean));
const more = async (open) => { await ev((open) => { const g = window.__game.game; if (g.touchUI.trayOpen !== open) { const e = document.querySelector('.t-more'), r = e.getBoundingClientRect(), o = { bubbles: true, pointerId: 61, clientX: r.x + 5, clientY: r.y + 5 }; e.dispatchEvent(new PointerEvent('pointerdown', o)); e.dispatchEvent(new PointerEvent('pointerup', o)); } window.__game.step(2); }, open);
  // (The fade is over when the page says so, however slow the laptop is.)
  await t.page.waitForTimeout(60);
  await ev(async () => { await Promise.all(document.querySelector('.t-tray').getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))); });
  await t.page.waitForTimeout(60); };
// A prompt from the game, held up: the jobs and shops of the street would otherwise take the line back.
await ev(() => { const h = window.__game.game.hud, was = h.prompt.bind(h); window.__ask = null; h.prompt = (s) => was(window.__ask ?? s); });
const ask = (line) => ev((line) => { window.__ask = line; window.__game.game.hud.prompt(line); window.__game.step(3); }, line);
/** Nobody else's car near: one in the way of hers rolls it, and then EXIT is rightly gone. */
const clear = () => ev(() => { const g = window.__game.game, p = g.player; g.vehicles.list.filter((v) => v !== p.vehicle && Math.hypot(v.x - p.x, v.z - p.z) < 40).forEach((v) => g.vehicles.remove(v)); });
const settle = () => ev(() => { const v = window.__game.game.player.vehicle; if (v) { v.vx = v.vz = 0; } window.__game.step(45); });
const LONG = '[G] Take a pizza order from Burgers, Probably (Exit 127)';
for (const p of [{}, { size: 'large' }, { size: 'small' }, { left: true }, { left: true, size: 'large' }]) {
  await few(p);
  for (const [w, h] of [[870, 390], ...SIZES]) {
    await t.page.setViewportSize({ width: w, height: h });
    await t.page.waitForTimeout(150);
    for (const [armed, drive] of [[false, false], [true, false], [false, true], [true, true]]) {
      await setFoot(false, false);
      await clear();
      await setFoot(armed, drive);
      if (drive) await settle();
      // (On foot there is a car beside her: GET IN is up as well.)
      else { await clear(); await ev(() => { const g = window.__game.game, p = g.player; g.vehicles.spawn('sedan', p.x + 2.4, p.z, p.h); window.__game.step(8); }); }
      await ask(LONG);
      const tag = `Few ${w}x${h}${p.size ? ' ' + p.size : ''}${p.left ? ' left' : ''} ${drive ? 'car' : 'foot'} ${armed ? 'armed' : 'bare'}`;
      for (const open of [false, true]) {
        await more(open);
        const ks = await keys(), hs = await hud(), bad = [];
        for (let i = 0; i < ks.length; i++) {
          const a = ks[i];
          if (a.x < -0.5 || a.y < -0.5 || a.x + a.w > w + 0.5 || a.y + a.h > h + 0.5) bad.push(`${a.n} outside`);
          if (Math.min(a.w, a.h) < (p.size === 'small' && a.n === 'pause' ? 38 : 41.5)) bad.push(`${a.n} only ${a.w.toFixed(0)}x${a.h.toFixed(0)}`);
          for (let j = i + 1; j < ks.length; j++) if (overlaps(a, ks[j])) bad.push(`${a.n}x${ks[j].n}`);
          for (const q of hs) if (overlaps(a, q)) bad.push(`${a.n} on ${q.n}`);
        }
        // The middle of a phone held sideways is the car's: a third of the width, from the top edge to the bumper.
        if (!open && w > h && w >= 740) { const mid = { x: w * 0.42, y: 0, w: w * 0.16, h: h * 0.82 }; for (const a of ks) if (overlaps(a, mid)) bad.push(`${a.n} in the middle`); }
        const want = open ? ['more', 'cam', 'replay', 'photo', 'emote', 'chat', ...(drive ? ['horn', 'radio', 'gas', 'brake', 'hand', 'exit'] : armed && w > h ? ['jump'] : ['jump', 'getin'])] : drive ? ['gas', 'brake', 'hand', 'exit', 'use', 'pause', 'more', ...(armed ? ['fire', 'swap'] : [])] : ['jump', 'getin', 'use', 'pause', 'more', ...(armed ? ['fire', 'aim', 'swap'] : [])];
        for (const n of want) if (!ks.some((k) => k.n === n)) bad.push(`no ${n}`);
        if (!open && ks.length !== want.length) bad.push(`${ks.length} keys, not ${want.length}: ${ks.map((k) => k.n).join(' ')}`);
        check(bad.length === 0, `${tag}${open ? ', MORE open' : ''}: ${ks.length} keys, no overlap, all inside`, bad.join(' | '));
      }
      await more(false);
      if (w > h && armed && !drive && !p.left && p.size !== 'small') {
        const ks = await keys(), fire = ks.find((k) => k.n === 'fire'), m = ks.find((k) => k.n === 'more');
        await ask(null);
        await ev(() => { const g = window.__game.game; g.chat.close(); window.__game.teleport(window.__home[0], window.__home[1]); g.player.health = 100; window.__game.step(8); });
        await ready();
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fire.x + fire.w / 2, y: fire.y + fire.h / 2 }] });
        await t.page.waitForTimeout(100);
        const held = await ev(() => { const g = window.__game.game; const o = { t0: g.player.weapons.molotov.stats.thrown }; window.__game.step(3); o.chat = g.chat.open; o.tray = g.touchUI.trayOpen; o.threw = g.player.weapons.molotov.stats.thrown - o.t0; return o; });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await ev(() => window.__game.step(40));
        check(held.threw === 1 && !held.chat && !held.tray, `${tag}: touch at FIRE's centre throws a Molotov, nothing else opens`, JSON.stringify(held));
        await tap(m.x + m.w / 2, m.y + m.h / 2);
        let chat;
        for (let i = 0; i < 40 && !chat; i++) { await t.page.waitForTimeout(100); chat = (await keys()).find((k) => k.n === 'chat'); }
        if (chat) await tap(chat.x + chat.w / 2, chat.y + chat.h / 2);
        const got = await ev(() => ({ chat: window.__game.game.chat.open, tray: window.__game.game.touchUI.trayOpen }));
        check(got.chat && !got.tray, `${tag}: a tap on MORE, then on Chat, opens chat and closes MORE`, JSON.stringify(got));
        await ev(() => { window.__game.game.chat.close(); window.__game.step(5); });
      }
    }
  }
}

// ── Few, everything up at once ──
const SAID = ['VANCE', 'Dock Seven, in a pickup. The Gulls want them in the Sound and the Authority wants them in triplicate. I want them at the bridge. Today I mean it.'];
await ev(() => { const h = window.__game.game.hud, was = h.turn.bind(h); window.__turn = null; h.turn = () => was(window.__turn); });
// (A wide open street, so the view stands as far back as it does on the road.)
const crowd = (o) => ev((o) => {
  const g = window.__game.game, h = g.hud, p = g.player, step = window.__game.step;
  h.toasts.forEach((q) => q.el.remove()); h.toasts.length = 0; h.pending.length = 0; h.toastSeen.clear(); h.subtitle(null);
  // (What she drove in the last scene goes with it: coming back to the same spot inside it would throw her.)
  const was = p.vehicle; if (was) { p.exit(); step(5); g.vehicles.remove(was); }
  p.weapons.clear(); if (o.armed) p.weapons.give('pistol', 30);
  window.__game.teleport(-618, -1331, Math.PI); p.health = 100; p.armor = 0; p.heat = 0; step(10);
  let hers = null;
  const clear = () => g.vehicles.list.filter((v) => v !== p.vehicle && v !== hers && Math.hypot(v.x - p.x, v.z - p.z) < 60).forEach((v) => g.vehicles.remove(v));
  clear();
  if (o.drive) window.__game.drive(o.drive); else hers = g.vehicles.spawn('sedan', p.x + 2.4, p.z, p.h);
  if (p.vehicle) { p.vehicle.vx = p.vehicle.vz = 0; p.vehicle.fuel = 0.5; }
  window.__game.setWeather(o.all ? 'snow' : 'clear');
  window.__ask = o.ask; h.prompt(o.ask);
  h.objective(o.all ? 'Deliver the parcel to Fathometer Repair & Sons before noon' : null);
  h.timer(o.all ? 'Past due in' : null, '1:05', true);
  window.__turn = o.all ? { dir: 'left', street: 'Second Thought Ave', dist: 30, total: 1450, text: 'Turn left on Second Thought Ave, 100 ft' } : null;
  // (The view takes a second or two to settle over a new car. No traffic meanwhile: knocked down she is not where she stands.)
  for (let i = 0; i < 5 || (!o.drive && !p.canFight && i < 20); i++) { clear(); step(30); }
  if (o.all) { p.heat = 2; if (o.drive) p.health = 34; step(2); if (!o.turn) h.tag('The Exits', 'Cherry Tree St', 5); h.toast('Your truck has been reported as borrowed. Please return it when you are finished with it.', 9); }
  if (o.say) h.subtitle(o.say[0], o.say[1], 9);
  // (The card about turning the phone has its own scene.)
  if (o.turn) g.touchUI.askToTurn(); else g.touchUI.turnT = 0;
  // (So has the station a new car is tuned to: anywhere else it is gone already.)
  if (o.radio) h.radio('CLAUDE FM 98.1', 'Harbor news and slow songs', 600); else if (h.radioUntil) h.radioUntil = 1;
  step(6);
}, o);
/** Everything on the screen that has a place of its own, and what she drives (or she herself) as drawn. */
const pieces = () => ev(() => {
  const o = [], add = (n, e) => { if (!e) return; const s = getComputedStyle(e), r = e.getBoundingClientRect(); if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.05 || r.width < 2 || r.height < 2 || (e.offsetParent === null && s.position !== 'fixed')) return; o.push({ n, x: r.x, y: r.y, w: r.width, h: r.height }); };
  const h = (q) => document.querySelector('#hud ' + q);
  for (const q of ['radar', 'turn', 'cash', 'heat', 'arm', 'speed', 'objective', 'timer', 'sub', 'cc', 'place-in', 'radio']) add(q, h('.hud-' + q));
  document.querySelectorAll('#hud .hud-vital').forEach((e, i) => add('vital' + i, e));
  document.querySelectorAll('#hud .hud-toast').forEach((e, i) => add('notice' + i, e));
  add('card', document.querySelector('.t-rotate')); add('plain', document.querySelector('.t-plain'));
  document.querySelectorAll('#touch .t-key').forEach((e) => add('key ' + e.className.split(' ').find((c) => /^t-/.test(c) && c !== 't-key').slice(2), e));
  const g = window.__game.game, c = g.camera, p = g.player, v = p.vehicle; c.updateMatrixWorld();
  const m = c.matrixWorldInverse.elements, q = c.projectionMatrix.elements, b = v ?? p.person, sn = Math.sin(b.h), cs = Math.cos(b.h);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const pt = (l, s, y) => { const x = b.x + sn * l + cs * s, z = b.z + cs * l - sn * s, d = -(m[2] * x + m[6] * y + m[10] * z + m[14]), X = q[0] * (m[0] * x + m[4] * y + m[8] * z + m[12]) / d, Y = q[5] * (m[1] * x + m[5] * y + m[9] * z + m[13]) / d; x0 = Math.min(x0, (X + 1) / 2 * innerWidth); x1 = Math.max(x1, (X + 1) / 2 * innerWidth); y0 = Math.min(y0, (1 - Y) / 2 * innerHeight); y1 = Math.max(y1, (1 - Y) / 2 * innerHeight); };
  const L = v ? v.hl : 0.12, W = v ? v.hw : 0.28, H = v ? v.spec.height : 1.75;
  // (Down to the bumper at the ends, and to the road where the wheels are.)
  for (const s of [-W, W]) for (const a of [-1, 1]) { pt(L * a, s, b.y + (v ? 0.35 : 0.02)); pt(L * a * 0.65, s, b.y); pt(L * a * 0.8, s, b.y + H); }
  const cut = [...document.querySelectorAll('#touch .t-use span, #touch .t-plain, #hud .hud-sub.on b, #hud .hud-toast')].some((e) => e.offsetHeight && e.scrollHeight > e.clientHeight + 1);
  return { o, cut, it: { n: v ? 'the ' + v.spec.kind : 'her', x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
});
const SCENES = [
  ['an errand', { drive: 'pickup', all: true, ask: LONG }],
  ['an errand, a station just tuned to', { drive: 'pickup', all: true, ask: LONG, radio: true }],
  ['a station just tuned to', { drive: 'pickup', all: false, ask: LONG, radio: true }],
  ['an errand, spoken to', { drive: 'pickup', all: true, ask: LONG, say: SAID }],
  ['spoken to, no prompt', { drive: 'pickup', all: true, ask: null, say: SAID }],
  ['an errand, armed', { drive: 'pickup', armed: true, all: true, ask: LONG }],
  ['on foot, armed, spoken to', { armed: true, all: true, ask: LONG, say: SAID }],
  ['a bus', { drive: 'bus', all: false, ask: LONG }],
];
// (Held upright, and left-handed on foot with a weapon, the turn line waits while somebody speaks at the top: there is no room for both.)
for (const p of [{}, { size: 'large' }, { left: true }]) {
  await few(p);
  for (const [w, h] of [[870, 390], ...SIZES]) {
    await t.page.setViewportSize({ width: w, height: h });
    await t.page.waitForTimeout(150);
    for (const [name, o] of [...SCENES, ...(h > w ? [['the card about turning', { drive: 'pickup', all: true, ask: LONG, turn: true }]] : [])]) {
      await crowd(o);
      // (A notice slides in: it is where it belongs when the page says so, however slow the laptop is.)
      await t.page.waitForTimeout(150);
      await ev(async () => { const a = document.getElementById('hud').getAnimations({ subtree: true }).filter((q) => q.effect.getComputedTiming().endTime < 5000); await Promise.all(a.map((q) => q.finished.catch(() => {}))); });
      await t.page.waitForTimeout(150);
      await ev(() => window.__game.step(2));
      const { o: ps, cut, it } = await pieces(), bad = [];
      for (let i = 0; i < ps.length; i++) {
        const a = ps[i];
        if (a.x < -0.5 || a.y < -0.5 || a.x + a.w > w + 0.5 || a.y + a.h > h + 0.5) bad.push(`${a.n} outside`);
        for (let j = i + 1; j < ps.length; j++) if (overlaps(a, ps[j])) bad.push(`${a.n} on ${ps[j].n}`);
        if ((a.n.startsWith('key ') || a.n === 'sub') && overlaps(a, it)) bad.push(`${a.n} on ${it.n} by ${Math.min(a.y + a.h - it.y, it.y + it.h - a.y).toFixed(0)}`);
      }
      if (cut) bad.push('words cut off');
      const want = [...(o.all ? ['objective', 'timer', 'cash', 'heat', ...(o.turn ? ['card'] : o.say && o.ask && (h > w || (p.left && !o.drive)) ? [] : ['turn'])] : []), ...(o.ask ? ['key use'] : []), ...(o.say ? ['sub'] : []), ...(o.radio ? ['radio'] : [])];
      for (const n of want) if (!ps.some((q) => q.n === n)) bad.push(`no ${n}`);
      check(bad.length === 0, `Few ${w}x${h}${p.size ? ' ' + p.size : ''}${p.left ? ' left' : ''}, ${name}: ${ps.length} pieces, none on another`, bad.join(' | '));
      if (o.turn) { await ev(() => window.__game.step(9 * 60)); check(!(await pieces()).o.some((q) => q.n === 'card'), `Few ${w}x${h}: the card about turning goes by itself`); }
    }
  }
}
check(t.errors.length === 0, 'no page errors', t.errors.join(' | ').slice(0, 200));
console.log(failed ? `FAILED ${failed}` : 'ALL PASS');
await t.close();
process.exit(failed ? 1 : 0);
