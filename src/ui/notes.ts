// The end of the Settings page (ui/menu.ts puts it there): Form C-7, every trailer there has been, each with a Watch
// button; and Form C-8, the release notes: the whole history of the game, from public/notes.json.
//
// Nothing here is fetched until it is asked for: a trailer when Watch is pressed (ui/promo.ts), the history when
// "Show the release notes" is. The newest entry is open; the older ones are under their month, a line each, and a line
// opens to what it says. What is shut is not on the page at all, so Tab and the gamepad (Menu.pollPad walks the page's
// buttons) never land on something she cannot see. Every word goes in as text, never as HTML.
//
// An entry is added with tools/notes/add.mjs, and tools/notes/check.mjs (npm test) says when one is missing. Until then
// the running build's own title and notes (vite.config.ts) stand on top.

import { BUILD, NEWS } from '../core/update';
import { promo, TRAILERS } from './promo';

export interface Release { date: string; title: string; items: string[]; covers?: string[] }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const month = (d: string): string => `${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''} ${d.slice(0, 4)}`;
const day = (d: string): string => `${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;
/** Titles are the same title whatever their capitals, spaces and full stop (tools/notes/format.mjs has the same rule). */
const plain = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 140).replace(/[.!\s]+$/, '');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function button(cls: string, text: string, press: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', press);
  return b;
}

let ids = 0;
/** A heading that opens and shuts: what is under it is made when it opens and taken off the page when it shuts. */
function fold(level: 'h4' | 'h5', cls: string, label: HTMLElement[], fill: () => HTMLElement[]): HTMLElement {
  const box = el('div', cls), head = el(level), under = el('div', 'nt-under'), sign = el('i', 'nt-sign', '+');
  sign.setAttribute('aria-hidden', 'true');
  const b = button('nt-fold', '', () => {
    const on = under.hidden;
    under.hidden = !on;
    b.setAttribute('aria-expanded', String(on));
    sign.textContent = on ? '\u2212' : '+';
    under.replaceChildren(...(on ? fill() : []));
  });
  under.id = `nt-${++ids}`;
  under.hidden = true;
  b.setAttribute('aria-expanded', 'false');
  b.setAttribute('aria-controls', under.id);
  b.append(sign, ...label);
  head.append(b);
  box.append(head, under);
  return box;
}

const list = (items: string[]): HTMLElement[] => {
  if (!items.length) return [];
  const ul = el('ul', 'nt-items');
  for (const s of items) ul.append(el('li', '', s));
  return [ul];
};

/** What the file holds, less anything that is not in order: a slip in one entry must not take the page down. */
function read(j: unknown): Release[] {
  const all = (j as { releases?: unknown } | null)?.releases;
  if (!Array.isArray(all)) throw new Error('no releases in notes.json');
  const text = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '';
  return (all as Partial<Release>[]).filter((r) => r && text(r.title) && /^\d{4}-\d\d-\d\d$/.test(r.date ?? ''))
    .map((r) => ({ date: r.date as string, title: r.title as string, items: (Array.isArray(r.items) ? r.items : []).filter(text), covers: (Array.isArray(r.covers) ? r.covers : []).filter(text) }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** The running build's own news, unless the history has it already (or there is nothing in it for a player). */
export function unfiled(news: { title: string; notes: string }, all: Release[]): { title: string; items: string[] } | null {
  const title = news.title.trim(), key = plain(title);
  if (!title || /^(behind the scenes|merge )/i.test(title)) return null;
  if (all.some((r) => plain(r.title) === key || r.covers?.some((c) => plain(c) === key))) return null;
  return { title, items: news.notes.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean) };
}

export class NotesPages {
  readonly el = el('div');
  private readonly trailers = el('div', 'nt-trailers');
  private readonly trailerMsg = el('p', 'nt-say');
  private readonly show: HTMLButtonElement;
  private readonly say = el('p', 'nt-say');
  private readonly body = el('div', 'nt-body');
  private on = false;
  private busy = false;
  private all: Release[] | null = null;

  constructor() {
    this.show = button('mn-link nt-show', '', () => { this.on = !this.on; this.draw(); });
    this.body.id = 'nt-body';
    this.show.setAttribute('aria-controls', 'nt-body');
    for (const p of [this.say, this.trailerMsg]) p.setAttribute('role', 'status');
    const a = el('div', 'nt-sec'), b = el('div', 'nt-sec');
    a.id = 'mn-trailers';
    b.id = 'mn-notes';
    a.append(el('h3', '', 'Form C-7 \u00b7 Trailers'), this.trailers, this.trailerMsg);
    b.append(el('h3', '', 'Form C-8 \u00b7 Release notes'), el('p', 'nt-lead', 'Everything that has changed in town, newest first.'), this.show, this.say, this.body);
    this.el.append(a, b);
    this.draw();
  }

  /** The page is being shown again: the trailers as the list has them now, and no old complaint under them. */
  refresh(): void {
    this.trailerMsg.textContent = '';
    this.trailers.replaceChildren(...TRAILERS.map((t) => {
      const row = el('div', 'nt-trailer'), what = el('span');
      const b = button('mn-link', 'Watch', () => {
        this.trailerMsg.textContent = '';
        promo.watch(t.id, (failed) => {
          if (!failed) return;
          this.trailerMsg.textContent = `\u201c${t.name}\u201d did not load. Check your connection, then press Watch again.`;
          this.trailerMsg.scrollIntoView({ block: 'nearest' });
        });
      });
      b.dataset.trailer = t.id;
      b.setAttribute('aria-label', `Watch the trailer \u201c${t.name}\u201d, ${month(t.date)}`);
      what.append(el('b', '', t.name), el('small', '', month(t.date)));
      row.append(what, b);
      return row;
    }));
  }

  private draw(): void {
    this.show.textContent = this.on ? 'Hide the release notes' : 'Show the release notes';
    this.show.setAttribute('aria-expanded', String(this.on));
    this.body.hidden = this.say.hidden = !this.on;
    if (this.on && !this.all) void this.load();
  }

  private async load(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.say.textContent = 'One moment.';
    this.body.replaceChildren();
    // (A line that never answers must not leave her looking at "One moment".)
    const ctl = new AbortController(), cut = setTimeout(() => ctl.abort(), 15000);
    try {
      // The build's id in the address: after an update the browser's old copy is not the one she reads.
      const res = await fetch(`${import.meta.env.BASE_URL}notes.json?v=${encodeURIComponent(BUILD)}`, { signal: ctl.signal });
      if (!res.ok) throw new Error(`notes.json: ${res.status}`);
      this.all = read(await res.json());
      this.say.textContent = '';
      this.fill(this.all);
    } catch (e) {
      console.warn('the release notes did not load', e);
      this.say.textContent = 'The release notes did not load. Check your connection and try again.';
      this.body.replaceChildren(button('mn-link nt-again', 'Try again', () => { this.show.focus(); void this.load(); }));
    } finally {
      clearTimeout(cut);
      this.busy = false;
      // The section is the last on a long page: what has come under the button would be below the edge. (Not if she has
      // gone elsewhere on the page since.)
      if (this.on && this.near()) this.show.parentElement?.scrollIntoView({ block: 'start' });
    }
  }

  /** Is the button she pressed still in sight? */
  private near(): boolean {
    const b = this.show.getBoundingClientRect(), p = this.el.closest('.mn-pane')?.getBoundingClientRect();
    return b.height > 0 && b.bottom > (p?.top ?? 0) && b.top < (p?.bottom ?? innerHeight);
  }

  private fill(all: Release[]): void {
    const mine = unfiled(NEWS, all), old = mine ? all : all.slice(1), top = mine ?? all[0];
    const out: HTMLElement[] = [];
    if (top) {
      const box = el('div', 'nt-new');
      box.append(el('span', 'nt-date', mine ? 'Newest update' : `Newest update \u00b7 ${day(all[0].date)}`), el('h4', '', top.title), ...list(top.items));
      out.push(box);
    }
    const months = new Map<string, Release[]>();
    for (const r of old) { const k = r.date.slice(0, 7), m = months.get(k); if (m) m.push(r); else months.set(k, [r]); }
    for (const [k, rs] of months) {
      out.push(fold('h4', 'nt-month', [el('b', '', month(k)), el('small', '', rs.length === 1 ? '1 update' : `${rs.length} updates`)],
        () => rs.map((r) => {
          const words = el('span');
          words.append(el('span', 'nt-date', day(r.date)), ' ', el('b', '', r.title));
          return fold('h5', 'nt-one', [words], () => list(r.items));
        })));
    }
    this.body.replaceChildren(...out);
  }
}
