import './style.css';
import Phaser from 'phaser';
import { introOpen, newCampaign } from './intro';
import { H, MapScene, W } from './map';
import { renderPanel } from './panel';
import { endTurn, hadSave, nextIdleFleet, select, subscribe } from './store';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'map',
  width: W,
  height: H,
  backgroundColor: '#05060c',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: MapScene,
});

subscribe(() => {
  const scene = game.scene.getScene('map') as MapScene | null;
  if (scene?.sys.isActive()) scene.sync();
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

renderPanel();
if (!hadSave) newCampaign(false);
