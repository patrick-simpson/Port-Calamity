// What the melt starts from. Each jump of view is made in the running game, and the sheet it fades is compared with the
// last picture that was really on the canvas: they must be the same, or there must be no melt at all (a plain cut).
// The awkward cases are a change of picture size landing on the same frame as the jump, and no post effects (phones).
//   node tools/smooth/cuts.mjs [--shots dir]
import { boot } from '../pw.mjs';
import path from 'node:path';
import fs from 'node:fs';
const at = process.argv.indexOf('--shots'), dir = at > 0 ? path.resolve(process.argv[at + 1]) : '';
if (dir) fs.mkdirSync(dir, { recursive: true });
let bad = 0;
const check = (ok, what, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', what, more); };
for (const q of ['high', 'low']) {
  const t = await boot({ start: false, mobile: q === 'low', timeout: 240000, query: `q=${q}&save=0&net=0&bridge=8&stage=4&promo=0&fs=0` });
  const pg = t.page;
  await pg.waitForFunction(() => window.__game.boot.playableAt > 0, null, { timeout: 240000 });
  await pg.waitForTimeout(2000);
  // Every picture is copied as it is finished, while the canvas still holds it. Only the running loop's: the sheet's own redraw is not one.
  await pg.evaluate(() => {
    const G = window.__game.game, S = window.__cuts = { last: document.createElement('canvas'), prev: null, sheet: null, held: 0, inHold: false };
    const copy = (c) => { const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0); return o; };
    const r = G.render, h = G.cut.hold;
    G.render = function () { r.call(this); if (!S.inHold) { S.last.width = G.canvas.width; S.last.height = G.canvas.height; S.last.getContext('2d').drawImage(G.canvas, 0, 0); } };
    G.cut.hold = function (ms) {
      const n = this.count; S.prev = copy(S.last); S.inHold = true;
      try { h.call(this, ms); } finally { S.inHold = false; }
      if (this.count > n) { S.held++; S.sheet = copy(document.getElementById('dissolve')); }
    };
    S.live = () => { const o = document.createElement('canvas'); o.width = 64; o.height = 36; const x = o.getContext('2d'); x.drawImage(S.last, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let m = 0; for (let i = 0; i < d.length; i += 4) m += d[i] + d[i + 1] + d[i + 2]; return Math.round(m / 3 / 2304); };
    S.judge = () => {
      const px = (c) => { const o = document.createElement('canvas'); o.width = 320; o.height = 180; const x = o.getContext('2d'); x.drawImage(c, 0, 0, 320, 180); return x.getImageData(0, 0, 320, 180).data; };
      const a = px(S.sheet), b = px(S.prev); let d = 0, m = 0, far = 0;
      for (let i = 0; i < a.length; i += 4) { const e = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3; d += e; if (e > 24) far++; m += (a[i] + a[i + 1] + a[i + 2]) / 3; }
      const n = a.length / 4; return { bright: +(m / n).toFixed(1), off: +(d / n).toFixed(2), changedPct: +(100 * far / n).toFixed(2) };
    };
  });
  const one = async (name, act, want) => {
    const n0 = await pg.evaluate(() => window.__cuts.held);
    await pg.evaluate(act); await pg.waitForTimeout(700);
    const s = await pg.evaluate((n0) => { const S = window.__cuts, n = S.held - n0; return { n, live: S.live(), ...(n ? S.judge() : {}), sheet: n ? S.sheet.toDataURL('image/jpeg', 0.9) : '', was: n ? S.prev.toDataURL('image/jpeg', 0.9) : '' }; }, n0);
    if (dir && s.n) for (const k of ['sheet', 'was']) fs.writeFileSync(path.join(dir, `${q}-${name}-${k}.jpg`), Buffer.from(s[k].split(',')[1], 'base64'));
    const { sheet: _a, was: _b, ...line } = s;
    check((want === 'melt' ? s.n === 1 : want === 'cut' ? s.n === 0 : true) && s.live > 20 && (s.n === 0 || (s.off < 1.5 && s.changedPct < 1)), `${q}: ${name} (${want})`, JSON.stringify(line));
    await pg.waitForTimeout(500);
  };
  const high = q === 'high';
  await one('start', () => { window.__game.start(); }, 'melt');
  await pg.evaluate(() => { const H = window.__game; H.setTime(13); H.teleport(-25.5, 120, Math.PI); }); await pg.waitForTimeout(5000);
  await one('jump', () => { window.__game.teleport(140, -110, 1.57); }, high ? 'melt' : 'cut');
  await pg.evaluate(() => { window.__game.teleport(-25.5, 120, Math.PI); }); await pg.waitForTimeout(3000);
  // The picture easing itself inside the loop, on the frame of the jump.
  await one('jump-easing', () => { const G = window.__game.game, f = G.gov.frame; G.gov.frame = function (t) { G.gov.frame = f; f.call(this, t); this.force(this.step + 2); }; window.__game.teleport(140, -110, 1.57); }, high ? 'melt' : 'cut');
  await pg.evaluate(() => { window.__game.teleport(-25.5, 120, Math.PI); }); await pg.waitForTimeout(3000);
  // Emptied before the frame starts: nothing left to melt from.
  await one('jump-resized', () => { const G = window.__game.game; G.gov.force(0); window.__game.teleport(140, -110, 1.57); }, 'cut');
  await pg.evaluate(() => { window.__game.teleport(-25.5, 120, Math.PI); }); await pg.waitForTimeout(3000);
  await one('jump-window', () => { Object.defineProperty(window, 'innerWidth', { value: innerWidth - 60, configurable: true, writable: true }); dispatchEvent(new Event('resize')); window.__game.teleport(140, -110, 1.57); }, 'cut');
  await pg.evaluate(() => { window.__game.teleport(-25.5, 120, Math.PI); }); await pg.waitForTimeout(3000);
  if (high) await one('jump-no-multisampling', () => { const G = window.__game.game; G.post.setAA(0, true); window.__game.teleport(140, -110, 1.57); }, 'cut');
  // The one after an awkward one is an ordinary melt again.
  await pg.evaluate(() => { window.__game.teleport(-25.5, 120, Math.PI); }); await pg.waitForTimeout(3000);
  await one('jump-after', () => { window.__game.teleport(140, -110, 1.57); }, high ? 'melt' : 'cut');
  const e = t.errors.filter((x) => !/woff|403/.test(x)); check(e.length === 0, `${q}: no console errors`, e.slice(0, 3).join(' | '));
  await t.close();
}
process.exit(bad ? 1 : 0);
