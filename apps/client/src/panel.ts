import { CHAPTERS, DIFFICULTIES, EVENTS, FACTION_NAMES, TACTICS, TECHS, UNITS, ZEAL_BANDS, zealBand, type Branch, type TechId } from '@jihad/content';
import { entries, hasTech, incomeOf, techBlocked, techCost, turnsLeft, unitCount, upkeepOf, type BattleLog, type Fleet, type StarSystem } from '@jihad/sim';
import { advise, objectiveLine, threats } from './advisor';
import { shipUrl, type ShipId } from './art';
import { battleMode, lossesOf, toggleBattleMode } from './battlelog';
import { isMuted, sfx, toggleMute } from './sfx';
import { newCampaign, showDecision } from './intro';
import { VERSION, metaCounts, notesUnseen, showAchievements, showCodex, showLegacy, showReleaseNotes } from './meta';
import { PLAYER, busy, command, endTurn, hero, idleFleets, nextIdleFleet, select, sight, store } from './store';

const panel = document.getElementById('panel')!;
const systemName = (id: string) => store.game.systems.find((s) => s.id === id)?.name ?? id;
const BRANCHES: Branch[] = ['Holtzman', 'Industry', 'Faith'];

const icon = (e: string) =>
  e.startsWith('Chapter') ? '★' : e.startsWith('Battle') ? '⚔' : e.includes('captured') ? '⚑' : e.startsWith('Research') ? '⚗' : e.includes('completed') ? '⚙' : '•';

// All interpolated text comes from our own content files, not from user input.
// Keep the panel glanceable: numbers and icons up front, explanations in title tooltips.
export function renderPanel() {
  const { game, report, selectedSystem, message } = store;
  const sys = game.systems.find((s) => s.id === selectedSystem);
  const idle = idleFleets().length;
  const owned = game.systems.filter((s) => s.owner === PLAYER).length;
  const band = zealBand(game.zeal);
  const pending = EVENTS.find((e) => e.id === game.pendingEvent);
  const income = incomeOf(game).league;
  const h = hero();
  const ch = CHAPTERS[game.chapter];
  const advice = advise(game, store.selectedFleet);
  const danger = threats(game);
  panel.innerHTML = `
    <header>
      <div class="title"><h1>The Jihad Begins</h1><span><button data-act="battlemode" class="icon ${battleMode() === 'quick' ? 'off' : ''}" title="Battle playback: ${battleMode() === 'full' ? 'full (click for quick)' : 'quick (click for full)'}">⚔</button><button data-act="mute" class="icon" aria-label="Toggle sound">${isMuted() ? '🔇' : '🔊'}</button></span></div>
      ${
        ch
          ? `<div class="chapter-card">
        <div class="dim small">CHAPTER ${game.chapter + 1}/${CHAPTERS.length} · ${DIFFICULTIES[game.difficulty].name.toUpperCase()}</div>
        <b>${ch.title} <span class="reward" title="Reward: ${ch.rewardText}">🎁</span></b>
        <ul class="objectives">${ch.objectives
          .map((o) => objectiveLine(game, o))
          .map((o) => `<li class="${o.done ? 'done' : ''}">${o.done ? '✔' : '☐'} ${o.text}</li>`)
          .join('')}</ul>
      </div>`
          : ''
      }
      <div class="advisor" style="--hero:${h.color}">
        <span class="crest small-crest" title="${h.name}">${h.sigil}</span>
        <span>${advice.text}</span>
      </div>
      ${
        danger.length
          ? `<div class="threats">${danger
              .slice(0, 3)
              .map((t) => `<div title="${t.size} machine ships reach ${systemName(t.target)} in ${t.turns} turn(s)">⚠ <b>${t.size}</b> → <b>${systemName(t.target)}</b> · ${t.turns}⌛</div>`)
              .join('')}${danger.length > 3 ? `<div class="dim small" title="${danger.slice(3).map((t) => `${t.size} → ${systemName(t.target)}`).join(', ')}">+${danger.length - 3} more</div>` : ''}</div>`
          : ''
      }
      <div class="stats">
        <div title="Turn"><span class="dim">⌛</span><b>${game.turn}</b></div>
        <div title="Production: spend it on ships, buildings and research.&#10;+${income} next turn (fleet upkeep −${upkeepOf(game)} included)."><span class="dim">◆</span><b>${game.production.league}</b><span class="dim small">+${income}</span></div>
        <div title="Worlds held"><span class="dim">⚑</span><b>${owned}</b><span class="dim small">/${game.systems.length}</span></div>
      </div>
      <div class="zeal" title="${band.text} Captures raise Zeal, losses lower it.">
        <div class="zeal-head"><span>Zeal</span><b>${game.zeal} · ${band.name}</b></div>
        <div class="zeal-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${game.zeal}" aria-label="Zeal">
          <span style="width:${game.zeal}%"></span>${ZEAL_BANDS.slice(1).map((b) => `<i style="left:${b.min}%"></i>`).join('')}
        </div>
      </div>
      ${researchHtml()}
      <div class="row endturn">
        ${
          pending
            ? `<button data-act="decide" class="primary pulse">Decide: ${pending.title}</button>`
            : `<button data-act="end" class="primary ${advice.endTurn && !busy ? 'pulse' : ''}" ${game.winner || busy ? 'disabled' : ''}>${busy ? 'Resolving…' : 'End turn <kbd>Space</kbd>'}</button>`
        }
        <button data-act="idle" ${idle ? '' : 'disabled'} title="Next fleet without orders (N)">⚓ ${idle}</button>
      </div>
    </header>
    ${game.winner ? `<p class="banner">${game.winner === PLAYER ? 'Victory. Omnius has fallen.' : 'Defeat. Salusa Secundus has fallen.'}</p>` : ''}
    ${message ? `<p class="msg">${message}</p>` : ''}
    ${sys ? systemHtml(sys) : ''}
    ${busy ? '' : battlesHtml(report?.battleLogs ?? [])}
    ${
      !busy && report?.events.length
        ? `<section><h2>Turn ${report.turn}</h2><ul class="log">${report.events.map((e) => `<li><span>${icon(e)}</span>${e}</li>`).join('')}</ul></section>`
        : ''
    }
    ${helpHtml()}
    <footer class="row"><button data-act="codex" title="Codex">📜 ${metaCounts().codex}</button><button data-act="achievements" title="Achievements">🏆 ${metaCounts().achievements}</button><button data-act="legacy" title="Legacy perks">✦ ${metaCounts().legacy}</button><button data-act="new" class="secondary">New game</button></footer>
    <button data-act="notes" class="version" title="Release notes">v${VERSION}${notesUnseen() ? ' <i class="new-dot" aria-label="new"></i>' : ''}</button>`;
}

/** Battle report: League battles this turn, ships before and after per side. Click one to look at it. */
function battlesHtml(logs: BattleLog[]) {
  const mine = logs.filter((l) => l.sides.some((s) => s.faction === PLAYER));
  if (!mine.length) return '';
  const side = (log: BattleLog, s: BattleLog['sides'][number]) => {
    const lost = lossesOf(log, s.faction);
    const t = TACTICS.find((x) => x.id === log.tactics?.[s.faction]);
    const beaten = log.countered?.includes(s.faction);
    const tac = t ? `<span class="tac-mini ${beaten ? 'beaten' : ''}" title="${t.name}${beaten ? ': countered' : ''}">${t.icon}</span>` : '';
    return `<span class="bt-side ${s.faction}">${tac}${entries(s.start)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => {
        const left = n - (lost[id] ?? 0);
        const icon = id === 'garrison' ? '<b title="Garrison">⛨</b>' : `<img src="${shipUrl(id as ShipId)}" alt="" title="${UNITS[id].name}">`;
        return `<span class="unit">${icon}${n}<span class="dim">→</span><b class="${left < n ? 'lost' : ''}">${left}</b></span>`;
      })
      .join('')}</span>`;
  };
  const rows = mine.map((log) => {
    const at = typeof log.at === 'string' ? log.at : log.at[0];
    const place = typeof log.at === 'string' ? systemName(log.at) : `${systemName(log.at[0])}–${systemName(log.at[1])}`;
    const standing = log.sides.filter((s) => unitCount(s.start) - unitCount(lossesOf(log, s.faction)) > 0).map((s) => s.faction);
    const [verdict, cls] = standing.length > 1 ? ['Stalemate', 'draw'] : standing.includes(PLAYER) ? ['Victory', 'won'] : ['Defeat', 'lost'];
    const ours = log.sides.find((s) => s.faction === PLAYER)!;
    return `<div class="battle-row" data-act="focus" data-id="${at}" role="button" tabindex="0" title="Show on the map">
      <div><b>${place}</b><span class="verdict ${cls}">${verdict}</span></div>
      <div class="bt-sides">${side(log, ours)}<span class="dim small">vs</span>${log.sides.filter((s) => s !== ours).map((s) => side(log, s)).join('')}</div>
    </div>`;
  });
  return `<section><h2>Battles</h2>${rows.join('')}</section>`;
}

/** 3×3 icon grid, one column per branch; the tooltip carries the details. */
function researchHtml() {
  const { game } = store;
  const cell = (id: TechId) => {
    const t = TECHS.find((x) => x.id === id)!;
    const done = hasTech(game, id);
    const active = game.research === id;
    const why = done || active ? null : techBlocked(game, id);
    const state = done ? 'done' : active ? 'active' : why ? 'locked' : 'open';
    const cost = techCost(game, id);
    const status = done ? 'Researched' : active ? 'Ready next turn' : (why ?? 'Click to research');
    return `<button class="tech ${state}" data-act="research" data-id="${id}" ${state === 'open' ? '' : 'aria-disabled="true"'} title="${t.name} · ◆${cost}&#10;${t.desc}&#10;${status}">${t.icon}<small>${done ? '✔' : cost}</small></button>`;
  };
  return `<div class="research" aria-label="Research">${BRANCHES.map(
    (b) => `<div class="branch"><span class="dim small">${b}</span>${TECHS.filter((t) => t.branch === b)
      .map((t) => cell(t.id))
      .join('')}</div>`,
  ).join('')}</div>`;
}

function helpHtml() {
  return `<details class="help" ${helpOpen ? 'open' : ''}>
    <summary>How to play</summary>
    <ul>
      <li>Complete chapter goals. If Salusa Secundus falls, you lose.</li>
      <li>Click a fleet, then a world, to move it. One lane per turn.</li>
      <li>Click your world to build ships or develop it.</li>
      <li>Spend ◆ on research for new ships and bonuses.</li>
      <li><b class="machines">Red routes</b> show where machines you can see strike next.</li>
      <li>Give each fleet a battle tactic: ➶ Barrage beats ⚔ Boarding, ⚔ Boarding beats ⛨ Wall, ⛨ Wall beats ➶ Barrage. Omnius learns your favourite.</li>
      <li>Fog hides the map beyond one lane. A Pathfinder Skiff sees 2.</li>
      <li>Hover anything for details.</li>
    </ul>
    <p class="dim small"><kbd>Space</kbd> end turn · <kbd>N</kbd> next fleet · <kbd>Esc</kbd> cancel · drag/scroll the map</p>
  </details>`;
}

function fleetHtml(f: Fleet) {
  const mine = f.owner === PLAYER;
  const sel = f.id === store.selectedFleet;
  const ships = entries(f.units)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => `<span class="unit" title="${UNITS[id].name}"><img src="${shipUrl(id as ShipId)}" alt="${UNITS[id].name}">${n}</span>`)
    .join('');
  const status = f.path.length ? `→ ${systemName(f.path.at(-1)!)} · ${turnsLeft(store.game, f)}⌛` : '';
  return `<div class="fleet ${f.owner} ${sel ? 'sel' : ''}" ${mine ? `data-act="fleet" data-id="${f.id}" role="button" tabindex="0" title="Click to give orders"` : ''}>
    <div class="units">${ships}</div>
    ${status ? `<div class="dim small">${status}</div>` : ''}
  </div>`;
}

// Building and developing live on the world's action card; the panel only shows what is here.
function systemHtml(sys: StarSystem) {
  const { game } = store;
  const seen = sight().has(sys.id);
  if (!seen) {
    const intel = game.intel[sys.id];
    const mine = game.fleets.filter((f) => f.systemId === sys.id && f.owner === PLAYER);
    return `<section><h2>${sys.name}</h2><p class="dim">${intel ? `Last seen turn ${intel.turn}: <span class="${intel.owner}">${FACTION_NAMES[intel.owner]}</span>` : 'Unexplored'} · hidden by the fog</p>${mine.map(fleetHtml).join('')}</section>`;
  }
  const fleets = game.fleets.filter((f) => f.systemId === sys.id);
  const queued = game.queue.filter((b) => b.systemId === sys.id && b.faction === PLAYER);
  return `
    <section>
      <h2>${sys.name}</h2>
      <p class="${sys.owner}">${FACTION_NAMES[sys.owner]}${sys.id === hero().home ? ` · <span style="color:${hero().color}" title="Homeworld of ${hero().name}">★</span>` : ''}</p>
      <p class="dim"><span title="Industry">⚙ ${sys.industry}</span> · <span title="Defense">⛨ ${sys.defense}/${sys.maxDefense}</span>${sys.shipyard ? ' · <span title="Shipyard">⚓</span>' : ''}${sys.capital ? ' · <span title="Capital">♛</span>' : ''}</p>
      ${fleets.map(fleetHtml).join('')}
      ${queued.length ? `<p class="dim small" title="Ready next turn">⚙ ${queued.map((b) => UNITS[b.unit].name).join(', ')}</p>` : ''}
    </section>`;
}

let helpOpen = false;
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
  else if (act === 'legacy') showLegacy(renderPanel);
  else if (act === 'battlemode') {
    toggleBattleMode();
    sfx.click();
    renderPanel();
  } else if (act === 'focus' && id) {
    sfx.click();
    store.focusSystem = id;
    select(id);
  }
  else if (act === 'notes') showReleaseNotes(renderPanel);
  else if (act === 'mute') {
    toggleMute();
    sfx.click();
    renderPanel();
  } else if (act === 'new') newCampaign(true);
  else if (act === 'fleet' && id) {
    sfx.click();
    select(store.selectedSystem, store.selectedFleet === id ? null : id);
  } else if (act === 'research' && id) {
    // Locked techs stay clickable so the command reports why (e.g. "Needs Layered Shields first.").
    command({ type: 'research', tech: id as TechId });
  }
});
