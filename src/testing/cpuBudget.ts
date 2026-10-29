/**
 * Load tolerant speed budgets for unit tests (P2B-108).
 *
 * Wall clock budgets (`performance.now()` around a build) fail when the machine is busy: under a load of 45 to 85 a
 * verify browser and a second vitest run stretched a 30 ms navmesh build past 200 ms and region builds past 30 s.
 * This module measures the work two ways that a busy machine does not stretch:
 *   1. CPU time of this thread (`threadCpuNow`, user + system; the process clock before P4-048), so time spent waiting
 *      for a core is not counted, nor V8's compiler and GC helper threads, whose share swings with load;
 *   2. divided by a calibration loop run right before and right after it, so a slower core (an efficiency core under
 *      load, a clocked down performance core, shared caches) slows the reference by the same factor.
 * The result is in "calibration units" (cu): about 1 cu is the cost of one `calibrate()` loop.
 * Budgets sit about halfway (in ratio) between the most a normal run reads and the least the same work done 3 times
 * reads, so a 3x slowdown fails (`cpuBudget.test.ts` proves it bites, with the median of steady measurements).
 * Budget tests assert through `judgeBudget` (P4-048): a quick reading on the wrong side is measured again carefully
 * (`carefulUnits`) before the test fails, so one unlucky reading under load never fails npm test.
 * Vitest runs each test file in its own forked process (the default `forks` pool), so the CPU time is this test's.
 */
import process from 'node:process';

/** CPU milliseconds (user + system) this process has used so far (every thread: V8's compiler and GC helpers too). */
export function cpuNow(): number {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
}

const threadCpu = (process as { threadCpuUsage?: () => { user: number; system: number } }).threadCpuUsage?.bind(process);

/**
 * CPU milliseconds this thread (the test's own, vitest runs it on the main thread of a forked process) has used so far
 * (P4-043, P4-048). The process clock also counts V8's compiler and GC helper threads, whose share swings with load and
 * with the allocation of whatever ran before; every budget measurement (the calibration loop and the work) uses this
 * clock. Falls back to the process clock where `threadCpuUsage` does not exist.
 */
export function threadCpuNow(): number {
  if (!threadCpu) return cpuNow();
  const u = threadCpu();
  return (u.user + u.system) / 1000;
}

let sink = 0;

/**
 * One reference loop: float maths, small object allocation and array work, like geometry and navmesh builds.
 * About 8 to 12 CPU ms on an M2 Pro performance core. Returns its CPU ms.
 */
export function calibrate(): number {
  const t0 = threadCpuNow();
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
  return threadCpuNow() - t0;
}

/** The median of `n` calibration loops, in CPU ms. */
export function calibrationMs(n = 3): number {
  const xs = Array.from({ length: n }, () => calibrate()).sort((a, b) => a - b);
  return xs[Math.floor(n / 2)] ?? 1;
}

export interface CpuCost {
  /** CPU ms the work used (user + system of this thread, `threadCpuNow`). */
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
  const c0 = threadCpuNow();
  let value!: T;
  for (let i = 0; i < Math.max(1, opts.repeat ?? 1); i++) value = await fn();
  const cpuMs = threadCpuNow() - c0;
  const wallMs = performance.now() - w0;
  return { value, cpuMs, wallMs, ...calibrated(cpuMs, before, calibrationMs()) };
}

/** Sync variant for `beforeAll` blocks that build something synchronously. */
export function measureCpuSync<T>(fn: () => T, opts: { repeat?: number } = {}): CpuCost & { value: T } {
  const before = calibrationMs();
  const w0 = performance.now();
  const c0 = threadCpuNow();
  let value!: T;
  for (let i = 0; i < Math.max(1, opts.repeat ?? 1); i++) value = fn();
  const cpuMs = threadCpuNow() - c0;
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

/**
 * Careful reading (P4-048), the re-measure before a budget check fails: `rounds` interleaved pairs of one calibration
 * loop and one measurement of the work (`repeat` runs), closed by a last calibration, judged as the least work over the
 * least calibration. Noise on the thread clock (a stall, a GC, an efficiency core) only ever adds time, so each least is
 * the cost on a fast core; interleaved, both see the same cores, which a single before/after bracket around a long
 * measurement does not (one side caught a core change: a 3x navmesh read under budget at load 18). Work that is 3x
 * slower reads 3x, so the reading still bites in both directions.
 */
export async function carefulUnits(
  fn: () => unknown,
  opts: { repeat?: number; rounds?: number } = {},
): Promise<{ units: number; workMs: number; calMs: number; detail: string }> {
  const rounds = Math.max(2, opts.rounds ?? 7);
  const repeat = Math.max(1, opts.repeat ?? 1);
  const cals: number[] = [];
  const works: number[] = [];
  for (let r = 0; r < rounds; r++) {
    cals.push(calibrate());
    const c0 = threadCpuNow();
    for (let i = 0; i < repeat; i++) await fn();
    works.push(threadCpuNow() - c0);
  }
  cals.push(calibrate());
  const workMs = Math.min(...works);
  const calMs = Math.max(0.5, Math.min(...cals));
  const units = workMs / calMs;
  const detail = `careful ${units.toFixed(2)} cu (least work ${workMs.toFixed(1)} of ${works.map((w) => w.toFixed(0)).join('/')} ms, least calibration ${calMs.toFixed(2)} of ${cals.map((c) => c.toFixed(1)).join('/')} ms)`;
  return { units, workMs, calMs, detail };
}

/** Which side of a budget a check expects: `under` (the real work, units <= budget) or `over` (a 3x self-test, units > budget). */
export type BudgetSide = 'under' | 'over';

/** True when `units` is on the expected side of `budget`. */
export function onSide(units: number, budget: number, side: BudgetSide): boolean {
  return side === 'under' ? units <= budget : units > budget;
}

/**
 * The budget guard every CPU budget test uses (P4-048): a quick reading (the median of steady measurements, P2B-109) and,
 * only when it lands on the wrong side, a careful re-measure (`carefulUnits`) that decides. A real 3x change reads on the
 * wrong side both ways; a reading that a core change or a load spike moved does not survive the careful one.
 * `quick` passes an already taken quick reading in units (a region test's median over its variants) instead of measuring.
 */
export async function judgeBudget(
  fn: () => unknown,
  budget: number,
  opts: { side?: BudgetSide; repeat?: number; runs?: number; tries?: number; rounds?: number; quick?: { units: number; detail: string } } = {},
): Promise<{ ok: boolean; units: number; detail: string }> {
  const side = opts.side ?? 'under';
  const quick = opts.quick ?? (await medianSteady(fn, { repeat: opts.repeat, runs: opts.runs, tries: opts.tries }));
  const head = `budget ${budget} cu (${side}); quick ${quick.units.toFixed(2)} cu: ${quick.detail}`;
  if (onSide(quick.units, budget, side)) return { ok: true, units: quick.units, detail: head };
  const careful = await carefulUnits(fn, { repeat: opts.repeat, rounds: opts.rounds });
  return { ok: onSide(careful.units, budget, side), units: careful.units, detail: `${head}; ${careful.detail}` };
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
 * old 30 s wall timeout was on an idle machine, but a busy machine does not move it. P4-051 (2026-10-29, load 60 to 230,
 * a second full run alongside): regions.anchors "built links" had grown to 1165 to 1325 cu and was split per region (now at
 * most 133 cu); the costliest test is placeholderMusic "the same seed" at 720 to 910 cu, then the cpuBudget 3x builds at
 * 530 to 700. The watchdog (cpuWatchdog.ts) kills a test that spins past this cap on the process clock (1.1 to 1.25x the
 * thread clock for those tests).
 */
export const TEST_CPU_CAP_UNITS = 2000;
