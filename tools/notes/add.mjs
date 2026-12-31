// Adds an entry to the release notes (public/notes.json, shown in Settings), so that an update is not forgotten when the
// next one goes out.
//
//   node tools/notes/add.mjs --title "Snow plows for hire" "One plain sentence." "Another."
//   node tools/notes/add.mjs --commit [ref]          title and items from a commit's message (HEAD when no ref is given)
//        --date 2026-12-30    the day; today, or the commit's own day, when left out
//        --title "..."        with --commit: a shorter headline (70 letters at most) than the commit's
//        --covers "..."       a published title this entry tells in other words (may be given more than once)
//        --dry                show the entry, write nothing
//
// A day has one entry: a second update on the same day adds its items to it, and its title goes into "covers" (or is the
// new headline, with --title). Text given here is the text players read: plain sentences, 160 letters at most.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { FILE, MAX, ROOT, faults, plain, quiet, readFile } from './format.mjs';

const stop = (s) => { console.error(s); process.exit(1); };
const o = { covers: [], items: [] };
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i], next = args[i + 1];
  if (a === '--dry') o.dry = true;
  else if (a === '--commit') { o.commit = next !== undefined && !next.startsWith('--') ? args[++i] : 'HEAD'; if (/\s/.test(o.commit)) stop(`"${o.commit}" is not a commit. Items need no --commit in front of them.`); }
  else if (['--date', '--title', '--covers'].includes(a)) { if (next === undefined || next.startsWith('--')) stop(`${a} needs something after it.`); if (a === '--covers') o.covers.push(next); else o[a.slice(2)] = next; i++; }
  else if (a.startsWith('--')) stop(`No such thing as ${a}. The top of tools/notes/add.mjs says what there is.`);
  else o.items.push(a.trim());
}

/** A paragraph as items: whole where it fits, else its sentences, as many to an item as go in. */
function split(para) {
  if (para.length <= MAX.item) return [para];
  const out = [];
  for (const s of para.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+|$)/g) ?? [para]) {
    const last = out[out.length - 1];
    // (A stop with no space after it, as in 2.5, is not the end of a sentence.)
    if (last !== undefined && !/^\s/.test(s)) out[out.length - 1] = last + s;
    else if (last !== undefined && last.length + s.length <= MAX.item) out[out.length - 1] = last + s;
    else out.push(s.trim());
  }
  return out;
}

if (o.commit) {
  let msg = '';
  try { msg = execFileSync('git', ['log', '-1', '--date=short', '--format=%ad%n%B', o.commit, '--'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { stop(`There is no commit "${o.commit}".`); }
  const [day, title, ...rest] = msg.replace(/\r/g, '').split('\n').filter((l) => !/^([A-Za-z][A-Za-z-]*-by|Change-Id):\s/i.test(l.trim()));
  if (quiet(title)) stop(`"${title}" is nothing players see, so it gets no note.`);
  o.date ??= day;
  if (o.title && plain(o.title) !== plain(title)) o.covers.push(title.trim());
  o.title ??= title.trim();
  o.fromCommit = true;
  if (!o.items.length) o.items = rest.join('\n').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean).flatMap(split);
}
if (!o.title) stop('It needs a --title, or --commit to take one from.');
if (!o.items.length) stop('It needs at least one sentence about what changed.');
const now = new Date();
o.date ??= [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

const text = fs.existsSync(FILE) ? readFile() : '{ "releases": [] }\n';
const j = JSON.parse(text);
const wasFine = !faults(text).length;
let e = j.releases.find((r) => r.date === o.date);
if (e) {
  if (args.includes('--title')) { if (plain(e.title) !== plain(o.title)) o.covers.push(e.title); e.title = o.title; } else if (plain(e.title) !== plain(o.title)) o.covers.push(o.title);
  e.items.push(...o.items.filter((s) => !e.items.includes(s)));
} else {
  e = { date: o.date, title: o.title, items: o.items };
  j.releases.push(e);
  j.releases.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
const covers = [...(e.covers ?? []), ...o.covers].filter((s, i, all) => plain(s) !== plain(e.title) && all.findIndex((q) => plain(q) === plain(s)) === i);
if (covers.length) e.covers = covers; else delete e.covers;

// Written the way it was: same indent, same line ends.
const indent = /\n([ \t]+)"releases"/.exec(text)?.[1] ?? ' ', eol = text.includes('\r\n') ? '\r\n' : '\n';
const out = JSON.stringify(j, null, indent).replace(/\n/g, eol) + eol;
console.log(JSON.stringify(e, null, 1));
const bad = faults(out);
if (bad.length) stop(`\nNothing was written${wasFine ? '' : ' (the file had faults before this, too)'}:\n${bad.map((s) => '  ' + s).join('\n')}${o.fromCommit ? '\nGive a shorter --title or your own sentences after the --commit part.' : ''}`);
if (o.dry) console.log('\nThat is what it would be. Nothing was written.');
else { fs.writeFileSync(FILE, out); console.log(`\nIn public/notes.json, ${j.releases.length} entries. Read it over: players will.`); }
