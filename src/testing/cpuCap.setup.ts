/**
 * Per test CPU cap (P2B-108), loaded for every test file through `test.setupFiles` in vite.config.ts.
 *
 * The vitest timeout is wall time, so on a busy machine it only catches hangs (it is set high). This cap is the load
 * tolerant guard against a test that became really slow: it counts the CPU time each test uses, in calibration units
 * (src/testing/cpuBudget.ts), and fails a test over `TEST_CPU_CAP_UNITS`. The file is calibrated once before its first
 * test and the cap is far above the slowest test (see the constant), so a core change mid file never trips it.
 * Since P4-048 both the test and the calibration are timed on this thread's clock (`threadCpuNow`).
 * NEZUMI_TEST_CPU_REPORT=<file> appends "units cpuMs file > test" per test (to set the cap from data).
 */
import fs from 'node:fs';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { calibrationMs, threadCpuNow, TEST_CPU_CAP_UNITS } from './cpuBudget';

// A file's vi.setConfig must never carry over to the next file that runs in the same worker (P2B-108: files that set a
// 30 s timeout made other files' heavy builds time out at 30 s under load). Each file starts from vite.config.ts.
vi.resetConfig();

let cal = 10;
let c0 = 0;
const report = process.env['NEZUMI_TEST_CPU_REPORT'];

beforeAll(() => {
  cal = Math.max(0.5, calibrationMs(3));
});

beforeEach(() => {
  c0 = threadCpuNow();
});

afterEach((ctx) => {
  const cpuMs = threadCpuNow() - c0;
  const units = cpuMs / cal;
  const name = `${ctx.task.file?.name ?? '?'} > ${ctx.task.name}`;
  if (report) fs.appendFileSync(report, `${units.toFixed(1)}\t${cpuMs.toFixed(0)}\t${name}\n`);
  if (units > TEST_CPU_CAP_UNITS) {
    throw new Error(`test used ${units.toFixed(0)} calibration units of CPU (cap ${TEST_CPU_CAP_UNITS}; ${cpuMs.toFixed(0)} ms, calibration ${cal.toFixed(1)} ms): it became much slower`);
  }
});
