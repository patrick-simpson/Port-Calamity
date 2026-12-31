// The release notes (public/notes.json) are in order, and the last update that went live is in them. Part of npm test.
//
//   node tools/notes/check.mjs
//
// The second part needs this repo's history: it is left out in a shallow checkout (the deploy's), on a build machine, and
// where there is no git or no origin/main. A published "Behind the scenes" needs no note.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { FILE, ROOT, faults, holds, quiet, readFile } from './format.mjs';

const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 }).trim(); } catch { return ''; } };
const fail = (lines) => { for (const s of lines) console.log('FAIL  ' + s); process.exit(1); };

if (!fs.existsSync(FILE)) fail(['public/notes.json is missing: the release notes in Settings would not open.']);
const text = readFile(), bad = faults(text);
if (bad.length) fail(bad);
const { releases } = JSON.parse(text);
console.log(`PASS  notes.json: ${releases.length} entries, ${Buffer.byteLength(text)} bytes, newest ${releases[0].date}`);

const title = process.env.CI || git('rev-parse', '--is-shallow-repository') !== 'false' ? '' : git('log', '-1', '--format=%s', 'origin/main');
if (!title) console.log('SKIP  is the last published update in it? (no history here to ask)');
else if (quiet(title)) console.log('PASS  the last published update was behind the scenes: no note needed');
else if (holds(releases, title)) console.log(`PASS  the last published update is in it: "${title}"`);
else fail([`The last published update is not in the release notes: "${title}".`,
  'Add it with  node tools/notes/add.mjs --commit origin/main  or, if an entry already tells it in other words, put its title in that entry\'s "covers" list (public/notes.json).']);
