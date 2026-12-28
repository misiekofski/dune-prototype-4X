import Phaser from 'phaser';
import { CHAPTERS, FACTION_NAMES, LEAGUE_CHEERS, OMNIUS_TAUNTS, UNITS, type FactionId, type UnitId } from '@jihad/content';
import { entries, findPath, unitCount, type Fleet, type StarSystem, type TurnReport } from '@jihad/sim';
import { PLANET_LOOKS, effectCanvases, planetCanvas, shipCanvas, type Look, type ShipId } from './art';
import { sfx } from './sfx';
import { cachedOdds, threats } from './advisor';
import { newCampaign, showChapter, showDecision } from './intro';
import { PLAYER, busy, command, hero, select, setBusy, store } from './store';
import { hideTip, showOverlay, showTip, toast } from './ui';

export const W = 1200;
export const H = 800;
const px = (x: number) => 50 + x * (W - 100);
const py = (y: number) => 40 + y * (H - 90);

const MOVE_MS = 1400;
const BATTLE_MS = 1600; // per battle; battles play one after another
const ADD = Phaser.BlendModes.ADD;

const OWNER_COLOR: Record<FactionId, number> = { league: 0x4fa3ff, machines: 0xff4a3a, unallied: 0xd9b45a };
const OWNER_CSS: Record<FactionId, string> = { league: '#9fd1ff', machines: '#ff9a92', unallied: '#e8d39a' };
const NAMED_LOOK: Record<string, Look> = {
  salusa: 'ocean', poritrin: 'ocean', rossak: 'jungle', ginaz: 'ocean', arrakis: 'desert', harmonthep: 'gas',
  anbus: 'desert', tlulax: 'rock', richese: 'ice', bela: 'gas', giedi: 'rock', corrin: 'lava',
};
const LOOKS = Object.keys(PLANET_LOOKS) as Look[];
const lookOf = (id: string) => NAMED_LOOK[id] ?? LOOKS[[...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % LOOKS.length];
// Size is fixed at first sight so planets don't resize when an Industrial Complex raises industry.
const radii = new Map<string, number>();
const radiusOf = (s: StarSystem) => {
  if (!radii.has(s.id)) radii.set(s.id, s.capital ? 18 : 8 + s.industry * 1.6);
  return radii.get(s.id)!;
};
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

interface FleetView {
  box: Phaser.GameObjects.Container;
  ships: Phaser.GameObjects.Container;
  label: Phaser.GameObjects.Text;
  ring: Phaser.GameObjects.Arc;
  owner: FactionId;
  sig: string;
}

export class MapScene extends Phaser.Scene {
  private halos = new Map<string, Phaser.GameObjects.Image>();
  private capRings = new Map<string, Phaser.GameObjects.Image>();
  private fleets = new Map<string, FleetView>();
  private orbiters: { id: string; img: Phaser.GameObjects.Image; x: number; y: number; r: number; phase: number }[] = [];
  private shields = new Map<string, Phaser.GameObjects.Image>(); // fortress bubbles
  private lanes!: Phaser.GameObjects.Graphics;
  private paths!: Phaser.GameObjects.Graphics;
  private selRing!: Phaser.GameObjects.Image;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private preview: string[] | null = null;
  private lastTaunt = '';
  private seed = 0;
  private turn = 0;
  private downAt = { x: 0, y: 0 };
  private dragged = false;
  private merging = new Map<string, string>(); // fleet id -> id it merged into (this turn)
  private markers: Phaser.GameObjects.GameObject[] = []; // objective rings + threat labels, rebuilt on refresh
  private knownThreats = new Set<string>();

  constructor() {
    super('map');
  }

  create() {
    // Phaser reuses this instance on scene.restart(), so reset per-run state.
    if (busy) setBusy(false); // a restart cancels any running turn animation
    this.halos.clear();
    this.shields.clear();
    radii.clear();
    this.capRings.clear();
    this.fleets.clear();
    this.orbiters = [];
    this.preview = null;
    this.merging.clear();
    this.markers = [];
    this.knownThreats = new Set(threats(store.game).map((t) => t.fleetId));
    this.seed = store.game.seed;
    this.turn = store.game.turn;

    this.registerTextures();
    this.drawBackground();
    this.lanes = this.add.graphics();
    this.paths = this.add.graphics();
    for (const sys of store.game.systems) this.addSystem(sys);
    this.selRing = this.add.image(0, 0, 'selring').setVisible(false).setAlpha(0.9);
    this.tweens.add({ targets: this.selRing, angle: 360, duration: 9000, repeat: -1 });
    this.sparks = this.add
      .particles(0, 0, 'spark', {
        lifespan: { min: 300, max: 800 },
        speed: { min: 30, max: 200 },
        scale: { start: 0.8, end: 0 },
        alpha: { start: 1, end: 0 },
        tint: [0xffffff, 0xffd27a, 0xff8a4a],
        blendMode: ADD,
        emitting: false,
      })
      .setDepth(20);
    this.setupCamera();
    this.refresh();
  }

  /** Called on every store change. */
  sync() {
    if (store.game.seed !== this.seed) {
      this.scene.restart();
      return;
    }
    if (store.game.turn !== this.turn && store.report) {
      this.turn = store.game.turn;
      this.animateTurn(store.report);
    } else if (!busy) this.refresh(); // mid-animation refreshes would remove dead fleets too early
  }

  // ---------- building ----------

  private registerTextures() {
    const add = (key: string, cv: HTMLCanvasElement) => this.textures.exists(key) || this.textures.addCanvas(key, cv);
    for (const [key, cv] of Object.entries(effectCanvases())) add(key, cv);
    for (const look of LOOKS) add(`planet-${look}`, planetCanvas(look));
    for (const id of ['frigate', 'ballista', 'robotShip', 'warship'] as ShipId[]) add(`ship-${id}`, shipCanvas(id));
  }

  private drawBackground() {
    for (let i = 0; i < 7; i++) {
      const n = this.add
        .image(Math.random() * W, Math.random() * H, 'nebula')
        .setTint(pick([0x8a4a1f, 0x6a2f14, 0x9c5a22, 0x3a2a5f, 0x5a3a1a]))
        .setAlpha(0.22)
        .setScale(2.5 + Math.random() * 2.5)
        .setBlendMode(ADD)
        .setScrollFactor(0.4)
        .setAngle(Math.random() * 360);
      this.tweens.add({ targets: n, angle: n.angle + pick([-25, 25]), duration: 90000, yoyo: true, repeat: -1 });
    }
    for (const [count, factor, maxR, alpha] of [[320, 0.15, 0.9, 0.5], [120, 0.35, 1.5, 0.8]] as const) {
      const g = this.add.graphics().setScrollFactor(factor);
      for (let i = 0; i < count; i++) {
        g.fillStyle(0xffffff, 0.1 + Math.random() * alpha);
        g.fillCircle(Math.random() * W, Math.random() * H, 0.3 + Math.random() * maxR);
      }
    }
    for (let i = 0; i < 40; i++) {
      const s = this.add
        .image(Math.random() * W, Math.random() * H, 'spark')
        .setScale(0.3 + Math.random() * 0.6)
        .setBlendMode(ADD)
        .setScrollFactor(0.6)
        .setTint(pick([0xffffff, 0xbfd9ff, 0xffe2b0]));
      this.tweens.add({ targets: s, alpha: { from: 1, to: 0.1 }, duration: 800 + Math.random() * 2400, yoyo: true, repeat: -1, delay: Math.random() * 2000 });
    }
  }

  private addSystem(sys: StarSystem) {
    const x = px(sys.x);
    const y = py(sys.y);
    const r = radiusOf(sys);
    const halo = this.add.image(x, y, 'glow').setDisplaySize(r * 7, r * 7).setBlendMode(ADD);
    this.tweens.add({ targets: halo, alpha: { from: 0.35, to: 0.75 }, duration: 1600 + Math.random() * 1600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.halos.set(sys.id, halo);
    if (sys.capital) {
      const ring = this.add.image(x, y, 'ring').setDisplaySize(r * 3.6, r * 1.1).setAngle(-14).setAlpha(0.75);
      this.capRings.set(sys.id, ring);
    }
    const planet = this.add.image(x, y, `planet-${lookOf(sys.id)}`).setDisplaySize(r * 2, r * 2);
    this.tweens.add({ targets: planet, angle: 360, duration: 50000 + Math.random() * 70000, repeat: -1 });
    this.add.image(x, y, 'shade').setDisplaySize(r * 2, r * 2);
    const shield = this.add.image(x, y, 'shield').setDisplaySize(r * 3.4, r * 3.4).setBlendMode(ADD).setVisible(false);
    this.tweens.add({ targets: shield, scale: shield.scale * 1.06, duration: 2200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.shields.set(sys.id, shield);
    const isHome = sys.id === hero().home;
    const baseColor = isHome ? hero().color : '#c8cdd8';
    const label = this.add
      .text(x, y + r + 6, isHome ? `★ ${sys.name}` : sys.name, {
        fontFamily: 'Cinzel, Georgia, serif',
        fontSize: '12px',
        fontStyle: isHome ? 'bold' : 'normal',
        color: baseColor,
        stroke: '#05060a',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 0);
    this.add
      .circle(x, y, Math.max(22, r + 8), 0, 0)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', (p: Phaser.Input.Pointer) => {
        label.setColor('#ffffff');
        this.hoverSystem(sys.id, p);
      })
      .on('pointermove', (p: Phaser.Input.Pointer) => this.hoverSystem(sys.id, p))
      .on('pointerout', () => {
        label.setColor(baseColor);
        this.preview = null;
        hideTip();
      })
      .on('pointerup', () => !this.dragged && this.onSystemClick(sys.id));
  }

  private addFleet(f: Fleet, fadeIn: boolean): FleetView {
    const p = this.slotOf(f);
    const ships = this.add.container(0, 0).setRotation(f.owner === 'league' ? 0 : Math.PI);
    const ring = this.add.circle(0, 0, 30).setStrokeStyle(2, 0x9fd1ff, 0.9).setVisible(false);
    const base = this.add.image(0, 0, 'glow').setDisplaySize(70, 46).setTint(OWNER_COLOR[f.owner]).setBlendMode(ADD).setAlpha(0.35);
    const label = this.add
      .text(0, 18, '', { fontFamily: 'Cinzel, Georgia, serif', fontSize: '12px', fontStyle: 'bold', color: OWNER_CSS[f.owner], stroke: '#05060a', strokeThickness: 3 })
      .setOrigin(0.5, 0);
    const box = this.add.container(p.x, p.y, [base, ring, ships, label]).setSize(60, 46).setDepth(10).setAlpha(fadeIn ? 0 : 1);
    box
      .setInteractive({ useHandCursor: true })
      .on('pointerover', (ptr: Phaser.Input.Pointer) => this.hoverFleet(f.id, ptr))
      .on('pointermove', (ptr: Phaser.Input.Pointer) => this.hoverFleet(f.id, ptr))
      .on('pointerout', hideTip)
      .on('pointerup', () => !this.dragged && this.onFleetClick(f.id));
    if (fadeIn) this.tweens.add({ targets: box, alpha: 1, duration: 500 });
    this.tweens.add({ targets: ships, y: { from: -1.5, to: 1.5 }, duration: 1300 + Math.random() * 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const v = { box, ships, label, ring, owner: f.owner, sig: '' };
    this.fleets.set(f.id, v);
    return v;
  }

  /** Lead ship is the heaviest type present, escorts behind in a V. */
  private buildShips(v: FleetView, f: Fleet) {
    v.ships.removeAll(true);
    const [big, small]: ShipId[] = f.owner === 'league' ? ['ballista', 'frigate'] : ['warship', 'robotShip'];
    const list: ShipId[] = [...Array(Math.min(f.units[big] ?? 0, 2)).fill(big), ...Array(Math.min(f.units[small] ?? 0, 5)).fill(small)].slice(0, 5);
    const slots = [[4, 0], [-14, -12], [-14, 12], [-28, -22], [-28, 22]];
    if (f.owner === 'league') {
      const shield = this.add.image(-8, 0, 'shield').setDisplaySize(76, 62).setTint(0x8fd0ff).setBlendMode(ADD).setAlpha(0.3);
      this.tweens.add({ targets: shield, alpha: { from: 0.15, to: 0.4 }, duration: 1500, yoyo: true, repeat: -1 });
      v.ships.add(shield);
    }
    list
      .map((id, i) => ({ id, x: slots[i][0], y: slots[i][1] }))
      .reverse() // draw escorts first so the lead ship is on top
      .forEach(({ id, x, y }) => {
        const w = id === big ? 46 : 30;
        const engine = this.add.image(x - w / 2, y, 'glow').setDisplaySize(w * 0.6, w * 0.6).setBlendMode(ADD).setTint(f.owner === 'league' ? 0x5fc8ff : 0xff6a3a);
        this.tweens.add({ targets: engine, alpha: { from: 0.4, to: 1 }, duration: 90 + Math.random() * 80, yoyo: true, repeat: -1 });
        v.ships.add([engine, this.add.image(x, y, `ship-${id}`).setDisplaySize(w, w / 2)]);
      });
  }

  // ---------- state -> visuals ----------

  private refresh() {
    const { game, selectedSystem, selectedFleet } = store;
    const pos = new Map(game.systems.map((s) => [s.id, s]));

    this.lanes.clear();
    for (const [a, b] of game.lanes) {
      const A = pos.get(a)!;
      const B = pos.get(b)!;
      const color = A.owner === B.owner ? OWNER_COLOR[A.owner] : 0x5a4630;
      this.lanes.lineStyle(6, color, 0.07).lineBetween(px(A.x), py(A.y), px(B.x), py(B.y));
      this.lanes.lineStyle(1.5, color, A.owner === B.owner ? 0.5 : 0.35).lineBetween(px(A.x), py(A.y), px(B.x), py(B.y));
    }

    for (const sys of game.systems) {
      this.halos.get(sys.id)!.setTint(OWNER_COLOR[sys.owner]);
      this.capRings.get(sys.id)?.setTint(OWNER_COLOR[sys.owner]);
      this.shields.get(sys.id)!.setVisible(sys.upgrades.fortress > 0).setTint(OWNER_COLOR[sys.owner]).setAlpha(0.25 + 0.2 * sys.upgrades.fortress);
      if (sys.shipyard && !this.orbiters.some((o) => o.id === sys.id)) {
        const x = px(sys.x);
        const y = py(sys.y);
        this.orbiters.push({ id: sys.id, img: this.add.image(x, y, 'station').setScale(0.55), x, y, r: radiusOf(sys) + 9, phase: Math.random() * 6.3 });
      }
    }

    const sel = game.systems.find((s) => s.id === selectedSystem);
    this.selRing.setVisible(!!sel);
    if (sel) this.selRing.setPosition(px(sel.x), py(sel.y)).setDisplaySize(radiusOf(sel) * 2 + 22, radiusOf(sel) * 2 + 22);

    const alive = new Set(game.fleets.map((f) => f.id));
    const firstDraw = this.fleets.size === 0;
    for (const [id, v] of this.fleets) if (!alive.has(id)) this.destroyFleet(id, v);
    for (const f of game.fleets) {
      const v = this.fleets.get(f.id) ?? this.addFleet(f, !firstDraw);
      const sig = JSON.stringify(f.units);
      if (sig !== v.sig) {
        this.buildShips(v, f);
        v.sig = sig;
      }
      v.label.setText(`${unitCount(f.units)}`);
      v.ring.setVisible(f.id === selectedFleet);
      const p = this.slotOf(f);
      if (!this.tweens.isTweening(v.box) && Phaser.Math.Distance.Between(v.box.x, v.box.y, p.x, p.y) > 1) {
        this.tweens.add({ targets: v.box, x: p.x, y: p.y, duration: 300, ease: 'Sine.easeOut' });
      }
    }

    this.drawMarkers();

    if (store.focusSystem) {
      const s = pos.get(store.focusSystem);
      store.focusSystem = null;
      if (s) this.cameras.main.pan(px(s.x), py(s.y), 400, 'Sine.easeInOut');
    }
  }

  private slotOf(f: Fleet) {
    const sys = store.game.systems.find((s) => s.id === f.systemId)!;
    const same = store.game.fleets.filter((o) => o.systemId === f.systemId && o.owner === f.owner).sort((a, b) => a.id.localeCompare(b.id));
    const i = Math.max(0, same.findIndex((o) => o.id === f.id));
    // League on the left, machines on the right, filling upward first to keep the name label below clear.
    const off = [0.3, 1.0, -0.4, 1.65, -1.0][i % 5];
    const ang = f.owner === 'league' ? Math.PI + off : -off;
    const r = radiusOf(sys) + 38;
    return { x: px(sys.x) + Math.cos(ang) * r, y: py(sys.y) + Math.sin(ang) * r };
  }

  private destroyFleet(id: string, v: FleetView) {
    this.fleets.delete(id);
    const into = this.fleets.get(this.merging.get(id) ?? '');
    if (into) {
      // Merged, not destroyed: glide into the other fleet and fade.
      this.tweens.add({ targets: v.box, x: into.box.x, y: into.box.y, alpha: 0, duration: 500, onComplete: () => v.box.destroy() });
      return;
    }
    this.sparks.explode(24, v.box.x, v.box.y);
    sfx.boom();
    this.tweens.add({ targets: v.box, alpha: 0, scale: 1.5, duration: 400, onComplete: () => v.box.destroy() });
  }

  /** Gold rings on chapter objectives, red warnings on worlds under threat. */
  private drawMarkers() {
    this.markers.forEach((m) => m.destroy());
    this.markers = [];
    const { game } = store;
    const label = (x: number, y: number, text: string, color: string) =>
      this.add
        .text(x, y, text, { fontFamily: 'Cinzel, Georgia, serif', fontSize: '11px', fontStyle: 'bold', color, stroke: '#05060a', strokeThickness: 3 })
        .setOrigin(0.5, 1)
        .setDepth(8);

    const ch = CHAPTERS[game.chapter];
    for (const o of ch?.objectives ?? []) {
      const ids = o.kind === 'capture' ? (game.systems.find((s) => s.id === o.system)?.owner === PLAYER ? [] : [o.system]) : o.kind === 'hold' ? o.systems : [];
      for (const id of ids) {
        const sys = game.systems.find((s) => s.id === id)!;
        const x = px(sys.x);
        const y = py(sys.y);
        const r = radiusOf(sys);
        const ring = this.add.image(x, y, 'ring').setTint(0xe0bb5c).setDisplaySize(r * 2 + 30, r * 2 + 30).setDepth(7);
        this.tweens.add({ targets: ring, alpha: { from: 1, to: 0.3 }, scale: ring.scale * 1.12, duration: 900, yoyo: true, repeat: -1 });
        this.markers.push(ring, label(x, y - r - 18, o.kind === 'capture' ? '★ OBJECTIVE' : '★ HOLD', '#e0bb5c'));
      }
    }

    const byTarget = new Map<string, { size: number; turns: number }>();
    for (const t of threats(game)) {
      const cur = byTarget.get(t.target);
      byTarget.set(t.target, { size: (cur?.size ?? 0) + t.size, turns: Math.min(cur?.turns ?? 99, t.turns) });
    }
    for (const [id, t] of byTarget) {
      const sys = game.systems.find((s) => s.id === id)!;
      const text = label(px(sys.x), py(sys.y) + radiusOf(sys) + 34, `⚠ ${t.size} ships in ${t.turns}`, '#ff8a80').setOrigin(0.5, 0);
      this.tweens.add({ targets: text, alpha: { from: 1, to: 0.4 }, duration: 600, yoyo: true, repeat: -1 });
      this.markers.push(text);
    }
  }

  // ---------- turn animation ----------

  private animateTurn(report: TurnReport) {
    const game = store.game;
    setBusy(true);
    this.merging = new Map((report.merged ?? []).map((m) => [m.from, m.into]));
    const moves = report.moves ?? []; // old saves have no structured report
    for (const m of moves) {
      const v = this.fleets.get(m.fleetId);
      if (!v) continue;
      const f = game.fleets.find((x) => x.id === m.fleetId);
      const sys = game.systems.find((s) => s.id === m.to)!;
      this.flyTo(v, f ? this.slotOf(f) : { x: px(sys.x) + (v.owner === 'league' ? -26 : 26), y: py(sys.y) });
    }
    if (moves.length) sfx.whoosh();

    const battles = report.battles ?? [];
    this.time.delayedCall(moves.length ? MOVE_MS : 0, () => {
      battles.forEach((id, i) => this.time.delayedCall(i * BATTLE_MS, () => this.battleFx(id)));
      this.time.delayedCall(battles.length * BATTLE_MS, () => {
        for (const id of report.captures ?? []) this.captureFx(id);
        setBusy(false);
        this.afterTurn(report);
      });
    });
  }

  private afterTurn(report: TurnReport) {
    const { game } = store;
    if (game.winner) {
      const won = game.winner === PLAYER;
      (won ? sfx.capture : sfx.lost)();
      const name = hero().name;
      showOverlay(
        won ? 'Victory' : 'Defeat',
        won
          ? `Corrin burns. The Evermind is broken, and ${name} will be remembered for ten thousand years.`
          : `Salusa Secundus has fallen. ${name}'s Jihad ends in fire, and Omnius rules the known universe.`,
        won,
        () => newCampaign(false),
      );
      return;
    }
    // Chapter card first (if any), then the turn's dilemma (if any).
    if (report.chapterComplete != null) {
      sfx.capture();
      showChapter(game.chapter, report.chapterComplete, () => showDecision());
    } else showDecision();
    sfx.turn();
    toast(`<b>Turn ${game.turn}</b>`, 'info', 1800);
    for (const t of threats(game)) {
      if (this.knownThreats.has(t.fleetId)) continue;
      this.knownThreats.add(t.fleetId);
      toast(`⚠ <b>${t.size} machine ships</b> are heading for <b>${game.systems.find((s) => s.id === t.target)?.name}</b>. They arrive in ${t.turns} turn${t.turns > 1 ? 's' : ''}.`, 'bad', 6000);
    }
    if (Math.random() < 0.3) {
      const taunts = OMNIUS_TAUNTS.filter((t) => t !== this.lastTaunt);
      this.lastTaunt = pick(taunts);
      toast(`<b>OMNIUS:</b> ${this.lastTaunt}`, 'omnius', 5000);
    }
  }

  private flyTo(v: FleetView, t: { x: number; y: number }) {
    this.tweens.killTweensOf(v.box);
    v.box.setAlpha(1);
    this.tweens.add({ targets: v.ships, rotation: Math.atan2(t.y - v.box.y, t.x - v.box.x), duration: 200 });
    const trail = this.add
      .particles(0, 0, 'spark', {
        follow: v.box,
        lifespan: 450,
        speed: 0,
        scale: { start: 0.45, end: 0 },
        alpha: { start: 0.8, end: 0 },
        frequency: 20,
        tint: OWNER_COLOR[v.owner],
        blendMode: ADD,
      })
      .setDepth(9);
    this.tweens.add({
      targets: v.box,
      x: t.x,
      y: t.y,
      duration: MOVE_MS,
      ease: 'Cubic.easeInOut',
      onComplete: () => {
        trail.stop();
        this.time.delayedCall(500, () => trail.destroy());
      },
    });
  }

  private battleFx(systemId: string) {
    const sys = store.game.systems.find((s) => s.id === systemId)!;
    const x = px(sys.x);
    const y = py(sys.y);
    const r = radiusOf(sys) + 26;
    this.cameras.main.shake(250, 0.004);
    this.floatText(x, y - r - 10, 'BATTLE', '#ffd27a');
    for (let i = 0; i < 18; i++) {
      this.time.delayedCall(i * 50, () => {
        const a1 = Math.random() * Math.PI * 2;
        const a2 = a1 + Math.PI + (Math.random() - 0.5) * 1.2;
        const [x2, y2] = [x + Math.cos(a2) * r * 0.8, y + Math.sin(a2) * r * 0.8];
        const g = this.add.graphics().setDepth(19).setBlendMode(ADD);
        g.lineStyle(2, i % 2 ? 0x8fd8ff : 0xff6a4a, 1).lineBetween(x + Math.cos(a1) * r, y + Math.sin(a1) * r, x2, y2);
        this.tweens.add({ targets: g, alpha: 0, duration: 260, onComplete: () => g.destroy() });
        this.sparks.explode(6, x2, y2);
        if (i % 3 === 0) sfx.laser();
      });
    }
    this.time.delayedCall(900, () => {
      sfx.boom();
      this.sparks.explode(40, x, y);
      const flash = this.add.image(x, y, 'glow').setBlendMode(ADD).setTint(0xffd27a).setScale(0.2).setDepth(19);
      this.tweens.add({ targets: flash, scale: 1.3, alpha: 0, duration: 450, onComplete: () => flash.destroy() });
    });
  }

  private captureFx(systemId: string) {
    const sys = store.game.systems.find((s) => s.id === systemId)!;
    const x = px(sys.x);
    const y = py(sys.y);
    const wave = this.add.image(x, y, 'ring').setTint(OWNER_COLOR[sys.owner]).setScale(0.15).setDepth(18).setBlendMode(ADD);
    this.tweens.add({ targets: wave, scale: 1.4, alpha: 0, duration: 800, ease: 'Cubic.easeOut', onComplete: () => wave.destroy() });
    this.floatText(x, y - radiusOf(sys) - 14, sys.owner === PLAYER ? 'LIBERATED' : 'ASSIMILATED', OWNER_CSS[sys.owner]);
    if (sys.owner === PLAYER) {
      sfx.capture();
      const h = hero();
      toast(`<b>${sys.name} captured!</b> ${h.name.split(' ')[0]}: "${pick([...h.quotes, ...LEAGUE_CHEERS])}"`, 'good');
    } else {
      sfx.lost();
      toast(`<b>${sys.name}</b> has fallen to the ${FACTION_NAMES[sys.owner]}.`, 'bad');
    }
  }

  private floatText(x: number, y: number, text: string, color: string) {
    const t = this.add
      .text(x, y, text, { fontFamily: 'Cinzel, Georgia, serif', fontSize: '14px', fontStyle: 'bold', color, stroke: '#05060a', strokeThickness: 4 })
      .setOrigin(0.5)
      .setDepth(21);
    this.tweens.add({ targets: t, y: y - 26, alpha: { from: 1, to: 0 }, duration: 1400, ease: 'Sine.easeOut', onComplete: () => t.destroy() });
  }

  // ---------- input ----------

  private setupCamera() {
    const cam = this.cameras.main;
    cam.setBounds(0, 0, W, H);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.downAt = { x: p.x, y: p.y };
      this.dragged = false;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown) return;
      if (Phaser.Math.Distance.Between(p.x, p.y, this.downAt.x, this.downAt.y) > 6) this.dragged = true;
      if (!this.dragged) return;
      cam.scrollX -= (p.x - p.prevPosition.x) / cam.zoom;
      cam.scrollY -= (p.y - p.prevPosition.y) / cam.zoom;
    });
    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      const z = Phaser.Math.Clamp(cam.zoom * (dy > 0 ? 0.88 : 1.14), 1, 3);
      // Keep the world point under the cursor fixed while zooming.
      const wx = cam.scrollX + W / 2 + (p.x - W / 2) / cam.zoom;
      const wy = cam.scrollY + H / 2 + (p.y - H / 2) / cam.zoom;
      cam.setZoom(z);
      cam.setScroll(wx - W / 2 - (p.x - W / 2) / z, wy - H / 2 - (p.y - H / 2) / z);
    });
    // Leaving the canvas fires no pointerout on objects, so clear hover state here.
    this.input.on('gameout', () => {
      this.preview = null;
      hideTip();
    });
    this.input.on('pointerup', (_p: Phaser.Input.Pointer, over: unknown[]) => {
      if (!over.length && !this.dragged) select(null);
    });
  }

  private onSystemClick(systemId: string) {
    const fleet = store.game.fleets.find((f) => f.id === store.selectedFleet);
    if (fleet && systemId !== fleet.systemId) command({ type: 'move', fleetId: fleet.id, to: systemId });
    else {
      sfx.click();
      select(systemId);
    }
  }

  private onFleetClick(fleetId: string) {
    const f = store.game.fleets.find((x) => x.id === fleetId);
    if (!f) return;
    sfx.click();
    if (f.owner === PLAYER && store.selectedFleet !== f.id) select(f.systemId, f.id);
    else if (store.selectedFleet && f.owner !== PLAYER) this.onSystemClick(f.systemId); // attack the enemy fleet's system
    else select(f.systemId);
  }

  private hoverSystem(systemId: string, p: Phaser.Input.Pointer) {
    const { game, selectedFleet } = store;
    const sys = game.systems.find((s) => s.id === systemId)!;
    const fleet = game.fleets.find((f) => f.id === selectedFleet);
    this.preview = fleet && fleet.systemId !== systemId ? findPath(game, fleet.systemId, systemId) : null;
    const strength = (o: FactionId) => game.fleets.filter((f) => f.systemId === systemId && f.owner === o).reduce((a, f) => a + unitCount(f.units), 0);
    const lines = [
      `<b>${sys.name}</b>`,
      `<span style="color:${OWNER_CSS[sys.owner]}">${FACTION_NAMES[sys.owner]}</span>`,
      `Industry ${sys.industry} · Defense ${sys.defense}${sys.shipyard ? ' · Shipyard' : ''}`,
    ];
    const l = strength('league');
    const m = strength('machines');
    if (l || m) lines.push(`Ships: <span style="color:${OWNER_CSS.league}">${l}</span> vs <span style="color:${OWNER_CSS.machines}">${m}</span>`);
    if (this.preview && fleet) {
      const odds = cachedOdds(game, fleet, systemId);
      const oddsText = odds === null ? 'no enemies there' : `<b style="color:${odds >= 0.7 ? '#8fe39a' : odds >= 0.4 ? '#ffd27a' : '#ff8a80'}">${Math.round(odds * 100)}% win chance</b>`;
      lines.push(`<i>Click to send fleet: ${this.preview.length} turn${this.preview.length > 1 ? 's' : ''}</i> · ${oddsText}`);
    }
    this.tip(lines.join('<br>'), p);
  }

  private hoverFleet(fleetId: string, p: Phaser.Input.Pointer) {
    const f = store.game.fleets.find((x) => x.id === fleetId);
    if (!f) return;
    const units = entries(f.units)
      .filter(([, n]) => n > 0)
      .map(([id, n]: [UnitId, number]) => `${n}× ${UNITS[id].name}`)
      .join('<br>');
    const hint = f.owner === PLAYER ? (f.path.length ? `En route, ${f.path.length} turn(s)` : 'Idle. Click to command.') : 'Enemy fleet';
    this.tip(`<b style="color:${OWNER_CSS[f.owner]}">${FACTION_NAMES[f.owner]}</b><br>${units}<br><i>${hint}</i>`, p);
  }

  private tip(html: string, p: Phaser.Input.Pointer) {
    const e = p.event as MouseEvent;
    if (typeof e?.clientX === 'number') showTip(html, e.clientX, e.clientY);
  }

  // ---------- per frame ----------

  update(time: number) {
    for (const o of this.orbiters) {
      const a = o.phase + time * 0.0007;
      o.img.setPosition(o.x + Math.cos(a) * o.r, o.y + Math.sin(a) * o.r * 0.4);
    }

    // Marching-ants routes: planned paths (blue), hover preview (white).
    const pos = new Map(store.game.systems.map((s) => [s.id, s]));
    const offset = (time * 0.04) % 14;
    this.paths.clear();
    const drawRoute = (from: string, path: string[], color: number, width: number) => {
      this.paths.lineStyle(width, color, 0.95);
      let cur = pos.get(from)!;
      for (const id of path) {
        const next = pos.get(id)!;
        this.dash(px(cur.x), py(cur.y), px(next.x), py(next.y), offset);
        cur = next;
      }
      const end = pos.get(path.at(-1)!)!;
      this.paths.strokeCircle(px(end.x), py(end.y), radiusOf(end) + 6 + Math.sin(time / 200) * 2);
    };
    for (const f of store.game.fleets) {
      if (!f.path.length) continue;
      if (f.owner === PLAYER) drawRoute(f.systemId, f.path, 0x9fd1ff, f.id === store.selectedFleet ? 2.5 : 1.5);
      else drawRoute(f.systemId, f.path, 0xff4a3a, 2.5); // telegraphed machine attack
    }
    const sel = store.game.fleets.find((f) => f.id === store.selectedFleet);
    if (sel && this.preview?.length) drawRoute(sel.systemId, this.preview, 0xffffff, 2);
  }

  private dash(x1: number, y1: number, x2: number, y2: number, offset: number) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const dx = (x2 - x1) / len;
    const dy = (y2 - y1) / len;
    for (let d = offset - 14; d < len; d += 14) {
      const s = Math.max(d, 0);
      const e = Math.min(d + 7, len);
      if (e > s) this.paths.lineBetween(x1 + dx * s, y1 + dy * s, x1 + dx * e, y1 + dy * e);
    }
  }
}
