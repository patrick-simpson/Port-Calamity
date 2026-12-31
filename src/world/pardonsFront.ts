// The printing at the front of Pardon's and on its walls: lane numbers, what is on the tills, the sweets by the checkouts, the
// bags, signs, the notice board, rugs and pictures hung where a wall was bare. One canvas, drawn when the store is stocked, on
// flat cards put where tools/blender/pardons_room.py has the things they belong to (same numbers: change them in both).
// And the lenses of the lamps.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FONT, Pen } from './pardonsLabels';
import { bakedLight } from './pardonsStock';
import { PD } from './pardonsSite';

const { HEAD, SANS, SERIF, HAND } = FONT;
const W = 1024, H = 1536, DEG = Math.PI / 180;
type Cell = [number, number, number, number];           // u0, v0, u1, v1 (v up)
type V3 = [number, number, number];

function rnd(seed: number): () => number { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ── The canvas ────────────────────────────────────────────────────────────────
interface Print { tex: THREE.CanvasTexture; sweets: Cell[]; lane: Cell[]; board: Cell; screen: Cell; idle: Cell; pole: Cell; reader: Cell; bag: Cell; closed: Cell; desk: Cell; exit: Cell; staff: Cell; stock: Cell; strips: Cell; notes: Cell; rugs: Cell[]; art: Cell[]; bill: Cell[]; thanks: Cell; hose: Cell }

function print(k: number): Print {
  const cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k;
  const c = cv.getContext('2d')!; c.scale(k, k); c.fillStyle = '#8f8a80'; c.fillRect(0, 0, W, H);
  const r = rnd(6151), p = new Pen(c, r), RED = '#a3262c', CREAM = '#f2ece0', INK = '#26241f';
  let x = 0, y = 0, row = 0;
  const cell = (w: number, h: number, draw: (w: number, h: number) => void): Cell => {
    if (x + w > W) { x = 0; y += row; row = 0; }
    if (y + h > H) console.error('pardons front: no room', w, h);
    c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip(); draw(w, h); c.restore();
    const e = 0.75, o: Cell = [(x + e) / W, 1 - (y + h - e) / H, (x + w - e) / W, 1 - (y + e) / H]; x += w; row = Math.max(row, h); return o;
  };
  // Sweets: a shelf's length of them at a time, in the cartons they came in, each carton open at the front.
  const NAMES = ['Pip & Dot', 'Hob Kettle', 'Ruddy Hen', 'Tansy Field', 'Old Ledger', 'Crunchwell', 'Low Shelf', 'Granny Pratt'], KIND = ['Mints', 'Taffy', 'Nut Bar', 'Gum', 'Drops', 'Licorice', 'Wafers', 'Fudge', 'Jerky', 'Toffee', 'Chews', 'Peanuts'];
  const INKS: [string, string][] = [['#8f2f2a', '#f0dfb8'], ['#2f4a63', '#e7dcc0'], ['#c39a3e', '#3b2412'], ['#3f6348', '#efe6c8'], ['#6d4a34', '#f1ddb0'], ['#d8cfb8', '#8a2c28'], ['#5a4767', '#eadcc6'], ['#b4633a', '#f6ead0'], ['#7f9a9b', '#23363a'], ['#33363c', '#d9b862']];
  let n = 0;
  const sweets = [0, 1, 2, 3].map((q) => cell(W, 104, (w, h) => {
    const m = q === 3 ? 10 : 12, cw = w / m;
    for (let i = 0; i < m; i++) {
      const [g, a] = INKS[(n * 7 + q) % INKS.length], kind = KIND[(n * 5) % KIND.length], name = NAMES[(n * 3) % NAMES.length], X = i * cw; n++;
      if (q % 2 === 0) {        // Bars stood in rows in an open carton: their ends, over its printed lip.
        p.rect(X, 0, cw, h, '#1d1a17');
        const b = 4 + (i % 3);
        for (let j = 0; j < b; j++) { const bx = X + 3 + (j * (cw - 6)) / b, bw = (cw - 6) / b - 1.5, t = r() * 8; p.rect(bx, 3 + t, bw, h, p.grad(bx, 0, bx + bw, 0, [0, 'rgba(0,0,0,0.5)'], [0.3, g], [0.5, g], [1, 'rgba(0,0,0,0.6)'])); p.rect(bx, 3 + t, bw, 4, 'rgba(255,255,255,0.35)'); c.save(); c.translate(bx + bw / 2, h * 0.32 + t); c.rotate(-Math.PI / 2); p.text(kind, 0, 0, Math.min(11, bw * 0.8), a, HEAD, h * 0.42, 900); c.restore(); }
        p.rect(X + 1, h * 0.6, cw - 2, h * 0.4, g); p.rect(X + 1, h * 0.6, cw - 2, 2.5, a); p.text(name, X + cw / 2, h * 0.72, 11, a, SERIF, cw - 10, 700); p.text(kind.toUpperCase(), X + cw / 2, h * 0.86, 15, a, HEAD, cw - 10, 900);
      } else {                  // Bags on a peg or stacked, a window in each.
        p.rect(X, 0, cw, h, '#25211c');
        for (const j of [0, 1]) {
          const bx = X + 2 + (j * cw) / 2, bw = cw / 2 - 3, t = 4 + r() * 6;
          p.rect(bx, t, bw, h, g); p.rect(bx, t, bw, 7, a); p.text(kind.toUpperCase(), bx + bw / 2, h * 0.27 + t * 0.5, 11, a, HEAD, bw - 5, 900); p.text(name, bx + bw / 2, h * 0.4 + t * 0.5, 8, a, SERIF, bw - 5, 700);
          c.save(); c.beginPath(); c.roundRect(bx + 4, h * 0.5, bw - 8, h * 0.38, 6); c.fillStyle = '#e9dfc8'; c.fill(); c.clip();
          const [l1, m1, d1] = ([['#d98a62', '#a4432c', '#5a1c12'], ['#b8c98a', '#6d8a3e', '#33481a'], ['#f3dc9a', '#cfa14a', '#7c5a1c'], ['#a07a5c', '#5e3c26', '#2c180c']] as const)[(n + j) % 4];
          for (let s = 0; s < 22; s++) p.ball(bx + 4 + r() * (bw - 8), h * (0.52 + r() * 0.36), 4.6, l1, m1, d1); c.restore();
          p.rect(bx, t, bw, h, p.grad(bx, 0, bx + bw, 0, [0, 'rgba(0,0,0,0.3)'], [0.25, 'rgba(255,255,255,0.2)'], [0.45, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,0.35)']));
        }
      }
    }
  }));
  const lane = [1, 2, 3, 4, 5, 6, 7, 8].map((d) => cell(128, 118, (w, h) => { p.rect(0, 0, w, h, RED); c.strokeStyle = CREAM; c.lineWidth = 2.5; c.strokeRect(5, 5, w - 10, h - 10); p.text('LANE', w / 2, h * 0.21, 19, CREAM, HEAD, 90, 900); p.text(String(d), w / 2, h * 0.62, 76, CREAM, HEAD, 100, 900); }));
  const board = cell(512, 46, (w, h) => { p.rect(0, 0, w, h, RED); p.text('ONE MORE THING', w * 0.3, h * 0.54, 27, CREAM, HEAD, w * 0.5, 900); p.text('Anything here, 3 for 1.00', w * 0.77, h * 0.55, 18, CREAM, SANS, w * 0.42, 700); });
  const thanks = cell(512, 46, (w, h) => { p.rect(0, 0, w, h, '#a8272c'); p.text('THANK YOU. PLEASE TAKE THE CART BACK.', w / 2, h * 0.54, 25, CREAM, HEAD, w * 0.97, 900); });
  const till = (on: boolean) => (w: number, h: number): void => {
    p.rect(0, 0, w, h, '#17191b'); if (!on) { p.text('LANE CLOSED', w / 2, h * 0.46, 15, '#7d8a86', SANS, w * 0.9, 700); return; }
    p.rect(5, 5, w - 10, h - 10, '#dfe6e3'); p.rect(5, 5, w - 10, 13, '#3a5a68'); p.text('PLU', 11, 12, 9, '#eef2f0', SANS, 60, 700, 'left'); p.text('CASHIER 04', w - 11, 12, 8, '#eef2f0', SANS, 80, 400, 'right');
    for (let j = 0; j < 6; j++) { p.rect(9, 24 + j * 9, 34 + r() * 40, 3.4, '#33413f'); p.rect(w - 36, 24 + j * 9, 20, 3.4, '#33413f'); }
    p.rect(9, h - 32, w * 0.5, 22, '#9db7a4'); p.text('TOTAL', 14, h - 21, 10, '#1f2b28', SANS, 60, 700, 'left'); p.text('14.97', w - 13, h - 20, 20, '#1f2b28', SANS, 70, 700, 'right');
  };
  const screen = cell(160, 118, till(true)), idle = cell(160, 118, till(false));
  const pole = cell(160, 60, (w, h) => { p.rect(0, 0, w, h, '#0f1716'); p.text('YOU SAVE 9.02', w / 2, h * 0.32, 17, '#7fe0c0', SANS, w * 0.9, 700); p.text('TOTAL 14.97', w / 2, h * 0.7, 19, '#7fe0c0', SANS, w * 0.9, 700); });
  const reader = cell(80, 150, (w, h) => { p.rect(0, 0, w, h, '#37383b'); p.rect(8, 9, w - 16, 44, '#b9cbbd'); p.text('INSERT', w / 2, 24, 13, '#20302a', SANS, 60, 700); p.text('CARD', w / 2, 40, 13, '#20302a', SANS, 60, 700); for (let j = 0; j < 12; j++) p.rect(11 + (j % 3) * 20, 62 + Math.floor(j / 3) * 15, 17, 11, '#d8d6cf'); ['#a3322c', '#c9a43c', '#3f7a4c'].forEach((q, j) => p.rect(11 + j * 20, 125, 17, 12, q)); });
  const bag = cell(150, 118, (w, h) => { p.rect(0, 0, w, h, '#f0efeb'); p.text("PARDON'S", w / 2, h * 0.36, 27, RED, HEAD, w * 0.94, 900); p.text('SURPLUS & SALVAGE', w / 2, h * 0.58, 11, RED, SANS, w * 0.9, 700); p.text('Use it twice.', w / 2, h * 0.8, 12, RED, SERIF, w * 0.8, 400); });
  const closed = cell(170, 118, (w, h) => { p.rect(0, 0, w, h, CREAM); p.rect(0, 0, w, 24, RED); p.text('THIS LANE IS', w / 2, 13, 14, CREAM, HEAD, 150, 900); p.text('CLOSED', w / 2, 56, 36, INK, HEAD, 150, 900); p.text('Try the one with the line.', w / 2, 92, 13, INK, SANS, 156, 400); });
  const hose = cell(60, 118, (w, h) => { p.rect(0, 0, w, h, '#b3242a'); c.save(); c.translate(w / 2, h * 0.44); c.rotate(-Math.PI / 2); p.text('EXTINGUISHER', 0, 1, 15, '#fff6ea', HEAD, h * 0.72, 900); c.restore(); c.fillStyle = '#fff6ea'; c.beginPath(); c.moveTo(14, h - 22); c.lineTo(w - 14, h - 22); c.lineTo(w / 2, h - 6); c.fill(); });
  const exit = cell(150, 60, (w, h) => { p.rect(0, 0, w, h, '#f5efe4'); p.text('EXIT', w / 2, h * 0.54, 46, '#c0201c', HEAD, w * 0.86, 900); });
  const staff = cell(180, 60, (w, h) => { p.rect(0, 0, w, h, CREAM); p.text('EMPLOYEES ONLY', w / 2, h * 0.36, 19, INK, HEAD, w * 0.92, 900); p.text('Nothing good back here.', w / 2, h * 0.73, 13, INK, SANS, w * 0.9, 400); });
  const stock = cell(400, 60, (w, h) => { p.rect(0, 0, w, h, '#3b4754'); p.text('STOCKROOM', w * 0.32, h * 0.54, 32, CREAM, HEAD, w * 0.56, 900); p.text('If it is not out here,', w * 0.8, h * 0.34, 15, CREAM, SANS, w * 0.36, 400); p.text('we do not have it.', w * 0.8, h * 0.68, 15, CREAM, SANS, w * 0.36, 400); });
  const desk = cell(620, 78, (w, h) => { p.rect(0, 0, w, h, CREAM); c.strokeStyle = RED; c.lineWidth = 3; c.strokeRect(4, 4, w - 8, h - 8); p.text('SERVICE DESK', w * 0.33, h * 0.53, 45, RED, HEAD, w * 0.58, 900); p.text('Returns, with the receipt.', w * 0.81, h * 0.34, 17, INK, SANS, w * 0.32, 700); p.text('Complaints, in writing.', w * 0.81, h * 0.67, 17, INK, SANS, w * 0.32, 700); });
  // The stockroom seen through a curtain of plastic strips.
  const strips = cell(256, 246, (w, h) => {
    p.rect(0, 0, w, h, p.grad(0, 0, 0, h, [0, '#2c2b29'], [0.6, '#3a3733'], [1, '#524d45']));
    c.filter = 'blur(3px)';
    for (const y0 of [0.2, 0.46, 0.72]) for (let j = 0; j < 7; j++) if (r() < 0.8) p.rect(j * 38 - 6, h * (y0 + r() * 0.05), 33, h * 0.2, p.pick(['#7d6446', '#6c5a42', '#59615f', '#846a48']));
    p.rect(w * 0.3, 0, w * 0.12, h * 0.05, '#fff4d8'); p.rect(0, h * 0.94, w, h * 0.06, '#5f5a50'); c.filter = 'none';
    for (let j = 0; j < 13; j++) { const X = (j * w) / 12.4 - 4 + r() * 3; p.rect(X, 0, w / 12 + 3, h, p.grad(X, 0, X + w / 12, 0, [0, 'rgba(238,236,214,0.62)'], [0.14, 'rgba(214,212,192,0.3)'], [0.7, 'rgba(214,212,192,0.36)'], [1, 'rgba(60,58,48,0.35)'])); }
    p.rect(0, 0, w, h, p.grad(0, h * 0.6, 0, h, [0, 'rgba(70,62,50,0)'], [1, 'rgba(70,62,50,0.35)'])); p.rect(0, 0, w, 7, '#8b8f92');
  });
  const notes = cell(400, 246, (w, h) => {
    p.rect(0, 0, w, h, '#7a5f40'); p.rect(9, 9, w - 18, h - 18, '#b98f5e'); p.grain(w, h, 1500, 0.12, 2);
    const slip = (X: number, Y: number, a: number, l: number, m: number, col: string, title: string, lines: string[], hand = false): void => {
      c.save(); c.translate(X, Y); c.rotate(a); p.rect(-l / 2 + 2, -m / 2 + 3, l, m, 'rgba(30,18,6,0.4)'); p.rect(-l / 2, -m / 2, l, m, col); p.text(title, 0, -m / 2 + 17, 15, INK, hand ? HAND : HEAD, l - 10, hand ? 700 : 900);
      lines.forEach((s, j) => p.text(s, 0, -m / 2 + 36 + j * 14, 11.5, INK, hand ? HAND : SANS, l - 10, 400)); p.ball(0, -m / 2 + 5, 3.4, '#f0a090', '#b8332a', '#5a120c'); c.restore();
    };
    slip(66, 70, -0.04, 104, 92, '#f4efe2', 'HELP WANTED', ['Must be able to lift', 'half a sofa.', 'Ask at the desk.']); slip(182, 62, 0.05, 104, 76, '#f0e39a', 'Found: one glove', ['Left. Brown.', 'We have the time.'], true);
    slip(316, 84, -0.02, 130, 118, '#f6f3ea', 'STORE HOURS', ['Days, yes', 'Nights, also yes', 'Holidays, sorry', 'Snow, bring a shovel']); slip(74, 182, 0.03, 112, 84, '#dfe7ea', 'Boat for sale', ['Floats, most of it.', 'Trailer extra.'], true);
    slip(196, 172, -0.05, 106, 96, '#f4efe2', 'BAKED BEAN SUPPER', ['Saturday, 5 to 7', 'Beans, brown bread', 'More beans']); slip(318, 194, 0.04, 116, 68, '#eccfc4', 'Lost cat', ['Answers to nothing.'], true);
  });
  const rugs = [['#6b2c2a', '#c9ab74', '#2c3a4c', '#e4d6b4'], ['#34475a', '#c7b48c', '#7c3a30', '#e2dac4'], ['#4b5a45', '#d2bd8c', '#7a3a2c', '#e8dcc0']].map(([g, a, b, l], q) => cell(120, 184, (w, h) => {
    p.rect(0, 0, w, h, l); p.rect(3, 5, w - 6, h - 10, g); p.rect(9, 11, w - 18, h - 22, a); p.rect(12, 14, w - 24, h - 28, b); p.rect(20, 22, w - 40, h - 44, a); p.rect(22, 24, w - 44, h - 48, g);
    for (let j = 0; j < 22; j++) for (const X of [16, w - 16]) p.oval(X, 20 + j * ((h - 40) / 21), 2.2, 1.7, j % 2 ? a : l); for (let j = 0; j < 12; j++) for (const Y of [18, h - 18]) p.oval(18 + j * ((w - 36) / 11), Y, 1.7, 2.2, j % 2 ? a : l);
    const dia = (X: number, Y: number, s: number, col: string): void => { c.fillStyle = col; c.beginPath(); c.moveTo(X, Y - s * 1.35); c.lineTo(X + s, Y); c.lineTo(X, Y + s * 1.35); c.lineTo(X - s, Y); c.fill(); };
    if (q === 1) for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) { dia(w * (0.32 + i * 0.18), h * (0.22 + j * 0.14), 8, i % 2 === j % 2 ? b : a); dia(w * (0.32 + i * 0.18), h * (0.22 + j * 0.14), 4, l); }
    else { dia(w / 2, h / 2, 34, a); dia(w / 2, h / 2, 29, b); dia(w / 2, h / 2, 20, l); dia(w / 2, h / 2, 15, g); dia(w / 2, h / 2, 7, a); for (const X of [0.3, 0.7]) for (const Y of [0.2, 0.8]) { dia(w * X, h * Y, 9, b); dia(w * X, h * Y, 4, l); } }
    for (let Y = 0; Y < h; Y += 2) p.rect(0, Y, w, 0.8, 'rgba(20,12,6,0.14)'); p.grain(w, h, 900, 0.09, 1.4);
    for (let X = 2; X < w; X += 3) for (const Y of [0, h - 5]) p.rect(X, Y, 1.2, 5, 'rgba(90,76,54,0.6)');
  }));
  // Pictures in frames, the kind that come with the wall.
  const art = [0, 1, 2, 3].map((q) => cell(150, 112, (w, h) => {
    const f = ['#4a3626', '#8a7448', '#2d2c2a', '#6a4a30'][q]; p.rect(0, 0, w, h, f); p.rect(2, 2, w - 4, 2, 'rgba(255,240,210,0.35)'); p.rect(8, 8, w - 16, h - 16, '#ece6d8');
    c.save(); c.beginPath(); c.rect(17, 16, w - 34, h - 32); c.clip(); const g = h - 16;
    if (q === 0) { p.rect(0, 0, w, h, p.grad(0, 16, 0, g, [0, '#9db4c0'], [0.55, '#e8d2ae'], [0.56, '#5a7684'], [1, '#334a56'])); p.ball(w * 0.72, h * 0.4, 6, '#fff2cc', '#f0c67c', '#e0a85c'); p.rect(24, h * 0.42, 6, 22, '#efeae0'); p.rect(23, h * 0.39, 8, 5, '#8e2f28'); p.oval(27, h * 0.66, 26, 8, '#4b4a44'); }
    else if (q === 1) { p.rect(0, 0, w, h, p.grad(0, 16, 0, g, [0, '#c4ccc0'], [0.5, '#dcd6bc'], [1, '#7f8c5a'])); for (let j = 0; j < 9; j++) { const X = 14 + j * 15, s = 16 + r() * 14; c.fillStyle = ['#44583a', '#566a42', '#33472e'][j % 3]; c.beginPath(); c.moveTo(X, h * 0.62 - s); c.lineTo(X + 9, h * 0.66); c.lineTo(X - 9, h * 0.66); c.fill(); } p.rect(w * 0.55, h * 0.56, 22, 13, '#8e3128'); p.rect(w * 0.55 - 2, h * 0.53, 26, 5, '#4a4642'); }
    else if (q === 2) { p.rect(0, 0, w, h, '#d8cdb8'); p.ball(w * 0.42, h * 0.55, 17, '#ecca84', '#b8803a', '#5e3a16', 20); for (let j = 0; j < 11; j++) { const a = -2.6 + j * 0.2; c.strokeStyle = '#5c6a3e'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(w * 0.42, h * 0.45); c.lineTo(w * 0.42 + Math.cos(a) * 34, h * 0.45 + Math.sin(a) * 26); c.stroke(); p.ball(w * 0.42 + Math.cos(a) * 34, h * 0.45 + Math.sin(a) * 26, 5, '#e8a89a', '#a8483c', '#5a1e18'); } p.rect(0, h * 0.72, w, 30, '#8a6a48'); }
    else { p.rect(0, 0, w, h, '#e4dcc8'); for (const [X, Y, s, k2] of [[0.36, 0.44, 26, '#9a4a36'], [0.62, 0.56, 22, '#3f5a66'], [0.5, 0.36, 13, '#c9a14e']] as const) p.oval(w * X, h * Y, s, s * 0.9, k2, 0.4); p.rect(20, h * 0.7, w - 40, 3, '#2d2c2a'); }
    c.restore(); p.rect(8, 8, w - 16, h - 16, p.grad(0, 0, w, h, [0, 'rgba(255,255,255,0.22)'], [0.3, 'rgba(255,255,255,0.02)'], [1, 'rgba(0,0,0,0.12)']));
  }));
  const BILLS: [string, string, string][] = [['WHAT YOU SEE', 'IS WHAT THERE IS', 'New trucks on Tuesdays. Different things on them.'], ['ALL SALES FINAL', 'NEARLY', 'Bring the receipt and a reason.'], ['WE BOUGHT', 'TOO MANY', 'Again. Look for the red tags.']];
  const bill = BILLS.map(([a, b, d]) => cell(320, 120, (w, h) => { p.rect(0, 0, w, h, CREAM); p.rect(0, h * 0.78, w, h * 0.22, RED); p.text(a, w / 2, h * 0.24, 28, INK, HEAD, w * 0.92, 900); p.text(b, w / 2, h * 0.54, 36, RED, HEAD, w * 0.92, 900); p.text(d, w / 2, h * 0.9, 13, CREAM, SANS, w * 0.94, 700); p.worn(w, h, 0.5); }));
  // What the store's light does to a colour would make it shout (as on the other two sheets).
  c.globalCompositeOperation = 'saturation'; c.fillStyle = 'rgba(128,128,128,0.2)'; c.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { tex, sweets, lane, board, screen, idle, pole, reader, bag, closed, desk, exit, staff, stock, strips, notes, rugs, art, bill, thanks, hose };
}

// ── Where it goes ─────────────────────────────────────────────────────────────
/** Cards, their light in the vertex colours. */
class Cards {
  pos: number[] = []; uv: number[] = []; col: number[] = [];
  /** Corners from the bottom left, round against the clock as it is read. `s`: a shade for each. */
  quad(p: V3[], [u0, v0, u1, v1]: Cell, s: number | number[] = 1, tint: V3 = [1, 1, 1]): void {
    const t = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { const k = typeof s === 'number' ? s : s[i]; this.pos.push(...p[i]); this.uv.push(...t[i]); this.col.push(tint[0] * k, tint[1] * k, tint[2] * k); }
  }
  /** A sign w x h, its middle at `at`, turned by yaw and tipped back by tip (degrees; 0 looks at the lot), `out` in front of there. */
  sign(at: V3, w: number, h: number, yaw: number, c: Cell, s: number | number[] = 1, tip = 0, out = 0): void {
    const m = new THREE.Matrix4().makeRotationY(yaw * DEG).multiply(new THREE.Matrix4().makeRotationX(-tip * DEG));
    this.quad(([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as const).map(([x, y]) => { const v = new THREE.Vector3(x, y, out).applyMatrix4(m); return [v.x + at[0], v.y + at[1], v.z + at[2]] as V3; }), c, s);
  }
  mesh(mat: THREE.Material, name: string): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = name; m.matrixAutoUpdate = false; return m;
  }
}

/** The till's own numbers (tools/blender/pardons_room.py): the middle of each face from the till's place, which way it looks, how far it is tipped, half its depth. */
const TILL = { screen: { at: [0.05, 1.585, 0.02], yaw: 150, tip: 14, out: 0.0165 }, pole: { at: [-0.13, 1.7, 0.2], yaw: 90, tip: 6, out: 0.0238 }, reader: { at: [0.24, 1.275, -0.24], yaw: 105, tip: 48, out: 0.0162 } } as const;

/** Everything printed, as one group in the store's frame. */
export function front(low: boolean): THREE.Group {
  const P = print(low ? 0.6 : 1), r = rnd(977), f = new Cards(), b = new Cards(), D = -PD.SD + 0.3, open = new Set(low ? [0, 3] : [0, 2, 3, 5]);
  PD.LANES.forEach((lx, i) => {
    const on = open.has(i), rx = lx + 0.4, rz = -2.65;
    for (const [z, yaw] of [[-7.0535, 0], [-7.1465, 180]] as const) f.sign([lx + 0.4, 2.875, z], 0.6, 0.55, yaw, P.lane[i], on ? 1.75 : 0.8);
    const put = (t: (typeof TILL)[keyof typeof TILL], w: number, h: number, c: Cell, s: number): void => f.sign([rx + t.at[0], t.at[1], rz + t.at[2]], w, h, t.yaw, c, s, t.tip, t.out);
    put(TILL.screen, 0.335, 0.245, on ? P.screen : P.idle, on ? 1.5 : 1); put(TILL.pole, 0.19, 0.07, P.pole, on ? 1.5 : 0.5); put(TILL.reader, 0.078, 0.162, P.reader, 1);
    // (Hung on the front of the lane's post, where the line would come up to it. Its back is plain.)
    if (!on) { const [u0, v0, u1, v1] = P.closed; f.sign([lx + 0.4, 1.52, -7.152], 0.44, 0.305, 180, P.closed); f.sign([lx + 0.4, 1.52, -7.148], 0.44, 0.305, 0, [u0 + (u1 - u0) * 0.02, v0 + (v1 - v0) * 0.02, u0 + (u1 - u0) * 0.05, v0 + (v1 - v0) * 0.1], 0.7); }
    // The store's name on the bags: on the outside of each, either side of its fold.
    for (let a = 0; a < 3; a++) {
      const t = (a * 2 * Math.PI) / 3 + 0.35, c = Math.cos(t), s = Math.sin(t);
      const at = (k: number, j: number, q: number): V3 => {          // k: 0 left edge, 1 the fold, 2 right edge; j: height on the bag; q: how far to the fold
        const [y, hw, hd] = ([[0.985, 0.132, 0.062], [1.16, 0.126, 0.05], [1.3, 0.118, 0.022]] as const)[j], one = (n: number): [number, number] => [0.165 + hd * [1, 1.25, 1][n] + 0.006 * Math.sin(n * 2.1 + j + 1 + a), hw * (n - 1)];
        const [u0, v0] = one(k), [u1, v1] = one(1), u = u0 + (u1 - u0) * q + 0.004, v = v0 + (v1 - v0) * q; return [lx + 1.15 + c * u - s * v, y, -2.95 + s * u + c * v];
      };
      const [u0, v0, u1, v1] = P.bag, um = (u0 + u1) / 2;
      // (Seen from outside, across the bag runs the other way.)
      f.quad([at(2, 0, 0.15), at(1, 0, 0), at(1, 1, 0), at(2, 1, 0.15)], [u0, v0, um, v1], [0.62, 0.68, 0.8, 0.76]); f.quad([at(1, 0, 0), at(0, 0, 0.15), at(0, 1, 0.15), at(1, 1, 0)], [um, v0, u1, v1], [0.68, 0.62, 0.76, 0.8]);
    }
    // The sweets, tier by tier: cartons pushed in more or less, some half empty.
    const cx = lx + 3.35, cz = -5.7;
    for (const sx of [-1, 1]) {
      const yaw = sx * 90; f.sign([cx + sx * 0.1802, 1.516, cz], 1.5, 0.115, yaw, P.board, 1);
      for (let q = 0; q < 4; q++) {
        const y = [0.2, 0.52, 0.84, 1.16][q], n = low ? 3 : 6, strip = P.sweets[(q + i + (sx > 0 ? 1 : 0)) % 4], turn = Math.floor(r() * n);
        for (let j = 0; j < n; j++) {
          const k = (j + turn) % n, u0 = strip[0] + ((strip[2] - strip[0]) * k) / n, u1 = strip[0] + ((strip[2] - strip[0]) * (k + 1)) / n, h = 0.16 + r() * 0.075, X = 0.158 - r() * 0.03, L = 1.55 / n;
          const z0 = cz + sx * (0.775 - j * L), z1 = z0 - sx * (L - 0.006), x0 = cx + sx * X, x1 = cx + sx * 0.03, y0 = y + 0.001, y1 = y0 + h, sh = 0.93 + r() * 0.1;
          f.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [u0, strip[1], u1, strip[3]], [0.8 * sh, 0.8 * sh, sh, sh]);
          const e = strip[3] - (strip[3] - strip[1]) * 0.1;
          f.quad([[x0, y1, z0], [x0, y1, z1], [x1, y1 - 0.01, z1], [x1, y1 - 0.01, z0]], [u0, e, u1, strip[3]], [0.95, 0.95, 0.35, 0.35]);
          if (!low) for (const [z, m] of [[z0, 0], [z1, 1]] as const) { const o = m ? [x0, x1] : [x1, x0]; f.quad([[o[0], y0, z], [o[1], y0, z], [o[1], y1, z], [o[0], y1, z]], [u0, strip[1], u0 + 0.004, strip[1] + 0.02], m ? [0.6, 0.25, 0.3, 0.7] : [0.25, 0.6, 0.7, 0.3]); }
        }
      }
    }
  });
  f.sign([4, 0.6, -5.5965], 3.0, 0.38, 0, P.desk);
  for (const x of [5, 18]) for (const [z, yaw] of [[-1.215, 180], [-1.185, 0]] as const) f.sign([x, 3.12, z], 0.55, 0.22, yaw, P.exit, 1.6);
  f.sign([0.335, 1.62, -3.1], 1.7, 1.05, 90, P.notes);
  f.sign([40, 3.225, -0.325], 7.6, 0.4, 180, P.thanks); f.sign([60, 3.225, -0.325], 7.6, 0.4, 180, P.thanks);
  // The back wall and the two ends.
  for (const x of [21.2, 67.2]) b.sign([x, 1.15, D + 0.012], 2.4, 2.3, 0, P.strips, [0.75, 0.75, 1, 1]);
  b.sign([6.5, 2.09, D + 0.03], 0.62, 0.21, 0, P.staff); b.sign([42.2, 2.6, D + 0.015], 2.0, 0.3, 0, P.stock); b.sign([39.6, 2.62, D + 0.02], 0.55, 0.22, 0, P.exit, 1.6);
  [48.8, 50.95, 53.1, 55.25, 57.4].forEach((x, i) => b.sign([x, 1.66, D + 0.03], 1.66, 2.5, 0, P.rugs[i % 3], [0.9, 0.9, 1, 1]));
  for (const [x, z, n] of [[18.9, D, 1], [45.2, D, 1], [35, -14.15, -1], [59, -26.15, -1]] as const) b.sign([x, 1.74, z + n * 0.012], 0.15, 0.3, n > 0 ? 0 : 180, P.hose);
  const wx = PD.SW - 0.3 - 0.02;
  for (let i = 0; i < 9; i++) b.sign([wx, 1.75 + [0, 0.42, -0.1][i % 3], -32.6 - i * 1.75], 1.05 + (i % 2) * 0.2, 0.78 + (i % 2) * 0.15, -90, P.art[(i * 3) % 4]);
  [[-14, 0], [-22, 1], [-53, 2]].forEach(([z, i]) => b.sign([wx, 2.15, z], 2.6, 0.98, -90, P.bill[i]));
  [[-15, 2], [-28, 0], [-45, 1]].forEach(([z, i]) => b.sign([0.32, 2.15, z], 2.6, 0.98, 90, P.bill[i]));
  [[12.5, 1], [30.5, 2]].forEach(([x, i]) => b.sign([x, 2.15, D + 0.02], 2.6, 0.98, 0, P.bill[i]));
  const mat = bakedLight(new THREE.MeshBasicMaterial({ map: P.tex, vertexColors: true, fog: false }), 'obj'), g = new THREE.Group();
  g.name = 'pk-front'; g.matrixAutoUpdate = false; g.add(f.mesh(mat, 'pk-front:lanes'), b.mesh(mat, 'pk-front:walls'));
  // The backs and sides of what hangs free, and the board's frame: plain.
  const boxes = [5, 18].flatMap((x) => [new THREE.BoxGeometry(0.58, 0.25, 0.026).translate(x, 3.12, -1.2), new THREE.BoxGeometry(0.02, 0.07, 0.02).translate(x, 3.27, -1.2)]);
  boxes.push(new THREE.BoxGeometry(0.03, 1.09, 1.74).translate(0.317, 1.62, -3.1));
  const grey = boxes.length * 24;
  // Yellow lines before the overhead door at the far end: nothing is ever put there.
  const [k0, k1, kz, kd] = [72.4, 77.6, -0.7, 3.4], line = (w: number, d: number, x: number, z: number): void => { boxes.push(new THREE.BoxGeometry(w, 0.004, d).translate(x, 0.046, z)); };
  for (const z of [kz, kz - kd]) line(k1 - k0, 0.1, (k0 + k1) / 2, z); for (const x of [k0, k1]) line(0.1, kd, x, kz - kd / 2);
  for (let k = 0; k < 5; k++) { const w = Math.hypot(kd, 0.9) - 0.1; boxes.push(new THREE.BoxGeometry(0.1, 0.004, w).rotateY(0.26).translate(k0 + 0.7 + k * 0.95, 0.046, kz - kd / 2)); }
  const bg = mergeGeometries(boxes)!, n = bg.getAttribute('normal'), col = new Float32Array(n.count * 3); for (let i = 0; i < n.count; i++) { if (i < grey) col.fill(0.34 + 0.12 * n.getY(i), i * 3, i * 3 + 3); else col.set([0.62, 0.42, 0.06], i * 3); }
  bg.setAttribute('color', new THREE.BufferAttribute(col, 3)); bg.deleteAttribute('uv');
  const frames = new THREE.Mesh(bg, bakedLight(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), 'obj')); frames.name = 'pk-front:frames'; frames.matrixAutoUpdate = false; g.add(frames);
  return g;
}

/** The lamps in the ceiling: a white frame, a pane of prisms, two tubes behind it. Two have gone yellow and one has gone out. */
export function lens(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.88, 1.8), fog: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPd = { value: new THREE.Vector2(PD.XE, PD.ZF) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uPd; varying vec2 vPd;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPd = uPd - (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPd;').replace('#include <color_fragment>', `#include <color_fragment>
{ vec2 st = vec2(3.6, 2.4), o = vec2(2.4, -1.2), id = floor((vPd - o) / st + 0.5), q = vPd - o - id * st, e = vec2(0.3, 0.6) - abs(q);
  float px = max(fwidth(q.x), fwidth(q.y)), d = min(e.x, e.y), pane = smoothstep(0.03 - px, 0.03 + px, d), h = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5);
  float lit = 0.8 + 0.42 * exp(-pow((abs(q.x) - 0.13) / 0.075, 2.0)); lit *= mix(1.0, 0.86, smoothstep(0.1, 0.03, e.y));
  lit *= 1.0 + 0.1 * smoothstep(0.012, 0.004, px) * sin(q.x * 420.0) * sin(q.y * 420.0);
  vec3 c = diffuseColor.rgb * lit * (h < 0.004 ? vec3(0.3, 0.3, 0.31) : h > 0.995 ? vec3(1.0, 0.86, 0.6) : vec3(1.0));
  diffuseColor.rgb = mix(vec3(0.86, 0.86, 0.84) * (0.72 + 0.28 * smoothstep(0.0, 0.008 + px, d) * smoothstep(0.0, 0.006 + px, abs(d - 0.03))), c, pane);
}`);
  };
  m.customProgramCacheKey = () => 'pd-lens';
  return m;
}
