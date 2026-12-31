// When the big model files of Tepid Falls are fetched and set up.
//
// They used to wait for the bridge's last spans. The bridge is always whole now (world/progress.ts), and taking them all
// behind the title card would make everybody's start wait on a town most of them reach minutes later. So: at once when
// the player or the camera is at the north end of the island or past it (a save made in town is there from the start; else with the length of the bridge still to drive), else once the
// first minute of play is over, one set at a time.

import type { Game } from '../core/game';

/** North of this the bridge is the next thing up the road. */
const NEAR_Z = -200;
/** Seconds of play before a set is taken anyway, and between one set and the next. */
const AFTER_S = 65, APART_S = 5;
/** In the order they are taken: what stands nearest the way in, and is most of the view, first. */
const ORDER = ['mainStreet', 'pardons', 'houses', 'riverfront', 'civic', 'civicHero', 'downtown2'] as const;

let from = -1;

/** Is it time for this set of Tepid Falls' models? */
export function mainlandWanted(game: Game, camZ: number, what: typeof ORDER[number]): boolean {
  if (camZ < NEAR_Z || game.player.z < NEAR_Z) return true;
  if (from < 0) { if (game.state !== 'play') return false; from = game.time; }
  return game.time - from > AFTER_S + APART_S * ORDER.indexOf(what);
}
