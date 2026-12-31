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
