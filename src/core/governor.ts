// Quality that chooses itself (milestone 6, section 3). Two halves:
//
// THE STARTING PRESET (pickQuality). `?q=low|medium|high` wins and switches the
// governor off; then a preset the player picked in the menu, the same; otherwise
// Auto. Auto reads what the browser will say for nothing (a finger for a pointer,
// the screen's size, device memory, core count, pixel ratio), and on the first
// visit times a small synthetic frame for about a fifth of a second on a canvas
// that is never attached to the page: a lit, textured, three-deep surface into
// a half-float target, then a twelve-tap composite, read back so the time is the
// GPU's. The score is kept in localStorage with the GPU's name, so it runs once
// per machine. A preset decides how the world is BUILT (density, materials,
// models), so it cannot change without a reload: everything after this is the
// governor's.
//
// THE GOVERNOR. It watches the real loop's frame intervals in half-second
// buckets and judges each by its mean with the worst twentieth of frames left
// out, and by the share of frames that ran long, so one bad frame (a model arriving, a level-of-detail swap, the
// reflection cube's six frames) never counts. A second and a half of slow frames in a row (one
// second if very slow) and it takes one step down the ladder, and a second later the next if it is still slow:
//
//   pixel ratio, a twentieth at a time (small enough not to be seen), to a floor
//   the shadow map at half its edge (a shorter shadow reach was measured too: it bought nothing, so it is not a step)
//   ambient occlusion off
//   FXAA alone instead of a multisampled scene target
//   the next preset down: a note for the next load, and one more notch of pixels now
//
// It climbs back the same way, never above the full preset it started from: at
// once when frames show real room (a fifth under the budget for five seconds,
// which only an unpaced loop or a fast display can show), and otherwise by trying
// one step after eight smooth seconds. A try that has to be taken back within
// half a minute doubles the wait for that step (to five minutes), so it cannot
// swing. The budget is 60 frames a second whatever the display's rate. If four
// steps down buy nothing, the limit is not the picture (a display held at 30, a
// processor that cannot keep up): it goes back to where it began and accepts the
// rate it has for a minute, then two, then four. Where the card's own stopwatch shows that already, it does not try. It is deaf for the first seconds after load and after the title
// card, after a resize, and when the tab comes back.
//
// ABOVE THE PRESET (Dec 24, core/extras.ts). With the whole preset on the screen and room to spare for a good while,
// Auto adds to it, one rung at a time: pixels, sun shadows, reflections, then the next preset's finish and view. A frame's
// length cannot show room on a 60 Hz display, so it goes by what a frame costs (core/meter.ts): the next rung must fit in
// well under the display's own pace, by what it is known to cost. A rung taken back within a minute may be tried once
// more much later; twice (three times, if it had lasted longer), and it stays off for the visit. A phone that has had to step back is given minutes to cool, and
// longer each time. Nothing is ever added over a preset, or an option, the player has chosen.
//
// THE OPENING TEST (look). Behind the title card, once the card can be lifted, the real town is timed: a dozen frames when
// they agree with what was kept from last time, three dozen when not. Too heavy, and the picture is eased before the game is
// begun; as it was, and what the last visit had room for is put back early. The card never waits for it.
//
// What a change costs (measured, scratch/m6/notes-governor-nov20.txt): a pixel
// ratio step and the antialiasing switch rebuild the scene target; the shadow
// map's size rebuilds the map; occlusion is free. None costs more than one or two frames.

import type { Quality } from './api';
import type { Game } from './game';
import { readGfx, savedQuality, writeGfx, type GfxNote, type QualityPick } from '../game/save';
import { gfx } from './gfx';
import { Extras } from './extras';
import { Meter } from './meter';

type Name = Quality['name'];
const ORDER: Name[] = ['low', 'medium', 'high'];

export const PRESETS: Record<Name, Quality> = {
  low: { name: 'low', pixelRatio: 1.5, antialias: false, shadows: true, sunShadows: false, shadowSize: 1024, drawDist: 520, density: 0.5 },
  medium: { name: 'medium', pixelRatio: 1.5, antialias: true, shadows: true, sunShadows: true, shadowSize: 2048, drawDist: 800, density: 0.8 },
  high: { name: 'high', pixelRatio: 2, antialias: true, shadows: true, sunShadows: true, shadowSize: 2048, drawDist: 1100, density: 1 },
};

// ── The starting preset ──────────────────────────────────────────────────────

export interface Hints {
  /** The pointer is a finger and no mouse or trackpad is attached. */
  touch: boolean;
  /** The screen's shorter side and its area, in CSS pixels and millions of them. */
  minScreen: number;
  screenMpx: number;
  windowMpx: number;
  /** GB, where the browser says (Chrome only, and never more than 8). */
  mem: number | null;
  cores: number | null;
  dpr: number;
}

/**
 * A touch screen narrower than this (CSS px, short side) is a phone; at or above it, a tablet or a touch laptop. 600, not
 * 700 (Nov 23): an 11-inch Android tablet such as a Galaxy Tab S9 is 640 CSS px on its short side; phones are 360-480.
 */
const PHONE_SCREEN = 600;

/** A phone: a finger for a pointer on a screen under PHONE_SCREEN on its short side. */
export function isPhone(h: Hints): boolean { return h.touch && h.minScreen < PHONE_SCREEN; }

/**
 * What a phone or tablet GPU's name says about it, where the browser gives the name (Chrome on Android does; Safari
 * says only "Apple GPU", which is 'unknown' and left to the benchmark). Capable: Adreno 7xx/8xx and the X series,
 * Mali-G7xx/G9xx, Immortalis, Xclipse, a named recent Apple chip. Weak: Adreno up to 6xx, Mali-G5x and G71/G72, the
 * Mali-T and 400 series, PowerVR, VideoCore. Between (Mali-G6x/G6xx, G76-G78, Tegra): the benchmark decides.
 */
export type MobileTier = 'capable' | 'weak' | 'unknown';
export function mobileTier(s: string): MobileTier {
  if (/immortalis|xclipse/i.test(s)) return 'capable';
  if (/adreno/i.test(s)) {
    if (/adreno\D*x\d/i.test(s)) return 'capable';
    const m = /adreno\D*(\d{3})/i.exec(s);
    return m && +m[1] >= 700 ? 'capable' : m ? 'weak' : 'unknown';
  }
  const g = /mali[-\s]*g(\d{2,3})/i.exec(s);
  if (g) {
    const d = g[1];
    if (d.length === 3) return d[0] === '7' || d[0] === '9' ? 'capable' : d[0] === '6' ? 'unknown' : 'weak';
    return d[0] === '5' || d === '71' || d === '72' || d === '31' ? 'weak' : 'unknown';
  }
  if (/mali|powervr|sgx|videocore/i.test(s)) return 'weak';
  const a = /apple\s*a(\d+)/i.exec(s);
  if (a) return +a[1] >= 14 ? 'capable' : 'weak';
  if (/apple\s*m\d/i.test(s)) return 'capable';
  return 'unknown';
}

function readHints(): Hints {
  const mm = (q: string): boolean => { try { return matchMedia(q).matches; } catch { return false; } };
  const nav = navigator as Navigator & { deviceMemory?: number };
  const sw = screen.width || innerWidth, sh = screen.height || innerHeight;
  const minScreen = Math.min(sw, sh);
  return {
    touch: mm('(pointer: coarse)') && (!mm('(any-pointer: fine)') || minScreen < 600),
    minScreen, screenMpx: sw * sh / 1e6, windowMpx: innerWidth * innerHeight / 1e6,
    mem: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    cores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    dpr: devicePixelRatio || 1,
  };
}

type GpuClass = 'software' | 'mobile' | 'integrated' | 'discrete' | 'unknown';
export function gpuClass(s: string): GpuClass {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(s)) return 'software';
  if (/adreno|mali|powervr|videocore|tegra|xclipse|sgx/i.test(s)) return 'mobile';
  if (/nvidia|geforce|quadro|rtx|gtx|radeon\s*(\(tm\))?\s*(rx|pro)|arc\s*(\(tm\))?\s*[ab]\d|apple m\d/i.test(s)) return 'discrete';
  if (/intel|iris|uhd|hd graphics|radeon|vega/i.test(s)) return 'integrated';
  return 'unknown';
}

export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
  } catch { return ''; }
}

// Big enough that the GPU's work, not the round trip to it, is what gets timed: at 1280 x 720 and three layers a frame
// was 2.3 ms on the reference laptop and read anywhere from 2.3 to 5.6.
const BENCH_W = 1920, BENCH_H = 1080, BENCH_LAYERS = 4;
/**
 * The benchmark's score on the machine the presets were tuned on (Iris Xe, ANGLE/D3D11), ms: 4.0 to 5.0 there in
 * fifteen runs, 4.1 to 5.0 at boot (scratch/m6/benchnoise.mjs), and once 7.4 straight after other pages had closed.
 * A machine's frame is predicted as that machine's score over this, times the model below.
 */
const REF_SCORE = 4.5;
/** The real loop on that machine, downtown: ms that do not depend on the pixel count, and ms per million pixels. */
const MODEL: Record<Name, [number, number]> = { high: [7.5, 3.7], medium: [6, 2.6], low: [4, 1.2] };
const BUDGET = 1000 / 60;

export interface BenchResult { score: number; /** The quickest and the middle frame, for judging the measurement itself. */ best: number; median: number; frames: number; took: number; gpu: string }

/**
 * The phone's run: a third of the work a frame (1280 x 720, three deep) for at most 90 ms, so a slow phone is not held
 * for a second or warmed up before it starts. Its time is scaled by the work (x3) to the desktop run's units, which
 * is exact where the GPU's work is the whole time (a phone) and pessimistic where the round trip counts (this laptop
 * read 2.3 ms there, 6.9 scaled, against 4.5 for the full run).
 */
const PHONE_BENCH = { w: 1280, h: 720, layers: 3, ms: 90, frames: 40 };
const FULL_BENCH = { w: BENCH_W, h: BENCH_H, layers: BENCH_LAYERS, ms: 150, frames: 80 };

/** Time a small representative frame on a canvas nobody sees. Null if WebGL 2 will not start: the hints decide alone. */
export function benchmark(phone = false): BenchResult | null {
  const t0 = performance.now();
  const B = phone ? PHONE_BENCH : FULL_BENCH;
  const BW = B.w, BH = B.h, LAYERS = B.layers, scaleBy = (BENCH_W * BENCH_H * BENCH_LAYERS) / (BW * BH * LAYERS);
  const c = document.createElement('canvas');
  c.width = BW; c.height = BH;
  let gl: WebGL2RenderingContext | null = null;
  try { gl = c.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }); } catch { gl = null; }
  if (!gl) return null;
  const g = gl;
  try {
    const gpu = gpuName(g);
    const half = !!g.getExtension('EXT_color_buffer_float') || !!g.getExtension('EXT_color_buffer_half_float');
    const program = (vs: string, fs: string): WebGLProgram => {
      const p = g.createProgram()!;
      for (const [type, src] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]] as [number, string][]) {
        const s = g.createShader(type)!;
        g.shaderSource(s, '#version 300 es\nprecision highp float;\n' + src);
        g.compileShader(s);
        g.attachShader(p, s);
      }
      g.bindAttribLocation(p, 0, 'p');
      g.linkProgram(p);
      if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error('benchmark shader: ' + g.getProgramInfoLog(p));
      return p;
    };
    // A surface with a base colour, a normal map, GGX highlights, a nine-tap soft shadow and fog: what a street costs per pixel.
    const scene = program(`
in vec2 p; uniform float uLayer; out vec2 vUv; out vec3 vPos;
void main() { vUv = p; vec2 q = p * 2.0 - 1.0; float h = sin(p.x * 37.0 + uLayer) * cos(p.y * 29.0) * 0.02;
  vPos = vec3(q * 40.0, h); gl_Position = vec4(q.x, q.y + h, 0.5, 1.0); }`, `
uniform sampler2D tNoise; uniform float uLayer; in vec2 vUv; in vec3 vPos; out vec4 o;
void main() {
  vec2 uv = vUv * 8.0 + uLayer * 0.37;
  vec3 a = texture(tNoise, uv).rgb;
  vec3 n = normalize(vec3(texture(tNoise, uv * 2.1).rg - 0.5, 1.0));
  float rough = 0.3 + 0.6 * texture(tNoise, uv * 0.5).b;
  vec3 L = normalize(vec3(0.4, 0.5, 0.75)), V = normalize(vec3(-vPos.xy * 0.01, 1.0)), H = normalize(L + V);
  float nl = max(dot(n, L), 0.0), nh = max(dot(n, H), 0.0), nv = max(dot(n, V), 1e-3);
  float a2 = rough * rough * rough * rough, d = nh * nh * (a2 - 1.0) + 1.0, D = a2 / (3.14159 * d * d);
  float k = (rough + 1.0) * (rough + 1.0) / 8.0, G = (nl / (nl * (1.0 - k) + k)) * (nv / (nv * (1.0 - k) + k));
  vec3 F = vec3(0.04) + 0.96 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float sh = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) sh += step(0.35, texture(tNoise, vUv * 3.0 + vec2(x, y) / 256.0 + uLayer).a);
  vec3 c = (a / 3.14159 + D * G * F / (4.0 * nv + 1e-3)) * nl * (0.3 + 0.7 * sh / 9.0) * 3.0 + a * 0.25;
  o = vec4(mix(vec3(0.6, 0.7, 0.8), c, exp(-dot(vPos.xy, vPos.xy) * 0.0004)), 1.0);
}`);
    const post = program(`
in vec2 p; out vec2 vUv;
void main() { vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`, `
uniform sampler2D tScene; in vec2 vUv; out vec4 o;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 12; i++) { float a = float(i) * 2.4; c += texture(tScene, vUv + vec2(cos(a), sin(a)) * 0.004 * float(i + 1) / 12.0).rgb; }
  c /= 12.0; c = c / (1.0 + c);
  o = vec4(pow(c, vec3(0.4545)), 1.0);
}`);
    // A 160 x 160 grid, drawn four deep: 200 thousand triangles.
    const N = 160, verts = new Float32Array((N + 1) * (N + 1) * 2), idx = new Uint16Array(N * N * 6);
    for (let y = 0, i = 0; y <= N; y++) for (let x = 0; x <= N; x++) { verts[i++] = x / N; verts[i++] = y / N; }
    for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = y * (N + 1) + x, b = a + 1, d = a + N + 1, e = d + 1;
      idx[i++] = a; idx[i++] = b; idx[i++] = d; idx[i++] = b; idx[i++] = e; idx[i++] = d;
    }
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, verts, g.STATIC_DRAW);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, idx, g.STATIC_DRAW);

    const noise = new Uint8Array(256 * 256 * 4);
    let seed = 1234567;
    for (let i = 0; i < noise.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; noise[i] = seed >>> 24; }
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, g.createTexture());
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 256, 256, 0, g.RGBA, g.UNSIGNED_BYTE, noise);
    g.generateMipmap(g.TEXTURE_2D);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);

    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, g.createTexture());
    const fbo = g.createFramebuffer();
    g.bindFramebuffer(g.FRAMEBUFFER, fbo);
    const target = (float: boolean): boolean => {
      g.texImage2D(g.TEXTURE_2D, 0, float ? g.RGBA16F : g.RGBA8, BW, BH, 0, g.RGBA, float ? g.HALF_FLOAT : g.UNSIGNED_BYTE, null);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, g.getParameter(g.TEXTURE_BINDING_2D) as WebGLTexture, 0);
      return g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE;
    };
    if (!(half && target(true)) && !target(false)) throw new Error('benchmark target');

    g.useProgram(scene);
    g.uniform1i(g.getUniformLocation(scene, 'tNoise'), 0);
    const uLayer = g.getUniformLocation(scene, 'uLayer');
    g.useProgram(post);
    g.uniform1i(g.getUniformLocation(post, 'tScene'), 1);
    g.viewport(0, 0, BW, BH);
    g.disable(g.DEPTH_TEST);
    const px = new Uint8Array(4);
    const frame = (): void => {
      g.bindFramebuffer(g.FRAMEBUFFER, fbo);
      g.useProgram(scene);
      for (let l = 0; l < LAYERS; l++) { g.uniform1f(uLayer, l); g.drawElements(g.TRIANGLES, idx.length, g.UNSIGNED_SHORT, 0); }
      g.bindFramebuffer(g.FRAMEBUFFER, null);
      g.useProgram(post);
      g.drawElements(g.TRIANGLES, idx.length, g.UNSIGNED_SHORT, 0);
      // Reading one pixel back is the only wait every browser honours.
      g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
    };
    frame(); frame(); if (phone) { frame(); frame(); } // the first two pay for compiling and for first use; a phone's GPU also has to wake
    const times: number[] = [], tb = performance.now();
    while (times.length < B.frames && (performance.now() - tb < B.ms || times.length < 3)) {
      const a = performance.now();
      frame();
      times.push(performance.now() - a);
      if (times[times.length - 1] > 120) break;
    }
    // The lower quartile: whatever else the machine was doing can only have added time.
    times.sort((a, b) => a - b);
    return { score: Math.max(0.05, times[times.length >> 2] * scaleBy), best: times[0] * scaleBy, median: times[times.length >> 1] * scaleBy, frames: times.length, took: performance.now() - t0, gpu };
  } catch {
    return null;
  } finally {
    g.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export interface QualityChoice {
  quality: Quality;
  /** Auto is in charge: the governor runs. */
  auto: boolean;
  /** `?q=` said so; the menu's setting waits for a load without it. */
  forced: boolean;
  /** Ratio notches to start below the full preset, from the prediction. */
  notch: number;
  why: string;
  gpu: string;
  score: number | null;
  /** How long the benchmark held the page this load, ms: 0 when it did not run. */
  benchMs: number;
  hints: Hints;
  /** A tier the player fixed, with the governor still easing the picture under it (Settings > Graphics > Adjust itself); no "next load" step. */
  pinned?: boolean;
  /** Started a preset higher than measured, because the last visits had everything there is above the lower one and room left. */
  raised?: boolean;
}

/** The ratio notches a session may use: twentieths of the preset's ratio, to a floor that depends on how dense the screen is. */
function ratioNotches(q: Quality, dpr: number): number[] {
  const r0 = Math.min(dpr, q.pixelRatio);
  const floor = q.name === 'low' ? (r0 >= 1.25 ? 0.5 : 0.7) : r0 >= 1.25 ? 0.6 : 0.8, out: number[] = [];
  for (let k = 95; k >= floor * 100 - 1; k -= 5) out.push(k / 100);
  return out;
}

function predict(name: Name, mpx: number, rel: number): number {
  return (MODEL[name][0] + MODEL[name][1] * mpx) * rel;
}

function decide(h: Hints, gpu: string, score: number | null, cap: Name | undefined): { name: Name; notch: number; why: string; byScore?: boolean } {
  const cls = gpuClass(gpu);
  const desktopClass = (cls === 'integrated' || cls === 'discrete') && h.minScreen >= 700 && (h.mem === null || h.mem >= 8);
  if (h.touch && !desktopClass) return handheld(h, gpu, score, cap);
  if (cls === 'software') return { name: 'low', notch: 0, why: `no graphics hardware (${gpu})` };
  if ((h.mem !== null && h.mem <= 2) || (h.cores !== null && h.cores <= 2)) return { name: 'low', notch: 0, why: `${h.mem ?? '?'} GB of memory, ${h.cores ?? '?'} cores` };
  let top: Name = 'high', limit = '';
  // (Touch alone keeps an integrated GPU off high, not a graphics card: a touch laptop such as a Surface with an RTX 4050 says
  // pointer: coarse and no fine pointer at all, QA Nov 23.)
  if ((h.mem !== null && h.mem <= 4) || (h.cores !== null && h.cores <= 4 && cls !== 'discrete') || (h.touch && cls !== 'discrete')) { top = 'medium'; limit = `; ${h.mem ?? '?'} GB, ${h.cores ?? '?'} cores${h.touch ? ', touch' : ''} keep it off high`; }
  if (cap && ORDER.indexOf(cap) < ORDER.indexOf(top)) { top = cap; limit = `; it could not hold ${ORDER[ORDER.indexOf(cap) + 1]} last time`; }
  if (score === null) {
    // No measurement: a named graphics card gets the benefit of the doubt, anything else the middle.
    const name: Name = cls === 'discrete' ? top : ORDER[Math.min(ORDER.indexOf(top), 1)];
    return { name, notch: 0, why: `not measured (${gpu || 'GPU unnamed'})${limit}` };
  }
  const rel = Math.max(0.15, score / REF_SCORE);
  for (let i = ORDER.indexOf(top); i >= 1; i--) {
    const name = ORDER[i], q = PRESETS[name], r0 = Math.min(h.dpr, q.pixelRatio);
    // The preset is for the whole visit, so it is judged at full screen, and by what the governor could make of it:
    // `high` has to fit with a fifth of the pixels and the cheap levers given up, `medium` at the foot of its ladder.
    // Generous on purpose. The benchmark has read two thirds too slow on a busy machine (see REF_SCORE); a preset that proves too heavy is eased by the governor within half a minute and replaced at the next
    // load, while nothing but one second measurement corrects a preset that is too light.
    const eased = name === 'high' ? predict(name, h.screenMpx * r0 * r0 * 0.64, rel) * 0.86 : predict(name, h.screenMpx * r0 * r0 * 0.49, rel) * 0.75;
    if (eased > BUDGET) continue;
    const scales = [1, ...ratioNotches(q, h.dpr)];
    let notch = 0;
    // Pixels are given up at the start only where the prediction is well over (a dense screen): the measurement is
    // good to a tenth or so, and a frame that is a little long is the governor's to find within seconds.
    while (notch < scales.length - 1 && predict(name, h.windowMpx * (r0 * scales[notch]) ** 2, rel) > BUDGET * 1.15) notch++;
    const now = predict(name, h.windowMpx * (r0 * scales[notch]) ** 2, rel);
    return { name, notch, why: `benchmark ${score.toFixed(1)} ms (reference ${REF_SCORE}): about ${now.toFixed(0)} ms a frame at ${name}${notch ? `, ${Math.round(scales[notch] * 100)}% pixels` : ''}${limit}` };
  }
  return { name: 'low', notch: 0, why: `benchmark ${score.toFixed(1)} ms (reference ${REF_SCORE}): too slow for medium${limit}` };
}

/**
 * A phone, or a tablet, or a touch screen without a desktop's GPU and memory. Weak GPUs (by name), 2 GB of memory
 * and no graphics hardware get low at once; otherwise the benchmark decides, with a phone's processor counted as
 * PHONE_CPU times this laptop's for the part of a frame the GPU does not do, and a margin for heat (a phone that
 * holds 60 for a minute may not for ten). A phone tops out at medium; a tablet may reach high where its memory,
 * GPU and the measurement all allow it. Unmeasured, a GPU known to be capable gets medium and anything else low.
 */
const PHONE_CPU = 1.8, TABLET_CPU = 1.5, HEAT = 0.85;
function handheld(h: Hints, gpu: string, score: number | null, cap: Name | undefined): { name: Name; notch: number; why: string; byScore?: boolean } {
  const phone = isPhone(h), cls = gpuClass(gpu), tier = mobileTier(gpu);
  const what = `${phone ? 'a phone' : 'a touch screen'} (${Math.round(h.minScreen)} px short side, ${gpu || 'GPU unnamed'})`;
  if (cls === 'software') return { name: 'low', notch: 0, why: `${what}: no graphics hardware` };
  if (h.mem !== null && h.mem <= 2) return { name: 'low', notch: 0, why: `${what}: ${h.mem} GB of memory` };
  if (tier === 'weak') return { name: 'low', notch: 0, why: `${what}: an older mobile GPU` };
  let top: Name = phone ? 'medium' : 'high', limit = '';
  if (top === 'high' && ((h.mem !== null && h.mem <= 4) || cls === 'integrated')) { top = 'medium'; limit = `; ${h.mem ?? '?'} GB${cls === 'integrated' ? ', integrated GPU' : ''} keep it off high`; }
  if (cap && ORDER.indexOf(cap) < ORDER.indexOf(top)) { top = cap; limit = `; it could not hold ${ORDER[ORDER.indexOf(cap) + 1]} last time`; }
  if (score === null) {
    const name: Name = tier === 'capable' ? ORDER[Math.min(ORDER.indexOf(top), 1)] : 'low';
    return { name, notch: 0, why: `${what}: not measured, ${tier} GPU${limit}` };
  }
  const rel = Math.max(0.15, score / REF_SCORE), cpu = phone ? PHONE_CPU : TABLET_CPU;
  const est = (name: Name, mpx: number): number => MODEL[name][0] * cpu + MODEL[name][1] * mpx * rel;
  for (let i = ORDER.indexOf(top); i >= 1; i--) {
    const name = ORDER[i], q = PRESETS[name], r0 = Math.min(h.dpr, q.pixelRatio);
    // As on a desktop, judged at full screen at the foot of what the governor could do with it, but with room for heat.
    const eased = est(name, h.screenMpx * r0 * r0 * (name === 'high' ? 0.64 : 0.49));
    if (eased > BUDGET * HEAT) continue;
    const scales = [1, ...ratioNotches(q, h.dpr)];
    let notch = 0;
    while (notch < scales.length - 1 && est(name, h.windowMpx * (r0 * scales[notch]) ** 2) > BUDGET * 1.15) notch++;
    const now = est(name, h.windowMpx * (r0 * scales[notch]) ** 2);
    return { name, notch, why: `${what}: benchmark ${score.toFixed(1)} ms (reference ${REF_SCORE}), about ${now.toFixed(0)} ms a frame at ${name}${notch ? `, ${Math.round(scales[notch] * 100)}% pixels` : ''}${limit}` };
  }
  // A GPU named capable keeps medium unless the measurement is far off: the short run reads slow on a GPU still at idle
  // clocks or busy with the page loading (the same laptop read 7.8 to 22.8 ms in five emulated phones, Nov 23), and the
  // governor eases a preset that proves too much within seconds.
  const r0 = Math.min(h.dpr, PRESETS.medium.pixelRatio);
  if (tier === 'capable' && est('medium', h.screenMpx * r0 * r0 * 0.49) <= BUDGET * 2) {
    return { name: 'medium', notch: ratioNotches(PRESETS.medium, h.dpr).length >> 1, byScore: true, why: `${what}: a capable GPU by name, measured slow (${score.toFixed(1)} ms): medium, started low on the pixel ladder${limit}` };
  }
  return { name: 'low', notch: 0, byScore: true, why: `${what}: benchmark ${score.toFixed(1)} ms (reference ${REF_SCORE}), too slow for medium${limit}` };
}

/** What Auto would run on this machine, if that is already known without measuring: for the menu. */
export function autoPresetIfKnown(): Name | null {
  const note = readGfx(), h = readHints();
  if (!note) return null;
  return decide(h, note.gpu, note.score, note.cap).name;
}

/** The best preset this machine may have at all, however fast it proves: by its memory, its kind of graphics card, the size of its screen. */
function ceiling(h: Hints, gpu: string): Name { return decide(h, gpu, 0.5, undefined).name; }

/**
 * The preset as built. A phone at medium is `lean`: everything medium fetches (the cars' own files, Main St, the
 * riverfront, the store, people, trees, props), but not the cars' two 4096-texel map sheets (3.7 MB, and about 65 MB
 * of video memory with their mips) nor the town's baked occlusion maps (1.6 MB): 16.9 MB gzipped against 22.2 (Nov 23,
 * before civic.glb, which adds 2.2 to both). The
 * far-only town files were tried and rejected: a flat wall where the near file has doors, a ladder and brick.
 * Its pixel ratio is medium's 1.5 cap even on a 3x screen; the governor's ladder goes down from there.
 */
function preset(name: Name, h: Hints): Quality {
  const q = { ...PRESETS[name] };
  if (name === 'medium' && isPhone(h)) q.lean = true;
  return q;
}

/** Called once, before anything is built. */
export function pickQuality(): QualityChoice {
  let asked: string | null = null, rebench = false, params: URLSearchParams | null = null;
  try { const p = params = new URLSearchParams(location.search); asked = p.get('q'); rebench = p.has('rebench'); } catch { /* no address */ }
  const hints = readHints();
  const fixed = (name: Name, why: string, forced: boolean): QualityChoice =>
    ({ quality: preset(name, hints), auto: false, forced, notch: 0, why, gpu: '', score: null, benchMs: 0, hints });
  if (asked === 'low' || asked === 'medium' || asked === 'high') return fixed(asked, 'the address asks for it (?q=)', true);
  const kept = asked === 'auto' ? null : savedQuality();
  if (kept) { const f = fixed(kept, 'chosen in the menu', false); return gfx.tune === true ? { ...f, auto: true, pinned: true, why: 'chosen in the menu, eased by the governor when frames run long' } : f; }

  let note = rebench ? null : readGfx(), benchMs = 0;
  const measure = (old: GfxNote | null): GfxNote => {
    const b = benchmark(phone);
    benchMs = b ? b.took : 0;
    const best = b && old && old.score !== null ? Math.min(old.score, b.score) : b ? b.score : old ? old.score : null;
    const n: GfxNote = { gpu: b?.gpu || old?.gpu || '', score: best === null ? null : +best.toFixed(2), n: (old?.n ?? 0) + 1, when: Date.now() };
    if (old?.cap) { n.cap = old.cap; if (old.capAt) n.capAt = old.capAt; }
    // What the last visit found out in the town itself is worth more than this, and stays (unless it was another graphics card).
    if (old && (!old.gpu || !n.gpu || old.gpu === n.gpu)) {
      if (old.town) n.town = old.town;
      if (old.up) n.up = old.up;
      if (old.upBar) n.upBar = old.upBar;
    }
    writeGfx(n);
    return n;
  };
  // Everything is measured once, phones too (until Nov 23 a phone got low unmeasured): a phone with the short run.
  // A phone with 2 GB says so for nothing and is not held; a weak GPU is only named by the measurement's context.
  const phone = isPhone(hints);
  if (!note && !(phone && hints.mem !== null && hints.mem <= 2)) note = measure(null);
  let d = decide(hints, note?.gpu ?? '', note?.score ?? null, note?.cap);
  // A phone's short run that says low is run once more at once: the first read in a cold browser was up to ten times
  // the second in emulation (71 against 6.9 ms, Nov 23), and the extra tenth of a second costs less than a visit at low.
  if (phone && note && benchMs > 0 && d.byScore) {
    const first = benchMs;
    note = measure(note);
    benchMs += first;
    d = decide(hints, note.gpu, note.score, note.cap);
  }
  // A first measurement that kept the machine off `high` (a phone: off medium) is taken once more on the next visit
  // and the better kept: one busy moment must not mark a machine for good. Never again after that (a phone held at low
  // was measured twice on its first visit, so its second visit is its third and last), nor where the last visit has shown there is room for more.
  if (note && benchMs === 0 && (phone ? note.n <= 2 : note.n === 1) && note.score !== null && !note.cap && !note.up && (phone ? d.byScore : d.name !== 'high')) {
    note = measure(note);
    d = decide(hints, note.gpu, note.score, note.cap);
  }
  let raised = false;
  if (note?.up && !note.cap && ORDER.indexOf(note.up) > ORDER.indexOf(d.name) && ORDER.indexOf(ceiling(hints, note.gpu)) >= ORDER.indexOf(note.up)) {
    d = { name: note.up, notch: 0, why: `the last visit had all there is above ${d.name}, with room to spare` };
    raised = true;
  } else if (note?.town?.q === d.name && note.town.step !== d.notch) {
    // Where the last visit settled, softer or sharper than the measurement would have it.
    d = { ...d, notch: note.town.step, why: `${d.why}; the last visit settled ${note.town.step ? `${note.town.step} steps down` : 'on all of it'}` };
  }
  // `?q=auto&from=low|medium|high`: Auto, begun at that preset (tests, and looking at a rung on a machine that would not need it).
  const from = params?.get('from');
  if (asked === 'auto' && (from === 'low' || from === 'medium' || from === 'high')) d = { name: from, notch: 0, why: 'the address asks for it (from=)' };
  return { quality: preset(d.name, hints), auto: true, raised, forced: asked === 'auto', notch: d.notch, why: d.why, gpu: note?.gpu ?? '', score: note?.score ?? null, benchMs, hints };
}

// ── The governor ─────────────────────────────────────────────────────────────

interface Step { name: string; scale: number; shadow: 0 | 1 | 2; ao: boolean; msaa: boolean; demote: boolean }
export interface GovChange { t: number; from: number; to: number; why: string; ms: number; hitch: number }

/** A bucket is slow above this share of the budget, fine below the next, and shows room to spare below the last. */
const SLOW = 1.1, FINE = 1.03, ROOMY = 0.8;
/** A frame is long past this share of the budget; a slow bucket has this share of them, a fine one no more than the second. */
const LONG = 1.3, LONG_SLOW = 0.3, LONG_FINE = 0.15;
/** The same where the clocks show the picture's own work to be small: another program is what makes frames late. */
const CALM = 1.25, CALM_LONG = 0.34, CALM_NEED = 4;
/** Smooth seconds before trying a step up with no proof of room; doubled each time the try fails, to the limit. */
const UP_WAIT = 8, UP_WAIT_MAX = 300;
/** Seconds between a change and the next one down, and the next one up, whatever the frames say. */
const DWELL = 1, DWELL_UP = 3;
/** The length of a bucket, seconds. The runs below are counted in seconds, so they do not depend on it. */
const BUCKET = 0.5;
/** Adding to the preset: the share of the display's pace a frame may take with the next rung on, and the most it may be thought to take when the rung is only tried. */
const ROOM = 0.72, ROOM_HAND = 0.62, TRY = 0.92;
/** Smooth seconds before a rung: with room shown; one the last visit held; and with no room shown, for a single try (a card at rest runs slowly and looks busy). */
const ADD_WAIT = 10, KNOWN_WAIT = 2.5, TRY_WAIT = 60;
/** After taking one back: seconds before the next is added, doubled each time, to the limit; a phone's are the time it takes to cool. */
const REST = 45, REST_HAND = 180, REST_MAX = 900;
/** The opening test's frames: when they agree with what was kept, and when not; its length, ms, and the longest it may take where so few frames come that they say nothing yet. */
const LOOK_SHORT = 12, LOOK_FULL = 36, LOOK_MS = 3000, LOOK_MOST = 10000;
export interface LookResult { frames: number; ms: number; cpu: number; gpu: number; agreed: boolean; full: boolean; did: string }

/** `?extras=0`: nothing is ever added, for comparing. */
const NO_EXTRAS = typeof location !== 'undefined' && new URLSearchParams(location.search).get('extras') === '0';

export class Governor {
  /** Auto is in charge. Off with `?q=` and with a preset fixed in the menu: then nothing below ever changes. */
  enabled: boolean;
  readonly forced: boolean;
  /** Where on the ladder the picture is now: 0 is the full preset. */
  step = 0;
  readonly steps: Step[] = [];
  /** Why it last changed, or why it is holding. */
  reason: string;
  readonly log: GovChange[] = [];
  /** The last full second: the mean frame without its worst twentieth, the share of long frames, and the budget they were judged against (ms). */
  ms = 0;
  longShare = 0;
  budget = BUDGET;
  /** Set when stepping down stopped helping: the rate is the display's or the processor's, and is accepted. */
  capped = false;
  /** The preset the next load will use instead, once this one has been found too much. */
  demoted: Name | null = null;
  readonly choice: QualityChoice;
  gpu: string;

  private readonly buf = new Float32Array(400);
  private n = 0;
  private bucketAt = 0;
  private last = 0;
  private quietUntil = 0;
  private skip = 0;
  private slowRun = 0;
  private okRun = 0;
  private roomRun = 0;
  private changedAt = -1e9;
  private readonly upWait: number[];
  /** A phone or tablet: it heats, so it steps down after one slow second, counts a smaller share of long frames as slow, and waits twice as long to climb. */
  readonly handheld: boolean;
  private readonly upBase: number;
  private readonly slowNeed: number;
  private readonly longSlow: number;
  private climbedAt = -1e9;
  private climbedFrom = -1;
  private descent: { from: number; ms: number }[] = [];
  private capUntil = 0;
  private capHold = 60;
  private capLong = 0;
  private watch = 0;
  private toasts = 0;
  private applied = { shadow: 0, ao: true, msaa: true };

  /** What is added on top of the preset (core/extras.ts), and what a frame costs (core/meter.ts). */
  readonly extras: Extras;
  readonly meter: Meter;
  /** The display's own pace, ms between frames when nothing is late: 16.7 on most, 8.3 on a fast one. Adding never takes it away. */
  pace = BUDGET;
  /** What the opening test found, for the menu, `?debug` and the tests. */
  looked: LookResult | null = null;
  private readonly paces: number[] = [];
  /** How many of the steps only give up pixels: a later visit may start as far down as that. */
  private readonly pixelSteps: number;
  private test: { t0: number; frames: number; want: number } | null = null;
  private readonly fails: number[] = [];
  private restUntil = 0;
  private restNext: number;
  private restNow = 0;
  private lostAt = -1e9;
  private raisedAt = -1e9;
  private known = 0;
  private wanting = false;
  private ready = false;
  private readyAt = 0;
  private tried = false;
  private keptAt = 0;
  /** The player's own pick is Auto: only then is anything added. */
  private own: boolean;

  constructor(private game: Game, choice: QualityChoice) {
    this.choice = choice;
    this.enabled = choice.auto;
    this.forced = choice.forced || (!choice.auto && choice.why.includes('?q='));
    this.reason = choice.why;
    this.own = choice.auto && !choice.pinned;
    this.extras = new Extras(game);
    this.meter = new Meter(game.renderer.getContext() as WebGL2RenderingContext);
    const q = game.quality, post = game.post;
    const full: Step = { name: 'full ' + q.name, scale: 1, shadow: 0, ao: true, msaa: true, demote: false };
    this.steps.push(full);
    let s = full;
    const add = (name: string, d: Partial<Step>): void => { s = { ...s, ...d, name }; this.steps.push(s); };
    const notches = ratioNotches(q, devicePixelRatio || 1);
    for (const k of notches) add(`pixels ${Math.round(k * 100)}%`, { scale: k });
    // Only the map's size: pulling the shadow box in to 70% as well measured 10.3 ms against 10.2 (scratch/m6/gov-levers-high.txt).
    if (q.sunShadows) add(`shadow map ${q.shadowSize / 2}`, { shadow: 1 });
    if (post) add('occlusion off', { ao: false });
    if (post && post.baseSamples > 0) add('FXAA alone', { msaa: false });
    if (q.name !== 'low' && !choice.pinned) add(`${ORDER[ORDER.indexOf(q.name) - 1]} next load, pixels ${Math.round((s.scale - 0.1) * 100)}%`, { scale: s.scale - 0.1, demote: true });
    this.handheld = choice.hints.touch && (isPhone(choice.hints) || gpuClass(gpuName(game.renderer.getContext())) === 'mobile' || !!choice.quality.lean);
    this.restNext = this.handheld ? REST_HAND : REST;
    this.upBase = this.handheld ? UP_WAIT * 2 : UP_WAIT;
    this.slowNeed = this.handheld ? 1 : 1.5;
    this.longSlow = this.handheld ? 0.2 : LONG_SLOW;
    this.upWait = this.steps.map(() => this.upBase);
    this.pixelSteps = notches.length;
    this.step = Math.min(choice.auto ? choice.notch : 0, notches.length);
    if (this.step > 0) this.reason = `${choice.why}; started at ${this.steps[this.step].name}`;

    // The cached measurement belongs to one GPU: on another (a dock, a copied profile) it is thrown away for the next load.
    this.gpu = gpuName(game.renderer.getContext());
    const note = readGfx();
    if (note && this.gpu) {
      if (!note.gpu) writeGfx({ ...note, gpu: this.gpu });
      else if (note.gpu !== this.gpu) writeGfx(null);
      else if (this.own && note.town?.q === q.name) this.known = note.town.gain;
    }
    // The browser took the graphics card away: too much was asked of its memory, perhaps. Nothing is added again this visit.
    game.renderer.domElement.addEventListener('webglcontextlost', () => { this.known = 0; if (this.extras.level) this.lay(0, performance.now(), 'the graphics card was taken away'); this.extras.rest(); this.restUntil = Infinity; });

    const quiet = (ms: number) => (): void => { this.quietUntil = Math.max(this.quietUntil, performance.now() + ms); };
    addEventListener('resize', quiet(1500));
    addEventListener('focus', quiet(1500));
    document.addEventListener('visibilitychange', quiet(1500));
    game.on('start', quiet(2500));
    game.on('pause', quiet(1500));
  }

  /** The loop is about to start: nothing is judged for the first seconds, while models are still arriving. */
  begin(): void {
    this.quietUntil = Math.max(this.quietUntil, performance.now() + 4000);
  }

  /**
   * The opening test: the title card can be lifted, and the real town is going by under it. Times the next frames as they
   * are drawn anyway. A player who starts sooner is not kept: the rest is found out in play.
   */
  look(): void {
    if (!this.enabled || this.game.frozen || this.game.state !== 'title' || document.hidden) return;
    const kept = readGfx()?.town;
    this.meter.clear();
    this.meter.every = true;
    this.test = { t0: performance.now(), frames: 0, want: kept && kept.q === this.game.quality.name && kept.gpu > 0 ? LOOK_SHORT : LOOK_FULL };
  }

  private lookOn(now: number): void {
    const t = this.test, m = this.meter, g = this.game;
    if (!t) return;
    t.frames++;
    const ms = now - t.t0, over = ms > (m.gpuN >= 3 ? LOOK_MS : LOOK_MOST), left = g.state !== 'title' || g.frozen || document.hidden;
    if (!left && !over && (t.frames < t.want || m.gpuN < Math.min(t.want / 4, 8))) return;
    const note = readGfx(), kept = note?.town?.q === g.quality.name ? note.town : null, cpu = +m.cpu.toFixed(2), gpu = +m.gpu.toFixed(2), px = g.renderRatio;
    const as = (v: number, was: number): boolean => v < was * 1.35 + 1 && v > was * 0.6 - 1;
    const agreed = !!kept && kept.gpu > 0 && as(cpu, kept.cpu) && as(gpu, kept.gpu * (0.3 + 0.7 * (px / Math.max(0.1, kept.px)) ** 2));
    if (!left && !over && t.want === LOOK_SHORT && !agreed) { t.want = LOOK_FULL; return; }
    this.test = null;
    m.every = false;
    let did = 'as it is';
    if (left || m.gpuN < 3) did = 'not finished';
    else {
      // More than a frame's time for the graphics card alone: give up pixels now, not one step at a time in play.
      const cost = (k: number): number => gpu * (0.3 + 0.7 * (k / this.steps[this.step].scale) ** 2);
      let s = this.step;
      while (cost(this.steps[s].scale) > BUDGET && s + 1 < this.steps.length && this.steps[s + 1].scale < this.steps[s].scale && !this.steps[s + 1].demote) s++;
      if (s !== this.step) { did = `eased to ${this.steps[s].name}`; this.set(s, now, this.ms, `the opening test: ${gpu.toFixed(1)} ms a frame for the graphics card`); }
      // Not what it was: what the last visit had room for has to be found again.
      if (kept && !agreed && Math.max(cpu / Math.max(1, kept.cpu), gpu / Math.max(1, kept.gpu)) > 1.35) this.known = 0;
      if (note && this.own) writeGfx({ ...note, town: { q: g.quality.name, step: kept?.step ?? Math.min(this.step, this.pixelSteps), gain: kept?.gain ?? 0, cpu, gpu, px: +px.toFixed(3) } });
    }
    this.looked = { frames: t.frames, ms: Math.round(now - t.t0), cpu, gpu, agreed, full: t.want === LOOK_FULL, did };
  }

  /** Once per real frame, before it is simulated and drawn, with requestAnimationFrame's own clock. True when the frame's cost is worth measuring. */
  frame(now: number): boolean {
    const dt = now - this.last;
    this.last = now;
    if (this.watch > 0) {
      this.watch--;
      const e = this.log[this.log.length - 1];
      if (e && dt > e.hitch && dt < 5000) e.hitch = +dt.toFixed(1);
    }
    const g = this.game;
    this.extras.update(Math.min(0.1, Math.max(0, dt / 1000)));
    if (this.test) { this.lookOn(now); this.n = 0; this.bucketAt = now; return this.enabled; }
    if (!this.enabled || g.frozen || g.state === 'paused' || g.state === 'loading' || document.hidden || now < this.quietUntil) { this.n = 0; this.bucketAt = now; return false; }
    // A gap this long is the tab coming back or the debugger, not the picture.
    if (dt > 250 || dt <= 0) { this.n = 0; this.bucketAt = now; this.quietUntil = now + 1000; return false; }
    if (this.n < this.buf.length) this.buf[this.n++] = dt;
    if (now - this.bucketAt >= BUCKET * 1000 && this.n >= 6) this.judge(now);
    // What the next rung needs is made a little every frame, while the frames have room for it.
    if (this.wanting && !this.ready && dt < this.pace * 1.6 && (this.ready = this.extras.prepare(this.extras.level))) this.readyAt = now;
    return true;
  }

  private judge(now: number): void {
    // The mean with the worst twentieth left out. Not the mean: on a real display every interval is a whole number
    // of refreshes, so a 12 ms frame on a 120 Hz screen is a mix of 8.3s and 16.7s and its mean is one or the other.
    const a = this.buf.subarray(0, this.n).slice().sort(), n = a.length, keep = Math.max(1, n - Math.max(1, Math.round(n * 0.05)));
    let mean = 0;
    for (let i = 0; i < keep; i++) mean += a[i];
    mean /= keep;
    let long = 0;
    // With something added, the display's own pace is what must be kept: adding may not turn 120 frames a second into 60.
    // (Late frames whose own work is small are not the picture's doing: taking it away would not help, unless they are very late.)
    const calm = this.light && (this.extras.level > 0 || this.meter.exact), b = this.extras.level > 0 && !calm ? this.pace : this.budget;
    for (let i = 0; i < n; i++) if (a[i] > b * LONG) long++;
    if (this.extras.level === 0 && this.step === 0) {
      this.paces.push(Math.min(BUDGET, Math.max(BUDGET / 2, a[n >> 1])));
      if (this.paces.length > 12) this.paces.shift();
      this.pace = [...this.paces].sort((x, y) => x - y)[this.paces.length >> 1];
    }
    this.n = 0; this.bucketAt = now;
    this.ms = +mean.toFixed(2);
    this.longShare = +(long / n).toFixed(3);
    // The second after a change holds the change's own hitch.
    if (this.skip > 0) { this.skip--; return; }

    // An accepted slower rate is given up as soon as frames show they can beat it.
    if (this.capped && now > this.capUntil && (mean < this.budget * ROOMY || (this.okRun >= 8 && mean <= BUDGET * FINE))) {
      this.capped = false; this.budget = BUDGET;
      this.reason = `frames at ${mean.toFixed(1)} ms: the limit has lifted`;
    }
    // (Until its time is up only a frame half as long again counts against it: it used to go down and back every ten seconds.)
    const held = this.capped && this.extras.level === 0, share = held ? Math.max(this.longSlow, this.capLong) : this.longSlow;
    const slow = calm ? mean > b * 1.35 || long / n > 0.5 : held && now < this.capUntil ? mean > b * 1.5 : mean > b * SLOW || long / n > share;
    // (A busy computer drops a frame here and there whatever is drawn: with the picture's own work so small, that is as smooth as it gets.)
    const fine = !slow && (calm ? mean <= b * CALM && long / n <= CALM_LONG : mean <= b * FINE && long / n <= LONG_FINE);
    if (slow) { this.slowRun += BUCKET; this.okRun = 0; this.roomRun = 0; }
    else {
      this.slowRun = 0;
      if (fine) { this.okRun += BUCKET; this.roomRun = mean <= b * ROOMY ? this.roomRun + BUCKET : 0; }
      else { this.okRun = Math.max(0, this.okRun - 2 * BUCKET); this.roomRun = 0; }
      if (this.okRun >= 10) this.descent.length = 0;
    }
    // A step up that has lasted half a minute was right: its wait goes back to normal.
    if (this.climbedFrom >= 0 && now - this.climbedAt > 30000) { this.upWait[this.climbedFrom] = this.upBase; this.climbedFrom = -1; }
    // The note that starts the next load a preset lower is lifted when the machine shows it was not needed: back at full on the preset
    // it was lowered from (this session), or a full minute of room to spare on the capped preset itself (a later session).
    if (this.step === 0 && this.roomRun >= (this.demoted ? 30 : 60)) {
      const note = readGfx();
      if (note?.cap && (this.demoted || this.game.quality.name === note.cap)) {
        const { cap: _c, capAt: _a, ...rest } = note;
        writeGfx(rest);
        this.demoted = null;
        this.reason = `${mean.toFixed(1)} ms a frame with room to spare: the note to start lower is cleared`;
      }
    }
    if (now - this.changedAt < DWELL * 1000) return;

    this.add(now, mean, !slow && (calm ? long / n <= CALM_LONG : long / n <= 0.05));
    if (this.slowRun >= (calm ? CALM_NEED : mean > b * 1.6 ? 1 : this.slowNeed)) this.down(now, mean);
    else if (this.step > 0 && now - this.changedAt >= DWELL_UP * 1000 && (this.roomRun >= Math.max(this.handheld ? 8 : 5, this.upWait[this.step] / 4) || this.okRun >= this.upWait[this.step])) {
      const room = this.okRun < this.upWait[this.step];
      this.climbedAt = now; this.climbedFrom = this.step;
      this.descent.length = 0;
      this.set(this.step - 1, now, mean, room ? `${mean.toFixed(1)} ms a frame: room to spare` : `smooth for ${this.okRun} s: trying a step up`);
    }
  }

  /** By the card's own stopwatch it has half the frame to itself, and the processor works far longer. */
  private get busy(): boolean { const m = this.meter; return m.exact && m.gpuN >= 6 && m.gpu < this.budget * 0.5 && m.cpu > m.gpu * 1.5; }

  /** The picture's own work is well inside the frame. */
  private get light(): boolean { const m = this.meter; return m.gpuN >= 6 && Math.max(m.cpu, m.gpu) < this.pace * 0.6; }

  /** Whether anything may be added at all: Auto is the player's pick and none of its options has been turned down. */
  private get mayAdd(): boolean { return this.enabled && this.own && gfx.res === 1 && !gfx.half && gfx.ao && gfx.aa && !NO_EXTRAS; }

  /** The most graphics memory the town's targets may take with something added, MB. A phone says little about its own (an iPhone nothing). */
  private get memory(): number {
    const mem = this.choice.hints.mem;
    if (this.handheld) return mem !== null && mem <= 4 ? 64 : 110;
    return mem !== null && mem <= 4 ? 220 : 600;
  }

  /** Every half second: is there room for the next rung? */
  private add(now: number, mean: number, even: boolean): void {
    const x = this.extras, m = this.meter, i = x.level, r = x.rungs[i], g = this.game, play = g.state === 'play';
    // What was held for a minute is kept for the next visit.
    if (play && now - Math.max(this.changedAt, this.raisedAt) > 60000 && now - this.keptAt > 60000) this.keep(now);
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    if (!r || !this.mayAdd || this.step > 0 || this.capped || this.demoted || now < this.restUntil || (this.fails[i] ?? 0) >= 2 || g.photo?.open || g.view
      || x.mb(i + 1) > this.memory || (heap && heap.usedJSHeapSize > heap.jsHeapSizeLimit * 0.7)) { if (this.wanting) { this.wanting = false; x.rest(); } m.probe = false; this.ready = false; return; }
    const known = i < this.known;
    // Behind the title card only what the last visit held: the flight over the harbour is not the street.
    if (!even || (!play && !known)) return;
    if (!m.exact) m.probe = this.okRun >= 1.5;
    if (m.gpuN < 6 || m.cpuN < 20 || this.paces.length < 4) return;
    const load = Math.max(m.cpu * r.cpu, m.gpu * r.gpu) / this.pace, room = load <= (this.handheld ? ROOM_HAND : ROOM);
    const wait = room ? (known ? KNOWN_WAIT : this.handheld ? ADD_WAIT * 2 : ADD_WAIT) : load <= TRY && !((this.fails[i] ?? 0) >= 1) ? TRY_WAIT * (this.handheld ? 1.5 : 1) * (this.known ? 2 : 1) : Infinity;
    if (this.okRun < wait * 0.6) return;
    this.wanting = true;
    // (What came into the town since it was made ready is seen to as well.)
    if (this.ready && now - this.readyAt > 3000) this.ready = false;
    if (!this.ready || this.okRun < wait || !x.still || now - this.raisedAt < DWELL_UP * 1000) return;
    this.tried = !room;
    this.lay(i + 1, now, `${room ? 'room to spare' : 'a try'}: ${m.cpu.toFixed(1)} ms of the processor and ${m.gpu.toFixed(1)} ms of the graphics card in ${this.pace.toFixed(1)}`, mean);
  }

  /** Put the picture at a rung above the preset (0: the preset itself). */
  private lay(level: number, now: number, why: string, mean = this.ms): void {
    const x = this.extras, from = x.level;
    if (level === from) return;
    if (level > from) this.raisedAt = now;
    const r = x.rungs[Math.max(level, from) - 1];
    x.to(level);
    this.reason = why;
    this.changedAt = now;
    this.wanting = this.ready = false;
    this.skip = 1; this.slowRun = 0; this.okRun = 0; this.roomRun = 0;
    this.meter.clear();
    this.log.push({ t: +(now / 1000).toFixed(1), from: -from, to: -level, why: `${level > from ? 'added' : 'taken back'}: ${r.name}; ${why}`, ms: +mean.toFixed(1), hitch: 0 });
    if (this.log.length > 200) this.log.shift();
    this.watch = 6;
    this.apply();
  }

  /** Frames run long with something added: that goes first, one rung at a time, or all of it when they are far over. */
  private back(now: number, mean: number): void {
    const x = this.extras, i = x.level - 1, soon = now - this.raisedAt < 60000;
    // The processor is what is late, and nothing that was added asks more of it (pixels): taking it away would only blur the picture.
    if (this.busy && x.rungs.slice(0, x.level).every((r) => r.cpu < 1.03)) { this.slowRun = 0; this.reason = `${mean.toFixed(1)} ms a frame, but not for the picture's sake`; return; }
    // (The picture's own work well inside the frame: something else on the machine made it late. It goes all the same, but is not blamed.)
    const other = this.light;
    // (One lost later, a phone warming up or something else running, may come back twice: then it too is left off.)
    this.fails[i] = (this.fails[i] ?? 0) + (other ? 0.34 : soon ? (this.tried ? 2 : 1) : 0.67);
    // Several lost in one slow spell are one lesson, not several: the rest doubles once.
    if (now - this.lostAt > 60000) { this.restNow = this.restNext; this.restNext = Math.min(REST_MAX, this.restNext * 2); }
    this.lostAt = now;
    this.restUntil = now + this.restNow * 1000;
    this.known = Math.min(this.known, i);
    // (Far too long a frame takes everything at once; when it is the processor's, only what asks more of the processor, and what came after it.)
    const heavy = this.busy ? x.rungs.findIndex((r) => r.cpu >= 1.03) : 0;
    this.lay(mean > this.pace * 1.5 ? Math.min(i, heavy) : i, now, `${mean.toFixed(1)} ms a frame, ${Math.round(this.longShare * 100)}% long`, mean);
    this.keep(now);
  }

  /** Note for the next visit where this one has settled, and whether it could have been a preset higher. */
  private keep(now: number): void {
    this.keptAt = now;
    const note = readGfx(), x = this.extras, q = this.game.quality.name, m = this.meter;
    if (!note || !this.own) return;
    const n: GfxNote = { ...note, town: { cpu: 0, gpu: 0, px: 1, ...(note.town?.q === q ? note.town : {}), q, step: Math.min(this.step, this.pixelSteps), gain: x.level } };
    const next = ORDER[ORDER.indexOf(q) + 1] as 'medium' | 'high' | undefined;
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    // (The trees are the next preset's own, and may be more than this one is let carry: all but them is enough.)
    const all = x.level === x.rungs.length || x.rungs[x.level].key === 'trees';
    if (next && x.rungs.length && all && Math.max(m.cpu, m.gpu) < this.pace * 0.7 && !saver && !note.cap && !(note.upBar && Date.now() - note.upBar < 28 * 864e5)
      && ORDER.indexOf(ceiling(this.choice.hints, note.gpu)) >= ORDER.indexOf(next)) n.up = next;
    writeGfx(n);
  }

  private down(now: number, mean: number): void {
    if (this.extras.level > 0) { this.back(now, mean); return; }
    const d = this.descent, m = this.meter;
    // By the clocks the game needs little of the frame, and frames run long all the same: something else on the machine is what is
    // slow, and a softer picture would not make it quicker. Nothing is given up, and what is there is kept.
    if (!this.capped && m.exact && this.light) {
      d.length = 0;
      this.slowRun = 0;
      this.reason = `${mean.toFixed(1)} ms a frame, of which the game is ${Math.max(m.cpu, m.gpu).toFixed(1)}: something else is keeping the machine busy`;
      return;
    }
    // The card's own stopwatch says it has half the frame to itself, and the processor's work is far longer: nothing on this ladder would help.
    if (!this.capped && this.busy) {
      d.length = 0;
      this.cap(now, mean);
      this.slowRun = 0;
      this.reason = `${m.cpu.toFixed(1)} ms of the processor against ${m.gpu.toFixed(1)} of the graphics card: the picture is not what is slow`;
      return;
    }
    // Four steps down (a fifth of the edge, a third of the pixels) and the frame is no shorter: quality is not what is slow.
    // (Unless the card's own stopwatch says it is still the card: then there is more to give up.)
    if (d.length >= 4 && mean >= d[d.length - 4].ms * 0.95 && !(m.exact && m.gpuN >= 6 && m.gpu > BUDGET)) {
      const back = d[0].from;
      d.length = 0;
      this.cap(now, mean);
      this.set(back, now, mean, `four steps down bought nothing (${mean.toFixed(1)} ms): the display or the processor is the limit, not the picture`);
      return;
    }
    if (this.step >= this.steps.length - 1) { this.reason = `at the last step and still ${mean.toFixed(1)} ms a frame`; this.slowRun = 0; return; }
    // Back down from a step it had only just tried: wait twice as long before trying that one again.
    if (this.climbedFrom === this.step + 1 && now - this.climbedAt < 30000) {
      this.upWait[this.climbedFrom] = Math.min(this.upWait[this.climbedFrom] * 2, UP_WAIT_MAX);
      this.climbedFrom = -1;
    }
    d.push({ from: this.step, ms: mean });
    this.set(this.step + 1, now, mean, `${mean.toFixed(1)} ms a frame, ${Math.round(this.longShare * 100)}% long, for ${this.slowRun} s`);
    // Said out loud, a few times a visit, so a softer picture is not a mystery.
    // (Not for the first few hundredths, which nobody can see.)
    if (this.toasts < 2 && this.steps[this.step].scale <= 0.8 && !this.steps[this.step].demote) {
      this.toasts++;
      this.game.hud?.toast(`Frames were running long, so the picture was eased a little (${this.steps[this.step].name}). Settings > Graphics has the options.`, 5);
    }
  }

  /** Accept the rate there is, for a minute, and twice as long each time. */
  private cap(now: number, mean: number): void {
    this.capped = true;
    this.budget = Math.max(BUDGET, mean * 1.1);
    this.capLong = Math.min(0.95, this.longShare * 1.3 + 0.1);
    this.capUntil = now + this.capHold * 1000;
    this.capHold = Math.min(this.capHold * 2, 600);
  }

  private set(step: number, now: number, mean: number, why: string): void {
    const from = this.step;
    this.step = Math.max(0, Math.min(this.steps.length - 1, step));
    this.reason = why;
    this.changedAt = now;
    this.skip = 1; this.slowRun = 0; this.okRun = 0; this.roomRun = 0;
    this.log.push({ t: +(now / 1000).toFixed(1), from, to: this.step, why, ms: +mean.toFixed(1), hitch: 0 });
    if (this.log.length > 200) this.log.shift();
    this.watch = 4;
    this.apply();
    const s = this.steps[this.step];
    if (s.demote && !this.demoted) {
      const g = this.game.quality.name;
      const cap = g === 'high' ? 'medium' : 'low';
      this.demoted = cap;
      const note = readGfx();
      // (A preset it was raised to on the strength of the one below, and could not hold: not again for four weeks.)
      if (note) { const { up: _u, ...rest } = note; writeGfx({ ...rest, cap, capAt: Date.now(), ...(this.choice.raised ? { upBar: Date.now() } : {}) }); }
    }
  }

  /** Make the picture match the current step. Safe to call at any time: it only touches what differs. */
  apply(): void {
    const g = this.game, s = this.steps[this.step], q = g.quality, a = this.applied;
    // The player's own graphics options (core/gfx.ts) are a ceiling the steps only go below, and nothing is added over them.
    if (this.extras.level > 0 && !this.mayAdd) { this.extras.to(0); this.reason = 'the player set the graphics options'; }
    g.setRatioScale(+(s.scale * gfx.res * (this.step === 0 ? this.extras.pixels : 1)).toFixed(4));
    const shadow = gfx.half ? Math.max(1, s.shadow) : s.shadow, ao = s.ao && gfx.ao, msaa = s.msaa && gfx.aa;
    if (g.sky && q.sunShadows && a.shadow !== shadow) {
      a.shadow = shadow;
      g.sky.setShadowDetail(shadow === 0 ? q.shadowSize : q.shadowSize / 2, shadow === 2 ? 0.7 : 1);
    }
    const post = g.post;
    if (post) {
      if (a.ao !== ao) { a.ao = ao; post.aoOn = ao; }
      if (a.msaa !== msaa) { a.msaa = msaa; if (msaa) post.setAA(post.baseSamples, post.baseFxaa); else post.setAA(0, true); }
    }
  }

  /** Tests: go straight to a step, with the governor's own judgement left as it is. */
  force(step: number): void {
    this.set(step, performance.now(), this.ms, 'forced by a test');
  }

  /** The menu's quality setting changed. Auto and a fixed preset swap at once; a different preset still needs a reload. */
  setPick(pick: QualityPick): void {
    if (this.forced) return;
    const on = gfx.tuneFor(pick);
    this.own = pick === 'auto' && on;
    if (!this.own && this.extras.level > 0) this.lay(0, performance.now(), 'a preset was chosen in the menu');
    if (on === this.enabled) return;
    this.enabled = on;
    this.n = 0; this.slowRun = 0; this.okRun = 0; this.roomRun = 0;
    this.quietUntil = performance.now() + 2000;
    if (!on && this.step !== 0) this.set(0, performance.now(), this.ms, 'a fixed preset was chosen in the menu');
    else this.reason = on ? 'the governor was switched on in the menu' : 'a fixed preset was chosen in the menu';
  }

  /** One line for the menu and the `?debug` readout. */
  line(): string {
    const s = this.steps[this.step];
    const at = this.step === 0 ? s.name + (this.extras.level ? ` and ${this.extras.level} of ${this.extras.rungs.length} more (${this.extras.names.join(', ')})` : '') : `step ${this.step} of ${this.steps.length - 1}, ${s.name}`;
    const rate = this.ms ? ` · ${this.ms.toFixed(1)} ms, ${Math.round(this.longShare * 100)}% long, cpu ${this.meter.cpu.toFixed(1)} gpu ${this.meter.gpu.toFixed(1)}` : '';
    return `${this.enabled ? 'auto' : 'fixed'} ${this.game.quality.name} · ${at}${rate}${this.capped ? ` · holding ${Math.round(1000 / this.budget)} fps` : ''} · ${this.reason}`;
  }

  /** For window.__game.info(). */
  brief(): Record<string, unknown> {
    return {
      enabled: this.enabled, handheld: this.handheld, step: this.step, of: this.steps.length - 1, name: this.steps[this.step].name,
      ratio: +this.game.renderRatio.toFixed(3), reason: this.reason, ms: this.ms, long: this.longShare,
      extra: this.extras.level, extras: this.extras.names, cpu: +this.meter.cpu.toFixed(2), gpu: +this.meter.gpu.toFixed(2), pace: +this.pace.toFixed(2), looked: this.looked,
      budget: +this.budget.toFixed(2), capped: this.capped, demoted: this.demoted, changes: this.log.length,
    };
  }
}
