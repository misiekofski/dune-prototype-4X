import { CHAPTERS, TACTICS, UNITS, type FactionId, type Objective, type TacticId } from '@jihad/content';
import { battleOdds, findPath, unitCount, validate, type Command, type Fleet, type GameState, type StarSystem } from '@jihad/sim';

const ME: FactionId = 'machines';
const CAPITAL_GUARD = 12; // fleets at Corrin wait until this big
const STRIKE_ODDS = 0.6; // attack only when the Monte Carlo odds are at least this
const DEFEND_ODDS = 0.5; // reinforce a threatened world when the merged stack would hold
const MAX_HOPS = 6; // ignore targets further away than this
const MAX_CANDIDATES = 6; // odds are expensive: only simulate the most valuable targets
const COUNTER_RATIO = 2; // last stand: all-out assault on Salusa once Omnius has this many times the League's ships
const COUNTER_MIN = 40; // ... and at least this many ships

/**
 * Machine orders for the coming turn. The client calls this right after a turn resolves,
 * so the player sees every machine route one turn before it moves.
 * Aggression follows the current chapter: passive -> defend -> raid -> assault.
 *
 * Plan each turn:
 * 1. Build everything at the shipyard nearest the League, so new ships join one stack.
 * 2. Reinforce machine worlds a League fleet is about to hit (all modes but passive).
 * 3. raid/assault: every idle fleet strikes the most valuable target it can beat,
 *    preferring League worlds left without a fleet (the capital above all).
 * 4. Fleets that cannot win anything gather at the staging world and merge.
 */
export function planMachines(s: GameState): Command[] {
  const mode = CHAPTERS[s.chapter]?.ai ?? 'assault';
  if (mode === 'passive' || s.winner) return [];
  const cmds: Command[] = [];
  const staging = stagingWorld(s);

  const yards = s.systems.filter((x) => x.owner === ME && x.shipyard);
  const yard = yards.sort((a, b) => hops(s, a.id, staging?.id ?? a.id) - hops(s, b.id, staging?.id ?? b.id))[0];
  let budget = s.production[ME];
  while (yard && budget >= UNITS.robotShip.cost) {
    const unit = budget >= UNITS.warship.cost + UNITS.robotShip.cost ? 'warship' : 'robotShip';
    cmds.push({ type: 'build', systemId: yard.id, unit });
    budget -= UNITS[unit].cost;
  }

  const idle = s.fleets.filter((f) => f.owner === ME && !f.path.length);
  const used = new Set<string>();
  const order = (f: Fleet, to: string) => {
    if (f.systemId === to) return;
    cmds.push({ type: 'move', fleetId: f.id, to });
    used.add(f.id);
  };

  // 2. Defense: League fleets heading for a machine world within 2 turns.
  for (const attacker of s.fleets.filter((f) => f.owner === 'league' && f.path.length && f.path.length <= 2)) {
    const target = s.systems.find((x) => x.id === attacker.path.at(-1));
    if (!target || target.owner !== ME) continue;
    const helpers = idle.filter((f) => !used.has(f.id) && f.systemId !== target.id && hops(s, f.systemId, target.id) <= attacker.path.length);
    if (!helpers.length) continue;
    const here = s.fleets.filter((f) => f.owner === ME && f.systemId === target.id);
    const merged = mergeUnits([...here, ...helpers]);
    // Odds of the incoming fleet against the merged defense, from the League side: low = we hold.
    const probe: GameState = { ...s, fleets: [...s.fleets.filter((f) => f.systemId !== target.id && !helpers.includes(f)), { id: '__def', owner: ME, systemId: target.id, units: merged, path: [] }] };
    const theirOdds = battleOdds(probe, 'league', attacker.units, target.id) ?? 0;
    if (1 - theirOdds >= DEFEND_ODDS) for (const f of helpers) order(f, target.id);
  }
  if (mode === 'defend') return legal(s, cmds);

  // 3. Strikes.
  const lastStand = s.chapter === CHAPTERS.length - 1;
  const ships = (o: FactionId) => s.fleets.filter((f) => f.owner === o).reduce((a, f) => a + unitCount(f.units), 0);
  // Without this the last chapter can stall forever: Omnius hoards at Corrin, the League can't afford to grow.
  const counterattack = lastStand && ships(ME) >= COUNTER_MIN && ships(ME) >= COUNTER_RATIO * ships('league');
  for (const f of idle) {
    if (used.has(f.id)) continue;
    if (counterattack) {
      order(f, s.capitals.league);
      continue;
    }
    const atCapital = f.systemId === s.capitals.machines;
    if (atCapital && (lastStand || unitCount(f.units) < CAPITAL_GUARD)) continue; // Omnius keeps its guard home
    const best = bestTarget(s, f, mode);
    // Last stand: every fleet falls back to defend Corrin, unless it can take the League capital.
    if (lastStand && !atCapital) order(f, best === s.capitals.league ? best : s.capitals.machines);
    else if (best) order(f, best);
    else if (staging && !atCapital) order(f, staging.id); // too weak alone: gather and merge
  }

  cmds.push(...chooseTactics(s));
  return legal(s, cmds);
}

const CORE: TacticId[] = ['barrage', 'wall', 'boarding'];
const ADAPT = 6; // in 10: how often Omnius counters the League's favourite tactic

/**
 * Omnius adapts: most fleets pick the counter to the tactic the League has used most so far,
 * the rest mix it up (and sometimes Overclock), so the League can't just counter the counter.
 */
function chooseTactics(s: GameState): Command[] {
  const favourite = (Object.entries(s.tacticUse) as [TacticId, number][]).sort((a, b) => b[1] - a[1])[0]?.[0];
  const counter = favourite && TACTICS.find((t) => t.counters === favourite)?.id;
  return s.fleets
    .filter((f) => f.owner === ME)
    .flatMap((f) => {
      const roll = ([...f.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) + s.turn * 7) % 10; // deterministic per fleet and turn
      const want: TacticId = counter && roll < ADAPT ? counter : roll < 9 ? CORE[roll % 3] : 'overclock';
      return f.tactic === want ? [] : [{ type: 'tactic' as const, fleetId: f.id, tactic: want }];
    });
}

const legal = (s: GameState, cmds: Command[]) => cmds.filter((c) => validate(s, ME, c) === null);
const hops = (s: GameState, a: string, b: string) => (a === b ? 0 : (findPath(s, a, b)?.length ?? 99));

function mergeUnits(fleets: Fleet[]) {
  const u: Fleet['units'] = {};
  for (const f of fleets) for (const [id, n] of Object.entries(f.units)) u[id as keyof typeof u] = (u[id as keyof typeof u] ?? 0) + (n ?? 0);
  return u;
}

/** The machine world closest to the League capital: where idle fleets mass before striking. */
function stagingWorld(s: GameState): StarSystem | undefined {
  return s.systems
    .filter((x) => x.owner === ME && x.id !== s.capitals.machines)
    .sort((a, b) => hops(s, a.id, s.capitals.league) - hops(s, b.id, s.capitals.league))[0];
}

const objectiveWorlds = (o: Objective) => (o.kind === 'capture' ? [o.system] : o.kind === 'hold' ? o.systems : []);

/** How much Omnius wants a world. League worlds count most; an empty capital is a war-winner. */
function value(s: GameState, t: StarSystem): number {
  const guarded = s.fleets.some((f) => f.owner === 'league' && (f.systemId === t.id || f.path.at(-1) === t.id));
  const objectives = CHAPTERS[s.chapter]?.objectives.flatMap(objectiveWorlds) ?? [];
  let v = 2 + t.industry * 0.5;
  if (t.owner === 'league') v += 3;
  if (t.id === s.capitals.league) v += 12;
  if (t.shipyard) v += 3;
  if (objectives.includes(t.id)) v += 4; // break the player's chapter goal
  if (!guarded) v += 3;
  return v;
}

function bestTarget(s: GameState, f: Fleet, mode: string): string | null {
  const size = unitCount(f.units);
  const candidates = s.systems
    .filter((t) => t.owner !== ME && (mode !== 'raid' || t.owner === 'league'))
    .map((t) => ({ t, d: hops(s, f.systemId, t.id) }))
    .filter(({ t, d }) => d <= MAX_HOPS && (d < 99) && rough(s, t) < size * 2.5) // cheap filter before the simulation
    .map((c) => ({ ...c, score: value(s, c.t) / (1 + c.d * 0.6) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CANDIDATES);
  for (const c of candidates) {
    // Count League fleets already on their way there as defenders too.
    const incoming = s.fleets.filter((x) => x.owner === 'league' && x.path.at(-1) === c.t.id && x.systemId !== c.t.id);
    const probe: GameState = incoming.length ? { ...s, fleets: s.fleets.map((x) => (incoming.includes(x) ? { ...x, systemId: c.t.id } : x)) } : s;
    const odds = battleOdds(probe, ME, f.units, c.t.id) ?? 1;
    if (odds >= STRIKE_ODDS) return c.t.id;
  }
  return null;
}

/** Rough defender strength (ships + garrison) for the pre-filter. */
function rough(s: GameState, t: StarSystem): number {
  const ships = s.fleets.filter((f) => f.owner !== ME && (f.systemId === t.id || f.path.at(-1) === t.id)).reduce((a, f) => a + unitCount(f.units), 0);
  return ships + t.defense / 3;
}
