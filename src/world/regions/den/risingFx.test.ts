import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier } from '../../../physics/rapier';
import { QUALITY_PRESETS } from '../../../render/quality';
import { resolveLook } from '../../../render/look';
import type { RegionVariant } from '../../region';
import { den } from './index';
import { createRisingFx } from './risingFx';

beforeAll(async () => {
  await initRapier();
});

describe('den rising water read (P4-026)', () => {
  it('the overlay follows the sheet and is off while the room is dry', () => {
    const geos: THREE.BufferGeometry[] = [];
    const fx = createRisingFx(geos, (m) => m, [0.9, 0], [7.8, 4]);
    const mat = fx.mesh.material as THREE.ShaderMaterial;
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    expect(mat.depthWrite).toBe(false);
    fx.update(1, 0, -0.6);
    expect((mat.uniforms['uShown'] as { value: number }).value).toBe(0);
    fx.update(2, 1, 0.2);
    expect(fx.mesh.position.y).toBeCloseTo(0.2015, 6);
    expect((mat.uniforms['uShown'] as { value: number }).value).toBe(1);
    expect((mat.uniforms['uTime'] as { value: number }).value).toBe(2);
    for (const g of geos) g.dispose();
    mat.dispose();
  });

  it('the past storm den (M28) builds the overlay parked under the dry floor, a hair over the sheet once it rises', async () => {
    const built = await den.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'storm', era: 'past' } as RegionVariant);
    try {
      const fx = built.root.getObjectByName('den_rising_fx') as THREE.Mesh | undefined;
      const sheet = built.root.getObjectByName('den_rising_water') as THREE.Mesh | undefined;
      expect(fx).toBeDefined();
      expect(sheet).toBeDefined();
      expect((fx as THREE.Mesh).position.y).toBeLessThan(-0.5);
      built.risingWater?.show?.(0.2);
      const look = resolveLook({ time: 'night', weather: 'storm', era: 'past' });
      for (let i = 1; i <= 120; i++) built.update?.(i / 60, 1 / 60, look);
      const s = (sheet as THREE.Mesh).position.y;
      expect(s).toBeGreaterThan(0.01);
      expect((fx as THREE.Mesh).position.y - s).toBeCloseTo(0.0015, 5);
    } finally {
      built.dispose();
    }
  });
});
