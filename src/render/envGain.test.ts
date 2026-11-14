import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { patchEnvGain, useEnvGain } from './envGain';

describe('env gain (P7-256 chrome)', () => {
  it('scales and lifts the reflected radiance after the light maps', () => {
    const out = patchEnvGain('#include <common>\nvoid main(){\n#include <lights_fragment_maps>\n}');
    expect(out).toContain('uniform float envGainK;');
    expect(out).toContain('radiance = radiance * envGainK + envGainLift;');
    expect(patchEnvGain('void main(){}')).toBe('void main(){}');
  });
  it('is idempotent and gives the material its own program key', () => {
    const m = new THREE.MeshStandardMaterial();
    useEnvGain(m, { gain: 2, lift: [0.1, 0.1, 0.1] });
    const key = m.customProgramCacheKey();
    useEnvGain(m, { gain: 3, lift: [0, 0, 0] });
    expect(m.customProgramCacheKey()).toBe(key);
    expect(key).toContain('envGain');
  });
});
