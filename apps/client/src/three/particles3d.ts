// GPU particles: a fixed ring buffer of points animated entirely in the vertex shader.
// Emitting writes a few attributes; nothing is updated per particle per frame on the CPU.
import * as THREE from 'three';

export interface EmitOptions {
  count: number;
  speed: [number, number]; // units per second
  life: [number, number]; // seconds
  size: [number, number]; // world units at birth
  colorA: number; // at birth
  colorB: number; // at death
  grow?: number; // size multiplier at death (smoke grows, sparks shrink)
  gravity?: number; // units/s², negative falls
  drag?: number; // velocity decay per second
  spread?: THREE.Vector3; // random offset of the birth position
  dir?: THREE.Vector3; // bias direction (normalized); otherwise any direction
  cone?: number; // 0 = exactly along dir, 1 = hemisphere-ish
}

const VERT = `
uniform float time;
uniform float scale;
attribute vec3 velocity;
attribute vec4 timing; // birth, life, size, grow
attribute vec3 colorA;
attribute vec3 colorB;
attribute vec2 motion; // gravity, drag
varying vec3 vColor;
varying float vAlpha;
void main() {
  float age = time - timing.x;
  float k = age / timing.y;
  if (k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float drag = motion.y;
  float travel = drag > 0.0 ? (1.0 - exp(-drag * age)) / drag : age;
  vec3 p = position + velocity * travel + vec3(0.0, 0.5 * motion.x * age * age, 0.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = timing.z * mix(1.0, timing.w, k);
  gl_PointSize = size * scale / -mv.z;
  vColor = mix(colorA, colorB, k);
  vAlpha = (1.0 - k) * smoothstep(0.0, 0.08, k);
}`;

const FRAG = `
uniform float softness;
uniform float intensity;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = pow(1.0 - d, softness) * vAlpha * intensity;
  gl_FragColor = vec4(vColor * a, a);
}`;

export class Particles {
  readonly points: THREE.Points;
  private cursor = 0;
  private geo: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;
  private dirty = false;

  /** additive: glowing fire and sparks; otherwise dark smoke drawn over the scene. */
  constructor(private capacity: number, additive: boolean) {
    this.geo = new THREE.BufferGeometry();
    const attr = (name: string, size: number) => this.geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage));
    attr('position', 3);
    attr('velocity', 3);
    attr('timing', 4);
    attr('colorA', 3);
    attr('colorB', 3);
    attr('motion', 2);
    // Every slot starts dead (birth far in the past).
    const t = this.geo.getAttribute('timing') as THREE.BufferAttribute;
    for (let i = 0; i < capacity; i++) t.setXYZW(i, -1e6, 1, 0, 1);
    this.material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, scale: { value: 600 }, softness: { value: additive ? 1.8 : 1.0 }, intensity: { value: additive ? 0.55 : 0.85 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
    });
    if (!additive) {
      // Smoke: premultiplied dark puffs.
      this.material.blending = THREE.CustomBlending;
      this.material.blendSrc = THREE.OneFactor;
      this.material.blendDst = THREE.OneMinusSrcAlphaFactor;
    }
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 20 : 19;
  }

  /** Call once per frame with the clock time and the canvas height (for point sizes). */
  update(time: number, viewportHeight: number, fov: number) {
    this.material.uniforms.time.value = time;
    this.material.uniforms.scale.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
    if (this.dirty) {
      for (const name of ['position', 'velocity', 'timing', 'colorA', 'colorB', 'motion']) (this.geo.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
      this.dirty = false;
    }
  }

  emit(at: THREE.Vector3, time: number, o: EmitOptions) {
    const pos = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const vel = this.geo.getAttribute('velocity') as THREE.BufferAttribute;
    const tim = this.geo.getAttribute('timing') as THREE.BufferAttribute;
    const ca = this.geo.getAttribute('colorA') as THREE.BufferAttribute;
    const cb = this.geo.getAttribute('colorB') as THREE.BufferAttribute;
    const mot = this.geo.getAttribute('motion') as THREE.BufferAttribute;
    const a = new THREE.Color(o.colorA);
    const b = new THREE.Color(o.colorB);
    const r = (x: [number, number]) => x[0] + Math.random() * (x[1] - x[0]);
    const v = new THREE.Vector3();
    for (let n = 0; n < o.count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      v.randomDirection();
      if (o.dir) v.multiplyScalar(o.cone ?? 0.5).add(o.dir).normalize();
      v.multiplyScalar(r(o.speed));
      const s = o.spread;
      pos.setXYZ(i, at.x + (s ? (Math.random() - 0.5) * s.x : 0), at.y + (s ? (Math.random() - 0.5) * s.y : 0), at.z + (s ? (Math.random() - 0.5) * s.z : 0));
      vel.setXYZ(i, v.x, v.y, v.z);
      tim.setXYZW(i, time, r(o.life), r(o.size), o.grow ?? 0.2);
      ca.setXYZ(i, a.r, a.g, a.b);
      cb.setXYZ(i, b.r, b.g, b.b);
      mot.setXY(i, o.gravity ?? 0, o.drag ?? 1.5);
    }
    this.dirty = true;
  }
}
