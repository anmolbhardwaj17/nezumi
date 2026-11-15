import * as THREE from 'three';
import type { LightSource } from './light';

/**
 * P2B-026: the intensity stealth reads for `light` (the light gem, perception), apart from what is drawn. A practical whose
 * drawn flicker changed for the living world (the kitchen tube, the alley TV) or holds steady with the no flashing setting
 * (the den candles) keeps feeding the gem its old numbers, so the gem never changes with a render setting.
 */
export function setStealthIntensity(light: THREE.Light, intensity: number): void {
  light.userData['stealthIntensity'] = intensity;
}

/** Wraps a three.js point or spot light as a live source: intensity and visibility are read each sample, position is fixed at call time. */
export function sourceFromLight(light: THREE.PointLight | THREE.SpotLight): LightSource {
  const pos = light.getWorldPosition(new THREE.Vector3());
  const base: LightSource = {
    kind: 'isSpotLight' in light ? 'spot' : 'point',
    pos: [pos.x, pos.y, pos.z],
    get intensity(): number {
      if (!light.visible) return 0;
      // P2B-026: a light whose drawn flicker is render only gives stealth its own number (`setStealthIntensity`).
      const s = light.userData['stealthIntensity'];
      return typeof s === 'number' ? s : light.intensity;
    },
    // P7-311: a light drawn shorter than the gem reads it keeps its gem reach in `userData.stealthDistance`.
    distance: typeof light.userData['stealthDistance'] === 'number' ? (light.userData['stealthDistance'] as number) : light.distance,
    decay: light.decay,
    id: light.name || light.uuid.slice(0, 8),
  };
  if ('isSpotLight' in light) {
    const spot = light as THREE.SpotLight;
    const t = spot.target.getWorldPosition(new THREE.Vector3()).sub(pos).normalize();
    return Object.assign(base, { dir: [t.x, t.y, t.z] as [number, number, number], angle: spot.angle, penumbra: spot.penumbra });
  }
  return base;
}

/**
 * Every point and spot light under a region's root (candles, sconces, signs). The renderer's readability fill and rim live
 * on the scene, not under the root, so they are not found; a light can also opt out with `userData.noLight = true`.
 */
export function collectRegionLights(root: THREE.Object3D): LightSource[] {
  root.updateWorldMatrix(true, true);
  const out: LightSource[] = [];
  root.traverse((o) => {
    const l = o as THREE.PointLight;
    if ((l.isPointLight || (o as THREE.SpotLight).isSpotLight) && !o.userData['noLight']) out.push(sourceFromLight(l));
  });
  return out;
}
