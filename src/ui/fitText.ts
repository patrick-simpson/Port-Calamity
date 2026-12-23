// Words in a box whose room is known: how large, how many lines and how wide, worked out on a canvas, so the page is never laid out just to find out.
// The phone's prompt bar (touch.ts) and spoken line (hud.ts) use it, when their words change and not otherwise.

let pen: CanvasRenderingContext2D | null = null;
const TEXT = "'Barlow Semi Condensed', 'Arial Narrow', sans-serif", HEAD = "'Big Shoulders Display', 'Arial Narrow', sans-serif";

/** A line of words as widths in ems, with the width of a space first. */
export type Ems = number[];

/** `text` word by word. A name in front (in the head face, small capitals of `lead` ems) counts as the first word. */
export function measure(text: string, weight = 600, name = '', lead = 0.8): Ems {
  const c = pen ??= document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
  const out: Ems = [];
  if (name) { c.font = `900 100px ${HEAD}`; out.push(c.measureText(name.toUpperCase()).width / 100 * lead + name.length * 0.1 * lead + 0.35); }
  c.font = `${weight} 100px ${TEXT}`;
  const space = c.measureText(' ').width / 100;
  for (const w of text.split(' ')) out.push(c.measureText(w).width / 100);
  return [space, ...out];
}

/** How many lines the words take in a box this wide (ems), broken the way a browser breaks them. */
export function linesIn(e: Ems, wide: number): number {
  let n = 1, x = 0;
  for (let i = 1; i < e.length; i++) {
    if (x > 0 && x + e[0] + e[i] > wide) { n++; x = e[i]; } else x += (x > 0 ? e[0] : 0) + e[i];
  }
  return n;
}

/** The narrowest box (ems) that holds the words in `n` lines. */
export function widthFor(e: Ems, n: number): number {
  let lo = 0, hi = -e[0];
  for (let i = 1; i < e.length; i++) { lo = Math.max(lo, e[i]); hi += e[0] + e[i]; }
  if (n <= 1) return hi;
  for (let i = 0; i < 14 && hi - lo > 0.02; i++) { const m = (lo + hi) / 2; if (linesIn(e, m) <= n) hi = m; else lo = m; }
  return hi;
}
