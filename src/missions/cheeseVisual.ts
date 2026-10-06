import * as THREE from 'three';

let geo: THREE.BufferGeometry | null = null;
let mat: THREE.Material | null = null;

/**
 * A hidden cheese wedge: a 3 cm triangular prism, warm yellow with a faint glow so it reads at night but stays small
 * (a rat sized find, not a beacon). Geometry and material are shared by every wedge.
 */
export function makeCheeseVisual(): THREE.Object3D {
  geo ??= new THREE.CylinderGeometry(0.018, 0.018, 0.016, 3);
  mat ??= new THREE.MeshStandardMaterial({ color: 0xe8b83a, roughness: 0.55, emissive: 0xc8861c, emissiveIntensity: 0.35 });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'cheese';
  m.castShadow = true;
  return m;
}
