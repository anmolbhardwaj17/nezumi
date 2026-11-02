import { describe, expect, it } from 'vitest';
import { BAKE_JUDGE_DEFAULTS, judgeBake, judgeText, pairedDiffs, quantile, repOrder } from './bakejudge.mjs';

describe('bake A/B judging (P5-087)', () => {
  it('quantiles interpolate between sorted values and skip non numbers', () => {
    expect(quantile([3, 1, 2], 0.5)).toBe(2);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, null, NaN, 3], 0.5)).toBe(2);
    expect(quantile([], 0.5)).toBeNull();
  });

  it('pairs by index and drops a pair with a missing side', () => {
    expect(pairedDiffs([1.2, 1.3, null, 1.1], [1.0, 1.0, 1.0, 1.0]).map((x) => +x.toFixed(3))).toEqual([0.2, 0.3, 0.1]);
    expect(pairedDiffs([1], [])).toEqual([]);
  });

  it('turns the order every rep so a slow drift cancels', () => {
    expect(repOrder(['on', 'off'], 0)).toEqual(['on', 'off']);
    expect(repOrder(['on', 'off'], 1)).toEqual(['off', 'on']);
    expect(repOrder(['on', 'geometry_only', 'off'], 3)).toEqual(['off', 'geometry_only', 'on']);
  });

  it('judges the cap on the median of the paired differences', () => {
    const ok = judgeBake([0.15, 0.17, 0.16, 0.14, 0.4], 0.2, [2, 2.5]);
    expect(ok.verdict).toBe('OK');
    expect(ok.median).toBe(0.16);
    expect(ok.spread).toBe(0.02);
    expect(ok.lo).toBe(0.14);
    expect(ok.hi).toBe(0.4);
    const over = judgeBake([0.21, 0.22, 0.2, 0.23, 0.22], 0.2, [3]);
    expect(over.verdict).toBe('OVER');
    expect(over.median).toBe(0.22);
  });

  it('is NOISY on a high load, a wide spread or too few pairs, whatever the median says', () => {
    const load = judgeBake([0.1, 0.1, 0.1], 0.2, [3, 7.5], { maxLoad: 4 });
    expect(load.verdict).toBe('NOISY');
    expect(load.why).toMatch(/load 7.5 over 4/);
    // P5-081: pachinko High at load 2 to 45 read -1.6 to +0.7 ms.
    const wide = judgeBake([-1.6, 0.7, 0.1, -0.4, 0.3], 0.2, [2]);
    expect(wide.verdict).toBe('NOISY');
    expect(wide.why).toMatch(/spread .* over 0.04/);
    const few = judgeBake([0.1, 0.12], 0.2, [1]);
    expect(few.verdict).toBe('NOISY');
    expect(few.why).toMatch(/2 paired samples \(need 3\)/);
    expect(BAKE_JUDGE_DEFAULTS.minReps).toBeGreaterThanOrEqual(3);
  });

  it('prints NOISY instead of a pass or a fail', () => {
    const t = judgeText('high', judgeBake([0.1, 0.5, 0.9], 0.2, [9]));
    expect(t).toMatch(/^high: NOISY \(/);
    expect(t).toMatch(/not judged against the cap 0.2/);
    expect(t).not.toMatch(/OK under|OVER the cap/);
    expect(judgeText('medium', judgeBake([0.1, 0.11, 0.12], 0.2, [1]))).toMatch(/^medium: bake costs 0.11 ms, OK under the cap 0.2/);
  });
});
