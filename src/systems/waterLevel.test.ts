import { describe, expect, it } from 'vitest';
import { surfaceAt, WaterZones } from './water';
import { levelAt, WaterLevel, type RisingWaterSpec } from './waterLevel';

const DEN_LIKE: RisingWaterSpec = {
  box: { min: [-3, -2], max: [4.8, 2] },
  base: 0,
  bed: -0.1,
  islands: [
    { id: 'bench', top: 0.23 },
    { id: 'mat', top: 0.075 },
    { id: 'stall', top: 0.17 },
  ],
};

describe('rising water (P4-012)', () => {
  it('the level rises linearly from the floor to 0.45 m over 4:30 and holds there', () => {
    const r = { from: 0, to: 0.45, over: 270 };
    expect(levelAt(r, 0)).toBe(0);
    expect(levelAt(r, 135)).toBeCloseTo(0.225, 9);
    expect(levelAt(r, 270)).toBeCloseTo(0.45, 9);
    expect(levelAt(r, 400)).toBeCloseTo(0.45, 9);
  });

  it('steps on the sim clock and drowns the islands lowest first, each once', () => {
    const w = new WaterLevel(DEN_LIKE);
    w.start({ from: 0, to: 0.45, over: 270 });
    const order: string[] = [];
    const at: number[] = [];
    for (let i = 0; i < 270 * 60 + 10; i++) {
      for (const c of w.step(1 / 60)) {
        expect(c.under).toBe(true);
        order.push(c.id);
        at.push(w.t);
      }
    }
    expect(order).toEqual(['mat', 'stall', 'bench']);
    // The mat (7.5 cm) goes under at about 48 s (0.08 m), the bench (23 cm) at about 141 s.
    expect(at[0]).toBeGreaterThan(46);
    expect(at[0]).toBeLessThan(49);
    expect(at[2]).toBeGreaterThan(139);
    expect(at[2]).toBeLessThan(143);
    expect(w.level).toBeCloseTo(0.45, 6);
    expect(w.rising).toBe(false);
    expect(w.islands().every((i) => i.under)).toBe(true);
  });

  it('seek moves to the mission timer: islands passed over in one step still come lowest first', () => {
    const w = new WaterLevel(DEN_LIKE);
    w.start({ from: 0, to: 0.45, over: 270 });
    expect(w.seek(200).map((c) => c.id)).toEqual(['mat', 'stall', 'bench']);
    expect(w.level).toBeCloseTo(levelAt({ from: 0, to: 0.45, over: 270 }, 200), 9);
    // Back down (a held level under them): the highest comes up first.
    expect(w.hold(0.1).map((c) => [c.id, c.under])).toEqual([
      ['bench', false],
      ['stall', false],
    ]);
    expect(w.rising).toBe(false);
  });

  it('gives a still flow zone over the room whose surface is the level (none while dry)', () => {
    const w = new WaterLevel(DEN_LIKE);
    expect(w.zone()).toBeNull();
    w.hold(0.3);
    const z = w.zone();
    expect(z).not.toBeNull();
    const zones = new WaterZones([z!]);
    const s = zones.surfaceAt(0.5, 0);
    expect(s?.y).toBeCloseTo(0.3, 9);
    expect(surfaceAt([z!], 9, 0)).toBeNull();
    // A rat standing on the floor (0) is in 0.3 m of water; one on the 0.47 m chest is dry.
    expect(zones.sample([0.5, 0, 0])?.depth).toBeCloseTo(0.3, 9);
    expect(zones.sample([0.5, 0.474, 0])).toBeNull();
  });
});
