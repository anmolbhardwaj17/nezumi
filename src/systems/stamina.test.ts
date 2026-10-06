import { describe, expect, it } from 'vitest';
import { canSprint, newStamina, STAMINA, stepStamina } from './stamina';

const DT = 1 / 60;
const run = (s: ReturnType<typeof newStamina>, seconds: number, sprinting: boolean): void => {
  for (let i = 0; i < Math.round(seconds / DT); i++) stepStamina(s, { dt: DT, sprinting });
};

describe('stamina', () => {
  it('drains while sprinting and runs dry in about 4.5 s', () => {
    const s = newStamina();
    run(s, 2, true);
    expect(s.value).toBeCloseTo(1 - 2 * STAMINA.drain, 1);
    run(s, 3, true);
    expect(s.value).toBe(0);
    expect(s.exhausted).toBe(true);
    expect(canSprint(s)).toBe(false);
  });

  it('waits for the regen delay, then recovers', () => {
    const s = newStamina();
    run(s, 2, true);
    const low = s.value;
    run(s, STAMINA.regenDelay - 0.1, false);
    expect(s.value).toBeCloseTo(low, 5);
    run(s, 1, false);
    expect(s.value).toBeGreaterThan(low + 0.1);
  });

  it('exhausted rats cannot sprint until the bar passes the resume level', () => {
    const s = newStamina();
    run(s, 6, true);
    expect(s.exhausted).toBe(true);
    run(s, STAMINA.regenDelay + 0.5, false); // 0.5 s of regen is 0.15, below 0.3
    expect(s.exhausted).toBe(true);
    expect(stepStamina(s, { dt: DT, sprinting: true })).toBe(false);
    run(s, 2, false);
    expect(s.exhausted).toBe(false);
    expect(canSprint(s)).toBe(true);
  });

  it('holding sprint while winded does not regenerate', () => {
    const s = newStamina();
    run(s, 6, true);
    run(s, 3, true);
    expect(s.value).toBe(0);
  });

  it('a larger bar from a dish buff is respected', () => {
    const s = newStamina(1.25);
    for (let i = 0; i < 120; i++) stepStamina(s, { dt: DT, sprinting: false, maxMul: 1.25 });
    expect(s.value).toBeCloseTo(1.25, 5);
    stepStamina(s, { dt: 10, sprinting: false, maxMul: 1 });
    expect(s.value).toBeLessThanOrEqual(1.0001);
  });
});
