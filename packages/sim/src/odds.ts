import type { FactionId } from '@jihad/content';
import { resolveCombat, unitCount } from './combat';
import type { GameState, Units } from './types';

const TRIALS = 40;
const SIEGE_TURNS = 3;

/**
 * Chance (0..1) that `units` attacking `systemId` wipe out everything hostile there within 3 turns,
 * against the defenders present right now. null when nothing hostile is there.
 * Monte Carlo over the real combat code, so it always matches the rules.
 */
export function battleOdds(s: GameState, faction: FactionId, units: Units, systemId: string): number | null {
  const sys = s.systems.find((x) => x.id === systemId);
  if (!sys) return null;
  const hostileGarrison = sys.owner !== faction && sys.defense > 0;
  const defenders = s.fleets.filter((f) => f.systemId === systemId && f.owner !== faction);
  if (!hostileGarrison && !defenders.length) return null;

  let wins = 0;
  for (let i = 0; i < TRIALS; i++) {
    const probe = { id: '__probe', owner: faction, systemId, units: { ...units }, path: [] };
    const t: GameState = {
      ...s,
      rng: (s.rng ^ Math.imul(i + 1, 0x9e3779b1)) | 0,
      tacticUse: {}, // simulated battles must not count as real ones
      systems: s.systems.map((x) => (x.id === systemId ? { ...x } : x)),
      fleets: [...defenders.map((f) => ({ ...f, units: { ...f.units }, tactic: undefined })), probe],
    };
    for (let turn = 0; turn < SIEGE_TURNS; turn++) resolveCombat(t, systemId, []);
    const target = t.systems.find((x) => x.id === systemId)!;
    const enemiesLeft = t.fleets.some((f) => f.owner !== faction && unitCount(f.units) > 0);
    const garrisonLeft = target.owner !== faction && target.defense > 0;
    if (unitCount(probe.units) > 0 && !enemiesLeft && !garrisonLeft) wins++;
  }
  return wins / TRIALS;
}
