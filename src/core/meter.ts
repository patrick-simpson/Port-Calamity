// What a frame really costs, which its length does not say: a display shows 60 a second whether the picture took 3 ms or 15.
//
//   the processor   the game's own work for the frame, by the clock
//   the graphics card   the card's own stopwatch where the browser offers it (Chrome, on computers and Android), started
//                   round one frame in four and read a few frames later: nothing waits for it. Elsewhere (Safari), and only
//                   while it is asked for (probe), one frame in eight is waited for until it is finished.

const px = new Uint8Array(4);
/** Wait until everything asked of the graphics card is drawn, and say how long that took, ms. Reading one pixel back is the only wait every browser honours. */
function finish(gl: WebGL2RenderingContext): number {
  const t = performance.now();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return performance.now() - t;
}

const KEEP_CPU = 90, KEEP_GPU = 24;

/** The last so many numbers, and what most of them stay under. */
class Ring {
  private readonly a: Float32Array;
  private readonly s: Float32Array;
  private i = 0;
  n = 0;
  constructor(size: number) { this.a = new Float32Array(size); this.s = new Float32Array(size); }
  add(v: number): void { this.a[this.i] = v; this.i = (this.i + 1) % this.a.length; if (this.n < this.a.length) this.n++; }
  clear(): void { this.n = this.i = 0; }
  at(share: number): number {
    if (!this.n) return 0;
    const s = this.s.subarray(0, this.n);
    s.set(this.a.subarray(0, this.n));
    s.sort();
    return s[Math.min(this.n - 1, Math.floor(this.n * share))];
  }
}

interface TimerExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

export class Meter {
  private readonly cpus = new Ring(KEEP_CPU);
  private readonly gpus = new Ring(KEEP_GPU);
  private ext: TimerExt | null = null;
  private readonly free: WebGLQuery[] = [];
  private readonly out: WebGLQuery[] = [];
  private running: WebGLQuery | null = null;
  private i = 0;
  /** Time every frame (the opening test), not one in four. */
  every = false;
  /** Where there is no stopwatch: wait for a frame now and then to find out. */
  probe = false;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.look();
    // The card was taken away and given back: the watches went with it.
    gl.canvas.addEventListener('webglcontextrestored', () => { this.free.length = this.out.length = 0; this.running = null; this.look(); this.clear(); });
  }
  private look(): void {
    try { this.ext = new URLSearchParams(location.search).get('gputimer') === '0' ? null : this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null; } catch { this.ext = null; }
  }

  /** The card has a stopwatch. */
  get exact(): boolean { return this.ext !== null; }
  get cpuN(): number { return this.cpus.n; }
  get gpuN(): number { return this.gpus.n; }
  /** ms: what four frames in five stay under. */
  get cpu(): number { return this.cpus.at(0.8); }
  get gpu(): number { return this.gpus.at(0.8); }
  clear(): void { this.cpus.clear(); this.gpus.clear(); }

  /** Just before the frame is drawn. */
  open(): void {
    const gl = this.gl, x = this.ext;
    this.i++;
    if (!x || gl.isContextLost()) return;
    if (this.out.length) {
      const q = this.out[0];
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
        this.out.shift();
        this.free.push(q);
        const ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
        if (!gl.getParameter(x.GPU_DISJOINT_EXT) && ms > 0 && ms < 1000) this.gpus.add(ms);
      }
    }
    if ((this.every || this.i % 4 === 0) && this.out.length < 6) {
      const q = this.free.pop() ?? gl.createQuery();
      if (!q) return;
      gl.beginQuery(x.TIME_ELAPSED_EXT, q);
      this.running = q;
    }
  }

  /** Just after it: `ms` is the processor's time for all of it, `drawing` for the drawing alone. */
  close(ms: number, drawing: number): void {
    this.cpus.add(ms);
    const gl = this.gl;
    if (this.running && this.ext) {
      gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.out.push(this.running);
      this.running = null;
    } else if (!this.ext && (this.every ? this.i % 3 === 0 : this.probe && this.i % 8 === 0) && !gl.isContextLost()) {
      // Never less than the truth: the card may have begun while the processor was still handing the work over.
      this.gpus.add(drawing + finish(gl));
    }
  }
}
