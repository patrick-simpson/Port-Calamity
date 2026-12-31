// The promo (fun queue item 20): a pre-rendered 60 s trailer, music baked in, played once per promo edition (or on a
// first visit) the moment the title card's first key or tap starts the game: that gesture is what lets the browser
// play sound. Any key or tap skips it. The video ends on a clean plate; the logo and PRESS ANY KEY are laid over it
// here, as HTML, so they stay sharp at any size. "Watch the trailer" in the pause menu plays it again, and
// Settings lists every trailer there has been (TRAILERS below; ui/notes.ts), each fetched only when Watch is pressed.
//
// It never stands in the way of play: the file is fetched in the background while the title card is up, and if it
// has not loaded enough by the time the game starts, or fails, or the browser refuses to play it, the game simply
// starts (and it is offered again next visit). Phones and small screens get the lighter file.
//
// Files: public/promo/*_1080.* (the desktop slot, 1920x1080) and *_720.* (the phone slot, 1280x720). Edition 4 (cars_*,
// Dec 30 2026) is the real cars around town, rendered in Blender from their full models, 52.5 s. Edition 3 (promo_*,
// Dec 16 2026) is the trailer re-rendered in Blender at 1080p from the game as it is now (tools/trailer/, brief
// tools/briefs/trailer-dec15.md). Edition 2 was the first Blender trailer at 720p; edition 1 the game capture (tools/promo/).
// `?promo=FILE` plays another file on this site (testing a cut; any URL in a dev build only, see promoParam),`?promo=0` never plays it, `?promo=1` plays it even if seen.

import type { Game } from '../core/game';
import { MUSIC_CREDIT } from '../core/credits';

export interface Trailer {
  /** The edition: a new one at the head of the list is shown to everybody once more. */
  id: string;
  name: string;
  /** The day it came out, YYYY-MM-DD. */
  date: string;
  /** Its files in public/promo, the star standing for 1080 (desktop) and 720 (phones); each as .webm and .mp4. */
  files: string;
  /** When the music's final hit lands (seconds): the logo card comes up on it (storyboard.json music.hit). */
  hit: number;
}
/** Every trailer, newest first: the first plays at the start and from the menu's footer, Settings lists them all. */
export const TRAILERS: Trailer[] = [
  // The next one goes on top, under an id of its own, with files of its own in public/promo.
  { id: 'promo-4', name: 'The cars', date: '2026-12-30', files: 'cars_*', hit: 48.9 },
  { id: 'promo-3', name: 'Around town', date: '2026-12-16', files: 'promo_*', hit: 54.75 },
];
const KEY = 'pc-promo-seen';
/** The longest a first start waits for the trailer to arrive before the game simply goes on. */
const WAIT_MS = 5000;

const CSS = `
.pr-root { position: fixed; inset: 0; z-index: 9000; background: #000; opacity: 0; transition: opacity .35s; display: flex;
  align-items: center; justify-content: center; cursor: none; }
.pr-root.on { opacity: 1; }
.pr-root video { width: 100%; height: 100%; object-fit: contain; background: #000; }
.pr-end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 1.2vmin; opacity: 0; transition: opacity .6s; pointer-events: none; text-align: center; color: var(--bone, #f2e8cf);
  text-shadow: 0 .4vmin 2vmin rgba(0,0,0,.6); }
.pr-end.on { opacity: 1; }
.pr-tab { font: 700 clamp(10px, 1.6vmin, 16px) var(--f-mono, monospace); letter-spacing: .2em; text-transform: uppercase; }
.pr-name { font: 800 clamp(40px, 13vmin, 150px)/.9 var(--f-head, 'Arial Narrow', sans-serif); letter-spacing: .02em; text-transform: uppercase;
  color: var(--bone, #f2e8cf); border: .6vmin solid var(--bone, #f2e8cf); padding: .2em .35em .1em; background: rgba(20,33,61,.55); }
.pr-key { margin-top: 3vmin; font: 700 clamp(14px, 3vmin, 30px) var(--f-head, 'Arial Narrow', sans-serif); letter-spacing: .3em;
  color: var(--mustard, #f0a202); animation: pr-blink 1.1s steps(2, start) infinite; }
.pr-credit { position: absolute; bottom: 2.5vmin; left: 0; right: 0; font: 500 clamp(9px, 1.5vmin, 14px) var(--f-text, sans-serif); opacity: .75; }
.pr-skip { position: absolute; right: 2.5vmin; bottom: 2.5vmin; font: 700 clamp(9px, 1.5vmin, 13px) var(--f-mono, monospace);
  letter-spacing: .15em; color: rgba(242,232,207,.6); text-transform: uppercase; }
.pr-end.on ~ .pr-skip { display: none; }
@keyframes pr-blink { to { visibility: hidden; } }
.mn-btn.pr-menu { margin-left: .5em; }
`;

/** One trailer's video, from the first byte asked for until it is let go. */
interface Tape {
  t: Trailer;
  v: HTMLVideoElement;
  /** The files still to try if this one fails. */
  rest: string[];
  started: boolean;
  failed: boolean;
  /** Let go: whatever the element still says is not news. */
  gone: boolean;
}
/** A showing: what is on the screen now, or fading off it. */
interface Show {
  tape: Tape;
  root: HTMLElement;
  /** Counts as having seen the newest one (the start and the footer do, Settings does not). */
  marks: boolean;
  timer: number;
  done?: (failed: boolean) => void;
}

/**
 * The `?promo=` value to honour. In a production build a link is a file on this site, not an outsider's video: anything
 * else reads as if the parameter were absent. Dev keeps any URL, for testing a cut.
 */
function promoParam(): string | null {
  const p = new URLSearchParams(location.search).get('promo');
  if (!p || p === '0' || p === '1' || import.meta.env.DEV) return p || null;
  const plain = /^[\w./-]+\.(mp4|webm)$/.test(p) && !p.includes('..') && !p.includes('//') && !p.includes(':') && !p.startsWith('/');
  return plain ? p : null;
}

export class Promo {
  /** For the tests: plays started, skipped, finished, and why the last chance was passed up. */
  readonly stats = { played: 0, skipped: 0, finished: 0, passed: '' };
  /** The newest one, fetched under the title card for the start. */
  private ready: Tape | null = null;
  private show: Show | null = null;
  private game: Game | null = null;
  private open = false;
  private wasFrozen = false;
  private listening = false;
  private readonly param = promoParam();

  /** A trailer is on the screen: the menu under it leaves the gamepad alone. */
  get playing(): boolean { return this.open; }

  /** The game exists: preload if it will be wanted, and play it when the title card starts the game. */
  attach(game: Game): void {
    this.game = game;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    if (this.wanted()) this.ready = this.load(TRAILERS[0], true);
    game.on('start', () => {
      if (!this.wanted()) return;
      // Still inside the key or tap that started the game: the browser lets the sound play.
      this.play(TRAILERS[0], true, true);
    });
    this.watchMenu();
  }

  /** Play the newest one now (the menu's "Watch the trailer"). `done` hears when it is over, and whether it failed. */
  replay(done?: (failed: boolean) => void): void { this.play(TRAILERS[0], false, true, done); }

  /** Play any one of them (Settings). Leaves alone what the start thinks has been seen. */
  watch(id: string, done?: (failed: boolean) => void): void {
    const t = TRAILERS.find((q) => q.id === id);
    if (t) this.play(t, false, false, done);
  }

  private wanted(): boolean {
    if (this.param === '0') return false;
    // Automated browsers (the test harness) never get it unless asked for: it would hold their frozen clock.
    if (navigator.webdriver && !this.param) return false;
    if (this.param) return true;
    try { return localStorage.getItem(KEY) !== TRAILERS[0].id; } catch { return true; }
  }

  /**
   * The files to try, best first: VP9 WebM where the browser plays it (smaller), then H.264 MP4 (plays everywhere).
   * `asked`: the start or the footer, which play the file named by ?promo= instead when there is one.
   */
  private sources(t: Trailer, asked: boolean): string[] {
    if (asked && this.param && this.param !== '0' && this.param !== '1') return [this.param];
    const small = matchMedia('(pointer: coarse)').matches || Math.max(innerWidth, innerHeight) * (devicePixelRatio || 1) < 1600;
    const base = `${import.meta.env.BASE_URL}promo/${t.files.replace('*', small ? '720' : '1080')}`;
    const probe = document.createElement('video');
    return [...(probe.canPlayType('video/webm; codecs="vp9, opus"') ? [`${base}.webm`] : []), `${base}.mp4`];
  }

  private load(t: Trailer, asked: boolean): Tape {
    const v = document.createElement('video');
    v.preload = 'auto';
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    const rest = this.sources(t, asked);
    v.src = rest.shift() ?? '';
    const tape: Tape = { t, v, rest, started: false, failed: false, gone: false };
    // A file that fails hands over to the next; when none is left the trailer is passed up (and the game plays on).
    v.addEventListener('error', () => {
      if (tape.gone) return;
      const next = tape.started ? undefined : tape.rest.shift();
      if (next) { v.src = next; v.load(); return; }
      tape.failed = true;
      this.stats.passed = `the file failed to load (${v.error?.code ?? '?'} ${v.error?.message ?? ''} ${v.currentSrc})`;
      if (this.show?.tape === tape) this.close(false, true);
    });
    v.load();
    return tape;
  }

  /** Let a video go: its download, its decoder and its memory. */
  private free(tape: Tape): void {
    tape.gone = true;
    tape.v.pause();
    tape.v.removeAttribute('src');
    tape.v.load();
  }

  private play(t: Trailer, first: boolean, marks: boolean, done?: (failed: boolean) => void): void {
    if (this.open || !this.game) return;
    // The one before may still be fading off: it goes now.
    this.clear();
    const had = this.ready;
    this.ready = null;
    if (had && (had.failed || !marks)) this.free(had);
    if (had?.failed && first) return;
    const tape = had && !had.gone ? had : this.load(t, marks), v = tape.v;
    // Not enough of it here yet (on a first visit the game's own downloads share the line): a black screen for at most
    // WAIT_MS while it arrives, which any key or tap skips like the trailer itself; then it plays or is passed up
    // (and offered again next visit). The tap has given the page its user activation, so the sound may start later.
    const ready = v.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
    const show: Show = { tape, root: this.build(tape), marks, timer: 0, done };
    this.show = show;
    this.open = true;
    this.wasFrozen = this.game.frozen;
    this.game.frozen = true;
    this.duck(true);
    this.pad();
    v.muted = false;
    requestAnimationFrame(() => { if (this.open && this.show === show) show.root.classList.add('on'); });
    const go = (): void => {
      if (!this.open || this.show !== show || tape.started) return;
      tape.started = true;
      if (v.paused) v.currentTime = 0;
      this.stats.played++;
      v.play().catch(() => { if (!this.open || this.show !== show) return; this.stats.passed = 'the browser would not play it'; this.close(false, true); });
    };
    if (ready) { go(); return; }
    show.timer = window.setTimeout(() => { this.stats.passed = `not loaded in time (readyState ${v.readyState})`; this.close(false, true); }, first ? WAIT_MS : WAIT_MS * 3);
    // (Skipped before it came, it is still `show` while it fades, and the timer is then the one that takes it off the page.)
    v.addEventListener('canplay', () => { if (!this.open || this.show !== show) return; clearTimeout(show.timer); go(); });
    // Asked for inside the press itself: some phones fetch nothing until then. (A refusal is go's to deal with.)
    v.play().catch(() => { /* tried again when it can play */ });
  }

  private build({ t, v }: Tape): HTMLElement {
    const r = document.createElement('div');
    r.className = 'pr-root';
    r.setAttribute('role', 'dialog');
    r.setAttribute('aria-label', `Trailer: ${t.name}`);
    r.innerHTML = `<div class="pr-end"><div class="pr-tab">Harbor Authority of Port Calamity</div><div class="pr-name">Port Calamity</div>
      <div class="pr-key">PRESS ANY KEY</div><div class="pr-credit"></div></div><div class="pr-skip">Any key to skip</div>`;
    r.insertBefore(v, r.firstChild);
    (r.querySelector('.pr-credit') as HTMLElement).textContent = MUSIC_CREDIT;
    const end = r.querySelector('.pr-end') as HTMLElement;
    v.addEventListener('timeupdate', () => { if (v.currentTime >= t.hit) end.classList.add('on'); });
    // The last frame stays up under the card until a key: the video ends on the clean plate by design.
    v.addEventListener('ended', () => { end.classList.add('on'); this.stats.finished++; });
    document.body.appendChild(r);
    if (!this.listening) {
      this.listening = true;
      // Any key or tap ends it. Taken at the window before anything else, so the skip key does nothing in the game.
      const press = (e: Event): void => {
        if (!this.open) return;
        if (e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Tab|Meta|Control|Alt|Shift|CapsLock)/.test(e.key))) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        // (The Enter that pressed Watch, still held down, is not a wish to skip.)
        if (!(e instanceof KeyboardEvent && e.repeat)) this.skip();
      };
      addEventListener('keydown', press, true);
      addEventListener('pointerdown', press, true);
    }
    return r;
  }

  private skip(): void {
    const tape = this.show?.tape;
    if (!tape) return;
    if (!tape.v.ended && tape.v.currentTime < tape.t.hit) this.stats.skipped++;
    this.close(tape.started);
  }

  /** Any gamepad button ends it too, when it is let go, so the same press does nothing in the menu or the game. */
  private pad(): void {
    const mine = this.show;
    // 0: a button may still be down from starting it. 1: all were up. 2: one is down.
    let step = 0;
    const look = (): void => {
      if (!this.open || this.show !== mine) return;
      const down = [...(navigator.getGamepads?.() ?? [])].some((p) => p?.connected && p.buttons.some((b) => b.pressed));
      if (step === 2 && !down) { this.skip(); return; }
      if (step === 0 && !down) step = 1; else if (step === 1 && down) step = 2;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }

  private close(seen: boolean, failed = false): void {
    const show = this.show;
    if (!this.open || !show) return;
    if (seen && show.marks) { try { localStorage.setItem(KEY, TRAILERS[0].id); } catch { /* private window */ } }
    this.open = false;
    clearTimeout(show.timer);
    // Also when it has not begun: the play() asked for in the press would start it as soon as the file is here.
    show.tape.v.pause();
    if (this.game) this.game.frozen = this.wasFrozen;
    this.duck(false);
    show.root.classList.remove('on');
    show.timer = window.setTimeout(() => { if (this.show === show) this.clear(); }, 380);
    show.done?.(failed);
  }

  /** Take the last one off the page. */
  private clear(): void {
    const show = this.show;
    if (!show) return;
    this.show = null;
    clearTimeout(show.timer);
    this.free(show.tape);
    show.root.remove();
  }

  /** The game's own sound goes quiet under the trailer and comes back after, to what the sliders say. */
  private duck(on: boolean): void {
    const audio = this.game?.audio, master = audio?.core?.master;
    if (!audio || !master) return;
    const t = master.context.currentTime;
    master.gain.cancelScheduledValues(t);
    if (on) master.gain.setTargetAtTime(0, t, 0.12); else audio.applySettings();
  }

  /** The pause menu's footer gets a "Watch the trailer" button, added whenever the menu is built. */
  private watchMenu(): void {
    let done = false;
    const add = (): void => {
      if (done) return;
      const ft = document.querySelector('.mn-ft');
      if (!ft) return;
      if (ft.querySelector('.pr-menu')) { done = true; return; }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mn-btn pr-menu';
      b.textContent = 'Watch the trailer';
      b.addEventListener('click', (e) => { e.stopPropagation(); b.textContent = 'Watch the trailer'; this.replay((failed) => { if (failed) b.textContent = 'Trailer did not load. Try again'; }); });
      ft.appendChild(b);
      done = true;
    };
    // The menu is built when the game first pauses; look for its footer then (not on every change to the page).
    this.game?.on('pause', () => setTimeout(add, 0));
    add();
  }
}

export const promo = new Promo();
