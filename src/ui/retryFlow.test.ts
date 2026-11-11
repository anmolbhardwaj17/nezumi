import { describe, expect, it } from 'vitest';
import { RETRY_TIMING, retryInfo } from '../missions/runtime/retry';
import type { FadeRun } from './fade';
import { RetryFlow } from './retryFlow';

/** A fake clock: `wait` and the fade advance it, so every mark is exact. */
function rig(loadMs = 420) {
  let t = 1000;
  const calls: string[] = [];
  const flow = new RetryFlow({
    fade: {
      to: async (o, ms) => {
        calls.push(`fade ${o} ${ms}`);
        t += ms;
      },
    },
    mute: (on) => calls.push(`mute ${on}`),
    toast: (text, ms, sub) => calls.push(`toast ${text} ${ms}${sub ? ` (${sub})` : ''}`),
    card: (c) => calls.push(c ? `card ${c.text} / ${c.back} / ${c.step}` : 'card off'),
    now: () => t,
    wait: async (ms) => {
      t += ms;
    },
  });
  const reload = async (): Promise<void> => {
    calls.push(`reload (muted ${calls.filter((c) => c.startsWith('mute')).at(-1)})`);
    t += loadMs;
  };
  return { flow, calls, reload, now: () => t, tick: (ms: number) => (t += ms) };
}

describe('RetryFlow (P2-113)', () => {
  it('P4-057: the card on the black names the checkpoint and the step; the toast repeats where', async () => {
    const { flow, calls, reload } = rig();
    await flow.run({ ...retryInfo('caught'), back: 'Back to checkpoint 2 of 3', step: 'Step 4: Hide under the fridge' }, reload);
    expect(calls).toEqual(['mute true', 'card Caught / Back to checkpoint 2 of 3 / Step 4: Hide under the fridge', `fade 1 ${RETRY_TIMING.fadeOutMs}`, 'reload (muted mute true)', 'mute false', 'card off', `toast Caught ${RETRY_TIMING.toastMs} (Back to checkpoint 2 of 3)`, `fade 0 ${RETRY_TIMING.fadeInMs}`]);
  });

  it('holds, fades to black, reloads muted, gives control back, fades in and toasts the reason', async () => {
    const { flow, calls, reload, now, tick } = rig();
    const p = flow.run(retryInfo('caught'), reload);
    expect(flow.active).toBe(true);
    await p;
    expect(calls).toEqual(['mute true', `fade 1 ${RETRY_TIMING.fadeOutMs}`, 'reload (muted mute true)', 'mute false', 'card off', `toast Caught ${RETRY_TIMING.toastMs}`, `fade 0 ${RETRY_TIMING.fadeInMs}`]);
    const r = flow.last!;
    expect(r.fadeMs).toBe(RETRY_TIMING.fadeOutMs);
    expect(r.loadMs).toBe(420);
    expect(r.unmutedAt! - r.startAt).toBe(RETRY_TIMING.holdMs + RETRY_TIMING.fadeOutMs + 420);
    expect(flow.active).toBe(false);
    // The first render frame after the unmute is the control frame.
    tick(16);
    flow.frame(now());
    expect(flow.last!.toControlMs).toBe(RETRY_TIMING.holdMs + RETRY_TIMING.fadeOutMs + 420 + RETRY_TIMING.fadeInMs + 16);
    flow.frame(now() + 50);
    expect(flow.last!.controlFrameAt).toBe(now()); // only the first frame counts
  });

  it('a knock out skips the hold; a failed reload still unmutes and clears the black', async () => {
    const { flow, calls } = rig();
    await flow.run(retryInfo('knockout'), async () => {
      throw new Error('mission gone');
    });
    expect(calls[0]).toBe('mute true');
    expect(calls).toContain('mute false');
    expect(calls.at(-1)).toBe(`fade 0 ${RETRY_TIMING.fadeInMs}`);
    expect(flow.last!.error).toBe('mission gone');
    expect(flow.last!.startAt).toBe(flow.last!.fadeStartAt); // no hold
  });

  it('records the fade to black on the overlay clock (P2-139), not the wall time of the phase', async () => {
    let t = 0;
    const runs: FadeRun[] = [];
    const flow = new RetryFlow({
      fade: {
        to: async (o, ms) => {
          // A loaded page: the phase takes 330 ms longer on the wall clock, the transition still runs ms on its own clock.
          const start = t + 40;
          t += ms + 330;
          runs.push({ target: o, ms, requestedAt: start - 40, settledAt: t, clockMs: ms, startTime: start, endTime: start + ms, state: 'finished' });
        },
        lastRun: () => runs.at(-1) ?? null,
      },
      mute: () => undefined,
      toast: () => undefined,
      now: () => t,
      wait: async (ms) => {
        t += ms;
      },
    });
    await flow.run(retryInfo('caught'), async () => undefined);
    const r = flow.last!;
    expect(r.fadeMs).toBe(RETRY_TIMING.fadeOutMs + 330);
    expect(r.fadeClockMs).toBe(RETRY_TIMING.fadeOutMs);
    expect(r.fadeState).toBe('finished');
    expect(r.fadeEndClock).toBeLessThanOrEqual(r.loadStartAt!);
    // Negative control: a debug fade of 900 ms shows as 900 on the overlay clock.
    flow.setDebugFadeMs(900);
    await flow.run(retryInfo('caught'), async () => undefined);
    expect(flow.last!.fadeClockMs).toBe(900);
    flow.setDebugFadeMs(null);
    await flow.run(retryInfo('caught'), async () => undefined);
    expect(flow.last!.fadeClockMs).toBe(RETRY_TIMING.fadeOutMs);
  });

  it('a midfade hold sums the two half fades on the overlay clock; no fade record leaves the clock fields empty', async () => {
    let t = 0;
    const runs: FadeRun[] = [];
    const flow = new RetryFlow({
      fade: {
        to: async (o, ms) => {
          runs.push({ target: o, ms, requestedAt: t, settledAt: t + ms, clockMs: ms, startTime: t, endTime: t + ms, state: 'finished' });
          t += ms;
        },
        lastRun: () => runs.at(-1) ?? null,
      },
      mute: () => undefined,
      toast: () => undefined,
      now: () => t,
      wait: async (ms) => {
        t += ms;
      },
    });
    flow.setDebugHold('midfade');
    const p = flow.run(retryInfo('caught'), async () => undefined);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    flow.setDebugHold(null);
    await p;
    expect(flow.last!.fadeClockMs).toBe(RETRY_TIMING.fadeOutMs);
    const plain = rig();
    await plain.flow.run(retryInfo('caught'), plain.reload);
    expect(plain.flow.last!.fadeClockMs).toBeNull();
    expect(plain.flow.last!.fadeState).toBeNull();
  });

  it('a debug hold stops at the end of a phase and is reported apart', async () => {
    const { flow, reload, tick } = rig();
    flow.setDebugHold('fade');
    const p = flow.run(retryInfo('caught'), reload);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(flow.phase).toBe('fade');
    tick(800);
    flow.setDebugHold(null);
    await p;
    expect(flow.last!.heldMs).toBe(800);
  });

  it('P5-040: reads the CPU clock from the fade start to the control frame; reloadstall adds busy work', async () => {
    let t = 1000;
    let cpu = 5000;
    const flow = new RetryFlow({
      fade: { to: async (_o, ms) => void (t += ms) },
      mute: () => undefined,
      toast: () => undefined,
      now: () => (t += 1), // every read moves the clock (the stall's busy wait reads it)
      wait: async (ms) => void (t += ms),
      cpu: async () => cpu,
    });
    flow.setDebugStallMs(30);
    let readAtLoad: number | null = null;
    await flow.run(retryInfo('caught'), async () => {
      readAtLoad = cpu;
      cpu += 300; // the reload's own work
      t += 400;
    });
    expect(readAtLoad).toBe(5000);
    expect(flow.last!.stallMs).toBe(30);
    expect(flow.last!.loadMs).toBeGreaterThanOrEqual(430);
    expect(flow.last!.cpuWaitMs).toBeLessThan(5);
    cpu += 20; // the control frame
    flow.frame(t);
    await Promise.resolve();
    await Promise.resolve();
    expect(flow.last!.loadCpuMs).toBe(320);
    // Without a CPU clock the record has none.
    const { flow: plain, reload } = rig();
    await plain.run(retryInfo('caught'), reload);
    plain.frame(5000);
    expect(plain.last!.loadCpuMs).toBeUndefined();
  });

  it('P5-054: the catch cam takes the hold, ends under the black before the reload, and is skipped without a captor', async () => {
    let t = 1000;
    const calls: string[] = [];
    const mk = (camMs: number) =>
      new RetryFlow({
        fade: { to: async (o, ms) => void (calls.push(`fade ${o}`), (t += ms)) },
        mute: () => undefined,
        toast: (text) => calls.push(`toast ${text}`),
        now: () => t,
        wait: async (ms) => void (calls.push(`wait ${ms}`), (t += ms)),
        catchCam: (info) => (calls.push(`cam ${info.captor?.id}`), camMs),
        catchCamEnd: () => calls.push('cam end'),
      });
    const cook = { id: 'cook', kind: 'human' as const, name: 'The cook' };
    const reload = async (): Promise<void> => void calls.push('reload');
    await mk(RETRY_TIMING.catchCamMs).run({ ...retryInfo('caught', 'The cook saw you'), captor: cook }, reload);
    expect(calls).toEqual(['cam cook', `wait ${RETRY_TIMING.catchCamMs}`, 'fade 1', 'cam end', 'reload', 'toast The cook saw you', 'fade 0']);
    calls.length = 0;
    // Reduced motion (the host returns 0): the plain hold, no cut, the named toast.
    const f = mk(0);
    await f.run({ ...retryInfo('caught', 'The cook saw you'), captor: cook }, reload);
    expect(calls).toEqual(['cam cook', `wait ${RETRY_TIMING.holdMs}`, 'fade 1', 'reload', 'toast The cook saw you', 'fade 0']);
    expect(f.last?.catchCam).toEqual({ captor: 'cook', kind: 'human', ms: 0 });
    calls.length = 0;
    await mk(RETRY_TIMING.catchCamMs).run(retryInfo('knockout'), reload);
    expect(calls.some((c) => c.startsWith('cam'))).toBe(false);
  });
});

describe('RetryFlow skip offer (P7-171)', () => {
  const make = (pick: 'retry' | 'skip', pickMs: number) => {
    let t = 1000;
    const calls: string[] = [];
    const flow = new RetryFlow({
      fade: { to: async (_o, ms) => void (t += ms) },
      mute: () => undefined,
      toast: (text, _ms, sub) => calls.push(`toast ${text} (${sub})`),
      card: (c) => calls.push(c ? `card ${c.offer === true ? 'offer' : 'plain'}` : 'card off'),
      choose: async () => {
        calls.push(`choose (phase ${flow.phase})`);
        t += pickMs;
        return pick;
      },
      now: () => t,
      wait: async (ms) => void (t += ms),
    });
    return { flow, calls };
  };

  it('waits on the black for the pick, hands it to the reload, keeps the wait out of the budget and toasts the skip', async () => {
    const { flow, calls } = make('skip', 4000);
    const got: Array<string | undefined> = [];
    await flow.run({ ...retryInfo('caught'), back: 'Back to checkpoint 1 of 3', step: 'Step 2: Hide', skip: true }, async (c) => {
      got.push(c);
      return { text: 'Part skipped', back: 'On to checkpoint 2 of 3' };
    });
    expect(got).toEqual(['skip']);
    expect(calls).toEqual(['card offer', 'choose (phase choice)', 'card off', 'toast Part skipped (On to checkpoint 2 of 3)']);
    expect(flow.last?.offer).toEqual({ choice: 'skip', ms: 4000 });
    expect(flow.last?.heldMs).toBe(4000);
  });

  it('a card without the offer never asks and retries', async () => {
    const { flow, calls } = make('skip', 10);
    const got: Array<string | undefined> = [];
    await flow.run({ ...retryInfo('caught'), back: 'Back to the start', step: null }, async (c) => void got.push(c));
    expect(got).toEqual(['retry']);
    expect(calls.some((c) => c.startsWith('choose'))).toBe(false);
  });
});
