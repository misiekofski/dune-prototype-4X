import type { GameState, StarSystem } from './types';

export function getSystem(s: GameState, id: string): StarSystem {
  const sys = s.systems.find((x) => x.id === id);
  if (!sys) throw new Error(`Unknown system ${id}`);
  return sys;
}

export function neighbors(s: GameState, id: string): string[] {
  return s.lanes.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
}

/** BFS shortest path by hops, excluding the start. null if unreachable. */
export function findPath(s: GameState, from: string, to: string): string[] | null {
  const prev = new Map<string, string>([[from, from]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const n of neighbors(s, cur)) {
      if (!prev.has(n)) {
        prev.set(n, cur);
        queue.push(n);
      }
    }
  }
  if (!prev.has(to)) return null;
  const path: string[] = [];
  for (let c = to; c !== from; c = prev.get(c)!) path.unshift(c);
  return path;
}
