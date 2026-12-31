// Fog of war for the League. Omnius is not fogged: its watcheyes see every world.
import { CHAPTERS, FOG_SIGHT, SCOUT_SIGHT, type FactionId } from '@jihad/content';
import { entries, unitCount } from './combat';
import { neighbors } from './graph';
import type { Fleet, GameState } from './types';

/** A fleet of only scouts: it never merges with warships and cannot capture worlds. */
export const isScoutFleet = (f: Pick<Fleet, 'units'>) => unitCount(f.units) > 0 && entries(f.units).every(([id, n]) => n === 0 || id === 'scout');

/**
 * Worlds the League can see right now: its own worlds, worlds with its fleets,
 * everything within FOG_SIGHT lanes of those (SCOUT_SIGHT for fleets carrying scouts),
 * and the current chapter's objectives (the Landsraad's spies keep watch on them).
 */
export function visibleSystems(s: GameState): Set<string> {
  const seen = new Set<string>();
  const reveal = (from: string, range: number) => {
    let frontier = [from];
    seen.add(from);
    for (let i = 0; i < range; i++) {
      frontier = frontier.flatMap((id) => neighbors(s, id)).filter((id) => !seen.has(id) && seen.add(id));
    }
  };
  for (const sys of s.systems) if (sys.owner === 'league') reveal(sys.id, FOG_SIGHT);
  for (const f of s.fleets) if (f.owner === 'league') reveal(f.systemId, (f.units.scout ?? 0) > 0 ? SCOUT_SIGHT : FOG_SIGHT);
  for (const o of CHAPTERS[s.chapter]?.objectives ?? []) {
    if (o.kind === 'capture') seen.add(o.system);
    if (o.kind === 'hold') o.systems.forEach((id) => seen.add(id));
  }
  return seen;
}

/** Records what the League sees now, so fogged worlds show their last known owner. Mutates state. */
export function updateIntel(s: GameState, visible = visibleSystems(s)): void {
  for (const sys of s.systems) if (visible.has(sys.id)) s.intel[sys.id] = { owner: sys.owner, turn: s.turn };
}

/** Owner as the League knows it: true owner if visible, last seen owner if explored, null if never seen. */
export function knownOwner(s: GameState, id: string, visible: Set<string>): FactionId | null {
  if (visible.has(id)) return s.systems.find((x) => x.id === id)?.owner ?? null;
  return s.intel[id]?.owner ?? null;
}
