// Battle playback setting and battle-log helpers. No Phaser here: the panel and the 3D map use these too.
import type { FactionId } from '@jihad/content';
import { entries, unitCount, type BattleLog, type Units } from '@jihad/sim';

// ---- Playback setting (per viewer) ----

const MODE_KEY = 'jihad.battles';
export type BattleMode = 'full' | 'quick';
export function battleMode(): BattleMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'quick' ? 'quick' : 'full';
  } catch {
    return 'full';
  }
}
export function toggleBattleMode() {
  try {
    localStorage.setItem(MODE_KEY, battleMode() === 'full' ? 'quick' : 'full');
  } catch {
    // storage blocked: stays on the default
  }
}

// ---- Log helpers (also used by the panel's battle report) ----

export function lossesOf(log: BattleLog, faction: FactionId): Units {
  const lost: Units = {};
  for (const r of log.rounds) for (const [id, n] of entries(r[faction] ?? {})) lost[id] = (lost[id] ?? 0) + n;
  return lost;
}

export function survivorsOf(log: BattleLog, faction: FactionId): Units {
  const start = log.sides.find((s) => s.faction === faction)?.start ?? {};
  const lost = lossesOf(log, faction);
  const out: Units = {};
  for (const [id, n] of entries(start)) out[id] = n - (lost[id] ?? 0);
  return out;
}

export const logSize = (log: BattleLog) => log.sides.reduce((a, s) => a + unitCount(s.start), 0);
