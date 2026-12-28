import { CHAPTERS, EVENTS, FACTION_NAMES, UNITS, UNIT_BLURBS, UPGRADES, FACTORY_INDUSTRY, FORTRESS_DEFENSE, ZEAL_BANDS, zealBand, type UnitId, type UpgradeId } from '@jihad/content';
import { entries, upgradeCost, upgradeLevel, type Fleet, type StarSystem } from '@jihad/sim';
import { advise, objectiveLine, threats } from './advisor';
import { shipUrl, type ShipId } from './art';
import { isMuted, sfx, toggleMute } from './sfx';
import { newCampaign, showDecision } from './intro';
import { metaCounts, showAchievements, showCodex } from './meta';
import { PLAYER, busy, command, endTurn, hero, idleFleets, nextIdleFleet, select, store } from './store';

const panel = document.getElementById('panel')!;
const systemName = (id: string) => store.game.systems.find((s) => s.id === id)?.name ?? id;
const BUILDABLE = (Object.keys(UNITS) as UnitId[]).filter((id) => UNITS[id].faction === PLAYER) as ShipId[];

const icon = (e: string) =>
  e.startsWith('Chapter') ? '★' : e.startsWith('Battle') ? '⚔' : e.includes('captured') ? '⚑' : e.includes('completed') ? '⚙' : '•';

// All interpolated text comes from our own content files, not from user input.
export function renderPanel() {
  const { game, report, selectedSystem, message } = store;
  const sys = game.systems.find((s) => s.id === selectedSystem);
  const idle = idleFleets().length;
  const owned = game.systems.filter((s) => s.owner === PLAYER).length;
  const band = zealBand(game.zeal);
  const pending = EVENTS.find((e) => e.id === game.pendingEvent);
  const income = Math.floor(game.systems.filter((s) => s.owner === PLAYER).reduce((a, s) => a + s.industry, 0) * band.income);
  const h = hero();
  const ch = CHAPTERS[game.chapter];
  const advice = advise(game, store.selectedFleet);
  const danger = threats(game);
  panel.innerHTML = `
    <header>
      <div class="title"><h1>The Jihad Begins</h1><button data-act="mute" class="icon" aria-label="Toggle sound">${isMuted() ? '🔇' : '🔊'}</button></div>
      ${
        ch
          ? `<div class="chapter-card">
        <div class="dim small">CHAPTER ${game.chapter + 1} OF ${CHAPTERS.length}</div>
        <b>${ch.title}</b>
        <ul class="objectives">${ch.objectives
          .map((o) => objectiveLine(game, o))
          .map((o) => `<li class="${o.done ? 'done' : ''}">${o.done ? '✔' : '☐'} ${o.text}</li>`)
          .join('')}</ul>
        <div class="dim small">Reward: ${ch.rewardText}</div>
      </div>`
          : ''
      }
      <div class="advisor" style="--hero:${h.color}">
        <span class="crest small-crest">${h.sigil}</span>
        <span><b>${h.name.split(' ')[0]}:</b> ${advice.text}</span>
      </div>
      ${
        danger.length
          ? `<div class="threats">${danger
              .map((t) => `<div>⚠ <b>${t.size}</b> machine ships → <b>${systemName(t.target)}</b> in ${t.turns} turn${t.turns > 1 ? 's' : ''}</div>`)
              .join('')}</div>`
          : ''
      }
      <div class="stats">
        <div><span class="dim">Turn</span><b>${game.turn}</b></div>
        <div><span class="dim">Production</span><b>${game.production.league}</b><span class="dim small">+${income}/turn</span></div>
        <div><span class="dim">Worlds</span><b>${owned}</b><span class="dim small">of ${game.systems.length}</span></div>
      </div>
      <div class="zeal">
        <div class="zeal-head"><span>Zeal of the Jihad</span><b>${game.zeal} · ${band.name}</b></div>
        <div class="zeal-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${game.zeal}" aria-label="Zeal">
          <span style="width:${game.zeal}%"></span>${ZEAL_BANDS.slice(1).map((b) => `<i style="left:${b.min}%"></i>`).join('')}
        </div>
        <div class="dim small">${band.text}</div>
      </div>
      <div class="row">
        ${
          pending
            ? `<button data-act="decide" class="primary pulse">Decide: ${pending.title}</button>`
            : `<button data-act="end" class="primary ${advice.endTurn && !busy ? 'pulse' : ''}" ${game.winner || busy ? 'disabled' : ''}>${busy ? 'Resolving…' : 'End turn <kbd>Space</kbd>'}</button>`
        }
        <button data-act="idle" ${idle ? '' : 'disabled'}>Next idle fleet (${idle}) <kbd>N</kbd></button>
      </div>
    </header>
    ${game.winner ? `<p class="banner">${game.winner === PLAYER ? 'Victory. Omnius has fallen on Corrin.' : 'Defeat. Salusa Secundus has fallen.'}</p>` : ''}
    ${message ? `<p class="msg">${message}</p>` : ''}
    ${sys ? systemHtml(sys) : '<p class="hint">Click a world or a fleet on the map to see details.</p>'}
    ${
      report?.events.length
        ? `<section><h2>Turn ${report.turn} report</h2><ul class="log">${report.events.map((e) => `<li><span>${icon(e)}</span>${e}</li>`).join('')}</ul></section>`
        : ''
    }
    ${helpHtml()}
    <footer class="row"><button data-act="codex">Codex ${metaCounts().codex}</button><button data-act="achievements">Achievements ${metaCounts().achievements}</button><button data-act="new" class="secondary">New game</button></footer>`;
}

function helpHtml() {
  return `<details class="help" ${(helpOpen ?? store.game.turn <= 2) ? 'open' : ''}>
    <summary>How to play</summary>
    <h3>Goal</h3>
    <p>Complete each chapter's objectives (top of this panel). The last chapter is capturing <b class="machines">Corrin</b>. You lose if <b class="league">Salusa Secundus</b> falls.</p>
    <h3>A turn</h3>
    <ul>
      <li><b>Send a fleet:</b> click it (orders mode: banner + crosshair), then click the destination world. Dragging a fleet onto a world or right-clicking also works. Fleets move <b>one lane per turn</b>.</li>
      <li><b>Click a world</b> (with no fleet selected) to open its card: build ships, develop it, inspect it. <kbd>Esc</kbd> cancels orders mode.</li>
      <li>Build ships at <b>shipyard</b> worlds (orbiting station). They appear next turn.</li>
      <li>Press <b>End turn</b> (<kbd>Space</kbd>). Everything moves and fights at once.</li>
    </ul>
    <h3>Combat</h3>
    <ul>
      <li>Fleets fight when they meet enemies or reach a defended world. Up to 3 rounds per turn; it continues next turn if both sides survive.</li>
      <li>A world's <b>defense</b> (garrison) must be destroyed before you can capture it.</li>
      <li>League ships have <b>Holtzman shields</b>: machine weapons do 40% less damage to them.</li>
      <li>With a fleet selected, hover a world to see your <b>win chance</b>.</li>
    </ul>
    <h3>Reading the map</h3>
    <ul>
      <li><b class="machines">Red dashed routes</b> show where machine fleets will strike, one turn ahead.</li>
      <li><b style="color:var(--accent)">Gold rings</b> mark chapter objectives.</li>
      <li>Each world adds its industry to your production every turn.</li>
      <li>A <b>shield bubble</b> around a world means a Shield Fortress.</li>
    </ul>
    <h3>Developing worlds</h3>
    <ul>
      <li>Click any world you own to build: <b>Industrial Complex</b> (+2 industry), <b>Shield Fortress</b> (+3 defense) or <b>Orbital Shipyard</b>.</li>
      <li>Garrisons regrow +1 per turn when no enemy is present.</li>
      <li>Freshly conquered worlds are weak (defense 1). Fortify frontier worlds first.</li>
    </ul>
    <h3>Tips</h3>
    <ul>
      <li>Concentrate: idle fleets in the same world merge into one stronger fleet.</li>
      <li>Ballistas are expensive but survive far longer than frigates.</li>
      <li>Keep a fleet at Salusa Secundus once the machines start raiding (chapter 3).</li>
    </ul>
    <h3>Zeal and decisions</h3>
    <ul>
      <li><b>Zeal</b> is the fervor of the Jihad. Liberating worlds raises it, losing worlds lowers it, and it fades toward 50 over time.</li>
      <li>Below 25 the nobles waver (−25% production). From 75 the faithful fight harder (+20% damage). Above 90, fanaticism brings purges (−15% production).</li>
      <li>Every few turns a <b>decision</b> arrives. Each choice has a cost: read the effects before you pick.</li>
    </ul>
    <p class="dim small">Camera: drag empty space to pan (it glides), scroll or <kbd>+</kbd>/<kbd>−</kbd> to zoom, arrows or WASD to move, double-click a world to focus. <kbd>Esc</kbd> deselects.</p>
  </details>`;
}

function fleetHtml(f: Fleet) {
  const mine = f.owner === PLAYER;
  const sel = f.id === store.selectedFleet;
  const ships = entries(f.units)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => `<span class="unit"><img src="${shipUrl(id as ShipId)}" alt="">${n}× ${UNITS[id].name}</span>`)
    .join('');
  const status = f.path.length ? `→ ${systemName(f.path.at(-1)!)} · ${f.path.length} turn${f.path.length > 1 ? 's' : ''}` : mine ? 'Awaiting orders' : '';
  return `<div class="fleet ${f.owner} ${sel ? 'sel' : ''}" ${mine ? `data-act="fleet" data-id="${f.id}" role="button" tabindex="0"` : ''}>
    <div class="units">${ships}</div>
    <div class="dim small">${status}${mine && !sel ? ' · click to give orders' : ''}${sel ? ' · <b>orders mode</b>: click a destination world' : ''}</div>
  </div>`;
}

function systemHtml(sys: StarSystem) {
  const { game } = store;
  const fleets = game.fleets.filter((f) => f.systemId === sys.id);
  const queued = game.queue.filter((b) => b.systemId === sys.id && b.faction === PLAYER);
  const buildable = sys.owner === PLAYER && sys.shipyard;
  const traits = [`Industry ${sys.industry}`, `Defense ${sys.defense}/${sys.maxDefense}`, sys.shipyard && 'Shipyard', sys.capital && 'Capital'];
  return `
    <section>
      <h2>${sys.name}</h2>
      <p class="${sys.owner}">${FACTION_NAMES[sys.owner]}</p>
      <p class="dim">${traits.filter(Boolean).join(' · ')}</p>
      ${sys.id === hero().home ? `<p class="homeworld" style="--hero:${hero().color}">★ Homeworld of ${hero().name}</p>` : ''}
      ${fleets.map(fleetHtml).join('') || '<p class="dim">No fleets here.</p>'}
      ${queued.length ? `<p class="dim">In production: ${queued.map((b) => UNITS[b.unit].name).join(', ')} (ready next turn)</p>` : ''}
      ${
        buildable
          ? `<h3>Shipyard</h3><div class="builds">${BUILDABLE.map((id) => {
              const u = UNITS[id];
              return `<button class="build" data-act="build" data-id="${id}" ${game.production.league < u.cost ? 'disabled' : ''}>
                <img src="${shipUrl(id)}" alt="">
                <span><b>${u.name}</b><span class="dim small">${UNIT_BLURBS[id]}</span><span class="small">⚔ ${u.attack} attack · ⛨ ${u.hull} hull · <span class="ucost">Cost ${u.cost}</span></span></span>
              </button>`;
            }).join('')}</div>`
          : ''
      }
      ${sys.owner === PLAYER ? developmentHtml(sys) : ''}
    </section>`;
}

function developmentHtml(sys: StarSystem) {
  const { game } = store;
  const project = game.projects.find((p) => p.systemId === sys.id);
  const items = (Object.keys(UPGRADES) as UpgradeId[]).map((u) => {
    const def = UPGRADES[u];
    const level = upgradeLevel(sys, u);
    const cost = upgradeCost(sys, u);
    const pips = def.costs.map((_, i) => `<span class="pip ${i < level ? 'on' : ''}"></span>`).join('');
    const gain =
      u === 'factory'
        ? `+${FACTORY_INDUSTRY} industry every turn${cost ? ` · pays back in ${Math.ceil(cost / FACTORY_INDUSTRY)} turns` : ''}`
        : u === 'fortress'
          ? `+${FORTRESS_DEFENSE} defense (now ${sys.maxDefense} → ${sys.maxDefense + FORTRESS_DEFENSE})`
          : 'Build ships at this world';
    const disabled = cost === null || !!project || game.production.league < cost;
    return `<button class="upgrade" data-act="upgrade" data-id="${u}" ${disabled ? 'disabled' : ''}>
      <span class="uname"><b>${def.name}</b><span class="pips" title="Level ${level} of ${def.costs.length}">${pips}</span></span>
      ${cost === null ? '<span class="small dim">Fully built</span>' : `<span class="small"><span class="ucost">Cost ${cost}</span> <span class="dim">→</span> <span class="ugain">${gain}</span></span>`}
      ${cost !== null ? '<span class="dim small">Ready next turn</span>' : ''}
    </button>`;
  });
  return `<h3>Development</h3>
    ${project ? `<p class="dim">Under construction: <b>${UPGRADES[project.upgrade].name}</b> (ready next turn)</p>` : '<p class="dim small">One project per world each turn. Buildings stay if the world is captured.</p>'}
    <div class="upgrades">${items.join('')}</div>`;
}

let helpOpen: boolean | null = null; // null = default (open in the first turns)
// 'toggle' does not bubble, so listen in the capture phase.
panel.addEventListener('toggle', (e) => (e.target as HTMLElement).matches('details.help') && (helpOpen = (e.target as HTMLDetailsElement).open), true);

panel.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el) return;
  const { act, id } = el.dataset;
  if (act === 'end') endTurn();
  else if (act === 'idle') nextIdleFleet();
  else if (act === 'decide') showDecision();
  else if (act === 'codex') showCodex();
  else if (act === 'achievements') showAchievements();
  else if (act === 'mute') {
    toggleMute();
    sfx.click();
    renderPanel();
  } else if (act === 'new') newCampaign(true);
  else if (act === 'fleet' && id) {
    sfx.click();
    select(store.selectedSystem, store.selectedFleet === id ? null : id);
  } else if (act === 'build' && id && store.selectedSystem) command({ type: 'build', systemId: store.selectedSystem, unit: id as UnitId });
  else if (act === 'upgrade' && id && store.selectedSystem) command({ type: 'upgrade', systemId: store.selectedSystem, upgrade: id as UpgradeId });
});
