// One picture melting into the next where the view jumps: the title card's evening into the game's morning, through a
// door into a room, waking at Mercy General, back at a checkpoint. They used to be a straight cut from one frame to the
// next. The last picture is copied onto a sheet over the canvas (under the HUD) and faded off by opacity alone, so the
// game underneath is already running and already takes keys; nothing waits for it.
//
// A jump is found, not announced: the point the camera looks after moving more than a few metres in one frame. So every
// door, now and later, gets it without asking.

import * as THREE from 'three';
import type { Game } from '../core/game';

/** Metres in one frame that no car, train or jump covers. */
const JUMP = 9;
/** The door's dissolve, ms. */
const DOOR = 240;
/** The sheet is never wider than this: it is a copy that lasts a quarter of a second. */
const MOST = 1920;

export class Dissolve {
  /** For the tests: how many there have been. */
  count = 0;
  private sheet: HTMLCanvasElement | null = null;
  private ink: CanvasRenderingContext2D | null = null;
  private anim: Animation | null = null;
  private readonly at = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly eye1 = new THREE.Vector3();
  private readonly turn1 = new THREE.Quaternion();
  private known = false;

  constructor(private readonly game: Game) {}

  /** Once a frame, after the step and before the picture. */
  watch(): void {
    const g = this.game, f = g.cam?.focus;
    // Films, photographs and the spectator's cuts are cuts on purpose.
    if (!f || g.state !== 'play' || g.frozen || g.view || g.photo.open || g.cam.replay.playing || (g.spectate as { on?: boolean } | null)?.on) { this.known = false; return; }
    const cam = g.camera;
    if (this.known && this.at.distanceToSquared(f) > JUMP * JUMP) {
      // The canvas is empty between frames. With post the picture before the jump is still in its targets; without, the
      // place is drawn once more, from where the lens was.
      this.eye1.copy(cam.position); this.turn1.copy(cam.quaternion);
      cam.position.copy(this.eye); cam.quaternion.copy(this.turn);
      this.hold(DOOR);
      cam.position.copy(this.eye1); cam.quaternion.copy(this.turn1);
    }
    this.known = true;
    this.at.copy(f); this.eye.copy(cam.position); this.turn.copy(cam.quaternion);
  }

  /** Keep the picture as it is now and let it fade over `ms`. A second call while one is fading starts afresh from the new picture. */
  hold(ms: number): void {
    const g = this.game, src = g.canvas;
    if (g.frozen || document.hidden) return;
    if (!this.sheet) {
      const c = document.createElement('canvas');
      c.id = 'dissolve';
      c.setAttribute('aria-hidden', 'true');
      c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none;will-change:opacity';
      src.after(c);
      this.sheet = c;
      this.ink = c.getContext('2d', { alpha: false });
    }
    const c = this.sheet, x = this.ink;
    if (!x) return;
    const k = Math.min(1, MOST / Math.max(1, src.width)), w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    if (g.post?.enabled) g.post.again(); else g.render();
    x.drawImage(src, 0, 0, w, h);
    c.style.filter = src.style.filter;
    c.style.display = 'block';
    this.count++;
    this.anim?.cancel();
    const a = this.anim = c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'cubic-bezier(0.3, 0, 0.5, 1)', fill: 'forwards' });
    a.onfinish = () => { if (this.anim === a) this.clear(); };
  }

  /** Take the sheet off at once (a test is about to look at the canvas). */
  clear(): void {
    this.anim?.cancel();
    this.anim = null;
    if (this.sheet) this.sheet.style.display = 'none';
  }
}
