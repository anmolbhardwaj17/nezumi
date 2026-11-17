// P7-340: the per scenario wall clock watchdog (scenariowatch.mjs). The limit rule on plain numbers, and the watchdog on a
// fake clock: a scenario that hangs in a step with no guard of its own fails inside its limit with that step named, one
// that is still inside its script's own guard runs on, and one that settles first is untouched.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WALL, PHASE_MS, baseLimit, deadline, enter, newWatch, runWithWatchdog, stepInnerMs, stepLabel, within } from './scenariowatch.mjs';

describe('limits', () => {
  it('base: 3 x the usual time, a floor, and the scenarios.json override', () => {
    expect(baseLimit({}, 106000).ms).toBe(318000);
    expect(baseLimit({}, 106000).why).toMatch(/3 x its usual 106 s/);
    expect(baseLimit({}, 20000).ms).toBe(WALL.floorMs);
    expect(baseLimit({}, 0).why).toMatch(/no usual time yet/);
    expect(baseLimit({ wallTimeoutMs: 45000 }, 106000)).toEqual({ ms: 45000, why: 'wallTimeoutMs 45 s' });
  });
  it('a step gets its own guard time: a script its budget x slowCap, a waitFor 3 x its budget', () => {
    expect(stepInnerMs({ script: 'a.js', timeout: 300000 })).toBe(930000);
    expect(stepInnerMs({ script: 'a.js', timeout: 100000, slowCap: 2 })).toBe(230000);
    expect(stepInnerMs({ waitFor: 'x', timeout: 10000 })).toBe(35000);
    expect(stepInnerMs({ call: 'loadRegion', timeout: 30000, wait: 500 })).toBe(30500);
    expect(stepInnerMs({ settle: 1.5 })).toBe(68000);
    expect(stepInnerMs({ wait: 500 })).toBe(60500);
    expect(stepLabel({ script: 'harness/verify/scripts/harbor_routes.js' })).toBe('script harbor_routes.js');
    expect(stepLabel({ settle: 1.5 })).toBe('settle 1.5');
  });
  it('deadline: the base, or the running step from its start plus the grace, whichever is later, under the hard cap', () => {
    const w = newWatch('s', 0);
    enter(w, { step: { settle: 1.5 }, index: 3 }, 10000);
    expect(deadline(w, 318000)).toBe(318000); // inside the base
    enter(w, { step: { script: 'a.js', timeout: 300000 }, index: 5 }, 20000);
    expect(deadline(w, 318000)).toBe(20000 + 930000 + WALL.graceMs); // the script's own guard runs on
    enter(w, 'checks', 330000);
    expect(deadline(w, 318000)).toBe(330000 + PHASE_MS.checks + WALL.graceMs); // a hang after the script: cut after the grace
    enter(w, { step: { script: 'a.js', timeout: 7200000 }, index: 6 }, 400000);
    expect(deadline(w, 318000)).toBe(WALL.hardCapMs);
  });
});

describe('runWithWatchdog (fake clock)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });
  const o = { ...WALL, floorMs: 1000, graceMs: 500, tickMs: 50 };
  async function drive(p, maxMs = 60000) {
    let done = false;
    const out = Promise.resolve(p).finally(() => { done = true; });
    for (let t = 0; !done && t < maxMs; t += 50) await vi.advanceTimersByTimeAsync(50);
    if (!done) throw new Error('still pending');
    return out;
  }

  it('a scenario frozen in a step with no guard fails inside its limit, naming the step, and is abandoned', async () => {
    let watchSeen = null;
    const run = async (watch) => {
      watchSeen = watch;
      enter(watch, { step: { wait: 100 }, index: 0 });
      await new Promise((r) => setTimeout(r, 100));
      enter(watch, { step: { eval: 'x', timeout: 2000 }, index: 1 });
      await new Promise(() => {}); // the page never answers again
    };
    const t0 = Date.now();
    const r = await drive(runWithWatchdog(run, { name: 'hang', baseMs: 1000, baseWhy: 'test', o }));
    expect(r.timedOut).toBe(true);
    expect(r.why).toMatch(/wall clock timeout after/);
    expect(r.why).toMatch(/step 2 \(eval x\)/);
    // limit: the eval step started at ~100 ms, its guard 2000 ms + 500 ms grace
    expect(r.limitMs).toBeGreaterThanOrEqual(2600);
    expect(Date.now() - t0).toBeLessThanOrEqual(2600 + o.tickMs);
    expect(watchSeen.abandoned).toBe(true);
  });

  it('a script still inside its own guard runs on past the base, and a run that settles is untouched', async () => {
    const run = async (watch) => {
      enter(watch, { step: { script: 'a.js', timeout: 1000 }, index: 0 }); // own guard 3000 + 30000 ms
      await new Promise((r) => setTimeout(r, 5000));
      return { res: { ok: true } };
    };
    const r = await drive(runWithWatchdog(run, { name: 'slow', baseMs: 1000, o }));
    expect(r).toEqual({ timedOut: false, value: { res: { ok: true } } });
  });

  it('a run that throws hands the error back', async () => {
    const r = await drive(runWithWatchdog(async () => { throw new Error('boom'); }, { name: 'x', baseMs: 1000, o }));
    expect(r.timedOut).toBe(false);
    expect(String(r.error)).toMatch(/boom/);
  });

  it('within: a call that never answers gives the fallback after its time', async () => {
    const r = drive(within(300, () => new Promise(() => {}), 'late'));
    expect(await r).toBe('late');
    expect(await drive(within(300, async () => 'ok', 'late'))).toBe('ok');
    expect(await drive(within(300, async () => { throw new Error('x'); }, 'fell'))).toBe('fell');
  });
});
