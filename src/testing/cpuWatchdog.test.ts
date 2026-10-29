import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WATCHDOG, watchdogLimitMs } from './cpuWatchdog';
import { TEST_CPU_CAP_UNITS } from './cpuBudget';

const MODULE = fileURLToPath(new URL('./cpuWatchdog.ts', import.meta.url));

/** Runs `body` in a fresh node process with the watchdog started as `w`; resolves its exit signal, code and stderr. */
function child(body: string): Promise<{ code: number | null; signal: string | null; err: string }> {
  const src = `const { startWatchdog } = await import(${JSON.stringify(MODULE)}); const w = startWatchdog(); ${body}`;
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', src], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d: Buffer) => (err += d.toString()));
    const kill = setTimeout(() => p.kill('SIGKILL'), 60_000);
    p.on('error', reject);
    p.on('exit', (code, signal) => {
      clearTimeout(kill);
      resolve({ code, signal, err });
    });
  });
}

describe('cpu watchdog (P4-051)', () => {
  it('a test may use the cap; hooks four times it', () => {
    expect(watchdogLimitMs(TEST_CPU_CAP_UNITS, 11)).toBe(TEST_CPU_CAP_UNITS * 11);
    expect(watchdogLimitMs(TEST_CPU_CAP_UNITS, 11, true)).toBe(TEST_CPU_CAP_UNITS * 11 * WATCHDOG.hookFactor);
  });

  it('kills a process that spins past its limit, and says which test', async () => {
    const r = await child(`w.arm('a spinning test', 300); let x = 0; for (;;) x = (x + 1) % 7;`);
    expect(r.signal).toBe('SIGKILL');
    expect(r.err).toContain('[cpu watchdog] a spinning test');
  });

  it('leaves alone a process that finished its work under the limit, then disarmed', async () => {
    const r = await child(
      `w.arm('a short test', 400); let x = 0; const t = Date.now(); while (Date.now() - t < 100) x++; w.disarm();` +
        ` await new Promise((r) => setTimeout(r, 2 * ${WATCHDOG.pollMs})); w.stop(); process.exitCode = 0;`,
    );
    expect(r.signal).toBeNull();
    expect(r.code, r.err).toBe(0);
    expect(r.err).toBe('');
  });
});
