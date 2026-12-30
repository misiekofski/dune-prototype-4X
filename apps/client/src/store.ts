import { planMachines } from '@jihad/ai';
import { HEROES, type HeroId } from '@jihad/content';
import { applyCommand, newGame, resolveTurn, validate, type Command, type GameState, type TurnReport } from '@jihad/sim';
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
  const { state, report } = resolveTurn(store.game);
  store.game = withMachineOrders(state);
  store.report = report;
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
    if (data?.game?.version !== 7) return null; // older saves are dropped
    return { game: data.game, report: data.report ?? null, selectedSystem: null, selectedFleet: null, message: null, focusSystem: null };
  } catch {
    return null;
  }
}
