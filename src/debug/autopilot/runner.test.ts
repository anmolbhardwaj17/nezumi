import { describe, expect, it } from 'vitest';
import type { MissionFacts } from '../../missions/runtime/mission';
import { face, goto, hideUntil, interact, retry, wait, waitUntil } from './steps';
import { Pilot, type PilotDeps } from './runner';
import { makeSafeDebug } from './index';
import type { AutopilotDebug, Solution } from './types';
import type { NezumiApi } from '../api';

/** A tiny fake game: the rat walks along the move axis at 0.5 m/s, the camera looks along +z. */
function fakeGame(opts: { anchors: Record<string, [number, number, number]>; completeAt?: [number, number]; hideSpot?: { id: string; at: [number, number] } }) {
  let t = 0;
  const pos: [number, number, number] = [0, 0, 0];
  let yaw = 0;
  const held: Record<string, unknown> = {};
  const calls: string[] = [];
  let status: MissionFacts['status'] = 'running';
  let focus: string | null = null;
  let hidden = false;
  let hideEnters = 0;
  const dbg: AutopilotDebug = {
    input: (a, v) => {
      calls.push(`${a}=${JSON.stringify(v)}`);
      // The fake game's hide verb: interact tucks in next to the spot and comes out again (what the real game does).
      if (a === 'interact' && v === true && held[a] !== true) {
        if (hidden) hidden = false;
        else if (focus?.startsWith('hide:')) {
          hidden = true;
          hideEnters++;
        }
      }
      held[a] = v;
    },
    state: () => ({ scene: 'test', mission: 'X', region: 'r', fps: 60, player: { pos: [...pos], hidden, detected: false, mode: 'ground', focus } }),
    events: () => [],
    region: (cmd, args) => (cmd === 'cameraYaw' ? yaw : cmd === 'aiState' ? [] : (opts.anchors[(args as { name: string }).name] ?? null)),
    mission: () => ({ id: 'X', title: 'X', status, objective: { id: 'o', text: '', type: 'reach', region: null }, active: [], done: [], counts: { done: 0, total: 1 }, elapsed: t, detections: 2, timesCaught: 0, retries: 0, lastFail: null, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }),
    timeScale: () => undefined,
    startMission: async () => undefined,
  };
  const deps: PilotDeps = {
    wall: () => t * 1000,
    sleep: async (ms) => {
      const dt = ms / 1000;
      t += dt;
      const lk = held['look'] as [number, number] | undefined;
      if (lk) yaw -= lk[0] * dt; // in this fake game a positive look input turns the camera the other way
      const mv = held['move'] as [number, number] | undefined;
      if (mv) {
        pos[0] -= mv[0] * 0.5 * dt; // right is -x at yaw 0
        pos[2] += mv[1] * 0.5 * dt;
      }
      if (opts.hideSpot && !hidden) focus = Math.hypot(pos[0] - opts.hideSpot.at[0], pos[2] - opts.hideSpot.at[1]) < 0.25 ? `hide:${opts.hideSpot.id}` : null;
      if (opts.completeAt && Math.hypot(pos[0] - opts.completeAt[0], pos[2] - opts.completeAt[1]) < 0.25) status = 'complete';
    },
  };
  return { dbg, deps, pos, calls, hidden: () => hidden, hideEnters: () => hideEnters, yaw: () => yaw, setFocus: (f: string | null) => (focus = f), status: () => status };
}

describe('Pilot', () => {
  it('walks waypoints to an anchor with input only and reports detections', async () => {
    const g = fakeGame({ anchors: { goal: [1, 0, 1] }, completeAt: [1, 1] });
    const sol: Solution = { steps: [goto('goal', { via: [[1, 0]] })] };
    const r = await new Pilot(g.dbg, { timeoutMs: 120000 }, g.deps).run('X', sol);
    expect(r.ok).toBe(true);
    expect(r.detections).toBe(2);
    expect(g.pos[0]).toBeCloseTo(1, 0);
    expect(g.calls.some((c) => c.startsWith('move='))).toBe(true);
    expect(g.calls.every((c) => /^(move|look|sneak|sprint|jump|interact|gnaw|squeak|crouch|gadget|dodge)=/.test(c))).toBe(true);
  });

  it('fails with a readable reason for an unknown anchor, and releases every input', async () => {
    const g = fakeGame({ anchors: {} });
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [goto('nowhere')] });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('unknown anchor nowhere');
    expect(g.calls.at(-1)).toBe('move=[0,0]');
  });

  it('fails when the mission does not complete after the script', async () => {
    const g = fakeGame({ anchors: { a: [0.3, 0, 0] } });
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [goto('a')] });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('complete');
  });

  it('times out a waitUntil that never holds and an interact that never gets focus', async () => {
    const g = fakeGame({ anchors: {} });
    const a = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [waitUntil('never', () => false, { timeout: 1 })] });
    expect(a.reason).toContain('timed out waiting for never');
    const b = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [interact({ focus: 'x', timeout: 1 })] });
    expect(b.reason).toContain('focus x');
  });
});

describe('Pilot interact creep and sim taps (P2-090)', () => {
  /** Focus `f` only within `r` m of `at` (a talk spot the rat skidded past and now faces away from). */
  const withFocus = (g: ReturnType<typeof fakeGame>, at: [number, number], r: number): void => {
    const orig = g.deps.sleep;
    g.deps.sleep = async (ms) => {
      await orig(ms);
      g.setFocus(Math.hypot(g.pos[0] - at[0], g.pos[2] - at[1]) < r ? 'f' : null);
    };
  };

  it('creeps back toward the last goto spot until the prompt shows, then presses interact', async () => {
    const g = fakeGame({ anchors: { spot: [0, 0, 0.3] } });
    withFocus(g, [0, 0.3], 0.03);
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [goto('spot', { tol: 0.1 }), interact({ focus: 'f', timeout: 4 })] });
    expect(r.reason ?? '').toContain('complete'); // the fake mission never completes; the press is what matters
    expect(Math.abs(g.pos[2] - 0.3)).toBeLessThan(0.04);
    expect(g.calls).toContain('interact=true');
    expect(g.calls.every((c) => /^(move|look|sneak|sprint|jump|interact|gnaw|squeak|crouch|gadget|dodge)=/.test(c))).toBe(true);
  });

  it('creeps toward an explicit spot, and never from far away', async () => {
    const g = fakeGame({ anchors: {} });
    withFocus(g, [0, 0.2], 0.03);
    const a = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [interact({ focus: 'f', at: [0, 0.2], timeout: 4 })] });
    expect(a.reason ?? '').toContain('complete');
    expect(g.calls).toContain('interact=true');
    const far = fakeGame({ anchors: {} });
    const b = await new Pilot(far.dbg, {}, far.deps).run('X', { steps: [interact({ focus: 'f', at: [0, 2], timeout: 1 })] });
    expect(b.reason).toContain('focus f');
    expect(far.pos[2]).toBe(0);
  });

  it('holds a tap for its time on the mission clock, whatever the wall clock does', async () => {
    const g = fakeGame({ anchors: {} });
    g.setFocus('f');
    const held: number[] = [];
    let downAt = -1;
    const input = g.dbg.input;
    g.dbg.input = (a, v) => {
      const now = g.dbg.mission('state').elapsed;
      if (a === 'interact' && v === true) downAt = now;
      if (a === 'interact' && v === false && downAt >= 0) {
        held.push(now - downAt);
        downAt = -1;
      }
      input(a, v);
    };
    await new Pilot(g.dbg, { timeScale: 2 }, g.deps).run('X', { steps: [interact({ focus: 'f' })] });
    expect(held.length).toBeGreaterThan(0);
    expect(held[0]).toBeGreaterThanOrEqual(0.16 - 1e-6); // 80 ms at time scale 2
    expect(held[0]).toBeLessThan(0.2);
  });
});

describe('Pilot camera and retries', () => {
  it('turns the camera to face a direction with the look input only', async () => {
    const g = fakeGame({ anchors: { wall: [0, 0, 5] } });
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [face({ yaw: 1.2 }), face('wall')] });
    expect(r.reason ?? '').not.toContain('turn');
    expect(Math.abs(g.yaw())).toBeLessThan(0.1); // the second face points at +z again (yaw 0)
    expect(g.calls.some((c) => c.startsWith('look='))).toBe(true);
    expect(g.calls.at(-1)).toMatch(/^(look|move)=\[0,0\]/);
  });

  it('retries a failing sequence until the condition holds, then stops', async () => {
    const g = fakeGame({ anchors: { a: [1, 0, 0] }, completeAt: [1, 0] });
    let attempts = 0;
    const flaky = waitUntil('flaky', () => ++attempts > 1, { timeout: 0.05 });
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [retry([flaky, goto('a')], (w) => w.mission().status === 'complete', { tries: 3 })] });
    expect(r.ok).toBe(true);
    expect(attempts).toBeGreaterThan(1);
  });

  it('gives up with the last failure after the last try', async () => {
    const g = fakeGame({ anchors: {} });
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [retry([goto('nowhere')], () => false, { tries: 2 })] });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('unknown anchor nowhere');
  });
});

describe('hideUntil', () => {
  it('walks to the spot, presses interact to hide, waits still for the cue and presses interact to come out', async () => {
    const g = fakeGame({ anchors: { tent: [1, 0, 0] }, hideSpot: { id: 'tent', at: [1, 0] }, completeAt: [9, 9] });
    let cue = false;
    const calls0 = g.calls.length;
    const sol: Solution = { steps: [hideUntil('tent', () => cue, { timeout: 5 })] };
    // the cue arrives 2 s after the rat is hidden
    const origSleep = g.deps.sleep;
    let hiddenAt = -1;
    let t = 0;
    g.deps.sleep = async (ms) => {
      await origSleep(ms);
      t += ms;
      if (g.hidden() && hiddenAt < 0) hiddenAt = t;
      if (hiddenAt >= 0 && t - hiddenAt > 2000) cue = true;
    };
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', sol);
    expect(r.reason ?? '').toContain('complete'); // the fake mission never completes; only the hide matters here
    expect(g.hideEnters()).toBe(1);
    expect(g.hidden()).toBe(false); // came out again
    expect(cue).toBe(true);
    // while hidden the script sent no move input: the last move before the first interact is the stop
    const seq = g.calls.slice(calls0);
    const first = seq.findIndex((c) => c === 'interact=true');
    const second = seq.findIndex((c, i) => i > first && c === 'interact=true');
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
    expect(seq.slice(first, second).some((c) => c.startsWith('move=') && c !== 'move=[0,0]')).toBe(false);
    expect(seq.every((c) => /^(move|look|sneak|sprint|jump|interact|gnaw|squeak|crouch|gadget|dodge)=/.test(c))).toBe(true);
  });

  it('fails with a readable reason when the cue never comes', async () => {
    const g = fakeGame({ anchors: { tent: [1, 0, 0] }, hideSpot: { id: 'tent', at: [1, 0] } });
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [hideUntil('tent', () => false, { timeout: 1 })] });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('the cue to leave tent');
  });

  it('fails when there is no Hide prompt at the spot', async () => {
    const g = fakeGame({ anchors: { tent: [1, 0, 0] } });
    const r = await new Pilot(g.dbg, {}, g.deps).run('X', { steps: [hideUntil('tent', () => true)] });
    expect(r.reason).toContain('the Hide prompt of tent');
  });
});

describe('makeSafeDebug', () => {
  it('refuses region and mission commands that write', () => {
    const base = { region: () => 1, mission: () => ({}) } as unknown as NezumiApi['debug'];
    const safe = makeSafeDebug(base);
    expect(() => safe.region('cameraPlace' as 'cameraYaw')).toThrow(/may not call/);
    expect(() => safe.mission('complete' as 'state')).toThrow(/may not call/);
    expect(safe.region('cameraYaw')).toBe(1);
    // The movement probe is read only and allowed; the sim hold that pauses the loop is not.
    expect(safe.region('moveMetrics', { start: true })).toBe(1);
    expect(() => safe.region('simHold' as 'cameraYaw', { at: 1 })).toThrow(/may not call/);
  });

  // P5-044: the wall clock budget is load safe: past it a run goes on while it makes progress, a stuck bot still fails.
  describe('wall clock budget (P5-044)', () => {
    const slowSteps = (n: number): Solution => ({ steps: [...Array.from({ length: n }, () => wait(0.6)), goto('goal')] });

    it('a slow run that keeps making progress finishes past its budget', async () => {
      const g = fakeGame({ anchors: { goal: [0, 0, 0.5] }, completeAt: [0, 0.5] });
      const r = await new Pilot(g.dbg, { timeoutMs: 1000, stallMs: 2000, slowCap: 10 }, g.deps).run('X', slowSteps(8));
      expect(r.reason).toBeUndefined();
      expect(r.ok).toBe(true);
      expect(r.ms).toBeGreaterThan(1000 * 4);
    });

    it('negative control: a stuck bot (no progress mark) fails as stalled once past the budget', async () => {
      const g = fakeGame({ anchors: { goal: [0, 0, 0.5] }, completeAt: [0, 0.5] });
      const sol: Solution = { steps: [wait(0.2), waitUntil('something that never happens', () => false, { timeout: 1e9 }), goto('goal')] };
      const r = await new Pilot(g.dbg, { timeoutMs: 1000, stallMs: 2000, slowCap: 10 }, g.deps).run('X', sol);
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/autopilot wall clock timeout \(stalled: no progress for [23] s/);
      expect(r.ms).toBeLessThan(3000);
    });

    it('negative control: the pilotstall step stands still for ever and fails as stalled', async () => {
      const g = fakeGame({ anchors: { goal: [0, 0, 0.5] }, completeAt: [0, 0.5] });
      const r = await new Pilot(g.dbg, { timeoutMs: 1000, stallMs: 2000, slowCap: 10, stallAtStep: 2 }, g.deps).run('X', slowSteps(3));
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/^step 2 wait: autopilot wall clock timeout \(stalled/);
    });

    it('a run still progressing at the cap fails at the cap', async () => {
      const g = fakeGame({ anchors: { goal: [0, 0, 0.5] }, completeAt: [0, 0.5] });
      const r = await new Pilot(g.dbg, { timeoutMs: 1000, stallMs: 2000, slowCap: 2 }, g.deps).run('X', slowSteps(20));
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/still progressing at the 2000 ms cap/);
    });
  });
});

