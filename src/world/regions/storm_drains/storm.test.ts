import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { flashStats } from '../../../render/flicker';
import { DrainStorm, flashPulse, flashStart, LIGHTNING, lightningLevel, rumbleOf, rumblesIn } from './storm';

describe('P5-030 storm drains lightning', () => {
  it('flashes 8 to 14 s apart, one 0.2 s pulse each', () => {
    const starts = Array.from({ length: 200 }, (_, n) => flashStart(n));
    for (let i = 1; i < starts.length; i++) {
      const gap = (starts[i] as number) - (starts[i - 1] as number);
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(gap).toBeLessThanOrEqual(14);
    }
    expect(flashPulse(0)).toBe(0);
    expect(flashPulse(LIGHTNING.rise)).toBeCloseTo(1, 6);
    expect(flashPulse(LIGHTNING.dur)).toBe(0);
    // One pulse: rises to the top, then only falls.
    let prev = 0;
    let falling = false;
    for (let u = 0; u <= LIGHTNING.dur; u += 0.001) {
      const v = flashPulse(u);
      if (v < prev - 1e-9) falling = true;
      if (falling) expect(v).toBeLessThanOrEqual(prev + 1e-9);
      prev = v;
    }
  });

  it('meets the photosensitive rule over 10 minutes at 60 Hz: under 3 flashes a second, same way swings far under 3 Hz', () => {
    const dt = 1 / 60;
    const values: number[] = [];
    for (let i = 0; i < 600 * 60; i++) values.push(lightningLevel(i * dt));
    const st = flashStats(values, dt);
    // A flash is two swings (its rise and its fall); 10 minutes hold 43 to 75 flashes.
    expect(st.swings).toBeGreaterThanOrEqual(2 * 43);
    expect(st.swings).toBeLessThanOrEqual(2 * 76);
    expect(st.maxPerSecond).toBeLessThanOrEqual(2);
    expect(st.maxRate).toBeLessThan(1 / 7.9);
    expect(st.max).toBeLessThanOrEqual(1);
  });

  it('rolls one thunder per flash, 0.8 to 2.6 s after it, whatever the step size', () => {
    for (let n = 0; n < 50; n++) {
      const r = rumbleOf(n);
      expect(r.at - flashStart(n)).toBeGreaterThanOrEqual(LIGHTNING.rumble[0]);
      expect(r.at - flashStart(n)).toBeLessThanOrEqual(LIGHTNING.rumble[1]);
    }
    const steps = (dt: number): number[] => {
      const out: number[] = [];
      for (let t = 0; t < 300; t += dt) out.push(...rumblesIn(t, t + dt));
      return out;
    };
    const a = steps(1 / 60);
    const b = steps(0.25);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(a.length);
    expect(a.length).toBe(Array.from({ length: 30 }, (_, n) => rumbleOf(n).at).filter((t) => t < 300).length);
  });

  it('drives the lights it is given (drawn only) and holds a practical gem number at its base', () => {
    const root = new THREE.Group();
    const key = new THREE.SpotLight(0xa8d2ff, 9, 5, 0.6);
    const fill = new THREE.PointLight(0x8fb4d8, 7, 6);
    const sky = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.1 });
    const played: number[] = [];
    const s = new DrainStorm(root, {
      columns: [{ id: 'a', x: 0, z: 0, w: 0.9, d: 0.9, top: 3, floor: 0, count: 10 }],
      lights: [
        { light: key, gain: 3, practical: true },
        { light: fill, gain: 0.5 },
      ],
      sky: { material: sky, base: 1.1, gain: 3 },
      rumbleAt: () => [0, 3, 0],
      emit: (_id, _pos, gain) => played.push(gain),
    });
    s.pin(1);
    s.update(1, null, false);
    expect(key.intensity).toBeCloseTo(36, 6);
    expect(key.userData['stealthIntensity']).toBe(9);
    expect(fill.intensity).toBeCloseTo(10.5, 6);
    expect(sky.emissiveIntensity).toBeCloseTo(4.4, 6);
    // The no flashing setting holds it off (unpinned); the thunder still rolls.
    s.pin(null);
    for (let t = 1; t < 40; t += 1 / 30) s.update(t, null, true);
    expect(key.intensity).toBe(9);
    expect(s.info().flashes).toBe(1);
    expect(played.length).toBeGreaterThanOrEqual(2);
    s.dispose();
    expect(root.children.length).toBe(0);
  });
});
