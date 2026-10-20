import { describe, expect, it } from 'vitest';
import { buffEffects } from '../meta/kitchen';
import { damageHealth, HEALTH, healthMaxFor, newHealth, refillHealth, setHealthMax, stepHealth } from './health';

const DT = 1 / 60;
/** Steps `s` seconds of sim; returns how many pips came back. */
const run = (h: ReturnType<typeof newHealth>, s: number): number => {
  let n = 0;
  for (let i = 0; i < Math.round(s / DT); i++) if (stepHealth(h, DT)) n++;
  return n;
};

describe('health model (P3-006)', () => {
  it('starts full at 3 pips; damage takes pips and names its source', () => {
    const h = newHealth();
    expect(h).toMatchObject({ pips: 3, max: 3 });
    const r = damageHealth(h, 1, 'bite:dobu_1');
    expect(r).toMatchObject({ applied: 1, blocked: null, pips: 2, max: 3, knockout: false });
    expect(h.lastSource).toBe('bite:dobu_1');
    // A damage of 0 or less, or not a number, does nothing.
    expect(damageHealth(h, 0, 'x').blocked).toBe('none');
    expect(damageHealth(h, Number.NaN, 'x').blocked).toBe('none');
    expect(h.pips).toBe(2);
  });

  it('ignores damage inside the invulnerable window, takes it again after', () => {
    const h = newHealth();
    damageHealth(h, 1, 'gas');
    run(h, HEALTH.invulnerable - 0.1);
    expect(damageHealth(h, 1, 'gas')).toMatchObject({ applied: 0, blocked: 'invulnerable', pips: 2 });
    run(h, 0.15);
    expect(damageHealth(h, 1, 'gas')).toMatchObject({ applied: 1, blocked: null, pips: 1 });
  });

  it('gives one pip back after 10 s with no damage, then another 10 s later; a hit restarts the wait', () => {
    const h = newHealth();
    damageHealth(h, 2, 'heat');
    expect(h.pips).toBe(1);
    expect(run(h, 9.9)).toBe(0);
    expect(run(h, 0.15)).toBe(1);
    expect(h.pips).toBe(2);
    // A hit 5 s into the next wait starts the 10 s again.
    run(h, 5);
    damageHealth(h, 1, 'heat');
    expect(h.pips).toBe(1);
    expect(run(h, 9.9)).toBe(0);
    expect(run(h, 0.15)).toBe(1);
    expect(run(h, 10)).toBe(1);
    expect(h.pips).toBe(3);
    // Full: no more regen, and the wait does not bank up.
    expect(run(h, 30)).toBe(0);
    expect(h.sinceHit).toBe(0);
  });

  it('0 pips knocks out: the last hit says so, nothing comes back while down, a refill restores the max', () => {
    const h = newHealth();
    const hits = [1, 2, 3].map(() => {
      const r = damageHealth(h, 1, 'bite');
      run(h, HEALTH.invulnerable + 0.05);
      return r;
    });
    expect(hits.map((r) => r.pips)).toEqual([2, 1, 0]);
    expect(hits.map((r) => r.knockout)).toEqual([false, false, true]);
    expect(damageHealth(h, 1, 'bite').blocked).toBe('down');
    expect(run(h, 25)).toBe(0);
    expect(h.pips).toBe(0);
    refillHealth(h);
    expect(h).toMatchObject({ pips: 3, max: 3, invulnT: 0, taken: 0 });
    // A big hit takes only what is left.
    expect(damageHealth(h, 5, 'fall')).toMatchObject({ applied: 3, pips: 0, knockout: true });
  });

  it('takes the max from the active buff: Onigiri Bite adds one pip at any grade; a full bar stays full', () => {
    expect(healthMaxFor()).toBe(3);
    expect(healthMaxFor(1)).toBe(4);
    expect(healthMaxFor(-2)).toBe(3);
    for (const grade of ['S', 'A', 'B', 'C'] as const) expect(buffEffects({ dish: 'onigiri_bite', grade }).healthMax).toBe(1);
    expect(buffEffects({ dish: 'cheese_rind_ramen', grade: 'A' }).healthMax).toBe(0);
    expect(buffEffects(null).healthMax).toBe(0);
    const h = newHealth();
    setHealthMax(h, healthMaxFor(buffEffects({ dish: 'onigiri_bite', grade: 'B' }).healthMax));
    expect(h).toMatchObject({ pips: 4, max: 4 });
    // Four hits to knock out with the buff.
    let ko = false;
    for (let i = 0; i < 4; i++) {
      expect(ko).toBe(false);
      ko = damageHealth(h, 1, 'bite').knockout;
      run(h, HEALTH.invulnerable + 0.05);
    }
    expect(ko).toBe(true);
    // The buff goes (mission over) while hurt: pips are clamped, a hurt bar stays hurt.
    refillHealth(h);
    damageHealth(h, 1, 'bite');
    setHealthMax(h, 3);
    expect(h).toMatchObject({ pips: 3, max: 3 });
    damageHealth(h, 0, 'none');
    run(h, 1);
    damageHealth(h, 2, 'bite');
    setHealthMax(h, 4);
    expect(h).toMatchObject({ pips: 1, max: 4 });
  });
});
