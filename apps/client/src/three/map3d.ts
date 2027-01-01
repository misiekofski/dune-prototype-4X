// The galaxy map (Three.js): camera, worlds, lanes, fog of war, fleets, orders, turn animation and battles.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { CHAPTERS, UNITS, type FactionId } from '@jihad/content';
import { entries, findPath, knownOwner, unitCount, type Fleet, type StarSystem, type TurnReport } from '@jihad/sim';
import { placeAction } from '../actioncard';
import { threats } from '../advisor';
import { PLANET_LOOKS, effectCanvases, planetMap, type Look, type ShipId } from '../art';
import { OWNER_COLOR, afterTurn, captureNews, fleetTip, knownColor, resetAftermath, systemTip, titanOf, type MapView } from '../shared';
import { sfx } from '../sfx';
import { PLAYER, busy, command, hero, select, setBusy, sight, store } from '../store';
import { hideTip, showTip } from '../ui';
import { shipLength, shipMesh } from './ships3d';
import { fresnelMaterial } from './materials3d';
import { Particles } from './particles3d';
import { playBattle3D, type Battle3DHost, type Playback3D } from './battle3d';
import { battleMode, logSize } from '../battlelog';
import { cachedOdds } from '../advisor';
import { fleetSpeed, type BattleLog } from '@jihad/sim';


const SPREAD_X = 1100;
const SPREAD_Z = 710;
const MOVE_MS = 1400;
const BATTLE_MS = 1300;
const BATTLE_SPAN = 2400;
const HOME_VIEW = new THREE.Vector3(0, 880, 900); // camera offset from the target at the start: the whole map
const BOUNDS = { x: 650, z: 450 };

const wx = (s: StarSystem) => (s.x - 0.5) * SPREAD_X;
const wz = (s: StarSystem) => (s.y - 0.5) * SPREAD_Z;
const LOOKS = Object.keys(PLANET_LOOKS) as Look[];
const NAMED_LOOK: Record<string, Look> = {
  salusa: 'ocean', poritrin: 'ocean', rossak: 'jungle', ginaz: 'ocean', arrakis: 'desert', harmonthep: 'gas',
  anbus: 'desert', tlulax: 'rock', richese: 'ice', bela: 'gas', giedi: 'rock', corrin: 'lava',
};
const lookOf = (id: string) => NAMED_LOOK[id] ?? LOOKS[[...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % LOOKS.length];
const hashOf = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 3);
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

// ---------- shaders ----------

/** Fog of war: drifting smoke over the map with holes where the League can see. */
const FOG_MAX = 40;
function fogMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, holes: { value: Array.from({ length: FOG_MAX }, () => new THREE.Vector4()) }, count: { value: 0 } },
    vertexShader: `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float time; uniform vec4 holes[${FOG_MAX}]; uniform int count; varying vec2 vP;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
      void main() {
        vec2 p = vP * 0.004;
        float d = fbm(p + vec2(time * 0.012, time * 0.007)) * 0.7 + fbm(p * 2.3 - time * 0.01) * 0.3;
        float a = 0.86 + 0.12 * d;
        for (int i = 0; i < ${FOG_MAX}; i++) {
          if (i >= count) break;
          float dist = distance(vP, holes[i].xy);
          a *= 1.0 - holes[i].w * smoothstep(holes[i].z, holes[i].z * 0.35, dist);
        }
        vec3 col = mix(vec3(0.003, 0.002, 0.006), vec3(0.022, 0.011, 0.006), d);
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/** Marching dashes along a route line. */
function routeMaterial(color: number) {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, color: { value: new THREE.Color(color) } },
    vertexShader: `attribute float lineDistance; varying float vD; void main() { vD = lineDistance; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float time; uniform vec3 color; varying float vD;
      void main() { if (fract((vD - time * 40.0) / 16.0) > 0.55) discard; gl_FragColor = vec4(color, 1.0); }`,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

// ---------- views of game objects ----------

interface SysView {
  root: THREE.Group;
  body: THREE.Group; // planet + atmosphere, scaled on hover
  planet: THREE.Mesh;
  rim: THREE.Mesh;
  halo: THREE.Mesh;
  glow: THREE.Sprite;
  ring?: THREE.Mesh;
  shield: THREE.Mesh;
  station?: THREE.Group;
  label: CSS2DObject;
  hit: THREE.Mesh;
  r: number;
  spin: number;
  hover: number;
}

interface FleetView {
  root: THREE.Group;
  ships: THREE.Group;
  base: THREE.Sprite;
  ring: THREE.Mesh;
  label: CSS2DObject;
  hit: THREE.Mesh;
  owner: FactionId;
  sig: string;
  flying: boolean;
  bob: number;
}

interface Anim {
  t0: number;
  dur: number;
  step: (k: number) => void;
  done?: () => void;
}

export function startMap3D(container: HTMLElement): MapView {
  return new Map3D(container);
}

class Map3D implements MapView {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private css: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private timer = new THREE.Timer();
  private ray = new THREE.Raycaster();
  private textures = new Map<string, THREE.Texture>();

  private world = new THREE.Group(); // everything rebuilt for a new game
  private systems = new Map<string, SysView>();
  private fleets = new Map<string, FleetView>();
  private lanes = new THREE.Group();
  private routes = new THREE.Group();
  private markers = new THREE.Group();
  private fx = new THREE.Group();
  private fog!: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private selRing!: THREE.Mesh;
  private anims: Anim[] = [];

  private seed = -1;
  private turn = 0;
  private laneSig = '';
  private routeSig = '';
  private fogSig = '';
  private markerSig = '';
  private preview: string[] | null = null;
  private hovered: { kind: 'system' | 'fleet'; id: string } | null = null;
  private down: { x: number; y: number; button: number } | null = null;
  private lastClick = { id: '', at: 0 };
  private focus: { target: THREE.Vector3; dist: number | null } | null = null;
  private skipAll = false;
  private cancelWait: (() => void) | null = null;
  private shake = 0;
  private fire = new Particles(8000, true); // glowing fire, sparks, trails
  private smoke = new Particles(3000, false); // dark smoke
  private lights: THREE.PointLight[] = []; // a fixed pool: adding lights at runtime would recompile every shader
  private orbitSpeed = 0;
  private now = 0;
  private merging = new Map<string, string>();
  private playback: Playback3D | null = null;
  private drag: { fleetId: string; x: number; y: number; active: boolean; snap: string | null } | null = null;
  private tether: THREE.Line | null = null;

  constructor(private container: HTMLElement) {
    const { w, h } = this.size();
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.prepend(this.renderer.domElement);
    this.renderer.domElement.classList.add('map3d');

    this.css = new CSS2DRenderer();
    this.css.setSize(w, h);
    this.css.domElement.className = 'labels3d';
    container.prepend(this.css.domElement); // under the canvas in DOM order, raised by CSS z-index

    this.camera = new THREE.PerspectiveCamera(42, w / h, 1, 8000);
    this.camera.position.copy(HOME_VIEW);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false; // pan along the galaxy plane
    this.controls.minDistance = 180;
    this.controls.maxDistance = 1800;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = 1.22;
    this.controls.zoomToCursor = true;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.85, 0.55, 0.62));
    this.composer.addPass(new OutputPass());

    this.scene.background = new THREE.Color(0x040306);
    this.scene.add(new THREE.AmbientLight(0x6a6070, 0.55));
    this.scene.add(new THREE.HemisphereLight(0x8fa8ff, 0x3a2010, 0.35));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    sun.position.set(-500, 400, 260); // from the upper left, like the 2D art
    this.scene.add(sun);
    this.scene.add(this.smoke.points, this.fire.points);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 260, 1.6);
      this.lights.push(l);
      this.scene.add(l);
    }
    this.backdrop();
    this.scene.add(this.world);

    new ResizeObserver(() => this.resize()).observe(container);
    this.input();
    this.renderer.setAnimationLoop(() => this.frame());
    this.sync();
  }

  // ---------- MapView ----------

  sync() {
    if (store.game.seed !== this.seed) return this.build();
    if (store.game.turn !== this.turn && store.report) {
      this.turn = store.game.turn;
      this.animateTurn(store.report);
    } else if (!busy) this.refresh();
  }

  zoomBy(f: number) {
    this.setDistance(this.camera.position.distanceTo(this.controls.target) / f);
  }

  resetView() {
    this.focus = { target: new THREE.Vector3(0, 0, 0), dist: HOME_VIEW.length() };
  }

  nudge(dx: number, dy: number) {
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
    const k = this.camera.position.distanceTo(this.controls.target) / 400;
    const d = right.multiplyScalar(dx * k).add(fwd.multiplyScalar(-dy * k));
    this.controls.target.add(d);
    this.camera.position.add(d);
    this.focus = null;
  }

  skipBattles() {
    this.skipAll = true;
    this.playback?.skip();
    this.cancelWait?.();
  }

  // ---------- setup ----------

  private size() {
    const r = this.container.getBoundingClientRect();
    return { w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)) };
  }

  private resize() {
    const { w, h } = this.size();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.css.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tex(key: string, canvas: () => HTMLCanvasElement, wrap = false) {
    if (!this.textures.has(key)) {
      const t = new THREE.CanvasTexture(canvas());
      t.colorSpace = THREE.SRGBColorSpace;
      if (wrap) t.wrapS = THREE.RepeatWrapping;
      t.anisotropy = 4;
      this.textures.set(key, t);
    }
    return this.textures.get(key)!;
  }

  private glowTex() {
    return this.tex('glow', () => effectCanvases().glow);
  }

  /** Stars, nebulae and a faint galactic glow: drawn once, never rebuilt. */
  private backdrop() {
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    for (const [count, size, rMin, rMax] of [[2600, 1.1, 2500, 3200], [700, 1.9, 1800, 2400], [260, 2.8, 1500, 2000]] as const) {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(rand(rMin, rMax));
        v.y = Math.abs(v.y) * 0.6 - 300; // mostly around and below the galaxy plane
        pos.set([v.x, v.y, v.z], i * 3);
        c.setHSL(Math.random() < 0.5 ? 0.6 : 0.09, 0.5, rand(0.6, 0.95));
        col.set([c.r, c.g, c.b], i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, toneMapped: false })));
    }
    const nebula = this.tex('nebula', () => effectCanvases().nebula);
    const tints = [0x8a4a1f, 0x6a2f14, 0x9c5a22, 0x3a2a5f, 0x5a3a1a, 0x2a1f4a];
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: nebula, color: tints[i % tints.length], transparent: true, opacity: rand(0.25, 0.45), blending: THREE.AdditiveBlending, depthWrite: false, rotation: rand(0, 6.3) }));
      s.position.set(rand(-1600, 1600), rand(-900, -250), rand(-1300, 900));
      s.scale.setScalar(rand(900, 1900));
      this.scene.add(s);
    }
    const disk = new THREE.Mesh(
      new THREE.PlaneGeometry(2600, 1900),
      new THREE.MeshBasicMaterial({ map: this.glowTex(), color: 0x7a4a24, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    disk.rotation.x = -Math.PI / 2;
    disk.position.y = -60;
    this.scene.add(disk);
  }

  /** New game: rebuild worlds, fleets and the fog from scratch. */
  private build() {
    if (busy) setBusy(false);
    this.world.clear();
    for (const v of this.systems.values()) v.root.traverse((o) => o instanceof CSS2DObject && o.element.remove());
    for (const v of this.fleets.values()) v.root.traverse((o) => o instanceof CSS2DObject && o.element.remove());
    this.systems.clear();
    this.fleets.clear();
    this.lanes = new THREE.Group();
    this.routes = new THREE.Group();
    this.markers = new THREE.Group();
    this.fx = new THREE.Group();
    this.world.add(this.lanes, this.routes, this.markers, this.fx);
    this.laneSig = this.routeSig = this.fogSig = this.markerSig = '';
    this.seed = store.game.seed;
    this.turn = store.game.turn;
    resetAftermath();
    for (const sys of store.game.systems) this.addSystem(sys);
    this.selRing = new THREE.Mesh(new THREE.RingGeometry(1, 1.08, 64), new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.55, side: THREE.DoubleSide, toneMapped: false }));
    this.selRing.rotation.x = -Math.PI / 2;
    this.selRing.visible = false;
    this.world.add(this.selRing);
    this.fog = new THREE.Mesh(new THREE.PlaneGeometry(4200, 3200), fogMaterial());
    this.fog.rotation.x = -Math.PI / 2;
    this.fog.position.y = 34;
    this.fog.renderOrder = 10;
    this.world.add(this.fog);
    const cap = store.game.systems.find((x) => x.id === store.game.capitals.league)!;
    this.controls.target.set(THREE.MathUtils.clamp(wx(cap), -BOUNDS.x, BOUNDS.x) * 0.6, 0, wz(cap) * 0.6);
    this.camera.position.copy(this.controls.target).addScaledVector(HOME_VIEW, 0.8);
    this.refresh();
  }

  /** Screen position of a world or fleet, in CSS pixels of the page (used by QA scripts). */
  screenOf(id: string): { x: number; y: number } | null {
    const s = store.game.systems.find((x) => x.id === id);
    const fleet = this.fleets.get(id);
    if (!s && !fleet) return null;
    const v = (s ? new THREE.Vector3(wx(s), 0, wz(s)) : fleet!.root.position.clone()).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  private addSystem(sys: StarSystem) {
    const r = sys.capital ? 21 : 9.5 + sys.industry * 1.8;
    const root = new THREE.Group();
    root.position.set(wx(sys), 0, wz(sys));
    const body = new THREE.Group();
    const look = lookOf(sys.id);
    const map = this.tex(`map-${look}`, () => planetMap(look), true);
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(r, 48, 32),
      new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0.05, ...(look === 'lava' ? { emissive: 0xff5a22, emissiveMap: map, emissiveIntensity: 0.55 } : {}) }),
    );
    planet.rotation.z = ((hashOf(sys.id) % 9) - 4) * 0.06; // axial tilt
    const rim = new THREE.Mesh(new THREE.SphereGeometry(r * 1.01, 48, 32), fresnelMaterial(0xffffff, 2.6, 1.1, THREE.FrontSide));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 1.28, 48, 32), fresnelMaterial(0xffffff, 3.2, 0.9, THREE.BackSide));
    body.add(planet, rim, halo);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex(), transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(r * 6);
    root.add(glow, body);
    let ring: THREE.Mesh | undefined;
    if (sys.capital) {
      ring = new THREE.Mesh(new THREE.RingGeometry(r * 1.7, r * 1.95, 96), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.set(-Math.PI / 2 + 0.35, 0.2, 0);
      body.add(ring);
    }
    const shield = new THREE.Mesh(new THREE.SphereGeometry(r * 1.7, 32, 24), fresnelMaterial(0x8fd0ff, 1.6, 0.8, THREE.FrontSide));
    shield.visible = false;
    body.add(shield);
    const el = document.createElement('div');
    el.className = `lbl3d${sys.id === hero().home ? ' home' : ''}`;
    el.textContent = sys.id === hero().home ? `★ ${sys.name}` : sys.name;
    if (sys.id === hero().home) el.style.color = hero().color;
    const label = new CSS2DObject(el);
    label.position.set(0, -r * 0.2, r + 9);
    root.add(label);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(Math.max(r + 10, 20), 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData = { kind: 'system', id: sys.id, core: r + 3 };
    root.add(hit);
    this.world.add(root);
    this.systems.set(sys.id, { root, body, planet, rim, halo, glow, ring, shield, label, hit, r, spin: 0.03 + (hashOf(sys.id) % 7) * 0.012, hover: 1 });
  }

  // ---------- state -> visuals ----------

  private refresh() {
    const { game, selectedSystem, selectedFleet } = store;
    const vis = sight();
    const explored = (id: string) => !!game.intel[id];

    for (const sys of game.systems) {
      const v = this.systems.get(sys.id)!;
      const known = explored(sys.id);
      v.root.visible = known;
      v.label.element.style.display = known ? '' : 'none';
      v.label.element.classList.toggle('dim', known && !vis.has(sys.id));
      const color = knownColor(sys.id);
      (v.rim.material as THREE.ShaderMaterial).uniforms.color.value.set(color);
      (v.halo.material as THREE.ShaderMaterial).uniforms.color.value.set(color);
      v.glow.material.color.set(color);
      (v.ring?.material as THREE.MeshBasicMaterial | undefined)?.color.set(color);
      v.shield.visible = known && vis.has(sys.id) && sys.upgrades.fortress > 0;
      (v.shield.material as THREE.ShaderMaterial).uniforms.strength.value = 0.35 + 0.25 * sys.upgrades.fortress;
      if (sys.shipyard && !v.station) {
        v.station = new THREE.Group();
        const st = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.5, 6, 16), new THREE.MeshStandardMaterial({ color: 0xdfe6f2, metalness: 0.8, roughness: 0.3 }));
        const light = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), new THREE.MeshBasicMaterial({ color: 0x7fc8ff, toneMapped: false }));
        st.rotation.x = Math.PI / 2;
        v.station.add(st, light);
        v.root.add(v.station);
      }
    }

    this.drawLanes();
    const sel = game.systems.find((s) => s.id === selectedSystem);
    this.selRing.visible = !!sel;
    if (sel) {
      const r = this.systems.get(sel.id)!.r;
      this.selRing.position.set(wx(sel), 1, wz(sel));
      this.selRing.scale.setScalar(r * 2.1 + 8);
    }

    // Fleets: the League's, and enemies the League can see.
    const alive = new Set(game.fleets.map((f) => f.id));
    const shown = game.fleets.filter((f) => f.owner === PLAYER || vis.has(f.systemId));
    const shownIds = new Set(shown.map((f) => f.id));
    for (const [id, v] of this.fleets) {
      if (!alive.has(id)) this.destroyFleet(id, v);
      else if (!shownIds.has(id)) this.removeFleet(id, v, false);
    }
    for (const f of shown) {
      const v = this.fleets.get(f.id) ?? this.addFleet(f);
      const sig = JSON.stringify(f.units);
      if (sig !== v.sig) {
        this.buildShips(v, f);
        v.sig = sig;
      }
      const titan = titanOf(f);
      v.label.element.textContent = titan ? `☠ ${UNITS[titan].name} · ${unitCount(f.units)}` : `${unitCount(f.units)}`;
      v.ring.visible = f.id === selectedFleet;
      if (!v.flying) {
        const p = this.slotOf(f);
        if (v.root.position.distanceTo(p) > 0.5) this.glide(v, p, 450);
      }
    }

    this.drawMarkers();
    this.drawFog();
    this.renderer.domElement.style.cursor = selectedFleet ? 'crosshair' : '';
    if (store.focusSystem) {
      const s = game.systems.find((x) => x.id === store.focusSystem);
      store.focusSystem = null;
      if (s) this.focus = { target: new THREE.Vector3(wx(s), 0, wz(s)), dist: Math.min(this.camera.position.distanceTo(this.controls.target), 620) };
    }
  }

  private drawLanes() {
    const { game } = store;
    const vis = sight();
    const explored = (id: string) => !!game.intel[id];
    const sig = game.lanes.map(([a, b]) => (explored(a) && explored(b) ? `${a}${b}${knownOwner(game, a, vis)}${knownOwner(game, b, vis)}` : '')).join('|');
    if (sig === this.laneSig) return;
    this.laneSig = sig;
    this.disposeChildren(this.lanes);
    const pos = new Map(game.systems.map((s) => [s.id, s]));
    for (const [a, b] of game.lanes) {
      if (!explored(a) || !explored(b)) continue; // fog of war: unknown lanes stay hidden
      const [A, B] = [pos.get(a)!, pos.get(b)!];
      const [oa, ob] = [knownOwner(game, a, vis), knownOwner(game, b, vis)];
      const same = !!oa && oa === ob;
      const color = same ? OWNER_COLOR[oa] : 0x8a6a40;
      const curve = new THREE.LineCurve3(new THREE.Vector3(wx(A), 0, wz(A)), new THREE.Vector3(wx(B), 0, wz(B)));
      for (const [radius, opacity] of [[0.45, same ? 0.75 : 0.45], [2.6, 0.07]] as const) {
        this.lanes.add(
          new THREE.Mesh(
            new THREE.TubeGeometry(curve, 1, radius, 6, false),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
          ),
        );
      }
    }
  }

  /** Marching dashes: League orders (blue), visible machine attacks (red), the hover preview (white). */
  private drawRoutes(time: number) {
    const { game } = store;
    const vis = sight();
    const sel = game.fleets.find((f) => f.id === store.selectedFleet);
    const list: [string, string[], number][] = [];
    for (const f of game.fleets) {
      if (!f.path.length) continue;
      if (f.owner === PLAYER) list.push([f.systemId, f.path, 0x9fd1ff]);
      else if (vis.has(f.systemId)) list.push([f.systemId, f.path, 0xff4a3a]);
    }
    if (sel && this.preview?.length) list.push([sel.systemId, this.preview, 0xffffff]);
    const sig = JSON.stringify(list);
    if (sig !== this.routeSig) {
      this.routeSig = sig;
      this.disposeChildren(this.routes);
      const pos = new Map(game.systems.map((s) => [s.id, s]));
      const explored = (id: string) => !!game.intel[id];
      for (const [from, path, color] of list) {
        const ids = [from, ...path];
        const at = (id: string) => new THREE.Vector3(wx(pos.get(id)!), 3, wz(pos.get(id)!));
        // Fog of war: draw only the segments between explored worlds, as separate runs.
        const runs: THREE.Vector3[][] = [];
        let open = false; // is the previous segment drawn, so this one continues its run?
        for (let i = 1; i < ids.length; i++) {
          const seen = explored(ids[i - 1]) && explored(ids[i]);
          if (seen && open) runs.at(-1)!.push(at(ids[i]));
          else if (seen) runs.push([at(ids[i - 1]), at(ids[i])]);
          open = seen;
        }
        for (const run of runs) {
          const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(run), routeMaterial(color));
          line.computeLineDistances();
          this.routes.add(line);
        }
        if (!explored(path.at(-1)!)) continue;
        const end = at(path.at(-1)!);
        const ringR = this.systems.get(path.at(-1)!)!.r + 7;
        const ring = new THREE.Mesh(new THREE.RingGeometry(ringR, ringR + 1.2, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, toneMapped: false }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy(end);
        this.routes.add(ring);
      }
    }
    for (const o of this.routes.children) if (o instanceof THREE.Line) (o.material as THREE.ShaderMaterial).uniforms.time.value = time;
  }

  /** Gold rings on chapter objectives, red labels on worlds under threat. */
  private drawMarkers() {
    const { game } = store;
    const ch = CHAPTERS[game.chapter];
    const objectives = (ch?.objectives ?? []).flatMap((o) =>
      o.kind === 'capture' ? (game.systems.find((s) => s.id === o.system)?.owner === PLAYER ? [] : [o.system]) : o.kind === 'hold' ? o.systems : [],
    );
    const byTarget = new Map<string, { size: number; turns: number }>();
    for (const t of threats(game)) {
      const cur = byTarget.get(t.target);
      byTarget.set(t.target, { size: (cur?.size ?? 0) + t.size, turns: Math.min(cur?.turns ?? 99, t.turns) });
    }
    const sig = JSON.stringify([objectives, [...byTarget]]);
    if (sig === this.markerSig) return;
    this.markerSig = sig;
    this.markers.traverse((o) => o instanceof CSS2DObject && o.element.remove());
    this.disposeChildren(this.markers);
    for (const id of objectives) {
      const sys = game.systems.find((s) => s.id === id)!;
      const r = this.systems.get(id)!.r;
      const ring = new THREE.Mesh(new THREE.RingGeometry(r + 13, r + 15, 64), new THREE.MeshBasicMaterial({ color: 0xe0bb5c, transparent: true, opacity: 0.9, side: THREE.DoubleSide, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(wx(sys), 0.5, wz(sys));
      ring.userData.pulse = true;
      const star = document.createElement('div');
      star.className = 'mark3d objective';
      star.textContent = '★';
      const o = new CSS2DObject(star);
      o.position.set(wx(sys) - r - 10, r, wz(sys));
      this.markers.add(ring, o);
    }
    for (const [id, t] of byTarget) {
      const sys = game.systems.find((s) => s.id === id)!;
      const el = document.createElement('div');
      el.className = 'mark3d threat';
      el.textContent = `⚠${t.size}·${t.turns}`;
      const o = new CSS2DObject(el);
      o.position.set(wx(sys) + this.systems.get(id)!.r + 14, this.systems.get(id)!.r, wz(sys));
      this.markers.add(o);
    }
  }

  /** Holes in the fog: full around what we see, partial around worlds we only remember. */
  private drawFog() {
    const { game } = store;
    const vis = sight();
    const sig = `${[...vis].sort().join()}|${Object.keys(game.intel).length}`;
    if (sig === this.fogSig) return;
    this.fogSig = sig;
    const holes = this.fog.material.uniforms.holes.value as THREE.Vector4[];
    let n = 0;
    for (const sys of game.systems) {
      if (n >= FOG_MAX) break;
      // The fog plane is rotated: its local y runs along -z in the world.
      if (vis.has(sys.id)) holes[n++].set(wx(sys), -wz(sys), 190, 1);
      else if (game.intel[sys.id]) holes[n++].set(wx(sys), -wz(sys), 120, 0.6);
    }
    this.fog.material.uniforms.count.value = n;
  }

  // ---------- fleets ----------

  private addFleet(f: Fleet): FleetView {
    const root = new THREE.Group();
    root.position.copy(this.slotOf(f));
    const ships = new THREE.Group();
    const base = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex(), color: OWNER_COLOR[f.owner], transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    base.scale.set(90, 60, 1);
    const ring = new THREE.Mesh(new THREE.RingGeometry(36, 39, 48), new THREE.MeshBasicMaterial({ color: 0x9fd1ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    const el = document.createElement('div');
    el.className = `fleet3d ${f.owner}`;
    const label = new CSS2DObject(el);
    label.position.set(0, -6, 30);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(28, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData = { kind: 'fleet', id: f.id };
    ships.scale.setScalar(2);
    root.add(base, ships, ring, label, hit);
    root.scale.setScalar(0.01);
    this.world.add(root);
    const v: FleetView = { root, ships, base, ring, label, hit, owner: f.owner, sig: '', flying: false, bob: Math.random() * 6 };
    this.fleets.set(f.id, v);
    this.animate(450, (k) => root.scale.setScalar(Math.max(0.01, ease(k))));
    return v;
  }

  /** Heaviest hulls lead; at most 2 of each type so mixed fleets show their mix, 5 ships in all. */
  private buildShips(v: FleetView, f: Fleet) {
    v.ships.clear();
    const types = entries(f.units)
      .filter(([id, n]) => n > 0 && id !== 'garrison')
      .sort(([a], [b]) => UNITS[b].hull - UNITS[a].hull);
    const list = types.flatMap(([id, n]) => Array<ShipId>(Math.min(n, 2)).fill(id as ShipId)).slice(0, 5);
    const slots = [[0, 0], [-1, -1], [-1, 1], [-2, -2], [-2, 2]];
    const lead = shipLength(list[0] ?? 'frigate');
    list.forEach((id, i) => {
      const m = shipMesh(id);
      const s = i === 0 ? 1 : 0.8;
      m.scale.setScalar(s);
      m.position.set(slots[i][0] * lead * 0.55, (i % 2) * 1.5, slots[i][1] * 7);
      v.ships.add(m);
    });
    const titan = titanOf(f);
    if (titan) {
      const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex(), color: 0xff2a1a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      aura.scale.setScalar(90);
      aura.userData.pulse = true;
      v.ships.add(aura);
    }
    v.ships.rotation.y = f.owner === PLAYER ? 0 : Math.PI;
  }

  private slotOf(f: Fleet) {
    const sys = store.game.systems.find((s) => s.id === f.systemId)!;
    const same = store.game.fleets.filter((o) => o.systemId === f.systemId && o.owner === f.owner).sort((a, b) => a.id.localeCompare(b.id));
    const i = Math.max(0, same.findIndex((o) => o.id === f.id));
    const off = [0.3, 1.0, -0.4, 1.65, -1.0][i % 5];
    const ang = f.owner === 'league' ? Math.PI + off : -off;
    const r = this.systems.get(sys.id)!.r + 46;
    return new THREE.Vector3(wx(sys) + Math.cos(ang) * r, 10, wz(sys) + Math.sin(ang) * r);
  }

  private glide(v: FleetView, to: THREE.Vector3, ms: number) {
    const from = v.root.position.clone();
    this.animate(ms, (k) => v.root.position.lerpVectors(from, to, ease(k)));
  }

  /** Arc through space with an engine trail, banking along the curve, then face the front again. */
  private flyTo(v: FleetView, to: THREE.Vector3) {
    v.flying = true;
    const from = v.root.position.clone();
    const mid = from.clone().lerp(to, 0.5);
    mid.y += 30 + from.distanceTo(to) * 0.12;
    const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
    const trailColor = OWNER_COLOR[v.owner];
    let last = 0;
    this.animate(MOVE_MS, (k) => {
      const t = ease(k);
      const p = curve.getPoint(t);
      const ahead = curve.getPoint(Math.min(1, t + 0.02));
      v.root.position.copy(p);
      if (ahead.distanceTo(p) > 0.01) v.ships.rotation.y = Math.atan2(-(ahead.z - p.z), ahead.x - p.x);
      v.ships.rotation.x = Math.sin(Math.PI * k) * 0.25 * (v.owner === PLAYER ? 1 : -1);
      if (k - last > 0.025) {
        last = k;
        this.spark(p, trailColor, 5, 650, 0);
      }
    }, () => {
      v.flying = false;
      v.ships.rotation.x = 0;
      const start = v.ships.rotation.y;
      const end = v.owner === PLAYER ? 0 : Math.PI;
      const delta = Math.atan2(Math.sin(end - start), Math.cos(end - start));
      this.animate(600, (k) => (v.ships.rotation.y = start + delta * ease(k)));
    });
  }

  private removeFleet(id: string, v: FleetView, explode: boolean) {
    this.fleets.delete(id);
    if (explode) {
      this.burst(v.root.position, 0xffb35a, 26, 1.2);
      sfx.boom();
    }
    const s0 = v.root.scale.x;
    this.animate(explode ? 450 : 600, (k) => v.root.scale.setScalar(Math.max(0.01, s0 * (explode ? 1 + k * 0.6 : 1 - k))), () => {
      v.label.element.remove();
      this.world.remove(v.root);
    });
    if (explode) this.animate(450, (k) => v.ships.children.forEach((c) => c.scale.setScalar(Math.max(0.01, 1 - k))));
  }

  private destroyFleet(id: string, v: FleetView) {
    const into = this.fleets.get(this.merging.get(id) ?? '');
    if (into) {
      this.fleets.delete(id);
      const from = v.root.position.clone();
      this.animate(500, (k) => {
        v.root.position.lerpVectors(from, into.root.position, ease(k));
        v.root.scale.setScalar(Math.max(0.01, 1 - k));
      }, () => {
        v.label.element.remove();
        this.world.remove(v.root);
      });
      return;
    }
    this.removeFleet(id, v, true);
  }

  // ---------- turn animation ----------

  private animateTurn(report: TurnReport) {
    const game = store.game;
    setBusy(true);
    this.merging = new Map((report.merged ?? []).map((m) => [m.from, m.into]));
    const moves = report.moves ?? [];
    for (const m of moves) {
      const v = this.fleets.get(m.fleetId);
      if (!v) continue;
      const f = game.fleets.find((x) => x.id === m.fleetId);
      const sys = game.systems.find((s) => s.id === m.to)!;
      this.flyTo(v, f ? this.slotOf(f) : new THREE.Vector3(wx(sys), 8, wz(sys)));
    }
    if (moves.length) sfx.whoosh();
    const sysAt = (id: string) => game.systems.find((s) => s.id === id)!;
    const logs = report.battleLogs ?? [];
    const detailed =
      battleMode() === 'full'
        ? logs.filter((l) => l.sides.some((s) => s.faction === PLAYER)).sort((a, b) => logSize(b) - logSize(a)).slice(0, 2)
        : [];
    const sameAt = (a: BattleLog['at'], b: BattleLog['at']) => (typeof a === 'string' ? a === b : typeof b !== 'string' && a[0] === b[0] && a[1] === b[1]);
    const played = (at: BattleLog['at']) => detailed.some((l) => sameAt(l.at, at));
    const battles: (() => void)[] = [
      ...(report.laneBattles ?? []).filter((l) => !played(l)).map(([a, b]) => () => this.battleFx(new THREE.Vector3((wx(sysAt(a)) + wx(sysAt(b))) / 2, 8, (wz(sysAt(a)) + wz(sysAt(b))) / 2), 30)),
      ...(report.battles ?? []).filter((id) => !played(id)).map((id) => () => this.battleFx(new THREE.Vector3(wx(sysAt(id)), 8, wz(sysAt(id))), this.systems.get(id)!.r + 26)),
    ];
    this.skipAll = false;
    void (async () => {
      await this.wait(moves.length ? MOVE_MS : 0);
      const step = Math.min(BATTLE_MS, BATTLE_SPAN / Math.max(1, battles.length));
      battles.forEach((fx, i) => (this.skipAll ? fx() : setTimeout(fx, i * step)));
      await this.wait(battles.length ? (battles.length - 1) * step + BATTLE_MS * 0.7 : 0);
      if (detailed.length && !this.skipAll) {
        const view = { target: this.controls.target.clone(), dist: this.camera.position.distanceTo(this.controls.target) };
        for (const log of detailed) {
          if (this.skipAll) break;
          await this.playLog(log);
        }
        this.focus = { target: view.target, dist: view.dist };
        this.skipAll = false;
        await this.wait(700); // let the camera settle before handing control back
      }
      for (const id of report.captures ?? []) this.captureFx(id);
      this.skipAll = false;
      setBusy(false);
      afterTurn(report);
    })();
  }

  /** Flies the camera to one battle and replays it round by round. */
  private async playLog(log: BattleLog) {
    const sys = (id: string) => store.game.systems.find((x) => x.id === id)!;
    const at =
      typeof log.at === 'string'
        ? new THREE.Vector3(wx(sys(log.at)), 0, wz(sys(log.at)))
        : new THREE.Vector3((wx(sys(log.at[0])) + wx(sys(log.at[1]))) / 2, 0, (wz(sys(log.at[0])) + wz(sys(log.at[1]))) / 2);
    const title = typeof log.at === 'string' ? `Battle of ${sys(log.at).name}` : `Intercept: ${sys(log.at[0]).name}–${sys(log.at[1]).name}`;
    this.focus = { target: at.clone(), dist: 420 };
    await this.wait(650);
    if (this.skipAll) return;
    this.shake = 5;
    // The fleets fighting here are shown by the playback: hide their map models meanwhile.
    // By distance: fleets destroyed in this battle are already gone from the game state but still drawn.
    const hidden = [...this.fleets.values()].map((v) => v.root).filter((o) => o.visible && Math.hypot(o.position.x - at.x, o.position.z - at.z) < 90);
    hidden.forEach((o) => (o.visible = false));
    this.playback = playBattle3D(this.battleHost(), log, at, title, PLAYER);
    await this.playback.done;
    this.playback = null;
    hidden.forEach((o) => (o.visible = true));
  }

  private battleHost(): Battle3DHost {
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    return {
      layer: this.fx,
      hud: this.container,
      right,
      forward,
      fire: this.fire,
      smoke: this.smoke,
      now: () => this.now,
      animate: (d, step, done) => this.animate(d, step, done),
      explosion: (a, sc) => this.explosion(a, sc),
      light: (a, c, i, ms) => this.light(a, c, i, ms),
      flash: (a, c, sz) => this.flash(a, c, sz),
      shockwave: (a, c, sz) => this.shockwave(a, c, sz),
      glowTex: () => this.glowTex(),
      shake: (n) => (this.shake = Math.max(this.shake, n)),
      orbit: (sp) => (this.orbitSpeed = sp),
      project: (v) => this.project(v),
    };
  }

  private wait(ms: number): Promise<void> {
    if (this.skipAll || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      this.cancelWait = () => {
        clearTimeout(t);
        resolve();
      };
    });
  }

  private battleFx(at: THREE.Vector3, r: number) {
    this.shake = Math.max(this.shake, 6);
    for (let i = 0; i < 16; i++) {
      setTimeout(() => {
        const a = Math.random() * Math.PI * 2;
        const p1 = at.clone().add(new THREE.Vector3(Math.cos(a) * r, Math.random() * 10, Math.sin(a) * r));
        const p2 = at.clone().add(new THREE.Vector3(-Math.cos(a) * r * 0.7, Math.random() * 10, -Math.sin(a) * r * 0.7));
        this.beam(p1, p2, i % 2 ? 0x8fd8ff : 0xff6a4a);
        this.spark(p2, 0xffd27a, 9, 300, 12);
        if (i % 3 === 0) sfx.laser();
      }, i * 50);
    }
    setTimeout(() => {
      sfx.boom();
      this.explosion(at, 1.4);
      this.shockwave(at, 0xffb35a, r * 2.4);
    }, 850);
  }

  private captureFx(id: string) {
    const sys = store.game.systems.find((s) => s.id === id)!;
    const at = new THREE.Vector3(wx(sys), 0, wz(sys));
    const color = OWNER_COLOR[sys.owner];
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(3, 6, 260, 16, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
    );
    beam.position.copy(at).setY(130);
    this.fx.add(beam);
    this.animate(1200, (k) => {
      beam.scale.set(1 + k * 0.5, k < 0.2 ? k * 5 : 1, 1 + k * 0.5);
      (beam.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    }, () => this.dispose(beam));
    this.shockwave(at, color, this.systems.get(id)!.r * 4);
    this.burst(at, color, 36, 1.2);
    const v = this.systems.get(id)!;
    this.animate(700, (k) => v.body.scale.setScalar(1 + 0.3 * (1 - k) * Math.cos(k * 12)));
    captureNews(id);
  }

  // ---------- effects ----------

  private animate(dur: number, step: (k: number) => void, done?: () => void) {
    this.anims.push({ t0: performance.now(), dur, step, done });
  }

  private flash(at: THREE.Vector3, color: number, size: number) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    s.position.copy(at);
    this.fx.add(s);
    this.animate(450, (k) => {
      s.scale.setScalar(size * (0.2 + k));
      s.material.opacity = 1 - k;
    }, () => this.dispose(s));
  }

  private shockwave(at: THREE.Vector3, color: number, size: number) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(at);
    this.fx.add(ring);
    this.animate(700, (k) => {
      ring.scale.setScalar(Math.max(0.01, size * ease(k)));
      (ring.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    }, () => this.dispose(ring));
  }

  private beam(a: THREE.Vector3, b: THREE.Vector3, color: number) {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.fx.add(line);
    this.animate(220, (k) => ((line.material as THREE.LineBasicMaterial).opacity = 1 - k), () => this.dispose(line));
  }

  /** A puff of glowing particles; speed 0 leaves a fading dot (engine trails). */
  /** One glowing particle; speed 0 leaves a fading dot (engine trails). */
  private spark(at: THREE.Vector3, color: number, size: number, ms: number, speed: number) {
    this.fire.emit(at, this.now, { count: 1, speed: [speed * 0.6, speed + 0.001], life: [ms / 1400, ms / 1000], size: [size * 0.8, size], colorA: color, colorB: color, drag: 2 });
  }

  private burst(at: THREE.Vector3, color: number, n: number, scale: number) {
    this.fire.emit(at, this.now, { count: n, speed: [15 * scale, 55 * scale], life: [0.4, 1.1], size: [3 * scale, 7 * scale], colorA: 0xffffff, colorB: color, drag: 2 });
  }

  /** Fireball, embers, sparks, smoke, flying debris and a light flash that lights up the ships nearby. */
  private explosion(at: THREE.Vector3, scale: number) {
    const t = this.now;
    this.fire.emit(at, t, { count: Math.round(34 * scale), speed: [6 * scale, 30 * scale], life: [0.3, 0.7], size: [4 * scale, 8 * scale], colorA: 0xffb040, colorB: 0x8a1a04, grow: 1.5, drag: 3 });
    this.fire.emit(at, t, { count: Math.round(22 * scale), speed: [40 * scale, 100 * scale], life: [0.5, 1.1], size: [1, 2], colorA: 0xffd890, colorB: 0xff5a10, drag: 1.8, gravity: -30 });
    this.smoke.emit(at, t, { count: Math.round(22 * scale), speed: [4 * scale, 18 * scale], life: [1.4, 2.8], size: [7 * scale, 12 * scale], colorA: 0x4a3c30, colorB: 0x0a0808, grow: 3.2, drag: 1.5, gravity: 4 });
    for (let i = 0; i < Math.round(5 * scale); i++) {
      // Tumbling hull fragments that glow hot and cool off.
      const bit = new THREE.Mesh(new THREE.BoxGeometry(1.4 * scale, 0.5 * scale, 2.2 * scale), new THREE.MeshStandardMaterial({ color: 0x5a5048, emissive: 0xff6a20, emissiveIntensity: 2, metalness: 0.6, roughness: 0.5 }));
      bit.position.copy(at);
      const v = new THREE.Vector3().randomDirection().multiplyScalar((30 + Math.random() * 40) * scale);
      const spin = new THREE.Vector3().randomDirection().multiplyScalar(8);
      this.fx.add(bit);
      this.animate(1100 + Math.random() * 500, (k) => {
        bit.position.copy(at).addScaledVector(v, 1 - (1 - k) ** 2);
        bit.rotation.set(spin.x * k, spin.y * k, spin.z * k);
        (bit.material as THREE.MeshStandardMaterial).emissiveIntensity = 2 * (1 - k);
        bit.scale.setScalar(Math.max(0.01, 1 - k * k));
        if (Math.random() < 0.3) this.fire.emit(bit.position, this.now, { count: 1, speed: [0, 2], life: [0.2, 0.4], size: [1.5, 2.5], colorA: 0xffb35a, colorB: 0xff3a10 });
      }, () => this.dispose(bit));
    }
    this.light(at, 0xff8a3a, 500 * scale, 380);
    this.flash(at, 0xff9a4a, 24 * scale);
    this.shockwave(at, 0xff8a3a, 28 * scale);
  }

  /** A brief point light from the pool. */
  private light(at: THREE.Vector3, color: number, intensity: number, ms: number) {
    const l = this.lights.reduce((a, b) => (b.intensity < a.intensity ? b : a));
    l.position.copy(at);
    l.color.set(color);
    this.animate(ms, (k) => (l.intensity = intensity * (1 - k) ** 2));
  }

  /** Screen position inside the map container. */
  private project(v: THREE.Vector3) {
    const p = v.clone().project(this.camera);
    const { w, h } = this.size();
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
  }

  private dispose(o: THREE.Object3D) {
    o.removeFromParent();
    o.traverse((c) => {
      if (c instanceof THREE.Mesh || c instanceof THREE.Line || c instanceof THREE.Sprite) {
        if (!(c instanceof THREE.Sprite)) c.geometry?.dispose(); // all sprites share one geometry
        (c.material as THREE.Material).dispose();
      }
    });
  }

  private disposeChildren(g: THREE.Group) {
    for (const c of [...g.children]) this.dispose(c);
  }

  // ---------- input ----------

  private input() {
    const el = this.renderer.domElement;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // Capture phase on the container runs before OrbitControls: grabbing your own fleet starts an order drag, not a pan.
    this.container.addEventListener(
      'pointerdown',
      (e) => {
        if (e.target !== el || e.button !== 0 || busy) return;
        const hit = this.pick(e);
        const f = hit?.kind === 'fleet' ? store.game.fleets.find((x) => x.id === hit.id && x.owner === PLAYER) : undefined;
        if (!f) return;
        this.drag = { fleetId: f.id, x: e.clientX, y: e.clientY, active: false, snap: null };
        this.controls.enabled = false;
        el.setPointerCapture(e.pointerId);
      },
      true,
    );
    el.addEventListener('pointerdown', (e) => {
      if (busy) return this.skipBattles(); // a click during the turn animation skips the battles
      this.down = { x: e.clientX, y: e.clientY, button: e.button };
      this.focus = null;
    });
    el.addEventListener('pointerup', (e) => {
      const drag = this.drag;
      if (drag) {
        this.drag = null;
        this.controls.enabled = true;
        this.clearTether();
        if (drag.active) {
          this.down = null;
          hideTip();
          this.preview = null;
          if (drag.snap) this.sendFleet(drag.fleetId, drag.snap);
          return;
        }
      }
      const d = this.down;
      this.down = null;
      if (!d || busy || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return; // a drag pans or rotates
      const hit = this.pick(e);
      if (d.button === 2) return this.rightClick(hit);
      if (d.button === 0) this.leftClick(hit);
    });
    el.addEventListener('pointermove', (e) => {
      if (this.drag) return this.dragOrder(e);
      if (this.down) return hideTip();
      const hit = this.pick(e);
      this.hovered = hit;
      const { game, selectedFleet } = store;
      const fleet = game.fleets.find((f) => f.id === selectedFleet && f.owner === PLAYER);
      if (hit?.kind === 'system') {
        this.preview = fleet && fleet.systemId !== hit.id ? findPath(game, fleet.systemId, hit.id) : null;
        if (!fleet && hit.id === store.selectedSystem) hideTip();
        else showTip(systemTip(hit.id, this.preview), e.clientX, e.clientY);
      } else {
        this.preview = null;
        const f = hit && game.fleets.find((x) => x.id === hit.id);
        if (f) showTip(fleetTip(f), e.clientX, e.clientY);
        else hideTip();
      }
      el.style.cursor = hit ? 'pointer' : store.selectedFleet ? 'crosshair' : '';
    });
    el.addEventListener('pointerleave', () => {
      this.hovered = null;
      this.preview = null;
      hideTip();
    });
  }

  /** While dragging a fleet: tether to the cursor, snap to the nearest known world, show route and odds. */
  private dragOrder(e: PointerEvent) {
    const drag = this.drag!;
    if (!drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    if (!drag.active) {
      drag.active = true;
      const f = store.game.fleets.find((x) => x.id === drag.fleetId)!;
      if (store.selectedFleet !== f.id) select(f.systemId, f.id);
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    const ground = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ground)) return;
    const { game } = store;
    const f = game.fleets.find((x) => x.id === drag.fleetId);
    const v = this.fleets.get(drag.fleetId);
    if (!f || !v) return;
    let best: StarSystem | null = null;
    let bestD = Infinity;
    for (const s of game.systems) {
      if (!game.intel[s.id]) continue;
      const d = Math.hypot(ground.x - wx(s), ground.z - wz(s));
      if (d < Math.max(45, this.systems.get(s.id)!.r + 28) && d < bestD) [best, bestD] = [s, d];
    }
    drag.snap = best && best.id !== f.systemId ? best.id : null;
    this.preview = drag.snap ? findPath(game, f.systemId, drag.snap) : null;
    const end = drag.snap ? new THREE.Vector3(wx(best!), 6, wz(best!)) : ground.setY(6);
    let color = 0xbfd9ff;
    if (drag.snap && this.preview) {
      const visible = sight().has(drag.snap);
      const odds = visible ? cachedOdds(game, f, drag.snap) : null;
      color = !visible || odds === null ? 0x9fd1ff : odds >= 0.7 ? 0x8fe39a : odds >= 0.4 ? 0xffd27a : 0xff8a80;
      const turns = Math.ceil(this.preview.length / fleetSpeed(game, f));
      const oddsText = !visible ? 'odds unknown (fog)' : odds === null ? 'no enemies' : `<b>${Math.round(odds * 100)}% win chance</b>`;
      showTip(`<b>${best!.name}</b><br>${turns} turn${turns > 1 ? 's' : ''} · ${oddsText}<br><i>Release to send</i>`, e.clientX, e.clientY);
    } else hideTip();
    this.clearTether();
    this.tether = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([v.root.position.clone(), end]),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95, toneMapped: false }),
    );
    this.fx.add(this.tether);
  }

  private clearTether() {
    if (this.tether) this.dispose(this.tether);
    this.tether = null;
  }

  /** What is under the cursor. A click on a planet's disc means the planet, even with a fleet in front of it. */
  private pick(e: PointerEvent): { kind: 'system' | 'fleet'; id: string } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const targets: THREE.Object3D[] = [];
    for (const [id, v] of this.systems) if (store.game.intel[id]) targets.push(v.hit);
    for (const v of this.fleets.values()) targets.push(v.hit);
    const hits = this.ray.intersectObjects(targets, false);
    if (!hits.length) return null;
    const planet = hits.find((h) => {
      if (h.object.userData.kind !== 'system') return false;
      const c = new THREE.Vector3();
      h.object.getWorldPosition(c);
      return this.ray.ray.distanceToPoint(c) <= h.object.userData.core;
    });
    const best = planet ?? hits[0];
    return { kind: best.object.userData.kind, id: best.object.userData.id };
  }

  private leftClick(hit: { kind: 'system' | 'fleet'; id: string } | null) {
    const { game } = store;
    if (!hit) return select(null);
    const now = performance.now();
    const double = hit.id === this.lastClick.id && now - this.lastClick.at < 350;
    this.lastClick = { id: hit.id, at: now };
    if (hit.kind === 'fleet') {
      const f = game.fleets.find((x) => x.id === hit.id);
      if (!f) return;
      if (f.owner !== PLAYER) return this.systemClick(f.systemId);
      sfx.click();
      return select(f.systemId, store.selectedFleet === f.id ? null : f.id);
    }
    if (double && !store.selectedFleet) {
      const s = game.systems.find((x) => x.id === hit.id)!;
      this.focus = { target: new THREE.Vector3(wx(s), 0, wz(s)), dist: 360 };
      return select(hit.id);
    }
    this.systemClick(hit.id);
  }

  /** Orders mode (own fleet selected): a world click sends the fleet. Otherwise it opens the world's card. */
  private systemClick(id: string) {
    const fleet = store.game.fleets.find((f) => f.id === store.selectedFleet && f.owner === PLAYER);
    if (fleet && id !== fleet.systemId) return this.sendFleet(fleet.id, id);
    sfx.click();
    select(id);
  }

  private rightClick(hit: { kind: 'system' | 'fleet'; id: string } | null) {
    const f = store.game.fleets.find((x) => x.id === store.selectedFleet && x.owner === PLAYER);
    const target = hit?.kind === 'system' ? hit.id : hit?.kind === 'fleet' ? store.game.fleets.find((x) => x.id === hit.id)?.systemId : undefined;
    if (f && target && target !== f.systemId) this.sendFleet(f.id, target);
    else if (hit?.kind === 'system') select(hit.id);
  }

  private sendFleet(fleetId: string, to: string) {
    this.lastClick.id = '';
    command({ type: 'move', fleetId, to });
    if (store.message) return; // illegal order: stay in orders mode, the panel says why
    const f = store.game.fleets.find((x) => x.id === fleetId);
    if (f?.path.length) {
      const pts = [f.systemId, ...f.path].map((id) => store.game.systems.find((s) => s.id === id)!).map((s) => new THREE.Vector3(wx(s), 4, wz(s)));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0);
      const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex(), color: 0xbfe6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      dot.scale.setScalar(16);
      this.fx.add(dot);
      this.animate(260 * f.path.length, (k) => dot.position.copy(curve.getPoint(ease(k))), () => {
        this.shockwave(dot.position, 0x9fd1ff, 18);
        this.dispose(dot);
      });
    }
    select(null);
  }

  private setDistance(d: number) {
    this.focus = { target: this.controls.target.clone(), dist: THREE.MathUtils.clamp(d, this.controls.minDistance, this.controls.maxDistance) };
  }

  // ---------- per frame ----------

  private frame() {
    this.timer.update();
    const dt = Math.min(0.05, this.timer.getDelta());
    const time = this.timer.getElapsed();
    const now = performance.now();

    // Tweens.
    this.anims = this.anims.filter((a) => {
      const k = Math.min(1, (now - a.t0) / a.dur);
      a.step(k);
      if (k >= 1) a.done?.();
      return k < 1;
    });

    // Camera: smooth focus moves, bounds, shake.
    if (this.focus) {
      const t = this.controls.target;
      const move = this.focus.target.clone().sub(t).multiplyScalar(Math.min(1, dt * 5));
      t.add(move);
      this.camera.position.add(move);
      if (this.focus.dist !== null) {
        const off = this.camera.position.clone().sub(t);
        const len = off.length();
        off.setLength(len + (this.focus.dist - len) * Math.min(1, dt * 5));
        this.camera.position.copy(t).add(off);
      }
      if (move.length() < 0.05 && (this.focus.dist === null || Math.abs(this.camera.position.distanceTo(t) - this.focus.dist) < 1)) this.focus = null;
    }
    const t = this.controls.target;
    const clamped = new THREE.Vector3(THREE.MathUtils.clamp(t.x, -BOUNDS.x, BOUNDS.x), 0, THREE.MathUtils.clamp(t.z, -BOUNDS.z, BOUNDS.z));
    if (!clamped.equals(t)) {
      this.camera.position.add(clamped.clone().sub(t));
      t.copy(clamped);
    }
    this.controls.update();

    // Living map: planets turn, stations orbit, fleets bob, markers pulse.
    for (const [id, v] of this.systems) {
      v.planet.rotation.y += v.spin * dt;
      const want = this.hovered?.kind === 'system' && this.hovered.id === id ? 1.12 : 1;
      v.hover += (want - v.hover) * Math.min(1, dt * 10);
      v.body.scale.setScalar(v.hover);
      if (v.station) {
        const a = time * 0.7 + hashOf(id);
        v.station.position.set(Math.cos(a) * (v.r + 8), 2, Math.sin(a) * (v.r + 8));
        v.station.rotation.y = -a;
      }
    }
    for (const v of this.fleets.values()) {
      if (!v.flying) v.ships.position.y = Math.sin(time * 1.6 + v.bob) * 1.2;
      v.base.material.opacity = 0.28 + 0.1 * Math.sin(time * 3 + v.bob);
      v.ring.rotation.z = time * 0.8;
      for (const c of v.ships.children) if (c.userData.pulse) (c as THREE.Sprite).material.opacity = 0.45 + 0.25 * Math.sin(time * 4);
    }
    this.selRing.rotation.z = time * 0.6;
    for (const m of this.markers.children) if (m.userData.pulse) ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * Math.sin(time * 5);
    if (this.fog) this.fog.material.uniforms.time.value = time;
    this.drawRoutes(time);
    this.now = time;
    const { h } = this.size();
    this.fire.update(time, h, this.camera.fov);
    this.smoke.update(time, h, this.camera.fov);
    if (this.orbitSpeed) {
      const off = this.camera.position.clone().sub(this.controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.orbitSpeed * dt);
      this.camera.position.copy(this.controls.target).add(off);
    }

    // Battle shake: a quick jitter on top of the controlled camera.
    const shake = this.shake > 0.1 ? new THREE.Vector3((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake, 0) : null;
    this.shake *= Math.pow(0.002, dt);
    if (shake) this.camera.position.add(shake);
    this.composer.render();
    this.css.render(this.scene, this.camera);
    if (shake) this.camera.position.sub(shake);
    this.placeCard();
  }

  /** Keeps the floating action card next to the selected world. */
  private placeCard() {
    const sys = store.game.systems.find((s) => s.id === store.selectedSystem);
    if (!sys) return placeAction(null);
    const { w, h } = this.size();
    const toScreen = (p: THREE.Vector3) => {
      const v = p.clone().project(this.camera);
      return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, behind: v.z > 1 };
    };
    const at = toScreen(new THREE.Vector3(wx(sys), 0, wz(sys)));
    const dist = this.camera.position.distanceTo(new THREE.Vector3(wx(sys), 0, wz(sys)));
    const r = ((this.systems.get(sys.id)!.r + 10) * h) / (2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    placeAction({
      x: at.x,
      y: at.y,
      r,
      mapW: w,
      mapH: h,
      hidden: busy || at.behind,
      avoid: [
        ...store.game.systems.filter((s) => s.id !== sys.id && store.game.intel[s.id]).map((s) => toScreen(new THREE.Vector3(wx(s), 0, wz(s)))),
        ...[...this.fleets.values()].map((v) => toScreen(v.root.position)),
      ],
    });
  }
}
