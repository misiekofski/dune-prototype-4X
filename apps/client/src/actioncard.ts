// Floating card next to the selected world: everything you can do there, one click away.
// Left-click a world = this card. Sending a fleet is always explicit: the "Send" button, a drag, or a right-click.
import { FACTION_NAMES, FACTORY_INDUSTRY, FORTRESS_DEFENSE, UNITS, UPGRADES, type UnitId, type UpgradeId } from '@jihad/content';
import { findPath, unitCount, upgradeCost, upgradeLevel, type Fleet } from '@jihad/sim';
import { cachedOdds } from './advisor';
import { shipUrl, type ShipId } from './art';
import { sfx } from './sfx';
import { PLAYER, command, select, store } from './store';

const card = document.getElementById('action')!;
const ORDER_EVENT = 'jihad:order'; // same name as map.ts ORDER_EVENT (not imported to avoid a cycle)
const UP_ICON: Record<UpgradeId, string> = { factory: '⚙', fortress: '⛨', shipyard: '⚓' };
const BUILDABLE = (Object.keys(UNITS) as UnitId[]).filter((id) => UNITS[id].faction === PLAYER) as ShipId[];
let hasContent = false;
let lastSystem: string | null = null;

const leadShip = (f: Fleet): ShipId => (f.owner === 'league' ? ((f.units.ballista ?? 0) > 0 ? 'ballista' : 'frigate') : (f.units.warship ?? 0) > 0 ? 'warship' : 'robotShip');

function upgradeGain(u: UpgradeId): string {
  return u === 'factory' ? `+${FACTORY_INDUSTRY} industry/turn` : u === 'fortress' ? `+${FORTRESS_DEFENSE} defense` : 'Build ships here';
}

export function renderAction() {
  const { game, selectedSystem, selectedFleet } = store;
  const sys = game.systems.find((s) => s.id === selectedSystem);
  hasContent = !!sys && !game.winner;
  if (!sys || game.winner) {
    card.hidden = true;
    lastSystem = null;
    return;
  }
  const mine = sys.owner === PLAYER;
  const here = game.fleets.filter((f) => f.systemId === sys.id);
  const myFleets = here.filter((f) => f.owner === PLAYER);
  const enemyShips = here.filter((f) => f.owner !== PLAYER).reduce((a, f) => a + unitCount(f.units), 0);
  const armed = game.fleets.find((f) => f.id === selectedFleet);
  const parts: string[] = [];

  // 1. Send the armed fleet here (explicit order).
  if (armed && armed.systemId !== sys.id) {
    const path = findPath(game, armed.systemId, sys.id);
    const odds = cachedOdds(game, armed, sys.id);
    const oddsText = odds === null ? 'no enemies' : `${Math.round(odds * 100)}% win chance`;
    const cls = odds === null ? '' : odds >= 0.7 ? 'good' : odds >= 0.4 ? 'risky' : 'bad';
    parts.push(`<button class="ac-send primary" data-ac="send">
      <img src="${shipUrl(leadShip(armed))}" alt=""><span><b>Send ${unitCount(armed.units)} ships here</b>
      <small>${path ? `${path.length} turn${path.length > 1 ? 's' : ''}` : 'no route'} · <span class="odds ${cls}">${oddsText}</span></small></span>
    </button>`);
  }

  // 2. Your fleets here: pick one up to give it orders.
  if (myFleets.length) {
    parts.push(`<div class="ac-label">Fleets</div><div class="ac-row">${myFleets
      .map(
        (f) => `<button class="ac-fleet ${f.id === selectedFleet ? 'on' : ''}" data-ac="fleet" data-id="${f.id}" title="${f.id === selectedFleet ? 'Selected' : 'Select to give orders'}">
          <img src="${shipUrl(leadShip(f))}" alt=""><b>${unitCount(f.units)}</b>${f.path.length ? '<small>moving</small>' : ''}
        </button>`,
      )
      .join('')}</div>`);
    if (myFleets.some((f) => f.id === selectedFleet)) parts.push('<p class="ac-hint">Drag the fleet onto a world, or right-click a world, to send it.</p>');
  }

  // 3. Build ships (own shipyard).
  if (mine && sys.shipyard) {
    const queued = game.queue.filter((b) => b.systemId === sys.id && b.faction === PLAYER).length;
    parts.push(`<div class="ac-label">Shipyard${queued ? ` · ${queued} in production` : ''}</div><div class="ac-row">${BUILDABLE.map((id) => {
      const u = UNITS[id];
      return `<button class="ac-build" data-ac="build" data-id="${id}" ${game.production.league < u.cost ? 'disabled' : ''} title="${u.name}: ${u.attack} attack, ${u.hull} hull">
        <img src="${shipUrl(id)}" alt=""><span>${u.name.split(' ')[0]}</span><small>Cost ${u.cost}</small>
      </button>`;
    }).join('')}</div>`);
  }

  // 4. Develop the world.
  if (mine) {
    const project = game.projects.find((p) => p.systemId === sys.id);
    parts.push(`<div class="ac-label">Develop${project ? ` · building ${UPGRADES[project.upgrade].name}` : ''}</div><div class="ac-row">${(Object.keys(UPGRADES) as UpgradeId[])
      .map((u) => {
        const cost = upgradeCost(sys, u);
        const lvl = upgradeLevel(sys, u);
        const max = UPGRADES[u].costs.length;
        const disabled = cost === null || !!project || game.production.league < cost;
        return `<button class="ac-up" data-ac="upgrade" data-id="${u}" ${disabled ? 'disabled' : ''} title="${UPGRADES[u].name} (level ${lvl}/${max}): ${upgradeGain(u)}">
          <span class="ac-icon">${UP_ICON[u]}</span><span>${UPGRADES[u].name.split(' ').at(-1)}</span><small>${cost === null ? 'Max' : `Cost ${cost}`}</small>
        </button>`;
      })
      .join('')}</div>`);
  }

  // 5. Not ours and nothing armed: say how to attack.
  if (!mine && !armed) {
    parts.push(`<p class="ac-hint">${enemyShips ? `${enemyShips} enemy ships here. ` : ''}Select one of your fleets, then send it here.</p>`);
  }

  card.innerHTML = `<div class="ac-head">
      <span><b>${sys.name}</b><small class="${sys.owner}">${FACTION_NAMES[sys.owner]}</small></span>
      <button class="ac-x" data-ac="close" aria-label="Close">×</button>
    </div>
    <div class="ac-stats"><span title="Industry">⚙ ${sys.industry}</span><span title="Defense">⛨ ${sys.defense}/${sys.maxDefense}</span>${mine ? `<span title="Your production">◆ ${game.production.league}</span>` : ''}</div>
    ${parts.join('')}`;
  if (sys.id !== lastSystem) {
    card.classList.remove('pop');
    void card.offsetWidth; // restart the pop-in animation
    card.classList.add('pop');
    lastSystem = sys.id;
  }
}

interface Placement {
  x: number;
  y: number;
  r: number;
  mapW: number;
  mapH: number;
  hidden: boolean;
  avoid: { x: number; y: number }[]; // other worlds and fleets on screen
}

/**
 * Called every frame by the map with the selected world's screen position (null = nothing selected).
 * Tries right, left, below, above and picks the side covering the fewest other worlds and fleets,
 * so the card rarely hides the targets you want to click next.
 */
export function placeAction(at: Placement | null) {
  const show = !!at && hasContent && !at.hidden;
  if (card.hidden === show) card.hidden = !show;
  if (!show || !at) return;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const clampX = (v: number) => Math.min(Math.max(8, v), at.mapW - w - 8);
  const clampY = (v: number) => Math.min(Math.max(8, v), at.mapH - h - 8);
  const gap = at.r + 12;
  const candidates = [
    { left: at.x + gap, top: at.y - h / 2 },
    { left: at.x - gap - w, top: at.y - h / 2 },
    { left: at.x - w / 2, top: at.y + gap },
    { left: at.x - w / 2, top: at.y - gap - h },
  ].map((c, i) => {
    const left = clampX(c.left);
    const top = clampY(c.top);
    const covers = at.avoid.filter((p) => p.x > left - 24 && p.x < left + w + 24 && p.y > top - 24 && p.y < top + h + 24).length;
    // Clamping can push the card back over its own world: penalize that heavily.
    const selfHit = at.x > left - 8 && at.x < left + w + 8 && at.y > top - 8 && at.y < top + h + 8 ? 100 : 0;
    return { left, top, score: covers * 10 + selfHit + i }; // i: mild preference for right, then left
  });
  const best = candidates.reduce((a, b) => (b.score < a.score ? b : a));
  card.style.transform = `translate(${Math.round(best.left)}px, ${Math.round(best.top)}px)`;
}

card.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-ac]');
  if (!el) return;
  const { ac, id } = el.dataset;
  const sysId = store.selectedSystem;
  if (!sysId) return;
  if (ac === 'close') {
    sfx.click();
    select(null);
  } else if (ac === 'send' && store.selectedFleet) {
    const fleetId = store.selectedFleet;
    command({ type: 'move', fleetId, to: sysId });
    dispatchEvent(new CustomEvent(ORDER_EVENT, { detail: fleetId }));
  } else if (ac === 'fleet' && id) {
    sfx.click();
    select(sysId, store.selectedFleet === id ? null : id);
  } else if (ac === 'build' && id) command({ type: 'build', systemId: sysId, unit: id as UnitId });
  else if (ac === 'upgrade' && id) command({ type: 'upgrade', systemId: sysId, upgrade: id as UpgradeId });
});
