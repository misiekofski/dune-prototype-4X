// Renderer-agnostic map logic, shared by the 2D (Phaser) and 3D (Three.js) maps:
// colours, tooltip text, and everything that happens after a turn's animation.
import { FACTION_NAMES, LEAGUE_CHEERS, OMNIUS_TAUNTS, TACTICS, TITANS, TITAN_REWARD, UNITS, type FactionId, type TitanId, type UnitId } from '@jihad/content';
import { entries, fleetSpeed, knownOwner, turnsLeft, unitCount, type Fleet, type TurnReport } from '@jihad/sim';
import { cachedOdds, threats } from './advisor';
import { newCampaign, showChapter, showDecision, showTitans } from './intro';
import { awardLegacy } from './meta';
import { sfx } from './sfx';
import { PLAYER, hero, sight, store } from './store';
import { showOverlay, toast } from './ui';

/** What main.ts needs from a map, 2D or 3D. */
export interface MapView {
  sync(): void;
  zoomBy(f: number): void;
  resetView(): void;
  nudge(dx: number, dy: number): void;
  skipBattles(): void;
}

export const OWNER_COLOR: Record<FactionId, number> = { league: 0x4fa3ff, machines: 0xff4a3a, unallied: 0xd9b45a };
export const OWNER_CSS: Record<FactionId, string> = { league: '#9fd1ff', machines: '#ff9a92', unallied: '#e8d39a' };
export const FOG_COLOR = 0x6b6f7a; // never explored: owner unknown

/** Owner colour as the League knows it (last seen under fog). */
export const knownColor = (id: string) => {
  const o = knownOwner(store.game, id, sight());
  return o ? OWNER_COLOR[o] : FOG_COLOR;
};

export const pctColor = (p: number) => (p >= 0.7 ? '#8fe39a' : p >= 0.4 ? '#ffd27a' : '#ff8a80');
export const titanOf = (f: Fleet): TitanId | undefined => TITANS.find((t) => (f.units[t.id] ?? 0) > 0)?.id;
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

// ---------- tooltips ----------

/** World tooltip. preview = route of the selected fleet to this world, if any. */
export function systemTip(systemId: string, preview: string[] | null): string {
  const { game, selectedFleet } = store;
  const sys = game.systems.find((s) => s.id === systemId)!;
  const fleet = game.fleets.find((f) => f.id === selectedFleet);
  const turns = preview && fleet ? Math.ceil(preview.length / fleetSpeed(game, fleet)) : 0;
  const turnText = `<i>${turns} turn${turns > 1 ? 's' : ''}</i>`;
  if (!sight().has(systemId)) {
    const seen = game.intel[systemId];
    const lines = [`<b>${sys.name}</b>`, seen ? `Last seen turn ${seen.turn}: <span style="color:${OWNER_CSS[seen.owner]}">${FACTION_NAMES[seen.owner]}</span>` : 'Unexplored', '<i>Hidden by the fog. A scout sees 2 lanes.</i>'];
    if (turns) lines.push(`${turnText} · odds unknown`);
    return lines.join('<br>');
  }
  const strength = (o: FactionId) => game.fleets.filter((f) => f.systemId === systemId && f.owner === o).reduce((a, f) => a + unitCount(f.units), 0);
  const lines = [
    `<b>${sys.name}</b>`,
    `<span style="color:${OWNER_CSS[sys.owner]}">${FACTION_NAMES[sys.owner]}</span>`,
    `Industry ${sys.industry} · Defense ${sys.defense}/${sys.maxDefense}${sys.shipyard ? ' · Shipyard' : ''}`,
  ];
  const l = strength('league');
  const m = strength('machines');
  if (l || m) lines.push(`Ships: <span style="color:${OWNER_CSS.league}">${l}</span> vs <span style="color:${OWNER_CSS.machines}">${m}</span>`);
  if (turns && fleet) {
    const odds = cachedOdds(game, fleet, systemId);
    lines.push(`${turnText} · ${odds === null ? 'no enemies there' : `<b style="color:${pctColor(odds)}">${Math.round(odds * 100)}% win chance</b>`}`);
  }
  return lines.join('<br>');
}

export function fleetTip(f: Fleet): string {
  const units = entries(f.units)
    .filter(([, n]) => n > 0)
    .map(([id, n]: [UnitId, number]) => `${n}× ${UNITS[id].name}`)
    .join('<br>');
  const t = TITANS.find((x) => x.id === titanOf(f));
  const hint =
    f.owner === PLAYER
      ? f.path.length
        ? `En route, ${turnsLeft(store.game, f)} turn(s)`
        : '<b>Click to give orders</b>'
      : t
        ? `<b>☠ Titan ${UNITS[t.id].name}</b>, ${t.title}<br>${t.ability}`
        : 'Enemy fleet';
  const tac = TACTICS.find((x) => x.id === f.tactic);
  const tactic = f.owner === PLAYER ? (tac ? `Tactic: ${tac.icon} ${tac.name}` : 'Tactic: none (pick one in orders)') : 'Tactic: unknown until battle';
  return `<b style="color:${OWNER_CSS[f.owner]}">${FACTION_NAMES[f.owner]}</b><br>${units}<br>${tactic}<br><i>${hint}</i>`;
}

// ---------- after the turn animation ----------

let knownThreats = new Set<string>();
let lastTaunt = '';

/** A new map scene starts: threats already on the board are not news. */
export function resetAftermath() {
  knownThreats = new Set(threats(store.game).map((t) => t.fleetId));
}

/** Game over screen, or chapter card -> Titan cards -> dilemma, plus toasts for news. */
export function afterTurn(report: TurnReport) {
  const { game } = store;
  if (game.winner) {
    const won = game.winner === PLAYER;
    (won ? sfx.capture : sfx.lost)();
    const name = hero().name;
    // A rank to beat next time: fast and with few worlds lost.
    const rank = game.turn <= 20 && game.worldsLost <= 3 ? 'Legend of the Jihad' : game.turn <= 28 && game.worldsLost <= 8 ? 'Hero of the League' : 'Veteran of the Jihad';
    const { earned, unlocked } = awardLegacy(game);
    const stats =
      `<br><br><small>${game.turn} turns · ${game.worldsLost} worlds lost${won ? ` · <b>${rank}</b>` : ''}</small>` +
      `<br><b class="legacy">+${earned} ✦ Legacy</b>${unlocked ? `<br><b>🔓 ${unlocked} difficulty unlocked</b>` : ''}`;
    showOverlay(
      won ? 'Victory' : 'Defeat',
      (won
        ? `Corrin burns. The Evermind is broken, and ${name} will be remembered for ten thousand years.`
        : `Salusa Secundus has fallen. ${name}'s Jihad ends in fire, and Omnius rules the known universe.`) + stats,
      won,
      () => newCampaign(false),
    );
    return;
  }
  // Chapter card first (if any), then new Titans, then the turn's dilemma (if any).
  const spawned = report.titans?.spawned ?? [];
  const thenTitans = () => (spawned.length ? showTitans(spawned, () => showDecision()) : showDecision());
  if (report.chapterComplete != null) {
    sfx.capture();
    showChapter(game.chapter, report.chapterComplete, thenTitans);
  } else thenTitans();
  for (const t of report.titans?.slain ?? []) {
    sfx.capture();
    toast(`☠ <b>Titan ${UNITS[t].name} has fallen!</b> +${TITAN_REWARD.production} ◆ · +${TITAN_REWARD.zeal} Zeal · +${TITAN_REWARD.legacy} ✦ Legacy at the end of the war`, 'good', 7000);
  }
  sfx.turn();
  for (const t of threats(game).filter((x) => x.important)) {
    if (knownThreats.has(t.fleetId)) continue;
    knownThreats.add(t.fleetId);
    toast(`⚠ <b>${t.size}</b> machines → <b>${game.systems.find((s) => s.id === t.target)?.name}</b> · ${t.turns}⌛`, 'bad', 5000);
  }
  if (Math.random() < 0.15) {
    lastTaunt = pick(OMNIUS_TAUNTS.filter((t) => t !== lastTaunt));
    toast(`<b>OMNIUS:</b> ${lastTaunt}`, 'omnius', 5000);
  }
}

/** Capture toast (the animation itself is renderer-specific). */
export function captureNews(systemId: string) {
  const sys = store.game.systems.find((s) => s.id === systemId)!;
  if (sys.owner === PLAYER) {
    sfx.capture();
    const h = hero();
    toast(`<b>${sys.name} captured!</b> ${h.name.split(' ')[0]}: "${pick([...h.quotes, ...LEAGUE_CHEERS])}"`, 'good');
  } else {
    sfx.lost();
    toast(`<b>${sys.name}</b> has fallen to the ${FACTION_NAMES[sys.owner]}.`, 'bad');
  }
}
