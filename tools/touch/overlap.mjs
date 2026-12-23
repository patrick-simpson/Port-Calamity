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
// Prints PASS/FAIL per check; exits 1 on a FAIL.
import { boot } from '../pw.mjs';

const shotArg = process.argv.find((a) => a.startsWith('--shot='))?.slice(7);
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const t = await boot({ query: 'net=0&stage=4', mobile: true });
const ev = (fn, a) => t.page.evaluate(fn, a);
await t.game((g) => { g.setTime(14); g.setWeather('clear'); g.step(30); });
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
check(t.errors.length === 0, 'no page errors', t.errors.join(' | ').slice(0, 200));
console.log(failed ? `FAILED ${failed}` : 'ALL PASS');
await t.close();
process.exit(failed ? 1 : 0);
