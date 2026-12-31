// Procedural art: every texture is drawn on a canvas, so the game ships with no image files.
// The same canvases feed Phaser (map) and <img> tags (panel).
import type { UnitId } from '@jihad/content';

type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

const cache = new Map<string, HTMLCanvasElement>();

function make(key: string, w: number, h: number, draw: (c: Ctx) => void): HTMLCanvasElement {
  let cv = cache.get(key);
  if (!cv) {
    cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    draw(cv.getContext('2d')!);
    cache.set(key, cv);
  }
  return cv;
}

/** Upper outline from nose to tail, mirrored around cy into a closed hull. */
function hull(c: Ctx, upper: Pt[], cy: number) {
  const pts = [...upper, ...upper.slice().reverse().map(([x, y]): Pt => [x, 2 * cy - y])];
  c.beginPath();
  c.moveTo(...pts[0]);
  for (const p of pts.slice(1)) c.lineTo(...p);
  c.closePath();
}

const both = (c: Ctx, cy: number, fn: (flip: (y: number) => number) => void) => {
  fn((y) => y);
  fn((y) => 2 * cy - y);
};

function metal(c: Ctx, y0: number, y1: number, stops: string[]) {
  const g = c.createLinearGradient(0, y0, 0, y1);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  return g;
}

function glowDot(c: Ctx, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

function line(c: Ctx, pts: Pt[], color: string, width: number, glow = 0) {
  c.save();
  c.strokeStyle = color;
  c.lineWidth = width;
  c.shadowColor = color;
  c.shadowBlur = glow;
  c.beginPath();
  c.moveTo(...pts[0]);
  for (const p of pts.slice(1)) c.lineTo(...p);
  c.stroke();
  c.restore();
}

/**
 * Titan warframe: a cymek's armored body, a glowing preservation canister where the human brain rides,
 * and clawed limbs. Palette per Titan.
 */
function titanFrame(c: Ctx, metalStops: string[], trim: string, eye: string, spikes: number) {
  const cy = 40;
  for (const y of [28, 40, 52]) glowDot(c, 10, y, 12, eye);
  hull(c, [[158, 40], [146, 34], [132, 30], [124, 16], [104, 10], [96, 2], [84, 10], [60, 12], [48, 4], [40, 14], [22, 18], [12, 28], [12, 40]], cy);
  c.fillStyle = metal(c, 2, 78, metalStops);
  c.fill();
  c.strokeStyle = '#120808';
  c.lineWidth = 1.6;
  c.stroke();
  // Claws reaching forward.
  both(c, cy, (f) => line(c, [[118, f(24)], [140, f(14)], [156, f(20)]], trim, 3));
  // Spines along the back.
  for (let i = 0; i < spikes; i++) {
    const x = 34 + i * 16;
    both(c, cy, (f) => line(c, [[x, f(16)], [x - 6, f(4)]], trim, 2));
  }
  line(c, [[22, 40], [130, 40]], trim, 2);
  // The brain canister: the human mind inside the machine.
  const g = c.createRadialGradient(96, 40, 1, 96, 40, 13);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, eye);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.beginPath();
  c.arc(96, 40, 13, 0, Math.PI * 2);
  c.fill();
}

// ---- Ships (drawn facing right) ----

const SHIPS: Record<Exclude<UnitId, 'garrison'>, { w: number; h: number; draw: (c: Ctx) => void }> = {
  barbarossa: { w: 160, h: 80, draw: (c) => titanFrame(c, ['#7a6a5a', '#4a3a2e', '#2a1e16', '#120c08'], '#d0782a', '#ff8a2a', 6) },
  juno: { w: 160, h: 80, draw: (c) => titanFrame(c, ['#d8d4e8', '#8a84a8', '#4a4466', '#1e1a30'], '#b48aff', '#c89aff', 4) },
  agamemnon: { w: 160, h: 80, draw: (c) => titanFrame(c, ['#4a4440', '#24201e', '#120e0c', '#050404'], '#e0bb5c', '#ff3a2a', 7) },
  // League Pathfinder: tiny dart with swept sensor vanes and one bright drive.
  scout: {
    w: 72,
    h: 36,
    draw(c) {
      const cy = 18;
      glowDot(c, 9, 18, 9, '#9fe6ff');
      hull(c, [[70, 18], [52, 15], [34, 14], [22, 4], [16, 4], [20, 14], [10, 15], [9, 18]], cy);
      c.fillStyle = metal(c, 4, 32, ['#f6f9ff', '#c2d2e8', '#6a86ab', '#33486a']);
      c.fill();
      c.strokeStyle = '#1b2840';
      c.lineWidth = 1;
      c.stroke();
      line(c, [[20, 18], [64, 18]], '#e0bb5c', 1.4);
      both(c, cy, (f) => line(c, [[48, f(15)], [58, f(8)]], '#9fe6ff', 1, 4)); // sensor vanes
      c.fillStyle = metal(c, 15, 21, ['#d9fbff', '#3a9be0']);
      c.beginPath();
      c.ellipse(52, 18, 5, 2, 0, 0, Math.PI * 2);
      c.fill();
    },
  },
  // League Javelin: slender spear with gold spine and twin blue drives.
  frigate: {
    w: 96,
    h: 48,
    draw(c) {
      const cy = 24;
      glowDot(c, 10, 19, 9, '#5fc8ff');
      glowDot(c, 10, 29, 9, '#5fc8ff');
      hull(c, [[94, 24], [72, 20], [46, 18], [32, 8], [22, 5], [26, 17], [13, 18], [11, 24]], cy);
      c.fillStyle = metal(c, 5, 43, ['#f6f9ff', '#b3c8e4', '#56739b', '#2c3f5e']);
      c.fill();
      c.strokeStyle = '#1b2840';
      c.lineWidth = 1.2;
      c.stroke();
      line(c, [[22, 24], [86, 24]], '#e0bb5c', 2);
      both(c, cy, (f) => line(c, [[30, f(12)], [40, f(19)]], '#e0bb5c', 1.2));
      for (const x of [40, 54]) line(c, [[x, 19], [x, 29]], 'rgba(30,45,70,0.6)', 1);
      c.fillStyle = metal(c, 21, 27, ['#d9fbff', '#3a9be0']);
      c.beginPath();
      c.ellipse(70, 24, 7, 2.6, 0, 0, Math.PI * 2);
      c.fill();
    },
  },
  // League Ballista: armored hammerhead with turrets and triple drives.
  ballista: {
    w: 128,
    h: 64,
    draw(c) {
      const cy = 32;
      for (const y of [21, 32, 43]) glowDot(c, 9, y, 11, '#5fc8ff');
      hull(c, [[126, 32], [114, 25], [98, 22], [92, 12], [62, 10], [52, 3], [30, 3], [24, 14], [13, 16], [9, 24], [9, 32]], cy);
      c.fillStyle = metal(c, 3, 61, ['#f2f6fc', '#a8bcd8', '#4a6488', '#24344e']);
      c.fill();
      c.strokeStyle = '#18243a';
      c.lineWidth = 1.4;
      c.stroke();
      c.fillStyle = 'rgba(24,36,58,0.35)';
      c.fillRect(38, 22, 54, 20);
      both(c, cy, (f) => line(c, [[30, f(5)], [52, f(5)], [62, f(12)], [92, f(14)]], '#e0bb5c', 1.4));
      line(c, [[24, 32], [110, 32]], '#e0bb5c', 1.6);
      for (const [x, y] of [[72, 17], [72, 47], [54, 32], [96, 32]] as Pt[]) {
        line(c, [[x, y], [x + 10, y]], '#2a3a55', 2.4);
        c.fillStyle = '#d6dfec';
        c.beginPath();
        c.arc(x, y, 4, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#2a3a55';
        c.lineWidth = 1;
        c.stroke();
      }
      c.fillStyle = metal(c, 29, 35, ['#d9fbff', '#3a9be0']);
      c.beginPath();
      c.ellipse(108, 32, 7, 2.8, 0, 0, Math.PI * 2);
      c.fill();
    },
  },
  // League Siege Monitor: squat gun barge with one long spinal cannon.
  monitor: {
    w: 112,
    h: 56,
    draw(c) {
      const cy = 28;
      for (const y of [20, 36]) glowDot(c, 9, y, 10, '#5fc8ff');
      hull(c, [[78, 28], [74, 14], [56, 8], [22, 8], [12, 16], [10, 28]], cy);
      c.fillStyle = metal(c, 8, 48, ['#e8eef8', '#9fb2ce', '#465f82', '#22324a']);
      c.fill();
      c.strokeStyle = '#18243a';
      c.lineWidth = 1.3;
      c.stroke();
      line(c, [[40, 28], [110, 28]], '#2a3a55', 5);
      line(c, [[40, 28], [108, 28]], '#e0bb5c', 1.6);
      glowDot(c, 108, 28, 6, '#ffd27a');
      both(c, cy, (f) => line(c, [[24, f(12)], [64, f(12)]], '#e0bb5c', 1.2));
    },
  },
  // League Zealot Ram: unshielded wedge with a gilded prow and a fiery drive.
  ram: {
    w: 88,
    h: 44,
    draw(c) {
      const cy = 22;
      glowDot(c, 10, 22, 11, '#ff9a5c');
      hull(c, [[86, 22], [56, 12], [30, 6], [14, 12], [12, 22]], cy);
      c.fillStyle = metal(c, 6, 38, ['#fbe9c8', '#c99a52', '#7a5424', '#3e2a12']);
      c.fill();
      c.strokeStyle = '#2a1a08';
      c.lineWidth = 1.2;
      c.stroke();
      hull(c, [[86, 22], [70, 17], [62, 22]], cy);
      c.fillStyle = '#ffe9a8';
      c.fill();
      line(c, [[20, 22], [60, 22]], '#ff6a3a', 1.6, 6);
    },
  },
  // Machine interceptor: insectoid drone with claws and a red eye.
  robotShip: {
    w: 96,
    h: 48,
    draw(c) {
      const cy = 24;
      glowDot(c, 26, 24, 11, '#ff5a3a');
      both(c, cy, (f) => {
        c.beginPath();
        c.moveTo(36, f(20));
        c.lineTo(14, f(6));
        c.lineTo(22, f(20));
        c.closePath();
        c.fillStyle = '#1c1d23';
        c.fill();
        line(c, [[36, f(20)], [14, f(6)]], 'rgba(255,74,58,0.7)', 1);
        c.beginPath();
        c.moveTo(52, f(15));
        c.lineTo(84, f(5));
        c.lineTo(92, f(8));
        c.lineTo(62, f(19));
        c.closePath();
        c.fillStyle = metal(c, f(5), f(19), ['#6a707e', '#24262e']);
        c.fill();
        line(c, [[60, f(16)], [88, f(7)]], '#ff4a3a', 1, 6);
      });
      hull(c, [[72, 24], [50, 11], [30, 24]], cy);
      c.fillStyle = metal(c, 11, 37, ['#6b7080', '#2c2f38', '#0f1014']);
      c.fill();
      c.strokeStyle = '#ff4a3a';
      c.lineWidth = 0.8;
      c.stroke();
      line(c, [[34, 24], [50, 24]], '#ff4a3a', 1, 6);
      glowDot(c, 58, 24, 8, '#ff2a1a');
    },
  },
  // Machine warship: layered angular wedge with sensor strip and vents.
  warship: {
    w: 128,
    h: 64,
    draw(c) {
      const cy = 32;
      for (const y of [23, 32, 41]) glowDot(c, 7, y, 11, '#ff6a3a');
      hull(c, [[126, 32], [106, 20], [82, 14], [72, 3], [40, 3], [34, 12], [15, 12], [7, 22], [7, 32]], cy);
      c.fillStyle = metal(c, 3, 61, ['#757b89', '#363944', '#15161b', '#0a0a0d']);
      c.fill();
      c.strokeStyle = '#000';
      c.lineWidth = 1.2;
      c.stroke();
      hull(c, [[112, 32], [96, 24], [62, 22], [44, 26], [44, 32]], cy);
      c.fillStyle = '#22242c';
      c.fill();
      c.strokeStyle = 'rgba(255,74,58,0.6)';
      c.lineWidth = 1;
      c.stroke();
      both(c, cy, (f) => {
        for (const x of [20, 28, 36]) {
          c.save();
          c.fillStyle = '#ff4a3a';
          c.shadowColor = '#ff4a3a';
          c.shadowBlur = 6;
          c.fillRect(x, f(18) - 1.5, 5, 3);
          c.restore();
        }
        line(c, [[40, f(5)], [72, f(5)], [82, f(15)]], 'rgba(255,90,70,0.5)', 1);
      });
      line(c, [[58, 32], [114, 32]], '#ff3a2a', 2, 8);
      glowDot(c, 118, 32, 7, '#ff2a1a');
    },
  },
};

export type ShipId = keyof typeof SHIPS;
export const shipCanvas = (id: ShipId) => make(`ship-${id}`, SHIPS[id].w, SHIPS[id].h, SHIPS[id].draw);

const urls = new Map<string, string>();
export function shipUrl(id: ShipId): string {
  if (!urls.has(id)) urls.set(id, shipCanvas(id).toDataURL());
  return urls.get(id)!;
}

// ---- Planets ----

export const PLANET_LOOKS = {
  ocean: ['#123a6e', '#2a78bf', '#a8dcff'],
  desert: ['#9c6630', '#d6a15a', '#f3d9a4'],
  gas: ['#5e3a7a', '#b884cc', '#f2cfe9'],
  ice: ['#6f97ae', '#cbe5f2', '#ffffff'],
  lava: ['#2a0808', '#9e2216', '#ff8a3d'],
  rock: ['#3e3e46', '#73737d', '#aaaab3'],
  jungle: ['#173d22', '#3f8a4a', '#b0dc80'],
} as const;
export type Look = keyof typeof PLANET_LOOKS;

function seeded(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function planetCanvas(look: Look): HTMLCanvasElement {
  return make(`planet-${look}`, 128, 128, (c) => {
    const [base, band, light] = PLANET_LOOKS[look];
    const rand = seeded([...look].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
    c.beginPath();
    c.arc(64, 64, 62, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = base;
    c.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 10; i++) {
      const y = rand() * 128;
      const h = 4 + rand() * 16;
      const phase = rand() * 6;
      c.globalAlpha = 0.25 + rand() * 0.45;
      c.fillStyle = rand() < 0.5 ? band : light;
      c.beginPath();
      c.moveTo(0, y);
      for (let x = 0; x <= 128; x += 8) c.lineTo(x, y + Math.sin(x / 18 + phase) * 4);
      for (let x = 128; x >= 0; x -= 8) c.lineTo(x, y + h + Math.sin(x / 14 + phase) * 4);
      c.fill();
    }
    const spots = look === 'gas' || look === 'ocean' ? 3 : 14;
    for (let i = 0; i < spots; i++) {
      c.globalAlpha = look === 'lava' ? 0.9 : 0.3;
      c.fillStyle = look === 'lava' ? light : rand() < 0.5 ? base : band;
      c.beginPath();
      c.arc(rand() * 128, rand() * 128, 2 + rand() * (look === 'gas' ? 12 : 7), 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  });
}

/**
 * Flat, horizontally seamless surface map (longitude x latitude) for the sphere shader:
 * the shader wraps it around a lit globe and scrolls it, so the planet really turns.
 */
export function planetMap(look: Look): HTMLCanvasElement {
  return make(`map-${look}`, 256, 128, (c) => {
    const [base, band, light] = PLANET_LOOKS[look];
    const rand = seeded([...look].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 11));
    const TAU = Math.PI * 2;
    c.fillStyle = base;
    c.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 12; i++) {
      const y = rand() * 128;
      const h = 3 + rand() * 14;
      const phase = rand() * TAU;
      const k = 1 + Math.floor(rand() * 3); // whole waves per lap keep the seam invisible
      c.globalAlpha = 0.25 + rand() * 0.45;
      c.fillStyle = rand() < 0.5 ? band : light;
      c.beginPath();
      c.moveTo(0, y + Math.sin(phase) * 4);
      for (let x = 0; x <= 256; x += 8) c.lineTo(x, y + Math.sin((x / 256) * TAU * k + phase) * 4);
      for (let x = 256; x >= 0; x -= 8) c.lineTo(x, y + h + Math.sin((x / 256) * TAU * (k + 1) + phase) * 3);
      c.fill();
    }
    const spots = look === 'gas' || look === 'ocean' ? 5 : 26;
    for (let i = 0; i < spots; i++) {
      c.globalAlpha = look === 'lava' ? 0.9 : 0.35;
      c.fillStyle = look === 'lava' ? light : rand() < 0.5 ? base : band;
      const x = rand() * 256;
      const y = 12 + rand() * 104;
      const r = 2 + rand() * (look === 'gas' ? 14 : 9);
      for (const dx of [-256, 0, 256]) {
        c.beginPath();
        c.ellipse(x + dx, y, r * 1.4, r, 0, 0, TAU); // stretched: the shader squeezes longitude near the rim
        c.fill();
      }
    }
    if (look === 'ocean' || look === 'jungle') {
      // Cloud wisps.
      c.fillStyle = '#ffffff';
      for (let i = 0; i < 18; i++) {
        c.globalAlpha = 0.12 + rand() * 0.18;
        const x = rand() * 256;
        const y = 10 + rand() * 108;
        for (const dx of [-256, 0, 256]) {
          c.beginPath();
          c.ellipse(x + dx, y, 10 + rand() * 18, 2 + rand() * 3, 0, 0, TAU);
          c.fill();
        }
      }
    }
    c.globalAlpha = 1;
  });
}

// ---- Effects ----

function radial(key: string, size: number, stops: [number, string][]) {
  return make(key, size, size, (c) => {
    const r = size / 2;
    const g = c.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, color] of stops) g.addColorStop(at, color);
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
  });
}

export function effectCanvases(): Record<string, HTMLCanvasElement> {
  return {
    glow: radial('glow', 128, [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]),
    spark: radial('spark', 16, [[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]),
    shield: radial('shield', 128, [
      [0, 'rgba(255,255,255,0)'],
      [0.72, 'rgba(255,255,255,0.04)'],
      [0.92, 'rgba(255,255,255,0.55)'],
      [1, 'rgba(255,255,255,0)'],
    ]),
    shade: make('shade', 128, 128, (c) => {
      c.beginPath();
      c.arc(64, 64, 62, 0, Math.PI * 2);
      c.clip();
      const g = c.createRadialGradient(42, 40, 6, 64, 64, 74);
      g.addColorStop(0, 'rgba(255,255,255,0.35)');
      g.addColorStop(0.45, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.88)');
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    }),
    nebula: make('nebula', 256, 256, (c) => {
      const rand = seeded(42);
      for (let i = 0; i < 9; i++) {
        const x = 60 + rand() * 136;
        const y = 60 + rand() * 136;
        const r = 30 + rand() * 70;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.35)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, 256, 256);
      }
    }),
    // Tileable smoky haze for the fog of war.
    fognoise: make('fognoise', 256, 256, (c) => {
      const rand = seeded(7);
      for (let i = 0; i < 26; i++) {
        const x = rand() * 256;
        const y = rand() * 256;
        const r = 20 + rand() * 60;
        const tint = rand() < 0.5 ? '70,48,32' : '42,34,58';
        for (const dx of [-256, 0, 256])
          for (const dy of [-256, 0, 256]) {
            const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
            g.addColorStop(0, `rgba(${tint},0.22)`);
            g.addColorStop(1, `rgba(${tint},0)`);
            c.fillStyle = g;
            c.fillRect(0, 0, 256, 256);
          }
      }
    }),
    ring: make('ring', 128, 128, (c) => {
      c.strokeStyle = '#fff';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(64, 64, 60, 0, Math.PI * 2);
      c.stroke();
    }),
    selring: make('selring', 128, 128, (c) => {
      c.strokeStyle = '#fff';
      c.lineWidth = 4;
      c.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        c.beginPath();
        c.arc(64, 64, 58, (i / 8) * Math.PI * 2, (i / 8 + 0.07) * Math.PI * 2);
        c.stroke();
      }
    }),
    station: make('station', 24, 24, (c) => {
      c.fillStyle = '#dfe6f2';
      c.fillRect(10, 2, 4, 20);
      c.fillRect(2, 10, 20, 4);
      c.fillStyle = '#7fc8ff';
      c.fillRect(9, 9, 6, 6);
    }),
  };
}
