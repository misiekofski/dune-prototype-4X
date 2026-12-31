import './style.css';
import { introOpen, newCampaign, showDecision } from './intro';
import { renderPanel } from './panel';
import { renderAction } from './actioncard';
import { awardLegacy, checkMeta } from './meta';
import type { MapView } from './shared';
import { busy, endTurn, hadSave, nextIdleFleet, select, store, subscribe } from './store';
import { startMap3D } from './three/map3d';

const mapEl = document.getElementById('map')!;
const webgl = (() => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
})();
let view: MapView | null = null;
if (webgl) {
  view = startMap3D(mapEl);
  if (import.meta.env.DEV) (window as unknown as { __view: MapView }).__view = view; // QA scripts drive the map
} else {
  mapEl.insertAdjacentHTML('afterbegin', '<p class="no-webgl">The galaxy map needs WebGL 2. Please use a current browser, or turn on hardware acceleration.</p>');
}

document.getElementById('zoom')!.addEventListener('click', (e) => {
  const z = (e.target as HTMLElement).closest<HTMLElement>('[data-z]')?.dataset.z;
  if (z === 'in') view?.zoomBy(1.3);
  else if (z === 'out') view?.zoomBy(0.77);
  else if (z === 'reset') view?.resetView();
});

subscribe(() => {
  view?.sync();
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
    if (busy) view?.skipBattles();
    else endTurn();
  } else if (e.code === 'KeyN' || e.code === 'Tab') {
    e.preventDefault();
    nextIdleFleet();
  } else if (e.code === 'Escape') select(null);
  else if (view) {
    // Camera: arrows / WASD pan, +/- zoom.
    const pan: Record<string, [number, number]> = { ArrowLeft: [-9, 0], KeyA: [-9, 0], ArrowRight: [9, 0], KeyD: [9, 0], ArrowUp: [0, -9], KeyW: [0, -9], ArrowDown: [0, 9], KeyS: [0, 9] };
    if (pan[e.code]) {
      e.preventDefault();
      view.nudge(...pan[e.code]);
    } else if (e.code === 'Equal' || e.code === 'NumpadAdd') view.zoomBy(1.25);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') view.zoomBy(0.8);
  }
});

if (hadSave) {
  checkMeta(store.game);
  awardLegacy(store.game); // a campaign that ended before the tab closed still pays out (once)
} // a fresh visit has only a placeholder game until a hero is chosen
renderPanel();
if (!hadSave) newCampaign(false);
else showDecision(); // resume an unanswered dilemma from the save
