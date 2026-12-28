import { FILLER_NAMES, HEROES, MAP_SIZE, NAMED_WORLDS, STARTING_FLEETS, STARTING_PRODUCTION, ZEAL_START, type HeroId, type UnitId } from '@jihad/content';
import { nextRandom } from './rng';
import type { GameState, StarSystem } from './types';

const MIN_DIST = 0.09;
const EXTRA_LANE_MAX = 0.24;
const EXTRA_LANE_NEIGHBORS = 3;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export function newGame(seed: number, heroId: HeroId = 'serena'): GameState {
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
    const owner = p.x < 0.33 ? 'league' : p.x > 0.67 ? 'machines' : 'unallied';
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

  const fleets = STARTING_FLEETS.map((f, i) => ({ id: `f${i + 1}`, ...f, units: { ...f.units }, path: [] }));

  const hero = HEROES.find((h) => h.id === heroId) ?? HEROES[0];
  const fx = hero.effects;
  const home = systems.find((s) => s.id === hero.home)!;
  home.defense += fx.homeDefense ?? 0;
  home.shipyard ||= !!fx.homeShipyard;
  for (const s of systems) if (s.owner === 'league') s.industry += fx.leagueIndustry ?? 0;
  if (fx.units) {
    const there = fleets.find((f) => f.owner === 'league' && f.systemId === home.id);
    if (there) for (const [id, n] of Object.entries(fx.units)) there.units[id as UnitId] = (there.units[id as UnitId] ?? 0) + n;
    else fleets.push({ id: `f${fleets.length + 1}`, owner: 'league', systemId: home.id, units: { ...fx.units }, path: [] });
  }
  for (const s of systems) s.maxDefense = s.defense;

  return {
    version: 6,
    choices: {},
    worldsLost: 0,
    zeal: Math.min(100, ZEAL_START + (fx.zeal ?? 0)),
    pendingEvent: null,
    usedEvents: [],
    hero: hero.id,
    chapter: 0,
    progress: { built: 0, held: 0 },
    attackBonus: { league: 1 + (fx.attack ?? 0), machines: 1, unallied: 1 },
    seed,
    rng: r.rng,
    turn: 1,
    nextId: fleets.length + 1,
    systems,
    lanes: buildLanes(systems),
    fleets,
    production: { league: STARTING_PRODUCTION + (fx.production ?? 0), machines: STARTING_PRODUCTION, unallied: 0 },
    queue: [],
    projects: [],
    capitals: { league: 'salusa', machines: 'corrin' },
    winner: null,
  };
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
