// All setting-specific names live here, so a rename to an original setting is a data change only.

export type FactionId = 'league' | 'machines' | 'unallied';
export type UnitId = 'frigate' | 'ballista' | 'robotShip' | 'warship' | 'garrison';

export const FACTION_NAMES: Record<FactionId, string> = {
  league: 'League of Nobles',
  machines: 'Synchronized Worlds',
  unallied: 'Unallied Planets',
};

export interface UnitDef {
  name: string;
  faction: FactionId | null; // null = not buildable (garrison)
  attack: number;
  hull: number;
  cost: number;
  tags: readonly string[];
}

export const UNITS: Record<UnitId, UnitDef> = {
  frigate: { name: 'Javelin Frigate', faction: 'league', attack: 2, hull: 4, cost: 4, tags: ['shielded'] },
  ballista: { name: 'Ballista Battleship', faction: 'league', attack: 6, hull: 14, cost: 12, tags: ['shielded'] },
  robotShip: { name: 'Robot Interceptor', faction: 'machines', attack: 3, hull: 3, cost: 3, tags: ['robotic'] },
  warship: { name: 'Machine Warship', faction: 'machines', attack: 7, hull: 10, cost: 10, tags: ['robotic'] },
  garrison: { name: 'Garrison', faction: null, attack: 1, hull: 5, cost: 0, tags: [] },
};

export interface NamedWorld {
  id: string;
  name: string;
  x: number; // 0..1, league in the west, machines in the east
  y: number;
  owner: FactionId;
  capital?: boolean;
  shipyard?: boolean;
}

export const NAMED_WORLDS: NamedWorld[] = [
  { id: 'salusa', name: 'Salusa Secundus', x: 0.07, y: 0.5, owner: 'league', capital: true, shipyard: true },
  { id: 'poritrin', name: 'Poritrin', x: 0.18, y: 0.28, owner: 'league', shipyard: true },
  { id: 'rossak', name: 'Rossak', x: 0.2, y: 0.74, owner: 'league' },
  { id: 'ginaz', name: 'Ginaz', x: 0.28, y: 0.52, owner: 'league' },
  { id: 'harmonthep', name: 'Harmonthep', x: 0.42, y: 0.44, owner: 'unallied' },
  { id: 'anbus', name: 'IV Anbus', x: 0.5, y: 0.18, owner: 'unallied' },
  { id: 'tlulax', name: 'Tlulax', x: 0.58, y: 0.62, owner: 'unallied' },
  { id: 'arrakis', name: 'Arrakis', x: 0.45, y: 0.86, owner: 'unallied' },
  { id: 'richese', name: 'Richese', x: 0.71, y: 0.47, owner: 'machines' },
  { id: 'bela', name: 'Bela Tegeuse', x: 0.82, y: 0.26, owner: 'machines', shipyard: true },
  { id: 'giedi', name: 'Giedi Prime', x: 0.8, y: 0.75, owner: 'machines' },
  { id: 'corrin', name: 'Corrin', x: 0.93, y: 0.5, owner: 'machines', capital: true, shipyard: true },
];

export const FILLER_NAMES = [
  'Hagal', 'Ecaz', 'Chusuk', 'Lampadas', 'Gamont', 'Balut', 'Sikun', 'Hessra', 'Komos', 'Yardin',
  'Pincknon', 'Zanovar', 'Peridot', 'Vertree', 'Relicon', 'Ularda', 'Caladan', 'Kolhar', 'Lankiveil',
  'Ishia', 'Seneca', 'Thalim', 'Nivy', 'Rhisso',
];

export const MAP_SIZE = 30;

export const STARTING_FLEETS: { owner: FactionId; systemId: string; units: Partial<Record<UnitId, number>> }[] = [
  { owner: 'league', systemId: 'salusa', units: { frigate: 6, ballista: 2 } },
  { owner: 'league', systemId: 'poritrin', units: { frigate: 4 } },
  { owner: 'machines', systemId: 'corrin', units: { robotShip: 8, warship: 3 } },
  { owner: 'machines', systemId: 'bela', units: { robotShip: 6 } },
];

export const STARTING_PRODUCTION = 10;

export const UNIT_BLURBS: Record<UnitId, string> = {
  frigate: 'Fast shielded escort. Cheap, brave, expendable.',
  ballista: 'Heavy League battleship. Holtzman shields shrug off machine fire.',
  robotShip: 'Swarming drone. Weak alone, deadly in numbers.',
  warship: 'Omnius line ship. Cold, precise, relentless.',
  garrison: 'Planetary defense.',
};

export const OMNIUS_TAUNTS = [
  'Your resistance has been calculated. It is insufficient.',
  'Biological error detected. Correction in progress.',
  'Every world you hold is a world I have not yet optimized.',
  'Erasmus finds your fear most instructive.',
  'Your holy war is a statistical anomaly.',
  'I have already simulated your defeat 4,096 times.',
  'Hrethgir. You breed slowly. I build quickly.',
];

// ---- Story ----

export const PROLOGUE: { title: string; text: string }[] = [
  {
    title: 'The Age of Machines',
    text: 'For a thousand years the thinking machines have ruled. Omnius, the Evermind, spreads its copies from world to world. On the Synchronized Worlds, humans live as slaves, specimens and spare parts.',
  },
  {
    title: 'A Spark on Earth',
    text: 'On Earth, the robot Erasmus killed a child out of cold curiosity. The child was the son of Serena Butler, daughter of the League\'s Viceroy. Her grief became a fire, and the fire spread across every free world.',
  },
  {
    title: 'The Jihad Begins',
    text: 'Earth is ash now, burned by human atomics to break Omnius\'s grip. The League of Nobles has sworn a holy war: no thinking machine shall survive. From Salusa Secundus the fleets gather. Someone must lead them to Corrin.',
  },
];

export type HeroId = 'serena' | 'xavier' | 'vorian' | 'norma';

export interface HeroEffects {
  production?: number; // extra starting production
  homeDefense?: number;
  homeShipyard?: boolean;
  units?: Partial<Record<UnitId, number>>; // extra fleet at home world
  leagueIndustry?: number; // added to every starting League world
  attack?: number; // League damage multiplier bonus, e.g. 0.15 = +15%
}

export interface Hero {
  id: HeroId;
  name: string;
  title: string;
  home: string; // system id
  color: string;
  sigil: string;
  story: string;
  bonus: string;
  effects: HeroEffects;
  quotes: string[];
}

// Homeworld choices for Xavier and Vorian are game liberties, not canon.
export const HEROES: Hero[] = [
  {
    id: 'serena',
    name: 'Serena Butler',
    title: 'Priestess of the Jihad',
    home: 'salusa',
    color: '#e0bb5c',
    sigil: 'S',
    story: 'She lost her son to Erasmus and turned her grief into a crusade. Millions march at her word. Salusa Secundus, the League capital, will never fall while she stands on its walls.',
    bonus: '+15 starting production. Salusa Secundus gets +4 defense.',
    effects: { production: 15, homeDefense: 4 },
    quotes: ['For Manion! For every child the machines have taken!', 'The Jihad is not vengeance. It is survival.', 'Another world breathes free. Onward.'],
  },
  {
    id: 'xavier',
    name: 'Xavier Harkonnen',
    title: 'Primero of the Armada',
    home: 'ginaz',
    color: '#7fb0ff',
    sigil: 'X',
    story: 'A soldier of duty and honor who has faced the machines in a hundred battles. From the fleet yards of Ginaz he forges the Armada\'s heavy battle groups.',
    bonus: 'Ginaz becomes a shipyard. Start with 3 extra Ballista Battleships there.',
    effects: { homeShipyard: true, units: { ballista: 3 } },
    quotes: ['Hold the line. Then break theirs.', 'The Armada does not retreat.', 'Secure the system. Prepare for the next jump.'],
  },
  {
    id: 'vorian',
    name: 'Vorian Atreides',
    title: 'The Defector',
    home: 'poritrin',
    color: '#9fe0c0',
    sigil: 'V',
    story: 'Raised by the machines as a trusted servant, Vorian learned how Omnius thinks before he turned against it. From Poritrin he hunts the machines with what he knows of their weaknesses.',
    bonus: 'League ships deal +15% damage. Start with 4 extra Javelin Frigates at Poritrin.',
    effects: { attack: 0.15, units: { frigate: 4 } },
    quotes: ['I know their patterns. Strike where they are blind.', 'Omnius taught me well. Its mistake.', 'Machines never improvise. We do.'],
  },
  {
    id: 'norma',
    name: 'Norma Cenva',
    title: 'Genius of Rossak',
    home: 'rossak',
    color: '#d59bff',
    sigil: 'N',
    story: 'Small of body and vast of mind, Norma sees equations where others see stars. On Rossak her work on Holtzman fields may one day fold space itself. For now, it builds a stronger industry.',
    bonus: 'Rossak becomes a shipyard. Every League world starts with +1 industry.',
    effects: { homeShipyard: true, leagueIndustry: 1 },
    quotes: ['The mathematics favor us now.', 'Efficiency is not only a machine virtue.', 'One more world. One more variable solved.'],
  },
];

// ---- Campaign ----

export type AiMode = 'passive' | 'defend' | 'raid' | 'assault';

export type Objective =
  | { kind: 'capture'; system: string }
  | { kind: 'hold'; systems: string[]; turns: number } // own all of them for N turns in a row
  | { kind: 'build'; count: number }; // ships built during this chapter

export interface Chapter {
  title: string;
  story: string;
  objectives: Objective[];
  ai: AiMode; // how aggressive Omnius is during this chapter
  machineIncome: number; // multiplier on machine production
  reward: { production?: number; units?: Partial<Record<UnitId, number>> };
  rewardText: string;
}

export const CHAPTERS: Chapter[] = [
  {
    title: 'The First Blow',
    story: 'Harmonthep, an Unallied world, watches the war in fear. If the League can protect it, others will follow. Omnius has not noticed us yet. Strike now.',
    objectives: [{ kind: 'capture', system: 'harmonthep' }],
    ai: 'passive',
    machineIncome: 0.25,
    reward: { production: 15 },
    rewardText: '+15 production',
  },
  {
    title: 'Forge the Armada',
    story: 'One world is not a war. We need more ships, and we need the spice of Arrakis to fuel them. The machines are fortifying their worlds, but they will not leave them yet.',
    objectives: [{ kind: 'build', count: 3 }, { kind: 'capture', system: 'arrakis' }],
    ai: 'defend',
    machineIncome: 0.5,
    reward: { production: 15, units: { frigate: 3 } },
    rewardText: '+15 production and 3 Javelin Frigates',
  },
  {
    title: 'The Machines Awaken',
    story: 'Omnius has noticed us. Its raiders probe our frontier. Watch for the red routes on the map: they show where the machines will strike. Hold the line.',
    objectives: [{ kind: 'hold', systems: ['ginaz', 'harmonthep'], turns: 3 }],
    ai: 'raid',
    machineIncome: 0.7,
    reward: { units: { ballista: 2 } },
    rewardText: '2 Ballista Battleships',
  },
  {
    title: 'Break the Line',
    story: 'Richese is the gate to the Synchronized Worlds. Take it, and the road to the machine heartland opens.',
    objectives: [{ kind: 'capture', system: 'richese' }],
    ai: 'raid',
    machineIncome: 0.8,
    reward: { production: 25 },
    rewardText: '+25 production',
  },
  {
    title: 'The Shipyards of Bela Tegeuse',
    story: 'Bela Tegeuse builds the machine fleets. Every turn it stands, more warships come for us. Silence it.',
    objectives: [{ kind: 'capture', system: 'bela' }],
    ai: 'assault',
    machineIncome: 1,
    reward: { units: { ballista: 3 } },
    rewardText: '3 Ballista Battleships',
  },
  {
    title: 'Corrin',
    story: 'The Evermind waits on Corrin, behind its last and strongest fleet. Gather everything. This is the final battle of the Jihad.',
    objectives: [{ kind: 'capture', system: 'corrin' }],
    ai: 'assault',
    machineIncome: 1,
    reward: {},
    rewardText: 'Victory',
  },
];

export const LEAGUE_CHEERS = [
  'Thou shalt not make a machine in the likeness of a human mind!',
  'For Manion! For Serena! For humanity!',
  'The Jihad advances. The thinking machines will burn.',
  'Another world freed from Omnius.',
];
