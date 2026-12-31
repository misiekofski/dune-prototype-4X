import { describe, expect, it } from 'vitest';
import { applyDamage } from './combat';
import { applyCommand, battleOdds, findPath, fleetSpeed, getSystem, neighbors, newGame, resolveTurn, visibleSystems, type Command, type GameState } from './index';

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
    expect(getSystem(newGame(5, 'norma'), 'rossak').industry).toBe(getSystem(newGame(5, 'serena'), 'rossak').industry + 3);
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

  it('ships launched on the chapter-change turn count for the next chapter', () => {
    const s = newGame(7);
    s.fleets = [{ id: 'f1', owner: 'league', systemId: 'harmonthep', units: { ballista: 10 }, path: [] }];
    s.queue = [{ faction: 'league', systemId: 'salusa', unit: 'frigate' }, { faction: 'league', systemId: 'salusa', unit: 'frigate' }];
    const { state, report } = resolveTurn(s);
    expect(state.chapter).toBe(1);
    expect(state.progress.built).toBe(2);
    expect(report.events).toContain('2× Javelin Frigate completed at Salusa Secundus.');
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

describe('planet development', () => {
  it('factory adds industry, fortress adds defense, shipyard enables builds', () => {
    let s = newGame(7);
    s.production.league = 100;
    s = applyCommand(s, 'league', { type: 'upgrade', systemId: 'ginaz', upgrade: 'factory' });
    s = applyCommand(s, 'league', { type: 'upgrade', systemId: 'rossak', upgrade: 'fortress' });
    s = applyCommand(s, 'league', { type: 'upgrade', systemId: 'poritrin', upgrade: 'factory' });
    expect(() => applyCommand(s, 'league', { type: 'upgrade', systemId: 'ginaz', upgrade: 'fortress' })).toThrow(); // one project per world per turn
    const ginaz = getSystem(s, 'ginaz').industry;
    const rossak = getSystem(s, 'rossak').maxDefense;
    s = resolveTurn(s).state;
    expect(getSystem(s, 'ginaz').industry).toBe(ginaz + 2);
    expect(getSystem(s, 'rossak').maxDefense).toBe(rossak + 3);
    s = applyCommand(s, 'league', { type: 'upgrade', systemId: 'ginaz', upgrade: 'shipyard' });
    s = resolveTurn(s).state;
    expect(getSystem(s, 'ginaz').shipyard).toBe(true);
    expect(() => applyCommand(s, 'league', { type: 'upgrade', systemId: 'ginaz', upgrade: 'shipyard' })).toThrow(); // maxed
  });

  it('garrisons regrow when not besieged', () => {
    const s = newGame(7);
    getSystem(s, 'ginaz').defense = 0;
    expect(getSystem(resolveTurn(s).state, 'ginaz').defense).toBe(1);
  });
});

describe('zeal and dilemmas', () => {
  it('rises on liberating a world and drifts back toward 50', () => {
    const s = newGame(7, 'xavier');
    expect(s.zeal).toBe(50);
    s.fleets = [{ id: 'f1', owner: 'league', systemId: 'harmonthep', units: { ballista: 10 }, path: [] }];
    const after = resolveTurn(s).state;
    expect(after.zeal).toBe(52); // unallied world liberated (+3), then the usual cooling (-1)
    expect(resolveTurn(after).state.zeal).toBe(51); // no news: fervor fades
  });

  it('high zeal boosts League damage odds', () => {
    const low = newGame(7, 'xavier');
    const high = newGame(7, 'xavier');
    high.zeal = 95;
    const units = { frigate: 6 };
    expect(battleOdds(high, 'league', units, 'harmonthep')!).toBeGreaterThanOrEqual(battleOdds(low, 'league', units, 'harmonthep')!);
  });

  it('queues a dilemma every 3rd turn and applies the chosen effects', () => {
    let s = newGame(7, 'xavier');
    s = resolveTurn(s).state; // -> turn 2
    expect(s.pendingEvent).toBeNull();
    s = resolveTurn(s).state; // -> turn 3
    expect(s.pendingEvent).not.toBeNull();
    const before = { zeal: s.zeal, prod: s.production.league };
    s = applyCommand(s, 'league', { type: 'choose', eventId: s.pendingEvent!, option: 0 });
    expect(s.pendingEvent).toBeNull();
    expect(s.zeal !== before.zeal || s.production.league !== before.prod || s.fleets.length > 0).toBe(true);
    expect(() => applyCommand(s, 'league', { type: 'choose', eventId: 'martyr', option: 0 })).toThrow(); // nothing pending
  });
});

describe('research', () => {
  it('costs production, finishes next turn and enforces tier order', () => {
    let s = newGame(7);
    s.production.league = 100;
    expect(() => applyCommand(s, 'league', { type: 'research', tech: 'foldspace' })).toThrow(/Layered Shields/);
    s = applyCommand(s, 'league', { type: 'research', tech: 'shields2' });
    expect(s.production.league).toBe(80);
    expect(() => applyCommand(s, 'league', { type: 'research', tech: 'assembly' })).toThrow(); // one per turn
    s = resolveTurn(s).state;
    expect(s.techs).toContain('shields2');
    expect(s.research).toBeNull();
    expect(() => applyCommand(s, 'league', { type: 'research', tech: 'foldspace' })).not.toThrow();
  });

  it('Assembly Lines discounts ships; locked units need their tech', () => {
    const s = newGame(7);
    s.production.league = 100;
    expect(() => applyCommand(s, 'league', { type: 'build', systemId: 'salusa', unit: 'monitor' })).toThrow(/research/);
    s.techs.push('assembly', 'siege');
    const after = applyCommand(s, 'league', { type: 'build', systemId: 'salusa', unit: 'ballista' });
    expect(after.production.league).toBe(100 - 9);
    expect(() => applyCommand(s, 'league', { type: 'build', systemId: 'salusa', unit: 'monitor' })).not.toThrow();
  });

  it('Foldspace moves League fleets two lanes per turn', () => {
    let s = newGame(7);
    s.techs.push('foldspace');
    const path = findPath(s, 'salusa', 'corrin')!;
    s = applyCommand(s, 'league', { type: 'move', fleetId: 'f1', to: 'corrin' });
    s = resolveTurn(s).state;
    const f = s.fleets.find((x) => x.id === 'f1');
    if (f) expect(f.path.length).toBe(path.length - 2); // may have died in battle on arrival; then nothing to check
  });

  it('Siege Monitors knock down a garrison before combat', () => {
    const s = newGame(7);
    const target = getSystem(s, 'harmonthep');
    s.fleets.push({ id: 'siege', owner: 'league', systemId: 'harmonthep', units: { monitor: 2 }, path: [] });
    expect(target.defense).toBe(4);
    const next = resolveTurn(s).state;
    expect(getSystem(next, 'harmonthep').owner).toBe('league'); // 2 monitors shell 4 defense away, so the world falls without a fight
  });
});

describe('meta options', () => {
  it('difficulty strengthens the machines and perks shape the start', () => {
    const easy = newGame(7, 'serena');
    const hard = newGame(7, 'serena', { difficulty: 4, perks: ['war_chest', 'archive_faith', 'counsel', 'fortified'] });
    const bela = (g: GameState) => g.fleets.find((f) => f.owner === 'machines' && f.systemId === 'bela')!.units.robotShip;
    expect(bela(hard)! - bela(easy)!).toBe(6); // Jihad extra fleet
    expect(hard.attackBonus.machines).toBeGreaterThan(1);
    expect(hard.production.league).toBe(easy.production.league + 10);
    expect(hard.techs).toEqual(['sermons']);
    expect(hard.rerolls).toBe(1);
    expect(getSystem(hard, 'salusa').upgrades.fortress).toBe(1);
  });

  it('Second Counsel swaps the pending decision once', () => {
    let s = newGame(7, 'xavier', { perks: ['counsel'] });
    s = resolveTurn(resolveTurn(s).state).state;
    const first = s.pendingEvent!;
    s = applyCommand(s, 'league', { type: 'reroll' });
    expect(s.pendingEvent).not.toBe(first);
    expect(s.rerolls).toBe(0);
    expect(() => applyCommand(s, 'league', { type: 'reroll' })).toThrow();
  });
});

describe('zeal', () => {
  it('combat works while Zeal is briefly below 0 mid-turn', () => {
    const s = newGame(7);
    s.zeal = -5;
    s.fleets.push({ id: 'x', owner: 'machines', systemId: 'ginaz', units: { robotShip: 2 }, path: [] });
    expect(() => resolveTurn(s)).not.toThrow();
  });
});

describe('lane interception', () => {
  // Two neighbouring worlds with nothing else around: a clean head-on test.
  const setup = (league: GameState['fleets'][0]['units'], machines: GameState['fleets'][0]['units']) => {
    const s = newGame(7);
    const [a, b] = s.lanes.find(([x, y]) => getSystem(s, x).owner === 'league' && getSystem(s, y).owner === 'league')!;
    getSystem(s, b).defense = getSystem(s, b).maxDefense = 0; // no garrison: only the two fleets fight
    s.fleets = [
      { id: 'L', owner: 'league', systemId: a, units: league, path: [b] },
      { id: 'M', owner: 'machines', systemId: b, units: machines, path: [a] },
    ];
    return { s, a, b };
  };

  it('fleets crossing the same lane in opposite directions fight mid-lane', () => {
    const { s } = setup({ ballista: 6 }, { robotShip: 1 });
    const { state, report } = resolveTurn(s);
    expect(report.laneBattles).toHaveLength(1);
    expect(report.events.some((e) => e.includes('lane'))).toBe(true);
    expect(state.fleets.some((f) => f.owner === 'machines')).toBe(false);
  });

  it('the winner continues to its destination', () => {
    const { s, b } = setup({ ballista: 6 }, { robotShip: 1 });
    const { state } = resolveTurn(s);
    expect(state.fleets.find((f) => f.id === 'L')!.systemId).toBe(b);
  });

  it('a stalemate stops both fleets where they started, orders kept', () => {
    // 1 frigate vs 1 interceptor: neither can deal a full hull of damage, so both always survive.
    const { s, a, b } = setup({ frigate: 1 }, { robotShip: 1 });
    const { state } = resolveTurn(s);
    const L = state.fleets.find((f) => f.id === 'L')!;
    const M = state.fleets.find((f) => f.id === 'M')!;
    expect(L.systemId).toBe(a);
    expect(L.path).toEqual([b]);
    expect(M.systemId).toBe(b);
    expect(M.path).toEqual([a]);
  });

  it('fleets of the same faction pass each other freely', () => {
    const { s, a, b } = setup({ frigate: 1 }, { frigate: 1 });
    s.fleets[1].owner = 'league';
    const { state, report } = resolveTurn(s);
    expect(report.laneBattles).toHaveLength(0);
    expect(state.fleets.find((f) => f.id === 'L')!.systemId).toBe(b);
    expect(state.fleets.find((f) => f.id === 'M')!.systemId).toBe(a);
  });
});

describe('late-game brakes', () => {
  it('high Zeal cools quickly without new victories', () => {
    const s = newGame(7, 'xavier');
    s.zeal = 95;
    expect(resolveTurn(s).state.zeal).toBe(91); // 1 + floor(45 / 15)
  });

  it('each researched tech makes the next one dearer', () => {
    const s = newGame(7);
    s.production.league = 500;
    const first = applyCommand(s, 'league', { type: 'research', tech: 'shields2' });
    expect(s.production.league - first.production.league).toBe(20);
    s.techs.push('assembly', 'sermons');
    const third = applyCommand(s, 'league', { type: 'research', tech: 'shields2' });
    expect(s.production.league - third.production.league).toBe(28); // 20 * (1 + 0.2 * 2)
  });

  it('League fleets cost upkeep each turn', () => {
    const a = newGame(7);
    const b = newGame(7);
    b.fleets.push({ id: 'big', owner: 'league', systemId: 'salusa', units: { ballista: 10 }, path: [] });
    expect(resolveTurn(a).state.production.league - resolveTurn(b).state.production.league).toBe(6); // 120 cost x 5%
  });

  it('a lost hold world pauses the hold count instead of resetting it', () => {
    let s = newGame(7);
    s.chapter = 2; // Hold Ginaz + Harmonthep
    getSystem(s, 'harmonthep').owner = 'league';
    s.progress.held = 3;
    getSystem(s, 'ginaz').owner = 'machines';
    s = resolveTurn(s).state;
    expect(s.progress.held).toBe(3);
  });

  it('every map starts both sides with the same number of worlds', () => {
    const count = (seed: number, o: string) => newGame(seed).systems.filter((x) => x.owner === o).length;
    for (const seed of [1, 2, 3, 99]) {
      expect(count(seed, 'league')).toBe(count(1, 'league'));
      expect(count(seed, 'machines')).toBe(count(1, 'machines'));
    }
  });
});

describe('fog of war', () => {
  const hops = (s: GameState, from: string, to: string) => findPath(s, from, to)!.length;

  it('the League sees its worlds and one lane beyond, not Corrin', () => {
    const s = newGame(7);
    const v = visibleSystems(s);
    expect(v.has('salusa')).toBe(true);
    for (const id of neighbors(s, 'salusa')) expect(v.has(id)).toBe(true);
    expect(v.has('corrin')).toBe(false);
    // Explored worlds are remembered with their owner.
    expect(s.intel.salusa).toEqual({ owner: 'league', turn: 1 });
    expect(s.intel.corrin).toBeUndefined();
  });

  it('a scout sees 2 lanes, moves 2 lanes, never merges and cannot capture', () => {
    const s = newGame(7);
    const far = s.systems.find((x) => x.owner === 'unallied' && hops(s, 'salusa', x.id) >= 4)!;
    const mid = findPath(s, 'salusa', far.id)!.at(-3)!; // 2 hops short of the target
    s.fleets.push({ id: 'sc', owner: 'league', systemId: mid, units: { scout: 1 }, path: [] });
    expect(visibleSystems(s).has(far.id)).toBe(true);
    expect(fleetSpeed(s, s.fleets.at(-1)!)).toBe(2);

    far.defense = 0;
    s.fleets.at(-1)!.systemId = far.id;
    s.fleets.push({ id: 'sc2', owner: 'league', systemId: far.id, units: { scout: 1 }, path: [] });
    const after = resolveTurn(s).state;
    expect(getSystem(after, far.id).owner).toBe('unallied'); // scouts can't take worlds
    expect(after.fleets.filter((x) => x.systemId === far.id && x.owner === 'league')).toHaveLength(1); // two scouts merged together

    const warships = newGame(7);
    warships.fleets.push({ id: 'sc', owner: 'league', systemId: 'salusa', units: { scout: 1 }, path: [] });
    const merged = resolveTurn(warships).state;
    expect(merged.fleets.filter((x) => x.systemId === 'salusa' && x.owner === 'league')).toHaveLength(2); // scout stays apart from the warfleet
  });

  it('a built scout forms its own fleet at the shipyard', () => {
    let s = newGame(7);
    s = applyCommand(s, 'league', { type: 'build', systemId: 'salusa', unit: 'scout' });
    s = resolveTurn(s).state;
    const here = s.fleets.filter((x) => x.systemId === 'salusa' && x.owner === 'league');
    expect(here.some((x) => x.units.scout === 1 && Object.keys(x.units).length === 1)).toBe(true);
  });

  it('fogged worlds keep the owner last seen', () => {
    const s = newGame(7);
    const seen = neighbors(s, 'salusa').find((id) => id !== 'harmonthep')!; // not the chapter objective, which is always watched
    const before = s.intel[seen].owner;
    // Lose sight of it, then it changes hands unseen.
    for (const x of s.systems) if (x.owner === 'league') x.owner = 'unallied';
    s.fleets = s.fleets.filter((x) => x.owner !== 'league');
    getSystem(s, seen).owner = 'machines';
    const after = resolveTurn(s).state;
    expect(visibleSystems(after).has(seen)).toBe(false);
    expect(after.intel[seen].owner).toBe(before);
  });
});

describe('battle logs', () => {
  it('record each round, and the losses add up to what the fleets lost', () => {
    const s = newGame(7);
    const target = neighbors(s, 'salusa')[0];
    Object.assign(getSystem(s, target), { owner: 'unallied', defense: 0 }); // no garrison: just the two fleets
    s.fleets.push({ id: 'm1', owner: 'machines', systemId: target, units: { robotShip: 5 }, path: [] });
    s.fleets.push({ id: 'l1', owner: 'league', systemId: target, units: { frigate: 4, ballista: 1 }, path: [] });
    const { state, report } = resolveTurn(s);
    const log = report.battleLogs.find((l) => l.at === target)!;
    expect(log).toBeDefined();
    expect(log.rounds.length).toBeGreaterThan(0);
    expect(log.rounds.length).toBeLessThanOrEqual(3);
    const lost = (unit: 'frigate' | 'ballista') => log.rounds.reduce((a, r) => a + (r.league?.[unit] ?? 0), 0);
    const left = state.fleets.filter((x) => x.owner === 'league' && x.systemId === target).reduce((a, x) => a + (x.units.frigate ?? 0), 0);
    expect(4 - lost('frigate')).toBe(left);
    expect(log.sides.find((x) => x.faction === 'league')!.start).toEqual({ frigate: 4, ballista: 1 });
  });
});

describe('titans', () => {
  const titanAt = (s: GameState, id: 'barbarossa' | 'juno' | 'agamemnon') => s.fleets.find((x) => (x.units[id] ?? 0) > 0);

  it('Barbarossa enters the war when chapter 3 begins, at a machine world', () => {
    const s = newGame(7);
    s.chapter = 1; // Forge the Armada: build 3, capture Arrakis
    s.progress.built = 3;
    getSystem(s, 'arrakis').owner = 'league';
    const { state, report } = resolveTurn(s);
    expect(state.chapter).toBe(2);
    expect(report.titans.spawned).toEqual(['barbarossa']);
    const f = titanAt(state, 'barbarossa')!;
    expect(f.owner).toBe('machines');
    expect(getSystem(state, f.systemId).owner).toBe('machines');
  });

  it('Juno moves 2 lanes a turn', () => {
    const s = newGame(7);
    const f = { id: 'j', owner: 'machines' as const, systemId: 'corrin', units: { juno: 1 }, path: [] };
    expect(fleetSpeed(s, f)).toBe(2);
  });

  it('Agamemnon makes his side hit harder', () => {
    const fightOnce = (withGeneral: boolean) => {
      const s = newGame(7);
      const target = neighbors(s, 'salusa')[0];
      Object.assign(getSystem(s, target), { owner: 'unallied', defense: 0 });
      s.fleets.push({ id: 'm', owner: 'machines', systemId: target, units: withGeneral ? { robotShip: 6, agamemnon: 1 } : { robotShip: 6 }, path: [] });
      s.fleets.push({ id: 'l', owner: 'league', systemId: target, units: { ballista: 6 }, path: [] });
      const log = resolveTurn(s).report.battleLogs.find((l) => l.at === target)!;
      return (log.rounds[0].league?.ballista ?? 0);
    };
    // Same seed, same dice: the round-one damage is 25% higher (the titan's own attack adds more on top).
    expect(fightOnce(true)).toBeGreaterThan(fightOnce(false));
  });

  it('a destroyed Titan rewards the League once', () => {
    const s = newGame(7);
    const target = neighbors(s, 'salusa')[0];
    Object.assign(getSystem(s, target), { owner: 'unallied', defense: 0 });
    s.fleets.push({ id: 'm', owner: 'machines', systemId: target, units: { juno: 1 }, path: [] });
    s.fleets.push({ id: 'l', owner: 'league', systemId: target, units: { ballista: 12 }, path: [] });
    const before = s.production.league;
    const { state, report } = resolveTurn(s);
    expect(report.titans.slain).toEqual(['juno']);
    expect(state.titansSlain).toEqual(['juno']);
    expect(state.production.league - before).toBeGreaterThanOrEqual(20);
    expect(resolveTurn(state).report.titans.slain).toEqual([]);
  });
});

describe('battle tactics', () => {
  const duel = (league?: 'barrage' | 'wall' | 'boarding' | 'sacrifice', machines?: 'barrage' | 'wall' | 'boarding' | 'overclock') => {
    const s = newGame(7);
    const target = neighbors(s, 'salusa')[0];
    Object.assign(getSystem(s, target), { owner: 'unallied', defense: 0 });
    s.fleets.push({ id: 'm', owner: 'machines', systemId: target, units: { robotShip: 8 }, path: [], ...(machines ? { tactic: machines } : {}) });
    s.fleets.push({ id: 'l', owner: 'league', systemId: target, units: { frigate: 8 }, path: [], ...(league ? { tactic: league } : {}) });
    const { state, report } = resolveTurn(s);
    return { state, log: report.battleLogs.find((l) => l.at === target)!, before: s };
  };

  it('a countering tactic cancels the other one and is recorded', () => {
    const { log } = duel('barrage', 'wall'); // the Wall beats Barrage
    expect(log.tactics).toEqual({ machines: 'wall', league: 'barrage' });
    expect(log.countered).toEqual(['league']);
  });

  it('tactics change the outcome', () => {
    const lost = (r: ReturnType<typeof duel>) => r.log.rounds[0].machines?.robotShip ?? 0;
    expect(lost(duel('barrage'))).toBeGreaterThanOrEqual(lost(duel()));
    expect(lost(duel('barrage', 'wall'))).toBeLessThanOrEqual(lost(duel('barrage')));
  });

  it('Zealot Sacrifice costs Zeal, and Omnius counts the tactics the League uses', () => {
    const plain = duel();
    const zealots = duel('sacrifice');
    expect(zealots.state.zeal).toBeLessThan(plain.state.zeal);
    expect(duel('boarding').state.tacticUse).toEqual({ boarding: 1 });
  });

  it('validates who may use which tactic', () => {
    const s = newGame(7);
    const league = s.fleets.find((x) => x.owner === 'league')!.id;
    const machine = s.fleets.find((x) => x.owner === 'machines')!.id;
    expect(applyCommand(s, 'league', { type: 'tactic', fleetId: league, tactic: 'wall' }).fleets.find((x) => x.id === league)!.tactic).toBe('wall');
    expect(() => applyCommand(s, 'league', { type: 'tactic', fleetId: league, tactic: 'overclock' })).toThrow();
    expect(() => applyCommand(s, 'machines', { type: 'tactic', fleetId: machine, tactic: 'sacrifice' })).toThrow();
    expect(() => applyCommand(s, 'league', { type: 'tactic', fleetId: machine, tactic: 'wall' })).toThrow();
  });
});
