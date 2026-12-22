// Big one-off jobs done a few milliseconds a frame instead of all at once.
//
// What arrives while the game is being played has to be made ready: a car's file turned into its draw sets, a store's
// shelves stocked, a model's positions unpacked. Each of those was one task of 50 to 1,800 ms on the main thread, and
// the picture stood still for all of it. Such a job is written as a generator that yields between small pieces. Under
// the title card it runs straight through (nothing moves there, and the wait would only get longer); once the game is
// being played, all the jobs together get BUDGET_MS of each frame, in the order they came.
//
// Between two pieces other code runs, so a job must not keep anything in module-level scratch objects across a yield.

/** Main-thread time a frame for all jobs together, ms. A piece that runs longer than this ends that frame's share. */
const BUDGET_MS = 3;

export type Slices<T> = Generator<unknown, T, unknown>;

interface Job { g: Slices<unknown>; done: (v: unknown) => void; fail: (e: unknown) => void }
const jobs: Job[] = [];
let playing = false, waiting = false;

/** The game has started: from now on jobs are spread over the frames. */
export function sliceFromNow(): void { playing = new URLSearchParams(location.search).get('slices') !== '0'; }

/** Run a job to its end here and now. */
export function whole<T>(g: Slices<T>): T {
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}

function pump(): void {
  waiting = false;
  const end = performance.now() + BUDGET_MS;
  do {
    const j = jobs[0];
    if (!j) return;
    try {
      const r = j.g.next();
      if (r.done) { jobs.shift(); j.done(r.value); }
    } catch (e) { jobs.shift(); j.fail(e); }
  } while (performance.now() < end);
  wait();
}

function wait(): void {
  if (waiting || !jobs.length) return;
  waiting = true;
  // After a frame has been drawn; a hidden tab draws none, so a timer stands in.
  if (document.hidden) setTimeout(pump, 30); else {
    let ran = false;
    const go = (): void => { if (!ran) { ran = true; pump(); } };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 1000);
  }
}

/** Run a job: at once before the game has started, a few milliseconds a frame after. */
export function inSlices<T>(g: Slices<T>): Promise<T> {
  if (!playing) return new Promise((r) => r(whole(g)));
  return new Promise<T>((done, fail) => { jobs.push({ g, done: done as (v: unknown) => void, fail }); wait(); });
}

/** True once jobs are being spread (a caller with a callback of its own can stay synchronous until then). */
export const slicing = (): boolean => playing;
