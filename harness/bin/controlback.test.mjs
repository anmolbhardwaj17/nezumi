// P4-052: the load safe "control back within 2 s" rule of the verify scripts' sim helpers (harness/verify/scripts/lib/sim.js,
// S.controlBack), run here on made up caught flow records (src/ui/retryFlow.ts RetryRecord) with a fake page.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const lib = fs.readFileSync(path.join(ROOT, 'harness', 'verify', 'scripts', 'lib', 'sim.js'), 'utf8').replace(/^(\/\/.*\n)+/, '');

/** The helpers as browser.mjs installs them, on a fake window whose harness reports `host` as the machine load. */
function sim(host, live) {
  const debug = live ? { ui: () => ({ retry: { last: live } }) } : {};
  const window = { __nezumi: { debug }, __hostLoad: host ? async () => host : undefined };
  return new Function('window', `return ${lib}`)(window);
}

/** A caught flow record: hold, fade (wall and its own clock), reload and the gap to the first frame with control. */
function rec({ hold = 353, fadeWall = 495, fadeClock = 450, load = 360, frame = 1 } = {}) {
  const startAt = 1000;
  const fadeStartAt = startAt + hold;
  const fadeEndAt = fadeStartAt + fadeWall;
  const loadStartAt = fadeEndAt;
  const loadEndAt = loadStartAt + load;
  const controlFrameAt = loadEndAt + frame;
  return { startAt, fadeStartAt, fadeEndAt, loadStartAt, loadEndAt, unmutedAt: loadEndAt, controlFrameAt, heldMs: 0, toControlMs: controlFrameAt - startAt, fadeMs: fadeWall, fadeClockMs: fadeClock, loadMs: load };
}

const QUIET = { avg1: 4.5, cores: 12, perCore: 0.38, loaded: false };
const LOADED = { avg1: 40, cores: 12, perCore: 3.33, loaded: true };

describe('S.controlBack (P4-052)', () => {
  it('passes a normal flow on the measured time', async () => {
    const r = await sim(QUIET).controlBack(rec());
    expect(r.ok).toBe(true);
    expect(r.how).toBe('measured');
    expect(r.parts.loadMs).toBe(360);
  });

  it('judges the fade on its own clock when only its wall time stretched', async () => {
    const r = await sim(QUIET).controlBack(rec({ fadeWall: 1300, load: 700 }));
    expect(r.ok).toBe(true);
    expect(r.how).toMatch(/fade wall stretched/);
  });

  it('does not judge a slow reload on a loaded machine (sweep 629d278a: 2235 ms at a load of 40)', async () => {
    const r = await sim(LOADED).controlBack(rec({ load: 1386 }));
    expect(r.ok).toBe(true);
    expect(r.how).toMatch(/^not judged: machine loaded/);
  });

  it('P5-043: judges a slow reload on a loaded machine by its CPU reading (the P5-040 rule)', async () => {
    const ok = await sim(LOADED).controlBack({ ...rec({ load: 1386 }), loadCpuMs: 700 });
    expect(ok.ok).toBe(true);
    expect(ok.how).toMatch(/^CPU rule: machine loaded/);
    // A real stall (reloadstall=2500: 2.5 s of main thread work) fails even on a loaded machine.
    const stall = await sim(LOADED).controlBack({ ...rec({ load: 2700 }), loadCpuMs: 2600 });
    expect(stall.ok).toBe(false);
    expect(stall.reason).toMatch(/the flow's own work: hold 353 ms \+ fade 450 ms on its own clock \+ reload CPU 2600 ms/);
  });

  it('P5-043: waits for a pending CPU reading on the live record', async () => {
    const r0 = { ...rec({ load: 1386 }), loadCpuMs: null };
    const r = await sim(LOADED, { ...r0, loadCpuMs: 2400 }).controlBack(r0);
    expect(r.ok).toBe(false);
    expect(r.parts.loadCpuMs).toBe(2400);
  });

  it('fails the same slow reload on a quiet machine, and when the load is unknown', async () => {
    for (const host of [QUIET, null]) {
      const r = await sim(host).controlBack(rec({ load: 1386 }));
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/^control came back 2235 ms after the catch \(over 2 s/);
    }
  });

  it('fails a slow fade (its own clock) and a reload past twice the budget on any machine', async () => {
    for (const host of [QUIET, LOADED]) {
      expect((await sim(host).controlBack(rec({ fadeWall: 1530, fadeClock: 1500 }))).ok).toBe(false);
      expect((await sim(host).controlBack(rec({ load: 3300 }))).ok).toBe(false);
    }
  });
});
