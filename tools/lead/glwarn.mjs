// U5: any WebGL warning (feedback loop, invalid op) while the cars read the last frame? node tools/lead/glwarn.mjs [query]
import { boot } from '../pw.mjs';
const t = await boot({ query: 'net=0&q=high&' + (process.argv[2] || ''), start: true });
const w = [];
t.page.on('console', (m) => { const s = m.text(); if (/webgl|GL_|feedback|INVALID/i.test(s)) w.push(s.slice(0, 160)); });
try {
  await t.step(30); await t.page.waitForTimeout(15000); await t.step(200);
  const on = await t.page.evaluate(() => window.__game.game.post && 1);
  console.log('warnings', w.length, JSON.stringify(w.slice(0, 5)), 'errors', JSON.stringify(t.errors), on);
} finally { await t.close(); }
