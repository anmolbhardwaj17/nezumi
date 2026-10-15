/**
 * Load tolerant speed budgets for unit tests (P2B-108).
 *
 * Wall clock budgets (`performance.now()` around a build) fail when the machine is busy: under a load of 45 to 85 a
 * verify browser and a second vitest run stretched a 30 ms navmesh build past 200 ms and region builds past 30 s.
 * This module measures the work two ways that a busy machine does not stretch:
 *   1. CPU time of this process (`process.cpuUsage`, user + system), so time spent waiting for a core is not counted;
 *   2. divided by a calibration loop run right before and right after it, so a slower core (an efficiency core under
 *      load, a clocked down performance core, shared caches) slows the reference by the same factor.
 * The result is in "calibration units" (cu): about 1 cu is the cost of one `calibrate()` loop.
 * Budgets sit about halfway (in ratio) between the most a normal run reads and the least the same work done 3 times
 * reads, so a 3x slowdown fails (`cpuBudget.test.ts` proves it bites, with the median of steady measurements).
 * Vitest runs each test file in its own forked process (the default `forks` pool), so the CPU time is this test's.
 */
import process from 'node:process';

/** CPU milliseconds (user + system) this process has used so far. */
export function cpuNow(): number {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
}

let sink = 0;

/**
 * One reference loop: float maths, small object allocation and array work, like geometry and navmesh builds.
 * About 8 to 12 CPU ms on an M2 Pro performance core. Returns its CPU ms.
 */
export function calibrate(): number {
  const t0 = cpuNow();
  let acc = 0;
  for (let r = 0; r < 6; r++) {
    const a = new Float64Array(20_000);
    for (let i = 0; i < a.length; i++) a[i] = Math.sin(i * 0.37 + r) * Math.sqrt(i + 1);
    const objs: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < 8_000; i++) objs.push({ x: a[i] ?? 0, y: a[i + 1] ?? 0, z: i });
    objs.sort((p, q) => p.x - q.x);
    const m = new Map<number, number>();
    for (let i = 0; i < 4_000; i++) m.set((i * 2654435761) >>> 20, i);
    for (const o of objs) acc += o.x * o.y - o.z * 1e-6;
    acc += m.size;
  }
  sink = (sink + acc) % 1e9;
  return cpuNow() - t0;
}

/** The median of `n` calibration loops, in CPU ms. */
export function calibrationMs(n = 3): number {
  const xs = Array.from({ length: n }, () => calibrate()).sort((a, b) => a - b);
  return xs[Math.floor(n / 2)] ?? 1;
}

export interface CpuCost {
  /** CPU ms the work used (user + system of this process). */
  cpuMs: number;
  /** CPU ms of one calibration loop measured right around the work (the mean of the before and after medians). */
  calMs: number;
  /** cpuMs / calMs: the work's cost in calibration units, about the same on a busy machine as on an idle one. */
  units: number;
  /**
   * The slower of the before and after calibration medians over the faster one: 1 when the core speed held through the
   * measurement. Over `STEADY_DRIFT` the units are not trustworthy (P2B-109: one side on a slow core read 0.5x).
   */
  drift: number;
  /** Wall ms, for messages only: never compare it to a budget. */
  wallMs: number;
}

function calibrated(cpuMs: number, before: number, after: number): { calMs: number; units: number; drift: number } {
  const calMs = Math.max(0.5, (before + after) / 2);
  const drift = Math.max(before, after) / Math.max(0.01, Math.min(before, after));
  return { calMs, units: cpuMs / calMs, drift };
}

/** Measures `fn` (sync or async) in CPU time and calibration units. `repeat` runs it that many times in one measurement. */
export async function measureCpu<T>(fn: () => T | Promise<T>, opts: { repeat?: number } = {}): Promise<CpuCost & { value: T }> {
  const before = calibrationMs();
  const w0 = performance.now();
  const c0 = cpuNow();
  let value!: T;
  for (let i = 0; i < Math.max(1, opts.repeat ?? 1); i++) value = await fn();
  const cpuMs = cpuNow() - c0;
  const wallMs = performance.now() - w0;
  return { value, cpuMs, wallMs, ...calibrated(cpuMs, before, calibrationMs()) };
}

/** Sync variant for `beforeAll` blocks that build something synchronously. */
export function measureCpuSync<T>(fn: () => T, opts: { repeat?: number } = {}): CpuCost & { value: T } {
  const before = calibrationMs();
  const w0 = performance.now();
  const c0 = cpuNow();
  let value!: T;
  for (let i = 0; i < Math.max(1, opts.repeat ?? 1); i++) value = fn();
  const cpuMs = cpuNow() - c0;
  const wallMs = performance.now() - w0;
  return { value, cpuMs, wallMs, ...calibrated(cpuMs, before, calibrationMs()) };
}

/**
 * The most the before and after calibrations may differ for a measurement to count as steady (P2B-109). Measured at a
 * load of 5 to 11 and beside `flakecheck --load 4`: steady measurements stayed within 0.9x to 1.15x of the median, while
 * a drift of 1.4 to 2.9 (the process moved between performance and efficiency cores) read as low as 0.5x.
 */
export const STEADY_DRIFT = 1.25;

/**
 * Measures pure work (no side effects that matter, since it may run again) until the calibration held steady, up to
 * `tries` times, and returns the steadiest measurement.
 */
export async function measureSteady(fn: () => unknown, opts: { repeat?: number; tries?: number } = {}): Promise<CpuCost> {
  let best: CpuCost | undefined;
  for (let t = 0; t < Math.max(1, opts.tries ?? 3); t++) {
    const { value: _v, ...c } = await measureCpu(fn, { repeat: opts.repeat });
    if (!best || c.drift < best.drift) best = c;
    if (c.drift <= STEADY_DRIFT) break;
  }
  return best as CpuCost;
}

/**
 * The median of `runs` steady measurements of pure work (P2B-109): the robust reading the budget guards use. A single
 * measurement can still read low or high when the core changes mid work. Beside `flakecheck --load 4`, 10 medians each of
 * the navmesh and three region builds stayed within 0.8x to 1.15x of their median, and 3x over 1x read 2.3 to 3.6.
 */
export async function medianSteady(
  fn: () => unknown,
  opts: { repeat?: number; runs?: number; tries?: number } = {},
): Promise<{ units: number; costs: CpuCost[]; detail: string }> {
  const costs: CpuCost[] = [];
  for (let r = 0; r < Math.max(1, opts.runs ?? 3); r++) costs.push(await measureSteady(fn, opts));
  const detail = costs.map((c) => `${c.units.toFixed(1)} cu (drift ${c.drift.toFixed(2)})`).join(', ');
  return { units: median(costs.map((c) => c.units)), costs, detail };
}

/** A one line description of a cost against its budget, for `expect(..., message)`. */
export function describeCost(what: string, c: CpuCost, budgetUnits: number): string {
  return `${what}: ${c.units.toFixed(2)} cu of ${budgetUnits} (cpu ${c.cpuMs.toFixed(0)} ms, calibration ${c.calMs.toFixed(1)} ms, drift ${c.drift.toFixed(2)}, wall ${c.wallMs.toFixed(0)} ms)`;
}

/** True when the cost is within its budget. Tests assert `expect(withinBudget(c, B), describeCost(...)).toBe(true)`. */
export function withinBudget(c: CpuCost, budgetUnits: number): boolean {
  return c.units <= budgetUnits;
}

/** The median of a list (0 for an empty one). */
export function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/**
 * Per test CPU cap (cpuCap.setup.ts), in calibration units. Measured with NEZUMI_TEST_CPU_REPORT (2026-10-15, 2057
 * tests): the costliest test (regions.anchors "built links", every region built) is 440 cu alone and 470 to 620 with
 * three suites side by side at a load of 100; the 20th costliest is 120 to 180. 2000 is about 4x the worst, like the
 * old 30 s wall timeout was on an idle machine, but a busy machine does not move it.
 */
export const TEST_CPU_CAP_UNITS = 2000;
