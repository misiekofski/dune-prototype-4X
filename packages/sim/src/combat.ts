import { FACTION_NAMES, SHIELD_MOD, SHIELD_MOD_LAYERED, UNITS, zealBand, type FactionId, type UnitId } from '@jihad/content';
import { getSystem } from './graph';
import { nextRandom } from './rng';
import type { GameState, Units } from './types';

const ROUNDS = 3;

export const entries = (u: Units) => Object.entries(u) as [UnitId, number][];
export const unitCount = (u: Units) => entries(u).reduce((a, [, n]) => a + n, 0);
const attackOf = (u: Units) => entries(u).reduce((a, [id, n]) => a + n * UNITS[id].attack, 0);
const isRobotic = (u: Units) => entries(u).some(([id, n]) => n > 0 && UNITS[id].tags.includes('robotic'));

/** Kills weakest hulls first; leftover damage below one hull is lost. Mutates pool. */
export function applyDamage(pool: Units, dmg: number, robotic: boolean, shieldMod = SHIELD_MOD): void {
  const types = entries(pool)
    .filter(([, n]) => n > 0)
    .map(([id]) => id)
    .sort((a, b) => UNITS[a].hull - UNITS[b].hull || a.localeCompare(b));
  for (const id of types) {
    const def = UNITS[id];
    // shortcut: shield rule is binary robotic-vs-shielded; per-weapon modifiers come with M5 adaptation.
    const mod = robotic && def.tags.includes('shielded') ? shieldMod : 1;
    const kills = Math.min(pool[id]!, Math.floor((dmg * mod) / def.hull));
    pool[id] = pool[id]! - kills;
    dmg -= (kills * def.hull) / mod;
    if (pool[id]! > 0) return;
  }
}

/** Fights every faction present at a system (fleets + owner's garrison). Mutates state. Returns true if a battle happened. */
export function resolveCombat(s: GameState, systemId: string, events: string[]): boolean {
  const sys = getSystem(s, systemId);
  const here = s.fleets.filter((f) => f.systemId === systemId && unitCount(f.units) > 0);
  const sides = new Map<FactionId, Units>();
  const add = (faction: FactionId, units: Units) => {
    const pool = sides.get(faction) ?? {};
    for (const [id, n] of entries(units)) pool[id] = (pool[id] ?? 0) + n;
    sides.set(faction, pool);
  };
  // Siege Monitors shell the garrison before the fleets engage.
  const siege = here.filter((f) => f.owner !== sys.owner).reduce((a, f) => a + entries(f.units).reduce((b, [id, n]) => b + n * (UNITS[id].siege ?? 0), 0), 0);
  if (siege && sys.defense > 0) {
    const hit = Math.min(siege, sys.defense);
    sys.defense -= hit;
    events.push(`Siege Monitors bombard ${sys.name}: −${hit} defense.`);
  }
  if (sys.defense > 0) add(sys.owner, { garrison: sys.defense });
  for (const f of here) add(f.owner, f.units);
  if (sides.size < 2) return false;

  const before = new Map([...sides].map(([f, u]) => [f, { ...u }]));
  // Owner first, so attackers always hit the defender before each other.
  const order = [...sides.keys()].sort((a, b) => Number(b === sys.owner) - Number(a === sys.owner));

  for (let round = 0; round < ROUNDS; round++) {
    const alive = order.filter((f) => unitCount(sides.get(f)!) > 0);
    if (alive.length < 2) break;
    // Simultaneous fire: compute all hits before applying any.
    const hits = alive.map((f) => ({
      to: alive.find((o) => o !== f)!,
      dmg: attackOf(sides.get(f)!) * s.attackBonus[f] * (f === 'league' ? zealBand(s.zeal).attack : 1) * (0.8 + 0.4 * nextRandom(s)),
      robotic: isRobotic(sides.get(f)!),
    }));
    const shieldMod = s.techs.includes('shields2') ? SHIELD_MOD_LAYERED : SHIELD_MOD;
    for (const h of hits) applyDamage(sides.get(h.to)!, h.dmg, h.robotic, h.to === 'league' ? shieldMod : SHIELD_MOD);
  }

  const lossText: string[] = [];
  for (const [faction, pool] of sides) {
    const lost: string[] = [];
    for (const [id, n] of entries(before.get(faction)!)) {
      let loss = n - (pool[id] ?? 0);
      if (loss > 0) lost.push(`${loss}× ${UNITS[id].name}`);
      if (id === 'garrison') {
        sys.defense = pool.garrison ?? 0;
        continue;
      }
      for (const f of here) {
        if (f.owner !== faction || loss <= 0) continue;
        const take = Math.min(f.units[id] ?? 0, loss);
        f.units[id] = (f.units[id] ?? 0) - take;
        loss -= take;
      }
    }
    lossText.push(`${FACTION_NAMES[faction]} lost ${lost.length ? lost.join(', ') : 'nothing'}`);
  }
  events.push(`Battle at ${sys.name}: ${lossText.join('; ')}.`);
  return true;
}
