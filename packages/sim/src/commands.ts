import { UNITS, type FactionId } from '@jihad/content';
import { findPath } from './graph';
import type { Command, GameState } from './types';

/** Returns an error message, or null if the command is legal for this faction. */
export function validate(s: GameState, faction: FactionId, cmd: Command): string | null {
  if (s.winner) return 'The war is over.';
  switch (cmd.type) {
    case 'move': {
      const f = s.fleets.find((x) => x.id === cmd.fleetId);
      if (!f || f.owner !== faction) return 'Not your fleet.';
      if (!s.systems.some((x) => x.id === cmd.to)) return 'Unknown system.';
      return findPath(s, f.systemId, cmd.to) ? null : 'No route.';
    }
    case 'build': {
      const sys = s.systems.find((x) => x.id === cmd.systemId);
      const def = UNITS[cmd.unit];
      if (!sys || sys.owner !== faction || !sys.shipyard) return 'Needs one of your shipyards.';
      if (!def || def.faction !== faction) return 'Unknown unit.';
      return s.production[faction] >= def.cost ? null : 'Not enough production.';
    }
    default:
      return 'Unknown command.';
  }
}

export function applyCommand(prev: GameState, faction: FactionId, cmd: Command): GameState {
  const err = validate(prev, faction, cmd);
  if (err) throw new Error(err);
  const s = structuredClone(prev);
  if (cmd.type === 'move') {
    const f = s.fleets.find((x) => x.id === cmd.fleetId)!;
    f.path = findPath(s, f.systemId, cmd.to)!;
  } else {
    s.production[faction] -= UNITS[cmd.unit].cost;
    s.queue.push({ faction, systemId: cmd.systemId, unit: cmd.unit });
  }
  return s;
}
