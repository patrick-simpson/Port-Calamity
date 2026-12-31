// The bridge and the town are everybody's for good (world/progress.ts FLOOR): 8 spans and all four stages of Tepid Falls,
// for every player on every visit. Single player (net=0), with no ?bridge or ?stage except where it says so.
//
//   node tools/bridge/solo.mjs
//
// 1. A new player, an old save at 3 spans, saves at stage 2 and 3, a save at project stage 1, a cloud save put into place, a
//    broken save: each has the whole bridge and town, keeps what it held toward the next goal, and is told nothing about it.
// 2. New Game: the project goes back to its start, the bridge and the town stay.
// 3. An older page's town facts (less than everybody has) take nothing away, and what the project had is kept.
// 4. No street closed, no barrier, no BRIDGE OUT board; both fund boxes collect for the Promenade; the stunt jump that went
//    with the end of the bridge is not asked for, and still counts for somebody who has it.
// 5. ?bridge and ?stage still show an unfinished one to the test tools, and save nothing.
// The town's side of it (a real service that remembers three spans, a dropped connection) is tools/net/floor.mjs.

import { boot } from '../pw.mjs';

const KEY = 'portcalamity.progress.v1';
let failed = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? '  [' + detail + ']' : ''}`); if (!ok) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const t = await boot({ query: 'net=0&q=low', width: 900, height: 500 });
const load = async (query, before) => {
  // From a plain file, not the game: a page of the game writes its own save as it closes, over the one put here.
  await t.page.goto(`${new URL(t.url).origin}/notes.json`);
  await t.page.evaluate(([k, v]) => { if (v === null) localStorage.removeItem(k); else if (v !== undefined) localStorage.setItem(k, v); }, [KEY, before]);
  await t.page.goto(`${new URL(t.url).origin}/index.html?${query}&season=summer&xmas=0`, { waitUntil: 'load' });
  await t.page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 90000 });
  await t.page.evaluate(() => {
    const h = window.__game.game.hud; window.__said = [];
    for (const k of ['toast', 'tag', 'stamp']) { const f = h[k].bind(h); h[k] = (...a) => { window.__said.push(a.slice(0, 2).join(' / ')); return f(...a); }; }
    window.__game.start(); window.__game.freeze(true); window.__game.step(60);
  });
};
const look = () => t.page.evaluate(() => {
  const G = window.__game, p = G.progress, g = G.game, w = g.systems.find((s) => s?.constructor?.name === 'ProgressWorks').info(), names = [];
  g.scene.traverse((o) => { if (o.name === 'bridge-signs' || o.name === 'bridge-ramp') names.push(o.name); });
  const closed = [...g.plan.edges, ...g.plan.streets.edges].filter((e) => e.closed).length;
  return { at: [p.spans, p.stage, Math.floor(p.bank)], total: p.total, goal: p.goal()?.label ?? null, toward: p.toward, closed, barriers: w.barriers.length, broken: names, said: window.__said.filter((s) => /span|bridge|open|promenade|gates/i.test(s)) };
});
const whole = (r, at) => same(r.at, at) && r.closed === 0 && r.barriers === 0 && r.broken.length === 0 && r.said.length === 0;

const SAVES = [
  ['a new player', null, [8, 4, 0]],
  ['an old save at 3 spans, 240 held', { spans: 3, stage: 0, bank: 240, total: 1290 }, [8, 4, 240]],
  ['an old save at 8 spans and stage 2, 700 held', { spans: 8, stage: 2, bank: 700, total: 8300 }, [8, 4, 700]],
  ['an old save with more held toward stage 4 than the first project stage costs', { spans: 8, stage: 3, bank: 1900, total: 9900 }, [8, 5, 400]],
  ['a save at project stage 1, 300 held', { spans: 8, stage: 5, bank: 300, total: 14000 }, [8, 5, 300]],
  ['a save with the project finished', { spans: 8, stage: 7, bank: 0, total: 20000 }, [8, 7, 0]],
];
for (const [what, s, at] of SAVES) {
  await load('net=0&q=low', s && JSON.stringify(s));
  const r = await look();
  check(whole(r, at) && r.total === (s?.total ?? 0), `${what}: the whole bridge, the whole town, nothing lost, nothing announced`, JSON.stringify(r));
  const kept = await t.page.evaluate((k) => { window.__game.progress.save(); return JSON.parse(localStorage.getItem(k)); }, KEY);
  check(same([kept.spans, kept.stage, kept.bank], at), '  and that is what is saved', JSON.stringify(kept));
}
await load('net=0&q=low', '{"spans":"x","stage":null,"bank":"no"}');
{ const r = await look(); check(whole(r, [8, 4, 0]), 'a broken save', JSON.stringify(r)); }

// New Game, from project stage 1.
await load('net=0&q=low', JSON.stringify({ spans: 8, stage: 5, bank: 300, total: 14000 }));
await t.page.evaluate(() => { window.__said.length = 0; window.__game.game.todo.newGame(); window.__game.step(30); });
{
  const r = await look(), kept = JSON.parse(await t.page.evaluate((k) => localStorage.getItem(k), KEY));
  check(whole(r, [8, 4, 0]) && r.total === 0 && same(kept, { spans: 8, stage: 4, bank: 0, total: 0 }), 'New Game: the project starts over, the bridge and the town stay', JSON.stringify({ r, kept }));
  await t.page.evaluate(() => { window.__game.bridge(0); window.__game.stage(0); });
  check(same((await look()).at, [8, 4, 0]), 'nothing on an ordinary visit can take a span or a street away');
}

// An older page's town.
{
  const r = await t.page.evaluate(() => {
    const p = window.__game.progress, at = () => [p.spans, p.stage, Math.floor(p.bank)], out = [];
    p.add(100);
    for (const [spans, stage, bank] of [[3, 0, 200], [0, 0, 0], [8, 2, 50], [8, 5, 10], [8, 1, 900]]) { p.showTown({ spans, stage, bank }, true); out.push(at()); }
    window.__game.step(10);
    return { out, own: [p.own().spans, p.own().stage, Math.floor(p.own().bank)] };
  });
  check(same(r.out, [[8, 4, 200], [8, 4, 200], [8, 4, 200], [8, 5, 10], [8, 5, 10]]) && same(r.own, [8, 4, 100]), 'older town facts never take anything away, and the player\'s own is kept apart', JSON.stringify(r));
}

// The boxes, the jumps, the words.
await load('net=0&q=low', null);
{
  const r = await t.page.evaluate(async () => {
    const G = window.__game, g = G.game, M = await import('/src/world/mainland.ts'), out = { prompts: [] };
    g.player.money = 100; if (g.player.vehicle) g.player.exit();
    for (const b of [M.SITES.fundBox, M.SITES.townBox]) { G.teleport(b.x + 1.2, b.z, 0); G.step(5); out.prompts.push(g.hud.promptText); }
    const jobs = g.todo.jobs, d = g.todo.save.data;
    out.ramps = jobs.ramps; out.html = g.todo.menu.progressHtml(); d.jumps.push(6); out.ramps6 = jobs.ramps; out.html6 = g.todo.menu.progressHtml(); d.jumps.pop();
    out.toward = G.progress.toward;
    return out;
  });
  check(r.prompts.every((p) => /^\[G\] Pay into the fund: Millpond Promenade/.test(p ?? '')), 'both fund boxes collect for the Promenade', JSON.stringify(r.prompts));
  check(r.toward === 'toward the Promenade', 'and a job says where its points go', r.toward);
  check(r.ramps === 6 && !/The end of the bridge/.test(r.html) && /0 of 6\)/.test(r.html), 'six stunt jumps to land, the one off the broken end not among them');
  check(r.ramps6 === 7 && /The end of the bridge/.test(r.html6), 'and it still counts for somebody who landed it');
}

// The test tools' own addresses.
for (const [q, at] of [['bridge=3', [3, 0, 0]], ['bridge=8', [8, 0, 0]], ['stage=2', [8, 2, 0]], ['project=1', [8, 5, 0]]]) {
  await load(`net=0&q=low&${q}`, JSON.stringify({ spans: 8, stage: 6, bank: 12, total: 40 }));
  const r = await look();
  const kept = JSON.parse(await t.page.evaluate((k) => { window.__game.progress.save(); return localStorage.getItem(k); }, KEY));
  check(same(r.at, at) && (at[1] >= 4 || r.closed > 0) && kept.stage === 6, `?${q} still shows that much, and saves nothing`, JSON.stringify({ at: r.at, closed: r.closed, kept }));
}
const errors = t.errors.filter((e) => !/favicon\.ico/.test(e)); // (the plain file above has no page to name an icon)
check(errors.length === 0, 'no errors', errors.slice(0, 3).join(' | ').slice(0, 300));
await t.close();
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
