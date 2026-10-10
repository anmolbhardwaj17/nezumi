import { describe, expect, it } from 'vitest';
import { RETRY_TIMING, retryInfo } from '../missions/runtime/retry';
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
    toast: (text, ms) => calls.push(`toast ${text} ${ms}`),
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
  it('holds, fades to black, reloads muted, gives control back, fades in and toasts the reason', async () => {
    const { flow, calls, reload, now, tick } = rig();
    const p = flow.run(retryInfo('caught'), reload);
    expect(flow.active).toBe(true);
    await p;
    expect(calls).toEqual(['mute true', `fade 1 ${RETRY_TIMING.fadeOutMs}`, 'reload (muted mute true)', 'mute false', `toast Caught ${RETRY_TIMING.toastMs}`, `fade 0 ${RETRY_TIMING.fadeInMs}`]);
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
});
