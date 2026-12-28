import { CHAPTERS, FACTION_NAMES, HEROES, UNITS, type FactionId, type Objective, type UnitId } from '@jihad/content';
import { entries, resolveCombat, unitCount } from './combat';
import { getSystem } from './graph';
import type { Fleet, GameState, StarSystem, TurnReport } from './types';

const PLAYER: FactionId = 'league';

/** Pure: movement, combat, capture, production, builds, merges, victory, campaign. */
export function resolveTurn(prev: GameState): { state: GameState; report: TurnReport } {
  const s = structuredClone(prev);
  const report: TurnReport = { turn: prev.turn, events: [], moves: [], battles: [], captures: [], merged: [], chapterComplete: null };
  const { events } = report;
  if (s.winner) return { state: s, report: { ...report, events: ['The war is over.'] } };

  for (const f of s.fleets) {
    const next = f.path.shift();
    if (!next) continue;
    report.moves.push({ fleetId: f.id, from: f.systemId, to: next });
    f.systemId = next;
  }

  for (const sys of s.systems) {
    if (resolveCombat(s, sys.id, events)) report.battles.push(sys.id);
    s.fleets = s.fleets.filter((f) => unitCount(f.units) > 0);
    if (capture(s, sys, events)) report.captures.push(sys.id);
  }

  const income: Record<FactionId, number> = { league: 0, machines: 0, unallied: 0 };
  for (const sys of s.systems) income[sys.owner] += sys.industry;
  income.machines = Math.floor(income.machines * (CHAPTERS[s.chapter]?.machineIncome ?? 1));
  for (const f of Object.keys(income) as FactionId[]) s.production[f] += income[f];

  for (const b of s.queue) {
    const sys = getSystem(s, b.systemId);
    if (sys.owner !== b.faction) continue; // shipyard lost; production is gone
    addUnits(s, b.faction, sys.id, b.unit);
    if (b.faction === PLAYER) {
      s.progress.built++;
      events.push(`${UNITS[b.unit].name} completed at ${sys.name}.`);
    }
  }
  s.queue = [];

  mergeIdle(s, report);

  if (getSystem(s, s.capitals.league).owner !== 'league') s.winner = 'machines';
  else if (getSystem(s, s.capitals.machines).owner !== 'machines') s.winner = 'league';
  if (s.winner) events.push(`${FACTION_NAMES[s.winner]} win the war.`);
  else advanceCampaign(s, report);

  s.turn++;
  return { state: s, report };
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
  if (hold) s.progress.held = hold.systems.every((id) => getSystem(s, id).owner === PLAYER) ? s.progress.held + 1 : 0;
  if (!ch.objectives.every((o) => objectiveDone(s, o))) return;

  report.chapterComplete = s.chapter;
  report.events.push(`Chapter complete: ${ch.title}. Reward: ${ch.rewardText}.`);
  s.production.league += ch.reward.production ?? 0;
  const home = HEROES.find((h) => h.id === s.hero)?.home ?? s.capitals.league;
  const base = getSystem(s, home).owner === PLAYER ? home : s.capitals.league;
  for (const [unit, n] of entries(ch.reward.units ?? {})) for (let i = 0; i < n; i++) addUnits(s, PLAYER, base, unit);
  s.chapter++;
  s.progress = { built: 0, held: 0 };
}

function mergeIdle(s: GameState, report: TurnReport): void {
  const first = new Map<string, Fleet>();
  s.fleets = s.fleets.filter((f) => {
    if (f.path.length) return true;
    const key = `${f.owner}@${f.systemId}`;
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
  const present = new Set(s.fleets.filter((f) => f.systemId === sys.id).map((f) => f.owner));
  if (present.has(sys.owner) || present.size !== 1) return false;
  const [conqueror] = present;
  events.push(`${FACTION_NAMES[conqueror]} captured ${sys.name}.`);
  sys.owner = conqueror;
  sys.defense = 1; // shortcut: no garrison regrowth yet; add with M3 economy.
  return true;
}

function addUnits(s: GameState, faction: FactionId, systemId: string, unit: UnitId): void {
  let fleet = s.fleets.find((f) => f.owner === faction && f.systemId === systemId && f.path.length === 0);
  if (!fleet) {
    fleet = { id: `f${s.nextId++}`, owner: faction, systemId, units: {}, path: [] };
    s.fleets.push(fleet);
  }
  fleet.units[unit] = (fleet.units[unit] ?? 0) + 1;
}
