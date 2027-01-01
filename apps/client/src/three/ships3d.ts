// Procedural 3D ships, built in code (no model files): lathed hulls, extruded wings and armor,
// turrets, engines and greebles, textured with canvas-drawn hull plating.
// Every ship faces +X. Glowing parts use unlit, non-tone-mapped materials so the bloom pass picks them up.
// Each ship's parts are merged into one mesh per material, so a detailed ship costs only a few draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ShipId } from '../art';

type Rng = () => number;
const rng = (seed: number): Rng => {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

// ---------- textures ----------

/**
 * Grayscale hull plating: panels split at random, seams, rivets and (for machines) grime and scratches.
 * Used as both color map (tinted by the material color) and bump map.
 */
function plating(style: 'league' | 'machine', seed: number): THREE.CanvasTexture {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  const r = rng(seed);
  c.fillStyle = '#b4b4b4';
  c.fillRect(0, 0, S, S);
  const panel = (x: number, y: number, w: number, h: number, depth: number) => {
    if (depth > 0 && (w > 40 || h > 40) && r() < 0.85) {
      if (w > h) {
        const cut = Math.round(w * (0.3 + r() * 0.4));
        panel(x, y, cut, h, depth - 1);
        panel(x + cut, y, w - cut, h, depth - 1);
      } else {
        const cut = Math.round(h * (0.3 + r() * 0.4));
        panel(x, y, w, cut, depth - 1);
        panel(x, y + cut, w, h - cut, depth - 1);
      }
      return;
    }
    const v = style === 'league' ? 170 + r() * 50 : 120 + r() * 60;
    c.fillStyle = `rgb(${v},${v},${v})`;
    c.fillRect(x, y, w, h);
    if (r() < 0.2) {
      // vent grille
      c.fillStyle = 'rgba(0,0,0,0.35)';
      for (let i = y + 4; i < y + h - 4; i += 5) c.fillRect(x + 4, i, w - 8, 2);
    }
    c.strokeStyle = 'rgba(255,255,255,0.35)';
    c.lineWidth = 1;
    c.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    c.strokeStyle = 'rgba(0,0,0,0.75)';
    c.lineWidth = 2;
    c.strokeRect(x, y, w, h);
    c.fillStyle = 'rgba(0,0,0,0.5)';
    for (const [px, py] of [[x + 4, y + 4], [x + w - 4, y + 4], [x + 4, y + h - 4], [x + w - 4, y + h - 4]]) c.fillRect(px - 1, py - 1, 2, 2);
  };
  panel(0, 0, S, S, 6);
  if (style === 'machine') {
    for (let i = 0; i < 2500; i++) {
      const v = Math.floor(r() * 90);
      c.fillStyle = `rgba(${v},${v * 0.8},${v * 0.7},${0.15 + r() * 0.25})`;
      c.fillRect(r() * S, r() * S, 1 + r() * 3, 1 + r() * 3);
    }
    c.strokeStyle = 'rgba(20,14,10,0.35)';
    for (let i = 0; i < 60; i++) {
      const x = r() * S;
      const y = r() * S;
      c.lineWidth = 1 + r() * 3;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (r() - 0.5) * 6, y + 20 + r() * 80); // grime streaks
      c.stroke();
    }
  } else {
    c.fillStyle = 'rgba(0,0,0,0.6)';
    for (let i = 0; i < 14; i++) c.fillRect(r() * S, r() * S, 10 + r() * 30, 3); // hatch outlines and markings
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------- materials ----------

const glow = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
let fade: THREE.CanvasTexture | undefined;
/** Vertical gradient, bright at the bottom: makes exhaust cones fade out toward their tip. */
function fadeTex() {
  if (fade) return fade;
  const cv = document.createElement('canvas');
  cv.width = 4;
  cv.height = 64;
  const c = cv.getContext('2d')!;
  const g = c.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, '#000');
  g.addColorStop(1, '#fff');
  c.fillStyle = g;
  c.fillRect(0, 0, 4, 64);
  return (fade = new THREE.CanvasTexture(cv));
}
const plume = (color: number) =>
  new THREE.MeshBasicMaterial({ color, map: fadeTex(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });

let cached: ReturnType<typeof makeMaterials> | undefined;
/** Built on first use, so importing this module needs no DOM. */
const mats = () => (cached ??= makeMaterials());
function makeMaterials() {
  const league = plating('league', 7);
  const machine = plating('machine', 13);
  const plated = (map: THREE.Texture, color: number, metalness: number, roughness: number) =>
    new THREE.MeshStandardMaterial({ color, map, bumpMap: map, bumpScale: 2, metalness, roughness });
  return {
    machineTex: machine,
    plated,
    leagueHull: plated(league, 0xdfe8f6, 0.45, 0.42),
    leagueDark: plated(league, 0x4a6288, 0.55, 0.5),
    gold: new THREE.MeshStandardMaterial({ color: 0xe0bb5c, metalness: 0.85, roughness: 0.28 }),
    gunmetal: new THREE.MeshStandardMaterial({ color: 0x4a4e58, metalness: 0.8, roughness: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0c1a2c, emissive: 0x16406a, emissiveIntensity: 0.8, metalness: 0.9, roughness: 0.08 }),
    windows: glow(0xffe0a0),
    leagueDrive: glow(0x6fd0ff),
    leaguePlume: plume(0x3a9aff),
    machineHull: plated(machine, 0xa89ea2, 0.5, 0.55),
    machineDark: plated(machine, 0x4a4446, 0.55, 0.6),
    machineEye: glow(0xff3a22),
    machinePlume: plume(0xff4a1a),
    rust: plated(machine, 0xb0653a, 0.5, 0.6),
    ramDrive: glow(0xff9a5a),
    ramPlume: plume(0xff7a2a),
  };
}

// ---------- geometry kit ----------

const TMP = new THREE.Object3D();
/** Collects transformed parts per material, then merges them into one mesh per material. */
class Kit {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  constructor(readonly r: Rng) {}

  add(mat: THREE.Material, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
    TMP.position.set(x, y, z);
    TMP.rotation.set(...rot);
    TMP.scale.set(...scale);
    TMP.updateMatrix();
    geo.applyMatrix4(TMP.matrix);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat)!.push(geo);
    return this;
  }

  /** Same part on both sides (z and -z). */
  pair(mat: THREE.Material, make: (side: 1 | -1) => THREE.BufferGeometry, x: number, y: number, z: number, rot: [number, number, number] = [0, 0, 0]) {
    for (const s of [1, -1] as const) this.add(mat, make(s), x, y, z * s, [rot[0] * s, rot[1] * s, rot[2]]);
    return this;
  }

  /** Engine: nozzle bell, gold rim, glowing core and a soft exhaust plume, pointing -X. */
  engine(x: number, y: number, z: number, r: number, core: THREE.Material, plumeMat: THREE.Material, nozzle: THREE.Material) {
    this.add(nozzle, new THREE.CylinderGeometry(r * 0.85, r, r * 1.4, 14, 1, true).rotateZ(-Math.PI / 2), x, y, z);
    this.add(mats().gold, new THREE.TorusGeometry(r, r * 0.12, 6, 16).rotateY(Math.PI / 2), x - r * 0.7, y, z);
    this.add(core, new THREE.CircleGeometry(r * 0.88, 14).rotateY(-Math.PI / 2), x - r * 0.3, y, z);
    this.add(core, new THREE.SphereGeometry(r * 0.6, 10, 8), x - r * 0.5, y, z, undefined, [1.3, 1, 1]);
    this.add(plumeMat, new THREE.ConeGeometry(r * 0.75, r * 4, 12, 1, true).rotateZ(-Math.PI / 2).rotateY(Math.PI), x - r * 2.7, y, z);
    return this;
  }

  /** Small boxes scattered over a patch of hull top (or bottom, if up < 0). */
  greebles(mat: THREE.Material, n: number, x0: number, x1: number, zr: number, y: number, size: number, up = 1) {
    for (let i = 0; i < n; i++) {
      const w = size * (0.4 + this.r());
      const h = size * (0.2 + this.r() * 0.6);
      const d = size * (0.4 + this.r());
      this.add(mat, new THREE.BoxGeometry(w, h, d), x0 + this.r() * (x1 - x0), y + (up * h) / 2, (this.r() * 2 - 1) * zr);
    }
    return this;
  }

  /** A row of lit windows along x on one face (normal = +z or -z side). */
  windows(x0: number, x1: number, y: number, z: number, step = 0.45) {
    for (let x = x0; x <= x1; x += step) if (this.r() < 0.8) this.add(mats().windows, new THREE.BoxGeometry(0.22, 0.12, 0.05), x, y, z);
    return this;
  }

  build(): THREE.Group {
    const g = new THREE.Group();
    for (const [mat, geos] of this.parts) {
      const clean = geos.map((geo) => {
        const flat = geo.index ? geo.toNonIndexed() : geo;
        for (const k of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv'].includes(k)) flat.deleteAttribute(k);
        flat.clearGroups();
        return flat;
      });
      const merged = mergeGeometries(clean);
      merged.computeBoundingSphere();
      g.add(new THREE.Mesh(merged, mat));
    }
    return g;
  }
}

/** Hull of revolution along +X from [x, radius] pairs (ascending x). */
const lathe = (profile: [number, number][], seg = 12) => new THREE.LatheGeometry(profile.map(([x, r]) => new THREE.Vector2(Math.max(r, 0.001), x)), seg).rotateZ(-Math.PI / 2);
/** Flat armor plate or wing: an outline in the XZ plane, extruded `thick` along Y, with beveled edges. */
const plate = (pts: [number, number][], thick: number, bevel = 0.08) => {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 })
    .translate(0, 0, -thick / 2)
    .rotateX(Math.PI / 2);
};
const mirrorZ = (pts: [number, number][]) => pts.map(([x, z]) => [x, -z] as [number, number]);
const tube = (r1: number, r2: number, len: number, seg = 8) => new THREE.CylinderGeometry(r2, r1, len, seg).rotateZ(-Math.PI / 2);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** League turret: armored base, domed housing, twin barrels. */
function turret(k: Kit, x: number, y: number, z: number, s = 1) {
  const M = mats();
  k.add(M.leagueDark, new THREE.CylinderGeometry(0.75 * s, 0.9 * s, 0.5 * s, 12), x, y + 0.25 * s, z);
  k.add(M.leagueHull, new THREE.SphereGeometry(0.7 * s, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), x, y + 0.5 * s, z, undefined, [1.2, 0.8, 1]);
  for (const dz of [-0.22, 0.22]) {
    k.add(M.gunmetal, tube(0.12 * s, 0.1 * s, 2.2 * s), x + 1.3 * s, y + 0.7 * s, z + dz * s);
    k.add(M.gold, tube(0.15 * s, 0.15 * s, 0.25 * s), x + 2.35 * s, y + 0.7 * s, z + dz * s);
  }
}

// ---------- League ships ----------

function scout(): THREE.Group {
  const M = mats();
  const k = new Kit(rng(1));
  k.add(M.leagueHull, lathe([[-2, 0.25], [-1.8, 0.5], [-0.6, 0.62], [0.8, 0.52], [2.2, 0.22], [3, 0]], 10));
  k.add(M.glass, new THREE.SphereGeometry(0.38, 12, 8), 0.7, 0.35, 0, undefined, [2.2, 0.8, 1]);
  const vane: [number, number][] = [[0.6, 0.3], [-1.4, 2.1], [-1.9, 2.1], [-1.4, 0.3]];
  k.add(M.leagueDark, plate(vane, 0.1), 0, -0.05);
  k.add(M.leagueDark, plate(mirrorZ(vane), 0.1), 0, -0.05);
  k.add(M.gold, box(1.2, 0.14, 0.12), -1.3, 0, 2.05).add(M.gold, box(1.2, 0.14, 0.12), -1.3, 0, -2.05);
  k.pair(M.leagueDrive, () => new THREE.SphereGeometry(0.1, 6, 4), -1.9, 0, 2.15);
  k.add(M.gunmetal, tube(0.03, 0.03, 1.6, 4), 3.2, 0.05, 0);
  k.add(M.gunmetal, new THREE.CylinderGeometry(0.03, 0.03, 0.9, 4), -0.8, 0.9, 0, [0, 0, -0.5]);
  k.engine(-2.1, 0, 0, 0.42, M.leagueDrive, M.leaguePlume, M.gunmetal);
  return k.build();
}

function frigate(): THREE.Group {
  const M = mats();
  const k = new Kit(rng(2));
  k.add(M.leagueHull, lathe([[-3, 0.55], [-2.8, 0.95], [-1.2, 1.15], [1.4, 1.05], [3.4, 0.72], [5, 0.32], [6, 0]], 14));
  k.add(M.gold, new THREE.TorusGeometry(1.08, 0.08, 6, 24).rotateY(Math.PI / 2), 1.4);
  k.add(M.gold, new THREE.TorusGeometry(1.15, 0.08, 6, 24).rotateY(Math.PI / 2), -1.2);
  // bridge
  k.add(M.leagueHull, box(2.2, 0.7, 1.1), -0.6, 1.2, 0);
  k.add(M.leagueDark, box(1.2, 0.5, 0.8), -0.9, 1.7, 0);
  k.add(M.glass, box(0.3, 0.3, 0.9), 0.55, 1.3, 0, [0, 0, -0.5]);
  k.windows(-1.5, 0.3, 1.25, 0.56).windows(-1.5, 0.3, 1.25, -0.56);
  k.add(M.gunmetal, new THREE.CylinderGeometry(0.04, 0.04, 1.4, 4), -1.2, 2.5, 0);
  // delta wings with weapon pods
  const wing: [number, number][] = [[1, 0.8], [-1.6, 3.4], [-3, 3.4], [-2.6, 0.8]];
  k.add(M.leagueDark, plate(wing, 0.18), 0, -0.2).add(M.leagueDark, plate(mirrorZ(wing), 0.18), 0, -0.2);
  k.pair(M.leagueHull, () => tube(0.25, 0.2, 2), -2, -0.2, 3.3);
  k.pair(M.gunmetal, () => tube(0.07, 0.07, 1.4, 6), -0.4, -0.2, 3.3);
  k.pair(M.gold, () => box(2.6, 0.06, 0.12), -1.3, -0.08, 2.1, [0, -0.78, 0]);
  k.greebles(M.leagueDark, 14, -2.6, 2.6, 0.5, 0.95, 0.35);
  k.windows(-2.4, 2.4, 0.25, 1.1).windows(-2.4, 2.4, 0.25, -1.1);
  k.engine(-3.1, 0, 0, 0.6, M.leagueDrive, M.leaguePlume, M.gunmetal);
  k.engine(-3.1, -0.2, 3.3, 0.24, M.leagueDrive, M.leaguePlume, M.gunmetal);
  k.engine(-3.1, -0.2, -3.3, 0.24, M.leagueDrive, M.leaguePlume, M.gunmetal);
  return k.build();
}

function ballista(): THREE.Group {
  const M = mats();
  const k = new Kit(rng(3));
  // main hull: armored wedge seen from above, stacked decks
  k.add(M.leagueHull, plate([[-5, -2.2], [3, -2.2], [6.8, -0.7], [7.6, 0], [6.8, 0.7], [3, 2.2], [-5, 2.2]], 1.6, 0.2), 0, 0);
  k.add(M.leagueDark, plate([[-5.2, -2.5], [2.5, -2.5], [5.8, -0.9], [5.8, 0.9], [2.5, 2.5], [-5.2, 2.5]], 0.5, 0.1), 0, -0.95);
  k.add(M.leagueHull, plate([[-4.5, -1.5], [2, -1.5], [4, -0.5], [4, 0.5], [2, 1.5], [-4.5, 1.5]], 0.8, 0.12), 0, 1.2);
  k.add(M.gold, box(11, 0.12, 0.2), 0.8, 0.86, 0);
  // bridge tower
  k.add(M.leagueHull, box(2, 1.6, 1.6), -3, 2.4, 0);
  k.add(M.leagueDark, box(1.4, 0.6, 2.4), -2.9, 3.4, 0);
  k.add(M.glass, box(0.1, 0.35, 2.2), -2.15, 3.4, 0);
  k.windows(-3.8, -2.2, 2.6, 0.81).windows(-3.8, -2.2, 2.6, -0.81);
  k.add(M.gunmetal, new THREE.CylinderGeometry(0.05, 0.05, 2, 4), -3.4, 4.6, 0.4);
  k.add(M.gunmetal, new THREE.CylinderGeometry(0.05, 0.05, 1.4, 4), -3.4, 4.3, -0.5);
  k.add(M.gold, new THREE.SphereGeometry(0.25, 10, 6), -3.4, 5.6, 0.4);
  // turrets
  turret(k, 2.4, 1.6, 0, 1.1);
  turret(k, 0, 1.6, -0.75, 0.9);
  turret(k, 0, 1.6, 0.75, 0.9);
  turret(k, 4.2, 0.8, 1.2, 0.6);
  turret(k, 4.2, 0.8, -1.2, 0.6);
  // side sponsons and hull lights
  k.pair(M.leagueDark, () => box(5, 0.9, 0.6), -1.5, 0, 2.4);
  k.windows(-4.5, 2.5, 0.2, 2.72).windows(-4.5, 2.5, 0.2, -2.72);
  k.windows(-4.5, 2.5, -0.25, 2.72).windows(-4.5, 2.5, -0.25, -2.72);
  k.greebles(M.leagueDark, 24, -4.4, 1.8, 1.3, 1.6, 0.45);
  k.greebles(M.gunmetal, 16, -4.5, 4, 1.8, -1.2, 0.5, -1);
  // engine block
  k.add(M.leagueDark, box(1.4, 2, 4.6), -5.4, 0, 0);
  for (const z of [-1.5, 0, 1.5]) k.engine(-6.3, 0, z, 0.7, M.leagueDrive, M.leaguePlume, M.gunmetal);
  return k.build();
}

function monitor(): THREE.Group {
  const M = mats();
  const k = new Kit(rng(4));
  // saucer
  k.add(M.leagueDark, lathe([[-0.8, 0.2], [-0.7, 2.6], [-0.3, 3.4], [0.3, 3.4], [0.8, 2.2], [1.1, 0.2]], 20).rotateZ(Math.PI / 2), 0, 0);
  k.add(M.gold, new THREE.TorusGeometry(3.4, 0.18, 8, 32).rotateX(Math.PI / 2), 0, 0);
  k.add(M.leagueHull, new THREE.SphereGeometry(1.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.8, 0, undefined, [1, 0.6, 1]);
  k.add(M.glass, box(0.2, 0.2, 1.2), 1.3, 1.2, 0, [0, 0, -0.6]);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    if (i % 2) k.add(M.windows, box(0.12, 0.12, 0.3), Math.cos(a) * 3.42, 0, Math.sin(a) * 3.42, [0, -a, 0]);
    else k.add(M.gunmetal, box(0.8, 0.3, 0.5), Math.cos(a) * 2.5, 0.55, Math.sin(a) * 2.5, [0, -a, 0]);
  }
  // spinal cannon with cooling fins and focusing rings
  k.add(M.leagueHull, lathe([[0, 0.75], [1.5, 0.6], [8, 0.5], [8.6, 0.62], [9.4, 0.62], [9.6, 0.35]], 12), 0, 0.6);
  for (let x = 3; x < 8; x += 1.2) k.add(M.gold, new THREE.TorusGeometry(0.56, 0.08, 6, 14).rotateY(Math.PI / 2), x, 0.6);
  for (let i = 0; i < 4; i++) k.add(M.leagueDark, box(3, 0.06, 0.6), 2.6, 0.6, 0, [(i * Math.PI) / 4, 0, 0], [1, 1, 2.4]);
  k.add(M.leagueDrive, new THREE.CircleGeometry(0.34, 12).rotateY(Math.PI / 2), 9.61, 0.6);
  k.engine(-3.2, 0, 0.8, 0.5, M.leagueDrive, M.leaguePlume, M.gunmetal);
  k.engine(-3.2, 0, -0.8, 0.5, M.leagueDrive, M.leaguePlume, M.gunmetal);
  return k.build();
}

function ram(): THREE.Group {
  const M = mats();
  const k = new Kit(rng(5));
  k.add(M.rust, new THREE.ConeGeometry(1.6, 7, 4).rotateZ(-Math.PI / 2).rotateX(Math.PI / 4), 1.5);
  // layered armor ribs along the prow
  for (let i = 0; i < 5; i++) {
    const x = -1 + i * 1.1;
    const s = 1 - i * 0.16;
    k.add(M.machineDark, new THREE.ConeGeometry(1.75 * s, 0.35, 4, 1, true).rotateZ(-Math.PI / 2).rotateX(Math.PI / 4), x);
  }
  k.add(M.gunmetal, new THREE.ConeGeometry(0.35, 2, 6).rotateZ(-Math.PI / 2), 5.6);
  k.pair(M.gunmetal, () => new THREE.ConeGeometry(0.2, 1.4, 5).rotateZ(-Math.PI / 2), 3.6, 0, 0.8, [0, -0.3, 0]);
  k.add(M.leagueDark, box(3, 1, 4.6), -2.5);
  k.add(M.leagueDark, box(1.6, 0.6, 1.4), -2.2, 0.8);
  k.add(M.glass, box(0.1, 0.3, 1.1), -1.38, 0.85);
  k.greebles(M.gunmetal, 10, -3.8, -1.2, 2, 0.5, 0.35);
  k.engine(-4.2, 0, -1.3, 0.55, M.ramDrive, M.ramPlume, M.gunmetal);
  k.engine(-4.2, 0, 1.3, 0.55, M.ramDrive, M.ramPlume, M.gunmetal);
  k.engine(-4.2, 0, 0, 0.75, M.ramDrive, M.ramPlume, M.gunmetal);
  return k.build();
}

// ---------- Machine ships ----------

function robotShip(): THREE.Group {
  const M = mats();
  const k = new Kit(rng(6));
  k.add(M.machineHull, new THREE.OctahedronGeometry(1.8, 0).scale(1.6, 0.7, 1));
  k.add(M.machineDark, new THREE.OctahedronGeometry(1.2, 0).scale(1.8, 0.5, 1.3), -0.6, -0.3);
  // mandibles
  for (const s of [1, -1]) {
    k.add(M.machineDark, box(2.6, 0.3, 0.4), 1.6, 0, s * 1.3, [0, s * 0.4, 0]);
    k.add(M.machineDark, box(1.4, 0.25, 0.3), 3.1, 0, s * 0.9, [0, -s * 0.5, 0]);
    k.add(M.machineEye, new THREE.ConeGeometry(0.12, 0.6, 4).rotateZ(-Math.PI / 2), 3.85, 0, s * 0.55);
  }
  // dorsal spikes and antenna
  for (let i = 0; i < 4; i++) k.add(M.machineDark, new THREE.ConeGeometry(0.18, 1.2, 4), -1.2 + i * 0.7, 0.9, 0, [0, 0, 0.6]);
  k.add(M.gunmetal, new THREE.CylinderGeometry(0.03, 0.03, 1.8, 4), -1.5, 0.9, 0.5, [0.3, 0, 0.9]);
  k.add(M.machineEye, new THREE.SphereGeometry(0.42, 12, 8), 1.7, 0.4);
  k.add(M.machineEye, box(2.2, 0.06, 0.06), 0, 0.02, 1.02).add(M.machineEye, box(2.2, 0.06, 0.06), 0, 0.02, -1.02);
  k.greebles(M.machineDark, 8, -1.6, 1, 0.5, 0.6, 0.3);
  k.engine(-2.8, 0, 0, 0.5, M.machineEye, M.machinePlume, M.machineDark);
  return k.build();
}

function warship(): THREE.Group {
  const M = mats();
  const k = new Kit(rng(7));
  k.add(M.machineHull, plate([[-4.5, -2], [3, -2], [6.6, -0.4], [6.6, 0.4], [3, 2], [-4.5, 2]], 2.4, 0.25));
  k.add(M.machineDark, plate([[-4, -1.2], [2, -1.2], [4.8, 0], [2, 1.2], [-4, 1.2]], 0.8, 0.1), 0, 1.5);
  k.add(M.machineDark, plate([[-4.8, -1.4], [4, -1.4], [5.5, 0], [4, 1.4], [-4.8, 1.4]], 0.6, 0.1), 0, -1.45);
  k.add(M.machineDark, new THREE.ConeGeometry(2, 3.6, 4).rotateZ(-Math.PI / 2).rotateX(Math.PI / 4), 6.9, 0, 0, undefined, [1, 0.6, 1]);
  // rows of spines, swept back
  for (const x of [-3, -1.5, 0, 1.5, 3]) for (const s of [1, -1]) k.add(M.machineDark, new THREE.ConeGeometry(0.35, 2.4, 4), x, 2.4, s * 1.2, [s * 0.35, 0, 0.5]);
  // red seams and sensor eyes
  k.add(M.machineEye, box(7, 0.12, 0.2), 0, 1.95, 0);
  k.add(M.machineEye, box(8.5, 0.1, 0.06), 0.2, 0, 2.08).add(M.machineEye, box(8.5, 0.1, 0.06), 0.2, 0, -2.08);
  for (const s of [1, -1]) k.add(M.machineEye, new THREE.SphereGeometry(0.2, 8, 6), 5, 0.6, s * 0.9);
  // side claws
  for (const s of [1, -1]) {
    k.add(M.machineDark, box(4, 0.5, 0.6), 4.6, -0.6, s * 2.1, [0, s * 0.25, 0]);
    k.add(M.gunmetal, new THREE.ConeGeometry(0.3, 1.6, 4).rotateZ(-Math.PI / 2), 7.2, -0.6, s * 1.6, [0, -s * 0.3, 0]);
  }
  k.greebles(M.machineDark, 20, -4, 2.5, 1.7, 1.2, 0.5);
  k.greebles(M.gunmetal, 12, -4, 3, 1.2, -1.7, 0.45, -1);
  for (const z of [-1.2, 1.2]) k.engine(-4.9, 0, z, 0.75, M.machineEye, M.machinePlume, M.machineDark);
  k.engine(-4.9, 0.9, 0, 0.45, M.machineEye, M.machinePlume, M.machineDark);
  return k.build();
}

/** Cymek warframe: armored carapace, segmented spine, claws and the glowing brain canister. */
function titan(seed: number, hullColor: number, eyeColor: number, spines: number): THREE.Group {
  const M = mats();
  const hull = M.plated(M.machineTex, hullColor, 0.55, 0.5);
  const eye = glow(eyeColor);
  const k = new Kit(rng(seed));
  k.add(hull, new THREE.DodecahedronGeometry(4, 1).scale(2.2, 0.9, 1.3));
  k.add(M.machineDark, new THREE.DodecahedronGeometry(3, 0).scale(2.4, 0.6, 1.5), -1, -1.6);
  k.add(hull, new THREE.ConeGeometry(2.2, 6, 5).rotateZ(-Math.PI / 2), 9.5);
  k.add(M.machineDark, new THREE.ConeGeometry(1.2, 3, 5).rotateZ(-Math.PI / 2), 12.5, -0.6);
  // carapace plates
  for (let i = 0; i < 5; i++) {
    const x = -6 + i * 2.8;
    k.add(hull, plate([[-1.6, -2.6], [1.2, -2.2], [1.6, 0], [1.2, 2.2], [-1.6, 2.6]], 0.3, 0.1), x, 3.1 - Math.abs(i - 2) * 0.35, 0, [0, 0, 0.12]);
  }
  // segmented spine with paired spikes
  for (let i = 0; i < spines; i++) {
    const x = -6 + (i * 12) / Math.max(1, spines - 1);
    k.add(M.machineDark, box(0.9, 0.5, 1.2), x, 3.5, 0);
    for (const s of [1, -1]) k.add(M.machineDark, new THREE.ConeGeometry(0.5, 4, 4), x, 3.4, s * 2.2, [s * 0.5, 0, 0.3]);
  }
  // claws: two-segment arms with glowing talons
  for (const s of [1, -1]) {
    k.add(M.machineDark, box(5, 0.9, 1), 7, -0.4, s * 3.2, [0, s * 0.35, 0]);
    k.add(hull, new THREE.SphereGeometry(0.8, 10, 8), 9.3, -0.4, s * 4.1);
    k.add(M.machineDark, box(3.6, 0.7, 0.8), 11, -0.4, s * 4, [0, -s * 0.15, 0]);
    for (const dy of [-0.35, 0.35]) k.add(eye, new THREE.ConeGeometry(0.35, 2.2, 4).rotateZ(-Math.PI / 2), 13.6, -0.4 + dy, s * 3.8);
  }
  // the human mind in its canister, inside a cage
  k.add(eye, new THREE.SphereGeometry(1.6, 20, 14), 2.5, 2.6);
  for (let i = 0; i < 3; i++) k.add(M.gunmetal, new THREE.TorusGeometry(1.85, 0.12, 6, 24), 2.5, 2.6, 0, [0, (i * Math.PI) / 3, 0]);
  k.add(M.gunmetal, new THREE.CylinderGeometry(1.2, 1.6, 0.6, 12), 2.5, 1.2);
  // hull eyes and glowing seams
  for (const s of [1, -1]) {
    k.add(eye, new THREE.SphereGeometry(0.35, 8, 6), 10, 0.8, s * 1.1);
  }
  k.greebles(M.machineDark, 12, -3, 3, 1, 3.4, 0.5);
  for (const z of [-2.2, 0, 2.2]) k.engine(-9, 0, z, 1.1, eye, M.machinePlume, M.machineDark);
  return k.build();
}

const BUILD: Record<ShipId, () => THREE.Group> = {
  scout,
  frigate,
  ballista,
  monitor,
  ram,
  robotShip,
  warship,
  barbarossa: () => titan(11, 0x9a8068, 0xff8a2a, 7),
  juno: () => titan(12, 0xb4aed0, 0xc89aff, 4),
  agamemnon: () => titan(13, 0x5a5048, 0xff3a2a, 9),
};

const cache = new Map<ShipId, THREE.Group>();
/** A new ship mesh (geometry and materials are shared between copies). */
export function shipMesh(id: ShipId): THREE.Group {
  if (!cache.has(id)) cache.set(id, BUILD[id]());
  return cache.get(id)!.clone();
}

/** Rough length of a ship along X, used for formation spacing. */
export const shipLength = (id: ShipId) => (['barbarossa', 'juno', 'agamemnon'].includes(id) ? 24 : id === 'ballista' || id === 'warship' ? 12 : id === 'monitor' ? 9 : id === 'scout' ? 5 : 8);
