// Pictures of the phone screen, the same places and times every run, to judge the touch layout by eye.
//
//   node tools/touch/look.mjs OUTDIR [--only stand-night,foot] [--all]
//
// The place is the owner's (Dec 22 2026): a pickup standing on Cherry Tree St beside Burgers, Probably (Exit 127), winter,
// 10:22 PM, a pizza order on offer; then the same at noon, in fog, at sunset, moving, armed, on foot, in a boat, left-handed,
// Large and upright. --all takes them with Settings > Buttons on the screen: All (the layout before Few). Pictures that
// open MORE are skipped where there is no MORE key. A line per picture says how many keys are on the glass.
import fs from 'node:fs';
import path from 'node:path';
import { boot } from '../pw.mjs';

const args = process.argv.slice(2);
const out = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'shots/touch');
const only = (args.find((a) => a.startsWith('--only='))?.slice(7) ?? '').split(',').filter(Boolean);
const all = args.includes('--all');
fs.mkdirSync(out, { recursive: true });

const HERE = [-618, -1331, Math.PI];
// [name, width, height, hour, weather, what]
const W = [870, 390], I = [844, 390];
const SCENES = [
  ['stand-night-870', W, 22.37, 'clear', { car: 'pickup' }],
  ['stand-noon-870', W, 12, 'clear', { car: 'pickup' }],
  ['stand-night-844', I, 22.37, 'clear', { car: 'pickup' }],
  ['stand-noon-844', I, 12, 'clear', { car: 'pickup' }],
  ['foot-night-844', I, 22.37, 'clear', {}],
  ['foot-noon-844', I, 12, 'clear', {}],
  ['foot-car-noon-844', I, 12, 'clear', { beside: 'pickup' }],
  ['quiet-noon-844', I, 12, 'clear', { car: 'pickup', at: [-590, -1335, Math.PI] }],
  ['quiet-fog-844', I, 9, 'fog', { car: 'pickup', at: [-590, -1335, Math.PI] }],
  ['quiet-sunset-844', I, 16.3, 'clear', { car: 'pickup', at: [-590, -1335, Math.PI] }],
  ['moving-night-844', I, 22.37, 'clear', { car: 'pickup', mph: 40 }],
  ['moving-noon-844', I, 12, 'clear', { car: 'pickup', mph: 40 }],
  ['more-night-844', I, 22.37, 'clear', { car: 'pickup', more: true }],
  ['more-noon-844', I, 12, 'clear', { car: 'pickup', more: true }],
  ['more-moving-844', I, 12, 'clear', { car: 'pickup', mph: 40, more: true }],
  ['more-foot-844', I, 12, 'clear', { more: true }],
  ['armed-wheel-844', I, 12, 'clear', { car: 'pickup', armed: true }],
  ['armed-wheel-moving-844', I, 22.37, 'clear', { car: 'pickup', armed: true, mph: 40 }],
  ['armed-foot-844', I, 12, 'clear', { armed: true }],
  ['armed-foot-more-844', I, 12, 'clear', { armed: true, more: true }],
  ['boat-844', I, 12, 'clear', { boat: true }],
  ['pump-844', I, 12, 'clear', { car: 'pickup', pump: true }],
  ['hurt-844', I, 12, 'clear', { car: 'pickup', hp: 34, armor: 40 }],
  ['snow-844', I, 14, 'snow', { car: 'pickup' }],
  ['route-844', I, 12, 'clear', { car: 'pickup', route: true, notice: true }],
  ['route-armed-844', I, 12, 'clear', { car: 'pickup', route: true, armed: true, heat: 2, mph: 40 }],
  ['dry-844', I, 12, 'clear', { car: 'pickup', fuel: 0.06, mph: 40 }],
  ['left-route-foot-844', I, 12, 'clear', { armed: true, route: true, hp: 34, prefs: { left: true } }],
  ['left-844', I, 12, 'clear', { car: 'pickup', prefs: { left: true } }],
  ['left-more-844', I, 12, 'clear', { car: 'pickup', prefs: { left: true }, more: true }],
  ['left-armed-foot-844', I, 12, 'clear', { armed: true, prefs: { left: true } }],
  ['large-844', I, 12, 'clear', { car: 'pickup', prefs: { size: 'large' } }],
  ['large-more-844', I, 12, 'clear', { car: 'pickup', prefs: { size: 'large' }, more: true }],
  ['large-armed-844', I, 12, 'clear', { car: 'pickup', armed: true, prefs: { size: 'large' } }],
  ['small-844', I, 12, 'clear', { car: 'pickup', prefs: { size: 'small' } }],
  ['upright-390', [390, 844], 12, 'clear', { car: 'pickup' }],
  ['upright-more-390', [390, 844], 12, 'clear', { car: 'pickup', more: true }],
  ['small-phone-667', [667, 375], 12, 'clear', { car: 'pickup' }],
  ['small-phone-more-667', [667, 375], 12, 'clear', { car: 'pickup', more: true }],
  ['tablet-1024', [1024, 768], 12, 'clear', { car: 'pickup' }],
  ['tablet-more-1024', [1024, 768], 12, 'clear', { car: 'pickup', more: true }],
];

const t = await boot({ mobile: true, width: 870, height: 390, query: 'net=0&stage=4&season=winter', timeout: 240000 });
const ev = (fn, a) => t.page.evaluate(`(${fn.toString()})(window.__game, ${JSON.stringify(a ?? null)})`);
const wait = (ms) => t.page.waitForTimeout(ms);
// (Lou's tour card is turned down, as anybody who has played a while has: her tab is not part of these pictures.)
await ev((g) => { g.game.input.touch = true; g.game.player.money = 947; g.teleport(-618, -1331, Math.PI); const u = g.game.todo.tutorial; u.decline(); u.offer = () => {}; g.step(10); });
await wait(25000);

/** Change the touch choices the way a saved entry would, through the page's own store. */
const prefs = async (p) => ev((g, p) => {
  const ui = g.game.touchUI, s = ui.prefs ?? null;
  if (!s) return;
  s.resetAll();
  if (p && Object.keys(p).length) s.set(p);
}, p);

for (const [name, [w, h], hour, weather, o] of SCENES) {
  if (only.length && !only.some((x) => name.startsWith(x))) continue;
  await t.page.setViewportSize({ width: w, height: h });
  await prefs({ ...(all ? { few: false } : {}), ...(o.prefs ?? {}) });
  await ev((g, [hour, weather, o, here]) => {
    const G = g.game, p = G.player;
    if (p.seated) p.exit();
    g.step(3);
    G.vehicles.list.filter((v) => v.__look).forEach((v) => G.vehicles.remove?.(v));
    const at = o.at ?? (o.pump ? (() => { const s = G.todo.fuel.spots.filter((q) => q.kind === 'gas').sort((a, b) => Math.hypot(a.x - here[0], a.z - here[1]) - Math.hypot(b.x - here[0], b.z - here[1]))[0]; return [s.x, s.z, here[2]]; })() : here);
    g.teleport(at[0], at[1], at[2]);
    g.setTime(hour); g.setWeather(weather);
    p.weapons.clear(); if (o.armed) { p.weapons.give('pistol', 30); }
    p.health = 100; p.armor = 0; p.heat = 0; p.money = 947;
    if (o.beside) G.vehicles.spawn(o.beside, at[0] + 2.6, at[1], at[2]).__look = true;
    if (o.car) { g.drive(o.car); const v = p.vehicle; if (v) { v.__look = true; v.fuel = o.fuel ?? (o.pump ? 0.4 : 0.5); } }
    if (o.boat) { g.teleport(13, 560, 0); g.step(20); p.enter(p.boats.list.find((b) => b.spec.kind === 'speedboat'), true); }
    g.step(20);
  }, [hour, weather, o, HERE]);
  await wait(3500);
  // Notices and place names have their say and go; then the picture.
  await ev((g) => { for (let i = 0; i < 9; i++) g.step(60); });
  if (o.mph) await ev((g, mph) => {
    const G = g.game, v = G.player.vehicle, s = mph / 2.23694, h = v.h;
    // (A clear road for the length of the picture.)
    G.vehicles.list.filter((c) => c !== v && c.driver !== 'player' && Math.hypot(c.x - v.x, c.z - v.z) < 90).forEach((c) => G.vehicles.remove(c));
    for (let i = 0; i < 75; i++) { v.vx = Math.sin(h) * s; v.vz = Math.cos(h) * s; G.input.setTouchPedals(0.4, 0); g.step(1); }
  }, o.mph);
  await ev((g, o) => {
    const G = g.game;
    G.todo.waypoint = o.route ? { x: 131, z: -1808 } : null;
    g.step(20);
    if (o.heat) { G.player.heat = o.heat; g.step(2); }
    if (o.notice) { G.hud.toast('The Two Cent Bridge is open to cars again.', 5); G.hud.money?.(480); g.step(6); }
  }, o);
  if (o.hp) await ev((g, o) => { g.game.player.health = o.hp; g.game.player.armor = o.armor ?? 0; g.step(3); }, o);
  await wait(500);
  await ev((g, [hour]) => { g.setTime(hour); g.step(1); }, [hour]);
  if (o.more) {
    const ok = await t.page.evaluate(() => { const e = document.querySelector('.t-more'); if (!e || !e.offsetWidth) return false; const r = e.getBoundingClientRect(), a = { bubbles: true, pointerId: 77, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, isPrimary: true }; e.dispatchEvent(new PointerEvent('pointerdown', a)); e.dispatchEvent(new PointerEvent('pointerup', a)); return true; });
    if (!ok) { console.log(`${name}: no MORE key`); continue; }
    await ev((g) => g.step(4));
    await wait(400);
  }
  await t.shot(path.join(out, name + '.png'));
  const n = await t.page.evaluate(() => [...document.querySelectorAll('#touch .t-key')].filter((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && s.display !== 'none' && s.visibility !== 'hidden'; }).map((e) => (e.className.split(' ').find((c) => /^t-/.test(c) && c !== 't-key') ?? '').slice(2)));
  console.log(`${name}: ${n.length} keys (${n.join(' ')})`);
  await ev((g) => { g.game.input.setTouchPedals(0, 0); });
}
if (t.errors.length) console.log('page errors:\n' + t.errors.join('\n'));
await t.close();
process.exit(t.errors.length ? 1 : 0);
