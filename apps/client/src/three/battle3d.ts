// 3D battle playback: the two fleets face off over the battle site and trade fire round by round,
// replaying the losses the sim recorded. Purely visual: the outcome is already decided.
import * as THREE from 'three';
import { FACTION_NAMES, TACTICS, UNITS, type FactionId, type UnitId } from '@jihad/content';
import { entries, unitCount, type BattleLog, type Units } from '@jihad/sim';
import { SHOTS, iconPlan } from '../battlelog';
import type { ShipId } from '../art';
import { OWNER_CSS } from '../shared';
import { sfx } from '../sfx';
import { hero } from '../store';
import { shieldMaterial } from './materials3d';
import type { Particles } from './particles3d';
import { shipMesh } from './ships3d';

const INTRO_MS = 1000;
const ROUND_MS = 950;
const FIRE_MS = 560;
const SIGIL: Record<FactionId, string> = { league: '✦', machines: '⌬', unallied: '◇' };

/** What the playback needs from the map. */
export interface Battle3DHost {
  layer: THREE.Group;
  hud: HTMLElement; // the map container: the HUD is laid over it
  right: THREE.Vector3; // screen-right along the galaxy plane
  forward: THREE.Vector3; // screen-up along the galaxy plane
  fire: Particles;
  smoke: Particles;
  now(): number; // particle clock, seconds
  animate(dur: number, step: (k: number) => void, done?: () => void): void;
  explosion(at: THREE.Vector3, scale: number): void;
  light(at: THREE.Vector3, color: number, intensity: number, ms: number): void;
  shockwave(at: THREE.Vector3, color: number, size: number): void;
  flash(at: THREE.Vector3, color: number, size: number): void;
  glowTex(): THREE.Texture;
  shake(amount: number): void;
  orbit(speed: number): void; // rad/s around the battle, 0 to stop
  project(v: THREE.Vector3): { x: number; y: number }; // px inside the hud container
}

export interface Playback3D {
  done: Promise<void>;
  skip(): void;
}

interface Ship {
  obj: THREE.Object3D;
  unit: UnitId;
  faction: FactionId;
  alive: boolean;
  damaged: boolean;
  shield?: THREE.Mesh; // the shimmer currently showing, if any
  shieldAt?: number; // time of the latest hit on it
}

const strengthOf = (u: Units) => entries(u).reduce((a, [id, n]) => a + Math.max(0, n) * UNITS[id].hull, 0);
const isTitan = (u: UnitId) => UNITS[u].tags.includes('titan');
const isBig = (u: UnitId) => isTitan(u) || u === 'ballista' || u === 'warship' || u === 'monitor';

export function playBattle3D(host: Battle3DHost, log: BattleLog, center: THREE.Vector3, title: string, player: FactionId): Playback3D {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let finished = false;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(() => !finished && fn(), ms));
  const group = new THREE.Group();
  host.layer.add(group);
  const owned: (THREE.Mesh | THREE.Sprite)[] = []; // freed at the end
  const own = <T extends THREE.Mesh | THREE.Sprite>(m: T) => (owned.push(m), m);
  host.orbit(0.04); // a slow drift: the sides stay left and right

  // ---------- arena ----------
  // A dim bubble behind the fight, and a slow glowing ring under it.
  const bubble = own(new THREE.Mesh(new THREE.SphereGeometry(230, 32, 24), new THREE.MeshBasicMaterial({ color: 0x05030a, transparent: true, opacity: 0, side: THREE.BackSide, depthWrite: false })));
  bubble.position.copy(center);
  const ring = own(
    new THREE.Mesh(new THREE.RingGeometry(120, 121.5, 128), new THREE.MeshBasicMaterial({ color: 0xe0bb5c, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false, depthWrite: false })),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.copy(center).setY(4);
  group.add(bubble, ring);
  host.animate(500, (k) => {
    (bubble.material as THREE.MeshBasicMaterial).opacity = 0.6 * k;
    (ring.material as THREE.MeshBasicMaterial).opacity = 0.14 * k;
    ring.scale.setScalar(0.6 + 0.4 * k);
  });

  // ---------- sides ----------
  const left = log.sides.filter((s) => s.faction === player);
  const right = log.sides.filter((s) => s.faction !== player);
  const ordered = left.length ? [left, right] : [log.sides.slice(0, 1), log.sides.slice(1)];
  const alive = new Map<FactionId, Units>(log.sides.map((s) => [s.faction, { ...s.start }]));
  const startStrength = new Map(log.sides.map((s) => [s.faction, strengthOf(s.start)]));

  // ---------- HUD ----------
  const tacOf = (f: FactionId) => TACTICS.find((x) => x.id === log.tactics?.[f]);
  const sideHtml = (sides: typeof left, cls: string) => {
    const f = sides[0]?.faction;
    if (!f) return `<div class="b3-side ${cls}"></div>`;
    const t = tacOf(f);
    const crest = f === player ? hero().sigil : SIGIL[f];
    return `<div class="b3-side ${cls} ${f}" data-f="${f}">
      <div class="b3-crest" style="--c:${OWNER_CSS[f]}">${crest}</div>
      <div class="b3-info">
        <div class="b3-name">${sides.map((s) => FACTION_NAMES[s.faction]).join(' + ')}</div>
        <div class="b3-bar"><i class="ghost"></i><i class="fill"></i></div>
        <div class="b3-count"></div>
      </div>
      <div class="b3-card ${t ? '' : 'none'}" title="${t?.desc ?? 'No tactic: plain line of battle'}"><span>${t?.icon ?? '—'}</span><small>${t?.name ?? 'Line'}</small></div>
    </div>`;
  };
  const hud = document.createElement('div');
  hud.className = 'b3';
  hud.innerHTML = `<div class="b3-banner"><span class="b3-title">${title}</span><span class="b3-round">Round <b>1</b>/${Math.max(1, log.rounds.length)}</span></div>
    <div class="b3-row">${sideHtml(ordered[0], 'l')}<div class="b3-vs">VS</div>${sideHtml(ordered[1], 'r')}</div>
    <div class="b3-skip">Space or click to skip</div>`;
  const call = document.createElement('div');
  call.className = 'b3-call';
  const flashEl = document.createElement('div');
  flashEl.className = 'b3-flash';
  host.hud.append(hud, call, flashEl);

  const sideEl = (f: FactionId) => hud.querySelector<HTMLElement>(`.b3-side[data-f="${f}"]`);
  const refreshBars = () => {
    for (const group of ordered) {
      const f = group[0]?.faction;
      const el = f && sideEl(f);
      if (!el) continue;
      const now = group.reduce((a, s) => a + strengthOf(alive.get(s.faction)!), 0);
      const max = group.reduce((a, s) => a + (startStrength.get(s.faction) ?? 1), 0) || 1;
      const pct = `${Math.max(0, (100 * now) / max)}%`;
      el.querySelector<HTMLElement>('.fill')!.style.width = pct;
      setTimeout(() => el.querySelector<HTMLElement>('.ghost') && (el.querySelector<HTMLElement>('.ghost')!.style.width = pct), 450); // the damage ghost trails behind
      const ships = group.reduce((a, s) => a + unitCount(alive.get(s.faction)!) - (alive.get(s.faction)!.garrison ?? 0), 0);
      const guns = group.reduce((a, s) => a + (alive.get(s.faction)!.garrison ?? 0), 0);
      el.querySelector<HTMLElement>('.b3-count')!.textContent = `${ships} ships${guns ? ` · ⛨ ${guns}` : ''}`;
    }
  };
  refreshBars();
  const callout = (html: string, cls: string, ms = 1000) => {
    call.innerHTML = html;
    call.className = `b3-call ${cls}`;
    void call.offsetWidth; // restart the animation
    call.classList.add('show');
    later(ms, () => call.classList.remove('show'));
  };
  const screenFlash = (color: string) => {
    flashEl.style.background = color;
    flashEl.classList.remove('go');
    void flashEl.offsetWidth;
    flashEl.classList.add('go');
  };
  const floatText = (at: THREE.Vector3, text: string, color: string) => {
    const p = host.project(at);
    const el = document.createElement('div');
    el.className = 'b3-float';
    el.textContent = text;
    el.style.color = color;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    host.hud.append(el);
    setTimeout(() => el.remove(), 1400);
  };

  // ---------- formations ----------
  const ships: Ship[] = [];
  ordered.forEach((sides, idx) => {
    const dir = idx === 0 ? -1 : 1;
    const yaw = Math.atan2(-host.right.z, host.right.x) + (dir > 0 ? Math.PI : 0);
    let slot = 0;
    for (const side of sides) {
      for (const [unit, n] of iconPlan(side.start)) {
        for (let i = 0; i < n; i++, slot++) {
          const col = Math.floor(slot / 5);
          const row = slot % 5;
          const home = center
            .clone()
            .addScaledVector(host.right, dir * (60 + col * 36 + (row % 2) * 12))
            .addScaledVector(host.forward, (row - 2) * 26)
            .add(new THREE.Vector3(0, 34 + (row % 2) * 10, 0));
          let obj: THREE.Object3D;
          if (unit === 'garrison') {
            obj = own(new THREE.Mesh(new THREE.OctahedronGeometry(4.5), new THREE.MeshStandardMaterial({ color: 0x8a6a30, emissive: 0xffa030, emissiveIntensity: 1.4, metalness: 0.6, roughness: 0.4 })));
          } else {
            obj = shipMesh(unit as ShipId);
            obj.scale.setScalar(isTitan(unit) ? 1.35 : 1.75);
          }
          obj.rotation.y = yaw;
          // Warp in from far out with a streak of light.
          const from = home.clone().addScaledVector(host.right, dir * 220);
          obj.position.copy(from);
          group.add(obj);
          const delay = slot * 45 + idx * 120;
          later(delay, () => {
            host.animate(650, (k) => obj.position.lerpVectors(from, home, 1 - (1 - k) ** 4), () => {
              host.fire.emit(home, host.now(), { count: 10, speed: [10, 30], life: [0.3, 0.6], size: [3, 6], colorA: idx === 0 ? 0xbfe6ff : 0xffb0a0, colorB: idx === 0 ? 0x2a6aff : 0xff3a22, dir: host.right.clone().multiplyScalar(dir), cone: 0.6 });
            });
          });
          ships.push({ obj, unit, faction: side.faction, alive: true, damaged: false });
        }
      }
    }
  });

  const living = (f: FactionId | null, not?: FactionId) => ships.filter((s) => s.alive && (f ? s.faction === f : s.faction !== not));
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const muzzle = (s: Ship) => s.obj.position.clone().add(new THREE.Vector3(0, 2, 0));

  // Damaged ships trail smoke and embers for the rest of the fight.
  const smokeTick = () => {
    for (const s of ships) {
      if (!s.alive || !s.damaged || Math.random() < 0.4) continue;
      host.smoke.emit(s.obj.position, host.now(), { count: 1, speed: [3, 8], life: [1.2, 2], size: [5, 8], colorA: 0x3a3430, colorB: 0x0a0808, grow: 3, gravity: 6, dir: new THREE.Vector3(0, 1, 0), cone: 0.5 });
      host.fire.emit(s.obj.position, host.now(), { count: 1, speed: [5, 15], life: [0.3, 0.6], size: [1.5, 3], colorA: 0xffd27a, colorB: 0xff3a10, gravity: -20 });
    }
    later(120, smokeTick);
  };
  later(INTRO_MS, smokeTick);

  // ---------- weapons ----------
  const shieldHit = (to: Ship, from: THREE.Vector3) => {
    const r = 8.5;
    if (to.shield) {
      // Already shimmering: move the bright spot to the new hit instead of stacking another bubble.
      const m = to.shield.material as THREE.ShaderMaterial;
      m.uniforms.hit.value.copy(from.clone().sub(to.obj.position).normalize());
      to.shieldAt = performance.now();
      return;
    }
    const mat = shieldMaterial(0x6fb8ff);
    const s = own(new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), mat));
    s.position.copy(to.obj.position);
    mat.uniforms.hit.value.copy(from.clone().sub(to.obj.position).normalize());
    group.add(s);
    to.shield = s;
    to.shieldAt = performance.now();
    // Lives a few seconds; each hit relights it and it fades 0.4 s after the latest one.
    host.animate(3000, () => {
      mat.uniforms.strength.value = 0.8 * Math.max(0, 1 - (performance.now() - (to.shieldAt ?? 0)) / 420);
      s.position.copy(to.obj.position);
    }, () => {
      s.removeFromParent();
      to.shield = undefined;
    });
    host.fire.emit(to.obj.position.clone().addScaledVector(from.clone().sub(to.obj.position).normalize(), r), host.now(), { count: 8, speed: [20, 45], life: [0.2, 0.45], size: [1.5, 3], colorA: 0xffffff, colorB: 0x4fa3ff });
  };

  const impact = (to: Ship, from: Ship, heavy = false) => {
    if (!to.alive) return;
    const shielded = UNITS[to.unit].tags.includes('shielded') && UNITS[from.unit].tags.includes('robotic');
    if (shielded) return shieldHit(to, from.obj.position);
    host.fire.emit(to.obj.position, host.now(), { count: heavy ? 22 : 10, speed: [15, heavy ? 60 : 35], life: [0.25, 0.6], size: [2, heavy ? 6 : 4], colorA: 0xfff2c0, colorB: 0xff5a1a });
    if (heavy) host.light(to.obj.position, 0xff8a3a, 250, 200);
  };

  const bolt = (a: THREE.Vector3, b: THREE.Vector3, color: number, width: number, ms: number, onHit: () => void) => {
    // A short glowing streak that travels from gun to target: white core in a coloured halo.
    const g = new THREE.Group();
    const len = 9;
    for (const [w, c, o] of [[width * 0.35, 0xffffff, 1], [width, color, 0.75]] as const) {
      g.add(own(new THREE.Mesh(new THREE.CylinderGeometry(w, w, len, 6, 1, true), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))));
    }
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(g);
    host.fire.emit(a, host.now(), { count: 5, speed: [10, 25], life: [0.1, 0.25], size: [3, 6], colorA: 0xffffff, colorB: color }); // muzzle flash
    host.animate(ms, (k) => g.position.lerpVectors(a, b, k), () => {
      g.removeFromParent();
      onHit();
    });
  };

  const beam = (from: Ship, to: Ship, color: number, width: number) => {
    // A sustained, flickering beam that burns into the target.
    const a = muzzle(from);
    const b = to.obj.position.clone();
    const len = a.distanceTo(b);
    const g = new THREE.Group();
    const core = own(new THREE.Mesh(new THREE.CylinderGeometry(width * 0.3, width * 0.3, len, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
    const halo = own(new THREE.Mesh(new THREE.CylinderGeometry(width, width, len, 8, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
    g.add(core, halo);
    g.position.copy(a).lerp(b, 0.5);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(g);
    host.light(a, color, 200, 380);
    let last = 0;
    host.animate(420, (k) => {
      const w = 1 + 0.35 * Math.sin(k * 60) * (1 - k);
      halo.scale.set(w * (1 - k * 0.6), 1, w * (1 - k * 0.6));
      core.scale.set(1 - k * 0.7, 1, 1 - k * 0.7);
      if (k - last > 0.08) {
        last = k;
        impact(to, from, k < 0.1);
        host.fire.emit(b, host.now(), { count: 4, speed: [20, 50], life: [0.2, 0.4], size: [1.5, 3], colorA: 0xffffff, colorB: color });
      }
    }, () => g.removeFromParent());
  };

  const missile = (from: Ship, to: Ship, color: number) => {
    const a = muzzle(from);
    const b = to.obj.position.clone();
    const head = own(new THREE.Sprite(new THREE.SpriteMaterial({ map: host.glowTex(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
    head.scale.setScalar(6);
    group.add(head);
    const lift = 18 + Math.random() * 22;
    const side = host.forward.clone().multiplyScalar((Math.random() - 0.5) * 30);
    host.animate(420 + Math.random() * 120, (k) => {
      head.position.lerpVectors(a, b, k).addScaledVector(side, Math.sin(Math.PI * k));
      head.position.y += Math.sin(Math.PI * k) * lift;
      host.smoke.emit(head.position, host.now(), { count: 1, speed: [1, 3], life: [0.6, 1], size: [3, 4], colorA: 0x8a8078, colorB: 0x1a1614, grow: 2.5 });
      host.fire.emit(head.position, host.now(), { count: 1, speed: [0, 2], life: [0.15, 0.25], size: [3, 4], colorA: 0xfff2c0, colorB: color });
    }, () => {
      head.removeFromParent();
      if (finished) return;
      host.explosion(b, 0.35);
      impact(to, from, true);
    });
  };

  const shoot = (from: Ship, to: Ship) => {
    const style = SHOTS[from.unit];
    const a = muzzle(from);
    const b = to.obj.position.clone();
    if (style.kind === 'none') return;
    if (style.kind === 'ram') {
      const home = from.obj.position.clone();
      const hit = home.clone().lerp(b, 0.5);
      host.animate(360, (k) => {
        from.obj.position.lerpVectors(home, hit, Math.sin(Math.PI * k));
        if (k < 0.5) host.fire.emit(from.obj.position, host.now(), { count: 2, speed: [2, 6], life: [0.2, 0.4], size: [3, 5], colorA: 0xffd27a, colorB: 0xff3a10 });
      });
      later(180, () => impact(to, from, true));
      return;
    }
    if (style.kind === 'missile') return missile(from, to, style.color);
    if (style.kind === 'beam') return beam(from, to, style.color, style.width * 0.55);
    if (style.kind === 'flak') {
      for (let i = 0; i < 3; i++) later(i * 60, () => bolt(a, b.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(4)), style.color, 0.5, 140, () => impact(to, from)));
      return;
    }
    bolt(a, b, style.color, style.width * 0.45, 150 + a.distanceTo(b) * 0.5, () => impact(to, from));
  };

  // ---------- deaths ----------
  const explode = (s: Ship) => {
    s.alive = false;
    const at = s.obj.position.clone();
    const big = isBig(s.unit);
    const titan = isTitan(s.unit);
    const blast = () => {
      host.explosion(at, titan ? 3.2 : big ? 1.6 : 1);
      sfx.boom();
      host.shake(titan ? 14 : big ? 6 : 3);
      const s0 = s.obj.scale.x;
      const spin = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
      host.animate(titan ? 900 : 550, (k) => {
        s.obj.scale.setScalar(Math.max(0.01, s0 * (1 - k)));
        s.obj.rotation.x += spin.x * 0.02;
        s.obj.rotation.z += spin.z * 0.02;
        s.obj.position.y -= 0.4;
      }, () => s.obj.removeFromParent());
    };
    if (big) {
      // Secondary blasts ripple across the hull before it breaks apart.
      const n = titan ? 5 : 2;
      for (let i = 0; i < n; i++) later(i * 140, () => host.explosion(at.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(titan ? 14 : 6)), 0.45));
      later(n * 140, blast);
      if (titan) later(n * 140, () => (screenFlash('rgba(255,220,180,0.85)'), callout(`☠ ${UNITS[s.unit].name} destroyed!`, 'titan', 1600)));
    } else blast();
  };

  /** Removes ships so each type shows about as many as it has left. */
  const applyLosses = (losses: Partial<Record<FactionId, Units>>) => {
    for (const side of log.sides) {
      const u = alive.get(side.faction)!;
      const lost = losses[side.faction] ?? {};
      for (const [id, n] of entries(lost)) u[id] = (u[id] ?? 0) - n;
      const lostShips = entries(lost).reduce((a, [id, n]) => a + (id === 'garrison' ? 0 : n), 0);
      const dying: Ship[] = [];
      for (const [id, shown] of iconPlan(side.start)) {
        const keep = Math.ceil(((u[id] ?? 0) / (side.start[id] ?? 1)) * shown);
        dying.push(...ships.filter((x) => x.alive && x.faction === side.faction && x.unit === id).slice(keep));
      }
      dying.forEach((x, k) => later(k * 110, () => explode(x)));
      if (lostShips) {
        const where = dying[0]?.obj.position ?? living(side.faction)[0]?.obj.position;
        if (where) later(120, () => floatText(where.clone().add(new THREE.Vector3(0, 18, 0)), `−${lostShips}`, side.faction === player ? '#ff8a80' : '#8fe39a'));
        for (const x of living(side.faction).filter((x) => !dying.includes(x)).slice(0, 2)) x.damaged = true; // survivors burn
      }
    }
    later(150, refreshBars);
  };

  // ---------- script ----------
  // Intro: banner and cards slide in, ships warp in, then the tactics clash.
  later(INTRO_MS - 350, () => {
    hud.classList.add('clash');
    if (log.countered?.length) {
      for (const f of log.countered) sideEl(f)?.classList.add('broken');
      const mine = log.countered.includes(player);
      callout(mine ? 'Countered!' : 'Tactic countered!', mine ? 'bad' : 'good');
    }
  });
  log.rounds.forEach((losses, r) => {
    const start = INTRO_MS + r * ROUND_MS;
    later(start, () => (hud.querySelector('.b3-round b')!.textContent = String(r + 1)));
    for (const side of log.sides) {
      const shooters = () => living(side.faction).filter((s) => SHOTS[s.unit].kind !== 'none');
      const volley = Math.min(12, Math.max(4, shooters().length + 2));
      for (let k = 0; k < volley; k++) {
        later(start + Math.random() * (FIRE_MS - 140), () => {
          const from = pick(shooters());
          const to = pick(living(null, side.faction));
          if (from && to) shoot(from, to);
          if (k % 3 === 0) sfx.laser();
        });
      }
    }
    later(start + FIRE_MS, () => applyLosses(losses));
  });
  const end = INTRO_MS + log.rounds.length * ROUND_MS + 250;
  later(end, () => {
    const standing = log.sides.filter((s) => unitCount(alive.get(s.faction)!) > 0).map((s) => s.faction);
    const involved = log.sides.some((s) => s.faction === player);
    const lossLine = log.sides
      .map((s) => {
        const lost = unitCount(s.start) - unitCount(alive.get(s.faction)!) - ((s.start.garrison ?? 0) - (alive.get(s.faction)!.garrison ?? 0));
        return `<span style="color:${OWNER_CSS[s.faction]}">${FACTION_NAMES[s.faction].split(' ')[0]} lost ${lost}</span>`;
      })
      .join(' · ');
    const [word, cls] = !involved
      ? [`${FACTION_NAMES[standing[0] ?? log.sides[0].faction]} prevail`, 'neutral']
      : standing.length > 1
        ? ['Stalemate', 'neutral']
        : standing.includes(player)
          ? ['Victory', 'good']
          : ['Defeat', 'bad'];
    callout(`<b>${word}</b><small>${lossLine}</small>`, `verdict ${cls}`, 1500);
    if (cls === 'good') {
      // Fireworks over the field.
      for (let i = 0; i < 6; i++) {
        later(i * 150, () => {
          const p = center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 140, 60 + Math.random() * 50, (Math.random() - 0.5) * 100));
          host.fire.emit(p, host.now(), { count: 60, speed: [30, 70], life: [0.8, 1.4], size: [2, 4], colorA: pick([0xffe2a0, 0x9fd1ff, 0xffffff]), colorB: pick([0xe0bb5c, 0x4fa3ff]), gravity: -25, drag: 1.2 });
          host.light(p, 0xffe2a0, 200, 300);
        });
      }
    }
    host.shockwave(center.clone().setY(30), cls === 'bad' ? 0xff4a3a : 0xffd27a, 220);
  });

  const finish = () => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    host.orbit(0);
    hud.classList.add('out');
    call.classList.remove('show');
    host.animate(400, (k) => {
      (bubble.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k);
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.14 * (1 - k);
      for (const s of ships) if (s.alive) s.obj.position.y += k * 2;
    }, () => {
      group.removeFromParent();
      for (const o of owned) {
        if (!(o instanceof THREE.Sprite)) o.geometry.dispose(); // all sprites share one geometry
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
      hud.remove();
      call.remove();
      flashEl.remove();
    });
    resolveDone();
  };
  later(end + 1700, finish);
  return { done, skip: finish };
}
