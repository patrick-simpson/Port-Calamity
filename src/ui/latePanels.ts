// Panels nobody can open before the game has begun, in a script of their own: fetched the moment the title card can be lifted
// (boot.ts), so that they are not part of what a player waits for. The first two go on the big map (Menu.panels in ui/menu.ts),
// the third is the shop's (ThingsToDo.late in game/index.ts).
export { PlacesPanel } from './places';
export { RaceBuilderPanel } from './raceBuilder';
export { StorePanel } from './storePanel';
