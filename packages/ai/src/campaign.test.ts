// Balance check: a simple "gather, then strike" League bot should be able to finish the campaign.
import { describe, expect, it } from 'vitest';
import { CHAPTERS, UNITS } from '@jihad/content';
import { applyCommand, battleOdds, getSystem, newGame, resolveTurn, validate, type Command, type GameState } from '@jihad/sim';
import { planMachines } from './index';

function leagueBot(s: GameState): Command[] {
  const cmds: Command[] = [];
  const ch = CHAPTERS[s.chapter];
  let budget = s.production.league;
  const yards = s.systems.filter((x) => x.owner === 'league' && x.shipyard);
  for (let i = 0; yards.length && budget >= UNITS.ballista.cost; i++) {
    cmds.push({ type: 'build', systemId: yards[i % yards.length].id, unit: 'ballista' });
    budget -= UNITS.ballista.cost;
  }
  const idle = s.fleets.filter((f) => f.owner === 'league' && !f.path.length);
  const capture = ch?.objectives.find((o) => o.kind === 'capture' && getSystem(s, o.system).owner !== 'league');
  const hold = ch?.objectives.find((o) => o.kind === 'hold');
  const rally = s.capitals.league;
  for (const f of idle) {
    if (hold?.kind === 'hold') {
      const target = hold.systems.find((id) => !s.fleets.some((x) => x.owner === 'league' && (x.systemId === id || x.path.at(-1) === id)));
      if (target) cmds.push({ type: 'move', fleetId: f.id, to: target });
      continue;
    }
    if (capture?.kind === 'capture') {
      const odds = battleOdds(s, 'league', f.units, capture.system) ?? 1;
      if (odds >= 0.7) cmds.push({ type: 'move', fleetId: f.id, to: capture.system });
      else if (f.systemId !== rally) cmds.push({ type: 'move', fleetId: f.id, to: rally }); // gather and merge
    }
  }
  return cmds.filter((c) => validate(s, 'league', c) === null);
}

describe('campaign balance', () => {
  it('the gather-and-strike bot finishes the campaign within 150 turns for most seeds', () => {
    const results = [1, 2, 3, 4, 5].map((seed) => {
      let s = newGame(seed);
      for (let t = 0; t < 150 && !s.winner; t++) {
        for (const c of leagueBot(s)) s = applyCommand(s, 'league', c);
        s = resolveTurn(s).state;
        for (const c of planMachines(s)) s = applyCommand(s, 'machines', c);
      }
      return { seed, winner: s.winner, chapter: s.chapter, turn: s.turn };
    });
    console.log(results);
    expect(results.filter((r) => r.winner === 'league').length).toBeGreaterThanOrEqual(3);
  });
});
