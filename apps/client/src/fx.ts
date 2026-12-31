// WebGL-only visuals: a lit, turning sphere shader for planets. The map falls back to flat sprites on Canvas.
import Phaser from 'phaser';

/** Quad size relative to the planet radius: the extra room holds the atmosphere halo. */
export const PLANET_QUAD = 2.6;

const PLANET_FRAG = `
precision mediump float;
uniform float time;
uniform vec2 resolution;
uniform sampler2D iChannel0;
uniform vec3 rim;    // atmosphere colour: the owner's colour
uniform float spin;  // laps per second
uniform float seed;  // start longitude, so worlds don't turn in lockstep
uniform float tilt;
varying vec2 fragCoord;

void main() {
  vec2 p = (fragCoord / resolution) * 2.0 - 1.0;
  p *= ${PLANET_QUAD / 2}; // planet disc has radius 1, the halo fills the rest
  float d = length(p);
  vec3 L = normalize(vec3(-0.6, 0.5, 0.65)); // sun from the upper left, like the old sprites
  vec3 atmo = vec3(0.0);
  float atmoA = 0.0;
  if (d > 0.97) {
    // Soft halo outside the disc, brighter on the lit side.
    float h = smoothstep(${PLANET_QUAD / 2}, 1.0, d);
    float lit = clamp(dot(normalize(vec3(p, 0.25)), L) * 0.6 + 0.45, 0.0, 1.0);
    atmoA = h * h * h * lit * 0.85;
    atmo = rim * atmoA;
  }
  vec4 body = vec4(0.0);
  if (d < 1.0) {
    vec3 n = vec3(p, sqrt(1.0 - d * d));
    // Axial tilt: rotate the normal around z before reading the map.
    float c = cos(tilt), s = sin(tilt);
    vec3 t = vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z);
    float lon = atan(t.x, t.z);
    float lat = asin(clamp(t.y, -1.0, 1.0));
    vec2 uv = vec2(fract(lon / 6.2831853 + time * spin + seed), 0.5 - lat / 3.1415927);
    vec3 col = texture2D(iChannel0, uv).rgb;
    float diff = clamp(dot(n, L), 0.0, 1.0);
    col *= 0.07 + 1.05 * diff;
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    col += vec3(1.0, 0.95, 0.85) * pow(clamp(dot(n, H), 0.0, 1.0), 40.0) * 0.25; // sun glint
    float fres = pow(1.0 - n.z, 3.0);
    col = mix(col, rim, fres * (0.35 + 0.65 * diff) * 0.8);
    float a = smoothstep(1.0, 0.97, d); // antialiased edge
    body = vec4(col * a, a);
  }
  // Premultiplied alpha: body over halo.
  gl_FragColor = body + vec4(atmo, atmoA) * (1.0 - body.a);
}
`;

export const webgl = (scene: Phaser.Scene) => scene.game.renderer.type === Phaser.WEBGL;

export function registerPlanetShader(scene: Phaser.Scene) {
  if (scene.cache.shader.exists('planet')) return;
  scene.cache.shader.add(
    'planet',
    new Phaser.Display.BaseShader('planet', PLANET_FRAG, undefined, {
      rim: { type: '3f', value: { x: 1, y: 1, z: 1 } },
      spin: { type: '1f', value: 0.01 },
      seed: { type: '1f', value: 0 },
      tilt: { type: '1f', value: 0 },
    }),
  );
}

export function planetShader(scene: Phaser.Scene, mapKey: string, r: number, seed: number): Phaser.GameObjects.Shader {
  const size = Math.ceil(r * PLANET_QUAD);
  const sh = scene.add.shader('planet', 0, 0, size, size, [mapKey]);
  sh.setUniform('spin.value', (0.006 + (seed % 7) * 0.0015) * (seed % 5 === 0 ? -1 : 1));
  sh.setUniform('seed.value', (seed % 1000) / 1000);
  sh.setUniform('tilt.value', ((seed % 9) - 4) * 0.08);
  return sh;
}

export function setRim(sh: Phaser.GameObjects.Shader, color: number) {
  const c = Phaser.Display.Color.IntegerToRGB(color);
  sh.setUniform('rim.value', { x: c.r / 255, y: c.g / 255, z: c.b / 255 });
}
