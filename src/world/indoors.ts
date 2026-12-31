// Whether the camera is on Pardon's sales floor, for what is drawn of everybody and everything else (pardonsStore.ts sets it,
// once a frame; ent/character.ts and ent/vehicle.ts read it a frame later, so it is worked out with a wider lens than the real one).

import { PD } from './pardonsSite';

export const indoors = {
  /** On the floor, past the doors: nothing is lit by the sun, so nobody behind the camera is needed for a shadow. */
  in: false,
  /** And no front glass is in view: the walls hide the whole town. */
  shut: false,
};

const f = (v: number): string => v.toFixed(1);
/** UNDER_ROOF(w): whether world position w is inside the store, for shaders (snow, rain and leaves stop at the roof). Its floor is at 5 m. */
export const ROOF_GLSL = `#define UNDER_ROOF(w) (w.x < ${f(PD.XE)} && w.x > ${f(PD.XE - PD.SW)} && w.z < ${f(PD.ZF + PD.SD)} && w.y < ${f(5 + PD.SH)} && w.z > (w.x > ${f(PD.XE - PD.SEW)} ? ${f(PD.ZF - PD.SBZ)} : ${f(PD.ZF)}))\n`;

/** Inside the store's walls (world x, z). */
export const inStore = (x: number, z: number): boolean => x < PD.XE && x > PD.XE - PD.SW && z > PD.ZF - PD.SBZ && z < PD.ZF + PD.SD;
