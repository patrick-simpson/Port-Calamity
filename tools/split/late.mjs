// The panels that are fetched after the start (src/ui/latePanels.ts): asked for before they are here, when they cannot come,
// and when they can again. On a built copy: node tools/split/late.mjs [--root folder-with-a-dist] [--mobile]
import { boot } from '../pw.mjs';
const args = process.argv.slice(2), root = args.includes('--root') ? args[args.indexOf('--root') + 1] : undefined, mobile = args.includes('--mobile');
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What each panel shows after being asked for the way a player asks. */
const ask = {
  wardrobe: (g) => { const G = g.game, m = G.todo.menu; G.setPaused(true); m.setTab(5); },
  unlocks: (g) => { const G = g.game, m = G.todo.menu; G.setPaused(true); m.setTab(6); },
  bets: (g) => { const B = g.game.todo.betting; if (!B.openList().length) B.openLocalDerby(7, 8); else B.press(); },
  shop: (g) => { const st = g.game.todo.stores, s = st.list()[0]; g.teleport(s.x, s.z, 0); st.open(s.id); },
  diner: (g) => { const n = g.game.todo.nightlife; if (!n.inside) n.enter(n.v.diner); n.sitDown(n.v.diner.room.spec.seats.find((q) => !q.taken)); },
  library: (g) => { const c = g.game.todo.civic; c.view = { title: 'T', sub: '', body: 'x', foot: '', msg: '', close: 'Done', rows: [] }; c.panel = 'book'; c.rev++; },
  photo: (g) => { g.game.photo.enter(); },
};
const shown = {
  wardrobe: () => { const e = document.querySelector('.wd-sw'); return !!e && getComputedStyle(e).cursor === 'pointer' && getComputedStyle(e).borderTopWidth === '2px'; },
  unlocks: () => { const e = document.querySelector('.ul-grid'); return !!e && getComputedStyle(e).display === 'grid'; },
  bets: () => { const e = document.querySelector('.bt-back.on'); return !!e && getComputedStyle(e).position === 'fixed' && e.querySelectorAll('.bt-row').length === 8; },
  shop: () => { const e = document.querySelector('.sp-back.on'); return !!e && getComputedStyle(e).position === 'fixed'; },
  diner: () => !!document.querySelector('.nl-back:not(.cv-back).on .nl-row'),
  library: () => { const e = document.querySelector('.cv-back.on .cv-text'); return !!e; },
  photo: () => { const e = document.querySelector('#pc-photo .ph-form'); return document.body.classList.contains('pc-photo') && !!e && getComputedStyle(e).position === 'absolute'; },
};
const away = {
  wardrobe: (g) => g.game.setPaused(false), unlocks: (g) => g.game.setPaused(false), bets: (g) => g.game.todo.betPanel?.close(), shop: (g) => g.game.todo.storePanel?.close(),
  diner: (g) => { g.game.todo.nightlife.closePanel(); g.game.todo.nightlife.leave(); }, library: (g) => g.game.todo.civic.closePanel(), photo: (g) => g.game.photo.leave(),
};
const running = (t) => t.game(async (g) => { const a = g.game.time; await new Promise((r) => setTimeout(r, 400)); return g.game.time > a && g.game.state === 'play' && g.game.input.enabled !== false; });

const open = async () => {
  const t = await boot({ dist: true, root, mobile, start: false, wait: false, query: 'net=0&save=0&promo=0&q=low&stage=4&bridge=8' });
  const net = { mode: 'block', asked: 0 };
  await t.page.route(/latePanels-[^/]*\.js/, async (r) => { net.asked++; if (net.mode === 'block') return r.abort(); if (net.mode === 'slow') await sleep(1500); return r.continue(); });
  return { t, net };
};
const begin = async (t) => { await t.page.waitForFunction(() => window.__game?.boot?.playableAt > 0, null, { timeout: 240000 }); await t.game((g) => { g.start(); }); await sleep(500); };
const own = (t) => t.errors.filter((e) => !/latePanels/.test(e));

// 1. They cannot come: the game starts and runs, each way in says so or does nothing, and nothing is left hanging.
{
  const { t, net } = await open();
  await begin(t);
  check(net.asked > 0 && await running(t), 'without the late panels the game starts and runs', `asked for ${net.asked} times`);
  for (const k of Object.keys(ask)) {
    await t.page.evaluate(() => { const h = window.__game.game.hud; h.__toast ??= h.toast; window.__said = []; h.toast = function (s, ...a) { window.__said.push(s); return this.__toast(s, ...a); }; });
    await t.game(ask[k]); await sleep(700);
    const said = await t.page.evaluate(() => /did not load/.test(window.__said.join(' ') + (document.querySelector('.mn-pane.on')?.innerText ?? '')));
    const up = await t.page.evaluate(shown[k]);
    await t.game(k === 'diner' || k === 'library' ? () => {} : away[k]); await sleep(200);
    check(!up && said && await running(t), `${k}: does not open, says so, and the town goes on`, JSON.stringify({ up, said }));
  }
  check(own(t).length === 0, 'no other errors', own(t).slice(0, 3).join(' | '));
  // 2. The line is back: the same way in works, styles and all.
  net.mode = 'pass';
  for (const k of Object.keys(ask)) {
    await t.game(ask[k]); await sleep(1200);
    check(await t.page.evaluate(shown[k]), `${k}: opens once the line is back`);
    await t.game(away[k]); await sleep(250);
    check(await running(t), `${k}: and closes again`);
  }
  check(own(t).length === 0, 'no other errors', own(t).slice(0, 3).join(' | '));
  await t.close();
}
// 3. Asked for while they are still on their way: each opens when they come, by itself.
for (const k of Object.keys(ask)) {
  const { t, net } = await open();
  net.mode = 'slow';
  await begin(t);
  const early = await t.game((g) => !g.game.todo.betPanel);
  await t.game(ask[k]); await sleep(150);
  const before = await t.page.evaluate(shown[k]);
  await sleep(2600);
  check(early && !before && await t.page.evaluate(shown[k]), `${k}: asked for early, opens by itself when it comes`, JSON.stringify({ early, before }));
  await t.game(away[k]); await sleep(250);
  check(await running(t) && own(t).length === 0, `${k}: and closes again`, own(t).slice(0, 3).join(' | '));
  await t.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
