// The release notes' file, public/notes.json (shown in Settings by src/ui/notes.ts): what it must look like, for add.mjs
// and check.mjs.
//
//   { "releases": [ { "date": "2026-12-30", "title": "...", "items": ["...", "..."], "covers": ["a commit's title"] } ] }
//
// Newest first, one entry a day at most. "covers" is optional: titles of published updates that this entry tells under
// another headline, so that check.mjs and the game know they are in it.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FILE = path.join(ROOT, 'public', 'notes.json');
export const MAX = { title: 70, item: 160, items: 8, bytes: 45 * 1024 };

/** Titles are the same title whatever their capitals, spaces and full stop (src/ui/notes.ts has the same rule; the build keeps 140 letters). */
export const plain = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 140).replace(/[.!\s]+$/, '');
export const holds = (releases, title) => releases.some((r) => [r.title, ...(r.covers ?? [])].some((t) => plain(t) === plain(title)));
/** Nothing in it for a player: not a release note. */
export const quiet = (title) => /^(behind the scenes|merge )/i.test(title);

const isDay = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;

/** Everything wrong with the file's text, a sentence each; [] when it is in order. */
export function faults(text) {
  const bad = [];
  const bytes = Buffer.byteLength(text);
  if (bytes > MAX.bytes) bad.push(`The file is ${bytes} bytes; ${MAX.bytes} is the most. Shorten or merge some of the oldest entries.`);
  let j;
  try { j = JSON.parse(text); } catch (e) { return [...bad, `The file is not proper JSON: ${e.message}`]; }
  if (!Array.isArray(j?.releases) || !j.releases.length) return [...bad, 'It needs a list called "releases" with at least one entry.'];
  let last = '';
  j.releases.forEach((r, i) => {
    const at = `Entry ${i + 1} (${r?.date ?? 'no date'})`;
    if (!r || typeof r !== 'object') { bad.push(`${at} is not an entry.`); return; }
    const odd = Object.keys(r).filter((k) => !['date', 'title', 'items', 'covers'].includes(k));
    if (odd.length) bad.push(`${at} has a field nobody reads: ${odd.join(', ')}.`);
    if (!isDay(r.date)) bad.push(`${at}: the date must be a real day written YYYY-MM-DD.`);
    else {
      if (last && r.date === last) bad.push(`${at}: two entries have this date. Merge them, one entry a day.`);
      else if (last && r.date > last) bad.push(`${at} stands under an older one. Newest goes first.`);
      last = r.date;
    }
    if (typeof r.title !== 'string' || !r.title.trim()) bad.push(`${at} has no title.`);
    else if (r.title.length > MAX.title) bad.push(`${at}: the title is ${r.title.length} letters, ${MAX.title} at most: "${r.title}"`);
    if (!Array.isArray(r.items) || r.items.length < 1 || r.items.length > MAX.items) bad.push(`${at} needs 1 to ${MAX.items} items; it has ${Array.isArray(r.items) ? r.items.length : 'none'}.`);
    else r.items.forEach((s) => {
      if (typeof s !== 'string' || !s.trim()) bad.push(`${at} has an empty item.`);
      else if (s.length > MAX.item) bad.push(`${at}: an item is ${s.length} letters, ${MAX.item} at most: "${s.slice(0, 60)}..."`);
    });
    if (r.covers !== undefined && (!Array.isArray(r.covers) || r.covers.some((s) => typeof s !== 'string' || !s.trim()))) bad.push(`${at}: "covers" must be a list of titles.`);
  });
  return bad;
}

export const readFile = () => fs.readFileSync(FILE, 'utf8');
