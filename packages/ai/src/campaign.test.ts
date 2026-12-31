// Balance check: a careful "gather, research, guard home, strike" League bot plays the whole campaign.
// It stands in for a decent human: it should usually win on Recruit but not always, and lose more as the ladder climbs.
import { describe, expect, it } from 'vitest';
import { CHAPTERS, DIFFICULTIES, TECHS } from '@jihad/content';
import { applyCommand, battleOdds, findPath, getSystem, newGame, resolveTurn, unitCost, unitCount, validate, type Command, type GameState } from '@jihad/sim';
import { planMachines } from './index';

const HOME_GUARD = 6; // ships kept at the capital once the machines start raiding

export function leagueBot(s: GameState): Command[] {
  const cmds: Command[] = [];
  const g = () => s;
  const push = (c: Command) => {
    if (validate(s, 'league', c) === null) {
      s = applyCommand(s, 'league', c);
      cmds.push(c);
    }
  };
  for (const t of TECHS) if (validate(s, 'league', { type: 'research', tech: t.id }) === null) {
    push({ type: 'research', tech: t.id });
    break;
  }
  const yards = s.systems.filter((x) => x.owner === 'league' && x.shipyard);
  for (let i = 0; yards.length && g().production.league >= unitCost(s, 'league', 'ballista') && i < 30; i++) push({ type: 'build', systemId: yards[i % yards.length].id, unit: 'ballista' });

  const home = s.capitals.league;
  const raiding = (CHAPTERS[s.chapter]?.ai ?? 'assault') !== 'passive' && CHAPTERS[s.chapter]?.ai !== 'defend';
  const shipsAt = (id: string) => s.fleets.filter((f) => f.owner === 'league' && (f.systemId === id || f.path.at(-1) === id)).reduce((a, f) => a + unitCount(f.units), 0);
  const idle = () => s.fleets.filter((f) => f.owner === 'league' && !f.path.length);

  // Answer visible threats: send the nearest idle fleet that can arrive in time.
  for (const t of s.fleets.filter((f) => f.owner === 'machines' && f.path.length)) {
    const target = t.path.at(-1)!;
    if (getSystem(s, target).owner !== 'league' || shipsAt(target) >= unitCount(t.units)) continue;
    const helper = idle()
      .filter((f) => f.systemId !== target)
      .map((f) => ({ f, p: findPath(s, f.systemId, target) }))
      .filter((x) => x.p && x.p.length <= t.path.length)
      .sort((a, b) => a.p!.length - b.p!.length)[0];
    if (helper) push({ type: 'move', fleetId: helper.f.id, to: target });
  }

  const ch = CHAPTERS[s.chapter];
  const capture = ch?.objectives.find((o) => o.kind === 'capture' && getSystem(s, o.system).owner !== 'league');
  const hold = ch?.objectives.find((o) => o.kind === 'hold');
  for (const f of idle()) {
    // Never strip the capital bare while machines raid.
    if (raiding && f.systemId === home && shipsAt(home) - unitCount(f.units) < HOME_GUARD) continue;
    if (hold?.kind === 'hold') {
      const t = hold.systems.find((id) => shipsAt(id) === 0);
      if (t) push({ type: 'move', fleetId: f.id, to: t });
      continue;
    }
    if (capture?.kind === 'capture') {
      const o = battleOdds(s, 'league', f.units, capture.system) ?? 1;
      if (o >= 0.7) push({ type: 'move', fleetId: f.id, to: capture.system });
      else if (f.systemId !== home) push({ type: 'move', fleetId: f.id, to: home }); // gather and merge
    }
  }
  return cmds;
}

const BOT_TACTICS = ['barrage', 'wall', 'boarding'] as const;
/** Each League fleet takes a tactic, rotating by turn, so Omnius has no single favourite to counter. */
export function botTactics(s: GameState): Command[] {
  return s.fleets
    .filter((f) => f.owner === 'league')
    .map((f, i) => ({ type: 'tactic' as const, fleetId: f.id, tactic: BOT_TACTICS[(s.turn + i) % 3] }));
}

export function playCampaign(seed: number, difficulty: number, maxTurns = 150) {
  let s = newGame(seed, 'serena', { difficulty });
  for (let t = 0; t < maxTurns && !s.winner; t++) {
    for (const c of [...leagueBot(s), ...botTactics(s)]) s = applyCommand(s, 'league', c);
    s = resolveTurn(s).state;
    for (const c of planMachines(s)) s = applyCommand(s, 'machines', c);
  }
  return s;
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const winRate = (difficulty: number) => SEEDS.filter((seed) => playCampaign(seed, difficulty).winner === 'league').length / SEEDS.length;

// Whole campaigns played out: slow on a busy machine, so a generous timeout.
describe('campaign balance', { timeout: 30000 }, () => {
  it('Recruit: the careful bot usually wins, but not always', () => {
    const r = winRate(0);
    expect(r).toBeGreaterThanOrEqual(0.5);
    expect(r).toBeLessThan(1);
  });

  it('the top of the ladder is harder than Recruit', () => {
    expect(winRate(DIFFICULTIES.length - 1)).toBeLessThan(winRate(0));
  });
});

