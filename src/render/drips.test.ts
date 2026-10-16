import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DripSet, dripFall, dripInstances, dripLaneAt, dripLaneCount, dripLaneRate, dripLandingsIn, DRIP_KIND, DRIP_RING_SEC, type DripEmitter } from './drips';

const pane: DripEmitter = { id: 'pane', pos: [0, 8, 0], height: 8, rate: 2.1, heavy: 1.9, lanes: 3, lanesRain: 1, spread: 0.1, ring: 0.08, weather: 'wet', stream: 'heavy' };
const pipe: DripEmitter = { id: 'pipe', pos: [1, 0.5, 0], height: 0.5, rate: 0.5, rain: 2 };

describe('P2B-025 drips', () => {
  it('weather: a pane drips only in rain (one lane) and heavy rain (all, faster); a pipe always, faster in rain', () => {
    expect(dripLaneCount(pane, 'clear')).toBe(0);
    expect(dripLaneCount(pane, 'rain')).toBe(1);
    expect(dripLaneCount(pane, 'heavy_rain')).toBe(3);
    expect(dripLaneRate(pane, 'heavy_rain')).toBeCloseTo(dripLaneRate(pane, 'rain') * 1.9);
    expect(dripLaneRate(pipe, 'clear')).toBeCloseTo(0.5);
    expect(dripLaneRate(pipe, 'storm')).toBeCloseTo(1);
  });

  it('a drop falls for sqrt(2h/g), then its ring spreads where it landed; the landing list agrees with what is drawn', () => {
    const F = dripFall(pipe);
    const rate = dripLaneRate(pipe, 'clear');
    const lands = dripLandingsIn(pipe, 'clear', 0, 20, 50);
    expect(lands.length).toBeGreaterThanOrEqual(9);
    for (const l of lands) {
      expect(l.pos[1]).toBeCloseTo(0);
      // Just before a landing the drop is near the floor; just after it the ring has begun.
      const before = dripLaneAt(pipe, l.lane, l.t - 0.01, rate);
      const after = dripLaneAt(pipe, l.lane, l.t + 0.02, rate);
      expect(Math.max(...before.falls)).toBeGreaterThan(0.95);
      expect(Math.min(...after.rings)).toBeLessThan(0.1);
      expect(dripLaneAt(pipe, l.lane, l.t + DRIP_RING_SEC + 0.01, rate).rings).toHaveLength(0);
    }
    // Gaps between landings are one period.
    for (let i = 1; i < lands.length; i++) expect((lands[i] as { t: number }).t - (lands[i - 1] as { t: number }).t).toBeCloseTo(1 / rate);
    expect(F).toBeCloseTo(Math.sqrt(1 / 9.81));
    // A fast lane (period under the fall time) has several drops in the air at once.
    const pane8 = dripLaneAt(pane, 0, 7.7, dripLaneRate(pane, 'heavy_rain'));
    expect(pane8.falls.length + pane8.rings.length).toBeGreaterThanOrEqual(2);
  });

  it('instances stay under the cap (nearest the camera kept) and carry the trickle in heavy rain', () => {
    const a = new Float32Array(400);
    const b = new Float32Array(400);
    const many = Array.from({ length: 10 }, (_, i): DripEmitter => ({ ...pane, id: `p${i}`, pos: [i, 8, 0] }));
    let maxN = 0;
    for (let t = 0; t < 10; t += 0.05) {
      const n = dripInstances(many, 'heavy_rain', t, 12, [0, 1, 0], a, b);
      maxN = Math.max(maxN, n);
      expect(n).toBeLessThanOrEqual(12);
    }
    expect(maxN).toBe(12);
    const n = dripInstances([pane], 'heavy_rain', 1.234, 48, [0, 1, 0], a, b);
    const kinds = Array.from({ length: n }, (_, i) => a[i * 4 + 3]);
    expect(kinds).toContain(DRIP_KIND.stream);
    expect(dripInstances([pane], 'clear', 1.234, 48, [0, 1, 0], a, b)).toBe(0);
  });

  it('one instanced draw under the root; never Math.random (same instances at the same time)', () => {
    const root = new THREE.Group();
    const set = new DripSet(root, [pane, pipe], 48);
    expect(root.children).toEqual([set.mesh]);
    const c = new THREE.Color(1, 1, 1);
    set.update(3.21, 'heavy_rain', 48, [0, 1, 0], c, 600);
    const first = Array.from(set.mesh.geometry.getAttribute('iA').array).slice(0, set.live * 4);
    set.update(3.21, 'heavy_rain', 48, [0, 1, 0], c, 600);
    expect(Array.from(set.mesh.geometry.getAttribute('iA').array).slice(0, set.live * 4)).toEqual(first);
    expect(set.mesh.geometry.instanceCount).toBe(set.live);
    set.dispose();
    expect(root.children).toHaveLength(0);
  });
});
