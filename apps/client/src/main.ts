import './style.css';
import { introOpen, newCampaign, showDecision } from './intro';
import { renderPanel } from './panel';
import { renderAction } from './actioncard';
import { awardLegacy, checkMeta } from './meta';
import type { MapView } from './shared';
import { busy, endTurn, hadSave, nextIdleFleet, select, store, subscribe } from './store';

// 2D (Phaser) or 3D (Three.js) map. ?view=3d or ?view=2d picks one and remembers it.
const VIEW_KEY = 'jihad.view';
function wants3d(): boolean {
  const q = new URLSearchParams(location.search).get('view');
  try {
    if (q === '2d' || q === '3d') localStorage.setItem(VIEW_KEY, q);
    return (q ?? localStorage.getItem(VIEW_KEY)) === '3d';
  } catch {
    return q === '3d'; // storage blocked: only the URL decides
  }
}
const webgl = (() => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
})();
const mode3d = wants3d() && webgl;

let view: MapView | null = null;
const mapEl = document.getElementById('map')!;
// Canvas text can't swap fonts later, so start the map once the web fonts are in (or failed, e.g. offline).
const fontsLoaded = Promise.all(['16px Cinzel', '16px "Barlow Semi Condensed"'].map((f) => document.fonts.load(f))).catch(() => null);
const fontTimeout = new Promise((r) => setTimeout(r, 2500));
void Promise.race([fontsLoaded, fontTimeout]).then(async () => {
  view = mode3d ? (await import('./three/map3d')).startMap3D(mapEl) : (await import('./map')).startMap2D(mapEl);
  if (import.meta.env.DEV) (window as unknown as { __view: MapView }).__view = view; // QA scripts drive the map
});

// The switch shows the mode you would go to.
const toggle = document.createElement('button');
toggle.dataset.z = 'view';
toggle.title = mode3d ? 'Switch to the 2D map' : webgl ? 'Switch to the 3D map (preview)' : '3D needs WebGL 2';
toggle.textContent = mode3d ? '2D' : '3D';
toggle.disabled = !webgl;
document.getElementById('zoom')!.prepend(toggle);

document.getElementById('zoom')!.addEventListener('click', (e) => {
  const z = (e.target as HTMLElement).closest<HTMLElement>('[data-z]')?.dataset.z;
  if (z === 'in') view?.zoomBy(1.3);
  else if (z === 'out') view?.zoomBy(0.77);
  else if (z === 'reset') view?.resetView();
  else if (z === 'view') {
    try {
      localStorage.setItem(VIEW_KEY, mode3d ? '2d' : '3d');
    } catch {
      // storage blocked: the URL parameter below still switches
    }
    const url = new URL(location.href);
    url.searchParams.set('view', mode3d ? '2d' : '3d');
    location.href = url.toString(); // the game state is in the autosave, so a reload loses nothing
  }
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
