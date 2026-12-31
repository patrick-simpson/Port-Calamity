// Panels nobody can open before the game has begun, in a script of their own: fetched the moment the title card can be lifted
// (boot.ts), so that they are not part of what a player waits for. The first five belong to the pause menu (Menu.panels in
// ui/menu.ts), the others are cards over the town (ThingsToDo.late in game/index.ts). One asked for sooner opens when it comes.
//
// Their styles travel inside this script (?inline): a style sheet of its own that failed to come would not be fetched again
// with the second try, and the panels would stand there without it.
import places from './places.css?inline';
import raceBuilder from './raceBuilder.css?inline';
import wardrobe from './wardrobe.css?inline';
import unlocksPage from './unlocksPage.css?inline';
import storePanel from './storePanel.css?inline';
import betPanel from './betPanel.css?inline';
import civicPanel from './civicPanel.css?inline';
import notes from './notes.css?inline';

export { PlacesPanel } from './places';
export { RaceBuilderPanel } from './raceBuilder';
export { Wardrobe } from './wardrobe';
export { unlocksHtml } from './unlocksPage';
export { NotesPages } from './notes';
export { StorePanel } from './storePanel';
export { BetPanel } from './betPanel';
export { NightPanel } from './nightPanel';
export { CivicPanel } from './civicPanel';
export { photoPage } from '../fx/photoForm';

document.head.appendChild(document.createElement('style')).textContent = places + raceBuilder + wardrobe + unlocksPage + storePanel + betPanel + civicPanel + notes;
