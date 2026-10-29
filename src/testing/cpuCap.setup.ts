/**
 * Per test CPU cap (P2B-108), loaded for every test file through `test.setupFiles` in vite.config.ts.
 *
 * The vitest timeout is wall time, so on a busy machine it only catches hangs (it is set high). This cap is the load
 * tolerant guard against a test that became really slow: it counts the CPU time each test uses, in calibration units
 * (src/testing/cpuBudget.ts), and fails a test over `TEST_CPU_CAP_UNITS`. The file is calibrated once before its first
 * test and the cap is far above the slowest test (see the constant), so a core change mid file never trips it.
 * Since P4-048 both the test and the calibration are timed on this thread's clock (`threadCpuNow`).
 * NEZUMI_TEST_CPU_REPORT=<file> appends "units cpuMs file > test processCpuMs" per test, tab separated (to set the cap
 * from data; the process clock is what the watchdog reads).
 * P4-051: the cap is read after a test ends, so a test that never ends (a synchronous endless loop, which also blocks the
 * wall timeout's timer) is caught by the watchdog thread (`cpuWatchdog.ts`): it kills the test process once the test has
 * used the cap's CPU (the file's hooks: 4x). The wall timeouts in vite.config.ts are only for tests that wait for ever.
 */
import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { calibrationMs, cpuNow, threadCpuNow, TEST_CPU_CAP_UNITS } from './cpuBudget';
import { startWatchdog, watchdogLimitMs } from './cpuWatchdog';

// A file's vi.setConfig must never carry over to the next file that runs in the same worker (P2B-108: files that set a
// 30 s timeout made other files' heavy builds time out at 30 s under load). Each file starts from vite.config.ts.
vi.resetConfig();

let cal = 10;
let calibrated = false;
let c0 = 0;
let p0 = 0;
const report = process.env['NEZUMI_TEST_CPU_REPORT'];

// P4-051: armed at all times: hook mode (the file's imports and hooks) outside tests, test mode while a test runs. Until the
// file is calibrated, hook mode assumes a slow core (25 ms a calibration loop).
const watchdog = startWatchdog();
const armHooks = (what: string): void => watchdog?.arm(what, watchdogLimitMs(TEST_CPU_CAP_UNITS, calibrated ? cal : 25, true));
armHooks('a test file loading');

beforeAll(() => {
  cal = Math.max(0.5, calibrationMs(3));
  calibrated = true;
  armHooks('the test file (beforeAll hooks)');
});

beforeEach((ctx) => {
  watchdog?.arm(`${ctx.task.file?.name ?? '?'} > ${ctx.task.name}`, watchdogLimitMs(TEST_CPU_CAP_UNITS, cal));
  c0 = threadCpuNow();
  p0 = cpuNow();
});

afterEach((ctx) => {
  const cpuMs = threadCpuNow() - c0;
  armHooks(`${ctx.task.file?.name ?? '?'} (hooks after ${ctx.task.name})`);
  const units = cpuMs / cal;
  const name = `${ctx.task.file?.name ?? '?'} > ${ctx.task.name}`;
  if (report) fs.appendFileSync(report, `${units.toFixed(1)}\t${cpuMs.toFixed(0)}\t${name}\t${(cpuNow() - p0).toFixed(0)}\n`);
  if (units > TEST_CPU_CAP_UNITS) {
    throw new Error(`test used ${units.toFixed(0)} calibration units of CPU (cap ${TEST_CPU_CAP_UNITS}; ${cpuMs.toFixed(0)} ms, calibration ${cal.toFixed(1)} ms): it became much slower`);
  }
});

afterAll(() => {
  watchdog?.stop();
});
