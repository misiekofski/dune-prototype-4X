import Phaser from 'phaser';
import { CHAPTERS, FACTION_NAMES, LEAGUE_CHEERS, OMNIUS_TAUNTS, TITANS, TITAN_REWARD, UNITS, type FactionId, type TitanId, type UnitId } from '@jihad/content';
import { entries, findPath, fleetSpeed, knownOwner, turnsLeft, unitCount, type BattleLog, type Fleet, type StarSystem, type TurnReport } from '@jihad/sim';
import { battleMode, logSize, playBattle, type Playback } from './battle';
import { placeAction } from './actioncard';
import { PLANET_LOOKS, effectCanvases, planetCanvas, planetMap, shipCanvas, type Look, type ShipId } from './art';
import { planetShader, registerPlanetShader, setRim, webgl } from './fx';
import { sfx } from './sfx';
import { cachedOdds, threats } from './advisor';
import { newCampaign, showChapter, showDecision, showTitans } from './intro';
import { PLAYER, busy, command, hero, select, setBusy, sight, store } from './store';
import { hideTip, showOverlay, showTip, toast } from './ui';
import { awardLegacy } from './meta';

export const W = 1200;
export const H = 800;
const px = (x: number) => 50 + x * (W - 100);
const py = (y: number) => 40 + y * (H - 90);

const MOVE_MS = 1400;
const BATTLE_MS = 1600; // one battle effect
const BATTLE_SPAN = 2400; // many battles overlap so a busy turn never waits much longer than this
const MIN_ZOOM = 0.85;
const MAX_ZOOM = 3;
const ADD = Phaser.BlendModes.ADD;

const OWNER_COLOR: Record<FactionId, number> = { league: 0x4fa3ff, machines: 0xff4a3a, unallied: 0xd9b45a };
const OWNER_CSS: Record<FactionId, string> = { league: '#9fd1ff', machines: '#ff9a92', unallied: '#e8d39a' };
const FOG_COLOR = 0x6b6f7a; // never explored: owner unknown
/** Owner colour as the League knows it (last seen under fog). */
const knownColor = (id: string) => {
  const o = knownOwner(store.game, id, sight());
  return o ? OWNER_COLOR[o] : FOG_COLOR;
};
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
const pctColor = (p: number) => (p >= 0.7 ? '#8fe39a' : p >= 0.4 ? '#ffd27a' : '#ff8a80');
const defaultFacing = (o: FactionId) => (o === 'league' ? 0 : Math.PI);
const titanOf = (f: Fleet): TitanId | undefined => TITANS.find((t) => (f.units[t.id] ?? 0) > 0)?.id;

interface FleetView {
  box: Phaser.GameObjects.Container;
  ships: Phaser.GameObjects.Container;
  label: Phaser.GameObjects.Text;
  ring: Phaser.GameObjects.Image;
  owner: FactionId;
  sig: string;
  flying: boolean;
}


export class MapScene extends Phaser.Scene {
  private halos = new Map<string, Phaser.GameObjects.Image>();
  private bodies = new Map<string, Phaser.GameObjects.Container>(); // planet + shade + rings, scaled on hover
  private capRings = new Map<string, Phaser.GameObjects.Image>();
  private shields = new Map<string, Phaser.GameObjects.Image>(); // fortress bubbles
  private globes = new Map<string, Phaser.GameObjects.Shader>(); // WebGL planets, atmosphere in the owner's colour
  private sysParts = new Map<string, { objs: Phaser.GameObjects.Components.Visible[]; hit: Phaser.GameObjects.Arc }>(); // hidden until explored
  private fleets = new Map<string, FleetView>();
  private orbiters: { id: string; img: Phaser.GameObjects.Image; x: number; y: number; r: number; phase: number }[] = [];
  private lanes!: Phaser.GameObjects.Graphics;
  private paths!: Phaser.GameObjects.Graphics;
  private selRing!: Phaser.GameObjects.Image;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private preview: string[] | null = null;
  private lastTaunt = '';
  private seed = 0;
  private turn = 0;
  private merging = new Map<string, string>(); // fleet id -> id it merged into (this turn)
  private markers: Phaser.GameObjects.GameObject[] = []; // objective rings + threat labels, rebuilt on refresh
  private knownThreats = new Set<string>();
  private fog: Phaser.GameObjects.RenderTexture | null = null;
  private playback: Playback | null = null;
  private skipAll = false; // Space or a click skips the rest of this turn's battles
  private cancelWait: (() => void) | null = null;
  private fogSig = '';

  // Input / camera state.
  private ptr = { downX: 0, downY: 0, dragging: false, dragFleet: null as string | null, snap: null as string | null, lastClickAt: 0, lastClickId: '' };
  private dragPoint: { x: number; y: number } | null = null;
  private vel = { x: 0, y: 0 };
  private targetZoom = 1;
  private anchor = { x: W / 2, y: H / 2 };
  private focusTarget: { x: number; y: number; until: number } | null = null;

  constructor() {
    super('map');
  }

  create() {
    // Phaser reuses this instance on scene.restart(), so reset per-run state.
    if (busy) setBusy(false); // a restart cancels any running turn animation
    for (const m of [this.halos, this.bodies, this.capRings, this.shields, this.globes, this.sysParts, this.fleets, this.merging]) m.clear();
    radii.clear();
    this.orbiters = [];
    this.preview = null;
    this.markers = [];
    this.fog = null;
    this.fogSig = '';
    this.knownThreats = new Set(threats(store.game).map((t) => t.fleetId));
    this.seed = store.game.seed;
    this.turn = store.game.turn;
    this.targetZoom = 1;
    this.vel = { x: 0, y: 0 };

    this.registerTextures();
    this.drawBackground();
    if (webgl(this)) {
      // Darkened edges pull the eye to the middle. (Camera bloom was tried: it blurs the world names.)
      this.cameras.main.setBackgroundColor(0x080605); // post-FX render into a texture: keep it opaque or additive glows turn into dark boxes
      this.cameras.main.postFX.addVignette(0.5, 0.5, 0.95, 0.32);
    }
    this.lanes = this.add.graphics();
    this.paths = this.add.graphics().setDepth(6);
    for (const sys of store.game.systems) this.addSystem(sys);
    this.selRing = this.add.image(0, 0, 'selring').setVisible(false).setAlpha(0.9).setDepth(5);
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
    this.setupInput();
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

  // ---------- public camera controls (zoom buttons, keyboard) ----------

  zoomBy(factor: number) {
    this.targetZoom = Phaser.Math.Clamp(this.targetZoom * factor, MIN_ZOOM, MAX_ZOOM);
    this.anchor = { x: W / 2, y: H / 2 };
  }

  /** Space / click during the turn animation: jump past the battles. */
  skipBattles() {
    this.skipAll = true;
    this.playback?.skip();
    this.cancelWait?.();
  }

  private wait(ms: number): Promise<void> {
    if (this.skipAll || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const t = this.time.delayedCall(ms, () => resolve());
      this.cancelWait = () => {
        t.remove(false);
        resolve();
      };
    });
  }

  resetView() {
    this.focusOn(W / 2, H / 2, 1);
  }

  nudge(dx: number, dy: number) {
    this.focusTarget = null;
    // Set (not add) the speed per axis, so a held key glides at a steady pace.
    this.vel = { x: dx || this.vel.x, y: dy || this.vel.y };
  }

  private focusOn(x: number, y: number, zoom: number) {
    this.targetZoom = Phaser.Math.Clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    this.focusTarget = { x, y, until: this.time.now + 900 };
    this.vel = { x: 0, y: 0 };
  }

  // ---------- building ----------

  private registerTextures() {
    const add = (key: string, cv: HTMLCanvasElement) => this.textures.exists(key) || this.textures.addCanvas(key, cv);
    for (const [key, cv] of Object.entries(effectCanvases())) add(key, cv);
    for (const look of LOOKS) {
      add(`planet-${look}`, planetCanvas(look));
      add(`map-${look}`, planetMap(look));
    }
    if (webgl(this)) registerPlanetShader(this);
    for (const id of ['scout', 'frigate', 'ballista', 'monitor', 'ram', 'robotShip', 'warship', 'barbarossa', 'juno', 'agamemnon'] as ShipId[]) add(`ship-${id}`, shipCanvas(id));
  }

  private drawBackground() {
    // Drawn wider than the map so panning past the edges still shows space.
    const [x0, y0, w, h] = [-300, -250, W + 600, H + 500];
    for (let i = 0; i < 8; i++) {
      const n = this.add
        .image(x0 + Math.random() * w, y0 + Math.random() * h, 'nebula')
        .setTint(pick([0x8a4a1f, 0x6a2f14, 0x9c5a22, 0x3a2a5f, 0x5a3a1a]))
        .setAlpha(0.22)
        .setScale(2.5 + Math.random() * 2.5)
        .setBlendMode(ADD)
        .setScrollFactor(0.4)
        .setAngle(Math.random() * 360);
      this.tweens.add({ targets: n, angle: n.angle + pick([-25, 25]), duration: 90000, yoyo: true, repeat: -1 });
    }
    for (const [count, factor, maxR, alpha] of [[420, 0.15, 0.9, 0.5], [160, 0.35, 1.5, 0.8]] as const) {
      const g = this.add.graphics().setScrollFactor(factor);
      for (let i = 0; i < count; i++) {
        g.fillStyle(0xffffff, 0.1 + Math.random() * alpha);
        g.fillCircle(x0 + Math.random() * w, y0 + Math.random() * h, 0.3 + Math.random() * maxR);
      }
    }
    for (let i = 0; i < 50; i++) {
      const s = this.add
        .image(x0 + Math.random() * w, y0 + Math.random() * h, 'spark')
        .setScale(0.3 + Math.random() * 0.6)
        .setBlendMode(ADD)
        .setScrollFactor(0.6)
        .setTint(pick([0xffffff, 0xbfd9ff, 0xffe2b0]));
      this.tweens.add({ targets: s, alpha: { from: 1, to: 0.1 }, duration: 800 + Math.random() * 2400, yoyo: true, repeat: -1, delay: Math.random() * 2000 });
    }
    this.shootingStar(x0, y0, w, h);
  }

  /** Now and then a meteor streaks across the far sky. */
  private shootingStar(x0: number, y0: number, w: number, h: number) {
    this.time.delayedCall(4000 + Math.random() * 7000, () => {
      const a = Phaser.Math.DegToRad(pick([20, 30, 150, 160]) + Math.random() * 10);
      const x = x0 + w * (0.2 + Math.random() * 0.6);
      const y = y0 + h * (0.1 + Math.random() * 0.4);
      const len = 260 + Math.random() * 200;
      const streak = this.add.image(x, y, 'glow').setDisplaySize(90, 3).setRotation(a).setBlendMode(ADD).setScrollFactor(0.3).setAlpha(0).setTint(0xffe2b0);
      this.tweens.add({
        targets: streak,
        x: x + Math.cos(a) * len,
        y: y + Math.sin(a) * len,
        alpha: { from: 0.9, to: 0 },
        duration: 900,
        ease: 'Sine.easeIn',
        onComplete: () => streak.destroy(),
      });
      this.shootingStar(x0, y0, w, h);
    });
  }

  private addSystem(sys: StarSystem) {
    const x = px(sys.x);
    const y = py(sys.y);
    const r = radiusOf(sys);
    const halo = this.add.image(x, y, 'glow').setDisplaySize(r * 7, r * 7).setBlendMode(ADD);
    this.tweens.add({ targets: halo, alpha: { from: 0.35, to: 0.75 }, duration: 1600 + Math.random() * 1600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.halos.set(sys.id, halo);

    const parts: Phaser.GameObjects.GameObject[] = [];
    if (sys.capital) {
      const ring = this.add.image(0, 0, 'ring').setDisplaySize(r * 3.6, r * 1.1).setAngle(-14).setAlpha(0.75);
      this.capRings.set(sys.id, ring);
      parts.push(ring);
    }
    const shield = this.add.image(0, 0, 'shield').setDisplaySize(r * 3.4, r * 3.4).setBlendMode(ADD).setVisible(false);
    this.tweens.add({ targets: shield, scale: shield.scale * 1.06, duration: 2200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.shields.set(sys.id, shield);
    if (webgl(this)) {
      const globe = planetShader(this, `map-${lookOf(sys.id)}`, r, [...sys.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 3));
      this.globes.set(sys.id, globe);
      parts.push(globe, shield);
    } else {
      const planet = this.add.image(0, 0, `planet-${lookOf(sys.id)}`).setDisplaySize(r * 2, r * 2);
      this.tweens.add({ targets: planet, angle: 360, duration: 50000 + Math.random() * 70000, repeat: -1 });
      parts.push(planet, this.add.image(0, 0, 'shade').setDisplaySize(r * 2, r * 2), shield);
    }
    const body = this.add.container(x, y, parts);
    this.bodies.set(sys.id, body);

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

    // Generous invisible hit area: easy to click, even for small worlds.
    const hit = this.add
      .circle(x, y, Math.max(30, r + 16), 0, 0)
      .setData('kind', 'system')
      .setData('id', sys.id)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', (p: Phaser.Input.Pointer) => {
        label.setColor('#ffffff');
        this.spring(body, 1.15);
        this.hoverSystem(sys.id, p);
      })
      .on('pointermove', (p: Phaser.Input.Pointer) => this.hoverSystem(sys.id, p))
      .on('pointerout', () => {
        label.setColor(baseColor);
        this.spring(body, 1);
        if (!this.ptr.dragFleet) this.preview = null;
        hideTip();
      });
    this.sysParts.set(sys.id, { objs: [halo, body, label], hit });
  }

  /** Springy scale for hover feedback. */
  private spring(target: Phaser.GameObjects.Container, scale: number) {
    this.tweens.killTweensOf(target);
    this.tweens.add({ targets: target, scale, duration: 260, ease: scale > 1 ? 'Back.easeOut' : 'Sine.easeOut' });
  }

  private addFleet(f: Fleet, fadeIn: boolean): FleetView {
    const p = this.slotOf(f);
    const ships = this.add.container(0, 0).setRotation(defaultFacing(f.owner));
    const ring = this.add.image(0, 0, 'selring').setDisplaySize(70, 70).setTint(0x9fd1ff).setVisible(false);
    this.tweens.add({ targets: ring, angle: -360, duration: 6000, repeat: -1 });
    const base = this.add.image(0, 0, 'glow').setDisplaySize(70, 46).setTint(OWNER_COLOR[f.owner]).setBlendMode(ADD).setAlpha(0.35);
    const label = this.add
      .text(0, 18, '', { fontFamily: 'Cinzel, Georgia, serif', fontSize: '12px', fontStyle: 'bold', color: OWNER_CSS[f.owner], stroke: '#05060a', strokeThickness: 3 })
      .setOrigin(0.5, 0);
    const box = this.add.container(p.x, p.y, [base, ring, ships, label]).setSize(76, 60).setDepth(10).setAlpha(fadeIn ? 0 : 1);
    box
      .setData('kind', 'fleet')
      .setData('id', f.id)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', (ptr: Phaser.Input.Pointer) => {
        if (!v.flying) this.spring(ships, 1.15);
        this.hoverFleet(f.id, ptr);
      })
      .on('pointermove', (ptr: Phaser.Input.Pointer) => this.hoverFleet(f.id, ptr))
      .on('pointerout', () => {
        this.spring(ships, 1);
        hideTip();
      });
    if (fadeIn) this.tweens.add({ targets: box, alpha: 1, duration: 500 });
    // Idle drift: a slow bob plus a gentle sway, so parked fleets feel alive.
    this.tweens.add({ targets: ships, y: { from: -2, to: 2 }, duration: 1300 + Math.random() * 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.tweens.add({ targets: base, alpha: { from: 0.25, to: 0.45 }, duration: 1800, yoyo: true, repeat: -1 });
    const v: FleetView = { box, ships, label, ring, owner: f.owner, sig: '', flying: false };
    this.fleets.set(f.id, v);
    return v;
  }

  /** Lead ship is the heaviest type present, escorts behind in a V. */
  private buildShips(v: FleetView, f: Fleet) {
    v.ships.removeAll(true);
    // Heaviest hulls lead; at most 2 of each type so mixed fleets show their mix.
    const types = entries(f.units).filter(([id, n]) => n > 0 && id !== 'garrison').sort(([a], [b]) => UNITS[b].hull - UNITS[a].hull);
    const list = types.flatMap(([id, n]) => Array<ShipId>(Math.min(n, 2)).fill(id as ShipId)).slice(0, 5);
    const big = list[0];
    const slots = [[4, 0], [-14, -12], [-14, 12], [-28, -22], [-28, 22]];
    if (titanOf(f)) {
      // A Titan: menacing red aura behind the whole fleet.
      const aura = this.add.image(0, 0, 'glow').setDisplaySize(130, 100).setTint(0xff2a1a).setBlendMode(ADD).setAlpha(0.5);
      this.tweens.add({ targets: aura, alpha: { from: 0.3, to: 0.7 }, scale: aura.scale * 1.12, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      v.ships.add(aura);
    }
    if (f.owner === 'league') {
      const shield = this.add.image(-8, 0, 'shield').setDisplaySize(76, 62).setTint(0x8fd0ff).setBlendMode(ADD).setAlpha(0.3);
      this.tweens.add({ targets: shield, alpha: { from: 0.15, to: 0.4 }, duration: 1500, yoyo: true, repeat: -1 });
      v.ships.add(shield);
    }
    list
      .map((id, i) => ({ id, x: slots[i][0], y: slots[i][1] }))
      .reverse() // draw escorts first so the lead ship is on top
      .forEach(({ id, x, y }) => {
        const w = UNITS[id].tags.includes('titan') ? 66 : id === big ? 46 : 30;
        const engine = this.add.image(x - w / 2, y, 'glow').setDisplaySize(w * 0.6, w * 0.6).setBlendMode(ADD).setTint(f.owner === 'league' ? 0x5fc8ff : 0xff6a3a);
        this.tweens.add({ targets: engine, alpha: { from: 0.4, to: 1 }, duration: 90 + Math.random() * 80, yoyo: true, repeat: -1 });
        v.ships.add([engine, this.add.image(x, y, `ship-${id}`).setDisplaySize(w, w / 2).setName('hull')]);
      });
  }

  // ---------- state -> visuals ----------

  private refresh() {
    const { game, selectedSystem, selectedFleet } = store;
    const pos = new Map(game.systems.map((s) => [s.id, s]));
    const vis = sight();

    this.lanes.clear();
    const explored = (id: string) => !!game.intel[id];
    for (const [a, b] of game.lanes) {
      if (!explored(a) || !explored(b)) continue; // fog of war: unknown lanes stay hidden
      const A = pos.get(a)!;
      const B = pos.get(b)!;
      const [oa, ob] = [knownOwner(game, a, vis), knownOwner(game, b, vis)];
      const same = !!oa && oa === ob;
      const color = same ? OWNER_COLOR[oa] : 0x5a4630;
      this.lanes.lineStyle(6, color, 0.07).lineBetween(px(A.x), py(A.y), px(B.x), py(B.y));
      this.lanes.lineStyle(1.5, color, same ? 0.5 : 0.35).lineBetween(px(A.x), py(A.y), px(B.x), py(B.y));
    }

    for (const sys of game.systems) {
      const parts = this.sysParts.get(sys.id)!;
      const known = explored(sys.id);
      parts.objs.forEach((o) => o.setVisible(known));
      if (parts.hit.input) parts.hit.input.enabled = known;
      for (const o of this.orbiters) if (o.id === sys.id) o.img.setVisible(known);
      const color = knownColor(sys.id);
      this.halos.get(sys.id)!.setTint(color);
      this.capRings.get(sys.id)?.setTint(color);
      const globe = this.globes.get(sys.id);
      if (globe) setRim(globe, color);
      this.shields.get(sys.id)!.setVisible(sys.upgrades.fortress > 0 && vis.has(sys.id)).setTint(color).setAlpha(0.25 + 0.2 * sys.upgrades.fortress);
      if (sys.shipyard && !this.orbiters.some((o) => o.id === sys.id)) {
        const x = px(sys.x);
        const y = py(sys.y);
        this.orbiters.push({ id: sys.id, img: this.add.image(x, y, 'station').setScale(0.55).setVisible(known), x, y, r: radiusOf(sys) + 9, phase: Math.random() * 6.3 });
      }
    }

    const sel = game.systems.find((s) => s.id === selectedSystem);
    this.selRing.setVisible(!!sel);
    if (sel) this.selRing.setPosition(px(sel.x), py(sel.y)).setDisplaySize(radiusOf(sel) * 2 + 22, radiusOf(sel) * 2 + 22);

    const alive = new Set(game.fleets.map((f) => f.id));
    const shownFleets = game.fleets.filter((f) => f.owner === PLAYER || vis.has(f.systemId));
    const shown = new Set(shownFleets.map((f) => f.id));
    const firstDraw = this.fleets.size === 0;
    for (const [id, v] of this.fleets) {
      if (!alive.has(id)) this.destroyFleet(id, v);
      else if (!shown.has(id)) this.fadeFleet(id, v); // slipped into the fog
    }
    for (const f of shownFleets) {
      const v = this.fleets.get(f.id) ?? this.addFleet(f, !firstDraw);
      const sig = JSON.stringify(f.units);
      if (sig !== v.sig) {
        this.buildShips(v, f);
        v.sig = sig;
      }
      const titan = titanOf(f);
      v.label.setText(titan ? `☠ ${UNITS[titan].name} · ${unitCount(f.units)}` : `${unitCount(f.units)}`);
      v.ring.setVisible(f.id === selectedFleet);
      const p = this.slotOf(f);
      if (!v.flying && !this.tweens.isTweening(v.box) && Phaser.Math.Distance.Between(v.box.x, v.box.y, p.x, p.y) > 1) {
        this.tweens.add({ targets: v.box, x: p.x, y: p.y, duration: 450, ease: 'Back.easeOut' });
      }
    }

    this.drawMarkers();
    this.drawFog();
    this.input.setDefaultCursor(selectedFleet ? 'crosshair' : ''); // '' falls back to the CSS grab cursor

    if (store.focusSystem) {
      const s = pos.get(store.focusSystem);
      store.focusSystem = null;
      if (s) this.focusOn(px(s.x), py(s.y), Math.max(this.targetZoom, 1.25));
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

  private fadeFleet(id: string, v: FleetView) {
    this.fleets.delete(id);
    this.tweens.add({ targets: v.box, alpha: 0, duration: 600, onComplete: () => v.box.destroy() });
  }

  /**
   * Fog of war: a dark haze over the map, thinned around explored worlds and cleared around
   * worlds the League sees now. Redrawn only when what we see changes.
   */
  private drawFog() {
    const { game } = store;
    const vis = sight();
    const sig = `${[...vis].sort().join()}|${Object.keys(game.intel).length}`;
    if (sig === this.fogSig) return;
    this.fogSig = sig;
    const [x0, y0, w, h] = [-300, -250, W + 600, H + 500];
    if (!this.fog) {
      this.fog = this.add.renderTexture(x0, y0, w, h).setOrigin(0).setDepth(14);
      this.tweens.add({ targets: this.fog, alpha: { from: 1, to: 0.94 }, duration: 4000, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    const fog = this.fog;
    fog.clear();
    fog.fill(0x060409, 0.97);
    for (let x = 0; x < w; x += 256) for (let y = 0; y < h; y += 256) fog.draw('fognoise', x, y);
    const brush = this.make.image({ key: 'glow' }, false);
    for (const sys of game.systems) {
      const [x, y] = [px(sys.x) - x0, py(sys.y) - y0];
      if (vis.has(sys.id)) {
        brush.setDisplaySize(340, 340).setAlpha(1);
        fog.erase(brush, x, y);
        fog.erase(brush, x, y);
      } else if (game.intel[sys.id]) {
        brush.setDisplaySize(200, 200).setAlpha(0.55); // explored: thinner fog, last seen state
        fog.erase(brush, x, y);
      }
    }
    brush.destroy();
  }

  private destroyFleet(id: string, v: FleetView) {
    this.fleets.delete(id);
    const into = this.fleets.get(this.merging.get(id) ?? '');
    if (into) {
      // Merged, not destroyed: glide into the other fleet and fade.
      this.tweens.add({ targets: v.box, x: into.box.x, y: into.box.y, alpha: 0, duration: 500, ease: 'Sine.easeIn', onComplete: () => v.box.destroy() });
      this.time.delayedCall(450, () => into.box.active && this.spring(into.ships, 1.2));
      this.time.delayedCall(750, () => into.box.active && this.spring(into.ships, 1));
      return;
    }
    this.sparks.explode(30, v.box.x, v.box.y);
    sfx.boom();
    this.tweens.add({ targets: v.box, alpha: 0, scale: 1.6, angle: Phaser.Math.Between(-30, 30), duration: 450, ease: 'Cubic.easeOut', onComplete: () => v.box.destroy() });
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
        this.markers.push(ring, label(x - r - 10, y - r + 2, '★', '#e0bb5c').setFontSize(16));
      }
    }

    const byTarget = new Map<string, { size: number; turns: number }>();
    for (const t of threats(game)) {
      const cur = byTarget.get(t.target);
      byTarget.set(t.target, { size: (cur?.size ?? 0) + t.size, turns: Math.min(cur?.turns ?? 99, t.turns) });
    }
    for (const [id, t] of byTarget) {
      const sys = game.systems.find((s) => s.id === id)!;
      const text = label(px(sys.x) + radiusOf(sys) + 6, py(sys.y) - radiusOf(sys) + 2, `⚠${t.size}·${t.turns}`, '#ff8a80').setOrigin(0, 1);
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

    // Battles with League ships play out in full (biggest first, at most 2); the rest get a quick effect.
    const sysAt = (id: string) => game.systems.find((s) => s.id === id)!;
    const logs = report.battleLogs ?? [];
    const detailed =
      battleMode() === 'full'
        ? logs.filter((l) => l.sides.some((s) => s.faction === PLAYER)).sort((a, b) => logSize(b) - logSize(a)).slice(0, 2)
        : [];
    const sameAt = (a: BattleLog['at'], b: BattleLog['at']) => (typeof a === 'string' ? a === b : typeof b !== 'string' && a[0] === b[0] && a[1] === b[1]);
    const played = (at: BattleLog['at']) => detailed.some((l) => sameAt(l.at, at));
    // Lane interceptions first (they happened mid-move), then battles at worlds.
    const quick: (() => void)[] = [
      ...(report.laneBattles ?? []).filter((l) => !played(l)).map(([a, b]) => () => {
        const [p, q] = [sysAt(a), sysAt(b)];
        this.battleFx((px(p.x) + px(q.x)) / 2, (py(p.y) + py(q.y)) / 2, 40, 'INTERCEPT');
      }),
      ...(report.battles ?? []).filter((id) => !played(id)).map((id) => () => this.battleFx(px(sysAt(id).x), py(sysAt(id).y), radiusOf(sysAt(id)) + 26)),
    ];
    this.skipAll = false;
    void (async () => {
      await this.wait(moves.length ? MOVE_MS : 0);
      const step = Math.min(BATTLE_MS, BATTLE_SPAN / Math.max(1, quick.length));
      quick.forEach((fx, i) => this.time.delayedCall(this.skipAll ? 0 : i * step, fx));
      await this.wait(quick.length ? (quick.length - 1) * step + BATTLE_MS * 0.7 : 0);
      if (detailed.length && !this.skipAll) {
        const cam = this.cameras.main;
        const view = { x: cam.scrollX + W / 2, y: cam.scrollY + H / 2, zoom: this.targetZoom };
        for (const log of detailed) {
          if (this.skipAll) break;
          await this.playLog(log);
        }
        this.focusOn(view.x, view.y, view.zoom);
        // Hand control back only once the camera has settled, or the first click lands on the wrong thing.
        this.skipAll = false;
        await this.wait(800);
      }
      for (const id of report.captures ?? []) this.captureFx(id);
      this.skipAll = false;
      setBusy(false);
      this.afterTurn(report);
    })();
  }

  /** Zooms to one battle and replays it round by round. */
  private async playLog(log: BattleLog) {
    const sys = (id: string) => store.game.systems.find((s) => s.id === id)!;
    const [x, y, title] =
      typeof log.at === 'string'
        ? [px(sys(log.at).x), py(sys(log.at).y), `Battle of ${sys(log.at).name}`]
        : [(px(sys(log.at[0]).x) + px(sys(log.at[1]).x)) / 2, (py(sys(log.at[0]).y) + py(sys(log.at[1]).y)) / 2, `Intercept: ${sys(log.at[0]).name}–${sys(log.at[1]).name}`];
    this.focusOn(x, y, Math.max(this.targetZoom, 1.6));
    await this.wait(450);
    if (this.skipAll) return;
    this.cameras.main.shake(200, 0.003);
    this.playback = playBattle(this, log, x, y, title, PLAYER);
    await this.playback.done;
    this.playback = null;
  }

  private afterTurn(report: TurnReport) {
    const { game } = store;
    if (game.winner) {
      const won = game.winner === PLAYER;
      (won ? sfx.capture : sfx.lost)();
      const name = hero().name;
      // A rank to beat next time: fast and with few worlds lost.
      const rank = game.turn <= 20 && game.worldsLost <= 3 ? 'Legend of the Jihad' : game.turn <= 28 && game.worldsLost <= 8 ? 'Hero of the League' : 'Veteran of the Jihad';
      const { earned, unlocked } = awardLegacy(game);
      const stats = `<br><br><small>${game.turn} turns · ${game.worldsLost} worlds lost${won ? ` · <b>${rank}</b>` : ''}</small>` +
        `<br><b class="legacy">+${earned} ✦ Legacy</b>${unlocked ? `<br><b>🔓 ${unlocked} difficulty unlocked</b>` : ''}`;
      showOverlay(
        won ? 'Victory' : 'Defeat',
        (won
          ? `Corrin burns. The Evermind is broken, and ${name} will be remembered for ten thousand years.`
          : `Salusa Secundus has fallen. ${name}'s Jihad ends in fire, and Omnius rules the known universe.`) + stats,
        won,
        () => newCampaign(false),
      );
      return;
    }
    // Chapter card first (if any), then the turn's dilemma (if any).
    const spawned = report.titans?.spawned ?? [];
    const thenTitans = () => (spawned.length ? showTitans(spawned, () => showDecision()) : showDecision());
    if (report.chapterComplete != null) {
      sfx.capture();
      showChapter(game.chapter, report.chapterComplete, thenTitans);
    } else thenTitans();
    for (const t of report.titans?.slain ?? []) {
      sfx.capture();
      toast(`☠ <b>Titan ${UNITS[t].name} has fallen!</b> +${TITAN_REWARD.production} ◆ · +${TITAN_REWARD.zeal} Zeal · +${TITAN_REWARD.legacy} ✦ Legacy at the end of the war`, 'good', 7000);
    }
    sfx.turn();
    for (const t of threats(game).filter((x) => x.important)) {
      if (this.knownThreats.has(t.fleetId)) continue;
      this.knownThreats.add(t.fleetId);
      toast(`⚠ <b>${t.size}</b> machines → <b>${game.systems.find((s) => s.id === t.target)?.name}</b> · ${t.turns}⌛`, 'bad', 5000);
    }
    if (Math.random() < 0.15) {
      const taunts = OMNIUS_TAUNTS.filter((t) => t !== this.lastTaunt);
      this.lastTaunt = pick(taunts);
      toast(`<b>OMNIUS:</b> ${this.lastTaunt}`, 'omnius', 5000);
    }
  }

  /** Curved flight: accelerate, bank along a gentle arc, settle into the slot, turn back to face the front. */
  private flyTo(v: FleetView, t: { x: number; y: number }) {
    this.tweens.killTweensOf(v.box);
    v.box.setAlpha(1);
    v.flying = true;
    const s = { x: v.box.x, y: v.box.y };
    const dist = Phaser.Math.Distance.Between(s.x, s.y, t.x, t.y);
    const side = v.owner === 'league' ? 1 : -1;
    // Control point: perpendicular offset from the midpoint gives the arc.
    const c = { x: (s.x + t.x) / 2 - ((t.y - s.y) / (dist || 1)) * dist * 0.2 * side, y: (s.y + t.y) / 2 + ((t.x - s.x) / (dist || 1)) * dist * 0.2 * side };
    const trail = this.add
      .particles(0, 0, 'spark', {
        follow: v.box,
        lifespan: 500,
        speed: 0,
        scale: { start: 0.5, end: 0 },
        alpha: { start: 0.8, end: 0 },
        frequency: 18,
        tint: OWNER_COLOR[v.owner],
        blendMode: ADD,
      })
      .setDepth(9);
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: MOVE_MS,
      ease: 'Sine.easeInOut',
      onUpdate: (tw) => {
        if (!v.box.active) return;
        const k = tw.getValue() ?? 0;
        const u = 1 - k;
        v.box.setPosition(u * u * s.x + 2 * u * k * c.x + k * k * t.x, u * u * s.y + 2 * u * k * c.y + k * k * t.y);
        // Tangent of the curve = heading; squash mid-flight reads as banking.
        const dx = 2 * u * (c.x - s.x) + 2 * k * (t.x - c.x);
        const dy = 2 * u * (c.y - s.y) + 2 * k * (t.y - c.y);
        if (dx || dy) v.ships.rotation = Math.atan2(dy, dx);
        v.ships.scaleY = 1 - 0.22 * Math.sin(Math.PI * k);
      },
      onComplete: () => {
        v.flying = false;
        trail.stop();
        this.time.delayedCall(600, () => trail.destroy());
        if (!v.box.active) return;
        v.ships.scaleY = 1;
        const back = v.ships.rotation + Phaser.Math.Angle.Wrap(defaultFacing(v.owner) - v.ships.rotation);
        this.tweens.add({ targets: v.ships, rotation: back, duration: 600, ease: 'Sine.easeInOut' });
      },
    });
  }

  private battleFx(x: number, y: number, r: number, title = 'BATTLE') {
    this.cameras.main.shake(250, 0.004);
    this.floatText(x, y - r - 10, title, '#ffd27a');
    const involved = [...this.fleets.values()].filter((v) => Phaser.Math.Distance.Between(v.box.x, v.box.y, x, y) < r + 60);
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
        if (i % 4 === 0) involved.forEach((v) => this.hitFlash(v));
      });
    }
    this.time.delayedCall(900, () => {
      sfx.boom();
      this.sparks.explode(40, x, y);
      const flash = this.add.image(x, y, 'glow').setBlendMode(ADD).setTint(0xffd27a).setScale(0.2).setDepth(19);
      this.tweens.add({ targets: flash, scale: 1.3, alpha: 0, duration: 450, onComplete: () => flash.destroy() });
      // Shockwave ring, then glowing debris that drifts and cools.
      const wave = this.add.image(x, y, 'ring').setBlendMode(ADD).setTint(0xffb35a).setScale(0.1).setDepth(19);
      this.tweens.add({ targets: wave, scale: (r * 2.6) / 128, alpha: { from: 0.9, to: 0 }, duration: 650, ease: 'Cubic.easeOut', onComplete: () => wave.destroy() });
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const dist = r * (0.6 + Math.random() * 0.9);
        const bit = this.add.image(x, y, 'spark').setBlendMode(ADD).setTint(pick([0xffd27a, 0xff8a4a, 0xffffff])).setScale(0.35 + Math.random() * 0.4).setDepth(19);
        this.tweens.add({
          targets: bit,
          x: x + Math.cos(a) * dist,
          y: y + Math.sin(a) * dist,
          alpha: 0,
          duration: 1100 + Math.random() * 700,
          ease: 'Cubic.easeOut',
          onComplete: () => bit.destroy(),
        });
      }
    });
  }

  /** White flash on hulls plus a small recoil: makes hits feel physical. */
  private hitFlash(v: FleetView) {
    if (!v.box.active) return;
    const hulls = v.ships.list.filter((o): o is Phaser.GameObjects.Image => o.name === 'hull');
    hulls.forEach((h) => h.setTintFill(0xffffff));
    this.time.delayedCall(70, () => hulls.forEach((h) => h.active && h.clearTint()));
    this.tweens.add({ targets: v.ships, x: { from: 0, to: Phaser.Math.Between(-5, 5) }, duration: 50, yoyo: true, ease: 'Sine.easeOut' });
  }

  private captureFx(systemId: string) {
    const sys = store.game.systems.find((s) => s.id === systemId)!;
    const x = px(sys.x);
    const y = py(sys.y);
    const wave = this.add.image(x, y, 'ring').setTint(OWNER_COLOR[sys.owner]).setScale(0.15).setDepth(18).setBlendMode(ADD);
    this.tweens.add({ targets: wave, scale: 1.4, alpha: 0, duration: 800, ease: 'Cubic.easeOut', onComplete: () => wave.destroy() });
    const body = this.bodies.get(systemId);
    if (body) this.tweens.add({ targets: body, scale: { from: 1.3, to: 1 }, duration: 700, ease: 'Elastic.easeOut' });
    // A pillar of light in the new owner's colour, and a burst of embers.
    const beam = this.add.image(x, y - 40, 'glow').setBlendMode(ADD).setTint(OWNER_COLOR[sys.owner]).setDisplaySize(18, 0).setDepth(17).setOrigin(0.5, 0.5);
    this.tweens.add({ targets: beam, displayHeight: 240, alpha: { from: 1, to: 0 }, duration: 1100, ease: 'Cubic.easeOut', onComplete: () => beam.destroy() });
    const burst = this.add
      .particles(x, y, 'spark', { lifespan: { min: 500, max: 1100 }, speed: { min: 40, max: 160 }, scale: { start: 0.7, end: 0 }, tint: OWNER_COLOR[sys.owner], blendMode: ADD, emitting: false })
      .setDepth(18);
    burst.explode(36);
    this.time.delayedCall(1300, () => burst.destroy());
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
      .setDepth(21)
      .setScale(0.6);
    this.tweens.add({ targets: t, scale: 1, duration: 300, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, y: y - 26, alpha: { from: 1, to: 0 }, duration: 1400, ease: 'Sine.easeOut', onComplete: () => t.destroy() });
  }

  private ripple(x: number, y: number, color = 0xffffff) {
    const r = this.add.image(x, y, 'ring').setTint(color).setScale(0.08).setDepth(22).setBlendMode(ADD);
    this.tweens.add({ targets: r, scale: 0.45, alpha: 0, duration: 350, ease: 'Cubic.easeOut', onComplete: () => r.destroy() });
  }

  /** A bright pulse runs along a fleet's new route: "order received". */
  private routePulse(fleetId: string) {
    const f = store.game.fleets.find((x) => x.id === fleetId);
    if (!f?.path.length) return;
    const pts = [f.systemId, ...f.path].map((id) => store.game.systems.find((s) => s.id === id)!).map((s) => ({ x: px(s.x), y: py(s.y) }));
    const dot = this.add.image(pts[0].x, pts[0].y, 'glow').setDisplaySize(26, 26).setTint(0xbfe6ff).setBlendMode(ADD).setDepth(12);
    this.tweens.addCounter({
      from: 0,
      to: pts.length - 1,
      duration: 260 * (pts.length - 1),
      ease: 'Sine.easeInOut',
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        const i = Math.min(Math.floor(k), pts.length - 2);
        const f2 = k - i;
        dot.setPosition(pts[i].x + (pts[i + 1].x - pts[i].x) * f2, pts[i].y + (pts[i + 1].y - pts[i].y) * f2);
      },
      onComplete: () => {
        this.ripple(dot.x, dot.y, 0x9fd1ff);
        dot.destroy();
      },
    });
    const v = this.fleets.get(fleetId);
    if (v) {
      this.spring(v.ships, 1.25);
      this.time.delayedCall(220, () => v.box.active && this.spring(v.ships, 1));
    }
  }

  // ---------- input ----------

  private setupInput() {
    const cam = this.cameras.main;
    // Bounds wider than the map: you can always pan a bit, even at the default zoom.
    cam.setBounds(-260, -220, W + 520, H + 440);
    cam.centerOn(W / 2, H / 2);
    this.input.mouse?.disableContextMenu();

    this.input.topOnly = false; // we pick the target ourselves, see hitOf
    /**
     * What a click means. A click on a planet's disc always means the planet, even if a fleet
     * sprite overlaps it; sprites of fleets that no longer exist are ignored.
     */
    const hitOf = (over: Phaser.GameObjects.GameObject[], wp?: { x: number; y: number }) => {
      const tagged = over.filter((o) => o.getData('kind') && (o.getData('kind') !== 'fleet' || store.game.fleets.some((f) => f.id === o.getData('id'))));
      const world = tagged.find((o) => o.getData('kind') === 'system');
      const sys = world && store.game.systems.find((x) => x.id === world.getData('id'));
      const pick = sys && wp && Phaser.Math.Distance.Between(wp.x, wp.y, px(sys.x), py(sys.y)) <= radiusOf(sys) + 4 ? world : tagged[0];
      return { kind: pick?.getData('kind') as string | undefined, id: pick?.getData('id') as string | undefined };
    };

    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (busy) return this.skipBattles(); // a click during the turn animation skips the battles
      this.vel = { x: 0, y: 0 };
      this.focusTarget = null;
      Object.assign(this.ptr, { downX: p.x, downY: p.y, dragging: false, snap: null });
      const { kind, id } = hitOf(over, cam.getWorldPoint(p.x, p.y));
      const own = kind === 'fleet' && store.game.fleets.find((f) => f.id === id)?.owner === PLAYER;
      this.ptr.dragFleet = p.leftButtonDown() && own && !busy ? id! : null;
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown) return;
      if (!this.ptr.dragging && Phaser.Math.Distance.Between(p.x, p.y, this.ptr.downX, this.ptr.downY) > 6) {
        this.ptr.dragging = true;
        hideTip();
        if (this.ptr.dragFleet) {
          const f = store.game.fleets.find((x) => x.id === this.ptr.dragFleet)!;
          if (store.selectedFleet !== f.id) select(f.systemId, f.id);
        }
      }
      if (!this.ptr.dragging) return;
      if (this.ptr.dragFleet) this.updateOrderDrag(p);
      else {
        const dx = (p.x - p.prevPosition.x) / cam.zoom;
        const dy = (p.y - p.prevPosition.y) / cam.zoom;
        cam.scrollX -= dx;
        cam.scrollY -= dy;
        this.vel = { x: -dx, y: -dy }; // released into momentum on pointerup
      }
    });

    this.input.on('pointerup', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      const wp = cam.getWorldPoint(p.x, p.y);
      const { kind, id } = hitOf(over, wp);
      if (p.rightButtonReleased()) this.onRightClick(kind, id, wp);
      else if (this.ptr.dragFleet && this.ptr.dragging) this.finishOrderDrag();
      else if (!this.ptr.dragging) {
        this.vel = { x: 0, y: 0 };
        const now = this.time.now;
        const double = kind && id === this.ptr.lastClickId && now - this.ptr.lastClickAt < 350;
        this.ptr.lastClickAt = now;
        this.ptr.lastClickId = id ?? '';
        if (kind) this.ripple(wp.x, wp.y);
        if (kind === 'system' && double && !store.selectedFleet) {
          const s = store.game.systems.find((x) => x.id === id)!;
          this.focusOn(px(s.x), py(s.y), Math.max(this.targetZoom, 1.8));
          select(id!); // zoom in and still open the world
        } else if (kind === 'system') this.onSystemClick(id!);
        else if (kind === 'fleet') this.onFleetClick(id!);
        else select(null);
      }
      Object.assign(this.ptr, { dragFleet: null, dragging: false, snap: null });
      this.dragPoint = null;
      if (!over.length) this.preview = null;
    });

    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      this.targetZoom = Phaser.Math.Clamp(this.targetZoom * (dy > 0 ? 0.85 : 1.18), MIN_ZOOM, MAX_ZOOM);
      this.anchor = { x: p.x, y: p.y };
      this.focusTarget = null;
    });

    // Leaving the canvas fires no pointerout on objects, so clear hover state here.
    this.input.on('gameout', () => {
      if (!this.ptr.dragFleet) this.preview = null;
      hideTip();
    });
  }

  /** While dragging a fleet: snap to the nearest world, preview the route and the odds. */
  private updateOrderDrag(p: Phaser.Input.Pointer) {
    const f = store.game.fleets.find((x) => x.id === this.ptr.dragFleet);
    if (!f) return;
    const wp = this.cameras.main.getWorldPoint(p.x, p.y);
    this.dragPoint = { x: wp.x, y: wp.y };
    let best: StarSystem | null = null;
    let bestD = Infinity;
    for (const s of store.game.systems) {
      if (!store.game.intel[s.id]) continue;
      const d = Phaser.Math.Distance.Between(wp.x, wp.y, px(s.x), py(s.y));
      if (d < Math.max(42, radiusOf(s) + 26) && d < bestD) [best, bestD] = [s, d];
    }
    this.ptr.snap = best && best.id !== f.systemId ? best.id : null;
    this.preview = this.ptr.snap ? findPath(store.game, f.systemId, this.ptr.snap) : null;
    if (this.ptr.snap && this.preview) {
      const odds = cachedOdds(store.game, f, this.ptr.snap);
      const turns = Math.ceil(this.preview.length / fleetSpeed(store.game, f));
      const oddsText = !sight().has(this.ptr.snap) ? 'odds unknown (fog)' : odds === null ? 'no enemies' : `<b style="color:${pctColor(odds)}">${Math.round(odds * 100)}% win chance</b>`;
      this.tip(`<b>${best!.name}</b><br>${turns} turn${turns > 1 ? 's' : ''} · ${oddsText}<br><i>Release to send</i>`, p);
    } else hideTip();
  }

  private finishOrderDrag() {
    const fleetId = this.ptr.dragFleet;
    hideTip();
    if (!fleetId || !this.ptr.snap) return;
    this.sendFleet(fleetId, this.ptr.snap);
  }

  private onRightClick(kind: string | undefined, id: string | undefined, wp: Phaser.Math.Vector2) {
    const f = store.game.fleets.find((x) => x.id === store.selectedFleet);
    const target = kind === 'system' ? id : kind === 'fleet' ? store.game.fleets.find((x) => x.id === id)?.systemId : undefined;
    if (f && target && target !== f.systemId) {
      this.ripple(wp.x, wp.y, 0x9fd1ff);
      this.sendFleet(f.id, target);
    } else if (kind === 'system') select(id!);
  }

  /**
   * Two clear modes:
   * - Orders mode (one of your fleets selected, banner + crosshair): clicking a world sends the fleet there.
   * - Normal mode: clicking a world opens its card (build, develop, inspect).
   */
  private onSystemClick(systemId: string) {
    const fleet = store.game.fleets.find((f) => f.id === store.selectedFleet);
    if (fleet && systemId !== fleet.systemId) return this.sendFleet(fleet.id, systemId);
    sfx.click();
    select(systemId); // also leaves orders mode when clicking the fleet's own world
  }

  /** Your fleet: enter orders mode (click again to leave). Enemy fleet: attack it in orders mode, else inspect its world. */
  private onFleetClick(fleetId: string) {
    const f = store.game.fleets.find((x) => x.id === fleetId);
    if (!f) return;
    if (f.owner !== PLAYER) return this.onSystemClick(f.systemId);
    sfx.click();
    select(f.systemId, store.selectedFleet === f.id ? null : f.id);
  }

  private sendFleet(fleetId: string, to: string) {
    this.ptr.lastClickId = ''; // an order click is not the first half of a double-click
    command({ type: 'move', fleetId, to });
    if (store.message) return; // illegal order: keep orders mode, the panel shows why
    this.routePulse(fleetId);
    select(null); // order given: back to normal mode
  }

  private hoverSystem(systemId: string, p: Phaser.Input.Pointer) {
    if (this.ptr.dragFleet) return; // the order drag owns the preview and tooltip
    const { game, selectedFleet } = store;
    const sys = game.systems.find((s) => s.id === systemId)!;
    const fleet = game.fleets.find((f) => f.id === selectedFleet);
    this.preview = fleet && fleet.systemId !== systemId ? findPath(game, fleet.systemId, systemId) : null;
    if (!fleet && systemId === store.selectedSystem) return hideTip(); // its action card is open; don't cover it
    if (!sight().has(systemId)) {
      const seen = game.intel[systemId];
      const fogLines = [`<b>${sys.name}</b>`, seen ? `Last seen turn ${seen.turn}: <span style="color:${OWNER_CSS[seen.owner]}">${FACTION_NAMES[seen.owner]}</span>` : 'Unexplored', '<i>Hidden by the fog. A scout sees 2 lanes.</i>'];
      if (this.preview && fleet) {
        const turns = Math.ceil(this.preview.length / fleetSpeed(game, fleet));
        fogLines.push(`<i>${turns} turn${turns > 1 ? 's' : ''}</i> · odds unknown`);
      }
      return this.tip(fogLines.join('<br>'), p);
    }
    const strength = (o: FactionId) => game.fleets.filter((f) => f.systemId === systemId && f.owner === o).reduce((a, f) => a + unitCount(f.units), 0);
    const lines = [
      `<b>${sys.name}</b>`,
      `<span style="color:${OWNER_CSS[sys.owner]}">${FACTION_NAMES[sys.owner]}</span>`,
      `Industry ${sys.industry} · Defense ${sys.defense}/${sys.maxDefense}${sys.shipyard ? ' · Shipyard' : ''}`,
    ];
    const l = strength('league');
    const m = strength('machines');
    if (l || m) lines.push(`Ships: <span style="color:${OWNER_CSS.league}">${l}</span> vs <span style="color:${OWNER_CSS.machines}">${m}</span>`);
    if (this.preview && fleet) {
      const odds = cachedOdds(game, fleet, systemId);
      const oddsText = odds === null ? 'no enemies there' : `<b style="color:${pctColor(odds)}">${Math.round(odds * 100)}% win chance</b>`;
      const turns = Math.ceil(this.preview.length / fleetSpeed(game, fleet));
      lines.push(`<i>${turns} turn${turns > 1 ? 's' : ''}</i> · ${oddsText}`);
    }
    this.tip(lines.join('<br>'), p);
  }

  private hoverFleet(fleetId: string, p: Phaser.Input.Pointer) {
    if (this.ptr.dragging) return;
    const f = store.game.fleets.find((x) => x.id === fleetId);
    if (!f) return;
    const units = entries(f.units)
      .filter(([, n]) => n > 0)
      .map(([id, n]: [UnitId, number]) => `${n}× ${UNITS[id].name}`)
      .join('<br>');
    const t = TITANS.find((x) => x.id === titanOf(f));
    const hint = f.owner === PLAYER ? (f.path.length ? `En route, ${turnsLeft(store.game, f)} turn(s)` : '<b>Click to give orders</b>') : t ? `<b>☠ Titan ${UNITS[t.id].name}</b>, ${t.title}<br>${t.ability}` : 'Enemy fleet';
    this.tip(`<b style="color:${OWNER_CSS[f.owner]}">${FACTION_NAMES[f.owner]}</b><br>${units}<br><i>${hint}</i>`, p);
  }

  private tip(html: string, p: Phaser.Input.Pointer) {
    const e = p.event as MouseEvent;
    if (typeof e?.clientX === 'number') showTip(html, e.clientX, e.clientY);
  }

  // ---------- per frame ----------

  update(time: number, delta: number) {
    this.updateCamera(delta);

    for (const o of this.orbiters) {
      const a = o.phase + time * 0.0007;
      o.img.setPosition(o.x + Math.cos(a) * o.r, o.y + Math.sin(a) * o.r * 0.4);
    }

    // Marching-ants routes: planned paths (blue), enemy attacks (red), preview (white).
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
      else if (sight().has(f.systemId)) drawRoute(f.systemId, f.path, 0xff4a3a, 2.5); // telegraphed machine attack, if we see the fleet
    }
    const sel = store.game.fleets.find((f) => f.id === (this.ptr.dragFleet ?? store.selectedFleet));
    if (sel && this.preview?.length) drawRoute(sel.systemId, this.preview, 0xffffff, 2);

    // Order drag: an elastic tether from the fleet to the cursor (or the snapped world).
    const dragView = this.ptr.dragFleet ? this.fleets.get(this.ptr.dragFleet) : null;
    if (dragView && this.dragPoint) {
      const snap = this.ptr.snap ? pos.get(this.ptr.snap) : null;
      const end = snap ? { x: px(snap.x), y: py(snap.y) } : this.dragPoint;
      const f = store.game.fleets.find((x) => x.id === this.ptr.dragFleet)!;
      const odds = snap ? cachedOdds(store.game, f, snap.id) : null;
      const color = !snap ? 0xbfd9ff : odds === null || !sight().has(snap.id) ? 0x9fd1ff : odds >= 0.7 ? 0x8fe39a : odds >= 0.4 ? 0xffd27a : 0xff8a80;
      this.paths.lineStyle(3, color, 0.9).lineBetween(dragView.box.x, dragView.box.y, end.x, end.y);
      this.paths.fillStyle(color, 0.9).fillCircle(end.x, end.y, snap ? 7 + Math.sin(time / 120) * 2 : 4);
    }

    this.placeCard();
  }

  private updateCamera(delta: number) {
    const cam = this.cameras.main;
    const step = delta / 16.7;
    if (Math.abs(cam.zoom - this.targetZoom) > 0.0005) {
      // Smooth zoom that keeps the anchor point (cursor or screen center) fixed.
      const a = this.focusTarget ? { x: W / 2, y: H / 2 } : this.anchor;
      const z = cam.zoom + (this.targetZoom - cam.zoom) * Math.min(1, 0.18 * step);
      const wx = cam.scrollX + W / 2 + (a.x - W / 2) / cam.zoom;
      const wy = cam.scrollY + H / 2 + (a.y - H / 2) / cam.zoom;
      cam.setZoom(z);
      cam.setScroll(wx - W / 2 - (a.x - W / 2) / z, wy - H / 2 - (a.y - H / 2) / z);
    }
    if (this.focusTarget) {
      const k = Math.min(1, 0.12 * step);
      cam.scrollX += (this.focusTarget.x - W / 2 - cam.scrollX) * k;
      cam.scrollY += (this.focusTarget.y - H / 2 - cam.scrollY) * k;
      if (this.time.now > this.focusTarget.until) this.focusTarget = null; // bounds may stop us short
    } else if (!this.input.activePointer.isDown && (Math.abs(this.vel.x) > 0.02 || Math.abs(this.vel.y) > 0.02)) {
      // Momentum after a pan, with friction.
      cam.scrollX += this.vel.x * step;
      cam.scrollY += this.vel.y * step;
      const friction = Math.pow(0.9, step);
      this.vel = { x: this.vel.x * friction, y: this.vel.y * friction };
    }
  }

  /** Keeps the floating action card next to the selected world on screen. */
  private placeCard() {
    const sys = store.game.systems.find((s) => s.id === store.selectedSystem);
    const mapEl = this.game.canvas.parentElement;
    if (!sys || !mapEl) return placeAction(null);
    const cam = this.cameras.main;
    const c = this.game.canvas.getBoundingClientRect();
    const m = mapEl.getBoundingClientRect();
    const sx = (px(sys.x) - cam.scrollX - W / 2) * cam.zoom + W / 2;
    const sy = (py(sys.y) - cam.scrollY - H / 2) * cam.zoom + H / 2;
    const scale = c.width / W;
    const toCss = (wx: number, wy: number) => ({
      x: c.left - m.left + ((wx - cam.scrollX - W / 2) * cam.zoom + W / 2) * scale,
      y: c.top - m.top + ((wy - cam.scrollY - H / 2) * cam.zoom + H / 2) * scale,
    });
    const avoid = [
      ...store.game.systems.filter((s) => s.id !== sys.id).map((s) => toCss(px(s.x), py(s.y))),
      ...[...this.fleets.values()].map((v) => toCss(v.box.x, v.box.y)),
    ];
    placeAction({
      avoid,
      x: c.left - m.left + sx * scale,
      y: c.top - m.top + sy * scale,
      r: (radiusOf(sys) + 14) * cam.zoom * scale,
      mapW: m.width,
      mapH: m.height,
      hidden: busy || this.ptr.dragging,
    });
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
