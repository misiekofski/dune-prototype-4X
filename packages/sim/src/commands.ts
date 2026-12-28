import { EVENTS, UNITS, UPGRADES, type FactionId, type UpgradeId } from '@jihad/content';
import { applyEffects } from './events';
import { findPath } from './graph';
import type { Command, GameState, StarSystem } from './types';

/** Current level of an upgrade on a world (shipyard is 0 or 1). */
export const upgradeLevel = (sys: StarSystem, u: UpgradeId) => (u === 'shipyard' ? Number(sys.shipyard) : sys.upgrades[u]);

/** Price of the next level, or null if maxed. */
export function upgradeCost(sys: StarSystem, u: UpgradeId): number | null {
  return UPGRADES[u]?.costs[upgradeLevel(sys, u)] ?? null;
}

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
    case 'upgrade': {
      const sys = s.systems.find((x) => x.id === cmd.systemId);
      if (!sys || sys.owner !== faction) return 'Not your world.';
      if (!UPGRADES[cmd.upgrade]) return 'Unknown upgrade.';
      if (s.projects.some((p) => p.systemId === sys.id)) return 'This world is already developing something this turn.';
      const cost = upgradeCost(sys, cmd.upgrade);
      if (cost === null) return 'Already at maximum level.';
      return s.production[faction] >= cost ? null : 'Not enough production.';
    }
    case 'choose': {
      if (faction !== 'league' || s.pendingEvent !== cmd.eventId) return 'No such decision is waiting.';
      const ev = EVENTS.find((e) => e.id === cmd.eventId);
      return ev && Number.isInteger(cmd.option) && ev.options[cmd.option] ? null : 'Unknown choice.';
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
  } else if (cmd.type === 'build') {
    s.production[faction] -= UNITS[cmd.unit].cost;
    s.queue.push({ faction, systemId: cmd.systemId, unit: cmd.unit });
  } else if (cmd.type === 'upgrade') {
    s.production[faction] -= upgradeCost(s.systems.find((x) => x.id === cmd.systemId)!, cmd.upgrade)!;
    s.projects.push({ faction, systemId: cmd.systemId, upgrade: cmd.upgrade });
  } else {
    applyEffects(s, EVENTS.find((e) => e.id === cmd.eventId)!.options[cmd.option].effects);
    s.choices[cmd.eventId] = cmd.option;
    s.pendingEvent = null;
  }
  return s;
}
