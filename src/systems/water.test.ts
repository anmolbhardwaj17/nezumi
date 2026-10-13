import { describe, expect, it } from 'vitest';
import { feetInWater, flowAt, sampleWater, slowFactor, stepCarry, sweptAt, WATER, WaterZones, zoneContains, type FlowZone } from './water';

const floor = (o: Partial<FlowZone> = {}): FlowZone => ({
  id: 'floor',
  shape: { kind: 'box', min: [0, -1.5], max: [24, 1.5] },
  floorY: 0,
  depth: 0.03,
  dir: [1, 0],
  strength: 0.5,
  sweep: { min: [23.6, -1.5], max: [24, 1.5], anchor: 'w_reset' },
  ...o,
});

describe('water flow zones (P2-022)', () => {
  it('slow factor: 1 dry, less in deeper water, never under the floor value', () => {
    expect(slowFactor(0)).toBe(1);
    expect(slowFactor(0.03)).toBeLessThan(1);
    expect(slowFactor(0.03)).toBeGreaterThan(WATER.minSlow);
    expect(slowFactor(0.03)).toBeGreaterThan(slowFactor(0.04));
    expect(slowFactor(WATER.wadeDepth)).toBeCloseTo(WATER.minSlow, 9);
    expect(slowFactor(1)).toBeCloseTo(WATER.minSlow, 9);
    // The alley flood (3 cm) slows a walk to about 60 percent.
    expect(slowFactor(0.03)).toBeGreaterThan(0.55);
    expect(slowFactor(0.03)).toBeLessThan(0.7);
  });

  it('counts only feet standing in the water: not on a crate over the flood, not far under it', () => {
    const z = floor();
    expect(feetInWater(z, 0)).toBe(true);
    expect(feetInWater(z, 0.04)).toBe(true);
    expect(feetInWater(z, 0.2)).toBe(false);
    expect(feetInWater(z, -0.2)).toBe(false);
    expect(sampleWater([z], [5, 0.72, 0])).toBeNull();
    expect(sampleWater([z], [5, 0, 2])).toBeNull();
    const s = sampleWater([z], [5, 0, 0]);
    expect(s?.zone.id).toBe('floor');
    expect(s?.depth).toBeCloseTo(0.03, 9);
    expect(s?.slow).toBeCloseTo(slowFactor(0.03), 9);
  });

  it('pushes along the flow: a rat standing still in the alley flood drifts over 1 m downstream in 3 s', () => {
    const zones = [floor()];
    const dt = 1 / 60;
    let carry: [number, number] = [0, 0];
    const feet: [number, number, number] = [4, 0, 0.3];
    for (let i = 0; i < 180; i++) {
      const s = sampleWater(zones, feet);
      carry = stepCarry(carry, s ? s.flow : null, dt);
      feet[0] += carry[0] * dt;
      feet[2] += carry[1] * dt;
    }
    expect(feet[0] - 4).toBeGreaterThan(1.0);
    // Downstream only: no sideways drift in a flow along x, and never faster than the water itself.
    expect(Math.abs(feet[2] - 0.3)).toBeLessThan(1e-9);
    expect(feet[0] - 4).toBeLessThan(0.5 * 3);
    expect(carry[0]).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(carry[0]).toBeGreaterThan(0.49);
  });

  it('the carried speed eases in (not a teleport) and fades out of the water', () => {
    const dt = 1 / 60;
    const one = stepCarry([0, 0], [0.5, 0], dt);
    expect(one[0]).toBeGreaterThan(0);
    expect(one[0]).toBeLessThan(0.05);
    let c: [number, number] = [0.5, 0];
    for (let i = 0; i < 60; i++) c = stepCarry(c, null, dt);
    expect(c[0]).toBeLessThan(0.001);
    expect(stepCarry([1e-7, -1e-7], null, dt)).toEqual([0, 0]);
  });

  it('sweeps the rat off at the downstream end to the reset anchor, only while in the water', () => {
    const zones = [floor()];
    expect(sweptAt(zones, [23.8, 0, 0])?.sweep?.anchor).toBe('w_reset');
    expect(sweptAt(zones, [23.8, 0.3, 0])).toBeNull();
    expect(sweptAt(zones, [20, 0, 0])).toBeNull();
    // A drifting rat that never steps away reaches the sweep and is reset there.
    const dt = 1 / 60;
    let carry: [number, number] = [0, 0];
    const feet: [number, number, number] = [21, 0, 0];
    let swept: string | null = null;
    for (let i = 0; i < 60 * 20 && !swept; i++) {
      carry = stepCarry(carry, sampleWater(zones, feet)?.flow ?? null, dt);
      feet[0] += carry[0] * dt;
      swept = sweptAt(zones, feet)?.sweep?.anchor ?? null;
    }
    expect(swept).toBe('w_reset');
    expect(feet[0]).toBeGreaterThanOrEqual(23.6);
    // A dry zone (the hose off) neither pushes nor sweeps.
    const off = [floor({ active: false })];
    expect(sampleWater(off, [5, 0, 0])).toBeNull();
    expect(sweptAt(off, [23.8, 0, 0])).toBeNull();
  });

  it('a stream (the M05 hose) flows from its nozzle along its axis and weakens toward its end', () => {
    const hose: FlowZone = { id: 'hose', shape: { kind: 'stream', from: [0, 0], to: [4, 0], radius: 0.25 }, floorY: 0, depth: 0.015, strength: 1.2, falloff: 0.25 };
    expect(zoneContains(hose, 1, 0.2)).toBe(true);
    expect(zoneContains(hose, 1, 0.3)).toBe(false);
    expect(zoneContains(hose, -0.1, 0)).toBe(false);
    expect(zoneContains(hose, 4.1, 0)).toBe(false);
    const near = flowAt(hose, 0.2, 0);
    const far = flowAt(hose, 3.8, 0);
    expect(near[0]).toBeGreaterThan(far[0]);
    expect(far[0]).toBeGreaterThan(0.3 - 0.05);
    expect(Math.abs(near[1])).toBeLessThan(1e-12);
    // Turned 90 degrees it pushes along +z.
    const turned: FlowZone = { ...hose, shape: { kind: 'stream', from: [0, 0], to: [0, 4], radius: 0.25 } };
    const t = flowAt(turned, 0, 1);
    expect(t[1]).toBeGreaterThan(0.9);
    expect(Math.abs(t[0])).toBeLessThan(1e-12);
  });

  it('overlapping zones: the strongest flow wins, the deepest water sets the wading', () => {
    const hose: FlowZone = { id: 'hose', shape: { kind: 'stream', from: [2, -1], to: [2, 1], radius: 0.3 }, floorY: 0, depth: 0.01, strength: 1.5 };
    const s = sampleWater([floor(), hose], [2, 0, 0]);
    expect(s?.zone.id).toBe('hose');
    expect(s?.flow[1]).toBeGreaterThan(1);
    expect(s?.depth).toBeCloseTo(0.03, 9);
  });

  it('WaterZones: add, move (set by id) and remove a zone', () => {
    const w = new WaterZones([floor()]);
    expect(w.sample([3, 0, 0])?.zone.id).toBe('floor');
    w.set({ id: 'hose', shape: { kind: 'stream', from: [0, 0], to: [0, 3], radius: 0.2 }, floorY: 0, depth: 0.01, strength: 2 });
    expect(w.sample([0, 0, 1])?.zone.id).toBe('hose');
    w.set({ id: 'hose', shape: { kind: 'stream', from: [10, 0], to: [10, 3], radius: 0.2 }, floorY: 0, depth: 0.01, strength: 2 });
    expect(w.list()).toHaveLength(2);
    expect(w.sample([0, 0, 1])?.zone.id).toBe('floor');
    expect(w.remove('hose')).toBe(true);
    expect(w.remove('hose')).toBe(false);
    expect(new WaterZones().sample([0, 0, 0])).toBeNull();
  });
});
