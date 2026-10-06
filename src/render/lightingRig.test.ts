import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS } from './look';
import { LightingRig } from './lightingRig';

describe('LightingRig shadow box follow', () => {
  const make = () => {
    const rig = new LightingRig(new THREE.Scene(), 2048);
    rig.setShadowBounds({ center: new THREE.Vector3(0, 0, 0), halfSize: 5 });
    rig.apply(LIGHTING_PRESETS.night);
    return rig;
  };

  it('moves the light and its target together, keeping the light direction', () => {
    const rig = make();
    const before = rig.key.position.clone().sub(rig.key.target.position);
    rig.setShadowCenter(new THREE.Vector3(3.2, 0, -7.7));
    const after = rig.key.position.clone().sub(rig.key.target.position);
    expect(after.distanceTo(before)).toBeLessThan(1e-6);
    expect(rig.key.target.position.distanceTo(new THREE.Vector3(3.2, 0, -7.7))).toBeLessThan(2 * 5 / 2048 * 2); // within a texel or two
  });

  it('snaps the box to whole shadow texels in light space so a slow walk does not shimmer', () => {
    const rig = make();
    const texel = 10 / 2048;
    const dir = rig.key.target.position.clone().sub(rig.key.position).normalize();
    const inv = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, new THREE.Vector3(0, 1, 0)).invert();
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      rig.setShadowCenter(new THREE.Vector3(1 + i * texel * 0.1, 0, 2));
      const l = rig.key.target.position.clone().applyMatrix4(inv);
      expect(Math.abs(l.x / texel - Math.round(l.x / texel))).toBeLessThan(1e-3);
      expect(Math.abs(l.y / texel - Math.round(l.y / texel))).toBeLessThan(1e-3);
      seen.add(`${Math.round(l.x / texel)},${Math.round(l.y / texel)}`);
    }
    expect(seen.size).toBeLessThanOrEqual(6);
  });
});
