import { describe, expect, it } from 'vitest';
import type { MissionFacts } from '../../missions/runtime/mission';
import { face, goto, interact, retry, waitUntil } from './steps';
import { Pilot, type PilotDeps } from './runner';
import { makeSafeDebug } from './index';
import type { AutopilotDebug, Solution } from './types';
import type { NezumiApi } from '../api';

/** A tiny fake game: the rat walks along the move axis at 0.5 m/s, the camera looks along +z. */
function fakeGame(opts: { anchors: Record<string, [number, number, number]>; completeAt?: [number, number] }) {
  let t = 0;
  const pos: [number, number, number] = [0, 0, 0];
  let yaw = 0;
  const held: Record<string, unknown> = {};
  const calls: string[] = [];
  let status: MissionFacts['status'] = 'running';
  let focus: string | null = null;
  const dbg: AutopilotDebug = {
    input: (a, v) => {
      calls.push(`${a}=${JSON.stringify(v)}`);
      held[a] = v;
    },
    state: () => ({ scene: 'test', mission: 'X', region: 'r', fps: 60, player: { pos: [...pos], hidden: false, detected: false, mode: 'ground', focus } }),
    events: () => [],
    region: (cmd, args) => (cmd === 'cameraYaw' ? yaw : (opts.anchors[(args as { name: string }).name] ?? null)),
    mission: () => ({ id: 'X', title: 'X', status, objective: { id: 'o', text: '', type: 'reach', region: null }, active: [], done: [], counts: { done: 0, total: 1 }, elapsed: t, detections: 2, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }),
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
      if (opts.completeAt && Math.hypot(pos[0] - opts.completeAt[0], pos[2] - opts.completeAt[1]) < 0.25) status = 'complete';
    },
  };
  return { dbg, deps, pos, calls, yaw: () => yaw, setFocus: (f: string | null) => (focus = f), status: () => status };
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
    expect(g.calls.every((c) => /^(move|look|sneak|sprint|jump|interact|gnaw|squeak|crouch)=/.test(c))).toBe(true);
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

describe('makeSafeDebug', () => {
  it('refuses region and mission commands that write', () => {
    const base = { region: () => 1, mission: () => ({}) } as unknown as NezumiApi['debug'];
    const safe = makeSafeDebug(base);
    expect(() => safe.region('cameraPlace' as 'cameraYaw')).toThrow(/may not call/);
    expect(() => safe.mission('complete' as 'state')).toThrow(/may not call/);
    expect(safe.region('cameraYaw')).toBe(1);
  });
});
