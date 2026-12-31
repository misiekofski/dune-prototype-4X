// The hero-advisor: reads the game state and says, in one sentence, what to do next.
import { CHAPTERS, TACTICS, UNITS, type Objective } from '@jihad/content';
import { battleOdds, findPath, fleetSpeed, objectiveDone, turnsLeft, unitCount, upgradeCost, type Fleet, type GameState } from '@jihad/sim';
import { PLAYER, sight } from './store';

export interface Advice {
  text: string;
  endTurn?: boolean; // nothing urgent left: pulse the End turn button
}

export interface Threat {
  fleetId: string;
  target: string;
  turns: number;
  size: number;
  important: boolean; // capital, shipyard or chapter objective
}

const nameOf = (g: GameState, id: string) => g.systems.find((s) => s.id === id)?.name ?? id;
const pct = (p: number) => `${Math.round(p * 100)}%`;
const turnsText = (n: number) => `${n}⌛`;
const leagueShipsAt = (g: GameState, id: string) =>
  g.fleets.filter((f) => f.owner === PLAYER && f.systemId === id).reduce((a, f) => a + unitCount(f.units), 0);

/**
 * Machine fleets on their way to a League world that can actually take it
 * (bigger than our ships plus half the garrison there). Important targets first, then soonest.
 */
export function threats(g: GameState): Threat[] {
  if (g.winner) return [];
  const objectives = CHAPTERS[g.chapter]?.objectives.flatMap((o) => (o.kind === 'capture' ? [o.system] : o.kind === 'hold' ? o.systems : [])) ?? [];
  return g.fleets
    .filter((f) => f.owner === 'machines' && f.path.length && sight(g).has(f.systemId)) // only fleets we can see
    .map((f) => {
      const target = g.systems.find((s) => s.id === f.path.at(-1));
      return { f, target };
    })
    .filter(({ f, target }) => target?.owner === PLAYER && unitCount(f.units) > leagueShipsAt(g, target.id) + target.defense / 2)
    .map(({ f, target }) => ({
      fleetId: f.id,
      target: target!.id,
      turns: f.path.length,
      size: unitCount(f.units),
      important: target!.capital || target!.shipyard || objectives.includes(target!.id),
    }))
    .sort((a, b) => Number(b.important) - Number(a.important) || a.turns - b.turns);
}

export function objectiveLine(g: GameState, o: Objective): { text: string; done: boolean } {
  const done = objectiveDone(g, o);
  if (o.kind === 'capture') return { text: `Capture ${nameOf(g, o.system)}`, done };
  if (o.kind === 'hold') return { text: `Hold ${o.systems.map((id) => nameOf(g, id)).join(' + ')} (${g.progress.held}/${o.turns} turns)`, done };
  return { text: `Build ${o.count} ships (${Math.min(g.progress.built, o.count)}/${o.count})`, done };
}

const oddsCache = new Map<string, number | null>();
/** Cached per turn: the panel re-renders on every click. */
export function cachedOdds(g: GameState, f: Fleet, target: string): number | null {
  const key = `${g.seed}|${g.turn}|${f.id}|${JSON.stringify(f.units)}|${target}`;
  if (!oddsCache.has(key)) {
    if (oddsCache.size > 500) oddsCache.clear();
    oddsCache.set(key, battleOdds(g, PLAYER, f.units, target));
  }
  return oddsCache.get(key)!;
}

export function advise(g: GameState, selectedFleet: string | null): Advice {
  const a = adviseCore(g, selectedFleet);
  // Production piles up unnoticed while we wait on fleets: say so on every "press End turn" advice.
  const yard = g.systems.find((s) => s.owner === PLAYER && s.shipyard);
  if (a.endTurn && yard && g.production.league >= 2 * UNITS.ballista.cost) {
    return { ...a, text: `${a.text} ◆${g.production.league} unspent: build at ${yard.name}.` };
  }
  return a;
}

function adviseCore(g: GameState, selectedFleet: string | null): Advice {
  if (g.winner) return { text: g.winner === PLAYER ? 'We have won. Humanity is free.' : 'All is lost.' };
  if (g.pendingEvent) return { text: 'A decision awaits.' };
  const ch = CHAPTERS[g.chapter];
  const idle = g.fleets.filter((f) => f.owner === PLAYER && !f.path.length);
  const yards = g.systems.filter((s) => s.owner === PLAYER && s.shipyard).map((s) => s.name);

  // 1. Danger first: an attack we are not ready for.
  for (const t of threats(g).filter((x) => x.important)) {
    const here = leagueShipsAt(g, t.target);
    const coming = g.fleets.some((f) => f.owner === PLAYER && f.path.at(-1) === t.target);
    if (t.turns <= 2 && here < t.size && !coming) {
      const sys = g.systems.find((s) => s.id === t.target)!;
      const fortCost = upgradeCost(sys, 'fortress');
      const canFortify = fortCost !== null && g.production.league >= fortCost && !g.projects.some((p) => p.systemId === sys.id);
      return {
        text: `⚠ ${t.size} machines hit ${sys.name} in ${turnsText(t.turns)}${here ? ` (we have ${here})` : ''}. Send a fleet${canFortify ? ' or fortify it' : ''}.`,
      };
    }
  }

  // Omnius hunts an empty capital once it starts raiding: say so before it happens.
  const raiding = ch && ch.ai !== 'passive' && ch.ai !== 'defend';
  if ((raiding || !ch) && leagueShipsAt(g, g.capitals.league) === 0 && !g.fleets.some((f) => f.owner === PLAYER && f.path.at(-1) === g.capitals.league)) {
    return { text: `⚠ ${nameOf(g, g.capitals.league)} is unguarded. Omnius strikes empty capitals: keep a fleet there.` };
  }

  if (!ch) return { text: 'Finish the war: capture Corrin.' };
  const pending = ch.objectives.filter((o) => !objectiveDone(g, o));

  // 2. The current objective.
  for (const o of pending) {
    if (o.kind === 'capture') {
      const target = nameOf(g, o.system);
      const enRoute = g.fleets.find((f) => f.owner === PLAYER && f.path.at(-1) === o.system);
      if (enRoute) return { text: `Fleet reaches ${target} in ${turnsText(turnsLeft(g, enRoute))}. End turn.`, endTurn: true };

      const guarding = new Set(threats(g).filter((t) => t.turns <= 2).map((t) => t.target));
      const options = idle
        .filter((f) => !guarding.has(f.systemId)) // never pull a fleet off a world about to be hit
        .map((f) => ({ f, odds: cachedOdds(g, f, o.system) ?? 1, path: findPath(g, f.systemId, o.system) }))
        .filter((x) => x.path)
        .sort((a, b) => b.odds - a.odds || a.path!.length - b.path!.length);
      const best = options[0];
      if (g.chapter === 0) {
        if (!selectedFleet) return { text: `Click your ships at Salusa Secundus (or press N).` };
        return { text: `Now click ${target} (${pct(best?.odds ?? 0)} win). Then End turn.` };
      }
      if (best && best.odds >= 0.6) {
        return { text: `Send the ${nameOf(g, best.f.systemId)} fleet to ${target}: ${turnsText(Math.ceil(best.path!.length / fleetSpeed(g, best.f)))}, ${pct(best.odds)} win.` };
      }
      return {
        text: `${target} is too strong (best ${pct(best?.odds ?? 0)}). Build ships and merge fleets in one system.`,
      };
    }
    if (o.kind === 'build') {
      const queued = g.queue.filter((b) => b.faction === PLAYER).length;
      if (g.progress.built + queued >= o.count) continue; // enough queued: advise on the next objective
      if (g.production.league >= UNITS.frigate.cost && yards.length) {
        return { text: `Build ships at ${yards.join(' or ')}.` };
      }
    }
    if (o.kind === 'hold') {
      const weak = o.systems.find((id) => leagueShipsAt(g, id) === 0);
      if (weak) return { text: `Station a fleet at ${nameOf(g, weak)}.` };
      return { text: `Both worlds guarded. End turn, watch the red routes.`, endTurn: true };
    }
  }

  // 3. Nothing urgent: grow the economy, then the fleet.
  const factorySite = g.systems
    .filter((s) => s.owner === PLAYER && !g.projects.some((p) => p.systemId === s.id))
    .map((s) => ({ s, cost: upgradeCost(s, 'factory') }))
    .filter((x) => x.cost !== null && x.cost <= g.production.league)
    .sort((a, b) => a.cost! - b.cost! || b.s.industry - a.s.industry)[0];
  if (factorySite && g.turn % 2 === 0) {
    return { text: `Build an Industrial Complex at ${factorySite.s.name} (◆${factorySite.cost}, +2/turn).` };
  }
  if (!g.research && g.production.league >= 15 && g.techs.length < 2) return { text: 'Pick a research below: new ships and bonuses.' };
  const untacticked = g.fleets.find((f) => f.owner === PLAYER && !f.tactic && !f.units.scout);
  if (untacticked && g.turn <= 8 && g.chapter >= 1) return { text: `Give your fleets a battle tactic: click a fleet, then ➶ ⛨ ⚔ on the orders bar.` };
  const fav = (Object.entries(g.tacticUse ?? {}) as [string, number][]).sort((a, b) => b[1] - a[1])[0];
  if (fav && fav[1] >= 4 && g.turn % 3 === 0) {
    const t = TACTICS.find((x) => x.id === fav[0]);
    const c = TACTICS.find((x) => x.counters === fav[0]);
    if (t && c) return { text: `Omnius has studied your ${t.name}: expect ${c.name}. Mix your tactics.` };
  }
  const scouting = g.fleets.some((f) => f.owner === PLAYER && f.units.scout);
  if (!scouting && g.turn <= 10 && yards.length && g.production.league >= UNITS.scout.cost) {
    return { text: `The fog hides Omnius. Build a Pathfinder Skiff at ${yards[0]} to scout.` };
  }
  if (g.production.league >= UNITS.ballista.cost && yards.length) return { text: `◆${g.production.league} unspent. Build ships at ${yards[0]}.` };
  if (idle.length && !selectedFleet) return { text: `${idle.length} fleet(s) idle. N to cycle, or End turn.`, endTurn: true };
  return { text: 'All orders given. End turn.', endTurn: true };
}
