import { EVENTS, HEROES, type Effects } from '@jihad/content';
import { entries } from './combat';
import { getSystem } from './graph';
import { nextRandom } from './rng';
import type { GameState } from './types';

const EVENT_EVERY = 3; // a dilemma at the start of every 3rd turn

export const clampZeal = (z: number) => Math.max(0, Math.min(100, Math.round(z)));

/** Applies a dilemma choice. Mutates state; uses the game RNG so replays stay deterministic. */
export function applyEffects(s: GameState, e: Effects): void {
  s.production.league = Math.max(0, s.production.league + (e.production ?? 0));
  s.production.machines = Math.max(0, s.production.machines + (e.machineProduction ?? 0));
  s.zeal = clampZeal(s.zeal + (e.zeal ?? 0));
  s.attackBonus.league += e.attack ?? 0;
  if (e.capitalIndustry) getSystem(s, s.capitals.league).industry += e.capitalIndustry;
  if (e.randomIndustry) {
    const worlds = s.systems.filter((x) => x.owner === 'league' && x.industry + e.randomIndustry! >= 1);
    if (worlds.length) worlds[Math.floor(nextRandom(s) * worlds.length)].industry += e.randomIndustry;
  }
  if (e.units) {
    const home = HEROES.find((h) => h.id === s.hero)?.home ?? s.capitals.league;
    const at = getSystem(s, home).owner === 'league' ? home : s.capitals.league;
    let fleet = s.fleets.find((f) => f.owner === 'league' && f.systemId === at && !f.path.length);
    if (!fleet) {
      fleet = { id: `f${s.nextId++}`, owner: 'league', systemId: at, units: {}, path: [] };
      s.fleets.push(fleet);
    }
    for (const [id, n] of entries(e.units)) fleet.units[id] = (fleet.units[id] ?? 0) + n;
  }
}

/** Called at the end of a turn: maybe queue a dilemma for the coming turn. */
export function maybeQueueEvent(s: GameState): void {
  if (s.pendingEvent || s.winner || (s.turn + 1) % EVENT_EVERY !== 0) return;
  pickEvent(s);
}

/** Replaces the pending decision with an unused one. If none is left, the counsel is refunded. */
export function rerollEvent(s: GameState): void {
  if (!pickEvent(s)) s.rerolls++;
}

function pickEvent(s: GameState): boolean {
  const pool = EVENTS.filter((e) => !s.usedEvents.includes(e.id) && (e.minChapter ?? 0) <= s.chapter);
  if (!pool.length) return false;
  const ev = pool[Math.floor(nextRandom(s) * pool.length)];
  s.pendingEvent = ev.id;
  s.usedEvents.push(ev.id);
  return true;
}
