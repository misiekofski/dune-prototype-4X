// Battle playback: a small window over the battle site where the two sides trade fire round by round,
// replaying the losses the sim recorded. Purely visual: the outcome is already decided.
import Phaser from 'phaser';
import { FACTION_NAMES, TACTICS, UNITS, type FactionId, type UnitId } from '@jihad/content';
import { entries, unitCount, type BattleLog, type Units } from '@jihad/sim';
import { sfx } from './sfx';
export { battleMode, logSize, lossesOf, toggleBattleMode } from './battlelog';

const ADD = Phaser.BlendModes.ADD;
const PANEL_W = 340;
const PANEL_H = 196;
const ICONS_PER_SIDE = 10;
const ROUND_MS = 600;
const FIRE_MS = 360; // shots fly during this part of a round, losses follow

// ---- Playback ----

interface Icon {
  img: Phaser.GameObjects.Image;
  unit: UnitId;
  faction: FactionId;
  x: number;
  y: number;
  alive: boolean;
}

export interface Playback {
  done: Promise<void>;
  skip(): void;
}

type ShotStyle = { color: number; width: number; kind: 'laser' | 'missile' | 'beam' | 'flak' | 'ram' | 'none' };
const SHOTS: Record<UnitId, ShotStyle> = {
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

/** Icons per unit type, about proportional to the side's mix; a garrison shows as at most 2 gun turrets. */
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

export function playBattle(scene: Phaser.Scene, log: BattleLog, cx: number, cy: number, title: string, player: FactionId): Playback {
  const timers: Phaser.Time.TimerEvent[] = [];
  let finished = false;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));
  const box = scene.add.container(cx, cy).setDepth(40).setAlpha(0).setScale(0.85);
  const fx = scene.add.container(cx, cy).setDepth(41);
  const later = (ms: number, fn: () => void) => timers.push(scene.time.delayedCall(ms, () => !finished && fn()));
  const finish = () => {
    if (finished) return;
    finished = true;
    timers.forEach((t) => t.remove(false));
    scene.tweens.add({ targets: [box, fx], alpha: 0, duration: 250, onComplete: () => (box.destroy(), fx.destroy()) });
    resolveDone();
  };

  // Window.
  const bg = scene.add.graphics();
  bg.fillStyle(0x07050a, 0.9).fillRoundedRect(-PANEL_W / 2, -PANEL_H / 2, PANEL_W, PANEL_H, 10);
  bg.lineStyle(1.5, 0xe0bb5c, 0.7).strokeRoundedRect(-PANEL_W / 2, -PANEL_H / 2, PANEL_W, PANEL_H, 10);
  const head = scene.add
    .text(0, -PANEL_H / 2 + 8, title, { fontFamily: 'Cinzel, Georgia, serif', fontSize: '13px', fontStyle: 'bold', color: '#e8d39a' })
    .setOrigin(0.5, 0);
  box.add([bg, head]);
  const tacName = (f: FactionId) => {
    const t = TACTICS.find((x) => x.id === log.tactics?.[f]);
    return t ? `${t.icon} ${t.name}${log.countered?.includes(f) ? ' ✗' : ''}` : 'Line of battle';
  };
  const other = log.sides.find((x) => x.faction !== player)?.faction ?? log.sides[1]?.faction;
  if (log.tactics && Object.keys(log.tactics).length) {
    const sub = scene.add
      .text(0, -PANEL_H / 2 + 26, `${tacName(player)}  vs  ${other ? tacName(other) : ''}`, { fontFamily: 'Barlow Semi Condensed, sans-serif', fontSize: '12px', color: '#cfc2a4' })
      .setOrigin(0.5, 0);
    box.add(sub);
  }

  // Sides: the player on the left, everyone else on the right.
  const left = log.sides.filter((s) => s.faction === player);
  const right = log.sides.filter((s) => s.faction !== player);
  const ordered = left.length ? [left, right] : [log.sides.slice(0, 1), log.sides.slice(1)];
  const icons: Icon[] = [];
  const counters = new Map<FactionId, Phaser.GameObjects.Text>();
  const alive = new Map<FactionId, Units>(log.sides.map((s) => [s.faction, { ...s.start }]));
  ordered.forEach((group, sideIdx) => {
    const dir = sideIdx === 0 ? -1 : 1;
    let slot = 0;
    group.forEach((side, gi) => {
      for (const [unit, n] of iconPlan(side.start)) {
        for (let i = 0; i < n; i++, slot++) {
          const col = Math.floor(slot / 5);
          const row = slot % 5;
          const x = dir * (40 + col * 46 + (row % 2) * 12);
          const y = -40 + row * 22; // below the title and the tactics line
          const titan = UNITS[unit].tags.includes('titan');
          const big = unit === 'ballista' || unit === 'warship' || unit === 'monitor';
          const key = unit === 'garrison' ? 'ring' : `ship-${unit}`;
          const img = scene.add.image(x, y, key).setFlipX(dir > 0);
          if (unit === 'garrison') img.setDisplaySize(16, 16).setTint(0xffd27a); // planetary gun turret
          else if (titan) img.setDisplaySize(64, 32);
          else img.setDisplaySize(big ? 42 : 30, big ? 21 : 15);
          box.add(img);
          icons.push({ img, unit, faction: side.faction, x, y, alive: true });
        }
      }
      const count = scene.add
        .text(dir * 100, PANEL_H / 2 - 22 - gi * 14, '', { fontFamily: 'Cinzel, Georgia, serif', fontSize: '11px', fontStyle: 'bold', color: side.faction === 'league' ? '#9fd1ff' : side.faction === 'machines' ? '#ff9a92' : '#e8d39a' })
        .setOrigin(0.5, 0);
      counters.set(side.faction, count);
      box.add(count);
    });
  });
  const updateCounts = () => {
    for (const [f, t] of counters) {
      const u = alive.get(f)!;
      const garrison = u.garrison ?? 0;
      const ships = unitCount(u) - garrison;
      t.setText(`${FACTION_NAMES[f].split(' ')[0]}: ${ships} ships${garrison ? ` · ⛨${garrison}` : ''}`);
    }
  };
  updateCounts();

  const living = (f: FactionId | null, not?: FactionId) => icons.filter((i) => i.alive && (f ? i.faction === f : i.faction !== not));
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

  const shoot = (from: Icon, to: Icon) => {
    const s = SHOTS[from.unit];
    const [x1, y1, x2, y2] = [from.x, from.y, to.x, to.y];
    if (s.kind === 'none') return;
    if (s.kind === 'ram') {
      scene.tweens.add({ targets: from.img, x: from.x + (to.x - from.x) * 0.35, duration: 140, yoyo: true, ease: 'Quad.easeIn' });
      later(140, () => impact(to, from));
      return;
    }
    if (s.kind === 'missile' || s.kind === 'flak') {
      const m = scene.add.image(x1, y1, 'spark').setBlendMode(ADD).setTint(s.color).setScale(s.kind === 'flak' ? 0.4 : 0.6);
      fx.add(m);
      const arc = (Math.random() - 0.5) * 60;
      scene.tweens.addCounter({
        from: 0,
        to: 1,
        duration: 260,
        onUpdate: (tw) => {
          const k = tw.getValue() ?? 0;
          m.setPosition(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k + Math.sin(k * Math.PI) * arc);
        },
        onComplete: () => {
          m.destroy();
          if (!finished) impact(to, from);
        },
      });
      return;
    }
    const g = scene.add.graphics().setBlendMode(ADD);
    g.lineStyle(s.width, s.color, 1).lineBetween(x1, y1, x2, y2);
    if (s.kind === 'beam') g.lineStyle(s.width * 2.5, s.color, 0.25).lineBetween(x1, y1, x2, y2);
    fx.add(g);
    scene.tweens.add({ targets: g, alpha: 0, duration: s.kind === 'beam' ? 320 : 160, onComplete: () => g.destroy() });
    impact(to, from);
  };

  /** Shielded League hulls shimmer blue against machine fire; anything else flashes white. */
  const impact = (to: Icon, from: Icon) => {
    if (!to.img.active || !to.alive) return;
    const shielded = UNITS[to.unit].tags.includes('shielded') && UNITS[from.unit].tags.includes('robotic');
    if (shielded) {
      const ring = scene.add.image(to.x, to.y, 'shield').setDisplaySize(40, 40).setTint(0x8fd0ff).setBlendMode(ADD).setAlpha(0.9);
      fx.add(ring);
      scene.tweens.add({ targets: ring, alpha: 0, scale: ring.scale * 1.3, duration: 260, onComplete: () => ring.destroy() });
    } else {
      to.img.setTintFill(0xffffff);
      later(60, () => (to.unit === 'garrison' ? to.img.setTint(0xffd27a) : to.img.clearTint()));
    }
  };

  const explode = (icon: Icon) => {
    icon.alive = false;
    const burst = scene.add
      .particles(icon.x, icon.y, 'spark', { lifespan: { min: 250, max: 650 }, speed: { min: 20, max: 110 }, scale: { start: 0.6, end: 0 }, tint: [0xffffff, 0xffd27a, 0xff8a4a], blendMode: ADD, emitting: false })
      .setDepth(42);
    fx.add(burst);
    burst.explode(14);
    later(700, () => burst.destroy());
    scene.tweens.add({ targets: icon.img, alpha: 0, scale: icon.img.scale * 1.5, angle: Phaser.Math.Between(-40, 40), duration: 300, ease: 'Cubic.easeOut' });
  };

  /** Removes icons so each unit type shows about as many as it has ships left. */
  const applyLosses = (losses: Partial<Record<FactionId, Units>>) => {
    let any = false;
    for (const side of log.sides) {
      const u = alive.get(side.faction)!;
      for (const [id, n] of entries(losses[side.faction] ?? {})) u[id] = (u[id] ?? 0) - n;
      const plan = new Map(iconPlan(side.start));
      for (const [id, shown] of plan) {
        const keep = Math.ceil(((u[id] ?? 0) / (side.start[id] ?? 1)) * shown);
        const mine = icons.filter((i) => i.alive && i.faction === side.faction && i.unit === id);
        mine.slice(keep).forEach((i, k) => {
          any = true;
          later(k * 70, () => explode(i));
        });
      }
    }
    if (any) sfx.boom();
    updateCounts();
  };

  // Script: fade in, then each recorded round: volleys, then losses. Then the verdict.
  scene.tweens.add({ targets: box, alpha: 1, scale: 1, duration: 260, ease: 'Back.easeOut' });
  if (log.countered?.length) {
    later(300, () => {
      const mine = log.countered.includes(player);
      const call = scene.add
        .text(0, -18, mine ? 'COUNTERED!' : 'TACTIC COUNTERED!', { fontFamily: 'Cinzel, Georgia, serif', fontSize: '20px', fontStyle: 'bold', color: mine ? '#ff8a80' : '#8fe39a', stroke: '#05060a', strokeThickness: 4 })
        .setOrigin(0.5)
        .setScale(0.5);
      fx.add(call);
      scene.tweens.add({ targets: call, scale: 1, duration: 250, ease: 'Back.easeOut' });
      scene.tweens.add({ targets: call, alpha: 0, delay: 700, duration: 300 });
    });
  }
  log.rounds.forEach((losses, r) => {
    const t0 = 350 + r * ROUND_MS;
    for (const side of log.sides) {
      const shooters = () => living(side.faction).filter((i) => SHOTS[i.unit].kind !== 'none');
      const volley = Math.min(8, Math.max(2, shooters().length));
      for (let k = 0; k < volley; k++) {
        later(t0 + Math.random() * (FIRE_MS - 200), () => {
          const from = pick(shooters());
          const to = pick(living(null, side.faction));
          if (from && to) shoot(from, to);
          if (k % 3 === 0) sfx.laser();
        });
      }
    }
    later(t0 + FIRE_MS, () => applyLosses(losses));
  });
  const end = 350 + log.rounds.length * ROUND_MS + 150;
  later(end, () => {
    const standing = log.sides.filter((s) => unitCount(alive.get(s.faction)!) > 0).map((s) => s.faction);
    const mine = standing.includes(player);
    const involved = log.sides.some((s) => s.faction === player);
    const [text, color] = !involved
      ? [`${FACTION_NAMES[standing[0] ?? log.sides[0].faction]} prevail`, '#e8d39a']
      : standing.length > 1
        ? ['STALEMATE', '#ffd27a']
        : mine
          ? ['VICTORY', '#8fe39a']
          : ['DEFEAT', '#ff8a80'];
    const verdict = scene.add
      .text(0, 4, text, { fontFamily: 'Cinzel, Georgia, serif', fontSize: '26px', fontStyle: 'bold', color, stroke: '#05060a', strokeThickness: 5 })
      .setOrigin(0.5)
      .setScale(0.5);
    fx.add(verdict);
    scene.tweens.add({ targets: verdict, scale: 1, duration: 300, ease: 'Back.easeOut' });
  });
  later(end + 700, finish);
  return { done, skip: finish };
}
