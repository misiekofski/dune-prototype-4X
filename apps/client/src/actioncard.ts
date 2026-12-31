// Floating card next to the selected world: everything you can do there, one click away.
// Normal mode: left-click a world = this card. Orders mode (a fleet selected) hides it; see renderOrders.
import { FACTION_NAMES, FACTORY_INDUSTRY, FORTRESS_DEFENSE, TACTICS, UNITS, UNIT_BLURBS, UPGRADES, type TacticId, type UnitId, type UpgradeId } from '@jihad/content';
import { hasTech, unitCost, unitCount, upgradeCost, upgradeLevel, type Fleet } from '@jihad/sim';
import { shipUrl, type ShipId } from './art';
import { sfx } from './sfx';
import { hideTip } from './ui';
import { PLAYER, command, select, sight, store } from './store';

const card = document.getElementById('action')!;
const UP_ICON: Record<UpgradeId, string> = { factory: '⚙', fortress: '⛨', shipyard: '⚓' };
const BUILDABLE = (Object.keys(UNITS) as UnitId[]).filter((id) => UNITS[id].faction === PLAYER) as ShipId[];
let hasContent = false;
let lastSystem: string | null = null;

/** Heaviest hull present: the ship that represents the fleet. */
const leadShip = (f: Fleet): ShipId =>
  (Object.keys(f.units) as UnitId[]).filter((id) => (f.units[id] ?? 0) > 0 && id !== 'garrison').sort((a, b) => UNITS[b].hull - UNITS[a].hull)[0] as ShipId;

function upgradeGain(u: UpgradeId): string {
  return u === 'factory' ? `+${FACTORY_INDUSTRY} industry/turn` : u === 'fortress' ? `+${FORTRESS_DEFENSE} defense` : 'Build ships here';
}

const orders = document.getElementById('orders')!;

/** Orders-mode banner: makes it obvious that the next click on a world sends the fleet. */
function renderOrders(): boolean {
  const f = store.game.fleets.find((x) => x.id === store.selectedFleet && x.owner === PLAYER);
  orders.hidden = !f;
  if (f) {
    const tactics = TACTICS.filter((t) => t.faction === PLAYER)
      .map((t) => {
        const counters = TACTICS.find((x) => x.id === t.counters);
        const tip = `${t.name}: ${t.desc}${counters ? `&#10;Beats ${counters.name}.` : ''}`;
        return `<button class="tac ${f.tactic === t.id ? 'on' : ''}" data-ac="tactic" data-id="${t.id}" title="${tip}" aria-pressed="${f.tactic === t.id}">${t.icon}</button>`;
      })
      .join('');
    orders.innerHTML = `<img src="${shipUrl(leadShip(f))}" alt=""><span><b>${unitCount(f.units)} ships</b>Pick a destination</span><span class="tactics" title="Battle tactic">${tactics}</span><button data-ac="cancel">Cancel <kbd>Esc</kbd></button>`;
  }
  return !!f;
}

orders.addEventListener('click', (e) => {
  const tac = (e.target as HTMLElement).closest<HTMLElement>('[data-ac=tactic]');
  if (tac && store.selectedFleet) {
    const f = store.game.fleets.find((x) => x.id === store.selectedFleet);
    const id = tac.dataset.id as TacticId;
    command({ type: 'tactic', fleetId: store.selectedFleet, tactic: f?.tactic === id ? null : id }); // click again to clear
    return;
  }
  if (!(e.target as HTMLElement).closest('[data-ac=cancel]')) return;
  sfx.click();
  select(store.selectedSystem);
});

export function renderAction() {
  const { game, selectedSystem } = store;
  const sys = game.systems.find((s) => s.id === selectedSystem);
  const inOrders = renderOrders();
  hasContent = !!sys && !game.winner && !inOrders; // orders mode: the map is for choosing a target, not building
  if (!hasContent || !sys) {
    card.hidden = true;
    lastSystem = null;
    return;
  }
  const mine = sys.owner === PLAYER;
  const seen = sight().has(sys.id);
  const intel = game.intel[sys.id];
  const here = game.fleets.filter((f) => f.systemId === sys.id && (f.owner === PLAYER || seen));
  const myFleets = here.filter((f) => f.owner === PLAYER);
  const enemyShips = here.filter((f) => f.owner !== PLAYER).reduce((a, f) => a + unitCount(f.units), 0);
  const parts: string[] = [];
  let fleetChips = '';

  // Your fleets here: click one to give it orders (enters orders mode, this card closes).
  if (myFleets.length) {
    fleetChips = (`${myFleets
      .map(
        (f) => `<button class="ac-fleet" data-ac="fleet" data-id="${f.id}" title="Give orders${f.path.length ? ' (moving)' : ''}">
          <img src="${shipUrl(leadShip(f))}" alt=""><b>${unitCount(f.units)}</b>${f.tactic ? `<i class="tac-mini">${TACTICS.find((t) => t.id === f.tactic)?.icon}</i>` : ''}
        </button>`,
      )
      .join('')}`);
  }

  // 3. Build ships (own shipyard).
  if (mine && sys.shipyard) {
    const queued = game.queue.filter((b) => b.systemId === sys.id && b.faction === PLAYER).length;
    const ships = BUILDABLE.filter((id) => !UNITS[id].tech || hasTech(game, UNITS[id].tech!));
    parts.push(`<div class="ac-row" title="Build${queued ? ` · ${queued} queued` : ''}">${ships.map((id) => {
      const u = UNITS[id];
      const cost = unitCost(game, PLAYER, id);
      return `<button class="ac-build" data-ac="build" data-id="${id}" ${game.production.league < cost ? 'disabled' : ''} title="${u.name}: ⚔${u.attack} ⛨${u.hull}${u.tags.includes('shielded') ? ' · shielded' : ''}&#10;${UNIT_BLURBS[id]}">
        <img src="${shipUrl(id)}" alt="${u.name}"><small>◆${cost}</small>
      </button>`;
    }).join('')}</div>`);
  }

  // 4. Develop the world.
  if (mine) {
    const project = game.projects.find((p) => p.systemId === sys.id);
    parts.push(`<div class="ac-row" title="Develop${project ? ` · ${UPGRADES[project.upgrade].name} next turn` : ''}">${(Object.keys(UPGRADES) as UpgradeId[])
      .map((u) => {
        const cost = upgradeCost(sys, u);
        const lvl = upgradeLevel(sys, u);
        const max = UPGRADES[u].costs.length;
        const disabled = cost === null || !!project || game.production.league < cost;
        return `<button class="ac-up" data-ac="upgrade" data-id="${u}" ${disabled ? 'disabled' : ''} title="${UPGRADES[u].name} (level ${lvl}/${max}): ${upgradeGain(u)}">
          <span class="ac-icon">${project?.upgrade === u ? '⏳' : UP_ICON[u]}</span><small>${cost === null ? 'Max' : `◆${cost}`}</small>
        </button>`;
      })
      .join('')}</div>`);
  }

  // Not ours: say how to attack.
  if (!mine) {
    parts.push(
      seen
        ? `<p class="ac-hint">${enemyShips ? `⚠ ${enemyShips} enemy ships. ` : ''}Send a fleet here to attack.</p>`
        : `<p class="ac-hint">${intel ? `Last seen turn ${intel.turn}.` : 'Unexplored.'} Hidden by the fog: send a scout.</p>`,
    );
  }

  card.innerHTML = `<div class="ac-head">
      <span><b>${sys.name}</b>${seen ? `<small class="${sys.owner}">${FACTION_NAMES[sys.owner]}</small>` : intel ? `<small class="${intel.owner}">${FACTION_NAMES[intel.owner]}?</small>` : '<small>Unknown</small>'}</span>
      <button class="ac-x" data-ac="close" aria-label="Close">×</button>
    </div>
    <div class="ac-stats"><span title="Industry">⚙ ${seen ? sys.industry : '?'}</span><span title="Defense">⛨ ${seen ? `${sys.defense}/${sys.maxDefense}` : '?'}</span>${mine ? `<span title="Your production">◆ ${game.production.league}</span>` : ''}${fleetChips}</div>
    ${parts.join('')}`;
  hideTip(); // the world's hover tooltip would sit on top of its own card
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
  // Sides first, then diagonals, then the four map corners as a last resort.
  const candidates = [
    { left: at.x + gap, top: at.y - h / 2 },
    { left: at.x - gap - w, top: at.y - h / 2 },
    { left: at.x - w / 2, top: at.y + gap },
    { left: at.x - w / 2, top: at.y - gap - h },
    { left: at.x + gap, top: at.y + gap * 0.5 },
    { left: at.x + gap, top: at.y - gap * 0.5 - h },
    { left: at.x - gap - w, top: at.y + gap * 0.5 },
    { left: at.x - gap - w, top: at.y - gap * 0.5 - h },
    { left: 8, top: 8 },
    { left: at.mapW, top: 8 },
    { left: 8, top: at.mapH },
    { left: at.mapW, top: at.mapH },
  ].map((c, i) => {
    const left = clampX(c.left);
    const top = clampY(c.top);
    const covers = at.avoid.filter((p) => p.x > left - 24 && p.x < left + w + 24 && p.y > top - 24 && p.y < top + h + 24).length;
    // Clamping can push the card back over its own world: penalize that heavily.
    const selfHit = at.x > left - 8 && at.x < left + w + 8 && at.y > top - 8 && at.y < top + h + 8 ? 100 : 0;
    // Covering a world you may want to click next is the worst; then prefer staying close to the selection.
    const far = Math.hypot(left + w / 2 - at.x, top + h / 2 - at.y) / 80;
    return { left, top, score: covers * 30 + selfHit + far + i * 0.1 };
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
  } else if (ac === 'fleet' && id) {
    sfx.click();
    select(sysId, id); // enter orders mode with this fleet
  } else if (ac === 'build' && id) command({ type: 'build', systemId: sysId, unit: id as UnitId });
  else if (ac === 'upgrade' && id) command({ type: 'upgrade', systemId: sysId, upgrade: id as UpgradeId });
});
