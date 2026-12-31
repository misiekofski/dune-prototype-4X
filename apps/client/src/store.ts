import { planMachines } from '@jihad/ai';
import { HEROES, type HeroId } from '@jihad/content';
import { applyCommand, newGame, resolveTurn, validate, visibleSystems, type Command, type GameState, type TurnReport } from '@jihad/sim';
import { ownedPerks } from './meta';
import { sfx } from './sfx';

export const PLAYER = 'league' as const;
const SAVE_KEY = 'jihad.autosave';

interface Store {
  game: GameState;
  report: TurnReport | null;
  selectedSystem: string | null;
  selectedFleet: string | null;
  message: string | null;
  focusSystem: string | null; // one-shot request for the map camera to pan here
}

const listeners: (() => void)[] = [];
const saved = load();
export const hadSave = saved !== null;
export const store: Store = saved ?? fresh();

export const subscribe = (fn: () => void) => listeners.push(fn);

const sightCache = new WeakMap<GameState, Set<string>>();
/** Worlds the League sees right now (fog of war). Cached per game state: the UI asks often. */
export function sight(g: GameState = store.game): Set<string> {
  let v = sightCache.get(g);
  if (!v) sightCache.set(g, (v = visibleSystems(g)));
  return v;
}

/**
 * Keeps only what the League could have witnessed this turn: things at worlds it saw
 * before or after the turn, plus anything its own fleets did.
 */
function fogReport(report: TurnReport, before: GameState, after: GameState): TurnReport {
  const known = new Set([...sight(before), ...sight(after)]);
  const hidden = before.systems.filter((s) => !known.has(s.id)).map((s) => s.name);
  const shown = before.systems.filter((s) => known.has(s.id)).map((s) => s.name);
  const own = new Set(before.fleets.filter((f) => f.owner === PLAYER).map((f) => f.id));
  return {
    ...report,
    // Titans are news across the stars: their arrival and fall are always reported.
    events: report.events.filter((e) => e.startsWith('Titan ') || !hidden.some((n) => e.includes(n)) || shown.some((n) => e.includes(n))),
    moves: report.moves.filter((m) => own.has(m.fleetId) || known.has(m.from) || known.has(m.to)),
    battles: report.battles.filter((id) => known.has(id)),
    laneBattles: report.laneBattles.filter(([a, b]) => known.has(a) || known.has(b)),
    captures: report.captures.filter((id) => known.has(id)),
    battleLogs: (report.battleLogs ?? []).filter((b) => (typeof b.at === 'string' ? known.has(b.at) : known.has(b.at[0]) || known.has(b.at[1]))),
  };
}

function changed() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ game: store.game, report: store.report }));
  } catch {
    // storage blocked or full: the game still works, it just won't resume
  }
  listeners.forEach((fn) => fn());
}

export function command(cmd: Command) {
  const err = validate(store.game, PLAYER, cmd);
  if (err) {
    store.message = err;
    sfx.error();
  } else {
    store.game = applyCommand(store.game, PLAYER, cmd);
    store.message = null;
    sfx.order();
  }
  changed();
}

/** True while the map animates a turn; End turn waits for it. */
export let busy = false;
export function setBusy(b: boolean) {
  busy = b;
  listeners.forEach((fn) => fn());
}

export function endTurn() {
  if (store.game.winner || busy || store.game.pendingEvent) return;
  const before = store.game;
  const { state, report } = resolveTurn(before);
  store.game = withMachineOrders(state);
  store.report = fogReport(report, before, store.game);
  store.message = null;
  const merged = report.merged.find((m) => m.from === store.selectedFleet);
  if (merged) store.selectedFleet = merged.into;
  const fleet = state.fleets.find((f) => f.id === store.selectedFleet);
  if (fleet) store.selectedSystem = fleet.systemId;
  else store.selectedFleet = null;
  changed();
}

export function select(systemId: string | null, fleetId: string | null = null) {
  store.selectedSystem = systemId;
  store.selectedFleet = fleetId;
  store.message = null;
  changed();
}

export const idleFleets = () => store.game.fleets.filter((f) => f.owner === PLAYER && f.path.length === 0);

/** Cycles through League fleets that have no orders and pans the map to each. */
export function nextIdleFleet() {
  const idle = idleFleets();
  if (!idle.length) return;
  const i = idle.findIndex((f) => f.id === store.selectedFleet);
  const next = idle[(i + 1) % idle.length];
  store.focusSystem = next.systemId;
  sfx.click();
  select(next.systemId, next.id);
}

export function restart(hero: HeroId = store.game.hero, difficulty = store.game.difficulty) {
  Object.assign(store, fresh(hero, difficulty));
  changed();
}

export const hero = () => HEROES.find((h) => h.id === store.game.hero) ?? HEROES[0];

/** Machines plan right after a turn resolves, so their routes are visible a full turn ahead. */
function withMachineOrders(game: GameState): GameState {
  for (const c of planMachines(game)) game = applyCommand(game, 'machines', c);
  return game;
}

function fresh(hero?: HeroId, difficulty = 0): Store {
  const game = withMachineOrders(newGame((Math.random() * 2 ** 32) >>> 0, hero, { difficulty, perks: ownedPerks() }));
  return { game, report: null, selectedSystem: null, selectedFleet: null, message: null, focusSystem: null };
}

function load(): Store | null {
  try {
    const data = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    if (data?.game?.version !== 10) return null; // older saves are dropped
    return { game: data.game, report: data.report ?? null, selectedSystem: null, selectedFleet: null, message: null, focusSystem: null };
  } catch {
    return null;
  }
}
