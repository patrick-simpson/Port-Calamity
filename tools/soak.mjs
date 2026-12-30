// A long play test: does the page stay open, and does it stop growing, over ten minutes and more of real play?
//
//   PW_GPU=low node tools/soak.mjs --roots <folder with dist/>[,<another>] [--q medium] [--mins 10] [--out file.json] [--mobile]
//
// Each root is played in a browser of its own, all at once, in real time: a fresh car every 25 seconds in a new part of
// town, driven flat out and steered into things, the weather and the hour turning over. Every 15 seconds it notes the
// frames drawn, the memory of the page and the pictures and shapes held by the graphics card. A page that dies is
// opened again and counted. Exits 1 when a page died or an error was logged.
import fs from 'node:fs';
import path from 'node:path';
import { boot } from './pw.mjs';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i++) { const k = args[i].replace(/^--/, ''); opt[k] = args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[++i] : true; }
const roots = String(opt.roots ?? '.').split(','), q = String(opt.q ?? 'medium'), ms = Number(opt.mins ?? 10) * 60000, end = Date.now() + ms;
const SPOTS = [[-210, 294, 1.57], [-26, 200, 3.14], [-26, -300, 3.14], [582, -1686, 1.57], [-30, 285, 1.57], [-25, -500, 0], [200, 294, 1.57]];
const KINDS = ['sedan', 'cmax', 'f150', 'bus', 'coupe', 'taxi', 'van', 'cruiser', 'muscle', 'engine', 'outback', 'rav4', 'bolt', 'pickup', 'tow', 'sports', 'hatch'];
const WX = ['clear', 'rain', 'snow', 'clear'];

const play = async (root) => {
  const r = { root, deaths: [], errors: [], notes: [], legs: 0, crashes: 0 };
  let t = null, dead = false;
  const open = async () => {
    dead = false;
    t = await boot({ dist: true, root, query: `net=0&stage=4&save=0&promo=0&q=${q}`, mobile: !!opt.mobile, start: false, timeout: 180000 });
    t.page.on('crash', () => { dead = true; r.deaths.push({ at: Math.round((ms - (end - Date.now())) / 1000), leg: r.legs }); });
    await t.page.evaluate(() => { window.__game.start(); window.__hits = 0; window.__game.game.on('impact', () => { window.__hits++; }); });
  };
  await open();
  let shut = 0;
  while (Date.now() < end) {
    try {
      const n = r.legs++;
      await t.page.evaluate(([s, kind, w, hour]) => {
        const H = window.__game, G = H.game;
        if (G.player.vehicle) G.player.exit();
        H.setTime(hour); H.setWeather(w); H.teleport(s[0], s[1], s[2]); G.player.health = 100; H.setHeat(0);
        H.drive(kind);
        clearInterval(window.__soak); const t0 = performance.now(), v = G.player.vehicle;
        // Flat out, weaving, then hard over into whatever stands beside the road, back off, and again.
        window.__soak = setInterval(() => { if (!v || G.player.vehicle !== v) return; const s = ((performance.now() - t0) / 1000) % 9; const c = s < 7.4 ? 1 : -1; window.__want = { accel: c, steer: s < 3.5 ? Math.sin(s * 2) * 0.12 : s < 5 ? 0.8 : s < 7.4 ? -0.3 : 0.6 }; }, 50);
        if (!window.__held) { window.__held = true; const u = G.vehicles.update; G.vehicles.update = function (...a) { const c = G.player.vehicle, k = window.__want; if (c && k) { c.ctl.accel = k.accel; c.ctl.steer = k.steer; c.ctl.handbrake = false; } return u.apply(this, a); }; }
      }, [SPOTS[n % SPOTS.length], KINDS[n % KINDS.length], WX[(n >> 2) % 4], [13, 18.5, 22, 7][(n >> 1) % 4]]);
      for (let i = 0; i < 5 && !dead && Date.now() < end; i++) await new Promise((k) => setTimeout(k, 5000));
      if (dead) throw new Error('the page died');
      const i = await t.page.evaluate(() => { const i = window.__game.info(), e = window.__game.error; return { state: i.state, frame: i.frame, fps: i.fps, q: i.quality, gov: i.gov, geo: i.geometries, tex: i.textures, cars: i.vehicles, people: i.people, heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), hits: window.__hits, lost: window.__game.game.renderer.getContext().isContextLost(), err: e || '' }; });
      r.notes.push({ s: Math.round((ms - (end - Date.now())) / 1000), ...i });
      if (i.lost) r.deaths.push({ at: r.notes.at(-1).s, leg: n, lost: true });
      console.log(path.basename(root), JSON.stringify(r.notes.at(-1)));
    } catch (e) {
      console.log(path.basename(root), 'STOPPED:', String(e).slice(0, 300)); if (!dead) r.deaths.push({ at: Math.round((ms - (end - Date.now())) / 1000), leg: r.legs, why: String(e).slice(0, 300) });
      r.errors.push(...t.errors); await t.close().catch(() => {}); if (++shut > 6 || Date.now() > end - 40000) { t = null; break; }
      await open();
    }
  }
  if (t) { r.errors.push(...t.errors); await t.close().catch(() => {}); }
  return r;
};

const all = await Promise.all(roots.map(play));
if (opt.out) fs.writeFileSync(String(opt.out), JSON.stringify(all, null, 1));
let bad = false;
for (const r of all) {
  const a = r.notes[1] ?? r.notes[0], z = r.notes.at(-1); bad ||= r.deaths.length > 0 || r.errors.length > 0 || !z;
  console.log(`${r.deaths.length || r.errors.length || !z ? 'FAIL' : 'ok  '}  ${path.basename(r.root)}: ${r.legs} drives, ${r.deaths.length} deaths, ${r.errors.length} errors; memory ${a?.heap} -> ${z?.heap} MB, shapes ${a?.geo} -> ${z?.geo}, pictures ${a?.tex} -> ${z?.tex}, last ${z?.fps} frames a second`);
  for (const e of [...new Set(r.errors)].slice(0, 5)) console.log('   ' + e.slice(0, 400));
  for (const d of r.deaths) console.log('   ' + JSON.stringify(d));
}
process.exit(bad ? 1 : 0);
