import { describe, expect, it } from 'vitest';
import type { MissionFacts } from '../../missions/runtime/mission';
import { holdInteract } from './steps';
import { Pilot, type PilotDeps } from './runner';
import type { AutopilotDebug } from './types';

/**
 * P5-031: the hold to use step on a fake valve. Interact held with the focus on the wheel turns it over 3 s (`player.hold`);
 * letting go cancels it back to 0. `cancelAt` cancels the first hold once at that progress (a step off the wheel).
 */
function fakeValve(o: { cancelAt?: number; focus?: string | null } = {}) {
  let t = 0;
  const held: Record<string, unknown> = {};
  const calls: string[] = [];
  let hold: { id: string; k: number } | null = null;
  let open = false;
  let cancelled = 0;
  let presses = 0;
  const focus = o.focus === undefined ? 'valve_a' : o.focus;
  const status = (): MissionFacts['status'] => (open ? 'complete' : 'running');
  const dbg: AutopilotDebug = {
    input: (a, v) => {
      calls.push(`${a}=${JSON.stringify(v)}`);
      if (a === 'interact' && v === true && held[a] !== true && focus && !open) {
        presses++;
        hold = { id: focus, k: 0 };
      }
      if (a === 'interact' && v === false) hold = null;
      held[a] = v;
    },
    state: () => ({ scene: 'test', mission: 'X', region: 'r', fps: 60, player: { pos: [0, 0, 0], hidden: false, detected: false, mode: 'ground', focus: open ? null : focus, hold } }),
    events: () => [],
    region: () => null,
    mission: () => ({ id: 'X', title: 'X', status: status(), objective: { id: 'o', text: '', type: 'reach', region: null }, active: [], done: [], counts: { done: 0, total: 1 }, elapsed: t, detections: 0, timesCaught: 0, retries: 0, lastFail: null, cheese: { found: [], total: 0 }, checkpoint: null, dialogue: null, results: null }),
    timeScale: () => undefined,
    startMission: async () => undefined,
  };
  const deps: PilotDeps = {
    wall: () => t * 1000,
    sleep: async (ms) => {
      t += ms / 1000;
      if (hold) {
        hold.k = Math.min(1, hold.k + ms / 1000 / 3);
        if (o.cancelAt !== undefined && cancelled === 0 && hold.k >= o.cancelAt) {
          cancelled++;
          hold = null;
        } else if (hold.k >= 1) {
          hold = null;
          open = true;
        }
      }
    },
  };
  return { dbg, deps, calls, open: () => open, presses: () => presses };
}

describe('holdInteract step', () => {
  it('holds interact on the wheel until the hold is done, input only', async () => {
    const g = fakeValve();
    const r = await new Pilot(g.dbg, { timeoutMs: 60000 }, g.deps).run('X', { steps: [holdInteract({ focus: 'valve_a' })] });
    expect(r.ok, r.reason).toBe(true);
    expect(g.open()).toBe(true);
    expect(g.presses()).toBe(1);
    expect(g.calls.every((c) => /^(move|look|sneak|sprint|jump|interact|gnaw|squeak|crouch|gadget|dodge)=/.test(c))).toBe(true);
    expect(g.calls.at(-1)).not.toBe('interact=true');
  });

  it('presses again after a hold is cancelled part way', async () => {
    const g = fakeValve({ cancelAt: 0.5 });
    const r = await new Pilot(g.dbg, { timeoutMs: 60000 }, g.deps).run('X', { steps: [holdInteract({ focus: 'valve_a' })] });
    expect(r.ok, r.reason).toBe(true);
    expect(g.presses()).toBe(2);
    expect((r.steps ?? []).join(' ')).toContain('cancelled at 0.5');
  });

  it('fails with a reason when there is nothing to hold', async () => {
    const g = fakeValve({ focus: null });
    const r = await new Pilot(g.dbg, { timeoutMs: 60000 }, g.deps).run('X', { steps: [holdInteract({ focus: 'valve_a', timeout: 2, tries: 1 })] });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('focus valve_a');
  });
});
