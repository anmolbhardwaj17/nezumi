import { describe, expect, it } from 'vitest';
import { SplashPool } from './floodFx';
import { TRENCH } from './layout';

const MID: [number, number] = [(TRENCH.x0 + TRENCH.x1) / 2, -0.5];

describe('SplashPool', () => {
  it('spawns nothing at rate 0 and droplets over the water at a rate, which fall back and die', () => {
    const p = new SplashPool(40);
    for (let i = 0; i < 30; i++) p.step(1 / 30, 0, 0, MID);
    expect(p.alive()).toBe(0);
    for (let i = 0; i < 30; i++) p.step(1 / 30, 30, 0, MID);
    expect(p.alive()).toBeGreaterThan(5);
    for (let i = 0; i < 4; i++) {
      const x = p.pos[i * 3] ?? 0;
      if ((p.pos[i * 3 + 1] ?? -10) > -5) expect(x).toBeGreaterThan(TRENCH.x0);
    }
    for (let i = 0; i < 60; i++) p.step(1 / 30, 0, 0, MID);
    expect(p.alive()).toBe(0);
  });

  it('never grows past its capacity', () => {
    const p = new SplashPool(8);
    for (let i = 0; i < 100; i++) p.step(1 / 60, 500, 0, MID);
    expect(p.alive()).toBeLessThanOrEqual(8);
  });
});
