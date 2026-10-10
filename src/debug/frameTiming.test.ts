import { describe, expect, it } from 'vitest';
import { frameStats, percentile } from './frameTiming';

describe('percentile', () => {
  it('interpolates between the two closest ranks', () => {
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile([10, 20, 30], 50)).toBe(20);
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(hundred, 95)).toBeCloseTo(95.05, 10);
    expect(percentile(hundred, 0)).toBe(1);
    expect(percentile(hundred, 100)).toBe(100);
  });
  it('handles one sample, an empty list and out of range p', () => {
    expect(percentile([7], 95)).toBe(7);
    expect(Number.isNaN(percentile([], 50))).toBe(true);
    expect(percentile([1, 2], 150)).toBe(2);
    expect(percentile([1, 2], -5)).toBe(1);
  });
});

describe('frameStats', () => {
  it('gives p50, p95 and max of unsorted frame times, rounded to 0.01 ms', () => {
    // 95 frames of 5 ms and 5 spikes of 30 ms: p50 stays 5, p95 lands between, max is the spike.
    const xs = [...Array.from({ length: 95 }, () => 5), 30, 30, 30, 30, 30].reverse();
    const s = frameStats(xs);
    expect(s).toEqual({ p50: 5, p95: 6.25, max: 30, n: 100 });
  });
  it('a steady 25 ms busy frame reads 25 ms at every percentile', () => {
    expect(frameStats(Array.from({ length: 300 }, () => 25.004))).toEqual({ p50: 25, p95: 25, max: 25, n: 300 });
  });
  it('ignores non finite and negative values and returns null with no sample', () => {
    expect(frameStats([Number.NaN, -1, Number.POSITIVE_INFINITY])).toBeNull();
    expect(frameStats([])).toBeNull();
    expect(frameStats([2, Number.NaN, 4])).toEqual({ p50: 3, p95: 3.9, max: 4, n: 2 });
  });
});
