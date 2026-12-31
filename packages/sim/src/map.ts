import { DIFFICULTIES, FILLER_NAMES, START_WORLDS, FORTRESS_DEFENSE, HEROES, MAP_SIZE, NAMED_WORLDS, STARTING_FLEETS, STARTING_PRODUCTION, ZEAL_START, type HeroId, type PerkId, type TechId, type UnitId } from '@jihad/content';
import { updateIntel } from './fog';
import { nextRandom } from './rng';
import type { GameState, StarSystem } from './types';

const MIN_DIST = 0.09;
const EXTRA_LANE_MAX = 0.24;
const EXTRA_LANE_NEIGHBORS = 3;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export interface GameOptions {
  difficulty?: number; // index into DIFFICULTIES
  perks?: PerkId[]; // Legacy perks owned
}

const PERK_TECH: Partial<Record<PerkId, TechId>> = { archive_holtzman: 'shields2', archive_industry: 'assembly', archive_faith: 'sermons' };

export function newGame(seed: number, heroId: HeroId = 'serena', opts: GameOptions = {}): GameState {
  const perks = new Set(opts.perks ?? []);
  const difficulty = Math.max(0, Math.min(DIFFICULTIES.length - 1, opts.difficulty ?? 0));
  const diff = DIFFICULTIES[difficulty];
  const r = { rng: seed | 0 };
  const rand = () => nextRandom(r);

  const systems: StarSystem[] = NAMED_WORLDS.map((w) => ({
    id: w.id,
    name: w.name,
    x: w.x,
    y: w.y,
    owner: w.owner,
    industry: w.capital ? 6 : 3,
    defense: w.capital ? 6 : w.owner === 'unallied' ? 4 : 2,
    maxDefense: 0, // set below, after hero bonuses
    upgrades: { factory: 0, fortress: 0 },
    shipyard: !!w.shipyard,
    capital: !!w.capital,
  }));

  for (let i = 0, tries = 0; systems.length < MAP_SIZE && tries < 10000; tries++) {
    const p = { x: 0.04 + rand() * 0.92, y: 0.06 + rand() * 0.88 };
    if (systems.some((o) => dist(o, p) < MIN_DIST)) continue;
    const owner = 'unallied'; // assigned below by position, so every map starts with the same counts
    systems.push({
      id: `s${i}`,
      name: FILLER_NAMES[i % FILLER_NAMES.length],
      ...p,
      owner,
      industry: 1 + Math.floor(rand() * 3),
      defense: owner === 'unallied' ? 3 : 2,
      maxDefense: 0,
      upgrades: { factory: 0, fortress: 0 },
      shipyard: false,
      capital: false,
    });
    i++;
  }

  const generated = systems.filter((x) => !NAMED_WORLDS.some((w) => w.id === x.id)).sort((a, b) => a.x - b.x);
  for (const [i, sys] of generated.entries()) {
    sys.owner = i < START_WORLDS.league ? 'league' : i >= generated.length - START_WORLDS.machines ? 'machines' : 'unallied';
    sys.defense = sys.owner === 'unallied' ? 3 : 2;
  }

  const fleets = STARTING_FLEETS.map((f, i) => ({ id: `f${i + 1}`, ...f, units: { ...f.units }, path: [] }));
  const addTo = (owner: 'league' | 'machines', systemId: string, units: Partial<Record<UnitId, number>>) => {
    const there = fleets.find((f) => f.owner === owner && f.systemId === systemId);
    if (there) for (const [id, n] of Object.entries(units)) there.units[id as UnitId] = (there.units[id as UnitId] ?? 0) + n;
    else fleets.push({ id: `f${fleets.length + 1}`, owner, systemId, units: { ...units }, path: [] });
  };
  addTo('machines', 'bela', diff.extraFleet);
  if (perks.has('veterans')) addTo('league', 'salusa', { frigate: 2 });
  if (perks.has('fortified')) {
    const salusa = systems.find((x) => x.id === 'salusa')!;
    salusa.upgrades.fortress = 1;
    salusa.defense += FORTRESS_DEFENSE;
  }

  const hero = HEROES.find((h) => h.id === heroId) ?? HEROES[0];
  const fx = hero.effects;
  const home = systems.find((s) => s.id === hero.home)!;
  home.defense += fx.homeDefense ?? 0;
  home.industry += fx.homeIndustry ?? 0;
  home.shipyard ||= !!fx.homeShipyard;
  for (const s of systems) if (s.owner === 'league') s.industry += fx.leagueIndustry ?? 0;
  if (fx.units) addTo('league', home.id, fx.units);
  const techs = [...new Set([...(fx.techs ?? []), ...[...perks].flatMap((k) => PERK_TECH[k] ?? [])])];
  for (const s of systems) s.maxDefense = s.defense;

  const state: GameState = {
    version: 10,
    tacticUse: {},
    titansSlain: [],
    intel: {},
    difficulty,
    techs,
    research: null,
    rerolls: perks.has('counsel') ? 1 : 0,
    choices: {},
    worldsLost: 0,
    zeal: Math.min(100, ZEAL_START + (fx.zeal ?? 0)),
    pendingEvent: null,
    usedEvents: [],
    hero: hero.id,
    chapter: 0,
    progress: { built: 0, held: 0 },
    attackBonus: { league: 1 + (fx.attack ?? 0), machines: diff.machineAttack, unallied: 1 },
    seed,
    rng: r.rng,
    turn: 1,
    nextId: fleets.length + 1,
    systems,
    lanes: buildLanes(systems),
    fleets,
    production: { league: STARTING_PRODUCTION + (fx.production ?? 0) + (perks.has('war_chest') ? 10 : 0), machines: STARTING_PRODUCTION, unallied: 0 },
    queue: [],
    projects: [],
    capitals: { league: 'salusa', machines: 'corrin' },
    winner: null,
  };
  updateIntel(state);
  return state;
}

// shortcut: lanes may cross visually; switch to a Delaunay/planar graph if the map gets hard to read.
function buildLanes(systems: StarSystem[]): [string, string][] {
  const lanes = new Map<string, [string, string]>();
  const add = (a: string, b: string) => lanes.set(a < b ? `${a}|${b}` : `${b}|${a}`, [a, b]);

  // Prim's MST guarantees every system is reachable.
  const inTree = new Set([systems[0].id]);
  while (inTree.size < systems.length) {
    let best: [StarSystem, StarSystem, number] | null = null;
    for (const a of systems) {
      if (!inTree.has(a.id)) continue;
      for (const b of systems) {
        if (inTree.has(b.id)) continue;
        const d = dist(a, b);
        if (!best || d < best[2]) best = [a, b, d];
      }
    }
    add(best![0].id, best![1].id);
    inTree.add(best![1].id);
  }

  // Extra short lanes give route choices.
  for (const a of systems) {
    systems
      .filter((b) => b !== a)
      .sort((p, q) => dist(a, p) - dist(a, q))
      .slice(0, EXTRA_LANE_NEIGHBORS)
      .forEach((b) => dist(a, b) < EXTRA_LANE_MAX && add(a.id, b.id));
  }
  return [...lanes.values()];
}
