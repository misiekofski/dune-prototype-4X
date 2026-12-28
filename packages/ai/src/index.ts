import { CHAPTERS, UNITS, type FactionId } from '@jihad/content';
import { findPath, unitCount, validate, type Command, type GameState } from '@jihad/sim';

const ME: FactionId = 'machines';
const ATTACK_SIZE = 6; // fleets this big go hunting
const CAPITAL_GUARD = 12; // fleets at Corrin wait until this big

/**
 * Machine orders for the coming turn. The client calls this right after a turn resolves,
 * so the player sees every machine route one turn before it moves.
 * Aggression follows the current chapter: passive -> defend -> raid -> assault.
 */
// shortcut: greedy stand-in so the machines fight back; replaced by the M4 utility AI.
export function planMachines(s: GameState): Command[] {
  const mode = CHAPTERS[s.chapter]?.ai ?? 'assault';
  if (mode === 'passive' || s.winner) return [];
  const cmds: Command[] = [];

  const yards = s.systems.filter((x) => x.owner === ME && x.shipyard);
  let budget = s.production[ME];
  for (let i = 0; yards.length && budget >= UNITS.robotShip.cost; i++) {
    const unit = budget >= UNITS.warship.cost + UNITS.robotShip.cost ? 'warship' : 'robotShip';
    cmds.push({ type: 'build', systemId: yards[i % yards.length].id, unit });
    budget -= UNITS[unit].cost;
  }
  if (mode === 'defend') return cmds.filter((c) => validate(s, ME, c) === null);

  // Raids hit only League worlds, one fleet at a time; assaults go anywhere.
  const targets = s.systems.filter((x) => (mode === 'raid' ? x.owner === 'league' : x.owner !== ME));
  let raiding = mode === 'raid' && s.fleets.some((f) => f.owner === ME && f.path.length > 0);
  for (const f of s.fleets) {
    if (raiding) break;
    if (f.owner !== ME || f.path.length) continue;
    if (f.systemId === s.capitals.machines && s.chapter === CHAPTERS.length - 1) continue; // the last stand: Omnius keeps its fleet home
    const size = unitCount(f.units);
    if (size < (f.systemId === s.capitals.machines ? CAPITAL_GUARD : ATTACK_SIZE)) continue;
    let best: { id: string; score: number } | null = null;
    for (const t of targets) {
      const path = findPath(s, f.systemId, t.id);
      if (!path) continue;
      // Fleets there or heading there; don't throw a raid into a stronger stack.
      const guards = s.fleets.filter((x) => x.owner !== ME && (x.systemId === t.id || x.path.at(-1) === t.id)).reduce((a, x) => a + unitCount(x.units), 0);
      if (guards >= size) continue;
      // Prefer close, weakly defended targets; League worlds count as one hop closer.
      const score = path.length + t.defense * 0.3 + guards * 0.5 - (t.owner === 'league' ? 1 : 0) - (t.capital ? 1 : 0);
      if (!best || score < best.score) best = { id: t.id, score };
    }
    if (best) {
      cmds.push({ type: 'move', fleetId: f.id, to: best.id });
      raiding = mode === 'raid';
    }
  }

  return cmds.filter((c) => validate(s, ME, c) === null);
}
