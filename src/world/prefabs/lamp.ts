import * as THREE from 'three';
import type { Practical } from '../../render/materials';
import type { SurfaceKit } from './geom';

export interface SconceOpts {
  /** World position of the lamp body. */
  pos: [number, number, number];
  /** Direction the lamp faces (the light is pushed out this way), yaw in radians: 0 faces +z. */
  yaw?: number;
  color?: number;
  /** Point light intensity in candela at full night. */
  intensity?: number;
  /** Light reach in meters. */
  distance?: number;
  /** Day level: indoor lamps keep a little glow in daylight. */
  minOn?: number;
  /**
   * P2B-023: the colour of the light itself when it differs from the bulb's glow (default `color`): a saturated bulb that
   * reads from across the room can cast a paler light, so the characters under it keep their own colours.
   */
  lightColor?: number;
}

/**
 * A small wall lamp: bracket, shade and a glowing bulb plus one non-shadow point light. The motivated source that
 * lights a play space at night (STYLE_BIBLE readability floor). Returns the group and its practicals.
 */
export function wallSconce(kit: SurfaceKit, o: SconceOpts): { group: THREE.Group; practicals: Practical[]; geos: THREE.BufferGeometry[] } {
  const color = o.color ?? 0xffb061;
  const intensity = o.intensity ?? 2.2;
  const g = new THREE.Group();
  g.position.set(...o.pos);
  g.rotation.y = o.yaw ?? 0;
  const iron = kit.surface({ color: 0x20252c, roughness: 0.5, metalness: 0.6 });
  const bulbMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: color, emissiveIntensity: 3 }));
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.015), iron);
  plate.position.z = 0.0075;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.1), iron);
  arm.position.set(0, 0, 0.06);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.06, 12, 1, true), iron);
  (shade.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  shade.rotation.x = Math.PI / 2;
  shade.position.set(0, 0, 0.14);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), bulbMat);
  bulb.position.set(0, 0, 0.14);
  const light = new THREE.PointLight(o.lightColor ?? color, intensity, o.distance ?? 6, 1.7);
  light.position.set(0, -0.05, 0.3);
  g.add(plate, arm, shade, bulb, light);
  return {
    group: g,
    geos: [plate.geometry, arm.geometry, shade.geometry, bulb.geometry],
    practicals: [{ light, lightBase: intensity, material: bulbMat, emissiveBase: 3, minOn: o.minOn ?? 0.08 }],
  };
}
