// Touch controls for phones and tablets: a floating stick under the left
// thumb, pedals or JUMP under the right, and look-drag on whatever is left.
//
// Everything is event driven through Pointer Events and feeds the hooks at the
// bottom of core/input.ts; update() only decides which layout is on screen.
// All listeners sit on the #touch root (pointer events bubble from the
// captured key), so there is one code path for every finger.

import './touch.css';
import './touchFew.css';
import { kid } from '../core/kid';
import { MPH } from '../core/util';
import type { Game } from '../core/game';
import type { Action } from '../core/input';
import { isBoatKind, isCycleKind } from '../ent/vehicleSpecs';
import { measure, widthFor } from './fitText';

// ── Preferences (kept in this browser only: localStorage 'pc.touch', never the game save) ──────────────────────
// Two layouts (Settings > Buttons on the screen). FEW, the default since Dec 22 2026: what a thumb needs right now, and one
// MORE key for the rest (touchFew.css, and the parts marked Few below; the HUD's corners follow, hud.css). ALL: every button
// on the glass, exactly the layout there was before (touch.css). The other defaults: normal size, full opacity, right-handed,
// stick steering, gas by thumb, no moved keys.

export type TouchSize = 'small' | 'normal' | 'large';
export interface TouchPrefsData {
  size: TouchSize;
  /** Key opacity, 0.4 to 1. */
  opacity: number;
  /** Mirror the thumb clusters (stick to the right, pedals to the left). The pause and top keys stay where the radar is not. */
  left: boolean;
  /** Ids of the buttons the player has hidden. Only the ones in HIDEABLE can be. Few: they are not inside MORE either. */
  hide: string[];
  /** Buttons on the screen: true is Few, false is All. */
  few: boolean;
  /** Few: the small keys that stay on the glass instead of inside MORE. */
  glass: string[];
  tilt: boolean;
  /** Tilt sensitivity, 0.5 (slow) to 2 (quick). */
  sens: number;
  /** Tilt dead zone in degrees. */
  dead: number;
  /** Cars drive forward on their own; the brake still stops and reverses. */
  auto: boolean;
  /** Dragged buttons: id to [dx, dy] in CSS pixels from where the stylesheet puts them. */
  layout: Record<string, [number, number]>;
  /** The same for Few, whose keys sit in other places. */
  moved: Record<string, [number, number]>;
}
/** The buttons that can be hidden. Gas, brake, the stick, Jump, Fire, Exit, Get in, Use and Pause cannot: without them the game cannot be played. */
export const HIDEABLE: readonly (readonly [string, string])[] = [
  ['emote', 'Emote'], ['chat', 'Chat'], ['replay', 'Replay'], ['photo', 'Photo'], ['radio', 'Radio'], ['horn', 'Horn'],
  ['cam', 'Camera'], ['hand', 'Handbrake'], ['aim', 'Aim'], ['swap', 'Swap'], ['say', 'Say'],
];
/** Few: the keys Settings can put on the glass or inside MORE, in the order it lists them. */
export const FEW_KEYS: readonly (readonly [string, string])[] = [
  ['hand', 'Handbrake'], ['aim', 'Aim'], ['swap', 'Swap'], ['horn', 'Horn'], ['radio', 'Radio'], ['cam', 'Camera'],
  ['replay', 'Replay'], ['photo', 'Photo'], ['emote', 'Emote'], ['chat', 'Chat'], ['say', 'Say'], ['snow', 'Snowball'], ['light', 'Firework'],
];
const TSTORE = 'pc.touch';
const DEFAULTS: TouchPrefsData = { size: 'normal', opacity: 1, left: false, hide: [], few: true, glass: ['hand', 'aim', 'swap'], tilt: false, sens: 1, dead: 4, auto: false, layout: {}, moved: {} };
const fresh = (): TouchPrefsData => ({ ...DEFAULTS, hide: [], glass: [...DEFAULTS.glass], layout: {}, moved: {} });
/** One order for the list whatever order the player pressed in, so going back to the stock choice is the stock entry. */
const inOrder = (ids: string[]): string[] => FEW_KEYS.map((k) => k[0]).filter((id) => ids.includes(id));
const SCALE: Record<TouchSize, number> = { small: 0.8, normal: 1, large: 1.2 };
const clampN = (v: unknown, lo: number, hi: number, d: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

class TouchPrefsStore {
  v: TouchPrefsData = fresh();
  private subs: Array<() => void> = [];
  constructor() {
    try {
      const r = JSON.parse(localStorage.getItem(TSTORE) ?? 'null') as Partial<TouchPrefsData> | null;
      if (r && typeof r === 'object') {
        const v = this.v;
        if (r.size === 'small' || r.size === 'large') v.size = r.size;
        v.opacity = clampN(r.opacity, 0.4, 1, 1);
        v.left = r.left === true; v.tilt = r.tilt === true; v.auto = r.auto === true;
        v.sens = clampN(r.sens, 0.5, 2, 1); v.dead = clampN(r.dead, 0, 12, 4);
        if (Array.isArray(r.hide)) v.hide = r.hide.filter((id) => HIDEABLE.some((h) => h[0] === id));
        if (Array.isArray(r.glass)) v.glass = inOrder(r.glass);
        for (const key of ['layout', 'moved'] as const) {
          const from = r[key];
          if (from && typeof from === 'object') for (const [k, p] of Object.entries(from)) {
            if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) v[key][k || 'auto'] = [clampN(p[0], -2000, 2000, 0), clampN(p[1], -2000, 2000, 0)];
          }
        }
        // An entry from before there was a choice: somebody who had moved keys about keeps every one of them where they put it (All);
        // anybody else gets Few, and what they had hidden stays hidden.
        v.few = typeof r.few === 'boolean' ? r.few : Object.keys(v.layout).length === 0;
      }
    } catch { /* private mode, or a damaged entry: the defaults stand */ }
  }
  /** Is anything different from the stock layout? */
  get custom(): boolean { return JSON.stringify(this.v) !== JSON.stringify(DEFAULTS); }
  on(fn: () => void): void { this.subs.push(fn); }
  set(patch: Partial<TouchPrefsData>): void {
    Object.assign(this.v, patch);
    this.save();
  }
  /** Save and tell the touch layer. */
  save(): void {
    try {
      if (this.custom) localStorage.setItem(TSTORE, JSON.stringify(this.v)); else localStorage.removeItem(TSTORE);
    } catch { /* storage full or blocked: it works for this visit */ }
    for (const f of this.subs) f();
  }
  shown(id: string): boolean { return !this.v.hide.includes(id); }
  toggleHide(id: string): void {
    const h = this.v.hide;
    this.v.hide = h.includes(id) ? h.filter((x) => x !== id) : [...h, id];
    this.save();
  }
  /** Few: the key moves between the glass and MORE. One hidden from before comes back, inside MORE, on the first press. */
  toggleGlass(id: string): void {
    if (!this.shown(id)) { this.toggleHide(id); return; }
    const g = this.v.glass;
    this.v.glass = inOrder(g.includes(id) ? g.filter((x) => x !== id) : [...g, id]);
    this.save();
  }
  /** The keys of the layout in use go back to where the stylesheet puts them; the other layout's stay as they are. */
  resetLayout(): void { if (this.v.few) this.v.moved = {}; else this.v.layout = {}; this.save(); }
  resetAll(): void { this.v = fresh(); this.save(); }
}
export const touchPrefs = new TouchPrefsStore();
/** Is this key reached through MORE as things are set? For the words that tell a player where a button is. */
export const viaMore = (id: string): boolean => touchPrefs.v.few && !touchPrefs.v.glass.includes(id);

// ── Prompts on glass ─────────────────────────────────────────────────────────

/** A prompt line as a phone shows it. */
export interface Ask {
  words: string;
  /** What a press on it sends: G's action, F's, or null for a line that asks for nothing. */
  act: 'interact' | 'enter' | null;
  /** The word in the key's own box. */
  label: string;
}
const NO_ASK: Ask = { words: '', act: null, label: 'Use' };
/**
 * The game writes its prompts for a keyboard ("[G] Fill up", "[F] Board the ferry", "F  Rent the bicycle", "Filling: 3.1 gal [G] stop").
 * On glass one key answers whichever it is, and what only a keyboard can press is left out.
 */
export function readPrompt(line: string): Ask {
  let s = line, act: Ask['act'] = null, label = 'Use';
  // Two offers on one line (a train in, at the depot's door): this key takes the door, GET IN takes the train.
  const two = /^\s*\[F\][^[]*·\s*\[G\]\s*(.+)$/.exec(s);
  const caps = /^\s*((?:\[[^\]]+\]\s*)+)(.*)$/.exec(s);
  let m: RegExpExecArray | null;
  if (two) { act = 'interact'; s = two[1]; }
  else if (caps) { act = /\[F\]/.test(caps[1]) ? 'enter' : 'interact'; s = caps[2]; }
  else if ((m = /^F\s{2,}(.*)$/.exec(s))) { act = 'enter'; s = m[1]; }
  else if ((m = /^(.*?)\s*(?:·\s*)?(?:\[G\]|G to) (stop|throw)$/.exec(s))) { act = 'interact'; s = m[1]; label = m[2]; }
  else if (/· G when\b/.test(s)) act = 'interact';
  s = s.replace(/\s*·\s*\[[^\]]+\][^·]*?(?=\s*·|$)/g, '')          // another key's business
    .replace(/\s*\(\[[^\]]+\][^)]*\)/g, '')
    .replace(/\s*·\s*or (?:press )?1-\d.*$/, '')
    .replace(/\s*\((?:W\/S|Q\/E)\)/g, '').replace(/\(Q \/ E\)/, '(SWAP)')
    .replace(/\s*·\s*(?:aim A\/D|G climbs out)/g, '')
    .replace(/\bpress G\b/g, 'press USE').replace(/\bG to\b/g, 'USE to').replace(/\bG when\b/g, 'when')
    .replace(/\[([^\]]+)\]\s*/g, '')
    .trim();
  // In the seat of a launcher the key itself says what it does.
  if (act === 'enter' && (m = /^Fire · (.+)$/.exec(s))) { label = 'Fire'; s = m[1]; }
  return { words: s.charAt(0).toUpperCase() + s.slice(1), act, label };
}
/** Where tilt steering stands: not asked yet, working, refused by the phone, or no sensor on this device. */
export type TiltState = 'idle' | 'wait' | 'ready' | 'denied' | 'none';

/** The wheel angle, in degrees clockwise, from a deviceorientation reading and the screen's rotation; null when the phone lies too flat to tell. */
export function wheelAngle(beta: number, gamma: number, screenAngle: number): number | null {
  const b = beta * Math.PI / 180, g = gamma * Math.PI / 180;
  // Which way is up, in the phone's own axes (x right, y toward the top edge of a portrait phone).
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b);
  // Then in the screen's axes, which turn with the phone.
  const a = ((Math.round(screenAngle / 90) % 4) + 4) % 4;
  const sx = a === 0 ? ux : a === 1 ? -uy : a === 2 ? -ux : uy;
  const sy = a === 0 ? uy : a === 1 ? ux : a === 2 ? -uy : -ux;
  if (Math.hypot(sx, sy) < 0.3) return null;
  return Math.atan2(-sx, sy) * 180 / Math.PI;
}

/** Stick travel, as a fraction of the base radius, that counts as no input. */
const DEAD = 0.14;
/** Sprint engages at the rim and lets go a little inside it, so a trembling thumb does not flutter. */
const RIM_ON = 0.94, RIM_OFF = 0.8;
/** A thumb may stray this far (px) off a pedal before it counts as having left it. */
const SLOP = 12;

interface Key {
  el: HTMLElement;
  id: string;
  /** What it says in All, and in Few where that differs (inside MORE every key is a small picture and a word). */
  html: string;
  few?: string;
  /** What it says now. */
  says: string;
  /** Fingers on it right now. Two fingers on one key must not release it when the first lifts. */
  n: number;
  down: () => void;
  up: () => void;
  /** Pedals: a finger may slide from one to the next without lifting. */
  slide: boolean;
  /** FIRE: the thumb holding it also turns the view as it drags, so one thumb aims and shoots. */
  look?: boolean;
  l: number; t: number; r: number; b: number;
}

type Ptr =
  | { kind: 'stick' }
  | { kind: 'look'; x: number; y: number }
  | { kind: 'key'; key: Key | null; slide: boolean; x: number; y: number }
  | { kind: 'drag'; key: Key; x: number; y: number; dx: number; dy: number };

const GLYPH = {
  // Two bars / a pennant for resume.
  pause: '<svg class="t-bars" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 2h4v16H4zM12 2h4v16h-4z" fill="currentColor"/></svg>'
    + '<svg class="t-play" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2l12 8-12 8z" fill="currentColor"/></svg>',
  // A brass bulb horn seen from the side.
  horn: '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 11h6l9-6v18l-9-6H3z" fill="currentColor"/>'
    + '<path d="M21.5 9.5l4-2.5M22 14h4.5M21.5 18.5l4 2.5" stroke="currentColor" stroke-width="2.2" fill="none"/></svg>',
  // A box camera.
  camera: '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M2 8h6l2-3h8l2 3h6v15H2z" fill="none" stroke="currentColor" stroke-width="2.2"/>'
    + '<rect x="10" y="11" width="8" height="8" fill="currentColor"/></svg>',
};

// ── Few: the keys inside MORE ────────────────────────────────────────────────

/** A line drawing for a key inside MORE: strokes, then solid pieces. */
const pic = (stroke: string, fill = ''): string => `<svg viewBox="0 0 28 28" aria-hidden="true"><path d="${stroke}" fill="none" stroke="currentColor" stroke-width="2.2"/>${fill ? `<path d="${fill}" fill="currentColor"/>` : ''}</svg>`;
const named = (svg: string, w: string): string => `${svg}<small>${w}</small>`;
const FEW: Record<string, string> = {
  hand: named(pic('M22 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM5 5.5a12.5 12.5 0 0 0 0 17M23 5.5a12.5 12.5 0 0 1 0 17', 'M12.8 9h2.4v6.5h-2.4zM12.8 17h2.4v2.3h-2.4z'), 'Handbrake'),
  horn: named(GLYPH.horn, 'Horn'),
  radio: named(pic('M3 11h22v13H3zM7 11L20 4M17 15.5h5M17 19.5h5', 'M6.5 14.5h7v6h-7z'), 'Radio'),
  cam: named(GLYPH.camera, 'Camera'),
  replay: named(pic('M8.2 7.3A9.2 9.2 0 1 1 5 14.5M9 2v6H3', 'M12 10.5l6.5 4-6.5 4z'), 'Replay'),
  photo: named(pic('M3 5h22v18H3zM3 20l7-7 5 5 3-3 7 6', 'M17 8.5h4v4h-4z'), 'Photo'),
  emote: named(pic('M5 4.5l5.5 6h7L23 4.5M14 11v7.5M8.5 26l5.5-8 5.5 8', 'M11.5 2.5h5v5h-5z'), 'Emote'),
  chat: named(pic('M3 4.5h22v15H13l-5 5v-5H3zM8 10h12M8 14.5h8'), 'Chat'),
  say: named(pic('M9.5 25.5v-5L4.5 14l2-1.5 3 3V6h3v8V3.5h3V14V5h3v9.5V8.5h3V20l-3 5.5'), 'Say'),
  snow: named(pic('M23 15a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', 'M10 11h2.5v2.5H10zM15 16.5h2.5V19H15zM16 10h2v2h-2z'), 'Snowball'),
  light: named(pic('M14 3c4 4 4.5 7.5 4.5 12l-4.5 4-4.5-4C9.5 10.5 10 7 14 3zM9.5 14l-4.5 6M18.5 14l4.5 6M14 19v7'), 'Firework'),
  aim: named(pic('M22 14a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM14 2v7M14 19v7M2 14h7M19 14h7'), 'Aim'),
  swap: named(pic('M4 10h18M17 4.5L22.5 10 17 15.5M24 19H6M11 13.5L5.5 19l5.5 5.5'), 'Swap'),
  auto2: named(pic('M24.5 14a10.5 10.5 0 1 1-21 0 10.5 10.5 0 0 1 21 0zM4 13h6.5M17.5 13H24M14 17v7', 'M10.5 10.5h7v6h-7z'), 'Drive me'),
  exit2: named(pic('M12 4H4v20h8M10 14h14M18.5 8L24.5 14l-6 6'), 'Exit'),
};
/** Inside MORE, nearest its key first. HAND BRAKE, AIM and SWAP are only in here when the player has put them in. */
const TRAY = ['horn', 'radio', 'snow', 'light', 'cam', 'replay', 'photo', 'emote', 'chat', 'swap', 'aim', 'hand', 'say', 'auto2', 'exit2'];
/** These have a place of their own on the glass. */
const OWN_PLACE = ['hand', 'aim', 'swap'];
/** People press these again, so MORE stays open; any other key in it closes it. */
const AGAIN = new Set(['horn', 'radio', 'cam', 'snow', 'light', 'swap', 'aim', 'hand']);
/** Pressing one of these does not count as a tap somewhere else: she is still driving. */
const DRIVES = new Set(['gas', 'brake', 'hand', 'jump']);
/** Seconds MORE stays open untouched. */
const TRAY_S = 5;
/** She can step out at this speed (mph), and EXIT comes or goes once it has held for this long. */
const OUT_MPH = 8, OUT_S = 0.5;
/** A car under this health is on fire (ent/weapons.ts, BURN_AT). */
const BURNING = 20;
/** "Drive me there" has the glass to itself this long when a route is set; then it is inside MORE. */
const AUTO_S = 8;
/** "Turn the phone sideways" is up this long each time the phone is held upright. */
const TURN_S = 8;

/** Few: where there is room on the glass, in CSS pixels. Read once each time the layout changes (`rev` counts the readings), never per frame. The HUD lays its lines out by it. */
export interface Room {
  rev: number;
  vw: number; vh: number;
  /** One thumb unit, and one em of the HUD. */
  u: number; em: number;
  /** The bar's room, between the stick and the keys: its left edge, width, distance from the bottom edge and height. */
  barL: number; barW: number; barB: number; barH: number;
  /** The room in the top middle, between the radar and the notices. */
  topL: number; topW: number;
  /** How far left the notices stand of their usual place, clear of the keys. */
  aside: number;
}

export class TouchUI {
  private root: HTMLElement;
  private stickZone: HTMLElement;
  private lookZone: HTMLElement;
  private stick: HTMLElement;
  private knob: HTMLElement;
  private keys: Key[] = [];
  private byEl = new Map<Element, Key>();
  private getIn!: Key;
  private useKey!: Key;
  private sayKey!: Key;
  private autoKey!: Key;
  private autoOn = false;
  private sayOn = false;
  private using = false;
  private aimKey!: Key;
  /** AIM is a latch on glass: nobody has a spare thumb to hold it. */
  private aimOn = false;
  private armed = false;
  private ptrs = new Map<number, Ptr>();

  private coarse: boolean;
  private shown = false;
  private paused = false;
  private driving: boolean | null = null;
  private near = false;
  // Preferences at work (touchPrefs): tilt state, the auto-gas flag, edit mode.
  private tiltState: TiltState = 'idle';
  private tiltRaw: number | null = null;
  private tiltZero = 0;
  /** Steering from the tilt, -1 to 1, as of the last reading. */
  private tiltOut = 0;
  private tiltWatch = 0;
  private autoGas = false;
  private editing = false;
  private editDrive = false;
  private bar!: HTMLElement;

  // Few (Settings > Buttons on the screen): MORE and what is inside it, an EXIT that comes and goes, the prompt as one key.
  /** Few is on. */
  few = false;
  /** MORE is open. The HUD holds its notices meanwhile. */
  trayOpen = false;
  private byId = new Map<string, Key>();
  private moreKey!: Key;
  private exitKey!: Key;
  private tray!: HTMLElement;
  private trayKeys: Key[] = [];
  private traySig = -1;
  private trayT = 0;
  private outOn = true;
  private outT = 0;
  private rider = false;
  private autoT = 0; private autoGap = 99; private autoIn = false;
  private readonly offers = { snow: { on: false, press: (): void => { /* nothing offered yet */ } }, light: { on: false, press: (): void => { /* nothing offered yet */ } } };
  /** The prompt line as last read, and what it came to. */
  private askLine: string | null = null;
  private ask: Ask = NO_ASK;
  private askStale = true;
  /** What the finger on USE is holding: the line may have changed under it. */
  private useHeld: 'interact' | 'enter' = 'interact';
  /** A prompt that asks for nothing: plain words where the bar would be. */
  private plain!: HTMLElement;
  private plainOn = false;
  /** Two empty boxes the stylesheet lays out: the bar's room, and the room in the top middle. */
  private room!: HTMLElement;
  private head!: HTMLElement;
  /** What they measured (see Room). */
  readonly at: Room = { rev: 0, vw: 0, vh: 0, u: 62, em: 8.4, barL: 0, barW: 0, barB: 0, barH: 48, topL: 0, topW: 0, aside: 0 };
  private stale = true;
  /** On a bicycle, a scooter or a boat: HAND BRAKE is inside MORE, whatever the choice for a car is. */
  private slim = false;
  /** The phone is held upright; the card that says to turn it is up while turnT runs. */
  private upright = false;
  private turnT = 0;
  turnOn = false;

  /** The page's own store of touch choices (for the checks and the picture tool in tools/touch). */
  get prefs(): TouchPrefsStore { return touchPrefs; }

  // Stick state: origin of the base and the thumb, in CSS pixels.
  private stickId = -1;
  private ox = 0; private oy = 0;
  private px = 0; private py = 0;
  private radius = 50;
  /** The stick base's width, read once (an offsetWidth read forces layout; it only changes when the window does; UI-PERF-02). */
  private stickPx = 0;
  private stickW(): number { return this.stickPx || (this.stickPx = this.stick.offsetWidth); }
  private sprinting = false;
  private gas = 0; private brake = 0;

  constructor(private game: Game) {
    const root = document.getElementById('touch') ?? document.body.appendChild(document.createElement('div'));
    root.id = 'touch';
    this.root = root;

    this.lookZone = this.div('t-zone t-lookzone');
    this.stickZone = this.div('t-zone t-stickzone');
    this.stick = this.div('t-stick');
    for (const c of ['n', 'e', 's', 'w']) this.stick.appendChild(document.createElement('i')).className = 't-tick ' + c;
    this.knob = this.stick.appendChild(document.createElement('div'));
    this.knob.className = 't-knob';

    const input = game.input;
    const act = (cls: string, box: string, html: string, a: Action): Key =>
      this.key(cls, box, html, () => input.touchDown(a), () => input.touchUp(a));
    const pedals = (): void => this.pedals();

    act('t-jump foot', '01', 'Jump', 'jump').id = 'jump';
    this.getIn = act('t-getin foot gone', '02', 'Get in', 'enter');
    this.getIn.id = 'getin';

    this.key('t-gas drive', '03', 'Gas', () => { this.gas = 1; pedals(); }, () => { this.gas = 0; pedals(); }, true).id = 'gas';
    this.key('t-brake drive', '04', 'Brake', () => { this.brake = 1; pedals(); }, () => { this.brake = 0; pedals(); }, true).id = 'brake';
    const hand = act('t-hand drive', '05', 'Hand<br>brake', 'handbrake');
    hand.slide = true; hand.id = 'hand';
    act('t-horn drive', '06', GLYPH.horn + '<small>Horn</small>', 'horn').id = 'horn';
    this.exitKey = act('t-exit drive', '07', 'Exit', 'enter');
    this.exitKey.id = 'exit';
    act('t-cam drive', '08', GLYPH.camera + '<small>Camera</small>', 'camera').id = 'cam';
    // The radio dial, over the horn: one tap, one station on (src/audio/radio.ts). Placed here, not in touch.css, beside its only use.
    const radio = act('t-radio drive', '13', 'Radio', 'radio');
    radio.id = 'radio';
    radio.el.style.cssText = 'inset-inline-end:calc(var(--sr) + var(--u) * 3 + var(--g) * 2);bottom:calc(var(--sb) + var(--u) * 2.1 + var(--g));width:calc(var(--u) * 1.3);height:var(--u);font-size:calc(var(--u) * 0.27);';
    // Weapons: FIRE above JUMP (above the pedals at the wheel), AIM and SWAP beside it. Only when she has something to fire.
    const fire = act('t-fire arm', '09', 'Fire', 'fire');
    fire.look = true; fire.id = 'fire';
    this.aimKey = this.key('t-aim arm', '10', 'Aim', () => this.setAim(!this.aimOn), () => { /* a latch: lifting the thumb changes nothing */ });
    this.aimKey.id = 'aim';
    act('t-swap arm', '11', 'Swap', 'nextWeapon').id = 'swap';
    // Talk, start a job, pay: on the glass only while a prompt that wants it is up (missions and jobs, src/game/). It sends
    // whichever key the prompt names. In Few the prompt itself is the key: USE in a box, the words beside it.
    this.useKey = this.key('t-use always gone', '12', 'Use', () => { this.useHeld = this.ask.act ?? 'interact'; input.touchDown(this.useHeld); }, () => input.touchUp(this.useHeld));
    this.useKey.id = 'use';
    this.useKey.few = '<b>Use</b><span></span>';
    // Say: a wave and a few fixed lines, one per press, only while somebody else is in town (src/net/).
    this.sayKey = act('t-say gone', '', 'Say', 'say');
    this.sayKey.id = 'say';
    act('t-pause always top', '', GLYPH.pause, 'pause').id = 'pause';
    // Emotes and horn tunes (game/emotes.ts): one tap opens the wheel, a tap on a choice plays it. Under PHOTO.
    const emote = act('t-emote always top', '', 'Emote', 'emote');
    emote.id = 'emote';
    emote.el.style.cssText = 'right:var(--sr);top:calc(var(--st) + var(--pw) + var(--mh) * 2 + 3 * var(--g));width:var(--pw);height:var(--mh);font-size:calc(10px * var(--km));letter-spacing:0;';
    // Quick chat (game/chat.ts): one tap or a long press opens the wheel. Under EMOTE.
    const chat = act('t-chat always top', '', 'Chat', 'chat');
    chat.id = 'chat';
    chat.el.style.cssText = 'right:calc(var(--sr) + var(--pw) + var(--g));top:calc(var(--st) + var(--pw) + var(--mh) * 2 + 3 * var(--g));width:var(--pw);height:var(--mh);font-size:calc(10px * var(--km));letter-spacing:0;';
    // Replay the last ten seconds (fx/replay.ts): a small key under pause, styled here beside its only use.
    const replay = this.key('t-replay always top', '', 'Replay', () => game.cam.replay.rewatch(), () => { /* one press, one replay */ });
    replay.id = 'replay';
    replay.el.style.cssText = 'right:var(--sr);top:calc(var(--st) + var(--pw) + var(--g));width:var(--pw);height:var(--mh);font-size:calc(10px * var(--km));letter-spacing:0;';
    // Photo mode (fx/photo.ts), under REPLAY.
    const photo = this.key('t-photo always top', '', 'Photo', () => game.photo.toggle(), () => { /* one press */ });
    photo.id = 'photo';
    photo.el.style.cssText = 'right:var(--sr);top:calc(var(--st) + var(--pw) + var(--mh) + 2 * var(--g));width:var(--pw);height:var(--mh);font-size:calc(10px * var(--km));letter-spacing:0;';

    // "Drive me there" (game/autopilot.ts): under the street banner, only at the wheel with a route set and nothing forbidding it. While it drives, the chip's Cancel (or any pedal) is the way out.
    this.autoKey = this.key('t-auto drive top', '', 'Drive me<br>there', () => game.todo.autopilot.toggle(), () => { /* one press */ });
    this.autoKey.id = 'auto';
    this.autoKey.el.style.cssText = 'left:50%;margin-left:-44px;top:calc(var(--st) + 74px);width:88px;height:40px;font-size:10px;line-height:1.05;letter-spacing:0;text-align:center;display:none;';

    // Few: MORE, and the tray it opens. The small keys above move into the tray while Few is on (arrange); these four live there.
    this.tray = this.div('t-tray');
    const extra = (id: string, cls: string, down: () => void, up: () => void): void => { const k = this.key(cls, '', '', down, up); k.id = id; this.tray.appendChild(k.el); };
    extra('exit2', 't-exit2', () => input.touchDown('enter'), () => input.touchUp('enter'));
    extra('auto2', 't-auto2', () => { if (game.todo.autopilot.offer) game.todo.autopilot.toggle(); }, () => { /* one press */ });
    for (const id of ['snow', 'light'] as const) extra(id, `t-${id}2`, () => this.offers[id].press(), () => { /* one press, one throw */ });
    this.moreKey = this.key('t-more', '', 'More', () => this.setTray(!this.trayOpen), () => { /* one press */ });
    this.moreKey.id = 'more';
    this.moreKey.el.setAttribute('aria-expanded', 'false');
    this.plain = this.div('t-plain');
    this.room = this.div('t-room');
    this.head = this.div('t-head');
    for (const k of this.keys) { this.byId.set(k.id, k); k.few ??= FEW[k.id]; }

    // Edit layout: a bar with the two views, Reset and Done, only while she is arranging the keys.
    this.bar = this.div('t-editbar');
    this.bar.innerHTML = '<b>Drag the keys</b><button type="button" data-e="view">In a car</button><button type="button" data-e="reset">Reset layout</button><button type="button" data-e="done">Done</button>';

    const card = this.div('t-rotate');
    card.innerHTML = '<b>Turn the phone sideways</b><span>The harbor is wider than it is tall.</span>';

    root.addEventListener('pointerdown', (e) => this.onDown(e));
    root.addEventListener('pointermove', (e) => this.onMove(e));
    root.addEventListener('pointerup', (e) => this.end(e.pointerId));
    root.addEventListener('pointercancel', (e) => this.end(e.pointerId));
    root.addEventListener('lostpointercapture', (e) => this.end(e.pointerId));
    // A long press must not open the browser's menu over the pedals.
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    // A finger that is down when the tab loses focus never sends its pointerup.
    addEventListener('resize', () => { this.stickPx = 0; this.relayout(); });
    // (Words are measured in the page's own letters: once those have come, measure again.)
    void document.fonts?.ready.then(() => this.relayout());
    addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => this.releaseAll());

    const mq = matchMedia('(pointer: coarse)');
    this.coarse = mq.matches;
    mq.addEventListener('change', () => { this.coarse = mq.matches; });
    const tall = matchMedia('(orientation: portrait)');
    this.upright = tall.matches;
    tall.addEventListener('change', () => { this.upright = tall.matches; this.askToTurn(); this.relayout(); this.flags(); });

    touchPrefs.on(() => this.applyPrefs());
    this.applyPrefs();
    // A saved tilt choice starts listening again where no permission is needed (everywhere but iOS); iOS asks again on the next press of the switch.
    if (touchPrefs.v.tilt) this.listenTilt();
  }

  // ── Preferences ────────────────────────────────────────────────────────────

  /** Put the saved choices on the glass: size, opacity, hand, hidden keys, moved keys. Cheap; runs on a change only. */
  private applyPrefs(): void {
    const p = touchPrefs.v, r = this.root;
    const ks = SCALE[p.size];
    const set = (k: string, v: string): void => { if (v) r.style.setProperty(k, v); else r.style.removeProperty(k); };
    // Normal leaves every variable unset, so the stylesheet's own values stand untouched.
    set('--ks', p.size === 'normal' ? '' : String(ks));
    set('--km', p.size === 'small' ? '0.8' : '');
    set('--ko', p.opacity < 1 ? String(p.opacity) : '');
    r.classList.toggle('lefty', p.left);
    r.classList.toggle('big', p.size === 'large');
    r.classList.toggle('custom', touchPrefs.custom);
    r.classList.toggle('tilt', p.tilt && this.tiltState === 'ready');
    if (p.few !== this.few) this.setFew(p.few);
    if (p.few) this.arrange();
    this.relayout();
    const moved = this.moved;
    for (const k of this.keys) {
      const inside = this.trayKeys.includes(k), kept = this.keeps(k.id);
      const says = p.few && k.few !== undefined && !(kept && OWN_PLACE.includes(k.id)) ? k.few : k.html;
      if (says !== k.says) { k.says = says; k.el.innerHTML = says; }
      // (Inside MORE it is fillTray that decides what is there.)
      const hidden = !inside && p.hide.includes(k.id);
      if (hidden !== k.el.classList.contains('hid')) {
        k.el.classList.toggle('hid', hidden);
        if (hidden) this.dropKey(k);
      }
      const o = inside && !kept ? undefined : moved[k.id];
      k.el.style.translate = o ? `${o[0]}px ${o[1]}px` : '';
    }
    if (p.tilt && this.tiltState === 'idle') this.listenTilt();
    if (!p.tilt && this.tiltWatch) this.stopTilt();
    if (!p.auto && this.autoGas) { this.autoGas = false; this.pedals(); }
    r.classList.toggle('auto', p.auto);
    this.flags();
  }

  // ── Few ────────────────────────────────────────────────────────────────────

  /** Change between Few and All. All puts every key back in its old order with its old words, so it is the old layout to the pixel. */
  private setFew(few: boolean): void {
    this.few = few;
    this.setTray(false);
    this.releaseAll();
    this.root.classList.toggle('few', few);
    document.body.classList.toggle('pc-few', few && this.shown);
    if (!few) {
      // The order on the page is the order they are drawn in: as they were made.
      for (const k of this.keys) if (k.html && k !== this.moreKey) { this.tray.before(k.el); k.el.classList.remove('kept', 'here'); }
      this.trayKeys = [];
      this.root.classList.remove('rider', 'nohand', 'turn'); this.rider = false; this.slim = false;
      this.turnT = 0; this.turnOn = false;
    }
    // "Drive me there" has a different rule in each: update() decides again.
    this.autoOn = false; this.autoKey.el.style.display = 'none';
  }

  /** What the page around the keys has to know. */
  private flags(): void {
    const on = this.few && this.shown, b = document.body.classList;
    // Left-handed, on foot with something to fire: the stack reaches the radar, so what the HUD keeps under it goes beside it (hud.css).
    b.toggle('pc-lowleft', on && touchPrefs.v.left && this.driving === true && !this.upright);
    b.toggle('pc-aside', on && touchPrefs.v.left && this.armed && !this.driving && !this.upright);
    b.toggle('pc-turn', on && this.turnOn);
  }

  /** The keys have moved, or there is more or less room: measure again, once, on the next frame. */
  private relayout(): void { this.stale = true; this.askStale = true; }

  /** Few: read the two empty boxes. Runs on the first frame of a new layout and not again until the next one. */
  private look(): void {
    this.stale = false;
    const a = this.at, r = this.room.getBoundingClientRect(), t = this.head.getBoundingClientRect();
    a.vw = this.root.clientWidth; a.vh = this.root.clientHeight;
    a.u = r.height || 62; a.em = t.height / 10 || 8.4;
    a.barL = r.left; a.barW = r.width; a.barB = a.vh - r.bottom;
    a.barH = Math.min(52, Math.max(48, a.u * 0.78));   // --bh in touchFew.css
    // On foot with something to fire MORE is on top of FIRE, as high as the notices: they move over.
    a.aside = this.armed && !this.driving && !touchPrefs.v.left && !this.upright ? Math.max(0, a.u * 1.6 + 10 - 58) : 0;
    a.topL = t.left; a.topW = Math.max(150, t.width - a.aside);
    a.rev++;
  }

  /** Few: the card that says the game is wider than it is tall, for a few seconds; it does not stay on the picture. */
  askToTurn(): void { this.turnT = this.few && this.upright ? TURN_S : 0; }

  /** Is this one of the keys she keeps on the glass, here and now? */
  private keeps(id: string): boolean { return touchPrefs.v.glass.includes(id) && !(id === 'hand' && this.slim); }

  /** Which small keys are inside MORE, and in what order: the ones kept on the glass first, so they sit right over MORE. Runs when a choice changes. */
  private arrange(): void {
    const kept = (id: string): boolean => this.keeps(id);
    const ids = TRAY.filter((id) => !(OWN_PLACE.includes(id) && kept(id))).sort((a, b) => Number(kept(b)) - Number(kept(a)));
    this.trayKeys = ids.map((id) => this.byId.get(id) as Key);
    this.trayKeys.forEach((k, i) => {
      if (this.tray.children[i] !== k.el) this.tray.insertBefore(k.el, this.tray.children[i] ?? null);
      k.el.classList.toggle('kept', kept(k.id));
    });
    for (const id of OWN_PLACE) if (kept(id)) {
      const el = (this.byId.get(id) as Key).el;
      if (el.parentElement === this.tray) this.tray.before(el);
      el.classList.remove('kept', 'here');
    }
    this.traySig = -1;
  }

  /** Is this key any use right now? */
  private wanted(id: string): boolean {
    if (touchPrefs.v.hide.includes(id) && this.game.todo.tutorial.wants !== id) return false;
    const car = this.driving === true && !this.rider;
    switch (id) {
      case 'horn': case 'radio': case 'hand': return car;
      case 'swap': return this.armed;
      case 'aim': return this.armed && !this.driving;
      case 'say': return this.sayOn;
      case 'snow': return this.offers.snow.on;
      case 'light': return this.offers.light.on;
      case 'auto2': return this.autoIn;
      case 'exit2': return car && !this.outOn;
      default: return true;
    }
  }

  /** Put into MORE what is wanted now. Not while it is open: nothing may move under a thumb. */
  private fillTray(): void {
    // At the wheel held sideways, three keys stand in the row next to MORE and the rest in the row over it: a fourth down there lay on the car's roof.
    const n0 = this.trayKeys.reduce((c, k) => c + Number(this.wanted(k.id)), 0), low = this.driving === true && n0 > 3 && n0 < 10;
    let n = 0;
    for (const k of this.trayKeys) {
      const here = this.wanted(k.id);
      if (here !== k.el.classList.contains('here')) { k.el.classList.toggle('here', here); if (!here) this.dropKey(k); }
      if (here) n++;
      k.el.classList.toggle('low1', low && here && n === 1);
      k.el.classList.toggle('low3', low && here && n === 3);
    }
    this.tray.classList.toggle('low', low);
    // (Left-handed that row starts at the edge, but not if a key kept on the glass would stand on the weapon slip there.)
    this.tray.classList.toggle('tuck', !(this.armed && this.trayKeys.some((k) => this.keeps(k.id))));
    this.tray.style.setProperty('--tl', String(Math.max(4, n - 3)));
    this.tray.style.setProperty('--tc', String(this.driving ? (n > 8 ? 5 : 4) : n > 6 && !this.armed ? 4 : 3));
    this.moreKey.el.classList.toggle('gone', n === 0);
  }

  private setTray(on: boolean): void {
    if (on === this.trayOpen) return;
    this.trayOpen = on; this.trayT = 0;
    this.root.classList.toggle('tray', on);
    document.body.classList.toggle('pc-tray', on);
    this.moreKey.el.classList.toggle('held', on);
    this.moreKey.el.setAttribute('aria-expanded', String(on));
  }

  /**
   * Few: something another part of the game lends a key for a while (a snowball to throw, a firework to light) goes inside MORE.
   * False in All, where that part shows the button it always had. Called every frame; it only does something on a change.
   */
  offer(id: 'snow' | 'light', on: boolean, press: () => void): boolean {
    if (!this.few) return false;
    const o = this.offers[id];
    o.press = press; o.on = on;
    return true;
  }

  /** The prompt's words, and a width that fits them: one line when they are short, else two about even. Runs when the words change. */
  private writeAsk(): void {
    this.askStale = false;
    const a = this.ask, boxed = a.act !== null, el = boxed ? this.useKey.el : this.plain;
    // (A dot between two facts stays at the end of the first line, never the start of the second.)
    const words = a.words.replace(/ · /g, '\u00a0· ');
    if (boxed) { (el.firstElementChild as HTMLElement).textContent = a.label; (el.lastElementChild as HTMLElement).textContent = words; } else el.textContent = words;
    if (!words) return;
    const e = measure(words), one = widthFor(e, 1), two = widthFor(e, 2);
    const edge = boxed ? Math.round(this.at.u * 0.9) + 26 : 24, room = this.at.barW - edge;
    const base = Math.min(18, Math.max(13, this.at.u * 0.23));
    let px = base, w = room, rows = 3;
    for (const k of [1, 0.93, 0.86]) {
      px = Math.max(12, base * k);
      if (one * px + 3 <= Math.min(room, base * 15)) { w = one * px + 3; rows = 1; break; }
      if (two * px + 4 <= room) { w = Math.max(two * px + 4, base * 8); rows = 2; break; }
    }
    // Too long for two lines at any size worth reading: a third, before a word of it is lost, in letters that keep the bar as high as it is.
    if (rows === 3) {
      const three = widthFor(e, 3);
      px = Math.max(12, Math.min(px, (this.at.barH - 7.5) / 3.42));
      while (px > 12 && three * px + 4 > room) px = Math.max(12, px - 0.5);
      w = Math.min(room, three * px + 4);
    }
    el.classList.toggle('three', rows === 3);
    el.style.setProperty('--uw', Math.min(this.at.barW, Math.ceil((w + edge) / 4) * 4) + 'px');
    el.style.setProperty('--uf', px.toFixed(1) + 'px');
  }

  /** Once a frame in Few. Every write is behind a comparison with what is already there. */
  private updateFew(dt: number, paused: boolean): void {
    const g = this.game, pl = g.player, driving = this.driving === true;
    const rider = pl.riding !== null;
    if (rider !== this.rider) {
      // Somebody else is driving: no pedals to press, only a way off.
      this.rider = rider;
      this.root.classList.toggle('rider', rider);
      this.releaseAll(false);
      this.relayout();
    }
    const slim = driving && !rider && pl.vehicle !== null && (isCycleKind(pl.vehicle.spec.kind) || isBoatKind(pl.vehicle.spec.kind));
    if (slim !== this.slim) {
      this.slim = slim;
      this.root.classList.toggle('nohand', slim);
      this.dropKey(this.byId.get('hand') as Key);
      this.applyPrefs();
    }
    // (Something said or announced up there comes first: the card waits, and its seconds with it.)
    const turn = this.turnT > 0 && !this.game.hud.topBusy;
    if (turn && !paused) this.turnT -= dt;
    if (turn !== this.turnOn) { this.turnOn = turn; this.root.classList.toggle('turn', turn); this.flags(); }
    if (this.stale) this.look();
    if (this.trayOpen) {
      let busy = false;
      for (const k of this.trayKeys) if (k.n > 0) { busy = true; break; }
      this.trayT = busy ? 0 : this.trayT + dt;
      if (paused || this.trayT > TRAY_S) this.setTray(false);
    }
    if (driving && !paused) {
      const v = pl.vehicle;
      const trouble = v === null || rider || v.sunk || v.health < BURNING;
      const want = trouble || Math.abs(pl.speed) * MPH <= OUT_MPH;
      if (want === this.outOn) this.outT = 0;
      // (A thumb already on it keeps it until it lifts.)
      else if (((this.outT += dt) >= OUT_S || trouble) && this.exitKey.n === 0) {
        this.outOn = want; this.outT = 0;
        this.exitKey.el.classList.toggle('gone', !want);
      }
    }
    const tour = g.todo.tutorial.wants;
    const sig = Number(driving) | Number(rider) << 1 | Number(this.armed) << 2 | Number(this.sayOn) << 3 | Number(this.outOn) << 4 | Number(this.autoIn) << 5
      | Number(this.offers.snow.on) << 6 | Number(this.offers.light.on) << 7 | (tour === 'photo' ? 1 : tour === 'radio' ? 2 : 0) << 8;
    if (sig !== this.traySig && !this.trayOpen) { this.traySig = sig; this.fillTray(); }
    const plain = !paused && this.ask.act === null && this.ask.words !== '';
    if (plain !== this.plainOn) { this.plainOn = plain; this.plain.classList.toggle('on', plain); }
    if (this.askStale && !paused) this.writeAsk();
  }

  private pedals(): void {
    // Auto-accelerate: with it on, an untouched gas is a held gas, and the brake takes it back (so a brake press stops the car and, held, reverses it).
    const g = this.autoGas && this.brake === 0 ? 1 : this.gas;
    this.game.input.setTouchPedals(g, this.brake);
  }

  // ── Tilt ───────────────────────────────────────────────────────────────────

  get tilt(): TiltState { return this.tiltState; }
  /** The wheel angle now, degrees clockwise from the calibrated hold (for the menu and tests), or null. */
  get tiltAngle(): number | null { return this.tiltRaw === null ? null : this.tiltRaw - this.tiltZero; }

  /**
   * Turn tilt steering on. Must be called from a press (iOS asks for motion permission only then). Resolves to the new state:
   * 'ready' (readings are coming in), 'denied' (iOS said no) or 'none' (this device has no sensor; the stick stays).
   */
  async enableTilt(): Promise<TiltState> {
    const DOE = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    if (!DOE) { this.tiltState = 'none'; return 'none'; }
    if (typeof DOE.requestPermission === 'function') {
      try {
        if ((await DOE.requestPermission()) !== 'granted') { this.tiltState = 'denied'; return 'denied'; }
      } catch { this.tiltState = 'denied'; return 'denied'; }
    }
    this.tiltRaw = null;
    this.listenTilt();
    this.tiltState = 'wait';
    // A phone with a sensor reports within a moment; a desktop sends one empty reading or none: say so and keep the stick.
    await new Promise<void>((res) => setTimeout(res, 900));
    if (this.tiltRaw === null && (this.tiltState as TiltState) === 'wait') this.tiltState = 'none';
    this.applyPrefs();
    return this.tiltState;
  }

  private onTilt = (e: DeviceOrientationEvent): void => {
    if (e.beta === null || e.gamma === null || e.beta === undefined || e.gamma === undefined) return;
    const a = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
    const w = wheelAngle(e.beta, e.gamma, a);
    if (w === null) return;
    if (this.tiltRaw === null) this.tiltZero = w;   // the first reading is her natural hold
    this.tiltRaw = w;
    if (this.tiltState === 'wait') { this.tiltState = 'ready'; this.applyPrefs(); }
  };

  private listenTilt(): void {
    if (this.tiltWatch) return;
    this.tiltWatch = 1;
    this.tiltState = 'wait';
    addEventListener('deviceorientation', this.onTilt);
  }

  private stopTilt(): void {
    removeEventListener('deviceorientation', this.onTilt);
    this.tiltWatch = 0; this.tiltState = 'idle'; this.tiltRaw = null; this.tiltOut = 0;
    this.stick.classList.remove('tilting');
    if (this.stickId < 0) { this.game.input.setTouchMove(0, 0); this.knob.style.transform = ''; }
    this.root.classList.remove('tilt');
  }

  /** Make the way the phone is held now the straight-ahead. */
  calibrate(): void { if (this.tiltRaw !== null) this.tiltZero = this.tiltRaw; }

  /** The tilt as steering, -1 to 1. */
  private tiltSteer(): number {
    if (this.tiltRaw === null) return 0;
    let d = this.tiltRaw - this.tiltZero;
    d = ((d + 540) % 360) - 180;
    const p = touchPrefs.v;
    const max = 38 / p.sens;                 // degrees of wheel turn for full lock
    const m = Math.abs(d);
    if (m <= p.dead) return 0;
    const t = Math.min(1, (m - p.dead) / Math.max(4, max - p.dead));
    return Math.sign(d) * t * (0.45 + 0.55 * t);
  }

  // ── Edit layout ────────────────────────────────────────────────────────────

  /** Let the player drag the keys to new places. The game runs on; the bar has Done and Reset layout. */
  beginEdit(): void {
    this.editing = true;
    this.editDrive = this.game.player.vehicle !== null;
    this.setTray(false);
    this.releaseAll();
    this.setEditClasses();
  }
  private endEdit(): void {
    this.editing = false;
    this.root.classList.remove('edit', 'armed');
    this.driving = null; this.armed = false;   // update() puts the real layout back
  }
  private setEditClasses(): void {
    const r = this.root;
    r.classList.add('edit', 'armed');
    r.classList.toggle('drive', this.editDrive);
    r.classList.toggle('foot', !this.editDrive);
    const vb = this.bar.querySelector('[data-e="view"]') as HTMLElement, vt = this.editDrive ? 'On foot' : 'In a car';
    if (vb.textContent !== vt) vb.textContent = vt;   // runs every frame in layout-edit mode: touch the DOM only on a change
  }
  private editBar(b: HTMLElement): void {
    const what = b.dataset.e;
    if (what === 'view') { this.editDrive = !this.editDrive; this.setEditClasses(); }
    else if (what === 'reset') touchPrefs.resetLayout();
    else if (what === 'done') this.endEdit();
  }

  private div(cls: string): HTMLElement {
    const el = this.root.appendChild(document.createElement('div'));
    el.className = cls;
    return el;
  }

  private key(cls: string, box: string, html: string, down: () => void, up: () => void, slide = false): Key {
    const el = this.div('t-key ' + cls);
    el.innerHTML = html;
    if (box) el.dataset.box = box;
    const k: Key = { el, id: '', html, says: html, n: 0, down, up, slide, l: 0, t: 0, r: 0, b: 0 };
    this.keys.push(k);
    this.byEl.set(el, k);
    return k;
  }

  // ── Pointers ───────────────────────────────────────────────────────────────

  private onDown(e: PointerEvent): void {
    if (!this.shown || this.ptrs.has(e.pointerId)) return;
    const target = e.target as Element;
    const keyEl = target.closest('.t-key');
    const key = keyEl ? this.byEl.get(keyEl) : undefined;
    let p: Ptr | null = null;
    if (this.editing) {
      // Arranging: a key is dragged, never pressed; the bar's buttons act at once.
      const btn = target.closest<HTMLElement>('.t-editbar button');
      if (btn) { this.editBar(btn); e.preventDefault(); return; }
      if (!key || key.id === 'pause') return;
      const o = this.moved[key.id] ?? [0, 0];
      p = { kind: 'drag', key, x: e.clientX, y: e.clientY, dx: o[0], dy: o[1] };
      this.ptrs.set(e.pointerId, p);
      try { (target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      e.preventDefault();
      return;
    }
    if (this.trayOpen) {
      if (this.tray.contains(target)) {
        this.trayT = 0;
        if (!key) { e.preventDefault(); return; }    // the gap between two keys
      } else if (key !== this.moreKey && target !== this.stickZone && !(key && DRIVES.has(key.id))) this.setTray(false);
    }
    if (key) {
      if (key.slide) this.measurePedals();
      p = { kind: 'key', key, slide: key.slide, x: e.clientX, y: e.clientY };
      const last = this.trayOpen && key.el.parentElement === this.tray && !AGAIN.has(key.id);
      this.press(key);
      if (last) this.setTray(false);
    } else if (target === this.stickZone) {
      // One stick, one thumb: a second finger in the zone is ignored.
      if (this.stickId < 0) { p = { kind: 'stick' }; this.stickStart(e); }
    } else if (target === this.lookZone) {
      p = { kind: 'look', x: e.clientX, y: e.clientY };
    }
    if (!p) return;
    this.ptrs.set(e.pointerId, p);
    // Capture keeps the moves coming when the finger wanders off the element;
    // preventDefault stops the browser inventing mouse events from the touch.
    try { (target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    e.preventDefault();
  }

  private onMove(e: PointerEvent): void {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    if (p.kind === 'drag') {
      const nx = p.dx + e.clientX - p.x, ny = p.dy + e.clientY - p.y;
      // Keep the key on the glass: it may not leave any edge.
      const r = p.key.el.getBoundingClientRect();
      const o = this.moved[p.key.id];
      const bx = r.left - (o?.[0] ?? 0), by = r.top - (o?.[1] ?? 0);   // where it sits with no offset
      const cx = Math.round(Math.min(innerWidth - r.width - bx - 4, Math.max(4 - bx, nx)));
      const cy = Math.round(Math.min(innerHeight - r.height - by - 4, Math.max(4 - by, ny)));
      this.moved[p.key.id] = [cx, cy];
      p.key.el.style.translate = `${cx}px ${cy}px`;
    } else if (p.kind === 'look') {
      this.game.input.addLook(e.clientX - p.x, e.clientY - p.y);
      p.x = e.clientX; p.y = e.clientY;
    } else if (p.kind === 'stick') {
      this.px = e.clientX; this.py = e.clientY;
      this.stickApply();
    } else if (p.key && p.key.look) {
      this.game.input.addLook(e.clientX - p.x, e.clientY - p.y);
      p.x = e.clientX; p.y = e.clientY;
    } else if (p.slide) {
      const cur = p.key;
      if (cur && this.inside(cur, e.clientX, e.clientY, SLOP)) return;
      let next: Key | null = null;
      for (const k of this.keys) if (k.slide && k !== cur && this.inside(k, e.clientX, e.clientY, 0)) { next = k; break; }
      if (next === cur) return;
      // Press the new pedal before letting go of the old, so sliding from gas
      // to brake never passes through a frame with neither.
      if (next) this.press(next);
      if (cur) this.release(cur);
      p.key = next;
    }
  }

  /** Where the player has put the keys of the layout in use. */
  private get moved(): Record<string, [number, number]> { return touchPrefs.v.few ? touchPrefs.v.moved : touchPrefs.v.layout; }

  private end(id: number): void {
    const p = this.ptrs.get(id);
    if (!p) return;
    this.ptrs.delete(id);
    if (p.kind === 'drag') touchPrefs.save();
    else if (p.kind === 'key') { if (p.key) this.release(p.key); }
    else if (p.kind === 'stick') this.stickEnd();
  }

  private press(k: Key): void {
    if (k.n++ === 0) { k.el.classList.add('on'); k.down(); }
  }
  private release(k: Key): void {
    if (k.n > 0 && --k.n === 0) { k.el.classList.remove('on'); k.up(); }
  }
  private drop(k: Key): void {
    if (k.n > 0) { k.n = 0; k.el.classList.remove('on'); k.up(); }
  }

  /** Pedal rectangles are read once per touch, not per move: layout reads are not free on a phone. */
  private measurePedals(): void {
    for (const k of this.keys) {
      if (!k.slide) continue;
      // (One put away inside a closed MORE is not there to slide onto.)
      if (!this.trayOpen && this.trayKeys.includes(k) && !k.el.classList.contains('kept')) { k.l = k.t = 1e6; k.r = k.b = -1e6; continue; }
      const r = k.el.getBoundingClientRect();
      k.l = r.left; k.t = r.top; k.r = r.right; k.b = r.bottom;
    }
  }
  private inside(k: Key, x: number, y: number, slop: number): boolean {
    return x >= k.l - slop && x <= k.r + slop && y >= k.t - slop && y <= k.b + slop;
  }

  // ── Stick ──────────────────────────────────────────────────────────────────

  private stickStart(e: PointerEvent): void {
    this.stickId = e.pointerId;
    this.radius = this.stick.offsetWidth / 2 || 50;
    this.px = e.clientX; this.py = e.clientY;
    // Keep the whole base on the glass even when the thumb lands in the corner.
    const r = this.radius + 4;
    this.ox = Math.min(Math.max(e.clientX, r), innerWidth - r);
    this.oy = Math.min(Math.max(e.clientY, r), innerHeight - r);
    this.stick.classList.add('live');
    this.stickApply();
  }

  private stickApply(): void {
    const R = this.radius;
    let dx = this.px - this.ox, dy = this.py - this.oy;
    let d = Math.hypot(dx, dy);
    if (d > R) {
      // Drag the base along behind the thumb: reversing direction then takes
      // one radius of travel, not however far the thumb had drifted.
      const k = (d - R) / d;
      this.ox += dx * k; this.oy += dy * k;
      dx -= dx * k; dy -= dy * k;
      d = R;
    }
    const input = this.game.input;
    let rim = false;
    if (this.driving) {
      // Steering reads sideways travel only, so a thumb resting high or low on the base still steers true.
      const m = Math.abs(dx) / R;
      const t = m <= DEAD ? 0 : (m - DEAD) / (1 - DEAD);
      // Soft around the middle: small corrections at speed matter more than full lock.
      input.setTouchMove(Math.sign(dx) * t * (0.45 + 0.55 * t), 0);
    } else {
      const m = d / R;
      const t = m <= DEAD ? 0 : (m - DEAD) / (1 - DEAD);
      const out = d > 0 ? t * (0.4 + 0.6 * t) / d : 0;
      // Screen up is forward.
      input.setTouchMove(dx * out, -dy * out);
      rim = m >= (this.sprinting ? RIM_OFF : RIM_ON);
    }
    this.setSprint(rim);
    const s = this.stick.style;
    s.left = this.ox + 'px'; s.top = this.oy + 'px';
    this.knob.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`;
  }

  private setAim(on: boolean): void {
    if (on === this.aimOn) return;
    this.aimOn = on;
    this.aimKey.el.classList.toggle('held', on);
    if (on) this.game.input.touchDown('aim'); else this.game.input.touchUp('aim');
  }

  private setSprint(on: boolean): void {
    if (on === this.sprinting) return;
    this.sprinting = on;
    this.stick.classList.toggle('rim', on);
    if (on) this.game.input.touchDown('sprint'); else this.game.input.touchUp('sprint');
  }

  private stickEnd(): void {
    this.stickId = -1;
    this.setSprint(false);
    this.game.input.setTouchMove(0, 0);
    this.stick.classList.remove('live');
    const s = this.stick.style;
    s.left = ''; s.top = '';
    this.knob.style.transform = '';
  }

  // ── Releasing ──────────────────────────────────────────────────────────────

  /** Let go of every key. `hard` also drops the stick and look fingers (focus lost, controls hidden). */
  private releaseAll(hard = true): void {
    for (const k of this.keys) this.drop(k);
    this.gas = 0; this.brake = 0;
    this.pedals();
    if (hard) {
      this.ptrs.clear();
      if (this.stickId >= 0 || this.sprinting) this.stickEnd();
      return;
    }
    for (const [id, p] of this.ptrs) if (p.kind === 'key') this.ptrs.delete(id);
    if (this.stickId >= 0) {
      // The thumb that ran to the car is still down. Re-centre the stick under
      // it instead of making it lift: the old push must not become steering.
      const r = this.radius + 4;
      this.ox = Math.min(Math.max(this.px, r), innerWidth - r);
      this.oy = Math.min(Math.max(this.py, r), innerHeight - r);
      this.stickApply();
    }
  }

  // ── Per frame ──────────────────────────────────────────────────────────────

  update(dt: number): void {
    const g = this.game;
    const st = g.state;
    const show = (this.coarse || g.input.touch) && (st === 'play' || st === 'paused');
    if (show !== this.shown) {
      this.shown = show;
      this.root.classList.toggle('show', show);
      document.body.classList.toggle('pc-few', show && this.few);
      if (show) this.askToTurn(); else { this.turnT = 0; this.turnOn = false; this.root.classList.remove('turn'); }
      this.flags();
      if (!show) { this.releaseAll(); this.setAim(false); this.setTray(false); }
    }
    // How much of the bottom of the picture the prompt's bar has: the camera keeps what she drives above it (core/camera.ts).
    const clear = show && this.few && this.at.rev > 0 ? (this.at.barB + this.at.barH + 6) / this.at.vh : 0;
    if (g.cam.clear !== clear) g.cam.clear = clear;
    if (!show) return;

    const paused = st === 'paused';
    if (paused !== this.paused) {
      this.paused = paused;
      this.root.classList.toggle('paused', paused);
      // The press that paused has already been read; nothing may stay held under the menu.
      if (paused) this.releaseAll();
    }

    const player = g.player;
    if (this.editing) { this.setEditClasses(); return; }
    const driving = player.seated !== null;
    if (driving !== this.driving) {
      this.driving = driving;
      this.root.classList.toggle('drive', driving);
      this.root.classList.toggle('foot', !driving);
      this.releaseAll(false);
      this.setTray(false);
      this.relayout(); this.flags();
      this.outT = OUT_S;   // EXIT is right from the first frame, not half a second in
    }

    // The weapon keys are on the glass once she owns anything beyond her hands.
    const own = player.weapons.owned;
    // (Kid-friendly mode, core/kid.ts: nothing to fire, so no FIRE, AIM or SWAP.)
    const armed = !kid.on && own.some((o, i) => i > 0 && o);
    if (armed !== this.armed) {
      this.armed = armed;
      this.root.classList.toggle('armed', armed);
      this.relayout(); this.flags();
    }
    if (this.aimOn && (!armed || driving || paused || !player.canFight)) this.setAim(false);
    this.updateDriveAids(driving, paused);
    const line = g.hud.promptLine;
    if (line !== this.askLine) { this.askLine = line; this.ask = line === null ? NO_ASK : readPrompt(line); this.askStale = true; }
    // (In Few the bar that says "Board the ferry" is that key already.)
    const near = !driving && (player.nearVehicle !== null || player.rideNear !== null) && !(this.few && this.ask.act === 'enter');
    if (near !== this.near) {
      this.near = near;
      this.getIn.el.classList.toggle('gone', !near);
      if (!near) this.dropKey(this.getIn);
    }
    const route = driving && g.todo.autopilot.offer;
    // (Few: with something else in the top middle, or the card about turning the phone, it waits, and so does its time.)
    const wait = this.few && (g.hud.topBusy || this.turnOn);
    if (route) { this.autoGap = 0; if (!wait) this.autoT += dt; } else if ((this.autoGap += dt) > 5) this.autoT = 0;
    this.autoIn = route && this.autoT >= AUTO_S;
    const auto = route && !paused && !wait && !(this.few && this.autoIn);
    if (auto !== this.autoOn) {
      this.autoOn = auto;
      this.autoKey.el.style.display = auto ? '' : 'none';
      if (!auto) this.dropKey(this.autoKey);
    }
    const talk = !paused && g.net.canSay;
    if (talk !== this.sayOn) {
      this.sayOn = talk;
      this.sayKey.el.classList.toggle('gone', !talk);
      if (!talk) this.dropKey(this.sayKey);
    }
    const using = !paused && this.ask.act !== null;
    if (using !== this.using) {
      this.using = using;
      this.useKey.el.classList.toggle('gone', !using);
      if (!using) this.dropKey(this.useKey);
    }
    if (this.few) this.updateFew(dt, paused);
  }

  /** Auto-accelerate and tilt steering, once a frame. Both are about the wheel of a car she is driving; neither runs under the menu. */
  private updateDriveAids(driving: boolean, paused: boolean): void {
    const g = this.game, p = touchPrefs.v, v = g.player.vehicle;
    // Cars only. A boat would sail off the dock, a bike or scooter has no brake to hold, a train is a train: gas by thumb there.
    const car = driving && v !== null && v.driver === 'player' && !v.sunk && !isBoatKind(v.spec.kind) && !isCycleKind(v.spec.kind) && v.spec.kind !== 'train';
    // Autopilot ends at the first pedal or wheel input, so the aids stand aside while it drives.
    const ap = g.todo.autopilot.active;
    const auto = p.auto && car && !paused && !ap;
    if (auto !== this.autoGas) { this.autoGas = auto; this.root.classList.toggle('autogas', auto); this.pedals(); }
    const tilting = p.tilt && this.tiltState === 'ready' && car && !paused && !ap;
    if (tilting) {
      this.tiltOut = this.tiltSteer();
      // A thumb on the stick steers instead; lift it and the tilt takes the wheel back.
      if (this.stickId < 0) {
        g.input.setTouchMove(this.tiltOut, 0);
        this.knob.style.transform = `translate(${(this.tiltOut * this.stickW() * 0.32).toFixed(1)}px,0)`;
      }
      this.stick.classList.add('tilting');
    } else if (this.stick.classList.contains('tilting')) {
      this.stick.classList.remove('tilting');
      this.tiltOut = 0;
      if (this.stickId < 0) { g.input.setTouchMove(0, 0); this.knob.style.transform = ''; }
    }
  }

  /** Release one key and forget the fingers on it (it has just left the screen). */
  private dropKey(k: Key): void {
    this.drop(k);
    for (const [id, p] of this.ptrs) if (p.kind === 'key' && p.key === k) this.ptrs.delete(id);
  }
}
