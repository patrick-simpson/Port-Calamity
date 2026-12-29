// What the game knows of the stunt replay (fx/replay.ts): the switches, and whether one is playing. The recorder itself is
// not needed before the first picture, so it is fetched when she starts to play and records from then on.

import * as THREE from 'three';
import type { Game } from '../core/game';
import type { Replay } from './replay';

const STORE = 'pc-replay';

export class ReplayDeck {
  /** Automatic replays (the menu's setting; kept in this browser). */
  auto = true;
  /** The recorder, once it is here. */
  tape: Replay | null = null;
  /**
   * Where the game's own lens is (the camera rig's placing this frame), also while a replay has the camera somewhere
   * else: the simulation keeps running under a replay, and what it asks of "the camera" (is this person near enough
   * to fly as a ragdoll?) is about the live game, not the replay's cinematic shot of a spot 50 m back down the road.
   */
  readonly lens = new THREE.Vector3();
  private fetching = false;
  /** Recording at all (off only with ?replay=off). */
  private readonly rec: boolean;

  constructor(private readonly game: Game) {
    try { this.auto = localStorage.getItem(STORE) !== '0'; } catch { /* default on */ }
    // ?replay=0: no automatic replays; ?replay=off: nothing recorded at all (for measuring what recording costs).
    const q = new URLSearchParams(location.search).get('replay');
    if (q === '0' || q === 'off') this.auto = false;
    this.rec = q !== 'off';
    game.on('start', () => this.fetch());
  }

  private fetch(): void {
    if (this.tape || this.fetching || !this.rec) return;
    this.fetching = true;
    import('./replay').then((m) => { this.tape = new m.Replay(this.game, this); })
      .catch((e: unknown) => console.warn('no replays', e)).finally(() => { this.fetching = false; });
  }

  get playing(): boolean { return this.tape !== null && this.tape.playing; }

  setAuto(on: boolean): void {
    this.auto = on;
    try { localStorage.setItem(STORE, on ? '1' : '0'); } catch { /* fine */ }
  }

  /** The rewatch key: the last ten seconds, now. A second press stops it. */
  rewatch(): void {
    if (this.game.state !== 'play' && !this.playing) return;
    // (Asks again for a recorder that did not arrive the first time.)
    this.fetch();
    if (!this.tape?.rewatch()) this.game.hud.toast('Nothing worth replaying yet. Give it a moment.', 2.5);
  }

  stop(): void { this.tape?.stop(); }

  /** Every frame, from CameraRig.update, after the camera has moved. */
  update(dt: number): void {
    this.lens.copy(this.game.camera.position);
    this.tape?.update(dt);
  }
}
