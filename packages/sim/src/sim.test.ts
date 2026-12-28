import { describe, expect, it } from 'vitest';
import { applyDamage } from './combat';
import { applyCommand, battleOdds, findPath, getSystem, newGame, resolveTurn, type Command, type GameState } from './index';

const hash = (s: GameState) => {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(s)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(16);
};

describe('map', () => {
  it('is deterministic per seed', () => {
    expect(newGame(42)).toEqual(newGame(42));
    expect(newGame(42)).not.toEqual(newGame(43));
  });

  it('has 30 systems, all reachable from Salusa', () => {
    for (const seed of [1, 2, 3, 99, 12345]) {
      const s = newGame(seed);
      expect(s.systems).toHaveLength(30);
      for (const sys of s.systems) expect(findPath(s, 'salusa', sys.id)).not.toBeNull();
    }
  });
});

describe('movement', () => {
  it('moves one hop per turn along the path', () => {
    let s = applyCommand(newGame(7), 'league', { type: 'move', fleetId: 'f1', to: 'corrin' });
    const path = s.fleets[0].path.slice();
    expect(path.at(-1)).toBe('corrin');
    const r = resolveTurn(s);
    expect(r.state.fleets.find((f) => f.id === 'f1')?.systemId).toBe(path[0]);
    expect(r.report.moves).toEqual([{ fleetId: 'f1', from: 'salusa', to: path[0] }]);
  });

  it('rejects moving an enemy fleet', () => {
    expect(() => applyCommand(newGame(7), 'league', { type: 'move', fleetId: 'f3', to: 'salusa' })).toThrow();
  });
});

describe('combat', () => {
  it('a strong fleet destroys a garrison and captures the system', () => {
    const s = newGame(7);
    s.fleets = [{ id: 'f1', owner: 'league', systemId: 'harmonthep', units: { ballista: 10 }, path: [] }];
    const { state, report } = resolveTurn(s);
    expect(getSystem(state, 'harmonthep').owner).toBe('league');
    expect(report.events.some((e) => e.includes('captured Harmonthep'))).toBe(true);
    expect(report.battles).toContain('harmonthep');
    expect(report.captures).toEqual(['harmonthep']);
  });

  it('shields reduce robotic damage', () => {
    const plain = { frigate: 10 };
    const shielded = { frigate: 10 };
    applyDamage(plain, 20, false);
    applyDamage(shielded, 20, true);
    expect(plain.frigate).toBe(5);
    expect(shielded.frigate).toBe(7);
  });
});

describe('economy and victory', () => {
  it('builds a unit at a shipyard next turn', () => {
    let s = applyCommand(newGame(7), 'league', { type: 'build', systemId: 'salusa', unit: 'frigate' });
    expect(s.production.league).toBe(newGame(7).production.league - 4);
    s = resolveTurn(s).state;
    const atSalusa = s.fleets.filter((f) => f.owner === 'league' && f.systemId === 'salusa');
    expect(atSalusa.reduce((a, f) => a + (f.units.frigate ?? 0), 0)).toBe(7);
  });

  it('capturing Corrin ends the war', () => {
    const s = newGame(7);
    s.fleets = [{ id: 'f1', owner: 'league', systemId: 'corrin', units: { ballista: 40 }, path: [] }];
    expect(resolveTurn(s).state.winner).toBe('league');
  });
});

describe('heroes', () => {
  it('apply their starting bonuses', () => {
    expect(newGame(5, 'serena').production.league).toBe(25);
    expect(getSystem(newGame(5, 'serena'), 'salusa').defense).toBe(10);
    const xavier = newGame(5, 'xavier');
    expect(getSystem(xavier, 'ginaz').shipyard).toBe(true);
    expect(xavier.fleets.some((f) => f.systemId === 'ginaz' && f.units.ballista === 3)).toBe(true);
    expect(newGame(5, 'vorian').attackBonus.league).toBeCloseTo(1.15);
    expect(getSystem(newGame(5, 'norma'), 'rossak').industry).toBe(getSystem(newGame(5, 'serena'), 'rossak').industry + 1);
  });
});

describe('campaign', () => {
  it('completes chapter 1 on capturing Harmonthep and pays the reward', () => {
    const s = newGame(7);
    s.fleets = [{ id: 'f1', owner: 'league', systemId: 'harmonthep', units: { ballista: 10 }, path: [] }];
    const before = s.production.league;
    const { state, report } = resolveTurn(s);
    expect(report.chapterComplete).toBe(0);
    expect(state.chapter).toBe(1);
    expect(state.production.league).toBeGreaterThanOrEqual(before + 15);
  });

  it('merges idle fleets in the same system', () => {
    const s = newGame(7);
    s.fleets = [
      { id: 'a', owner: 'league', systemId: 'salusa', units: { frigate: 2 }, path: [] },
      { id: 'b', owner: 'league', systemId: 'salusa', units: { frigate: 3, ballista: 1 }, path: [] },
    ];
    const { state, report } = resolveTurn(s);
    expect(state.fleets).toHaveLength(1);
    expect(state.fleets[0].units).toEqual({ frigate: 5, ballista: 1 });
    expect(report.merged).toEqual([{ from: 'b', into: 'a' }]);
  });
});

describe('odds', () => {
  it('is high for overwhelming force, low for a tiny fleet, null with no enemy', () => {
    const s = newGame(7);
    expect(battleOdds(s, 'league', { ballista: 10 }, 'harmonthep')).toBeGreaterThan(0.9);
    expect(battleOdds(s, 'league', { frigate: 1 }, 'corrin')).toBeLessThan(0.1);
    expect(battleOdds(s, 'league', { frigate: 1 }, 'ginaz')).toBeNull();
  });
});

describe('replay', () => {
  const play = () => {
    const script: Record<number, Command[]> = {
      1: [{ type: 'move', fleetId: 'f1', to: 'corrin' }, { type: 'build', systemId: 'salusa', unit: 'frigate' }],
      3: [{ type: 'move', fleetId: 'f2', to: 'harmonthep' }],
    };
    let s = newGame(2026);
    for (let t = 1; t <= 12; t++) {
      for (const c of script[t] ?? []) s = applyCommand(s, 'league', c);
      s = resolveTurn(s).state;
    }
    return hash(s);
  };

  it('same seed + commands give the same final state', () => {
    expect(play()).toBe(play());
    expect(play()).toMatchSnapshot();
  });
});
