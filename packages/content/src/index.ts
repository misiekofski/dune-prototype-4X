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
  zeal?: number; // extra starting Zeal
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

// ---- Zeal ----

export const ZEAL_START = 50;
export const ZEAL_BANDS = [
  { min: 0, name: 'Wavering', income: 0.75, attack: 1, text: 'Nobles hesitate: −25% production.' },
  { min: 25, name: 'Steadfast', income: 1, attack: 1, text: 'The League holds firm. No effect.' },
  { min: 75, name: 'Fervent', income: 1, attack: 1.2, text: 'Holy fire: +20% damage.' },
  { min: 90, name: 'Fanatical', income: 0.85, attack: 1.3, text: '+30% damage, but purges cost 15% production.' },
] as const;
export const zealBand = (zeal: number) => [...ZEAL_BANDS].reverse().find((b) => zeal >= b.min)!;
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
