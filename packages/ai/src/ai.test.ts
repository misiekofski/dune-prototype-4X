import { describe, expect, it } from 'vitest';
import { applyCommand, newGame, resolveTurn, type GameState } from '@jihad/sim';
import { planMachines } from './index';

const run = (s: GameState, turns: number) => {
  let moved = false;
  for (let t = 0; t < turns && !s.winner; t++) {
    for (const c of planMachines(s)) {
      s = applyCommand(s, 'machines', c); // throws if illegal
      if (c.type === 'move') moved = true;
    }
    s = resolveTurn(s).state;
  }
  return { s, moved };
};

describe('machine AI', () => {
  it('stays passive in chapter 1', () => {
    expect(planMachines(newGame(11))).toEqual([]);
  });

  it('defends without moving in chapter 2', () => {
    const s = newGame(11);
    s.chapter = 1;
    expect(run(s, 10).moved).toBe(false);
  });

  it('issues only legal commands and attacks in assault mode', () => {
    const s = newGame(11);
    s.chapter = 4;
    expect(run(s, 30).moved).toBe(true);
  });
});

describe('last stand', () => {
  const finalChapter = (machineShips: number) => {
    const s = newGame(7);
    s.chapter = 5; // Corrin
    s.fleets = s.fleets.filter((f) => f.owner === 'league');
    s.fleets.push({ id: 'hoard', owner: 'machines', systemId: 'corrin', units: { robotShip: machineShips }, path: [] });
    return s;
  };
  const leagueShips = (s: GameState) => s.fleets.filter((f) => f.owner === 'league').reduce((a, f) => a + Object.values(f.units).reduce((b, n) => b + (n ?? 0), 0), 0);

  it('Omnius holds Corrin while the League is a match', () => {
    const s = finalChapter(40);
    s.fleets.push({ id: 'army', owner: 'league', systemId: 'salusa', units: { frigate: 30 }, path: [] }); // League now has over half Omnius's count
    expect(planMachines(s).some((c) => c.type === 'move' && c.fleetId === 'hoard')).toBe(false);
  });

  it('Omnius counterattacks Salusa once its hoard dwarfs the League fleet', () => {
    const s = finalChapter(Math.max(40, 2 * leagueShips(newGame(7))));
    expect(planMachines(s)).toContainEqual({ type: 'move', fleetId: 'hoard', to: 'salusa' });
  });
});

describe('tactics', () => {
  it('Omnius mostly counters the tactic the League uses most', () => {
    const s = newGame(7);
    s.chapter = 3; // raiding
    for (let i = 0; i < 20; i++) s.fleets.push({ id: `m${i}`, owner: 'machines', systemId: 'corrin', units: { robotShip: 1 }, path: [] });
    s.tacticUse = { boarding: 9, wall: 2 };
    const picks = planMachines(s).filter((c) => c.type === 'tactic').map((c) => (c.type === 'tactic' ? c.tactic : null));
    const barrage = picks.filter((t) => t === 'barrage').length; // Barrage beats Boarding
    expect(barrage / picks.length).toBeGreaterThan(0.5);
  });
});
