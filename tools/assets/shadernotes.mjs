// The notes inside the game's shaders (whole lines that start with //) stay in the source and out of the download. The
// minifier cannot take them out by itself: a shader is a piece of text to it. Only `vite build` uses this; the game
// compiles the same shaders with or without them. Measured Dec 23, 2026: 15.6 kB less of the phone's opening download.
//
// A note goes only when it lies whole inside one piece of a template string that reads like a shader: one with a ${...} in
// it stays. Since Dec 24 a note at the end of a line of code goes too, and so does the space that sets a line in.

const SHADER = /\b(?:gl_\w+|vec[234]|mat[34]|sampler2D|uniform|varying|float)\b|#include <|#ifn?def /;
// Not the first line of a piece (what stands before it may be code), and nothing near a backslash (it carries a line on, or
// writes a line break of its own) or the end of a /* note */.
const NOTE = /(?<=(?<!\\)\n)[ \t]*\/\/(?![^\n]*\*\/)[^\n\\]*\n/g;
// At the end of a line: after code (a ; { } ) or ,) and a space, so that an address (https://) is never taken for one.
const TAIL = /(?<=[;{}),])[ \t]+\/\/(?![^\n]*(?:\*\/|\\))[^\n]*(?=\n)/g;
// The space at the start of a line, and empty lines, unless the line before runs on into it.
const INDENT = /(?<!\\)\n\s+/g;

/** `code` without the notes in its shaders; `parse` turns code into a syntax tree. */
export function stripNotes(code, parse) {
  const pieces = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.type === 'TemplateLiteral' && SHADER.test(n.quasis.map((q) => q.value.raw).join(' '))) pieces.push(...n.quasis);
    for (const k in n) if (k !== 'type' && k !== 'start' && k !== 'end') walk(n[k]);
  };
  walk(parse(code));
  let out = code;
  for (const p of pieces.sort((a, b) => b.start - a.start)) {
    const text = out.slice(p.start, p.end), less = text.replace(NOTE, '').replace(TAIL, '').replace(INDENT, '\n');
    if (less !== text) out = out.slice(0, p.start) + less + out.slice(p.end);
  }
  return out;
}

// three.js keeps its own shaders in plain strings, a line break written \n and a tab \t: the tabs that set a line in go, and whole lines
// that are notes. (What the game looks for in them, to put its own lines there, never reaches over the end of a line.)
const LINE = /^.*(?:\\n(?:\\t|#)).*$/gm, IN = /(?<!\\)\\n(?:\\t| )+/g, THREE_NOTE = /(?<!\\)\\n\/\/(?:[^\\"'`*])*(?=\\n)/g;
export const stripThree = (code) => code.replace(LINE, (l) => SHADER.test(l) ? l.replace(IN, '\\n').replace(THREE_NOTE, '') : l);

export const shaderNotes = () => ({
  name: 'shader-notes',
  apply: 'build',
  enforce: 'post',
  transform(code, id) {
    if (/\/three\/build\/three\.[\w.]*js$/.test(id.replace(/\\/g, '/').split('?')[0])) return { code: stripThree(code), map: null };
    if (!/\/src\/.*\.ts$/.test(id.replace(/\\/g, '/').split('?')[0]) || !/\n[ \t]*\/\//.test(code)) return null;
    const out = stripNotes(code, (c) => this.parse(c));
    return out === code ? null : { code: out, map: null };
  },
});
