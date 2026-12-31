// 3D battle playback: the two fleets line up over the battle site and trade fire round by round,
// replaying the losses the sim recorded. Purely visual: the outcome is already decided.
import * as THREE from 'three';
import { FACTION_NAMES, TACTICS, UNITS, type FactionId, type UnitId } from '@jihad/content';
import { entries, unitCount, type BattleLog, type Units } from '@jihad/sim';
import { SHOTS, iconPlan } from '../battlelog';
import type { ShipId } from '../art';
import { OWNER_CSS } from '../shared';
import { sfx } from '../sfx';
import { fresnelMaterial } from './materials3d';
import { shipMesh } from './ships3d';

const ROUND_MS = 700;
const FIRE_MS = 420;

/** What the playback needs from the map: effects, the effects layer and the camera's screen axes. */
export interface Battle3DHost {
  layer: THREE.Group;
  hud: HTMLElement; // the map container: the HUD is laid over it
  right: THREE.Vector3; // screen-right along the galaxy plane
  forward: THREE.Vector3; // screen-up along the galaxy plane
  animate(dur: number, step: (k: number) => void, done?: () => void): void;
  spark(at: THREE.Vector3, color: number, size: number, ms: number, speed: number): void;
  burst(at: THREE.Vector3, color: number, n: number, scale: number): void;
  flash(at: THREE.Vector3, color: number, size: number): void;
  shockwave(at: THREE.Vector3, color: number, size: number): void;
  glowTex(): THREE.Texture;
}

export interface Playback3D {
  done: Promise<void>;
  skip(): void;
}

interface Ship {
  obj: THREE.Object3D;
  unit: UnitId;
  faction: FactionId;
  home: THREE.Vector3;
  alive: boolean;
}

export function playBattle3D(host: Battle3DHost, log: BattleLog, center: THREE.Vector3, title: string, player: FactionId): Playback3D {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let finished = false;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(() => !finished && fn(), ms));
  const group = new THREE.Group();
  host.layer.add(group);

  // A dark bubble around the battle dims the map behind it.
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(190, 32, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthWrite: false }));
  bubble.position.copy(center);
  group.add(bubble);
  host.animate(400, (k) => ((bubble.material as THREE.MeshBasicMaterial).opacity = 0.55 * k));

  // HUD: title, tactics, ship counts, call-outs.
  const tacName = (f: FactionId) => {
    const t = TACTICS.find((x) => x.id === log.tactics?.[f]);
    return t ? `${t.icon} ${t.name}${log.countered?.includes(f) ? ' ✗' : ''}` : 'Line of battle';
  };
  const left = log.sides.filter((s) => s.faction === player);
  const right = log.sides.filter((s) => s.faction !== player);
  const ordered = left.length ? [left, right] : [log.sides.slice(0, 1), log.sides.slice(1)];
  const hud = document.createElement('div');
  hud.className = 'battle3d';
  hud.innerHTML = `<b>${title}</b>
    <div class="b3-tac">${ordered[0][0] ? tacName(ordered[0][0].faction) : ''} <span>vs</span> ${ordered[1][0] ? tacName(ordered[1][0].faction) : ''}</div>
    <div class="b3-sides"><span class="b3-l"></span><span class="b3-r"></span></div>`;
  const call = document.createElement('div');
  call.className = 'battle3d-call';
  host.hud.append(hud, call);
  const alive = new Map<FactionId, Units>(log.sides.map((s) => [s.faction, { ...s.start }]));
  const counts = () => {
    const text = (group: typeof left) =>
      group
        .map((s) => {
          const u = alive.get(s.faction)!;
          const g = u.garrison ?? 0;
          return `<span style="color:${OWNER_CSS[s.faction]}">${FACTION_NAMES[s.faction].split(' ')[0]}: ${unitCount(u) - g} ships${g ? ` · ⛨${g}` : ''}</span>`;
        })
        .join(' ');
    hud.querySelector('.b3-l')!.innerHTML = text(ordered[0]);
    hud.querySelector('.b3-r')!.innerHTML = text(ordered[1]);
  };
  counts();
  const callout = (text: string, color: string, ms = 900) => {
    call.textContent = text;
    call.style.color = color;
    call.classList.remove('show');
    void call.offsetWidth; // restart the animation
    call.classList.add('show');
    later(ms, () => call.classList.remove('show'));
  };

  // Formations: the player's side on the left of the screen, facing right.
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
            .addScaledVector(host.right, dir * (55 + col * 34 + (row % 2) * 10))
            .addScaledVector(host.forward, (row - 2) * 24)
            .add(new THREE.Vector3(0, 30 + (row % 2) * 8, 0));
          let obj: THREE.Object3D;
          if (unit === 'garrison') {
            obj = new THREE.Mesh(new THREE.OctahedronGeometry(4), new THREE.MeshBasicMaterial({ color: 0xffc04a, toneMapped: false })); // planetary gun
          } else {
            obj = shipMesh(unit as ShipId);
            obj.scale.setScalar(UNITS[unit].tags.includes('titan') ? 1.3 : 1.7);
          }
          obj.rotation.y = yaw;
          // Fly in from further out.
          const from = home.clone().addScaledVector(host.right, dir * 120);
          obj.position.copy(from);
          group.add(obj);
          host.animate(500 + slot * 30, (k) => obj.position.lerpVectors(from, home, 1 - (1 - k) ** 3));
          ships.push({ obj, unit, faction: side.faction, home, alive: true });
        }
      }
    }
  });

  const living = (f: FactionId | null, not?: FactionId) => ships.filter((s) => s.alive && (f ? s.faction === f : s.faction !== not));
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const muzzle = (s: Ship) => s.obj.position.clone().add(new THREE.Vector3(0, 2, 0));

  const impact = (to: Ship, from: Ship) => {
    if (!to.alive) return;
    const shielded = UNITS[to.unit].tags.includes('shielded') && UNITS[from.unit].tags.includes('robotic');
    if (shielded) {
      // Holtzman shield shimmer.
      const s = new THREE.Mesh(new THREE.SphereGeometry(9, 20, 14), fresnelMaterial(0x8fd0ff, 1.8, 1.4));
      s.position.copy(to.obj.position);
      group.add(s);
      host.animate(300, (k) => {
        s.scale.setScalar(1 + k * 0.3);
        (s.material as THREE.ShaderMaterial).uniforms.strength.value = 1.4 * (1 - k);
      }, () => {
        s.removeFromParent();
        s.geometry.dispose();
        (s.material as THREE.Material).dispose();
      });
    } else host.spark(to.obj.position, 0xffffff, 7, 220, 0);
    host.spark(to.obj.position, 0xffb35a, 4, 400, 10);
  };

  const shoot = (from: Ship, to: Ship) => {
    const style = SHOTS[from.unit];
    const a = muzzle(from);
    const b = to.obj.position.clone();
    if (style.kind === 'none') return;
    if (style.kind === 'ram') {
      const home = from.obj.position.clone();
      const hit = home.clone().lerp(b, 0.45);
      host.animate(320, (k) => from.obj.position.lerpVectors(home, hit, Math.sin(Math.PI * k)), () => impact(to, from));
      return;
    }
    if (style.kind === 'missile' || style.kind === 'flak') {
      const n = style.kind === 'flak' ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: host.glowTex(), color: style.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        m.scale.setScalar(style.kind === 'flak' ? 3 : 5);
        group.add(m);
        const lift = 15 + Math.random() * 20;
        const off = new THREE.Vector3((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6);
        host.animate(320 + i * 40, (k) => {
          m.position.lerpVectors(a, b.clone().add(off), k);
          m.position.y += Math.sin(Math.PI * k) * lift;
          if (Math.random() < 0.5) host.spark(m.position, style.color, 2.5, 250, 0);
        }, () => {
          m.removeFromParent();
          m.material.dispose();
          if (!finished) impact(to, from);
        });
      }
      return;
    }
    // Laser or beam: a glowing bolt between the ships.
    const len = a.distanceTo(b);
    const thick = style.kind === 'beam' ? 1.6 : 0.5;
    const bolt = new THREE.Mesh(
      new THREE.CylinderGeometry(thick, thick, len, 6, 1, true),
      new THREE.MeshBasicMaterial({ color: style.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    bolt.position.copy(a).lerp(b, 0.5);
    bolt.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(bolt);
    host.animate(style.kind === 'beam' ? 340 : 180, (k) => ((bolt.material as THREE.MeshBasicMaterial).opacity = 1 - k), () => {
      bolt.removeFromParent();
      bolt.geometry.dispose();
      (bolt.material as THREE.Material).dispose();
    });
    impact(to, from);
  };

  const explode = (s: Ship) => {
    s.alive = false;
    host.burst(s.obj.position, 0xffb35a, 16, UNITS[s.unit].tags.includes('titan') ? 2.4 : 1);
    host.flash(s.obj.position, 0xffd27a, 30);
    const spin = (Math.random() - 0.5) * 4;
    const s0 = s.obj.scale.x;
    host.animate(500, (k) => {
      s.obj.scale.setScalar(Math.max(0.01, s0 * (1 - k)));
      s.obj.rotation.z += spin * 0.05;
      s.obj.position.y -= 0.3;
    }, () => s.obj.removeFromParent());
  };

  /** Removes ships so each type shows about as many as it has left. */
  const applyLosses = (losses: Partial<Record<FactionId, Units>>) => {
    let any = false;
    for (const side of log.sides) {
      const u = alive.get(side.faction)!;
      for (const [id, n] of entries(losses[side.faction] ?? {})) u[id] = (u[id] ?? 0) - n;
      for (const [id, shown] of iconPlan(side.start)) {
        const keep = Math.ceil(((u[id] ?? 0) / (side.start[id] ?? 1)) * shown);
        ships
          .filter((x) => x.alive && x.faction === side.faction && x.unit === id)
          .slice(keep)
          .forEach((x, k) => {
            any = true;
            later(k * 80, () => explode(x));
          });
      }
    }
    if (any) sfx.boom();
    counts();
  };

  // Script: fly in, counter call-out, rounds of fire then losses, verdict, fly out.
  const t0 = 700;
  if (log.countered?.length) later(t0 - 200, () => callout(log.countered.includes(player) ? 'COUNTERED!' : 'TACTIC COUNTERED!', log.countered.includes(player) ? '#ff8a80' : '#8fe39a'));
  log.rounds.forEach((losses, r) => {
    const start = t0 + 250 + r * ROUND_MS;
    for (const side of log.sides) {
      const shooters = () => living(side.faction).filter((s) => SHOTS[s.unit].kind !== 'none');
      const volley = Math.min(10, Math.max(3, shooters().length));
      for (let k = 0; k < volley; k++) {
        later(start + Math.random() * (FIRE_MS - 120), () => {
          const from = pick(shooters());
          const to = pick(living(null, side.faction));
          if (from && to) shoot(from, to);
          if (k % 3 === 0) sfx.laser();
        });
      }
    }
    later(start + FIRE_MS, () => applyLosses(losses));
  });
  const end = t0 + 250 + log.rounds.length * ROUND_MS + 150;
  later(end, () => {
    const standing = log.sides.filter((s) => unitCount(alive.get(s.faction)!) > 0).map((s) => s.faction);
    const involved = log.sides.some((s) => s.faction === player);
    if (!involved) return callout(`${FACTION_NAMES[standing[0] ?? log.sides[0].faction]} prevail`, '#e8d39a', 1200);
    if (standing.length > 1) callout('STALEMATE', '#ffd27a', 1200);
    else if (standing.includes(player)) callout('VICTORY', '#8fe39a', 1200);
    else callout('DEFEAT', '#ff8a80', 1200);
    host.shockwave(center.clone().setY(30), 0xffd27a, 160);
  });

  const finish = () => {
    if (finished) return;
    finished = true;
    timers.forEach(clearTimeout);
    hud.classList.add('out');
    call.classList.add('out');
    host.animate(350, (k) => {
      (bubble.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
      for (const s of ships) if (s.alive) s.obj.scale.setScalar(Math.max(0.01, s.obj.scale.x * (1 - k * 0.2)));
    }, () => {
      group.removeFromParent();
      // Ship meshes share geometry with the map's fleets: only free what this playback made.
      for (const o of [bubble, ...ships.filter((s) => s.unit === 'garrison').map((s) => s.obj as THREE.Mesh)]) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
      hud.remove();
      call.remove();
    });
    resolveDone();
  };
  later(end + 1300, finish);
  return { done, skip: finish };
}
