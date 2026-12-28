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
