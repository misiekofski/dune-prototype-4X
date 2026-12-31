import type { FactionId, HeroId, TacticId, TechId, TitanId, UnitId, UpgradeId } from '@jihad/content';

export type Units = Partial<Record<UnitId, number>>;

export interface StarSystem {
  id: string;
  name: string;
  x: number;
  y: number;
  owner: FactionId;
  industry: number;
  defense: number; // garrison strength; 0 = can be captured by any fleet
  maxDefense: number; // garrison regrows +1/turn up to this
  upgrades: { factory: number; fortress: number }; // building levels, kept on capture
  shipyard: boolean;
  capital: boolean;
}

export interface Fleet {
  id: string;
  owner: FactionId;
  systemId: string;
  units: Units;
  path: string[]; // remaining hops, one per turn
  tactic?: TacticId; // battle tactic; none = plain line of battle
}

export interface BuildOrder {
  faction: FactionId;
  systemId: string;
  unit: UnitId;
}

export interface GameState {
  version: 10;
  tacticUse: Partial<Record<TacticId, number>>; // League battles fought per tactic: Omnius learns from it
  titansSlain: TitanId[]; // destroyed this campaign
  intel: Record<string, { owner: FactionId; turn: number }>; // last seen owner of each explored world (fog of war)
  difficulty: number; // index into DIFFICULTIES
  techs: TechId[]; // researched by the League
  research: TechId | null; // finishes at the end of this turn
  rerolls: number; // decision swaps left (Second Counsel perk)
  choices: Record<string, number>; // dilemma id -> option picked (for achievements)
  worldsLost: number;
  zeal: number; // 0..100, see ZEAL_BANDS
  pendingEvent: string | null; // story dilemma the player must answer before ending the turn
  usedEvents: string[];
  hero: HeroId;
  chapter: number; // index into CHAPTERS; past the end = campaign finished
  progress: { built: number; held: number }; // per-chapter objective counters
  attackBonus: Record<FactionId, number>; // damage multiplier per faction
  seed: number;
  rng: number;
  turn: number;
  nextId: number;
  systems: StarSystem[];
  lanes: [string, string][];
  fleets: Fleet[];
  production: Record<FactionId, number>;
  queue: BuildOrder[];
  projects: { faction: FactionId; systemId: string; upgrade: UpgradeId }[]; // planet upgrades finishing next turn
  capitals: { league: string; machines: string };
  winner: FactionId | null;
}

export type Command =
  | { type: 'move'; fleetId: string; to: string } // to = current system means stop
  | { type: 'build'; systemId: string; unit: UnitId }
  | { type: 'upgrade'; systemId: string; upgrade: UpgradeId }
  | { type: 'choose'; eventId: string; option: number }
  | { type: 'research'; tech: TechId }
  | { type: 'reroll' } // swap the pending decision for another
  | { type: 'tactic'; fleetId: string; tactic: TacticId | null };

/** One battle, round by round, for the client's battle playback. */
export interface BattleLog {
  at: string | [string, string]; // system id, or the two ends of a lane
  sides: { faction: FactionId; start: Units }[]; // a defending garrison shows as the 'garrison' unit
  rounds: Partial<Record<FactionId, Units>>[]; // losses per side in each round
  tactics: Partial<Record<FactionId, TacticId>>;
  countered: FactionId[]; // sides whose tactic was cancelled by a counter
}

export interface TurnReport {
  turn: number;
  events: string[];
  // Structured data for client animations.
  moves: { fleetId: string; from: string; to: string }[];
  battles: string[]; // system ids
  laneBattles: [string, string][]; // fleets met head-on between these two systems
  captures: string[]; // system ids
  battleLogs: BattleLog[];
  titans: { spawned: TitanId[]; slain: TitanId[] };
  merged: { from: string; into: string }[]; // idle fleets joined in the same system
  chapterComplete: number | null; // index of the chapter finished this turn
}
