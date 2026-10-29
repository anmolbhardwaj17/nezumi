/**
 * CPU watchdog for unit tests (P4-051), started by `cpuCap.setup.ts` in every test file.
 *
 * The per test CPU cap is checked in `afterEach`, and the vitest timeout is a timer on the same thread: neither runs while a
 * test spins in a synchronous endless loop, so such a test hung the run for ever. The watchdog is a worker thread that reads
 * the process CPU clock (`process.cpuUsage`, every thread of this forked test process) every `pollMs`. The setup arms it
 * with a CPU limit at each test's start (and for the file's hooks), and when the process has used more than the limit since
 * then without the test ending, it prints which test and kills the test process: the file fails, the run goes on.
 * A test's limit is the cap itself on the process clock, which also counts V8's compiler and GC threads: it reads at or
 * above the thread clock the cap uses, so a spinning test dies within the cap. The costliest real test is about a third of
 * the cap (cpuBudget.ts `TEST_CPU_CAP_UNITS`), so the extra threads never bring a real test near it.
 */
import { Worker } from 'node:worker_threads';

export const WATCHDOG = {
  /** A test's limit: the CPU cap in ms (cap units x calibration) times this. */
  testFactor: 1,
  /** The file's hooks (beforeAll builds, afterAll) get this many times the test limit. */
  hookFactor: 4,
  /** How often the worker reads the clock (ms). */
  pollMs: 250,
} as const;

/** The CPU ms limit for a test (or, `hook`, for hook time) given the cap in calibration units and the file's calibration. */
export function watchdogLimitMs(capUnits: number, calMs: number, hook = false): number {
  return capUnits * calMs * WATCHDOG.testFactor * (hook ? WATCHDOG.hookFactor : 1);
}

export interface Watchdog {
  /** Starts counting from now: the process may use `limitMs` of CPU before `disarm`. */
  arm(name: string, limitMs: number): void;
  disarm(): void;
  /** Ends the watchdog thread (the file is done; a reused test process starts its own for the next file). */
  stop(): void;
}

const NAME_BYTES = 512;

// CommonJS worker body (eval). Shared slots: [0] armed (0 or 1), [1] process CPU ms at arming, [2] limit ms.
const BODY = `
const { workerData } = require('node:worker_threads');
const fs = require('node:fs');
const s = new Float64Array(workerData.slots);
const nameBuf = new Uint8Array(workerData.name);
setInterval(() => {
  if (s[0] !== 1) return;
  const u = process.cpuUsage();
  const used = (u.user + u.system) / 1000 - s[1];
  if (used <= s[2]) return;
  let end = nameBuf.indexOf(0);
  if (end < 0) end = nameBuf.length;
  const name = Buffer.from(nameBuf.subarray(0, end)).toString('utf8');
  fs.writeSync(2, '\\n[cpu watchdog] ' + name + ': ' + Math.round(used) + ' ms of CPU and still running (limit ' + Math.round(s[2]) +
    ' ms): an endless loop? Killing the test process (pid ' + process.pid + ').\\n');
  process.kill(process.pid, 'SIGKILL');
}, workerData.pollMs);
`;

const procCpuMs = (): number => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};

/** Starts the watchdog thread for this test process (null when a worker cannot start). */
export function startWatchdog(): Watchdog | null {
  const slots = new SharedArrayBuffer(8 * 3);
  const name = new SharedArrayBuffer(NAME_BYTES);
  const s = new Float64Array(slots);
  const nameView = new Uint8Array(name);
  let w: Worker;
  try {
    // execArgv []: the body is CommonJS whatever flags the test process has (--input-type=module made it ESM).
    w = new Worker(BODY, { eval: true, execArgv: [], workerData: { slots, name, pollMs: WATCHDOG.pollMs } });
    w.unref();
  } catch {
    return null;
  }
  const enc = new TextEncoder();
  return {
    arm(label: string, limitMs: number): void {
      s[0] = 0;
      nameView.fill(0);
      nameView.set(enc.encode(label).subarray(0, NAME_BYTES - 1));
      s[2] = limitMs;
      s[1] = procCpuMs();
      s[0] = 1;
    },
    disarm(): void {
      s[0] = 0;
    },
    stop(): void {
      s[0] = 0;
      void w.terminate();
    },
  };
}
