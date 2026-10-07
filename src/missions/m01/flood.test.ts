import { describe, expect, it } from 'vitest';
import { FLOOD, FloodCycle } from './flood';

const run = (c: FloodCycle, seconds: number, dt = 0.1): void => {
  for (let t = 0; t < seconds; t += dt) c.update(dt);
};

describe('FloodCycle', () => {
  it('is dry and open at the start, and gives a first timer a long window', () => {
    const c = new FloodCycle();
    run(c, 10);
    expect(c.blocked).toBe(false);
    expect(c.level).toBeGreaterThan(0.3);
    expect(c.secondsToBlock()).toBeGreaterThan(5);
    expect(FLOOD.fillSeconds * FLOOD.blockAt).toBeGreaterThanOrEqual(15);
  });

  it('blocks the pipe once the water is high, then clears it again (no softlock)', () => {
    const c = new FloodCycle();
    run(c, FLOOD.fillSeconds * FLOOD.blockAt + 0.5);
    expect(c.blocked).toBe(true);
    run(c, FLOOD.fillSeconds * (1 - FLOOD.blockAt) + FLOOD.holdSeconds + 0.5);
    expect(c.phase).toBe('draining');
    run(c, FLOOD.drainSeconds + 0.5);
    expect(c.blocked).toBe(false);
    expect(c.level).toBeLessThan(0.1);
  });

  it('stays blocked while draining until the water is below the clear line', () => {
    const c = new FloodCycle();
    run(c, FLOOD.fillSeconds + FLOOD.holdSeconds + 0.5);
    expect(c.phase).toBe('draining');
    expect(c.blocked).toBe(true);
    run(c, FLOOD.drainSeconds * (1 - FLOOD.clearBelow) + 0.3);
    expect(c.blocked).toBe(false);
    expect(c.level).toBeGreaterThan(0.2);
  });

  it('reset starts a fresh fill', () => {
    const c = new FloodCycle();
    run(c, 30);
    c.reset();
    expect(c.level).toBe(0);
    expect(c.blocked).toBe(false);
    expect(c.phase).toBe('filling');
  });
});
