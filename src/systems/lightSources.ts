import * as THREE from 'three';
import type { LightSource } from './light';

/** Wraps a three.js point or spot light as a live source: intensity and visibility are read each sample, position is fixed at call time. */
export function sourceFromLight(light: THREE.PointLight | THREE.SpotLight): LightSource {
  const pos = light.getWorldPosition(new THREE.Vector3());
  const base: LightSource = {
    kind: 'isSpotLight' in light ? 'spot' : 'point',
    pos: [pos.x, pos.y, pos.z],
    get intensity(): number {
      return light.visible ? light.intensity : 0;
    },
    distance: light.distance,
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
