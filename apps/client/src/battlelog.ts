// Battle playback setting and battle-log helpers. No Phaser here: the panel and the 3D map use these too.
import { UNITS, type FactionId, type UnitId } from '@jihad/content';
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

// ---- Shared by the 2D and 3D playback ----

const ICONS_PER_SIDE = 10;

export type ShotStyle = { color: number; width: number; kind: 'laser' | 'missile' | 'beam' | 'flak' | 'ram' | 'none' };
export const SHOTS: Record<UnitId, ShotStyle> = {
  scout: { color: 0, width: 0, kind: 'none' },
  frigate: { color: 0x8fd8ff, width: 2, kind: 'laser' },
  ballista: { color: 0xffd27a, width: 2, kind: 'missile' },
  monitor: { color: 0xffe2a0, width: 5, kind: 'beam' },
  ram: { color: 0xff9a5a, width: 0, kind: 'ram' },
  robotShip: { color: 0xff5a4a, width: 2, kind: 'laser' },
  warship: { color: 0xff3a2a, width: 5, kind: 'beam' },
  garrison: { color: 0xffc04a, width: 1, kind: 'flak' },
  barbarossa: { color: 0xff8a2a, width: 6, kind: 'beam' },
  juno: { color: 0xc89aff, width: 3, kind: 'laser' },
  agamemnon: { color: 0xff3a2a, width: 7, kind: 'beam' },
};

export /** Icons per unit type, about proportional to the side's mix; a garrison shows as at most 2 gun turrets. */
function iconPlan(units: Units): [UnitId, number][] {
  const garrison = Math.min(units.garrison ?? 0, 2);
  const ships = entries(units).filter(([id, n]) => n > 0 && id !== 'garrison');
  const total = ships.reduce((a, [, n]) => a + n, 0);
  const budget = ICONS_PER_SIDE - garrison;
  const plan = ships
    .sort(([a], [b]) => UNITS[b].hull - UNITS[a].hull)
    .map(([id, n]): [UnitId, number] => [id, Math.min(n, Math.max(1, Math.round((n / total) * budget)))]);
  return garrison ? [...plan, ['garrison', garrison]] : plan;
}
