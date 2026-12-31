import { TITANS, TITAN_REWARD, type TitanId } from '@jihad/content';
import { CHAPTERS, DEEP_MINING_INCOME, SHIP_UPKEEP, DIFFICULTIES, FACTION_NAMES, LASGUN_ATTACK, SERMON_ZEAL, TECHS, FACTORY_INDUSTRY, FORTRESS_DEFENSE, HEROES, UNITS, UPGRADES, ZEAL_ON_CAPTURE, ZEAL_ON_LOSS, ZEAL_START, zealBand, type FactionId, type Objective, type UnitId } from '@jihad/content';
import { hasTech } from './commands';
import { entries, resolveCombat, resolveLaneBattle, unitCount } from './combat';
import { clampZeal, maybeQueueEvent } from './events';
import { isScoutFleet, updateIntel } from './fog';
import { findPath, getSystem } from './graph';
import type { Fleet, GameState, StarSystem, TurnReport } from './types';

let builtThisTurn = 0; // set by the build step, read by advanceCampaign in the same synchronous resolveTurn

const PLAYER: FactionId = 'league';

/** Lanes a fleet crosses per turn. */
export const fleetSpeed = (s: GameState, f: Fleet) =>
  (f.owner === PLAYER && (hasTech(s, 'foldspace') || isScoutFleet(f))) || (f.units.juno ?? 0) > 0 ? 2 : 1; // Juno is swift
/** Turns until a fleet reaches the end of its path. */
export const turnsLeft = (s: GameState, f: Fleet) => Math.ceil(f.path.length / fleetSpeed(s, f));

/** League fleet upkeep per turn: a share of every ship's price. Keeps huge stacks from being free. */
export const upkeepOf = (s: GameState) =>
  Math.floor(s.fleets.filter((f) => f.owner === PLAYER).reduce((a, f) => a + entries(f.units).reduce((b, [id, n]) => b + n * UNITS[id].cost, 0), 0) * SHIP_UPKEEP);

/** Production each faction gains at the end of this turn, after Zeal, research, upkeep and difficulty. */
export function incomeOf(s: GameState, zeal = s.zeal): Record<FactionId, number> {
  const income: Record<FactionId, number> = { league: 0, machines: 0, unallied: 0 };
  for (const sys of s.systems) income[sys.owner] += sys.industry;
  income.machines = Math.floor(income.machines * (CHAPTERS[s.chapter]?.machineIncome ?? 1) * DIFFICULTIES[s.difficulty].machineIncome);
  const band = zealBand(zeal);
  const zealMod = hasTech(s, 'crusade') ? Math.max(1, band.income) : band.income;
  income.league = Math.floor(income.league * zealMod * (hasTech(s, 'deepmining') ? DEEP_MINING_INCOME : 1)) - upkeepOf(s);
  return income;
}

/** Pure: movement, combat, capture, production, builds, merges, victory, campaign. */
export function resolveTurn(prev: GameState): { state: GameState; report: TurnReport } {
  const s = structuredClone(prev);
  const report: TurnReport = { turn: prev.turn, events: [], moves: [], battles: [], laneBattles: [], captures: [], battleLogs: [], titans: { spawned: [], slain: [] }, merged: [], chapterComplete: null };
  const { events } = report;
  if (s.winner) return { state: s, report: { ...report, events: ['The war is over.'] } };

  moveFleets(s, report);

  const zealBefore = s.zeal;
  for (const sys of s.systems) {
    if (resolveCombat(s, sys.id, events, report.battleLogs)) report.battles.push(sys.id);
    s.fleets = s.fleets.filter((f) => unitCount(f.units) > 0);
    const before = sys.owner;
    if (!capture(s, sys, events)) continue;
    report.captures.push(sys.id);
    if (sys.owner === PLAYER) s.zeal += (before === 'machines' ? ZEAL_ON_CAPTURE.machines : ZEAL_ON_CAPTURE.unallied) + (hasTech(s, 'sermons') ? SERMON_ZEAL : 0);
    else if (before === PLAYER) {
      s.zeal += ZEAL_ON_LOSS;
      s.worldsLost++;
    }
  }
  // Fervor fades toward the middle unless victories (or choices) feed it.
  // Fervor always cools toward the middle, faster the further it is from it; only victories keep it high.
  s.zeal += Math.sign(ZEAL_START - s.zeal) * Math.min(Math.abs(ZEAL_START - s.zeal), 1 + Math.floor(Math.abs(ZEAL_START - s.zeal) / 15));
  s.zeal = clampZeal(s.zeal);
  const bandBefore = zealBand(zealBefore).name;
  const bandNow = zealBand(s.zeal);
  if (bandNow.name !== bandBefore) events.push(`Zeal: the League is now ${bandNow.name}. ${bandNow.text}`);

  // Garrisons regrow on worlds that are not under attack.
  for (const sys of s.systems) {
    const besieged = s.fleets.some((f) => f.systemId === sys.id && f.owner !== sys.owner);
    if (!besieged && sys.defense < sys.maxDefense) sys.defense++;
  }

  const income = incomeOf(s);
  for (const f of Object.keys(income) as FactionId[]) s.production[f] = Math.max(0, s.production[f] + income[f]);

  const done = new Map<string, number>(); // "unit@world" -> count, one report line each
  builtThisTurn = 0;
  for (const b of s.queue) {
    const sys = getSystem(s, b.systemId);
    if (sys.owner !== b.faction) continue; // shipyard lost; production is gone
    addUnits(s, b.faction, sys.id, b.unit);
    if (b.faction === PLAYER) {
      s.progress.built++;
      builtThisTurn++;
      const key = `${UNITS[b.unit].name}@${sys.name}`;
      done.set(key, (done.get(key) ?? 0) + 1);
    }
  }
  for (const [key, n] of done) {
    const [unit, world] = key.split('@');
    events.push(`${n > 1 ? `${n}× ` : ''}${unit} completed at ${world}.`);
  }
  s.queue = [];

  for (const p of s.projects) {
    const sys = getSystem(s, p.systemId);
    if (sys.owner !== p.faction) continue; // world lost before completion
    if (p.upgrade === 'factory') {
      sys.upgrades.factory++;
      sys.industry += FACTORY_INDUSTRY;
    } else if (p.upgrade === 'fortress') {
      sys.upgrades.fortress++;
      sys.maxDefense += FORTRESS_DEFENSE;
      sys.defense += FORTRESS_DEFENSE;
    } else sys.shipyard = true;
    if (p.faction === PLAYER) events.push(`${UPGRADES[p.upgrade].name} completed at ${sys.name}.`);
  }
  s.projects = [];

  if (s.research) {
    const t = TECHS.find((x) => x.id === s.research)!;
    s.techs.push(t.id);
    if (t.id === 'lasgun') s.attackBonus.league += LASGUN_ATTACK;
    events.push(`Research complete: ${t.name}.`);
    s.research = null;
  }

  mergeIdle(s, report);

  if (getSystem(s, s.capitals.league).owner !== 'league') s.winner = 'machines';
  else if (getSystem(s, s.capitals.machines).owner !== 'machines') s.winner = 'league';
  if (s.winner) events.push(`${FACTION_NAMES[s.winner]} win the war.`);
  else advanceCampaign(s, report);
  maybeQueueEvent(s);

  titansFallen(prev, s, report);

  s.turn++;
  updateIntel(s);
  return { state: s, report };
}

/**
 * Moves every fleet one hop at a time (Foldspace fleets take two hops).
 * Hostile fleets crossing the same lane in opposite directions in the same hop meet mid-lane and fight.
 * The side left standing goes on; if both survive, both stay where they started and keep their orders.
 */
function moveFleets(s: GameState, report: TurnReport): void {
  const maxSpeed = Math.max(1, ...s.fleets.map((f) => fleetSpeed(s, f)));
  for (let step = 0; step < maxSpeed; step++) {
    const movers = s.fleets.filter((f) => f.path.length && fleetSpeed(s, f) > step);
    const blocked = new Set<Fleet>();
    const seen = new Set<string>();
    for (const f of movers) {
      const lane = [f.systemId, f.path[0]].sort().join('|');
      if (seen.has(lane)) continue;
      seen.add(lane);
      const inLane = movers.filter((m) => [m.systemId, m.path[0]].sort().join('|') === lane);
      const ab = inLane.filter((m) => m.systemId === f.systemId);
      const ba = inLane.filter((m) => m.systemId !== f.systemId);
      // Only a head-on meeting of different factions; allies sharing a lane pass freely.
      if (!ba.length || ab.every((a) => ba.every((b) => a.owner === b.owner))) continue;
      const [a, b] = [getSystem(s, f.systemId), getSystem(s, f.path[0])];
      resolveLaneBattle(s, inLane, `the ${a.name}–${b.name} lane`, report.events, { logs: report.battleLogs, at: [a.id, b.id] });
      report.laneBattles.push([a.id, b.id]);
      const alive = inLane.filter((m) => unitCount(m.units) > 0);
      if (new Set(alive.map((m) => m.owner)).size > 1) alive.forEach((m) => blocked.add(m)); // stalemate: nobody gets through
    }
    s.fleets = s.fleets.filter((f) => unitCount(f.units) > 0);
    for (const f of movers) {
      if (blocked.has(f) || unitCount(f.units) === 0) continue;
      const next = f.path.shift()!;
      report.moves.push({ fleetId: f.id, from: f.systemId, to: next });
      f.systemId = next;
    }
  }
}

export function objectiveDone(s: GameState, o: Objective): boolean {
  if (o.kind === 'capture') return getSystem(s, o.system).owner === PLAYER;
  if (o.kind === 'hold') return s.progress.held >= o.turns;
  return s.progress.built >= o.count;
}

function advanceCampaign(s: GameState, report: TurnReport): void {
  const ch = CHAPTERS[s.chapter];
  if (!ch) return;
  const hold = ch.objectives.find((o) => o.kind === 'hold');
  // A raid that takes a hold world pauses the count; it does not wipe it.
  if (hold && hold.systems.every((id) => getSystem(s, id).owner === PLAYER)) s.progress.held++;
  if (!ch.objectives.every((o) => objectiveDone(s, o))) return;

  report.chapterComplete = s.chapter;
  report.events.push(`Chapter complete: ${ch.title}. Reward: ${ch.rewardText}.`);
  s.production.league += ch.reward.production ?? 0;
  const home = HEROES.find((h) => h.id === s.hero)?.home ?? s.capitals.league;
  const base = getSystem(s, home).owner === PLAYER ? home : s.capitals.league;
  for (const [unit, n] of entries(ch.reward.units ?? {})) for (let i = 0; i < n; i++) addUnits(s, PLAYER, base, unit);
  s.chapter++;
  // Ships launched this very turn count for the new chapter: the player ordered them before seeing it.
  s.progress = { built: builtThisTurn, held: 0 };
  const muster = CHAPTERS[s.chapter]?.muster;
  if (muster && getSystem(s, muster.system).owner === 'machines') {
    const scale = 1 + 0.25 * s.difficulty; // harder levels muster bigger fleets
    for (const [unit, n] of entries(muster.units)) for (let i = 0; i < Math.round(n * scale); i++) addUnits(s, 'machines', muster.system, unit);
    report.events.push(`Omnius musters a fleet at ${getSystem(s, muster.system).name}.`);
  }
  for (const t of TITANS.filter((x) => x.chapter === s.chapter)) {
    const lair = titanLair(s);
    if (!lair) continue;
    addUnits(s, 'machines', lair, t.id);
    const scale = 1 + 0.25 * s.difficulty;
    for (const [unit, n] of entries(t.escort)) for (let i = 0; i < Math.round(n * scale); i++) addUnits(s, 'machines', lair, unit);
    report.titans.spawned.push(t.id);
    report.events.push(`Titan ${UNITS[t.id].name}, ${t.title}, enters the war at ${getSystem(s, lair).name}.`);
  }
}

/** Where a Titan enters: the machine shipyard closest to the League capital (any machine world if none). */
function titanLair(s: GameState): string | null {
  const machine = s.systems.filter((x) => x.owner === 'machines');
  const pool = machine.some((x) => x.shipyard) ? machine.filter((x) => x.shipyard) : machine;
  const dist = (id: string) => findPath(s, s.capitals.league, id)?.length ?? 99;
  return pool.sort((a, b) => dist(a.id) - dist(b.id) || a.id.localeCompare(b.id))[0]?.id ?? null;
}

const titansIn = (s: GameState) =>
  new Set(s.fleets.flatMap((f) => entries(f.units).filter(([id, n]) => n > 0 && UNITS[id].tags.includes('titan')).map(([id]) => id as TitanId)));

/** A Titan present before the turn (or raised during it) and gone after it has fallen: the League is rewarded. */
function titansFallen(prev: GameState, s: GameState, report: TurnReport): void {
  const now = titansIn(s);
  for (const t of new Set([...titansIn(prev), ...report.titans.spawned])) {
    if (now.has(t)) continue;
    s.titansSlain.push(t);
    report.titans.slain.push(t);
    s.production.league += TITAN_REWARD.production;
    s.zeal = clampZeal(s.zeal + TITAN_REWARD.zeal);
    report.events.push(`Titan ${UNITS[t].name} has fallen! +${TITAN_REWARD.production} production, +${TITAN_REWARD.zeal} Zeal.`);
  }
}

function mergeIdle(s: GameState, report: TurnReport): void {
  const first = new Map<string, Fleet>();
  s.fleets = s.fleets.filter((f) => {
    if (f.path.length) return true;
    const key = `${f.owner}@${f.systemId}@${isScoutFleet(f)}`; // scouts stay a separate fleet
    const into = first.get(key);
    if (!into) {
      first.set(key, f);
      return true;
    }
    for (const [id, n] of entries(f.units)) into.units[id] = (into.units[id] ?? 0) + n;
    report.merged.push({ from: f.id, into: into.id });
    return false;
  });
}

function capture(s: GameState, sys: StarSystem, events: string[]): boolean {
  if (sys.defense > 0) return false;
  const present = new Set(s.fleets.filter((f) => f.systemId === sys.id && !isScoutFleet(f)).map((f) => f.owner)); // scouts can't take worlds
  if (present.has(sys.owner) || present.size !== 1) return false;
  const [conqueror] = present;
  events.push(`${FACTION_NAMES[conqueror]} captured ${sys.name}.`);
  sys.owner = conqueror;
  sys.defense = 1; // shortcut: no garrison regrowth yet; add with M3 economy.
  return true;
}

function addUnits(s: GameState, faction: FactionId, systemId: string, unit: UnitId): void {
  const scout = unit === 'scout';
  let fleet = s.fleets.find((f) => f.owner === faction && f.systemId === systemId && f.path.length === 0 && isScoutFleet(f) === scout);
  if (!fleet) {
    fleet = { id: `f${s.nextId++}`, owner: faction, systemId, units: {}, path: [] };
    s.fleets.push(fleet);
  }
  fleet.units[unit] = (fleet.units[unit] ?? 0) + 1;
}
