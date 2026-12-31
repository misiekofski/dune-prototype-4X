import { FACTION_NAMES, SHIELD_MOD, SHIELD_MOD_LAYERED, TACTICS, TACTIC_COUNTER_BONUS, TITAN_COMMAND, UNITS, zealBand, type FactionId, type TacticDef, type UnitId } from '@jihad/content';
import { getSystem } from './graph';
import { nextRandom } from './rng';
import type { BattleLog, Fleet, GameState, Units } from './types';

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
export function resolveCombat(s: GameState, systemId: string, events: string[], logs?: BattleLog[]): boolean {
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
    events.push(`${sys.name} is bombarded: −${hit} defense.`);
  }
  if (sys.defense > 0) add(sys.owner, { garrison: sys.defense });
  for (const f of here) add(f.owner, f.units);
  if (sides.size < 2) return false;
  const garrisonLeft = fight(s, sides, here, sys.owner, sys.name, events, logs && { logs, at: systemId });
  if (garrisonLeft !== null) sys.defense = garrisonLeft;
  return true;
}

/**
 * Fleets of two factions meeting head-on in a lane. No garrison, no defender bonus.
 * Mutates the fleets. Returns true if a battle happened.
 */
export function resolveLaneBattle(s: GameState, fleets: Fleet[], place: string, events: string[], log?: { logs: BattleLog[]; at: [string, string] }): boolean {
  const sides = new Map<FactionId, Units>();
  for (const f of fleets) {
    const pool = sides.get(f.owner) ?? {};
    for (const [id, n] of entries(f.units)) pool[id] = (pool[id] ?? 0) + n;
    sides.set(f.owner, pool);
  }
  if (sides.size < 2) return false;
  fight(s, sides, fleets, null, place, events, log);
  return true;
}

/** Up to 3 rounds of simultaneous fire; losses come off the fleets. Returns the garrison left (null if none fought). */
function fight(
  s: GameState,
  sides: Map<FactionId, Units>,
  here: Fleet[],
  owner: FactionId | null,
  place: string,
  events: string[],
  log?: { logs: BattleLog[]; at: BattleLog['at'] },
): number | null {
  let garrisonLeft: number | null = null;
  const before = new Map([...sides].map(([f, u]) => [f, { ...u }]));
  // Each side fights with the tactic of its biggest fleet here; a garrison alone has none.
  const tactic = new Map<FactionId, TacticDef>();
  for (const f of sides.keys()) {
    const lead = here.filter((x) => x.owner === f && x.tactic).sort((a, b) => unitCount(b.units) - unitCount(a.units))[0];
    const t = lead && TACTICS.find((x) => x.id === lead.tactic);
    if (t) tactic.set(f, t);
  }
  const countered = new Set<FactionId>();
  for (const [f, t] of tactic) for (const [g, u] of tactic) if (f !== g && t.counters === u.id) countered.add(g);
  for (const f of countered) tactic.delete(f); // a countered tactic gives nothing
  const counterBonus = (f: FactionId) => ([...countered].some((g) => g !== f) && tactic.has(f) ? 1 + TACTIC_COUNTER_BONUS : 1);
  for (const [f, t] of tactic) if (t.zealCost && f === 'league') s.zeal -= t.zealCost;
  if (sides.has('league')) {
    const used = here.filter((x) => x.owner === 'league' && x.tactic).sort((a, b) => unitCount(b.units) - unitCount(a.units))[0]?.tactic;
    if (used) s.tacticUse[used] = (s.tacticUse[used] ?? 0) + 1; // Omnius watches and learns
  }
  const record: BattleLog | null = log
    ? {
        at: log.at,
        sides: [...sides].map(([faction, u]) => ({ faction, start: { ...u } })),
        rounds: [],
        tactics: Object.fromEntries([...sides.keys()].flatMap((f) => {
          const lead = here.filter((x) => x.owner === f && x.tactic).sort((a, b) => unitCount(b.units) - unitCount(a.units))[0];
          return lead?.tactic ? [[f, lead.tactic]] : [];
        })),
        countered: [...countered],
      }
    : null;
  // Owner first, so attackers always hit the defender before each other.
  const order = [...sides.keys()].sort((a, b) => Number(b === owner) - Number(a === owner));

  for (let round = 0; round < ROUNDS; round++) {
    const alive = order.filter((f) => unitCount(sides.get(f)!) > 0);
    if (alive.length < 2) break;
    // Simultaneous fire: compute all hits before applying any.
    const hits = alive.map((f) => ({
      to: alive.find((o) => o !== f)!,
      dmg:
        attackOf(sides.get(f)!) *
        s.attackBonus[f] *
        (f === 'league' ? zealBand(s.zeal).attack : 1) *
        ((sides.get(f)!.agamemnon ?? 0) > 0 ? 1 + TITAN_COMMAND : 1) * // Agamemnon commands
        (tactic.get(f)?.dealt[round] ?? 1) *
        (tactic.get(alive.find((o) => o !== f)!)?.taken[round] ?? 1) *
        counterBonus(f) *
        (0.8 + 0.4 * nextRandom(s)),
      robotic: isRobotic(sides.get(f)!),
    }));
    const shieldMod = s.techs.includes('shields2') ? SHIELD_MOD_LAYERED : SHIELD_MOD;
    const start = new Map([...sides].map(([f, u]) => [f, { ...u }]));
    for (const h of hits) applyDamage(sides.get(h.to)!, h.dmg, h.robotic, h.to === 'league' ? shieldMod : SHIELD_MOD);
    if (record) {
      const losses: Partial<Record<FactionId, Units>> = {};
      for (const [f, u] of sides) {
        const lost: Units = {};
        for (const [id, n] of entries(start.get(f)!)) if (n - (u[id] ?? 0) > 0) lost[id] = n - (u[id] ?? 0);
        losses[f] = lost;
      }
      record.rounds.push(losses);
    }
  }
  if (record) log!.logs.push(record);

  const lossText: string[] = [];
  for (const [faction, pool] of sides) {
    const lost: string[] = [];
    for (const [id, n] of entries(before.get(faction)!)) {
      let loss = n - (pool[id] ?? 0);
      if (loss > 0) lost.push(`${loss}× ${UNITS[id].name}`);
      if (id === 'garrison') {
        garrisonLeft = pool.garrison ?? 0;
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
  events.push(`Battle at ${place}: ${lossText.join('; ')}.`);
  return garrisonLeft;
}
