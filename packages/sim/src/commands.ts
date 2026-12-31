import { ASSEMBLY_DISCOUNT, EVENTS, TECH_COST_GROWTH, TECHS, UNITS, UPGRADES, type FactionId, type TechId, type UnitId, type UpgradeId, TACTICS, tacticAllowed } from '@jihad/content';
import { applyEffects, rerollEvent } from './events';
import { findPath } from './graph';
import type { Command, GameState, StarSystem } from './types';

/** Current level of an upgrade on a world (shipyard is 0 or 1). */
export const upgradeLevel = (sys: StarSystem, u: UpgradeId) => (u === 'shipyard' ? Number(sys.shipyard) : sys.upgrades[u]);

/** Price of the next level, or null if maxed. */
export function upgradeCost(sys: StarSystem, u: UpgradeId): number | null {
  return UPGRADES[u]?.costs[upgradeLevel(sys, u)] ?? null;
}

export const hasTech = (s: GameState, t: TechId) => s.techs.includes(t);

/** Production price of a unit for this faction, after research discounts. */
export const unitCost = (s: GameState, faction: FactionId, u: UnitId) =>
  faction === 'league' && hasTech(s, 'assembly') ? Math.floor(UNITS[u].cost * ASSEMBLY_DISCOUNT) : UNITS[u].cost;

/** Research price: grows with every tech already owned, so the tree lasts the whole war. */
export const techCost = (s: GameState, t: TechId) =>
  Math.round(TECHS.find((x) => x.id === t)!.cost * (1 + TECH_COST_GROWTH * s.techs.length));

/** Why this tech cannot be researched now, or null if it can. */
export function techBlocked(s: GameState, t: TechId): string | null {
  const def = TECHS.find((x) => x.id === t);
  if (!def) return 'Unknown research.';
  if (hasTech(s, t)) return 'Already researched.';
  if (s.research) return 'Already researching this turn.';
  const prev = TECHS.find((x) => x.branch === def.branch && x.tier === def.tier - 1);
  if (prev && !hasTech(s, prev.id)) return `Needs ${prev.name} first.`;
  return s.production.league >= techCost(s, t) ? null : 'Not enough production.';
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
      if (def.tech && !hasTech(s, def.tech)) return 'Needs research first.';
      return s.production[faction] >= unitCost(s, faction, cmd.unit) ? null : 'Not enough production.';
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
    case 'research':
      return faction === 'league' ? techBlocked(s, cmd.tech) : 'Only the League researches.';
    case 'reroll':
      return faction === 'league' && s.pendingEvent && s.rerolls > 0 ? null : 'No counsel left.';
    case 'tactic': {
      const f = s.fleets.find((x) => x.id === cmd.fleetId);
      if (!f || f.owner !== faction) return 'Not your fleet.';
      if (cmd.tactic === null) return null;
      const t = TACTICS.find((x) => x.id === cmd.tactic);
      return t && tacticAllowed(t, faction) ? null : 'Unknown tactic.';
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
    s.production[faction] -= unitCost(s, faction, cmd.unit);
    s.queue.push({ faction, systemId: cmd.systemId, unit: cmd.unit });
  } else if (cmd.type === 'upgrade') {
    s.production[faction] -= upgradeCost(s.systems.find((x) => x.id === cmd.systemId)!, cmd.upgrade)!;
    s.projects.push({ faction, systemId: cmd.systemId, upgrade: cmd.upgrade });
  } else if (cmd.type === 'research') {
    s.production.league -= techCost(s, cmd.tech);
    s.research = cmd.tech;
  } else if (cmd.type === 'tactic') {
    const f = s.fleets.find((x) => x.id === cmd.fleetId)!;
    if (cmd.tactic) f.tactic = cmd.tactic;
    else delete f.tactic;
  } else if (cmd.type === 'reroll') {
    s.rerolls--;
    rerollEvent(s);
  } else {
    applyEffects(s, EVENTS.find((e) => e.id === cmd.eventId)!.options[cmd.option].effects);
    s.choices[cmd.eventId] = cmd.option;
    s.pendingEvent = null;
  }
  return s;
}
