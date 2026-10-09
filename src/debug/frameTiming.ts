// Frame time statistics for the perf probe (P2-118). Pure: no DOM, no WebGL.
// Frame time in ms says how much headroom a scene has; fps at the 60 Hz display cap does not.

/** p50, p95 and max of a set of frame times (ms), rounded to 0.01 ms; n is the sample count. */
export interface FrameStats {
  p50: number;
  p95: number;
  max: number;
  n: number;
}

/**
 * Percentile of ascending sorted values, linear between the two closest ranks (the common "type 7" estimator:
 * p50 of [1, 2, 3, 4] is 2.5, p95 of 1..100 is 95.05). p is 0 to 100. An empty list gives NaN.
 */
export function percentile(sorted: readonly number[], p: number): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  if (n === 1) return sorted[0] as number;
  const q = Math.min(100, Math.max(0, p)) / 100;
  const pos = q * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(n - 1, lo + 1);
  const a = sorted[lo] as number;
  const b = sorted[hi] as number;
  return a + (b - a) * (pos - lo);
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Summarize frame times (any order; non finite and negative values are ignored). Null when there is no sample. */
export function frameStats(samples: readonly number[]): FrameStats | null {
  const xs = samples.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (!xs.length) return null;
  return { p50: r2(percentile(xs, 50)), p95: r2(percentile(xs, 95)), max: r2(xs[xs.length - 1] as number), n: xs.length };
}
