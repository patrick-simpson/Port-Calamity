import { boot } from '../pw.mjs';
const t = await boot({ dist: true, mobile: process.argv[2] === 'm' });
try { await t.game((g) => g.setTime(10)); await t.step(30); await t.page.waitForTimeout(5000); await t.step(60);
  await t.shot('shots/gate6/wait' + (process.argv[2] || '') + '.png'); console.log(JSON.stringify(t.errors)); } finally { await t.close(); }
