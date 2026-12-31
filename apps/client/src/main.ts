import './style.css';
import Phaser from 'phaser';
import { introOpen, newCampaign, showDecision } from './intro';
import { H, MapScene, W } from './map';
import { renderPanel } from './panel';
import { renderAction } from './actioncard';
import { awardLegacy, checkMeta } from './meta';
import { busy, endTurn, hadSave, nextIdleFleet, select, store, subscribe } from './store';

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
  if (import.meta.env.DEV) (window as unknown as { __game: Phaser.Game }).__game = game; // QA scripts inspect the scene
});

const scene = () => {
  const s = game?.scene.getScene('map') as MapScene | null | undefined;
  return s?.sys.isActive() ? s : null;
};

document.getElementById('zoom')!.addEventListener('click', (e) => {
  const z = (e.target as HTMLElement).closest<HTMLElement>('[data-z]')?.dataset.z;
  if (z === 'in') scene()?.zoomBy(1.3);
  else if (z === 'out') scene()?.zoomBy(0.77);
  else if (z === 'reset') scene()?.resetView();
});

subscribe(() => {
  scene()?.sync();
  checkMeta(store.game);
  renderPanel();
  renderAction();
});

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || introOpen()) return;
  if (e.repeat && !e.code.startsWith('Arrow') && !'KeyWKeyAKeySKeyD'.includes(e.code)) return; // held arrows keep panning
  // Let focused buttons handle Space/Enter themselves.
  if ((e.target as HTMLElement).closest('button, [role=button], input')) return;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (busy) scene()?.skipBattles();
    else endTurn();
  } else if (e.code === 'KeyN' || e.code === 'Tab') {
    e.preventDefault();
    nextIdleFleet();
  } else if (e.code === 'Escape') select(null);
  else if (scene()) {
    // Camera: arrows / WASD pan, +/- zoom.
    const pan: Record<string, [number, number]> = { ArrowLeft: [-9, 0], KeyA: [-9, 0], ArrowRight: [9, 0], KeyD: [9, 0], ArrowUp: [0, -9], KeyW: [0, -9], ArrowDown: [0, 9], KeyS: [0, 9] };
    if (pan[e.code]) {
      e.preventDefault();
      scene()!.nudge(...pan[e.code]);
    } else if (e.code === 'Equal' || e.code === 'NumpadAdd') scene()!.zoomBy(1.25);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') scene()!.zoomBy(0.8);
  }
});

if (hadSave) {
  checkMeta(store.game);
  awardLegacy(store.game); // a campaign that ended before the tab closed still pays out (once)
} // a fresh visit has only a placeholder game until a hero is chosen
renderPanel();
if (!hadSave) newCampaign(false);
else showDecision(); // resume an unanswered dilemma from the save
