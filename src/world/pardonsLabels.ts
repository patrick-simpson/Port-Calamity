// The printing at Pardon's: every label, carton, bag, blister card, shirt, rug, bolt of cloth and sale sign in the store, drawn on
// two canvases when the store is stocked. Invented brands only. Nothing is downloaded for it.
//
// Each sheet is 2048 square (1024 on phones): 16 x 16 units of 128 px. A cell is any rectangle of units; how each kind is laid out
// inside its cell is in pardonsGoods.ts, with the shapes that wear them.
//   sheet a   what is eaten or washed with (grocery, health and beauty)
//   sheet b   the rest of the store: cartons, tools, pots, cloth, rugs, signs

import type { Slices } from '../core/slices';
import { BOLT, BOX, CAN, CLOTH, ROLL, type Rect } from './pardonsGoods';

const U = 128, N = 16;
type C2 = CanvasRenderingContext2D;

function rnd(seed: number): () => number { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ── Names ─────────────────────────────────────────────────────────────────────
const FOOD = ['Larder Lane', 'Granny Pratt', 'Oaten Hill', 'Ruddy Hen', 'Pip & Dot', 'Wick & Barley', 'Hob Kettle', 'Tansy Field', 'Old Ledger', 'Second Crop', 'Crunchwell', 'Low Shelf'];
const CARE = ['Puritee', 'Fennimoss', 'Dermaplain', 'Mintly', 'Soapstone & Co', 'Glimmeroot', 'Plain Lather'];
const TOOL = ['Ironwick', 'Boltley', 'Stoutline', 'Torq & Son', 'Gripwright'];
const HOME = ['Kitchenry', 'Dwellwell', 'Cupboard Co', 'Hearthly'];
const DEPT_SIGNS = ['GROCERY', 'HEALTH & BEAUTY', 'HOUSEWARES', 'HARDWARE', 'CLOTHING', 'FABRIC', 'FURNITURE', 'FLOORING & RUGS'];
/** The price, the line over it, the line under it. */
const SALE: [string, string, string][] = [
  ['4.99', 'TRUCKLOAD BUY', 'Compare at 12.00'], ['1.29', 'DENTED, NOT DAMAGED', 'Compare at 2.79'], ['19.99', 'ONE TRUCK ONLY', 'Compare at 49.00'], ['40% OFF', 'ALL RUGS', 'Ticketed price'],
  ['2.00 yd', 'FABRIC', 'Off the bolt'], ['7.99', 'JUST IN', 'Compare at 15.00'], ['AS IS', 'FLOOR MODEL', 'All sales final'], ['299', 'SOFA', 'You haul it'],
  ['99\u00a2', 'LIMIT 6', 'Compare at 1.89'], ['3.49', 'ODD LOT', 'Compare at 8.00'], ['5.00 ea', 'ANY SHIRT', 'Mix and match'], ['149', 'QUEEN SET', 'Still in the plastic'],
];
/** Which of them hangs where. */
export const SIGN = { shelf: [0, 1, 2, 5, 8, 9], rugs: 3, fabric: 4, asis: 6, sofa: 7, shirts: 10, bed: 11 };

const HEAD = '"Arial Black", "Helvetica Neue", Arial, sans-serif', SANS = 'Arial, "Helvetica Neue", sans-serif', SERIF = 'Georgia, "Times New Roman", serif';
const HAND = '"Segoe Print", "Bradley Hand", "Marker Felt", "Comic Sans MS", cursive';
export const FONT = { HEAD, SANS, SERIF, HAND };

/** Print colours as they come off a pallet: [ground, second colour, paper, ink]. */
const INK: [string, string, string, string][] = [
  ['#d9ccae', '#7a4a2a', '#efe6d0', '#3b2618'], ['#46566b', '#c2a468', '#e9e2d0', '#2b384c'], ['#4c6653', '#c2a25a', '#ebe5d2', '#26392c'], ['#92483a', '#e0cfa6', '#efe5cf', '#4a1c14'],
  ['#bd9440', '#5a3820', '#f0e6cc', '#47301a'], ['#6c8494', '#8e3c30', '#ebe8de', '#2c3d4a'], ['#e4dfd1', '#39604a', '#f5f1e6', '#2a4636'], ['#e6e1d6', '#93392f', '#f7f3ea', '#5a221b'],
  ['#6a4a40', '#d0b071', '#ece2d2', '#432c26'], ['#47696b', '#d9b777', '#ebe6d8', '#213e40'], ['#a8623a', '#ecdcb8', '#f1e7d2', '#54301a'], ['#dcd6c6', '#3a4f70', '#f2eee3', '#2a3a55'],
];
/** The ones with a pale ground. */
const PALE = new Set([0, 6, 7, 11]);

// ── Drawing helpers ───────────────────────────────────────────────────────────
export class Pen {
  constructor(readonly c: C2, readonly r: () => number) {}
  pick<T>(a: readonly T[]): T { return a[Math.floor(this.r() * a.length)]; }
  rect(x: number, y: number, w: number, h: number, f: string | CanvasGradient): void { this.c.fillStyle = f; this.c.fillRect(x, y, w, h); }
  grad(x0: number, y0: number, x1: number, y1: number, ...s: [number, string][]): CanvasGradient { const g = this.c.createLinearGradient(x0, y0, x1, y1); for (const [t, k] of s) g.addColorStop(t, k); return g; }
  oval(x: number, y: number, rx: number, ry: number, f: string | CanvasGradient, a = 0): void { const c = this.c; c.fillStyle = f; c.beginPath(); c.ellipse(x, y, rx, ry, a, 0, 7); c.fill(); }
  /** A lit ball: highlight up and to the left. */
  ball(x: number, y: number, rx: number, lit: string, mid: string, dark: string, ry = rx, a = 0): void {
    const c = this.c; c.save(); c.translate(x, y); c.rotate(a); c.scale(1, ry / rx);
    const g = c.createRadialGradient(-rx * 0.35, -rx * 0.4, rx * 0.05, 0, 0, rx);
    g.addColorStop(0, lit); g.addColorStop(0.45, mid); g.addColorStop(1, dark); c.fillStyle = g; c.beginPath(); c.arc(0, 0, rx, 0, 7); c.fill(); c.restore();
  }
  text(s: string, x: number, y: number, size: number, col: string, font = SANS, maxW = 1e9, weight = 400, align: CanvasTextAlign = 'center'): void {
    const c = this.c; c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col;
    const w = c.measureText(s).width;
    if (w <= maxW) { c.fillText(s, x, y); return; }
    c.save(); c.translate(x, y); c.scale(maxW / w, Math.max(maxW / w, 0.82)); c.fillText(s, 0, 0); c.restore();
  }
  /** Small print: lines of words too small to read. */
  print(x: number, y: number, w: number, lines: number, lh: number, col: string, a = 0.6): void {
    const c = this.c; c.globalAlpha = a; c.fillStyle = col;
    for (let j = 0; j < lines; j++) { let u = 0; const end = j === lines - 1 ? w * 0.6 : w; while (u < end - 2) { const l = Math.min(end - u, 2 + this.r() * 7); c.fillRect(x + u, y + j * lh, l, Math.max(1, lh * 0.45)); u += l + 1.5; } }
    c.globalAlpha = 1;
  }
  barcode(x: number, y: number, w: number, h: number): void {
    this.rect(x, y, w, h, '#f4f2ec'); let u = 2;
    while (u < w - 3) { const l = 0.7 + this.r() * 1.6; this.rect(x + u, y + 2, l, h - 6, '#1d1c1a'); u += l + 0.8 + this.r() * 1.3; }
    this.rect(x + 4, y + h - 3, w - 8, 1.4, 'rgba(30,28,26,0.6)');
  }
  /** The panel nobody reads. */
  facts(x: number, y: number, w: number, h: number): void {
    const c = this.c; this.rect(x, y, w, h, '#f3f0e8'); c.strokeStyle = '#26241f'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    this.text('Nutrition', x + w / 2, y + 6, 7, '#26241f', SANS, w - 4, 700); this.rect(x + 2, y + 11, w - 4, 2, '#26241f');
    for (let q = y + 16; q < y + h - 3; q += 4) { this.rect(x + 3, q, w * (0.3 + this.r() * 0.25), 1.6, 'rgba(38,36,31,0.75)'); this.rect(x + w - 9, q, 6, 1.6, 'rgba(38,36,31,0.75)'); }
  }
  grain(W: number, H: number, n: number, a: number, s = 1.6): void { const c = this.c; for (let k = 0; k < n; k++) { c.fillStyle = `rgba(${this.r() < 0.5 ? '20,16,10' : '255,250,240'},${a})`; c.fillRect(this.r() * W, this.r() * H, s * (0.5 + this.r()), s * (0.5 + this.r())); } }
  /** Card once it is folded and handled: light along the folds, a little grey at the corners, the sheen of the coating. */
  worn(W: number, H: number, a = 1): void {
    const c = this.c;
    this.rect(0, 0, W, H, this.grad(0, 0, W * 0.5, H, [0, `rgba(255,255,255,${0.12 * a})`], [0.4, 'rgba(255,255,255,0)'], [1, `rgba(20,14,8,${0.16 * a})`]));
    c.strokeStyle = `rgba(255,252,244,${0.4 * a})`; c.lineWidth = 1.4; c.strokeRect(0.7, 0.7, W - 1.4, H - 1.4);
    for (let k = 0; k < 5; k++) { const t = this.r(); this.rect(this.r() < 0.5 ? 0 : W - 2, t * H, 2, 2 + this.r() * 7, `rgba(240,234,220,${0.5 * a})`); }
  }
}

/** What is pictured on a label, w wide, centred on (x, y). */
type Food = 'flakes' | 'rings' | 'puffs' | 'oats' | 'elbows' | 'spaghetti' | 'cracker' | 'cookie' | 'rice' | 'pancake' | 'beans' | 'corn' | 'peas' | 'tomato' | 'peach' | 'fish' | 'soup' | 'beets' | 'greenbeans' | 'chips' | 'pretzel' | 'popcorn' | 'curls' | 'rounds' | 'pickle' | 'jam' | 'coffee' | 'apple';
function food(p: Pen, what: Food, x: number, y: number, w: number): void {
  const { c, r } = p, S = w / 100;
  const bowl = (fill: string, dark: string): void => {
    p.oval(x, y + 26 * S, 40 * S, 7 * S, 'rgba(30,20,10,0.28)');
    c.beginPath(); c.moveTo(x - 46 * S, y - 4 * S); c.bezierCurveTo(x - 42 * S, y + 34 * S, x + 42 * S, y + 34 * S, x + 46 * S, y - 4 * S); c.closePath();
    c.fillStyle = p.grad(x - 46 * S, 0, x + 46 * S, 0, [0, '#cfcabf'], [0.3, '#f6f3ec'], [0.7, '#e4dfd4'], [1, '#a8a296']); c.fill();
    p.oval(x, y - 4 * S, 46 * S, 13 * S, '#efebe2'); p.oval(x, y - 3.5 * S, 42 * S, 11 * S, dark); p.oval(x, y - 3 * S, 40 * S, 10 * S, fill);
  };
  /** Scatter n things in a low heap w units wide. */
  const heap = (n: number, hw: number, hh: number, one: (px: number, py: number, k: number) => void): void => {
    for (let k = 0; k < n; k++) { const t = k / n, a = r() * 6.28, d = Math.sqrt(r()); one(x + Math.cos(a) * d * hw * S, y + (Math.sin(a) * d * hh - (1 - d) * hh * 0.5 + (t - 0.5) * 5) * S, k); }
  };
  switch (what) {
    case 'flakes': bowl('#efe3c6', '#c9b48a'); heap(46, 37, 9, (a, b) => { const s = (4 + r() * 4) * S; p.ball(a, b - 4 * S, s, '#f0c476', '#cf8f3c', '#8a5420', s * 0.6, r() * 3); }); break;
    case 'rings': bowl('#efe3c6', '#c9b48a'); heap(34, 36, 8, (a, b) => { const s = 5 * S; p.ball(a, b - 4 * S, s, '#ecc58a', '#c08a48', '#84541f', s * 0.75, r()); p.oval(a, b - 4 * S, s * 0.35, s * 0.25, '#6b4218'); }); break;
    case 'puffs': bowl('#efe3c6', '#c9b48a'); heap(48, 37, 9, (a, b) => p.ball(a, b - 4 * S, 4.2 * S, '#f4dfae', '#d9b064', '#96702e')); break;
    case 'oats': bowl('#d9c39a', '#a88e62'); heap(90, 37, 8, (a, b) => p.ball(a, b - 3 * S, 3.4 * S, '#f1e2c0', '#d8bf8e', '#a5875a', 2 * S, r() * 3)); for (let k = 0; k < 7; k++) p.ball(x + (r() - 0.5) * 30 * S, y - 7 * S + (r() - 0.5) * 8 * S, 3.6 * S, '#6d78a0', '#3b4470', '#1f2444'); break;
    case 'elbows': heap(44, 44, 20, (a, b) => { c.strokeStyle = '#a87a2c'; c.lineWidth = 6.5 * S; c.lineCap = 'round'; const q = r() * 6; c.beginPath(); c.arc(a, b, 6 * S, q, q + 2.6); c.stroke(); c.strokeStyle = '#e8c06a'; c.lineWidth = 4.5 * S; c.stroke(); c.strokeStyle = 'rgba(255,240,200,0.6)'; c.lineWidth = 1.4 * S; c.stroke(); }); break;
    case 'spaghetti': for (let k = 0; k < 46; k++) { const a = k / 45 - 0.5; c.strokeStyle = ['#e3bb66', '#d3a64e', '#edcc80', '#b98c3a'][k % 4]; c.lineWidth = 2 * S; c.beginPath(); c.moveTo(x + a * 34 * S, y - 40 * S); c.bezierCurveTo(x + a * 10 * S, y - 5 * S, x + a * 10 * S, y + 5 * S, x + a * 60 * S, y + 38 * S); c.stroke(); } p.rect(x - 9 * S, y - 5 * S, 18 * S, 8 * S, '#9b3a2c'); break;
    case 'cracker': for (let k = 0; k < 5; k++) { c.save(); c.translate(x + (k - 2) * 17 * S, y + (k % 2 ? 5 : -4) * S); c.rotate((r() - 0.5) * 0.7); const s = 32 * S; p.rect(-s / 2 + 2 * S, -s / 2 + 3 * S, s, s, 'rgba(40,24,8,0.3)'); p.rect(-s / 2, -s / 2, s, s, p.grad(-s / 2, -s / 2, s / 2, s / 2, [0, '#ecca86'], [1, '#c08c44'])); for (let i = 0; i < 9; i++) p.oval((i % 3 - 1) * s * 0.28, (Math.floor(i / 3) - 1) * s * 0.28, 1.4 * S, 1.4 * S, '#8a5c24'); c.restore(); } break;
    case 'cookie': for (const [a, b, s] of [[-20, 6, 24], [22, 8, 23], [0, -8, 26]]) { p.oval(x + (a + 2) * S, y + (b + 5) * S, s * S, s * 0.8 * S, 'rgba(40,24,8,0.3)'); p.ball(x + a * S, y + b * S, s * S, '#e6bd80', '#bf8644', '#7e4f20', s * 0.82 * S); for (let k = 0; k < 8; k++) { const q = r() * 6, d = r() * s * 0.65; p.ball(x + (a + Math.cos(q) * d) * S, y + (b + Math.sin(q) * d * 0.8) * S, 3.2 * S, '#6b4326', '#452814', '#26140a'); } } break;
    case 'rice': bowl('#ece6d6', '#bdb49e'); heap(150, 36, 9, (a, b) => p.oval(a, b - 5 * S, 3 * S, 1.2 * S, r() < 0.5 ? '#fbf8ef' : '#d6cfbd', r() * 3)); break;
    case 'pancake': for (let k = 3; k >= 0; k--) { p.oval(x, y + (k * 8 - 4) * S, 40 * S, 13 * S, '#8f5a26'); p.oval(x, y + (k * 8 - 8) * S, 40 * S, 13 * S, p.grad(x - 40 * S, 0, x + 40 * S, 0, [0, '#c98a42'], [0.4, '#dfa75c'], [1, '#a86c2e'])); } p.rect(x - 8 * S, y - 16 * S, 15 * S, 8 * S, '#f3dc8c'); p.oval(x + 20 * S, y - 3 * S, 14 * S, 6 * S, 'rgba(100,44,10,0.55)'); break;
    case 'beans': heap(46, 40, 17, (a, b) => p.ball(a, b, 7 * S, '#cc7c4e', '#8c4022', '#4e1e0e', 4.6 * S, r() * 3)); break;
    case 'corn': heap(80, 40, 17, (a, b) => p.ball(a, b, 4.6 * S, '#fbe9a0', '#e3b83c', '#a4761a', 3.8 * S, r() * 3)); break;
    case 'peas': heap(66, 40, 17, (a, b) => p.ball(a, b, 5 * S, '#b9cc84', '#7b9646', '#46602a')); break;
    case 'greenbeans': for (let k = 0; k < 24; k++) { const a = x + (r() - 0.5) * 60 * S, b = y + (r() - 0.5) * 34 * S, q = (r() - 0.5) * 1.2; p.ball(a, b, 15 * S, '#a4ba70', '#66843c', '#3a5222', 3.4 * S, q); } break;
    case 'tomato': for (const [a, b, s] of [[-22, 5, 20], [22, 6, 19], [0, -4, 23]]) { p.ball(x + a * S, y + b * S, s * S, '#ec8a66', '#b93a26', '#661610', s * 0.88 * S); for (let k = 0; k < 5; k++) p.oval(x + (a + Math.cos(k * 1.26) * 5) * S, y + (b - s * 0.7 + Math.sin(k * 1.26) * 2) * S, 5 * S, 1.6 * S, '#4c6a30', k * 1.26); } break;
    case 'peach': for (const [a, b, s] of [[-20, 6, 21], [20, 6, 21], [0, -5, 22]]) { p.ball(x + a * S, y + b * S, s * S, '#f9d38c', '#e39a48', '#a4501f'); c.strokeStyle = 'rgba(140,60,20,0.5)'; c.lineWidth = 1.2 * S; c.beginPath(); c.arc(x + (a - s * 0.9) * S, y + b * S, s * S, -0.7, 0.7); c.stroke(); } break;
    case 'apple': for (const [a, s, l, m, d] of [[-20, 21, '#e89a74', '#a83a2a', '#5a1812'], [20, 21, '#dbcf86', '#a3a045', '#5f6426']] as const) { p.ball(x + a * S, y, s * S, l, m, d, s * 0.95 * S); p.rect(x + (a - 1) * S, y - 28 * S, 2 * S, 9 * S, '#4a3018'); } break;
    case 'fish': p.ball(x - 5 * S, y, 34 * S, '#cfd8dc', '#7e929c', '#3b4d58', 13 * S); c.fillStyle = '#5c727e'; c.beginPath(); c.moveTo(x + 24 * S, y); c.lineTo(x + 44 * S, y - 13 * S); c.lineTo(x + 38 * S, y); c.lineTo(x + 44 * S, y + 13 * S); c.closePath(); c.fill(); p.oval(x - 26 * S, y - 3 * S, 2.4 * S, 2.4 * S, '#141c20'); c.strokeStyle = 'rgba(40,60,70,0.6)'; c.lineWidth = 1.2 * S; c.beginPath(); c.arc(x - 24 * S, y, 9 * S, -1, 1); c.stroke(); break;
    case 'soup': bowl('#b9542c', '#7a2f16'); for (let k = 0; k < 16; k++) p.ball(x + (r() - 0.5) * 66 * S, y + (-3 + (r() - 0.5) * 11) * S, (2.4 + r() * 2) * S, ['#e8b45a', '#a9b768', '#e8dcb8'][k % 3], ['#c5822e', '#6d8238', '#cdb98a'][k % 3], '#6a3a14'); break;
    case 'beets': heap(24, 38, 15, (a, b) => p.ball(a, b, 9 * S, '#a86268', '#743038', '#40161c', 7 * S)); break;
    case 'pickle': for (let k = 0; k < 7; k++) p.ball(x + (k - 3) * 12 * S, y + (r() - 0.5) * 8 * S, 27 * S, '#b2b86a', '#747f36', '#3e4a1c', 6.4 * S, 1.57 + (r() - 0.5) * 0.3); break;
    case 'jam': for (let k = 0; k < 9; k++) p.ball(x + (r() - 0.5) * 60 * S, y + (r() - 0.5) * 26 * S, 9 * S, '#c8766e', '#923834', '#4e1816'); break;
    case 'coffee': heap(44, 40, 17, (a, b) => { const q = r() * 3; p.ball(a, b, 6.4 * S, '#8a6242', '#55351f', '#2a170c', 4.4 * S, q); c.save(); c.translate(a, b); c.rotate(q); p.rect(-5 * S, -0.5 * S, 10 * S, 1 * S, '#22120a'); c.restore(); }); break;
    case 'chips': heap(20, 40, 21, (a, b) => { const q = r() * 3, s = (12 + r() * 5) * S; p.oval(a + 1.5 * S, b + 2.5 * S, s, s * 0.62, 'rgba(60,34,8,0.35)', q); p.ball(a, b, s, '#f6dd96', '#e0b352', '#ad7a28', s * 0.62, q); }); break;
    case 'rounds': heap(14, 38, 20, (a, b) => { const s = 15 * S; c.save(); c.translate(a, b); c.rotate(r() * 3); c.fillStyle = p.grad(-s, -s, s, s, [0, '#efcf84'], [1, '#b98a3c']); c.beginPath(); c.moveTo(0, -s); c.lineTo(s * 0.95, s * 0.6); c.lineTo(-s * 0.95, s * 0.6); c.closePath(); c.fill(); for (let k = 0; k < 4; k++) p.oval((r() - 0.5) * s, (r() - 0.2) * s * 0.7, 1.2 * S, 1.2 * S, '#7c5218'); c.restore(); }); break;
    case 'pretzel': for (const [a, b] of [[-23, 6], [23, 6], [0, -10]]) for (const [k, l] of [['#6e3c16', 9], ['#b06c2c', 6.5], ['rgba(238,190,120,0.7)', 2]] as const) { c.strokeStyle = k; c.lineWidth = l * S; c.lineCap = 'round'; c.beginPath(); c.moveTo(x + (a - 12) * S, y + (b + 12) * S); c.bezierCurveTo(x + (a + 26) * S, y + (b - 22) * S, x + (a + 2) * S, y + (b - 24) * S, x + a * S, y + (b - 6) * S); c.bezierCurveTo(x + (a - 2) * S, y + (b - 24) * S, x + (a - 26) * S, y + (b - 22) * S, x + (a + 12) * S, y + (b + 12) * S); c.stroke(); } break;
    case 'popcorn': heap(46, 40, 20, (a, b) => { for (let k = 0; k < 3; k++) p.ball(a + (r() - 0.5) * 8 * S, b + (r() - 0.5) * 8 * S, 5.4 * S, '#fffdf2', '#f0e2b4', '#c4a662'); }); break;
    case 'curls': heap(34, 40, 19, (a, b) => { const q = r() * 6; c.lineCap = 'round'; for (const [k, l] of [['#9a5414', 9], ['#d98a2c', 7], ['rgba(250,208,130,0.8)', 2.4]] as const) { c.strokeStyle = k; c.lineWidth = l * S; c.beginPath(); c.arc(a, b, 8 * S, q, q + 2); c.stroke(); } }); break;
  }
}

/** What is pictured on a carton or a hardware card, about w wide, centred on (x, y). */
type Thing = 'pan' | 'lamp' | 'mugs' | 'bins' | 'plates' | 'toaster' | 'kettle' | 'clock' | 'screwdriver' | 'tape' | 'hooks' | 'bits' | 'padlock' | 'pliers' | 'hinge' | 'brush' | 'bulb' | 'wrench' | 'drill' | 'saw' | 'plug' | 'keys';
function thing(p: Pen, what: Thing, x: number, y: number, w: number): void {
  const { c } = p, S = w / 100;
  const steel = (x0: number, x1: number): CanvasGradient => p.grad(x + x0 * S, 0, x + x1 * S, 0, [0, '#5e6469'], [0.25, '#d9dde0'], [0.5, '#9aa1a6'], [0.8, '#c9ced2'], [1, '#4b5054']);
  const tint = (a: string, b: string, d: string, x0: number, x1: number): CanvasGradient => p.grad(x + x0 * S, 0, x + x1 * S, 0, [0, d], [0.3, a], [0.6, b], [1, d]);
  const R = (a: number, b: number, l: number, h: number, f: string | CanvasGradient, q = 3): void => { c.fillStyle = f; c.beginPath(); c.roundRect(x + a * S, y + b * S, l * S, h * S, q * S); c.fill(); };
  const O = (a: number, b: number, rx: number, ry: number, f: string | CanvasGradient): void => p.oval(x + a * S, y + b * S, rx * S, ry * S, f);
  const L = (pts: number[], lw: number, k: string | CanvasGradient): void => { c.strokeStyle = k; c.lineWidth = lw * S; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(x + pts[i] * S, y + pts[i + 1] * S); c.stroke(); };
  const tilt = (a: number, fn: () => void): void => { c.save(); c.translate(x, y); c.rotate(a); c.translate(-x, -y); fn(); c.restore(); };
  switch (what) {
    case 'pan': O(-10, 22, 36, 6, 'rgba(20,16,12,0.3)'); L([22, 4, 48, -4], 7, '#26262a'); R(-46, 0, 70, 20, tint('#6a6d72', '#3b3d42', '#1f2024', -46, 24), 8); O(-11, 1, 35, 9, '#8d9196'); O(-11, 2, 32, 7.5, '#2c2d31'); O(-16, 0, 14, 3, 'rgba(255,255,255,0.14)'); break;
    case 'lamp': c.fillStyle = tint('#f8edd0', '#e2cc9a', '#ab915e', -30, 30); c.beginPath(); c.moveTo(x - 17 * S, y - 42 * S); c.lineTo(x + 17 * S, y - 42 * S); c.lineTo(x + 30 * S, y - 4 * S); c.lineTo(x - 30 * S, y - 4 * S); c.closePath(); c.fill(); R(-2, -4, 4, 10, '#8d7440'); p.ball(x, y + 22 * S, 17 * S, '#a9c0c6', '#4e737e', '#223d46', 18 * S); R(-13, 38, 26, 5, '#7d6636'); break;
    case 'mugs': for (const [a, k, d] of [[-24, '#dcd7ca', '#918b7c'], [18, '#7b93a0', '#3b505c']] as const) { c.strokeStyle = d; c.lineWidth = 5 * S; c.beginPath(); c.arc(x + (a + 17) * S, y + 3 * S, 10 * S, -1.5, 1.5); c.stroke(); R(a - 17, -18, 33, 42, tint(k, k, d, a - 17, a + 16), 6); O(a - 0.5, -18, 16.5, 5, d); } break;
    case 'bins': for (const k of [2, 1, 0]) { const b = 22 - k * 22; R(-34, b - 14, 68, 19, p.grad(0, y + (b - 14) * S, 0, y + (b + 5) * S, [0, 'rgba(214,226,230,0.95)'], [1, 'rgba(150,172,180,0.95)']), 4); R(-37, b - 18, 74, 6, '#5a7f92', 2); R(-28, b - 9, 20, 8, 'rgba(255,255,255,0.35)', 2); } break;
    case 'plates': O(0, 20, 44, 9, 'rgba(20,16,12,0.25)'); for (let k = 5; k >= 0; k--) { O(0, k * 4 - 3, 42, 14, '#9f998b'); O(0, k * 4 - 4.5, 42, 14, k ? '#d8d2c4' : '#f0ece2'); } O(0, -4.5, 29, 9.5, '#dcd6c8'); O(0, -4, 27, 8.6, '#f3efe6'); c.strokeStyle = '#48657a'; c.lineWidth = 1.6 * S; c.beginPath(); c.ellipse(x, y - 4.5 * S, 37 * S, 12 * S, 0, 0, 7); c.stroke(); break;
    case 'toaster': O(0, 28, 42, 5, 'rgba(20,16,12,0.3)'); R(-22, -34, 40, 20, '#c08a4a', 5); R(-40, -18, 80, 44, steel(-40, 40), 12); R(-30, -20, 60, 5, '#26262a', 2); R(36, -6, 7, 9, '#26262a', 2); break;
    case 'kettle': O(0, 32, 34, 5, 'rgba(20,16,12,0.3)'); L([24, 6, 42, -14], 8, '#7c3228'); p.ball(x, y + 10 * S, 31 * S, '#cf7f6c', '#93392c', '#4b150e', 22 * S); O(0, -10, 14, 4, '#5c1f16'); O(0, -14, 4, 4, '#1f1d1c'); c.strokeStyle = '#26262a'; c.lineWidth = 5 * S; c.beginPath(); c.arc(x, y - 4 * S, 25 * S, -2.7, -0.44); c.stroke(); break;
    case 'clock': p.ball(x, y, 36 * S, '#b98c58', '#7c5228', '#432a12'); O(0, 0, 29, 29, '#f3eee0'); for (let k = 0; k < 12; k++) O(Math.sin(k * 0.5236) * 24, Math.cos(k * 0.5236) * 24, 1.6, 1.6, '#2a2622'); L([0, 0, 0, -17], 2.6, '#2a2622'); L([0, 0, 13, 6], 3, '#2a2622'); break;
    case 'screwdriver': tilt(0.35, () => { R(-3, -8, 6, 44, steel(-3, 3), 1); R(-9, -44, 18, 38, tint('#cf6a52', '#a03222', '#561209', -9, 9), 7); R(-9, -30, 18, 3, 'rgba(0,0,0,0.35)', 0); R(-9, -20, 18, 3, 'rgba(0,0,0,0.35)', 0); }); break;
    case 'tape': R(-30, -26, 56, 52, tint('#e8c867', '#c69a2e', '#7c5c12', -30, 26), 14); O(-4, 0, 17, 17, '#2b2b2d'); O(-4, 0, 13, 13, '#c9a03a'); R(24, 16, 22, 8, '#efe6b8', 1); for (let k = 0; k < 6; k++) R(26 + k * 3.2, 16, 1, 4, '#222', 0); break;
    case 'hooks': for (let k = 0; k < 6; k++) { const a = (k % 3 - 1) * 28, b = k < 3 ? -20 : 20; c.strokeStyle = steel(a - 10, a + 10); c.lineWidth = 5 * S; c.lineCap = 'round'; c.beginPath(); c.moveTo(x + a * S, y + (b - 15) * S); c.lineTo(x + a * S, y + b * S); c.arc(x + (a - 6) * S, y + b * S, 6 * S, 0, 3.4); c.stroke(); } break;
    case 'bits': for (let k = 0; k < 7; k++) { const h = 62 - k * 6, a = -42 + k * 13, l = 3 + (7 - k) * 0.9; R(a, 34 - h, l, h, steel(a, a + 6), 1); for (let q = 0; q < h / 8; q++) L([a, 32 - q * 7, a + l, 28 - q * 7], 1.4, 'rgba(30,32,34,0.7)'); } break;
    case 'padlock': c.strokeStyle = steel(-22, 22); c.lineWidth = 9 * S; c.beginPath(); c.moveTo(x - 17 * S, y); c.lineTo(x - 17 * S, y - 12 * S); c.arc(x, y - 12 * S, 17 * S, Math.PI, 0); c.lineTo(x + 17 * S, y); c.stroke(); R(-29, -4, 58, 42, tint('#e6cd86', '#bf9a46', '#735717', -29, 29), 6); O(0, 14, 5, 5, '#2a2216'); R(-2, 14, 4, 13, '#2a2216', 0); break;
    case 'pliers': L([-16, 40, -8, 4, 6, -12], 10, '#8e2e22'); L([16, 40, 8, 4, -6, -12], 10, '#a63a2b'); L([-6, -10, -9, -34], 9, '#8d9398'); L([6, -10, 9, -34], 9, '#6d7378'); O(0, -6, 8, 8, '#5b6065'); break;
    case 'hinge': R(-36, -30, 34, 60, steel(-36, -2)); R(2, -30, 34, 60, steel(2, 36)); R(-5, -33, 10, 66, steel(-5, 5), 4); for (const a of [-24, 24]) for (const b of [-18, 0, 18]) O(a, b, 4, 4, '#2c2e30'); break;
    case 'brush': R(-7, -44, 14, 40, tint('#cf9f63', '#a8763c', '#6d4720', -8, 8), 6); R(-24, -8, 48, 13, steel(-24, 24), 1); R(-22, 4, 44, 32, p.grad(0, y, 0, y + 36 * S, [0, '#3a2c1e'], [1, '#c4a676']), 2); for (let k = 0; k < 12; k++) L([-20 + k * 3.6, 6, -20 + k * 3.6, 35], 0.8, 'rgba(0,0,0,0.3)'); break;
    case 'bulb': p.ball(x, y - 10 * S, 25 * S, '#fffdf4', '#f0e8cc', '#b9ab82'); R(-11, 12, 22, 8, '#e6dfca', 2); R(-9, 19, 18, 16, steel(-9, 9), 3); break;
    case 'wrench': tilt(0.7, () => { R(-5.5, -26, 11, 56, steel(-6, 6), 3); O(0, -34, 14, 13, '#a4abb0'); R(-5, -50, 10, 17, '#efece4', 1); O(0, 34, 12, 12, '#989fa4'); O(0, 34, 6, 6, '#efece4'); }); break;
    case 'drill': R(-6, 0, 18, 36, '#2e2f33', 5); R(-12, 30, 32, 13, '#25262a', 3); R(-26, -24, 48, 26, tint('#b8c0a0', '#5f6f42', '#2f3a20', -26, 22), 8); R(-40, -18, 15, 14, '#36373b', 2); R(-50, -13, 12, 4, '#b9bec2', 1); R(-12, 1, 6, 9, '#b8432c', 2); break;
    case 'saw': c.fillStyle = p.grad(0, y - 16 * S, 0, y + 14 * S, [0, '#8b9196'], [0.5, '#d5d9dc'], [1, '#9aa1a6']); c.beginPath(); c.moveTo(x - 46 * S, y + 8 * S); c.lineTo(x + 18 * S, y - 16 * S); c.lineTo(x + 24 * S, y + 14 * S); c.lineTo(x - 44 * S, y + 14 * S); c.fill(); for (let k = 0; k < 16; k++) R(-44 + k * 4.2, 13, 2, 3, '#7a8085', 0); R(16, -20, 28, 38, tint('#cf9f63', '#a8763c', '#6d4720', 16, 44), 8); R(24, -8, 12, 15, '#efece4', 5); break;
    case 'plug': R(-30, -38, 60, 76, '#efeadd', 6); for (const b of [-18, 18]) { O(0, b, 19, 15, '#dcd6c6'); R(-8, b - 7, 3, 9, '#2a2826', 0); R(5, b - 7, 3, 9, '#2a2826', 0); O(0, b + 7, 2.6, 2.6, '#2a2826'); } break;
    case 'keys': for (const a of [-22, 0, 22]) { O(a, -22, 10, 10, '#c2a552'); O(a, -26, 3, 3, '#efece4'); R(a - 3, -14, 6, 46, '#b89a44', 1); for (let k = 0; k < 4; k++) R(a + 3, 4 + k * 7, 3, 4, '#a2863a', 0); } break;
  }
}

export interface Sheets { a: HTMLCanvasElement; b: HTMLCanvasElement; cells: Record<string, Rect[]> }
type Draw = (W: number, H: number) => void;

/** Both sheets, a yield a cell (core/slices.ts). `k` is their size: 1 is 2048 square. */
export function* drawSheets(k = 1): Slices<Sheets> {
  const cells: Record<string, Rect[]> = {};
  const sheet = (seed: number) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = N * U * k;
    const c = cv.getContext('2d')!; if (k !== 1) c.scale(k, k);
    c.fillStyle = '#8f8a80'; c.fillRect(0, 0, N * U, N * U);
    /** Shelves of cells: [how far along, y, height]. */
    const rows: [number, number, number][] = []; let used = 0;
    const box = (X: number, Y: number, W: number, H: number, fn: Draw): void => { c.save(); c.translate(X, Y); c.beginPath(); c.rect(0, 0, W, H); c.clip(); fn(W, H); c.restore(); };
    /** The next free w x h units, drawn in pixels from its top left; filed under `name`. */
    const cell = (name: string, w: number, h: number, fn: Draw): void => {
      let row = rows.filter((q) => q[0] + w <= N + 1e-6 && q[2] >= h - 1e-6 && q[2] < h * 1.5).sort((m, n) => m[2] - n[2])[0];
      if (!row) { rows.push(row = [0, used, h]); used += h; if (used > N + 1e-6) { console.error(`pardons: no room for ${name} on the sheet`); row[1] = 0; } }
      const [x, y] = row;
      box(x * U, y * U, w * U, h * U, fn);
      (cells[name] ??= []).push([x, N - y - h, w, h]);
      row[0] += w;
    };
    /** Everything so far, printed duller: what the store's light does to a colour would make it shout. */
    const dull = (a: number): void => { c.save(); c.globalCompositeOperation = 'saturation'; c.fillStyle = `rgba(128,128,128,${a})`; c.fillRect(0, 0, N * U, N * U); c.restore(); };
    /** A part of a cell, as the shapes have it (from the bottom left). */
    const at = (f: Rect, W: number, H: number, fn: Draw): void => box(f[0] * W, (1 - f[1] - f[3]) * H, f[2] * W, f[3] * H, fn);
    return { cv, c, p: new Pen(c, rnd(seed)), cell, at, dull };
  };

  const A = sheet(4071);
  {
    const { c, p, cell, at, dull } = A, r = p.r;
    /** The side and the top of a box, in its colours. */
    const sides = (W: number, H: number, g: string, a: string, paper: string, ink: string, name: string, eaten: boolean): void => {
      at(BOX.side, W, H, (w, h) => {
        p.rect(0, 0, w, h, g); p.rect(0, 0, w, h * 0.13, a); p.text(name, w / 2, h * 0.07, h * 0.075, paper, HEAD, w - 8, 900);
        if (eaten) { p.facts(w * 0.12, h * 0.19, w * 0.76, h * 0.42); p.print(w * 0.12, h * 0.66, w * 0.76, 4, h * 0.03, '#f4efe2', 0.55); p.barcode(w * 0.2, h * 0.82, w * 0.6, h * 0.14); }
        else { p.rect(w * 0.1, h * 0.2, w * 0.8, h * 0.44, paper); p.print(w * 0.15, h * 0.25, w * 0.7, 6, h * 0.055, ink); p.barcode(w * 0.2, h * 0.7, w * 0.6, h * 0.24); }
        p.worn(w, h);
      });
      at(BOX.top, W, H, (w, h) => { p.rect(0, 0, w, h, g); p.rect(0, h * 0.7, w, h * 0.3, a); p.text(name, w / 2, h * 0.42, Math.min(13, h * 0.4), paper, HEAD, w - 8, 900); p.rect(w * 0.42, 0, 1, h, 'rgba(0,0,0,0.25)'); p.worn(w, h); });
    };
    // Boxes of food. Tall ones, then wide ones: [name, picture, colours, layout].
    const TALL: [string, Food, number, number][] = [['Honey Oat Flakes', 'flakes', 0, 0], ['Oat Rings', 'rings', 1, 1], ['Bran & Little Else', 'flakes', 6, 2], ['Rice Puffs', 'puffs', 7, 0], ['Rolled Oats', 'oats', 11, 2], ['Spaghetti', 'spaghetti', 1, 2],
      ['Toasted Corn', 'flakes', 4, 1], ['Pancake Mix', 'pancake', 3, 0], ['Long Grain Rice', 'rice', 2, 2], ['Ginger Snaps', 'cookie', 10, 1]];
    const WIDE: [string, Food, number, number][] = [['Saltines', 'cracker', 7, 2], ['Elbows', 'elbows', 5, 0], ['Oat Cookies', 'cookie', 0, 1], ['Water Crackers', 'cracker', 11, 0], ['Rye Crisps', 'cracker', 2, 1], ['Muffin Mix', 'cookie', 8, 0], ['Shell Pasta', 'elbows', 9, 2], ['Instant Oatmeal', 'oats', 3, 2]];
    const front = (w: number, h: number, name: string, f: Food, ink: number, t: number, brand: string, wide: boolean): void => {
      const [g, a, paper, dk] = INK[ink], light = PALE.has(ink), s = Math.min(w, h * (wide ? 1.35 : 0.72)), on = light ? dk : paper;
      p.rect(0, 0, w, h, g);
      if (t === 0) {          // The picture across the foot, on a paler ground, under a curve.
        c.fillStyle = paper; c.beginPath(); c.moveTo(0, h * 0.52); c.quadraticCurveTo(w / 2, h * 0.4, w, h * 0.52); c.lineTo(w, h); c.lineTo(0, h); c.fill();
        c.strokeStyle = a; c.lineWidth = 3; c.beginPath(); c.moveTo(0, h * 0.52); c.quadraticCurveTo(w / 2, h * 0.4, w, h * 0.52); c.stroke();
        food(p, f, w / 2, h * 0.7, s * 0.8);
      } else if (t === 1) {   // A round picture in the middle.
        p.rect(0, h * 0.9, w, h * 0.1, a);
        c.save(); c.beginPath(); c.ellipse(w / 2, h * 0.65, w * 0.42, h * 0.22, 0, 0, 7); c.fillStyle = paper; c.fill(); c.lineWidth = 3; c.strokeStyle = a; c.stroke(); c.clip(); food(p, f, w / 2, h * 0.65, s * 0.76); c.restore();
      } else {                // Plain: a band of colour, a window.
        p.rect(0, h * 0.44, w, h * 0.44, paper); p.rect(0, h * 0.44, w, 3, a); p.rect(0, h * 0.88 - 3, w, 3, a);
        food(p, f, w / 2, h * 0.67, s * 0.78);
      }
      p.text(brand, w / 2, h * (wide ? 0.13 : 0.11), s * 0.13, light ? a : on, SERIF, w * 0.86, 700);
      p.rect(w * 0.3, h * (wide ? 0.215 : 0.175), w * 0.4, 1.5, light ? a : 'rgba(255,250,235,0.6)');
      p.text(name.toUpperCase(), w / 2, h * (wide ? 0.32 : 0.275), s * 0.15, on, HEAD, w * 0.88, 900);
      p.print(w * 0.25, h * (wide ? 0.405 : 0.35), w * 0.5, 1, 4, on, 0.6);
      p.text(`NET WT ${p.pick(['12 OZ (340 g)', '16 OZ (454 g)', '18 OZ (510 g)'])}`, w * 0.05, h * 0.955, s * 0.05, t === 1 ? paper : t === 2 ? on : dk, SANS, w * 0.6, 700, 'left');
      p.worn(w, h);
    };
    for (const [list, w, h, id] of [[TALL, 2.05, 2, 'tall'], [WIDE, 2.65, 1.3, 'wide']] as const) for (let i = 0; i < list.length; i++) {
      yield; const [name, f, ink, t] = list[i], light = PALE.has(ink), brand = FOOD[(i * 5 + (id === 'wide' ? 3 : 0)) % FOOD.length];
      cell(id, w, h, (W, H) => { at(BOX.front, W, H, (a, b) => front(a, b, name, f, ink, t, brand, id === 'wide')); sides(W, H, INK[ink][light ? 1 : 0], INK[ink][light ? 3 : 1], INK[ink][2], INK[ink][3], brand, true); });
    }
    // Bags: crimped ends, a creased shine.
    const BAGS: [string, Food, number][] = [['Thick Chips', 'chips', 1], ['Pretzels', 'pretzel', 0], ['Popcorn', 'popcorn', 5], ['Cheese Curls', 'curls', 4], ['Tortilla Rounds', 'rounds', 3], ['Ground Coffee', 'coffee', 8], ['Plain Chips', 'chips', 6], ['Ripple Chips', 'chips', 9], ['Oyster Crackers', 'puffs', 2], ['Corn Chips', 'rounds', 11]];
    for (let i = 0; i < BAGS.length; i++) { yield; const [name, f, ink] = BAGS[i]; cell('bag', 1.6, 1.95, (W, H) => {
      const [g, a, paper, dk] = INK[ink], on = PALE.has(ink) ? dk : paper;
      p.rect(0, 0, W, H, g); p.rect(0, H * 0.58, W, H * 0.24, PALE.has(ink) ? a : 'rgba(0,0,0,0.14)');
      food(p, f, W / 2, H * 0.68, W * 0.8);
      p.text(FOOD[(i * 7 + 4) % FOOD.length], W / 2, H * 0.2, W * 0.125, a, SERIF, W * 0.8, 700);
      p.text(name.toUpperCase(), W / 2, H * 0.34, W * 0.15, on, HEAD, W * 0.84, 900);
      p.print(W * 0.28, H * 0.43, W * 0.44, 2, 4.5, on, 0.6); p.text('NET WT 9 OZ', W / 2, H * 0.885, 9, on, SANS, W * 0.6, 700);
      for (let q = 0; q < 26; q++) { const s = r() < 0.5 ? 0 : 1, y = H * (0.06 + r() * 0.88), l = W * (0.12 + r() * 0.3) * (s ? -1 : 1), d = (r() - 0.5) * 26; c.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.17)'; c.lineWidth = 1 + r() * 3.5; c.beginPath(); c.moveTo(s * W, y); c.quadraticCurveTo(s * W + l * 0.5, y + d * 0.2, s * W + l, y + d); c.stroke(); }
      p.rect(0, 0, W, H, p.grad(0, 0, W, 0, [0, 'rgba(0,0,0,0.22)'], [0.18, 'rgba(255,255,255,0.05)'], [0.3, 'rgba(255,255,255,0.22)'], [0.42, 'rgba(255,255,255,0)'], [0.8, 'rgba(0,0,0,0.02)'], [1, 'rgba(0,0,0,0.26)']));
      for (const y of [0, H * 0.945]) for (let q = 0; q < H * 0.055; q += 2.6) p.rect(0, y + q, W, 1.1, 'rgba(0,0,0,0.2)');
    }); }
    // Cans: the label once round the front, bare metal at both rims, the lids above.
    const lids = (W: number, H: number): void => at(CAN.lids, W, H, (w, h) => {
      p.rect(0, 0, w, h, '#6a665d');
      for (const q of [0, 1]) {
        const x = h * (0.5 + q), R = h * 0.5; p.oval(x, h / 2, R, R, '#6e7276'); p.oval(x, h / 2, R * 0.95, R * 0.95, p.grad(x - R, 0, x + R, h, [0, '#e4e6e7'], [0.45, '#b9bdc0'], [1, '#8d9195']));
        c.strokeStyle = 'rgba(60,64,68,0.55)'; c.lineWidth = 1.1; for (const f of [0.86, 0.62, 0.5]) { c.beginPath(); c.arc(x, h / 2, R * f, 0, 7); c.stroke(); }
        c.strokeStyle = 'rgba(255,255,255,0.6)'; c.beginPath(); c.arc(x, h / 2, R * 0.82, 2.6, 5); c.stroke();
      }
    });
    const CANS: [string, Food, number][] = [['Cut Green Beans', 'greenbeans', 2], ['Sweet Corn', 'corn', 4], ['Whole Tomatoes', 'tomato', 3], ['Chick Peas', 'puffs', 0], ['Vegetable Soup', 'soup', 7], ['Sliced Peaches', 'peach', 10], ['Baked Beans', 'beans', 1], ['Chunk Tuna', 'fish', 5], ['Garden Peas', 'peas', 6], ['Sliced Beets', 'beets', 8],
      ['Kidney Beans', 'beans', 3], ['Crushed Tomatoes', 'tomato', 6], ['Creamed Corn', 'corn', 11], ['Mackerel', 'fish', 9], ['Tomato Soup', 'soup', 3], ['Yellow Corn', 'corn', 9], ['Pie Apples', 'apple', 2], ['Pork & Beans', 'beans', 4], ['Brown Bread', 'cookie', 1], ['Bean Soup', 'soup', 0], ['Early Peas', 'peas', 7], ['Diced Tomatoes', 'tomato', 1], ['Peach Halves', 'peach', 5], ['Shell Beans', 'beans', 9]];
    for (let i = 0; i < CANS.length; i++) { yield; const [name, f, ink] = CANS[i]; cell('can', 1.32, 1.2, (W, H) => {
      const [g, a, paper, dk] = INK[ink], light = PALE.has(ink), brand = FOOD[(i * 5 + 1) % FOOD.length], t = i % 3;
      at(CAN.label, W, H, (w, h) => {
        const on = light ? dk : paper, top = t === 2 ? (light ? paper : dk) : on;
        p.rect(0, 0, w, h, g);
        if (t === 0) { p.rect(0, h * 0.5, w, h * 0.5, paper); p.rect(0, h * 0.49, w, 2.5, a); food(p, f, w / 2, h * 0.7, w * 0.46); }
        else if (t === 1) { p.oval(w / 2, h * 0.68, w * 0.27, h * 0.23, a); c.save(); c.beginPath(); c.ellipse(w / 2, h * 0.68, w * 0.255, h * 0.21, 0, 0, 7); c.fillStyle = paper; c.fill(); c.clip(); food(p, f, w / 2, h * 0.68, w * 0.46); c.restore(); }
        else { p.rect(0, h * 0.1, w, h * 0.36, light ? a : paper); food(p, f, w / 2, h * 0.7, w * 0.5); }
        p.text(brand, w / 2, h * 0.18, h * 0.115, t !== 2 && light ? a : top, SERIF, w * 0.56, 700);
        p.text(name.toUpperCase(), w / 2, h * 0.35, h * 0.15, top, HEAD, w * 0.6, 900);
        // Round the sides: what is in it, and the bars.
        p.rect(w * 0.015, h * 0.14, w * 0.16, h * 0.7, 'rgba(244,240,230,0.9)'); p.print(w * 0.03, h * 0.18, w * 0.13, 11, h * 0.055, '#2a2722');
        p.barcode(w * 0.83, h * 0.3, w * 0.15, h * 0.5);
        p.text('NET WT 15 OZ', w / 2, h * 0.925, h * 0.06, t === 0 ? dk : on, SANS, w * 0.4, 700);
        for (const [y, q] of [[0, 0.055], [h * 0.95, 0.05]]) p.rect(0, y, w, h * q, p.grad(0, y, 0, y + h * q, [0, '#7f8488'], [0.3, '#e6e8e9'], [0.65, '#a2a7ab'], [1, '#5f6468']));
      });
      lids(W, H);
    }); }
    // Jars (a wide lid), drinks (a narrow cap) and bottles, by height: the cap, what is in it, a paper label.
    interface Turned { body: [string, string]; cap: string; capAt: number; label: [number, number]; ink: number; brand: string; title: string; f?: Food; glass?: boolean }
    const lathe = (name: string, i: number, w: number, h: number, o: Turned): void => cell(name, w, h, (W, H) => {
      const [g, a, paper, dk] = INK[o.ink], top = H * o.capAt;
      p.rect(0, 0, W, H, p.grad(0, top, 0, H, [0, o.body[0]], [1, o.body[1]]));
      if (o.f && o.glass) for (let q = 0; q < 6; q++) food(p, o.f, W * (0.1 + 0.16 * q), H * (o.capAt + 0.12 + (q % 2) * 0.62), W * 0.5);
      if (o.glass) p.rect(0, top, W, H, p.grad(0, 0, W, 0, [0, 'rgba(255,255,255,0.06)'], [0.26, 'rgba(255,255,255,0)'], [0.3, 'rgba(255,255,255,0.5)'], [0.36, 'rgba(255,255,255,0.05)'], [1, 'rgba(0,0,0,0.1)']));
      p.rect(0, 0, W, top, o.cap); for (let x = 0; x < W; x += 3) p.rect(x, H * 0.03, 1, top * 0.7, 'rgba(0,0,0,0.16)'); p.rect(0, top - 2, W, 2, 'rgba(0,0,0,0.4)');
      const y = H * o.label[0], h2 = H * (o.label[1] - o.label[0]), pale = i % 2 === 0, x0 = o.glass ? 0.12 : 0.08, on = pale || PALE.has(o.ink) ? dk : paper;
      c.save(); c.beginPath(); c.rect(W * x0, y, W * (1 - 2 * x0), h2); c.clip();
      p.rect(0, y, W, h2, pale ? paper : g); p.rect(0, y, W, h2 * 0.06, a); p.rect(0, y + h2 * 0.94, W, h2 * 0.06, a);
      p.text(o.brand, W / 2, y + h2 * 0.2, W * 0.1, pale ? (PALE.has(o.ink) ? a : g) : on, SERIF, W * 0.52, 700); p.text(o.title.toUpperCase(), W / 2, y + h2 * 0.42, W * 0.12, on, HEAD, W * 0.56, 900);
      if (o.f) food(p, o.f, W / 2, y + h2 * 0.7, W * 0.36); else { p.rect(W * 0.42, y + h2 * 0.55, W * 0.16, 1.5, on); p.print(W * 0.3, y + h2 * 0.63, W * 0.4, 3, h2 * 0.08, on, 0.6); }
      p.print(W * 0.13, y + h2 * 0.2, W * 0.1, 8, h2 * 0.08, on, 0.5); p.barcode(W * 0.78, y + h2 * 0.34, W * 0.1, h2 * 0.4);
      c.restore();
    });
    const JARS: [string, Food, [string, string], string, number][] = [['Dill Pickles', 'pickle', ['#99a35c', '#5d6a30'], '#cfcabb', 6], ['Strawberry Jam', 'jam', ['#8e3c3e', '#5a2224'], '#e3ddcc', 7], ['Marinara', 'tomato', ['#b14a2c', '#6e2412'], '#33402e', 2], ['Applesauce', 'apple', ['#dcc78c', '#b0964f'], '#8a3a2c', 0], ['Peanut Butter', 'beans', ['#b98650', '#86592a'], '#7a3327', 10], ['Pickled Beets', 'beets', ['#6e3038', '#42181f'], '#cfcabb', 8]];
    for (let i = 0; i < JARS.length; i++) { yield; const [title, f, body, cap, ink] = JARS[i]; lathe('jar', i, 1.15, 1.2, { body, cap, capAt: 0.17, label: [0.34, 0.88], ink, brand: FOOD[(i * 5 + 6) % FOOD.length], title, f, glass: true }); }
    const DRINKS: [string, Food | undefined, [string, string], string, number][] = [['Root Beer', undefined, ['#4a2a18', '#2a150a'], '#b0402c', 0], ['Ginger Ale', undefined, ['#b8a860', '#8c7a38'], '#38523f', 2], ['Apple Cider', 'apple', ['#b9803c', '#7e4e1c'], '#5a3820', 4], ['Seltzer', undefined, ['#c9d4d6', '#9fb0b4'], '#44617c', 11], ['Orange Soda', undefined, ['#cc8038', '#9a521a'], '#e6e0d0', 10], ['Birch Beer', undefined, ['#8e3a34', '#561a18'], '#d9d3c4', 7]];
    for (let i = 0; i < DRINKS.length; i++) { yield; const [title, f, body, cap, ink] = DRINKS[i]; lathe('soda', i, 1.1, 1.5, { body, cap, capAt: 0.09, label: [0.42, 0.76], ink, brand: FOOD[(i * 5 + 2) % FOOD.length], title, f, glass: true }); }
    const WASH: [string, [string, string], string, number][] = [['Shampoo', ['#dfe3da', '#c6ccc0'], '#5a6f5e', 6], ['Conditioner', ['#e8dfd2', '#d2c5b2'], '#8a5a46', 7], ['Body Wash', ['#6f8f9a', '#4a6872'], '#e8e6de', 11], ['Hand Lotion', ['#ece8de', '#d5cfc0'], '#d5cfc0', 0], ['Baby Shampoo', ['#dcbf72', '#bf9b48'], '#efe9da', 4], ['Oat Lotion', ['#d8c8a6', '#bca67c'], '#f0eadb', 1], ['Dish Soap', ['#6e8a5a', '#4a6638'], '#e9e4d6', 2], ['Bubble Bath', ['#a8948e', '#83706a'], '#ece6da', 8], ['Mouthwash', ['#74a6a0', '#4a7e78'], '#f0ede4', 9], ['Dandruff Shampoo', ['#4e6884', '#334a64'], '#e6e4dc', 5]];
    for (let i = 0; i < WASH.length; i++) { yield; const [title, body, cap, ink] = WASH[i]; lathe('wash', i, 1.1, 1.5, { body, cap, capAt: 0.17, label: [0.4, 0.86], ink, brand: CARE[(i * 3) % CARE.length], title }); }
    // Toothpaste, soap, vitamins.
    const CARES: [string, number][] = [['Toothpaste', 11], ['Bar Soap', 6], ['Vitamin C', 10], ['Cotton Swabs', 5], ['Bandages', 7], ['Cold Tablets', 1], ['Foot Powder', 9], ['Tissues', 0], ['Antacid', 2], ['Hair Color', 8]];
    for (let i = 0; i < CARES.length; i++) { yield; const [t, ink] = CARES[i]; cell('care', 1.6, 0.86, (W, H) => {
      const [g, a, paper, dk] = INK[ink], light = PALE.has(ink), brand = CARE[(i * 2 + 1) % CARE.length], dark = light ? a : g;
      at(BOX.front, W, H, (w, h) => {
        p.rect(0, 0, w, h, paper); p.rect(0, 0, w * 0.27, h, dark); p.oval(w * 0.27, h / 2, w * 0.09, h * 0.62, dark);
        c.save(); c.translate(w * 0.15, h / 2); c.rotate(-Math.PI / 2); p.text(brand, 0, 0, h * 0.17, paper, SERIF, h * 0.84, 700); c.restore();
        p.text(t.toUpperCase(), w * 0.67, h * 0.27, h * 0.19, dk, HEAD, w * 0.56, 900); p.rect(w * 0.42, h * 0.42, w * 0.5, 1.4, dark); p.print(w * 0.42, h * 0.5, w * 0.48, 3, h * 0.07, dk, 0.6); p.rect(w * 0.42, h * 0.8, w * 0.5, h * 0.1, dark);
        p.worn(w, h);
      });
      sides(W, H, dark, light ? dk : a, paper, dk, brand, false);
    }); }
    dull(0.3);
    // (The departments' signs are here for the room.)
    for (const name of DEPT_SIGNS) { yield; cell('dept', 2.66, 0.665, (W, H) => {
      p.rect(0, 0, W, H, p.grad(0, 0, 0, H, [0, '#a52c29'], [1, '#8f2522'])); c.strokeStyle = '#efe6d8'; c.lineWidth = 2.6; c.strokeRect(6, 6, W - 12, H - 12);
      p.text(name, W / 2, H * 0.53, H * 0.5, '#f4eee2', HEAD, W * 0.88, 900);
    }); }
  }

  const B = sheet(2203);
  {
    const { c, p, cell, at, dull } = B, r = p.r;
    // Cartons: brown board or printed, a picture of what is in it.
    const kraft = (w: number, h: number): void => { p.rect(0, 0, w, h, p.grad(0, 0, w, h, [0, '#b8946a'], [1, '#a37e54'])); for (let x = 0; x < w; x += 3) p.rect(x, 0, 1, h, `rgba(70,44,20,${0.03 + r() * 0.05})`); p.grain(w, h, 160, 0.05); };
    const board = (name: string, w: number, h: number, i: number, brand: string, title: string, t: Thing, brown: boolean, ink: number): void => cell(name, w, h, (W, H) => {
      const [g, a, paper, dk] = INK[ink], col = PALE.has(ink) ? a : g, base = (w2: number, h2: number): void => (brown ? kraft(w2, h2) : p.rect(0, 0, w2, h2, col));
      at(BOX.front, W, H, (w2, h2) => {
        base(w2, h2);
        if (brown) {
          p.text(brand, w2 * 0.06, h2 * 0.14, h2 * 0.12, '#33241a', SERIF, w2 * 0.6, 700, 'left'); p.text(title.toUpperCase(), w2 * 0.06, h2 * 0.29, h2 * 0.11, '#33241a', HEAD, w2 * 0.8, 900, 'left');
          p.rect(w2 * 0.24, h2 * 0.4, w2 * 0.52, h2 * 0.53, '#eae3d3'); thing(p, t, w2 * 0.5, h2 * 0.665, h2 * 0.44);
          p.print(w2 * 0.06, h2 * 0.8, w2 * 0.14, 5, h2 * 0.03, '#33241a'); for (const q of [0, 1]) { c.strokeStyle = '#33241a'; c.lineWidth = 1.4; c.strokeRect(w2 * (0.8 + q * 0.09), h2 * 0.82, w2 * 0.07, h2 * 0.1); }
        } else {
          p.rect(0, h2 * 0.3, w2, h2 * 0.7, p.grad(0, h2 * 0.3, 0, h2, [0, '#efebe1'], [0.62, '#d9d3c4'], [0.63, '#c3bba9'], [1, '#b3aa96'])); thing(p, t, w2 * 0.46, h2 * 0.62, h2 * 0.6);
          p.text(brand, w2 * 0.05, h2 * 0.1, h2 * 0.1, paper, SERIF, w2 * 0.6, 700, 'left'); p.text(title.toUpperCase(), w2 * 0.05, h2 * 0.215, h2 * 0.1, PALE.has(ink) ? paper : a, HEAD, w2 * 0.85, 900, 'left');
          p.oval(w2 * 0.86, h2 * 0.46, h2 * 0.1, h2 * 0.1, col); p.text(String(2 + i % 5), w2 * 0.86, h2 * 0.44, h2 * 0.1, paper, HEAD, 40, 900); p.text('PC', w2 * 0.86, h2 * 0.51, h2 * 0.045, paper, SANS, 40, 700); p.print(w2 * 0.74, h2 * 0.84, w2 * 0.2, 3, h2 * 0.035, dk);
        }
        p.worn(w2, h2, brown ? 0.6 : 1);
      });
      at(BOX.side, W, H, (w2, h2) => { base(w2, h2); const on = brown ? '#33241a' : paper; p.text(brand, w2 / 2, h2 * 0.14, h2 * 0.12, on, SERIF, w2 * 0.84, 700); p.text(title.toUpperCase(), w2 / 2, h2 * 0.3, h2 * 0.09, on, HEAD, w2 * 0.84, 900); p.print(w2 * 0.12, h2 * 0.42, w2 * 0.7, 4, h2 * 0.05, on, 0.6); p.barcode(w2 * 0.12, h2 * 0.7, w2 * 0.5, h2 * 0.2); p.worn(w2, h2, 0.7); });
      at(BOX.top, W, H, (w2, h2) => { base(w2, h2); p.rect(0, h2 * 0.36, w2, h2 * 0.28, brown ? 'rgba(214,190,146,0.75)' : 'rgba(255,255,255,0.18)'); p.rect(0, h2 * 0.49, w2, 1.3, 'rgba(30,18,8,0.5)'); });
    });
    const CARTONS: [string, Thing, boolean, number][] = [['Fry Pan', 'pan', false, 3], ['Table Lamp', 'lamp', true, 0], ['Stoneware Mugs', 'mugs', false, 1], ['Storage Bins', 'bins', true, 0], ['Dinnerware', 'plates', false, 5], ['Toaster', 'toaster', false, 9], ['Tea Kettle', 'kettle', true, 0], ['Wall Clock', 'clock', false, 2]];
    for (let i = 0; i < CARTONS.length; i++) { yield; const [t, th, br, ink] = CARTONS[i]; board('carton', 2.65, 1.3, i, HOME[i % HOME.length], t, th, br, ink); }
    const KITS: [string, Thing, boolean, number][] = [['Cordless Drill', 'drill', false, 2], ['Wrench Set', 'wrench', false, 3], ['Shop Lights', 'bulb', true, 0], ['Hand Saw', 'saw', true, 0], ['Paint Brushes', 'brush', false, 1], ['Padlocks', 'padlock', false, 9], ['Pliers Set', 'pliers', true, 0], ['Tape Measures', 'tape', false, 5]];
    for (let i = 0; i < KITS.length; i++) { yield; const [t, th, br, ink] = KITS[i]; board('kit', 2.65, 1.3, i, TOOL[i % TOOL.length], t, th, br, ink); }
    // Paint: a paper label with a swatch, bare steel at the rims, the lid with its lip.
    for (let i = 0; i < 6; i++) { yield; cell('paint', 1.2, 1.2, (W, H) => {
      const sw = ['#a9b7a2', '#c2a98a', '#8296a3', '#ded6c2', '#9a4f3e', '#5e6b62'][i];
      at(CAN.label, W, H, (w, h) => {
        p.rect(0, 0, w, h, '#e6e2d8'); p.rect(0, h * 0.56, w, h * 0.32, sw); p.rect(0, h * 0.1, w, h * 0.17, ['#2f4560', '#7a3327', '#2f4560'][i % 3]);
        p.text(TOOL[i % TOOL.length], w / 2, h * 0.19, h * 0.12, '#f0ece2', HEAD, w * 0.6, 900); p.text(['INTERIOR SATIN', 'EXTERIOR FLAT', 'PORCH & FLOOR'][i % 3], w / 2, h * 0.36, h * 0.1, '#2a2f36', HEAD, w * 0.6, 900);
        p.text('ONE GALLON', w / 2, h * 0.48, h * 0.07, '#2a2f36', SANS, w * 0.5, 700); p.rect(w * 0.34, h * 0.63, w * 0.32, h * 0.18, '#efece2'); p.text(['Sage', 'Oat', 'Harbor', 'Linen', 'Barn', 'Spruce'][i], w / 2, h * 0.72, h * 0.1, '#2a2f36', SERIF, w * 0.3, 700);
        p.print(w * 0.04, h * 0.32, w * 0.14, 5, h * 0.045, '#2a2f36'); p.barcode(w * 0.82, h * 0.32, w * 0.15, h * 0.2);
        for (const y of [0, h * 0.93]) p.rect(0, y, w, h * 0.07, p.grad(0, y, 0, y + h * 0.07, [0, '#8a8f93'], [0.4, '#dfe1e2'], [1, '#6a6f73']));
      });
      at(CAN.lids, W, H, (w, h) => { p.rect(0, 0, w, h, '#6a665d'); for (const q of [0, 1]) { const x = h * (0.5 + q), R = h * 0.5; p.oval(x, h / 2, R, R, '#74797d'); p.oval(x, h / 2, R * 0.93, R * 0.93, '#d3d6d7'); p.oval(x, h / 2, R * 0.84, R * 0.84, '#7d8286'); p.oval(x, h / 2, R * 0.78, R * 0.78, p.grad(x - R, 0, x + R, h, [0, '#d8dadb'], [1, '#a2a7aa'])); p.oval(x + R * 0.1, h * 0.5, R * 0.26, R * 0.2, sw); } });
    }); }
    // Pots and lamps, by height: enamel or steel with a paper sticker; a glazed base, a neck, a linen shade.
    for (let i = 0; i < 4; i++) { yield; cell('pot', 1.1, 1.1, (W, H) => {
      const [m, l, d] = ([['#aeb4b8', '#eceeef', '#6c7276'], ['#7c3428', '#b86a58', '#46150e'], ['#3e5668', '#7a95a6', '#1f3240'], ['#d8d0bc', '#f4efe0', '#9c937c']] as const)[i];
      p.rect(0, 0, W, H, m); p.rect(0, H * 0.35, W, H * 0.65, p.grad(0, H * 0.35, 0, H, [0, l], [0.14, m], [0.8, m], [1, d])); p.rect(0, H * 0.33, W, H * 0.022, i ? '#4a4b4f' : '#e8eaeb');
      p.rect(0, 0, W, H * 0.14, '#3a3a3d'); p.rect(0, H * 0.14, W, H * 0.19, p.grad(0, H * 0.14, 0, H * 0.33, [0, d], [0.5, m], [1, l])); if (i > 1) for (let q = 0; q < 60; q++) p.oval(r() * W, H * (0.45 + r() * 0.55), 1 + r(), 1 + r(), 'rgba(250,246,236,0.4)');
      p.rect(W * 0.38, H * 0.56, W * 0.24, H * 0.26, '#eee9dc'); p.text(HOME[i], W / 2, H * 0.63, H * 0.07, '#7a3327', SERIF, W * 0.21, 700); p.text(['8 QT', '5 QT', '6 QT', '4 QT'][i], W / 2, H * 0.73, H * 0.08, '#2a2722', HEAD, W * 0.2, 900);
    }); }
    for (let i = 0; i < 4; i++) { yield; cell('lamp', 1.1, 1.1, (W, H) => {
      const [m, l] = ([['#4d6b70', '#93aeb2'], ['#8a5a38', '#c79a72'], ['#ddd6c6', '#f5f1e6'], ['#59633f', '#98a277']] as const)[i];
      p.rect(0, 0, W, H * 0.56, ['#e9dfc6', '#efe9da', '#d9c9a6', '#ece4d0'][i]); for (let x = 0; x < W; x += 2) p.rect(x, 0, 1, H * 0.56, `rgba(110,90,54,${0.05 + r() * 0.1})`); p.rect(0, 0, W, 3, '#b9a67c'); p.rect(0, H * 0.53, W, 4, '#b9a67c');
      p.rect(0, H * 0.56, W, H * 0.07, '#a08648'); p.rect(0, H * 0.63, W, H * 0.37, p.grad(0, H * 0.63, 0, H, [0, l], [0.4, m], [1, m])); p.rect(0, H * 0.95, W, H * 0.05, '#7d6636');
      p.rect(W * 0.42, H * 0.2, W * 0.16, H * 0.14, '#f4f0e4'); p.text(['14.99', '9.99', '12.99', '7.99'][i], W / 2, H * 0.27, H * 0.07, '#7a2a20', SANS, W * 0.15, 700);
    }); }
    // Towels, folded: the thick edge of each fold.
    for (let i = 0; i < 8; i++) { yield; cell('towel', 1.6, 0.6, (W, H) => {
      const t = [[205, 14, 46], [36, 26, 76], [12, 34, 38], [150, 12, 48], [0, 0, 88], [215, 16, 42], [44, 36, 60], [340, 14, 56]][i], hsl = (d: number): string => `hsl(${t[0]},${t[1]}%,${t[2] + d}%)`;
      p.rect(0, 0, W, H, hsl(-3));
      at(BOX.front, W, H, (w, h) => { for (const q of [0, 0.5]) { p.rect(0, h * q, w, h * 0.5, p.grad(0, h * q, 0, h * (q + 0.5), [0, hsl(4)], [0.35, hsl(1)], [0.86, hsl(-9)], [1, hsl(-26)])); p.rect(0, h * (q + 0.3), w, h * 0.05, hsl(8)); } p.grain(w, h, 420, 0.09, 1.3); });
      at(BOX.side, W, H, (w, h) => { for (let q = 0; q < 8; q++) p.rect(0, (h * q) / 8, w, h / 8, p.grad(0, (h * q) / 8, 0, (h * (q + 1)) / 8, [0, hsl(3)], [1, hsl(-18)])); p.grain(w, h, 200, 0.08); });
      at(BOX.top, W, H, (w, h) => p.grain(w, h, 160, 0.09));
    }); }
    // Hardware on cards: a printed header with the hang hole, the thing under clear plastic.
    const CARDS: [string, Thing, number][] = [['Screwdriver', 'screwdriver', 3], ['Tape Measure', 'tape', 1], ['Cup Hooks', 'hooks', 2], ['Drill Bits', 'bits', 3], ['Padlock', 'padlock', 1], ['Pliers', 'pliers', 9], ['Door Hinge', 'hinge', 2], ['Trim Brush', 'brush', 10], ['Outlet', 'plug', 1], ['Key Blanks', 'keys', 3], ['Hex Wrench', 'wrench', 9], ['Night Light', 'bulb', 5], ['Wall Hooks', 'hooks', 10], ['Lock Set', 'padlock', 2]];
    for (let i = 0; i < CARDS.length; i++) { yield; const [t, th, ink] = CARDS[i]; cell('card', 1, 1.5, (W, H) => {
      const [g, a, paper, dk] = INK[ink];
      p.rect(0, 0, W, H, g); p.rect(0, H * 0.27, W, H * 0.73, '#e9e5da'); p.rect(0, H * 0.27, W, 3, a);
      p.oval(W / 2, H * 0.045, W * 0.09, H * 0.02, '#1c1b19'); p.text(TOOL[i % TOOL.length], W / 2, H * 0.125, H * 0.07, paper, HEAD, W * 0.86, 900); p.text(t, W / 2, H * 0.21, H * 0.06, a, SANS, W * 0.86, 700);
      thing(p, th, W / 2, H * 0.6, W * 0.76);
      c.fillStyle = p.grad(W * 0.1, H * 0.34, W * 0.9, H * 0.88, [0, 'rgba(255,255,255,0.4)'], [0.22, 'rgba(255,255,255,0.05)'], [0.45, 'rgba(255,255,255,0.18)'], [0.55, 'rgba(255,255,255,0)'], [1, 'rgba(60,60,60,0.12)']); c.beginPath(); c.roundRect(W * 0.07, H * 0.33, W * 0.86, H * 0.54, 8); c.fill(); c.strokeStyle = 'rgba(80,80,76,0.55)'; c.lineWidth = 1.4; c.stroke();
      p.print(W * 0.08, H * 0.91, W * 0.45, 2, H * 0.03, dk); p.barcode(W * 0.62, H * 0.895, W * 0.3, H * 0.085); p.worn(W, H, 0.7);
    }); }
    // Clothes. The cloths:
    const twill = (w: number, h: number, a: number): void => { c.strokeStyle = `rgba(0,0,0,${a})`; c.lineWidth = 1; for (let x = -h; x < w; x += 3) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + h, 0); c.stroke(); } };
    const jersey = (col: string, heather = 0.05): Draw => (w, h) => { p.rect(0, 0, w, h, col); p.grain(w, h, w * h * 0.03, heather, 1.5); for (let x = 0; x < w; x += 2) p.rect(x, 0, 0.7, h, 'rgba(0,0,0,0.05)'); };
    const plaid = (bg: string, bands: [number, number, string][], n: number): Draw => (w, h) => { p.rect(0, 0, w, h, bg); for (const [x, d, col] of bands) for (let q = -n; q < Math.max(w, h) + n; q += n) { p.rect(q + x * n, 0, d * n, h, col); p.rect(0, q + x * n, w, d * n, col); } twill(w, h, 0.1); p.grain(w, h, w * h * 0.012, 0.05); };
    const denim = (col: string): Draw => (w, h) => { p.rect(0, 0, w, h, col); twill(w, h, 0.16); p.grain(w, h, w * h * 0.03, 0.07, 1.4); };
    const quilt = (col: string): Draw => (w, h) => { p.rect(0, 0, w, h, col); for (let y = 0; y < h; y += 26) p.rect(0, y, w, 26, p.grad(0, y, 0, y + 26, [0, 'rgba(0,0,0,0.2)'], [0.14, 'rgba(255,255,255,0.03)'], [0.38, 'rgba(255,255,255,0.1)'], [0.8, 'rgba(0,0,0,0.03)'], [1, 'rgba(0,0,0,0.2)'])); };
    const word = (s: string, t: string, col: string): Draw => (w, h) => { p.text(s, w / 2, h * 0.3, w * 0.13, col, SERIF, w * 0.56, 700); p.rect(w * 0.28, h * 0.355, w * 0.44, 1.6, col); p.text(t, w / 2, h * 0.395, w * 0.06, col, SANS, w * 0.5, 700); };
    type Cut = 'tee' | 'crew' | 'shirt' | 'coat';
    // Tees 0-4, shirts and a sweatshirt 5-9, coats 10-13: a rack takes a few neighbours (pardonsStock.ts).
    const CUTS: [Cut, Draw, string, Draw?][] = [
      ['tee', jersey('#4a5464'), '#2c3545', word('TEPID FALLS', 'MILDLY GREAT', '#d8d0bc')], ['tee', jersey('#8d8f8e', 0.12), '#7f8180'], ['tee', jersey('#c6beab', 0.1), '#b5ad9a'], ['tee', jersey('#743f3c'), '#5b2627'], ['tee', jersey('#59624c'), '#4c5440', word('GONE FISHING', 'ASK ME LATER', '#d9cfae')],
      ['shirt', plaid('#84433a', [[0, 0.42, 'rgba(30,26,26,0.42)'], [0.2, 0.04, 'rgba(226,206,160,0.6)'], [0.7, 0.05, 'rgba(20,18,18,0.4)']], 44), '#5c221d'], ['shirt', plaid('#566b58', [[0, 0.4, 'rgba(24,30,40,0.42)'], [0.6, 0.05, 'rgba(214,190,120,0.55)'], [0.18, 0.05, 'rgba(200,60,44,0.4)']], 48), '#2d4334'], ['shirt', plaid('#d3c9b2', [[0, 0.36, 'rgba(52,70,96,0.42)'], [0.55, 0.06, 'rgba(120,50,40,0.45)']], 40), '#b9b19c'], ['shirt', denim('#66768c'), '#465b7a'], ['crew', jersey('#a3a19a', 0.13), '#8f8d86'],
      ['coat', quilt('#454f5c'), '#262f3c'], ['coat', denim('#8a6b41'), '#54402a'], ['coat', quilt('#6b665d'), '#55514a'], ['coat', jersey('#565c4c', 0.06), '#373d30'],
    ];
    const seam = (x: number, y: number, w: number, h: number): void => { const up = h > w; p.rect(x, y, w, h, 'rgba(0,0,0,0.3)'); p.rect(x + (up ? w : 0), y + (up ? 0 : h), w, h, 'rgba(255,255,255,0.12)'); };
    for (const [cut, weave, trim, print] of CUTS) { yield; cell('cloth', 1.77, 1.77, (W, H) => {
      at(CLOTH.body, W, H, (w, h) => {
        weave(w, h); print?.(w, h);
        p.rect(0, 0, w, h, p.grad(0, 0, w, 0, [0, 'rgba(0,0,0,0.16)'], [0.2, 'rgba(0,0,0,0)'], [0.8, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.16)']));
        seam(0, h * 0.955, w, 1); if (cut === 'crew') { p.rect(0, h * 0.93, w, h * 0.07, trim); for (let x = 0; x < w; x += 3) p.rect(x, h * 0.93, 1, h * 0.07, 'rgba(0,0,0,0.2)'); }
        if (cut === 'tee' || cut === 'crew') { c.lineWidth = cut === 'tee' ? 6 : 9; c.strokeStyle = trim; c.beginPath(); c.ellipse(w / 2, 0, w * 0.17, h * 0.07, 0, 0, Math.PI); c.stroke(); c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,0.35)'; c.stroke(); p.oval(w / 2, 0, w * 0.155, h * 0.058, 'rgba(20,16,12,0.72)'); p.rect(w * 0.47, 2, w * 0.06, 6, '#e6e2d6'); return; }
        const pl = w * 0.05; p.rect(w / 2 - pl, 0, pl * 2, h, 'rgba(255,255,255,0.05)'); seam(w / 2 - pl, 0, 1, h); seam(w / 2 + pl, 0, 1, h);
        for (const s of [-1, 1]) { c.fillStyle = trim; c.beginPath(); c.moveTo(w / 2, h * 0.05); c.lineTo(w / 2 + s * w * 0.2, 0); c.lineTo(w / 2 + s * w * 0.21, h * 0.085); c.lineTo(w / 2 + s * w * 0.06, h * 0.13); c.closePath(); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.4)'; c.lineWidth = 1.2; c.stroke(); }
        if (cut === 'shirt') { for (let y = h * 0.16; y < h * 0.95; y += h * 0.11) { p.oval(w / 2, y + 0.8, 2.6, 2.6, 'rgba(0,0,0,0.5)'); p.oval(w / 2, y, 2.4, 2.4, '#ded6c4'); } for (const s of [0.16, 0.64]) { c.strokeStyle = 'rgba(0,0,0,0.38)'; c.strokeRect(w * s, h * 0.27, w * 0.2, h * 0.16); p.rect(w * s, h * 0.27, w * 0.2, h * 0.035, 'rgba(0,0,0,0.13)'); } }
        else { p.rect(w / 2 - 2.5, h * 0.06, 5, h, '#33322f'); for (let y = h * 0.06; y < h; y += 3) p.rect(w / 2 - 2, y, 4, 1.2, '#a59a7c'); p.rect(w / 2 - 2.5, h * 0.2, 5, 12, '#c9c2ae'); for (const s of [0.1, 0.62]) { seam(w * s, h * 0.66, w * 0.28, 1.4); p.rect(w * s, h * 0.66, w * 0.28, h * 0.06, 'rgba(0,0,0,0.12)'); } }
      });
      at(CLOTH.sleeve, W, H, (w, h) => { weave(w, h); seam(0, h * 0.035, w, 1.4); p.rect(0, h * 0.93, w, h * 0.07, cut === 'tee' ? 'rgba(0,0,0,0.06)' : trim); seam(0, h * 0.93, w, 1.2); if (cut === 'crew' || cut === 'coat') for (let x = 0; x < w; x += 3) p.rect(x, h * 0.93, 1, h * 0.07, 'rgba(0,0,0,0.22)'); });
    }); }
    // Bolts of cloth: the print small, as it is, and the end of the bolt with its board.
    const F: [string, string, string][] = [['#7d8b84', '#e2dccb', '#a5574a'], ['#b5a78c', '#6b4f3a', '#e8e0cc'], ['#4d5a70', '#c9c2ae', '#a98a52'], ['#8b4a44', '#dccdb0', '#4a3a34'], ['#c9bfa8', '#5f7566', '#a25c48'], ['#5f6c50', '#d8cda8', '#8a4636'], ['#a08a96', '#e6ded0', '#5a4a58'], ['#ded7c6', '#7b8fa0', '#b98a58'], ['#6a4a3a', '#cbb184', '#8a9a88'], ['#8ea0a8', '#f0eade', '#44586a'], ['#3e4440', '#a8a08c', '#8a5a44'], ['#c4a26a', '#7a4a34', '#efe6cf'], ['#70505c', '#cdb8a8', '#3e2e38'], ['#b8b4a8', '#58605e', '#93684e'], ['#55707a', '#dcd2b8', '#9c5a48'], ['#947a5a', '#ece2cc', '#4a5a4a']];
    for (let i = 0; i < 16; i++) { yield; cell('fabric', 1, 1, (W, H) => {
      const [g, a, b] = F[i];
      p.rect(0, 0, W, H, g);
      at(BOLT.cloth, W, H, (w, h) => {
        switch (i % 8) {
          case 0: for (let y = 4; y < h; y += 13) for (let x = (Math.floor(y / 13) % 2) * 7; x < w; x += 14) { for (let q = 0; q < 5; q++) p.oval(x + 2.5 * Math.cos(q * 1.26), y + 2.5 * Math.sin(q * 1.26), 1.9, 1.9, (x + y) % 3 < 1.5 ? a : b); p.oval(x, y, 1.1, 1.1, '#d6b65a'); } break;
          case 1: plaid(g, [[0, 0.4, a + '55'], [0.6, 0.08, b + '99']], 22)(w, h); break;
          case 2: for (let x = 0; x < w; x += 8) { p.rect(x, 0, 2.6, h, a); p.rect(x + 5, 0, 0.9, h, b); } break;
          case 3: for (let y = 3; y < h; y += 8) for (let x = (Math.floor(y / 8) % 2) * 4; x < w; x += 8) p.oval(x, y, 1.6, 1.6, a); break;
          case 4: for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) { if ((x + y) % 16 === 0) p.rect(x, y, 8, 8, a + 'aa'); else if (x % 16) p.rect(x, y, 8, 8, a + '55'); } break;
          case 5: for (let q = 0; q < 60; q++) { const x = r() * w, y = r() * h, t = r() * 6; p.oval(x, y, 5, 1.7, q % 3 ? a : b, t); p.oval(x + 4, y + 2, 4, 1.4, q % 3 ? a : b, t + 0.9); } break;
          case 6: for (let y = 0; y < h; y += 10) { c.strokeStyle = a; c.lineWidth = 2; c.beginPath(); for (let x = 0; x <= w; x += 5) c.lineTo(x, y + ((x / 5) % 2 ? 5 : 0)); c.stroke(); } break;
          default: p.grain(w, h, 1100, 0.1);
        }
        for (let y = 0; y < h; y += 2) p.rect(0, y, w, 0.7, 'rgba(0,0,0,0.06)');
      });
      at(BOLT.end, W, H, (w, h) => { for (let q = 0; q < w / 2; q += 2) { c.strokeStyle = q % 4 ? 'rgba(0,0,0,0.35)' : a; c.lineWidth = 1; c.strokeRect(q, q, w - 2 * q, h - 2 * q); } p.rect(w * 0.36, h * 0.18, w * 0.28, h * 0.64, '#b9966a'); });
    }); }
    // Rugs and carpet, rolled: the woven back, a strip of the face where it ends, and the end of the roll.
    const end = (w: number, h: number, edge: string, core: string, n: number): void => {
      const x = w / 2, y = h / 2, R = Math.min(w, h) / 2; p.rect(0, 0, w, h, edge);
      for (const [in0, col, lw] of [[0.2, 'rgba(40,30,20,0.34)', 0.8], [0.235, 'rgba(255,244,220,0.14)', 0.5]] as const) { c.lineWidth = Math.max(1.4, R / n / 2.4) * lw; c.strokeStyle = col; c.beginPath(); for (let a = 0; a < 6.283 * n; a += 0.2) { const q = R * (in0 + 0.8 * (a / (6.283 * n))); c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.stroke(); }
      p.oval(x, y, R * 0.2, R * 0.2, core); p.oval(x, y, R * 0.14, R * 0.14, '#3a332b'); p.grain(w, h, 260, 0.08, 1.4);
    };
    const RUGS: [string, string, string, string][] = [['#a08c6c', '#6a2c2a', '#c8a868', '#2c3a4c'], ['#8f8470', '#34465a', '#c9bb98', '#7c3a30'], ['#a3936f', '#4e5a44', '#cdb98a', '#7a3a2c'], ['#93866e', '#7c4a30', '#d6c49c', '#33424a'], ['#8a7a60', '#5a3440', '#c4b088', '#3a4a44'], ['#a49a84', '#8a8478', '#d8d0bc', '#4a4c50']];
    for (let i = 0; i < RUGS.length; i++) { yield; const [back, a, b, d] = RUGS[i]; cell('rug', 2.28, 0.9, (W, H) => {
      // (The roll's length runs up the cell and is far longer than it is round, so what is drawn here is pulled out: bands, not figures.)
      at(ROLL.side, W, H, (w, h) => {
        p.rect(0, 0, w, h, back); for (let y = 0; y < h; y += 1.5) p.rect(0, y, w, 0.6, 'rgba(60,40,20,0.13)'); for (let x = 0; x < w; x += 3) p.rect(x, 0, 1, h, `rgba(50,34,18,${0.06 + r() * 0.1})`);
        const sx = w * 0.3, sw = w * 0.3; p.rect(sx, 0, sw, h, a); p.rect(sx + sw * 0.1, 0, sw * 0.12, h, b); p.rect(sx + sw * 0.78, 0, sw * 0.12, h, b);
        for (let y = 0; y < h; y += 7) { c.fillStyle = Math.floor(y / 7) % 2 ? b : d; c.beginPath(); c.moveTo(sx + sw * 0.5, y); c.lineTo(sx + sw * 0.7, y + 3.5); c.lineTo(sx + sw * 0.5, y + 7); c.lineTo(sx + sw * 0.3, y + 3.5); c.fill(); }
        p.rect(sx - 3, 0, 3, h, 'rgba(20,12,6,0.45)'); for (const y of [0.3, 0.68]) p.rect(0, h * y, w, 1.6, 'rgba(200,190,168,0.6)'); for (const y of [0, h * 0.982]) p.rect(0, y, w, h * 0.018, '#e0d6bf');
      });
      at(ROLL.end, W, H, (w, h) => end(w, h, back, back, 7));
    }); }
    const FLOORS: [string, string][] = [['#8f8674', '#a89d88'], ['#6f7780', '#8a929a'], ['#7a6a58', '#94836e'], ['#5c6656', '#768070'], ['#9c8f7a', '#b9ac94'], ['#a37c50', '#b98f60']];
    for (let i = 0; i < FLOORS.length; i++) { yield; const [a, b] = FLOORS[i]; cell('floor', 2.28, 0.9, (W, H) => {
      at(ROLL.side, W, H, (w, h) => { p.rect(0, 0, w, h, a); p.grain(w, h, 1600, 0.1, 1.6); p.rect(w * 0.5, 0, 2, h, 'rgba(20,14,8,0.5)'); for (const y of [0.25, 0.75]) p.rect(0, h * y, w, 1.6, 'rgba(200,190,168,0.5)'); });
      at(ROLL.end, W, H, (w, h) => end(w, h, b, '#a88a62', 9));
    }); }
    dull(0.34);
    // Sale signs: a printed card, the price by hand on some of them.
    for (let i = 0; i < SALE.length; i++) { yield; const [price, over, under] = SALE[i]; cell('sign', 1.77, 1.17, (W, H) => {
      p.rect(0, 0, W, H, p.grad(0, 0, W, H, [0, '#f3efe4'], [1, '#e4dfd1'])); p.rect(0, 0, W, H * 0.2, '#9c2a26'); p.text("PARDON'S", W * 0.045, H * 0.105, H * 0.125, '#f3ece0', HEAD, W * 0.45, 900, 'left'); p.text('SURPLUS & SALVAGE', W * 0.955, H * 0.105, H * 0.055, '#ecd9c8', SANS, W * 0.36, 700, 'right');
      p.text(over, W / 2, H * 0.31, H * 0.105, '#2a2722', HEAD, W * 0.9, 900);
      const m = i % 3 === 1 ? null : /^(\d*)\.(\d\d)( \w+)?$/.exec(price), red = '#9c2a26';
      if (m) {        // Printed: the cents small.
        const big = H * 0.46; c.font = `900 ${big}px ${HEAD}`; const d = m[1] ? c.measureText(m[1]).width : 0; c.font = `900 ${big * 0.46}px ${HEAD}`; const e = c.measureText(m[2]).width, q = big * 0.36, x = W / 2 - (d + e + q) / 2;
        p.text('$', x + q * 0.4, H * 0.5, big * 0.46, red, HEAD, 99, 900); if (m[1]) p.text(m[1], x + q, H * 0.605, big, red, HEAD, 400, 900, 'left'); p.text(m[2], x + q + d + 2, H * 0.5, big * 0.46, red, HEAD, 99, 900, 'left'); if (m[3]) p.text(m[3].trim(), x + q + d + 3, H * 0.7, big * 0.24, red, HEAD, 60, 900, 'left');
      } else { c.save(); c.translate(W / 2, H * 0.6); c.rotate(-0.025); p.text(/^[.\d]/.test(price) && !/[%\u00a2]/.test(price) ? '$' + price : price, 0, 0, H * 0.38, i % 2 ? '#26241f' : red, HAND, W * 0.86, 700); c.restore(); }
      p.text(under, W / 2, H * 0.875, H * 0.09, '#3a362f', SANS, W * 0.8, 700);
      c.strokeStyle = '#b9b4a8'; c.lineWidth = 3; c.strokeRect(1.5, 1.5, W - 3, H - 3); c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1; c.strokeRect(4, 4, W - 8, H - 8);
    }); }
  }
  return { a: A.cv, b: B.cv, cells };
}
