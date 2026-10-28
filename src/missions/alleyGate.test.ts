import { describe, expect, it } from 'vitest';
import { ALLEY_GATE, AlleyGate, GATE_PULL } from './alleyGate';
import { cueLevel } from './alleyGateCue';
import { FLOOD_ZONE } from '../world/regions/back_alley/layout';
import { sampleWater } from '../systems/water';

describe('the alley gate and its warning (P4-056, P4-080)', () => {
  it('trips once after the hold in the water; wading shows from the first step and stays after the trip', () => {
    const g = new AlleyGate();
    const feet: [number, number, number] = [3, 0, 0.5];
    const dt = 1 / 60;
    let trippedAt = -1;
    for (let i = 0; i < 60; i++) {
      if (g.step(feet, true, dt)) trippedAt = i;
      expect(g.wading).toBe(true);
    }
    expect((trippedAt + 1) * dt).toBeCloseTo(ALLEY_GATE.hold, 2);
    g.step([3, 0.3, 0.5], false, dt);
    expect(g.wading).toBe(false);
  });

  it('the pull over the gate is stronger than the flood and runs the same way', () => {
    const hit = sampleWater([FLOOD_ZONE, GATE_PULL], [3, 0, 0.5]);
    expect(hit?.zone.id).toBe(GATE_PULL.id);
    expect(hit && hit.flow[0]).toBeGreaterThan(FLOOD_ZONE.strength * 2);
    // Past the gate the flood is its own.
    expect(sampleWater([FLOOD_ZONE, GATE_PULL], [ALLEY_GATE.x1 + 1, 0, 0.5])?.zone.id).toBe(FLOOD_ZONE.id);
  });

  it('the cue fades in within 0.1 s (well inside the hold) and out slowly', () => {
    let l = 0;
    for (let i = 0; i < 6; i++) l = cueLevel(l, true, 1 / 60);
    expect(l).toBe(1);
    l = cueLevel(l, false, 0.25);
    expect(l).toBeCloseTo(0.5, 5);
  });
});
