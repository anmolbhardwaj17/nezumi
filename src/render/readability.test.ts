import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FLASHBACK_LIGHTS, LIGHTING_PRESETS, resolveLook } from './look';
import { LightingRig } from './lightingRig';

describe('readability floor', () => {
  it('night, dusk and dawn have the follow lights; day does not; the flashback has its own (P4-026)', () => {
    for (const t of ['night', 'dusk', 'dawn'] as const) {
      expect(LIGHTING_PRESETS[t].fillIntensity).toBeGreaterThan(0);
      expect(LIGHTING_PRESETS[t].rimIntensity).toBeGreaterThan(0);
    }
    expect(LIGHTING_PRESETS.day.fillIntensity).toBe(0);
    // P4-026: the sepia flattens the frame, so a flashback keeps a soft warm fill and a pale rim by day and by night.
    const fd = resolveLook({ time: 'day', weather: 'rain', era: 'past' }).lighting;
    expect(fd.fillIntensity).toBe(FLASHBACK_LIGHTS.day.fill);
    expect(fd.rimIntensity).toBe(FLASHBACK_LIGHTS.day.rim);
    const fn = resolveLook({ time: 'night', weather: 'storm', era: 'past' }).lighting;
    expect(fn.fillIntensity).toBe(FLASHBACK_LIGHTS.night.fill);
    expect(fn.rimIntensity).toBe(FLASHBACK_LIGHTS.night.rim);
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
