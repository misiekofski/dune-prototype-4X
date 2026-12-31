// Shared Three.js materials.
import * as THREE from 'three';

/**
 * Fresnel glow: bright at the silhouette, transparent in the middle.
 * FrontSide = a rim on the sphere itself; BackSide = a halo around it.
 */
export function fresnelMaterial(color: number, power: number, strength: number, side: THREE.Side = THREE.FrontSide) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, power: { value: power }, strength: { value: strength } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float power; uniform float strength; varying vec3 vN; varying vec3 vV;
      void main() { float d = dot(vN, vV); float rim = ${side === THREE.BackSide ? 'pow(clamp(1.0 + d, 0.0, 1.0), power)' : 'pow(1.0 - abs(d), power)'}; gl_FragColor = vec4(color * rim * strength, rim * strength); }`,
    side,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/** Holtzman shield hit: a hexagon lattice lights up around the impact point (uniform `hit`, a unit direction). */
export function shieldMaterial(color: number) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, hit: { value: new THREE.Vector3(1, 0, 0) }, strength: { value: 1.6 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vDir; varying vec2 vUv;
      void main() { vUv = uv; vDir = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform vec3 hit; uniform float strength; varying vec3 vN; varying vec3 vV; varying vec3 vDir; varying vec2 vUv;
      float hexd(vec2 p) { p = abs(p); return max(dot(p, normalize(vec2(1.0, 1.732))), p.x); }
      void main() {
        vec2 uv = vUv * vec2(28.0, 14.0);
        vec2 r = vec2(1.0, 1.732); vec2 h = r * 0.5;
        vec2 a = mod(uv, r) - h; vec2 b = mod(uv - h, r) - h;
        vec2 g = dot(a, a) < dot(b, b) ? a : b;
        float edge = smoothstep(0.38, 0.5, hexd(g));
        float near = smoothstep(1.3, 0.0, distance(vDir, hit));
        float rim = pow(1.0 - abs(dot(vN, vV)), 2.2);
        float alpha = strength * (edge * near * 1.2 + near * 0.12 + rim * 0.25);
        gl_FragColor = vec4(mix(color, vec3(1.0), near * 0.2) * alpha, alpha);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}
