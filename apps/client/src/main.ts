import './style.css';
import Phaser from 'phaser';
import { introOpen, newCampaign, showDecision } from './intro';
import { H, MapScene, W } from './map';
import { renderPanel } from './panel';
import { checkMeta } from './meta';
import { endTurn, hadSave, nextIdleFleet, select, store, subscribe } from './store';

let game: Phaser.Game | null = null;
// Canvas text can't swap fonts later, so start the map once the web fonts are in (or failed, e.g. offline).
const fontsLoaded = Promise.all(['16px Cinzel', '16px "Barlow Semi Condensed"'].map((f) => document.fonts.load(f))).catch(() => null);
const fontTimeout = new Promise((r) => setTimeout(r, 2500));
void Promise.race([fontsLoaded, fontTimeout]).then(() => {
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'map',
    width: W,
    height: H,
    backgroundColor: '#080605',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: MapScene,
  });
});

subscribe(() => {
  const scene = game?.scene.getScene('map') as MapScene | null | undefined;
  if (scene?.sys.isActive()) scene.sync();
  checkMeta(store.game);
  renderPanel();
});

addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || introOpen()) return;
  // Let focused buttons handle Space/Enter themselves.
  if ((e.target as HTMLElement).closest('button, [role=button], input')) return;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    endTurn();
  } else if (e.code === 'KeyN' || e.code === 'Tab') {
    e.preventDefault();
    nextIdleFleet();
  } else if (e.code === 'Escape') select(null);
});

if (hadSave) checkMeta(store.game); // a fresh visit has only a placeholder game until a hero is chosen
renderPanel();
if (!hadSave) newCampaign(false);
else showDecision(); // resume an unanswered dilemma from the save
