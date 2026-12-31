// All setting-specific names live here, so a rename to an original setting is a data change only.

export type FactionId = 'league' | 'machines' | 'unallied';
export type TitanId = 'barbarossa' | 'juno' | 'agamemnon';
export type UnitId = TitanId | 'scout' | 'frigate' | 'ballista' | 'monitor' | 'ram' | 'robotShip' | 'warship' | 'garrison';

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
  tech?: TechId; // must be researched before it can be built
  siege?: number; // garrison points knocked down per turn at a hostile world, before combat
}

export const UNITS: Record<UnitId, UnitDef> = {
  scout: { name: 'Pathfinder Skiff', faction: 'league', attack: 0, hull: 1, cost: 3, tags: [] },
  frigate: { name: 'Javelin Frigate', faction: 'league', attack: 2, hull: 4, cost: 4, tags: ['shielded'] },
  ballista: { name: 'Ballista Battleship', faction: 'league', attack: 6, hull: 14, cost: 12, tags: ['shielded'] },
  monitor: { name: 'Siege Monitor', faction: 'league', attack: 1, hull: 8, cost: 7, tags: ['shielded'], tech: 'siege', siege: 2 },
  ram: { name: 'Zealot Ram', faction: 'league', attack: 5, hull: 3, cost: 5, tags: [], tech: 'zealots' },
  robotShip: { name: 'Robot Interceptor', faction: 'machines', attack: 3, hull: 3, cost: 3, tags: ['robotic'] },
  warship: { name: 'Machine Warship', faction: 'machines', attack: 7, hull: 10, cost: 10, tags: ['robotic'] },
  garrison: { name: 'Garrison', faction: null, attack: 1, hull: 5, cost: 0, tags: [] },
  // Titans: unique cymek bosses, never built. See TITANS.
  barbarossa: { name: 'Barbarossa', faction: null, attack: 8, hull: 36, cost: 30, tags: ['robotic', 'titan'], siege: 3 },
  juno: { name: 'Juno', faction: null, attack: 7, hull: 30, cost: 30, tags: ['robotic', 'titan'] },
  agamemnon: { name: 'Agamemnon', faction: null, attack: 12, hull: 44, cost: 30, tags: ['robotic', 'titan'] },
};

export interface TitanDef {
  id: TitanId;
  title: string;
  ability: string; // one line, shown on the card and in tooltips
  story: string;
  chapter: number; // enters the war when this chapter begins
  escort: Partial<Record<UnitId, number>>;
}

// Written for this game; inspired by the Legends of Dune setting, not quoted from it.
export const TITANS: TitanDef[] = [
  {
    id: 'barbarossa',
    title: 'the Hammer of Omnius',
    ability: 'Bombards worlds: −3 defense each turn before battle.',
    story: 'A human mind in a walking fortress. Barbarossa does not besiege worlds, he breaks them, and he enjoys the sound.',
    chapter: 2,
    escort: { robotShip: 4 },
  },
  {
    id: 'juno',
    title: 'the Strategist',
    ability: 'Swift: her fleet moves 2 lanes a turn.',
    story: 'Juno plans wars the way others play games, many moves ahead. Where you expect her, she has already been.',
    chapter: 3,
    escort: { robotShip: 5 },
  },
  {
    id: 'agamemnon',
    title: 'General of the Titans',
    ability: 'Commander: every machine ship in his battles deals +25% damage.',
    story: 'The first of the Titans, who handed humanity to the machines and now serves them. Agamemnon has never lost a war. He means to keep it that way.',
    chapter: 4,
    escort: { warship: 2, robotShip: 4 },
  },
];
// ---- Battle tactics ----
// Each fleet carries one. Barrage beats Boarding, Boarding beats the Wall, the Wall beats Barrage.
// A countered tactic gives no bonus, and the side that countered it hits harder.
export type TacticId = 'barrage' | 'wall' | 'boarding' | 'sacrifice' | 'overclock';
export interface TacticDef {
  id: TacticId;
  name: string;
  icon: string;
  desc: string;
  faction: FactionId; // who may use it
  counters?: TacticId;
  dealt: [number, number, number]; // damage multiplier per round
  taken: [number, number, number]; // damage received multiplier per round
  zealCost?: number; // per battle fought
}
export const TACTICS: TacticDef[] = [
  { id: 'barrage', name: 'Barrage', icon: '➶', faction: 'league', counters: 'boarding', dealt: [1.3, 1, 1], taken: [1, 1, 1], desc: 'Open with every gun: +30% damage in round 1.' },
  { id: 'wall', name: 'Holtzman Wall', icon: '⛨', faction: 'league', counters: 'barrage', dealt: [0.8, 0.8, 0.8], taken: [0.6, 0.6, 1], desc: 'Shields up: −40% damage taken in rounds 1–2, −20% damage dealt.' },
  { id: 'boarding', name: 'Boarding', icon: '⚔', faction: 'league', counters: 'wall', dealt: [1, 1, 1.5], taken: [1, 1, 1], desc: 'Close in and board: +50% damage in round 3.' },
  { id: 'sacrifice', name: 'Zealot Sacrifice', icon: '✠', faction: 'league', dealt: [1.25, 1.25, 1.25], taken: [1, 1, 1], zealCost: 4, desc: 'Martyrs ram the enemy: +25% damage, costs 4 Zeal per battle. Never countered.' },
  { id: 'overclock', name: 'Overclock', icon: '⚡', faction: 'machines', dealt: [1.3, 1.3, 1.3], taken: [1.2, 1.2, 1.2], desc: 'Machines run past safe limits: +30% damage, +20% damage taken.' },
];
export const TACTIC_COUNTER_BONUS = 0.15; // extra damage for the side that counters
/** The machines use the three core tactics too, plus Overclock. */
export const tacticAllowed = (t: TacticDef, faction: FactionId) => t.faction === faction || (faction === 'machines' && t.counters !== undefined);

export const TITAN_COMMAND = 0.25; // Agamemnon's damage bonus for his side
export const TITAN_REWARD = { production: 20, zeal: 8, legacy: 3 }; // per Titan destroyed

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

export type UpgradeId = 'factory' | 'fortress' | 'shipyard';

// costs[i] = price of level i+1; buildings survive capture.
export const UPGRADES: Record<UpgradeId, { name: string; blurb: string; costs: number[] }> = {
  factory: { name: 'Industrial Complex', blurb: '+2 industry per level.', costs: [10, 20] },
  fortress: { name: 'Shield Fortress', blurb: '+3 defense per level. Garrisons regrow every turn.', costs: [8, 16] },
  shipyard: { name: 'Orbital Shipyard', blurb: 'Build ships at this world.', costs: [25] },
};
export const FACTORY_INDUSTRY = 2;
export const FORTRESS_DEFENSE = 3;

export const UNIT_BLURBS: Record<UnitId, string> = {
  scout: 'Unarmed and fast. Sees 2 lanes into the fog and moves 2 lanes a turn. Cannot take worlds.',
  frigate: 'Fast shielded escort. Cheap, brave, expendable.',
  ballista: 'Heavy League battleship. Holtzman shields shrug off machine fire.',
  monitor: 'Slow gun platform. Knocks 2 defense off an enemy world every turn.',
  ram: 'Fanatic crews, no shields. Hits hard, dies fast.',
  robotShip: 'Swarming drone. Weak alone, deadly in numbers.',
  warship: 'Omnius line ship. Cold, precise, relentless.',
  garrison: 'Planetary defense.',
  barbarossa: 'Titan. A walking fortress that pounds worlds before it attacks.',
  juno: 'Titan. Fast and cunning: her fleet moves 2 lanes a turn.',
  agamemnon: 'Titan. The general: machine ships fighting beside him hit 25% harder.',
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

export type HeroId = 'serena' | 'xavier' | 'vorian' | 'norma' | 'iblis';

export interface HeroEffects {
  production?: number; // extra starting production
  homeDefense?: number;
  homeShipyard?: boolean;
  units?: Partial<Record<UnitId, number>>; // extra fleet at home world
  leagueIndustry?: number; // added to every starting League world
  homeIndustry?: number; // added to the hero's homeworld
  attack?: number; // League damage multiplier bonus, e.g. 0.15 = +15%
  zeal?: number; // extra starting Zeal
  techs?: TechId[]; // researched from the start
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
  perk?: PerkId; // locked until this Legacy perk is bought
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
    bonus: '+15 starting production, +10 Zeal. Salusa Secundus gets +4 defense.',
    effects: { production: 15, homeDefense: 4, zeal: 10 },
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
    bonus: 'Rossak becomes a shipyard and starts with +3 industry.',
    effects: { homeShipyard: true, homeIndustry: 3 },
    quotes: ['The mathematics favor us now.', 'Efficiency is not only a machine virtue.', 'One more world. One more variable solved.'],
  },
  {
    id: 'iblis',
    name: 'Iblis Ginjo',
    title: 'Grand Patriarch',
    home: 'salusa',
    color: '#ff9a5c',
    sigil: 'I',
    story: 'A former slave overseer who now commands the crowds of the Jihad. Where Serena inspires, Iblis organizes, and the faithful march in step.',
    bonus: '+20 Zeal. Starts with Sermons and Zealot Rams researched.',
    effects: { zeal: 20, techs: ['sermons', 'zealots'] },
    quotes: ['The crowd is a weapon. I only aim it.', 'Faith wins wars that ships cannot.', 'Let the machines count. We will pray.'],
    perk: 'iblis',
  },
];

// ---- Research ----

export type TechId = 'shields2' | 'foldspace' | 'lasgun' | 'assembly' | 'siege' | 'deepmining' | 'sermons' | 'zealots' | 'crusade';
export type Branch = 'Holtzman' | 'Industry' | 'Faith';

export interface Tech {
  id: TechId;
  branch: Branch;
  tier: number; // 1..3; tier n needs tier n-1 of the same branch
  name: string;
  icon: string;
  cost: number;
  desc: string;
}

// Effects are implemented in the sim, keyed by id.
export const TECHS: Tech[] = [
  { id: 'shields2', branch: 'Holtzman', tier: 1, icon: '◎', name: 'Layered Shields', cost: 20, desc: 'Machine weapons do 50% less damage to shielded ships (was 40%).' },
  { id: 'foldspace', branch: 'Holtzman', tier: 2, icon: '⟿', name: 'Foldspace Jumps', cost: 35, desc: 'League fleets move 2 lanes per turn.' },
  { id: 'lasgun', branch: 'Holtzman', tier: 3, icon: '✷', name: 'Lasguns', cost: 55, desc: '+15% League damage.' },
  { id: 'assembly', branch: 'Industry', tier: 1, icon: '⚒', name: 'Assembly Lines', cost: 20, desc: 'Ships cost 25% less.' },
  { id: 'siege', branch: 'Industry', tier: 2, icon: '⛫', name: 'Siege Monitors', cost: 35, desc: 'Unlocks the Siege Monitor: knocks 2 defense off enemy worlds each turn.' },
  { id: 'deepmining', branch: 'Industry', tier: 3, icon: '⛏', name: 'Deep Core Mining', cost: 55, desc: '+25% production income.' },
  { id: 'sermons', branch: 'Faith', tier: 1, icon: '☩', name: 'Sermons', cost: 20, desc: '+3 Zeal for every world captured.' },
  { id: 'zealots', branch: 'Faith', tier: 2, icon: '♆', name: 'Zealot Rams', cost: 35, desc: 'Unlocks the Zealot Ram: high attack, no shields.' },
  { id: 'crusade', branch: 'Faith', tier: 3, icon: '☀', name: 'Eternal Crusade', cost: 55, desc: 'Fanatical Zeal no longer costs production.' },
];
export const FOG_SIGHT = 1; // lanes the League sees beyond its worlds and fleets
export const SCOUT_SIGHT = 2; // ... and beyond fleets carrying a Pathfinder Skiff
export const SHIELD_MOD = 0.6; // machine damage vs shielded ships
export const SHIELD_MOD_LAYERED = 0.5;
export const ASSEMBLY_DISCOUNT = 0.75;
export const DEEP_MINING_INCOME = 1.25;
export const LASGUN_ATTACK = 0.15;
export const SERMON_ZEAL = 3;
export const TECH_COST_GROWTH = 0.2; // each tech owned makes the next one 20% dearer
export const SHIP_UPKEEP = 0.05; // League pays this share of every ship's cost each turn
export const START_WORLDS = { league: 6, machines: 6 }; // generated worlds each side starts with, besides the named ones

// ---- Difficulty ladder (winning at a level unlocks the next) ----

export interface Difficulty {
  name: string;
  machineIncome: number; // multiplier on machine production
  machineAttack: number; // machine damage multiplier
  extraFleet: Partial<Record<UnitId, number>>; // added at Bela Tegeuse
  legacy: number; // Legacy multiplier
}

export const DIFFICULTIES: Difficulty[] = [
  { name: 'Recruit', machineIncome: 1.1, machineAttack: 1, extraFleet: {}, legacy: 1 },
  { name: 'Veteran', machineIncome: 1.15, machineAttack: 1, extraFleet: { robotShip: 2 }, legacy: 1.5 },
  { name: 'Commander', machineIncome: 1.4, machineAttack: 1.08, extraFleet: { robotShip: 3 }, legacy: 2 },
  { name: 'Primero', machineIncome: 1.45, machineAttack: 1.1, extraFleet: { robotShip: 4 }, legacy: 2.5 },
  { name: 'Jihad', machineIncome: 1.7, machineAttack: 1.2, extraFleet: { robotShip: 6, warship: 1 }, legacy: 3 },
];

// ---- Legacy perks (bought between campaigns, kept forever) ----

export type PerkId = 'war_chest' | 'veterans' | 'fortified' | 'archive_holtzman' | 'archive_industry' | 'archive_faith' | 'counsel' | 'iblis';

export interface Perk {
  id: PerkId;
  icon: string;
  name: string;
  cost: number;
  desc: string;
}

export const PERKS: Perk[] = [
  { id: 'war_chest', icon: '◆', name: 'War Chest', cost: 3, desc: '+10 starting production.' },
  { id: 'veterans', icon: '⚔', name: 'Veteran Crews', cost: 4, desc: '+2 Javelin Frigates at the start.' },
  { id: 'fortified', icon: '⛨', name: 'Walls of Salusa', cost: 4, desc: 'Salusa Secundus starts with a Shield Fortress.' },
  { id: 'counsel', icon: '⟲', name: 'Second Counsel', cost: 5, desc: 'Once per campaign, swap a decision for another.' },
  { id: 'archive_holtzman', icon: '◎', name: 'Holtzman Archive', cost: 6, desc: 'Start with Layered Shields.' },
  { id: 'archive_industry', icon: '⚒', name: 'Industry Archive', cost: 6, desc: 'Start with Assembly Lines.' },
  { id: 'archive_faith', icon: '☩', name: 'Faith Archive', cost: 6, desc: 'Start with Sermons.' },
  { id: 'iblis', icon: 'I', name: 'Iblis Ginjo', cost: 8, desc: 'Unlock a fifth hero.' },
];
// Legacy earned per campaign = (chapters completed + win bonus) x difficulty multiplier.
export const LEGACY_WIN_BONUS = 5;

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
  muster?: { system: string; units: Partial<Record<UnitId, number>> }; // machine fleet raised when the chapter begins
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
    objectives: [{ kind: 'hold', systems: ['ginaz', 'harmonthep'], turns: 5 }],
    ai: 'raid',
    machineIncome: 0.85,
    reward: { units: { ballista: 2 } },
    rewardText: '2 Ballista Battleships',
  },
  {
    title: 'Break the Line',
    story: 'Richese is the gate to the Synchronized Worlds. Take it, and the road to the machine heartland opens.',
    objectives: [{ kind: 'capture', system: 'richese' }],
    ai: 'raid',
    machineIncome: 1,
    reward: { production: 25 },
    rewardText: '+25 production',
  },
  {
    title: 'The Shipyards of Bela Tegeuse',
    story: 'Bela Tegeuse builds the machine fleets. Every turn it stands, more warships come for us. Silence it.',
    objectives: [{ kind: 'capture', system: 'bela' }],
    ai: 'assault',
    machineIncome: 1.2,
    muster: { system: 'bela', units: { warship: 2, robotShip: 4 } },
    reward: { units: { ballista: 3 } },
    rewardText: '3 Ballista Battleships',
  },
  {
    title: 'Corrin',
    story: 'The Evermind waits on Corrin, behind its last and strongest fleet. Gather everything. This is the final battle of the Jihad.',
    objectives: [{ kind: 'capture', system: 'corrin' }],
    ai: 'assault',
    machineIncome: 1.2,
    muster: { system: 'corrin', units: { warship: 6, robotShip: 8 } },
    reward: {},
    rewardText: 'Victory',
  },
];

// ---- Zeal ----

export const ZEAL_START = 50;
export const ZEAL_BANDS = [
  { min: 0, name: 'Wavering', income: 0.75, attack: 1, text: 'Nobles hesitate: −25% production.' },
  { min: 25, name: 'Steadfast', income: 1, attack: 1, text: 'The League holds firm. No effect.' },
  { min: 75, name: 'Fervent', income: 1, attack: 1.2, text: 'Holy fire: +20% damage.' },
  { min: 90, name: 'Fanatical', income: 0.85, attack: 1.3, text: '+30% damage, but purges cost 15% production.' },
] as const;
// Zeal can dip below 0 mid-turn (several worlds lost before the clamp), so fall back to the lowest band.
export const zealBand = (zeal: number) => [...ZEAL_BANDS].reverse().find((b) => zeal >= b.min) ?? ZEAL_BANDS[0];
export const ZEAL_ON_CAPTURE = { machines: 6, unallied: 3 }; // by previous owner
export const ZEAL_ON_LOSS = -6;

// ---- Story dilemmas ----

export interface Effects {
  production?: number;
  zeal?: number;
  units?: Partial<Record<UnitId, number>>; // arrive at the hero's homeworld
  attack?: number; // permanent League damage bonus, e.g. 0.05
  machineProduction?: number; // usually negative
  capitalIndustry?: number;
  randomIndustry?: number; // applied to a random League world
}

export interface StoryEvent {
  id: string;
  title: string;
  speaker: string;
  text: string;
  minChapter?: number;
  options: { label: string; effects: Effects; outcome: string }[];
}

export const EVENTS: StoryEvent[] = [
  {
    id: 'martyr',
    title: 'The Martyr\'s Image',
    speaker: 'Iblis Ginjo',
    text: 'Iblis wants to paint Serena\'s murdered son on every banner and wall. "Grief is a weapon," he says. "Let me forge it."',
    options: [
      { label: 'Make Manion a martyr', effects: { zeal: 15 }, outcome: 'Manion\'s face is everywhere. The crowds weep and enlist.' },
      { label: 'Grief is not a banner', effects: { zeal: -5, production: 12 }, outcome: 'The nobles respect your restraint and open their treasuries.' },
    ],
  },
  {
    id: 'tlulaxa',
    title: 'Flesh Merchants',
    speaker: 'A Tlulaxa trader',
    text: 'The Tlulaxa offer vat-grown organs for wounded soldiers. Their prices are fair. Their sources are not discussed.',
    options: [
      { label: 'Accept their organs', effects: { units: { frigate: 3 }, zeal: -8 }, outcome: 'Three crews return to duty. Rumors of the organ farms spread.' },
      { label: 'Refuse their trade', effects: { zeal: 6 }, outcome: 'The faithful praise your purity.' },
    ],
  },
  {
    id: 'cogitor',
    title: 'The Cogitor\'s Counsel',
    speaker: 'Cogitor Vidad',
    text: 'An ancient Cogitor, a human brain in a preservation tank, offers to share his millennia of thought. Neutral in all wars, he asks only for resources.',
    options: [
      { label: 'Pay for his wisdom (15)', effects: { production: -15, attack: 0.05 }, outcome: 'His insights sharpen every gunner\'s aim. +5% damage, permanently.' },
      { label: 'We trust our own minds', effects: { zeal: 4 }, outcome: 'The Jihad needs no oracle.' },
    ],
  },
  {
    id: 'refugees',
    title: 'Ashes of Earth',
    speaker: 'Viceroy Manion Butler',
    text: 'Survivors of Earth\'s destruction arrive at Salusa Secundus in battered ships. Feeding them will strain our stores.',
    options: [
      { label: 'Shelter them', effects: { production: -10, zeal: 8, capitalIndustry: 1 }, outcome: 'The refugees join the forges of Salusa. +1 industry there.' },
      { label: 'Send them onward', effects: { zeal: -10 }, outcome: 'Their ships drift away. Some say the League has lost its soul.' },
    ],
  },
  {
    id: 'swordmasters',
    title: 'The Swordmasters of Ginaz',
    speaker: 'Master Jav Barri',
    text: 'The swordmasters offer to train our boarding crews in their deadly arts, for a price.',
    minChapter: 1,
    options: [
      { label: 'Hire them (12)', effects: { production: -12, attack: 0.05 }, outcome: 'Machine ships learn to fear boarders. +5% damage, permanently.' },
      { label: 'Not now', effects: {}, outcome: 'The masters bow and return to Ginaz.' },
    ],
  },
  {
    id: 'sympathizers',
    title: 'Machine Sympathizers',
    speaker: 'Iblis Ginjo',
    text: 'On one of our worlds, engineers were caught keeping forbidden calculating devices. The crowd demands their heads.',
    minChapter: 1,
    options: [
      { label: 'Purge them', effects: { zeal: 10, randomIndustry: -1 }, outcome: 'The purge is swift. A world loses its best engineers. −1 industry there.' },
      { label: 'Pardon and reeducate', effects: { zeal: -8, production: 8 }, outcome: 'The engineers repent and work harder than ever.' },
    ],
  },
  {
    id: 'nobles',
    title: 'The Landsraad Hesitates',
    speaker: 'Lord Bludd',
    text: 'The noble houses grumble at the war\'s cost. Some whisper of a separate peace with Omnius.',
    minChapter: 1,
    options: [
      { label: 'Let Serena speak', effects: { zeal: 12, production: -6 }, outcome: 'Her voice silences the hall. The nobles fall in line, grudgingly.' },
      { label: 'Grant tax privileges', effects: { production: 20, zeal: -10 }, outcome: 'Coffers open. The faithful mutter about corrupt nobles.' },
    ],
  },
  {
    id: 'sorceresses',
    title: 'The Sorceresses of Rossak',
    speaker: 'Zufa Cenva',
    text: 'The telepathic Sorceresses offer a terrible weapon: one of them can burn her mind out, destroying machine minds around her.',
    minChapter: 2,
    options: [
      { label: 'Accept the sacrifice', effects: { machineProduction: -25, zeal: 6 }, outcome: 'A Sorceress dies in white fire. The machines\' forges fall silent for a time.' },
      { label: 'Spare her life', effects: { zeal: -3 }, outcome: 'Zufa looks at you with cold disappointment.' },
    ],
  },
  {
    id: 'robot',
    title: 'A Captured Robot',
    speaker: 'Vorian Atreides',
    text: 'Our troops captured an intact machine. Vorian wants to study it to learn its weaknesses. The priests want it destroyed in public.',
    minChapter: 2,
    options: [
      { label: 'Study it', effects: { attack: 0.05, zeal: -10 }, outcome: 'Its secrets give our gunners an edge. Heresy, say the priests. +5% damage.' },
      { label: 'Smash it before the crowd', effects: { zeal: 12 }, outcome: 'The crowd roars as the machine is torn apart.' },
    ],
  },
  {
    id: 'truce',
    title: 'Omnius Offers Terms',
    speaker: 'Omnius',
    text: 'A machine envoy arrives under a flag of truce. "Cease hostilities and I will slow my production. This is the efficient choice."',
    minChapter: 2,
    options: [
      { label: 'Refuse. No peace with machines', effects: { zeal: 10 }, outcome: '"Inefficient," replies the envoy, before it is destroyed.' },
      { label: 'Pretend to negotiate', effects: { machineProduction: -20, zeal: -12 }, outcome: 'The machines pause to calculate. The faithful call it betrayal.' },
    ],
  },
  {
    id: 'armada',
    title: 'The Armada Needs Ships',
    speaker: 'Xavier Harkonnen',
    text: 'Xavier asks to divert civilian industry to the war fleet. The factories would build warships instead of goods.',
    minChapter: 2,
    options: [
      { label: 'Divert the industry', effects: { units: { ballista: 2 }, production: -15 }, outcome: 'Two Ballistas leave the yards ahead of schedule.' },
      { label: 'Keep the economy running', effects: { production: 10 }, outcome: 'Trade flows, and so does tax revenue.' },
    ],
  },
  {
    id: 'pilgrims',
    title: 'Pilgrims to the Front',
    speaker: 'Serena Butler',
    text: 'Thousands of untrained volunteers beg to join the Jihad. They have faith, not skill.',
    minChapter: 3,
    options: [
      { label: 'Arm them', effects: { units: { frigate: 4 }, zeal: 5, production: -8 }, outcome: 'A ragged fleet of believers sets sail.' },
      { label: 'Send them home to work', effects: { production: 12 }, outcome: 'They return to the fields and factories.' },
    ],
  },
];

export const LEAGUE_CHEERS = [
  'Thou shalt not make a machine in the likeness of a human mind!',
  'For Manion! For Serena! For humanity!',
  'The Jihad advances. The thinking machines will burn.',
  'Another world freed from Omnius.',
];

// ---- Achievements (kept across campaigns; checks live in the client) ----

export interface Achievement {
  id: string;
  title: string;
  desc: string;
  icon: string;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_blow', icon: '⚔', title: 'The First Blow', desc: 'Complete chapter 1.' },
  { id: 'victory', icon: '☀', title: 'The Evermind Falls', desc: 'Win the campaign.' },
  { id: 'win_serena', icon: 'S', title: 'Mother of the Jihad', desc: 'Win as Serena Butler.' },
  { id: 'win_xavier', icon: 'X', title: "Primero's Honor", desc: 'Win as Xavier Harkonnen.' },
  { id: 'win_vorian', icon: 'V', title: "Turncoat's Revenge", desc: 'Win as Vorian Atreides.' },
  { id: 'win_norma', icon: 'N', title: 'The Mathematics of War', desc: 'Win as Norma Cenva.' },
  { id: 'all_heroes', icon: '✦', title: 'Legends of the Jihad', desc: 'Win with all four heroes.' },
  { id: 'swift', icon: '➶', title: 'Lightning Jihad', desc: 'Win before turn 30.' },
  { id: 'untouched', icon: '⛨', title: 'Not One Step Back', desc: 'Win without losing a single world.' },
  { id: 'purity', icon: '✋', title: 'Purity of the Flesh', desc: 'Win without trading with the Tlulaxa.' },
  { id: 'holy_fire', icon: '♨', title: 'Holy Fire', desc: 'Reach 90 Zeal.' },
  { id: 'liberator', icon: '⚑', title: 'Liberator', desc: 'Hold 15 worlds at once.' },
  { id: 'shield_wall', icon: '◈', title: 'Shield Wall', desc: 'Have 3 worlds with a level 2 Shield Fortress.' },
  { id: 'forges', icon: '⚙', title: 'Forges of the League', desc: 'Reach 60 total League industry.' },
  { id: 'know_enemy', icon: '⚛', title: 'Know Thy Enemy', desc: 'Study a captured robot instead of destroying it.' },
  { id: 'titan_slayer', icon: '☠', title: 'Titan Slayer', desc: 'Destroy a Titan.' },
  { id: 'titanomachy', icon: '♆', title: 'Titanomachy', desc: 'Destroy all three Titans in one campaign.' },
];

// ---- Lore codex (kept across campaigns) ----

export type CodexUnlock =
  | { kind: 'start' }
  | { kind: 'hero'; id: HeroId }
  | { kind: 'event'; id: string }
  | { kind: 'capture'; system: string }
  | { kind: 'chapter'; index: number } // chapter completed
  | { kind: 'victory' }
  | { kind: 'titan'; id: TitanId }; // Titan destroyed

export interface CodexEntry {
  id: string;
  category: 'People' | 'Worlds' | 'Machines' | 'Lore';
  title: string;
  text: string;
  unlock: CodexUnlock;
}

// Written for this game; inspired by the Legends of Dune setting, not quoted from it.
export const CODEX: CodexEntry[] = [
  { id: 'league', category: 'Lore', title: 'The League of Nobles', unlock: { kind: 'start' }, text: 'A loose alliance of free human worlds, ruled by quarrelling noble houses from Salusa Secundus. For centuries it survived by hiding behind shields and distance. The Jihad has forced it to fight.' },
  { id: 'shields', category: 'Lore', title: 'Holtzman Shields', unlock: { kind: 'start' }, text: "Energy shields devised by Tio Holtzman of Poritrin. They slow fast projectiles, which blunts the machines' kinetic weapons. Every League warship carries one." },
  { id: 'omnius', category: 'Machines', title: 'Omnius', unlock: { kind: 'start' }, text: 'The Evermind: a computer intelligence that rules the Synchronized Worlds. Each world runs its own copy, kept in step by update ships that carry its latest thoughts between the stars.' },
  { id: 'erasmus', category: 'Machines', title: 'Erasmus', unlock: { kind: 'start' }, text: 'An independent robot obsessed with understanding humanity. His experiments are cruel because he does not see cruelty, only data. His killing of a child on Earth lit the fire of the Jihad.' },
  { id: 'salusa', category: 'Worlds', title: 'Salusa Secundus', unlock: { kind: 'start' }, text: 'Capital of the League and seat of its Parliament. Its fall would end the free human worlds. Defend it above all else.' },
  { id: 'serena', category: 'People', title: 'Serena Butler', unlock: { kind: 'hero', id: 'serena' }, text: "Daughter of the League's Viceroy. She went to Giedi Prime to help its people and came back having lost everything. Her grief became the voice of a holy war." },
  { id: 'xavier', category: 'People', title: 'Xavier Harkonnen', unlock: { kind: 'hero', id: 'xavier' }, text: 'An officer of the Armada who puts duty before himself. Men follow him because he never asks them to go where he would not.' },
  { id: 'vorian', category: 'People', title: 'Vorian Atreides', unlock: { kind: 'hero', id: 'vorian' }, text: 'Son of a Titan, raised to serve the machines. When he learned what his masters truly were, he defected, and brought their secrets with him.' },
  { id: 'norma', category: 'People', title: 'Norma Cenva', unlock: { kind: 'hero', id: 'norma' }, text: 'A Rossak mathematician whose mind outstrips her small body. Her equations may one day let ships fold space itself.' },
  { id: 'iblis', category: 'People', title: 'Iblis Ginjo', unlock: { kind: 'event', id: 'martyr' }, text: "Once a slave overseer for the machines, now the Jihad's great organizer. He understands crowds the way Omnius understands numbers, and he is just as dangerous." },
  { id: 'cogitors', category: 'Lore', title: 'The Cogitors', unlock: { kind: 'event', id: 'cogitor' }, text: 'Ancient human brains preserved in life-sustaining fluid, devoted to pure thought. They claim neutrality in all things, even this war.' },
  { id: 'tlulaxa', category: 'Lore', title: 'The Tlulaxa', unlock: { kind: 'event', id: 'tlulaxa' }, text: 'A secretive people who sell vat-grown organs to the wounded of the League. Nobody asks where the raw material comes from. Perhaps someone should.' },
  { id: 'sorceresses', category: 'Lore', title: 'The Sorceresses of Rossak', unlock: { kind: 'event', id: 'sorceresses' }, text: 'Women of Rossak whose telepathic powers can overwhelm machine minds, at the cost of their own lives.' },
  { id: 'ginaz', category: 'Lore', title: 'The Swordmasters of Ginaz', unlock: { kind: 'event', id: 'swordmasters' }, text: 'Warriors trained to fight robots blade to blade. Their discipline is as hard as the steel they carry.' },
  { id: 'harmonthep', category: 'Worlds', title: 'Harmonthep', unlock: { kind: 'capture', system: 'harmonthep' }, text: 'An Unallied world of marshes and small towns. It belongs to neither side, which in this war means it belongs to whoever arrives first.' },
  { id: 'arrakis', category: 'Worlds', title: 'Arrakis', unlock: { kind: 'capture', system: 'arrakis' }, text: 'A desert world at the edge of everything, home to giant sandworms and a strange spice that sharpens the mind. Few in the League have heard of it. That will change.' },
  { id: 'richese', category: 'Worlds', title: 'Richese', unlock: { kind: 'capture', system: 'richese' }, text: 'A gateway world on the machine frontier. Its capture opened the road to the heart of the Synchronized Worlds.' },
  { id: 'bela', category: 'Worlds', title: 'Bela Tegeuse', unlock: { kind: 'capture', system: 'bela' }, text: 'A dim world of machine foundries, where warships rolled off the lines without rest. Silencing it saved countless lives.' },
  { id: 'titan_barbarossa', category: 'Machines', title: 'Barbarossa', unlock: { kind: 'titan', id: 'barbarossa' }, text: 'Once a human general, now a brain in a canister inside a siege walker. Barbarossa chose the machine body freely, a thousand years ago, and has never once regretted the trade.' },
  { id: 'titan_juno', category: 'Machines', title: 'Juno', unlock: { kind: 'titan', id: 'juno' }, text: "The Titans' strategist and Agamemnon's companion. Juno believed humans were too slow to rule themselves, so she helped hand them to a mind faster than any of them." },
  { id: 'titan_agamemnon', category: 'Machines', title: 'Agamemnon', unlock: { kind: 'titan', id: 'agamemnon' }, text: "Leader of the twenty Titans who seized the Old Empire, then lost it to the very computer they had set to run it. He serves Omnius now and tells himself he is waiting for his moment." },
  { id: 'update_ships', category: 'Machines', title: 'Synchronized Worlds', unlock: { kind: 'chapter', index: 2 }, text: "Every machine world thinks with the same mind, but not at the same moment. Update ships carry Omnius's thoughts between worlds, and a world left without updates grows out of date." },
  { id: 'commandment', category: 'Lore', title: 'The Commandment', unlock: { kind: 'victory' }, text: '"Thou shalt not make a machine in the likeness of a human mind." Born in the ashes of this war, the rule will outlive every world in it.' },
];
