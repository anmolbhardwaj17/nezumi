import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LIGHTING_PRESETS, resolveLook } from './look';
import { LightingRig } from './lightingRig';

describe('readability floor', () => {
  it('night, dusk and dawn have the follow lights; day and flashback do not', () => {
    for (const t of ['night', 'dusk', 'dawn'] as const) {
      expect(LIGHTING_PRESETS[t].fillIntensity).toBeGreaterThan(0);
      expect(LIGHTING_PRESETS[t].rimIntensity).toBeGreaterThan(0);
    }
    expect(LIGHTING_PRESETS.day.fillIntensity).toBe(0);
    const fb = resolveLook({ time: 'night', weather: 'clear', era: 'past' }).lighting;
    expect(fb.fillIntensity + fb.rimIntensity).toBe(0);
  });

  it('night keeps a real ambient floor so hiding spots are dark but not black', () => {
    const n = LIGHTING_PRESETS.night;
    const sky = new THREE.Color(n.hemiSky);
    expect(n.hemiIntensity * Math.max(sky.r, sky.g, sky.b)).toBeGreaterThan(0.08);
  });

  it('the rig puts fill toward the camera and rim beyond the rat', () => {
    const rig = new LightingRig(new THREE.Scene(), 512);
    rig.apply(LIGHTING_PRESETS.night);
    rig.setFocus(new THREE.Vector3(2, 0, 3), new THREE.Vector3(0, 0, 5));
    expect(rig.fill.position.z).toBeGreaterThan(3);
    expect(rig.rim.position.z).toBeLessThan(3);
    expect(rig.fill.position.y).toBeGreaterThan(0.2);
    expect(rig.fill.visible).toBe(true);
    rig.apply(LIGHTING_PRESETS.day);
    expect(rig.fill.visible).toBe(false);
  });
});
