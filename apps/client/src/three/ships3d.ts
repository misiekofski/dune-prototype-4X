// Procedural 3D ships, built from simple shapes in code (no model files).
// Every ship faces +X. Glowing parts use unlit, non-tone-mapped materials so the bloom pass picks them up.
import * as THREE from 'three';
import type { ShipId } from '../art';

const metal = (color: number, rough = 0.35) => new THREE.MeshStandardMaterial({ color, metalness: 0.75, roughness: rough });
const glow = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

const M = {
  leagueHull: metal(0xc9d6ea),
  leagueDark: metal(0x3a4f72, 0.5),
  gold: metal(0xe0bb5c, 0.25),
  leagueDrive: glow(0x6fd0ff),
  machineHull: metal(0x4a4448, 0.45),
  machineDark: metal(0x1c1a1c, 0.6),
  machineEye: glow(0xff3a22),
  rust: metal(0x8a4a2a, 0.5),
};

function part(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rot?: [number, number, number]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rot) m.rotation.set(...rot);
  return m;
}

/** A cone lying along +X (nose forward). */
const nose = (r: number, len: number, seg = 6) => new THREE.ConeGeometry(r, len, seg).rotateZ(-Math.PI / 2);
const tube = (r1: number, r2: number, len: number, seg = 6) => new THREE.CylinderGeometry(r2, r1, len, seg).rotateZ(-Math.PI / 2);

const BUILD: Record<ShipId, () => THREE.Group> = {
  scout: () => {
    const g = new THREE.Group();
    g.add(part(nose(0.7, 5), M.leagueHull, 1));
    g.add(part(new THREE.BoxGeometry(2, 0.12, 3.2), M.gold, -0.6));
    g.add(part(new THREE.SphereGeometry(0.5, 8, 6), M.leagueDrive, -1.6));
    return g;
  },
  frigate: () => {
    const g = new THREE.Group();
    g.add(part(tube(1.1, 0.7, 6), M.leagueHull, 0));
    g.add(part(nose(0.7, 3.4), M.leagueHull, 4.7));
    g.add(part(new THREE.BoxGeometry(3.2, 0.2, 6.5), M.leagueDark, -1.2));
    g.add(part(new THREE.BoxGeometry(6.5, 0.25, 0.3), M.gold, 0.6, 0.7));
    for (const z of [-0.8, 0.8]) g.add(part(new THREE.SphereGeometry(0.55, 8, 6), M.leagueDrive, -3.1, 0, z));
    return g;
  },
  ballista: () => {
    const g = new THREE.Group();
    g.add(part(new THREE.BoxGeometry(10, 2.2, 4.4), M.leagueHull, 0));
    g.add(part(nose(2.2, 4, 4).rotateX(Math.PI / 4), M.leagueHull, 7));
    g.add(part(new THREE.BoxGeometry(6, 1, 6.5), M.leagueDark, -1));
    g.add(part(new THREE.BoxGeometry(10.5, 0.3, 0.4), M.gold, 0.5, 1.2));
    for (const [x, z] of [[2, -1.4], [2, 1.4], [-1.5, 0]] as const) {
      g.add(part(new THREE.CylinderGeometry(0.7, 0.8, 0.8, 8), M.leagueDark, x, 1.5, z));
      g.add(part(tube(0.2, 0.2, 2.2), M.gold, x + 1.2, 1.6, z));
    }
    for (const z of [-1.5, 0, 1.5]) g.add(part(new THREE.SphereGeometry(0.75, 8, 6), M.leagueDrive, -5.2, 0, z));
    return g;
  },
  monitor: () => {
    const g = new THREE.Group();
    g.add(part(new THREE.CylinderGeometry(3, 3.4, 1.6, 10), M.leagueDark, 0));
    g.add(part(tube(0.6, 0.45, 9), M.leagueHull, 4.5, 0.6));
    g.add(part(new THREE.TorusGeometry(3.2, 0.25, 6, 20).rotateX(Math.PI / 2), M.gold, 0, 0.6));
    g.add(part(new THREE.SphereGeometry(0.7, 8, 6), M.leagueDrive, -3.2));
    return g;
  },
  ram: () => {
    const g = new THREE.Group();
    g.add(part(nose(1.6, 7, 4).rotateX(Math.PI / 4), M.rust, 1.5));
    g.add(part(new THREE.BoxGeometry(3, 0.8, 5), M.leagueDark, -2.5));
    g.add(part(new THREE.SphereGeometry(0.8, 8, 6), glow(0xff9a5a), -4));
    return g;
  },
  robotShip: () => {
    const g = new THREE.Group();
    g.add(part(new THREE.OctahedronGeometry(1.8).scale(1.6, 0.7, 1), M.machineHull, 0));
    for (const z of [-1, 1]) g.add(part(new THREE.BoxGeometry(3.2, 0.3, 0.4), M.machineDark, 1.6, 0, z * 1.3, [0, z * 0.4, 0]));
    g.add(part(new THREE.SphereGeometry(0.45, 8, 6), M.machineEye, 1.6, 0.4));
    g.add(part(new THREE.SphereGeometry(0.5, 8, 6), M.machineEye, -2.6));
    return g;
  },
  warship: () => {
    const g = new THREE.Group();
    g.add(part(new THREE.BoxGeometry(9, 2.6, 4), M.machineHull, 0));
    g.add(part(nose(2, 3.6, 4).rotateX(Math.PI / 4), M.machineDark, 6.2));
    for (const x of [-3, 0, 3]) for (const z of [-1, 1]) g.add(part(new THREE.ConeGeometry(0.5, 2.2, 4), M.machineDark, x, 1.8, z * 1.2));
    g.add(part(new THREE.BoxGeometry(7, 0.2, 0.3), M.machineEye, 0, 1.4, 0));
    for (const z of [-1.2, 1.2]) g.add(part(new THREE.SphereGeometry(0.7, 8, 6), M.machineEye, -4.8, 0, z));
    return g;
  },
  barbarossa: () => titan(0x5a4a3e, 0xff8a2a, 7),
  juno: () => titan(0x9a94b8, 0xc89aff, 4),
  agamemnon: () => titan(0x2a2624, 0xff3a2a, 9),
};

/** Cymek warframe: armored body, spines, claws and the glowing brain canister. */
function titan(hullColor: number, eyeColor: number, spines: number): THREE.Group {
  const g = new THREE.Group();
  const hull = metal(hullColor, 0.4);
  const eye = glow(eyeColor);
  g.add(part(new THREE.DodecahedronGeometry(4).scale(2.2, 0.9, 1.3), hull, 0));
  g.add(part(nose(2.2, 6, 5), hull, 9.5));
  for (let i = 0; i < spines; i++) {
    const x = -6 + (i * 12) / Math.max(1, spines - 1);
    for (const z of [-1, 1]) g.add(part(new THREE.ConeGeometry(0.5, 4, 4), M.machineDark, x, 2.4, z * 2.2, [z * 0.5, 0, 0]));
  }
  for (const z of [-1, 1]) {
    g.add(part(new THREE.BoxGeometry(7, 0.6, 0.8), M.machineDark, 9, -0.4, z * 3.2, [0, z * 0.35, 0]));
    g.add(part(new THREE.ConeGeometry(0.6, 2.6, 4).rotateZ(-Math.PI / 2), eye, 12.6, -0.4, z * 4.4));
  }
  g.add(part(new THREE.SphereGeometry(1.6, 16, 12), eye, 2.5, 2.2)); // the human mind in its canister
  for (const z of [-2, 0, 2]) g.add(part(new THREE.SphereGeometry(1, 8, 6), eye, -9, 0, z));
  return g;
}

const cache = new Map<ShipId, THREE.Group>();
/** A new ship mesh (geometry and materials are shared between copies). */
export function shipMesh(id: ShipId): THREE.Group {
  if (!cache.has(id)) cache.set(id, BUILD[id]());
  return cache.get(id)!.clone();
}

/** Rough length of a ship along X, used for formation spacing. */
export const shipLength = (id: ShipId) => (['barbarossa', 'juno', 'agamemnon'].includes(id) ? 24 : id === 'ballista' || id === 'warship' ? 12 : id === 'monitor' ? 9 : id === 'scout' ? 5 : 8);
