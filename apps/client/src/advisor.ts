// The hero-advisor: reads the game state and says, in one sentence, what to do next.
import { CHAPTERS, UNITS, type Objective } from '@jihad/content';
import { battleOdds, findPath, objectiveDone, unitCount, upgradeCost, type Fleet, type GameState } from '@jihad/sim';
import { PLAYER } from './store';

export interface Advice {
  text: string;
  endTurn?: boolean; // nothing urgent left: pulse the End turn button
}

export interface Threat {
  fleetId: string;
  target: string;
  turns: number;
  size: number;
}

const nameOf = (g: GameState, id: string) => g.systems.find((s) => s.id === id)?.name ?? id;
const pct = (p: number) => `${Math.round(p * 100)}%`;
const turnsText = (n: number) => `${n} turn${n === 1 ? '' : 's'}`;
const leagueShipsAt = (g: GameState, id: string) =>
  g.fleets.filter((f) => f.owner === PLAYER && f.systemId === id).reduce((a, f) => a + unitCount(f.units), 0);

/** Machine fleets on their way to a League world. */
export function threats(g: GameState): Threat[] {
  return g.fleets
    .filter((f) => f.owner === 'machines' && f.path.length)
    .map((f) => ({ fleetId: f.id, target: f.path.at(-1)!, turns: f.path.length, size: unitCount(f.units) }))
    .filter((t) => g.systems.find((s) => s.id === t.target)?.owner === PLAYER)
    .sort((a, b) => a.turns - b.turns);
}

export function objectiveLine(g: GameState, o: Objective): { text: string; done: boolean } {
  const done = objectiveDone(g, o);
  if (o.kind === 'capture') return { text: `Capture ${nameOf(g, o.system)}`, done };
  if (o.kind === 'hold') return { text: `Hold ${o.systems.map((id) => nameOf(g, id)).join(' and ')} for ${o.turns} turns (${g.progress.held}/${o.turns})`, done };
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
    return { ...a, text: `${a.text} We also have ${g.production.league} production idle: build ships at ${yard.name} first.` };
  }
  return a;
}

function adviseCore(g: GameState, selectedFleet: string | null): Advice {
  if (g.winner) return { text: g.winner === PLAYER ? 'We have won. Humanity is free.' : 'All is lost.' };
  if (g.pendingEvent) return { text: 'A decision awaits our answer. Choose before we end the turn.' };
  const ch = CHAPTERS[g.chapter];
  const idle = g.fleets.filter((f) => f.owner === PLAYER && !f.path.length);
  const yards = g.systems.filter((s) => s.owner === PLAYER && s.shipyard).map((s) => s.name);

  // 1. Danger first: an attack we are not ready for.
  for (const t of threats(g)) {
    const here = leagueShipsAt(g, t.target);
    const coming = g.fleets.some((f) => f.owner === PLAYER && f.path.at(-1) === t.target);
    if (t.turns <= 2 && here < t.size && !coming) {
      const sys = g.systems.find((s) => s.id === t.target)!;
      const fortCost = upgradeCost(sys, 'fortress');
      const canFortify = fortCost !== null && g.production.league >= fortCost && !g.projects.some((p) => p.systemId === sys.id);
      return {
        text: `Warning: ${t.size} machine ships will hit ${sys.name} in ${turnsText(t.turns)}. ${here ? `Only ${here} of our ships are there.` : 'It is undefended!'} Send a fleet there${canFortify ? `, or build a Shield Fortress on ${sys.name} (+3 defense)` : ''}.`,
      };
    }
  }

  if (!ch) return { text: 'Finish the war: capture Corrin.' };
  const pending = ch.objectives.filter((o) => !objectiveDone(g, o));

  // 2. The current objective.
  for (const o of pending) {
    if (o.kind === 'capture') {
      const target = nameOf(g, o.system);
      const enRoute = g.fleets.find((f) => f.owner === PLAYER && f.path.at(-1) === o.system);
      if (enRoute) return { text: `Our fleet is on its way to ${target}, arriving in ${turnsText(enRoute.path.length)}. Press End turn.`, endTurn: true };

      const guarding = new Set(threats(g).filter((t) => t.turns <= 2).map((t) => t.target));
      const options = idle
        .filter((f) => !guarding.has(f.systemId)) // never pull a fleet off a world about to be hit
        .map((f) => ({ f, odds: cachedOdds(g, f, o.system) ?? 1, path: findPath(g, f.systemId, o.system) }))
        .filter((x) => x.path)
        .sort((a, b) => b.odds - a.odds || a.path!.length - b.path!.length);
      const best = options[0];
      if (g.chapter === 0) {
        if (!selectedFleet) return { text: `Click your ships beside Salusa Secundus to give them orders (or press N).` };
        return { text: `Orders mode: now click ${target} to send the fleet. Win chance: ${pct(best?.odds ?? 0)}. Then press End turn.` };
      }
      if (best && best.odds >= 0.6) {
        return { text: `Send the fleet at ${nameOf(g, best.f.systemId)} to ${target}: ${turnsText(best.path!.length)}, ${pct(best.odds)} win chance.` };
      }
      return {
        text: `${target} is too strong for any single fleet (best chance ${pct(best?.odds ?? 0)}). Build ships at ${yards.join(' or ') || 'a shipyard'} and gather fleets in one system: idle fleets there merge into one.`,
      };
    }
    if (o.kind === 'build') {
      const queued = g.queue.filter((b) => b.faction === PLAYER).length;
      if (g.progress.built + queued >= o.count) continue; // enough queued: advise on the next objective
      if (g.production.league >= UNITS.frigate.cost && yards.length) {
        return { text: `Click a shipyard world (${yards.join(', ')}) and build ships. You have ${g.production.league} production.` };
      }
    }
    if (o.kind === 'hold') {
      const weak = o.systems.find((id) => leagueShipsAt(g, id) === 0);
      if (weak) return { text: `Station a fleet at ${nameOf(g, weak)}. We must hold it for ${o.turns} turns while the machines raid.` };
      return { text: `Both worlds are guarded. Press End turn and watch for red routes: they show where the machines will strike.`, endTurn: true };
    }
  }

  // 3. Nothing urgent: grow the economy, then the fleet.
  const factorySite = g.systems
    .filter((s) => s.owner === PLAYER && !g.projects.some((p) => p.systemId === s.id))
    .map((s) => ({ s, cost: upgradeCost(s, 'factory') }))
    .filter((x) => x.cost !== null && x.cost <= g.production.league)
    .sort((a, b) => a.cost! - b.cost! || b.s.industry - a.s.industry)[0];
  if (factorySite && g.turn % 2 === 0) {
    return { text: `Invest in ${factorySite.s.name}: an Industrial Complex (${factorySite.cost} production) adds +2 industry every turn. Click the world to develop it.` };
  }
  if (g.production.league >= UNITS.ballista.cost && yards.length) return { text: `We have ${g.production.league} production. Build ships at ${yards[0]} before the next fight.` };
  if (idle.length && !selectedFleet) return { text: `${idle.length} fleet(s) have no orders. Press N to cycle through them, or End turn to wait.`, endTurn: true };
  return { text: 'All orders given. Press End turn.', endTurn: true };
}
